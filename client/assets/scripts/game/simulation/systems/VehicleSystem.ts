import type { LoadedCollision, MapDefinition, TravelMode } from '../../content/definitions/MapDefinition';
import { movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import { chapterItems, defaultPersonalEquipment } from '../../content/definitions/ChapterItems';
import type { ChapterSupply, SupplyContext, VehicleAmmo } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import type { Components, Position } from '../contracts/Contracts';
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
export const mainGunReady = (vehicle: Vehicle): boolean => (vehicle.wear || 0) < 15;
export const tankDriveReady = (vehicle: Vehicle): boolean => (vehicle.wear || 0) < 40;
export const chassisEquipment = (vehicle: Vehicle) => chapterItems[vehicle.chassis] || chapterItems['part.first_chassis'];
export const driverDefense = (vehicle: Vehicle): number =>
    chassisEquipment(vehicle).defense! + (chapterItems[vehicle.control]?.defense ?? 0) + chassisEquipment(vehicle).upgradeDefense! * (vehicle.armorUpgrade || 0);
export const personalDefense = (actor: Actor): number =>
    (chapterItems[actor.armor || '']?.defense ?? defaultPersonalEquipment.armor.defense!) + actor.level - 1;
export const personalAttack = (actor: Actor): number =>
    (chapterItems[actor.weapon || '']?.attack ?? defaultPersonalEquipment.weapon.attack!) + 2 * (actor.level - 1);
function weaponTemplate(vehicle: Vehicle, weapon: VehicleWeapon) {
    return chapterItems[vehicle[weaponSlots[weapon]] || ''] || chapterItems[fallbackWeapons[weapon]];
}
export function vehicleAttack(vehicle: Vehicle, weapon: BattleWeapon): number {
    return weapon === 'personal' ? defaultPersonalEquipment.weapon.attack! : weaponTemplate(vehicle, weapon).attack!;
}
export const vehicleAmmoCapacity = (vehicle: Vehicle): number => weaponTemplate(vehicle, 'main').ammoCapacity!;
export const vehicleWeaponAmmo = (vehicle: Vehicle, weapon: VehicleWeapon): VehicleAmmo => weaponTemplate(vehicle, weapon).ammo!;
/** Accumulate only damage that penetrated both the vehicle defense and its remaining SP. */
export function applyChassisDamage(vehicle: Vehicle, penetratedHp: number): void {
    if (penetratedHp > 0) vehicle.wear = Math.min(40, (vehicle.wear || 0) + penetratedHp);
}
export function vehicleLoad(vehicle: Vehicle): { kg: number; capacity: number; armorLimit: number } {
    const parts = [vehicle.chassis, vehicle.engine, vehicle.control, vehicle.mainGun, vehicle.secondaryGun, vehicle.special];
    const chassis = chassisEquipment(vehicle), upgrade = vehicle.armorUpgrade || 0;
    const dry = parts.reduce((sum, id) => sum + (chapterItems[id || '']?.kg ?? 0), 0) + upgrade * chassis.upgradeWeightKg!;
    const capacity = chapterItems[vehicle.engine]?.capacity ?? chapterItems['part.first_engine'].capacity!;
    const spWeight = chassis.spWeightKg!;
    const armorLimit = Math.min(chassis.baseArmorSp! + upgrade * chassis.upgradeArmorSp!, Math.max(0, Math.floor((capacity - dry) / spWeight)));
    return { kg: dry + vehicle.sp * spWeight, capacity, armorLimit };
}

export type SupplyPlan = { amount: number; error?: never } | { error: 'scope' | 'vehicle' | 'full'; amount?: never };
export function planSupply(supply: ChapterSupply, context: SupplyContext, actor: Actor, vehicle: Vehicle,
    position: { driving: boolean; atVehicle: boolean }): SupplyPlan {
    const scope = supply[context];
    if (!scope) return { error: 'scope' };
    if ((scope === 'driving' && !position.driving) || (scope === 'nearVehicle' && !position.atVehicle)) return { error: 'vehicle' };
    const missing = supply.effect === 'restoreHp' ? actor.maxHp - actor.hp
        : supply.effect === 'restoreSp' ? vehicle.maxSp - vehicle.sp : vehicleAmmoCapacity(vehicle) - vehicle.ammo;
    return missing > 0 ? { amount: Math.min(supply.amount, missing) } : { error: 'full' };
}
export function applySupply(supply: ChapterSupply, amount: number, actor: Actor, vehicle: Vehicle): void {
    if (supply.effect === 'restoreHp') actor.hp += amount;
    else if (supply.effect === 'restoreSp') vehicle.sp += amount;
    else vehicle.ammo += amount;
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
