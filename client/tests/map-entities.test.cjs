const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { MapEntities } = require('../.logic-build/simulation/ecs/MapEntities');
const { World } = require('../.logic-build/simulation/ecs/World');

const object = (id, x, y, attributes = {}) =>
    ({ id, x, y, width: 1, height: 1, kind: 'landmark', label: id, ...attributes });
const ids = objects => objects.map(({ id }) => id);

test('component columns update on flush and restore the existing entity snapshot layout', () => {
    const ecs = new World();
    const a = ecs.create({ position: { x: -1, y: 0 }, interaction: true });
    const b = ecs.create({ position: { x: 1, y: 0 }, encounter: true });
    const empty = ecs.create({});
    ecs.flush();
    assert.deepEqual(ecs.query('interaction', 'position'), [a]);
    assert.deepEqual(ecs.query('position', 'encounter'), [b]);
    assert.equal(ecs.has(a, 'position', 'encounter'), false);

    ecs.set(a, 'encounter', true);
    ecs.removeComponent(a, 'interaction');
    ecs.remove(b);
    assert.deepEqual(ecs.query('position', 'encounter'), [b]);
    ecs.flush();
    assert.deepEqual(ecs.query('encounter', 'position'), [a]);
    assert.deepEqual(ecs.query('interaction'), []);
    assert.deepEqual(ecs.query(), [a, empty]);
    const snapshot = { nextEntity: 4, entities: [
        { entity: a, components: { position: { x: -1, y: 0 }, encounter: true } },
        { entity: empty, components: {} },
    ] };
    assert.deepEqual(ecs.snapshot(), snapshot);
    assert.deepEqual(World.restore(snapshot).query('encounter', 'position'), [a]);
    assert.deepEqual(World.restore(snapshot).snapshot(), snapshot);

    ecs.set(a, 5, true);
    ecs.flush();
    assert.deepEqual(World.restore(ecs.snapshot()).query(5, 'position'), [a]);
});

test('map entity queries combine capabilities across chunk boundaries in authored order', () => {
    const first = object('first', -17, -1, { width: 35, kind: 'story', pickup: true });
    const second = object('second', -16, -1, { width: 33, kind: 'story' });
    const enemy = object('enemy', 16, -1, { kind: 'visible-enemy', encounterTableId: 'encounter' });
    const indexes = new MapEntities({
        west: { id: 'west', objects: [first, second, enemy] },
        east: { id: 'east', objects: [object('first', 16, -1)] },
    });
    assert.deepEqual(ids(indexes.within('west', { x: -16, y: -1 }, 0, 'storyTrigger')), ['first', 'second']);
    assert.deepEqual(ids(indexes.within('west', { x: 16, y: -1 }, 1, 'interaction')), ['first', 'second', 'enemy']);
    assert.deepEqual(ids(indexes.within('west', { x: 16, y: -1 }, 0, 'storyTrigger', 'pickup')), ['first']);
    assert.deepEqual(ids(indexes.query('west', 'pickup')), ['first']);
    assert.deepEqual(ids(indexes.within('west', { x: 16, y: -1 }, 0, 'visibleEncounter')), ['enemy']);
    assert.deepEqual(ids(indexes.within('west', { x: 17, y: -1 }, 0, 'visibleEncounter')), []);
    assert.equal(indexes.object('east', 'first').x, 16);
    assert.equal(indexes.object('missing', 'first'), undefined);
    indexes.object('west', 'first').x = 500;
    assert.equal(indexes.object('west', 'first').x, -17);
});

test('world movement arbitrates indexed story before portal and nearby read models survive loading', () => {
    const width = 38, height = 22;
    const map = {
        id: 'r01_world', sceneKey: 'fixture', title: 'fixture', contentVersion: 'fixture',
        width, height, tileSize: 16, originX: -17, originY: -8,
        walk: Array(width * height).fill(1), drive: Array(width * height).fill(1),
        spawns: { from_factory: { x: 15, y: 0, facing: 'east' } },
        portals: [{ id: 'gate', x: 16, y: 0, targetMapId: 'r01_world', targetSpawnId: 'from_factory', returnSpawnId: 'from_factory' }],
        concealedAreas: [{ x: 16, y: -1, width: 1, height: 1, requiresFlag: 'OPEN' }],
        objects: [
            object('first', 16, 0, { kind: 'story', flag: 'FIRST' }),
            object('second', 16, 0, { kind: 'story', flag: 'SECOND' }),
            object('right', 17, 0),
            object('left', 15, 0),
            object('locked', 16, 1, { unlockFlag: 'OPEN' }),
            object('hidden', 16, -1),
        ],
        encounterZones: [],
    };
    const maps = { r01_world: map }, world = new GameWorld(maps);
    const result = world.dispatch(1, { type: 'Move', direction: 'east' });
    assert.deepEqual(result.events.map(({ type }) => type), ['Moved', 'Story']);
    assert.equal(result.events[1].data.id, 'first');
    assert.equal(result.snapshot.pending, null);
    assert.equal(result.snapshot.flags.SECOND, undefined);

    const nearby = world.nearbyObjects();
    assert.deepEqual(ids(nearby), ['right', 'first', 'second', 'left']);
    assert.ok(Object.isFrozen(nearby) && Object.isFrozen(nearby[0]));
    const snapshot = world.snapshot();
    assert.equal(snapshot.ecs.entities.length, 3);
    const restored = GameWorld.restore(maps, JSON.parse(JSON.stringify(snapshot)));
    assert.deepEqual(restored.snapshot(), snapshot);
    assert.deepEqual(restored.nearbyObjects(), nearby);
    assert.equal(restored.dispatch(2, { type: 'Interact', objectId: 'right' }).events[0].data.id, 'right');
});
