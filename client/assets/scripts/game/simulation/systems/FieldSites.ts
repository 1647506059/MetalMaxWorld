import type { MapObject } from '../../content/definitions/MapDefinition';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { requireEntity } from '../ecs/EntityQueries';
import { collectInventoryItems } from '../InventoryOwnership';
import type { World } from '../ecs/World';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { Components, InteractionLine, Snapshot } from '../contracts/Contracts';
import type { Emit } from './BattleSystem';
import { chapterGreeting, chapterLine, chapterSpeech, inspectObject } from '../ChapterDialogue';

export function lodgingPrice(mapId: string, objectId: string): number | undefined {
    return chapterProgress.townServices.lodging.find(site => site.mapId === mapId && site.objectId === objectId)?.price;
}

export function restorePartyHp(ecs: World<Components>): void {
    const hero = requireEntity(ecs, HERO, 'actor', 'position');
    const mapId = ecs.get(hero, 'position').mapId;
    const patients = ecs.query('partyMember', 'actor', 'position').filter(entity =>
        ecs.get(entity, 'position').mapId === mapId && !ecs.get(entity, 'partyMember').recovery);
    for (const entity of [hero, ...patients]) {
        const actor = ecs.get(entity, 'actor');
        if (actor.hp > 0 && actor.hp < actor.maxHp) ecs.set(entity, 'actor', { ...actor, hp: actor.maxHp });
    }
}

export function interactFieldSite(ecs: World<Components>, state: Omit<Snapshot, 'ecs'>, object: MapObject,
    emit: Emit, parentTownId?: string): boolean {
    if (!object.fieldAction) return false;
    const hero = requireEntity(ecs, HERO, 'actor', 'driver'), driver = ecs.get(hero, 'driver');
    const greeting = chapterGreeting(state, object.id, parentTownId);
    let text = greeting ? `${greeting.speakerName}：${greeting.text}` : object.text || object.label;
    let lines: InteractionLine[] | undefined = greeting ? [greeting] : undefined;
    if (object.fieldAction === 'rest' && lodgingPrice(state.map.mapId, object.id) === undefined) {
        restorePartyHp(ecs);
        const recovery = '同行队员已恢复体力。';
        text += `　${recovery}`;
        lines?.push({ kind: 'narration', text: recovery });
    } else if (object.fieldAction === 'salvage' || object.fieldAction === 'foot-cache') {
        if (driver.mode === 'drive') text = '把车停好，下车调查这里的物资。';
        else if (state.flags[object.id]) text = '你已经搜过这里，物资箱空了。';
        else {
            const id = requireEntity(ecs, INVENTORY, 'inventory'), bag = ecs.get(id, 'inventory');
            const items = chapterProgress.grants['field.' + object.fieldAction];
            const collected=collectInventoryItems(bag.items,object.id,items,driver.vehicleId);
            if (!collected) text = '对应库存没有空位，物资留在原处。';
            else {
                bag.items=collected;
                ecs.set(id,'inventory',bag);
                state.flags[object.id]=true;
            }
        }
    } else if (object.fieldAction === 'camp-talk') {
        if (driver.mode !== 'walk') {
            text = chapterLine('camp.drive');
            lines = [{ kind: 'narration', text }];
        } else if (object.id === 'npc.r01.merchant.shazhou' && !state.flags.R01_HOME) {
            text = chapterLine('camp.shazhou.before-home');
            lines = [chapterSpeech('npc.r01.world.shazhou', text)];
        }
    }
    const mapId = state.map.mapId;
    emit('Interaction', { id: object.id, text }, lines ? { mapId, objectId: object.id, lines } : inspectObject(mapId, object, text));
    return true;
}
