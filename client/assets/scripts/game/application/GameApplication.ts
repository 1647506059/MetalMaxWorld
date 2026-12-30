import type { MapObject, MapRegistry } from '../content/definitions/MapDefinition';
import type { WorldTiles } from '../simulation/WorldStreaming';
import { GameWorld } from '../simulation/GameWorld';
import { HERO } from '../simulation/contracts/Contracts';
import type { CommandResult, DomainEvent, PlayerCommand, Position, Snapshot } from '../simulation/contracts/Contracts';
import type { NearbyObject } from '../simulation/ecs/MapEntities';
import type { ReadonlyData } from '../simulation/ecs/World';
import { copy, freeze } from '../simulation/ecs/World';
import { SceneCoordinator } from './SceneCoordinator';
import type { ScenePassage } from './SceneCoordinator';
import type { ScenePort } from './ports/ScenePort';
import { WorldChunkResidency } from './WorldChunkResidency';
import type { WorldChunkFiles } from './WorldChunkResidency';

export type GameSceneState = ReadonlyData<{
    busy: boolean;
    blocked: boolean;
    instanceId: string | null;
    passage: ScenePassage | null;
    lastError: string;
}>;
export interface GameUpdate {
    readonly kind: 'initial' | 'command' | 'scene';
    readonly snapshot: ReadonlyData<Snapshot>;
    readonly events: ReadonlyData<DomainEvent[]>;
    readonly scene: GameSceneState;
    readonly nearby: ReadonlyData<NearbyObject[]>;
    readonly fieldObjects: ReadonlyData<MapObject[]>;
    readonly fieldChunkKeys: readonly string[];
    readonly worldTiles: Readonly<WorldTiles> | null;
}

export type Observer = (snapshot: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]>) => void;
type UpdateObserver = (update: GameUpdate) => void;
interface Subscription { observe: UpdateObserver; }
const NO_EVENTS: ReadonlyData<DomainEvent[]> = Object.freeze([]);

export class GameApplication {
    private readonly world: GameWorld;
    private readonly residency?: WorldChunkResidency;
    readonly scenes: SceneCoordinator;
    private update: GameUpdate;
    private readonly listeners = new Set<Subscription>();
    private readonly notifications: Array<{ update: GameUpdate; listeners: Subscription[] }> = [];
    private notifying = false;
    private started = false;
    private disposed = false;

    constructor(maps: MapRegistry, port: ScenePort, seed = 0x524f31, restored?: unknown, timeoutMs = 15000, worldChunks?: WorldChunkFiles) {
        maps = freeze(copy(maps)) as MapRegistry;
        const residency = worldChunks ? new WorldChunkResidency(worldChunks, timeoutMs) : undefined;
        this.residency = residency;
        this.world = restored === undefined ? new GameWorld(maps, seed, residency) : GameWorld.restore(maps, restored, residency);
        this.scenes = new SceneCoordinator(this.world, maps, port, result => this.publish('scene', result), timeoutMs,
            residency ? position => residency.prepare(position) : undefined);
        this.update = Object.freeze({ kind: 'initial', snapshot: this.world.snapshot(), events: NO_EVENTS,
            scene: this.sceneState(), ...this.fieldState() });
    }
    get snapshot(): ReadonlyData<Snapshot> { return this.update.snapshot; }
    get currentUpdate(): GameUpdate { return this.update; }
    get listenerCount(): number { return this.listeners.size; }
    partyTravelChoices() { return this.world.partyTravelChoices(); }
    worldChunkDiagnostics(): ReturnType<WorldChunkResidency['diagnostics']> | undefined { return this.residency?.diagnostics(); }

    /** The first update contains the current state and no previously delivered events. */
    subscribeUpdates(observer: UpdateObserver): () => void {
        const subscription = { observe: observer };
        if (!this.disposed) {
            this.listeners.add(subscription);
            this.enqueue(Object.freeze({ ...this.update, kind: 'initial', events: NO_EVENTS }), [subscription]);
        }
        return () => { this.listeners.delete(subscription); };
    }
    subscribe(observer: Observer): () => void {
        return this.subscribeUpdates(({ snapshot, events }) => observer(snapshot, events));
    }
    private sceneState(): GameSceneState {
        const { busy, blocked, instanceId, passage, lastError } = this.scenes;
        return freeze({ busy, blocked, instanceId, passage: passage ? copy(passage) : null, lastError });
    }
    private fieldState(): Pick<GameUpdate, 'nearby' | 'fieldObjects' | 'fieldChunkKeys' | 'worldTiles'> {
        return { nearby: this.world.nearbyObjects(), fieldObjects: this.world.fieldObjects(),
            fieldChunkKeys: Object.freeze([...this.world.fieldChunkKeys()]), worldTiles: this.world.worldTiles() };
    }
    private publish(kind: 'command' | 'scene', result?: CommandResult): void {
        if (this.disposed) return;
        const snapshot = result?.snapshot ?? this.snapshot;
        if ((result?.ok && !snapshot.pending) || (kind === 'scene' && !this.scenes.busy)) {
            const position = snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === HERO)?.components.position;
            this.residency?.follow(this.world.worldTiles() ? position : undefined);
        }
        this.update = Object.freeze({ ...this.update, kind, snapshot,
            events: result?.events ?? NO_EVENTS, scene: kind === 'scene' ? this.sceneState() : this.update.scene,
            ...(result?.ok || kind === 'scene' ? this.fieldState() : {}) });
        this.enqueue(this.update, Array.from(this.listeners));
    }
    private enqueue(update: GameUpdate, listeners: Subscription[]): void {
        this.notifications.push({ update, listeners });
        if (this.notifying) return;
        this.notifying = true;
        try {
            // Reentrant commands commit synchronously; their observers run after this batch.
            for (let i = 0; i < this.notifications.length; i++) {
                const notification = this.notifications[i];
                for (const listener of notification.listeners) {
                    if (!this.listeners.has(listener)) continue;
                    // A failing view cannot interrupt a logical commit or scene recovery.
                    try { listener.observe(notification.update); } catch { /* The view owns its diagnostics. */ }
                }
            }
        } finally {
            this.notifications.length = 0;
            this.notifying = false;
        }
    }
    async start(): Promise<boolean> {
        if (this.disposed) return false;
        if (this.started) return this.scenes.busy ? this.scenes.start() : !this.scenes.blocked;
        this.started = true;
        return this.scenes.start();
    }
    recoverScene(): Promise<boolean> { return this.scenes.recover(); }
    completeSceneTransition(): Promise<boolean> { return this.scenes.transition(); }

    send(command: PlayerCommand): CommandResult {
        if (!this.started || this.update.scene.busy || this.update.scene.blocked || this.snapshot.pending)
            return { ok: false, error: 'Application is not ready', events: NO_EVENTS, snapshot: this.snapshot };
        // Runtime allow-list: external UI cannot forge internal commit/abort commands.
        if (!['Move', 'Face', 'Step', 'Wait', 'ChangeTravelMode', 'Interact', 'BattleAction', 'FinishBattle', 'Equipment', 'Shop', 'UseSupply', 'Expedition', 'TownLife', 'FieldBounty', 'Party'].includes(command?.type)) return { ok: false, error: 'Not a player command', events: NO_EVENTS, snapshot: this.snapshot };
        if (this.residency) {
            try {
                const target = this.world.chunkDestination(command);
                if (target && !this.residency.ready(target)) return this.waitForChunks(target);
            } catch (error) { return this.chunkFailure(error); }
        }
        const result = this.world.dispatch(this.snapshot.commandSequence + 1, command);
        this.publish('command', result);
        if (result.snapshot.pending) void this.completeSceneTransition();
        return result;
    }
    private chunkFailure(error: unknown): CommandResult {
        return { ok: false, error: '区块加载失败：' + (error instanceof Error ? error.message : String(error)),
            events: NO_EVENTS, snapshot: this.snapshot };
    }

    private waitForChunks(target: Position): CommandResult {
        const residency = this.residency!;
        const failure = residency.errorAt(target);
        void residency.prepare(target).catch(() => {});
        if (failure) return this.chunkFailure(failure);
        return { ok: false, error: '区块加载中…', retry: 'world-chunk-loading', events: NO_EVENTS, snapshot: this.snapshot };
    }

    /** Scripted controls may wait for the boundary; normal input remains a synchronous command. */
    async sendWhenReady(command: PlayerCommand, shouldContinue: () => boolean = () => true): Promise<CommandResult> {
        const cancelled = (): CommandResult => ({ ok: false, error: '命令已取消。', events: NO_EVENTS, snapshot: this.snapshot });
        if (!shouldContinue() || this.disposed) return cancelled();
        const sequence = this.snapshot.commandSequence;
        const result = this.send(command);
        if (result.retry !== 'world-chunk-loading') return result;
        try {
            const target = this.world.chunkDestination(command);
            if (!target) return cancelled();
            await this.residency!.prepare(target);
        } catch (error) {
            return shouldContinue() && !this.disposed && this.snapshot.commandSequence === sequence
                ? this.chunkFailure(error) : cancelled();
        }
        if (!shouldContinue() || this.disposed || this.snapshot.commandSequence !== sequence) return cancelled();
        return this.send(command);
    }

    save(): ReadonlyData<Snapshot> {
        if (!this.started || this.update.scene.busy || this.update.scene.blocked || this.snapshot.pending || this.snapshot.battle) throw new Error('Save requires stable exploration');
        return this.snapshot;
    }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.listeners.clear();
        this.scenes.dispose();
        this.world.deactivateWorldWindow();
        this.residency?.dispose();
        this.update = Object.freeze({ ...this.update, kind: 'scene', scene: this.sceneState(), events: NO_EVENTS,
            ...this.fieldState() });
    }
}
