import { atLensWorkshop, lensOrders, lensQuote } from './LensWorkshop';
import { flareGun, southernContracts } from '../content/definitions/BattleDefinition';
import { offensiveItemDetail } from '../content/definitions/OffensiveItems';
import { actorAttributes, professions } from './ActorProgression';
import { interactionInReach } from '../content/definitions/MapDefinition';
import type { Bounds, MapDefinition, MapObject, MapRegistry } from '../content/definitions/MapDefinition';
import { aidHarness, portGloves, chapterItems, chapterShopRows, chapterSupplies, chapterSupply, defaultPersonalEquipment, personalWeaponTarget, specialShell,
    protectorScrap, radarId, radarBonus, readableItems, specialShellCapacity, specialShellCount, supplyEffectText, validateSpecialShellLoad } from '../content/definitions/ChapterItems';
import { chapterNpcsData } from '../content/registries/chapter-npcs.generated';
import type { ShopRow } from '../content/definitions/ChapterItems';
import { canUseInventoryItem, collectInventoryItems, inventoryBin, inventoryBinCapacity, inventoryHasSpace, inventoryItemName, inventoryWeaponAmmo, inventoryWeaponAmmoText, inventoryStackKey,
    isVehicleCargo, markInventoryOwner, validInventoryWeaponAmmo } from './InventoryOwnership';
import type { ArmorChange, ChapterCommand, Components, EquipmentSlot, PersonalEquipmentSlot, Position, Snapshot, VehicleWeaponSlot } from './contracts/Contracts';
import type { BattleEquipmentAction } from './contracts/BattleContracts';
import { CORROSION_TURNS } from './contracts/BattleContracts';
import { HERO, INVENTORY, isPersonalSlot, personalEquipmentSlots, TANK, vehicleCamouflageDuration } from './contracts/Contracts';
import { copy } from './ecs/World';
import type { ReadonlyData } from './ecs/World';
import { firstVehicleAvailable } from './HunterStart';
import { applySupply, availableBerth, chassisEquipment, driverDefense, engineCapacity, garageBay, initiative, mainGunReady, mountedAttack, nearVehicle, personalAttack, personalDefense, planSupply, planVehicleShot,
    partConditionText, recovered20mm, recovered20mmInstance, repairNeeded, tankDriveReady, vehicleAmmoCapacity, vehicleLoad, vehicleName, vehicleOverload,
    vehicleDepositKg, vehiclePartCondition, vehiclePartLabels, vehiclePartSlots, vehicleSpecialAmmoCapacity, vehicleWeaponSlots } from './systems/VehicleSystem';

export const FATHER_WORKSHOP = 'facility.r01.father';
const SHOP = { father: FATHER_WORKSHOP, camp: 'npc.r01.merchant.shazhou' };
const slotNames: Record<EquipmentSlot | 'chassis', string> = {
    weapon: '人用武器', armor: '身部防具', head: '头部防具', arms: '手部防具', legs: '足部防具', protector: '护具', mainGun: '主炮', secondaryGun: '副炮', special: '特殊武器', engine: '发动机', control: 'C装置', chassis: '底盘',
};
const upgradeLimit = Math.max(0, ...chapterShopRows.filter(row => row.operation === 'upgrade').map(row => row.limit!));
export interface ServiceParty {
    role?: Components['partyMember']['role'];
    recipient?: 'person' | 'vehicle';
    claimedBounties?: number;
    yard?: { cars: { id: string; position: Position }[]; drivers: Components['driver'][] };
    actor: Components['actor']; vehicle: Components['vehicle']; inventory: Components['inventory'];
    hero: Position; tank: Position; driver: Components['driver']; flags: Record<string, boolean>; sequence: number;
}
export type ShopGroup = 'buy' | 'sell' | 'supply' | 'repair';
export type FittedWeapons = Readonly<Pick<Components['vehicle'],'mainGun'|'secondaryGun'|'special'>>;
function fittedWeapons(slot: EquipmentSlot, vehicle: Components['vehicle']): FittedWeapons | undefined {
    if (slot !== 'mainGun' && slot !== 'secondaryGun' && slot !== 'special') return;
    const {mainGun,secondaryGun,special} = vehicle;
    return {mainGun,secondaryGun,special};
}
export interface ArmorOption {
    command: ChapterCommand;
    change: ArmorChange;
    preview: string;
    fittedWeapons?: FittedWeapons;
}
export interface SupplyQuantity { amount: number; max: number; unit: string }
interface ShopSelection { offerId?: string; quantity?: number; recipientId?: string; orderSlot?: EquipmentSlot }
export interface ChapterAction {
    fittedWeapons?: FittedWeapons;
    /** Window shopping never produces an executable fitting or armor approval. */
    tryOn?: { shortfall: number; preview: string; fittedWeapons?: FittedWeapons; unloadSp?: number; blocked?: string };
    quantity?: SupplyQuantity;
    balanceAfter?: number;
    armorOption?: ArmorOption;
    label: string; detail: string; command: ChapterCommand; enabled: boolean; shopGroup?: ShopGroup; unavailableReason?: string;
    equipNow?: { enabled: boolean; error?: string; preview?: string; armorOption?: ArmorOption; fittedWeapons?: FittedWeapons };
    preview?: string;
}
interface Offer {
    id: string; label: string; detail: string; price: number; item?: string; amount?: number; row?: Readonly<ShopRow>;
    saleInstanceId?: string;
    quantity?: SupplyQuantity;
    refill?: { armor: number; ammo: number; specialAmmo: number };
}
export type ServiceResult = { ok: true; party: ServiceParty; text: string; equip20mm: boolean; workshopFlag?: 'OPTICS_GEM' | 'OPTICS_BUILT' } | { ok: false; error: string; armorChange?: ArmorChange; shortfall?: number };
const fail = (error: string): ServiceResult => ({ ok: false, error });
export function validGold(amount: number): boolean {
    if (Number.isSafeInteger(amount)) return amount >= 0;
    const tenths = Math.round(amount * 10);
    return Number.isSafeInteger(tenths) && tenths >= 0 && tenths / 10 === amount;
}
/** Fractional SP charges must survive later whole-G transactions and save validation. */
export function goldAfter(money: number, delta: number): number {
    if (Number.isSafeInteger(money) && Number.isSafeInteger(delta)) return money + delta;
    const tenths = Math.round(money * 10) + Math.round(delta * 10);
    return Number.isSafeInteger(tenths) ? tenths / 10 : Number.NaN;
}
export function claimedBountyCount(rewards: ReadonlyData<Snapshot['rewards']>): number {
    const bounties = [chapterNpcsData.bounty, ...chapterNpcsData.fieldBounties, ...southernContracts];
    return bounties.filter(bounty => rewards[bounty.id] === 'claimed').length;
}

function partyFromSnapshot(snapshot: ReadonlyData<Snapshot>, actorId = HERO): ServiceParty {
    const byId = (id: string) => snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)!.components;
    const hero = byId(actorId), tank = byId(hero.driver!.vehicleId || TANK);
    const bag = byId(INVENTORY).inventory!;
    const inventory = actorId === HERO ? bag : { ...bag, equippedIds: hero.partyMember?.mounts };
    return { actor: hero.actor!, role:hero.partyMember?.role, vehicle: tank.vehicle!, inventory, hero: hero.position!,
        tank: tank.position!, driver: hero.driver!, flags: snapshot.flags, claimedBounties:claimedBountyCount(snapshot.rewards), sequence: snapshot.commandSequence + 1 } as ServiceParty;
}
type ShopCustomer = ReadonlyData<Partial<Pick<Components,'identity'|'position'|'actor'|'partyMember'|'vehicle'>>>;
// Southern workshops have an outdoor counter on the town map itself. The whole
// convoy can use them, even if the last vehicle is two steps behind the leader.
function parkedAtWorkshop(map: MapDefinition, tankMap: string): boolean {
    return map.parentTownId===tankMap || (map.id===tankMap && Object.prototype.hasOwnProperty.call(southernMarkets,map.id));
}
/** Keep the leader at the till. Only swap the equipment and cargo being quoted. */
export function forShopCustomer(base: ServiceParty, map: MapDefinition, customer: ShopCustomer, shop?: string): ServiceParty | undefined {
    const id = customer.identity?.persistentId, pos = customer.position;
    if (!id || !pos) return;
    const { actor, partyMember, vehicle } = customer;
    if (shop === SHOP.father && !vehicle) return;
    if (actor && pos.mapId === map.id && actor.hp > 0 && (id === HERO || partyMember && !partyMember.recovery)) {
        return { ...base, recipient:'person', actor, role:partyMember?.role, driver:{...base.driver,actorId:id},
            inventory:id === HERO ? base.inventory : {...base.inventory,equippedIds:partyMember?.mounts} };
    }
    if (!vehicle || id === TANK && !firstVehicleAvailable(base.flags)) return;
    const linked = id === base.driver.vehicleId;
    // Only the recovery desk can quote a car left outside town. Repair still requires it locally.
    if (shop === SHOP.father) return withVehicle(base,id,vehicle,pos);
    // In town the workshop has access to parked cars. A travelling vendor can only reach nearby ones.
    if (!parkedAtWorkshop(map,pos.mapId) && (pos.mapId !== map.id ||
        (!linked && !map.parentTownId && !nearVehicle(base.hero,pos,map.vehicleFootprint)))) return;
    return withVehicle(base,id,vehicle,pos);
}

function withVehicle(base:ServiceParty, id:string, vehicle:ReadonlyData<Components['vehicle']>, pos:Position):ServiceParty {
    return { ...base, recipient:'vehicle', vehicle:vehicle as Components['vehicle'], tank:pos,
        driver:{...base.driver,vehicleId:id}, inventory:id===base.driver.vehicleId ? base.inventory : {...base.inventory,equippedIds:vehicle.storedMounts} };
}

/** Opening a nearby vehicle's cargo does not grant workshop access to remote vehicles. */
export function forVehicleInventory(base:ServiceParty, map:MapDefinition, target:ShopCustomer):ServiceParty | undefined {
    const id = target.identity?.persistentId;
    if (!id || !target.vehicle || !target.position || (id===TANK && !firstVehicleAvailable(base.flags))
        || !nearVehicle(base.hero,target.position,map.vehicleFootprint || 1)) return;
    return withVehicle(base,id,target.vehicle,target.position);
}

/** The workshop may read the parked fleet even when only one vehicle is available. */
export function workshopReadings(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, shop: string): string[] {
    if (shop !== 'facility.r01.vehicle' && shop !== 'facility.r01.vehicle-equipment') return [];
    const base = partyFromSnapshot(snapshot);
    const lines: string[] = [];
    for (const {components} of snapshot.ecs.entities) {
        if (!components.vehicle) continue;
        const customer = forShopCustomer(base,map,components,shop);
        if (!customer) continue;
        const v = customer.vehicle;
        const main = v.mainGun ? chapterItems[v.mainGun].name+' '+v.ammo+'/'+vehicleAmmoCapacity(v)+'发' : '无主炮';
        const line = vehicleName(v)+(v.rental ? '（租）' : '')+'　'+main+'　余重 '+vehicleLoad(v).remainingKg+'kg';
        if (customer.driver.vehicleId === base.driver.vehicleId) lines.unshift(line);
        else lines.push(line);
    }
    return lines;
}
export interface ShopRecipient { id: string; name: string; label: string; detail: string }
export function shopRecipients(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, shop: string, group: ShopGroup, maps?: MapRegistry): ShopRecipient[] {
    const goods = shopRows(shop,map,snapshot.flags).filter(row=>groupFor(row.operation)===group);
    const kinds = goods.flatMap(row=>row.operation==='sell' ? row.sellKinds!.split('|')
        : row.operation==='buy' ? [chapterItems[row.itemId!].kind] : ['vehicleSupply']);
    const people = kinds.some(k=>k.startsWith('personal')), vehicles = kinds.some(k=>k.startsWith('vehicle'));
    const base = partyFromSnapshot(snapshot);
    const entries: ShopRecipient[] = [];
    const current = base.driver.vehicleId;
    for (const {components:c} of snapshot.ecs.entities) {
        if (!(vehicles && c.vehicle || people && c.actor)) continue;
        const p = forShopCustomer(base,map,c,shop);
        if (!p) continue;
        const id = c.identity!.persistentId;
        if (p.recipient === 'person') {
            const name = c.partyMember?.name || snapshot.heroName || '主角', a = p.actor;
            const weapon = chapterItems[a.weapon || ''] ?? defaultPersonalEquipment.weapon;
            const armor = chapterItems[a.armor || ''] ?? defaultPersonalEquipment.armor;
            entries.push({id,name,label:name+'　Lv.'+a.level,
                detail:weapon.name+'　'+armor.name+'\n攻击 '+personalAttack(a,c.partyMember?.role)+'　防御 '+personalDefense(a)});
        } else {
            const v = p.vehicle, name = vehicleName(v), load = vehicleLoad(v);
            const equipped = chapterItems[v.mainGun]?.name || '主炮';
            const tag = v.rental ? '租赁' : id === current ? '当前' : '';
            if (shop === SHOP.father) {
                const {mapId,x,y} = p.tank;
                const local = mapId === map.id || mapId === map.parentTownId;
                const place = maps?.[mapId]?.title || (local ? '本镇' : '镇外');
                const state = vehicleOverload(v) ? '超载' : !tankDriveReady(v) ? '无法行驶' : repairNeeded(v) ? '受损' : '完好';
                entries.push({id,name,label:name+'　'+(local ? '在镇' : '镇外')+'　'+state,
                    detail:place+' ('+x+','+y+')'+(tag ? '　'+tag : '')+'\n'+
                        (local ? (repairNeeded(v) ? '可在本镇维修' : '无需维修') : (repairNeeded(v) ? '先拖回，再维修' : '可拖回本镇'))+'　SP '+v.sp+'　余弹 '+v.ammo+' 发'});
                continue;
            }
            entries.push({id,name,label:name+(tag ? '　'+tag : '')+'　SP '+v.sp+'/'+load.armorLimit,
                detail:equipped+'　'+v.ammo+'/'+vehicleAmmoCapacity(v)+'发　余重 '+load.remainingKg+' kg\n'+
                    (repairNeeded(v) ? '部件受损' : '部件完好')+(v.rental ? '　出租车不能换装' : '')});
        }
    }
    // Preserve the original one-person/one-car path even at a counter with mixed stock.
    if (!entries.some(t=>t.id!==HERO && t.id!==current)) return [];
    const rank = (id:string) => id === HERO ? 0 : id === current ? 1 : 2;
    return entries.sort((a,b)=>rank(a.id)-rank(b.id));
}
function localItems(p: ServiceParty): ServiceParty['inventory']['items'] {
    return p.inventory.items.filter(item => canUseInventoryItem(item, p.driver.actorId, p.driver.vehicleId));
}

function fullBinMessage(bag: ServiceParty['inventory'], owner: string, templateId: string): string {
    const bin = inventoryBin(bag.items, owner, templateId);
    return bin.label+'库存已满（'+bin.count+'/'+inventoryBinCapacity+'），请先腾出一格。';
}

function cargoOwner(p: ServiceParty, templateId: string): string {
    return isVehicleCargo(templateId) ? p.driver.vehicleId : p.driver.actorId;
}

function mountedItem(p: ServiceParty, slot: EquipmentSlot): string | null {
    return (isPersonalSlot(slot) ? p.actor[slot] : p.vehicle[slot]) || null;
}
export function describeItem(id: string, upgrade = 0, ammoText?: string): string {
    const item = chapterItems[id];
    if (!item) return id;
    if (id === protectorScrap) return '损坏的护具，无法装备。可在人物装备店卖 '+item.sell+'G。';
    if (item.slot) {
        const parts = [slotNames[item.slot]];
        if (item.attack !== undefined) parts.push((item.target === 'all' ? '全体攻击 ' : item.target === 'group' ? '组攻 ' : '单体攻击 ') + item.attack);
        if (item.defense !== undefined) parts.push((item.kind === 'vehicleEquipment' ? '部件防御 ' : item.slot === 'armor' ? '防御 ' : '防御 +') + item.defense);
        if (item.ammoCapacity) parts.push(ammoText || '弹仓 '+item.ammoCapacity+' 发');
        if (item.roles && item.roles.length<3) parts.push(item.roles.join('、')+'可装备');
        if (item.capacity !== undefined) parts.push('承载 ' + engineCapacity(id,upgrade) + 'kg');
        if (item.kg !== undefined && item.kg > 0) parts.push(item.kg + 'kg');
        if (id===portGloves.id) parts.push(portGloves.detail);
        if (id===aidHarness.id) parts.push(aidHarness.detail);
        if (id==='item.coal.cloak') parts.push('徒步喷火伤害降低35%');
        if (id==='item.bridge.boots') parts.push('徒步电击伤害减三成');
        if (id===flareGun.id) parts.push(flareGun.detail);
        if (id==='item.wind.goggles') parts.push('徒步扬沙伤害减半');
        return parts.join(' · ');
    }
    const supply = chapterSupply(id);
    if (supply) {
        const condition = !supply.exploration ? '，仅战斗中使用' : supply.exploration === 'nearVehicle' ? '，需在车旁使用' : supply.exploration === 'driving' ? '，需乘车使用' : '';
        return supplyEffectText(supply) + condition + (supply.reusable ? '，可重复使用' : '');
    }
    if (id==='item.fc.c1') return '蓝布包里收好的换洗衣物。锈河洗衣房的记号还在。不能卖。';
    if (id==='item.fc.c2') return '父亲在袖口缝了三层补丁。不能卖。';
    if (id==='item.fc.a0') return '领队携带，步行面向炭林南口的接水口灭火，可重复用。';
    if (id==='item.fc.d3') return '本车冰、火、毒气伤害降低25%，同类防护取最高值。';
    if (id==='item.fc.d4') return '本车寒冰伤害降低45%，与空调不叠加。';
    if (id==='item.fc.d5') return '随车携带，本车喷火伤害降低45%，不叠加。';
    if (id==='item.fc.d6') return '本车毒气伤害降低45%，与空调不叠加。';
    if (id==='item.coal.page') return '查看闻苇亲笔附注和地下转运所的收件章。';
    if (id==='item.fc.dc') return '车身附着物，不占道具栏。在「整备」免费洗车清除。';
    if (id==='item.fc.dd') return '车重增加100 kg。超载时可在「整备」免费洗车，不用卸甲。';
    if (id==='item.fc.d8') return '随车携带，本车电击伤害降低四成，不叠加。';
    if (id==='item.falls.key') return '调查鸣瀑事故药车，可打开记录匣。';
    if (id==='item.north.marker') return '可反复阅读，查看两条路和药车的交班安排。';
    if (id==='item.salt.pass') return '可反复阅读。记有渡船、停车和盐滩绕行办法。';
    if (readableItems.includes(id)) return '打开道具栏阅读，可反复查看寻宝线索。';
    if (['item.fc.99','item.fc.9a','item.fc.9b'].includes(id)) return '随身携带可减少白垒病院喷口的毒气伤害，只取效果最强的一件。';
    if (id==='item.fc.b6') return '由主角携带，可开锚湾仓库正门或断桥货场金库。开门消耗一把。';
    if (id==='item.fc.b7') return '由主角携带，可开锚湾仓库检修口或沉井水道锈柜。可重复用。';
    if (id==='item.fc.c0') return '玩「点亮车灯」，三次之内点亮全部灯。';
    if (id===radarId) return '随车携带，本车武器命中率提高 '+radarBonus+' 个百分点，不叠加。';
    if (['item.fc.c6','item.fc.c5','item.fc.b8','item.fc.bf'].includes(id)) return '交给道具店，能卖 '+item.sell+'G。';
    if (id==='item.fc.cc') return '本车随机遇敌进度减半，持续 '+vehicleCamouflageDuration+' 个有效步。';
    const attack = offensiveItemDetail(id);
    if (attack) return (id==='item.fc.a8' ? '查看金钱。' : id==='item.fc.ae' ? '查看地图。' : '') + attack;
    // Keep the source workbook's research notes out of the player-facing reference.
    return item.hint?.split('；')[0] || item.name;
}
export function campTraderKind(mapId: string, objectId: string, flags: Readonly<Record<string, boolean>>): 'weapons' | 'items' | undefined {
    const camp = /^camp\.(south|lake|west|ferry|oasis)\.trader$/.exec(objectId)?.[1];
    if (camp && mapId === 'r01_camp_' + camp) return flags['CAMP_WEAPONS_' + camp.toUpperCase()] === true ? 'weapons' : 'items';
}
const southernMarkets: Readonly<Record<string,ShopRow['scope']>> = {
    r07_port:'port',r08_clinic:'clinic',r09_salt:'salt',r10_bridge:'bridge',r10_wind:'wind',r11_falls:'falls',r11_tower:'tower',r12_town:'coal',
    r13_pass:'gravel',r13_yard:'yard',
};
function shopRows(id: string, map: MapDefinition, flags: Readonly<Record<string, boolean>>): readonly Readonly<ShopRow>[] {
    if (id.startsWith('camp.')) {
        const kind = campTraderKind(map.id,id,flags);
        return kind ? chapterShopRows.filter(row => row.shopId === id && row.offerId.startsWith(kind + ':')) : [];
    }
    const town = map.parentTownId ?? map.id;
    const market = southernMarkets[town];
    if (market) {
        return chapterShopRows.filter(row => row.shopId === id && row.scope === market);
    }
    const scope = town === 'r01_town' ? 'rust-river' : town === 'r01_pine' ? 'pine' : town === 'r01_dune' ? 'dune' : 'other';
    return chapterShopRows.filter(row => row.shopId === id &&
        (!row.scope || row.scope === scope || (row.scope === 'other' && scope !== 'rust-river')));
}
function orderRequirement(row: Readonly<ShopRow>, count: number, flags: ReadonlyData<Snapshot['flags']>): string | undefined {
    if (row.ordersAfter === undefined) return;
    const needs = [];
    if (count < row.ordersAfter) needs.push('再领 '+(row.ordersAfter-count)+' 单赏金');
    if (row.unlockFlag && !flags[row.unlockFlag]) needs.push('击败风阀守门机');
    return needs.length ? needs.join('、')+'后到货。' : undefined;
}

export function equipmentOrderSections(id: string, map: MapDefinition, s: ReadonlyData<Snapshot>) {
    const count = claimedBountyCount(s.rewards);
    const sections = new Map<EquipmentSlot, {slot:EquipmentSlot; name:string; available:number; total:number}>();
    for (const row of shopRows(id,map,s.flags)) {
        if (row.ordersAfter===undefined) continue;
        const slot = chapterItems[row.itemId!].slot;
        if (!slot || slot==='chassis') continue;
        const section = sections.get(slot) ?? {slot,name:slotNames[slot],available:0,total:0};
        section.total++;
        if (!orderRequirement(row,count,s.flags)) section.available++;
        sections.set(slot,section);
    }
    return [...sections.values()];
}
export function shopGroups(id: string, map: MapDefinition, flags: Readonly<Record<string, boolean>> = {}): ShopGroup[] {
    return Array.from(new Set(shopRows(id, map, flags).map(row => groupFor(row.operation))));
}
function groupFor(operation: ShopRow['operation']): ShopGroup {
    if (operation === 'refill' || operation === 'armor' || operation === 'ammo' || operation === 'specialShell' || operation === 'specialAmmo') return 'supply';
    if (operation === 'repair' || operation === 'tow' || operation === 'upgrade') return 'repair';
    return operation;
}
function gauge(vehicle: ServiceParty['vehicle'], kind: 'armor' | 'ammo' | 'specialAmmo' | 'specialShell') {
    switch (kind) {
        case 'armor': return { name: '装甲', current: vehicle.sp, capacity: vehicleLoad(vehicle).armorLimit, unit: '片' };
        case 'ammo': return { name: '主炮', current: vehicle.ammo, capacity: vehicleAmmoCapacity(vehicle), unit: '发' };
        case 'specialAmmo': return { name: 'S-E', current: vehicle.specialAmmo ?? 0, capacity: vehicleSpecialAmmoCapacity(vehicle), unit: '发' };
        case 'specialShell': return { name: '特种弹仓', current: specialShellCount(vehicle), capacity: specialShellCapacity(vehicle), unit: '发' };
    }
}

// Quote the installed weapons separately from the shared rack of player-selected special shells.
function quoteRefill(offer: Offer, rows: readonly Readonly<ShopRow>[], p: ServiceParty): void {
    const fill = { armor: 0, ammo: 0, specialAmmo: 0 };
    const lines = [vehicleName(p.vehicle)+'　补至满载'];
    let tenths = 0;
    for (const kind of ['armor','ammo','specialAmmo'] as const) {
        const rate = rows.find(r => r.operation === kind && (!r.unlockFlag || p.flags[r.unlockFlag]));
        if (!rate || (kind === 'specialAmmo' && !p.vehicle.special)) continue;
        const {name,current,capacity} = gauge(p.vehicle,kind);
        if (capacity <= current) continue;
        fill[kind] = capacity - current;
        const cost = Math.round(rate.price! * 10) * fill[kind];
        tenths += cost;
        lines.push(name+'　'+current+' → '+capacity+'　'+cost/10+'G');
    }
    offer.refill = fill;
    offer.price = tenths / 10;
    offer.detail = lines.length > 1 ? lines.join('\n') : vehicleName(p.vehicle);
}

function shopOffers(id: string, map: MapDefinition, p: ServiceParty, order?: ShopSelection, preview = false): Offer[] {
    const offers: Offer[] = [];
    const campKind = campTraderKind(map.id,id,p.flags);
    const rows = shopRows(id,map,p.flags);
    for (const row of rows) {
        // The counter selects a shelf for browsing. Commands resolve the exact offer from this town again.
        if (preview) {
            if (order?.orderSlot) {
                if (row.ordersAfter===undefined || chapterItems[row.itemId!].slot!==order.orderSlot) continue;
            } else if (row.ordersAfter!==undefined) continue;
        } else if (row.operation==='buy' && order?.offerId!==row.offerId) continue;
        const offer: Offer = { id: row.offerId, label: row.label || '', detail: row.detail || '', price: row.price || 0, row };
        switch (row.operation) {
            case 'buy': {
                const item = chapterItems[row.itemId!];
                offer.item = item.id;
                offer.label ||= item.name;
                offer.detail ||= describeItem(item.id, 0, item.slot==='mainGun' ? '满仓 '+item.ammoCapacity+' 发'
                    : item.slot==='special' ? '空仓 0/'+item.ammoCapacity+' 发' : undefined);
                if (row.stockKey) {
                    const left = Math.max(0, row.stock! - (p.inventory.campPurchases?.[row.stockKey] || 0));
                    offer.detail += ' · 余' + left + '件';
                }
                break;
            }
            case 'sell': {
                const kinds = row.sellKinds!.split('|');
                const stock = new Map<string, Offer & { count: number; ammo: string }>();
                const stockItems = localItems(p);
                for (const entry of stockItems) {
                    const item = chapterItems[entry.templateId];
                    if (!item?.sell || !kinds.includes(item.kind)) continue;
                    if (campKind === 'weapons' && item.slot !== 'weapon') continue;
                    const isGun = item.slot === 'mainGun' || item.slot === 'special';
                    const key = isGun ? inventoryStackKey(entry) : item.id;
                    const existing = stock.get(key);
                    if (existing) existing.count++;
                    else stock.set(key, {
                        id: isGun ? (item.slot==='mainGun' ? 'sell-main:' : 'sell-special:') + entry.instanceId : 'sell:' + item.id,
                        saleInstanceId: isGun ? entry.instanceId : undefined,
                        label: isGun ? inventoryItemName(entry,stockItems) : item.name, detail: '', price: -item.sell, item: item.id, row,
                        count: 1, ammo: inventoryWeaponAmmoText(entry),
                    });
                }
                for (const { count, ammo, ...sale } of stock.values()) {
                    sale.detail = '背包持有 ' + count + ' 件' + (ammo ? ' · ' + ammo : '');
                    offers.push(sale);
                }
                continue;
            }
            case 'refill':
                quoteRefill(offer,rows,p);
                break;
            case 'armor':
            case 'ammo':
            case 'specialAmmo':
            case 'specialShell': {
                const { name, current, capacity, unit } = gauge(p.vehicle,row.operation);
                const missing = Math.max(0,capacity-current);
                const rate = Math.round(offer.price * 10);
                const affordable = rate ? Math.floor(Math.round(p.inventory.money * 10) / rate) : missing;
                const max = Math.min(missing,affordable);
                // A single press keeps the old batch size. On a tight budget, quote only what can be paid for.
                const requested = order?.offerId === row.offerId ? order.quantity : undefined;
                const batch = Math.min(row.limit ?? missing,missing);
                const adjustable = row.limit !== undefined;
                const suggested = preview && adjustable && max ? Math.min(batch,max) : batch;
                const amount = adjustable && requested !== undefined && Number.isSafeInteger(requested) && requested > 0 && requested <= missing
                    ? requested : suggested;
                if (adjustable) offer.quantity = { amount, max, unit };
                offer.amount = amount;
                const shell = row.operation === 'specialShell' ? specialShell(row.itemId!)! : undefined;
                if (shell) offer.label ||= '装填' + shell.name;
                if (amount) offer.label += ' +' + amount + (unit === '片' ? ' SP' : unit);
                else if (row.operation === 'specialAmmo' && !p.vehicle.special) offer.label += '　未安装';
                else if (!capacity) offer.label += '　不可用';
                else if (capacity === current) offer.label += '　已满';
                offer.detail = vehicleName(p.vehicle)+'　'+name+' '+current+' → '+(current+amount)+'/'+capacity+
                    '\n每'+unit+' '+offer.price+'G'+(adjustable && max ? '　可补 '+max+unit : '')+(shell ? '\n'+shell.detail : '');
                offer.price = rate * amount / 10;
                break;
            }
            case 'upgrade': {
                const chassis = chassisEquipment(p.vehicle);
                offer.detail ||= '每级防御+' + chassis.upgradeDefense +
                    '、车重+' + chassis.upgradeWeightKg + 'kg，最多' + row.limit + '级';
                offer.price += (p.vehicle.armorUpgrade || 0) * row.priceStep!;
                break;
            }
            case 'tow':
                offer.detail = '拖回镇上车位，维修另办。';
                break;
            case 'repair':
                if (id === SHOP.father) {
                    const damage = vehiclePartSlots.filter(slot=>vehiclePartCondition(p.vehicle,slot))
                        .map(slot=>vehiclePartLabels[slot]+partConditionText(p.vehicle,slot));
                    if (p.vehicle.wear) damage.push('磨损 '+p.vehicle.wear);
                    offer.detail = (damage.length ? damage.join('、')+'。\n' : '')+'修复车损，装甲和弹药不变。';
                }
                if (row.wearPerUnit) offer.price *= Math.ceil(repairNeeded(p.vehicle) / row.wearPerUnit);
                break;
        }
        offers.push(offer);
    }
    if (!p.recipient) return offers;
    return offers.filter(o => (o.item ? isVehicleCargo(o.item) : true) === (p.recipient === 'vehicle'));
}
function atVehicle(p: ServiceParty, map: MapDefinition): boolean {
    return (p.driver.vehicleId !== TANK || firstVehicleAvailable(p.flags)) &&
        (p.driver.mode === 'drive' || nearVehicle(p.hero, p.tank, map.vehicleFootprint));
}
type ShopLocation = Bounds & Pick<MapObject, 'fieldAction' | 'resident'>;

function reachShop(p: ServiceParty, map: MapDefinition, object: ShopLocation | null): boolean {
    const footprint = p.driver.mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    return p.hero.mapId === map.id && !!object && interactionInReach(object,p.hero,footprint);
}
function equip(p: ServiceParty, map: MapDefinition | undefined, slot: EquipmentSlot, item: ServiceParty['inventory']['items'][number] | null,
    workshop = false): string | undefined {
    if (!Object.prototype.hasOwnProperty.call(slotNames, slot) || (slot as string) === 'chassis') return '没有这个装备槽。';
    // A shop crew can reach the customer's parked tank in town, not one left in another area.
    const parkedInTown = workshop && map && parkedAtWorkshop(map,p.tank.mapId)
        && (p.driver.vehicleId !== TANK || firstVehicleAvailable(p.flags));
    if (!isPersonalSlot(slot) && !parkedInTown && (!map || !atVehicle(p, map)))
        return workshop ? '先把战车开进本镇，或只购买零件。' : '请在战车旁更换部件。';
    if (!isPersonalSlot(slot) && p.vehicle.rental) return '出租车辆的配置固定。';
    if (item && (slot === 'mainGun' || slot === 'secondaryGun' || slot === 'special') && p.vehicle.mountSlots && !p.vehicle.mountSlots.includes(slot))
        return '该底盘尚未开设对应安装位。';
    if (!isPersonalSlot(slot) && p.vehicle.partDamage?.[slot])
        return '先修复当前部件，再进行换装。';
    if (!item && !isPersonalSlot(slot) && slot !== 'secondaryGun' && slot !== 'special') return '此部件只能替换。';
    if (item && !canUseInventoryItem(item,p.driver.actorId,p.driver.vehicleId)) return '物品在其他队员或车辆的库存里。';
    if (item && chapterItems[item.templateId]?.defaultEquipment) return '此装备是角色的基础配置。';
    if (item?.templateId === protectorScrap) return '护甲残骸不能装备。';
    const roles = item && chapterItems[item.templateId]?.roles;
    if (roles && isPersonalSlot(slot)) {
        const wearer = professions[p.role ?? 'driver'];
        if (!roles.includes(wearer)) return '仅限'+roles.join('、')+'装备。';
    }
    const old = mountedItem(p, slot);
    if (!item && !old) return '这个槽位为空。';
    if (item && old === item.templateId && slot !== 'mainGun' && slot !== 'special'
        && (slot !== 'engine' || (item.engineUpgrade ?? 0) === (p.vehicle.engineUpgrade ?? 0)))
        return '已经装备同型部件。';
    const ids = p.inventory.equippedIds || {};
    if (item) p.inventory.items.splice(p.inventory.items.indexOf(item), 1);
    if (old) {
        const owner = cargoOwner(p, old);
        if (!inventoryHasSpace(p.inventory.items,owner,old)) return fullBinMessage(p.inventory,owner,old);
        const fallback = old === recovered20mm ? recovered20mmInstance
            : isPersonalSlot(slot) ? (p.driver.actorId === HERO ? 'starter.' : p.driver.actorId + '.') + slot
            : p.driver.vehicleId === TANK ? 'starter.' + slot : p.driver.vehicleId + '.' + slot;
        let oldId = ids[slot] || fallback;
        if (!ids[slot]) {
            const occupied = new Set([...p.inventory.items.map(entry => entry.instanceId), ...Object.values(ids)]);
            if (item) occupied.add(item.instanceId);
            for (let suffix = 2; occupied.has(oldId); suffix++) oldId = `${fallback}.${suffix}`;
        }
        p.inventory.items.push(markInventoryOwner({ instanceId: oldId, templateId: old,
            ...(slot === 'mainGun' ? { mainAmmo: p.vehicle.ammo } : {}),
            ...(slot === 'special' ? { specialAmmo: p.vehicle.specialAmmo ?? 0 } : {}),
            ...(slot === 'engine' && p.vehicle.engineUpgrade ? {engineUpgrade:p.vehicle.engineUpgrade} : {}) },owner));
    }
    if (isPersonalSlot(slot)) {
        p.actor[slot] = item?.templateId || null;
        if (slot === 'protector') delete p.actor.protectorWear;
    }
    else {
        if (slot === 'mainGun' || slot === 'control' || slot === 'engine') p.vehicle[slot] = item!.templateId;
        else p.vehicle[slot] = item?.templateId || null;
        if (slot === 'mainGun') p.vehicle.ammo = inventoryWeaponAmmo(item!)!;
        if (slot === 'special') {
            if (item) p.vehicle.specialAmmo = inventoryWeaponAmmo(item)!;
            else delete p.vehicle.specialAmmo;
        }
        if (slot === 'engine') p.vehicle.engineUpgrade = item?.engineUpgrade ?? 0;
        p.vehicle.maxSp = vehicleLoad(p.vehicle).armorLimit;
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
    const approved = 'armorChange' in cmd ? cmd.armorChange : undefined;
    const done = (message: string, fitted?: EquipmentSlot): ServiceResult => {
        // Check the assembled draft, including capacity changes, before charging or consuming the item.
        const manual = cmd.type === 'Equipment' && cmd.action === 'unloadArmor';
        const over = manual || (fitted && !isPersonalSlot(fitted)) ? vehicleOverload(p.vehicle) : undefined;
        if (manual && !over) return fail('没有需要卸下的装甲。');
        if (over && (manual || -over.kg <= vehicleLoad(current.vehicle).remainingKg)) {
            if (!over.unloadSp) return fail('卸光装甲仍会超载，请换轻型部件或增载。');
            const change = { vehicleId: p.driver.vehicleId, fromSp: p.vehicle.sp, toSp: p.vehicle.sp - over.unloadSp };
            if (!manual && !approved)
                return { ok: false, error: '超出发动机承载 ' + over.kg + ' kg，需卸下 ' + over.unloadSp + ' SP。', armorChange: change };
            if (approved !== undefined && (approved?.vehicleId !== change.vehicleId || approved.fromSp !== change.fromSp || approved.toSp !== change.toSp))
                return fail('车辆或装甲已变化，请重新确认。');
            p.vehicle.sp = p.vehicle.maxSp = change.toSp;
            message = '卸下 ' + over.unloadSp + ' SP 的装甲。' + message;
        } else if (approved !== undefined) return fail('装甲需求已变化，请重新确认。');
        return { ok: true, party: p, text: message, equip20mm: p.vehicle.secondaryGun === recovered20mm };
    };
    if (cmd.type === 'Equipment') {
        if (cmd.action === 'wash') {
            if (!atVehicle(p,map) || p.vehicle.rental) return fail('请走到自己的战车旁。');
            const deposit = p.vehicle.deposit;
            if (!deposit) return fail('车身没有需要清理的附着物。');
            delete p.vehicle.deposit;
            p.vehicle.maxSp = vehicleLoad(p.vehicle).armorLimit;
            return { ok: true, party: p, text: '洗掉了车身上的' + chapterItems[deposit].name + '。没有花费。', equip20mm: false };
        }
        if (cmd.action === 'name') {
            if (p.vehicle.rental) return fail('借用车辆不能改名。');
            const reachable = cmd.vehicleId === undefined ? atVehicle(p, map)
                : (cmd.vehicleId !== TANK || firstVehicleAvailable(p.flags)) && (p.tank.mapId === map.id || p.tank.mapId === map.parentTownId);
            if (!reachable) return fail('请先走到战车旁。');
            if (typeof cmd.name !== 'string') return fail('车名需要1至8个字。');
            const name = cmd.name.trim();
            if (!name || Array.from(name).length > 8 || /[\u0000-\u001f\u007f]/.test(name)) return fail('车名需要1至8个字。');
            p.vehicle.name = name;
            return done('车身铭牌已改为「' + name + '」。');
        }
        if (cmd.action === 'unloadArmor') {
            if (!atVehicle(p, map) || p.vehicle.rental) return fail('请走到自己的战车旁。');
            return done('');
        }
        const installing = cmd.action === 'install20mm' || cmd.action === 'equip';
        const items = localItems(p);
        const item = cmd.action === 'equip' ? items.find(i => i.instanceId === cmd.instanceId)
            : cmd.action === 'install20mm' ? items.find(i => i.templateId === recovered20mm) : undefined;
        const slot = cmd.action === 'unequip' ? cmd.slot : cmd.action === 'remove20mm' ? 'secondaryGun' : chapterItems[item?.templateId || '']?.slot;
        if (installing && !item) return fail('背包中没有这件装备。');
        if (!slot || slot === 'chassis' || !Object.prototype.hasOwnProperty.call(slotNames, slot)) return fail('没有可用的装备槽。');
        if (cmd.action === 'equip' && cmd.vehicleId!==undefined &&
            (p.recipient!=='vehicle' || cmd.vehicleId!==p.driver.vehicleId || isPersonalSlot(slot)))
            return fail('请选择这辆战车库存中的部件。');
        if (cmd.action === 'remove20mm' && p.vehicle.secondaryGun !== recovered20mm) return fail('副炮槽未安装07机关炮。');
        const error = equip(p, map, slot, item || null);
        return error ? fail(error) : done(installing ? '已装备' + inventoryItemName(item!) + '。' : '已卸下' + slotNames[slot] + '，放回背包。', slot);
    }
    if (cmd.type === 'UseSupply') {
        const supply = chapterSupply(cmd.itemId);
        if (!supply?.exploration) return fail('没有这种道具。');
        if (supply.effect==='revivePerson') return fail('请在道具中选择要救治的队员。');
        const plan = planSupply(supply, 'exploration', p.actor, p.vehicle, { driving: p.driver.mode === 'drive', atVehicle: atVehicle(p, map) });
        if (plan.error === 'vehicle') return fail(supply.exploration === 'driving' ? '请在车内使用。' : '请到自己的战车旁使用。');
        const index = bag.items.findIndex(item => item.templateId === supply.id && canUseInventoryItem(item,p.driver.actorId,p.driver.vehicleId));
        if (index < 0) return fail('背包中没有' + supply.name + '。');
        if (plan.error === 'clean') return fail('当前没有酸蚀。');
        if (plan.error) return fail('已经补满。');
        applySupply(supply, plan.amount, p.actor, p.vehicle);
        if (!supply.reusable) bag.items.splice(index, 1);
        return done('使用' + supply.name + '，' + supplyEffectText(supply, plan.amount) + '。');
    }
    if (cmd.type !== 'Shop' || !reachShop(p, map, shop)) return fail('请靠近对应的店员。');
    if (p.driver.mode !== 'walk') {
        if (cmd.objectId === SHOP.camp) return fail('请下车进入商队营地。');
        if (campTraderKind(map.id,cmd.objectId,p.flags)) return fail('请下车到商人柜台前。');
    }
    const recipientId = p.recipient === 'person' ? p.driver.actorId : p.recipient === 'vehicle' ? p.driver.vehicleId : undefined;
    if (cmd.recipientId !== recipientId || (recipientId && cmd.objectId === SHOP.father && p.recipient !== 'vehicle')) return fail('请重新选择办理对象。');
    const order = lensOrders.find(o=>o.offerId===cmd.offerId);
    if (order) {
        if (!atLensWorkshop(map.id,cmd.objectId) || !p.flags.R01_HOME || p.driver.mode !== 'walk' || recipientId ||
            cmd.quantity !== undefined || cmd.equipNow || approved) return fail('请领队步行到鸣沙装备店办理。');
        const quote = lensQuote(bag,order);
        if (quote.error) return fail(quote.error);
        const remaining = bag.items.filter(item=>!quote.used.includes(item));
        const items = collectInventoryItems(remaining,'optics.'+p.sequence,order.output,p.driver.vehicleId);
        if (!items) return fail('背包没有空位。');
        bag.items = items;
        bag.money = goldAfter(bag.money,-order.price);
        const receipt = '收到'+order.output.map(id=>chapterItems[id].name).join('、')+'。'+(order.price ? '付了 '+order.price+'G。' : '');
        const result = done(receipt);
        if (result.ok && order.flag) result.workshopFlag = order.flag;
        return result;
    }
    const offer = shopOffers(cmd.objectId, map, p, cmd).find(o => o.id === cmd.offerId);
    if (!offer) return fail('此处没有这项服务。');
    if (cmd.quantity !== undefined && (!offer.quantity || !Number.isSafeInteger(cmd.quantity) || cmd.quantity <= 0 || cmd.quantity !== offer.amount))
        return fail('补给数量无效，请重新选择。');
    const row = offer.row;
    const slot = offer.item ? chapterItems[offer.item].slot : undefined;
    if (cmd.equipNow && (row?.operation !== 'buy' || !slot || slot === 'chassis')) return fail('这件商品无法装备。');
    if (row?.ordersAfter !== undefined) {
        const reason = orderRequirement(row,p.claimedBounties ?? 0,p.flags);
        if (reason) return fail(reason);
    }
    if (row?.unlockFlag && !p.flags[row.unlockFlag])
        return fail(row.unlockFlag === 'R01_HOME' ? '先回锈河镇报平安。'
            : row.unlockFlag === 'GRAVEL_FREIGHT' ? '先去检修坡摇绞盘，重车道通了就能送到。'
            : row.unlockFlag === 'WIND_STATION' ? '先在老井正北三格下车调查，挖出旧站台后到货。'
            : row.unlockFlag === 'WINDLOCK_KEEPER_CLEAR' ? '击败风阀守门机后到货。' : '还未满足解锁条件。');
    if (row?.stockKey) {
        const sold = bag.campPurchases?.[row.stockKey] || 0;
        if (sold >= row.stock!) return fail(cmd.objectId===SHOP.camp ? '这趟商队已经售罄。' : '本店已经售罄。');
        bag.campPurchases = { ...bag.campPurchases, [row.stockKey]: sold + 1 };
    }
    if (bag.money < offer.price) return {ok:false,error:'持有金钱不足。',shortfall:goldAfter(offer.price,-bag.money)};
    const balance = goldAfter(bag.money,-offer.price);
    if (!validGold(balance)) return fail('金钱数额超出可用范围。');
    let receipt = offer.label + '完成。';
    if (offer.item) {
        if (offer.price < 0) {
            const index = bag.items.findIndex(i => i.templateId === offer.item &&
                (!offer.saleInstanceId || i.instanceId === offer.saleInstanceId) && canUseInventoryItem(i,p.driver.actorId,p.driver.vehicleId));
            if (index < 0) return fail('没有可出售的物品。');
            bag.items.splice(index, 1);
            receipt = '已出售' + offer.label + '。';
        } else {
            const owner = cargoOwner(p, offer.item);
            const item = markInventoryOwner({
                templateId: offer.item, instanceId: 'trade.' + p.sequence,
                ...(slot === 'mainGun' ? { mainAmmo: chapterItems[offer.item].ammoCapacity! } : {}),
                ...(slot === 'special' ? { specialAmmo: 0 } : {}),
            },owner);
            if (cmd.equipNow && slot && slot !== 'chassis') {
                // Equip consumes the purchased item before checking space for the replaced part.
                bag.items.push(item);
                const workshop = cmd.objectId === 'facility.r01.vehicle' || cmd.objectId === 'facility.r01.vehicle-equipment';
                const error = equip(p, map, slot, item, workshop);
                if (error) return fail(error);
                receipt = '已购买并装备' + offer.label + '。' + (slot === 'special' ? '空仓，请到战车补给装弹。' : '');
                if (slot === 'mainGun' && current.vehicle.mainGun) {
                    const old = current.vehicle;
                    receipt += '\n'+chapterItems[old.mainGun].name+'已入库，余弹 '+old.ammo+' 发。';
                }
            } else {
                if (!inventoryHasSpace(bag.items,owner,item.templateId)) return fail(fullBinMessage(bag,owner,item.templateId));
                bag.items.push(item);
                receipt = '已购买' + offer.label + '。';
            }
        }
    } else {
        if (p.driver.vehicleId === TANK && !firstVehicleAvailable(p.flags)) return fail('尚未取得战车。');
        if (cmd.objectId === SHOP.father && !p.flags.R01_HOME) return fail('先向父亲报平安。');
        if (row?.operation === 'tow') {
            if (p.driver.towedVehicleId) return fail('请先解除拖行。');
            if (p.yard?.drivers.some(d => (d.mode === 'drive' && d.vehicleId === p.driver.vehicleId)
                || d.towedVehicleId === p.driver.vehicleId)) return fail('战车正在使用中。');
            if (atVehicle(p, map)) return fail('战车已经在这里。');
            const garage = serviceTown.spawns.garage || serviceTown.spawns.gate_safe;
            const alreadyParked = (point:Position)=>point.mapId===p.tank.mapId && point.x===p.tank.x && point.y===p.tank.y;
            if (garageBay(serviceTown).some(alreadyParked)) return fail('战车已经在车位上。');
            const parked = (p.yard?.cars ?? []).filter(c=>c.id!==p.driver.vehicleId && c.position.mapId===serviceTown.id);
            const dest = garage && availableBerth(serviceTown,garage,p.flags,parked.map(c=>c.position));
            if (!dest) return fail('没有可用的车位。');
            if (alreadyParked(dest)) return fail('战车已经在车位上。');
            p.tank = dest;
            receipt = vehicleName(p.vehicle)+'已拖到'+serviceTown.title+' ('+dest.x+','+dest.y+')。'+(repairNeeded(p.vehicle) ? '还需维修。' : '');
        } else {
            if (p.tank.mapId !== map.id && p.tank.mapId !== map.parentTownId)
                return fail(cmd.objectId===SHOP.father ? '战车还在镇外，请先拖回。' : '先把战车开进镇，或去父亲修理铺拖车。');
            if (offer.refill) {
                const { armor, ammo, specialAmmo } = offer.refill;
                if (vehicleLoad(p.vehicle).remainingKg < 0) return fail('车辆超载，请先卸甲或换装。');
                if (!armor && !ammo && !specialAmmo) return fail('装甲和弹药已满。');
                p.vehicle.sp += armor;
                p.vehicle.ammo += ammo;
                if (specialAmmo) p.vehicle.specialAmmo = (p.vehicle.specialAmmo ?? 0) + specialAmmo;
                receipt = vehicleName(p.vehicle)+'已补齐装甲和弹药。';
            } else if (row?.operation === 'armor') {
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
                if (cmd.objectId === SHOP.father) receipt = vehicleName(p.vehicle)+'已修好。装甲和弹药不变。';
            }
        }
    }
    bag.money = balance;
    return done(receipt + (offer.price ? (offer.price < 0 ? '收入' : '支付') + Math.abs(offer.price) + 'G。' : ''),
        cmd.equipNow && slot !== 'chassis' ? slot : undefined);
}

/** A shop quote must look up the driver of the selected vehicle, not the person at the till. */
export function vehiclePilot(snapshot: ReadonlyData<Snapshot>, vehicleId: string) {
    const units = snapshot.ecs.entities.map(entry=>entry.components);
    const leader = units.find(unit=>unit.identity?.persistentId===HERO)!;
    const driving = units.find(unit=>unit.driver?.mode==='drive' && unit.driver.vehicleId===vehicleId && unit.actor?.hp);
    // Entering a building parks the convoy. If the previous seat is ambiguous, quote the leader explicitly.
    const previous = units.filter(unit=>unit.partyMember?.lastVehicleId===vehicleId && unit.driver?.mode==='walk'
        && !unit.partyMember.recovery && unit.actor?.hp && unit.position?.mapId===leader.position?.mapId);
    const pilot = driving ?? (leader.driver?.vehicleId!==vehicleId && previous.length===1 ? previous[0] : leader);
    const actor = pilot.actor!, role = pilot.partyMember?.role;
    const name = pilot.partyMember?.name || snapshot.heroName || '主角';
    return { actor, role, name, seated:!!driving, bonus:actorAttributes(actor,role).drivingBonus };
}

export function vehicleWeaponRating(vehicle: ReadonlyData<Components['vehicle']>, slot: VehicleWeaponSlot, pilot: ReturnType<typeof vehiclePilot>) {
    const base = chapterItems[vehicle[slot] || '']?.attack;
    if (base === undefined) return;
    const weapon = slot==='mainGun' ? 'main' : slot==='secondaryGun' ? 'secondary' : 'special';
    return {base, attack:mountedAttack(vehicle,weapon,pilot.actor,pilot.role), reason:planVehicleShot(vehicle,weapon).reason};
}

/** Compare the actual service result with the current loadout, including engine upgrades and armor weight. */
function equipmentPreview(snapshot: ReadonlyData<Snapshot>, before: ServiceParty, after: ServiceParty, slot: EquipmentSlot, compact = false): string {
    const name = (party: ServiceParty) => {
        const id = mountedItem(party,slot);
        const base = id && chapterItems[id]?.name || (slot === 'weapon' || slot === 'armor' ? defaultPersonalEquipment[slot].name : '空');
        return slot === 'engine' && party.vehicle.engineUpgrade ? base+' +'+party.vehicle.engineUpgrade : base;
    };
    const title = slotNames[slot]+'　'+name(before)+' → '+name(after);
    if (isPersonalSlot(slot)) {
        const role = before.role;
        const attack = '攻击 '+personalAttack(before.actor,role)+' → '+personalAttack(after.actor,role);
        const defense = '防御 '+personalDefense(before.actor)+' → '+personalDefense(after.actor);
        const scope = slot === 'weapon' ? (compact ? '　' : '\n攻击范围　')+({single:'单体',group:'同组全体',all:'敌方全体'}[personalWeaponTarget(after.actor.weapon)]) : '';
        const id = mountedItem(after,slot);
        const bonus = id===flareGun.id ? '　队友追打命中+'+flareGun.accuracy+'点'
            : id===portGloves.id ? '\n'+portGloves.detail
            : id===aidHarness.id ? '\n'+aidHarness.detail
            : id==='item.coal.cloak' ? '\n步行时喷火伤害降低35%'
            : id==='item.bridge.boots' ? '\n步行时电击伤害减三成'
            : id==='item.wind.goggles' ? '\n步行时扬沙伤害减半' : '';
        return title+'\n'+attack+'　'+defense+scope+(compact?'':bonus);
    }
    const old = before.vehicle, next = after.vehicle;
    const a = vehicleLoad(old), b = vehicleLoad(next);
    const lines = [vehicleName(old)+'　'+title];
    if (slot === 'engine') lines.push('承载 '+a.capacity+' → '+b.capacity+' kg');
    else if (slot === 'control') lines.push('防御 '+driverDefense(old)+' → '+driverDefense(next));
    else {
        const gun = chapterItems[next[slot] || ''];
        const pilot = vehiclePilot(snapshot,before.driver.vehicleId);
        const from = vehicleWeaponRating(old,slot,pilot), to = vehicleWeaponRating(next,slot,pilot);
        const attack = '基础攻击 '+(from?.base ?? '—')+' → '+(to?.base ?? '—');
        const magazine = (v: ServiceParty['vehicle']) => v.special ? (v.specialAmmo ?? 0)+'/'+vehicleSpecialAmmoCapacity(v) : '—';
        const ammo = slot === 'special' ? 'S-E 弹 '+magazine(old)+' → '+magazine(next)
            : slot === 'mainGun' ? '主炮弹 '+old.ammo+'/'+vehicleAmmoCapacity(old)+' → '+next.ammo+'/'+vehicleAmmoCapacity(next)
            : gun?.ammo === 'none' ? '不耗弹' : '';
        lines.push([attack,ammo].filter(Boolean).join('　'));
        lines.push(pilot.name+(pilot.seated ? '驾驶' : '试驾')+' +'+pilot.bonus+'%　'+(from?.attack ?? '—')+' → '+(to?.attack ?? '—'));
    }
    lines.push('余重 '+a.remainingKg+' → '+b.remainingKg+' kg',
        '装甲 SP '+old.sp+'/'+a.armorLimit+' → '+next.sp+'/'+b.armorLimit);
    return lines.join('\n');
}

function serviceQuotes(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, p: ServiceParty, shop?: ShopLocation | null, serviceTown?: MapDefinition) {
    const ready = !snapshot.battle && !snapshot.pending;
    const armorOption = (command: ChapterCommand, slot: EquipmentSlot, plan: ServiceResult): ArmorOption | undefined => {
        if (!ready || !('armorChange' in plan) || !plan.armorChange ||
            !(command.type === 'Shop' || (command.type === 'Equipment' && command.action === 'equip'))) return;
        const change = plan.armorChange;
        const confirmed = { ...command, armorChange: change };
        const fit = prepareChapterAction(p, map, confirmed, shop, serviceTown);
        if (fit.ok) return { change, command: confirmed, preview: equipmentPreview(snapshot,p,fit.party,slot),
            fittedWeapons:fittedWeapons(slot,fit.party.vehicle) };
    };
    const action = (label: string, detail: string, command: ChapterCommand, slot?: EquipmentSlot): ChapterAction => {
        const plan = prepareChapterAction(p, map, command, shop, serviceTown);
        const entry = { label, command, enabled: plan.ok && ready,
            ...(plan.ok && command.type === 'Shop' && {balanceAfter:plan.party.inventory.money}),
            ...('error' in plan ? { detail: detail + ' · ' + plan.error, unavailableReason: plan.error } : { detail }) };
        if (command.type==='Shop' && command.objectId===SHOP.father) {
            if ('error' in plan) entry.detail = plan.error;
            else if (command.offerId==='tow') {
                const {x,y} = plan.party.tank;
                entry.detail = vehicleName(p.vehicle)+' → '+(serviceTown ?? map).title+' ('+x+','+y+')。维修另办。';
            }
        }
        return slot ? { ...entry, preview: plan.ok ? equipmentPreview(snapshot,p,plan.party,slot) : entry.detail,
            fittedWeapons: plan.ok ? fittedWeapons(slot,plan.party.vehicle) : undefined,
            armorOption: armorOption(command,slot,plan) } : entry;
    };
    return {action,armorOption,ready};
}

export function vehicleInventoryAction(snapshot:ReadonlyData<Snapshot>, map:MapDefinition, vehicleId:string, instanceId:string):ChapterAction | undefined {
    const target = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===vehicleId)?.components;
    const p = target && forVehicleInventory(partyFromSnapshot(snapshot),map,target);
    if (!p) return;
    const item = p.inventory.items.find(i=>i.instanceId===instanceId && canUseInventoryItem(i,p.driver.actorId,vehicleId));
    const slot = item && chapterItems[item.templateId]?.slot;
    if (!item || !slot || slot==='chassis' || isPersonalSlot(slot)) return;
    return serviceQuotes(snapshot,map,p).action('装备'+inventoryItemName(item),vehicleName(p.vehicle),
        {type:'Equipment',action:'equip',vehicleId,instanceId},slot);
}

export function chapterActions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, objectId?: string, shop?: ShopLocation | null, serviceTown?: MapDefinition, order?: ShopSelection): ChapterAction[] {
    const leader = partyFromSnapshot(snapshot);
    const customer = order?.recipientId === undefined ? undefined
        : snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===order.recipientId)?.components;
    if (objectId === SHOP.father) {
        const units = snapshot.ecs.entities.map(e=>e.components);
        leader.yard = {
            cars:units.flatMap(c=>c.vehicle && c.position && c.identity ? [{id:c.identity.persistentId,position:c.position}] : []),
            drivers:units.flatMap(c=>c.driver ? [c.driver] : []),
        };
    }
    const p = order?.recipientId === undefined ? leader : customer && forShopCustomer(leader,map,customer,objectId);
    if (!p) return [];
    const {action,armorOption,ready} = serviceQuotes(snapshot,map,p,shop,serviceTown);
    if (objectId) return shopOffers(objectId, map, p, order, true).map(o => {
        const operation = o.row!.operation;
        const command = { type: 'Shop' as const, objectId, offerId: o.id,
            ...(order?.recipientId && {recipientId:order.recipientId}),
            ...(o.quantity?.amount ? { quantity: o.quantity.amount } : {}) };
        const itemSlot = o.item ? chapterItems[o.item].slot : undefined;
        const slot = operation === 'buy' && itemSlot !== 'chassis' ? itemSlot : undefined;
        const purchase = { ...command, equipNow: true };
        const equip = slot ? prepareChapterAction(p, map, purchase, shop, serviceTown) : undefined;
        let tryOn: ChapterAction['tryOn'];
        if (ready && slot && equip && 'shortfall' in equip && equip.shortfall) {
            // Price and unlock checks already ran. Quote exactly the same transaction on a
            // private draft, retaining the original rejection for both purchase commands.
            const draft = {...p,inventory:{...p.inventory,money:o.price}};
            let fit = prepareChapterAction(draft,map,purchase,shop,serviceTown);
            const change = 'armorChange' in fit && fit.armorChange;
            if (change) fit = prepareChapterAction(draft,map,{...purchase,armorChange:change},shop,serviceTown);
            if (fit.ok) {
                tryOn = {
                    shortfall:equip.shortfall,preview:equipmentPreview(snapshot,p,fit.party,slot),
                    fittedWeapons:fittedWeapons(slot,fit.party.vehicle),
                    ...(change && {unloadSp:change.fromSp-change.toSp}),
                };
            } else if ('error' in fit) {
                tryOn = {shortfall:equip.shortfall,preview:o.detail,blocked:fit.error};
            }
        }
        return {
            ...action(o.label + (o.price || groupFor(operation) !== 'supply' ? ' ' + Math.abs(o.price) + 'G' : ''), o.detail, command),
            shopGroup: groupFor(operation),
            ...(tryOn && {tryOn}),
            ...(o.quantity && { quantity: o.quantity }),
            ...(equip && { equipNow: {
                enabled: equip.ok && ready,
                fittedWeapons: equip.ok && ready && slot ? fittedWeapons(slot,equip.party.vehicle) : undefined,
                armorOption: slot && armorOption(purchase,slot,equip),
                error: 'error' in equip ? equip.error : undefined,
                preview: equip.ok && slot ? equipmentPreview(snapshot,p,equip.party,slot) : undefined,
            } }),
        };
    });
    const actions: ChapterAction[] = [];
    if (p.vehicle.deposit) {
        const deposit = chapterItems[p.vehicle.deposit].name;
        const weight = vehicleDepositKg(p.vehicle.deposit);
        actions.push(action('洗车','免费清理车身上的' + deposit + (weight ? '，车重减少 ' + weight + ' kg。' : '。'),
            { type: 'Equipment', action: 'wash' }));
    }
    const items = localItems(p);
    for (const supply of chapterSupplies('exploration')) {
        const count = items.filter(i => i.templateId === supply.id).length;
        if (!count) continue;
        actions.push(action(supply.name + ' ×' + count, describeItem(supply.id), { type: 'UseSupply', itemId: supply.useId }));
    }
    const offered = new Set<string>();
    for (const item of items) {
        const id = item.templateId, slot = chapterItems[id]?.slot;
        if (!slot || id === protectorScrap || slot === 'chassis' || chapterItems[id].defaultEquipment) continue;
        const key = inventoryStackKey(item);
        if (offered.has(key)) continue;
        offered.add(key);
        const old = mountedItem(p, slot);
        const oldName = chapterItems[old || '']?.name ??
            (slot==='weapon' || slot==='armor' ? defaultPersonalEquipment[slot].name : '空');
        const detail = describeItem(id,item.engineUpgrade,inventoryWeaponAmmoText(item));
        actions.push(action('装备' + inventoryItemName(item,items), '当前' + oldName + ' → ' + detail,
            { type: 'Equipment', action: 'equip', instanceId: item.instanceId }, slot));
    }
    for (const slot of [...personalEquipmentSlots, 'secondaryGun', 'special'] as const) {
        const old = mountedItem(p, slot);
        if (old) actions.push(action('卸下' + (chapterItems[old]?.name || slotNames[slot]), '收回背包', { type: 'Equipment', action: 'unequip', slot }, slot));
    }
    const over = vehicleOverload(p.vehicle);
    if (over?.unloadSp) {
        const change = { vehicleId: p.driver.vehicleId, fromSp: p.vehicle.sp, toSp: p.vehicle.sp - over.unloadSp };
        const command = { type: 'Equipment', action: 'unloadArmor', armorChange: change } as const;
        const entry = action('卸下超载装甲', '卸下 ' + over.unloadSp + ' SP', command);
        if (entry.enabled) entry.armorOption = { change, command,
            preview: vehicleName(p.vehicle) + '　超载 ' + over.kg + ' kg\n装甲 SP ' + change.fromSp + ' → ' + change.toSp };
        actions.push(entry);
    }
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
    id: string; label: string; enabled: boolean; command: BattleEquipmentAction; preview?: string; unavailable?: string;
}
export function battleEquipmentOptions(snapshot: ReadonlyData<Snapshot>, actorId = HERO): BattleEquipmentOption[] {
    const party = partyFromSnapshot(snapshot,actorId);
    const { actor, inventory } = party;
    const options: BattleEquipmentOption[] = [];
    const add = (id: string, label: string, command: BattleEquipmentAction, slot: PersonalEquipmentSlot) => {
        const plan = prepareBattleEquipment(party, command);
        if ('error' in plan) options.push({ id, label: `${label} · ${plan.error}`, enabled: false, unavailable:plan.error, command });
        else {
            const value = (a: ServiceParty['actor']) => slot === 'weapon' ? personalAttack(a,party.role) : personalDefense(a);
            options.push({ id, label: `${label}　${slot === 'weapon' ? '攻击' : '防御'} ${value(actor)}→${value(plan.party.actor)}`, enabled: true,
                preview:equipmentPreview(snapshot,party,plan.party,slot,true), command });
        }
    };
    const owned = inventory.items.filter(item => canUseInventoryItem(item, actorId));
    for (const templateId of Array.from(new Set(owned.map(item => item.templateId)))) {
        const def = chapterItems[templateId], slot = def?.slot;
        if (!slot || templateId === protectorScrap || !isPersonalSlot(slot) || def.defaultEquipment || actor[slot] === templateId) continue;
        const item = owned.find(i => i.templateId === templateId)!;
        add(`equip:${item.instanceId}`, `装备${def.name}`, { type: 'Equip', action: 'equip', instanceId: item.instanceId }, slot);
    }
    for (const slot of personalEquipmentSlots) {
        const def = chapterItems[actor[slot] || ''];
        if (def) add(`unequip:${slot}`, `卸下${def.name}`, { type: 'Equip', action: 'unequip', slot }, slot);
    }
    return options;
}

export function equipmentSummary(snapshot: ReadonlyData<Snapshot>): string {
    const p = partyFromSnapshot(snapshot), v = p.vehicle, load = vehicleLoad(v);
    const name = (id?: string | null, empty = '空') => chapterItems[id || '']?.name || empty;
    const hero = professions.driver+'　角色 Lv.' + p.actor.level + '　' + name(p.actor.weapon, defaultPersonalEquipment.weapon.name) + ' / ' + name(p.actor.armor, defaultPersonalEquipment.armor.name) +
        '　攻' + personalAttack(p.actor) + ' 防' + personalDefense(p.actor) +
        '\n行动力　徒步 ' + initiative(p.actor, false) + ' / 驾驶 ' + initiative(p.actor, true);
    const extras = personalEquipmentSlots.slice(2).flatMap(slot => p.actor[slot] ? [slotNames[slot] + ' ' + name(p.actor[slot])] : []);
    const extraText = extras.length ? '\n' + extras.join(' · ') : '';
    if (p.driver.vehicleId === TANK && !firstVehicleAvailable(p.flags)) return hero + extraText + '\n尚未取得战车';
    const state = !tankDriveReady(v) ? '无法自走' : !mainGunReady(v) ? '主炮大破' : repairNeeded(v) ? '有受损部件' : '完好';
    const damaged = vehiclePartSlots.flatMap(slot => v[slot] && partConditionText(v, slot) !== '完好'
        ? [slotNames[slot] + ' ' + partConditionText(v, slot)] : []);
    const condition = v.deposit ? state+' · '+name(v.deposit) : state;
    return hero + extraText + '\n' + vehicleName(v) + '　' + condition + '　SP ' + v.sp + '/' + v.maxSp + '　弹 ' + v.ammo + '/' + vehicleAmmoCapacity(v) +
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
    for (const item of bag.items) {
        if (!validInventoryWeaponAmmo(item))
            throw new Error(item.specialAmmo !== undefined ? 'Invalid stored S-E ammunition' : 'Invalid stored main cannon ammunition');
    }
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
