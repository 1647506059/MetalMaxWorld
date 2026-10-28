export type Entity = number;
export interface EntityData<C> { entity: Entity; components: Partial<C>; }

export function copy<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
export type ReadonlyData<T> = T extends object ? { readonly [K in keyof T]: ReadonlyData<T[K]> } : T;
export function freeze<T>(value: T): ReadonlyData<T> {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(child => freeze(child));
        Object.freeze(value);
    }
    return value as ReadonlyData<T>;
}

/** Small data-only ECS. Structural changes are applied at system barriers. */
export class World<C extends object> {
    private nextEntity = 1;
    private entities = new Map<Entity, Partial<C>>();
    private deferred: Array<() => void> = [];

    create(components: Partial<C>): Entity {
        const entity = this.nextEntity++;
        this.deferred.push(() => this.entities.set(entity, copy(components)));
        return entity;
    }
    remove(entity: Entity): void { this.deferred.push(() => { this.entities.delete(entity); }); }
    set<K extends keyof C>(entity: Entity, key: K, data: C[K]): void {
        const detached = copy(data);
        this.deferred.push(() => {
            const components = this.entities.get(entity);
            if (!components) throw new Error(`Unknown entity ${entity}`);
            components[key] = detached;
        });
    }
    removeComponent<K extends keyof C>(entity: Entity, key: K): void {
        this.deferred.push(() => { const c = this.entities.get(entity); if (c) delete c[key]; });
    }
    flush(): void {
        const changes = this.deferred;
        this.deferred = [];
        changes.forEach(change => change());
    }
    get<K extends keyof C>(entity: Entity, key: K): C[K] {
        const value = this.entities.get(entity)?.[key];
        if (value === undefined) throw new Error(`Missing ${String(key)} on entity ${entity}`);
        return copy(value as C[K]);
    }
    query(...keys: Array<keyof C>): Entity[] {
        return [...this.entities].filter(([, c]) => keys.every(key => c[key] !== undefined)).map(([id]) => id).sort((a, b) => a - b);
    }
    snapshot(): { nextEntity: number; entities: EntityData<C>[] } {
        if (this.deferred.length) throw new Error('Flush ECS before snapshot');
        return { nextEntity: this.nextEntity, entities: [...this.entities].map(([entity, components]) => ({ entity, components: copy(components) })) };
    }
    static restore<C extends object>(data: { nextEntity: number; entities: EntityData<C>[] }): World<C> {
        const world = new World<C>();
        world.nextEntity = data.nextEntity;
        for (const entry of data.entities) {
            if (!Number.isSafeInteger(entry.entity) || entry.entity < 1 || entry.entity >= data.nextEntity || world.entities.has(entry.entity)) throw new Error('Invalid ECS entity ID');
            world.entities.set(entry.entity, copy(entry.components));
        }
        return world;
    }
}
