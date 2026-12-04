const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { southRoadObjective } = require('../.logic-build/simulation/systems/ChapterSystem');
const { hasOpenRoadEnding, retirementEnding } = require('../.logic-build/simulation/systems/TownLifeSystem');
const { vehicleAmmoCapacity } = require('../.logic-build/simulation/systems/VehicleSystem');
const { findRoute } = require('../.logic-build/application/Navigation');
const { maps } = require('../tools/export-v1-content.cjs').build();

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

test('existing south-road saves need the home milestone, then open a prepared scene in walk and drive modes', async () => {
    for (const mode of ['walk', 'drive']) {
        const save = saveAt(rust, rust.spawns.from_tideworks, {}, mode);
        const world = GameWorld.restore(maps, save);
        const locked = send(world, { type: 'Move', direction: 'south' });
        assert.equal(locked.snapshot.pending, null);
        assert.ok(locked.events.some(e => e.type === 'Blocked'));

        save.flags.R01_HOME = true;
        const prepared = [];
        const port = { async prepare(map) {
            prepared.push(map.id);
            return { instanceId: map.id, async activate() {}, dispose() {} };
        } };
        const app = new GameApplication(maps, port, 123, save);
        await app.start();
        assert.ok(app.send({ type: 'Move', direction: 'south' }).ok);
        assert.ok(await app.completeSceneTransition());
        assert.deepEqual(prepared, [rust.id, tideworks.id]);
        assert.deepEqual(hero(app.snapshot).position, { ...tideworks.spawns.from_world, mapId: tideworks.id });
        assert.equal(hero(app.snapshot).driver.mode, mode);
        const vehicle = byId(app.snapshot, 'vehicle.first');
        assert.equal(vehicle.position.mapId, mode === 'drive' ? tideworks.id : rust.id);
        app.dispose();
    }
});

test('each town stays connected with the southern fields by tank road', () => {
    for (const town of [pine, dune]) {
        const entrance = rust.portals.find(portal => portal.targetMapId === town.id);
        const doorstep = { x: rust.spawns[town.id].x, y: rust.spawns[town.id].y - 1 };
        assert.ok(findRoute(rust, rust.spawns[town.id], p => p.x === 69 && p.y === 94, 'drive').length);
        assert.ok(findRoute(rust, rust.spawns.from_tideworks, p => p.x === doorstep.x && p.y === doorstep.y, 'drive').length);
        assert.ok(entrance.trigger.x <= doorstep.x && doorstep.x < entrance.trigger.x + entrance.trigger.width);
    }
});

test('clear the pump, recruit at two town counters, win the trial-track fight and unlock the south-road ending', () => {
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
    assert.ok(send(world, { type: 'Interact', objectId: trialEnemy.id }).ok);
    assert.deepEqual(world.snapshot().battle.partyIds, [
        'actor.protagonist', 'actor.companion.mechanic', 'actor.companion.fighter',
    ]);
    for (let action = 0; action < 24 && world.snapshot().battle.phase === 'command'; action++) {
        const snapshot = world.snapshot();
        const actorId = snapshot.battle.activeMemberId;
        const weapon = actorId === 'actor.protagonist' ? 'main' : 'personal';
        const target = snapshot.ecs.entities.map(entity => entity.components.battleUnit)
            .find(unit => unit?.side === 'enemy' && unit.hp > 0);
        const result = send(world, { type: 'BattleAction', battleId: snapshot.battle.id,
            action: { type: 'Attack', actorId, weapon, targetId: target.unitId } });
        assert.ok(result.ok, result.error);
    }
    assert.equal(world.snapshot().battle.outcome, 'victory');
    assert.ok(send(world, { type: 'FinishBattle', battleId: world.snapshot().battle.id }).ok);
    assert.equal(hasOpenRoadEnding(world.snapshot()), true);
    assert.match(southRoadObjective(world.snapshot()), /南路已经恢复通行/);
    assert.equal(retirementEnding(world.snapshot()).title, '南路再通');

    const keeper = windlock.objects.find(object => object.id === 'enemy.r03.keeper');
    assert.equal(keeper.unlockFlag, 'WINDLOCK_PATROL_CLEAR');
    const approach = { x: keeper.x - 1, y: keeper.y, facing: 'east' };
    const terminalSave = structuredClone(resumeAt(world, windlock, approach, 'drive').snapshot());
    delete terminalSave.flags.WINDLOCK_PATROL_CLEAR;
    const closed = structuredClone(terminalSave);
    closed.mapChanges[windlock.id].resolvedIds = closed.mapChanges[windlock.id].resolvedIds.filter(id => id !== 'enemy.r03.patrol');
    const beforePatrol = GameWorld.restore(maps, closed);
    assert.equal(send(beforePatrol, { type: 'Interact', objectId: keeper.id }).snapshot.battle, null);
    const vehicle = byId(terminalSave, hero(terminalSave).driver.vehicleId).vehicle;
    vehicle.ammo = vehicleAmmoCapacity(vehicle);
    vehicle.sp = vehicle.maxSp;
    let terminal = GameWorld.restore(maps, terminalSave);
    assert.equal(terminal.snapshot().flags.WINDLOCK_PATROL_CLEAR, true, 'older post-patrol saves unlock the terminal fight');
    assert.ok(send(terminal, { type: 'Interact', objectId: keeper.id }).ok);
    assert.equal(terminal.snapshot().battle.sourceObjectId, keeper.id);
    assert.equal(retirementEnding(terminal.snapshot()).title, '南路再通');
    for (let action = 0; action < 50 && terminal.snapshot().battle.phase === 'command'; action++) {
        const snapshot = terminal.snapshot(), actorId = snapshot.battle.activeMemberId;
        const target = snapshot.ecs.entities.map(entity => entity.components.battleUnit)
            .find(unit => unit?.side === 'enemy' && unit.hp > 0);
        const choice = actorId === 'actor.protagonist'
            ? { type: 'Attack', actorId, weapon: 'main', targetId: target.unitId }
            : { type: 'Defend', actorId };
        const result = send(terminal, { type: 'BattleAction', battleId: snapshot.battle.id, action: choice });
        assert.ok(result.ok, result.error);
    }
    assert.equal(terminal.snapshot().battle.outcome, 'victory');
    assert.ok(send(terminal, { type: 'FinishBattle', battleId: terminal.snapshot().battle.id }).ok);
    assert.equal(retirementEnding(terminal.snapshot()).title, '风阀落钟');
    assert.match(southRoadObjective(terminal.snapshot()), /风阀守门机已经停转/);
    assert.equal(send(terminal, { type: 'Interact', objectId: keeper.id }).snapshot.battle, null);

    go(world, windlock, windlock.spawns.from_tideworks);
    cross(world, 'north', 'portal.r03.to_tideworks');
    go(world, tideworks, { x: 13, y: 8 });
    go(world, tideworks, tideworks.spawns.from_world);
    cross(world, 'north', 'portal.r02.to_world');
    assert.deepEqual(hero(world.snapshot()).position, { ...rust.spawns.from_tideworks, mapId: rust.id });
    assert.equal(world.snapshot().flags.PARTY_MECHANIC, true);
    assert.equal(world.snapshot().flags.PARTY_FIGHTER, true);

    const home = maps.r01_town_room_father;
    const father = home.objects.find(object => object.id === 'facility.r01.father');
    world = resumeAt(world, home, { x: father.x, y: father.y + 1, facing: 'north' });
    const retirement = send(world, { type: 'TownLife', action: 'retire', objectId: father.id });
    assert.ok(retirement.ok, retirement.error);
    assert.match(retirement.events.find(event => event.data.townLifeAction === 'retire').data.text, /温缆和乔临/);
    terminal = resumeAt(terminal, home, { x: father.x, y: father.y + 1, facing: 'north' });
    const last = send(terminal, { type: 'TownLife', action: 'retire', objectId: father.id });
    assert.ok(last.ok, last.error);
    assert.match(last.events.find(event => event.data.townLifeAction === 'retire').data.text, /铜钟/);
});

test('both new maps use their own fixed field encounter and random encounter areas', () => {
    for (const map of [tideworks, windlock]) {
        const enemy = map.objects.find(object => object.kind === 'visible-enemy');
        const position = { x: enemy.x, y: enemy.y + 1, facing: 'north' };
        const save = saveAt(map, position, { R01_HOME: true });
        const world = GameWorld.restore(maps, save);
        const result = send(world, { type: 'Interact', objectId: enemy.id });
        assert.ok(result.ok, result.error);
        assert.equal(result.snapshot.battle?.sourceObjectId, enemy.id);
        assert.equal(result.snapshot.battle?.backgroundKey, enemy.backgroundKey);
        assert.ok(map.encounterZones.some(zone => zone.tableId === enemy.encounterTableId));
    }
});
