import { interactionInReach, passable } from '../content/definitions/MapDefinition';
import type { Bounds, MapDefinition, MapObject } from '../content/definitions/MapDefinition';
import { chapterItems, chapterShopRows, chapterSupplies, chapterSupply, defaultPersonalEquipment, specialShell,
    specialShellCapacity, specialShellCount, supplyEffectText, validateSpecialShellLoad } from '../content/definitions/ChapterItems';
import type { ShopRow } from '../content/definitions/ChapterItems';
import { canUseInventoryItem, inventoryHasSpace, isVehicleCargo, markInventoryOwner } from './InventoryOwnership';
import type { ChapterCommand, Components, EquipmentSlot, Position, Snapshot } from './contracts/Contracts';
import type { BattleEquipmentAction } from './contracts/BattleContracts';
import { CORROSION_TURNS } from './contracts/BattleContracts';
import { HERO, INVENTORY, isPersonalSlot, personalEquipmentSlots, TANK } from './contracts/Contracts';
import { copy } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { applySupply, chassisEquipment, driverDefense, initiative, mainGunReady, nearVehicle, personalAttack, personalDefense, planSupply,
    partConditionText, recovered20mm, recovered20mmInstance, repairNeeded, tankDriveReady, vehicleAmmoCapacity, vehicleLoad, vehicleName,
    vehiclePartSlots, vehicleSpecialAmmoCapacity, vehicleWeaponSlots } from './systems/VehicleSystem';

const SHOP = { father: 'facility.r01.father', camp: 'npc.r01.merchant.shazhou' };
const slotNames: Record<EquipmentSlot | 'chassis', string> = {
    weapon: '人用武器', armor: '身部防具', head: '头部防具', arms: '手部防具', legs: '足部防具', protector: '护具', mainGun: '主炮', secondaryGun: '副炮', special: '特殊武器', engine: '发动机', control: 'C装置', chassis: '底盘',
};
const upgradeLimit = Math.max(0, ...chapterShopRows.filter(row => row.operation === 'upgrade').map(row => row.limit!));
export interface ServiceParty {
    actor: Components['actor']; vehicle: Components['vehicle']; inventory: Components['inventory'];
    hero: Position; tank: Position; driver: Components['driver']; flags: Record<string, boolean>; sequence: number;
}
export type ShopGroup = 'buy' | 'sell' | 'supply' | 'repair';
export interface ChapterAction {
    label: string; detail: string; command: ChapterCommand; enabled: boolean; shopGroup?: ShopGroup;
    equipNow?: { enabled: boolean; error?: string };
}
interface Offer { id: string; label: string; detail: string; price: number; item?: string; amount?: number; row?: Readonly<ShopRow>; }
export type ServiceResult = { ok: true; party: ServiceParty; text: string; equip20mm: boolean } | { ok: false; error: string };
const fail = (error: string): ServiceResult => ({ ok: false, error });
export function validGold(amount: number): boolean {
    if (Number.isSafeInteger(amount)) return amount >= 0;
    const tenths = Math.round(amount * 10);
    return Number.isSafeInteger(tenths) && tenths >= 0 && tenths / 10 === amount;
}
function partyFromSnapshot(snapshot: ReadonlyData<Snapshot>, actorId = HERO): ServiceParty {
    const byId = (id: string) => snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)!.components;
    const hero = byId(actorId), tank = byId(hero.driver!.vehicleId || TANK);
    const bag = byId(INVENTORY).inventory!;
    const inventory = actorId === HERO ? bag : { ...bag, equippedIds: hero.partyMember?.mounts };
    return { actor: hero.actor!, vehicle: tank.vehicle!, inventory, hero: hero.position!,
        tank: tank.position!, driver: hero.driver!, flags: snapshot.flags, sequence: snapshot.commandSequence + 1 } as ServiceParty;
}
function localItems(p: ServiceParty): ServiceParty['inventory']['items'] {
    return p.inventory.items.filter(item => canUseInventoryItem(item, p.driver.actorId, p.driver.vehicleId));
}

function cargoOwner(p: ServiceParty, templateId: string): string {
    return isVehicleCargo(templateId) ? p.driver.vehicleId : p.driver.actorId;
}

function mountedItem(p: ServiceParty, slot: EquipmentSlot): string | null {
    return (isPersonalSlot(slot) ? p.actor[slot] : p.vehicle[slot]) || null;
}
function describeItem(id: string): string {
    const item = chapterItems[id];
    if (!item) return id;
    if (item.slot) {
        const parts = [slotNames[item.slot]];
        if (item.attack !== undefined) parts.push('单体攻击 ' + item.attack);
        if (item.defense !== undefined) parts.push((item.slot === 'armor' ? '防御 ' : '防御 +') + item.defense);
        if (item.capacity !== undefined) parts.push('承载 ' + item.capacity + 'kg');
        if (item.kg !== undefined && item.kg > 0) parts.push(item.kg + 'kg');
        return parts.join(' · ');
    }
    const supply = chapterSupply(id);
    if (supply) {
        const condition = supply.exploration === 'nearVehicle' ? '，需在车旁使用' : supply.exploration === 'driving' ? '，需乘车使用' : '';
        return supplyEffectText(supply) + condition;
    }
    return item.name;
}
function shopRows(id: string, map: MapDefinition): readonly Readonly<ShopRow>[] {
    const scope = (map.parentTownId ?? map.id) === 'r01_town' ? 'rust-river' : 'other';
    return chapterShopRows.filter(row => row.shopId === id && (!row.scope || row.scope === scope));
}
export function shopGroups(id: string, map: MapDefinition): ShopGroup[] {
    return Array.from(new Set(shopRows(id, map).map(row => groupFor(row.operation))));
}
function groupFor(operation: ShopRow['operation']): ShopGroup {
    if (operation === 'armor' || operation === 'ammo' || operation === 'specialShell' || operation === 'specialAmmo') return 'supply';
    if (operation === 'repair' || operation === 'tow' || operation === 'upgrade') return 'repair';
    return operation;
}
function shopOffers(id: string, map: MapDefinition, p: ServiceParty): Offer[] {
    const offers: Offer[] = [];
    for (const row of shopRows(id, map)) {
        const offer: Offer = { id: row.offerId, label: row.label || '', detail: row.detail || '', price: row.price || 0, row };
        switch (row.operation) {
            case 'buy': {
                const item = chapterItems[row.itemId!];
                offer.item = item.id;
                offer.label ||= item.name;
                offer.detail ||= describeItem(item.id);
                if (row.stockKey) {
                    const left = Math.max(0, row.stock! - (p.inventory.campPurchases?.[row.stockKey] || 0));
                    offer.detail += ' · 余' + left + '件';
                }
                if (row.unlockFlag && !p.flags[row.unlockFlag]) offer.detail += row.unlockFlag === 'R01_HOME' ? ' · 报平安后到货' : ' · 满足条件后到货';
                break;
            }
            case 'sell': {
                const kinds = row.sellKinds!.split('|');
                for (const itemId of Array.from(new Set(localItems(p).map(item => item.templateId)))) {
                    const item = chapterItems[itemId];
                    if (item?.sell && kinds.includes(item.kind)) offers.push({
                        id: 'sell:' + itemId, label: item.name, detail: '背包持有 ' +
                            localItems(p).filter(entry => entry.templateId === itemId).length + ' 件',
                        price: -item.sell, item: itemId, row,
                    });
                }
                continue;
            }
            case 'armor':
            case 'ammo':
            case 'specialAmmo': {
                const armor = row.operation === 'armor';
                const missing = armor ? vehicleLoad(p.vehicle).armorAddable : row.operation === 'specialAmmo'
                    ? vehicleSpecialAmmoCapacity(p.vehicle) - (p.vehicle.specialAmmo ?? 0) : vehicleAmmoCapacity(p.vehicle) - p.vehicle.ammo;
                offer.amount = Math.max(0, Math.min(row.limit ?? missing, missing));
                offer.label += ' +' + offer.amount + (armor ? ' SP' : '发');
                offer.detail ||= armor ? '每片 ' + row.price + 'G，' + (row.limit ? '每次最多 ' + row.limit + ' 片。' : '补至发动机承载上限。')
                    : '每发 ' + row.price + 'G，每次最多 ' + row.limit + ' 发。';
                offer.price = Math.round(offer.price * 10) * offer.amount / 10;
                break;
            }
            case 'specialShell': {
                const shell = specialShell(row.itemId!)!;
                const count = specialShellCount(p.vehicle), capacity = specialShellCapacity(p.vehicle);
                offer.amount = Math.max(0, Math.min(row.limit!, capacity - count));
                offer.label ||= '装填' + shell.name;
                if (offer.amount) offer.label += ' +' + offer.amount + '发';
                offer.detail ||= `${shell.detail} 每发 ${row.price}G，特种弹仓 ${count}/${capacity} 发。`;
                offer.price *= offer.amount;
                break;
            }
            case 'upgrade': {
                const chassis = chassisEquipment(p.vehicle);
                offer.detail ||= '每级防御+' + chassis.upgradeDefense +
                    '、车重+' + chassis.upgradeWeightKg + 'kg，最多' + row.limit + '级';
                offer.price += (p.vehicle.armorUpgrade || 0) * row.priceStep!;
                break;
            }
            case 'repair':
                if (row.wearPerUnit) offer.price *= Math.ceil(repairNeeded(p.vehicle) / row.wearPerUnit);
                break;
        }
        offers.push(offer);
    }
    return offers;
}
function atVehicle(p: ServiceParty, map: MapDefinition): boolean {
    return (!p.flags.R01_WAKE || !!p.flags.R01_FIRST_TANK) &&
        (p.driver.mode === 'drive' || nearVehicle(p.hero, p.tank, map.vehicleFootprint));
}
type ShopLocation = Bounds & Pick<MapObject, 'fieldAction' | 'resident'>;

function reachShop(p: ServiceParty, map: MapDefinition, object: ShopLocation | null): boolean {
    const footprint = p.driver.mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    return p.hero.mapId === map.id && !!object && interactionInReach(object,p.hero,footprint);
}
function equip(p: ServiceParty, map: MapDefinition | undefined, slot: EquipmentSlot, item: ServiceParty['inventory']['items'][number] | null): string | undefined {
    if (!Object.prototype.hasOwnProperty.call(slotNames, slot) || (slot as string) === 'chassis') return '没有这个装备槽。';
    if (!isPersonalSlot(slot) && (!map || !atVehicle(p, map))) return '请在战车旁更换部件。';
    if (!isPersonalSlot(slot) && p.vehicle.rental) return '出租车辆的配置固定。';
    if (item && (slot === 'mainGun' || slot === 'secondaryGun' || slot === 'special') && p.vehicle.mountSlots && !p.vehicle.mountSlots.includes(slot))
        return '该底盘尚未开设对应安装位。';
    if (!isPersonalSlot(slot) && p.vehicle.partDamage?.[slot])
        return '先修复当前部件，再进行换装。';
    if (!item && !isPersonalSlot(slot) && slot !== 'secondaryGun' && slot !== 'special') return '此部件只能替换。';
    if (item && !canUseInventoryItem(item,p.driver.actorId,p.driver.vehicleId)) return '物品在其他队员或车辆的库存里。';
    if (item && chapterItems[item.templateId]?.defaultEquipment) return '此装备是角色的基础配置。';
    const old = mountedItem(p, slot);
    if (!item && !old) return '这个槽位为空。';
    if (item && old === item.templateId && (slot !== 'engine' || (item.engineUpgrade ?? 0) === (p.vehicle.engineUpgrade ?? 0)))
        return '已经装备同型部件。';
    const ids = p.inventory.equippedIds || {};
    if (item) p.inventory.items.splice(p.inventory.items.indexOf(item), 1);
    if (old) {
        const owner = cargoOwner(p, old);
        if (!inventoryHasSpace(p.inventory.items,owner,old)) return '该库存已满，无法收起旧装备。';
        const fallback = old === recovered20mm ? recovered20mmInstance
            : isPersonalSlot(slot) ? (p.driver.actorId === HERO ? 'starter.' : p.driver.actorId + '.') + slot
            : p.driver.vehicleId === TANK ? 'starter.' + slot : p.driver.vehicleId + '.' + slot;
        let oldId = ids[slot] || fallback;
        if (!ids[slot]) {
            const occupied = new Set([...p.inventory.items.map(entry => entry.instanceId), ...Object.values(ids)]);
            for (let suffix = 2; occupied.has(oldId); suffix++) oldId = `${fallback}.${suffix}`;
        }
        p.inventory.items.push(markInventoryOwner({ instanceId: oldId, templateId: old,
            ...(slot === 'engine' && p.vehicle.engineUpgrade ? {engineUpgrade:p.vehicle.engineUpgrade} : {}) },owner));
    }
    if (isPersonalSlot(slot)) {
        p.actor[slot] = item?.templateId || null;
        if (slot === 'protector') delete p.actor.protectorWear;
    }
    else {
        const oldLoad = vehicleLoad(p.vehicle);
        if (slot === 'mainGun' || slot === 'control' || slot === 'engine') p.vehicle[slot] = item!.templateId;
        else p.vehicle[slot] = item?.templateId || null;
        if (slot === 'engine') p.vehicle.engineUpgrade = item?.engineUpgrade ?? 0;
        const load = vehicleLoad(p.vehicle);
        if (load.remainingKg < 0 && load.remainingKg <= oldLoad.remainingKg)
            return '超出发动机承载。可卸下装甲或增载后再换装。';
        if (slot === 'mainGun' && p.vehicle.ammo > vehicleAmmoCapacity(p.vehicle)) return '现有炮弹超过新主炮的弹仓容量。';
        if (slot === 'special' && item && (p.vehicle.specialAmmo ?? 0) > vehicleSpecialAmmoCapacity(p.vehicle))
            return '现有 S-E 弹药超过新武器的弹仓容量。';
        p.vehicle.maxSp = load.armorLimit;
    }
    if (item) ids[slot] = item.instanceId;
    else delete ids[slot];
    p.inventory.equippedIds = ids;
    return undefined;
}

/** Both the UI quotes and the authoritative command handler use the same checks and prices. */
export function prepareChapterAction(current: ServiceParty, map: MapDefinition, cmd: ChapterCommand,
    shop: ShopLocation | null = cmd.type === 'Shop' ? map.objects.find(object => object.id === cmd.objectId) ?? null : null,
    serviceTown = map): ServiceResult {
    const p = copy(current);
    const bag = p.inventory;
    const done = (message: string): ServiceResult => ({ ok: true, party: p, text: message, equip20mm: p.vehicle.secondaryGun === recovered20mm });
    if (cmd.type === 'Equipment') {
        if (cmd.action === 'name') {
            if (p.vehicle.rental) return fail('借用车辆不能改名。');
            const reachable = cmd.vehicleId === undefined ? atVehicle(p, map)
                : (!p.flags.R01_WAKE || p.flags.R01_FIRST_TANK) && (p.tank.mapId === map.id || p.tank.mapId === map.parentTownId);
            if (!reachable) return fail('请先走到战车旁。');
            if (typeof cmd.name !== 'string') return fail('车名需要1至8个字。');
            const name = cmd.name.trim();
            if (!name || Array.from(name).length > 8 || /[\u0000-\u001f\u007f]/.test(name)) return fail('车名需要1至8个字。');
            p.vehicle.name = name;
            return done('车身铭牌已改为「' + name + '」。');
        }
        if (cmd.action === 'unloadArmor') {
            if (!atVehicle(p, map) || p.vehicle.rental) return fail('请走到自己的战车旁。');
            const load = vehicleLoad(p.vehicle);
            const amount = Math.max(0, p.vehicle.sp - load.armorLimit);
            if (!amount) return fail('没有需要卸下的装甲。');
            p.vehicle.sp -= amount;
            p.vehicle.maxSp = load.armorLimit;
            return done('卸下 ' + amount + ' SP 的装甲。');
        }
        const installing = cmd.action === 'install20mm' || cmd.action === 'equip';
        const items = localItems(p);
        const item = cmd.action === 'equip' ? items.find(i => i.instanceId === cmd.instanceId)
            : cmd.action === 'install20mm' ? items.find(i => i.templateId === recovered20mm) : undefined;
        const slot = cmd.action === 'unequip' ? cmd.slot : cmd.action === 'remove20mm' ? 'secondaryGun' : chapterItems[item?.templateId || '']?.slot;
        if (installing && !item) return fail('背包中没有这件装备。');
        if (!slot || slot === 'chassis' || !Object.prototype.hasOwnProperty.call(slotNames, slot)) return fail('没有可用的装备槽。');
        if (cmd.action === 'remove20mm' && p.vehicle.secondaryGun !== recovered20mm) return fail('副炮槽未安装20mm机关炮。');
        const error = equip(p, map, slot, item || null);
        return error ? fail(error) : done(installing ? '已装备' + chapterItems[item!.templateId].name + '。' : '已卸下' + slotNames[slot] + '，放回背包。');
    }
    if (cmd.type === 'UseSupply') {
        const supply = chapterSupply(cmd.itemId);
        if (!supply?.exploration) return fail('没有这种道具。');
        const plan = planSupply(supply, 'exploration', p.actor, p.vehicle, { driving: p.driver.mode === 'drive', atVehicle: atVehicle(p, map) });
        if (plan.error === 'vehicle') return fail(supply.exploration === 'driving' ? '请在车内使用。' : '请到自己的战车旁使用。');
        const index = bag.items.findIndex(item => item.templateId === supply.id && canUseInventoryItem(item,p.driver.actorId,p.driver.vehicleId));
        if (index < 0) return fail('背包中没有' + supply.name + '。');
        if (plan.error === 'clean') return fail('当前没有酸蚀。');
        if (plan.error) return fail('已经补满。');
        applySupply(supply, plan.amount, p.actor, p.vehicle);
        bag.items.splice(index, 1);
        return done('使用' + supply.name + '，' + supplyEffectText(supply, plan.amount) + '。');
    }
    if (cmd.type !== 'Shop' || !reachShop(p, map, shop)) return fail('请靠近对应的店员。');
    if (cmd.objectId === SHOP.camp && p.driver.mode !== 'walk') return fail('请下车进入商队营地。');
    const offer = shopOffers(cmd.objectId, map, p).find(o => o.id === cmd.offerId);
    if (!offer) return fail('此处没有这项服务。');
    const row = offer.row;
    const slot = offer.item ? chapterItems[offer.item].slot : undefined;
    if (cmd.equipNow && (row?.operation !== 'buy' || !slot || slot === 'chassis')) return fail('这件商品无法装备。');
    if (row?.unlockFlag && !p.flags[row.unlockFlag])
        return fail(row.unlockFlag === 'R01_HOME' ? '先回锈河镇报平安。' : '还未满足解锁条件。');
    if (row?.stockKey) {
        const sold = bag.campPurchases?.[row.stockKey] || 0;
        if (sold >= row.stock!) return fail('这趟商队已经售罄。');
        bag.campPurchases = { ...bag.campPurchases, [row.stockKey]: sold + 1 };
    }
    if (bag.money < offer.price) return fail('持有金钱不足。');
    const wholeGold = Number.isSafeInteger(bag.money) && Number.isSafeInteger(offer.price);
    const balanceTenths = Math.round(bag.money * 10) - Math.round(offer.price * 10);
    if (!wholeGold && !Number.isSafeInteger(balanceTenths)) return fail('金钱数额超出可用范围。');
    const balance = wholeGold ? bag.money - offer.price : balanceTenths / 10;
    if (!validGold(balance)) return fail('金钱数额超出可用范围。');
    let receipt = offer.label + '完成。';
    if (offer.item) {
        if (offer.price < 0) {
            const index = bag.items.findIndex(i => i.templateId === offer.item && canUseInventoryItem(i,p.driver.actorId,p.driver.vehicleId));
            if (index < 0) return fail('没有可出售的物品。');
            bag.items.splice(index, 1);
            receipt = '已出售' + offer.label + '。';
        } else {
            const owner = cargoOwner(p, offer.item);
            const item = markInventoryOwner({ templateId: offer.item, instanceId: 'trade.' + p.sequence },owner);
            if (cmd.equipNow && slot && slot !== 'chassis') {
                // Equip consumes the purchased item before checking space for the replaced part.
                bag.items.push(item);
                const error = equip(p, map, slot, item);
                if (error) return fail(error);
                receipt = '已购买并装备' + offer.label + '。';
            } else {
                if (!inventoryHasSpace(bag.items,owner,item.templateId)) return fail('该库存已满。');
                bag.items.push(item);
                receipt = '已购买' + offer.label + '。';
            }
        }
    } else {
        if (p.flags.R01_WAKE && !p.flags.R01_FIRST_TANK) return fail('尚未取得战车。');
        if (cmd.objectId === SHOP.father && !p.flags.R01_HOME) return fail('先向父亲报平安。');
        if (row?.operation === 'tow') {
            if (p.driver.towedVehicleId) return fail('请先解除拖行。');
            if (p.driver.mode === 'drive' || atVehicle(p, map)) return fail('战车已经在这里。');
            const garage = serviceTown.spawns.garage || serviceTown.spawns.gate_safe;
            if (!garage || !passable(serviceTown, garage, 'drive')) return fail('没有可用的车位。');
            if (p.tank.mapId === serviceTown.id && p.tank.x === garage.x && p.tank.y === garage.y) return fail('战车已经在车位上。');
            p.tank = { ...garage, mapId: serviceTown.id };
        } else {
            if (p.tank.mapId !== map.id && p.tank.mapId !== map.parentTownId) return fail('先把战车开进镇，或去父亲修理铺拖车。');
            if (row?.operation === 'armor') {
                if (!offer.amount) return fail(vehicleLoad(p.vehicle).remainingKg < 0 ? '车辆超载，无法补装甲。' : '装甲已满。');
                p.vehicle.sp += offer.amount!;
            } else if (row?.operation === 'ammo') {
                if (p.vehicle.ammo >= vehicleAmmoCapacity(p.vehicle)) return fail('弹仓已满。');
                p.vehicle.ammo += offer.amount!;
            } else if (row?.operation === 'specialAmmo') {
                if (!p.vehicle.special) return fail('请先安装 S-E 武器。');
                if (!offer.amount) return fail('S-E 弹仓已满。');
                p.vehicle.specialAmmo = (p.vehicle.specialAmmo ?? 0) + offer.amount;
            } else if (row?.operation === 'specialShell') {
                if (!specialShellCapacity(p.vehicle)) return fail('这辆车未开设特种弹仓。');
                if (!offer.amount) return fail('特种弹仓已满。');
                const id = row.itemId!;
                p.vehicle.loadedShells = { ...p.vehicle.loadedShells, [id]: (p.vehicle.loadedShells?.[id] ?? 0) + offer.amount };
            } else if (row?.operation === 'upgrade') {
                if (p.vehicle.rental) return fail('出租车辆的配置固定。');
                if ((p.vehicle.armorUpgrade || 0) >= row.limit!) return fail('本地底盘强化已达上限。');
                p.vehicle.armorUpgrade = (p.vehicle.armorUpgrade || 0) + 1;
                const load = vehicleLoad(p.vehicle);
                if (load.remainingKg < 0) return fail('强化后超载，请先更换发动机。');
                p.vehicle.maxSp = load.armorLimit;
            } else if (row?.operation === 'repair') {
                if (!repairNeeded(p.vehicle)) return fail('部件状态良好。');
                delete p.vehicle.wear;
                p.vehicle.partDamage = {};
            }
        }
    }
    bag.money = balance;
    return done(receipt + (offer.price ? (offer.price < 0 ? '收入' : '支付') + Math.abs(offer.price) + 'G。' : ''));
}

export function chapterActions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, objectId?: string, shop?: ShopLocation | null, serviceTown?: MapDefinition): ChapterAction[] {
    const p = partyFromSnapshot(snapshot);
    const action = (label: string, detail: string, command: ChapterCommand): ChapterAction => {
        const plan = prepareChapterAction(p, map, command, shop, serviceTown);
        return { label, detail: 'error' in plan ? detail + ' · ' + plan.error : detail, command, enabled: plan.ok && !snapshot.battle && !snapshot.pending };
    };
    if (objectId) return shopOffers(objectId, map, p).map(o => {
        const operation = o.row!.operation;
        const command = { type: 'Shop' as const, objectId, offerId: o.id };
        const slot = o.item ? chapterItems[o.item].slot : undefined;
        const equip = operation === 'buy' && slot && slot !== 'chassis'
            ? prepareChapterAction(p, map, { ...command, equipNow: true }, shop, serviceTown) : undefined;
        return {
            ...action(o.label + ' ' + Math.abs(o.price) + 'G', o.detail, command),
            shopGroup: groupFor(operation),
            ...(equip && { equipNow: { enabled: equip.ok && !snapshot.battle && !snapshot.pending, error: 'error' in equip ? equip.error : undefined } }),
        };
    });
    const actions: ChapterAction[] = [];
    const items = localItems(p);
    for (const supply of chapterSupplies('exploration')) {
        const count = items.filter(i => i.templateId === supply.id).length;
        actions.push(action(supply.name + ' ×' + count, describeItem(supply.id), { type: 'UseSupply', itemId: supply.useId }));
    }
    for (const id of Array.from(new Set(items.map(i => i.templateId)))) {
        const slot = chapterItems[id]?.slot;
        if (!slot || slot === 'chassis' || chapterItems[id].defaultEquipment) continue;
        const item = items.find(i => i.templateId === id)!;
        const old = mountedItem(p, slot), oldName = chapterItems[old || '']?.name || '空';
        actions.push(action('装备' + chapterItems[id].name, '当前' + oldName + ' → ' + describeItem(id),
            { type: 'Equipment', action: 'equip', instanceId: item.instanceId }));
    }
    for (const slot of [...personalEquipmentSlots, 'secondaryGun', 'special'] as const) {
        const old = mountedItem(p, slot);
        if (old) actions.push(action('卸下' + (chapterItems[old]?.name || slotNames[slot]), '收回背包', { type: 'Equipment', action: 'unequip', slot }));
    }
    const extraArmor = p.vehicle.sp - vehicleLoad(p.vehicle).armorLimit;
    if (extraArmor > 0) actions.push(action('卸下超载装甲', '卸下 ' + extraArmor + ' SP', { type: 'Equipment', action: 'unloadArmor' }));
    return actions;
}
export function prepareBattleEquipment(current: ServiceParty, command: BattleEquipmentAction, actorId = current.driver.actorId): ServiceResult {
    if (current.driver.mode !== 'walk') return fail('请下车后再更换个人装备。');
    if (command.action !== 'equip' && command.action !== 'unequip') return fail('无效的换装指令。');
    const party = copy(current);
    const item = command.action === 'equip' ? party.inventory.items.find(i => i.instanceId === command.instanceId && canUseInventoryItem(i,actorId)) : undefined;
    if (command.action === 'equip' && !item) return fail('背包中没有这件装备。');
    const slot = command.action === 'unequip' ? command.slot : chapterItems[item!.templateId]?.slot;
    if (!slot || !isPersonalSlot(slot)) return fail('战斗中只能更换人物武器与防具。');
    const previous = party.actor[slot];
    const error = equip(party, undefined, slot, item ?? null);
    if (error) return fail(error);
    const previousName = chapterItems[previous || '']?.name || slotNames[slot];
    const text = item ? `已装备${chapterItems[item.templateId].name}。` : `已卸下${previousName}，放回背包。`;
    return { ok: true, party, text, equip20mm: false };
}

interface BattleEquipmentOption {
    id: string; label: string; enabled: boolean; command: BattleEquipmentAction;
}
export function battleEquipmentOptions(snapshot: ReadonlyData<Snapshot>, actorId = HERO): BattleEquipmentOption[] {
    const party = partyFromSnapshot(snapshot,actorId);
    const { actor, inventory } = party;
    const options: BattleEquipmentOption[] = [];
    const add = (id: string, label: string, command: BattleEquipmentAction, stat: 'weapon' | 'armor') => {
        const plan = prepareBattleEquipment(party, command);
        if ('error' in plan) options.push({ id, label: `${label} · ${plan.error}`, enabled: false, command });
        else {
            const value = stat === 'weapon' ? personalAttack : personalDefense;
            options.push({ id, label: `${label}　${stat === 'weapon' ? '攻击' : '防御'} ${value(actor)}→${value(plan.party.actor)}`, enabled: true, command });
        }
    };
    const owned = inventory.items.filter(item => canUseInventoryItem(item, actorId));
    for (const templateId of Array.from(new Set(owned.map(item => item.templateId)))) {
        const def = chapterItems[templateId], slot = def?.slot;
        if (!slot || !isPersonalSlot(slot) || def.defaultEquipment || actor[slot] === templateId) continue;
        const item = owned.find(i => i.templateId === templateId)!;
        add(`equip:${item.instanceId}`, `装备${def.name}`, { type: 'Equip', action: 'equip', instanceId: item.instanceId }, slot === 'weapon' ? 'weapon' : 'armor');
    }
    for (const slot of personalEquipmentSlots) {
        const def = chapterItems[actor[slot] || ''];
        if (def) add(`unequip:${slot}`, `卸下${def.name}`, { type: 'Equip', action: 'unequip', slot }, slot === 'weapon' ? 'weapon' : 'armor');
    }
    return options;
}

export function equipmentSummary(snapshot: ReadonlyData<Snapshot>): string {
    const p = partyFromSnapshot(snapshot), v = p.vehicle, load = vehicleLoad(v);
    const name = (id?: string | null, empty = '空') => chapterItems[id || '']?.name || empty;
    const hero = '猎手 Lv.' + p.actor.level + '　' + name(p.actor.weapon, defaultPersonalEquipment.weapon.name) + ' / ' + name(p.actor.armor, defaultPersonalEquipment.armor.name) +
        '　攻' + personalAttack(p.actor) + ' 防' + personalDefense(p.actor) +
        '\n行动力　徒步 ' + initiative(p.actor, false) + ' / 驾驶 ' + initiative(p.actor, true);
    const extras = personalEquipmentSlots.slice(2).flatMap(slot => p.actor[slot] ? [slotNames[slot] + ' ' + name(p.actor[slot])] : []);
    const extraText = extras.length ? '\n' + extras.join(' · ') : '';
    if (p.flags.R01_WAKE && !p.flags.R01_FIRST_TANK) return hero + extraText + '\n尚未取得战车';
    const state = !tankDriveReady(v) ? '无法自走' : !mainGunReady(v) ? '主炮大破' : repairNeeded(v) ? '有受损部件' : '完好';
    const damaged = vehiclePartSlots.flatMap(slot => v[slot] && partConditionText(v, slot) !== '完好'
        ? [slotNames[slot] + ' ' + partConditionText(v, slot)] : []);
    return hero + extraText + '\n' + vehicleName(v) + '　' + state + '　SP ' + v.sp + '/' + v.maxSp + '　弹 ' + v.ammo + '/' + vehicleAmmoCapacity(v) +
        '　防' + driverDefense(v) + '\n' + name(v.mainGun) + ' / 副炮 ' + name(v.secondaryGun) + ' / S-E ' + name(v.special) +
        '\n' + name(v.engine) + ' / ' + name(v.control) + '　载重 ' + load.kg + '/' + load.capacity + 'kg　底盘 +' + (v.armorUpgrade || 0) +
        (damaged.length ? '\n部件　' + damaged.join(' · ') : '');
}

/** New optional fields leave earlier exploration saves readable. */
export function validateEquipmentSave(actor: Components['actor'], vehicle: Components['vehicle'], bag: Components['inventory'],
    flags: Record<string, boolean>, checkCannon = true): void {
    const within = (v: number, min: number, max: number): boolean => Number.isSafeInteger(v) && v >= min && v <= max;
    if (vehicle.name !== undefined && (typeof vehicle.name !== 'string' || !vehicle.name.trim() || vehicle.name !== vehicle.name.trim() ||
        Array.from(vehicle.name).length > 8 || /[\u0000-\u001f\u007f]/.test(vehicle.name))) throw new Error('Invalid vehicle name');
    if (vehicle.wear !== undefined && !within(vehicle.wear, 0, 40)) throw new Error('Invalid vehicle wear');
    if (vehicle.armorUpgrade !== undefined && !within(vehicle.armorUpgrade, 0, upgradeLimit)) throw new Error('Invalid chassis upgrade');
    if (vehicle.partDamage !== undefined && (!vehicle.partDamage || typeof vehicle.partDamage !== 'object' || Array.isArray(vehicle.partDamage)
        || Object.entries(vehicle.partDamage).some(([slot, condition]) =>
            !vehiclePartSlots.includes(slot as typeof vehiclePartSlots[number]) || !vehicle[slot as typeof vehiclePartSlots[number]]
                || (condition !== 'damaged' && condition !== 'broken')))) throw new Error('Invalid vehicle part condition');
    for (const level of [vehicle.engineUpgrade, vehicle.shellCapacityUpgrade])
        if (level !== undefined && !within(level, 0, 2)) throw new Error('Invalid workshop upgrade');
    if (vehicle.mountSlots !== undefined && (!Array.isArray(vehicle.mountSlots) || new Set(vehicle.mountSlots).size !== vehicle.mountSlots.length
        || vehicle.mountSlots.some(slot => !vehicleWeaponSlots.includes(slot))
        || (['secondaryGun', 'special'] as const).some(slot => vehicle[slot] && !vehicle.mountSlots!.includes(slot))))
        throw new Error('Invalid chassis mounts');
    if (vehicle.mountUpgrades !== undefined && (!Array.isArray(vehicle.mountUpgrades)
        || new Set(vehicle.mountUpgrades).size !== vehicle.mountUpgrades.length
        || vehicle.mountUpgrades.some(slot => !vehicleWeaponSlots.includes(slot) || !vehicle.mountSlots?.includes(slot))))
        throw new Error('Invalid added chassis mounts');
    if (![vehicle.sp, vehicle.maxSp, vehicle.ammo].every(n => within(n, 0, Number.MAX_SAFE_INTEGER)))
        throw new Error('Invalid vehicle state');
    for (const slot of personalEquipmentSlots) {
        const id = actor[slot];
        if (id !== undefined && id !== null && (chapterItems[id]?.slot !== slot || chapterItems[id].defaultEquipment))
            throw new Error('Invalid personal equipment');
    }
    for (const slot of ['chassis', 'engine', 'control', 'mainGun', 'secondaryGun', 'special'] as const) {
        const id = vehicle[slot];
        if (id !== null && chapterItems[id]?.slot !== slot) throw new Error('Invalid vehicle equipment');
    }
    if (vehicle.ammo > vehicleAmmoCapacity(vehicle)) throw new Error('Invalid main cannon ammunition');
    if (vehicle.special && (vehicle.specialAmmo ?? 0) > vehicleSpecialAmmoCapacity(vehicle)) throw new Error('Invalid S-E ammunition');
    if ([actor.corrosion, vehicle.corrosion].some(value => value !== undefined && !within(value, 1, CORROSION_TURNS)))
        throw new Error('Invalid corrosion duration');
    validateSpecialShellLoad(vehicle);
    if (bag.items.some(item => !chapterItems[item.templateId] || chapterItems[item.templateId].defaultEquipment ||
        item.engineUpgrade !== undefined && (chapterItems[item.templateId].slot !== 'engine' || !within(item.engineUpgrade,1,2))))
        throw new Error('Invalid inventory item template');
    if (bag.equippedIds !== undefined) {
        if (!bag.equippedIds || typeof bag.equippedIds !== 'object' || Array.isArray(bag.equippedIds)) throw new Error('Invalid equipped instances');
        const ids = new Set(bag.items.map(i => i.instanceId));
        for (const [key, instance] of Object.entries(bag.equippedIds)) {
            const slot = key as EquipmentSlot;
            const item = isPersonalSlot(slot) ? actor[slot] : vehicle[slot];
            if (!Object.prototype.hasOwnProperty.call(slotNames, slot) || !item || chapterItems[item]?.slot !== slot ||
                typeof instance !== 'string' || !instance || ids.has(instance)) throw new Error('Invalid equipped instance');
            ids.add(instance);
        }
    }
    const cannonCount = bag.items.filter(i => i.templateId === recovered20mm).length + Number(vehicle.secondaryGun === recovered20mm);
    if (checkCannon && (cannonCount > 1 || (flags.R01_20MM_REWARD && cannonCount !== 1))) throw new Error('Invalid recovered cannon ownership');
    if (bag.campPurchases !== undefined) {
        if (!bag.campPurchases || typeof bag.campPurchases !== 'object' || Array.isArray(bag.campPurchases)) throw new Error('Invalid camp stock');
        for (const [key, count] of Object.entries(bag.campPurchases)) {
            const product = chapterShopRows.find(row => row.stockKey === key);
            if (!product || !within(count, 0, product.stock!)) throw new Error('Invalid camp stock');
        }
    }
}
