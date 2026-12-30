import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { _decorator, Color, Component, Graphics, Label, Layers, Mask, Node, Rect, screen, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import type { GameApplication, GameUpdate } from '../../application/GameApplication';
import { fieldContainer } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import { AppContext } from '../../infrastructure/cocos/AppContext';
import type { V1Resources, FrameRect } from '../../infrastructure/cocos/V1Resources';
import { animationFrame } from '../../infrastructure/cocos/V1Resources';
import { HERO } from '../../simulation/contracts/Contracts';
import { tankTrackPatches } from '../shared/TankTrackMotion';
import { vehicleMapPose, vehiclePaint, tankMapGun, tankMapPose, TANK_MAP_SIZE, TANK_MAP_SCALE } from '../shared/TankMapPose';
import type { MapVehicleLayer } from '../shared/TankMapPose';
import { FC_MAP_CELL_PIXELS, gridGaitRate, gridStepSeconds, MAP_TILE_SIZE, MAP_UNIT_SIZE, MAP_GRID_STEP_GRACE_MS, MAP_CONTINUOUS_PULSE_MS,
    MAP_MOVE_REPEAT_SECONDS, MAP_MOVEMENT_FRAME_RATE, MapGait, mapMotionLift, mapPixelZoom, mapUnitRect } from '../shared/MapScale';
import { MapMovement, mapCamera, riderOffset } from '../shared/MapMovement';
import { mapPassage } from '../shared/MapPassage';
import { createLiftTravel, sampleLift } from '../shared/MapLift';
import { fieldTargets } from '../shared/FieldGuide';
import { TUG_WIDTH, TUG_HEIGHT, tugParts } from '../shared/HarborBattle';
import { fieldTile, parkingCorners, pickupDecorUnderActors, projectField } from '../shared/FieldProjection';
import { FieldTerrain } from '../shared/FieldTerrain';
import { FIELD_COLLISION_MARK, FIELD_COLLISION_TINT, FieldCollisionWindow, fieldCollisionColors, fieldCollisionKinds } from '../shared/FieldCollisionDebug';
import { FactoryFieldPower } from '../shared/FactoryFieldPower';
import { factoryRampOffset } from '../shared/FactoryFieldArt';
import { supplyChestGid, fieldAtlasRect, fieldInk, fieldSignLayout, fieldText, fieldTheme, paintFieldSign } from '../shared/FieldArt';
import type { FieldSign } from '../shared/FieldArt';
import type { CreatorViewport } from './CreatorViewport';
const { ccclass } = _decorator;
const TILE = MAP_TILE_SIZE;
const DEFAULT_WIDTH = 32*TILE, DEFAULT_HEIGHT = 18*TILE;
type WaterFrames = V1Resources['content']['waterAnimations'][number]['frames'];

interface ObjectNodes {
    definition: FieldSign;
    plate: Graphics;
    portrait?: { node: Node; key: string; tug?: boolean };
    style?: string;
}
interface FieldVehicleNodes {
    node: Node;
    weapons: readonly Node[];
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
    private readonly driveGait = new MapGait();
    private readonly walkGait = new MapGait();
    private movement = new MapMovement();
    private departureFrom?: Point;
    private lift: ReturnType<typeof createLiftTravel>;
    private liftHidesUpper = false;
    private frame?: GameUpdate;
    private focusedId?: string;
    private layerRoots: Node[] = [];
    private viewport!: Node;
    private backing!: Graphics;
    private layout?: () => CreatorViewport;
    private encounterVisible?: (id: string) => boolean;
    private viewportInputs?: { width:number; height:number; x:number; y:number; ratio:number; dpr:number };
    private rectWidth = DEFAULT_WIDTH;
    private rectHeight = DEFAULT_HEIGHT;
    private poolCols = 0;
    private poolRows = 0;
    private gridX = NaN;
    private coveredPickupKey = '';
    private gridY = NaN;
    private waterTiles: Array<{node:Node;sourceId:number}> = [];
    private waterAnimations = new Map<number, {frames:WaterFrames; duration:number}>();
    private waterFrames = new Map<number, number>();
    private trackNodes: Node[] = [];
    private frames = new Map<string, SpriteFrame>();
    private tiles: Node[][] = [];
    private actor!: Node;
    private vehicle!: Node;
    private vehicleWeapons: readonly Node[] = [];
    private fleetRoot!: Node;
    private readonly parkedVehicles = new Map<string, FieldVehicleNodes>();
    private companions: Node[] = [];
    private parking!: Node;
    private readonly probeMarks = new Map<string,Node>();
    private terrain = new FieldTerrain();
    private terrainInk!: Graphics;
    private terrainMarks?: ReturnType<FieldTerrain['sample']>;
    private collisionWindow = new FieldCollisionWindow();
    private collisionInk!: Graphics;
    private collisionCells?: ReturnType<FieldCollisionWindow['sample']>;
    private factoryPower = new FactoryFieldPower();
    private powerInk!: Graphics;
    private powerMarks?: ReturnType<FactoryFieldPower['sample']>;
    private workshopLampOn = false;
    private memorialDisplayed = false;
    private mountedGun!: Graphics;
    private mountedPose = '';
    private readonly supplyTiles = new Map<number,MapObject>();
    private objectSigns!: Node;
    private objectPortraits!: Node;
    private readonly objectNodes = new Map<string, ObjectNodes>();
    private passageShade!: Graphics;
    private defenseInk?: Graphics;
    private defenseStamp = '';
    private impactInk?: Graphics;
    private impactReadout?: Label;
    private impact?: { x: number; y: number; kind: string; damage: number; start: number };
    bind(mapId: string, app: Pick<GameApplication, 'subscribeUpdates'>, assets: V1Resources, layout?: () => CreatorViewport,
        encounterVisible?: (id: string) => boolean): void {
        this.off?.();
        this.encounterVisible = encounterVisible;
        this.assets = assets; this.mapId = mapId; this.layout = layout;
        this.viewport = new Node('MapViewport'); this.viewport.layer = Layers.Enum.DEFAULT; this.node.addChild(this.viewport);
        this.viewport.addComponent(UITransform).setContentSize(DEFAULT_WIDTH,DEFAULT_HEIGHT);
        this.viewport.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
        const backing = new Node('FieldBacking'); backing.layer = this.viewport.layer; this.viewport.addChild(backing);
        backing.addComponent(UITransform);
        this.backing = backing.addComponent(Graphics);
        const view = assets.content.views[mapId];
        for (const layer of view.layers) {
            const parent = new Node(layer.name); parent.layer = Layers.Enum.DEFAULT; this.viewport.addChild(parent);
            this.layerRoots.push(parent);
            this.tiles.push([]);
        }
        if (view.atlas === 'world') for (const { localId, frames } of assets.content.waterAnimations) {
            const duration = frames.reduce((sum, frame) => sum + frame.durationMs, 0);
            if (duration > 0) this.waterAnimations.set(localId, { frames, duration });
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
        // The floating sign may move away from the player. Mark the exact square beneath the actors.
        for (const site of assets.content.maps[mapId].objects) {
            if (!site.buried) continue;
            const mark = new Node('ProbeSignal');
            mark.layer = actors.layer;
            actors.addChild(mark);
            mark.addComponent(UITransform).setContentSize(TILE,TILE);
            const ink = mark.addComponent(Graphics);
            const corners = parkingCorners({x:-TILE/2,y:-TILE/2,width:TILE,height:TILE});
            for (const pad of [1,0]) {
                ink.fillColor = pad ? new Color(8,12,22) : new Color(255,225,126);
                for (const r of corners) ink.rect(r.x-pad,-r.y-r.height-pad,r.width+2*pad,r.height+2*pad);
                ink.fill();
            }
            mark.active = false;
            this.probeMarks.set(site.id,mark);
        }
        const detail = new Node('TerrainMarks'); detail.layer = actors.layer;
        (mapId === 'r01_lab' ? this.viewport : actors).addChild(detail);
        const terrainBounds = detail.addComponent(UITransform);
        terrainBounds.setAnchorPoint(0,1); terrainBounds.setContentSize(view.width*TILE,view.height*TILE);
        this.terrainInk = detail.addComponent(Graphics);
        const power = new Node('FactoryPower'); power.layer = actors.layer; actors.addChild(power);
        power.addComponent(UITransform).setContentSize(view.width*TILE,view.height*TILE);
        this.powerInk = power.addComponent(Graphics);
        const collision = new Node('CollisionDebugGrid'); collision.layer = this.viewport.layer; this.viewport.addChild(collision);
        collision.addComponent(UITransform);
        this.collisionInk = collision.addComponent(Graphics); collision.active = false;
        const map = assets.content.maps[mapId];
        if (map.gasZone || map.gates?.length || map.cannonZones?.length || map.objects.some(object => object.fieldAction === 'breach')) {
            const warnings = new Node('FieldDefenseWarnings'); warnings.layer = actors.layer; actors.addChild(warnings);
            this.defenseInk = warnings.addComponent(Graphics);

            const hit = new Node('FieldDefenseImpact'); hit.layer = this.viewport.layer; this.viewport.addChild(hit);
            this.impactInk = hit.addComponent(Graphics);
            const text = new Node('Damage'); text.layer = hit.layer; hit.addChild(text);
            text.setPosition(0,26);
            text.addComponent(UITransform).setContentSize(110,30);
            this.impactReadout = text.addComponent(Label);
            this.impactReadout.fontSize = 17;
            this.impactReadout.lineHeight = 20;
            this.impactReadout.horizontalAlign = 1;
            this.impactReadout.verticalAlign = 1;
            hit.active = false;
        }
        this.objectSigns = new Node('FieldObjectSigns'); this.objectSigns.layer = this.viewport.layer;
        this.viewport.addChild(this.objectSigns);
        this.objectPortraits = new Node('FieldObjectPortraits'); this.objectPortraits.layer = actors.layer;
        actors.addChild(this.objectPortraits);
        this.fleetRoot = new Node('FieldFleet'); this.fleetRoot.layer = actors.layer;
        actors.addChild(this.fleetRoot);
        this.companions = [0,1].map(index => {
            const node = this.sprite(actors, 'PartyMember' + index, MAP_UNIT_SIZE, MAP_UNIT_SIZE);
            node.active = false;
            return node;
        });
        this.vehicle = this.sprite(actors, 'LatestTank', TANK_MAP_SIZE, TANK_MAP_SIZE);
        for (let i = 0; i < 4; i++) this.trackNodes.push(this.sprite(this.vehicle, `TrackPatch.${i}`, 1, 1));
        const mount = new Node('SecondaryGun'); mount.layer = this.vehicle.layer; this.vehicle.addChild(mount);
        mount.addComponent(UITransform).setContentSize(TANK_MAP_SIZE, TANK_MAP_SIZE);
        this.mountedGun = mount.addComponent(Graphics);
        this.vehicleWeapons = this.vehicleWeaponNodes(this.vehicle);
        this.actor = this.sprite(actors, 'LatestHero', MAP_UNIT_SIZE, MAP_UNIT_SIZE);
        const shade = new Node('PassageShade'); shade.layer = this.viewport.layer; this.viewport.addChild(shade);
        shade.addComponent(UITransform);
        this.passageShade = shade.addComponent(Graphics);
        if (layout) this.refreshViewport();
        else this.resizeViewport(DEFAULT_WIDTH,DEFAULT_HEIGHT,1,0,0);
        this.supplyTiles.clear();
        for (const site of map.objects) {
            if (site.fieldAction !== 'chest' && fieldContainer(site))
                this.supplyTiles.set((site.y - view.originY) * view.width + site.x - view.originX,site);
        }
        const tileFlags = Array.from(new Set([
            ...(map.concealedAreas ?? []).map(area => area.requiresFlag),
            ...Object.values(view.pickupDecorFlags ?? {}),
            ...Object.values(view.decorUnlockFlags ?? {}),
            ...map.objects.filter(fieldContainer).map(site => site.flag ?? site.id),
        ]));
        this.off = app.subscribeUpdates(update => {
            const previous = this.frame;
            this.frame = update;
            const { snapshot, events } = update;
            if (previous?.worldTiles !== update.worldTiles ||
                tileFlags.some(flag => previous?.snapshot.flags[flag] !== snapshot.flags[flag])) this.gridX = NaN;
            const impact = events.find(event => event.data.mapId === mapId && typeof event.data.fieldImpact === 'string');
            if (impact && this.impactInk) {
                const { x, y, fieldImpact, damage } = impact.data;
                if (typeof x === 'number' && typeof y === 'number')
                    this.impact = { x, y, kind: String(fieldImpact), damage: typeof damage === 'number' ? damage : 0, start: this.clock };
            }
            const lift = events.find(event => event.type === 'LiftTravel');
            if (lift && snapshot.map.mapId === mapId)
                this.lift = createLiftTravel(lift.data, this.movement.hero.sample(this.clock), Date.now());
            this.movement.observe(snapshot, events, this.clock);
            const passage = update.scene.passage;
            if (passage?.phase === 'departure' && passage.mapId === mapId && !this.continuous) {
                // A whole-cell command has already committed the doorway tile. Start from its visible approach.
                if (previous?.scene.passage?.startedAt !== passage.startedAt) this.departureFrom = this.movement.hero.sample(this.clock);
            } else {
                this.departureFrom = undefined;
            }
            if (snapshot.map.mapId === mapId) {
                this.focusedId = fieldTargets(map,update).primary?.id;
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
            // The scene can subscribe before the battle overlay. Wait for both to observe
            // this update before hiding the map, and wake it as soon as combat ends.
            if (!snapshot.battle) this.node.active = true;
            for (const event of events) {
                if (event.type === 'Moved' || event.type === 'PositionAdvanced') {
                    this.continuous = event.type === 'PositionAdvanced';
                    this.movedAt = this.clock; this.movedMode = String(event.data.mode);
                } else if (event.type === 'Blocked' && this.continuous) this.movedAt = -1000;
            }
            if (events.some(e => ['TravelModeChanged', 'BattleFinished', 'TransitionCommitted',
                'TransitionAborted'].includes(e.type))) this.movedAt = -1000;
            if (previous?.snapshot.battle && !snapshot.battle && snapshot.map.mapId === mapId) {
                // An automatic return can wake the map after its update slot. Project the
                // committed camera now, before the previous encounter frame can be drawn.
                this.walkGait.reset(); this.driveGait.reset();
                this.drawFrame(0);
            }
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
        if (key && id==='enemy.r07.tug' && this.assets.textures.keeper) {
            // A single map object keeps the same interaction cell at the mooring.
            const hull = new Node(id+'.hull');
            hull.layer = this.objectPortraits.layer;
            this.objectPortraits.addChild(hull);
            hull.addComponent(UITransform).setContentSize(TUG_WIDTH,TUG_HEIGHT);
            hull.setScale(48/TUG_WIDTH,48/TUG_WIDTH,1);
            for (const piece of tugParts(false)) {
                const child = this.sprite(hull,'TugPart',piece.w,piece.h);
                child.setPosition(piece.x+piece.w/2,-TUG_HEIGHT/2-piece.y-piece.h/2);
                const image = child.getComponent(Sprite)!;
                const {x,y,w,h} = piece.frame;
                image.spriteFrame = this.spriteFrame(`tug-${piece.texture}-${x}-${y}-${w}-${h}`,
                    this.assets.textures[piece.texture],piece.frame);
                if (piece.tint) image.color = new Color().fromHEX(piece.tint);
            }
            portrait = {key,node:hull,tug:true};
        } else if (key) {
            const size = key.startsWith('r01_') || key === 'r03_windlock_keeper' ? 48 : TILE;
            portrait = { key, node: this.sprite(this.objectPortraits,id+'.sprite',size,key === 'r03_windlock_keeper' ? 32 : size) };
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
            if (portrait.tug) {
                portrait.node.setPosition(object.center.x-width/2+TILE*.625,height/2-object.center.y);
                continue;
            }
            portrait.node.setPosition(object.center.x-width/2,height/2-object.center.y);
            const index = Math.floor(this.clock/500)%2;
            const idle = '.'+(object.residentHeading ?? 'down')+'.idle.'+index;
            let tex = portrait.key+idle, rect = {x:0,y:0,w:32,h:32};
            if ((portrait.key === 'wenlan' || portrait.key === 'qiaolin') && this.assets.textures.companions) {
                tex = 'companions';
                rect = {x:0,y:portrait.key === 'wenlan' ? 0 : 32,w:32,h:32};
            } else if (portrait.key === 'wenlan' || portrait.key === 'qiaolin') {
                tex = 'guard'+idle;
            }
            if (portrait.key.startsWith('r01_') || portrait.key === 'r03_windlock_keeper') {
                const monster = this.assets.monsters.monsters.find(m => m.id === portrait.key)!;
                const frame = monster.frames[index % monster.frames.length].rect;
                tex = monster.texture || 'monsters-atlas';
                rect = {x:frame.x,y:frame.y,w:frame.width,h:frame.height};
            }
            const frameKey = portrait.key+':'+tex+':'+index;
            portrait.node.getComponent(Sprite)!.spriteFrame = this.spriteFrame(frameKey,this.assets.textures[tex],rect);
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
        if (!frame || frame.texture!==texture) {
            if (!frame) {
                frame = new SpriteFrame(); frame.packable = false; this.frames.set(key, frame);
            }
            frame.texture = texture;
            frame.rect = new Rect(r.x, r.y, r.w, r.h);
        }
        return frame;
    }
    private vehicleWeaponNodes(parent: Node): Node[] {
        return [0,1,2].map(index => {
            const node = this.sprite(parent,'Weapon.'+index,TANK_MAP_SIZE,TANK_MAP_SIZE);
            node.active = false;
            return node;
        });
    }
    private readonly paintColors = new Map<string,Color>();
    private paintVehiclePart(sprite: Sprite, paint?: string): void {
        // Only switch material when a reused node actually changes vehicles.
        if (sprite.grayscale !== !!paint) sprite.grayscale = !!paint;
        if (!paint) { sprite.color = Color.WHITE; return; }
        let color = this.paintColors.get(paint);
        if (!color) { color = new Color().fromHEX(paint); this.paintColors.set(paint,color); }
        sprite.color = color;
    }
    private drawVehicleWeapons(nodes: readonly Node[], layers: readonly MapVehicleLayer<Texture2D>[] | undefined): void {
        nodes.forEach((node,index) => {
            const layer = layers?.[index];
            node.active = !!layer;
            const sprite = node.getComponent(Sprite)!;
            if (!layer) { sprite.spriteFrame = null; return; }
            const {frame:r,texture,key,top} = layer;
            sprite.spriteFrame = this.spriteFrame(`${key}.${r.x}.${r.y}`,texture,r);
            this.paintVehiclePart(sprite,layer.paint);
            node.getComponent(UITransform)!.setContentSize(r.w*TANK_MAP_SCALE,r.h*TANK_MAP_SCALE);
            node.setPosition(0,(32-top-r.h/2)*TANK_MAP_SCALE);
        });
    }
    private refreshViewport(): void {
        if (!this.layout) return;
        const {map: rect, scale} = this.layout();
        this.setViewport(rect.width, rect.height, rect.x, rect.y, scale, screen.devicePixelRatio);
    }
    setViewport(width: number, height: number, x = 0, y = 0, pixelRatio = 1, devicePixelRatio = 1): void {
        if (width <= 0 || height <= 0 || !Number.isFinite(width + height + x + y)) return;
        const ratio = pixelRatio > 0 && Number.isFinite(pixelRatio) ? pixelRatio : 1;
        const dpr = devicePixelRatio > 0 && Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
        const previous = this.viewportInputs;
        if (previous?.width === width && previous.height === height && previous.x === x && previous.y === y &&
            previous.ratio === ratio && previous.dpr === dpr) return;
        this.viewportInputs = {width,height,x,y,ratio,dpr};
        const {content} = this.assets;
        const view = content.views[this.mapId], map = content.maps[this.mapId];
        const zoom = mapPixelZoom(width,height,ratio,dpr,!!map.chunkSize,view.atlas === 'interior',map.parentTownId ? view : undefined);
        this.resizeViewport(width / zoom, height / zoom, zoom, x, y);
    }
    private resizeViewport(width: number, height: number, zoom: number, x: number, y: number): void {
        this.viewport.setPosition(x,y);
        this.viewport.setScale(zoom,zoom,1);
        if (width === this.rectWidth && height === this.rectHeight && this.poolCols) return;
        this.rectWidth = width; this.rectHeight = height;
        this.poolCols = Math.ceil(width/TILE)+1; this.poolRows = Math.ceil(height/TILE)+1;
        for (const node of [this.viewport, this.backing.node, this.collisionInk.node, this.passageShade.node])
            node.getComponent(UITransform)!.setContentSize(width,height);
        this.backing.clear();
        const atlas = this.assets.content.views[this.mapId].atlas;
        this.backing.fillColor = new Color().fromHEX(atlas === 'interior' ? '#000000' : fieldInk);
        this.backing.rect(-width/2,-height/2,width,height); this.backing.fill();
        const count = this.poolCols*this.poolRows;
        this.tiles.forEach((pool, index) => {
            const parent = this.layerRoots[index];
            for (let i = pool.length; i < count; i++) pool.push(this.sprite(parent,`${parent.name}.${i}`,TILE,TILE));
            for (let i = 0; i < pool.length; i++) {
                const node = pool[i];
                if (i >= count) { node.active = false; continue; }
                node.setPosition((i % this.poolCols + .5) * TILE - width/2,height/2-(Math.floor(i/this.poolCols)+.5)*TILE);
            }
        });
        this.gridX = NaN; this.collisionCells = undefined;
    }
    private tileFrame(atlas: string, id: number): SpriteFrame {
        return this.spriteFrame(`${atlas}.${id}`,this.assets.textures[atlas+'-atlas'],fieldAtlasRect(id));
    }
    private updateWater(): void {
        for (const [sourceId, {frames,duration}] of this.waterAnimations) {
            let time = this.clock % duration;
            const selected = frames.find(frame => {
                if (time < frame.durationMs) return true;
                time -= frame.durationMs; return false;
            }) ?? frames[frames.length-1];
            if (this.waterFrames.get(sourceId) === selected.localId) continue;
            this.waterFrames.set(sourceId, selected.localId);
            for (const tile of this.waterTiles) if (tile.sourceId === sourceId)
                tile.node.getComponent(Sprite)!.spriteFrame = this.tileFrame('world',selected.localId);
        }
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
    /** A few rising embers over the closed fire line. The road and barricade remain map geometry. */
    private drawFireWarning(ink:Graphics,x:number,y:number,tick:number):void {
        const phase=tick%16;
        for (let i=0;i<8;i++) {
            const age=(phase+5*i)%16;
            const dx=x+3+((i*7+Math.floor(age/3))%26);
            const dy=y-24+age*3;
            if (age>=9) {
                const size=4+Math.floor((age-9)/2)*2;
                ink.fillColor=new Color(58,51,48,160-10*(age-9));
                ink.rect(dx-size/2,dy,size,size);ink.fill();
            } else {
                ink.fillColor=new Color(240,64+12*age,18,245);
                ink.rect(dx-3,dy,7,10);ink.fill();
                ink.fillColor=new Color(255,221,70);
                ink.rect(dx-1,dy,3,5);ink.fill();
            }
        }
        ink.fillColor=new Color(255,163,36,110);
        ink.rect(x,y-28,TILE,12);ink.fill();
    }
    private drawFieldDefense(map: MapDefinition, flags: Readonly<Record<string, boolean>>, camera: Point, width: number, height: number): void {
        const ink = this.defenseInk;
        if (!ink) return;
        const originX = map.originX ?? 0, originY = map.originY ?? 0;
        ink.node.setPosition((originX-camera.x)*TILE-width/2,height/2-(originY-camera.y)*TILE);
        const zones = (map.cannonZones ?? []).filter(zone => !flags[zone.disabledFlag]);
        const barriers = map.objects.filter(object => object.fieldAction === 'breach' && object.flag && !flags[object.flag]);
        const mist = map.gasZone && !flags[map.gasZone.disabledFlag] ? map.gasZone : undefined;
        const gates = (map.gates ?? []).filter(g => !flags[g.requiresFlag]);
        const fireTick = gates.some(g=>g.requiresFlag==='COAL_CLEARED') ? Math.floor(this.clock/120)%16 : -1;
        const stamp = zones.map(zone => zone.id).concat(barriers.map(object => object.id),
            gates.map(g=>g.requiresFlag),mist ? ['gas'] : [],fireTick>=0 ? ['embers'+fireTick] : []).join('/');
        if (stamp !== this.defenseStamp) {
            this.defenseStamp = stamp;
            ink.clear();
            const perimeter: Point[] = [];
            for (const zone of zones) {
                for (let y = zone.y; y < zone.y + zone.height; y++) {
                    for (let x = zone.x; x < zone.x + zone.width; x++) {
                        if (x !== zone.x && x !== zone.x + zone.width - 1 && y !== zone.y && y !== zone.y + zone.height - 1) continue;
                        const dx = (x-originX)*TILE, dy = (originY-y)*TILE;
                        perimeter.push({ x: dx, y: dy });
                    }
                }
            }
            ink.fillColor = new Color(89,49,33,200);
            for (const { x, y } of perimeter) {
                ink.rect(x+3,y-9,12,5);
                ink.rect(x+TILE-15,y-TILE+5,12,5);
            }
            ink.fill();
            ink.fillColor = new Color(252,213,113);
            for (const { x, y } of perimeter) {
                ink.rect(x+4,y-8,8,3);
                ink.rect(x+TILE-14,y-TILE+6,8,3);
            }
            ink.fill();
            if (mist) {
                ink.fillColor = new Color(139,220,145,62);
                ink.rect((mist.x-originX)*TILE,(originY-mist.y-mist.height)*TILE,mist.width*TILE,mist.height*TILE);
                ink.fill();
            }
            for (const object of [...barriers,...gates]) {
                const x = (object.x-originX)*TILE, y = (originY-object.y)*TILE;
                for (let dy = 0; dy < object.height; dy++) {
                    const top = y - dy*TILE;
                    ink.fillColor = new Color(51,49,42,252);
                    ink.rect(x+6,top-30,20,28); ink.fill();
                    ink.fillColor = new Color(146,112,60);
                    ink.rect(x+8,top-27,16,22); ink.fill();
                    ink.fillColor = new Color(224,188,95);
                    ink.rect(x+8,top-9,16,4); ink.rect(x+8,top-24,16,4); ink.fill();
                    if (object.requiresFlag==='COAL_CLEARED') this.drawFireWarning(ink,x,top,fireTick+object.x*7);
                }
            }
        }
        const particle = this.impactInk, readout = this.impactReadout, hit = this.impact;
        if (!particle || !readout) return;
        const age = hit ? this.clock - hit.start : Infinity;
        const duration = 1000;
        particle.node.active = !!hit && age < duration;
        if (!hit || age >= duration) { this.impact = undefined; return; }
        const x = (hit.x+.5-camera.x)*TILE-width/2, y = height/2-(hit.y+.5-camera.y)*TILE;
        particle.node.setPosition(x,y);
        particle.clear();
        particle.fillColor = new Color(246,164,48,Math.round(255*(1-age/duration)));
        const spread = 5+age/49;
        for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[.7,.7],[-.7,-.7]]) {
            particle.rect(dx*spread-2,dy*spread-2,4,4);
        }
        particle.fill();
        const labelY = 27+age/35, opacity = Math.round(255*(1-age/duration));
        const shortLabel = hit.kind === 'cannon' && hit.damage > 0;
        const plateWidth = shortLabel ? 55 : 91;
        particle.fillColor = new Color(45,28,23,opacity);
        particle.rect(-plateWidth/2,labelY-12,plateWidth,24);
        particle.fill();
        readout.string = hit.kind === 'breach' ? '路障已打开' : hit.kind === 'gas' ? '-'+hit.damage+' HP' : hit.damage ? '-' + hit.damage + ' SP' : '装甲耗尽';
        readout.color = new Color(255,222,135,opacity);
        readout.node.setPosition(0,labelY);
    }
    update(dt: number): void { this.drawFrame(Math.min(dt, 0.1) * 1000); }
    private drawFrame(ms: number): void {
        if (!this.frame || !this.actor) return;
        const { snapshot, scene, fieldObjects, worldTiles } = this.frame;
        this.clock += ms;
        if (snapshot.map.mapId !== this.mapId) return;
        this.refreshViewport();
        const lift = sampleLift(this.lift,this.mapId,Date.now());
        if (this.lift && !lift) { this.lift = undefined; this.movedAt = -1000; }
        const hideUpper = !!lift?.hideUpper;
        if (this.liftHidesUpper !== hideUpper) { this.liftHidesUpper = hideUpper; this.gridX = NaN; }
        const s = hideUpper ? { ...snapshot, flags: { ...snapshot.flags, R01_FALL: false } } : snapshot;
        const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = activeVehicle(s);
        const view = this.assets.content.views[this.mapId], map = this.assets.content.maps[this.mapId], p = hero.position!;
        const passage = mapPassage(scene.passage,this.mapId,Date.now(),this.departureFrom);
        const mount = !lift && !passage ? this.movement.sampleMount(this.clock) : undefined;
        const heroDisplay = lift?.position || passage?.position || mount?.position || this.movement.hero.sample(this.clock);
        const tankDisplay = passage?.mode === 'drive' ? passage.position : mount?.rolling ? mount.position : this.movement.tank.sample(this.clock);
        const width = this.rectWidth, height = this.rectHeight;
        const pixelsPerTile = this.viewportInputs ? FC_MAP_CELL_PIXELS : TILE;
        const followInterior = view.atlas === 'interior' && !map.parentTownId;
        const camera = mapCamera(heroDisplay,view,width/TILE,height/TILE,pixelsPerTile,followInterior), cameraX = camera.x, cameraY = camera.y;
        const gridX = Math.floor(cameraX), gridY = Math.floor(cameraY);
        const travellers = this.movement.sampleFollowers(this.clock);
        const coveredPickups = pickupDecorUnderActors(map,view,s,heroDisplay,tankDisplay,travellers);
        const coveredPickupKey = Array.from(coveredPickups).join(',');
        this.layerRoots.forEach(root => root.setPosition(-Math.round((cameraX-gridX)*TILE),Math.round((cameraY-gridY)*TILE)));
        this.updateWater();
        if (gridX !== this.gridX || gridY !== this.gridY || coveredPickupKey !== this.coveredPickupKey) {
            this.coveredPickupKey = coveredPickupKey;
            this.gridX = gridX; this.gridY = gridY; this.waterTiles = [];
            view.layers.forEach((layer, layerIndex) => {
                const cases = layer.name === 'Decor' && this.supplyTiles.size ? this.supplyTiles : undefined;
                for (let i = 0; i < this.poolCols * this.poolRows; i++) {
                    const node = this.tiles[layerIndex][i], x = i % this.poolCols, y = Math.floor(i / this.poolCols);
                    // These five sites share the town chest frames. Their map terrain and collisions stay intact.
                    const site = cases?.get((gridY+y-view.originY)*view.width+gridX+x-view.originX);
                    if (site && site.x === gridX+x && site.y === gridY+y) {
                        node.active = true;
                        node.getComponent(Sprite)!.spriteFrame = this.tileFrame('town',supplyChestGid(site,s.flags)! - 1);
                        continue;
                    }
                    const gid = fieldTile(view,layer,map,s.flags,gridX+x,gridY+y,worldTiles,coveredPickups);
                    node.active = !!gid; if (!gid) continue;
                    const id = gid - view.firstGid;
                    const animated = this.waterFrames.get(id);
                    if (animated !== undefined) this.waterTiles.push({node,sourceId:id});
                    node.getComponent(Sprite)!.spriteFrame = this.tileFrame(view.atlas,animated ?? id);
                }
            });
        }
        this.drawCollisionDebug(map,s.flags,camera,width,height);
        this.drawFieldDefense(map,s.flags,camera,width,height);
        const field = projectField(map,view,s,camera,heroDisplay,tankDisplay,width,height, { focusedId: this.focusedId, signPlacement:'world', fieldObjects, followers:travellers });
        for (const [id,mark] of this.probeMarks) {
            const center = field.objects.find(object=>object.id===id)?.center;
            mark.active = !!center && !passage && !lift;
            if (center) mark.setPosition(center.x-width/2,height/2-center.y);
        }
        this.parking.active = !!field.parking && !passage && !lift && !mount;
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
        const workshop = map.id === 'r01_town_room_father' && s.townLife?.workshopLamp
            ? map.objects.find(object => object.id === 'facility.r01.father')?.resident : undefined;
        const memorial = s.flags.RELIEF_MEMORIAL && map.objects.find(object => object.id === 'landmark.r01.relief_memorial');
        if (power !== this.powerMarks || !!workshop !== this.workshopLampOn || !!memorial !== this.memorialDisplayed) {
            this.powerMarks = power;
            this.workshopLampOn = !!workshop;
            this.memorialDisplayed = !!memorial;
            this.powerInk.clear();
            for (const r of power) {
                const color = new Color().fromHEX(r.color);
                color.a = Math.round(r.opacity*255);
                this.powerInk.fillColor = color;
                this.powerInk.rect(r.x-view.originX*TILE,view.originY*TILE-r.y-r.height,r.width,r.height);
                this.powerInk.fill();
            }
            if (memorial) {
                const x = (memorial.x-view.originX)*TILE, y = (view.originY-memorial.y)*TILE;
                this.powerInk.fillColor = new Color(86, 58, 28, 255);
                this.powerInk.rect(x+2,y-22,28,17); this.powerInk.fill();
                this.powerInk.fillColor = new Color(194, 143, 61, 255);
                this.powerInk.rect(x+4,y-20,24,13); this.powerInk.fill();
                this.powerInk.fillColor = new Color(236, 192, 102, 255);
                this.powerInk.rect(x+4,y-9,24,2); this.powerInk.fill();
                this.powerInk.fillColor = new Color(110, 71, 25, 255);
                this.powerInk.rect(x+8,y-14,16,2); this.powerInk.rect(x+9,y-18,14,2); this.powerInk.fill();
            }
            if (workshop) {
                // The workbench is immediately to the left of the father.
                const x = (workshop.x - view.originX - 1)*TILE, y = (view.originY - workshop.y)*TILE;
                this.powerInk.fillColor = new Color(255, 179, 82, 48);
                this.powerInk.rect(x - TILE/2, y - TILE, TILE*1.5, TILE);
                this.powerInk.fill();
                this.powerInk.fillColor = new Color(255, 214, 143, 94);
                this.powerInk.rect(x - TILE/8, y - TILE*5/8, TILE*3/4, TILE/2);
                this.powerInk.fill();
            }
        }
        const signs = field.boarding && this.parking.active ? [...field.objects,field.boarding] : field.objects;
        this.drawObjectNodes(signs,fieldTheme(map,p),width,height,!!lift);
        const stepSeconds = s.flags.R01_HUNTER_START ? gridStepSeconds(this.movedMode === 'drive') : MAP_MOVE_REPEAT_SECONDS;
        const movePulse = this.continuous ? MAP_CONTINUOUS_PULSE_MS : stepSeconds * 1000 + MAP_GRID_STEP_GRACE_MS;
        const moving = this.clock - this.movedAt < movePulse;
        const movementMode = lift ? 'walk' : passage?.mode || this.movedMode;
        const driving = (passage ? passage.moving : moving || this.movement.tank.moving)
            && movementMode === 'drive' && hero.driver!.mode === 'drive';
        const walking = (lift?.moving ?? (passage ? passage.moving : moving || this.movement.hero.moving))
            && movementMode === 'walk' && hero.driver!.mode === 'walk';
        const directions = { north: 'up', east: 'right', south: 'down', west: 'left' } as const;
        const gridGait = s.flags.R01_HUNTER_START && !lift && !passage && !this.continuous;
        const heroFacing = directions[this.movement.hero.facing(p.facing)];
        const tankFacing = directions[this.movement.tank.facing(tank.position!.facing)];
        const duration = (frames: readonly number[]) => frames.reduce((sum, value) => sum + value, 0);
        this.driveGait.advance(ms,driving,gridGait && driving
            ? gridGaitRate(true,duration(this.assets.tank.animations[tankFacing+'.drive'].durationsMs)) : 1);
        this.walkGait.advance(ms,walking,gridGait && walking
            ? gridGaitRate(false,duration(this.assets.hero.animations['escape.'+heroFacing+'.walk'].durationsMs)/2) : 1);
        const followers=s.ecs.entities.map(e=>e.components).filter(entry=>entry.partyMember && entry.driver?.mode==='walk' && entry.position?.mapId===this.mapId);
        this.companions.forEach((node,index)=>{
            const entry=followers[index];
            node.active=!!entry && !lift;
            if (!entry) return;
            const motion = travellers.get(entry.identity!.persistentId);
            const pos = motion ?? entry.position!, heading = directions[pos.facing];
            const r=animationFrame(this.assets.hero,'escape.'+heading+'.idle',this.clock);
            const sr=node.getComponent(Sprite)!;
            const companionTexture = this.assets.textures.companions;
            const companionFrame = {x:({down:0,left:1,up:2,right:3}[heading])*32,
                y:entry.partyMember!.role==='mechanic' ? 0 : 32,w:32,h:32};
            sr.spriteFrame=companionTexture
                ? this.spriteFrame('companion.'+companionFrame.x+'.'+companionFrame.y,companionTexture,companionFrame)
                : this.spriteFrame('hero.'+r.x+'.'+r.y,this.assets.textures['hero-atlas'],r);
            sr.color=entry.partyMember!.recovery ? new Color(168,170,174,180)
                : companionTexture ? Color.WHITE : entry.partyMember!.role==='mechanic' ? new Color(201,219,163) : new Color(244,185,160);
            const strideLift = motion?.moving ? mapMotionLift(motion.phase,1,1) : 0;
            const rect=mapUnitRect(pos.x,pos.y,cameraX,cameraY,factoryRampOffset(map,pos)-strideLift,pixelsPerTile);
            node.setPosition(rect.x+rect.w/2-width/2,height/2-rect.y-rect.h/2);
        });
        const parked = [...field.salvageVehicles, ...field.vehicles.filter(entry => !entry.active)];
        const visibleIds = new Set(parked.map(entry => entry.id));
        for (const [id,{node}] of this.parkedVehicles) {
            if (visibleIds.has(id)) continue;
            node.destroy(); this.parkedVehicles.delete(id);
        }
        this.fleetRoot.active = !lift;
        for (const entry of parked) {
            let nodes = this.parkedVehicles.get(entry.id);
            if (!nodes) {
                const node = this.sprite(this.fleetRoot, 'Vehicle.'+entry.id,TANK_MAP_SIZE,TANK_MAP_SIZE);
                nodes = {node,weapons:this.vehicleWeaponNodes(node)};
                this.parkedVehicles.set(entry.id,nodes);
            }
            const {node,weapons} = nodes;
            const motion = travellers.get(entry.id);
            const heading = directions[motion?.facing ?? entry.position.facing];
            const driveTime = motion?.moving
                ? motion.phase * duration(this.assets.tank.animations[heading+'.drive'].durationsMs) / MAP_MOVEMENT_FRAME_RATE : 0;
            const model = vehicleMapPose(this.assets.textures,entry.templateId,
                'vehicle' in entry ? entry.vehicle : undefined,heading,driveTime,!!motion?.moving);
            const pose = model ?? tankMapPose(this.assets.tank,heading,driveTime,!!motion?.moving);
            const r = pose.frame;
            node.active = true;
            const sprite = node.getComponent(Sprite)!;
            sprite.spriteFrame = this.spriteFrame((model?.key ?? 'tank')+'.'+r.x+'.'+r.y,
                model?.texture ?? this.assets.textures['tank-map-atlas'], r);
            this.paintVehiclePart(sprite,model?.paint ?? vehiclePaint(entry.templateId));
            this.drawVehicleWeapons(weapons,model?.layers);
            const rect = mapUnitRect(entry.display.x,entry.display.y,cameraX,cameraY,
                (pose.yOffset ?? 0) + factoryRampOffset(map,entry.display),pixelsPerTile);
            node.setPosition(rect.x + rect.w/2 - width/2, height/2 - rect.y - rect.h/2);
        }
        for (const [node, pos, isTank] of [[this.actor, p, false], [this.vehicle, tank.position!, true]] as const) {
            node.active = isTank ? field.tankVisible : mount ? mount.hatch < .94
                : hero.driver!.mode === 'walk' && lift?.actorOpacity !== 0;
            const data = isTank ? this.assets.tank : this.assets.hero;
            const mode = isTank ? 'drive' : 'walk';
            const facing = !isTank && mount ? mount.facing : !isTank && lift ? lift.facing :
                passage?.mode === mode ? passage.facing : (isTank ? this.movement.tank : this.movement.hero).facing(pos.facing);
            const heading = directions[facing];
            const model = isTank ? vehicleMapPose(this.assets.textures,tank.identity?.templateId,tank.vehicle,
                heading,this.driveGait.elapsed,driving,this.driveGait.strength) : undefined;
            const tankPose = isTank ? model ?? tankMapPose(data, heading, this.driveGait.elapsed, driving, this.driveGait.strength) : undefined;
            const stepping = !isTank && (!!mount || this.walkGait.strength > 0);
            const clipName = `escape.${heading}.${stepping ? 'walk' : 'idle'}`;
            const stepMs = stepping ? duration(data.animations[clipName].durationsMs) / 2 : 0;
            const walkTime = mount ? mount.progress*stepMs : this.walkGait.elapsed;
            const r = tankPose?.frame || animationFrame(data,clipName,stepping ? walkTime : this.clock);
            const sprite = node.getComponent(Sprite)!;
            sprite.spriteFrame = this.spriteFrame(`${model?.key ?? (isTank ? 'tank' : 'hero')}.${r.x}.${r.y}`,
                model?.texture ?? this.assets.textures[isTank ? 'tank-map-atlas' : 'hero-atlas'], r);
            if (!isTank) {
                const alpha = Math.round((lift?.actorOpacity ?? 1) * 255);
                if (sprite.color.a !== alpha) sprite.color = new Color(255, 255, 255, alpha);
            }
            const display = isTank ? tankDisplay : heroDisplay;
            // The four walk frames contain two steps. Keep the lift continuous across both contacts.
            const stepLift = !mount && stepMs ? mapMotionLift(walkTime,stepMs,this.walkGait.strength) : 0;
            const yOffset = (tankPose?.yOffset ?? -stepLift) + factoryRampOffset(map, display);
            const placement = mapUnitRect(display.x, display.y, cameraX, cameraY, yOffset, pixelsPerTile);
            const offset = !isTank && s.flags.R01_HUNTER_START && field.tankVisible && !lift && !passage
                ? riderOffset(heroDisplay,tankDisplay,mount?.hatch) : undefined;
            node.setPosition(placement.x + placement.w / 2 - width / 2 + (offset?.x ?? 0),
                height / 2 - placement.y - placement.h / 2 - (offset?.y ?? 0));
            if (isTank) {
                this.paintVehiclePart(sprite,model?.paint ?? vehiclePaint(tank.identity?.templateId));
                this.drawVehicleWeapons(this.vehicleWeapons,node.active ? model?.layers : undefined);
                const gun = model ? [] : tankMapGun(tank.vehicle!.secondaryGun, heading);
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
                const patches = model ? [] : tankTrackPatches(r, data.meta?.trackMotion, heading, this.driveGait.elapsed * MAP_MOVEMENT_FRAME_RATE);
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
    lateUpdate(): void {
        const battle = this.frame?.snapshot.battle;
        if (battle && !this.encounterVisible?.(battle.id)) this.node.active = false;
    }
    onDestroy(): void { this.off?.(); this.frames.forEach(frame => frame.destroy()); }
}
