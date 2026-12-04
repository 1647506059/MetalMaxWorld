import { HERO } from '../contracts/Contracts';
import type { Components, Snapshot } from '../contracts/Contracts';
import type { Entity, ReadonlyData, World } from './World';

/** Read the same vehicle that the simulation associates with the player. */
export function activeVehicle(snapshot: Snapshot): Partial<Components>;
export function activeVehicle(snapshot: ReadonlyData<Snapshot>): ReadonlyData<Partial<Components>>;
export function activeVehicle(snapshot: ReadonlyData<Snapshot>): ReadonlyData<Partial<Components>> {
    const driver = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components.driver!;
    return snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === driver.vehicleId)!.components;
}

/** Resolve an authored ID among entities that provide every required capability. */
export function requireEntity(ecs: World<Components>, persistentId: string, ...components: Array<keyof Components>): Entity {
    const entity = ecs.query('identity', ...components).find(candidate =>
        ecs.get(candidate, 'identity').persistentId === persistentId);
    if (entity === undefined) throw new Error('Unknown persistent ID ' + persistentId);
    return entity;
}
