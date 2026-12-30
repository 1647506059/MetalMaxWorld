import type { Components, PartyRole } from '../../simulation/contracts/Contracts';
import { freeze } from '../../simulation/ecs/World';
import { chapterProgressData } from '../registries/chapter-progress.generated';

type ItemInstance = Components['inventory']['items'][number];
type WorkshopAction = 'purchase' | 'rent' | 'return' | 'engine' | 'shellRack' | 'mount';
type GarageSource = 'purchase' | 'discover' | 'handover';
type TownServiceLocation = { mapId: string; objectId: string; requiresFlag?: string };
type PricedService = TownServiceLocation & { price: number };
export type FurnitureProduct = PricedService & { id: string; label: string; flag?: string };

export interface ChapterProgressData {
    startingLoadout: { vehicleName: string; labHp: number; actor: Components['actor']; vehicle: Components['vehicle'] };
    startingItems: Record<'start.surface' | 'start.encounters', ItemInstance[]>;
    grants: Record<string, string[]>;
    h07Reward: ItemInstance;
    battleLoot: Array<{ templateId: string | null; until: number; salvage?: boolean }>;
    enemySalvage: Record<string, string>;
    partyMembers: Record<PartyRole, {
        id: string; flag: string; maxHp: number; drivingTalent: number; footTalent: number; levelBehind: number;
    }>;
    workshopServices: Record<WorkshopAction, { price: number; weightKg?: number; amount?: number }>;
    garageStock: Array<{ id: string; name: string; unlockFlag: string; detail: string; price: number;
        source: GarageSource; mapId: string; objectId: string; clue: string; vehicle: Components['vehicle'] }>;
    garageVehicles: Record<'purchase' | 'rent', {
        name: string; engine: string; secondaryGun: string | null; sp: number; ammo: number;
    }>;
    townServices: {
        storage: TownServiceLocation & { limit: number };
        drink: PricedService;
        buyFurniture: FurnitureProduct;
        furniture: FurnitureProduct[];
        lodging: PricedService[];
        donate: PricedService & { limit: number };
        vending: PricedService & { itemId: string; prizeItemId: string; prizeChancePercent: number; fullBagRefund: number };
        retire: TownServiceLocation;
    };
}

export const chapterProgress = freeze(chapterProgressData);

/** A regional encounter shares one salvage slot. The fraction inside that slot
 * selects a participant, so extra enemies never advance the loot stream. */
export function victoryLoot(roll: number, salvage: readonly string[]): string | undefined {
    let lower = 0;
    for (const drop of chapterProgress.battleLoot) {
        if (roll < drop.until) {
            if (drop.salvage && salvage.length) {
                const index = Math.floor((roll-lower)*salvage.length/(drop.until-lower));
                return salvage[Math.min(index,salvage.length-1)];
            }
            return drop.templateId ?? undefined;
        }
        lower = drop.until;
    }
    return undefined;
}
