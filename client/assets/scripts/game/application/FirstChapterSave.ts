import { SAVE_SCHEMA_VERSION } from '../simulation/contracts/Contracts';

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
