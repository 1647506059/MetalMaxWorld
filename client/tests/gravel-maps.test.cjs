const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { surveyPath } = loadPresentation('application/Navigation.ts');
const { isEncounterSafe, movementBarrier, portalAt } = loadPresentation('content/definitions/MapDefinition.ts');
const { facedInteraction } = loadPresentation('presentation/shared/FieldGuide.ts');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { createHunterStart } = loadPresentation('simulation/HunterStart.ts');

// Read Tiled and TSV sources directly. These checks do not rewrite generated maps.
const { maps, views } = build();
const { r12_town:coal, r13_pass:pass, r13_ramp:ramp, r13_yard:yard, r13_transfer:transfer, r13_hub:hub } = maps;
const modes = ['walk','drive'];
const routes = [
    {id:'main', flag:'GRAVEL_POWER', passDoor:{x:14,y:0}, yardDoor:{x:14,y:21}},
    {id:'freight', flag:'GRAVEL_FREIGHT', passDoor:{x:29,y:5}, yardDoor:{x:0,y:12}},
];
const point = (x,y) => ({x,y});
const position = (map,x,y,facing='north') => ({mapId:map.id,x,y,facing});
const object = (map,id) => map.objects.find(value=>value.id===id);
const exitTo = (map,target,route) => map.portals.find(portal=>portal.targetMapId===target.id &&
    (route===undefined || portal.id.endsWith('.'+route)));
const arrival = (map,source,route) => map.spawns[exitTo(source,map,route).targetSpawnId];
const path = (map,start,goal,mode='walk',flags={}) => surveyPath(map,start,[goal],mode,flags);
const tileAt = (map,layer,{x,y}) => views[map.id].layers.find(value=>value.name===layer).data[y*map.width+x];

test('the two entrances to the freight yard unlock independently and have two safe lanes in both directions', ()=>{
    for (const route of routes) {
        const flags = { [route.flag]:true };
        const alternative = routes.find(candidate=>candidate!==route);
        const outbound = exitTo(pass,yard,route.id), inbound = exitTo(yard,pass,route.id);
        assert.equal(outbound.requiresFlag,route.flag);
        assert.equal(inbound.requiresFlag,route.flag);
        assert.equal(portalAt(pass,route.passDoor),outbound);
        assert.equal(portalAt(yard,route.yardDoor),inbound);
        for (const mode of modes) {
            const start = arrival(pass,coal);
            assert.ok(path(pass,start,outbound,mode,flags)?.length > 1,route.id);
            assert.equal(path(pass,start,outbound,mode),undefined);
            assert.equal(path(pass,start,outbound,mode,{ [alternative.flag]:true }),undefined);
            assert.ok(path(yard,arrival(yard,pass,route.id),exitTo(yard,hub),mode,flags)?.length > 1);
        }
        for (const [source,target,portal] of [[pass,yard,outbound],[yard,pass,inbound]]) {
            const {x,y,width,height} = portal.trigger;
            assert.equal(width*height,2);
            for (let dy=0;dy<height;dy++) for (let dx=0;dx<width;dx++) {
                const entrance = point(x+dx,y+dy);
                assert.equal(portalAt(source,entrance),portal);
                for (const mode of modes) {
                    assert.equal(movementBarrier(source,entrance,mode,{})?.kind,'entry');
                    assert.equal(movementBarrier(source,entrance,mode,flags),undefined);
                }
            }
            assert.equal(portal.alternateSpawnIds.length,1);
            for (const id of [portal.targetSpawnId,...portal.alternateSpawnIds]) {
                const spawn = target.spawns[id];
                assert.equal(portalAt(target,spawn),undefined);
                assert.ok(isEncounterSafe(target,spawn));
                for (const mode of modes) assert.equal(movementBarrier(target,spawn,mode,flags),undefined);
            }
        }
    }
    for (const mode of modes) {
        const foot = point(14,5), beyond = point(14,3);
        assert.equal(path(pass,foot,beyond,mode,{}),undefined);
        assert.equal(path(pass,foot,beyond,mode,{ GRAVEL_FREIGHT:true }),undefined);
        assert.ok(path(pass,foot,beyond,mode,{ GRAVEL_POWER:true }));
    }
});

test('counter, bounty, control and crate positions all face usable tiles on the intended side', ()=>{
    const namedRegions = [
        [pass,coal,undefined,'facility.r01.inn',5,17],
        [pass,coal,undefined,'facility.r01.equipment',6,10],
        [pass,coal,undefined,'facility.r01.vehicle-equipment',23,17],
        [pass,coal,undefined,'npc.r13.marshal',10,12],
        [yard,pass,'main','facility.r01.vehicle-equipment',20,17],
        [yard,pass,'main','npc.r13.dispatch',11,13],
    ];
    assert.equal(object(pass,'facility.r01.inn').fieldAction,'rest');
    for (const [map,previous,route,id,x,y] of namedRegions) {
        const stand = position(map,x,y);
        const shop = object(map,id);
        assert.deepEqual(shop.resident,point(x,y-1),id);
        for (const mode of modes) assert.ok(path(map,arrival(map,previous,route),stand,mode)?.length > 1,id);
        assert.equal(facedInteraction(map,stand,[id],map.objects,'talk')?.id,id);
    }
    for (const [map,previous,route,id,x,y,gid] of [
        [ramp,pass,undefined,'site.r13.power',5,4,779],
        [ramp,pass,undefined,'site.r13.freight',11,4,780],
        [yard,pass,'main','site.r13.support',5,6,779],
        [transfer,yard,undefined,'site.r13.wake',9,4,779],
        [transfer,yard,undefined,'site.r13.release',12,4,780],
        [hub,yard,undefined,'site.r13.record',4,5,779],
        [ramp,pass,undefined,'chest.r13.ramp',3,5,773],
        [transfer,yard,undefined,'chest.r13.transfer',13,8,571],
        [hub,yard,undefined,'chest.r13.hub',11,7,783],
    ]) {
        const fixture = object(map,id), stand = position(map,x,y+1);
        assert.deepEqual(point(fixture.x,fixture.y),point(x,y),id);
        assert.equal(fixture.requiresMode,'walk',id);
        assert.equal(tileAt(map,'Structures',fixture),gid,id);
        assert.equal(movementBarrier(map,fixture,'walk',{})?.kind,'terrain',id);
        assert.ok(path(map,arrival(map,previous,route),stand)?.length > 1,id);
        assert.equal(facedInteraction(map,stand,[id],map.objects,'inspect')?.id,id);
        if (id.startsWith('chest.')) {
            assert.equal(fixture.fieldAction,'chest',id);
            assert.equal(fixture.grantItems.length,1,id);
            assert.ok(fixture.repeatText,id);
        }
    }
    for (const [map,previous,id,key,stand,route] of [
        [pass,coal,'enemy.r13.cutter','cutter',position(pass,22,12)],
        [yard,pass,'enemy.r13.train','train',position(yard,23,7),'main'],
    ]) {
        for (const mode of modes) assert.ok(path(map,arrival(map,previous,route),stand,mode)?.length > 1,id);
        const foe = facedInteraction(map,stand,[id],map.objects,'inspect');
        assert.equal(foe?.encounterTableId,'encounter.bounty.'+key);
    }
});

test('waking Wen Wei preserves access to her conversation, both controls and the exit', ()=>{
    const awake = { GRAVEL_AWAKE:true };
    const wei = object(transfer,'npc.r13.wei');
    const start = arrival(transfer,yard), speak = position(transfer,9,7);
    assert.equal(wei.unlockFlag,'GRAVEL_AWAKE');
    assert.deepEqual(wei.resident,point(9,6));
    assert.equal(movementBarrier(transfer,wei.resident,'walk',{}),undefined);
    assert.equal(movementBarrier(transfer,wei.resident,'walk',awake)?.kind,'terrain');
    assert.ok(path(transfer,start,speak,'walk',awake)?.length > 1);
    assert.equal(facedInteraction(transfer,speak,[wei.id],transfer.objects,'talk')?.id,wei.id);
    for (const goal of [point(9,5),point(12,5),exitTo(transfer,yard)]) {
        assert.ok(path(transfer,speak,goal,'walk',awake)?.length > 1);
    }
    for (const map of [ramp,transfer]) assert.ok(map.drive.every(cell=>cell===0),map.id);
});

test('the outer station leads to the north gate and retains access to its record and supplies', ()=>{
    const main = exitTo(hub,maps.r14_core);
    const coolant = exitTo(hub,maps.r14_coolant);
    assert.equal(main.requiresFlag,undefined);
    assert.equal(main.trigger.width,2);
    assert.equal(coolant.requiresFlag,'HUB_COOLANT');
    assert.equal(coolant.requiresMode,'walk');
    for (const mode of modes) {
        assert.ok(path(hub,arrival(hub,yard),main,mode)?.length > 1);
        assert.equal(movementBarrier(hub,point(8,1),mode,{}),undefined);
    }
    for (const id of ['site.r13.record','chest.r13.hub']) {
        const target = object(hub,id);
        const stand = position(hub,target.x,target.y+1);
        assert.ok(path(hub,arrival(hub,yard),stand)?.length > 1);
        assert.equal(facedInteraction(hub,stand,[id],hub.objects,'inspect')?.id,id);
    }
});

const driver = snapshot => snapshot.ecs.entities.find(entity=>entity.components.driver).components;
const car = snapshot => snapshot.ecs.entities.find(entity=>entity.components.vehicle).components;
const directions = { '0,-1':'north','1,0':'east','0,1':'south','-1,0':'west' };
function startAt(parked, flags={}) {
    const snapshot = createHunterStart(new GameWorld(maps).snapshot(),maps,'砾生');
    snapshot.map.mapId = parked.mapId;
    driver(snapshot).position = {...parked};
    driver(snapshot).driver.mode = 'drive';
    car(snapshot).position = {...parked};
    Object.assign(snapshot.flags,{ R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true },flags);
    return GameWorld.restore(maps,snapshot);
}
function dispatch(world,command) {
    const result = world.dispatch(world.snapshot().commandSequence+1,command);
    assert.ok(result.ok,JSON.stringify([command,result.error]));
    return result;
}
function reload(world) {
    return GameWorld.restore(maps,JSON.parse(JSON.stringify(world.snapshot())));
}
function enter(world,target,road) {
    const snapshot = world.snapshot();
    const hero = driver(snapshot), source = maps[hero.position.mapId];
    const exit = exitTo(source,target,road);
    const route = path(source,hero.position,exit,hero.driver.mode,snapshot.flags);
    assert.ok(route?.length > 1,exit.id);
    for (let index=1;index<route.length;index++) {
        const from = route[index-1], next = route[index];
        const direction = directions[[next.x-from.x,next.y-from.y].join(',')];
        dispatch(world,{ type:'Move',direction });
        if (index<route.length-1) assert.equal(world.snapshot().pending,null);
    }
    const { pending } = world.snapshot();
    assert.equal(pending?.targetMapId,target.id);
    const { snapshot:landed } = dispatch(world,{type:'CommitTransition',transitionId:pending.id});
    const p = driver(landed).position;
    assert.equal(p.mapId,target.id);
    assert.equal(portalAt(target,p),undefined);
    assert.ok(isEncounterSafe(target,p));
    assert.equal(landed.pending,null);
    return landed;
}

for (const {id,flag} of routes) {
    test('driving from Coal Town and back works through the '+id+' roadway without either bounty', ()=>{
        let world = startAt(position(coal,14,19),{ [flag]:true });
        for (const [target,road] of [[pass],[yard,id],[hub],[yard],[pass,id],[coal]]) {
            const snapshot = enter(world,target,road);
            assert.equal(driver(snapshot).driver.mode,'drive');
            assert.deepEqual(car(snapshot).position,driver(snapshot).position);
            assert.equal(snapshot.battle,null);
            world = reload(world);
        }
    });
}

for (const [outdoors,indoors,parked,blockedDirection,returnSpot] of [
    [pass,ramp,position(pass,1,14,'west'),'west',position(pass,1,13,'east')],
    [yard,transfer,position(yard,6,16,'north'),'north',position(yard,5,16,'south')],
]) {
    test('parking, rejecting drive entry, returning and reboarding work at '+indoors.title, ()=>{
        const world = startAt(parked);
        const blocked = dispatch(world,{type:'Move',direction:blockedDirection});
        assert.match(blocked.events.find(event=>event.type==='Blocked')?.data.text,/下车/);
        assert.equal(blocked.snapshot.pending,null);
        dispatch(world,{type:'ChangeTravelMode',mode:'walk'});
        assert.deepEqual(car(enter(world,indoors)).position,parked);
        const visitor = reload(world);
        const returned = enter(visitor,outdoors);
        assert.deepEqual(car(returned).position,parked);
        assert.deepEqual(driver(returned).position,returnSpot);
        const boarded = dispatch(visitor,{type:'ChangeTravelMode',mode:'drive'}).snapshot;
        assert.equal(driver(boarded).driver.mode,'drive');
        assert.deepEqual(driver(boarded).position,car(boarded).position);
    });
}
