import type { MapDefinition, MapObject, TravelMode } from '../../content/definitions/MapDefinition';
import { H07_EVENT } from '../../content/definitions/BattleDefinition';
import type { Components, Position, Snapshot } from '../contracts/Contracts';
import { HERO } from '../contracts/Contracts';
import { RIVETJAW_COLLECTION, rivetjawStatus } from '../ChapterDialogue';
import type { ReadonlyData, World } from '../ecs/World';
import { startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';

export const FIRST_BOSS = H07_EVENT;

export function chapterObjective(snapshot: ReadonlyData<Snapshot>): string {
    const f = snapshot.flags;
    const driving = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)?.components.driver?.mode === 'drive';
    const bounty = rivetjawStatus(snapshot);
    if (bounty !== 'before-home') {
        if (bounty === 'claimed') return '第一章已完成 · 自由探索锈河地区';
        if (bounty === 'pending') return RIVETJAW_COLLECTION;
        if (f.R01_BOUNTY_NOTICE) return '第一章已完成 · 沿镇北回收场支路寻找铆牙';
        return '第一章已完成 · 到猎人公会打听铆牙';
    }
    if (f.R01_WAKE && !f.R01_SURFACE) {
        if (!f.R01_TOOLBAG) return '调查东面的工具包（E），取回补给';
        if (!f.R01_ALARM) return '向东穿过维修门，走近隔离观察窗';
        if (!f.R01_BULKHEAD) return '到观察廊东侧，放下维修隔离门（E）';
        if (!f.R01_FALL) return '沿维护道向东，逃往旧升降台';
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
    if (snapshot.map.mapId === 'r01_town') return '去镇西南的父亲修理铺，下车后交谈（E）';
    return '沿路向东，到锈河镇的父亲修理铺报平安';
}

function giveItems(ecs: World<Components>, source: string, items: string[]): void {
    const entity = ecs.query('inventory')[0], inventory = ecs.get(entity, 'inventory');
    items.forEach((templateId, i) => inventory.items.push({ instanceId: source + '.' + i, templateId }));
    ecs.set(entity, 'inventory', inventory);
    ecs.flush();
}

/** Both walking over an event and pressing interact resolve the same one-shot operation. */
export function interactChapter(ecs: World<Components>, state: GameState, map: MapDefinition,
    object: MapObject, mode: TravelMode, moveTo: (point: Position) => void, emit: Emit): boolean {
    if (object.id === 'story.r01.townsperson') {
        if (!state.flags.R01_FATHER_NEWS) {
            state.flags.R01_FATHER_NEWS = true;
            emit('Story', { id: object.id, text: map.encounterRules
                ? '回收工：你可算出来了！你爹找了好几天。沿旧路向东过桥，到锈河镇西南的修理铺报个平安。'
                : object.text || object.label });
        } else emit('Interaction', { id: object.id, text: state.flags.R01_HOME
            ? '回收工：听说你到家了。你爹这下能睡个整觉。你要往废料场去，我能指一条路。'
            : '回收工：你爹回铺子等消息去了。过桥往东，进锈河镇走西南边，瞧见修理铺就进去。' });
        return true;
    }
    if (object.id !== FIRST_BOSS && !object.id.startsWith('chapter.r01.')) return false;
    const say = (text: string): void => emit('Interaction', { id: object.id, text });
    if ((object.requiresFlag && !state.flags[object.requiresFlag]) || (object.requiresMode && object.requiresMode !== mode)) {
        say(object.requiresMode && object.requiresMode !== mode
            ? object.requiresMode === 'drive' ? '这里需要驾驶战车。' : '车体进不去，先下车步行调查。'
            : '这里还没有准备好，先完成当前目标。');
        return true;
    }
    let repairNote = '';
    if (object.id === 'chapter.r01.factory_switch') {
        const tank = ecs.query('vehicle')[0], vehicle = ecs.get(tank, 'vehicle');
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
    if (object.flag) state.flags[object.flag] = true;
    if (object.grantItems) giveItems(ecs, object.id, object.grantItems);
    if (object.id === 'chapter.r01.collapse') {
        const hero = ecs.query('actor')[0], actor = ecs.get(hero, 'actor');
        actor.hp = Math.max(1, actor.hp - 6);
        ecs.set(hero, 'actor', actor);
    }
    if (object.teleportSpawnId) moveTo({ ...map.spawns[object.teleportSpawnId], mapId: map.id });
    emit(object.flag || object.teleportSpawnId ? 'Story' : 'Interaction', { id: object.id, text: (object.text || object.label) + repairNote });
    return true;
}

export function recoverFirstBattleEvidence(ecs: World<Components>, state: GameState): void {
    if (!state.flags.R01_H07_BATTLE || state.flags.R01_EVIDENCE) return;
    giveItems(ecs, 'chapter.r01.evidence', ['item.experiment_tag', 'item.transport_mark']);
    state.flags.R01_EVIDENCE = true;
}

export function visitFather(ecs: World<Components>, state: GameState, mode: TravelMode, emit: Emit): void {
    const id = 'facility.r01.father';
    if (!state.flags.R01_FATHER_NEWS) {
        emit('Interaction', { id, text: '修理铺门上贴着寻人启事。先去回收厂外向回收工打听消息。' });
        return;
    }
    if (state.flags.R01_WAKE && mode === 'drive') {
        emit('Interaction', { id, text: '院门里传来收拾零件的声音。把车停在门前，按 V 下车，再进屋找父亲。' });
        return;
    }
    const hero = ecs.query('actor')[0], actor = ecs.get(hero, 'actor');
    actor.hp = actor.maxHp;
    ecs.set(hero, 'actor', actor);
    if (state.flags.R01_HOME) {
        emit('Rested', { id, text: '父亲：先躺一会儿。扳手我放在老地方，醒了再看车。\n' +
            '你休息到天亮，HP 已恢复。' });
        return;
    }
    const tank = ecs.query('vehicle')[0], vehicle = ecs.get(tank, 'vehicle');
    const parked = ecs.get(tank, 'position');
    const inTown = parked.mapId === state.map.mapId;
    state.flags.R01_HOME = true;
    state.map.encounterDistance = 0;
    emit('Rested', { id, text: '父亲放下扳手，握住你带着腕带的手：“回来就好。”你说起地下的事故，他替你包好伤口。'
        + (inTown ? '父亲检查了归途：装甲 ' + vehicle.sp + '/' + vehicle.maxSp + '，主炮剩 ' + vehicle.ammo + ' 发。需要补给可以去战车店。'
            : '战车停在镇外，父亲留了院中的车位。') + '\n父亲：街上要是有人塞给你一张通缉单，先去镇东北找公会问清楚。\n第一章完成。' });
}
