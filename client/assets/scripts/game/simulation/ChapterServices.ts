import { passable } from '../content/definitions/MapDefinition';
import type { MapDefinition } from '../content/definitions/MapDefinition';
import type { ChapterCommand, Components, EquipmentSlot, Position, Snapshot } from './contracts/Contracts';
import { HERO, INVENTORY, TANK } from './contracts/Contracts';
import { copy } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { MERCHANT_CATALOG } from './MerchantTrade';
import { chapterItems, driverDefense, mainGunReady, nearVehicle, personalAttack, personalDefense, recovered20mm,
    recovered20mmInstance, tankAmmoCapacity, tankDriveReady, vehicleLoad, vehicleName } from './systems/VehicleSystem';

const SHOP = { person: 'facility.r01.equipment', vehicle: 'facility.r01.vehicle', tools: 'facility.r01.tools',
    father: 'facility.r01.father', camp: 'npc.r01.merchant.shazhou' };
const BAG_LIMIT = 20;
const humanSlots: EquipmentSlot[] = ['weapon', 'armor'];
const slotNames: Record<EquipmentSlot, string> = {
    weapon: '人用武器', armor: '防具', mainGun: '主炮', secondaryGun: '副炮', special: '特殊武器', engine: '发动机', control: 'C装置',
};
export interface ServiceParty {
    actor: Components['actor']; vehicle: Components['vehicle']; inventory: Components['inventory'];
    hero: Position; tank: Position; driver: Components['driver']; flags: Record<string, boolean>; sequence: number;
}
export interface ChapterAction { label: string; detail: string; command: ChapterCommand; enabled: boolean; }
interface Offer { id: string; label: string; detail: string; price: number; item?: string; campProduct?: string; }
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
        if (item.attack) parts.push('单体攻击 ' + item.attack);
        if (item.defense) parts.push((item.slot === 'armor' ? '防御 ' : '防御 +') + item.defense);
        if (item.capacity) parts.push('承载 ' + item.capacity + 'kg');
        if (item.kg) parts.push(item.kg + 'kg');
        return parts.join(' · ');
    }
    if (id === 'item.heal') return '主角恢复至多40 HP';
    if (id === 'item.repair') return '补充至多35 SP，需在车旁使用';
    if (id === 'item.shells') return '补充至多4发主炮弹，需在车旁使用';
    return item.name;
}
function shopOffers(id: string, p: ServiceParty): Offer[] {
    const buy = (item: string, price: number): Offer => ({
        id: 'buy:' + item, label: chapterItems[item].name, detail: describeItem(item), price, item,
    });
    const offers: Offer[] = [];
    if (id === SHOP.tools) offers.push(buy('item.heal', 20), buy('item.repair', 40), buy('item.shells', 24));
    if (id === SHOP.person) offers.push(buy('item.r01.carbine', 70), buy('item.r01.vest', 50));
    if (id === SHOP.vehicle) {
        const armor = Math.max(0, Math.min(20, p.vehicle.maxSp - p.vehicle.sp));
        const shells = Math.max(0, Math.min(4, tankAmmoCapacity - p.vehicle.ammo));
        offers.push({ id: 'armor', label: '补装甲 +' + armor + ' SP', detail: '每片1G，每次最多补20片', price: armor },
            { id: 'ammo', label: '装填主炮 +' + shells + '发', detail: '每发4G，每次最多4发', price: shells * 4 },
            { id: 'upgrade', label: '强化底盘', detail: '每级防御+2、装甲设计上限+15、车重+50kg，最多两级', price: 100 + (p.vehicle.armorUpgrade || 0) * 60 },
            buy('item.r01.long_cannon', 220), buy('part.r01.cargo_engine', 180), buy('item.shells', 24));
    }
    if (id === SHOP.vehicle || id === SHOP.father) offers.push(
        { id: 'repair', label: '维修主炮与发动机', detail: '维修车损，保留装甲与弹药。家中免工费。', price: id === SHOP.father ? 0 : Math.ceil((p.vehicle.wear || 0) / 2) },
    );
    if (id === SHOP.father) offers.push({ id: 'tow', label: '拖车回修理铺', detail: '从停车地点拖回，修复后可以再次出发', price: 0 });
    if (id === SHOP.camp) for (const product of MERCHANT_CATALOG) {
        const item = product.id === 'item.r01.emergency_pack' ? 'item.heal' : product.id === 'item.r01.repair_pack' ? 'item.repair' : product.id;
        const left = product.stock - (p.inventory.campPurchases?.[product.id] || 0);
        offers.push({ ...buy(item, product.price), id: 'camp:' + product.id, campProduct: product.id,
            detail: describeItem(item) + ' · 余' + left + '件' + (product.unlockFlag && !p.flags[product.unlockFlag] ? ' · 报平安后到货' : '') });
    }
    if (id === SHOP.tools || id === SHOP.person || id === SHOP.vehicle || id === SHOP.camp) {
        for (const itemId of new Set(p.inventory.items.map(i => i.templateId))) {
            const item = chapterItems[itemId];
            if (!item?.sell) continue;
            const allowed = id === SHOP.camp || (id === SHOP.person ? !!item.slot && humanSlots.includes(item.slot)
                : id === SHOP.vehicle ? !!item.slot && !humanSlots.includes(item.slot) : !item.slot);
            if (allowed) offers.push({ id: 'sell:' + itemId, label: '出售' + item.name, detail: '从背包出售一件', price: -item.sell, item: itemId });
        }
    }
    return offers;
}
function atVehicle(p: ServiceParty, map: MapDefinition): boolean {
    return (!p.flags.R01_WAKE || !!p.flags.R01_FIRST_TANK) &&
        (p.driver.mode === 'drive' || nearVehicle(p.hero, p.tank, map.vehicleFootprint || 1));
}
function reachShop(p: ServiceParty, map: MapDefinition, id: string): boolean {
    const object = map.objects.find(o => o.id === id);
    return p.hero.mapId === map.id && !!object && p.hero.x >= object.x - 1 && p.hero.x <= object.x + object.width &&
        p.hero.y >= object.y - 1 && p.hero.y <= object.y + object.height;
}
function equip(p: ServiceParty, map: MapDefinition, slot: EquipmentSlot, item: ServiceParty['inventory']['items'][number] | null): string | undefined {
    if (!(slot in slotNames)) return '没有这个装备槽。';
    if (!humanSlots.includes(slot) && !atVehicle(p, map)) return '请在战车旁更换部件。';
    if (!item && !['weapon', 'armor', 'secondaryGun', 'special'].includes(slot)) return '此部件只能替换。';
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
        p.vehicle.maxSp = load.armorLimit;
    }
    if (item) ids[slot] = item.instanceId;
    else delete ids[slot];
    p.inventory.equippedIds = ids;
    return undefined;
}

/** Both the UI quotes and the authoritative command handler use the same checks and prices. */
export function prepareChapterAction(current: ServiceParty, map: MapDefinition, cmd: ChapterCommand): ServiceResult {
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
        if (!slot || !Object.prototype.hasOwnProperty.call(slotNames, slot)) return fail('没有可用的装备槽。');
        if (cmd.action === 'remove20mm' && p.vehicle.secondaryGun !== recovered20mm) return fail('副炮槽未安装20mm机关炮。');
        const error = equip(p, map, slot, item || null);
        return error ? fail(error) : done(installing ? '已装备' + chapterItems[item!.templateId].name + '。' : '已卸下' + slotNames[slot] + '，放回背包。');
    }
    if (cmd.type === 'UseSupply') {
        if (!['heal', 'repair', 'shells'].includes(cmd.itemId)) return fail('没有这种道具。');
        if (cmd.itemId !== 'heal' && !atVehicle(p, map)) return fail('请到自己的战车旁使用。');
        const id = 'item.' + cmd.itemId, index = bag.items.findIndex(item => item.templateId === id);
        if (index < 0) return fail('背包中没有' + chapterItems[id].name + '。');
        let restored: number;
        if (cmd.itemId === 'heal') { restored = Math.min(40, p.actor.maxHp - p.actor.hp); p.actor.hp += restored; }
        else if (cmd.itemId === 'repair') { restored = Math.min(35, p.vehicle.maxSp - p.vehicle.sp); p.vehicle.sp += restored; }
        else { restored = Math.min(4, tankAmmoCapacity - p.vehicle.ammo); p.vehicle.ammo += restored; }
        if (restored <= 0) return fail('已经补满。');
        bag.items.splice(index, 1);
        return done('使用' + chapterItems[id].name + '，补充' + restored + (cmd.itemId === 'heal' ? ' HP。' : cmd.itemId === 'repair' ? ' SP。' : '发主炮弹。'));
    }
    if (cmd.type !== 'Shop' || !reachShop(p, map, cmd.objectId)) return fail('请靠近对应的店员。');
    if (cmd.objectId === SHOP.camp && p.driver.mode !== 'walk') return fail('请下车进入商队营地。');
    const offer = shopOffers(cmd.objectId, p).find(o => o.id === cmd.offerId);
    if (!offer) return fail('此处没有这项服务。');
    if (offer.campProduct) {
        const product = MERCHANT_CATALOG.find(v => v.id === offer.campProduct)!;
        if (product.unlockFlag && !p.flags[product.unlockFlag]) return fail('先回锈河镇报平安。');
        const sold = bag.campPurchases?.[product.id] || 0;
        if (sold >= product.stock) return fail('这趟商队已经售罄。');
        bag.campPurchases = { ...bag.campPurchases, [product.id]: sold + 1 };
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
        if (offer.id === 'tow') {
            if (p.driver.mode === 'drive' || atVehicle(p, map)) return fail('战车已经在这里。');
            const garage = map.spawns.garage || map.spawns.gate_safe;
            if (!garage || !passable(map, garage, 'drive')) return fail('没有可用的车位。');
            if (p.tank.mapId === map.id && p.tank.x === garage.x && p.tank.y === garage.y) return fail('战车已经在车位上。');
            p.tank = { ...garage, mapId: map.id };
        } else {
            if (p.tank.mapId !== map.id) return fail('先把战车开进镇，或去父亲修理铺拖车。');
            if (offer.id === 'armor') {
                if (p.vehicle.sp >= p.vehicle.maxSp) return fail('装甲已满。');
                p.vehicle.sp += offer.price;
            } else if (offer.id === 'ammo') {
                if (p.vehicle.ammo >= tankAmmoCapacity) return fail('弹仓已满。');
                p.vehicle.ammo += offer.price / 4;
            } else if (offer.id === 'upgrade') {
                if ((p.vehicle.armorUpgrade || 0) >= 2) return fail('本地底盘强化已达上限。');
                p.vehicle.armorUpgrade = (p.vehicle.armorUpgrade || 0) + 1;
                const load = vehicleLoad(p.vehicle);
                if (load.kg > load.capacity || load.armorLimit < p.vehicle.sp) return fail('强化后超载，请先更换发动机。');
                p.vehicle.maxSp = load.armorLimit;
            } else if (offer.id === 'repair') {
                if (!p.vehicle.wear) return fail('部件状态良好。');
                p.vehicle.wear = 0;
            }
        }
    }
    bag.money -= offer.price;
    return done(offer.label + '完成。' + (offer.price ? (offer.price < 0 ? '收入' : '支付') + Math.abs(offer.price) + 'G。' : ''));
}

export function chapterActions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, objectId?: string): ChapterAction[] {
    const p = partyFromSnapshot(snapshot);
    const action = (label: string, detail: string, command: ChapterCommand): ChapterAction => {
        const plan = prepareChapterAction(p, map, command);
        return { label, detail: 'error' in plan ? detail + ' · ' + plan.error : detail, command, enabled: plan.ok && !snapshot.battle && !snapshot.pending };
    };
    if (objectId) return shopOffers(objectId, p).map(o => action(o.label + ' ' + Math.abs(o.price) + 'G', o.detail,
        { type: 'Shop', objectId, offerId: o.id }));
    const actions: ChapterAction[] = [];
    for (const itemId of ['heal', 'repair', 'shells'] as const) {
        const key = 'item.' + itemId, count = p.inventory.items.filter(i => i.templateId === key).length;
        actions.push(action(chapterItems[key].name + ' ×' + count, describeItem(key), { type: 'UseSupply', itemId }));
    }
    for (const id of new Set(p.inventory.items.map(i => i.templateId))) {
        const slot = chapterItems[id]?.slot;
        if (!slot) continue;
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
    const hero = '主角 Lv.' + p.actor.level + '　' + name(p.actor.weapon, '随身短铳') + ' / ' + name(p.actor.armor, '工作服') +
        '　攻' + personalAttack(p.actor) + ' 防' + personalDefense(p.actor);
    if (p.flags.R01_WAKE && !p.flags.R01_FIRST_TANK) return hero + '\n尚未取得战车';
    const state = !tankDriveReady(v) ? '发动机停转' : !mainGunReady(v) ? '主炮损坏' : v.wear ? '部件磨损' : '完好';
    return hero + '\n' + vehicleName(v) + '　' + state + '　SP ' + v.sp + '/' + v.maxSp + '　弹 ' + v.ammo + '/' + tankAmmoCapacity +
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
    if (vehicle.armorUpgrade !== undefined && !within(vehicle.armorUpgrade, 0, 2)) throw new Error('Invalid chassis upgrade');
    for (const slot of ['weapon', 'armor'] as const) {
        const id = actor[slot];
        if (id !== undefined && id !== null && chapterItems[id]?.slot !== slot) throw new Error('Invalid personal equipment');
    }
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
            const product = MERCHANT_CATALOG.find(i => i.id === key);
            if (!product || !within(count, 0, product.stock)) throw new Error('Invalid camp stock');
        }
    }
}
