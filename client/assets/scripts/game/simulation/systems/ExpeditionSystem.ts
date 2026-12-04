import { interactionInReach, movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import type { LoadedCollision, MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { inventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY, isPersonalSlot, TANK } from '../contracts/Contracts';
import type { Components, EquipmentSlot, Position, Snapshot } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, ReadonlyData, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { applyTravel, prepareTravel } from './TravelSystem';
import { vehicleControlledByMember } from './PartySystem';
import type { TravelPlan } from './TravelSystem';
import { nearVehicle, partConditionText, tankDriveReady, vehicleLoad, vehicleName } from './VehicleSystem';

type WorkshopAction = keyof typeof chapterProgress.workshopServices;
type WorkshopCommand = { type: 'Expedition'; action: WorkshopAction; objectId: string };
export type ExpeditionCommand = WorkshopCommand
    | { type:'Expedition'; action:'purchaseStock'; objectId:string; vehicleId:string }
    | { type: 'Expedition'; action: 'board'; vehicleId: string }
    | { type: 'Expedition'; action: 'tow'; vehicleId: string }
    | { type: 'Expedition'; action: 'releaseTow' }
    | { type: 'Expedition'; action: 'scan' }
    | { type: 'Expedition'; action: 'route'; destination: string; transport: 'road' | 'radio' };
const { garageStock, garageVehicles, workshopServices } = chapterProgress;
const mechanicCounter = 'facility.r01.vehicle';
export const GARAGE_SECOND = 'vehicle.workshop.ranger';
export const GARAGE_RENTAL = 'vehicle.workshop.loaner';
const detectorItem = 'item.r01.salvage_probe';
const townIds = ['r01_town', 'r01_pine', 'r01_dune'] as const;
const vehicleKeys = ['mainGun', 'secondaryGun', 'special', 'engine', 'control'] as const;
const upgrades = { engine: '强化发动机', shellRack: '扩充特种弹仓', mount: '开设特殊武器座' } as const;
type VehicleSlot = typeof vehicleKeys[number];
type Vehicle = Components['vehicle'];
type EquipmentIds = Partial<Record<EquipmentSlot, string>>;
interface FleetOption { label: string; detail: string; command: ExpeditionCommand; enabled: boolean; }
const workActions: ReadonlyArray<[WorkshopAction, string, string]> = [
    ['purchase', '收购' + garageVehicles.purchase.name, '自有战车 · 副炮座已启用'],
    ['rent', '借用' + garageVehicles.rent.name, '借车期间战斗收入减少'],
    ['return', '归还' + garageVehicles.rent.name, '归还附近工坊或停入城镇的备车'],
    ['engine', upgrades.engine, '本车承载上限 +1000kg'],
    ['shellRack', upgrades.shellRack, '本车特种弹仓 +2'],
    ['mount', upgrades.mount, '增加 S-E 安装位'],
];

function workshopTown(map: MapDefinition, maps: MapRegistry): MapDefinition | undefined {
    return maps[map.parentTownId || map.id]?.spawns.garage ? maps[map.parentTownId || map.id] : undefined;
}
function vehicleEntries(snapshot: ReadonlyData<Snapshot>) {
    return snapshot.ecs.entities.filter(entry => entry.components.vehicle && entry.components.identity?.kind === 'vehicle');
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
function canRoute(snapshot: Pick<ReadonlyData<Snapshot>, 'flags' | 'returnPoints' | 'map'>, map: MapDefinition,
    target: MapDefinition | undefined, mode: 'walk' | 'drive', transport: 'road' | 'radio'): boolean {
    if (!snapshot.flags.R01_HOME || !target || !allowedTown(target.id) || !snapshot.returnPoints[target.id]) return false;
    if (target.id === map.id || target.id === map.parentTownId) return false;
    if (transport === 'radio') return mode === 'drive' && !map.parentTownId && !map.evacuation && map.id !== 'r01_factory';
    return transport === 'road' && mode === 'walk' && !map.parentTownId && allowedTown(map.id);
}

export function fleetOptions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, maps: MapRegistry, object?: Pick<MapObject, 'id'>): FleetOption[] {
    if (!snapshot.flags.R01_HOME) return [];
    const hero = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components;
    const current = vehicleEntries(snapshot).find(entry => entry.components.identity?.persistentId === hero.driver!.vehicleId);
    const membership = vehicleEntries(snapshot).map(entry => entry.components.identity!.persistentId);
    const bag = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const cash = bag.money;
    if (object?.id === mechanicCounter) {
        const town = workshopTown(map, maps);
        const workshop: FleetOption[] = workActions.flatMap(([action, label, detail]) => {
            if (action === 'purchase' && membership.includes(GARAGE_SECOND) || action === 'rent' && membership.includes(GARAGE_RENTAL)
                || action === 'return' && !membership.includes(GARAGE_RENTAL) || action === 'mount' && !current?.components.vehicle?.mountSlots) return [];
            const vehicle = current?.components.vehicle;
            const ready = current?.components.position?.mapId === town?.id || current?.components.position?.mapId === map.id;
            const available = action === 'engine' ? (vehicle?.engineUpgrade || 0) < 2 : action === 'shellRack'
                ? (vehicle?.shellCapacityUpgrade || 0) < 2 : action === 'mount' ? !vehicle?.mountSlots?.includes('special') : true;
            const upgrade = action in upgrades;
            const price = workshopServices[action].price;
            return [{ label, detail: detail + (price ? ' · ' + price + 'G' : ' · 免费'),
                command: { type: 'Expedition', action, objectId: object.id },
                enabled: cash >= price && available && (!upgrade || ready && !vehicle?.rental) }];
        });
        workshop.push(...garageStock.filter(row=>snapshot.flags[row.unlockFlag] && !membership.includes(row.id)).map((row):FleetOption=>({
            label:'收购'+row.name,detail:row.detail+' · '+row.price+'G',enabled:cash>=row.price,
            command:{type:'Expedition',action:'purchaseStock',objectId:object.id,vehicleId:row.id},
        })));
        return workshop;
    }
    if (object) return [];
    const options: FleetOption[] = [];
    if ((map.id === 'r01_world' || map.evacuation) && bag.items.some(item => item.templateId === detectorItem))
        options.push({ label:'探测附近物资', detail:'扫描未调查的物资点', enabled:true, command:{type:'Expedition',action:'scan'} });
    const evacuation = hero.driver!.mode === 'drive' ? evacuationRoute(map, snapshot.flags, maps) : undefined;
    if (evacuation) options.push({ label:'车载领航 · 撤回荒原', detail:'撤回' + evacuation.target.title + '的入口安全点',
        enabled: !!current?.components.vehicle && tankDriveReady(current.components.vehicle),
        command:{type:'Expedition',action:'route',destination:evacuation.target.id,transport:'radio'} });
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
    for (const target of townIds.map(id => maps[id])) {
        const mode = hero.driver!.mode;
        const transport = mode === 'drive' ? 'radio' : 'road';
        if (canRoute(snapshot, map, target, mode, transport)) {
            const label = transport === 'radio' ? '车载领航' : '搭乘中转车';
            options.push({ label: label + ' · ' + target.title, detail: transport === 'radio' ? '驾驶当前战车前往到过的城镇' : '步行中转 · 停车位置保留',
                enabled: transport === 'road' || !!current?.components.vehicle && tankDriveReady(current.components.vehicle),
                command: { type: 'Expedition', action: 'route', transport, destination: target.id } });
        }
    }
    return options;
}

type Plan =
    | { action: 'board'; travel: TravelPlan; next: Entity; previous: Entity; inventory: Entity; mounts: EquipmentIds; stored: Vehicle['storedMounts'] }
    | { action: 'route'; target: MapDefinition; spawn: string; from: Position }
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
export function prepareExpedition(ecs: World<Components>, state: GameState, map: MapDefinition, maps: MapRegistry,
    command: ExpeditionCommand, counter?: MapObject, collision?: LoadedCollision, field?: readonly ReadonlyData<MapObject>[]): Plan | { error: string } {
    if (!state.flags.R01_HOME) return unavailable('先去锈河镇向父亲报平安。');
    const hero = requireEntity(ecs, HERO, 'driver', 'position');
    const driver = ecs.get(hero, 'driver'), from = ecs.get(hero, 'position');
    const current = requireEntity(ecs, driver.vehicleId, 'vehicle', 'position');
    const inventory = requireEntity(ecs, INVENTORY, 'inventory');
    const bag = ecs.get(inventory, 'inventory');
    if (command.action === 'scan') {
        if ((map.id !== 'r01_world' && !map.evacuation) || !bag.items.some(item => item.templateId === detectorItem)) return unavailable('需要在野外使用物资探针。');
        const target = (field ?? map.objects).filter(object => (object.fieldAction === 'foot-cache' || object.fieldAction === 'salvage')
            && !state.flags[object.id] && (!object.unlockFlag || state.flags[object.unlockFlag]))
            .map(object => ({dx:object.x-from.x,dy:object.y-from.y}))
            .map(offset => ({...offset,range:Math.abs(offset.dx)+Math.abs(offset.dy)}))
            .filter(offset=>offset.range<=18).sort((a,b)=>a.range-b.range)[0];
        const direction = target && ((target.dy<0?'北':target.dy>0?'南':'') + (target.dx<0?'西':target.dx>0?'东':''));
        return { action:'scan', label: target ? target.range ? '探针在' + direction + '侧约 ' + target.range + ' 格处发现信号。' : '探针在脚下发现信号。'
            : '附近未发现未调查的物资。' };
    }
    if (command.action === 'route') {
        const target = maps[command.destination];
        const evacuation = driver.mode === 'drive' && command.transport === 'radio' ? evacuationRoute(map, state.flags, maps) : undefined;
        const retreat = evacuation?.target.id === command.destination ? evacuation : undefined;
        if (!retreat && !canRoute(state, map, target, driver.mode, command.transport)) return unavailable('仅可前往已到访且可中转的其他城镇，或撤回当前地区的入口。');
        if (driver.mode === 'drive' && !tankDriveReady(ecs.get(current, 'vehicle'))) return unavailable('战车无法自走。');
        const spawn = retreat?.spawn ?? (driver.mode === 'drive' ? 'garage' : 'gate_safe');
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
    if (command.objectId !== mechanicCounter || counter?.id !== command.objectId || driver.mode !== 'walk'
        || !interactionInReach(counter, from)) return unavailable('请下车后在战车工坊柜台办理。');
    const town = workshopTown(map, maps);
    if (!town) return unavailable('本地没有可用车库。');
    if (command.action==='purchaseStock') {
        const stock = garageStock.find(row=>row.id===command.vehicleId && state.flags[row.unlockFlag]);
        if (!stock || fleetVehicle(ecs,command.vehicleId)!==undefined) return unavailable('这一车型还未到货，或已登记在车队。');
        if (bag.money<stock.price) return unavailable('持有金钱不足。');
        const position=berth(ecs,town,state.flags);
        if (!position) return unavailable('停车区已满。');
        return {action:'add',id:stock.id,position,vehicle:stock.vehicle,inventory,price:stock.price};
    }
    if (!Object.prototype.hasOwnProperty.call(workshopServices, command.action)) return unavailable('未知工坊业务。');
    const price = workshopServices[command.action].price;
    if (bag.money < price) return unavailable('持有金钱不足。');
    if (command.action === 'purchase' || command.action === 'rent') {
        const id = command.action === 'rent' ? GARAGE_RENTAL : GARAGE_SECOND;
        if (fleetVehicle(ecs, id) !== undefined) return unavailable('车队已登记过这辆车。');
        const position = berth(ecs, town, state.flags);
        if (!position) return unavailable('停车区已满。');
        const vehicle: Vehicle = { ...chapterProgress.startingLoadout.vehicle, ...garageVehicles[command.action],
            special: null, partDamage: {}, mountSlots: ['secondaryGun'],
            ...(command.action === 'rent' ? { rental: true } : {}) };
        vehicle.maxSp = vehicleLoad(vehicle).armorLimit;
        return { action: 'add', id, position, vehicle, inventory, price };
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
    if (command.action === 'engine') {
        if ((vehicle.engineUpgrade || 0) >= 2) return unavailable('发动机改造已达上限。');
        vehicle.engineUpgrade = (vehicle.engineUpgrade || 0) + 1;
    } else if (command.action === 'shellRack') {
        if ((vehicle.shellCapacityUpgrade || 0) >= 2) return unavailable('特种弹仓改造已达上限。');
        vehicle.shellCapacityUpgrade = (vehicle.shellCapacityUpgrade || 0) + 1;
    } else {
        if (!vehicle.mountSlots || vehicle.mountSlots.includes('special')) return unavailable('该车已有特殊武器座。');
        vehicle.mountSlots = [...vehicle.mountSlots, 'special'];
    }
    const load = vehicleLoad(vehicle);
    if (load.armorLimit < vehicle.sp) return unavailable('车辆已超载。');
    vehicle.maxSp = load.armorLimit;
    return { action: 'upgrade', entity: current, vehicle, inventory, price, label: upgrades[command.action] };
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
            text = vehicleName(plan.vehicle) + '已停在本镇车库' + (plan.price ? '，支付 ' + plan.price + 'G。' : '。');
        } else {
            ecs.set(plan.entity, 'vehicle', plan.vehicle);
            text = '已完成' + plan.label + '，支付 ' + plan.price + 'G。';
        }
    }
    ecs.flush();
    emit('Interaction', { id: 'Expedition', text });
}
