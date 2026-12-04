import { contains, interactionInReach } from '../../content/definitions/MapDefinition';
import type { Bounds, EncounterZone, MapDefinition, MapObject, MapRegistry, Point } from '../../content/definitions/MapDefinition';
import { chapterNpcsData } from '../../content/registries/chapter-npcs.generated';
import { address, chunkKey, windowKeys } from '../../content/world/WorldGrid';
import type { WorldChunk, WorldChunkObject } from '../../content/world/WorldGrid';
import type { FieldEntityState } from '../contracts/Contracts';
import { copy, freeze, World } from './World';
import type { Entity, ReadonlyData } from './World';

const DEFAULT_CHUNK_SIZE = 32;
const capabilities = ['interaction', 'storyTrigger', 'visibleEncounter', 'pickup', 'npc'] as const;
type Capability = typeof capabilities[number];

export interface MapEntityProgress {
    flags: Readonly<Record<string, boolean>>;
    mapChanges: Readonly<Record<string, { readonly resolvedIds: readonly string[] }>>;
    fieldEntityStates?: ReadonlyData<Record<string, Record<string, FieldEntityState>>>;
}

export interface MapEntityStatus extends ReadonlyData<FieldEntityState> {
    resolved: boolean;
    unlocked: boolean;
    completed: boolean;
    concealed: boolean;
}

export interface ActiveMapEntities {
    chunkKeys: string[];
    entities: Array<{ id: string; definition: MapObject; capabilities: Capability[]; status: MapEntityStatus }>;
    wildCount: number;
}

export interface WildFieldEntity {
    id: string;
    zone: EncounterZone;
    status: ReadonlyData<MapEntityStatus>;
}
type EntityWorldChunk = WorldChunk & { readonly objects?: readonly WorldChunkObject[] };

interface MapObjectComponents {
    identity: { id: string; order: number };
    position: Point;
    definition: MapObject;
    bounds: Bounds;
    status: MapEntityStatus;
    interaction: true;
    storyTrigger: true;
    visibleEncounter: true;
    pickup: true;
    npc: { profileId?: string };
    wildEncounter: EncounterZone;
}

interface LoadedChunk {
    objects: readonly WorldChunkObject[];
    wild: Entity[];
}

interface MapIndex {
    map: MapDefinition;
    streamed: boolean;
    chunkSize: number;
    ecs: World<MapObjectComponents>;
    sourceById: Map<string, WorldChunkObject>;
    sourceChunks: Map<string, WorldChunkObject[]>;
    loadedChunks: Map<string, LoadedChunk>;
    byOrder: Map<number, Entity>;
    projection?: ReadonlyData<ActiveMapEntities>;
}

const noObjects: readonly WorldChunkObject[] = [];
const initialProgress: MapEntityProgress = { flags: {}, mapChanges: {} };

export type NearbyObject = Pick<MapObject, 'id' | 'label' | 'x' | 'y'>;

export function withinInteractionReach(bounds: Bounds, point: Point): boolean {
    return point.x >= bounds.x - 1 && point.x < bounds.x + bounds.width + 1
        && point.y >= bounds.y - 1 && point.y < bounds.y + bounds.height + 1;
}

function keysFor(bounds: Bounds, size: number): string[] {
    const left = Math.floor(bounds.x / size), right = Math.ceil((bounds.x + bounds.width) / size) - 1;
    const top = Math.floor(bounds.y / size), bottom = Math.ceil((bounds.y + bounds.height) / size) - 1;
    const keys: string[] = [];
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) keys.push(chunkKey(x, y));
    return keys;
}

function npcProfileId(map: MapDefinition, object: MapObject): string | undefined {
    const placements: Readonly<Record<string, string>> = chapterNpcsData.placements;
    return placements[map.id + '/' + object.id] || (map.parentTownId && placements[map.parentTownId + '/' + object.id]);
}

function objectCapabilities(map: MapDefinition, object: MapObject) {
    const profileId = npcProfileId(map, object);
    return {
        interaction: true as const,
        ...(object.kind === 'story' && { storyTrigger: true as const }),
        ...(object.kind === 'visible-enemy' && object.encounterTableId && { visibleEncounter: true as const }),
        ...(object.pickup && { pickup: true as const }),
        ...((profileId || object.resident || object.id.startsWith('npc.')) && { npc: { profileId } }),
    };
}

function statusFor(map: MapDefinition, id: string, progress: MapEntityProgress, resolvedIds: ReadonlySet<string>,
    object?: MapObject): MapEntityStatus {
    const resolved = resolvedIds.has(id);
    const flag = object?.flag || (object?.fieldAction === 'salvage' || object?.fieldAction === 'foot-cache' ? id : '');
    return {
        ...progress.fieldEntityStates?.[map.id]?.[id],
        resolved,
        completed: resolved || !!(flag && progress.flags[flag]),
        unlocked: !object?.unlockFlag || !!progress.flags[object.unlockFlag],
        concealed: !!object && !!map.concealedAreas?.some(area => !progress.flags[area.requiresFlag] && contains(area, object)),
    };
}

function boundsInChunk(bounds: Bounds, key: string, size: number): Bounds | undefined {
    const [cx, cy] = key.split(',').map(value => Number(value) * size);
    const x = Math.max(cx, bounds.x), y = Math.max(cy, bounds.y);
    const width = Math.min(cx + size, bounds.x + bounds.width) - x;
    const height = Math.min(cy + size, bounds.y + bounds.height) - y;
    if (width > 0 && height > 0) return { x, y, width, height };
}

/** Authored object catalog and the ECS columns currently loaded for each map. */
export class MapEntities {
    private readonly indexes = new Map<string, MapIndex>();
    private focusedMap?: MapIndex;

    constructor(maps: MapRegistry, streamedMapIds: readonly string[] = []) {
        for (const map of Object.values(maps)) {
            const streamed = streamedMapIds.includes(map.id);
            const chunkSize = map.chunkSize ?? DEFAULT_CHUNK_SIZE;
            if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error('Invalid entity chunk size for ' + map.id);
            const index: MapIndex = {
                map, streamed, chunkSize, ecs: new World(), sourceById: new Map(), sourceChunks: new Map(),
                loadedChunks: new Map(), byOrder: new Map(),
            };
            map.objects.forEach((object, order) => {
                const source = { order, object };
                if (!index.sourceById.has(object.id)) index.sourceById.set(object.id, source);
                const keys = new Set(keysFor(object, chunkSize));
                for (const point of [object.resident, object.labelAnchor]) {
                    if (point) for (const key of keysFor({ ...point, width: 1, height: 1 }, chunkSize)) keys.add(key);
                }
                for (const key of keys) {
                    const bucket = index.sourceChunks.get(key);
                    if (bucket) bucket.push(source); else index.sourceChunks.set(key, [source]);
                }
            });
            this.indexes.set(map.id, index);
            if (!streamed) this.load(index, index.sourceChunks, initialProgress);
        }
    }

    /** Open the world window before field queries. Passing chunks selects the committed physical window. */
    reconcile(mapId: string, point: Point, progress: MapEntityProgress, loadedChunks?: readonly EntityWorldChunk[]): void {
        const index = this.indexes.get(mapId);
        if (this.focusedMap && this.focusedMap !== index) this.load(this.focusedMap, new Map(), progress);
        this.focusedMap = index?.streamed ? index : undefined;
        if (!index) return;
        if (!index.streamed) {
            this.updateStatuses(index, progress);
            return;
        }
        const { map, chunkSize } = index;
        const bounds = { x: map.originX ?? 0, y: map.originY ?? 0, width: map.width, height: map.height };
        const window = new Map<string, readonly WorldChunkObject[]>();
        if (loadedChunks) {
            for (const chunk of loadedChunks) {
                if (chunk.worldId !== mapId) continue;
                if (chunk.size !== chunkSize) throw new Error('Entity chunk size mismatch for ' + chunk.key);
                if (!boundsInChunk(bounds, chunk.key, chunkSize)) continue;
                window.set(chunk.key, chunk.objects ?? index.sourceChunks.get(chunk.key) ?? noObjects);
            }
        } else {
            for (const key of windowKeys(Math.floor(point.x), Math.floor(point.y), 1, chunkSize)) {
                if (boundsInChunk(bounds, key, chunkSize)) window.set(key, index.sourceChunks.get(key) ?? noObjects);
            }
        }
        this.load(index, window, progress);
    }

    object(mapId: string, objectId: string): MapObject | undefined {
        const index = this.indexes.get(mapId);
        const source = index?.sourceById.get(objectId);
        const entity = source && index!.byOrder.get(source.order);
        return entity === undefined ? undefined : index!.ecs.get(entity, 'definition');
    }

    query(mapId: string, ...required: Capability[]): MapObject[] {
        const index = this.indexes.get(mapId);
        if (!index) return [];
        const { ecs } = index;
        return ecs.query('identity', 'definition', ...required)
            .map(entity => ({ order: ecs.get(entity, 'identity').order, object: ecs.get(entity, 'definition') }))
            .sort((a, b) => a.order - b.order).map(({ object }) => object);
    }

    /** Authored catalog queries for migrations and validation, independent of residency. */
    definitions(mapId: string, ...required: Capability[]): MapObject[] {
        const index = this.indexes.get(mapId);
        if (!index) return [];
        return index.map.objects.filter(object => {
            const provided = objectCapabilities(index.map, object);
            return required.every(capability => capability in provided);
        }).map(copy);
    }

    within(mapId: string, point: Point, margin: 0 | 1, ...required: Capability[]): MapObject[] {
        const index = this.indexes.get(mapId);
        if (!index) return [];
        const { ecs } = index;
        const match = margin === 0 ? contains : withinInteractionReach;
        return this.sourcesAt(index, point, margin).flatMap(order => {
            const entity = index.byOrder.get(order);
            return entity !== undefined && ecs.has(entity, ...required) && match(ecs.get(entity, 'bounds'), point)
                ? [ecs.get(entity, 'definition')] : [];
        });
    }

    interactionsNear(mapId: string, point: Point, footprint: number): MapObject[] {
        const index = this.indexes.get(mapId);
        if (!index) return [];
        const {ecs} = index;
        return this.sourcesAt(index,point,footprint).flatMap(order => {
            const entity = index.byOrder.get(order);
            if (entity === undefined || !ecs.has(entity,'interaction')) return [];
            const object = ecs.get(entity,'definition');
            return interactionInReach(object,point,footprint) ? [object] : [];
        });
    }

    wildAt(mapId: string, point: Point): WildFieldEntity[] {
        const index = this.indexes.get(mapId);
        if (!index?.streamed) return [];
        const { key } = address(Math.floor(point.x), Math.floor(point.y), index.chunkSize);
        const { ecs } = index;
        return (index.loadedChunks.get(key)?.wild ?? []).flatMap(entity =>
            ecs.has(entity, 'wildEncounter', 'bounds') && contains(ecs.get(entity, 'bounds'), point)
                ? [{
                    id: ecs.get(entity, 'identity').id,
                    zone: ecs.get(entity, 'wildEncounter'),
                    status: freeze(ecs.get(entity, 'status')),
                }] : []);
    }

    status(mapId: string, objectId: string): ReadonlyData<MapEntityStatus> | undefined {
        const index = this.indexes.get(mapId);
        const order = index?.sourceById.get(objectId)?.order;
        const entity = order === undefined ? undefined : index!.byOrder.get(order);
        return entity === undefined ? undefined : freeze(index!.ecs.get(entity, 'status'));
    }

    active(mapId: string): ReadonlyData<ActiveMapEntities> | undefined {
        const index = this.indexes.get(mapId);
        if (!index?.streamed) return undefined;
        if (!index.projection) {
            const { ecs, loadedChunks } = index;
            const entities = Array.from(index.byOrder).sort(([a], [b]) => a - b).map(([, entity]) => ({
                id: ecs.get(entity, 'identity').id,
                definition: ecs.get(entity, 'definition'),
                capabilities: capabilities.filter(capability => ecs.has(entity, capability)),
                status: ecs.get(entity, 'status'),
            }));
            index.projection = freeze({
                chunkKeys: Array.from(loadedChunks.keys()).sort((a, b) => {
                    const [ax, ay] = a.split(',').map(Number), [bx, by] = b.split(',').map(Number);
                    return ay - by || ax - bx;
                }),
                entities,
                wildCount: Array.from(loadedChunks.values()).reduce((total, chunk) => total + chunk.wild.length, 0),
            });
        }
        return index.projection;
    }

    private sourcesAt(index: MapIndex, point: Point, margin: number): number[] {
        const candidates = new Set<number>();
        const { chunkSize } = index;
        const left = Math.floor((point.x - margin) / chunkSize), right = Math.floor((point.x + margin) / chunkSize);
        const top = Math.floor((point.y - margin) / chunkSize), bottom = Math.floor((point.y + margin) / chunkSize);
        for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
            for (const source of index.loadedChunks.get(chunkKey(x, y))?.objects ?? []) candidates.add(source.order);
        }
        return Array.from(candidates).sort((a, b) => a - b);
    }

    private load(index: MapIndex, window: ReadonlyMap<string, readonly WorldChunkObject[]>, progress: MapEntityProgress): void {
        const { ecs, map, loadedChunks, byOrder } = index;
        if (window.size !== loadedChunks.size || Array.from(window).some(([key, objects]) => loadedChunks.get(key)?.objects !== objects)) {
            const wanted = new Map<number, MapObject>();
            for (const sources of window.values()) {
                for (const { order, object } of sources) if (!wanted.has(order)) wanted.set(order, object);
            }
            for (const [order, entity] of byOrder) if (!wanted.has(order)) {
                ecs.remove(entity);
                byOrder.delete(order);
            }
            for (const [key, chunk] of loadedChunks) if (!window.has(key)) {
                chunk.wild.forEach(entity => ecs.remove(entity));
                loadedChunks.delete(key);
            }
            const resolved = new Set(progress.mapChanges[map.id]?.resolvedIds);
            for (const [order, object] of wanted) if (!byOrder.has(order)) {
                const { x, y, width, height } = object;
                byOrder.set(order, ecs.create({
                    identity: { id: object.id, order },
                    position: object.resident ?? { x, y },
                    bounds: { x, y, width, height },
                    definition: object,
                    status: statusFor(map, object.id, progress, resolved, object),
                    ...objectCapabilities(map, object),
                }));
            }
            for (const [key, objects] of window) {
                const previous = loadedChunks.get(key);
                const wild = previous?.wild ?? (index.streamed ? this.loadWild(index, key, progress, resolved) : []);
                loadedChunks.set(key, { objects, wild });
            }
            ecs.flush();
            index.projection = undefined;
        }
        this.updateStatuses(index, progress);
    }

    private loadWild(index: MapIndex, key: string, progress: MapEntityProgress, resolved: ReadonlySet<string>): Entity[] {
        return (index.map.encounterZones ?? []).flatMap((zone, order) => {
            const bounds = boundsInChunk(zone, key, index.chunkSize);
            if (!bounds) return [];
            const id = 'wild:' + zone.id + ':' + key;
            return [index.ecs.create({
                identity: { id, order },
                bounds,
                wildEncounter: zone,
                status: statusFor(index.map, id, progress, resolved),
            })];
        });
    }

    private updateStatuses(index: MapIndex, progress: MapEntityProgress): void {
        const { ecs, map } = index;
        const resolved = new Set(progress.mapChanges[map.id]?.resolvedIds);
        let changed = false;
        for (const entity of ecs.query('identity', 'status')) {
            const { id } = ecs.get(entity, 'identity');
            const object = ecs.has(entity, 'definition') ? ecs.get(entity, 'definition') : undefined;
            const next = statusFor(map, id, progress, resolved, object);
            const current = ecs.get(entity, 'status');
            if (JSON.stringify(current) === JSON.stringify(next)) continue;
            ecs.set(entity, 'status', next);
            changed = true;
        }
        if (changed) {
            ecs.flush();
            index.projection = undefined;
        }
    }
}
