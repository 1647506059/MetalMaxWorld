import type { MapRegistry, Spawn } from '../content/definitions/MapDefinition';
import type { SceneHandle, ScenePort } from './ports/ScenePort';
import type { GameWorld } from '../simulation/GameWorld';
import type { DomainEvent } from '../simulation/contracts/Contracts';
import type { ReadonlyData } from '../simulation/ecs/World';
import { HERO } from '../simulation/contracts/Contracts';

/** One serialized transition at a time. Timeouts invalidate late prepare results. */
export class SceneCoordinator {
    private generation = 0;
    private running: Promise<boolean> | null = null;
    private active: SceneHandle | null = null;
    private disposed = false;
    private recoveryRequired = false;
    lastError = '';
    constructor(private readonly world: GameWorld, private readonly maps: MapRegistry, private readonly port: ScenePort, private readonly changed: (events?: ReadonlyData<DomainEvent[]>) => void, private readonly timeoutMs = 15000) {}
    get busy(): boolean { return this.running !== null; }
    get blocked(): boolean { return this.disposed || this.recoveryRequired; }
    get instanceId(): string | null { return this.active?.instanceId || null; }
    start(): Promise<boolean> { return this.launch(true); }
    transition(): Promise<boolean> { return this.launch(false); }
    /** Retry the stable source after a failed activation AND failed recovery. */
    recover(): Promise<boolean> { return this.launch(true); }
    private launch(initial: boolean): Promise<boolean> {
        if (this.running) return this.running;
        if (this.disposed || (!initial && (this.recoveryRequired || !this.world.snapshot().pending))) return Promise.resolve(false);
        const token = ++this.generation;
        this.running = this.run(initial, token).finally(() => { this.running = null; this.changed(); });
        this.changed();
        return this.running;
    }
    private async prepare(mapId: string, spawn: ReadonlyData<Spawn>, token: number): Promise<SceneHandle> {
        let expired = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const map = this.maps[mapId];
        const loading = this.port.prepare(map, spawn, token).then(handle => {
            if (expired || token !== this.generation || this.disposed) { handle.dispose(); throw new Error('Stale scene preparation'); }
            return handle;
        });
        try {
            return await Promise.race([loading, new Promise<SceneHandle>((_, reject) => { timer = setTimeout(() => { expired = true; reject(new Error('Scene preparation timed out')); }, this.timeoutMs); })]);
        } finally { if (timer !== undefined) clearTimeout(timer); }
    }
    private async run(initial: boolean, token: number): Promise<boolean> {
        const source = this.world.snapshot();
        const request = source.pending;
        const targetMapId = initial ? source.map.mapId : request!.targetMapId;
        const targetPoint = initial
            ? source.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!
            : source.returnPoints[targetMapId] || this.maps[targetMapId].spawns[request!.targetSpawnId];
        let target: SceneHandle | null = null;
        let activationAttempted = false;
        try {
            target = await this.prepare(targetMapId, targetPoint, token);
            if (token !== this.generation || this.disposed) throw new Error('Stale scene request');
            activationAttempted = true;
            // No concurrent activation and no timeout here: an engine scene launch is not cancellable.
            await target.activate();
            if (token !== this.generation || this.disposed) throw new Error('Stale scene activation');
            if (!initial) {
                const result = this.world.dispatch(this.world.snapshot().commandSequence + 1, { type: 'CommitTransition', transitionId: request!.id });
                if (!result.ok) throw new Error(result.error);
                this.changed(result.events);
            }
            this.active?.dispose();
            this.active = target;
            this.recoveryRequired = false;
            this.lastError = '';
            this.changed();
            return true;
        } catch (error) {
            target?.dispose();
            if (this.disposed) return false;
            this.lastError = error instanceof Error ? error.message : String(error);
            if (request && this.world.snapshot().pending?.id === request.id) {
                const aborted = this.world.dispatch(this.world.snapshot().commandSequence + 1, { type: 'AbortTransition', transitionId: request.id });
                this.changed(aborted.events);
            }
            if (activationAttempted) {
                this.recoveryRequired = true;
                try {
                    const recoveryPosition = this.world.snapshot().ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
                    const recovery = await this.prepare(source.map.mapId, recoveryPosition, token);
                    try { await recovery.activate(); } catch (error) { recovery.dispose(); throw error; }
                    if (this.disposed || token !== this.generation) { recovery.dispose(); return false; }
                    this.active?.dispose();
                    this.active = recovery;
                    this.recoveryRequired = false;
                } catch (recoveryError) { this.lastError += `; source recovery failed: ${String(recoveryError)}`; }
            } else if (initial) {
                this.recoveryRequired = true;
            }
            this.changed();
            return false;
        }
    }
    dispose(): void {
        this.disposed = true;
        ++this.generation;
        this.active?.dispose();
        this.active = null;
    }
}
