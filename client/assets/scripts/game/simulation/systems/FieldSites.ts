import { fieldContainer } from '../../content/definitions/MapDefinition';
import type { MapObject } from '../../content/definitions/MapDefinition';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { requireEntity } from '../ecs/EntityQueries';
import { isVehicleCargo, pickupContents, planInventoryPickup, planSitePickup } from '../InventoryOwnership';
import type { World } from '../ecs/World';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { Components, InteractionLine, Snapshot } from '../contracts/Contracts';
import type { Emit } from './BattleSystem';
import { chapterGreeting, chapterLine, chapterSpeech, inspectObject } from '../ChapterDialogue';

export function lodgingPrice(mapId: string, objectId: string): number | undefined {
    return chapterProgress.townServices.lodging.find(site => site.mapId === mapId && site.objectId === objectId)?.price;
}

type RestMember = {
    actor?: Pick<Components['actor'], 'hp' | 'maxHp'>;
    partyMember?: Pick<Components['partyMember'], 'recovery'>;
    position?: Pick<Components['position'], 'mapId'>;
};

export function restNeed(mapId: string, member: RestMember): 'rest' | 'aid' | undefined {
    if (!member.actor || member.position?.mapId !== mapId) return;
    if (member.partyMember?.recovery || member.actor.hp <= 0) return 'aid';
    if (member.actor.hp < member.actor.maxHp) return 'rest';
}

export function partyRestPatients(ecs: World<Components>) {
    const hero = requireEntity(ecs, HERO, 'actor', 'position');
    const mapId = ecs.get(hero, 'position').mapId;
    return [hero, ...ecs.query('partyMember', 'actor', 'position')].map(entity => {
        const actor = ecs.get(entity, 'actor');
        const position = ecs.get(entity, 'position');
        const partyMember = entity === hero ? undefined : ecs.get(entity, 'partyMember');
        return { entity, actor, need: restNeed(mapId, { actor, position, partyMember }) };
    });
}

export function restorePartyHp(ecs: World<Components>): void {
    for (const { entity, actor, need } of partyRestPatients(ecs)) {
        if (need === 'rest') ecs.set(entity, 'actor', { ...actor, hp: actor.maxHp });
    }
}

export function interactFieldSite(ecs: World<Components>, state: Omit<Snapshot, 'ecs'>, object: MapObject,
    emit: Emit, parentTownId?: string): boolean {
    if (!object.fieldAction) return false;
    const hero = requireEntity(ecs, HERO, 'actor', 'driver'), driver = ecs.get(hero, 'driver');
    const greeting = chapterGreeting(state, object.id, parentTownId);
    let text = greeting ? `${greeting.speakerName}：${greeting.text}` : object.text || object.label;
    let lines: InteractionLine[] | undefined = greeting ? [greeting] : undefined;
    if (object.fieldAction === 'chest' || (object.buried && object.grantItems?.length)) {
        const id = requireEntity(ecs, INVENTORY, 'inventory'), bag = ecs.get(id, 'inventory');
        const contents = object.grantItems!;
        let waiting: {waitingItem: string; waitingOwner: string} | {waitingSupply:true} | undefined;
        const alreadyOpen = state.flags[object.id];
        const pickup = alreadyOpen ? undefined : planSitePickup(bag.items,object.id,contents,driver.vehicleId,object.lockItemId);
        if (!pickup) {
            text = object.buried ? '这里已经挖过了。' : '箱子已经空了。';
        } else if ('locked' in pickup) {
            text = object.label+'的门锁住了。让领队带上'+pickup.locked+'再来。';
        } else if ('missing' in pickup) {
            if (object.buried) {
                text = chapterLine('field.supply.full',{bin:pickup.full,slots:pickup.missing});
                waiting = {waitingSupply:true};
            } else {
                text = (contents.every(isVehicleCargo) ? '车载道具栏满了。' : '背包满了。') + '东西还留在箱子里。';
                if (contents.length===1 && !object.lockItemId) waiting = {waitingItem:contents[0],waitingOwner:pickup.owner};
            }
        } else {
            ecs.set(id,'inventory',{...bag,items:pickup.items});
            state.flags[object.id] = true;
            text = object.buried
                ? [object.text,chapterLine('field.supply.take',{items:pickupContents(contents)})].filter(Boolean).join('\n')
                : '打开'+object.label+'，得到'+pickupContents(contents)+'。'+(object.text ?? '');
        }
        const card = inspectObject(state.map.mapId,object,text);
        const opened = !alreadyOpen && !!state.flags[object.id];
        const clue = state.flags[object.id] && object.repeatText ? [{kind:'narration' as const,text:object.repeatText}] : [];
        emit('Interaction',{id:object.id,text,opened,...waiting},{...card,lines:[...card.lines,...clue]});
        return true;
    }
    if (object.fieldAction === 'rest' && lodgingPrice(state.map.mapId, object.id) === undefined) {
        restorePartyHp(ecs);
        const recovery = '同行队员已恢复体力。';
        text += `　${recovery}`;
        lines?.push({ kind: 'narration', text: recovery });
    } else if (object.fieldAction === 'salvage' || object.fieldAction === 'foot-cache') {
        let opened = false, waitingSupply = false;
        if (driver.mode === 'drive') text = '把车停好，下车调查这里的物资。';
        else if (state.flags[object.id]) {
            const kind = fieldContainer(object);
            text = kind === 'cabinet' ? chapterLine('field.depot.empty') :
                kind === 'chest' ? '箱子已经空了。' : chapterLine('field.supply.empty');
        }
        else {
            const id = requireEntity(ecs, INVENTORY, 'inventory'), bag = ecs.get(id, 'inventory');
            const items = chapterProgress.grants['field.' + object.fieldAction];
            const pickup = planInventoryPickup(bag.items,object.id,items,driver.vehicleId);
            waitingSupply = !pickup.items;
            // Keep the quest part independent of the two consumable slots. Older saves
            // that already emptied this cache also qualify for the pump repair.
            if (object.id === 'cache.r02.reeds' && !state.flags.R02_PUMP_SEAL) {
                state.flags.R02_PUMP_SEAL = true;
                if ('missing' in pickup) text = chapterLine(pickup.free ? 'side.pump.space' : 'side.pump.full',{slots:pickup.missing});
            } else if ('missing' in pickup) text = chapterLine('field.supply.full',{bin:pickup.full,slots:pickup.missing});
            else if (object.id === 'cache.r02.reeds') text = chapterLine('side.pump.supplies');
            if (pickup.items) {
                bag.items=pickup.items;
                ecs.set(id,'inventory',bag);
                state.flags[object.id]=true;
                opened = true;
                text += (object.buried ? '\n' : '') + chapterLine('field.supply.take',{items:pickupContents(items)});
            }
        }
        emit('Interaction',{id:object.id,text,opened,waitingSupply},inspectObject(state.map.mapId,object,text));
        return true;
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
