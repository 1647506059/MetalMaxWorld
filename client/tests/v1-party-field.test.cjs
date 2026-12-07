const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterProgress } = require('../.logic-build/content/definitions/ChapterProgress');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { damageVehiclePart, vehiclePartCondition } = require('../.logic-build/simulation/systems/VehicleSystem');
const byId = (s, id) => s.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence+1,command);
const mechanic='actor.companion.mechanic', fighter='actor.companion.fighter';
function fixture() {
    const id='r01_world';
    const maps={ [id]:{id,title:'收容站测试场',sceneKey:id,contentVersion:'party.fixture',
        width:14,height:14,tileSize:16,vehicleFootprint:1,walk:Array(196).fill(1),drive:Array(196).fill(1),portals:[],encounterZones:[],
        spawns:{from_factory:{x:4,y:5,facing:'north'},garage:{x:5,y:5,facing:'north'}},
        objects:[
            {id:'fixture.mechanic',label:'机械师试验对象',kind:'facility',x:4,y:5,width:1,height:1,recruitment:'mechanic'},
            {id:'fixture.fighter',label:'格斗家试验对象',kind:'facility',x:4,y:5,width:1,height:1,recruitment:'fighter'},
            {id:'fixture.aid',label:'急救点',kind:'facility',x:4,y:5,width:1,height:1,recoveryPoint:true},
            {id:'facility.r01.vehicle',label:'工坊',kind:'facility',x:4,y:5,width:1,height:1},
        ]} };
    const state=structuredClone(new GameWorld(maps).snapshot());
    state.flags.R01_HOME=true;
    const hero=byId(state,'actor.protagonist');
    hero.driver.mode='walk';
    hero.actor.level=4;
    byId(state,'inventory.party').inventory.money=900;
    return {maps,world:GameWorld.restore(maps,state)};
}
test('formal recruitment opens the next role, preserves one driver per vehicle and keeps roster state', () => {
    const {maps,world}=fixture();
    const recruit=(id)=>send(world,{type:'Party',action:'recruit',objectId:id});
    assert.equal(recruit('fixture.fighter').ok,false);
    assert.ok(recruit('fixture.mechanic').ok);
    assert.ok(recruit('fixture.fighter').ok);
    assert.equal(recruit('fixture.fighter').ok,false);
    const recruited = world.snapshot();
    for (const { id, flag, maxHp, drivingTalent, footTalent, levelBehind } of Object.values(chapterProgress.partyMembers)) {
        assert.equal(recruited.flags[flag], true);
        assert.deepEqual(byId(recruited, id).actor, {
            hp: maxHp, maxHp, level: Math.max(1, byId(recruited, 'actor.protagonist').actor.level - levelBehind),
            drivingTalent, footTalent,
        });
    }
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    assert.equal(send(world,{type:'Party',action:'assign',memberId:mechanic,vehicleId:'vehicle.first'}).ok,false);
    const assignment=send(world,{type:'Party',action:'assign',memberId:mechanic,vehicleId:GARAGE_SECOND});
    assert.ok(assignment.ok,assignment.error);
    assert.equal(send(world,{type:'Party',action:'assign',memberId:fighter,vehicleId:GARAGE_SECOND}).ok,false);
    assert.equal(send(world,{type:'Expedition',action:'board',vehicleId:GARAGE_SECOND}).ok,false);
    assert.ok(send(world,{type:'Move',direction:'south'}).ok);
    const current=world.snapshot();
    assert.deepEqual(byId(current,GARAGE_SECOND).position,byId(current,mechanic).position);
    assert.equal(byId(current,fighter).driver.mode,'walk');
    assert.deepEqual(GameWorld.restore(maps,current).snapshot(),current);
});
test('inventory follows its holder and rejects cross-type transfers, full bins and important discards', () => {
    const {maps,world}=fixture();
    for (const id of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId:id}).ok);
    const staged=structuredClone(world.snapshot());
    byId(staged,mechanic).actor.hp=16;
    const bag=byId(staged,'inventory.party').inventory;
    bag.items.push({instanceId:'move.heal',templateId:'item.heal'},
        {instanceId:'move.quest',templateId:'item.parts_list'});
    for(let i=0;i<8;i++) bag.items.push({instanceId:'full.'+i,templateId:'item.heal',ownerId:fighter});
    const game=GameWorld.restore(maps,staged);
    const transfer=ownerId=>send(game,{type:'Party',action:'moveItem',instanceId:'move.heal',ownerId});
    assert.equal(transfer(fighter).ok,false);
    assert.equal(transfer('vehicle.first').ok,false);
    assert.equal(send(game,{type:'Party',action:'discardItem',instanceId:'move.quest'}).ok,false);
    assert.ok(transfer(mechanic).ok);
    const equipped=game.snapshot();
    assert.equal(byId(equipped,'inventory.party').inventory.items.find(item=>item.instanceId==='move.heal').ownerId,mechanic);
    assert.deepEqual(GameWorld.restore(maps,equipped).snapshot(),equipped);
    assert.ok(send(game,{type:'Party',action:'useItem',instanceId:'move.heal'}).ok);
    assert.ok(byId(game.snapshot(),mechanic).actor.hp>16);
    assert.ok(send(game,{type:'Party',action:'discardItem',instanceId:'full.0'}).ok);
    assert.equal(byId(game.snapshot(),'inventory.party').inventory.items.some(item=>item.instanceId==='full.0'),false);
});

test('batch boarding uses available vehicles and batch disembarking keeps their parked locations', () => {
    const {maps,world}=fixture();
    for (const id of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId:id}).ok);
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    const staged=structuredClone(world.snapshot());
    const lead=byId(staged,'actor.protagonist');
    for (const id of [mechanic,fighter]) byId(staged,id).position={...lead.position};
    byId(staged,GARAGE_SECOND).position={...lead.position,x:lead.position.x+1};
    const game=GameWorld.restore(maps,staged);
    const form=mode=>send(game,{type:'Party',action:'formation',mode});
    const mounted=form('drive');
    assert.ok(mounted.ok,mounted.error);
    assert.equal(byId(mounted.snapshot,'actor.protagonist').driver.mode,'drive');
    assert.equal(byId(mounted.snapshot,mechanic).driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(mounted.snapshot,fighter).driver.mode,'walk');
    assert.deepEqual(GameWorld.restore(maps,mounted.snapshot).snapshot(),mounted.snapshot);
    const parked=byId(mounted.snapshot,GARAGE_SECOND).position;
    const foot=form('walk');
    assert.ok(foot.ok,foot.error);
    assert.equal(byId(foot.snapshot,mechanic).driver.mode,'walk');
    assert.equal(byId(foot.snapshot,'actor.protagonist').driver.mode,'walk');
    assert.deepEqual(byId(foot.snapshot,GARAGE_SECOND).position,parked);
});

test('the mechanic repairs a damaged part once, and carrying a fallen companion enables aid', () => {
    const {maps,world}=fixture();
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.fighter'}).ok);
    const state=structuredClone(world.snapshot());
    const injury=byId(state,fighter);
    injury.partyMember.recovery='down'; injury.actor.hp=0;
    injury.position=injury.partyMember.home;
    const tank=byId(state,'vehicle.first');
    damageVehiclePart(tank.vehicle,'control');
    damageVehiclePart(tank.vehicle,'engine');
    damageVehiclePart(tank.vehicle,'engine');
    byId(state,'inventory.party').inventory.items.push({instanceId:'fixture.scrap',templateId:'item.scrap'},
        {instanceId:'fixture.tools',templateId:'item.r01.repair_kit'});
    const play=GameWorld.restore(maps,state);
    assert.equal(send(play,{type:'Party',action:'service',vehicleId:'vehicle.first',slot:'engine',toolId:'fixture.tools'}).ok,false);
    assert.ok(send(play,{type:'Party',action:'service',vehicleId:'vehicle.first',slot:'control',toolId:'fixture.tools'}).ok);
    assert.equal(vehiclePartCondition(byId(play.snapshot(),'vehicle.first').vehicle,'control'),undefined);
    assert.deepEqual(byId(play.snapshot(),'inventory.party').inventory.items.filter(item=>item.instanceId.startsWith('fixture.')),
        [{instanceId:'fixture.scrap',templateId:'item.scrap'}]);
    assert.equal(send(play,{type:'Party',action:'revive',objectId:'fixture.aid'}).ok,false);
    assert.ok(send(play,{type:'Party',action:'carry',memberId:fighter}).ok);
    assert.ok(send(play,{type:'Party',action:'revive',objectId:'fixture.aid'}).ok);
    const revived=byId(play.snapshot(),fighter);
    assert.equal(revived.actor.hp,revived.actor.maxHp);
    assert.equal(revived.partyMember.recovery,undefined);
});
