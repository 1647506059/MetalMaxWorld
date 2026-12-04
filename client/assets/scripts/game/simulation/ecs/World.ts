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

type ComponentKey = string | symbol;
function componentKey(key: PropertyKey): ComponentKey { return typeof key === 'symbol' ? key : String(key); }

/** Small data-only ECS. Structural changes are applied at system barriers. */
export class World<C extends object> {
    private nextEntity = 1;
    private entities = new Map<Entity, Set<ComponentKey>>();
    private columns = new Map<ComponentKey, Map<Entity, C[keyof C]>>();
    private deferred: Array<() => void> = [];

    create(components: Partial<C>): Entity {
        const entity = this.nextEntity++;
        this.deferred.push(() => this.insert(entity, copy(components)));
        return entity;
    }
    remove(entity: Entity): void {
        this.deferred.push(() => {
            const keys = this.entities.get(entity);
            if (!keys) return;
            for (const key of keys) this.columns.get(key)?.delete(entity);
            this.entities.delete(entity);
        });
    }
    set<K extends keyof C>(entity: Entity, key: K, data: C[K]): void {
        const detached = copy(data);
        this.deferred.push(() => this.store(entity, componentKey(key), detached));
    }
    removeComponent<K extends keyof C>(entity: Entity, key: K): void {
        this.deferred.push(() => {
            const component = componentKey(key);
            this.entities.get(entity)?.delete(component);
            this.columns.get(component)?.delete(entity);
        });
    }
    flush(): void {
        const changes = this.deferred;
        this.deferred = [];
        changes.forEach(change => change());
    }
    get<K extends keyof C>(entity: Entity, key: K): C[K] {
        const value = this.columns.get(componentKey(key))?.get(entity);
        if (value === undefined) throw new Error(`Missing ${String(key)} on entity ${entity}`);
        return copy(value as C[K]);
    }
    has(entity: Entity, ...keys: Array<keyof C>): boolean {
        const present = this.entities.get(entity);
        return !!present && keys.every(key => present.has(componentKey(key)));
    }
    query(...keys: Array<keyof C>): Entity[] {
        if (!keys.length) return Array.from(this.entities.keys()).sort((a, b) => a - b);
        let candidates: Map<Entity, C[keyof C]> | undefined;
        for (const key of keys) {
            const column = this.columns.get(componentKey(key));
            if (!column?.size) return [];
            if (!candidates || column.size < candidates.size) candidates = column;
        }
        return Array.from(candidates!.keys()).filter(entity => this.has(entity, ...keys)).sort((a, b) => a - b);
    }
    snapshot(): { nextEntity: number; entities: EntityData<C>[] } {
        if (this.deferred.length) throw new Error('Flush ECS before snapshot');
        return {
            nextEntity: this.nextEntity,
            entities: Array.from(this.entities, ([entity, keys]) => ({
                entity,
                components: copy(Object.fromEntries(Array.from(keys, key => [key, this.columns.get(key)!.get(entity)]))) as Partial<C>,
            })),
        };
    }
    static restore<C extends object>(data: { nextEntity: number; entities: EntityData<C>[] }): World<C> {
        const world = new World<C>();
        world.nextEntity = data.nextEntity;
        for (const entry of data.entities) {
            if (!Number.isSafeInteger(entry.entity) || entry.entity < 1 || entry.entity >= data.nextEntity || world.entities.has(entry.entity)) throw new Error('Invalid ECS entity ID');
            world.insert(entry.entity, copy(entry.components));
        }
        return world;
    }
    private insert(entity: Entity, components: Partial<C>): void {
        this.entities.set(entity, new Set());
        for (const key of Object.keys(components)) {
            this.store(entity, key, components[key as keyof C] as C[keyof C]);
        }
    }
    private store(entity: Entity, key: ComponentKey, data: C[keyof C]): void {
        const keys = this.entities.get(entity);
        if (!keys) throw new Error(`Unknown entity ${entity}`);
        let column = this.columns.get(key);
        if (!column) {
            column = new Map();
            this.columns.set(key, column);
        }
        keys.add(key);
        column.set(entity, data);
    }
}
