const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO } = require('../.logic-build/simulation/contracts/Contracts');
const { copy } = require('../.logic-build/simulation/ecs/World');
const { startBattle, validateAction, resolveTurn, finishBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { enemies } = require('../.logic-build/content/definitions/BattleDefinition');
const { maps } = require('../.logic-build/content/registries/maps.generated');

test('battle crew follows the linked vehicle and only its enrolled enemies act, settle and despawn', () => {
    const world = new GameWorld(maps, 1);
    const ecs = world.ecs;
    const hero = ecs.query('actor', 'driver')[0], oldTank = ecs.query('vehicle')[0];
    const alternateTankId = 'vehicle.test-linked';
    const vehicle = ecs.get(oldTank, 'vehicle');
    const tank = ecs.create({
        identity: { persistentId: alternateTankId, kind: 'vehicle', templateId: 'vehicle.test' },
        vehicle: { ...vehicle, ammo: 8 },
    });
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), vehicleId: alternateTankId });
    ecs.flush();
    const { ecs: _, ...state } = copy(world.snapshot());
    const events = [];
    const emit = (type, data) => events.push({ type, data });
    startBattle(ecs, state, 'encounter.r01.forest', 'visible', null, 'fixture', emit);

    const { vehicleEntity, inventoryEntity, enemiesByUnitId } = ecs.get(hero, 'battleCrew');
    assert.equal(vehicleEntity, tank);
    assert.equal(ecs.has(inventoryEntity, 'inventory'), true);
    const [[first, firstEntity], [second, secondEntity]] = Object.entries(enemiesByUnitId);
    const enrolled = [firstEntity, secondEntity].map(entity => {
        const unit = ecs.get(entity, 'battleUnit');
        ecs.set(entity, 'battleUnit', { ...unit, speed: 10 });
        return unit;
    });
    const outsider = {
        ...enrolled[0], unitId: 'battle.outsider', definitionId: 'never-enrolled', speed: 99,
    };
    const outsiderEntity = ecs.create({ battleUnit: outsider, battleEnemy: true });
    const statusOnlyEntity = ecs.create({ battleUnit: { ...outsider, unitId: 'battle.status-only' } });
    ecs.flush();
    assert.deepEqual(ecs.query('battleEnemy', 'battleUnit'), [firstEntity, secondEntity, outsiderEntity]);

    const shot = targetId => ({ type: 'Attack', weapon: 'main', targetId });
    assert.equal(validateAction(ecs, state, shot(outsider.unitId)), 'Invalid or defeated target');
    assert.equal(validateAction(ecs, state, shot(first)), undefined);
    resolveTurn(ecs, state, shot(first), emit);
    const attacks = events.filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    assert.deepEqual(attacks.map(attack => [attack.actorId, attack.targetId]), [[HERO, first], [second, HERO]]);
    assert.equal(state.battle.phase, 'command');
    assert.equal(validateAction(ecs, state, shot(first)), 'Invalid or defeated target');
    assert.equal(ecs.get(oldTank, 'vehicle').ammo, vehicle.ammo);
    assert.equal(ecs.get(tank, 'vehicle').ammo, 7);

    resolveTurn(ecs, state, shot(second), emit);
    assert.equal(state.battle.outcome, 'victory');
    assert.equal(state.battle.gold, enrolled.reduce((sum, unit) => sum + enemies[unit.definitionId].gold, 0));
    assert.equal(ecs.get(inventoryEntity, 'inventory').money, state.battle.gold);
    finishBattle(ecs, state);
    assert.equal(state.battle, null);
    assert.deepEqual(ecs.query('battleCrew'), []);
    assert.deepEqual(ecs.query('battleEnemy', 'battleUnit'), [outsiderEntity]);
    assert.deepEqual(ecs.query('battleUnit'), [outsiderEntity, statusOnlyEntity]);
    assert.deepEqual(ecs.get(outsiderEntity, 'battleUnit'), outsider);
});
