import { contains, movementBarrier, passable, portalAt } from '../content/definitions/MapDefinition';
import type { MapObject, MapRegistry, TravelMode } from '../content/definitions/MapDefinition';
import { chapterProgress } from '../content/definitions/ChapterProgress';
import { MapEntities, withinInteractionReach } from './ecs/MapEntities';
import type { NearbyObject } from './ecs/MapEntities';
import { copy, freeze, World } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { Random } from './random/Random';
import { DIRECTIONS, HERO, INVENTORY, SAVE_SCHEMA_VERSION, TANK } from './contracts/Contracts';
import type { Command, CommandResult, Components, DomainEvent, Position, Snapshot } from './contracts/Contracts';
import { MAX_TRAVEL_STEP, travelStep } from './Movement';
import { encounterStep } from './systems/EncounterSystem';
import { claimRivetjawBounty, finishBattle, resolveTurn, startBattle, validateAction } from './systems/BattleSystem';
import type { Emit } from './systems/BattleSystem';
import { FIRST_BOSS, LAB_CABLE, interactChapter, recordCollectedPickup, recoverFirstBattleEvidence, visitFather } from './systems/ChapterSystem';
import { interactFieldSite } from './systems/FieldSites';
import { prepareChapterAction, validateEquipmentSave } from './ChapterServices';
import type { ServiceResult } from './ChapterServices';
import { chapterGreeting, inspectObject, scrapyardReport, SCRAPYARD_LANDMARK } from './ChapterDialogue';
import { tankDriveReady, travelDestination } from './systems/VehicleSystem';

/** Persistent authority. Only dispatch and its ordered systems can change gameplay state. */
export class GameWorld {
    private ecs: World<Components>;
    private readonly mapEntities: MapEntities;
    private state: Omit<Snapshot, 'ecs'>;
    private firstBattleCheckpoint: Pick<Components, 'actor' | 'vehicle' | 'inventory'> | null = null;
    readonly systemOrder = Object.freeze(['command', 'movement', 'story', 'portal', 'visible-encounter', 'random-encounter', 'battle-turn', 'settlement', 'structural-flush']);

    constructor(private readonly maps: MapRegistry, seed = 0x524f31) {
        this.maps = freeze(copy(maps)) as MapRegistry;
        if (!maps.r01_world?.spawns.from_factory) throw new Error('Missing factory spawn');
        this.mapEntities = new MapEntities(this.maps);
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
    }
    snapshot(): ReadonlyData<Snapshot> { return freeze({ ...copy(this.state), ecs: this.ecs.snapshot() }); }
    nearbyObjects(): ReadonlyData<NearbyObject[]> {
        const map = this.maps[this.state.map.mapId], position = this.position(), direction = DIRECTIONS[position.facing];
        const resolved = new Set(this.state.mapChanges[map.id]?.resolvedIds);
        const distance = (object: MapObject, x: number, y: number) =>
            Math.max(object.x - x, 0, x - object.x - object.width + 1) +
            Math.max(object.y - y, 0, y - object.y - object.height + 1);
        const objects = this.mapEntities.within(map.id, position, 1, 'interaction').filter(object =>
            !resolved.has(object.id) && (!object.unlockFlag || this.state.flags[object.unlockFlag]) &&
            position.x <= object.x + object.width && position.y <= object.y + object.height &&
            !map.concealedAreas?.some(area => !this.state.flags[area.requiresFlag] && contains(area, object)));
        objects.sort((a, b) => distance(a, position.x + direction.x, position.y + direction.y) -
            distance(b, position.x + direction.x, position.y + direction.y) ||
            distance(a, position.x, position.y) - distance(b, position.x, position.y));
        return freeze(objects.map(({ id, label, x, y }) => ({ id, label, x, y })));
    }
    private entity(id: string): number {
        const entity = this.ecs.query('identity').find(e => this.ecs.get(e, 'identity').persistentId === id);
        if (entity === undefined) throw new Error(`Unknown persistent ID ${id}`);
        return entity;
    }
    private position(): Position { return this.ecs.get(this.entity(HERO), 'position'); }
    private mode(): TravelMode { return this.ecs.get(this.entity(HERO), 'driver').mode; }
    private setPosition(position: Position): void {
        this.ecs.set(this.entity(HERO), 'position', position);
        if (this.mode() === 'drive') this.ecs.set(this.entity(TANK), 'position', position);
        this.ecs.flush();
    }
    dispatch(sequence: number, command: Command): CommandResult {
        const events: DomainEvent[] = [];
        const reject = (error: string): CommandResult => ({ ok: false, error, events: freeze(events), snapshot: this.snapshot() });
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
        if ((command.type === 'Move' || command.type === 'Face' || command.type === 'Step') &&
            !Object.prototype.hasOwnProperty.call(DIRECTIONS, command.direction)) return reject('Invalid direction');
        if (command.type === 'Step' && (!Number.isFinite(command.distance) || command.distance <= 0 || command.distance > MAX_TRAVEL_STEP)) return reject('Invalid travel distance');
        const map = this.maps[this.state.map.mapId];
        let nextPosition: Position | undefined;
        if ((command.type === 'Move' || command.type === 'Step') && this.mode() === 'drive' && !tankDriveReady(this.ecs.get(this.entity(TANK), 'vehicle')))
            return reject('发动机损坏。请下车回修理铺拖车。');
        if (command.type === 'ChangeTravelMode') {
            if (command.mode !== 'walk' && command.mode !== 'drive') return reject('Invalid travel mode');
            const p = this.position();
            const parked = this.ecs.get(this.entity(TANK), 'position');
            const destination = travelDestination(map, p, parked, this.mode(), command.mode, this.state.flags);
            if (typeof destination === 'string') return reject(destination);
            nextPosition = destination;
        }
        let service: Extract<ServiceResult, { ok: true }> | undefined;
        if (command.type === 'Equipment' || command.type === 'UseSupply' || command.type === 'Shop') {
            const hero = this.entity(HERO), tank = this.entity(TANK);
            const plan = prepareChapterAction({
                actor: this.ecs.get(hero, 'actor'), vehicle: this.ecs.get(tank, 'vehicle'), inventory: this.ecs.get(this.entity(INVENTORY), 'inventory'),
                hero: this.position(), tank: this.ecs.get(tank, 'position'), driver: this.ecs.get(hero, 'driver'), flags: this.state.flags, sequence,
            }, map, command, command.type === 'Shop' ? this.mapEntities.object(map.id, command.objectId) ?? null : null);
            if ('error' in plan) return reject(plan.error);
            service = plan;
        }
        let interaction: MapObject | undefined;
        if (command.type === 'Interact') {
            const object = this.mapEntities.object(map.id, command.objectId);
            const p = this.position();
            if (!object || !withinInteractionReach(object, p)) return reject('Object is out of reach');
            if (object.pickup && this.state.mapChanges[map.id]?.resolvedIds.includes(object.id)) return reject('已经拾取。');
            if (object.id === LAB_CABLE) {
                const horizontal = Math.max(0, object.x - p.x, p.x - (object.x + object.width - 1));
                const vertical = Math.max(0, object.y - p.y, p.y - (object.y + object.height - 1));
                if (horizontal + vertical > 1) return reject('请走到电缆旁再维修。');
            }
            interaction = object;
        }
        this.state.commandSequence = sequence;
        this.state.tick++;
        const emit: Emit = (type, data, presentation) => {
            events.push({ sequence: ++this.state.eventSequence, tick: this.state.tick, type, data, ...(presentation ? { presentation } : {}) });
        };
        if (service) {
            const { actor, vehicle, inventory, tank } = service.party;
            this.ecs.set(this.entity(HERO), 'actor', actor);
            this.ecs.set(this.entity(TANK), 'vehicle', vehicle);
            this.ecs.set(this.entity(TANK), 'position', tank);
            this.ecs.set(this.entity(INVENTORY), 'inventory', inventory);
            if (service.equip20mm) this.state.flags.R01_20MM_EQUIP = true;
            emit('Interaction', { id: command.type, text: service.text });
        } else if (command.type === 'Face') {
            const from = this.position();
            if (from.facing !== command.direction) this.setPosition({ ...from, facing: command.direction });
        } else if (command.type === 'Move' || command.type === 'Step') {
            const from = this.position();
            const delta = DIRECTIONS[command.direction];
            const step = command.type === 'Step' ? travelStep(map,from,command.direction,command.distance,this.mode(),this.state.flags) : undefined;
            const to = step?.position || { ...from, x: from.x + delta.x, y: from.y + delta.y, facing: command.direction };
            const entered = from.x !== to.x || from.y !== to.y;
            const portal = entered ? portalAt(map,to) : undefined;
            const blocked = step ? step.stopped : movementBarrier(map,to,this.mode(),this.state.flags,portal || null);
            const travelled = step?.travelled ?? (blocked ? 0 : 1);
            let tileCompleted = command.type === 'Move' && travelled > 0;
            if (step && travelled > 0) {
                const total = (this.state.map.travelRemainder ?? 0) + travelled;
                tileCompleted = total >= 1 - 1e-9;
                this.state.map.travelRemainder = tileCompleted ? Math.max(0,total-1) : total;
            }
            if (tileCompleted) this.state.map.movedDistance++;
            if (travelled > 0 || from.facing !== to.facing) this.setPosition(travelled > 0 ? to : { ...from, facing: to.facing });
            if (travelled > 0) emit(step ? 'PositionAdvanced' : 'Moved', { mapId: map.id, x: to.x, y: to.y,
                distance: travelled, mode: this.mode(), entered, tileCompleted, turned:from.facing !== to.facing });
            if (blocked) {
                const obstacle = step?.neighbour || to;
                emit('Blocked', { mapId: map.id, x: obstacle.x, y: obstacle.y, distance: 0, text: blocked.text });
            }
            if (travelled > 0) {
                // Fixed priority: story, portal, visible encounter (phase 3), random encounter (phase 3).
                const story = entered && this.mapEntities.within(map.id, to, 0, 'storyTrigger').find(o => o.id !== LAB_CABLE
                    && (o.flag ? !this.state.flags[o.flag] : !!o.teleportSpawnId));
                const h07 = entered && !this.state.flags.R01_H07_BATTLE && this.mapEntities.object(map.id, FIRST_BOSS);
                if (story) {
                    if (!interactChapter(this.ecs, this.state, map, story, this.mode(), p => this.setPosition(p), emit, from)) {
                        this.state.flags[story.flag!] = true;
                        const text = story.text || story.label;
                        emit('Story', { id: story.id, text }, inspectObject(map.id, story, text));
                    }
                } else if (h07 && contains(h07, to)) {
                    interactChapter(this.ecs, this.state, map, h07, this.mode(), p => this.setPosition(p), emit);
                } else if (portal) {
                    const safe = map.spawns[portal.returnSpawnId];
                    this.state.pending = {
                        id: ++this.state.transitionSequence, portalId: portal.id, sourceMapId: map.id,
                        targetMapId: portal.targetMapId, targetSpawnId: portal.targetSpawnId,
                        returnPoint: { ...safe, mapId: map.id },
                    };
                    emit('TransitionRequested', { transitionId: this.state.pending.id, portalId: portal.id, targetMapId: portal.targetMapId });
                } else if (tileCompleted && map.encounterRules) {
                    encounterStep(this.ecs, this.state, map, to, this.mapEntities.within(map.id, to, 0, 'visibleEncounter'), emit);
                } else if (tileCompleted && this.state.map.safeDistance > 0) {
                    this.state.map.safeDistance--;
                } else if (tileCompleted && map.encounterZones.some(zone => zone.enabled && contains(zone, to))) {
                    // Legacy exploration content retains distance-only behavior.
                    this.state.map.encounterDistance++;
                }
            }
        } else if (command.type === 'ChangeTravelMode') {
            const entity = this.entity(HERO);
            this.ecs.set(entity, 'driver', { ...this.ecs.get(entity, 'driver'), mode: command.mode });
            this.ecs.set(entity, 'position', nextPosition!);
            if (command.mode === 'drive') this.ecs.set(this.entity(TANK), 'position', nextPosition!);
            emit('TravelModeChanged', { mode: command.mode });
        } else if (command.type === 'Interact') {
            const object = interaction!;
            const resolved = this.state.mapChanges[map.id]?.resolvedIds || [];
            if (interactChapter(this.ecs, this.state, map, object, this.mode(), p => this.setPosition(p), emit)
                || interactFieldSite(this.ecs, this.state, object, emit, map.parentTownId)) {
                // The authored interaction has applied its own event and state changes.
            } else if (map.encounterRules && object.kind === 'visible-enemy' && object.encounterTableId &&
                (!object.unlockFlag || this.state.flags[object.unlockFlag]) && !resolved.includes(object.id)) {
                startBattle(this.ecs, this.state, object.encounterTableId, 'visible', object.id,
                    object.backgroundKey || 'battle.bg.r01.scrapyard', emit);
            } else if (object.id === 'facility.r01.father' && this.maps.r01_world.encounterRules) {
                visitFather(this.ecs, this.state, this.mode(), emit);
            } else if (object.id === 'facility.r01.guild' && this.maps.r01_world.encounterRules) {
                claimRivetjawBounty(this.ecs, this.state, emit);
            } else if (object.id === SCRAPYARD_LANDMARK && map.encounterRules) {
                const text = scrapyardReport(this.state);
                emit('Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
            } else {
                const greeting = this.maps.r01_world.encounterRules && !resolved.includes(object.id)
                    ? chapterGreeting(this.state, object.id, map.parentTownId) : undefined;
                const text = resolved.includes(object.id) ? '这个特殊敌人已被击败。'
                    : greeting ? `${greeting.speakerName}：${greeting.text}` : object.text || object.label;
                const presentation = greeting ? { mapId: map.id, objectId: object.id, lines: [greeting] } : inspectObject(map.id, object, text);
                emit('Interaction', { id: object.id, text }, presentation);
            }
        } else if (command.type === 'BattleAction') {
            resolveTurn(this.ecs, this.state, command.action, emit);
        } else if (command.type === 'FinishBattle') {
            const battle = this.state.battle!;
            if (battle.outcome === 'defeat') {
                const hero = this.entity(HERO), tank = this.entity(TANK);
                if (this.firstBattleCheckpoint) {
                    const checkpoint = this.firstBattleCheckpoint;
                    this.ecs.set(hero, 'actor', checkpoint.actor);
                    this.ecs.set(tank, 'vehicle', checkpoint.vehicle);
                    this.ecs.set(this.entity(INVENTORY), 'inventory', checkpoint.inventory);
                } else {
                    const actor = this.ecs.get(hero, 'actor'), vehicle = this.ecs.get(tank, 'vehicle');
                    actor.hp = actor.maxHp;
                    this.ecs.set(hero, 'actor', actor);
                    if (this.mode() === 'drive') {
                        vehicle.sp = Math.max(1, Math.floor(vehicle.maxSp * 0.2));
                        this.ecs.set(tank, 'vehicle', vehicle);
                    }
                }
                if (this.firstBattleCheckpoint) {
                    this.ecs.set(hero, 'driver', { ...this.ecs.get(hero, 'driver'), mode: 'drive' });
                }
                this.ecs.flush();
                const spawn = map.spawns[battle.sourceObjectId === FIRST_BOSS ? 'from_lab' : this.state.flags.R01_HOME ? 'from_town' : 'from_factory']
                    || Object.values(map.spawns).find(point => passable(map, point, this.mode()))!;
                this.setPosition({ ...spawn, mapId: battle.mapId });
            }
            if (battle.sourceObjectId === FIRST_BOSS && battle.outcome === 'victory') recoverFirstBattleEvidence(this.ecs, this.state);
            this.firstBattleCheckpoint = null;
            finishBattle(this.ecs, this.state);
            this.state.map.safeDistance = map.encounterRules?.graceSteps || 6;
            emit('BattleFinished', { battleId: battle.id, outcome: battle.outcome!, text: battle.sourceObjectId === FIRST_BOSS
                ? battle.outcome === 'victory' ? '回收实验标签和运输标记。可在装备中安装缴获的 20mm 机关炮。' : '返回转运间检查点，出战前的车况与物资已恢复。'
                : '返回探索。' });
        } else if (command.type === 'CommitTransition') {
            const pending = this.state.pending!;
            this.state.returnPoints[pending.sourceMapId] = this.mode() === 'walk'
                ? {...pending.returnPoint,travelMode:'walk'} : pending.returnPoint;
            const target = this.maps[pending.targetMapId];
            const point = { ...target.spawns[pending.targetSpawnId], mapId: target.id };
            this.setPosition(point);
            this.state.map = { ...this.state.map, mapId: target.id, safeDistance: 2 };
            this.state.pending = null;
            if (pending.portalId === 'portal.r01.surface') this.state.flags.R01_SURFACE = true;
            emit('TransitionCommitted', { transitionId: pending.id, mapId: target.id });
        } else if (command.type === 'AbortTransition') {
            const pending = this.state.pending!;
            // Return outside the gate so retry is an intentional movement, not a callback loop.
            this.setPosition(pending.returnPoint);
            this.state.pending = null;
            emit('TransitionAborted', { transitionId: pending.id });
        }
        if (this.state.battle?.sourceObjectId === FIRST_BOSS && !this.firstBattleCheckpoint) {
            this.firstBattleCheckpoint = { actor: this.ecs.get(this.entity(HERO), 'actor'),
                vehicle: this.ecs.get(this.entity(TANK), 'vehicle'), inventory: this.ecs.get(this.entity(INVENTORY), 'inventory') };
        }
        this.ecs.flush();
        return { ok: true, events: freeze(events), snapshot: this.snapshot() };
    }

    static restore(maps: MapRegistry, input: unknown): GameWorld {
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
        const world = new GameWorld(maps);
        for (const map of Object.values(world.maps)) {
            for (const object of world.mapEntities.query(map.id, 'pickup')) recordCollectedPickup(data, map.id, object);
        }
        world.ecs = World.restore<Components>(data.ecs);
        const ids = world.ecs.query('identity').map(e => world.ecs.get(e, 'identity').persistentId);
        if (new Set(ids).size !== ids.length || ids.length !== 3 || ![HERO, TANK, INVENTORY].every(id => ids.includes(id))) throw new Error('Invalid persistent IDs');
        const hero = world.entity(HERO);
        const actor = world.ecs.get(hero, 'actor');
        if (world.ecs.query('battleUnit').length) throw new Error('Transient combatants in exploration save');
        if (actor.experience !== undefined && (!Number.isSafeInteger(actor.experience) || actor.experience < 0)) throw new Error('Invalid experience');
        const driver = world.ecs.get(hero, 'driver');
        const vehicle = world.ecs.get(world.entity(TANK), 'vehicle');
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
        const tank = world.entity(TANK), parked = world.ecs.get(tank, 'position');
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
        const inventory = world.ecs.get(world.entity(INVENTORY), 'inventory');
        if (!Number.isSafeInteger(inventory.money) || inventory.money < 0 || !Array.isArray(inventory.items) || !inventory.items.every(item => typeof item.instanceId === 'string' && item.instanceId.length > 0 && typeof item.templateId === 'string' && item.templateId.length > 0) || new Set(inventory.items.map(item => item.instanceId)).size !== inventory.items.length) throw new Error('Invalid inventory');
        validateEquipmentSave(actor, vehicle, inventory, data.flags);
        const { ecs: _ecs, ...state } = data;
        world.state = {...state, contentVersion: currentVersion};
        return world;
    }
}
