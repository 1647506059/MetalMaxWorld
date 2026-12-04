import type { MapDefinition, MapObject, TravelMode } from '../../content/definitions/MapDefinition';
import { contains, movementBarrier, portalAt } from '../../content/definitions/MapDefinition';
import { H07_EVENT, WINDLOCK_KEEPER, WINDLOCK_PATROL } from '../../content/definitions/BattleDefinition';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { collectInventoryItems } from '../InventoryOwnership';
import type { Components, InteractionLine, LiftTravelData, Position, Snapshot } from '../contracts/Contracts';
import { HERO, INVENTORY } from '../contracts/Contracts';
import { RIVETJAW_COLLECTION, chapterInteractionLines, chapterLine, chapterSpeech, inspectObject, rivetjawStatus } from '../ChapterDialogue';
import { requireEntity } from '../ecs/EntityQueries';
import type { ReadonlyData, World } from '../ecs/World';
import { startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { linkedVehicleEntity, travelPosition } from './TravelSystem';

export const FIRST_BOSS = H07_EVENT;
export const LAB_CABLE = 'chapter.r01.hazard';
const LAB_LIFT = 'chapter.r01.collapse';
const LAB_LIFT_RETURN = 'chapter.r01.lift_return';

export function southRoadObjective(snapshot: ReadonlyData<Snapshot>): string | undefined {
    const flags=snapshot.flags;
    if (!flags.R01_HOME) return;
    if (!flags.PARTY_MECHANIC) return chapterLine(flags.TIDEWORKS_PUMP_CLEAR ? 'south-road.mechanic-return'
        : flags.TIDEWORKS_MECHANIC_MET ? 'south-road.mechanic-clear' : 'south-road.mechanic');
    if (!flags.PARTY_FIGHTER) return chapterLine('south-road.fighter');
    const cleared = snapshot.mapChanges.r03_windlock?.resolvedIds;
    if (!cleared?.includes(WINDLOCK_PATROL)) return chapterLine('south-road.clear-track');
    return chapterLine(cleared.includes(WINDLOCK_KEEPER) ? 'south-road.keeper-cleared' : 'south-road.keeper-ready');
}

export function settleSouthRoadBattle(state: GameState): string | undefined {
    const battle=state.battle;
    if (battle?.outcome !== 'victory') return;
    if (battle.sourceObjectId === WINDLOCK_PATROL) {
        state.flags.WINDLOCK_PATROL_CLEAR = true;
        return chapterLine('south-road.keeper-ready');
    }
    if (battle.sourceObjectId === WINDLOCK_KEEPER) {
        state.flags.WINDLOCK_KEEPER_CLEAR = true;
        return chapterLine('south-road.keeper-cleared');
    }
    if (battle.sourceObjectId==='enemy.r02.scrap' && !state.flags.TIDEWORKS_PUMP_CLEAR) {
        state.flags.TIDEWORKS_PUMP_CLEAR=true;
        return chapterLine('south-road.pump-cleared');
    }
}

export function chapterObjective(snapshot: ReadonlyData<Snapshot>): string {
    const f = snapshot.flags;
    const driving = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)?.components.driver?.mode === 'drive';
    if (['r02_tideworks','r03_windlock'].includes(snapshot.map.mapId)) {
        const objective=southRoadObjective(snapshot);
        if (objective) return objective;
    }
    const bounty = rivetjawStatus(snapshot);
    if (bounty !== 'before-home') {
        if (bounty === 'claimed') return chapterLine('bounty.objective.claimed');
        if (bounty === 'pending') return RIVETJAW_COLLECTION;
        return chapterLine(f.R01_BOUNTY_NOTICE ? 'bounty.objective.wanted' : 'bounty.objective.unseen');
    }
    if (f.R01_WAKE && !f.R01_SURFACE) {
        if (!f.R01_TOOLBAG) return '调查东面的工具包（E），取回补给';
        if (!f.R01_ALARM) return '向东走近隔离观察窗';
        if (!f.R01_BULKHEAD) return '用工具包维修破裂电缆（E），恢复隔离门供电';
        if (!f.R01_FALL) return '穿过隔离门，走进升降台前往上层维护库';
        if (!f.R01_POWER) return '调查库房北墙的备用供电开关（E）';
        if (!f.R01_FIRST_TANK) return '调查战车东南侧的车辆状态终端（E）';
        if (!f.R01_H07_BATTLE) {
            if (!driving) return '靠近归途，按 V 登车';
            return snapshot.map.mapId === 'r01_lab' ? '向东驶入转运闸门' : '驾车向东迎击 H-07，使用主炮';
        }
        if (!f.R01_FACTORY_OPEN) return '在装配层停车（V），步行进北侧维修间开闸（E）';
        return '回到战车上，沿装配层东侧的地表坡道驶出';
    }
    if (!f.R01_FATHER_NEWS) return '沿工厂外的旧路向南，寻找回收工';
    if (snapshot.map.mapId === 'r01_town') return '从镇西南的门进入父亲修理铺';
    if (snapshot.map.mapId === 'r01_town_room_father') return '在修理铺下车，与父亲交谈（E）';
    return '沿路向东，到锈河镇的父亲修理铺报平安';
}

function giveItems(ecs: World<Components>, source: string, items: readonly string[]): boolean {
    const entity = requireEntity(ecs,INVENTORY,'inventory'), inventory = ecs.get(entity,'inventory');
    const vehicleId = ecs.get(requireEntity(ecs,HERO,'driver'),'driver').vehicleId;
    const collected=collectInventoryItems(inventory.items,source,items,vehicleId);
    if (!collected) return false;
    inventory.items=collected;
    ecs.set(entity,'inventory',inventory);
    ecs.flush();
    return true;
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
    if (object.id === 'story.r01.townsperson') {
        const speaker = 'npc.r01.world.recycler';
        if (!state.flags.R01_FATHER_NEWS) {
            state.flags.R01_FATHER_NEWS = true;
            const text = map.encounterRules ? chapterLine('townsperson.first') : object.text || object.label;
            const lines = map.encounterRules ? chapterInteractionLines('townsperson.first') : [chapterSpeech(speaker, text)];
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
        if (!state.flags.R01_BULKHEAD) say('先维修破裂电缆，让升降台和隔离门恢复供电。');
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
    let repairNote = '';
    if (object.id === 'chapter.r01.factory_switch') {
        const driver = requireEntity(ecs, HERO, 'driver');
        const tank = linkedVehicleEntity(ecs, driver), vehicle = ecs.get(tank, 'vehicle');
        if (ecs.get(tank, 'position').mapId === map.id && vehicle.wear) {
            vehicle.wear = 0; ecs.set(tank, 'vehicle', vehicle); ecs.flush();
            repairNote = '维修台已修复停在装配层的战车部件。';
        }
    }
    if (object.flag && state.flags[object.flag]) {
        say((object.repeatText || '已经调查过这里。') + repairNote);
        return true;
    }
    if (object.id === FIRST_BOSS) {
        if (state.flags.R01_H07_BATTLE) say('损坏的束具躺在轨道旁，通往装配层的路已经开放。');
        else startBattle(ecs, state, object.encounterTableId!, 'visible', FIRST_BOSS, object.backgroundKey!, emit);
        return true;
    }
    const items = chapterProgress.grants[object.id] || object.grantItems;
    if (items && !giveItems(ecs,object.id,items)) {
        say('对应库存没有空位，物资留在原处。');
        return true;
    }
    if (object.flag) state.flags[object.flag] = true;
    if (items) recordCollectedPickup(state,map.id,object);
    if (object.teleportSpawnId) moveTo({ ...map.spawns[object.teleportSpawnId], mapId: map.id });
    const text = (object.text || object.label) + repairNote;
    emit(object.flag || object.teleportSpawnId ? 'Story' : 'Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
    return true;
}

export function recoverFirstBattleEvidence(ecs: World<Components>, state: GameState): void {
    if (!state.flags.R01_H07_BATTLE || state.flags.R01_EVIDENCE) return;
    giveItems(ecs, 'chapter.r01.evidence', chapterProgress.grants['chapter.r01.evidence']);
    state.flags.R01_EVIDENCE = true;
}

export function visitFather(ecs: World<Components>, state: GameState, mode: TravelMode, emit: Emit): void {
    const id = 'facility.r01.father';
    const reply = (type: 'Interaction' | 'Rested', text: string, lines: readonly InteractionLine[] = [{ kind: 'narration', text }]) =>
        emit(type, { id, text }, { mapId: state.map.mapId, objectId: id, lines });
    if (!state.flags.R01_FATHER_NEWS) {
        reply('Interaction', chapterLine('father.before-news'));
        return;
    }
    if (state.flags.R01_WAKE && mode === 'drive') {
        reply('Interaction', chapterLine('father.drive'));
        return;
    }
    const hero = requireEntity(ecs, HERO, 'actor', 'driver'), actor = ecs.get(hero, 'actor');
    actor.hp = actor.maxHp;
    ecs.set(hero, 'actor', actor);
    if (state.flags.R01_HOME) {
        reply('Rested', chapterLine('father.rest'), chapterInteractionLines('father.rest'));
        return;
    }
    const tank = linkedVehicleEntity(ecs, hero), vehicle = ecs.get(tank, 'vehicle');
    const parked = ecs.get(tank, 'position');
    const inTown = parked.mapId === state.map.mapId;
    state.flags.R01_HOME = true;
    state.map.encounterDistance = 0;
    const vehicleLine = inTown ? chapterLine('father.home-vehicle', { sp: vehicle.sp, maxSp: vehicle.maxSp, ammo: vehicle.ammo })
        : chapterLine('father.homeless-vehicle');
    const text = chapterLine('father.home') + vehicleLine + chapterLine('father.home-end');
    reply('Rested', text, [...chapterInteractionLines('father.home'), { kind: 'narration', text: vehicleLine },
        ...chapterInteractionLines('father.home-end')]);
}
