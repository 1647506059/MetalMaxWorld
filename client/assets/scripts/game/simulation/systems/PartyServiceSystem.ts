import type { MapDefinition } from '../../content/definitions/MapDefinition';
import { claimedBountyCount, FATHER_WORKSHOP, forShopCustomer, forVehicleInventory, prepareBattleEquipment, prepareChapterAction } from '../ChapterServices';
import type { ServiceParty, ServiceResult } from '../ChapterServices';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { ChapterCommand, Components } from '../contracts/Contracts';
import type { BattleEquipmentAction } from '../contracts/BattleContracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { MapEntities } from '../ecs/MapEntities';
import type { Entity, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { linkedVehicleEntity } from './TravelSystem';

interface PreparedService {
    hero: Entity;
    vehicle: Entity;
    inventory: Entity;
    companion?: Components['partyMember'];
    type: ChapterCommand['type'] | BattleEquipmentAction['type'];
    plan: Extract<ServiceResult, { ok: true }>;
}

export function prepareService(ecs: World<Components>, state: GameState, map: MapDefinition, objects: MapEntities,
    command: ChapterCommand | BattleEquipmentAction, sequence: number, serviceTown?: MapDefinition): PreparedService | { error: string } {
    const hero = requireEntity(ecs, HERO, 'actor', 'driver', 'position');
    const driver = ecs.get(hero, 'driver');
    const explicitName = command.type === 'Equipment' && command.action === 'name' && command.vehicleId !== undefined;
    const vehicle = explicitName
        ? ecs.query('identity', 'vehicle', 'position').find(entity => ecs.get(entity, 'identity').persistentId === command.vehicleId)
        : linkedVehicleEntity(ecs, hero);
    if (vehicle === undefined) return { error: '没有找到这辆战车。' };
    const inventory = requireEntity(ecs, INVENTORY, 'inventory');
    const shop = command.type === 'Shop' ? objects.object(map.id, command.objectId) ?? null : null;
    const base: ServiceParty = {
        actor: ecs.get(hero, 'actor'), vehicle: ecs.get(vehicle, 'vehicle'), inventory: ecs.get(inventory, 'inventory'),
        hero: ecs.get(hero, 'position'), tank: ecs.get(vehicle, 'position'), driver,
        flags: state.flags, sequence, claimedBounties:claimedBountyCount(state.rewards),
    };
    if (command.type==='Shop' && command.objectId===FATHER_WORKSHOP) {
        base.yard = {
            cars:ecs.query('identity','position','vehicle').map(e=>({id:ecs.get(e,'identity').persistentId,position:ecs.get(e,'position')})),
            drivers:ecs.query('driver').map(e=>ecs.get(e,'driver')),
        };
    }
    let party = base, actorEntity = hero, vehicleEntity = vehicle;
    let companion: Components['partyMember'] | undefined;
    if (command.type==='Equipment' && command.action==='equip' && command.vehicleId!==undefined) {
        const target = ecs.query('identity','position','vehicle').find(e=>ecs.get(e,'identity').persistentId===command.vehicleId);
        if (target===undefined) return {error:'没有找到这辆战车。'};
        const selected = forVehicleInventory(base,map,{
            identity:ecs.get(target,'identity'),position:ecs.get(target,'position'),vehicle:ecs.get(target,'vehicle'),
        });
        if (!selected) return {error:'请在战车旁更换部件。'};
        party = selected;
        vehicleEntity = target;
    } else if (command.type === 'Shop' && command.recipientId !== undefined) {
        const target = ecs.query('identity','position').find(e=>ecs.get(e,'identity').persistentId===command.recipientId);
        if (target === undefined) return {error:'没有找到办理对象。'};
        const info = ecs.has(target,'partyMember') ? ecs.get(target,'partyMember') : undefined;
        const selected = forShopCustomer(base,map,{
            identity:ecs.get(target,'identity'),position:ecs.get(target,'position'),partyMember:info,
            actor:ecs.has(target,'actor') ? ecs.get(target,'actor') : undefined,
            vehicle:ecs.has(target,'vehicle') ? ecs.get(target,'vehicle') : undefined,
        },command.objectId);
        if (!selected) return {error:'队员不在场或战车未停在本镇。'};
        party = selected;
        if (party.recipient === 'person') {
            actorEntity = target;
            companion = info;
        } else vehicleEntity = target;
    }
    const plan = command.type === 'Equip' ? prepareBattleEquipment(party, command) : prepareChapterAction(party, map, command, shop, serviceTown);
    if ('error' in plan) return plan;
    // Non-leader equipment IDs stay on the companion or parked car. The bag owns only the
    // leader's slots and those of the linked vehicle, even while the leader is on foot.
    if (companion || vehicleEntity !== vehicle) {
        const mounts = plan.party.inventory.equippedIds;
        if (companion) companion.mounts = mounts;
        else plan.party.vehicle.storedMounts = mounts;
        plan.party.inventory.equippedIds = base.inventory.equippedIds;
    }
    return { hero:actorEntity, vehicle:vehicleEntity, inventory, companion, type: command.type, plan };
}

export function applyService(ecs: World<Components>, state: GameState, service: PreparedService, emit: Emit): void {
    const { hero, vehicle, inventory, type, plan } = service;
    ecs.set(hero, 'actor', plan.party.actor);
    if (service.companion) ecs.set(hero,'partyMember',service.companion);
    ecs.set(inventory, 'inventory', plan.party.inventory);
    if (type === 'Equip') {
        emit('BattleEquipmentChanged', { battleId: state.battle!.id, text: plan.text });
        return;
    }
    ecs.set(vehicle, 'vehicle', plan.party.vehicle);
    ecs.set(vehicle, 'position', plan.party.tank);
    if (plan.equip20mm) state.flags.R01_20MM_EQUIP = true;
    if (plan.workshopFlag) state.flags[plan.workshopFlag] = true;
    emit('Interaction', { id: type, text: plan.text });
}
