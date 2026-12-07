const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GARAGE_SECOND, GARAGE_RENTAL, fleetOptions } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { chapterProgress } = require('../.logic-build/content/definitions/ChapterProgress');
const { specialShellCapacity } = require('../.logic-build/content/definitions/ChapterItems');
const { interactionInReach, movementBarrier, passable } = require('../.logic-build/content/definitions/MapDefinition');
const { vehicleLoad, damageVehiclePart, tankDriveReady } = require('../.logic-build/simulation/systems/VehicleSystem');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const town = maps.r01_town;
const shop = maps.r01_town_room_vehicle;
const counter = shop.objects.find(object => object.id === 'facility.r01.vehicle');
const byId = (snapshot, id) => snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === id)?.components;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const transact = (world, action) => send(world, { type: 'Expedition', action, objectId: counter.id });
function setPosition(snapshot, position) {
    snapshot.map.mapId = position.mapId;
    const hero = byId(snapshot, 'actor.protagonist');
    hero.position = position;
    hero.driver.mode = 'walk';
}
function workshopSave() {
    const snapshot = structuredClone(new GameWorld(maps).snapshot());
    const customer = { x: counter.x, y: counter.y + 1, facing: 'north', mapId: shop.id };
    assert.ok(passable(shop, customer, 'walk') && interactionInReach(counter, customer));
    setPosition(snapshot, customer);
    const first = byId(snapshot, 'vehicle.first');
    first.position = { ...town.spawns.garage, mapId: town.id };
    first.vehicle.partDamage = {};
    for (const flag of ['R01_FIRST_TANK', 'R01_SURFACE', 'R01_HOME', 'R01_FACTORY_OPEN']) snapshot.flags[flag] = true;
    byId(snapshot, 'inventory.party').inventory.money = 900;
    return snapshot;
}
test('the authored workshop sells, loans and upgrades distinct persistent vehicles through public commands', () => {
    const world = GameWorld.restore(maps, workshopSave());
    const before = world.snapshot();
    const { garageVehicles, workshopServices } = chapterProgress;
    const actions = ['purchase', 'rent', 'engine', 'shellRack', 'mount'];
    const offers = fleetOptions(before, shop, maps, counter);
    for (const action of actions) {
        const offer = offers.find(option => option.command.action === action);
        const { price } = workshopServices[action];
        assert.equal(offer.enabled, true);
        assert.ok(offer.detail.endsWith(price ? price + 'G' : '免费'));
        const result = transact(world, action);
        assert.ok(result.ok, result.error);
        if (action === 'rent') assert.ok(!result.events.some(event=>event.data.vehicleId));
    }
    const stock = world.snapshot(), first = byId(stock, 'vehicle.first');
    const owned = byId(stock, GARAGE_SECOND), loan = byId(stock, GARAGE_RENTAL);
    assert.ok(owned && loan.vehicle.rental);
    assert.equal(owned.position.mapId, town.id);
    assert.notDeepEqual(owned.position, loan.position);
    assert.notDeepEqual(owned.position, first.position);
    for (const [vehicle, action] of [[owned.vehicle, 'purchase'], [loan.vehicle, 'rent']]) {
        const expected = garageVehicles[action];
        for (const [field, value] of Object.entries(expected)) assert.equal(vehicle[field], value);
    }
    assert.equal(vehicleLoad(first.vehicle).capacity, vehicleLoad(byId(before, 'vehicle.first').vehicle).capacity + 1000);
    assert.equal(first.vehicle.shellCapacityUpgrade, 1);
    assert.equal(vehicleLoad(first.vehicle).kg - vehicleLoad(byId(before, 'vehicle.first').vehicle).kg, 100);
    assert.equal(specialShellCapacity(first.vehicle) - specialShellCapacity(byId(before, 'vehicle.first').vehicle),2);
    assert.deepEqual(first.vehicle.mountUpgrades,['special']);
    assert.ok(first.vehicle.mountSlots.includes('special'));
    const remaining = byId(before, 'inventory.party').inventory.money - actions.reduce((total, action) => total + workshopServices[action].price, 0);
    assert.equal(byId(stock, 'inventory.party').inventory.money, remaining);
    assert.equal(transact(world, 'purchase').ok, false);
    assert.deepEqual(world.snapshot(), stock);
    assert.deepEqual(GameWorld.restore(maps, stock).snapshot(), stock);
    assert.ok(transact(world, 'return').ok);
    assert.equal(byId(world.snapshot(), GARAGE_RENTAL), undefined);
    assert.equal(byId(world.snapshot(), 'inventory.party').inventory.money, remaining - workshopServices.return.price);
});

test('armor from a legacy overloaded save stays fitted until the driver unloads it', () => {
    const old=workshopSave();
    const stock=chapterProgress.garageStock.find(row=>row.id==='vehicle.workshop.stonework');
    const entity=old.ecs.nextEntity++;
    const parking={...town.spawns.garage,mapId:town.id};
    byId(old,'actor.protagonist').driver.vehicleId=stock.id;
    byId(old,'actor.protagonist').driver.mode='drive';
    byId(old,'actor.protagonist').position=parking;
    old.map.mapId=town.id;
    old.ecs.entities.push({entity,components:{
        identity:{persistentId:stock.id,kind:'vehicle',templateId:stock.id},
        position:parking,
        vehicle:{...stock.vehicle,maxSp:83,sp:80,mountSlots:['secondaryGun','special']},
    }});
    const game=GameWorld.restore(maps,old);
    const carried=byId(game.snapshot(),stock.id).vehicle;
    assert.equal(carried.sp,80);
    assert.equal(carried.maxSp,66);
    assert.equal(tankDriveReady(carried),false);
    assert.equal(send(game,{type:'Move',direction:'north'}).ok,false);
    assert.deepEqual(GameWorld.restore(maps,game.snapshot()).snapshot(),game.snapshot());
    const unload=send(game,{type:'Equipment',action:'unloadArmor'});
    assert.ok(unload.ok,unload.error);
    const recovered=byId(unload.snapshot,stock.id).vehicle;
    assert.equal(recovered.sp,66);
    assert.equal(vehicleLoad(recovered).remainingKg,5);
    assert.equal(tankDriveReady(recovered),true);
    assert.deepEqual(GameWorld.restore(maps,game.snapshot()).snapshot(),game.snapshot());
});
test('the eight owned cars register and name once across stores, a handover and a ruin', () => {
    const world=GameWorld.restore(maps,workshopSave());
    const locked=chapterProgress.garageStock.at(-1);
    const buy=(game,vehicleId)=>send(game,{type:'Expedition',action:'purchaseStock',objectId:counter.id,vehicleId});
    assert.equal(buy(world,locked.id).ok,false);

    let staged=structuredClone(world.snapshot());
    const moveToNpc=(mapId,x,y,facing)=>{
        setPosition(staged,{mapId,x,y,facing});
        return GameWorld.restore(maps,staged);
    };
    staged.flags.TIDEWORKS_PUMP_CLEAR=true;
    let game=moveToNpc('r01_pine_room_vehicle',6,3,'east');
    assert.ok(send(game,{type:'Party',action:'recruit',objectId:'npc.r02.mechanic.wen_lan'}).ok);
    staged=structuredClone(game.snapshot());
    game=moveToNpc('r01_dune_room_inn',5,7,'north');
    assert.ok(send(game,{type:'Party',action:'recruit',objectId:'npc.r03.fighter.qiao_lin'}).ok);
    staged=structuredClone(game.snapshot());
    staged.mapChanges.r03_windlock={resolvedIds:['enemy.r03.patrol','enemy.r03.keeper']};
    byId(staged,'inventory.party').inventory.money=10000;
    game=moveToNpc(shop.id,counter.x,counter.y+1,'north');
    const ranger=transact(game,'purchase');
    assert.ok(ranger.ok,ranger.error);
    assert.equal(ranger.events.find(event=>event.data.vehicleId)?.data.vehicleId,GARAGE_SECOND);
    const prices=chapterProgress.garageStock.reduce((sum,row)=>sum+row.price,0);
    const cash=byId(game.snapshot(),'inventory.party').inventory.money;
    for(const [index,row] of chapterProgress.garageStock.entries()) {
        const location=maps[row.mapId ?? shop.id];
        const site=location.objects.find(object=>object.id===(row.objectId ?? counter.id));
        const positions=[{x:site.x,y:site.y+1},{x:site.x+1,y:site.y},{x:site.x,y:site.y-1},{x:site.x-1,y:site.y}];
        const point=positions.find(point=>passable(location,point,'walk') && interactionInReach(site,point));
        assert.ok(point,row.name);
        staged=structuredClone(game.snapshot());
        game=moveToNpc(location.id,point.x,point.y,'north');
        const option=fleetOptions(game.snapshot(),location,maps,site).find(option=>option.command.vehicleId===row.id);
        assert.equal(option?.enabled,true,row.name);
        if (row.source!=='purchase') assert.equal(buy(game,row.id).ok,false,row.name);
        const before=byId(game.snapshot(),'inventory.party').inventory.money;
        const result=send(game,option.command);
        assert.ok(result.ok,row.name+': '+result.error);
        const entry=byId(result.snapshot,row.id);
        assert.equal(entry.vehicle.name,row.name);
        assert.equal(entry.position.mapId,row.source==='discover' ? location.id : location.parentTownId);
        assert.equal(result.events.find(event=>event.data.vehicleId)?.data.vehicleId,row.id);
        assert.equal(byId(result.snapshot,'inventory.party').inventory.money,before-row.price);
        const name='新车'+index;
        const rename=send(game,{type:'Equipment',action:'name',vehicleId:row.id,name});
        assert.ok(rename.ok,rename.error);
        game=GameWorld.restore(maps,rename.snapshot);
        const retry=send(game,option.command);
        assert.equal(retry.ok,false);
        assert.deepEqual(retry.snapshot,rename.snapshot);
        assert.equal(byId(retry.snapshot,row.id).vehicle.name,name);
    }
    const snapshot=game.snapshot();
    assert.equal(snapshot.ecs.entities.filter(row=>row.components.vehicle && !row.components.vehicle.rental).length,8);
    assert.equal(byId(snapshot,'inventory.party').inventory.money,cash-prices);
    assert.deepEqual(GameWorld.restore(maps,snapshot).snapshot(),snapshot);
});

test('an old bought model retains its name, SP, mounts and upgrades and cannot register again', () => {
    const stock=chapterProgress.garageStock.find(row=>row.source==='discover');
    const old=workshopSave();
    const entity=old.ecs.nextEntity++;
    old.ecs.entities.push({entity,components:{
        identity:{persistentId:stock.id,kind:'vehicle',templateId:stock.id},
        position:{...town.spawns.garage,mapId:town.id},
        vehicle:{...stock.vehicle,name:'旧轨',maxSp:112,sp:98,engineUpgrade:1,shellCapacityUpgrade:1,mountSlots:['secondaryGun','special']},
    }});
    old.flags.WINDLOCK_PATROL_CLEAR=true;
    const location=maps[stock.mapId];
    const site=location.objects.find(object=>object.id===stock.objectId);
    setPosition(old,{x:site.x,y:site.y+1,facing:'north',mapId:location.id});
    const game=GameWorld.restore(maps,old), vehicle=byId(game.snapshot(),stock.id).vehicle;
    assert.equal(vehicle.name,'旧轨');
    assert.equal(vehicle.sp,98);
    assert.equal(vehicle.engineUpgrade,1);
    assert.equal(vehicle.shellCapacityUpgrade,1);
    assert.deepEqual(vehicle.mountSlots,['mainGun','secondaryGun','special']);
    assert.equal(vehicle.mountUpgrades,undefined);
    assert.ok(!fleetOptions(game.snapshot(),location,maps,site).some(option=>option.command.vehicleId===stock.id));
    const before=game.snapshot();
    assert.equal(send(game,{type:'Expedition',action:'acquire',objectId:site.id,vehicleId:stock.id}).ok,false);
    assert.deepEqual(game.snapshot(),before);
});

test('an owned car can recover a disabled car, persist its tow assignment and lower it safely', () => {
    const workshop = GameWorld.restore(maps, workshopSave());
    assert.ok(transact(workshop, 'purchase').ok);
    const snapshot = structuredClone(workshop.snapshot());
    const first = byId(snapshot, 'vehicle.first');
    damageVehiclePart(first.vehicle, 'engine'); damageVehiclePart(first.vehicle, 'engine');
    assert.equal(tankDriveReady(first.vehicle), false);
    const point = byId(snapshot, GARAGE_SECOND).position;
    setPosition(snapshot, point);
    const world = GameWorld.restore(maps, snapshot);
    for (const command of [{type:'Expedition',action:'board',vehicleId:GARAGE_SECOND},
        {type:'Expedition',action:'tow',vehicleId:'vehicle.first'}]) {
        const result = send(world, command);
        assert.ok(result.ok, result.error);
    }
    const candidates = { north:[0,-1], east:[1,0], south:[0,1], west:[-1,0] };
    const direction = Object.entries(candidates).find(([, [dx, dy]]) =>
        !movementBarrier(town, { x:point.x+dx, y:point.y+dy }, 'drive', snapshot.flags))?.[0];
    assert.ok(direction);
    assert.ok(send(world, {type:'Move',direction}).ok);
    const towing = world.snapshot();
    assert.equal(byId(towing,'actor.protagonist').driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(towing,'actor.protagonist').driver.towedVehicleId,'vehicle.first');
    assert.deepEqual(GameWorld.restore(maps,towing).snapshot(),towing);
    assert.ok(send(world,{type:'Expedition',action:'releaseTow'}).ok);
    assert.equal(byId(world.snapshot(),'actor.protagonist').driver.towedVehicleId,undefined);
    assert.equal(tankDriveReady(byId(world.snapshot(),'vehicle.first').vehicle),false);
});
test('town transfer needs a visited destination and entry onto the pad, with rollback and parked vehicle preserved', () => {
    const snapshot = workshopSave();
    const pad = town.objects.find(object=>object.transferPad);
    const approach = {x:pad.x,y:pad.y+1,mapId:town.id,facing:'north'};
    setPosition(snapshot,approach);
    const trip = {type:'Expedition',action:'armTransfer',objectId:pad.id,destination:'r01_pine'};
    assert.equal(send(GameWorld.restore(maps,snapshot),trip).ok,false);
    snapshot.returnPoints.r01_pine = { ...maps.r01_pine.spawns.gate_safe, mapId:'r01_pine', travelMode:'walk' };
    const world = GameWorld.restore(maps,snapshot);
    assert.equal(send(world,trip).snapshot.pending,null);
    const advance = () => send(world,{type:'Move',direction:'north'});
    const first = advance();
    assert.ok(send(world,{type:'AbortTransition',transitionId:first.snapshot.pending.id}).ok);
    assert.deepEqual(byId(world.snapshot(),'actor.protagonist').position,approach);
    const turn = advance();
    assert.equal(turn.snapshot.pending.targetMapId,'r01_pine');
    assert.ok(send(world,{type:'CommitTransition',transitionId:turn.snapshot.pending.id}).ok);
    assert.equal(world.snapshot().map.mapId,'r01_pine');
    assert.deepEqual(byId(world.snapshot(),'actor.protagonist').position,{...maps.r01_pine.spawns.transfer,mapId:'r01_pine'});
    assert.deepEqual(byId(world.snapshot(),'vehicle.first').position,byId(snapshot,'vehicle.first').position);
});

test('the detector reports only buried supplies, which are awarded once from the exact tile after capacity is available',()=>{
    const snapshot=workshopSave(), map=maps.r02_tideworks;
    const spot=map.objects.find(object=>object.buried);
    setPosition(snapshot,{x:spot.x,y:spot.y-1,mapId:map.id,facing:'south'});
    const bag=byId(snapshot,'inventory.party').inventory;
    bag.items=[{instanceId:'probe',templateId:'item.r01.salvage_probe'},...Array.from({length:7},(_,i)=>({
        instanceId:'scrap.'+i,templateId:'item.scrap',
    }))];
    const game=GameWorld.restore(maps,snapshot), scan={type:'Expedition',action:'scan'}, investigate={type:'Interact',objectId:spot.id};
    assert.match(send(game,scan).events[0].data.text,/南侧约 1 格/);
    assert.equal(send(game,investigate).ok,false);
    send(game,{type:'Move',direction:'south'});
    assert.match(send(game,scan).events[0].data.text,/脚下/);
    assert.match(send(game,investigate).events[0].data.text,/没有空位/);
    assert.equal(game.snapshot().flags[spot.id],undefined);
    for (const instanceId of ['scrap.0','scrap.1']) assert.ok(send(game,{type:'Party',action:'discardItem',instanceId}).ok);
    assert.ok(send(game,investigate).ok);
    assert.equal(game.snapshot().flags[spot.id],true);
    const reloaded=GameWorld.restore(maps,game.snapshot());
    assert.match(send(reloaded,scan).events[0].data.text,/没有埋藏物/);
    assert.match(send(reloaded,investigate).events[0].data.text,/搜过/);
    assert.deepEqual(byId(reloaded.snapshot(),'inventory.party').inventory.items,byId(game.snapshot(),'inventory.party').inventory.items);
});


test('the guild and a rare outer forest encounter settle a second bounty independently', () => {
    const snapshot = workshopSave();
    const room = maps.r01_town_room_guild;
    const office = room.objects.find(o => o.id === 'facility.r01.guild');
    setPosition(snapshot, {x:office.x,y:office.y,facing:'north',mapId:room.id});
    const target = 'bounty.r01.ironback';
    const inquiry = {type:'FieldBounty',action:'notice',objectId:office.id,bountyId:target};
    const report = {...inquiry,action:'report'};
    const world = GameWorld.restore(maps,snapshot);
    assert.ok(send(world,inquiry).ok);
    assert.equal(world.snapshot().rewards[target],undefined);

    const field = maps.r01_world;
    const zone = field.encounterZones.find(z => z.id === 'zone.r01.outer_forest');
    const staged = structuredClone(world.snapshot());
    let start;
    for (let y=zone.y;y<zone.y+zone.height && !start;y++) {
        for (let x=zone.x;x<zone.x+zone.width-1 && !start;x++) {
            const point={x,y,mapId:field.id,facing:'east'};
            if (!movementBarrier(field,point,'drive',staged.flags)
                && !movementBarrier(field,{x:x+1,y},'drive',staged.flags)) start=point;
        }
    }
    assert.ok(start,'forest zone has adjoining drivable cells');
    setPosition(staged,start);
    byId(staged,'actor.protagonist').driver.mode='drive';
    const vehicle=byId(staged,'vehicle.first');
    vehicle.position=start;
    vehicle.vehicle.sp=vehicle.vehicle.maxSp;
    staged.map.encounterDistance=field.encounterRules.minSteps;
    staged.map.safeDistance=0;
    staged.random.encounter=1;
    const hunt = GameWorld.restore(maps,staged);
    assert.ok(send(hunt,{type:'Move',direction:'east'}).ok);
    assert.equal(hunt.snapshot().battle?.bountyId,target);
    const battleId=hunt.snapshot().battle.id;
    for (let i=0;i<9 && hunt.snapshot().battle.phase==='command';i++) {
        const enemy=hunt.snapshot().ecs.entities.find(e=>e.components.battleEnemy).components.battleUnit.unitId;
        assert.ok(send(hunt,{type:'BattleAction',battleId,action:{type:'Attack',weapon:'main',targetId:enemy}}).ok);
    }
    assert.equal(hunt.snapshot().battle.outcome,'victory');
    assert.ok(send(hunt,{type:'FinishBattle',battleId}).ok);
    assert.equal(hunt.snapshot().rewards[target],'pending');
    const handIn=structuredClone(hunt.snapshot());
    setPosition(handIn,{x:office.x,y:office.y,facing:'north',mapId:room.id});
    const final=GameWorld.restore(maps,handIn);
    const gold=byId(final.snapshot(),'inventory.party').inventory.money;
    assert.ok(send(final,report).ok);
    assert.equal(final.snapshot().rewards[target],'claimed');
    assert.equal(final.snapshot().rewards['bounty.r01.rivetjaw'],undefined);
    assert.equal(byId(final.snapshot(),'inventory.party').inventory.money,gold+180);
    assert.ok(send(final,report).ok);
    assert.equal(byId(final.snapshot(),'inventory.party').inventory.money,gold+180);
});
