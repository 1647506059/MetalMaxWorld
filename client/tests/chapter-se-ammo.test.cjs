const test = require('node:test');
const assert = require('node:assert/strict');
const {GameWorld} = require('../.logic-build/simulation/GameWorld');
const {chapterActions} = require('../.logic-build/simulation/ChapterServices');
const {vehicleLoad} = require('../.logic-build/simulation/systems/VehicleSystem');
const {HERO, TANK, INVENTORY} = require('../.logic-build/simulation/contracts/Contracts');
const {chapterItems} = require('../.logic-build/content/definitions/ChapterItems');
const {maps} = require('../assets/resources/gameplay/v1/region01.json');
const {loadPresentation} = require('./helpers/presentation-loader.cjs');
const {counterMenu} = loadPresentation('presentation/shared/CounterMenu.ts');
const {fieldInventoryRows} = loadPresentation('presentation/shared/FieldGuide.ts');

const outdoor = 'facility.r01.vehicle-equipment';
const indoor = 'facility.r01.vehicle';
const atm = 'item.missile', rotor = 'item.fc.58';
const get = (s,id) => s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const car = s => get(s,TANK).vehicle;
const bag = s => get(s,INVENTORY).inventory;
const restore = s => GameWorld.restore(maps,s);
const equip = instanceId => ({type:'Equipment',action:'equip',instanceId});
const takeOff = {type:'Equipment',action:'unequip',slot:'special'};
const shop = (objectId,offerId,other={}) => ({type:'Shop',objectId,offerId,...other});
const send = (w,command) => w.dispatch(w.snapshot().commandSequence+1,command);
function commit(w,command) {
    const r = send(w,command);
    assert.ok(r.ok,JSON.stringify(command)+' '+r.error);
    return r.snapshot;
}
function reject(w,command) {
    const s = w.snapshot();
    assert.ok(!send(w,command).ok);
    assert.deepEqual(w.snapshot(),s);
}
function counter(id='r10_bridge', stand=outdoor) {
    const map=maps[id], object=map.objects.find(o=>o.id===stand);
    const s=structuredClone(new GameWorld(maps).snapshot());
    s.flags.R01_HOME=s.flags.R01_FIRST_TANK=true;
    const hero=get(s,HERO),tank=get(s,TANK);
    s.map.mapId=id;
    hero.position={mapId:id,x:object.x,y:object.y,facing:'north'};
    hero.driver.mode=map.parentTownId?'walk':'drive';
    tank.position=map.parentTownId?{mapId:map.parentTownId,...maps[map.parentTownId].spawns.garage}:{...hero.position};
    Object.assign(tank.vehicle,{engine:'item.fc.90',special:atm,specialAmmo:7,sp:20,ammo:31,
        mountSlots:['mainGun','secondaryGun','special'],loadedShells:{'shell.fragment':1}});
    tank.vehicle.maxSp=vehicleLoad(tank.vehicle).armorLimit;
    bag(s).money=30000;
    bag(s).items=[];
    const menu=(w,page)=>counterMenu(w.snapshot(),map,object,page,maps[map.parentTownId]);
    return {s,map,object,menu};
}

test('the dune workshop fits a new 2-round S-E in place of a loaded 8-round one and charges for ammunition separately',()=>{
    const {s,menu}=counter('r01_dune_room_vehicle',indoor);
    const w=restore(s);
    const page=menu(w,'buy').options.find(o=>o.action.page.offerId==='buy:'+rotor).action.page;
    const fit=menu(w,page);
    assert.match(fit.body,/空仓 0\/2 发/);
    const replace=fit.options.find(o=>o.action.command?.equipNow);
    assert.equal(replace.enabled,true);
    assert.match(replace.detail,/S-E 弹 7\/8 → 0\/2/);
    assert.equal(replace.fittedWeapons.special,rotor);
    assert.equal(bag(w.snapshot()).money,30000);
    assert.equal(car(w.snapshot()).specialAmmo,7);
    const bought=commit(w,replace.action.command);
    assert.deepEqual([bag(bought).money,car(bought).special,car(bought).specialAmmo],[9000,rotor,0]);
    const spare=bag(bought).items.find(i=>i.templateId===atm);
    assert.equal(spare.specialAmmo,7);
    const loaded=commit(w,shop(indoor,'special-ammo',{quantity:2}));
    assert.deepEqual([car(loaded).specialAmmo,bag(loaded).money],[2,8976]);
    assert.equal(car(loaded).ammo,31);
    assert.deepEqual(car(loaded).loadedShells,{'shell.fragment':1});
    reject(w,shop(indoor,'special-ammo'));
    const nearby=structuredClone(loaded);
    get(nearby,HERO).position={...get(nearby,TANK).position};
    nearby.map.mapId=get(nearby,TANK).position.mapId;
    const garage=restore(nearby);
    const switched=commit(garage,equip(spare.instanceId));
    assert.equal(car(switched).specialAmmo,7);
    assert.equal(bag(switched).items.find(i=>i.templateId===rotor).specialAmmo,2);
});

test('all S-E weapons keep individual loads through swaps, removal, save and same-model replacement',()=>{
    const launchers=Object.values(chapterItems).filter(item=>item.slot==='special');
    assert.equal(launchers.length,16);
    for(const {id:templateId,ammoCapacity} of launchers) {
        const {s}=counter();
        const unit={templateId,instanceId:'unit',specialAmmo:ammoCapacity};
        bag(s).items=[unit,{templateId,instanceId:'empty'}];
        const w=restore(s);
        const full=commit(w,equip('unit'));
        assert.equal(car(full).specialAmmo,ammoCapacity);
        assert.equal(bag(full).items.find(i=>i.instanceId==='starter.special').specialAmmo,7);
        const swapped=commit(w,equip('empty'));
        assert.equal(car(swapped).specialAmmo,0);
        assert.deepEqual(bag(swapped).items.find(i=>i.instanceId==='unit'),unit);
        const off=commit(w,takeOff);
        assert.equal(car(off).special,null);
        assert.equal(car(off).specialAmmo,undefined);
        assert.equal(bag(off).items.find(i=>i.instanceId==='empty').specialAmmo,0);
        reject(w,shop(outdoor,'special-ammo'));
        const restored=restore(JSON.parse(JSON.stringify(off)));
        const back=commit(restored,equip('unit'));
        assert.equal(car(back).specialAmmo,ammoCapacity);
        assert.equal(car(back).ammo,31);
        assert.deepEqual(car(back).loadedShells,{'shell.fragment':1});
        assert.equal(bag(back).money,30000);
    }
});

test('spares with different S-E loads have distinct rows in the field, locker and resale counter',()=>{
    const {s,menu}=counter('r01_town_room_tools','facility.r01.tools');
    const items=[0,6,6].map((specialAmmo,i)=>({specialAmmo,templateId:atm,instanceId:'atm.'+i}));
    bag(s).items=items;
    const rows=fieldInventoryRows(items,TANK);
    assert.deepEqual(rows.map(row=>[row.specialAmmo,row.count]),[[0,1],[6,2]]);
    const w=restore(s);
    assert.deepEqual(rows.map(row=>row.name),['ATM导弹 0/8','ATM导弹 6/8']);
    const out=menu(w,'deposit').options;
    assert.deepEqual(out.map(row=>row.label),['ATM导弹 0/8','ATM导弹 6/8 ×2']);
    assert.deepEqual(out.map(row=>row.detail),['余弹 0/8 发','余弹 6/8 发']);
    const saved=commit(w,out[1].action.command);
    assert.deepEqual(saved.townLife.storage,[items[1]]);
    for(const value of [-1,9,1.5,null,'6']){
        const bad=structuredClone(saved);
        bag(bad).items[0].specialAmmo=value;
        assert.throws(()=>restore(bad),/Invalid stored S-E ammunition/);
        const locker=structuredClone(saved);
        locker.townLife.storage[0].specialAmmo=value;
        assert.throws(()=>restore(locker),/Invalid town life state/);
    }
    for(const templateId of ['item.first_main_gun','item.machine_gun','item.shells']){
        const bad=structuredClone(saved);
        bag(bad).items[0].templateId=templateId;
        assert.throws(()=>restore(bad),/Invalid stored S-E ammunition/);
    }
    const reopened=restore(saved);
    const take=menu(reopened,'withdraw').options[0];
    assert.equal(take.detail,'余弹 6/8 发');
    const taken=commit(reopened,take.action.command);
    assert.deepEqual(bag(taken).items.at(-1),items[1]);
    const market=counter();
    bag(market.s).items=structuredClone(bag(taken).items);
    const seller=restore(market.s);
    const offers=market.menu(seller,'sell').options;
    assert.deepEqual(offers.map(o=>o.label),['ATM导弹 0/8 525G','ATM导弹 6/8 525G']);
    const gear=chapterActions(seller.snapshot(),market.map).filter(o=>o.command.action==='equip');
    assert.deepEqual(gear.map(o=>o.label),['装备ATM导弹 0/8','装备ATM导弹 6/8']);
    assert.match(offers[1].detail,/2 件.*余弹 6\/8 发/);
    const sale=market.menu(seller,offers[1].action.page).options[0].action.command;
    const sold=commit(seller,sale);
    assert.deepEqual(bag(sold).items,[items[0],items[1]]);
    assert.equal(bag(sold).money,30000+chapterItems[atm].sell);
    reject(seller,sale);
});

test('ten route counters offer separate S-E ammunition and include only the installed magazine in the full quote',()=>{
    for (const id of ['r07_port','r08_clinic','r09_salt','r10_bridge','r10_wind','r11_falls','r11_tower','r12_town','r13_pass','r13_yard']) {
        const {s,map,object}=counter(id);
        car(s).specialAmmo=3;
        car(s).sp=car(s).maxSp;
        const spare={instanceId:'loaded',templateId:atm,specialAmmo:4};
        bag(s).items.push(spare);
        bag(s).money=64;
        const w=restore(s);
        const offers=chapterActions(w.snapshot(),map,object.id,object);
        const full=offers.find(row=>row.command.offerId==='refill');
        assert.match(full.detail,/S-E　3 → 8　60G/,id);
        assert.equal(full.balanceAfter,0,id);
        const filled=commit(w,full.command);
        assert.deepEqual([car(filled).ammo,car(filled).specialAmmo,bag(filled).money],[32,8,0],id);
        assert.deepEqual(bag(filled).items,[spare]);
        assert.deepEqual(car(filled).loadedShells,{'shell.fragment':1});
        const poor=structuredClone(s);
        bag(poor).money=25;
        const p=restore(poor);
        reject(p,full.command);
        reject(p,shop(outdoor,'special-ammo',{quantity:3}));
        const single=chapterActions(p.snapshot(),map,object.id,object).find(row=>row.command.offerId==='special-ammo');
        assert.deepEqual(single.quantity,{amount:1,max:2,unit:'发'},id);
        const partial=commit(p,{...single.command,quantity:2});
        assert.deepEqual([car(partial).ammo,car(partial).specialAmmo,bag(partial).money],[31,5,1],id);
    }
});

test('moving a loaded launcher preserves its exact load through a vehicle change and a second save',()=>{
    const {GARAGE_SECOND}=require('../.logic-build/simulation/systems/ExpeditionSystem');
    const {s}=counter();
    s.map.mapId='r01_town';
    const pos={x:20,y:22,mapId:s.map.mapId,facing:'north'};
    get(s,HERO).position={...pos};
    get(s,HERO).driver.mode='walk';
    get(s,TANK).position={...pos};
    const other=structuredClone(get(s,TANK));
    other.identity.persistentId=GARAGE_SECOND;
    other.position.x++;
    other.vehicle.special=rotor;
    other.vehicle.specialAmmo=1;
    other.vehicle.maxSp=vehicleLoad(other.vehicle).armorLimit;
    s.ecs.entities.push({entity:s.ecs.nextEntity++,components:other});
    const w=restore(s);
    const moved=commit(w,{type:'Party',action:'transferAmmo',fromId:TANK,toId:GARAGE_SECOND,ammoId:'special',amount:1});
    assert.deepEqual([car(moved).specialAmmo,get(moved,GARAGE_SECOND).vehicle.specialAmmo],[6,2]);
    const off=commit(w,takeOff);
    const spare=bag(off).items.find(i=>i.templateId===atm);
    assert.equal(spare.specialAmmo,6);
    const sent=commit(w,{type:'Party',action:'moveItem',instanceId:spare.instanceId,ownerId:GARAGE_SECOND});
    assert.equal(bag(sent).items.find(i=>i.templateId===atm).specialAmmo,6);
    const garage=restore(sent);
    commit(garage,{type:'Expedition',action:'board',vehicleId:GARAGE_SECOND});
    const after=restore(commit(garage,equip(spare.instanceId))).snapshot();
    assert.equal(car(after).special,null);
    assert.equal(car(after).specialAmmo,undefined);
    assert.equal(get(after,GARAGE_SECOND).vehicle.specialAmmo,6);
    const stowed=bag(after).items.find(i=>i.templateId===rotor);
    assert.equal(stowed.specialAmmo,2);
    assert.equal(stowed.ownerId,GARAGE_SECOND);
    assert.equal(bag(after).equippedIds.special,spare.instanceId);
});

test('loaded weapons stay on the original vehicle on rejected changes and spare sales cannot target an arbitrary copy',()=>{
    const {s}=counter();
    bag(s).items=[{templateId:atm,specialAmmo:5,instanceId:'spare.atm'}];
    const damaged=structuredClone(s);
    car(damaged).partDamage={special:'damaged'};
    reject(restore(damaged),equip('spare.atm'));
    const w=restore(s);
    reject(w,shop(outdoor,'sell:'+atm));
    reject(w,shop(outdoor,'sell-main:spare.atm'));
    reject(w,shop(outdoor,'sell-special:missing'));
    const full=structuredClone(s);
    while(bag(full).items.length<8)bag(full).items.push({instanceId:'full.'+bag(full).items.length,templateId:rotor});
    reject(restore(full),takeOff);
    const switched=commit(restore(full),equip('spare.atm'));
    assert.equal(car(switched).specialAmmo,5);
    assert.equal(bag(switched).items.length,8);
    assert.equal(bag(switched).items.find(i=>i.templateId===atm).specialAmmo,7);
});
