import { hubEnding } from './NorthernHub';
import type { MapDefinition, MapObject, TravelMode } from '../../content/definitions/MapDefinition';
import { contains, FACTORY_CABINET, movementBarrier, portalAt } from '../../content/definitions/MapDefinition';
import { HUB_DISPATCHER, H07_EVENT, WINDLOCK_KEEPER, WINDLOCK_PATROL } from '../../content/definitions/BattleDefinition';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { inventoryOwner, pickupContents, planInventoryPickup } from '../InventoryOwnership';
import type { Components, InteractionLine, LiftTravelData, Position, Snapshot } from '../contracts/Contracts';
import { HERO, INVENTORY, TANK } from '../contracts/Contracts';
import { RIVETJAW_COLLECTION, chapterInteractionLines, chapterLine, chapterSpeech, inspectObject, rivetjawStatus } from '../ChapterDialogue';
import { requireEntity } from '../ecs/EntityQueries';
import type { ReadonlyData, World } from '../ecs/World';
import { startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { recovered20mm, vehicleName } from './VehicleSystem';
import { linkedVehicleEntity, travelPosition } from './TravelSystem';
import { settleSouthernContract, southernObjective } from './SouthernRoute';
import { restorePartyHp } from './FieldSites';
import { firstTankName, HUNTER_RECYCLER } from '../HunterStart';

export const FIRST_BOSS = H07_EVENT;
export const LAB_CABLE = 'chapter.r01.hazard';
const LAB_LIFT = 'chapter.r01.collapse';
const LAB_LIFT_RETURN = 'chapter.r01.lift_return';

export function southRoadObjective(snapshot: ReadonlyData<Snapshot>): string | undefined {
    const flags=snapshot.flags;
    if (!flags.R01_HOME || (flags.R01_HUNTER_START && !flags.R01_HUNTER_BOARDED && !flags.TIDEWORKS_MECHANIC_MET && !flags.PARTY_MECHANIC)) return;
    if (!flags.PARTY_MECHANIC) return chapterLine(flags.TIDEWORKS_PUMP_CLEAR ? 'south-road.mechanic-return'
        : flags.TIDEWORKS_MECHANIC_MET ? 'south-road.mechanic-clear' : 'south-road.mechanic');
    if (!flags.PARTY_FIGHTER) return chapterLine('south-road.fighter');
    if (flags.R03_BELL_HUNG) return chapterLine('south-road.bell-hung');
    if (flags.R03_RESCUE_COMPLETE) return chapterLine('side.bell.deliver');
    if (flags.R03_RESCUE_STARTED) return chapterLine('side.rescue.escort');
    const cleared = snapshot.mapChanges.r03_windlock?.resolvedIds;
    if (!cleared?.includes(WINDLOCK_PATROL)) return chapterLine('south-road.clear-track');
    if (!cleared.includes(WINDLOCK_KEEPER)) return chapterLine('south-road.keeper-ready');
    return chapterLine(flags.R03_SENTRY_DISABLED ? 'south-road.keeper-cleared' : 'south-road.keeper-power');
}

export function settleSouthRoadBattle(state: GameState): string | undefined {
    const battle=state.battle;
    if (battle?.outcome !== 'victory') return;
    if (battle.sourceObjectId===HUB_DISPATCHER) {
        state.flags.HUB_CLEAR=true;
        return chapterLine('hub.victory');
    }
    const local=settleSouthernContract(state);
    if (local) return local;
    if (battle.sourceObjectId === WINDLOCK_PATROL) {
        state.flags.WINDLOCK_PATROL_CLEAR = true;
        return chapterLine('south-road.keeper-ready');
    }
    if (battle.sourceObjectId === WINDLOCK_KEEPER) {
        state.flags.WINDLOCK_KEEPER_CLEAR = true;
        return chapterLine(state.flags.R03_SENTRY_DISABLED ? 'south-road.keeper-cleared' : 'south-road.keeper-power');
    }
    if (battle.sourceObjectId==='enemy.r02.scrap' && !state.flags.TIDEWORKS_PUMP_CLEAR) {
        state.flags.TIDEWORKS_PUMP_CLEAR=true;
        return chapterLine('south-road.pump-cleared');
    }
}

export function chapterObjective(snapshot: ReadonlyData<Snapshot>): string {
    const f = snapshot.flags;
    const local=southernObjective(snapshot.map.mapId,f);
    if (local) return local;
    const driving = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)?.components.driver?.mode === 'drive';
    if (f.R01_HUNTER_START && !f.R01_HUNTER_BOARDED) {
        if (f.R01_FIRST_TANK) return chapterLine('hunter.objective.board', {vehicle: firstTankName(snapshot)});
        if (!f.R01_HUNTER_BRIEFED && snapshot.map.mapId === 'r01_town_room_father') {
            return chapterLine('hunter.objective.father');
        }
        return chapterLine('hunter.objective.recycler');
    }
    if (['r02_tideworks','r03_windlock'].includes(snapshot.map.mapId)) {
        const objective=southRoadObjective(snapshot);
        if (objective) return objective;
    }
    const bounty = rivetjawStatus(snapshot);
    if (bounty !== 'before-home') {
        if (bounty === 'claimed') return southRoadObjective(snapshot) ?? chapterLine('bounty.objective.claimed');
        if (bounty === 'pending') return RIVETJAW_COLLECTION;
        if (f.R01_BOUNTY_NOTICE) return chapterLine('bounty.objective.wanted');
        const southStarted=f.TIDEWORKS_MECHANIC_MET || f.TIDEWORKS_PUMP_CLEAR || f.PARTY_MECHANIC;
        return chapterLine(southStarted ? 'bounty.objective.guild' : 'bounty.objective.unseen');
    }
    if (f.R01_WAKE && !f.R01_SURFACE) {
        if (!f.R01_TOOLBAG) return '调查东面的工具包（E），取回补给';
        if (!f.R01_ALARM) return '向东走近隔离观察窗';
        if (!f.R01_BULKHEAD) return '用工具包维修破裂电缆（E），恢复隔离门供电';
        if (!f.R01_FALL) return '穿过隔离门，走进升降台前往上层维护库';
        if (!f.R01_POWER) return '调查库房北墙的备用供电开关（E）';
        if (!f.R01_FIRST_TANK) return '调查战车东南侧的车辆状态终端（E）';
        if (!f.R01_H07_BATTLE) {
            if (!driving) {
                const tank=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===TANK)?.components.position;
                if (snapshot.map.mapId==='r01_lab' && tank?.mapId==='r01_factory')
                    return '穿过东侧转运闸门，回装配层找车（V）';
                return `靠近${firstTankName(snapshot)}，按 V 登车`;
            }
            return snapshot.map.mapId === 'r01_lab' ? '向东驶入转运闸门' : '驾车向东迎击 H-07，使用主炮';
        }
        if (snapshot.map.mapId !== 'r01_factory') return '先回转运装配层，按 M 查看路线';
        if (!f.R01_FACTORY_OPEN) return driving ? '按 M 找北侧维修间，窄道前按 V 下车' : '步行到维修间，面向手摇开关按 E 开闸';
        return driving ? '沿装配层东侧的地表坡道驶出' : '地表闸门已开，按 M 找车，靠近后按 V 登车';
    }
    if (snapshot.map.mapId === 'r01_factory') return driving ? '沿东侧地表坡道返回旧路' : '回到战车旁按 V 登车，从地表坡道返回旧路';
    if (!f.R01_FATHER_NEWS) return '沿工厂外的旧路向南，寻找回收工';
    if (snapshot.map.mapId === 'r01_town') return '从镇西南的门进入父亲修理铺';
    if (snapshot.map.mapId === 'r01_town_room_father') return driving ? '在修理铺下车，与父亲交谈（E）' : '靠近父亲，面向他按 E 报平安';
    return '沿路向东，到锈河镇的父亲修理铺报平安';
}

/** Returns the full bin's name on failure. Nothing is taken from a partial bundle. */
function tryGiveItems(ecs: World<Components>, source: string, items: readonly string[]): string | undefined {
    const entity = requireEntity(ecs,INVENTORY,'inventory'), inventory = ecs.get(entity,'inventory');
    const vehicleId = ecs.get(requireEntity(ecs,HERO,'driver'),'driver').vehicleId;
    const pickup = planInventoryPickup(inventory.items,source,items,vehicleId);
    if (!pickup.items) return pickup.full;
    inventory.items = pickup.items;
    ecs.set(entity,'inventory',inventory);
    ecs.flush();
}

export function recordCollectedPickup(state: Pick<GameState, 'flags' | 'mapChanges'>, mapId: string, object: MapObject): void {
    if (!object.pickup || !object.flag || !state.flags[object.flag]) return;
    const changes = state.mapChanges[mapId] ?? (state.mapChanges[mapId] = { resolvedIds: [] });
    if (!changes.resolvedIds.includes(object.id)) changes.resolvedIds.push(object.id);
}

/** Both walking over an event and pressing interact resolve the same one-shot operation. */
export function interactChapter(ecs: World<Components>, state: GameState, map: MapDefinition,
    object: MapObject, mode: TravelMode, moveTo: (point: Position) => void, emit: Emit, approach?: Position): boolean {
    if (object.id === 'landmark.r01.relief_memorial') {
        const text = state.flags.RELIEF_MEMORIAL ? object.text || object.label : '墙上还留着一块空地。';
        emit('Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
        return true;
    }
    if (object.id === HUNTER_RECYCLER) {
        const speaker = 'npc.r01.world.recycler';
        if (state.flags.R01_HUNTER_START) {
            if (state.flags.R01_HUNTER_BOARDED) {
                const bounty = rivetjawStatus(state);
                const line = bounty === 'pending' ? 'hunter.recycler-report'
                    : state.flags.R03_BELL_HUNG ? 'hunter.recycler-bell'
                    : bounty === 'claimed' ? 'hunter.recycler-clear'
                    : state.flags.R01_BOUNTY_NOTICE ? 'hunter.recycler-hunt' : 'hunter.recycler-road';
                const vehicle = ecs.get(requireEntity(ecs, TANK, 'vehicle'), 'vehicle');
                const text = chapterLine(line, { vehicle: vehicleName(vehicle) });
                emit('Interaction', { id: object.id, text }, { mapId: map.id, objectId: object.id, lines: [chapterSpeech(speaker, text)] });
                return true;
            }
            const first = !state.flags.R01_FIRST_TANK;
            const lineId = first ? 'hunter.recycler' : 'hunter.recycler-repeat';
            if (first) {
                state.flags.R01_FIRST_TANK = true;
                // The recycler opened the surface ramp while hauling the old tank out.
                state.flags.R01_SURFACE = true;
                state.flags.R01_FACTORY_OPEN = true;
                state.map.encounterDistance = 0;
            }
            const data = { id: object.id, text: chapterLine(lineId), ...(first ? { vehicleId: TANK } : {}) };
            emit(first ? 'Story' : 'Interaction', data, { mapId: map.id, objectId: object.id, lines: chapterInteractionLines(lineId, state.heroName) });
            return true;
        }
        if (!state.flags.R01_FATHER_NEWS) {
            state.flags.R01_FATHER_NEWS = true;
            const text = map.encounterRules ? chapterLine('townsperson.first') : object.text || object.label;
            const lines = map.encounterRules ? chapterInteractionLines('townsperson.first', state.heroName) : [chapterSpeech(speaker, text)];
            emit('Story', { id: object.id, text }, { mapId: map.id, objectId: object.id, lines });
        } else {
            const text = chapterLine(state.flags.R01_HOME ? 'townsperson.after-home' : 'townsperson.revisit');
            emit('Interaction', { id: object.id, text }, { mapId: map.id, objectId: object.id, lines: [chapterSpeech(speaker, text)] });
        }
        return true;
    }
    if (object.id !== FIRST_BOSS && !object.id.startsWith('chapter.r01.')) return false;
    const say = (text: string): void => emit('Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
    if (object.id === LAB_CABLE) {
        if (state.flags.R01_BULKHEAD) say(object.repeatText || '电缆已经接好，隔离门保持开启。');
        else if (mode !== 'walk') say('先下车，再靠近破裂电缆。');
        else if (!state.flags.R01_TOOLBAG) say('维修电缆需要工具包，先回准备室取工具。');
        else if (!state.flags.R01_ALARM) say('先去隔离观察窗确认故障。');
        else {
            state.flags.R01_BULKHEAD = true;
            say(object.text || '你切断短路支线，用工具包接好控制线。隔离门恢复供电并打开。');
        }
        return true;
    }
    if (object.id === LAB_LIFT || object.id === LAB_LIFT_RETURN) {
        const down = object.id === LAB_LIFT_RETURN;
        const upperOpen = state.flags.R01_FALL;
        if (!state.flags.R01_BULKHEAD) say(state.flags.R01_HUNTER_START
            ? chapterLine('hunter.field.lift-off') : '先维修破裂电缆，让升降台和隔离门恢复供电。');
        else if (down && !upperOpen) say('先搭乘下层升降台，打开上层通道。');
        else if (mode !== 'walk') say('按 V 停车下车，再步行搭乘升降台。');
        else {
            const from = travelPosition(ecs, HERO);
            const target = object.teleportSpawnId && map.spawns[object.teleportSpawnId];
            const lowerExit = map.spawns.lift_lower_exit;
            const atLowerEntrance = !down && upperOpen && lowerExit && from.x === lowerExit.x && from.y === lowerExit.y;
            if (!down && !contains(object, from) && !atLowerEntrance) say('走进升降台再搭乘。');
            else if (!target || contains(object, target) || portalAt(map, target) || movementBarrier(map, target, 'walk', state.flags))
                say('升降台暂时无法到站。');
            else {
                const entry = map.spawns[down ? 'lift_upper_cabin' : 'lift_lower_cabin'] || from;
                const exit = map.spawns[down ? 'lift_lower_cabin' : 'lift_upper_cabin'] || target;
                const start = approach || from;
                const data: LiftTravelData = {
                    id: object.id, mapId: map.id, direction: down ? 'down' : 'up', revealsUpper: !down && !upperOpen,
                    approachX: start.x, approachY: start.y,
                    fromX: from.x, fromY: from.y, fromFacing: from.facing, entryX: entry.x, entryY: entry.y,
                    exitX: exit.x, exitY: exit.y, toX: target.x, toY: target.y, toFacing: target.facing,
                    text: !down && upperOpen ? object.repeatText || '升降台到达上层维护库。'
                        : object.text || (down ? '升降台到达下层。' : '升降台到达上层维护库。'),
                };
                if (!down) state.flags.R01_FALL = true;
                if (state.map.travelRemainder !== undefined) state.map.travelRemainder = 0;
                moveTo({ ...target, mapId: map.id });
                emit('LiftTravel', data);
            }
        }
        return true;
    }
    if ((object.requiresFlag && !state.flags[object.requiresFlag]) || (object.requiresMode && object.requiresMode !== mode)) {
        say(object.requiresMode && object.requiresMode !== mode
            ? object.requiresMode === 'drive' ? '这里需要驾驶战车。' : '车体进不去，先下车步行调查。'
            : '这里还没有准备好，先完成当前目标。');
        return true;
    }
    const items = chapterProgress.grants[object.id] || object.grantItems;
    if (object.id === 'chapter.r01.factory_switch' && object.flag) {
        const open = !!state.flags[object.flag];
        const driver = requireEntity(ecs, HERO, 'driver');
        const tank = linkedVehicleEntity(ecs, driver), vehicle = ecs.get(tank, 'vehicle');
        const repair = ecs.get(tank, 'position').mapId === map.id && !!vehicle.wear;
        if (repair) {
            vehicle.wear = 0; ecs.set(tank, 'vehicle', vehicle); ecs.flush();
        }
        // An already open gate (including the recycler's route) only offers an explicitly unclaimed bundle.
        const take = items?.length && (!open || state.flags.R01_FACTORY_SUPPLIES_WAITING);
        state.flags[object.flag] = true;
        if (!take) {
            say((object.repeatText || '地表闸门已开。') + (repair ? chapterLine('lab.switch.repaired') : ''));
            return true;
        }
        const full = tryGiveItems(ecs, object.id, items);
        if (full) state.flags.R01_FACTORY_SUPPLIES_WAITING = true;
        else delete state.flags.R01_FACTORY_SUPPLIES_WAITING;
        const receipt = full ? chapterLine('lab.switch.full',{bin:full})
            : chapterLine('lab.switch.received',{items:pickupContents(items)});
        const text = (repair ? chapterLine('lab.switch.repaired') + '　' : '') + receipt;
        emit(open ? 'Interaction' : 'Story', {id:object.id, text, operated:!open, received:!full}, inspectObject(map.id,object,text));
        return true;
    }
    if (object.id === FACTORY_CABINET && object.flag && items?.length) {
        const empty = state.flags[object.flag];
        const full = empty ? undefined : tryGiveItems(ecs,object.id,items);
        const opened = !empty && !full;
        if (opened) state.flags[object.flag] = true;
        const text = empty ? chapterLine('field.cabinet.empty') : full ? chapterLine('field.cabinet.full',{bin:full})
            : chapterLine('field.cabinet.take',{items:pickupContents(items)});
        emit('Interaction',{id:object.id,text,opened,waitingSupply:!!full},inspectObject(map.id,object,text));
        return true;
    }
    if (object.flag && state.flags[object.flag]) {
        say(object.repeatText || '已经调查过这里。');
        return true;
    }
    if (object.id === FIRST_BOSS) {
        if (state.flags.R01_H07_BATTLE) say('损坏的束具躺在轨道旁，通往装配层的路已经开放。');
        else startBattle(ecs, state, object.encounterTableId!, 'visible', FIRST_BOSS, object.backgroundKey!, emit);
        return true;
    }
    const full = items && tryGiveItems(ecs,object.id,items);
    if (full) {
        say('对应库存没有空位，物资留在原处。');
        return true;
    }
    if (object.flag) state.flags[object.flag] = true;
    if (object.id === 'chapter.r01.power' && state.flags.R01_HUNTER_START) state.flags.R01_BULKHEAD = true;
    if (object.id === 'chapter.r01.record') state.flags.R01_RECORD = true;
    if (items) recordCollectedPickup(state,map.id,object);
    if (object.teleportSpawnId) moveTo({ ...map.spawns[object.teleportSpawnId], mapId: map.id });
    const text = object.text || object.label;
    emit(object.flag || object.teleportSpawnId ? 'Story' : 'Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
    return true;
}

export function recoverFirstBattleEvidence(ecs: World<Components>, state: GameState): void {
    if (!state.flags.R01_H07_BATTLE || state.flags.R01_EVIDENCE) return;
    tryGiveItems(ecs, 'chapter.r01.evidence', chapterProgress.grants['chapter.r01.evidence']);
    state.flags.R01_EVIDENCE = true;
}

export function visitFather(ecs: World<Components>, state: GameState, map: MapDefinition, mode: TravelMode, emit: Emit): void {
    const id = 'facility.r01.father';
    const reply = (type: 'Interaction' | 'Rested', text: string, lines: readonly InteractionLine[] = [{ kind: 'narration', text }]) =>
        emit(type, { id, text }, { mapId: state.map.mapId, objectId: id, lines });
    if (!state.flags.R01_FATHER_NEWS) {
        reply('Interaction', chapterLine('father.before-news'));
        return;
    }
    if ((state.flags.R01_WAKE || state.flags.R01_HUNTER_START) && mode === 'drive') {
        reply('Interaction', chapterLine('father.drive'));
        return;
    }
    const hero = requireEntity(ecs, HERO, 'driver');
    restorePartyHp(ecs);
    if (state.flags.R01_HUNTER_START && !state.flags.R01_FIRST_TANK) {
        if (state.flags.R01_HUNTER_BRIEFED) {
            const text = chapterLine('hunter.father-wait');
            const rest = chapterInteractionLines('father.rest', state.heroName).filter(line => line.kind === 'narration');
            reply('Rested', text, [chapterSpeech('npc.r01.town.father', text), ...rest]);
            return;
        }
        state.flags.R01_HUNTER_BRIEFED = true;
        reply('Rested', chapterLine('hunter.father'), chapterInteractionLines('hunter.father', state.heroName));
        return;
    }
    const nearby = (mapId: string) => mapId === map.id || mapId === map.parentTownId;
    const tank = linkedVehicleEntity(ecs,hero);
    let inspected = tank;
    const conversation: InteractionLine[] = [];
    if (state.flags.R01_20MM_REWARD && !state.flags.R01_FATHER_GUN_CHECK) {
        const bag = ecs.get(requireEntity(ecs,INVENTORY,'inventory'),'inventory');
        const packed = bag.items.find(item=>item.templateId===recovered20mm);
        const owner = packed && inventoryOwner(packed);
        const carrier = ecs.query('vehicle','position','identity').find(entity=>nearby(ecs.get(entity,'position').mapId)
            && (ecs.get(entity,'vehicle').secondaryGun===recovered20mm || ecs.get(entity,'identity').persistentId===owner));
        if (carrier !== undefined) {
            inspected = carrier;
            const line = chapterLine(packed ? 'father.gun-packed' : 'father.gun-mounted');
            conversation.push(chapterSpeech('npc.r01.town.father',line),...chapterInteractionLines('father.gun-origin',state.heroName));
            state.flags.R01_FATHER_GUN_CHECK = true;
        }
    }
    const ending=hubEnding(state.flags);
    if (ending && state.flags.R01_HOME) {
        const text=chapterLine('hub.father.'+ending);
        const rest=chapterInteractionLines('father.rest',state.heroName).filter(line=>line.kind==='narration');
        const flags=state.flags, father='npc.r01.town.father';
        const arrive=flags.HUB_WARD_OPEN && !flags.HUB_WARD_HOME;
        const lines:InteractionLine[]=[...conversation,chapterSpeech(father,text)];
        if (arrive) {
            flags.HUB_WARD_HOME=true;
            lines.push(chapterSpeech(father,chapterLine('hub.ward.arrive')));
            lines.push({kind:'narration',text:chapterLine(flags.R03_BELL_HUNG?'hub.home.bell':'hub.home.lamp')});
            if (flags.PARTY_MECHANIC) lines.push({kind:'narration',text:chapterLine('hub.home.wen')});
            if (flags.PARTY_FIGHTER) lines.push({kind:'narration',text:chapterLine('hub.home.qiao')});
            if (flags.GRAVEL_FREED) lines.push({kind:'narration',text:chapterLine('hub.home.seven')});
        }
        flags.HUB_HOME=true;
        reply('Rested',lines.map(row=>row.text).join('\n'),[...lines,...rest]);
        return;
    }
    if (state.flags.R01_HOME && !conversation.length) {
        reply('Rested', chapterLine('father.rest'), chapterInteractionLines('father.rest', state.heroName));
        return;
    }
    const vehicle = ecs.get(inspected,'vehicle');
    const vehicleLine = nearby(ecs.get(inspected,'position').mapId) ? chapterLine('father.home-vehicle',
        { vehicle:vehicleName(vehicle), sp:vehicle.sp, maxSp:vehicle.maxSp, ammo:vehicle.ammo }) : chapterLine('father.homeless-vehicle');
    const inspection: InteractionLine[] = [{kind:'narration',text:vehicleLine},...conversation];
    const summary = vehicleLine + (conversation.length ? chapterLine('father.gun-origin') : '');
    if (state.flags.R01_HOME) {
        const rest = chapterInteractionLines('father.rest',state.heroName).filter(line=>line.kind==='narration');
        reply('Rested',summary+rest.map(line=>line.text).join(''),[...inspection,...rest]);
        return;
    }
    state.flags.R01_HOME = true;
    state.map.encounterDistance = 0;
    const text = chapterLine('father.home') + summary + chapterLine('father.home-end');
    reply('Rested', text, [...chapterInteractionLines('father.home', state.heroName), ...inspection,
        ...chapterInteractionLines('father.home-end', state.heroName)]);
}
