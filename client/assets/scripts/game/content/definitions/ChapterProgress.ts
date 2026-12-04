import type { Components } from '../../simulation/contracts/Contracts';
import { freeze } from '../../simulation/ecs/World';
import { chapterProgressData } from '../registries/chapter-progress.generated';

type ItemInstance = Components['inventory']['items'][number];

export interface ChapterProgressData {
    startingLoadout: { vehicleName: string; labHp: number; actor: Components['actor']; vehicle: Components['vehicle'] };
    startingItems: Record<'start.surface' | 'start.encounters', ItemInstance[]>;
    grants: Record<string, string[]>;
    h07Reward: ItemInstance;
    battleLoot: Array<{ templateId: string | null; until: number }>;
}

export const chapterProgress = freeze(chapterProgressData);
