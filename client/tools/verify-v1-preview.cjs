/* Executes the served first-playable bundle using normal DOM controls.
 * This checks application integration, not real browser or Creator rendering. */
const assert = require('node:assert/strict');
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
    const html = await (await get('/')).text();
    const content = await (await get('/v1/region01.json')).json();
    const tankData = await (await get('/v1/tank-animations.json')).json();
    const heroData = await (await get('/v1/hero-animations.json')).json();
    const elements = new Map(), documentEvents = new Map(), windowEvents = new Map(), storage = new Map(), delays = new Map();
    let now = 1000, nextDelay = 0, animationFrame, drawCalls = [], filledRects = [], fillStyle = '';
    const playedSounds=[];
    class Audio {constructor(src){this.src=src;}play(){playedSounds.push(this.src);return Promise.resolve();}}
    const context = new Proxy({}, {
        get: (_, key) => key === 'drawImage' ? (...args) => drawCalls.push(args)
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
    const pad = ['north', 'east', 'south', 'west'].map(direction => { const e = new Element(direction); e.dataset.direction = direction; return e; });
    const document = {
        body: { dataset: {} }, getElementById: $, querySelectorAll: () => pad, createElement: () => new Element(''),
        addEventListener: (name, callback) => documentEvents.set(name, callback),
    };
    const demo = process.argv.includes('--demo');
    const window = { addEventListener: (name, callback) => windowEvents.set(name, callback), prompt: () => '铁豆',
        ...(demo ? {location:{search:'?battle=1'}} : {}) };
    class Image {
        set src(value) { this.source = value; queueMicrotask(() => this.onload?.()); }
        get src() { return this.source; }
    }
    const realm = vm.createContext({
        document, window, Image, Audio, console, URLSearchParams, performance: { now: () => now },
        fetch: resource => fetch(new URL(resource, url)),
        requestAnimationFrame: callback => { animationFrame = callback; },
        setTimeout: (callback, ms) => {
            if (ms > 100 && ms !== 280) return setTimeout(callback, ms);
            const id = `travel.${++nextDelay}`; delays.set(id, { callback, ms }); return id;
        },
        clearTimeout: id => { if (!delays.delete(id)) clearTimeout(id); },
        localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)) },
    });
    vm.runInContext(await (await get('/bundle.js')).text(), realm, { timeout: 3000 });
    let roadBattles = 0;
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
            const next = delays.entries().next().value;
            if (next) { delays.delete(next[0]); now += next[1].ms; next[1].callback(); }
            else await new Promise(resolve => setTimeout(resolve, 5));
        }
        throw new Error(`UI condition timed out: ${$('location').textContent}; ${$('message').textContent}; ${$('startup').textContent}`);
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
    const render = (advance = 0) => { now += advance; drawCalls = []; filledRects = []; const callback = animationFrame; assert.ok(callback); callback(now); };
    const animateBattle = () => { for (let i = 0; i < 200 && document.body.dataset.presenting === 'true'; i++) render(100); assert.notEqual(document.body.dataset.presenting, 'true'); };
    const position = () => {
        const match = $('location').textContent.match(/· (-?\d+), (-?\d+)/); assert.ok(match); return { x: Number(match[1]), y: Number(match[2]) };
    };
    const save = () => { click('save'); return JSON.parse(storage.get('mmw.v1')); };
    const component = (s, id, name) => s.ecs.entities.find(e => e.components.identity.persistentId === id).components[name];
    const hero = s => component(s, 'actor.protagonist', 'actor');
    const vehicle = s => component(s, 'vehicle.first', 'vehicle');
    const money = s => component(s, 'inventory.party', 'inventory').money;
    const ammo = () => Number($('status').textContent.match(/主炮 (\d+)发/)[1]);
    const { findRoute } = require('../.preview-build/assets/scripts/game/application/Navigation');
    function fieldButton(pattern) {
        while (!$('field-navigation').hidden && !$('field-prev').disabled) click('field-prev');
        for (;;) {
            const button = $('field-actions').children.find(b => pattern.test(b.textContent));
            if (button) { assert.equal(button.disabled,false,button.textContent); button.click(); return; }
            if ($('field-navigation').hidden || $('field-next').disabled) break;
            click('field-next');
        }
        assert.fail('Field menu is missing '+String(pattern));
    }
    function investigate(label) {
        click('interact');
        if ($('field-summary').textContent === '选择调查对象') fieldButton(new RegExp(label));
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
    // Use the public direction pad for each step, including all portal and encounter triggers.
    async function walkTo(x, y, fightEnRoute = false) {
        const mapId = document.body.dataset.map, map = content.maps[mapId];
        const route = findRoute(map, position(), p => p.x === x && p.y === y, /驾驶/.test($('status').textContent) ? 'drive' : 'walk');
        for (const direction of route) {
            pad.find(e => e.dataset.direction === direction).click();
            if (document.body.dataset.mode === 'battle') {
                if (!fightEnRoute) return;
                fight();
            }
            if ($('save').disabled) await pumpUntil(() => !$('save').disabled);
            if (document.body.dataset.map !== mapId) return;
        }
    }

    await pumpUntil(() => $('startup').hidden && !$('save').disabled, 1000);
    if (demo) {
        await pumpUntil(() => document.body.dataset.mode === 'battle', 3000);
        await drainTravel(); render(); animateBattle();
        assert.doesNotMatch($('progress').textContent, /已报平安/);
        assert.ok(drawCalls.some(args => args[0].src === '/v1/battle-backgrounds.png'));
        click('battle-speed'); assert.match($('battle-speed').textContent, /2×/);
        assert.equal($('battle-log').textContent,'','a fresh battle has no action records');
        command('main'); assert.equal($('main').disabled, true);
        click('battle-skip'); assert.notEqual(document.body.dataset.presenting, 'true');
        click('battle-sound'); assert.match($('battle-sound').textContent, /关/);
        click('battle-motion'); assert.match($('battle-motion').textContent, /关/);
        console.log('Direct battle preview passed: chapter opening to H-07 through ordinary game commands, battle background and playback controls.');
        return;
    }
    assert.equal(document.body.dataset.map, 'r01_lab'); assert.equal(document.body.dataset.mode, 'exploration');
    assert.match($('progress').textContent, /工具包/);
    assert.equal($('mode').hidden,true,'boarding is offered once the car is acquired');
    const atStart = position();
    const east = pad.find(b=>b.dataset.direction==='east'), north = pad.find(b=>b.dataset.direction==='north');
    const pointer = {pointerId:3,button:0,clientX:1,clientY:1};
    east.onpointerdown(pointer); assert.deepEqual(position(),{x:atStart.x+1,y:atStart.y});
    document.elementFromPoint = () => north;
    east.onpointermove(pointer); assert.deepEqual(position(),{x:atStart.x+1,y:atStart.y-1},'a finger can steer across the pad without lifting');
    east.onpointercancel(pointer); const released = position(); render(100); render(100); render(100); assert.deepEqual(position(),released);
    key('ArrowDown'); key('ArrowLeft'); assert.deepEqual(position(),atStart);
    key('m'); assert.equal($('field-title').textContent,'设施平面图'); assert.ok($('survey-content').children.length);
    key('ArrowRight'); assert.deepEqual(position(),atStart); key('Escape');
    key('j'); assert.match($('field-summary').textContent,/工具包/); key('j');
    key('i'); assert.match($('field-summary').textContent, /尚未取得战车/);
    key('ArrowDown'); assert.deepEqual(position(),atStart); key('Escape'); assert.equal($('map').hidden,false);
    await walkTo(7, 7); investigate('工具包'); assert.ok(save().flags.R01_TOOLBAG);
    await walkTo(15, 6); assert.ok(save().flags.R01_ALARM);
    await walkTo(21, 7); investigate('隔离门'); assert.ok(save().flags.R01_BULKHEAD);
    await walkTo(29, 7); assert.ok(save().flags.R01_FALL);
    await walkTo(25, 14); investigate('备用供电'); assert.ok(save().flags.R01_POWER);
    await walkTo(30, 16); investigate('车辆状态'); assert.ok(save().flags.R01_FIRST_TANK);
    click('mode'); assert.match($('status').textContent, /驾驶归途/);
    await walkTo(35, 15); assert.equal(document.body.dataset.map, 'r01_factory');
    await walkTo(12, 13); assert.equal(document.body.dataset.mode, 'battle');
    fight();
    const bossWon = save(); assert.ok(bossWon.flags.R01_H07_BATTLE && bossWon.flags.R01_20MM_REWARD);
    const mountVisible = () => { render(); return filledRects.some(r => r.color === '#806540' && r.w === 2 && r.h === 2); };
    assert.equal(mountVisible(),false);
    click('equipment'); fieldButton(/^装备20mm/); assert.match($('field-summary').textContent, /副炮 20mm/);
    click('field-close'); assert.equal(mountVisible(),true); save(); const equippedRaw = storage.get('mmw.v1');
    click('equipment'); fieldButton(/^卸下20mm/); click('field-close'); assert.equal(mountVisible(),false);
    storage.set('mmw.v1',equippedRaw); click('load'); await settle(); assert.equal(mountVisible(),true);
    const parked = component(save(), 'vehicle.first', 'position');
    click('mode'); await walkTo(20, 4); investigate('手摇开关'); assert.ok(save().flags.R01_FACTORY_OPEN);
    await walkTo(parked.x, parked.y); click('mode'); await walkTo(34, 13);
    assert.equal(document.body.dataset.map, 'r01_world');
    render(); assert.ok(drawCalls.length > 500, 'actual map layers must render');
    const initial = save(), initialRaw = storage.get('mmw.v1');
    click('mode'); const off = position(); key('ArrowDown'); render(100);
    assert.deepEqual(position(), { x: off.x, y: off.y + 1 });
    const tankDraw = drawCalls.find(args => args[0].src === '/v1/tank-map-atlas.png'); assert.ok(tankDraw);
    assert.deepEqual(tankDraw.slice(7,9),[32,32],'map tank must match a single 32px tile');
    const heroDraw=drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');assert.ok(heroDraw);
    assert.deepEqual(heroDraw.slice(7,9),[32,32],'map hero must share the original one-cell scale');
    const tankAnchor = component(initial, 'vehicle.first', 'position'), offsetY = (off.y - tankAnchor.y) * 32;
    assert.equal(heroDraw[5]-tankDraw[5], (off.x-tankAnchor.x)*32, 'parking and walking share a grid');
    assert.ok(heroDraw[6]-tankDraw[6]>offsetY&&heroDraw[6]-tankDraw[6]<offsetY+32,'the first rendered step must be between cells rather than teleport');
    render(100);
    const slowWalk=drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');
    assert.deepEqual(slowWalk.slice(1,5),heroDraw.slice(1,5),'walk pose must hold for 240ms at half rate');
    render(40);
    const nextWalk=drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');
    const secondWalkFrame=heroData.frames[heroData.animations['escape.down.walk'].frames[1]].frame;
    assert.deepEqual(nextWalk.slice(1,5),[secondWalkFrame.x,secondWalkFrame.y,secondWalkFrame.w,secondWalkFrame.h]);
    render(40);
    const arrivedHero=drawCalls.find(args=>args[0].src==='/v1/hero-atlas.png');
    const parkedTank=drawCalls.find(args=>args[0].src==='/v1/tank-map-atlas.png');
    assert.equal(arrivedHero[6]-parkedTank[6],offsetY+32,'the visual step must arrive at its exact grid target after 280ms');
    const idle = tankData.frames[tankData.animations['down.idle'].frames[0]].frame;
    assert.deepEqual(tankDraw.slice(1, 5), [idle.x, idle.y, idle.w, idle.h], 'parked tank must stay idle while the hero walks');
    storage.set('mmw.v1', initialRaw); click('load'); await settle();
    assert.deepEqual(save(), initial);
    click('mode');
    documentEvents.get('keydown')({key:'ArrowDown',repeat:false,preventDefault(){},target:document.body});
    const heldStart=position();render(100);render(100);
    assert.deepEqual(position(),heldStart,'holding a direction for 200ms must not repeat a step');
    render(80);assert.equal(position().y,heldStart.y+1,'held movement repeats after 280ms');
    documentEvents.get('keyup')({key:'ArrowDown'});const releasedAt=position();render(100);
    assert.deepEqual(position(),releasedAt,'release stops movement');
    storage.set('mmw.v1',initialRaw);click('load');await settle();

    // Cancel during the final navigation delay: arrival must not later trigger the father interaction.
    click('home');
    await pumpUntil(()=>delays.size>0);
    assert.ok([...delays.values()].every(delay=>delay.ms===280),'automatic routes must share the slower movement interval');
    const father = content.maps.r01_town.objects.find(o => o.id === 'facility.r01.father');
    const nearFather = () => {
        const p = position();
        return document.body.dataset.map === 'r01_town' && p.x >= father.x - 1 && p.x <= father.x + 1 && p.y >= father.y - 1 && p.y <= father.y + 1;
    };
    await pumpUntil(() => nearFather() && delays.size > 0, 1000, true);
    assert.ok(roadBattles>0,'home navigation must encounter on the main road before reporting home');
    assert.doesNotMatch($('progress').textContent, /已报平安/);
    key('ArrowUp'); const cancelledAt = position(); assert.equal(nearFather(), true);
    await drainTravel();
    assert.deepEqual(position(), cancelledAt); assert.equal(save().flags.R01_HOME, undefined);
    click('home'); await pumpUntil(() => /第一章已完成/.test($('progress').textContent));
    const rested = save();
    assert.equal(rested.flags.R01_FATHER_NEWS, true); assert.equal(rested.flags.R01_HOME, true);
    assert.equal(hero(rested).hp, hero(rested).maxHp);
    const carShop = content.maps.r01_town.objects.find(o => o.id === 'facility.r01.vehicle');
    await walkTo(carShop.x,carShop.y); investigate(carShop.label);
    if (vehicle(rested).ammo < 12) { fieldButton(/^装填主炮/); assert.ok(vehicle(save()).ammo > vehicle(rested).ammo); }
    const shopArmor = $('field-actions').children.find(b => /^补装甲/.test(b.textContent));
    if (shopArmor && !shopArmor.disabled) shopArmor.click();
    click('field-close');
    const inTown = component(rested,'vehicle.first','position');
    await walkTo(inTown.x,inTown.y); click('mode'); assert.match($('status').textContent,/驾驶/);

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
    key('ArrowRight'); assert.notDeepEqual(position(), encounterAt);
    storage.set('mmw.v1', wonRaw); click('load'); await settle(); assert.deepEqual(save(), won);
    for (const corrupt of ['{broken', '{"version":"wrong"}']) {
        storage.set('mmw.v1', corrupt); click('load');
        assert.match($('message').textContent, /读档失败，当前进度保留/);
        assert.deepEqual(save(), won, 'bad saves cannot replace the active application');
    }
    if (/徒步/.test($('status').textContent)) click('mode');
    await walkTo(169,53,true);
    click('mode');
    const merchant = content.maps.r01_world.objects.find(o => o.id === 'npc.r01.merchant.shazhou');
    await walkTo(merchant.x,merchant.y,true); investigate(merchant.label);
    assert.match($('field-summary').textContent,/砂舟/);
    const beforeCamp = save(); fieldButton(/^应急包 40G/); const bought = save();
    assert.equal(money(bought), money(beforeCamp)-40);
    assert.equal(component(bought,'inventory.party','inventory').campPurchases['item.r01.emergency_pack'],1);
    assert.equal((await fetch(url + '/../../package.json')).status, 404);
    for (const asset of ['world-atlas', 'town-atlas', 'hero-atlas', 'tank-map-atlas', 'tank-battle-atlas', 'monsters-atlas']) {
        const bytes = new Uint8Array(await (await get(`/v1/${asset}.png`)).arrayBuffer());
        assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    }
    console.log('Chapter DOM walkthrough passed: laboratory escape, boarding, H-07, installing the recovered cannon, opening the surface ramp, road encounters, reporting home, vehicle shop, battle actions, save/load and merchant camp purchase.');
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { child.kill(); });
