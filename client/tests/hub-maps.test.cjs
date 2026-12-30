const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { surveyPath } = loadPresentation('application/Navigation.ts');
const { isEncounterSafe, movementBarrier, portalAt } = loadPresentation('content/definitions/MapDefinition.ts');
const { facedInteraction } = loadPresentation('presentation/shared/FieldGuide.ts');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { createHunterStart } = loadPresentation('simulation/HunterStart.ts');

const { maps, views } = build();
const { r13_yard:yard, r13_hub:outer, r14_coolant:coolant, r14_core:core } = maps;
const modes = ['walk','drive'];
const openCoolant = { HUB_COOLANT:true };
const cleared = { HUB_COOLANT:true, HUB_CLEAR:true };
const point = (x,y) => ({x,y});
const position = (map,x,y,facing='north') => ({mapId:map.id,x,y,facing});
const exitTo = (map,target) => map.portals.find(portal=>portal.targetMapId===target.id);
const arrival = (map,previous) => map.spawns[exitTo(previous,map).targetSpawnId];
const path = (map,start,goal,mode='walk',flags={}) => surveyPath(map,start,[goal],mode,flags);
function tileAt(map,layer,{x,y}) {
    return views[map.id].layers.find(entry=>entry.name===layer).data[y*map.width+x];
}

test('both lanes of the north gate work before any cooling access or command flags', ()=>{
    for (const [map,next] of [[outer,core],[core,outer]]) {
        const portal = exitTo(map,next);
        assert.equal(portal.requiresFlag,undefined);
        assert.equal(portal.requiresMode,undefined);
        assert.equal(portal.trigger.width,2);
        for (const dx of [0,1]) {
            const foot = point(portal.x+dx,portal.y);
            assert.equal(portalAt(map,foot),portal);
            for (const mode of modes) assert.equal(movementBarrier(map,foot,mode,{}),undefined);
        }
        assert.equal(portal.alternateSpawnIds.length,1);
        for (const id of [portal.targetSpawnId,...portal.alternateSpawnIds]) {
            const tile = next.spawns[id];
            assert.ok(isEncounterSafe(next,tile));
            assert.equal(portalAt(next,tile),undefined);
            for (const mode of modes) assert.equal(movementBarrier(next,tile,mode,{}),undefined);
        }
    }
    for (const mode of modes) {
        assert.ok(path(outer,arrival(outer,yard),exitTo(outer,core),mode)?.length > 1);
        assert.ok(path(core,arrival(core,outer),point(20,10),mode)?.length > 1);
    }
});

test('the coolant path needs the opened hatch and remains walkable from either end', ()=>{
    assert.ok(coolant.drive.every(cell=>cell===0));
    for (const [outdoor,span] of [[outer,arrival(outer,yard)],[core,arrival(core,outer)]]) {
        for (const [map,target] of [[outdoor,coolant],[coolant,outdoor]]) {
            const portal = exitTo(map,target);
            assert.equal(portal.requiresFlag,'HUB_COOLANT');
            assert.equal(portal.requiresMode,'walk');
            assert.equal(movementBarrier(map,portal,'walk',{})?.kind,'entry');
            assert.equal(movementBarrier(map,portal,'walk',openCoolant),undefined);
            assert.equal(movementBarrier(map,portal,'drive',openCoolant)?.kind,'entry');
        }
        assert.equal(path(outdoor,span,exitTo(outdoor,coolant)),undefined);
        assert.ok(path(outdoor,span,exitTo(outdoor,coolant),'walk',openCoolant)?.length > 1);
        assert.equal(path(outdoor,span,exitTo(outdoor,coolant),'drive',openCoolant),undefined);
    }
    for (const [from,to] of [[outer,core],[core,outer]]) {
        assert.ok(path(coolant,arrival(coolant,from),exitTo(coolant,to),'walk',openCoolant)?.length > 1);
    }
});

test('neither path bypasses the dispatcher gate and all four controls face accessible tiles', ()=>{
    const before = [arrival(core,outer),arrival(core,coolant)];
    const consoleStand = position(core,14,3);
    for (const mode of modes) {
        for (const entrance of before) {
            assert.equal(path(core,entrance,consoleStand,mode,openCoolant),undefined);
            assert.ok(path(core,entrance,consoleStand,mode,cleared)?.length > 1);
        }
        for (const x of [14,15]) {
            assert.equal(movementBarrier(core,point(x,5),mode,openCoolant)?.kind,'entry');
            assert.equal(movementBarrier(core,point(x,5),mode,cleared),undefined);
        }
    }
    for (const [map,from,id,x,y,gid,flags] of [
        [outer,yard,'site.r14.coolant',3,7,779,{}],
        [coolant,outer,'site.r14.relay',8,6,779,openCoolant],
        [core,outer,'site.r14.log',7,14,779,{}],
        [core,outer,'site.r14.console',14,2,779,cleared],
    ]) {
        const target = map.objects.find(object=>object.id===id);
        const stand = position(map,x,y+1);
        assert.deepEqual(point(target.x,target.y),point(x,y));
        assert.equal(target.requiresMode,'walk');
        assert.equal(tileAt(map,'Structures',target),gid);
        assert.ok(path(map,arrival(map,from),stand,'walk',flags)?.length > 1);
        assert.equal(facedInteraction(map,stand,[id],map.objects,'inspect')?.id,id);
        assert.equal(facedInteraction(map,{...stand,facing:'west'},[id],map.objects,'inspect'),undefined);
    }
    const enemies = core.objects.filter(object=>object.kind==='visible-enemy');
    assert.equal(enemies.length,1);
    const [boss] = enemies;
    assert.equal(boss.id,'enemy.r14.dispatcher');
    assert.equal(boss.encounterTableId,'encounter.r14.dispatcher');
    assert.equal(core.encounterZones.length,0);
    for (const stand of [position(core,20,10),position(core,20,8,'south')]) {
        assert.equal(facedInteraction(core,stand,[boss.id],core.objects,'inspect')?.id,boss.id);
        for (const mode of modes) assert.ok(path(core,arrival(core,outer),stand,mode)?.length > 1);
    }
});

const driver = snapshot => snapshot.ecs.entities.find(entity=>entity.components.driver).components;
const car = snapshot => snapshot.ecs.entities.find(entity=>entity.components.vehicle).components;
const directions = { '0,-1':'north','1,0':'east','0,1':'south','-1,0':'west' };
function restore(snapshot) {
    return GameWorld.restore(maps,JSON.parse(JSON.stringify(snapshot)));
}
function startAt(parked,flags={}) {
    const snapshot = createHunterStart(new GameWorld(maps).snapshot(),maps,'壁生');
    snapshot.map.mapId = parked.mapId;
    driver(snapshot).position = {...parked};
    driver(snapshot).driver.mode = 'drive';
    car(snapshot).position = {...parked};
    Object.assign(snapshot.flags,{ R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true },flags);
    return restore(snapshot);
}
function dispatch(world,command) {
    const result = world.dispatch(world.snapshot().commandSequence+1,command);
    assert.ok(result.ok,JSON.stringify([command,result.error]));
    return result;
}
function enter(world,target) {
    const snapshot = world.snapshot();
    const hero = driver(snapshot), source = maps[hero.position.mapId];
    const portal = exitTo(source,target);
    const route = path(source,hero.position,portal,hero.driver.mode,snapshot.flags);
    assert.ok(route?.length > 1,portal.id);
    for (let i=1;i<route.length;i++) {
        const from = route[i-1], next = route[i];
        dispatch(world,{type:'Move',direction:directions[[next.x-from.x,next.y-from.y].join(',')]});
        if (i<route.length-1) assert.equal(world.snapshot().pending,null);
    }
    const { pending } = world.snapshot();
    assert.equal(pending?.targetMapId,target.id);
    const { snapshot:arrived } = dispatch(world,{type:'CommitTransition',transitionId:pending.id});
    const p = driver(arrived).position;
    assert.equal(p.mapId,target.id);
    assert.equal(arrived.pending,null);
    assert.equal(arrived.battle,null);
    assert.equal(portalAt(target,p),undefined);
    assert.ok(isEncounterSafe(target,p));
    return arrived;
}

test('a driver can enter the core with the coolant side locked, reload and exit through the front', ()=>{
    let world = startAt(position(outer,7,10));
    for (const target of [core,outer,core,outer]) {
        const snapshot = enter(world,target);
        assert.equal(driver(snapshot).driver.mode,'drive');
        assert.deepEqual(driver(snapshot).position,car(snapshot).position);
        assert.ok(!snapshot.flags.HUB_COOLANT && !snapshot.flags.HUB_CLEAR);
        world = restore(snapshot);
    }
});

test('walking the coolant side preserves the outside car, and the front stays usable after reboarding', ()=>{
    const parked = position(outer,1,9,'west');
    let world = startAt(parked,openCoolant);
    const blocked = dispatch(world,{type:'Move',direction:'west'});
    assert.match(blocked.events.find(event=>event.type==='Blocked')?.data.text,/下车/);
    assert.equal(blocked.snapshot.pending,null);
    dispatch(world,{type:'ChangeTravelMode',mode:'walk'});
    for (const target of [coolant,core,coolant,outer]) {
        const snapshot = enter(world,target);
        assert.deepEqual(car(snapshot).position,parked);
        world = restore(snapshot);
    }
    assert.deepEqual(driver(world.snapshot()).position,position(outer,1,8,'east'));
    dispatch(world,{type:'ChangeTravelMode',mode:'drive'});
    assert.deepEqual(driver(world.snapshot()).position,car(world.snapshot()).position);
    const returned = enter(world,core);
    assert.equal(driver(returned).driver.mode,'drive');
    assert.ok(returned.flags.HUB_COOLANT && !returned.flags.HUB_CLEAR);
});
