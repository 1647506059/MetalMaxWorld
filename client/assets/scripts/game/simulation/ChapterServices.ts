import { passable } from '../content/definitions/MapDefinition';
import type { Bounds, MapDefinition } from '../content/definitions/MapDefinition';
import { chapterItems, chapterShopRows, chapterSupplies, chapterSupply, defaultPersonalEquipment, supplyEffectText } from '../content/definitions/ChapterItems';
import type { ShopRow } from '../content/definitions/ChapterItems';
import type { ChapterCommand, Components, EquipmentSlot, Position, Snapshot } from './contracts/Contracts';
import { HERO, INVENTORY, TANK } from './contracts/Contracts';
import { copy } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { applySupply, chassisEquipment, driverDefense, mainGunReady, nearVehicle, personalAttack, personalDefense, planSupply,
    recovered20mm, recovered20mmInstance, tankDriveReady, vehicleAmmoCapacity, vehicleLoad, vehicleName } from './systems/VehicleSystem';

const SHOP = { father: 'facility.r01.father', camp: 'npc.r01.merchant.shazhou' };
const BAG_LIMIT = 20;
const humanSlots: EquipmentSlot[] = ['weapon', 'armor'];
const slotNames: Record<EquipmentSlot | 'chassis', string> = {
    weapon: '人用武器', armor: '防具', mainGun: '主炮', secondaryGun: '副炮', special: '特殊武器', engine: '发动机', control: 'C装置', chassis: '底盘',
};
const upgradeLimit = Math.max(0, ...chapterShopRows.filter(row => row.operation === 'upgrade').map(row => row.limit!));
export interface ServiceParty {
    actor: Components['actor']; vehicle: Components['vehicle']; inventory: Components['inventory'];
    hero: Position; tank: Position; driver: Components['driver']; flags: Record<string, boolean>; sequence: number;
}
export interface ChapterAction { label: string; detail: string; command: ChapterCommand; enabled: boolean; }
interface Offer { id: string; label: string; detail: string; price: number; item?: string; amount?: number; row?: Readonly<ShopRow>; }
export type ServiceResult = { ok: true; party: ServiceParty; text: string; equip20mm: boolean } | { ok: false; error: string };
const fail = (error: string): ServiceResult => ({ ok: false, error });
function partyFromSnapshot(snapshot: ReadonlyData<Snapshot>): ServiceParty {
    const byId = (id: string) => snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)!.components;
    const hero = byId(HERO), tank = byId(TANK);
    return { actor: hero.actor!, vehicle: tank.vehicle!, inventory: byId(INVENTORY).inventory!, hero: hero.position!,
        tank: tank.position!, driver: hero.driver!, flags: snapshot.flags, sequence: snapshot.commandSequence + 1 } as ServiceParty;
}
function mountedItem(p: ServiceParty, slot: EquipmentSlot): string | null {
    return (slot === 'weapon' || slot === 'armor' ? p.actor[slot] : p.vehicle[slot]) || null;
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
function shopOffers(id: string, p: ServiceParty): Offer[] {
    const offers: Offer[] = [];
    for (const row of chapterShopRows) {
        if (row.shopId !== id) continue;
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
                for (const itemId of new Set(p.inventory.items.map(item => item.templateId))) {
                    const item = chapterItems[itemId];
                    if (item?.sell && kinds.includes(item.kind)) offers.push({
                        id: 'sell:' + itemId, label: '出售' + item.name, detail: '从背包出售一件', price: -item.sell, item: itemId,
                    });
                }
                continue;
            }
            case 'armor':
            case 'ammo': {
                const armor = row.operation === 'armor';
                const missing = armor ? p.vehicle.maxSp - p.vehicle.sp : vehicleAmmoCapacity(p.vehicle) - p.vehicle.ammo;
                offer.amount = Math.max(0, Math.min(row.limit!, missing));
                offer.label += ' +' + offer.amount + (armor ? ' SP' : '发');
                offer.detail ||= (armor ? '每片' : '每发') + row.price + 'G，每次最多' + row.limit + (armor ? '片' : '发');
                offer.price *= offer.amount;
                break;
            }
            case 'upgrade': {
                const chassis = chassisEquipment(p.vehicle);
                offer.detail ||= '每级防御+' + chassis.upgradeDefense + '、装甲设计上限+' + chassis.upgradeArmorSp +
                    '、车重+' + chassis.upgradeWeightKg + 'kg，最多' + row.limit + '级';
                offer.price += (p.vehicle.armorUpgrade || 0) * row.priceStep!;
                break;
            }
            case 'repair':
                if (row.wearPerUnit) offer.price *= Math.ceil((p.vehicle.wear || 0) / row.wearPerUnit);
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
function reachShop(p: ServiceParty, map: MapDefinition, object: Bounds | null): boolean {
    return p.hero.mapId === map.id && !!object && p.hero.x >= object.x - 1 && p.hero.x <= object.x + object.width &&
        p.hero.y >= object.y - 1 && p.hero.y <= object.y + object.height;
}
function equip(p: ServiceParty, map: MapDefinition, slot: EquipmentSlot, item: ServiceParty['inventory']['items'][number] | null): string | undefined {
    if (!Object.prototype.hasOwnProperty.call(slotNames, slot) || (slot as string) === 'chassis') return '没有这个装备槽。';
    if (!humanSlots.includes(slot) && !atVehicle(p, map)) return '请在战车旁更换部件。';
    if (!item && !['weapon', 'armor', 'secondaryGun', 'special'].includes(slot)) return '此部件只能替换。';
    if (item && chapterItems[item.templateId]?.defaultEquipment) return '此装备是角色的基础配置。';
    const old = mountedItem(p, slot);
    if (!item && !old) return '这个槽位为空。';
    if (item && old === item.templateId) return '已经装备同型部件。';
    const ids = p.inventory.equippedIds || {};
    if (item) p.inventory.items.splice(p.inventory.items.indexOf(item), 1);
    if (old) {
        if (p.inventory.items.length >= BAG_LIMIT) return '背包已满，无法收起旧部件。';
        const oldId = ids[slot] || (old === recovered20mm ? recovered20mmInstance : 'starter.' + slot);
        p.inventory.items.push({ instanceId: oldId, templateId: old });
    }
    if (slot === 'weapon' || slot === 'armor') p.actor[slot] = item?.templateId || null;
    else {
        if (slot === 'mainGun' || slot === 'control' || slot === 'engine') p.vehicle[slot] = item!.templateId;
        else p.vehicle[slot] = item?.templateId || null;
        const load = vehicleLoad(p.vehicle);
        if (load.kg > load.capacity || p.vehicle.sp > load.armorLimit) return '超出发动机承载。可改装增载发动机后再换装。';
        if (slot === 'mainGun' && p.vehicle.ammo > vehicleAmmoCapacity(p.vehicle)) return '现有炮弹超过新主炮的弹仓容量。';
        p.vehicle.maxSp = load.armorLimit;
    }
    if (item) ids[slot] = item.instanceId;
    else delete ids[slot];
    p.inventory.equippedIds = ids;
    return undefined;
}

/** Both the UI quotes and the authoritative command handler use the same checks and prices. */
export function prepareChapterAction(current: ServiceParty, map: MapDefinition, cmd: ChapterCommand,
    shop: Bounds | null = cmd.type === 'Shop' ? map.objects.find(object => object.id === cmd.objectId) ?? null : null): ServiceResult {
    const p = copy(current);
    const bag = p.inventory;
    const done = (message: string): ServiceResult => ({ ok: true, party: p, text: message, equip20mm: p.vehicle.secondaryGun === recovered20mm });
    if (cmd.type === 'Equipment') {
        if (cmd.action === 'name') {
            if (!atVehicle(p, map)) return fail('请先走到战车旁。');
            if (typeof cmd.name !== 'string') return fail('车名需要1至8个字。');
            const name = cmd.name.trim();
            if (!name || Array.from(name).length > 8 || /[\u0000-\u001f\u007f]/.test(name)) return fail('车名需要1至8个字。');
            p.vehicle.name = name;
            return done('车身铭牌已改为「' + name + '」。');
        }
        const installing = cmd.action === 'install20mm' || cmd.action === 'equip';
        const item = cmd.action === 'equip' ? bag.items.find(i => i.instanceId === cmd.instanceId)
            : cmd.action === 'install20mm' ? bag.items.find(i => i.templateId === recovered20mm) : undefined;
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
        const index = bag.items.findIndex(item => item.templateId === supply.id);
        if (index < 0) return fail('背包中没有' + supply.name + '。');
        if (plan.error) return fail('已经补满。');
        applySupply(supply, plan.amount, p.actor, p.vehicle);
        bag.items.splice(index, 1);
        return done('使用' + supply.name + '，' + supplyEffectText(supply, plan.amount) + '。');
    }
    if (cmd.type !== 'Shop' || !reachShop(p, map, shop)) return fail('请靠近对应的店员。');
    if (cmd.objectId === SHOP.camp && p.driver.mode !== 'walk') return fail('请下车进入商队营地。');
    const offer = shopOffers(cmd.objectId, p).find(o => o.id === cmd.offerId);
    if (!offer) return fail('此处没有这项服务。');
    const row = offer.row;
    if (row?.unlockFlag && !p.flags[row.unlockFlag])
        return fail(row.unlockFlag === 'R01_HOME' ? '先回锈河镇报平安。' : '还未满足解锁条件。');
    if (row?.stockKey) {
        const sold = bag.campPurchases?.[row.stockKey] || 0;
        if (sold >= row.stock!) return fail('这趟商队已经售罄。');
        bag.campPurchases = { ...bag.campPurchases, [row.stockKey]: sold + 1 };
    }
    if (bag.money < offer.price) return fail('持有金钱不足。');
    if (!Number.isSafeInteger(bag.money - offer.price)) return fail('金钱数额超出可用范围。');
    if (offer.item) {
        if (offer.price < 0) {
            const index = bag.items.findIndex(i => i.templateId === offer.item);
            if (index < 0) return fail('没有可出售的物品。');
            bag.items.splice(index, 1);
        } else {
            if (bag.items.length >= BAG_LIMIT) return fail('背包已满。');
            bag.items.push({ templateId: offer.item, instanceId: 'trade.' + p.sequence });
        }
    } else {
        if (p.flags.R01_WAKE && !p.flags.R01_FIRST_TANK) return fail('尚未取得战车。');
        if (cmd.objectId === SHOP.father && !p.flags.R01_HOME) return fail('先向父亲报平安。');
        if (row?.operation === 'tow') {
            if (p.driver.mode === 'drive' || atVehicle(p, map)) return fail('战车已经在这里。');
            const garage = map.spawns.garage || map.spawns.gate_safe;
            if (!garage || !passable(map, garage, 'drive')) return fail('没有可用的车位。');
            if (p.tank.mapId === map.id && p.tank.x === garage.x && p.tank.y === garage.y) return fail('战车已经在车位上。');
            p.tank = { ...garage, mapId: map.id };
        } else {
            if (p.tank.mapId !== map.id) return fail('先把战车开进镇，或去父亲修理铺拖车。');
            if (row?.operation === 'armor') {
                if (p.vehicle.sp >= p.vehicle.maxSp) return fail('装甲已满。');
                p.vehicle.sp += offer.amount!;
            } else if (row?.operation === 'ammo') {
                if (p.vehicle.ammo >= vehicleAmmoCapacity(p.vehicle)) return fail('弹仓已满。');
                p.vehicle.ammo += offer.amount!;
            } else if (row?.operation === 'upgrade') {
                if ((p.vehicle.armorUpgrade || 0) >= row.limit!) return fail('本地底盘强化已达上限。');
                p.vehicle.armorUpgrade = (p.vehicle.armorUpgrade || 0) + 1;
                const load = vehicleLoad(p.vehicle);
                if (load.kg > load.capacity || load.armorLimit < p.vehicle.sp) return fail('强化后超载，请先更换发动机。');
                p.vehicle.maxSp = load.armorLimit;
            } else if (row?.operation === 'repair') {
                if (!p.vehicle.wear) return fail('部件状态良好。');
                p.vehicle.wear = 0;
            }
        }
    }
    bag.money -= offer.price;
    return done(offer.label + '完成。' + (offer.price ? (offer.price < 0 ? '收入' : '支付') + Math.abs(offer.price) + 'G。' : ''));
}

export function chapterActions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, objectId?: string, shop?: Bounds | null): ChapterAction[] {
    const p = partyFromSnapshot(snapshot);
    const action = (label: string, detail: string, command: ChapterCommand): ChapterAction => {
        const plan = prepareChapterAction(p, map, command, shop);
        return { label, detail: 'error' in plan ? detail + ' · ' + plan.error : detail, command, enabled: plan.ok && !snapshot.battle && !snapshot.pending };
    };
    if (objectId) return shopOffers(objectId, p).map(o => action(o.label + ' ' + Math.abs(o.price) + 'G', o.detail,
        { type: 'Shop', objectId, offerId: o.id }));
    const actions: ChapterAction[] = [];
    for (const supply of chapterSupplies('exploration')) {
        const count = p.inventory.items.filter(i => i.templateId === supply.id).length;
        actions.push(action(supply.name + ' ×' + count, describeItem(supply.id), { type: 'UseSupply', itemId: supply.useId }));
    }
    for (const id of new Set(p.inventory.items.map(i => i.templateId))) {
        const slot = chapterItems[id]?.slot;
        if (!slot || slot === 'chassis' || chapterItems[id].defaultEquipment) continue;
        const item = p.inventory.items.find(i => i.templateId === id)!;
        const old = mountedItem(p, slot), oldName = chapterItems[old || '']?.name || '空';
        actions.push(action('装备' + chapterItems[id].name, '当前' + oldName + ' → ' + describeItem(id),
            { type: 'Equipment', action: 'equip', instanceId: item.instanceId }));
    }
    for (const slot of ['weapon', 'armor', 'secondaryGun', 'special'] as const) {
        const old = mountedItem(p, slot);
        if (old) actions.push(action('卸下' + (chapterItems[old]?.name || slotNames[slot]), '收回背包', { type: 'Equipment', action: 'unequip', slot }));
    }
    return actions;
}
export function equipmentSummary(snapshot: ReadonlyData<Snapshot>): string {
    const p = partyFromSnapshot(snapshot), v = p.vehicle, load = vehicleLoad(v);
    const name = (id?: string | null, empty = '空') => chapterItems[id || '']?.name || empty;
    const hero = '主角 Lv.' + p.actor.level + '　' + name(p.actor.weapon, defaultPersonalEquipment.weapon.name) + ' / ' + name(p.actor.armor, defaultPersonalEquipment.armor.name) +
        '　攻' + personalAttack(p.actor) + ' 防' + personalDefense(p.actor);
    if (p.flags.R01_WAKE && !p.flags.R01_FIRST_TANK) return hero + '\n尚未取得战车';
    const state = !tankDriveReady(v) ? '发动机停转' : !mainGunReady(v) ? '主炮损坏' : v.wear ? '部件磨损' : '完好';
    return hero + '\n' + vehicleName(v) + '　' + state + '　SP ' + v.sp + '/' + v.maxSp + '　弹 ' + v.ammo + '/' + vehicleAmmoCapacity(v) +
        '　防' + driverDefense(v) + '\n' + name(v.mainGun) + ' / 副炮 ' + name(v.secondaryGun) + ' / S-E ' + name(v.special) +
        '\n' + name(v.engine) + ' / ' + name(v.control) + '　载重 ' + load.kg + '/' + load.capacity + 'kg　底盘 +' + (v.armorUpgrade || 0);
}

/** New optional fields leave earlier exploration saves readable. */
export function validateEquipmentSave(actor: Components['actor'], vehicle: Components['vehicle'], bag: Components['inventory'],
    flags: Record<string, boolean>): void {
    const within = (v: number, min: number, max: number): boolean => Number.isSafeInteger(v) && v >= min && v <= max;
    if (vehicle.name !== undefined && (typeof vehicle.name !== 'string' || !vehicle.name.trim() || vehicle.name !== vehicle.name.trim() ||
        Array.from(vehicle.name).length > 8 || /[\u0000-\u001f\u007f]/.test(vehicle.name))) throw new Error('Invalid vehicle name');
    if (vehicle.wear !== undefined && !within(vehicle.wear, 0, 40)) throw new Error('Invalid vehicle wear');
    if (vehicle.armorUpgrade !== undefined && !within(vehicle.armorUpgrade, 0, upgradeLimit)) throw new Error('Invalid chassis upgrade');
    for (const slot of ['weapon', 'armor'] as const) {
        const id = actor[slot];
        if (id !== undefined && id !== null && (chapterItems[id]?.slot !== slot || chapterItems[id].defaultEquipment))
            throw new Error('Invalid personal equipment');
    }
    for (const slot of ['chassis', 'engine', 'control', 'mainGun', 'secondaryGun', 'special'] as const) {
        const id = vehicle[slot];
        if (id !== null && chapterItems[id]?.slot !== slot) throw new Error('Invalid vehicle equipment');
    }
    if (vehicle.ammo > vehicleAmmoCapacity(vehicle)) throw new Error('Invalid main cannon ammunition');
    if (bag.items.some(item => !chapterItems[item.templateId] || chapterItems[item.templateId].defaultEquipment))
        throw new Error('Invalid inventory item template');
    if (bag.equippedIds !== undefined) {
        if (!bag.equippedIds || typeof bag.equippedIds !== 'object' || Array.isArray(bag.equippedIds)) throw new Error('Invalid equipped instances');
        const ids = new Set(bag.items.map(i => i.instanceId));
        for (const [key, instance] of Object.entries(bag.equippedIds)) {
            const slot = key as EquipmentSlot;
            const item = slot === 'weapon' || slot === 'armor' ? actor[slot] : vehicle[slot];
            if (!Object.prototype.hasOwnProperty.call(slotNames, slot) || !item || chapterItems[item]?.slot !== slot ||
                typeof instance !== 'string' || !instance || ids.has(instance)) throw new Error('Invalid equipped instance');
            ids.add(instance);
        }
    }
    if (vehicle.armorUpgrade !== undefined || bag.equippedIds) {
        const load = vehicleLoad(vehicle);
        if (load.kg > load.capacity || vehicle.maxSp !== load.armorLimit) throw new Error('Invalid vehicle load');
    }
    const cannonCount = bag.items.filter(i => i.templateId === recovered20mm).length + Number(vehicle.secondaryGun === recovered20mm);
    if (cannonCount > 1 || (flags.R01_20MM_REWARD && cannonCount !== 1)) throw new Error('Invalid recovered cannon ownership');
    if (bag.campPurchases !== undefined) {
        if (!bag.campPurchases || typeof bag.campPurchases !== 'object' || Array.isArray(bag.campPurchases)) throw new Error('Invalid camp stock');
        for (const [key, count] of Object.entries(bag.campPurchases)) {
            const product = chapterShopRows.find(row => row.stockKey === key);
            if (!product || !within(count, 0, product.stock!)) throw new Error('Invalid camp stock');
        }
    }
}
