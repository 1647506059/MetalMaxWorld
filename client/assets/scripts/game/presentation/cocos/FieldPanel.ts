import { BlockInputEvents, Color, EditBox, Graphics, Label, Layers, Node, UITransform } from 'cc';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { fieldMarkers } from '../shared/FieldGuide';

export interface FieldOption { label: string; detail?: string; enabled?: boolean; select(): void; }
const ink = (hex: string) => new Color().fromHEX(hex);
export class FieldPanel {
    private root: Node | null = null;
    private options: FieldOption[] = [];
    private page = 0;
    private pageCount = 1;
    private redraw: (() => void) | null = null;
    private editing = false;
    constructor(private parent: Node) {}
    get active(): boolean { return !!this.root; }
    get enteringName(): boolean { return this.editing; }
    close(): void {
        if (this.root) { this.root.active = false; this.root.destroy(); this.root = null; }
        this.redraw = null; this.editing = false;
    }
    private node(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
        const n = new Node(name); n.layer = Layers.Enum.UI_2D; parent.addChild(n); n.setPosition(x,y);
        n.addComponent(UITransform).setContentSize(w,h); return n;
    }
    private label(parent: Node, name: string, value: string, x: number, y: number, w: number, h: number, size: number, color = '#eee7ce'): Label {
        const n = this.node(parent,name,x,y,w,h), l = n.addComponent(Label);
        l.string = value; l.fontSize = size; l.lineHeight = size+7; l.horizontalAlign = 0; l.verticalAlign = 1;
        l.overflow = Label.Overflow.CLAMP; l.color = ink(color); return l;
    }
    private button(name: string, value: string, x: number, y: number, w: number, enabled: boolean, click: () => void): void {
        const l = this.label(this.root!,name,value,x,y,w,38,18,enabled ? '#ffdc91' : '#99a397');
        l.node.on(Node.EventType.TOUCH_END, () => { if (enabled && this.root) click(); });
    }
    private frame(title: string): Node {
        this.close();
        const n = this.root = this.node(this.parent,'FieldPanel',0,0,1280,720);
        n.addComponent(BlockInputEvents);
        const g = n.addComponent(Graphics);
        g.fillColor = new Color(8,16,17,160); g.rect(-640,-360,1280,720); g.fill();
        g.fillColor = ink('#b8a16d'); g.rect(-485,-263,970,526); g.fill();
        g.fillColor = ink('#152323'); g.rect(-482,-260,964,520); g.fill();
        g.fillColor = ink('#283833'); g.rect(-482,192,964,68); g.fill();
        this.label(n,'PanelTitle',title,-75,226,746,40,23);
        this.button('FieldClose','关闭  X',402,226,108,true,() => this.close());
        return n;
    }
    show(title: string, body: string, options: FieldOption[] = [], keepPage = false): void {
        if (!keepPage) this.page = 0;
        const n = this.frame(title);
        this.pageCount = Math.max(1, Math.ceil(options.length / 5)); this.page = Math.min(this.page,this.pageCount-1);
        this.label(n,'PanelBody',body,0,options.length ? 110 : 0,892,options.length ? 157 : 365,options.length ? 16 : 19);
        this.options = options.slice(this.page*5,this.page*5+5);
        this.options.forEach((o,i) => {
            const y = 14-i*47;
            this.button('FieldOption'+i,(i+1)+'　'+o.label,-266,y,356,o.enabled!==false,o.select);
            const detail = this.label(n,'FieldDetail'+i,o.detail || '',184,y,514,48,15,'#c3cfc2');
            detail.node.on(Node.EventType.TOUCH_END,() => { if (o.enabled !== false) o.select(); });
        });
        if (!options.length) this.button('FieldContinue','继续　E',-350,-206,180,true,() => this.close());
        if (this.pageCount > 1) {
            this.button('PrevPage','◀ 上一页',-354,-224,164,this.page>0,() => this.turn(-1));
            this.label(n,'Page',(this.page+1)+' / '+this.pageCount,0,-224,90,32,15);
            this.button('NextPage','下一页 ▶',360,-224,148,this.page+1<this.pageCount,() => this.turn(1));
        }
        this.redraw = () => this.show(title,body,options,true);
    }
    choose(index: number): void { const option = this.options[index]; if (option && option.enabled !== false) option.select(); }
    turn(by: number): void {
        if (!this.redraw) return;
        this.page = Math.max(0,Math.min(this.pageCount-1,this.page+by)); this.redraw();
    }
    rename(current: string, submit: (name: string) => void): void {
        this.options = []; const n = this.frame('为战车命名'); this.editing = true;
        this.label(n,'RenameHint','点选车名输入，完成后确认。',0,140,890,60,18);
        const box = this.node(n,'VehicleNameInput',0,56,580,58).addComponent(EditBox);
        box.textLabel = this.label(box.node,'Text',current,0,0,560,56,22);
        box.placeholderLabel = this.label(box.node,'Placeholder','输入车名',0,0,560,56,20);
        box.maxLength = 12; box.string = current;
        box.node.on(EditBox.EventType.EDITING_RETURN,() => submit(box.string));
        this.button('ConfirmName','确认车名',0,-50,140,true,() => submit(box.string));
    }
    map(map: MapDefinition, s: ReadonlyData<Snapshot>): void {
        this.options = []; const n = this.frame(map.title + '　地区地图');
        const g = this.node(n,'MapSurvey',-175,-16,550,400).addComponent(Graphics);
        const scale = Math.min(528/map.width,380/map.height);
        const left = -map.width*scale/2, top = map.height*scale/2;
        // Draw horizontal runs to keep the full 320 × 288 region inexpensive to open.
        for (let y=0; y<map.height; y++) {
            for (let x=0; x<map.width;) {
                const i = y*map.width+x, value = map.drive[i] ? 2 : map.walk[i] ? 1 : 0;
                let end = x+1;
                while (end < map.width && (map.drive[y*map.width+end] ? 2 : map.walk[y*map.width+end] ? 1 : 0) === value) end++;
                g.fillColor = ink(['#162523','#54715a','#91a777'][value]);
                g.rect(left+x*scale,top-(y+1)*scale,(end-x)*scale,scale+.05); g.fill(); x=end;
            }
        }
        const marks = fieldMarkers(map,s), ox = map.originX || 0, oy = map.originY || 0;
        for (const area of map.concealedAreas || []) {
            if (s.flags[area.requiresFlag]) continue;
            g.fillColor = ink('#162523');
            g.rect(left+(area.x-ox)*scale,top-(area.y-oy+area.height)*scale,area.width*scale,area.height*scale); g.fill();
        }
        for (const m of marks) {
            const size = m.name === '当前位置' ? 7 : 4;
            g.fillColor = ink(m.color); g.rect(left+(m.x-ox+.5)*scale-size/2,top-(m.y-oy+.5)*scale-size/2,size,size); g.fill();
        }
        const p = marks[marks.length-1];
        const nearest = marks.filter(m => m.name !== '当前位置').sort((a,b) => Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y)).slice(0,10);
        this.label(n,'MapLegend','白色 · 当前位置　蓝色 · 战车\n金色 · 地标　红色 · 通缉目标\n\n'+nearest.map(m => m.name+'　('+m.x+', '+m.y+')').join('\n'),285,-15,315,396,16);
    }
}
