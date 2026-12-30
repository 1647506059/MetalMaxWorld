import type { EquipmentSlot, PersonalEquipmentSlot, VehicleWeaponSlot } from '../../simulation/contracts/Contracts';
import { chapterItemsData } from '../registries/chapter-items.generated';
import { chapterProgress } from './ChapterProgress';

export const freightItems = ['c7','c6','c8','c5','c9','b8','b6','bf'].map(code=>'item.fc.'+code);
export const readableItems = ['item.fc.c7','item.fc.c8','item.fc.c9','item.salt.pass','item.north.marker','item.falls.key','item.coal.page'];
export const radarId = 'item.fc.d7';
export const radarBonus = 6;
export const protectorScrap = 'item.fc.17';
export type ItemKind = 'vehicleEquipment' | 'vehicleSupply' | 'personalEquipment' | 'personalItem';
export type SupplyEffect = 'restoreHp' | 'restoreSp' | 'restoreMainAmmo' | 'cleansePerson' | 'cleanseVehicle' | 'revivePerson' | 'cureParalysis' | 'extinguish' | 'extinguishVehicle' | 'stimulant' | 'rally' | 'smoke';
export type SupplyScope = 'any' | 'nearVehicle' | 'driving';
export type SupplyContext = 'exploration' | 'battle';
export type VehicleAmmo = 'main' | 'special' | 'none';
type ShopOperation = 'buy' | 'refill' | 'armor' | 'ammo' | 'specialShell' | 'specialAmmo' | 'upgrade' | 'repair' | 'tow' | 'sell';

interface ItemRow {
    id: string;
    name: string;
    sell?: number;
    sourceId?: string;
    hint?: string;
    reusable?: boolean;
}
export interface VehicleEquipmentRow extends ItemRow {
    slot: Exclude<EquipmentSlot, PersonalEquipmentSlot> | 'chassis';
    /** FC mainCannonAnimationTable value, joined by sourceId during export. */
    cannonEffectId?: 0x01 | 0x27 | 0x05;
    kg: number;
    target?: 'single' | 'group' | 'all';
    attack?: number;
    defense?: number;
    capacity?: number;
    ammo?: VehicleAmmo;
    ammoCapacity?: number;
    spWeightKg?: number;
    upgradeWeightKg?: number;
    upgradeDefense?: number;
    shellCapacity?: number;
    openableMounts?: readonly VehicleWeaponSlot[];
}
export interface PersonalEquipmentRow extends ItemRow {
    slot: PersonalEquipmentSlot;
    attack?: number;
    defense?: number;
    defaultEquipment?: boolean;
    target?: 'single' | 'group' | 'all';
    roles?: readonly string[];
}
export interface SupplyFields {
    useId: string;
    effect: SupplyEffect;
    amount: number;
    exploration?: SupplyScope;
    battle?: SupplyScope;
}
type PersonalItemRow = ItemRow & ({ category: 'consumable' } & SupplyFields | { category: 'material' | 'quest' });
type VehicleSupplyRow = ItemRow & Partial<SupplyFields>;
export interface ShopRow {
    shopId: string;
    offerId: string;
    operation: ShopOperation;
    itemId?: string;
    label?: string;
    detail?: string;
    price?: number;
    limit?: number;
    priceStep?: number;
    wearPerUnit?: number;
    stock?: number;
    stockKey?: string;
    unlockFlag?: string;
    ordersAfter?: number;
    sellKinds?: string;
    scope?: 'rust-river' | 'other' | 'pine' | 'dune' | 'port' | 'clinic' | 'salt' | 'bridge' | 'wind' | 'falls' | 'tower' | 'coal' | 'gravel' | 'yard';
}
export interface SpecialShellRow {
    id: string;
    name: string;
    target: 'single' | 'group';
    powerPercent: number;
    effect?: 'disrupt' | 'sedate' | 'pierce';
    effectiveAgainst?: 'organic' | 'mechanical';
    effectValue?: number;
    detail: string;
}
export interface LensRecipe { left: string; right: string; weapon: string; price: number }
export interface ChapterItemsData {
    lensRecipes: readonly LensRecipe[];
    vehicleEquipment: readonly VehicleEquipmentRow[];
    vehicleSupplies: readonly VehicleSupplyRow[];
    personalEquipment: readonly PersonalEquipmentRow[];
    personalItems: readonly PersonalItemRow[];
    specialShells: readonly SpecialShellRow[];
    shops: readonly ShopRow[];
}

export type ChapterItem = Readonly<ItemRow & Partial<Omit<VehicleEquipmentRow, 'slot'> & Omit<PersonalEquipmentRow, 'slot'> & SupplyFields> & {
    kind: ItemKind;
    slot?: EquipmentSlot | 'chassis';
}>;
export type ChapterSupply = Readonly<ItemRow & SupplyFields>;

const templates: ChapterItem[] = [
    ...chapterItemsData.vehicleEquipment.map(row => ({ ...row, kind: 'vehicleEquipment' as const })),
    ...chapterItemsData.vehicleSupplies.map(row => ({ ...row, kind: 'vehicleSupply' as const })),
    ...chapterItemsData.personalEquipment.map(row => ({ ...row, kind: 'personalEquipment' as const })),
    ...chapterItemsData.personalItems.map(row => ({ ...row, kind: 'personalItem' as const })),
];
const byId: Record<string, ChapterItem> = Object.create(null);
for (const item of templates) byId[item.id] = Object.freeze(item);
export const chapterItems: Readonly<Record<string, ChapterItem>> = Object.freeze(byId);

export const defaultPersonalEquipment = Object.freeze({
    weapon: chapterItemsData.personalEquipment.find(row => row.slot === 'weapon' && row.defaultEquipment)!,
    armor: chapterItemsData.personalEquipment.find(row => row.slot === 'armor' && row.defaultEquipment)!,
});

const supplies: readonly ChapterSupply[] = [
    ...chapterItemsData.personalItems.filter((row): row is ItemRow & {category: 'consumable'} & SupplyFields => row.category === 'consumable'),
    ...chapterItemsData.vehicleSupplies.filter((row): row is ItemRow & SupplyFields => !!row.useId),
];
const supplyLookup = new Map(supplies.flatMap(supply => [[supply.id, supply], [supply.useId, supply]] as const));
export function chapterSupply(itemId: string): ChapterSupply | undefined { return supplyLookup.get(itemId); }
/** Cargo access and effect targets differ. A vehicle's medicine kit heals a person. */
export function supplyTargetsVehicle(supply: ChapterSupply | undefined): boolean {
    return supply?.effect === 'restoreSp' || supply?.effect === 'restoreMainAmmo'
        || supply?.effect === 'cleanseVehicle' || supply?.effect === 'extinguishVehicle';
}
export function chapterSupplies(context: SupplyContext): readonly ChapterSupply[] {
    return supplies.filter(supply => !!supply[context]);
}

export const shortwaveTuner = 'item.tower.tuner';
export const rescueLine = { id:'item.falls.line', range:12 } as const;
export const portGloves = { id:'item.port.gloves', shorterBy:1, detail:'人物新受酸蚀少 1 回合' } as const;
export const aidHarness = { id:'item.clinic.harness', extraHp:20, detail:'穿戴者用人物回血药多恢复 20 HP' } as const;

export const lensRecipes: readonly Readonly<LensRecipe>[] = chapterItemsData.lensRecipes;
export const chapterShopRows: readonly Readonly<ShopRow>[] = chapterItemsData.shops;
export const personalWeaponTarget = (weapon?: string | null): 'single' | 'group' | 'all' =>
    chapterItems[weapon || '']?.target ?? 'single';

export const chapterSpecialShells: readonly Readonly<SpecialShellRow>[] = chapterItemsData.specialShells;
export const specialShell = (id: string): Readonly<SpecialShellRow> | undefined => chapterSpecialShells.find(shell => shell.id === id);

type SpecialShellLoad = { chassis: string; loadedShells?: Readonly<Record<string, number>>; shellCapacityUpgrade?: number };

export const specialShellCapacity = (vehicle: SpecialShellLoad): number =>
    (chapterItems[vehicle.chassis]?.shellCapacity ?? 0) + chapterProgress.workshopServices.shellRack.amount! * (vehicle.shellCapacityUpgrade ?? 0);

export const specialShellCount = (vehicle: SpecialShellLoad): number =>
    Object.values(vehicle.loadedShells ?? {}).reduce((count, amount) => count + amount, 0);

export function validateSpecialShellLoad(vehicle: SpecialShellLoad): void {
    const load = vehicle.loadedShells;
    if (load === undefined) return;
    if (!load || typeof load !== 'object' || Array.isArray(load) ||
        Object.entries(load).some(([id, amount]) => !specialShell(id) || !Number.isSafeInteger(amount) || amount < 1) ||
        specialShellCount(vehicle) > specialShellCapacity(vehicle)) throw new Error('Invalid special shell ammunition');
}

export function supplyEffectText(supply: ChapterSupply, amount?: number): string {
    if (supply.effect === 'revivePerson') return amount === undefined ? '救起倒地队员，恢复 '+supply.amount+'% HP' : '重新站起，恢复 '+amount+' HP';
    if (supply.effect === 'rally') return '下次武器攻击威力提高 '+supply.amount+'%';
    if (supply.effect === 'smoke') return '下次受击回避率提高 '+supply.amount+' 个百分点';
    if (supply.effect === 'stimulant') return '本战一名队员攻击提高'+supply.amount+'%，与军号取高值';
    if (supply.effect === 'extinguishVehicle') return '扑灭本车的火，使用后消耗';
    if (supply.effect === 'extinguish') return '扑灭一名队员身上的火';
    if (supply.effect === 'cureParalysis') return '解除人物麻痹';
    if (supply.effect === 'cleansePerson') return '清除人物酸蚀';
    if (supply.effect === 'cleanseVehicle') return '清除战车酸蚀';
    const value = amount ?? '至多' + supply.amount;
    if (supply.effect === 'restoreHp') return '恢复' + value + ' HP';
    if (supply.effect === 'restoreSp') return '补充' + value + ' SP';
    return '补充' + value + '发主炮弹';
}

export function battleSupplyCounts(items: readonly { templateId: string }[]): string {
    return chapterSupplies('battle').filter(supply => (supply.effect === 'restoreHp' || supply.effect === 'restoreSp')
        && (supply.useId==='heal' || supply.useId==='repair' || items.some(i=>i.templateId===supply.id)))
        .map(supply => supply.name + ' ' + items.filter(item => item.templateId === supply.id).length).join('　');
}
