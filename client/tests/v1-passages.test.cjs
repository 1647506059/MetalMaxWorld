const test = require('node:test');
const assert = require('node:assert/strict');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { findRoute } = require('../.logic-build/application/Navigation');
const { DIRECTIONS } = require('../.logic-build/simulation/contracts/Contracts');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { maps } = require('../tools/export-v1-content.cjs').build();
const { mapPassage } = loadPresentation('presentation/shared/MapPassage.ts');
const hero = s => s.ecs.entities.find(e => e.components.driver).components;
const tank = s => s.ecs.entities.find(e => e.components.vehicle).components;

test('every arrival and return sits one tile from the paired physical door with safe vehicle clearance',()=> {
    for (const source of Object.values(maps)) for (const portal of source.portals) {
        const target = maps[portal.targetMapId];
        const arrival = target.spawns[portal.targetSpawnId];
        const safeReturn = source.spawns[portal.returnSpawnId];
        assert.equal(portal.animate,true,portal.id);
        for (const [map,spawn,other] of [[target,arrival,source],[source,safeReturn,target]]) {
            assert.ok(passable(map,spawn,'walk'),portal.id);
            if (portal.requiresMode !== 'walk') assert.ok(passable(map,spawn,'drive'),portal.id);
            assert.equal(portalAt(map,spawn),undefined,portal.id);
            const heading = DIRECTIONS[spawn.facing];
            const doorstep = {x:spawn.x-heading.x,y:spawn.y-heading.y};
            if (other.campCode) {
                const tents = map.objects.find(o=>o.campMapId===other.id);
                assert.equal(tents.fieldAction,'camp-entry');
                assert.equal(doorstep.y,tents.y);
                assert.ok([tents.x,tents.x+2].includes(doorstep.x));
                assert.equal(portalAt(map,doorstep),undefined,'entering a tent requires a deliberate interaction');
            } else assert.equal(portalAt(map,doorstep)?.targetMapId,other.id,portal.id);
        }
    }
});

test('the laboratory transfer opens from both lanes and from a save parked inside the east opening', () => {
    const lab = maps.r01_lab;
    const atGate = (x, y, mode = 'drive', firstTank = true) => {
        const snapshot = JSON.parse(JSON.stringify(new GameWorld(maps).snapshot()));
        Object.assign(snapshot.flags, { R01_FALL: true, R01_BULKHEAD: true, R01_FIRST_TANK: firstTank });
        hero(snapshot).driver.mode = mode;
        hero(snapshot).position = { mapId: lab.id, x, y, facing: 'east' };
        tank(snapshot).position = { ...hero(snapshot).position };
        return GameWorld.restore(maps, snapshot);
    };

    for (const world of [atGate(34, 16, 'walk'), atGate(34, 16, 'drive', false)]) {
        const result = world.dispatch(1, { type: 'Step', direction: 'east', distance: 0.5 });
        assert.equal(result.snapshot.pending, null);
        assert.ok(result.events.some(event => event.type === 'Blocked'));
    }

    for (const [x, y, direction] of [[34, 15, 'east'], [34, 16, 'east'], [36, 16, 'north']]) {
        const world = atGate(x, y);
        const first = world.dispatch(1, { type: 'Step', direction, distance: 0.4 });
        assert.equal(first.ok, true);
        assert.equal(first.snapshot.pending, null);
        const second = world.dispatch(2, { type: 'Step', direction, distance: 0.2 });
        const pending = second.snapshot.pending;
        assert.equal(pending?.portalId, 'portal.r01.lab_transfer');
        assert.deepEqual(pending.returnPoint, { ...lab.spawns.transfer_safe, mapId: lab.id });

        const arrived = world.dispatch(3, { type: 'CommitTransition', transitionId: pending.id });
        const factory = maps.r01_factory;
        const arrival = { ...factory.spawns.from_lab, mapId: factory.id };
        assert.equal(arrived.snapshot.map.mapId, factory.id);
        assert.deepEqual(hero(arrived.snapshot).position, arrival);
        assert.deepEqual(tank(arrived.snapshot).position, arrival);
    }
});

test('leaving Rust River can route away from the entrance without running straight back into town',()=> {
    const world = maps.r01_world, start = world.spawns.from_town;
    const route = findRoute(world,start,p=>p.x===70 && p.y===42,'drive');
    const p = {x:start.x,y:start.y};
    for (const direction of route) {
        p.x += DIRECTIONS[direction].x; p.y += DIRECTIONS[direction].y;
        assert.equal(portalAt(world,p),undefined);
    }
    assert.deepEqual(p,{x:70,y:42});
});

function atRustRiver(mode, failPrepare = false) {
    const snapshot = JSON.parse(JSON.stringify(new GameWorld(maps).snapshot()));
    snapshot.map.mapId = 'r01_world';
    snapshot.flags.R01_FATHER_NEWS = true;
    snapshot.flags.R01_FIRST_TANK = true;
    hero(snapshot).driver.mode = mode;
    hero(snapshot).position = {mapId:'r01_world',x:68,y:51,facing:'north'};
    tank(snapshot).position = {...hero(snapshot).position};
    const port = {
        animatePassages:true,
        async prepare(map) {
            if (failPrepare && map.id === 'r01_town') throw Error('Town preparation failed');
            return {instanceId:map.id,async activate(){},dispose(){}};
        },
    };
    return new GameApplication(maps,port,123,snapshot);
}

test('continuous arrival stages move and fade on both sides, clear offsets, and keep a parked tank in its original map', async () => {
    const app = atRustRiver('walk');
    await app.start();
    const parked = tank(app.snapshot).position;
    const phases = [];
    app.subscribe((snapshot) => {
        const passage = app.scenes.passage;
        if (passage && phases[phases.length-1]?.passage !== passage)
            phases.push({passage,mapId:snapshot.map.mapId,busy:app.scenes.busy});
    });
    assert.ok(app.send({type:'Step',direction:'north',distance:.4}).ok);
    assert.equal(app.snapshot.pending,null);
    assert.ok(app.send({type:'Step',direction:'north',distance:.2}).ok);
    assert.ok(app.snapshot.pending);
    assert.equal(app.scenes.passage.phase,'departure');
    assert.equal(app.send({type:'Move',direction:'north'}).ok,false);
    assert.throws(()=>app.save(),/stable/);
    assert.equal(await app.scenes.transition(),true);
    assert.equal(app.scenes.passage,null);
    assert.deepEqual(phases.map(x=>[x.passage.phase,x.mapId,x.busy]),[
        ['departure','r01_world',true],['loading','r01_world',true],['arrival','r01_town',true],
    ]);
    const [out,,into] = phases.map(x=>x.passage);
    assert.ok(Math.abs(out.from.y-50.4)<1e-9);
    assert.ok(out.to.y < out.from.y);
    assert.equal(mapPassage(out,out.mapId,out.startedAt).opacity,0);
    assert.equal(mapPassage(out,out.mapId,out.startedAt+out.durationMs).opacity,1);
    assert.equal(mapPassage(into,into.mapId,into.startedAt).opacity,1);
    assert.equal(mapPassage(into,into.mapId,into.startedAt+into.durationMs).opacity,0);
    assert.ok(into.from.y > into.to.y);
    assert.deepEqual(hero(app.save()).position,{...maps.r01_town.spawns.south_gate,mapId:'r01_town'});
    assert.deepEqual(tank(app.save()).position,parked);
    app.dispose();
});

test('failed scene preparation lands a driven vehicle outside the gate and clears the passage',async()=> {
    const app = atRustRiver('drive',true);
    await app.start();
    assert.ok(app.send({type:'Move',direction:'north'}).ok);
    assert.equal(await app.scenes.transition(),false);
    assert.equal(app.scenes.passage,null);
    assert.equal(app.snapshot.pending,null);
    assert.equal(app.scenes.blocked,false);
    assert.match(app.scenes.lastError,/Town preparation failed/);
    const position = {...maps.r01_world.spawns.from_town,mapId:'r01_world'};
    assert.deepEqual(hero(app.save()).position,position);
    assert.deepEqual(tank(app.save()).position,position);
    app.dispose();
});
