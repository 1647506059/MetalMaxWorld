const test = require('node:test');
const assert = require('node:assert/strict');
const { MapEntities } = require('../.logic-build/simulation/ecs/MapEntities');

function object(id, x, y, fields = {}) {
    return { id, x, y, width: 1, height: 1, kind: 'landmark', label: id, ...fields };
}
function fixture() {
    const npc = object('npc.raider', -66, -1, { kind: 'story', flag: 'MET' });
    const stash = object('cache', -65, 0, { fieldAction: 'salvage' });
    const beast = object('beast', -64, 1, {
        kind: 'visible-enemy', encounterTableId: 'encounter.r01.wilderness', unlockFlag: 'MET',
    });
    const crossing = object('crossing', -33, 0, { width: 34 });
    const far = object('far', 110, 0);
    const zone = { id: 'forest', x: -67, y: -2, width: 46, height: 10, enabled: true, tableId: 'forest', backgroundKey: 'forest' };
    const fallback = { ...zone, id: 'all', x: -96, y: -32, width: 224, height: 64 };
    const world = { id: 'world', originX: -96, originY: -32, width: 224, height: 64,
        objects: [npc, stash, beast, crossing, far], encounterZones: [zone, fallback] };
    const room = { id: 'room', objects: [] };
    return { maps: { world, room }, npc, stash, beast, crossing, far, zone, fallback };
}
const names = entities => entities.map(({ id }) => id);
const empty = { flags: {}, mapChanges: {} };

test('surface ECS unloads entities, then restores interactions, pickup visibility and enemy state by stable ID', () => {
    const { maps } = fixture();
    const field = new MapEntities(maps, ['world']);
    const firstPosition = { x: -65, y: 0 };
    const counters = {
        flags: { MET: true, cache: true },
        mapChanges: { world: { resolvedIds: ['beast'] } },
        fieldEntityStates: { world: {
            'npc.raider': { interactions: 3 },
            beast: { encounters: 1, victories: 1, lastOutcome: 'victory' },
            'wild:forest:-3,0': { encounters: 1, lastOutcome: 'fled', survivors: [{ definitionId: 'enemy.ant', hp: 2 }] },
        } },
    };
    field.reconcile('world', firstPosition, empty);
    const first = field.active('world');
    assert.deepEqual(first.chunkKeys, ['-3,-1', '-2,-1', '-3,0', '-2,0']);
    assert.deepEqual(names(first.entities), ['npc.raider', 'cache', 'beast', 'crossing']);
    assert.deepEqual(first.entities[0].capabilities, ['interaction', 'storyTrigger', 'npc']);
    assert.deepEqual(names(field.query('world', 'npc', 'storyTrigger')), ['npc.raider']);
    assert.deepEqual(names(field.query('world', 'visibleEncounter')), ['beast']);
    assert.equal(first.entities.find(e => e.id === 'beast').status.unlocked, false);
    assert.deepEqual(field.wildAt('world', firstPosition).map(({ id }) => id), ['wild:forest:-3,0', 'wild:all:-3,0']);
    assert.deepEqual(field.wildAt('world', { x: -64, y: 0 }).map(({ id }) => id), ['wild:forest:-2,0', 'wild:all:-2,0']);

    field.reconcile('world', firstPosition, counters);
    const completed = field.active('world');
    assert.equal(field.status('world', 'npc.raider').interactions, 3);
    assert.equal(field.status('world', 'cache').completed, true);
    assert.deepEqual(field.status('world', 'beast'), {
        encounters: 1, victories: 1, lastOutcome: 'victory', resolved: true, unlocked: true, completed: true, concealed: false,
    });
    // Check actual ECS storage as well as public queries.
    const runtime = field.indexes.get('world');
    function entityId(id) {
        return runtime.ecs.query('identity').find(entity => runtime.ecs.get(entity, 'identity').id === id);
    }
    const originalNpc = entityId('npc.raider'), originalBeast = entityId('beast');
    assert.equal(field.wildAt('world', firstPosition)[0].status.survivors[0].hp, 2);
    assert.equal(Object.isFrozen(field.wildAt('world', firstPosition)[0].status.survivors), true);

    field.reconcile('world', { x: 110, y: 0 }, counters);
    assert.deepEqual(names(field.active('world').entities), ['far']);
    assert.equal(runtime.ecs.has(originalNpc, 'identity'), false);
    assert.equal(runtime.ecs.has(originalBeast, 'identity'), false);
    assert.equal(field.object('world', 'cache'), undefined);
    assert.deepEqual(field.wildAt('world', firstPosition), []);
    assert.deepEqual(names(field.definitions('world', 'npc')), ['npc.raider']);

    field.reconcile('world', firstPosition, counters);
    assert.deepEqual(field.active('world'), completed);
    assert.notEqual(entityId('npc.raider'), originalNpc);
    assert.equal(field.wildAt('world', firstPosition)[0].status.survivors[0].hp, 2);
    assert.equal(Object.isFrozen(field.wildAt('world', firstPosition)[0].status.survivors), true);
    field.reconcile('room', { x: 0, y: 0 }, counters);
    assert.deepEqual(field.active('world'), { chunkKeys: [], entities: [], wildCount: 0 });
    assert.deepEqual(runtime.ecs.query('identity'), []);

    const fromSave = new MapEntities(maps, ['world']);
    fromSave.reconcile('world', firstPosition, JSON.parse(JSON.stringify(counters)));
    assert.deepEqual(fromSave.active('world'), completed);
});

test('physical window retains one entity across overlapping chunks and excludes inactive lookup data', () => {
    const { maps, npc, crossing } = fixture();
    const field = new MapEntities(maps, ['world']);
    const cell = { x: -32, y: 0 };
    function chunk(chunkX, objects) {
        return { worldId: 'world', key: chunkX + ',0', chunkX, chunkY: 0, originX: 32 * chunkX, originY: 0,
            size: 32, tileSize: 32, walk: [], drive: [], layers: [], objects };
    }
    const overlap = { order: 3, object: crossing };
    const left = chunk(-2, [overlap]), right = chunk(-1, [{ ...overlap, object: { ...crossing } }]);
    field.reconcile('world', cell, empty, [right, left]);
    assert.deepEqual(field.active('world').chunkKeys, ['-2,0', '-1,0']);
    assert.deepEqual(names(field.active('world').entities), ['crossing']);
    assert.equal(field.object('world', npc.id), undefined);
    assert.deepEqual(names(field.within('world', cell, 1, 'interaction')), ['crossing']);
    const runtime = field.indexes.get('world');
    const entity = runtime.ecs.query('identity', 'interaction')[0];

    field.reconcile('world', cell, empty, [right]);
    assert.deepEqual(field.active('world').chunkKeys, ['-1,0']);
    assert.deepEqual(runtime.ecs.query('identity', 'interaction'), [entity]);
    assert.deepEqual(names(field.query('world', 'interaction')), ['crossing']);
    field.reconcile('world', cell, empty, []);
    assert.equal(runtime.ecs.has(entity, 'identity'), false);
    assert.deepEqual(field.query('world'), []);
});

test('the authored chunk size applies consistently to object and wild encounter queries', () => {
    const { maps } = fixture();
    maps.world.chunkSize = 16;
    const field = new MapEntities(maps, ['world']);
    const left = { x: -65, y: 0 }, right = { x: -64, y: 0 };
    field.reconcile('world', left, empty);
    assert.deepEqual(field.active('world').chunkKeys,
        ['-6,-1', '-5,-1', '-4,-1', '-6,0', '-5,0', '-4,0', '-6,1', '-5,1', '-4,1']);
    assert.deepEqual(field.wildAt('world', left).map(({ id }) => id), ['wild:forest:-5,0', 'wild:all:-5,0']);
    assert.deepEqual(field.wildAt('world', right).map(({ id }) => id), ['wild:forest:-4,0', 'wild:all:-4,0']);
    assert.deepEqual(names(field.within('world', left, 1, 'visibleEncounter')), ['beast']);
});
