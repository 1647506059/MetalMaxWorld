import { h07Checkpoint } from '../../content/definitions/BattleDefinition';
import { movementBarrier, passable } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapRegistry } from '../../content/definitions/MapDefinition';
import { HERO } from '../contracts/Contracts';
import type { Components, Position } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { ReadonlyData, World } from '../ecs/World';
import { finishBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { FIRST_BOSS, recoverFirstBattleEvidence } from './ChapterSystem';
import { linkedVehicleEntity, relocateDriver, travelPosition } from './TravelSystem';

export const BATTLE_RESCUE_PORTAL = 'system.r01.battle-rescue';
const RESCUE_SPAWN = 'entrance';

export function battleRescueMap(state: ReadonlyData<Pick<GameState,'battle'|'flags'>>, maps: MapRegistry): MapDefinition | undefined {
    if (state.battle?.outcome !== 'defeat' || state.battle.sourceObjectId === FIRST_BOSS || !state.flags.R01_HOME) return;
    const target = maps.r01_town_room_father;
    const spawn = target?.spawns[RESCUE_SPAWN];
    if (spawn && !movementBarrier(target, spawn, 'walk', state.flags)) return target;
}

/** Leave the result and deployment untouched until the repair shop scene is ready. */
export function requestBattleRescue(ecs: World<Components>, state: GameState, target: MapDefinition, emit: Emit): void {
    const pending = state.pending = {
        id: ++state.transitionSequence, portalId: BATTLE_RESCUE_PORTAL, sourceMapId: state.map.mapId,
        targetMapId: target.id, targetSpawnId: RESCUE_SPAWN, returnPoint: travelPosition(ecs, HERO),
    };
    emit('TransitionRequested', { transitionId: pending.id, portalId: pending.portalId, targetMapId: target.id });
}

export function battleRecoveryDestination(ecs: World<Components>, state: GameState, map: MapDefinition): Position | undefined {
    const battle = state.battle;
    if (battle?.outcome !== 'defeat') return;
    const hero = requireEntity(ecs, HERO, 'driver', 'battleCrew');
    const leaveTank = state.flags.R01_HOME && ecs.get(linkedVehicleEntity(ecs, hero), 'vehicle').partDamage !== undefined;
    const mode = ecs.get(hero, 'battleCrew').checkpoint ? 'drive' : leaveTank ? 'walk' : ecs.get(hero, 'driver').mode;
    // Re-entering from the surface must leave the driver on the supply side of the locked H-07 gate.
    const spawnKey = battle.sourceObjectId === FIRST_BOSS ? h07Checkpoint(state.flags).spawn : state.flags.R01_HOME ? 'from_town' : 'from_factory';
    const spawn = map.spawns[spawnKey] || Object.values(map.spawns).find(point => passable(map, point, mode))!;
    return { ...spawn, mapId: battle.mapId };
}

export function completeBattle(ecs: World<Components>, state: GameState, map: MapDefinition, emit: Emit, rescue?: Position): void {
    const battle = state.battle!;
    const destination = rescue ?? battleRecoveryDestination(ecs, state, map);
    let evacuated = false;
    if (destination) {
        const hero = requireEntity(ecs, HERO, 'actor', 'driver', 'position', 'battleCrew');
        const { vehicleEntity, inventoryEntity, checkpoint } = ecs.get(hero, 'battleCrew');
        const driver = ecs.get(hero, 'driver');
        if (checkpoint) {
            ecs.set(hero, 'actor', checkpoint.actor);
            ecs.set(hero, 'driver', { ...driver, mode: 'drive' });
            ecs.set(vehicleEntity, 'vehicle', checkpoint.vehicle);
            ecs.set(inventoryEntity, 'inventory', checkpoint.inventory);
        } else {
            const actor = ecs.get(hero, 'actor');
            const recovered = { ...actor, hp: actor.maxHp };
            if (rescue) delete recovered.corrosion;
            ecs.set(hero, 'actor', recovered);
            const vehicle = ecs.get(vehicleEntity, 'vehicle');
            if (rescue) {
                const walking: Components['driver'] = { ...driver, mode: 'walk' };
                delete walking.towedVehicleId;
                ecs.set(hero, 'driver', walking);
            } else if (state.flags.R01_HOME && vehicle.partDamage !== undefined) {
                ecs.set(hero, 'driver', { ...driver, mode: 'walk' });
                evacuated = true;
            } else if (driver.mode === 'drive') {
                ecs.set(vehicleEntity, 'vehicle', { ...vehicle, sp: Math.max(1, Math.floor(vehicle.maxSp * 0.2)) });
            }
        }
        ecs.flush();
        relocateDriver(ecs, HERO, destination);
    }
    const firstBattle = battle.sourceObjectId === FIRST_BOSS;
    if (firstBattle && battle.outcome === 'victory') {
        recoverFirstBattleEvidence(ecs, state);
        const vehicleEntity = linkedVehicleEntity(ecs, requireEntity(ecs, HERO, 'driver'));
        const vehicle = ecs.get(vehicleEntity, 'vehicle');
        // Late visitors can bring a vehicle whose components already have individual damage.
        if (!vehicle.partDamage) ecs.set(vehicleEntity, 'vehicle', { ...vehicle, partDamage: {} });
    }
    finishBattle(ecs, state);
    state.map.safeDistance = map.encounterRules?.graceSteps || 6;
    emit('BattleFinished', { battleId: battle.id, outcome: battle.outcome!, text: firstBattle
        ? battle.outcome === 'victory' ? '回收实验标签和运输标记。可在装备中安装缴获的 07机关炮。' : `已返回${h07Checkpoint(state.flags).name}，出战前的车况与物资已恢复。`
        : rescue ? '父亲在修理铺为你做了急救。车辆留在战败时的位置，倒地的同伴已被送回各自初遇地点。'
            : evacuated ? '你已撤回安全处，战车留在失利地点。可回去取车，或到修理铺请求拖救。' : '返回探索。' });
}
