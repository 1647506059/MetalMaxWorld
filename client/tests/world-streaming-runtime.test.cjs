const test = require('node:test');
const assert = require('node:assert/strict');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { mapCell, movementBarrier } = require('../.logic-build/content/definitions/MapDefinition');

const mapId = 'r01_world', size = 32;
const port = {
    async prepare(map) { return { instanceId: map.id, async activate() {}, dispose() {} }; },
};
function fixture(random) {
    const bounds = { x: -64, y: 0, width: 160, height: size };
    const spawn = { x: -34, y: 3, facing: 'east' };
    const makeObject = (id, x, details) => ({ id, x, y: 2, width: 1, height: 1, label: id, ...details });
    const npc = makeObject('npc.fixture', -34, { kind: 'facility', text: 'Travelling merchant' });
    const pickup = makeObject('chapter.r01.fixture_cache', -32, { kind: 'story', pickup: true, flag: 'FIXTURE_LOOT', grantItems: ['item.heal'] });
    const visible = makeObject('enemy.fixture', -31, { kind: 'visible-enemy', encounterTableId: 'encounter.r01.bounty' });
    const objects = random ? [] : [npc, pickup, visible];
    const exempt = random ? [
        { ...bounds, width: 31, excludeRandomEncounters: true },
        { ...bounds, x: -32, width: 128, excludeRandomEncounters: true },
    ] : [{ ...bounds, excludeRandomEncounters: true }];
    const field = {
        id: mapId, sceneKey: 'fixture', title: 'Fixture', contentVersion: 'fixture',
        originX: bounds.x, originY: bounds.y, width: bounds.width, height: bounds.height, tileSize: 32,
        chunkSize: size, walk: Array(bounds.width * size).fill(1), drive: Array(bounds.width * size).fill(1),
        spawns: { from_factory: spawn }, portals: [], safeZones: exempt, objects,
        encounterRules: { minSteps: 1, maxSteps: 1, chance: 1, graceSteps: 1 },
        encounterZones: [{ id: 'fixture-pack', ...bounds, enabled: true, tableId: 'encounter.r01.bounty', backgroundKey: 'fixture' }],
    };
    const manifest = { worldId: mapId, size, tileSize: 32, chunks: {} };
    const payloads = {}, reads = [], releases = [];
    const files = {
        manifest,
        async load(key) {
            reads.push(key);
            let disposed = false;
            return { chunk: payloads[key], release() {
                assert.equal(disposed, false, 'a file lease releases once');
                disposed = true;
                releases.push(key);
            } };
        },
    };
    for (let chunkX = -2; chunkX <= 2; chunkX++) {
        const x = chunkX * size, key = chunkX + ',0';
        const walk = Array(size * size).fill(1), drive = [...walk];
        if (chunkX === -2) walk[2 * size + spawn.x - x] = drive[2 * size + spawn.x - x] = 0;
        manifest.chunks[key] = 'world-chunks/chunk_' + chunkX + '_0';
        payloads[key] = {
            worldId: mapId, key, chunkX, chunkY: 0, originX: x, originY: 0, size, tileSize: 32, walk, drive,
            layers: [{ name: 'Ground', data: Array(size * size).fill(chunkX + 3) }],
            objects: objects.map((object, order) => ({ object, order })).filter(({ object }) => Math.floor(object.x / size) === chunkX),
        };
    }
    return { maps: { [mapId]: field }, files, payloads, reads, releases, npc, pickup, visible };
}
const hero = app => app.snapshot.ecs.entities.find(({ components }) => components.driver).components.position;
const enemies = app => app.snapshot.ecs.entities.map(e => e.components.battleUnit).filter(u => u?.side === 'enemy');
const send = (app, command) => {
    const result = app.send(command);
    assert.equal(result.ok, true, result.error);
    return result;
};
async function moveTo(app, x) {
    while (hero(app).x !== x) {
        const result = await app.sendWhenReady({ type: 'Move', direction: hero(app).x < x ? 'east' : 'west' });
        assert.equal(result.ok, true, result.error);
    }
}
function attack(app) {
    return send(app, { type: 'BattleAction', battleId: app.snapshot.battle.id,
        action: { type: 'Attack', weapon: 'main', targetId: enemies(app).find(unit => unit.hp > 0).unitId } });
}
function finish(app) { send(app, { type: 'FinishBattle', battleId: app.snapshot.battle.id }); }
async function open(f, save) {
    const app = new GameApplication(f.maps, port, 1, save, undefined, f.files);
    assert.equal(await app.start(), true);
    return app;
}

test('individual terrain files and authored entities unload together and restore field history across a stable save', async () => {
    const f = fixture(false);
    const app = await open(f);
    const initial = app.currentUpdate;
    assert.equal(f.reads.includes('2,0'), false, 'startup does not read far-away chunks');
    assert.deepEqual(initial.fieldChunkKeys, ['-2,0', '-1,0']);
    assert.equal(initial.worldTiles.tileAt('Ground', -34, 3), 1);
    assert.equal(initial.worldTiles.tileAt('Ground', 33, 3), 0);
    assert.deepEqual(send(app, { type: 'Move', direction: 'north' }).events.map(e => e.type), ['Blocked']);
    assert.equal(hero(app).y, 3, 'authority checks the loaded chunk even when the flat map is passable');
    send(app, { type: 'Interact', objectId: f.npc.id });
    await moveTo(app, -32);
    send(app, { type: 'Interact', objectId: f.pickup.id });
    send(app, { type: 'Interact', objectId: f.visible.id });
    for (let round = 0; round < 8 && app.snapshot.battle.phase === 'command'; round++) attack(app);
    assert.equal(app.snapshot.battle.outcome, 'victory');
    finish(app);

    await moveTo(app, 33);
    assert.deepEqual(app.currentUpdate.fieldChunkKeys, ['0,0', '1,0', '2,0']);
    assert.ok(f.releases.includes('-2,0'), 'unloading the old window releases the far chunk file');
    assert.deepEqual(app.currentUpdate.fieldObjects, []);
    assert.equal(app.currentUpdate.worldTiles.tileAt('Ground', -34, 3), 0);
    assert.equal(initial.worldTiles.tileAt('Ground', -34, 3), 1, 'old updates reference their own immutable window');
    const saved = JSON.parse(JSON.stringify(app.save()));
    app.dispose();
    const restored = await open(f, saved);
    assert.deepEqual(restored.snapshot, saved);
    await moveTo(restored, -34);
    assert.ok(restored.currentUpdate.fieldObjects.some(o => o.id === f.npc.id));
    assert.ok(!restored.currentUpdate.fieldObjects.some(o => o.id === f.pickup.id || o.id === f.visible.id));
    assert.equal(restored.snapshot.fieldEntityStates[mapId][f.visible.id].lastOutcome, 'victory');
    assert.deepEqual(restored.snapshot.mapChanges[mapId].resolvedIds, [f.pickup.id, f.visible.id]);
    send(restored, { type: 'Interact', objectId: f.npc.id });
    assert.equal(restored.snapshot.fieldEntityStates[mapId][f.npc.id].interactions, 2);
    restored.dispose();
});

test('a surviving wild group keeps its composition and wounds after its chunk unloads and the save is reopened', async () => {
    const f = fixture(true);
    const starting = structuredClone(new GameWorld(f.maps, 1).snapshot());
    starting.random.battle = 2000;
    const app = await open(f, starting);
    await moveTo(app, -33);
    const id = app.snapshot.battle.fieldEntityId;
    assert.equal(id, 'wild:fixture-pack:-2,0');
    attack(app);
    assert.ok(enemies(app)[0].hp < enemies(app)[0].maxHp);
    for (let round = 0; round < 8 && app.snapshot.battle.phase === 'command'; round++) {
        send(app, { type: 'BattleAction', battleId: app.snapshot.battle.id, action: { type: 'Flee' } });
    }
    assert.equal(app.snapshot.battle.outcome, 'fled');
    const state = app.snapshot.fieldEntityStates[mapId][id];
    assert.equal(state.lastOutcome, 'fled');
    assert.equal(state.encounters, 1);
    assert.deepEqual(state.survivors, enemies(app).map(({ definitionId, hp }) => ({ definitionId, hp })));
    finish(app);
    await moveTo(app, 33);
    assert.ok(!app.currentUpdate.fieldChunkKeys.includes('-2,0'));
    const saved = JSON.parse(JSON.stringify(app.save()));
    app.dispose();
    const restored = await open(f, saved);
    await moveTo(restored, -33);
    assert.equal(restored.snapshot.battle.fieldEntityId, id);
    assert.deepEqual(enemies(restored).map(({ definitionId, hp }) => ({ definitionId, hp })), state.survivors);
    assert.equal(restored.snapshot.fieldEntityStates[mapId][id].encounters, 2);
    restored.dispose();
});

test('a corrupt incoming chunk rejects movement before touching state or releasing the current window', async () => {
    const f = fixture(false);
    f.payloads['0,0'] = { ...f.payloads['0,0'], originX: 99 };
    const app = await open(f);
    await moveTo(app, -33);
    const before = app.currentUpdate;
    const blocked = await app.sendWhenReady({ type: 'Move', direction: 'east' });
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /区块加载失败.*0,0/);
    assert.deepEqual(app.snapshot, before.snapshot);
    assert.equal(app.currentUpdate.worldTiles, before.worldTiles);
    assert.deepEqual(app.currentUpdate.fieldChunkKeys, before.fieldChunkKeys);
    app.dispose();
});

test('simulation exposes an empty physical world before the first read and admits no command until its window is ready', () => {
    const f = fixture(false);
    const present = new Map();
    const cache = { manifest: f.files.manifest, get: key => present.get(key) };
    const world = new GameWorld(f.maps, 1, cache);
    assert.deepEqual(world.fieldChunkKeys(), []);
    assert.deepEqual(world.fieldObjects(), []);
    assert.deepEqual(world.nearbyObjects(), []);
    const before = world.snapshot();
    const result = world.dispatch(1, { type: 'Move', direction: 'east' });
    assert.equal(result.retry, 'world-chunk-loading');
    assert.deepEqual(result.snapshot, before);
    assert.throws(() => world.activateWorldWindow(), { name: 'WorldChunksUnavailable' });

    for (const key of ['-2,0', '-1,0']) present.set(key, f.payloads[key]);
    world.activateWorldWindow();
    assert.deepEqual(world.fieldChunkKeys(), ['-2,0', '-1,0']);
    assert.ok(world.fieldObjects().some(o => o.id === f.npc.id));
    world.deactivateWorldWindow();
    assert.deepEqual(world.fieldChunkKeys(), []);
    assert.deepEqual(world.fieldObjects(), []);
    assert.equal(world.worldTiles(), null);
});

test('battle defeat prepares the distant recovery window before settling or relocating the party', async () => {
    const f = fixture(true);
    f.maps[mapId].spawns.from_town = { x: 33, y: 3, facing: 'west' };
    const starting = structuredClone(new GameWorld(f.maps, 1).snapshot());
    starting.flags.R01_HOME = true;
    starting.random.battle = 2000;
    starting.ecs.entities.find(e => e.components.actor).components.actor.hp = 1;
    starting.ecs.entities.find(e => e.components.vehicle).components.vehicle.sp = 0;
    const app = await open(f, starting);
    await moveTo(app, -33);
    const battleId = app.snapshot.battle.id;
    for (let round = 0; round < 8 && app.snapshot.battle.phase === 'command'; round++) {
        send(app, { type: 'BattleAction', battleId, action: { type: 'Defend' } });
    }
    assert.equal(app.snapshot.battle.outcome, 'defeat');
    const before = app.currentUpdate;
    const load = f.files.load;
    let reportRead, finishRead;
    const startedReading = new Promise(resolve => { reportRead = resolve; });
    const blockedRead = new Promise(resolve => { finishRead = resolve; });
    f.files.load = async key => {
        if (key === '2,0') { reportRead(); await blockedRead; }
        return load(key);
    };
    const recovering = app.sendWhenReady({ type: 'FinishBattle', battleId });
    await startedReading;
    assert.deepEqual(app.snapshot, before.snapshot);
    assert.equal(app.currentUpdate.worldTiles, before.worldTiles);
    assert.ok(f.releases.every(key => key !== '-2,0'), 'the source window remains live while recovery loads');

    finishRead();
    const recovered = await recovering;
    assert.equal(recovered.ok, true, recovered.error);
    assert.equal(app.snapshot.battle, null);
    assert.equal(hero(app).x, 33);
    assert.deepEqual(app.currentUpdate.fieldChunkKeys, ['0,0', '1,0', '2,0']);
    assert.ok(f.releases.includes('-2,0'));
    app.dispose();
});

test('compact navigation decodes row-major masks and preserves prior layouts for save migration', () => {
    const small = { width: 3, height: 3, walk: [], drive: [], portals: [], navigation: { walk: 'd71', drive: '001' } };
    assert.deepEqual(Array.from({ length: 9 }, (_, i) => mapCell(small, i, 'walk')), [1, 0, 1, 1, 1, 1, 1, 0, 1]);
    assert.equal(mapCell(small, 9, 'walk'), undefined);
    assert.match(movementBarrier(small, { x: 0, y: 0 }, 'drive', {}).text, /只能步行/);
    const f = fixture(false);
    const prior = f.maps[mapId];
    const saved = new GameWorld(f.maps, 1).snapshot();
    const destination = { x: -33, y: 3 };
    const index = (destination.y - prior.originY) * prior.width + destination.x - prior.originX;
    const digits = Array(Math.ceil(prior.width * prior.height / 4)).fill('0');
    digits[Math.floor(index / 4)] = (1 << (index % 4)).toString(16);
    const packed = digits.join('');
    const maps = { [mapId]: { ...prior, contentVersion: 'compact', previousContentVersions: [prior.contentVersion],
        previousLayouts: { [prior.contentVersion]: { walk: prior.walk, drive: prior.drive, portals: prior.portals } },
        walk: [], drive: [], navigation: { walk: packed, drive: packed } } };
    const migrated = GameWorld.restore(maps, saved).snapshot();
    assert.equal(migrated.contentVersion, 'compact');
    assert.equal(migrated.ecs.entities.find(e => e.components.driver).components.position.x, destination.x);
});
