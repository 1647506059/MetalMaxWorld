import { contains } from '../../content/definitions/MapDefinition';
import type { MapDefinition, Point } from '../../content/definitions/MapDefinition';
import type { Components } from '../contracts/Contracts';
import { World } from '../ecs/World';
import { Random } from '../random/Random';
import { startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';

/** Called once per successful movement, after story and portal arbitration. */
export function encounterStep(ecs: World<Components>, state: GameState, map: MapDefinition, point: Point, emit: Emit): void {
    if (!map.encounterRules) return;
    const resolved = state.mapChanges[map.id]?.resolvedIds || [];
    const visible = map.objects.find(o => o.kind === 'visible-enemy' && o.encounterTableId &&
        contains(o, point) && (!o.unlockFlag || state.flags[o.unlockFlag]) && !resolved.includes(o.id));
    if (visible) {
        startBattle(ecs, state, visible.encounterTableId!, 'visible', visible.id, visible.backgroundKey || 'battle.bg.r01.wilderness', emit);
        return;
    }
    if (state.map.safeDistance > 0) { state.map.safeDistance--; return; }
    if (map.safeZones?.some(zone => contains(zone, point))) return;
    const zone = map.encounterZones.find(z => z.enabled && (!z.unlockFlag || state.flags[z.unlockFlag]) && contains(z, point));
    if (!zone) return;
    state.map.encounterDistance++;
    if (state.map.encounterDistance < map.encounterRules.minSteps) return;
    const rng = new Random(state.random.encounter), value = rng.next(); state.random.encounter = rng.save();
    if (value < map.encounterRules.chance) startBattle(ecs, state, zone.tableId, 'random', null, zone.backgroundKey, emit);
}
