import { BlockInputEvents, Color, EditBox, Graphics, Label, Layers, Node, Rect, resources, screen, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import type { EventMouse, EventTouch } from 'cc';
import { EntryGrid } from '../shared/EntryGrid';
import type { EntryKind } from '../shared/EntryGrid';
import type { MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { Components, InteractionLine, InteractionPresentation, Snapshot } from '../../simulation/contracts/Contracts';
import type { FittedWeapons } from '../../simulation/ChapterServices';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { fieldMapTitle, residentSpeakerTexture } from '../shared/FieldGuide';
import { battleVehicleLayers, monsterPose } from '../shared/BattleScene';
import type { BountyPoster, MonsterRecord, FieldMarker, FieldMemberStatus, FieldPartyRow } from '../shared/FieldGuide';
import type { MapView } from '../../content/definitions/V1Content';
import { mapCamera } from '../shared/MapMovement';
import { FC_MAP_CELL_PIXELS, MAP_TILE_SIZE, mapPixelZoom } from '../shared/MapScale';
import type { trailSummary } from '../shared/RegionSurvey';
import { buildRegionSurvey, hasRegionalSurvey, paintRegionSurvey, routeFrame, surveyRoute, surveyCursor, surveyHeading, surveyPageSize, surveyReading, surveyScale, surveyWindow, surveyZoomLevels, zoomSurveyWindow } from '../shared/RegionSurvey';
import { commandColors, fieldAtlasRect, isChestTile, supplyChestGid, OPEN_CHEST_GID, fieldInk, fieldText, paintFieldFrame, worldFieldTheme } from '../shared/FieldArt';
import type { FieldTheme } from '../shared/FieldArtTypes';
import type { CreatorViewport } from './CreatorViewport';
import type { FrameRect, V1Resources } from '../../infrastructure/cocos/V1Resources';
import { vehicleMapPose, vehiclePaint } from '../shared/TankMapPose';
import type { MapVehicleLayer } from '../shared/TankMapPose';

export type PanelSound = 'cursor' | 'confirm' | 'cancel' | 'deny' | 'text';
export interface FieldOption {
    fittedWeapons?: FittedWeapons;
    counterBody?: string;
    label: string; detail?: string; preview?: string; enabled?: boolean; poster?: BountyPoster; monster?: MonsterRecord;
    /** The action itself plays its success or failure cue. */
    actionSound?: boolean;
    select(): void;
}
interface FieldCommandParty {
    assets:V1Resources; rows:FieldPartyRow[]; trail?:ReturnType<typeof trailSummary>;
    player:Point & {mapId:string}; focus?:Point;
}
export interface FieldMenuSelection { page: number; focus: number; }
type Greeting = Extract<InteractionLine, {kind:'speech'}>;
interface CommandSheet { width: number; height: number; body: number; step: number; footer: number; slots?: number }
export interface ConversationAnchor {
    above: boolean;
    party?: Pick<FieldCommandParty,'assets'|'player'> & {tiles: Point[]};
    room?: {view: MapView; player: Point; resident: Point; headerHidden: boolean};
}
interface FieldNavigation { back?: () => void; sheet?: boolean | 'title'; probeSide?: 'left' | 'right'; sheetRows?: number; columns?: 1 | 2; counter?: boolean; board?: V1Resources; animateMonster?: boolean; anchor?: ConversationAnchor; compactStatus?: boolean; selection?: FieldMenuSelection;
    fitting?: {assets:V1Resources; templateId:string};
    initialIndex?: number; pages?: string[]; epilogue?: boolean; quantity?: string; trade?: boolean; receiptTitle?: string;
    greeting?: ReadonlyData<Greeting>; onHorizontal?: (by: number) => boolean | void; readings?: {previous: string; next: string}; }
const ink = (hex: string) => new Color().fromHEX(hex);
const PAGE_SIZE = 5;
// Even dimensions keep the 2 px cursor steps and double keylines on the same pixel grid.
const FIELD_COMMANDS = { width: 360, height: 224 };
const COMMAND_INK = '#06070a', COMMAND_WHITE = '#fafbf8', COMMAND_GOLD = '#fff0b6';

/** Top-left coordinates in menu units. Prefer the usual corners, then separate the directions
 * from the grid before moving a control. No window moves while the cursor is in the grid. */
function commandPlacement(w:number,h:number,wide:boolean,crewWidth:number,crewHeight:number,
    noteHeight:number,gap:number,protect:Point[],radius:number) {
    const grid=FIELD_COMMANDS, stack=grid.height+(noteHeight ? gap+noteHeight : 0);
    const bottom=h-crewHeight;
    let best={left:0,top:0,note:grid.height+gap,right:w-crewWidth,crew:wide ? 0 : bottom};
    let least=Infinity;
    for (const swap of [false,true]) {
        const left=swap ? w-grid.width : 0, right=swap ? 0 : w-crewWidth;
        for (const top of [0,h-stack]) {
            const notes=noteHeight && !top ? [grid.height+gap,h-noteHeight] : [top+grid.height+gap];
            for (const note of notes) {
                const edge=noteHeight ? note+noteHeight : top+grid.height;
                const sides=wide ? [0,bottom] : [bottom,0,edge+gap,top-gap-crewHeight];
                for (const crew of sides) {
                    if (crew<0 || crew>bottom || (!wide && crew<edge+gap && crew+crewHeight>top-gap)) continue;
                    const covered=(p:Point,x:number,y:number,width:number,height:number)=>
                        p.x+radius>x && p.x-radius<x+width && p.y+radius>y && p.y-radius<y+height;
                    const cost=protect.reduce((sum,p,i)=>sum+(
                        covered(p,left,top,grid.width,grid.height) || (noteHeight>0 && covered(p,left,note,grid.width,noteHeight))
                        || covered(p,right,crew,crewWidth,crewHeight) ? (i===0 ? 2 : 1) : 0),0);
                    if (cost<least) { best={left,top,note,right,crew}; least=cost; }
                    if (!cost) return best;
                }
            }
        }
    }
    return best;
}

// Creator's system font can round the 20px dialogue up by a pixel after scaling.
const DIALOGUE_CELL = 21;

/** Keep a short Chinese reply from wrapping just its last word. Measure the
 * complete page once so the line break stays put as the letters appear. */
function dialogueBodyWidth(text:string, available:number): number {
    const columns=Math.floor(available/DIALOGUE_CELL);
    if (columns<14 || !/^[\u3400-\u9fff，。！？：；、\n]+$/.test(text)) return available;
    const paragraphs=text.split('\n');
    const longest=paragraphs.reduce((a,b)=>a.length>=b.length ? a : b);
    const tail=longest.length-columns;
    if (tail<=0 || tail>columns/3) return available;
    // Keep every existing one-line paragraph intact, including a sign's radio link.
    const minimum=Math.max(Math.ceil(longest.length/2),...paragraphs.map(p=>p.length<=columns ? p.length : 0));
    for (const stop of [/[。！？]/,/[，；]/]) {
        for (let n=minimum;n<=longest.length-6 && n<columns;n++) {
            if (stop.test(longest[n-1])) return Math.ceil(DIALOGUE_CELL*(n+.4));
        }
    }
    return available;
}

interface ReportMap {
    label: string;
    open: (resume: () => void) => void;
}
interface InteractionView {
    frame: Graphics;
    portrait: Sprite;
    title: Label;
    body: Label;
    next: Label;
    back: Label;
    route: Label;
    report?: ReportMap;
    line?: ReadonlyData<InteractionLine>;
    frameTheme?: FieldTheme;
}
export class FieldPanel {
    private root: Node | null = null;
    private options: FieldOption[] = [];
    private onHorizontal?: (by: number) => boolean | void;
    private page = 0;
    private pageCount = 1;
    private preferredSlot?: number;
    private redraw: (() => void) | null = null;
    private returnToMenu: (() => void) | null = null;
    private focus = 0;
    private columns = 1;
    private command?: 'title' | 'field';
    private commandCursor?: Node;
    private cursorInset = 40;
    private counterHeight = 268;
    private sheet?: CommandSheet;
    private cursorTime = 0;
    private lastBlip = 0;
    private rows: Graphics[] = [];
    private counterLabels: Label[] = [];
    private updateMonster?: (dt:number)=>void;
    private paintCounterFocus: ((inspect?:boolean) => void) | null = null;
    private focusChanged: (() => void) | null = null;
    private chart?: {
        fromReport?: boolean;
        scope(): Node | undefined; toggle(): void; shift(dx:number,dy:number,repeat:boolean): void;
        zoom(by:number,cycle?:boolean): void;
    };
    private editing = false;
    private entry?: {
        focused(): boolean; choose(): void; submit(): void; erase(): void;
        move(dx: number, dy: number): void; page(by: number): void; suggest(by: number): void;
    };
    private theme = worldFieldTheme;
    private interaction: { presentation: ReadonlyData<InteractionPresentation>; index: number; modal: boolean; anchor?: ConversationAnchor; inspectIcon?: SpriteFrame;
        done?: () => void; cancel?: () => void } | null = null;
    private interactionNode: Node | null = null;
    private interactionView?: InteractionView;
    private posterFrames = new Map<string,SpriteFrame>();
    private partyIcons = new Map<string, SpriteFrame>();
    private vehicleFrames: SpriteFrame[] = [];
    private interactionFrames = new Map<string, SpriteFrame | null | Promise<SpriteFrame | null>>();
    private disposed = false;
    private viewport?: CreatorViewport;
    private standardRedraw: (() => void) | null = null;
    private customLayout: (() => void) | null = null;
    private mapFrame = false;
    private adaptiveFrame = false;
    private counterFrame = false;
    private compactStatus = false;
    private messageSpeed = 0;
    private messageElapsed = 0;
    private messageGlyphs: string[] = [];
    private ending?: { label: Label; text: string; elapsed: number };
    private get messageBody(): Label | undefined { return this.interactionView?.body; }
    constructor(private parent: Node, private readonly onInteractionChange?: () => void,
        private readonly sound: (cue: PanelSound) => void = () => {},
        private readonly reportMap?: (id:string) => ReportMap | undefined,
        private readonly speakerAssets?: () => V1Resources | null) {}
    setTheme(theme: FieldTheme): void { this.theme = {...theme,...commandColors}; }
    setMessageSpeed(speed: number): void {
        this.messageSpeed = speed;
        if (this.messageBody && !speed) this.messageBody.string = this.messageGlyphs.join('');
    }
    updateMessage(dt: number): void {
        this.updateMonster?.(dt);
        if (this.commandCursor) {
            this.cursorTime = (this.cursorTime + dt) % .6;
            const cell = this.rows[this.focus].node.position;
            this.commandCursor.setPosition(cell.x - this.cursorInset - (this.cursorTime < .3 ? 0 : 4),cell.y);
        }
        if (this.ending) {
            const line = this.ending;
            line.elapsed += dt;
            const length = this.messageSpeed ? Math.floor(line.elapsed*this.messageSpeed) : line.text.length;
            line.label.string = line.text.slice(0,length);
            if (length >= line.text.length) this.ending = undefined;
        }
        const current = this.interaction;
        const view = this.interactionView;
        if (!current || !view || view.line !== current.presentation.lines[current.index] ||
            !this.messageSpeed || view.body.string === view.line.text) return;
        this.messageElapsed += dt;
        const length = Math.floor(this.messageElapsed * this.messageSpeed);
        if (length > this.lastBlip && /[\u4e00-\u9fffA-Za-z0-9]/.test(this.messageGlyphs[length-1] ?? '')) {
            this.sound('text');
            this.lastBlip = length + Math.ceil(this.messageSpeed * .06);
        }
        view.body.string = this.messageGlyphs.slice(0,length).join('');
    }
    private beginMessage(): void {
        const current = this.interaction!;
        this.messageElapsed = 0; this.lastBlip = 0;
        this.messageGlyphs = Array.from(current.presentation.lines[current.index].text);
    }
    setViewport(viewport: CreatorViewport): void {
        if (this.viewport === viewport) return;
        this.viewport = viewport;
        if (this.standardRedraw) {
            const slot = this.preferredSlot;
            this.standardRedraw();
            this.preferredSlot = slot;
        }
        else if (this.root) {
            this.fitFrame(this.root);
            const graphics = this.root.getComponent(Graphics);
            if (graphics) this.paintFrame(graphics);
            this.customLayout?.();
        }
        if (this.interactionView) this.layoutInteraction(this.interactionView);
    }
    get active(): boolean { return !!this.root; }
    /** Rebuilding the panel (including a page turn) ends the current directional hold. */
    get cursorScope(): Node | undefined {
        if (this.entry) return this.entry.focused() ? undefined : this.root ?? undefined;
        if (this.chart) return this.chart.scope() ?? this.root ?? undefined;
        return this.root && !this.dialogueActive && this.options.length ? this.root : undefined;
    }
    get showingTitle(): boolean { return this.command === 'title'; }
    get showingFieldCommands(): boolean { return this.command === 'field'; }
    get titlePanelTop(): number | undefined {
        return this.root && (this.showingTitle || this.sheet) ? this.root.position.y + this.card().height*this.root.scale.y/2 : undefined;
    }
    get showingStatus(): boolean { return !!this.root && this.compactStatus; }
    get enteringName(): boolean { return this.editing; }
    get typing(): boolean { return !!this.entry?.focused(); }
    get surveying(): boolean { return !!this.chart; }
    get surveyingReport(): boolean { return !!this.chart?.fromReport; }
    get readingMap(): boolean { return !!this.chart?.scope(); }
    toggleMapCursor(): void {
        if (!this.chart) return;
        this.sound(this.readingMap ? 'cancel' : 'confirm');
        this.chart.toggle();
    }
    moveMapCursor(dx:number,dy:number,repeat:boolean): void { this.chart?.shift(dx,dy,repeat); }
    get numberedSlots(): number { return this.sheet?.slots ?? (this.columns > 1 ? 9 : PAGE_SIZE); }
    get atCounter(): boolean { return this.active && this.counterFrame; }
    get menuSelection(): FieldMenuSelection { return {page:this.page,focus:this.focus}; }
    get interactionActive(): boolean { return !!this.interaction; }
    get dialogueActive(): boolean { return !!this.interaction?.modal; }
    get interactionMap(): string | undefined { return this.interaction?.presentation.mapId; }
    chestIcon(assets: V1Resources, snapshot: ReadonlyData<Snapshot>, chest: Point & Pick<MapObject,'id' | 'flag' | 'fieldAction' | 'buried'>): SpriteFrame | undefined {
        const view = assets.content.views[snapshot.map.mapId], texture = assets.textures?.['town-atlas'];
        if (!texture) return undefined;
        const supply = supplyChestGid(chest,snapshot.flags);
        if (supply) return this.iconFrame('town-atlas',texture,fieldAtlasRect(supply - 1));
        if (view?.atlas !== 'town') return undefined;
        const tile = (chest.y - view.originY) * view.width + chest.x - view.originX;
        const layer = view.layers.find(row => isChestTile(row.name, row.data[tile]));
        if (!layer) return undefined;
        const gid = snapshot.flags[chest.id] ? OPEN_CHEST_GID : layer.data[tile];
        return this.iconFrame('town-atlas', texture, fieldAtlasRect(gid - view.firstGid));
    }
    showInteraction(presentation: ReadonlyData<InteractionPresentation>, done?: () => void, anchor?: ConversationAnchor,
        inspectIcon?: SpriteFrame): void {
        if (!presentation.lines.length) return;
        this.close();
        this.interaction = { presentation, anchor, inspectIcon, index: 0, modal: presentation.lines.some(line => line.kind === 'speech'), done, cancel: done };
        this.renderInteraction();
        this.onInteractionChange?.();
    }
    afterInteraction(done: () => void, cancel?: () => void): void {
        if (this.interaction) Object.assign(this.interaction,{done,cancel});
    }
    /** The player is still talking to this NPC after making room for an item. */
    skipRepeatedGreeting(objectId: string): void {
        const current=this.interaction;
        if (!current || current.index!==0 || current.presentation.objectId!==objectId) return;
        const [greeting,receipt]=current.presentation.lines;
        if (greeting.kind!=='speech' || receipt?.kind!=='narration') return;
        current.index=1;
        this.renderInteraction();
    }
    /** Suspend this exact reply, including the return path to its counter or bulletin. */
    openReportMap(): boolean {
        const current=this.interaction, view=this.interactionView;
        if (!current || !view?.report || view.line!==current.presentation.lines[current.index]) return false;
        this.sound('confirm');
        this.dismissInteraction(false);
        view.report.open(()=>{
            this.close();
            this.interaction=current;
            this.renderInteraction(true);
            this.onInteractionChange?.();
        });
        if (this.chart) this.chart.fromReport=true;
        return true;
    }
    cancelInteraction(): void {
        if (this.interaction) this.sound('cancel');
        const cancel = this.interaction?.cancel;
        this.dismissInteraction(false);
        cancel?.();
    }
    advanceInteraction(): void {
        const current = this.interaction;
        if (!current) return;
        const line = current.presentation.lines[current.index];
        if (this.interactionView?.line !== line) return;
        this.sound('confirm');
        const complete = line.text;
        if (this.messageBody && this.messageBody.string !== complete) {
            this.messageBody.string = complete;
            this.messageElapsed = this.messageGlyphs.length / Math.max(1, this.messageSpeed);
            return;
        }
        if (current.index + 1 === current.presentation.lines.length) { this.dismissInteraction(); return; }
        current.index++; this.renderInteraction();
    }
    dismissInteraction(restore = true): void {
        const current = this.interaction;
        if (this.interactionNode?.isValid) { this.interactionNode.active = false; this.interactionNode.destroy(); }
        this.interactionNode = null;
        this.interaction = null;
        this.interactionView = undefined;
        if (restore) current?.done?.();
        if (current) this.onInteractionChange?.();
    }
    dispose(): void {
        this.close(); this.dismissInteraction(false); this.disposed = true;
        for (const frame of this.interactionFrames.values()) {
            if (frame instanceof SpriteFrame) { frame.texture.decRef(); frame.destroy(); }
        }
        this.interactionFrames.clear();
        for (const frame of this.partyIcons.values()) frame.destroy();
        this.partyIcons.clear();
        for (const frame of this.posterFrames.values()) frame.destroy();
        this.posterFrames.clear();
    }
    private interactionFrame(key: string): SpriteFrame | null | Promise<SpriteFrame | null> {
        if (!resources) return null;
        const cached = this.interactionFrames.get(key);
        if (cached !== undefined) return cached;
        const loading = new Promise<SpriteFrame | null>(resolve => {
            resources.load(`gameplay/interaction/${key}/texture`, Texture2D, (error, texture) => {
                if (this.disposed) { resolve(null); return; }
                if (error) { this.interactionFrames.set(key,null); resolve(null); return; }
                texture.addRef();
                const frame = new SpriteFrame();
                frame.texture = texture; frame.packable = false;
                texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
                this.interactionFrames.set(key,frame);
                resolve(frame);
            });
        });
        // Creator can resolve a cached texture during the load call.
        if (!this.interactionFrames.has(key)) this.interactionFrames.set(key,loading);
        return this.interactionFrames.get(key)!;
    }
    private speechFrame(line: Greeting): SpriteFrame | null | Promise<SpriteFrame | null> {
        if (line.portraitKey === 'speaker-npc' && line.speakerId) {
            const assets = this.speakerAssets?.();
            const key = assets && residentSpeakerTexture(assets.content.maps,line.speakerId);
            const texture = key && assets?.textures?.[key];
            if (texture && key) {
                const cached = this.interactionFrames.get(key);
                if (cached) return cached;
                texture.addRef();
                const frame = new SpriteFrame();
                frame.texture = texture; frame.packable = false;
                this.interactionFrames.set(key,frame);
                return frame;
            }
        }
        return this.interactionFrame(line.portraitKey);
    }
    private renderInteraction(resumed=false): void {
        const current = this.interaction!;
        const { lines } = current.presentation, line = lines[current.index];
        const title = line.kind === 'speech' ? line.speakerName : line.kind === 'inspect' ? line.objectName : '';
        const index = current.index;
        const view = this.interactionView ?? this.createInteractionView();
        // Keep the current page visible until the next page's artwork is ready.
        const show = (frame: SpriteFrame | null): void => {
            if (this.interaction !== current || current.index !== index) return;
            view.line = line;
            view.portrait.spriteFrame = frame;
            view.portrait.node.active = !!frame;
            view.title.string = title;
            this.beginMessage();
            view.body.string = this.messageSpeed && !resumed ? '' : line.text;
            view.report=line.kind==='speech' && line.bountyId ? this.reportMap?.(line.bountyId) : undefined;
            view.route.node.active=!!view.report;
            view.route.string=view.report ? view.report.label+'  M' : '';
            view.next.string = index + 1 < lines.length ? `▼ 继续  ${index+1}/${lines.length}` : '▼ 确定  Z';
            this.layoutInteraction(view);
            view.frame.node.active = true;
        };
        const frame = line.kind === 'speech' && line.portraitKey ? this.speechFrame(line)
            : line.kind === 'inspect' ? current.inspectIcon ?? this.interactionFrame(line.imageKey) : null;
        if (frame instanceof Promise) void frame.then(show);
        else show(frame);
    }
    private createInteractionView(): InteractionView {
        const root = this.interactionNode = this.node(this.parent,'InteractionPanel',0,0,0,0);
        root.active = false;
        root.addComponent(BlockInputEvents);
        const frame = root.addComponent(Graphics);
        const portrait = this.node(root,'InteractionVisual',0,0,0,0).addComponent(Sprite);
        portrait.sizeMode = Sprite.SizeMode.CUSTOM;
        const title = this.label(root,'InteractionTitle','',0,0,0,42,21,this.theme.accent);
        title.overflow = Label.Overflow.SHRINK;
        const body = this.label(root,'InteractionBody','',0,0,0,0,20);
        body.enableWrapText = true; body.overflow = Label.Overflow.SHRINK; body.verticalAlign = 0;
        const control = (name: string, content: string, action: () => void): Label => {
            const button = this.label(root,name,content,0,0,0,38,17,this.theme.accent);
            button.horizontalAlign = 1; button.overflow = Label.Overflow.SHRINK;
            button.node.on(Node.EventType.TOUCH_END, () => { if (this.interactionNode === root) action(); });
            return button;
        };
        const next = control('InteractionNext','',() => this.advanceInteraction());
        const back = control('InteractionClose','返回  X',() => this.cancelInteraction());
        const route = control('InteractionRoute','',() => this.openReportMap());
        return this.interactionView = {frame,portrait,title,body,next,back,route};
    }
    /** Align to the same pixel grid as V1MapPresenter, including after a resize.
     * Use the hidden header before reducing the text and touch targets. */
    private placeConversation(node: Node, width: number, height: number, anchor?: ConversationAnchor): void {
        const viewport = this.viewport;
        if (!viewport) return;
        const area = viewport.map;
        let top = area.y + area.height/2;
        const bottom = area.y - area.height/2;
        let scale = Math.min(1,area.width/width,area.height/height);
        let above = !!anchor?.above;
        if (anchor?.party) {
            const {assets,player,tiles}=anchor.party;
            const projection=this.partyProjection(assets,player);
            if (projection) {
                const {cell,camera}=projection;
                const ys=tiles.map(p=>(p.y+.5-camera.y)*cell);
                const head=Math.min(...ys)-cell*.65, feet=area.height-Math.max(...ys)-cell*.65;
                above=head>feet;
                // Keep a readable minimum on short screens with a long line of vehicles.
                scale=Math.min(scale,Math.max(scale*.85,Math.max(head,feet)/height));
            }
        }
        const room = anchor?.room;
        if (room) {
            const {view,player,resident} = room;
            const cell = MAP_TILE_SIZE * mapPixelZoom(area.width,area.height,viewport.scale,
                screen.devicePixelRatio || 1,false,true,view);
            const camera = mapCamera(player,view,area.width/cell,area.height/cell,FC_MAP_CELL_PIXELS);
            const head = top - (Math.min(player.y,resident.y)-camera.y)*cell + 6;
            const feet = top - (Math.max(player.y,resident.y)+1-camera.y)*cell - 6;
            const ceiling = room.headerHidden ? viewport.height/2-viewport.margin : top;
            const preferredSpace = above ? ceiling-head : feet-bottom;
            if (preferredSpace < height*scale) above = ceiling-head > feet-bottom;
            if (above) top = Math.min(ceiling,Math.max(top,head+height*scale));
            const space = above ? top-head : feet-bottom;
            if (space > 0) scale = Math.min(scale,space/height);
        }
        node.setScale(scale,scale,1);
        node.setPosition(area.x,above ? top-height*scale/2 : bottom+height*scale/2);
    }
    private layoutInteraction(view: InteractionView): void {
        const {x,y,width,height:railHeight} = this.dialogueRail();
        // Size for the whole exchange, so the frame stays put when the speaker changes.
        const columns = Math.max(1, Math.floor((width - 166) / DIALOGUE_CELL));
        const short = this.interaction?.presentation.lines.every(line =>
            line.text.split('\n').reduce((rows,text)=>rows+Math.max(1,Math.ceil(Array.from(text).length/columns)),0) <= 2);
        const height = Math.min(railHeight, width < 600 ? 278 : short ? 184 : 228);
        const g = view.frame;
        const place = (node: Node, px: number, py: number, w: number, h: number): void => {
            node.setPosition(px,py);
            node.getComponent(UITransform)!.setContentSize(w,h);
        };
        if (this.viewport) this.placeConversation(g.node,width,height,this.interaction?.anchor);
        else g.node.setPosition(x,y-(railHeight-height)/2);
        const area = g.node.getComponent(UITransform)!;
        if (area.width !== width || area.height !== height || view.frameTheme !== this.theme) {
            area.setContentSize(width,height);
            view.frameTheme = this.theme;
            g.clear();
            paintFieldFrame(this.theme,{x:-width/2,y:-height/2,width,height},(color,x,y,w,h) => {
                g.fillColor = ink(color); g.rect(x,-y-h,w,h); g.fill();
            });
        }
        const imageSize = Math.min(92,Math.round(width * .15)), image = view.portrait.spriteFrame;
        if (image) {
            const ratio = imageSize / Math.max(image.rect.width,image.rect.height);
            place(view.portrait.node,-width/2+imageSize/2+22,height/2-imageSize/2-27,image.rect.width*ratio,image.rect.height*ratio);
        }
        const left = -width/2+(image ? imageSize+43 : 25), right = width/2-23;
        const bodyTop = height/2-(view.title.string ? 61 : 23), bodyBottom = -height/2+48;
        place(view.title.node,(left+right)/2,height/2-34,right-left,38);
        const bodyWidth = dialogueBodyWidth(view.line?.text ?? '',right-left);
        place(view.body.node,left+bodyWidth/2,(bodyTop+bodyBottom)/2,bodyWidth,bodyTop-bodyBottom);
        const rowY=-height/2+29;
        if (view.report) {
            const slot=(width-24)/3;
            place(view.back.node,-slot,rowY,slot,38);
            place(view.route.node,0,rowY,slot,38);
            place(view.next.node,slot,rowY,slot,38);
        } else {
            place(view.next.node,width/2-115,rowY,180,38);
            place(view.back.node,-width/2+83,rowY,126,38);
        }
    }
    close(): void {
        this.preferredSlot = undefined;
        this.ending = undefined; this.command = undefined; this.commandCursor = undefined; this.sheet = undefined;
        // During a scene reload the Canvas may already have released its children.
        if (this.root?.isValid) { this.root.active = false; this.root.destroy(); }
        for (const frame of this.vehicleFrames) frame.destroy();
        this.vehicleFrames = [];
        this.root = null;
        this.options = []; this.rows = []; this.counterLabels = []; this.paintCounterFocus = null; this.updateMonster=undefined;
        this.redraw = null; this.standardRedraw = null; this.customLayout = null; this.mapFrame = false;
        this.returnToMenu = null; this.focusChanged = null; this.editing = false; this.columns = 1; this.onHorizontal = undefined;
        this.entry = undefined; this.chart = undefined;
    }
    private node(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
        const n = new Node(name); n.layer = Layers.Enum.UI_2D; parent.addChild(n); n.setPosition(x,y);
        n.addComponent(UITransform).setContentSize(w,h); return n;
    }
    private label(parent: Node, name: string, value: string, x: number, y: number, w: number, h: number, size: number, color = fieldText): Label {
        const n = this.node(parent,name,x,y,w,h), l = n.addComponent(Label);
        l.string = value; l.fontSize = size; l.lineHeight = size+7; l.horizontalAlign = 0; l.verticalAlign = 1;
        l.overflow = Label.Overflow.CLAMP; l.color = ink(color); return l;
    }
    private button(name: string, value: string, x: number, y: number, w: number, enabled: boolean, click: () => void): Label {
        const owner = this.root!;
        const l = this.label(owner,name,value,x,y,w,40,18,enabled ? this.theme.accent : '#99a397');
        l.node.on(Node.EventType.TOUCH_END, () => { if (enabled && this.root === owner) click(); });
        return l;
    }
    private card(): { width: number; height: number } {
        const viewport = this.viewport;
        if (this.command === 'title') return {width:428,height:246+Math.max(0,this.options.length-4)*41};
        if (this.command === 'field') return FIELD_COMMANDS;
        if (this.sheet) return this.sheet;
        if (this.editing) return {width:560,height:424};
        if (this.mapFrame) {
            if (!viewport) return {width:1120,height:630};
            const {width,height} = viewport.map;
            return {width,height:width<780 ? Math.min(height,width+340) : height};
        }
        if (this.counterFrame) return {width:Math.max(560,Math.floor(this.dialogueRail().width/2)*2),height:this.counterHeight};
        if (this.compactStatus) return { width: this.dialogueRail().width, height: 324 };
        return this.adaptiveFrame && viewport && this.reflowing ? {
            width: Math.min(972,viewport.width-viewport.margin*2), height: Math.min(608,viewport.map.height),
        } : { width:972, height:528 };
    }
    private dialogueRail(): {x:number;y:number;width:number;height:number} {
        return this.viewport?.rail ?? {x:0,y:-124,width:840,height:440};
    }
    private get reflowing(): boolean {
        return !!this.viewport && (this.viewport.compact || this.viewport.width-this.viewport.margin*2 < 900);
    }
    private frame(title: string, back?: () => void, adaptive = false, counter = false, compactStatus = false, kind?: 'map' | 'entry', sheet?: CommandSheet): Node {
        this.close();
        this.sheet = sheet;
        this.returnToMenu = back || null;
        this.adaptiveFrame = adaptive;
        this.counterFrame = counter;
        this.compactStatus = compactStatus;
        const map = this.mapFrame = kind === 'map';
        this.editing = kind === 'entry';
        const n = this.root = this.node(this.parent,'FieldPanel',0,0,1280,720);
        n.addComponent(BlockInputEvents);
        this.fitFrame(n);
        if (counter) return n;
        this.paintFrame(n.addComponent(Graphics));
        const { width,height } = this.card();
        const titleY = height/2-(map ? 25 : sheet || this.editing ? 31 : 38);
        const tallRows=sheet && sheet.step>=64;
        this.label(n,'PanelTitle',title,-55,titleY,width-156,40,tallRows ? 27 : 23).overflow = Label.Overflow.SHRINK;
        const close=this.button('FieldClose',this.editing || back || map ? '返回  X' : '关闭  X',width/2-57,titleY,91,true,() => this.back());
        if (tallRows) { close.fontSize=22; close.lineHeight=29; }
        return n;
    }
    private fitFrame(node: Node): void {
        const card = this.card();
        const viewport = this.viewport;
        const scale = viewport ? Math.min(1,viewport.map.width/card.width,viewport.map.height/card.height) : 1;
        node.setScale?.(scale,scale,1);
        if (viewport) node.setPosition(0,this.mapFrame || this.editing ? viewport.map.y : viewport.map.y-viewport.map.height/2+card.height*scale/2);
        node.getComponent(UITransform)!.setContentSize(card.width,card.height);
    }
    private paintFrame(g: Graphics): void {
        g.clear();
        const card = this.card();
        if (this.sheet || this.editing) {
            this.commandFrame(g,card.width,card.height);
            g.fillColor = ink('#9099ac'); g.rect(-card.width/2+20,card.height/2-55,card.width-40,1); g.fill();
            return;
        }
        paintFieldFrame(this.theme,{x:-card.width/2,y:-card.height/2,width:card.width,height:card.height},(color,x,y,w,h) => {
            g.fillColor = ink(color); g.rect(x,-y-h,w,h); g.fill();
        });
        if (this.command) return;
        g.fillColor = ink(this.theme.line); g.rect(-card.width/2+7,card.height/2-(this.mapFrame ? 52 : 73),card.width-14,1); g.fill();
    }
    private iconFrame(atlas: string, texture: Texture2D, rect: FrameRect): SpriteFrame {
        const cacheKey = `${atlas}:${rect.x}:${rect.y}:${rect.w}:${rect.h}`;
        const cached = this.partyIcons.get(cacheKey);
        if (cached?.texture===texture) return cached;
        cached?.destroy();
        const frame = new SpriteFrame();
        frame.texture = texture;
        frame.packable = false;
        frame.rect = new Rect(rect.x,rect.y,rect.w,rect.h);
        this.partyIcons.set(cacheKey,frame);
        return frame;
    }
    private partyIcon(assets: V1Resources, key: FieldPartyRow['icon'], templateId?: string,
        loadout?: FieldPartyRow['loadout']): {frame: SpriteFrame; paint?: string; layers?: readonly MapVehicleLayer<Texture2D>[]} | undefined {
        const model = key==='vehicle' && assets.textures
            ? vehicleMapPose(assets.textures,templateId,loadout,'left',0,false) : undefined;
        if (model) return {frame:this.iconFrame(model.key,model.texture,model.frame),paint:model.paint,layers:model.layers};
        const atlas = key === 'vehicle' ? 'tank-map-atlas' : key === 'hero' ? 'hero-atlas' : 'companions';
        const texture = assets.textures?.[atlas];
        const rect = key === 'vehicle' ? assets.tank?.frames['down.drive.0']?.frame
            : key === 'hero' ? assets.hero?.frames['escape.down.idle.0']?.frame
            : {x:0,y:key==='mechanic' ? 0 : 32,w:32,h:32};
        if (texture && rect) return {frame:this.iconFrame(atlas,texture,rect),paint:key==='vehicle' ? vehiclePaint(templateId) : undefined};
    }
    private paintNewPart(sprite: Sprite, paint?: string): void {
        if (!paint) return;
        sprite.grayscale = true;
        sprite.color = ink(paint);
    }
    private commandFrame(g: Graphics, width: number, height: number, y = 0): void {
        const rect = (inset: number, color: string, trim: number) => {
            const x = -width/2+inset, bottom = y-height/2+inset, w = width-inset*2, h = height-inset*2;
            g.fillColor = ink(color);
            g.rect(x+trim,bottom,w-trim*2,h);
            if (trim) g.rect(x,bottom+trim,w,h-trim*2);
            g.fill();
        };
        rect(0,COMMAND_INK,4); rect(2,COMMAND_WHITE,4); rect(4,COMMAND_INK,4);
        rect(6,'#d3daea',2); rect(7,COMMAND_INK,2);
    }
    private partyProjection(assets:V1Resources,player:FieldCommandParty['player']) {
        const map=this.viewport?.map,view=assets.content.views[player.mapId],area=assets.content.maps[player.mapId];
        if (!map || !view || !area) return;
        const interior=view.atlas==='interior';
        const cell=MAP_TILE_SIZE*mapPixelZoom(map.width,map.height,this.viewport!.scale,
            screen.devicePixelRatio || 1,!!area.chunkSize,interior,area.parentTownId ? view : undefined);
        const camera=mapCamera(player,view,map.width/cell,map.height/cell,FC_MAP_CELL_PIXELS,interior && !area.parentTownId);
        return {cell,camera};
    }
    private partyWindow(root: Node, party:FieldCommandParty): void {
        const {assets,rows,player,focus,trail}=party;
        const map = this.viewport?.map;
        if (!map || !rows.length) return;
        const commands = this.card(), width = 324, rowHeight = 62, warningHeight = 24;
        const trailHeight = 100, gap = 8;
        const leftHeight = commands.height + (trail ? trailHeight + gap : 0);
        const height = rows.reduce((total,row)=>total + rowHeight + (row.warning ? warningHeight : 0),24);
        const horizontal = map.width >= commands.width+width+28 || map.width > map.height;
        const scale = Math.min(horizontal ? 1 : 1.2,
            horizontal ? (map.width-24)/(commands.width+width) : (map.width-12)/commands.width,
            (map.height-16)/(horizontal ? Math.max(leftHeight,height) : leftHeight+height+10));
        const x = (map.width-12)/scale, y = (map.height-12)/scale;
        // Near the edges the camera stops following the player. Measure both the player and
        // their interaction target in the same pixel grid used by V1MapPresenter.
        const projection=this.partyProjection(assets,player);
        const protectedTiles:Point[]=[];
        let radius=0;
        if (projection) {
            const {cell,camera}=projection;
            radius=(cell*.72+5)/scale;
            for (const p of focus ? [player,focus] : [player]) protectedTiles.push({
                x:((p.x-camera.x+.5)*cell-6)/scale, y:((p.y-camera.y+.5)*cell-6)/scale,
            });
        }
        const layout=commandPlacement(x,y,horizontal,width,height,trail ? trailHeight : 0,gap,protectedTiles,radius);
        const dx=layout.left+commands.width/2, dy=layout.top+commands.height/2;
        root.setScale(scale,scale,1);
        root.setPosition(map.x+(dx-x/2)*scale,map.y+(y/2-dy)*scale);
        if (trail) {
            const w=commands.width;
            const note=this.node(root,'FieldTrail',0,dy-layout.note-trailHeight/2,w,trailHeight);
            this.commandFrame(note.addComponent(Graphics),w,trailHeight);
            const line=(name:string,value:string,cy:number,color:string,width=w-40)=>{
                const l=this.label(note,name,value,(width-w)/2+20,cy,width,26,19,color);
                l.overflow=Label.Overflow.SHRINK;
                l.enableWrapText=false;
                l.horizontalAlign=0;
            };
            line('TrailTitle',trail.heading,25,COMMAND_GOLD,w-126);
            line('TrailPlace',trail.place,0,COMMAND_WHITE);
            line('TrailStep',trail.direction,-25,COMMAND_WHITE);
            const action=this.label(note,'TrailMap','地图 M',w/2-54,25,76,30,18,'#cbd5e6');
            action.horizontalAlign=1;
            note.on(Node.EventType.TOUCH_END,()=>{ if (this.root===root) this.choose(7); });
        }
        const n = this.node(root,'FieldParty',layout.right+width/2-dx,dy-layout.crew-height/2,width,height);
        const g = n.addComponent(Graphics);
        this.commandFrame(g,width,height);
        const text = (id: string, value: string, x: number, y: number, w: number, size: number, color: string, right = false) => {
            const l = this.label(n,id,value,x,y,w,30,size,color);
            l.enableWrapText=false; l.overflow=Label.Overflow.SHRINK; l.horizontalAlign=right ? 2 : 0;
        };
        let rowTop = height/2 - 12;
        rows.forEach((row,i)=>{
            const cy = rowTop - rowHeight/2;
            rowTop -= rowHeight;
            if (i && row.icon !== 'vehicle') {
                g.fillColor=ink('#929aae'); g.rect(-width/2+16,cy+rowHeight/2,width-32,1); g.fill();
            }
            const icon = this.partyIcon(assets,row.icon,row.templateId,row.loadout);
            if (icon) {
                const size = 48, scale = size/64;
                const iconNode = this.node(n,'PartySprite'+i,-122,cy,size,size);
                const sprite = iconNode.addComponent(Sprite);
                sprite.sizeMode=Sprite.SizeMode.CUSTOM; sprite.spriteFrame=icon.frame;
                this.paintNewPart(sprite,icon.paint);
                icon.layers?.forEach((layer,index) => {
                    const {frame,top} = layer;
                    const child = this.node(iconNode,'Weapon.'+index,0,(32-top-frame.h/2)*scale,
                        frame.w*scale,frame.h*scale).addComponent(Sprite);
                    child.sizeMode=Sprite.SizeMode.CUSTOM;
                    child.spriteFrame=this.iconFrame(layer.key,layer.texture,frame);
                    this.paintNewPart(child,layer.paint);
                });
            }
            const low = row.current*4 <= row.maximum;
            const stat = row.icon==='vehicle' ? 'SP' : 'HP';
            text('PartyName'+i,row.name,-26,cy+13,136,21,COMMAND_WHITE);
            text('PartyState'+i,row.state,96,cy+13,100,18,COMMAND_WHITE,true);
            text('PartyMeter'+i,stat+' '+row.current+'/'+row.maximum,-26,cy-13,136,19,low ? '#ff955d' : COMMAND_WHITE);
            text('PartyExtra'+i,row.extra,90,cy-13,112,18,'#cbd5e6',true);
            if (row.warning) {
                text('PartyWarning'+i,row.warning,0,rowTop-warningHeight/2+2,width-32,17,'#ffac72');
                rowTop -= warningHeight;
            }
        });
    }
    showMemberStatus(assets: V1Resources, members: FieldMemberStatus[], back: () => void, page = 0): void {
        const m = members[page];
        if (!m) { back(); return; }
        const width = 588, height = 508;
        const root = this.frame('人物与装备',back,true,false,false,undefined,{width,height,step:0,body:0,footer:0});
        this.page = page; this.focus = 0; this.pageCount = members.length;
        this.standardRedraw = this.redraw = () => this.showMemberStatus(assets,members,back,this.page);
        const g = root.getComponent(Graphics)!;
        g.fillColor = ink('#9099ac');
        for (const y of [113,45,-167]) g.rect(-274,y,548,1);
        g.rect(-34,-156,1,190); g.fill();
        const text = (key: string, value: string | number, left: number, y: number, w: number,
            color = COMMAND_WHITE, right = false, size = 20) => {
            const label = this.label(root,key,String(value),left+w/2,y,w,30,size,color);
            label.enableWrapText = false; label.overflow = Label.Overflow.SHRINK; label.horizontalAlign = right ? 2 : 0;
        };
        const icon = this.partyIcon(assets,m.role ?? 'hero');
        if (icon) {
            const sprite = this.node(root,'MemberSprite',-241,156,64,64).addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.spriteFrame = icon.frame;
        }
        text('MemberName',m.name,-198,173,136,COMMAND_GOLD,false,22);
        text('MemberRole',m.profession+'　角色 Lv.'+m.level,-58,173,184);
        text('MemberState',m.state,130,173,140,COMMAND_WHITE,true);
        text('MemberHP','HP '+m.hp+'/'+m.maxHp,-198,140,145,m.hp*4<=m.maxHp ? '#ff955d' : COMMAND_WHITE);
        text('MemberExp','经验 '+m.experience,-44,140,128);
        text('MemberNext','升级还需 '+m.next,94,140,176,COMMAND_WHITE,true);
        const muted = '#cbd5e6';
        m.skills.forEach(({name,rank,current,needed,primary},i)=>{
            const x = -270+i*184, color = primary ? COMMAND_GOLD : COMMAND_WHITE;
            text('StatName'+(5+i),name,x,90,104,color);
            text('StatValue'+(5+i),rank,x+106,90,44,color,true);
            text('SkillProgress'+i,needed ? '熟练 '+current+' / '+needed : '已满级',x,62,164,muted,false,17);
        });
        const attributes = [
            ['攻击',m.attack],['防御',m.defense],['力量',m.strength],['体力',m.vitality],
            ['速度',m.speed],['步战行动力',m.onFoot],['驾驶行动力',m.inVehicle],
        ] as const;
        attributes.forEach(([title,value],i)=>{
            const wide = i>=4, x = -270+(!wide && i%2 ? 118 : 0);
            const y = wide ? -46-46*(i-4) : 20-33*Math.floor(i/2);
            const index = i>4 ? i+3 : i;
            text('StatName'+index,title,x,y,wide ? 148 : 75,muted,false,wide?20:18);
            text('StatValue'+index,value,x+(wide ? 166 : 74),y,wide ? 52 : 34,COMMAND_WHITE,true);
        });
        const names = {weapon:'武器',armor:'身体',head:'头部',arms:'手部',legs:'足部',protector:'护具'};
        m.equipment.forEach(({slot,name,detail},i)=>{
            const y = 20-i*33;
            text('Slot'+slot,names[slot],-14,y,50,muted);
            text('Gear'+slot,name,49,y,detail ? 141 : 220,name==='空' ? '#99a397' : COMMAND_WHITE);
            if (detail) text('GearDetail'+slot,detail,192,y,78,slot==='weapon' ? COMMAND_GOLD : '#ffac72',true,18);
        });
        text('MemberSpecialty',m.specialty,-268,m.warning ? -178 : -188,536,COMMAND_GOLD,false,17);
        if (m.warning) text('MemberWarning',m.warning,-268,-199,536,'#ffac72',false,16);
        if (members.length>1) {
            text('Page',(page+1)+' / '+members.length,90,223,66,COMMAND_WHITE,true,18);
            this.button('PrevPage','← 上一人',-198,-222,140,page>0,()=>this.turn(-1));
            this.button('NextPage','下一人 →',198,-222,140,page+1<members.length,()=>this.turn(1)).horizontalAlign = 2;
        }
        this.button('FieldContinue','返回　Z / X',0,-222,148,true,()=>this.back()).horizontalAlign = 1;
    }
    showVehicle(title: string, body: string, templateId: string, car: ReadonlyData<Components['vehicle']>,
        assets: V1Resources, back: () => void): void {
        const texture = assets.textures?.['tank-battle-atlas'];
        const assembly = battleVehicleLayers(assets.tank?.meta,templateId,car);
        if (!texture || !assembly?.hasModel) {
            this.show(title,body,[],false,'',{back,sheet:true});
            return;
        }
        const width = Math.min(780,this.viewport?.map.width ?? 780);
        const stacked = !!this.viewport?.compact || width < 650;
        const contentWidth = width-48, gap = 20;
        const imageWidth = stacked ? contentWidth : Math.min(334,Math.floor(contentWidth*.46));
        const imageHeight = stacked ? Math.min(236,Math.floor(imageWidth*.48)) : 224;
        const textWidth = stacked ? contentWidth : contentWidth-imageWidth-gap;
        const rows = body.split('\n').reduce((count,line)=>{
            const units = Array.from(line).reduce((total,character)=>total+(character.charCodeAt(0)<128 ? 11 : 20),0);
            return count+Math.max(1,Math.ceil(units/(textWidth-8)));
        },0);
        const textHeight = Math.min(390,Math.max(112,rows*27+12));
        const contentHeight = stacked ? imageHeight+gap+textHeight : Math.max(imageHeight,textHeight);
        const height = 134+contentHeight;
        const root = this.frame(title,back,true,false,false,undefined,{width,height,step:0,footer:0,body:textHeight});
        if (this.viewport) root.setPosition(0,this.viewport.map.y);
        this.page = this.focus = 0;
        this.pageCount = 1;
        this.standardRedraw = this.redraw = () => this.showVehicle(title,body,templateId,car,assets,back);
        const top = height/2-74;
        const imageX = stacked ? 0 : -contentWidth/2+imageWidth/2;
        const imageY = top-(stacked ? imageHeight : contentHeight)/2;
        this.vehiclePicture(root,'VehiclePreview',imageX,imageY,imageWidth,imageHeight,texture,assembly.layers);
        const textX = stacked ? 0 : contentWidth/2-textWidth/2;
        const textY = stacked ? top-imageHeight-gap-textHeight/2 : top-contentHeight/2;
        const copy = this.label(root,'PanelBody',body,textX,textY,textWidth,textHeight,20,COMMAND_WHITE);
        copy.enableWrapText = true;
        copy.overflow = Label.Overflow.SHRINK;
        this.button('FieldContinue','返回　Z / X',0,-height/2+28,148,true,()=>this.back()).horizontalAlign = 1;
    }
    private vehiclePicture(root: Node, name: string, imageX: number, imageY: number, imageWidth: number,
        imageHeight: number, texture: Texture2D, layers: NonNullable<ReturnType<typeof battleVehicleLayers>>['layers'],
        envelope = layers): Node {
        const plate = this.node(root,name,imageX,imageY,imageWidth,imageHeight);
        const backdrop = plate.addComponent(Graphics);
        backdrop.fillColor = ink('#172131');
        backdrop.rect(-imageWidth/2,-imageHeight/2,imageWidth,imageHeight);
        backdrop.fill();

        // Work in the same leftward, top-left-origin canvas as the battlefield.
        // Fit the loaded silhouette as a whole so no layer shifts relative to its mount.
        const parts = envelope.map(({part})=>part);
        const left = Math.min(...parts.map(part=>part.x));
        const right = Math.max(...parts.map(part=>part.x+part.w));
        const upper = Math.min(...parts.map(part=>part.y));
        const lower = Math.max(...parts.map(part=>part.y+part.h));
        const scale = Math.min(1.6,(imageWidth-28)/(right-left),(imageHeight-26)/(lower-upper));
        const centerX = (left+right)/2, centerY = (upper+lower)/2;
        layers.forEach(({part:{frame:r,x,y,w,h},paint},i)=>{
            const frame = new SpriteFrame();
            frame.packable = false;
            frame.texture = texture;
            frame.rect = new Rect(r.x,r.y,r.w,r.h);
            this.vehicleFrames.push(frame);
            const part = this.node(plate,'VehiclePreviewPart'+i,(x+w/2-centerX)*scale,(centerY-y-h/2)*scale,w*scale,h*scale).addComponent(Sprite);
            part.sizeMode = Sprite.SizeMode.CUSTOM;
            part.spriteFrame = frame;
            this.paintNewPart(part,paint);
        });

        return plate;
    }
    private fittingPictures(root: Node, x: number, y: number, imageWidth: number, height: number,
        fitting: FieldNavigation['fitting']): ((index: number)=>boolean) | undefined {
        const texture = fitting?.assets.textures?.['tank-battle-atlas'];
        if (!fitting || !texture) return;
        const views = this.options.map(o=>{
            if (!o.fittedWeapons || (o.enabled===false && !o.counterBody)) return;
            const model = battleVehicleLayers(fitting.assets.tank?.meta,fitting.templateId,o.fittedWeapons);
            return model?.hasModel ? model.layers : undefined;
        });
        // All guns on the page share one model origin and scale as the cursor moves.
        const envelope = views.flatMap(layers=>layers ?? []);
        if (!envelope.length) return;
        const pictures = new Map<number,Node>();
        return index=>{
            const layers = views[index];
            if (layers && !pictures.has(index)) {
                pictures.set(index,this.vehiclePicture(root,'FittingPreview'+index,x,y,
                    imageWidth,height,texture,layers,envelope));
            }
            for (const [key,node] of pictures) node.active = key===index;
            return !!layers;
        };
    }
    private fittingFocus(root: Node, bodyLabel: Label, width: number, height: number, y: number,
        fitting: FieldNavigation['fitting']): ((index: number)=>void) | undefined {
        if (!fitting || height<96 || width<480) return;
        const imageWidth = Math.min(228,Math.floor(width*.36));
        const paint = this.fittingPictures(root,(width-imageWidth)/2,y,imageWidth,height,fitting);
        if (!paint) return;
        const box = bodyLabel.node.getComponent(UITransform)!;
        return index=>{
            const reserved = paint(index) ? imageWidth+14 : 0;
            bodyLabel.node.setPosition(-reserved/2,y);
            box.setContentSize(width-reserved,height);
        };
    }
    private fieldCommandHead(n: Node, g: Graphics, title: string, info: string): void {
        const { width,height } = FIELD_COMMANDS, top = height/2;
        this.commandFrame(g,width,166,top-83);
        this.commandFrame(g,width,52,-top+26);
        this.label(n,'PanelTitle',title,-90,top-27,128,32,18,'#ccd6e6');
        const money = this.label(n,'PanelBody',info,86,top-27,136,32,20,COMMAND_GOLD);
        money.overflow = Label.Overflow.SHRINK; money.horizontalAlign = 2;
        const close = this.button('FieldClose','X 返回',width/2-56,-top+26,80,true,()=>this.back());
        close.color = ink('#cbd5e6'); close.horizontalAlign = 1;
        this.addCommandCursor(n,40);
    }
    private addCommandCursor(n: Node, inset: number): void {
        this.cursorInset = inset;
        const pointer = this.commandCursor = this.node(n,'CommandCursor',0,0,14,18);
        const glyph = pointer.addComponent(Graphics);
        glyph.fillColor = ink(COMMAND_WHITE);
        for (let i=0; i<5; i++) glyph.rect(-6+3*i,-9+2*i,3,18-4*i);
        glyph.fill();
    }
    private titleMenuY(viewport: CreatorViewport): number {
        return -Math.min(viewport.height*.246,192);
    }
    /** Small title list and 3×3 field commands share focus, touch and keyboard behavior. */
    showCommands(kind: 'title' | 'field', title: string, options: FieldOption[], info: string, focus = 0,
        party?: FieldCommandParty): void {
        this.close();
        this.command = kind;
        const field = kind === 'field';
        this.adaptiveFrame = this.counterFrame = this.compactStatus = false;
        this.columns = field ? 3 : 1;
        this.options = options;
        this.page = 0; this.pageCount = 1;
        this.focus = options[focus] && options[focus].enabled !== false ? focus : Math.max(0,options.findIndex(o=>o.enabled !== false));
        const {width,height} = this.card(), top = height/2;
        const n = this.root = this.node(this.parent,'FieldPanel',0,0,width,height);
        n.addComponent(BlockInputEvents);
        const g = n.addComponent(Graphics);
        if (field) this.fieldCommandHead(n,g,title,info);
        else this.paintFrame(g);
        const viewport = this.viewport;
        if (viewport) {
            const {map} = viewport;
            const scale = Math.min(1,(map.width-12)/width,field ? map.height/height : viewport.height*.48/height);
            n.setScale(scale,scale,1);
            n.setPosition(field ? map.x-(map.width-width*scale)/2+6 : 0,
                field ? map.y+(map.height-height*scale)/2-6 : this.titleMenuY(viewport));
        }
        if (field && party) this.partyWindow(n,party);
        const step = field ? 38 : 41, col = field ? 110 : width-42;
        const firstY = field ? top-62 : 18+(options.length-1)*step/2;
        options.forEach((o,i)=>{
            const x = field ? (i%3-1)*col : 0, y = firstY-Math.floor(i/this.columns)*step;
            const row = this.node(n,'FieldRow'+i,x,y,col-4,step-1);
            this.rows.push(row.addComponent(Graphics));
            const action = () => { if (this.root === n) this.choose(i); };
            row.on(Node.EventType.TOUCH_END,action);
            const label = this.label(n,'FieldOption'+i,'',x+(field ? 4 : 10),y,field ? col-30 : 234,step-1,24);
            if (field) { label.horizontalAlign = 1; label.enableWrapText = false; }
            label.overflow = Label.Overflow.SHRINK;
            label.node.on(Node.EventType.TOUCH_END,action);
            this.counterLabels.push(label);
        });
        const detail = this.label(n,'CommandDetail','',field ? -38 : 0,field ? -top+26 : -top+32,
            field ? width-124 : width-40,40,18,field ? COMMAND_WHITE : '#c0cfdf');
        detail.overflow = Label.Overflow.SHRINK; detail.horizontalAlign = field ? 0 : 1;
        detail.enableWrapText = !field;
        this.paintCounterFocus = () => { detail.string = (!field && info) || options[this.focus]?.detail || ''; };
        if (!field) this.returnToMenu = () => { this.focus=0; this.paintFocus(); };
        this.paintFocus();
        this.standardRedraw = this.redraw = () => this.showCommands(kind,title,options,info,this.focus,party);
    }
    readPages(title: string, entries: string[], pageSize: number, back: () => void): void {
        const pages: string[] = [];
        for (let i=0; i<entries.length; i+=pageSize) pages.push(entries.slice(i,i+pageSize).join('\n\n'));
        this.show(title,'',[],false,'',{back,pages});
    }
    /** A short command list should leave the map visible, even with only one available action. */
    private sheetLayout(body: string, count: number, columns: number, hasFooter: boolean, navigation: FieldNavigation): CommandSheet {
        const {pages,sheetRows=PAGE_SIZE}=navigation;
        const width = Math.min(navigation.probeSide ? 444 : columns === 2 ? 856 : 680, this.viewport?.map.width ?? 680);
        // Ten choices fit the same five rows as nine. Longer lists keep their existing page breaks.
        const slots = columns === 2 ? (count === 10 ? 10 : 9) : sheetRows;
        const rows = Math.ceil(Math.min(count,slots)/columns);
        const lineCount = (text: string) => text ? text.split('\n').reduce((total,line) => {
            const units = Array.from(line).reduce((n,char) => n+(char.charCodeAt(0)<128 ? 11 : 20),0);
            return total+Math.max(1,Math.ceil(units/(width-52)));
        },0) : 0;
        // Keep buttons fixed while paging through short and long rounds.
        const lines = pages?.reduce((max,page)=>Math.max(max,lineCount(page)),0) ?? lineCount(body);
        const text = Math.min(340,lines*27);
        const footer = (hasFooter ? 32 : 0)+(count>slots || (pages?.length ?? 0)>1 ? 44 : 0);
        const fixed=68+text+(rows ? 8 : 0)+footer+18;
        let step=columns===2 && this.reflowing ? 56 : 42;
        // Leave the top third of a portrait map visible. Size from a full page so
        // the targets stay put when the last page has only one item.
        const area=this.viewport?.map;
        if (area && area.height>area.width && navigation.sheet!=='title' && columns===1 && rows) {
            const roomPerRow=Math.floor((area.height*2/3-fixed)/rows);
            step=Math.max(step,Math.min(82,roomPerRow));
        }
        return {width,height:fixed+step*rows,body:text,step,footer,slots};
    }
    show(title: string, body: string, options: FieldOption[] = [], keepPage = false, notice = '', navigation: FieldNavigation = {}): void {
        if (navigation.counter) { this.showCounter(title,body,options,keepPage,notice,navigation); return; }
        const probe = navigation.probeSide;
        const sheet = navigation.sheet ? this.sheetLayout(body,options.length,navigation.columns || 1,!!(notice || navigation.readings || probe),navigation) : undefined;
        const n = this.frame(title, navigation.back, true, false, navigation.compactStatus || navigation.epilogue,undefined,sheet);
        if (navigation.sheet === 'title' && this.viewport) {
            n.setPosition(0,Math.max(n.position.y,this.titleMenuY(this.viewport)));
        } else if (sheet && navigation.anchor) {
            this.placeConversation(n,sheet.width,sheet.height,navigation.anchor);
        } else if (probe && sheet && this.viewport) {
            // Leave the hunter and the signal visible on a wide map. On phones keep the strip below them.
            const area=this.viewport.map;
            if (area.width >= 2*sheet.width+64)
                n.setPosition(area.x+(probe==='left' ? -1 : 1)*(area.width-sheet.width)/2,n.position.y);
        }
        this.onHorizontal = navigation.onHorizontal;
        this.columns = navigation.columns || 1;
        const slots = this.numberedSlots, grid = this.columns === 2;
        if (!keepPage) {
            const start = navigation.initialIndex ?? 0;
            this.page = navigation.selection?.page ?? Math.floor(start / slots);
            this.focus = navigation.selection?.focus ?? start % slots;
        }
        const { width,height } = this.card();
        const compact = this.reflowing;
        const contentWidth = width-48;
        const footer = -height/2+(sheet?.footer ?? (navigation.epilogue ? 26 : 67));
        const listStep = sheet?.step ?? (compact ? Math.min(53,Math.max(39,(height-332)/4)) : 45);
        const tallRows=sheet && listStep>=64;
        const listY = sheet ? height/2-76-sheet.body-listStep/2 : navigation.epilogue ? footer+46 : compact ? height/2-215 : 18;
        this.pageCount = Math.max(1,navigation.pages?.length || Math.ceil(options.length / slots));
        this.page = Math.min(this.page,this.pageCount-1);
        const bodyY = sheet ? height/2-68-sheet.body/2 : options.length ? height/2-148 : 2;
        const bodyLabel = this.label(n,'PanelBody',navigation.pages?.[this.page] ?? body,0,bodyY,contentWidth,
            sheet?.body ?? (options.length ? 142 : height-163),sheet || compact ? 20 : options.length ? 18 : 20);
        bodyLabel.verticalAlign = options.length || navigation.pages && sheet ? 0 : 1;
        bodyLabel.enableWrapText = true; bodyLabel.overflow = Label.Overflow.SHRINK;
        if (navigation.epilogue && !keepPage && this.messageSpeed) {
            this.ending = {label:bodyLabel,text:body,elapsed:0};
            bodyLabel.string = '';
        }
        this.options = options.slice(this.page*slots,(this.page+1)*slots);
        this.focus = Math.min(this.focus,Math.max(0,this.options.length-1));
        if (this.options[this.focus]?.enabled === false) {
            this.focus = Math.max(0, this.options.findIndex(option => option.enabled !== false));
        }
        this.options.forEach((o,i) => {
            const y = listY-Math.floor(i/this.columns)*listStep;
            const rowWidth = grid ? contentWidth/2-5 : contentWidth;
            const x = grid ? (i%2 === 0 ? -(rowWidth+10)/2 : (rowWidth+10)/2) : 0;
            const rowHeight = sheet || compact ? listStep-3 : 44;
            const row = this.node(n,'FieldRow'+i,x,y,rowWidth,rowHeight);
            this.rows.push(row.addComponent(Graphics));
            const action = () => { if (this.root === n) this.choose(i); };
            row.on(Node.EventType.TOUCH_END,action);
            const stacked = compact && grid;
            const labelWidth = stacked ? rowWidth-22 : rowWidth*(grid ? .39 : .44);
            const rowLeft = x-rowWidth/2+(sheet ? 21 : 12);
            const option = this.label(n,'FieldOption'+i,o.label,rowLeft+labelWidth/2,stacked ? y+10 : y,
                labelWidth,stacked ? 24 : rowHeight-2,tallRows ? 26 : compact ? 20 : 18,o.enabled === false ? '#b5bdb0' : this.theme.accent);
            this.counterLabels.push(option);
            const detailWidth = stacked ? labelWidth : rowWidth-labelWidth-35;
            const detail = this.label(n,'FieldDetail'+i,o.detail || '',rowLeft+(stacked ? 0 : labelWidth+10)+detailWidth/2,stacked ? y-13 : y,
                detailWidth,stacked ? 20 : rowHeight-2,tallRows ? 23 : compact ? 18 : 16,'#c3cfc2');
            option.enableWrapText = !stacked;
            detail.enableWrapText = !stacked;
            option.overflow = detail.overflow = Label.Overflow.SHRINK;
            detail.lineHeight = tallRows ? 28 : 21;
            option.node.on(Node.EventType.TOUCH_END,action);
            detail.node.on(Node.EventType.TOUCH_END,action);
        });
        if (sheet && this.options.some(option=>option.preview || option.fittedWeapons)) {
            // Reuse the summary area so moving the cursor never changes the size or position of the window.
            const focusPicture = this.fittingFocus(n,bodyLabel,contentWidth,sheet.body,bodyY,navigation.fitting);
            this.paintCounterFocus = () => {
                focusPicture?.(this.focus);
                bodyLabel.string = this.options[this.focus]?.preview || body;
            };
        }
        this.paintFocus();
        if (sheet && !probe) {
            if (navigation.readings) {
                const y = -height/2+sheet.footer;
                this.button('PrevReading','← '+navigation.readings.previous,-contentWidth/3,y,contentWidth/3,true,()=>this.horizontal(-1));
                this.label(n,'ReadingHint','切换读数',0,y,contentWidth/3,28,17,'#cbd5e6').horizontalAlign = 1;
                this.button('NextReading',navigation.readings.next+' →',contentWidth/3,y,contentWidth/3,true,()=>this.horizontal(1)).horizontalAlign = 2;
            } else if (notice) this.label(n,'FieldHelp',notice,0,-height/2+sheet.footer,contentWidth,28,17,COMMAND_GOLD).overflow = Label.Overflow.SHRINK;
        } else if (!options.length) this.button('FieldContinue',navigation.back ? '返回　Z / X' : navigation.compactStatus ? '关闭　Z / X' : '继续　Z',-width/2+136,sheet ? footer : footer-9,180,true,() => this.back());
        else {
            const numbers = this.options.length > 1 ? '　1–'+this.options.length+' 直选' : '';
            const help = (grid ? '方向键' : '↑↓')+' 选择　Z 确定　X 返回'+numbers;
            this.label(n,'FieldHelp',notice || help,0,footer,contentWidth,26,compact ? 18 : 15,
                notice ? this.theme.accent : '#bdc8bc').overflow = Label.Overflow.SHRINK;
        }
        if (this.pageCount > 1) {
            const pageY = sheet ? -height/2+34 : footer-36;
            this.button('PrevPage','← 上一页',-width/2+132,pageY,164,this.page>0,() => this.turn(-1));
            this.label(n,'Page',(this.page+1)+' / '+this.pageCount,0,pageY,90,32,16);
            this.button('NextPage','下一页 →',width/2-126,pageY,148,this.page+1<this.pageCount,() => this.turn(1));
        }
        this.redraw = () => this.show(title,body,options,true,notice,navigation);
        this.standardRedraw = this.redraw;
    }
    private posterReadout(root:Node, assets:V1Resources, x:number, width:number, top:number, zoom:number, notice:string, animateMonster=false) {
        const left=x-width/2+18*zoom, right=x+width/2-18*zoom;
        const imageWidth=Math.min(186*zoom,Math.floor((width-40*zoom)*.47/2)*2), imageHeight=124*zoom;
        const imageX=left+imageWidth/2, imageY=top-62*zoom-imageHeight/2;
        const border=this.node(root,'PosterBorder',imageX,imageY,imageWidth,imageHeight).addComponent(Graphics);
        const hw=imageWidth/2, hh=imageHeight/2;
        border.fillColor=ink('#111925'); border.rect(-hw,-hh,imageWidth,imageHeight); border.fill();
        border.fillColor=ink('#283446');
        for (let col=-hw+8;col<hw;col+=12) for (let row=-hh+8;row<hh;row+=12) border.rect(col,row,2,2);
        border.fill();
        border.fillColor=ink('#aebdd0');
        for (const dx of [-1,1]) for (const dy of [-1,1]) {
            border.rect(dx*hw-(dx>0 ? 14 : 0),dy*hh-(dy>0 ? 2 : 0),14,2);
            border.rect(dx*hw-(dx>0 ? 2 : 0),dy*hh-(dy>0 ? 14 : 0),2,14);
        }
        border.fill();
        const photo=this.node(root,'PosterEnemy',imageX,imageY,1,1).addComponent(Sprite);
        photo.sizeMode=Sprite.SizeMode.CUSTOM;
        const line=(name:string,from:number,to:number,offset:number,font:number,color:string)=>{
            const size=Math.round(font*zoom);
            const label=this.label(root,name,'',(from+to)/2,top-Math.round(offset*zoom),to-from,size+10,size,color);
            label.enableWrapText=false; label.overflow=Label.Overflow.SHRINK;
            return label;
        };
        const middle=left+imageWidth+16*zoom;
        const valueTitle=line('PosterRewardLabel',middle,right,74,16,'#ced9e7');
        const value=line('PosterReward',middle,right,107,32,COMMAND_GOLD);
        const attributes=line('PosterEscortLabel',middle,right,145,15,'#b7c6db');
        const escort=line('PosterEscort',middle,right,172,18,COMMAND_WHITE);
        const area=line('PanelBody',left,right,210,19,COMMAND_WHITE);
        const witness=line('CounterDetail',left,right,240,17,'#c3d4e7');
        const prompt=line('PosterAction',left,right,283,18,COMMAND_GOLD);
        prompt.horizontalAlign=2;
        prompt.node.getComponent(UITransform)!.setContentSize(right-left,44*zoom);
        prompt.node.on(Node.EventType.TOUCH_END,()=>{ if (this.root===root) this.confirm(); });
        const paintSprite=(id:string,elapsed:number)=>{
            const pose=monsterPose(assets,id,{clip:'idle',elapsed});
            const texture=pose && assets.textures?.[pose.texture];
            photo.node.active=!!texture;
            if (pose && texture) {
                const r=pose.rect, key=pose.texture+':'+r.x+','+r.y+','+r.width+','+r.height;
                let frame=this.posterFrames.get(key);
                if (!frame) {
                    frame=new SpriteFrame(); frame.packable=false; frame.texture=texture;
                    frame.rect=new Rect(r.x,r.y,r.width,r.height); this.posterFrames.set(key,frame);
                }
                if (photo.spriteFrame===frame && elapsed>0) return;
                const scale=Math.min((imageWidth-16)/r.width,(imageHeight-14)/r.height);
                photo.spriteFrame=frame;
                photo.color=ink(pose.tint ?? '#ffffff');
                photo.node.getComponent(UITransform)!.setContentSize(Math.round(r.width*scale),Math.round(r.height*scale));
            }
        };
        return (poster:BountyPoster | MonsterRecord)=>{
            this.updateMonster=undefined;
            if ('id' in poster) {
                paintSprite(poster.id,0);
                let elapsed=0;
                if (animateMonster) this.updateMonster=dt=>paintSprite(poster.id,elapsed+=dt*1000);
                valueTitle.string=poster.body+'　击倒 ×'+poster.count;
                value.string='HP '+poster.hp;
                attributes.string='攻 '+poster.attack+'　防 '+poster.defense+'　速 '+poster.speed;
                escort.string=poster.gold+' G　'+poster.experience+' 经验';
                area.string='出没地　'+poster.area;
                witness.string=poster.reward;
                prompt.string='Z　战法与出没地';
                return;
            }
            paintSprite(poster.enemy,0);
            attributes.string='目击情况';
            valueTitle.string=poster.status==='待领' ? '待领赏金' : poster.status==='结案' ? '已领赏金' : '赏金';
            value.string=poster.payout+' G';
            escort.string=poster.escort;
            area.string='出没地　'+poster.area;
            witness.string='报信人　'+poster.witness;
            prompt.string=notice || 'Z　'+poster.prompt;
        };
    }
    private showCounter(title: string, body: string, options: FieldOption[], keepPage: boolean, notice: string,
        navigation: FieldNavigation): void {
        if (!keepPage) {
            const start = navigation.initialIndex ?? 0;
            this.page = navigation.selection?.page ?? Math.floor(start / PAGE_SIZE);
            this.focus = navigation.selection?.focus ?? start % PAGE_SIZE;
        }
        // The two panes share a single cursor and move together when the room needs the lower half.
        const count = Math.min(PAGE_SIZE,options.length);
        const narrow = this.dialogueRail().width < 700;
        const greeting = navigation.greeting;
        const board = navigation.board;
        // On tall phones, keep prices above the actors and the shopping controls below them.
        const tall = this.viewport?.compact ? this.viewport.map.height : 0;
        const splitTrade = !!navigation.trade && tall >= 940;
        const stacked = splitTrade || (!!board && tall >= 800);
        const zoom = stacked ? 1.5 : 1;
        // Keep the receipt legible until the cursor moves, then restore the shelf in place.
        const purchaseReceipt = !!notice && !!navigation.trade && (!!navigation.receiptTitle || options.some(o=>o.counterBody));
        const fittings = !greeting && (!notice || purchaseReceipt) && (splitTrade || !narrow) ? navigation.fitting : undefined;
        const infoHeight = board ? 312*zoom : splitTrade ? (fittings ? 390 : 364)
            : Math.max(96+count*34, fittings ? 304 : narrow ? 276 : greeting || notice ? 250 : 234);
        const menuHeight = stacked ? 156+count*60 : infoHeight;
        this.counterHeight = splitTrade ? Math.min(1224,Math.floor(tall/2)*2) : stacked ? infoHeight+10+menuHeight : infoHeight;
        const n = this.frame(title,navigation.back,true,true);
        this.onHorizontal = navigation.onHorizontal;
        const {width,height} = this.card(), top = height/2;
        if (board || splitTrade) n.setPosition(0,this.viewport?.map.y ?? 0);
        else this.placeConversation(n,width,height,navigation.anchor);
        const menuWidth = stacked ? width : Math.round((width-8)*(board ? .39 : .43)/2)*2;
        const infoWidth = stacked ? width : width-menuWidth-8, menuTop=menuHeight-top;
        const left = -width/2, menuX = left+menuWidth/2, right = width/2, infoX = right-infoWidth/2;
        const drawWindow = (name: string, x: number, w: number, h:number, y:number, line: number) => {
            const g = this.node(n,name,x,y-h/2,w,h).addComponent(Graphics);
            this.commandFrame(g,w,h);
            g.fillColor = ink('#778094'); g.rect(-w/2+14,h/2-line,w-28,1); g.fill();
        };
        const subhead = greeting?.portraitKey ? 64 : 48*zoom;
        drawWindow('CounterCommands',menuX,menuWidth,menuHeight,menuTop,48*zoom);
        drawWindow('CounterReadout',infoX,infoWidth,infoHeight,top,subhead);
        const heading = this.label(n,'PanelTitle',title,menuX,menuTop-27*zoom,menuWidth-36,34*zoom,20*zoom);
        heading.enableWrapText = false; heading.overflow = Label.Overflow.SHRINK;
        const close = this.button('FieldClose',navigation.back ? '返回  X' : '离开  X',right-58*zoom,top-subhead/2-2,84*zoom,true,()=>this.back());
        const enlarge = (label:Label,w:number)=>{
            if (!stacked) return;
            label.fontSize=26; label.lineHeight=33;
            label.node.getComponent(UITransform)!.setContentSize(w,58);
        };
        enlarge(close,132);
        close.horizontalAlign = 1; close.color = ink('#ccd5e4');
        this.pageCount = Math.max(1,Math.ceil(options.length/PAGE_SIZE));
        this.page = Math.min(this.page,this.pageCount-1);
        this.options = options.slice(this.page*PAGE_SIZE,(this.page+1)*PAGE_SIZE);
        this.focus = Math.min(this.focus,Math.max(0,this.options.length-1));
        const initialPage = this.page, initialFocus = this.focus;
        if (greeting?.portraitKey) {
            const sprite = this.node(n,'CounterPortrait',right-infoWidth+40,top-34,46,46).addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            void Promise.resolve(this.speechFrame(greeting)).then(frame => {
                if (this.root !== n || !frame) return;
                const ratio = 46/Math.max(frame.rect.width,frame.rect.height);
                sprite.node.getComponent(UITransform)!.setContentSize(frame.rect.width*ratio,frame.rect.height*ratio);
                sprite.spriteFrame = frame;
            });
        }
        const indent = greeting?.portraitKey ? 74 : 18;
        const nameWidth = infoWidth-indent-102*zoom;
        const speaker = this.label(n,'CounterSpeaker','',right-infoWidth+indent+nameWidth/2,
            top-subhead/2-2,nameWidth,34*zoom,stacked ? 28 : 19,COMMAND_GOLD);
        speaker.enableWrapText = false; speaker.overflow = Label.Overflow.SHRINK;
        if (board) {
            const paint=this.posterReadout(n,board,infoX,infoWidth,top,zoom,notice,navigation.animateMonster);
            this.paintCounterFocus=()=>{
                const option=this.options[this.focus], poster=option?.monster ?? option?.poster;
                if (!poster) return;
                speaker.string=(option.monster ? '' : '通缉令　')+poster.name;
                paint(poster);
            };
        } else {
            const text = [greeting?.text,body,purchaseReceipt ? '' : notice].filter(Boolean).join('\n');
            const readout = this.label(n,'PanelBody',text,infoX,0,infoWidth-36,1,splitTrade ? 27 : 18);
            readout.verticalAlign = 0; readout.enableWrapText = true; readout.overflow = Label.Overflow.SHRINK;
            const detail = this.label(n,'CounterDetail','',infoX,0,infoWidth-36,1,splitTrade ? 25 : 17);
            detail.verticalAlign = 0; detail.enableWrapText = true; detail.overflow = Label.Overflow.SHRINK;
            const imageWidth = Math.min(splitTrade ? 244 : 204,Math.floor((infoWidth-36)*.45));
            const imageHeight = splitTrade ? 132 : 106;
            const picture = this.fittingPictures(n,right-18-imageWidth/2,top-subhead-9-imageHeight/2,
                imageWidth,imageHeight,fittings);
            this.paintCounterFocus = inspect => {
                const selected = this.options[this.focus];
                if (purchaseReceipt && (inspect || this.focus!==initialFocus)) notice = '';
                const receipt = purchaseReceipt && !!notice;
                speaker.string = receipt ? (navigation.receiptTitle || '交易完成') : greeting?.speakerName || selected?.label || '说明';
                readout.string = receipt ? body+'\n'+notice : selected?.counterBody ?? text;
                detail.string = receipt ? '' : selected?.detail ?? '';
                detail.color = ink(selected?.enabled === false ? '#ffbe88' : '#cbd8ea');
                detail.node.active = !!detail.string;
                const available = infoHeight-subhead-24;
                const detailHeight = detail.string
                    ? Math.min(Math.floor(available*(greeting || notice ? .4 : .61)),Math.max(50*zoom,detail.string.split('\n').length*(splitTrade ? 33 : 24)+6)) : 0;
                const reserved = picture?.(receipt ? -1 : this.focus) ? imageWidth+12 : 0;
                const height = reserved ? Math.min(detailHeight,available-imageHeight-6) : detailHeight;
                const mainHeight = available-height;
                readout.node.getComponent(UITransform)!.setContentSize(infoWidth-36-reserved,mainHeight);
                readout.node.setPosition(infoX-reserved/2,top-subhead-9-mainHeight/2);
                detail.node.getComponent(UITransform)!.setContentSize(infoWidth-36,Math.max(1,height));
                detail.node.setPosition(infoX,top-infoHeight+15+height/2);
            };
        }
        const rowHeight = stacked ? 60 : Math.min(40,Math.floor((height-94)/Math.max(count,1)));
        this.options.forEach((option,i) => {
            const y = menuTop-51*zoom-(i+.5)*rowHeight;
            const row = this.node(n,'FieldRow'+i,menuX,y,menuWidth-24,rowHeight-2);
            this.rows.push(row.addComponent(Graphics));
            const action = () => { if (this.root === n) this.choose(i); };
            row.on(Node.EventType.TOUCH_END,action);
            const tagWidth=option.poster ? 48*zoom : 0;
            if (option.poster) {
                const status=option.poster.status;
                const tag=this.label(n,'PosterStatus'+i,status,menuX+menuWidth/2-42*zoom,y,46*zoom,rowHeight-3,16*zoom,
                    {未读:'#bac6d6',追查:'#8ed4f3',待领:COMMAND_GOLD,结案:'#92cea4'}[status]);
                tag.horizontalAlign=2; tag.node.on(Node.EventType.TOUCH_END,action);
            }
            const label = this.label(n,'FieldOption'+i,option.label,menuX+10-tagWidth/2,y,menuWidth-58-tagWidth,rowHeight-3,18*zoom);
            label.enableWrapText = false; label.overflow = Label.Overflow.SHRINK;
            label.node.on(Node.EventType.TOUCH_END,action);
            this.counterLabels.push(label);
        });
        if (this.options.length) this.addCommandCursor(n,menuWidth/2-26);
        this.paintFocus();
        if (!options.length) this.button('FieldContinue','返回　Z / X',menuX,-top+30,menuWidth-44,true,() => this.back());
        else if (navigation.quantity) {
            const y=-top+27*zoom, offset=menuWidth/3-4, buttonWidth=menuWidth/3-12;
            const less=this.button('SupplyLess','← 减',menuX-offset,y,buttonWidth,true,()=>this.horizontal(-1));
            const more=this.button('SupplyMore','加 →',menuX+offset,y,buttonWidth,true,()=>this.horizontal(1));
            const amount=this.label(n,'SupplyAmount',navigation.quantity,menuX,y,menuWidth/3,32*zoom,19*zoom,COMMAND_GOLD);
            enlarge(less,buttonWidth); enlarge(more,buttonWidth);
            less.horizontalAlign=more.horizontalAlign=amount.horizontalAlign=1;
            amount.overflow=Label.Overflow.SHRINK;
        } else if (this.pageCount <= 1) {
            const help = this.label(n,'FieldHelp','↑↓ 选择　Z 确定　X 返回',menuX,-top+25*zoom,menuWidth-34,26*zoom,stacked ? 22 : 15,'#bec9d9');
            help.overflow = Label.Overflow.SHRINK;
        } else {
            const prev = this.button('PrevPage','← 上页',left+54*zoom,-top+25*zoom,78*zoom,this.page>0,() => this.turn(-1));
            const page = this.label(n,'Page',`${this.page+1} / ${this.pageCount}`,menuX,-top+25*zoom,56*zoom,25*zoom,stacked ? 22 : 15);
            const next = this.button('NextPage','下页 →',left+menuWidth-54*zoom,-top+25*zoom,78*zoom,this.page+1<this.pageCount,() => this.turn(1));
            enlarge(prev,124); enlarge(next,124);
            prev.horizontalAlign = page.horizontalAlign = next.horizontalAlign = 1;
        }
        this.standardRedraw = this.redraw = () =>
            this.showCounter(title,body,options,true,purchaseReceipt && this.page!==initialPage ? '' : notice,navigation);
    }
    private paintFocus(inspect=false): void {
        if (this.commandCursor) {
            this.cursorTime = 0;
            const cell = this.rows[this.focus].node.position;
            this.commandCursor.setPosition(cell.x-this.cursorInset,cell.y);
            this.counterLabels.forEach((label,i) => {
                const option = this.options[i];
                label.string = option.poster?.name ?? option.label;
                label.color = ink(option.enabled === false ? '#8590a3' : i === this.focus ? COMMAND_GOLD : COMMAND_WHITE);
            });
            this.paintCounterFocus?.(inspect);
            return;
        }
        this.rows.forEach((g,i) => {
            g.clear();
            if (i !== this.focus) return;
            const {width,height} = g.node.getComponent(UITransform)!;
            if (this.sheet) {
                g.fillColor = ink(COMMAND_WHITE);
                for (let col=0; col<4; col++) g.rect(-width/2+3+3*col,-7+2*col,3,14-4*col);
                g.fill();
                return;
            }
            g.fillColor = ink('#1b2b43');
            g.rect(-width/2,-height/2+1,width,height-2); g.fill();
        });
        this.counterLabels.forEach((label,index) => {
            const option = this.options[index];
            label.string = this.sheet ? option.label : (index === this.focus ? '▶ ' : '　 ') + option.label;
            label.color = ink(option.enabled === false ? '#8592a7' : index === this.focus ? this.theme.accent : fieldText);
        });
        this.paintCounterFocus?.(inspect);
        this.focusChanged?.();
    }
    private shiftFocus(next: number): void {
        if (next === this.focus) return;
        this.preferredSlot = undefined;
        this.focus = next; this.sound('cursor'); this.paintFocus();
    }
    private canFocus(index: number): boolean {
        const option = this.options[index];
        // A disabled service still has a price or an explanation to read.
        return !!option && (option.enabled !== false || (this.counterFrame && !!option.detail));
    }
    moveFocus(by: number): void {
        if (this.entry) { this.entry.move(0,by); return; }
        if (!this.options.length) return;
        const column = this.focus % this.columns, count = Math.ceil((this.options.length-column)/this.columns);
        if (this.pageCount > 1 && !this.mapFrame) {
            for (let next = this.focus+by*this.columns; next >= 0 && next < this.options.length; next += by*this.columns) {
                if (this.canFocus(next)) { this.shiftFocus(next); return; }
            }
            this.turn(by, column);
            return;
        }
        for (let step = 1; step < count; step++) {
            const next = ((Math.floor(this.focus/this.columns)+by*step+count)%count)*this.columns+column;
            if (this.canFocus(next)) { this.shiftFocus(next); return; }
        }
    }
    horizontal(by: number): void {
        if (this.entry) { this.entry.move(by,0); return; }
        if (this.onHorizontal) { if (this.onHorizontal(by) !== false) this.sound('cursor'); return; }
        if (this.columns === 1) { this.turn(by); return; }
        const start = this.focus - this.focus % this.columns;
        for (let i=1; i<this.columns; i++) {
            const next = start+(this.focus-start+by*i+this.columns)%this.columns;
            if (this.options[next] && this.options[next].enabled !== false) { this.shiftFocus(next); return; }
        }
        if (this.pageCount > 1) this.turn(by);
    }
    choose(index: number): void {
        const option = this.options[index];
        if (index !== this.focus) this.preferredSlot = undefined;
        if (!option || option.enabled === false) {
            if (this.counterFrame && this.canFocus(index)) { this.focus = index; this.paintFocus(true); }
            this.sound('deny'); return;
        }
        this.focus = index; this.paintFocus();
        if (!option.actionSound) this.sound('confirm');
        option.select();
    }
    confirm(): void {
        if (this.ending) { this.ending.label.string = this.ending.text; this.ending = undefined; }
        else if (this.entry) this.entry.choose();
        else if (this.readingMap) this.chart?.zoom(1,true);
        else if (this.options.length) this.choose(this.focus);
        else this.back();
    }
    back(): void {
        if (this.readingMap) { this.toggleMapCursor(); return; }
        this.sound('cancel');
        if (this.returnToMenu) this.returnToMenu();
        else this.close();
    }
    menuBookmark(): () => void {
        const redraw = this.redraw, page = this.page, focus = this.focus;
        return () => {
            if (!redraw) { this.close(); return; }
            this.page = page; this.focus = focus; redraw();
        };
    }
    showBag(body: string): void {
        this.show('随身背包',body,[],false,'',{back:this.menuBookmark()});
    }
    turn(by: number, column?: number): void {
        if (this.entry) { this.entry.page(by); return; }
        if (this.counterFrame && this.onHorizontal) { this.horizontal(by*10); return; }
        if (this.readingMap) { this.chart?.zoom(by); return; }
        if (!this.redraw) return;
        const target = Math.max(0,Math.min(this.pageCount-1,this.page+by));
        if (target === this.page) return;
        this.sound('cursor');
        // Page keys and touch arrows keep the row, even on a round trip through a short last page.
        // Crossing an edge with up/down instead enters the adjacent page at its near edge.
        const slot = column === undefined && !this.mapFrame && this.options.length
            ? this.preferredSlot ?? this.focus : undefined;
        this.page = target; this.focus = slot ?? 0; this.redraw();
        if (!this.options.length || this.mapFrame) return;
        const enabled = this.options.map((_,i)=>i).filter(i=>this.canFocus(i));
        this.preferredSlot = slot;
        if (slot !== undefined) {
            column = slot % this.columns;
            enabled.sort((a,b)=>Math.abs(a-slot)-Math.abs(b-slot));
        } else if (by < 0) enabled.reverse();
        this.focus = enabled.find(i=>i%this.columns === column) ?? enabled[0] ?? 0;
        this.paintFocus();
    }
    rename(current: string, submit: (name: string) => void | string, restore?: () => void): void {
        this.editText('vehicle',current,submit,restore);
    }
    suggestName(by: number): void { this.entry?.suggest(by); }
    submitEntry(): void { if (!this.typing) this.entry?.submit(); }
    eraseEntry(): void { if (!this.typing) this.entry?.erase(); }
    namePlayer(submit: (name: string) => void | string, restore: () => void): void {
        this.editText('hero','',submit,restore);
    }
    goldGoal(current: number | undefined, submit: (value: string) => void | string): void {
        this.editText('gold',current?.toString() ?? '',submit);
    }
    private editText(kind: EntryKind, current: string, submit: (value: string) => void | string, restore?: () => void): void {
        const [title,placeholder,confirmLabel,inputName] = {
            hero:['输入主角名字','输入名字','开始游戏','PlayerNameInput'],
            vehicle:['为战车命名','输入车名','确认车名','VehicleNameInput'],
            gold:['设定金币目标','输入金额','确认目标','GoldGoalInput'],
        }[kind];
        const gold = kind === 'gold';
        const grid = new EntryGrid(kind,current,confirmLabel);
        const n = this.frame(title,restore ?? this.menuBookmark(),false,false,false,'entry');
        const plate = this.node(n,'InputBorder',0,0,560,424).addComponent(Graphics);
        const hint = this.label(n,'RenameHint','',0,76,510,32,17);
        hint.horizontalAlign = 1; hint.overflow = Label.Overflow.SHRINK;
        const input = this.node(n,inputName,-30,126,316,48);
        // EditBox creates the native input in preload, so set its mode and labels before activation.
        input.active = false;
        const text = this.label(input,'TEXT_LABEL',current,0,0,316,48,24);
        const prompt = this.label(input,'PLACEHOLDER_LABEL',placeholder,0,0,316,48,20,'#abb6a6');
        text.node.getComponent(UITransform)!.setAnchorPoint(0,1);
        prompt.node.getComponent(UITransform)!.setAnchorPoint(0,1);
        const box = input.addComponent(EditBox);
        box.textLabel = text;
        box.placeholderLabel = prompt;
        box.inputMode = EditBox.InputMode.SINGLE_LINE;
        text.verticalAlign = prompt.verticalAlign = Label.VerticalAlign.CENTER;
        box.returnType = EditBox.KeyboardReturnType.DONE;
        box.maxLength = gold ? 6 : 16;
        box.string = current;
        const count = this.label(n,'EntryLength','',161,126,72,34,17);
        count.horizontalAlign = 1;
        const left = this.button('NameLeft','◀',-233,126,52,true,()=>this.suggestName(-1));
        const right = this.button('NameRight','▶',233,126,52,true,()=>this.suggestName(1));
        left.horizontalAlign = right.horizontalAlign = 1;
        const buttons: Label[] = [];
        const keyCount = grid.keys.length, doneIndex = keyCount+grid.actions.length-1;
        const add = (name:string, value:string, x:number, y:number, w:number) => {
            const index = buttons.length;
            const label = this.button(name,value,x,y,w,true,()=>{grid.select(index); choose();});
            label.horizontalAlign = 1;
            label.fontSize = index < keyCount ? 23 : 18;
            label.lineHeight = 27;
            label.overflow = Label.Overflow.SHRINK;
            buttons.push(label);
        };
        for (let i=0;i<keyCount;i++) {
            const step = gold ? 96 : 56;
            add('EntryKey'+i,grid.keys[i],(i%grid.columns-(grid.columns-1)/2)*step,
                (gold ? 12 : 34)-Math.floor(i/grid.columns)*(gold ? 76 : 44),step-4);
        }
        const width = 512/grid.actions.length;
        grid.actions.forEach((label,i)=>add(keyCount+i===doneIndex ? 'ConfirmName' : 'EntryAction'+i,label,
            (i+.5)*width-256,-166,width-6));
        const redraw = (error = '') => {
            const quick = grid.index < 0;
            const length = Array.from(box.string).length;
            count.string = length+'/'+grid.limit+(gold ? ' G' : '');
            const page = grid.pages[grid.page].title;
            hint.string = error || (quick ? '← → 快选　↓ '+(gold ? '输入金额' : '选字')+'　Z 确认　也可点输入框'
                : (gold ? '数字' : page+' '+(grid.page+1)+'/'+grid.pages.length)+'　Z 输入　空格 / Start 完成　X 返回');
            hint.color = ink(error ? '#ffb892' : '#c2cbd9');
            left.color = right.color = ink(quick ? COMMAND_GOLD : '#8996a8');
            plate.clear();
            const bar = (x:number,y:number,w:number,h:number,color:string) => {
                plate.fillColor = ink(color); plate.rect(x,y,w,h); plate.fill();
            };
            bar(-202,99,404,54,quick ? COMMAND_GOLD : '#738399');
            bar(-200,101,400,50,COMMAND_INK);
            bar(-256,-133,512,1,'#9099ac');
            buttons.forEach((label,i)=>{
                const on = grid.index===i;
                if (i<keyCount) label.string=grid.keys[i];
                label.color=ink(on ? COMMAND_INK : i===doneIndex ? COMMAND_GOLD : COMMAND_WHITE);
                if (!on) return;
                const {x,y}=label.node.position;
                const w=label.node.getComponent(UITransform)!.width;
                bar(x-w/2,y-18,w,36,COMMAND_GOLD);
            });
        };
        const confirm = () => {
            if (this.root !== n) return;
            const error = submit(box.string);
            this.sound(error ? 'deny' : 'confirm');
            if (error) redraw(error);
        };
        const erase = () => {
            const glyphs = Array.from(box.string);
            if (!glyphs.length) { this.sound('deny'); redraw(); return; }
            box.string = glyphs.slice(0,-1).join('');
            this.sound('cancel'); redraw();
        };
        const turn = (by:number) => {
            if (box.isFocused() || grid.pages.length===1) return;
            grid.turn(by);
            if (grid.index < 0) grid.select(0);
            this.sound('cursor'); redraw();
        };
        const suggest = (by:number) => {
            if (box.isFocused()) return;
            box.string = grid.suggest(box.string,by);
            this.sound('cursor'); redraw();
        };
        const choose = () => {
            if (box.isFocused()) return;
            const index = grid.index;
            if (index<0 || index===doneIndex) { confirm(); return; }
            if (index===doneIndex-2) { erase(); return; }
            if (index===doneIndex-1) { box.string=''; this.sound('cancel'); redraw(); return; }
            if (index===keyCount) { turn(1); return; }
            if (Array.from(box.string).length>=grid.limit) {
                this.sound('deny'); redraw(gold ? '最多输入 6 位数字。' : '名字最多 8 个字。'); return;
            }
            box.string+=grid.keys[index];
            this.sound('confirm'); redraw();
        };
        this.entry = {focused:()=>box.isFocused(),choose,submit:confirm,erase,page:turn,suggest,move:(dx,dy)=>{
            if (box.isFocused()) return;
            if (dx && grid.index<0) { suggest(dx); return; }
            grid.move(dx,dy); this.sound('cursor'); redraw();
        }};
        box.node.on(EditBox.EventType.EDITING_RETURN,confirm);
        box.node.on(EditBox.EventType.TEXT_CHANGED,()=>{grid.select(-1); redraw();});
        input.active = true;
        redraw();
    }
    map(map:MapDefinition, s:ReadonlyData<Snapshot>, view:MapView, back?:()=>void, focusSite?:string,
        tracking?:{active:boolean;label:string;change:(active:boolean)=>void}, previewRoute=false):void {
        const survey=buildRegionSurvey(map,s,view);
        const player=survey.markers.find(m=>m.role==='player');
        const detailed=survey.atlas!=='world' || hasRegionalSurvey(s);
        const bounds=detailed ? survey.bounds : surveyWindow(survey,player);
        const nearby=(point: {x:number;y:number})=>point.x>=bounds.x && point.y>=bounds.y &&
            point.x<bounds.x+bounds.width && point.y<bounds.y+bounds.height;
        const sitesForPage=survey.sites.filter(nearby);
        const vehicles=survey.markers.filter(m=>m.role==='vehicle' && nearby(m));
        const destination=focusSite ? sitesForPage.find(m=>m.id===focusSite)
            ?? (previewRoute ? vehicles.find(m=>m.id===focusSite) : undefined) : undefined;
        // Plan once, never in draw(), while dragging or when changing the zoom.
        const leg=(tracking || previewRoute) && destination && detailed ? surveyRoute(map,s,destination) : undefined;
        const stop=leg?.points[leg.points.length-1];
        // Each survey owns its markers. A wide gate is entered at the actual lane where this leg ends.
        if (destination?.role==='exit' && stop) {destination.x=stop.x;destination.y=stop.y;}
        let showLeg=!!leg, fitLeg=!!leg;
        const activeId=s.ecs.entities.find(e=>e.components.identity?.persistentId===player?.id)?.components.driver?.vehicleId;
        vehicles.sort((a,b)=>Number(b.id===activeId)-Number(a.id===activeId));
        const n=this.frame(fieldMapTitle(map)+'　'+(detailed ? surveyHeading(survey.atlas) : '附近路线'),back,false,false,false,'map');
        this.page=0; this.focus=0; this.pageCount=Math.max(1,Math.ceil(sitesForPage.length/surveyPageSize));
        const graph=this.node(n,'MapSurvey',0,0,1,1).addComponent(Graphics);
        const scope=this.label(n,'MapScope','',0,0,1,1,17,'#e1c78d');
        scope.overflow=Label.Overflow.SHRINK;
        const north=this.label(n,'MapNorth','↑ 北',0,0,1,1,16,'#c4d4c7');
        const positions=this.label(n,'MapLegend',survey.positionText,0,0,1,1,16);
        const listTitle=this.label(n,'MapListTitle','地标目录 · 由近及远',0,0,1,1,16,'#ddc48b');
        listTitle.overflow=Label.Overflow.SHRINK;
        const rows: Label[] = [], coords: Label[] = [];
        for (let i=0; i<surveyPageSize; i++) {
            const row=this.label(n,'MapSite'+i,'',0,0,1,1,17);
            const pos=this.label(n,'MapCoordinates'+i,'',0,0,1,1,15,'#b8c7b9');
            row.overflow = Label.Overflow.SHRINK;
            row.node.on(Node.EventType.TOUCH_END,()=>{if (this.root===n) this.choose(i);});
            pos.node.on(Node.EventType.TOUCH_END,()=>{if (this.root===n) this.choose(i);});
            rows.push(row); coords.push(pos);
        }
        const page=this.label(n,'MapPage','',0,0,1,1,15,'#b8c7b9');
        page.horizontalAlign=1;
        if (this.pageCount>1) {
            this.button('PrevPage','◀ 上一页',0,0,1,true,()=>this.turn(-1));
            this.button('NextPage','下一页 ▶',0,0,1,true,()=>this.turn(1));
        }

        let selected: FieldMarker | undefined = detailed ? undefined : player;
        let cursor: Point | undefined, lastPoint: Point | undefined;
        const boundsCenter={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
        const pointAt=(marker?:FieldMarker)=>marker ? {x:marker.x+.5,y:marker.y+.5} : boundsCenter;
        let center=pointAt(player), zoomIndex=0;
        let canvas={width:1,height:1};
        let visible=bounds;
        const zoomBy=(direction:number,cycle=false)=>{
            if (this.root!==n) return;
            const next=cycle ? (zoomIndex+1)%surveyZoomLevels.length
                : Math.max(0,Math.min(surveyZoomLevels.length-1,zoomIndex+direction));
            if (next===zoomIndex) return;
            fitLeg=false;
            zoomIndex=next; this.sound('cursor'); draw();
        };
        graph.node.on(Node.EventType.MOUSE_WHEEL,(event: EventMouse)=>{
            const scroll=event.getScrollY();
            if (scroll) zoomBy(Math.sign(scroll));
            event.propagationStopped=true;
        });
        graph.node.on(Node.EventType.TOUCH_MOVE,(event: EventTouch)=>{
            if (zoomIndex===0) return;
            cursor=undefined; lastPoint=undefined; selected=undefined; fitLeg=false;
            const delta=event.getUIDelta(), scale=surveyScale(visible,canvas);
            center={x:visible.x+visible.width/2-delta.x/scale,y:visible.y+visible.height/2+delta.y/scale};
            draw(); list();
        });
        const locate=(mark?:FieldMarker)=>{
            cursor=undefined; lastPoint=undefined;
            selected=mark; center=pointAt(mark ?? player);
            showLeg=!!leg && (!mark || mark===destination || mark.role==='player');
            fitLeg=!!leg && mark===destination;
            zoomIndex=mark ? Math.max(zoomIndex,survey.atlas==='world' && detailed ? 2 : 1) : 0;
            draw(); list();
        };
        const actions:Array<{label:Label;name:string;select:()=>void}>=[];
        const control=(id:string,name:string,select:()=>void)=>{
            const label=this.label(n,id,name,0,0,1,1,17,this.theme.accent);
            label.horizontalAlign=1;
            label.overflow=Label.Overflow.SHRINK;
            const index=actions.length;
            label.node.on(Node.EventType.TOUCH_END,()=>{
                if (this.root!==n) return;
                if (id==='MapBrowse' && cursor) this.toggleMapCursor();
                else this.choose(this.options.length-actions.length+index);
            });
            actions.push({label,name,select});
        };
        control('MapOverview',detailed ? '全图' : '附近',()=>locate());
        if (player) control('MapLocateHero','定位自己',()=>locate(player));
        if (vehicles.length) control('MapLocateVehicle',vehicles.length>1 ? '切换战车' : '定位战车',()=>{
            const last=vehicles.findIndex(mark=>mark===selected);
            locate(vehicles[(last+1)%vehicles.length]);
        });
        control('MapBrowse','看图',()=>this.chart?.toggle());
        const toolCount=actions.length;
        if (tracking) control('MapTrack',tracking.label,()=>{
            tracking.active=!tracking.active;
            tracking.change(tracking.active);
            if (tracking.active && destination) locate(destination);
            else list();
        });
        const zoomOut=this.label(n,'MapZoomOut','−',0,0,1,1,24,this.theme.accent);
        const zoomIn=this.label(n,'MapZoomIn','＋',0,0,1,1,24,this.theme.accent);
        const zoomLevel=this.label(n,'MapZoomLevel','',0,0,1,1,16);
        for (const label of [zoomOut,zoomLevel,zoomIn]) label.horizontalAlign=1;
        zoomOut.node.on(Node.EventType.TOUCH_END,()=>zoomBy(-1));
        zoomIn.node.on(Node.EventType.TOUCH_END,()=>zoomBy(1));
        const terrainLabels=survey.key.map((item,i)=>{
            const label=this.label(n,'MapTerrainLegend'+i,item.name,0,0,1,1,14,'#c4d4c7');
            label.overflow=Label.Overflow.SHRINK;
            return label;
        });
        const terrainKey=this.node(n,'MapTerrainKey',0,0,1,1).addComponent(Graphics);
        const guidance=this.label(n,'MapControls','',0,0,1,1,14,'#c3cfc2');
        guidance.horizontalAlign=2;
        guidance.overflow=Label.Overflow.SHRINK;

        const previewSite = () => !zoomIndex && !selected && !cursor && survey.atlas!=='world';
        const draw=()=>{
            if (fitLeg && destination && leg) {
                const fit=routeFrame(bounds,canvas,leg.points,destination,leg.search);
                center=fit.center; zoomIndex=fit.zoomIndex;
            }
            listTitle.string=showLeg && leg ? leg.text : '地标目录 · 由近及远';
            const zoom=surveyZoomLevels[zoomIndex];
            if (cursor) center={x:cursor.x+.5,y:cursor.y+.5};
            visible=zoomSurveyWindow(bounds,center,zoom,canvas);
            if (zoomIndex) center={x:visible.x+visible.width/2,y:visible.y+visible.height/2};
            guidance.string=cursor ? '方向移动　Z 缩放　X 返回' : detailed ? '空格 / Start 看图' : '取得路签记录仪后可看全图';
            scope.string=cursor ? surveyReading(survey,cursor) : selected ? selected.name+'　('+selected.x+', '+selected.y+')' : zoomIndex ? '局部地图' :
                detailed ? '全图　'+map.width+' × '+map.height : '附近路线';
            if (showLeg && leg?.search && destination) {
                const point=cursor;
                if (point) {
                    if (leg.search.some(p=>p.x===point.x && p.y===point.y)) scope.string+='　猎区';
                } else if (!selected || selected===destination) {
                    scope.string=destination.name+'　橙点为'+(leg.mode==='drive' ? '驾车' : '步行')+'搜寻范围';
                }
            } else if (!cursor && selected===destination && leg?.dismountAt!==undefined) {
                const p=leg.points[leg.dismountAt];
                scope.string=(leg.dismountAt ? '在青框 ('+p.x+', '+p.y+') 按 V 下车' : '原地按 V 下车')+'　沿青线步行，'+leg.arrival;
            } else if (!cursor && selected===destination && destination && leg?.arrival && stop)
                scope.string=destination.name+'　站位 ('+stop.x+', '+stop.y+')'+(leg.points.length>1 ? '　'+leg.arrival : '');
            zoomLevel.string=zoom+'×';
            zoomOut.color=ink(zoomIndex>0 ? this.theme.accent : '#99a397');
            zoomIn.color=ink(zoomIndex<surveyZoomLevels.length-1 ? this.theme.accent : '#99a397');
            graph.clear();
            let last='', count=0;
            const highlight = previewSite() && this.focus<surveyPageSize
                ? sitesForPage[this.page*surveyPageSize+this.focus] : selected;
            paintRegionSurvey(survey,visible,highlight,(color,x,y,w,h)=>{
                if (color!==last || count>=128) {
                    if (count) graph.fill();
                    graph.fillColor=ink(color); last=color; count=0;
                }
                graph.rect(x-canvas.width/2,canvas.height/2-y-h,w,h); count++;
            },canvas,cursor,showLeg ? leg : undefined);
            if (count) graph.fill();
        };
        const list=()=>{
            const sites=sitesForPage.slice(this.page*surveyPageSize,(this.page+1)*surveyPageSize);
            this.options=sites.map(m=>({label:m.name,select:()=>locate(m)}));
            actions.forEach((action,j)=>{
                const index=sites.length+j;
                const browse=action.label.node.name==='MapBrowse';
                const name=cursor && browse ? '返回目录' :
                    action.label.node.name==='MapTrack' && tracking?.active ? '取消追踪' : action.name;
                action.label.string=((cursor ? browse : this.focus===index) ? '▶ ' : '')+name;
                this.options.push({label:name,select:action.select});
            });
            rows.forEach((row,i)=>{
                const mark=sites[i]; row.node.active=coords[i].node.active=!!mark;
                if (!mark) return;
                row.string=(!cursor && this.focus===i ? '▶ ' : (i+1)+' ')+mark.name;
                row.color=ink(mark.color);
                coords[i].string=mark.id.startsWith('hunt.') ? '猎区' : '('+mark.x+', '+mark.y+')';
            });
            page.string=this.pageCount>1 ? (this.page+1)+' / '+this.pageCount : '';
        };
        const place = (node: Node, x:number, y:number, w:number, h:number)=>{
            const {width,height}=this.card();
            node.setPosition(x+w/2-width/2,height/2-y-h/2);
            node.getComponent(UITransform)!.setContentSize(w,h);
        };
        const named = (name: string)=>n.children.find(node=>node.name===name);
        this.customLayout=()=>{
            const {width,height}=this.card(), pad=16, inner=width-2*pad;
            const stacked=width<780 && height>=530;
            const listWidth=stacked ? inner : Math.min(340,Math.round(inner*.32));
            const mapWidth=stacked ? inner : inner-listWidth-16;
            const mapTop=80;
            const mapHeight=Math.max(60,height-mapTop-(stacked ? 312 : 78));
            const toolsTop=mapTop+mapHeight+3;
            canvas={width:mapWidth,height:mapHeight};
            const trackWidth=tracking ? Math.min(164,Math.floor(width*.29)) : 0;
            place(named('PanelTitle')!,pad,5,width-125-trackWidth,40);
            if (tracking) place(named('MapTrack')!,width-112-trackWidth,5,trackWidth,40);
            place(named('FieldClose')!,width-103,5,91,40);
            place(scope.node,pad,55,mapWidth-44,25);
            place(north.node,pad+mapWidth-32,55,32,25);
            place(graph.node,pad,mapTop,mapWidth,mapHeight);
            const zoomWidth=Math.min(154,mapWidth*.38);
            const locationWidth=(mapWidth-zoomWidth)/toolCount;
            actions.slice(0,toolCount).forEach((action,i)=>place(action.label.node,pad+i*locationWidth,toolsTop,locationWidth,38));
            const zoomLeft=pad+mapWidth-zoomWidth, zoomPart=zoomWidth/3;
            place(zoomOut.node,zoomLeft,toolsTop,zoomPart,38);
            place(zoomLevel.node,zoomLeft+zoomPart,toolsTop,zoomPart,38);
            place(zoomIn.node,zoomLeft+2*zoomPart,toolsTop,zoomPart,38);
            const keyWidth=Math.min(mapWidth*.64,survey.key.length*75);
            place(terrainKey.node,pad,toolsTop+42,keyWidth,25);
            terrainKey.clear();
            const legendWidth=keyWidth/survey.key.length;
            survey.key.forEach((item,i)=>{
                const offset=i*legendWidth;
                terrainKey.fillColor=ink(item.color); terrainKey.rect(offset-keyWidth/2,-4,8,8); terrainKey.fill();
                place(terrainLabels[i].node,pad+offset+12,toolsTop+42,legendWidth-12,25);
            });
            place(guidance.node,pad+keyWidth+5,toolsTop+42,mapWidth-keyWidth-5,25);

            const listX=stacked ? pad : pad+mapWidth+16, listTop=stacked ? toolsTop+75 : 56;
            place(positions.node,listX,listTop,listWidth,42);
            place(listTitle.node,listX,listTop+42,listWidth,26);
            rows.forEach((row,i)=>{
                const y=listTop+68+i*29, coordWidth=Math.min(98,listWidth*.33);
                place(row.node,listX,y,listWidth-coordWidth-8,29);
                place(coords[i].node,listX+listWidth-coordWidth,y,coordWidth,29);
            });
            const pageTop=listTop+187;
            const prev=named('PrevPage'), next=named('NextPage');
            if (prev && next) {
                place(prev,listX,pageTop,92,32);
                place(next,listX+listWidth-86,pageTop,86,32);
            }
            place(page.node,listX+listWidth/2-24,pageTop,48,32);
            draw();
        };
        this.chart={
            scope:()=>cursor && graph.node,
            zoom:zoomBy,
            toggle:()=>{
                if (cursor) {
                    lastPoint=cursor; cursor=undefined;
                } else {
                    fitLeg=false;
                    cursor=surveyCursor(bounds,lastPoint ?? selected ?? (zoomIndex ? center : player ?? center));
                }
                draw();list();
            },
            shift:(dx,dy,repeat)=>{
                if (!cursor) return;
                const step=repeat ? Math.max(1,Math.round((dx ? visible.width : visible.height)/56)) : 1;
                const next=surveyCursor(bounds,{x:cursor.x+dx*step,y:cursor.y+dy*step});
                if (next.x===cursor.x && next.y===cursor.y) return;
                cursor=next;
                selected=undefined;
                this.sound('cursor');draw();
            },
        };
        this.redraw=this.focusChanged=()=>{
            list();
            if (previewSite()) draw();
        };
        this.customLayout();
        const siteIndex = destination ? sitesForPage.indexOf(destination) : -1;
        if (destination?.role==='vehicle') {
            this.focus=Math.min(surveyPageSize,sitesForPage.length)+actions.findIndex(action=>action.label.node.name==='MapLocateVehicle');
            locate(destination);
        } else if (siteIndex < 0) list();
        else {
            this.page = Math.floor(siteIndex/surveyPageSize);
            this.focus = siteIndex%surveyPageSize;
            locate(sitesForPage[siteIndex]);
        }
    }
}
