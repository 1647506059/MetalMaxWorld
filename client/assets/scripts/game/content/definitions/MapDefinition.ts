export type TravelMode = 'walk' | 'drive';
export type Facing = 'north' | 'east' | 'south' | 'west';
export interface Point { x: number; y: number; }
export interface Spawn extends Point { facing: Facing; }
export interface Bounds extends Point { width: number; height: number; }
/** Random encounters are suppressed only by an explicit authored marker. */
export interface SafeZone extends Bounds { id?: string; reason?: string; excludeRandomEncounters: boolean; }
export interface Portal extends Point {
    id: string;
    /** Play the walk or drive through the two sides of an authored doorway. */
    animate?: boolean;
    /** Optional walk-in area around the landmark coordinate, for multi-lane town gates. */
    trigger?: Bounds;
    targetMapId: string;
    targetSpawnId: string;
    returnSpawnId: string;
    requiresFlag?: string;
    requiresMode?: TravelMode;
    blockedText?: string;
}
export interface MapObject extends Bounds {
    buried?: true;
    transferPad?: true;
    memoryCenter?: true;
    recruitment?: 'mechanic' | 'fighter';
    recoveryPoint?: true;
    fieldAction?: 'rest' | 'salvage' | 'foot-cache' | 'camp-talk' | 'sign' | 'breach' | 'disable-cannon';
    id: string;
    kind: 'story' | 'facility' | 'visible-enemy' | 'direction' | 'landmark';
    label: string;
    flag?: string;
    /** Collect once, then remove the interaction and the object's Decor tile. */
    pickup?: boolean;
    text?: string;
    backgroundKey?: string;
    encounterTableId?: string;
    unlockFlag?: string;
    requiresFlag?: string;
    requiresMode?: TravelMode;
    grantItems?: string[];
    repeatText?: string;
    teleportSpawnId?: string;
    /** Anchor the caption below this tile, independent of the interaction bounds. */
    labelAnchor?: Point;
    /** Place the resident on their side of the counter while retaining a customer interaction point. */
    resident?: Point;
}
export interface EncounterZone extends Bounds {
    id: string;
    tableId: string;
    backgroundKey: string;
    enabled: boolean;
    unlockFlag?: string;
}
export interface FieldCannonZone extends Bounds {
    id: string;
    label: string;
    text: string;
    disabledFlag: string;
    damage: number;
}

export interface MapDefinition {
    id: string;
    /** Authored streaming grid size. Only maps declared here open a chunk window. */
    chunkSize?: number;
    sceneKey: string;
    title: string;
    parentTownId?: string;
    width: number;
    height: number;
    tileSize: number;
    contentVersion: string;
    previousContentVersions?: string[];
    /** Saved collision and entrances for each released layout of a remapped map. */
    previousLayouts?: Record<string, Pick<MapDefinition, 'walk' | 'drive' | 'portals'>>;
    originX?: number;
    originY?: number;
    vehicleFootprint?: number;
    safeZones?: SafeZone[];
    cannonZones?: FieldCannonZone[];
    evacuation?: { targetMapId: string; targetSpawnId: string; requiresFlag?: string };
    encounterRules?: { minSteps: number; maxSteps?: number; chance: number; graceSteps: number };
    walk: number[];
    drive: number[];
    /** Compact regional navigation index. Four row-major cells per hexadecimal digit, lowest bit first. */
    navigation?: { walk: string; drive: string };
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
type InteractionBounds = Bounds & Pick<MapObject, 'fieldAction' | 'resident'>;

/** A staffed counter has separate positions for the customer and the resident. */
export function residentPosition(object: Point & Pick<MapObject, 'fieldAction' | 'resident'>): Point | undefined {
    return object.resident ?? (object.fieldAction === 'camp-talk' ? {x:object.x,y:object.y} : undefined);
}

export function interactionInReach(object: InteractionBounds, p: Point, footprint = 1): boolean {
    if (p.x >= object.x-1 && p.x < object.x+object.width+1 && p.y >= object.y-1 && p.y < object.y+object.height+1) return true;
    const resident = residentPosition(object);
    if (!resident) return false;
    const dx = Math.max(p.x-resident.x,resident.x-(p.x+footprint-1),0);
    const dy = Math.max(p.y-resident.y,resident.y-(p.y+footprint-1),0);
    return dx+dy === 1;
}

export function residentBlocks(map: MapDefinition, p: Point, size: number, flags: Readonly<Record<string,boolean>> = {}): boolean {
    const occupied = {...p,width:size,height:size};
    return map.objects?.some(object => {
        const resident = residentPosition(object);
        const joined=object.recruitment==='mechanic' ? flags.PARTY_MECHANIC : object.recruitment==='fighter' && flags.PARTY_FIGHTER;
        return !!resident && !joined && (!object.unlockFlag || flags[object.unlockFlag]) &&
            contains(occupied,resident) &&
            !map.concealedAreas?.some(area => !flags[area.requiresFlag] && contains(area,resident));
    }) ?? false;
}
export function portalAt(map: MapDefinition, point: Point): Portal | undefined {
    return map.portals.find(portal => (portal.x === point.x && portal.y === point.y) || (portal.trigger && contains(portal.trigger,point)));
}
export interface LoadedCollision {
    canOccupy(x: number, y: number, mode: TravelMode, width?: number, height?: number): 'passable' | 'blocked' | 'unloaded';
    cell(x: number, y: number, mode: TravelMode): number | undefined;
}

export function mapCell(map: MapDefinition, index: number, mode: TravelMode): number | undefined {
    if (!Number.isSafeInteger(index) || index < 0 || index >= map.width * map.height) return;
    const cells = map[mode];
    if (cells.length) return cells[index];
    const digit = map.navigation?.[mode][Math.floor(index / 4)];
    if (digit === undefined) return;
    const value = Number.parseInt(digit, 16);
    if (Number.isNaN(value)) return;
    return (value >> (index % 4)) & 1;
}

export function passable(map: MapDefinition, p: Point, mode: TravelMode, collision?: LoadedCollision): boolean {
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) return false;
    const x = p.x - (map.originX || 0), y = p.y - (map.originY || 0);
    const size = mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    if (x < 0 || y < 0 || x + size > map.width || y + size > map.height) return false;
    if (collision) return collision.canOccupy(p.x, p.y, mode, size, size) === 'passable';
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        if (mapCell(map, (y + dy) * map.width + x + dx, mode) !== 1) return false;
    }
    return true;
}
export function movementBarrier(map:MapDefinition, p:Point, mode:TravelMode, flags:Readonly<Record<string,boolean>>,
    portal:Portal|null = portalAt(map,p) || null, collision?: LoadedCollision): {kind:'entry'|'terrain';text:string} | undefined {
    const size = mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    const gate = map.gates?.find(g => !flags[g.requiresFlag] && p.x < g.x+g.width && p.x+size > g.x &&
        p.y < g.y+g.height && p.y+size > g.y);
    if (gate) return {kind:'entry', text:gate.text};
    if (portal && ((portal.requiresFlag && !flags[portal.requiresFlag]) || (portal.requiresMode && portal.requiresMode !== mode)))
        return {kind:'entry', text:portal.blockedText || '入口还未开放，请先完成当前目标。'};
    if (residentBlocks(map,p,size,flags)) return {kind:'terrain',text:'前面有人。按 E 交谈。'};
    if (passable(map,p,mode,collision)) return;
    if (mode === 'drive' && passable(map,p,'walk',collision)) {
        const index = (p.y-(map.originY || 0))*map.width+p.x-(map.originX || 0);
        const driveCell = collision ? collision.cell(p.x, p.y, 'drive') : mapCell(map, index, 'drive');
        const text = !driveCell ? '前方只能步行。按 V 下车后可以通过。'
            : '前方空间不足，战车需要 '+size+'×'+size+' 格。请沿宽路行驶，或按 V 下车。';
        return {kind:'terrain',text};
    }
    return {kind:'terrain',text:'前方无法通行，请沿道路或通道绕行。'};
}
