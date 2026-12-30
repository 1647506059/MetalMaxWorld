import { HUB_DISPATCHER, southernContract } from '../../content/definitions/BattleDefinition';
import { _decorator, AudioSource, BlockInputEvents, Color, Component, Graphics, Label, Layers, Mask, Node, Rect, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import type { AudioClip, EventTouch } from 'cc';
import type { GameApplication, GameUpdate } from '../../application/GameApplication';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { vehicleAmmoCapacity, vehicleName, vehicleSpecialAmmoCapacity } from '../../simulation/systems/VehicleSystem';
import { battleRescueMap } from '../../simulation/systems/BattleRecoverySystem';
import { battleBounty, h07Checkpoint, H07_EVENT } from '../../content/definitions/BattleDefinition';
import { specialShellCapacity } from '../../content/definitions/ChapterItems';
import type { BattleAction } from '../../simulation/contracts/BattleContracts';
import type { Facing } from '../../content/definitions/MapDefinition';
import { battleWarnings } from '../shared/BattleTargets';
import { BattlePlayback, type BattleCue } from '../shared/BattlePlayback';
import type { BattleReport, EnemyBriefing, MemberGrowth } from '../shared/BattleLog';
import { enemyBriefings, battleActionReadout, battleLog, BattleLogPacing, completedBattleReport } from '../shared/BattleLog';
import type { AutomaticStrategy, BattleMenuEntry } from '../shared/BattleMenu';
import { automaticChoices, automaticOrderPreview, automaticPlan, battleMember, BattleMenu, enemyGroups, queuedAttackAims, queuedOrderLabel, queuedOrderPreview } from '../shared/BattleMenu';
import { battleEnemySlot, battlePartySlot, battleRegion, composeBattleScene } from '../shared/BattleScene';
import type { BattleShape, BattleSprite } from '../shared/BattleScene';
import { syncCreatorViewport } from './CreatorViewport';
import type { CreatorViewport, ViewportRect } from './CreatorViewport';
const { ccclass } = _decorator;
const color = (hex: string, alpha = 1): Color => new Color(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), Math.round(alpha * 255));
const WINDOW = '#06070a', PAPER = '#fafbf8', BORDER = '#edf0f1', MUTED = '#b2b6bc';
const DISABLED = '#787d86', ACCENT = '#fff0b6';
const STAGE_WIDTH = 960, STAGE_HEIGHT = 400;
const PAGED_BATTLE_ROWS = 4;
// Several dangerous areas reuse the town tileset, including the warehouse and tower.
const TOWN_MUSIC_MAPS = new Set([
    'r01_town','r01_pine','r01_dune','r07_port','r08_clinic','r09_salt',
    'r10_bridge','r10_wind','r11_falls','r11_tower','r12_town','r13_pass',
]);
const AUTOMATIC_PREVIEW_MS = 700;
const FAST_FORWARD_DELAY_MS = 300;
interface ActionPress { cue: BattlePlayback['current']; impacted: boolean; at: number; }
type MenuCue = 'cursor' | 'confirm' | 'cancel' | 'deny';
interface MenuCell { row: number; column: number; wide: boolean; footer: boolean; }
interface CrewReadout {
    name: string;
    selected: boolean;
    hp: number;
    maxHp: number;
    sp?: number;
    maxSp?: number;
    ammo: string;
    empty: boolean;
    detail: string;
}
interface BattleModePreferences {
    music: boolean;
    animations: boolean;
    messageSpeed: number;
    sound?: boolean;
    reducedMotion?: boolean;
    holdToFastForward?: boolean;
    encounterMusic?: boolean;
}

export function battleViewportLayout(view: CreatorViewport, party = false) {
    const { width, height, compact } = view;
    const inset = compact ? 12 : 10;
    const content = Math.min(1060, width - 2 * inset), top = height / 2, bottom = -top + inset;
    const portrait = compact && height >= 900;
    // A phone needs full-width rows even with just one soldier. Leave the field
    // fixed when navigating from a six-button grid to a list of enemies or items.
    const captionHeight = portrait ? 36 : compact ? 27 : 22;
    // Keep the battlefield at least 55% of a solo screen. Three-person crews
    // need an extra status line on shorter devices.
    const panelHeight = Math.floor(height*.45) - inset - 8 - captionHeight;
    const consoleHeight = portrait ? Math.min(352,Math.floor(panelHeight*.56))
        : compact ? 188 : Math.min(182, Math.max(160, height * .255));
    const commandWidth = portrait ? content : Math.min(374, (content - 8) * .43);
    const commands = { x: (commandWidth - content) / 2, y: bottom + consoleHeight / 2, width: commandWidth, height: consoleHeight };
    const infoHeight = portrait ? Math.min(282,Math.max(party ? 184 : 0,panelHeight-consoleHeight)) : consoleHeight;
    const infoBottom = portrait ? bottom + consoleHeight + 8 : bottom;
    const info = { x: portrait ? 0 : (commandWidth + 8) / 2, y: infoBottom + infoHeight / 2,
        width: portrait ? content : content - commandWidth - 8, height: infoHeight };
    const headingHeight = portrait ? 40 : 31;
    const footerHeight = portrait ? Math.min(64,Math.floor(consoleHeight*.18)) : 26;
    const footerY = bottom + (portrait ? 9 : 6) + footerHeight / 2;
    const stageBottom = infoBottom + infoHeight + captionHeight;
    const stage = { x: 0, y: (top + stageBottom) / 2, width, height: top - stageBottom };
    // The phone formation fits a 640 by 670 crop around the existing battlefield centre.
    const vertical = portrait && stage.height / stage.width >= .8;
    const stageScale = vertical ? Math.min(stage.width/640,stage.height/670)
        : Math.min(stage.width / STAGE_WIDTH, stage.height / STAGE_HEIGHT);
    // Leave road under the top driver. Wide party formations put the mechanic above the leader.
    const groundZoom = vertical ? 1.38 : party ? 1.5 : 1;
    const backgroundScale = Math.max(stage.width / STAGE_WIDTH, stage.height / STAGE_HEIGHT * groundZoom);
    return { top, bottom, content, commands, info, infoBottom, stage, stageScale, backgroundScale, portrait, vertical, party,
        headerHeight: portrait ? 50 : 31, headingHeight, footerHeight, footerY,
        captionHeight, captionY: stageBottom - captionHeight / 2 };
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
    private wanted!: Label;
    private threat!: Label;
    private status!: Label;
    private crewCells: Label[][] = [];
    private growthCells: Label[][] = [];
    private log!: Label;
    private readout!: Node;
    private readoutContent!: Node;
    private readoutScroll: ScrollView | null = null;
    private readoutHeight = 0;
    private readoutAvailable = 0;
    private logScrollRange = 0;
    private readoutWidth = 0;
    private readoutPage = '';
    private viewport?: CreatorViewport;
    private layout!: ReturnType<typeof battleViewportLayout>;
    private caption!: Label;
    private commandHeading!: Label;
    private actionRows: Label[] = [];
    private actionAdvance!: Node;
    private informationHeading!: Label;
    private context!: Label;
    private skip!: Node;
    private presentationOptions = false;
    private menu = new BattleMenu(true);
    private entries: BattleMenuEntry[] = [];
    private denied = '';
    private menuCursor = 0;
    private menuCells: MenuCell[] = [];
    private pageFocus = new Map<BattleMenu['page'], number>();
    private loadoutPage = 0;
    private loadoutPages = 1;
    private itemsPage = 0;
    private itemsPages = 1;
    private loadoutNotice = '';
    private controls: Node[] = [];
    private pressed?: ActionPress & { node: Node; id: number | undefined };
    private confirmHold?: ActionPress & { source:string|number; fromOrder:boolean };
    private finish!: Node;
    private review!: Node;
    private balances!: Label;
    private report?: BattleReport;
    private lastReport?: BattleReport;
    private reviewing: false | 'actions' | 'growth' = false;
    private reviewPage = 0;
    private intelButton!: Node;
    private intelPage!: Node;
    private intelAim!: Node;
    private previousWeapon!: Node;
    private nextWeapon!: Node;
    private intel?: { rows:EnemyBriefing[]; index:number; page:number; scrollY?:number };
    private previousReport!: Node;
    private nextReport!: Node;
    private resultHeld = false;
    get recentBattle(): BattleReport | undefined { return this.lastReport; }
    /** Only the encounter overlay is transparent. Skip and disabled animations bypass it. */
    showsFieldDuringEncounter(id: string): boolean {
        return this.playback.battleId === id && this.playback.encounterActive;
    }
    private autoButton!: Node;
    private automatic = false;
    private strategy: AutomaticStrategy = 'standard';
    private tactics?: ReturnType<typeof automaticChoices>;
    private plannedOrder?: ReturnType<typeof automaticOrderPreview>;
    private nextAutomaticAt = 0;
    private frames = new Map<string, SpriteFrame>();
    private sprites: Node[] = [];
    private actorRoot!: Node;
    private sceneryRoot!: Node;
    private scenery: Node[] = [];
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
    private automaticFire: AudioSource | null = null;
    private guidance: AudioSource | null = null;
    private guidanceOwner?: BattleCue;
    private soundPreference = true;
    private encounterMusicPreference?: boolean;
    private onSoundChange?: (enabled: boolean) => void;
    private holdToFastForward = true;
    private onHoldChange?: (enabled: boolean) => void;
    private onMotionChange?: (reducedMotion: boolean) => void;
    private music: AudioSource | null = null;
    private titleMusic?: AudioClip;
    private openingActive = false;
    private encounterEnded = false;
    private victoryClip?: AudioClip;
    private musicEnabled = false;
    private fieldMusicActive = true;
    private animations = true;
    private messageSpeed = 0;

    setAudioPreferences(sound: boolean, encounterMusic: boolean, onSoundChange?: (enabled: boolean) => void): void {
        this.soundPreference = this.playback.sound = sound;
        if (!sound) {
            this.automaticFire?.stop();
            this.stopGuidance();
        }
        this.encounterMusicPreference = this.playback.encounterMusic = encounterMusic;
        this.onSoundChange = onSoundChange;
    }
    setModePreferences(settings: BattleModePreferences, onSoundChange?: (enabled: boolean) => void,
        onMotionChange?: (reducedMotion: boolean) => void, onHoldChange?: (enabled: boolean) => void): void {
        this.onHoldChange = onHoldChange ?? this.onHoldChange;
        this.holdToFastForward = settings.holdToFastForward ?? this.holdToFastForward;
        if (!this.holdToFastForward) this.confirmHold = undefined;
        this.onMotionChange = onMotionChange ?? this.onMotionChange;
        this.playback.reducedMotion = settings.reducedMotion ?? this.playback.reducedMotion;
        this.setAudioPreferences(settings.sound ?? this.soundPreference,
            settings.encounterMusic ?? settings.music, onSoundChange ?? this.onSoundChange);
        this.musicEnabled = settings.music;
        this.animations = settings.animations;
        this.messageSpeed = settings.messageSpeed;
        this.playback.setAnimations(this.animations);
        this.messages.setSpeed(this.messageSpeed);
        this.syncMusic();
        if (this.frame?.snapshot.battle && this.root) this.project();
    }
    setFieldMusicActive(active: boolean): void {
        this.fieldMusicActive = active;
        this.syncMusic();
    }
    setOpeningActive(active:boolean):void {
        this.openingActive=active;
        this.syncMusic();
    }
    setTitleMusic(clip?: AudioClip): void {
        this.titleMusic = clip;
        if (clip) this.ensureMusicSource();
        this.syncMusic();
    }
    private ensureMusicSource(): void {
        if (this.music || !AudioSource) return;
        this.music = this.node.addComponent(AudioSource);
        this.music.playOnAwake = false;
        this.music.loop = true;
        this.music.volume = .38;
        this.node.on(AudioSource.EventType.ENDED, this.musicEnded, this);
    }
    private musicEnded(source: AudioSource): void {
        if (source !== this.music || !source.clip) return;
        if (source.clip === this.victoryClip) this.victoryClip = undefined;
        else if (source.clip === this.assets?.music?.encounter) this.encounterEnded = true;
        else return;
        this.syncMusic();
    }
    private stopGuidance(): void {
        if (!this.guidanceOwner) return;
        this.guidance?.stop();
        this.guidanceOwner = undefined;
    }
    private playBattleSound(sound: string): void {
        const clip = this.assets.sounds?.[sound];
        if (!clip || (sound === 'encounter' && this.assets.music?.battle)) return;
        // The victory cue can outlast the result panel. Keep it on the music channel
        // until playback ends, without holding up movement or the next encounter.
        if (sound === 'victory' && this.music) {
            this.victoryClip = clip;
            this.syncMusic();
        } else if (sound==='guidance') {
            const flight = this.playback.guidedFlight;
            if (!this.audio || !flight || this.guidanceOwner===flight) return;
            if (!this.guidance) {
                this.guidance = this.node.addComponent(AudioSource);
                this.guidance.playOnAwake = false;
                this.guidance.volume = .45;
                this.guidance.loop = false;
            }
            this.guidanceOwner = flight;
            this.guidance.clip = clip;
            this.guidance.play();
        } else if (this.audio && (sound==='burstShot' || sound==='discharge')) {
            // Retrigger one effects channel. Never sum five copies of a long noise tail.
            if (!this.automaticFire) {
                this.automaticFire = this.node.addComponent(AudioSource);
                this.automaticFire.playOnAwake = false;
                this.automaticFire.volume = .45;
            }
            this.automaticFire.stop();
            this.automaticFire.clip = clip;
            this.automaticFire.play();
        } else this.audio?.playOneShot(clip, .45);
    }
    private syncMusic(): void {
        const source = this.music, frame = this.frame;
        if (!source) return;
        const music = this.assets?.music;
        let clip: AudioClip | null = null;
        let loop = true;
        const battle = frame?.snapshot.battle;
        if (this.openingActive || !this.fieldMusicActive || !this.soundPreference || !frame || (battle && battle.outcome !== 'victory'))
            this.victoryClip = undefined;
        if (this.victoryClip) {
            clip = this.victoryClip;
            loop = false;
        } else if (this.musicEnabled && !this.openingActive) {
            if (!this.fieldMusicActive) clip = this.titleMusic ?? null;
            else if (frame?.scene.instanceId && music) {
                if (frame.snapshot.battle) {
                    if (this.playback.intro > 0 && !this.encounterEnded && this.encounterMusicPreference && music.encounter) {
                        clip = music.encounter;
                        loop = false;
                    } else if (frame.snapshot.battle.outcome !== 'victory' || this.playback.busy ||
                        !this.soundPreference || !this.assets.sounds?.victory) clip = music.battle;
                } else {
                    const mapId = frame.snapshot.map.mapId;
                    const map = this.assets.content?.maps[mapId];
                    const settlement = map?.campCode || TOWN_MUSIC_MAPS.has(map?.parentTownId ?? mapId);
                    clip = (mapId === 'r01_town_room_father' ? music.home : undefined)
                        ?? (settlement ? music.town : undefined)
                        ?? (frame.snapshot.ecs.entities.some(e=>e.components.driver?.mode==='drive') ? music.drive : undefined)
                        ?? music.field;
                }
            }
        }
        if (source.clip === clip) return;
        source.stop();
        source.clip = null;
        if (clip) { source.loop = loop; source.clip = clip; source.play(); }
    }
    private playMenuCue(cue: MenuCue): void {
        const clip = this.assets?.sounds?.[cue];
        if (clip && this.soundPreference) this.audio?.playOneShot(clip, .45);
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
        this.sceneryRoot = this.nodeAt(this.stage, 'Scenery', 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        this.under = this.nodeAt(this.stage, 'GroundShadows', 0, 0, STAGE_WIDTH, STAGE_HEIGHT).addComponent(Graphics);
        this.actorRoot = this.nodeAt(this.stage, 'Combatants', 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        this.over = this.nodeAt(this.stage, 'ProjectilesAndMeters', 0, 0, STAGE_WIDTH, STAGE_HEIGHT).addComponent(Graphics);
        for (let i = 0; i < 18; i++) this.texts.push(this.label(this.stage, `BattleText${i}`, 0, 0, 330, 36, 16));
        for (let i = 0; i < 3; i++) {
            const node = this.nodeAt(this.stage, `Enemy${i}`, 0, 0, 180, 132);
            this.bindPress(node, () => {
                if (!node.active) return;
                if (this.intel) {
                    const id=this.frame?.snapshot.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy')[i]?.components.battleUnit?.unitId;
                    this.focusIntel(this.intel.rows.findIndex(row=>row.id===id));
                    return;
                }
                if (this.menu.page === 'recipients') {
                    this.selectSlot(this.recipientRow(i));
                    return;
                }
                if (this.menu.page !== 'targets') return;
                const units = this.frame?.snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
                const unit = units?.[i]?.components.battleUnit;
                if (unit) this.choose(`enemy:${unit.unitId}`);
            }); this.targets.push(node);
        }
        this.header = this.nodeAt(this.root, 'BattleHeader', 0, 0, 1, 1).addComponent(Graphics);
        this.title = this.label(this.root, 'BattleTitle', 0, 0, 1, 1, 17);
        this.region = this.label(this.root, 'BattleRegion', 0, 0, 1, 1, 16);
        this.wanted = this.label(this.root,'BountyTarget',0,0,1,1,18);
        this.threat = this.label(this.root,'EnemyWindup',0,0,1,1,18);
        this.threat.color = color('#ffbe75');
        this.threat.enableWrapText = false;
        this.threat.overflow = Label.Overflow.SHRINK;
        this.wanted.color = color(ACCENT);
        this.wanted.enableWrapText = false;
        this.wanted.overflow = Label.Overflow.SHRINK;
        this.region.color = color(MUTED);
        this.region.enableWrapText = false;
        this.region.overflow = Label.Overflow.SHRINK;
        this.title.enableWrapText = false;
        this.title.overflow = Label.Overflow.SHRINK;
        this.title.horizontalAlign = this.region.horizontalAlign = 0;
        this.caption = this.label(this.root, 'BattleCaption', 0, -130, 1160, 22, 17);
        this.caption.color = color(MUTED);
        this.caption.enableWrapText = false;
        this.caption.overflow = Label.Overflow.SHRINK;
        this.commandHeading = this.label(this.root, 'CommandHeading', -440, -163, 290, 28, 19);
        this.informationHeading = this.label(this.root, 'InformationHeading', 0, 0, 1, 1, 19);
        this.informationHeading.string = '队伍';
        this.commandHeading.enableWrapText = false;
        this.commandHeading.overflow = Label.Overflow.SHRINK;
        this.commandHeading.horizontalAlign = this.informationHeading.horizontalAlign = 0;
        this.commandHeading.color = this.informationHeading.color = color(PAPER);
        this.actionRows = ['ActionName', 'ActionTarget', 'ActionOutcome'].map((name, i) => {
            const row = this.label(this.root, name, 0, 0, 1, 1, i === 2 ? 20 : 19);
            row.horizontalAlign = 0;
            row.enableWrapText = false;
            row.overflow = Label.Overflow.SHRINK;
            row.color = color(i === 2 ? ACCENT : PAPER);
            return row;
        });
        this.status = this.label(this.root, 'InformationStatus', 166, -205, 816, 46, 18);
        this.crewCells = Array.from({length:3}, (_, row) =>
            ['Name','HP','SP','Ammo','Order'].map(field => {
                const cell = this.label(this.status.node, `Crew${row}${field}`, 0, 0, 1, 1, 17);
                cell.horizontalAlign = 0;
                cell.enableWrapText = false;
                cell.overflow = Label.Overflow.SHRINK;
                cell.node.active = false;
                return cell;
            }));
        this.readout = this.nodeAt(this.root, 'Readout', 0, 0, 1, 1);
        this.readoutContent = this.nodeAt(this.readout, 'ReadoutContent', 0, 0, 1, 1);
        if (Mask && ScrollView) {
            this.readout.addComponent(Mask);
            this.readoutScroll = this.readout.addComponent(ScrollView);
            this.readoutScroll.horizontal = false;
            this.readoutScroll.content = this.readoutContent;
        }
        this.context = this.label(this.readoutContent, 'MenuContext', 0, 0, 1, 1, 18);
        this.log = this.label(this.readoutContent, 'BattleLog', 0, 0, 1, 1, 18);
        this.growthCells=Array.from({length:4},(_,i)=>['Level','Progress','Effect'].map(key=>{
            const cell=this.label(this.readoutContent,'Growth'+i+key,0,0,1,1,18);
            cell.node.active=false;
            cell.horizontalAlign=0;
            cell.enableWrapText=false;
            cell.overflow=Label.Overflow.SHRINK;
            return cell;
        }));
        this.context.color = color(ACCENT);
        this.context.horizontalAlign = 0;
        this.status.horizontalAlign = this.log.horizontalAlign = 0;
        this.status.verticalAlign = this.context.verticalAlign = this.log.verticalAlign = 0;
        this.context.overflow = this.log.overflow = Label.Overflow.RESIZE_HEIGHT;
        const button = (name: string, x: number, y: number, width: number, action: () => void): Node => {
            const label = this.label(this.root, name, x, y, width, 38, 20);
            label.string = name;
            this.bindPress(label.node,action);
            return label.node;
        };
        this.actionAdvance = button('Z  继续', 0, 0, 90, () => {
            if (this.playback.busy) this.keyboard('confirm');
        });
        const advanceLabel = this.actionAdvance.getComponent(Label)!;
        advanceLabel.fontSize = 17; advanceLabel.lineHeight = 21;
        advanceLabel.color = color(MUTED);
        advanceLabel.enableWrapText=false;
        advanceLabel.overflow=Label.Overflow.SHRINK;
        this.skip = button('跳过', 0, 0, 90, () => this.skipPresentation());
        const stop = () => {
            if (!this.automatic) return;
            this.takeControl();
            this.playMenuCue('cancel');
        };
        this.autoButton = button('自动选择指令', 180, 299, 172, stop);
        this.autoButton.on(Node.EventType.TOUCH_START, stop);
        const autoLabel = this.autoButton.getComponent(Label)!;
        autoLabel.string = 'X  停止自动';
        autoLabel.fontSize = 17;
        autoLabel.color = color(ACCENT);
        // Six combat shortcuts and a separate return button for a queued ally.
        for (let i = 0; i < 7; i++) {
            const control = button(`Menu${i}`, -515 + i % 2 * 150, -210 - Math.floor(i / 2) * 48, 144,
                () => this.selectSlot(i));
            // Take over on contact, before the automatic timer can fire under a held finger.
            control.on(Node.EventType.TOUCH_START, () => { if (control.active) this.takeControl(); });
            this.controls.push(control);
        }
        this.balances = this.label(this.root, 'ResultDetails', 0, 0, 1, 1, 17);
        this.balances.horizontalAlign = 0;
        this.balances.lineHeight = 22;
        this.balances.enableWrapText = false;
        this.balances.overflow = Label.Overflow.SHRINK;
        this.review = button('查看本场战报', 0, 0, 1, () => this.toggleReport());
        const reviewLabel = this.review.getComponent(Label)!;
        reviewLabel.horizontalAlign = 0;
        reviewLabel.fontSize = 17;
        reviewLabel.lineHeight = 20;
        reviewLabel.color = color(MUTED);
        this.previousReport = button('← 上页', 0, 0, 1, () => this.pageReview(-1));
        this.nextReport = button('下页 →', 0, 0, 1, () => this.pageReview(1));
        this.intelButton=button('BattleIntel',0,0,1,()=>this.intel ? this.flipIntel(1) : this.keyboard('intel'));
        this.intelButton.on(Node.EventType.TOUCH_START,()=>{ if (this.intelButton.active) this.takeControl(); });
        this.intelPage=button('BattleIntelPage',0,0,1,()=>this.flipIntel(-1));
        this.intelAim=button('BattleIntelAim',0,0,1,()=>this.aimIntelShell());
        this.previousWeapon=button('PreviousWeapon',0,0,1,()=>this.turnWeapon(-1));
        this.nextWeapon=button('NextWeapon',0,0,1,()=>this.turnWeapon(1));
        for (const node of [this.previousReport,this.nextReport,this.intelButton,this.intelPage,this.intelAim,this.previousWeapon,this.nextWeapon]) {
            const label = node.getComponent(Label)!;
            label.fontSize = 17;
            label.lineHeight = 21;
            label.color = color(ACCENT);
            label.enableWrapText = false;
            label.overflow = Label.Overflow.SHRINK;
        }
        const holdResult = () => {
            if (this.finish.active && !this.resultHeld) {
                this.resultHeld = true;
                this.project();
            }
        };
        this.finish = button('结束战斗，返回地图', -440, -252, 300, () => this.confirmFinish());
        for (const node of [this.readout,this.review,this.finish,this.intelButton]) node.on(Node.EventType.TOUCH_START,holdResult);
        if (assets.sounds && AudioSource && !this.audio) {
            this.audio = this.node.addComponent(AudioSource);
            this.audio.playOnAwake = false;
        }
        if (assets.music) this.ensureMusicSource();
        this.off = app.subscribeUpdates(update => {
            if (this.frame?.snapshot.commandSequence !== update.snapshot.commandSequence) this.pressed = undefined;
            const previousId = this.frame?.snapshot.battle?.id;
            if (update.snapshot.battle?.id !== previousId) {
                this.encounterEnded = false;
                if (this.report && update.events.some(e => e.type === 'BattleFinished' && e.data.battleId === previousId))
                    this.lastReport = this.report;
                this.stopAutomatic();
                this.report = undefined;
                this.reviewing = this.resultHeld = false;
                this.messages.observe('');
            }
            this.frame = update;
            this.playback.observe(update.snapshot, update.events);
            this.syncMusic();
            this.project();
        });
    }
    private actionPress(): ActionPress {
        return {cue:this.playback.current,impacted:this.playback.impacted,at:this.clock};
    }
    private isCurrentTap(press:ActionPress): boolean {
        return press.cue===this.playback.current && press.impacted===this.playback.impacted
            && (!press.cue || this.clock-press.at<FAST_FORWARD_DELAY_MS);
    }
    // Cocos reuses each button for different orders, targets and party members. Only
    // the latest finger can confirm, and only while its original choice is still live.
    private bindPress(node: Node, action: () => void): void {
        const root = this.root;
        const live = () => this.root === root && root.active && node.active;
        const owns = (event: EventTouch) => this.pressed?.node === node && this.pressed.id === event.getID();
        node.on(Node.EventType.TOUCH_START,(event?: EventTouch) => {
            if (!live()) return;
            this.confirmHold=undefined;
            this.pressed = {node,id:event?.getID(),...this.actionPress()};
        });
        node.on(Node.EventType.TOUCH_CANCEL,(event?: EventTouch) => {
            if (!event || owns(event)) this.pressed = undefined;
        });
        node.on(Node.EventType.TOUCH_END,(event?: EventTouch) => {
            if (!live() || (event && !owns(event))) return;
            const press = this.pressed;
            this.pressed = undefined;
            if (node === this.actionAdvance && press && !this.isCurrentTap(press)) return;
            action();
        });
    }
    private nodeAt(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
        const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(w, h); return node;
    }
    private label(parent: Node, name: string, x: number, y: number, w: number, h: number, size: number): Label {
        const node = this.nodeAt(parent, name, x, y, w, h), label = node.addComponent(Label);
        label.fontSize = size; label.lineHeight = size + 5; label.color = color(PAPER);
        label.overflow = Label.Overflow.CLAMP; label.enableWrapText = true;
        node.getComponent(UITransform)!.setContentSize(w, h);
        label.horizontalAlign = 1; label.verticalAlign = 1;
        label.enableOutline = false;
        return label;
    }
    private setFrame(node: Node, texture: string, r: FrameRect): void {
        const key = `${texture}.${r.x}.${r.y}.${r.w}.${r.h}`; let frame = this.frames.get(key);
        if (!frame) { frame = new SpriteFrame(); frame.packable = false; frame.texture = this.assets.textures[texture]; frame.rect = new Rect(r.x, r.y, r.w, r.h); this.frames.set(key, frame); }
        node.getComponent(Sprite)!.spriteFrame = frame;
    }
    private drawSprites(parent: Node, pool: Node[], sprites: BattleSprite[]): void {
        // Layered enemies can coexist with three fully fitted tanks and a blast.
        while (pool.length < sprites.length) {
            const node = this.nodeAt(parent, parent.name+pool.length, 0, 0, 1, 1);
            node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
            pool.push(node);
        }
        pool.forEach((node, i) => {
            const sprite = sprites[i]; node.active = !!sprite; if (!sprite) return;
            this.setFrame(node, sprite.texture, sprite.frame);
            const image = node.getComponent(Sprite)!;
            // Vehicle enamel uses source luminance. Enemy tints and flashes retain their source colours.
            if (image.grayscale !== !!sprite.paint) image.grayscale = !!sprite.paint;
            const tint = sprite.paint ?? sprite.tint;
            image.color = tint ? color(tint,sprite.alpha) : new Color(255,255,255,Math.round(sprite.alpha*255));
            if (pool === this.scenery) node.setScale(1,sprite.flipY ? -1 : 1,1);
            this.place(node, sprite.x + sprite.w / 2 - STAGE_WIDTH / 2, STAGE_HEIGHT / 2 - sprite.y - sprite.h / 2, sprite.w, sprite.h);
        });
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
    private applyLayout(party = false): void {
        const viewport = syncCreatorViewport();
        if (this.viewport === viewport && this.layout.party === party) return;
        this.pressed = undefined;
        this.viewport = viewport;
        const layout = this.layout = battleViewportLayout(viewport,party);
        const { width, height } = viewport;
        const { top, bottom, content, commands, info, stage, stageScale, backgroundScale, headerHeight } = layout;
        this.root.getComponent(UITransform)!.setContentSize(width, height);
        this.place(this.stage, stage.x, stage.y, stage.width / stageScale, stage.height / stageScale);
        this.stage.setScale(stageScale,stageScale,1);
        const backdropZoom = backgroundScale / stageScale;
        const overflow = (STAGE_HEIGHT * backdropZoom - stage.height / stageScale) / 2;
        // Keep the backdrop near the actors' contact line while cropping its edges.
        const backdropY = layout.vertical ? overflow : Math.min(overflow, party ? 108 : 70 * (backdropZoom - 1));
        this.place(this.background, 0, backdropY, STAGE_WIDTH * backdropZoom, STAGE_HEIGHT * backdropZoom);
        const {portrait,headingHeight,footerHeight,footerY} = layout;
        const typeSize = (label: Label, normal: number, large: number, leading = 4) => {
            label.fontSize = portrait ? large : normal;
            label.lineHeight = label.fontSize + leading;
        };
        const statusY = top - headerHeight / 2 - 7;
        const edge = 10, regionWidth = portrait ? 164 : 122, titleWidth = portrait ? 152 : 112;
        const skipWidth = portrait ? 116 : 76;
        typeSize(this.wanted,18,23);
        typeSize(this.threat,18,23);
        typeSize(this.region,16,23); typeSize(this.title,17,24);
        typeSize(this.skip.getComponent(Label)!,20,26);
        this.place(this.region.node, -width / 2 + edge + 9 + regionWidth / 2, statusY, regionWidth, headerHeight);
        this.place(this.title.node, -width / 2 + edge + 9 + regionWidth + titleWidth / 2, statusY, titleWidth, headerHeight);
        this.place(this.skip,width / 2 - edge - skipWidth/2,statusY,skipWidth,headerHeight);
        this.place(this.caption.node,0,layout.captionY,content,layout.captionHeight);
        typeSize(this.caption,17,25,5);
        typeSize(this.commandHeading,19,26); typeSize(this.informationHeading,19,26);
        const commandWidth = commands.width - 26;
        const headingOffset = portrait ? 22 : 17;
        const headingBand = portrait ? 36 : 23;
        this.place(this.commandHeading.node,commands.x,commands.y+commands.height/2-headingOffset,commandWidth,headingBand);
        const headingY = info.y + info.height / 2 - headingOffset;
        const pageWidth = Math.min(portrait ? 120 : 88, Math.floor((info.width - 26) / 4));
        const right = info.x + info.width / 2 - 13;
        this.place(this.informationHeading.node,info.x-pageWidth,headingY,info.width-26-2*pageWidth,headingBand);
        this.informationHeading.enableWrapText = false;
        this.informationHeading.overflow = Label.Overflow.SHRINK;
        for (const pair of [[this.previousReport,this.nextReport],[this.intelPage,this.intelButton]]) {
            pair.forEach((node,i)=>{
                typeSize(node.getComponent(Label)!,17,23);
                this.place(node,right-(1.5-i)*pageWidth,headingY,pageWidth,portrait ? 42 : 30);
            });
        }
        typeSize(this.status,17,party ? 23 : 25,3);
        const step = portrait ? Math.floor((commands.height-headingHeight-footerHeight-18)/3)
            : Math.min(32, Math.floor((commands.height - 66) / 3));
        this.actionRows.forEach((row, i) => {
            typeSize(row,i===2 ? 20 : 19,i===2 ? 30 : 27);
            this.place(row.node,commands.x,commands.y+commands.height/2-headingHeight-1-(i+.5)*step,commandWidth,step);
        });
        for (const node of [this.actionAdvance,this.autoButton]) {
            typeSize(node.getComponent(Label)!,17,26);
            this.place(node,commands.x,footerY,commandWidth,footerHeight);
        }
        this.readoutWidth = info.width - 26;
        // The portrait status strip has a larger font. Reserve its last third for
        // the queued order, without moving the HP and SP columns as effects change.
        const widths = this.fullCrewStats() ? [.14,.18,.20,.17,.31] : [.16,.16,.16,.19,.33];
        this.crewCells.forEach(row => {
            let left = -this.readoutWidth/2;
            row.forEach((cell,i) => {
                const w = this.readoutWidth * widths[i];
                cell.fontSize = this.status.fontSize;
                cell.lineHeight = this.status.lineHeight;
                this.place(cell.node,left+w/2,0,w-4,cell.lineHeight);
                left += w;
            });
        });
        this.readoutPage = '';
        typeSize(this.balances,17,26,5);
        typeSize(this.review.getComponent(Label)!,17,25);
        typeSize(this.finish.getComponent(Label)!,20,28);
        const resultHeight = portrait ? footerHeight : 34, resultY = portrait ? footerY : bottom+22;
        const balanceHeight = portrait ? Math.min(78,commands.height-2*resultHeight-headingHeight-20) : 50;
        this.place(this.balances.node,commands.x,commands.y+commands.height/2-headingHeight-4-balanceHeight/2,commandWidth,balanceHeight);
        this.place(this.review,commands.x,resultY+resultHeight+1,commandWidth,resultHeight);
        this.place(this.finish,commands.x,resultY,commandWidth,resultHeight);
        this.finish.getComponent(Label)!.string = '返回地图';
    }
    private box(rect: ViewportRect, shade: string, alpha = 1, graphics = this.panel): void {
        graphics.fillColor = color(shade,alpha);
        graphics.rect(rect.x-rect.width/2,rect.y-rect.height/2,rect.width,rect.height);
        graphics.fill();
    }
    private window(rect: ViewportRect): void {
        rect = { x:Math.round(rect.x), y:Math.round(rect.y),
            width:2*Math.round(rect.width/2), height:2*Math.round(rect.height/2) };
        this.box(rect, BORDER);
        this.box({ ...rect, width: rect.width - 4, height: rect.height - 4 }, WINDOW);
        this.box({ ...rect, width: rect.width - 8, height: rect.height - 8 }, BORDER);
        this.box({ ...rect, width: rect.width - 10, height: rect.height - 10 }, WINDOW);
    }
    private drawCursor(x: number, y: number): void {
        const left = Math.round(x), middle = Math.round(y);
        for (let i = 0; i < 4; i++) {
            this.box({ x:left+i*2, y:middle, width:2, height:14-i*4 }, PAPER);
        }
    }
    private fullCrewStats(): boolean { return this.readoutWidth >= 590 && !this.layout.portrait; }
    private showCrew(rows?: CrewReadout[]): void {
        // Very narrow split panels use the existing continuous text, as do intel
        // pages and single-character battles. Only one representation is visible.
        const grid = this.readoutWidth >= 440 ? rows : undefined;
        this.status.enabled = !grid;
        const full = this.fullCrewStats();
        const tone = (value: number, max: number) => value === 0 ? '#ff9787' : value * 4 <= max ? '#ffcd79' : PAPER;
        this.crewCells.forEach((cells, i) => {
            const row = grid?.[i];
            for (const cell of cells) cell.node.active = !!row;
            if (!row || !grid) return;
            const y = ((grid.length-1)/2-i) * this.status.lineHeight;
            const values = [row.name, 'HP '+row.hp+(full ? '/'+row.maxHp : ''),
                row.sp === undefined ? '徒步' : 'SP '+row.sp+(full ? '/'+row.maxSp : ''), row.ammo, row.detail];
            const colors = [row.selected ? ACCENT : PAPER, tone(row.hp,row.maxHp),
                row.sp === undefined ? MUTED : tone(row.sp,row.maxSp!), row.empty ? '#ff9787' : PAPER, ACCENT];
            cells.forEach((cell, j) => {
                if (cell.node.position.y !== y) cell.node.setPosition(cell.node.position.x,y);
                cell.string = values[j];
                cell.color = color(colors[j]);
            });
        });
    }
    private showGrowth(member?: MemberGrowth): void {
        const grid = member && this.readoutWidth >= 440 ? member.rows : undefined;
        this.log.enabled = !grid;
        const width=this.readoutWidth, height=this.readoutHeight;
        const step=Math.min(this.log.lineHeight+3, Math.floor(height/4));
        this.growthCells.forEach((row,i)=>{
            const data=grid?.[i];
            let left=-width/2;
            row.forEach((cell,j)=>{
                cell.node.active=!!data;
                if (!data) return;
                const cellWidth=width * (j===0 ? .28 : j===1 ? .37 : .35);
                this.place(cell.node,left+cellWidth/2, height/2-(i+.5)*step,cellWidth-4,step);
                cell.fontSize=Math.min(this.log.fontSize,step-3);
                cell.lineHeight=step-1;
                cell.string=data.values[j];
                const highlight=j===0 ? data.improved : j===1 && data.practiced;
                cell.color=color(highlight ? ACCENT : j===1 ? MUTED : PAPER);
                left+=cellWidth;
            });
        });
    }

    private placeReadout(statusLines: number): void {
        const { info, infoBottom } = this.layout;
        const statusTop = info.y + info.height/2 - this.layout.headingHeight;
        const statusHeight = statusLines * this.status.lineHeight;
        const top = statusTop - statusHeight - 5;
        const height = Math.max(20, top - infoBottom - 10);
        if (this.readoutAvailable === height && this.readoutPage) return;
        const boost = this.layout.portrait ? 6 : 0;
        this.log.fontSize = this.context.fontSize = (statusLines >= 3 ? 16 : 18) + boost;
        this.log.lineHeight = this.context.lineHeight = (statusLines >= 3 ? 19 : 23) + boost;
        this.place(this.status.node,info.x,statusTop-statusHeight/2,this.readoutWidth,statusHeight);
        this.status.enableWrapText = false;
        this.status.overflow = Label.Overflow.SHRINK;
        this.readoutPage = '';
        this.readoutAvailable = height;
    }
    private updateReadout(context: string, log: string, result: boolean, review = false): void {
        const summary = result && !this.playback.busy && !review;
        const page = this.intel ? 'intel' : review ? 'review' : summary ? 'result' : this.menu.page;
        const pageChanged = page !== this.readoutPage;
        const logChanged = log !== this.log.string;
        if (!pageChanged && !logChanged && context === this.context.string) return;
        this.readoutPage = page;
        // Shoulder keys change weapons while aiming. Fit the full effect text without
        // asking the player to scroll a masked row underneath the party roster.
        const aiming=page==='targets' && !!context && !log;
        this.context.overflow=aiming ? Label.Overflow.SHRINK : Label.Overflow.RESIZE_HEIGHT;
        const fitLog = review || (summary && !context);
        this.log.overflow = fitLog ? Label.Overflow.SHRINK : Label.Overflow.RESIZE_HEIGHT;
        this.context.string = context;
        this.log.string = log;
        const partHeight = (label: Label): number => {
            if (!label.string) { label.node.active = false; return 0; }
            label.node.active = true;
            const transform = label.node.getComponent(UITransform)!;
            if ((fitLog && label === this.log) || (aiming && label === this.context)) {
                transform.setContentSize(this.readoutWidth, this.readoutAvailable);
                return this.readoutAvailable;
            }
            transform.setContentSize(this.readoutWidth, label.lineHeight);
            label.updateRenderData?.(true);
            return Math.max(label.lineHeight, transform.height);
        };
        const contextHeight = partHeight(this.context), logHeight = partHeight(this.log);
        const gap = contextHeight && logHeight ? 7 : 0;
        const content = contextHeight + gap + logHeight;
        // RESIZE_HEIGHT includes font padding. Keep that padding and trim whole text
        // rows only, so neither end of a long report shows half a line.
        const overflow = Math.max(0, content - this.readoutAvailable);
        const line = this.log.lineHeight;
        const clipped = overflow && !context ? Math.ceil(overflow / line) * line : overflow;
        this.readoutHeight = clipped ? Math.max(line, content - clipped) : this.readoutAvailable;
        const top = this.layout.infoBottom + 10 + this.readoutAvailable;
        this.place(this.readout, this.layout.info.x, top - this.readoutHeight / 2, this.readoutWidth, this.readoutHeight);
        const contentHeight = Math.max(this.readoutHeight, content);
        this.logScrollRange = !context && log ? contentHeight - this.readoutHeight : 0;
        this.place(this.readoutContent,0,(this.readoutHeight-contentHeight)/2,this.readoutWidth,contentHeight);
        let y = contentHeight / 2;
        this.context.node.setPosition(0,y-contextHeight/2);
        y -= contextHeight + gap;
        this.log.node.setPosition(0,y-logHeight/2);
        if (!result && !context) this.readoutScroll?.scrollToBottom(0);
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
        if (!s || s.battle?.phase !== 'command' || this.playback.busy) return;
        this.denied = '';
        if (id==='tactics') {
            this.tactics=automaticChoices(s);
            // Don't default to spending reserved ammunition when both conserving choices are unavailable.
            this.menuCursor=this.tactics[0].preview ? 0 : this.tactics.length;
            this.playMenuCue('confirm');
            this.project();
            return;
        }
        if (this.tactics) {
            if (id==='back') {
                this.tactics=undefined;
                this.menuCursor=this.menu.view(s,true).entries.length;
                this.playMenuCue('cancel');
            } else {
                const option=this.tactics.find(row=>row.id===id);
                if (!option?.preview) return;
                this.tactics=undefined;
                this.startAutomatic(option.id);
                this.playMenuCue('confirm');
            }
            this.project();
            return;
        }
        if (id === 'presentation') {
            this.presentationOptions = true;
            this.menuCursor = 0;
            this.playMenuCue('confirm');
            this.project();
            return;
        }
        if (this.presentationOptions) {
            if (id === 'back') {
                this.presentationOptions = false;
                // Some character classes have an extra action before settings.
                this.menuCursor = this.menu.view(s, true).entries.length - 1;
            } else if (id === 'speed') {
                this.playback.speed = this.playback.speed === 4 ? 1 : this.playback.speed * 2;
            } else if (id === 'hold') {
                this.holdToFastForward = !this.holdToFastForward;
                this.onHoldChange?.(this.holdToFastForward);
            } else if (id === 'motion') {
                this.playback.reducedMotion = !this.playback.reducedMotion;
                this.onMotionChange?.(this.playback.reducedMotion);
            } else if (id === 'sound') {
                this.soundPreference = this.playback.sound = !this.soundPreference;
                if (!this.soundPreference) {
                    this.automaticFire?.stop();
                    this.stopGuidance();
                }
                this.onSoundChange?.(this.soundPreference);
            } else if (id === 'automatic') {
                this.presentationOptions = false;
                this.startAutomatic('standard');
            }
            this.playMenuCue(id === 'back' ? 'cancel' : 'confirm');
            this.project();
            return;
        }
        if (id === 'loadout-next' || id === 'items-next') { this.turnInventoryPage(1); return; }
        const previous = this.menu.page;
        const action = this.menu.choose(id, s, true);
        if (this.menu.page !== previous) {
            if (id !== 'back' && !action) this.pageFocus.set(previous, Math.max(0, this.entries.findIndex(e=>e.id===id)));
            this.menuCursor = id === 'back' ? this.pageFocus.get(this.menu.page) ?? 0 : action ? 0 : this.menu.cursorForPage(s);
            this.loadoutPage = 0;
            if (this.menu.page === 'items' && id !== 'back') {
                this.itemsPage = Math.floor(this.menuCursor / PAGED_BATTLE_ROWS);
                this.menuCursor %= PAGED_BATTLE_ROWS;
            }
            this.loadoutNotice = ''; this.error = '';
        }
        this.target = this.menu.target;
        if (action?.type === 'UndoOrder') {
            if (!this.action(action)) { this.playMenuCue('deny'); return; }
            this.playMenuCue('cancel');
            this.project();
        } else if (action) {
            // The first action supplies feedback when the round starts. Queued orders
            // and equipment changes still need a separate acknowledgement.
            if (!this.action(action)) this.playMenuCue('deny');
            else if (this.frame?.snapshot.battle?.round === s.battle.round) this.playMenuCue('confirm');
        } else {
            if (this.menu.page !== previous) this.playMenuCue(id === 'back' ? 'cancel' : 'confirm');
            this.project();
        }
    }
    /** Issue orders on press. During playback wait for release so starting a hold never skips to impact. */
    pressConfirm(source:string|number): void {
        if (this.playback.current) {
            this.pressed=undefined;
            this.confirmHold={source,fromOrder:false,...this.actionPress()};
            return;
        }
        this.keyboard('confirm');
        if (this.playback.current && !this.automatic && this.holdToFastForward)
            this.confirmHold={source,fromOrder:true,...this.actionPress()};
    }
    releaseConfirm(source:string|number, canceled=false): void {
        const press=this.confirmHold;
        if (!press || press.source!==source) return;
        this.confirmHold=undefined;
        if (!canceled && !press.fromOrder && this.isCurrentTap(press)) this.keyboard('confirm');
    }
    private get advanceHeldSince(): number | undefined {
        if (this.automatic || !this.holdToFastForward || !this.playback.current || this.playback.speed >= 4) return undefined;
        const press=this.pressed;
        return press?.node===this.actionAdvance && press.cue ? press.at : this.confirmHold?.at;
    }
    /** On game hide, discard pending input but keep accepted party orders. */
    releaseInput(): void {
        this.confirmHold=undefined;
        this.pressed = undefined;
        this.stopAutomatic();
    }
    private startAutomatic(strategy:AutomaticStrategy):void {
        this.menu.choose('back',this.frame!.snapshot,true);
        this.menuCursor=this.pageFocus.get('commands') ?? 0;
        this.strategy=strategy;
        this.automatic=true;
    }
    private stopAutomatic(): void {
        this.automatic = false;
        this.strategy = 'standard';
        this.plannedOrder = undefined;
    }
    private takeControl(): void {
        if (!this.automatic) return;
        this.stopAutomatic();
        this.project();
    }
    private recipientRow(partyIndex: number): number {
        const id = this.frame?.snapshot.battle?.partyIds?.[partyIndex];
        return id === undefined ? -1 : this.entries.findIndex(entry=>entry.id==='ally:'+id);
    }
    private selectSlot(slot: number): void {
        if (this.intel) {
            if (slot===this.intel.rows.length) this.toggleIntel();
            else this.focusIntel(slot);
            return;
        }
        const snapshot = this.frame?.snapshot;
        if (snapshot?.battle?.phase !== 'command' || this.playback.busy) return;
        this.takeControl();
        const entry = this.entries[slot];
        if (!entry) return;
        if (!entry.enabled) {
            this.denied = entry.unavailable || entry.label+'　当前无法使用。';
            this.playMenuCue('deny');
            this.project();
            return;
        }
        this.menuCursor = slot;
        this.choose(this.menu.targetForEntry(entry.id, snapshot));
    }
    get cursorScope(): string | undefined {
        const battle = this.frame?.snapshot.battle;
        if (battle?.phase !== 'command' || this.playback.busy || this.automatic) return;
        return [battle.id, battle.round, battle.activeMemberId, this.menu.page, this.loadoutPage, this.itemsPage, this.presentationOptions, !!this.tactics, !!this.intel].join('/');
    }
    private toggleReport(view: 'actions' | 'growth' = 'actions'): void {
        if (!this.finish.active || !this.report || !this.root.active) return;
        if (view==='growth' && (!this.report.memberGrowth.length || this.reviewing==='actions')) return;
        this.resultHeld = true;
        this.reviewing = this.reviewing ? false : view;
        this.reviewPage = 0;
        this.readoutScroll?.stopAutoScroll();
        this.playMenuCue(this.reviewing ? 'confirm' : 'cancel');
        this.project();
    }
    private pageReview(by: number): void {
        if (!this.reviewing || !this.report || !this.finish.active) return;
        const page = this.reviewPage + by;
        const count=this.reviewing==='growth' ? this.report.memberGrowth.length : this.report.pages.length;
        if (page < 0 || page >= count) return;
        this.reviewPage = page;
        this.playMenuCue('cursor');
        this.project();
    }
    private turnReport(by: number): void {
        const scroll = this.readoutScroll;
        if (!scroll || !this.logScrollRange || this.menu.page !== 'commands' || this.presentationOptions) return;
        const line = this.log.lineHeight;
        const rows = Math.max(1, Math.floor(this.readoutHeight / line));
        const offset = scroll.getScrollOffset();
        const next = Math.min(this.logScrollRange, Math.max(0, (Math.round(offset.y / line) + by * rows) * line));
        if (Math.abs(next - offset.y) < .1) return;
        offset.y = next;
        scroll.stopAutoScroll();
        scroll.scrollToOffset(offset, 0);
        this.playMenuCue('cursor');
    }
    private turnWeapon(by: -1 | 1): void {
        const s=this.frame?.snapshot;
        if (!s || this.playback.busy || this.intel || !this.entries[this.menuCursor]?.id.startsWith('enemy:')) return;
        const choice=this.menu.cycleWeapon(s,by,this.menuCursor);
        if (!choice) return;
        this.menuCursor=choice.targetCursor;
        this.pageFocus.set('commands',choice.commandCursor);
        if (choice.ammoCursor!==undefined) this.pageFocus.set('ammo',choice.ammoCursor);
        this.denied=this.error='';
        this.playMenuCue('cursor');
        this.project();
    }
    private turnInventoryPage(by: number): void {
        const loadout = this.menu.page === 'loadout';
        if (!loadout && this.menu.page !== 'items') return;
        const pages = loadout ? this.loadoutPages : this.itemsPages;
        if (pages <= 1) return;
        if (loadout) this.loadoutPage = (this.loadoutPage+by+pages)%pages;
        else this.itemsPage = (this.itemsPage+by+pages)%pages;
        this.menuCursor = 0;
        this.denied = ''; this.loadoutNotice = '';
        this.playMenuCue('cursor');
        this.project();
    }
    /** Inspect without replacing the current menu, its selected member, or any pending orders. */
    private toggleIntel(): void {
        const s=this.frame?.snapshot;
        if (!s || s.battle?.phase!=='command' || this.playback.busy || this.returningBattle) return;
        if (this.intel) {
            const {scrollY}=this.intel;
            this.intel=undefined;
            this.playMenuCue('cancel');
            this.project();
            if (scrollY!==undefined && this.readoutScroll) {
                const offset=this.readoutScroll.getScrollOffset();
                offset.y=Math.min(scrollY,this.logScrollRange);
                this.readoutScroll.scrollToOffset(offset,0);
            }
            return;
        }
        this.takeControl();
        const rows=enemyBriefings(s,this.playback);
        if (!rows.length) return;
        const selected=this.entries[this.menuCursor];
        const aimed=selected && this.menu.targetPreview(selected.id,s)?.ids[0];
        const at=rows.findIndex(row=>row.id===aimed);
        const index=at>=0 ? at : Math.max(0,rows.findIndex(row=>row.wanted));
        const scrollY=this.logScrollRange ? this.readoutScroll?.getScrollOffset().y : undefined;
        const pages=rows[index].pages;
        const first=pages.some(p=>p.tab==='通话') ? '通话' : '口信';
        const page=s.battle.round ? 0 : Math.max(0,pages.findIndex(p=>p.tab===first));
        this.intel={rows,index,page,scrollY};
        this.playMenuCue('confirm');
        this.project();
    }
    private aimIntelShell(): void {
        const info=this.intel, s=this.frame?.snapshot;
        if (!info || !s || this.playback.busy || this.returningBattle) return;
        const enemy=info.rows[info.index], shellId=enemy.pages[info.page].shellId;
        if (!shellId) return;
        const aim=this.menu.aimFromIntel(s,enemy.id,shellId);
        if (!aim) return;
        this.intel=undefined;
        this.presentationOptions=false;
        this.tactics=undefined;
        this.loadoutPage=this.itemsPage=0;
        this.denied=this.error=this.loadoutNotice=this.target='';
        this.menuCursor=aim.targetCursor;
        this.pageFocus.set('commands',aim.commandCursor);
        this.pageFocus.set('ammo',aim.ammoCursor);
        this.playMenuCue('confirm');
        this.project();
    }
    private focusIntel(index:number): void {
        const info=this.intel;
        if (!info || !info.rows[index] || info.index===index) return;
        const tab=info.rows[info.index].pages[info.page].tab;
        info.index=index;
        info.page=Math.max(0,info.rows[index].pages.findIndex(p=>p.tab===tab));
        this.playMenuCue('cursor');
        this.project();
    }
    private flipIntel(by:number): void {
        const info=this.intel;
        if (!info) return;
        const count=info.rows[info.index].pages.length;
        if (count<2) return;
        info.page=(info.page+count+by)%count;
        this.playMenuCue('cursor');
        this.project();
    }
    keyboard(index: number | Facing | 'confirm' | 'back' | 'skip' | 'pageUp' | 'pageDown' | 'intel'): void {
        this.confirmHold=undefined;
        this.pressed = undefined;
        const s = this.frame?.snapshot;
        if (!s) return;
        if (!s.battle) return;
        if (index==='intel') {
            if (this.finish.active) this.toggleReport('growth');
            else this.toggleIntel();
            return;
        }
        if (this.intel) {
            const {rows,index:cursor}=this.intel;
            if (index==='back') this.toggleIntel();
            else if (index==='confirm' && rows[cursor].pages[this.intel.page].shellId) this.aimIntelShell();
            else if (typeof index==='number') this.focusIntel(index);
            else if (index==='north' || index==='south') this.focusIntel((cursor+rows.length+(index==='north' ? -1 : 1))%rows.length);
            else if (index!=='skip') this.flipIntel(index==='west' || index==='pageUp' ? -1 : 1);
            return;
        }
        if (index === 'skip') { this.skipPresentation(); return; }
        if (this.automatic && index === 'back') {
            this.takeControl();
            this.playMenuCue('cancel');
            return;
        }
        if (this.playback.busy) {
            if (index === 'confirm') {
                this.playback.advanceAction();
                this.project(true);
            }
            return;
        }
        if (s.battle.phase === 'result') {
            if (index === 'confirm') this.confirmFinish();
            else if (index === 'back') this.toggleReport();
            else if (index === 'pageUp' || index === 'pageDown' || index === 'north' || index === 'south' || index === 'west' || index === 'east') {
                if (!this.reviewing) this.toggleReport();
                else this.pageReview(index === 'pageUp' || index === 'north' || index === 'west' ? -1 : 1);
            }
            return;
        }
        this.takeControl();
        if (index === 'pageUp' || index === 'pageDown') {
            const by = index === 'pageUp' ? -1 : 1;
            if (this.menu.page === 'targets') this.turnWeapon(by);
            else if (this.menu.page === 'loadout' || this.menu.page === 'items') this.turnInventoryPage(by);
            else this.turnReport(by);
            return;
        }
        if (typeof index === 'number' || index === 'confirm' || index === 'back') {
            const slot = index === 'back' ? this.entries.findIndex(e=>e.id==='back') : index === 'confirm' ? this.menuCursor : index;
            this.selectSlot(slot);
            return;
        }
        this.moveCursor(index);
    }
    private moveCursor(direction: Facing): void {
        if (this.denied) { this.denied = ''; this.project(); }
        const origin = this.menuCells[this.menuCursor];
        if (!origin) return;
        const horizontal = direction === 'west' || direction === 'east';
        const step = direction === 'north' || direction === 'west' ? -1 : 1;
        if (horizontal && (this.menu.page === 'loadout' || this.menu.page === 'items') && !origin.footer) {
            this.turnInventoryPage(step); return;
        }
        if (horizontal && this.menu.page === 'targets') {
            const snapshot = this.frame?.snapshot;
            if (snapshot && this.menu.cycleTarget(this.entries[this.menuCursor].id, step, snapshot)) {
                this.playMenuCue('cursor');
                this.project();
            }
            return;
        }
        const enabled = this.menuCells.filter((_, index) => this.entries[index]?.enabled);
        let next: MenuCell | undefined;
        if (horizontal) {
            // Two-column command grids skip an empty weapon slot in the same way that vertical travel does.
            if (!origin.wide && !origin.footer) {
                next = enabled.filter(cell => !cell.wide && !cell.footer && cell.column !== origin.column)
                    .sort((a,b) => Math.abs(a.row-origin.row)-Math.abs(b.row-origin.row))[0];
            } else if (origin.footer) {
                next = enabled.find(cell => cell.footer && cell.column !== origin.column);
            }
        } else {
            const rows = Array.from(new Set(enabled.map(cell => cell.row))).sort((a,b) => a-b);
            const row = rows[(rows.indexOf(origin.row)+step+rows.length) % rows.length];
            next = enabled.filter(cell => cell.row === row)
                .sort((a,b) => Math.abs(a.column-origin.column)-Math.abs(b.column-origin.column))[0];
        }
        if (next && next !== origin) {
            this.menuCursor = this.menuCells.indexOf(next);
            this.playMenuCue('cursor');
            this.project();
        }
    }
    private skipPresentation(): void {
        if (!this.frame?.snapshot.battle) return;
        if (this.frame.snapshot.battle.phase !== 'result' && (this.playback.busy || this.messages.pending))
            this.playMenuCue('confirm');
        this.playback.skip();
        this.automaticFire?.stop();
        this.project(true);
    }
    private confirmFinish(): void {
        if (this.finish.active && this.root.active) this.playMenuCue('confirm');
        this.finishBattle();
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
        if (!s?.battle) return;
        const elapsed = Math.min(dt, .1), ms = elapsed * 1000;
        this.clock += ms;
        // Only the portion past the hold threshold runs at 4x. Keep the configured
        // speed, automatic preview, settlement and scene timers on their own clocks.
        const since=this.advanceHeldSince;
        const fastMs=since===undefined ? 0
            : Math.min(ms,Math.max(0,this.clock-since-FAST_FORWARD_DELAY_MS));
        const playbackMs=ms+fastMs*(4/this.playback.speed-1);
        this.playback.advance(playbackMs);
        this.messages.advance(playbackMs/1000);
        if (this.playback.victoryReady && !this.resultHeld) this.finishBattle();
        if (this.plannedOrder && this.clock >= this.nextAutomaticAt) {
            const {order} = this.plannedOrder;
            this.plannedOrder = undefined;
            if (!this.action(order)) {
                this.stopAutomatic();
                this.playMenuCue('deny');
            } else if (this.frame?.snapshot.battle?.round === s.battle.round) this.playMenuCue('confirm');
        }
        this.project();
    }
    private project(revealMessages = false): void {
        this.syncMusic();
        const s = this.frame?.snapshot, battle = s?.battle;
        this.root.active = !!battle;
        if (!battle || this.guidanceOwner!==this.playback.guidedFlight) this.stopGuidance();
        if (!this.playback.busy) {
            this.confirmHold=undefined;
            if (this.pressed?.node===this.actionAdvance) this.pressed=undefined;
        }
        if (!s || !battle) {
            if (s) this.menu.observe(s);
            this.intel=undefined;
            this.stopAutomatic(); this.loadoutNotice = ''; this.menuCursor = this.loadoutPage = this.itemsPage = 0;
            this.pageFocus.clear(); this.presentationOptions = false; this.tactics=undefined;
            return;
        }
        this.applyLayout((battle.partyIds?.length ?? 1)>1);
        const { width, height, compact } = this.viewport!;
        const { stage, commands, info, headerHeight } = this.layout;
        if (this.menu.observe(s,this.frame?.events)) {
            this.intel=undefined;
            this.plannedOrder = undefined;
            this.denied = '';
            this.loadoutPage = 0;
            this.itemsPage = 0;
            this.menuCursor = this.menu.cursorForPage(s);
            this.pageFocus.clear(); this.presentationOptions = false; this.tactics=undefined;
            this.target = '';
        }
        // At an exact cue boundary, show the next actor without a blank frame.
        if (this.playback.pending && !this.playback.current && !this.playback.intro) this.playback.advance(0);
        // Drain here so keyboard, touch and timed advancement sound on the same frame.
        for (const sound of this.playback.takeSounds()) this.playBattleSound(sound);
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
        this.box({ x:0, y:0, width, height }, WINDOW);
        this.box(stage, WINDOW);
        this.window(commands);
        this.window(info);
        this.header.clear();
        const busy = this.playback.busy, ready = battle.phase === 'command' && !busy;
        if (battle.phase !== 'command' || this.menu.page !== 'commands') this.stopAutomatic();
        if (this.automatic && ready && !this.plannedOrder) {
            // Count only visible command time. An animation or a skip must not consume the next decision.
            const plan=automaticPlan(s,this.strategy);
            this.plannedOrder=plan.preview;
            if (this.plannedOrder) this.nextAutomaticAt = this.clock + AUTOMATIC_PREVIEW_MS;
            else {
                this.stopAutomatic();
                if (plan.reason) this.denied='自动已停　'+plan.reason;
            }
        }
        const headerWidth = this.layout.portrait ? 334 : 252;
        this.box({ x: -width / 2 + 10 + headerWidth/2, y: this.title.node.position.y, width: headerWidth, height: headerHeight }, WINDOW, .96, this.header);
        this.skip.active = busy;
        if (busy) this.box({ x: this.skip.position.x, y: this.skip.position.y, width: this.layout.portrait ? 116 : 76, height: headerHeight }, WINDOW, .96, this.header);
        this.skip.getComponent(Label)!.color = color(ACCENT);
        this.autoButton.active = this.automatic;
        this.actionAdvance.active = busy && !this.autoButton.active;
        const since=this.advanceHeldSince;
        const holding=since!==undefined && this.clock-since>=FAST_FORWARD_DELAY_MS;
        if (this.actionAdvance.active) {
            this.actionAdvance.getComponent(Label)!.string=this.playback.intro || this.playback.speed>=4 || !this.holdToFastForward ? 'Z  继续'
                : holding ? '▶▶  快进中　松开恢复' : 'Z  继续　长按快进';
        }
        const returning = this.returningBattle || !!s.pending || !!this.frame?.scene?.busy;
        if (!ready || returning) this.intel=undefined;
        const infoView=this.intel, enemy=infoView?.rows[infoView.index];
        const page=infoView && enemy?.pages[infoView.page];
        this.intelButton.active=ready && !returning;
        this.intelPage.active=!!enemy && enemy.pages.length>1;
        this.intelAim.active=!!page?.shellId;
        this.intelButton.getComponent(Label)!.string=page ? '下页 ▶' : '敌情 M';
        this.intelPage.getComponent(Label)!.string='◀ 上页';
        const defeated = battle.outcome === 'defeat' && !busy;
        const checkpoint = defeated && battle.sourceObjectId === H07_EVENT ? h07Checkpoint(s.flags) : undefined;
        const canRescue = defeated && !!this.assets.content?.maps && !!battleRescueMap(s,this.assets.content.maps);
        this.finish.active = battle.phase === 'result' && !busy && !returning;
        if (this.finish.active && !this.report) this.report = completedBattleReport(s, this.playback);
        const settled = this.finish.active && !!this.report;
        this.review.active = this.balances.node.active = settled;
        const reviewOpen = settled && !!this.reviewing;
        const growth = this.report?.memberGrowth ?? [];
        const member = reviewOpen && this.reviewing==='growth' ? growth[this.reviewPage] : undefined;
        const pages = this.report?.pages ?? [];
        const count = member ? growth.length : pages.length;
        this.previousReport.active = reviewOpen && this.reviewPage > 0;
        this.nextReport.active = reviewOpen && this.reviewPage + 1 < count;
        this.informationHeading.string = reviewOpen ? (member?.heading ?? '本场战报')+'　'+(this.reviewPage+1)+' / '+count : '队伍';
        if (settled) {
            if (!reviewOpen && growth.length) {
                this.intelButton.active=true;
                this.intelButton.getComponent(Label)!.string='成长 M';
            }
            this.balances.string = this.report!.money + '\n' + (member?.level ?? this.report!.growth);
            this.review.getComponent(Label)!.string = this.reviewing ? '　X  回到结算' : '　X  查看战报';
        }
        const finishLabel = this.finish.getComponent(Label)!;
        finishLabel.string = checkpoint ? '　Z  退回'+checkpoint.name : canRescue ? '　Z  前往修理铺' : '　Z  返回地图';
        finishLabel.horizontalAlign = 0;
        finishLabel.color = color(ACCENT);
        if (this.finish.active) this.drawCursor(commands.x-commands.width/2+18,this.finish.position.y);
        const units = s.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy').map(e => e.components.battleUnit!);
        if (!units.some(u => u.unitId === this.target && u.hp > 0)) this.target = '';
        const mapId = s.map.mapId;
        const region = this.assets.battle?.backgrounds[battleRegion(battle.backgroundKey)]?.name || '锈河地区';
        const district = this.assets.content?.maps[mapId];
        const localEncounter = battle.source === 'random' && mapId !== 'r01_world';
        this.region.string = district && (localEncounter || district.evacuation || battle.sourceObjectId === HUB_DISPATCHER
            || southernContract(battle.sourceObjectId)) ? district.title : region;
        const bounty = battleBounty(battle.bountyId,battle.sourceObjectId);
        const award = settled && battle.outcome==='victory' && bounty && !s.rewards[bounty.id];
        // The final encounter has no bounty banner. Keep its receipt available
        // for the same explicit return as other major victories.
        const promoted = settled && growth.some(row=>row.promotions);
        if (award || promoted || (settled && battle.outcome==='victory' && battle.sourceObjectId===HUB_DISPATCHER)) this.resultHeld = true;
        this.wanted.node.active = !!bounty && (ready || !!award);
        const wantedWidth = this.wanted.node.active ? Math.min(352,width-headerWidth-28) : 0;
        if (bounty && this.wanted.node.active) {
            const size = wantedWidth;
            const x = width/2-10-size/2, y = this.title.node.position.y;
            this.box({x,y,width:size,height:headerHeight},WINDOW,.96,this.header);
            this.place(this.wanted.node,x,y,size-12,headerHeight);
            this.wanted.string = (award ? '讨伐成功　' : '通缉　')+bounty.label+'　'+bounty.payout+'G';
        }
        // The command log can scroll past the tell, especially after three party actions.
        // Keep warnings on screen while targeting or browsing supplies, never during playback.
        const warnings = ready && !returning && battle.round ? battleWarnings(s) : [];
        this.threat.node.active = warnings.length>0;
        if (this.threat.node.active) {
            const gap = width-headerWidth-wantedWidth-36;
            const text = warnings.join('　／　');
            const wanted = text.length*(this.threat.fontSize+1)+52;
            const below = gap < Math.min(wanted, 38+text.length*15) || (warnings.length>1 && gap<wanted*.86);
            const area = below ? width-20 : gap;
            const stacked = warnings.length>1 && (this.layout.portrait || area<wanted*.86);
            const size = Math.min(area,stacked ? Math.max(...warnings.map(w=>w.length))*(this.threat.fontSize+1)+52 : wanted);
            const rows = stacked ? warnings.length : 1;
            const height = headerHeight + (rows-1)*this.threat.lineHeight;
            const x = below ? 0 : wantedWidth ? (headerWidth-wantedWidth)/2 : width/2-10-size/2;
            const y = this.title.node.position.y-(below ? (headerHeight+height)/2+4 : (height-headerHeight)/2);
            this.box({x,y,width:size,height},WINDOW,.96,this.header);
            this.place(this.threat.node,x,y,size-12,height);
            this.threat.string = '！'+(stacked ? warnings.join('\n！') : text);
        }
        const round = busy ? Math.max(1,battle.round) : battle.round+1;
        const tempo = this.animations ? '  '+(holding ? 4 : this.playback.speed)+'×' : '';
        this.title.string = busy || battle.phase === 'command' ? '第 '+round+' 回合'+tempo
            : ({ victory: '战斗胜利', defeat: '战斗失败', fled: '成功脱离' }[battle.outcome!] || '');
        const rescueFailure = canRescue && this.frame?.scene?.lastError ? '救治场景加载失败，按回车重试。' : '';
        this.messages.observe(battleLog(s, this.playback, this.target));
        if (revealMessages || battle.phase === 'result' && !busy) this.messages.reveal();
        const menu = this.menu.view(s, ready);
        if (!ready) this.denied = '';
        // Resolve the cursor against what the player can see, including equipment page offsets and footer rows.
        const loadout = this.menu.page === 'loadout';
        const items = this.menu.page === 'items';
        let entries = this.automatic
            ? menu.entries.filter(entry => entry.id !== 'back') : menu.entries;
        if (this.tactics) {
            entries=[...this.tactics.map(row=>({id:row.id,label:row.label,enabled:ready && !!row.preview,
                status:row.preview ? undefined : '不可用', unavailable:row.reason})),
                {id:'back',label:'返回',enabled:ready}];
        } else if (this.presentationOptions) {
            entries = [
                { id: 'speed', label: `速度　${this.playback.speed}×`, enabled: ready },
                { id: 'motion', label: this.playback.reducedMotion ? '闪烁　关' : '闪烁　开', enabled: ready },
                { id: 'sound', label: this.soundPreference ? '音效　开' : '音效　关', enabled: ready },
                { id: 'automatic', label: '自动指令', enabled: ready },
                { id: 'hold', label: this.holdToFastForward ? '长按快进　开' : '长按快进　关', enabled: ready },
                { id: 'back', label: '返回', enabled: ready },
            ];
        } else if (this.menu.page === 'auxiliary') {
            entries = [...entries.slice(0,-1), { id: 'presentation', label: '演出设置', enabled: ready },
                {id:'tactics',label:'自动作战',enabled:ready,detail:'选择用弹方式，先看下一条指令。'}, ...entries.slice(-1)];
        } else if (loadout || items) {
            const choices = entries.filter(entry => entry.id !== 'back');
            const pages = Math.max(1, Math.ceil(choices.length / PAGED_BATTLE_ROWS));
            const page = (loadout ? this.loadoutPage : this.itemsPage) % pages;
            if (loadout) { this.loadoutPages = pages; this.loadoutPage = page; }
            else { this.itemsPages = pages; this.itemsPage = page; }
            entries = [...choices.slice(page * PAGED_BATTLE_ROWS, (page + 1) * PAGED_BATTLE_ROWS), ...entries.filter(entry => entry.id === 'back')];
            if (pages > 1) entries.push({ id: loadout ? 'loadout-next' : 'items-next', label: `翻页 ${page + 1}/${pages}`, enabled: ready });
        }
        this.entries = entries;
        const planned = this.plannedOrder;
        if (planned) this.menuCursor = entries.findIndex(entry => entry.id === planned.entry);
        if (ready && !entries[this.menuCursor]?.enabled) this.menuCursor = Math.max(0, entries.findIndex(e=>e.enabled));
        const selected = entries[this.menuCursor];
        const preview = ready && selected ? this.menu.targetPreview(selected.id, s) : undefined;
        const aims = ready ? queuedAttackAims(s) : [];
        const undoId = selected?.command?.type === 'UndoOrder' ? selected.command.previousId : undefined;
        const undo = undoId ? queuedOrderPreview(s,undoId,aims) : undefined;
        const tactic=this.tactics?.find(row=>row.id===selected?.id);
        const upcoming=this.denied ? undefined : tactic?.preview;
        const swap = selected?.command?.type === 'SwapDrivers' ? selected.command : undefined;
        const highlighted = enemy ? [enemy.id] : swap ? [swap.actorId,swap.otherId] : upcoming?.ids ?? planned?.ids ?? undo?.ids ?? preview?.ids;
        const sameTarget = preview && this.menu.page === 'targets'
            ? aims.filter(aim=>aim.ids.some(id=>preview.ids.includes(id))).map(aim=>aim.name) : [];
        const choices=preview && !infoView && !returning ? this.menu.weaponChoices(s) : undefined;
        this.nextWeapon.active=!!choices;
        this.previousWeapon.active=!!choices && choices.previous!==choices.next;
        if (choices) {
            this.previousWeapon.getComponent(Label)!.string='◀ '+choices.previous.label;
            this.nextWeapon.getComponent(Label)!.string=(this.previousWeapon.active ? '' : '换 ')+choices.next.label+' ▶';
        }
        const controlsHint = upcoming ? '下一步　'+upcoming.next : planned ?
            this.strategy==='standard' ? planned.text : '自动　'+planned.next : undo ? undo.text
            : [preview?.canCycle ? '← → 切换同类目标' : '', choices ? 'PgUp / PgDn 换武器' : '',
                sameTarget.length ? sameTarget.join('、')+(preview?.all ? '也瞄准了其中的敌人'
                    : (preview?.ids.length ?? 0) > 1 ? '也瞄准了这群敌人' : '也瞄准了这个目标') : '']
                .filter(Boolean).join('　　');
        this.caption.string = returning ? canRescue ? '正在准备修理铺救治场景…' : '正在返回地图…'
            : this.error || rescueFailure || this.loadoutNotice || (!busy && battle.phase === 'command' ? controlsHint : '');
        if (infoView && enemy) {
            this.caption.string=[infoView.rows.length>1 ? '↑↓ 切换敌人' : '', '← → 翻页', page?.shellId ? 'Z 瞄准' : 'Z 下一页'].filter(Boolean).join('　');
            this.informationHeading.string=enemy.name+'　'+enemy.body;
        }
        const draw = composeBattleScene(this.assets, s, this.playback, this.animations ? this.clock : 0, this.target, highlighted,
            this.layout.vertical,this.stage.getComponent(UITransform)!.contentSize);
        // The stage mask, background, labels and command windows stay anchored.
        const shake=-(draw.shakeY ?? 0);
        this.actorRoot.setPosition(0,shake);this.under.node.setPosition(0,shake);
        this.sceneryRoot.setPosition(0,shake);this.over.node.setPosition(0,shake);
        const background = draw.sprites.find(sprite => sprite.texture === 'battle-backgrounds'); this.background.active = !!background;
        if (background) this.setFrame(this.background, background.texture, background.frame);
        this.drawSprites(this.sceneryRoot,this.scenery,draw.scenery ?? []);
        this.shapes(this.under, draw.under); this.shapes(this.over, draw.over);
        const sprites = draw.sprites.filter(sprite => sprite !== background);
        this.drawSprites(this.actorRoot,this.sprites,sprites);
        this.texts.forEach((label, i) => {
            const t = draw.texts[i]; label.node.active = !!t; if (!t) return;
            label.string = t.text; label.fontSize = t.size; label.lineHeight = t.size + 5; label.color = color(t.color);
            label.enableOutline = true; label.outlineColor = color(WINDOW); label.outlineWidth = 2;
            label.node.setPosition(t.x - STAGE_WIDTH / 2, STAGE_HEIGHT / 2 - t.y + t.size / 3);
        });
        this.targets.forEach((node, i) => {
            const ally = !infoView && this.menu.page === 'recipients';
            node.name = (ally ? 'Recipient' : 'Enemy')+i;
            node.active = ready && (ally ? this.recipientRow(i)>=0 : (!!infoView || this.menu.page === 'targets') && i < units.length && units[i].hp > 0);
            if (!node.active) return;
            if (ally) {
                const slot = battlePartySlot(i,this.layout.vertical,battle.partyIds?.length);
                this.place(node,(slot.left+slot.right-STAGE_WIDTH)/2,STAGE_HEIGHT/2-slot.y,slot.right-slot.left,slot.height);
            } else {
                const slot = battleEnemySlot(units.length,i,this.layout.vertical,units[0]?.definitionId);
                // Cover the complete current pose, including tall turrets. Keep a comfortable
                // minimum tap area for small enemies, anchored on their ground line.
                const enemy = sprites.find(sprite=>sprite.enemyId===units[i].unitId);
                const bounds = enemy?.targetSize ?? enemy;
                const w = Math.max(180,bounds?.w ?? 0), h = Math.max(132,bounds?.h ?? 0);
                this.place(node,slot.x-STAGE_WIDTH/2,STAGE_HEIGHT/2-slot.y+h/2,w,h);
            }
        });
        const { id: actorId, person: hero, transport } = battleMember(s);
        const tank = transport?.vehicle;
        const driving = !!tank && this.playback.partyMode[actorId] === 'drive';
        const action = busy ? battleActionReadout(s, this.playback) : undefined;
        const entering = this.playback.intro > 0;
        this.commandHeading.string = battle.phase === 'result' && !busy ? '战斗结算'
            : busy ? entering ? '遭遇敌人' : action?.actor || '行动中'
            : planned ? this.strategy==='standard' ? '自动指令' : this.strategy==='free' ? '自动 · 不耗弹' : '自动 · 副炮优先'
            : this.tactics ? '自动作战' : this.presentationOptions ? '演出设置' : menu.heading;
        const lines = entering ? enemyGroups(s).map(group => group.name + ' ×' + group.unitIds.length)
            : action ? [action.action, action.target, action.outcome] : [];
        this.actionRows.forEach((label, i) => {
            label.node.active = !!lines[i];
            label.string = lines[i] || '';
        });
        const tempoHelp = selected?.id === 'speed' ? '只改变战斗演出速度。\n怪物待机仍按原速播放。'
            : selected?.id === 'hold' ? (this.holdToFastForward ? '长按确认约 0.3 秒，临时切到 4×。\n松开恢复所选速度。'
                : '按住确认也保持所选速度。\n短按继续，空格跳过。') : '';
        // A controller skips disabled rows. Explain the stop even when the initial focus is Back.
        const returnHelp=this.tactics?.[0].reason
            ? this.tactics[0].reason+'\n返回辅助指令，不消耗回合。' : '返回辅助指令，不消耗回合。';
        const context = ready && this.tactics ? this.denied || tactic?.help || returnHelp
            : ready && this.presentationOptions
            ? selected?.id==='automatic' ? '按火力优先自动作战，可能消耗特种弹。\n想留弹，返回辅助指令选「自动作战」。'
                : (tempoHelp && !this.animations ? '战斗动画已关闭。\n在「模式」中开启后生效。' : tempoHelp)
            : ready ? this.denied || ((loadout || swap) && selected?.detail ? selected.detail
                : [selected?.detail,preview?.detail,menu.context].filter(Boolean).join('\n')) : '';
        if (infoView) {
            this.commandHeading.string='敌情　'+(infoView.index+1)+' / '+infoView.rows.length;
            entries=[...infoView.rows.map(row=>({id:row.id,label:row.name,enabled:true,status:row.wanted ? '通缉' : undefined})),
                {id:'back',label:'返回　X',enabled:true}];
        }
        this.menuCells = entries.map((entry, index) => {
            const nextPage = entry.id === 'loadout-next' || entry.id === 'items-next';
            const footer = entry.id === 'back' || nextPage;
            const wide = !footer && (!!infoView || !!this.tactics || this.presentationOptions || this.menu.page !== 'commands' && this.menu.page !== 'auxiliary');
            return { footer, wide, row: footer ? 5 : wide ? index : Math.floor(index / 2),
                column: footer ? Number(nextPage) : wide ? .5 : index % 2 };
        });
        const lastRow = Math.max(2, ...this.menuCells.filter(cell => !cell.footer).map(cell => cell.row));
        const {portrait,headingHeight,footerY,footerHeight} = this.layout;
        const hasFooter = this.menuCells.some(cell=>cell.footer);
        // The return cell stays on the left. Show each available neighbour only once.
        const footerColumns=this.previousWeapon.active ? 3 : 2;
        const footerWidth=(commands.width-26)/footerColumns;
        if (this.intelAim.active) this.intelAim.getComponent(Label)!.string='瞄准 Z';
        if (choices || this.intelAim.active) {
            for (const node of this.intelAim.active ? [this.intelAim] : [this.previousWeapon,this.nextWeapon]) {
                const label=node.getComponent(Label)!;
                label.fontSize=portrait ? 25 : 16;
                label.lineHeight=label.fontSize+2;
                const column=node===this.previousWeapon ? 1 : footerColumns-1;
                this.place(node,commands.x+footerWidth*(column+.5-footerColumns/2),footerY,footerWidth,footerHeight);
            }
        }
        const reserve = portrait ? (hasFooter || this.menu.page==='commands' ? footerHeight+13 : 12) : 35;
        const rowHeight = Math.floor(Math.min(portrait ? 100 : compact ? 35 : 31,
            (commands.height - headingHeight - reserve - lastRow * 2) / (lastRow + 1)));
        this.controls.forEach((node, i) => {
            const entry = entries[i]; node.active = !!entry && ready;
            // Creator treats '/' as a path separator. Page counts and player names belong in the label.
            node.name = entry?.label && !entry.label.includes('/') ? entry.label : `Menu${i}`;
            if (!entry) return;
            const { wide, footer, row, column } = this.menuCells[i];
            const columns = footer ? footerColumns : 2;
            const cellWidth = (commands.width - 26) / columns;
            const x = wide ? commands.x : commands.x + (column + .5 - columns/2) * cellWidth;
            const y = footer ? footerY : commands.y + commands.height / 2 - headingHeight - rowHeight / 2 - row * (rowHeight + 2);
            const width = wide ? commands.width - 26 : cellWidth;
            this.place(node,x,y,width,footer ? footerHeight : rowHeight);
            const label = node.getComponent(Label)!;
            const selected = entry.enabled && i === (infoView?.index ?? this.menuCursor);
            label.horizontalAlign = 0;
            label.fontSize = portrait ? (loadout || footer ? 25 : 28) : (loadout || footer ? 16 : 19);
            label.lineHeight = label.fontSize + 2;
            label.enableWrapText = false;
            label.overflow = Label.Overflow.SHRINK;
            label.string = '　' + entry.label + (entry.count === undefined ? '' : ' ×' + entry.count)
                + (entry.status ? '　' + entry.status : '');
            label.color = color(selected ? ACCENT : entry.enabled ? PAPER : DISABLED);
            if (selected) this.drawCursor(x-width/2+5,y);
        });
        if (enemy && page && infoView) {
            this.showCrew();
            this.status.node.active=true;
            this.status.string=page.tab+' '+(infoView.page+1)+'/'+enemy.pages.length+'　'+page.title;
            this.placeReadout(1);
            this.updateReadout('',page.text,false,true);
            return;
        }
        const support = (unit?: {smoke?:number; rally?:number; stimulant?:number; burn?:{turns:number}}) => busy ? '' :
            (unit?.burn ? ' 人物着火' : '') + (unit?.stimulant ? ' 兴奋' : unit?.rally ? ' 鼓舞' : '') + (unit?.smoke ? ' 烟雾' : '');
        const acid = !busy && hero.actor!.corrosion ? ' 酸蚀' : '';
        const hullAcid = !busy && tank?.corrosion ? ' 酸蚀' : '';
        const hullFire = !busy && hero.battleUnit?.vehicleBurn ? ' 车体着火' : '';
        if (battle.partyIds && battle.partyIds.length > 1) {
            const roster = battle.partyIds.map((id,index) => {
                const { person, name, transport: mount } = battleMember(s, id);
                const hp = this.playback.partyHp[id] ?? person.actor!.hp;
                const personStatus = (!busy && person.actor?.corrosion ? ' 酸蚀' : '') + support(person.battleUnit);
                const paralyzed = !busy && person.battleUnit?.paralysisTurns ? ' 麻痹' : '';
                const vehicle = this.playback.partyMode[id] === 'drive' ? mount?.vehicle : undefined;
                const tankStatus = (!busy && vehicle?.corrosion ? ' 车体酸蚀' : '')
                    + (!busy && person.battleUnit?.vehicleBurn ? vehicle ? ' 车体着火' : ' 停放车着火' : '');
                const stock = this.playback.partyAmmo[id];
                const rounds = stock?.main ?? vehicle?.ammo ?? 0;
                const multiple = vehicle?.special || stock?.shells;
                const ammo = vehicle ? [
                    vehicle.mainGun ? (multiple ? '主' : '主炮 ') + rounds : '',
                    vehicle.special ? 'S-E'+(stock?.special ?? vehicle.specialAmmo ?? 0) : '',
                    stock?.shells ? '特'+stock.shells : '',
                ].filter(Boolean).join(' ') : '';
                const order = ready && (battle.queuedActions?.[id] ?? Object.values(battle.queuedActions ?? {})
                    .find(row=>row.type==='SwapDrivers' && row.otherId===id));
                const receiving = highlighted?.includes(id);
                const aim = aims.find(shot=>shot.actorId === id);
                const state = order ? queuedOrderLabel(s,id,order)+(aim ? '→'+aim.label : '') : hp <= 0 ? '倒地' : paralyzed;
                const selected = id === actorId && ready;
                return {
                    name: (receiving ? '→ ' : selected ? '▸ ' : '　') + name, selected: !!receiving || selected,
                    hp, maxHp: person.actor!.maxHp, sp: vehicle && (this.playback.partySp[id] ?? vehicle.sp),
                    maxSp: vehicle?.maxSp, ammo, empty: !!vehicle?.mainGun && !rounds,
                    detail: [state.trim(),personStatus.trim(),tankStatus.trim(),settled && growth[index]?.promotions].filter(Boolean).join(' '),
                };
            });
            this.status.string = roster.map(row => [row.name,'HP '+row.hp,
                row.sp === undefined ? '徒步' : 'SP '+row.sp,row.ammo,row.detail].filter(Boolean).join(' ')).join('\n');
            this.showCrew(reviewOpen ? undefined : roster);
        } else {
            this.showCrew();
            const paralyzed = !busy && hero.battleUnit?.paralysisTurns ? ' 麻痹' : '';
            const position = driving && tank ? `${vehicleName(tank)} SP ${this.playback.sp}/${tank.maxSp}${hullAcid}${hullFire}` : hullFire ? '徒步中　停放车着火' : '徒步中';
            const capacity = tank && specialShellCapacity(tank);
            const ammo = tank && driving ? [
                tank.mainGun ? `主炮 ${this.playback.partyAmmo[actorId]?.main ?? tank.ammo}/${vehicleAmmoCapacity(tank)}发` : '',
                tank.special ? `S-E ${this.playback.partyAmmo[actorId]?.special ?? tank.specialAmmo ?? 0}/${vehicleSpecialAmmoCapacity(tank)}发` : '',
                capacity ? `特种弹 ${this.playback.partyAmmo[actorId]?.shells ?? 0}/${capacity}发` : '',
            ].filter(Boolean).join('　') : '';
            this.status.string = [`${s.heroName ?? '主角'} HP ${this.playback.hp}/${hero.actor!.maxHp}${acid}${paralyzed}${support(hero.battleUnit)}　${position}`,ammo].filter(Boolean).join('\n');
        }
        this.status.node.active = !reviewOpen;
        this.placeReadout(reviewOpen ? 0 : this.status.string.split('\n').length);
        if (settled && !this.caption.string) {
            if (reviewOpen) this.caption.string = count <= 1 ? 'X 回到结算'
                : (member ? '← → 切换队员' : '← → 翻看战报')+'　X 回到结算';
            else if (award) this.caption.string = (southernContract(battle.sourceObjectId)?.collection ?? '回锈河公会领赏')+'　Z 返回地图';
            else if (promoted) this.caption.string = '升级了！　M 查看成长　Z 返回地图';
            else if (battle.outcome === 'victory') this.caption.string = this.resultHeld
                ? '已停留　Z 返回地图' : '即将返回地图　X 停留查看';
        }
        // A choice preview owns the space below the roster. The previous turn stays in
        // the message buffer so returning to commands restores the complete report.
        const reviewText = member ? member.rows.map(row=>row.values.filter(Boolean).join('　')).join('\n') : pages[this.reviewPage];
        const message = settled && battle.rewardSummary ? battle.rewardSummary : this.messages.visible;
        const log = this.error || (reviewOpen ? reviewText : ready && context ? '' : message);
        this.updateReadout(context, log, battle.phase === 'result', reviewOpen);
        this.showGrowth(this.error ? undefined : member);
        if (ready && this.menu.page === 'commands' && !this.presentationOptions && !this.caption.string && !this.denied) {
            const hint = selected?.hint;
            const paging = !this.logScrollRange ? '' : !hint ? '翻看战报　PgUp / PgDn　或 L1 / R1'
                : this.layout.portrait ? '滑动战报' : '战报 PgUp/PgDn 或 L1/R1';
            this.caption.string = [hint,paging].filter(Boolean).join('　');
        }
        if (context || log) this.box({
            x:info.x, y:Math.round(this.readout.position.y+this.readoutHeight/2+3),
            width:this.readoutWidth, height:1,
        }, '#42464e');
    }
    private clearView(): void {
        this.scenery = [];
        this.victoryClip = undefined;
        this.encounterEnded = false;
        this.confirmHold=undefined;
        this.pressed = undefined;
        this.off?.(); this.off = null; this.frame = undefined; this.audio?.stop();
        this.automaticFire?.stop();
        if (this.automaticFire) this.automaticFire.clip = null;
        this.stopGuidance();
        if (this.guidance) this.guidance.clip = null;
        this.syncMusic();
        if (this.root?.isValid) { this.root.active = false; this.root.destroy(); }
        this.frames.forEach(f => f.destroy()); this.frames.clear(); this.sprites = []; this.texts = []; this.targets = []; this.controls = []; this.actionRows = []; this.entries = [];
        const reducedMotion = this.playback.reducedMotion;
        this.playback = new BattlePlayback();
        this.playback.reducedMotion = reducedMotion;
        this.playback.sound = this.soundPreference;
        this.playback.encounterMusic = this.encounterMusicPreference;
        this.playback.setAnimations(this.animations);
        this.messages = new BattleLogPacing();
        this.messages.setSpeed(this.messageSpeed);
        this.showingEncounter = false; this.returningBattle = false; this.target = ''; this.error = '';
        this.report = this.lastReport = undefined;
        this.reviewing = this.resultHeld = false;
        this.menu = new BattleMenu(true); this.denied = ''; this.menuCursor = this.loadoutPage = this.itemsPage = 0; this.loadoutNotice = '';
        this.intel=undefined;
        this.pageFocus.clear(); this.menuCells = []; this.presentationOptions = false; this.tactics=undefined;
        this.stopAutomatic();
        this.viewport = undefined; this.readoutScroll = null; this.readoutPage = '';
    }
    onDestroy(): void {
        if (this.music) this.node.off(AudioSource.EventType.ENDED, this.musicEnded, this);
        this.titleMusic = undefined;
        this.clearView();
    }
}
