import { SAVE_SCHEMA_VERSION } from '../simulation/contracts/Contracts';

export const chapterSaveSlots = [['mmw.cocos.v1','档案一'],['mmw.cocos.v1.slot2','档案二']] as const;
export type ChapterSaveSlot = typeof chapterSaveSlots[number][0];

export function playerName(value: string): string | undefined {
    const name = value.trim();
    return name && Array.from(name).length <= 8 && !/[\u0000-\u001f\u007f]/.test(name) ? name : undefined;
}

export function discardObsoleteChapterSaves(storage: Pick<Storage, 'getItem' | 'removeItem'>, slot: string): void {
    for (const key of [slot, `${slot}.backup`]) {
        try {
            const raw = storage.getItem(key);
            const version: unknown = raw === null ? undefined : JSON.parse(raw)?.schemaVersion;
            if (typeof version === 'number' && Number.isSafeInteger(version) && version >= 1 && version < SAVE_SCHEMA_VERSION)
                storage.removeItem(key);
        } catch {
            // Storage and damaged saves are reported by the normal save/load UI.
        }
    }
}
