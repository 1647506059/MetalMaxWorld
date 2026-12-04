import type { MapObject } from '../definitions/MapDefinition';

/** Engine-free global coordinates and chunk cache. A chunk edge is never a portal. */
export interface TileLayer { readonly name: string; readonly data: readonly number[]; }
export interface WorldChunk {
    readonly worldId: string;
    readonly key: string;
    readonly chunkX: number;
    readonly chunkY: number;
    readonly originX: number;
    readonly originY: number;
    readonly size: number;
    readonly tileSize: number;
    readonly walk: readonly number[];
    readonly drive: readonly number[];
    readonly layers: readonly TileLayer[];
}
export interface WorldChunkObject {
    readonly order: number;
    readonly object: MapObject;
}

export interface PlayableWorldChunk extends WorldChunk {
    readonly objects: readonly WorldChunkObject[];
}

/** Lightweight index for independently loaded world chunk resources. */
export interface WorldChunkManifest {
    readonly worldId: string;
    readonly size: number;
    readonly tileSize: number;
    readonly chunks: Readonly<Record<string, string>>;
}

/** Synchronous access to chunks already preloaded by the host. */
export interface WorldChunkSource {
    readonly manifest: WorldChunkManifest;
    get(key: string): PlayableWorldChunk | undefined;
}

function validateChunkPayload(worldId: string, size: number, tileSize: number, key: string, input: unknown): PlayableWorldChunk {
    const chunk = input as PlayableWorldChunk | null;
    const [chunkX, chunkY] = key.split(',').map(Number);
    if (!chunk || typeof chunk !== 'object' || !Number.isSafeInteger(chunkX) || !Number.isSafeInteger(chunkY) ||
        chunk.key !== key || chunk.worldId !== worldId || chunk.size !== size || chunk.tileSize !== tileSize ||
        chunk.chunkX !== chunkX || chunk.chunkY !== chunkY || chunk.originX !== chunkX * size ||
        chunk.originY !== chunkY * size || !Array.isArray(chunk.objects) || !Array.isArray(chunk.layers)) {
        throw new Error('Invalid playable world chunk ' + key);
    }
    const count = size * size;
    for (const values of [chunk.walk, chunk.drive]) {
        if (!Array.isArray(values) || values.length !== count || values.some((v: number) => v !== 0 && v !== 1))
            throw new Error('Invalid collision data in ' + key);
    }
    for (const layer of chunk.layers) {
        if (!layer || typeof layer.name !== 'string' || !layer.name || !Array.isArray(layer.data) ||
            layer.data.length !== count || layer.data.some((v: number) => !Number.isSafeInteger(v) || v < 0))
            throw new Error('Invalid tile layer in ' + key);
    }
    let previousOrder = -1;
    for (const entry of chunk.objects) {
        const object = entry?.object;
        if (!object || !Number.isSafeInteger(entry.order) || entry.order <= previousOrder ||
            typeof object.id !== 'string' || !object.id ||
            ![object.x, object.y, object.width, object.height].every(Number.isFinite) ||
            object.width <= 0 || object.height <= 0) throw new Error('Invalid chunk object in ' + key);
        previousOrder = entry.order;
    }
    return chunk;
}

export function validateWorldChunk(manifest: WorldChunkManifest, key: string, input: unknown): PlayableWorldChunk {
    if (!manifest || typeof manifest.worldId !== 'string' || !manifest.worldId ||
        !Number.isSafeInteger(manifest.size) || manifest.size < 1 ||
        !Number.isSafeInteger(manifest.tileSize) || manifest.tileSize < 1 ||
        typeof key !== 'string' || !/^-?\d+,-?\d+$/.test(key) ||
        !Object.prototype.hasOwnProperty.call(manifest.chunks, key)) throw new Error('Missing world chunk ' + key);
    const [x, y] = key.split(',').map(Number);
    const expectedPath = `world-chunks/chunk_${x}_${y}`;
    if (manifest.chunks[key] !== expectedPath) throw new Error('Invalid world chunk resource path ' + key);
    return validateChunkPayload(manifest.worldId, manifest.size, manifest.tileSize, key, input);
}

export type TravelMode = 'walk' | 'drive';
export type Occupancy = 'passable' | 'blocked' | 'unloaded';

function integer(value: number, name: string): void {
    if (!Number.isSafeInteger(value)) throw new Error(`${name} must be a safe integer`);
}

export function chunkKey(x: number, y: number): string {
    integer(x, 'chunkX'); integer(y, 'chunkY'); return `${x},${y}`;
}

export function address(x: number, y: number, size = 32): {
    key: string; chunkX: number; chunkY: number; localX: number; localY: number;
} {
    integer(x, 'x'); integer(y, 'y'); integer(size, 'size');
    if (size < 1) throw new Error('Chunk size must be positive');
    const chunkX = Math.floor(x / size), chunkY = Math.floor(y / size);
    return { key: chunkKey(chunkX, chunkY), chunkX, chunkY,
        localX: x - chunkX * size, localY: y - chunkY * size };
}

export function windowKeys(x: number, y: number, radius = 1, size = 32): string[] {
    integer(radius, 'radius'); if (radius < 0) throw new Error('Negative load radius');
    const center = address(x, y, size), result: string[] = [];
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) result.push(chunkKey(center.chunkX + dx, center.chunkY + dy));
    }
    return result;
}

export class WorldGrid {
    private readonly chunks = new Map<string, WorldChunk>();
    constructor(readonly worldId: string, readonly size = 32, readonly tileSize = 32) {
        integer(size, 'size'); integer(tileSize, 'tileSize');
        if (size < 1 || tileSize < 1) throw new Error('Invalid grid dimensions');
    }
    keys(): string[] { return Array.from(this.chunks.keys()); }
    get(key: string): WorldChunk | undefined { return this.chunks.get(key); }
    install(chunk: WorldChunk): void {
        integer(chunk.chunkX, 'chunkX'); integer(chunk.chunkY, 'chunkY');
        if (chunk.worldId !== this.worldId || chunk.size !== this.size || chunk.tileSize !== this.tileSize ||
            chunk.key !== chunkKey(chunk.chunkX, chunk.chunkY) ||
            chunk.originX !== chunk.chunkX * this.size || chunk.originY !== chunk.chunkY * this.size) {
            throw new Error('Chunk identity or fixed origin mismatch');
        }
        const count = this.size * this.size;
        for (const values of [chunk.walk, chunk.drive]) {
            if (values.length !== count || values.some(v => v !== 0 && v !== 1)) throw new Error('Invalid collision data');
        }
        for (const layer of chunk.layers) {
            if (layer.data.length !== count || layer.data.some(v => !Number.isSafeInteger(v) || v < 0)) {
                throw new Error('Invalid tile layer');
            }
        }
        this.chunks.set(chunk.key, chunk);
    }
    remove(key: string): void { this.chunks.delete(key); }
    cell(x: number, y: number, mode: TravelMode): number | undefined {
        const at = address(x, y, this.size), chunk = this.chunks.get(at.key);
        return chunk?.[mode][at.localY * this.size + at.localX];
    }
    canOccupy(x: number, y: number, mode: TravelMode, width = 1, height = 1): Occupancy {
        integer(width, 'width'); integer(height, 'height');
        if (width < 1 || height < 1) throw new Error('Invalid footprint');
        let missing = false;
        for (let dy = 0; dy < height; dy++) {
            for (let dx = 0; dx < width; dx++) {
                const value = this.cell(x + dx, y + dy, mode);
                if (value === 0) return 'blocked';
                if (value === undefined) missing = true;
            }
        }
        return missing ? 'unloaded' : 'passable';
    }
}

/** Shared inflight reads and an epoch guard prevent late requests reviving old views. */
export class ChunkWindow {
    private epoch = 0;
    private readonly pending = new Map<string, Promise<WorldChunk>>();
    constructor(readonly grid: WorldGrid, private readonly load: (key: string) => Promise<WorldChunk>) {}
    async reconcile(keys: readonly string[]): Promise<{ stale: boolean; failures: string[] }> {
        const epoch = ++this.epoch, wanted = new Set(keys), failures: string[] = [];
        const results = await Promise.all(Array.from(wanted, async key => {
            if (this.grid.get(key)) return { key, chunk: this.grid.get(key)! };
            let promise = this.pending.get(key);
            if (!promise) {
                promise = Promise.resolve().then(() => this.load(key));
                this.pending.set(key, promise);
                void promise.then(() => {
                    if (this.pending.get(key) === promise) this.pending.delete(key);
                }, () => { if (this.pending.get(key) === promise) this.pending.delete(key); });
            }
            try {
                const chunk = await promise;
                if (chunk.key !== key) throw new Error('Provider returned wrong chunk');
                return { key, chunk };
            } catch { return { key, chunk: undefined }; }
        }));
        if (epoch !== this.epoch) return { stale: true, failures: [] };
        for (const result of results) {
            if (!result.chunk) { failures.push(result.key); continue; }
            try { this.grid.install(result.chunk); } catch { failures.push(result.key); }
        }
        // On failure keep existing data until a replacement neighborhood is ready.
        if (failures.length === 0) for (const key of this.grid.keys()) if (!wanted.has(key)) this.grid.remove(key);
        return { stale: false, failures };
    }
}
