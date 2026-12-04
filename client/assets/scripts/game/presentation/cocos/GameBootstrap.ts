import { _decorator, Camera, Color, Component, director, EventKeyboard, EventTouch, game, Game, Graphics, input, Input, KeyCode, Label, Layers, Node, sys, UITransform } from 'cc';
import UILoad from '../../../load';
import { GameApplication } from '../../application/GameApplication';
import type { GameUpdate } from '../../application/GameApplication';
import { heldTravelDirection } from '../../application/Navigation';
import { discardObsoleteChapterSaves } from '../../application/FirstChapterSave';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import { CocosV1ScenePort } from '../../infrastructure/cocos/CocosV1ScenePort';
import { loadV1Resources } from '../../infrastructure/cocos/V1Resources';
import type { V1Resources } from '../../infrastructure/cocos/V1Resources';
import { BattlePresenter } from './BattlePresenter';
import { encounterStatus } from '../shared/EncounterStatus';
import { heldTravelDistance } from '../shared/MapScale';
import { LIFT_TRAVEL_MS } from '../shared/MapLift';
import type { Facing } from '../../content/definitions/MapDefinition';
import type { PlayerCommand } from '../../simulation/contracts/Contracts';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import { chapterObjective } from '../../simulation/systems/ChapterSystem';
import { chapterActions, equipmentSummary } from '../../simulation/ChapterServices';
import { vehicleAmmoCapacity, vehicleName } from '../../simulation/systems/VehicleSystem';
import { bagSummary, conversationTopics, journeyRecord } from '../shared/FieldGuide';
import { FieldPanel } from './FieldPanel';
import { fieldCollisionColors, fieldCollisionKinds, fieldCollisionLabels } from '../shared/FieldCollisionDebug';
import type { FieldOption } from './FieldPanel';
import { fieldText, fieldTheme, paintFieldFrame, worldFieldTheme } from '../shared/FieldArt';
import type { FieldTheme } from '../shared/FieldArtTypes';

const { ccclass } = _decorator;
const SAVE_SLOT = 'mmw.cocos.v1', BACKUP_SLOT = `${SAVE_SLOT}.backup`;
const POWER_STORIES = new Set(['chapter.r01.power','chapter.r01.tank_terminal','chapter.r01.factory_switch']);
/** Only main owns application/UI initialization. Region scenes never contain UILoad. */
@ccclass('R01GameBootstrap')
export class GameBootstrap extends Component {
    private status: Label | null = null;
    private exploration: Node | null = null;
    private travelAction: Label | null = null;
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
    private themeStamp = '';
    private objective: Label | null = null;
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
    onLoad(): void {
        if (AppContext.application) { this.node.destroy(); return; }
        const camera = this.node.getComponentInChildren(Camera)!;
        camera.priority = 100; camera.visibility = Layers.Enum.UI_2D; camera.clearFlags = 6;
        director.addPersistRootNode(this.node);
        if (!this.node.getComponent(UILoad)) this.node.addComponent(UILoad);
        this.panel = new FieldPanel(this.node);
        this.hud = new Node('FieldHudPlates'); this.hud.layer = Layers.Enum.UI_2D; this.node.addChild(this.hud);
        this.plate(0,334,1168,44);
        this.plate(0,-323,1168,65);
        this.fieldTitle = this.label('GameTitle', -266, 334, 602, 30, 21);
        this.fieldTitle.horizontalAlign = 0;
        this.fieldTitle.string = '重装机兵世界　 /　 第一章　归途';
        this.status = this.label('GameStatus', 0, -323, 1116, 60, 16);
        this.status.horizontalAlign = 0; this.status.lineHeight = 18;
        this.objective = this.label('Objective', 0, 300, 1008, 27, 18);
        this.objective.horizontalAlign = 0;
        for (const [name, x, action] of [
            ['保存', 205, () => this.save()], ['读取', 300, () => { void this.load(false); }],
            ['备份', 395, () => { void this.load(true); }], ['重试', 505, () => { void this.retry(); }],
        ] as Array<[string, number, () => void]>) {
            const label = this.label(`Menu${name}`, x, 334, 90, 36, 17); label.string = name;
            label.node.on(Node.EventType.TOUCH_END, action, this); this.menus[name] = label;
        }
        this.exploration = new Node('ExplorationControls'); this.exploration.layer = Layers.Enum.UI_2D; this.node.addChild(this.exploration);
        const pad: Array<{facing:Facing;area:UITransform}> = [];
        const direction = (text: string, x: number, y: number, facing: Facing): void => {
            this.plate(x,y,42,40,this.exploration!);
            const label = this.label(`Move${facing}`, x, y, 42, 40, 23, this.exploration!); label.string = text;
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
        for (const [text, x, y, action] of [['交互 E', -574, 220, () => this.interact()], ['乘降 V', -574, 171, () => this.toggleMode()],
            ['整备 I', 574, 220, () => this.fieldMenu()], ['地图 M', 574, 171, () => this.openMap()]] as Array<[string, number, number, () => void]>) {
            const plate = this.plate(x,y,102,42,this.exploration);
            const label = this.label(text, x, y, 102, 42, 17, this.exploration); label.string = text;
            if (text === '乘降 V') { this.travelAction = label; this.travelPlate = plate; }
            label.node.on(Node.EventType.TOUCH_END, action, this);
        }
        this.plate(-574,122,102,42,this.exploration);
        const journal = this.label('Journal',-574,122,102,42,17,this.exploration); journal.string = '手记 J';
        journal.node.on(Node.EventType.TOUCH_END, () => this.journal(), this);
        this.plate(574,122,102,42,this.exploration);
        this.collisionButton = this.label('CollisionDebug',574,122,102,42,16,this.exploration);
        this.collisionButton.string = '通行 F3';
        this.collisionButton.node.on(Node.EventType.TOUCH_END, this.toggleCollisionDebug, this);
        this.collisionLegend = new Node('CollisionLegend');
        this.collisionLegend.layer = Layers.Enum.UI_2D;
        this.exploration.addChild(this.collisionLegend);
        this.collisionLegend.setPosition(0,-269);
        this.plate(0,0,776,31,this.collisionLegend);
        fieldCollisionKinds.forEach((kind,i) => {
            const label = this.label('CollisionKey.'+kind,-320+i*106,0,100,25,16,this.collisionLegend);
            label.string = '■ '+fieldCollisionLabels[kind]; label.color = new Color().fromHEX(fieldCollisionColors[kind]);
        });
        this.collisionFootprint = this.label('CollisionFootprint',203,0,350,25,15,this.collisionLegend);
        this.collisionLegend.active = false;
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
            const app = this.createApplication();
            this.attach(app);
            if (await app.start()) {
                discardObsoleteChapterSaves(sys.localStorage, SAVE_SLOT);
                this.message = this.frame!.snapshot.map.mapId === 'r01_lab'
                    ? '手腕上的编号还在。终端闪着“适配失败，移交回收”。　方向键 / WASD 移动，靠近地标按 E。'
                    : '沿主路回锈河镇。方向键 / WASD 移动，E 交互，V 乘降。';
            }
        } catch (error) {
            this.message = `初始化失败：${String(error)}；点击“重试”重新加载。`;
            if (!AppContext.application) { this.assets?.dispose(); this.assets = null; }
        } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    private createApplication(restored?: unknown): GameApplication {
        const assets = this.assets!;
        let app: GameApplication;
        app = new GameApplication(assets.content.maps, new CocosV1ScenePort(() => app, assets), 0x524f31, restored, undefined, assets.worldChunks);
        return app;
    }
    private attach(app: GameApplication): void {
        this.off?.();
        this.panel.close();
        this.liftUntil = 0;
        AppContext.application = app; this.ownsApplication = true;
        if (!this.battleView) this.battleView = this.node.addComponent(BattlePresenter);
        this.battleView.bind(app, this.assets!);
        this.off = app.subscribeUpdates(update => {
            this.frame = update;
            const { snapshot, events, scene } = update;
            const previousCollision = this.collision;
            if (snapshot.battle || snapshot.pending || scene.busy) this.clearKeys();
            events.forEach(event => {
                if (event.type === 'Blocked') { this.collision = String(event.data.text || ''); return; }
                if (event.type === 'Moved' || event.type === 'PositionAdvanced' || event.type === 'TravelModeChanged') this.collision = '';
                if (typeof event.data.text !== 'string') return;
                this.collision = '';
                this.message = event.data.text;
                if (event.type === 'LiftTravel') {
                    this.liftUntil = Date.now() + LIFT_TRAVEL_MS;
                    this.liftDirection = event.data.direction === 'down' ? 'down' : 'up';
                    this.clearKeys();
                    this.panel.close();
                    return;
                }
                if (event.type === 'Story' && !snapshot.battle && !snapshot.pending) {
                    this.clearKeys();
                    if (typeof event.data.id === 'string' && POWER_STORIES.has(event.data.id)) return;
                    const object = update.fieldObjects.find(o => o.id === event.data.id);
                    const inspection = event.presentation?.lines.find(line => line.kind === 'inspect');
                    this.panel.show(object?.label || (inspection?.kind === 'inspect' ? inspection.objectName : '剧情'),this.message);
                }
            });
            if (snapshot.battle || snapshot.pending) this.panel.close();
            const step = events.length === 1 && events[0].type === 'PositionAdvanced' ? events[0] : undefined;
            if (!step || step.data.entered || step.data.tileCompleted || step.data.turned || previousCollision) this.refresh();
        });
    }
    private refresh(): void {
        if (!this.status?.isValid) return;
        const frame = this.frame, s = frame?.snapshot;
        // Exploration labels can contain multiline event logs; stop rendering
        // them during battle rather than relying on an overlay to clip overflow.
        this.node.children.forEach(node => { const label = node.getComponent(Label); if (label) label.enabled = !s?.battle; });
        this.hud.active = !s?.battle;
        const stable = !!frame && !this.liftUntil && !this.loading && !frame.scene.busy && !frame.scene.blocked && !s!.battle;
        const menuEnabled: Record<string, boolean> = { 保存: stable, 读取: stable, 备份: stable,
            重试: !this.loading && !frame?.scene.busy && (!frame || !!frame.scene.lastError || frame.scene.blocked) };
        Object.keys(this.menus).forEach(name => { this.menus[name].color = menuEnabled[name] ? new Color(255, 236, 181) : new Color(115, 125, 130); });
        if (this.exploration) this.exploration.active = !!s && !s.battle && !this.loading;
        if (!frame || !s || !this.assets) { this.paintHud(worldFieldTheme); this.status.string = this.message; return; }
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const vehicle = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
        const inventory = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        const liftDestination = this.liftDirection === 'down' ? '下层隔离室' : '上层维护库';
        this.objective!.string = '当前目标　' + (this.liftUntil ? `搭乘升降台前往${liftDestination}` : chapterObjective(s));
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
        const nearby = frame.nearby;
        const hint = nearby.length && !this.liftUntil ? '　E 调查 · '+nearby[0].label+(nearby.length>1 ? '（附近 '+nearby.length+' 处）' : '') : '';
        const location = this.liftUntil ? '乘梯' : `${driving ? '驾驶' : '步行'} (${hero.position!.x},${hero.position!.y})`;
        const liftStatus = this.liftDirection === 'down' ? '升降台下行…' : '升降台上行…';
        this.status.string = `${location}　Lv.${hero.actor!.level}　HP ${hero.actor!.hp}/${hero.actor!.maxHp}${car}　${inventory.money}G\n${this.liftUntil ? liftStatus : this.loading || frame.scene.busy ? '加载场景中…' : frame.scene.lastError ? `场景加载失败：${frame.scene.lastError}；点击“重试”。` : this.waitingForChunk ? '区块加载中…' : this.collision || this.message}\n${encounterStatus(map, hero.position!, s.flags, s.map.encounterDistance, s.map.safeDistance)}${hint}`;
    }
    private plate(x: number, y: number, width: number, height: number, parent = this.hud): Node {
        const node = new Node('FieldHudPlate'); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x,y);
        node.addComponent(UITransform).setContentSize(width,height);
        this.plates.push({graphics:node.addComponent(Graphics),width,height}); return node;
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
        this.objective!.color = new Color().fromHEX(theme.accent);
        this.panel.setTheme(theme);
    }
    private label(name: string, x: number, y: number, width: number, height: number, fontSize: number, parent = this.node): Label {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        const label = node.addComponent(Label); label.fontSize = fontSize; label.lineHeight = fontSize + 6;
        label.color = new Color().fromHEX(fieldText); return label;
    }
    private canExplore(): boolean {
        const frame = this.frame;
        return !!frame && !this.liftUntil && !this.panel.active && !this.loading && !frame.scene.busy && !frame.scene.blocked && !frame.snapshot.battle;
    }
    private direction(key: KeyCode): Facing | undefined {
        return ({ [KeyCode.ARROW_UP]: 'north', [KeyCode.KEY_W]: 'north', [KeyCode.ARROW_RIGHT]: 'east', [KeyCode.KEY_D]: 'east', [KeyCode.ARROW_DOWN]: 'south', [KeyCode.KEY_S]: 'south', [KeyCode.ARROW_LEFT]: 'west', [KeyCode.KEY_A]: 'west' } as Record<number, Facing>)[key];
    }
    private keyDown(event: EventKeyboard): void {
        const k = event.keyCode;
        if (this.held.has(k)) return;
        this.held.add(k);
        if (this.frame?.snapshot.battle) {
            if (k >= KeyCode.DIGIT_1 && k <= KeyCode.DIGIT_6) this.battleView?.keyboard(k-KeyCode.DIGIT_1);
            else if (k === KeyCode.ENTER) this.battleView?.keyboard('confirm');
            else if (k === KeyCode.ESCAPE) this.battleView?.keyboard('back');
            else if (k === KeyCode.SPACE) this.battleView?.keyboard('skip');
            return;
        }
        if (this.panel.active) {
            if (k === KeyCode.ESCAPE) this.panel.back();
            else if (this.panel.enteringName) return;
            else if (k === KeyCode.KEY_X || (k === KeyCode.KEY_M && this.panel.surveying)) this.panel.close();
            else if (k === KeyCode.KEY_E || k === KeyCode.ENTER) this.panel.confirm();
            else if (k === KeyCode.ARROW_DOWN || k === KeyCode.KEY_S) this.panel.moveFocus(1);
            else if (k === KeyCode.ARROW_UP || k === KeyCode.KEY_W) this.panel.moveFocus(-1);
            else if (k === KeyCode.ARROW_RIGHT || k === KeyCode.KEY_D) this.panel.turn(1);
            else if (k === KeyCode.ARROW_LEFT || k === KeyCode.KEY_A) this.panel.turn(-1);
            else if (k >= KeyCode.DIGIT_1 && k <= KeyCode.DIGIT_5) this.panel.choose(k-KeyCode.DIGIT_1);
            return;
        }
        if (k === KeyCode.KEY_R) { void this.retry(); return; }
        if (!this.canExplore()) return;
        const direction = this.direction(k);
        if (direction) this.holdDirection(k,direction);
        if (event.keyCode === KeyCode.KEY_E) this.interact();
        if (event.keyCode === KeyCode.KEY_V) this.toggleMode();
        if (event.keyCode === KeyCode.KEY_I) this.fieldMenu();
        if (event.keyCode === KeyCode.KEY_M) this.openMap();
        if (event.keyCode === KeyCode.KEY_J) this.journal();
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
    private releaseInput(): void { this.held.clear(); this.clearKeys(); }
    private send(command: PlayerCommand): void {
        if (!this.canExplore()) return;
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
    private interact(): void {
        if (!this.canExplore() || !this.assets) return;
        this.collision = '';
        const objects = this.frame!.nearby;
        if (!objects.length) { this.message = '附近没有可交互的对象。靠近人物、设施或调查标记后按 E。'; this.refresh(); return; }
        this.clearKeys();
        const choose = ({ id, label }: typeof objects[number]) => {
            this.panel.close(); const app = AppContext.application!;
            const result = app.send({ type:'Interact',objectId:id });
            if (!result.ok) { this.message = result.error || '交互失败'; this.refresh(); return; }
            if (!this.frame!.snapshot.battle && !this.frame!.snapshot.pending) this.fieldMenu(id, false, label);
        };
        if (objects.length === 1) choose(objects[0]);
        else this.panel.show('调查附近','选择要交谈的人或调查的位置。',objects.map(o => ({ label:o.label, select:() => choose(o) })));
    }
    private openMap(): void {
        if (!this.canExplore() || !this.assets) return;
        this.clearKeys(); const s = this.frame!.snapshot;
        this.panel.map(this.assets.content.maps[s.map.mapId],s,this.assets.content.views[s.map.mapId]);
    }
    private journal(): void {
        if (!this.canExplore()) return;
        const s = this.frame!.snapshot;
        this.clearKeys();
        this.panel.show('旅行手记',journeyRecord(s)+'\n\n当前目标　'+chapterObjective(s));
    }
    private fieldMenu(id?: string, keepPage = false, resultLabel?: string): void {
        const app = AppContext.application, frame = this.frame;
        if (!app || !frame || !this.assets || this.liftUntil || this.loading || frame.scene.busy || frame.snapshot.battle) return;
        this.clearKeys();
        const s = frame.snapshot, map = this.assets.content.maps[s.map.mapId], object = frame.fieldObjects.find(o => o.id === id);
        if (id && !object && !resultLabel) { this.panel.close(); return; }
        const options: FieldOption[] = chapterActions(s,map,id,object ?? null).map(o => ({...o,select:() => {
            const r = app.send(o.command);
            if (!r.ok) this.message = r.error || '操作未完成';
            this.fieldMenu(id,true); this.refresh();
        }}));
        if (id) options.unshift(...conversationTopics(id,s,map.parentTownId).map(topic => ({label:topic.label,
            select:() => { this.message=topic.text; this.fieldMenu(id); this.refresh(); }})));
        const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        if (!id && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)) options.push({label:'为战车命名', detail:vehicleName(tank.vehicle!), select:() =>
            this.panel.rename(vehicleName(tank.vehicle!),name => {
                const r = app.send({type:'Equipment',action:'name',name});
                if (!r.ok) return r.error || '命名失败';
                this.fieldMenu(id,true); this.refresh();
            })});
        if (!id) options.push({label:'查看背包', detail:bag.items.length+' 件物品', select:() => this.panel.showBag(bagSummary(s))});
        const body = id ? this.message + (options.length ? '\n持有金钱　'+bag.money+' G' : '')
            : equipmentSummary(s)+'\n持有金钱　'+bag.money+' G　　背包　'+bag.items.length+' 件';
        this.panel.show(object?.label || resultLabel || '队伍整备',body,options,keepPage,keepPage && !id ? this.message : '');
    }
    private save(): void {
        this.clearKeys();
        const app = AppContext.application;
        if (!app || this.liftUntil || this.loading) return;
        try {
            const value = JSON.stringify(app.save());
            const previous = sys.localStorage.getItem(SAVE_SLOT);
            if (previous) sys.localStorage.setItem(BACKUP_SLOT, previous);
            sys.localStorage.setItem(SAVE_SLOT, value);
            this.message = '已保存当前进度。再次保存时会保留上一份备份。';
        } catch (error) { this.message = `保存失败：${String(error)}`; }
        this.refresh();
    }
    private async load(backup: boolean): Promise<void> {
        if (!this.canExplore()) return;
        this.clearKeys();
        const previous = AppContext.application!;
        let candidate: GameApplication | null = null;
        try {
            const value = sys.localStorage.getItem(backup ? BACKUP_SLOT : SAVE_SLOT);
            if (!value) { this.message = backup ? '还没有可读取的备份。' : '还没有存档，请先保存。'; this.refresh(); return; }
            // Validate the complete snapshot before replacing any current app or scene.
            candidate = this.createApplication(JSON.parse(value));
            this.loading = true; this.refresh();
            if (!await candidate.start()) throw new Error(candidate.currentUpdate.scene.lastError || '存档场景加载失败');
            if (!this.isValid) { candidate.dispose(); return; }
            this.attach(candidate); previous.dispose();
            this.message = backup ? '已恢复上一份备份。' : '已读取存档。';
        } catch (error) {
            candidate?.dispose();
            this.message = `读取失败，当前进度已保留：${String(error)}`;
            // Failed launch may replace the view; restore the previous stable application.
            if (candidate && this.isValid) {
                if (AppContext.application === candidate) this.attach(previous);
                await previous.recoverScene();
            }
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
        input.off(Input.EventType.KEY_DOWN, this.keyDown, this); input.off(Input.EventType.KEY_UP, this.keyUp, this);
        game.off(Game.EVENT_HIDE, this.releaseInput, this);
        if (this.ownsApplication) { AppContext.application?.dispose(); AppContext.application = null; AppContext.collisionDebug = false; }
        this.assets?.dispose(); this.assets = null;
    }
}
