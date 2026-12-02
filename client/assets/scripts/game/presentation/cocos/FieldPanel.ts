import { BlockInputEvents, Color, EditBox, Graphics, Label, Layers, Node, UITransform } from 'cc';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { FieldMarker } from '../shared/FieldGuide';
import type { MapView } from '../../content/definitions/V1Content';
import { buildRegionSurvey, paintRegionSurvey, surveyCanvas, surveyHeading, surveyPageSize, surveyWindow } from '../shared/RegionSurvey';
import { fieldInk, fieldText, paintFieldFrame, worldFieldTheme } from '../shared/FieldArt';
import type { FieldTheme } from '../shared/FieldArtTypes';

export interface FieldOption { label: string; detail?: string; enabled?: boolean; select(): void; }
const ink = (hex: string) => new Color().fromHEX(hex);
const PAGE_SIZE = 5;
export class FieldPanel {
    private root: Node | null = null;
    private options: FieldOption[] = [];
    private page = 0;
    private pageCount = 1;
    private redraw: (() => void) | null = null;
    private returnToMenu: (() => void) | null = null;
    private focus = 0;
    private rows: Graphics[] = [];
    private focusChanged: (() => void) | null = null;
    private editing = false;
    private theme = worldFieldTheme;
    constructor(private parent: Node) {}
    setTheme(theme: FieldTheme): void { this.theme = theme; }
    get active(): boolean { return !!this.root; }
    get enteringName(): boolean { return this.editing; }
    get surveying(): boolean { return this.focusChanged !== null; }
    close(): void {
        if (this.root) { this.root.active = false; this.root.destroy(); this.root = null; }
        this.options = []; this.rows = []; this.redraw = null; this.returnToMenu = null; this.focusChanged = null; this.editing = false;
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
    private button(name: string, value: string, x: number, y: number, w: number, enabled: boolean, click: () => void): void {
        const owner = this.root!;
        const l = this.label(owner,name,value,x,y,w,40,18,enabled ? this.theme.accent : '#99a397');
        l.node.on(Node.EventType.TOUCH_END, () => { if (enabled && this.root === owner) click(); });
    }
    private frame(title: string): Node {
        this.close();
        const n = this.root = this.node(this.parent,'FieldPanel',0,0,1280,720);
        n.addComponent(BlockInputEvents);
        const g = n.addComponent(Graphics);
        g.fillColor = new Color(8,16,17,160); g.rect(-640,-360,1280,720); g.fill();
        paintFieldFrame(this.theme,{x:-486,y:-264,width:972,height:528},(color,x,y,w,h) => {
            g.fillColor = ink(color); g.rect(x,-y-h,w,h); g.fill();
        });
        g.fillColor = ink(this.theme.line); g.rect(-482,191,964,2); g.fill();
        this.label(n,'PanelTitle',title,-75,226,746,40,23);
        this.button('FieldClose','关闭  X',402,226,108,true,() => this.close());
        return n;
    }
    show(title: string, body: string, options: FieldOption[] = [], keepPage = false, notice = ''): void {
        if (!keepPage) { this.page = 0; this.focus = 0; }
        const n = this.frame(title);
        this.pageCount = Math.max(1, Math.ceil(options.length / PAGE_SIZE)); this.page = Math.min(this.page,this.pageCount-1);
        const bodyLabel = this.label(n,'PanelBody',body,0,options.length ? 116 : 2,892,options.length ? 142 : 365,options.length ? 18 : 20);
        bodyLabel.verticalAlign = options.length ? 0 : 1;
        this.options = options.slice(this.page*PAGE_SIZE,(this.page+1)*PAGE_SIZE);
        this.focus = Math.min(this.focus,Math.max(0,this.options.length-1));
        this.options.forEach((o,i) => {
            const y = 18-i*45, row = this.node(n,'FieldRow'+i,0,y,902,44);
            this.rows.push(row.addComponent(Graphics));
            const action = () => { if (this.root === n) this.choose(i); };
            row.on(Node.EventType.TOUCH_END,action);
            const option = this.label(n,'FieldOption'+i,(i+1)+'　'+o.label,-273,y,328,42,18,o.enabled === false ? '#b5bdb0' : this.theme.accent);
            const detail = this.label(n,'FieldDetail'+i,o.detail || '',174,y,545,44,16,'#c3cfc2');
            detail.lineHeight = 21;
            option.node.on(Node.EventType.TOUCH_END,action);
            detail.node.on(Node.EventType.TOUCH_END,action);
        });
        this.paintFocus();
        if (!options.length) this.button('FieldContinue','继续　E',-350,-206,180,true,() => this.close());
        else this.label(n,'FieldHelp',notice || '↑↓ 选择　E / Enter 确认　1–5 直选',0,-197,890,26,15,notice ? this.theme.accent : '#bdc8bc');
        if (this.pageCount > 1) {
            this.button('PrevPage','← 上一页',-354,-233,164,this.page>0,() => this.turn(-1));
            this.label(n,'Page',(this.page+1)+' / '+this.pageCount,0,-233,90,32,16);
            this.button('NextPage','下一页 →',360,-233,148,this.page+1<this.pageCount,() => this.turn(1));
        }
        this.redraw = () => this.show(title,body,options,true,notice);
    }
    private paintFocus(): void {
        this.rows.forEach((g,i) => {
            g.clear();
            g.fillColor = ink(i === this.focus ? this.theme.line : fieldInk);
            g.rect(-451,-21,902,42); g.fill();
            if (i === this.focus) { g.fillColor = ink(this.theme.accent); g.rect(-451,-21,4,42); g.fill(); }
        });
        this.focusChanged?.();
    }
    moveFocus(by: number): void {
        if (!this.options.length) return;
        this.focus = (this.focus+by+this.options.length)%this.options.length; this.paintFocus();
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
    private menuBookmark(): () => void {
        const redraw = this.redraw, page = this.page, focus = this.focus;
        return () => {
            if (!redraw) { this.close(); return; }
            this.page = page; this.focus = focus; redraw();
        };
    }
    showBag(body: string): void {
        const back = this.menuBookmark(), n = this.frame('随身背包');
        this.returnToMenu = back;
        this.label(n,'PanelBody',body,0,0,892,350,20);
        this.button('FieldContinue','返回整备　E / Esc',-299,-206,300,true,back);
    }
    turn(by: number): void {
        if (!this.redraw) return;
        const target = Math.max(0,Math.min(this.pageCount-1,this.page+by));
        if (target !== this.page) { this.page = target; this.focus = 0; this.redraw(); }
    }
    rename(current: string, submit: (name: string) => void | string): void {
        const back = this.menuBookmark(), n = this.frame('为战车命名');
        this.returnToMenu = back; this.editing = true;
        const hint = this.label(n,'RenameHint','点选输入框，输入 1 至 8 个字后确认。',0,140,890,60,18);
        const box = this.node(n,'VehicleNameInput',0,56,580,58).addComponent(EditBox);
        box.textLabel = this.label(box.node,'Text',current,0,0,560,56,22);
        box.placeholderLabel = this.label(box.node,'Placeholder','输入车名',0,0,560,56,20);
        box.maxLength = 16; box.string = current;
        const confirm = () => {
            if (this.root !== n) return;
            const error = submit(box.string);
            if (error) hint.string = error;
        };
        box.node.on(EditBox.EventType.EDITING_RETURN,confirm);
        this.button('ConfirmName','确认车名',0,-50,140,true,confirm);
        this.button('FieldBack','返回整备　Esc',-324,-206,244,true,back);
    }
    map(map:MapDefinition, s:ReadonlyData<Snapshot>, view:MapView):void {
        const survey=buildRegionSurvey(map,s,view);
        const n=this.frame(map.title+'　'+surveyHeading(view.atlas));
        this.page=0; this.focus=0; this.pageCount=Math.max(1,Math.ceil(survey.sites.length/surveyPageSize));
        const graph=this.node(n,'MapSurvey',-175,-9,surveyCanvas.width,surveyCanvas.height).addComponent(Graphics);
        const scope=this.label(n,'MapScope','',-200,173,488,29,16,'#e1c78d');
        this.label(n,'MapNorth','↑ 北',65,173,54,29,16,'#c4d4c7');
        this.label(n,'MapLegend',survey.positionText,278,135,320,76,17);
        this.label(n,'MapListTitle','地标目录 · 由近及远',278,76,320,30,17,'#ddc48b');
        const rows: Array<Label> = [], coords:Array<Label> = [];
        for (let i=0; i<surveyPageSize; i++) {
            const y=35-i*41;
            const row=this.label(n,'MapSite'+i,'',215,y,202,39,17);
            const pos=this.label(n,'MapCoordinates'+i,'',377,y,112,39,15,'#b8c7b9');
            row.node.on(Node.EventType.TOUCH_END,()=>{if (this.root===n) this.choose(i);});
            pos.node.on(Node.EventType.TOUCH_END,()=>{if (this.root===n) this.choose(i);});
            rows.push(row); coords.push(pos);
        }
        const page=this.label(n,'MapPage','',287,-151,68,30,15,'#b8c7b9');
        if (this.pageCount>1) {
            this.button('PrevPage','◀ 上一页',179,-151,126,true,()=>this.turn(-1));
            this.button('NextPage','下一页 ▶',393,-151,126,true,()=>this.turn(1));
        }
        const player=survey.markers.find(m=>m.role==='player'), vehicle=survey.markers.find(m=>m.role==='vehicle');
        let selected:FieldMarker|undefined;
        const locate=(mark?:FieldMarker)=>{ selected=mark; draw(); list(); };
        const actions:Array<{label:Label;mark?:FieldMarker;name:string}>=[];
        const control=(id:string,name:string,x:number,w:number,mark?:FieldMarker)=>{
            const label=this.label(n,id,name,x,-202,w,40,17,'#ffdc91');
            label.node.on(Node.EventType.TOUCH_END,()=>{ if (this.root===n) locate(mark); });
            actions.push({label,mark,name});
        };
        control('MapOverview','全图',-397,96);
        if (player) control('MapLocateHero','定位自己',-260,140,player);
        if (vehicle) control('MapLocateVehicle','定位战车',-95,145,vehicle);
        this.label(n,'MapControls','↑↓ 选择　E 定位　←→ 翻页',280,-202,322,31,15,'#c3cfc2');
        this.label(n,'MapPinKey','青绿 · 出口　红色 · 强敌',280,-231,322,28,15,'#c3cfc2');

        const key=this.node(n,'MapTerrainKey',0,-231,915,25).addComponent(Graphics);
        let keyX=-443;
        for (const item of survey.key) {
            key.fillColor=ink(item.color); key.rect(keyX,-5,10,10); key.fill(); keyX+=18;
            const w=item.name.length*16+8;
            this.label(n,'MapKey'+keyX,item.name,keyX+w/2,-231,w,28,15,'#c4d4c7'); keyX+=w+12;
        }
        const draw=()=>{
            scope.string=selected ? selected.name+'　('+selected.x+', '+selected.y+')' : '全图　'+map.width+' × '+map.height;
            graph.clear();
            let last='', count=0;
            paintRegionSurvey(survey,surveyWindow(survey,selected),selected,(color,x,y,w,h)=>{
                if (color!==last || count>=128) {
                    if (count) graph.fill();
                    graph.fillColor=ink(color); last=color; count=0;
                }
                graph.rect(x-surveyCanvas.width/2,surveyCanvas.height/2-y-h,w,h); count++;
            });
            if (count) graph.fill();
        };
        const list=()=>{
            const sites=survey.sites.slice(this.page*surveyPageSize,(this.page+1)*surveyPageSize);
            this.options=sites.map(m=>({label:m.name,select:()=>locate(m)}));
            actions.forEach((action,j)=>{
                const index=sites.length+j;
                action.label.string=(this.focus===index ? '▶ ' : index<5 ? (index+1)+' ' : '')+action.name;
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
        this.redraw=list; this.focusChanged=list; draw(); list();
    }
}
