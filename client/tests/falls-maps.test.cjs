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
const { r09_salt:salt, r10_bridge:bridge, r10_wind:wind, r11_falls:falls, r11_tower:tower, r12_coal:coal,
    r11_radio1:radio1, r11_radio2:radio2, r11_radio3:radio3 } = maps;
const modes = ['walk','drive'];
const exitTo = (map, target) => map.portals.find(portal => portal.targetMapId === target.id);
const from = (map, previous) => map.spawns[exitTo(previous,map).targetSpawnId];
const path = (map, start, goal, mode = 'walk') => surveyPath(map,start,[goal],mode,{});
const point = (x,y) => ({x,y});
const position = (map,x,y,facing = 'north') => ({x,y,facing,mapId:map.id});
const byId = (map,id) => map.objects.find(object => object.id === id);
const tileAt = (map,layer,{x,y}) => views[map.id].layers.find(entry => entry.name === layer).data[y*map.width+x];

test('both towns and the Coal South link are open by road before any quest', () => {
    for (const route of [[salt,bridge,falls,coal,tower,wind,salt],[salt,wind,tower,coal,falls,bridge,salt]]) {
        for (let index=1;index<route.length-1;index++) for (const mode of modes) {
            const [previous,map,next] = route.slice(index-1,index+2);
            const arrival = from(map,previous);
            const portal = exitTo(map,next);
            assert.equal(portal.requiresFlag,undefined);
            assert.equal(portal.requiresMode,undefined);
            assert.equal(portal.fareKind,undefined);
            const {width,height} = portal.trigger;
            assert.equal(width*height,2);
            for (const lane of [point(portal.x,portal.y),point(portal.x+width-1,portal.y+height-1)]) {
                assert.equal(portalAt(map,lane),portal);
                assert.ok(path(map,arrival,lane,mode)?.length>1,map.id);
            }
            const landingIds = [portal.targetSpawnId,...portal.alternateSpawnIds];
            assert.equal(new Set(landingIds).size,2);
            for (const id of landingIds) {
                const landing = next.spawns[id];
                assert.equal(portalAt(next,landing),undefined);
                assert.equal(movementBarrier(next,landing,mode,{}),undefined);
                assert.ok(isEncounterSafe(next,landing));
            }
        }
    }
    assert.ok(byId(coal,'npc.r12.fireman').resident);
    const fireRoad=exitTo(coal,maps.r12_town);
    assert.equal(fireRoad.requiresFlag,'COAL_CLEARED');
    assert.equal(exitTo(coal,maps.r12_canal).requiresMode,'walk');
    for (const mode of modes) for (const x of [14,15]) {
        assert.ok(movementBarrier(coal,point(x,5),mode,{}));
        assert.equal(movementBarrier(coal,point(x,5),mode,{COAL_CLEARED:true}),undefined);
    }
    for (const y of [7,8,11,12]) assert.ok(tileAt(coal,'Roads',point(14,y)));
    assert.equal(tileAt(coal,'Decor',point(13,6)),60);
    assert.match(byId(coal,'sign.r12.coal.fire').text,/山火.*消防员.*废水渠/);
});

test('shops, witnesses and visible bounties have clear approaches in both towns', () => {
    for (const [map,previous,targets] of [
        [falls,bridge,[['facility.r01.equipment',6,17],['facility.r01.inn',10,17],['facility.r01.vehicle-equipment',23,18],
            ['npc.r11.crane',16,12],['npc.r11.driver',20,14]]],
        [tower,wind,[['facility.r01.equipment',6,8],['facility.r01.inn',9,15],['facility.r01.vehicle-equipment',22,8],
            ['npc.r11.radio',12,10]]],
    ]) {
        for (const [id,x,y] of targets) {
            const reach = position(map,x,y);
            assert.ok(path(map,from(map,previous),reach)?.length>1,id);
            assert.equal(facedInteraction(map,reach,[id],map.objects,'talk')?.id,id);
            if (id.startsWith('facility.')) assert.ok(path(map,from(map,previous),reach,'drive')?.length>1,id);
        }
    }
    for (const [map,previous,id,key,x,y] of [
        [falls,bridge,'enemy.r11.scythe','scythe',22,6],
        [tower,wind,'enemy.r11.echo','echo',22,12],
    ]) {
        const reach = position(map,x,y);
        for (const mode of modes) assert.ok(path(map,from(map,previous),reach,mode)?.length>1,id);
        const target = facedInteraction(map,reach,[id],map.objects,'inspect');
        assert.equal(target?.encounterTableId,'encounter.bounty.'+key);
    }
    const driver = byId(falls,'npc.r11.driver');
    assert.equal(driver.leaveFlag,'FALLS_KEY');
    assert.equal(movementBarrier(falls,driver.resident,'walk',{})?.kind,'terrain');
    assert.equal(movementBarrier(falls,driver.resident,'walk',{FALLS_KEY:true}),undefined);
    assert.equal(tileAt(falls,'Structures',point(17,11)),780);
    assert.equal(tileAt(falls,'Structures',point(13,9)),66);
    assert.equal(movementBarrier(falls,point(15,9),'drive',{})?.kind,'terrain');
});

test('each story object is a plain foot inspection with a reachable stand and visible prop', () => {
    for (const [map,previous,id,x,y,gid] of [
        [falls,bridge,'site.r11.lure',20,6,779],[falls,bridge,'site.r11.truck',23,13,370],
        [tower,wind,'site.r11.paper',17,10,578],[radio1,tower,'site.r11.list',6,4,776],
        [radio2,radio1,'site.r11.voice',6,5,779],[radio3,radio2,'site.r11.beacon',6,5,779],
    ]) {
        const target = byId(map,id);
        const reach = position(map,x,y);
        assert.equal(target.kind,'landmark');
        assert.equal(target.requiresMode,'walk');
        assert.equal(target.fieldAction,undefined);
        assert.equal(tileAt(map,'Structures',target),gid);
        assert.equal(portalAt(map,reach),undefined);
        assert.ok(path(map,from(map,previous),reach)?.length>1,id);
        assert.equal(facedInteraction(map,reach,[id],map.objects,'inspect')?.id,id);
        assert.equal(facedInteraction(map,{...reach,facing:'east'},[id],map.objects,'inspect'),undefined);
    }
});

test('tower crates match the floor, visible tile and a reachable inspection point', () => {
    for (const [map,previous,id,x,y,gid] of [
        [radio1,tower,'chest.r11.dispatch',9,6,783],
        [radio2,radio1,'chest.r11.operator',4,6,783],
        [radio3,radio2,'chest.r11.maintenance',3,5,773],
    ]) {
        const box=byId(map,id), stand=position(map,x,y+1);
        assert.equal(box.fieldAction,'chest');
        assert.deepEqual([box.x,box.y],[x,y]);
        assert.equal(tileAt(map,'Structures',box),gid);
        assert.ok(path(map,from(map,previous),stand)?.length>1,id);
        assert.equal(facedInteraction(map,stand,[id],map.objects,'inspect')?.id,id);
    }
    for (const map of [falls,tower,coal,radio1,radio2,radio3]) {
        const visible = views[map.id].layers.flatMap(layer=>layer.data.flatMap((gid,i)=>[571,773,783].includes(gid)?[i]:[]));
        const boxes = map.objects.filter(o=>o.fieldAction==='chest').map(o=>o.y*map.width+o.x);
        assert.deepEqual(visible.sort((a,b)=>a-b),boxes.sort((a,b)=>a-b),map.id);
    }
});

test('the tower stairs are foot-only in both directions and a complete climb leaves the parked vehicle in town', () => {
    for (const map of [radio1,radio2,radio3]) assert.ok(map.drive.every(cell=>!cell));
    assert.ok(path(tower,from(tower,wind),point(14,9),'drive')?.length>1);
    assert.match(movementBarrier(tower,exitTo(tower,radio1),'drive',{}).text,/下车/);

    const driver = snapshot => snapshot.ecs.entities.find(entity=>entity.components.driver).components;
    const car = snapshot => snapshot.ecs.entities.find(entity=>entity.components.vehicle).components;
    const seed = createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    const parked = position(tower,14,9,'north');
    seed.map.mapId = tower.id;
    driver(seed).position = parked;
    driver(seed).driver.mode = 'walk';
    car(seed).position = parked;
    Object.assign(seed.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    const world = GameWorld.restore(maps,seed);
    const directions = {'0,-1':'north','1,0':'east','0,1':'south','-1,0':'west'};
    for (const [source,target] of [
        [tower,radio1],[radio1,radio2],[radio2,radio3],[radio3,radio2],[radio2,radio1],[radio1,tower],
    ]) {
        const portal = exitTo(source,target);
        const route = path(source,driver(world.snapshot()).position,portal);
        assert.equal(portal.requiresMode,'walk');
        assert.ok(route?.length>1,portal.id);
        for (let index=1;index<route.length;index++) {
            const previous = route[index-1], next = route[index];
            const direction = directions[[next.x-previous.x,next.y-previous.y].join(',')];
            const move = world.dispatch(world.snapshot().commandSequence+1,{type:'Move',direction});
            assert.ok(move.ok,move.error);
            if (index<route.length-1) assert.equal(move.snapshot.pending,null);
        }
        const {pending,commandSequence} = world.snapshot();
        assert.equal(pending?.targetMapId,target.id);
        const expected = target===tower ? portal.alternateSpawnIds[0] : portal.targetSpawnId;
        assert.equal(pending.targetSpawnId,expected);
        const commit = world.dispatch(commandSequence+1,{type:'CommitTransition',transitionId:pending.id});
        assert.ok(commit.ok,commit.error);
        assert.deepEqual(driver(commit.snapshot).position,{...target.spawns[expected],mapId:target.id});
        assert.deepEqual(car(commit.snapshot).position,parked);
    }
    const restored = GameWorld.restore(maps,JSON.parse(JSON.stringify(world.snapshot()))).snapshot();
    assert.deepEqual(car(restored).position,parked);
    assert.equal(driver(restored).position.mapId,tower.id);
    assert.equal(Math.abs(driver(restored).position.x-parked.x),1);
});

test('upper tower landings give direction on neutral noticeboards away from equipment panels',()=>{
    for(const map of [radio1,radio2,radio3]){
        const boards=map.objects.filter(o=>o.fieldAction==='sign');
        assert.deepEqual(boards.map(o=>o.x).sort(),map===radio2?[5,7]:map===radio1?[5]:[7]);
        for(const sign of boards){
            assert.equal(sign.y,1);
            assert.equal(tileAt(map,'Decor',sign),578);
            assert.equal(sign.label,sign.x===5 ? (map===radio1?'上二层':'上三层') : (map===radio2?'下一层':'下二层'));
            assert.ok(map.walk[2*map.width+sign.x]);
        }
    }
});
