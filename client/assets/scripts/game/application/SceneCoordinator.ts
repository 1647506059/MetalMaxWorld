import type { Facing, MapRegistry, Point, Spawn, TravelMode } from '../content/definitions/MapDefinition';
import type { SceneHandle, ScenePort } from './ports/ScenePort';
import type { GameWorld } from '../simulation/GameWorld';
import type { CommandResult, Position } from '../simulation/contracts/Contracts';
import type { ReadonlyData } from '../simulation/ecs/World';
import { DIRECTIONS, HERO } from '../simulation/contracts/Contracts';
import { continuousPoint } from '../simulation/Movement';

export interface ScenePassage {
    phase: 'departure' | 'loading' | 'arrival';
    mapId: string;
    from: Point;
    to: Point;
    facing: Facing;
    mode: TravelMode;
    startedAt: number;
    durationMs: number;
}

/** One serialized transition at a time. Timeouts invalidate late prepare results. */
export class SceneCoordinator {
    private generation = 0;
    private running: Promise<boolean> | null = null;
    private active: SceneHandle | null = null;
    private disposed = false;
    private recoveryRequired = false;
    private currentPassage: ScenePassage | null = null;
    lastError = '';
    constructor(private readonly world: GameWorld, private readonly maps: MapRegistry, private readonly port: ScenePort, private readonly changed: (result?: CommandResult) => void, private readonly timeoutMs = 15000,
        private readonly prepareArea?: (position: Position) => Promise<void>) {}
    get busy(): boolean { return !this.disposed && this.running !== null; }
    get blocked(): boolean { return this.disposed || this.recoveryRequired; }
    get instanceId(): string | null { return this.active?.instanceId || null; }
    get passage(): Readonly<ScenePassage> | null { return this.currentPassage; }
    start(): Promise<boolean> { return this.launch(true); }
    transition(): Promise<boolean> { return this.launch(false); }
    /** Retry the stable source after a failed activation AND failed recovery. */
    recover(): Promise<boolean> { return this.launch(true); }
    private launch(initial: boolean): Promise<boolean> {
        if (this.running) return this.running;
        if (this.disposed || (!initial && (this.recoveryRequired || !this.world.snapshot().pending))) return Promise.resolve(false);
        const token = ++this.generation;
        let complete!: (result: boolean | Promise<boolean>) => void;
        const running = new Promise<boolean>(resolve => { complete = resolve; }).finally(() => {
            this.running = null; this.currentPassage = null; this.changed();
        });
        this.running = running;
        this.changed();
        complete(this.disposed ? false : this.run(initial, token));
        return running;
    }
    private async prepare(mapId: string, spawn: ReadonlyData<Spawn>, token: number): Promise<SceneHandle> {
        let expired = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const map = this.maps[mapId];
        const loading = Promise.resolve().then(() => this.prepareArea?.({ ...spawn, mapId })).then(() => {
            if (expired || token !== this.generation || this.disposed) throw new Error('Stale scene preparation');
            return this.port.prepare(map, spawn, token);
        }).then(handle => {
            if (expired || token !== this.generation || this.disposed) { handle.dispose(); throw new Error('Stale scene preparation'); }
            return handle;
        });
        try {
            return await Promise.race([loading, new Promise<SceneHandle>((_, reject) => { timer = setTimeout(() => { expired = true; reject(new Error('Scene preparation timed out')); }, this.timeoutMs); })]);
        } finally { if (timer !== undefined) clearTimeout(timer); }
    }
    private async showPassage(passage: Omit<ScenePassage, 'startedAt'>): Promise<void> {
        this.currentPassage = { ...passage, startedAt: Date.now() };
        this.changed();
        if (passage.durationMs) await new Promise<void>(resolve => setTimeout(resolve, passage.durationMs));
    }
    private async run(initial: boolean, token: number): Promise<boolean> {
        const source = this.world.snapshot();
        const request = source.pending;
        const hero = source.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const position = hero.position!, mode = hero.driver!.mode;
        const portal = request && this.maps[request.sourceMapId].portals.find(p => p.id === request.portalId);
        const enteringCamp = request?.portalId.startsWith('camp.enter.');
        const animated = !initial && (portal?.animate || enteringCamp) && this.port.animatePassages;
        const targetMapId = initial ? source.map.mapId : request!.targetMapId;
        const targetPoint = initial ? request?.returnPoint ?? position : this.maps[targetMapId].spawns[request!.targetSpawnId];
        let target: SceneHandle | null = null;
        let activationAttempted = false;
        try {
            if (animated) {
                const direction = DIRECTIONS[position.facing];
                const display = continuousPoint(position);
                // Entering a tent is an interaction from the doorstep. No preceding move to replay.
                const from = enteringCamp || display.x !== position.x || display.y !== position.y
                    ? display : { x: position.x - direction.x * .5, y: position.y - direction.y * .5 };
                const distance = enteringCamp ? .7 : .2;
                const to = { x: position.x + direction.x * distance, y: position.y + direction.y * distance };
                const departure = { mapId: source.map.mapId, from, to, facing: position.facing, mode };
                await this.showPassage({ ...departure, phase: 'departure', durationMs: 240 });
                if (token !== this.generation || this.disposed) throw new Error('Stale scene request');
                await this.showPassage({ ...departure, from: to, phase: 'loading', durationMs: 0 });
            }
            target = await this.prepare(targetMapId, targetPoint, token);
            if (token !== this.generation || this.disposed) throw new Error('Stale scene request');
            if (initial && this.prepareArea) {
                if (request) {
                    await this.abortPending(request.id, token);
                    if (token !== this.generation || this.disposed) throw new Error('Stale scene request');
                }
                this.world.activateWorldWindow();
                this.changed();
            }
            activationAttempted = true;
            // No concurrent activation and no timeout here: an engine scene launch is not cancellable.
            await target.activate();
            if (token !== this.generation || this.disposed) throw new Error('Stale scene activation');
            let result: CommandResult | undefined;
            if (!initial) {
                result = this.world.dispatch(this.world.snapshot().commandSequence + 1, { type: 'CommitTransition', transitionId: request!.id });
                if (!result.ok) throw new Error(result.error);
            }
            this.active?.dispose();
            this.active = target;
            this.recoveryRequired = false;
            this.lastError = '';
            this.changed(result);
            if (animated) {
                const d = DIRECTIONS[targetPoint.facing];
                const from = { x: targetPoint.x - d.x * .85, y: targetPoint.y - d.y * .85 };
                await this.showPassage({ phase: 'arrival', mapId: targetMapId, from, to: targetPoint,
                    facing: targetPoint.facing, mode, durationMs: 280 });
                if (token !== this.generation || this.disposed) return false;
            }
            return true;
        } catch (error) {
            target?.dispose();
            if (this.disposed) return false;
            this.currentPassage = null;
            this.lastError = error instanceof Error ? error.message : String(error);
            if (request && this.world.snapshot().pending?.id === request.id) {
                try { await this.abortPending(request.id, token); }
                catch (abortError) {
                    if (this.disposed) return false;
                    this.recoveryRequired = true;
                    this.lastError += '; source window recovery failed: ' + String(abortError);
                    this.changed();
                    return false;
                }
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
    private async abortPending(transitionId: number, token: number): Promise<void> {
        const command = { type: 'AbortTransition', transitionId } as const;
        const destination = this.world.chunkDestination(command);
        if (destination && this.prepareArea) await this.prepareArea(destination);
        if (token !== this.generation || this.disposed) throw new Error('Stale scene request');
        const aborted = this.world.dispatch(this.world.snapshot().commandSequence + 1, command);
        if (!aborted.ok) throw new Error(aborted.error);
        this.changed(aborted);
    }
    dispose(): void {
        this.disposed = true;
        ++this.generation;
        this.active?.dispose();
        this.active = null;
        this.currentPassage = null;
    }
}
