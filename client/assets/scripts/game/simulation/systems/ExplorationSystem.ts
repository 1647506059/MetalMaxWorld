import { goldAfter } from '../ChapterServices';
import { contains, facesCampDoor, ferryFare, interactionInReach, movementBarrier, portalAt } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { bountyLine, chapterFieldObject, chapterGreeting, chapterLine, chapterNpcProfile, chapterSpeech, HUNTER_OFFICE, huntingGroundBoard, inspectObject, rivetjawStatus, RIVETJAW_NOTICE,
    scrapyardReport, SCRAPYARD_LANDMARK } from '../ChapterDialogue';
import { requireEntity } from '../ecs/EntityQueries';
import { DIRECTIONS, HERO, INVENTORY } from '../contracts/Contracts';
import type { ChapterStoryAction, Command, Components, HunterOfficeAction } from '../contracts/Contracts';
import type { MapEntities } from '../ecs/MapEntities';
import type { World } from '../ecs/World';
import { claimRivetjawBounty, startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { FIRST_BOSS, interactChapter, LAB_CABLE, visitFather } from './ChapterSystem';
import { encounterStep } from './EncounterSystem';
import { interactFieldSite } from './FieldSites';
import { driverEntity, linkedVehicleEntity, relocateDriver, travelMode, travelPosition } from './TravelSystem';
import { southernInteraction, wardExposure } from './SouthernRoute';
import { hubInteraction } from './NorthernHub';
import { HUB_DISPATCHER, southernContract } from '../../content/definitions/BattleDefinition';
import { mainGunReady } from './VehicleSystem';
import { applyChapterStory, chapterStoryLandmark, isChapterStoryAction, prepareChapterStory, recordFamilyDrive } from './ChapterSideStories';
import type { TravelAdvance } from './TravelSystem';

export interface FieldContext {
    ecs: World<Components>;
    state: GameState;
    map: MapDefinition;
    maps: MapRegistry;
    objects: MapEntities;
    emit: Emit;
}

type TravelEffect = (context: FieldContext, advance: TravelAdvance) => boolean;

const triggerStory: TravelEffect = ({ ecs, state, map, objects, emit }, { from, to, entered }) => {
    if (!entered) return false;
    const trigger = objects.within(map.id, to, 0, 'storyTrigger').find(object => object.id !== LAB_CABLE &&
        (object.flag ? !state.flags[object.flag] : !!object.teleportSpawnId));
    const moveTo = (position: typeof to) => relocateDriver(ecs, HERO, position);
    if (trigger) {
        const story = chapterFieldObject(state.flags, trigger);
        if (!interactChapter(ecs, state, map, story, travelMode(ecs, HERO), moveTo, emit, from)) {
            state.flags[story.flag!] = true;
            const text = story.text || story.label;
            emit('Story', { id: story.id, text }, inspectObject(map.id, story, text));
        }
        return true;
    }
    const boss = !state.flags.R01_H07_BATTLE && objects.object(map.id, FIRST_BOSS);
    if (!boss) return false;
    // The closed factory gate covers the last column of the boss area on the surface side.
    const eastApproach = state.flags.R01_HUNTER_START && travelMode(ecs, HERO) === 'drive'
        && from.x > to.x && contains(boss, { x: to.x - 1, y: to.y });
    if (!contains(boss, to) && !eastApproach) return false;
    interactChapter(ecs, state, map, boss, travelMode(ecs, HERO), moveTo, emit);
    return true;
};

const requestTransition: TravelEffect = ({ ecs, state, map, maps, emit }, { portal }) => {
    if (!portal) return false;
    let targetSpawnId = portal.targetSpawnId;
    if (portal.alternateSpawnIds) {
        const target = maps[portal.targetMapId];
        const parked = ecs.query('vehicle','position').map(e=>ecs.get(e,'position')).filter(p=>p.mapId===target.id);
        const safe = [targetSpawnId,...portal.alternateSpawnIds].find(key=>{
            const point = target.spawns[key];
            return !parked.some(p=>p.x===point.x && p.y===point.y)
                && !portalAt(target,point) && !movementBarrier(target,point,travelMode(ecs,HERO),state.flags);
        });
        if (!safe) {
            relocateDriver(ecs,HERO,{...map.spawns[portal.returnSpawnId],mapId:map.id});
            emit('Interaction',{id:portal.id,text:'门外停满了车，请换个出口。'});
            return true;
        }
        targetSpawnId = safe;
    }
    const transition = {
        id: ++state.transitionSequence, portalId: portal.id, sourceMapId: map.id,
        targetMapId: portal.targetMapId, targetSpawnId,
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
    if (advance.entered && context.map.gasZone) wardExposure(context.ecs,context.state,context.map,advance.to,context.emit);
    if (advance.entered) recordFamilyDrive(context.ecs,context.state,context.map,advance.to,context.emit);
    for (const effect of travelEffects) if (effect(context, advance)) return;
}

export function prepareInteraction(ecs: World<Components>, state: GameState, map: MapDefinition, objects: MapEntities,
    objectId: string, action?: HunterOfficeAction | ChapterStoryAction): MapObject | string {
    const object = objects.object(map.id, objectId);
    const position = travelPosition(ecs, HERO);
    const footprint = travelMode(ecs,HERO) === 'drive' ? map.vehicleFootprint || 1 : 1;
    if (!object || !interactionInReach(object,position,footprint)) return '请靠近要交谈的人或调查的位置。';
    if ((object.resident && object.unlockFlag && !state.flags[object.unlockFlag]) || (object.leaveFlag && state.flags[object.leaveFlag]))
        return '这里已经没有人了。';
    if ((object.id===HUB_DISPATCHER || southernContract(object.id)) && state.mapChanges[map.id]?.resolvedIds.includes(object.id)) return '已经讨伐。';
    if (object.campMapId) {
        if (travelMode(ecs,HERO) !== 'walk') return '请把战车停在营外，下车后进入。';
        if (!facesCampDoor(object,position)) return '请站在任一帐篷的门前，朝北进入。';
    }
    if (object.kind==='visible-enemy' && object.requiresMode && travelMode(ecs,HERO)!==object.requiresMode)
        return object.requiresMode==='walk'?'请下车，步行迎战。':'请乘车迎战。';
    if ((object.id==='site.r01.bed' && (action==='packBlue' || action==='packGrey')) ||
        object.id.startsWith('site.r11.') || object.id.startsWith('site.r12.') || object.id.startsWith('site.r13.') || object.id.startsWith('site.r14.')) {
        const d = DIRECTIONS[position.facing];
        if (travelMode(ecs,HERO)!=='walk' || !contains(object,{x:position.x+d.x,y:position.y+d.y}))
            return '请下车，面向目标调查。';
    }
    if (object.id==='site.r14.console' && !state.flags.HUB_CLEAR) return chapterLine('hub.objective.fight');
    if (object.fieldAction === 'chest') {
        const d = DIRECTIONS[position.facing];
        if (travelMode(ecs,HERO) !== 'walk' || !contains(object,{x:position.x+d.x,y:position.y+d.y}))
            return '请步行到箱子旁，面向箱子调查。';
    }
    if (object.buried && !object.fieldAction && state.flags[object.id]) return '脚下已经挖过了。';
    if (object.buried && (!contains(object,position) || travelMode(ecs,HERO) !== 'walk')) return '请步行到埋藏格上调查。';
    if (action !== undefined) {
        if (isChapterStoryAction(action)) {
            const error = prepareChapterStory(ecs,state,map,object,action,travelMode(ecs,HERO));
            if (error) return error;
        } else if (object.id !== HUNTER_OFFICE || !['notice', 'reward', 'report'].includes(action)) {
            return '请到赏金猎人中心办理。';
        }
    }
    if (object.pickup && state.mapChanges[map.id]?.resolvedIds.includes(object.id)) return '已经拾取。';
    if (object.id === LAB_CABLE) {
        const horizontal = Math.max(0, object.x - position.x, position.x - (object.x + object.width - 1));
        const vertical = Math.max(0, object.y - position.y, position.y - (object.y + object.height - 1));
        if (horizontal + vertical > 1) return '请走到电缆旁再维修。';
    }
    return chapterFieldObject(state.flags, object);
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

export function interact({ ecs, state, map, maps, objects, emit }: FieldContext, object: MapObject, chapterEnabled: boolean,
    action?: HunterOfficeAction | ChapterStoryAction): void {
    const mode = travelMode(ecs, HERO);
    if (object.campMapId) {
        const pos = travelPosition(ecs,HERO);
        const side = pos.x === object.x ? 'left' : 'right';
        const portalId = 'camp.enter.'+object.campMapId+'.'+side;
        const transition = {id:++state.transitionSequence,sourceMapId:map.id,portalId,
            targetMapId:object.campMapId,targetSpawnId:side,returnPoint:{...pos}};
        state.pending = transition;
        emit('TransitionRequested',{transitionId:transition.id,portalId,targetMapId:transition.targetMapId});
        return;
    }
    if (action && isChapterStoryAction(action)) { applyChapterStory(ecs,state,map,object,action,emit); return; }
    const resolved = state.mapChanges[map.id]?.resolvedIds.includes(object.id) ?? false;
    if (!resolved && object.id.startsWith('site.r14.') && hubInteraction(state,map,object,emit)) return;
    if (!resolved && southernInteraction(ecs,state,map,object,mode,emit)) return;
    if (chapterStoryLandmark(state,map,object,mode,emit)) return;
    if (interactFieldDefense({ ecs, state, map, maps, objects, emit }, object)) return;
    const board = huntingGroundBoard(state,object);
    if (board) {
        const {presentation, recordCall} = board;
        if (recordCall) state.flags[recordCall] = true;
        emit('Interaction',{id:object.id,text:presentation.lines.map(line=>line.text).join('\n')},presentation);
        return;
    }
    if (object.recruitment && !resolved && state.flags.R01_HOME) {
        const allowed = !object.requiresFlag || state.flags[object.requiresFlag];
        if (object.recruitment === 'mechanic' && mode === 'walk') state.flags.TIDEWORKS_MECHANIC_MET = true;
        const text = mode === 'drive' ? '先下车，靠近交谈。'
            : chapterLine('companion.' + object.recruitment + (allowed ? '.ready' : '.before'));
        const lines = [chapterNpcProfile(map.id,object.id)
            ? chapterSpeech(object.id,text)
            : {kind:'speech' as const,speakerId:object.id,speakerName:object.label,portraitKey:'speaker-npc',text}];
        emit('Interaction',{id:object.id,text},{mapId:map.id,objectId:object.id,lines});
        return;
    }
    if (interactChapter(ecs, state, map, object, mode, point => relocateDriver(ecs, HERO, point), emit)
        || interactFieldSite(ecs, state, object, emit, map.parentTownId)) return;
    if ((map.encounterRules || object.id===HUB_DISPATCHER || southernContract(object.id)) && object.kind === 'visible-enemy' && object.encounterTableId &&
        (!object.unlockFlag || state.flags[object.unlockFlag]) && !resolved) {
        startBattle(ecs, state, object.encounterTableId, 'visible', object.id, object.backgroundKey || 'battle.bg.r01.scrapyard', emit, map.chunkSize ? object.id : undefined);
        return;
    }
    if (object.id === 'facility.r01.father' && chapterEnabled) {
        visitFather(ecs, state, map, mode, emit);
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
    const passage=maps[pending.sourceMapId].portals.find(p=>p.id===pending.portalId);
    if (passage?.fareKind==='ferry') {
        // Commands are locked while a scene is staged. Cancelling or retrying cannot spend gold.
        const fare=ferryFare(pending.sourceMapId,travelMode(ecs,HERO),state.flags);
        const holder=requireEntity(ecs,INVENTORY,'inventory');
        const bag=ecs.get(holder,'inventory');
        if (fare) ecs.set(holder,'inventory',{...bag,money:goldAfter(bag.money,-fare)});
    }
    state.returnPoints[pending.sourceMapId] = travelMode(ecs, HERO) === 'walk'
        ? { ...pending.returnPoint, travelMode: 'walk' } : pending.returnPoint;
    const target = maps[pending.targetMapId];
    relocateDriver(ecs, HERO, { ...target.spawns[pending.targetSpawnId], mapId: target.id });
    state.map = { ...state.map, mapId: target.id, safeDistance: 2 };
    state.pending = null;
    delete state.selectedTransfer;
    if (target.spawns.transfer) state.flags['visited.'+target.id] = true;
    if (target.id==='r09_lock') state.flags.LOCK_VISITED=true;
    if (target.id==='r09_salt') state.flags.SALT_VISITED=true;
    if (target.id==='r10_bridge') state.flags.BRIDGE_VISITED=true;
    if (target.id==='r10_wind') state.flags.WIND_VISITED=true;
    if (target.id==='r11_falls') state.flags.FALLS_VISITED=true;
    if (target.id==='r11_tower') state.flags.TOWER_VISITED=true;
    if (target.id==='r12_coal') state.flags.COAL_SOUTH_VISITED=true;
    if (target.id==='r12_town') state.flags.COAL_TOWN_VISITED=true;
    if (target.id==='r12_lab') state.flags.COAL_LAB_VISITED=true;
    if (target.id==='r13_pass') state.flags.GRAVEL_VISITED=true;
    if (target.id==='r13_yard') state.flags.GRAVEL_YARD_VISITED=true;
    if (target.id==='r14_core') state.flags.HUB_VISITED=true;
    if (target.id==='r13_transfer') state.flags.GRAVEL_TRANSFER_VISITED=true;
    if (target.id==='r13_hub') {
        if (!state.flags.GRAVEL_AWAKE) state.flags.GRAVEL_HUB_FIRST=true;
        state.flags.GRAVEL_HUB_VISITED=true;
    }
    // Entering from the factory places the hunter directly inside the upper depot.
    if (state.flags.R01_HUNTER_START && target.id === 'r01_lab') state.flags.R01_FALL = true;
    if (state.flags.R01_WAKE && (pending.portalId==='portal.r01.lab_transfer' || pending.portalId==='portal.r01.factory_lab'))
        state.flags.R01_TRANSFER_OPEN=true;
    if (pending.portalId === 'portal.r01.surface') state.flags.R01_SURFACE = true;
    emit('TransitionCommitted', { transitionId: pending.id, mapId: target.id });
    if (pending.sourceMapId==='r08_ward' && target.id==='r08_clinic' && state.map.wardEscort) {
        delete state.map.wardEscort;
        state.flags.WARD_RESCUED=true;
        emit('Interaction',{id:'ward.arrival',text:chapterLine('ward.patient.rescued')});
    }
}
