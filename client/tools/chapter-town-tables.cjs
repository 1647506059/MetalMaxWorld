const columns = ['service', 'mapId', 'objectId', 'requiresFlag', 'price', 'limit',
    'itemId', 'prizeItemId', 'prizeChancePercent', 'fullBagRefund', 'productId', 'label', 'flag'];

const fieldsByService = {
    storage: ['limit'],
    drink: ['price'],
    buyFurniture: ['price', 'productId', 'label'],
    furniture: ['price', 'productId', 'label', 'flag'],
    lodging: ['price'],
    donate: ['price', 'limit'],
    vending: ['price', 'itemId', 'prizeItemId', 'prizeChancePercent', 'fullBagRefund'],
    retire: [],
};

function compileTownServices({ readTable, maps, items }) {
    const file = 'town-services.tsv';
    const supplies = new Set(items.personalItems.filter(item => item.category === 'consumable').map(item => item.id));
    const entries = new Map();
    const furniture = [], lodging = [];
    const productIds = new Set(), furnitureFlags = new Set(), lodgingSites = new Set();
    for (const row of readTable(file, columns)) {
        const { service, mapId, objectId, requiresFlag } = row;
        const fail = message => { throw Error(file + ':' + readTable.lineNumber(row) + ': ' + message); };
        if (!Object.prototype.hasOwnProperty.call(fieldsByService, service)) fail('unknown service ' + service);
        if (entries.has(service)) fail('duplicate service ' + service);
        const facility = maps[mapId]?.objects.find(object => object.id === objectId && object.kind === 'facility');
        if (!facility) fail('unknown facility ' + mapId + '/' + objectId);
        if (service === 'lodging' && (facility.fieldAction !== 'rest' || requiresFlag))
            fail('lodging must reference an always available rest facility');
        if (requiresFlag && !/^[A-Z][A-Z0-9_]*$/.test(requiresFlag)) fail('invalid requiresFlag ' + requiresFlag);

        const fields = fieldsByService[service];
        for (const key of columns.slice(4)) {
            if (row[key] && !fields.includes(key)) fail(key + ' does not apply to ' + service);
        }
        const entry = { mapId, objectId, ...(requiresFlag ? { requiresFlag } : {}) };
        for (const key of fields) {
            const value = row[key];
            if (key === 'productId') {
                if (!/^[a-z][a-z0-9-]*$/.test(value) || productIds.has(value)) fail('invalid or duplicate productId ' + value);
                productIds.add(value);
                entry.id = value;
                continue;
            }
            if (key === 'label') {
                if (!value) fail('missing product label');
                entry.label = value;
                continue;
            }
            if (key === 'flag') {
                if (!/^HOME_FURNITURE_[A-Z0-9_]+$/.test(value) || furnitureFlags.has(value)) fail('invalid or duplicate flag ' + value);
                furnitureFlags.add(value);
                entry.flag = value;
                continue;
            }
            if (key === 'itemId' || key === 'prizeItemId') {
                if (!supplies.has(value)) fail(key + ' must reference a personal consumable');
                entry[key] = value;
                continue;
            }
            const valueAsNumber = Number(value);
            const minimum = key === 'limit' || service === 'donate' && key === 'price' ? 1 : 0;
            if (!/^\d+$/.test(value) || !Number.isSafeInteger(valueAsNumber) || valueAsNumber < minimum)
                fail(key + ' must be an integer >= ' + minimum);
            entry[key] = valueAsNumber;
        }
        if (service === 'vending' && entry.prizeChancePercent > 100)
            fail('prizeChancePercent must be between 0 and 100');
        if (service === 'furniture') furniture.push(entry);
        else if (service === 'lodging') {
            const site = mapId + '/' + objectId;
            if (lodgingSites.has(site)) fail('duplicate lodging site ' + site);
            lodgingSites.add(site);
            lodging.push(entry);
        } else entries.set(service, entry);
    }
    if (!furniture.length || !lodging.length) throw Error(file + ': missing furniture or lodging rows');
    for (const service of Object.keys(fieldsByService)) {
        if (!['furniture', 'lodging'].includes(service) && !entries.has(service)) throw Error(file + ': missing service ' + service);
    }
    return { ...Object.fromEntries(entries), furniture, lodging };
}

module.exports = { compileTownServices };
