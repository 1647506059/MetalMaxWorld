const test = require('node:test');
const assert = require('node:assert/strict');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { findRoute } = require('../.logic-build/application/Navigation');
const { maps } = require('../.logic-build/content/registries/maps.generated');

const port = {
    async prepare(map) {
        return { instanceId: map.id, async activate() {}, dispose() {} };
    },
};
const east = { type: 'Move', direction: 'east' };

test('scene loading is visible before the port is called and guards commands and saves', async () => {
    const app = new GameApplication(maps, {
        prepare(map) {
            assert.equal(app.currentUpdate.scene.busy, true);
            assert.equal(app.send({ type: 'Wait' }).ok, false);
            assert.throws(() => app.save(), /stable/);
            return port.prepare(map);
        },
    });
    assert.equal(await app.start(), true);
    assert.equal(app.currentUpdate.scene.busy, false);
    assert.equal(app.save(), app.snapshot);
    app.dispose();
});

test('a view attached to a running game receives one immutable first frame without old effects', async () => {
    const content = JSON.parse(JSON.stringify(maps));
    const start = content.r01_world.spawns.from_factory;
    content.r01_world.objects.push({ id: 'test.sign', kind: 'direction', label: 'Test sign',
        x: start.x + 1, y: start.y, width: 1, height: 1 });
    const app = new GameApplication(content, port);
    await app.start();
    assert.ok(app.send(east).ok);
    assert.ok(app.currentUpdate.events.length);

    const received = [];
    const off = app.subscribeUpdates(update => received.push(update));
    const [first] = received;
    assert.equal(first.kind, 'initial');
    assert.equal(first.snapshot, app.snapshot);
    assert.equal(first.scene.instanceId, 'r01_world');
    assert.deepEqual(first.events, []);
    assert.ok(first.nearby.some(object => object.id === 'test.sign'));
    assert.ok([first, first.scene, first.snapshot, first.events, first.nearby, first.nearby[0]].every(Object.isFrozen));
    off();
    app.send(east);
    assert.equal(received.length, 1);
    app.dispose();
    app.subscribeUpdates(() => received.push(null));
    assert.equal(received.length, 1);
    assert.equal(app.listenerCount, 0);
});

test('reentrant input delivers command events in order to each listener', async () => {
    const app = new GameApplication(maps, port);
    await app.start();
    const first = [], second = [], attachedDuringDispatch = [];
    let nested;
    app.subscribeUpdates(update => {
        if (update.kind !== 'command') return;
        first.push(update);
        if (update.snapshot.commandSequence === 1) {
            nested = app.send(east);
            app.subscribeUpdates(frame => attachedDuringDispatch.push(frame));
            throw new Error('Broken view');
        }
    });
    app.subscribeUpdates(update => { if (update.kind === 'command') second.push(update); });
    const result = app.send(east);

    assert.equal(result.events[0].sequence, 1);
    assert.equal(nested.events[0].sequence, 2);
    assert.deepEqual(first, second);
    assert.deepEqual(second.map(update => update.snapshot.commandSequence), [1, 2]);
    assert.deepEqual(second.map(update => update.events[0].sequence), [1, 2]);
    assert.deepEqual(attachedDuringDispatch.map(update => [update.kind, update.snapshot.commandSequence, update.events.length]),
        [['initial', 2, 0]]);
    app.dispose();
});

test('pending input stays locked and a commit frame contains the target scene lease', async () => {
    const app = new GameApplication(maps, port);
    await app.start();
    const world = maps.r01_world;
    let pending, attemptedInput, attemptedSave, committed;
    app.subscribeUpdates(update => {
        if (update.events.some(event => event.type === 'TransitionRequested')) {
            pending = update;
            attemptedInput = app.send({ type: 'Wait' });
            try { app.save(); } catch (error) { attemptedSave = error; }
        }
        if (update.events.some(event => event.type === 'TransitionCommitted')) committed = update;
    });
    const directions = findRoute(world, world.spawns.from_factory,
        point => point.x === world.portals[0].x && point.y === world.portals[0].y, 'drive');
    for (const direction of directions) assert.ok(app.send({ type: 'Move', direction }).ok);

    assert.equal(pending.kind, 'command');
    assert.ok(pending.snapshot.pending);
    assert.equal(attemptedInput.ok, false);
    assert.equal(attemptedInput.snapshot, pending.snapshot);
    assert.match(attemptedSave.message, /stable/);
    assert.equal(await app.completeSceneTransition(), true);
    assert.equal(committed.kind, 'scene');
    assert.equal(committed.snapshot.map.mapId, 'r01_town');
    assert.equal(committed.scene.instanceId, 'r01_town');
    assert.equal(committed.scene.busy, true);
    assert.equal(app.currentUpdate.scene.busy, false);
    assert.equal(app.save(), committed.snapshot);
    app.dispose();
});
