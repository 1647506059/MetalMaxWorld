import { address, decodeWorldChunk, windowKeys, WorldGrid } from '../content/world/WorldGrid';
import type { WorldChunk, WorldChunkPack } from '../content/world/WorldGrid';
import type { Position } from './contracts/Contracts';

export interface WorldTiles {
    tileAt(layerName: string, x: number, y: number): number;
}

export interface LoadedWorldWindow {
    readonly mapId: string;
    readonly center: string;
    readonly grid: WorldGrid;
    readonly chunks: readonly WorldChunk[];
    readonly tiles: Readonly<WorldTiles>;
}

export function prepareWorldWindow(pack: WorldChunkPack, current: LoadedWorldWindow | null, position: Position): LoadedWorldWindow | null {
    if (position.mapId !== pack.worldId) return null;
    const center = address(position.x, position.y, pack.size).key;
    if (current?.center === center && current.mapId === position.mapId) return current;
    if (!Object.prototype.hasOwnProperty.call(pack.chunks, center)) throw new Error('Uncharted world chunk ' + center);
    const keys = windowKeys(position.x, position.y, 1, pack.size).filter(key => Object.prototype.hasOwnProperty.call(pack.chunks, key));
    const grid = new WorldGrid(pack.worldId, pack.size, pack.tileSize);
    const chunks = keys.map(key => current?.grid.get(key) ?? decodeWorldChunk(pack, key));
    for (const chunk of chunks) grid.install(chunk);
    const layersByChunk = new Map(chunks.map(chunk => [chunk.key,
        new Map(chunk.layers.map(layer => [layer.name, layer.data]))]));
    const { size } = pack;
    const tiles = Object.freeze({
        tileAt(layerName: string, x: number, y: number): number {
            const chunkX = Math.floor(x / size), chunkY = Math.floor(y / size);
            const layer = layersByChunk.get(chunkX + ',' + chunkY)?.get(layerName);
            return layer?.[(y - chunkY * size) * size + x - chunkX * size] ?? 0;
        },
    });
    return { mapId: position.mapId, center, grid, chunks, tiles };
}
