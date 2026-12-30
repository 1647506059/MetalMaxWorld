export const CORROSION_TURNS = 3;
export const PARALYSIS_TURNS = 2;

import type { ReadonlyData } from '../ecs/World';
import type { ProfessionXP } from './Contracts';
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
    rally?: number;
    stimulant?: number;
    smoke?: number;
    burn?: { damage: number; turns: number };
    /** Fire on this combatant's assigned vehicle, even while its driver is on foot. */
    vehicleBurn?: { damage: number; turns: number };
    /** The enemy actually performed a warning action on the last resolved turn. */
    telegraphed?: true;
    keeperCharging?: boolean;
    keeperCoreOpen?: boolean;
    /** The driver whose vehicle was marked by the anchor wind-up. */
    anchorTargetId?: string;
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
    levelsBeforeGain?: Record<string,number>;
    // Only completed actions earn practice. It is committed once on victory.
    practice?: Record<string,ProfessionXP>;
    loot: string[];
    // Excludes promotions when the party rows already show them.
    rewardSummary?: string;
    log: string[];
}
export type BattleWeapon = 'main' | 'secondary' | 'special' | 'personal';
export type BattleEquipmentAction =
    | { type: 'Equip'; action: 'equip'; instanceId: string }
    | { type: 'Equip'; action: 'unequip'; slot: PersonalEquipmentSlot };
export interface BattleDriverSwap {
    type: 'SwapDrivers';
    actorId: string;
    vehicleId: string;
    otherId: string;
    otherVehicleId: string;
    round: number;
}
/** Vehicle orders name the driver at selection time. Resolve that seat once both drivers have moved. */
export function driverAfterSwap(id: string, swap?: Readonly<BattleDriverSwap>): string {
    if (!swap) return id;
    return id === swap.actorId ? swap.otherId : id === swap.otherId ? swap.actorId : id;
}

export type BattleTurnAction = (
    | BattleDriverSwap
    | { type: 'Attack'; targetId: string; weapon: BattleWeapon; shellId?: string }
    | { type: 'ChangeTravelMode'; mode: 'walk' | 'drive' }
    | { type: 'Defend' }
    | { type: 'Skill'; skill: 'protect' }
    // Same addressing as vehicle supplies. Keep older untargeted orders playable.
    | { type: 'Skill'; skill: 'repair'; targetId?: string }
    // Omit targetId for self-use. Vehicle supplies use the recipient driver's unit ID.
    | { type: 'Item'; itemId: string; targetId?: string }
    | { type: 'UseOffensiveItem'; itemId: string; targetId: string }
    | { type: 'Flee' }) & { actorId?: string };
export type BattleAction = BattleTurnAction | (BattleEquipmentAction & { actorId?: string })
    | { type: 'UndoOrder'; actorId: string; previousId: string; round: number };

/** Only a queued order can be taken back. A fallen or paralysed ally has no entry. */
export function lastQueuedMember(battle: ReadonlyData<BattleState>): string | undefined {
    const { partyIds, queuedActions, activeMemberId } = battle;
    if (battle.phase !== 'command' || !partyIds || !queuedActions || !activeMemberId) return;
    for (let i = partyIds.indexOf(activeMemberId) - 1; i >= 0; i--) {
        if (queuedActions[partyIds[i]]) return partyIds[i];
    }
    return;
}
