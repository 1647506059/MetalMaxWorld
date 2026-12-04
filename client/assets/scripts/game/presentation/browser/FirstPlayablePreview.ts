import { GameApplication } from '../../application/GameApplication';
import type { GameUpdate } from '../../application/GameApplication';
import type { WorldChunkFiles } from '../../application/WorldChunkResidency';
import { discardObsoleteChapterSaves } from '../../application/FirstChapterSave';
import { findRoute, heldTravelDirection } from '../../application/Navigation';
import { BrowserScenePort } from '../../infrastructure/browser/BrowserScenePort';
import { portalAt } from '../../content/definitions/MapDefinition';
import type { Facing, Point } from '../../content/definitions/MapDefinition';
import type { V1Content } from '../../content/definitions/V1Content';
import type { PlayableWorldChunk, WorldChunkManifest } from '../../content/world/WorldGrid';
import type { InteractionPresentation, PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import { enemies } from '../../content/definitions/BattleDefinition';
import { battleSupplyCounts } from '../../content/definitions/ChapterItems';
import { tankTrackPatches } from '../shared/TankTrackMotion';
import { tankMapGun, tankMapPose, TANK_MAP_SCALE } from '../shared/TankMapPose';
import { FC_MAP_CELL_PIXELS, MAP_TILE_SIZE, MAP_MOVE_TAIL_MS, MAP_CONTINUOUS_PULSE_MS, MAP_MOVEMENT_FRAME_RATE, MAP_MOVE_REPEAT_SECONDS, heldTravelDistance, mapUnitRect } from '../shared/MapScale';
import { MapMovement, mapCamera } from '../shared/MapMovement';
import { mapPassage } from '../shared/MapPassage';
import { createLiftTravel, sampleLift } from '../shared/MapLift';
import type { TrackMotion } from '../shared/TankTrackMotion';
import { BattlePlayback } from '../shared/BattlePlayback';
import { battleLog } from '../shared/BattleLog';
import { BattleMenu } from '../shared/BattleMenu';
import { encounterStatus } from '../shared/EncounterStatus';
import { bagSummary, conversationTopics, journeyRecord } from '../shared/FieldGuide';
import { fieldTile, parkingCorners, projectField } from '../shared/FieldProjection';
import { FieldTerrain } from '../shared/FieldTerrain';
import { FIELD_COLLISION_MARK, FIELD_COLLISION_TINT, FieldCollisionWindow, fieldCollisionColors, fieldCollisionKinds, fieldCollisionLabels } from '../shared/FieldCollisionDebug';
import { FactoryFieldPower } from '../shared/FactoryFieldPower';
import { factoryRampOffset } from '../shared/FactoryFieldArt';
import { fieldInk, fieldSign, fieldSignLayout, fieldText, fieldTheme, paintFieldSign, worldFieldTheme } from '../shared/FieldArt';
import { renderRegionSurvey } from './RegionSurveyPanel';
import { mapViewport } from './MapViewport';
import { chapterObjective } from '../../simulation/systems/ChapterSystem';
import { chapterActions, equipmentSummary } from '../../simulation/ChapterServices';
import { nearVehicle, vehicleAmmoCapacity, vehicleName } from '../../simulation/systems/VehicleSystem';
import { battleEnemySlot, battleRegion, composeBattleScene } from '../shared/BattleScene';
import type { BattleVisualData, BattleTankArt } from '../shared/BattleScene';

interface Rect { x: number; y: number; w: number; h: number }
interface Animations { meta?: BattleTankArt & { trackMotion?: TrackMotion; mapAnimationMode?: string }; frames: Record<string, { frame: Rect; atlas?: string }>; animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }> }
interface Monsters { monsters: Array<{ id: string; frames: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } }> }> }
const directions: Record<string, Facing> = { ArrowUp: 'north', w: 'north', ArrowRight: 'east', d: 'east', ArrowDown: 'south', s: 'south', ArrowLeft: 'west', a: 'west' };
const directionKeys = { north: 'up', east: 'right', south: 'down', west: 'left' } as const;
const SAVE_SLOT = 'mmw.v1', BACKUP_SLOT = `${SAVE_SLOT}.backup`;
function frame(data: Animations, clipName: string, time: number): { frame: Rect; atlas?: string } {
    const clip = data.animations[clipName], total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? time % total : Math.min(time, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return data.frames[clip.frames[i]];
}

/** Real GameApplication state rendered through Canvas/DOM. No gameplay state is owned here. */
export async function startFirstPlayablePreview(): Promise<void> {
    const $ = (id: string): HTMLElement => document.getElementById(id)!;
    const json = async <T>(name: string, options?: RequestInit): Promise<T> => {
        const response = await fetch(`/v1/${name}.json`, options); if (!response.ok) throw new Error(`加载失败：${name}`); return response.json() as Promise<T>;
    };
    const image = (name: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
        const value = new Image(); value.onload = () => resolve(value); value.onerror = () => reject(new Error(`图像加载失败：${name}`)); value.src = `/v1/${name}.png`;
    });
    try {
        const [content, worldChunkManifest, heroData, tankData, monsterData, worldAtlas, townAtlas, interiorAtlas, heroAtlas, tankMap, tankBattle, monsterAtlas, battleData, battleBackgrounds, battleEffects] = await Promise.all([
            json<V1Content>('region01'), json<WorldChunkManifest>('world-chunks'), json<Animations>('hero-animations'), json<Animations>('tank-animations'), json<Monsters>('monsters-animations'),
            image('world-atlas'), image('town-atlas'), image('interior-atlas'), image('hero-atlas'), image('tank-map-atlas'), image('tank-battle-atlas'), image('monsters-atlas'),
            json<BattleVisualData>('battle-data'), image('battle-backgrounds'), image('battle-effects'),
        ]);
        const worldChunks: WorldChunkFiles = {
            manifest: worldChunkManifest,
            async load(key) {
                const entries = worldChunkManifest.chunks;
                const path = Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : undefined;
                if (!path) throw new Error('区块资源无法读取：' + key);
                return { chunk: await json<PlayableWorldChunk>(path, { cache: 'no-store' }), release() {} };
            },
        };
        const signImageKeys = new Set<string>();
        for (const map of Object.values(content.maps)) for (const object of map.objects) {
            const { imageKey } = fieldSign(map, object);
            if (imageKey) signImageKeys.add(imageKey);
        }
        const fieldSignPictures = new Map<string, HTMLImageElement>();
        const residents: Record<string,HTMLImageElement> = {};
        await Promise.all([
            ...Array.from(signImageKeys, async key => { fieldSignPictures.set(key, await image('interaction/'+key)); }),
            ...['merchant','guard','assistant'].flatMap(role => [0,1].map(async i => { residents[role+i] = await image('npc-'+role+i); })),
        ]);
        const mapCanvas = $('map') as HTMLCanvasElement, mapContext = mapCanvas.getContext('2d')!;
        const collisionWindow = new FieldCollisionWindow();
        let collisionDebug = false;
        for (const kind of fieldCollisionKinds) {
            const key = $('collision-key-'+kind);
            key.textContent = fieldCollisionLabels[kind];
            key.style.color = fieldCollisionColors[kind];
        }
        const narrow = window.matchMedia?.('(max-width: 600px)');
        const mapStage = document.getElementById('map-stage');
        let interiorView = false, streamedView = false;
        let roomView: { width: number; height: number } | undefined;
        let stageSize: { width: number; height: number } | undefined;
        let mapScale = 1;
        let mapViewportDirty = true;
        const applyMapViewport = (): void => {
            mapViewportDirty = false;
            const viewport = stageSize && mapViewport(stageSize.width, stageSize.height, window.devicePixelRatio, roomView, interiorView, streamedView);
            const width = viewport?.width ?? (narrow?.matches ? 512 : 960);
            const height = viewport?.height ?? (narrow?.matches ? 352 : interiorView ? 416 : 576);
            mapScale = viewport?.scale ?? 1;
            if (mapCanvas.width !== width) mapCanvas.width = width;
            if (mapCanvas.height !== height) mapCanvas.height = height;
        };
        const measureMap = (bounds: { width: number; height: number } | undefined = mapStage?.getBoundingClientRect?.()): void => {
            if (bounds && bounds.width > 0 && bounds.height > 0) stageSize = { width: bounds.width, height: bounds.height };
            mapViewportDirty = true;
        };
        measureMap(); narrow?.addEventListener('change', () => { mapViewportDirty = true; });
        window.addEventListener('resize', () => measureMap());
        const ObserveResize = typeof ResizeObserver === 'function' ? ResizeObserver : window.ResizeObserver;
        if (mapStage && ObserveResize) new ObserveResize(entries => measureMap(entries[0]?.contentRect)).observe(mapStage);
        const battleCanvas = $('battle-canvas') as HTMLCanvasElement, battleContext = battleCanvas.getContext('2d')!;
        let app: GameApplication, off: (() => void) | undefined, instance = '', selectedTarget = '';
        let loadingSave = false, waitingForChunk = false, returningBattle = false;
        let movedAt = -10000, movedMode = '', attackedAt = -10000, generation = 0, autoBattle = false;
        let trackClock = 0, walkClock = 0, mapDrawAt = performance.now();
        let movement = new MapMovement(), terrain = new FieldTerrain(), latestUpdate: GameUpdate;
        let factoryPower = new FactoryFieldPower();
        let theme = worldFieldTheme;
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
        let held: Array<{id:string;direction:Facing}> = [], previous = performance.now(), heldSeconds = 0;
        let continuous = false;
        function releaseDirection(id: string): void {
            held = held.filter(input => input.id !== id);
            if (!held.length) {
                heldSeconds = 0;
                setChunkWaiting(false);
                if (continuous) movedAt = -10000;
            }
        }
        function holdDirection(id: string, direction: Facing): void {
            held = held.filter(input => input.id !== id);
            held.push({id,direction});
        }
        const actor = (s = latestUpdate.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = (s = latestUpdate.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const inventory = (s = latestUpdate.snapshot) => s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        const messagePanel = $('message'), interactionVisual = $('interaction-visual') as HTMLImageElement;
        const interactionTitle = $('interaction-title'), interactionCopy = $('interaction-copy'), interactionFeedback = $('interaction-feedback');
        const interactionNext = $('interaction-next'), interactionClose = $('interaction-close');
        const port = new BrowserScenePort((_, id) => { instance = id; held = []; movedAt = -10000; mapDrawAt = performance.now(); });
        let fieldId: string | null = null;
        let fieldPage = 0, fieldCursor = 0, battleCursor = 0;
        type FieldSelection = { id: string; page: number; cursor: number };
        let interaction: { presentation: InteractionPresentation; page: number; returnField?: FieldSelection } | undefined;
        let dialogueClosed: Promise<void> | undefined, releaseDialogue: (() => void) | undefined;
        let lift: ReturnType<typeof createLiftTravel>, liftClosed: Promise<void> | undefined, releaseLift: (() => void) | undefined;
        let liftDirection: 'up' | 'down' = 'up';
        let liftNotice = '';
        let visualRequest = 0;
        let visibleChoices: HTMLButtonElement[] = [];
        const perPage = 5;
        function renderMessage(text = ''): void {
            const line = interaction?.presentation.lines[interaction.page];
            const title = line?.kind === 'speech' ? line.speakerName : line?.kind === 'inspect' ? line.objectName : '';
            const key = line?.kind === 'speech' ? line.portraitKey : line?.kind === 'inspect' ? line.imageKey : undefined;
            const url = key ? '/v1/interaction/' + key + '.png' : '';
            if (interactionVisual.dataset.src !== url) {
                const request = ++visualRequest;
                interactionVisual.hidden = true;
                interactionVisual.dataset.src = url;
                interactionVisual.removeAttribute?.('src');
                if (url) {
                    interactionVisual.src = url;
                    const show = () => { if (request === visualRequest) interactionVisual.hidden = false; };
                    if (typeof interactionVisual.decode === 'function') void interactionVisual.decode().then(show, () => {});
                    else show();
                }
            }
            interactionTitle.textContent = title; interactionTitle.hidden = !title;
            interactionCopy.textContent = line?.text ?? text;
            messagePanel.dataset.interaction = interaction ? dialogueClosed ? 'dialogue' : 'investigation' : 'plain';
            messagePanel.hidden = !line && !text;
            const more = !!interaction && interaction.page + 1 < interaction.presentation.lines.length;
            interactionNext.hidden = !interaction || (!dialogueClosed && !more);
            interactionNext.textContent = more ? '下一句' : '结束对话';
            if (interaction) interactionNext.setAttribute('aria-label', interactionNext.textContent + '，第 ' +
                (interaction.page + 1) + ' 句，共 ' + interaction.presentation.lines.length + ' 句');
            interactionClose.hidden = !interaction;
        }
        function resetInteraction(): void {
            interaction = undefined;
            dialogueClosed = undefined;
            releaseDialogue?.(); releaseDialogue = undefined;
            interactionFeedback.textContent = ''; interactionFeedback.hidden = true;
        }
        function message(text: string): void {
            if (dialogueClosed) {
                interactionFeedback.textContent = text;
                interactionFeedback.hidden = !text;
                return;
            }
            const closedInteraction = !!interaction;
            resetInteraction();
            renderMessage(text);
            if (closedInteraction) project(latestUpdate.snapshot);
        }
        function showInteraction(presentation: InteractionPresentation): void {
            if (!presentation.lines.length) return;
            resetInteraction();
            interaction = { presentation, page: 0 };
            if (presentation.lines.some(line => line.kind === 'speech')) {
                dialogueClosed = new Promise<void>(resolve => { releaseDialogue = resolve; });
                held = []; heldSeconds = 0;
                if (fieldId !== null) {
                    interaction.returnField = { id: fieldId, page: fieldPage, cursor: fieldCursor };
                    setField(null);
                }
            }
            renderMessage();
        }
        function closeInteraction(restoreField = true): void {
            if (!interaction) return;
            const selection = interaction.returnField;
            resetInteraction();
            renderMessage();
            if (!restoreField) return;
            if (selection && !latestUpdate.snapshot.battle && !latestUpdate.scene.busy) {
                setField(selection.id); fieldPage = selection.page; fieldCursor = selection.cursor;
            }
            project(latestUpdate.snapshot);
        }
        function advanceInteraction(): void {
            if (!interaction) return;
            if (interaction.page + 1 === interaction.presentation.lines.length) closeInteraction();
            else {
                interaction.page++;
                renderMessage();
                project(latestUpdate.snapshot);
            }
        }
        function setField(id: string | null): void {
            fieldId = id; fieldPage = fieldCursor = 0;
            held = []; heldSeconds = 0;
            setChunkWaiting(false);
        }
        function manualInput(): void {
            cancelBattleDemo = true; generation++;
        }
        function clearLift(): void {
            lift = undefined; liftNotice = ''; liftClosed = undefined;
            releaseLift?.(); releaseLift = undefined;
            document.body.dataset.lift = '';
        }
        function updateLoading(): void {
            const { scene } = latestUpdate;
            const passage = scene.passage?.phase || '';
            const liftStatus = liftDirection === 'down' ? '升降台下行…' : '升降台上行…';
            $('loading').textContent = loadingSave ? '正在读取存档…'
                : lift ? liftStatus : scene.busy && (!passage || passage === 'loading') ? '场景加载中…'
                : waitingForChunk ? '区块加载中…' : scene.lastError;
        }
        function setChunkWaiting(waiting: boolean): void {
            if (waitingForChunk === waiting) return;
            waitingForChunk = waiting;
            updateLoading();
        }
        const send = (command: PlayerCommand): void => {
            if (lift || loadingSave) return;
            const result = app.send(command);
            setChunkWaiting(result.retry === 'world-chunk-loading');
            if (!result.ok && !result.retry) message(result.error || '命令失败');
        };
        function battleAction(action: BattleAction): void {
            if (loadingSave) return;
            const battle = latestUpdate.snapshot.battle; if (!battle || playback.busy) return;
            const result = app.send({ type: 'BattleAction', battleId: battle.id, action });
            if (!result.ok) message(result.error || '战斗命令失败');
        }
        function finishBattle(): void {
            if (loadingSave || returningBattle) return;
            const battle = latestUpdate.snapshot.battle;
            if (battle?.phase !== 'result' || playback.busy) return;
            const command = { type: 'FinishBattle', battleId: battle.id } as const;
            const activeApp = app;
            const result = activeApp.send(command);
            if (result.retry === 'world-chunk-loading') {
                returningBattle = true;
                project(latestUpdate.snapshot);
                void activeApp.sendWhenReady(command, () => app === activeApp && !loadingSave && latestUpdate.snapshot.battle?.id === battle.id).then(outcome => {
                    if (app !== activeApp) return;
                    returningBattle = false;
                    if (loadingSave) return;
                    if (!outcome.ok) message(outcome.error || '返回地图失败');
                    project(latestUpdate.snapshot);
                });
            } else if (!result.ok) message(result.error || '返回地图失败');
        }
        function choose(id: string): void {
            battleCursor = 0;
            const s = latestUpdate.snapshot, action = menu.choose(id, s, s.battle?.phase === 'command' && !playback.busy);
            selectedTarget = menu.target;
            if (action) battleAction(action); else project(s);
        }
        function project(snapshot: ReadonlyData<Snapshot>): void {
            const hero = actor(snapshot), vehicle = tank(snapshot).vehicle!, bag = inventory(snapshot), battle = snapshot.battle;
            const map = content.maps[snapshot.map.mapId], atlas = content.views[map.id].atlas;
            const nextTheme = fieldTheme(map,hero.position!);
            if (nextTheme.kind !== document.body.dataset.fieldTheme || nextTheme.panel !== theme.panel || nextTheme.accent !== theme.accent || nextTheme.line !== theme.line) {
                document.body.dataset.fieldTheme = nextTheme.kind;
                for (const key of ['panel','line','accent'] as const) document.body.style?.setProperty(`--${key}`, nextTheme[key]);
            }
            theme = nextTheme;
            const location = lift ? '升降台' : `${hero.position!.x}, ${hero.position!.y}`;
            $('location').textContent = `${theme.title || map.title} · ${location}`;
            const shells = `${vehicle.ammo}/${vehicleAmmoCapacity(vehicle)}发`;
            const car = !snapshot.flags.R01_WAKE || snapshot.flags.R01_FIRST_TANK ? `　SP ${battle ? playback.sp : vehicle.sp}/${vehicle.maxSp}　主炮 ${shells}` : '';
            $('status').textContent = `${hero.driver!.mode === 'drive' ? '驾驶'+vehicleName(vehicle) : '徒步'}　Lv.${hero.actor!.level}\nHP ${battle ? playback.hp : hero.actor!.hp}/${hero.actor!.maxHp}${car}${battle ? '' : `\n${bag.money}G　经验 ${hero.actor!.experience || 0}`}`;
            $('battle-party').textContent = `主角 HP ${playback.hp}/${hero.actor!.maxHp}${playback.mode === 'drive' ? `　${vehicleName(vehicle)} SP ${playback.sp}/${vehicle.maxSp}` : '　徒步中'}\n主炮 ${shells}　${battleSupplyCounts(bag.items)}`;
            const nextInterior = atlas === 'interior', nextRoom = map.parentTownId ? content.views[map.id] : undefined;
            const nextStreamed = !!latestUpdate.worldTiles;
            if (nextInterior !== interiorView || nextRoom !== roomView || nextStreamed !== streamedView) {
                interiorView = nextInterior; roomView = nextRoom; streamedView = nextStreamed; mapViewportDirty = true;
            }
            const nearby = latestUpdate.nearby;
            const owned = !snapshot.flags.R01_WAKE || !!snapshot.flags.R01_FIRST_TANK;
            const driving = hero.driver!.mode === 'drive';
            document.body.dataset.atlas = atlas;
            $('map-class').textContent = theme.area;
            mapCanvas.setAttribute('aria-label', (theme.title || map.title)+' · 探索地图');
            const liftDestination = liftDirection === 'down' ? '下层隔离室' : '上层维护库';
            $('progress').textContent = lift ? `搭乘升降台前往${liftDestination}` : chapterObjective(snapshot);
            $('danger').textContent = atlas === 'world' ? encounterStatus(map, hero.position!, snapshot.flags, snapshot.map.encounterDistance, snapshot.map.safeDistance) : '';
            $('interact').textContent = interaction ? 'E　' + (interactionNext.hidden ? '收起调查' : interactionNext.textContent) :
                nearby.length ? 'E　'+nearby[0].label+(nearby.length > 1 ? ' 等' : '') : 'E　调查';
            $('interact').toggleAttribute('disabled', !!lift || !interaction && (!nearby.length || fieldId !== null));
            $('mode').textContent = driving ? 'V　下车' : 'V　上车';
            $('mode').hidden = !owned;
            $('mode').toggleAttribute('disabled', !!lift || !!dialogueClosed || !owned || fieldId !== null || !driving && !nearVehicle(hero.position!,tank(snapshot).position!,map.vehicleFootprint));
            $('home').hidden = !['r01_town','r01_world'].includes(snapshot.map.mapId);
            $('explore').hidden = !snapshot.flags.R01_HOME || $('home').hidden;
            for (const id of ['equipment', 'survey', 'journal', 'home', 'explore']) $(id).toggleAttribute('disabled', !!lift || !!dialogueClosed);
            if (battle || snapshot.pending) setField(null);
            $('field-panel').hidden = fieldId === null;
            mapCanvas.hidden = fieldId !== null;
            $('collision-legend').hidden = !collisionDebug || fieldId !== null || !!battle;
            $('collision-debug').toggleAttribute('disabled', !!lift || !!dialogueClosed || fieldId !== null || !!battle || latestUpdate.scene.busy);
            if (collisionDebug) {
                const footprint = map.vehicleFootprint || 1;
                $('collision-footprint').textContent = footprint === 1 ? '战车按当前格判定' : `战车按左上格及 ${footprint}×${footprint} 占位判定`;
            }
            if (fieldId !== null) drawFieldMenu(snapshot);
            const passage = latestUpdate.scene.passage?.phase || '';
            document.body.dataset.passage = passage;
            updateLoading();
            const encounter = !!battle && playback.encounterActive;
            $('exploration').hidden = !!battle && !encounter; $('battle').hidden = !battle || encounter;
            $('encounter-flash').hidden = !encounter;
            document.body.dataset.encounter = String(encounter);
            document.body.dataset.mode = battle ? 'battle' : 'exploration'; document.body.dataset.map = snapshot.map.mapId;
            $('save').toggleAttribute('disabled', loadingSave || !!lift || !!battle || latestUpdate.scene.busy);
            $('load').toggleAttribute('disabled', loadingSave || !!lift || latestUpdate.scene.busy);
            if (!battle) return;
            menu.observe(snapshot);
            const busy = playback.busy;
            document.body.dataset.presenting = String(busy);
            $('battle-heading').textContent = busy ? `第 ${Math.max(1, battle.round)} 回合 · 演出中` : battle.phase === 'result' ? ({ victory: '战斗胜利', defeat: '战斗失败', fled: '成功脱离' }[battle.outcome!] || '') : `第 ${battle.round + 1} 回合 · 选择行动`;
            $('battle-caption').textContent = returningBattle ? '正在准备返回地图…' : busy ? playback.intro > 0 ? '战车驶入战场…' : '行动演出中…' : battle.phase === 'command' ? menu.page === 'targets' ? '选择左侧目标，或直接点击要攻击的敌人。' : '选择战斗指令。' : battle.outcome === 'victory' ? `奖励已结算，${playback.returnSeconds}秒后返回大地图，也可立即返回。` : '确认结算，继续探索。';
            $('battle-region').textContent = battleData.backgrounds[battleRegion(battle.backgroundKey)].name;
            $('battle-actions').hidden = battle.phase !== 'command' && !busy; $('finish').hidden = battle.phase !== 'result' || busy || returningBattle;
            const alive = snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0);
            if (!alive.some(e => e.components.battleUnit!.unitId === selectedTarget)) selectedTarget = '';
            $('battle-log').textContent = battleLog(snapshot, playback, selectedTarget);
            const ready = !busy && battle.phase === 'command';
            const view = menu.view(snapshot, ready);
            if (!view.entries[battleCursor]?.enabled) battleCursor = Math.max(0, view.entries.findIndex(e => e.enabled));
            const targets = $('targets'); targets.replaceChildren();
            targets.hidden = menu.page !== 'targets';
            for (const entry of view.entries.filter(e => e.id.startsWith('enemy:'))) {
                const button = document.createElement('button');
                button.textContent = entry.label; button.disabled = !entry.enabled;
                button.dataset.selected = String(view.entries[battleCursor]?.id === entry.id && ready);
                button.onclick = () => choose(entry.id);
                targets.append(button);
            }
            $('command-heading').textContent = battle.phase === 'result' && !busy ? '战斗结算' : view.heading;
            $('menu-context').textContent = battle.phase === 'command' && !busy ? view.context : '';
            for (const id of menuButtons) {
                const entry = view.entries.find(e => e.id === id);
                $(id).hidden = !entry; $(id).toggleAttribute('disabled', !entry?.enabled);
                $(id).dataset.selected = String(view.entries[battleCursor]?.id === id && ready);
                if (entry) $(id).textContent = entry.label;
            }
        }
        function createApplication(restored?: unknown): GameApplication {
            return new GameApplication(content.maps, port, 0x524f31, restored, undefined, worldChunks);
        }
        function attach(candidate: GameApplication): void {
            closeInteraction(false);
            clearLift();
            generation++; setField(null); battleCursor = 0; autoBattle = false; returningBattle = false; movedAt = attackedAt = -10000; off?.(); app?.dispose();
            trackClock = walkClock = 0; mapDrawAt = performance.now();
            movement = new MapMovement();
            terrain = new FieldTerrain();
            factoryPower = new FactoryFieldPower();
            playback = new BattlePlayback(); battleDrawAt = performance.now(); presentationStamp = '';
            menu = new BattleMenu();
            app = candidate;
            off = app.subscribeUpdates(update => {
                latestUpdate = update;
                const { snapshot, events } = update;
                const now = performance.now(), map = content.maps[snapshot.map.mapId];
                const previousInteraction = interaction;
                const liftEvent = events.find(event => event.type === 'LiftTravel');
                if (liftEvent) {
                    lift = createLiftTravel(liftEvent.data, movement.hero.sample(now), now);
                    if (lift) {
                        liftDirection = liftEvent.data.direction === 'down' ? 'down' : 'up';
                        closeInteraction(false);
                        setField(null); messagePanel.hidden = true;
                        liftNotice = String(liftEvent.data.text || '');
                        liftClosed = new Promise<void>(resolve => { releaseLift = resolve; });
                        document.body.dataset.lift = 'enter';
                    }
                }
                if (interaction && (snapshot.battle || snapshot.pending || interaction.presentation.mapId !== snapshot.map.mapId))
                    closeInteraction(false);
                movement.observe(snapshot,events,now);
                terrain.observe(map,snapshot,events,now);
                factoryPower.observe(map,snapshot.flags,now);
                playback.observe(snapshot, events);
                let notice: string | undefined, presentation: InteractionPresentation | undefined;
                for (const event of events) {
                    if (event.type === 'Moved' || event.type === 'PositionAdvanced') {
                        continuous = event.type === 'PositionAdvanced';
                        movedAt = performance.now(); movedMode = String(event.data.mode);
                        if (interaction && !dialogueClosed) closeInteraction(false);
                    }
                    if (event.type === 'Blocked' && continuous) movedAt = -10000;
                    if (event.type === 'TravelModeChanged') { held = []; heldSeconds = 0; continuous = false; }
                    if (event.type === 'TravelModeChanged' || event.type === 'BattleStarted' || event.type === 'BattleFinished') movedAt = -10000;
                    if (typeof event.data.text === 'string') notice = event.data.text;
                    if (event.presentation) presentation = event.presentation;
                    if (event.type === 'BattleStarted') { held = []; generation++; attackedAt = -10000; }
                    if (event.type === 'BattleTurn' && event.data.mainFired) attackedAt = performance.now();
                }
                if (!lift) {
                    if (presentation && !snapshot.battle && !snapshot.pending && presentation.mapId === snapshot.map.mapId) showInteraction(presentation);
                    else if (notice !== undefined) message(notice);
                }
                const step = events.length === 1 && events[0].type === 'PositionAdvanced' ? events[0] : undefined;
                if (!step || interaction !== previousInteraction || step.data.entered || step.data.tileCompleted || step.data.turned) project(snapshot);
            });
        }
        async function loadSave(): Promise<void> {
            if (loadingSave || lift || latestUpdate.scene.busy) return;
            manualInput();
            let candidate: GameApplication | undefined;
            try {
                const data = JSON.parse(localStorage.getItem(SAVE_SLOT) || 'null');
                if (!data) throw new Error('没有存档');
                candidate = createApplication(data);
                loadingSave = true;
                project(latestUpdate.snapshot);
                if (!await candidate.start()) throw new Error(candidate.currentUpdate.scene.lastError || '存档场景加载失败');
                loadingSave = false;
                attach(candidate);
                candidate = undefined;
                message('已读取探索进度。');
            } catch (error) {
                candidate?.dispose();
                message('读档失败，当前进度保留：' + String(error));
            } finally {
                loadingSave = false;
                project(latestUpdate.snapshot);
            }
        }
        function drawMap(time: number, liftFrame?: ReturnType<typeof sampleLift>): void {
            // Resizing clears the canvas. Apply the dimensions only when replacing the frame.
            if (mapViewportDirty) applyMapViewport();
            const hideUpper = !!liftFrame?.hideUpper;
            const s = hideUpper
                ? { ...latestUpdate.snapshot, flags: { ...latestUpdate.snapshot.flags, R01_FALL: false } } : latestUpdate.snapshot;
            const hero = actor(s), vehicle = tank(s), p = hero.position!, view = content.views[s.map.mapId];
            const map = content.maps[s.map.mapId];
            const passage = mapPassage(latestUpdate.scene.passage,s.map.mapId);
            const heroDisplay = liftFrame?.position || passage?.position || movement.hero.sample(time);
            const tankDisplay = passage?.mode === 'drive' ? passage.position : movement.tank.sample(time);
            const moving = time - movedAt < (continuous ? MAP_CONTINUOUS_PULSE_MS : MAP_MOVE_TAIL_MS);
            const ms = Math.min(100, Math.max(0, time - mapDrawAt));
            const movingMode = liftFrame ? 'walk' : passage?.mode || movedMode;
            const tracksMoving = passage ? passage.moving && passage.mode === 'drive' : moving || movement.tank.moving;
            const heroMoving = liftFrame?.moving ?? (passage ? passage.moving && passage.mode === 'walk' : moving || movement.hero.moving);
            if (tracksMoving && movingMode === 'drive' && hero.driver!.mode === 'drive') trackClock += ms;
            if (heroMoving && movingMode === 'walk' && hero.driver!.mode === 'walk') walkClock += ms;
            mapDrawAt = time;
            const ctx = mapContext, tile = MAP_TILE_SIZE;
            const width = mapCanvas.width / mapScale, height = mapCanvas.height / mapScale;
            const visibleCols = width / tile, visibleRows = height / tile;
            const pixelsPerTile = stageSize ? FC_MAP_CELL_PIXELS : MAP_TILE_SIZE;
            const camera = mapCamera(heroDisplay, view, visibleCols, visibleRows, pixelsPerTile);
            const cameraX = camera.x, cameraY = camera.y;
            const gridX = Math.floor(cameraX), gridY = Math.floor(cameraY);
            const offsetX = Math.round((cameraX-gridX)*tile), offsetY = Math.round((cameraY-gridY)*tile);
            const cols = Math.ceil((width + offsetX) / tile), rows = Math.ceil((height + offsetY) / tile);
            const atlas = { world:worldAtlas, town:townAtlas, interior:interiorAtlas }[view.atlas];
            ctx.setTransform(mapScale, 0, 0, mapScale, 0, 0);
            ctx.imageSmoothingEnabled = false; ctx.fillStyle = fieldInk; ctx.fillRect(0, 0, width, height);
            const layer = (tiles: typeof view.layers[number]): void => {
                for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
                    const gid = fieldTile(view, tiles, map, s.flags, gridX+x, gridY+y, latestUpdate.worldTiles); if (!gid) continue;
                    let id = gid - view.firstGid;
                    if (view.atlas === 'world') {
                        const animation = content.waterAnimations.find(a => a.localId === id);
                        if (animation) { let t = time % animation.frames.reduce((sum, f) => sum + f.durationMs, 0); for (const f of animation.frames) { id = f.localId; if (t < f.durationMs) break; t -= f.durationMs; } }
                    }
                    ctx.drawImage(atlas, 1 + id % 16 * 34, 1 + Math.floor(id / 16) * 34, 32, 32, x * tile-offsetX, y * tile-offsetY, tile, tile);
                }
            };
            view.layers.filter(l => l.name !== 'Occlusion').forEach(layer);
            const field = projectField(map, view, s, camera, heroDisplay, tankDisplay, width, height,
                { focusedId: latestUpdate.nearby[0]?.id, signPlacement: 'world', fieldObjects: latestUpdate.fieldObjects });
            if (field.parking && !passage && !liftFrame) {
                ctx.fillStyle = '#c3ae75';
                for (const r of parkingCorners(field.parking)) ctx.fillRect(r.x,r.y,r.width,r.height);
            }
            const drawTerrainMarks = (): void => {
                for (const r of terrain.sample(time)) {
                    const x = r.x-cameraX*tile, y = r.y-cameraY*tile;
                    if (x+r.width > 0 && y+r.height > 0 && x < width && y < height) {
                        ctx.fillStyle = r.color; ctx.fillRect(x,y,r.width,r.height);
                    }
                }
            };
            const foregroundTerrainMarks = map.id === 'r01_lab';
            if (!foregroundTerrainMarks) drawTerrainMarks();
            const power = factoryPower.sample(time, !hideUpper);
            if (power.length) {
                ctx.save();
                for (const r of power) {
                    const x = r.x-cameraX*tile, y = r.y-cameraY*tile;
                    if (x+r.width <= 0 || y+r.height <= 0 || x >= width || y >= height) continue;
                    ctx.globalAlpha = r.opacity;
                    ctx.fillStyle = r.color;
                    ctx.fillRect(x,y,r.width,r.height);
                }
                ctx.restore();
            }
            const phase = Math.floor(time/500)%2;
            for (const {portrait, center} of field.objects) {
                if (!portrait) continue;
                const resident = residents[portrait+phase];
                if (resident) ctx.drawImage(resident,center.x-tile/2,center.y-tile/2,tile,tile);
                else {
                    const r = monsterData.monsters.find(m => m.id === portrait)?.frames[phase].rect;
                    if (r) ctx.drawImage(monsterAtlas,r.x,r.y,r.width,r.height,center.x-24,center.y-24,48,48);
                }
            }
            const drawUnit = (point: typeof p, isTank: boolean): void => {
                if (!isTank && liftFrame?.actorOpacity === 0) return;
                const mode = isTank ? 'drive' : 'walk';
                const walking = (isTank ? tracksMoving : heroMoving) && movingMode === mode;
                const heading = !isTank && liftFrame ? liftFrame.facing :
                    passage?.mode === mode ? passage.facing : (isTank ? movement.tank : movement.hero).facing(point.facing);
                const direction = directionKeys[heading], layeredTracks = isTank && !!tankData.meta?.trackMotion;
                const tankPose = isTank ? tankMapPose(tankData, direction, trackClock, walking && hero.driver!.mode === 'drive') : undefined;
                const r = tankPose?.frame || frame(heroData, `escape.${direction}.${walking ? 'walk' : 'idle'}`,
                    walking ? walkClock * MAP_MOVEMENT_FRAME_RATE : time).frame;
                const display = isTank ? tankDisplay : heroDisplay;
                const yOffset = (tankPose?.yOffset ?? 0) + factoryRampOffset(map, display);
                const {x,y,w,h} = mapUnitRect(display.x, display.y, cameraX, cameraY, yOffset, pixelsPerTile);
                if (!isTank && liftFrame) { ctx.save(); ctx.globalAlpha = liftFrame.actorOpacity; }
                ctx.drawImage(isTank ? tankMap : heroAtlas, r.x, r.y, r.w, r.h,
                    x, y, w, h);
                if (!isTank && liftFrame) ctx.restore();
                if (layeredTracks) for (const { source, target } of tankTrackPatches(r, tankData.meta?.trackMotion, direction, trackClock * MAP_MOVEMENT_FRAME_RATE)) {
                    ctx.drawImage(tankMap, source.x, source.y, source.w, source.h,
                        x + target.x * TANK_MAP_SCALE, y + target.y * TANK_MAP_SCALE, target.w * TANK_MAP_SCALE, target.h * TANK_MAP_SCALE);
                }
                if (isTank) for (const patch of tankMapGun(vehicle.vehicle!.secondaryGun, direction)) {
                    ctx.fillStyle = patch.color;
                    ctx.fillRect(x + patch.x, y + patch.y, patch.w, patch.h);
                }
            };
            if (field.tankVisible) drawUnit(vehicle.position!, true);
            if (hero.driver!.mode === 'walk') drawUnit(p, false);
            view.layers.filter(l => l.name === 'Occlusion').forEach(layer);
            if (foregroundTerrainMarks) drawTerrainMarks();
            if (collisionDebug) {
                const cells = collisionWindow.sample(map,s.flags,camera,width,height);
                ctx.save();
                for (const cell of cells) {
                    const x = cell.x-offsetX, y = cell.y-offsetY;
                    ctx.fillStyle = fieldCollisionColors[cell.kind];
                    ctx.globalAlpha = FIELD_COLLISION_TINT;
                    ctx.fillRect(x+1,y+1,cell.width-2,cell.height-2);
                    ctx.globalAlpha = FIELD_COLLISION_MARK;
                    ctx.fillRect(x+2,y+2,5,5);
                }
                ctx.restore();
            }
            ctx.save(); ctx.font = '13px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (const {sign, label, selected} of field.objects) {
                if (!label || liftFrame) continue;
                const {imageSize, textOffset} = fieldSignLayout(sign);
                paintFieldSign(sign,theme,label,!!selected,(color,x,y,w,h) => { ctx.fillStyle = color; ctx.fillRect(x,y,w,h); });
                if (sign.imageKey) {
                    const picture = fieldSignPictures.get(sign.imageKey)!;
                    ctx.drawImage(picture,label.x+2,label.y+(label.height-imageSize)/2,imageSize,imageSize);
                }
                if (sign.title) {
                    ctx.fillStyle = fieldText;
                    ctx.fillText(sign.title,label.x+label.width/2+textOffset,label.y+label.height/2);
                }
            }
            ctx.restore();
            const shade = liftFrame?.opacity ?? passage?.opacity;
            if (shade) {
                ctx.save();
                ctx.globalAlpha = shade;
                ctx.fillStyle = '#101416';
                ctx.fillRect(0,0,width,height);
                ctx.restore();
            }
        }
        function drawBattle(time: number): void {
            const s = latestUpdate.snapshot; if (!s.battle) return;
            playback.advance(Math.min(100, Math.max(0, time - battleDrawAt))); battleDrawAt = time;
            for (const name of playback.takeSounds()) {
                const clip = sounds[name];
                if (clip) { clip.currentTime = 0; void clip.play().catch(() => {}); }
            }
            const stamp = [playback.encounterActive, playback.busy, playback.pending, playback.caption, playback.hp, playback.sp,
                playback.mode, playback.returnSeconds, playback.records.length].join('|');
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
            const s = latestUpdate.snapshot, map = content.maps[s.map.mapId], hero = actor(s), token = ++generation;
            const path = findRoute(map, hero.position!, goal, hero.driver!.mode);
            for (const direction of path) {
                if (token !== generation || latestUpdate.snapshot.battle) return false;
                const result = await app.sendWhenReady({ type: 'Move', direction }, () => token === generation && !latestUpdate.snapshot.battle);
                if (!result.ok) {
                    if (token !== generation) return false;
                    throw new Error(result.error);
                }
                if (liftClosed) {
                    await liftClosed;
                    return token === generation && !latestUpdate.snapshot.battle;
                }
                if (dialogueClosed) await dialogueClosed;
                if (token !== generation || latestUpdate.snapshot.battle) return false;
                if (latestUpdate.snapshot.pending) {
                    const ready = await app.completeSceneTransition();
                    return ready && token === generation && !latestUpdate.snapshot.battle;
                }
                await new Promise(resolve => setTimeout(resolve, MAP_MOVE_REPEAT_SECONDS * 1000));
            }
            return token === generation && !latestUpdate.snapshot.battle;
        }
        async function approachFirstBattle(): Promise<void> {
            const lab = content.maps.r01_lab;
            const route = [
                { x: 7, y: 7, investigate: 'toolbag', flag: 'R01_TOOLBAG' },
                { x: 14, y: 6, flag: 'R01_ALARM' },
                { x: 21, y: 6, investigate: 'hazard', flag: 'R01_BULKHEAD' },
                { x: 28, y: 6, flag: 'R01_FALL' },
                { x: 24, y: 13, investigate: 'power', flag: 'R01_POWER' },
                { x: 30, y: 16, investigate: 'tank_terminal', flag: 'R01_FIRST_TANK' },
            ];
            for (const stop of route) {
                if (cancelBattleDemo || !await travel(p => p.x === stop.x && p.y === stop.y)) return;
                if (stop.investigate) {
                    const objectId = 'chapter.r01.' + stop.investigate;
                    if (!latestUpdate.nearby.some(o => o.id === objectId)) throw new Error('找不到调查对象：' + objectId);
                    send({ type: 'Interact', objectId });
                }
                if (!latestUpdate.snapshot.flags[stop.flag]) throw new Error('未完成研究所路线：' + stop.flag);
            }
            const parked = tank().position!;
            if (cancelBattleDemo || !await travel(p => nearVehicle({ ...parked, ...p }, parked, lab.vehicleFootprint))) return;
            send({type:'ChangeTravelMode',mode:'drive'});
            if (!await travel(p => p.x === 35 && p.y === 15) || cancelBattleDemo) return;
            await travel(p => p.x === 12 && p.y === 13);
        }
        async function home(): Promise<void> {
            if (loadingSave || latestUpdate.snapshot.battle) return;
            if (latestUpdate.snapshot.map.mapId === 'r01_world' && !await travel(p => p.x === 65 && p.y === 51)) return;
            const homeRoom = content.maps.r01_town_room_father;
            if (!homeRoom) return;
            const location = content.maps[latestUpdate.snapshot.map.mapId];
            if (location.parentTownId === 'r01_town' && location !== homeRoom && !await travel(p => !!portalAt(location,p))) return;
            if (latestUpdate.snapshot.map.mapId === 'r01_town') {
                const town = content.maps.r01_town;
                const doorway = town.portals.find(portal => portal.targetMapId === homeRoom.id)!;
                if (actor().driver!.mode === 'drive') {
                    const landing = town.spawns[doorway.returnSpawnId];
                    if (!await travel(p => p.x === landing.x && p.y === landing.y)) return;
                    send({type:'ChangeTravelMode',mode:'walk'});
                }
                if (!await travel(p => portalAt(town,p) === doorway)) return;
            }
            if (latestUpdate.snapshot.map.mapId === homeRoom.id) {
                const father = homeRoom.objects.find(o => o.id === 'facility.r01.father')!;
                if (!latestUpdate.snapshot.battle && actor().driver!.mode === 'drive') send({type:'ChangeTravelMode',mode:'walk'});
                if (!latestUpdate.snapshot.battle && await travel(p => Math.abs(p.x-father.x)<=1 && Math.abs(p.y-father.y)<=1))
                    send({ type: 'Interact', objectId: father.id });
            }
        }
        async function explore(): Promise<void> {
            if (loadingSave) return;
            if (!latestUpdate.snapshot.flags.R01_HOME) { message('请先回家，在父亲修理铺报平安。'); return; }
            const room = content.maps[latestUpdate.snapshot.map.mapId];
            if (room.parentTownId === 'r01_town' && !await travel(p => !!portalAt(room,p))) return;
            if (latestUpdate.snapshot.map.mapId === 'r01_town' && !await travel(p => p.x === 20 && p.y === 27)) return;
            if (latestUpdate.snapshot.map.mapId !== 'r01_world' || latestUpdate.snapshot.battle) return;
            if (!await travel(p => p.x === 70 && p.y === 42)) return;
            const token = ++generation;
            for (let i = 0; i < 160 && token === generation && !latestUpdate.snapshot.battle; i++) {
                const result = await app.sendWhenReady({ type: 'Move', direction: i % 2 ? 'west' : 'east' },
                    () => token === generation && !latestUpdate.snapshot.battle);
                if (!result.ok) {
                    if (token !== generation) return;
                    message(result.error || '命令失败');
                }
                if (dialogueClosed) await dialogueClosed;
                await new Promise(resolve => setTimeout(resolve, MAP_MOVE_REPEAT_SECONDS * 1000));
            }
        }
        function drawFieldMenu(s: ReadonlyData<Snapshot>): void {
            const map = content.maps[s.map.mapId], id = fieldId || undefined;
            const box = $('field-actions'), survey = id === 'survey';
            const mapTitle = map.parentTownId ? '室内平面图'
                : {world:'地区地图',town:'城镇导览',interior:'设施平面图'}[content.views[map.id].atlas];
            $('field-title').textContent = survey ? mapTitle : id === 'journal' ? '旅途日志' : !id ? '队伍整备' : id === 'nearby' ? '附近目标' : '对话与服务';
            $('survey-content').hidden = !survey; $('field-summary').hidden = survey;
            box.hidden = survey || id === 'journal'; box.replaceChildren();
            $('field-navigation').hidden = true; visibleChoices = [];
            if (survey) { renderRegionSurvey($('survey-content'),map,s,content.views[map.id]); return; }
            if (id === 'journal') { $('field-summary').textContent = chapterObjective(s)+'\n\n'+journeyRecord(s); return; }
            const choices: HTMLButtonElement[] = [];
            const add = (label: string, enabled: boolean, action: () => void) => {
                const button = document.createElement('button'); button.textContent = label; button.disabled = !enabled;
                button.onclick = action; choices.push(button);
            };
            if (id === 'nearby') {
                $('field-summary').textContent = '选择调查对象';
                latestUpdate.nearby.forEach(o => add(o.label,true,() => interactWith(o.id)));
            } else {
                const object = id ? latestUpdate.fieldObjects.find(o => o.id === id) : undefined;
                $('field-summary').textContent = id ? (object?.label || '')+'　'+inventory(s).money+'G'
                    : equipmentSummary(s)+'\n背包　'+bagSummary(s);
                if (id) conversationTopics(id,s,map.parentTownId).forEach(topic => add(topic.label,true,() => {
                    showInteraction(topic.presentation); project(latestUpdate.snapshot);
                }));
                chapterActions(s,map,id,object ?? null).forEach(o => add(o.label+' · '+o.detail,o.enabled,() => send(o.command)));
                if (!id && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)) add('战车命名',true,() => {
                    const name = window.prompt('战车名称',vehicleName(tank().vehicle!));
                    if (name !== null) send({type:'Equipment',action:'name',name});
                });
            }
            const pages = Math.max(1, Math.ceil(choices.length/perPage));
            fieldPage = Math.min(fieldPage,pages-1);
            visibleChoices = choices.slice(fieldPage*perPage,(fieldPage+1)*perPage);
            if (!visibleChoices[fieldCursor] || visibleChoices[fieldCursor].disabled)
                fieldCursor = visibleChoices.findIndex(button => !button.disabled);
            visibleChoices.forEach((button,index) => {
                button.dataset.slot = String(index+1); button.dataset.selected = String(index === fieldCursor); box.append(button);
            });
            $('field-navigation').hidden = pages < 2;
            $('field-page').textContent = (fieldPage+1)+' / '+pages;
            $('field-prev').toggleAttribute('disabled',fieldPage === 0);
            $('field-next').toggleAttribute('disabled',fieldPage === pages-1);
        }
        function interactWith(id: string): void {
            setField(null);
            send({type:'Interact',objectId:id});
            const s = latestUpdate.snapshot, map = content.maps[s.map.mapId];
            if (s.battle || s.pending || !latestUpdate.nearby.some(o => o.id === id)) return;
            const object = latestUpdate.fieldObjects.find(o => o.id === id);
            if (conversationTopics(id,s,map.parentTownId).length || chapterActions(s,map,id,object ?? null).length) {
                if (dialogueClosed && interaction) interaction.returnField = { id, page: 0, cursor: 0 };
                else {
                    closeInteraction(false);
                    setField(id); project(s);
                }
            }
        }
        function interact(): void {
            if (loadingSave) return;
            const objects = latestUpdate.nearby;
            if (!objects.length) { message('附近没有可交互对象。'); return; }
            if (objects.length === 1) interactWith(objects[0].id);
            else { setField('nearby'); project(latestUpdate.snapshot); }
        }
        function openField(id: string | null): void {
            if (loadingSave || lift || dialogueClosed || latestUpdate.scene.busy || latestUpdate.snapshot.battle) return;
            closeInteraction(false);
            manualInput(); setField(fieldId === id ? null : id); project(latestUpdate.snapshot);
        }
        function pageBy(delta: number): void {
            if ($('field-navigation').hidden || (delta < 0 ? $('field-prev') : $('field-next')).hasAttribute('disabled')) return;
            fieldPage += delta; fieldCursor = 0; drawFieldMenu(latestUpdate.snapshot);
        }
        function toggleCollisionDebug(): void {
            if (loadingSave || !app || lift || dialogueClosed || latestUpdate.scene.busy || latestUpdate.snapshot.battle || fieldId !== null) return;
            collisionDebug = !collisionDebug;
            $('collision-debug').setAttribute('aria-pressed',String(collisionDebug));
            project(latestUpdate.snapshot);
        }
        $('equipment').onclick = () => openField('');
        $('survey').onclick = () => openField('survey');
        $('journal').onclick = () => openField('journal');
        $('field-close').onclick = () => openField(null);
        $('field-prev').onclick = () => pageBy(-1);
        $('field-next').onclick = () => pageBy(1);
        $('collision-debug').onclick = toggleCollisionDebug;
        interactionNext.onclick = advanceInteraction;
        interactionClose.onclick = () => closeInteraction();
        messagePanel.onclick = event => {
            if (event?.target === interactionNext || event?.target === interactionClose) return;
            if (dialogueClosed) advanceInteraction();
        };
        $('home').onclick = () => { manualInput(); setField(null); project(latestUpdate.snapshot); void home().catch(e => message(String(e))); };
        $('explore').onclick = () => { manualInput(); setField(null); project(latestUpdate.snapshot); void explore().catch(e => message(String(e))); };
        $('interact').onclick = () => { if (interaction) advanceInteraction(); else { manualInput(); interact(); } };
        $('mode').onclick = () => { manualInput(); send({ type: 'ChangeTravelMode', mode: actor().driver!.mode === 'drive' ? 'walk' : 'drive' }); };
        for (const id of menuButtons) $(id).onclick = () => choose(id);
        battleCanvas.onclick = event => {
            if (menu.page !== 'targets' || playback.busy) return;
            const bounds = battleCanvas.getBoundingClientRect(), x = (event.clientX - bounds.left) * 960 / bounds.width,
                y = (event.clientY - bounds.top) * 400 / bounds.height;
            const units = latestUpdate.snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
            units.forEach((e, i) => { const slot = battleEnemySlot(units.length, i);
                if (Math.abs(x - slot.x) <= 90 && y >= slot.y - 132 && y <= slot.y) choose(`enemy:${e.components.battleUnit!.unitId}`);
            });
        };
        $('finish').onclick = finishBattle;
        $('battle-speed').onclick = () => { playback.speed = playback.speed === 4 ? 1 : playback.speed * 2; $('battle-speed').textContent = `速度 ${playback.speed}×`; };
        $('battle-skip').onclick = () => { playback.skip(); project(latestUpdate.snapshot); };
        $('battle-sound').onclick = () => { playback.sound = !playback.sound; $('battle-sound').textContent = playback.sound ? '音效 开' : '音效 关'; };
        $('battle-motion').onclick = () => { playback.reducedMotion = !playback.reducedMotion; $('battle-motion').textContent = playback.reducedMotion ? '闪烁 关' : '闪烁 开'; };
        $('auto').onclick = () => { autoBattle = !autoBattle; $('auto').textContent = autoBattle ? '停止自动指令' : '自动选择指令'; };
        $('save').onclick = () => { try { localStorage.setItem(BACKUP_SLOT, localStorage.getItem(SAVE_SLOT) || ''); localStorage.setItem(SAVE_SLOT, JSON.stringify(app.save())); message('探索进度已保存。'); } catch (e) { message(String(e)); } };
        $('load').onclick = () => { void loadSave(); };
        function shiftChoice(current: number, delta: number, enabled: boolean[]): number {
            for (let step = 1; step <= enabled.length; step++) {
                const index = (Math.max(current,0) + delta*step + enabled.length) % enabled.length;
                if (enabled[index]) return index;
            }
            return current;
        }
        function handleKey(key: string): void {
            if (loadingSave) return;
            if (lift) return;
            const direction = directions[key], confirm = key === 'e' || key === 'Enter', back = key === 'Escape' || key === 'x';
            const number = /^[1-9]$/.test(key) ? Number(key)-1 : -1;
            const battle = latestUpdate.snapshot.battle;
            if (battle) {
                if (playback.busy) { if (key === ' ') $('battle-skip').click(); return; }
                if (battle.phase === 'result') { if (confirm) finishBattle(); return; }
                const entries = menu.view(latestUpdate.snapshot,true).entries;
                if (direction) {
                    battleCursor = shiftChoice(battleCursor,direction === 'south' || direction === 'east' ? 1 : -1,entries.map(e => e.enabled));
                    project(latestUpdate.snapshot);
                } else if (back) choose('back');
                else if (confirm || number >= 0) { const entry = entries[confirm ? battleCursor : number]; if (entry?.enabled) choose(entry.id); }
                return;
            }
            if (latestUpdate.scene.busy) return;
            if (interaction && (confirm || back)) {
                if (confirm) advanceInteraction(); else closeInteraction();
                return;
            }
            if (dialogueClosed) return;
            if (key === 'i' || key === 'm' || key === 'j') { openField(({i:'',m:'survey',j:'journal'})[key]); return; }
            if (fieldId !== null) {
                if (back) { openField(null); return; }
                if (fieldId === 'survey' || fieldId === 'journal') return;
                if (direction === 'west' || direction === 'east') pageBy(direction === 'east' ? 1 : -1);
                else if (direction) {
                    fieldCursor = shiftChoice(fieldCursor,direction === 'south' ? 1 : -1,visibleChoices.map(b => !b.disabled));
                    visibleChoices.forEach((button,i) => { button.dataset.selected = String(i === fieldCursor); });
                } else if (confirm || number >= 0) visibleChoices[confirm ? fieldCursor : number]?.click();
                return;
            }
            if (direction) send({type:'Face',direction});
            else if (confirm) interact();
            else if (key === 'v') $('mode').click();
        }
        const padKeys = { north:'ArrowUp', east:'ArrowRight', south:'ArrowDown', west:'ArrowLeft' };
        document.querySelectorAll<HTMLButtonElement>('[data-direction]').forEach(button => {
            const key = padKeys[button.dataset.direction as Facing];
            button.onpointerdown = e => {
                if (e.button !== 0 || lift || dialogueClosed) return;
                manualInput(); button.setPointerCapture(e.pointerId);
                if (fieldId === null && !latestUpdate.snapshot.battle && !latestUpdate.scene.busy) holdDirection('touch'+e.pointerId,directions[key]);
                handleKey(key);
            };
            button.onpointermove = e => {
                const id = 'touch'+e.pointerId, active = held.find(input => input.id === id);
                if (!active || !button.hasPointerCapture(e.pointerId)) return;
                const element = document.elementFromPoint(e.clientX,e.clientY);
                if (!element?.closest('.pad')) { releaseDirection(id); return; }
                const next = element.closest<HTMLButtonElement>('[data-direction]')?.dataset.direction as Facing | undefined;
                if (next && next !== active.direction) {
                    holdDirection(id,next); handleKey(padKeys[next]);
                }
            };
            button.onpointerup = button.onlostpointercapture = button.onpointercancel = e => releaseDirection('touch'+e.pointerId);
            button.onclick = e => {
                if ((e?.detail || 0) > 0 || lift || dialogueClosed) return;
                manualInput(); handleKey(key);
            };
        });
        let tabNavigation = false;
        document.addEventListener('keydown', event => {
            const target = event.target as HTMLElement | null;
            if (event.ctrlKey || event.altKey || event.metaKey || ['SELECT','INPUT','TEXTAREA'].includes(target?.tagName || '')) return;
            const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
            if (key === 'F3') {
                event.preventDefault();
                if (!event.repeat) toggleCollisionDebug();
                return;
            }
            if (key === 'Tab') { tabNavigation = true; return; }
            if ((key === 'Enter' || key === ' ') && (tabNavigation || fieldId === 'survey') && ['BUTTON','SUMMARY'].includes(target?.tagName || '') &&
                (!dialogueClosed || target === interactionNext || target === interactionClose)) return;
            tabNavigation = false;
            if (!directions[key] && !['e','v','i','j','m','x','Escape','Enter',' '].includes(key) && !/^[1-9]$/.test(key)) return;
            event.preventDefault(); if (event.repeat) return;
            if (lift) return;
            if (!dialogueClosed) manualInput();
            if (directions[key] && !dialogueClosed && fieldId === null && !latestUpdate.snapshot.battle && !latestUpdate.scene.busy)
                holdDirection(key,directions[key]);
            handleKey(key);
        });
        document.addEventListener('keyup', e => releaseDirection(e.key.length === 1 ? e.key.toLowerCase() : e.key));
        window.addEventListener('blur', () => { held = []; heldSeconds = 0; if (continuous) movedAt = -10000; });
        document.addEventListener('visibilitychange', () => { held = []; heldSeconds = 0; if (continuous) movedAt = -10000; });
        let lastAuto = 0;
        function tick(time: number): void {
            const delta = Math.min((time - previous) / 1000, 0.1); previous = time;
            let liftFrame = sampleLift(lift, latestUpdate.snapshot.map.mapId, time);
            if (liftFrame) document.body.dataset.lift = liftFrame.phase;
            else if (lift) {
                const text = liftNotice;
                clearLift();
                movedAt = -10000;
                message(text);
                project(latestUpdate.snapshot);
            }
            if (loadingSave || lift || dialogueClosed || latestUpdate.scene.busy || latestUpdate.snapshot.battle || fieldId !== null) {
                held = []; heldSeconds = 0;
                setChunkWaiting(false);
            }
            if (held.length) {
                const s = latestUpdate.snapshot, hero = actor(s), mode = hero.driver!.mode;
                const distance = heldTravelDistance(heldSeconds,delta,mode === 'drive');
                heldSeconds += delta;
                const direction = heldTravelDirection(content.maps[s.map.mapId],hero.position!,mode,s.flags,held.map(input => input.direction));
                if (direction && distance > 0) send({type:'Step',direction,distance});
                if (lift && !liftFrame) liftFrame = sampleLift(lift, latestUpdate.snapshot.map.mapId, time);
            }
            if (latestUpdate.snapshot.battle) {
                drawBattle(time);
                if (autoBattle && !playback.busy && time - lastAuto > 700 && latestUpdate.snapshot.battle!.phase === 'command') {
                    lastAuto = time;
                    if (actor().actor!.hp < 35 && inventory().items.some(i => i.templateId === 'item.heal')) battleAction({ type: 'Item', itemId: 'heal' });
                    else if (actor().driver!.mode === 'drive' && tank().vehicle!.ammo <= 0) battleAction({ type: 'ChangeTravelMode', mode: 'walk' });
                    else battleAction({ type: 'Attack', targetId: selectedTarget || latestUpdate.snapshot.ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0)!.components.battleUnit!.unitId, weapon: actor().driver!.mode === 'drive' && tank().vehicle!.ammo > 0 ? 'main' : 'personal' });
                }
                if (playback.victoryReady) finishBattle();
            } else {
                autoBattle = false; $('auto').textContent = '自动选择指令';
                if (fieldId === null) drawMap(time, liftFrame);
            }
            requestAnimationFrame(tick);
        }
        const initial = createApplication();
        attach(initial);
        void initial.start().then(async ready => {
            if (!ready || app !== initial || !requestedBattleDemo) return;
            requestedBattleDemo = false;
            await approachFirstBattle();
        }).catch(error => message(String(error)));
        discardObsoleteChapterSaves(localStorage, SAVE_SLOT);
        $('startup').hidden = true; requestAnimationFrame(tick);
    } catch (error) { $('startup').textContent = `初始化失败：${String(error)}`; }
}
