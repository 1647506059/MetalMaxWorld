export type TravelMode = 'walk' | 'drive';
export type Facing = 'north' | 'east' | 'south' | 'west';
export interface Point { x: number; y: number; }
export interface Spawn extends Point { facing: Facing; }
export interface Bounds extends Point { width: number; height: number; }
/** Random encounters are suppressed only by an explicit authored marker. */
export interface SafeZone extends Bounds { id?: string; reason?: string; excludeRandomEncounters: boolean; }
export interface Portal extends Point {
    id: string;
    targetMapId: string;
    targetSpawnId: string;
    returnSpawnId: string;
    requiresFlag?: string;
    requiresMode?: TravelMode;
    blockedText?: string;
}
export interface MapObject extends Bounds {
    fieldAction?: 'rest' | 'salvage' | 'foot-cache' | 'camp-talk' | 'sign';
    id: string;
    kind: 'story' | 'facility' | 'visible-enemy' | 'direction' | 'landmark';
    label: string;
    flag?: string;
    text?: string;
    backgroundKey?: string;
    encounterTableId?: string;
    unlockFlag?: string;
    requiresFlag?: string;
    requiresMode?: TravelMode;
    grantItems?: string[];
    repeatText?: string;
    teleportSpawnId?: string;
}
export interface EncounterZone extends Bounds {
    id: string;
    tableId: string;
    backgroundKey: string;
    enabled: boolean;
    unlockFlag?: string;
}
export interface MapDefinition {
    id: string;
    sceneKey: string;
    title: string;
    width: number;
    height: number;
    tileSize: number;
    contentVersion: string;
    originX?: number;
    originY?: number;
    vehicleFootprint?: number;
    safeZones?: SafeZone[];
    encounterRules?: { minSteps: number; maxSteps?: number; chance: number; graceSteps: number };
    walk: number[];
    drive: number[];
    spawns: Record<string, Spawn>;
    portals: Portal[];
    gates?: Array<Bounds & { requiresFlag: string; text: string }>;
    concealedAreas?: Array<Bounds & { requiresFlag: string }>;
    objects: MapObject[];
    encounterZones: EncounterZone[];
}
export type MapRegistry = Record<string, MapDefinition>;
export function isEncounterSafe(map: MapDefinition, p: Point): boolean {
    return !!map.safeZones?.some(zone => zone.excludeRandomEncounters === true && contains(zone, p));
}
export function contains(bounds: Bounds, p: Point): boolean {
    return p.x >= bounds.x && p.y >= bounds.y && p.x < bounds.x + bounds.width && p.y < bounds.y + bounds.height;
}
export function passable(map: MapDefinition, p: Point, mode: TravelMode): boolean {
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) return false;
    const x = p.x - (map.originX || 0), y = p.y - (map.originY || 0);
    const size = mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    if (x < 0 || y < 0 || x + size > map.width || y + size > map.height) return false;
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        if (map[mode][(y + dy) * map.width + x + dx] !== 1) return false;
    }
    return true;
}
