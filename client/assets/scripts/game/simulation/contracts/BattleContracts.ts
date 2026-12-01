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
}
export interface BattleState {
    id: string;
    mapId: string;
    source: 'random' | 'visible';
    sourceObjectId: string | null;
    backgroundKey: string;
    round: number;
    phase: 'command' | 'result';
    outcome: 'victory' | 'defeat' | 'fled' | null;
    gold: number;
    experience: number;
    loot: string[];
    log: string[];
}
export type BattleWeapon = 'main' | 'secondary' | 'special' | 'personal';
export type BattleAction =
    | { type: 'Attack'; targetId: string; weapon: BattleWeapon }
    | { type: 'ChangeTravelMode'; mode: 'walk' | 'drive' }
    | { type: 'Defend' }
    | { type: 'Item'; itemId: 'heal' | 'repair' }
    | { type: 'Flee' };
