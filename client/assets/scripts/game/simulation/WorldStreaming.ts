import { address, windowKeys, WorldGrid } from '../content/world/WorldGrid';
import type { PlayableWorldChunk, WorldChunkManifest, WorldChunkSource } from '../content/world/WorldGrid';
import type { Position } from './contracts/Contracts';

export interface WorldTiles {
    tileAt(layerName: string, x: number, y: number): number;
}

export type WorldChunkCache = WorldChunkSource;

export class WorldChunksUnavailable extends Error {
    constructor(readonly position: Position, readonly keys: readonly string[]) {
        super('区域数据正在加载：' + keys.join(' / '));
        this.name = 'WorldChunksUnavailable';
    }
}

export interface LoadedWorldWindow {
    readonly mapId: string;
    readonly center: string;
    readonly grid: WorldGrid;
    readonly chunks: readonly PlayableWorldChunk[];
    readonly tiles: Readonly<WorldTiles>;
}

export function worldWindowKeys(manifest: WorldChunkManifest, position: Pick<Position, 'mapId' | 'x' | 'y'>): string[] {
    if (position.mapId !== manifest.worldId) return [];
    const center = address(position.x, position.y, manifest.size).key;
    if (!Object.prototype.hasOwnProperty.call(manifest.chunks, center)) throw new Error('Uncharted world chunk ' + center);
    return windowKeys(position.x, position.y, 1, manifest.size).filter(key => Object.prototype.hasOwnProperty.call(manifest.chunks, key));
}

export function prepareWorldWindow(cache: WorldChunkCache, current: LoadedWorldWindow | null, position: Position): LoadedWorldWindow | null {
    const { manifest } = cache;
    if (position.mapId !== manifest.worldId) return null;
    const center = address(position.x, position.y, manifest.size).key;
    if (current?.center === center && current.mapId === position.mapId) return current;
    const chunks: PlayableWorldChunk[] = [], missing: string[] = [];
    for (const key of worldWindowKeys(manifest, position)) {
        const chunk = current?.chunks.find(value => value.key === key) ?? cache.get(key);
        if (!chunk) { missing.push(key); continue; }
        if (chunk.key !== key) throw new Error('Chunk cache returned the wrong block for ' + key);
        chunks.push(chunk);
    }
    if (missing.length) throw new WorldChunksUnavailable(position, missing);
    const grid = new WorldGrid(manifest.worldId, manifest.size, manifest.tileSize);
    for (const chunk of chunks) grid.install(chunk);
    const layersByChunk = new Map(chunks.map(chunk => [chunk.key,
        new Map(chunk.layers.map(layer => [layer.name, layer.data]))]));
    const { size } = manifest;
    const tiles = Object.freeze({
        tileAt(layerName: string, x: number, y: number): number {
            const chunkX = Math.floor(x / size), chunkY = Math.floor(y / size);
            const layer = layersByChunk.get(chunkX + ',' + chunkY)?.get(layerName);
            return layer?.[(y - chunkY * size) * size + x - chunkX * size] ?? 0;
        },
    });
    return { mapId: position.mapId, center, grid, chunks, tiles };
}
