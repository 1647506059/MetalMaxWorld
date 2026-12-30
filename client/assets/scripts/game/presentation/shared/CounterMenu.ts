import { supplyNotes, type HubChoice } from '../../simulation/systems/NorthernHub';
import { interactionInReach } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { chapterItems } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { atLensWorkshop, lensLocations, lensOrders, lensQuote } from '../../simulation/LensWorkshop';
import { chapterLine, chapterObjectLabel, fieldBountyReport, HUNTER_OFFICE } from '../../simulation/ChapterDialogue';
import { campTraderKind, chapterActions, claimedBountyCount, equipmentOrderSections, FATHER_WORKSHOP, goldAfter, shopGroups, shopRecipients, workshopReadings } from '../../simulation/ChapterServices';
import { canUseInventoryItem, inventoryHasSpace, inventoryItemName, inventoryWeaponAmmoText, inventoryStackKey, isVehicleCargo } from '../../simulation/InventoryOwnership';
import type { ArmorOption, ChapterAction, ShopGroup, SupplyQuantity } from '../../simulation/ChapterServices';
import { HERO, INVENTORY } from '../../simulation/contracts/Contracts';
import type { EquipmentSlot, InteractionPresentation, PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { furnitureOwned, furnitureProducts, lodgingQuote, nextReliefContribution, reliefTarget, storableItem, townLifeAvailable, townLifePrices, townStorageCapacity } from '../../simulation/systems/TownLifeSystem';
import { lodgingPrice } from '../../simulation/systems/FieldSites';
import { bountyPoster, conversationTopics, type BountyPoster } from './FieldGuide';
import { fieldBounties } from '../../simulation/systems/FieldBountySystem';
import { isAidPoint } from '../../simulation/systems/PartySystem';
import { chapterStoryOptions } from '../../simulation/systems/ChapterSideStories';

export type CounterPage = {hubChoice: HubChoice} | 'root' | 'news' | 'orders' | ShopGroup
    | { group: ShopGroup; recipientId?: string; orderSlot?: EquipmentSlot; offerId?: string; quantity?: number }
    | 'optics' | 'optics-clues' | 'optics-build' | 'optics-strip' | {lensOrder:string}
    | 'storage' | 'deposit' | 'withdraw' | 'lodging' | 'bar-tab' | 'furniture' | { productId: string }
    | 'relief' | 'retire' | 'field-bounties' | 'vending';
type CounterAction = { close:true } | { page: CounterPage; back?: boolean } | { command: PlayerCommand; armorOption?: ArmorOption } | { dialogue: InteractionPresentation };
interface CounterMenuModel { title: string; body: string; options: CounterOption[]; quantity?: SupplyQuantity; trade?: boolean; }
interface CounterOption {
    label: string;
    counterBody?: string;
    poster?: BountyPoster;
    fittedWeapons?: ChapterAction['fittedWeapons'];
    detail?: string;
    enabled?: boolean;
    action: CounterAction;
}
const groupLabels: Record<ShopGroup, string> = { buy: '购买', sell: '出售', supply: '战车补给', repair: '维修与改造' };
const confirmations: Record<ShopGroup, string> = { buy: '确认购买', sell: '确认出售', supply: '确认补给', repair: '确认办理' };
const listPrompts: Record<ShopGroup, string> = { buy: '您想买哪一件？', sell: '您想卖哪一件？',
    supply: '需要补充什么？', repair: '要办理哪项服务？' };
const groupOrder: ShopGroup[] = ['buy', 'sell', 'supply', 'repair'];

function shopLabel(group: ShopGroup, id: string): string {
    return group === 'repair' && id === FATHER_WORKSHOP ? '维修与拖车' : groupLabels[group];
}
function offerAvailable(offer: ChapterAction): boolean {
    return offer.enabled || !!offer.equipNow?.enabled || !!offer.equipNow?.armorOption;
}
function shopSummary(group: ShopGroup, offers: ChapterAction[]): string {
    const choices = offers.filter(o => o.shopGroup === group);
    if (!choices.length) return group === 'sell' ? '背包里没有这家店收购的物品。' : '当前没有可用项目。';
    const ready = choices.filter(offerAvailable);
    if (!ready.length) {
        if (group==='buy' && choices.some(o=>o.tryOn && !o.tryOn.blocked)) return '钱不够也能先试装。';
        const reason = choices[0].unavailableReason;
        return reason && choices.every(o => o.unavailableReason === reason) ? reason : '暂无可办项目。选择后可查看原因。';
    }
    const verb = { buy:'可买', sell:'可卖', supply:'可补给', repair:'可办理' }[group];
    const unit = group === 'buy' || group === 'sell' ? '种' : '项';
    return `${verb} ${ready.length} ${unit}　${ready[0].label}${ready.length > 1 ? '…' : ''}`;
}

export function counterBack(page: CounterPage): CounterPage | undefined {
    if (page === 'deposit' || page === 'withdraw') return 'storage';
    if (page === 'optics-clues' || page === 'optics-build' || page === 'optics-strip') return 'optics';
    if (typeof page === 'object' && 'lensOrder' in page)
        return page.lensOrder.startsWith('optics.build.') ? 'optics-build' : page.lensOrder.startsWith('optics.strip.') ? 'optics-strip' : 'optics';
    if (typeof page === 'object' && 'productId' in page) return 'furniture';
    if (typeof page === 'object' && 'hubChoice' in page) return 'root';
    if (typeof page === 'object') {
        if (page.orderSlot) {
            const {group,orderSlot,recipientId} = page;
            if (page.offerId && recipientId) return {group,orderSlot,recipientId};
            if (page.offerId || recipientId) return {group,orderSlot};
            return 'orders';
        }
        if ('offerId' in page && page.recipientId) return {group:page.group,recipientId:page.recipientId};
        return page.group;
    }
    return page === 'root' ? undefined : 'root';
}

export function counterMenu(s: ReadonlyData<Snapshot>, map: MapDefinition,
    object: Pick<MapObject, 'id' | 'label' | 'x' | 'y' | 'width' | 'height' | 'resident' | 'fieldAction' | 'recruitment' | 'recoveryPoint' | 'requiresFlag'>, page: CounterPage, serviceTown?: MapDefinition, maps?: MapRegistry): CounterMenuModel | undefined {
    const id = object.id, groups = shopGroups(id, map, s.flags);
    const campTrader = campTraderKind(map.id, id, s.flags);
    const bar = id === 'facility.r01.bar';
    const office = id === HUNTER_OFFICE && map.parentTownId === 'r01_town';
    const topics = conversationTopics(id, s, map.parentTownId);
    const storage = townLifeAvailable(map, id, 'deposit', s.flags);
    const servings = townLifeAvailable(map, id, 'drink', s.flags);
    const furniture = furnitureProducts(map, id, s.flags);
    const bedPrice = lodgingPrice(map.id, id);
    const donations = townLifeAvailable(map, id, 'donate', s.flags);
    const retire = townLifeAvailable(map, id, 'retire', s.flags);
    const vending = townLifeAvailable(map, id, 'vending', s.flags);
    const town = s.townLife;
    const recruit=!!s.flags.R01_HOME && (object.recruitment==='mechanic' && !s.flags.PARTY_MECHANIC || object.recruitment==='fighter' && !s.flags.PARTY_FIGHTER);
    const patients=isAidPoint(object) ? s.ecs.entities.flatMap(({components:{partyMember}})=>
        partyMember?.recovery==='carried' ? [partyMember.name] : []) : [];
    const revive=patients.length>0;
    const hero = s.ecs.entities.find(entry=>entry.components.identity?.persistentId===HERO)!.components;
    const mode = hero.driver!.mode;
    const stories = chapterStoryOptions(s,map.id,id,mode);
    if (!groups.length && !office && !topics.length && !storage && !servings && !furniture.length && bedPrice === undefined && !donations && !retire && !vending && !recruit && !revive && !stories.length) return;
    const inventory = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const gold = inventory.money;
    const currentTank = hero.driver?.vehicleId;
    const title = campTrader ? (campTrader === 'weapons' ? '武器商' : '道具商') : chapterObjectLabel(s.flags,object);
    const options: CounterOption[] = [];
    const topicOptions = (): CounterOption[] => topics.map(topic => ({ label: topic.label, action: { dialogue: topic.presentation } }));
    const balance = `持有金钱　${gold} G`;
    const orders = (page==='root' || page==='orders' || (typeof page==='object' && 'orderSlot' in page && page.orderSlot))
        ? equipmentOrderSections(id,map,s) : [];
    const progress = () => '已领赏 '+claimedBountyCount(s.rewards)+' 单';
    if (page==='orders') {
        if (!orders.length) return;
        for (const {slot,name,available,total} of orders) {
            options.push({label:name,detail:'到货 '+available+' / '+total+' 种　查看价格与条件',
                action:{page:{group:'buy',orderSlot:slot}}});
        }
        return {title:'装备订货',body:progress()+'　领赏后追加货品。\n'+balance,options,trade:true};
    }
    if (id==='site.r14.console') {
        const body=supplyNotes(s.flags).map(note=>note.title[0]+(note.complete?' 已备':' 待办')).join('　');
        if (typeof page==='object' && 'hubChoice' in page) {
            const choice=page.hubChoice;
            const row=stories.find(story=>story.action===choice);
            if (!row?.enabled) return;
            return {title:row.label,body:chapterLine('hub.confirm.'+choice.toLowerCase()),options:[
                {label:'再想想',action:{page:'root',back:true}},
                {label:'确定'+row.label,action:{command:{type:'Interact',objectId:id,action:choice}}},
            ]};
        }
        if (page!=='root') return;
        options.push({label:'暂不操作',detail:chapterLine('hub.later'),action:{close:true}});
        for (const {action,...row} of stories) {
            if (action==='haltLine' || action==='startRelay' || action==='resumeRelay')
                options.push({...row,action:{page:{hubChoice:action}}});
        }
        return {title,body,options};
    }
    if (page === 'root') {
        options.push(...stories.map(({action,...row}): CounterOption=>({...row,action:{command:{type:'Interact',objectId:id,action}}})));
        if ((id==='site.r01.bed' || id==='site.r12.manual') && stories.length)
            options.unshift({label:chapterLine('supplies.leave'),detail:chapterLine('supplies.keep'),action:{close:true}});
        if (id==='npc.r13.wei' && stories.some(row=>row.action==='returnPage')) {
            options.unshift({label:chapterLine('gravel.delay.label'),detail:chapterLine('gravel.delay.detail'),action:{close:true}});
        }
        if (id==='site.r11.beacon' && stories.length) {
            const keep:CounterOption = {label:chapterLine('tower.beacon.cancel'),detail:chapterLine('tower.beacon.keep'),action:{close:true}};
            if (s.flags.TOWER_CONTACT) options.push(keep);
            else options.unshift(keep);
            return {title:chapterLine('tower.beacon.prompt'),body:chapterLine(s.flags.TOWER_CONTACT?'tower.beacon.ready':'tower.beacon.warn'),options};
        }
        const labels = groupOrder.filter(group => groups.includes(group));
        const offers = labels.length ? chapterActions(s,map,id,object,serviceTown) : [];
        for (const group of labels) {
            const recipients = shopRecipients(s,map,id,group,maps);
            const summary = recipients.length ? '选择对象　'+recipients.map(t=>t.name).join('、') : shopSummary(group,offers);
            options.push({label:shopLabel(group,id), detail:summary, action:{page:group}});
        }
        if (office) {
            options.push(
                { label: '查看通缉令', action: { command: { type: 'Interact', objectId: id, action: 'notice' } } },
                { label: '查看抓捕奖励', action: { command: { type: 'Interact', objectId: id, action: 'reward' } } },
                { label: '提交战果', action: { command: { type: 'Interact', objectId: id, action: 'report' } } },
            );
        } else if (bar || groups.length && topics.length) {
            options.push({ label: '打听消息', action: { page: 'news' } });
        } else options.push(...topicOptions());
        const addTownPage = (label: string, destination: CounterPage) => options.push({ label, action: { page: destination } });
        if (recruit) {
            const ready=!object.requiresFlag || !!s.flags[object.requiresFlag];
            options.push({label:'邀请同行',enabled:ready,detail:ready ? undefined : object.recruitment==='mechanic' ? '先清理回潮堤站的东堤' : '先邀请温缆',
                action:{command:{type:'Party',action:'recruit',objectId:id}}});
        }
        if (revive) options.unshift({label:'救治队员',detail:patients.join('、')+'　免费恢复全部体力',action:{command:{type:'Party',action:'revive',objectId:id}}});
        if (office && s.flags.R01_HOME && fieldBounties.length) addTownPage('野外通缉', 'field-bounties');
        if (atLensWorkshop(map.id,id) && s.flags.R01_HOME) addTownPage('镜片工房','optics');
        if (storage) addTownPage('寄存柜', 'storage');
        if (vending) addTownPage('自助补给台', 'vending');
        if (servings) addTownPage('点饮品', 'bar-tab');
        if (bedPrice !== undefined) addTownPage('住宿', 'lodging');
        if (furniture.length) addTownPage('家具柜台', 'furniture');
        if (donations) addTownPage('捐助驿站', 'relief');
        if (retire) addTownPage('回家隐退', 'retire');
        if (orders.length) options.push({label:'装备订货',detail:progress()+'　按部位选购',action:{page:'orders'}});
        const body = groups.length || office || furniture.length || retire ? balance
            : topics.length && !stories.length && !revive ? '您想打听什么？' : '';
        return { title, body, options };
    }
    if (page==='optics' || page==='optics-clues' || page==='optics-build' || page==='optics-strip' ||
        (typeof page==='object' && 'lensOrder' in page)) {
        if (!atLensWorkshop(map.id,id) || !s.flags.R01_HOME) return;
        const shop = '镜片工房';
        if (page==='optics') {
            options.push({label:'找镜片',detail:'查看四处埋藏位置',action:{page:'optics-clues'}},
                {label:'戒指换宝石镜',detail:chapterLine('optics.ring'),action:{page:{lensOrder:'optics.exchange'}}},
                {label:'组装激光炮',detail:'六种配法，选两片组合',action:{page:'optics-build'}},
                {label:'拆回镜片',detail:chapterLine('optics.strip'),action:{page:'optics-strip'}});
            return {title:shop,body:chapterLine('optics.start'),options};
        }
        if (page==='optics-clues') {
            for (const site of lensLocations(s.flags))
                options.push({label:site.label+(site.found?'　已取':''),detail:site.text,action:{page:'optics',back:true}});
            return {title:shop,body:chapterLine('optics.start.journal'),options};
        }
        if (typeof page==='object') {
            const order = lensOrders.find(o=>o.offerId===page.lensOrder);
            if (!order) return;
            const quote = lensQuote(inventory,order);
            options.push({label:order.price?'确认组装':order.flag?'确认换取':'确认拆回',enabled:!quote.error,
                action:{command:{type:'Shop',objectId:id,offerId:order.offerId}}},
                {label:'取消',action:{page:counterBack(page)!,back:true}});
            return {title:order.label,body:quote.detail+'\n'+balance,options};
        }
        const build = page==='optics-build';
        for (const order of lensOrders.filter(o=>o.offerId.startsWith(build?'optics.build.':'optics.strip.'))) {
            const quote = lensQuote(inventory,order);
            if (!build && !quote.used.length) continue;
            options.push({label:order.label,detail:quote.detail,action:{page:{lensOrder:order.offerId}}});
        }
        if (!options.length) options.push({label:'返回',action:{page:'optics',back:true}});
        return {title:build?'组装激光炮':'拆回镜片',body:build?balance:chapterLine('optics.strip'),options};
    }
    if (page === 'lodging') {
        const quote = lodgingQuote(s, map.id, id, gold);
        if (!quote) return;
        const reach = mode === 'walk' && hero.position?.mapId === map.id && interactionInReach(object, hero.position, 1);
        const body = quote.camp ? [
            `全队住宿收取 ${quote.price} G。\n${balance}`,
            reach ? quote.status : '请下车走到对应的柜台前。',
            quote.enabled && reach ? `住宿后余额　${goldAfter(gold, -quote.price)} G` : '',
            quote.aid,
        ].filter(Boolean).join('\n') : `全队住宿收取 ${quote.price} G。\n${balance}`;
        return { title: '住宿', body, options: [
            { label: '确认住宿', enabled: quote.enabled && (!quote.camp || reach && !s.battle && !s.pending), action: { command: { type: 'TownLife', action: 'stay', objectId: id } } },
            { label: '取消', action: { page: 'root' } },
        ] };
    }
    if (page === 'vending') {
        if (!vending) return;
        const vendingService = chapterProgress.townServices.vending;
        const itemName = chapterItems[vendingService.itemId].name;
        const chance = vendingService.prizeChancePercent > 0 ? '，有机会获得额外补给' : '';
        return { title:'自助补给台', body:balance + '\n投币购买' + itemName + chance + '。', options:[{
            label:'购买' + itemName + '　' + townLifePrices.vending + 'G', enabled:gold >= townLifePrices.vending && inventoryHasSpace(inventory.items,HERO,vendingService.itemId),
            action:{command:{type:'TownLife',objectId:id,action:'vending'}},
        }] };
    }
    if (page === 'field-bounties') {
        if (!office || !s.flags.R01_HOME) return;
        const rank = (id: string) => s.rewards[id] === 'pending' ? 0 : s.rewards[id] === 'claimed' ? 2 : 1;
        for (const bounty of [...fieldBounties].sort((a,b) => rank(a.id)-rank(b.id) || a.payout-b.payout)) {
            const poster = bountyPoster(s,bounty);
            const action: CounterAction = s.rewards[bounty.id]==='claimed'
                ? {dialogue:{mapId:map.id,objectId:id,lines:[fieldBountyReport(s,bounty).line]}}
                : {command:{type:'FieldBounty',objectId:id,bountyId:bounty.id,action:s.rewards[bounty.id]==='pending' ? 'report' : 'notice'}};
            options.push({label:bounty.label+'　'+poster.prompt,detail:bounty.payout+'G · '+bounty.areaName,poster,action});
        }
        return { title: '野外通缉', body: '阅读告示后可到对应区域调查。可同时追查数项目标，战果分别结算。', options };
    }
    if (page === 'news') {
        const fleet = workshopReadings(s,map,id);
        const rows = fleet.slice(0,3);
        if (fleet.length > rows.length) rows.push('另有 '+(fleet.length-rows.length)+' 辆，购买时可选车查看。');
        return { title: `${title} · 打听消息`, body: rows.join('\n') || '您想打听什么？', options: topicOptions() };
    }
    if (page === 'storage') {
        if (!storage) return;
        return {
            title: '道具店寄存柜', body: `免费寄存携带的普通物品。已占用 ${town?.storage?.length ?? 0}/${townStorageCapacity} 格。`,
            options: [
                { label: '寄存物品', action: { page: 'deposit' as const } },
                { label: '取回物品', action: { page: 'withdraw' as const } },
            ],
        };
    }
    if (page === 'deposit' || page === 'withdraw') {
        if (!storage) return;
        const deposit = page === 'deposit';
        const source = deposit ? inventory.items.filter(item=>storableItem(item) && canUseInventoryItem(item,HERO,currentTank)) : town?.storage ?? [];
        const full = deposit && (town?.storage?.length ?? 0) >= townStorageCapacity;
        const counts = new Map<string, { item: typeof source[number]; count: number }>();
        for (const item of source) {
            const key = inventoryStackKey(item);
            const entry = counts.get(key);
            if (entry) entry.count++;
            else counts.set(key, { item, count: 1 });
        }
        for (const { item, count } of counts.values()) {
            const { templateId, instanceId } = item;
            const owner = isVehicleCargo(templateId) ? currentTank : HERO;
            const space = deposit ? !full : !!owner && inventoryHasSpace(inventory.items,owner,templateId);
            options.push({ label: inventoryItemName(item,source) + (count > 1 ? ` ×${count}` : ''), enabled: space,
                detail: inventoryWeaponAmmoText(item) || undefined,
                action: { command: { type: 'TownLife', action: page, objectId: id, instanceId } } });
        }
        return { title: deposit ? '寄存物品' : '取回物品', body: full ? (deposit ? '寄存柜已满。' : '随身背包已满。')
            : options.length ? '选中物品，每次办理一件。' : '当前没有可办理的物品。', options };
    }
    if (page === 'furniture') {
        if (!furniture.length) return;
        const lampFitted = furniture.length === 1 && !furniture[0].flag && furnitureOwned(s, furniture[0]);
        return {
            title: '家具柜台', body: (lampFitted ? '父亲已经把工位灯装在维修台旁。' : '购入的陈设会送到锈河镇的家里。') + '\n' + balance,
            options: furniture.map(product => {
                const owned = furnitureOwned(s, product);
                return { label: product.label, detail: owned ? '已布置' : product.price + ' G',
                    enabled: !owned && gold >= product.price, action: { page: { productId: product.id } } };
            }),
        };
    }
    if (typeof page === 'object' && 'productId' in page) {
        const product = furniture.find(entry => entry.id === page.productId);
        if (!product) return;
        return { title: product.label, body: product.price + ' G\n' + balance, options: [
            { label: '确认购买', enabled: !furnitureOwned(s, product) && gold >= product.price,
                action: { command: { type: 'TownLife', action: 'buyFurniture', objectId: id, productId: product.id } } },
            { label: '取消', action: { page: 'furniture' } },
        ] };
    }
    if (page === 'bar-tab' || page === 'relief' || page === 'retire') {
        if (page === 'retire') {
            if (!retire) return;
            options.push({ label: '确认隐退', action: { command: { type: 'TownLife', action: 'retire', objectId: id } } });
            return { title: '隐退', body: '和父亲谈起留在锈河的打算。看完结局可以继续探索。要保存进度，请打开「手记 → 档案管理」。', options };
        }
        const action = page === 'bar-tab' ? 'drink' : 'donate';
        if (!townLifeAvailable(map, id, action, s.flags)) return;
        const contribution = nextReliefContribution(town?.donated);
        const settled = action === 'donate' && (s.flags.RELIEF_MEMORIAL || contribution === 0);
        const price = action === 'donate' && !settled ? contribution : townLifePrices[action];
        const label = action === 'drink' ? '来杯热姜茶' : '为驿站添一份物资';
        options.push({ label, detail: price + ' G', enabled: !settled && gold >= price,
            action: { command: { type: 'TownLife', action, objectId: id } } });
        const body = action === 'drink' ? `炉上一直有热茶。到访消费 ${town?.drinks ?? 0} 次。`
            : settled ? '驿站补给募集完成。公会把补给记录刻在室内的风路捐助纪念牌上。'
                : `为驿站筹措饮水和绷带。已捐 ${town?.donated ?? 0}/${reliefTarget} G。`;
        return { title: page === 'bar-tab' ? '东岸酒吧 · 点饮品' : '公会 · 驿站捐助',
            body: body + '\n' + balance, options };
    }
    if (typeof page === 'object' && !('group' in page)) return;
    const group = typeof page === 'object' ? page.group : page;
    const order = typeof page === 'object' ? page : undefined;
    const recipients = shopRecipients(s,map,id,group,maps);
    const orderSlot = order?.orderSlot;
    const section = orders.find(o=>o.slot===orderSlot);
    if (orderSlot && (!section || group!=='buy')) return;
    const department = section ? '订货 · '+section.name : shopLabel(group,id);
    const shelf = orderSlot ? {orderSlot} : {};
    if (!order?.recipientId && !order?.offerId && recipients.length) {
        const prompt = {buy:'给谁买？',sell:'卖谁的东西？',supply:'给哪辆车补给？',repair:'整备哪辆车？'}[group];
        for (const target of recipients) {
            options.push({label:target.label,detail:target.detail,action:{page:{group,...shelf,recipientId:target.id}}});
        }
        return {title:department,body:prompt+'\n'+balance,options,trade:true};
    }
    const recipient = order?.recipientId && recipients.find(r=>r.id===order.recipientId);
    if (order?.recipientId && !recipient) return;
    const customer = recipient ? recipient.name : title;
    const offers = chapterActions(s, map, id, object, serviceTown, order).filter(offer => offer.shopGroup === group);
    if (typeof page === 'object' && 'offerId' in page) {
        const offer = offers.find(offer => offer.command.type === 'Shop' && offer.command.offerId === page.offerId);
        if (offer?.command.type === 'Shop') {
            const fitting = offer.equipNow?.fittedWeapons ?? offer.equipNow?.armorOption?.fittedWeapons;
            const confirm = id === FATHER_WORKSHOP ? (offer.command.offerId==='tow' ? '确认拖车' : '确认维修') : confirmations[group];
            options.push({ label: confirm, enabled: offer.enabled,
                ...(fitting && offer.enabled && {detail:'放入战车库存，保留现在的装备。'}),
                action: { command: offer.command } });
            const quantity = offer.enabled && offer.quantity && offer.quantity.max > 1 ? offer.quantity : undefined;
            if (quantity) {
                const {max,unit} = quantity;
                options.push({label:'最多　'+max+unit, action:{page:{...page,quantity:max}}},
                    {label:'最少　1'+unit, action:{page:{...page,quantity:1}}});
            }
            if (offer.equipNow) {
                const { enabled, preview, error, armorOption } = offer.equipNow;
                options.push(armorOption ? {
                    label: '购买并卸甲换装', enabled: true, detail: armorOption.preview, fittedWeapons: armorOption.fittedWeapons,
                    action: { command: armorOption.command, armorOption: { ...armorOption, preview: offer.label+'\n'+armorOption.preview } },
                } : {
                    label: '购买并装备', enabled, detail: preview ?? error, fittedWeapons: offer.equipNow.fittedWeapons,
                    action: { command: { ...offer.command, equipNow: true } },
                });
            }
            options.push({ label:'取消', action:{page:counterBack(page)!,back:true} });
            const funds = (campTrader || group === 'supply' || section || offer.equipNow) && offer.balanceAfter !== undefined
                ? '金钱　'+gold+' → '+offer.balanceAfter+' G' : balance;
            // Keep whole stats together beside the vehicle on the confirmation page.
            const details = fitting ? offer.detail.split(' · ') : [];
            const description = details.length >= 4 ? [details.slice(0,2).join(' · '),
                details.slice(2,4).join(' · '), ...details.slice(4)].join('\n') : offer.detail;
            return { title:recipient ? customer+' · '+department : section ? department : title, body: [offer.label,description,funds].join('\n'), options, quantity, trade:true };
        }
    }
    for (const offer of offers) {
        if (offer.command.type !== 'Shop') continue;
        const trial = offer.tryOn;
        const preview = offer.equipNow?.preview ?? offer.equipNow?.armorOption?.preview;
        const change = offer.equipNow?.armorOption?.change;
        const unload = trial?.unloadSp ?? (change && change.fromSp-change.toSp);
        const reason = trial?.blocked ?? (offer.enabled && !preview ? offer.equipNow?.error : undefined);
        const counterBody = trial
            ? [balance,(reason ? '' : '试装　')+'还差 '+trial.shortfall+' G',unload ? '需卸 '+unload+' SP' : ''].filter(Boolean).join('\n')
            : offer.equipNow && offer.balanceAfter !== undefined && !section
                ? '金钱　'+gold+' → '+offer.balanceAfter+' G'+(unload ? '\n需卸 '+unload+' SP' : '') : undefined;
        const detail = trial?.preview ?? preview ?? offer.detail;
        options.push({
            counterBody,
            fittedWeapons: trial?.fittedWeapons ?? offer.equipNow?.fittedWeapons ?? offer.equipNow?.armorOption?.fittedWeapons,
            label: offer.label, detail: reason ? detail+'\n'+reason : detail, enabled: offerAvailable(offer),
            action: { page: { group, ...shelf, offerId: offer.command.offerId, ...(recipient && {recipientId:recipient.id}) } },
        });
    }
    const body = options.length ? (section ? progress()+'\n' : options.some(o=>o.counterBody) ? '' : listPrompts[group]+'\n')+balance
        : `${balance}\n${group === 'sell' ? '背包里没有这家店收购的物品。' : '当前没有可用项目。'}`;
    return { title: section && !recipient ? department : `${customer} · ${department}`, body, options, trade:true };
}
