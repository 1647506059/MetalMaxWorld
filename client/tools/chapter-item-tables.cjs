const core = ['id', 'name'];
const use = ['useId', 'effect', 'amount', 'exploration', 'battle'];
const kinds = ['vehicleEquipment', 'vehicleSupply', 'personalEquipment', 'personalItem'];
const scopes = ['any', 'nearVehicle', 'driving'];
const vehicleSlots = ['chassis', 'engine', 'control', 'mainGun', 'secondaryGun', 'special'];

function compileChapterItemTables({ readTable, maps }) {
    const items = new Map();
    const supplyKeys = new Set();
    const stockKeys = new Set();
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
                if (!['restoreHp', 'cleansePerson'].includes(effect) && (exploration === 'any' || battle === 'any'))
                    fail(id + ' requires a vehicle scope');
                return { useId, effect, amount: int('amount', true, 1), exploration, battle };
            };
            return parse({ value, int, choice, fail, addItem, supply });
        });
    }

    const vehicleEquipment = rows('vehicle-equipment.tsv', [...core, 'slot', 'kg', 'attack', 'defense', 'capacity', 'ammo', 'ammoCapacity',
        'spWeightKg', 'upgradeWeightKg', 'upgradeDefense', 'sell', 'shellCapacity', 'openableMounts'],
    ({ value, choice, int, fail, addItem }) => {
        const item = addItem('vehicleEquipment');
        const slot = choice('slot', vehicleSlots, true);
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
        return Object.assign(item, { slot, kg: int('kg', true), ammo, ...fields });
    });
    const vehicleSupplies = rows('vehicle-supplies.tsv', [...core, 'sell', ...use], ({ addItem, supply, value }) => {
        const item = addItem('vehicleSupply');
        return use.some(field => value(field)) ? Object.assign(item, supply(item.id, ['restoreSp', 'restoreMainAmmo', 'cleanseVehicle'])) : item;
    });
    const personalEquipment = rows('personal-equipment.tsv', [...core, 'slot', 'attack', 'defense', 'defaultEquipment', 'sell', 'target'],
    ({ choice, int, fail, addItem }) => {
        const item = addItem('personalEquipment');
        const slot = choice('slot', ['weapon', 'armor', 'head', 'arms', 'legs', 'protector'], true);
        const defaultEquipment = choice('defaultEquipment', ['true', 'false']) === 'true';
        if (defaultEquipment && item.sell !== undefined) fail('base equipment cannot be sold');
        const target = choice('target', ['single', 'group']);
        if (target && slot !== 'weapon') fail('target requires a personal weapon');
        return Object.assign(item, { slot, attack: int('attack', slot === 'weapon'), defense: int('defense', slot !== 'weapon'),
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
    const personalItems = rows('personal-items.tsv', [...core, 'category', 'sell', ...use], ({ value, choice, fail, addItem, supply }) => {
        const item = addItem('personalItem');
        const category = choice('category', ['consumable', 'material', 'quest'], true);
        if (category !== 'consumable' && use.some(key => value(key))) fail('only consumables can define an effect');
        if (category === 'quest' && item.sell !== undefined) fail('quest items cannot be sold');
        return Object.assign(item, { category }, category === 'consumable' ? supply(item.id, ['restoreHp', 'cleansePerson']) : {});
    });
    const shops = rows('shops.tsv', ['shopId', 'offerId', 'operation', 'itemId', 'label', 'detail', 'price', 'limit', 'priceStep',
        'wearPerUnit', 'stock', 'stockKey', 'unlockFlag', 'sellKinds', 'scope'], ({ value, choice, int, fail }) => {
        const shopId = value('shopId', true), offerId = value('offerId', true);
        if (maps && !mapObjects.has(shopId)) fail('unknown shop object ' + shopId);
        const scope = choice('scope', ['rust-river', 'other']);
        for (const market of scope ? [scope] : ['rust-river', 'other']) {
            const key = shopId + '/' + offerId + '/' + market;
            if (offers.has(key)) fail('duplicate shop offer ' + key);
            offers.add(key);
        }
        const operation = choice('operation', ['buy', 'armor', 'ammo', 'specialShell', 'specialAmmo', 'upgrade', 'repair', 'tow', 'sell'], true);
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
        const price = operation === 'armor' ? Number(value('price', true)) : int('price', !sell, buy || shell ? 1 : 0);
        if (operation === 'armor' && price !== 0.1) fail('each armor tile costs 0.1 G');
        const limit = int('limit', ['ammo', 'specialShell', 'specialAmmo', 'upgrade'].includes(operation), 1);
        const priceStep = int('priceStep', operation === 'upgrade');
        const wearPerUnit = int('wearPerUnit', operation === 'repair' && price > 0, 1);
        const unlockFlag = value('unlockFlag');
        if (unlockFlag && !/^[A-Z][A-Z0-9_]*$/.test(unlockFlag)) fail('invalid unlock flag ' + unlockFlag);
        const sellKinds = value('sellKinds', sell);
        if (sellKinds && (!sell || sellKinds.split('|').some(kind => !kinds.includes(kind)))) fail('invalid sellKinds');
        return { shopId, offerId, operation, itemId, label: value('label', !buy && !sell && !shell), detail: value('detail'),
            price, limit, priceStep, wearPerUnit, stock, stockKey, unlockFlag, sellKinds, scope };
    });
    return { vehicleEquipment, vehicleSupplies, personalEquipment, personalItems, specialShells, shops };
}

module.exports = { compileChapterItemTables };
