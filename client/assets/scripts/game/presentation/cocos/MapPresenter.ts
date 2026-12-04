import { _decorator, Color, Component, Label, Layers, Node, ParticleSystem2D, Rect, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import { mapViews, maps } from '../../content/registries/maps.generated';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import { HERO, TANK } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';

const { ccclass } = _decorator;
const TILE = 24;
@ccclass('R01MapPresenter')
export class MapPresenter extends Component {
    private unsubscribe: (() => void) | null = null;
    private frames: SpriteFrame[] = [];
    private unitFrames: SpriteFrame[] = [];
    private actor: Node | null = null;
    private tank: Node | null = null;
    private mapId = '';
    private dust: ParticleSystem2D | null = null;
    bind(mapId: string, atlas: Texture2D, units: Texture2D): void {
        const app = AppContext.application;
        if (!app || !maps[mapId]) throw new Error('Map binding requires the persistent application');
        this.mapId = mapId;
        const map = maps[mapId], view = mapViews[mapId as keyof typeof mapViews];
        const root = new Node('EditableTileProjection'); root.layer = Layers.Enum.DEFAULT;
        root.addComponent(UITransform).setContentSize(map.width * TILE, map.height * TILE); this.node.addChild(root);
        for (let i = 0; i < 32; i++) {
            const frame = new SpriteFrame(); frame.texture = atlas; frame.rect = new Rect(i % 8 * 32, Math.floor(i / 8) * 32, 32, 32); this.frames.push(frame);
        }
        for (let i = 0; i < 16; i++) {
            const frame = new SpriteFrame(); frame.texture = units; frame.rect = new Rect(i % 8 * 32, Math.floor(i / 8) * 32, 32, 32); this.unitFrames.push(frame);
        }
        const addLayer = (name: string): void => {
            const layer = view.layers.find(l => l.name === name)!;
            layer.data.forEach((gid, index) => {
                if (!gid) return;
                const tile = new Node(`${name}.${index}`); tile.layer = Layers.Enum.DEFAULT; root.addChild(tile);
                tile.addComponent(UITransform).setContentSize(TILE, TILE);
                const sprite = tile.addComponent(Sprite); sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.spriteFrame = this.frames[gid - 1];
                this.place(tile, index % map.width, Math.floor(index / map.width));
            });
        };
        ['Ground', 'Roads', 'Decor'].forEach(addLayer);
        this.tank = this.createUnit(root, 'VehiclePlaceholder'); this.actor = this.createUnit(root, 'ActorPlaceholder');
        const dustNode = new Node('PlaceholderMovementDust'); dustNode.layer = Layers.Enum.DEFAULT; root.addChild(dustNode);
        dustNode.addComponent(UITransform).setContentSize(24, 24);
        this.dust = dustNode.addComponent(ParticleSystem2D);
        this.dust.custom = true; this.dust.playOnLoad = false; this.dust.spriteFrame = this.frames[0];
        this.dust.totalParticles = 12; this.dust.duration = 0.15; this.dust.life = 0.3; this.dust.lifeVar = 0.1;
        this.dust.emissionRate = 30; this.dust.startSize = 4; this.dust.endSize = 1; this.dust.speed = 12;
        this.dust.startColor = new Color(183, 162, 110, 130); this.dust.endColor = new Color(183, 162, 110, 0); this.dust.stopSystem();
        addLayer('Occlusion');
        for (const object of map.objects) {
            const node = new Node(object.id); node.layer = Layers.Enum.DEFAULT; root.addChild(node);
            node.addComponent(UITransform).setContentSize(300, 26);
            const label = node.addComponent(Label); label.string = `${object.kind === 'visible-enemy' ? '◆ ' : ''}${object.label}`; label.fontSize = 13; label.lineHeight = 18; label.color = new Color(255, 243, 198);
            this.place(node, object.x, object.y); node.setPosition(node.position.x, node.position.y + 12);
        }
        this.unsubscribe = app.subscribeUpdates(({ snapshot, events }) => {
            this.project(snapshot);
            if (snapshot.map.mapId === this.mapId && events.some(event => event.type === 'Moved' && event.data.mode === 'drive')) this.dust?.resetSystem();
        });
    }
    private createUnit(parent: Node, name: string): Node {
        const node = new Node(name); node.layer = Layers.Enum.DEFAULT; parent.addChild(node);
        node.addComponent(UITransform).setContentSize(30, 30);
        node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
        return node;
    }
    private place(node: Node, x: number, y: number): void {
        const map = maps[this.mapId]; node.setPosition((x + 0.5 - map.width / 2) * TILE, (map.height / 2 - y - 0.5) * TILE - 5);
    }
    private project(snapshot: ReadonlyData<Snapshot>): void {
        if (snapshot.map.mapId !== this.mapId || !this.actor || !this.tank) return;
        const hero = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const p = hero.position!, v = tank.position!;
        const facing = ['north', 'east', 'south', 'west'];
        this.actor.active = hero.driver!.mode === 'walk';
        this.tank.active = v.mapId === this.mapId;
        this.place(this.actor, p.x, p.y); this.place(this.tank, v.x, v.y);
        if (this.dust) this.place(this.dust.node, p.x, p.y);
        this.actor.getComponent(Sprite)!.spriteFrame = this.unitFrames[facing.indexOf(p.facing) * 2 + snapshot.map.movedDistance % 2];
        this.tank.getComponent(Sprite)!.spriteFrame = this.unitFrames[8 + facing.indexOf(v.facing) * 2 + snapshot.map.movedDistance % 2];
    }
    onDestroy(): void { this.unsubscribe?.(); [...this.frames, ...this.unitFrames].forEach(frame => frame.destroy()); }
}
