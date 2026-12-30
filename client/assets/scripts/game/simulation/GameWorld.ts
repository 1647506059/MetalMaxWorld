import { campTraderFlags } from './HunterStart';
import { ferryFare, movementBarrier, passable, portalAt } from '../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, MapRegistry, TravelMode } from '../content/definitions/MapDefinition';
import { restoredProficiency, startingProficiency } from './ActorProgression';
import { chapterProgress } from '../content/definitions/ChapterProgress';
import { MapEntities } from './ecs/MapEntities';
import type { ActiveMapEntities, NearbyObject } from './ecs/MapEntities';
import { requireEntity } from './ecs/EntityQueries';
import { copy, freeze, World } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { Random } from './random/Random';
import { DIRECTIONS, HERO, INVENTORY, SAVE_SCHEMA_VERSION, TANK, vehicleCamouflageDuration } from './contracts/Contracts';
import type { Command, CommandResult, Components, DomainEvent, Position, Snapshot } from './contracts/Contracts';
import { BATTLE_RESCUE_PORTAL, battleRecoveryDestination, battleRescueMap, completeBattle, requestBattleRescue } from './systems/BattleRecoverySystem';
import { applyBattleLoadout, prepareBattleLoadout, resolveTurn, validateAction } from './systems/BattleSystem';
import type { Emit } from './systems/BattleSystem';
import { recordCollectedPickup, settleSouthRoadBattle } from './systems/ChapterSystem';
import { afterTravel, interact, prepareInteraction, resolveTransition, transferRouteId } from './systems/ExplorationSystem';
import { applyService, prepareService } from './systems/PartyServiceSystem';
import { applyTravel, isTravelCommand, prepareTravel, travelMode, travelPosition } from './systems/TravelSystem';
import type { TravelPlan } from './systems/TravelSystem';
import { chapterObjectLabel } from './ChapterDialogue';
import { validGold, validateEquipmentSave } from './ChapterServices';
import { applyExpedition, GARAGE_RENTAL, GARAGE_SECOND, prepareExpedition, resolveVehicleSite } from './systems/ExpeditionSystem';
import { applyFieldBounty, prepareFieldBounty, settleFieldBounty } from './systems/FieldBountySystem';
import { applyTownLife, notifyGoldGoal, prepareTownLife, recordAdventureBattle, reliefTarget, validateTownLifeSave } from './systems/TownLifeSystem';
import { isVehicleDeposit, recovered20mm, vehicleLoad } from './systems/VehicleSystem';
import { applyParty, capturePartyTrail, companionIds, finishPartyBattle, followParty, partyTravelChoices, prepareParty, restoreDismountedCrew, validateParty } from './systems/PartySystem';
import { isVehicleCargo } from './InventoryOwnership';
import { updateFieldEntity, validateFieldEntities } from './FieldEntityState';
import { prepareWorldWindow, WorldChunksUnavailable } from './WorldStreaming';
import type { LoadedWorldWindow, WorldChunkCache, WorldTiles } from './WorldStreaming';

/** Persistent authority. Only dispatch and its ordered systems can change gameplay state. */
export class GameWorld {
    private ecs: World<Components>;
    private readonly mapEntities: MapEntities;
    private worldWindow: LoadedWorldWindow | null = null;
    private fieldView?: { source: ReadonlyData<ActiveMapEntities>; objects: ReadonlyData<MapObject[]> };
    private state: Omit<Snapshot, 'ecs'>;
    readonly systemOrder = Object.freeze(['command', 'movement', 'story', 'portal', 'visible-encounter', 'random-encounter', 'battle-turn', 'settlement', 'structural-flush']);

    constructor(private readonly maps: MapRegistry, seed = 0x524f31, private readonly chunkCache?: WorldChunkCache) {
        this.maps = freeze(copy(maps)) as MapRegistry;
        if (!maps.r01_world?.spawns.from_factory) throw new Error('Missing factory spawn');
        if (chunkCache) {
            const { manifest } = chunkCache;
            const world = maps[manifest.worldId];
            if (!world || world.chunkSize !== manifest.size || world.tileSize !== manifest.tileSize || !manifest.chunks)
                throw new Error('World chunk manifest does not match map content');
        }
        this.mapEntities = new MapEntities(this.maps, Object.values(this.maps).filter(map => map.chunkSize).map(map => map.id));
        const lab = maps.r01_lab, map = lab || maps.r01_world;
        const position: Position = { ...(lab ? lab.spawns.awakening : map.spawns.from_factory), mapId: map.id };
        const tankPosition = lab ? { ...lab.spawns.tank, mapId: lab.id } : position;
        const { startingLoadout, startingItems } = chapterProgress;
        this.ecs = new World<Components>();
        this.ecs.create({
            identity: { persistentId: HERO, kind: 'actor', templateId: 'actor.repairers_son' }, position,
            actor: { ...startingLoadout.actor, proficiency:startingProficiency(), hp: lab ? startingLoadout.labHp : startingLoadout.actor.hp },
            driver: { actorId: HERO, vehicleId: TANK, mode: lab ? 'walk' : 'drive' },
        });
        this.ecs.create({
            identity: { persistentId: TANK, kind: 'vehicle', templateId: 'vehicle.reclaimed_tank' }, position: tankPosition,
            vehicle: { ...startingLoadout.vehicle },
        });
        this.ecs.create({
            identity: { persistentId: INVENTORY, kind: 'inventory', templateId: 'inventory.party' },
            inventory: { items: [
                ...(lab ? [] : startingItems['start.surface']),
                ...(map.encounterRules ? startingItems['start.encounters'] : []),
            ], money: 0 },
        });
        this.ecs.flush();
        this.state = {
            schemaVersion: SAVE_SCHEMA_VERSION, contentVersion: map.contentVersion, tick: 0, commandSequence: 0, eventSequence: 0, transitionSequence: 0,
            map: { mapId: map.id, movedDistance: 0, encounterDistance: 0, safeDistance: 0 },
            flags: { ...campTraderFlags(maps,seed), ...(lab ? { R01_WAKE: true } : {}) }, returnPoints: {}, pending: null,
            random: { encounter: new Random(seed).save(), battle: new Random((seed ^ 0xabc123) >>> 0).save(), loot: new Random((seed ^ 0xdef456) >>> 0).save() },
            committedBattleIds: [], rewards: {}, mapChanges: {}, battle: null, battleSequence: 0,
        };
        this.initializeField(position);
    }
    private prepareWindow(position: Position): LoadedWorldWindow | null {
        return this.chunkCache ? prepareWorldWindow(this.chunkCache, this.worldWindow, position) : null;
    }
    private focusField(position = travelPosition(this.ecs, HERO), prepared = this.prepareWindow(position)): void {
        const physical = position.mapId === this.chunkCache?.manifest.worldId;
        this.mapEntities.reconcile(position.mapId, position, this.state, physical ? prepared?.chunks ?? [] : undefined);
        this.worldWindow = prepared;
    }
    private initializeField(position = travelPosition(this.ecs, HERO)): void {
        try { this.focusField(position); }
        catch (error) {
            if (!(error instanceof WorldChunksUnavailable)) throw error;
            this.focusField(position, null);
        }
    }
    activateWorldWindow(): void { this.focusField(); }
    deactivateWorldWindow(): void {
        if (this.worldWindow) this.focusField(travelPosition(this.ecs, HERO), null);
        this.fieldView = undefined;
    }
    private destination(command: Command, travel?: TravelPlan): Position | undefined {
        if (travel?.kind === 'move' && travel.travelled > 0) return travel.to;
        if (travel?.kind === 'mode') return travel.position;
        const { pending, battle, map } = this.state;
        if (command.type === 'CommitTransition' && pending && command.transitionId === pending.id) {
            const target = this.maps[pending.targetMapId];
            return { ...target.spawns[pending.targetSpawnId], mapId: target.id };
        }
        if (command.type === 'AbortTransition' && pending && command.transitionId === pending.id) return pending.returnPoint;
        if (command.type === 'FinishBattle' && battle?.id === command.battleId && battle.phase === 'result'
            && !battleRescueMap(this.state, this.maps))
            return battleRecoveryDestination(this.ecs, this.state, this.maps[map.mapId]);
    }
    /** Predict a physical window without advancing the command or exposing off-chunk entities. */
    chunkDestination(command: Command): Position | undefined {
        const cache = this.chunkCache;
        if (!cache) return;
        const map = this.maps[this.state.map.mapId];
        let travel: TravelPlan | undefined;
        if (isTravelCommand(command) && !this.state.pending && !this.state.battle) {
            if (!this.worldWindow && map.id === cache.manifest.worldId) return travelPosition(this.ecs, HERO);
            const result = prepareTravel(this.ecs, HERO, map, this.state.flags, command, this.worldWindow?.grid);
            if ('error' in result) return;
            travel = result;
        }
        if (!this.state.pending && !this.state.battle && command.type==='Party'
            && (command.action==='formation' || command.action==='swapDrivers')) {
            const plan=prepareParty(this.ecs,this.state,map,command,undefined,this.worldWindow?.grid);
            if ('lead' in plan) travel=plan.lead;
        }
        const position = this.destination(command, travel);
        if (position?.mapId === cache.manifest.worldId) return position;
    }
    partyTravelChoices() {
        return partyTravelChoices(this.ecs,this.state,this.maps[this.state.map.mapId],this.worldWindow?.grid);
    }
    worldTiles(): Readonly<WorldTiles> | null { return this.worldWindow?.tiles ?? null; }
    fieldObjects(): ReadonlyData<MapObject[]> {
        const map = this.maps[this.state.map.mapId];
        const field = this.mapEntities.active(map.id);
        if (!field) {
            this.fieldView = undefined;
            const resolved = this.state.mapChanges[map.id]?.resolvedIds;
            return resolved?.length ? map.objects.filter(o=>!resolved.includes(o.id)) : map.objects;
        }
        if (this.fieldView?.source !== field) {
            this.fieldView = { source: field, objects: freeze(field.entities
                .filter(({ status }) => status.unlocked && !status.resolved && !status.concealed)
                .map(({ definition }) => definition)) };
        }
        return this.fieldView.objects;
    }
    fieldChunkKeys(): readonly string[] {
        return this.mapEntities.active(this.state.map.mapId)?.chunkKeys ?? [];
    }
    snapshot(): ReadonlyData<Snapshot> { return freeze({ ...copy(this.state), ecs: this.ecs.snapshot() }); }
    nearbyObjects(): ReadonlyData<NearbyObject[]> {
        const map = this.maps[this.state.map.mapId], position = travelPosition(this.ecs, HERO), direction = DIRECTIONS[position.facing];
        const distance = (object: MapObject, x: number, y: number) =>
            Math.max(object.x - x, 0, x - object.x - object.width + 1) +
            Math.max(object.y - y, 0, y - object.y - object.height + 1);
        const footprint = travelMode(this.ecs,HERO) === 'drive' ? map.vehicleFootprint || 1 : 1;
        const objects = this.mapEntities.interactionsNear(map.id,position,footprint).filter(object => {
            if (object.buried && this.state.flags[object.id]) return false;
            const status = this.mapEntities.status(map.id, object.id);
            return status?.unlocked && !status.resolved && !status.concealed;
        });
        objects.sort((a, b) => distance(a, position.x + direction.x, position.y + direction.y) -
            distance(b, position.x + direction.x, position.y + direction.y) ||
            distance(a, position.x, position.y) - distance(b, position.x, position.y));
        return freeze(objects.map(object => ({
            id: object.id, label: chapterObjectLabel(this.state.flags, object), x: object.x, y: object.y,
        })));
    }
    dispatch(sequence: number, command: Command): CommandResult {
        const events: DomainEvent[] = [];
        const reject = (error: string, retry?: 'world-chunk-loading'): CommandResult => (
            { ok: false, error, ...(retry ? { retry } : {}), events: freeze(events), snapshot: this.snapshot() }
        );
        const rejectWindow = (error: unknown): CommandResult => error instanceof WorldChunksUnavailable
            ? reject(error.message, 'world-chunk-loading')
            : reject('区域数据加载失败：' + (error instanceof Error ? error.message : String(error)));
        if (sequence !== this.state.commandSequence + 1) return reject('Command sequence must be consecutive');
        if (!command || !['Move', 'Face', 'Step', 'Wait', 'ChangeTravelMode', 'Interact', 'CommitTransition', 'AbortTransition', 'BattleAction', 'FinishBattle', 'Equipment', 'UseSupply', 'Shop', 'Expedition', 'TownLife', 'FieldBounty', 'Party'].includes(command.type)) return reject('Unknown command');
        const combat = command.type === 'BattleAction' || command.type === 'FinishBattle';
        const internal = command.type === 'CommitTransition' || command.type === 'AbortTransition';
        const rescue = internal && this.state.pending?.portalId === BATTLE_RESCUE_PORTAL ? this.state.pending : undefined;
        if (this.state.battle && !combat && !rescue) return reject('Finish the active battle before exploration');
        if (combat) {
            if (!this.state.battle || this.state.battle.id !== command.battleId) return reject('Stale battle command');
            if (command.type === 'BattleAction') {
                const error = validateAction(this.ecs, this.state, command.action); if (error) return reject(error);
            } else if (this.state.battle.phase !== 'result') return reject('Battle is not settled');
        }
        if (this.state.pending && !internal) return reject('Scene transition in progress');
        if (internal && this.state.pending?.id !== command.transitionId) return reject('Stale transition');
        const map = this.maps[this.state.map.mapId];
        if (!this.worldWindow && map.id === this.chunkCache?.manifest.worldId) {
            try { this.activateWorldWindow(); } catch (error) { return rejectWindow(error); }
        }
        let travel: TravelPlan | undefined;
        let service: Exclude<ReturnType<typeof prepareService>, { error: string }> | undefined;
        let battleLoadout: Exclude<ReturnType<typeof prepareBattleLoadout>, { error: string }> | undefined;
        let interaction: MapObject | undefined;
        let expedition: Exclude<ReturnType<typeof prepareExpedition>, { error: string }> | undefined;
        let townLife: Exclude<ReturnType<typeof prepareTownLife>, { error: string }> | undefined;
        let fieldBounty: Exclude<ReturnType<typeof prepareFieldBounty>, string> | undefined;
        let party: Exclude<ReturnType<typeof prepareParty>, {error:string}> | undefined;
        const serviceCommand = command.type === 'Equipment' || command.type === 'UseSupply' || command.type === 'Shop' ? command : undefined;
        if (isTravelCommand(command)) {
            const result = prepareTravel(this.ecs, HERO, map, this.state.flags, command, this.worldWindow?.grid);
            if ('error' in result) return reject(result.error);
            if ((command.type==='Move' || command.type==='Step') && result.kind==='move') {
                if (result.portal?.fareKind==='ferry' && result.travelled>0 && !result.blocked) {
                    const fare=ferryFare(map.id,result.mode,this.state.flags);
                    const balance=this.ecs.get(requireEntity(this.ecs,INVENTORY,'inventory'),'inventory').money;
                    const destination=this.maps[result.portal.targetMapId].title;
                    if (command.ferryFare!==fare || balance<fare) {
                        return {...reject(balance<fare?'船费不足，可走东侧盐滩。':'请确认船票。'),
                            ferryQuote:{fare,balance,mode:result.mode,destination}};
                    }
                } else if (command.ferryFare!==undefined) return reject('渡口位置已变，请重新登船。');
            }
            travel = result;
        } else if (command.type === 'BattleAction' && command.action.type === 'Equip') {
            const result = prepareBattleLoadout(this.ecs, this.state, command.action);
            if ('error' in result) return reject(result.error);
            battleLoadout = result;
        } else if (serviceCommand) {
            const result = prepareService(this.ecs, this.state, map, this.mapEntities, serviceCommand, sequence,
                map.parentTownId ? this.maps[map.parentTownId] : undefined);
            if ('error' in result) return reject(result.error);
            service = result;
        } else if (command.type === 'Expedition') {
            const counter = 'objectId' in command ? this.mapEntities.object(map.id, command.objectId) : undefined;
            const result = prepareExpedition(this.ecs, this.state, map, this.maps, command, counter, this.worldWindow?.grid,
                command.action === 'scan' ? this.fieldObjects() : undefined);
            if ('error' in result) return reject(result.error);
            expedition = result;
        } else if (command.type === 'Party') {
            const object = 'objectId' in command ? this.mapEntities.object(map.id, command.objectId) : undefined;
            const result = prepareParty(this.ecs, this.state, map, command, object, this.worldWindow?.grid);
            if ('error' in result) return reject(result.error);
            party = result;
        } else if (command.type === 'FieldBounty') {
            const result = prepareFieldBounty(this.state,map,travelPosition(this.ecs,HERO),travelMode(this.ecs,HERO) === 'drive',
                this.mapEntities.object(map.id,command.objectId),command);
            if (typeof result === 'string') return reject(result);
            fieldBounty = result;
        } else if (command.type === 'TownLife') {
            const result = prepareTownLife(this.ecs, this.state, map, this.mapEntities.object(map.id, command.objectId), command);
            if ('error' in result) return reject(result.error);
            townLife = result;
        } else if (command.type === 'Interact') {
            const result = prepareInteraction(this.ecs, this.state, map, this.mapEntities, command.objectId, command.action);
            if (typeof result === 'string') return reject(result);
            interaction = result;
        }
        let preparedWindow: LoadedWorldWindow | null | undefined;
        if (this.chunkCache) {
            // Stage the target window before changing position or resolving a transition/battle.
            const position = this.destination(command, expedition?.action === 'board' ? expedition.travel
                : party && 'lead' in party ? party.lead : travel);
            try {
                if (position) preparedWindow = this.prepareWindow(position);
            } catch (error) { return rejectWindow(error); }
        }
        this.state.commandSequence = sequence;
        this.state.tick++;
        const emit: Emit = (type, data, presentation) => {
            events.push({ sequence: ++this.state.eventSequence, tick: this.state.tick, type, data, ...(presentation ? { presentation } : {}) });
        };
        // A normal grid step can be followed from the old position. Transfers, recovery
        // and changes to the roster need a fresh set of passable formation slots.
        const regroup = internal || command.type === 'BattleAction' || this.state.battle?.outcome === 'defeat'
            || (party && ['recruit','revive','carry'].includes(party.action));
        // Seating already has validated destinations. Redrawing a formation here moves parked
        // vehicles behind the leader, even when no one has taken a step.
        const seatChange = travel?.kind==='mode' || expedition?.action==='board'
            || party?.action==='assign' || party?.action==='formation' || party?.action==='swapDrivers';
        const trailOrigin = !regroup && !seatChange ? capturePartyTrail(this.ecs) : undefined;
        let followed = false;
        const passage = this.state.pending && map.portals.find(item => item.id === this.state.pending?.portalId);
        const walkingTransfer = this.state.pending?.portalId === transferRouteId || !!this.state.pending?.portalId.startsWith('camp.enter.');
        const field = { ecs: this.ecs, state: this.state, maps:this.maps, map, objects: this.mapEntities, emit };
        if (battleLoadout) {
            applyBattleLoadout(this.ecs, this.state, battleLoadout, emit);
        } else if (service) {
            applyService(this.ecs, this.state, service, emit);
        } else if (travel) {
            const advance = applyTravel(this.ecs, this.state.map, travel, emit);
            if (advance) {
                this.focusField(advance.to, preparedWindow);
                if (advance.entered && this.state.map.wardEscort && !advance.portal) {
                    const tail = this.ecs.query('partyMember','position')
                        .filter(e=>!this.ecs.get(e,'partyMember').recovery && this.ecs.get(e,'position').mapId===map.id);
                    const point = tail.length ? this.ecs.get(tail[tail.length-1],'position') : advance.from;
                    this.state.map.wardEscort={x:point.x,y:point.y};
                }
                // Resolve this cell for the entire party before it can trigger an encounter.
                if (trailOrigin && advance.entered && !advance.portal) {
                    followParty(this.ecs,map,this.state.flags,this.worldWindow?.grid,false,trailOrigin);
                    followed = true;
                }
                afterTravel(field, advance);
            }
        } else if (party) {
            applyParty(this.ecs, this.state, party, emit);
        } else if (expedition) {
            applyExpedition(this.ecs, this.state, expedition, emit);
        } else if (fieldBounty && command.type === 'FieldBounty') {
            applyFieldBounty(this.ecs, this.state, fieldBounty, command.action, emit);
        } else if (townLife) {
            applyTownLife(this.ecs, this.state, townLife, emit);
        } else if (interaction && command.type === 'Interact') {
            interact(field, interaction, !!this.maps.r01_world.encounterRules, command.action);
            if (map.chunkSize) updateFieldEntity(this.state, map.id, interaction.id,
                previous => ({ ...previous, interactions: (previous.interactions ?? 0) + 1 }));
        } else if (command.type === 'BattleAction' && command.action.type !== 'Equip') {
            resolveTurn(this.ecs, this.state, command.action, emit);
        } else if (command.type === 'FinishBattle') {
            const repairShop = battleRescueMap(this.state, this.maps);
            if (repairShop) requestBattleRescue(this.ecs, this.state, repairShop, emit);
            else this.settleBattle(map, emit);
        } else if (rescue) {
            this.state.pending = null;
            if (command.type === 'AbortTransition') {
                emit('TransitionAborted', { transitionId: rescue.id });
            } else {
                const target = this.maps[rescue.targetMapId];
                const point = { ...target.spawns[rescue.targetSpawnId], mapId: target.id };
                this.settleBattle(map, emit, point);
                this.state.map = { ...this.state.map, mapId: target.id, safeDistance: target.encounterRules?.graceSteps || 6, travelRemainder: 0 };
                emit('TransitionCommitted', { transitionId: rescue.id, mapId: target.id });
            }
        } else if (internal) {
            resolveTransition(this.ecs, this.state, this.maps, command, emit);
        }
        this.ecs.flush();
        if (this.state.flags.R01_HUNTER_START && this.state.flags.R01_FIRST_TANK && !this.state.flags.R01_HUNTER_BOARDED) {
            const driver = this.ecs.get(requireEntity(this.ecs, HERO, 'driver'), 'driver');
            if (driver.mode === 'drive' && driver.vehicleId === TANK) this.state.flags.R01_HUNTER_BOARDED = true;
        }
        notifyGoldGoal(this.ecs, this.state, emit);
        this.focusField(travelPosition(this.ecs, HERO), preparedWindow);
        const lodgingInteraction = interaction?.fieldAction === 'rest' || interaction?.id === 'facility.r01.father';
        const washed = command.type === 'Equipment' && command.action === 'wash';
        if (!followed && !seatChange && !this.state.battle && !this.state.pending && !lodgingInteraction && townLife?.action !== 'stay' && !washed)
            followParty(this.ecs,this.maps[this.state.map.mapId],this.state.flags,this.worldWindow?.grid,
                command.type==='CommitTransition' && (walkingTransfer || passage?.requiresMode==='walk'),trailOrigin);
        return { ok: true, events: freeze(events), snapshot: this.snapshot() };
    }

    private settleBattle(map: MapDefinition, emit: Emit, rescue?: Position): void {
        recordAdventureBattle(this.ecs, this.state, this.state.battle!);
        const bounty = settleFieldBounty(this.state);
        const road = settleSouthRoadBattle(this.state);
        finishPartyBattle(this.ecs, this.state, !!rescue);
        completeBattle(this.ecs, this.state, map, emit, rescue);
        if (bounty) emit('Interaction', { id: 'FieldBounty', text: bounty });
        if (road) emit('Interaction',{id:'SouthRoad',text:road});
    }

    static restore(maps: MapRegistry, input: unknown, chunkCache?: WorldChunkCache): GameWorld {
        const data = copy(input) as Snapshot;
        const {contentVersion: currentVersion, previousContentVersions} = maps.r01_world;
        const savedVersion = data?.contentVersion;
        const migrating = previousContentVersions?.includes(savedVersion) === true;
        if (!data || data.schemaVersion !== SAVE_SCHEMA_VERSION || (data.contentVersion !== currentVersion && !migrating)) throw new Error('Unsupported save schema/content version');
        if (data.pending !== null) throw new Error('Only stable exploration saves may be restored');
        if (data.battle !== null && data.battle !== undefined) throw new Error('Only stable exploration saves may be restored; battle is active');
        if (data.battleSequence === undefined) data.battleSequence = 0;
        if (data.battle === undefined) data.battle = null;
        for (const counter of [data.tick, data.commandSequence, data.eventSequence, data.transitionSequence, data.battleSequence, data.map?.movedDistance, data.map?.encounterDistance, data.map?.safeDistance, data.ecs?.nextEntity]) {
            if (!Number.isSafeInteger(counter) || counter < 0) throw new Error('Invalid save counter');
        }
        const escort=data.map.wardEscort;
        if (escort && (data.map.mapId!=='r08_ward' || !data.flags?.WARD_ESCORT || !data.flags.WARD_CLEAR ||
            data.flags.WARD_RESCUED || !maps.r08_ward || !passable(maps.r08_ward,escort,'walk')))
            throw new Error('Invalid ward escort');
        const remainder = data.map.travelRemainder;
        if (remainder !== undefined && (!Number.isFinite(remainder) || remainder < 0 || remainder >= 1)) throw new Error('Invalid travel remainder');
        for (const state of Object.values(data.random || {})) if (!Number.isInteger(state) || state < 1 || state > 0xffffffff) throw new Error('Invalid random state');
        if (!data.random?.encounter || !data.random.battle || !data.random.loot) throw new Error('Missing random streams');
        if (!data.flags || !data.returnPoints || !data.mapChanges || !data.rewards || !Array.isArray(data.committedBattleIds)) throw new Error('Missing save state');
        if (data.heroName !== undefined && (typeof data.heroName !== 'string' || !data.heroName.trim()
            || Array.from(data.heroName).length > 8 || /[\u0000-\u001f\u007f]/.test(data.heroName))) throw new Error('Invalid player name');
        // Selecting a destination is a local interaction. A restored game can investigate the pad again.
        delete data.selectedTransfer;
        if (!Object.values(data.flags).every(value => typeof value === 'boolean') || !Object.values(data.rewards).every(value => ['pending', 'claimed'].includes(value))) throw new Error('Invalid progress state');
        if (!Object.keys(data.flags).some(key=>key.startsWith('CAMP_WEAPONS_')))
            Object.assign(data.flags,campTraderFlags(maps,data.random.encounter));
        // Legacy laboratory saves already recorded the departure point on the first crossing.
        if (data.flags.R01_WAKE && data.flags.R01_FIRST_TANK && data.returnPoints.r01_lab)
            data.flags.R01_TRANSFER_OPEN=true;
        // Older hunter saves could enter the upper depot with its map still concealed.
        if (data.flags.R01_HUNTER_START && data.map.mapId === 'r01_lab') data.flags.R01_FALL = true;
        // Surface saves from the first playable already own the initial tank. Open the
        // return ramp so they can revisit the factory and earn the missing H-07 drop.
        if (maps.r01_lab && !data.flags.R01_HUNTER_START && data.flags.R01_WAKE === undefined
            && ['r01_world', 'r01_town'].includes(data.map.mapId)) {
            for (const flag of ['R01_WAKE', 'R01_TOOLBAG', 'R01_ALARM', 'R01_BULKHEAD', 'R01_FALL', 'R01_POWER',
                'R01_FIRST_TANK', 'R01_FACTORY_OPEN', 'R01_SURFACE']) data.flags[flag] = true;
        }
        if (!data.committedBattleIds.every(id => typeof id === 'string' && id.length > 0) || new Set(data.committedBattleIds).size !== data.committedBattleIds.length) throw new Error('Invalid battle settlement IDs');
        for (const [mapId, changes] of Object.entries(data.mapChanges)) if (!maps[mapId] || !Array.isArray(changes.resolvedIds) || !changes.resolvedIds.every(id => typeof id === 'string')) throw new Error('Invalid map changes');
        if (data.mapChanges.r02_tideworks?.resolvedIds.includes('enemy.r02.scrap')) data.flags.TIDEWORKS_PUMP_CLEAR=true;
        if (data.mapChanges.r03_windlock?.resolvedIds.includes('enemy.r03.patrol')) data.flags.WINDLOCK_PATROL_CLEAR = true;
        if (data.mapChanges.r03_windlock?.resolvedIds.includes('enemy.r03.keeper')) data.flags.WINDLOCK_KEEPER_CLEAR = true;
        validateFieldEntities(maps, data.fieldEntityStates);
        const world = new GameWorld(maps, undefined, chunkCache);
        for (const map of Object.values(world.maps)) {
            for (const object of world.mapEntities.definitions(map.id, 'pickup')) recordCollectedPickup(data, map.id, object);
        }
        world.ecs = World.restore<Components>(data.ecs);
        const ids = world.ecs.query('identity').map(e => world.ecs.get(e, 'identity').persistentId);
        if (new Set(ids).size !== ids.length || ids.length !== world.ecs.query().length
            || ![HERO, TANK, INVENTORY].every(id => ids.includes(id)) || !ids.every(id => [HERO, TANK, INVENTORY, GARAGE_SECOND, GARAGE_RENTAL, ...companionIds, ...chapterProgress.garageStock.map(row=>row.id)].includes(id))) throw new Error('Invalid persistent IDs');
        const hero = requireEntity(world.ecs, HERO, 'actor', 'driver', 'position');
        const actor = world.ecs.get(hero, 'actor');
        if (world.ecs.query('battleUnit').length || world.ecs.query('battleCrew').length || world.ecs.query('battleEnemy').length) throw new Error('Transient combatants in exploration save');
        if (actor.experience !== undefined && (!Number.isSafeInteger(actor.experience) || actor.experience < 0)) throw new Error('Invalid experience');
        const driver = world.ecs.get(hero, 'driver');
        const tank = requireEntity(world.ecs, driver.vehicleId, 'vehicle', 'position');
        const vehicle = world.ecs.get(tank, 'vehicle');
        if (driver.actorId !== HERO || !['walk', 'drive'].includes(driver.mode)) throw new Error('Invalid driver link');
        if (![actor.hp, actor.maxHp, actor.level, actor.drivingTalent, actor.footTalent, vehicle.sp, vehicle.maxSp, vehicle.ammo].every(value => Number.isSafeInteger(value) && value >= 0) || actor.hp < 1 || actor.maxHp < 1 || actor.level < 1 || actor.hp > actor.maxHp) throw new Error('Invalid actor/vehicle state');
        if (![vehicle.mainGun, vehicle.chassis, vehicle.engine, vehicle.control].every(id => typeof id === 'string' && id.length > 0) || ![vehicle.secondaryGun, vehicle.special].every(id => id === null || (typeof id === 'string' && id.length > 0))) throw new Error('Invalid vehicle loadout');
        if (vehicle.specialAmmo !== undefined && (!Number.isSafeInteger(vehicle.specialAmmo) || vehicle.specialAmmo < 0)) throw new Error('Invalid S-E ammunition');
        const restorePosition = (p: Position, mode: TravelMode, returnPoint = false): Position => {
            const map = p && maps[p.mapId];
            if (!map || !Object.prototype.hasOwnProperty.call(DIRECTIONS, p.facing)) throw new Error('Invalid saved map position');
            for (const offset of [p.offsetX,p.offsetY]) {
                if (offset !== undefined && (!Number.isFinite(offset) || offset < -0.5 || offset >= 0.5)) throw new Error('Invalid saved map offset');
            }
            const savedLayout = migrating ? map.previousLayouts?.[savedVersion] : undefined;
            const previous = savedLayout ? {...map, ...savedLayout} : map;
            if (!passable(previous, p, mode)) throw new Error('Invalid saved map position');
            if (returnPoint && portalAt(previous, p, data.flags)) throw new Error('Return point overlaps portal');
            if (passable(map, p, mode) && (!(returnPoint || migrating) || !portalAt(map, p, data.flags))) return p;

            const left = map.originX || 0, top = map.originY || 0;
            let nearest: Position | undefined, best = Infinity;
            for (let y = top; y < top + map.height; y++) for (let x = left; x < left + map.width; x++) {
                const distance = Math.abs(p.x-x) + Math.abs(p.y-y);
                if (distance >= best) continue;
                const candidate = {x,y,mapId:p.mapId,facing:p.facing};
                if (portalAt(map, candidate, data.flags) || movementBarrier(map, candidate, mode, data.flags)) continue;
                nearest = candidate; best = distance;
            }
            if (!nearest) throw new Error('No safe position in the rebuilt town');
            return nearest;
        };
        const p = world.ecs.get(hero, 'position');
        const parked = world.ecs.get(tank, 'position');
        if (p.mapId !== data.map.mapId || (driver.mode === 'drive' && JSON.stringify(p) !== JSON.stringify(parked))) throw new Error('Inconsistent map/driver positions');
        if (driver.towedVehicleId !== undefined) {
            if (driver.vehicleId === driver.towedVehicleId || driver.towedVehicleId === GARAGE_RENTAL
                || world.ecs.get(requireEntity(world.ecs, driver.towedVehicleId, 'vehicle', 'position'), 'position').mapId !== parked.mapId)
                throw new Error('Invalid towing assignment');
        }
        const position = restorePosition(p, driver.mode);
        const tankPosition = driver.mode === 'drive' ? position : restorePosition(parked, 'drive');
        if (position !== p) world.ecs.set(hero, 'position', position);
        if (tankPosition !== parked) world.ecs.set(tank, 'position', tankPosition);
        for (const [mapId, point] of Object.entries(data.returnPoints)) {
            if (mapId !== point.mapId) throw new Error('Return point map mismatch');
            const mode = point.travelMode ?? 'drive';
            if (mode !== 'walk' && mode !== 'drive') throw new Error('Invalid return point travel mode');
            const restored = restorePosition(point, mode, true);
            data.returnPoints[mapId] = point.travelMode ? {...restored,travelMode:mode} : restored;
        }
        world.ecs.flush();
        const inventory = world.ecs.get(requireEntity(world.ecs, INVENTORY, 'inventory'), 'inventory');
        if (!validGold(inventory.money) || !Array.isArray(inventory.items) || !inventory.items.every(item => typeof item.instanceId === 'string' && item.instanceId.length > 0 && typeof item.templateId === 'string' && item.templateId.length > 0) || new Set(inventory.items.map(item => item.instanceId)).size !== inventory.items.length) throw new Error('Invalid inventory');
        for (const item of inventory.items) {
            if (isVehicleDeposit(item.templateId)) throw new Error('Vehicle deposit is not an inventory item');
            if (item.ownerId === undefined) continue;
            const kind = isVehicleCargo(item.templateId) ? 'vehicle' : 'actor';
            const owner = world.ecs.query('identity',kind).find(entity => world.ecs.get(entity,'identity').persistentId === item.ownerId);
            if (owner === undefined) throw new Error('Invalid inventory owner');
        }
        validateTownLifeSave(data.townLife, inventory);
        if ((data.townLife?.donated ?? 0) >= reliefTarget) data.flags.RELIEF_MEMORIAL = true;
        const fleet = world.ecs.query('vehicle', 'position', 'identity');

        const cannonCount = inventory.items.filter(item => item.templateId === recovered20mm).length
            + fleet.filter(e => world.ecs.get(e, 'vehicle').secondaryGun === recovered20mm).length;
        if (cannonCount > 1 || (data.flags.R01_20MM_REWARD && cannonCount !== 1)) throw new Error('Invalid recovered cannon ownership');
        const instanceKeys = new Set([...inventory.items.map(item => item.instanceId), ...Object.values(inventory.equippedIds || {}),
            ...(data.townLife?.storage || []).map(item => item.instanceId)]);
        if (data.committedBattleIds.length) restoreDismountedCrew(world.ecs);
        const memberCount=validateParty(world.ecs,maps,data.flags,instanceKeys);
        for (const entity of world.ecs.query('actor','driver')) {
            const unit = world.ecs.get(entity,'actor');
            const role = entity===hero ? undefined : world.ecs.get(entity,'partyMember').role;
            const proficiency = restoredProficiency(unit,role);
            if (!unit.proficiency) world.ecs.set(entity,'actor',{...unit,proficiency});
        }
        world.ecs.flush();
        if (fleet.length !== ids.length - 2 - memberCount) throw new Error('Invalid fleet');
        for (const entity of fleet) {
            const car = world.ecs.get(entity, 'vehicle'), identity = world.ecs.get(entity, 'identity');
            const camouflage = car.camouflageSteps;
            if (car.deposit !== undefined && (!isVehicleDeposit(car.deposit) || car.rental))
                throw new Error('Invalid vehicle deposit');
            if (camouflage !== undefined && (!Number.isSafeInteger(camouflage) || camouflage < 0 || camouflage > vehicleCamouflageDuration))
                throw new Error('Invalid vehicle camouflage');
            if (identity.kind !== 'vehicle' || (identity.persistentId === GARAGE_RENTAL ? car.rental !== true : car.rental !== undefined))
                throw new Error('Invalid fleet vehicle');
            if (entity === tank) {
                if (car.storedMounts) throw new Error('Active vehicle has stored mounts');
                validateEquipmentSave(actor, car, inventory, data.flags, false);
            } else {
                const stored = car.storedMounts;
                if (stored && (!Object.keys(stored).every(key => ['mainGun', 'secondaryGun', 'engine', 'control', 'special'].includes(key))
                    || Object.values(stored).some(id => instanceKeys.has(id)))) throw new Error('Invalid stored mounts');
                validateEquipmentSave(actor, car, { ...inventory, equippedIds: stored }, data.flags, false);
                for (const id of Object.values(stored || {})) instanceKeys.add(id);
                const parked = world.ecs.get(entity, 'position');
                const safe = restorePosition(parked, 'drive');
                if (safe !== parked) world.ecs.set(entity, 'position', safe);
            }
            resolveVehicleSite(data,identity.persistentId);
            // Older saves implied an open main-gun mount. An explicitly opened S-E
            // mount also survives, including its newly modeled chassis weight.
            if (!car.mountSlots?.includes('mainGun')) {
                const originalStock = chapterProgress.garageStock.find(row=>row.id===identity.persistentId);
                if (car.mountSlots?.includes('special') && !originalStock?.vehicle.mountSlots?.includes('special') && !car.mountUpgrades)
                    car.mountUpgrades = ['special'];
                car.mountSlots = ['mainGun', ...(car.mountSlots ?? ['secondaryGun', ...(car.special ? ['special' as const] : [])])];
            }
            // Earlier Sandlark saves shared the narrow-track chassis. Keep their equipment
            // and ammunition while providing the redesigned chassis's rear mount.
            if (identity.persistentId === 'vehicle.workshop.sandlark' && car.chassis === 'part.r01.reed_chassis') {
                car.chassis = 'part.r01.sandlark_chassis';
                if (!car.mountSlots.includes('special')) car.mountSlots = [...car.mountSlots, 'special'];
            }
            const { armorLimit } = vehicleLoad(car);
            if (car.sp > car.maxSp && car.maxSp !== armorLimit) throw new Error('Invalid vehicle armor');
            car.maxSp = armorLimit;
            world.ecs.set(entity,'vehicle',car);
        }
        world.ecs.flush();
        const { ecs: _ecs, ...state } = data;
        world.state = {...state, contentVersion: currentVersion};
        world.initializeField();
        return world;
    }
}
