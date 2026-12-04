import { enemies } from '../content/definitions/BattleDefinition';
import type { MapRegistry } from '../content/definitions/MapDefinition';
import type { FieldEntityState, Snapshot } from './contracts/Contracts';

type FieldProgress = Pick<Snapshot, 'fieldEntityStates'>;

export function updateFieldEntity(state: FieldProgress, mapId: string, id: string,
    change: (previous: FieldEntityState) => FieldEntityState): void {
    const all = state.fieldEntityStates ?? (state.fieldEntityStates = Object.create(null));
    const map = all[mapId] ?? (all[mapId] = Object.create(null));
    const previous = Object.prototype.hasOwnProperty.call(map, id) ? map[id] : {};
    Object.defineProperty(map, id, { value: change(previous), enumerable: true, configurable: true, writable: true });
}

export function validateFieldEntities(maps: MapRegistry, fieldEntities: Snapshot['fieldEntityStates']): void {
    if (fieldEntities === undefined) return;
    if (!isRecord(fieldEntities)) throw new Error('Invalid field entity state');
    for (const [mapId, entries] of Object.entries(fieldEntities)) {
        if (!Object.prototype.hasOwnProperty.call(maps, mapId) || !isRecord(entries)) throw new Error('Invalid field entity map');
        for (const [id, entry] of Object.entries(entries)) {
            if (!id || !isRecord(entry)) throw new Error('Invalid field entity state');
            for (const value of [entry.interactions, entry.encounters, entry.victories]) {
                if (value !== undefined && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0))
                    throw new Error('Invalid field entity counter');
            }
            if (entry.lastOutcome !== undefined && entry.lastOutcome !== 'victory' && entry.lastOutcome !== 'defeat' && entry.lastOutcome !== 'fled')
                throw new Error('Invalid field encounter outcome');
            if (entry.survivors !== undefined && (!id.startsWith('wild:') || !Array.isArray(entry.survivors) ||
                !entry.survivors.length || !entry.survivors.every(unit => unit && typeof unit.definitionId === 'string' &&
                    Object.prototype.hasOwnProperty.call(enemies, unit.definitionId) && Number.isSafeInteger(unit.hp) &&
                    unit.hp > 0 && unit.hp <= enemies[unit.definitionId].hp)))
                throw new Error('Invalid surviving wild encounter');
        }
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
