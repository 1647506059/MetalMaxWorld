const assert = require('node:assert/strict');
const test = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { DIRECTIONS, HERO, INVENTORY, TANK } = loadPresentation('simulation/contracts/Contracts.ts');
const { GARAGE_SECOND, GARAGE_RENTAL } = loadPresentation('simulation/systems/ExpeditionSystem.ts');
const { vehicleLoad, vehicleOverload } = loadPresentation('simulation/systems/VehicleSystem.ts');
const { inventoryBin } = loadPresentation('simulation/InventoryOwnership.ts');
const { chapterActions } = loadPresentation('simulation/ChapterServices.ts');
const { findRoute } = loadPresentation('application/Navigation.ts');
const { interactionInReach, movementBarrier, portalAt } = loadPresentation('content/definitions/MapDefinition.ts');
const { maps } = build();

const DC = 'item.fc.dc', DD = 'item.fc.dd', BUY = 'item.fc.cf';
const pine = { town: maps.r01_pine, inn: maps.r01_pine_room_inn, flag: 'PINE_DEPOSIT', deposit: DC, price: 8 };
const dune = { town: maps.r01_dune, inn: maps.r01_dune_room_inn, flag: 'DUNE_DEPOSIT', deposit: DD, price: 12 };
const wash = { type:'Equipment', action:'wash' };
const byId = (snapshot,id) => snapshot.ecs.entities.find(e=>e.components.identity.persistentId===id).components;
const vehicle = (snapshot,id=TANK) => byId(snapshot,id).vehicle;
const inventory = snapshot => byId(snapshot,INVENTORY).inventory;
const hero = snapshot => byId(snapshot,HERO);
const send = (world,command) => world.dispatch(world.snapshot().commandSequence+1,command);
const restore = snapshot => GameWorld.restore(maps,JSON.parse(JSON.stringify(snapshot)));

function act(world,command) {
    const result = send(world,command);
    assert.ok(result.ok,JSON.stringify([hero(world.snapshot()).position,command,result.error]));
    if (result.snapshot.pending) act(world,{type:'CommitTransition',transitionId:result.snapshot.pending.id});
    return result;
}
function innOf(site) { return site.inn.objects.find(object=>object.fieldAction==='rest'); }
function position(map,x,y) { return {mapId:map.id,x,y,facing:'north'}; }
function park(site) { return {...site.town.spawns.from_inn,mapId:site.town.id}; }
function checkpoint(site) {
    const snapshot = structuredClone(new GameWorld(maps).snapshot());
    const inn = innOf(site);
    const candidates = [position(site.inn,inn.x,inn.y+1),position(site.inn,inn.x,inn.y)];
    const spot = candidates.find(p=>!movementBarrier(site.inn,p,'walk',{}) && interactionInReach(inn,p,1));
    assert.ok(spot,inn.id);
    Object.assign(snapshot.flags,{R01_HOME:true,R01_FIRST_TANK:true,R01_SURFACE:true});
    snapshot.map.mapId = site.inn.id;
    hero(snapshot).position = spot;
    hero(snapshot).driver.mode = 'walk';
    hero(snapshot).actor.hp = 17;
    byId(snapshot,TANK).position = park(site);
    inventory(snapshot).money = 80;
    return snapshot;
}
function stay(world,site) { return act(world,{type:'TownLife',action:'stay',objectId:innOf(site).id}); }
function follow(world,goal) {
    const snapshot = world.snapshot(), map = maps[snapshot.map.mapId], {position,driver} = hero(snapshot);
    for (const direction of findRoute(map,position,goal,driver.mode,snapshot.flags)) act(world,{type:'Move',direction});
}
function leaveInn(world,site) {
    follow(world,p=>portalAt(site.inn,p)?.targetMapId===site.town.id);
    assert.equal(world.snapshot().map.mapId,site.town.id);
    const target = byId(world.snapshot(),hero(world.snapshot()).driver.vehicleId).position;
    follow(world,p=>p.x===target.x && p.y===target.y);
}
function returnToInn(world,site) {
    follow(world,p=>portalAt(site.town,p)?.targetMapId===site.inn.id);
    follow(world,p=>interactionInReach(innOf(site),p,1));
}
function refused(world,command,error) {
    const before = world.snapshot();
    const result = send(world,command);
    assert.equal(result.ok,false);
    assert.match(result.error,error);
    assert.deepEqual(world.snapshot(),before);
}

test('Pine attaches bird droppings once on a paid stay and washes for free beside the original car',()=>{
    let world = restore(checkpoint(pine));
    const before = world.snapshot();
    act(world,{ type:'Interact',objectId:innOf(pine).id });
    assert.equal(vehicle(world.snapshot()).deposit,undefined);
    assert.equal(inventory(world.snapshot()).money,inventory(before).money);
    const paid = stay(world,pine);
    assert.match(paid.events.find(event=>event.data.townLifeAction==='stay').data.text,/鸟粪.*整备 → 洗车/);
    const slept = world.snapshot();
    assert.ok(slept.flags.PINE_DEPOSIT && !slept.flags.DUNE_DEPOSIT);
    assert.equal(inventory(slept).money,inventory(before).money-pine.price);
    assert.deepEqual(inventory(slept).items,inventory(before).items);
    assert.equal(hero(slept).actor.hp,hero(before).actor.maxHp);
    assert.deepEqual(vehicle(slept),{...vehicle(before),deposit:DC});
    assert.deepEqual(vehicleLoad(vehicle(slept)),vehicleLoad(vehicle(before)));

    refused(world,wash,/走到.*战车旁/);
    world = restore(slept);
    leaveInn(world,pine);
    const beside = world.snapshot();
    const action = chapterActions(beside,pine.town).find(row=>row.label==='洗车');
    assert.equal(action.enabled,true);
    assert.deepEqual(action.command,wash);
    assert.match(action.detail,/免费.*鸟粪/);
    const washed = act(world,wash);
    assert.match(washed.events.at(-1).data.text,/洗掉了.*鸟粪/);
    assert.deepEqual(vehicle(washed.snapshot),vehicle(before));
    assert.deepEqual(inventory(washed.snapshot),inventory(beside));
    assert.deepEqual(hero(washed.snapshot),hero(beside));
    assert.ok(washed.snapshot.flags.PINE_DEPOSIT);
    assert.ok(!chapterActions(washed.snapshot,pine.town).some(row=>row.label==='洗车'));
    refused(world,wash,/没有需要清理/);
    returnToInn(world,pine);
    stay(world,pine);
    assert.equal(vehicle(world.snapshot()).deposit,undefined);
    assert.equal(inventory(world.snapshot()).money,inventory(before).money-2*pine.price);
});

test('Dune lead bamboo weighs 100kg, preserves current armor and can be washed while driving after reload',()=>{
    const seed = checkpoint(dune);
    const car = vehicle(seed);
    car.sp = vehicleLoad(car).armorLimit;
    car.ammo = 11;
    car.loadedShells = {'shell.bore':2};
    inventory(seed).items.push({templateId:'item.first_main_gun',instanceId:'test.old-cannon',mainAmmo:9});
    let world = restore(seed);
    const before = world.snapshot(), clean = vehicle(before), beforeLoad = vehicleLoad(clean);
    const stayed = stay(world,dune);
    assert.match(stayed.events.find(event=>event.data.townLifeAction==='stay').data.text,/铅竹.*100 kg.*洗车/);
    const dirty = vehicle(stayed.snapshot), afterLoad = vehicleLoad(dirty);
    assert.ok(stayed.snapshot.flags.DUNE_DEPOSIT && !stayed.snapshot.flags.PINE_DEPOSIT);
    assert.equal(dirty.deposit,DD);
    assert.equal(afterLoad.kg-beforeLoad.kg,100);
    assert.equal(dirty.maxSp,afterLoad.armorLimit);
    assert.equal(afterLoad.armorAddable,0);
    assert.equal(dirty.sp,clean.sp);
    assert.ok(dirty.sp>dirty.maxSp);
    assert.ok(vehicleOverload(dirty).kg>0);
    assert.deepEqual({...dirty,deposit:undefined,maxSp:clean.maxSp},{...clean,deposit:undefined});
    assert.deepEqual(inventory(stayed.snapshot).items,inventory(before).items);

    world = restore(stayed.snapshot);
    assert.deepEqual(vehicle(world.snapshot()),dirty);
    leaveInn(world,dune);
    act(world,{type:'ChangeTravelMode',mode:'drive'});
    world = restore(world.snapshot());
    refused(world,{type:'Move',direction:'south'},/超载.*铅竹.*洗车/);
    refused(world,{type:'Step',direction:'south',distance:0.25},/超载.*铅竹.*洗车/);
    const waiting = world.snapshot();
    const quote = chapterActions(waiting,dune.town).find(action=>action.label==='洗车');
    assert.ok(quote.enabled);
    assert.match(quote.detail,/铅竹.*减少 100 kg/);
    const cleaned = act(world,wash);
    assert.deepEqual(vehicle(cleaned.snapshot),clean);
    assert.deepEqual(hero(cleaned.snapshot),hero(waiting));
    assert.deepEqual(inventory(cleaned.snapshot),inventory(waiting));
    assert.equal(vehicleOverload(vehicle(cleaned.snapshot)),undefined);
    const parkedAt = hero(waiting).position;
    const available = Object.entries(DIRECTIONS).find(([,delta])=>{
        const next = {x:parkedAt.x+delta.x,y:parkedAt.y+delta.y};
        return !portalAt(dune.town,next) && !movementBarrier(dune.town,next,'drive',waiting.flags);
    });
    assert.ok(available);
    act(world,{type:'Move',direction:available[0]});
    assert.deepEqual(hero(world.snapshot()).position,{...parkedAt,
        x:parkedAt.x+available[1].x,y:parkedAt.y+available[1].y,facing:available[0]});
});

test('a full car, an existing deposit, and an unaffordable night leave the next chance intact',()=>{
    const seed = checkpoint(dune);
    const bag = inventory(seed);
    bag.items = Array.from({length:8},(_,index)=>({instanceId:'test.pag.'+index,templateId:BUY}));
    let world = restore(seed);
    assert.equal(inventoryBin(inventory(world.snapshot()).items,TANK,BUY).count,8);
    stay(world,dune);
    assert.ok(!world.snapshot().flags.DUNE_DEPOSIT);
    assert.equal(vehicle(world.snapshot()).deposit,undefined);
    assert.deepEqual(inventory(world.snapshot()).items,bag.items);
    leaveInn(world,dune);
    act(world,{type:'UseSupply',itemId:'pag_large'});
    assert.equal(inventoryBin(inventory(world.snapshot()).items,TANK,BUY).count,7);
    returnToInn(world,dune);
    stay(world,dune);
    assert.equal(vehicle(world.snapshot()).deposit,DD);
    assert.ok(world.snapshot().flags.DUNE_DEPOSIT);

    const alreadyDirty = checkpoint(dune);
    vehicle(alreadyDirty).deposit = DC;
    alreadyDirty.flags.PINE_DEPOSIT = true;
    world = restore(alreadyDirty);
    stay(world,dune);
    assert.equal(vehicle(world.snapshot()).deposit,DC);
    assert.ok(!world.snapshot().flags.DUNE_DEPOSIT);
    leaveInn(world,dune);
    act(world,wash);
    returnToInn(world,dune);
    stay(world,dune);
    assert.equal(vehicle(world.snapshot()).deposit,DD);

    const poor = checkpoint(pine);
    inventory(poor).money = pine.price-1;
    world = restore(poor);
    refused(world,{type:'TownLife',action:'stay',objectId:innOf(pine).id},/金钱不足/);
    assert.ok(!world.snapshot().flags.PINE_DEPOSIT);
});

function addCar(snapshot,id,where,rental=false) {
    const loadout = {...vehicle(snapshot),...(rental && {rental:true})};
    snapshot.ecs.entities.push({entity:snapshot.ecs.nextEntity++,components:{
        identity:{persistentId:id,kind:'vehicle',templateId:'vehicle.reclaimed_tank'},
        vehicle:loadout,
        position:where,
    }});
}

test('only the linked owned vehicle parked outdoors in the same town gets a deposit',()=>{
    const inactiveParked = checkpoint(pine);
    byId(inactiveParked,TANK).position = park(dune);
    addCar(inactiveParked,GARAGE_SECOND,park(pine));
    let world = restore(inactiveParked);
    stay(world,pine);
    assert.equal(vehicle(world.snapshot(),GARAGE_SECOND).deposit,undefined);
    assert.ok(!world.snapshot().flags.PINE_DEPOSIT);

    const insideBay = checkpoint(pine);
    const bay = maps.r01_pine_room_vehicle;
    byId(insideBay,TANK).position = {...bay.spawns.entrance,mapId:bay.id};
    world = restore(insideBay);
    stay(world,pine);
    assert.equal(vehicle(world.snapshot()).deposit,undefined);
    assert.ok(!world.snapshot().flags.PINE_DEPOSIT);

    const owned = checkpoint(pine);
    addCar(owned,GARAGE_SECOND,park(pine));
    hero(owned).driver.vehicleId = GARAGE_SECOND;
    inventory(owned).items = Array.from({length:8},(_,index)=>({instanceId:'test.other.pag.'+index,templateId:BUY}));
    world = restore(owned);
    stay(world,pine);
    assert.equal(vehicle(world.snapshot()).deposit,undefined);
    assert.equal(vehicle(world.snapshot(),GARAGE_SECOND).deposit,DC);
    assert.ok(world.snapshot().flags.PINE_DEPOSIT);
    leaveInn(world,pine);
    act(world,wash);
    assert.equal(vehicle(world.snapshot(),GARAGE_SECOND).deposit,undefined);
    assert.deepEqual(inventory(world.snapshot()).items,inventory(owned).items);

    const rental = checkpoint(pine);
    addCar(rental,GARAGE_RENTAL,park(pine),true);
    hero(rental).driver.vehicleId = GARAGE_RENTAL;
    world = restore(rental);
    stay(world,pine);
    assert.equal(vehicle(world.snapshot(),GARAGE_RENTAL).deposit,undefined);
    assert.ok(!world.snapshot().flags.PINE_DEPOSIT);
    leaveInn(world,pine);
    refused(world,wash,/自己的战车/);
});

test('washing with a full supply bin leaves companion positions and inventory untouched',()=>{
    const snapshot = checkpoint(pine);
    const origin = park(pine);
    const allyPos = {...pine.town.spawns.garage,mapId:pine.town.id};
    assert.equal(movementBarrier(pine.town,allyPos,'walk',snapshot.flags),undefined);
    const mechanic = 'actor.companion.mechanic';
    hero(snapshot).position = origin;
    snapshot.map.mapId = pine.town.id;
    snapshot.flags.PINE_DEPOSIT = true;
    snapshot.flags.PARTY_MECHANIC = true;
    vehicle(snapshot).deposit = DC;
    inventory(snapshot).items = Array.from({length:8},(_,i)=>({instanceId:'test.full.'+i,templateId:BUY}));
    snapshot.ecs.entities.push({entity:snapshot.ecs.nextEntity++,components:{
        identity:{persistentId:mechanic,kind:'actor',templateId:mechanic},
        position:allyPos,
        driver:{actorId:mechanic,vehicleId:'',mode:'walk'},
        actor:{hp:45,maxHp:65,level:1,drivingTalent:2,footTalent:1},
        partyMember:{role:'mechanic',name:'温缆',home:allyPos},
    }});
    const world = restore(snapshot);
    const before = world.snapshot();
    const after = act(world,wash).snapshot;
    assert.deepEqual(after.ecs.entities.filter(e=>!e.components.vehicle),before.ecs.entities.filter(e=>!e.components.vehicle));
    assert.equal(vehicle(after).deposit,undefined);
    assert.deepEqual(byId(after,TANK).position,origin);
});

test('save validation treats the two attachments as vehicle state only',()=>{
    for (const invalid of [null,'item.repair',{}]) {
        const snapshot = checkpoint(pine);
        vehicle(snapshot).deposit = invalid;
        assert.throws(()=>restore(snapshot),/Invalid vehicle deposit/);
    }
    const withRental = checkpoint(pine);
    addCar(withRental,GARAGE_RENTAL,park(pine),true);
    vehicle(withRental,GARAGE_RENTAL).deposit = DD;
    assert.throws(()=>restore(withRental),/Invalid vehicle deposit/);
    for (const templateId of [DC,DD]) {
        const snapshot = checkpoint(pine);
        const item = {instanceId:'test.bad-deposit',templateId};
        inventory(snapshot).items = [item];
        assert.throws(()=>restore(snapshot),/Vehicle deposit is not an inventory item/);
        inventory(snapshot).items = [];
        snapshot.townLife = {storage:[item]};
        assert.throws(()=>restore(snapshot),/Invalid town life state/);
    }
});
