const core = ['id', 'name'];
const use = ['useId', 'effect', 'amount', 'exploration', 'battle'];
const kinds = ['vehicleEquipment', 'vehicleSupply', 'personalEquipment', 'personalItem'];
const scopes = ['any', 'nearVehicle', 'driving'];
const vehicleSlots = ['chassis', 'engine', 'control', 'mainGun', 'secondaryGun', 'special'];

// Join the FC table by its hexadecimal equipment number, never by TSV order or attack.
const { mainCannonAnimationTable: cannonTable } = require('../../art/fc_combat/source/effect-catalog.json');
const [firstCannon, lastCannon] = cannonTable.weaponIdRange.map(id => parseInt(id, 16));
if (cannonTable.values.length !== lastCannon - firstCannon + 1 ||
    cannonTable.values.some(effect => ![0x01, 0x27, 0x05].includes(effect)))
    throw Error('Invalid or unsupported FC main cannon animation table');

function mainCannonEffectForSource(sourceId) {
    if (!sourceId) return undefined; // Chapter-only weapons have no FC entry.
    const id = Number('0x' + sourceId);
    if (!Number.isInteger(id) || id < firstCannon || id > lastCannon)
        throw Error('Unknown FC main cannon sourceId: ' + sourceId);
    return cannonTable.values[id - firstCannon];
}

function compileChapterItemTables({ readTable, maps }) {
    const items = new Map();
    const sourceIds = new Set();
    const toolFields = ['sourceId','reusable','hint'];
    const supplyKeys = new Set();
    const stockKeys = new Set();
    const personalEffects = ['restoreHp', 'cleansePerson', 'revivePerson', 'cureParalysis', 'extinguish', 'rally', 'smoke', 'stimulant'];
    const offers = new Set();
    const mapObjects = new Set(Object.values(maps || {}).flatMap(map => (map.objects || []).map(object => object.id)));
    function rows(file, headers, parse) {
        return readTable(file, headers).map((row, index) => {
            const fail = message => { throw new Error(file + ':' + (readTable.lineNumber?.(row) || index + 2) + ': ' + message); };
            const value = (key, required = false) => {
                const text = row[key] || '';
                if (required && !text.trim()) fail(key + ' is required');
                return text || undefined;
            };
            const choice = (key, values, required = false) => {
                const raw = value(key, required);
                if (raw !== undefined && !values.includes(raw)) fail(key + ' must be one of ' + values.join(', '));
                return raw;
            };
            const int = (key, required = false, min = 0) => {
                const raw = value(key, required);
                if (raw === undefined) return undefined;
                const numeric = Number(raw);
                if (!/^\d+$/.test(raw) || !Number.isSafeInteger(numeric) || numeric < min) fail(key + ' must be an integer ≥ ' + min);
                return numeric;
            };
            const addItem = kind => {
                const id = value('id', true);
                if (!/^(item|part)\.[a-z0-9_.]+$/.test(id)) fail('invalid template ID ' + id);
                if (items.has(id)) fail('duplicate template ID ' + id);
                const item = { id, name: value('name', true), sell: int('sell', false, 1) };
                const sourceId = value('sourceId');
                if (sourceId) {
                    if (!/^[0-9A-F]{2}$/.test(sourceId) || sourceIds.has(sourceId)) fail('invalid or duplicate equipment book ID '+sourceId);
                    sourceIds.add(sourceId);
                    item.sourceId = sourceId;
                }
                if (value('hint')) item.hint = value('hint');
                if (choice('reusable',['true','false'])==='true') item.reusable = true;
                items.set(id, { kind, item });
                return item;
            };
            const supply = (id, effects) => {
                const useId = value('useId', true);
                if (!/^[a-z][a-z0-9_]*$/.test(useId) || supplyKeys.has(useId)) fail('invalid or duplicate useId ' + useId);
                supplyKeys.add(useId);
                const exploration = choice('exploration', scopes);
                const battle = choice('battle', scopes.filter(scope => scope !== 'nearVehicle'));
                if (!exploration && !battle) fail('a usable supply needs an exploration or battle scope');
                const effect = choice('effect', effects, true);
                if (!personalEffects.includes(effect) && (exploration === 'any' || battle === 'any'))
                    fail(id + ' requires a vehicle scope');
                const amount = int('amount', true, 1);
                if (effect === 'revivePerson' && amount > 100) fail('revival HP percentage exceeds 100');
                if (['rally','smoke','stimulant'].includes(effect) && (exploration || battle !== 'any' || amount > 90))
                    fail('battle support requires a single personal target and a percentage up to 90');
                if ((effect === 'cureParalysis' || effect === 'extinguish') && (exploration || battle !== 'any' || amount !== 1))
                    fail('condition cures are battle-only');
                if (effect==='extinguishVehicle' && (exploration || battle!=='driving' || amount!==1))
                    fail('vehicle fire suppression requires one battle use while driving');
                return { useId, effect, amount, exploration, battle };
            };
            return parse({ value, int, choice, fail, addItem, supply });
        });
    }

    const vehicleEquipment = rows('vehicle-equipment.tsv', [...core, 'slot', 'kg', 'attack', 'defense', 'capacity', 'ammo', 'ammoCapacity',
        'spWeightKg', 'upgradeWeightKg', 'upgradeDefense', 'sell', 'shellCapacity', 'openableMounts','sourceId','target'],
    ({ value, choice, int, fail, addItem }) => {
        const item = addItem('vehicleEquipment');
        const slot = choice('slot', vehicleSlots, true);
        if (slot === 'mainGun' && item.sourceId) item.cannonEffectId = mainCannonEffectForSource(item.sourceId);
        const weapon = ['mainGun', 'secondaryGun', 'special'].includes(slot);
        const ammo = choice('ammo', ['main', 'special', 'none'], weapon);
        const allowedAmmo = { mainGun: 'main', secondaryGun: 'none', special: 'special' }[slot];
        if (ammo !== allowedAmmo) fail('invalid ammunition for ' + slot);
        const openableMounts = value('openableMounts')?.split('|');
        if (openableMounts?.some(mount => !['mainGun', 'secondaryGun', 'special'].includes(mount)) ||
            openableMounts && new Set(openableMounts).size !== openableMounts.length) fail('invalid chassis mounts');
        const spWeightKg = int('spWeightKg', slot === 'chassis', 1);
        if (slot === 'chassis' && spWeightKg !== 10) fail('each armor tile weighs 10 kg');
        const fields = {
            attack: int('attack', weapon), defense: int('defense', slot === 'chassis' || slot === 'control'),
            capacity: int('capacity', slot === 'engine', 1), ammoCapacity: int('ammoCapacity', ammo === 'main', 1),
            spWeightKg, upgradeWeightKg: int('upgradeWeightKg', slot === 'chassis'),
            upgradeDefense: int('upgradeDefense', slot === 'chassis'),
            shellCapacity: int('shellCapacity'), openableMounts,
        };
        if (!weapon && value('attack') || slot !== 'engine' && value('capacity') || (!ammo || ammo === 'none') && value('ammoCapacity'))
            fail('inapplicable weapon or engine field');
        if (slot !== 'chassis' && ['spWeightKg', 'upgradeWeightKg', 'upgradeDefense', 'shellCapacity', 'openableMounts'].some(key => value(key)))
            fail('chassis fields require the chassis slot');
        const target = choice('target', ['single','group','all']);
        if (target && !weapon) fail('target requires a weapon');
        return Object.assign(item, { slot, kg: int('kg', true), ammo, target, ...fields });
    });
    const vehicleSupplies = rows('vehicle-supplies.tsv', [...core, 'sell', ...use, ...toolFields], ({ addItem, supply, value }) => {
        const item = addItem('vehicleSupply');
        return use.some(field => value(field)) ? Object.assign(item, supply(item.id, ['restoreSp', 'restoreMainAmmo', 'cleanseVehicle','restoreHp','extinguishVehicle'])) : item;
    });
    const personalEquipment = rows('personal-equipment.tsv', [...core, 'slot', 'attack', 'defense', 'defaultEquipment', 'sell', 'target','sourceId','roles'],
    ({ value, choice, int, fail, addItem }) => {
        const item = addItem('personalEquipment');
        const slot = choice('slot', ['weapon', 'armor', 'head', 'arms', 'legs', 'protector'], true);
        const defaultEquipment = choice('defaultEquipment', ['true', 'false']) === 'true';
        if (defaultEquipment && item.sell !== undefined) fail('base equipment cannot be sold');
        const target = choice('target', ['single', 'group','all']);
        const roles = value('roles')?.split('、');
        if (roles?.some(role=>!['驾驶员','机械师','格斗家'].includes(role))) fail('invalid equipment role');
        if (target && slot !== 'weapon') fail('target requires a personal weapon');
        return Object.assign(item, { slot, roles, attack: int('attack', slot === 'weapon'), defense: int('defense', slot !== 'weapon'),
            ...(defaultEquipment ? { defaultEquipment } : {}), ...(target ? { target } : {}) });
    });
    for (const slot of ['weapon', 'armor']) {
        if (personalEquipment.filter(item => item.slot === slot && item.defaultEquipment).length !== 1)
            throw new Error('personal-equipment.tsv: expected one default equipment row for ' + slot);
    }
    const shellIds = new Set();
    const specialShells = rows('special-shells.tsv', [...core, 'target', 'powerPercent', 'effect', 'effectiveAgainst', 'effectValue', 'detail'], ({ value, choice, int, fail }) => {
        const id = value('id', true);
        if (!/^shell\.[a-z0-9_]+$/.test(id) || shellIds.has(id)) fail('invalid or duplicate shell ID ' + id);
        shellIds.add(id);
        const powerPercent = int('powerPercent', true, 1);
        if (powerPercent > 200) fail('powerPercent must be ≤ 200');
        const effect = choice('effect', ['disrupt', 'sedate', 'pierce']);
        const specialized = effect === 'sedate' || effect === 'pierce';
        const effectiveAgainst = choice('effectiveAgainst', ['organic', 'mechanical'], specialized);
        const effectValue = int('effectValue', specialized, 1);
        if (effect === 'sedate' && effectValue > 3) fail('sedate effectValue must be ≤ 3 skipped actions');
        if (effect === 'pierce' && effectValue > 100) fail('pierce effectValue must be ≤ 100% defense ignored');
        if (!specialized && (effectiveAgainst || effectValue !== undefined)) fail('effectiveAgainst and effectValue require a specialized shell');
        return { id, name: value('name', true), target: choice('target', ['single', 'group'], true), powerPercent,
            effect, effectiveAgainst, effectValue, detail: value('detail', true) };
    });
    const personalItems = rows('personal-items.tsv', [...core, 'category', 'sell', ...use, ...toolFields], ({ value, choice, fail, addItem, supply }) => {
        const item = addItem('personalItem');
        const category = choice('category', ['consumable', 'material', 'quest'], true);
        if (category !== 'consumable' && use.some(key => value(key))) fail('only consumables can define an effect');
        if (category === 'quest' && item.sell !== undefined) fail('quest items cannot be sold');
        return Object.assign(item, { category }, category === 'consumable' ? supply(item.id, personalEffects) : {});
    });
    const shops = rows('shops.tsv', ['shopId', 'offerId', 'operation', 'itemId', 'label', 'detail', 'price', 'limit', 'priceStep',
        'wearPerUnit', 'stock', 'stockKey', 'unlockFlag', 'sellKinds', 'scope', 'ordersAfter'], ({ value, choice, int, fail }) => {
        const shopId = value('shopId', true), offerId = value('offerId', true);
        if (maps && !mapObjects.has(shopId)) fail('unknown shop object ' + shopId);
        const markets = ['rust-river', 'pine', 'dune', 'other'];
        const southernMarkets = {port:'r07_port', clinic:'r08_clinic', salt:'r09_salt', bridge:'r10_bridge', wind:'r10_wind', falls:'r11_falls', tower:'r11_tower', coal:'r12_town', gravel:'r13_pass', yard:'r13_yard'};
        const scope = choice('scope', [...markets, ...Object.keys(southernMarkets)]);
        const southernMapId = southernMarkets[scope];
        // Southern counters carry only their own scoped offers.
        const activeMarkets = southernMapId ? [scope]
            : markets.filter(m => !scope || m === scope || scope === 'other' && m !== 'rust-river');
        if (southernMapId && maps && !maps[southernMapId]?.objects.some(o => o.id === shopId && o.kind === 'facility'))
            fail('southern offer must reference its local counter');
        for (const market of activeMarkets) {
            const key = shopId + '/' + offerId + '/' + market;
            if (offers.has(key)) fail('duplicate shop offer ' + key);
            offers.add(key);
        }
        const operation = choice('operation', ['buy', 'refill', 'armor', 'ammo', 'specialShell', 'specialAmmo', 'upgrade', 'repair', 'tow', 'sell'], true);
        const buy = operation === 'buy', sell = operation === 'sell';
        const shell = operation === 'specialShell';
        const itemId = value('itemId', buy || shell);
        if (buy && (!items.has(itemId) || items.get(itemId).item.defaultEquipment || items.get(itemId).item.category === 'quest'))
            fail('unknown or untradeable item ' + itemId);
        if (shell && !shellIds.has(itemId)) fail('unknown special shell ' + itemId);
        if (!buy && !shell && itemId) fail('only buy or specialShell offers can reference an item');
        const stock = int('stock', false, 1), stockKey = value('stockKey', stock !== undefined);
        if (stockKey && (!buy || stock === undefined || stockKeys.has(stockKey))) fail('invalid or duplicate stock key ' + stockKey);
        if (stockKey) stockKeys.add(stockKey);
        const refill = operation === 'refill';
        if (refill && (value('price') || value('limit'))) fail('refill uses the shop’s unit prices and available capacity');
        const price = operation === 'armor' ? Number(value('price', true)) : int('price', !sell && !refill, buy || shell ? 1 : 0);
        if (operation === 'armor' && price !== 0.1) fail('each armor tile costs 0.1 G');
        const limit = int('limit', ['ammo', 'specialShell', 'specialAmmo', 'upgrade'].includes(operation), 1);
        const priceStep = int('priceStep', operation === 'upgrade');
        const wearPerUnit = int('wearPerUnit', operation === 'repair' && price > 0, 1);
        const unlockFlag = value('unlockFlag');
        if (unlockFlag && !/^[A-Z][A-Z0-9_]*$/.test(unlockFlag)) fail('invalid unlock flag ' + unlockFlag);
        const ordersAfter = int('ordersAfter');
        if (ordersAfter !== undefined) {
            const product = items.get(itemId);
            const personal = product?.kind === 'personalEquipment';
            const counter = personal ? 'equipment' : scope === 'rust-river' ? 'vehicle-equipment' : 'vehicle';
            if (!buy || !product?.item.slot || product.item.slot==='chassis' || !scope || scope==='other' || southernMapId ||
                shopId!=='facility.r01.'+counter || offerId!=='order:'+itemId || stockKey ||
                (unlockFlag && unlockFlag !== 'WINDLOCK_KEEPER_CLEAR') ||
                ordersAfter > 17 || product.item.sell !== Math.floor(price/2))
                fail('invalid equipment order, town, claim count or resale price');
        } else if (offerId.startsWith('order:')) fail('equipment orders require ordersAfter');
        const sellKinds = value('sellKinds', sell);
        if (sellKinds && (!sell || sellKinds.split('|').some(kind => !kinds.includes(kind)))) fail('invalid sellKinds');
        if (southernMapId) {
            const category = shopId === 'facility.r01.equipment' ? 'personalEquipment' : 'vehicleEquipment';
            const buyingEquipment = buy && items.get(itemId)?.kind === category &&
                offerId === 'buy:' + itemId && price >= (items.get(itemId).item.sell ?? 0);
            const spareLens = scope==='wind' && category==='personalEquipment' && buy &&
                ['item.fc.b9','item.fc.bc'].includes(itemId) && offerId==='buy:'+itemId &&
                stock===1 && !!stockKey && unlockFlag==='WIND_STATION';
            const climateItem = {clinic:'item.fc.d6',tower:'item.fc.d4',coal:'item.fc.d5',gravel:'item.fc.d3'}[scope];
            const localSupply = buy && offerId==='buy:'+itemId && (category==='vehicleEquipment'
                ? itemId===climateItem && items.get(itemId).kind==='vehicleSupply' && items.get(itemId).item.sell===Math.floor(price/2)
                : scope==='coal' && itemId==='item.fc.9e' && items.get(itemId).kind==='personalItem' && price>=items.get(itemId).item.sell);
            const passStock = scope==='gravel' && category==='personalEquipment' && buy && offerId==='buy:'+itemId &&
                (itemId==='item.fc.a2' && price>=(items.get(itemId).item.sell ?? 0) ||
                 itemId==='item.fc.bb' && stock===1 && stockKey==='gravel.bb');
            const bore = (scope==='gravel' || scope==='yard') && category==='vehicleEquipment' && shell &&
                offerId==='shell:bore' && itemId==='shell.bore' && limit===1;
            const sellingEquipment = sell && offerId === 'sell' && (sellKinds === category ||
                category==='personalEquipment' && sellKinds==='personalEquipment|personalItem' ||
                climateItem && category==='vehicleEquipment' && sellKinds==='vehicleEquipment|vehicleSupply');
            const supplyingVehicle = category === 'vehicleEquipment' && (['refill','armor','ammo','repair'].includes(operation) ||
                (operation==='specialAmmo' && offerId==='special-ammo' && limit===1 && price>0));
            if (!['facility.r01.equipment','facility.r01.vehicle-equipment'].includes(shopId) ||
                !(buyingEquipment || spareLens || localSupply || passStock || bore || sellingEquipment || supplyingVehicle)) fail('invalid southern equipment or service offer');
        }
        if (shopId.startsWith('camp.')) {
            const camp = /^camp\.(south|lake|west|ferry|oasis)\.trader$/.exec(shopId)?.[1];
            if (!camp || (maps && !maps['r01_camp_' + camp]?.objects.some(o => o.id === shopId && o.kind === 'facility')))
                fail('camp shop must reference its matching facility');
            const kind = /^(weapons|items):/.exec(offerId)?.[1];
            const weapons = kind === 'weapons';
            const category = weapons ? 'personalEquipment' : 'personalItem';
            const product = items.get(itemId);
            if (!kind || scope || (buy && (offerId !== kind + ':' + itemId || product?.kind !== category ||
                (weapons && product?.item.slot !== 'weapon') || price < (product?.item.sell ?? 0))) ||
                (sell && (offerId !== kind + ':sell' || sellKinds !== category)) || (!buy && !sell))
                fail('invalid camp offer category, operation, or price');
        }
        return { shopId, offerId, operation, itemId, label: value('label', !buy && !sell && !shell), detail: value('detail'),
            price, limit, priceStep, wearPerUnit, stock, stockKey, unlockFlag, sellKinds, scope, ordersAfter };
    });
    const pairs = new Set(), weapons = new Set();
    const lensRecipes = rows('lens-workshop.tsv', ['left','right','weapon','price'], ({ value, int, fail }) => {
        const left = value('left',true), right = value('right',true), weapon = value('weapon',true);
        const lenses = [left,right], pair = lenses.slice().sort().join('/');
        if (left === right || pairs.has(pair) || !lenses.every(id=>['B9','BA','BB','BC'].includes(items.get(id)?.item.sourceId)))
            fail('invalid or duplicate lens pair');
        const output = items.get(weapon)?.item;
        if (weapons.has(weapon) || output?.slot !== 'weapon' || !/^2[3-8]$/.test(output.sourceId))
            fail('invalid or duplicate laser weapon');
        pairs.add(pair); weapons.add(weapon);
        return {left,right,weapon,price:int('price',true,1)};
    });
    if (pairs.size!==6) throw Error('lens-workshop.tsv: expected all six pairs');
    return { vehicleEquipment, vehicleSupplies, personalEquipment, personalItems, specialShells, shops, lensRecipes };
}

module.exports = { compileChapterItemTables, mainCannonEffectForSource };
