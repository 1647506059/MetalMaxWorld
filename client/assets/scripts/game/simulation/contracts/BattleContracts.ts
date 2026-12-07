export const CORROSION_TURNS = 3;
export const PARALYSIS_TURNS = 2;

import type { PersonalEquipmentSlot } from './Contracts';

export interface BattleUnit {
    battleId: string;
    unitId: string;
    side: 'party' | 'enemy';
    definitionId: string;
    name: string;
    hp: number;
    maxHp: number;
    attack: number;
    defense: number;
    speed: number;
    guarding: boolean;
    disrupted?: boolean;
    sleepActions?: number;
    paralysisTurns?: number;
}
export interface BattleState {
    id: string;
    mapId: string;
    source: 'random' | 'visible';
    sourceObjectId: string | null;
    fieldEntityId?: string;
    bountyId?: string;
    partyIds?: string[];
    activeMemberId?: string;
    queuedActions?: Record<string, BattleTurnAction>;
    backgroundKey: string;
    heroName?: string;
    round: number;
    phase: 'command' | 'result';
    outcome: 'victory' | 'defeat' | 'fled' | null;
    gold: number;
    experience: number;
    loot: string[];
    log: string[];
}
export type BattleWeapon = 'main' | 'secondary' | 'special' | 'personal';
export type BattleEquipmentAction =
    | { type: 'Equip'; action: 'equip'; instanceId: string }
    | { type: 'Equip'; action: 'unequip'; slot: PersonalEquipmentSlot };
export type BattleTurnAction = (
    | { type: 'Attack'; targetId: string; weapon: BattleWeapon; shellId?: string }
    | { type: 'ChangeTravelMode'; mode: 'walk' | 'drive' }
    | { type: 'Defend' }
    | { type: 'Item'; itemId: string }
    | { type: 'Flee' }) & { actorId?: string };
export type BattleAction = BattleTurnAction | (BattleEquipmentAction & { actorId?: string });
