import { _decorator, Camera, Component, director, EventKeyboard, game, Game, input, Input, KeyCode, Label, Layers, Node, UITransform } from 'cc';
import UILoad from '../../../load';
import { GameApplication } from '../../application/GameApplication';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import { CocosV1ScenePort } from '../../infrastructure/cocos/CocosV1ScenePort';
import { loadV1Resources } from '../../infrastructure/cocos/V1Resources';
import type { V1Resources } from '../../infrastructure/cocos/V1Resources';
import { BattlePresenter } from './BattlePresenter';
import type { Facing } from '../../content/definitions/MapDefinition';
import type { PlayerCommand } from '../../simulation/contracts/Contracts';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';

const { ccclass } = _decorator;
/** Only main owns application/UI initialization. Region scenes never contain UILoad. */
@ccclass('R01GameBootstrap')
export class GameBootstrap extends Component {
    private status: Label | null = null;
    private message = '沿主路回家，找父亲补给后出镇探索；方向键移动，E交互，V乘降。';
    private assets: V1Resources | null = null;
    private keys: KeyCode[] = [];
    private accumulator = 0;
    private off: (() => void) | null = null;
    private ownsApplication = false;
    onLoad(): void {
        if (AppContext.application) { this.node.destroy(); return; }
        // Keep the original Canvas and its UI framework alive exactly once.
        this.node.getComponentInChildren(Camera)!.priority = 100;
        this.node.getComponentInChildren(Camera)!.visibility = Layers.Enum.UI_2D;
        this.node.getComponentInChildren(Camera)!.clearFlags = 6;
        director.addPersistRootNode(this.node);
        if (!this.node.getComponent(UILoad)) this.node.addComponent(UILoad);
        const title = this.label('PrototypeTitle', 0, 330, 1250, 28, 20);
        title.string = '重装机兵世界 / 第一版 · 行走、遇敌、战斗';
        this.status = this.label('PrototypeStatus', 0, -313, 1240, 68, 16);
        this.label('Controls', 0, 302, 1240, 30, 16).string = '方向键 / WASD 移动　E 交互　V 乘降　R 重试加载　下方方向按钮可触控';
        const button = (text: string, x: number, y: number, action: () => void): void => {
            const label = this.label(text, x, y, 64, 44, 26); label.string = text;
            label.node.on(Node.EventType.TOUCH_END, action, this);
        };
        button('↑', 545, -205, () => this.send({ type: 'Move', direction: 'north' }));
        button('←', 490, -250, () => this.send({ type: 'Move', direction: 'west' }));
        button('↓', 545, -250, () => this.send({ type: 'Move', direction: 'south' }));
        button('→', 600, -250, () => this.send({ type: 'Move', direction: 'east' }));
        button('E', -590, -250, () => this.interact()); button('V', -530, -250, () => this.toggleMode());
        this.status.string = '正在加载第一版地图与角色资源…';
        void this.initialize().catch(error => { if (this.status?.isValid) this.status.string = `初始化失败：${String(error)}`; });
    }
    private async initialize(): Promise<void> {
        const assets = await loadV1Resources();
        if (!this.isValid) { assets.dispose(); return; }
        this.assets = assets;
        let app: GameApplication;
        app = new GameApplication(assets.content.maps, new CocosV1ScenePort(() => app, assets));
        AppContext.application = app; this.ownsApplication = true;
        this.node.addComponent(BattlePresenter).bind(app, assets);
        this.off = app.subscribe((snapshot, events) => {
            const hero = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
            const vehicle = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
            const inventory = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
            events.forEach(event => { if (typeof event.data.text === 'string') this.message = event.data.text; });
            this.status!.string = `${assets.content.maps[snapshot.map.mapId].title}　${hero.driver!.mode === 'drive' ? '驾驶' : '步行'} (${hero.position!.x},${hero.position!.y})　HP ${hero.actor!.hp}/${hero.actor!.maxHp}　SP ${vehicle.sp}/${vehicle.maxSp}　主炮 ${vehicle.ammo}发　${inventory.money}G　经验${hero.actor!.experience || 0}\n${app.scenes.busy ? '加载场景…' : app.scenes.lastError || this.message}`;
        });
        input.on(Input.EventType.KEY_DOWN, this.keyDown, this); input.on(Input.EventType.KEY_UP, this.keyUp, this);
        game.on(Game.EVENT_HIDE, this.clearKeys, this);
        await app.start();
    }
    private label(name: string, x: number, y: number, width: number, height: number, fontSize: number): Label {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; this.node.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        const label = node.addComponent(Label); label.fontSize = fontSize; label.lineHeight = fontSize + 6; return label;
    }
    private direction(key: KeyCode): Facing | undefined {
        return ({ [KeyCode.ARROW_UP]: 'north', [KeyCode.KEY_W]: 'north', [KeyCode.ARROW_RIGHT]: 'east', [KeyCode.KEY_D]: 'east', [KeyCode.ARROW_DOWN]: 'south', [KeyCode.KEY_S]: 'south', [KeyCode.ARROW_LEFT]: 'west', [KeyCode.KEY_A]: 'west' } as Record<number, Facing>)[key];
    }
    private keyDown(event: EventKeyboard): void {
        if (this.keys.includes(event.keyCode)) return;
        this.keys.push(event.keyCode);
        const direction = this.direction(event.keyCode);
        if (direction) this.send({ type: 'Move', direction });
        if (event.keyCode === KeyCode.KEY_E) this.interact();
        if (event.keyCode === KeyCode.KEY_V) this.toggleMode();
        if (event.keyCode === KeyCode.KEY_R) void AppContext.application?.scenes.recover();
    }
    private keyUp(event: EventKeyboard): void { this.keys = this.keys.filter(key => key !== event.keyCode); }
    private clearKeys(): void { this.keys = []; }
    private send(command: PlayerCommand): void {
        const result = AppContext.application?.send(command);
        if (result && !result.ok) this.message = result.error || '命令失败';
    }
    private toggleMode(): void {
        if (!AppContext.application) return;
        const hero = AppContext.application!.snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        this.send({ type: 'ChangeTravelMode', mode: hero.driver!.mode === 'drive' ? 'walk' : 'drive' });
    }
    private interact(): void {
        if (!AppContext.application || !this.assets) return;
        const snapshot = AppContext.application!.snapshot;
        const p = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
        const object = this.assets.content.maps[snapshot.map.mapId].objects.filter(o => !o.unlockFlag || snapshot.flags[o.unlockFlag]).sort((a, b) =>
            Number(b.kind === 'facility' || b.kind === 'visible-enemy') - Number(a.kind === 'facility' || a.kind === 'visible-enemy')).find(o => p.x >= o.x - 1 && p.x < o.x + o.width + 1 && p.y >= o.y - 1 && p.y < o.y + o.height + 1);
        if (object) this.send({ type: 'Interact', objectId: object.id });
    }
    update(dt: number): void {
        // Presentation input sampling; no background catch-up and no frame-driven random draws.
        if (AppContext.application?.scenes.busy || AppContext.application?.snapshot.battle) { this.clearKeys(); this.accumulator = 0; return; }
        this.accumulator += Math.min(dt, 0.1);
        if (this.accumulator >= 0.14) {
            this.accumulator = 0;
            const direction = this.direction(this.keys[this.keys.length - 1]); if (direction) this.send({ type: 'Move', direction });
        }
    }
    onDestroy(): void {
        this.off?.();
        input.off(Input.EventType.KEY_DOWN, this.keyDown, this); input.off(Input.EventType.KEY_UP, this.keyUp, this);
        game.off(Game.EVENT_HIDE, this.clearKeys, this);
        if (this.ownsApplication) { AppContext.application?.dispose(); AppContext.application = null; }
        this.assets?.dispose(); this.assets = null;
    }
}
