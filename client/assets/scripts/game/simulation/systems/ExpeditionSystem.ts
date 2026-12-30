import { contains, interactionInReach, movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import type { Facing, LoadedCollision, MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { chapterItems, rescueLine, specialShellCapacity } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { goldAfter } from '../ChapterServices';
import { inventoryOwner } from '../InventoryOwnership';
import { DIRECTIONS, HERO, INVENTORY, TANK } from '../contracts/Contracts';
import type { Components, Position, Snapshot, VehicleWeaponSlot } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, ReadonlyData, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { activateVehicleEquipment, applyTravel, prepareTravel } from './TravelSystem';
import { vehicleControlledByMember } from './PartySystem';
import type { TravelPlan } from './TravelSystem';
import { availableBerth, brokenDrivingPart, chassisEquipment, nearVehicle, tankDriveReady, vehicleLoad, vehicleName, vehiclePartLabels } from './VehicleSystem';
import { firstVehicleAvailable, hunterVehiclePending } from '../HunterStart';

type WorkshopAction = keyof typeof chapterProgress.workshopServices;
type WorkshopCommand = { type: 'Expedition'; action: WorkshopAction; objectId: string; slot?: VehicleWeaponSlot; vehicleId?: string };
export type ExpeditionCommand = WorkshopCommand
    | { type:'Expedition'; action:'purchaseStock'; objectId:string; vehicleId:string }
    | { type:'Expedition'; action:'acquire'; objectId:string; vehicleId:string }
    | { type: 'Expedition'; action: 'board'; vehicleId: string }
    | { type: 'Expedition'; action: 'tow'; vehicleId: string }
    | { type: 'Expedition'; action: 'winch'; vehicleId: string; sourceId: string }
    | { type: 'Expedition'; action: 'releaseTow' }
    | { type: 'Expedition'; action: 'scan'; toolId?: string }
    | { type: 'Expedition'; action: 'route'; destination: string; transport: 'radio' }
    | { type: 'Expedition'; action: 'armTransfer'; objectId: string; destination: string };
const { garageStock, garageVehicles, workshopServices } = chapterProgress;
const mechanicCounter = 'facility.r01.vehicle';
export const GARAGE_SECOND = 'vehicle.workshop.ranger';
export const GARAGE_RENTAL = 'vehicle.workshop.loaner';
export const detectorItem = 'item.r01.salvage_probe';
export const groundScanners = [detectorItem,'item.fc.b3'];
// Discovery survives a full backpack. The site's own flag still means its contents were taken.
export const probeSignalFlag = (objectId: string): string => 'probe.' + objectId;
/** A scanner measures a square, so a diagonal needs both offsets, not their sum. */
export function probeBearing(dx: number, dy: number): string {
    const east = dx < 0 ? '西' : '东', south = dy < 0 ? '北' : '南';
    if (dx && dy) return east+' '+Math.abs(dx)+' 格，'+south+' '+Math.abs(dy)+' 格';
    if (dx || dy) return (dx ? east : south)+'侧约 '+Math.abs(dx || dy)+' 格';
    return '脚下';
}
export const routeBeacon = 'item.r01.route_beacon';
const townIds = ['r01_town', 'r01_pine', 'r01_dune'] as const;
const upgrades = { engine: '强化发动机', shellRack: '扩充特种弹仓' } as const;
type Vehicle = Components['vehicle'];
interface FleetOption {
    label: string; detail: string; command: ExpeditionCommand; enabled: boolean; price?: number;
    workshopCar?: { id: string; name: string; detail: string };
}
const workActions: ReadonlyArray<[WorkshopAction, string, string]> = [
    ['purchase', '收购' + garageVehicles.purchase.name, '自有战车 · 副炮座已启用'],
    ['rent', '借用' + garageVehicles.rent.name, '借车期间战斗收入减少'],
    ['return', '归还' + garageVehicles.rent.name, '归还附近工坊或停入城镇的备车'],
];

function workshopTown(map: MapDefinition, maps: MapRegistry): MapDefinition | undefined {
    return maps[map.parentTownId || map.id]?.spawns.garage ? maps[map.parentTownId || map.id] : undefined;
}
function vehicleEntries(snapshot: ReadonlyData<Snapshot>) {
    return snapshot.ecs.entities.filter(({components}) => components.vehicle && components.identity?.kind === 'vehicle'
        && (components.identity.persistentId !== TANK || !hunterVehiclePending(snapshot.flags)));
}
/** A vehicle in reach may still belong to a crew member or be attached to the tow line. */
function nearbyFleet(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, boarding = false) {
    const hero = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components;
    const {vehicleId, towedVehicleId, mode} = hero.driver!;
    if (boarding && mode !== 'walk') return [];
    const occupied = new Set(snapshot.ecs.entities.flatMap(({components:entry}) =>
        entry.partyMember && entry.driver?.mode === 'drive' ? [entry.driver.vehicleId] : []));
    const here = hero.position!;
    const size = map.vehicleFootprint ?? 1;
    return vehicleEntries(snapshot).flatMap(({components:{identity,vehicle,position}}) => {
        const id = identity!.persistentId, linked = id === vehicleId;
        if (boarding && id === TANK && !firstVehicleAvailable(snapshot.flags)) return [];
        if (!position || occupied.has(id) || (!linked && (towedVehicleId || !snapshot.flags.R01_HOME))
            || !nearVehicle(here, position, mode === 'walk' ? map.vehicleFootprint : size)) return [];
        const side: Facing | 'here' = here.x < position.x ? 'east' : here.x >= position.x + size ? 'west'
            : here.y < position.y ? 'south' : here.y >= position.y + size ? 'north' : 'here';
        const priority = side === here.facing ? 0 : side === 'here' ? 1 : linked ? 2 : 3;
        return [{id, linked, vehicle:vehicle!, side, priority}];
    });
}

export function boardingVehicles(snapshot: ReadonlyData<Snapshot>, map: MapDefinition) {
    return nearbyFleet(snapshot,map,true).sort((a,b) => a.priority-b.priority);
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

function workshopProjects(id: string, vehicle: Vehicle, cash: number, linked: boolean): FleetOption[] {
    const before = vehicleLoad(vehicle);
    const workshopCar = { id, name:vehicleName(vehicle), detail:(linked ? '当前战车　' : '') + 'SP ' + vehicle.sp + '/' + before.armorLimit
        + '\n承载 ' + before.capacity + ' kg　余重 ' + before.remainingKg + ' kg' };
    const quote = (action: 'engine' | 'shellRack' | 'mount', label: string, slot?: VehicleWeaponSlot): FleetOption => {
        const next = {...vehicle};
        const result = updateWorkshopVehicle(next,action,slot);
        const price = workshopServices[action].price;
        const after = vehicleLoad(next);
        const delta = action === 'engine' ? '承载 ' + before.capacity + ' → ' + after.capacity + ' kg'
            : action === 'shellRack' ? '特种弹仓 ' + specialShellCapacity(vehicle) + ' → ' + specialShellCapacity(next) + ' 发'
            : '余重 ' + before.remainingKg + ' → ' + after.remainingKg + ' kg';
        const detail = 'error' in result ? result.error : delta + '\n装甲上限 ' + before.armorLimit + ' → ' + after.armorLimit + ' SP';
        return {label, detail:detail + (cash < price ? '\n金钱不足　' : '　') + price + 'G', workshopCar, price,
            command:{type:'Expedition',action,objectId:mechanicCounter,vehicleId:id,...slot && {slot}},
            enabled:cash >= price && 'label' in result};
    };
    return [quote('engine',upgrades.engine),quote('shellRack',upgrades.shellRack),
        ...openableMounts(vehicle).map(slot=>quote('mount','开设' + vehiclePartLabels[slot] + '座',slot))];
}

function stockAt(row: typeof garageStock[number], map: MapDefinition, objectId: string): boolean {
    return row.mapId === map.id && row.objectId === objectId;
}
export function resolveVehicleSite(state: Pick<GameState,'mapChanges'>, vehicleId:string): void {
    const site=garageStock.find(row=>row.id===vehicleId && row.source==='discover');
    if (!site) return;
    const progress=state.mapChanges[site.mapId] ??= {resolvedIds:[]};
    if (!progress.resolvedIds.includes(site.objectId)) progress.resolvedIds.push(site.objectId);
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

export function fleetOptions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, maps: MapRegistry,
    object?: Pick<MapObject, 'id' | 'transferPad'> & Partial<Pick<MapObject,'buried'|'x'|'y'|'width'|'height'>>): FleetOption[] {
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
        if (object.buried && (snapshot.flags[object.id] || object.x === undefined || object.y === undefined
            || !contains({x:object.x,y:object.y,width:object.width ?? 1,height:object.height ?? 1},hero.position!))) return [];
        const label = object.buried ? '挖出并登记' : row.source === 'discover' ? '调查并登记' : row.source === 'handover' ? '接收' : '收购';
        return [{ label:label+row.name, detail:row.detail+(row.price ? ' · '+row.price+'G' : ''), enabled:cash>=row.price, price:row.price,
            command:{type:'Expedition',action:row.source === 'purchase' ? 'purchaseStock' : 'acquire',objectId:object.id,vehicleId:row.id} }];
    });
    if (object?.id === mechanicCounter) {
        const town = workshopTown(map, maps);
        const workshop: FleetOption[] = workActions.flatMap(([action, label, detail]) => {
            if (action === 'purchase' && membership.includes(GARAGE_SECOND) || action === 'rent' && membership.includes(GARAGE_RENTAL)
                || action === 'return' && !membership.includes(GARAGE_RENTAL)) return [];
            const price = workshopServices[action].price;
            return [{ label, price, detail: detail + (price ? ' · ' + price + 'G' : ' · 免费'),
                command: { type: 'Expedition', action, objectId: object.id },
                enabled: cash >= price }];
        });
        for (const entry of vehicleEntries(snapshot)) {
            const {vehicle,position,identity} = entry.components;
            if (!town || !vehicle || vehicle.rental || !position || (position.mapId !== town.id && position.mapId !== map.id)) continue;
            workshop.push(...workshopProjects(identity!.persistentId,vehicle,cash,entry === current));
        }
        return [...workshop, ...acquisitions];
    }
    if (object) return acquisitions;
    const options: FleetOption[] = [];
    const towing = hero.driver!.towedVehicleId;
    const activeNearby = !!current?.components.position && nearVehicle(hero.position!, current.components.position, map.vehicleFootprint || 1);
    if (towing && activeNearby) options.push({label:'解除拖行',detail:'把拖行车辆停放在当前位置附近',enabled:true,
        command:{type:'Expedition',action:'releaseTow'}});
    for (const {id,linked,vehicle} of nearbyFleet(snapshot,map)) {
        if (linked) continue;
        if (hero.driver!.mode === 'walk') {
            options.push({ label: '驾驶' + vehicleName(vehicle), detail: tankDriveReady(vehicle) ? '上车并切换当前战车' : '行驶部件需修复',
                enabled: true, command: { type: 'Expedition', action: 'board', vehicleId: id } });
        } else if (!vehicle.rental) {
            options.push({ label: '拖行' + vehicleName(vehicle), detail: '挂接到当前战车', enabled: !!current?.components.vehicle && tankDriveReady(current.components.vehicle),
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
    for (const toolId of groundScanners) if (hasTool(toolId,HERO)) options.push({
        label:chapterItems[toolId].name,detail:chapterItems[toolId].hint!,enabled:true,
        command:{type:'Expedition',action:'scan',toolId}});
    if (driver?.mode !== 'drive' || !hasTool(routeBeacon,driver.vehicleId)) return options;
    const current = vehicleEntries(snapshot).find(entry => entry.components.identity?.persistentId === driver.vehicleId)?.components.vehicle;
    const enabled = !!current && tankDriveReady(current);
    const retreat = evacuationRoute(map,snapshot.flags,maps);
    const travel = (destination: string, label: string, detail: string): FleetOption => ({label,detail,enabled,
        command:{type:'Expedition',action:'route',destination,transport:'radio'}});
    if (retreat) options.push(travel(retreat.target.id,'传真 · 撤回荒原',retreat.target.title));
    else if (map.id === 'r01_world' || allowedTown(map.id)) for (const id of townIds) {
        const target = maps[id];
        if (visitedTown(snapshot,map,target)) options.push(travel(id,'传真 · '+target.title,'当前战车随行'));
    }
    return options;
}

type RescueSnapshot = ReadonlyData<Pick<Snapshot,'ecs'|'flags'>>;
interface LineTarget {
    id: string; name: string; detail: string;
    pull?: { distance: number; position: Position };
}

/** Trace only vehicle-sized steps. A route stops at a parked car and never crosses a portal. */
export function rescueLineTargets(s: RescueSnapshot, map: MapDefinition, collision?: LoadedCollision):
    { reason?: string; targets: LineTarget[] } {
    const units=s.ecs.entities.map(e=>e.components);
    const hero=units.find(u=>u.identity?.persistentId===HERO)!;
    const driver=hero.driver!, start=hero.position!;
    const unavailable=(reason:string)=>({reason,targets:[]});
    const source=units.find(u=>u.identity?.persistentId===driver.vehicleId);
    const bag=units.find(u=>u.identity?.persistentId===INVENTORY)!.inventory!;
    if (driver.mode!=='drive' || !bag.items.some(i=>i.templateId===rescueLine.id && inventoryOwner(i)===driver.vehicleId))
        return unavailable('请驾驶装有双程救援索的战车。');
    if (!s.flags.R01_HOME || start.mapId!==map.id || !map.encounterZones.some(zone=>zone.enabled))
        return unavailable('开到野外，在同一张地图上使用。');
    if (driver.towedVehicleId) return unavailable('请在「整备」的车队菜单解除拖行。');
    if (!source?.vehicle || !source.position || !nearVehicle(start,source.position) || !tankDriveReady(source.vehicle))
        return unavailable('当前战车无法行驶，请先维修或减载。');
    const cars=units.filter(u=>u.vehicle && u.position?.mapId===map.id && u.identity?.persistentId!==driver.vehicleId &&
        (u.identity?.persistentId!==TANK || !hunterVehiclePending(s.flags)));
    const targets:LineTarget[]=[];
    const size=map.vehicleFootprint || 1;
    const overlaps=(a:{x:number;y:number},b:{x:number;y:number})=>Math.abs(a.x-b.x)<size && Math.abs(a.y-b.y)<size;
    const reachable=new Map<string,{distance:number;position:Position}>();
    const key=(p:{x:number;y:number})=>p.x+','+p.y;
    const seen=new Set([key(start)]);
    const queue=[{x:start.x,y:start.y,distance:0,first:start}];
    for (let i=0;i<queue.length;i++) {
        const cell=queue[i];
        if (cell.distance>=rescueLine.range) continue;
        for (const d of Object.values(DIRECTIONS)) {
            const point={x:cell.x+d.x,y:cell.y+d.y}, index=key(point);
            if (seen.has(index)) continue;
            seen.add(index);
            if (portalAt(map,point) || movementBarrier(map,point,'drive',s.flags,null,collision)) continue;
            const first=cell.distance===0 ? {...point,mapId:map.id,facing:start.facing} : cell.first;
            const distance=cell.distance+1;
            reachable.set(index,{distance,position:first});
            if (!cars.some(car=>overlaps(point,car.position!))) queue.push({...point,distance,first});
        }
    }
    for (const car of cars) {
        const id=car.identity!.persistentId, vehicle=car.vehicle!, p=car.position!;
        const broken=brokenDrivingPart(vehicle);
        if (!broken || vehicle.rental) continue;
        const occupied=units.some(u=>u.driver?.mode==='drive' && u.driver.vehicleId===id);
        const path=reachable.get(key(p));
        const error=occupied?'请先让驾驶员下车。'
            : Math.abs(p.x-start.x)+Math.abs(p.y-start.y)>rescueLine.range?'超出救援索长度。'
            : !path?'车道不通或绕行超过 '+rescueLine.range+' 格。':'';
        const detail=vehiclePartLabels[broken]+'停用　'+probeBearing(p.x-start.x,p.y-start.y)+'\n'+
            (error || '沿车道 '+path!.distance+' 格拉回并挂接');
        targets.push({id,name:vehicleName(vehicle),detail,pull:error?undefined:path});
    }
    if (!targets.length) return unavailable('本图没有失去动力的自有车。');
    return {targets:targets.sort((a,b)=>(a.pull?.distance??Infinity)-(b.pull?.distance??Infinity))};
}

type Plan =
    | { action: 'board'; travel: TravelPlan; next: Entity; previous: Entity; inventory: Entity }
    | { action: 'route'; target: MapDefinition; spawn: string; from: Position }
    | { action: 'armTransfer'; sourceMapId: string; target: MapDefinition }
    | { action: 'scan'; label: string; signalId?: string }
    | { action: 'hitch'; hero: Entity; driver: Components['driver']; placement?: { entity: Entity; position: Position }; label: string }
    | { action: 'add'; id: string; position: Position; vehicle: Vehicle; inventory: Entity; price: number; buriedSiteId?: string }
    | { action: 'return'; loan: Entity; hero: Entity; inventory: Entity; price: number; fallbackId?: string }
    | { action: 'upgrade'; entity: Entity; vehicle: Vehicle; inventory: Entity; price: number; label: string };
function fleetVehicle(ecs: World<Components>, id: string): Entity | undefined {
    return ecs.query('identity', 'vehicle', 'position').find(e => ecs.get(e, 'identity').persistentId === id);
}
const unavailable = (error: string) => ({ error });
function berth(ecs: World<Components>, town: MapDefinition, flags: Record<string, boolean>,
    garage = town.spawns.garage, exclude?: Entity, collision?: LoadedCollision, keepCenterFree = false): Position | undefined {
    const parked = ecs.query('vehicle', 'position').filter(e => e !== exclude).map(e => ecs.get(e, 'position')).filter(p => p.mapId === town.id);
    return availableBerth(town,garage,flags,parked,collision,keepCenterFree);
}
function prepareRegistration(ecs: World<Components>, state: GameState, inventory: Entity, map: MapDefinition,
    id: string, vehicle: Vehicle, price: number, point = map.spawns.garage, collision?: LoadedCollision, buriedSiteId?: string): Plan | { error: string } {
    if (fleetVehicle(ecs,id) !== undefined) return unavailable('车队已登记过这辆车。');
    if (ecs.get(inventory,'inventory').money < price) return unavailable('持有金钱不足。');
    // A buried vehicle is lifted next to the hunter standing on the dig site.
    const position = berth(ecs,map,state.flags,point,undefined,collision,!!buriedSiteId);
    if (!position) return unavailable('附近没有空余车位。');
    return {action:'add',id,position,vehicle:{...vehicle,maxSp:vehicleLoad(vehicle).armorLimit},inventory,price,buriedSiteId};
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
        const scanner = command.toolId ?? detectorItem;
        if (!groundScanners.includes(scanner) || !bag.items.some(item => item.templateId === scanner && inventoryOwner(item) === HERO))
            return unavailable('主角没有携带对应的探测工具。');
        const radius = scanner === detectorItem ? 3 : 1;
        const target = (field ?? map.objects).filter(object => object.buried
            && !state.flags[object.id] && (!object.unlockFlag || state.flags[object.unlockFlag]))
            .map(object => ({id:object.id,dx:object.x-from.x,dy:object.y-from.y}))
            .map(offset => ({...offset,range:Math.abs(offset.dx)+Math.abs(offset.dy)}))
            .filter(({dx,dy})=>Math.max(Math.abs(dx),Math.abs(dy))<=radius).sort((a,b)=>a.range-b.range)[0];
        if (!target) return {action:'scan',label:'附近没有埋藏物的信号。'};
        const label = target.range ? '发现信号　'+probeBearing(target.dx,target.dy)+'。' : '脚下发现信号。';
        return {action:'scan',signalId:target.id,label};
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
    if (command.action === 'winch') {
        if (command.sourceId!==driver.vehicleId) return unavailable('已换车，请重新选择救援索。');
        const choices=rescueLineTargets({ecs:ecs.snapshot(),flags:state.flags},map,collision);
        const line=choices.targets.find(c=>c.id===command.vehicleId);
        if (!line?.pull) return unavailable(choices.reason || line?.detail || '请重新选择待救援的战车。');
        const target=requireEntity(ecs,line.id,'vehicle','position');
        return {action:'hitch',hero,driver:{...driver,towedVehicleId:line.id},
            placement:{entity:target,position:line.pull.position},
            label:'已拉回并挂接'+line.name+'。在「整备 → 车队与旅途」解除拖行。'};
    }
    if (command.action === 'tow') {
        if (command.vehicleId === TANK && hunterVehiclePending(state.flags)) return unavailable('归途尚未验收。');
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
        return { action: 'hitch', hero, driver: nextDriver, placement: { entity: target, position }, label: '已解除拖行，车辆停在附近。' };
    }
    if (command.action === 'board') {
        if (driver.towedVehicleId) return unavailable('请先解除拖行，再换车。');
        const next = fleetVehicle(ecs, command.vehicleId);
        if (next === undefined || next === current || driver.mode !== 'walk' || vehicleControlledByMember(ecs,command.vehicleId)) return unavailable('先下车，再到要驾驶的战车旁。');
        if (!nearVehicle(from, ecs.get(next, 'position'), map.vehicleFootprint || 1)) return unavailable('请走到这辆战车旁再登车。');
        const travel = prepareTravel(ecs, HERO, map, state.flags, { type: 'ChangeTravelMode', mode: 'drive' }, collision, command.vehicleId);
        if ('error' in travel) return travel;
        return { action: 'board', travel, next, previous: current, inventory };
    }
    const reachable = counter?.id === command.objectId && driver.mode === 'walk' && interactionInReach(counter, from);
    const town = workshopTown(map,maps);
    if (command.action === 'purchaseStock' || command.action === 'acquire') {
        const stock = garageStock.find(row=>row.id===command.vehicleId && stockAt(row,map,command.objectId)
            && (command.action==='purchaseStock') === (row.source==='purchase') && state.flags[row.unlockFlag]);
        if (!reachable || !stock) return unavailable('请下车靠近交车地点，并确认已满足登记条件。');
        if (counter && (stock.source === 'discover' || (stock.source==='handover' && !town))) {
            if (counter.buried && !contains(counter,from)) return unavailable('请步行到埋藏格上调查。');
            if (counter.buried && state.flags[counter.id]) return unavailable('已经挖出这里的战车。');
            // The clinic hands over the ambulance on the road beside the nurse.
            const point: Position = { x:counter.x, y:counter.y+(stock.source==='handover' ? 2 : 0), facing:from.facing, mapId:map.id };
            return prepareRegistration(ecs,state,inventory,map,stock.id,stock.vehicle,stock.price,point,collision,
                counter.buried ? counter.id : undefined);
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
    const id = command.vehicleId ?? driver.vehicleId;
    const target = fleetVehicle(ecs,id);
    if (target === undefined || (id === TANK && hunterVehiclePending(state.flags))) return unavailable('没有可改造的战车。');
    const vehicle = ecs.get(target, 'vehicle');
    const parked = ecs.get(target, 'position').mapId;
    if (vehicle.rental) return unavailable('出租车辆的配置固定。');
    if (parked !== town.id && parked !== map.id) return unavailable('请先把这辆战车带回本镇。');
    const result = updateWorkshopVehicle(vehicle,command.action,command.slot);
    if ('error' in result) return result;
    return { action: 'upgrade', entity: target, vehicle, inventory, price, label: result.label };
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
    if (action === 'scan') {
        if (plan.signalId) state.flags[probeSignalFlag(plan.signalId)] = true;
        emit('Interaction',{id:'Expedition',text:plan.label,...(plan.signalId ? {signalId:plan.signalId} : {})});
        return;
    }
    let text: string;
    if (action === 'hitch') {
        ecs.set(plan.hero, 'driver', plan.driver);
        if (plan.placement) ecs.set(plan.placement.entity, 'position', plan.placement.position);
        text = plan.label;
    } else if (action === 'board') {
        activateVehicleEquipment(ecs,plan.inventory,plan.next,plan.previous);
        applyTravel(ecs, state.map, plan.travel, emit);
        text = '已切换至' + vehicleName(ecs.get(plan.next,'vehicle')) + '。';
    } else if (action === 'return') {
        if (plan.fallbackId) {
            const driver = ecs.get(plan.hero, 'driver');
            const fallback = requireEntity(ecs, plan.fallbackId, 'vehicle');
            activateVehicleEquipment(ecs,plan.inventory,fallback);
            ecs.flush();
            ecs.set(plan.hero, 'driver', { ...driver, vehicleId: plan.fallbackId });
        }
        const bag = ecs.get(plan.inventory, 'inventory');
        bag.money = goldAfter(bag.money,-plan.price);
        ecs.set(plan.inventory, 'inventory', bag);
        text = '已归还' + vehicleName(ecs.get(plan.loan, 'vehicle')) + (plan.price ? '，支付 ' + plan.price + 'G。' : '。');
        ecs.remove(plan.loan);
    } else {
        const bag = ecs.get(plan.inventory, 'inventory');
        bag.money = goldAfter(bag.money,-plan.price);
        ecs.set(plan.inventory, 'inventory', bag);
        if (action === 'add') {
            ecs.create({ identity: { persistentId: plan.id, kind: 'vehicle', templateId: plan.id },
                position: plan.position, vehicle: plan.vehicle });
            const location = plan.position.mapId === state.map.mapId ? '附近' : '本镇车库';
            const name = vehicleName(plan.vehicle);
            resolveVehicleSite(state,plan.id);
            if (plan.buriedSiteId) state.flags[plan.buriedSiteId] = true;
            text = (plan.buriedSiteId ? '挖出并登记了' + name + '，战车已停在' : name + '已停在')
                + location + (plan.price ? '，支付 ' + plan.price + 'G。' : '。');
        } else {
            ecs.set(plan.entity, 'vehicle', plan.vehicle);
            text = vehicleName(plan.vehicle) + '已完成' + plan.label + '，支付 ' + plan.price + 'G。';
        }
    }
    ecs.flush();
    emit('Interaction', { id: 'Expedition', text, ...(action === 'add' && !plan.vehicle.rental ? {vehicleId:plan.id} : {}) });
}
