import { GameApplication } from '../../application/GameApplication';
import type { GameUpdate } from '../../application/GameApplication';
import { maps, mapViews } from '../../content/registries/maps.generated';
import { BrowserScenePort } from '../../infrastructure/browser/BrowserScenePort';
import { HERO, TANK } from '../../simulation/contracts/Contracts';
import type { PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { Facing, Point } from '../../content/definitions/MapDefinition';

/** Explicit entry so Cocos importing asset scripts never executes browser-only DOM code. */
export function startBrowserPreview(): void {
const canvas = document.querySelector<HTMLCanvasElement>('#map')!;
const context = canvas.getContext('2d')!;
const status = document.querySelector<HTMLElement>('#status')!;
const log = document.querySelector<HTMLElement>('#log')!;
const heading = document.querySelector<HTMLElement>('#scene')!;
const atlas = new Image(); atlas.src = '/atlas.png';
const units = new Image(); units.src = '/units.png';
const TILE = 24;
let instance = '', displayedMap = '', app: GameApplication;
let frameState: GameUpdate;
let demo = false, demoGeneration = 0;
const port = new BrowserScenePort((mapId, instanceId) => {
    displayedMap = mapId; instance = instanceId;
    // Every activation creates a new scene view and releases the previous DOM instance.
    const old = document.querySelector('#scene-instance');
    const node = document.createElement('span'); node.id = 'scene-instance'; node.dataset.instance = instanceId; node.textContent = instanceId;
    if (old) old.replaceWith(node); else heading.append(node);
    draw();
});
let unsubscribe: (() => void) | undefined;
function actor(snapshot = frameState.snapshot) { return snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components; }
function message(text: string): void { log.textContent = text; }
function draw(): void {
    if (!app || !displayedMap || !atlas.complete || !units.complete) return;
    const snapshot = frameState.snapshot, map = maps[displayedMap], view = mapViews[displayedMap as keyof typeof mapViews];
    canvas.width = map.width * TILE; canvas.height = map.height * TILE;
    context.imageSmoothingEnabled = false;
    const drawLayer = (name: string): void => view.layers.find(layer => layer.name === name)!.data.forEach((gid, i) => {
        if (gid) context.drawImage(atlas, (gid - 1) % 8 * 32, Math.floor((gid - 1) / 8) * 32, 32, 32, i % map.width * TILE, Math.floor(i / map.width) * TILE, TILE, TILE);
    });
    ['Ground', 'Roads', 'Decor'].forEach(drawLayer);
    for (const zone of map.encounterZones) { context.fillStyle = '#8e3c1829'; context.fillRect(zone.x * TILE, zone.y * TILE, zone.width * TILE, zone.height * TILE); }
    for (const portal of map.portals) {
        context.strokeStyle = '#f9d478'; context.lineWidth = 3; context.strokeRect(portal.x * TILE + 2, portal.y * TILE + 2, TILE - 4, TILE - 4);
    }
    if (snapshot.map.mapId === displayedMap) {
        const hero = actor(snapshot), vehicle = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const facing = ['north', 'east', 'south', 'west'];
        const unit = (p: NonNullable<typeof hero.position>, kind: number): void => {
            const frame = facing.indexOf(p.facing) * 2 + snapshot.map.movedDistance % 2;
            context.drawImage(units, frame * 32, kind * 32, 32, 32, p.x * TILE - 2, p.y * TILE - 2, 28, 28);
        };
        if (vehicle.position!.mapId === displayedMap) unit(vehicle.position!, 1);
        if (hero.driver!.mode === 'walk') unit(hero.position!, 0);
    }
    drawLayer('Occlusion');
    context.font = '12px sans-serif'; context.lineWidth = 3;
    for (const object of snapshot.map.mapId === displayedMap ? frameState.fieldObjects : []) {
        const x = object.x * TILE, y = object.y * TILE;
        const text = (object.kind === 'visible-enemy' ? '◆ ' : '') + object.label;
        context.strokeStyle = '#24241c'; context.strokeText(text, x - 5, y - 6); context.fillStyle = '#fff3c6'; context.fillText(text, x - 5, y - 6);
        if (object.kind === 'visible-enemy') { context.fillStyle = '#cf6854'; context.fillRect(x + 6, y + 3, 12, 16); }
        if (object.kind === 'story') { context.fillStyle = '#e3c98c'; context.fillRect(x + 5, y + 6, 9, 14); }
    }
}
function project(snapshot: ReadonlyData<Snapshot>): void {
    const hero = actor(snapshot), tank = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
    document.querySelector('#location')!.textContent = maps[snapshot.map.mapId].title;
    status.textContent = `${hero.driver!.mode === 'drive' ? '驾驶初车' : '步行'}　(${hero.position!.x}, ${hero.position!.y})　HP ${hero.actor!.hp}/${hero.actor!.maxHp}　SP ${tank.sp}/${tank.maxSp}　移动 ${snapshot.map.movedDistance} 格　主炮 ${tank.ammo} 发　副炮位空`;
    document.querySelector('#flags')!.textContent = snapshot.flags.R01_FATHER_NEWS ? '已得知父亲寻人 · 返家剧情待后续阶段接入' : '沿旧路寻找回家的方向';
    document.body.dataset.map = snapshot.map.mapId; document.body.dataset.instance = instance;
    if (frameState.scene.lastError) message(frameState.scene.lastError);
    const state = document.querySelector('#loading')!; state.textContent = frameState.scene.busy ? '正在加载…' : frameState.scene.blocked ? '加载中断，可点击重试' : '';
    draw();
}
function attach(restored?: unknown): void {
    unsubscribe?.(); app?.dispose(); displayedMap = ''; instance = '';
    app = new GameApplication(maps, port, 0x524f31, restored);
    unsubscribe = app.subscribeUpdates(update => {
        frameState = update;
        update.events.forEach(event => { if (typeof event.data.text === 'string') message(event.data.text); });
        project(update.snapshot);
    });
    void app.start();
}
function send(command: PlayerCommand): void { const result = app.send(command); if (!result.ok) message(result.error || '命令失败'); }
function interact(): void {
    const object = frameState.nearby[0];
    if (object) send({ type: 'Interact', objectId: object.id }); else message('附近没有可交互对象');
}
function toggle(): void { send({ type: 'ChangeTravelMode', mode: actor().driver!.mode === 'drive' ? 'walk' : 'drive' }); }
function route(mapId: string, from: Point, to: Point): Facing[] {
    const map = maps[mapId], mode = actor().driver!.mode;
    const queue = [{ ...from, steps: [] as Facing[] }], seen = new Set([`${from.x},${from.y}`]);
    for (let i = 0; i < queue.length; i++) {
        const p = queue[i]; if (p.x === to.x && p.y === to.y) return p.steps;
        for (const [direction, dx, dy] of [['north', 0, -1], ['east', 1, 0], ['south', 0, 1], ['west', -1, 0]] as const) {
            const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
            if (x < 0 || y < 0 || x >= map.width || y >= map.height || !map[mode][y * map.width + x] || seen.has(key)) continue;
            seen.add(key); queue.push({ x, y, steps: [...p.steps, direction] });
        }
    }
    throw new Error('目的地不可达');
}
async function demoTrips(rounds: number, delay = 45): Promise<void> {
    if (demo) return; demo = true; const generation = ++demoGeneration;
    try {
        if (actor().driver!.mode === 'walk') { message('请先回到车辆并乘车后演示'); return; }
        for (let i = 0; i < rounds * 2; i++) {
            const mapId = frameState.snapshot.map.mapId;
            for (const direction of route(mapId, actor().position!, maps[mapId].portals[0])) {
                if (generation !== demoGeneration) return;
                send({ type: 'Move', direction });
                if (delay) await new Promise(resolve => setTimeout(resolve, delay));
            }
            await app.completeSceneTransition();
            if (frameState.snapshot.map.mapId === mapId) throw new Error(frameState.scene.lastError || '场景未切换');
        }
        message(`已完成 ${rounds} 次往返；人物、车辆、库存、剧情标记保留。当前 ${instance}`);
    } catch (error) { message(String(error)); } finally { demo = false; }
}
const directions: Record<string, Facing> = { ArrowUp: 'north', w: 'north', ArrowRight: 'east', d: 'east', ArrowDown: 'south', s: 'south', ArrowLeft: 'west', a: 'west' };
let held: string[] = [], elapsed = 0, previous = 0;
document.addEventListener('keydown', event => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (directions[key] || ['e', 'v'].includes(key)) event.preventDefault();
    if (event.repeat) return;
    ++demoGeneration;
    if (directions[key]) { held = [...held.filter(k => k !== key), key]; send({ type: 'Move', direction: directions[key] }); }
    if (key === 'e') interact(); if (key === 'v') toggle();
});
document.addEventListener('keyup', event => { const key = event.key.length === 1 ? event.key.toLowerCase() : event.key; held = held.filter(k => k !== key); });
window.addEventListener('blur', () => { held = []; });
document.addEventListener('visibilitychange', () => { held = []; elapsed = 0; });
function frame(time: number): void {
    elapsed += Math.min((time - previous) / 1000, 0.1); previous = time;
    if (frameState.scene.busy) { held = []; elapsed = 0; }
    if (elapsed > 0.14) { elapsed = 0; const direction = directions[held[held.length - 1]]; if (direction && !demo) send({ type: 'Move', direction }); }
    requestAnimationFrame(frame);
}
document.querySelectorAll<HTMLButtonElement>('[data-direction]').forEach(button => button.onclick = () => send({ type: 'Move', direction: button.dataset.direction as Facing }));
document.querySelector<HTMLButtonElement>('#interact')!.onclick = interact;
document.querySelector<HTMLButtonElement>('#mode')!.onclick = toggle;
document.querySelector<HTMLButtonElement>('#demo')!.onclick = () => { void demoTrips(1); };
document.querySelector<HTMLButtonElement>('#demo-five')!.onclick = () => { void demoTrips(5); };
document.querySelector<HTMLButtonElement>('#fail')!.onclick = () => { port.failNext = true; message('下一次入镇或出镇将演示加载失败恢复。'); };
document.querySelector<HTMLButtonElement>('#retry')!.onclick = () => { void app.recoverScene(); };
document.querySelector<HTMLButtonElement>('#save')!.onclick = () => { try { localStorage.setItem('mmw.r01.preview.backup', localStorage.getItem('mmw.r01.preview') || ''); localStorage.setItem('mmw.r01.preview', JSON.stringify(app.save())); message('稳定探索快照已保存在本机预览槽'); } catch (error) { message(String(error)); } };
document.querySelector<HTMLButtonElement>('#load')!.onclick = () => {
    try {
        const data = JSON.parse(localStorage.getItem('mmw.r01.preview') || 'null');
        if (!data) throw new Error('尚无预览存档');
        // Validate before disposing the current live application.
        const probe = new GameApplication(maps, port, 1, data); probe.dispose(); attach(data);
    } catch (error) { message(`读档失败，当前游戏保留：${String(error)}`); }
};
atlas.onload = draw; units.onload = draw;
attach(); requestAnimationFrame(frame);
// Read-only diagnostics and normal-command demo entry used by the preview smoke test.
Object.defineProperty(window, 'r01Preview', { value: { snapshot: () => frameState.snapshot, diagnostics: () => ({ instance, listeners: app.listenerCount, busy: frameState.scene.busy, error: frameState.scene.lastError }), demoTrips, send } });
}
