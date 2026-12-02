import type { MapDefinition, TravelMode } from '../../content/definitions/MapDefinition';
import { movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import { firstTankDefense, firstWeaponPower } from '../../content/definitions/BattleDefinition';
import type { Components, EquipmentSlot, Position } from '../contracts/Contracts';
import type { BattleWeapon } from '../contracts/BattleContracts';

export const recovered20mm = 'item.r01.20mm';
export const recovered20mmInstance = 'r01.h07.20mm';
export const tankAmmoCapacity = 12;
export type Vehicle = Components['vehicle'];
export type Actor = Components['actor'];
export interface ChapterItem {
    name: string;
    slot?: EquipmentSlot;
    kg?: number;
    attack?: number;
    defense?: number;
    capacity?: number;
    sell?: number;
}
export const chapterItems: Record<string, ChapterItem> = {
    'item.family_toolbag': { name: '父亲的工具包' },
    'item.heal': { name: '应急包', sell: 10 },
    'item.repair': { name: '装甲补充包', sell: 20 },
    'item.shells': { name: '备用炮弹箱', sell: 12 },
    'item.scrap': { name: '可回收废料', sell: 15 },
    'item.r01.carbine': { name: '旧式卡宾枪', slot: 'weapon', attack: 24, sell: 35 },
    'item.r01.vest': { name: '防护背心', slot: 'armor', defense: 8, sell: 25 },
    'item.r02.short_rifle': { name: '短管步枪', slot: 'weapon', attack: 34, sell: 450 },
    'item.r02.dust_coat': { name: '轻型防沙甲', slot: 'armor', defense: 13, sell: 350 },
    'item.first_main_gun': { name: '轻型主炮', slot: 'mainGun', kg: 350, attack: 60, sell: 50 },
    'item.r01.long_cannon': { name: '长管主炮', slot: 'mainGun', kg: 520, attack: 74, sell: 110 },
    [recovered20mm]: { name: '20mm机关炮', slot: 'secondaryGun', kg: 100, attack: 34 },
    'part.first_engine': { name: '旧式发动机', slot: 'engine', kg: 200, capacity: 3650, sell: 50 },
    'part.r01.cargo_engine': { name: '增载发动机', slot: 'engine', kg: 260, capacity: 4200, sell: 90 },
    'part.first_control': { name: '基础C装置', slot: 'control', kg: 50, defense: 0, sell: 30 },
    'part.r02.aux_control': { name: '巡航C装置Ⅰ', slot: 'control', kg: 65, defense: 3, sell: 700 },
    'part.first_chassis': { name: '轻型底盘', kg: 1850 },
};

export const vehicleName = (vehicle: Vehicle): string => vehicle.name || '归途';
export const mainGunReady = (vehicle: Vehicle): boolean => (vehicle.wear || 0) < 15;
export const tankDriveReady = (vehicle: Vehicle): boolean => (vehicle.wear || 0) < 40;
export const driverDefense = (vehicle: Vehicle): number =>
    firstTankDefense + (chapterItems[vehicle.control]?.defense || 0) + 2 * (vehicle.armorUpgrade || 0);
export const personalDefense = (actor: Actor): number => (chapterItems[actor.armor || '']?.defense || 4) + actor.level - 1;
export const personalAttack = (actor: Actor): number => (chapterItems[actor.weapon || '']?.attack || firstWeaponPower.personal) + 2 * (actor.level - 1);
export function vehicleAttack(vehicle: Vehicle, weapon: BattleWeapon): number {
    const id = weapon === 'main' ? vehicle.mainGun : weapon === 'secondary' ? vehicle.secondaryGun : vehicle.special;
    return chapterItems[id || '']?.attack || firstWeaponPower[weapon];
}
/** Accumulate only damage that penetrated both the vehicle defense and its remaining SP. */
export function applyChassisDamage(vehicle: Vehicle, penetratedHp: number): void {
    if (penetratedHp > 0) vehicle.wear = Math.min(40, (vehicle.wear || 0) + penetratedHp);
}
export function vehicleLoad(vehicle: Vehicle): { kg: number; capacity: number; armorLimit: number } {
    const parts = [vehicle.chassis, vehicle.engine, vehicle.control, vehicle.mainGun, vehicle.secondaryGun, vehicle.special];
    const dry = parts.reduce((sum, id) => sum + (chapterItems[id || '']?.kg || 0), 0) + (vehicle.armorUpgrade || 0) * 50;
    const capacity = chapterItems[vehicle.engine]?.capacity || 3650;
    const armorLimit = Math.min(100 + (vehicle.armorUpgrade || 0) * 15, Math.max(0, Math.floor((capacity - dry) / 10)));
    return { kg: dry + vehicle.sp * 10, capacity, armorLimit };
}
export function nearVehicle(position: Position, parked: Position, size: number): boolean {
    if (position.mapId !== parked.mapId) return false;
    const dx = Math.max(parked.x - position.x, position.x - (parked.x + size - 1), 0);
    const dy = Math.max(parked.y - position.y, position.y - (parked.y + size - 1), 0);
    return dx + dy <= (size > 1 ? 1 : 0);
}
/** Dismount on the visible vehicle's tile when it is a legal place to stand. */
export function travelDestination(map: MapDefinition, hero: Position, tank: Position, current: TravelMode,
    target: TravelMode, flags: Record<string, boolean>): Position | string {
    if (current === target) return target === 'walk' ? '你已经在车外。' : '你已经在车内。';
    const size = map.vehicleFootprint || 1;
    if (target === 'drive') {
        if (flags.R01_WAKE && !flags.R01_FIRST_TANK) return '先接通维护库电源，并检查战车终端。';
        if (!nearVehicle(hero, tank, size)) return '请走到停放的战车旁再登车。';
        if (!passable(map, tank, 'drive')) return '车辆停放点无法通行。';
        return { ...tank, facing: hero.facing };
    }
    const canDismount = (point: {x:number;y:number}) =>
        !portalAt(map,point) && !movementBarrier(map,point,'walk',flags);
    if (canDismount(tank)) return { ...tank, facing:hero.facing };
    if (size === 1) return '周围没有可以落脚的位置。';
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
