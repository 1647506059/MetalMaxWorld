import { _decorator, Color, Component, Graphics, Label, Layers, Node, Rect, Sprite, SpriteFrame, UITransform } from 'cc';
import type { GameApplication } from '../../application/GameApplication';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { animationFrame } from '../../infrastructure/cocos/V1Resources';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import { enemies } from '../../content/definitions/BattleDefinition';
const { ccclass } = _decorator;

/** Read-only projection plus command buttons; no damage/rewards in animation callbacks. */
@ccclass('R01BattlePresenter')
export class BattlePresenter extends Component {
    private app!: GameApplication;
    private assets!: V1Resources;
    private root!: Node;
    private title!: Label;
    private status!: Label;
    private log!: Label;
    private party!: Node;
    private enemies: Node[] = [];
    private enemyLabels: Label[] = [];
    private controls: Node[] = [];
    private finish!: Node;
    private off: (() => void) | null = null;
    private frames = new Map<string, SpriteFrame>();
    private clock = 0;
    private attackedAt = -1000;
    private target = '';
    private error = '';
    bind(app: GameApplication, assets: V1Resources): void {
        this.app = app; this.assets = assets;
        this.root = new Node('BattleOverlay'); this.root.layer = Layers.Enum.UI_2D; this.node.addChild(this.root);
        const background = this.root.addComponent(Graphics); background.fillColor = new Color(26, 42, 30, 255);
        background.rect(-640, -295, 1280, 590); background.fill();
        this.title = this.label('BattleTitle', 0, 265, 1100, 30, 22);
        this.party = this.sprite('Party', 365, 90, 288, 192);
        for (let i = 0; i < 3; i++) {
            const node = this.sprite(`Enemy${i}`, -450 + i * 210, 90, 180, 150);
            node.on(Node.EventType.TOUCH_END, () => {
                const units = this.app.snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
                const unit = units[i]?.components.battleUnit; if (unit && unit.hp > 0) this.target = unit.unitId;
            });
            this.enemies.push(node); this.enemyLabels.push(this.label(`EnemyStatus${i}`, -450 + i * 210, -15, 210, 48, 15));
        }
        this.status = this.label('PartyStatus', 340, -40, 480, 48, 16);
        this.log = this.label('BattleLog', 0, -140, 1100, 110, 15);
        const button = (name: string, x: number, action: () => void): Node => {
            const label = this.label(name, x, -250, 155, 38, 18); label.string = `[${name}]`;
            label.node.on(Node.EventType.TOUCH_END, action); return label.node;
        };
        for (const [label, action] of [
            ['主炮', () => this.action({ type: 'Attack', targetId: this.target, weapon: 'main' })],
            ['个人武器', () => this.action({ type: 'Attack', targetId: this.target, weapon: 'personal' })],
            ['防御', () => this.action({ type: 'Defend' })],
            ['应急包', () => this.action({ type: 'Item', itemId: 'heal' })],
            ['维修包', () => this.action({ type: 'Item', itemId: 'repair' })],
            ['逃跑', () => this.action({ type: 'Flee' })],
        ] as Array<[string, () => void]>) this.controls.push(button(label, -480 + this.controls.length * 190, action));
        this.finish = button('返回地图', 0, () => { const battle = app.snapshot.battle; if (battle) app.send({ type: 'FinishBattle', battleId: battle.id }); });
        this.off = app.subscribe((_, events) => {
            if (events.some(e => e.type === 'BattleTurn' && e.data.mainFired)) this.attackedAt = this.clock;
            if (events.some(e => e.type === 'BattleStarted')) { this.attackedAt = -1000; this.error = ''; }
        });
    }
    private label(name: string, x: number, y: number, w: number, h: number, size: number): Label {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; this.root.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(w, h);
        const label = node.addComponent(Label); label.fontSize = size; label.lineHeight = size + 5; return label;
    }
    private sprite(name: string, x: number, y: number, w: number, h: number): Node {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; this.root.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(w, h); node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM; return node;
    }
    private setFrame(node: Node, texture: string, r: FrameRect): void {
        const key = `${texture}.${r.x}.${r.y}.${r.w}.${r.h}`;
        let frame = this.frames.get(key);
        if (!frame) { frame = new SpriteFrame(); frame.texture = this.assets.textures[texture]; frame.rect = new Rect(r.x, r.y, r.w, r.h); this.frames.set(key, frame); }
        node.getComponent(Sprite)!.spriteFrame = frame;
    }
    private action(action: BattleAction): void {
        const battle = this.app.snapshot.battle; if (!battle) return;
        const result = this.app.send({ type: 'BattleAction', battleId: battle.id, action });
        this.error = result.ok ? '' : result.error || '命令失败';
    }
    update(dt: number): void {
        if (!this.app) return; this.clock += Math.min(dt, 0.1) * 1000;
        const s = this.app.snapshot, battle = s.battle;
        this.root.active = !!battle; if (!battle) return;
        this.controls.forEach(n => { n.active = battle.phase === 'command'; }); this.finish.active = battle.phase === 'result';
        const units = s.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy').map(e => e.components.battleUnit!);
        if (!units.some(u => u.unitId === this.target && u.hp > 0)) this.target = units.find(u => u.hp > 0)?.unitId || '';
        this.title.string = battle.phase === 'command' ? `第 ${battle.round + 1} 回合 · 点击敌人选择目标` : ({ victory: '胜利', defeat: '战败', fled: '已脱离' }[battle.outcome!] || '');
        units.forEach((unit, i) => {
            const node = this.enemies[i]; node.active = unit.hp > 0;
            const m = this.assets.monsters.monsters.find(m => m.id === enemies[unit.definitionId].spriteId)!;
            const r = m.frames[Math.floor(this.clock / 340) % 2].rect;
            node.getComponent(UITransform)!.setContentSize(r.width, r.height);
            this.setFrame(node, 'monsters-atlas', { x: r.x, y: r.y, w: r.width, h: r.height });
            this.enemyLabels[i].string = `${unit.unitId === this.target ? '▶ ' : ''}${unit.name}\nHP ${unit.hp}/${unit.maxHp}`;
        });
        for (let i = units.length; i < this.enemies.length; i++) { this.enemies[i].active = false; this.enemyLabels[i].string = ''; }
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
        const driving = hero.driver!.mode === 'drive';
        this.party.getComponent(UITransform)!.setContentSize(driving ? 288 : 128, driving ? 192 : 128);
        const clip = this.clock - this.attackedAt < 440 ? 'battle.left.fire' : 'battle.left.idle';
        this.setFrame(this.party, driving ? 'tank-battle-atlas' : 'hero-atlas', driving ? animationFrame(this.assets.tank, clip, Math.max(0, this.clock - this.attackedAt)) : animationFrame(this.assets.hero, 'escape.left.idle', this.clock));
        const items = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!.items;
        this.status.string = `HP ${hero.actor!.hp}/${hero.actor!.maxHp}　SP ${tank.sp}/${tank.maxSp}\n主炮 ${tank.ammo} 发　应急包${items.filter(i => i.templateId === 'item.heal').length}　维修包${items.filter(i => i.templateId === 'item.repair').length}`;
        this.log.string = this.error || battle.log.slice(-5).join('\n');
    }
    onDestroy(): void { this.off?.(); this.frames.forEach(f => f.destroy()); }
}
