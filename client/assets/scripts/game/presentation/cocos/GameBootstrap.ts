import { _decorator, Camera, Color, Component, director, EventKeyboard, game, Game, input, Input, KeyCode, Label, Layers, Node, sys, UITransform } from 'cc';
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

const { ccclass } = _decorator;
const SAVE_SLOT = 'mmw.cocos.v1', BACKUP_SLOT = `${SAVE_SLOT}.backup`;
/** Only main owns application/UI initialization. Region scenes never contain UILoad. */
@ccclass('R01GameBootstrap')
export class GameBootstrap extends Component {
    private status: Label | null = null;
    private exploration: Node | null = null;
    private menus: Record<string, Label> = {};
    private message = '沿主路回锈河镇，在父亲修理铺旁交互报平安并补给。主路和野外都可能遇敌。';
    private assets: V1Resources | null = null;
    private battleView: BattlePresenter | null = null;
    private keys: KeyCode[] = [];
    private touchDirection: Facing | null = null;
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
        this.label('GameTitle', -240, 335, 760, 30, 20).string = '重装机兵世界 / 第一版 · 行走、遇敌、战斗';
        this.status = this.label('GameStatus', 0, -313, 1240, 68, 16);
        this.label('Controls', 0, 302, 1240, 30, 16).string = '方向键 / WASD 移动　E 交互　V 乘降　方向按钮支持长按　R 重试加载';
        for (const [name, x, action] of [
            ['保存', 205, () => this.save()], ['读取', 300, () => { void this.load(false); }],
            ['备份', 395, () => { void this.load(true); }], ['重试', 505, () => { void this.retry(); }],
        ] as Array<[string, number, () => void]>) {
            const label = this.label(`Menu${name}`, x, 335, 92, 36, 17); label.string = `[${name}]`;
            label.node.on(Node.EventType.TOUCH_END, action, this); this.menus[name] = label;
        }
        this.exploration = new Node('ExplorationControls'); this.exploration.layer = Layers.Enum.UI_2D; this.node.addChild(this.exploration);
        const direction = (text: string, x: number, y: number, facing: Facing): void => {
            const label = this.label(`Move${facing}`, x, y, 64, 44, 26, this.exploration!); label.string = text;
            label.node.on(Node.EventType.TOUCH_START, () => {
                if (!this.canExplore()) return;
                this.touchDirection = facing; this.accumulator = 0; this.send({ type: 'Move', direction: facing });
            }, this);
            const release = (): void => { if (this.touchDirection === facing) this.touchDirection = null; this.accumulator = 0; };
            label.node.on(Node.EventType.TOUCH_END, release, this); label.node.on(Node.EventType.TOUCH_CANCEL, release, this);
        };
        direction('↑', 545, -205, 'north'); direction('←', 490, -250, 'west');
        direction('↓', 545, -250, 'south'); direction('→', 600, -250, 'east');
        for (const [text, x, action] of [['交互 E', -565, () => this.interact()], ['乘降 V', -450, () => this.toggleMode()]] as Array<[string, number, () => void]>) {
            const label = this.label(text, x, -250, 110, 44, 20, this.exploration); label.string = `[${text}]`;
            label.node.on(Node.EventType.TOUCH_END, action, this);
        }
        // Register before loading so failed initial resources can also be retried.
        input.on(Input.EventType.KEY_DOWN, this.keyDown, this); input.on(Input.EventType.KEY_UP, this.keyUp, this);
        game.on(Game.EVENT_HIDE, this.clearKeys, this);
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
            if (await app.start()) this.message = '沿主路回锈河镇，在父亲修理铺旁交互报平安并补给。主路和野外都可能遇敌。';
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
        AppContext.application = app; this.ownsApplication = true;
        if (!this.battleView) this.battleView = this.node.addComponent(BattlePresenter);
        this.battleView.bind(app, this.assets!);
        this.off = app.subscribe((snapshot, events) => {
            if (snapshot.battle || snapshot.pending || app.scenes.busy) this.clearKeys();
            events.forEach(event => { if (typeof event.data.text === 'string') this.message = event.data.text; });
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
        this.status.string = `${this.assets.content.maps[s.map.mapId].title}　${hero.driver!.mode === 'drive' ? '驾驶' : '步行'} (${hero.position!.x},${hero.position!.y})　HP ${hero.actor!.hp}/${hero.actor!.maxHp}　SP ${vehicle.sp}/${vehicle.maxSp}　主炮 ${vehicle.ammo}发　${inventory.money}G　经验${hero.actor!.experience || 0}\n${this.loading || app.scenes.busy ? '加载场景中…' : app.scenes.lastError ? `场景加载失败：${app.scenes.lastError}；点击“重试”。` : this.message}\n${encounterStatus(this.assets.content.maps[s.map.mapId], hero.position!, s.flags, s.map.encounterDistance, s.map.safeDistance)}`;
    }
    private label(name: string, x: number, y: number, width: number, height: number, fontSize: number, parent = this.node): Label {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        const label = node.addComponent(Label); label.fontSize = fontSize; label.lineHeight = fontSize + 6; return label;
    }
    private canExplore(): boolean {
        const app = AppContext.application;
        return !!app && !this.loading && !app.scenes.busy && !app.scenes.blocked && !app.snapshot.battle;
    }
    private direction(key: KeyCode): Facing | undefined {
        return ({ [KeyCode.ARROW_UP]: 'north', [KeyCode.KEY_W]: 'north', [KeyCode.ARROW_RIGHT]: 'east', [KeyCode.KEY_D]: 'east', [KeyCode.ARROW_DOWN]: 'south', [KeyCode.KEY_S]: 'south', [KeyCode.ARROW_LEFT]: 'west', [KeyCode.KEY_A]: 'west' } as Record<number, Facing>)[key];
    }
    private keyDown(event: EventKeyboard): void {
        if (event.keyCode === KeyCode.KEY_R) { void this.retry(); return; }
        if (!this.canExplore() || this.keys.includes(event.keyCode)) return;
        this.keys.push(event.keyCode);
        const direction = this.direction(event.keyCode);
        if (direction) { this.accumulator = 0; this.send({ type: 'Move', direction }); }
        if (event.keyCode === KeyCode.KEY_E) this.interact();
        if (event.keyCode === KeyCode.KEY_V) this.toggleMode();
    }
    private keyUp(event: EventKeyboard): void { this.keys = this.keys.filter(key => key !== event.keyCode); }
    private clearKeys(): void { this.keys = []; this.touchDirection = null; this.accumulator = 0; }
    private send(command: PlayerCommand): void {
        if (!this.canExplore()) return;
        const result = AppContext.application!.send(command);
        if (!result.ok) { this.message = result.error || '命令失败'; this.refresh(); }
    }
    private toggleMode(): void {
        if (!this.canExplore()) return;
        const hero = AppContext.application!.snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        this.send({ type: 'ChangeTravelMode', mode: hero.driver!.mode === 'drive' ? 'walk' : 'drive' });
    }
    private interact(): void {
        if (!this.canExplore() || !this.assets) return;
        const s = AppContext.application!.snapshot;
        const p = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
        const resolved = s.mapChanges[s.map.mapId]?.resolvedIds || [];
        const object = this.assets.content.maps[s.map.mapId].objects.filter(o => (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id)).sort((a, b) =>
            Number(b.kind === 'facility' || b.kind === 'visible-enemy') - Number(a.kind === 'facility' || a.kind === 'visible-enemy')).find(o => p.x >= o.x - 1 && p.x < o.x + o.width + 1 && p.y >= o.y - 1 && p.y < o.y + o.height + 1);
        if (object) this.send({ type: 'Interact', objectId: object.id });
        else { this.message = '附近没有可交互的对象。请靠近地图地标或设施后重试。'; this.refresh(); }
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
        if (!this.canExplore()) { this.clearKeys(); return; }
        const direction = this.touchDirection || [...this.keys].reverse().map(key => this.direction(key)).find(Boolean);
        if (!direction) { this.accumulator = 0; return; }
        this.accumulator += Math.min(dt, 0.1);
        if (this.accumulator >= MAP_MOVE_REPEAT_SECONDS) { this.accumulator -= MAP_MOVE_REPEAT_SECONDS; this.send({ type: 'Move', direction }); }
    }
    onDestroy(): void {
        this.off?.(); this.clearKeys();
        input.off(Input.EventType.KEY_DOWN, this.keyDown, this); input.off(Input.EventType.KEY_UP, this.keyUp, this);
        game.off(Game.EVENT_HIDE, this.clearKeys, this);
        if (this.ownsApplication) { AppContext.application?.dispose(); AppContext.application = null; }
        this.assets?.dispose(); this.assets = null;
    }
}
