import { contains, interactionInReach } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { bountyLine, chapterGreeting, chapterLine, chapterSpeech, HUNTER_OFFICE, inspectObject, rivetjawStatus, RIVETJAW_NOTICE,
    scrapyardReport, SCRAPYARD_LANDMARK } from '../ChapterDialogue';
import { HERO } from '../contracts/Contracts';
import type { Command, Components, HunterOfficeAction } from '../contracts/Contracts';
import type { MapEntities } from '../ecs/MapEntities';
import type { World } from '../ecs/World';
import { claimRivetjawBounty, startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { FIRST_BOSS, interactChapter, LAB_CABLE, visitFather } from './ChapterSystem';
import { encounterStep } from './EncounterSystem';
import { interactFieldSite } from './FieldSites';
import { driverEntity, linkedVehicleEntity, relocateDriver, travelMode, travelPosition } from './TravelSystem';
import { mainGunReady } from './VehicleSystem';
import type { TravelAdvance } from './TravelSystem';

export interface FieldContext {
    ecs: World<Components>;
    state: GameState;
    map: MapDefinition;
    objects: MapEntities;
    emit: Emit;
}

type TravelEffect = (context: FieldContext, advance: TravelAdvance) => boolean;

const triggerStory: TravelEffect = ({ ecs, state, map, objects, emit }, { from, to, entered }) => {
    if (!entered) return false;
    const story = objects.within(map.id, to, 0, 'storyTrigger').find(object => object.id !== LAB_CABLE &&
        (object.flag ? !state.flags[object.flag] : !!object.teleportSpawnId));
    const moveTo = (position: typeof to) => relocateDriver(ecs, HERO, position);
    if (story) {
        if (!interactChapter(ecs, state, map, story, travelMode(ecs, HERO), moveTo, emit, from)) {
            state.flags[story.flag!] = true;
            const text = story.text || story.label;
            emit('Story', { id: story.id, text }, inspectObject(map.id, story, text));
        }
        return true;
    }
    const boss = !state.flags.R01_H07_BATTLE && objects.object(map.id, FIRST_BOSS);
    if (!boss || !contains(boss, to)) return false;
    interactChapter(ecs, state, map, boss, travelMode(ecs, HERO), moveTo, emit);
    return true;
};

const requestTransition: TravelEffect = ({ state, map, emit }, { portal }) => {
    if (!portal) return false;
    const transition = {
        id: ++state.transitionSequence, portalId: portal.id, sourceMapId: map.id,
        targetMapId: portal.targetMapId, targetSpawnId: portal.targetSpawnId,
        returnPoint: { ...map.spawns[portal.returnSpawnId], mapId: map.id },
    };
    state.pending = transition;
    emit('TransitionRequested', { transitionId: transition.id, portalId: transition.portalId, targetMapId: transition.targetMapId });
    return true;
};

const fieldBombardment: TravelEffect = ({ ecs, state, map, emit }, { to, entered }) => {
    if (!entered || !map.cannonZones || travelMode(ecs, HERO) !== 'drive') return false;
    const footprint = map.vehicleFootprint ?? 1;
    const zone = map.cannonZones.find(area => !state.flags[area.disabledFlag] &&
        to.x < area.x+area.width && to.x+footprint > area.x && to.y < area.y+area.height && to.y+footprint > area.y);
    if (!zone) return false;
    const entity = linkedVehicleEntity(ecs, driverEntity(ecs, HERO));
    const vehicle = ecs.get(entity, 'vehicle');
    const loss = Math.min(vehicle.sp, zone.damage);
    if (loss) {
        ecs.set(entity, 'vehicle', { ...vehicle, sp: vehicle.sp - loss });
        ecs.flush();
    }
    const text = zone.label + (loss ? '命中，损失 ' + loss + ' SP。' : '正在开火。战车装甲已耗尽。');
    emit('Interaction', { id: zone.id, mapId: map.id, x: to.x, y: to.y, fieldImpact: 'cannon', damage: loss, text });
    return false;
};

const checkEncounter: TravelEffect = ({ ecs, state, map, objects, emit }, { to, tileCompleted }) => {
    if (!tileCompleted) return false;
    if (map.encounterRules) {
        encounterStep(ecs, state, map, to, objects.within(map.id, to, 0, 'visibleEncounter'), emit,
            map.chunkSize ? objects.wildAt(map.id, to) : undefined);
    } else if (state.map.safeDistance > 0) {
        state.map.safeDistance--;
    } else if (map.encounterZones.some(zone => zone.enabled && contains(zone, to))) {
        state.map.encounterDistance++;
    }
    return true;
};

export const transferRouteId = 'expedition.transfer';
const activateTransfer: TravelEffect = ({ecs,state,map,emit}, {from,to,entered}) => {
    const selected = state.selectedTransfer;
    if (!entered || !selected || selected.sourceMapId !== map.id || travelMode(ecs,HERO) !== 'walk'
        || !map.objects.some(object => object.transferPad && contains(object,to))) return false;
    state.pending = {id:++state.transitionSequence,portalId:transferRouteId,sourceMapId:map.id,
        targetMapId:selected.targetMapId,targetSpawnId:'transfer',returnPoint:from};
    emit('TransitionRequested',{transitionId:state.pending.id,portalId:transferRouteId,targetMapId:selected.targetMapId});
    return true;
};
const travelEffects: readonly TravelEffect[] = [triggerStory, requestTransition, activateTransfer, fieldBombardment, checkEncounter];

/** Deliver a committed movement to the first system that handles its field effect. */
export function afterTravel(context: FieldContext, advance: TravelAdvance): void {
    for (const effect of travelEffects) if (effect(context, advance)) return;
}

export function prepareInteraction(ecs: World<Components>, state: GameState, map: MapDefinition, objects: MapEntities,
    objectId: string, action?: HunterOfficeAction): MapObject | string {
    const object = objects.object(map.id, objectId);
    const position = travelPosition(ecs, HERO);
    const footprint = travelMode(ecs,HERO) === 'drive' ? map.vehicleFootprint || 1 : 1;
    if (!object || !interactionInReach(object,position,footprint)) return '请靠近要交谈的人或调查的位置。';
    if (object.buried && (!contains(object,position) || travelMode(ecs,HERO) !== 'walk')) return '请步行到埋藏格上调查。';
    if (action !== undefined && (object.id !== HUNTER_OFFICE || !['notice', 'reward', 'report'].includes(action)))
        return '请到赏金猎人中心办理。';
    if (object.pickup && state.mapChanges[map.id]?.resolvedIds.includes(object.id)) return '已经拾取。';
    if (object.id === LAB_CABLE) {
        const horizontal = Math.max(0, object.x - position.x, position.x - (object.x + object.width - 1));
        const vertical = Math.max(0, object.y - position.y, position.y - (object.y + object.height - 1));
        if (horizontal + vertical > 1) return '请走到电缆旁再维修。';
    }
    return object;
}

function interactFieldDefense({ ecs, state, map, emit }: FieldContext, object: MapObject): boolean {
    if (!object.flag || (object.fieldAction !== 'breach' && object.fieldAction !== 'disable-cannon')) return false;
    const { flag } = object;
    const mode = travelMode(ecs, HERO);
    let text: string;
    if (object.fieldAction === 'disable-cannon') {
        if (state.flags[flag]) text = '炮带已经断电。';
        else if (mode !== 'walk') text = object.text || '下车后可以切断炮带电源。';
        else {
            state.flags[flag] = true;
            text = '继电器断开，炮带停止开火。';
        }
    } else {
        if (state.flags[flag]) text = '车道已经清开。';
        else if (mode !== 'drive') text = object.text || '驾车靠近后可用主炮清障。';
        else {
            const entity = linkedVehicleEntity(ecs, driverEntity(ecs, HERO));
            const vehicle = ecs.get(entity, 'vehicle');
            if (!vehicle.mainGun || !mainGunReady(vehicle) || vehicle.ammo < 1)
                text = '主炮需完好且至少剩一发炮弹。';
            else {
                ecs.set(entity, 'vehicle', { ...vehicle, ammo: vehicle.ammo - 1 });
                state.flags[flag] = true;
                const changes = state.mapChanges[map.id] ??= { resolvedIds: [] };
                if (!changes.resolvedIds.includes(object.id)) changes.resolvedIds.push(object.id);
                text = '主炮击断导轨，折叠路障已经打开。消耗 1 发主炮弹。';
                emit('Interaction', { id: object.id, mapId: map.id, x: object.x, y: object.y, fieldImpact: 'breach', text });
                return true;
            }
        }
    }
    emit('Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
    return true;
}

export function interact({ ecs, state, map, objects, emit }: FieldContext, object: MapObject, chapterEnabled: boolean,
    action?: HunterOfficeAction): void {
    const mode = travelMode(ecs, HERO);
    const resolved = state.mapChanges[map.id]?.resolvedIds.includes(object.id) ?? false;
    if (interactFieldDefense({ ecs, state, map, objects, emit }, object)) return;
    if (object.recruitment && !resolved && state.flags.R01_HOME) {
        const allowed = !object.requiresFlag || state.flags[object.requiresFlag];
        if (object.recruitment === 'mechanic' && mode === 'walk') state.flags.TIDEWORKS_MECHANIC_MET = true;
        const text = mode === 'drive' ? '先下车，靠近交谈。'
            : chapterLine('companion.' + object.recruitment + (allowed ? '.ready' : '.before'));
        const lines = [{kind:'speech' as const, speakerId:object.id, speakerName:object.label, portraitKey:'speaker-npc', text}];
        emit('Interaction',{id:object.id,text},{mapId:map.id,objectId:object.id,lines});
        return;
    }
    if (interactChapter(ecs, state, map, object, mode, point => relocateDriver(ecs, HERO, point), emit)
        || interactFieldSite(ecs, state, object, emit, map.parentTownId)) return;
    if (map.encounterRules && object.kind === 'visible-enemy' && object.encounterTableId &&
        (!object.unlockFlag || state.flags[object.unlockFlag]) && !resolved) {
        startBattle(ecs, state, object.encounterTableId, 'visible', object.id, object.backgroundKey || 'battle.bg.r01.scrapyard', emit, map.chunkSize ? object.id : undefined);
        return;
    }
    if (object.id === 'facility.r01.father' && chapterEnabled) {
        visitFather(ecs, state, mode, emit);
        return;
    }
    if (chapterEnabled && (object.id === HUNTER_OFFICE || object.id === RIVETJAW_NOTICE)) {
        const status = rivetjawStatus(state), board = object.id === RIVETJAW_NOTICE;
        if (action === 'report') { claimRivetjawBounty(ecs, state, emit); return; }
        if (status === 'before-home' || board || action) {
            const notice = board || action === 'notice';
            if (notice && status !== 'before-home') state.flags.R01_BOUNTY_NOTICE = true;
            const text = status === 'before-home' && board ? '墙上贴着一张尚未盖章的告示，可以到柜台询问。'
                : bountyLine(status === 'before-home' ? 'guild.before-home'
                    : notice ? (status === 'wanted' ? 'guild.wanted' : `guild.reward.${status}`) : `guild.reward.${status}`);
            const presentation = board ? inspectObject(map.id, object, text) : {
                mapId: map.id, objectId: object.id, lines: [chapterSpeech('npc.r01.town.guild', text)],
            };
            emit('Interaction', { id: object.id, text }, presentation);
            return;
        }
    }
    if (object.id === SCRAPYARD_LANDMARK && map.encounterRules) {
        const text = scrapyardReport(state);
        emit('Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
        return;
    }
    const greeting = chapterEnabled && !resolved ? chapterGreeting(state, object.id, map.parentTownId) : undefined;
    const text = resolved ? '这个特殊敌人已被击败。'
        : greeting ? greeting.speakerName + '：' + greeting.text : object.text || object.label;
    const presentation = greeting ? { mapId: map.id, objectId: object.id, lines: [greeting] }
        : object.resident && !resolved ? { mapId: map.id, objectId: object.id, lines: [{
            kind: 'speech' as const, speakerId: object.id, speakerName: object.label, portraitKey: 'speaker-npc', text,
        }] } : inspectObject(map.id, object, text);
    emit('Interaction', { id: object.id, text }, presentation);
}

export function resolveTransition(ecs: World<Components>, state: GameState, maps: MapRegistry,
    command: Extract<Command, { type: 'CommitTransition' | 'AbortTransition' }>, emit: Emit): void {
    const pending = state.pending!;
    if (command.type === 'AbortTransition') {
        // Return outside the gate so a retry begins with a new movement command.
        relocateDriver(ecs, HERO, pending.returnPoint);
        state.pending = null;
        emit('TransitionAborted', { transitionId: pending.id });
        return;
    }
    state.returnPoints[pending.sourceMapId] = travelMode(ecs, HERO) === 'walk'
        ? { ...pending.returnPoint, travelMode: 'walk' } : pending.returnPoint;
    const target = maps[pending.targetMapId];
    relocateDriver(ecs, HERO, { ...target.spawns[pending.targetSpawnId], mapId: target.id });
    state.map = { ...state.map, mapId: target.id, safeDistance: 2 };
    state.pending = null;
    delete state.selectedTransfer;
    if (target.spawns.transfer) state.flags['visited.'+target.id] = true;
    if (pending.portalId === 'portal.r01.surface') state.flags.R01_SURFACE = true;
    emit('TransitionCommitted', { transitionId: pending.id, mapId: target.id });
}
