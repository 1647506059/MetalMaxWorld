import { contains } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { chapterGreeting, inspectObject, scrapyardReport, SCRAPYARD_LANDMARK } from '../ChapterDialogue';
import { HERO } from '../contracts/Contracts';
import type { Command, Components } from '../contracts/Contracts';
import { withinInteractionReach } from '../ecs/MapEntities';
import type { MapEntities } from '../ecs/MapEntities';
import type { World } from '../ecs/World';
import { claimRivetjawBounty, startBattle } from './BattleSystem';
import type { Emit, GameState } from './BattleSystem';
import { FIRST_BOSS, interactChapter, LAB_CABLE, visitFather } from './ChapterSystem';
import { encounterStep } from './EncounterSystem';
import { interactFieldSite } from './FieldSites';
import { relocateDriver, travelMode, travelPosition } from './TravelSystem';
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

const travelEffects: readonly TravelEffect[] = [triggerStory, requestTransition, checkEncounter];

/** Deliver a committed movement to the first system that handles its field effect. */
export function afterTravel(context: FieldContext, advance: TravelAdvance): void {
    for (const effect of travelEffects) if (effect(context, advance)) return;
}

export function prepareInteraction(ecs: World<Components>, state: GameState, map: MapDefinition, objects: MapEntities,
    objectId: string): MapObject | string {
    const object = objects.object(map.id, objectId);
    const position = travelPosition(ecs, HERO);
    if (!object || !withinInteractionReach(object, position)) return 'Object is out of reach';
    if (object.pickup && state.mapChanges[map.id]?.resolvedIds.includes(object.id)) return '已经拾取。';
    if (object.id === LAB_CABLE) {
        const horizontal = Math.max(0, object.x - position.x, position.x - (object.x + object.width - 1));
        const vertical = Math.max(0, object.y - position.y, position.y - (object.y + object.height - 1));
        if (horizontal + vertical > 1) return '请走到电缆旁再维修。';
    }
    return object;
}

export function interact({ ecs, state, map, emit }: FieldContext, object: MapObject, chapterEnabled: boolean): void {
    const mode = travelMode(ecs, HERO);
    const resolved = state.mapChanges[map.id]?.resolvedIds.includes(object.id) ?? false;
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
    if (object.id === 'facility.r01.guild' && chapterEnabled) {
        claimRivetjawBounty(ecs, state, emit);
        return;
    }
    if (object.id === SCRAPYARD_LANDMARK && map.encounterRules) {
        const text = scrapyardReport(state);
        emit('Interaction', { id: object.id, text }, inspectObject(map.id, object, text));
        return;
    }
    const greeting = chapterEnabled && !resolved ? chapterGreeting(state, object.id, map.parentTownId) : undefined;
    const text = resolved ? '这个特殊敌人已被击败。'
        : greeting ? greeting.speakerName + '：' + greeting.text : object.text || object.label;
    const presentation = greeting ? { mapId: map.id, objectId: object.id, lines: [greeting] } : inspectObject(map.id, object, text);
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
    if (pending.portalId === 'portal.r01.surface') state.flags.R01_SURFACE = true;
    emit('TransitionCommitted', { transitionId: pending.id, mapId: target.id });
}
