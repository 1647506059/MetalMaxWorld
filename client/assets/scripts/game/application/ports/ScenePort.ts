import type { MapDefinition, Spawn } from '../../content/definitions/MapDefinition';
import type { ReadonlyData } from '../../simulation/ecs/World';

export interface SceneHandle {
    readonly instanceId: string;
    /** Activation is serialized by the coordinator. It must create a fresh scene instance. */
    activate(): Promise<void>;
    dispose(): void;
}
export interface ScenePort {
    readonly animatePassages?: boolean;
    prepare(map: ReadonlyData<MapDefinition>, spawn: ReadonlyData<Spawn>, transitionId: number): Promise<SceneHandle>;
}
