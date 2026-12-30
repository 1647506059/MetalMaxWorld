const { compilePartyMembers } = require('./chapter-party-tables.cjs');
const { compileWorkshopServices, compileGarageVehicles, compileGarageStock } = require('./chapter-workshop-tables.cjs');
const { compileTownServices } = require('./chapter-town-tables.cjs');

const loadoutColumns = ['vehicleName', 'labHp', 'surfaceHp', 'maxHp', 'level', 'drivingTalent', 'footTalent',
    'chassis', 'engine', 'control', 'mainGun', 'secondaryGun', 'special', 'sp', 'ammo'];
const rewardColumns = ['sourceId', 'itemId', 'quantity', 'instanceId', 'weight'];
const starterSources = ['start.surface', 'start.encounters'];
const h07 = 'event.r01.h07';
const battle = 'battle.normal';
const builtInGrants = ['chapter.r01.evidence', 'field.salvage', 'field.foot-cache'];

function integer(value, field, where, minimum = 0) {
    const number = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum)
        throw Error(`${where}: ${field} must be an integer >= ${minimum}`);
    return number;
}

function compileLoadout(readTable, vehicleEquipment) {
    const filename = 'starting-loadout.tsv';
    const rows = readTable(filename, loadoutColumns);
    if (rows.length !== 1) throw Error(`${filename}: expected one starting loadout`);
    const row = rows[0], where = `${filename}:${readTable.lineNumber(row)}`;
    const parts = new Map(vehicleEquipment.map(item => [item.id, item]));
    function equipment(slot, optional = false) {
        const id = row[slot];
        if (optional && !id) return null;
        const part = parts.get(id);
        if (!part || part.slot !== slot) throw Error(`${where}: ${id || '(empty)'} is not a ${slot} part`);
        return part;
    }
    const chassis = equipment('chassis'), engine = equipment('engine'), control = equipment('control');
    const mainGun = equipment('mainGun'), secondaryGun = equipment('secondaryGun', true), special = equipment('special', true);
    const emptyKg = [chassis, engine, control, mainGun, secondaryGun, special].reduce((total, part) => total + (part?.kg || 0), 0);
    const maxSp = Math.floor((engine.capacity - emptyKg) / chassis.spWeightKg);
    const sp = integer(row.sp, 'sp', where), ammo = integer(row.ammo, 'ammo', where);
    const maxHp = integer(row.maxHp, 'maxHp', where, 1);
    const labHp = integer(row.labHp, 'labHp', where, 1), hp = integer(row.surfaceHp, 'surfaceHp', where, 1);
    if (!row.vehicleName.trim() || Array.from(row.vehicleName).length > 8) throw Error(`${where}: vehicleName must have 1–8 characters`);
    if (!Number.isSafeInteger(maxSp) || maxSp < 1 || sp > maxSp || ammo > mainGun.ammoCapacity)
        throw Error(`${where}: starting loadout exceeds armor, ammunition or engine capacity`);
    if (labHp > maxHp || hp > maxHp) throw Error(`${where}: starting HP exceeds maxHp`);
    return {
        vehicleName: row.vehicleName, labHp,
        actor: { hp, maxHp, level: integer(row.level, 'level', where, 1),
            drivingTalent: integer(row.drivingTalent, 'drivingTalent', where),
            footTalent: integer(row.footTalent, 'footTalent', where) },
        vehicle: { sp, maxSp, mainGun: mainGun.id, secondaryGun: secondaryGun?.id ?? null,
            special: special?.id ?? null, chassis: chassis.id, engine: engine.id, control: control.id, ammo,
            mountSlots: ['mainGun', 'secondaryGun', ...(special ? ['special'] : [])] },
    };
}

function compileRewards(readTable, maps, items) {
    const filename = 'rewards.tsv';
    const templates = new Map([
        ...items.vehicleEquipment, ...items.vehicleSupplies, ...items.personalEquipment, ...items.personalItems,
    ].map(item => [item.id, item]));
    const objects = Object.values(maps).flatMap(map => map.objects);
    const grantObjects = new Set(objects.filter(object => object.id.startsWith('chapter.r01.') && object.flag).map(object => object.id));
    const grants = {};
    const startingItems = Object.fromEntries(starterSources.map(source => [source, []]));
    const fixed = [];
    const drops = [];
    const enemySalvage = {};
    const instanceIds = new Set();
    for (const row of readTable(filename, rewardColumns)) {
        const where = `${filename}:${readTable.lineNumber(row)}`;
        const { sourceId, itemId, instanceId } = row;
        const salvage = sourceId === 'battle.salvage';
        const isRoll = sourceId === battle || salvage;
        const quantity = integer(row.quantity, 'quantity', where, itemId ? 1 : 0);
        if (itemId ? !templates.has(itemId) : !isRoll || quantity !== 0) throw Error(`${where}: invalid item ${itemId || '(empty)'}`);
        if (quantity > 999) throw Error(`${where}: quantity exceeds 999`);
        if (sourceId.startsWith('salvage.')) {
            const id = sourceId.slice('salvage.'.length);
            const item = items.personalItems.find(entry => entry.id === itemId);
            if (!/^[a-z][a-z0-9_]*$/.test(id) || id in enemySalvage || quantity !== 1 || instanceId || row.weight
                || !item || item.category === 'quest' || !item.sell || item.reusable)
                throw Error(`${where}: expected one saleable, non-reusable personal item per enemy for ${sourceId}`);
            enemySalvage[id] = itemId;
            continue;
        }
        if (isRoll) {
            if (salvage && (!itemId || drops.some(drop=>drop.salvage))) throw Error(`${where}: expected one salvage slot with a fallback item`);
            if (quantity > 1 || instanceId) throw Error(`${where}: random loot can award one item per battle`);
            drops.push({ templateId: itemId || null, ...(salvage && {salvage:true}), weight: integer(row.weight, 'weight', where, 1) });
            continue;
        }
        if (row.weight) throw Error(`${where}: weight is only used for random loot`);
        if (sourceId === h07 || starterSources.includes(sourceId)) {
            if (!/^[\w.\-]+(?:\{index\})?$/.test(instanceId) || (quantity > 1 && !instanceId.includes('{index}')))
                throw Error(`${where}: provide a unique instanceId or use {index} for multiple copies`);
            const target = sourceId === h07 ? fixed : startingItems[sourceId];
            for (let index = 0; index < quantity; index++) {
                const id = instanceId.replace('{index}', String(index));
                if (instanceIds.has(id)) throw Error(`${where}: duplicate instanceId ${id}`);
                instanceIds.add(id);
                target.push({ templateId: itemId, instanceId: id });
            }
            continue;
        }
        if (!grantObjects.has(sourceId) && !builtInGrants.includes(sourceId))
            throw Error(`${where}: unknown one-time reward source ${sourceId}`);
        if (instanceId) throw Error(`${where}: map and investigation instances use the source object ID`);
        grants[sourceId] ??= [];
        for (let index = 0; index < quantity; index++) grants[sourceId].push(itemId);
    }
    if (!objects.some(object => object.id === h07) || fixed.length !== 1 || templates.get(fixed[0].templateId)?.slot !== 'secondaryGun')
        throw Error(`${filename}: H-07 requires exactly one fixed secondary gun`);
    const pickupGrants = objects.filter(object => object.pickup && !object.grantItems?.length).map(object => object.id);
    for (const source of [...builtInGrants, ...pickupGrants]) {
        if (!grants[source]) throw Error(`${filename}: missing reward source ${source}`);
    }
    const totalWeight = drops.reduce((sum, drop) => sum + drop.weight, 0);
    if (!totalWeight || !Number.isSafeInteger(totalWeight)) throw Error(`${filename}: invalid random loot weight total`);
    let accumulated = 0;
    if (Object.keys(enemySalvage).length && !drops.some(drop=>drop.salvage)) throw Error(filename+': missing battle.salvage');
    const battleLoot = drops.map(({ weight, ...drop }) => ({ ...drop, until: (accumulated += weight) / totalWeight }));
    return { grants, startingItems, h07Reward: fixed[0], battleLoot, enemySalvage };
}

function compileChapterProgress({ readTable, maps, items }) {
    const startingLoadout = compileLoadout(readTable, items.vehicleEquipment);
    return {
        startingLoadout,
        ...compileRewards(readTable, maps, items),
        partyMembers: compilePartyMembers({ readTable, maps }),
        workshopServices: compileWorkshopServices({ readTable, maps }),
        garageStock: compileGarageStock({readTable,items,maps}),
        garageVehicles: compileGarageVehicles({ readTable, items, startingLoadout }),
        townServices: compileTownServices({ readTable, maps, items }),
    };
}

module.exports = { compileChapterProgress };
