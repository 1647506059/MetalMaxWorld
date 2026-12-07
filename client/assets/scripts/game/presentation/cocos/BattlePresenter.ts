import { _decorator, AudioSource, BlockInputEvents, Color, Component, Graphics, Label, Layers, Mask, Node, Rect, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import type { GameApplication, GameUpdate } from '../../application/GameApplication';
import { battleSupplyCounts } from '../../content/definitions/ChapterItems';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { mainGunReady, vehicleAmmoCapacity, vehicleName, vehiclePartReady } from '../../simulation/systems/VehicleSystem';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import type { Facing } from '../../content/definitions/MapDefinition';
import { BattlePlayback } from '../shared/BattlePlayback';
import { battleLog, BattleLogPacing } from '../shared/BattleLog';
import { battleMember, battleMemberInventory, BattleMenu } from '../shared/BattleMenu';
import { battleEnemySlot, battleRegion, composeBattleScene } from '../shared/BattleScene';
import type { BattleShape } from '../shared/BattleScene';
import { syncCreatorViewport } from './CreatorViewport';
import type { CreatorViewport, ViewportRect } from './CreatorViewport';
const { ccclass } = _decorator;
const color = (hex: string, alpha = 1): Color => new Color(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), Math.round(alpha * 255));
const BACKGROUND = '#0d1110', WINDOW = '#141a17', BORDER = '#586453', ACCENT = '#dce5aa';
const STAGE_WIDTH = 960, STAGE_HEIGHT = 400;
interface BattleModePreferences {
    music: boolean;
    animations: boolean;
    messageSpeed: number;
    sound?: boolean;
    encounterMusic?: boolean;
}

export function battleViewportLayout(view: CreatorViewport) {
    const { width, height, compact } = view;
    const inset = compact ? 12 : 10;
    const content = width - 2 * inset, top = height / 2, bottom = -top + inset;
    const consoleHeight = compact ? Math.min(284, Math.max(244, height * .25)) : Math.min(224, Math.max(190, height * .31));
    const captionHeight = compact ? 38 : 26;
    const stageBottom = bottom + consoleHeight + captionHeight;
    const stage = { x: 0, y: (top + stageBottom) / 2, width, height: top - stageBottom };
    const stageScale = Math.min(stage.width / STAGE_WIDTH, stage.height / STAGE_HEIGHT);
    const backgroundScale = Math.max(stage.width / STAGE_WIDTH, stage.height / STAGE_HEIGHT);
    const commandWidth = (content - 8) * .43;
    const commands = { x: (commandWidth - content) / 2, y: bottom + consoleHeight / 2, width: commandWidth, height: consoleHeight };
    const info = { x: (commandWidth + 8) / 2, y: commands.y, width: content - commandWidth - 8, height: consoleHeight };
    const stackedToolbar = content < 720;
    return { top, bottom, content, commands, info, stage, stageScale, backgroundScale, stackedToolbar,
        headerHeight: stackedToolbar ? 74 : 42, captionHeight, captionY: stageBottom - captionHeight / 2,
        statusHeight: compact ? 69 : 44 };
}

/** Cocos host for a shared battlefield and presentation-only action queue. */
@ccclass('R01BattlePresenter')
export class BattlePresenter extends Component {
    private app!: Pick<GameApplication, 'send' | 'sendWhenReady' | 'subscribeUpdates' | 'recoverScene'>;
    private frame?: GameUpdate;
    private assets!: V1Resources;
    private root!: Node;
    private stage!: Node;
    private title!: Label;
    private region!: Label;
    private status!: Label;
    private log!: Label;
    private logTitle!: Label;
    private readout!: Node;
    private readoutContent!: Node;
    private readoutScroll: ScrollView | null = null;
    private readoutHeight = 0;
    private readoutWidth = 0;
    private readoutPage = '';
    private viewport?: CreatorViewport;
    private layout!: ReturnType<typeof battleViewportLayout>;
    private caption!: Label;
    private commandHeading!: Label;
    private informationHeading!: Label;
    private context!: Label;
    private toolbar: Node[] = [];
    private menu = new BattleMenu(true);
    private menuIds: string[] = [];
    private menuCursor = 0;
    private loadoutPage = 0;
    private loadoutNotice = '';
    private controls: Node[] = [];
    private available: boolean[] = [];
    private finish!: Node;
    private autoButton!: Node;
    private automatic = false;
    private nextAutomaticAt = 0;
    private frames = new Map<string, SpriteFrame>();
    private sprites: Node[] = [];
    private texts: Label[] = [];
    private targets: Node[] = [];
    private background!: Node;
    private under!: Graphics;
    private over!: Graphics;
    private panel!: Graphics;
    private header!: Graphics;
    private off: (() => void) | null = null;
    private clock = 0;
    private target = '';
    private error = '';
    private playback = new BattlePlayback();
    private messages = new BattleLogPacing();
    private showingEncounter = false;
    private returningBattle = false;
    private audio: AudioSource | null = null;
    private soundControl?: Node;
    private soundPreference = true;
    private encounterMusicPreference?: boolean;
    private onSoundChange?: (enabled: boolean) => void;
    private music: AudioSource | null = null;
    private musicEnabled = false;
    private fieldMusicActive = true;
    private animations = true;
    private messageSpeed = 0;

    setAudioPreferences(sound: boolean, encounterMusic: boolean, onSoundChange?: (enabled: boolean) => void): void {
        this.soundPreference = this.playback.sound = sound;
        this.encounterMusicPreference = this.playback.encounterMusic = encounterMusic;
        this.onSoundChange = onSoundChange;
        this.paintSoundControl();
    }
    setModePreferences(settings: BattleModePreferences, onSoundChange?: (enabled: boolean) => void): void {
        this.setAudioPreferences(settings.sound ?? this.soundPreference,
            settings.encounterMusic ?? this.encounterMusicPreference ?? settings.music, onSoundChange ?? this.onSoundChange);
        this.musicEnabled = settings.music;
        this.animations = settings.animations;
        this.messageSpeed = settings.messageSpeed;
        this.playback.setAnimations(this.animations);
        this.messages.setSpeed(this.messageSpeed);
        this.syncMusic();
        if (this.frame?.snapshot.battle) this.project();
    }
    setFieldMusicActive(active: boolean): void {
        this.fieldMusicActive = active;
        this.syncMusic();
    }
    private syncMusic(): void {
        const source = this.music, frame = this.frame;
        if (!source) return;
        const clip = this.musicEnabled && this.fieldMusicActive && frame?.scene.instanceId
            ? this.assets.music?.[frame.snapshot.battle ? 'battle' : 'field'] ?? null : null;
        if (source.clip === clip) return;
        source.stop();
        source.clip = null;
        if (clip) { source.clip = clip; source.play(); }
    }
    private paintSoundControl(): void {
        if (this.soundControl) this.soundControl.getComponent(Label)!.string = this.playback.sound ? '[音效 开]' : '[音效 关]';
    }

    bind(app: Pick<GameApplication, 'send' | 'sendWhenReady' | 'subscribeUpdates' | 'recoverScene'>, assets: V1Resources): void {
        this.clearView(); this.app = app; this.assets = assets;
        this.root = this.nodeAt(this.node, 'BattleOverlay', 0, 0, 1280, 720);
        this.root.addComponent(BlockInputEvents);
        this.panel = this.root.addComponent(Graphics);
        this.stage = this.nodeAt(this.root, 'Battlefield', 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        if (Mask) this.stage.addComponent(Mask);
        this.background = this.nodeAt(this.stage, 'RegionBackground', 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        this.background.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
        this.under = this.nodeAt(this.stage, 'GroundShadows', 0, 0, STAGE_WIDTH, STAGE_HEIGHT).addComponent(Graphics);
        for (let i = 0; i < 9; i++) {
            const node = this.nodeAt(this.stage, `BattleSprite${i}`, 0, 0, 1, 1);
            node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM; this.sprites.push(node);
        }
        this.over = this.nodeAt(this.stage, 'ProjectilesAndMeters', 0, 0, STAGE_WIDTH, STAGE_HEIGHT).addComponent(Graphics);
        for (let i = 0; i < 18; i++) this.texts.push(this.label(this.stage, `BattleText${i}`, 0, 0, 330, 36, 16));
        for (let i = 0; i < 3; i++) {
            const node = this.nodeAt(this.stage, `Enemy${i}`, 0, 0, 180, 132);
            node.on(Node.EventType.TOUCH_END, () => {
                const units = this.frame?.snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
                const unit = units?.[i]?.components.battleUnit;
                if (unit) this.choose(`enemy:${unit.unitId}`);
            }); this.targets.push(node);
        }
        this.header = this.nodeAt(this.root, 'BattleHeader', 0, 0, 1, 1).addComponent(Graphics);
        this.title = this.label(this.root, 'BattleTitle', 0, 0, 1, 1, 22);
        this.region = this.label(this.root, 'BattleRegion', 0, 0, 1, 1, 17);
        this.region.color = color('#ebce8c');
        this.title.horizontalAlign = this.region.horizontalAlign = 0;
        this.caption = this.label(this.root, 'BattleCaption', 0, -130, 1160, 22, 17);
        this.commandHeading = this.label(this.root, 'CommandHeading', -440, -163, 290, 28, 19);
        this.informationHeading = this.label(this.root, 'InformationHeading', 0, 0, 1, 1, 19);
        this.informationHeading.string = '战况';
        this.commandHeading.horizontalAlign = this.informationHeading.horizontalAlign = 0;
        this.commandHeading.color = this.informationHeading.color = color(ACCENT);
        this.status = this.label(this.root, 'InformationStatus', 166, -205, 816, 46, 18);
        this.readout = this.nodeAt(this.root, 'Readout', 0, 0, 1, 1);
        this.readoutContent = this.nodeAt(this.readout, 'ReadoutContent', 0, 0, 1, 1);
        if (Mask && ScrollView) {
            this.readout.addComponent(Mask);
            this.readoutScroll = this.readout.addComponent(ScrollView);
            this.readoutScroll.horizontal = false;
            this.readoutScroll.content = this.readoutContent;
        }
        this.context = this.label(this.readoutContent, 'MenuContext', 0, 0, 1, 1, 18);
        this.logTitle = this.label(this.readoutContent, 'BattleLogTitle', 0, 0, 1, 1, 17);
        this.logTitle.string = '行动记录';
        this.logTitle.color = color(ACCENT);
        this.log = this.label(this.readoutContent, 'BattleLog', 0, 0, 1, 1, 18);
        this.context.color = color('#ebce8c');
        this.logTitle.horizontalAlign = 0;
        this.context.horizontalAlign = 0;
        this.status.horizontalAlign = this.log.horizontalAlign = 0;
        this.status.verticalAlign = this.context.verticalAlign = this.log.verticalAlign = 0;
        this.context.overflow = this.log.overflow = Label.Overflow.RESIZE_HEIGHT;
        const button = (name: string, x: number, y: number, width: number, action: () => void): Node => {
            const label = this.label(this.root, name, x, y, width, 38, 20); label.string = `[${name}]`;
            label.node.on(Node.EventType.TOUCH_END, action); return label.node;
        };
        const speed = button('演出速度', 340, 332, 130, () => {
            this.playback.speed = this.playback.speed === 4 ? 1 : this.playback.speed * 2;
            speed.getComponent(Label)!.string = `[速度 ${this.playback.speed}×]`;
        }); speed.getComponent(Label)!.string = '[速度 1×]';
        const skip = button('跳过演出', 490, 332, 150, () => this.skipPresentation());
        const sound = this.soundControl = button('音效', 340, 299, 130, () => {
            this.soundPreference = this.playback.sound = !this.playback.sound;
            this.paintSoundControl();
            this.onSoundChange?.(this.soundPreference);
        });
        this.paintSoundControl();
        const motion = button('闪烁', 490, 299, 150, () => { this.playback.reducedMotion = !this.playback.reducedMotion; motion.getComponent(Label)!.string = this.playback.reducedMotion ? '[闪烁 关]' : '[闪烁 开]'; });
        motion.getComponent(Label)!.string = '[闪烁 开]';
        this.toolbar = [speed, skip, sound, motion];
        this.autoButton = button('自动选择指令', 180, 299, 172, () => {
            this.automatic = !this.automatic;
            this.nextAutomaticAt = this.clock + 700;
            this.project();
        });
        for (let i = 0; i < 6; i++) {
            this.controls.push(button(`Menu${i}`, -515 + i % 2 * 150, -210 - Math.floor(i / 2) * 48, 144,
                () => { if (this.available[i]) this.choose(this.menuIds[i]); }));
        }
        this.finish = button('结束战斗，返回地图', -440, -252, 300, () => this.finishBattle());
        if (assets.sounds && AudioSource) this.audio = this.root.addComponent(AudioSource);
        if (assets.music && AudioSource && !this.music) {
            this.music = this.node.addComponent(AudioSource);
            this.music.playOnAwake = false;
            this.music.loop = true;
            this.music.volume = .27;
        }
        this.off = app.subscribeUpdates(update => {
            if (update.snapshot.battle?.id !== this.frame?.snapshot.battle?.id) this.messages.observe('');
            this.frame = update;
            this.playback.observe(update.snapshot, update.events);
            this.syncMusic();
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
        label.enableOutline = true; label.outlineColor = color('#101b16'); label.outlineWidth = 2;
        return label;
    }
    private setFrame(node: Node, texture: string, r: FrameRect): void {
        const key = `${texture}.${r.x}.${r.y}.${r.w}.${r.h}`; let frame = this.frames.get(key);
        if (!frame) { frame = new SpriteFrame(); frame.packable = false; frame.texture = this.assets.textures[texture]; frame.rect = new Rect(r.x, r.y, r.w, r.h); this.frames.set(key, frame); }
        node.getComponent(Sprite)!.spriteFrame = frame;
    }
    private shapes(graphics: Graphics, shapes: BattleShape[]): void {
        const field = this.stage.getComponent(UITransform)!.contentSize;
        graphics.clear();
        for (const r of shapes) {
            graphics.fillColor = color(r.color, r.alpha);
            if (r.x === 0 && r.y === 0 && r.w === STAGE_WIDTH && r.h === STAGE_HEIGHT) {
                graphics.rect(-field.width / 2, -field.height / 2, field.width, field.height);
            } else {
                graphics.rect(r.x - STAGE_WIDTH / 2, STAGE_HEIGHT / 2 - r.y - r.h, r.w, r.h);
            }
            graphics.fill();
        }
    }
    private place(node: Node, x: number, y: number, width: number, height: number): void {
        node.setPosition(x,y);
        node.getComponent(UITransform)!.setContentSize(width,height);
    }
    private applyLayout(): void {
        const viewport = syncCreatorViewport();
        if (this.viewport === viewport) return;
        this.viewport = viewport;
        const layout = this.layout = battleViewportLayout(viewport);
        const { compact, width, height } = viewport;
        const { top, bottom, content, commands, info, stage, stageScale, backgroundScale, stackedToolbar, statusHeight } = layout;
        this.root.getComponent(UITransform)!.setContentSize(width, height);
        this.place(this.stage, stage.x, stage.y, stage.width / stageScale, stage.height / stageScale);
        this.stage.setScale(stageScale,stageScale,1);
        const backdropZoom = backgroundScale / stageScale;
        const overflow = (STAGE_HEIGHT * backdropZoom - stage.height / stageScale) / 2;
        // Keep the backdrop near the actors' contact line while cropping its edges.
        const backdropY = Math.min(overflow, 70 * (backdropZoom - 1));
        this.place(this.background, 0, backdropY, STAGE_WIDTH * backdropZoom, STAGE_HEIGHT * backdropZoom);
        const toolbarWidth = stackedToolbar ? content : Math.min(440, content * .52);
        const statusY = top - (stackedToolbar ? 19 : 21);
        const regionWidth = 86, statusGap = 10;
        const titleStart = -content / 2 + regionWidth + statusGap;
        const titleWidth = (stackedToolbar ? content : content - toolbarWidth - 10) - regionWidth - statusGap;
        this.place(this.region.node, -content / 2 + regionWidth / 2, statusY, regionWidth, 28);
        this.place(this.title.node, titleStart + titleWidth / 2, statusY, titleWidth, 32);
        const buttonWidth = (toolbarWidth - 18) / 4;
        for (const [index, node] of this.toolbar.entries()) {
            const x = content / 2 - toolbarWidth + buttonWidth/2 + index * (buttonWidth+6);
            this.place(node,x,stackedToolbar ? top-53 : statusY,buttonWidth,30);
            const label = node.getComponent(Label)!;
            label.fontSize = compact ? 18 : 16; label.lineHeight = label.fontSize + 4;
        }
        this.place(this.caption.node,0,layout.captionY,content,layout.captionHeight);
        this.place(this.commandHeading.node,commands.x,commands.y+commands.height/2-16,commands.width-20,28);
        this.place(this.informationHeading.node,info.x,info.y+info.height/2-16,info.width-20,28);
        const statusTop = info.y + info.height/2 - 35;
        this.place(this.status.node,info.x,statusTop-statusHeight/2,info.width-20,statusHeight);
        const autoWidth = Math.min(info.width - 20,180), autoTop = bottom + 38;
        this.place(this.autoButton,info.x-info.width/2+10+autoWidth/2,bottom+20,autoWidth,28);
        const readoutTop = statusTop - statusHeight;
        this.readoutHeight = Math.max(20, readoutTop - autoTop);
        this.readoutWidth = info.width - 20;
        this.place(this.readout,info.x,readoutTop-this.readoutHeight/2,this.readoutWidth,this.readoutHeight);
        this.readoutPage = '';
        this.place(this.finish,commands.x,bottom+20,commands.width-20,28);
        this.finish.getComponent(Label)!.string = '返回地图';
    }
    private box(rect: ViewportRect, shade: string, alpha = 1, graphics = this.panel): void {
        graphics.fillColor = color(shade,alpha);
        graphics.rect(rect.x-rect.width/2,rect.y-rect.height/2,rect.width,rect.height);
        graphics.fill();
    }
    private buttonPlate(node: Node, selected = false, graphics = this.panel): void {
        const size = node.getComponent(UITransform)!.contentSize;
        const rect = { x: node.position.x, y: node.position.y, width: size.width, height: size.height };
        if (selected) this.box(rect, ACCENT, 1, graphics);
        this.box({ ...rect, width: rect.width - (selected ? 2 : 0), height: rect.height - (selected ? 2 : 0) },selected ? '#28352a' : '#191f1a', 1, graphics);
    }
    private updateReadout(context: string, log: string, result: boolean): void {
        const pageChanged = this.menu.page !== this.readoutPage;
        const logChanged = log !== this.log.string;
        if (!pageChanged && !logChanged && context === this.context.string) return;
        this.readoutPage = this.menu.page;
        this.context.string = context;
        this.log.string = log;
        const partHeight = (label: Label): number => {
            if (!label.string) { label.node.active = false; return 0; }
            label.node.active = true;
            const transform = label.node.getComponent(UITransform)!;
            transform.setContentSize(this.readoutWidth, label.lineHeight);
            label.updateRenderData?.(true);
            return Math.max(label.lineHeight, transform.height);
        };
        const contextHeight = partHeight(this.context), logHeight = partHeight(this.log), headingHeight = 23;
        const contentHeight = Math.max(this.readoutHeight, contextHeight + headingHeight + logHeight + 7);
        this.place(this.readoutContent,0,(this.readoutHeight-contentHeight)/2,this.readoutWidth,contentHeight);
        let y = contentHeight / 2;
        this.context.node.setPosition(0,y-contextHeight/2);
        y -= contextHeight;
        this.place(this.logTitle.node,0,y-headingHeight/2,this.readoutWidth,headingHeight);
        y -= headingHeight;
        this.log.node.setPosition(0,y-logHeight/2);
        if (logChanged && !pageChanged && !result && !context) this.readoutScroll?.scrollToBottom(0);
        else this.readoutScroll?.scrollToTop(0);
    }
    private action(action: BattleAction): boolean {
        const battle = this.frame?.snapshot.battle; if (!battle || battle.phase !== 'command' || this.playback.busy) return false;
        const result = this.app.send({ type: 'BattleAction', battleId: battle.id, action });
        this.error = result.ok ? '' : result.error || '命令失败';
        if (action.type === 'Equip') {
            this.loadoutNotice = String(result.events.find(event => event.type === 'BattleEquipmentChanged')?.data.text || '');
        }
        this.project();
        return result.ok;
    }
    private choose(id: string): void {
        const s = this.frame?.snapshot;
        if (!s) return;
        if (id === 'loadout-next') {
            this.loadoutPage++; this.menuCursor = 0; this.project(); return;
        }
        const previous = this.menu.page;
        const action = this.menu.choose(id, s, s.battle?.phase === 'command' && !this.playback.busy);
        if (this.menu.page !== previous) {
            this.menuCursor = this.loadoutPage = 0;
            this.loadoutNotice = ''; this.error = '';
        }
        this.target = this.menu.target;
        if (action) this.action(action); else this.project();
    }
    keyboard(index: number | Facing | 'confirm' | 'back' | 'skip'): void {
        const s = this.frame?.snapshot;
        if (!s) return;
        if (!s.battle) return;
        if (index === 'skip') { this.skipPresentation(); return; }
        if (this.playback.busy) return;
        if (s.battle.phase === 'result') { if (index === 'confirm') this.finishBattle(); return; }
        if (typeof index === 'number' || index === 'confirm' || index === 'back') {
            const slot = index === 'back' ? this.menuIds.indexOf('back') : index === 'confirm' ? this.menuCursor : index;
            if (this.available[slot]) this.choose(this.menuIds[slot]);
            return;
        }
        const horizontal = index === 'west' || index === 'east';
        const columns = this.menu.page !== 'targets' && this.menu.page !== 'loadout';
        const line = this.menuIds.map((_, i) => i).filter(i => !columns || (horizontal
            ? Math.floor(i / 2) === Math.floor(this.menuCursor / 2) : i % 2 === this.menuCursor % 2));
        const current = line.indexOf(this.menuCursor), step = index === 'north' || index === 'west' ? -1 : 1;
        for (let offset = 1; offset <= line.length; offset++) {
            const next = line[(current + step * offset + line.length) % line.length];
            if (this.available[next]) { this.menuCursor = next; this.project(); break; }
        }
    }
    private skipPresentation(): void {
        this.playback.skip();
        this.project(true);
    }
    private finishBattle(): void {
        const frame = this.frame;
        const battle = frame?.snapshot.battle;
        if (!battle || battle.phase !== 'result' || this.playback.busy || this.returningBattle
            || frame?.scene?.busy || frame?.snapshot.pending) return;
        if (frame?.scene?.blocked) {
            const root = this.root;
            this.returningBattle = true;
            this.project();
            void this.app.recoverScene().then(ready => {
                if (this.root !== root || !root.isValid) return;
                this.returningBattle = false;
                this.error = ready ? '' : '战场场景恢复失败，按回车重试。';
                if (ready) this.finishBattle();
                else this.project();
            });
            return;
        }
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
        const s = this.frame?.snapshot;
        if (!s?.battle) { this.automatic = false; return; }
        const elapsed = Math.min(dt, .1), ms = elapsed * 1000;
        this.clock += ms;
        this.playback.advance(ms);
        this.messages.advance(elapsed);
        for (const sound of this.playback.takeSounds()) {
            if (sound === 'encounter' && this.assets.music?.battle) continue;
            if (this.assets.sounds?.[sound]) this.audio?.playOneShot(this.assets.sounds[sound], .45);
        }
        if (this.playback.victoryReady) this.finishBattle();
        if (this.automatic && s.battle.phase === 'command' && !this.playback.busy && this.menu.page === 'commands' && this.clock >= this.nextAutomaticAt) {
            this.nextAutomaticAt = this.clock + 700;
            const { person: hero, transport } = battleMember(s);
            const vehicle = transport?.vehicle;
            const items = battleMemberInventory(s);
            const targetId = s.ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0)?.components.battleUnit?.unitId;
            if (targetId) {
                const weapon = hero.driver!.mode === 'walk' || !vehicle ? 'personal' : vehicle.ammo > 0 && vehicle.mainGun && mainGunReady(vehicle) ? 'main'
                    : vehicle.secondaryGun && vehiclePartReady(vehicle, 'secondaryGun') ? 'secondary'
                    : vehicle.special && vehiclePartReady(vehicle, 'special') && (vehicle.specialAmmo || 0) > 0 ? 'special' : null;
                const reserved = Object.values(s.battle.queuedActions ?? {}).filter(command => command.type === 'Item' && command.itemId === 'heal').length;
                const action: BattleAction = hero.actor!.hp < Math.min(35, hero.actor!.maxHp) && items.filter(item => item.templateId === 'item.heal').length > reserved
                    ? { type:'Item', itemId:'heal' } : weapon ? { type:'Attack', targetId, weapon } : { type:'ChangeTravelMode', mode:'walk' };
                this.automatic = this.action(s.battle.activeMemberId ? { ...action, actorId: s.battle.activeMemberId } : action);
            }
        }
        this.project();
    }
    private project(revealMessages = false): void {
        const s = this.frame?.snapshot, battle = s?.battle;
        this.root.active = !!battle;
        if (!s || !battle) {
            this.automatic = false; this.loadoutNotice = ''; this.menuCursor = this.loadoutPage = 0;
            return;
        }
        this.applyLayout();
        const { width, height, compact } = this.viewport!;
        const { stage, commands, info, top, bottom, headerHeight } = this.layout;
        if (this.menu.observe(s)) {
            this.menuCursor = this.loadoutPage = 0;
            this.target = '';
        }
        if (this.playback.encounterActive) {
            this.showingEncounter = true;
            this.root.children.forEach(node => { node.active = false; });
            this.panel.clear();
            this.box({ x: 0, y: 0, width, height }, this.playback.encounterFlashColor, this.playback.encounterFlashAlpha);
            return;
        }
        if (this.showingEncounter) { this.root.children.forEach(node => { node.active = true; }); this.showingEncounter = false; }
        // Native Graphics initializes its render model after bind(). Refresh
        // static panels here as well, so first-load paths do not lose the mesh.
        this.panel.clear();
        this.box({ x:0, y:0, width, height }, BACKGROUND);
        this.box(stage, '#090c0d');
        for (const window of [commands, info]) {
            this.box(window,BORDER);
            this.box({ ...window, width:window.width-2, height:window.height-2 },WINDOW);
            this.box({ x:window.x, y:window.y+window.height/2-32, width:window.width-20, height:1 },BORDER);
        }
        this.header.clear();
        this.box({ x: 0, y: top - headerHeight / 2, width, height: headerHeight }, BACKGROUND, .87, this.header);
        for (const node of this.toolbar) this.buttonPlate(node, false, this.header);
        const busy = this.playback.busy, ready = battle.phase === 'command' && !busy;
        this.autoButton.active = battle.phase === 'command';
        this.autoButton.getComponent(Label)!.string = this.automatic ? '停止自动指令' : '自动选择指令';
        if (this.autoButton.active) this.buttonPlate(this.autoButton,this.automatic);
        const returning = this.returningBattle || !!s.pending || !!this.frame?.scene?.busy;
        const canRescue = battle.outcome === 'defeat' && !!s.flags.R01_HOME && !!this.assets.content?.maps.r01_town_room_father;
        this.finish.active = battle.phase === 'result' && !busy && !returning;
        this.finish.getComponent(Label)!.string = canRescue ? '前往修理铺' : '返回地图';
        if (this.finish.active) this.buttonPlate(this.finish,true);
        const units = s.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy').map(e => e.components.battleUnit!);
        if (!units.some(u => u.unitId === this.target && u.hp > 0)) this.target = '';
        const mapId = s.map.mapId;
        const region = this.assets.battle?.backgrounds[battleRegion(battle.backgroundKey)]?.name || '锈河地区';
        this.region.string = mapId === 'r02_tideworks' || mapId === 'r03_windlock'
            ? this.assets.content.maps[mapId].title : region;
        this.title.string = busy ? `第 ${Math.max(1, battle.round)} 回合 · 演出中` : battle.phase === 'command' ? `第 ${battle.round + 1} 回合 · 选择行动` : ({ victory: '战斗胜利', defeat: '战斗失败', fled: '成功脱离' }[battle.outcome!] || '');
        const rescueFailure = canRescue && this.frame?.scene?.lastError ? '救治场景加载失败，按回车重试。' : '';
        this.messages.observe(battleLog(s, this.playback, this.target));
        if (revealMessages || battle.phase === 'result' && !busy) this.messages.reveal();
        this.caption.string = returning ? canRescue ? '正在准备修理铺救治场景…' : '正在准备返回地图…' : this.error || rescueFailure || this.loadoutNotice || (busy ? '行动演出中　空格跳过' : battle.phase === 'command' ? this.menu.page === 'targets' ? '选择敌人，或按数字键指定目标。' : '方向键选择　E / Enter 确认　数字 1–6 直选　Esc 返回' : battle.outcome === 'victory' ? '即将返回地图。按回车立即返回。' : canRescue ? '全队失去行动能力，按回车前往修理铺。' : '按回车返回地图。');
        const draw = composeBattleScene(this.assets, s, this.playback, this.animations ? this.clock : 0, this.target);
        const background = draw.sprites.find(sprite => sprite.texture === 'battle-backgrounds'); this.background.active = !!background;
        if (background) this.setFrame(this.background, background.texture, background.frame);
        this.shapes(this.under, draw.under); this.shapes(this.over, draw.over);
        const sprites = draw.sprites.filter(sprite => sprite !== background);
        this.sprites.forEach((node, i) => {
            const sprite = sprites[i]; node.active = !!sprite; if (!sprite) return;
            this.setFrame(node, sprite.texture, sprite.frame); node.getComponent(Sprite)!.color = new Color(255, 255, 255, Math.round(sprite.alpha * 255));
            this.place(node, sprite.x + sprite.w / 2 - STAGE_WIDTH / 2, STAGE_HEIGHT / 2 - sprite.y - sprite.h / 2, sprite.w, sprite.h);
        });
        this.texts.forEach((label, i) => {
            const t = draw.texts[i]; label.node.active = !!t; if (!t) return;
            label.string = t.text; label.fontSize = t.size; label.lineHeight = t.size + 5; label.color = color(t.color); label.node.setPosition(t.x - STAGE_WIDTH / 2, STAGE_HEIGHT / 2 - t.y + t.size / 3);
        });
        this.targets.forEach((node, i) => {
            node.active = ready && this.menu.page === 'targets' && i < units.length && units[i].hp > 0;
            const slot = battleEnemySlot(units.length, i); node.setPosition(slot.x - STAGE_WIDTH / 2, STAGE_HEIGHT / 2 - slot.y + 66);
        });
        const { id: actorId, person: hero, transport } = battleMember(s);
        const tank = transport?.vehicle;
        const items = battleMemberInventory(s,actorId);
        const driving = this.playback.partyMode[actorId] === 'drive';
        const menu = this.menu.view(s, ready);
        const loadout = this.menu.page === 'loadout';
        let entries = menu.entries;
        if (loadout) {
            const choices = entries.filter(entry => entry.id !== 'back');
            const pages = Math.max(1, Math.ceil(choices.length / 4));
            this.loadoutPage %= pages;
            entries = [...choices.slice(this.loadoutPage * 4, (this.loadoutPage + 1) * 4), ...entries.filter(entry => entry.id === 'back')];
            if (pages > 1) entries.push({ id: 'loadout-next', label: `翻页 ${this.loadoutPage + 1}/${pages}`, enabled: ready });
        }
        this.commandHeading.string = battle.phase === 'result' && !busy ? '战斗结算' : menu.heading;
        this.updateReadout(battle.phase === 'command' && !busy ? menu.context : '', this.error || this.messages.visible, battle.phase === 'result');
        this.available = entries.map(e => e.enabled);
        this.menuIds = entries.map(e => e.id);
        if (ready && !this.available[this.menuCursor]) this.menuCursor = Math.max(0, this.available.indexOf(true));
        const rowHeight = loadout ? Math.min(34, (commands.height - 36 - 42 - 12) / 4) : compact ? 38 : 30;
        this.controls.forEach((node, i) => {
            const entry = entries[i]; node.active = !!entry && (battle.phase === 'command' || busy);
            node.name = entry?.label || `Menu${i}`;
            if (!entry) return;
            const footer = entry.id === 'back' || entry.id === 'loadout-next';
            const wide = !footer && this.menu.page !== 'commands' && this.menu.page !== 'auxiliary';
            const twoColumns = (commands.width - 26) / 2;
            const column = footer ? Number(entry.id === 'loadout-next') : i % 2;
            const row = wide ? i : Math.floor(i / 2);
            const x = wide ? commands.x : commands.x + (column ? 1 : -1)*(twoColumns+6)/2;
            const y = footer ? bottom + 20 : commands.y + commands.height / 2 - 36 - rowHeight / 2 - row * (rowHeight + 4);
            this.place(node,x,y,wide ? commands.width-20 : twoColumns,footer ? 28 : rowHeight);
            const label = node.getComponent(Label)!;
            label.fontSize = loadout || footer ? 16 : 19;
            label.lineHeight = label.fontSize + 5;
            label.string = `${entry.enabled && i === this.menuCursor ? '▸ ' : ' '}${entry.label}`;
            label.color = color(entry.enabled ? '#fff2cc' : '#69716e');
            if (node.active) this.buttonPlate(node,entry.enabled && i === this.menuCursor);
        });
        const acid = !busy && hero.actor!.corrosion ? ' 酸蚀' : '';
        const hullAcid = !busy && tank?.corrosion ? ' 酸蚀' : '';
        if (battle.partyIds) {
            const roster = battle.partyIds.map(id => {
                const { person, name, transport: mount } = battleMember(s, id);
                const hp = this.playback.partyHp[id] ?? person.actor!.hp;
                const sp = this.playback.partyMode[id] === 'drive' && mount?.vehicle
                    ? ` SP${this.playback.partySp[id] ?? mount.vehicle.sp}` : '';
                const paralyzed = !busy && person.battleUnit?.paralysisTurns ? ' 麻痹' : '';
                return `${id === actorId && ready ? '▸' : ''}${name} HP${hp}${sp}${paralyzed}`;
            });
            this.status.string = roster.join('　') + (driving && tank ? `\n主炮 ${tank.ammo}/${vehicleAmmoCapacity(tank)}发${hullAcid}` : acid);
        } else if (tank) {
            const paralyzed = !busy && hero.battleUnit?.paralysisTurns ? ' 麻痹' : '';
            this.status.string = `${s.heroName ?? '主角'} HP ${this.playback.hp}/${hero.actor!.maxHp}${acid}${paralyzed}${driving ? `　${vehicleName(tank)} SP ${this.playback.sp}/${tank.maxSp}${hullAcid}` : '　徒步中'}\n主炮 ${tank.ammo}/${vehicleAmmoCapacity(tank)}发　${battleSupplyCounts(items)}`;
        }
    }
    private clearView(): void {
        this.off?.(); this.off = null; this.frame = undefined; this.audio?.stop(); this.audio = null;
        this.syncMusic();
        if (this.root?.isValid) { this.root.active = false; this.root.destroy(); }
        this.frames.forEach(f => f.destroy()); this.frames.clear(); this.sprites = []; this.texts = []; this.targets = []; this.controls = []; this.available = [];
        this.playback = new BattlePlayback();
        this.playback.sound = this.soundPreference;
        this.playback.encounterMusic = this.encounterMusicPreference;
        this.playback.setAnimations(this.animations);
        this.messages = new BattleLogPacing();
        this.messages.setSpeed(this.messageSpeed);
        this.soundControl = undefined;
        this.showingEncounter = false; this.returningBattle = false; this.target = ''; this.error = '';
        this.menu = new BattleMenu(true); this.menuIds = []; this.menuCursor = this.loadoutPage = 0; this.loadoutNotice = '';
        this.automatic = false; this.nextAutomaticAt = 0;
        this.viewport = undefined; this.readoutScroll = null; this.readoutPage = '';
    }
    onDestroy(): void { this.clearView(); }
}
