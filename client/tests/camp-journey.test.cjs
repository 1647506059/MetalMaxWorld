const test = require('node:test');
const assert = require('node:assert/strict');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { campTraderFlags, createHunterStart } = require('../.logic-build/simulation/HunterStart');
const { findRoute } = require('../.logic-build/application/Navigation');
const { movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { fieldTargets, conversationTopics } = loadPresentation('presentation/shared/FieldGuide.ts');
const field = maps.r01_world;
const tents = field.objects.filter(o=>o.campMapId);
const hero = s => s.ecs.entities.find(e=>e.components.driver).components;
const car = s => s.ecs.entities.find(e=>e.components.vehicle).components;
const send = (w,c)=>w.dispatch(w.snapshot().commandSequence+1,c);
function act(w,c) {
    const result=send(w,c);
    assert.ok(result.ok,JSON.stringify([c,result.error]));
    if (result.snapshot.pending) {
        const commit=send(w,{type:'CommitTransition',transitionId:result.snapshot.pending.id});
        assert.ok(commit.ok,commit.error);
    }
    return result;
}
function start(tent,dx,mode='walk',facing='north',park=dx) {
    const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    s.map.mapId=field.id;
    s.flags.R01_FIRST_TANK=s.flags.R01_HUNTER_BRIEFED=s.flags.R01_HUNTER_BOARDED=true;
    hero(s).driver.mode=mode;
    hero(s).position={mapId:field.id,x:tent.x+dx,y:tent.y+1,facing};
    hero(s).actor.hp=20;
    car(s).position={...hero(s).position,x:tent.x+park};
    return GameWorld.restore(maps,s);
}
const target = w=>fieldTargets(maps[w.snapshot().map.mapId],{
    snapshot:w.snapshot(),nearby:w.nearbyObjects(),fieldObjects:w.fieldObjects(),
});
function visit(w,map,x,y) {
    for (const direction of findRoute(map,hero(w.snapshot()).position,p=>p.x===x && p.y===y,'walk',w.snapshot().flags))
        act(w,{type:'Move',direction});
    act(w,{type:'Face',direction:'north'});
    assert.equal(hero(w.snapshot()).position.x,x);
    assert.equal(hero(w.snapshot()).position.y,y);
}

test('five camps have two deliberate entrances each, four reachable speakers and ten paired safe exits',()=>{
    assert.equal(tents.length,5);
    for (const tent of tents) for (const side of [0,2]) {
        let w=start(tent,side,'walk','north',-1);
        const original=car(w.snapshot());
        const camp=maps[tent.campMapId];
        assert.equal(target(w).inspect.id,tent.id);
        assert.equal(target(w).talk,undefined);
        act(w,{type:'Interact',objectId:tent.id});
        assert.equal(hero(w.snapshot()).actor.hp,20);
        assert.deepEqual(hero(w.snapshot()).position,{mapId:camp.id,...camp.spawns[side?'right':'left']});
        assert.equal(camp.encounterZones.length,0);
        assert.equal(camp.objects.length,4);
        w=GameWorld.restore(maps,JSON.parse(JSON.stringify(w.snapshot())));
        for (const object of camp.objects) {
            visit(w,camp,object.x,object.y);
            assert.equal(target(w).talk?.id,object.id);
            const r=act(w,{type:'Interact',objectId:object.id});
            assert.ok(r.events.some(event=>event.presentation?.lines[0]?.kind==='speech'),object.id);
            assert.equal(hero(w.snapshot()).actor.hp,20,'a greeting is not a free stay');
        }
        visit(w,camp,side?3:9,8);
        act(w,{type:'Move',direction:'south'});
        assert.deepEqual(hero(w.snapshot()).position,{mapId:field.id,x:tent.x+(2-side),y:tent.y+1,facing:'south'});
        assert.deepEqual(car(w.snapshot()),original);
        assert.equal(w.snapshot().battle,null);
    }
});

test('passing tents in either direction, wrong-facing inspect and driving never enter or heal',()=>{
    for (const tent of tents) {
        const w=start(tent,0,'walk','east',-1);
        for (const direction of ['east','east','west','west']) {
            act(w,{type:'Move',direction});
            assert.equal(w.snapshot().map.mapId,field.id);
            assert.equal(target(w).inspect,undefined);
            assert.match(send(w,{type:'Interact',objectId:tent.id}).error,/朝北/);
        }
        act(w,{type:'Move',direction:'east'});
        act(w,{type:'Face',direction:'north'});
        assert.equal(target(w).inspect,undefined);
        const drive=start(tent,0,'drive');
        assert.match(send(drive,{type:'Interact',objectId:tent.id}).error,/下车/);
        assert.equal(hero(drive.snapshot()).actor.hp,20);
    }
});

test('exit onto a parked vehicle chooses a walkable adjacent spot and the original tank can be boarded again',()=>{
    for (const tent of tents) for (const side of [0,2]) {
        const w=start(tent,side,'drive'), original=car(w.snapshot());
        act(w,{type:'ChangeTravelMode',mode:'walk'});
        act(w,{type:'Interact',objectId:tent.id});
        act(w,{type:'Move',direction:'south'});
        const pos=hero(w.snapshot()).position;
        assert.equal(pos.mapId,field.id);
        assert.equal(Math.abs(pos.x-original.position.x)+Math.abs(pos.y-original.position.y),1);
        assert.equal(movementBarrier(field,pos,'walk',w.snapshot().flags),undefined);
        assert.equal(portalAt(field,pos),undefined);
        assert.deepEqual(car(w.snapshot()),original);
        act(w,{type:'ChangeTravelMode',mode:'drive'});
        assert.equal(hero(w.snapshot()).driver.mode,'drive');
    }
});

test('merchant distribution is stable across reload, independent of combat, and consistent with the keeper',()=>{
    const variants=new Set();
    for (const seed of [1,2,3,4,5,0xabcdef]) {
        const initial=new GameWorld(maps,seed).snapshot();
        const start=createHunterStart(initial,maps,'路生');
        const restored=GameWorld.restore(maps,start).snapshot();
        const traders=campTraderFlags(maps,seed);
        assert.equal(Object.keys(traders).length,5);
        assert.ok([2,3].includes(Object.values(traders).filter(Boolean).length));
        assert.deepEqual(restored.random,initial.random);
        assert.deepEqual(new GameWorld({r01_world:field,r01_lab:maps.r01_lab},seed).snapshot().random,initial.random);
        variants.add(Object.keys(traders).filter(k=>traders[k]).sort().join(','));
        for (const tent of tents) {
            const camp=maps[tent.campMapId], key='CAMP_WEAPONS_'+camp.campCode.toUpperCase();
            assert.equal(restored.flags[key],traders[key]);
            const inCamp={...restored,map:{...restored.map,mapId:camp.id}};
            const tip=conversationTopics('camp.'+camp.campCode+'.keeper',inCamp).find(t=>t.label==='问商人');
            assert.match(tip.text,traders[key]?/武器/:/药品/);
        }
    }
    assert.ok(variants.size>1);
});
