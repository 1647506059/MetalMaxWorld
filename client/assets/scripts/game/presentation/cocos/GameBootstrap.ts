import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { actorAttributes, experienceToNextLevel } from '../../simulation/ActorProgression';
import { expeditionToolOptions, fleetOptions, routeBeacon } from '../../simulation/systems/ExpeditionSystem';
import { fieldRepairKit, fieldRepairOptions, inventoryHolders, partyControls, partySummary } from '../../simulation/systems/PartySystem';
import { inventoryBin, inventoryBinCapacity, inventoryHasSpace, inventoryOwner, isQuestItem, isVehicleCargo } from '../../simulation/InventoryOwnership';
import { _decorator, Camera, Color, Component, director, EventKeyboard, EventTouch, game, Game, Graphics, input, Input, KeyCode, Label, Layers, Node, sys, UITransform } from 'cc';
import { PREVIEW } from 'cc/env';
import UILoad from '../../../load';
import { GameApplication } from '../../application/GameApplication';
import type { GameUpdate } from '../../application/GameApplication';
import { heldTravelDirection } from '../../application/Navigation';
import { chapterSaveSlots, playerName } from '../../application/FirstChapterSave';
import type { ChapterSaveSlot as SaveSlot } from '../../application/FirstChapterSave';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import { CocosV1ScenePort } from '../../infrastructure/cocos/CocosV1ScenePort';
import { loadV1Resources } from '../../infrastructure/cocos/V1Resources';
import type { V1Resources } from '../../infrastructure/cocos/V1Resources';
import { BattlePresenter } from './BattlePresenter';
import { encounterStatus } from '../shared/EncounterStatus';
import { heldTravelDistance } from '../shared/MapScale';
import { LIFT_TRAVEL_MS } from '../shared/MapLift';
import type { Facing } from '../../content/definitions/MapDefinition';
import type { InteractionLine, InteractionPresentation, PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import { copy } from '../../simulation/ecs/World';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { HERO, INVENTORY, TANK } from '../../simulation/contracts/Contracts';
import { chapterObjective, southRoadObjective } from '../../simulation/systems/ChapterSystem';
import { adventureRecord, maxGoldGoal, retirementEnding } from '../../simulation/systems/TownLifeSystem';
import { chapterActions, equipmentSummary } from '../../simulation/ChapterServices';
import { chapterLine } from '../../simulation/ChapterDialogue';
import { chapterItems, chapterSpecialShells, chapterSupply, specialShellCapacity, specialShellCount } from '../../content/definitions/ChapterItems';
import { chassisEquipment, chassisWeight, partConditionText, vehicleAmmoCapacity, vehicleLoad, vehicleName,
    vehiclePartLabels, vehiclePartSlots } from '../../simulation/systems/VehicleSystem';
import type { Vehicle } from '../../simulation/systems/VehicleSystem';
import { facedInteraction, journeyRecord } from '../shared/FieldGuide';
import { counterBack, counterMenu } from '../shared/CounterMenu';
import type { CounterPage } from '../shared/CounterMenu';
import { FieldPanel } from './FieldPanel';
import { fieldCollisionColors, fieldCollisionKinds, fieldCollisionLabels } from '../shared/FieldCollisionDebug';
import type { FieldMenuSelection, FieldOption } from './FieldPanel';
import { fieldText, fieldTheme, paintFieldFrame, worldFieldTheme } from '../shared/FieldArt';
import type { FieldTheme } from '../shared/FieldArtTypes';
import { syncCreatorViewport } from './CreatorViewport';
import type { CreatorViewport } from './CreatorViewport';
import { FieldRoute } from './FieldRoute';
import type { FieldRouteKind } from './FieldRoute';

const { ccclass } = _decorator;
const [[SAVE_SLOT],[SECOND_SAVE_SLOT]] = chapterSaveSlots;
const SETTINGS_KEY = 'mmw.cocos.preferences';
const MESSAGE_SPEEDS = [{rate:0,name:'即时'}, {rate:18,name:'舒缓'}, {rate:36,name:'快速'}] as const;
interface PlayerSettings { messageSpeed: 0 | 18 | 36; sound: boolean; music: boolean; animations: boolean; }

function readSettings(): PlayerSettings {
    const defaults: PlayerSettings = {messageSpeed:0,sound:true,music:true,animations:true};
    try {
        const stored = JSON.parse(sys.localStorage.getItem(SETTINGS_KEY) || 'null') as (Partial<PlayerSettings> & {encounterMusic?: boolean}) | null;
        if (!stored) return defaults;
        return {messageSpeed: stored.messageSpeed === 18 || stored.messageSpeed === 36 ? stored.messageSpeed : 0,
            sound: typeof stored.sound === 'boolean' ? stored.sound : defaults.sound,
            music: typeof stored.music === 'boolean' ? stored.music : typeof stored.encounterMusic === 'boolean' ? stored.encounterMusic : defaults.music,
            animations: typeof stored.animations === 'boolean' ? stored.animations : defaults.animations};
    } catch { return defaults; }
}
const POWER_STORIES = new Set(['chapter.r01.power','chapter.r01.tank_terminal','chapter.r01.factory_switch']);
const vehicleMeasures = ['状态','重量','攻击','防御'] as const;
const vehicleDataLabels = { sp:'SP', total:'总重', spare:'余重', limit:'最大载重', ...vehiclePartLabels } as const;
type VehicleDataKey = keyof typeof vehicleDataLabels;
const tonnes = (kg: number) => (kg / 1000).toFixed(2)+' t';
function vehicleReading(vehicle: Vehicle, key: VehicleDataKey, measure = 0): string {
    const load = vehicleLoad(vehicle);
    if (key === 'sp') return `${vehicle.sp} / ${load.armorLimit}`;
    if (key === 'total') return tonnes(load.kg);
    if (key === 'spare') return tonnes(load.capacity - load.kg);
    if (key === 'limit') return tonnes(load.capacity);
    const id = vehicle[key];
    if (!id) return '未装备';
    const part = chapterItems[id];
    if (measure === 0) return `${part?.name || id}　${partConditionText(vehicle,key)}`;
    if (measure === 1) {
        const kg = key === 'chassis' ? chassisWeight(vehicle) : part?.kg;
        return kg === undefined ? '—' : tonnes(kg);
    }
    const rating = measure === 2 ? part?.attack : key === 'chassis'
        ? chassisEquipment(vehicle).defense! + (vehicle.armorUpgrade ?? 0) * (chassisEquipment(vehicle).upgradeDefense ?? 0) : part?.defense;
    return rating === undefined ? '—' : String(rating);
}
const previewTown = () => PREVIEW && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('town');
interface CounterVisit {
    page?: CounterPage;
    notice?: string;
    history?: readonly FieldMenuSelection[];
    selection?: FieldMenuSelection;
    greeting?: ReadonlyData<Extract<InteractionLine, {kind:'speech'}>>;
}
/** Only main owns application/UI initialization. Region scenes never contain UILoad. */
@ccclass('R01GameBootstrap')
export class GameBootstrap extends Component {
    private statusText = '';
    private notice!: Label;
    private exploration: Node | null = null;
    private controlsExpanded = false;
    private statusOpen = false;
    private titleOpen = true;
    private titleBackdrop!: Graphics;
    private titleHeading!: Label;
    private activeSlot?: SaveSlot;
    private travelAction: Label | null = null;
    private interactAction!: Label;
    private travelPlate: Node | null = null;
    private collisionButton!: Label;
    private collisionLegend!: Node;
    private collisionFootprint!: Label;
    private menus: Record<string, Label> = {};
    private message = '';
    private collision = '';
    private panel!: FieldPanel;
    private fieldTitle!: Label;
    private hud!: Node;
    private plates: Array<{graphics:Graphics; width:number; height:number}> = [];
    private viewport?: CreatorViewport;
    private headerPlate!: Node;
    private fieldActions: Array<{ label: Label; plate: Node }> = [];
    private directionButtons: Array<{ label: Label; plate: Node }> = [];
    private themeStamp = '';
    private assets: V1Resources | null = null;
    private battleView: BattlePresenter | null = null;
    private held = new Set<KeyCode>();
    private directionHolds: Array<{source:string|KeyCode;facing:Facing}> = [];
    private padTouches = new Set<string>();
    private heldSeconds = 0;
    private off: (() => void) | null = null;
    private frame?: GameUpdate;
    private ownsApplication = false;
    private loading = false;
    private waitingForChunk = false;
    private liftUntil = 0;
    private liftDirection: 'up' | 'down' = 'up';
    private settings = readSettings();
    private readonly fieldRoute = new FieldRoute(() => this.refresh());
    onLoad(): void {
        if (AppContext.application) { this.node.destroy(); return; }
        const camera = this.node.getComponentInChildren(Camera)!;
        camera.priority = 100; camera.visibility = Layers.Enum.UI_2D; camera.clearFlags = 6;
        director.addPersistRootNode(this.node);
        if (!this.node.getComponent(UILoad)) this.node.addComponent(UILoad);
        this.hud = new Node('FieldHudPlates'); this.hud.layer = Layers.Enum.UI_2D; this.node.addChild(this.hud);
        this.headerPlate = this.plate(0,334,1168,44);
        this.fieldTitle = this.label('GameTitle', -266, 334, 602, 30, 21);
        this.fieldTitle.horizontalAlign = 0;
        this.fieldTitle.string = '重装机兵世界　 /　 第一章　归途';
        this.notice = this.label('FieldLoadingNotice',0,0,400,36,18);
        this.notice.overflow = Label.Overflow.SHRINK; this.notice.node.active = false;
        for (const [name, x, action] of [
            ['保存', 205, () => this.save()], ['读取', 300, () => { void this.load(false); }],
            ['备份', 395, () => { void this.load(true); }], ['重试', 505, () => { void this.retry(); }],
            ['状态', 560, () => this.toggleStatus()], ['操作', 615, () => this.toggleControls()],
        ] as Array<[string, number, () => void]>) {
            const label = this.label(`Menu${name}`, x, 334, 90, 36, 17); label.string = name;
            label.node.on(Node.EventType.TOUCH_END, action, this); this.menus[name] = label;
        }
        this.exploration = new Node('ExplorationControls'); this.exploration.layer = Layers.Enum.UI_2D; this.node.addChild(this.exploration);
        const pad: Array<{facing:Facing;area:UITransform}> = [];
        const direction = (text: string, x: number, y: number, facing: Facing): void => {
            const plate = this.plate(x,y,42,40,this.exploration!);
            const label = this.label(`Move${facing}`, x, y, 42, 40, 23, this.exploration!); label.string = text;
            this.directionButtons.push({label,plate});
            pad.push({facing,area:label.node.getComponent(UITransform)!});
            const source = (event?:EventTouch) => 'pad.'+(event?.getID() ?? facing);
            label.node.on(Node.EventType.TOUCH_START, (event?:EventTouch) => {
                if (!this.canExplore()) return;
                const id = source(event); this.padTouches.add(id); this.holdDirection(id,facing);
            }, this);
            label.node.on(Node.EventType.TOUCH_MOVE, (event:EventTouch) => {
                const id = source(event);
                if (!this.padTouches.has(id) || !this.canExplore()) return;
                const button = pad.find(b => b.area.hitTest(event.getLocation(),event.windowId));
                if (button) this.holdDirection(id,button.facing);
                else this.releaseDirection(id);
            }, this);
            const release = (event?:EventTouch): void => {
                const id = source(event); this.padTouches.delete(id); this.releaseDirection(id);
            };
            label.node.on(Node.EventType.TOUCH_END, release, this); label.node.on(Node.EventType.TOUCH_CANCEL, release, this);
        };
        direction('↑', 572, -201, 'north'); direction('←', 529, -245, 'west');
        direction('↓', 572, -245, 'south'); direction('→', 615, -245, 'east');
        for (const [text, x, y, action] of [['菜单 Q', -574, 269, () => this.explorationMenu()], ['交互 E', -574, 220, () => this.interact()], ['乘降 V', -574, 171, () => this.toggleMode()],
            ['整备 I', 574, 220, () => this.fieldMenu()], ['地图 M', 574, 171, () => this.openMap()]] as Array<[string, number, number, () => void]>) {
            const plate = this.plate(x,y,102,42,this.exploration);
            const label = this.label(text, x, y, 102, 42, 17, this.exploration); label.string = text;
            this.fieldActions.push({label,plate});
            if (text === '乘降 V') { this.travelAction = label; this.travelPlate = plate; }
            if (text === '交互 E') this.interactAction = label;
            label.node.on(Node.EventType.TOUCH_END, action, this);
        }
        const journalPlate = this.plate(-574,122,102,42,this.exploration);
        const journal = this.label('Journal',-574,122,102,42,17,this.exploration); journal.string = '手记 J';
        this.fieldActions.push({label:journal,plate:journalPlate});
        journal.node.on(Node.EventType.TOUCH_END, () => this.journal(), this);
        const collisionPlate = this.plate(574,122,102,42,this.exploration);
        this.collisionButton = this.label('CollisionDebug',574,122,102,42,16,this.exploration);
        this.fieldActions.push({label:this.collisionButton,plate:collisionPlate});
        this.collisionButton.string = '通行 F3';
        this.collisionButton.node.on(Node.EventType.TOUCH_END, this.toggleCollisionDebug, this);
        this.collisionLegend = new Node('CollisionLegend');
        this.collisionLegend.layer = Layers.Enum.UI_2D;
        this.hud.addChild(this.collisionLegend);
        this.collisionLegend.setPosition(0,-269);
        this.plate(0,0,776,31,this.collisionLegend);
        fieldCollisionKinds.forEach((kind,i) => {
            const label = this.label('CollisionKey.'+kind,-320+i*106,0,100,25,16,this.collisionLegend);
            label.string = '■ '+fieldCollisionLabels[kind]; label.color = new Color().fromHEX(fieldCollisionColors[kind]);
        });
        this.collisionFootprint = this.label('CollisionFootprint',203,0,350,25,15,this.collisionLegend);
        this.collisionLegend.active = false;
        const overlay = new Node('FieldOverlayLayer');
        overlay.layer = Layers.Enum.UI_2D;
        this.node.addChild(overlay);
        const backdrop = new Node('TitleBackdrop'); backdrop.layer = overlay.layer; overlay.addChild(backdrop);
        backdrop.addComponent(UITransform);
        this.titleBackdrop = backdrop.addComponent(Graphics);
        this.titleHeading = this.label('TitleHeading',0,252,940,60,41,overlay);
        this.titleHeading.string = '重装机兵世界　·　归途';
        this.titleHeading.horizontalAlign = 1;
        this.titleHeading.overflow = Label.Overflow.SHRINK;
        this.panel = new FieldPanel(overlay, () => this.refresh());
        this.panel.setMessageSpeed(this.settings.messageSpeed);
        this.layoutHud(syncCreatorViewport());
        // Register before loading so failed initial resources can also be retried.
        input.on(Input.EventType.KEY_DOWN, this.keyDown, this); input.on(Input.EventType.KEY_UP, this.keyUp, this);
        game.on(Game.EVENT_HIDE, this.releaseInput, this);
        void this.initialize();
    }
    private async initialize(): Promise<void> {
        if (this.loading || AppContext.application) return;
        this.loading = true; this.message = '正在加载地图与角色资源…'; this.refresh();
        try {
            const assets = await loadV1Resources();
            if (!this.isValid) { assets.dispose(); return; }
            this.assets = assets;
            if (!previewTown()) { this.message = ''; this.showTitle(); return; }
            this.titleOpen = false;
            let app = this.createApplication();
            {
                const snapshot = copy(app.snapshot) as Snapshot;
                const garage = assets.content.maps.r01_town_room_vehicle;
                const counter = garage.objects.find(object => object.id === 'facility.r01.vehicle')!;
                const position = { x: counter.x, y: counter.y + 1, mapId: garage.id, facing: 'north' as const };
                const hero = snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === HERO)!.components;
                const vehicle = activeVehicle(snapshot);
                const inventory = snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === INVENTORY)!.components;
                snapshot.map.mapId = garage.id;
                Object.assign(snapshot.flags, { R01_HOME: true, R01_FIRST_TANK: true, R01_SURFACE: true,
                    R01_FACTORY_OPEN: true, R01_FATHER_NEWS: true });
                hero.position = position;
                hero.driver!.mode = 'drive';
                hero.actor!.hp = hero.actor!.maxHp;
                vehicle.position = position;
                inventory.inventory!.money = 600;
                app.dispose();
                app = this.createApplication(snapshot);
            }
            this.attach(app);
            if (await app.start()) this.message = '锈河镇柜台预览。按 E 交谈。';
        } catch (error) {
            this.message = `初始化失败：${String(error)}；点击“重试”重新加载。`;
            if (!AppContext.application) {
                this.assets?.dispose(); this.assets = null;
                this.panel.show('加载失败',this.message,[{label:'重试',select:()=>{this.panel.close();void this.retry();}}]);
            }
        } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    private createApplication(restored?: unknown): GameApplication {
        const assets = this.assets!;
        let app: GameApplication;
        app = new GameApplication(assets.content.maps, new CocosV1ScenePort(() => app, assets, syncCreatorViewport), 0x524f31, restored, undefined, assets.worldChunks);
        return app;
    }
    private attach(app: GameApplication): void {
        this.fieldRoute.cancel();
        this.off?.();
        this.panel.close(); this.panel.dismissInteraction(false);
        this.statusOpen = false;
        this.liftUntil = 0;
        AppContext.application = app; this.ownsApplication = true;
        if (!this.battleView) this.battleView = this.node.addComponent(BattlePresenter);
        this.battleView.bind(app, this.assets!);
        this.applyAudioSettings();
        this.off = app.subscribeUpdates(update => {
            this.frame = update;
            const { snapshot, events, scene } = update;
            const previousCollision = this.collision;
            const transitioning = !!snapshot.battle || !!snapshot.pending || scene.busy;
            if (snapshot.battle) this.fieldRoute.cancel();
            if (transitioning) this.clearKeys();
            if (transitioning || (this.panel.interactionMap && this.panel.interactionMap !== snapshot.map.mapId)) {
                this.panel.dismissInteraction(false);
            }
            let presentation: ReadonlyData<InteractionPresentation> | undefined;
            const firstTank = events.some(event=>event.type === 'Story' && event.data.id === 'chapter.r01.tank_terminal');
            events.forEach(event => {
                if (event.type === 'Blocked') { this.collision = String(event.data.text || ''); return; }
                if (event.type === 'Moved' || event.type === 'PositionAdvanced' || event.type === 'TravelModeChanged') {
                    this.collision = '';
                    if (!this.panel.dialogueActive) this.panel.dismissInteraction(false);
                }
                if (typeof event.data.text !== 'string') return;
                this.collision = '';
                if (event.presentation && event.type !== 'LiftTravel') { presentation = event.presentation; return; }
                this.message = event.data.text;
                if (event.type === 'LiftTravel') {
                    this.liftUntil = Date.now() + LIFT_TRAVEL_MS;
                    this.liftDirection = event.data.direction === 'down' ? 'down' : 'up';
                    this.clearKeys();
                    this.panel.close(); this.panel.dismissInteraction(false);
                    return;
                }
                if (event.type === 'Story' && !snapshot.battle && !snapshot.pending) {
                    this.clearKeys();
                    if (typeof event.data.id === 'string' && POWER_STORIES.has(event.data.id)) return;
                    const object = update.fieldObjects.find(o => o.id === event.data.id);
                    this.panel.show(object?.label || '剧情',this.message);
                }
            });
            if (snapshot.battle || snapshot.pending) { this.panel.close(); this.controlsExpanded = false; }
            if (!transitioning && !this.liftUntil && presentation?.mapId === snapshot.map.mapId && presentation.lines.length) {
                if (presentation.lines.some(line => line.kind === 'speech')) this.clearKeys();
                this.panel.showInteraction(presentation);
            }
            if (firstTank && !transitioning) {
                const name = () => this.nameAcquiredVehicle(TANK,()=>this.panel.close());
                if (this.panel.interactionActive) this.panel.afterInteraction(name,name); else name();
            }
            const step = events.length === 1 && events[0].type === 'PositionAdvanced' ? events[0] : undefined;
            if (!step || step.data.entered || step.data.tileCompleted || step.data.turned || previousCollision) this.refresh();
        });
    }
    private refresh(): void {
        if (!this.notice?.isValid) return;
        const frame = this.frame, s = frame?.snapshot;
        // Exploration labels can contain multiline event logs; stop rendering
        // them during battle rather than relying on an overlay to clip overflow.
        this.node.children.forEach(node => { const label = node.getComponent(Label); if (label) label.enabled = !s?.battle && !this.titleOpen; });
        this.hud.active = !s?.battle && !this.titleOpen;
        this.titleBackdrop.node.active = this.titleOpen;
        this.titleHeading.node.active = this.titleOpen && !this.panel.active;
        this.titleHeading.string = this.titleOpen && !this.panel.active && this.message ? this.message : '重装机兵世界　·　归途';
        const stable = !this.titleOpen && this.fieldReady();
        const menuEnabled: Record<string, boolean> = { 保存: stable, 读取: stable, 备份: stable, 状态: stable, 操作: stable,
            重试: !this.loading && !frame?.scene.busy && (!frame || !!frame.scene.lastError || frame.scene.blocked) };
        Object.keys(this.menus).forEach(name => { this.menus[name].color = menuEnabled[name] ? new Color(255, 236, 181) : new Color(115, 125, 130); });
        this.updateControlVisibility();
        const sceneNotice = !frame || !s || !this.assets ? this.message
            : frame.scene.lastError ? '场景加载失败，点击重试。' : this.loading || frame.scene.busy ? '加载场景中…' : '';
        this.notice.string = sceneNotice;
        this.notice.node.active = !s?.battle && (!this.titleOpen || !this.panel.active) && !!sceneNotice;
        this.notice.enabled = this.notice.node.active;
        if (!frame || !s || !this.assets) { this.paintHud(worldFieldTheme); this.statusText = this.message; return; }
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const vehicle = activeVehicle(s).vehicle!;
        const inventory = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        const hasTank = !s.flags.R01_WAKE || !!s.flags.R01_FIRST_TANK;
        const driving = hero.driver!.mode === 'drive';
        this.travelAction!.node.active = hasTank;
        this.travelPlate!.active = hasTank;
        this.travelAction!.string = driving ? '下车 V' : '上车 V';
        const car = hasTank ? `　${vehicleName(vehicle)} SP ${vehicle.sp}/${vehicle.maxSp}　主炮 ${vehicle.ammo}/${vehicleAmmoCapacity(vehicle)}发` : '';
        const map = this.assets.content.maps[s.map.mapId];
        const footprint = map.vehicleFootprint || 1;
        this.collisionFootprint.string = footprint === 1 ? '战车按当前格判定' : `战车按左上格及 ${footprint}×${footprint} 占位判定`;
        const theme = fieldTheme(map,hero.position!);
        this.paintHud(theme);
        const title = theme.title || map.title;
        this.fieldTitle.string = theme.area === title ? title : `${theme.area}　 /　 ${title}`;
        this.interactAction.string = this.panel.dialogueActive ? '继续 E' : this.panel.interactionActive ? '收起 E' : '交互 E';
        const hint = !this.liftUntil && this.interactionTarget() ? '　E 交互' : '';
        const location = this.liftUntil ? '乘梯' : `${s.heroName ? s.heroName+'　' : ''}${driving ? '驾驶' : '步行'} (${hero.position!.x},${hero.position!.y})`;
        const liftStatus = this.liftDirection === 'down' ? '升降台下行…' : '升降台上行…';
        this.statusText = `${location}　Lv.${hero.actor!.level}　HP ${hero.actor!.hp}/${hero.actor!.maxHp}${car}　${inventory.money}G\n${this.liftUntil ? liftStatus : this.loading || frame.scene.busy ? '加载场景中…' : frame.scene.lastError ? `场景加载失败：${frame.scene.lastError}；点击“重试”。` : this.waitingForChunk ? '区块加载中…' : this.fieldRoute.status || this.collision || this.message}\n${encounterStatus(map, hero.position!, s.flags, s.map.encounterDistance, s.map.safeDistance)}${hint}`;
    }
    private plate(x: number, y: number, width: number, height: number, parent = this.hud): Node {
        const node = new Node('FieldHudPlate'); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x,y);
        node.addComponent(UITransform).setContentSize(width,height);
        this.plates.push({graphics:node.addComponent(Graphics),width,height}); return node;
    }
    private layoutHud(viewport: CreatorViewport): void {
        if (this.viewport === viewport) return;
        this.viewport = viewport;
        this.panel.setViewport(viewport);
        const set = (node: Node, x: number, y: number, width: number, height: number): void => {
            node.setPosition(x,y);
            node.getComponent(UITransform)!.setContentSize(width,height);
            const plate = this.plates.find(entry => entry.graphics.node === node);
            if (plate) { plate.width = width; plate.height = height; }
        };
        const { width,height,map,compact,margin } = viewport;
        set(this.titleBackdrop.node,0,0,width,height);
        this.titleBackdrop.clear(); this.titleBackdrop.fillColor = new Color(19,29,32);
        this.titleBackdrop.rect(-width/2,-height/2,width,height); this.titleBackdrop.fill();
        set(this.titleHeading.node,0,height/2-70,width-40,56);
        const edge = width/2-margin, headerY = height/2-margin-20;
        set(this.headerPlate,0,headerY,edge*2,42);
        const slot = compact ? 48 : 66, toolsWidth = slot*Object.keys(this.menus).length;
        const titleWidth = edge*2-toolsWidth-26;
        set(this.fieldTitle.node,-edge+titleWidth/2+12,headerY,titleWidth,36);
        this.fieldTitle.overflow = Label.Overflow.SHRINK;
        Object.values(this.menus).forEach((label,i) => set(label.node,edge-toolsWidth+(i+.5)*slot-6,headerY,slot-4,36));

        set(this.notice.node,0,headerY-45,Math.min(560,map.width-24),37);

        const cols = compact ? 3 : 4, row = 38;
        const totalWidth = Math.min(map.width-16, compact ? 610 : 650);
        const bottom = map.y-map.height/2+8;
        const left = -totalWidth/2, top = bottom+Math.ceil(this.fieldActions.length/cols)*row;
        const dpadSpace = 150, col = (totalWidth-dpadSpace)/cols;
        this.fieldActions.forEach(({label,plate},i) => {
            const x = left+(i%cols+.5)*col, y = top-(Math.floor(i/cols)+.5)*row;
            set(plate,x,y,col-6,row-5); set(label.node,x,y,col-10,row-5);
            label.overflow = Label.Overflow.SHRINK;
        });
        const directionCenter = totalWidth/2-dpadSpace/2;
        const directionY = bottom+20;
        const positions = [[0,43],[-46,0],[0,0],[46,0]];
        this.directionButtons.forEach(({label,plate},i) => {
            const [x,y] = positions[i];
            set(plate,directionCenter+x,directionY+y,42,40); set(label.node,directionCenter+x,directionY+y,42,40);
        });
        const legendScale = Math.min(1,(map.width-12)/776);
        this.collisionLegend.setScale?.(legendScale,legendScale,1);
        this.collisionLegend.setPosition(map.x,map.y+map.height/2-19);
        this.themeStamp = '';
    }
    private paintHud(theme: FieldTheme): void {
        const stamp = theme.panel+theme.line+theme.accent;
        if (stamp === this.themeStamp) return;
        this.themeStamp = stamp;
        for (const {graphics,width,height} of this.plates) {
            graphics.clear();
            paintFieldFrame(theme,{x:-width/2,y:-height/2,width,height},(color,x,y,w,h) => {
                graphics.fillColor = new Color().fromHEX(color); graphics.rect(x,-y-h,w,h); graphics.fill();
            });
        }
        this.panel.setTheme(theme);
    }
    private label(name: string, x: number, y: number, width: number, height: number, fontSize: number, parent = this.node): Label {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        const label = node.addComponent(Label); label.fontSize = fontSize; label.lineHeight = fontSize + 6;
        label.color = new Color().fromHEX(fieldText); return label;
    }
    private fieldReady(): boolean {
        const frame = this.frame;
        return !this.titleOpen && !!frame && !this.liftUntil && !this.loading && !frame.scene.busy && !frame.scene.blocked && !frame.snapshot.battle;
    }
    private canExplore(): boolean { return this.fieldReady() && !this.panel.active && !this.panel.dialogueActive; }
    private direction(key: KeyCode): Facing | undefined {
        return ({ [KeyCode.ARROW_UP]: 'north', [KeyCode.KEY_W]: 'north', [KeyCode.ARROW_RIGHT]: 'east', [KeyCode.KEY_D]: 'east', [KeyCode.ARROW_DOWN]: 'south', [KeyCode.KEY_S]: 'south', [KeyCode.ARROW_LEFT]: 'west', [KeyCode.KEY_A]: 'west' } as Record<number, Facing>)[key];
    }
    private keyDown(event: EventKeyboard): void {
        const k = event.keyCode;
        if (this.held.has(k)) return;
        this.held.add(k);
        if (this.frame?.snapshot.battle) {
            const direction = this.direction(k);
            if (k >= KeyCode.DIGIT_1 && k <= KeyCode.DIGIT_6) this.battleView?.keyboard(k-KeyCode.DIGIT_1);
            else if (k === KeyCode.ENTER || k === KeyCode.KEY_E) this.battleView?.keyboard('confirm');
            else if (k === KeyCode.ESCAPE) this.battleView?.keyboard('back');
            else if (k === KeyCode.SPACE) this.battleView?.keyboard('skip');
            else if (direction) this.battleView?.keyboard(direction);
            return;
        }
        if (this.panel.interactionActive) {
            if (k === KeyCode.KEY_E || k === KeyCode.ENTER) { this.panel.advanceInteraction(); return; }
            if (k === KeyCode.ESCAPE || k === KeyCode.KEY_X) { this.panel.cancelInteraction(); return; }
            if (this.panel.dialogueActive) return;
        }
        if (this.panel.active) {
            if (k === KeyCode.ESCAPE || (k === KeyCode.KEY_X && this.panel.atCounter)) this.panel.back();
            else if (this.panel.enteringName) return;
            else if (!this.titleOpen && (k === KeyCode.KEY_X || k === KeyCode.KEY_Q || (k === KeyCode.KEY_M && this.panel.surveying)
                || (k === KeyCode.KEY_T && this.statusOpen))) { this.panel.close(); this.statusOpen = false; }
            else if (k === KeyCode.KEY_E || k === KeyCode.ENTER) this.panel.confirm();
            else if (k === KeyCode.PAGE_UP || k === KeyCode.PAGE_DOWN) this.panel.turn(k === KeyCode.PAGE_UP ? -1 : 1);
            else if (k === KeyCode.ARROW_DOWN || k === KeyCode.KEY_S) this.panel.moveFocus(1);
            else if (k === KeyCode.ARROW_UP || k === KeyCode.KEY_W) this.panel.moveFocus(-1);
            else if (k === KeyCode.ARROW_RIGHT || k === KeyCode.KEY_D) this.panel.horizontal(1);
            else if (k === KeyCode.ARROW_LEFT || k === KeyCode.KEY_A) this.panel.horizontal(-1);
            else if (k >= KeyCode.DIGIT_1 && k < KeyCode.DIGIT_1 + this.panel.numberedSlots) this.panel.choose(k-KeyCode.DIGIT_1);
            return;
        }
        if (k === KeyCode.KEY_R) { void this.retry(); return; }
        if (this.fieldRoute.status && (this.direction(k) || k === KeyCode.ESCAPE || k === KeyCode.KEY_E || k === KeyCode.KEY_V
            || k === KeyCode.KEY_I || k === KeyCode.KEY_M || k === KeyCode.KEY_J || k === KeyCode.KEY_T || k === KeyCode.KEY_Q || k === KeyCode.ENTER)) this.fieldRoute.cancel();
        if (!this.canExplore()) return;
        const direction = this.direction(k);
        if (direction) this.holdDirection(k,direction);
        if (event.keyCode === KeyCode.KEY_E) this.interact();
        if (event.keyCode === KeyCode.KEY_V) this.toggleMode();
        if (event.keyCode === KeyCode.KEY_I) this.fieldMenu();
        if (event.keyCode === KeyCode.KEY_M) this.openMap();
        if (event.keyCode === KeyCode.KEY_J) this.journal();
        if (k === KeyCode.KEY_T) this.toggleStatus();
        if (k === KeyCode.ESCAPE && this.controlsExpanded) this.toggleControls();
        if (k === KeyCode.KEY_Q || k === KeyCode.ENTER) this.explorationMenu();
        if (k === KeyCode.F3) this.toggleCollisionDebug();
    }
    private toggleCollisionDebug(): void {
        if (!this.canExplore()) return;
        AppContext.collisionDebug = !AppContext.collisionDebug;
        this.collisionButton.string = AppContext.collisionDebug ? '通行 开 F3' : '通行 F3';
        this.collisionButton.color = new Color().fromHEX(AppContext.collisionDebug ? fieldCollisionColors.both : fieldText);
        this.collisionLegend.active = AppContext.collisionDebug;
    }
    private holdDirection(source:string|KeyCode, facing:Facing): void {
        if (this.directionHolds.some(h => h.source === source && h.facing === facing)) return;
        const previous = this.directionHolds[this.directionHolds.length-1];
        this.directionHolds = this.directionHolds.filter(h => h.source !== source);
        this.directionHolds.push({source,facing});
        if (previous?.facing === facing) return;
        this.send({type:'Face',direction:facing});
    }
    private releaseDirection(source:string|KeyCode): void {
        this.directionHolds = this.directionHolds.filter(h => h.source !== source);
        if (!this.directionHolds.length) {
            this.heldSeconds = 0;
            if (this.waitingForChunk) {
                this.waitingForChunk = false;
                this.refresh();
            }
        }
    }
    private keyUp(event: EventKeyboard): void { this.held.delete(event.keyCode); this.releaseDirection(event.keyCode); }
    private clearKeys(): void { this.directionHolds = []; this.padTouches.clear(); this.heldSeconds = 0; this.waitingForChunk = false; this.collision = ''; }
    private releaseInput(): void { this.fieldRoute.cancel(); this.held.clear(); this.clearKeys(); }
    private send(command: PlayerCommand): void {
        if (!this.canExplore()) return;
        this.fieldRoute.cancel();
        const result = AppContext.application!.send(command);
        const waiting = result.retry === 'world-chunk-loading';
        const waitingChanged = waiting !== this.waitingForChunk;
        this.waitingForChunk = waiting;
        if (!result.ok && !waiting) { this.collision = ''; this.message = result.error || '命令失败'; this.refresh(); }
        else if (waitingChanged) this.refresh();
    }
    private toggleMode(): void {
        if (!this.canExplore()) return;
        this.clearKeys();
        const hero = this.frame!.snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        this.send({ type: 'ChangeTravelMode', mode: hero.driver!.mode === 'drive' ? 'walk' : 'drive' });
    }
    private interactionTarget(action?: 'talk' | 'inspect') {
        if (!this.frame || !this.assets) return undefined;
        const {snapshot,nearby,fieldObjects} = this.frame;
        const map = this.assets.content.maps[snapshot.map.mapId];
        const hero = snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === HERO)!.components;
        const footprint = hero.driver!.mode === 'drive' ? map.vehicleFootprint || 1 : 1;
        return facedInteraction(map,hero.position!,nearby.map(object => object.id),fieldObjects,action,footprint);
    }
    private interact(back?: () => void, action?: 'talk' | 'inspect'): void {
        if (this.panel.interactionActive) { this.panel.advanceInteraction(); return; }
        if (!this.fieldReady() || !this.assets || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.collision = '';
        const target = this.interactionTarget(action);
        if (!target) {
            this.message = action === 'talk' ? '前方没有可以交谈的人。' : action === 'inspect' ? '前方没有可以调查的东西。'
                : '请面向要交谈的人或调查的位置。';
            this.refresh();
            return;
        }
        this.clearKeys();
        this.message = '';
        this.panel.close();
        const result = AppContext.application!.send({type:'Interact',objectId:target.id});
        if (!result.ok) { this.message = result.error || '交互失败'; this.refresh(); return; }
        if (!this.fieldReady()) return;
        if (result.events.some(event => event.type === 'Story' && event.data.id === 'chapter.r01.tank_terminal')) return;
        if (this.panel.interactionActive) {
            const presentation = result.events.find(event => event.presentation)?.presentation;
            const line = presentation?.lines[0];
            const snapshot = this.frame!.snapshot, map = this.assets.content.maps[snapshot.map.mapId];
            if (presentation?.lines.length === 1 && line?.kind === 'speech' && counterMenu(snapshot,map,target,'root')) {
                this.panel.dismissInteraction(false);
                this.serviceMenu(target.id,back,{greeting:line});
                return;
            }
            this.panel.afterInteraction(() => this.serviceMenu(target.id,back),back);
            return;
        }
        this.serviceMenu(target.id,back);
    }
    private nameAcquiredVehicle(id: string, back: () => void): void {
        const app = AppContext.application;
        const vehicle = app?.snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === id)?.components.vehicle;
        if (!app || !vehicle) { back(); return; }
        this.panel.rename(vehicleName(vehicle),name=>{
            const result = app.send({type:'Equipment',action:'name',vehicleId:id,name});
            if (!result.ok) return result.error || '命名失败';
            back(); this.refresh();
        },back);
    }
    private openMap(back?: () => void): void {
        if (!this.fieldReady() || !this.assets || this.panel.dialogueActive || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        this.clearKeys(); const s = this.frame!.snapshot;
        this.panel.map(this.assets.content.maps[s.map.mapId],s,this.assets.content.views[s.map.mapId],back);
    }
    private journal(back?: () => void): void {
        if (!this.fieldReady() || this.panel.dialogueActive || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        const s = this.frame!.snapshot;
        this.clearKeys();
        const map = this.assets!.content.maps[s.map.mapId];
        const options: FieldOption[] = [];
        if (map.id === 'r01_world' || map.id === 'r01_town' || map.parentTownId === 'r01_town') {
            options.push({label:'沿路回家补给',select:()=>this.startFieldRoute('home')});
            if (s.flags.R01_HOME) options.push({label:'出镇探索遇怪',select:()=>this.startFieldRoute('encounter')});
        }
        options.push({label:'讨伐记录',detail:'查看战斗次数、击倒数量与金币目标',select:()=>this.adventureMenu(back)});
        options.push({label:'档案管理',detail:'使用两份独立的手动档案',select:()=>this.archiveMenu(back)});
        options.push({label:'模式',detail:'音乐、战斗动画与消息速度',select:()=>this.settingsMenu(()=>this.journal(back))});
        const current=chapterObjective(s), south=southRoadObjective(s);
        this.panel.show('旅行手记',journeyRecord(s)+'\n\n当前目标　'+current+(south && south!==current ? '\n南路　'+south : ''),options,false,'',{ back });
    }
    private applyAudioSettings(): void {
        const onSoundChange = (enabled: boolean) => this.updateSettings({sound:enabled});
        this.battleView?.setFieldMusicActive?.(!this.titleOpen);
        this.battleView?.setModePreferences?.(this.settings,onSoundChange);
    }
    private updateSettings(next: Partial<PlayerSettings>): void {
        this.settings = {...this.settings,...next};
        this.panel.setMessageSpeed(this.settings.messageSpeed);
        this.applyAudioSettings();
        try { sys.localStorage.setItem(SETTINGS_KEY,JSON.stringify(this.settings)); }
        catch { this.message = '本次设置已生效，暂无法保存到设备。'; }
    }
    private settingsMenu(back?: () => void): void {
        this.clearKeys();
        const current = this.settings;
        const nextSpeed = MESSAGE_SPEEDS[(MESSAGE_SPEEDS.findIndex(option=>option.rate === current.messageSpeed)+1)%MESSAGE_SPEEDS.length];
        const apply = (next: Partial<PlayerSettings>) => { this.updateSettings(next); this.settingsMenu(back); };
        this.panel.show('模式','',[
            {label:'消息速度',detail:MESSAGE_SPEEDS.find(option=>option.rate === current.messageSpeed)!.name,select:()=>apply({messageSpeed:nextSpeed.rate})},
            {label:'背景音乐',detail:current.music ? '开启' : '关闭',select:()=>apply({music:!current.music})},
            {label:'战斗动画',detail:current.animations ? '开启' : '关闭',select:()=>apply({animations:!current.animations})},
            {label:'战斗音效',detail:current.sound ? '开启' : '关闭',select:()=>apply({sound:!current.sound})},
        ],false,'',{back:()=>{ this.panel.close(); if (back) back(); else this.journal(); }});
    }
    private adventureMenu(back?: () => void, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady()) return;
        const snapshot = this.frame!.snapshot, town = snapshot.townLife;
        const goal = town?.goldGoal ? `${town.goldGoal} G${town.goldGoalReached ? ' · 已达到' : ''}` : '未设置';
        const setGoal = (amount: number): void | string => {
            const result = app.send({type:'TownLife',action:'setGoldGoal',objectId:'system.adventure',amount});
            if (!result.ok) return result.error || '操作未完成';
            const text = result.events[result.events.length-1]?.data.text;
            this.adventureMenu(back,typeof text === 'string' ? text : '');
        };
        const options: FieldOption[] = [
            {label:'设定金币目标',select:()=>this.panel.goldGoal(town?.goldGoal,value=>{
                const amount=Number(value);
                return /^\d+$/.test(value) && amount > 0 && amount <= maxGoldGoal ? setGoal(amount) : '请输入 1 至 999999 G。';
            })},
            {label:'关闭金币提醒',enabled:!!town?.goldGoal,select:()=>{ setGoal(0); }},
        ];
        this.panel.show('讨伐记录',adventureRecord(snapshot)+'\n金币目标　'+goal,options,false,notice,{back:()=>{
            this.panel.close();
            this.journal(back);
        }});
    }
    private startFieldRoute(kind: FieldRouteKind): void {
        const app = AppContext.application, assets = this.assets;
        if (!app || !assets || !this.fieldReady() || this.panel.dialogueActive) return;
        this.panel.close();
        this.panel.dismissInteraction(false);
        this.clearKeys();
        void this.fieldRoute.run(kind,app,assets.content.maps,()=>this.panel.dialogueActive || this.panel.active || !!this.liftUntil).catch(error => {
            if (!this.isValid || AppContext.application !== app) return;
            this.message = error instanceof Error ? error.message : String(error);
            this.refresh();
        });
    }
    private updateControlVisibility(): void {
        if (this.exploration)
            this.exploration.active = this.controlsExpanded && this.fieldReady() && !this.panel.active && !this.panel.interactionActive;
    }
    private toggleControls(): void {
        if (!this.fieldReady() || this.panel.dialogueActive) return;
        if (this.panel.active) this.panel.close();
        this.clearKeys();
        this.controlsExpanded = !this.controlsExpanded;
        this.refresh();
    }
    private toggleStatus(): void {
        if (this.statusOpen && this.panel.active) { this.panel.close(); this.statusOpen = false; this.updateControlVisibility(); }
        else this.showStatus();
    }
    private statusFleet() {
        const {snapshot} = this.frame!;
        return snapshot.ecs.entities.flatMap(({components:{identity,vehicle}}) => {
            if (!identity || !vehicle || (identity.persistentId === activeVehicle(snapshot).identity?.persistentId
                && snapshot.flags.R01_WAKE && !snapshot.flags.R01_FIRST_TANK)) return [];
            return [{vehicle, label:vehicleName(vehicle)+(vehicle.rental ? '（租赁）' : '')}];
        });
    }
    private showVehicleStatus(vehicle: Vehicle, label: string, back: () => void): void {
        const rows = (Object.keys(vehicleDataLabels) as VehicleDataKey[]).map(key =>
            `${vehicleDataLabels[key]}　${vehicleReading(vehicle,key)}`);
        this.panel.show(label,rows.join('\n'),[],false,'',{back});
    }
    private showVehicleData(back: () => void, key?: VehicleDataKey, measure = 0): void {
        if (!key) {
            this.panel.show('战车数据','选择要查看的项目。',(Object.keys(vehicleDataLabels) as VehicleDataKey[]).map(id => ({
                label:vehicleDataLabels[id],select:()=>this.showVehicleData(back,id),
            })),false,'',{back,columns:2});
            return;
        }
        const choose = () => this.showVehicleData(back);
        const parts = vehiclePartSlots.some(slot => slot === key);
        const change = (by: number) => this.showVehicleData(back,key,(vehicleMeasures.length+measure+by)%vehicleMeasures.length);
        this.panel.show(vehicleDataLabels[key]+(parts ? ' · '+vehicleMeasures[measure] : ''),'',this.statusFleet().filter(row => !row.vehicle.rental).map(row => ({
            label:row.label,detail:vehicleReading(row.vehicle,key,measure),select:()=>this.showVehicleStatus(row.vehicle,row.label,()=>this.showVehicleData(back,key,measure)),
        })),false,parts ? '← → 切换读数　PgUp / PgDn 翻页' : '',{back:choose,onHorizontal:parts ? change : undefined,
            alternate:parts ? {label:'切换读数',select:()=>change(1)} : undefined});
    }
    private showStatus(back?: () => void): void {
        if (!this.fieldReady() || this.panel.dialogueActive || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        this.clearKeys();
        const snapshot = this.frame!.snapshot;
        this.statusOpen = true;
        const objective = southRoadObjective(snapshot);
        const training = snapshot.ecs.entities.flatMap(({components:unit})=>{
            if (!unit.actor) return [];
            const stats = actorAttributes(unit.actor,unit.partyMember?.role);
            const name = unit.partyMember?.name ?? snapshot.heroName ?? '主角';
            return [`${name}　Lv.${unit.actor.level}　HP ${unit.actor.hp}/${unit.actor.maxHp}　经验 ${unit.actor.experience ?? 0}　下一级还需 ${experienceToNextLevel(unit.actor)}`
                + `\n力量 ${stats.strength}　体力 ${stats.vitality}　速度 ${stats.speed}　战斗 ${stats.combatLevel}　驾驶 ${stats.drivingLevel}　修理 ${stats.repairLevel}`];
        }).join('\n');
        const body = '当前目标　' + chapterObjective(snapshot) + '\n' + this.statusText
            + (objective ? '\n南路　' + objective : '');
        const close = () => { this.statusOpen = false; if (back) back(); else this.panel.close(); };
        const home = () => { this.panel.close(); this.showStatus(back); };
        const fleet = this.statusFleet();
        this.controlsExpanded = false;
        const options: FieldOption[] = [{label:'人物与装备',select:()=>this.panel.show('人物与装备',training+'\n\n'+equipmentSummary(snapshot),[],false,'',{back:home})}];
        if (fleet.length) options.push({label:'战车数据',select:()=>this.showVehicleData(home)},...fleet.map(row=>({
            label:row.label,detail:vehicleReading(row.vehicle,'sp')+' SP',select:()=>this.showVehicleStatus(row.vehicle,row.label,home),
        })));
        this.panel.show('队伍状态',body,options,false,'',{back:close});
        this.updateControlVisibility();
    }
    private explorationMenu(): void {
        if (!this.fieldReady() || !this.assets || this.panel.dialogueActive) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        this.clearKeys();
        const frame = this.frame!, s = frame.snapshot, map = this.assets.content.maps[s.map.mapId];
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = activeVehicle(s).vehicle!;
        const hasTank = !s.flags.R01_WAKE || !!s.flags.R01_FIRST_TANK;
        const back = () => this.explorationMenu();
        const read = (title: string, body: string) => this.panel.show(title,body,[],false,'',{ back });
        const options: FieldOption[] = [
            { label:'交谈', detail:'面向人物', enabled:!!this.interactionTarget('talk'), select:()=>this.interact(back,'talk') },
            { label:'调查', detail:'查看眼前物件', enabled:!!this.interactionTarget('inspect'), select:()=>this.interact(back,'inspect') },
            { label:'乘降', detail:hero.driver!.mode === 'drive' ? '下车 V' : '上车 V', enabled:hasTank, select:()=>{ this.panel.close(); this.toggleMode(); } },
            { label:'状态', detail:'人物与战车状态 T', select:()=>this.showStatus(back) },
            { label:'整备', detail:'更换装备或管理背包 I', select:()=>this.fieldMenu(back) },
            { label:'道具', detail:'查看背包与使用补给', select:()=>this.fieldMenu(back,false,true) },
            { label:'炮弹', detail:'查看主炮、S-E 与特种弹', enabled:hasTank, select:()=>read('战车炮弹',
                `${chapterItems[tank.mainGun]?.name || '主炮'}　${tank.ammo}/${vehicleAmmoCapacity(tank)} 发\nS-E　${tank.special ? `${tank.specialAmmo || 0} 发` : '未装备'}\n特种弹仓　${specialShellCount(tank)}/${specialShellCapacity(tank)} 发\n${chapterSpecialShells.map(shell => shell.name + ' ' + (tank.loadedShells?.[shell.id] ?? 0)).join(' · ')}`) },
            { label:'地图', detail:'查看当前位置与地标 M', select:()=>this.openMap(back) },
            { label:'手记', detail:'任务进度与赏金线索 J', select:()=>this.journal(back) },
        ];
        this.panel.show('探索菜单',map.title,options,false,'',{ columns: 2 });
    }
    private fieldMenu(back?: () => void, keepPage = false, suppliesOnly = false): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets || this.panel.dialogueActive) return;
        this.panel.dismissInteraction(false);
        this.clearKeys();
        const s = this.frame!.snapshot, map = this.assets.content.maps[s.map.mapId];
        const options: FieldOption[] = chapterActions(s,map).filter(o => !suppliesOnly || o.command.type === 'UseSupply').map(o => ({...o,select:() => {
            const r = app.send(o.command);
            if (!r.ok) this.message = r.error || '操作未完成';
            this.fieldMenu(back,true,suppliesOnly); this.refresh();
        }}));
        if (suppliesOnly) options.push(...expeditionToolOptions(s,map,this.assets.content.maps).map(({command,...row})=>({...row,
            select:()=>this.useExpeditionTool(command,()=>this.fieldMenu(back,false,true)),
        })));
        const tank = activeVehicle(s);
        const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        if (!suppliesOnly && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)) options.push({label:'为战车命名', detail:vehicleName(tank.vehicle!), select:() =>
            this.panel.rename(vehicleName(tank.vehicle!),name => {
                const r = app.send({type:'Equipment',action:'name',name});
                if (!r.ok) return r.error || '命名失败';
                this.fieldMenu(back,true); this.refresh();
            })});
        if (!suppliesOnly && s.flags.R01_HOME) {
            const fleet = fleetOptions(s,map,this.assets.content.maps);
            if (fleet.length) options.push({label:'车队与旅途', detail:'换车、拖行与探索工具', select:()=>this.expeditionMenu(() => this.fieldMenu(back))});
        }
        if (!suppliesOnly && s.ecs.entities.some(entry=>entry.components.partyMember))
            options.push({label:'小队编成', detail:'安排驾驶、救援和野外维修', select:()=>this.partyMenu(() => this.fieldMenu(back))});
        options.push({label:'查看背包', detail:bag.items.length+' 件物品，按人物和车辆分装', select:()=>this.inventoryMenu(this.panel.menuBookmark())});
        const body = suppliesOnly ? '背包　'+bag.items.length+' 件' : equipmentSummary(s)+'\n持有金钱　'+bag.money+' G　　背包　'+bag.items.length+' 件';
        this.panel.show(suppliesOnly ? '道具' : '队伍整备',body,options,keepPage,keepPage ? this.message : '',{ back });
    }
    private inventoryMenu(back: () => void, ownerId?: string, itemId?: string, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const snapshot = app.snapshot;
        const map = this.assets.content.maps[snapshot.map.mapId];
        const holders = inventoryHolders(snapshot,map);
        const bag = snapshot.ecs.entities.find(row=>row.components.identity?.persistentId===INVENTORY)!.components.inventory!;
        const holder = holders.find(row=>row.id===ownerId);
        const list = bag.items.filter(item=>inventoryOwner(item)===ownerId);
        const selected = list.find(item=>item.instanceId===itemId);
        if (!holder) {
            this.panel.show('携行库存','选择人物或身边的车辆。',holders.map(row=>({
                label:row.name, detail:bag.items.filter(item=>inventoryOwner(item)===row.id).length+' 件',
                select:()=>this.inventoryMenu(back,row.id),
            })),false,notice,{back});
        } else if (!selected) {
            this.panel.show(holder.name+'的库存','每类库存 '+inventoryBinCapacity+' 格。',list.map(item=>{
                const {label,count}=inventoryBin(bag.items,holder.id,item.templateId);
                return {label:chapterItems[item.templateId].name,detail:isQuestItem(item.templateId) ? label : label+' '+count+'/'+inventoryBinCapacity,
                    select:()=>this.inventoryMenu(back,holder.id,item.instanceId)};
            }),false,notice,{back:()=>this.inventoryMenu(back)});
        } else {
            const label = chapterItems[selected.templateId].name;
            const commit = (action: 'moveItem' | 'discardItem' | 'useItem', target?: string) => {
                const result = app.send(action === 'moveItem'
                    ? {type:'Party',action,instanceId:selected.instanceId,ownerId:target!}
                    : {type:'Party',action,instanceId:selected.instanceId});
                const text = result.events.find(event=>event.data.partyAction==='inventory')?.data.text;
                this.inventoryMenu(back,holder.id,result.ok ? undefined : itemId,result.error || String(text || ''));
            };
            const options: FieldOption[] = holders.filter(row=>row.id!==holder.id && row.vehicle===isVehicleCargo(selected.templateId))
                .map(row=>({label:'转交给'+row.name,enabled:inventoryHasSpace(bag.items,row.id,selected.templateId),select:()=>commit('moveItem',row.id)}));
            if (chapterSupply(selected.templateId)?.exploration) options.unshift({label:'使用',select:()=>commit('useItem')});
            if (selected.templateId === fieldRepairKit) options.unshift({label:'使用维修工具',select:()=>{
                const reopen = () => this.inventoryMenu(back,holder.id,itemId);
                const targets = fieldRepairOptions(snapshot,map,selected.instanceId);
                this.panel.show(label,targets.length ? '选择破损零件。' : '附近没有机械师可维修的破损零件。',targets.map(({command,...row})=>({...row,select:()=>{
                    const result = app.send(command);
                    const receipt = result.events.find(event=>event.data.partyAction)?.data.text;
                    this.inventoryMenu(back,holder.id,result.ok ? undefined : itemId,result.error || String(receipt || ''));
                }})),false,'',{back:reopen});
            }});
            const toolRows = expeditionToolOptions(snapshot,map,this.assets.content.maps).filter(row=>
                selected.templateId === 'item.r01.salvage_probe' ? row.command.action === 'scan'
                    : selected.templateId === routeBeacon && row.command.action === 'route');
            options.unshift(...toolRows.map(({command,...row})=>({...row,select:()=>this.useExpeditionTool(command,
                ()=>this.inventoryMenu(back,holder.id,itemId))})));
            if (!isQuestItem(selected.templateId)) options.push({label:'丢弃',select:()=>this.panel.show('丢弃'+label,'丢弃后无法取回。',[
                {label:'确认丢弃',select:()=>commit('discardItem')},
            ],false,'',{back:()=>this.inventoryMenu(back,holder.id,itemId)})});
            this.panel.show(label,'持有者　'+holder.name,options,false,notice,{back:()=>this.inventoryMenu(back,holder.id)});
        }
    }
    private partyMenu(back: () => void, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const snapshot=this.frame!.snapshot, map=this.assets.content.maps[snapshot.map.mapId];
        const options=partyControls(snapshot,map).map(({command,...row})=>({...row,select:()=>{
            const result=app.send(command), text=result.events.find(event=>event.type==='Interaction')?.data.text;
            this.partyMenu(back,result.ok && typeof text==='string' ? text : result.error ?? '');
            this.refresh();
        }}));
        this.panel.show('小队编成',partySummary(snapshot),options,false,notice,{back});
    }
    private expeditionMenu(back: () => void, counterId?: string, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const frame = this.frame!, snapshot = frame.snapshot, maps = this.assets.content.maps;
        const counter = counterId ? frame.fieldObjects.find(o => o.id === counterId) : undefined;
        if (counterId && !counter) return;
        const rows = fleetOptions(snapshot,maps[snapshot.map.mapId],maps,counter);
        const options: FieldOption[] = rows.map(({command,...row}) => ({ ...row, select:()=> {
            const result = app.send(command);
            if (result.ok && result.snapshot.pending) {
                this.panel.close(); this.clearKeys(); return;
            }
            const event = result.events.find(event => event.type === 'Interaction');
            const receipt = event?.data.text;
            if (result.ok && typeof event?.data.vehicleId === 'string') {
                this.nameAcquiredVehicle(event.data.vehicleId,()=>this.expeditionMenu(back,counterId,String(receipt || ''))); return;
            }
            if (command.action === 'armTransfer' && result.ok) {
                this.panel.close(); this.panel.showInteraction({mapId:snapshot.map.mapId,objectId:command.objectId,
                    lines:[{kind:'narration',text:String(receipt)}]});
                return;
            }
            this.expeditionMenu(back,counterId,result.ok && typeof receipt === 'string' ? receipt : result.error || '');
            this.refresh();
        }}));
        const title = counter?.transferPad ? counter.label : counterId === 'facility.r01.vehicle' ? '车库工坊' : counter?.label ?? '车队与旅途';
        this.panel.show(title,
            counter?.transferPad ? options.length ? '选择目的地，随后踏上转送装置。' : '还没有到访其他设有转送装置的城镇。'
                : counter?.text ?? '停车后靠近车辆即可换乘。',
            options,false,notice,{back});
    }
    private useExpeditionTool(command: PlayerCommand, back: () => void): void {
        const result = AppContext.application!.send(command);
        if (result.ok && result.snapshot.pending) { this.panel.close(); this.clearKeys(); return; }
        const receipt = result.events.find(event=>event.type === 'Interaction')?.data.text;
        this.panel.show('道具结果',result.error || String(receipt || ''),[],false,'',{back});
    }
    private serviceMenu(id: string, back?: () => void, visit: CounterVisit = {}): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        this.fieldRoute.cancel();
        const frame = this.frame!, s = frame.snapshot, map = this.assets.content.maps[s.map.mapId];
        const {page = 'root',notice = '',history = [],selection,greeting} = visit;
        const object = frame.fieldObjects.find(o => o.id === id);
        if (object?.memoryCenter) { this.memoryCenter(back); return; }
        if (object?.transferPad) { this.expeditionMenu(back ?? (()=>this.panel.close()),id); return; }
        const menu = object && counterMenu(s,map,object,page,map.parentTownId ? this.assets.content.maps[map.parentTownId] : undefined);
        if (!menu) {
            if (object && fleetOptions(s,map,this.assets.content.maps,object).length) this.expeditionMenu(back ?? (()=>this.panel.close()),id);
            else back?.();
            return;
        }
        const previous = counterBack(page);
        const returnToParent = (feedback = '') => {
            if (previous) this.serviceMenu(id,back,{page:previous,notice:feedback,history:history.slice(0,-1),
                selection:history[history.length-1],greeting});
            else back?.();
        };
        const options = menu.options.map(({ action, ...option }): FieldOption => ({ ...option, select: () => {
            if ('page' in action) {
                if (action.page === previous) returnToParent();
                else this.serviceMenu(id,back,{page:action.page,history:[...history,this.panel.menuSelection],greeting});
            }
            else if ('dialogue' in action) {
                this.clearKeys();
                this.panel.showInteraction(action.dialogue,this.panel.menuBookmark());
            } else {
                const restore = this.panel.menuBookmark();
                const result = app.send(action.command);
                if (action.command.type === 'TownLife' && action.command.action === 'retire' && result.ok) {
                    const receipt = result.events.find(event => event.data.townLifeAction === 'retire')?.data.text;
                    this.showRetirement(result.snapshot, typeof receipt === 'string' ? receipt : '');
                } else if (action.command.type === 'Party' && result.ok) {
                    const receipt=result.events.find(event=>event.data.partyAction)?.data.text;
                    if (typeof receipt==='string') this.message=receipt;
                    if (this.panel.interactionActive) this.panel.afterInteraction(()=>this.panel.close());
                    else this.panel.close();
                } else if (action.command.type === 'Shop' || action.command.type === 'TownLife') {
                    const receipt = result.events.find(event => event.type === 'Interaction')?.data.text;
                    if (result.ok && (action.command.type === 'Shop' || action.command.action === 'stay' || action.command.action === 'buyFurniture'))
                        returnToParent(typeof receipt === 'string' ? receipt : '');
                    else this.serviceMenu(id,back,{...visit,notice:result.ok && typeof receipt === 'string' ? receipt
                        : result.error || '操作未完成',selection:this.panel.menuSelection});
                } else if (this.panel.interactionActive) this.panel.afterInteraction(restore,restore);
                else if (!result.ok) this.serviceMenu(id,back,{...visit,notice:result.error || '操作未完成',selection:this.panel.menuSelection});
                this.refresh();
            }
        }}));
        if (page === 'root' && id === 'facility.r01.vehicle' && s.flags.R01_HOME)
            options.push({label:'车库工坊', detail:'车辆交易、租赁与改造', select:()=>this.expeditionMenu(() => this.serviceMenu(id,back,visit),id)});
        this.panel.show(menu.title,menu.body,options,false,notice,{
            back: previous ? () => returnToParent() : back,
            counter: true,
            selection,
            greeting: page === 'root' ? greeting : undefined,
        });
    }
    private showRetirement(snapshot: ReadonlyData<Snapshot>, receipt: string): void {
        this.clearKeys();
        const resume = () => {
            this.panel.close();
            this.message = '回到隐退前的探索。';
            this.refresh();
        };
        const ending = retirementEnding(snapshot);
        const summary = chapterLine(ending.summary);
        const story = receipt ? receipt+'\n'+summary : summary;
        this.panel.show('隐退结局 · '+ending.title,story+'\n\n'+adventureRecord(snapshot),
            [{label:'继续探索',detail:'回到隐退前的位置和状态',select:resume}],false,'',{back:resume});
    }
    private showTitle(notice = ''): void {
        if (!this.assets) return;
        this.titleOpen = true;
        this.fieldRoute.cancel(); this.clearKeys(); this.panel.dismissInteraction(false);
        this.applyAudioSettings();
        this.panel.show('重装机兵世界　·　归途','',[
            {label:'冒险档案',detail:'继续、新游戏、复制或删除',select:()=>this.archiveMenu()},
            {label:'模式',detail:'音乐、战斗动画与消息速度',select:()=>this.settingsMenu(()=>this.showTitle())},
            ...(AppContext.application ? [{label:'返回当前游戏',select:()=>{
                this.titleOpen = false; this.panel.close(); this.applyAudioSettings(); this.refresh();
            }}] : []),
        ],false,notice,{back:()=>this.showTitle()});
        this.refresh();
    }
    private memoryCenter(back?: () => void, notice = ''): void {
        const slots = this.activeSlot ? chapterSaveSlots.filter(([slot])=>slot === this.activeSlot) : chapterSaveSlots;
        const restore = () => this.memoryCenter(back);
        const record = (slot: SaveSlot) => {
            const done = this.save(slot);
            if (done) this.activeSlot = slot;
            this.memoryCenter(back,this.message);
        };
        this.panel.show('记忆中心',this.activeSlot ? '将当前冒险记录到使用中的档案。' : '初次记录请选择档案。',slots.map(([slot,label])=>({
            label:'记录到'+label,detail:this.slotDetail(slot),select:()=>{
                if (this.slotExists(slot)) this.panel.show('更新'+label,'当前冒险将保存到这一栏，上一份记录保留为备份。',[
                    {label:'确认记录',select:()=>record(slot)},
                ],false,'',{back:restore});
                else record(slot);
            },
        })),false,notice,{back});
    }
    private slotExists(slot: SaveSlot): boolean {
        try { return sys.localStorage.getItem(slot) !== null; } catch { return false; }
    }
    private slotDetail(slot: SaveSlot): string {
        try {
            const raw = sys.localStorage.getItem(slot);
            if (raw === null) return '空白档案';
            const data = JSON.parse(raw) as Partial<Snapshot>;
            const place = data.map?.mapId && this.assets?.content.maps[data.map.mapId]?.title;
            return [data.heroName,place].filter(Boolean).join('　') || '已有记录';
        } catch { return '档案无法读取'; }
    }
    private archiveMenu(back?: () => void): void {
        this.clearKeys();
        const options: FieldOption[] = [];
        const existing = new Set(chapterSaveSlots.filter(([slot])=>this.slotExists(slot)).map(([slot])=>slot));
        for (const [key,label] of chapterSaveSlots) {
            if (!this.titleOpen) options.push({label:'保存至'+label,detail:this.slotDetail(key),select:()=>{
                if (this.save(key)) this.activeSlot = key;
                this.archiveMenu(back);
            }});
            options.push({label:(this.titleOpen ? '继续' : '读取')+label,detail:this.slotDetail(key),enabled:existing.has(key),select:()=>{
                this.panel.close();
                void this.load(false,key);
            }});
        }
        if (existing.size === 1) {
            const first = existing.has(SAVE_SLOT), from = first ? SAVE_SLOT : SECOND_SAVE_SLOT, to = first ? SECOND_SAVE_SLOT : SAVE_SLOT;
            options.push({label:'复制到空白档案',detail:first?'档案一 → 档案二':'档案二 → 档案一',select:()=>{
                try {
                    const saved = sys.localStorage.getItem(from);
                    if (saved && !sys.localStorage.getItem(to)) {
                        const validation = this.createApplication(JSON.parse(saved));
                        validation.dispose();
                        sys.localStorage.setItem(to,saved);
                        this.message = '已复制到空白档案。';
                    }
                } catch (error) { this.message = `复制失败：${String(error)}`; }
                this.archiveMenu(back);
            }});
        } else options.push({label:'复制到空白档案',detail:existing.size === 2 ? '两栏都有记录' : '没有可以复制的记录',enabled:false,select:()=>{}});
        let secondaryBackup = false;
        try { secondaryBackup = sys.localStorage.getItem(SECOND_SAVE_SLOT+'.backup') !== null; } catch { /* See save. */ }
        if (secondaryBackup) options.push({label:'恢复档案二的备份',select:()=>{
            this.panel.close();
            void this.load(true,SECOND_SAVE_SLOT);
        }});
        options.push({label:'删除档案',detail:'选择档案后确认删除',select:()=>this.archiveEraseMenu(back)});
        options.push({label:'开始新游戏',detail:'从序章开始',select:()=>this.confirmNewGame(back)});
        if (!this.titleOpen) options.push({label:'返回标题',select:()=>this.showTitle()});
        this.panel.show('冒险档案','',options,false,this.message,{back:()=>{
            this.panel.close();
            if (this.titleOpen) this.showTitle(); else this.journal(back);
        }});
    }
    private archiveEraseMenu(back?: () => void): void {
        const restore = () => this.archiveMenu(back);
        const options = chapterSaveSlots.map(([slot,label]): FieldOption => {
            let occupied = false;
            try { occupied = [slot,slot+'.backup'].some(key=>sys.localStorage.getItem(key) !== null); }
            catch { this.message = '无法检查档案状态。'; }
            return {label,enabled:occupied,select:()=>this.panel.show('确认删除'+label,
                '会清除该栏的记录和备份。当前游戏进度与另一栏档案保留。',[
                {label:'取消',select:()=>this.archiveEraseMenu(back)},
                {label:'确认删除'+label,select:()=>{
                    try {
                        const backupKey = slot+'.backup';
                        const backup = sys.localStorage.getItem(backupKey);
                        sys.localStorage.removeItem(backupKey);
                        try { sys.localStorage.removeItem(slot); }
                        catch (error) {
                            if (backup !== null) sys.localStorage.setItem(backupKey,backup);
                            throw error;
                        }
                        if (this.activeSlot === slot) this.activeSlot = undefined;
                        this.message = '已删除'+label+'。';
                    } catch (error) { this.message = '删除档案失败：'+String(error); }
                    restore();
                }},
            ],false,'',{back:()=>this.archiveEraseMenu(back)})};
        });
        this.panel.show('删除档案','选择要删除的栏位。',options,false,this.message,{back:restore});
    }
    private confirmNewGame(back?: () => void): void {
        const restore = () => this.archiveMenu(back);
        const enterName = () => this.panel.namePlayer(input=>{
            const name = playerName(input);
            if (!name) return '请输入 1 至 8 个字。';
            this.panel.close();
            void this.launchApplication(()=>{
                const initial = this.createApplication();
                const snapshot = {...copy(initial.snapshot),heroName:name};
                initial.dispose();
                return this.createApplication(snapshot);
            },this.assets!.content.maps.r01_lab
                ? '手腕上的编号还在。方向键 / WASD 移动，靠近物件按 E。'
                : '沿主路回锈河镇。方向键 / WASD 移动，E 交互，V 乘降。','开档');
        },restore);
        if (this.titleOpen) { enterName(); return; }
        this.panel.show('开始新游戏','将从第一章开场重新开始。已保存的两份档案和备份保留，当前未保存的进度会被替换。',[
            {label:'取消',select:restore},
            {label:'确认开始新游戏',select:enterName},
        ],false,'',{back:restore});
    }
    private save(slot: SaveSlot = this.activeSlot ?? SAVE_SLOT): boolean {
        this.fieldRoute.cancel();
        this.clearKeys();
        const app = AppContext.application;
        if (!app || this.titleOpen || this.liftUntil || this.loading || this.panel.dialogueActive) return false;
        try {
            const value = JSON.stringify(app.save());
            const previous = sys.localStorage.getItem(slot);
            if (previous) sys.localStorage.setItem(slot + '.backup', previous);
            sys.localStorage.setItem(slot, value);
            this.message = '已保存当前进度。再次保存时会保留上一份备份。';
        } catch (error) { this.message = `保存失败：${String(error)}`; this.refresh(); return false; }
        this.refresh();
        return true;
    }
    private async load(backup: boolean, slot: SaveSlot = SAVE_SLOT): Promise<void> {
        await this.launchApplication(()=>{
            const value = sys.localStorage.getItem(backup ? slot + '.backup' : slot);
            if (!value) { this.message = backup ? '还没有可读取的备份。' : '还没有存档，请先保存。'; return; }
            return this.createApplication(JSON.parse(value));
        }, backup ? '已恢复上一份备份。' : '已读取存档。', '读取',slot);
    }
    private async launchApplication(create:()=>GameApplication|undefined, success: string, action: string, slot?: SaveSlot): Promise<void> {
        if (this.titleOpen ? !this.assets || this.loading : !this.canExplore()) return;
        this.fieldRoute.cancel();
        this.clearKeys();
        const previous = AppContext.application;
        let candidate: GameApplication | undefined;
        try {
            // Validate the complete snapshot before replacing any current app or scene.
            candidate = create();
            if (!candidate) { if (this.titleOpen) this.archiveMenu(); return; }
            this.loading = true; this.refresh();
            if (!await candidate.start()) throw new Error(candidate.currentUpdate.scene.lastError || '存档场景加载失败');
            if (!this.isValid) { candidate.dispose(); return; }
            this.titleOpen = false;
            this.activeSlot = slot;
            this.attach(candidate); previous?.dispose();
            this.message = success;
        } catch (error) {
            candidate?.dispose();
            this.message = `${action}失败，当前进度已保留：${String(error)}`;
            // Failed launch may replace the view; restore the previous stable application.
            if (candidate && previous && this.isValid) {
                if (AppContext.application === candidate) this.attach(previous);
                await previous.recoverScene();
            }
            if (this.titleOpen) this.archiveMenu();
        } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    private async retry(): Promise<void> {
        if (this.loading || this.liftUntil) return;
        const app = AppContext.application;
        if (!app) { await this.initialize(); return; }
        const frame = this.frame;
        if (!frame || frame.scene.busy || frame.snapshot.battle || (!frame.scene.lastError && !frame.scene.blocked)) return;
        this.clearKeys(); this.loading = true; this.refresh();
        try { await app.recoverScene(); } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    update(dt: number): void {
        this.panel.updateMessage(dt);
        const viewport = syncCreatorViewport();
        if (this.viewport !== viewport) { this.layoutHud(viewport); this.refresh(); }
        this.updateControlVisibility();
        if (this.liftUntil && Date.now() >= this.liftUntil) { this.liftUntil = 0; this.refresh(); }
        this.collisionLegend.active = AppContext.collisionDebug && !this.panel.active;
        if (this.panel.active || this.frame?.snapshot.battle) return;
        if (!this.canExplore()) { this.clearKeys(); return; }
        if (!this.directionHolds.length) return;
        const delta = Math.min(dt, 0.1), s = this.frame!.snapshot;
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const distance = heldTravelDistance(this.heldSeconds,delta,hero.driver!.mode === 'drive');
        this.heldSeconds += delta;
        const direction = heldTravelDirection(this.assets!.content.maps[s.map.mapId],hero.position!,hero.driver!.mode,s.flags,this.directionHolds.map(h => h.facing));
        if (direction && distance > 0) this.send({type:'Step',direction,distance});
    }
    onDestroy(): void {
        this.off?.(); this.releaseInput();
        this.panel?.dispose();
        input.off(Input.EventType.KEY_DOWN, this.keyDown, this); input.off(Input.EventType.KEY_UP, this.keyUp, this);
        game.off(Game.EVENT_HIDE, this.releaseInput, this);
        if (this.ownsApplication) { AppContext.application?.dispose(); AppContext.application = null; AppContext.collisionDebug = false; }
        this.assets?.dispose(); this.assets = null;
    }
}
