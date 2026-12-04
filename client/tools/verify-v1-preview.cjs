/* Executes the served first-playable bundle using normal DOM controls.
 * This checks application integration, not real browser or Creator rendering. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const vm = require('node:vm');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const child = spawn(process.execPath, [path.join(__dirname, 'preview.cjs'), '--v1'], {
    cwd: root, env: { ...process.env, MMW_PREVIEW_PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
const turn = () => new Promise(resolve => setImmediate(resolve));

async function run() {
    const url = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('First-playable preview startup timeout')), 15000);
        let output = '';
        child.stderr.on('data', data => { output += data; });
        child.stdout.on('data', data => {
            output += data; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
            if (match) { clearTimeout(timeout); resolve(match[0]); }
        });
        child.on('error', error => { clearTimeout(timeout); reject(error); });
        child.on('exit', code => { clearTimeout(timeout); reject(new Error(`Preview exited ${code}: ${output}`)); });
    });
    const get = async resource => { const response = await fetch(url + resource); assert.equal(response.status, 200, resource); return response; };
    assert.equal((await (await get('/health')).json()).cocosVerified, false);
    const preview = await (await get('/preview')).text();
    assert.match(preview, /<select id="device"/);
    const html = await (await get('/game')).text();
    assert.equal(await (await get('/')).text(), html, 'both game URLs must use the browser viewport');
    const content = await (await get('/v1/region01.json')).json();
    const tankData = await (await get('/v1/tank-animations.json')).json();
    const manifest = await (await get('/v1/world-chunks.json')).json();
    assert.equal(manifest.worldId, 'r01_world');
    assert.equal(Object.keys(manifest.chunks).length, 90);
    assert.ok(Object.values(manifest.chunks).every(file => /^world-chunks\/chunk_-?\d+_-?\d+$/.test(file)));
    const chunkURL = ({ x, y }) => '/v1/' + manifest.chunks[Math.floor(x / manifest.size) + ',' + Math.floor(y / manifest.size)] + '.json';
    const chunkRequests = new Map();
    let chunkLoadsInFlight = 0, failChunk, blockedChunk;
    function delayChunk(pathname) {
        let release;
        const waiting = new Promise(resolve => { release = resolve; });
        blockedChunk = { pathname, waiting, started: false };
        return release;
    }
    const elements = new Map(), documentEvents = new Map(), windowEvents = new Map(), storage = new Map(), delays = new Map();
    storage.set('mmw.v1', '{"schemaVersion":1}');
    storage.set('mmw.v1.backup', '{"schemaVersion":1}');
    let now = 1000, nextDelay = 0, animationFrame, drawCalls = [], filledRects = [], fillStyle = '';
    let mapSize = { width: 0, height: 0 }, mapObserver, canvasTransform;
    const playedSounds=[], battleImpactText=new Set(), drawnText=new Set();
    class Audio {constructor(src){this.src=src;}play(){playedSounds.push(this.src);return Promise.resolve();}}
    const context = new Proxy({}, {
        get: (_, key) => key === 'drawImage' ? (...args) => drawCalls.push(args)
            : key === 'fillText' ? value => {
                drawnText.add(value);
                if (/^装甲(?:挡住|受损|击穿)/.test(value)) battleImpactText.add(value);
            }
            : key === 'setTransform' ? (...args) => { canvasTransform = args; }
            : key === 'fillRect' ? (x,y,w,h) => filledRects.push({ color: fillStyle, x,y,w,h }) : () => {},
        set: (_, key, value) => { if (key === 'fillStyle') fillStyle = value; return true; },
    });
    class Element {
        textContent = ''; dataset = {}; style = {}; onclick = null; children = []; hidden = false; disabled = false; tagName = 'BUTTON';
        constructor(id) { this.id = id; }
        append(...nodes) { this.children.push(...nodes); }
        setPointerCapture(id) { this.pointerId=id; }
        hasPointerCapture(id) { return this.pointerId===id; }
        closest() { return this; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
        hasAttribute(name) { return !!this[name]; }
        replaceChildren(...nodes) { this.children = nodes; }
        toggleAttribute(name, value) { this[name] = value; }
        click() { if (!this.disabled) this.onclick?.(); }
        getContext() { return context; }
    }
    for (const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) {
        const element = new Element(match[1]); element.hidden = /\bhidden\b/.test(match[0]);
        element.width = Number(match[0].match(/\bwidth="(\d+)"/)?.[1] || 0);
        element.height = Number(match[0].match(/\bheight="(\d+)"/)?.[1] || 0);
        elements.set(element.id, element);
    }
    const $ = id => { assert.ok(elements.has(id), id); return elements.get(id); };
    const mapStage = $('map-stage');
    mapStage.getBoundingClientRect = () => mapSize;
    class ResizeObserver {
        constructor(callback) { this.callback = callback; }
        observe(element) { if (element === mapStage) mapObserver = this.callback; }
    }
    const pad = ['north', 'east', 'south', 'west'].map(direction => { const e = new Element(direction); e.dataset.direction = direction; return e; });
    const document = {
        body: { dataset: {} }, getElementById: $, querySelectorAll: () => pad, createElement: () => new Element(''),
        addEventListener: (name, callback) => documentEvents.set(name, callback),
    };
    const demo = process.argv.includes('--demo');
    const window = { addEventListener: (name, callback) => windowEvents.set(name, callback), prompt: () => '铁豆', devicePixelRatio: 1, ResizeObserver,
        ...(demo ? {location:{search:'?battle=1'}} : {}) };
    class Image {
        set src(value) { this.source = value; queueMicrotask(() => this.onload?.()); }
        get src() { return this.source; }
    }
    const realm = vm.createContext({
        document, window, Image, Audio, ResizeObserver, console, URLSearchParams, performance: { now: () => now },
        Date: class extends Date { static now() { return now; } },
        fetch: async (resource, options) => {
            const target = new URL(resource, url), pathname = target.pathname;
            if (!pathname.startsWith('/v1/world-chunks/')) return fetch(target, options);
            chunkRequests.set(pathname, (chunkRequests.get(pathname) || 0) + 1);
            chunkLoadsInFlight++;
            try {
                assert.equal(options?.cache, 'no-store', 'decoded chunk residency belongs to the application');
                if (blockedChunk?.pathname === pathname) {
                    blockedChunk.started = true;
                    await blockedChunk.waiting;
                }
                const response = pathname === failChunk ? new Response(null, { status: 503 }) : await fetch(target, options);
                if (!response.ok) { chunkLoadsInFlight--; return response; }
                return { ok: true, json: () => response.json().finally(() => { chunkLoadsInFlight--; }) };
            } catch (error) {
                chunkLoadsInFlight--;
                throw error;
            }
        },
        requestAnimationFrame: callback => { animationFrame = callback; },
        setTimeout: (callback, ms) => {
            if (ms > 100 && ms !== 240 && ms !== 280) return setTimeout(callback, ms);
            const id = `travel.${++nextDelay}`; delays.set(id, { callback, ms }); return id;
        },
        clearTimeout: id => { if (!delays.delete(id)) clearTimeout(id); },
        localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)),
            removeItem: key => storage.delete(key) },
    });
    vm.runInContext(await (await get('/bundle.js')).text(), realm, { timeout: 3000 });
    let roadBattles = 0, readRecyclerConversation = false;
    const liftPhases = new Set(), liftWalkingPhases = new Set();
    async function pumpUntil(check, limit = 500, fightOnRoad = false) {
        for (let i = 0; i < limit; i++) {
            await turn();
            if (check()) return;
            if (fightOnRoad && document.body.dataset.mode === 'battle') {
                roadBattles++;
                fight();
                if (/徒步/.test($('status').textContent)) click('mode');
                click('home');
            }
            if (fightOnRoad && !$('interaction-next').hidden) {
                if (!readRecyclerConversation && $('interaction-title').textContent === '回收工') {
                    assertInteractionGraphic('回收工', 'speaker-recycler');
                    const before = save().commandSequence;
                    click('interaction-next');
                    assertInteractionGraphic('主角', 'speaker-hero');
                    key('Enter');
                    assertInteractionGraphic('回收工', 'speaker-recycler');
                    finishInteraction();
                    assert.equal(save().commandSequence, before, 'advancing the recycler dialogue must not run a new command');
                    readRecyclerConversation = true;
                } else finishInteraction();
            }
            const next = delays.entries().next().value;
            if (next) { delays.delete(next[0]); now += next[1].ms; next[1].callback(); render(); }
            else if (document.body.dataset.lift && animationFrame) render(40);
            else await new Promise(resolve => setTimeout(resolve, 5));
        }
        throw new Error(`UI condition timed out: ${$('location').textContent}; ${$('interaction-copy').textContent}; ${$('startup').textContent}`);
    }
    async function settle() { for (let i = 0; i < 4; i++) await turn(); }
    async function drainTravel() {
        await pumpUntil(() => delays.size === 0); await settle(); assert.equal(delays.size, 0, 'cancelled navigation must not schedule another leg');
    }
    const click = id => { assert.equal($(id).disabled, false, `${id} is disabled`); $(id).click(); };
    const command = (id, last = false) => {
        if(id==='main'||id==='secondary'||id==='personal') {
            click('attack');click(id);
            assert.ok($('targets').children.length,'weapons must lead to explicit enemy selection');
            assert.ok($('targets').children.every(button=>/×[1-9]\d*$/.test(button.textContent)&&!/^目标\s*\d/.test(button.textContent)),'targets must show enemy names and living group counts');
            $('targets').children.at(last?-1:0).click();
        } else if(id==='heal'||id==='repair') { click('items');click(id); }
        else if(id==='board'||id==='disembark') { click('boarding');click(id); }
        else { click(id);click('confirm'); }
    };
    const key = code => {
        documentEvents.get('keydown')({ key: code, repeat: false, preventDefault() {}, target: document.body });
        documentEvents.get('keyup')({ key: code });
    };
    const render = (advance = 0) => {
        now += advance; drawCalls = []; filledRects = [];
        const callback = animationFrame; assert.ok(callback); callback(now);
        const phase = document.body.dataset.lift;
        if (phase) {
            liftPhases.add(phase);
            if (drawCalls.some(call => call[0]?.src === '/v1/hero-atlas.png')) liftWalkingPhases.add(phase);
            if (phase === 'enter') {
                assert.match($('location').textContent, /升降台/);
                assert.equal(filledRects.some(mark => mark.color === '#121916' && mark.w >= 200), false,
                    'upper maintenance lighting must stay hidden while the actor is downstairs');
            }
        }
    };
    const frameFor = ms => {
        while (ms > 50) { render(50); ms -= 50; }
        if (ms > 0) render(ms);
    };
    const animateBattle = () => { for (let i = 0; i < 200 && document.body.dataset.presenting === 'true'; i++) render(100); assert.notEqual(document.body.dataset.presenting, 'true'); };
    const position = () => {
        const match = $('location').textContent.match(/· (-?\d+), (-?\d+)/); assert.ok(match); return { x: Number(match[1]), y: Number(match[2]) };
    };
    const save = () => { click('save'); return JSON.parse(storage.get('mmw.v1')); };
    const component = (s, id, name) => s.ecs.entities.find(e => e.components.identity.persistentId === id).components[name];
    const actorPosition = () => component(save(),'actor.protagonist','position');
    const physicalPosition = () => {
        const p=actorPosition();
        return { x:p.x+(p.offsetX || 0), y:p.y+(p.offsetY || 0), facing:p.facing };
    };
    const hero = s => component(s, 'actor.protagonist', 'actor');
    const vehicle = s => component(s, 'vehicle.first', 'vehicle');
    const money = s => component(s, 'inventory.party', 'inventory').money;
    const ammoStatus = () => $('status').textContent.match(/主炮 (\d+)\/(\d+)发/);
    const ammo = () => Number(ammoStatus()[1]);
    const { findRoute } = require('../.preview-build/assets/scripts/game/application/Navigation');
    const { passable, portalAt } = require('../.preview-build/assets/scripts/game/content/definitions/MapDefinition');
    const { DIRECTION_TAP_SECONDS, WALK_TILES_PER_SECOND, DRIVE_TILES_PER_SECOND } = require('../.preview-build/assets/scripts/game/presentation/shared/MapScale');
    const arrow = {north:'ArrowUp',east:'ArrowRight',south:'ArrowDown',west:'ArrowLeft'};
    const pointer = {pointerId:3,button:0,clientX:1,clientY:1};
    function holdKey(code, ms) {
        render();
        documentEvents.get('keydown')({ key:code, repeat:false, preventDefault(){}, target:document.body });
        frameFor(ms);
        documentEvents.get('keyup')({key:code});
    }
    function fieldButton(pattern) {
        while (!$('field-navigation').hidden && !$('field-prev').disabled) click('field-prev');
        for (;;) {
            const button = $('field-actions').children.find(b => typeof pattern === 'string' ? b.textContent === pattern : pattern.test(b.textContent));
            if (button) { assert.equal(button.disabled,false,button.textContent); button.click(); return; }
            if ($('field-navigation').hidden || $('field-next').disabled) break;
            click('field-next');
        }
        assert.fail('Field menu is missing '+String(pattern));
    }
    function investigate(label) {
        click('interact');
        if (!$('field-panel').hidden && $('field-title').textContent === '附近目标') fieldButton(new RegExp(label));
    }
    function assertInteractionGraphic(title, image) {
        assert.equal($('interaction-title').hidden, false);
        assert.equal($('interaction-title').textContent, title);
        assert.equal($('interaction-visual').hidden, false);
        assert.match($('interaction-visual').src, new RegExp(`/${image}\\.png$`));
    }
    function updateMapSignDrawing() {
        drawnText.clear();
        render();
    }
    const mapSignImage = (image, size) => drawCalls.some(([source, x, y, width, height]) => source?.src === `/v1/interaction/${image}.png`
        && Number.isFinite(x) && Number.isFinite(y) && width === size && height === size);
    function finishInteraction() {
        for (let pages = 0; pages < 20 && !$('interaction-next').hidden; pages++) click('interaction-next');
        assert.equal($('interaction-next').hidden, true, 'finishing a conversation must stop advancing pages');
    }
    async function verifyNpcPortraits(seed) {
        const { GameWorld } = require('../.preview-build/assets/scripts/game/simulation/GameWorld');
        const { conversationTopics } = require('../.preview-build/assets/scripts/game/presentation/shared/FieldGuide');
        const { fieldSign } = require('../.preview-build/assets/scripts/game/presentation/shared/FieldArt');
        const { chapterNpcsData: { profiles } } = require('../.preview-build/assets/scripts/game/content/registries/chapter-npcs.generated');
        const { chapterTableReader } = require('./read-chapter-table.cjs');
        const readTable = chapterTableReader(path.join(root, 'config/chapter01'));
        const placements = readTable('npc-placements.tsv', ['mapId', 'objectId', 'npcId']);
        const npcIds = Object.keys(profiles);
        assert.equal(npcIds.length, 29, 'the first chapter has 29 configured NPCs');
        assert.equal(new Set(npcIds.map(id => profiles[id].portraitKey)).size, npcIds.length,
            'every NPC must reference a different portrait');

        const portraits = await Promise.all(npcIds.map(async id => {
            const { portraitKey } = profiles[id];
            assert.match(portraitKey, /^speaker-[a-z0-9-]+$/, id);
            const response = await get('/v1/interaction/' + portraitKey + '.png');
            assert.equal(response.headers.get('content-type'), 'image/png', portraitKey);
            const png = Buffer.from(await response.arrayBuffer());
            assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], portraitKey);
            return createHash('sha256').update(png).digest('hex');
        }));
        assert.equal(new Set(portraits).size, npcIds.length, 'NPC portrait files must have distinct content');

        const townEquipment = [
            ['r01_town_room_equipment', 'npc.r01.town.equipment', 'speaker-town-equipment'],
            ['r01_pine_room_equipment', 'npc.r01.pine.equipment', 'speaker-pine-equipment'],
            ['r01_dune_room_equipment', 'npc.r01.dune.equipment', 'speaker-dune-equipment'],
        ];
        for (const [mapId, npcId, portraitKey] of townEquipment) {
            assert.equal(placements.find(row => row.mapId === mapId && row.objectId === 'facility.r01.equipment')?.npcId,
                npcId, mapId + ' must bind the shared facility ID to its own shopkeeper');
            assert.equal(profiles[npcId].portraitKey, portraitKey, mapId);
        }

        const visited = new Set();
        for (const { mapId, objectId, npcId } of placements) {
            const map = content.maps[mapId], object = map?.objects.find(candidate => candidate.id === objectId);
            const at = mapId + '/' + objectId;
            assert.ok(object, at);
            const expected = profiles[npcId];
            assert.deepEqual(fieldSign(map, object), { title: expected.name, imageKey: expected.portraitKey }, at + ' map sign');
            const positions = [];
            for (let y = object.y - 1; y <= object.y + object.height; y++)
                for (let x = object.x - 1; x <= object.x + object.width; x++) positions.push({ x, y });
            const point = positions.find(position => passable(map, position, 'walk') && !portalAt(map, position));
            assert.ok(point, at + ' must have a walkable approach');

            const snapshot = structuredClone(seed);
            snapshot.map.mapId = mapId;
            const actor = snapshot.ecs.entities.find(entity => entity.components.actor).components;
            actor.position = { ...point, mapId, facing: 'south' };
            actor.driver.mode = 'walk';
            const result = GameWorld.restore(content.maps, snapshot).dispatch(snapshot.commandSequence + 1, { type: 'Interact', objectId });
            assert.ok(result.ok, at + ': ' + result.error);
            const presentation = result.events.find(event => event.presentation?.objectId === objectId)?.presentation;
            assert.ok(presentation, at + ' should return structured interaction text');
            assert.equal(presentation.mapId, mapId, at);
            const firstSpeech = presentation.lines.findIndex(line => line.kind === 'speech');
            const topics = conversationTopics(objectId, result.snapshot, map.parentTownId);
            const topic = firstSpeech < 0 ? topics[0] : undefined;
            const voice = topic?.presentation.lines[0] ?? presentation.lines[firstSpeech];
            assert.equal(voice?.kind, 'speech', at + ' needs a speaking line or topic');
            assert.equal(voice.speakerId, npcId, at);
            assert.equal(voice.speakerName, expected.name, at);
            assert.equal(voice.portraitKey, expected.portraitKey, at);
            for (const { presentation: topicPresentation } of topics) {
                const line = topicPresentation.lines[0];
                assert.equal(line.speakerId, npcId, at + ' topic speaker');
                assert.equal(line.portraitKey, expected.portraitKey, at + ' topic portrait');
            }

            storage.set('mmw.v1', JSON.stringify(snapshot));
            click('load');
            await pumpUntil(() => document.body.dataset.map === mapId && !$('save').disabled &&
                position().x === point.x && position().y === point.y);
            if (mapId === 'r01_town_room_father') {
                updateMapSignDrawing();
                assert.ok(drawnText.has(expected.name) && mapSignImage(expected.portraitKey, 28), 'the NPC map sign draws a name and a dedicated portrait');
            }
            click('interact');
            if (!$('field-panel').hidden && $('field-title').textContent === '附近目标') fieldButton(object.label);
            if (topic) {
                if (!$('interaction-close').hidden) click('interaction-close');
                fieldButton(topic.label);
            } else {
                for (let page = 0; page < firstSpeech; page++) click('interaction-next');
            }
            assertInteractionGraphic(expected.name, expected.portraitKey);
            assert.equal($('interaction-copy').textContent, voice.text, at + ' rendered line');
            finishInteraction();
            assert.equal($('interaction-visual').hidden, true, at + ' portrait should clear when dialogue closes');
            visited.add(npcId);
        }
        assert.deepEqual([...visited].sort(), [...npcIds].sort(), 'all configured NPCs must appear at a real interaction');
    }
    function fight() {
        click('battle-skip');
        for (let round = 0; round < 120 && $('finish').hidden; round++) {
            const party = $('battle-party').textContent;
            const hp = Number(party.match(/主角 HP (\d+)/)[1]), heals = Number(party.match(/应急包 (\d+)/)[1]);
            if (hp < 35 && heals > 0) command('heal');
            else if (/徒步中/.test(party)) command('personal');
            else {
                click('attack');
                const weapon = !$('main').disabled ? 'main' : !$('secondary').disabled ? 'secondary' : '';
                click('back');
                command(weapon || 'disembark');
            }
            click('battle-skip');
        }
        assert.equal($('battle-heading').textContent, '战斗胜利');
        click('finish');
    }
    const passagePhases = new Set();
    // Follow the exact route through the public direction pad, including portal and encounter triggers.
    async function followRoute(goal, fightEnRoute = false) {
        const mapId = document.body.dataset.map, map = content.maps[mapId];
        const plan = () => findRoute(map, position(), goal, /驾驶/.test($('status').textContent) ? 'drive' : 'walk');
        let route = plan();
        for (let step = 0; step < route.length; step++) {
            if (chunkLoadsInFlight) await pumpUntil(() => chunkLoadsInFlight === 0);
            const control = pad.find(e => e.dataset.direction === route[step]);
            const speed = /驾驶/.test($('status').textContent) ? DRIVE_TILES_PER_SECOND : WALK_TILES_PER_SECOND;
            render(); control.onpointerdown(pointer);
            frameFor(1000*(DIRECTION_TAP_SECONDS+1/speed));
            const waitingForChunk = $('loading').textContent === '区块加载中…';
            control.onlostpointercapture(pointer);
            if (waitingForChunk) {
                await pumpUntil(() => chunkLoadsInFlight === 0);
                route = plan();
                step = -1;
                continue;
            }
            if (document.body.dataset.passage) passagePhases.add(document.body.dataset.passage);
            const interrupted = document.body.dataset.mode === 'battle';
            if (interrupted) {
                if (!fightEnRoute) return;
                fight();
            }
            if ($('save').disabled) await pumpUntil(() => {
                if (document.body.dataset.passage) passagePhases.add(document.body.dataset.passage);
                return !$('save').disabled;
            });
            if (document.body.dataset.map !== mapId) return;
            if (interrupted) {
                // Combat may start before a directional hold traverses the full tile.
                route = plan();
                step = -1;
            }
        }
    }
    const walkTo = (x, y, fightEnRoute = false) => followRoute(p => p.x === x && p.y === y, fightEnRoute);
    const closeTo = (p, object) => p.x >= object.x - 1 && p.x <= object.x + object.width &&
        p.y >= object.y - 1 && p.y <= object.y + object.height;
    function townFacility(id) {
        const room = Object.values(content.maps).find(map => map.parentTownId === 'r01_town' && map.objects.some(o => o.id === id));
        assert.ok(room, 'Missing indoor Rust River facility ' + id);
        return { room, object: room.objects.find(o => o.id === id) };
    }
    async function through(targetMapId) {
        const source = content.maps[document.body.dataset.map];
        const door = source.portals.find(portal => portal.targetMapId === targetMapId);
        assert.ok(door, 'Missing doorway from ' + source.id + ' to ' + targetMapId);
        await followRoute(point => portalAt(source, point) === door);
        assert.equal(document.body.dataset.map, targetMapId, 'Doorway should transition to its own room or town');
    }

    await pumpUntil(() => $('startup').hidden && !$('save').disabled, 1000);
    assert.equal(chunkRequests.size, 0, 'the laboratory should load the manifest without opening any overworld chunk files');
    assert.equal(storage.has('mmw.v1'), false, 'obsolete chapter save was not cleared');
    assert.equal(storage.has('mmw.v1.backup'), false, 'obsolete chapter backup was not cleared');
    if (demo) {
        await pumpUntil(() => document.body.dataset.mode === 'battle', 3000);
        await drainTravel(); render(); animateBattle();
        assert.doesNotMatch($('progress').textContent, /已报平安/);
        assert.ok(drawCalls.some(args => args[0].src === '/v1/battle-backgrounds.png'));
        click('battle-speed'); assert.match($('battle-speed').textContent, /2×/);
        assert.equal($('battle-log').textContent,'','a fresh battle has no action records');
        click('attack'); assert.match($('menu-context').textContent, /45炮 12\/32发/);
        click('back');
        command('main'); assert.equal($('main').disabled, true);
        animateBattle();
        for (let turn=0; !battleImpactText.size && $('finish').hidden && turn<5; turn++) {
            command('defend'); animateBattle();
        }
        assert.ok(battleImpactText.size,'an actual H-07 attack on the tank needs visible armor feedback');
        assert.notEqual(document.body.dataset.presenting, 'true');
        click('battle-sound'); assert.match($('battle-sound').textContent, /关/);
        click('battle-motion'); assert.match($('battle-motion').textContent, /关/);
        console.log('Direct battle preview passed: chapter opening to H-07 through ordinary game commands, battle background and playback controls.');
        return;
    }
    assert.equal(document.body.dataset.map, 'r01_lab'); assert.equal(document.body.dataset.mode, 'exploration');
    function resizeMapStage(width, height, pixelRatio) {
        mapSize = { width, height };
        window.devicePixelRatio = pixelRatio;
        assert.ok(mapObserver, 'map sizing must observe the stage');
        const currentBuffer = [$('map').width, $('map').height];
        mapObserver([{ target: mapStage, contentRect: mapSize }]);
        assert.deepEqual([$('map').width, $('map').height], currentBuffer,
            'resize notifications must not clear the current frame before a replacement is drawn');
        render();
        return [$('map').width, $('map').height];
    }
    assert.deepEqual(resizeMapStage(1080, 640, 1), [1080, 640]);
    assert.deepEqual(canvasTransform.slice(0, 4), [1, 0, 0, 1]);
    assert.deepEqual(resizeMapStage(966, 1077, 1), [966, 1077]);
    assert.deepEqual(canvasTransform.slice(0, 4), [2, 0, 0, 2], 'a tall stage should bring the laboratory closer');
    assert.deepEqual(resizeMapStage(390, 700, 2), [780, 1400]);
    assert.deepEqual(canvasTransform.slice(0, 4), [1.5, 0, 0, 1.5]);
    assert.ok(drawCalls.some(call => call[0]?.src === '/v1/hero-atlas.png'), 'hero is still drawn after resizing');
    assert.deepEqual(resizeMapStage(0, 0, 2), [780, 1400], 'a hidden stage must preserve the drawing buffer');
    assert.deepEqual(resizeMapStage(1080, 640, 1), [1080, 640]);
    assert.match($('progress').textContent, /工具包/);
    assert.equal($('collision-legend').hidden,true);
    click('collision-debug'); render();
    assert.equal($('collision-legend').hidden,false);
    assert.equal($('collision-debug')['aria-pressed'],'true');
    assert.match($('collision-footprint').textContent,/当前格/);
    assert.ok(filledRects.some(r=>r.color==='#f26f76'&&r.w===5&&r.h===5));
    key('F3'); render();
    assert.equal($('collision-legend').hidden,true);
    assert.equal($('collision-debug')['aria-pressed'],'false');
    assert.ok(!filledRects.some(r=>r.color==='#f26f76'&&r.w===5&&r.h===5));
    assert.equal($('mode').hidden,true,'boarding is offered once the car is acquired');
    const atStart = position(); save();
    const originalRaw = storage.get('mmw.v1');
    const east = pad.find(b=>b.dataset.direction==='east'), north = pad.find(b=>b.dataset.direction==='north');
    key(arrow.west);
    assert.deepEqual(physicalPosition(),{...atStart,facing:'west'},'a short direction tap only turns');
    east.onpointerdown(pointer);
    frameFor(140);
    const eastPartial=physicalPosition();
    assert.ok(eastPartial.x>atStart.x && eastPartial.x<atStart.x+0.5 && eastPartial.y===atStart.y,'holding starts continuous motion before crossing a tile boundary');
    document.elementFromPoint = () => north;
    east.onpointermove(pointer); frameFor(180);
    assert.ok(physicalPosition().y<eastPartial.y,'a finger can steer across the pad without lifting');
    east.onpointercancel(pointer); const released = physicalPosition();
    frameFor(350); assert.deepEqual(physicalPosition(),released,'releasing stops at the exact fractional position without a tail');
    const fractionalSave=storage.get('mmw.v1');
    holdKey('ArrowRight',155); assert.ok(physicalPosition().x>released.x,'the next hold continues from the stopped position');
    storage.set('mmw.v1',fractionalSave); click('load'); await pumpUntil(() => !$('save').disabled);
    assert.deepEqual(physicalPosition(),released,'a save restores the exact stopped position');
    storage.set('mmw.v1',originalRaw); click('load'); await pumpUntil(() => !$('save').disabled);
    key('m'); assert.equal($('field-title').textContent,'设施平面图'); assert.ok($('survey-content').children.length);
    key('ArrowRight'); assert.deepEqual(position(),atStart); key('Escape');
    key('j'); assert.match($('field-summary').textContent,/工具包/); key('j');
    key('i'); assert.match($('field-summary').textContent, /尚未取得战车/);
    key('ArrowDown'); assert.deepEqual(position(),atStart); key('Escape'); assert.equal($('map').hidden,false);
    const sampleTerminal = content.maps.r01_lab.objects.find(o => o.id === 'chapter.r01.record');
    await followRoute(p => closeTo(p, sampleTerminal));
    updateMapSignDrawing();
    assert.ok(drawnText.has('样本终端') && !mapSignImage('object-sample-terminal', 32), 'a scene device uses a text-only map sign');
    investigate('样本终端');
    assertInteractionGraphic('样本终端', 'object-sample-terminal');
    assert.match($('interaction-copy').textContent, /腕带编号和屏幕一致/);
    click('interaction-close');
    assert.equal($('interaction-visual').hidden, true);
    const shutter = () => filledRects.filter(mark => mark.color === '#485052');
    function sparkInCycle() {
        let visible = false;
        for (let frame = 0; frame < 13; frame++) {
            render(75);
            visible ||= filledRects.some(mark => mark.color === '#f4feff');
        }
        return visible;
    }
    await walkTo(21, 6);
    const beforeTools = save().flags;
    assert.ok(!beforeTools.R01_TOOLBAG && !beforeTools.R01_ALARM && !beforeTools.R01_BULKHEAD);
    assert.equal(sparkInCycle(), true, 'the damaged cable sparks before the toolbag or alarm event');
    assert.equal(shutter().length, 1, 'the isolation shutter stays closed without repair');
    await walkTo(7, 7);
    updateMapSignDrawing();
    assert.ok(mapSignImage('object-family-toolbag', 32) && !drawnText.has('父亲的工具包'), 'a pickup uses an image-only map sign');
    investigate('工具包');
    assertInteractionGraphic('父亲的工具包', 'object-family-toolbag');
    assert.match($('interaction-copy').textContent, /包扣上刻着修理铺的标记/);
    const tookTools = save();
    assert.ok(tookTools.flags.R01_TOOLBAG);
    assert.ok(tookTools.mapChanges.r01_lab.resolvedIds.includes('chapter.r01.toolbag'));
    if (!$('interaction-close').hidden) click('interaction-close');
    updateMapSignDrawing();
    assert.equal(mapSignImage('object-family-toolbag', 32), false);
    assert.equal($('interact').disabled, true, 'taking the toolbag removes its E prompt');
    key('e');
    assert.equal($('interaction-visual').hidden, true, 'pressing E cannot reopen the collected toolbag');
    assert.deepEqual(component(save(),'inventory.party','inventory'), component(tookTools,'inventory.party','inventory'));
    await walkTo(15, 6); assert.ok(save().flags.R01_ALARM);
    await walkTo(21, 6);
    assert.equal(sparkInCycle(), true, 'collecting the toolbag does not stop the sparks before repair');
    assert.equal(shutter().length, 1, 'only one isolation shutter is drawn');
    investigate('破裂电缆');
    assert.match($('interaction-copy').textContent, /电缆.*隔离门/);
    assert.ok(save().flags.R01_BULKHEAD);
    frameFor(420);
    assert.equal(shutter().length, 0, 'repair retracts the single shutter');
    assert.ok(filledRects.some(mark => mark.color === '#abd799'), 'the repaired cable shows its new splice');
    await walkTo(28, 6);
    assert.ok(save().flags.R01_FALL);
    assert.deepEqual(position(), { x: content.maps.r01_lab.spawns.landing.x, y: content.maps.r01_lab.spawns.landing.y });
    assert.deepEqual([...liftPhases], ['enter', 'travel', 'exit']);
    assert.ok(liftWalkingPhases.has('enter') && liftWalkingPhases.has('exit'), 'show the actor walking at both lift doors');
    assert.ok(!liftWalkingPhases.has('travel'), 'hide the actor inside the closed traveling lift');
    await walkTo(25, 14); render();
    const hangarShade = () => filledRects.some(r => r.color === '#121916' && r.w >= 200 && r.h >= 100);
    assert.ok(hangarShade(),'the maintenance hall must be dark before the switch');
    investigate('备用供电'); render();
    assert.ok(hangarShade(),'closing the switch starts a visible warm-up');
    frameFor(850);
    assert.ok(!hangarShade() && filledRects.some(r => r.color === '#ffe4a3' && r.h === 2),'the hall lights must visibly energize');
    assert.ok(save().flags.R01_POWER);
    await walkTo(30, 16); investigate('车辆状态'); assert.ok(save().flags.R01_FIRST_TANK);
    const firstTank = content.maps.r01_lab.spawns.tank;
    await walkTo(firstTank.x, firstTank.y + 1);
    click('mode'); assert.match($('status').textContent, /驾驶归途/);
    assert.match($('status').textContent, /主炮 12\/32发/);
    const parkedForReturn = component(save(),'vehicle.first','position');
    click('mode');
    await walkTo(22, 16);
    investigate('返回下层');
    assert.match($('loading').textContent, /下行/);
    await pumpUntil(() => !$('save').disabled);
    assert.deepEqual(position(), {x:27,y:7});
    await walkTo(4, 7);
    assert.deepEqual(position(), {x:4,y:7});
    assert.deepEqual(component(save(),'vehicle.first','position'),parkedForReturn);
    await walkTo(27, 7);
    investigate('升降台');
    assert.match($('loading').textContent, /上行/);
    await pumpUntil(() => !$('save').disabled);
    assert.deepEqual(position(), {x:24,y:16});
    assert.ok(save().flags.R01_FALL && save().flags.R01_FIRST_TANK);
    await walkTo(firstTank.x, firstTank.y + 1);
    click('mode');
    await walkTo(35, 15); assert.equal(document.body.dataset.map, 'r01_factory');
    assert.ok(passagePhases.has('departure') && passagePhases.has('arrival'),'a portal shows departure and approach before restoring control');
    await walkTo(12, 13); assert.equal(document.body.dataset.mode, 'battle');
    fight();
    const bossWon = save(); assert.ok(bossWon.flags.R01_H07_BATTLE && bossWon.flags.R01_20MM_REWARD);
    const { tankMapGun } = require('../.preview-build/assets/scripts/game/presentation/shared/TankMapPose');
    const headings = {north:'up',south:'down',east:'right',west:'left'};
    const roof = tankMapGun('item.r01.20mm',headings[component(bossWon,'vehicle.first','position').facing]);
    assert.ok(roof.length && roof.every(p => p.x >= 0 && p.x+p.w <= 32 && p.y >= 0 && p.y+p.h <= 22),
        'the map cannon must use the upper portion of the original 32px tile');
    const mountVisible = () => {
        render();
        const vehicle = drawCalls.find(args => args[0].src === '/v1/tank-map-atlas.png');
        return !!vehicle && roof.every(p => filledRects.some(r => r.color === p.color && r.w === p.w && r.h === p.h
            && r.x === vehicle[5]+p.x && r.y === vehicle[6]+p.y));
    };
    assert.equal(mountVisible(),false);
    click('equipment'); fieldButton(/^装备20mm/); assert.match($('field-summary').textContent, /副炮 20mm/);
    click('field-close'); assert.equal(mountVisible(),true); save(); const equippedRaw = storage.get('mmw.v1');
    click('equipment'); fieldButton(/^卸下20mm/); click('field-close'); assert.equal(mountVisible(),false);
    storage.set('mmw.v1',equippedRaw); click('load'); await pumpUntil(() => !$('save').disabled); assert.equal(mountVisible(),true);
    const parked = component(save(), 'vehicle.first', 'position');
    click('mode'); await walkTo(20, 4); investigate('手摇开关'); assert.ok(save().flags.R01_FACTORY_OPEN);
    await walkTo(parked.x, parked.y); click('mode'); await walkTo(34, 13);
    assert.equal(document.body.dataset.map, 'r01_world');
    const spawn = position();
    assert.ok(chunkRequests.get(chunkURL(spawn)), 'entering the overworld fetches the independent spawn chunk');
    const nextEastStrip = chunkURL({ x: spawn.x + 2 * manifest.size, y: spawn.y });
    await pumpUntil(() => chunkRequests.has(nextEastStrip));
    assert.deepEqual(position(), spawn, 'approaching an edge preloads beyond the active window before crossing');
    assert.ok(chunkRequests.size <= 16, 'a starting corner needs at most the active window and adjacent preload strips');
    const merchantChunk = chunkURL(content.maps.r01_world.objects.find(object => object.id === 'npc.r01.merchant.shazhou'));
    assert.ok(!chunkRequests.has(merchantChunk), 'the distant caravan chunk stays unloaded on initial overworld entry');
    assert.ok(chunkRequests.size < Object.keys(manifest.chunks).length, 'entering the overworld fetches only a local window');
    render(); assert.ok(drawCalls.length > 500, 'actual map layers must render');
    const initial = save(), initialRaw = storage.get('mmw.v1');
    click('mode'); const off = physicalPosition(); render();
    const stationaryTank = drawCalls.find(args=>args[0].src==='/v1/tank-map-atlas.png');
    const justDismounted = drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');
    assert.ok(stationaryTank && justDismounted);
    assert.deepEqual(justDismounted.slice(5,7),stationaryTank.slice(5,7),'the first dismount frame draws the actor at the parked vehicle');
    holdKey('ArrowDown',155);
    const partial = physicalPosition();
    assert.ok(partial.y>off.y && partial.y<off.y+0.5,'a walking character can stop between tile centers');
    const tankDraw = drawCalls.find(args => args[0].src === '/v1/tank-map-atlas.png'); assert.ok(tankDraw);
    assert.deepEqual(tankDraw.slice(7,9),[32,32],'map tank must match a single 32px tile');
    const heroDraw=drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');assert.ok(heroDraw);
    assert.deepEqual(heroDraw.slice(7,9),[32,32],'map hero must share the original one-cell scale');
    const tankAnchor=component(initial,'vehicle.first','position'), offsetY=(partial.y-tankAnchor.y)*32;
    assert.ok(Math.abs(heroDraw[5]-tankDraw[5]-(partial.x-tankAnchor.x)*32)<=1,'walking and parking share map coordinates');
    assert.ok(Math.abs(heroDraw[6]-tankDraw[6]-offsetY)<=1,'canvas renders the exact fractional position');
    frameFor(300);
    const stoppedHero=drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');
    const parkedTank=drawCalls.find(args=>args[0].src==='/v1/tank-map-atlas.png');
    assert.equal(stoppedHero[6]-parkedTank[6],heroDraw[6]-tankDraw[6],'the rendered character stops at release without gliding');
    const idle = tankData.frames[tankData.animations['down.idle'].frames[0]].frame;
    assert.deepEqual(tankDraw.slice(1, 5), [idle.x, idle.y, idle.w, idle.h], 'parked tank must stay idle while the hero walks');
    storage.set('mmw.v1',initialRaw); click('load'); await pumpUntil(() => !$('save').disabled);
    assert.deepEqual(save(),initial);

    // Cancelling the automatic approach outside the house must not enter or talk later.
    click('home');
    await pumpUntil(()=>delays.size>0);
    assert.ok([...delays.values()].every(delay=>delay.ms===280),'automatic routes must share the slower movement interval');
    const { room: fatherRoom, object: father } = townFacility('facility.r01.father');
    const fatherDoor = content.maps.r01_town.portals.find(portal => portal.targetMapId === fatherRoom.id);
    assert.ok(fatherDoor, 'Missing father house doorway in town');
    const doorBounds = fatherDoor.trigger || { ...fatherDoor, width:1, height:1 };
    const approachingHouse = () => document.body.dataset.map === 'r01_town' && closeTo(position(), doorBounds);
    await pumpUntil(() => approachingHouse() && delays.size > 0, 1000, true);
    assert.ok(roadBattles>0,'home navigation must encounter on the main road before reporting home');
    assert.equal(readRecyclerConversation, true, 'the road encounter must present actual speaker changes');
    assert.doesNotMatch($('progress').textContent, /已报平安/);
    key('ArrowUp'); const cancelledAt = position(); assert.equal(approachingHouse(), true);
    await drainTravel();
    assert.deepEqual(position(), cancelledAt); assert.equal(save().flags.R01_HOME, undefined);
    assert.equal(document.body.dataset.map,'r01_town');
    click('home'); await pumpUntil(() => /第一章已完成/.test($('progress').textContent));
    const rested = save();
    assert.equal(rested.flags.R01_FATHER_NEWS, true); assert.equal(rested.flags.R01_HOME, true);
    assert.equal(hero(rested).hp, hero(rested).maxHp);
    assert.equal(rested.map.mapId, fatherRoom.id);
    assert.ok(closeTo(position(),father),'Automatic home should talk to father within reach');
    render();
    assert.equal(canvasTransform[0], canvasTransform[3], 'town rooms must use the same scale on both axes');
    assert.ok(canvasTransform[0] > 1, 'small town rooms should fill more of the stage');
    assert.equal($('interaction-visual').hidden, true, 'the reunion opens with narration');
    assert.match($('interaction-copy').textContent, /放下扳手/);
    click('interaction-next');
    assertInteractionGraphic('父亲', 'speaker-father');
    holdKey('ArrowRight', 400);
    assert.equal(save().commandSequence, rested.commandSequence, 'movement must pause during a conversation');
    assertInteractionGraphic('父亲', 'speaker-father');
    key('e');
    assertInteractionGraphic('主角', 'speaker-hero');
    key('Enter');
    assertInteractionGraphic('父亲', 'speaker-father');
    finishInteraction();
    assert.equal(save().commandSequence, rested.commandSequence, 'reading the reunion must not repeat the chapter event');
    if (!$('field-panel').hidden) click('field-close');
    const parkedAfterHome = component(rested,'vehicle.first','position');
    assert.equal(parkedAfterHome.mapId,'r01_town','Returning home on foot should leave the tank outdoors');
    await through('r01_town');
    await walkTo(parkedAfterHome.x,parkedAfterHome.y); click('mode');
    assert.match($('status').textContent,/驾驶/);
    const { room: garage, object: carShop } = townFacility('facility.r01.vehicle');
    await through(garage.id);
    assert.equal(component(save(),'vehicle.first','position').mapId,garage.id,'A drivable garage should contain the tank');
    await followRoute(p => closeTo(p,carShop) && !portalAt(garage,p));
    investigate(carShop.label);
    finishInteraction();
    if (vehicle(rested).ammo < Number(ammoStatus()[2])) { fieldButton(/^装填主炮/); assert.ok(vehicle(save()).ammo > vehicle(rested).ammo); }
    const shopArmor = $('field-actions').children.find(b => /^补装甲/.test(b.textContent));
    if (shopArmor && !shopArmor.disabled) shopArmor.click();
    click('field-close');
    await through('r01_town');
    assert.match($('status').textContent,/驾驶/);

    click('explore'); await pumpUntil(() => document.body.dataset.mode === 'battle'); await drainTravel(); render();
    assert.equal(document.body.dataset.encounter,'true');assert.equal($('encounter-flash').hidden,false);assert.equal($('battle').hidden,true);
    assert.ok(playedSounds.includes('/v1/battle-encounter.mp3'));
    const encountersPlayed=playedSounds.filter(p=>p==='/v1/battle-encounter.mp3').length;animateBattle();
    assert.equal(document.body.dataset.encounter,'false');assert.equal($('encounter-flash').hidden,true);
    assert.equal(playedSounds.filter(p=>p==='/v1/battle-encounter.mp3').length,encountersPlayed);
    assert.equal((await get('/v1/battle-encounter.mp3')).headers.get('content-type'),'audio/mpeg');
    const encounterAt = position(), startingAmmo = ammo();
    assert.equal($('save').disabled, true); assert.equal($('targets').children.length,0);
    assert.equal($('battle-log').textContent,'');
    assert.ok(drawCalls.some(args => args[0].src === '/v1/monsters-atlas.png'));
    key('1');assert.equal($('main').hidden,false);key('Enter');
    assert.ok($('targets').children.length>=1);assert.ok($('menu-context').textContent.length);
    click('back');click('back');assert.equal($('battle-log').textContent,'');assert.equal(ammo(),startingAmmo);
    click('attack');assert.equal($('personal').hidden,true);assert.equal($('secondary').hidden,false);assert.equal($('special').hidden,false);
    assert.equal($('secondary').disabled,false);assert.equal($('special').disabled,true);click('back');
    click('boarding');click('back');assert.equal($('battle-log').textContent,'');
    command('disembark');animateBattle();assert.match($('battle-party').textContent,/徒步中/);
    assert.ok(drawCalls.some(args=>args[0].src==='/v1/hero-atlas.png'));
    click('attack');assert.equal($('main').hidden,true);assert.equal($('secondary').hidden,true);assert.equal($('special').hidden,true);assert.equal($('personal').disabled,false);click('back');
    command('board');animateBattle();assert.match($('battle-party').textContent,/归途 SP/);
    command('defend'); animateBattle(); assert.equal(ammo(), startingAmmo); assert.match($('battle-log').textContent, /防御/);
    assert.match($('battle-party').textContent,/主角 HP.*归途 SP/);
    const armor = $('battle-party').textContent.match(/SP (\d+)\/(\d+)/); assert.ok(armor);
    if (Number(armor[1]) < Number(armor[2])) {
        command('repair');animateBattle();
    } else {
        click('items');
        assert.equal($('repair').disabled, true, 'unpenetrated armor needs no repair');
        click('back');
        assert.match($('battle-log').textContent, /未能击穿装甲/);
    }
    command('main',true); assert.equal($('main').disabled, true); animateBattle(); assert.equal(ammo(), startingAmmo - 1);
    if ($('finish').hidden) { command('disembark');animateBattle();command('personal'); animateBattle(); assert.equal(ammo(), startingAmmo - 1); }
    for (let i = 0; i < 40 && $('finish').hidden; i++) {
        command(/徒步中/.test($('battle-party').textContent)?'personal':ammo()>0?'main':'disembark');animateBattle();
    }
    assert.equal($('battle-heading').textContent, '战斗胜利'); assert.equal($('battle-actions').hidden, true);
    assert.match($('battle-caption').textContent,/秒后返回大地图/);
    for(let i=0;i<27;i++)render(100);
    assert.equal(document.body.dataset.mode,'battle','victory rewards must remain readable');
    for(let i=0;i<2;i++)render(100);
    assert.equal(document.body.dataset.mode, 'exploration'); assert.deepEqual(position(), encounterAt);
    const won = save(), wonRaw = storage.get('mmw.v1');
    assert.ok(hero(won).experience > (hero(rested).experience || 0));
    assert.equal(won.map.safeDistance, 6); assert.equal(won.ecs.entities.length, 3);
    holdKey('ArrowRight',155);
    const beforeRestore = save();
    assert.notDeepEqual(beforeRestore, won);
    const savedChunk = chunkURL(encounterAt);
    failChunk = savedChunk;
    storage.set('mmw.v1', wonRaw); click('load');
    await pumpUntil(() => !$('save').disabled && /读档失败/.test($('interaction-copy').textContent));
    assert.deepEqual(save(), beforeRestore, 'a failed chunk read leaves the original application and save state intact');
    failChunk = undefined;

    const previousReadCount = chunkRequests.get(savedChunk);
    const releaseChunk = delayChunk(savedChunk);
    storage.set('mmw.v1', wonRaw); click('load');
    await pumpUntil(() => blockedChunk.started);
    assert.equal($('save').disabled, true, 'restoring waits for the selected save’s actual chunk files');
    assert.equal($('loading').textContent, '正在读取存档…');
    releaseChunk();
    await pumpUntil(() => !$('save').disabled);
    blockedChunk = undefined;
    assert.deepEqual(save(), won);
    assert.ok(chunkRequests.get(savedChunk) > previousReadCount, 'a new application request reads its own chunk window');
    for (const corrupt of ['{broken', '{"version":"wrong"}']) {
        storage.set('mmw.v1', corrupt); click('load');
        assert.match($('interaction-copy').textContent, /读档失败，当前进度保留/);
        assert.deepEqual(save(), won, 'bad saves cannot replace the active application');
    }
    if (/徒步/.test($('status').textContent)) click('mode');
    await walkTo(169,53,true);
    assert.ok(chunkRequests.get(merchantChunk), 'approaching the distant caravan fetches its chunk');
    assert.equal(document.body.dataset.map,'r01_world','The route to camp parking must stay on the overworld');
    assert.deepEqual(position(),{x:169,y:53},'The vehicle route must reach the camp parking spot');
    assert.match($('status').textContent,/驾驶/,'The caravan approach should arrive in the tank');
    click('mode');
    const merchant = content.maps.r01_world.objects.find(o => o.id === 'npc.r01.merchant.shazhou');
    await walkTo(merchant.x,merchant.y,true);
    assert.ok(closeTo(position(),merchant),`Merchant is out of reach at ${$('location').textContent}: ${$('interaction-copy').textContent}`);
    investigate(merchant.label);
    finishInteraction();
    assert.match($('field-summary').textContent,/砂舟/);
    const beforeCamp = save(); fieldButton(/^应急包 40G/); const bought = save();
    assert.equal(money(bought), money(beforeCamp)-40);
    assert.equal(component(bought,'inventory.party','inventory').campPurchases['item.r01.emergency_pack'],1);
    await verifyNpcPortraits(bought);
    assert.equal((await fetch(url + '/../../package.json')).status, 404);
    for (const asset of ['world-atlas', 'town-atlas', 'hero-atlas', 'tank-map-atlas', 'tank-battle-atlas', 'monsters-atlas',
        'interaction/object-sample-terminal', 'interaction/object-family-toolbag',
        'interaction/speaker-hero', 'interaction/speaker-father', 'interaction/speaker-recycler']) {
        const bytes = new Uint8Array(await (await get(`/v1/${asset}.png`)).arrayBuffer());
        assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    }
    console.log('Chapter DOM walkthrough passed: 29 individually bound NPC portraits, object artwork, speaker changes, laboratory escape, H-07, return home, shops, battle actions, independent world chunks and save/load.');
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { child.kill(); });
