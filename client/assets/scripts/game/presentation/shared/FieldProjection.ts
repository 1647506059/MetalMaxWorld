import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import type { Bounds, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { MapView } from '../../content/definitions/V1Content';
import { DIRECTIONS, HERO } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { nearVehicle } from '../../simulation/systems/VehicleSystem';
import { fieldConcealed, fieldPortrait } from './FieldGuide';
import { fieldSign, fieldSignLayout } from './FieldArt';
import type { FieldSign } from './FieldArt';
import { MAP_TILE_SIZE as TILE } from './MapScale';

export interface FieldTileSource {
    tileAt(layerName: string, x: number, y: number): number;
}

/** The empty corner of each interior atlas map uses that room's own unlit wall colour. */
export function fieldTile(view: MapView, layer: MapView['layers'][number], map: MapDefinition,
    flags: Readonly<Record<string, boolean>>, x: number, y: number, worldTiles?: FieldTileSource | null,
    coveredPickups?: ReadonlySet<number>): number {
    const gx = x - view.originX, gy = y - view.originY;
    if (gx < 0 || gx >= view.width || gy < 0 || gy >= view.height) return 0;
    if (fieldConcealed(map, flags, x, y)) return view.atlas === 'interior' && layer.name === 'Ground' ? layer.data[0] : 0;
    const index = gy * view.width + gx;
    const pickupFlag = layer.name === 'Decor' && view.pickupDecorFlags?.[index];
    if (pickupFlag && (flags[pickupFlag] || coveredPickups?.has(index))) return 0;
    const decorFlag = layer.name === 'Decor' && view.decorUnlockFlags?.[index];
    if (decorFlag && !flags[decorFlag]) return 0;
    return view.atlas === 'world' && worldTiles ? worldTiles.tileAt(layer.name, x, y) : layer.data[index] ?? 0;
}

type FieldObject = ReadonlyData<MapObject>;
interface FieldObjectView {
    id: string;
    index: number;
    center: Point;
    sign: FieldSign;
    portrait?: string;
    label?: Bounds;
    selected?: boolean;
}

const worldSignLayouts = new WeakMap<readonly FieldObject[], { map: MapDefinition; labels: readonly (Bounds | undefined)[] }>();

function anchoredSign(object: FieldObject, {width, height}: Pick<Bounds, 'width' | 'height'>): Bounds | undefined {
    if (!object.labelAnchor) return;
    const { x, y } = object.labelAnchor;
    return { x: Math.round((x + .5) * TILE - width / 2), y: Math.round((y + 1) * TILE + 4), width, height };
}

function worldSignLayout(map: MapDefinition, fieldObjects: readonly FieldObject[]): readonly (Bounds | undefined)[] {
    const existing = worldSignLayouts.get(fieldObjects);
    if (existing?.map === map) return existing.labels;

    const sites = fieldObjects.map(object => {
        const point = object.resident ?? object;
        const x = point.x * TILE + TILE / 2, y = point.y * TILE + TILE / 2;
        const portrait = fieldPortrait(object);
        const radius = portrait?.startsWith('r01_') ? 24 : TILE / 2;
        const sign = fieldSign(map, object);
        const size = sign.title || sign.imageKey ? fieldSignLayout(sign) : undefined;
        return { x, y, radius, portrait, size, anchored: size && anchoredSign(object, size) };
    });
    const occupied: Bounds[] = sites.flatMap(({ x, y, radius, portrait }) =>
        portrait ? [{ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius }] : []);
    sites.forEach(({anchored}) => { if (anchored) occupied.push(anchored); });
    const top = (map.originY ?? 0) * TILE, bottom = top + map.height * TILE;
    const labels = sites.map(({ x, y, radius, size, anchored }) => {
        if (!size) return undefined;
        if (anchored) return anchored;
        const {width,height} = size;
        const left = Math.round((x - width / 2) / 2) * 2;
        const gap = radius + 4;
        const above = { x: left, y: y - gap - height, width, height };
        const below = { ...above, y: y + gap };
        const preferred = above.y >= top ? above : below;
        const bounds = [preferred, preferred === above ? below : above].find(option =>
            option.y >= top && option.y + height <= bottom && !occupied.some(rect => overlaps(rect, option))) ?? preferred;
        occupied.push({ ...bounds, width: width + 2, height: height + 2 });
        return bounds;
    });
    worldSignLayouts.set(fieldObjects, { map, labels });
    return labels;
}
function overlaps(a: Bounds, b: Bounds): boolean {
    return a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y;
}
function distance(point: Point, object: FieldObject): number {
    return Math.max(object.x-point.x, point.x-object.x-object.width+1, 0)
        + Math.max(object.y-point.y, point.y-object.y-object.height+1, 0);
}

export function fieldVehicles(map: MapDefinition, s: ReadonlyData<Snapshot>, activeDisplay: Point = activeVehicle(s).position!) {
    const lead = activeVehicle(s);
    const activeId = lead.identity?.persistentId;
    const towId = s.ecs.entities.find(entry=>entry.components.identity?.persistentId === HERO)?.components.driver?.towedVehicleId;
    return s.ecs.entities.flatMap(({components}) => {
        const { identity, vehicle, position } = components;
        if (!identity || !vehicle || !position || position.mapId !== map.id
            || fieldConcealed(map, s.flags, position.x, position.y)) return [];
        const active = identity.persistentId === activeId;
        const towed = identity.persistentId === towId && lead.position?.mapId === map.id
            && position.x === lead.position.x && position.y === lead.position.y;
        const heading = DIRECTIONS[lead.position?.facing ?? position.facing];
        const trail = (map.vehicleFootprint || 1) * .8;
        const display = active ? activeDisplay : towed
            ? {x:activeDisplay.x-heading.x*trail,y:activeDisplay.y-heading.y*trail}
            : {x:position.x+(position.offsetX ?? 0),y:position.y+(position.offsetY ?? 0)};
        return [{ id: identity.persistentId, active, vehicle, position, display }];
    });
}

function actorFootprints(map: MapDefinition, s: ReadonlyData<Snapshot>, heroDisplay: Point, tankDisplay: Point): Bounds[] {
    const size = map.vehicleFootprint || 1;
    const vehicles = fieldVehicles(map,s,tankDisplay).map(entry => ({...entry.display, width:size, height:size}));
    const people = s.ecs.entities.flatMap(({components: actor}) => {
        if (!actor.position || actor.position.mapId !== map.id || fieldConcealed(map, s.flags, actor.position.x, actor.position.y)) return [];
        const id = actor.identity?.persistentId;
        if (actor.driver?.mode !== 'walk' || actor.partyMember?.recovery === 'carried') return [];
        const position = id === HERO ? heroDisplay : actor.position;
        return [{...position, width:1, height:1}];
    });
    return [...vehicles,...people];
}

export function pickupDecorUnderActors(map: MapDefinition, view: MapView, s: ReadonlyData<Snapshot>,
    heroDisplay: Point, tankDisplay: Point): ReadonlySet<number> {
    const tiles = view.pickupDecorFlags;
    if (!tiles) return new Set();
    const actors = actorFootprints(map,s,heroDisplay,tankDisplay);
    return new Set(Object.keys(tiles).map(Number).filter(index => {
        const x = view.originX + index % view.width, y = view.originY + Math.floor(index / view.width);
        return actors.some(actor => overlaps(actor,{x,y,width:1,height:1}));
    }));
}

/** Use top-left viewport pixels for sprites and labels on both hosts. */
export function projectField(map: MapDefinition, view: MapView, s: ReadonlyData<Snapshot>, camera: Point,
    heroDisplay: Point, tankDisplay: Point, width: number, height: number,
    { focusedId, signPlacement = 'viewport', fieldObjects = map.objects }: {
        focusedId?: string;
        signPlacement?: 'viewport' | 'world';
        fieldObjects?: readonly FieldObject[];
    } = {}) {
    const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
    const tank = activeVehicle(s).position!;
    const resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const vehicles = fieldVehicles(map,s,tankDisplay);
    const tankVisible = vehicles.some(vehicle => vehicle.active);
    const walking = hero.driver!.mode === 'walk';
    const rect = (point: Point): Bounds => ({
        x: Math.round((point.x-camera.x)*TILE), y: Math.round((point.y-camera.y)*TILE), width: TILE, height: TILE,
    });
    const occupied: Bounds[] = actorFootprints(map,s,heroDisplay,tankDisplay).map(actor => ({
        ...rect(actor), width: actor.width*TILE, height: actor.height*TILE,
    }));
    const objects: FieldObjectView[] = [];
    const candidates: Array<{ object: FieldObjectView; distance: number; fixedLabel?: Bounds }> = [];
    const worldLabels = signPlacement === 'world' ? worldSignLayout(map, fieldObjects) : undefined;
    const viewport = { x: 0, y: 0, width, height };
    fieldObjects.forEach((o,index) => {
        if (o.buried || (o.unlockFlag && !s.flags[o.unlockFlag]) || resolved.includes(o.id) || fieldConcealed(map,s.flags,o.x,o.y)) return;
        const r = rect(o.resident ?? o), portrait = fieldPortrait(o);
        const center = {x: r.x + TILE/2, y: r.y + TILE/2};
        const radius = portrait?.startsWith('r01_') ? 24 : TILE/2;
        const sign = fieldSign(map, o);
        const hasSign = !!(sign.title || sign.imageKey);
        const staticLabel = hasSign && (worldLabels?.[index] ?? (o.labelAnchor && anchoredSign(o, fieldSignLayout(sign))));
        const fixedLabel = staticLabel && {
            ...staticLabel, x: Math.round(staticLabel.x - camera.x * TILE), y: Math.round(staticLabel.y - camera.y * TILE),
        };
        const centerVisible = center.x >= 0 && center.x < width && center.y >= 0 && center.y < height;
        const labelVisible = !fixedLabel ? centerVisible : signPlacement === 'world' ? overlaps(fixedLabel, viewport)
            : fixedLabel.x >= 0 && fixedLabel.x + fixedLabel.width <= width && fixedLabel.y >= 0 && fixedLabel.y + fixedLabel.height <= height;
        if (!labelVisible && (center.x < -radius || center.x >= width+radius || center.y < -radius || center.y >= height+radius)) return;
        const object: FieldObjectView = { id: o.id, index, center, portrait, sign, selected: o.id === focusedId };
        objects.push(object);
        if (portrait) occupied.push({x:center.x-radius, y:center.y-radius, width:2*radius, height:2*radius});
        const d = distance(heroDisplay, o);
        if (hasSign && d <= (view.atlas === 'interior' ? 7 : 10) && labelVisible)
            candidates.push({object, distance:d, fixedLabel});
    });
    candidates.sort((a,b) => Number(b.object.selected)-Number(a.object.selected) || a.distance-b.distance || a.object.index-b.object.index);
    let signs = 0;
    for (const {object, fixedLabel} of candidates) {
        let options: Bounds[];
        if (fixedLabel) {
            options = [fixedLabel];
            if (object.sign.imageKey) {
                // A pickup marker stays tied to the item, but can yield to a passing sprite.
                const {x,y} = object.center, {width:w,height:h} = fixedLabel;
                const gap = TILE/2+4;
                options.push(
                    {x:Math.round(x-w/2),y:y+gap,width:w,height:h},
                    {x:x+gap,y:Math.round(y-h/2),width:w,height:h},
                    {x:x-gap-w,y:Math.round(y-h/2),width:w,height:h},
                );
            }
        }
        else {
            const { sign, center, portrait } = object;
            const { width: w, height: h } = fieldSignLayout(sign);
            if (w+8 > width) continue;
            const x = Math.max(4, Math.min(width-w-4, Math.round((center.x-w/2)/2)*2));
            const gap = (portrait?.startsWith('r01_') ? 24 : TILE/2) + 4;
            options = [center.y-gap-h, center.y+gap].map(y => ({ x, y: Math.round(y/2)*2, width:w, height:h }))
                .filter(({y}) => y >= 4 && y+h <= height-4);
        }
        for (const label of options) {
            const bounds = {...label, width:label.width+2, height:label.height+2};
            if (!overlaps(label,viewport) || occupied.some(r => overlaps(bounds,r))) continue;
            occupied.push(bounds); object.label = label; signs++; break;
        }
        if (signs >= 5) break;
    }
    const size = map.vehicleFootprint || 1;
    const canBoard = walking && tankVisible && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)
        && map.vehicleFootprint !== undefined && nearVehicle(hero.position!, tank, map.vehicleFootprint);
    const parking = canBoard ? {...rect(tankDisplay), width:size*TILE, height:size*TILE} : undefined;
    return {objects, vehicles, tankVisible, parking};
}

/** Two-pixel, inward-facing corner marks keep the terrain visible between the tracks. */
export function parkingCorners(area: Bounds): Bounds[] {
    const strips: Bounds[] = [];
    for (const left of [true,false]) for (const top of [true,false]) {
        const x = area.x + (left ? 1 : area.width-3), y = area.y + (top ? 1 : area.height-3);
        strips.push({x: left ? x : x-6, y, width:8, height:2}, {x, y: top ? y : y-6, width:2, height:8});
    }
    return strips;
}
