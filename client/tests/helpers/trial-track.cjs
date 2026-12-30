// Shared headless fixture. Travel between distant towns uses checkpoints. Recruitment,
// the pump encounter and local movement go through GameWorld commands.
const assert = require('node:assert/strict');
const { GameWorld } = require('../../.logic-build/simulation/GameWorld');
const { southRoadObjective } = require('../../.logic-build/simulation/systems/ChapterSystem');
const { hasOpenRoadEnding } = require('../../.logic-build/simulation/systems/TownLifeSystem');
const { findRoute } = require('../../.logic-build/application/Navigation');
const { maps } = require('../../tools/export-v1-content.cjs').build();

const byId = (s, id) => s.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
const hero = s => byId(s, 'actor.protagonist');
const mechanic = 'npc.r02.mechanic.wen_lan';
const fighter = 'npc.r03.fighter.qiao_lin';
const { r01_world: rust, r02_tideworks: tideworks, r03_windlock: windlock } = maps;
const { r01_pine: pine, r01_pine_room_vehicle: workshop, r01_dune: dune, r01_dune_room_inn: inn } = maps;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);

function saveAt(map, point, flags = {}, mode = 'walk') {
    const save = structuredClone(new GameWorld(maps).snapshot());
    save.map.mapId = map.id;
    hero(save).position = { ...point, mapId: map.id };
    hero(save).driver.mode = mode;
    byId(save, 'vehicle.first').position = {
        ...(mode === 'walk' ? (map.spawns.garage ?? map.spawns.from_town ?? point) : point), mapId: map.id,
    };
    Object.assign(save.flags, { R01_FIRST_TANK: true, R01_SURFACE: true, ...flags });
    return save;
}

function resumeAt(world, map, point, mode = 'walk') {
    const save = structuredClone(world.snapshot());
    save.map.mapId = map.id;
    hero(save).position = { ...point, mapId: map.id };
    hero(save).driver.mode = mode;
    if (mode === 'drive') byId(save, 'vehicle.first').position = { ...hero(save).position };
    return GameWorld.restore(maps, save);
}

function go(world, map, destination) {
    const current = world.snapshot();
    const { position, driver } = hero(current);
    const route = findRoute(map, position, p => p.x === destination.x && p.y === destination.y, driver.mode, current.flags);
    for (const direction of route) {
        const result = send(world, { type: 'Move', direction });
        assert.ok(result.ok, result.error);
        assert.equal(result.snapshot.battle, null);
    }
}

function cross(world, direction, portalId) {
    const result = send(world, { type: 'Move', direction });
    assert.equal(result.snapshot.pending?.portalId, portalId);
    const committed = send(world, { type: 'CommitTransition', transitionId: result.snapshot.pending.id });
    assert.ok(committed.ok, committed.error);
}

function trialTrackStart() {
    const recruit = (world, id) => send(world, { type: 'Party', action: 'recruit', objectId: id });
    const save = saveAt(pine, pine.spawns.from_vehicle, { R01_HOME: true });
    let world = GameWorld.restore(maps, save);
    cross(world, 'north', pine.portals.find(portal => portal.targetMapId === workshop.id).id);
    go(world, workshop, { x: 6, y: 3 });
    assert.equal(recruit(world, mechanic).ok, false);

    world = resumeAt(world, rust, rust.spawns.from_tideworks, 'drive');
    cross(world, 'south', 'portal.r01.to_tideworks');
    go(world, tideworks, { x: 13, y: 8 });
    go(world, tideworks, tideworks.spawns.from_windlock);
    const locked = send(world, { type: 'Move', direction: 'south' });
    assert.equal(locked.snapshot.pending, null);
    assert.ok(locked.events.some(e => e.type === 'Blocked'));

    go(world, tideworks, { x: 21, y: 6 });
    send(world, { type: 'Interact', objectId: 'enemy.r02.scrap' });
    for (let turn = 0; turn < 8 && world.snapshot().battle.phase === 'command'; turn++) {
        const snapshot = world.snapshot();
        const target = snapshot.ecs.entities.map(entity => entity.components.battleUnit).find(unit => unit?.side === 'enemy' && unit.hp > 0);
        assert.ok(send(world, { type: 'BattleAction', battleId: snapshot.battle.id,
            action: { type: 'Attack', weapon: 'main', targetId: target.unitId } }).ok);
    }
    assert.equal(world.snapshot().battle.outcome, 'victory');
    assert.ok(send(world, { type: 'FinishBattle', battleId: world.snapshot().battle.id }).ok);
    assert.equal(world.snapshot().flags.TIDEWORKS_PUMP_CLEAR, true);
    go(world, tideworks, { x: 13, y: 8 });
    go(world, tideworks, tideworks.spawns.from_world);
    cross(world, 'north', 'portal.r02.to_world');

    world = resumeAt(world, pine, pine.spawns.from_vehicle);
    cross(world, 'north', pine.portals.find(portal => portal.targetMapId === workshop.id).id);
    go(world, workshop, { x: 6, y: 3 });
    assert.ok(recruit(world, mechanic).ok);
    assert.equal(byId(world.snapshot(), 'actor.companion.mechanic').partyMember.name, '温缆');

    world = resumeAt(world, dune, dune.spawns.from_inn);
    cross(world, 'north', dune.portals.find(portal => portal.targetMapId === inn.id).id);
    go(world, inn, { x: 5, y: 7 });
    assert.ok(recruit(world, fighter).ok);
    assert.equal(byId(world.snapshot(), 'actor.companion.fighter').partyMember.name, '乔临');
    assert.deepEqual(GameWorld.restore(maps, world.snapshot()).snapshot(), world.snapshot());

    world = resumeAt(world, tideworks, tideworks.spawns.from_world, 'drive');
    go(world, tideworks, { x: 13, y: 8 });
    go(world, tideworks, tideworks.spawns.from_windlock);
    cross(world, 'south', 'portal.r02.to_windlock');
    assert.equal(hasOpenRoadEnding(world.snapshot()), false);
    assert.match(southRoadObjective(world.snapshot()), /试跑道游荡群/);

    const trialEnemy = windlock.objects.find(object => object.id === 'enemy.r03.patrol');
    go(world, windlock, { x: trialEnemy.x, y: trialEnemy.y + 1 });
    return world;
}

module.exports = { trialTrackStart, maps, send, byId, hero, saveAt, resumeAt, go, cross };
