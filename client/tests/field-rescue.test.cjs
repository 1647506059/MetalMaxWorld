const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { canReviveOnField } = require('../.logic-build/simulation/systems/PartySystem');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { HERO, INVENTORY, TANK } = require('../.logic-build/simulation/contracts/Contracts');

const mechanic = 'actor.companion.mechanic';
const fighter = 'actor.companion.fighter';
const site = 'r01_world';
const dest = 'rescue_test_destination';
const byId = (snapshot,id) => snapshot.ecs.entities.find(row=>row.components.identity?.persistentId===id).components;
const usePill = (targetId=mechanic) => ({type:'Party',action:'useItem',instanceId:'rescue.1',targetId});
const send = (world,command) => world.dispatch(world.snapshot().commandSequence+1,command);
function step(world,command) {
    const result = send(world,command);
    assert.ok(result.ok,result.error);
    return result;
}
function reject(world,command,reason) {
    const before = world.snapshot();
    const result = send(world,command);
    assert.equal(result.ok,false);
    assert.match(result.error,reason);
    assert.deepEqual(world.snapshot(),before);
}
function fixture() {
    const makeMap = id => ({
        id, title:id, sceneKey:id, contentVersion:'field-rescue.fixture', width:14, height:14,
        tileSize:16, vehicleFootprint:1, walk:Array(196).fill(1), drive:Array(196).fill(1),
        portals:[], encounterZones:[], objects:[],
        spawns:{from_factory:{x:4,y:5,facing:'north'},garage:{x:5,y:5,facing:'north'}},
    });
    const maps = {[site]:makeMap(site),[dest]:makeMap(dest)};
    maps[site].portals.push({id:'fixture.exit',x:4,y:3,targetMapId:dest,
        targetSpawnId:'from_factory',returnSpawnId:'from_factory'});
    for (const [id,label,recruitment] of [['fixture.mechanic','温缆','mechanic'],['fixture.fighter','乔临','fighter']]) {
        maps[site].objects.push({id,kind:'facility',label,recruitment,x:4,y:5,width:1,height:1});
    }
    maps[site].objects.push({id:'fixture.aid',kind:'facility',label:'急救点',recoveryPoint:true,x:4,y:5,width:1,height:1},
        {id:'facility.r01.vehicle',kind:'facility',label:'工坊',x:4,y:5,width:1,height:1});
    const initial = structuredClone(new GameWorld(maps).snapshot());
    initial.flags.R01_HOME = true;
    byId(initial,HERO).driver.mode = 'walk';
    byId(initial,INVENTORY).inventory.money = 900;
    const world = GameWorld.restore(maps,initial);
    for (const objectId of ['fixture.mechanic','fixture.fighter']) step(world,{type:'Party',action:'recruit',objectId});
    step(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'});
    const save = structuredClone(world.snapshot());
    const patient = byId(save,mechanic);
    Object.assign(patient.actor,{hp:0,maxHp:63,corrosion:2});
    patient.partyMember.recovery = 'down';
    patient.position = {...byId(save,HERO).position,x:5};
    byId(save,INVENTORY).inventory.items = [
        {templateId:'item.fc.b1',instanceId:'rescue.1'},
        {templateId:'item.fc.b1',instanceId:'rescue.2',ownerId:mechanic},
    ];
    return {maps,save,patient};
}

test('a nearby fallen companion recovers on foot, keeps their equipment stock, and follows after reload',()=>{
    const {maps,save,patient} = fixture();
    const leader = byId(save,HERO);
    assert.ok(canReviveOnField(leader.position,'walk',patient));
    const world = GameWorld.restore(maps,save);
    const before = world.snapshot();
    const result = step(world,usePill());
    const rescued = byId(result.snapshot,mechanic);
    assert.equal(rescued.actor.hp,32);
    assert.equal(rescued.actor.corrosion,undefined);
    assert.equal(rescued.partyMember.recovery,undefined);
    assert.deepEqual(rescued.partyMember.home,patient.partyMember.home);
    assert.deepEqual(rescued.driver,{actorId:mechanic,mode:'walk',vehicleId:''});
    assert.deepEqual(byId(result.snapshot,GARAGE_SECOND),byId(before,GARAGE_SECOND));
    assert.deepEqual(byId(result.snapshot,INVENTORY).inventory.items,[{templateId:'item.fc.b1',instanceId:'rescue.2',ownerId:mechanic}]);
    assert.deepEqual(result.snapshot.random,before.random);
    assert.equal(result.snapshot.map.encounterDistance,before.map.encounterDistance);
    assert.equal(result.events.find(event=>event.data.partyAction==='inventory').data.text,'主角用再生丸救起温缆，恢复 32 HP。');
    const reloaded = GameWorld.restore(maps,result.snapshot);
    const next = step(reloaded,{type:'Move',direction:'north'}).snapshot;
    const p = byId(next,mechanic).position;
    const l = byId(next,HERO).position;
    assert.ok(Math.abs(l.x-p.x)+Math.abs(l.y-p.y)<=1);
});

test('invalid rescue targets and incapacitated item holders preserve every pill',()=>{
    const {maps,save,patient} = fixture();
    const world = GameWorld.restore(maps,save);
    for (const id of [fighter,HERO,TANK,'missing']) reject(world,usePill(id),/队员/);
    reject(world,{...usePill(),instanceId:'rescue.2'},/持有/);
    patient.position.x = 8;
    reject(GameWorld.restore(maps,save),usePill(),/靠近/);
    patient.position = {...byId(save,HERO).position,mapId:dest};
    reject(GameWorld.restore(maps,save),usePill(),/靠近/);
    patient.position = {...byId(save,HERO).position,x:5};
    byId(save,HERO).driver.mode = 'drive';
    reject(GameWorld.restore(maps,save),usePill(),/下车/);
});

test('a carried companion crosses a real transition and can recover from a legacy displaced save',()=>{
    const {maps,save,patient} = fixture();
    const world = GameWorld.restore(maps,save);
    step(world,{type:'Party',action:'carry',memberId:mechanic});
    step(world,{type:'Move',direction:'north'});
    const pending = step(world,{type:'Move',direction:'north'}).snapshot.pending;
    assert.ok(pending && pending.targetMapId===dest);
    const crossed = step(world,{type:'CommitTransition',transitionId:pending.id}).snapshot;
    const follower = byId(crossed,mechanic);
    assert.equal(follower.partyMember.recovery,'carried');
    assert.equal(follower.position.mapId,dest);
    assert.ok(step(GameWorld.restore(maps,crossed),usePill()).ok);
    const displaced = structuredClone(crossed);
    byId(displaced,mechanic).position = patient.partyMember.home;
    const revived = step(GameWorld.restore(maps,displaced),usePill()).snapshot;
    assert.equal(byId(revived,mechanic).position.mapId,dest);
    assert.ok(GameWorld.restore(maps,revived));
});

test('reviving a carried ally while driving requires a walkable tile nearby',()=>{
    const {maps,save,patient} = fixture();
    const leader = byId(save,HERO);
    leader.driver.mode = 'drive';
    leader.position = {...leader.position,x:9,y:8};
    byId(save,TANK).position = {...leader.position};
    patient.position = {...patient.position,x:10};
    patient.partyMember.recovery = 'carried';
    const map = maps[site];
    const x = leader.position.x, y = leader.position.y;
    for (const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]) map.walk[(y+dy)*map.width+x+dx] = 0;
    assert.ok(canReviveOnField(leader.position,'drive',patient));
    reject(GameWorld.restore(maps,save),usePill(),/落脚/);
    map.walk[y*map.width+x+1] = 1;
    const revived = step(GameWorld.restore(maps,save),usePill()).snapshot;
    assert.deepEqual(byId(revived,mechanic).position,{...leader.position,x:x+1});
    assert.equal(byId(revived,mechanic).driver.mode,'walk');
    assert.equal(byId(revived,HERO).driver.mode,'drive');
    assert.deepEqual(byId(revived,TANK),byId(save,TANK));
    assert.deepEqual(GameWorld.restore(maps,revived).snapshot(),revived);
});
