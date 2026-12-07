import type { LoadedCollision, MapDefinition, TravelMode } from '../../content/definitions/MapDefinition';
import { movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import { chapterItems, defaultPersonalEquipment } from '../../content/definitions/ChapterItems';
import type { ChapterSupply, SupplyContext, VehicleAmmo } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { actorAttributes, actorInitiative } from '../ActorProgression';
import type { Components, Position, VehiclePartCondition, VehiclePartSlot, VehicleWeaponSlot } from '../contracts/Contracts';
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

export function vehiclePartCondition(vehicle: Vehicle, slot: VehiclePartSlot): VehiclePartCondition | undefined {
    const wear = vehicle.wear ?? 0;
    if (slot === 'mainGun' && wear >= 15 || slot === 'engine' && wear >= 40) return 'broken';
    return vehicle.partDamage?.[slot];
}
export const vehiclePartReady = (vehicle: Vehicle, slot: VehiclePartSlot): boolean =>
    vehiclePartCondition(vehicle, slot) !== 'broken';
export const mainGunReady = (vehicle: Vehicle): boolean => vehiclePartReady(vehicle, 'mainGun');
export function tankDriveReady(vehicle: Vehicle): boolean {
    const load = vehicleLoad(vehicle);
    return drivingParts.every(slot => vehiclePartReady(vehicle, slot)) && (!vehicle.engine || load.remainingKg >= 0);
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
    chassisEquipment(vehicle).defense! + (chapterItems[vehicle.control]?.defense ?? 0) + chassisEquipment(vehicle).upgradeDefense! * (vehicle.armorUpgrade || 0);
export const personalDefense = (actor: Actor): number =>
    (chapterItems[actor.armor || '']?.defense ?? defaultPersonalEquipment.armor.defense!) + actorAttributes(actor).vitality - 1
    + (['head', 'arms', 'legs', 'protector'] as const).reduce((sum, slot) => sum + (chapterItems[actor[slot] || '']?.defense ?? 0), 0);
export const initiative = actorInitiative;
export const personalAttack = (actor: Actor): number =>
    (chapterItems[actor.weapon || '']?.attack ?? defaultPersonalEquipment.weapon.attack!) + actorAttributes(actor).strength - 2;
function weaponTemplate(vehicle: Vehicle, weapon: VehicleWeapon) {
    return chapterItems[vehicle[weaponSlots[weapon]] || ''] || chapterItems[fallbackWeapons[weapon]];
}
export function vehicleAttack(vehicle: Vehicle, weapon: BattleWeapon): number {
    return weapon === 'personal' ? defaultPersonalEquipment.weapon.attack! : weaponTemplate(vehicle, weapon).attack!;
}
export const vehicleAmmoCapacity = (vehicle: Vehicle): number => weaponTemplate(vehicle, 'main').ammoCapacity!;
export const vehicleSpecialAmmoCapacity = (vehicle: Vehicle): number =>
    vehicle.special ? weaponTemplate(vehicle, 'special').ammoCapacity ?? Math.max(5, vehicle.specialAmmo ?? 0) : 0;
export const vehicleWeaponAmmo = (vehicle: Vehicle, weapon: VehicleWeapon): VehicleAmmo => weaponTemplate(vehicle, weapon).ammo!;
/** Accumulate only damage that penetrated both the vehicle defense and its remaining SP. */
export function applyChassisDamage(vehicle: Vehicle, penetratedHp: number): void {
    if (penetratedHp > 0) vehicle.wear = Math.min(40, (vehicle.wear || 0) + penetratedHp);
}
export function vehicleLoad(vehicle: Vehicle): { kg: number; capacity: number; remainingKg: number; armorLimit: number; armorAddable: number } {
    const parts = [vehicle.engine, vehicle.control, vehicle.mainGun, vehicle.secondaryGun, vehicle.special];
    const dry = parts.reduce((sum, id) => sum + (chapterItems[id || '']?.kg ?? 0), chassisWeight(vehicle));
    const { engine } = chapterProgress.workshopServices;
    const capacity = (chapterItems[vehicle.engine]?.capacity ?? chapterItems['part.first_engine'].capacity!)
        + (vehicle.engineUpgrade || 0) * engine.amount!;
    const spWeight = chassisEquipment(vehicle).spWeightKg!;
    const kg = dry + vehicle.sp * spWeight;
    const armorLimit = Math.max(0, Math.floor((capacity - dry) / spWeight));
    return { kg, capacity, remainingKg: capacity - kg, armorLimit, armorAddable: Math.max(0, armorLimit - vehicle.sp) };
}

export type SupplyPlan = { amount: number; error?: never } | { error: 'scope' | 'vehicle' | 'full' | 'clean'; amount?: never };
export function planSupply(supply: ChapterSupply, context: SupplyContext, actor: Actor, vehicle: Vehicle | undefined,
    position: { driving: boolean; atVehicle: boolean }): SupplyPlan {
    const scope = supply[context];
    if (!scope) return { error: 'scope' };
    if (!vehicle && supply.effect !== 'restoreHp' && supply.effect !== 'cleansePerson') return { error: 'vehicle' };
    if ((scope === 'driving' && !position.driving) || (scope === 'nearVehicle' && !position.atVehicle)) return { error: 'vehicle' };
    if (supply.effect === 'cleansePerson' || supply.effect === 'cleanseVehicle') {
        const target = supply.effect === 'cleansePerson' ? actor : vehicle;
        return target?.corrosion ? { amount: 1 } : { error: 'clean' };
    }
    const missing = supply.effect === 'restoreHp' ? actor.maxHp - actor.hp
        : supply.effect === 'restoreSp' ? vehicleLoad(vehicle!).armorAddable : vehicleAmmoCapacity(vehicle!) - vehicle!.ammo;
    return missing > 0 ? { amount: Math.min(supply.amount, missing) } : { error: 'full' };
}
export function applySupply(supply: ChapterSupply, amount: number, actor: Actor, vehicle?: Vehicle): void {
    if (supply.effect === 'cleansePerson') delete actor.corrosion;
    else if (supply.effect === 'restoreHp') actor.hp += amount;
    else if (vehicle) {
        if (supply.effect === 'cleanseVehicle') delete vehicle.corrosion;
        else if (supply.effect === 'restoreSp') vehicle.sp += amount;
        else vehicle.ammo += amount;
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
        !portalAt(map,point) && !movementBarrier(map,point,'walk',flags,undefined,collision);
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
