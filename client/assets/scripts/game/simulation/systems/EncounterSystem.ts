import { contains, isEncounterSafe } from '../../content/definitions/MapDefinition';
import type { EncounterZone, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { WildFieldEntity } from '../ecs/MapEntities';
import type { Components } from '../contracts/Contracts';
import { World } from '../ecs/World';
import { Random } from '../random/Random';
import { startBattle } from './BattleSystem';
import { encounterBounty } from './FieldBountySystem';
import type { Emit, GameState } from './BattleSystem';

/** Called once per successful movement, after story and portal arbitration. */
export function encounterStep(ecs: World<Components>, state: GameState, map: MapDefinition, point: Point,
    visibleCandidates: readonly MapObject[], emit: Emit, wildCandidates?: readonly WildFieldEntity[]): void {
    if (!map.encounterRules) return;
    const resolved = state.mapChanges[map.id]?.resolvedIds || [];
    const visible = visibleCandidates.find(o => (!o.unlockFlag || state.flags[o.unlockFlag]) && !resolved.includes(o.id));
    if (visible) {
        startBattle(ecs, state, visible.encounterTableId!, 'visible', visible.id, visible.backgroundKey || 'battle.bg.r01.wilderness', emit, map.chunkSize ? visible.id : undefined);
        return;
    }
    if (state.map.safeDistance > 0) { state.map.safeDistance--; return; }
    if (isEncounterSafe(map, point)) return;
    const eligible = (zone: EncounterZone) => zone.enabled && (!zone.unlockFlag || state.flags[zone.unlockFlag]) && contains(zone, point);
    const wild = wildCandidates?.find(candidate => eligible(candidate.zone));
    const zone = wildCandidates ? wild?.zone : map.encounterZones.find(eligible);
    if (!zone) return;
    state.map.encounterDistance++;
    if (state.map.encounterDistance < map.encounterRules.minSteps) return;
    const rng = new Random(state.random.encounter), value = rng.next(); state.random.encounter = rng.save();
    const guaranteed = map.encounterRules.maxSteps !== undefined && state.map.encounterDistance >= map.encounterRules.maxSteps;
    if (!guaranteed && value >= map.encounterRules.chance) return;
    const bounty = encounterBounty(state, zone.id, () => rng.next());
    state.random.encounter = rng.save();
    if (bounty) {
        startBattle(ecs, state, bounty.tableId, 'random', null, zone.backgroundKey, emit);
        if (state.battle) state.battle.bountyId = bounty.id;
    } else startBattle(ecs, state, zone.tableId, 'random', null, zone.backgroundKey, emit, wild?.id, wild?.status.survivors);
}
