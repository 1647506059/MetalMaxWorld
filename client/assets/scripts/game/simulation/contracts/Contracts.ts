import type { Facing, Point, Spawn, TravelMode } from '../../content/definitions/MapDefinition';
import type { EntityData, ReadonlyData } from '../ecs/World';
import type { BattleAction, BattleState, BattleUnit } from './BattleContracts';
import type { ExpeditionCommand } from '../systems/ExpeditionSystem';
import type { FieldBountyCommand } from '../systems/FieldBountySystem';
import type { TownLifeCommand, TownLifeState } from '../systems/TownLifeSystem';
import type { PartyCommand } from '../systems/PartySystem';

export const HERO = 'actor.protagonist';
export const TANK = 'vehicle.first';
export const INVENTORY = 'inventory.party';
export const vehicleCamouflageDuration = 64;
/** x/y identify the occupied cell. Offsets record a position between cell centres, in tiles. */
export interface Position extends Spawn { mapId: string; offsetX?: number; offsetY?: number; }
export const personalEquipmentSlots = ['weapon', 'armor', 'head', 'arms', 'legs', 'protector'] as const;
export type PersonalEquipmentSlot = typeof personalEquipmentSlots[number];
export type EquipmentSlot = PersonalEquipmentSlot | Exclude<VehiclePartSlot, 'chassis'>;
export function isPersonalSlot(slot: string): slot is PersonalEquipmentSlot {
    return personalEquipmentSlots.some(candidate => candidate === slot);
}
export type PartyRole = 'mechanic' | 'fighter';
export type ProfessionSkill = 'driving' | 'repair' | 'combat';
export type ProfessionXP = Record<ProfessionSkill, number>;
export interface PartyMember {
    role: PartyRole; name: string; home: Position; recovery?: 'down' | 'carried';
    /** Last assignment for group boarding only. Walking never reserves a car. */
    lastVehicleId?: string;
    mounts?: Partial<Record<PersonalEquipmentSlot,string>>;
}
export type VehiclePartSlot = 'chassis' | 'engine' | 'control' | 'mainGun' | 'secondaryGun' | 'special';
export type VehicleWeaponSlot = Extract<VehiclePartSlot, 'mainGun' | 'secondaryGun' | 'special'>;
export type VehiclePartCondition = 'damaged' | 'broken';
export type VehicleDeposit = 'item.fc.dc' | 'item.fc.dd';
export interface ArmorChange { vehicleId: string; fromSp: number; toSp: number; }
export type ChapterCommand =
    | { type: 'Equipment'; action: 'install20mm' | 'remove20mm' }
    | { type: 'Equipment'; action: 'equip'; instanceId: string; vehicleId?: string; armorChange?: ArmorChange }
    | { type: 'Equipment'; action: 'unequip'; slot: EquipmentSlot }
    | { type: 'Equipment'; action: 'name'; name: string; vehicleId?: string }
    | { type: 'Equipment'; action: 'unloadArmor'; armorChange?: ArmorChange }
    | { type: 'Equipment'; action: 'wash' }
    | { type: 'Shop'; objectId: string; offerId: string; recipientId?: string; quantity?: number; equipNow?: boolean; armorChange?: ArmorChange }
    | { type: 'UseSupply'; itemId: string };
export interface Components {
    identity: { persistentId: string; kind: 'actor' | 'vehicle' | 'inventory' | 'enemy'; templateId: string };
    position: Position;
    actor: { hp: number; maxHp: number; level: number; drivingTalent: number; footTalent: number; experience?: number; proficiency?: ProfessionXP; weapon?: string | null; armor?: string | null;
        head?: string | null; arms?: string | null; legs?: string | null; protector?: string | null; protectorWear?: number; corrosion?: number };
    partyMember: PartyMember;
    battleUnit: BattleUnit;
    battleCrew: {
        vehicleEntity: number;
        inventoryEntity: number;
        enemiesByUnitId: Record<string, number>;
        checkpoint?: Pick<Components, 'actor' | 'vehicle' | 'inventory'>;
    };
    battleEnemy: true;
    vehicle: { sp: number; maxSp: number; mainGun: string; secondaryGun: string | null; special: string | null; chassis: string; engine: string; control: string; ammo: number; specialAmmo?: number; loadedShells?: Record<string, number>; name?: string; wear?: number; armorUpgrade?: number;
        partDamage?: Partial<Record<VehiclePartSlot, VehiclePartCondition>>; engineUpgrade?: number; shellCapacityUpgrade?: number; corrosion?: number;
        camouflageSteps?: number; deposit?: VehicleDeposit;
        mountSlots?: ReadonlyArray<VehicleWeaponSlot>; mountUpgrades?: ReadonlyArray<VehicleWeaponSlot>;
        rental?: true; storedMounts?: Partial<Record<Exclude<VehiclePartSlot, 'chassis'>, string>> };
    inventory: { items: Array<{ instanceId: string; templateId: string; ownerId?: string; engineUpgrade?: number; mainAmmo?: number; specialAmmo?: number }>; money: number; equippedIds?: Partial<Record<EquipmentSlot, string>>; campPurchases?: Record<string, number> };
    driver: { actorId: string; vehicleId: string; mode: TravelMode; towedVehicleId?: string };
}
export interface MapSession {
    mapId: string;
    movedDistance: number;
    encounterDistance: number;
    safeDistance: number;
    travelRemainder?: number;
    wardEscort?: {x:number; y:number};
}
export interface TransitionRequest {
    id: number;
    portalId: string;
    sourceMapId: string;
    targetMapId: string;
    targetSpawnId: string;
    returnPoint: Position;
}
export const SAVE_SCHEMA_VERSION = 2;

export interface FieldEntityState {
    interactions?: number;
    encounters?: number;
    victories?: number;
    lastOutcome?: 'victory' | 'defeat' | 'fled';
    survivors?: Array<{ definitionId: string; hp: number }>;
}

export interface Snapshot {
    schemaVersion: typeof SAVE_SCHEMA_VERSION;
    contentVersion: string;
    tick: number;
    commandSequence: number;
    eventSequence: number;
    transitionSequence: number;
    ecs: { nextEntity: number; entities: EntityData<Components>[] };
    map: MapSession;
    flags: Record<string, boolean>;
    heroName?: string;
    returnPoints: Record<string, Position & {travelMode?: TravelMode}>;
    selectedTransfer?: { sourceMapId: string; targetMapId: string };
    random: { encounter: number; battle: number; loot: number };
    pending: TransitionRequest | null;
    committedBattleIds: string[];
    rewards: Record<string, 'pending' | 'claimed'>;
    mapChanges: Record<string, { resolvedIds: string[] }>;
    fieldEntityStates?: Record<string, Record<string, FieldEntityState>>;
    battle: BattleState | null;
    battleSequence: number;
    townLife?: TownLifeState;
}
export type PlayerCommand =
    | ChapterCommand
    | ExpeditionCommand
    | FieldBountyCommand
    | TownLifeCommand
    | PartyCommand
    | { type: 'Move'; direction: Facing; ferryFare?: number }
    | { type: 'Face'; direction: Facing }
    | { type: 'Step'; direction: Facing; distance: number; ferryFare?: number }
    | { type: 'Wait' }
    | { type: 'ChangeTravelMode'; mode: TravelMode }
    | { type: 'Interact'; objectId: string; action?: HunterOfficeAction | ChapterStoryAction }
    | { type: 'BattleAction'; battleId: string; action: BattleAction }
    | { type: 'FinishBattle'; battleId: string };
export type Command = PlayerCommand
    | { type: 'CommitTransition'; transitionId: number }
    | { type: 'AbortTransition'; transitionId: number };
export type HunterOfficeAction = 'notice' | 'reward' | 'report';
export type ChapterStoryAction = 'familyTest' | 'familyReport' | 'searchRecycler' | 'searchBar' | 'searchReview'
    | 'experimentGuild' | 'experimentReview' | 'repairPump' | 'startRescue' | 'finishRescue' | 'hangBell' | 'northRelay'
    | 'liftPeople' | 'liftMedicine' | 'cutSignal' | 'wakeWei' | 'returnPage' | 'freeCrew'
    | 'takeLine' | 'takeTuner' | 'takeCylinder' | 'takeSample' | 'packBlue' | 'packGrey'
    | 'openWard' | 'reserveMedicine' | 'callDrivers' | 'haltLine' | 'startRelay' | 'resumeRelay';
export type InteractionLine =
    | { kind: 'speech'; speakerId: string; speakerName: string; portraitKey: string; text: string; bountyId?: string }
    | { kind: 'inspect'; imageKey: string; objectName: string; text: string }
    | { kind: 'narration'; text: string };
export interface InteractionPresentation {
    mapId: string;
    objectId: string;
    lines: readonly InteractionLine[];
}
export interface InteractionTopic {
    label: string;
    text: string;
    presentation: InteractionPresentation;
}
export interface LiftTravelData extends Record<string, string | number | boolean> {
    id: string;
    mapId: string;
    direction: 'up' | 'down';
    revealsUpper: boolean;
    approachX: number;
    approachY: number;
    fromX: number;
    fromY: number;
    fromFacing: Facing;
    entryX: number;
    entryY: number;
    exitX: number;
    exitY: number;
    toX: number;
    toY: number;
    toFacing: Facing;
    text: string;
}
export interface DomainEvent {
    sequence: number;
    tick: number;
    type: 'Moved' | 'PositionAdvanced' | 'Blocked' | 'TravelModeChanged' | 'Story' | 'Interaction' | 'LiftTravel' | 'TransitionRequested' | 'TransitionCommitted' | 'TransitionAborted' | 'BattleStarted' | 'BattleActionResolved' | 'BattleEquipmentChanged' | 'BattleTurn' | 'BattleSettled' | 'BattleFinished' | 'Rested';
    data: Record<string, string | number | boolean>;
    presentation?: InteractionPresentation;
}
export interface CommandResult {
    ferryQuote?: { fare: number; balance: number; mode: TravelMode; destination: string };
    ok: boolean;
    error?: string;
    retry?: 'world-chunk-loading';
    events: ReadonlyData<DomainEvent[]>;
    snapshot: ReadonlyData<Snapshot>;
}
export const DIRECTIONS: Record<Facing, Point> = {
    north: { x: 0, y: -1 }, east: { x: 1, y: 0 }, south: { x: 0, y: 1 }, west: { x: -1, y: 0 },
};
