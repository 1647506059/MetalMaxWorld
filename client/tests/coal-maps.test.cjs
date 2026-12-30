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
const { r11_falls:falls, r11_tower:tower, r12_coal:coal, r12_canal:canal,
    r12_town:town, r12_lab:lab, r12_greenhouse:greenhouse } = maps;
const opened = { COAL_CLEARED:true };
const modes = ['walk','drive'];
const exitTo = (map,target) => map.portals.find(portal => portal.targetMapId === target.id);
const arrival = (map,previous) => map.spawns[exitTo(previous,map).targetSpawnId];
const object = (map,id) => map.objects.find(entry => entry.id === id);
const position = (map,x,y,facing='north') => ({x,y,facing,mapId:map.id});
const tileAt = (map,layer,{x,y}) => views[map.id].layers.find(entry => entry.name === layer).data[y*map.width+x];
const path = (map,start,goal,mode='walk',flags={}) => surveyPath(map,start,[goal],mode,flags);

test('either southern leg and the culvert remain available while the forest road is closed', () => {
    for (const previous of [falls,tower]) {
        for (const mode of modes) {
            const start = arrival(coal,previous);
            const other = previous === falls ? tower : falls;
            assert.ok(path(coal,start,exitTo(coal,other),mode)?.length > 1);
            assert.equal(path(coal,start,exitTo(coal,town),mode),undefined);
            assert.ok(path(coal,start,exitTo(coal,town),mode,opened)?.length > 1);
            for (const x of [14,15]) {
                assert.equal(movementBarrier(coal,{x,y:5},mode,{})?.kind,'entry');
                for (let y=0;y<=6;y++) assert.equal(movementBarrier(coal,{x,y},mode,opened),undefined);
                assert.equal(movementBarrier(town,{x,y:20},mode,{})?.kind,'entry');
                assert.equal(movementBarrier(town,{x,y:20},mode,opened),undefined);
            }
        }
        assert.ok(path(coal,arrival(coal,previous),exitTo(coal,canal))?.length > 1);
        assert.ok(path(coal,arrival(coal,canal),exitTo(coal,previous))?.length > 1);
    }
    for (const [source,target] of [[coal,town],[town,coal]]) {
        const portal = exitTo(source,target);
        assert.equal(portal.requiresFlag,'COAL_CLEARED');
        assert.equal(portal.requiresMode,undefined);
        for (const x of [14,15]) assert.equal(portalAt(source,{x,y:portal.y}),portal);
        for (const id of [portal.targetSpawnId,...portal.alternateSpawnIds]) {
            const landing = target.spawns[id];
            assert.ok(isEncounterSafe(target,landing));
            for (const mode of modes) assert.equal(movementBarrier(target,landing,mode,opened),undefined);
        }
    }
});

test('shops, witnesses and map fixtures have a clear interaction tile', () => {
    for (const [map,previous,id,x,y] of [
        [coal,falls,'npc.r12.fireman',10,7],
        [town,canal,'facility.r01.equipment',6,12],
        [town,canal,'facility.r01.vehicle-equipment',23,12],
        [town,canal,'facility.r01.inn',6,6],
        [town,canal,'npc.r12.forester',19,10],
        [lab,town,'npc.r12.scholar',5,8],
    ]) {
        const stand = position(map,x,y);
        assert.ok(path(map,arrival(map,previous),stand)?.length > 1,id);
        if (id.startsWith('facility.')) assert.ok(path(map,arrival(map,coal),stand,'drive',opened)?.length > 1,id);
        assert.deepEqual(object(map,id).resident,{x,y:y-1});
        assert.equal(facedInteraction(map,stand,[id],map.objects,'talk')?.id,id);
    }
    assert.equal(object(town,'facility.r01.inn').fieldAction,'rest');
    assert.ok(object(town,'sign.r12.town.gravel').text.includes('砾关'));
    for (const [map,previous,id,x,y,gid] of [
        [coal,falls,'site.r12.fire',12,5,779],
        [canal,coal,'site.r12.valve',8,5,780],
        [lab,town,'site.r12.manual',7,4,776],
        [lab,town,'site.r12.lens',12,4,779],
        [greenhouse,lab,'site.r12.shade',4,4,779],
        [canal,coal,'chest.r12.canal',3,5,571],
        [lab,town,'chest.r12.lab',13,8,773],
        [greenhouse,lab,'chest.r12.greenhouse',4,8,783],
    ]) {
        const target = object(map,id);
        const stand = position(map,x,y+1);
        assert.equal(target.requiresMode,'walk',id);
        assert.equal(target.fieldAction,id.startsWith('chest.') ? 'chest' : undefined);
        assert.deepEqual({x:target.x,y:target.y},{x,y});
        assert.equal(tileAt(map,'Structures',target),gid);
        assert.ok(path(map,arrival(map,previous),stand)?.length > 1,id);
        assert.equal(facedInteraction(map,stand,[id],map.objects,'inspect')?.id,id);
        assert.equal(facedInteraction(map,{...stand,facing:'east'},[id],map.objects,'inspect'),undefined);
    }
    for (const map of [canal,lab,greenhouse]) {
        const chests = views[map.id].layers.flatMap(layer => layer.data.filter(gid => [571,773,783].includes(gid)));
        assert.equal(chests.length,1,map.id);
        assert.ok(map.drive.every(cell => !cell),map.id);
        for (const portal of map.portals) assert.equal(portal.requiresMode,'walk',portal.id);
    }
    for (const [map,previous,id,key,x,y,allowedModes] of [
        [town,coal,'enemy.r12.furnace','furnace',22,15,modes],
        [greenhouse,lab,'enemy.r12.pupa','pupa',11,5,['walk']],
    ]) {
        const stand = position(map,x,y);
        for (const mode of allowedModes) assert.ok(path(map,arrival(map,previous),stand,mode,opened)?.length > 1,id);
        const target = facedInteraction(map,stand,[id],map.objects,'inspect');
        assert.equal(target?.kind,'visible-enemy');
        assert.equal(target.requiresMode,key === 'pupa' ? 'walk' : undefined);
        assert.equal(target.encounterTableId,'encounter.bounty.'+key);
    }
});

const driver = snapshot => snapshot.ecs.entities.find(entity => entity.components.driver).components;
const car = snapshot => snapshot.ecs.entities.find(entity => entity.components.vehicle).components;
function startAt(parked,flags={}) {
    const seed = createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    seed.map.mapId = parked.mapId;
    driver(seed).position = {...parked};
    driver(seed).driver.mode = 'drive';
    car(seed).position = {...parked};
    Object.assign(seed.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true},flags);
    return GameWorld.restore(maps,seed);
}
function dispatch(world,command) {
    const result = world.dispatch(world.snapshot().commandSequence+1,command);
    assert.ok(result.ok,JSON.stringify([command,result.error]));
    return result;
}
function enter(world,target) {
    const snapshot = world.snapshot();
    const hero = driver(snapshot);
    const source = maps[hero.position.mapId];
    const portal = exitTo(source,target);
    const route = path(source,hero.position,portal,hero.driver.mode,snapshot.flags);
    assert.ok(route?.length > 1,portal.id);
    const directions = {'0,-1':'north','1,0':'east','0,1':'south','-1,0':'west'};
    for (let i=1;i<route.length;i++) {
        const from = route[i-1], to = route[i];
        const direction = directions[[to.x-from.x,to.y-from.y].join(',')];
        const { snapshot:next } = dispatch(world,{type:'Move',direction});
        if (i<route.length-1) assert.equal(next.pending,null);
    }
    const { pending } = world.snapshot();
    assert.equal(pending?.targetMapId,target.id);
    const { snapshot:landed } = dispatch(world,{type:'CommitTransition',transitionId:pending.id});
    assert.deepEqual(driver(landed).position,{...target.spawns[pending.targetSpawnId],mapId:target.id});
    assert.ok(isEncounterSafe(target,driver(landed).position));
    return landed;
}

test('one driver can park at the culvert, visit town and return to the same car', () => {
    const parked = position(coal,1,8,'west');
    const world = startAt(parked);
    const blocked = dispatch(world,{type:'Move',direction:'west'});
    assert.equal(blocked.snapshot.pending,null);
    assert.match(blocked.events.find(event => event.type === 'Blocked').data.text,/下车/);
    dispatch(world,{type:'ChangeTravelMode',mode:'walk'});
    for (const target of [canal,town,canal,coal]) {
        assert.deepEqual(car(enter(world,target)).position,parked);
    }
    const resumed = GameWorld.restore(maps,JSON.parse(JSON.stringify(world.snapshot())));
    const foot = driver(resumed.snapshot()).position;
    assert.deepEqual(foot,position(coal,1,7,'east'));
    const boarded = dispatch(resumed,{type:'ChangeTravelMode',mode:'drive'}).snapshot;
    assert.equal(driver(boarded).driver.mode,'drive');
    assert.deepEqual(driver(boarded).position,car(boarded).position);
});

test('the opened road carries a vehicle both ways and the lab keeps it parked outside', () => {
    const world = startAt(position(coal,14,6),opened);
    for (const target of [town,coal,town]) {
        const snapshot = enter(world,target);
        assert.equal(driver(snapshot).driver.mode,'drive');
        assert.deepEqual(car(snapshot).position,driver(snapshot).position);
    }
    const parked = position(town,14,9);
    const visitor = startAt(parked,opened);
    dispatch(visitor,{type:'ChangeTravelMode',mode:'walk'});
    for (const target of [lab,greenhouse,lab,town]) {
        assert.deepEqual(car(enter(visitor,target)).position,parked);
    }
    const leftOfCar = position(town,13,9,'south');
    assert.deepEqual(driver(visitor.snapshot()).position,leftOfCar);
    const boarded = dispatch(visitor,{type:'ChangeTravelMode',mode:'drive'}).snapshot;
    assert.deepEqual(driver(boarded).position,car(boarded).position);
});
