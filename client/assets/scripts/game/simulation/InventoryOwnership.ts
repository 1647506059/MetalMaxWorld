import { chapterItems } from '../content/definitions/ChapterItems';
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

export function collectInventoryItems(items: readonly Item[], source: string, templates: readonly string[], vehicleId: string): Item[] | undefined {
    const next = items.slice();
    for (const [index, templateId] of templates.entries()) {
        const owner = isVehicleCargo(templateId) ? vehicleId : HERO;
        if (!inventoryHasSpace(next,owner,templateId)) return;
        next.push(markInventoryOwner({templateId,instanceId:source+'.'+index},owner));
    }
    return next;
}
