import type { MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, HERO, INVENTORY, TANK } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { chapterItems } from '../../simulation/systems/VehicleSystem';
import { merchantDialogue } from '../../simulation/MerchantTrade';
import { RIVETJAW_BOUNTY, RIVETJAW_PAYOUT } from '../../content/definitions/BattleDefinition';

type Save = ReadonlyData<Snapshot>;
export function conversationTopics(id: string, s: Save): Array<{label:string;text:string}> {
    if (!id.startsWith('npc.r01.merchant.')) return [];
    const mode = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.driver!.mode;
    if (mode !== 'walk') return [];
    return merchantDialogue(s,id).options.filter(o => !['goods','close'].includes(o.id))
        .map(o => ({label:o.label, text:merchantDialogue(s,id,o.id).text}));
}
export function journeyRecord(s: Save): string {
    const records: Array<[string,string]> = [
        ['R01_WAKE','从废弃的回收准备室醒来'],['R01_TOOLBAG','找回印着修理铺标记的工具包'],
        ['R01_ALARM','目睹实验失控'],['R01_FALL','逃入隔离维护库'],['R01_FIRST_TANK','取得第一辆战车'],
        ['R01_H07_BATTLE','击败 H-07，回收 20mm 机关炮'],['R01_FACTORY_OPEN','打通地表转运坡道'],
        ['R01_FATHER_NEWS','回收工带来父亲的消息'],['R01_HOME','回到修理铺，与父亲团聚'],
    ];
    const log = records.filter(([flag]) => s.flags[flag]).map(([,text]) => text);
    const bounty = s.rewards[RIVETJAW_BOUNTY];
    if (s.flags.R01_HOME) log.push(bounty === 'claimed' ? '铆牙　已领赏 '+RIVETJAW_PAYOUT+'G' : bounty === 'pending'
        ? '铆牙　已击败，回猎人公会领赏' : s.flags.R01_BOUNTY_NOTICE ? '通缉　铆牙 · '+RIVETJAW_PAYOUT+'G · 镇北回收场' : '猎人公会已开放');
    return log.join('\n');
}
export function fieldConcealed(map: MapDefinition, flags: Readonly<Record<string, boolean>>, x: number, y: number): boolean {
    return !!map.concealedAreas?.some(a => !flags[a.requiresFlag] && x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
}
export function nearbyObjects(map: MapDefinition, s: Save): MapObject[] {
    const p = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
    const d = DIRECTIONS[p.facing], resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const distance = (o: MapObject, x: number, y: number) => Math.max(o.x-x, 0, x-o.x-o.width+1) + Math.max(o.y-y, 0, y-o.y-o.height+1);
    return map.objects.filter(o => (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id)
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
export function fieldMarkers(map: MapDefinition, s: Save): Array<{x:number;y:number;name:string;color:string}> {
    const marks = map.objects.filter(o => !fieldConcealed(map,s.flags,o.x,o.y) && (!o.unlockFlag || s.flags[o.unlockFlag]) && !s.mapChanges[map.id]?.resolvedIds.includes(o.id))
        .map(o => ({x:o.x,y:o.y,name:o.label,color:o.kind === 'visible-enemy' ? '#f2836d' : '#f2cd82'}));
    const p = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
    const tank = s.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.position!;
    if (tank.mapId === map.id && !fieldConcealed(map,s.flags,tank.x,tank.y) && (!s.flags.R01_WAKE || s.flags.R01_FIRST_TANK)) marks.push({...tank,name:'停车处',color:'#88caff'});
    if (p.mapId === map.id) marks.push({...p,name:'当前位置',color:'#ffffff'});
    return marks;
}
