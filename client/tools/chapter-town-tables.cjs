const columns = ['service', 'mapId', 'objectId', 'requiresFlag', 'price', 'limit',
    'itemId', 'prizeItemId', 'prizeChancePercent', 'fullBagRefund'];

const fieldsByService = {
    storage: ['limit'],
    drink: ['price'],
    buyFurniture: ['price'],
    donate: ['price', 'limit'],
    vending: ['price', 'itemId', 'prizeItemId', 'prizeChancePercent', 'fullBagRefund'],
    retire: [],
};

function compileTownServices({ readTable, maps, items }) {
    const file = 'town-services.tsv';
    const supplies = new Set(items.personalItems.filter(item => item.category === 'consumable').map(item => item.id));
    const entries = new Map();
    for (const row of readTable(file, columns)) {
        const { service, mapId, objectId, requiresFlag } = row;
        const fail = message => { throw Error(file + ':' + readTable.lineNumber(row) + ': ' + message); };
        if (!Object.prototype.hasOwnProperty.call(fieldsByService, service)) fail('unknown service ' + service);
        if (entries.has(service)) fail('duplicate service ' + service);
        if (!maps[mapId]?.objects.some(object => object.id === objectId && object.kind === 'facility'))
            fail('unknown facility ' + mapId + '/' + objectId);
        if (requiresFlag && !/^[A-Z][A-Z0-9_]*$/.test(requiresFlag)) fail('invalid requiresFlag ' + requiresFlag);

        const fields = fieldsByService[service];
        for (const key of columns.slice(4)) {
            if (row[key] && !fields.includes(key)) fail(key + ' does not apply to ' + service);
        }
        const entry = { mapId, objectId, ...(requiresFlag ? { requiresFlag } : {}) };
        for (const key of fields) {
            const value = row[key];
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
        entries.set(service, entry);
    }
    for (const service of Object.keys(fieldsByService)) {
        if (!entries.has(service)) throw Error(file + ': missing service ' + service);
    }
    return Object.fromEntries(entries);
}

module.exports = { compileTownServices };
