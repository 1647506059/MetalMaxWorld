import type { MapRegistry } from '../content/definitions/MapDefinition';
import { GameWorld } from '../simulation/GameWorld';
import type { CommandResult, DomainEvent, PlayerCommand, Snapshot } from '../simulation/contracts/Contracts';
import type { ReadonlyData } from '../simulation/ecs/World';
import { copy, freeze } from '../simulation/ecs/World';
import { SceneCoordinator } from './SceneCoordinator';
import type { ScenePort } from './ports/ScenePort';

export type Observer = (snapshot: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]>) => void;
export class GameApplication {
    private readonly world: GameWorld;
    readonly scenes: SceneCoordinator;
    private listeners = new Set<Observer>();
    private started = false;
    constructor(maps: MapRegistry, port: ScenePort, seed = 0x524f31, restored?: unknown, timeoutMs = 15000) {
        maps = freeze(copy(maps)) as MapRegistry;
        this.world = restored === undefined ? new GameWorld(maps, seed) : GameWorld.restore(maps, restored);
        this.scenes = new SceneCoordinator(this.world, maps, port, events => this.publish(events || []), timeoutMs);
    }
    get snapshot(): ReadonlyData<Snapshot> { return this.world.snapshot(); }
    get listenerCount(): number { return this.listeners.size; }
    subscribe(observer: Observer): () => void {
        this.listeners.add(observer);
        observer(this.snapshot, []);
        return () => { this.listeners.delete(observer); };
    }
    private publish(events: ReadonlyData<DomainEvent[]>): void {
        const snapshot = this.snapshot;
        this.listeners.forEach(listener => {
            // A failing view must not interrupt a logical commit or scene recovery.
            try { listener(snapshot, events); } catch { /* View owns its diagnostic reporting. */ }
        });
    }
    async start(): Promise<boolean> {
        if (this.started) return this.scenes.busy ? this.scenes.start() : !this.scenes.blocked;
        this.started = true;
        return this.scenes.start();
    }
    send(command: PlayerCommand): CommandResult {
        if (!this.started || this.scenes.busy || this.scenes.blocked) return { ok: false, error: 'Application is not ready', events: [], snapshot: this.snapshot };
        // Runtime allow-list: external UI cannot forge internal commit/abort commands.
        if (!['Move', 'Face', 'Step', 'Wait', 'ChangeTravelMode', 'Interact', 'BattleAction', 'FinishBattle', 'Equipment', 'Shop', 'UseSupply'].includes(command?.type)) return { ok: false, error: 'Not a player command', events: [], snapshot: this.snapshot };
        const result = this.world.dispatch(this.snapshot.commandSequence + 1, command);
        this.publish(result.events);
        if (result.snapshot.pending) void this.scenes.transition();
        return result;
    }
    save(): ReadonlyData<Snapshot> {
        if (!this.started || this.scenes.busy || this.scenes.blocked || this.snapshot.pending || this.snapshot.battle) throw new Error('Save requires stable exploration');
        return this.snapshot;
    }
    dispose(): void { this.scenes.dispose(); this.listeners.clear(); }
}
