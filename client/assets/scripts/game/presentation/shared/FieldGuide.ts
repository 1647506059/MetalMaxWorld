import type { Facing, MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { movementBarrier } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, HERO, INVENTORY, TANK } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { chapterItems } from '../../simulation/systems/VehicleSystem';
import { merchantDialogue } from '../../simulation/MerchantTrade';
import { chapterBountyTopic, RIVETJAW_COLLECTION, RIVETJAW_ROUTE, rivetjawStatus } from '../../simulation/ChapterDialogue';
import { RIVETJAW_PAYOUT } from '../../content/definitions/BattleDefinition';

type Save = ReadonlyData<Snapshot>;
/** Repeat a cardinal step along the other held axis when the preferred one hits terrain. */
export function heldTravelDirection(map:MapDefinition, s:Save, held:readonly Facing[]): Facing | undefined {
    const latest = held[held.length-1];
    if (held.length < 2) return latest;
    const hero = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
    const barrier = (dir:Facing) => {
        const d = DIRECTIONS[dir], p = hero.position!;
        return movementBarrier(map,{x:p.x+d.x,y:p.y+d.y},hero.driver!.mode,s.flags);
    };
    if (barrier(latest)?.kind !== 'terrain') return latest;
    const other = [...held].reverse().find(dir => !!DIRECTIONS[dir].x !== !!DIRECTIONS[latest].x);
    return other && !barrier(other) ? other : latest;
}
export function conversationTopics(id: string, s: Save): Array<{label:string;text:string}> {
    const camp = id.startsWith('npc.r01.merchant.');
    const mode = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.driver!.mode;
    if (mode !== 'walk' && (camp || id === 'facility.r01.father' && s.flags.R01_WAKE)) return [];
    const topics = camp ? merchantDialogue(s,id).options.filter(o => !['goods','close'].includes(o.id))
        .map(o => ({label:o.label, text:merchantDialogue(s,id,o.id).text})) : [];
    const bounty = chapterBountyTopic(s,id);
    if (bounty) topics.unshift(bounty);
    return topics;
}
export function journeyRecord(s: Save): string {
    const records: Array<[string,string]> = [
        ['R01_WAKE','从废弃的回收准备室醒来'],['R01_TOOLBAG','找回印着修理铺标记的工具包'],
        ['R01_ALARM','目睹实验失控'],['R01_FALL','逃入隔离维护库'],['R01_FIRST_TANK','取得第一辆战车'],
        ['R01_H07_BATTLE','击败 H-07，回收 20mm 机关炮'],['R01_FACTORY_OPEN','打通地表转运坡道'],
        ['R01_FATHER_NEWS','回收工带来父亲的消息'],['R01_HOME','回到修理铺，与父亲团聚'],
    ];
    const log = records.filter(([flag]) => s.flags[flag]).map(([,text]) => text);
    const bounty = rivetjawStatus(s);
    if (bounty === 'claimed') log.push('铆牙　已领赏 '+RIVETJAW_PAYOUT+'G');
    else if (bounty === 'pending') log.push('铆牙　已击败，'+RIVETJAW_COLLECTION);
    else if (bounty === 'wanted') log.push(s.flags.R01_BOUNTY_NOTICE
        ? '通缉　铆牙 · '+RIVETJAW_PAYOUT+'G\n'+RIVETJAW_ROUTE : '可在锈河镇东北的猎人公会打听通缉');
    return log.join('\n');
}
export function fieldConcealed(map: MapDefinition, flags: Readonly<Record<string, boolean>>, x: number, y: number): boolean {
    return !!map.concealedAreas?.some(a => !flags[a.requiresFlag] && x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
}
export function nearbyObjects(map: MapDefinition, s: Save): MapObject[] {
    const p = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
    const d = DIRECTIONS[p.facing], resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const distance = (o: MapObject, x: number, y: number) => Math.max(o.x-x, 0, x-o.x-o.width+1) + Math.max(o.y-y, 0, y-o.y-o.height+1);
    return map.objects.filter(o => !fieldConcealed(map,s.flags,o.x,o.y) && (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id)
        && p.x >= o.x-1 && p.x <= o.x+o.width && p.y >= o.y-1 && p.y <= o.y+o.height)
        .sort((a,b) => distance(a,p.x+d.x,p.y+d.y)-distance(b,p.x+d.x,p.y+d.y) || distance(a,p.x,p.y)-distance(b,p.x,p.y));
}
export function bagSummary(s: Save): string {
    const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const storyNames: Record<string,string> = { 'item.experiment_tag':'实验标签', 'item.parts_list':'零件清单',
        'item.transport_mark':'运输标记', 'item.personal_notebook':'旧记事本' };
    const counts = new Map<string, number>();
    bag.items.forEach(i => {
        const name = chapterItems[i.templateId]?.name || storyNames[i.templateId] || '调查物品';
        counts.set(name,(counts.get(name) || 0)+1);
    });
    return [...counts].map(([name,n]) => name + ' ×' + n).join('　') || '背包是空的';
}
export function fieldPortrait(object: MapObject): string | undefined {
    if (object.kind === 'visible-enemy') return object.id === 'event.r01.h07' ? 'r01_h07' : 'r01_rivet_jaw';
    if (object.id === 'npc.r01.merchant.shazhou' || object.id === 'facility.r01.tools') return 'merchant';
    if (object.id === 'npc.r01.merchant.guard' || ['facility.r01.father','facility.r01.vehicle','story.r01.townsperson'].includes(object.id)) return 'guard';
    if (object.id === 'npc.r01.merchant.assistant' || ['facility.r01.guild','facility.r01.equipment'].includes(object.id)) return 'assistant';
    return undefined;
}
export type SurveyRole = 'site' | 'exit' | 'threat' | 'vehicle' | 'player';
export interface FieldMarker { id: string; x: number; y: number; name: string; color: string; role: SurveyRole; }
const markerColors: Record<SurveyRole,string> = {
    site:'#ffcf79', exit:'#90ead0', threat:'#ff826e', vehicle:'#75ccff', player:'#ffffff',
};
export function fieldMarkers(map: MapDefinition, s: Save): FieldMarker[] {
    const resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const marks: FieldMarker[] = map.objects.filter(o => !fieldConcealed(map,s.flags,o.x,o.y) && (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id))
        .map(o => {
            const role = o.kind === 'visible-enemy' ? 'threat' : 'site';
            return {id:o.id,x:o.x,y:o.y,name:o.label,role,color:markerColors[role]};
        });
    const destinations: Record<string,string> = {r01_world:'锈河地区',r01_town:'锈河镇',r01_pine:'松原镇',r01_dune:'鸣沙镇',r01_lab:'研究所',r01_factory:'回收厂'};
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
    const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.position!;
    if (tank.mapId === map.id && !fieldConcealed(map,s.flags,tank.x,tank.y) && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK))
        marks.push({id:TANK,x:tank.x,y:tank.y,name:'停车处',role:'vehicle',color:markerColors.vehicle});
    if (p.mapId === map.id) marks.push({id:HERO,x:p.x,y:p.y,name:'当前位置',role:'player',color:markerColors.player});
    return marks;
}
