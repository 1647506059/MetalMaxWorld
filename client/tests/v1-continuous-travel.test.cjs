const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { continuousPoint } = require('../.logic-build/simulation/Movement');
const { HERO, TANK } = require('../.logic-build/simulation/contracts/Contracts');

function worldMaps() {
    const map = {
        id:'r01_world', sceneKey:'World', title:'Field', width:12, height:12, tileSize:32, contentVersion:'motion-test',
        walk:Array(144).fill(1), drive:Array(144).fill(1), vehicleFootprint:2,
        spawns:{from_factory:{x:2,y:2,facing:'south'}}, portals:[], objects:[], safeZones:[],
        encounterRules:{minSteps:100, maxSteps:300, chance:0, graceSteps:6},
        encounterZones:[{id:'field',x:0,y:0,width:12,height:12,enabled:true,tableId:'encounter.r01.wilderness',backgroundKey:'bg'}],
    };
    return {[map.id]:map};
}

function position(world,id=HERO) {
    return world.snapshot().ecs.entities.find(e=>e.components.identity.persistentId===id).components.position;
}

function send(world,command) {
    const result=world.dispatch(world.snapshot().commandSequence+1,command);
    assert.equal(result.ok,true,result.error);
    return result;
}

function advance(world,direction,distance=.25) {
    return send(world,{type:'Step',direction,distance});
}

test('facing stops in place and mid-cell saves restore both the party position and travelled distance',()=>{
    const maps=worldMaps();
    let world=new GameWorld(maps);
    assert.deepEqual(continuousPoint(position(world)),{x:2,y:2});
    send(world,{type:'Face',direction:'east'});
    assert.equal(position(world).facing,'east');
    assert.deepEqual(continuousPoint(position(world)),{x:2,y:2});
    advance(world,'east');advance(world,'east');advance(world,'east');
    assert.deepEqual(continuousPoint(position(world)),{x:2.75,y:2});
    assert.deepEqual(position(world),position(world,TANK));
    assert.equal(world.snapshot().map.movedDistance,0);
    assert.equal(world.snapshot().map.encounterDistance,0);
    const stopped=JSON.parse(JSON.stringify(world.snapshot()));
    world=GameWorld.restore(maps,stopped);
    assert.deepEqual(world.snapshot(),stopped);
    send(world,{type:'Face',direction:'north'});
    assert.deepEqual(continuousPoint(position(world)),{x:2.75,y:2});
    advance(world,'north');
    assert.deepEqual(continuousPoint(position(world)),{x:2.75,y:1.75});
    assert.equal(world.snapshot().map.movedDistance,1);
    assert.equal(world.snapshot().map.encounterDistance,1);
    const parked=position(world,TANK);
    send(world,{type:'ChangeTravelMode',mode:'walk'});
    assert.deepEqual(position(world),parked,'dismount from the exact parked position');
    assert.deepEqual(position(world,TANK),parked);
    advance(world,'west');
    assert.deepEqual(continuousPoint(position(world)),{x:2.5,y:1.75});
    assert.deepEqual(position(world,TANK),parked);
    const malformed=JSON.parse(JSON.stringify(world.snapshot()));
    malformed.ecs.entities[0].components.position.offsetX=0.5;
    assert.throws(()=>GameWorld.restore(maps,malformed),/Invalid saved map offset/);
});

test('story cells trigger on entry while partial steps keep ordinary collision and tile distances',()=>{
    const maps=worldMaps(), map=maps.r01_world;
    map.objects.push({id:'story.threshold',kind:'story',x:3,y:2,width:1,height:1,label:'Threshold',flag:'reached'});
    // Only the outer row of the 2×2 tank will hit this obstacle.
    map.drive[3*map.width+5]=0;
    const world=new GameWorld(maps);
    advance(world,'east');
    assert.equal(world.snapshot().flags.reached,undefined);
    assert.equal(world.snapshot().map.movedDistance,0);
    const entered=advance(world,'east');
    assert.equal(entered.snapshot.flags.reached,true);
    assert.equal(entered.snapshot.map.movedDistance,0);
    assert.equal(entered.events.filter(e=>e.type==='Story').length,1);
    advance(world,'east');
    const stop=advance(world,'east',.4);
    assert.deepEqual(continuousPoint(position(world)),{x:3,y:2});
    assert.equal(stop.snapshot.map.movedDistance,1);
    assert.equal(stop.events.find(e=>e.type==='Blocked').data.x,4);
    assert.match(stop.events.find(e=>e.type==='Blocked').data.text,/2×2/);
    advance(world,'west');
    assert.deepEqual(continuousPoint(position(world)),{x:2.75,y:2});
});
