import { contains } from '../../content/definitions/MapDefinition';
import type { Bounds, MapDefinition, MapObject, MapRegistry, Point } from '../../content/definitions/MapDefinition';
import { World } from './World';
import type { Entity } from './World';

const CHUNK_SIZE = 16;

interface MapObjectComponents {
    definition: MapObject;
    bounds: Bounds;
    interaction: true;
    storyTrigger: true;
    visibleEncounter: true;
    pickup: true;
}
type Capability = Exclude<keyof MapObjectComponents, 'definition' | 'bounds'>;
interface MapIndex {
    ecs: World<MapObjectComponents>;
    byId: Map<string, Entity>;
    chunks: Map<string, Entity[]>;
}
export type NearbyObject = Pick<MapObject, 'id' | 'label' | 'x' | 'y'>;

export function withinInteractionReach(bounds: Bounds, point: Point): boolean {
    return point.x >= bounds.x - 1 && point.x < bounds.x + bounds.width + 1
        && point.y >= bounds.y - 1 && point.y < bounds.y + bounds.height + 1;
}

/** Runtime entities derived from authored map objects. Rebuild them from content on load. */
export class MapEntities {
    private readonly indexes = new Map<string, MapIndex>();

    constructor(maps: MapRegistry) {
        for (const map of Object.values(maps)) this.indexes.set(map.id, this.index(map));
    }

    object(mapId: string, objectId: string): MapObject | undefined {
        const index = this.indexes.get(mapId);
        const entity = index?.byId.get(objectId);
        return entity === undefined ? undefined : index!.ecs.get(entity, 'definition');
    }

    query(mapId: string, ...capabilities: Capability[]): MapObject[] {
        const index = this.indexes.get(mapId);
        if (!index) return [];
        return index.ecs.query('definition', ...capabilities).map(entity => index.ecs.get(entity, 'definition'));
    }

    /** Resolve nearby candidates against their exact bounds and retain source order. */
    within(mapId: string, point: Point, margin: 0 | 1, ...capabilities: Capability[]): MapObject[] {
        const index = this.indexes.get(mapId);
        if (!index) return [];
        const { ecs, chunks } = index;
        const candidates = new Set<Entity>();
        const left = Math.floor((point.x - margin) / CHUNK_SIZE);
        const right = Math.floor((point.x + margin) / CHUNK_SIZE);
        const top = Math.floor((point.y - margin) / CHUNK_SIZE);
        const bottom = Math.floor((point.y + margin) / CHUNK_SIZE);
        for (let y = top; y <= bottom; y++) {
            for (let x = left; x <= right; x++) {
                for (const entity of chunks.get(`${x},${y}`) || []) candidates.add(entity);
            }
        }
        const match = margin === 0 ? contains : withinInteractionReach;
        return [...candidates].sort((a, b) => a - b)
            .filter(entity => ecs.has(entity, ...capabilities) && match(ecs.get(entity, 'bounds'), point))
            .map(entity => ecs.get(entity, 'definition'));
    }

    private index(map: MapDefinition): MapIndex {
        const ecs = new World<MapObjectComponents>(), byId = new Map<string, Entity>(), chunks = new Map<string, Entity[]>();
        for (const definition of map.objects) {
            const { x, y, width, height } = definition;
            const entity = ecs.create({
                definition, bounds: { x, y, width, height }, interaction: true,
                ...(definition.kind === 'story' && { storyTrigger: true }),
                ...(definition.kind === 'visible-enemy' && definition.encounterTableId && { visibleEncounter: true }),
                ...(definition.pickup && { pickup: true }),
            });
            if (!byId.has(definition.id)) byId.set(definition.id, entity);
            const left = Math.floor(x / CHUNK_SIZE), right = Math.ceil((x + width) / CHUNK_SIZE) - 1;
            const top = Math.floor(y / CHUNK_SIZE), bottom = Math.ceil((y + height) / CHUNK_SIZE) - 1;
            for (let chunkY = top; chunkY <= bottom; chunkY++) {
                for (let chunkX = left; chunkX <= right; chunkX++) {
                    const key = `${chunkX},${chunkY}`;
                    const entries = chunks.get(key);
                    if (entries) entries.push(entity);
                    else chunks.set(key, [entity]);
                }
            }
        }
        ecs.flush();
        return { ecs, byId, chunks };
    }
}
