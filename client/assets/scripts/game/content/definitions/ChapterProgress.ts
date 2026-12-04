import type { Components, PartyRole } from '../../simulation/contracts/Contracts';
import { freeze } from '../../simulation/ecs/World';
import { chapterProgressData } from '../registries/chapter-progress.generated';

type ItemInstance = Components['inventory']['items'][number];
type WorkshopAction = 'purchase' | 'rent' | 'return' | 'engine' | 'shellRack' | 'mount';
type TownServiceLocation = { mapId: string; objectId: string; requiresFlag?: string };
type PricedService = TownServiceLocation & { price: number };

export interface ChapterProgressData {
    startingLoadout: { vehicleName: string; labHp: number; actor: Components['actor']; vehicle: Components['vehicle'] };
    startingItems: Record<'start.surface' | 'start.encounters', ItemInstance[]>;
    grants: Record<string, string[]>;
    h07Reward: ItemInstance;
    battleLoot: Array<{ templateId: string | null; until: number }>;
    partyMembers: Record<PartyRole, {
        id: string; flag: string; maxHp: number; drivingTalent: number; footTalent: number; levelBehind: number;
    }>;
    workshopServices: Record<WorkshopAction, { price: number }>;
    garageStock: Array<{id:string; name:string; unlockFlag:string; detail:string; price:number; vehicle:Components['vehicle']}>;
    garageVehicles: Record<'purchase' | 'rent', {
        name: string; engine: string; secondaryGun: string | null; sp: number; ammo: number;
    }>;
    townServices: {
        storage: TownServiceLocation & { limit: number };
        drink: PricedService;
        buyFurniture: PricedService;
        donate: PricedService & { limit: number };
        vending: PricedService & { itemId: string; prizeItemId: string; prizeChancePercent: number; fullBagRefund: number };
        retire: TownServiceLocation;
    };
}

export const chapterProgress = freeze(chapterProgressData);
