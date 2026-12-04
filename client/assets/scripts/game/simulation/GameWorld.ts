import { movementBarrier, passable, portalAt } from '../content/definitions/MapDefinition';
import type { MapObject, MapRegistry, TravelMode } from '../content/definitions/MapDefinition';
import { chapterProgress } from '../content/definitions/ChapterProgress';
import { MapEntities } from './ecs/MapEntities';
import type { ActiveMapEntities, NearbyObject } from './ecs/MapEntities';
import { requireEntity } from './ecs/EntityQueries';
import { copy, freeze, World } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { Random } from './random/Random';
import { DIRECTIONS, HERO, INVENTORY, SAVE_SCHEMA_VERSION, TANK } from './contracts/Contracts';
import type { Command, CommandResult, Components, DomainEvent, Position, Snapshot } from './contracts/Contracts';
import { battleRecoveryDestination, completeBattle } from './systems/BattleRecoverySystem';
import { resolveTurn, validateAction } from './systems/BattleSystem';
import type { Emit } from './systems/BattleSystem';
import { recordCollectedPickup } from './systems/ChapterSystem';
import { afterTravel, interact, prepareInteraction, resolveTransition } from './systems/ExplorationSystem';
import { applyService, prepareService } from './systems/PartyServiceSystem';
import { applyTravel, isTravelCommand, prepareTravel, travelPosition } from './systems/TravelSystem';
import type { TravelPlan } from './systems/TravelSystem';
import { validateEquipmentSave } from './ChapterServices';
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
            actor: { ...startingLoadout.actor, hp: lab ? startingLoadout.labHp : startingLoadout.actor.hp },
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
            flags: lab ? { R01_WAKE: true } : {}, returnPoints: {}, pending: null,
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
        if (command.type === 'FinishBattle' && battle?.id === command.battleId && battle.phase === 'result')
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
        const position = this.destination(command, travel);
        if (position?.mapId === cache.manifest.worldId) return position;
    }
    worldTiles(): Readonly<WorldTiles> | null { return this.worldWindow?.tiles ?? null; }
    fieldObjects(): ReadonlyData<MapObject[]> {
        const map = this.maps[this.state.map.mapId];
        const field = this.mapEntities.active(map.id);
        if (!field) { this.fieldView = undefined; return map.objects; }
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
        const objects = this.mapEntities.within(map.id, position, 1, 'interaction').filter(object => {
            const status = this.mapEntities.status(map.id, object.id);
            return status?.unlocked && !status.resolved && !status.concealed &&
                position.x <= object.x + object.width && position.y <= object.y + object.height;
        });
        objects.sort((a, b) => distance(a, position.x + direction.x, position.y + direction.y) -
            distance(b, position.x + direction.x, position.y + direction.y) ||
            distance(a, position.x, position.y) - distance(b, position.x, position.y));
        return freeze(objects.map(({ id, label, x, y }) => ({ id, label, x, y })));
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
        if (!command || !['Move', 'Face', 'Step', 'Wait', 'ChangeTravelMode', 'Interact', 'CommitTransition', 'AbortTransition', 'BattleAction', 'FinishBattle', 'Equipment', 'UseSupply', 'Shop'].includes(command.type)) return reject('Unknown command');
        const combat = command.type === 'BattleAction' || command.type === 'FinishBattle';
        if (this.state.battle && !combat) return reject('Finish the active battle before exploration');
        if (combat) {
            if (!this.state.battle || this.state.battle.id !== command.battleId) return reject('Stale battle command');
            if (command.type === 'BattleAction') {
                const error = validateAction(this.ecs, this.state, command.action); if (error) return reject(error);
            } else if (this.state.battle.phase !== 'result') return reject('Battle is not settled');
        }
        const internal = command.type === 'CommitTransition' || command.type === 'AbortTransition';
        if (this.state.pending && !internal) return reject('Scene transition in progress');
        if (internal && this.state.pending?.id !== command.transitionId) return reject('Stale transition');
        const map = this.maps[this.state.map.mapId];
        if (!this.worldWindow && map.id === this.chunkCache?.manifest.worldId) {
            try { this.activateWorldWindow(); } catch (error) { return rejectWindow(error); }
        }
        let travel: TravelPlan | undefined;
        let service: Exclude<ReturnType<typeof prepareService>, { error: string }> | undefined;
        let interaction: MapObject | undefined;
        if (isTravelCommand(command)) {
            const result = prepareTravel(this.ecs, HERO, map, this.state.flags, command, this.worldWindow?.grid);
            if ('error' in result) return reject(result.error);
            travel = result;
        } else if (command.type === 'Equipment' || command.type === 'UseSupply' || command.type === 'Shop') {
            const result = prepareService(this.ecs, this.state, map, this.mapEntities, command, sequence);
            if ('error' in result) return reject(result.error);
            service = result;
        } else if (command.type === 'Interact') {
            const result = prepareInteraction(this.ecs, this.state, map, this.mapEntities, command.objectId);
            if (typeof result === 'string') return reject(result);
            interaction = result;
        }
        let preparedWindow: LoadedWorldWindow | null | undefined;
        if (this.chunkCache) {
            // Stage the target window before changing position or resolving a transition/battle.
            const position = this.destination(command, travel);
            try {
                if (position) preparedWindow = this.prepareWindow(position);
            } catch (error) { return rejectWindow(error); }
        }
        this.state.commandSequence = sequence;
        this.state.tick++;
        const emit: Emit = (type, data, presentation) => {
            events.push({ sequence: ++this.state.eventSequence, tick: this.state.tick, type, data, ...(presentation ? { presentation } : {}) });
        };
        const field = { ecs: this.ecs, state: this.state, map, objects: this.mapEntities, emit };
        if (service) {
            applyService(this.ecs, this.state, service, emit);
        } else if (travel) {
            const advance = applyTravel(this.ecs, this.state.map, travel, emit);
            if (advance) {
                this.focusField(advance.to, preparedWindow);
                afterTravel(field, advance);
            }
        } else if (interaction) {
            interact(field, interaction, !!this.maps.r01_world.encounterRules);
            if (map.chunkSize) updateFieldEntity(this.state, map.id, interaction.id,
                previous => ({ ...previous, interactions: (previous.interactions ?? 0) + 1 }));
        } else if (command.type === 'BattleAction') {
            resolveTurn(this.ecs, this.state, command.action, emit);
        } else if (command.type === 'FinishBattle') {
            completeBattle(this.ecs, this.state, map, emit);
        } else if (internal) {
            resolveTransition(this.ecs, this.state, this.maps, command, emit);
        }
        this.ecs.flush();
        this.focusField(travelPosition(this.ecs, HERO), preparedWindow);
        return { ok: true, events: freeze(events), snapshot: this.snapshot() };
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
        const remainder = data.map.travelRemainder;
        if (remainder !== undefined && (!Number.isFinite(remainder) || remainder < 0 || remainder >= 1)) throw new Error('Invalid travel remainder');
        for (const state of Object.values(data.random || {})) if (!Number.isInteger(state) || state < 1 || state > 0xffffffff) throw new Error('Invalid random state');
        if (!data.random?.encounter || !data.random.battle || !data.random.loot) throw new Error('Missing random streams');
        if (!data.flags || !data.returnPoints || !data.mapChanges || !data.rewards || !Array.isArray(data.committedBattleIds)) throw new Error('Missing save state');
        if (!Object.values(data.flags).every(value => typeof value === 'boolean') || !Object.values(data.rewards).every(value => ['pending', 'claimed'].includes(value))) throw new Error('Invalid progress state');
        // Surface saves from the first playable already own the initial tank. Open the
        // return ramp so they can revisit the factory and earn the missing H-07 drop.
        if (maps.r01_lab && data.flags.R01_WAKE === undefined && ['r01_world', 'r01_town'].includes(data.map.mapId)) {
            for (const flag of ['R01_WAKE', 'R01_TOOLBAG', 'R01_ALARM', 'R01_BULKHEAD', 'R01_FALL', 'R01_POWER',
                'R01_FIRST_TANK', 'R01_FACTORY_OPEN', 'R01_SURFACE']) data.flags[flag] = true;
        }
        if (!data.committedBattleIds.every(id => typeof id === 'string' && id.length > 0) || new Set(data.committedBattleIds).size !== data.committedBattleIds.length) throw new Error('Invalid battle settlement IDs');
        for (const [mapId, changes] of Object.entries(data.mapChanges)) if (!maps[mapId] || !Array.isArray(changes.resolvedIds) || !changes.resolvedIds.every(id => typeof id === 'string')) throw new Error('Invalid map changes');
        validateFieldEntities(maps, data.fieldEntityStates);
        const world = new GameWorld(maps, undefined, chunkCache);
        for (const map of Object.values(world.maps)) {
            for (const object of world.mapEntities.definitions(map.id, 'pickup')) recordCollectedPickup(data, map.id, object);
        }
        world.ecs = World.restore<Components>(data.ecs);
        const ids = world.ecs.query('identity').map(e => world.ecs.get(e, 'identity').persistentId);
        if (new Set(ids).size !== ids.length || ids.length !== 3 || ![HERO, TANK, INVENTORY].every(id => ids.includes(id))) throw new Error('Invalid persistent IDs');
        const hero = requireEntity(world.ecs, HERO, 'actor', 'driver', 'position');
        const actor = world.ecs.get(hero, 'actor');
        if (world.ecs.query('battleUnit').length || world.ecs.query('battleCrew').length || world.ecs.query('battleEnemy').length) throw new Error('Transient combatants in exploration save');
        if (actor.experience !== undefined && (!Number.isSafeInteger(actor.experience) || actor.experience < 0)) throw new Error('Invalid experience');
        const driver = world.ecs.get(hero, 'driver');
        const tank = requireEntity(world.ecs, TANK, 'vehicle', 'position');
        const vehicle = world.ecs.get(tank, 'vehicle');
        if (driver.actorId !== HERO || driver.vehicleId !== TANK || !['walk', 'drive'].includes(driver.mode)) throw new Error('Invalid driver link');
        if (![actor.hp, actor.maxHp, actor.level, actor.drivingTalent, actor.footTalent, vehicle.sp, vehicle.maxSp, vehicle.ammo].every(value => Number.isSafeInteger(value) && value >= 0) || actor.hp < 1 || actor.maxHp < 1 || actor.level < 1 || vehicle.maxSp < 1 || actor.hp > actor.maxHp || vehicle.sp > vehicle.maxSp) throw new Error('Invalid actor/vehicle state');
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
            if (returnPoint && portalAt(previous, p)) throw new Error('Return point overlaps portal');
            if (passable(map, p, mode) && (!(returnPoint || migrating) || !portalAt(map, p))) return p;

            const left = map.originX || 0, top = map.originY || 0;
            let nearest: Position | undefined, best = Infinity;
            for (let y = top; y < top + map.height; y++) for (let x = left; x < left + map.width; x++) {
                const distance = Math.abs(p.x-x) + Math.abs(p.y-y);
                if (distance >= best) continue;
                const candidate = {x,y,mapId:p.mapId,facing:p.facing};
                if (portalAt(map, candidate) || movementBarrier(map, candidate, mode, data.flags)) continue;
                nearest = candidate; best = distance;
            }
            if (!nearest) throw new Error('No safe position in the rebuilt town');
            return nearest;
        };
        const p = world.ecs.get(hero, 'position');
        const parked = world.ecs.get(tank, 'position');
        if (p.mapId !== data.map.mapId || (driver.mode === 'drive' && JSON.stringify(p) !== JSON.stringify(parked))) throw new Error('Inconsistent map/driver positions');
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
        if (!Number.isSafeInteger(inventory.money) || inventory.money < 0 || !Array.isArray(inventory.items) || !inventory.items.every(item => typeof item.instanceId === 'string' && item.instanceId.length > 0 && typeof item.templateId === 'string' && item.templateId.length > 0) || new Set(inventory.items.map(item => item.instanceId)).size !== inventory.items.length) throw new Error('Invalid inventory');
        validateEquipmentSave(actor, vehicle, inventory, data.flags);
        const { ecs: _ecs, ...state } = data;
        world.state = {...state, contentVersion: currentVersion};
        world.initializeField();
        return world;
    }
}
