import type { MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { chapterItems } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { HUNTER_OFFICE } from '../../simulation/ChapterDialogue';
import { chapterActions, shopGroups } from '../../simulation/ChapterServices';
import { canUseInventoryItem, inventoryHasSpace, isVehicleCargo } from '../../simulation/InventoryOwnership';
import type { ShopGroup } from '../../simulation/ChapterServices';
import { HERO, INVENTORY } from '../../simulation/contracts/Contracts';
import type { InteractionPresentation, PlayerCommand, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { furnitureOwned, furnitureProducts, nextReliefContribution, reliefTarget, storableItem, townLifeAvailable, townLifePrices, townStorageCapacity } from '../../simulation/systems/TownLifeSystem';
import { lodgingPrice } from '../../simulation/systems/FieldSites';
import { conversationTopics } from './FieldGuide';
import { fieldBounties, fieldBountySeen } from '../../simulation/systems/FieldBountySystem';
import { isAidPoint } from '../../simulation/systems/PartySystem';

export type CounterPage = 'root' | 'news' | ShopGroup | { group: ShopGroup; offerId: string }
    | 'storage' | 'deposit' | 'withdraw' | 'lodging' | 'bar-tab' | 'furniture' | { productId: string }
    | 'relief' | 'retire' | 'field-bounties' | 'vending';
type CounterAction = { page: CounterPage } | { command: PlayerCommand } | { dialogue: InteractionPresentation };
interface CounterMenuModel { title: string; body: string; options: CounterOption[]; }
interface CounterOption {
    label: string;
    detail?: string;
    enabled?: boolean;
    action: CounterAction;
}
const groupLabels: Record<ShopGroup, string> = { buy: '购买', sell: '出售', supply: '战车补给', repair: '维修与改造' };
const confirmations: Record<ShopGroup, string> = { buy: '确认购买', sell: '确认出售', supply: '确认补给', repair: '确认办理' };
const listPrompts: Record<ShopGroup, string> = { buy: '您想买哪一件？', sell: '您想卖哪一件？',
    supply: '需要补充什么？', repair: '要办理哪项服务？' };
const groupOrder: ShopGroup[] = ['buy', 'sell', 'supply', 'repair'];

export function counterBack(page: CounterPage): CounterPage | undefined {
    if (page === 'deposit' || page === 'withdraw') return 'storage';
    if (typeof page === 'object' && 'productId' in page) return 'furniture';
    return typeof page === 'object' ? page.group : page === 'root' ? undefined : 'root';
}

export function counterMenu(s: ReadonlyData<Snapshot>, map: MapDefinition,
    object: Pick<MapObject, 'id' | 'label' | 'x' | 'y' | 'width' | 'height' | 'fieldAction' | 'recruitment' | 'recoveryPoint' | 'requiresFlag'>, page: CounterPage, serviceTown?: MapDefinition): CounterMenuModel | undefined {
    const id = object.id, groups = shopGroups(id, map);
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
    const revive=isAidPoint(object) && s.ecs.entities.some(entry=>entry.components.partyMember?.recovery==='carried');
    if (!groups.length && !office && !topics.length && !storage && !servings && !furniture.length && bedPrice === undefined && !donations && !retire && !vending && !recruit && !revive) return;
    const inventory = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const gold = inventory.money;
    const currentTank = s.ecs.entities.find(entry=>entry.components.identity?.persistentId===HERO)?.components.driver?.vehicleId;
    const title = object.label;
    const options: CounterOption[] = [];
    const topicOptions = (): CounterOption[] => topics.map(topic => ({ label: topic.label, action: { dialogue: topic.presentation } }));
    const balance = `持有金钱　${gold} G`;
    if (page === 'root') {
        const labels = groupOrder.filter(group => groups.includes(group));
        options.push(...labels.map(group => ({ label: groupLabels[group], action: { page: group } })));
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
        if (revive) options.push({label:'救治队员',action:{command:{type:'Party',action:'revive',objectId:id}}});
        if (office && s.flags.R01_HOME && fieldBounties.length) addTownPage('野外通缉', 'field-bounties');
        if (storage) addTownPage('寄存柜', 'storage');
        if (vending) addTownPage('自助补给台', 'vending');
        if (servings) addTownPage('点饮品', 'bar-tab');
        if (bedPrice !== undefined) addTownPage('住宿', 'lodging');
        if (furniture.length) addTownPage('家具柜台', 'furniture');
        if (donations) addTownPage('捐助驿站', 'relief');
        if (retire) addTownPage('结束猎人生涯', 'retire');
        const body = groups.length ? '您想看看什么？\n'+balance
            : office || furniture.length || retire ? '您要办哪项业务？' : topics.length ? '您想打听什么？' : '';
        return { title, body, options };
    }
    if (page === 'lodging') {
        if (bedPrice === undefined) return;
        return { title: '住宿', body: `全队住宿收取 ${bedPrice} G。\n${balance}`, options: [
            { label: '确认住宿', enabled: gold >= bedPrice, action: { command: { type: 'TownLife', action: 'stay', objectId: id } } },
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
        for (const bounty of [...fieldBounties].sort((a,b) => rank(a.id)-rank(b.id))) {
            const status = s.rewards[bounty.id];
            const actionLabel = status === 'pending' ? '领取赏金' : status === 'claimed' ? '已结案'
                : fieldBountySeen(s.flags,bounty.id) ? '查阅线索' : '查看通缉';
            options.push({ label: bounty.label + '　' + actionLabel,
                detail: bounty.payout + 'G · ' + bounty.areaName,
                enabled: status !== 'claimed', action: { command: {
                    type:'FieldBounty', objectId:id, bountyId:bounty.id, action:status === 'pending' ? 'report' : 'notice' } } });
        }
        return { title: '野外通缉', body: '阅读告示后可到对应区域调查。可同时追查数项目标，战果分别结算。', options };
    }
    if (page === 'news') return { title: `${title} · 打听消息`, body: '您想打听什么？', options: topicOptions() };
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
        const counts = new Map<string, { instanceId: string; count: number }>();
        for (const item of source) {
            const entry = counts.get(item.templateId);
            if (entry) entry.count++;
            else counts.set(item.templateId, { instanceId: item.instanceId, count: 1 });
        }
        for (const [templateId, entry] of counts) {
            const owner = isVehicleCargo(templateId) ? currentTank : HERO;
            const space = deposit ? !full : !!owner && inventoryHasSpace(inventory.items,owner,templateId);
            options.push({ label: chapterItems[templateId].name + (entry.count > 1 ? ` ×${entry.count}` : ''), enabled: space,
                action: { command: { type: 'TownLife', action: page, objectId: id, instanceId: entry.instanceId } } });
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
            return { title: '隐退', body: '和父亲谈起留在锈河的打算。结局播放后可在这里继续探索，保存进度请使用顶部的保存按钮。', options };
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
    const group = typeof page === 'object' ? page.group : page;
    const offers = chapterActions(s, map, id, object, serviceTown).filter(offer => offer.shopGroup === group);
    if (typeof page === 'object') {
        const offer = offers.find(offer => offer.command.type === 'Shop' && offer.command.offerId === page.offerId);
        if (offer?.command.type === 'Shop') {
            options.push({ label: confirmations[group], enabled: offer.enabled, action: { command: offer.command } });
            if (offer.equipNow) options.push({
                label: '购买并装备', enabled: offer.equipNow.enabled, detail: offer.equipNow.error,
                action: { command: { ...offer.command, equipNow: true } },
            });
            options.push({ label: '取消', action: { page: group } });
            return { title, body: `${offer.label}\n${offer.detail}\n${balance}`, options };
        }
    }
    for (const offer of offers) {
        if (offer.command.type !== 'Shop') continue;
        options.push({
            label: offer.label, detail: offer.detail, enabled: offer.enabled || offer.equipNow?.enabled,
            action: { page: { group, offerId: offer.command.offerId } },
        });
    }
    const body = options.length ? `${listPrompts[group]}\n${balance}`
        : `${balance}\n${group === 'sell' ? '背包里没有这家店收购的物品。' : '当前没有可用项目。'}`;
    return { title: `${title} · ${groupLabels[group]}`, body, options };
}
