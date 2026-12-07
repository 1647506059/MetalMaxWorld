import { BlockInputEvents, Color, EditBox, Graphics, Label, Layers, Node, resources, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import type { EventMouse, EventTouch } from 'cc';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { InteractionLine, InteractionPresentation, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { FieldMarker } from '../shared/FieldGuide';
import type { MapView } from '../../content/definitions/V1Content';
import { buildRegionSurvey, hasRegionalSurvey, paintRegionSurvey, surveyHeading, surveyPageSize, surveyScale, surveyWindow, surveyZoomLevels, zoomSurveyWindow } from '../shared/RegionSurvey';
import { fieldInk, fieldText, paintFieldFrame, worldFieldTheme } from '../shared/FieldArt';
import type { FieldTheme } from '../shared/FieldArtTypes';
import type { CreatorViewport } from './CreatorViewport';

export interface FieldOption { label: string; detail?: string; enabled?: boolean; select(): void; }
export interface FieldMenuSelection { page: number; focus: number; }
type Greeting = Extract<InteractionLine, {kind:'speech'}>;
interface FieldNavigation { back?: () => void; columns?: 1 | 2; counter?: boolean; compactStatus?: boolean; selection?: FieldMenuSelection;
    greeting?: ReadonlyData<Greeting>; onHorizontal?: (by: number) => void; alternate?: FieldOption; }
const ink = (hex: string) => new Color().fromHEX(hex);
const PAGE_SIZE = 5;
interface InteractionView {
    frame: Graphics;
    portrait: Sprite;
    title: Label;
    body: Label;
    next: Label;
    back: Label;
    line?: ReadonlyData<InteractionLine>;
    frameTheme?: FieldTheme;
}
export class FieldPanel {
    private root: Node | null = null;
    private options: FieldOption[] = [];
    private onHorizontal?: (by: number) => void;
    private page = 0;
    private pageCount = 1;
    private redraw: (() => void) | null = null;
    private returnToMenu: (() => void) | null = null;
    private focus = 0;
    private columns = 1;
    private rows: Graphics[] = [];
    private counterLabels: Label[] = [];
    private paintCounterFocus: (() => void) | null = null;
    private focusChanged: (() => void) | null = null;
    private editing = false;
    private theme = worldFieldTheme;
    private interaction: { presentation: ReadonlyData<InteractionPresentation>; index: number; modal: boolean;
        done?: () => void; cancel?: () => void } | null = null;
    private interactionNode: Node | null = null;
    private interactionView?: InteractionView;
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
    private get messageBody(): Label | undefined { return this.interactionView?.body; }
    constructor(private parent: Node, private readonly onInteractionChange?: () => void) {}
    setTheme(theme: FieldTheme): void { this.theme = theme; }
    setMessageSpeed(speed: number): void {
        this.messageSpeed = speed;
        if (this.messageBody && !speed) this.messageBody.string = this.messageGlyphs.join('');
    }
    updateMessage(dt: number): void {
        const current = this.interaction;
        const view = this.interactionView;
        if (!current || !view || view.line !== current.presentation.lines[current.index] ||
            !this.messageSpeed || view.body.string === view.line.text) return;
        this.messageElapsed += dt;
        view.body.string = this.messageGlyphs.slice(0, Math.floor(this.messageElapsed * this.messageSpeed)).join('');
    }
    private beginMessage(): void {
        const current = this.interaction!;
        this.messageElapsed = 0;
        this.messageGlyphs = Array.from(current.presentation.lines[current.index].text);
    }
    setViewport(viewport: CreatorViewport): void {
        if (this.viewport === viewport) return;
        this.viewport = viewport;
        if (this.standardRedraw) this.standardRedraw();
        else if (this.root) {
            this.fitFrame(this.root);
            const graphics = this.root.getComponent(Graphics);
            if (graphics) this.paintFrame(graphics);
            this.customLayout?.();
        }
        if (this.interactionView) this.layoutInteraction(this.interactionView);
    }
    get active(): boolean { return !!this.root; }
    get showingStatus(): boolean { return !!this.root && this.compactStatus; }
    get enteringName(): boolean { return this.editing; }
    get surveying(): boolean { return this.focusChanged !== null; }
    get numberedSlots(): number { return this.columns === 2 ? 9 : PAGE_SIZE; }
    get atCounter(): boolean { return this.active && this.counterFrame; }
    get menuSelection(): FieldMenuSelection { return {page:this.page,focus:this.focus}; }
    get interactionActive(): boolean { return !!this.interaction; }
    get dialogueActive(): boolean { return !!this.interaction?.modal; }
    get interactionMap(): string | undefined { return this.interaction?.presentation.mapId; }
    showInteraction(presentation: ReadonlyData<InteractionPresentation>, done?: () => void): void {
        if (!presentation.lines.length) return;
        this.close();
        this.interaction = { presentation, index: 0, modal: presentation.lines.some(line => line.kind === 'speech'), done, cancel: done };
        this.renderInteraction();
        this.onInteractionChange?.();
    }
    afterInteraction(done: () => void, cancel?: () => void): void {
        if (this.interaction) Object.assign(this.interaction,{done,cancel});
    }
    cancelInteraction(): void {
        const cancel = this.interaction?.cancel;
        this.dismissInteraction(false);
        cancel?.();
    }
    advanceInteraction(): void {
        const current = this.interaction;
        if (!current) return;
        const line = current.presentation.lines[current.index];
        if (this.interactionView?.line !== line) return;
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
        if (this.interactionNode) { this.interactionNode.active = false; this.interactionNode.destroy(); this.interactionNode = null; }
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
    private renderInteraction(): void {
        const current = this.interaction!;
        const { lines } = current.presentation, line = lines[current.index];
        const visual = line.kind === 'speech' ? line.portraitKey : line.kind === 'inspect' ? line.imageKey : '';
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
            view.body.string = this.messageSpeed ? '' : line.text;
            view.next.string = index + 1 < lines.length ? `▼ 继续 ${index+1}/${lines.length}` : '确定 E';
            this.layoutInteraction(view);
            view.frame.node.active = true;
        };
        const frame = visual ? this.interactionFrame(visual) : null;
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
        const back = control('InteractionClose','返回 Esc',() => this.cancelInteraction());
        return this.interactionView = {frame,portrait,title,body,next,back};
    }
    private layoutInteraction(view: InteractionView): void {
        const {x,y,width,height} = this.dialogueRail();
        const g = view.frame;
        const place = (node: Node, px: number, py: number, w: number, h: number): void => {
            node.setPosition(px,py);
            node.getComponent(UITransform)!.setContentSize(w,h);
        };
        g.node.setPosition(x,y);
        const area = g.node.getComponent(UITransform)!;
        if (area.width !== width || area.height !== height || view.frameTheme !== this.theme) {
            area.setContentSize(width,height);
            view.frameTheme = this.theme;
            g.clear();
            paintFieldFrame(this.theme,{x:-width/2,y:-height/2,width,height},(color,x,y,w,h) => {
                g.fillColor = ink(color); g.rect(x,-y-h,w,h); g.fill();
            });
        }
        const imageSize = Math.min(82,height*.28);
        const image = view.portrait.spriteFrame;
        if (image) {
            const ratio = imageSize / Math.max(image.rect.width,image.rect.height);
            place(view.portrait.node,-width/2+imageSize/2+16,height/2-imageSize/2-16,image.rect.width*ratio,image.rect.height*ratio);
        }
        const left = -width/2+(image ? imageSize+32 : 18), right = width/2-16;
        place(view.title.node,(left+right)/2,height/2-36,right-left,42);
        const bodyTop = height/2-(image ? imageSize+31 : 70), bodyBottom = -height/2+58;
        place(view.body.node,0,(bodyTop+bodyBottom)/2,width-32,bodyTop-bodyBottom);
        place(view.next.node,-width/4,-height/2+28,width/2-16,38);
        place(view.back.node,width/4,-height/2+28,width/2-16,38);
    }
    close(): void {
        if (this.root) { this.root.active = false; this.root.destroy(); this.root = null; }
        this.options = []; this.rows = []; this.counterLabels = []; this.paintCounterFocus = null;
        this.redraw = null; this.standardRedraw = null; this.customLayout = null; this.mapFrame = false;
        this.returnToMenu = null; this.focusChanged = null; this.editing = false; this.columns = 1; this.onHorizontal = undefined;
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
        if (this.editing) return {width:Math.min(560,viewport?.map.width ?? 560),height:284};
        if (this.mapFrame) {
            if (!viewport) return {width:1120,height:630};
            const {width,height} = viewport.map;
            return {width,height:width<780 ? Math.min(height,width+340) : height};
        }
        if (this.counterFrame) return this.dialogueRail();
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
    private frame(title: string, back?: () => void, adaptive = false, counter = false, compactStatus = false, kind?: 'map' | 'entry'): Node {
        this.close();
        this.returnToMenu = back || null;
        this.adaptiveFrame = adaptive;
        this.counterFrame = counter;
        this.compactStatus = compactStatus;
        const map = this.mapFrame = kind === 'map';
        this.editing = kind === 'entry';
        const n = this.root = this.node(this.parent,'FieldPanel',0,0,1280,720);
        n.addComponent(BlockInputEvents);
        this.fitFrame(n); this.paintFrame(n.addComponent(Graphics));
        const { width,height } = this.card();
        const titleY = height/2-(map ? 25 : counter ? 24 : 38);
        this.label(n,'PanelTitle',title,-55,titleY,width-156,40,23).overflow = Label.Overflow.SHRINK;
        this.button('FieldClose',back || map ? '返回 Esc' : counter ? '离开 Esc' : '关闭  X',width/2-57,titleY,91,true,() => this.back());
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
        paintFieldFrame(this.theme,{x:-card.width/2,y:-card.height/2,width:card.width,height:card.height},(color,x,y,w,h) => {
            g.fillColor = ink(color); g.rect(x,-y-h,w,h); g.fill();
        });
        g.fillColor = ink(this.theme.line); g.rect(-card.width/2+4,card.height/2-(this.mapFrame ? 52 : this.counterFrame ? 47 : 73),card.width-8,2); g.fill();
    }
    show(title: string, body: string, options: FieldOption[] = [], keepPage = false, notice = '', navigation: FieldNavigation = {}): void {
        if (navigation.counter) { this.showCounter(title,body,options,keepPage,notice,navigation); return; }
        if (!keepPage) { this.page = 0; this.focus = 0; }
        const n = this.frame(title, navigation.back, true, false, navigation.compactStatus);
        this.onHorizontal = navigation.onHorizontal;
        this.columns = navigation.columns || 1;
        const slots = this.numberedSlots, grid = this.columns === 2;
        const { width,height } = this.card();
        const compact = this.reflowing;
        const contentWidth = width-48;
        const footer = -height/2+67;
        const listStep = compact ? Math.min(53,Math.max(39,(height-332)/4)) : 45;
        const listY = compact ? height/2-215 : 18;
        this.pageCount = Math.max(1, Math.ceil(options.length / slots)); this.page = Math.min(this.page,this.pageCount-1);
        const bodyLabel = this.label(n,'PanelBody',body,0,options.length ? height/2-148 : 2,contentWidth,
            options.length ? 142 : height-163,compact ? 20 : options.length ? 18 : 20);
        bodyLabel.verticalAlign = options.length ? 0 : 1;
        bodyLabel.enableWrapText = true; bodyLabel.overflow = Label.Overflow.SHRINK;
        this.options = options.slice(this.page*slots,(this.page+1)*slots);
        this.focus = Math.min(this.focus,Math.max(0,this.options.length-1));
        if (this.columns === 2 && this.options[this.focus]?.enabled === false) {
            this.focus = Math.max(0, this.options.findIndex(option => option.enabled !== false));
        }
        this.options.forEach((o,i) => {
            const y = listY-Math.floor(i/this.columns)*listStep;
            const rowWidth = grid ? contentWidth/2-5 : contentWidth;
            const x = grid ? (i%2 === 0 ? -(rowWidth+10)/2 : (rowWidth+10)/2) : 0;
            const rowHeight = compact ? listStep-3 : 44;
            const row = this.node(n,'FieldRow'+i,x,y,rowWidth,rowHeight);
            this.rows.push(row.addComponent(Graphics));
            const action = () => { if (this.root === n) this.choose(i); };
            row.on(Node.EventType.TOUCH_END,action);
            const stacked = compact && grid;
            const labelWidth = stacked ? rowWidth-22 : rowWidth*(grid ? .35 : .44);
            const rowLeft = x-rowWidth/2+12;
            const option = this.label(n,'FieldOption'+i,(i+1)+'　'+o.label,rowLeft+labelWidth/2,stacked ? y+10 : y,
                labelWidth,stacked ? 24 : rowHeight-2,compact ? 20 : 18,o.enabled === false ? '#b5bdb0' : this.theme.accent);
            const detailWidth = stacked ? labelWidth : rowWidth-labelWidth-25;
            const detail = this.label(n,'FieldDetail'+i,o.detail || '',rowLeft+(stacked ? 0 : labelWidth)+detailWidth/2,stacked ? y-13 : y,
                detailWidth,stacked ? 20 : rowHeight-2,compact ? 18 : 16,'#c3cfc2');
            option.enableWrapText = !stacked;
            detail.enableWrapText = !stacked;
            option.overflow = detail.overflow = Label.Overflow.SHRINK;
            detail.lineHeight = 21;
            option.node.on(Node.EventType.TOUCH_END,action);
            detail.node.on(Node.EventType.TOUCH_END,action);
        });
        this.paintFocus();
        if (!options.length) this.button('FieldContinue',navigation.back ? '返回　E / Esc' : navigation.compactStatus ? '关闭　E / Esc' : '继续　E',-width/2+136,footer-9,180,true,() => this.back());
        else this.label(n,'FieldHelp',notice || `${grid ? '方向键' : '↑↓'} 选择　E / Enter 确认　1–${slots} 直选`,0,footer,contentWidth,26,compact ? 18 : 15,notice ? this.theme.accent : '#bdc8bc').overflow = Label.Overflow.SHRINK;
        if (this.pageCount > 1) {
            this.button('PrevPage','← 上一页',-width/2+132,footer-36,164,this.page>0,() => this.turn(-1));
            this.label(n,'Page',(this.page+1)+' / '+this.pageCount,0,footer-36,90,32,16);
            this.button('NextPage','下一页 →',width/2-126,footer-36,148,this.page+1<this.pageCount,() => this.turn(1));
        }
        if (navigation.alternate) this.button('AlternateReading',navigation.alternate.label,0,height/2-98,150,true,navigation.alternate.select);
        this.redraw = () => this.show(title,body,options,true,notice,navigation);
        this.standardRedraw = this.redraw;
    }
    private showCounter(title: string, body: string, options: FieldOption[], keepPage: boolean, notice: string,
        navigation: FieldNavigation): void {
        if (!keepPage) { this.page = navigation.selection?.page ?? 0; this.focus = navigation.selection?.focus ?? 0; }
        const n = this.frame(title,navigation.back,true,true);
        const {width,height} = this.card(), top = height/2;
        const wide = width >= 440;
        const menuWidth = wide ? Math.round(width*.47) : width-24;
        const left = -width/2+12, menuX = left+menuWidth/2;
        const infoWidth = wide ? width-menuWidth-38 : menuWidth;
        const infoX = wide ? left+menuWidth+14+infoWidth/2 : 0;
        const greeting = navigation.greeting;
        const bodyHeight = wide ? (greeting ? height-105 : 98) : Math.min(greeting ? 186 : 138,Math.floor(height*(greeting ? .35 : .29)));
        const menuTop = top-(wide ? 55 : 56+bodyHeight);
        const rowHeight = Math.min(39,Math.floor((menuTop+top-(wide ? 46 : 96))/PAGE_SIZE));
        this.pageCount = Math.max(1,Math.ceil(options.length/PAGE_SIZE));
        this.page = Math.min(this.page,this.pageCount-1);
        this.options = options.slice(this.page*PAGE_SIZE,(this.page+1)*PAGE_SIZE);
        this.focus = Math.min(this.focus,Math.max(0,this.options.length-1));
        if (greeting?.portraitKey) {
            const sprite = this.node(n,'CounterPortrait',infoX-infoWidth/2+24,top-78,48,48).addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            void Promise.resolve(this.interactionFrame(greeting.portraitKey)).then(frame => {
                if (this.root !== n || !frame) return;
                const ratio = 48/Math.max(frame.rect.width,frame.rect.height);
                sprite.node.getComponent(UITransform)!.setContentSize(frame.rect.width*ratio,frame.rect.height*ratio);
                sprite.spriteFrame = frame;
            });
            this.label(n,'CounterSpeaker',greeting.speakerName,infoX+26,top-78,infoWidth-54,34,18,this.theme.accent).overflow = Label.Overflow.SHRINK;
        }
        const portraitHeight = greeting?.portraitKey ? 52 : 0;
        const text = [greeting?.text,body,notice].filter(Boolean).join('\n');
        const readout = this.label(n,'PanelBody',text,infoX,top-55-(bodyHeight+portraitHeight)/2,infoWidth,bodyHeight-portraitHeight,17);
        readout.verticalAlign = 0; readout.enableWrapText = true; readout.overflow = Label.Overflow.SHRINK;
        this.options.forEach((option,i) => {
            const y = menuTop-(i+.5)*rowHeight;
            const row = this.node(n,'FieldRow'+i,menuX,y,menuWidth,rowHeight-2);
            this.rows.push(row.addComponent(Graphics));
            const action = () => { if (this.root === n) this.choose(i); };
            row.on(Node.EventType.TOUCH_END,action);
            const label = this.label(n,'FieldOption'+i,option.label,menuX+4,y,menuWidth-22,rowHeight-3,18,
                option.enabled === false ? '#b5bdb0' : this.theme.accent);
            label.overflow = Label.Overflow.SHRINK; label.node.on(Node.EventType.TOUCH_END,action);
            this.counterLabels.push(label);
        });
        const detailY = wide ? -top+60 : Math.max(-top+65,menuTop-this.options.length*rowHeight-39);
        const detail = this.label(n,'CounterDetail','',infoX,detailY,infoWidth,61,16,'#c3cfc2');
        detail.enableWrapText = true; detail.overflow = Label.Overflow.SHRINK;
        this.paintCounterFocus = () => { detail.string = this.options[this.focus]?.detail ?? ''; };
        this.paintFocus();
        if (!options.length) this.button('FieldContinue','返回　E / Esc',menuX,-top+28,menuWidth,true,() => this.back());
        else if (this.pageCount <= 1) this.label(n,'FieldHelp','↑↓ 选择　E 确认　Esc 返回',menuX,-top+20,menuWidth,26,14);
        else {
            this.button('PrevPage','← 上一页',left+43,-top+20,86,this.page>0,() => this.turn(-1));
            this.label(n,'Page',`${this.page+1} / ${this.pageCount}`,menuX,-top+20,52,25,14);
            this.button('NextPage','下一页 →',left+menuWidth-43,-top+20,86,this.page+1<this.pageCount,() => this.turn(1));
        }
        this.standardRedraw = this.redraw = () => this.showCounter(title,body,options,true,notice,navigation);
    }
    private paintFocus(): void {
        this.rows.forEach((g,i) => {
            g.clear();
            g.fillColor = ink(i === this.focus ? this.theme.line : fieldInk);
            const {width,height} = g.node.getComponent(UITransform)!;
            g.rect(-width/2,-height/2+1,width,height-2); g.fill();
            if (i === this.focus) { g.fillColor = ink(this.theme.accent); g.rect(-width/2,-height/2+1,4,height-2); g.fill(); }
        });
        this.counterLabels.forEach((label,index) => {
            label.string = (index === this.focus ? '▶ ' : '　 ') + this.options[index].label;
        });
        this.paintCounterFocus?.();
        this.focusChanged?.();
    }
    moveFocus(by: number): void {
        if (!this.options.length) return;
        if (this.columns === 2) {
            const column = this.focus % 2, count = Math.ceil((this.options.length-column)/2);
            for (let step = 1; step < count; step++) {
                const next = ((Math.floor(this.focus/2)+by*step+count)%count)*2+column;
                if (this.options[next].enabled !== false) { this.focus = next; break; }
            }
            this.paintFocus(); return;
        }
        this.focus = (this.focus+by*this.columns+this.options.length)%this.options.length; this.paintFocus();
    }
    horizontal(by: number): void {
        if (this.onHorizontal) { this.onHorizontal(by); return; }
        if (this.columns === 1) { this.turn(by); return; }
        const next = this.focus - this.focus % 2 + (by > 0 ? 1 : 0);
        if (this.options[next] && this.options[next].enabled !== false) { this.focus = next; this.paintFocus(); }
    }
    choose(index: number): void {
        const option = this.options[index];
        if (!option) return;
        this.focus = index; this.paintFocus();
        if (option.enabled !== false) option.select();
    }
    confirm(): void {
        if (this.options.length) this.choose(this.focus);
        else this.back();
    }
    back(): void {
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
    turn(by: number): void {
        if (!this.redraw) return;
        const target = Math.max(0,Math.min(this.pageCount-1,this.page+by));
        if (target !== this.page) { this.page = target; this.focus = 0; this.redraw(); }
    }
    rename(current: string, submit: (name: string) => void | string, restore?: () => void): void {
        this.editText(current,submit,{maxLength:16,title:'为战车命名',guidance:'点选输入框，输入 1 至 8 个字后确认。',
            placeholder:'输入车名',confirmLabel:'确认车名',inputName:'VehicleNameInput'},restore);
    }
    namePlayer(submit: (name: string) => void | string, restore: () => void): void {
        this.editText('',submit,{maxLength:16,title:'输入主角名字',guidance:'输入 1 至 8 个字后确认。',
            placeholder:'输入名字',confirmLabel:'开始游戏',inputName:'PlayerNameInput'},restore);
    }
    goldGoal(current: number | undefined, submit: (value: string) => void | string): void {
        this.editText(current?.toString() ?? '',submit,{maxLength:6,title:'设定金币目标',guidance:'输入 1 至 999999 G 的目标。',
            placeholder:'输入金额',confirmLabel:'确认目标',inputName:'GoldGoalInput'});
    }
    private editText(current: string, submit: (value: string) => void | string, {maxLength,title,guidance,placeholder,confirmLabel,inputName}: {
        maxLength: number; title: string; guidance: string; placeholder: string; confirmLabel: string; inputName: string;
    }, restore?: () => void): void {
        const back = restore ?? this.menuBookmark(), n = this.frame(title,back,false,false,false,'entry');
        const hint = this.label(n,'RenameHint',guidance,0,46,1,32,18);
        hint.overflow = Label.Overflow.SHRINK;
        const plate = this.node(n,'InputBorder',0,0,1,52).addComponent(Graphics);
        const input = this.node(n,inputName,0,0,1,52);
        // EditBox creates the native input in preload, so set its mode and labels before activation.
        input.active = false;
        const text = this.label(input,'TEXT_LABEL',current,0,0,1,52,22);
        const prompt = this.label(input,'PLACEHOLDER_LABEL',placeholder,0,0,1,52,20,'#abb6a6');
        text.node.getComponent(UITransform)!.setAnchorPoint(0,1);
        prompt.node.getComponent(UITransform)!.setAnchorPoint(0,1);
        const box = input.addComponent(EditBox);
        box.textLabel = text;
        box.placeholderLabel = prompt;
        box.inputMode = EditBox.InputMode.SINGLE_LINE;
        box.returnType = EditBox.KeyboardReturnType.DONE;
        box.maxLength = maxLength;
        box.string = current;
        this.customLayout = () => {
            const width = this.card().width-48;
            hint.node.getComponent(UITransform)!.setContentSize(width,32);
            input.getComponent(UITransform)!.setContentSize(width-24,52);
            plate.clear();
            plate.fillColor = ink(this.theme.line);
            plate.rect(-width/2,-26,width,52); plate.fill();
            plate.fillColor = ink('#14201a');
            plate.rect(1-width/2,-25,width-2,50); plate.fill();
        };
        this.customLayout();
        input.active = true;
        const confirm = () => {
            if (this.root !== n) return;
            const error = submit(box.string);
            if (error) hint.string = error;
        };
        box.node.on(EditBox.EventType.EDITING_RETURN,confirm);
        box.node.on(EditBox.EventType.TEXT_CHANGED,()=>{hint.string = guidance;});
        const confirmPlate = this.node(n,'ConfirmNamePlate',-66,-76,132,40).addComponent(Graphics);
        confirmPlate.fillColor = ink(this.theme.line);
        confirmPlate.rect(-66,-20,132,40); confirmPlate.fill();
        confirmPlate.fillColor = ink(this.theme.panel);
        confirmPlate.rect(-65,-19,130,38); confirmPlate.fill();
        this.button('ConfirmName',confirmLabel,-66,-76,132,true,confirm).horizontalAlign = 1;
        this.button('FieldBack','取消',66,-76,96,true,back);
    }
    map(map:MapDefinition, s:ReadonlyData<Snapshot>, view:MapView, back?:()=>void):void {
        const survey=buildRegionSurvey(map,s,view);
        const player=survey.markers.find(m=>m.role==='player'), vehicle=survey.markers.find(m=>m.role==='vehicle');
        const detailed=view.atlas!=='world' || hasRegionalSurvey(s);
        const bounds=detailed ? survey.bounds : surveyWindow(survey,player);
        const nearby=(point: {x:number;y:number})=>point.x>=bounds.x && point.y>=bounds.y &&
            point.x<bounds.x+bounds.width && point.y<bounds.y+bounds.height;
        const sitesForPage=survey.sites.filter(nearby);
        const n=this.frame(map.title+'　'+(detailed ? surveyHeading(view.atlas) : '附近路线'),back,false,false,false,'map');
        this.page=0; this.focus=0; this.pageCount=Math.max(1,Math.ceil(sitesForPage.length/surveyPageSize));
        const graph=this.node(n,'MapSurvey',0,0,1,1).addComponent(Graphics);
        const scope=this.label(n,'MapScope','',0,0,1,1,17,'#e1c78d');
        const north=this.label(n,'MapNorth','↑ 北',0,0,1,1,16,'#c4d4c7');
        const positions=this.label(n,'MapLegend',survey.positionText,0,0,1,1,16);
        const listTitle=this.label(n,'MapListTitle','地标目录 · 由近及远',0,0,1,1,16,'#ddc48b');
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
        const boundsCenter={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
        const pointAt=(marker?:FieldMarker)=>marker ? {x:marker.x+.5,y:marker.y+.5} : boundsCenter;
        let center=pointAt(player), zoomIndex=0;
        let canvas={width:1,height:1};
        let visible=bounds;
        const zoomBy=(direction: number)=>{
            const next=Math.max(0,Math.min(surveyZoomLevels.length-1,zoomIndex+direction));
            if (next===zoomIndex) return;
            zoomIndex=next; draw();
        };
        graph.node.on(Node.EventType.MOUSE_WHEEL,(event: EventMouse)=>{
            const scroll=event.getScrollY();
            if (scroll) zoomBy(Math.sign(scroll));
            event.propagationStopped=true;
        });
        graph.node.on(Node.EventType.TOUCH_MOVE,(event: EventTouch)=>{
            if (zoomIndex===0) return;
            const delta=event.getUIDelta(), scale=surveyScale(visible,canvas);
            center={x:visible.x+visible.width/2-delta.x/scale,y:visible.y+visible.height/2+delta.y/scale};
            draw();
        });
        const locate=(mark?:FieldMarker)=>{
            selected=mark; center=pointAt(mark ?? player);
            zoomIndex=mark ? Math.max(zoomIndex,view.atlas==='world' && detailed ? 2 : 1) : 0;
            draw(); list();
        };
        const actions:Array<{label:Label;mark?:FieldMarker;name:string}>=[];
        const control=(id:string,name:string,mark?:FieldMarker)=>{
            const label=this.label(n,id,name,0,0,1,1,17,this.theme.accent);
            label.horizontalAlign=1;
            label.overflow=Label.Overflow.SHRINK;
            label.node.on(Node.EventType.TOUCH_END,()=>{ if (this.root===n) locate(mark); });
            actions.push({label,mark,name});
        };
        control('MapOverview',detailed ? '全图' : '附近');
        if (player) control('MapLocateHero','定位自己',player);
        if (vehicle && nearby(vehicle)) control('MapLocateVehicle','定位战车',vehicle);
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
        const guidance=this.label(n,'MapControls',detailed ? '拖动查看 · 滚轮缩放' : '取得路签记录仪后可看全图',0,0,1,1,14,'#c3cfc2');
        guidance.horizontalAlign=2;
        guidance.overflow=Label.Overflow.SHRINK;

        const draw=()=>{
            const zoom=surveyZoomLevels[zoomIndex];
            visible=zoomSurveyWindow(bounds,center,zoom,canvas);
            if (zoomIndex) center={x:visible.x+visible.width/2,y:visible.y+visible.height/2};
            scope.string=selected ? selected.name+'　('+selected.x+', '+selected.y+')' : zoomIndex ? '局部地图' :
                detailed ? '全图　'+map.width+' × '+map.height : '附近路线';
            zoomLevel.string=zoom+'×';
            zoomOut.color=ink(zoomIndex>0 ? this.theme.accent : '#99a397');
            zoomIn.color=ink(zoomIndex<surveyZoomLevels.length-1 ? this.theme.accent : '#99a397');
            graph.clear();
            let last='', count=0;
            paintRegionSurvey(survey,visible,selected,(color,x,y,w,h)=>{
                if (color!==last || count>=128) {
                    if (count) graph.fill();
                    graph.fillColor=ink(color); last=color; count=0;
                }
                graph.rect(x-canvas.width/2,canvas.height/2-y-h,w,h); count++;
            },canvas);
            if (count) graph.fill();
        };
        const list=()=>{
            const sites=sitesForPage.slice(this.page*surveyPageSize,(this.page+1)*surveyPageSize);
            this.options=sites.map(m=>({label:m.name,select:()=>locate(m)}));
            actions.forEach((action,j)=>{
                const index=sites.length+j;
                action.label.string=(this.focus===index ? '▶ ' : '')+action.name;
                this.options.push({label:action.name,select:()=>locate(action.mark)});
            });
            rows.forEach((row,i)=>{
                const mark=sites[i]; row.node.active=coords[i].node.active=!!mark;
                if (!mark) return;
                row.string=(this.focus===i ? '▶ ' : (i+1)+' ')+mark.name;
                row.color=ink(mark.color); coords[i].string='('+mark.x+', '+mark.y+')';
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
            place(named('PanelTitle')!,pad,5,width-125,40);
            place(named('FieldClose')!,width-103,5,91,40);
            place(scope.node,pad,55,mapWidth-44,25);
            place(north.node,pad+mapWidth-32,55,32,25);
            place(graph.node,pad,mapTop,mapWidth,mapHeight);
            const zoomWidth=Math.min(154,mapWidth*.38);
            const locationWidth=(mapWidth-zoomWidth)/actions.length;
            actions.forEach((action,i)=>place(action.label.node,pad+i*locationWidth,toolsTop,locationWidth,38));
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
                place(row.node,listX,y,listWidth-coordWidth,29);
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
        this.redraw=list; this.focusChanged=list; this.customLayout(); list();
    }
}
