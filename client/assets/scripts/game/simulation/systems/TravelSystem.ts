import { movementBarrier, portalAt } from '../../content/definitions/MapDefinition';
import type { LoadedCollision, MapDefinition, Portal, TravelMode } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, isPersonalSlot, TANK } from '../contracts/Contracts';
import type { Command, Components, DomainEvent, MapSession, Position } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, World } from '../ecs/World';
import { MAX_TRAVEL_STEP, travelStep } from '../Movement';
import { brokenDrivingPart, partDisabledByWear, travelDestination, vehicleOverload, vehiclePartLabels } from './VehicleSystem';
import { hunterVehiclePending } from '../HunterStart';

type TravelCommand = Extract<Command, { type: 'Move' | 'Step' | 'Face' | 'ChangeTravelMode' }>;
type TravelEmit = (type: DomainEvent['type'], data: DomainEvent['data']) => void;

interface Traveler {
    actor: Entity;
    vehicle?: Entity;
}

export interface TravelAdvance {
    from: Position;
    to: Position;
    entered: boolean;
    tileCompleted: boolean;
    portal?: Portal;
}

export type TravelPlan = Traveler & (
    | { kind: 'face'; position?: Position }
    | { kind: 'mode'; position: Position; driver: Components['driver'] }
    | { kind: 'move'; from: Position; to: Position; mode: TravelMode; entered: boolean; portal?: Portal;
        continuous: boolean; travelled: number; blocked?: { x: number; y: number; text: string } }
);

export function isTravelCommand(command: Command): command is TravelCommand {
    switch (command.type) {
        case 'Move':
        case 'Step':
        case 'Face':
        case 'ChangeTravelMode': return true;
        default: return false;
    }
}

export function driverEntity(ecs: World<Components>, persistentId: string): Entity {
    return requireEntity(ecs, persistentId, 'position', 'driver');
}

function vehicleEntity(ecs: World<Components>, persistentId: string): Entity {
    return requireEntity(ecs, persistentId, 'position', 'vehicle');
}

export function linkedVehicleEntity(ecs: World<Components>, driver: Entity): Entity {
    return vehicleEntity(ecs, ecs.get(driver, 'driver').vehicleId);
}

export function travelPosition(ecs: World<Components>, actorId: string): Position {
    return ecs.get(driverEntity(ecs, actorId), 'position');
}

export function travelMode(ecs: World<Components>, actorId: string): TravelMode {
    return ecs.get(driverEntity(ecs, actorId), 'driver').mode;
}

/** Only the leader's current vehicle shares the party's active equipment table.
 * Keep the item instances with their vehicle when boarding, trading seats or returning a rental. */
export function activateVehicleEquipment(ecs: World<Components>, inventory: Entity, next: Entity, previous?: Entity): void {
    const bag = ecs.get(inventory,'inventory');
    const equipped = Object.entries(bag.equippedIds ?? {}).filter(([,id])=>!!id);
    if (previous !== undefined) {
        const car = ecs.get(previous,'vehicle');
        car.storedMounts = Object.fromEntries(equipped.filter(([slot])=>!isPersonalSlot(slot)));
        ecs.set(previous,'vehicle',car);
    }
    const car = ecs.get(next,'vehicle');
    bag.equippedIds = { ...Object.fromEntries(equipped.filter(([slot])=>isPersonalSlot(slot))), ...car.storedMounts };
    delete car.storedMounts;
    ecs.set(next,'vehicle',car);
    ecs.set(inventory,'inventory',bag);
}

function writePosition(ecs: World<Components>, traveler: Traveler, position: Position): void {
    ecs.set(traveler.actor, 'position', position);
    if (traveler.vehicle !== undefined) ecs.set(traveler.vehicle, 'position', position);
    ecs.flush();
}

function writeTowPosition(ecs: World<Components>, driver: Components['driver'], position: Position): void {
    if (driver.mode === 'drive' && driver.towedVehicleId)
        ecs.set(vehicleEntity(ecs, driver.towedVehicleId), 'position', position);
}

/** Story teleports and scene changes move the same driving pair as exploration. */
export function relocateDriver(ecs: World<Components>, actorId: string, position: Position): void {
    const actor = driverEntity(ecs, actorId);
    const driver = ecs.get(actor, 'driver');
    const vehicle = driver.mode === 'drive' ? vehicleEntity(ecs, driver.vehicleId) : undefined;
    writeTowPosition(ecs, driver, position);
    writePosition(ecs, { actor, vehicle }, position);
}

/** Validate a command and plan its write set before consuming a simulation tick. */
export function prepareTravel(ecs: World<Components>, actorId: string, map: MapDefinition,
    flags: Readonly<Record<string, boolean>>, command: TravelCommand, collision?: LoadedCollision, selectedVehicle?: string): TravelPlan | { error: string } {
    if (command.type === 'ChangeTravelMode') {
        if (command.mode !== 'walk' && command.mode !== 'drive') return { error: 'Invalid travel mode' };
    } else if (!Object.prototype.hasOwnProperty.call(DIRECTIONS, command.direction)) {
        return { error: 'Invalid direction' };
    }
    if (command.type === 'Step' && (!Number.isFinite(command.distance) || command.distance <= 0 || command.distance > MAX_TRAVEL_STEP))
        return { error: 'Invalid travel distance' };

    const actor = driverEntity(ecs, actorId);
    const driver = ecs.get(actor, 'driver');
    const from = ecs.get(actor, 'position');
    const mode = driver.mode;
    if (command.type === 'ChangeTravelMode') {
        const vehicleId = command.mode === 'drive' ? selectedVehicle || driver.vehicleId : driver.vehicleId;
        if (command.mode === 'drive' && vehicleId === TANK && hunterVehiclePending(flags)) {
            return { error: '先到北岸回收厂外，找过磅处的回收工验车。' };
        }
        const linked = vehicleEntity(ecs, vehicleId);
        const position = travelDestination(map, from, ecs.get(linked, 'position'), mode, command.mode, flags, collision);
        if (typeof position === 'string') return { error: position };
        return { kind: 'mode', actor, vehicle: command.mode === 'drive' ? linked : undefined,
            position, driver: { ...driver, vehicleId, mode: command.mode } };
    }

    const vehicle = mode === 'drive' ? vehicleEntity(ecs, driver.vehicleId) : undefined;
    if (command.type === 'Face') {
        const position = command.direction !== from.facing ? { ...from, facing: command.direction } : undefined;
        return { kind: 'face', actor, vehicle, position };
    }
    if (vehicle !== undefined) {
        const condition = ecs.get(vehicle, 'vehicle');
        const fault = brokenDrivingPart(condition);
        if (fault) {
            const advice = condition.rental ? '租用车请交工坊维修。'
                : partDisabledByWear(condition,fault) ? '整车磨损，请下车回修理铺拖车。'
                : '请查看「整备 → 野外维修」，也可回修理铺拖车。';
            return { error: vehiclePartLabels[fault]+'损坏。'+advice };
        }
        const over = vehicleOverload(condition);
        if (over && condition.deposit === 'item.fc.dd')
            return { error: '战车超载 ' + over.kg + ' kg，铅竹重 100 kg。请先在「整备 → 洗车」清理铅竹。' };
        if (over) return { error: '战车超载 ' + over.kg + ' kg。' + (over.unloadSp && !condition.rental
            ? '在「整备」卸下 ' + over.unloadSp + ' SP。' : '请减轻部件重量或更换发动机。') };
    }

    const delta = DIRECTIONS[command.direction];
    const step = command.type === 'Step' ? travelStep(map, from, command.direction, command.distance, mode, flags, collision) : undefined;
    const to = step?.position ?? { ...from, x: from.x + delta.x, y: from.y + delta.y, facing: command.direction };
    const entered = from.x !== to.x || from.y !== to.y;
    const portal = entered ? portalAt(map, to, flags) : undefined;
    const barrier = step ? step.stopped : movementBarrier(map, to, mode, flags, portal ?? null, collision);
    const obstacle = step?.neighbour ?? to;
    return { kind: 'move', actor, vehicle, from, to, mode, entered, portal, continuous: !!step,
        travelled: step?.travelled ?? (barrier ? 0 : 1),
        blocked: barrier ? { x: obstacle.x, y: obstacle.y, text: barrier.text } : undefined };
}

/** Commit ECS writes before the caller checks story, portals or encounters at the new cell. */
export function applyTravel(ecs: World<Components>, session: MapSession, plan: TravelPlan, emit: TravelEmit): TravelAdvance | undefined {
    if (plan.kind === 'face') {
        if (plan.position) writePosition(ecs, plan, plan.position);
        return;
    }
    if (plan.kind === 'mode') {
        ecs.set(plan.actor, 'driver', plan.driver);
        writePosition(ecs, plan, plan.position);
        emit('TravelModeChanged', { mode: plan.driver.mode });
        return;
    }

    const { from, to, mode, entered, portal, continuous, travelled, blocked } = plan;
    const turned = from.facing !== to.facing;
    let tileCompleted = false;
    if (travelled > 0) {
        tileCompleted = !continuous;
        if (continuous) {
            const total = (session.travelRemainder ?? 0) + travelled;
            tileCompleted = total >= 1 - 1e-9;
            session.travelRemainder = tileCompleted ? Math.max(0, total - 1) : total;
        }
        if (tileCompleted) session.movedDistance++;
        if (entered) writeTowPosition(ecs, ecs.get(plan.actor, 'driver'), { ...from, facing: to.facing });
        writePosition(ecs, plan, to);
        emit(continuous ? 'PositionAdvanced' : 'Moved', { mapId: session.mapId, x: to.x, y: to.y,
            distance: travelled, mode, entered, tileCompleted, turned });
    } else if (turned) {
        writePosition(ecs, plan, { ...from, facing: to.facing });
    }
    if (blocked) emit('Blocked', { mapId: session.mapId, x: blocked.x, y: blocked.y, distance: 0, text: blocked.text });
    if (travelled > 0) return { from, to, entered, tileCompleted, portal };
}
