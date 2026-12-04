import type { EquipmentSlot } from '../../simulation/contracts/Contracts';
import { chapterItemsData } from '../registries/chapter-items.generated';

export type ItemKind = 'vehicleEquipment' | 'vehicleSupply' | 'personalEquipment' | 'personalItem';
export type SupplyEffect = 'restoreHp' | 'restoreSp' | 'restoreMainAmmo';
export type SupplyScope = 'any' | 'nearVehicle' | 'driving';
export type SupplyContext = 'exploration' | 'battle';
export type VehicleAmmo = 'main' | 'special' | 'none';
type ShopOperation = 'buy' | 'armor' | 'ammo' | 'upgrade' | 'repair' | 'tow' | 'sell';

interface ItemRow {
    id: string;
    name: string;
    sell?: number;
}
export interface VehicleEquipmentRow extends ItemRow {
    slot: Exclude<EquipmentSlot, 'weapon' | 'armor'> | 'chassis';
    kg: number;
    attack?: number;
    defense?: number;
    capacity?: number;
    ammo?: VehicleAmmo;
    ammoCapacity?: number;
    baseArmorSp?: number;
    spWeightKg?: number;
    upgradeWeightKg?: number;
    upgradeArmorSp?: number;
    upgradeDefense?: number;
}
export interface PersonalEquipmentRow extends ItemRow {
    slot: 'weapon' | 'armor';
    attack?: number;
    defense?: number;
    defaultEquipment?: boolean;
}
export interface SupplyFields {
    useId: string;
    effect: SupplyEffect;
    amount: number;
    exploration?: SupplyScope;
    battle?: SupplyScope;
}
type PersonalItemRow = ItemRow & ({ category: 'consumable' } & SupplyFields | { category: 'material' | 'quest' });
type VehicleSupplyRow = ItemRow & SupplyFields;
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
    sellKinds?: string;
}
export interface ChapterItemsData {
    vehicleEquipment: readonly VehicleEquipmentRow[];
    vehicleSupplies: readonly VehicleSupplyRow[];
    personalEquipment: readonly PersonalEquipmentRow[];
    personalItems: readonly PersonalItemRow[];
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
    ...chapterItemsData.vehicleSupplies,
];
const supplyLookup = new Map(supplies.flatMap(supply => [[supply.id, supply], [supply.useId, supply]] as const));
export function chapterSupply(itemId: string): ChapterSupply | undefined { return supplyLookup.get(itemId); }
export function chapterSupplies(context: SupplyContext): readonly ChapterSupply[] {
    return supplies.filter(supply => !!supply[context]);
}

export const chapterShopRows: readonly Readonly<ShopRow>[] = chapterItemsData.shops;

export function supplyEffectText(supply: ChapterSupply, amount?: number): string {
    const value = amount ?? '至多' + supply.amount;
    if (supply.effect === 'restoreHp') return '恢复' + value + ' HP';
    if (supply.effect === 'restoreSp') return '补充' + value + ' SP';
    return '补充' + value + '发主炮弹';
}

export function battleSupplyCounts(items: readonly { templateId: string }[]): string {
    return chapterSupplies('battle').map(supply => supply.name + ' ' + items.filter(item => item.templateId === supply.id).length).join('　');
}
