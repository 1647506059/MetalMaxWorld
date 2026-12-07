import { enemies, RIVETJAW_BOUNTY, WINDLOCK_KEEPER, WINDLOCK_PATROL } from '../../content/definitions/BattleDefinition';
import { chapterItems } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import type { FurnitureProduct } from '../../content/definitions/ChapterProgress';
import { interactionInReach } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { chapterItemsData } from '../../content/registries/chapter-items.generated';
import { chapterNpcsData } from '../../content/registries/chapter-npcs.generated';
import { chapterLine } from '../ChapterDialogue';
import { canUseInventoryItem, inventoryHasSpace, isVehicleCargo, markInventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { BattleState } from '../contracts/BattleContracts';
import type { Components, Snapshot } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import { copy } from '../ecs/World';
import type { Entity, ReadonlyData, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { lodgingPrice, restorePartyHp } from './FieldSites';
import { Random } from '../random/Random';

type Bag = Components['inventory'];
type StoredItem = Bag['items'][number];
type Outcome = NonNullable<BattleState['outcome']>;
type StorageAction = 'deposit' | 'withdraw';
type Purchase = 'drink' | 'donate' | 'vending';
type CounterAction = StorageAction | Purchase | 'retire' | 'stay' | 'buyFurniture';

export interface TownLifeState {
    storage?: StoredItem[];
    drinks?: number;
    donated?: number;
    workshopLamp?: true;
    battles?: Partial<Record<Outcome, number>>;
    defeated?: Record<string, number>;
    goldGoal?: number;
    goldGoalReached?: true;
}

export type TownLifeCommand =
    | { type: 'TownLife'; objectId: string; action: StorageAction; instanceId: string }
    | { type: 'TownLife'; objectId: string; action: 'buyFurniture'; productId?: string }
    | { type: 'TownLife'; objectId: string; action: Purchase | 'retire' | 'stay' }
    | { type: 'TownLife'; objectId: 'system.adventure'; action: 'setGoldGoal'; amount: number };

const townServices = chapterProgress.townServices;
export const townLifePrices = Object.freeze({
    drink: townServices.drink.price,
    buyFurniture: townServices.buyFurniture.price,
    donate: townServices.donate.price,
    vending: townServices.vending.price,
});
export const reliefTarget = townServices.donate.limit;
export const townStorageCapacity = townServices.storage.limit;
export const maxGoldGoal = 999999;

export function nextReliefContribution(donated = 0): number {
    return Math.min(townLifePrices.donate, Math.max(0, reliefTarget - donated));
}

const questItems = new Set<string>(chapterItemsData.personalItems.filter(item => item.category === 'quest').map(item => item.id));

const furnitureCatalog = [townServices.buyFurniture, ...townServices.furniture];

export function furnitureProducts(map: MapDefinition, objectId: string, flags: Readonly<Record<string, boolean>>): FurnitureProduct[] {
    return furnitureCatalog.filter(product => product.mapId === map.id && product.objectId === objectId
        && (!product.requiresFlag || flags[product.requiresFlag]));
}

export function furnitureOwned(state: ReadonlyData<Pick<Snapshot, 'flags' | 'townLife'>>, product: FurnitureProduct): boolean {
    return product.flag ? !!state.flags[product.flag] : state.townLife?.workshopLamp === true;
}

export function townLifeAvailable(map: MapDefinition, objectId: string, action: CounterAction,
    flags: Readonly<Record<string, boolean>>): boolean {
    if (action === 'buyFurniture') return furnitureProducts(map, objectId, flags).length > 0;
    if (action === 'stay') return lodgingPrice(map.id, objectId) !== undefined;
    const key = action === 'deposit' || action === 'withdraw' ? 'storage' : action;
    if (!Object.prototype.hasOwnProperty.call(townServices, key)) return false;
    const service = townServices[key];
    return service.mapId === map.id && service.objectId === objectId
        && (!service.requiresFlag || !!flags[service.requiresFlag]);
}

export function storableItem(item: Readonly<Pick<StoredItem, 'templateId'>>): boolean {
    const template = chapterItems[item.templateId];
    // Quest objects and the reclaimable prototype are tied to chapter transitions and ownership checks.
    return !!template && !template.defaultEquipment && !questItems.has(item.templateId) && item.templateId !== chapterProgress.h07Reward.templateId;
}

interface PreparedTownLife {
    inventory?: { entity: Entity; next: Bag };
    next?: TownLifeState;
    lootSeed?: number;
    furnitureFlag?: string;
    action: TownLifeCommand['action'];
    objectId: string;
    text: string;
}

export function hasOpenRoadEnding(snapshot: ReadonlyData<Pick<Snapshot, 'flags' | 'mapChanges'>>): boolean {
    return !!snapshot.flags.PARTY_FIGHTER && !!snapshot.mapChanges.r03_windlock?.resolvedIds.includes(WINDLOCK_PATROL);
}

export function retirementEnding(snapshot: ReadonlyData<Pick<Snapshot, 'flags' | 'mapChanges'>>) {
    const cleared = snapshot.mapChanges.r03_windlock?.resolvedIds;
    if (hasOpenRoadEnding(snapshot) && cleared?.includes(WINDLOCK_KEEPER)) return {
        title: '风阀落钟', receipt: 'town-life.retire.keeper-closed', summary: 'town-life.retire.keeper-summary',
    };
    if (hasOpenRoadEnding(snapshot)) return {
        title: '南路再通', receipt: 'town-life.retire.road-closed', summary: 'town-life.retire.road-summary',
    };
    return { title: '留在锈河', receipt: 'town-life.retire.closed', summary: 'town-life.retire.summary' };
}

export function prepareTownLife(ecs: World<Components>, state: GameState, map: MapDefinition, object: MapObject | undefined,
    command: TownLifeCommand): PreparedTownLife | { error: string } {
    const fail = (error: string) => ({ error });
    if (command.action === 'setGoldGoal') {
        const { amount } = command;
        if (command.objectId !== 'system.adventure' || !Number.isSafeInteger(amount) || amount < 0 || amount > maxGoldGoal)
            return fail('请输入有效的持有金钱目标。');
        const next = copy(state.townLife ?? {});
        delete next.goldGoalReached;
        if (amount === 0) delete next.goldGoal;
        else next.goldGoal = amount;
        return { action: command.action, objectId: command.objectId, next, text: amount ? `已设置 ${amount} G 提醒。` : '已关闭持有金钱提醒。' };
    }
    if (!object || object.id !== command.objectId || !townLifeAvailable(map, object.id, command.action, state.flags))
        return fail('这里无法办理这项业务。');
    const hero = requireEntity(ecs, HERO, 'driver', 'position');
    const driver = ecs.get(hero, 'driver');
    if (driver.mode !== 'walk' || !interactionInReach(object, ecs.get(hero, 'position'), 1))
        return fail('请下车走到对应的柜台前。');
    const receipt = { action: command.action, objectId: object.id };
    if (command.action === 'retire') return { ...receipt, text: chapterLine(retirementEnding(state).receipt) };

    const inventoryId = requireEntity(ecs, INVENTORY, 'inventory');
    const bag = ecs.get(inventoryId, 'inventory');
    const next: TownLifeState = copy(state.townLife ?? {});
    const done = (text: string): PreparedTownLife => ({ ...receipt, next, inventory: { entity: inventoryId, next: bag }, text });
    if (command.action === 'deposit' || command.action === 'withdraw') {
        const storage = next.storage ??= [];
        const deposit = command.action === 'deposit';
        const source = deposit ? bag.items : storage, target = deposit ? storage : bag.items;
        const index = source.findIndex(item => item.instanceId === command.instanceId
            && (!deposit || canUseInventoryItem(item,HERO,driver.vehicleId)));
        if (index < 0) return fail(deposit ? '随身背包里没有这件物品。' : '寄存柜里没有这件物品。');
        const item = source[index];
        if (deposit && !storableItem(item)) return fail('这件物品需要随身保管。');
        const owner = isVehicleCargo(item.templateId) ? driver.vehicleId : HERO;
        if (deposit ? target.length >= townStorageCapacity : !inventoryHasSpace(target,owner,item.templateId))
            return fail(deposit ? '寄存柜已满。' : '对应库存已满。');
        source.splice(index, 1);
        if (deposit) delete item.ownerId;
        target.push(deposit ? item : markInventoryOwner(item,owner));
        return done((deposit ? '已寄存' : '已取出') + chapterItems[item.templateId].name + '。');
    }

    if (command.action === 'stay') {
        const price = lodgingPrice(map.id, object.id);
        if (price === undefined) return fail('这里没有住宿服务。');
        if (bag.money < price) return fail('持有金钱不足。');
        bag.money -= price;
        return { ...receipt, inventory: { entity: inventoryId, next: bag }, text: `住宿花费 ${price} G，同行队员已恢复体力。` };
    }
    if (command.action === 'buyFurniture') {
        const productId = command.productId ?? townServices.buyFurniture.id;
        const product = furnitureProducts(map, object.id, state.flags).find(entry => entry.id === productId);
        if (!product) return fail('这里没有这件陈设。');
        if (furnitureOwned(state, product)) return fail(product.label + '已经装好。');
        if (bag.money < product.price) return fail('持有金钱不足。');
        bag.money -= product.price;
        if (product.flag) return { ...done('买下' + product.label + '，已经送往锈河镇的家里。'), furnitureFlag: product.flag };
        next.workshopLamp = true;
        return done(chapterLine('town-life.lamp.receipt'));
    }
    const purchase = command.action;
    if (purchase === 'donate' && (state.flags.RELIEF_MEMORIAL || (next.donated ?? 0) >= reliefTarget)) return fail('这批驿站物资已经筹足。');
    const price = purchase === 'donate' ? nextReliefContribution(next.donated) : townLifePrices[purchase];
    if (bag.money < price) return fail('持有金钱不足。');
    if (purchase === 'vending') {
        const vending = townServices.vending;
        if (!inventoryHasSpace(bag.items,HERO,vending.itemId)) return fail('人物道具库存已满。');
        bag.money -= price;
        const rng = new Random(state.random.loot);
        const wins = rng.next() * 100 < vending.prizeChancePercent;
        bag.items.push({ instanceId: 'vending.' + state.commandSequence, templateId: vending.itemId });
        let prize = '';
        if (wins) {
            if (inventoryHasSpace(bag.items,HERO,vending.prizeItemId)) {
                bag.items.push({ instanceId: 'vending.prize.' + state.commandSequence, templateId: vending.prizeItemId });
                prize = '抽中' + chapterItems[vending.prizeItemId].name + '。';
            } else if (vending.fullBagRefund) {
                bag.money += vending.fullBagRefund;
                prize = '抽中 ' + vending.fullBagRefund + 'G 返还。';
            } else {
                prize = '背包已满，无法领取额外补给。';
            }
        }
        return { ...done('自助台已发放' + chapterItems[vending.itemId].name + '，支付 ' + price + 'G。' + prize), lootSeed: rng.save() };
    }
    bag.money -= price;
    if (purchase === 'drink') {
        next.drinks = Math.min(Number.MAX_SAFE_INTEGER, (next.drinks ?? 0) + 1);
        return done(chapterLine('town-life.bar.receipt'));
    }
    next.donated = (next.donated ?? 0) + price;
    return done(chapterLine(next.donated >= reliefTarget ? 'town-life.relief.ready' : 'town-life.relief.receipt'));
}

export function applyTownLife(ecs: World<Components>, state: GameState, plan: PreparedTownLife, emit: Emit): void {
    if (plan.inventory) ecs.set(plan.inventory.entity, 'inventory', plan.inventory.next);
    if (plan.next) state.townLife = plan.next;
    if (plan.action === 'stay') restorePartyHp(ecs);
    if (plan.furnitureFlag) state.flags[plan.furnitureFlag] = true;
    if (plan.action === 'donate' && (state.townLife?.donated ?? 0) >= reliefTarget) state.flags.RELIEF_MEMORIAL = true;
    if (plan.lootSeed !== undefined) state.random.loot = plan.lootSeed;
    emit('Interaction', { id: plan.objectId, townLifeAction: plan.action, text: plan.text });
}

export function notifyGoldGoal(ecs: World<Components>, state: GameState, emit: Emit): void {
    const town = state.townLife;
    if (!town?.goldGoal || town.goldGoalReached || state.battle || state.pending) return;
    const balance = ecs.get(requireEntity(ecs, INVENTORY, 'inventory'), 'inventory').money;
    if (balance < town.goldGoal) return;
    town.goldGoalReached = true;
    emit('Interaction', { id: 'system.adventure', townLifeAction: 'goldGoalReached', text: `持有金钱已达到 ${town.goldGoal} G。` });
}

/** Called once when leaving the settled result, before combat entities are removed. */
export function recordAdventureBattle(ecs: World<Components>, state: GameState, battle: BattleState): void {
    if (battle.phase !== 'result' || !battle.outcome) return;
    const town = state.townLife ??= {};
    const end = town.battles ??= {};
    end[battle.outcome] = Math.min(Number.MAX_SAFE_INTEGER, (end[battle.outcome] ?? 0) + 1);
    for (const entity of ecs.query('battleUnit', 'battleEnemy')) {
        const unit = ecs.get(entity, 'battleUnit');
        if (unit.battleId !== battle.id || unit.hp > 0 || !Object.prototype.hasOwnProperty.call(enemies, unit.definitionId)) continue;
        const defeated = town.defeated ??= {};
        defeated[unit.definitionId] = Math.min(Number.MAX_SAFE_INTEGER, (defeated[unit.definitionId] ?? 0) + 1);
    }
}

export function adventureRecord(snapshot: ReadonlyData<Snapshot>): string {
    const { battles, defeated } = snapshot.townLife ?? {};
    const ledger = Object.entries(snapshot.rewards).filter(([, result]) => result === 'pending' || result === 'claimed');
    const claimed = ledger.filter(([, result]) => result === 'claimed').length;
    const lines = [
        `获胜 ${battles?.victory ?? 0} 场　脱离 ${battles?.fled ?? 0} 场　战败 ${battles?.defeat ?? 0} 场`,
        `赏金目标　已领 ${claimed}　待领 ${ledger.length - claimed}`,
    ];
    const bounties = [{ id: RIVETJAW_BOUNTY, label: enemies.jaw.name }, ...chapterNpcsData.fieldBounties];
    for (const bounty of bounties) {
        const result = snapshot.rewards[bounty.id];
        if (result) lines.push(bounty.label + (result === 'claimed' ? '　已领赏' : '　可到公会领赏'));
    }
    const counts = Object.values(enemies).filter(enemy => defeated?.[enemy.id])
        .map(enemy => `${enemy.name} ×${defeated![enemy.id]}`);
    lines.push(counts.length ? counts.join('　') : '击倒明细会在战斗结算后记入。');
    return lines.join('\n');
}

export function validateTownLifeSave(state: TownLifeState | undefined, inventory: Bag): void {
    const integer = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
    const fail = () => { throw new Error('Invalid town life state'); };
    if (state === undefined) return;
    if (!record(state)) return fail();
    if (state.drinks !== undefined && !integer(state.drinks)) return fail();
    // A later price or target change must still allow older cumulative donation totals.
    if (state.donated !== undefined && !integer(state.donated)) return fail();
    if (state.workshopLamp !== undefined && state.workshopLamp !== true) return fail();
    if (state.goldGoal !== undefined && (!integer(state.goldGoal) || state.goldGoal === 0 || state.goldGoal > maxGoldGoal)) return fail();
    if (state.goldGoalReached !== undefined && (state.goldGoalReached !== true || !state.goldGoal)) return fail();
    if (state.battles !== undefined && (!record(state.battles) ||
        !Object.entries(state.battles).every(([key, value]) => ['victory', 'defeat', 'fled'].includes(key) && integer(value)))) return fail();
    if (state.defeated !== undefined && (!record(state.defeated) ||
        !Object.entries(state.defeated).every(([key, value]) => Object.prototype.hasOwnProperty.call(enemies, key) && integer(value)))) return fail();
    if (state.storage === undefined) return;
    if (!Array.isArray(state.storage)) return fail();
    const ids = new Set([...inventory.items.map(item => item.instanceId), ...Object.values(inventory.equippedIds ?? {})]);
    for (const item of state.storage) {
        if (!record(item) || typeof item.instanceId !== 'string' || !item.instanceId || ids.has(item.instanceId)
            || typeof item.templateId !== 'string' || !storableItem({ templateId: item.templateId })) return fail();
        ids.add(item.instanceId);
    }
}
