import { interactionInReach, movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import type { LoadedCollision, MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { inventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY, isPersonalSlot, TANK } from '../contracts/Contracts';
import type { Components, EquipmentSlot, Position, Snapshot, VehicleWeaponSlot } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, ReadonlyData, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { applyTravel, prepareTravel } from './TravelSystem';
import { vehicleControlledByMember } from './PartySystem';
import type { TravelPlan } from './TravelSystem';
import { chassisEquipment, nearVehicle, tankDriveReady, vehicleLoad, vehicleName, vehiclePartLabels } from './VehicleSystem';

type WorkshopAction = keyof typeof chapterProgress.workshopServices;
type WorkshopCommand = { type: 'Expedition'; action: WorkshopAction; objectId: string; slot?: VehicleWeaponSlot };
export type ExpeditionCommand = WorkshopCommand
    | { type:'Expedition'; action:'purchaseStock'; objectId:string; vehicleId:string }
    | { type:'Expedition'; action:'acquire'; objectId:string; vehicleId:string }
    | { type: 'Expedition'; action: 'board'; vehicleId: string }
    | { type: 'Expedition'; action: 'tow'; vehicleId: string }
    | { type: 'Expedition'; action: 'releaseTow' }
    | { type: 'Expedition'; action: 'scan' }
    | { type: 'Expedition'; action: 'route'; destination: string; transport: 'radio' }
    | { type: 'Expedition'; action: 'armTransfer'; objectId: string; destination: string };
const { garageStock, garageVehicles, workshopServices } = chapterProgress;
const mechanicCounter = 'facility.r01.vehicle';
export const GARAGE_SECOND = 'vehicle.workshop.ranger';
export const GARAGE_RENTAL = 'vehicle.workshop.loaner';
const detectorItem = 'item.r01.salvage_probe';
export const routeBeacon = 'item.r01.route_beacon';
const townIds = ['r01_town', 'r01_pine', 'r01_dune'] as const;
const vehicleKeys = ['mainGun', 'secondaryGun', 'special', 'engine', 'control'] as const;
const upgrades = { engine: '强化发动机', shellRack: '扩充特种弹仓' } as const;
type Vehicle = Components['vehicle'];
type EquipmentIds = Partial<Record<EquipmentSlot, string>>;
interface FleetOption { label: string; detail: string; command: ExpeditionCommand; enabled: boolean; }
const workActions: ReadonlyArray<[WorkshopAction, string, string]> = [
    ['purchase', '收购' + garageVehicles.purchase.name, '自有战车 · 副炮座已启用'],
    ['rent', '借用' + garageVehicles.rent.name, '借车期间战斗收入减少'],
    ['return', '归还' + garageVehicles.rent.name, '归还附近工坊或停入城镇的备车'],
    ['engine', upgrades.engine, '本车承载上限 +' + workshopServices.engine.amount + 'kg'],
    ['shellRack', upgrades.shellRack, '本车特种弹仓 +' + workshopServices.shellRack.amount + '，车重 +' + workshopServices.shellRack.weightKg + 'kg'],
];

function workshopTown(map: MapDefinition, maps: MapRegistry): MapDefinition | undefined {
    return maps[map.parentTownId || map.id]?.spawns.garage ? maps[map.parentTownId || map.id] : undefined;
}
function vehicleEntries(snapshot: ReadonlyData<Snapshot>) {
    return snapshot.ecs.entities.filter(entry => entry.components.vehicle && entry.components.identity?.kind === 'vehicle');
}
function openableMounts(vehicle: Vehicle): readonly VehicleWeaponSlot[] {
    return (chassisEquipment(vehicle).openableMounts ?? []).filter(slot=>!(vehicle.mountSlots ?? []).includes(slot) && !vehicle[slot]);
}

function updateWorkshopVehicle(vehicle: Vehicle, action: 'engine' | 'shellRack' | 'mount', slot?: VehicleWeaponSlot): { label: string } | { error: string } {
    const previous = vehicleLoad(vehicle);
    let label: string;
    if (action === 'engine') {
        if ((vehicle.engineUpgrade ?? 0) >= 2) return {error:'发动机改造已达上限。'};
        vehicle.engineUpgrade = (vehicle.engineUpgrade ?? 0) + 1;
        label = upgrades.engine;
    } else if (action === 'shellRack') {
        if ((vehicle.shellCapacityUpgrade ?? 0) >= 2) return {error:'特种弹仓改造已达上限。'};
        vehicle.shellCapacityUpgrade = (vehicle.shellCapacityUpgrade ?? 0) + 1;
        label = upgrades.shellRack;
    } else {
        const openings = openableMounts(vehicle);
        const target = slot ?? (openings.includes('special') ? 'special' : openings[0]);
        if (!target || !openings.includes(target)) return {error:'该车型没有可开的对应武器孔。'};
        vehicle.mountSlots = [...(vehicle.mountSlots ?? ['mainGun', 'secondaryGun']), target];
        vehicle.mountUpgrades = [...(vehicle.mountUpgrades ?? []), target];
        label = '开设' + vehiclePartLabels[target] + '座';
    }
    const load = vehicleLoad(vehicle);
    if (load.remainingKg < 0 && load.remainingKg <= previous.remainingKg) return {error:'改造后超载，请先卸下装甲或提高承载。'};
    vehicle.maxSp = load.armorLimit;
    return {label};
}

function stockAt(row: typeof garageStock[number], map: MapDefinition, objectId: string): boolean {
    return row.source === 'purchase' ? objectId === mechanicCounter : row.mapId === map.id && row.objectId === objectId;
}
const allowedTown = (mapId: string) => townIds.some(id => id === mapId);
function evacuationRoute(map: MapDefinition, flags: Readonly<Record<string, boolean>>, maps: MapRegistry) {
    const exit = map.evacuation ?? (map.id === 'r01_factory'
        ? { targetMapId: 'r01_world', targetSpawnId: 'from_factory', requiresFlag: 'R01_FACTORY_OPEN' } : undefined);
    if (!exit || exit.requiresFlag && !flags[exit.requiresFlag]) return;
    const target = maps[exit.targetMapId];
    const point = target?.spawns[exit.targetSpawnId];
    if (!point || movementBarrier(target, point, 'drive', flags) || portalAt(target, point)) return;
    return { target, spawn: exit.targetSpawnId };
}
function visitedTown(snapshot: Pick<ReadonlyData<Snapshot>, 'flags' | 'returnPoints'>, map: MapDefinition,
    target: MapDefinition | undefined): target is MapDefinition {
    return !!target && allowedTown(target.id) && target.id !== (map.parentTownId ?? map.id)
        && !!(snapshot.flags['visited.'+target.id] || snapshot.returnPoints[target.id]);
}

export function fleetOptions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, maps: MapRegistry, object?: Pick<MapObject, 'id' | 'transferPad'>): FleetOption[] {
    if (!snapshot.flags.R01_HOME) return [];
    const hero = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components;
    const current = vehicleEntries(snapshot).find(entry => entry.components.identity?.persistentId === hero.driver!.vehicleId);
    const membership = vehicleEntries(snapshot).map(entry => entry.components.identity!.persistentId);
    const bag = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const cash = bag.money;
    if (object?.transferPad && hero.driver!.mode === 'walk') return townIds.flatMap(id => {
        const target = maps[id];
        if (!visitedTown(snapshot,map,target) || !target.spawns.transfer) return [];
        return [{label:target.title,detail:'踏上装置后转送',enabled:true,
            command:{type:'Expedition',action:'armTransfer',objectId:object.id,destination:id}}];
    });
    const acquisitions = !object || hero.driver!.mode !== 'walk' ? [] : garageStock.flatMap((row): FleetOption[] => {
        if (!stockAt(row,map,object.id) || !snapshot.flags[row.unlockFlag] || membership.includes(row.id)) return [];
        const label = row.source === 'discover' ? '调查并登记' : row.source === 'handover' ? '接收' : '收购';
        return [{ label:label+row.name, detail:row.detail+(row.price ? ' · '+row.price+'G' : ''), enabled:cash>=row.price,
            command:{type:'Expedition',action:row.source === 'purchase' ? 'purchaseStock' : 'acquire',objectId:object.id,vehicleId:row.id} }];
    });
    if (object?.id === mechanicCounter) {
        const town = workshopTown(map, maps);
        const vehicle = current?.components.vehicle;
        const parkedMap = current?.components.position?.mapId;
        const ready = !!vehicle && !vehicle.rental && !!parkedMap && (parkedMap === town?.id || parkedMap === map.id);
        const workshop: FleetOption[] = workActions.flatMap(([action, label, detail]) => {
            if (action === 'purchase' && membership.includes(GARAGE_SECOND) || action === 'rent' && membership.includes(GARAGE_RENTAL)
                || action === 'return' && !membership.includes(GARAGE_RENTAL)) return [];
            const available = action !== 'engine' && action !== 'shellRack'
                || ready && 'label' in updateWorkshopVehicle({...vehicle!},action);
            const price = workshopServices[action].price;
            return [{ label, detail: detail + (price ? ' · ' + price + 'G' : ' · 免费'),
                command: { type: 'Expedition', action, objectId: object.id },
                enabled: cash >= price && available }];
        });
        if (vehicle && !vehicle.rental) {
            for (const slot of openableMounts(vehicle)) {
                const label = '开设' + vehiclePartLabels[slot] + '座';
                workshop.push({ label, detail:'车重 +' + workshopServices.mount.weightKg + 'kg · ' + workshopServices.mount.price + 'G',
                    enabled:ready && cash >= workshopServices.mount.price && 'label' in updateWorkshopVehicle({...vehicle},'mount',slot),
                    command:{type:'Expedition',action:'mount',slot,objectId:object.id} });
            }
        }
        return [...workshop, ...acquisitions];
    }
    if (object) return acquisitions;
    const options: FleetOption[] = [];
    const towing = hero.driver!.towedVehicleId;
    const memberCars=new Set(snapshot.ecs.entities.flatMap(({components:entry}) =>
        entry.partyMember && entry.driver?.mode==='drive' ? [entry.driver.vehicleId] : []));
    const activeNearby = !!current?.components.position && nearVehicle(hero.position!, current.components.position, map.vehicleFootprint || 1);
    if (towing && activeNearby) options.push({label:'解除拖行',detail:'把拖行车辆停放在当前位置附近',enabled:true,
        command:{type:'Expedition',action:'releaseTow'}});
    for (const { components: { identity, vehicle, position } } of vehicleEntries(snapshot)) {
        const id = identity!.persistentId;
        if (towing || memberCars.has(id) || id === hero.driver!.vehicleId || !nearVehicle(hero.position!, position!, map.vehicleFootprint || 1)) continue;
        if (hero.driver!.mode === 'walk') {
            options.push({ label: '驾驶' + vehicleName(vehicle!), detail: tankDriveReady(vehicle!) ? '上车并切换当前战车' : '行驶部件需修复',
                enabled: true, command: { type: 'Expedition', action: 'board', vehicleId: id } });
        } else if (!vehicle!.rental) {
            options.push({ label: '拖行' + vehicleName(vehicle!), detail: '挂接到当前战车', enabled: !!current?.components.vehicle && tankDriveReady(current.components.vehicle),
                command: { type: 'Expedition', action: 'tow', vehicleId: id } });
        }
    }
    return [...options,...expeditionToolOptions(snapshot,map,maps)];
}

export function expeditionToolOptions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, maps: MapRegistry): FleetOption[] {
    if (!snapshot.flags.R01_HOME) return [];
    const {driver} = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components;
    const {items} = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const hasTool = (id: string, owner: string) => items.some(item => item.templateId === id && inventoryOwner(item) === owner);
    const options: FleetOption[] = [];
    if (hasTool(detectorItem,HERO)) options.push({label:'物资探针',detail:'探测附近的埋藏物',enabled:true,command:{type:'Expedition',action:'scan'}});
    if (driver?.mode !== 'drive' || !hasTool(routeBeacon,driver.vehicleId)) return options;
    const current = vehicleEntries(snapshot).find(entry => entry.components.identity?.persistentId === driver.vehicleId)?.components.vehicle;
    const enabled = !!current && tankDriveReady(current);
    const retreat = evacuationRoute(map,snapshot.flags,maps);
    const travel = (destination: string, label: string, detail: string): FleetOption => ({label,detail,enabled,
        command:{type:'Expedition',action:'route',destination,transport:'radio'}});
    if (retreat) options.push(travel(retreat.target.id,'车载领航器 · 撤回荒原',retreat.target.title));
    else if (map.id === 'r01_world' || allowedTown(map.id)) for (const id of townIds) {
        const target = maps[id];
        if (visitedTown(snapshot,map,target)) options.push(travel(id,'车载领航器 · '+target.title,'当前战车随行'));
    }
    return options;
}

type Plan =
    | { action: 'board'; travel: TravelPlan; next: Entity; previous: Entity; inventory: Entity; mounts: EquipmentIds; stored: Vehicle['storedMounts'] }
    | { action: 'route'; target: MapDefinition; spawn: string; from: Position }
    | { action: 'armTransfer'; sourceMapId: string; target: MapDefinition }
    | { action: 'scan'; label: string }
    | { action: 'hitch'; hero: Entity; driver: Components['driver']; detached?: { entity: Entity; position: Position }; label: string }
    | { action: 'add'; id: string; position: Position; vehicle: Vehicle; inventory: Entity; price: number }
    | { action: 'return'; loan: Entity; hero: Entity; inventory: Entity; price: number; fallbackId?: string }
    | { action: 'upgrade'; entity: Entity; vehicle: Vehicle; inventory: Entity; price: number; label: string };
function fleetVehicle(ecs: World<Components>, id: string): Entity | undefined {
    return ecs.query('identity', 'vehicle', 'position').find(e => ecs.get(e, 'identity').persistentId === id);
}
const unavailable = (error: string) => ({ error });
function personalMounts(ids: EquipmentIds = {}): EquipmentIds {
    return Object.fromEntries(Object.entries(ids).filter(([slot]) => isPersonalSlot(slot)));
}
function bankedIds(ids: EquipmentIds = {}): Vehicle['storedMounts'] {
    return Object.fromEntries(vehicleKeys.flatMap(slot => ids[slot] ? [[slot, ids[slot]]] : []));
}
function berth(ecs: World<Components>, town: MapDefinition, flags: Record<string, boolean>,
    garage = town.spawns.garage, exclude?: Entity, collision?: LoadedCollision): Position | undefined {
    const size = town.vehicleFootprint || 1;
    const parked = ecs.query('vehicle', 'position').filter(e => e !== exclude).map(e => ecs.get(e, 'position')).filter(p => p.mapId === town.id);
    for (let radius = 0; radius <= 8; radius++) {
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
            if (Math.abs(dx) + Math.abs(dy) !== radius) continue;
            const p = { ...garage, x: garage.x + dx, y: garage.y + dy, mapId: town.id };
            if (movementBarrier(town, p, 'drive', flags, null, collision) || portalAt(town, p)) continue;
            if (parked.some(car => Math.abs(p.x - car.x) < size && Math.abs(p.y - car.y) < size)) continue;
            return p;
        }
    }
}
function prepareRegistration(ecs: World<Components>, state: GameState, inventory: Entity, map: MapDefinition,
    id: string, vehicle: Vehicle, price: number, point = map.spawns.garage, collision?: LoadedCollision): Plan | { error: string } {
    if (fleetVehicle(ecs,id) !== undefined) return unavailable('车队已登记过这辆车。');
    if (ecs.get(inventory,'inventory').money < price) return unavailable('持有金钱不足。');
    const position = berth(ecs,map,state.flags,point,undefined,collision);
    if (!position) return unavailable('附近没有空余车位。');
    return {action:'add',id,position,vehicle:{...vehicle,maxSp:vehicleLoad(vehicle).armorLimit},inventory,price};
}

export function prepareExpedition(ecs: World<Components>, state: GameState, map: MapDefinition, maps: MapRegistry,
    command: ExpeditionCommand, counter?: MapObject, collision?: LoadedCollision, field?: readonly ReadonlyData<MapObject>[]): Plan | { error: string } {
    if (!state.flags.R01_HOME) return unavailable('先去锈河镇向父亲报平安。');
    const hero = requireEntity(ecs, HERO, 'driver', 'position');
    const driver = ecs.get(hero, 'driver'), from = ecs.get(hero, 'position');
    const current = requireEntity(ecs, driver.vehicleId, 'vehicle', 'position');
    const inventory = requireEntity(ecs, INVENTORY, 'inventory');
    const bag = ecs.get(inventory, 'inventory');
    if (command.action === 'scan') {
        if (!bag.items.some(item => item.templateId === detectorItem && inventoryOwner(item) === HERO)) return unavailable('主角没有携带物资探针。');
        const target = (field ?? map.objects).filter(object => object.buried
            && !state.flags[object.id] && (!object.unlockFlag || state.flags[object.unlockFlag]))
            .map(object => ({dx:object.x-from.x,dy:object.y-from.y}))
            .map(offset => ({...offset,range:Math.abs(offset.dx)+Math.abs(offset.dy)}))
            .filter(offset=>offset.range<=18).sort((a,b)=>a.range-b.range)[0];
        const direction = target && ((target.dy<0?'北':target.dy>0?'南':'') + (target.dx<0?'西':target.dx>0?'东':''));
        return { action:'scan', label: target ? target.range ? '探针在' + direction + '侧约 ' + target.range + ' 格处发现信号。' : '探针在脚下发现信号。'
            : '附近没有埋藏物的信号。' };
    }
    if (command.action === 'armTransfer') {
        const target = maps[command.destination];
        if (!counter?.transferPad || driver.mode !== 'walk' || !interactionInReach(counter,from)
            || counter.unlockFlag && !state.flags[counter.unlockFlag]) return unavailable('请步行到转送装置前调查。');
        if (!visitedTown(state,map,target) || !target.spawns.transfer) return unavailable('只能转送到已到访的其他城镇。');
        return {action:'armTransfer',sourceMapId:map.id,target};
    }
    if (command.action === 'route') {
        const target = maps[command.destination];
        if (driver.mode !== 'drive' || command.transport !== 'radio'
            || !bag.items.some(item => item.templateId === routeBeacon && inventoryOwner(item) === driver.vehicleId))
            return unavailable('请在装备领航器的战车内使用。');
        const evacuation = evacuationRoute(map, state.flags, maps);
        const retreat = evacuation?.target.id === command.destination ? evacuation : undefined;
        if (!retreat && (!(map.id === 'r01_world' || allowedTown(map.id)) || !visitedTown(state,map,target)))
            return unavailable('领航器可从迷宫撤回野外，或驶向已到访的城镇。');
        if (!tankDriveReady(ecs.get(current, 'vehicle'))) return unavailable('战车无法自走。');
        const spawn = retreat?.spawn ?? 'garage';
        if (!target.spawns[spawn] || !passable(target, target.spawns[spawn], driver.mode)) return unavailable('目的地暂无法通行。');
        if (driver.mode === 'drive' && ecs.query('vehicle', 'position').some(e => {
            if (e === current) return false;
            const parked = ecs.get(e, 'position'), entrance = target.spawns[spawn], size = target.vehicleFootprint || 1;
            return parked.mapId === target.id && Math.abs(parked.x - entrance.x) < size && Math.abs(parked.y - entrance.y) < size;
        })) return unavailable('目的车库入口有车辆停放，请从道路进入。');
        return { action: 'route', target, spawn, from };
    }
    if (command.action === 'tow') {
        const target = fleetVehicle(ecs, command.vehicleId);
        if (target === undefined || target === current || driver.towedVehicleId || driver.mode !== 'drive' || vehicleControlledByMember(ecs,command.vehicleId))
            return unavailable('驾驶时一次可挂接一辆本地车辆。');
        const vehicle = ecs.get(target, 'vehicle');
        if (vehicle.rental || !tankDriveReady(ecs.get(current,'vehicle'))
            || !nearVehicle(from, ecs.get(target, 'position'), map.vehicleFootprint || 1)) return unavailable('需要可行驶的战车，并靠近待拖行车辆。');
        return { action: 'hitch', hero, driver: { ...driver, towedVehicleId: command.vehicleId }, label: '已挂接' + vehicleName(vehicle) + '。' };
    }
    if (command.action === 'releaseTow') {
        const target = driver.towedVehicleId && fleetVehicle(ecs, driver.towedVehicleId);
        const currentPosition = ecs.get(current, 'position');
        if (typeof target !== 'number' || !nearVehicle(from, currentPosition, map.vehicleFootprint || 1)) return unavailable('请靠近拖车再解除挂接。');
        const position = berth(ecs, map, state.flags, currentPosition, target, collision);
        if (!position) return unavailable('附近没有空余车位。');
        const nextDriver = { ...driver };
        delete nextDriver.towedVehicleId;
        return { action: 'hitch', hero, driver: nextDriver, detached: { entity: target, position }, label: '已解除拖行，车辆停在附近。' };
    }
    if (command.action === 'board') {
        if (driver.towedVehicleId) return unavailable('请先解除拖行，再换车。');
        const next = fleetVehicle(ecs, command.vehicleId);
        if (next === undefined || next === current || driver.mode !== 'walk' || vehicleControlledByMember(ecs,command.vehicleId)) return unavailable('先下车，再到要驾驶的战车旁。');
        if (!nearVehicle(from, ecs.get(next, 'position'), map.vehicleFootprint || 1)) return unavailable('请走到这辆战车旁再登车。');
        const travel = prepareTravel(ecs, HERO, map, state.flags, { type: 'ChangeTravelMode', mode: 'drive' }, collision, command.vehicleId);
        if ('error' in travel) return travel;
        return { action: 'board', travel, next, previous: current, inventory,
            mounts: { ...personalMounts(bag.equippedIds), ...ecs.get(next, 'vehicle').storedMounts },
            stored: bankedIds(bag.equippedIds) };
    }
    const reachable = counter?.id === command.objectId && driver.mode === 'walk' && interactionInReach(counter, from);
    const town = workshopTown(map,maps);
    if (command.action === 'purchaseStock' || command.action === 'acquire') {
        const stock = garageStock.find(row=>row.id===command.vehicleId && stockAt(row,map,command.objectId)
            && (command.action==='purchaseStock') === (row.source==='purchase') && state.flags[row.unlockFlag]);
        if (!reachable || !stock) return unavailable('请下车靠近交车地点，并确认已满足登记条件。');
        if (stock.source === 'discover' && counter) {
            const point: Position = { x:counter.x, y:counter.y, facing:from.facing, mapId:map.id };
            return prepareRegistration(ecs,state,inventory,map,stock.id,stock.vehicle,stock.price,point,collision);
        }
        if (!town) return unavailable('本地没有可用车库。');
        return prepareRegistration(ecs,state,inventory,town,stock.id,stock.vehicle,stock.price);
    }
    if (!reachable || command.objectId !== mechanicCounter) return unavailable('请下车后在战车工坊柜台办理。');
    if (!town) return unavailable('本地没有可用车库。');
    if (!Object.prototype.hasOwnProperty.call(workshopServices, command.action)) return unavailable('未知工坊业务。');
    const price = workshopServices[command.action].price;
    if (bag.money < price) return unavailable('持有金钱不足。');
    if (command.action === 'purchase' || command.action === 'rent') {
        const id = command.action === 'rent' ? GARAGE_RENTAL : GARAGE_SECOND;
        const vehicle: Vehicle = { ...chapterProgress.startingLoadout.vehicle, ...garageVehicles[command.action],
            special: null, partDamage: {}, mountSlots: ['mainGun','secondaryGun'],
            ...(command.action === 'rent' ? { rental: true } : {}) };
        return prepareRegistration(ecs,state,inventory,town,id,vehicle,price);
    }
    if (command.action === 'return') {
        const loan = fleetVehicle(ecs, GARAGE_RENTAL);
        if (loan === undefined || ecs.get(loan, 'position').mapId !== town.id || vehicleControlledByMember(ecs,GARAGE_RENTAL)) return unavailable('请把备车开回本镇。');
        if (current === loan && driver.towedVehicleId) return unavailable('请先解除拖行。');
        if (bag.items.some(item=>inventoryOwner(item)===GARAGE_RENTAL)) return unavailable('请先转移备车里携带的零件和道具。');
        return { action: 'return', loan, hero, inventory, price, fallbackId: current === loan ? TANK : undefined };
    }
    const vehicle = ecs.get(current, 'vehicle');
    const currentPosition = ecs.get(current, 'position');
    if (vehicle.rental) return unavailable('出租车辆的配置固定。');
    if (currentPosition.mapId !== town.id && currentPosition.mapId !== map.id) return unavailable('请先把正在使用的战车带回本镇。');
    const result = updateWorkshopVehicle(vehicle,command.action,command.slot);
    if ('error' in result) return result;
    return { action: 'upgrade', entity: current, vehicle, inventory, price, label: result.label };
}

export function applyExpedition(ecs: World<Components>, state: GameState, plan: Plan, emit: Emit): void {
    const action = plan.action;
    if (action === 'route') {
        const { target, from, spawn } = plan;
        state.pending = { id: ++state.transitionSequence, portalId: 'expedition.route', sourceMapId: from.mapId,
            targetMapId: target.id, targetSpawnId: spawn, returnPoint: from };
        emit('TransitionRequested', { transitionId: state.pending.id, targetMapId: target.id, portalId: state.pending.portalId });
        return;
    }
    if (action === 'armTransfer') {
        state.selectedTransfer = {sourceMapId:plan.sourceMapId,targetMapId:plan.target.id};
        emit('Interaction',{id:'Expedition',text:`已选${plan.target.title}。步行踏上装置即可转送。`});
        return;
    }
    let text: string;
    if (action === 'scan') text = plan.label;
    else if (action === 'hitch') {
        ecs.set(plan.hero, 'driver', plan.driver);
        if (plan.detached) ecs.set(plan.detached.entity, 'position', plan.detached.position);
        text = plan.label;
    } else if (action === 'board') {
        const previous = ecs.get(plan.previous, 'vehicle');
        previous.storedMounts = plan.stored;
        const next = ecs.get(plan.next, 'vehicle');
        delete next.storedMounts;
        const bag = ecs.get(plan.inventory, 'inventory');
        bag.equippedIds = Object.fromEntries(Object.entries(plan.mounts).filter(([, id]) => !!id));
        ecs.set(plan.previous, 'vehicle', previous);
        ecs.set(plan.next, 'vehicle', next);
        ecs.set(plan.inventory, 'inventory', bag);
        applyTravel(ecs, state.map, plan.travel, emit);
        text = '已切换至' + vehicleName(next) + '。';
    } else if (action === 'return') {
        const bag = ecs.get(plan.inventory, 'inventory');
        bag.money -= plan.price;
        if (plan.fallbackId) {
            const driver = ecs.get(plan.hero, 'driver');
            const fallback = requireEntity(ecs, plan.fallbackId, 'vehicle');
            const vehicle = ecs.get(fallback, 'vehicle');
            bag.equippedIds = Object.fromEntries(Object.entries({
                ...personalMounts(bag.equippedIds), ...vehicle.storedMounts,
            }).filter(([, id]) => !!id));
            delete vehicle.storedMounts;
            ecs.set(fallback, 'vehicle', vehicle);
            ecs.set(plan.hero, 'driver', { ...driver, vehicleId: plan.fallbackId });
        }
        ecs.set(plan.inventory, 'inventory', bag);
        text = '已归还' + vehicleName(ecs.get(plan.loan, 'vehicle')) + (plan.price ? '，支付 ' + plan.price + 'G。' : '。');
        ecs.remove(plan.loan);
    } else {
        const bag = ecs.get(plan.inventory, 'inventory');
        bag.money -= plan.price;
        ecs.set(plan.inventory, 'inventory', bag);
        if (action === 'add') {
            ecs.create({ identity: { persistentId: plan.id, kind: 'vehicle', templateId: plan.id },
                position: plan.position, vehicle: plan.vehicle });
            const location = plan.position.mapId === state.map.mapId ? '附近' : '本镇车库';
            text = vehicleName(plan.vehicle) + '已停在' + location + (plan.price ? '，支付 ' + plan.price + 'G。' : '。');
        } else {
            ecs.set(plan.entity, 'vehicle', plan.vehicle);
            text = '已完成' + plan.label + '，支付 ' + plan.price + 'G。';
        }
    }
    ecs.flush();
    emit('Interaction', { id: 'Expedition', text, ...(action === 'add' && !plan.vehicle.rental ? {vehicleId:plan.id} : {}) });
}
