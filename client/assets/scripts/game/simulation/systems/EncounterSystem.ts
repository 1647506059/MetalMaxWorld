import { contains, encounterRulesAt, encounterZoneActive, isEncounterSafe } from '../../content/definitions/MapDefinition';
import type { EncounterZone, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { WildFieldEntity } from '../ecs/MapEntities';
import { HERO } from '../contracts/Contracts';
import type { Components } from '../contracts/Contracts';
import { World } from '../ecs/World';
import { Random } from '../random/Random';
import { startBattle } from './BattleSystem';
import { encounterBounty } from './FieldBountySystem';
import { hunterRoadSafe } from '../HunterStart';
import type { Emit, GameState } from './BattleSystem';
import { driverEntity, linkedVehicleEntity } from './TravelSystem';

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
    if (isEncounterSafe(map, point) || hunterRoadSafe(map, point, state.flags)) return;
    const eligible = (zone: EncounterZone) => encounterZoneActive(zone,point,state.flags);
    const wild = wildCandidates?.find(candidate => eligible(candidate.zone));
    const zone = wildCandidates ? wild?.zone : map.encounterZones.find(eligible);
    if (!zone) return;
    const rules = encounterRulesAt(map, point, zone)!;
    const driver = driverEntity(ecs, HERO);
    if (ecs.get(driver, 'driver').mode === 'drive') {
        const entity = linkedVehicleEntity(ecs, driver);
        const vehicle = ecs.get(entity, 'vehicle');
        const remaining = vehicle.camouflageSteps ?? 0;
        if (remaining > 0) {
            ecs.set(entity, 'vehicle', { ...vehicle, camouflageSteps: remaining - 1 });
            ecs.flush();
            // Every other eligible step skips progress and its associated random roll.
            if (remaining % 2 === 0) return;
        }
    }
    state.map.encounterDistance++;
    if (state.map.encounterDistance < rules.minSteps) return;
    const rng = new Random(state.random.encounter), value = rng.next(); state.random.encounter = rng.save();
    const guaranteed = rules.maxSteps !== undefined && state.map.encounterDistance >= rules.maxSteps;
    if (!guaranteed && value >= rules.chance) return;
    const bounty = encounterBounty(state, zone.id, () => rng.next());
    state.random.encounter = rng.save();
    if (bounty) {
        startBattle(ecs, state, bounty.tableId, 'random', null, zone.backgroundKey, emit);
        if (state.battle) state.battle.bountyId = bounty.id;
    } else {
        const region = zone.regions?.find(candidate => contains(candidate, point)) ?? zone;
        // Several habitats can share one streamed chunk. A wounded pack belongs to its own table.
        const subregionId = wild && region !== zone ? wild.id + ':' + region.tableId : undefined;
        const survivors = subregionId ? state.fieldEntityStates?.[map.id]?.[subregionId]?.survivors : wild?.status.survivors;
        startBattle(ecs, state, region.tableId, 'random', null, region.backgroundKey, emit, subregionId ?? wild?.id, survivors);
    }
}
