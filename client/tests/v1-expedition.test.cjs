const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GARAGE_SECOND, GARAGE_RENTAL, boardingVehicles, fleetOptions, rescueLineTargets } = require('../.logic-build/simulation/systems/ExpeditionSystem');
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
test('a parked car can be upgraded by id, with local ownership and limits checked again on dispatch',()=>{
    const world=GameWorld.restore(maps,workshopSave());
    for (const action of ['purchase','rent']) assert.ok(transact(world,action).ok);
    const fleet=world.snapshot();
    const options=game=>fleetOptions(game.snapshot(),shop,maps,counter);
    const engines=game=>options(game).filter(o=>o.command.action==='engine');
    assert.deepEqual(engines(world).map(o=>o.command.vehicleId),['vehicle.first',GARAGE_SECOND]);
    const order=engines(world)[1].command;
    const rejected=(game,command)=>{
        const before=game.snapshot();
        assert.equal(send(game,command).ok,false);
        assert.deepEqual(game.snapshot(),before);
    };
    for (const vehicleId of [GARAGE_RENTAL,'vehicle.unknown','actor.protagonist']) rejected(world,{...order,vehicleId});
    const away=structuredClone(fleet);
    byId(away,GARAGE_SECOND).position={mapId:'r01_pine',...maps.r01_pine.spawns.garage};
    const distant=GameWorld.restore(maps,away);
    assert.deepEqual(engines(distant).map(o=>o.command.vehicleId),['vehicle.first']);
    rejected(distant,order);
    const empty=structuredClone(fleet);
    byId(empty,'inventory.party').inventory.money=chapterProgress.workshopServices.engine.price-0.1;
    const broke=GameWorld.restore(maps,empty);
    assert.equal(engines(broke)[1].enabled,false);
    rejected(broke,order);
    const change=structuredClone(fleet);
    byId(change,'inventory.party').inventory.money=chapterProgress.workshopServices.engine.price+0.1;
    const precise=send(GameWorld.restore(maps,change),order);
    assert.ok(precise.ok,precise.error);
    assert.equal(byId(GameWorld.restore(maps,precise.snapshot).snapshot(),'inventory.party').inventory.money,0.1);
    for (let n=1;n<=2;n++) {
        const r=send(world,order);
        assert.ok(r.ok,r.error);
        assert.equal(byId(r.snapshot,GARAGE_SECOND).vehicle.engineUpgrade,n);
    }
    const reload=GameWorld.restore(maps,world.snapshot());
    assert.equal(engines(reload)[1].enabled,false);
    assert.match(engines(reload)[1].detail,/已达上限/);
    rejected(reload,order);
    const mount=options(reload).find(o=>o.command.action==='mount'&&o.command.vehicleId===GARAGE_SECOND);
    assert.ok(mount.enabled);
    const result=send(reload,mount.command);
    assert.ok(result.ok,result.error);
    assert.ok(byId(result.snapshot,GARAGE_SECOND).vehicle.mountSlots.includes(mount.command.slot));
    rejected(reload,mount.command);
    for (const id of ['vehicle.first',GARAGE_RENTAL,'actor.protagonist']) assert.deepEqual(byId(reload.snapshot(),id),byId(fleet,id));
    assert.deepEqual(GameWorld.restore(maps,reload.snapshot()).snapshot(),reload.snapshot());
});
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
        vehicle:{...stock.vehicle,engine:'part.r01.cargo_engine',mainGun:'item.r01.long_cannon',
            maxSp:137,sp:134,mountSlots:['secondaryGun','special']},
    }});
    const game=GameWorld.restore(maps,old);
    const carried=byId(game.snapshot(),stock.id).vehicle;
    assert.equal(carried.sp,134);
    assert.equal(carried.maxSp,120);
    assert.equal(tankDriveReady(carried),false);
    const stop=send(game,{type:'Move',direction:'north'});
    assert.equal(stop.ok,false);assert.match(stop.error,/超载 140 kg.*整备.*卸下 14 SP/);
    assert.deepEqual(GameWorld.restore(maps,game.snapshot()).snapshot(),game.snapshot());
    const unload=send(game,{type:'Equipment',action:'unloadArmor'});
    assert.ok(unload.ok,unload.error);
    const recovered=byId(unload.snapshot,stock.id).vehicle;
    assert.equal(recovered.sp,120);
    assert.equal(vehicleLoad(recovered).remainingKg,0);
    assert.equal(tankDriveReady(recovered),true);
    assert.deepEqual(GameWorld.restore(maps,game.snapshot()).snapshot(),game.snapshot());
});
test('the eight public cars and hidden tank register and name once across all acquisition routes', () => {
    const world=GameWorld.restore(maps,workshopSave());
    const locked=chapterProgress.garageStock.find(row=>row.source==='purchase');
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
    Object.assign(staged.flags,{R02_PUMP_REPAIRED:true,WARD_RESCUED:true,COAL_FURNACE_DEFEATED:true,R01_PLANS:true});
    byId(staged,'inventory.party').inventory.money=10000;
    game=moveToNpc(shop.id,counter.x,counter.y+1,'north');
    assert.ok(!buy(game,locked.id).ok,'a dealer in another town cannot sell the Dune car');
    const ranger=transact(game,'purchase');
    assert.ok(ranger.ok,ranger.error);
    assert.equal(ranger.events.find(event=>event.data.vehicleId)?.data.vehicleId,GARAGE_SECOND);
    const prices=chapterProgress.garageStock.reduce((sum,row)=>sum+row.price,0);
    const cash=byId(game.snapshot(),'inventory.party').inventory.money;
    for(const [index,row] of chapterProgress.garageStock.entries()) {
        const location=maps[row.mapId ?? shop.id];
        const site=location.objects.find(object=>object.id===(row.objectId ?? counter.id));
        const positions=[{x:site.x,y:site.y+1},{x:site.x+1,y:site.y},{x:site.x,y:site.y-1},{x:site.x-1,y:site.y}];
        const point=site.buried ? site : positions.find(point=>passable(location,point,'walk') && interactionInReach(site,point));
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
        assert.equal(entry.position.mapId,location.parentTownId ?? location.id);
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
    assert.equal(snapshot.ecs.entities.filter(row=>row.components.vehicle && !row.components.vehicle.rental).length,
        2+chapterProgress.garageStock.length);
    assert.equal(byId(snapshot,'inventory.party').inventory.money,cash-prices);
    assert.deepEqual(GameWorld.restore(maps,snapshot).snapshot(),snapshot);
});

test('vehicle register: eight numbered bodies survive nicknames and exclude utility vehicles',()=>{
    const {vehicleRegister}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');
    const save=workshopSave(), first=byId(save,'vehicle.first');
    first.vehicle.name='山猫';
    const world=GameWorld.restore(maps,save);
    for (const action of ['purchase','rent']) assert.ok(transact(world,action).ok);
    const rows=vehicleRegister(maps,world.snapshot());
    assert.deepEqual(rows.map(r=>r.label),['01　归途','02　沙脊','03　白栈','04　岬盾','05　弧阶','06　盐垒','07　暮铜','08　磐炉']);
    assert.equal(rows.filter(r=>r.owned).length,1);
    assert.match(rows[0].body,/山猫[\s\S]*锈河[\s\S]*45炮/);
    assert.match(rows[1].body,/林边/);
    assert.match(rows[2].body,/老周.*林护士/);
    assert.match(rows[6].body,/乔临.*鸣沙[\s\S]*480 G/);
    for (const row of rows.slice(1)) {
        const stock=chapterProgress.garageStock.find(r=>r.id===row.template);
        assert.ok(row.label.endsWith(stock.name));
        assert.deepEqual(row.vehicle,stock.vehicle);
    }
});
test('factory plans reveal one lift and a unique hidden tank that can drive back to the surface',()=>{
    const {loadPresentation}=require('./helpers/presentation-loader.cjs');
    const {vehicleRegister,fieldMarkers,equipmentBook}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {fieldTile}=loadPresentation('presentation/shared/FieldProjection.ts');
    const {findRoute}=require('../.logic-build/application/Navigation');
    const {portalAt}=require('../.logic-build/content/definitions/MapDefinition');
    const factory=maps.r01_factory, garage=maps.r01_hidden_garage;
    const view=require('../assets/resources/gameplay/v1/region01.json').views[factory.id];
    const floor=view.layers.find(layer=>layer.name==='Decor');
    const gate=factory.portals.find(p=>p.targetMapId===garage.id);
    const id='vehicle.workshop.redfang', objectId='salvage.r01.redfang';
    const claim={type:'Expedition',action:'acquire',objectId,vehicleId:id};
    assert.deepEqual(Object.values(maps).flatMap(m=>m.portals.filter(p=>p.targetMapId===garage.id)),[gate]);
    const s=workshopSave();
    s.flags.R01_H07_BATTLE=true;
    const plans=factory.objects.find(o=>o.id==='chapter.r01.plans');
    setPosition(s,{mapId:factory.id,x:plans.x,y:plans.y+1,facing:'north'});
    let w=GameWorld.restore(maps,s);
    const player=()=>byId(w.snapshot(),'actor.protagonist');
    const act=command=>{
        const result=send(w,command);
        assert.ok(result.ok,JSON.stringify([command,result.error]));
        if (result.snapshot.pending) act({type:'CommitTransition',transitionId:result.snapshot.pending.id});
        return result;
    };
    const walkTo=(x,y)=>{
        const {position,driver}=player();
        for (const direction of findRoute(maps[position.mapId],position,p=>p.x===x&&p.y===y,driver.mode,w.snapshot().flags))
            act({type:'Move',direction});
    };
    const mark=()=>fieldMarkers(factory,w.snapshot()).find(m=>m.id===gate.id);
    const tile=()=>fieldTile(view,floor,factory,w.snapshot().flags,gate.x,gate.y);
    assert.equal(portalAt(factory,gate,s.flags),undefined);
    assert.equal(tile(),0);
    assert.ok(!mark());
    assert.ok(!JSON.stringify(equipmentBook()).includes('赤牙'));
    const line=act({type:'Interact',objectId:plans.id});
    assert.match(line.events.find(e=>e.data.id===plans.id).data.text,/东南角/);
    w=GameWorld.restore(maps,w.snapshot());
    assert.ok(tile() && mark());
    assert.equal(vehicleRegister(maps,w.snapshot()).length,8);
    assert.equal(send(w,claim).ok,false);
    walkTo(gate.x,gate.y);
    assert.equal(player().position.mapId,garage.id);
    const site=garage.objects.find(o=>o.id===objectId);
    assert.equal(send(w,claim).ok,false);
    walkTo(site.x,site.y+1);
    act({type:'Face',direction:'north'});
    act(claim);
    w=GameWorld.restore(maps,w.snapshot());
    assert.equal(send(w,claim).ok,false);
    assert.ok(!w.fieldObjects().some(o=>o.id===objectId));
    const register=vehicleRegister(maps,w.snapshot());
    assert.equal(register.length,9);
    assert.equal(register.at(-1).label,'09　赤牙');
    assert.ok(register.at(-1).owned);
    const car=byId(w.snapshot(),id).vehicle;
    assert.deepEqual([car.mainGun,car.secondaryGun,car.special],['item.fc.4e','item.machine_gun','item.missile']);
    assert.ok(tankDriveReady(car));
    act({type:'Expedition',action:'board',vehicleId:id});
    walkTo(garage.portals[0].x,garage.portals[0].y);
    assert.equal(player().position.mapId,factory.id);
    const ramp=factory.portals.find(p=>p.targetMapId==='r01_world');
    walkTo(ramp.x,ramp.y);
    w=GameWorld.restore(maps,w.snapshot());
    assert.equal(player().driver.vehicleId,id);
    assert.equal(byId(w.snapshot(),id).position.mapId,'r01_world');
});
test('clinic handover and salvage sites require their local events, then leave a single drivable car',()=>{
    for(const [name,unlock] of [['白栈','WARD_RESCUED'],['岬盾','R02_PUMP_REPAIRED'],['磐炉','COAL_FURNACE_DEFEATED']]){
        const row=chapterProgress.garageStock.find(r=>r.name===name);
        const map=maps[row.mapId],site=map.objects.find(o=>o.id===row.objectId);
        const command={type:'Expedition',action:'acquire',objectId:row.objectId,vehicleId:row.id};
        const save=workshopSave();
        setPosition(save,{x:site.x,y:site.y+1,mapId:row.mapId,facing:'north'});
        const locked=GameWorld.restore(maps,save);
        assert.ok(!send(locked,command).ok);
        assert.ok(!fleetOptions(locked.snapshot(),map,maps,site).some(o=>o.command.vehicleId===row.id));
        save.flags[unlock]=true;
        const game=GameWorld.restore(maps,save);
        const delivered=send(game,command);
        assert.ok(delivered.ok,name+' '+delivered.error);
        const car=byId(delivered.snapshot,row.id);
        assert.equal(car.identity.templateId,row.id);
        assert.equal(car.position.mapId,row.mapId);
        assert.equal(car.vehicle.name,name);
        assert.equal(tankDriveReady(car.vehicle),true);
        const after=GameWorld.restore(maps,delivered.snapshot);
        assert.equal(after.fieldObjects().some(o=>o.id===site.id),row.source==='handover');
        assert.ok(!send(after,command).ok);
        const boarded=send(after,{type:'Expedition',action:'board',vehicleId:row.id});
        assert.ok(boarded.ok,name+' '+boarded.error);
        assert.equal(byId(boarded.snapshot,'actor.protagonist').driver.vehicleId,row.id);
    }
});

test('an old bought model retains its name, SP, mounts and upgrades and cannot register again', () => {
    const stock=chapterProgress.garageStock.find(row=>row.id==='vehicle.workshop.railskate');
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

test('field boarding respects the player footprint, occupied cars and the tow line',()=>{
    const world=GameWorld.restore(maps,workshopSave());
    for (const action of ['purchase','rent']) assert.ok(transact(world,action).ok);
    const s=structuredClone(world.snapshot());
    const here={mapId:town.id,x:20,y:22,facing:'north'};
    setPosition(s,here);
    const hero=byId(s,'actor.protagonist');
    byId(s,'vehicle.first').position={...here};
    byId(s,GARAGE_SECOND).position={...here,x:19,y:20};
    byId(s,GARAGE_RENTAL).position={...here,x:22};
    const choices=()=>boardingVehicles(s,{...town,vehicleFootprint:2}).map(c=>[c.id,c.side]);
    assert.deepEqual(choices(),[[GARAGE_SECOND,'north'],['vehicle.first','here']]);
    assert.deepEqual(boardingVehicles(s,town).map(c=>c.id),['vehicle.first']);
    hero.driver.towedVehicleId=GARAGE_SECOND;
    assert.deepEqual(choices(),[['vehicle.first','here']]);
    delete hero.driver.towedVehicleId;
    s.ecs.entities.push({components:{partyMember:{},driver:{mode:'drive',vehicleId:GARAGE_SECOND}}});
    assert.deepEqual(choices(),[['vehicle.first','here']]);
    hero.driver.mode='drive';
    assert.deepEqual(choices(),[]);
    hero.driver.mode='walk';
    s.flags.R01_HUNTER_START=true;
    delete s.flags.R01_FIRST_TANK;
    assert.deepEqual(choices(),[]);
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

test('a buried tank can be registered on foot from its exact streamed tile without a probe',()=>{
    const path = require('node:path');
    const runtime = path.join(__dirname,'../assets/resources/gameplay/v1');
    const manifest = require(path.join(runtime,'world-chunks.json'));
    const cache = {manifest,get:key=>require(path.join(runtime,manifest.chunks[key]+'.json'))};
    const stock = chapterProgress.garageStock.find(row=>row.id==='vehicle.workshop.sandlark');
    const map = maps[stock.mapId];
    const site = map.objects.find(object=>object.id===stock.objectId);
    assert.ok(site.buried);
    const here = {x:site.x,y:site.y,mapId:map.id,facing:'south'};
    const snapshot = workshopSave();
    const open = save=>GameWorld.restore(maps,save,cache);
    const acquire = {type:'Expedition',action:'acquire',objectId:site.id,vehicleId:stock.id};
    const investigate = {type:'Interact',objectId:site.id};
    const scan = {type:'Expedition',action:'scan'};
    const options = world=>fleetOptions(world.snapshot(),map,maps,site);
    const reject = (world,command)=> {
        const before = world.snapshot();
        const result = send(world,command);
        assert.equal(result.ok,false);
        assert.deepEqual(result.snapshot,before);
        return result;
    };

    const neighbor = [{dx:0,dy:-1,facing:'south',direction:'南'},{dx:-1,dy:0,facing:'east',direction:'东'},
        {dx:0,dy:1,facing:'north',direction:'北'},{dx:1,dy:0,facing:'west',direction:'西'}]
        .find(({dx,dy})=>passable(map,{x:here.x+dx,y:here.y+dy},'walk'));
    assert.ok(neighbor,'the site has a walkable neighboring cell');
    setPosition(snapshot,{...here,x:here.x+neighbor.dx,y:here.y+neighbor.dy,facing:neighbor.facing});
    const probing = structuredClone(snapshot);
    const probe = {instanceId:'probe',templateId:'item.r01.salvage_probe'};
    byId(probing,'inventory.party').inventory.items.push(probe);
    const adjacent = open(probing);
    assert.ok(adjacent.worldTiles());
    assert.deepEqual(options(adjacent),[]);
    assert.match(reject(adjacent,acquire).error,/埋藏格/);
    assert.match(reject(adjacent,investigate).error,/埋藏格/);
    const signal = send(adjacent,scan).events[0].data;
    assert.equal(signal.signalId,site.id);
    assert.ok(signal.text.includes(neighbor.direction+'侧约 1 格'));

    setPosition(probing,here);
    byId(probing,'vehicle.first').position = {...here};
    byId(probing,'actor.protagonist').driver.mode = 'drive';
    const driving = open(probing);
    assert.deepEqual(options(driving),[]);
    reject(driving,acquire);
    reject(driving,investigate);
    assert.match(send(driving,scan).events[0].data.text,/脚下/);

    setPosition(snapshot,here);
    byId(snapshot,'vehicle.first').position = {...here};
    const world = open(snapshot);
    assert.ok(world.nearbyObjects().some(object=>object.id===site.id));
    reject(world,scan);
    assert.ok(send(world,investigate).ok);
    const [offer] = options(world);
    assert.match(offer.label,/挖出并登记/);
    assert.deepEqual(offer.command,acquire);
    const result = send(world,offer.command);
    assert.ok(result.ok,result.error);
    assert.equal(result.events.find(event=>event.data.vehicleId)?.data.vehicleId,stock.id);
    assert.equal(result.snapshot.flags[site.id],true);
    assert.equal(byId(result.snapshot,'actor.protagonist').driver.vehicleId,'vehicle.first');
    assert.equal(byId(result.snapshot,'actor.protagonist').driver.mode,'walk');
    assert.equal(byId(result.snapshot,'inventory.party').inventory.money,byId(snapshot,'inventory.party').inventory.money);
    const parked = byId(result.snapshot,stock.id).position;
    assert.equal(parked.mapId,map.id);
    assert.ok(parked.x!==here.x || parked.y!==here.y,'use an empty berth when the original car occupies the site');
    assert.ok(passable(map,parked,'drive'));
    const car = byId(result.snapshot,stock.id).vehicle;
    assert.deepEqual([car.chassis,car.mainGun,car.ammo,car.sp,car.special,car.specialAmmo],
        ['part.r01.sandlark_chassis','item.first_main_gun',6,24,'item.missile',2]);
    assert.ok(tankDriveReady(car) && car.mountSlots.includes('special'));

    const after = structuredClone(result.snapshot);
    byId(after,'inventory.party').inventory.items.push(probe);
    const reloaded = open(after);
    assert.ok(!reloaded.nearbyObjects().some(object=>object.id===site.id));
    assert.deepEqual(options(reloaded),[]);
    reject(reloaded,acquire);
    assert.equal(send(reloaded,scan).events[0].data.signalId,undefined);

    const legacy = structuredClone(after);
    const old = byId(legacy,stock.id).vehicle;
    Object.assign(old,{chassis:'part.r01.reed_chassis',mountSlots:['mainGun','secondaryGun'],
        mainGun:'item.r01.long_cannon',ammo:9,special:null,armorUpgrade:1});
    delete old.specialAmmo;
    old.maxSp = vehicleLoad(old).armorLimit;
    const migrated = byId(open(legacy).snapshot(),stock.id).vehicle;
    assert.deepEqual(migrated,{...old,chassis:car.chassis,mountSlots:car.mountSlots});

    const command = input => {
        const next = send(reloaded,input);
        assert.ok(next.ok,next.error);
        return next;
    };
    command({type:'Expedition',action:'board',vehicleId:stock.id});
    command({type:'Equipment',action:'unequip',slot:'special'});
    assert.equal(byId(reloaded.snapshot(),stock.id).vehicle.special,null);
    const launcher = byId(reloaded.snapshot(),'inventory.party').inventory.items.find(item=>item.templateId==='item.missile');
    command({type:'Equipment',action:'equip',instanceId:launcher.instanceId});
    assert.equal(byId(reloaded.snapshot(),stock.id).vehicle.specialAmmo,2);

    const encounter = map.objects.find(object=>object.id==='visible.r01.scrap_guard');
    const staged = structuredClone(reloaded.snapshot());
    const nearby = [{dx:0,dy:1,facing:'north'},{dx:0,dy:-1,facing:'south'},{dx:-1,dy:0,facing:'east'},{dx:1,dy:0,facing:'west'}]
        .map(({dx,dy,facing})=>({mapId:map.id,x:encounter.x+dx,y:encounter.y+dy,facing}))
        .find(point=>passable(map,point,'drive') && interactionInReach(encounter,point));
    assert.ok(nearby);
    byId(staged,'actor.protagonist').position=nearby;
    byId(staged,stock.id).position=nearby;
    const fight = open(staged);
    const start = send(fight,{type:'Interact',objectId:encounter.id});
    assert.ok(start.ok,start.error);
    const targetId = start.snapshot.ecs.entities.find(e=>e.components.battleEnemy).components.battleUnit.unitId;
    const shot = send(fight,{type:'BattleAction',battleId:start.snapshot.battle.id,action:{type:'Attack',weapon:'special',targetId}});
    assert.ok(shot.ok,shot.error);
    assert.ok(shot.events.some(event=>event.data.weapon==='special'));
    const fired = byId(shot.snapshot,stock.id).vehicle;
    assert.deepEqual([fired.ammo,fired.specialAmmo],[6,1]);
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
    const {fieldMarkers}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');
    const marker=world=>fieldMarkers(map,world.snapshot()).find(m=>m.id===spot.id);
    assert.equal(marker(game),undefined);
    const signal=send(game,scan).events[0].data;
    assert.match(signal.text,/南侧约 1 格/);
    assert.equal(signal.signalId,spot.id);
    assert.equal(marker(game).name,spot.label);
    assert.equal(game.snapshot().flags[spot.id],undefined);
    assert.deepEqual(marker(GameWorld.restore(maps,game.snapshot())),marker(game));
    assert.equal(send(game,investigate).ok,false);
    send(game,{type:'Move',direction:'south'});
    assert.match(send(game,scan).events[0].data.text,/脚下/);
    for (const [instanceId,missing] of [['scrap.0',2],['scrap.1',1]]) {
        const before = byId(game.snapshot(),'inventory.party').inventory.items;
        const prompt = send(game,investigate).events[0].data;
        assert.match(prompt.text,new RegExp('人物道具还得腾出'+missing+'格'));
        assert.equal(prompt.waitingSupply,true);
        assert.equal(prompt.opened,false);
        assert.equal(marker(GameWorld.restore(maps,game.snapshot())).id,spot.id);
        assert.equal(game.snapshot().flags[spot.id],undefined);
        assert.deepEqual(byId(game.snapshot(),'inventory.party').inventory.items,before);
        assert.ok(send(game,{type:'Party',action:'discardItem',instanceId}).ok);
    }
    const found = send(game,investigate);
    assert.ok(found.ok);
    assert.equal(found.events[0].data.opened,true);
    assert.equal(found.events[0].data.waitingSupply,false);
    assert.equal(game.snapshot().flags[spot.id],true);
    const reloaded=GameWorld.restore(maps,game.snapshot());
    assert.equal(marker(game),undefined);
    assert.equal(marker(reloaded),undefined);
    assert.ok(!reloaded.nearbyObjects().some(o=>o.id===spot.id));
    const empty=send(reloaded,scan).events[0].data;
    assert.match(empty.text,/没有埋藏物/);
    assert.equal(empty.signalId,undefined);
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
    assert.equal(byId(final.snapshot(),'inventory.party').inventory.money,gold+10000);
    assert.ok(send(final,report).ok);
    assert.equal(byId(final.snapshot(),'inventory.party').inventory.money,gold+10000);
});

test('camp entry, reload and exit leave the tow pair outdoors with the same driver and loads',()=>{
    const workshop=GameWorld.restore(maps,workshopSave());
    assert.ok(transact(workshop,'purchase').ok);
    const save=structuredClone(workshop.snapshot());
    const from={mapId:'r01_world',x:58,y:78,facing:'north'};
    setPosition(save,from);
    byId(save,GARAGE_SECOND).position={...from};
    byId(save,'vehicle.first').position={...from,x:57};
    let world=GameWorld.restore(maps,save);
    const run=c=>{
        const r=send(world,c);
        assert.ok(r.ok,r.error);
        if (r.snapshot.pending) run({type:'CommitTransition',transitionId:r.snapshot.pending.id});
    };
    run({type:'Expedition',action:'board',vehicleId:GARAGE_SECOND});
    run({type:'Expedition',action:'tow',vehicleId:'vehicle.first'});
    run({type:'ChangeTravelMode',mode:'walk'});
    run({type:'Face',direction:'north'});
    const before=world.snapshot();
    run({type:'Interact',objectId:'landmark.r01.south_village'});
    assert.equal(world.snapshot().map.mapId,'r01_camp_south');
    world=GameWorld.restore(maps,JSON.parse(JSON.stringify(world.snapshot())));
    run({type:'Move',direction:'south'});
    assert.equal(world.snapshot().map.mapId,'r01_world');
    for (const id of [GARAGE_SECOND,'vehicle.first'])
        assert.deepEqual(byId(world.snapshot(),id),byId(before,id));
    run({type:'ChangeTravelMode',mode:'drive'});
    const driver=byId(world.snapshot(),'actor.protagonist').driver;
    assert.equal(driver.vehicleId,GARAGE_SECOND);
    assert.equal(driver.towedVehicleId,'vehicle.first');
});

function winchFleet(){
    const workshop=GameWorld.restore(maps,workshopSave());
    assert.ok(transact(workshop,'purchase').ok);
    const s=structuredClone(workshop.snapshot());
    const mapId='r06_freight',pose=(x,y)=>({x,y,mapId,facing:'west'});
    setPosition(s,pose(8,12));s.map.safeDistance=12;
    byId(s,'actor.protagonist').driver.mode='drive';
    const first=byId(s,'vehicle.first'),second=byId(s,GARAGE_SECOND);
    first.position=pose(8,12);second.position=pose(15,12);
    damageVehiclePart(second.vehicle,'engine');damageVehiclePart(second.vehicle,'engine');
    byId(s,'inventory.party').inventory.items.push({templateId:'item.falls.line',instanceId:'test.winch'});
    return {s,pose,cmd:{type:'Expedition',action:'winch',sourceId:'vehicle.first',vehicleId:GARAGE_SECOND}};
}
test('the falls winch follows a nine-step detour, preserves the stopped tank, then survives travel, reload and release',()=>{
    const {s,cmd}=winchFleet(),game=GameWorld.restore(maps,s);
    const [target]=rescueLineTargets(game.snapshot(),maps.r06_freight).targets;
    assert.match(target.detail,/东侧约 7 格.*\n沿车道 9 格/);
    const result=send(game,cmd);
    assert.ok(result.ok,result.error);
    const get=s=>byId(s,GARAGE_SECOND);
    assert.deepEqual(get(result.snapshot).position,target.pull.position);
    assert.deepEqual(get(result.snapshot).vehicle,get(s).vehicle);
    assert.deepEqual(byId(result.snapshot,'inventory.party'),byId(s,'inventory.party'));
    assert.equal(send(game,cmd).ok,false);
    assert.ok(send(game,{type:'Move',direction:'west'}).ok);
    const loaded=GameWorld.restore(maps,game.snapshot());
    assert.equal(byId(loaded.snapshot(),'actor.protagonist').driver.towedVehicleId,GARAGE_SECOND);
    assert.deepEqual(get(loaded.snapshot()).position,byId(result.snapshot,'vehicle.first').position);
    assert.equal(byId(loaded.snapshot(),'vehicle.first').position.x,7);
    assert.ok(send(loaded,{type:'Expedition',action:'releaseTow'}).ok);
    const after=loaded.snapshot();
    assert.equal(byId(after,'actor.protagonist').driver.towedVehicleId,undefined);
    assert.deepEqual(get(after).vehicle,get(s).vehicle);
    assert.notDeepEqual(get(after).position,byId(after,'vehicle.first').position);
    assert.ok(rescueLineTargets(after,maps.r06_freight).targets[0].pull);
});

test('the falls winch will not pull through a portal, a closed gate, an unloaded tile, another car or out of range',()=>{
    const {s,pose,cmd}=winchFleet();
    const first=byId(s,'vehicle.first'),hero=byId(s,'actor.protagonist'),target=byId(s,GARAGE_SECOND);
    first.position=pose(20,14);hero.position=pose(20,14);target.position=pose(24,14);
    const world=GameWorld.restore(maps,s),before=world.snapshot();
    assert.match(send(world,cmd).error,/车道不通/);
    assert.deepEqual(world.snapshot(),before);
    const drive=Array(45).fill(0);drive.fill(1,15,30);
    const road={...maps.r06_freight,width:15,height:3,drive,walk:drive,objects:[],portals:[],gates:[]};
    const plan=(map=road,collision)=>rescueLineTargets(s,map,collision).targets.find(t=>t.id===GARAGE_SECOND).pull;
    first.position=pose(1,1);hero.position=pose(1,1);target.position=pose(13,1);
    assert.equal(plan().distance,12);
    target.position=pose(14,1);assert.equal(plan(),undefined);
    target.position=pose(8,1);
    assert.equal(plan({...road,portals:[{x:4,y:1}]}),undefined);
    const gate={...road,gates:[{x:5,y:1,width:1,height:1,requiresFlag:'winch.pass',text:'闸门'}]};
    assert.equal(plan(gate),undefined);s.flags['winch.pass']=true;assert.equal(plan(gate).distance,7);
    assert.equal(plan(road,{canOccupy:(x,y)=>x===6?'unloaded':y===1?'passable':'blocked',cell:()=>0}),undefined);
    const obstacle=structuredClone(target);
    obstacle.identity.persistentId='vehicle.blocker';obstacle.position=pose(3,1);
    s.ecs.entities.push({components:obstacle});
    assert.equal(plan(),undefined);
});

test('the falls winch rechecks source cargo, driver, rental, engine and target eligibility on confirmation',()=>{
    for(const change of [
        (s,c)=>c.sourceId=GARAGE_SECOND,
        (s,c)=>c.vehicleId='vehicle.first',
        s=>byId(s,'inventory.party').inventory.items.at(-1).ownerId=GARAGE_SECOND,
        s=>byId(s,'actor.protagonist').driver.mode='walk',
        s=>byId(s,GARAGE_SECOND).vehicle.partDamage={},
        s=>byId(s,GARAGE_SECOND).position={...town.spawns.garage,mapId:town.id},
        s=>byId(s,'vehicle.first').vehicle.wear=40,
    ]){
        const {s,cmd}=winchFleet();change(s,cmd);
        const world=GameWorld.restore(maps,s),before=world.snapshot();
        const result=send(world,cmd);
        assert.equal(result.ok,false,JSON.stringify(result.events));
        assert.deepEqual(world.snapshot(),before);
    }
    const {s}=winchFleet();
    const car=byId(s,GARAGE_SECOND);
    car.vehicle.rental=true;assert.equal(rescueLineTargets(s,maps.r06_freight).targets.length,0);
    delete car.vehicle.rental;
    s.ecs.entities.push({components:{driver:{mode:'drive',vehicleId:GARAGE_SECOND}}});
    assert.match(rescueLineTargets(s,maps.r06_freight).targets[0].detail,/驾驶员下车/);
});

test('a rental cannot keep either one-time reward from the radio desk or the winch crew',()=>{
    const shopWorld=GameWorld.restore(maps,workshopSave());
    const rental=transact(shopWorld,'rent');
    assert.ok(rental.ok,rental.error);
    for(const [mapId,x,y,objectId,action,reason] of [
        ['r11_tower',12,10,'npc.r11.radio','takeTuner',/报务台/],
        ['r11_falls',16,12,'npc.r11.crane','takeLine',/吊机/],
    ]){
        const s=structuredClone(rental.snapshot);
        Object.assign(s.flags,{TOWER_SILENT:true,FALLS_SAVED:true,FALLS_MEDICINE:true,FALLS_PEOPLE:true});
        const pos={x,y,mapId,facing:'north'};
        setPosition(s,pos);
        byId(s,'actor.protagonist').driver.vehicleId=GARAGE_RENTAL;
        byId(s,GARAGE_RENTAL).position={...pos};
        const game=GameWorld.restore(maps,s),before=game.snapshot();
        assert.match(send(game,{type:'Interact',objectId,action}).error,reason);
        assert.deepEqual(game.snapshot(),before);
    }
});
