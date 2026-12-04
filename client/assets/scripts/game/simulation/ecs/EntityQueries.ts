import type { Components } from '../contracts/Contracts';
import type { Entity, World } from './World';

/** Resolve an authored ID among entities that provide every required capability. */
export function requireEntity(ecs: World<Components>, persistentId: string, ...components: Array<keyof Components>): Entity {
    const entity = ecs.query('identity', ...components).find(candidate =>
        ecs.get(candidate, 'identity').persistentId === persistentId);
    if (entity === undefined) throw new Error('Unknown persistent ID ' + persistentId);
    return entity;
}
