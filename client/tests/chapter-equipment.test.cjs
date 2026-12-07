const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterActions, equipmentSummary } = require('../.logic-build/simulation/ChapterServices');
const { recovered20mm, recovered20mmInstance, personalAttack, personalDefense, vehicleLoad,
    driverDefense, vehicleAttack, vehicleAmmoCapacity, applyChassisDamage, tankDriveReady, mainGunReady } = require('../.logic-build/simulation/systems/VehicleSystem');
const shops = { car: 'facility.r01.vehicle', person: 'facility.r01.equipment', tools: 'facility.r01.tools',
    father: 'facility.r01.father', camp: 'npc.r01.merchant.shazhou' };
function fixture(change = () => {}) {
    const maps = {};
    for (const id of ['r01_world', 'r01_town']) maps[id] = {
        id, title: id, contentVersion: 'chapter.shop.test', sceneKey: id, width: 12, height: 12, tileSize: 32, vehicleFootprint: 2,
        walk: Array(144).fill(1), drive: Array(144).fill(1), encounterZones: [], portals: [],
        spawns: { from_factory: { x: 4, y: 4, facing: 'south' }, garage: { x: 6, y: 6, facing: 'north' } },
        objects: Object.values(shops).map(id => ({ id, label: id, kind: 'facility', x: 4, y: 4, width: 1, height: 1 })),
    };
    const snap = JSON.parse(JSON.stringify(new GameWorld(maps).snapshot()));
    const [hero, tank, inventory] = snap.ecs.entities.map(e => e.components);
    inventory.inventory.money = 1000;
    change(snap, hero, tank, inventory.inventory, maps);
    return { w: GameWorld.restore(maps, snap), maps };
}
const send = (w, cmd) => w.dispatch(w.snapshot().commandSequence + 1, cmd);
const buy = (w, objectId, offerId) => send(w, { type: 'Shop', objectId, offerId });
const parts = w => w.snapshot().ecs.entities.map(e => e.components);
function unchanged(w, cmd) {
    const before = w.snapshot();
    assert.equal(send(w, cmd).ok, false);
    assert.deepEqual(w.snapshot(), before);
}
test('dismounting uses the parked position, boarding accepts an adjacent cell, and ownership is required', () => {
    const { w, maps } = fixture((_, __, ___, ____, maps) => {
        // The driver can dismount in place even with a wall on the facing side.
        for (const x of [4, 5]) maps.r01_world.walk[6 * 12 + x] = 0;
    });
    const parked = parts(w)[1].position;
    assert.equal(send(w, { type: 'ChangeTravelMode', mode: 'walk' }).ok, true);
    assert.deepEqual(parts(w)[0].position, parked); assert.deepEqual(parts(w)[1].position, parked);
    assert.deepEqual(GameWorld.restore(maps, w.snapshot()).snapshot(), w.snapshot());
    send(w, { type: 'Move', direction: 'west' });
    send(w, { type: 'Move', direction: 'west' });
    unchanged(w, { type: 'ChangeTravelMode', mode: 'drive' });
    send(w, { type: 'Move', direction: 'east' });
    assert.equal(send(w, { type: 'ChangeTravelMode', mode: 'drive' }).ok, true);
    assert.deepEqual(parts(w)[0].position, parts(w)[1].position);
    assert.equal(parts(w)[1].position.x, parked.x); assert.equal(parts(w)[1].position.y, parked.y);
    const locked = fixture((s, hero) => { s.flags.R01_WAKE = true; hero.driver.mode = 'walk'; }).w;
    unchanged(locked, { type: 'ChangeTravelMode', mode: 'drive' });
});
test('the single 20mm instance goes from inventory to the tank and back without resetting armor or ammunition', () => {
    const { w, maps } = fixture((s, _, tank, bag) => {
        s.flags.R01_20MM_REWARD = true;
        bag.items.push({ templateId: recovered20mm, instanceId: recovered20mmInstance });
        tank.vehicle.sp = 9; tank.vehicle.ammo = 3;
    });
    const cmd = { type: 'Equipment', action: 'install20mm' };
    assert.equal(send(w, cmd).ok, true);
    let [, tank, { inventory }] = parts(w);
    assert.equal(tank.vehicle.secondaryGun, recovered20mm);
    assert.equal(tank.vehicle.sp, 9); assert.equal(tank.vehicle.ammo, 3);
    assert.equal(inventory.equippedIds.secondaryGun, recovered20mmInstance);
    assert.equal(inventory.items.some(i => i.templateId === recovered20mm), false);
    assert.equal(w.snapshot().flags.R01_20MM_EQUIP, true);
    unchanged(w, cmd);
    assert.deepEqual(GameWorld.restore(maps, w.snapshot()).snapshot(), w.snapshot());
    assert.equal(send(w, { type: 'Equipment', action: 'remove20mm' }).ok, true);
    inventory = parts(w)[2].inventory;
    assert.equal(inventory.items.find(i => i.templateId === recovered20mm).instanceId, recovered20mmInstance);
    assert.deepEqual(GameWorld.restore(maps, w.snapshot()).snapshot(), w.snapshot());
    assert.equal(send(w, { type: 'Equipment', action: 'name', name: '  铁豆  ' }).ok, true);
    assert.match(equipmentSummary(w.snapshot()), /铁豆/);
    unchanged(w, { type: 'Equipment', action: 'name', name: '123456789' });
});
test('people and vehicle parts change their actual combat stats, and overload rejects the entire swap', () => {
    const { w, maps } = fixture((s, _, tank, bag) => {
        tank.vehicle.sp = 100; s.flags.R01_20MM_REWARD = true;
        bag.items.push({ templateId: recovered20mm, instanceId: recovered20mmInstance });
    });
    const equip = id => send(w, { type: 'Equipment', action: 'equip', instanceId: parts(w)[2].inventory.items.find(i => i.templateId === id).instanceId });
    buy(w, shops.person, 'buy:item.r01.carbine'); buy(w, shops.person, 'buy:item.r01.vest');
    assert.ok(equip('item.r01.carbine').ok && equip('item.r01.vest').ok);
    assert.equal(personalAttack(parts(w)[0].actor), 24); assert.equal(personalDefense(parts(w)[0].actor), 8);
    buy(w, shops.car, 'buy:item.r01.long_cannon'); assert.ok(send(w, { type: 'Equipment', action: 'install20mm' }).ok);
    const before = w.snapshot(); assert.equal(equip('item.r01.long_cannon').ok, false); assert.deepEqual(before, w.snapshot());
    buy(w, shops.car, 'buy:part.r01.cargo_engine'); assert.ok(equip('part.r01.cargo_engine').ok);
    assert.ok(equip('item.r01.long_cannon').ok);
    assert.equal(vehicleAttack(parts(w)[1].vehicle, 'main'), 74);
    assert.ok(buy(w, shops.car, 'upgrade').ok);
    const vehicle = parts(w)[1].vehicle;
    assert.equal(vehicle.sp, 100); assert.equal(vehicle.maxSp, 137);
    assert.equal(driverDefense(vehicle), 16); assert.ok(vehicleLoad(vehicle).kg < vehicleLoad(vehicle).capacity);
    assert.deepEqual(GameWorld.restore(maps, w.snapshot()).snapshot(), w.snapshot());
});
test('town services price only the actual refill; consumables and sale proceeds use the persistent wallet', () => {
    const { w, maps } = fixture((_, hero, tank, bag) => {
        hero.actor.hp = 10; tank.vehicle.sp = 95; tank.vehicle.ammo = 31;
        bag.items.push({ templateId: 'item.scrap', instanceId: 'scrap.1' });
    });
    assert.ok(buy(w, shops.car, 'armor:full').ok); assert.ok(buy(w, shops.car, 'ammo').ok);
    const [, { vehicle }, { inventory }] = parts(w);
    assert.equal(vehicle.sp, 120); assert.equal(vehicle.ammo, 32); assert.equal(inventory.money, 993.5);
    assert.equal(vehicleLoad(vehicle).remainingKg, 0);
    assert.equal(tankDriveReady(vehicle), true);
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    unchanged(w, { type: 'Shop', objectId: shops.car, offerId: 'armor' });
    unchanged(w, { type: 'Shop', objectId: shops.car, offerId: 'ammo' });
    assert.ok(buy(w, shops.tools, 'sell:item.scrap').ok); assert.equal(parts(w)[2].inventory.money, 1008.5);
    assert.ok(buy(w, shops.tools, 'buy:item.heal').ok);
    assert.ok(send(w, { type: 'UseSupply', itemId: 'heal' }).ok); assert.equal(parts(w)[0].actor.hp, 50);
    unchanged(w, { type: 'UseSupply', itemId: 'heal' });
    for (const action of chapterActions(w.snapshot(), maps.r01_world, shops.tools))
        assert.ok(action.command.objectId === shops.tools && action.detail && action.label);
    send(w, { type: 'Move', direction: 'east' }); send(w, { type: 'Move', direction: 'east' });
    unchanged(w, { type: 'Shop', objectId: shops.tools, offerId: 'buy:item.heal' });
});
test('refilling one armor tile spends a tenth of a gold and needs a sufficient wallet', () => {
    for (const funds of [0, 0.1]) {
        const {w, maps} = fixture((_, __, tank, bag) => {
            tank.vehicle.sp = vehicleLoad(tank.vehicle).armorLimit - 1;
            bag.money = funds;
        });
        const before = w.snapshot();
        const result = buy(w, shops.car, 'armor');
        assert.equal(result.ok, Boolean(funds));
        if (!funds) assert.deepEqual(w.snapshot(),before);
        else {
            assert.equal(parts(w)[2].inventory.money,0);
            assert.equal(vehicleLoad(parts(w)[1].vehicle).remainingKg,0);
        }
        assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    }
});
test('an engine modification follows the engine through a swap and a reload', () => {
    const {w,maps}=fixture((s,hero,tank)=>{
        s.flags.R01_HOME=true;
        hero.driver.mode='walk';
        tank.vehicle.engineUpgrade=1;
    });
    const base=parts(w)[1].vehicle;
    const oldCapacity=vehicleLoad(base).capacity;
    const spare='part.r01.cargo_engine';
    assert.ok(buy(w,shops.car,'buy:'+spare).ok);
    let bag=parts(w)[2].inventory;
    assert.ok(send(w,{type:'Equipment',action:'equip',instanceId:bag.items.find(item=>item.templateId===spare).instanceId}).ok);
    const saved=w.snapshot();
    const restored=GameWorld.restore(maps,saved);
    bag=parts(restored)[2].inventory;
    const old=bag.items.find(item=>item.templateId===base.engine);
    assert.equal(old.engineUpgrade,1);
    assert.ok(send(restored,{type:'Equipment',action:'equip',instanceId:old.instanceId}).ok);
    assert.equal(vehicleLoad(parts(restored)[1].vehicle).capacity,oldCapacity);
});
test('the starter 45炮 has a 32-round magazine and a smaller magazine rejects a swap atomically', () => {
    const { w, maps } = fixture((_, hero, tank, bag) => {
        bag.items.push({ templateId: 'item.shells', instanceId: 'shells.1' });
    });
    const starter = parts(w)[1].vehicle;
    assert.equal(starter.mainGun, 'item.first_main_gun');
    assert.equal(starter.ammo, 12);
    assert.equal(vehicleAmmoCapacity(starter), 32);
    assert.match(equipmentSummary(w.snapshot()), /弹 12\/32[\s\S]*45炮/);
    assert.ok(send(w, { type: 'UseSupply', itemId: 'shells' }).ok);
    assert.equal(parts(w)[1].vehicle.ammo, 16);

    const longCannon = 'item.r01.long_cannon';
    assert.ok(buy(w, shops.car, 'buy:' + longCannon).ok);
    const item = parts(w)[2].inventory.items.find(entry => entry.templateId === longCannon);
    const before = w.snapshot();
    const result = send(w, { type: 'Equipment', action: 'equip', instanceId: item.instanceId });
    assert.equal(result.ok, false);
    assert.match(result.error, /弹仓容量/);
    assert.deepEqual(w.snapshot(), before);
    assert.deepEqual(GameWorld.restore(maps, before).snapshot(), before);
});
test('one camp supply and one rare item consume real money and persist stock after equipping, selling and reload', () => {
    const { w, maps } = fixture((s, hero) => { s.flags.R01_HOME = true; hero.driver.mode = 'walk'; });
    assert.ok(buy(w, shops.camp, 'camp:item.r02.short_rifle').ok);
    const restored = GameWorld.restore(maps, w.snapshot());
    unchanged(restored, { type: 'Shop', objectId: shops.camp, offerId: 'camp:item.r02.short_rifle' });
    assert.ok(buy(restored, shops.camp, 'sell:item.r02.short_rifle').ok);
    assert.ok(buy(restored, shops.camp, 'camp:item.r01.emergency_pack').ok);
    const bag = parts(restored)[2].inventory;
    assert.equal(bag.money, 510); assert.equal(bag.campPurchases['item.r02.short_rifle'], 1);
    assert.equal(bag.items.at(-1).templateId, 'item.heal');
    const early = fixture((_, hero) => { hero.driver.mode = 'walk'; }).w;
    unchanged(early, { type: 'Shop', objectId: shops.camp, offerId: 'camp:item.r02.short_rifle' });
    const invalid = JSON.parse(JSON.stringify(restored.snapshot()));
    invalid.ecs.entities[2].components.inventory.campPurchases['item.r02.short_rifle']++;
    assert.throws(() => GameWorld.restore(maps, invalid), /camp stock/);
});
test('vehicle damage can disable just the cannon or immobilize the tank; the father can tow and repair it', () => {
    const { w, maps } = fixture((s, hero, tank) => {
        s.flags.R01_HOME = true; hero.driver.mode = 'walk';
        tank.position.mapId = 'r01_town'; tank.vehicle.sp = 0; tank.vehicle.ammo = 3;
        applyChassisDamage(tank.vehicle, 16); assert.equal(mainGunReady(tank.vehicle), false); assert.equal(tankDriveReady(tank.vehicle), true);
        applyChassisDamage(tank.vehicle, 30); assert.equal(tankDriveReady(tank.vehicle), false);
    });
    unchanged(w, { type: 'Shop', objectId: shops.father, offerId: 'repair' });
    assert.ok(buy(w, shops.father, 'tow').ok); assert.equal(parts(w)[1].position.mapId, 'r01_world');
    assert.ok(buy(w, shops.father, 'repair').ok);
    const v = parts(w)[1].vehicle; assert.ok(tankDriveReady(v) && mainGunReady(v)); assert.equal(v.sp, 0); assert.equal(v.ammo, 3);
    assert.deepEqual(GameWorld.restore(maps, w.snapshot()).snapshot(), w.snapshot());
});
