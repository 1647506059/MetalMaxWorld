import { Color, Graphics, Label, Layers, Node, Rect, Sprite, SpriteFrame, UITransform } from 'cc';
import type { FrameRect, V1Resources } from '../../infrastructure/cocos/V1Resources';
import type { CreatorViewport } from './CreatorViewport';

/** Reuse the actual field hero, assembled tank and the horizon of the wilderness stage. */
export class TitleScreen {
    readonly root: Node;
    private frames: SpriteFrame[] = [];
    private lastView?: CreatorViewport;
    private lastPanelTop?: number;
    constructor(parent: Node, assets: V1Resources) {
        const node = (name: string, x: number, y: number, w: number, h: number, owner = this.root) => {
            const n = new Node(name);
            n.layer = Layers.Enum.UI_2D; owner.addChild(n);
            n.setPosition(x,y); n.addComponent(UITransform).setContentSize(w,h);
            return n;
        };
        this.root = node('TitleScene',0,0,960,342,parent);
        const line = node('Horizon',0,-54,960,232).addComponent(Graphics);
        line.fillColor = new Color().fromHEX('#f8c268');
        line.rect(-480,-116,960,232); line.fill();
        const sprite = (name: string, texture: string, frame: FrameRect, x: number, y: number, scale = 1) => {
            const instance = node(name,x,y,frame.w*scale,frame.h*scale).addComponent(Sprite);
            const f = new SpriteFrame(); this.frames.push(f);
            f.texture = assets.textures[texture]; f.packable = false;
            f.rect = new Rect(frame.x,frame.y,frame.w,frame.h);
            instance.sizeMode = Sprite.SizeMode.CUSTOM; instance.spriteFrame = f;
        };
        const sky = assets.battle?.backgrounds.wilderness?.frame;
        if (sky) sprite('Wilderness','battle-backgrounds',{...sky,h:226},0,-54);
        const tank = assets.tank?.meta?.battleAssembly;
        if (tank) {
            for (const part of [tank.chassis,tank.parts['item.first_main_gun']]) {
                if (part) sprite('Guitu','tank-battle-atlas',part.frame,92+part.x+part.w/2,20-part.y-part.h/2);
            }
        }
        const hero = assets.hero?.frames['escape.down.idle.0']?.frame;
        if (hero) sprite('Hunter','hero-atlas',hero,164,-108);
        const text = (name: string, title: string, x: number, y: number, w: number, size: number, color: string) => {
            const l = node(name,x,y,w,size+16).addComponent(Label);
            l.horizontalAlign = l.verticalAlign = 1; l.fontSize = size; l.lineHeight = size+8;
            l.overflow = Label.Overflow.SHRINK; l.isBold = true;
            l.string = title; l.color = new Color().fromHEX(color);
        };
        text('TitleShadow','重 装 机 兵 世 界',3,110,910,66,'#7d4424');
        text('TitleName','重 装 机 兵 世 界',0,115,910,66,'#ffdf9b');
    }
    layout(view: CreatorViewport, panelTop?: number): void {
        if (view===this.lastView && panelTop===this.lastPanelTop) return;
        this.lastView = view; this.lastPanelTop = panelTop;
        // Keep the existing title composition above compact settings and save windows.
        const room = panelTop === undefined ? 1 : Math.max(0,(view.height/2-panelTop-12)/354);
        const scale = Math.min(1,(view.width-view.margin*2)/960,view.height/694,room);
        const bottom = panelTop === undefined ? 0 : panelTop+12+172*scale;
        this.root.setScale(scale,scale,1);
        this.root.setPosition(0,Math.min(view.height/2-182*scale,Math.max(186*scale,bottom)));
    }
    dispose(): void {
        if (this.root.isValid) this.root.destroy();
        this.frames.forEach(frame => frame.destroy());
        this.frames.length = 0;
    }
}
