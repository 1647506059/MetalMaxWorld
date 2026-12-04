import { address, validateWorldChunk, windowKeys } from '../content/world/WorldGrid';
import type { PlayableWorldChunk, WorldChunkManifest } from '../content/world/WorldGrid';
import type { Position } from '../simulation/contracts/Contracts';
import { worldWindowKeys } from '../simulation/WorldStreaming';
import type { WorldChunkCache } from '../simulation/WorldStreaming';

export interface WorldChunkLease {
    readonly chunk: unknown;
    release(): void;
}

export interface WorldChunkFiles {
    readonly manifest: WorldChunkManifest;
    load(key: string): Promise<WorldChunkLease>;
}

interface ChunkRead {
    promise: Promise<void>;
}

interface ChunkFailure {
    error: Error;
    retryAt: number;
}

const PRELOAD_DISTANCE = 8;
const RETRY_DELAY_MS = 750;

/** Owns host file leases. The simulation can only read chunks already in this cache. */
export class WorldChunkResidency implements WorldChunkCache {
    readonly manifest: WorldChunkManifest;
    private readonly leases = new Map<string, { chunk: PlayableWorldChunk; lease: WorldChunkLease }>();
    private readonly pending = new Map<string, ChunkRead>();
    private readonly failures = new Map<string, ChunkFailure>();
    private desired = new Set<string>();
    private staged = new Set<string>();
    private preparation?: { key: string; done: Promise<void> };
    private disposed = false;
    private reads = 0;
    private releases = 0;

    constructor(private readonly files: WorldChunkFiles, private readonly timeoutMs: number) {
        this.manifest = files.manifest;
    }

    get(key: string): PlayableWorldChunk | undefined { return this.leases.get(key)?.chunk; }

    diagnostics(): Readonly<{ resident: readonly string[]; reads: number; releases: number }> {
        return Object.freeze({ resident: Object.freeze(Array.from(this.leases.keys())), reads: this.reads, releases: this.releases });
    }

    ready(position: Position): boolean {
        return worldWindowKeys(this.manifest, position).every(key => this.leases.has(key));
    }

    errorAt(position: Position): Error | undefined {
        for (const key of worldWindowKeys(this.manifest, position)) {
            const failure = this.failures.get(key);
            if (failure && Date.now() < failure.retryAt) return failure.error;
        }
    }

    /** Keep the active window and warm the next row/column as the player nears an edge. */
    follow(position?: Position): void {
        if (this.disposed) return;
        this.desired = position ? this.prefetchKeys(position) : new Set();
        this.staged.clear();
        this.preparation = undefined;
        this.prune();
        for (const key of this.desired) void this.read(key).catch(() => {});
    }

    /** Stage a destination without releasing the current window during I/O. */
    prepare(position: Position): Promise<void> {
        if (this.disposed) return Promise.reject(new Error('World chunk reader was disposed'));
        const keys = worldWindowKeys(this.manifest, position);
        const key = keys.join('|');
        if (this.preparation?.key === key) return this.preparation.done;
        const staged = new Set(keys);
        this.staged = staged;
        this.prune();
        const done = Promise.all(keys.map(chunk => this.read(chunk))).then(() => {
            if (this.disposed || keys.some(chunk => !this.leases.has(chunk))) throw new Error('World chunk request was superseded');
        }).finally(() => {
            if (this.preparation?.done === done) this.preparation = undefined;
        });
        this.preparation = { key, done };
        return done;
    }

    dispose(): void {
        this.disposed = true;
        this.desired.clear();
        this.staged.clear();
        this.preparation = undefined;
        this.prune();
        this.pending.clear();
    }

    private prefetchKeys(position: Position): Set<string> {
        const keys = new Set(worldWindowKeys(this.manifest, position));
        if (position.mapId !== this.manifest.worldId) return keys;
        const { size, chunks } = this.manifest;
        const { localX, localY } = address(position.x, position.y, size);
        const distance = Math.min(PRELOAD_DISTANCE, Math.floor(size / 2));
        const dx = localX < distance ? -1 : localX >= size - distance ? 1 : 0;
        const dy = localY < distance ? -1 : localY >= size - distance ? 1 : 0;
        for (const x of new Set([0, dx])) for (const y of new Set([0, dy])) {
            for (const key of windowKeys(position.x + x * size, position.y + y * size, 1, size)) {
                if (Object.prototype.hasOwnProperty.call(chunks, key)) keys.add(key);
            }
        }
        return keys;
    }

    private wanted(key: string): boolean { return this.desired.has(key) || this.staged.has(key); }

    private prune(): void {
        for (const [key, { lease }] of this.leases) {
            if (this.wanted(key)) continue;
            this.leases.delete(key);
            this.release(lease);
        }
        for (const key of this.failures.keys()) if (!this.wanted(key)) this.failures.delete(key);
    }

    private release(lease: WorldChunkLease): void {
        this.releases++;
        lease.release();
    }

    private read(key: string): Promise<void> {
        if (this.leases.has(key)) return Promise.resolve();
        const pending = this.pending.get(key);
        if (pending) return pending.promise;
        const failure = this.failures.get(key);
        if (failure && Date.now() < failure.retryAt) return Promise.reject(failure.error);
        this.failures.delete(key);

        const task: ChunkRead = { promise: Promise.resolve() };
        let timer: ReturnType<typeof setTimeout>;
        let expired = false;
        const transfer = Promise.resolve().then(() => {
            if (this.disposed || !this.wanted(key)) throw new Error('World chunk request was superseded');
            this.reads++;
            return this.files.load(key);
        }).then(lease => {
            if (expired || this.disposed || this.pending.get(key) !== task || !this.wanted(key)) {
                this.release(lease);
                throw new Error('World chunk request was superseded');
            }
            try {
                const chunk = validateWorldChunk(this.manifest, key, lease.chunk);
                this.leases.set(key, { chunk, lease });
            } catch (error) {
                this.release(lease);
                throw error;
            }
        });
        const timeout = new Promise<void>((_resolve, reject) => {
            timer = setTimeout(() => {
                expired = true;
                reject(new Error('World chunk timed out: ' + key));
            }, this.timeoutMs);
        });
        task.promise = Promise.race([transfer, timeout]).catch(reason => {
            const error = reason instanceof Error ? reason : new Error(String(reason));
            if (!this.disposed && this.pending.get(key) === task && this.wanted(key))
                this.failures.set(key, { error, retryAt: Date.now() + RETRY_DELAY_MS });
            throw error;
        }).finally(() => {
            clearTimeout(timer);
            if (this.pending.get(key) === task) this.pending.delete(key);
        });
        this.pending.set(key, task);
        return task.promise;
    }
}
