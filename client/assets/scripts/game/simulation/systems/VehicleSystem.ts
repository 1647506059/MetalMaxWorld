import type { LoadedCollision, MapDefinition, TravelMode } from '../../content/definitions/MapDefinition';
import { movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import { aidHarness, chapterItems, defaultPersonalEquipment, specialShell, specialShellCapacity, specialShellCount } from '../../content/definitions/ChapterItems';
import type { ChapterSupply, SpecialShellRow, SupplyContext, VehicleAmmo } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { actorAttributes, actorInitiative } from '../ActorProgression';
import type { Components, PartyRole, Position, VehicleDeposit, VehiclePartCondition, VehiclePartSlot, VehicleWeaponSlot } from '../contracts/Contracts';
import type { BattleWeapon } from '../contracts/BattleContracts';

export { chapterItems } from '../../content/definitions/ChapterItems';
export const recovered20mm = chapterProgress.h07Reward.templateId;
export const recovered20mmInstance = chapterProgress.h07Reward.instanceId;
export type Vehicle = Components['vehicle'];
export type Actor = Components['actor'];
type VehicleWeapon = Exclude<BattleWeapon, 'personal'>;
const weaponSlots = { main: 'mainGun', secondary: 'secondaryGun', special: 'special' } as const;
// Legacy snapshots may contain an ID without a current fixture, while keeping the same slot behavior.
const fallbackWeapons = { main: 'item.first_main_gun', secondary: 'item.machine_gun', special: 'item.missile' } as const;

export const vehicleName = (vehicle: Vehicle): string => vehicle.name || chapterProgress.startingLoadout.vehicleName;
export const vehiclePartSlots = ['chassis', 'engine', 'control', 'mainGun', 'secondaryGun', 'special'] as const;
export const vehicleWeaponSlots = ['mainGun', 'secondaryGun', 'special'] as const satisfies readonly VehicleWeaponSlot[];
export const vehiclePartLabels: Record<VehiclePartSlot, string> = {
    chassis: '底盘', engine: '发动机', control: 'C装置', mainGun: '主炮', secondaryGun: '副炮', special: 'S-E',
};
const drivingParts = ['chassis', 'engine', 'control'] as const;

export function partDisabledByWear(vehicle: Vehicle, slot: VehiclePartSlot): boolean {
    const wear = vehicle.wear ?? 0;
    return slot === 'mainGun' && wear >= 15 || slot === 'engine' && wear >= 40;
}
export function vehiclePartCondition(vehicle: Vehicle, slot: VehiclePartSlot): VehiclePartCondition | undefined {
    if (partDisabledByWear(vehicle,slot)) return 'broken';
    return vehicle.partDamage?.[slot];
}
export const vehiclePartReady = (vehicle: Vehicle, slot: VehiclePartSlot): boolean =>
    vehiclePartCondition(vehicle, slot) !== 'broken';
export const mainGunReady = (vehicle: Vehicle): boolean => vehiclePartReady(vehicle, 'mainGun');
export const brokenDrivingPart = (vehicle: Vehicle) => drivingParts.find(slot=>!vehiclePartReady(vehicle,slot));
export function tankDriveReady(vehicle: Vehicle): boolean {
    const load = vehicleLoad(vehicle);
    return !brokenDrivingPart(vehicle) && (!vehicle.engine || load.remainingKg >= 0);
}

export function damageVehiclePart(vehicle: Vehicle, slot: VehiclePartSlot): VehiclePartCondition | undefined {
    if (!vehicle[slot] || vehiclePartCondition(vehicle, slot) === 'broken') return;
    const condition = vehiclePartCondition(vehicle, slot) === 'damaged' ? 'broken' : 'damaged';
    (vehicle.partDamage ??= {})[slot] = condition;
    return condition;
}
export const repairNeeded = (vehicle: Vehicle): number => (vehicle.wear ?? 0)
    + Object.values(vehicle.partDamage ?? {}).reduce((sum, condition) => sum + (condition === 'broken' ? 20 : 8), 0);
export const partConditionText = (vehicle: Vehicle, slot: VehiclePartSlot): string => {
    const condition = vehiclePartCondition(vehicle, slot);
    return condition === 'broken' ? '大破' : condition === 'damaged' ? '破损' : '完好';
};
export const chassisEquipment = (vehicle: Vehicle) => chapterItems[vehicle.chassis] || chapterItems['part.first_chassis'];
export const chassisWeight = (vehicle: Vehicle): number => {
    const chassis = chassisEquipment(vehicle);
    const { shellRack, mount } = chapterProgress.workshopServices;
    return chassis.kg! + (vehicle.armorUpgrade ?? 0) * chassis.upgradeWeightKg!
        + (vehicle.shellCapacityUpgrade ?? 0) * shellRack.weightKg! + (vehicle.mountUpgrades?.length ?? 0) * mount.weightKg!;
};
export const driverDefense = (vehicle: Vehicle): number =>
    // The workbook's C-unit defense describes the part. Convert it to a hull bonus on the chapter's enemy scale.
    chassisEquipment(vehicle).defense! + Math.max(0,Math.floor((chapterItems[vehicle.control]?.defense ?? 0)/20)-1) + chassisEquipment(vehicle).upgradeDefense! * (vehicle.armorUpgrade || 0);
export const personalDefense = (actor: Actor): number =>
    (chapterItems[actor.armor || '']?.defense ?? defaultPersonalEquipment.armor.defense!) + actorAttributes(actor).vitality - 1
    + (['head', 'arms', 'legs', 'protector'] as const).reduce((sum, slot) => sum + (chapterItems[actor[slot] || '']?.defense ?? 0), 0);
export const initiative = actorInitiative;
const withProficiency = (attack:number, percent:number) => Math.floor(attack*(100+percent)/100);
export function personalAttack(actor: Actor, role?: PartyRole): number {
    const stats=actorAttributes(actor,role);
    const base=(chapterItems[actor.weapon || '']?.attack ?? defaultPersonalEquipment.weapon.attack!) + stats.strength - 2;
    return withProficiency(base,stats.footBonus);
}
/** Use the same rounded attack for a shot, a fitting quote and a prospective driver. */
export function mountedAttack(vehicle:Vehicle,weapon:VehicleWeapon,actor:Actor,role?:PartyRole): number {
    return withProficiency(vehicleAttack(vehicle,weapon),actorAttributes(actor,role).drivingBonus);
}
function weaponTemplate(vehicle: Vehicle, weapon: VehicleWeapon) {
    return chapterItems[vehicle[weaponSlots[weapon]] || ''] || chapterItems[fallbackWeapons[weapon]];
}
export const vehicleWeaponTarget = (vehicle: Vehicle, weapon: VehicleWeapon): 'single' | 'group' | 'all' =>
    weaponTemplate(vehicle, weapon).target ?? 'single';
export function vehicleAttack(vehicle: Vehicle, weapon: BattleWeapon): number {
    return weapon === 'personal' ? defaultPersonalEquipment.weapon.attack! : weaponTemplate(vehicle, weapon).attack!;
}
export const vehicleAmmoCapacity = (vehicle: Vehicle): number => weaponTemplate(vehicle, 'main').ammoCapacity!;
export const vehicleSpecialAmmoCapacity = (vehicle: Vehicle): number =>
    vehicle.special ? weaponTemplate(vehicle, 'special').ammoCapacity ?? Math.max(5, vehicle.specialAmmo ?? 0) : 0;
export const vehicleWeaponAmmo = (vehicle: Vehicle, weapon: VehicleWeapon): VehicleAmmo => weaponTemplate(vehicle, weapon).ammo!;
export function ammoCount(car: Vehicle, ammoId: string): number {
    if (ammoId === 'main') return car.ammo;
    if (ammoId === 'special') return car.specialAmmo ?? 0;
    return car.loadedShells?.[ammoId] ?? 0;
}

/** Special rounds share the chassis rack. Main and S-E magazines are separate. */
export function ammoTransferLimit(from: Vehicle, to: Vehicle, ammoId: string):
    { name: string; source: number; target: number; max: number } | { error: string } {
    if (from.rental || to.rental) return { error: '租赁战车不能转交弹药。' };
    const shell = specialShell(ammoId);
    if (ammoId !== 'main' && ammoId !== 'special' && !shell) return { error: '没有这种炮弹。' };
    const main = ammoId === 'main';
    if (!shell && (main ? !from.mainGun || !to.mainGun : !from.special || !to.special))
        return { error: main ? '两车都要装有主炮。' : '两车都要装有 S-E。' };
    const name = shell?.name ?? (main ? '主炮弹' : 'S-E 弹');
    const source = ammoCount(from, ammoId), target = ammoCount(to, ammoId);
    const free = shell ? specialShellCapacity(to) - specialShellCount(to)
        : (main ? vehicleAmmoCapacity(to) : vehicleSpecialAmmoCapacity(to)) - target;
    if (!source) return { error: '没有可转交的' + name + '。' };
    if (free <= 0) return { error: '对方的' + (shell ? '特种弹仓' : main ? '主炮弹仓' : 'S-E 弹仓') + '已满。' };
    return { name, source, target, max: Math.min(source, free) };
}

export function transferAmmo(from: Vehicle, to: Vehicle, ammoId: string, amount: number):
    { from: Vehicle; to: Vehicle; text: string } | { error: string } {
    const plan = ammoTransferLimit(from, to, ammoId);
    if ('error' in plan) return plan;
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > plan.max)
        return { error: '本次可转交 1 至 ' + plan.max + ' 发。' };
    const updated = (car: Vehicle, count: number): Vehicle => {
        if (ammoId === 'main') return { ...car, ammo: count };
        if (ammoId === 'special') return { ...car, specialAmmo: count };
        const loadedShells = { ...car.loadedShells };
        if (count) loadedShells[ammoId] = count;
        else delete loadedShells[ammoId];
        return { ...car, loadedShells };
    };
    return { from: updated(from, plan.source - amount), to: updated(to, plan.target + amount),
        text: vehicleName(from) + '交给' + vehicleName(to) + ' ' + amount + ' 发' + plan.name + '。' };
}

/** Share the same equipment and stock checks between the command window and firing. */
export function planVehicleShot(vehicle: Vehicle, weapon: VehicleWeapon, shell?: Readonly<SpecialShellRow>) {
    const slot = weaponSlots[weapon], label = vehiclePartLabels[slot];
    const ammo = shell ? 'loadedShells' as const : vehicleWeaponAmmo(vehicle,weapon);
    const remaining = shell ? vehicle.loadedShells?.[shell.id] ?? 0 : ammo === 'main' ? vehicle.ammo
        : ammo === 'special' ? vehicle.specialAmmo ?? 0 : undefined;
    const name = shell?.name ?? weaponTemplate(vehicle,weapon).name;
    const reason = !vehicle[slot] ? '未装' : !vehiclePartReady(vehicle,slot) ? '大破'
        : remaining !== undefined && remaining <= 0 ? '无弹' : undefined;
    const error = reason === '未装' ? label+'未装备。'
        : reason === '大破' ? label+'已损坏，请更换可用武器。'
        : reason === '无弹' ? (shell?.name ?? label)+'弹药已用完。' : undefined;
    return {slot, label, name, ammo, remaining, reason, error};
}
/** Accumulate only damage that penetrated both the vehicle defense and its remaining SP. */
export function applyChassisDamage(vehicle: Vehicle, penetratedHp: number): void {
    if (penetratedHp > 0) vehicle.wear = Math.min(40, (vehicle.wear || 0) + penetratedHp);
}
export function engineCapacity(templateId: string, upgrade = 0): number {
    return (chapterItems[templateId]?.capacity ?? chapterItems['part.first_engine'].capacity!)
        + upgrade * chapterProgress.workshopServices.engine.amount!;
}

export const isVehicleDeposit = (value: unknown): value is VehicleDeposit =>
    value === 'item.fc.dc' || value === 'item.fc.dd';

export const vehicleDepositKg = (deposit?: VehicleDeposit): number => deposit === 'item.fc.dd' ? 100 : 0;

export function vehicleLoad(vehicle: Vehicle): { kg: number; capacity: number; remainingKg: number; armorLimit: number; armorAddable: number } {
    const parts = [vehicle.engine, vehicle.control, vehicle.mainGun, vehicle.secondaryGun, vehicle.special];
    const dry = parts.reduce((sum, id) => sum + (chapterItems[id || '']?.kg ?? 0),
        chassisWeight(vehicle) + vehicleDepositKg(vehicle.deposit));
    const capacity = engineCapacity(vehicle.engine,vehicle.engineUpgrade);
    const spWeight = chassisEquipment(vehicle).spWeightKg!;
    const kg = dry + vehicle.sp * spWeight;
    const armorLimit = Math.max(0, Math.floor((capacity - dry) / spWeight));
    return { kg, capacity, remainingKg: capacity - kg, armorLimit, armorAddable: Math.max(0, armorLimit - vehicle.sp) };
}

/** A vehicle too heavy even without armor needs a different loadout. */
export function vehicleOverload(vehicle: Vehicle) {
    const load = vehicleLoad(vehicle);
    if (!vehicle.engine || load.remainingKg >= 0) return undefined;
    const removable = load.armorLimit > 0 || vehicleLoad({ ...vehicle, sp: 0 }).remainingKg >= 0;
    return { kg: -load.remainingKg, unloadSp: removable ? vehicle.sp - load.armorLimit : 0 };
}

export type SupplyPlan = { amount: number; error?: never } | { error: 'scope' | 'vehicle' | 'full' | 'clean' | 'alive' | 'mobile' | 'unburned' | 'active'; amount?: never };
export function planSupply(supply: ChapterSupply, context: SupplyContext, actor: Actor, vehicle: Vehicle | undefined,
    position: { driving: boolean; atVehicle: boolean; paralysisTurns?: number; burnTurns?: number; vehicleBurnTurns?: number; rally?: number; stimulant?: number; smoke?: number }): SupplyPlan {
    const scope = supply[context];
    if (!scope) return { error: 'scope' };
    if (supply.effect === 'rally' || supply.effect === 'stimulant') {
        const attackBonus = Math.max(position.rally ?? 0,position.stimulant ?? 0);
        return attackBonus >= supply.amount ? {error:'active'} : {amount:supply.amount};
    }
    if (supply.effect === 'smoke') return position.smoke ? {error:'active'} : {amount:supply.amount};
    if (supply.effect === 'revivePerson') return actor.hp===0
        ? { amount: Math.ceil(actor.maxHp * supply.amount / 100) } : { error:'alive' };
    if (supply.effect === 'extinguish') return actor.hp>0 && position.burnTurns ? {amount:1} : {error:'unburned'};
    if (supply.effect === 'cureParalysis') return actor.hp>0 && position.paralysisTurns ? {amount:1} : {error:'mobile'};
    if (!vehicle && supply.effect !== 'restoreHp' && supply.effect !== 'cleansePerson') return { error: 'vehicle' };
    if ((scope === 'driving' && !position.driving) || (scope === 'nearVehicle' && !position.atVehicle)) return { error: 'vehicle' };
    if (supply.effect === 'extinguishVehicle') return position.vehicleBurnTurns ? {amount:1} : {error:'unburned'};
    if (supply.effect === 'cleansePerson' || supply.effect === 'cleanseVehicle') {
        const target = supply.effect === 'cleansePerson' ? actor : vehicle;
        return target?.corrosion ? { amount: 1 } : { error: 'clean' };
    }
    const missing = supply.effect === 'restoreHp' ? actor.maxHp - actor.hp
        : supply.effect === 'restoreSp' ? vehicleLoad(vehicle!).armorAddable : vehicleAmmoCapacity(vehicle!) - vehicle!.ammo;
    const bonus = supply.effect === 'restoreHp' && actor.armor === aidHarness.id && chapterItems[supply.id]?.kind === 'personalItem'
        ? aidHarness.extraHp : 0;
    return missing > 0 ? { amount: Math.min(supply.amount + bonus, missing) } : { error: 'full' };
}
export function applySupply(supply: ChapterSupply, amount: number, actor: Actor, vehicle?: Vehicle): void {
    // These effects belong to the battle unit, not the persistent actor or vehicle.
    if (supply.effect === 'extinguish' || supply.effect === 'extinguishVehicle' || supply.effect === 'cureParalysis'
        || supply.effect === 'rally' || supply.effect === 'stimulant' || supply.effect === 'smoke') return;
    if (supply.effect === 'revivePerson') {
        actor.hp = amount;
        delete actor.corrosion;
        return;
    }
    if (supply.effect === 'cleansePerson') delete actor.corrosion;
    else if (supply.effect === 'restoreHp') actor.hp += amount;
    else if (vehicle) {
        if (supply.effect === 'cleanseVehicle') delete vehicle.corrosion;
        else if (supply.effect === 'restoreSp') vehicle.sp += amount;
        else vehicle.ammo += amount;
    }
}
/** The three town maps mark a 2 × 2 bay from the garage spawn (first-chapter-field.cjs). */
export function garageBay(town: MapDefinition): Position[] {
    const garage = town.spawns.garage;
    if (!garage || !['r01_town','r01_pine','r01_dune'].includes(town.id) || (town.vehicleFootprint || 1) !== 1) return [];
    return [[0,0],[1,0],[0,1],[1,1]].map(([dx,dy])=>({...garage,mapId:town.id,x:garage.x+dx,y:garage.y+dy}));
}

/** Registration, recovery and towing use the same parking order and clearance. */
export function availableBerth(town: MapDefinition, garage: MapDefinition['spawns'][string], flags: Record<string,boolean>,
    parked: readonly Position[], collision?: LoadedCollision, keepCenterFree = false): Position | undefined {
    const size = town.vehicleFootprint || 1;
    const vacant = (p: Position) => !movementBarrier(town,p,'drive',flags,null,collision) && !portalAt(town,p) &&
        !parked.some(car=>Math.abs(p.x-car.x)<size && Math.abs(p.y-car.y)<size);
    // Unhitching and excavating use their own origin, even if parked near a workshop.
    if (!keepCenterFree && garage === town.spawns.garage) {
        const bay = garageBay(town).find(vacant);
        if (bay) return bay;
    }
    for (let radius = keepCenterFree ? 1 : 0; radius <= 8; radius++) {
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
            if (Math.abs(dx) + Math.abs(dy) !== radius) continue;
            const p = { ...garage, x: garage.x + dx, y: garage.y + dy, mapId: town.id };
            if (vacant(p)) return p;
        }
    }
}

export function nearVehicle(position: Position, parked: Position, footprint?: number): boolean {
    if (position.mapId !== parked.mapId) return false;
    const size = footprint ?? 1;
    const dx = Math.max(parked.x - position.x, position.x - (parked.x + size - 1), 0);
    const dy = Math.max(parked.y - position.y, position.y - (parked.y + size - 1), 0);
    return dx + dy <= (footprint === undefined ? 0 : 1);
}
/** Dismount on the visible vehicle's tile when it is a legal place to stand. */
export function travelDestination(map: MapDefinition, hero: Position, tank: Position, current: TravelMode,
    target: TravelMode, flags: Record<string, boolean>, collision?: LoadedCollision): Position | string {
    if (current === target) return target === 'walk' ? '你已经在车外。' : '你已经在车内。';
    const size = map.vehicleFootprint || 1;
    if (target === 'drive') {
        if (flags.R01_WAKE && !flags.R01_FIRST_TANK) return '先接通维护库电源，并检查战车终端。';
        if (!nearVehicle(hero, tank, map.vehicleFootprint)) return '请走到停放的战车旁再登车。';
        if (!passable(map, tank, 'drive', collision)) return '车辆停放点无法通行。';
        return { ...tank, facing: hero.facing };
    }
    const canDismount = (point: {x:number;y:number}) =>
        !portalAt(map,point,flags) && !movementBarrier(map,point,'walk',flags,undefined,collision);
    if (canDismount(tank)) return { ...tank, facing:hero.facing };
    if (map.vehicleFootprint === undefined) return '周围没有可以落脚的位置。';
    const sides = [hero.facing, 'south', 'west', 'east', 'north'];
    for (const direction of new Set(sides)) {
        for (let offset = 0; offset < size; offset++) {
            const x = direction === 'west' ? tank.x - 1 : direction === 'east' ? tank.x + size : tank.x + offset;
            const y = direction === 'north' ? tank.y - 1 : direction === 'south' ? tank.y + size : tank.y + offset;
            if (canDismount({x,y}))
                return { x, y, facing:hero.facing, mapId:hero.mapId };
        }
    }
    return '周围没有可以落脚的位置。';
}
