const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { findRoute, surveyPath } = loadPresentation('application/Navigation.ts');
const { contains, isEncounterSafe, movementBarrier, portalAt } = loadPresentation('content/definitions/MapDefinition.ts');
const { validateWorldChunk } = loadPresentation('content/world/WorldGrid.ts');
const { fieldTile, projectField } = loadPresentation('presentation/shared/FieldProjection.ts');
const { facedInteraction } = loadPresentation('presentation/shared/FieldGuide.ts');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { createHunterStart } = loadPresentation('simulation/HunterStart.ts');

const { maps, views } = build();
const { r14_core:core, r14_tunnel:tunnel, r01_world:worldMap } = maps;
const worldView = views.r01_world;
const cleared = { HUB_CLEAR:true };
const closed = { HUB_CLEAR:true,HUB_CLOSED:true };
const modes = ['walk','drive'];
const point = (x,y) => ({x,y});
const position = (map,x,y,facing='north') => ({mapId:map.id,x,y,facing});
const exitTo = (source,target) => source.portals.find(portal=>portal.targetMapId===target.id);
const arrival = (target,source) => target.spawns[exitTo(source,target).targetSpawnId];
const path = (map,from,goal,mode='walk',flags={}) => surveyPath(map,from,[goal],mode,flags);
const signId = 'sign.r14.world.tunnel';

test('return doors require the handover, and the world-side opening stays ordinary land until then', ()=>{
    for (const [source,target] of [[core,tunnel],[tunnel,core],[tunnel,worldMap],[worldMap,tunnel]]) {
        const portal = exitTo(source,target);
        assert.equal(portal.trigger.width,2);
        assert.equal(portal.requiresFlag,'HUB_CLOSED');
        assert.equal(portal.requiresMode,undefined);
        for (const dx of [0,1]) {
            const entrance = point(portal.x+dx,portal.y);
            const onWorld = source===worldMap;
            assert.equal(portalAt(source,entrance,cleared),onWorld?undefined:portal);
            assert.equal(portalAt(source,entrance,closed),portal);
            for (const mode of modes) {
                assert.equal(movementBarrier(source,entrance,mode,cleared)?.kind,onWorld?undefined:'entry');
                assert.equal(movementBarrier(source,entrance,mode,closed),undefined);
            }
        }
        assert.equal(portal.alternateSpawnIds.length,1);
        for (const id of [portal.targetSpawnId,...portal.alternateSpawnIds]) {
            const spawn = target.spawns[id];
            assert.equal(portalAt(target,spawn,closed),undefined);
            if (target!==worldMap) assert.ok(isEncounterSafe(target,spawn));
            for (const mode of modes) assert.equal(movementBarrier(target,spawn,mode,closed),undefined);
        }
    }
    const worldDoor = exitTo(worldMap,tunnel);
    assert.equal(worldDoor.unlockFlag,'HUB_CLOSED');
    const worldSign = worldMap.objects.find(object=>object.id===signId);
    assert.equal(worldSign.unlockFlag,'HUB_CLOSED');
    assert.equal(worldSign.fieldAction,'sign');
    for (const x of [43,44]) {
        for (const y of [39,40]) {
            const tile = point(x,y);
            assert.ok(!(worldMap.gates ?? []).some(gate=>contains(gate,tile)));
            assert.ok(!worldMap.objects.some(object=>object.id!==signId && contains(object,tile)));
            const i = (y-worldView.originY)*worldView.width+x-worldView.originX;
            for (const layer of worldView.layers.filter(item=>item.name!=='Ground')) {
                assert.equal(fieldTile(worldView,layer,worldMap,cleared,x,y),0);
                assert.equal(fieldTile(worldView,layer,worldMap,closed,x,y),layer.name==='Decor' && y===39 ? 2112:0);
            }
            assert.ok(worldView.layers[0].data[i]>0);
        }
    }
    assert.equal(portalAt(worldMap,point(30,32))?.id,'portal.r01.revisit_factory');
    assert.equal(portalAt(worldMap,point(66,50))?.id,'portal.r01.rust_river');
    assert.deepEqual(findRoute(worldMap,point(43,40),p=>p.x===44&&p.y===39,'drive',cleared).sort(),['east','north']);
});

test('the ward recess is reachable on foot and has a driveable parking grid outside the posts', ()=>{
    const ward = tunnel.objects.find(object=>object.id==='site.r14.ward');
    const stand = position(tunnel,18,9), parked = position(tunnel,18,11);
    assert.deepEqual(point(ward.x,ward.y),point(18,8));
    assert.equal(ward.requiresMode,'walk');
    assert.equal(facedInteraction(tunnel,stand,[ward.id],tunnel.objects,'inspect')?.id,ward.id);
    assert.equal(facedInteraction(tunnel,{...stand,facing:'east'},[ward.id],tunnel.objects,'inspect'),undefined);
    assert.equal(movementBarrier(tunnel,point(18,10),'walk',closed),undefined);
    assert.equal(movementBarrier(tunnel,point(18,10),'drive',closed)?.kind,'terrain');
    assert.ok(path(tunnel,parked,stand,'walk',closed)?.length > 1);
    for (const [from,to] of [[core,worldMap],[worldMap,core]]) {
        for (const mode of modes) {
            assert.ok(path(tunnel,arrival(tunnel,from),exitTo(tunnel,to),mode,closed)?.length > 1);
        }
        assert.ok(path(tunnel,arrival(tunnel,from),parked,'drive',closed)?.length > 1);
    }
});

// Stream the authoritative generated-in-memory map in the normal 32-tile blocks.
// The host exporter verifies the on-disk asset forms separately.
function streamingSource() {
    const size = worldMap.chunkSize, tileSize = worldMap.tileSize;
    const manifest = {worldId:worldMap.id,size,tileSize,chunks:{}};
    const blocks = new Map();
    for (let y=worldView.originY;y<worldView.originY+worldView.height;y+=size) {
        for (let x=worldView.originX;x<worldView.originX+worldView.width;x+=size) {
            const chunkX = x/size, chunkY = y/size;
            manifest.chunks[[chunkX,chunkY]] = 'world-chunks/chunk_'+chunkX+'_'+chunkY;
        }
    }
    return {
        manifest,
        get(key) {
            if (!manifest.chunks[key]) return;
            if (blocks.has(key)) return blocks.get(key);
            const [chunkX,chunkY] = key.split(',').map(Number), originX = chunkX*size, originY = chunkY*size;
            const bounds = {x:originX,y:originY,width:size,height:size};
            const slice = source => Array.from({length:size},(_,row)=>{
                const index = (originY-worldView.originY+row)*worldView.width+originX-worldView.originX;
                return source.slice(index,index+size);
            }).flat();
            const data = {key,worldId:worldMap.id,chunkX,chunkY,originX,originY,size,tileSize,
                walk:slice(worldMap.walk),drive:slice(worldMap.drive),
                layers:worldView.layers.map(layer=>({name:layer.name,data:slice(layer.data)})),
                objects:worldMap.objects.flatMap((object,order)=>{
                    const overlaps = object.x<originX+size && object.x+object.width>originX &&
                        object.y<originY+size && object.y+object.height>originY;
                    const anchors = [object.resident,object.labelAnchor].some(anchor=>anchor && contains(bounds,anchor));
                    return overlaps || anchors ? [{order,object}] : [];
                }),
            };
            const block = validateWorldChunk(manifest,key,data);
            blocks.set(key,block);
            return block;
        },
    };
}

const chunkCache = streamingSource();
const driver = snapshot => snapshot.ecs.entities.find(entity=>entity.components.driver).components;
const car = snapshot => snapshot.ecs.entities.find(entity=>entity.components.vehicle).components;
const directions = { '0,-1':'north','1,0':'east','0,1':'south','-1,0':'west' };
function reload(snapshot) {
    return GameWorld.restore(maps,JSON.parse(JSON.stringify(snapshot)),chunkCache);
}
function startAt(at,mode,flags={}) {
    const snapshot = createHunterStart(new GameWorld(maps).snapshot(),maps,'过岭');
    snapshot.map.mapId = at.mapId;
    snapshot.map.safeDistance = 64;
    driver(snapshot).position = {...at};
    driver(snapshot).driver.mode = mode;
    car(snapshot).position = {...at};
    Object.assign(snapshot.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true},flags);
    return reload(snapshot);
}
function dispatch(world,command) {
    const result = world.dispatch(world.snapshot().commandSequence+1,command);
    assert.ok(result.ok,JSON.stringify([command,result.error]));
    return result;
}
function follow(world,map,goal,portal=false) {
    const snapshot = world.snapshot(), hero = driver(snapshot);
    const route = path(map,hero.position,goal,hero.driver.mode,snapshot.flags);
    assert.ok(route?.length>1);
    for (let i=1;i<route.length;i++) {
        const from = route[i-1], next = route[i];
        dispatch(world,{type:'Move',direction:directions[[next.x-from.x,next.y-from.y].join(',')]});
        if (!portal || i<route.length-1) assert.equal(world.snapshot().pending,null);
    }
}
function enter(world,target) {
    const source = maps[world.snapshot().map.mapId], portal = exitTo(source,target);
    follow(world,source,portal,true);
    assert.equal(world.snapshot().pending?.portalId,portal.id);
    const { snapshot:arrived } = dispatch(world,{type:'CommitTransition',transitionId:world.snapshot().pending.id});
    assert.equal(arrived.battle,null);
    assert.equal(arrived.pending,null);
    const p = driver(arrived).position;
    assert.equal(p.mapId,target.id);
    assert.equal(portalAt(target,p,arrived.flags),undefined);
    return arrived;
}

test('before the handover, moving across the world seam and over both future entrance tiles stays on the field', ()=>{
    for (const mode of modes) {
        const world = startAt(position(worldMap,31,40,'east'),mode,cleared);
        assert.ok(world.fieldChunkKeys().includes('-1,1'));
        assert.equal(world.fieldObjects().some(object=>object.id===signId),false);
        dispatch(world,{type:'Move',direction:'east'});
        assert.equal(driver(world.snapshot()).position.x,32);
        assert.ok(!world.fieldChunkKeys().includes('-1,1'));
        follow(world,worldMap,point(43,40));
        for (const direction of ['north','east','south']) {
            const {snapshot,events} = dispatch(world,{type:'Move',direction});
            assert.equal(snapshot.pending,null);
            assert.equal(snapshot.map.mapId,worldMap.id);
            assert.ok(!events.some(event=>event.type==='Blocked'));
        }
        assert.deepEqual(driver(world.snapshot()).position,position(worldMap,44,40,'south'));
        assert.ok(world.worldTiles()?.tileAt('Ground',43,39));
        assert.equal(world.fieldObjects().some(object=>object.id===signId),false);
    }
});

test('the streamed tunnel has a visible sign over both arches even with a car on either arrival tile', ()=>{
    const decor = worldView.layers.find(layer=>layer.name==='Decor');
    for (const x of [43,44]) for (const flags of [cleared,closed]) {
        const travel = startAt(position(worldMap,x,40),'drive',flags);
        const landing = point(x,40);
        const view = projectField(worldMap,worldView,travel.snapshot(),point(34,34),landing,landing,640,420,
            {signPlacement:'world',fieldObjects:travel.fieldObjects()});
        const sign = view.objects.find(o=>o.id===signId);
        assert.equal(fieldTile(worldView,decor,worldMap,flags,x,39,travel.worldTiles()), flags.HUB_CLOSED ? 2112 : 0);
        if (!flags.HUB_CLOSED) {assert.equal(sign,undefined);continue;}
        assert.equal(sign.sign.title,'运输隧道');
        assert.ok(sign.label.y+sign.label.height<=(39-34)*32);
        assert.equal(sign.label.x+sign.label.width/2,(44-34)*32);
    }
});

test('a car can use the shortcut in both directions and survive a save on either side', ()=>{
    let travel = startAt(position(core,19,1), 'drive',closed);
    for (const target of [tunnel,worldMap,tunnel,core]) {
        const snapshot = enter(travel,target);
        assert.equal(driver(snapshot).driver.mode,'drive');
        assert.deepEqual(car(snapshot).position,driver(snapshot).position);
        if (target===worldMap) {
            assert.ok(travel.fieldChunkKeys().includes('1,1'));
            assert.ok(travel.fieldObjects().some(object=>object.id===signId));
        }
        travel = reload(snapshot);
    }
});

test('after using continuous movement to enter, a pedestrian can return to the field and reboard beside the portal', ()=>{
    const parking = position(worldMap,43,40);
    let travel = startAt(parking,'drive',closed);
    dispatch(travel,{type:'ChangeTravelMode',mode:'walk'});
    dispatch(travel,{type:'Step',direction:'north',distance:.4});
    assert.equal(travel.snapshot().pending,null);
    dispatch(travel,{type:'Step',direction:'north',distance:.2});
    const pending = travel.snapshot().pending;
    assert.equal(pending?.targetMapId,tunnel.id);
    const {snapshot:arrived} = dispatch(travel,{type:'CommitTransition',transitionId:pending.id});
    assert.deepEqual(driver(arrived).position,position(tunnel,12,1,'south'));
    assert.deepEqual(car(arrived).position,parking);
    travel = reload(arrived);
    follow(travel,tunnel,point(18,9));
    const returned = enter(travel,worldMap);
    assert.deepEqual(driver(returned).position,position(worldMap,44,40,'south'));
    assert.deepEqual(car(returned).position,parking);
    travel = reload(returned);
    const {snapshot:boarded} = dispatch(travel,{type:'ChangeTravelMode',mode:'drive'});
    assert.deepEqual(driver(boarded).position,car(boarded).position);
    assert.equal(driver(boarded).driver.mode,'drive');
});
