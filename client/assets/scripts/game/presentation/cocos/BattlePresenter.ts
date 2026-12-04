import { _decorator, AudioSource, BlockInputEvents, Color, Component, Graphics, Label, LabelOutline, Layers, Node, Rect, Sprite, SpriteFrame, UITransform } from 'cc';
import type { GameApplication, GameUpdate } from '../../application/GameApplication';
import { battleSupplyCounts } from '../../content/definitions/ChapterItems';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import { vehicleAmmoCapacity, vehicleName } from '../../simulation/systems/VehicleSystem';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import { BattlePlayback } from '../shared/BattlePlayback';
import { battleLog } from '../shared/BattleLog';
import { BattleMenu } from '../shared/BattleMenu';
import { battleEnemySlot, battleRegion, composeBattleScene } from '../shared/BattleScene';
import type { BattleShape } from '../shared/BattleScene';
const { ccclass } = _decorator;
const color = (hex: string, alpha = 1): Color => new Color(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), Math.round(alpha * 255));

/** Cocos host for a shared battlefield and presentation-only action queue. */
@ccclass('R01BattlePresenter')
export class BattlePresenter extends Component {
    private app!: Pick<GameApplication, 'send' | 'sendWhenReady' | 'subscribeUpdates'>;
    private frame?: GameUpdate;
    private assets!: V1Resources;
    private root!: Node;
    private stage!: Node;
    private title!: Label;
    private status!: Label;
    private log!: Label;
    private caption!: Label;
    private commandHeading!: Label;
    private context!: Label;
    private menu = new BattleMenu();
    private menuIds: string[] = [];
    private controls: Node[] = [];
    private available: boolean[] = [];
    private finish!: Node;
    private frames = new Map<string, SpriteFrame>();
    private sprites: Node[] = [];
    private texts: Label[] = [];
    private targets: Node[] = [];
    private background!: Node;
    private under!: Graphics;
    private over!: Graphics;
    private panel!: Graphics;
    private off: (() => void) | null = null;
    private clock = 0;
    private target = '';
    private error = '';
    private playback = new BattlePlayback();
    private showingEncounter = false;
    private returningBattle = false;
    private audio: AudioSource | null = null;

    bind(app: Pick<GameApplication, 'send' | 'sendWhenReady' | 'subscribeUpdates'>, assets: V1Resources): void {
        this.clearView(); this.app = app; this.assets = assets;
        this.root = this.nodeAt(this.node, 'BattleOverlay', 0, 0, 1280, 720);
        this.root.addComponent(BlockInputEvents);
        this.panel = this.root.addComponent(Graphics);
        this.title = this.label(this.root, 'BattleTitle', -185, 331, 750, 34, 22);
        this.stage = this.nodeAt(this.root, 'Battlefield', 0, 83, 960, 400);
        this.background = this.nodeAt(this.stage, 'RegionBackground', 0, 0, 960, 400);
        this.background.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
        this.under = this.nodeAt(this.stage, 'GroundShadows', 0, 0, 960, 400).addComponent(Graphics);
        for (let i = 0; i < 9; i++) {
            const node = this.nodeAt(this.stage, `BattleSprite${i}`, 0, 0, 1, 1);
            node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM; this.sprites.push(node);
        }
        this.over = this.nodeAt(this.stage, 'ProjectilesAndMeters', 0, 0, 960, 400).addComponent(Graphics);
        for (let i = 0; i < 18; i++) this.texts.push(this.label(this.stage, `BattleText${i}`, 0, 0, 330, 36, 16));
        for (let i = 0; i < 3; i++) {
            const node = this.nodeAt(this.stage, `Enemy${i}`, 0, 0, 180, 132);
            node.on(Node.EventType.TOUCH_END, () => {
                const units = this.frame?.snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
                const unit = units?.[i]?.components.battleUnit;
                if (unit) this.choose(`enemy:${unit.unitId}`);
            }); this.targets.push(node);
        }
        this.caption = this.label(this.root, 'BattleCaption', 0, -130, 1160, 22, 17);
        this.commandHeading = this.label(this.root, 'CommandHeading', -440, -163, 290, 28, 19);
        this.label(this.root, 'InformationHeading', 166, -163, 820, 28, 19).string = '信息 / 行动记录';
        this.status = this.label(this.root, 'InformationStatus', 166, -205, 816, 46, 18);
        this.context = this.label(this.root, 'MenuContext', 166, -243, 816, 28, 18);
        this.log = this.label(this.root, 'BattleLog', 166, -299, 816, 76, 18);
        this.context.horizontalAlign = 0;
        this.status.horizontalAlign = this.log.horizontalAlign = 0;
        this.status.verticalAlign = this.log.verticalAlign = 0;
        const button = (name: string, x: number, y: number, width: number, action: () => void): Node => {
            const label = this.label(this.root, name, x, y, width, 38, 20); label.string = `[${name}]`;
            label.node.on(Node.EventType.TOUCH_END, action); return label.node;
        };
        const speed = button('演出速度', 340, 332, 130, () => {
            this.playback.speed = this.playback.speed === 4 ? 1 : this.playback.speed * 2;
            speed.getComponent(Label)!.string = `[速度 ${this.playback.speed}×]`;
        }); speed.getComponent(Label)!.string = '[速度 1×]';
        button('跳过演出', 490, 332, 150, () => { this.playback.skip(); this.project(); });
        const sound = button('音效', 340, 299, 130, () => { this.playback.sound = !this.playback.sound; sound.getComponent(Label)!.string = this.playback.sound ? '[音效 开]' : '[音效 关]'; });
        sound.getComponent(Label)!.string = '[音效 开]';
        const motion = button('闪烁', 490, 299, 150, () => { this.playback.reducedMotion = !this.playback.reducedMotion; motion.getComponent(Label)!.string = this.playback.reducedMotion ? '[闪烁 关]' : '[闪烁 开]'; });
        motion.getComponent(Label)!.string = '[闪烁 开]';
        for (let i = 0; i < 6; i++) {
            this.controls.push(button(`Menu${i}`, -515 + i % 2 * 150, -210 - Math.floor(i / 2) * 48, 144,
                () => { if (this.available[i]) this.choose(this.menuIds[i]); }));
        }
        this.finish = button('结束战斗，返回地图', -440, -252, 300, () => this.finishBattle());
        if (assets.sounds && AudioSource) this.audio = this.root.addComponent(AudioSource);
        this.off = app.subscribeUpdates(update => {
            this.frame = update;
            this.playback.observe(update.snapshot, update.events);
            this.project();
        });
    }
    private nodeAt(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(w, h); return node;
    }
    private label(parent: Node, name: string, x: number, y: number, w: number, h: number, size: number): Label {
        const node = this.nodeAt(parent, name, x, y, w, h), label = node.addComponent(Label);
        label.fontSize = size; label.lineHeight = size + 5; label.color = color('#eee1ba');
        label.overflow = Label.Overflow.CLAMP; label.enableWrapText = true;
        node.getComponent(UITransform)!.setContentSize(w, h);
        label.horizontalAlign = 1; label.verticalAlign = 1;
        if (LabelOutline) { const outline = node.addComponent(LabelOutline); outline.color = color('#101b16'); outline.width = 2; }
        return label;
    }
    private setFrame(node: Node, texture: string, r: FrameRect): void {
        const key = `${texture}.${r.x}.${r.y}.${r.w}.${r.h}`; let frame = this.frames.get(key);
        if (!frame) { frame = new SpriteFrame(); frame.packable = false; frame.texture = this.assets.textures[texture]; frame.rect = new Rect(r.x, r.y, r.w, r.h); this.frames.set(key, frame); }
        node.getComponent(Sprite)!.spriteFrame = frame;
    }
    private shapes(graphics: Graphics, shapes: BattleShape[]): void {
        graphics.clear(); for (const r of shapes) { graphics.fillColor = color(r.color, r.alpha); graphics.rect(r.x - 480, 200 - r.y - r.h, r.w, r.h); graphics.fill(); }
    }
    private action(action: BattleAction): void {
        const battle = this.frame?.snapshot.battle; if (!battle || battle.phase !== 'command' || this.playback.busy) return;
        const result = this.app.send({ type: 'BattleAction', battleId: battle.id, action });
        this.error = result.ok ? '' : result.error || '命令失败'; this.project();
    }
    private choose(id: string): void {
        const s = this.frame?.snapshot;
        if (!s) return;
        const action = this.menu.choose(id, s, s.battle?.phase === 'command' && !this.playback.busy);
        this.target = this.menu.target;
        if (action) this.action(action); else this.project();
    }
    keyboard(index: number | 'confirm' | 'back' | 'skip'): void {
        const s = this.frame?.snapshot;
        if (!s) return;
        if (!s.battle) return;
        if (index === 'skip') { this.playback.skip(); this.project(); return; }
        if (this.playback.busy) return;
        if (s.battle.phase === 'result') { if (index === 'confirm') this.finishBattle(); return; }
        const entries = this.menu.view(s,true).entries;
        const entry = index === 'back' ? entries.find(e => e.id === 'back') : index === 'confirm'
            ? entries.find(e => e.enabled && e.id !== 'back') : entries[index];
        if (entry?.enabled) this.choose(entry.id);
    }
    private finishBattle(): void {
        const battle = this.frame?.snapshot.battle;
        if (!battle || battle.phase !== 'result' || this.playback.busy || this.returningBattle) return;
        const command = { type: 'FinishBattle', battleId: battle.id } as const;
        const result = this.app.send(command);
        if (result.retry === 'world-chunk-loading') {
            const root = this.root;
            const active = () => this.root === root && root.isValid;
            this.returningBattle = true;
            this.project();
            void this.app.sendWhenReady(command, () => active() && this.frame?.snapshot.battle?.id === battle.id).then(outcome => {
                if (!active()) return;
                this.returningBattle = false;
                this.error = outcome.ok ? '' : outcome.error || '返回地图失败';
                this.project();
            });
            return;
        }
        this.error = result.ok ? '' : result.error || '返回地图失败'; this.project();
    }
    update(dt: number): void {
        if (!this.frame?.snapshot.battle) return;
        const ms = Math.min(dt, .1) * 1000; this.clock += ms; this.playback.advance(ms);
        for (const sound of this.playback.takeSounds()) if (this.assets.sounds?.[sound]) this.audio?.playOneShot(this.assets.sounds[sound], .45);
        if (this.playback.victoryReady) this.finishBattle();
        this.project();
    }
    private project(): void {
        const s = this.frame?.snapshot, battle = s?.battle;
        this.root.active = !!battle; if (!s || !battle) return;
        this.menu.observe(s);
        if (this.playback.encounterActive) {
            this.showingEncounter = true;
            this.root.children.forEach(node => { node.active = false; });
            this.panel.clear();
            this.panel.fillColor = color(this.playback.encounterFlashColor, this.playback.encounterFlashAlpha);
            this.panel.rect(-640, -360, 1280, 720); this.panel.fill();
            return;
        }
        if (this.showingEncounter) { this.root.children.forEach(node => { node.active = true; }); this.showingEncounter = false; }
        // Native Graphics initializes its render model after bind(). Refresh
        // static panels here as well, so first-load paths do not lose the mesh.
        this.panel.clear();
        this.panel.fillColor = color('#080b0b'); this.panel.rect(-640, -360, 1280, 720); this.panel.fill();
        // Two inset metal frames, following the original command / information layout.
        for (const [x, width] of [[-600, 320], [-268, 868]]) {
            this.panel.fillColor = color('#c1c4ca'); this.panel.rect(x, -344, width, 202); this.panel.fill();
            this.panel.fillColor = color('#484e57'); this.panel.rect(x + 3, -341, width - 6, 196); this.panel.fill();
            this.panel.fillColor = color('#e0e1db'); this.panel.rect(x + 6, -338, width - 12, 190); this.panel.fill();
            this.panel.fillColor = color('#080b0b'); this.panel.rect(x + 9, -335, width - 18, 184); this.panel.fill();
            this.panel.fillColor = color('#626973'); this.panel.rect(x + 12, -181, width - 24, 1); this.panel.fill();
            for (const dx of [3, width - 7]) for (const y of [-340, -149]) {
                this.panel.fillColor = color('#303740'); this.panel.rect(x + dx, y, 4, 4); this.panel.fill();
            }
        }
        const busy = this.playback.busy, ready = battle.phase === 'command' && !busy;
        this.finish.active = battle.phase === 'result' && !busy && !this.returningBattle;
        const units = s.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy').map(e => e.components.battleUnit!);
        if (!units.some(u => u.unitId === this.target && u.hp > 0)) this.target = '';
        const region = this.assets.battle?.backgrounds[battleRegion(battle.backgroundKey)]?.name || '锈河地区';
        this.title.string = busy ? `${region} · 第 ${Math.max(1, battle.round)} 回合 · 演出中` : battle.phase === 'command' ? `${region} · 第 ${battle.round + 1} 回合 · 选择行动` : ({ victory: '战斗胜利', defeat: '战斗失败', fled: '成功脱离' }[battle.outcome!] || '');
        this.caption.string = this.returningBattle ? '正在准备返回地图…' : this.error || (busy ? '行动演出中　空格跳过' : battle.phase === 'command' ? this.menu.page === 'targets' ? '选择敌人，或按数字键指定目标。' : '点击指令或按数字 1–6　回车选第一项　Esc 返回' : battle.outcome === 'victory' ? `奖励已结算，${this.playback.returnSeconds}秒后返回地图，也可按回车立即返回。` : '战斗已结算，按回车返回地图。');
        const draw = composeBattleScene(this.assets, s, this.playback, this.clock, this.target);
        const background = draw.sprites.find(sprite => sprite.texture === 'battle-backgrounds'); this.background.active = !!background;
        if (background) this.setFrame(this.background, background.texture, background.frame);
        this.shapes(this.under, draw.under); this.shapes(this.over, draw.over);
        const sprites = draw.sprites.filter(sprite => sprite !== background);
        this.sprites.forEach((node, i) => {
            const sprite = sprites[i]; node.active = !!sprite; if (!sprite) return;
            this.setFrame(node, sprite.texture, sprite.frame); node.getComponent(Sprite)!.color = new Color(255, 255, 255, Math.round(sprite.alpha * 255));
            node.getComponent(UITransform)!.setContentSize(sprite.w, sprite.h); node.setPosition(sprite.x + sprite.w / 2 - 480, 200 - sprite.y - sprite.h / 2);
        });
        this.texts.forEach((label, i) => {
            const t = draw.texts[i]; label.node.active = !!t; if (!t) return;
            label.string = t.text; label.fontSize = t.size; label.lineHeight = t.size + 5; label.color = color(t.color); label.node.setPosition(t.x - 480, 200 - t.y + t.size / 3);
        });
        this.targets.forEach((node, i) => {
            node.active = ready && this.menu.page === 'targets' && i < units.length && units[i].hp > 0;
            const slot = battleEnemySlot(units.length, i); node.setPosition(slot.x - 480, 200 - slot.y + 66);
        });
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
        const items = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!.items;
        const driving = this.playback.mode === 'drive';
        const menu = this.menu.view(s, ready);
        this.commandHeading.string = battle.phase === 'result' && !busy ? '战斗结算' : menu.heading;
        this.context.string = battle.phase === 'command' && !busy ? menu.context : '';
        this.available = menu.entries.map(e => e.enabled);
        this.menuIds = menu.entries.map(e => e.id);
        this.controls.forEach((node, i) => { node.active = false; node.name = `Menu${i}`; });
        this.controls.forEach((node, i) => {
            const entry = menu.entries[i]; node.active = !!entry && (battle.phase === 'command' || busy); if (!entry) return;
            const targets = this.menu.page === 'targets';
            node.setPosition(targets ? -440 : -515 + i % 2 * 150, targets ? -202 - i * 38 : -210 - Math.floor(i / 2) * 48);
            node.getComponent(UITransform)!.setContentSize(targets ? 288 : 144, targets ? 32 : 38);
            node.getComponent(Label)!.fontSize = targets ? 18 : 20;
            node.getComponent(Label)!.lineHeight = targets ? 23 : 25;
            node.name = entry.label; node.getComponent(Label)!.string = ` ${entry.label}`;
            node.getComponent(Label)!.color = color(entry.enabled ? '#fff2cc' : '#69716e');
        });
        this.status.string = `主角 HP ${this.playback.hp}/${hero.actor!.maxHp}${driving ? `　${vehicleName(tank)} SP ${this.playback.sp}/${tank.maxSp}` : '　徒步中'}\n主炮 ${tank.ammo}/${vehicleAmmoCapacity(tank)}发　${battleSupplyCounts(items)}`;
        this.log.string = this.error || battleLog(s, this.playback, this.target);
    }
    private clearView(): void {
        this.off?.(); this.off = null; this.frame = undefined; this.audio?.stop(); this.audio = null;
        if (this.root?.isValid) { this.root.active = false; this.root.destroy(); }
        this.frames.forEach(f => f.destroy()); this.frames.clear(); this.sprites = []; this.texts = []; this.targets = []; this.controls = []; this.available = [];
        this.playback = new BattlePlayback(); this.showingEncounter = false; this.returningBattle = false; this.target = ''; this.error = '';
        this.menu = new BattleMenu(); this.menuIds = [];
    }
    onDestroy(): void { this.clearView(); }
}
