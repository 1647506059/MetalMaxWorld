import type { MapDefinition, Point } from '../../content/definitions/MapDefinition';
import type { FieldDressing, FieldTheme } from './FieldArtTypes';
import { FC_MAP_CELL_PIXELS, MAP_PIXEL_SCALE, MAP_TILE_SIZE as TILE } from './MapScale';

const laboratory: FieldTheme = {kind:'factory', area:'设施', panel:'#252b24', line:'#697259', accent:'#d9bb7c'};
const assemblyFloor: FieldTheme = {kind:'factory', area:'工厂', panel:'#2b2b21', line:'#756a4d', accent:'#e2bc73'};

export function factoryFieldTheme(mapId: string): FieldTheme | undefined {
    if (mapId === 'r01_lab') return laboratory;
    if (mapId === 'r01_factory') return assemblyFloor;
    return undefined;
}

/** Follow the deck painted in build_chapter_interiors.py without moving the collision anchor. */
export function factoryRampOffset(map: MapDefinition, point: Point): number {
    if (map.id !== 'r01_factory') return 0;
    const exit = map.portals.find(portal => portal.id === 'portal.r01.surface');
    if (!exit) return 0;
    const across = Math.max(0, Math.min(1, 2 - Math.abs(point.y - exit.y)));
    const along = (point.x - exit.x + .5) * FC_MAP_CELL_PIXELS;
    const rise = Math.max(0, Math.min(1, (along + 28) / 38));
    return -Math.round(11 * MAP_PIXEL_SCALE * rise * across) || 0;
}

const steel = '#555b47';
const shadow = '#3c4136';
const edge = '#8a8564';
const amber = '#c3a464';
const enamel = '#a3aa7b';

function floorInk(marks: FieldDressing[], col: number, row: number, objectId?: string) {
    return (x: number, y: number, width: number, height: number, color: string): void => {
        marks.push({x:col*TILE+x, y:row*TILE+y, width, height, color, objectId});
    };
}

function rails(marks: FieldDressing[], x: number, y: number, width: number): void {
    const pen = floorInk(marks,x,y);
    for (let dx = 8; dx < width-8; dx += 20) {
        pen(dx,4,4,20,steel);
        pen(dx,6,2,16,edge);
    }
    for (const dy of [6,18]) {
        pen(0,dy,width,6,shadow);
        pen(4,dy,width-8,2,edge);
    }
    for (const dx of [0,width-8]) {
        pen(dx,2,8,26,shadow);
        pen(dx+2,6,4,18,amber);
    }
}

function bay(marks: FieldDressing[], x: number, y: number, width: number): void {
    const pen = floorInk(marks,x,y);
    pen(0,0,width,4,shadow);
    for (let dx = 2; dx < width-2; dx += 16) pen(dx,0,8,2,enamel);
    pen(0,-6,4,12,steel);
    pen(width-4,-6,4,12,steel);
}

function waypoint(marks: FieldDressing[], x: number, y: number, forward: boolean): void {
    const pen = floorInk(marks,x,y);
    for (let i = 0; i < 5; i++) {
        const dx = (forward ? i : 4-i)*2;
        pen(dx,2*i,4,2,shadow);
        pen(dx,16-2*i,4,2,shadow);
        pen(dx,2*i+2,2,2,amber);
        pen(dx,16-2*i,2,2,amber);
    }
}

function station(marks: FieldDressing[], map: MapDefinition, id: string, color: string, offsetY = 26): void {
    const object = map.objects.find(o => o.id === id);
    if (!object) return;
    const pen = floorInk(marks,object.x,object.y,object.id);
    const width = object.width*TILE-8;
    pen(4,offsetY,width,4,shadow);
    pen(6,offsetY,width-4,2,color);
    pen(4,offsetY-4,2,4,color);
    pen(width+2,offsetY-4,2,4,color);
}

function assemblyDressing(map: MapDefinition): FieldDressing[] {
    const marks: FieldDressing[] = [];
    rails(marks,6,14,25*TILE);
    bay(marks,19,5.5,6*TILE);
    bay(marks,27,3.5,4*TILE);
    bay(marks,20,18.5,8*TILE);
    waypoint(marks,4.5,13.25,false);
    station(marks,map,'chapter.r01.factory_switch',amber);
    station(marks,map,'chapter.r01.notebook',enamel);
    station(marks,map,'chapter.r01.plans',enamel);
    station(marks,map,'chapter.r01.cabinet',enamel);
    return marks;
}

function laboratoryDressing(map: MapDefinition): FieldDressing[] {
    const marks: FieldDressing[] = [];
    bay(marks,2.5,8.75,7*TILE);
    bay(marks,13,7.75,6*TILE);
    bay(marks,22.5,18.75,5*TILE);
    rails(marks,26,17.25,5*TILE);
    waypoint(marks,32,16.25,true);
    waypoint(marks,33,16.25,true);
    station(marks,map,'chapter.r01.record',enamel,30);
    station(marks,map,'chapter.r01.toolbag',amber,30);
    station(marks,map,'chapter.r01.bulkhead',amber,30);
    station(marks,map,'chapter.r01.power',enamel,30);
    station(marks,map,'chapter.r01.tank_terminal',enamel,30);
    return marks;
}

/** Physical floor markings share the map's original 2 px pixel grid. */
export function factoryFieldDressing(map: MapDefinition): readonly FieldDressing[] {
    if (map.id === 'r01_factory') return assemblyDressing(map);
    if (map.id === 'r01_lab') return laboratoryDressing(map);
    return [];
}
