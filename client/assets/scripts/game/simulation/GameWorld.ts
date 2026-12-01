import { contains, passable } from '../content/definitions/MapDefinition';
import type { MapRegistry, TravelMode } from '../content/definitions/MapDefinition';
import { copy, freeze, World } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { Random } from './random/Random';
import { DIRECTIONS, HERO, INVENTORY, TANK } from './contracts/Contracts';
import type { Command, CommandResult, Components, DomainEvent, Position, Snapshot } from './contracts/Contracts';
import { encounterStep } from './systems/EncounterSystem';
import { finishBattle, resolveTurn, startBattle, validateAction } from './systems/BattleSystem';

/** Persistent authority. Only dispatch and its ordered systems can change gameplay state. */
export class GameWorld {
    private ecs: World<Components>;
    private state: Omit<Snapshot, 'ecs'>;
    readonly systemOrder = Object.freeze(['command', 'movement', 'story', 'portal', 'visible-encounter', 'random-encounter', 'battle-turn', 'settlement', 'structural-flush']);

    constructor(private readonly maps: MapRegistry, seed = 0x524f31) {
        this.maps = freeze(copy(maps)) as MapRegistry;
        const map = maps.r01_world;
        if (!map?.spawns.from_factory) throw new Error('Missing factory spawn');
        const position: Position = { ...map.spawns.from_factory, mapId: map.id };
        this.ecs = new World<Components>();
        this.ecs.create({
            identity: { persistentId: HERO, kind: 'actor', templateId: 'actor.repairers_son' }, position,
            actor: { hp: 80, maxHp: 80, level: 1, drivingTalent: 2, footTalent: 1 },
            driver: { actorId: HERO, vehicleId: TANK, mode: 'drive' },
        });
        this.ecs.create({
            identity: { persistentId: TANK, kind: 'vehicle', templateId: 'vehicle.reclaimed_tank' }, position,
            vehicle: { sp: 20, maxSp: 100, mainGun: 'item.first_main_gun', secondaryGun: null, special: null, chassis: 'part.first_chassis', engine: 'part.first_engine', control: 'part.first_control', ammo: 12 },
        });
        this.ecs.create({ identity: { persistentId: INVENTORY, kind: 'inventory', templateId: 'inventory.party' }, inventory: { items: [{ instanceId: 'item.toolbag.001', templateId: 'item.family_toolbag' }], money: 0 } });
        this.ecs.flush();
        this.state = {
            schemaVersion: 1, contentVersion: map.contentVersion, tick: 0, commandSequence: 0, eventSequence: 0, transitionSequence: 0,
            map: { mapId: map.id, movedDistance: 0, encounterDistance: 0, safeDistance: 0 },
            flags: {}, returnPoints: {}, pending: null,
            random: { encounter: new Random(seed).save(), battle: new Random((seed ^ 0xabc123) >>> 0).save(), loot: new Random((seed ^ 0xdef456) >>> 0).save() },
            committedBattleIds: [], rewards: {}, mapChanges: {}, battle: null, battleSequence: 0,
        };
        if (map.encounterRules) {
            const e = this.entity(INVENTORY), inventory = this.ecs.get(e, 'inventory');
            for (let i = 0; i < 3; i++) inventory.items.push({ instanceId: `start.heal.${i}`, templateId: 'item.heal' });
            for (let i = 0; i < 2; i++) inventory.items.push({ instanceId: `start.repair.${i}`, templateId: 'item.repair' });
            this.ecs.set(e, 'inventory', inventory); this.ecs.flush();
        }
    }
    snapshot(): ReadonlyData<Snapshot> { return freeze({ ...copy(this.state), ecs: this.ecs.snapshot() }); }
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
        if (!command || !['Move', 'Wait', 'ChangeTravelMode', 'Interact', 'CommitTransition', 'AbortTransition', 'BattleAction', 'FinishBattle'].includes(command.type)) return reject('Unknown command');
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
        if (command.type === 'Move' && !Object.prototype.hasOwnProperty.call(DIRECTIONS, command.direction)) return reject('Invalid direction');
        if (command.type === 'ChangeTravelMode') {
            if (command.mode !== 'walk' && command.mode !== 'drive') return reject('Invalid travel mode');
            const p = this.position();
            const parked = this.ecs.get(this.entity(TANK), 'position');
            if (command.mode === 'drive' && (parked.mapId !== p.mapId || parked.x !== p.x || parked.y !== p.y)) return reject('Return to the parked vehicle to board');
            if (!passable(this.maps[p.mapId], p, command.mode)) return reject('Travel mode blocked on this tile');
        }
        const map = this.maps[this.state.map.mapId];
        if (command.type === 'Interact') {
            const object = map.objects.find(o => o.id === command.objectId);
            const p = this.position();
            if (!object || p.x < object.x - 1 || p.x >= object.x + object.width + 1 || p.y < object.y - 1 || p.y >= object.y + object.height + 1) return reject('Object is out of reach');
        }
        this.state.commandSequence = sequence;
        this.state.tick++;
        const emit = (type: DomainEvent['type'], data: DomainEvent['data']): void => {
            events.push({ sequence: ++this.state.eventSequence, tick: this.state.tick, type, data });
        };
        if (command.type === 'Move') {
            const from = this.position();
            const delta = DIRECTIONS[command.direction];
            const to = { ...from, x: from.x + delta.x, y: from.y + delta.y, facing: command.direction };
            if (!passable(map, to, this.mode())) {
                emit('Blocked', { mapId: map.id, x: to.x, y: to.y, distance: 0 });
            } else {
                this.setPosition(to);
                this.state.map.movedDistance++;
                emit('Moved', { mapId: map.id, x: to.x, y: to.y, distance: 1, mode: this.mode() });
                // Fixed priority: story, portal, visible encounter (phase 3), random encounter (phase 3).
                const story = map.objects.find(o => o.kind === 'story' && contains(o, to) && o.flag && !this.state.flags[o.flag]);
                const portal = map.portals.find(p => p.x === to.x && p.y === to.y);
                if (story) {
                    this.state.flags[story.flag!] = true;
                    emit('Story', { id: story.id, text: story.text || story.label });
                } else if (portal && (!portal.requiresFlag || this.state.flags[portal.requiresFlag])) {
                    const safe = map.spawns[portal.returnSpawnId];
                    this.state.pending = {
                        id: ++this.state.transitionSequence, portalId: portal.id, sourceMapId: map.id,
                        targetMapId: portal.targetMapId, targetSpawnId: portal.targetSpawnId,
                        returnPoint: { ...safe, mapId: map.id },
                    };
                    emit('TransitionRequested', { transitionId: this.state.pending.id, portalId: portal.id, targetMapId: portal.targetMapId });
                } else if (map.encounterRules) {
                    encounterStep(this.ecs, this.state, map, to, emit);
                } else if (this.state.map.safeDistance > 0) {
                    this.state.map.safeDistance--;
                } else if (map.encounterZones.some(zone => zone.enabled && contains(zone, to))) {
                    // Legacy exploration content retains distance-only behavior.
                    this.state.map.encounterDistance++;
                }
            }
        } else if (command.type === 'ChangeTravelMode') {
            const entity = this.entity(HERO);
            this.ecs.set(entity, 'driver', { ...this.ecs.get(entity, 'driver'), mode: command.mode });
            if (command.mode === 'drive') this.ecs.set(this.entity(TANK), 'position', this.position());
            emit('TravelModeChanged', { mode: command.mode });
        } else if (command.type === 'Interact') {
            const object = map.objects.find(o => o.id === command.objectId)!;
            const resolved = this.state.mapChanges[map.id]?.resolvedIds || [];
            if (map.encounterRules && object.kind === 'visible-enemy' && object.encounterTableId &&
                (!object.unlockFlag || this.state.flags[object.unlockFlag]) && !resolved.includes(object.id)) {
                startBattle(this.ecs, this.state, object.encounterTableId, 'visible', object.id,
                    object.backgroundKey || 'battle.bg.r01.scrapyard', emit);
            } else if (object.id === 'facility.r01.father' && this.maps.r01_world.encounterRules) {
                const actorId = this.entity(HERO), vehicleId = this.entity(TANK);
                const actor = this.ecs.get(actorId, 'actor'), vehicle = this.ecs.get(vehicleId, 'vehicle');
                actor.hp = actor.maxHp; vehicle.sp = vehicle.maxSp; vehicle.ammo = Math.max(12, vehicle.ammo);
                this.ecs.set(actorId, 'actor', actor); this.ecs.set(vehicleId, 'vehicle', vehicle);
                this.state.flags.R01_HOME = true; this.state.map.encounterDistance = 0;
                emit('Rested', { id: object.id, text: '已向父亲报平安，HP/SP与主炮弹药已补给。可以出镇探索，挑战回收场的赏金怪。' });
            } else emit('Interaction', { id: object.id, text: resolved.includes(object.id) ? '这个特殊敌人已被击败。' : object.text || object.label });
        } else if (command.type === 'BattleAction') {
            resolveTurn(this.ecs, this.state, command.action, emit);
        } else if (command.type === 'FinishBattle') {
            const battle = this.state.battle!;
            if (battle.outcome === 'defeat') {
                const hero = this.entity(HERO), tank = this.entity(TANK);
                const actor = this.ecs.get(hero, 'actor'), vehicle = this.ecs.get(tank, 'vehicle');
                actor.hp = actor.maxHp; vehicle.sp = Math.max(1, Math.floor(vehicle.maxSp * 0.2));
                this.ecs.set(hero, 'actor', actor); this.ecs.set(tank, 'vehicle', vehicle);
                const driver = this.ecs.get(hero, 'driver'); driver.mode = 'drive'; this.ecs.set(hero, 'driver', driver); this.ecs.flush();
                const spawn = this.maps[battle.mapId].spawns[this.state.flags.R01_HOME ? 'from_town' : 'from_factory'];
                this.setPosition({ ...spawn, mapId: battle.mapId });
            }
            finishBattle(this.ecs, this.state);
            this.state.map.safeDistance = map.encounterRules?.graceSteps || 6;
            emit('BattleFinished', { battleId: battle.id, outcome: battle.outcome!, text: '返回大地图。' });
        } else if (command.type === 'CommitTransition') {
            const pending = this.state.pending!;
            this.state.returnPoints[pending.sourceMapId] = pending.returnPoint;
            const target = this.maps[pending.targetMapId];
            const point = this.state.returnPoints[target.id] || { ...target.spawns[pending.targetSpawnId], mapId: target.id };
            this.setPosition(point);
            this.state.map = { ...this.state.map, mapId: target.id, safeDistance: 2 };
            this.state.pending = null;
            emit('TransitionCommitted', { transitionId: pending.id, mapId: target.id });
        } else if (command.type === 'AbortTransition') {
            const pending = this.state.pending!;
            // Return outside the gate so retry is an intentional movement, not a callback loop.
            this.setPosition(pending.returnPoint);
            this.state.pending = null;
            emit('TransitionAborted', { transitionId: pending.id });
        }
        this.ecs.flush();
        return { ok: true, events: freeze(events), snapshot: this.snapshot() };
    }

    static restore(maps: MapRegistry, input: unknown): GameWorld {
        const data = copy(input) as Snapshot;
        if (!data || data.schemaVersion !== 1 || data.contentVersion !== maps.r01_world.contentVersion) throw new Error('Unsupported save schema/content version');
        if (data.pending !== null) throw new Error('Only stable exploration saves may be restored');
        if (data.battle !== null && data.battle !== undefined) throw new Error('Only stable exploration saves may be restored; battle is active');
        if (data.battleSequence === undefined) data.battleSequence = 0;
        if (data.battle === undefined) data.battle = null;
        for (const counter of [data.tick, data.commandSequence, data.eventSequence, data.transitionSequence, data.battleSequence, data.map?.movedDistance, data.map?.encounterDistance, data.map?.safeDistance, data.ecs?.nextEntity]) {
            if (!Number.isSafeInteger(counter) || counter < 0) throw new Error('Invalid save counter');
        }
        for (const state of Object.values(data.random || {})) if (!Number.isInteger(state) || state < 1 || state > 0xffffffff) throw new Error('Invalid random state');
        if (!data.random?.encounter || !data.random.battle || !data.random.loot) throw new Error('Missing random streams');
        if (!data.flags || !data.returnPoints || !data.mapChanges || !data.rewards || !Array.isArray(data.committedBattleIds)) throw new Error('Missing save state');
        if (!Object.values(data.flags).every(value => typeof value === 'boolean') || !Object.values(data.rewards).every(value => ['pending', 'claimed'].includes(value))) throw new Error('Invalid progress state');
        if (!data.committedBattleIds.every(id => typeof id === 'string' && id.length > 0) || new Set(data.committedBattleIds).size !== data.committedBattleIds.length) throw new Error('Invalid battle settlement IDs');
        for (const [mapId, changes] of Object.entries(data.mapChanges)) if (!maps[mapId] || !Array.isArray(changes.resolvedIds) || !changes.resolvedIds.every(id => typeof id === 'string')) throw new Error('Invalid map changes');
        const world = new GameWorld(maps);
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
        const validatePosition = (p: Position, mode: TravelMode): void => {
            if (!p || !maps[p.mapId] || !passable(maps[p.mapId], p, mode) || !Object.prototype.hasOwnProperty.call(DIRECTIONS, p.facing)) throw new Error('Invalid saved map position');
        };
        const p = world.ecs.get(hero, 'position');
        const parked = world.ecs.get(world.entity(TANK), 'position');
        validatePosition(p, driver.mode);
        validatePosition(parked, 'drive');
        if (p.mapId !== data.map.mapId || (driver.mode === 'drive' && JSON.stringify(p) !== JSON.stringify(parked))) throw new Error('Inconsistent map/driver positions');
        Object.entries(data.returnPoints).forEach(([mapId, point]) => { if (mapId !== point.mapId) throw new Error('Return point map mismatch'); validatePosition(point, 'drive'); if (maps[mapId].portals.some(portal => portal.x === point.x && portal.y === point.y)) throw new Error('Return point overlaps portal'); });
        const inventory = world.ecs.get(world.entity(INVENTORY), 'inventory');
        if (!Number.isSafeInteger(inventory.money) || inventory.money < 0 || !Array.isArray(inventory.items) || !inventory.items.every(item => typeof item.instanceId === 'string' && item.instanceId.length > 0 && typeof item.templateId === 'string' && item.templateId.length > 0) || new Set(inventory.items.map(item => item.instanceId)).size !== inventory.items.length) throw new Error('Invalid inventory');
        const { ecs: _ecs, ...state } = data;
        world.state = state;
        return world;
    }
}
