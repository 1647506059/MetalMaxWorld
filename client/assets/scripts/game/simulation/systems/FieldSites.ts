import type { MapObject } from '../../content/definitions/MapDefinition';
import type { World } from '../ecs/World';
import type { Components, DomainEvent, Snapshot } from '../contracts/Contracts';
import { chapterGreeting } from '../ChapterDialogue';

export function interactFieldSite(ecs: World<Components>, state: Omit<Snapshot, 'ecs'>, object: MapObject,
    emit: (type: DomainEvent['type'], data: DomainEvent['data']) => void): boolean {
    if (!object.fieldAction) return false;
    const hero = ecs.query('actor')[0], driver = ecs.get(hero, 'driver');
    let text = chapterGreeting(state, object.id) || object.text || object.label;
    if (object.fieldAction === 'rest') {
        const actor = ecs.get(hero, 'actor');
        actor.hp = actor.maxHp; ecs.set(hero, 'actor', actor);
        text += '　体力已恢复。';
    } else if (object.fieldAction === 'salvage' || object.fieldAction === 'foot-cache') {
        if (driver.mode === 'drive') text = '把车停好，下车调查这里的物资。';
        else if (state.flags[object.id]) text = '你已经搜过这里，物资箱空了。';
        else {
            const id = ecs.query('inventory')[0], bag = ecs.get(id, 'inventory');
            const items = ['item.scrap', object.fieldAction === 'foot-cache' ? 'item.heal' : 'item.scrap'];
            items.forEach((templateId, i) => bag.items.push({ instanceId: object.id + '.' + i, templateId }));
            ecs.set(id, 'inventory', bag);
            state.flags[object.id] = true;
        }
    } else if (object.fieldAction === 'camp-talk') {
        if (driver.mode !== 'walk') text = '砂舟招手示意你把车留在帐篷外，再步行进营地。';
        else if (object.id === 'npc.r01.merchant.shazhou' && !state.flags.R01_HOME)
            text = '砂舟：赶着回锈河？常用补给在手边，东边的货我先替你留着。';
    }
    emit('Interaction', { id: object.id, text });
    return true;
}
