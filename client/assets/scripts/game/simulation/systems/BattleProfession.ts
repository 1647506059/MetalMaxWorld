import type { Components, Snapshot } from '../contracts/Contracts';
import { HERO, TANK } from '../contracts/Contracts';
import type { BattleDriverSwap } from '../contracts/BattleContracts';
import { hunterVehiclePending } from '../HunterStart';
import { pupaContract } from '../../content/definitions/BattleDefinition';
import { actorAttributes } from '../ActorProgression';
import type { ReadonlyData } from '../ecs/World';
import { inventoryOwner } from '../InventoryOwnership';
import { nearVehicle, tankDriveReady, vehicleLoad } from './VehicleSystem';

type CrewSnapshot = ReadonlyData<Pick<Snapshot, 'battle' | 'ecs'>>;

/** Only occupied seats in the same convoy can be exchanged. A single order reserves both drivers. */
export function battleDriverSwaps(snapshot: CrewSnapshot & Pick<ReadonlyData<Snapshot>, 'flags'>): BattleDriverSwap[] {
    const battle = snapshot.battle;
    if (!battle?.partyIds || battle.phase !== 'command' || battle.sourceObjectId === pupaContract.objectId) return [];
    const entries = snapshot.ecs.entities.map(e => e.components);
    const get = (id: string) => entries.find(c => c.identity?.persistentId === id);
    if (get(HERO)?.driver?.towedVehicleId) return [];
    const taken = new Set(Object.keys(battle.queuedActions ?? {}));
    for (const order of Object.values(battle.queuedActions ?? {})) {
        if (order.type === 'SwapDrivers') taken.add(order.otherId);
    }
    const seats = battle.partyIds.flatMap(id => {
        const person = get(id), driver = person?.driver, position = person?.position;
        if (!person?.actor?.hp || !position || position.mapId !== battle.mapId || person.partyMember?.recovery ||
            driver?.mode !== 'drive' || person.battleUnit?.battleId !== battle.id) return [];
        const vehicleId = driver.vehicleId, car = get(vehicleId);
        if (vehicleId === TANK && hunterVehiclePending(snapshot.flags) || !car?.vehicle || !car.position ||
            !nearVehicle(position,car.position) || !tankDriveReady(car.vehicle as Components['vehicle'])) return [];
        return [{id,vehicleId,position,ready:!person.battleUnit.paralysisTurns && !taken.has(id)}];
    });
    const from = seats.find(seat => seat.id === battle.activeMemberId);
    if (!from?.ready) return [];
    const nearby = new Set([from]);
    for (const seat of nearby) for (const other of seats) {
        if (nearVehicle(seat.position,other.position,1)) nearby.add(other);
    }
    return seats.filter(to => to.ready && to.vehicleId !== from.vehicleId && nearby.has(to)).map(to => ({
        type:'SwapDrivers',actorId:from.id,vehicleId:from.vehicleId,otherId:to.id,otherVehicleId:to.vehicleId,round:battle.round,
    }));
}

const scrapId = 'item.scrap';

export interface BattleRepairPlan {
    targetId: string;
    vehicleId: string;
    instanceId: string;
    sp: number;
    amount: number;
}

/** Only the mechanic's active crew can contribute scrap. The lowest SP is the default cursor. */
export function battleRepairChoices(snapshot: CrewSnapshot, actorId: string): { plans: BattleRepairPlan[]; reason?: string } {
    const entries = snapshot.ecs.entities.map(entry => entry.components);
    const mechanic = entries.find(entry => entry.identity?.persistentId === actorId);
    const ids = snapshot.battle?.partyIds ?? [HERO];
    if (mechanic?.partyMember?.role !== 'mechanic' || !ids.includes(actorId) || !mechanic.actor?.hp ||
        mechanic.battleUnit?.battleId !== snapshot.battle?.id || mechanic.battleUnit?.paralysisTurns)
        return { plans: [], reason: '需要能行动的机械师。' };
    if (mechanic.driver?.mode !== 'walk') return { plans: [], reason: '机械师需要下车才能抢修。' };
    const crew = entries.filter(entry => entry.identity && ids.includes(entry.identity.persistentId) &&
        !!entry.actor?.hp && entry.battleUnit?.battleId === snapshot.battle?.id);
    const scrap = entries.find(entry => entry.inventory)?.inventory?.items.find(item =>
        item.templateId === scrapId && crew.some(member => member.identity?.persistentId === inventoryOwner(item)));
    if (!scrap) return { plans: [], reason: '队员随身需要一件回收废料。' };
    const repairPower = actorAttributes(mechanic.actor, 'mechanic').fieldRepair;
    const plans = crew.flatMap(member => {
        if (member.driver?.mode !== 'drive') return [];
        const vehicle = entries.find(entry => entry.identity?.persistentId === member.driver?.vehicleId)?.vehicle;
        if (!vehicle || vehicle.rental) return [];
        const amount = Math.min(repairPower, vehicleLoad(vehicle as Components['vehicle']).armorAddable);
        return amount > 0 ? [{ targetId: member.identity!.persistentId, vehicleId: member.driver.vehicleId,
            instanceId: scrap.instanceId, amount, sp: vehicle.sp }] : [];
    }).sort((a,b) => a.sp - b.sp);
    return plans.length ? { plans } : { plans, reason: '没有正在驾驶且可补装甲的自有战车。' };
}

/** Legacy commands omit the driver. A manual order must never transfer to a different car. */
export function battleRepairPlan(snapshot: CrewSnapshot, actorId: string, targetId?: string): BattleRepairPlan | undefined {
    const {plans} = battleRepairChoices(snapshot,actorId);
    return targetId === undefined ? plans[0] : plans.find(plan => plan.targetId === targetId);
}

export function canProtect(snapshot: CrewSnapshot, actorId: string): boolean {
    const entries = snapshot.ecs.entities.map(entry => entry.components);
    const fighter = entries.find(entry => entry.identity?.persistentId === actorId);
    return fighter?.partyMember?.role === 'fighter' && fighter.driver?.mode === 'walk' && !!fighter.actor?.hp &&
        !fighter.battleUnit?.paralysisTurns && !!snapshot.battle?.partyIds?.some(id => id !== actorId &&
            entries.some(entry => entry.identity?.persistentId === id && !!entry.actor?.hp));
}
