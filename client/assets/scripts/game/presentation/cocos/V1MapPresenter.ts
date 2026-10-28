import { _decorator, Color, Component, Label, Layers, Node, Rect, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import type { GameApplication } from '../../application/GameApplication';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { animationFrame } from '../../infrastructure/cocos/V1Resources';
import { HERO, TANK } from '../../simulation/contracts/Contracts';
const { ccclass } = _decorator;
const COLS = 32, ROWS = 18, TILE = 32;

/** Camera-window projection of immutable state. Nodes/frames are pooled, not ECS entities. */
@ccclass('R01V1MapPresenter')
export class V1MapPresenter extends Component {
    private app!: GameApplication;
    private assets!: V1Resources;
    private mapId = '';
    private off: (() => void) | null = null;
    private clock = 0;
    private movedAt = -1000;
    private frames = new Map<string, SpriteFrame>();
    private tiles: Node[][] = [];
    private actor!: Node;
    private vehicle!: Node;
    private labels: Label[] = [];
    private seen = -1;
    private waterPhase = -1;
    bind(mapId: string, app: GameApplication, assets: V1Resources): void {
        this.app = app; this.assets = assets; this.mapId = mapId;
        const view = assets.content.views[mapId];
        for (const layer of view.layers) {
            const parent = new Node(layer.name); parent.layer = Layers.Enum.DEFAULT; this.node.addChild(parent);
            const pool: Node[] = [];
            for (let i = 0; i < COLS * ROWS; i++) pool.push(this.sprite(parent, `${layer.name}.${i}`, TILE, TILE));
            this.tiles.push(pool);
            if (layer.name === 'Decor') {
                this.vehicle = this.sprite(this.node, 'LatestTank', 64, 64);
                this.actor = this.sprite(this.node, 'LatestHero', 64, 64);
            }
        }
        for (const object of assets.content.maps[mapId].objects) {
            const node = new Node(object.id); node.layer = Layers.Enum.DEFAULT; this.node.addChild(node);
            node.addComponent(UITransform).setContentSize(300, 24);
            const label = node.addComponent(Label); label.fontSize = 13; label.lineHeight = 18;
            label.color = new Color(255, 236, 181); label.string = object.label;
            this.labels.push(label);
        }
        this.off = app.subscribe((snapshot, events) => {
            this.node.active = !snapshot.battle;
            if (events.some(e => e.type === 'Moved')) this.movedAt = this.clock;
            this.seen = -1;
        });
    }
    private sprite(parent: Node, name: string, width: number, height: number): Node {
        const node = new Node(name); node.layer = Layers.Enum.DEFAULT; parent.addChild(node);
        node.addComponent(UITransform).setContentSize(width, height);
        node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
        return node;
    }
    private spriteFrame(key: string, texture: Texture2D, r: FrameRect): SpriteFrame {
        let frame = this.frames.get(key);
        if (!frame) { frame = new SpriteFrame(); frame.texture = texture; frame.rect = new Rect(r.x, r.y, r.w, r.h); this.frames.set(key, frame); }
        return frame;
    }
    update(dt: number): void {
        if (!this.app || !this.actor) return;
        this.clock += Math.min(dt, 0.1) * 1000;
        const s = this.app.snapshot;
        if (s.map.mapId !== this.mapId) return;
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const view = this.assets.content.views[this.mapId], map = this.assets.content.maps[this.mapId], p = hero.position!;
        const cameraX = Math.max(view.originX, Math.min(view.originX + view.width - COLS, p.x - COLS / 2));
        const cameraY = Math.max(view.originY, Math.min(view.originY + view.height - ROWS, p.y - ROWS / 2));
        const phase = Math.floor(this.clock / 240) % 4;
        if (this.seen !== s.commandSequence || phase !== this.waterPhase) {
            this.seen = s.commandSequence; this.waterPhase = phase;
            const texture = this.assets.textures[view.atlas === 'world' ? 'world-atlas' : 'town-atlas'];
            view.layers.forEach((layer, layerIndex) => {
                for (let i = 0; i < COLS * ROWS; i++) {
                    const node = this.tiles[layerIndex][i], x = i % COLS, y = Math.floor(i / COLS);
                    const gx = cameraX + x - view.originX, gy = cameraY + y - view.originY;
                    const gid = gx >= 0 && gy >= 0 && gx < view.width && gy < view.height ? layer.data[gy * view.width + gx] : 0;
                    node.active = !!gid; if (!gid) continue;
                    let id = gid - view.firstGid;
                    if (view.atlas === 'world') { const a = this.assets.content.waterAnimations.find(a => a.localId === id); if (a) id = a.frames[phase % a.frames.length].localId; }
                    node.getComponent(Sprite)!.spriteFrame = this.spriteFrame(`${view.atlas}.${id}`, texture, { x: 1 + id % 16 * 34, y: 1 + Math.floor(id / 16) * 34, w: 32, h: 32 });
                    node.setPosition((x + 0.5 - COLS / 2) * TILE, (ROWS / 2 - y - 0.5) * TILE);
                }
            });
            map.objects.forEach((o, i) => {
                const label = this.labels[i], resolved = s.mapChanges[this.mapId]?.resolvedIds || [];
                label.node.active = (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id);
                label.node.setPosition((o.x - cameraX + 0.5 - COLS / 2) * TILE, (ROWS / 2 - o.y + cameraY) * TILE + 12);
            });
        }
        const moving = this.clock - this.movedAt < 200;
        const directions = { north: 'up', east: 'right', south: 'down', west: 'left' };
        for (const [node, pos, isTank] of [[this.actor, p, false], [this.vehicle, tank.position!, true]] as const) {
            node.active = isTank ? pos.mapId === this.mapId : hero.driver!.mode === 'walk';
            const data = isTank ? this.assets.tank : this.assets.hero;
            const clip = isTank ? `${directions[pos.facing]}.${moving ? 'drive' : 'idle'}` : `escape.${directions[pos.facing]}.${moving ? 'walk' : 'idle'}`;
            const r = animationFrame(data, clip, this.clock);
            node.getComponent(Sprite)!.spriteFrame = this.spriteFrame(`${isTank ? 'tank' : 'hero'}.${r.x}.${r.y}`, this.assets.textures[isTank ? 'tank-map-atlas' : 'hero-atlas'], r);
            node.setPosition((pos.x - cameraX + 1 - COLS / 2) * TILE, (ROWS / 2 - pos.y + cameraY - (isTank ? 1 : 0)) * TILE);
        }
    }
    onDestroy(): void { this.off?.(); this.frames.forEach(frame => frame.destroy()); }
}
