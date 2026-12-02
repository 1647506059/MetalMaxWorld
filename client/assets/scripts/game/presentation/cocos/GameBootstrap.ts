import { _decorator, Camera, Color, Component, director, EventKeyboard, EventTouch, game, Game, input, Input, KeyCode, Label, Layers, Node, sys, UITransform } from 'cc';
import UILoad from '../../../load';
import { GameApplication } from '../../application/GameApplication';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import { CocosV1ScenePort } from '../../infrastructure/cocos/CocosV1ScenePort';
import { loadV1Resources } from '../../infrastructure/cocos/V1Resources';
import type { V1Resources } from '../../infrastructure/cocos/V1Resources';
import { BattlePresenter } from './BattlePresenter';
import { encounterStatus } from '../shared/EncounterStatus';
import { MAP_MOVE_REPEAT_SECONDS } from '../shared/MapScale';
import type { Facing } from '../../content/definitions/MapDefinition';
import type { PlayerCommand } from '../../simulation/contracts/Contracts';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import { chapterObjective } from '../../simulation/systems/ChapterSystem';
import { chapterActions, equipmentSummary } from '../../simulation/ChapterServices';
import { vehicleName } from '../../simulation/systems/VehicleSystem';
import { bagSummary, conversationTopics, heldTravelDirection, journeyRecord, nearbyObjects } from '../shared/FieldGuide';
import { FieldPanel } from './FieldPanel';
import type { FieldOption } from './FieldPanel';

const { ccclass } = _decorator;
const SAVE_SLOT = 'mmw.cocos.v1', BACKUP_SLOT = `${SAVE_SLOT}.backup`;
/** Only main owns application/UI initialization. Region scenes never contain UILoad. */
@ccclass('R01GameBootstrap')
export class GameBootstrap extends Component {
    private status: Label | null = null;
    private exploration: Node | null = null;
    private travelAction: Label | null = null;
    private menus: Record<string, Label> = {};
    private message = '';
    private collision = '';
    private panel!: FieldPanel;
    private objective: Label | null = null;
    private assets: V1Resources | null = null;
    private battleView: BattlePresenter | null = null;
    private held = new Set<KeyCode>();
    private directionHolds: Array<{source:string|KeyCode;facing:Facing}> = [];
    private padTouches = new Set<string>();
    private accumulator = 0;
    private off: (() => void) | null = null;
    private ownsApplication = false;
    private loading = false;
    onLoad(): void {
        if (AppContext.application) { this.node.destroy(); return; }
        const camera = this.node.getComponentInChildren(Camera)!;
        camera.priority = 100; camera.visibility = Layers.Enum.UI_2D; camera.clearFlags = 6;
        director.addPersistRootNode(this.node);
        if (!this.node.getComponent(UILoad)) this.node.addComponent(UILoad);
        this.panel = new FieldPanel(this.node);
        this.label('GameTitle', -268, 335, 690, 30, 20).string = '重装机兵世界　 /　 第一章　归途';
        this.status = this.label('GameStatus', 0, -313, 1240, 68, 16);
        this.objective = this.label('Objective', 0, 303, 1220, 32, 19);
        this.objective.color = new Color(255,224,158);
        for (const [name, x, action] of [
            ['保存', 205, () => this.save()], ['读取', 300, () => { void this.load(false); }],
            ['备份', 395, () => { void this.load(true); }], ['重试', 505, () => { void this.retry(); }],
        ] as Array<[string, number, () => void]>) {
            const label = this.label(`Menu${name}`, x, 335, 92, 36, 17); label.string = `[${name}]`;
            label.node.on(Node.EventType.TOUCH_END, action, this); this.menus[name] = label;
        }
        this.exploration = new Node('ExplorationControls'); this.exploration.layer = Layers.Enum.UI_2D; this.node.addChild(this.exploration);
        const pad: Array<{facing:Facing;area:UITransform}> = [];
        const direction = (text: string, x: number, y: number, facing: Facing): void => {
            const label = this.label(`Move${facing}`, x, y, 56, 50, 26, this.exploration!); label.string = text;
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
        direction('↑', 545, -198, 'north'); direction('←', 488, -249, 'west');
        direction('↓', 545, -249, 'south'); direction('→', 602, -249, 'east');
        for (const [text, x, action] of [['交互 E', -565, () => this.interact()], ['乘降 V', -565, () => this.toggleMode()],
            ['整备 I', 565, () => this.fieldMenu()], ['地图 M', 565, () => this.openMap()]] as Array<[string, number, () => void]>) {
            const label = this.label(text, x, text === '交互 E' || text === '整备 I' ? 220 : 162, 118, 44, 18, this.exploration); label.string = `[${text}]`;
            if (text === '乘降 V') this.travelAction = label;
            label.node.on(Node.EventType.TOUCH_END, action, this);
        }
        const journal = this.label('Journal',-565,104,118,44,18,this.exploration); journal.string = '[手记 J]';
        journal.node.on(Node.EventType.TOUCH_END, () => this.journal(), this);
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
            if (await app.start()) this.message = app.snapshot.map.mapId === 'r01_lab'
                ? '手腕上的编号还在。终端闪着“适配失败，移交回收”。　方向键 / WASD 移动，靠近地标按 E。'
                : '沿主路回锈河镇。方向键 / WASD 移动，E 交互，V 乘降。';
        } catch (error) {
            this.message = `初始化失败：${String(error)}；点击“重试”重新加载。`;
            if (!AppContext.application) { this.assets?.dispose(); this.assets = null; }
        } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    private createApplication(restored?: unknown): GameApplication {
        const assets = this.assets!;
        let app: GameApplication;
        app = new GameApplication(assets.content.maps, new CocosV1ScenePort(() => app, assets), 0x524f31, restored);
        return app;
    }
    private attach(app: GameApplication): void {
        this.off?.();
        this.panel.close();
        AppContext.application = app; this.ownsApplication = true;
        if (!this.battleView) this.battleView = this.node.addComponent(BattlePresenter);
        this.battleView.bind(app, this.assets!);
        this.off = app.subscribe((snapshot, events) => {
            if (snapshot.battle || snapshot.pending || app.scenes.busy) this.clearKeys();
            events.forEach(event => {
                if (event.type === 'Blocked') { this.collision = String(event.data.text || ''); return; }
                if (event.type === 'Moved' || event.type === 'TravelModeChanged') this.collision = '';
                if (typeof event.data.text !== 'string') return;
                this.collision = '';
                this.message = event.data.text;
                if (event.type === 'Story' && !snapshot.battle && !snapshot.pending) {
                    this.clearKeys();
                    const object = this.assets!.content.maps[snapshot.map.mapId].objects.find(o => o.id === event.data.id);
                    this.panel.show(object?.label || '剧情',this.message);
                }
            });
            if (snapshot.battle || snapshot.pending) this.panel.close();
            this.refresh();
        });
    }
    private refresh(): void {
        if (!this.status?.isValid) return;
        const app = AppContext.application, s = app?.snapshot;
        // Exploration labels can contain multiline event logs; stop rendering
        // them during battle rather than relying on an overlay to clip overflow.
        this.node.children.forEach(node => { const label = node.getComponent(Label); if (label) label.enabled = !s?.battle; });
        const stable = !!app && !this.loading && !app.scenes.busy && !app.scenes.blocked && !s!.battle;
        const menuEnabled: Record<string, boolean> = { 保存: stable, 读取: stable, 备份: stable,
            重试: !this.loading && !app?.scenes.busy && (!app || !!app.scenes.lastError || app.scenes.blocked) };
        Object.keys(this.menus).forEach(name => { this.menus[name].color = menuEnabled[name] ? new Color(255, 236, 181) : new Color(115, 125, 130); });
        if (this.exploration) this.exploration.active = !!s && !s.battle && !this.loading;
        if (!s || !this.assets || !app) { this.status.string = this.message; return; }
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const vehicle = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
        const inventory = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        this.objective!.string = '当前目标　' + chapterObjective(s);
        const hasTank = !s.flags.R01_WAKE || !!s.flags.R01_FIRST_TANK;
        const driving = hero.driver!.mode === 'drive';
        this.travelAction!.node.active = hasTank;
        this.travelAction!.string = driving ? '[下车 V]' : '[上车 V]';
        const car = hasTank ? '　'+vehicleName(vehicle)+' SP '+vehicle.sp+'/'+vehicle.maxSp+'　主炮 '+vehicle.ammo+'发' : '';
        const map = this.assets.content.maps[s.map.mapId];
        const nearby = nearbyObjects(map,s);
        const hint = nearby.length ? '　E 调查 · '+nearby[0].label+(nearby.length>1 ? '（附近 '+nearby.length+' 处）' : '') : '';
        this.status.string = `${map.title}　${driving ? '驾驶' : '步行'} (${hero.position!.x},${hero.position!.y})　Lv.${hero.actor!.level}　HP ${hero.actor!.hp}/${hero.actor!.maxHp}${car}　${inventory.money}G\n${this.loading || app.scenes.busy ? '加载场景中…' : app.scenes.lastError ? `场景加载失败：${app.scenes.lastError}；点击“重试”。` : this.collision || this.message}\n${encounterStatus(map, hero.position!, s.flags, s.map.encounterDistance, s.map.safeDistance)}${hint}`;
    }
    private label(name: string, x: number, y: number, width: number, height: number, fontSize: number, parent = this.node): Label {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        const label = node.addComponent(Label); label.fontSize = fontSize; label.lineHeight = fontSize + 6; return label;
    }
    private canExplore(): boolean {
        const app = AppContext.application;
        return !!app && !this.panel.active && !this.loading && !app.scenes.busy && !app.scenes.blocked && !app.snapshot.battle;
    }
    private direction(key: KeyCode): Facing | undefined {
        return ({ [KeyCode.ARROW_UP]: 'north', [KeyCode.KEY_W]: 'north', [KeyCode.ARROW_RIGHT]: 'east', [KeyCode.KEY_D]: 'east', [KeyCode.ARROW_DOWN]: 'south', [KeyCode.KEY_S]: 'south', [KeyCode.ARROW_LEFT]: 'west', [KeyCode.KEY_A]: 'west' } as Record<number, Facing>)[key];
    }
    private keyDown(event: EventKeyboard): void {
        const k = event.keyCode;
        if (this.held.has(k)) return;
        this.held.add(k);
        if (AppContext.application?.snapshot.battle) {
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
    }
    private holdDirection(source:string|KeyCode, facing:Facing): void {
        if (this.directionHolds.some(h => h.source === source && h.facing === facing)) return;
        this.releaseDirection(source);
        const previous = this.directionHolds[this.directionHolds.length-1];
        this.directionHolds.push({source,facing});
        if (previous?.facing === facing) return;
        this.accumulator = 0; this.send({type:'Move',direction:facing});
    }
    private releaseDirection(source:string|KeyCode): void {
        this.directionHolds = this.directionHolds.filter(h => h.source !== source);
        if (!this.directionHolds.length) this.accumulator = 0;
    }
    private keyUp(event: EventKeyboard): void { this.held.delete(event.keyCode); this.releaseDirection(event.keyCode); }
    private clearKeys(): void { this.directionHolds = []; this.padTouches.clear(); this.accumulator = 0; this.collision = ''; }
    private releaseInput(): void { this.held.clear(); this.clearKeys(); }
    private send(command: PlayerCommand): void {
        if (!this.canExplore()) return;
        const result = AppContext.application!.send(command);
        if (!result.ok) { this.collision = ''; this.message = result.error || '命令失败'; this.refresh(); }
    }
    private toggleMode(): void {
        if (!this.canExplore()) return;
        const hero = AppContext.application!.snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        this.send({ type: 'ChangeTravelMode', mode: hero.driver!.mode === 'drive' ? 'walk' : 'drive' });
    }
    private interact(): void {
        if (!this.canExplore() || !this.assets) return;
        this.collision = '';
        const s = AppContext.application!.snapshot;
        const objects = nearbyObjects(this.assets.content.maps[s.map.mapId],s);
        if (!objects.length) { this.message = '附近没有可交互的对象。靠近人物、设施或调查标记后按 E。'; this.refresh(); return; }
        this.clearKeys();
        const choose = (id: string) => {
            this.panel.close(); const app = AppContext.application!;
            const result = app.send({ type:'Interact',objectId:id });
            if (!result.ok) { this.message = result.error || '交互失败'; this.refresh(); return; }
            if (!app.snapshot.battle && !app.snapshot.pending) this.fieldMenu(id);
        };
        if (objects.length === 1) choose(objects[0].id);
        else this.panel.show('调查附近','选择要交谈的人或调查的位置。',objects.map(o => ({ label:o.label, select:() => choose(o.id) })));
    }
    private openMap(): void {
        if (!this.canExplore() || !this.assets) return;
        this.clearKeys(); const s = AppContext.application!.snapshot;
        this.panel.map(this.assets.content.maps[s.map.mapId],s,this.assets.content.views[s.map.mapId]);
    }
    private journal(): void {
        if (!this.canExplore()) return;
        const s = AppContext.application!.snapshot;
        this.clearKeys();
        this.panel.show('旅行手记',journeyRecord(s)+'\n\n当前目标　'+chapterObjective(s));
    }
    private fieldMenu(id?: string, keepPage = false): void {
        const app = AppContext.application;
        if (!app || !this.assets || this.loading || app.scenes.busy || app.snapshot.battle) return;
        this.clearKeys();
        const s = app.snapshot, map = this.assets.content.maps[s.map.mapId], object = map.objects.find(o => o.id === id);
        const options: FieldOption[] = chapterActions(s,map,id).map(o => ({...o,select:() => {
            const r = app.send(o.command);
            if (!r.ok) this.message = r.error || '操作未完成';
            this.fieldMenu(id,true); this.refresh();
        }}));
        if (id) for (const topic of conversationTopics(id,s)) options.unshift({label:topic.label,
            select:() => { this.message=topic.text; this.fieldMenu(id); this.refresh(); }});
        const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
        if (!id && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)) options.push({label:'为战车命名', detail:vehicleName(tank.vehicle!), select:() =>
            this.panel.rename(vehicleName(tank.vehicle!),name => {
                const r = app.send({type:'Equipment',action:'name',name});
                if (!r.ok) return r.error || '命名失败';
                this.fieldMenu(id,true); this.refresh();
            })});
        if (!id) options.push({label:'查看背包', detail:bag.items.length+' 件物品', select:() => this.panel.showBag(bagSummary(s))});
        const body = object ? this.message + (options.length ? '\n持有金钱　'+bag.money+' G' : '')
            : equipmentSummary(s)+'\n持有金钱　'+bag.money+' G　　背包　'+bag.items.length+' 件';
        this.panel.show(object?.label || '队伍整备',body,options,keepPage,keepPage && !object ? this.message : '');
    }
    private save(): void {
        this.clearKeys();
        const app = AppContext.application;
        if (!app || this.loading) return;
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
            if (!await candidate.start()) throw new Error(candidate.scenes.lastError || '存档场景加载失败');
            if (!this.isValid) { candidate.dispose(); return; }
            this.attach(candidate); previous.dispose();
            this.message = backup ? '已恢复上一份备份。' : '已读取存档。';
        } catch (error) {
            candidate?.dispose();
            this.message = `读取失败，当前进度已保留：${String(error)}`;
            // Failed launch may replace the view; restore the previous stable application.
            if (candidate && this.isValid) {
                if (AppContext.application === candidate) this.attach(previous);
                await previous.scenes.recover();
            }
        } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    private async retry(): Promise<void> {
        if (this.loading) return;
        const app = AppContext.application;
        if (!app) { await this.initialize(); return; }
        if (app.scenes.busy || app.snapshot.battle || (!app.scenes.lastError && !app.scenes.blocked)) return;
        this.clearKeys(); this.loading = true; this.refresh();
        try { await app.scenes.recover(); } finally { this.loading = false; if (this.isValid) this.refresh(); }
    }
    update(dt: number): void {
        // Sampling affects input cadence only. Every step still uses the normal command API.
        if (this.panel.active || AppContext.application?.snapshot.battle) return;
        if (!this.canExplore()) { this.clearKeys(); return; }
        if (!this.directionHolds.length) { this.accumulator = 0; return; }
        this.accumulator += Math.min(dt, 0.1);
        if (this.accumulator >= MAP_MOVE_REPEAT_SECONDS) {
            this.accumulator -= MAP_MOVE_REPEAT_SECONDS;
            const s = AppContext.application!.snapshot;
            const direction = heldTravelDirection(this.assets!.content.maps[s.map.mapId],s,this.directionHolds.map(h => h.facing));
            if (direction) this.send({type:'Move',direction});
        }
    }
    onDestroy(): void {
        this.off?.(); this.releaseInput();
        input.off(Input.EventType.KEY_DOWN, this.keyDown, this); input.off(Input.EventType.KEY_UP, this.keyUp, this);
        game.off(Game.EVENT_HIDE, this.releaseInput, this);
        if (this.ownsApplication) { AppContext.application?.dispose(); AppContext.application = null; }
        this.assets?.dispose(); this.assets = null;
    }
}
