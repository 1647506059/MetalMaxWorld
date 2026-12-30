import { campTraderFlags, createHunterStart, firstVehicleAvailable, hunterVehiclePending, HUNTER_RECYCLER } from '../../simulation/HunterStart';
import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { boardingVehicles, detectorItem, groundScanners, expeditionToolOptions, fleetOptions, rescueLineTargets, routeBeacon } from '../../simulation/systems/ExpeditionSystem';
import { isRepairTool, fieldRepairOptions, inventoryHolders } from '../../simulation/systems/PartySystem';
import { canDiscardItem, inventoryBin, inventoryBinCapacity, inventoryHasSpace, isQuestItem, isVehicleCargo } from '../../simulation/InventoryOwnership';
import { _decorator, AudioSource, Camera, Color, Component, director, EventKeyboard, EventTouch, game, Game, Graphics, input, Input, KeyCode, Label, Layers, Node, sys, UITransform } from 'cc';
import type { EventGamepad } from 'cc';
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
import { DIRECTION_TAP_SECONDS, GRID_FACE_SECONDS, GRID_TURN_SECONDS, gridStepSeconds, heldTravelDistance } from '../shared/MapScale';
import { LIFT_TRAVEL_MS } from '../shared/MapLift';
import { fieldContainer } from '../../content/definitions/MapDefinition';
import type { Facing, MapObject } from '../../content/definitions/MapDefinition';
import type { InteractionLine, InteractionPresentation, PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import { copy } from '../../simulation/ecs/World';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { HERO, INVENTORY, TANK, vehicleCamouflageDuration } from '../../simulation/contracts/Contracts';
import { chapterObjective, FIRST_BOSS, southRoadObjective } from '../../simulation/systems/ChapterSystem';
import { hubEnding, hubRoutes } from '../../simulation/systems/NorthernHub';
import { chapterSideStories } from '../../simulation/systems/ChapterSideStories';
import { fieldBounties, fieldBountySeen } from '../../simulation/systems/FieldBountySystem';
import { adventureBounties, adventureRecord, adventureSummary, maxGoldGoal, retirementEnding } from '../../simulation/systems/TownLifeSystem';
import type { ArmorOption, ChapterAction } from '../../simulation/ChapterServices';
import { battleEquipmentOptions, chapterActions, equipmentSummary, FATHER_WORKSHOP, goldAfter, vehicleInventoryAction, vehiclePilot, vehicleWeaponRating } from '../../simulation/ChapterServices';
import { bountyLine, fieldBountyReport, chapterLine, chapterNpcProfile, chapterObjectLabel, rivetjawStatus } from '../../simulation/ChapterDialogue';
import { northMarkerText } from '../../simulation/systems/SouthernRoute';
import { rescueLine, shortwaveTuner, readableItems, chapterItems, chapterSpecialShells, chapterSupply, specialShellCapacity, specialShellCount } from '../../content/definitions/ChapterItems';
import { ammoCount, ammoTransferLimit, chassisEquipment, chassisWeight, nearVehicle, partConditionText, recovered20mm, recovered20mmInstance, tankDriveReady, vehicleAmmoCapacity, vehicleLoad, vehicleName,
    vehiclePartLabels, vehiclePartSlots, vehicleSpecialAmmoCapacity } from '../../simulation/systems/VehicleSystem';
import type { Vehicle } from '../../simulation/systems/VehicleSystem';
import { trailSummary } from '../shared/RegionSurvey';
import { pendingSupply, equipmentBook, monsterRecords, homecomingWaypoint, parkingWaypoint, bountyWaypoint, witnessWaypoint, savedMapTrail, restoreMapTrail, trailWaypoint, bountyPoster, fieldAmmoFleet, fieldInventoryRows, fieldInventorySummary, fieldCrewOrders, fieldWorkshop, fieldMountedFirepower, fieldRescueOrders, fieldMapTitle, fieldMemberStatus, fieldTargets, isFieldPerson, fieldPartyRows, fieldStockSummary, fieldSupplyRows, journeyRecord, preferredRemedy } from '../shared/FieldGuide';
import type { FieldAmmoCar, FieldInventoryRow, FieldSupplyRow, MapTrail } from '../shared/FieldGuide';
import { SANDLARK_SKETCH_CHEST, vehicleRegister } from '../shared/FieldGuide';
import { counterBack, counterMenu } from '../shared/CounterMenu';
import type { CounterPage } from '../shared/CounterMenu';
import { TitleScreen } from './TitleScreen';
import { OpeningFilm } from './OpeningFilm';
import { OpeningSequence, OPENING_DURATION } from '../shared/OpeningSequence';
import { FieldPanel } from './FieldPanel';
import { fieldCollisionColors, fieldCollisionKinds, fieldCollisionLabels } from '../shared/FieldCollisionDebug';
import type { ConversationAnchor, FieldMenuSelection, FieldOption, PanelSound } from './FieldPanel';
import { commandColors, fieldText, fieldTheme, paintFieldFrame, worldFieldTheme } from '../shared/FieldArt';
import type { FieldTheme } from '../shared/FieldArtTypes';
import { syncCreatorViewport } from './CreatorViewport';
import type { CreatorViewport } from './CreatorViewport';
import { FieldRoute } from './FieldRoute';
import type { FieldRouteKind } from './FieldRoute';

const { ccclass } = _decorator;
const [[SAVE_SLOT],[SECOND_SAVE_SLOT]] = chapterSaveSlots;
const SETTINGS_KEY = 'mmw.cocos.preferences';
const FIELD_ACTION_ROW = 38;
const PAD_HEIGHT = 40, PAD_STEP = 43;
const CONTROL_HEIGHT = Math.max(2*FIELD_ACTION_ROW,PAD_HEIGHT+PAD_STEP);
const BLOCKED_GRID_RETRY_SECONDS = 0.14;
const MESSAGE_SPEEDS = [{rate:0,name:'即时'}, {rate:18,name:'舒缓'}, {rate:36,name:'快速'}] as const;
type StepCue = 'bootA'|'bootB'|'treadA'|'treadB';
interface PlayerSettings { messageSpeed: 0 | 18 | 36; sound: boolean; travelVolume: 0 | 1 | 2; music: boolean; narration: boolean; animations: boolean; reducedMotion: boolean; holdToFastForward: boolean; }

function readSettings(): PlayerSettings {
    const reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const defaults: PlayerSettings = {messageSpeed:0,sound:true,travelVolume:1,music:true,narration:true,animations:true,reducedMotion,holdToFastForward:true};
    try {
        const stored = JSON.parse(sys.localStorage.getItem(SETTINGS_KEY) || 'null') as (Partial<PlayerSettings> & {encounterMusic?: boolean}) | null;
        if (!stored) return defaults;
        return {messageSpeed: stored.messageSpeed === 18 || stored.messageSpeed === 36 ? stored.messageSpeed : 0,
            travelVolume: stored.travelVolume===0 || stored.travelVolume===2 ? stored.travelVolume : defaults.travelVolume,
            narration: typeof stored.narration === 'boolean' ? stored.narration : stored.sound !== false,
            sound: typeof stored.sound === 'boolean' ? stored.sound : defaults.sound,
            music: typeof stored.music === 'boolean' ? stored.music : typeof stored.encounterMusic === 'boolean' ? stored.encounterMusic : defaults.music,
            animations: typeof stored.animations === 'boolean' ? stored.animations : defaults.animations,
            holdToFastForward: typeof stored.holdToFastForward === 'boolean' ? stored.holdToFastForward : defaults.holdToFastForward,
            reducedMotion: typeof stored.reducedMotion === 'boolean' ? stored.reducedMotion : defaults.reducedMotion};
    } catch { return defaults; }
}
const mapEffectFlags: Record<string,string> = {
    'chapter.r01.power':'R01_POWER', 'chapter.r01.tank_terminal':'R01_FIRST_TANK', 'chapter.r01.factory_switch':'R01_FACTORY_OPEN',
};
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
interface LoadedArchive { app:GameApplication; trail?:MapTrail; }
interface CounterVisit {
    page?: CounterPage;
    notice?: string;
    history?: readonly FieldMenuSelection[];
    selection?: FieldMenuSelection;
    greeting?: ReadonlyData<Extract<InteractionLine, {kind:'speech'}>>;
}
interface DirectionHold { source: string | KeyCode; facing: Facing; turning?: 'standing' | 'corner'; }
// One immediate move, an 18-frame pause, then one move every six frames at 60 Hz.
const CURSOR_DELAY = 18 / 60, CURSOR_INTERVAL = 6 / 60;
/** Only main owns application/UI initialization. Region scenes never contain UILoad. */
@ccclass('R01GameBootstrap')
export class GameBootstrap extends Component {
    private statusText = '';
    private notice!: Label;
    private hintPlate!: Node;
    private hintLabel!: Label;
    private hintSeconds = 0;
    private exploration: Node | null = null;
    private controlsExpanded = false;
    private statusOpen = false;
    private titleOpen = true;
    private titleBackdrop!: Graphics;
    private titleHeading!: Label;
    private titleScreen?: TitleScreen;
    private opening?: {scene:OpeningFilm; sequence:OpeningSequence; finish:()=>void};
    private effects!: AudioSource;
    private stepWait = 0;
    private contact?: {cue: StepCue; remaining:number};
    private queuedStep?: DirectionHold;
    private arrivalPress?: {key:KeyCode; source:string|KeyCode; deviceId?:number; mapId:string; sequence:number};
    private cursorHold?: DirectionHold & { scope: Node | string; remaining: number };
    private gridBlock?: { facing: Facing; seconds: number };
    private exploreFocus = 0;
    private mapTrail?: MapTrail;
    private blockedUntil = 0;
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
    private locationBadge!: Node;
    private locationName!: Label;
    private commandBadge!: Node;
    private fieldActions: Array<{ label: Label; plate: Node }> = [];
    private directionButtons: Array<{ label: Label; plate: Node }> = [];
    private themeStamp = '';
    private assets: V1Resources | null = null;
    private battleView: BattlePresenter | null = null;
    private held = new Set<KeyCode>();
    private padKeys = new Set<KeyCode>();
    private padId?: number;
    private directionHolds: DirectionHold[] = [];
    private continuousTap?: DirectionHold;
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
        this.locationBadge = this.plate(0,0,312,42);
        this.locationName = this.label('LocationName',0,0,284,36,20,this.locationBadge);
        this.locationName.horizontalAlign = this.locationName.verticalAlign = 1;
        this.locationName.overflow = Label.Overflow.SHRINK;
        this.commandBadge = this.plate(0,0,158,42);
        const commands = this.label('QuickCommands',-36,0,72,38,18,this.commandBadge);
        const controls = this.label('QuickControls',36,0,72,38,18,this.commandBadge);
        commands.string = '指令'; controls.string = '操作';
        for (const label of [commands,controls]) {
            label.horizontalAlign = label.verticalAlign = 1;
            label.color = new Color().fromHEX(commandColors.accent);
        }
        commands.node.on(Node.EventType.TOUCH_END,()=>this.fieldShortcut(KeyCode.KEY_Q),this);
        controls.node.on(Node.EventType.TOUCH_END,()=>this.toggleControls(),this);
        this.fieldTitle = this.label('GameTitle', -266, 334, 602, 30, 21);
        this.fieldTitle.horizontalAlign = 0;
        this.fieldTitle.string = '重装机兵世界　 /　 第一章　归途';
        this.notice = this.label('FieldLoadingNotice',0,0,400,36,18);
        this.notice.overflow = Label.Overflow.SHRINK; this.notice.node.active = false;
        this.hintPlate = this.plate(0,0,760,62);
        this.hintPlate.active = false;
        this.hintLabel = this.label('FieldHint',0,0,736,54,19,this.hintPlate);
        this.hintLabel.horizontalAlign = this.hintLabel.verticalAlign = 1;
        this.hintLabel.enableWrapText = true;
        this.hintLabel.lineHeight = 25;
        this.hintLabel.overflow = Label.Overflow.SHRINK;
        for (const [name, x, action] of [
            ['保存', 205, () => this.save()], ['读取', 300, () => { void this.load(false); }],
            ['备份', 395, () => { void this.load(true); }], ['重试', 505, () => { void this.retry(); }],
            ['状态', 560, () => this.fieldShortcut(KeyCode.KEY_T)], ['操作', 615, () => this.toggleControls()],
        ] as Array<[string, number, () => void]>) {
            const label = this.label(`Menu${name}`, x, 334, 90, 36, 17); label.string = name;
            label.node.on(Node.EventType.TOUCH_END, () => {
                if (!this.titleOpen && !this.frame?.snapshot.battle && label.node.active) action();
            }, this);
            this.menus[name] = label;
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
                else this.releaseDirection(id,true);
            }, this);
            const release = (event?:EventTouch, canceled = false): void => {
                const id = source(event); this.padTouches.delete(id); this.releaseDirection(id,canceled);
            };
            label.node.on(Node.EventType.TOUCH_END, release, this);
            label.node.on(Node.EventType.TOUCH_CANCEL, (event?:EventTouch) => release(event,true), this);
        };
        direction('↑', 572, -201, 'north'); direction('←', 529, -245, 'west');
        direction('↓', 572, -245, 'south'); direction('→', 615, -245, 'east');
        for (const [text, x, y, action] of [['菜单 Q', -574, 269, () => this.fieldShortcut(KeyCode.KEY_Q)], ['交互 E', -574, 220, () => this.interact()], ['乘降 V', -574, 171, () => this.toggleMode()],
            ['整备 I', 574, 220, () => this.fieldShortcut(KeyCode.KEY_I)], ['地图 M', 574, 171, () => this.fieldShortcut(KeyCode.KEY_M)]] as Array<[string, number, number, () => void]>) {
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
        journal.node.on(Node.EventType.TOUCH_END, () => this.fieldShortcut(KeyCode.KEY_J), this);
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
        this.effects = overlay.addComponent(AudioSource);
        this.panel = new FieldPanel(overlay, () => this.refresh(), cue=>this.playEffect(cue), id=>{
            const target=fieldBounties.find(b=>b.id===id), s=this.frame?.snapshot;
            if (!target || !s || !this.assets) return;
            const trail:MapTrail=!s.rewards[id] && !fieldBountySeen(s.flags,id) ? {target,notice:true} : {target};
            const pin=trailWaypoint(this.assets.content.maps,s,trail);
            if (!pin) return;
            return {label:trail.notice ? '看榜路线' : s.rewards[id]==='pending' ? '领奖路线' : '猎区路线',
                open:resume=>this.openMap(resume,pin.id,trail)};
        }, () => this.assets);
        this.panel.setMessageSpeed(this.settings.messageSpeed);
        this.layoutHud(syncCreatorViewport());
        // Register before loading so failed initial resources can also be retried.
        input.on(Input.EventType.KEY_DOWN, this.keyDown, this); input.on(Input.EventType.KEY_UP, this.keyUp, this);
        input.on(Input.EventType.GAMEPAD_INPUT, this.gamepadInput, this);
        input.on(Input.EventType.GAMEPAD_CHANGE, this.gamepadChange, this);
        game.on(Game.EVENT_HIDE, this.suspendInput, this);
        game.on(Game.EVENT_SHOW, this.resumeInput, this);
        void this.initialize();
    }
    private async initialize(): Promise<void> {
        if (this.loading || AppContext.application) return;
        this.loading = true; this.message = '正在加载地图与角色资源…'; this.refresh();
        try {
            const assets = await loadV1Resources();
            if (!this.isValid) { assets.dispose(); return; }
            this.assets = assets;
            this.titleScreen = new TitleScreen(this.titleBackdrop.node,assets);
            this.titleScreen.layout(this.viewport!);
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
                this.titleScreen?.dispose(); this.titleScreen = undefined;
                this.assets?.dispose(); this.assets = null;
                this.panel.show('加载失败',this.message,[{label:'重试',select:()=>{this.panel.close();void this.retry();}}]);
            }
        } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    private createApplication(restored?: unknown): GameApplication {
        const assets = this.assets!;
        let app: GameApplication;
        app = new GameApplication(assets.content.maps, new CocosV1ScenePort(() => app, assets, syncCreatorViewport,
            id => this.battleView?.showsFieldDuringEncounter(id) ?? false), 0x524f31, restored, undefined, assets.worldChunks);
        return app;
    }
    private attach(app: GameApplication, trail?:MapTrail): void {
        this.mapTrail = trail;
        this.exploreFocus = 0;
        this.stepWait = 0;
        this.controlsExpanded = false;
        this.clearKeys();
        this.fieldRoute.cancel();
        this.hintSeconds = 0;
        this.off?.();
        this.panel.close(); this.panel.dismissInteraction(false);
        this.statusOpen = false;
        this.liftUntil = 0;
        AppContext.application = app; this.ownsApplication = true;
        if (!this.battleView) this.battleView = this.node.addComponent(BattlePresenter);
        this.battleView.bind(app, this.assets!);
        this.applyModeSettings();
        this.off = app.subscribeUpdates(update => {
            const previous = this.frame?.snapshot;
            this.frame = update;
            const { snapshot, events, scene } = update;
            const trail=this.mapTrail;
            if (trail?.hub) {
                const stops=hubRoutes(snapshot.flags);
                if (!stops.some(stop=>stop.id===trail.hub)) {
                    const next=trail.hub==='dispatch' ? 'ward' : 'dispatch';
                    this.mapTrail=trail.hub!=='ward' && stops.some(stop=>stop.id===next) ? {hub:next} : undefined;
                }
            } else if (trail && !trail.witness && (trail.target ? snapshot.rewards[trail.target.id] : rivetjawStatus(snapshot))==='claimed')
                this.mapTrail=undefined;
            else if (trail?.notice && fieldBountySeen(snapshot.flags,trail.target.id))
                this.mapTrail={target:trail.target};
            const previousCollision = this.collision;
            const transitioning = !!snapshot.battle || !!snapshot.pending || scene.busy;
            if (snapshot.battle) this.fieldRoute.cancel();
            if (transitioning) { this.clearKeys(); this.hintSeconds = 0; }
            const victory = previous?.battle?.outcome === 'victory' && !snapshot.battle && previous.battle;
            const recoveredGun = victory && victory.sourceObjectId === FIRST_BOSS && victory.loot.includes(recovered20mm)
                && events.some(e=>e.type==='BattleFinished' && e.data.battleId===victory.id);
            if (victory && !recoveredGun && (victory.sourceObjectId || victory.bountyId))
                this.showFieldHint(victory.bountyId ? '讨伐成功。回锈河公会领取赏金，按 J 查看手记。' : chapterObjective(snapshot),5);
            if (transitioning || (this.panel.interactionMap && this.panel.interactionMap !== snapshot.map.mapId)) {
                this.panel.dismissInteraction(false);
            }
            let presentation: ReadonlyData<InteractionPresentation> | undefined;
            let inspectedChest: Readonly<MapObject> | undefined;
            const quietStep = transitioning || events.some(event=>event.type==='Blocked' || event.type==='TransitionCommitted'
                || event.type==='LiftTravel' || event.type==='Story' || event.type==='Interaction');
            events.forEach(event => {
                if (event.type === 'TransitionCommitted' || event.type === 'LiftTravel') this.playEffect('door');
                if (event.type === 'Interaction' && (typeof event.data.opened === 'boolean' || event.presentation?.lines[0]?.kind === 'inspect')) {
                    const site = this.assets?.content.maps[snapshot.map.mapId]?.objects.find(row => row.id === event.data.id);
                    const chest = site && fieldContainer(site);
                    if (chest) inspectedChest = site;
                    if (event.data.opened) this.playEffect(chest ? 'chest' : 'item');
                }
                if (event.type === 'TravelModeChanged') {
                    const driving = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId === HERO)?.components.driver?.mode === 'drive';
                    this.playEffect(driving ? 'board' : 'leave');
                }
                if (event.type === 'Blocked') {
                    if (Date.now() >= this.blockedUntil) { this.playEffect('deny'); this.blockedUntil = Date.now()+650; }
                    this.collision = String(event.data.text || '');
                    this.showFieldHint(this.collision,2);
                    return;
                }
                if (event.type === 'Moved' || event.type === 'PositionAdvanced' || event.type === 'TravelModeChanged') {
                    if (event.type === 'Moved' && snapshot.flags.R01_HUNTER_START) {
                        this.stepWait = transitioning ? 0 : gridStepSeconds(event.data.mode === 'drive');
                        this.gridBlock = undefined;
                    }
                    if (event.type==='TravelModeChanged') this.contact=undefined;
                    else if (event.data.tileCompleted && !quietStep && this.settings.sound && this.settings.travelVolume) {
                        const driving=event.data.mode==='drive', odd=snapshot.map.movedDistance%2;
                        const cue:StepCue=driving ? odd ? 'treadA' : 'treadB' : odd ? 'bootA' : 'bootB';
                        // A grid move commits before its visual stride. Continuous travel reports the actual tile crossing.
                        if (event.type==='Moved' && snapshot.flags.R01_HUNTER_START)
                            this.contact={cue,remaining:this.stepWait*(driving ? .85 : .45)};
                        else if (this.canExplore()) this.playContact(cue);
                    }
                    if (this.collision || event.type === 'TravelModeChanged') this.hintSeconds = 0;
                    this.collision = '';
                    if (!this.panel.dialogueActive) this.panel.dismissInteraction(false);
                }
                if (typeof event.data.text !== 'string') return;
                this.collision = '';
                const flag = typeof event.data.id === 'string' && mapEffectFlags[event.data.id];
                if (flag && !snapshot.flags.R01_HUNTER_START) {
                    this.message = event.data.text;
                    const changed = snapshot.flags[flag] && !previous?.flags[flag];
                    const receipt = changed && event.data.operated === true;
                    const hint = changed ? chapterObjective(snapshot) : this.message;
                    this.showFieldHint(receipt ? this.message + '\n' + hint : hint,receipt ? 6 : 4);
                    return;
                }
                if (event.type === 'BattleFinished' && event.data.outcome === 'defeat') this.showFieldHint(event.data.text,5);
                if (event.data.fieldImpact || event.data.id === 'side.family.drive' || event.data.id === 'ward.arrival') this.showFieldHint(event.data.text);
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
                    const object = update.fieldObjects.find(o => o.id === event.data.id);
                    this.panel.show(object?.label || '剧情',this.message);
                }
            });
            if (snapshot.battle || snapshot.pending) { this.panel.close(); this.controlsExpanded = false; }
            if (!transitioning && !this.liftUntil && presentation?.mapId === snapshot.map.mapId && presentation.lines.length) {
                this.hintSeconds = 0;
                if (presentation.lines.some(line => line.kind === 'speech')) this.clearKeys();
                const icon = this.assets && inspectedChest && inspectedChest.id === presentation.objectId
                    ? this.panel.chestIcon(this.assets, snapshot, inspectedChest) : undefined;
                this.panel.showInteraction(presentation,undefined,this.conversationAnchor(presentation.objectId),icon);
            }
            if (recoveredGun && !transitioning) this.offerRecoveredGun();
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
        const hasTank = firstVehicleAvailable(s.flags) || s.ecs.entities.some(e=>e.components.vehicle && e.components.identity?.persistentId!==TANK);
        const driving = hero.driver!.mode === 'drive';
        if (this.travelAction!.node.active !== hasTank) {
            this.travelAction!.node.active = this.travelPlate!.active = hasTank;
            this.layoutHud(this.viewport!);
            this.updateControlVisibility();
        }
        this.travelAction!.string = driving ? '下车 V' : '上车 V';
        const car = hero.driver!.vehicleId !== TANK || firstVehicleAvailable(s.flags) ? `　${vehicleName(vehicle)} SP ${vehicle.sp}/${vehicle.maxSp}　主炮 ${vehicle.ammo}/${vehicleAmmoCapacity(vehicle)}发` : '';
        const map = this.assets.content.maps[s.map.mapId];
        const footprint = map.vehicleFootprint || 1;
        this.collisionFootprint.string = footprint === 1 ? '战车按当前格判定' : `战车按左上格及 ${footprint}×${footprint} 占位判定`;
        const theme = fieldTheme(map,hero.position!);
        this.paintHud(theme);
        const title = theme.title || fieldMapTitle(map);
        this.fieldTitle.string = theme.area === title ? title : `${theme.area}　 /　 ${title}`;
        this.locationName.string = title;
        const {primary, talk} = fieldTargets(map,frame);
        const verb = !primary ? '交互' : primary === talk ? '交谈' : '调查';
        this.interactAction.string = this.panel.dialogueActive ? '继续 E' : this.panel.interactionActive ? '收起 E' : verb+' E';
        const hint = !this.liftUntil && primary ? '　E '+verb : '';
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
        this.titleBackdrop.clear(); this.titleBackdrop.fillColor = new Color(8,12,22);
        this.titleScreen?.layout(viewport);
        this.titleBackdrop.rect(-width/2,-height/2,width,height); this.titleBackdrop.fill();
        set(this.titleHeading.node,0,height/2-70,width-40,56);
        const edge = width/2-margin, headerY = height/2-margin-20;
        set(this.headerPlate,0,headerY,edge*2,42);
        const badgeWidth = Math.min(306,edge*2-170);
        set(this.locationBadge,-edge+badgeWidth/2,headerY,badgeWidth,42);
        set(this.locationName.node,0,0,badgeWidth-22,36);
        set(this.commandBadge,edge-79,headerY,158,42);
        const slot = compact ? 48 : 66, toolsWidth = slot*Object.keys(this.menus).length;
        const titleWidth = edge*2-toolsWidth-26;
        set(this.fieldTitle.node,-edge+titleWidth/2+12,headerY,titleWidth,36);
        this.fieldTitle.overflow = Label.Overflow.SHRINK;
        Object.values(this.menus).forEach((label,i) => set(label.node,edge-toolsWidth+(i+.5)*slot-6,headerY,slot-4,36));

        set(this.notice.node,0,headerY-45,Math.min(560,map.width-24),37);

        const row = FIELD_ACTION_ROW;
        const totalWidth = Math.min(map.width-16, compact ? 610 : 650);
        const bottom = map.y-map.height/2+8;
        const left = -totalWidth/2, top = bottom+2*row;
        const hintWidth = Math.min(760,map.width-24);
        set(this.hintPlate,map.x,bottom+32,hintWidth,62);
        set(this.hintLabel.node,0,0,hintWidth-24,54);
        // Keep the second row and the D-pad anchored when boarding becomes available.
        const dpadSpace = 150;
        const actions = this.fieldActions.filter(({label})=>label.node.active);
        const firstRow = Math.ceil(actions.length/2);
        actions.forEach(({label,plate},i) => {
            const second = i >= firstRow;
            const col = (totalWidth-dpadSpace)/(second ? actions.length-firstRow : firstRow);
            const x = left+((second ? i-firstRow : i)+.5)*col, y = top-(second ? 1.5 : .5)*row;
            set(plate,x,y,col-6,row-5); set(label.node,x,y,col-10,row-5);
            label.overflow = Label.Overflow.SHRINK;
        });
        const directionCenter = totalWidth/2-dpadSpace/2;
        const directionY = bottom+PAD_HEIGHT/2;
        const positions = [[0,PAD_STEP],[-46,0],[0,0],[46,0]];
        this.directionButtons.forEach(({label,plate},i) => {
            const [x,y] = positions[i];
            set(plate,directionCenter+x,directionY+y,42,PAD_HEIGHT); set(label.node,directionCenter+x,directionY+y,42,PAD_HEIGHT);
        });
        const legendScale = Math.min(1,(map.width-12)/776);
        this.collisionLegend.setScale?.(legendScale,legendScale,1);
        this.collisionLegend.setPosition(map.x,map.y+map.height/2-19);
        this.themeStamp = '';
    }
    private paintHud(theme: FieldTheme): void {
        theme = {...theme,...commandColors};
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
    private playContact(name:StepCue):void {
        const clip=this.assets?.sounds?.[name], level=this.settings.travelVolume;
        if (this.settings.sound && level && clip)
            this.effects.playOneShot(clip,(name.startsWith('tread') ? .10 : .15)*(level===2 ? 2 : 1));
    }
    private playEffect(name: PanelSound | 'board' | 'leave' | 'door' | 'record' | 'heal' | 'payout' | 'item' | 'chest'): void {
        const sounds = this.assets?.sounds;
        const clip = sounds?.[name] ?? (name === 'chest' || name === 'item' ? sounds?.item ?? sounds?.confirm : undefined);
        if (this.settings.sound && clip) this.effects.playOneShot(clip, name === 'text' ? .32 : .6);
    }
    private fieldReady(): boolean {
        const frame = this.frame;
        return !this.opening && !this.titleOpen && !!frame && !this.liftUntil && !this.loading && !frame.scene.busy && !frame.scene.blocked && !frame.snapshot.battle;
    }
    private canExplore(): boolean { return this.fieldReady() && !this.panel.active && !this.panel.dialogueActive; }
    private direction(key: KeyCode): Facing | undefined {
        return ({ [KeyCode.ARROW_UP]: 'north', [KeyCode.KEY_W]: 'north', [KeyCode.ARROW_RIGHT]: 'east', [KeyCode.KEY_D]: 'east', [KeyCode.ARROW_DOWN]: 'south', [KeyCode.KEY_S]: 'south', [KeyCode.ARROW_LEFT]: 'west', [KeyCode.KEY_A]: 'west' } as Record<number, Facing>)[key];
    }
    private gamepadChange({gamepad}: EventGamepad): void {
        if (!gamepad.connected && this.arrivalPress?.deviceId === gamepad.deviceId) this.arrivalPress = undefined;
        if (!gamepad.connected && gamepad.deviceId === this.padId) {
            this.padKeys.forEach(k=>this.releaseDirection('pad-key.'+k,true));
            this.padKeys.clear(); this.padId = undefined;
        }
        if (!gamepad.connected && this.padId === undefined && typeof this.queuedStep?.source === 'string'
            && this.queuedStep.source.startsWith('pad-key.')) this.releaseDirection(this.queuedStep.source,true);
    }
    private padDirection(x: number, y: number, analog: boolean): KeyCode | undefined {
        const horizontal = x > 0 ? KeyCode.ARROW_RIGHT : KeyCode.ARROW_LEFT;
        const vertical = y > 0 ? KeyCode.ARROW_UP : KeyCode.ARROW_DOWN;
        const ax = Math.abs(x), ay = Math.abs(y);
        // Separate thumbstick press and release thresholds. Keep the chosen axis near a diagonal.
        if (analog) {
            if (this.padKeys.has(horizontal) && ax >= .4 && ax + .12 >= ay) return horizontal;
            if (this.padKeys.has(vertical) && ay >= .4 && ay + .12 >= ax) return vertical;
        }
        if (Math.max(ax,ay) >= .55) return ax > ay ? horizontal : vertical;
        return undefined;
    }
    private gamepadInput({gamepad}: EventGamepad): void {
        if (!gamepad.connected || (this.padId !== undefined && this.padId !== gamepad.deviceId)) return;
        const pad = gamepad.dpad.getValue();
        const analog = !pad.x && !pad.y;
        const {x,y} = analog ? gamepad.leftStick.getValue() : pad;
        const next = new Set<KeyCode>();
        const direction = this.padDirection(x,y,analog);
        if (direction !== undefined) next.add(direction);
        if (gamepad.buttonSouth.getValue() > .5) next.add(KeyCode.ENTER);
        if (gamepad.buttonEast.getValue() > .5) next.add(KeyCode.ESCAPE);
        if (gamepad.buttonWest.getValue() > .5) next.add(KeyCode.KEY_E);
        if (gamepad.buttonNorth.getValue() > .5) next.add(KeyCode.KEY_V);
        if (gamepad.buttonL1.getValue() > .5) next.add(KeyCode.PAGE_UP);
        if (gamepad.buttonR1.getValue() > .5) next.add(KeyCode.PAGE_DOWN);
        if (gamepad.buttonStart.getValue() > .5) next.add(KeyCode.SPACE);
        // A new button supersedes a pending confirm tap in the same sample. Cancel wins a tie.
        const pressed = [...next].filter(k=>!this.padKeys.has(k));
        const key = pressed.includes(KeyCode.ESCAPE) ? KeyCode.ESCAPE : pressed.find(k=>k!==direction) ?? pressed[0];
        if (key!==undefined) this.continuousTap = undefined;
        this.padKeys.forEach(k=>{
            if (next.has(k)) return;
            const superseded = key!==undefined && (k===KeyCode.ENTER || k===KeyCode.KEY_E);
            this.releaseDirection('pad-key.'+k,superseded);
        });
        if (key !== undefined) this.handleKey(key,'pad-key.'+key,gamepad.deviceId);
        this.padKeys = next;
        this.padId = next.size ? gamepad.deviceId : undefined;
    }
    private keyDown(event: EventKeyboard): void {
        const k = event.keyCode;
        if (this.held.has(k)) return;
        this.held.add(k);
        this.handleKey(k,k);
    }
    private cursorScope(): Node | string | undefined {
        if (this.loading || this.frame?.scene.busy) return;
        return this.frame?.snapshot.battle ? this.battleView?.cursorScope : this.panel.cursorScope;
    }
    private moveCursor(facing: Facing, repeat = false): void {
        if (this.frame?.snapshot.battle) this.battleView?.keyboard(facing);
        else if (this.panel.readingMap) this.panel.moveMapCursor(facing==='east' ? 1 : facing==='west' ? -1 : 0,
            facing==='south' ? 1 : facing==='north' ? -1 : 0,repeat);
        else if (facing === 'east' || facing === 'west') this.panel.horizontal(facing === 'east' ? 1 : -1);
        else this.panel.moveFocus(facing === 'south' ? 1 : -1);
    }
    private pressCursor(source: string | KeyCode, facing: Facing): void {
        const scope = this.cursorScope();
        if (scope) this.cursorHold = { source, facing, scope, remaining: CURSOR_DELAY };
        this.moveCursor(facing);
    }
    private repeatCursor(delta: number): void {
        const hold = this.cursorHold;
        if (!hold) return;
        if (hold.scope !== this.cursorScope()) { this.cursorHold = undefined; return; }
        hold.remaining -= delta;
        if (hold.remaining > 1e-6) return;
        hold.remaining += CURSOR_INTERVAL;
        this.moveCursor(hold.facing,true);
    }
    private handleKey(k: KeyCode, source: string | KeyCode, deviceId?: number): void {
        this.continuousTap = undefined;
        this.cursorHold = undefined;
        // A newer press wins if the scene completed between the last render and this input.
        if (!this.frame?.scene.busy) this.arrivalPress = undefined;
        const direction = this.direction(k);
        const confirm = k === KeyCode.ENTER || k === KeyCode.KEY_E || k === KeyCode.KEY_Z;
        const cancel = k === KeyCode.ESCAPE || k === KeyCode.KEY_X;
        if (this.opening) {
            if (confirm || cancel || k===KeyCode.SPACE) this.openingKey(!cancel);
            return;
        }
        if (this.frame?.snapshot.battle) {
            if (k >= KeyCode.DIGIT_1 && k <= KeyCode.DIGIT_6) this.battleView?.keyboard(k-KeyCode.DIGIT_1);
            else if (confirm) this.battleView?.pressConfirm(source);
            else if (cancel) this.battleView?.keyboard('back');
            else if (k === KeyCode.SPACE) this.battleView?.keyboard('skip');
            else if (k===KeyCode.KEY_M || (k===KeyCode.KEY_V && deviceId!==undefined)) this.battleView?.keyboard('intel');
            else if (k === KeyCode.PAGE_UP || k === KeyCode.PAGE_DOWN) this.battleView?.keyboard(k===KeyCode.PAGE_UP ? 'pageUp' : 'pageDown');
            else if (direction) this.pressCursor(source,direction);
            return;
        }
        if (this.panel.interactionActive) {
            if (confirm) { this.panel.advanceInteraction(); return; }
            if (cancel) { this.panel.cancelInteraction(); return; }
            if ((k===KeyCode.KEY_M || k===KeyCode.SPACE) && this.fieldReady() && this.panel.openReportMap()) return;
            if (this.panel.dialogueActive) return;
        }
        if (this.panel.active) {
            if (this.panel.enteringName) {
                // A focused EditBox owns text, compositions, and its editing-return event.
                if (k === KeyCode.ESCAPE) this.panel.back();
                else if (this.panel.typing) return;
                else if (cancel) this.panel.back();
                else if (direction) this.pressCursor(source,direction);
                else if (k === KeyCode.PAGE_UP || k === KeyCode.PAGE_DOWN) this.panel.turn(k === KeyCode.PAGE_UP ? -1 : 1);
                else if (k === KeyCode.SPACE) this.panel.submitEntry();
                else if (k === KeyCode.BACKSPACE || (k===KeyCode.KEY_E && typeof source==='string')) this.panel.eraseEntry();
                else if (k === KeyCode.ENTER || k === KeyCode.KEY_Z) this.panel.confirm();
                return;
            }
            if (k===KeyCode.KEY_M && this.panel.showingFieldCommands) this.panel.choose(7);
            else if (cancel || (k===KeyCode.KEY_M && this.panel.surveyingReport)) this.panel.back();
            else if (this.panel.surveying && k===KeyCode.SPACE) this.panel.toggleMapCursor();
            else if (!this.titleOpen && (k === KeyCode.KEY_Q || (k === KeyCode.KEY_M && this.panel.surveying)
                || (k === KeyCode.KEY_T && this.statusOpen))) this.closeFieldShortcut();
            else if (confirm) this.panel.confirm();
            else if (k === KeyCode.PAGE_UP || k === KeyCode.PAGE_DOWN) this.panel.turn(k === KeyCode.PAGE_UP ? -1 : 1);
            else if (direction) this.pressCursor(source,direction);
            else if (k === KeyCode.DIGIT_0 && this.panel.numberedSlots === 10) this.panel.choose(9);
            else if (k >= KeyCode.DIGIT_1 && k <= KeyCode.DIGIT_9 && k < KeyCode.DIGIT_1 + this.panel.numberedSlots) this.panel.choose(k-KeyCode.DIGIT_1);
            if (!this.panel.active) this.updateControlVisibility();
            return;
        }
        if (k === KeyCode.KEY_R) { void this.retry(); return; }
        const shortcut = k === KeyCode.KEY_Q || k === KeyCode.ENTER || k === KeyCode.KEY_Z || k === KeyCode.KEY_I
            || k === KeyCode.KEY_M || k === KeyCode.KEY_J || k === KeyCode.KEY_T;
        const fieldKey = direction || shortcut || k === KeyCode.KEY_E || k === KeyCode.KEY_V;
        if (this.fieldRoute.status && (fieldKey || cancel)) this.fieldRoute.cancel();
        if (!this.canExplore()) {
            // Only the committed destination accepts new intent. Departure, loading and key repeats stay inert.
            const frame = this.frame;
            if (cancel) this.arrivalPress = undefined;
            else if (fieldKey && frame?.snapshot.flags.R01_HUNTER_START && frame.scene.passage?.phase === 'arrival'
                && !frame.snapshot.pending && !frame.scene.blocked && !this.loading && !this.titleOpen) {
                this.arrivalPress = {key:k,source,deviceId,mapId:frame.scene.passage.mapId,sequence:frame.snapshot.commandSequence};
            }
            return;
        }
        if (direction) this.holdDirection(source,direction);
        if (k === KeyCode.KEY_E) this.interact();
        if (k === KeyCode.KEY_V) this.toggleMode();
        if (cancel && this.controlsExpanded) this.toggleControls();
        if (shortcut) this.fieldShortcut(k);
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
        this.continuousTap = undefined;
        this.fieldRoute.cancel();
        const previous = this.directionHolds[this.directionHolds.length-1];
        const press: DirectionHold = {source,facing};
        this.directionHolds = this.directionHolds.filter(h => h.source !== source);
        this.directionHolds.push(press);
        if (previous?.facing === facing) return;
        const s = this.frame?.snapshot;
        if (!s) return;
        const hero = s.ecs.entities.find(e=>e.components.identity?.persistentId === HERO)!.components;
        this.queuedStep = undefined;
        if (s.flags.R01_HUNTER_START) {
            this.heldSeconds = 0;
            this.gridBlock = undefined;
            if (hero.position!.facing === facing) {
                // Keep one deliberate tap during the current stride, even if released before it ends.
                if (this.stepWait > 0) this.queuedStep = press;
                else this.stepCell(facing,press);
                return;
            }
            if (this.stepWait > 0) press.turning = 'corner';
            else if (!previous) press.turning = 'standing';
        } else if (!previous && hero.position!.facing === facing) {
            // The prologue retains continuous travel on a hold. Only a clean tap
            // along the existing heading should advance a single cell on release.
            this.continuousTap = press;
        }
        this.send({type:'Face',direction:facing});
    }
    private stepCell(direction: Facing, press?: DirectionHold, overrun = 0): void {
        this.queuedStep = undefined;
        const result = this.send({type:'Move',direction});
        if (result?.events.some(event => event.type === 'Moved')) {
            // The Moved listener starts the next stride. Only carry time across adjacent steps.
            this.stepWait = Math.max(0,this.stepWait - overrun);
        } else if (result?.retry === 'world-chunk-loading') {
            this.queuedStep = press;
        } else if (result) {
            // Wall feedback should delay retries of the held direction without delaying a new one.
            this.gridBlock = { facing:direction, seconds:BLOCKED_GRID_RETRY_SECONDS };
        }
    }
    private releaseDirection(source:string|KeyCode, canceled = false): void {
        if (this.frame?.snapshot.battle) this.battleView?.releaseConfirm(source,canceled);
        if (this.cursorHold?.source === source) this.cursorHold = undefined;
        if (canceled && this.queuedStep?.source === source) this.queuedStep = undefined;
        const tap = this.continuousTap?.source===source ? this.continuousTap : undefined;
        if (tap) this.continuousTap = undefined;
        this.directionHolds = this.directionHolds.filter(h => h.source !== source);
        if (!this.directionHolds.length) {
            if (tap && !canceled && this.heldSeconds<=DIRECTION_TAP_SECONDS && this.canExplore())
                this.stepCell(tap.facing,tap);
            this.heldSeconds = 0;
            this.gridBlock = undefined;
            if (this.waitingForChunk && !this.queuedStep) {
                this.waitingForChunk = false;
                this.refresh();
            }
        }
    }
    private keyUp(event: EventKeyboard): void { this.held.delete(event.keyCode); this.releaseDirection(event.keyCode); }
    private clearKeys(): void {
        this.continuousTap = undefined;
        this.contact=undefined;
        this.arrivalPress = undefined;
        this.cursorHold = undefined;
        this.queuedStep = undefined;
        this.gridBlock = undefined;
        this.directionHolds = [];
        this.padTouches.clear();
        this.heldSeconds = 0;
        this.waitingForChunk = false;
        this.collision = '';
    }
    private suspendInput():void {
        this.opening?.sequence.pause(true);
        this.opening?.scene.pause(true);
        this.releaseInput();
    }
    private resumeInput():void {
        const opening=this.opening;
        if (!opening) return;
        opening.sequence.pause(false);
        opening.scene.pause(opening.sequence.stopped);
    }
    private releaseInput(): void {
        this.fieldRoute.cancel();
        this.battleView?.releaseInput();
        this.held.clear(); this.padKeys.clear(); this.padId = undefined;
        this.clearKeys();
    }
    private send(command: PlayerCommand) {
        if (!this.canExplore()) return;
        this.fieldRoute.cancel();
        const result = AppContext.application!.send(command);
        const waiting = result.retry === 'world-chunk-loading';
        const waitingChanged = waiting !== this.waitingForChunk;
        this.waitingForChunk = waiting;
        if (result.ferryQuote && (command.type==='Move' || command.type==='Step')) {
            const {fare,balance,mode,destination}=result.ferryQuote;
            const price=fare ? fare+' G' : '返程免费';
            const ticket=mode==='drive' ? '车票' : '人票';
            const cancel=()=>{ this.panel.close(); this.clearKeys(); this.refresh(); };
            const board=()=>{
                cancel();
                this.send({...command,ferryFare:fare});
            };
            this.clearKeys();
            this.collision='';
            this.panel.show('盐渡轮船　往'+destination,ticket+'　'+price+'　持有 '+balance+' G\n'+
                (balance<fare?'钱不够。东边的盐滩可以绕行。':mode==='drive'?'连人带车一起渡河。':'步行登船，停在岸边的车留在原地。'),
                [{label:fare?'买票上船':'上船',enabled:balance>=fare,select:board},{label:'暂不乘船',select:cancel}],
                false,'',{back:cancel,sheet:true,initialIndex:balance>=fare?0:1});
            this.updateControlVisibility();
            return result;
        }
        if (!result.ok && !waiting) {
            this.playEffect('deny');
            this.collision = ''; this.message = result.error || '命令失败';
            this.showFieldHint(this.message); this.refresh();
        }
        else if (waitingChanged) this.refresh();
        return result;
    }
    private toggleMode(back?: () => void): void {
        if (!this.canExplore() || !this.assets) return;
        this.clearKeys();
        this.fieldRoute.cancel();
        const s = this.frame!.snapshot, map = this.assets.content.maps[s.map.mapId];
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        if (hero.driver!.mode === 'drive') {
            this.send({type:'ChangeTravelMode', mode:'walk'});
            return;
        }
        const choices = boardingVehicles(s,map);
        const board = (choice?: typeof choices[number]) => {
            if (choice && !choice.linked) this.send({type:'Expedition',action:'board',vehicleId:choice.id});
            else this.send({type:'ChangeTravelMode',mode:'drive'});
        };
        // Keep the normal travel command's reason when the shortcut has no valid vehicle.
        if (choices.length < 2) { board(choices[0]); return; }
        this.playEffect('confirm');
        const sides = {north:'北侧', south:'南侧', east:'东侧', west:'西侧', here:'脚下'};
        const options = choices.map(choice => {
            const car = choice.vehicle;
            const state = [choice.linked ? '当前战车' : '',car.rental ? '租借' : '自有',tankDriveReady(car) ? '' : '行驶部件需修复'].filter(Boolean);
            const ammo = car.mainGun ? car.ammo+'/'+vehicleAmmoCapacity(car)+' 发' : '未装备';
            return {label:sides[choice.side]+'　'+vehicleName(car), detail:state.join('　')+'\nSP　'+car.sp+'/'+car.maxSp+'　主炮　'+ammo
                    +'\n'+fieldMountedFirepower(car,hero.actor!),
                actionSound:true, select:()=>{ this.panel.close(); board(choice); }};
        });
        this.panel.show('选择战车','要驾驶哪一辆？',options,false,'',{counter:true,back});
        this.updateControlVisibility();
    }
    private interact(back?: () => void, action?: 'talk' | 'inspect', siteId?: string): void {
        this.continuousTap = undefined;
        if (this.panel.interactionActive) { this.panel.advanceInteraction(); return; }
        if (!this.fieldReady() || !this.assets || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.collision = '';
        const frame = this.frame!;
        const targets=fieldTargets(this.assets.content.maps[frame.snapshot.map.mapId],frame);
        const target=siteId ? targets.inspections.find(row=>row.site.id===siteId)?.site : targets[action ?? 'primary'];
        // Grid inspection stops on the chosen tile. The prologue allows searching while walking.
        if (target || frame.snapshot.flags.R01_HUNTER_START) this.clearKeys();
        if (!siteId && target===targets.inspect && targets.inspections.length>1) {
            const close=()=>{this.panel.close();this.clearKeys();this.refresh();};
            const options=targets.inspections.map(({site,label,detail})=>({
                label,detail,actionSound:!!fieldContainer(site) || !!site.buried || !back,
                select:()=>{
                    if (!this.panel.active || this.panel.interactionActive ||
                        this.frame?.snapshot.commandSequence!==frame.snapshot.commandSequence) return;
                    this.panel.close();
                    this.interact(back,'inspect',site.id);
                },
            }));
            this.panel.show('调查哪里？','',options,false,'',{back:back ?? close,sheet:true});
            return;
        }
        if (!target) {
            if (action === 'inspect') this.panel.close();
            if (!back || action !== 'inspect') this.playEffect('deny');
            this.message = action === 'talk' ? '前方没有可以交谈的人。' : action === 'inspect' ? '调查了前方和脚下，什么也没发现。'
                : '请面向要交谈的人或调查的位置。';
            this.showFieldHint(this.message,2);
            this.refresh();
            return;
        }
        this.message = '';
        this.panel.close();
        const result = AppContext.application!.send({type:'Interact',objectId:target.id});
        const paid = result.events.some(event=>event.data.claimPaid===true);
        if (paid) this.playEffect('payout');
        else if (result.ok && result.events.some(event=>event.data.received===true)) this.playEffect('item');
        else if (result.ok && result.events.some(event=>event.data.operated===true)) this.playEffect('door');
        else if ((!back || fieldContainer(target) || target.buried) && !result.events.some(event => event.data.opened === true))
            this.playEffect(result.ok ? 'confirm' : 'deny');
        if (!result.ok) { this.message = result.error || '交互失败'; this.showFieldHint(this.message); this.refresh(); return; }
        if (!this.fieldReady()) return;
        if (mapEffectFlags[target.id]) return;
        if (this.panel.interactionActive) {
            const acquired = result.events.find(e=>e.type === 'Story' && typeof e.data.vehicleId === 'string')?.data.vehicleId;
            if (typeof acquired === 'string' && this.frame!.snapshot.flags.R01_HUNTER_START) {
                const showObjective = () => {
                    this.panel.close(); this.showFieldHint(chapterObjective(this.frame!.snapshot)); this.refresh();
                };
                this.panel.afterInteraction(()=>this.nameAcquiredVehicle(acquired,showObjective),showObjective);
                return;
            }
            const presentation = result.events.find(event => event.presentation)?.presentation;
            const line = presentation?.lines[0];
            const snapshot = this.frame!.snapshot, map = this.assets.content.maps[snapshot.map.mapId];
            if (result.events.some(e=>e.data.waitingSupply===true)) {
                this.panel.afterInteraction(()=>this.waitingSupply(target.id,back),back);
                return;
            }
            const pending = result.events.find(e=>e.data.waitingItem)?.data;
            const waiting = pending?.waitingItem;
            const chestOwner = target.fieldAction==='chest' && typeof pending?.waitingOwner==='string' ? pending.waitingOwner : undefined;
            if (typeof waiting === 'string' && (chestOwner || targets.talk?.id === target.id)) {
                this.panel.afterInteraction(()=>this.waitingGift(target.id,waiting,back,chestOwner),back);
                return;
            }
            if (presentation?.lines.length === 1 && line?.kind === 'speech') {
                const menu = counterMenu(snapshot,map,target,'root',map.parentTownId ? this.assets.content.maps[map.parentTownId] : undefined,this.assets.content.maps);
                if (menu) {
                    this.panel.dismissInteraction(false);
                    this.serviceMenu(target.id,back,{greeting:line},menu);
                    return;
                }
            }
            if (result.events.some(event=>event.data.operated===true) || ((target.buried || fieldContainer(target)) && snapshot.flags[target.flag ?? target.id])) {
                const foundSketch = target.id===SANDLARK_SKETCH_CHEST && result.events.some(e=>e.data.opened===true)
                    && !snapshot.flags['salvage.r01.sandlark'];
                const resume = () => {
                    this.panel.close();
                    this.clearKeys();
                    if (foundSketch) this.showFieldHint('手绘图已抄入手记　战车名册 → 02 沙脊',5);
                    this.refresh();
                };
                this.panel.afterInteraction(resume,resume);
                return;
            }
            this.panel.afterInteraction(() => this.serviceMenu(target.id,back),back);
            return;
        }
        this.serviceMenu(target.id,back);
    }
    private waitingSupply(id:string,back?:()=>void):void {
        const frame=this.frame;
        if (!frame || !this.fieldReady()) return;
        const s=frame.snapshot, map=this.assets.content.maps[s.map.mapId];
        const site=fieldTargets(map,frame).inspections.find(row=>row.site.id===id)?.site;
        const leave=back ?? (()=>this.panel.close());
        const plan=site && pendingSupply(s,site);
        if (!plan) {leave();return;}
        const {blocked,name,locked}=plan;
        const anchor=this.conversationAnchor(id);
        const options:FieldOption[]=[];
        let text=name+'　空位足够。';
        if (locked) text='领队需要带上'+locked+'才能打开。';
        else if (blocked) {
            const vehicle=blocked.owner!==HERO;
            const near=!vehicle || inventoryHolders(s,map).some(h=>h.id===blocked.owner);
            text=name+'　'+blocked.full+'还差'+blocked.missing+'格。'+(near?'按 X 从库存返回。':'请回到战车旁整理。');
            if (near) options.push({label:vehicle?'整理车载道具':'整理背包',detail:'使用或转交物品后再取',select:()=>
                this.inventoryList(()=>this.waitingSupply(id,back),blocked.owner,anchor)});
        } else options.push({label:site.buried ? '挖出物资' : '取出补给',detail:name,actionSound:true,select:()=>{
            this.panel.close();this.interact(back,'inspect',id);
        }});
        options.push({label:'稍后再取',detail:'物品留在原处',select:leave});
        this.panel.show('待领取　'+site.label,text,options,false,'',{back:leave,sheet:true,anchor});
    }
    private waitingGift(id: string, item: string, back?: () => void, chestOwner?: string): void {
        const frame = this.frame;
        if (!frame || !this.fieldReady()) return;
        const s = frame.snapshot, map = this.assets.content.maps[s.map.mapId];
        const leave = back ?? (()=>this.panel.close());
        const targets = fieldTargets(map,frame);
        if (chestOwner ? s.flags[id] || !targets.inspections.some(row=>row.site.id===id) : targets.talk?.id !== id) { leave(); return; }
        const anchor=this.conversationAnchor(id);
        const owner = chestOwner ?? HERO;
        const items = s.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!.items;
        const space = inventoryHasSpace(items,owner,item);
        const name = item==='item.fc.b6' ? '库门钥匙' : chapterItems[item].name;
        const vehicle = isVehicleCargo(item);
        const bin = vehicle ? '车载道具栏' : '领队的道具包';
        const later: FieldOption = {label:'稍后再取',detail:'东西留在原处',select:leave};
        if (vehicle && !inventoryHolders(s,map).some(h=>h.id===owner)) {
            this.panel.show('待领取　'+name,'车载道具栏已满。回到战车旁整理后，再来调查。',[later],false,'',{back:leave,sheet:true,anchor});
            return;
        }
        // Replay the exact interaction so all distance, capacity and one-time grant checks still apply.
        const receive: FieldOption = {label:(chestOwner ? '取出' : '领取')+name,detail:'放进'+bin,actionSound:true,select:()=>{
            this.panel.close();
            if (chestOwner) { this.interact(back,'inspect',id); return; }
            this.interact(back,'talk');
            this.panel.skipRepeatedGreeting(id);
        }};
        const sort: FieldOption = {label:vehicle ? '整理车载道具' : '整理背包',detail:'使用或转交一件道具',select:()=>
            this.inventoryList(()=>this.waitingGift(id,item,back,chestOwner),owner,anchor)};
        this.panel.show('待领取　'+name,bin+(space ? '已腾出空位。' : '已满。腾出一格后，按 X 回来领取。'),[
            space ? receive : sort,
            chestOwner ? later : {label:'继续交谈',detail:'稍后再领',select:()=>{this.panel.close();this.serviceMenu(id,back);}},
        ],false,'',{back:leave,sheet:true,anchor});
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
    private openMap(back?: () => void, focusSite?: string, trail?: MapTrail, parking=false): void {
        if (!this.fieldReady() || !this.assets || this.panel.dialogueActive || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        this.clearKeys(); const s = this.frame!.snapshot;
        // Explicit probe results keep their own focus. A saved direction is resolved anew after every crossing.
        const {maps,views}=this.assets.content;
        const route=trail ?? (!focusSite ? this.mapTrail : undefined);
        if (route && !focusSite) focusSite=trailWaypoint(maps,s,route)?.id;
        const home=!route && !focusSite ? homecomingWaypoint(maps,s) : undefined;
        this.panel.map(maps[s.map.mapId],s,views[s.map.mapId],back,focusSite ?? home,route && {
            active:!!this.mapTrail && this.mapTrail.hub===route.hub && this.mapTrail.target?.id===route.target?.id && this.mapTrail.witness===route.witness,
            label:route.hub ? '记住北线路线' : route.witness ? '记住找人路线' : route.notice ? '记住看榜路线' : '记住赏金路线',
            change:active=>{this.mapTrail=active ? route : undefined;},
        },parking || !!home);
    }
    private showVehicleRegister(): void {
        if (!this.assets || !this.frame) return;
        const rows=vehicleRegister(this.assets.content.maps,this.frame.snapshot);
        const options=rows.map(({label,detail,body,template,vehicle})=>({label,detail,select:()=>
            this.panel.showVehicle(label,body,template,vehicle,this.assets!,this.panel.menuBookmark())}));
        this.panel.show('战车名册','已登记　'+rows.filter(row=>row.owned).length+' / '+rows.length+'　选择车型查看位置或线索。',
            options,false,'',{back:this.panel.menuBookmark(),sheet:true});
    }
    private showEquipmentBook(back: () => void): void {
        const categories = equipmentBook().map(({name,rows})=>({
            label:name+'　'+rows.length, detail:'本章可取得 '+rows.filter(row=>row.available).length+' / '+rows.length+' 种',
            select:()=>{
                const parent=this.panel.menuBookmark();
                const options=rows.map(row=>({
                    label:row.name, detail:row.available ? row.detail : '仅供查阅　'+(row.detail===row.source ? '本章暂无获取途径' : row.detail),
                    select:()=>this.panel.show(row.name,row.detail===row.source
                        ? row.source : row.detail+'\n'+row.source,[],false,'',{back:this.panel.menuBookmark(),sheet:true}),
                }));
                this.panel.show(name,'',options,false,'',{back:parent,counter:true});
            },
        }));
        this.panel.show('装备与道具','',categories,false,'',{back,sheet:true});
    }
    private hubGuide(): FieldOption | undefined {
        if (!this.frame || !this.assets) return;
        const s=this.frame.snapshot, maps=this.assets.content.maps;
        const stops=hubRoutes(s.flags);
        if (!stops.length) return;
        return {label:'北线指路',detail:'选一件事，在地图上看路',select:()=>{
            const choices=stops.map(stop=>{
                const trail:MapTrail={hub:stop.id};
                const site=trailWaypoint(maps,s,trail);
                return {label:stop.label,detail:stop.step,enabled:!!site,
                    select:()=>this.openMap(this.panel.menuBookmark(),site?.id,trail)};
            });
            this.panel.show('北线指路','选一条路线，再在地图上记住它。',choices,false,'',{
                back:this.panel.menuBookmark(),counter:true,initialIndex:Math.max(0,stops.findIndex(row=>row.id===this.mapTrail?.hub)),
            });
        }};
    }
    private journal(back?: () => void): void {
        if (!this.fieldReady() || this.panel.dialogueActive || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        const s = this.frame!.snapshot;
        this.clearKeys();
        const map = this.assets!.content.maps[s.map.mapId];
        const collecting = hunterVehiclePending(s.flags);
        const stories = chapterSideStories(s);
        const active = stories.filter(story => !story.complete);
        const options: FieldOption[] = [
            {label:'调查线索',detail:stories.length ? active.length+' 件待办' : '暂无委托',select:()=>{
                const rows = [...active,...stories.filter(story => story.complete)];
                this.panel.show('调查线索',rows.length ? '选择一条线索，查看下一步或回顾结果。' : s.flags.R01_HUNTER_START ? chapterObjective(s) : '先找到回家的路。',rows.map(story=>({
                    label:story.title, detail:story.complete ? '已完成' : '调查中',
                    select:()=>this.panel.show(story.title,story.text,[],false,'',{back:this.panel.menuBookmark()}),
                })),false,'',{back:this.panel.menuBookmark()});
            }},
            {label:'赏金追踪',detail:'目标、出没地与领赏',select:()=>{
                const status = rivetjawStatus(s);
                const other = status==='before-home' ? '尚未取得通缉情报。'
                    : bountyLine('bounty.journal.'+(status==='wanted' && !s.flags.R01_BOUNTY_NOTICE ? 'unseen' : status));
                const rank = (id:string) => s.rewards[id]==='pending' ? 0 : s.rewards[id]==='claimed' ? 2 : 1;
                const tracked = fieldBounties.filter(b=>s.rewards[b.id] || fieldBountySeen(s.flags,b.id))
                    .sort((a,b)=>rank(a.id)-rank(b.id));
                if (!tracked.length && !s.flags.R01_BOUNTY_NOTICE && status!=='pending' && status!=='claimed') { this.panel.readPages('赏金追踪',[other],1,this.panel.menuBookmark()); return; }
                const locate = (site:ReturnType<typeof bountyWaypoint>,trail:MapTrail):FieldOption[]=>site
                    ? [{label:site.label,detail:site.detail,select:()=>this.openMap(this.panel.menuBookmark(),site.id,trail)}] : [];
                const maps=this.assets!.content.maps;
                const rows:FieldOption[] = tracked.map(b=>{
                    const reward=s.rewards[b.id];
                    const stage=reward==='claimed' ? '已领赏' : reward==='pending' ? '回锈河公会领赏' : b.areaName;
                    return {label:b.label,detail:b.payout+'G　'+stage,poster:{...bountyPoster(s,b),prompt:reward==='pending' ? '查看领奖地' : reward ? '查看口信' : '查看线索'},select:()=>{
                        const {line} = fieldBountyReport(s,b);
                        const actions = locate(bountyWaypoint(maps,s,b),{target:b});
                        actions.push({label:'查看口信',detail:line.speakerName,select:()=>{
                            this.panel.showInteraction({mapId:map.id,objectId:b.id,lines:[line]},this.panel.menuBookmark());
                        }});
                        actions.push(...locate(witnessWaypoint(maps,s,b),{target:b,witness:true}));
                        const text = b.payout+'G　'+stage+'\n'+(reward ? line.speakerName+'：'+line.text : b.hint);
                        this.panel.show(b.label,text,actions,false,'',{back:this.panel.menuBookmark()});
                    }};
                });
                const jaw = bountyPoster(s);
                const special:FieldOption = {label:jaw.name,detail:'回收场通缉',poster:{...jaw,prompt:'查阅手记'},
                    select:()=>this.panel.show(jaw.name,other,locate(bountyWaypoint(maps,s),{}),false,'',{back:this.panel.menuBookmark()})};
                if (status==='pending') rows.unshift(special); else rows.push(special);
                this.panel.show('赏金追踪','',rows,false,'',
                    {back:this.panel.menuBookmark(),counter:true,board:this.assets!});
            }},
            {label:'旅程回顾',detail:s.flags.R01_HUNTER_START ? '从锈河出发到现在' : '从研究所到现在',select:()=>this.panel.readPages('旅程回顾',
                journeyRecord(s).split('\n'),6,this.panel.menuBookmark())},
        ];
        const guide=this.hubGuide();
        if (guide) options.splice(1,0,guide);
        if (map.id === 'r01_world' || map.id === 'r01_town' || map.parentTownId === 'r01_town') {
            options.push({label:'沿路回家补给',select:()=>this.startFieldRoute('home')});
            if (collecting && s.ecs.entities.find(e=>e.components.identity?.persistentId === HERO)?.components.driver?.mode === 'walk')
                options.push({label:'沿旧路找回收工',detail:'自动步行，按方向键可中断',select:()=>this.startFieldRoute('recycler')});
            else if (s.flags.R01_HOME && !collecting) options.push({label:'出镇探索遇怪',select:()=>this.startFieldRoute('encounter')});
        }
        const last = this.battleView?.recentBattle;
        if (last) options.push({label:'上场战报',detail:last.title,
            select:()=>this.panel.show('上场战报　'+last.title,'',[],false,'',
                {back:this.panel.menuBookmark(),sheet:true,pages:last.journalPages})});
        options.push({label:'装备与道具',detail:'装备属性、道具用途和售价',select:()=>this.showEquipmentBook(this.panel.menuBookmark())});
        options.push({label:'战车名册',detail:'查看车体、取得线索和停车位置',select:()=>this.showVehicleRegister()});
        options.push({label:'讨伐记录',detail:'击破图鉴、赏金明细与金币目标',select:()=>this.adventureMenu(this.panel.menuBookmark())});
        options.push({label:'档案管理',detail:'使用两份独立的手动档案',select:()=>this.archiveMenu(this.panel.menuBookmark())});
        options.push({label:'模式',detail:'音乐、战斗动画与消息速度',select:()=>this.settingsMenu(this.panel.menuBookmark())});
        const current = chapterObjective(s);
        const lines = ['当前目标　'+current];
        if (guide) {
            const stop=hubRoutes(s.flags).find(row=>row.id===this.mapTrail?.hub);
            if (stop) lines.push(stop.label+'　'+stop.step);
            else lines.push('北线指路　选择要办的事，在地图上记住路线。');
        } else {
            const south = southRoadObjective(s);
            if (south && south !== current && !collecting) lines.push('南路　'+south);
            if (active.length) lines.push(active[0].title+'　'+active[0].text);
            if (collecting) lines.push('北岸旧路　从锈河南门出镇，沿巡逻主路往西北走。到厂外找回收工，不用进厂。');
            else if (s.flags.R01_HOME && !s.flags['cache.r01.fuel_shed']) lines.push('沿途补给　锈河镇东边，沿主路找废弃加油棚。');
            else if (s.flags['cache.r01.fuel_shed'] && !s.flags['cache.r01.service_shaft']) lines.push('送货单　松原南边，地库检修井。');
        }
        this.panel.show('旅行手记',lines.join('\n'),options,false,'',{back,columns:2,sheet:true});
    }
    private get menuSheet(): true | 'title' {
        return this.titleOpen ? 'title' : true;
    }
    private applyModeSettings(): void {
        const onSoundChange = (enabled: boolean) => this.updateSettings({sound:enabled});
        this.battleView?.setFieldMusicActive?.(!this.titleOpen);
        this.battleView?.setModePreferences?.(this.settings,onSoundChange,
            reducedMotion=>this.updateSettings({reducedMotion}),holdToFastForward=>this.updateSettings({holdToFastForward}));
    }
    private updateSettings(next: Partial<PlayerSettings>): void {
        this.settings = {...this.settings,...next};
        this.panel.setMessageSpeed(this.settings.messageSpeed);
        this.applyModeSettings();
        try { sys.localStorage.setItem(SETTINGS_KEY,JSON.stringify(this.settings)); }
        catch { this.message = '本次设置已生效，暂无法保存到设备。'; }
    }
    private settingsMenu(back?: () => void, keepPage = false): void {
        this.clearKeys();
        const current = this.settings;
        const nextSpeed = MESSAGE_SPEEDS[(MESSAGE_SPEEDS.findIndex(option=>option.rate === current.messageSpeed)+1)%MESSAGE_SPEEDS.length];
        const apply = (next: Partial<PlayerSettings>) => { this.updateSettings(next); this.settingsMenu(back,true); };
        this.panel.show('模式','',[
            {label:'消息速度',detail:MESSAGE_SPEEDS.find(option=>option.rate === current.messageSpeed)!.name,select:()=>apply({messageSpeed:nextSpeed.rate})},
            {label:'背景音乐',detail:current.music ? '开启' : '关闭',select:()=>apply({music:!current.music})},
            {label:'战斗动画',detail:current.animations ? '开启' : '关闭',select:()=>apply({animations:!current.animations})},
            {label:'操作与战斗音效',detail:current.sound ? '开启' : '关闭',select:()=>apply({sound:!current.sound})},
            {label:'战斗闪烁',detail:current.reducedMotion ? '关闭　遇敌渐暗' : '开启',select:()=>apply({reducedMotion:!current.reducedMotion})},
            {label:'脚步与履带声',detail:['关闭','轻声','标准'][current.travelVolume]+(!current.sound ? ' · 已静音' : ''),
                actionSound:true,select:()=>{
                    const travelVolume=current.travelVolume===2 ? 0 : current.travelVolume===1 ? 2 : 1;
                    apply({travelVolume});
                    if (!travelVolume) this.playEffect('cancel');
                    else {
                        const driver=this.frame?.snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components.driver;
                        this.playContact(!this.titleOpen && driver?.mode==='drive' ? 'treadA' : 'bootA');
                    }
                }},
            {label:'开场旁白',detail:current.narration ? '开启' : '关闭',select:()=>apply({narration:!current.narration})},
            {label:'长按快进',detail:current.holdToFastForward ? '开启　临时 4×' : '关闭　保持所选速度',
                select:()=>apply({holdToFastForward:!current.holdToFastForward})},
        ],keepPage,'',{sheet:this.menuSheet,sheetRows:8,back:()=>{ this.panel.close(); if (back) back(); else this.journal(); }});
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
        const records=monsterRecords(snapshot,this.assets!.content.maps), notices=adventureBounties(snapshot);
        const total=records.reduce((n,row)=>n+row.count,0);
        const summary=[...adventureSummary(snapshot), records.length ? '击倒 '+records.length+' 种　合计 '+total+' 只'
            : '战斗结算后，击倒的怪物会记入图鉴。','金币目标　'+goal];
        const options: FieldOption[] = [
            {label:'击破图鉴',enabled:records.length>0,select:()=>this.panel.show('击破图鉴','',records.map(monster=>({
                label:monster.name,monster,select:()=>this.panel.show(monster.name+'　作战笔记',monster.notes,[],false,'',
                    {back:this.panel.menuBookmark(),sheet:true}),
            })),false,'',{back:this.panel.menuBookmark(),counter:true,board:this.assets!,
                animateMonster:this.settings.animations && !this.settings.reducedMotion})},
            {label:'赏金明细',enabled:notices.length>0,select:()=>this.panel.readPages('赏金明细',notices.map(n=>
                (n.status==='pending'?'待领':'已领')+'　'+n.label+'　'+n.payout+' G'+(n.status==='pending'?'\n　'+n.collection:'')),
                3,this.panel.menuBookmark())},
            {label:'设定金币目标',select:()=>this.panel.goldGoal(town?.goldGoal,value=>{
                const amount=Number(value);
                return /^\d+$/.test(value) && amount > 0 && amount <= maxGoldGoal ? setGoal(amount) : '请输入 1 至 999999 G。';
            })},
            {label:'关闭金币提醒',enabled:!!town?.goldGoal,select:()=>{ setGoal(0); }},
        ];
        this.panel.show('讨伐记录',summary.join('\n'),options,false,notice,{back,sheet:true});
    }
    private startFieldRoute(kind: FieldRouteKind): void {
        const app = AppContext.application, assets = this.assets;
        if (!app || !assets || !this.fieldReady() || this.panel.dialogueActive) return;
        this.panel.close();
        this.panel.dismissInteraction(false);
        this.clearKeys();
        if (kind === 'recycler') this.showFieldHint('沿主路自动步行中，按方向键可中断。');
        void this.fieldRoute.run(kind,app,assets.content.maps,()=>this.panel.dialogueActive || this.panel.active || !!this.liftUntil).then(()=>{
            if (kind === 'recycler' && this.isValid && AppContext.application === app && this.canExplore()
                && fieldTargets(assets.content.maps[app.snapshot.map.mapId],app.currentUpdate).primary?.id === HUNTER_RECYCLER)
                this.showFieldHint('已到北岸厂外。按 Z 选择「交谈」，或按 E 找回收工验车。',6);
        }).catch(error => {
            if (!this.isValid || AppContext.application !== app) return;
            this.message = error instanceof Error ? error.message : String(error);
            this.showFieldHint(this.message); this.refresh();
        });
    }
    private showFieldHint(text: string, seconds = 3.5): void {
        this.hintLabel.string = text;
        this.hintSeconds = text ? seconds : 0;
    }
    private updateControlVisibility(): void {
        if (this.titleScreen) {
            const panelTop = this.titleOpen ? this.panel.titlePanelTop : undefined;
            this.titleScreen.root.active = panelTop !== undefined;
            if (panelTop !== undefined && this.viewport) this.titleScreen.layout(this.viewport,panelTop);
        }
        const visible = this.fieldReady() && !this.panel.active && !this.panel.interactionActive;
        const hunter = !!this.frame?.snapshot.flags.R01_HUNTER_START;
        const shortcuts = !hunter || this.controlsExpanded || !!this.frame?.scene.blocked || !!this.frame?.scene.lastError;
        this.commandBadge.active = visible && !shortcuts;
        this.locationBadge.active = visible && !shortcuts;
        // Header labels are siblings of the HUD. Disabling only their Label component
        // leaves invisible touch handlers over the title art and battle overlay.
        const showHeader = !this.titleOpen && !this.frame?.snapshot.battle && shortcuts
            && (!hunter || (!this.panel.active && !this.panel.interactionActive));
        if (this.headerPlate.active !== showHeader) {
            this.headerPlate.active = this.fieldTitle.node.active = showHeader;
            for (const label of Object.values(this.menus)) label.node.active = showHeader;
        }
        if (this.exploration) this.exploration.active = this.controlsExpanded && visible;
        this.hintPlate.active = visible && this.hintSeconds > 0;
        if (this.hintPlate.active && this.viewport) {
            const { map } = this.viewport;
            const lift = this.controlsExpanded ? CONTROL_HEIGHT+6 : 0;
            this.hintPlate.setPosition(map.x,map.y-map.height/2+40+lift);
        }
    }
    private toggleControls(): void {
        if (!this.fieldReady() || this.panel.dialogueActive) return;
        if (this.panel.active) this.panel.close();
        this.clearKeys();
        this.controlsExpanded = !this.controlsExpanded;
        this.playEffect(this.controlsExpanded ? 'confirm' : 'cancel');
        this.refresh();
    }
    private closeFieldShortcut(): void {
        this.panel.close();
        this.statusOpen = false;
        this.playEffect('cancel');
        this.updateControlVisibility();
    }
    // Direct field shortcuts bypass FieldPanel.choose, which supplies the sound for a menu selection.
    private fieldShortcut(key: KeyCode): void {
        if (key === KeyCode.KEY_T && this.panel.active && this.statusOpen) { this.closeFieldShortcut(); return; }
        if (!this.canExplore()) return;
        this.fieldRoute.cancel();
        switch (key) {
            case KeyCode.KEY_I: this.fieldMenu(); break;
            case KeyCode.KEY_M: this.openMap(); break;
            case KeyCode.KEY_J: this.journal(); break;
            case KeyCode.KEY_T: this.showStatus(); break;
            case KeyCode.KEY_Q: case KeyCode.ENTER: case KeyCode.KEY_Z: this.explorationMenu(); break;
            default: return;
        }
        if (this.panel.active) this.playEffect('confirm');
    }
    private statusFleet() {
        const {snapshot} = this.frame!;
        const activeId = activeVehicle(snapshot).identity!.persistentId;
        return snapshot.ecs.entities.flatMap(({components:{identity,vehicle}}) => {
            if (!identity || !vehicle || (identity.persistentId===TANK && !firstVehicleAvailable(snapshot.flags))) return [];
            return [{vehicle,templateId:identity.templateId,pilot:vehiclePilot(snapshot,identity.persistentId),active:identity.persistentId===activeId,label:vehicleName(vehicle)+(vehicle.rental ? '（租赁）' : '')}];
        });
    }
    private showVehicleStatus({vehicle,label,pilot,templateId}: ReturnType<GameBootstrap['statusFleet']>[number], back: () => void): void {
        const rows = (Object.keys(vehicleDataLabels) as VehicleDataKey[]).map(key => {
            const ammo = key==='mainGun' && vehicle.mainGun ? vehicle.ammo+'/'+vehicleAmmoCapacity(vehicle)
                : key==='special' && vehicle.special ? (vehicle.specialAmmo ?? 0)+'/'+vehicleSpecialAmmoCapacity(vehicle) : '';
            return vehicleDataLabels[key]+'　'+vehicleReading(vehicle,key)+(ammo ? '　'+ammo+' 发' : '');
        });
        rows.push('特种弹仓　'+specialShellCount(vehicle)+'/'+specialShellCapacity(vehicle)+' 发');
        const separator = vehicle.secondaryGun || vehicle.special ? '\n' : '　';
        rows.push(pilot.name+(pilot.seated ? '　' : '试驾　')+fieldMountedFirepower(vehicle,pilot.actor,pilot.role,separator));
        this.panel.showVehicle(label,rows.join('\n'),templateId,vehicle,this.assets!,back);
    }
    private showVehicleData(back: () => void): void {
        const car = activeVehicle(this.frame!.snapshot).vehicle!;
        this.panel.show('战车数据',vehicleName(car)+'　选择要查看的项目',(Object.keys(vehicleDataLabels) as VehicleDataKey[]).map(id => ({
            label:vehicleDataLabels[id],detail:vehicleReading(car,id),select:()=>this.compareVehicles(id,this.panel.menuBookmark()),
        })),false,'方向键选择　Z 查看　1–9、0 直选',{back,columns:2,sheet:true});
    }
    private compareVehicles(key: VehicleDataKey, back: () => void, measure = 0, selection?: FieldMenuSelection): void {
        const fleet = this.statusFleet(), initialIndex = Math.max(0,fleet.findIndex(row=>row.active));
        const parts = vehiclePartSlots.some(slot => slot === key);
        const adjacent = (by: number) => (vehicleMeasures.length+measure+by)%vehicleMeasures.length;
        const change = (by: number) => this.compareVehicles(key,back,adjacent(by),this.panel.menuSelection);
        const weapon = measure===2 && (key==='mainGun' || key==='secondaryGun' || key==='special') ? key : undefined;
        const heading = weapon ? '基础攻击 → 驾驶后攻击　空车显示试驾估值' : '';
        this.panel.show(vehicleDataLabels[key]+(parts ? ' · '+vehicleMeasures[measure] : ''),heading,fleet.map(row => {
            const stats = weapon && vehicleWeaponRating(row.vehicle,weapon,row.pilot);
            const detail = stats ? row.pilot.name+(row.pilot.seated ? '' : '试驾')+'　'+stats.base+' → '+(stats.reason ?? stats.attack)
                : vehicleReading(row.vehicle,key,measure);
            return {label:row.label,detail,select:()=>this.showVehicleStatus(row,this.panel.menuBookmark())};
        }),false,'',{back,selection,initialIndex,sheet:true,onHorizontal:parts ? change : undefined,
            readings:parts ? {previous:vehicleMeasures[adjacent(-1)],next:vehicleMeasures[adjacent(1)]} : undefined});
    }
    private showStatus(back?: () => void): void {
        if (!this.fieldReady() || this.panel.dialogueActive || (this.panel.active && !back)) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        this.clearKeys();
        const snapshot = this.frame!.snapshot;
        this.statusOpen = true;
        const objective = southRoadObjective(snapshot), current = chapterObjective(snapshot);
        const members = fieldPartyRows(snapshot,this.assets?.content.maps).map(row =>
            row.name+'　'+row.state+'　'+(row.icon === 'vehicle' ? 'SP' : 'HP')+' '+row.current+'/'+row.maximum+'　'+row.extra+(row.warning ? '　'+row.warning : ''));
        const body = ['当前目标　'+current, ...members,
            ...(!hunterVehiclePending(snapshot.flags) && objective && objective !== current ? ['南路　'+objective] : [])].join('\n');
        const close = () => { this.statusOpen = false; if (back) back(); else this.panel.close(); };
        const fleet = this.statusFleet();
        this.controlsExpanded = false;
        const options: FieldOption[] = [{label:'人物与装备',
            select:()=>this.panel.showMemberStatus(this.assets!,fieldMemberStatus(snapshot,this.assets!.content.maps),this.panel.menuBookmark())}];
        if (fleet.length) options.push({label:'战车数据',select:()=>this.showVehicleData(this.panel.menuBookmark())},...fleet.map(row=>({
            label:row.label,detail:vehicleReading(row.vehicle,'sp')+' SP',select:()=>this.showVehicleStatus(row,this.panel.menuBookmark()),
        })));
        this.panel.show('队伍状态',body,options,false,'',{back:close,sheet:true});
        this.updateControlVisibility();
    }
    private explorationMenu(focus?: number): void {
        if (!this.fieldReady() || !this.assets || this.panel.dialogueActive) return;
        this.fieldRoute.cancel();
        this.panel.dismissInteraction(false);
        this.clearKeys();
        const frame = this.frame!, s = frame.snapshot, map = this.assets.content.maps[s.map.mapId];
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const vehicle = activeVehicle(s), tank = vehicle.vehicle!;
        const hasTank = firstVehicleAvailable(s.flags) || s.ecs.entities.some(e=>e.components.vehicle && e.components.identity?.persistentId!==TANK);
        const driving = hero.driver!.mode === 'drive';
        const choices = driving ? [] : boardingVehicles(s,map);
        const canBoard = driving || choices.length > 0;
        const crewTravel = s.ecs.entities.some(e=>e.components.partyMember) && !!AppContext.application?.partyTravelChoices().length;
        const parking = !canBoard && (s.flags.R01_HUNTER_START || s.flags.R01_TRANSFER_OPEN || s.flags.R01_H07_BATTLE) ? parkingWaypoint(this.assets.content.maps,s) : undefined;
        const travelDetail = crewTravel ? '车队乘降　安排驾驶' : driving ? '下车　'+vehicleName(tank) : choices.length > 1 ? '选择战车　'+choices.length+' 辆'
            : choices.length ? '上车　'+vehicleName(choices[0].vehicle) : parking?.detail ?? (hasTank ? '靠近战车' : '尚未取得战车');
        const {primary, talk: person, inspect: site, inspections} = fieldTargets(map,frame);
        const personName = person && (chapterNpcProfile(map.id,person.id,map.parentTownId)?.name || chapterObjectLabel(s.flags,person));
        const back = () => this.explorationMenu(this.exploreFocus);
        const maps=this.assets.content.maps;
        const rows = fieldPartyRows(s,maps);
        const rescues=fieldRescueOrders(s,maps);
        const rescue=rescues.find(row=>row.ready) ?? rescues[0];
        const condition = rows.find(row=>row.corrosion);
        const remedy = preferredRemedy(fieldSupplyRows(s,map,maps));
        const itemHint = remedy?.usage==='revivePerson' ? '救起队员　'+remedy.name
            : remedy ? '解除酸蚀　'+remedy.name : condition ? '查看除酸所需道具' : '使用随身物品';
        const options: FieldOption[] = [
            { label:'交谈', detail:personName ? '交谈　'+personName : '面向人物', enabled:!!person, select:()=>this.interact(back,'talk') },
            { label:'调查', detail:inspections.length>1 ? '选择调查地点　'+inspections.length+' 处'
                : site?.buried ? driving ? '下车调查脚下' : '调查脚下'
                : site?.campMapId ? driving ? '请先下车进营' : '进入　'+site.label
                : site ? '调查　'+chapterObjectLabel(s.flags,site) : '调查前方和脚下', enabled:true,
                actionSound:inspections.length<=1 && !!site && (!!fieldContainer(site) || !!site.buried), select:()=>this.interact(back,'inspect') },
            { label:'乘降', detail:travelDetail, enabled:crewTravel || canBoard || !!parking, actionSound:canBoard && !crewTravel,
                select:()=>{ if (crewTravel) this.partyMenu(back,true);
                    else if (parking) this.openMap(back,parking.id,undefined,true);
                    else { this.panel.close(); this.toggleMode(back); } } },
            { label:'状态', detail:'查看人物与战车', select:()=>this.showStatus(back) },
            { label:'整备', detail:rescue ? rescue.ready ? '接回'+rescue.name : rescue.name+'　'+rescue.hint : '更换装备、分配行李', select:()=>this.fieldMenu(back) },
            { label:'道具', detail:itemHint, select:()=>this.fieldMenu(back,false,true) },
            { label:'炮弹', detail:'查看、补充或转交炮弹', enabled:hasTank, select:()=>this.ammunitionMenu(back) },
            { label:'地图', detail:fieldMapTitle(map), select:()=>this.openMap(back) },
            { label:'手记', detail:'任务与赏金线索', select:()=>this.journal(back) },
        ];
        const money = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!.money;
        const party = {assets:this.assets,rows,player:hero.position!,focus:primary?.resident ?? primary,
            trail:this.mapTrail && trailSummary(this.assets.content.maps,s,this.mapTrail)};
        options.forEach((option,index)=>{
            const select = option.select;
            option.select = () => { this.exploreFocus = index; select(); };
        });
        // Returning from a submenu wins over context. On a fresh open, two confirms act on what is in front.
        const previous = options[this.exploreFocus]?.enabled === false ? 3 : this.exploreFocus;
        const first = focus ?? (primary ? (primary === person ? 0 : 1) : !driving && (canBoard || crewTravel) ? 2 : remedy ? 5 : previous);
        this.panel.showCommands('field','探索菜单',options,`${money} G`,first,party);
        this.updateControlVisibility();
    }
    private ammunitionMenu(back: () => void, selectedId?: string, notice = '', focusId?: string): void {
        if (!this.fieldReady() || !this.assets) return;
        const snapshot = this.frame!.snapshot, map = this.assets.content.maps[snapshot.map.mapId];
        const fleet = fieldAmmoFleet(snapshot,map);
        const selected = selectedId ? fleet.find(entry=>entry.id===selectedId) : fleet.length === 1 ? fleet[0] : undefined;
        if (!selected) {
            const options = fleet.map(({id,car,name,status}) => ({
                label:name+'　'+status,
                detail:(car.mainGun ? '主炮 '+car.ammo+'/'+vehicleAmmoCapacity(car) : '未装主炮')
                    +'　特种弹 '+specialShellCount(car)+'/'+specialShellCapacity(car),
                select:()=>this.ammunitionMenu(back,id),
            }));
            this.panel.show('战车炮弹','选择要查看或补充弹药的战车。',options,false,notice,
                {back,sheet:true,initialIndex:Math.max(0,fleet.findIndex(entry=>entry.id===focusId))});
            return;
        }
        const {id,car} = selected;
        const leave = fleet.length === 1 ? back : () => this.ammunitionMenu(back,undefined,'',id);
        const refresh = (text = '') => this.ammunitionMenu(back,id,text);
        const main = car.mainGun ? (chapterItems[car.mainGun]?.name || '主炮')+'　'+car.ammo+'/'+vehicleAmmoCapacity(car)+' 发' : '主炮　未装备';
        const special = car.special ? (car.specialAmmo || 0)+'/'+vehicleSpecialAmmoCapacity(car)+' 发' : '未装备';
        const body = [
            vehicleName(car)+'　'+main, 'S-E　'+special+(car.camouflageSteps ? '　迷彩 '+car.camouflageSteps+' 步' : ''),
            '特种弹仓　'+specialShellCount(car)+'/'+specialShellCapacity(car)+' 发',
            chapterSpecialShells.map(shell => shell.name+' '+(car.loadedShells?.[shell.id] ?? 0)).join(' · '),
        ];
        const options: FieldOption[] = [];
        const available = fieldSupplyRows(snapshot,map).filter(row=>row.usage==='restoreMainAmmo');
        for (const row of available) {
            const target = row.targets.find(t=>t.id===id);
            if (!target || !car.mainGun) continue;
            options.push({label:row.name+' ×'+row.count,detail:row.ownerName+'　'+target.detail,enabled:target.enabled,actionSound:true,
                select:()=>this.useFieldSupply({...row,targets:[target]},leave,refresh)});
        }
        if (!selected.local) body.push('战车不在身边。靠近后可补弹。');
        else if (!notice && !options.length && car.mainGun && car.ammo<vehicleAmmoCapacity(car))
            body.push('没有备用炮弹箱，可去战车店补弹。');
        const others = fleet.filter(other=>other.id!==id && other.local && !other.car.rental);
        if (selected.local && !car.rental && others.length) {
            options.push({label:'转交炮弹',detail:others.length===1 ? '交给'+others[0].name : '选择另一辆自有战车',
                select:()=>this.ammoRecipient(selected,others,refresh)});
        } else if (car.rental) body.push('租赁战车不能转交弹药。');
        if (specialShellCount(car)) options.push({label:'特种弹说明',detail:'查看装填的弹种与效果',select:()=>{
            const shells = chapterSpecialShells.filter(shell=>car.loadedShells?.[shell.id]);
            this.panel.show('特种弹说明','战斗时从「炮弹」中选用。每次消耗一发特种弹，主炮弹不减少。',
                shells.map(shell=>({label:shell.name+' ×'+car.loadedShells![shell.id],detail:shell.detail,select:()=>refresh()})),
                false,'',{back:this.panel.menuBookmark(),counter:true});
        }});
        this.panel.show('战车炮弹',body.join('\n'),options,false,notice,{back:leave,sheet:true});
    }
    private ammoRecipient(from: FieldAmmoCar, others: FieldAmmoCar[], refresh: (notice?: string) => void): void {
        if (others.length === 1) { this.ammoTypes(from,others[0],this.panel.menuBookmark(),refresh); return; }
        this.panel.show('交给哪辆战车',from.name+'　选择接收弹药的战车。',others.map(to=>({
            label:to.name,detail:'主炮 '+to.car.ammo+'/'+vehicleAmmoCapacity(to.car)+'　特种弹 '+specialShellCount(to.car)+'/'+specialShellCapacity(to.car),
            select:()=>this.ammoTypes(from,to,this.panel.menuBookmark(),refresh),
        })),false,'',{back:this.panel.menuBookmark(),sheet:true});
    }
    private ammoTypes(from: FieldAmmoCar, to: FieldAmmoCar, back: () => void, refresh: (notice?: string) => void): void {
        const types = [{id:'main',name:'主炮弹',detail:'主炮使用的普通炮弹。'},
            ...(from.car.special ? [{id:'special',name:'S-E 弹',detail:'供 S-E 武器使用。'}] : []),
            ...chapterSpecialShells.filter(shell=>from.car.loadedShells?.[shell.id])];
        const options = types.map(({id,name,detail}): FieldOption=>{
            const plan = ammoTransferLimit(from.car,to.car,id);
            const label = name+' ×'+ammoCount(from.car,id);
            if ('error' in plan) return {label,detail:plan.error,enabled:false,select:()=>{}};
            return {label,detail:detail+'\n对方有 '+plan.target+' 发，最多可给 '+plan.max+' 发。',
                select:()=>this.ammoQuantity(from,to,id,refresh)};
        });
        this.panel.show('转交炮弹',from.name+' → '+to.name,options,false,'',{back,counter:true});
    }
    private ammoQuantity(from: FieldAmmoCar, to: FieldAmmoCar, ammoId: string, refresh: (notice?: string) => void): void {
        const plan = ammoTransferLimit(from.car,to.car,ammoId);
        if ('error' in plan) { refresh(plan.error); return; }
        const back = this.panel.menuBookmark();
        const give = (amount: number) => {
            const result = AppContext.application!.send({type:'Party',action:'transferAmmo',fromId:from.id,toId:to.id,ammoId,amount});
            const receipt = result.events.find(event=>event.data.partyAction==='transferAmmo')?.data.text;
            this.playEffect(result.ok ? 'heal' : 'deny');
            refresh(result.error || String(receipt || ''));
        };
        const adjust = (amount: number): void => {
            const step = (by: number) => adjust(Math.min(plan.max,Math.max(1,amount+by)));
            const rows: FieldOption[] = [{label:'确认转交',detail:plan.name+'　'+amount+' 发',actionSound:true,select:()=>give(amount)}];
            if (plan.max > 1) rows.push(
                {label:'减少一发',enabled:amount>1,select:()=>step(-1)},
                {label:'增加一发',enabled:amount<plan.max,select:()=>step(1)},
                {label:'最多',detail:plan.max+' 发',enabled:amount<plan.max,select:()=>adjust(plan.max)});
            this.panel.show('转交'+plan.name,
                from.name+'　'+plan.source+' → '+(plan.source-amount)+' 发\n'+to.name+'　'+plan.target+' → '+(plan.target+amount)+' 发',
                rows,false,plan.max>1 ? '← → 调整数量　Z 确认　X 返回' : 'Z 确认　X 返回',
                {back,sheet:true,onHorizontal:plan.max>1 ? step : undefined});
        };
        adjust(1);
    }
    private useFieldSupply(row: FieldSupplyRow, back: () => void, done: (notice: string, success: boolean) => void): void {
        const use = (targetId: string) => {
            const app = AppContext.application;
            if (!app || !this.fieldReady()) return;
            const result = app.send({type:'Party',action:'useItem',instanceId:row.instanceId,targetId});
            const text = result.events.find(event=>event.data.partyAction==='inventory')?.data.text;
            this.playEffect(result.ok ? 'heal' : 'deny');
            done(result.error || String(text || ''),result.ok);
        };
        if (row.targets.length === 1) { use(row.targets[0].id); return; }
        this.panel.show(row.name+'　给谁用',row.ownerName+' 持有 '+row.count+' 件　'+row.effect,
            row.targets.map(target=>({label:target.name,detail:target.detail,enabled:target.enabled,actionSound:true,select:()=>use(target.id)})),
            false,'',{back,sheet:true,initialIndex:Math.max(0,row.targets.findIndex(target=>target.enabled))});
    }
    private confirmArmor(option: ArmorOption, commit: () => void): void {
        const { fromSp, toSp } = option.change;
        const back = this.panel.menuBookmark();
        const manual = option.command.type === 'Equipment' && option.command.action === 'unloadArmor';
        const action = manual ? '' : option.command.type === 'Shop' ? '并购买安装' : '并安装';
        this.panel.show('确认卸甲',option.preview+'\n卸下的装甲不能回收。',[
            {label:'卸下 '+(fromSp-toSp)+' SP'+action,select:commit},
            {label:'取消',select:back},
        ],false,'',{back,sheet:true,initialIndex:1});
    }
    private selectEquipment(gear: ChapterAction, commit: (command: PlayerCommand) => void): void {
        const option = gear.armorOption;
        if (option) this.confirmArmor(option,()=>commit(option.command));
        else commit(gear.command);
    }
    private offerRecoveredGun(): void {
        const app = AppContext.application;
        if (!app || !this.assets || !this.fieldReady()) return;
        const s = app.snapshot, map = this.assets.content.maps[s.map.mapId];
        // The battle already placed the gun in cargo. Only an explicit selection may move that instance.
        const install = chapterActions(s,map).find(({command})=>command.type==='Equipment'
            && command.action==='equip' && command.instanceId===recovered20mmInstance);
        const vehicle = activeVehicle(s).vehicle!;
        const name = chapterItems[recovered20mm].name;
        const leave = (notice: string) => {
            this.panel.close();
            const directions=homecomingWaypoint(this.assets!.content.maps,app.snapshot)
                ? '路签记录仪已收好。按 M 找维修间，窄道前按 V 下车。'
                : '路签记录仪已收好，可在「地图」查看全图。';
            this.showFieldHint(notice+'\n'+directions,6);
            this.refresh();
        };
        const keep = () => leave(name+'已收好，可在「整备」中安装。');
        const body = [install?.armorOption?.preview || install?.preview || '副炮已放入战车库存。', '主炮余弹 '+vehicle.ammo+' 发'].join('\n');
        this.clearKeys();
        this.panel.show('战利品　'+name,body,[
            {label:install?.armorOption ? '卸甲后安装' : '当场安装',enabled:!!(install?.enabled || install?.armorOption),
                detail:vehicle.secondaryGun ? '旧副炮放回车内' : '装入副炮位',select:()=>{
                    if (install) this.selectEquipment(install,command=>{
                        const result = app.send(command);
                        if (!result.ok) { this.playEffect('deny'); leave(result.error || '未能安装，副炮已收好。'); return; }
                        leave('装好了！战斗中选「副炮」不消耗主炮弹。');
                    });
                }},
            {label:'先收好',detail:'稍后在「整备」里安装',select:keep},
        ],false,'',{back:keep,sheet:true});
    }
    private fieldUtility(row: FieldInventoryRow, ownerId: string, done: (notice?:string)=>void): FieldOption | undefined {
        const app = AppContext.application;
        if (!app) return;
        const {templateId:id,instanceId} = row;
        const snapshot = app.snapshot;
        const driver = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)!.components.driver!;
        const inventory = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!;
        if (id===shortwaveTuner) return {label:'查看接线',detail:'随车参战，预警锁车',select:()=>{
            const back=this.panel.menuBookmark();
            this.panel.show(row.name,'装在参战车辆上，全队都能收到锁车预警。\n被点名的车选「辅助 → 防御」，其余车可开火。\n自动作战会替被锁的驾驶员防御。',[
                {label:'返回',select:back},
            ],false,'',{back,sheet:true});
        }};
        if (id===rescueLine.id && this.assets) {
            const choices=rescueLineTargets(snapshot,this.assets.content.maps[snapshot.map.mapId]);
            const reason=driver.vehicleId!==ownerId ? '请先驾驶装有救援索的战车。' : choices.reason;
            return {label:'拉回战车',enabled:!reason,detail:reason || '选一辆失去动力的自有车',select:()=>{
                const back=this.panel.menuBookmark();
                const options:FieldOption[]=choices.targets.map(target=>({
                    label:target.name,detail:target.detail,enabled:!!target.pull,
                    select:()=>{
                        if (!target.pull) return;
                        const returnToList=this.panel.menuBookmark();
                        this.panel.show('拉回'+target.name,target.detail+'。\n保留车损与弹药，救援索可重复用。',[
                            {label:'确认挂接',actionSound:true,select:()=>{
                                const result=app.send({type:'Expedition',action:'winch',vehicleId:target.id,sourceId:ownerId});
                                this.playEffect(result.ok?'board':'deny');
                                const text=result.events.find(e=>e.type==='Interaction')?.data.text;
                                done(result.error || String(text || ''));
                                this.refresh();
                            }},
                            {label:'取消',select:returnToList},
                        ],false,'',{back:returnToList,sheet:true});
                    },
                }));
                this.panel.show(row.name,'选择要拉回的车　索长 '+rescueLine.range+' 格',[
                    ...options,{label:'返回',select:back},
                ],false,'',{back,sheet:true});
            }};
        }
        if (id==='item.fc.a0') {
            const site = this.frame && this.assets && fieldTargets(this.assets.content.maps[snapshot.map.mapId],this.frame).inspect;
            const ready = ownerId===HERO && driver.mode==='walk' && site?.id==='site.r12.fire' && !snapshot.flags.COAL_CLEARED;
            return {label:'灭火',enabled:ready,actionSound:true,detail:snapshot.flags.COAL_CLEARED?'林道的火已经熄灭。':
                ownerId!==HERO?'把消炎栓交给领队。':ready?'接上水管，扑灭林道山火。':'下车，面向炭林南口的接水口。',
                select:()=>{if (ready) this.interact(this.panel.menuBookmark(),'inspect');}};
        }
        if (id==='item.coal.page') return {
            label:'阅读',detail:'看闻苇的手写附注',select:()=>this.panel.show(row.name,
                chapterLine('coal.page.read')+(snapshot.flags.TOWER_PROOF?'\n'+chapterLine('coal.page.match'):''),
                [],false,'',{back:this.panel.menuBookmark(),sheet:true}),
        };
        const reading = readableItems.includes(id);
        if (reading || id==='item.fc.be' || id==='item.fc.da') return {
            label:reading ? '阅读' : '端详',detail:id==='item.falls.key'?'查看记录匣线索':id==='item.north.marker'?'查看北线通路与交班':id==='item.salt.pass'?'查看渡口、停车和绕路':reading ? '翻看交接记录' : '看看这件纪念品',
            select:()=>this.panel.show(row.name,id==='item.falls.key'?chapterLine(snapshot.flags.FALLS_RECORD?'falls.truck.read':'falls.key.read'):id==='item.north.marker'?northMarkerText(snapshot.flags):chapterLine(id==='item.salt.pass'?'salt.pass.read':'freight.'+id.slice(-2)+'.read'),[],false,'',
                {back:this.panel.menuBookmark(),sheet:true}),
        };
        if (id==='item.fc.c0') return {label:'玩一局',detail:'三步内点亮全部车灯',select:()=>{
            const back = this.panel.menuBookmark();
            // Every switch mask is independent, so any starting pattern can be solved in three moves.
            const start = () => play(Math.floor(Math.random()*7),3);
            const play = (lights:number, left:number):void => {
                const finished = lights===7 || !left;
                const lamps = [4,2,1].map(bit=>lights & bit ? '亮' : '灭').join('　　　');
                const status = lights===7 ? '车灯全亮，发车！' : !left ? '电量耗尽。' : '拨动开关，亮灭互换。还剩 '+left+' 步。';
                const options:FieldOption[] = finished ? [{label:'再玩一局',select:start}] :
                    [6,3,7].map((mask,index)=>({label:['左灯和中灯','中灯和右灯','全部车灯'][index],
                        select:()=>play(lights ^ mask,left-1)}));
                options.push({label:'收起来',select:back});
                this.panel.show('点亮车灯',lamps+'\n'+status,options,false,'',{back,sheet:true});
            };
            start();
        }};
        if (id==='item.fc.ae') return {label:'查看地图',detail:'战斗中可呼叫卫星',select:()=>this.openMap(this.panel.menuBookmark())};
        if (id==='item.fc.a8') return {label:'打开钱包',detail:'查看队伍持有的金钱',select:()=>{
            this.panel.show('钱包','持有金钱　'+inventory.money+' G',[],false,'',{back:this.panel.menuBookmark(),sheet:true});
        }};
        if (id==='item.fc.b2') return {label:'投古币',detail:'抛一次，看看正反面',select:()=>{
            const back = this.panel.menuBookmark();
            // Cosmetic tosses never advance the world's encounter, loot or combat generators.
            const toss = () => this.panel.show('古币',Math.random()<.5 ? '正面。铸着一棵树。' : '反面。铸着一座桥。',[
                {label:'再投一次',select:toss},{label:'收起来',select:back},
            ],false,'',{back,sheet:true});
            toss();
        }};
        if (id!=='item.fc.cc') return;
        const current = activeVehicle(snapshot).vehicle!;
        const reason = driver.mode!=='drive' ? '请先上车' : driver.vehicleId!==ownerId ? '先转交给当前战车'
            : current.camouflageSteps ? '迷彩还剩 '+current.camouflageSteps+' 步' : '';
        return {label:'贴迷彩条',enabled:!reason,detail:reason || '减少野外随机遇敌',select:()=>{
            const back = this.panel.menuBookmark();
            this.panel.show('迷彩条',vehicleName(current)+'　消耗 1 条\n野外遇敌区每两步计一次，持续 '+vehicleCamouflageDuration+' 步。',[
                {label:'贴到车上',actionSound:true,select:()=>{
                    const result = app.send({type:'Party',action:'useItem',instanceId,targetId:ownerId});
                    this.playEffect(result.ok ? 'item' : 'deny');
                    done(result.error || String(result.events.find(e=>e.data.partyAction==='inventory')?.data.text || '已贴上迷彩条。'));
                }},{label:'取消',select:back},
            ],false,'',{back,sheet:true});
        }};
    }
    private fieldMenu(back?: () => void, keepPage = false, suppliesOnly = false, selection?: FieldMenuSelection | 'bag', notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets || this.panel.dialogueActive) return;
        this.panel.dismissInteraction(false);
        this.clearKeys();
        const s = this.frame!.snapshot, map = this.assets.content.maps[s.map.mapId];
        const supplies = fieldSupplyRows(s,map,this.assets.content.maps);
        const actions = suppliesOnly ? [] : chapterActions(s,map).filter(o=>o.command.type==='Equipment');
        const priority = (entry: ChapterAction) => !entry.enabled && !entry.armorOption ? 2
            : entry.command.type === 'Equipment' && entry.command.action === 'wash' ? -2
            : entry.command.type === 'Equipment' && entry.command.action === 'unloadArmor' ? -1
            : entry.command.type === 'Equipment' && entry.command.action === 'equip' ? 0 : 1;
        const options: FieldOption[] = actions.sort((a,b)=>priority(a)-priority(b)).map(o => ({
            label:o.label, enabled:o.enabled || !!o.armorOption, preview:o.armorOption?.preview || o.preview,
            fittedWeapons:o.armorOption?.fittedWeapons ?? o.fittedWeapons,
            detail:o.armorOption ? '需卸下 '+(o.armorOption.change.fromSp-o.armorOption.change.toSp)+' SP' : o.detail,
            select:()=>{
                const origin = this.panel.menuSelection;
                this.selectEquipment(o,command=>{
                    const r = app.send(command);
                    const receipt = r.ok ? String(r.events.find(e=>e.data.id==='Equipment')?.data.text || '') : r.error || '操作未完成';
                    this.fieldMenu(back,false,false,origin,receipt); this.refresh();
                });
            },
        }));
        for (const row of supplies) {
            const single = row.targets.length===1 ? row.targets[0] : undefined;
            options.push({
                label:row.name+' ×'+row.count,
                detail:single ? single.name+'　'+single.detail : row.usage==='revivePerson' && !row.targets.some(t=>t.enabled)
                    ? row.targets.find(t=>t.detail!=='未倒地')?.detail || '没有倒地的队员' : row.ownerName+' 持有　'+row.effect,
                enabled:row.targets.some(target=>target.enabled), actionSound:!!single,
                select:()=>{
                    const origin = this.panel.menuSelection;
                    this.useFieldSupply(row,this.panel.menuBookmark(),receipt=>this.fieldMenu(back,false,suppliesOnly,origin,receipt));
                },
            });
        }
        if (suppliesOnly) options.push(...expeditionToolOptions(s,map,this.assets.content.maps).map(({command,...row})=>({...row,
            select:()=>this.useExpeditionTool(command,()=>this.fieldMenu(back,false,true)),
        })));
        const tank = activeVehicle(s);
        const hero = s.ecs.entities.find(entry=>entry.components.identity?.persistentId === HERO)!.components;
        const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        if (suppliesOnly) {
            const ownerIds = new Set([HERO,hero.driver!.vehicleId]);
            for (const owner of inventoryHolders(s,map)) {
                if (owner.vehicle && !ownerIds.has(owner.id)) continue;
                for (const row of fieldInventoryRows(bag.items,owner.id)) {
                    const option = this.fieldUtility(row,owner.id,receipt=>this.fieldMenu(back,false,true,undefined,receipt));
                    if (option) options.push({...option,label:row.name+' ×'+row.count,detail:owner.name+'　'+option.detail});
                }
            }
        }
        const renameNearby = hero.driver!.mode === 'drive' || nearVehicle(hero.position!,tank.position!,map.vehicleFootprint);
        if (!suppliesOnly && !tank.vehicle!.rental && (hero.driver!.vehicleId!==TANK || firstVehicleAvailable(s.flags))) options.push({
            label:'为战车命名',enabled:renameNearby,detail:renameNearby ? vehicleName(tank.vehicle!) : '靠近战车后命名',select:() =>
            this.panel.rename(vehicleName(tank.vehicle!),name => {
                const r = app.send({type:'Equipment',action:'name',name});
                if (!r.ok) return r.error || '命名失败';
                this.fieldMenu(back,true); this.refresh();
            })});
        if (!suppliesOnly && s.flags.R01_HOME) {
            const fleet = fleetOptions(s,map,this.assets.content.maps);
            if (fleet.length) options.push({label:'车队与旅途', detail:'换车、拖行与探索工具', select:()=>this.expeditionMenu(() => this.fieldMenu(back))});
        }
        if (!suppliesOnly) {
            const repairs=fieldWorkshop(s,map);
            if (repairs.options.length) options.unshift({label:'野外维修',detail:repairs.summary,select:()=>{
                const origin=this.panel.menuSelection;
                this.fieldRepairMenu(()=>this.fieldMenu(back,false,false,origin));
            }});
        }
        if (!suppliesOnly && s.ecs.entities.some(entry=>entry.components.partyMember)) {
            const rescues=fieldRescueOrders(s,this.assets.content.maps);
            const ready=rescues.filter(row=>row.ready);
            options.unshift(...ready.map(row=>({
                label:'接回'+row.name,detail:row.detail,select:()=>{
                    const result=app.send(row.command);
                    const message=result.events.find(e=>e.data.partyAction==='carry')?.data.text;
                    if (result.ok) {
                        this.panel.close(); this.clearKeys();
                        this.showFieldHint(String(message ?? '已接回队员。'));
                    } else {
                        this.playEffect('deny');
                        this.fieldMenu(back,false,false,undefined,result.error || '无法接回队员。');
                    }
                    this.refresh();
                },
            })));
            options.push({label:'小队编成', detail:rescues[0]?.detail ?? '安排驾驶、救援和野外维修', select:()=>{
                const origin=this.panel.menuSelection;
                this.partyMenu(()=>this.fieldMenu(back,false,false,origin));
            }});
        }
        const stock = fieldStockSummary(s,map);
        const inventoryIndex = options.length;
        options.push({label:'查看背包', detail:'按人物和车辆查看、转交', select:()=>this.inventoryMenu(()=>this.fieldMenu(back,false,suppliesOnly,'bag'))});
        const notes = suppliesOnly ? fieldPartyRows(s,this.assets.content.maps).filter(row=>row.warning) : [];
        const recommended = suppliesOnly && preferredRemedy(supplies);
        const initialIndex = selection==='bag' ? inventoryIndex : recommended ? supplies.indexOf(recommended) : notes.some(row=>row.corrosion) ? inventoryIndex : 0;
        const camouflage = tank.vehicle?.camouflageSteps;
        const status = camouflage ? stock+'　'+vehicleName(tank.vehicle!)+' 迷彩 '+camouflage+' 步' : stock;
        const body = suppliesOnly ? [status,...notes.map(row=>row.name+'　'+row.warning)].join('\n')
            : equipmentSummary(s)+'\n持有金钱　'+bag.money+' G　　'+stock;
        this.panel.show(suppliesOnly ? '道具' : '队伍整备',body,options,keepPage,keepPage ? this.message : notice,
            {back,sheet:true,selection:selection==='bag' ? undefined : selection,initialIndex,
                fitting:!suppliesOnly && tank.identity ? {assets:this.assets,templateId:tank.identity.templateId} : undefined});
    }
    private fieldRepairMenu(back:()=>void, index=0, notice='', success=true):void {
        const app=AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const s=app.snapshot, map=this.assets.content.maps[s.map.mapId];
        const {body,options}=fieldWorkshop(s,map);
        const rows:FieldOption[]=options.map(({command,...row},i)=>({
            ...row,select:()=>{
                const cancel=()=>this.fieldRepairMenu(back,i);
                this.panel.show(row.label,body,[
                    {label:'确认维修',detail:row.detail,actionSound:true,select:()=>{
                        // Send exactly the inspected tool and part. Re-open from current ECS data, never a stale bookmark.
                        const result=app.send(command);
                        const text=result.events.find(event=>event.data.partyAction==='service')?.data.text;
                        this.playEffect(result.ok ? 'confirm' : 'deny');
                        this.fieldRepairMenu(back,i,result.error || String(text || ''),result.ok);
                        this.refresh();
                    }},
                    {label:'取消',detail:'保留工具和部件现状。',select:cancel},
                ],false,'',{back:cancel,counter:true,trade:true});
            },
        }));
        if (!rows.length) rows.push({label:'返回整备',detail:'附近的战车已无受损部件。',select:back});
        this.panel.show('野外维修',body,rows,false,notice,
            {back,counter:true,trade:true,receiptTitle:success ? '维修完成' : '维修未完成',
                initialIndex:Math.min(index,rows.length-1)});
    }
    private inventoryMenu(back: () => void, focusId?: string): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const s = app.snapshot, map = this.assets.content.maps[s.map.mapId];
        const holders = inventoryHolders(s,map);
        const items = s.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!.items;
        this.panel.show('携行库存',fieldStockSummary(s,map)+'\n选择人物或身边的车辆。',holders.map(holder=>({
            label:holder.name,detail:fieldInventorySummary(items,holder.id,holder.vehicle),
            select:()=>this.inventoryList(()=>this.inventoryMenu(back,holder.id),holder.id),
        })),false,'',{back,sheet:true,initialIndex:Math.max(0,holders.findIndex(h=>h.id===focusId))});
    }
    private inventoryList(back: () => void, ownerId: string, anchor?: ConversationAnchor, previous?: FieldInventoryRow, index = 0, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const s = app.snapshot, map = this.assets.content.maps[s.map.mapId];
        const holders = inventoryHolders(s,map), holder = holders.find(h=>h.id===ownerId);
        if (!holder) { back(); return; }
        const items = s.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!.items;
        const rows = fieldInventoryRows(items,ownerId);
        // A used or transferred instance may leave another identical item later in the bag.
        const remaining = previous ? rows.findIndex(r=>r.templateId===previous.templateId
            && r.upgrade===previous.upgrade && r.mainAmmo===previous.mainAmmo && r.specialAmmo===previous.specialAmmo) : -1;
        const initialIndex = remaining >= 0 ? remaining : Math.max(0,Math.min(index,rows.length-1));
        const summary = fieldInventorySummary(items,ownerId,holder.vehicle);
        this.panel.show(holder.name+'的库存',summary+(rows.length ? '' : '\n没有携带物品。'),rows.map((row,i)=>({
            label:row.name+(row.count>1 ? ' ×'+row.count : ''),detail:row.detail,
            select:()=>this.inventoryActions(ownerId,row,receipt=>this.inventoryList(back,ownerId,anchor,row,i,receipt),anchor),
        })),false,notice,{back,sheet:true,initialIndex,anchor});
    }
    private inventoryActions(ownerId: string, row: FieldInventoryRow, done: (receipt?: string) => void, anchor?: ConversationAnchor): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const s = app.snapshot, map = this.assets.content.maps[s.map.mapId];
        const holders = inventoryHolders(s,map), holder = holders.find(h=>h.id===ownerId);
        if (!holder) { done(); return; }
        const {name,templateId,instanceId,count} = row;
        const items = s.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!.items;
        const commit = (command: PlayerCommand) => {
            const result = app.send(command);
            const text = result.events.find(e=>e.data.partyAction || e.data.id==='Equipment')?.data.text;
            this.playEffect(result.ok ? 'confirm' : 'deny');
            done(result.error || String(text || ''));
        };
        const options: FieldOption[] = [];
        const body = [holder.name+'　持有 '+count+' 件'];
        const utility = this.fieldUtility(row,ownerId,done);
        if (utility) options.push(utility);
        if (row.detail && !chapterItems[templateId].slot && !chapterSupply(templateId) && chapterItems[templateId].sourceId)
            body.push(row.detail);
        const supply = chapterSupply(templateId)?.exploration
            && fieldSupplyRows(s,map).find(item=>item.ownerId===ownerId && item.templateId===templateId);
        if (supply) {
            const single = supply.targets.length===1 ? supply.targets[0] : undefined;
            options.push({label:'使用',detail:single ? single.name+'　'+single.detail : supply.effect,
                enabled:supply.targets.some(target=>target.enabled),actionSound:!!single,
                select:()=>this.useFieldSupply({...supply,instanceId},this.panel.menuBookmark(),done)});
        }
        if (chapterItems[templateId].slot) {
            if (holder.vehicle || ownerId===HERO) {
                const gear = holder.vehicle ? vehicleInventoryAction(s,map,ownerId,instanceId)
                    : chapterActions(s,map).find(({command})=>command.type==='Equipment'
                        && command.action==='equip' && command.instanceId===instanceId);
                if (gear) {
                    body.push(gear.armorOption?.preview || gear.preview || gear.detail);
                    options.push({label:gear.armorOption ? '卸甲后装备' : '装备',detail:gear.unavailableReason || (holder.vehicle ? '装在'+holder.name+'上' : '换上这件装备'),
                        fittedWeapons:gear.armorOption?.fittedWeapons ?? gear.fittedWeapons,
                        enabled:gear.enabled || !!gear.armorOption,actionSound:!gear.armorOption,select:()=>this.selectEquipment(gear,commit)});
                } else if (holder.vehicle) body.push('请靠近这辆战车，选择可更换的部件。');
            } else if (s.flags.R01_HOME) {
                const gear = battleEquipmentOptions(s,ownerId).find(e=>e.command.action==='equip' && e.command.instanceId===instanceId);
                if (gear) {
                    body.push(gear.preview || gear.unavailable || gear.label);
                    options.push({label:'装备',detail:gear.unavailable || '给'+holder.name+'装备',enabled:gear.enabled,
                        actionSound:true,select:()=>commit({type:'Party',action:'loadout',memberId:ownerId,gear:gear.command})});
                }
            }
        }
        if (isRepairTool(templateId)) options.push({label:'使用维修工具',select:()=>{
            const targets = fieldRepairOptions(s,map,instanceId);
            this.panel.show(name,targets.length ? '选择要修理的部件。' : '需要能行动的机械师和附近受损的自有战车。',
                targets.map(({command,...option})=>({...option,actionSound:true,select:()=>commit(command)})),
                false,'',{back:this.panel.menuBookmark(),sheet:true});
        }});
        if (groundScanners.includes(templateId) || templateId===routeBeacon) {
            const driver = s.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components.driver;
            if (groundScanners.includes(templateId) && ownerId!==HERO) body.push('交给主角后才能探测。');
            else if (templateId===routeBeacon && (driver?.mode!=='drive' || driver.vehicleId!==ownerId))
                body.push('先驾驶'+holder.name+'再使用传真。');
            else {
                const action = templateId===routeBeacon ? 'route' : 'scan';
                const tools = expeditionToolOptions(s,map,this.assets.content.maps).filter(t=>t.command.action===action && (t.command.action!=='scan' || t.command.toolId===templateId));
                if (!tools.length) body.push(action==='route' ? '这里没有可选的目的地。' : '暂时无法探测。');
                for (const {command,...option} of tools)
                    options.push({...option,select:()=>this.useExpeditionTool(command,this.panel.menuBookmark())});
            }
        }
        const recipients = holders.filter(h=>h.id!==ownerId && h.vehicle===isVehicleCargo(templateId));
        if (recipients.length) options.push({label:'转交',detail:'选择接收人或战车',select:()=>{
            const choices = recipients.map(target=>{
                const bin = inventoryBin(items,target.id,templateId);
                const space = inventoryHasSpace(items,target.id,templateId);
                return {label:target.name,enabled:space,actionSound:true,
                    detail:isQuestItem(templateId) ? bin.label : bin.label+' '+bin.count+'/'+inventoryBinCapacity+(space ? '' : '　已满'),
                    select:()=>commit({type:'Party',action:'moveItem',instanceId,ownerId:target.id})};
            });
            this.panel.show('转交'+name,holder.name+'　交出 1 件　'+count+' → '+(count-1),choices,false,'',
                {back:this.panel.menuBookmark(),sheet:true});
        }});
        if (!options.some(option=>option.enabled!==false))
            options.push({label:'返回',actionSound:true,select:()=>this.panel.back()});
        if (canDiscardItem(templateId)) options.push({label:'丢弃',detail:'丢弃 1 件',select:()=>{
            const cancel = this.panel.menuBookmark();
            this.panel.show('丢弃'+name,holder.name+'　'+count+' → '+(count-1)+' 件\n丢弃后无法取回。',[
                {label:'取消',actionSound:true,select:()=>this.panel.back()},
                {label:'确认丢弃',actionSound:true,select:()=>commit({type:'Party',action:'discardItem',instanceId})},
            ],false,'',{back:cancel,sheet:true});
        }});
        else body.push('重要物品，不能丢弃。');
        const car = holder.vehicle && s.ecs.entities.find(e=>e.components.identity?.persistentId===ownerId)?.components.identity;
        this.panel.show(name,body.join('\n'),options,false,'',{back:()=>done(),sheet:true,anchor,
            fitting:car ? {assets:this.assets,templateId:car.templateId} : undefined});
    }
    private partyMenu(back: () => void, travel = false, memberId?: string, selection?: FieldMenuSelection,
        parent?: FieldMenuSelection, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const snapshot=this.frame!.snapshot, map=this.assets.content.maps[snapshot.map.mapId];
        const menu=fieldCrewOrders(snapshot,map,app.partyTravelChoices(),memberId,this.assets.content.maps);
        const options: FieldOption[]=menu.rows.map(({command,memberId:target,...row})=>({
            ...row,actionSound:!!command,select:()=>{
                const origin=this.panel.menuSelection;
                if (!command) {
                    this.partyMenu(back,travel,target,undefined,origin); return;
                }
                const result=app.send(command);
                const message=result.events.find(e=>e.data.partyAction)?.data.text;
                const text=result.ok ? String(message ?? '') : result.error || '操作未完成。';
                const mode=command.action==='formation' ? command.mode : command.action==='swapDrivers' ? 'drive'
                    : command.action==='assign' ? command.vehicleId ? 'drive' : 'walk' : undefined;
                if (!result.ok) this.playEffect('deny');
                else if (mode) {
                    if (!result.events.some(e=>e.type==='TravelModeChanged')) this.playEffect(mode==='drive' ? 'board' : 'leave');
                } else this.playEffect('confirm');
                if (result.ok && ((travel && mode) || command.action==='carry')) {
                    this.panel.close(); this.clearKeys(); this.showFieldHint(text);
                } else if (result.ok && (command.action==='assign' || command.action==='swapDrivers')) this.partyMenu(back,travel,undefined,parent,undefined,text);
                else this.partyMenu(back,travel,memberId,origin,parent,text);
                this.refresh();
            },
        }));
        if (travel && !memberId) {
            const lead=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)!.components;
            const drive=lead.driver!.mode==='drive';
            const cars=drive ? [] : boardingVehicles(snapshot,map);
            const groups=menu.rows.filter(r=>r.command?.action==='formation').length;
            if (drive || cars.length) {
                const solo: FieldOption={label:(snapshot.heroName||'主角')+'　'+(drive ? '单独下车' : '单独上车'),
                    detail:drive ? '离开'+vehicleName(activeVehicle(snapshot).vehicle!)+'，队友保持原样。'
                        : cars.length===1 ? '驾驶'+vehicleName(cars[0].vehicle)+'，队友保持原样。\n'+fieldMountedFirepower(cars[0].vehicle,lead.actor!) : '从身旁的 '+cars.length+' 辆车里选择。',
                    actionSound:true,select:()=>{
                        const origin=this.panel.menuSelection;
                        this.panel.close(); this.toggleMode(()=>this.partyMenu(back,true,undefined,origin));
                    }};
                options.splice(groups,0,solo);
            } else if (snapshot.flags.R01_HUNTER_START) {
                const parking=parkingWaypoint(this.assets.content.maps,snapshot);
                if (parking) options.splice(groups,0,{label:'找车　'+vehicleName(activeVehicle(snapshot).vehicle!),
                    detail:parking.detail,select:()=>this.openMap(this.panel.menuBookmark(),parking.id,undefined,true)});
            }
        }
        const exit=memberId ? ()=>this.partyMenu(back,travel,undefined,parent) : back;
        const player=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)!.components.position!;
        const tiles=snapshot.ecs.entities.flatMap(({components:c})=>c.position && (c.driver || c.vehicle)
            && c.position.mapId===player.mapId && Math.abs(c.position.x-player.x)+Math.abs(c.position.y-player.y)<=3 ? [c.position] : []);
        const anchor={above:false,party:{assets:this.assets,player,tiles}};
        this.panel.show(travel && !memberId ? '车队乘降' : menu.title,menu.body,options,false,notice,
            {back:exit,selection,counter:true,trade:true,anchor});
    }
    private workshopMenu(back: () => void, counterId: string, carId?: string, notice = '',
        selection?: FieldMenuSelection, parent?: FieldMenuSelection): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const snapshot = this.frame!.snapshot, maps = this.assets.content.maps;
        const rows = fleetOptions(snapshot,maps[snapshot.map.mapId],maps,{id:counterId});
        const money = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId === INVENTORY)!.components.inventory!.money;
        const car = carId ? rows.find(row=>row.workshopCar?.id === carId)?.workshopCar : undefined;
        const listed = new Set<string>();
        const counter = {counter:true,trade:true,anchor:this.conversationAnchor(counterId)};
        const options: FieldOption[] = [];
        for (const {label,command,detail,enabled,price=0,workshopCar} of rows) {
            if (workshopCar?.id !== car?.id) {
                if (!car && workshopCar && !listed.has(workshopCar.id)) {
                    listed.add(workshopCar.id);
                    options.push({label:'改装　'+workshopCar.name,detail:workshopCar.detail,select:()=>
                        this.workshopMenu(back,counterId,workshopCar.id,'',undefined,this.panel.menuSelection)});
                }
                continue;
            }
            options.push({label,enabled,detail:!enabled && money < price && !car ? '金钱不足。'+detail : detail,select:()=>{
                const cancel = this.panel.menuBookmark(), origin = this.panel.menuSelection;
                const confirm = () => {
                    const result = app.send(command);
                    const event = result.events.find(event=>event.type==='Interaction');
                    const receipt = result.ok ? String(event?.data.text ?? '') : result.error || '操作未完成。';
                    const resume = () => this.workshopMenu(back,counterId,car?.id,receipt,origin,parent);
                    if (result.ok && typeof event?.data.vehicleId === 'string') this.nameAcquiredVehicle(event.data.vehicleId,resume);
                    else resume();
                    this.refresh();
                };
                const title = car ? car.name+'　'+label : label;
                const balance = price ? '金钱　'+money+' → '+goldAfter(money,-price)+' G' : '无需付款。';
                this.panel.show(title,detail+'\n'+balance,[
                    {label:car ? '确认改装' : '确认办理',select:confirm},
                    {label:'取消',select:cancel},
                ],false,'',{...counter,back:cancel});
            }});
        }
        const exit = car ? () => this.workshopMenu(back,counterId,undefined,'',parent) : back;
        const prompt = car ? '选择改装项目。' : listed.size
            ? '选择车辆或业务。' : '改装请把自有战车开回本镇。';
        this.panel.show(car ? car.name+'　改装' : '车库工坊',prompt+'\n持有金钱　'+money+' G',
            options,false,notice,{...counter,back:exit,selection});
    }
    private expeditionMenu(back: () => void, counterId?: string, notice = ''): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        const frame = this.frame!, snapshot = frame.snapshot, maps = this.assets.content.maps;
        const counter = counterId ? frame.fieldObjects.find(o => o.id === counterId) : undefined;
        if (counterId && !counter) return;
        const rows = fleetOptions(snapshot,maps[snapshot.map.mapId],maps,counter);
        const options: FieldOption[] = rows.map(({command,...row}) => ({ ...row,
            actionSound:counter?.buried && command.action === 'acquire', select:()=> {
            if (command.action === 'scan') { this.useExpeditionTool(command,this.panel.menuBookmark()); return; }
            const result = app.send(command);
            if (result.ok && result.snapshot.pending) {
                this.panel.close(); this.clearKeys(); return;
            }
            const event = result.events.find(event => event.type === 'Interaction');
            const receipt = event?.data.text;
            if (result.ok && typeof event?.data.vehicleId === 'string') {
                if (command.action==='acquire') {
                    this.playEffect('item');
                    this.nameAcquiredVehicle(event.data.vehicleId,()=>{
                        this.panel.close(); this.clearKeys();
                        this.showFieldHint('战车已登记。靠近车身，按 V 乘降。',4); this.refresh();
                    });
                } else this.nameAcquiredVehicle(event.data.vehicleId,()=>this.expeditionMenu(back,counterId,String(receipt || '')));
                return;
            }
            if (command.action === 'armTransfer' && result.ok) {
                this.panel.close(); this.panel.showInteraction({mapId:snapshot.map.mapId,objectId:command.objectId,
                    lines:[{kind:'narration',text:String(receipt)}]});
                return;
            }
            if (!result.ok && counter?.buried && command.action === 'acquire') this.playEffect('deny');
            this.expeditionMenu(back,counterId,result.ok && typeof receipt === 'string' ? receipt : result.error || '');
            this.refresh();
        }}));
        if (counter?.buried) {
            this.panel.show('发现埋藏的战车',rows[0]?.detail ?? '',[
                ...options.map(option=>({...option,detail:undefined})), {label:'稍后再挖',select:back},
            ],false,notice,{back,sheet:true});
            return;
        }
        if (counterId==='npc.r08.nurse' && rows.some(row=>row.command.action==='acquire')) {
            this.panel.show('林护士　交车',chapterLine('npc.r08.nurse.van.after'),
                [...options,{label:'稍后再来',select:back}],false,notice,{back,sheet:true});
            return;
        }
        const title = counter?.label ?? '车队与旅途';
        this.panel.show(title,
            counter?.transferPad ? options.length ? '选择目的地，随后踏上转送装置。' : '还没有到访其他设有转送装置的城镇。'
                : counter?.text ?? '停车后靠近车辆即可换乘。',
            options,false,notice,{back});
    }
    private useExpeditionTool(command: PlayerCommand, back: () => void): void {
        const result = AppContext.application!.send(command);
        if (result.ok && result.snapshot.pending) { this.panel.close(); this.clearKeys(); return; }
        const receipt = result.events.find(event=>event.type === 'Interaction')?.data;
        const signal = receipt?.signalId;
        const scanning = command.type==='Expedition' && command.action==='scan';
        const title = scanning ? chapterItems[command.toolId ?? detectorItem].name : '道具结果';
        if (result.ok && typeof signal === 'string') {
            const snapshot = result.snapshot;
            const hero = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components;
            const map = this.assets!.content.maps[snapshot.map.mapId];
            const here = !!this.frame && fieldTargets(map,this.frame).inspections.some(row=>row.site.buried && row.site.id===signal);
            const driving = hero?.driver?.mode==='drive';
            const position = hero?.position;
            const west = position && map.objects.some(o=>o.id===signal && o.x<position.x);
            const note = !here ? '已标在地图上。步行到标记处，调查脚下。' : driving ? '先下车，再调查脚下。' : '';
            const text = String(receipt?.text)+(note ? '\n'+note : '');
            const search: FieldOption[] = here && !driving ? [{
                label:'调查脚下', actionSound:true, select:()=>{
                    this.panel.close();
                    this.interact(undefined,'inspect',signal);
                },
            }] : [];
            const show = ():void => this.panel.show(title,text,[
                ...search,
                {label:'地图定位',select:()=>this.openMap(show,signal)},
                {label:'继续探索',select:()=>this.panel.close()},
            ],false,'',{back,sheet:true,probeSide:west ? 'right' : 'left'});
            show();
            return;
        }
        this.panel.show(title,result.error || String(receipt?.text || ''),[],false,'',scanning ? {back,sheet:true,probeSide:'left'} : {back});
    }
    private conversationAnchor(id: string): ConversationAnchor | undefined {
        const frame = this.frame;
        if (!frame || !this.assets) return;
        const map = this.assets.content.maps[frame.snapshot.map.mapId];
        const object = frame.fieldObjects.find(o=>o.id === id);
        if (!object) return;
        const supplies = fieldContainer(object) || object.fieldAction === 'foot-cache' || object.fieldAction === 'salvage';
        if (!supplies && !isFieldPerson(map,object)) return;
        const player = frame.snapshot.ecs.entities.find(e=>e.components.identity?.persistentId === HERO)!.components.position!;
        if (supplies && !map.parentTownId && !map.campCode)
            return {above:object.y > player.y,party:{assets:this.assets,player,tiles:[player,object]}};
        const person = object.resident ?? object;
        const view = this.assets.content.views[map.id];
        // Room cameras center the room. Outside, the camera follows the party.
        if ((map.parentTownId || map.campCode) && view) return {
            above:player.y + person.y + 1 > 2*view.originY + view.height,
            room:{view,player,resident:person,headerHidden:!!frame.snapshot.flags.R01_HUNTER_START},
        };
        return {above:person.y > player.y};
    }
    private serviceMenu(id: string, back?: () => void, visit: CounterVisit = {}, initialMenu?: ReturnType<typeof counterMenu>): void {
        const app = AppContext.application;
        if (!app || !this.fieldReady() || !this.assets) return;
        this.fieldRoute.cancel();
        const frame = this.frame!, s = frame.snapshot, map = this.assets.content.maps[s.map.mapId];
        const {page = 'root',notice = '',history = [],selection,greeting} = visit;
        const object = frame.fieldObjects.find(o => o.id === id);
        if (object?.memoryCenter) { this.memoryCenter(back); return; }
        if (object?.transferPad) { this.expeditionMenu(back ?? (()=>this.panel.close()),id); return; }
        const menu = initialMenu ?? (object && counterMenu(s,map,object,page,map.parentTownId ? this.assets.content.maps[map.parentTownId] : undefined,this.assets.content.maps));
        if (!menu) {
            if (object && fleetOptions(s,map,this.assets.content.maps,object).length) this.expeditionMenu(back ?? (()=>this.panel.close()),id);
            else back?.();
            return;
        }
        const previous = counterBack(page);
        const returnToParent = (feedback = '', refocus = false) => {
            if (previous) this.serviceMenu(id,back,{page:previous,notice:feedback,history:history.slice(0,-1),
                selection:refocus ? undefined : history[history.length-1],greeting});
            else back?.();
        };
        const options = menu.options.map(({ action, ...option }): FieldOption => {
            const report = 'command' in action && (action.command.type==='FieldBounty' || action.command.type==='Interact')
                && action.command.action==='report';
            const recovery = id===FATHER_WORKSHOP && 'command' in action && action.command.type==='Shop' ? action.command.offerId : undefined;
            const resupply = 'command' in action && action.command.type === 'Shop'
                && typeof page === 'object' && 'group' in page && page.group === 'supply';
            const purchase = 'command' in action && action.command.type === 'Shop'
                && typeof page === 'object' && ('lensOrder' in page || ('group' in page && page.group === 'buy'));
            const takeItem = 'command' in action && action.command.type==='Interact' &&
                (action.command.action==='takeLine' || action.command.action==='takeTuner' || action.command.action==='takeCylinder' || action.command.action==='takeSample' ||
                    action.command.action==='packBlue' || action.command.action==='packGrey');
            const mechanism = 'command' in action && action.command.type==='Interact' &&
                (action.command.action==='liftPeople' || action.command.action==='liftMedicine' || action.command.action==='cutSignal' ||
                    action.command.action==='wakeWei' || action.command.action==='freeCrew' || action.command.action==='returnPage' ||
                    action.command.action==='openWard' || action.command.action==='reserveMedicine' || action.command.action==='callDrivers' || action.command.action==='haltLine' ||
                    action.command.action==='startRelay' || action.command.action==='resumeRelay');
            return { ...option, actionSound:report || resupply || purchase || mechanism || !!recovery, select: () => {
                if ('close' in action) { this.panel.close(); this.clearKeys(); this.refresh(); return; }
                if ('page' in action) {
                    if (action.back || action.page === previous) returnToParent();
                    else if (menu.quantity && typeof action.page === 'object' && 'quantity' in action.page)
                        this.serviceMenu(id,back,{page:action.page,history,greeting});
                    else this.serviceMenu(id,back,{page:action.page,history:[...history,this.panel.menuSelection],greeting});
                }
                else if ('dialogue' in action) {
                    this.clearKeys();
                    this.panel.showInteraction(action.dialogue,this.panel.menuBookmark(),this.conversationAnchor(id));
                } else {
                    const selection = this.panel.menuSelection;
                    const restore = mechanism || takeItem ? () => { this.panel.close(); this.clearKeys(); this.refresh(); }
                        : action.command.type === 'FieldBounty' || (action.command.type === 'Interact' && action.command.action)
                        ? () => this.serviceMenu(id,back,{...visit,selection}) : this.panel.menuBookmark();
                    const commit = () => {
                        const result = app.send(action.command);
                        if (takeItem) this.playEffect(result.ok ? 'item' : 'deny');
                        if (mechanism) this.playEffect(result.ok ? 'door' : 'deny');
                        if (recovery) this.playEffect(result.ok ? (recovery==='tow' ? 'board' : 'heal') : 'deny');
                        if (resupply || purchase) this.playEffect(result.ok ? (purchase ? 'item' : 'heal') : 'deny');
                        if (report) {
                            const paid=result.ok && result.events.some(e=>e.type==='Interaction' && typeof e.data.id==='string'
                                && result.snapshot.rewards[e.data.id]==='claimed' && s.rewards[e.data.id]!=='claimed');
                            this.playEffect(paid ? 'payout' : 'deny');
                        }
                        if (action.command.type==='Interact' && action.command.objectId==='site.r14.console' && result.ok) {
                            const show=()=>this.showEpilogue(result.snapshot,'',true);
                            if (this.panel.interactionActive) this.panel.afterInteraction(show,show);
                            else show();
                        } else if (action.command.type === 'TownLife' && action.command.action === 'retire' && result.ok) {
                            const receipt = result.events.find(event => event.data.townLifeAction === 'retire')?.data.text;
                            this.showEpilogue(result.snapshot, typeof receipt === 'string' ? receipt : '');
                        } else if (action.command.type === 'Party' && result.ok) {
                            const receipt=result.events.find(event=>event.data.partyAction)?.data.text;
                            if (typeof receipt==='string') this.message=receipt;
                            if (this.panel.interactionActive) this.panel.afterInteraction(()=>this.panel.close());
                            else this.panel.close();
                        } else if (action.command.type === 'Shop' || action.command.type === 'TownLife') {
                            const receipt = result.events.find(event => event.type === 'Interaction')?.data.text;
                            if (result.ok && (action.command.type === 'Shop' || action.command.action === 'stay' || action.command.action === 'buyFurniture'))
                                returnToParent(typeof receipt === 'string' ? receipt : '', recovery==='tow');
                            else this.serviceMenu(id,back,{...visit,notice:result.ok && typeof receipt === 'string' ? receipt
                                : result.error || '操作未完成',selection});
                        } else if (this.panel.interactionActive) this.panel.afterInteraction(restore,restore);
                        else if (!result.ok) this.serviceMenu(id,back,{...visit,notice:result.error || '操作未完成',selection});
                        this.refresh();
                    };
                    if (action.armorOption) this.confirmArmor(action.armorOption,commit);
                    else commit();
                }
            }};
        });
        if (page==='root' && object && id!=='facility.r01.vehicle') {
            const delivery=fleetOptions(s,map,this.assets.content.maps,object).find(row=>row.command.action==='acquire');
            if (delivery) options.unshift({label:delivery.label,detail:delivery.detail,select:()=>
                this.expeditionMenu(this.panel.menuBookmark(),id)});
        }
        if (page==='root' && id==='site.r14.console' && menu.options.some(row=>row.enabled===false)) {
            const guide=this.hubGuide();
            if (guide) options.push(guide);
        }
        if (page === 'root' && id === 'facility.r01.vehicle' && s.flags.R01_HOME)
            options.push({label:'车库工坊', detail:'车辆交易、租赁与改造', select:()=>{
                const selection = this.panel.menuSelection;
                this.workshopMenu(()=>this.serviceMenu(id,back,{...visit,selection}),id);
            }});
        const wanted = page==='field-bounties' && this.mapTrail?.notice ? this.mapTrail.target.id : undefined;
        const posterIndex = wanted ? menu.options.findIndex(({action})=>'command' in action
            && action.command.type==='FieldBounty' && action.command.bountyId===wanted) : -1;
        const quantity = menu.quantity;
        const adjust = quantity && typeof page === 'object' && 'offerId' in page ? (by: number) => {
            const next = Math.min(quantity.max,Math.max(1,quantity.amount+by));
            if (next === quantity.amount) return false;
            this.serviceMenu(id,back,{page:{...page,quantity:next},history,greeting});
            return true;
        } : undefined;
        const customerId = typeof page==='object' && 'recipientId' in page ? page.recipientId : undefined;
        const fittingCar = menu.trade && options.some(o=>o.fittedWeapons)
            ? customerId ? s.ecs.entities.find(e=>e.components.identity?.persistentId===customerId)?.components : activeVehicle(s)
            : undefined;
        const serviceIndex = id===FATHER_WORKSHOP && (page==='repair' || typeof page==='object' && 'group' in page && page.group==='repair' && !page.offerId)
            ? options.findIndex(o=>o.enabled!==false) : -1;
        this.panel.show(menu.title,menu.body,options,false,notice,{
            fitting:fittingCar?.vehicle && fittingCar.identity ? {assets:this.assets,templateId:fittingCar.identity.templateId} : undefined,
            back: previous ? () => returnToParent() : back,
            counter: true, anchor:this.conversationAnchor(id),board:page==='field-bounties' ? this.assets : undefined,
            selection,initialIndex:Math.max(0,posterIndex,serviceIndex),
            trade:menu.trade, onHorizontal:adjust, quantity:quantity ? quantity.amount+quantity.unit : undefined,
            greeting: page === 'root' ? greeting : undefined,
        });
    }
    private showEpilogue(snapshot: ReadonlyData<Snapshot>, receipt: string, atHub=false): void {
        this.clearKeys();
        const resume = () => {
            this.panel.close();
            this.message = atHub ? '回到交接台。可继续探索。' : '回到隐退前的探索。';
            this.refresh();
        };
        const ending = retirementEnding(snapshot);
        const summary = atHub ? chapterLine('hub.result.'+hubEnding(snapshot.flags)) : chapterLine(ending.summary);
        const story = receipt ? receipt+'\n'+summary : summary;
        const record = adventureRecord(snapshot).split('\n');
        this.panel.show((atHub?'北线 · ':'隐退结局 · ')+ending.title,story,[
            {label:'继续探索',detail:atHub?'回到交接台':'回到修理铺',select:resume},
            {label:'查看战绩',detail:'讨伐与赏金',select:()=>this.panel.readPages('讨伐记录',record,5,this.panel.menuBookmark())},
        ],false,record.slice(0,2).join('　'),{back:resume,epilogue:true,columns:2});
    }
    private showTitle(notice = ''): void {
        if (!this.assets) return;
        this.titleOpen = true;
        this.fieldRoute.cancel(); this.clearKeys(); this.panel.dismissInteraction(false);
        if (this.assets.music?.title) {
            if (!this.battleView) this.battleView = this.node.addComponent(BattlePresenter);
            this.battleView.setTitleMusic(this.assets.music.title);
        }
        this.applyModeSettings();
        const resume = () => {
            this.titleOpen = false; this.panel.close(); this.applyModeSettings(); this.refresh();
        };
        const hasSave = chapterSaveSlots.some(([slot])=>this.slotExists(slot));
        const options: FieldOption[] = [
            {label:'锈河出发', detail:'新游戏　从修理铺出发，徒步去领车',select:()=>this.confirmNewGame()},
            {label:'冒险档案',detail:'继续游戏　读取或管理两份记录',select:()=>this.archiveMenu(this.panel.menuBookmark())},
            {label:'实验室序章',detail:'新游戏　从地下研究所逃生',select:()=>this.confirmNewGame(false)},
            {label:'模式',detail:'设置声音、战斗动画与消息速度',select:()=>this.settingsMenu(this.panel.menuBookmark())},
        ];
        if (this.assets.textures?.['opening-1']) options.push({
            label:'回看开场',detail:'荒野二十年　'+OPENING_DURATION+' 秒',select:()=>{
                const restore=this.panel.menuBookmark();
                this.panel.close();
                this.playOpening(()=>{ restore(); this.refresh(); });
            },
        });
        if (AppContext.application) options.unshift({label:'返回当前游戏',detail:'继续未结束的冒险',select:resume});
        this.panel.showCommands('title','归途',options,notice,hasSave && !AppContext.application ? 1 : 0);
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
            label:'记录到'+label,detail:this.slotDetail(slot),actionSound:!this.slotExists(slot),select:()=>{
                if (this.slotExists(slot)) this.panel.show('更新'+label,'当前冒险将保存到这一栏，上一份记录保留为备份。',[
                    {label:'确认记录',actionSound:true,select:()=>record(slot)},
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
            if (!this.titleOpen) options.push({label:'保存至'+label,detail:this.slotDetail(key),actionSound:true,select:()=>{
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
                        const validation = this.readArchive(saved);
                        validation.app.dispose();
                        sys.localStorage.setItem(to,saved);
                        this.message = '已复制到空白档案。';
                    }
                } catch (error) { this.message = `复制失败：${String(error)}`; }
                this.archiveMenu(back);
            }});
        } else options.push({label:'复制到空白档案',detail:existing.size === 2 ? '两栏都有记录' : '没有可以复制的记录',enabled:false,select:()=>{}});
        let hasBackup = false;
        for (const [key,label] of chapterSaveSlots) {
            let backup = false;
            try { backup = sys.localStorage.getItem(key+'.backup') !== null; } catch { /* See save. */ }
            if (!backup) continue;
            hasBackup = true;
            options.push({label:'恢复'+label+'的备份',select:()=>{
                this.panel.close();
                void this.load(true,key);
            }});
        }
        const canErase = existing.size > 0 || hasBackup;
        options.push({label:'删除档案',detail:canErase ? '选择档案后确认删除' : '没有可删除的记录',enabled:canErase,select:()=>this.archiveEraseMenu(back)});
        options.push({label:'开始新游戏',detail:'从锈河修理铺开始',select:()=>this.confirmNewGame()});
        if (!this.titleOpen) options.push({label:'返回标题',select:()=>this.showTitle()});
        this.panel.show('冒险档案','',options,false,this.message,{sheet:this.menuSheet,back:()=>{
            this.panel.close();
            if (back) back(); else if (this.titleOpen) this.showTitle(); else this.journal();
        }});
    }
    private archiveEraseMenu(back?: () => void): void {
        const restore = this.panel.menuBookmark();
        const options = chapterSaveSlots.map(([slot,label]): FieldOption => {
            let occupied = false;
            try { occupied = [slot,slot+'.backup'].some(key=>sys.localStorage.getItem(key) !== null); }
            catch { this.message = '无法检查档案状态。'; }
            return {label,enabled:occupied,select:()=>{
                const cancel = this.panel.menuBookmark();
                this.panel.show('确认删除'+label,
                    '会清除该栏的记录和备份。当前游戏进度与另一栏档案保留。',[
                    {label:'取消',select:cancel},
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
                        this.archiveMenu(back);
                    }},
                ],false,'',{sheet:this.menuSheet,back:cancel});
            }};
        });
        this.panel.show('删除档案','选择要删除的栏位。',options,false,this.message,{back:restore,sheet:this.menuSheet});
    }
    private playOpening(finish:()=>void):void {
        if (this.opening) return;
        const assets=this.assets;
        if (!assets?.textures?.['opening-1']) { finish(); return; }
        this.fieldRoute.cancel();
        this.clearKeys();
        this.stepWait=0;
        const sequence=new OpeningSequence();
        this.battleView?.setOpeningActive(true);
        const scene=new OpeningFilm(this.node,assets,()=>this.openingKey(true),()=>this.openingKey(false),this.settings);
        this.opening={scene,sequence,finish};
        scene.draw(this.viewport!,sequence.frame);
    }
    private openingKey(confirm:boolean):void {
        const opening=this.opening;
        if (!opening) return;
        opening.sequence.press(confirm);
        if (opening.sequence.finished) this.completeOpening();
        else {
            opening.scene.pause(opening.sequence.stopped);
            opening.scene.draw(this.viewport!,opening.sequence.frame);
        }
    }
    private completeOpening():void {
        const opening=this.opening;
        if (!opening) return;
        this.opening=undefined;
        opening.scene.dispose();
        this.clearKeys();
        opening.finish();
        if (!this.loading) this.battleView?.setOpeningActive(false);
    }
    private confirmNewGame(hunter = true): void {
        const restore = this.panel.menuBookmark();
        const atHome = hunter && !!this.assets?.content.maps.r01_town_room_father;
        const enterName = () => this.panel.namePlayer(input=>{
            const name = playerName(input);
            if (!name) return '请输入 1 至 8 个字。';
            this.panel.close();
            this.playOpening(()=>void this.launchApplication(()=>{
                const initial = this.createApplication();
                try {
                    const snapshot = atHome ? createHunterStart(initial.snapshot,this.assets!.content.maps,name)
                        : {...copy(initial.snapshot),heroName:name};
                    Object.assign(snapshot.flags,campTraderFlags(this.assets!.content.maps,Math.floor(Math.random()*0x100000000)));
                    return this.createApplication(snapshot);
                } finally { initial.dispose(); }
            },atHome ? chapterLine('hunter.opening')+'\nZ 打开指令，选择「交谈」。' : this.assets!.content.maps.r01_lab
                ? chapterLine('opening.wrist')+'\n'+chapterLine('opening.toolbag')
                : '沿主路回锈河镇。方向键 / WASD 移动，E 交互，V 乘降。','开档'));
        },restore);
        if (this.titleOpen && !AppContext.application) { enterName(); return; }
        this.panel.show('开始新游戏','将从第一章开场重新开始。已保存的两份档案和备份保留，当前未保存的进度会被替换。',[
            {label:'取消',select:restore},
            {label:'确认开始新游戏',select:enterName},
        ],false,'',{back:restore});
    }
    private writeArchive(app: GameApplication): string {
        return JSON.stringify({...app.save(),mapTrail:savedMapTrail(this.mapTrail)});
    }
    private readArchive(value:string):LoadedArchive {
        // Keep presentation metadata outside the simulation, including when opening an older slot.
        const {mapTrail,...saved}=JSON.parse(value);
        const app=this.createApplication(saved);
        return {app,trail:restoreMapTrail(app.snapshot,mapTrail)};
    }
    private save(slot: SaveSlot = this.activeSlot ?? SAVE_SLOT): boolean {
        this.fieldRoute.cancel();
        this.clearKeys();
        const app = AppContext.application;
        if (!app || this.titleOpen || this.liftUntil || this.loading || this.panel.dialogueActive) return false;
        try {
            const value = this.writeArchive(app);
            const previous = sys.localStorage.getItem(slot);
            if (previous) sys.localStorage.setItem(slot + '.backup', previous);
            sys.localStorage.setItem(slot, value);
            this.playEffect('record');
            this.message = '已保存当前进度。再次保存时会保留上一份备份。';
            this.showFieldHint('冒险记录已保存。',1.8);
        } catch (error) { this.playEffect('deny'); this.message = `保存失败：${String(error)}`; this.refresh(); return false; }
        this.refresh();
        return true;
    }
    private async load(backup: boolean, slot: SaveSlot = this.activeSlot ?? SAVE_SLOT): Promise<void> {
        await this.launchApplication(()=>{
            const value = sys.localStorage.getItem(backup ? slot + '.backup' : slot);
            if (!value) {
                this.message = backup ? '还没有可读取的备份。' : '还没有存档，请先保存。';
                if (!this.titleOpen) { this.playEffect('deny'); this.showFieldHint(this.message); }
                return;
            }
            return this.readArchive(value);
        }, backup ? '已恢复上一份备份。' : '已读取存档。', '读取',slot);
    }
    private async launchApplication(create:()=>GameApplication|LoadedArchive|undefined, success: string, action: string, slot?: SaveSlot): Promise<void> {
        if (this.titleOpen ? !this.assets || this.loading : !this.canExplore()) return;
        this.fieldRoute.cancel();
        this.clearKeys();
        const previous = AppContext.application, previousTrail=this.mapTrail;
        let candidate: GameApplication | undefined;
        try {
            // Validate the complete snapshot before replacing any current app or scene.
            const prepared = create();
            if (!prepared) { if (this.titleOpen) this.archiveMenu(); return; }
            const {app,trail} = 'app' in prepared ? prepared : {app:prepared,trail:undefined};
            candidate=app;
            this.loading = true; this.refresh();
            if (!await candidate.start()) throw new Error(candidate.currentUpdate.scene.lastError || '存档场景加载失败');
            if (!this.isValid) { candidate.dispose(); return; }
            this.titleOpen = false;
            this.activeSlot = slot;
            this.attach(candidate,trail); previous?.dispose();
            this.message = success;
            this.showFieldHint(success,6);
        } catch (error) {
            candidate?.dispose();
            this.message = `${action}失败，当前进度已保留：${String(error)}`;
            if (!this.titleOpen) this.showFieldHint(this.message);
            // Failed launch may replace the view; restore the previous stable application.
            if (candidate && previous && this.isValid) {
                if (AppContext.application === candidate) this.attach(previous,previousTrail);
                await previous.recoverScene();
            }
            if (this.titleOpen) this.archiveMenu();
        } finally {
            this.loading = false;
            if (this.isValid) {
                this.refresh();
                this.battleView?.setOpeningActive(false);
            }
        }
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
        const delta = Math.min(dt, 0.1);
        if (this.opening) {
            const viewport=syncCreatorViewport();
            if (this.viewport!==viewport) this.layoutHud(viewport);
            const {sequence,scene}=this.opening;
            sequence.advance(dt,scene.playbackSeconds);
            if (sequence.finished) this.completeOpening();
            else scene.draw(viewport,sequence.frame);
            return;
        }
        const overrun = this.stepWait > 0 ? Math.max(0,delta - this.stepWait) : 0;
        this.stepWait -= delta;
        if (this.stepWait < 1e-6) this.stepWait = 0;
        if (this.contact) {
            if (!this.canExplore()) this.contact=undefined;
            else if (this.stepWait<=this.contact.remaining) {
                this.playContact(this.contact.cue);
                this.contact=undefined;
            }
        }
        if (this.gridBlock && (this.gridBlock.seconds -= delta) <= 0) this.gridBlock = undefined;
        this.panel.updateMessage(dt);
        this.repeatCursor(delta);
        if (this.hintSeconds > 0) this.hintSeconds = Math.max(0,this.hintSeconds-dt);
        const viewport = syncCreatorViewport();
        if (this.viewport !== viewport) { this.layoutHud(viewport); this.refresh(); }
        this.updateControlVisibility();
        if (this.liftUntil && Date.now() >= this.liftUntil) { this.liftUntil = 0; this.refresh(); }
        this.collisionLegend.active = AppContext.collisionDebug && !this.panel.active;
        if (!this.canExplore()) {
            if (this.directionHolds.length || this.queuedStep || this.waitingForChunk || this.padTouches.size) this.clearKeys();
            return;
        }
        const arrival = this.arrivalPress;
        if (arrival) {
            this.arrivalPress = undefined;
            const {snapshot,scene} = this.frame!;
            if (!scene.lastError && snapshot.map.mapId === arrival.mapId && snapshot.commandSequence === arrival.sequence) {
                this.handleKey(arrival.key,arrival.source,arrival.deviceId);
                const held = arrival.deviceId === undefined ? this.held.has(arrival.key)
                    : this.padId === arrival.deviceId && this.padKeys.has(arrival.key);
                if (!held) this.releaseDirection(arrival.source);
                return;
            }
        }
        if (this.queuedStep) {
            if (this.stepWait <= 0) this.stepCell(this.queuedStep.facing,this.queuedStep,overrun);
            return;
        }
        if (!this.directionHolds.length) return;
        const s = this.frame!.snapshot;
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const previousHold = this.heldSeconds;
        const press = this.directionHolds[this.directionHolds.length - 1];
        // A long frame may have started before key-down. Do not turn a tap into a step.
        this.heldSeconds += s.flags.R01_HUNTER_START && !previousHold ? Math.min(delta, 1 / 60) : delta;
        const direction = heldTravelDirection(this.assets!.content.maps[s.map.mapId],hero.position!,hero.driver!.mode,s.flags,this.directionHolds.map(h => h.facing));
        if (!direction) return;
        if (s.flags.R01_HUNTER_START) {
            if (this.heldSeconds < (press.turning === 'standing' ? GRID_FACE_SECONDS : GRID_TURN_SECONDS)) return;
            // A deliberate turn survives release until the corner. A normal held stride never queues itself.
            if (press.turning === 'corner') {
                press.turning = undefined;
                if (this.stepWait > 0 && direction === press.facing) this.queuedStep = press;
            }
            if (this.stepWait <= 0 && this.gridBlock?.facing !== direction)
                this.stepCell(direction,undefined,overrun);
        } else {
            const distance = heldTravelDistance(previousHold,delta,hero.driver!.mode === 'drive');
            if (distance > 0) {
                this.continuousTap = undefined;
                this.send({type:'Step',direction,distance});
            }
        }
    }
    onDestroy(): void {
        this.off?.(); this.releaseInput();
        this.opening?.scene.dispose();
        this.opening=undefined;
        this.panel?.dispose();
        this.titleScreen?.dispose();
        this.effects?.stop();
        input.off(Input.EventType.KEY_DOWN, this.keyDown, this); input.off(Input.EventType.KEY_UP, this.keyUp, this);
        input.off(Input.EventType.GAMEPAD_INPUT, this.gamepadInput, this);
        input.off(Input.EventType.GAMEPAD_CHANGE, this.gamepadChange, this);
        game.off(Game.EVENT_HIDE, this.suspendInput, this);
        game.off(Game.EVENT_SHOW, this.resumeInput, this);
        if (this.ownsApplication) { AppContext.application?.dispose(); AppContext.application = null; AppContext.collisionDebug = false; }
        this.assets?.dispose(); this.assets = null;
    }
}
