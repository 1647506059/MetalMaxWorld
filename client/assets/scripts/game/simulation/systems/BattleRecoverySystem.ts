import { passable } from '../../content/definitions/MapDefinition';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import { HERO } from '../contracts/Contracts';
import type { Components } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { World } from '../ecs/World';
import { finishBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { FIRST_BOSS, recoverFirstBattleEvidence } from './ChapterSystem';
import { relocateDriver } from './TravelSystem';

export function completeBattle(ecs: World<Components>, state: GameState, map: MapDefinition, emit: Emit): void {
    const battle = state.battle!;
    if (battle.outcome === 'defeat') {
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
            ecs.set(hero, 'actor', { ...actor, hp: actor.maxHp });
            if (driver.mode === 'drive') {
                const vehicle = ecs.get(vehicleEntity, 'vehicle');
                ecs.set(vehicleEntity, 'vehicle', { ...vehicle, sp: Math.max(1, Math.floor(vehicle.maxSp * 0.2)) });
            }
        }
        ecs.flush();
        const mode = checkpoint ? 'drive' : driver.mode;
        const spawnKey = battle.sourceObjectId === FIRST_BOSS ? 'from_lab' : state.flags.R01_HOME ? 'from_town' : 'from_factory';
        const spawn = map.spawns[spawnKey] || Object.values(map.spawns).find(point => passable(map, point, mode))!;
        relocateDriver(ecs, HERO, { ...spawn, mapId: battle.mapId });
    }
    const firstBattle = battle.sourceObjectId === FIRST_BOSS;
    if (firstBattle && battle.outcome === 'victory') recoverFirstBattleEvidence(ecs, state);
    finishBattle(ecs, state);
    state.map.safeDistance = map.encounterRules?.graceSteps || 6;
    emit('BattleFinished', { battleId: battle.id, outcome: battle.outcome!, text: firstBattle
        ? battle.outcome === 'victory' ? '回收实验标签和运输标记。可在装备中安装缴获的 20mm 机关炮。' : '返回转运间检查点，出战前的车况与物资已恢复。'
        : '返回探索。' });
}
