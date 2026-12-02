import type { Facing, Point, Spawn, TravelMode } from '../../content/definitions/MapDefinition';
import type { EntityData, ReadonlyData } from '../ecs/World';
import type { BattleAction, BattleState, BattleUnit } from './BattleContracts';

export const HERO = 'actor.protagonist';
export const TANK = 'vehicle.first';
export const INVENTORY = 'inventory.party';
/** x/y identify the occupied cell. Offsets record a position between cell centres, in tiles. */
export interface Position extends Spawn { mapId: string; offsetX?: number; offsetY?: number; }
export type EquipmentSlot = 'weapon' | 'armor' | 'mainGun' | 'secondaryGun' | 'engine' | 'control' | 'special';
export type ChapterCommand =
    | { type: 'Equipment'; action: 'install20mm' | 'remove20mm' }
    | { type: 'Equipment'; action: 'equip'; instanceId: string }
    | { type: 'Equipment'; action: 'unequip'; slot: EquipmentSlot }
    | { type: 'Equipment'; action: 'name'; name: string }
    | { type: 'Shop'; objectId: string; offerId: string }
    | { type: 'UseSupply'; itemId: 'heal' | 'repair' | 'shells' };
export interface Components {
    identity: { persistentId: string; kind: 'actor' | 'vehicle' | 'inventory' | 'enemy'; templateId: string };
    position: Position;
    actor: { hp: number; maxHp: number; level: number; drivingTalent: number; footTalent: number; experience?: number; weapon?: string | null; armor?: string | null };
    battleUnit: BattleUnit;
    vehicle: { sp: number; maxSp: number; mainGun: string; secondaryGun: string | null; special: string | null; chassis: string; engine: string; control: string; ammo: number; specialAmmo?: number; name?: string; wear?: number; armorUpgrade?: number };
    inventory: { items: Array<{ instanceId: string; templateId: string }>; money: number; equippedIds?: Partial<Record<EquipmentSlot, string>>; campPurchases?: Record<string, number> };
    driver: { actorId: string; vehicleId: string; mode: TravelMode };
}
export interface MapSession {
    mapId: string;
    movedDistance: number;
    encounterDistance: number;
    safeDistance: number;
    travelRemainder?: number;
}
export interface TransitionRequest {
    id: number;
    portalId: string;
    sourceMapId: string;
    targetMapId: string;
    targetSpawnId: string;
    returnPoint: Position;
}
export interface Snapshot {
    schemaVersion: 1;
    contentVersion: string;
    tick: number;
    commandSequence: number;
    eventSequence: number;
    transitionSequence: number;
    ecs: { nextEntity: number; entities: EntityData<Components>[] };
    map: MapSession;
    flags: Record<string, boolean>;
    returnPoints: Record<string, Position>;
    random: { encounter: number; battle: number; loot: number };
    pending: TransitionRequest | null;
    committedBattleIds: string[];
    rewards: Record<string, 'pending' | 'claimed'>;
    mapChanges: Record<string, { resolvedIds: string[] }>;
    battle: BattleState | null;
    battleSequence: number;
}
export type PlayerCommand =
    | ChapterCommand
    | { type: 'Move'; direction: Facing }
    | { type: 'Face'; direction: Facing }
    | { type: 'Step'; direction: Facing; distance: number }
    | { type: 'Wait' }
    | { type: 'ChangeTravelMode'; mode: TravelMode }
    | { type: 'Interact'; objectId: string }
    | { type: 'BattleAction'; battleId: string; action: BattleAction }
    | { type: 'FinishBattle'; battleId: string };
export type Command = PlayerCommand
    | { type: 'CommitTransition'; transitionId: number }
    | { type: 'AbortTransition'; transitionId: number };
export interface DomainEvent {
    sequence: number;
    tick: number;
    type: 'Moved' | 'PositionAdvanced' | 'Blocked' | 'TravelModeChanged' | 'Story' | 'Interaction' | 'TransitionRequested' | 'TransitionCommitted' | 'TransitionAborted' | 'BattleStarted' | 'BattleActionResolved' | 'BattleTurn' | 'BattleSettled' | 'BattleFinished' | 'Rested';
    data: Record<string, string | number | boolean>;
}
export interface CommandResult {
    ok: boolean;
    error?: string;
    events: ReadonlyData<DomainEvent[]>;
    snapshot: ReadonlyData<Snapshot>;
}
export const DIRECTIONS: Record<Facing, Point> = {
    north: { x: 0, y: -1 }, east: { x: 1, y: 0 }, south: { x: 0, y: 1 }, west: { x: -1, y: 0 },
};
