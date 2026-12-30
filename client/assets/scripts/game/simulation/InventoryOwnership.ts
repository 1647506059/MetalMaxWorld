import { chapterProgress } from '../content/definitions/ChapterProgress';
import { chapterItems, lensRecipes, rescueLine, shortwaveTuner } from '../content/definitions/ChapterItems';
import type { ItemKind } from '../content/definitions/ChapterItems';
import { chapterItemsData } from '../content/registries/chapter-items.generated';
import { HERO, TANK } from './contracts/Contracts';
import type { Components } from './contracts/Contracts';

type Item = Components['inventory']['items'][number];
const binLabels: Record<ItemKind, string> = {
    personalEquipment: '人物装备', personalItem: '人物道具', vehicleEquipment: '车辆零件', vehicleSupply: '车载道具',
};
export const inventoryBinCapacity = 8;
const questItems = new Set<string>(chapterItemsData.personalItems.filter(item=>item.category==='quest').map(item=>item.id));

export function isQuestItem(templateId: string): boolean { return questItems.has(templateId); }

/** Only annotate a model when the current list actually has different loads to choose from. */
export function inventoryItemName(item: Readonly<Item>, stock?: readonly Readonly<Item>[]): string {
    const definition = chapterItems[item.templateId];
    const count = inventoryWeaponAmmo(item);
    const distinguish = count !== undefined && stock?.some(other =>
        other.templateId === item.templateId && inventoryWeaponAmmo(other) !== count);
    return definition.name + (item.engineUpgrade ? ' +'+item.engineUpgrade : '')
        + (distinguish ? ' '+count+'/'+definition.ammoCapacity : '');
}

/** A main cannon is supplied full. New S-E launchers are sold empty and loaded at the counter. */
export function inventoryWeaponAmmo(item: Readonly<Item>): number | undefined {
    const definition = chapterItems[item.templateId];
    if (definition?.slot === 'mainGun') return item.mainAmmo ?? definition.ammoCapacity;
    if (definition?.slot === 'special') return item.specialAmmo ?? 0;
}

export function inventoryWeaponAmmoText(item: Readonly<Item>): string {
    const rounds = inventoryWeaponAmmo(item);
    return rounds === undefined ? '' : `余弹 ${rounds}/${chapterItems[item.templateId].ammoCapacity} 发`;
}

export function inventoryStackKey(item: Readonly<Item>): string {
    return `${item.templateId}:${item.engineUpgrade ?? 0}:${inventoryWeaponAmmo(item) ?? ''}`;
}

export function validInventoryWeaponAmmo(item: Readonly<{ templateId: string; mainAmmo?: unknown; specialAmmo?: unknown }>): boolean {
    const definition = chapterItems[item.templateId];
    const valid = (slot: 'mainGun' | 'special', count: unknown) => count === undefined ||
        (definition?.slot === slot && typeof count === 'number' && Number.isSafeInteger(count) &&
            count >= 0 && count <= definition.ammoCapacity!);
    return valid('mainGun',item.mainAmmo) && valid('special',item.specialAmmo);
}

const workshopParts = new Set(['item.fc.bd', ...lensRecipes.flatMap(r=>[r.left,r.right,r.weapon])]);

export function canDiscardItem(templateId: string): boolean {
    return templateId !== rescueLine.id && templateId !== shortwaveTuner && templateId !== 'item.fc.b6' && !workshopParts.has(templateId) && !isQuestItem(templateId) && templateId !== chapterProgress.h07Reward.templateId;
}

export function isVehicleCargo(templateId: string): boolean {
    const kind = chapterItems[templateId]?.kind;
    return kind === 'vehicleEquipment' || kind === 'vehicleSupply';
}

export function inventoryOwner(item: Readonly<Pick<Item, 'templateId' | 'ownerId'>>): string {
    return item.ownerId ?? (isVehicleCargo(item.templateId) ? TANK : HERO);
}

export function canUseInventoryItem(item: Readonly<Item>, actorId: string, vehicleId?: string): boolean {
    return inventoryOwner(item) === (isVehicleCargo(item.templateId) ? vehicleId : actorId);
}

export function markInventoryOwner(item: Item, ownerId: string): Item {
    if (ownerId === (isVehicleCargo(item.templateId) ? TANK : HERO)) delete item.ownerId;
    else item.ownerId = ownerId;
    return item;
}

export function inventoryBin(items: readonly Readonly<Item>[], ownerId: string, templateId: string): { label: string; count: number } {
    const kind = chapterItems[templateId].kind;
    const quest = isQuestItem(templateId);
    return { label: quest ? '剧情物品' : binLabels[kind], count: items.filter(item => chapterItems[item.templateId]?.kind === kind
        && isQuestItem(item.templateId) === quest && inventoryOwner(item) === ownerId).length };
}

export function inventoryHasSpace(items: readonly Readonly<Item>[], ownerId: string, templateId: string): boolean {
    return isQuestItem(templateId) || inventoryBin(items, ownerId, templateId).count < inventoryBinCapacity;
}

/** Keep the grant order and count duplicate copies only after the bundle fits. */
export function pickupContents(templates: readonly string[]): string {
    const counts = new Map<string, number>();
    for (const id of templates) counts.set(id, (counts.get(id) ?? 0) + 1);
    return Array.from(counts, ([id,count]) => chapterItems[id].name + (count > 1 ? ' ×' + count : '')).join('、');
}

export function collectInventoryItems(items: readonly Item[], source: string, templates: readonly string[], vehicleId: string): Item[] | undefined {
    return planInventoryPickup(items, source, templates, vehicleId).items;
}

/** A consumed key frees its slot only in the proposed inventory. Re-check the leader's tools after sorting. */
export function planSitePickup(stock: readonly Item[], siteId: string, contents: readonly string[], vehicleId: string, lockItemId?: string) {
    if (!lockItemId) return planInventoryPickup(stock,siteId,contents,vehicleId);
    const tool = stock.find(item=>item.templateId===lockItemId && inventoryOwner(item)===HERO);
    if (!tool) return {locked:chapterItems[lockItemId].name};
    const available = chapterItems[lockItemId].reusable ? stock : stock.filter(item=>item!==tool);
    return planInventoryPickup(available,siteId,contents,vehicleId);
}

/** An entire pickup fits or none of it moves. A full bin can be reported to the player. */
export function planInventoryPickup(items: readonly Item[], source: string, templates: readonly string[], vehicleId: string):
    {items: Item[]; full?: never} | {items?: never; full: string; owner: string; missing: number; free: number} {
    const next = items.slice();
    for (const [index, templateId] of templates.entries()) {
        const owner = isVehicleCargo(templateId) ? vehicleId : HERO;
        if (!inventoryHasSpace(next,owner,templateId)) {
            // Count the original free slots, not the partial allocation in the staged copy.
            const bin = inventoryBin(items,owner,templateId);
            const needed = templates.filter(id=>!isQuestItem(id) && chapterItems[id].kind===chapterItems[templateId].kind).length;
            const free = inventoryBinCapacity - bin.count;
            return {full:bin.label, owner, missing:needed-free, free};
        }
        next.push(markInventoryOwner({templateId,instanceId:source+'.'+index},owner));
    }
    return {items:next};
}
