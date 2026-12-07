const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { findRoute } = require('../.logic-build/application/Navigation');
const { fleetOptions } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { movementBarrier } = require('../.logic-build/content/definitions/MapDefinition');
const { maps } = require('../tools/export-v1-content.cjs').build();

const { r01_world: worldMap, r02_tideworks: tideworks, r03_windlock: windlock } = maps;
const byId = (snapshot, id) => snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === id).components;
const hero = snapshot => byId(snapshot, 'actor.protagonist');
const tank = snapshot => byId(snapshot, 'vehicle.first');
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const move = (world, direction) => send(world, { type: 'Move', direction });
const interact = (world, objectId) => send(world, { type: 'Interact', objectId });
const relocate = (snapshot, map, position, mode = 'drive') => {
    const save = structuredClone(snapshot);
    save.map.mapId = map.id;
    hero(save).position = { ...position, mapId: map.id, facing: position.facing ?? 'east' };
    hero(save).driver.mode = mode;
    if (mode === 'drive') tank(save).position = hero(save).position;
    return save;
};
function checkpoint(map, position, mode) {
    const initial = structuredClone(new GameWorld(maps).snapshot());
    Object.assign(initial.flags, { R01_HOME: true, R01_FIRST_TANK: true, R01_SURFACE: true });
    initial.map.safeDistance = 8;
    return relocate(initial, map, position, mode);
}

test('a live roadblock stops movement, uses one main shot and stays open when the game is restored', () => {
    const position = { x: 16, y: 14 };
    const barrier = windlock.objects.find(object => object.fieldAction === 'breach');
    const save = checkpoint(windlock, position);
    const behind = { x: barrier.x + 1, y: barrier.y };
    const goal = point => point.x === behind.x && point.y === behind.y;
    assert.notDeepEqual(findRoute(windlock, position, goal, 'drive'), ['east', 'east']);
    assert.deepEqual(findRoute(windlock, position, goal, 'drive', { [barrier.flag]: true }), ['east', 'east']);
    const world = GameWorld.restore(maps, save);
    assert.ok(move(world, 'east').events.some(event => event.type === 'Blocked'));
    assert.equal(hero(world.snapshot()).position.x, position.x);
    const opened = interact(world, barrier.id);
    assert.ok(opened.events.some(event => event.data.fieldImpact === 'breach'));
    assert.equal(tank(opened.snapshot).vehicle.ammo, tank(save).vehicle.ammo - 1);
    assert.equal(opened.snapshot.flags[barrier.flag], true);
    assert.deepEqual(opened.snapshot.mapChanges[windlock.id].resolvedIds, [barrier.id]);
    const reopened = GameWorld.restore(maps, opened.snapshot);
    assert.equal(movementBarrier(windlock, barrier, 'drive', reopened.snapshot().flags), undefined);
    interact(reopened, barrier.id);
    assert.equal(tank(reopened.snapshot()).vehicle.ammo, tank(save).vehicle.ammo - 1);
    assert.equal(hero(move(reopened, 'east').snapshot).position.x, barrier.x);

    const noAmmo = checkpoint(windlock, position);
    tank(noAmmo).vehicle.ammo = 0;
    const attempted = interact(GameWorld.restore(maps, noAmmo), barrier.id);
    assert.ok(attempted.events.some(event => /剩一发/.test(event.data.text)));
    assert.equal(attempted.snapshot.flags[barrier.flag], undefined);
    assert.equal(tank(attempted.snapshot).vehicle.ammo, 0);
});

test('crossing the cannon zone spends armor once per entered tile and the local shutoff survives saving', () => {
    const zone = windlock.cannonZones[0];
    const control = windlock.objects.find(object => object.fieldAction === 'disable-cannon');
    const approach = { x: zone.x - 1, y: 15 };
    const save = checkpoint(windlock, approach);
    save.flags.R03_SCREEN_BREACHED = true;
    const world = GameWorld.restore(maps, save);
    const first = move(world, 'east');
    const impact = first.events.find(event => event.data.fieldImpact === 'cannon');
    assert.equal(impact?.data.damage, zone.damage);
    assert.equal(tank(first.snapshot).vehicle.sp, tank(save).vehicle.sp - zone.damage);
    assert.equal(send(world, { type: 'Wait' }).events.some(event => event.data.fieldImpact), false);
    const next = move(world, 'east');
    assert.equal(tank(next.snapshot).vehicle.sp, tank(save).vehicle.sp - zone.damage * 2);
    const walk = relocate(next.snapshot, windlock, { x: control.x, y: control.y + 1 }, 'walk');
    const foot = GameWorld.restore(maps, walk);
    assert.equal(move(foot, 'east').events.some(event => event.data.fieldImpact), false);
    const cut = interact(foot, control.id);
    assert.equal(cut.snapshot.flags[zone.disabledFlag], true);
    const restored = GameWorld.restore(maps, relocate(cut.snapshot, windlock, approach));
    const safe = move(restored, 'east');
    assert.equal(safe.events.some(event => event.data.fieldImpact), false);
    assert.equal(tank(safe.snapshot).vehicle.sp, tank(next.snapshot).vehicle.sp);
});

test('vehicle withdrawal from each south-road site lands on the original main-map approach', () => {
    for (const map of [tideworks, windlock]) {
        const start = Object.values(map.spawns)[0];
        const before = checkpoint(map, start);
        before.returnPoints.r01_pine = { ...maps.r01_pine.spawns.gate_safe, mapId: 'r01_pine' };
        const device = {instanceId:'beacon',templateId:'item.r01.route_beacon'};
        byId(before,'inventory.party').inventory.items.push(device);
        const world = GameWorld.restore(maps, before);
        const options = fleetOptions(world.snapshot(), map, maps);
        const evacuation = options.find(option => option.command.destination === worldMap.id);
        assert.ok(evacuation?.enabled);
        assert.equal(options.some(option => option.command.destination === 'r01_pine'), false);
        const pending = send(world, evacuation.command);
        assert.ok(pending.ok, pending.error);
        assert.equal(pending.snapshot.pending.targetSpawnId, 'from_tideworks');
        const transitioned = send(world, { type: 'CommitTransition', transitionId: pending.snapshot.pending.id });
        assert.ok(transitioned.ok, transitioned.error);
        const outside = { ...worldMap.spawns.from_tideworks, mapId: worldMap.id };
        assert.deepEqual(hero(transitioned.snapshot).position, outside);
        assert.deepEqual(tank(transitioned.snapshot).position, outside);
        assert.ok(fleetOptions(transitioned.snapshot, worldMap, maps).some(option => option.command.destination === 'r01_pine'));
        const crossTown=fleetOptions(transitioned.snapshot,worldMap,maps).find(option=>option.command.destination==='r01_pine');
        const moveTown=send(world,crossTown.command);
        assert.ok(moveTown.ok,moveTown.error);
        assert.ok(send(world,{type:'AbortTransition',transitionId:moveTown.snapshot.pending.id}).ok);
        assert.deepEqual(hero(world.snapshot()).position,outside);
        assert.deepEqual(tank(world.snapshot()).position,outside);
        const retry=send(world,crossTown.command);
        assert.ok(send(world,{type:'CommitTransition',transitionId:retry.snapshot.pending.id}).ok);
        assert.equal(hero(world.snapshot()).position.mapId,'r01_pine');
        assert.deepEqual(tank(world.snapshot()).position,hero(world.snapshot()).position);
        assert.ok(byId(world.snapshot(),'inventory.party').inventory.items.some(item=>item.instanceId===device.instanceId));

        const onFoot = checkpoint(map, start, 'walk');
        assert.equal(send(GameWorld.restore(maps, onFoot), evacuation.command).ok, false);
    }
});
