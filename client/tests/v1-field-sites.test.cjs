const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { passable } = require('../.logic-build/content/definitions/MapDefinition');
const { findRoute } = require('../.logic-build/application/Navigation');
const manifest = require('../assets/maps/world_r01_streamed/world-manifest.json');
const { maps } = require('../tools/export-v1-content.cjs').build();
const field = maps.r01_world;
const anchor = field.spawns.from_factory;
const vector = { north: [0,-1], east: [1,0], south:[0,1], west:[-1,0] };
const state = (w,key) => w.snapshot().ecs.entities.find(e=>e.components[key]).components[key];
const pos = w => w.snapshot().ecs.entities.find(e=>e.components.driver).components.position;
const vehiclePos = w => w.snapshot().ecs.entities.find(e=>e.components.vehicle).components.position;
const commands = (w,c) => {
    const result=w.dispatch(w.snapshot().commandSequence+1,c);
    assert.equal(result.ok,true,JSON.stringify(c)+': '+result.error);
    return result;
};
function fieldCheckpoint(position,mode='drive',parked=position,hp=7) {
    const { r01_lab, ...oldMaps } = maps;
    const s = JSON.parse(JSON.stringify(new GameWorld(oldMaps).snapshot()));
    s.flags.R01_HOME=true; s.flags.R01_FATHER_NEWS=true;
    const hero=s.ecs.entities.find(e=>e.components.driver).components;
    hero.actor.hp=hp; hero.driver.mode=mode;
    hero.position={...position,mapId:field.id,facing:'east'};
    s.ecs.entities.find(e=>e.components.vehicle).components.position={...parked,mapId:field.id,facing:'east'};
    return GameWorld.restore(maps,s);
}
function travel(w,goal) {
    const map=maps[w.snapshot().map.mapId];
    for(const direction of findRoute(map,pos(w),goal,state(w,'driver').mode)) {
        const result = commands(w,{type:'Move',direction});
        assert.ok(result.events.some(e=>e.type==='Moved'),JSON.stringify(result.events));
        if (w.snapshot().battle) {
            const id=w.snapshot().battle.id;
            for(let turn=0;turn<30&&w.snapshot().battle.phase==='command';turn++)
                commands(w,{type:'BattleAction',battleId:id,action:{type:'Flee'}});
            assert.equal(w.snapshot().battle.outcome,'fled');
            commands(w,{type:'FinishBattle',battleId:id});
        }
    }
}
function commit(w) { commands(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id}); }
const reach = object => p=>p.x>=object.x-1&&p.x<=object.x+object.width&&p.y>=object.y-1&&p.y<=object.y+object.height;
function endpoint(from,goal,mode) {
    let x=from.x,y=from.y;
    for(const dir of findRoute(field,from,goal,mode)){x+=vector[dir][0];y+=vector[dir][1];}
    return {x,y};
}
test('all seven authored waystations restore HP, and every field cache is reachable on foot and awards only once across reloads',()=>{
    const stations=manifest.objectIndex.filter(o=>o.kind==='waystation');
    assert.equal(stations.length,7);
    const sites=field.objects.filter(o=>['salvage','foot-cache'].includes(o.fieldAction));
    assert.ok(sites.length>=7);
    for(const source of stations) {
        const o=field.objects.find(o=>o.id===source.id);
        assert.equal(o.fieldAction,'rest');
        const point=endpoint(anchor,reach(o),'drive'), w=fieldCheckpoint(point);
        commands(w,{type:'Interact',objectId:o.id});
        assert.equal(state(w,'actor').hp,state(w,'actor').maxHp, o.label);
    }
    for(const site of sites) {
        const p=endpoint(anchor,reach(site),'walk');
        let w=fieldCheckpoint(p,'walk',anchor);
        const initial=state(w,'inventory').items.length;
        commands(w,{type:'Interact',objectId:site.id});
        assert.equal(state(w,'inventory').items.length,initial+2,site.label);
        w=GameWorld.restore(maps,w.snapshot());
        commands(w,{type:'Interact',objectId:site.id});
        assert.equal(state(w,'inventory').items.length,initial+2,site.label);
        assert.equal(w.snapshot().flags[site.id],true);
    }
});
test('the caravan driveway reaches a real 2×2 parking spot and its three characters are accessible on foot',()=>{
    const camp=manifest.objectIndex.find(o=>o.kind==='merchantCamp');
    const parking={x:camp.parkingX,y:camp.parkingY}, npcs=field.objects.filter(o=>o.fieldAction==='camp-talk');
    assert.equal(npcs.length,3);assert.ok(passable(field,parking,'drive'));
    assert.deepEqual(endpoint(anchor,p=>p.x===parking.x&&p.y===parking.y,'drive'),parking);
    let w=fieldCheckpoint(parking,'drive',parking,80); commands(w,{type:'ChangeTravelMode',mode:'walk'});
    const parked=vehiclePos(w);
    for(const o of npcs){
        // The three short conversations should also work in any order after a reload.
        travel(w,reach(o));
        const talk=commands(w,{type:'Interact',objectId:o.id}).events.find(e=>e.type==='Interaction');
        assert.ok(talk.data.text.includes(o.label)); assert.deepEqual(vehiclePos(w),parked);
        w=GameWorld.restore(maps,w.snapshot());
    }
    travel(w,p=>p.x===parking.x&&p.y===parking.y);
    commands(w,{type:'ChangeTravelMode',mode:'drive'});
    assert.deepEqual(vehiclePos(w),pos(w));
});
test('both outlying trading towns admit a tank, expose their services, and return a pedestrian to the correct gate and parked vehicle',()=>{
    for(const mapId of ['r01_pine','r01_dune']){
        const inward=field.portals.find(p=>p.targetMapId===mapId);
        const safe=field.spawns[inward.returnSpawnId];
        assert.deepEqual(endpoint(anchor,p=>p.x===safe.x&&p.y===safe.y,'drive'),{x:safe.x,y:safe.y});
        let w=fieldCheckpoint(safe);
        travel(w,p=>p.x===inward.x&&p.y===inward.y);commit(w);
        assert.equal(w.snapshot().map.mapId,mapId);assert.equal(vehiclePos(w).mapId,mapId);
        const town=maps[mapId];const parked=vehiclePos(w);
        commands(w,{type:'ChangeTravelMode',mode:'walk'});
        for(const o of town.objects){
            travel(w,reach(o));assert.ok(commands(w,{type:'Interact',objectId:o.id}).events.length,o.label);
        }
        const exit=town.portals[0];
        travel(w,p=>p.x===exit.x&&p.y===exit.y);commit(w);
        assert.deepEqual(pos(w),{...safe,mapId:'r01_world'}); assert.deepEqual(vehiclePos(w),parked);
        w=GameWorld.restore(maps,w.snapshot());travel(w,p=>p.x===inward.x&&p.y===inward.y);commit(w);
        assert.equal(w.snapshot().map.mapId,mapId);assert.deepEqual(vehiclePos(w),parked);
        travel(w,p=>p.x===parked.x&&p.y===parked.y);commands(w,{type:'ChangeTravelMode',mode:'drive'});
        travel(w,p=>p.x===exit.x&&p.y===exit.y);commit(w);
        assert.deepEqual(pos(w),{...safe,mapId:'r01_world'});assert.deepEqual(vehiclePos(w),pos(w));
    }
});
