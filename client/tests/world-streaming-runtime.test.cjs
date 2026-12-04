const test = require('node:test');
const assert = require('node:assert/strict');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');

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
    const pack = { worldId: mapId, size, tileSize: 32, chunks: {} };
    for (let chunkX = -2; chunkX <= 2; chunkX++) {
        const x = chunkX * size, key = chunkX + ',0';
        const walk = Array(size * size).fill(1), drive = [...walk];
        if (chunkX === -2) walk[2 * size + spawn.x - x] = drive[2 * size + spawn.x - x] = 0;
        pack.chunks[key] = JSON.stringify({
            worldId: mapId, key, chunkX, chunkY: 0, originX: x, originY: 0, size, tileSize: 32, walk, drive,
            layers: [{ name: 'Ground', data: Array(size * size).fill(chunkX + 3) }],
            objects: objects.map((object, order) => ({ object, order })).filter(({ object }) => Math.floor(object.x / size) === chunkX),
        });
    }
    return { maps: { [mapId]: field }, pack, npc, pickup, visible };
}
const hero = app => app.snapshot.ecs.entities.find(({ components }) => components.driver).components.position;
const enemies = app => app.snapshot.ecs.entities.map(e => e.components.battleUnit).filter(u => u?.side === 'enemy');
const send = (app, command) => {
    const result = app.send(command);
    assert.equal(result.ok, true, result.error);
    return result;
};
function moveTo(app, x) {
    while (hero(app).x !== x) send(app, { type: 'Move', direction: hero(app).x < x ? 'east' : 'west' });
}
function attack(app) {
    return send(app, { type: 'BattleAction', battleId: app.snapshot.battle.id,
        action: { type: 'Attack', weapon: 'main', targetId: enemies(app).find(unit => unit.hp > 0).unitId } });
}
function finish(app) { send(app, { type: 'FinishBattle', battleId: app.snapshot.battle.id }); }
async function open(f, save) {
    const app = new GameApplication(f.maps, port, 1, save, undefined, f.pack);
    assert.equal(await app.start(), true);
    return app;
}

test('packed terrain and authored entities unload together and restore field history across a stable save', async () => {
    const f = fixture(false);
    const app = await open(f);
    const initial = app.currentUpdate;
    assert.deepEqual(initial.fieldChunkKeys, ['-2,0', '-1,0']);
    assert.equal(initial.worldTiles.tileAt('Ground', -34, 3), 1);
    assert.equal(initial.worldTiles.tileAt('Ground', 33, 3), 0);
    assert.deepEqual(send(app, { type: 'Move', direction: 'north' }).events.map(e => e.type), ['Blocked']);
    assert.equal(hero(app).y, 3, 'authority checks the loaded chunk even when the flat map is passable');
    send(app, { type: 'Interact', objectId: f.npc.id });
    moveTo(app, -32);
    send(app, { type: 'Interact', objectId: f.pickup.id });
    send(app, { type: 'Interact', objectId: f.visible.id });
    for (let round = 0; round < 8 && app.snapshot.battle.phase === 'command'; round++) attack(app);
    assert.equal(app.snapshot.battle.outcome, 'victory');
    finish(app);

    moveTo(app, 33);
    assert.deepEqual(app.currentUpdate.fieldChunkKeys, ['0,0', '1,0', '2,0']);
    assert.deepEqual(app.currentUpdate.fieldObjects, []);
    assert.equal(app.currentUpdate.worldTiles.tileAt('Ground', -34, 3), 0);
    assert.equal(initial.worldTiles.tileAt('Ground', -34, 3), 1, 'old updates reference their own immutable window');
    const saved = JSON.parse(JSON.stringify(app.save()));
    app.dispose();
    const restored = await open(f, saved);
    assert.deepEqual(restored.snapshot, saved);
    moveTo(restored, -34);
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
    const starting = structuredClone(new GameWorld(f.maps, 1, f.pack).snapshot());
    starting.random.battle = 2000;
    const app = await open(f, starting);
    moveTo(app, -33);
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
    moveTo(app, 33);
    assert.ok(!app.currentUpdate.fieldChunkKeys.includes('-2,0'));
    const saved = JSON.parse(JSON.stringify(app.save()));
    app.dispose();
    const restored = await open(f, saved);
    moveTo(restored, -33);
    assert.equal(restored.snapshot.battle.fieldEntityId, id);
    assert.deepEqual(enemies(restored).map(({ definitionId, hp }) => ({ definitionId, hp })), state.survivors);
    assert.equal(restored.snapshot.fieldEntityStates[mapId][id].encounters, 2);
    restored.dispose();
});

test('a corrupt incoming chunk rejects movement before touching state or releasing the current window', async () => {
    const f = fixture(false);
    f.pack.chunks['0,0'] = '{';
    const app = await open(f);
    moveTo(app, -33);
    const before = app.currentUpdate;
    const blocked = app.send({ type: 'Move', direction: 'east' });
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /区域数据加载失败/);
    assert.deepEqual(app.snapshot, before.snapshot);
    assert.equal(app.currentUpdate.worldTiles, before.worldTiles);
    assert.equal(app.currentUpdate.fieldChunkKeys, before.fieldChunkKeys);
    app.dispose();
});
