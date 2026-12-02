import type { Bounds, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { MapView } from '../../content/definitions/V1Content';
import { HERO, TANK } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { nearVehicle } from '../../simulation/systems/VehicleSystem';
import { fieldConcealed, fieldPortrait, nearbyObjects } from './FieldGuide';
import { fieldSignHeight, fieldSignWidth } from './FieldArt';
import { MAP_TILE_SIZE as TILE } from './MapScale';

/** The empty corner of each interior atlas map uses that room's own unlit wall colour. */
export function fieldTile(view: MapView, layer: MapView['layers'][number], map: MapDefinition,
    flags: Readonly<Record<string, boolean>>, x: number, y: number): number {
    const gx = x - view.originX, gy = y - view.originY;
    if (gx < 0 || gx >= view.width || gy < 0 || gy >= view.height) return 0;
    if (fieldConcealed(map, flags, x, y)) return view.atlas === 'interior' && layer.name === 'Ground' ? layer.data[0] : 0;
    return layer.data[gy * view.width + gx];
}

interface FieldObjectView {
    index: number;
    center: Point;
    portrait?: string;
    label?: Bounds;
    selected?: boolean;
}
function overlaps(a: Bounds, b: Bounds): boolean {
    return a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y;
}
function distance(point: Point, object: MapObject): number {
    return Math.max(object.x-point.x, point.x-object.x-object.width+1, 0)
        + Math.max(object.y-point.y, point.y-object.y-object.height+1, 0);
}

/** Use top-left viewport pixels for sprites and labels on both hosts. */
export function projectField(map: MapDefinition, view: MapView, s: ReadonlyData<Snapshot>, camera: Point,
    heroDisplay: Point, tankDisplay: Point, width: number, height: number) {
    const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
    const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.position!;
    const resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const focused = nearbyObjects(map,s)[0]?.id;
    const tankVisible = tank.mapId === map.id && !fieldConcealed(map,s.flags,tank.x,tank.y);
    const walking = hero.driver!.mode === 'walk';
    const rect = (point: Point): Bounds => ({
        x: Math.round((point.x-camera.x)*TILE), y: Math.round((point.y-camera.y)*TILE), width: TILE, height: TILE,
    });
    const occupied: Bounds[] = [];
    if (walking) occupied.push(rect(heroDisplay));
    if (tankVisible) occupied.push(rect(tankDisplay));
    const objects: FieldObjectView[] = [];
    const candidates: Array<{ object: FieldObjectView; distance: number }> = [];
    map.objects.forEach((o,index) => {
        if ((o.unlockFlag && !s.flags[o.unlockFlag]) || resolved.includes(o.id) || fieldConcealed(map,s.flags,o.x,o.y)) return;
        const r = rect(o), portrait = fieldPortrait(o);
        const center = {x: r.x + TILE/2, y: r.y + TILE/2};
        const radius = portrait?.startsWith('r01_') ? 24 : TILE/2;
        if (center.x < -radius || center.x >= width+radius || center.y < -radius || center.y >= height+radius) return;
        const object: FieldObjectView = { index, center, portrait, selected: o.id === focused };
        objects.push(object);
        if (portrait) occupied.push({x:center.x-radius, y:center.y-radius, width:2*radius, height:2*radius});
        const d = distance(heroDisplay, o);
        if (d <= (view.atlas === 'interior' ? 7 : 10) && center.x >= 0 && center.x < width && center.y >= 0 && center.y < height)
            candidates.push({object, distance:d});
    });
    candidates.sort((a,b) => Number(b.object.selected)-Number(a.object.selected) || a.distance-b.distance || a.object.index-b.object.index);
    let signs = 0;
    for (const {object} of candidates) {
        const {index,center,portrait} = object, w = fieldSignWidth(map.objects[index].label), h = fieldSignHeight;
        if (w+8 > width) continue;
        const x = Math.max(4, Math.min(width-w-4, Math.round((center.x-w/2)/2)*2));
        const gap = (portrait?.startsWith('r01_') ? 24 : TILE/2) + 4;
        for (const y of [center.y-gap-h, center.y+gap]) {
            const anchor = Math.round(y/2)*2;
            const bounds = {x, y:anchor, width:w+2, height:h+2};
            if (anchor < 4 || anchor+h > height-4 || occupied.some(r => overlaps(bounds,r))) continue;
            occupied.push(bounds); object.label = {x,y:anchor,width:w,height:h}; signs++; break;
        }
        if (signs >= 5) break;
    }
    const size = map.vehicleFootprint || 1;
    const canBoard = walking && tankVisible && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)
        && size > 1 && nearVehicle(hero.position!, tank, size);
    const parking = canBoard ? {...rect(tankDisplay), width:size*TILE, height:size*TILE} : undefined;
    return {objects, tankVisible, parking};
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
