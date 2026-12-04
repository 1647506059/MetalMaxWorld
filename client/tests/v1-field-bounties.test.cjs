const assert = require('node:assert/strict');
const test = require('node:test');
const { findRoute } = require('../.logic-build/application/Navigation');
const { enemies, encounterTables } = require('../.logic-build/content/definitions/BattleDefinition');
const { contains, isEncounterSafe, movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { Random } = require('../.logic-build/simulation/random/Random');
const { encounterBounty, fieldBounties } = require('../.logic-build/simulation/systems/FieldBountySystem');
const { vehicleAmmoCapacity } = require('../.logic-build/simulation/systems/VehicleSystem');
const { maps } = require('../tools/export-v1-content.cjs').build();

const heroId = 'actor.protagonist';
const guildId = 'r01_town_room_guild';
const counterId = 'facility.r01.guild';
const bountyCommand = (action, bounty) => ({ type: 'FieldBounty', action, objectId: counterId, bountyId: bounty.id });
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const components = (snapshot, id) => snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === id).components;
const inventory = snapshot => snapshot.ecs.entities.find(entity => entity.components.inventory).components.inventory;

function relocate(save, map, point, mode) {
    const staged = structuredClone(save);
    const hero = components(staged, heroId);
    hero.driver.mode = mode;
    hero.position = { ...point, mapId: map.id };
    staged.map.mapId = map.id;
    if (mode === 'drive') {
        const vehicle = components(staged, hero.driver.vehicleId);
        vehicle.position = { ...hero.position };
        vehicle.vehicle.sp = vehicle.vehicle.maxSp;
        vehicle.vehicle.ammo = vehicleAmmoCapacity(vehicle.vehicle);
    }
    return staged;
}

function startGuild(save) {
    const starting = save || new GameWorld(maps).snapshot();
    const office = maps[guildId].objects.find(object => object.id === counterId);
    const staged = relocate(starting, maps[guildId], { x: office.x, y: office.y, facing: 'north' }, 'walk');
    staged.flags.R01_HOME = true;
    staged.flags.R01_FIRST_TANK = true;
    return GameWorld.restore(maps, staged);
}

function chooseStep(map, zone, flags, mode) {
    for (let y = zone.y; y < zone.y + zone.height; y++) {
        for (let x = zone.x; x < zone.x + zone.width - 1; x++) {
            const point = { x, y, facing: 'east' };
            const next = { x: x + 1, y };
            if (isEncounterSafe(map, next) || portalAt(map, next) || map.objects.some(object => object.kind === 'visible-enemy' && contains(object,next)))
                continue;
            if (map.encounterZones.find(candidate => candidate.enabled && !candidate.unlockFlag && contains(candidate,next)) !== zone)
                continue;
            if (!movementBarrier(map, point, mode, flags) && !movementBarrier(map, next, mode, flags)) return point;
        }
    }
}

function seedFor(pick) {
    for (let seed = 1; seed < 5000; seed++) {
        const rng = new Random(seed);
        rng.next();
        const bountyRoll = rng.next();
        if (pick === 'second' ? bountyRoll >= .15 && bountyRoll < .30 : bountyRoll < .15) return seed;
    }
    throw new Error('No deterministic seed found.');
}

function startEncounter(save, bounty, pick) {
    const map = maps[bounty.mapId];
    const zone = map.encounterZones.find(candidate => candidate.id === bounty.zoneId);
    const drive = chooseStep(map, zone, save.flags, 'drive');
    const from = drive || chooseStep(map, zone, save.flags, 'walk');
    assert.ok(from, bounty.label + ' has a reachable field cell');
    const staged = relocate(save, map, from, drive ? 'drive' : 'walk');
    staged.map.safeDistance = 0;
    staged.map.encounterDistance = map.encounterRules.maxSteps;
    staged.random.encounter = seedFor(pick);
    const world = GameWorld.restore(maps, staged);
    const stepped = send(world, { type: 'Move', direction: 'east' });
    assert.equal(stepped.ok, true, stepped.error);
    assert.equal(world.snapshot().battle?.bountyId, bounty.id);
    return world;
}

function fight(world, bounty) {
    for (let turn = 0; turn < 30 && world.snapshot().battle.phase === 'command'; turn++) {
        const snapshot = world.snapshot();
        const target = snapshot.ecs.entities.find(entity => entity.components.battleUnit?.side === 'enemy' && entity.components.battleUnit.hp > 0);
        const weapon = components(snapshot, heroId).driver.mode === 'drive' ? 'main' : 'personal';
        const result = send(world, {
            type: 'BattleAction', battleId: snapshot.battle.id,
            action: { type: 'Attack', weapon, targetId: target.components.battleUnit.unitId },
        });
        assert.ok(result.ok, result.error);
    }
    assert.equal(world.snapshot().battle.outcome, 'victory');
    const finish = send(world, { type: 'FinishBattle', battleId: world.snapshot().battle.id });
    assert.equal(finish.snapshot.rewards[bounty.id], 'pending');
    assert.match(finish.events.find(event => event.data.id === 'FieldBounty').data.text, /领取赏金/);
    return finish.snapshot;
}

test('eleven local bounties have distinct enemy formations and registered hunting grounds', () => {
    const guild = startGuild();
    assert.equal(fieldBounties.length + 1, 11);
    const mapsAndZones = new Map(), registeredIds = new Set();
    for (const bounty of fieldBounties) {
        assert.ok(!registeredIds.has(bounty.id));
        registeredIds.add(bounty.id);
        assert.ok(bounty.areaName.length > 0 && bounty.hint.length > 5);
        assert.ok(encounterTables[bounty.tableId].every(formation => formation.enemies.every(id => enemies[id])));
        const map = maps[bounty.mapId];
        const key = map.id+'/'+bounty.zoneId;
        const zone = map.encounterZones.find(candidate => candidate.id === bounty.zoneId);
        if (!mapsAndZones.has(key)) {
            mapsAndZones.set(key, zone);
            const start = map.spawns.from_town || map.spawns.from_world || map.spawns.from_tideworks;
            const route = findRoute(map, start, point => contains(zone,point) && !isEncounterSafe(map,point), 'walk', guild.snapshot().flags);
            assert.ok(route.length, key + ' is reachable on foot from its scene arrival');
        }
        const inquiry = send(guild, bountyCommand('notice', bounty));
        assert.ok(inquiry.ok, inquiry.error);
        assert.ok(inquiry.events[0].data.text.includes(bounty.areaName));
        const staged = structuredClone(guild.snapshot());
        for (const other of fieldBounties) {
            if (other.id !== bounty.id) delete staged.flags[other.id+'.seen'];
        }
        const hunt = startEncounter(staged, bounty, 'first');
        const firstEnemy = hunt.snapshot().ecs.entities.find(entity => entity.components.battleUnit?.side === 'enemy').components.battleUnit;
        assert.equal(firstEnemy.definitionId, encounterTables[bounty.tableId][0].enemies[0]);
    }
    assert.equal(mapsAndZones.size, 7);
});

test('two simultaneous notices in one zone can be fought and paid independently in either order', () => {
    const pair = fieldBounties.filter(bounty => bounty.zoneId === 'zone.r01.wilderness');
    assert.equal(pair.length, 2);
    for (const pick of ['first', 'second']) {
        const guild = startGuild();
        for (const bounty of pair) assert.ok(send(guild, bountyCommand('notice', bounty)).ok);
        const first = pair[pick === 'first' ? 0 : 1];
        const next = pair.find(bounty => bounty !== first);
        const hunt = startEncounter(guild.snapshot(), first, pick);
        const settled = fight(hunt, first);
        assert.equal(settled.rewards[next.id], undefined);
        const afterRest = startGuild(settled);
        assert.ok(send(afterRest, bountyCommand('notice', first)).ok);
        assert.equal(afterRest.snapshot().rewards[first.id], 'pending');
        const secondHunt = startEncounter(afterRest.snapshot(), next, 'first');
        const resolved = fight(secondHunt, next);
        assert.equal(resolved.rewards[first.id], 'pending');

        const receipt = startGuild(resolved);
        const balance = inventory(receipt.snapshot()).money;
        assert.ok(send(receipt, bountyCommand('report', next)).ok);
        assert.equal(receipt.snapshot().rewards[next.id], 'claimed');
        assert.equal(receipt.snapshot().rewards[first.id], 'pending');
        assert.ok(send(receipt, bountyCommand('report', first)).ok);
        const earned = inventory(receipt.snapshot()).money;
        assert.equal(earned, balance + first.payout + next.payout);
        assert.ok(send(receipt, bountyCommand('report', first)).ok);
        assert.equal(inventory(receipt.snapshot()).money, earned);
        const sameZone = { ...receipt.snapshot(), map: { mapId: first.mapId } };
        assert.equal(encounterBounty(sameZone, first.zoneId, () => 0), undefined);
    }
});
