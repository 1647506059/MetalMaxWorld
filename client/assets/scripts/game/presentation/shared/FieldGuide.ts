import type { Facing, MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { contains, residentPosition } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, HERO, INVENTORY, TANK } from '../../simulation/contracts/Contracts';
import type { InteractionTopic, Position, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { chapterItems } from '../../simulation/systems/VehicleSystem';
import { bountyLine, chapterConversationTopics, chapterJournalClue, chapterNpcProfile, rivetjawStatus } from '../../simulation/ChapterDialogue';

type Save = ReadonlyData<Snapshot>;
export function isFieldPerson(map: MapDefinition, object: Pick<MapObject, 'id' | 'resident' | 'fieldAction' | 'x' | 'y'>): boolean {
    return !!residentPosition(object) || !!chapterNpcProfile(map.id,object.id,map.parentTownId);
}

export function facedInteraction(map: MapDefinition, position: Position, nearbyIds: readonly string[],
    objects: readonly ReadonlyData<MapObject>[], action?: 'talk' | 'inspect', footprint = 1): ReadonlyData<MapObject> | undefined {
    const direction = DIRECTIONS[position.facing];
    const front = {x:position.x+direction.x,y:position.y+direction.y};
    const candidates = nearbyIds.map(id => objects.find(object => object.id === id)).filter(object => {
        if (!object || !action) return !!object;
        return isFieldPerson(map,object) === (action === 'talk');
    });
    const frontEdge = {
        x:position.x+(direction.x > 0 ? footprint : direction.x),
        y:position.y+(direction.y > 0 ? footprint : direction.y),
        width:direction.x ? 1 : footprint,
        height:direction.y ? 1 : footprint,
    };
    return candidates.find(object => object?.buried && contains(object,position)) ?? candidates.find(object => {
        if (!object) return false;
        const resident = residentPosition(object);
        return !!resident && contains(frontEdge,resident);
    }) ?? candidates.find(object => object && !object.buried && contains(object,front)) ?? candidates.find(object => {
        if (!object || !contains(object,position)) return false;
        const resident = object.resident;
        if (!resident) return true;
        return (resident.x-position.x)*direction.x+(resident.y-position.y)*direction.y > 0;
    });
}
export function conversationTopics(id: string, s: Save, parentTownId?: string): InteractionTopic[] {
    const mode = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.driver!.mode;
    return chapterConversationTopics(s,id,parentTownId,mode);
}
export function journeyRecord(s: Save): string {
    const records: Array<[string,string]> = [
        ['R01_WAKE','从废弃的回收准备室醒来'],['R01_TOOLBAG','找回印着修理铺标记的工具包'],
        ['R01_ALARM','目睹实验失控'],['R01_BULKHEAD','修好破裂电缆，打开隔离门'],
        ['R01_FALL','搭乘升降台进入上层维护库'],['R01_FIRST_TANK','取得第一辆战车'],
        ['R01_H07_BATTLE','击败 H-07，回收 20mm 机关炮'],['R01_FACTORY_OPEN','打通地表转运坡道'],
    ];
    const log = records.filter(([flag]) => s.flags[flag]).map(([,text]) => text);
    const fatherNews = chapterJournalClue(s,'clue.r01.father_search');
    if (fatherNews) log.push(fatherNews.title);
    if (s.flags.R01_HOME) log.push('回到修理铺，与父亲团聚');
    const bounty = rivetjawStatus(s);
    if (bounty === 'claimed' || bounty === 'pending') log.push(bountyLine(`bounty.journal.${bounty}`));
    else if (bounty === 'wanted') log.push(bountyLine(chapterJournalClue(s,'clue.r01.rivetjaw.route')
        ? 'bounty.journal.wanted' : 'bounty.journal.unseen'));
    return log.join('\n');
}
export function fieldConcealed(map: MapDefinition, flags: Readonly<Record<string, boolean>>, x: number, y: number): boolean {
    return !!map.concealedAreas?.some(a => !flags[a.requiresFlag] && x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
}
export function bagSummary(s: Save): string {
    const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const counts = new Map<string, number>();
    bag.items.forEach(i => {
        const name = chapterItems[i.templateId]?.name || '调查物品';
        counts.set(name,(counts.get(name) || 0)+1);
    });
    return Array.from(counts,([name,n]) => name + ' ×' + n).join('　') || '背包是空的';
}
export function fieldPortrait(object: Pick<MapObject, 'id' | 'kind' | 'fieldAction' | 'resident'>): string | undefined {
    if (object.id === 'enemy.r02.scrap') return 'r01_pipe_cannon';
    if (object.id === 'enemy.r03.patrol') return 'r01_scrap_ant';
    if (object.id === 'enemy.r03.keeper') return 'r01_pipe_cannon';
    if (object.kind === 'visible-enemy') return object.id === 'event.r01.h07' ? 'r01_h07' : 'r01_rivet_jaw';
    if ((object.fieldAction === 'rest' && object.resident) || object.id === 'npc.r01.merchant.shazhou' || object.id === 'facility.r01.tools') return 'merchant';
    if (object.id === 'npc.r01.merchant.guard' || ['facility.r01.father','facility.r01.vehicle','story.r01.townsperson','npc.r03.fighter.qiao_lin'].includes(object.id)) return 'guard';
    if (object.resident || object.id === 'npc.r01.merchant.assistant' || ['facility.r01.guild','facility.r01.equipment'].includes(object.id)) return 'assistant';
    return undefined;
}
export type SurveyRole = 'site' | 'exit' | 'threat' | 'vehicle' | 'player';
export interface FieldMarker { id: string; x: number; y: number; name: string; color: string; role: SurveyRole; }
const markerColors: Record<SurveyRole,string> = {
    site:'#ffcf79', exit:'#90ead0', threat:'#ff826e', vehicle:'#75ccff', player:'#ffffff',
};
export function fieldMarkers(map: MapDefinition, s: Save): FieldMarker[] {
    const resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const marks: FieldMarker[] = map.objects.filter(o => !o.buried && !fieldConcealed(map,s.flags,o.x,o.y) && (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id))
        .map(o => {
            const role = o.kind === 'visible-enemy' ? 'threat' : 'site';
            return {id:o.id,x:o.x,y:o.y,name:o.label,role,color:markerColors[role]};
        });
    const destinations: Record<string,string> = {r01_world:'锈河地区',r01_town:'锈河镇',r01_pine:'松原镇',r01_dune:'鸣沙镇',r01_lab:'研究所',r01_factory:'回收厂',
        r02_tideworks:'回潮堤站',r03_windlock:'风阀试车场'};
    for (const portal of map.portals) {
        if (portal.requiresFlag && !s.flags[portal.requiresFlag] || fieldConcealed(map,s.flags,portal.x,portal.y)) continue;
        const sign = marks.find(m => m.role === 'site' && (m.x === portal.x && m.y === portal.y ||
            m.id.startsWith('landmark.') && Math.abs(m.x-portal.x) + Math.abs(m.y-portal.y) <= 2));
        if (sign) {
            sign.role = 'exit'; sign.color = markerColors.exit; sign.x = portal.x; sign.y = portal.y;
        } else {
            marks.push({id:portal.id,x:portal.x,y:portal.y,name:'通往'+(destinations[portal.targetMapId] || '邻区'),role:'exit',color:markerColors.exit});
        }
    }
    const p = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
    if (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK) for (const { components } of s.ecs.entities) {
        const { identity, position: tank, vehicle } = components;
        if (vehicle && tank?.mapId === map.id && !fieldConcealed(map,s.flags,tank.x,tank.y)) {
            marks.push({id:identity!.persistentId,x:tank.x,y:tank.y,name:identity!.persistentId === TANK ? '停车处' : vehicle.name || '战车',
                role:'vehicle',color:markerColors.vehicle});
        }
    }
    if (p.mapId === map.id) marks.push({id:HERO,x:p.x,y:p.y,name:'当前位置',role:'player',color:markerColors.player});
    return marks;
}
