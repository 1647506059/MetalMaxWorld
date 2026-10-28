import { GameApplication } from '../../application/GameApplication';
import { findRoute } from '../../application/Navigation';
import { BrowserScenePort } from '../../infrastructure/browser/BrowserScenePort';
import { contains } from '../../content/definitions/MapDefinition';
import type { Facing, Point } from '../../content/definitions/MapDefinition';
import type { V1Content } from '../../content/definitions/V1Content';
import type { PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import { enemies } from '../../content/definitions/BattleDefinition';

interface Rect { x: number; y: number; w: number; h: number }
interface Animations { frames: Record<string, { frame: Rect; atlas?: string }>; animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }> }
interface Monsters { monsters: Array<{ id: string; frames: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } }> }> }
const directions: Record<string, Facing> = { ArrowUp: 'north', w: 'north', ArrowRight: 'east', d: 'east', ArrowDown: 'south', s: 'south', ArrowLeft: 'west', a: 'west' };
const directionKeys = { north: 'up', east: 'right', south: 'down', west: 'left' };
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
        const [content, heroData, tankData, monsterData, worldAtlas, townAtlas, heroAtlas, tankMap, tankBattle, monsterAtlas] = await Promise.all([
            json<V1Content>('region01'), json<Animations>('hero-animations'), json<Animations>('tank-animations'), json<Monsters>('monsters-animations'),
            image('world-atlas'), image('town-atlas'), image('hero-atlas'), image('tank-map-atlas'), image('tank-battle-atlas'), image('monsters-atlas'),
        ]);
        const mapCanvas = $('map') as HTMLCanvasElement, mapContext = mapCanvas.getContext('2d')!;
        const battleCanvas = $('battle-canvas') as HTMLCanvasElement, battleContext = battleCanvas.getContext('2d')!;
        let app: GameApplication, off: (() => void) | undefined, instance = '', selectedTarget = '';
        let movedAt = -10000, attackedAt = -10000, generation = 0, autoBattle = false;
        let held: string[] = [], previous = performance.now(), accumulator = 0;
        const actor = (s = app.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = (s = app.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const inventory = (s = app.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        const message = (text: string): void => { $('message').textContent = text; };
        const port = new BrowserScenePort((_, id) => { instance = id; held = []; });
        const send = (command: PlayerCommand): void => { const result = app.send(command); if (!result.ok) message(result.error || '命令失败'); };
        function battleAction(action: BattleAction): void {
            const battle = app.snapshot.battle; if (!battle) return;
            const result = app.send({ type: 'BattleAction', battleId: battle.id, action });
            if (!result.ok) message(result.error || '战斗命令失败');
        }
        function project(snapshot: ReadonlyData<Snapshot>): void {
            const hero = actor(snapshot), vehicle = tank(snapshot).vehicle!, bag = inventory(snapshot), battle = snapshot.battle;
            $('location').textContent = `${content.maps[snapshot.map.mapId].title} · ${hero.position!.x}, ${hero.position!.y}`;
            $('status').textContent = `${hero.driver!.mode === 'drive' ? '驾驶归途' : '徒步'}　HP ${hero.actor!.hp}/${hero.actor!.maxHp}　SP ${vehicle.sp}/${vehicle.maxSp}　主炮 ${vehicle.ammo}发　${bag.money}G　经验 ${hero.actor!.experience || 0}`;
            $('progress').textContent = snapshot.flags.R01_HOME ? `已报平安 · 野外暗雷开放 · 连续遇敌步数 ${snapshot.map.encounterDistance} · 战后保护 ${snapshot.map.safeDistance}` : '先沿安全主路回锈河镇，在父亲修理铺交互报平安。首次回家途中没有暗雷。';
            $('loading').textContent = app.scenes.busy ? '场景加载中…' : app.scenes.lastError;
            $('exploration').hidden = !!battle; $('battle').hidden = !battle;
            document.body.dataset.mode = battle ? 'battle' : 'exploration'; document.body.dataset.map = snapshot.map.mapId;
            $('save').toggleAttribute('disabled', !!battle || app.scenes.busy);
            if (!battle) return;
            $('battle-heading').textContent = battle.phase === 'result' ? ({ victory: '战斗胜利', defeat: '战斗失败', fled: '成功脱离' }[battle.outcome!] || '') : `第 ${battle.round + 1} 回合 · 选择行动`;
            $('battle-log').textContent = battle.log.slice(-10).join('\n');
            $('battle-actions').hidden = battle.phase !== 'command'; $('finish').hidden = battle.phase !== 'result';
            const alive = snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0);
            if (!alive.some(e => e.components.battleUnit!.unitId === selectedTarget)) selectedTarget = alive[0]?.components.battleUnit!.unitId || '';
            const targets = $('targets'); targets.replaceChildren();
            for (const e of alive) {
                const unit = e.components.battleUnit!, button = document.createElement('button');
                button.textContent = `${unit.name}　HP ${unit.hp}/${unit.maxHp}${unit.unitId === selectedTarget ? ' ✓' : ''}`;
                button.onclick = () => { selectedTarget = unit.unitId; project(app.snapshot); };
                targets.append(button);
            }
            $('main').toggleAttribute('disabled', hero.driver!.mode !== 'drive' || vehicle.ammo <= 0);
            $('heal').textContent = `应急包 (${bag.items.filter(i => i.templateId === 'item.heal').length})`;
            $('repair').textContent = `维修包 (${bag.items.filter(i => i.templateId === 'item.repair').length})`;
            $('heal').toggleAttribute('disabled', !bag.items.some(i => i.templateId === 'item.heal') || hero.actor!.hp === hero.actor!.maxHp);
            $('repair').toggleAttribute('disabled', hero.driver!.mode !== 'drive' || !bag.items.some(i => i.templateId === 'item.repair') || vehicle.sp === vehicle.maxSp);
        }
        function attach(restored?: unknown): void {
            if (restored !== undefined) { const probe = new GameApplication(content.maps, port, 123, restored); probe.dispose(); }
            generation++; autoBattle = false; off?.(); app?.dispose();
            app = new GameApplication(content.maps, port, 0x524f31, restored);
            off = app.subscribe((snapshot, events) => {
                for (const event of events) {
                    if (event.type === 'Moved') movedAt = performance.now();
                    if (typeof event.data.text === 'string') message(event.data.text);
                    if (event.type === 'BattleStarted') { held = []; generation++; attackedAt = -10000; }
                    if (event.type === 'BattleTurn' && event.data.mainFired) attackedAt = performance.now();
                }
                project(snapshot);
            });
            void app.start();
        }
        function drawMap(time: number): void {
            const s = app.snapshot, hero = actor(s), vehicle = tank(s), p = hero.position!, view = content.views[s.map.mapId];
            const ctx = mapContext, tile = 32, cols = mapCanvas.width / tile, rows = mapCanvas.height / tile;
            const cameraX = Math.max(view.originX, Math.min(view.originX + view.width - cols, p.x - Math.floor(cols / 2)));
            const cameraY = Math.max(view.originY, Math.min(view.originY + view.height - rows, p.y - Math.floor(rows / 2)));
            const atlas = view.atlas === 'world' ? worldAtlas : townAtlas;
            ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#13251c'; ctx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
            const layer = (name: string): void => {
                const data = view.layers.find(l => l.name === name)?.data; if (!data) return;
                for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
                    const gx = cameraX + x - view.originX, gy = cameraY + y - view.originY;
                    if (gx < 0 || gy < 0 || gx >= view.width || gy >= view.height) continue;
                    const gid = data[gy * view.width + gx]; if (!gid) continue;
                    let id = gid - view.firstGid;
                    if (view.atlas === 'world') {
                        const animation = content.waterAnimations.find(a => a.localId === id);
                        if (animation) { let t = time % animation.frames.reduce((sum, f) => sum + f.durationMs, 0); for (const f of animation.frames) { id = f.localId; if (t < f.durationMs) break; t -= f.durationMs; } }
                    }
                    ctx.drawImage(atlas, 1 + id % 16 * 34, 1 + Math.floor(id / 16) * 34, 32, 32, x * tile, y * tile, tile, tile);
                }
            };
            ['Ground', 'Roads', 'Structures', 'Decor'].forEach(layer);
            const walking = time - movedAt < 200;
            const drawUnit = (point: typeof p, isTank: boolean): void => {
                const direction = directionKeys[point.facing], key = isTank ? `${direction}.${walking ? 'drive' : 'idle'}` : `escape.${direction}.${walking ? 'walk' : 'idle'}`;
                const f = frame(isTank ? tankData : heroData, key, time), r = f.frame;
                ctx.drawImage(isTank ? tankMap : heroAtlas, r.x, r.y, r.w, r.h,
                    Math.round((point.x - cameraX) * tile), Math.round((point.y - cameraY) * tile - (isTank ? 0 : 32)), 64, 64);
            };
            if (vehicle.position!.mapId === s.map.mapId) drawUnit(vehicle.position!, true);
            if (hero.driver!.mode === 'walk') drawUnit(p, false);
            layer('Occlusion');
            const resolved = s.mapChanges[s.map.mapId]?.resolvedIds || [];
            ctx.font = '13px "Microsoft YaHei",sans-serif';
            for (const o of content.maps[s.map.mapId].objects) {
                if (o.unlockFlag && !s.flags[o.unlockFlag] || resolved.includes(o.id)) continue;
                const x = (o.x - cameraX) * tile, y = (o.y - cameraY) * tile;
                if (x < -160 || y < -32 || x > mapCanvas.width || y > mapCanvas.height) continue;
                const text = (o.kind === 'visible-enemy' ? '◆ ' : '') + o.label;
                ctx.lineWidth = 3; ctx.strokeStyle = '#14251c'; ctx.strokeText(text, x, y - 5);
                ctx.fillStyle = o.kind === 'visible-enemy' ? '#ffa18a' : '#f0e4ae'; ctx.fillText(text, x, y - 5);
            }
        }
        function drawBattle(time: number): void {
            const s = app.snapshot, battle = s.battle; if (!battle) return;
            const ctx = battleContext, w = battleCanvas.width, h = battleCanvas.height;
            ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#556b49'; ctx.fillRect(0, 0, w, h * 0.55);
            ctx.fillStyle = '#ab915c'; ctx.fillRect(0, h * 0.55, w, h * 0.45);
            const units = s.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
            units.forEach((e, i) => {
                const unit = e.components.battleUnit!; if (unit.hp <= 0) return;
                const monster = monsterData.monsters.find(m => m.id === enemies[unit.definitionId].spriteId)!;
                const pose = monster.frames[Math.floor(time / 340) % 2].rect;
                const scale = Math.min(1.3, 210 / pose.width, 190 / pose.height), dw = Math.round(pose.width * scale), dh = Math.round(pose.height * scale);
                const x = 50 + i * 180, y = 300 - i % 2 * 20;
                ctx.drawImage(monsterAtlas, pose.x, pose.y, pose.width, pose.height, x, y - dh, dw, dh);
                ctx.fillStyle = '#172a20'; ctx.fillRect(x, y + 12, 150, 8);
                ctx.fillStyle = '#91c467'; ctx.fillRect(x, y + 12, Math.round(150 * unit.hp / unit.maxHp), 8);
                ctx.font = '16px sans-serif'; ctx.fillStyle = '#fff1cc'; ctx.fillText(unit.name, x, y + 44);
            });
            if (actor(s).driver!.mode === 'drive') {
                const f = frame(tankData, time - attackedAt < 440 ? 'battle.left.fire' : 'battle.left.idle', Math.max(0, time - attackedAt)), r = f.frame;
                ctx.drawImage(tankBattle, r.x, r.y, r.w, r.h, 660, 130, 288, 192);
            } else {
                const f = frame(heroData, 'escape.left.idle', time), r = f.frame;
                ctx.drawImage(heroAtlas, r.x, r.y, r.w, r.h, 780, 175, 128, 128);
            }
            ctx.font = '18px sans-serif'; ctx.fillStyle = '#fff1cc'; ctx.fillText('我方', 785, 350);
        }
        async function travel(goal: (p: Point) => boolean): Promise<boolean> {
            const s = app.snapshot, map = content.maps[s.map.mapId], hero = actor(s), token = ++generation;
            const path = findRoute(map, hero.position!, goal, hero.driver!.mode);
            for (const direction of path) {
                if (token !== generation || app.snapshot.battle) return false;
                const result = app.send({ type: 'Move', direction }); if (!result.ok) throw new Error(result.error);
                if (app.snapshot.pending) { await app.scenes.transition(); return true; }
                await new Promise(resolve => setTimeout(resolve, 55));
            }
            return true;
        }
        async function home(): Promise<void> {
            if (app.snapshot.battle) return;
            if (app.snapshot.map.mapId === 'r01_world' && !await travel(p => p.x === 65 && p.y === 51)) return;
            if (app.snapshot.map.mapId === 'r01_town') {
                const father = content.maps.r01_town.objects.find(o => o.id === 'facility.r01.father')!;
                if (!await travel(p => p.x >= father.x - 1 && p.x <= father.x + 1 && p.y >= father.y - 1 && p.y <= father.y + 1)) return;
                if (!app.snapshot.battle) send({ type: 'Interact', objectId: father.id });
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
                await new Promise(resolve => setTimeout(resolve, 90));
            }
        }
        function interact(): void {
            const s = app.snapshot, p = actor(s).position!;
            const object = content.maps[s.map.mapId].objects.filter(o => !o.unlockFlag || s.flags[o.unlockFlag]).sort((a, b) =>
                Number(b.kind === 'facility' || b.kind === 'visible-enemy') - Number(a.kind === 'facility' || a.kind === 'visible-enemy')).find(o =>
                    p.x >= o.x - 1 && p.x < o.x + o.width + 1 && p.y >= o.y - 1 && p.y < o.y + o.height + 1);
            if (object) send({ type: 'Interact', objectId: object.id }); else message('附近没有可交互对象。');
        }
        $('home').onclick = () => { void home().catch(e => message(String(e))); };
        $('explore').onclick = () => { void explore().catch(e => message(String(e))); };
        $('interact').onclick = interact;
        $('mode').onclick = () => send({ type: 'ChangeTravelMode', mode: actor().driver!.mode === 'drive' ? 'walk' : 'drive' });
        $('main').onclick = () => battleAction({ type: 'Attack', targetId: selectedTarget, weapon: 'main' });
        $('personal').onclick = () => battleAction({ type: 'Attack', targetId: selectedTarget, weapon: 'personal' });
        $('defend').onclick = () => battleAction({ type: 'Defend' });
        $('heal').onclick = () => battleAction({ type: 'Item', itemId: 'heal' });
        $('repair').onclick = () => battleAction({ type: 'Item', itemId: 'repair' });
        $('flee').onclick = () => battleAction({ type: 'Flee' });
        $('finish').onclick = () => { const b = app.snapshot.battle; if (b) send({ type: 'FinishBattle', battleId: b.id }); };
        $('auto').onclick = () => { autoBattle = !autoBattle; $('auto').textContent = autoBattle ? '停止自动指令' : '自动选择指令'; };
        $('save').onclick = () => { try { localStorage.setItem('mmw.v1.backup', localStorage.getItem('mmw.v1') || ''); localStorage.setItem('mmw.v1', JSON.stringify(app.save())); message('探索进度已保存。'); } catch (e) { message(String(e)); } };
        $('load').onclick = () => { try { const data = JSON.parse(localStorage.getItem('mmw.v1') || 'null'); if (!data) throw new Error('没有存档'); attach(data); message('已读取探索进度。'); } catch (e) { message(`读档失败，当前进度保留：${String(e)}`); } };
        document.querySelectorAll<HTMLButtonElement>('[data-direction]').forEach(button => button.onclick = () => { generation++; send({ type: 'Move', direction: button.dataset.direction as Facing }); });
        document.addEventListener('keydown', event => {
            if (event.ctrlKey || event.altKey || event.metaKey || (event.target as HTMLElement)?.tagName === 'SELECT') return;
            const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
            if (!directions[key] && !['e', 'v'].includes(key)) return;
            event.preventDefault(); if (event.repeat) return; generation++;
            if (directions[key]) { held = [...held.filter(k => k !== key), key]; send({ type: 'Move', direction: directions[key] }); }
            if (key === 'e') interact(); if (key === 'v') $('mode').click();
        });
        document.addEventListener('keyup', e => { const key = e.key.length === 1 ? e.key.toLowerCase() : e.key; held = held.filter(k => k !== key); });
        window.addEventListener('blur', () => { held = []; accumulator = 0; });
        document.addEventListener('visibilitychange', () => { held = []; accumulator = 0; });
        let lastAuto = 0;
        function tick(time: number): void {
            const delta = Math.min((time - previous) / 1000, 0.1); previous = time; accumulator += delta;
            if (app.scenes.busy || app.snapshot.battle) { held = []; accumulator = 0; }
            if (accumulator >= 0.14) { accumulator = 0; const direction = directions[held[held.length - 1]]; if (direction) send({ type: 'Move', direction }); }
            if (app.snapshot.battle) {
                drawBattle(time);
                if (autoBattle && time - lastAuto > 700 && app.snapshot.battle.phase === 'command') {
                    lastAuto = time;
                    if (actor().actor!.hp < 35 && inventory().items.some(i => i.templateId === 'item.heal')) battleAction({ type: 'Item', itemId: 'heal' });
                    else battleAction({ type: 'Attack', targetId: selectedTarget, weapon: actor().driver!.mode === 'drive' && tank().vehicle!.ammo > 0 ? 'main' : 'personal' });
                }
            } else { autoBattle = false; $('auto').textContent = '自动选择指令'; drawMap(time); }
            requestAnimationFrame(tick);
        }
        attach(); $('startup').hidden = true; requestAnimationFrame(tick);
    } catch (error) { $('startup').textContent = `初始化失败：${String(error)}`; }
}
