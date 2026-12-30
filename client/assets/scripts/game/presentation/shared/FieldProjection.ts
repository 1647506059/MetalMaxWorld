import { fieldContainer } from '../../content/definitions/MapDefinition';
import { chapterObjectLabel } from '../../simulation/ChapterDialogue';
import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import type { Bounds, Facing, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { MapView } from '../../content/definitions/V1Content';
import { DIRECTIONS, HERO, TANK } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { vehicleName } from '../../simulation/systems/VehicleSystem';
import { boardingVehicles } from '../../simulation/systems/ExpeditionSystem';
import { HUNTER_RECYCLER, hunterVehiclePending } from '../../simulation/HunterStart';
import { buriedSignalVisible, facedInteraction, fieldConcealed, fieldPortrait } from './FieldGuide';
import { fieldSign, fieldSignLayout, isChestTile, OPEN_CHEST_GID } from './FieldArt';
import type { FieldSign } from './FieldArt';
import { MAP_TILE_SIZE as TILE } from './MapScale';

export interface FieldTileSource {
    tileAt(layerName: string, x: number, y: number): number;
}

/** Project state changes onto their authored map layers. */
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
    const gid = view.atlas === 'world' && worldTiles ? worldTiles.tileAt(layer.name, x, y) : layer.data[index] ?? 0;
    if (view.atlas === 'town' && isChestTile(layer.name, gid)
        && map.objects.some(object => object.fieldAction === 'chest' && object.x === x && object.y === y && flags[object.id]))
        return OPEN_CHEST_GID;
    return gid;
}

type FieldObject = ReadonlyData<MapObject>;
interface FieldObjectView {
    id: string;
    index: number;
    center: Point;
    sign: FieldSign;
    portrait?: string;
    residentHeading?: 'up' | 'down' | 'left' | 'right';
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
        const radius = object.kind === 'visible-enemy' ? 24 : TILE / 2;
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

type FollowerPositions = ReadonlyMap<string,Point>;
export function fieldVehicles(map: MapDefinition, s: ReadonlyData<Snapshot>, activeDisplay: Point = activeVehicle(s).position!,
    followers?: FollowerPositions) {
    const lead = activeVehicle(s);
    const activeId = lead.identity?.persistentId;
    const towId = s.ecs.entities.find(entry=>entry.components.identity?.persistentId === HERO)?.components.driver?.towedVehicleId;
    return s.ecs.entities.flatMap(({components}) => {
        const { identity, vehicle, position } = components;
        if (!identity || !vehicle || !position || position.mapId !== map.id
            || (identity.persistentId === TANK && hunterVehiclePending(s.flags))
            || fieldConcealed(map, s.flags, position.x, position.y)) return [];
        const active = identity.persistentId === activeId;
        const towed = identity.persistentId === towId && lead.position?.mapId === map.id
            && position.x === lead.position.x && position.y === lead.position.y;
        const heading = DIRECTIONS[lead.position?.facing ?? position.facing];
        const trail = (map.vehicleFootprint || 1) * .8;
        const display = active ? activeDisplay : towed
            ? {x:activeDisplay.x-heading.x*trail,y:activeDisplay.y-heading.y*trail}
            : followers?.get(identity.persistentId) ?? {x:position.x+(position.offsetX ?? 0),y:position.y+(position.offsetY ?? 0)};
        return [{ id: identity.persistentId, templateId:identity.templateId, active, vehicle, position, display }];
    });
}

function actorFootprints(map: MapDefinition, s: ReadonlyData<Snapshot>, heroDisplay: Point, tankDisplay: Point,
    followers?: FollowerPositions): Bounds[] {
    const size = map.vehicleFootprint || 1;
    const vehicles = fieldVehicles(map,s,tankDisplay,followers).map(entry => ({...entry.display, width:size, height:size}));
    const people = s.ecs.entities.flatMap(({components: actor}) => {
        if (!actor.position || actor.position.mapId !== map.id || fieldConcealed(map, s.flags, actor.position.x, actor.position.y)) return [];
        const id = actor.identity?.persistentId;
        if (actor.driver?.mode !== 'walk' || actor.partyMember?.recovery === 'carried') return [];
        const position = id === HERO ? heroDisplay : (id ? followers?.get(id) : undefined) ?? actor.position;
        return [{...position, width:1, height:1}];
    });
    return [...vehicles,...people];
}

export function pickupDecorUnderActors(map: MapDefinition, view: MapView, s: ReadonlyData<Snapshot>,
    heroDisplay: Point, tankDisplay: Point, followers?: FollowerPositions): ReadonlySet<number> {
    const tiles = view.pickupDecorFlags;
    if (!tiles) return new Set();
    const actors = actorFootprints(map,s,heroDisplay,tankDisplay,followers);
    return new Set(Object.keys(tiles).map(Number).filter(index => {
        const x = view.originX + index % view.width, y = view.originY + Math.floor(index / view.width);
        return actors.some(actor => overlaps(actor,{x,y,width:1,height:1}));
    }));
}

/** Use top-left viewport pixels for sprites and labels on both hosts. */
export function projectField(map: MapDefinition, view: MapView, s: ReadonlyData<Snapshot>, camera: Point,
    heroDisplay: Point, tankDisplay: Point, width: number, height: number,
    { focusedId, signPlacement = 'viewport', fieldObjects = map.objects, followers }: {
        focusedId?: string;
        followers?: FollowerPositions;
        signPlacement?: 'viewport' | 'world';
        fieldObjects?: readonly FieldObject[];
    } = {}) {
    const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
    const resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const vehicles = fieldVehicles(map,s,tankDisplay,followers);
    const tankVisible = vehicles.some(vehicle => vehicle.active);
    const walking = hero.driver!.mode === 'walk';
    const rect = (point: Point): Bounds => ({
        x: Math.round((point.x-camera.x)*TILE), y: Math.round((point.y-camera.y)*TILE), width: TILE, height: TILE,
    });
    const occupied: Bounds[] = actorFootprints(map,s,heroDisplay,tankDisplay,followers).map(actor => ({
        ...rect(actor), width: actor.width*TILE, height: actor.height*TILE,
    }));
    const objects: FieldObjectView[] = [];
    const salvageVehicles: Array<{id:string; templateId:string; position:Point & {facing:Facing}; display:Point}> = [];
    const discoverable = chapterProgress.garageStock.filter(row => row.source==='discover' && row.mapId===map.id
        && s.flags[row.unlockFlag]
        && !s.ecs.entities.some(({components}) => components.vehicle && components.identity?.persistentId===row.id));
    const candidates: Array<{ object: FieldObjectView; distance: number; fixedLabel?: Bounds; salvage?: boolean }> = [];
    const worldLabels = signPlacement === 'world' ? worldSignLayout(map, fieldObjects) : undefined;
    // Crates and indoor furnishings are drawn into the map. Reveal their name only at the same
    // position and facing where the inspection command becomes available.
    const quietRoom = s.flags.R01_HUNTER_START && !!map.parentTownId;
    const settled = heroDisplay.x === hero.position!.x && heroDisplay.y === hero.position!.y;
    const inspectId = settled && focusedId
        ? facedInteraction(map,hero.position!,[focusedId],fieldObjects,'inspect')?.id : undefined;
    const viewport = { x: 0, y: 0, width, height };
    fieldObjects.forEach((o,index) => {
        if ((o.buried && !buriedSignalVisible(s,o.id)) || (o.unlockFlag && !s.flags[o.unlockFlag]) || resolved.includes(o.id) || fieldConcealed(map,s.flags,o.x,o.y)) return;
        const r = rect(o.resident ?? o), portrait = fieldPortrait(o);
        const center = {x: r.x + TILE/2, y: r.y + TILE/2};
        const radius = o.kind === 'visible-enemy' ? 24 : TILE/2;
        const container = fieldContainer(o);
        const sign = o.id === HUNTER_RECYCLER && hunterVehiclePending(s.flags) ? { title:'回收工' }
            : container ? {title:chapterObjectLabel(s.flags,o)} : fieldSign(map, o);
        const furnishing = !!container || quietRoom && o.kind === 'landmark' && !o.pickup;
        // Do not cover the valve, capstan and pump with overlapping names. Mark the mechanism in reach.
        const mechanism = o.id.startsWith('site.r09.') || o.id==='site.r10.sluice' || o.id==='site.r10.tracks';
        const hasSign = (!mechanism || o.id===focusedId) && (!furnishing || o.id === inspectId) && !!(sign.title || sign.imageKey);
        // A detected signal can sit directly under the player. Let its label move to the free side.
        const staticLabel = hasSign && !o.buried && !container && (worldLabels?.[index] ?? (o.labelAnchor && anchoredSign(o, fieldSignLayout(sign))));
        const fixedLabel = staticLabel && {
            ...staticLabel, x: Math.round(staticLabel.x - camera.x * TILE), y: Math.round(staticLabel.y - camera.y * TILE),
        };
        const centerVisible = center.x >= 0 && center.x < width && center.y >= 0 && center.y < height;
        const labelVisible = !fixedLabel ? centerVisible : signPlacement === 'world' ? overlaps(fixedLabel, viewport)
            : fixedLabel.x >= 0 && fixedLabel.x + fixedLabel.width <= width && fixedLabel.y >= 0 && fixedLabel.y + fixedLabel.height <= height;
        if (!labelVisible && (center.x < -radius || center.x >= width+radius || center.y < -radius || center.y >= height+radius)) return;
        const object: FieldObjectView = { id: o.id, index, center, portrait, sign, selected: o.id === (furnishing ? inspectId : focusedId) };
        const salvage = !o.buried && discoverable.find(row => row.objectId===o.id);
        if (salvage) {
            // Only map scenery. The normal acquisition command creates the actual vehicle.
            const display = {x:o.x,y:o.y};
            salvageVehicles.push({id:o.id,templateId:salvage.id,position:{...display,facing:'west'},display});
        }
        const person = o.resident ?? (o.id === HUNTER_RECYCLER || o.fieldAction === 'camp-talk' ? o : undefined);
        if (person && object.selected && settled) {
            // A counter or conversation area can be offset from the actual sprite.
            const dx = hero.position!.x - person.x, dy = hero.position!.y - person.y;
            object.residentHeading = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
        }
        objects.push(object);
        // Keep the neighbouring lid visible even when only the focused box has a caption.
        if (salvage || container) occupied.push(r);
        if (portrait || mechanism) occupied.push({x:center.x-radius, y:center.y-radius, width:2*radius, height:2*radius});
        const d = distance(heroDisplay, o);
        if (hasSign && d <= (view.atlas === 'interior' ? 7 : 10) && labelVisible)
            candidates.push({object, distance:d, fixedLabel, salvage:!!salvage});
    });
    if (s.map.wardEscort && map.id==='r08_ward') {
        const r=rect(s.map.wardEscort);
        objects.push({id:'escort.r08.patient',index:fieldObjects.length,portrait:'assistant',sign:{},selected:false,
            center:{x:r.x+TILE/2,y:r.y+TILE/2}});
    }
    candidates.sort((a,b) => Number(b.object.selected)-Number(a.object.selected) || a.distance-b.distance || a.object.index-b.object.index);
    let signs = 0;
    for (const {object, fixedLabel, salvage} of candidates) {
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
            const { sign, center } = object;
            const { width: w, height: h } = fieldSignLayout(sign);
            if (w+8 > width) continue;
            const x = Math.max(4, Math.min(width-w-4, Math.round((center.x-w/2)/2)*2));
            const gap = (fieldObjects[object.index].kind === 'visible-enemy' ? 24 : TILE/2) + 4;
            options = [center.y-gap-h, center.y+gap].map(y => ({ x, y: Math.round(y/2)*2, width:w, height:h }))
                .filter(({y}) => y >= 4 && y+h <= height-4);
        }
        if (salvage || fieldContainer(fieldObjects[object.index])) {
            // A player directly above or below a vehicle or box can block its usual label.
            const {x,y} = object.center, {width:w,height:h} = fieldSignLayout(object.sign);
            const sideGap = TILE/2+4;
            options.push({x:x+sideGap,y:Math.round(y-h/2),width:w,height:h},
                {x:x-sideGap-w,y:Math.round(y-h/2),width:w,height:h});
        }
        for (const label of options) {
            const bounds = {...label, width:label.width+2, height:label.height+2};
            if (!overlaps(label,viewport) || occupied.some(r => overlaps(bounds,r))) continue;
            occupied.push(bounds); object.label = label; signs++; break;
        }
        if (signs >= 5) break;
    }
    const size = map.vehicleFootprint || 1;
    const candidate = walking && vehicles.length && map.vehicleFootprint !== undefined
        ? boardingVehicles(s,map)[0] : undefined;
    const parked = candidate && vehicles.find(entry=>entry.id===candidate.id);
    const parking = parked ? {...rect(parked.display), width:size*TILE, height:size*TILE} : undefined;
    // Use the same vehicle that V will board or preselect. A single plate is enough, even in a full garage.
    let boarding: FieldObjectView | undefined;
    if (candidate && parking && settled && vehicles.length>1 && !s.pending && !s.battle) {
        const sign = {title:vehicleName(candidate.vehicle)+(candidate.vehicle.rental ? ' · 租' : '')};
        const {width:w,height:h} = fieldSignLayout(sign);
        const center = {x:parking.x+parking.width/2,y:parking.y+parking.height/2};
        const left = Math.round(center.x-w/2), top = Math.round(center.y-h/2);
        const choices = [
            {x:left,y:parking.y-h-4}, {x:left,y:parking.y+parking.height+4},
            {x:parking.x+parking.width+4,y:top}, {x:parking.x-w-4,y:top},
        ];
        const label = choices.map(pos=>({...pos,width:w,height:h})).find(box=>
            box.x>=4 && box.y>=4 && box.x+w<=width-4 && box.y+h<=height-4 &&
            !occupied.some(r=>overlaps({...box,width:w+2,height:h+2},r)));
        if (label) boarding = {id:'boarding.'+candidate.id,index:-1,center,sign,label,selected:true};
    }
    return {objects, vehicles, salvageVehicles, tankVisible, parking, boarding};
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
