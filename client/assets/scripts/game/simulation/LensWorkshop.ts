import { chapterItems, lensRecipes } from '../content/definitions/ChapterItems';
import { chapterLine } from './ChapterDialogue';
import { inventoryBin, inventoryBinCapacity, inventoryOwner } from './InventoryOwnership';
import { HERO } from './contracts/Contracts';
import type { Components } from './contracts/Contracts';
import type { ReadonlyData } from './ecs/World';

type Bag = ReadonlyData<Components['inventory']>;
export function atLensWorkshop(mapId: string, objectId: string): boolean {
    return (mapId==='r01_dune_room_equipment' || mapId==='r13_pass') && objectId==='facility.r01.equipment';
}

const sites = [
    { key:'ring', item:'item.fc.bd' }, {key:'light',item:'item.fc.b9'},
    { key:'sun', item:'item.fc.bb' }, {key:'glass',item:'item.fc.bc'},
];
const name = (id: string) => chapterItems[id].name;
export function lensLocations(flags: Readonly<Record<string,boolean>>) {
    return sites.map(({key,item})=>({
        label:name(item), text:chapterLine('optics.'+key+'.place'), found:!!flags['cache.optics.'+key],
    }));
}
export function lensSource(id: string): string | undefined {
    const site = sites.find(s=>s.item===id);
    if (site) return chapterLine('optics.'+site.key+'.place')+' 步行调查脚下。';
    if (id==='item.fc.ba') return '拿戒指去鸣沙或砾关装备店换取。';
    const recipe = lensRecipes.find(r=>r.weapon===id);
    if (recipe) return '鸣沙、砾关装备店　'+name(recipe.left)+'＋'+name(recipe.right)+'　'+recipe.price+'G';
}

interface Order {
    offerId: string;
    label: string;
    input: string[];
    output: string[];
    price: number;
    flag?: 'OPTICS_GEM' | 'OPTICS_BUILT';
}
export const lensOrders: readonly Order[] = [
    {offerId:'optics.exchange',label:'戒指换宝石镜',input:['item.fc.bd'],output:['item.fc.ba'],price:0,flag:'OPTICS_GEM'},
    ...lensRecipes.map(r=>({
        offerId:'optics.build.'+r.weapon,label:name(r.weapon),input:[r.left,r.right],output:[r.weapon],price:r.price,flag:'OPTICS_BUILT' as const,
    })),
    ...lensRecipes.map(r=>({
        offerId:'optics.strip.'+r.weapon,label:'拆回'+name(r.weapon),input:[r.weapon],output:[r.left,r.right],price:0,
    })),
];

/** Quote against the leader's unequipped stock only. Recompute at dispatch, including both bin limits. */
export function lensQuote(bag: Bag, order: Order) {
    const personal = bag.items.filter(i=>inventoryOwner(i)===HERO);
    const used = order.input.flatMap(id=>personal.filter(i=>i.templateId===id).slice(0,1));
    const missing = order.input.filter(id=>!used.some(i=>i.templateId===id));
    const remaining = bag.items.filter(i=>!used.includes(i));
    const first = order.output[0];
    const bin = inventoryBin(remaining,HERO,first);
    const error = missing.length ? '领队包里缺少'+missing.map(name).join('、')+'。'
        : bin.count+order.output.length>inventoryBinCapacity ? bin.label+'需要 '+order.output.length+' 个空位。'
        : bag.money<order.price ? '持有金钱不足。' : '';
    const weapon = chapterItems[first];
    const aim = weapon.target==='all' ? '全体' : weapon.target==='group' ? '整组' : '单体';
    const detail = [
        order.input.map(name).join('＋')+' → '+order.output.map(name).join('＋'),
        weapon.attack ? aim+'攻击 '+weapon.attack : '',
        order.price ? '工费 '+order.price+'G' : '免费',error,
    ].filter(Boolean).join('\n');
    return {error,detail,used};
}
