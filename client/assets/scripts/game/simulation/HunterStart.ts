import type { MapDefinition, MapRegistry, Point } from '../content/definitions/MapDefinition';
import { passable, portalAt, residentBlocks } from '../content/definitions/MapDefinition';
import { chapterProgress } from '../content/definitions/ChapterProgress';
import { HERO, INVENTORY, TANK } from './contracts/Contracts';
import type { Snapshot } from './contracts/Contracts';
import { copy } from './ecs/World';
import type { ReadonlyData } from './ecs/World';

import { Random } from './random/Random';

// Allocate a mix of trades once per expedition without consuming the encounter stream.
export function campTraderFlags(maps: MapRegistry, seed: number): Record<string,boolean> {
    const keys = Object.values(maps).filter(m=>m.campCode).map(m=>'CAMP_WEAPONS_'+m.campCode!.toUpperCase()).sort();
    const rng = new Random(seed);
    for (let i=keys.length-1; i>0; i--) {
        const j = Math.floor(rng.next()*(i+1));
        [keys[i],keys[j]] = [keys[j],keys[i]];
    }
    const weapons = Math.floor((keys.length + rng.next()*2)/2);
    const result: Record<string,boolean> = {};
    keys.forEach((key,i)=>result[key] = i < weapons);
    return result;
}

export const HUNTER_RECYCLER = 'story.r01.townsperson';

export function createHunterStart(initial: ReadonlyData<Snapshot>, maps: MapRegistry, heroName: string): Snapshot {
    const start = copy(initial) as Snapshot;
    const home = maps.r01_town_room_father;
    const world = maps.r01_world;
    // The handover starts face to face. Re-entry and recovery still use the doorway.
    const father = home?.objects.find(o=>o.id==='facility.r01.father')?.resident;
    const startAt = father && {x:father.x,y:father.y+1,facing:'north' as const};
    // The road immediately north of the recycler has room to board and turn.
    const parked = world?.spawns.from_factory;
    if (!startAt || !passable(home, startAt, 'walk') || portalAt(home, startAt) || residentBlocks(home,startAt,1)
        || !parked || !passable(world, parked, 'drive') || portalAt(world, parked)) {
        throw new Error('Missing or blocked hunter starting positions');
    }
    const component = (id: string) => start.ecs.entities.find(entity => entity.components.identity?.persistentId === id)!.components;
    const hero = component(HERO), vehicle = component(TANK), bag = component(INVENTORY).inventory!;
    hero.position = { ...startAt, mapId: home.id };
    hero.actor!.hp = hero.actor!.maxHp;
    hero.driver!.mode = 'walk';
    vehicle.position = { ...parked, mapId: world.id };
    const { startingItems } = chapterProgress;
    bag.items = copy([...startingItems['start.surface'], ...startingItems['start.encounters']]);
    bag.money = 60;
    start.heroName = heroName;
    start.map = { mapId: home.id, movedDistance: 0, encounterDistance: 0, safeDistance: 0 };
    // The hero begins at home. The town gate and services remain available from the first walk.
    start.flags = { R01_HUNTER_START: true, R01_HOME: true, R01_FATHER_NEWS: true };
    for (const key of Object.keys(initial.flags)) {
        if (key.startsWith('CAMP_WEAPONS_')) start.flags[key] = initial.flags[key];
    }
    return start;
}

export function firstTankName(snapshot: ReadonlyData<Snapshot>): string {
    const first = snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === TANK);
    return first?.components.vehicle?.name || chapterProgress.startingLoadout.vehicleName;
}

export function hunterVehiclePending(flags: Readonly<Record<string, boolean>>): boolean {
    return !!flags.R01_HUNTER_START && !flags.R01_FIRST_TANK;
}

export function firstVehicleAvailable(flags: Readonly<Record<string, boolean>>): boolean {
    return !!flags.R01_FIRST_TANK || !(flags.R01_WAKE || flags.R01_HUNTER_START);
}

/** The town's patrol protects the outbound main road until the first vehicle is collected. */
export function hunterRoadSafe(map: MapDefinition, point: Point, flags: Readonly<Record<string, boolean>>): boolean {
    const factory = map.spawns.from_factory, town = map.spawns.from_town;
    if (map.id !== 'r01_world' || !hunterVehiclePending(flags) || !factory || !town) return false;
    if (point.x < factory.x - 3 || point.x > town.x + 2 || point.y < factory.y || point.y > town.y + 2) return false;
    const index = (point.y - (map.originY ?? 0)) * map.width + point.x - (map.originX ?? 0);
    return map.encounterRoads?.cells[index] === '2';
}
