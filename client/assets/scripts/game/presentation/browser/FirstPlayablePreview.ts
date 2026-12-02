import { GameApplication } from '../../application/GameApplication';
import { findRoute } from '../../application/Navigation';
import { BrowserScenePort } from '../../infrastructure/browser/BrowserScenePort';
import type { Facing, Point } from '../../content/definitions/MapDefinition';
import type { V1Content } from '../../content/definitions/V1Content';
import type { PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import { enemies } from '../../content/definitions/BattleDefinition';
import { tankTrackPatches } from '../shared/TankTrackMotion';
import { tankMapGun, tankMapPose, TANK_MAP_SCALE } from '../shared/TankMapPose';
import { MAP_TILE_SIZE, MAP_MOVE_TAIL_MS, MAP_MOVEMENT_FRAME_RATE, MAP_MOVE_REPEAT_SECONDS, mapUnitRect } from '../shared/MapScale';
import { MapMovement, mapCamera } from '../shared/MapMovement';
import type { TrackMotion } from '../shared/TankTrackMotion';
import { BattlePlayback } from '../shared/BattlePlayback';
import { battleLog } from '../shared/BattleLog';
import { BattleMenu } from '../shared/BattleMenu';
import { encounterStatus } from '../shared/EncounterStatus';
import { bagSummary, conversationTopics, fieldConcealed, fieldPortrait, nearbyObjects } from '../shared/FieldGuide';
import { chapterObjective } from '../../simulation/systems/ChapterSystem';
import { chapterActions, equipmentSummary } from '../../simulation/ChapterServices';
import { vehicleName } from '../../simulation/systems/VehicleSystem';
import { battleEnemySlot, battleRegion, composeBattleScene } from '../shared/BattleScene';
import type { BattleVisualData, BattleContact, BattleMuzzle } from '../shared/BattleScene';

interface Rect { x: number; y: number; w: number; h: number }
interface Animations { meta?: { trackMotion?: TrackMotion; mapAnimationMode?: string; battleContact?: BattleContact; battleMuzzle?: BattleMuzzle }; frames: Record<string, { frame: Rect; atlas?: string }>; animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }> }
interface Monsters { monsters: Array<{ id: string; frames: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } }> }> }
const directions: Record<string, Facing> = { ArrowUp: 'north', w: 'north', ArrowRight: 'east', d: 'east', ArrowDown: 'south', s: 'south', ArrowLeft: 'west', a: 'west' };
const directionKeys = { north: 'up', east: 'right', south: 'down', west: 'left' } as const;
function frame(data: Animations, clipName: string, time: number): { frame: Rect; atlas?: string } {
    const clip = data.animations[clipName], total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? time % total : Math.min(time, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return data.frames[clip.frames[i]];
}

/** Real GameApplication state rendered through Canvas/DOM. No gameplay state is owned here. */
export async function startFirstPlayablePreview(): Promise<void> {
    const $ = (id: string): HTMLElement => document.getElementById(id)!;
    const json = async <T>(name: string): Promise<T> => {
        const response = await fetch(`/v1/${name}.json`); if (!response.ok) throw new Error(`加载失败：${name}`); return response.json() as Promise<T>;
    };
    const image = (name: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
        const value = new Image(); value.onload = () => resolve(value); value.onerror = () => reject(new Error(`图像加载失败：${name}`)); value.src = `/v1/${name}.png`;
    });
    try {
        const [content, heroData, tankData, monsterData, worldAtlas, townAtlas, interiorAtlas, heroAtlas, tankMap, tankBattle, monsterAtlas, battleData, battleBackgrounds, battleEffects] = await Promise.all([
            json<V1Content>('region01'), json<Animations>('hero-animations'), json<Animations>('tank-animations'), json<Monsters>('monsters-animations'),
            image('world-atlas'), image('town-atlas'), image('interior-atlas'), image('hero-atlas'), image('tank-map-atlas'), image('tank-battle-atlas'), image('monsters-atlas'),
            json<BattleVisualData>('battle-data'), image('battle-backgrounds'), image('battle-effects'),
        ]);
        const residents: Record<string,HTMLImageElement> = {};
        await Promise.all(['merchant','guard','assistant'].flatMap(role => [0,1].map(async i => { residents[role+i] = await image('npc-'+role+i); })));
        const mapCanvas = $('map') as HTMLCanvasElement, mapContext = mapCanvas.getContext('2d')!;
        const battleCanvas = $('battle-canvas') as HTMLCanvasElement, battleContext = battleCanvas.getContext('2d')!;
        let app: GameApplication, off: (() => void) | undefined, instance = '', selectedTarget = '';
        let movedAt = -10000, movedMode = '', attackedAt = -10000, generation = 0, autoBattle = false;
        let trackClock = 0, walkClock = 0, mapDrawAt = performance.now();
        let movement = new MapMovement(), latestSnapshot: ReadonlyData<Snapshot>;
        let playback = new BattlePlayback(), battleDrawAt = performance.now(), presentationStamp = '';
        let menu = new BattleMenu();
        const menuButtons = ['attack', 'items', 'main', 'secondary', 'special', 'personal', 'defend', 'heal', 'repair', 'flee', 'boarding', 'board', 'disembark', 'confirm', 'back'];
        let requestedBattleDemo = typeof window.location !== 'undefined' && new URLSearchParams(window.location.search).has('battle');
        let cancelBattleDemo = false;
        const sceneAssets = { hero: heroData, tank: tankData, monsters: monsterData, battle: battleData };
        const battleImages: Record<string, HTMLImageElement> = { 'hero-atlas': heroAtlas, 'tank-battle-atlas': tankBattle,
            'monsters-atlas': monsterAtlas, 'battle-backgrounds': battleBackgrounds, 'battle-effects': battleEffects };
        const sounds: Record<string, HTMLAudioElement> = {};
        if (typeof Audio !== 'undefined') for (const [name, resource] of Object.entries(battleData.sounds)) {
            const clip = new Audio(`/v1/${/\.(wav|mp3|ogg)$/i.test(resource) ? resource : `${resource}.wav`}`); clip.volume = .32; sounds[name] = clip;
        }
        let held: string[] = [], previous = performance.now(), accumulator = 0;
        const actor = (s = app.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = (s = app.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const inventory = (s = app.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        const message = (text: string): void => { $('message').textContent = text; };
        const port = new BrowserScenePort((_, id) => { instance = id; held = []; movedAt = -10000; mapDrawAt = performance.now(); });
        let fieldId: string | null = null;
        const send = (command: PlayerCommand): void => {
            if (command.type === 'Move' || command.type === 'ChangeTravelMode') fieldId = null;
            const result = app.send(command); if (!result.ok) message(result.error || '命令失败');
        };
        function battleAction(action: BattleAction): void {
            const battle = app.snapshot.battle; if (!battle || playback.busy) return;
            const result = app.send({ type: 'BattleAction', battleId: battle.id, action });
            if (!result.ok) message(result.error || '战斗命令失败');
        }
        function finishBattle(): void {
            const battle = app.snapshot.battle;
            if (battle?.phase === 'result' && !playback.busy) send({ type: 'FinishBattle', battleId: battle.id });
        }
        function choose(id: string): void {
            const s = app.snapshot, action = menu.choose(id, s, s.battle?.phase === 'command' && !playback.busy);
            selectedTarget = menu.target;
            if (action) battleAction(action); else project(s);
        }
        function project(snapshot: ReadonlyData<Snapshot>): void {
            const hero = actor(snapshot), vehicle = tank(snapshot).vehicle!, bag = inventory(snapshot), battle = snapshot.battle;
            $('location').textContent = `${content.maps[snapshot.map.mapId].title} · ${hero.position!.x}, ${hero.position!.y}`;
            const car = !snapshot.flags.R01_WAKE || snapshot.flags.R01_FIRST_TANK ? `　SP ${battle ? playback.sp : vehicle.sp}/${vehicle.maxSp}　主炮 ${vehicle.ammo}发` : '';
            $('status').textContent = `${hero.driver!.mode === 'drive' ? '驾驶'+vehicleName(vehicle) : '徒步'}　Lv.${hero.actor!.level}　HP ${battle ? playback.hp : hero.actor!.hp}/${hero.actor!.maxHp}${car}${battle ? '' : `　${bag.money}G　经验 ${hero.actor!.experience || 0}`}`;
            $('battle-party').textContent = `主角 HP ${playback.hp}/${hero.actor!.maxHp}${playback.mode === 'drive' ? `　${vehicleName(vehicle)} SP ${playback.sp}/${vehicle.maxSp}` : '　徒步中'}\n主炮 ${vehicle.ammo} 发　应急包 ${bag.items.filter(i => i.templateId === 'item.heal').length}　维修包 ${bag.items.filter(i => i.templateId === 'item.repair').length}`;
            $('progress').textContent = chapterObjective(snapshot)+' · '+encounterStatus(content.maps[snapshot.map.mapId], hero.position!, snapshot.flags, snapshot.map.encounterDistance, snapshot.map.safeDistance);
            $('home').hidden = !['r01_town','r01_world'].includes(snapshot.map.mapId);
            $('explore').hidden = !snapshot.flags.R01_HOME;
            if (battle || snapshot.pending) fieldId = null;
            $('field-panel').hidden = fieldId === null;
            if (fieldId !== null) drawFieldMenu(snapshot);
            $('loading').textContent = app.scenes.busy ? '场景加载中…' : app.scenes.lastError;
            const encounter = !!battle && playback.encounterActive;
            $('exploration').hidden = !!battle && !encounter; $('battle').hidden = !battle || encounter;
            $('encounter-flash').hidden = !encounter;
            document.body.dataset.encounter = String(encounter);
            document.body.dataset.mode = battle ? 'battle' : 'exploration'; document.body.dataset.map = snapshot.map.mapId;
            $('save').toggleAttribute('disabled', !!battle || app.scenes.busy);
            if (!battle) return;
            menu.observe(snapshot);
            const busy = playback.busy;
            document.body.dataset.presenting = String(busy);
            $('battle-heading').textContent = busy ? `第 ${Math.max(1, battle.round)} 回合 · 演出中` : battle.phase === 'result' ? ({ victory: '战斗胜利', defeat: '战斗失败', fled: '成功脱离' }[battle.outcome!] || '') : `第 ${battle.round + 1} 回合 · 选择行动`;
            $('battle-caption').textContent = busy ? playback.intro > 0 ? '战车驶入战场…' : '行动演出中…' : battle.phase === 'command' ? menu.page === 'targets' ? '选择左侧目标，或直接点击要攻击的敌人。' : '选择战斗指令。' : battle.outcome === 'victory' ? `奖励已结算，${playback.returnSeconds}秒后返回大地图，也可立即返回。` : '确认结算，继续探索。';
            $('battle-region').textContent = battleData.backgrounds[battleRegion(battle.backgroundKey)].name;
            $('battle-actions').hidden = battle.phase !== 'command' && !busy; $('finish').hidden = battle.phase !== 'result' || busy;
            const alive = snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0);
            if (!alive.some(e => e.components.battleUnit!.unitId === selectedTarget)) selectedTarget = '';
            $('battle-log').textContent = battleLog(snapshot, playback, selectedTarget);
            const ready = !busy && battle.phase === 'command';
            const view = menu.view(snapshot, ready);
            const targets = $('targets'); targets.replaceChildren();
            targets.hidden = menu.page !== 'targets';
            for (const entry of view.entries.filter(e => e.id.startsWith('enemy:'))) {
                const button = document.createElement('button');
                button.textContent = entry.label; button.disabled = !entry.enabled;
                button.onclick = () => choose(entry.id);
                targets.append(button);
            }
            $('command-heading').textContent = battle.phase === 'result' && !busy ? '战斗结算' : view.heading;
            $('menu-context').textContent = battle.phase === 'command' && !busy ? view.context : '';
            for (const id of menuButtons) {
                const entry = view.entries.find(e => e.id === id);
                $(id).hidden = !entry; $(id).toggleAttribute('disabled', !entry?.enabled);
                if (entry) $(id).textContent = entry.label;
            }
        }
        function attach(restored?: unknown): void {
            if (restored !== undefined) { const probe = new GameApplication(content.maps, port, 123, restored); probe.dispose(); }
            generation++; fieldId = null; autoBattle = false; held = []; accumulator = 0; movedAt = attackedAt = -10000; off?.(); app?.dispose();
            trackClock = walkClock = 0; mapDrawAt = performance.now();
            movement = new MapMovement();
            playback = new BattlePlayback(); battleDrawAt = performance.now(); presentationStamp = '';
            menu = new BattleMenu();
            app = new GameApplication(content.maps, port, 0x524f31, restored);
            off = app.subscribe((snapshot, events) => {
                latestSnapshot = snapshot; movement.observe(snapshot, events, performance.now());
                playback.observe(snapshot, events);
                for (const event of events) {
                    if (event.type === 'Moved') { movedAt = performance.now(); movedMode = String(event.data.mode); }
                    if (event.type === 'TravelModeChanged' || event.type === 'BattleStarted' || event.type === 'BattleFinished') movedAt = -10000;
                    if (typeof event.data.text === 'string') message(event.data.text);
                    if (event.type === 'BattleStarted') { held = []; generation++; attackedAt = -10000; }
                    if (event.type === 'BattleTurn' && event.data.mainFired) attackedAt = performance.now();
                }
                project(snapshot);
            });
            void app.start().then(async ready => {
                if (!ready || !requestedBattleDemo) return;
                requestedBattleDemo = false;
                await approachFirstBattle();
            }).catch(error => message(String(error)));
        }
        function drawMap(time: number): void {
            const s = latestSnapshot, hero = actor(s), vehicle = tank(s), p = hero.position!, view = content.views[s.map.mapId];
            const map = content.maps[s.map.mapId];
            const heroDisplay = movement.hero.sample(time), tankDisplay = movement.tank.sample(time);
            const moving = time - movedAt < MAP_MOVE_TAIL_MS;
            const ms = Math.min(100, Math.max(0, time - mapDrawAt));
            if ((moving || movement.tank.moving) && movedMode === 'drive' && hero.driver!.mode === 'drive') trackClock += ms;
            if ((moving || movement.hero.moving) && movedMode === 'walk' && hero.driver!.mode === 'walk') walkClock += ms;
            mapDrawAt = time;
            const ctx = mapContext, tile = MAP_TILE_SIZE, cols = mapCanvas.width / tile, rows = mapCanvas.height / tile;
            const camera = mapCamera(heroDisplay, view, cols, rows), cameraX = camera.x, cameraY = camera.y;
            const gridX = Math.floor(cameraX), gridY = Math.floor(cameraY);
            const offsetX = Math.round((cameraX-gridX)*tile), offsetY = Math.round((cameraY-gridY)*tile);
            const atlas = { world:worldAtlas, town:townAtlas, interior:interiorAtlas }[view.atlas];
            ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#13251c'; ctx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
            const layer = (name: string): void => {
                const data = view.layers.find(l => l.name === name)?.data; if (!data) return;
                for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
                    const gx = gridX + x - view.originX, gy = gridY + y - view.originY;
                    if (gx < 0 || gy < 0 || gx >= view.width || gy >= view.height || fieldConcealed(map,s.flags,gridX+x,gridY+y)) continue;
                    const gid = data[gy * view.width + gx]; if (!gid) continue;
                    let id = gid - view.firstGid;
                    if (view.atlas === 'world') {
                        const animation = content.waterAnimations.find(a => a.localId === id);
                        if (animation) { let t = time % animation.frames.reduce((sum, f) => sum + f.durationMs, 0); for (const f of animation.frames) { id = f.localId; if (t < f.durationMs) break; t -= f.durationMs; } }
                    }
                    ctx.drawImage(atlas, 1 + id % 16 * 34, 1 + Math.floor(id / 16) * 34, 32, 32, x * tile-offsetX, y * tile-offsetY, tile, tile);
                }
            };
            ['Ground', 'Roads', 'Structures', 'Decor'].forEach(layer);
            const drawUnit = (point: typeof p, isTank: boolean): void => {
                const walking = (moving || (isTank ? movement.tank.moving : movement.hero.moving)) && movedMode === (isTank ? 'drive' : 'walk');
                const direction = directionKeys[(isTank ? movement.tank : movement.hero).facing(point.facing)], layeredTracks = isTank && !!tankData.meta?.trackMotion;
                const tankPose = isTank ? tankMapPose(tankData, direction, trackClock, walking && hero.driver!.mode === 'drive') : undefined;
                const r = tankPose?.frame || frame(heroData, `escape.${direction}.${walking ? 'walk' : 'idle'}`,
                    walking ? walkClock * MAP_MOVEMENT_FRAME_RATE : time).frame;
                const display = isTank ? tankDisplay : heroDisplay;
                const {x,y,w,h} = mapUnitRect(display.x, display.y, cameraX, cameraY, tankPose?.yOffset);
                ctx.drawImage(isTank ? tankMap : heroAtlas, r.x, r.y, r.w, r.h,
                    x, y, w, h);
                if (layeredTracks) for (const { source, target } of tankTrackPatches(r, tankData.meta?.trackMotion, direction, trackClock * MAP_MOVEMENT_FRAME_RATE)) {
                    ctx.drawImage(tankMap, source.x, source.y, source.w, source.h,
                        x + target.x * TANK_MAP_SCALE, y + target.y * TANK_MAP_SCALE, target.w * TANK_MAP_SCALE, target.h * TANK_MAP_SCALE);
                }
                if (isTank) for (const patch of tankMapGun(vehicle.vehicle!.secondaryGun, direction)) {
                    ctx.fillStyle = patch.color;
                    ctx.fillRect(x + patch.x, y + patch.y, patch.w, patch.h);
                }
            };
            if (vehicle.position!.mapId === s.map.mapId && !fieldConcealed(map,s.flags,vehicle.position!.x,vehicle.position!.y)) drawUnit(vehicle.position!, true);
            if (hero.driver!.mode === 'walk') drawUnit(p, false);
            layer('Occlusion');
            const resolved = s.mapChanges[s.map.mapId]?.resolvedIds || [];
            ctx.font = '13px "Microsoft YaHei",sans-serif';
            for (const o of content.maps[s.map.mapId].objects) {
                if (o.unlockFlag && !s.flags[o.unlockFlag] || resolved.includes(o.id) || fieldConcealed(map,s.flags,o.x,o.y)) continue;
                const x = (o.x - cameraX) * tile, y = (o.y - cameraY) * tile;
                if (x < -160 || y < -32 || x > mapCanvas.width || y > mapCanvas.height) continue;
                const text = (o.kind === 'visible-enemy' ? '◆ ' : '') + o.label;
                const portrait = fieldPortrait(o);
                const phase = Math.floor(time/500)%2;
                if (portrait && residents[portrait+phase]) ctx.drawImage(residents[portrait+phase],x,y,tile,tile);
                else if (portrait) {
                    const r = monsterData.monsters.find(m => m.id === portrait)?.frames[phase].rect;
                    if (r) ctx.drawImage(monsterAtlas,r.x,r.y,r.width,r.height,x-8,y-8,48,48);
                }
                ctx.lineWidth = 3; ctx.strokeStyle = '#14251c'; ctx.strokeText(text, x, y - 5);
                ctx.fillStyle = o.kind === 'visible-enemy' ? '#ffa18a' : '#f0e4ae'; ctx.fillText(text, x, y - 5);
            }
        }
        function drawBattle(time: number): void {
            const s = latestSnapshot; if (!s.battle) return;
            playback.advance(Math.min(100, Math.max(0, time - battleDrawAt))); battleDrawAt = time;
            for (const name of playback.takeSounds()) {
                const clip = sounds[name];
                if (clip) { clip.currentTime = 0; void clip.play().catch(() => {}); }
            }
            const stamp = [playback.encounterActive, playback.busy, playback.pending, playback.caption, playback.hp, playback.sp, playback.mode, playback.returnSeconds].join('|');
            if (stamp !== presentationStamp) { presentationStamp = stamp; project(s); }
            if (playback.encounterActive) {
                const canvas = $('encounter-flash') as HTMLCanvasElement, ctx = canvas.getContext('2d')!;
                ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.globalAlpha = playback.encounterFlashAlpha;
                ctx.fillStyle = playback.encounterFlashColor; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalAlpha = 1;
                return;
            }
            const draw = composeBattleScene(sceneAssets, s, playback, time, selectedTarget), ctx = battleContext;
            ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 1; ctx.clearRect(0, 0, 960, 400);
            const sprite = (item: typeof draw.sprites[number]): void => {
                ctx.globalAlpha = item.alpha; const r = item.frame;
                ctx.drawImage(battleImages[item.texture], r.x, r.y, r.w, r.h, Math.round(item.x), Math.round(item.y), item.w, item.h);
            };
            const shapes = (values: typeof draw.under): void => { for (const r of values) {
                ctx.globalAlpha = r.alpha; ctx.fillStyle = r.color; ctx.fillRect(r.x, r.y, r.w, r.h);
            } };
            const background = draw.sprites.find(s => s.texture === 'battle-backgrounds');
            if (background) sprite(background);
            shapes(draw.under); for (const item of draw.sprites) if (item !== background) sprite(item);
            shapes(draw.over); ctx.globalAlpha = 1; ctx.textAlign = 'center';
            for (const text of draw.texts) {
                ctx.font = text.size + 'px "Microsoft YaHei",sans-serif'; ctx.strokeStyle = '#17241d'; ctx.lineWidth = 4;
                ctx.strokeText(text.text, text.x, text.y); ctx.fillStyle = text.color; ctx.fillText(text.text, text.x, text.y);
            }
            ctx.textAlign = 'start';
        }
        async function travel(goal: (p: Point) => boolean): Promise<boolean> {
            const s = app.snapshot, map = content.maps[s.map.mapId], hero = actor(s), token = ++generation;
            const path = findRoute(map, hero.position!, goal, hero.driver!.mode);
            for (const direction of path) {
                if (token !== generation || app.snapshot.battle) return false;
                const result = app.send({ type: 'Move', direction }); if (!result.ok) throw new Error(result.error);
                if (app.snapshot.pending) {
                    const ready = await app.scenes.transition();
                    return ready && token === generation && !app.snapshot.battle;
                }
                await new Promise(resolve => setTimeout(resolve, MAP_MOVE_REPEAT_SECONDS * 1000));
            }
            return token === generation && !app.snapshot.battle;
        }
        async function approachFirstBattle(): Promise<void> {
            for (const [id,point] of [
                ['toolbag',[7,7]], ['accident',[15,6]], ['bulkhead',[21,7]], ['collapse',[29,7]],
                ['power',[25,14]], ['tank_terminal',[30,16]],
            ] as Array<[string,number[]]>) {
                if (cancelBattleDemo || !await travel(p => p.x === point[0] && p.y === point[1])) return;
                const objectId = 'chapter.r01.' + id;
                if (nearbyObjects(content.maps.r01_lab,app.snapshot).some(o => o.id === objectId)) send({type:'Interact',objectId});
            }
            if (cancelBattleDemo) return;
            send({type:'ChangeTravelMode',mode:'drive'});
            if (!await travel(p => p.x === 35 && p.y === 15) || cancelBattleDemo) return;
            await travel(p => p.x === 12 && p.y === 13);
        }
        async function home(): Promise<void> {
            if (app.snapshot.battle) return;
            if (app.snapshot.map.mapId === 'r01_world' && !await travel(p => p.x === 65 && p.y === 51)) return;
            if (app.snapshot.map.mapId === 'r01_town') {
                const father = content.maps.r01_town.objects.find(o => o.id === 'facility.r01.father')!;
                if (!await travel(p => p.x >= father.x - 1 && p.x <= father.x + 1 && p.y >= father.y - 1 && p.y <= father.y + 1)) return;
                if (!app.snapshot.battle && actor().driver!.mode === 'drive') send({type:'ChangeTravelMode',mode:'walk'});
                if (!app.snapshot.battle && await travel(p => Math.abs(p.x-father.x)<=1 && Math.abs(p.y-father.y)<=1))
                    send({ type: 'Interact', objectId: father.id });
            }
        }
        async function explore(): Promise<void> {
            if (!app.snapshot.flags.R01_HOME) { message('请先回家，在父亲修理铺报平安。'); return; }
            if (app.snapshot.map.mapId === 'r01_town' && !await travel(p => p.x === 20 && p.y === 27)) return;
            if (app.snapshot.map.mapId !== 'r01_world' || app.snapshot.battle) return;
            if (!await travel(p => p.x === 70 && p.y === 42)) return;
            const token = ++generation;
            for (let i = 0; i < 160 && token === generation && !app.snapshot.battle; i++) {
                send({ type: 'Move', direction: i % 2 ? 'west' : 'east' });
                await new Promise(resolve => setTimeout(resolve, MAP_MOVE_REPEAT_SECONDS * 1000));
            }
        }
        function drawFieldMenu(s: ReadonlyData<Snapshot>): void {
            const map = content.maps[s.map.mapId], id = fieldId || undefined;
            const box = $('field-actions'); box.replaceChildren();
            const add = (label: string, enabled: boolean, action: () => void) => {
                const button = document.createElement('button'); button.textContent = label; button.disabled = !enabled;
                button.onclick = action; box.append(button);
            };
            if (id === 'nearby') {
                $('field-summary').textContent = '选择调查对象';
                nearbyObjects(map,s).forEach(o => add(o.label,true,() => interactWith(o.id)));
            } else {
                $('field-summary').textContent = id ? (map.objects.find(o => o.id === id)?.label || '')+'　'+inventory(s).money+'G'
                    : equipmentSummary(s)+'\n背包　'+bagSummary(s);
                if (id) conversationTopics(id,s).forEach(o => add(o.label,true,()=>message(o.text)));
                chapterActions(s,map,id).forEach(o => add(o.label+' · '+o.detail,o.enabled,() => send(o.command)));
                if (!id && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)) add('战车命名',true,() => {
                    const name = window.prompt('战车名称',vehicleName(tank().vehicle!));
                    if (name !== null) send({type:'Equipment',action:'name',name});
                });
            }
            add('关闭',true,() => { fieldId=null; project(app.snapshot); });
        }
        function interactWith(id: string): void {
            fieldId = id;
            send({type:'Interact',objectId:id});
        }
        function interact(): void {
            const s = app.snapshot, objects = nearbyObjects(content.maps[s.map.mapId],s);
            if (!objects.length) { message('附近没有可交互对象。'); return; }
            if (objects.length === 1) interactWith(objects[0].id);
            else { fieldId='nearby'; project(s); }
        }
        $('equipment').onclick = () => { fieldId = fieldId === '' ? null : ''; project(app.snapshot); };
        $('home').onclick = () => { cancelBattleDemo = true; void home().catch(e => message(String(e))); };
        $('explore').onclick = () => { cancelBattleDemo = true; void explore().catch(e => message(String(e))); };
        $('interact').onclick = () => { cancelBattleDemo = true; generation++; interact(); };
        $('mode').onclick = () => { cancelBattleDemo = true; generation++; send({ type: 'ChangeTravelMode', mode: actor().driver!.mode === 'drive' ? 'walk' : 'drive' }); };
        for (const id of menuButtons) $(id).onclick = () => choose(id);
        battleCanvas.onclick = event => {
            if (menu.page !== 'targets' || playback.busy) return;
            const bounds = battleCanvas.getBoundingClientRect(), x = (event.clientX - bounds.left) * 960 / bounds.width,
                y = (event.clientY - bounds.top) * 400 / bounds.height;
            const units = app.snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
            units.forEach((e, i) => { const slot = battleEnemySlot(units.length, i);
                if (Math.abs(x - slot.x) <= 90 && y >= slot.y - 132 && y <= slot.y) choose(`enemy:${e.components.battleUnit!.unitId}`);
            });
        };
        $('finish').onclick = finishBattle;
        $('battle-speed').onclick = () => { playback.speed = playback.speed === 4 ? 1 : playback.speed * 2; $('battle-speed').textContent = `速度 ${playback.speed}×`; };
        $('battle-skip').onclick = () => { playback.skip(); project(app.snapshot); };
        $('battle-sound').onclick = () => { playback.sound = !playback.sound; $('battle-sound').textContent = playback.sound ? '音效 开' : '音效 关'; };
        $('battle-motion').onclick = () => { playback.reducedMotion = !playback.reducedMotion; $('battle-motion').textContent = playback.reducedMotion ? '闪烁 关' : '闪烁 开'; };
        $('auto').onclick = () => { autoBattle = !autoBattle; $('auto').textContent = autoBattle ? '停止自动指令' : '自动选择指令'; };
        $('save').onclick = () => { try { localStorage.setItem('mmw.v1.backup', localStorage.getItem('mmw.v1') || ''); localStorage.setItem('mmw.v1', JSON.stringify(app.save())); message('探索进度已保存。'); } catch (e) { message(String(e)); } };
        $('load').onclick = () => { cancelBattleDemo = true; try { const data = JSON.parse(localStorage.getItem('mmw.v1') || 'null'); if (!data) throw new Error('没有存档'); attach(data); message('已读取探索进度。'); } catch (e) { message(`读档失败，当前进度保留：${String(e)}`); } };
        document.querySelectorAll<HTMLButtonElement>('[data-direction]').forEach(button => button.onclick = () => { cancelBattleDemo = true; generation++; send({ type: 'Move', direction: button.dataset.direction as Facing }); });
        document.addEventListener('keydown', event => {
            if (event.ctrlKey || event.altKey || event.metaKey || (event.target as HTMLElement)?.tagName === 'SELECT') return;
            const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
            if (!directions[key] && !['e', 'v'].includes(key)) return;
            event.preventDefault(); if (event.repeat) return; cancelBattleDemo = true; generation++;
            if (directions[key]) { held = [...held.filter(k => k !== key), key]; accumulator = 0; send({ type: 'Move', direction: directions[key] }); }
            if (key === 'e') interact(); if (key === 'v') $('mode').click();
        });
        document.addEventListener('keyup', e => { const key = e.key.length === 1 ? e.key.toLowerCase() : e.key; held = held.filter(k => k !== key); if (!held.length) accumulator = 0; });
        window.addEventListener('blur', () => { held = []; accumulator = 0; });
        document.addEventListener('visibilitychange', () => { held = []; accumulator = 0; });
        let lastAuto = 0;
        function tick(time: number): void {
            const delta = Math.min((time - previous) / 1000, 0.1); previous = time;
            if (held.length) accumulator += delta; else accumulator = 0;
            if (app.scenes.busy || latestSnapshot.battle) { held = []; accumulator = 0; }
            if (accumulator >= MAP_MOVE_REPEAT_SECONDS) { accumulator -= MAP_MOVE_REPEAT_SECONDS; const direction = directions[held[held.length - 1]]; if (direction) send({ type: 'Move', direction }); }
            if (latestSnapshot.battle) {
                drawBattle(time);
                if (autoBattle && !playback.busy && time - lastAuto > 700 && latestSnapshot.battle!.phase === 'command') {
                    lastAuto = time;
                    if (actor().actor!.hp < 35 && inventory().items.some(i => i.templateId === 'item.heal')) battleAction({ type: 'Item', itemId: 'heal' });
                    else if (actor().driver!.mode === 'drive' && tank().vehicle!.ammo <= 0) battleAction({ type: 'ChangeTravelMode', mode: 'walk' });
                    else battleAction({ type: 'Attack', targetId: selectedTarget || latestSnapshot.ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0)!.components.battleUnit!.unitId, weapon: actor().driver!.mode === 'drive' && tank().vehicle!.ammo > 0 ? 'main' : 'personal' });
                }
                if (playback.victoryReady) finishBattle();
            } else { autoBattle = false; $('auto').textContent = '自动选择指令'; drawMap(time); }
            requestAnimationFrame(tick);
        }
        attach(); $('startup').hidden = true; requestAnimationFrame(tick);
    } catch (error) { $('startup').textContent = `初始化失败：${String(error)}`; }
}
