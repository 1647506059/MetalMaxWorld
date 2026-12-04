const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GARAGE_SECOND, GARAGE_RENTAL, fleetOptions } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { chapterProgress } = require('../.logic-build/content/definitions/ChapterProgress');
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
    const actions = ['purchase', 'rent', 'engine', 'shellRack'];
    const offers = fleetOptions(before, shop, maps, counter);
    for (const action of actions) {
        const offer = offers.find(option => option.command.action === action);
        const { price } = workshopServices[action];
        assert.equal(offer.enabled, true);
        assert.ok(offer.detail.endsWith(price ? price + 'G' : '免费'));
        const result = transact(world, action);
        assert.ok(result.ok, result.error);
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
    const remaining = byId(before, 'inventory.party').inventory.money - actions.reduce((total, action) => total + workshopServices[action].price, 0);
    assert.equal(byId(stock, 'inventory.party').inventory.money, remaining);
    assert.equal(transact(world, 'purchase').ok, false);
    assert.deepEqual(world.snapshot(), stock);
    assert.deepEqual(GameWorld.restore(maps, stock).snapshot(), stock);
    assert.ok(transact(world, 'return').ok);
    assert.equal(byId(world.snapshot(), GARAGE_RENTAL), undefined);
    assert.equal(byId(world.snapshot(), 'inventory.party').inventory.money, remaining - workshopServices.return.price);
});
test('six progressively unlocked original models can be bought and saved alongside the two earlier owned cars', () => {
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
    assert.ok(transact(game,'purchase').ok);
    const prices=chapterProgress.garageStock.reduce((sum,row)=>sum+row.price,0);
    const cash=byId(game.snapshot(),'inventory.party').inventory.money;
    for(const row of chapterProgress.garageStock) {
        const result=buy(game,row.id);
        assert.ok(result.ok,row.name+': '+result.error);
        assert.equal(byId(result.snapshot,row.id).vehicle.name,row.name);
        assert.equal(buy(game,row.id).ok,false);
    }
    const snapshot=game.snapshot();
    assert.equal(snapshot.ecs.entities.filter(row=>row.components.vehicle && !row.components.vehicle.rental).length,8);
    assert.equal(byId(snapshot,'inventory.party').inventory.money,cash-prices);
    assert.deepEqual(GameWorld.restore(maps,snapshot).snapshot(),snapshot);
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
test('public transport requires an earlier visit and leaves the parked tank in its town', () => {
    const snapshot = workshopSave();
    setPosition(snapshot, { ...town.spawns.gate_safe, mapId: town.id });
    const trip = {type:'Expedition',action:'route',transport:'road',destination:'r01_pine'};
    assert.equal(send(GameWorld.restore(maps,snapshot),trip).ok,false);
    snapshot.returnPoints.r01_pine = { ...maps.r01_pine.spawns.gate_safe, mapId:'r01_pine', travelMode:'walk' };
    const world = GameWorld.restore(maps,snapshot);
    const turn = send(world,trip);
    assert.ok(turn.ok,turn.error);
    assert.equal(turn.snapshot.pending.targetMapId,'r01_pine');
    assert.ok(send(world,{type:'CommitTransition',transitionId:turn.snapshot.pending.id}).ok);
    assert.equal(world.snapshot().map.mapId,'r01_pine');
    assert.deepEqual(byId(world.snapshot(),'vehicle.first').position,byId(snapshot,'vehicle.first').position);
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
