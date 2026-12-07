import type { MapDefinition } from '../../content/definitions/MapDefinition';
import { prepareBattleEquipment, prepareChapterAction } from '../ChapterServices';
import type { ServiceResult } from '../ChapterServices';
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
    const party = {
        actor: ecs.get(hero, 'actor'), vehicle: ecs.get(vehicle, 'vehicle'), inventory: ecs.get(inventory, 'inventory'),
        hero: ecs.get(hero, 'position'), tank: ecs.get(vehicle, 'position'), driver,
        flags: state.flags, sequence,
    };
    const plan = command.type === 'Equip' ? prepareBattleEquipment(party, command) : prepareChapterAction(party, map, command, shop, serviceTown);
    if ('error' in plan) return plan;
    return { hero, vehicle, inventory, type: command.type, plan };
}

export function applyService(ecs: World<Components>, state: GameState, service: PreparedService, emit: Emit): void {
    const { hero, vehicle, inventory, type, plan } = service;
    ecs.set(hero, 'actor', plan.party.actor);
    ecs.set(inventory, 'inventory', plan.party.inventory);
    if (type === 'Equip') {
        emit('BattleEquipmentChanged', { battleId: state.battle!.id, text: plan.text });
        return;
    }
    ecs.set(vehicle, 'vehicle', plan.party.vehicle);
    ecs.set(vehicle, 'position', plan.party.tank);
    if (plan.equip20mm) state.flags.R01_20MM_EQUIP = true;
    emit('Interaction', { id: type, text: plan.text });
}
