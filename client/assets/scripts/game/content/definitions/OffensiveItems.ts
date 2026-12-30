import { chapterItems } from './ChapterItems';

export type OffensiveItemScope = 'single' | 'group' | 'all';
export type OffensiveItemEffect = 'throw' | 'fire' | 'satellite' | 'ram';
interface OffensiveItemRule {
    scope: OffensiveItemScope;
    power: number;
    effect: OffensiveItemEffect;
    pierce?: number;
    burn?: Readonly<{ damage: number; turns: number }>;
}
export interface OffensiveItem extends OffensiveItemRule {
    id: string;
    name: string;
    reusable: boolean;
}

// Combat powers are tuned for 归途. The catalog supplies the names and use limits.
const rules: Readonly<Record<string, OffensiveItemRule>> = {
    'item.fc.a1': { scope:'group', power:36, effect:'throw' },
    'item.fc.a2': { scope:'single', power:34, effect:'throw', pierce:50 },
    'item.fc.a3': { scope:'single', power:45, effect:'throw' },
    'item.fc.a4': { scope:'single', power:80, effect:'throw' },
    'item.fc.a5': { scope:'single', power:28, effect:'fire', burn:{damage:7,turns:2} },
    'item.fc.a6': { scope:'single', power:24, effect:'fire', burn:{damage:10,turns:2} },
    'item.fc.a7': { scope:'single', power:12, effect:'throw' },
    'item.fc.a8': { scope:'single', power:7, effect:'throw' },
    'item.fc.ae': { scope:'all', power:24, effect:'satellite' },
    'item.fc.c4': { scope:'single', power:18, effect:'throw' },
    'item.fc.db': { scope:'single', power:18, effect:'ram' },
};
const byId = new Map(Object.entries(rules).flatMap(([id,rule]) => {
    const item = chapterItems[id];
    return item ? [[id,{...rule,id,name:item.name,reusable:item.reusable === true}] as const] : [];
}));
const scopeText: Record<OffensiveItemScope, string> = {single:'敌方单体',group:'同组全体',all:'敌方全体'};

export function offensiveItem(templateId: string): Readonly<OffensiveItem> | undefined {
    return byId.get(templateId);
}

export function offensiveItemPower(item: Readonly<OffensiveItem>, defense: number): number {
    return item.power + (item.effect === 'ram' ? defense * 2 : 0);
}

/** The optional defense shows the actual attack power in the battle command menu. */
export function offensiveItemDetail(templateId: string, defense?: number): string | undefined {
    const item = offensiveItem(templateId);
    if (!item) return;
    const power = item.effect === 'ram' && defense === undefined ? item.power+' + 战车防御×2'
        : String(offensiveItemPower(item,defense ?? 0));
    return [
        scopeText[item.scope], '威力 '+power,
        item.effect === 'ram' ? '驾驶中使用' : item.effect === 'satellite' ? '呼叫卫星攻击' : '',
        item.pierce ? '忽略 '+item.pierce+'% 防御' : '',
        item.burn ? '灼伤 '+item.burn.turns+' 回合，每回合扣 '+item.burn.damage+' HP' : '',
        item.reusable ? '可重复使用' : '消耗 1 件',
    ].filter(Boolean).join('　');
}
