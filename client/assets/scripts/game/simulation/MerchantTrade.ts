/** Engine-free merchant prototype. This state is separate from the formal GameWorld save. */
import { chapterItems, chapterShopRows, chapterSupply, supplyEffectText } from '../content/definitions/ChapterItems';

export interface MerchantProduct {
    id: string; name: string; price: number; stock: number; region: 'r01' | 'r02';
    category: string; description: string; unlockFlag?: string;
}
export const MERCHANT_CATALOG: readonly MerchantProduct[] = Object.freeze(
    chapterShopRows.filter(row => row.shopId === 'npc.r01.merchant.shazhou' && row.operation === 'buy').map(row => {
        const item = chapterItems[row.itemId!], supply = chapterSupply(item.id);
        const category = item.slot === 'weapon' ? '人用武器' : item.slot === 'armor' ? '人用防具'
            : item.slot === 'control' ? '战车C装置' : '补给';
        return Object.freeze<MerchantProduct>({
            id: row.stockKey || row.offerId, name: row.label || item.name, price: row.price!, stock: row.stock!,
            region: item.id.includes('.r02.') ? 'r02' : 'r01', category, unlockFlag: row.unlockFlag,
            description: row.detail || (supply ? supplyEffectText(supply) : category),
        });
    }),
);

export interface MerchantState {
    version: 1; gold: number; capacity: number;
    items: Array<{ instanceId: string; templateId: string }>;
    stock: Record<string, number>; flags: Record<string, boolean>;
    receipts: Array<{ requestId: string; productId: string; quantity: number; total: number }>;
}
export type TradeError = 'invalid_request' | 'duplicate_request' | 'unknown_product' | 'locked' | 'sold_out' | 'insufficient_gold' | 'inventory_full';
export type TradeResult = { ok: true; state: MerchantState; product: MerchantProduct; total: number } | { ok: false; state: MerchantState; error: TradeError };
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function createMerchantState(gold = 0, flags: Record<string, boolean> = {}, capacity = 20): MerchantState {
    const state: MerchantState = { version: 1, gold, capacity, flags: { ...flags }, items: [], stock: {}, receipts: [] };
    for (const product of MERCHANT_CATALOG) state.stock[product.id] = product.stock;
    return restoreMerchantState(state);
}

export function restoreMerchantState(input: unknown): MerchantState {
    const state = clone(input) as MerchantState;
    if (!state || state.version !== 1 || !integer(state.gold) || !integer(state.capacity) || state.capacity < 1 || state.capacity > 1000 || !Array.isArray(state.items) || state.items.length > state.capacity || !state.stock || !state.flags || !Object.values(state.flags).every(value => typeof value === 'boolean') || !Array.isArray(state.receipts)) throw new Error('Invalid merchant save');
    const catalog = new Map(MERCHANT_CATALOG.map(product => [product.id, product]));
    if (Object.keys(state.stock).length !== catalog.size || MERCHANT_CATALOG.some(product => !integer(state.stock[product.id]) || state.stock[product.id] > product.stock)) throw new Error('Invalid merchant stock');
    if (state.items.some(item => !item || typeof item.instanceId !== 'string' || !item.instanceId || !catalog.has(item.templateId)) || new Set(state.items.map(item => item.instanceId)).size !== state.items.length) throw new Error('Invalid merchant inventory');
    if (state.receipts.some(receipt => !receipt || typeof receipt.requestId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,100}$/.test(receipt.requestId) || !catalog.has(receipt.productId) || !integer(receipt.quantity) || receipt.quantity < 1 || receipt.quantity > 99 || !integer(receipt.total) || receipt.total !== catalog.get(receipt.productId)!.price * receipt.quantity) || new Set(state.receipts.map(receipt => receipt.requestId)).size !== state.receipts.length) throw new Error('Invalid merchant receipts');
    for (const product of MERCHANT_CATALOG) {
        const bought = state.receipts.filter(receipt => receipt.productId === product.id).reduce((sum, receipt) => sum + receipt.quantity, 0);
        if (bought !== product.stock - state.stock[product.id] || bought !== state.items.filter(item => item.templateId === product.id).length) throw new Error('Inconsistent merchant stock/inventory');
    }
    return state;
}

/** Validate first, then commit gold, stock, item instances and receipt together. */
export function purchaseMerchant(state: MerchantState, request: { requestId: string; productId: string; quantity: number }): TradeResult {
    restoreMerchantState(state);
    const fail = (error: TradeError): TradeResult => ({ ok: false, state, error });
    if (!request || typeof request.requestId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,100}$/.test(request.requestId) || !integer(request.quantity) || request.quantity < 1 || request.quantity > 99) return fail('invalid_request');
    if (state.receipts.some(receipt => receipt.requestId === request.requestId)) return fail('duplicate_request');
    const product = MERCHANT_CATALOG.find(product => product.id === request.productId);
    if (!product) return fail('unknown_product');
    if (product.unlockFlag && !state.flags[product.unlockFlag]) return fail('locked');
    if (state.stock[product.id] < request.quantity) return fail('sold_out');
    const total = product.price * request.quantity;
    if (!Number.isSafeInteger(total) || state.gold < total) return fail('insufficient_gold');
    if (state.items.length + request.quantity > state.capacity) return fail('inventory_full');
    const next = clone(state);
    next.gold -= total; next.stock[product.id] -= request.quantity;
    for (let i = 0; i < request.quantity; i++) next.items.push({ instanceId: `merchant.${request.requestId}.${i}`, templateId: product.id });
    next.receipts.push({ ...request, total });
    return { ok: true, state: next, product, total };
}

export const CAMP_CHARACTERS = Object.freeze([
    { id: 'npc.r01.merchant.shazhou', name: '砂舟', role: '流动商人' },
    { id: 'npc.r01.merchant.guard', name: '老栓', role: '修理兼护卫' },
    { id: 'npc.r01.merchant.assistant', name: '阿禾', role: '营地伙计' },
]);
export function merchantDialogue(state: Pick<MerchantState,'flags'>, actorId: string, topic = 'greeting'): { text: string; options: Array<{ id: string; label: string }> } {
    if (actorId === CAMP_CHARACTERS[0].id) {
        if (topic === 'eastern_goods') return { text: state.flags.R01_HOME ? '短管步枪、防沙甲，还有一台巡航C装置，都是东边来的。各一件，卖完这趟就没了。装不装得上，还得看你的车。' : '好东西我替你留着。先回锈河镇报个平安，再来谈东边的货。普通补给现在就能买。', options: [{ id: 'goods', label: '看看商品' }, { id: 'greeting', label: '再聊几句' }] };
        return { text: '帐篷是临时的，货可不是。路上缺什么，先看看；东边带来的几件货可不常有。', options: [{ id: 'goods', label: '购买商品' }, { id: 'eastern_goods', label: '打听东部装备' }, { id: 'close', label: '告辞' }] };
    }
    if (actorId === CAMP_CHARACTERS[1].id) return { text: topic === 'vehicle' ? '新零件先收好，别见到插口就硬装。车况、承载和适配都得看清。你回收的机关炮有自己的用处，别急着换。' : '车停在帐篷外，货箱间留着人走的路。我得守着这车货，不能跟你走。', options: [{ id: 'vehicle', label: '问问战车整备' }, { id: 'close', label: '告辞' }] };
    if (actorId === CAMP_CHARACTERS[2].id) return { text: topic === 'route' ? '往东走之前，把补给备齐。小树林得下车，密林就别硬钻了，进来时记住车停在哪。' : '我叫阿禾，管货单和帐篷。稀罕货一件只记一笔，睡一觉也不会凭空多出来。', options: [{ id: 'route', label: '打听道路与营地' }, { id: 'close', label: '告辞' }] };
    return { text: '这里没有这个人。', options: [] };
}
