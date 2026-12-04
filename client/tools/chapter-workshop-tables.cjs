const filename = 'workshop-services.tsv';
const serviceActions = ['purchase', 'rent', 'return', 'engine', 'shellRack', 'mount'];

function nonnegativeInteger(value, field, where) {
    const number = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(number))
        throw Error(`${where}: ${field} must be a nonnegative integer`);
    return number;
}

function compileWorkshopServices({ readTable, maps }) {
    const hasWorkshop = Object.values(maps).some(map => maps[map.parentTownId || map.id]?.spawns.garage
        && map.objects.some(object => object.id === 'facility.r01.vehicle'));
    if (!hasWorkshop) throw Error(`${filename}: missing workshop counter with a town garage`);

    const services = new Map();
    for (const row of readTable(filename, ['action', 'price'])) {
        const where = `${filename}:${readTable.lineNumber(row)}`;
        const { action, price } = row;
        if (!serviceActions.includes(action)) throw Error(`${where}: unknown workshop action ${action}`);
        if (services.has(action)) throw Error(`${where}: duplicate workshop action ${action}`);
        services.set(action, { price: nonnegativeInteger(price, 'price', where) });
    }
    const missing = serviceActions.filter(action => !services.has(action));
    if (missing.length) throw Error(`${filename}: missing workshop actions ${missing.join(', ')}`);
    return Object.fromEntries(serviceActions.map(action => [action, services.get(action)]));
}

function compileGarageVehicles({ readTable, items, startingLoadout }) {
    const source = 'garage-vehicles.tsv', actions = ['purchase', 'rent'];
    const parts = new Map(items.vehicleEquipment.map(part => [part.id, part]));
    const { chassis, control, mainGun } = startingLoadout.vehicle;
    const baseWeight = parts.get(chassis).kg + parts.get(control).kg + parts.get(mainGun).kg;
    const { baseArmorSp, spWeightKg } = parts.get(chassis);
    const vehicles = new Map();
    for (const row of readTable(source, ['action', 'name', 'engine', 'secondaryGun', 'sp', 'ammo'])) {
        const where = `${source}:${readTable.lineNumber(row)}`;
        if (!actions.includes(row.action)) throw Error(`${where}: unknown garage vehicle action ${row.action}`);
        if (vehicles.has(row.action)) throw Error(`${where}: duplicate garage vehicle action ${row.action}`);
        const name = row.name.trim();
        if (!name || Array.from(name).length > 8 || /[\u0000-\u001f\u007f]/.test(name))
            throw Error(`${where}: name must have 1–8 printable characters`);
        const engine = parts.get(row.engine);
        if (engine?.slot !== 'engine') throw Error(`${where}: ${row.engine || '(empty)'} is not an engine`);
        const secondary = parts.get(row.secondaryGun);
        if (row.secondaryGun && secondary?.slot !== 'secondaryGun')
            throw Error(`${where}: ${row.secondaryGun} is not a secondaryGun`);
        const sp = nonnegativeInteger(row.sp, 'sp', where), ammo = nonnegativeInteger(row.ammo, 'ammo', where);
        const maxSp = Math.min(baseArmorSp, Math.floor((engine.capacity - baseWeight - (secondary?.kg ?? 0)) / spWeightKg));
        if (maxSp < 1 || sp > maxSp || ammo > parts.get(mainGun).ammoCapacity)
            throw Error(`${where}: garage vehicle exceeds armor, ammunition or engine capacity`);
        vehicles.set(row.action, { name, engine: engine.id, secondaryGun: secondary?.id ?? null, sp, ammo });
    }
    const missing = actions.filter(action => !vehicles.has(action));
    if (missing.length) throw Error(`${source}: missing garage vehicle actions ${missing.join(', ')}`);
    return Object.fromEntries(actions.map(action => [action, vehicles.get(action)]));
}

function compileGarageStock({readTable, items}) {
    const file = 'garage-stock.tsv';
    const columns = ['id','name','price','unlockFlag','detail','chassis','engine','control','mainGun','secondaryGun','special','sp','ammo'];
    const parts = new Map(items.vehicleEquipment.map(part=>[part.id,part]));
    const seen = new Set(['vehicle.workshop.ranger','vehicle.workshop.loaner']);
    return readTable(file,columns).map(row=>{
        const where = file+':'+readTable.lineNumber(row);
        const {id,name,unlockFlag,detail} = row;
        if (!/^vehicle\.workshop\.[a-z][a-z0-9_]*$/.test(id) || seen.has(id)) throw Error(where+': invalid or duplicate vehicle ID '+id);
        seen.add(id);
        if (!name.trim() || Array.from(name).length>8 || !detail.trim()) throw Error(where+': vehicle name and detail required');
        if (!/^[A-Z][A-Z0-9_]*$/.test(unlockFlag)) throw Error(where+': invalid unlockFlag '+unlockFlag);
        const part = (slot,optional=false) => {
            if (optional && !row[slot]) return null;
            const item = parts.get(row[slot]);
            if (!item || item.slot!==slot || item.id==='item.r01.20mm') throw Error(where+': invalid '+slot+' part '+row[slot]);
            return item;
        };
        const chassis=part('chassis'), engine=part('engine'), control=part('control'), mainGun=part('mainGun');
        const secondaryGun=part('secondaryGun',true), special=part('special',true);
        const mass = [chassis,engine,control,mainGun,secondaryGun,special].reduce((kg,p)=>kg+(p?.kg??0),0);
        const maxSp = Math.min(chassis.baseArmorSp,Math.floor((engine.capacity-mass)/chassis.spWeightKg));
        const sp=nonnegativeInteger(row.sp,'sp',where), ammo=nonnegativeInteger(row.ammo,'ammo',where);
        if (maxSp<1 || sp>maxSp || ammo>mainGun.ammoCapacity) throw Error(where+': vehicle exceeds armor, ammunition or engine capacity');
        return {id,name,unlockFlag,detail,price:nonnegativeInteger(row.price,'price',where),
            vehicle:{name,sp,maxSp,ammo,chassis:chassis.id,engine:engine.id,control:control.id,mainGun:mainGun.id,
                secondaryGun:secondaryGun?.id??null,special:special?.id??null,partDamage:{},mountSlots:special ? ['secondaryGun','special'] : ['secondaryGun']}};
    });
}

module.exports = { compileWorkshopServices, compileGarageVehicles, compileGarageStock };
