const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterActions, equipmentSummary } = require('../.logic-build/simulation/ChapterServices');
const { chapterItems } = require('../.logic-build/content/definitions/ChapterItems');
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
test('the gear cursor quotes the exact engine instance, actual spare load, armor and personal attack scope', () => {
    const {w,maps}=fixture((_,hero,tank,bag)=>{
        bag.items.push({instanceId:'plain',templateId:'part.first_engine'},
            {instanceId:'tuned',templateId:'part.first_engine',engineUpgrade:2},
            {instanceId:'duplicate',templateId:'part.first_engine',engineUpgrade:2},
            {instanceId:'blaster',templateId:'item.r01.cluster_blaster'});
        tank.vehicle.sp=20;
    });
    const options=()=>chapterActions(w.snapshot(),maps.r01_world);
    const before=w.snapshot();
    const rows=options().filter(row=>row.label.startsWith('装备MOT1'));
    assert.equal(rows.length,2);assert.equal(rows[0].enabled,false);
    const tuned=rows[1];
    assert.equal(tuned.label,'装备MOT1 +2');assert.equal(tuned.enabled,true);
    assert.equal(tuned.command.instanceId,'tuned');
    assert.match(tuned.preview,/MOT1 → MOT1 \+2/);
    assert.match(tuned.preview,/承载 8000 → 10000 kg/);
    assert.match(tuned.preview,/余重 3850 → 5850 kg/);
    assert.match(tuned.preview,/装甲 SP 20\/405 → 20\/605/);
    assert.deepEqual(w.snapshot(),before);
    assert.ok(send(w,tuned.command).ok);
    const [,tank,bag]=parts(w);
    assert.equal(vehicleLoad(tank.vehicle).remainingKg,5850);
    assert.equal(tank.vehicle.maxSp,605);
    assert.equal(bag.inventory.equippedIds.engine,'tuned');
    assert.ok(bag.inventory.items.some(i=>i.instanceId==='duplicate'&&i.engineUpgrade===2));
    const weapon=options().find(row=>row.command.instanceId==='blaster');
    assert.match(weapon.detail,/组攻 48/);
    assert.match(weapon.preview,/弩 → 长枪/);
    assert.match(weapon.preview,/攻击范围　同组全体/);
    const previous=personalAttack(parts(w)[0].actor);
    assert.ok(send(w,weapon.command).ok);
    const next=personalAttack(parts(w)[0].actor);
    assert.ok(weapon.preview.includes('攻击 '+previous+' → '+next));
    const remove=options().find(row=>row.command.slot==='weapon');
    assert.match(remove.preview,/长枪 → 弩/);
    assert.ok(remove.preview.includes('攻击 '+next+' → '+previous));
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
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
test('a heavy reward quotes the minimum SP loss, rechecks the driver and commits only the accepted change', () => {
    const {w,maps}=fixture((s,_,tank,bag)=>{
        s.flags.R01_20MM_REWARD=true;
        bag.items.push({templateId:recovered20mm,instanceId:recovered20mmInstance});
        tank.vehicle.sp=405;tank.vehicle.ammo=7;
    });
    const before=w.snapshot();
    const fit=chapterActions(before,maps.r01_world).find(o=>o.command.instanceId===recovered20mmInstance);
    assert.equal(fit.enabled,false);
    assert.match(fit.unavailableReason,/800 kg.*80 SP/);
    const {change,command,preview}=fit.armorOption;
    assert.equal(fit.fittedWeapons,undefined);
    assert.equal(fit.armorOption.fittedWeapons.secondaryGun,recovered20mm);
    assert.equal(fit.armorOption.fittedWeapons.mainGun,parts(w)[1].vehicle.mainGun);
    assert.deepEqual(change,{vehicleId:parts(w)[0].driver.vehicleId,fromSp:405,toSp:325});
    assert.match(preview,/余重 0 → 0 kg\n装甲 SP 405\/405 → 325\/325/);
    assert.deepEqual(w.snapshot(),before);
    unchanged(w,fit.command);
    for (const stale of [{vehicleId:'another'},{fromSp:404},{toSp:324},{toSp:326},{toSp:-1}])
        unchanged(w,{...command,armorChange:{...change,...stale}});
    const result=send(w,command);
    assert.ok(result.ok,result.error);
    assert.match(result.events.find(e=>e.data.id==='Equipment').data.text,/卸下 80 SP.*07机关炮/);
    const [,tank,bag]=parts(w);
    assert.equal(w.snapshot().commandSequence,before.commandSequence+1);
    assert.deepEqual([tank.vehicle.sp,tank.vehicle.maxSp,tank.vehicle.ammo,tank.vehicle.secondaryGun],[325,325,7,recovered20mm]);
    assert.ok(tankDriveReady(tank.vehicle));assert.ok(w.snapshot().flags.R01_20MM_EQUIP);
    assert.equal(bag.inventory.equippedIds.secondaryGun,recovered20mmInstance);
    unchanged(w,command);
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
});
test('shop armor adjustment uses the purchased cannon and never applies to a plain purchase', () => {
    const cannon='item.r01.long_cannon';
    const getOffer=(w,maps)=>chapterActions(w.snapshot(),maps.r01_world,shops.car).find(o=>o.command.offerId==='buy:item.r01.long_cannon');
    const make=(money,ammo)=>fixture((_,hero,{vehicle},bag)=>{
        vehicle.sp=vehicle.maxSp=vehicleLoad(vehicle).armorLimit;
        vehicle.ammo=ammo;
        bag.money=money;
    });
    const {w,maps}=make(10000,12);
    const original=parts(w)[1].vehicle;
    const expected=vehicleLoad({...original,mainGun:cannon}).armorLimit;
    const offer=getOffer(w,maps);
    assert.equal(offer.enabled,true);assert.equal(offer.equipNow.enabled,false);
    const {command,change}=offer.equipNow.armorOption;
    assert.ok(change.fromSp>change.toSp);
    assert.equal(change.toSp,expected);
    unchanged(w,{...command,equipNow:false});
    unchanged(w,{...command,armorChange:undefined});
    const blocked=make(0,12);
    assert.equal(getOffer(blocked.w,blocked.maps).equipNow.armorOption,undefined);
    unchanged(blocked.w,command);
    const loaded=make(10000,32);
    assert.deepEqual(getOffer(loaded.w,loaded.maps).equipNow.armorOption.change,change);
    assert.ok(send(loaded.w,command).ok);
    assert.equal(parts(loaded.w)[2].inventory.items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,32);
    assert.ok(send(w,command).ok);
    const [,tank,bag]=parts(w);
    assert.deepEqual([bag.inventory.money,tank.vehicle.sp,tank.vehicle.mainGun,tank.vehicle.ammo],
        [offer.balanceAfter,expected,cannon,chapterItems[cannon].ammoCapacity]);
    assert.equal(bag.inventory.items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,12);
    assert.equal(vehicleLoad(tank.vehicle).remainingKg,0);
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
});
test('people and vehicle parts change their actual combat stats, and overload rejects the entire swap', () => {
    const { w, maps } = fixture((s, _, tank, bag) => {
        tank.vehicle.sp = 300; s.flags.R01_20MM_REWARD = true;
        bag.items.push({ templateId: recovered20mm, instanceId: recovered20mmInstance });
    });
    const equip = id => send(w, { type: 'Equipment', action: 'equip', instanceId: parts(w)[2].inventory.items.find(i => i.templateId === id).instanceId });
    buy(w, shops.person, 'buy:item.r01.carbine'); buy(w, shops.person, 'buy:item.r01.vest');
    assert.ok(equip('item.r01.carbine').ok && equip('item.r01.vest').ok);
    assert.equal(personalAttack(parts(w)[0].actor), 22); assert.equal(personalDefense(parts(w)[0].actor), 12);
    buy(w, shops.car, 'buy:item.r01.long_cannon'); assert.ok(send(w, { type: 'Equipment', action: 'install20mm' }).ok);
    const before = w.snapshot(); assert.equal(equip('item.r01.long_cannon').ok, false); assert.deepEqual(before, w.snapshot());
    buy(w, shops.car, 'buy:part.r01.cargo_engine'); assert.ok(equip('part.r01.cargo_engine').ok);
    assert.ok(equip('item.r01.long_cannon').ok);
    assert.equal(vehicleAttack(parts(w)[1].vehicle, 'main'), 120);
    assert.ok(buy(w, shops.car, 'upgrade').ok);
    const vehicle = parts(w)[1].vehicle;
    assert.equal(vehicle.sp, 300); assert.equal(vehicle.maxSp, 370);
    assert.equal(driverDefense(vehicle), 16); assert.ok(vehicleLoad(vehicle).kg < vehicleLoad(vehicle).capacity);
    assert.deepEqual(GameWorld.restore(maps, w.snapshot()).snapshot(), w.snapshot());
});
test('one workshop bill tops off armor, main and installed S-E without mixing special shells or doing repairs',()=>{
    const init=(s,hero,tank,bag)=>{
        s.flags.R01_HOME=true;
        Object.assign(tank.vehicle,{sp:77,ammo:17,special:'item.missile',specialAmmo:2,mountSlots:['mainGun','secondaryGun','special'],
            loadedShells:{'shell.fragment':1},partDamage:{control:'damaged'}});
        bag.money=144.8;
    };
    const {w,maps}=fixture(init);
    const row=chapterActions(w.snapshot(),maps.r01_world,shops.car).find(a=>a.command.offerId==='refill');
    assert.ok(row.enabled);assert.match(row.label,/144\.8G/);
    assert.match(row.detail,/77 → 205.*12\.8G/);
    assert.match(row.detail,/17 → 32.*60G/);
    assert.match(row.detail,/2 → 8.*72G/);
    unchanged(w,{...row.command,quantity:1});
    const paid=send(w,row.command);assert.ok(paid.ok,paid.error);
    const [, {vehicle}, {inventory}]=parts(w);
    assert.deepEqual([vehicle.sp,vehicle.ammo,vehicle.specialAmmo,inventory.money],[205,32,8,0]);
    assert.deepEqual(vehicle.loadedShells,{'shell.fragment':1});
    assert.deepEqual(vehicle.partDamage,{control:'damaged'});
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    unchanged(w,row.command);
    const poorer=fixture((...args)=>{init(...args);args[3].money=144.7;});
    unchanged(poorer.w,row.command);
    const away=fixture((...args)=>{init(...args);args[1].driver.mode='walk';args[2].position.mapId='r01_town';});
    unchanged(away.w,row.command);
    const locked=fixture((...args)=>{init(...args);delete args[0].flags.R01_HOME;});
    assert.ok(send(locked.w,row.command).ok);
    assert.deepEqual([parts(locked.w)[1].vehicle.specialAmmo,parts(locked.w)[2].inventory.money],[2,72]);
});
test('the counter fits a partial order to the wallet and rejects invalid or stale quantities atomically',()=>{
    const {w,maps}=fixture((s,h,t,b)=>{s.flags.R01_HOME=true;t.vehicle.sp=16;t.vehicle.ammo=11;b.money=9.3;});
    const menu=id=>chapterActions(w.snapshot(),maps.r01_world,shops.car).find(a=>a.command.offerId===id);
    const ammo=menu('ammo');
    assert.deepEqual(ammo.quantity,{amount:2,max:2,unit:'发'});
    assert.ok(ammo.enabled);assert.match(ammo.label,/2发 8G/);
    for(const quantity of [null,0,-2,1.5,'1',NaN,Infinity,3,22]) unchanged(w,{...ammo.command,quantity});
    unchanged(w,{type:'Shop',objectId:shops.person,offerId:'buy:item.r01.vest',quantity:1});
    unchanged(w,{type:'Shop',objectId:shops.car,offerId:'armor:full',quantity:1});
    assert.ok(send(w,ammo.command).ok);
    assert.equal(parts(w)[1].vehicle.ammo,13);
    const armor=menu('armor');
    assert.deepEqual(armor.quantity,{amount:13,max:13,unit:'片'});
    assert.ok(send(w,armor.command).ok);
    assert.deepEqual([parts(w)[1].vehicle.sp,parts(w)[2].inventory.money],[29,0]);
    unchanged(w,armor.command);
    const rich=fixture((s,h,t)=>{s.flags.R01_HOME=true;t.vehicle.sp=100;t.vehicle.ammo=10;}).w;
    const order={type:'Shop',objectId:shops.car,offerId:'ammo',quantity:15};
    assert.ok(send(rich,order).ok);
    assert.equal(parts(rich)[1].vehicle.ammo,25);
    unchanged(rich,order);
    assert.ok(send(rich,{...order,offerId:'shell:fragment',quantity:3}).ok);
    unchanged(rich,{...order,offerId:'shell:bore',quantity:2});
    assert.deepEqual(parts(rich)[1].vehicle.loadedShells,{'shell.fragment':3});
    assert.equal(parts(rich)[2].inventory.money,892);
});
test('town services price only the actual refill; consumables and sale proceeds use the persistent wallet', () => {
    const { w, maps } = fixture((_, hero, tank, bag) => {
        hero.actor.hp = 10; tank.vehicle.sp = 380; tank.vehicle.ammo = 31;
        bag.items.push({ templateId: 'item.scrap', instanceId: 'scrap.1' });
    });
    assert.ok(buy(w, shops.car, 'armor:full').ok); assert.ok(buy(w, shops.car, 'ammo').ok);
    const [, { vehicle }, { inventory }] = parts(w);
    assert.equal(vehicle.sp, 405); assert.equal(vehicle.ammo, 32); assert.equal(inventory.money, 993.5);
    assert.equal(vehicleLoad(vehicle).remainingKg, 0);
    assert.equal(tankDriveReady(vehicle), true);
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    unchanged(w, { type: 'Shop', objectId: shops.car, offerId: 'armor' });
    unchanged(w, { type: 'Shop', objectId: shops.car, offerId: 'ammo' });
    assert.ok(buy(w, shops.tools, 'sell:item.scrap').ok); assert.equal(parts(w)[2].inventory.money, 1008.5);
    assert.ok(buy(w, shops.tools, 'buy:item.heal').ok);
    assert.ok(send(w, { type: 'UseSupply', itemId: 'heal' }).ok); assert.equal(parts(w)[0].actor.hp, 80);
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
test('the starter 45炮 and its replacement keep their own rounds across reloads and refills', () => {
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

    const replacement = 'item.r01.long_cannon';
    const capacity = chapterItems[replacement].ammoCapacity;
    assert.ok(buy(w, shops.car, 'buy:' + replacement).ok);
    const item = parts(w)[2].inventory.items.find(entry => entry.templateId === replacement);
    assert.equal(item.mainAmmo,capacity);
    const equip = (world, instanceId) => send(world,{ type: 'Equipment', action: 'equip', instanceId });
    assert.ok(equip(w,item.instanceId).ok);
    assert.equal(parts(w)[1].vehicle.ammo,capacity);
    const original = parts(w)[2].inventory.items.find(entry=>entry.templateId==='item.first_main_gun');
    assert.equal(original.mainAmmo,16);
    const restored = GameWorld.restore(maps,w.snapshot());
    assert.ok(equip(restored,original.instanceId).ok);
    assert.equal(parts(restored)[1].vehicle.ammo,16);
    assert.equal(parts(restored)[2].inventory.items.find(entry=>entry.instanceId===item.instanceId).mainAmmo,capacity);
});

test('selecting a spare main gun equips or sells that instance even when another copy has more rounds', () => {
    const { w, maps } = fixture((_, hero, tank, bag) => {
        const templateId = 'item.first_main_gun';
        bag.items.push({ templateId, instanceId: 'old.full' },
            { templateId, instanceId: 'starter.mainGun', mainAmmo: 0 });
    });
    const actions = () => chapterActions(w.snapshot(),maps.r01_world);
    const full = actions().find(o=>o.command.instanceId==='old.full');
    const empty = actions().find(o=>o.command.instanceId==='starter.mainGun');
    assert.ok(full.enabled && empty.enabled);
    assert.match(full.preview,/12\/32 → 32\/32/);
    assert.match(empty.preview,/12\/32 → 0\/32/);
    assert.ok(send(w,empty.command).ok);
    assert.equal(parts(w)[1].vehicle.ammo,0);
    const equipIds = parts(w)[2].inventory.equippedIds;
    const spare = parts(w)[2].inventory.items.find(item=>item.mainAmmo===12);
    assert.notEqual(equipIds.mainGun,spare.instanceId);
    assert.doesNotThrow(()=>GameWorld.restore(maps,w.snapshot()));

    const offers = chapterActions(w.snapshot(),maps.r01_world,shops.car).filter(o=>o.shopGroup==='sell');
    const selling = offers.find(o=>o.detail.includes('余弹 12/32'));
    assert.ok(selling && offers.some(o=>o.detail.includes('余弹 32/32')));
    assert.ok(send(w,selling.command).ok);
    const remains = parts(w)[2].inventory.items;
    assert.ok(remains.some(item=>item.instanceId==='old.full'));
    assert.ok(!remains.some(item=>item.instanceId===spare.instanceId));
    unchanged(w,selling.command);
    assert.ok(send(w,full.command).ok);
    assert.equal(parts(w)[1].vehicle.ammo,32);
    assert.equal(parts(w)[2].inventory.items.find(item=>item.instanceId===empty.command.instanceId).mainAmmo,0);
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
