import { AudioClip, AudioSource, BlockInputEvents, Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import type { V1Resources } from '../../infrastructure/cocos/V1Resources';
import { OPENING_PLATES, type OpeningFrame } from '../shared/OpeningSequence';
import type { CreatorViewport } from './CreatorViewport';

const width = 1280, height = 720;

/** Still illustrations with timed narration. All playback is scoped to this overlay. */
export class OpeningFilm {
    readonly root: Node;
    private readonly stage: Node;
    private readonly picture: Sprite;
    private readonly matte: Graphics;
    private readonly subtitle: Label;
    private readonly skipButton: Node;
    private readonly question: Node;
    private readonly tracks: AudioSource[] = [];
    private readonly frames: SpriteFrame[] = [];
    private viewport?: CreatorViewport;
    private currentShot = -1;
    private paused = false;

    constructor(parent: Node, assets: V1Resources, onConfirm: () => void, onBack: () => void,
        settings: { music:boolean; narration:boolean }) {
        this.root = this.node(parent, 'OpeningFilm', 0, 0, 1, 1);
        this.root.addComponent(BlockInputEvents);
        this.matte = this.node(this.root, 'OpeningMatte', 0, 0, 1, 1).addComponent(Graphics);
        this.stage = this.node(this.root, 'OpeningStage', 0, 0, width, height);
        this.picture = this.node(this.stage, 'OpeningPicture', 0, 0, width, height).addComponent(Sprite);
        this.picture.sizeMode = Sprite.SizeMode.CUSTOM;
        for (let i = 0; i < OPENING_PLATES; i++) {
            const texture = assets.textures['opening-'+(i+1)] ?? assets.textures['opening-1'];
            if (!texture) continue;
            const frame = new SpriteFrame();
            frame.texture = texture;
            frame.packable = false;
            this.frames[i] = frame;
        }
        this.paint(this.stage, 'SubtitleBacking', 0, -317, width, 86, '#080c15', 231);
        this.paint(this.stage, 'SubtitleRule', 0, -274, width, 2, '#d6b785', 196);
        this.subtitle = this.label(this.stage, 'OpeningSubtitle', '', 0, -315, 1216, 72, 33, '#fff2d6');
        this.skipButton = this.button(this.stage, 'OpeningSkip', 'X  跳过', 561, 316, 118, onBack);
        this.question = this.node(this.stage, 'OpeningSkipQuestion', 0, 0, width, height);
        this.paint(this.question, 'DimScreen', 0, 0, width, height, '#050810', 175);
        this.paint(this.question, 'PromptBorder', 0, 0, 558, 198, '#e1d2b5');
        this.paint(this.question, 'PromptBacking', 0, 0, 554, 194, '#111827');
        this.label(this.question, 'SkipPrompt', '跳过开场？', 0, 42, 510, 64, 34, '#ffda91');
        this.button(this.question, 'ConfirmSkip', 'Z 跳过', -127, -38, 200, onConfirm);
        this.button(this.question, 'ResumeOpening', 'X 继续', 127, -38, 200, onBack);
        this.question.active = false;
        const voice = assets.narration;
        const music = assets.music?.opening;
        if (settings.music && music) this.play('OpeningMusic',music,settings.narration && voice ? .32 : .72);
        if (settings.narration && voice) this.play('OpeningVoice',voice,1);
    }

    private play(name:string, clip:AudioClip, volume:number):void {
        const source=this.node(this.root,name,0,0,1,1).addComponent(AudioSource);
        source.playOnAwake=false;
        source.loop=false;
        source.volume=volume;
        source.clip=clip;
        source.play();
        this.tracks.push(source);
    }

    get playbackSeconds():number|undefined {
        // Narration is added last. Use the score only on music-only playback.
        const clock=this.tracks[this.tracks.length-1];
        return !this.paused && clock?.playing ? clock.currentTime : undefined;
    }

    pause(value:boolean):void {
        if (this.paused===value) return;
        this.paused=value;
        for (const source of this.tracks) {
            if (value) source.pause();
            else source.play();
        }
    }

    draw(view: CreatorViewport, frame: OpeningFrame): void {
        if (this.viewport !== view) {
            this.viewport = view;
            this.root.getComponent(UITransform)!.setContentSize(view.width, view.height);
            const scale = Math.min(view.width / width, view.height / height);
            this.stage.setScale(scale, scale, 1);
            this.matte.clear();
            this.fill(this.matte, 0, 0, view.width, view.height, '#070a10');
        }
        if (this.currentShot!==frame.shot) {
            this.currentShot=frame.shot;
            this.picture.spriteFrame=this.frames[frame.shot] ?? null;
        }
        if (this.subtitle.string !== frame.caption) this.subtitle.string = frame.caption;
        this.skipButton.active = !frame.skip;
        this.question.active = frame.skip;
    }

    dispose(): void {
        for (const source of this.tracks) { source.stop(); source.clip=null; }
        this.tracks.length=0;
        if (this.root.isValid) {
            this.root.active = false;
            this.root.destroy();
        }
        this.frames.forEach(frame=>frame.destroy());
        this.frames.length=0;
    }

    private node(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(w, h);
        return node;
    }

    private fill(ink: Graphics, x: number, y: number, w: number, h: number, color: string, alpha = 255): void {
        const tint = new Color().fromHEX(color);
        tint.a = Math.round(alpha);
        ink.fillColor = tint;
        ink.rect(x - w / 2, y - h / 2, w, h);
        ink.fill();
    }

    private paint(parent: Node, name: string, x: number, y: number, w: number, h: number,
        color: string, alpha = 255): Graphics {
        const ink = this.node(parent, name, x, y, w, h).addComponent(Graphics);
        this.fill(ink, 0, 0, w, h, color, alpha);
        return ink;
    }

    private label(parent: Node, name: string, text: string, x: number, y: number, w: number, h: number,
        font: number, tint = '#f0e7d8'): Label {
        const label = this.node(parent, name, x, y, w, h).addComponent(Label);
        label.horizontalAlign = label.verticalAlign = 1;
        label.fontSize = font;
        label.lineHeight = font + 7;
        label.overflow = Label.Overflow.SHRINK;
        label.color = new Color().fromHEX(tint);
        label.string = text;
        return label;
    }

    private button(parent: Node, name: string, text: string, x: number, y: number, w: number, action: () => void): Node {
        const ink = this.paint(parent, name, x, y, w, 42, '#0c111b', 220);
        this.label(ink.node, name + 'Text', text, 0, 0, w - 8, 42, 23, '#ffda91');
        ink.node.on(Node.EventType.TOUCH_END, action);
        return ink.node;
    }
}
