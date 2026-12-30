const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { surveyPath } = require('../.logic-build/application/Navigation');
const { isEncounterSafe, movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { createHunterStart } = require('../.logic-build/simulation/HunterStart');
const { facedInteraction } = require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');

const { maps, views } = build();
const { r09_salt: salt, r10_bridge: bridge, r10_wind: wind, r10_vault: vault } = maps;
const modes = ['walk', 'drive'];
const exitTo = (map, target) => map.portals.find(portal => portal.targetMapId === target.id);
const from = (map, previous) => map.spawns[exitTo(previous,map).targetSpawnId];
const path = (map, start, goal, mode = 'walk', flags = {}) => surveyPath(map, start, [goal], mode, flags);
const objectAt = (map, id) => map.objects.find(object => object.id === id);
const layerTile = (map, layer, point) => views[map.id].layers.find(row => row.name === layer).data[point.y*map.width+point.x];

test('both Salt Ferry routes are open before roadwork, with legal primary and backup landings', () => {
    const lakeArrival = salt.spawns.from_r09_lock_saltflats;
    for (const town of [bridge,wind]) for (const mode of modes) {
        for (const [source, target, arrival] of [[salt,town,lakeArrival],[town,salt,from(town,salt)]]) {
            const portal = exitTo(source,target);
            assert.equal(portal.requiresFlag,undefined);
            assert.equal(portal.requiresMode,undefined);
            assert.equal(portal.fareKind,undefined);
            for (const y of [portal.y,portal.y+1]) {
                const lane = {x:portal.x,y};
                assert.equal(portalAt(source,lane),portal);
                assert.ok(path(source,arrival,lane,mode)?.length > 1);
            }
            const landingIds = [portal.targetSpawnId,...portal.alternateSpawnIds];
            const landings = landingIds.map(id=>target.spawns[id]);
            assert.notDeepEqual(landings[0],landings[1]);
            for (const landing of landings) {
                const reverse = exitTo(target,source);
                assert.equal(Math.abs(reverse.x-landing.x),1);
                assert.equal(portalAt(target,landing),undefined);
                assert.equal(movementBarrier(target,landing,mode,{}),undefined);
                assert.ok(isEncounterSafe(target,landing));
                assert.equal(path(target,landing,{x:reverse.x,y:landing.y},mode).length,2);
            }
        }
    }
    const board = objectAt(salt,'site.r09.roster');
    assert.equal(layerTile(salt,'Structures',board),578);
    assert.equal(facedInteraction(salt,{mapId:salt.id,x:15,y:9,facing:'north'},[board.id],salt.objects,'inspect')?.id,board.id);
});

test('a parked vehicle stays in place and the player arrives at a backup landing after transition and reload', () => {
    const traveler = snapshot => snapshot.ecs.entities.find(entity=>entity.components.driver).components;
    const car = snapshot => snapshot.ecs.entities.find(entity=>entity.components.vehicle).components;
    for (const [source,target,x,y,direction] of [
        [salt,bridge,1,9,'west'],[bridge,salt,27,15,'east'],
        [salt,wind,28,9,'east'],[wind,salt,1,15,'west'],
        [vault,bridge,6,9,'south'],
    ]) {
        const snapshot = createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
        snapshot.map.mapId = source.id;
        traveler(snapshot).position = {x,y,facing:direction,mapId:source.id};
        traveler(snapshot).driver.mode = 'walk';
        Object.assign(snapshot.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,BRIDGE_DRAINED:true});
        const portal = exitTo(source,target);
        const parked = {...target.spawns[portal.targetSpawnId],mapId:target.id};
        car(snapshot).position = parked;
        const world = GameWorld.restore(maps,snapshot);
        const move = world.dispatch(world.snapshot().commandSequence+1,{type:'Move',direction});
        assert.ok(move.ok);
        const transition = move.snapshot.pending;
        assert.equal(transition?.targetSpawnId,portal.alternateSpawnIds[0]);
        const commit = world.dispatch(move.snapshot.commandSequence+1,{type:'CommitTransition',transitionId:transition.id});
        assert.ok(commit.ok);
        const arrived = GameWorld.restore(maps,JSON.parse(JSON.stringify(commit.snapshot))).snapshot();
        assert.deepEqual(traveler(arrived).position,{...target.spawns[portal.alternateSpawnIds[0]],mapId:target.id});
        assert.deepEqual(car(arrived).position,parked);
    }
});

test('both river crossings and both ridge ramps change the route only when their own gate is opened', () => {
    const cases = [
        {map:bridge, start:{x:19,y:11}, goal:{x:19,y:6}, y:9, gateX:[19,20], flag:'BRIDGE_DRAINED', other:'WIND_STATION', bypass:[4,5]},
        {map:wind, start:{x:14,y:12}, goal:{x:14,y:7}, y:8, gateX:[13,14], flag:'WIND_STATION', other:'BRIDGE_DRAINED', bypass:[24,25]},
    ];
    for (const {map,start,goal,y,gateX,flag,other,bypass} of cases) for (const mode of modes) {
        for (const [a,b] of [[start,goal],[goal,start]]) {
            const covered = path(map,a,b,mode,{[other]:true});
            const cleared = path(map,a,b,mode,{[flag]:true});
            assert.ok(covered.some(point=>point.y===y && bypass.includes(point.x)));
            assert.ok(cleared.some(point=>point.y===y && gateX.includes(point.x)));
            assert.ok(cleared.length < covered.length);
        }
        for (const x of gateX) {
            assert.equal(movementBarrier(map,{x,y},mode,{[other]:true})?.kind,'entry');
            assert.equal(movementBarrier(map,{x,y},mode,{[flag]:true}),undefined);
        }
    }
});

test('shops and witnesses can be reached and both battle targets can be approached in a vehicle before roadwork', () => {
    for (const [map,witness] of [[bridge,'npc.r10.keeper'],[wind,'npc.r10.porter']]) {
        const arrival = from(map,salt);
        const services = [witness,'facility.r01.equipment','facility.r01.vehicle-equipment','facility.r01.inn'];
        for (const id of services) {
            const object = objectAt(map,id);
            const position = {mapId:map.id,x:object.x,y:object.y,facing:'north'};
            assert.ok(path(map,arrival,position)?.length > 1,id);
            assert.equal(facedInteraction(map,position,[id],map.objects,'talk')?.id,id);
            if (id === 'facility.r01.vehicle-equipment') assert.ok(path(map,arrival,position,'drive')?.length > 1);
        }
    }
    for (const [map,id,table,x,y] of [
        [bridge,'enemy.r10.rivets','encounter.bounty.rivets',24,13],
        [wind,'enemy.r10.brood','encounter.bounty.brood',10,12],
    ]) {
        const position = {mapId:map.id,x,y,facing:'north'};
        for (const mode of modes) assert.ok(path(map,from(map,salt),position,mode)?.length > 1);
        const target = facedInteraction(map,position,[id],map.objects,'inspect');
        assert.equal(target?.id,id);
        assert.equal(target.encounterTableId,table);
    }
});

test('the visible well points to a foot-only survey directly above the buried station', () => {
    const station = objectAt(wind,'site.r10.platform');
    const tracks = objectAt(wind,'site.r10.tracks');
    const well = {x:14,y:15};
    assert.equal(layerTile(wind,'Decor',well),573);
    assert.equal(station.x,well.x);
    assert.equal(station.y,well.y-3);
    assert.equal(tracks.x,well.x+3);
    assert.equal(tracks.y,well.y);
    assert.equal(station.buried,true);
    assert.equal(station.requiresMode,'walk');
    assert.equal(station.unlockFlag,undefined);
    assert.equal(station.grantItems,undefined);
    assert.ok(path(wind,from(wind,salt),station)?.length > 1);
    assert.ok(movementBarrier(wind,well,'walk',{}));
    const ids = [station.id];
    const near = {mapId:wind.id,x:station.x,y:station.y+1,facing:'north'};
    assert.equal(facedInteraction(wind,near,ids,wind.objects,'inspect'),undefined);
    assert.equal(facedInteraction(wind,{...near,y:station.y},ids,wind.objects,'inspect')?.id,station.id);
    const evidence = {mapId:wind.id,x:tracks.x,y:tracks.y+1,facing:'north'};
    assert.equal(facedInteraction(wind,evidence,[tracks.id],wind.objects,'inspect')?.id,tracks.id);
    const wheel = objectAt(bridge,'site.r10.sluice');
    const operator = {mapId:bridge.id,x:wheel.x,y:wheel.y+1,facing:'north'};
    assert.ok(path(bridge,from(bridge,salt),operator)?.length > 1);
    assert.equal(facedInteraction(bridge,operator,[wheel.id],bridge.objects,'inspect')?.id,wheel.id);
});

test('the drained bridge vault opens on foot, anchors the screen chest, and lets the party turn around a parked car', () => {
    const entry = exitTo(bridge,vault);
    const exit = exitTo(vault,bridge);
    const drained = {BRIDGE_DRAINED:true};
    assert.match(movementBarrier(bridge,entry,'walk',{}).text,/闸轮/);
    assert.match(movementBarrier(bridge,entry,'drive',drained).text,/下车/);
    assert.ok(path(bridge,from(bridge,salt),entry,'walk',drained)?.length > 1);
    assert.ok(vault.drive.every(cell=>!cell));
    const returns = [exit.targetSpawnId,...exit.alternateSpawnIds].map(id=>bridge.spawns[id]);
    assert.deepEqual(returns.map(p=>[p.x,p.y]),[[15,5],[14,5],[16,5]]);
    for (const position of returns) {
        assert.equal(portalAt(bridge,position),undefined);
        assert.equal(movementBarrier(bridge,position,'walk',drained),undefined);
    }
    const chest = objectAt(vault,'chest.r10.screen');
    const reach = {mapId:vault.id,x:chest.x,y:chest.y+1,facing:'north'};
    assert.equal(chest.fieldAction,'chest');
    assert.deepEqual(chest.grantItems,['item.fc.d8']);
    assert.match(readFileSync(join(__dirname,'../config/chapter01/vehicle-supplies.tsv'),'utf8'),/^item\.fc\.d8\t护屏\t/m);
    assert.equal(layerTile(vault,'Structures',chest),773);
    assert.ok(movementBarrier(vault,chest,'walk',drained));
    assert.equal(facedInteraction(vault,reach,[chest.id],vault.objects,'inspect')?.id,chest.id);
    assert.ok(path(vault,from(vault,bridge),reach,'walk',drained)?.length > 1);
    assert.ok(path(vault,reach,exit,'walk',drained)?.length > 1);
});
