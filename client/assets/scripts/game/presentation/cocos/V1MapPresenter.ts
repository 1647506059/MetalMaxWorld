import { _decorator, Color, Component, Graphics, Label, Layers, Mask, Node, Rect, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import type { GameApplication, GameUpdate } from '../../application/GameApplication';
import type { MapDefinition, Point } from '../../content/definitions/MapDefinition';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { animationFrame } from '../../infrastructure/cocos/V1Resources';
import { HERO, TANK } from '../../simulation/contracts/Contracts';
import { tankTrackPatches } from '../shared/TankTrackMotion';
import { tankMapGun, tankMapPose, TANK_MAP_SIZE, TANK_MAP_SCALE } from '../shared/TankMapPose';
import { MAP_TILE_SIZE, MAP_UNIT_SIZE, MAP_MOVE_TAIL_MS, MAP_CONTINUOUS_PULSE_MS, MAP_MOVEMENT_FRAME_RATE, mapUnitRect } from '../shared/MapScale';
import { MapMovement, mapCamera } from '../shared/MapMovement';
import { mapPassage } from '../shared/MapPassage';
import { createLiftTravel, sampleLift } from '../shared/MapLift';
import { fieldTile, parkingCorners, projectField } from '../shared/FieldProjection';
import { FieldTerrain } from '../shared/FieldTerrain';
import { FIELD_COLLISION_MARK, FIELD_COLLISION_TINT, FieldCollisionWindow, fieldCollisionColors, fieldCollisionKinds } from '../shared/FieldCollisionDebug';
import { FactoryFieldPower } from '../shared/FactoryFieldPower';
import { factoryRampOffset } from '../shared/FactoryFieldArt';
import { fieldInk, fieldSignLayout, fieldText, fieldTheme, paintFieldSign } from '../shared/FieldArt';
import type { FieldSign } from '../shared/FieldArt';
const { ccclass } = _decorator;
const COLS = 32, ROWS = 18, TILE = MAP_TILE_SIZE;
const POOL_COLS = COLS + 1, POOL_ROWS = ROWS + 1;

interface ObjectNodes {
    definition: FieldSign;
    plate: Graphics;
    portrait?: { node: Node; key: string };
    style?: string;
}

/** Camera-window projection of immutable state. Nodes/frames are pooled, not ECS entities. */
@ccclass('R01V1MapPresenter')
export class V1MapPresenter extends Component {
    private assets!: V1Resources;
    private mapId = '';
    private off: (() => void) | null = null;
    private clock = 0;
    private movedAt = -1000;
    private movedMode = '';
    private continuous = false;
    private trackClock = 0;
    private walkClock = 0;
    private movement = new MapMovement();
    private lift: ReturnType<typeof createLiftTravel>;
    private liftHidesUpper = false;
    private frame?: GameUpdate;
    private layerRoots: Node[] = [];
    private viewport!: Node;
    private gridX = NaN;
    private gridY = NaN;
    private waterTiles: Array<{node:Node;frames:Array<{localId:number}>}> = [];
    private trackNodes: Node[] = [];
    private frames = new Map<string, SpriteFrame>();
    private tiles: Node[][] = [];
    private actor!: Node;
    private vehicle!: Node;
    private parking!: Node;
    private terrain = new FieldTerrain();
    private terrainInk!: Graphics;
    private terrainMarks?: ReturnType<FieldTerrain['sample']>;
    private collisionWindow = new FieldCollisionWindow();
    private collisionInk!: Graphics;
    private collisionCells?: ReturnType<FieldCollisionWindow['sample']>;
    private factoryPower = new FactoryFieldPower();
    private powerInk!: Graphics;
    private powerMarks?: ReturnType<FactoryFieldPower['sample']>;
    private mountedGun!: Graphics;
    private mountedPose = '';
    private objectSigns!: Node;
    private objectPortraits!: Node;
    private readonly objectNodes = new Map<string, ObjectNodes>();
    private passageShade!: Graphics;
    private waterPhase = -1;
    bind(mapId: string, app: Pick<GameApplication, 'subscribeUpdates'>, assets: V1Resources): void {
        this.off?.();
        this.assets = assets; this.mapId = mapId;
        this.viewport = new Node('MapViewport'); this.viewport.layer = Layers.Enum.DEFAULT; this.node.addChild(this.viewport);
        this.viewport.addComponent(UITransform).setContentSize(COLS*TILE,ROWS*TILE);
        this.viewport.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
        const backing = new Node('FieldBacking'); backing.layer = this.viewport.layer; this.viewport.addChild(backing);
        backing.addComponent(UITransform).setContentSize(COLS*TILE,ROWS*TILE);
        const paper = backing.addComponent(Graphics); paper.fillColor = new Color().fromHEX(fieldInk);
        paper.rect(-COLS*TILE/2,-ROWS*TILE/2,COLS*TILE,ROWS*TILE); paper.fill();
        const view = assets.content.views[mapId];
        for (const layer of view.layers) {
            const parent = new Node(layer.name); parent.layer = Layers.Enum.DEFAULT; this.viewport.addChild(parent);
            this.layerRoots.push(parent);
            const pool: Node[] = [];
            for (let i = 0; i < POOL_COLS * POOL_ROWS; i++) {
                const tile = this.sprite(parent, `${layer.name}.${i}`, TILE, TILE);
                tile.setPosition((i % POOL_COLS + .5 - COLS / 2) * TILE, (ROWS / 2 - Math.floor(i / POOL_COLS) - .5) * TILE);
                pool.push(tile);
            }
            this.tiles.push(pool);
        }
        const actors = new Node('MapActors'); actors.layer = this.viewport.layer; this.viewport.addChild(actors);
        const roof = view.layers.findIndex(l => l.name === 'Occlusion');
        if (roof >= 0) actors.setSiblingIndex(roof+1);
        this.parking = new Node('ParkingCorners'); this.parking.layer = actors.layer; actors.addChild(this.parking);
        const size = (assets.content.maps[mapId].vehicleFootprint || 1)*TILE;
        this.parking.addComponent(UITransform).setContentSize(size,size);
        const marks = this.parking.addComponent(Graphics); marks.fillColor = new Color(195,174,117);
        for (const r of parkingCorners({x:0,y:0,width:size,height:size})) marks.rect(r.x,-r.y-r.height,r.width,r.height);
        marks.fill(); this.parking.active = false;
        const detail = new Node('TerrainMarks'); detail.layer = actors.layer;
        (mapId === 'r01_lab' ? this.viewport : actors).addChild(detail);
        const terrainBounds = detail.addComponent(UITransform);
        terrainBounds.setAnchorPoint(0,1); terrainBounds.setContentSize(view.width*TILE,view.height*TILE);
        this.terrainInk = detail.addComponent(Graphics);
        const power = new Node('FactoryPower'); power.layer = actors.layer; actors.addChild(power);
        power.addComponent(UITransform).setContentSize(view.width*TILE,view.height*TILE);
        this.powerInk = power.addComponent(Graphics);
        const collision = new Node('CollisionDebugGrid'); collision.layer = this.viewport.layer; this.viewport.addChild(collision);
        collision.addComponent(UITransform).setContentSize(POOL_COLS*TILE,POOL_ROWS*TILE);
        this.collisionInk = collision.addComponent(Graphics); collision.active = false;
        const map = assets.content.maps[mapId];
        this.objectSigns = new Node('FieldObjectSigns'); this.objectSigns.layer = this.viewport.layer;
        this.viewport.addChild(this.objectSigns);
        this.objectPortraits = new Node('FieldObjectPortraits'); this.objectPortraits.layer = actors.layer;
        actors.addChild(this.objectPortraits);
        this.vehicle = this.sprite(actors, 'LatestTank', TANK_MAP_SIZE, TANK_MAP_SIZE);
        for (let i = 0; i < 4; i++) this.trackNodes.push(this.sprite(this.vehicle, `TrackPatch.${i}`, 1, 1));
        const mount = new Node('SecondaryGun'); mount.layer = this.vehicle.layer; this.vehicle.addChild(mount);
        mount.addComponent(UITransform).setContentSize(TANK_MAP_SIZE, TANK_MAP_SIZE);
        this.mountedGun = mount.addComponent(Graphics);
        this.actor = this.sprite(actors, 'LatestHero', MAP_UNIT_SIZE, MAP_UNIT_SIZE);
        const shade = new Node('PassageShade'); shade.layer = this.viewport.layer; this.viewport.addChild(shade);
        shade.addComponent(UITransform).setContentSize(COLS*TILE, ROWS*TILE);
        this.passageShade = shade.addComponent(Graphics);
        const tileFlags = [...new Set([
            ...(map.concealedAreas ?? []).map(area => area.requiresFlag),
            ...Object.values(view.pickupDecorFlags ?? {}),
        ])];
        this.off = app.subscribeUpdates(update => {
            const previous = this.frame;
            this.frame = update;
            const { snapshot, events } = update;
            if (previous?.worldTiles !== update.worldTiles ||
                tileFlags.some(flag => previous?.snapshot.flags[flag] !== snapshot.flags[flag])) this.gridX = NaN;
            const lift = events.find(event => event.type === 'LiftTravel');
            if (lift && snapshot.map.mapId === mapId)
                this.lift = createLiftTravel(lift.data, this.movement.hero.sample(this.clock), Date.now());
            this.movement.observe(snapshot, events, this.clock);
            if (snapshot.map.mapId === mapId) {
                if (previous?.fieldObjects !== update.fieldObjects) {
                    const activeIds = new Set(update.fieldObjects.map(object => object.id));
                    for (const [id,nodes] of this.objectNodes) {
                        if (!activeIds.has(id)) {
                            this.destroyObjectNodes(nodes);
                            this.objectNodes.delete(id);
                        }
                    }
                }
                this.terrain.observe(map,snapshot,events,this.clock);
                this.factoryPower.observe(map,snapshot.flags,this.clock);
            }
            this.node.active = !snapshot.battle;
            for (const event of events) {
                if (event.type === 'Moved' || event.type === 'PositionAdvanced') {
                    this.continuous = event.type === 'PositionAdvanced';
                    this.movedAt = this.clock; this.movedMode = String(event.data.mode);
                } else if (event.type === 'Blocked' && this.continuous) this.movedAt = -1000;
            }
            if (events.some(e => e.type === 'TravelModeChanged' || e.type === 'BattleStarted' || e.type === 'BattleFinished')) this.movedAt = -1000;
        });
    }
    private createObjectNodes(id: string, definition: FieldSign, key?: string): ObjectNodes {
        const node = new Node(id); node.layer = this.objectSigns.layer; this.objectSigns.addChild(node);
        const { width, height, imageSize, textOffset } = fieldSignLayout(definition);
        node.addComponent(UITransform).setContentSize(width,height);
        const plate = node.addComponent(Graphics);
        if (definition.imageKey) {
            const texture = this.assets.textures[definition.imageKey];
            const image = this.sprite(node, definition.imageKey, imageSize, imageSize);
            image.setPosition(2+(imageSize-width)/2,0);
            image.getComponent(Sprite)!.spriteFrame = this.spriteFrame(definition.imageKey, texture,
                {x:0,y:0,w:texture.width,h:texture.height});
        }
        if (definition.title) {
            const caption = new Node('Caption'); caption.layer = node.layer; node.addChild(caption); caption.setPosition(textOffset,0);
            caption.addComponent(UITransform).setContentSize(width-2*Math.abs(textOffset),height);
            const label = caption.addComponent(Label); label.fontSize = 13; label.lineHeight = 17;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.color = new Color().fromHEX(fieldText);
            label.string = definition.title;
        }
        let portrait: ObjectNodes['portrait'];
        if (key) {
            const size = key.startsWith('r01_') ? 48 : TILE;
            portrait = { key, node: this.sprite(this.objectPortraits,id+'.sprite',size,size) };
        }
        return { definition, plate, portrait };
    }
    private destroyObjectNodes({plate, portrait}: ObjectNodes): void {
        plate.node.active = false; plate.node.destroy();
        if (portrait) { portrait.node.active = false; portrait.node.destroy(); }
    }
    private drawObjectNodes(placements: ReturnType<typeof projectField>['objects'], theme: ReturnType<typeof fieldTheme>,
        width: number, height: number, hideSigns: boolean): void {
        const visible = new Set(placements.map(object => object.id));
        for (const [id, nodes] of this.objectNodes) {
            if (visible.has(id)) continue;
            nodes.plate.node.active = false;
            if (nodes.portrait) nodes.portrait.node.active = false;
        }
        for (const object of placements) {
            let nodes = this.objectNodes.get(object.id);
            const box = hideSigns ? undefined : object.label;
            if (!nodes && !box && !object.portrait) continue;
            if (!nodes || nodes.definition.title !== object.sign.title || nodes.definition.imageKey !== object.sign.imageKey ||
                nodes.portrait?.key !== object.portrait) {
                if (nodes) this.destroyObjectNodes(nodes);
                nodes = this.createObjectNodes(object.id, object.sign, object.portrait);
                this.objectNodes.set(object.id,nodes);
            }
            const { plate, portrait } = nodes;
            plate.node.active = !!box;
            if (box) {
                plate.node.setPosition(box.x+box.width/2-width/2,height/2-box.y-box.height/2);
                const style = theme.panel+theme.line+theme.accent+Number(!!object.selected);
                if (nodes.style !== style) {
                    nodes.style = style; plate.clear();
                    paintFieldSign(nodes.definition,theme,{...box,x:0,y:0},!!object.selected,(color,x,y,w,h) => {
                        plate.fillColor = new Color().fromHEX(color);
                        plate.rect(x-box.width/2,box.height/2-y-h,w,h); plate.fill();
                    });
                }
            }
            if (!portrait) continue;
            portrait.node.active = true;
            portrait.node.setPosition(object.center.x-width/2,height/2-object.center.y);
            const index = Math.floor(this.clock/500)%2;
            let tex = portrait.key+index, rect = {x:0,y:0,w:32,h:32};
            if (portrait.key.startsWith('r01_')) {
                const frame = this.assets.monsters.monsters.find(m => m.id === portrait.key)!.frames[index].rect;
                tex = 'monsters-atlas'; rect = {x:frame.x,y:frame.y,w:frame.width,h:frame.height};
            }
            portrait.node.getComponent(Sprite)!.spriteFrame = this.spriteFrame(portrait.key+index,this.assets.textures[tex],rect);
        }
    }
    private sprite(parent: Node, name: string, width: number, height: number): Node {
        const node = new Node(name); node.layer = Layers.Enum.DEFAULT; parent.addChild(node);
        node.addComponent(UITransform).setContentSize(width, height);
        node.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
        return node;
    }
    private spriteFrame(key: string, texture: Texture2D, r: FrameRect): SpriteFrame {
        let frame = this.frames.get(key);
        if (!frame) { frame = new SpriteFrame(); frame.packable = false; frame.texture = texture; frame.rect = new Rect(r.x, r.y, r.w, r.h); this.frames.set(key, frame); }
        return frame;
    }
    private drawCollisionDebug(map: MapDefinition, flags: Readonly<Record<string, boolean>>, camera: Point, width: number, height: number): void {
        const ink = this.collisionInk;
        ink.node.active = AppContext.collisionDebug;
        if (!AppContext.collisionDebug) { this.collisionCells = undefined; return; }
        ink.node.setPosition(-Math.round((camera.x-Math.floor(camera.x))*TILE),Math.round((camera.y-Math.floor(camera.y))*TILE));
        const cells = this.collisionWindow.sample(map,flags,camera,width,height);
        if (cells === this.collisionCells) return;
        this.collisionCells = cells;
        ink.clear();
        for (const kind of fieldCollisionKinds) {
            const group = cells.filter(cell=>cell.kind===kind);
            if (!group.length) continue;
            const color = new Color().fromHEX(fieldCollisionColors[kind]);
            color.a = Math.round(FIELD_COLLISION_TINT*255);
            ink.fillColor = color;
            for (const cell of group) ink.rect(cell.x-width/2+1,height/2-cell.y-cell.height+1,cell.width-2,cell.height-2);
            ink.fill();
            color.a = Math.round(FIELD_COLLISION_MARK*255);
            ink.fillColor = color;
            for (const cell of group) ink.rect(cell.x-width/2+2,height/2-cell.y-7,5,5);
            ink.fill();
        }
    }
    update(dt: number): void {
        if (!this.frame || !this.actor) return;
        const { snapshot, scene, fieldObjects, worldTiles } = this.frame;
        const ms = Math.min(dt, 0.1) * 1000; this.clock += ms;
        if (snapshot.map.mapId !== this.mapId) return;
        const lift = sampleLift(this.lift,this.mapId,Date.now());
        if (this.lift && !lift) { this.lift = undefined; this.movedAt = -1000; }
        const hideUpper = !!lift?.hideUpper;
        if (this.liftHidesUpper !== hideUpper) { this.liftHidesUpper = hideUpper; this.gridX = NaN; }
        const s = hideUpper ? { ...snapshot, flags: { ...snapshot.flags, R01_FALL: false } } : snapshot;
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const view = this.assets.content.views[this.mapId], map = this.assets.content.maps[this.mapId], p = hero.position!;
        const passage = mapPassage(scene.passage,this.mapId);
        const heroDisplay = lift?.position || passage?.position || this.movement.hero.sample(this.clock);
        const tankDisplay = passage?.mode === 'drive' ? passage.position : this.movement.tank.sample(this.clock);
        const camera = mapCamera(heroDisplay, view, COLS, ROWS), cameraX = camera.x, cameraY = camera.y;
        const gridX = Math.floor(cameraX), gridY = Math.floor(cameraY);
        this.layerRoots.forEach(root => root.setPosition(-Math.round((cameraX-gridX)*TILE),Math.round((cameraY-gridY)*TILE)));
        const phase = Math.floor(this.clock / 240) % 4;
        if (gridX !== this.gridX || gridY !== this.gridY) {
            this.gridX = gridX; this.gridY = gridY; this.waterTiles = [];
            const texture = this.assets.textures[view.atlas + '-atlas'];
            view.layers.forEach((layer, layerIndex) => {
                for (let i = 0; i < POOL_COLS * POOL_ROWS; i++) {
                    const node = this.tiles[layerIndex][i], x = i % POOL_COLS, y = Math.floor(i / POOL_COLS);
                    const gid = fieldTile(view,layer,map,s.flags,gridX+x,gridY+y,worldTiles);
                    node.active = !!gid; if (!gid) continue;
                    let id = gid - view.firstGid;
                    if (view.atlas === 'world') { const a = this.assets.content.waterAnimations.find(a => a.localId === id); if (a) { this.waterTiles.push({node,frames:a.frames}); id = a.frames[phase % a.frames.length].localId; } }
                    node.getComponent(Sprite)!.spriteFrame = this.spriteFrame(`${view.atlas}.${id}`, texture, { x: 1 + id % 16 * 34, y: 1 + Math.floor(id / 16) * 34, w: 32, h: 32 });
                }
            });
            this.waterPhase = phase;
        } else if (phase !== this.waterPhase) {
            this.waterPhase = phase;
            this.waterTiles.forEach(({node,frames}) => {
                const id = frames[phase % frames.length].localId;
                node.getComponent(Sprite)!.spriteFrame = this.spriteFrame(`world.${id}`,this.assets.textures['world-atlas'],{x:1+id%16*34,y:1+Math.floor(id/16)*34,w:32,h:32});
            });
        }
        const width = COLS*TILE, height = ROWS*TILE;
        this.drawCollisionDebug(map,s.flags,camera,width,height);
        const field = projectField(map,view,s,camera,heroDisplay,tankDisplay,width,height, { focusedId: this.frame.nearby[0]?.id, fieldObjects });
        this.parking.active = !!field.parking && !passage && !lift;
        if (field.parking) this.parking.setPosition(field.parking.x-width/2,height/2-field.parking.y);
        const mapLeft = (view.originX-cameraX)*TILE-width/2, mapTop = height/2-(view.originY-cameraY)*TILE;
        this.terrainInk.node.setPosition(mapLeft,mapTop);
        this.powerInk.node.setPosition(mapLeft,mapTop);
        const marks = this.terrain.sample(this.clock);
        if (marks !== this.terrainMarks) {
            this.terrainMarks = marks; this.terrainInk.clear();
            let previous = '';
            for (const r of marks) {
                if (r.color !== previous) {
                    if (previous) this.terrainInk.fill();
                    this.terrainInk.fillColor = new Color().fromHEX(r.color); previous = r.color;
                }
                this.terrainInk.rect(r.x-view.originX*TILE,view.originY*TILE-r.y-r.height,r.width,r.height);
            }
            if (previous) this.terrainInk.fill();
        }
        const power = this.factoryPower.sample(this.clock,!hideUpper);
        if (power !== this.powerMarks) {
            this.powerMarks = power;
            this.powerInk.clear();
            for (const r of power) {
                const color = new Color().fromHEX(r.color);
                color.a = Math.round(r.opacity*255);
                this.powerInk.fillColor = color;
                this.powerInk.rect(r.x-view.originX*TILE,view.originY*TILE-r.y-r.height,r.width,r.height);
                this.powerInk.fill();
            }
        }
        this.drawObjectNodes(field.objects,fieldTheme(map,p),width,height,!!lift);
        const moving = this.clock - this.movedAt < (this.continuous ? MAP_CONTINUOUS_PULSE_MS : MAP_MOVE_TAIL_MS);
        const movementMode = lift ? 'walk' : passage?.mode || this.movedMode;
        const driving = (passage ? passage.moving : moving || this.movement.tank.moving)
            && movementMode === 'drive' && hero.driver!.mode === 'drive';
        const walking = (lift?.moving ?? (passage ? passage.moving : moving || this.movement.hero.moving))
            && movementMode === 'walk' && hero.driver!.mode === 'walk';
        if (driving) this.trackClock += ms;
        if (walking) this.walkClock += ms;
        const directions = { north: 'up', east: 'right', south: 'down', west: 'left' } as const;
        for (const [node, pos, isTank] of [[this.actor, p, false], [this.vehicle, tank.position!, true]] as const) {
            node.active = isTank ? field.tankVisible : hero.driver!.mode === 'walk' && lift?.actorOpacity !== 0;
            const data = isTank ? this.assets.tank : this.assets.hero;
            const mode = isTank ? 'drive' : 'walk';
            const facing = !isTank && lift ? lift.facing :
                passage?.mode === mode ? passage.facing : (isTank ? this.movement.tank : this.movement.hero).facing(pos.facing);
            const heading = directions[facing];
            const tankPose = isTank ? tankMapPose(data, heading, this.trackClock, driving) : undefined;
            const r = tankPose?.frame || animationFrame(data, `escape.${heading}.${walking ? 'walk' : 'idle'}`,
                walking ? this.walkClock * MAP_MOVEMENT_FRAME_RATE : this.clock);
            const sprite = node.getComponent(Sprite)!;
            sprite.spriteFrame = this.spriteFrame(`${isTank ? 'tank' : 'hero'}.${r.x}.${r.y}`, this.assets.textures[isTank ? 'tank-map-atlas' : 'hero-atlas'], r);
            if (!isTank) {
                const alpha = Math.round((lift?.actorOpacity ?? 1) * 255);
                if (sprite.color.a !== alpha) sprite.color = new Color(255, 255, 255, alpha);
            }
            const display = isTank ? tankDisplay : heroDisplay;
            const yOffset = (tankPose?.yOffset ?? 0) + factoryRampOffset(map, display);
            const placement = mapUnitRect(display.x, display.y, cameraX, cameraY, yOffset);
            node.setPosition(placement.x + placement.w / 2 - COLS * TILE / 2,
                ROWS * TILE / 2 - placement.y - placement.h / 2);
            if (isTank) {
                const gun = tankMapGun(tank.vehicle!.secondaryGun, heading);
                const pose = node.active && gun.length ? heading : '';
                if (pose !== this.mountedPose) {
                    this.mountedGun.clear();
                    if (pose) for (const patch of gun) {
                        const rgb = parseInt(patch.color.slice(1), 16);
                        this.mountedGun.fillColor = new Color(rgb >> 16, rgb >> 8 & 255, rgb & 255);
                        this.mountedGun.rect(patch.x - TANK_MAP_SIZE / 2, TANK_MAP_SIZE / 2 - patch.y - patch.h, patch.w, patch.h);
                        this.mountedGun.fill();
                    }
                    this.mountedPose = pose;
                }
                const patches = tankTrackPatches(r, data.meta?.trackMotion, heading, this.trackClock * MAP_MOVEMENT_FRAME_RATE);
                this.trackNodes.forEach((patchNode, i) => {
                    const patch = patches[i]; patchNode.active = !!patch;
                    if (!patch) return;
                    const source = patch.source, target = patch.target;
                    patchNode.getComponent(Sprite)!.spriteFrame = this.spriteFrame(
                        `tread.${source.x}.${source.y}.${source.w}.${source.h}`, this.assets.textures['tank-map-atlas'], source);
                    patchNode.getComponent(UITransform)!.setContentSize(target.w * TANK_MAP_SCALE, target.h * TANK_MAP_SCALE);
                    patchNode.setPosition((target.x + target.w / 2 - 32) * TANK_MAP_SCALE, (32 - target.y - target.h / 2) * TANK_MAP_SCALE);
                });
            }
        }
        this.passageShade.clear();
        const shade = lift?.opacity ?? passage?.opacity;
        if (shade) {
            this.passageShade.fillColor = new Color(16,20,22,Math.round(255*shade));
            this.passageShade.rect(-width/2,-height/2,width,height);
            this.passageShade.fill();
        }
    }
    onDestroy(): void { this.off?.(); this.frames.forEach(frame => frame.destroy()); }
}
