const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { World } = require('../.logic-build/simulation/ecs/World');
const { Random } = require('../.logic-build/simulation/random/Random');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { maps } = require('../.logic-build/content/registries/maps.generated');
const { check } = require('../tools/check-logic-boundaries.cjs');
const hero = snapshot => snapshot.ecs.entities.find(e => e.components.identity.persistentId === 'actor.protagonist').components;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const directions = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
function route(map, from, to, mode = 'drive') {
    const queue = [{ ...from, commands: [] }], seen = new Set([`${from.x},${from.y}`]);
    for (let i = 0; i < queue.length; i++) {
        const p = queue[i]; if (p.x === to.x && p.y === to.y) return p.commands;
        for (const [direction, [dx, dy]] of Object.entries(directions)) {
            const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
            if (x < 0 || y < 0 || x >= map.width || y >= map.height || !map[mode][y * map.width + x] || seen.has(key)) continue;
            seen.add(key); queue.push({ x, y, commands: [...p.commands, { type: 'Move', direction }] });
        }
    }
    throw new Error('No route');
}
class FakePort {
    instances = []; disposed = []; prepared = []; active = null; failPrepare = 0; failActivate = 0; delayed = null;
    async prepare(map, spawn, transitionId) {
        this.prepared.push({ mapId: map.id, spawn, transitionId });
        if (this.failPrepare-- > 0) throw new Error('prepare failed');
        if (this.delayed) { const wait = this.delayed; this.delayed = null; await wait; }
        const handle = { instanceId: `${map.id}.${this.instances.length + 1}`, activate: async () => {
            this.active = handle;
            if (this.failActivate-- > 0) throw new Error('binding failed after activation');
        }, dispose: () => this.disposed.push(handle.instanceId) };
        this.instances.push(handle); return handle;
    }
}
async function moveTo(app, point) {
    const commands = route(maps[app.snapshot.map.mapId], hero(app.snapshot).position, point, hero(app.snapshot).driver.mode);
    for (const command of commands) assert.equal(app.send(command).ok, true);
    if (app.snapshot.pending) await app.scenes.transition();
}
test('ECS structural changes are deferred; query order and snapshot restore are stable', () => {
    const ecs = new World(); const a = ecs.create({ identity: { id: 'a' } });
    assert.deepEqual(ecs.query('identity'), []); assert.throws(() => ecs.snapshot()); ecs.flush();
    const b = ecs.create({ identity: { id: 'b' }, hp: 1 }); ecs.flush();
    ecs.remove(a); ecs.removeComponent(b, 'hp'); assert.deepEqual(ecs.query('identity'), [a, b]); ecs.flush();
    assert.deepEqual(ecs.query('hp'), []); assert.deepEqual(World.restore(ecs.snapshot()).snapshot(), ecs.snapshot());
    const read = ecs.get(b, 'identity'); read.id = 'changed'; assert.equal(ecs.get(b, 'identity').id, 'b');
});
test('same seed/commands replay identically; stable snapshot resumes identical state and event sequence', () => {
    const a = new GameWorld(maps, 123), b = new GameWorld(maps, 123);
    const commands = route(maps.r01_world, maps.r01_world.spawns.from_factory, maps.r01_world.spawns.from_town);
    for (const command of commands.slice(0, 12)) assert.deepEqual(send(a, command), send(b, command));
    const restored = GameWorld.restore(maps, JSON.parse(JSON.stringify(a.snapshot())));
    for (const command of commands.slice(12)) { const result = send(a, command); assert.deepEqual(result, send(b, command)); assert.deepEqual(result, send(restored, command)); }
    assert.equal(a.snapshot().flags.R01_FATHER_NEWS, true);
    const frozen = a.snapshot(); assert.equal(Object.isFrozen(frozen.ecs.entities[0].components.actor), true);
    assert.equal(frozen.ecs.entities[1].components.vehicle.sp, 20); assert.equal(frozen.ecs.entities[1].components.vehicle.secondaryGun, null);
});
test('serializable independent RNG streams resume their exact sequence', () => {
    const random = new Random(123); const first = random.next(); random.next(); const restored = new Random(random.save());
    assert.equal(new Random(123).next(), first);
    for (let i = 0; i < 100; i++) assert.equal(random.next(), restored.next());
    assert.throws(() => new Random(NaN));
});
test('wait/wall do not accumulate distance; walk-only tiles reject vehicles; boarding requires parked vehicle', () => {
    const world = new GameWorld(maps); const initial = world.snapshot();
    send(world, { type: 'Wait' }); send(world, { type: 'Move', direction: 'north' });
    assert.equal(world.snapshot().map.movedDistance, 0); assert.equal(world.snapshot().map.encounterDistance, 0); assert.deepEqual(world.snapshot().random, initial.random);
    send(world, { type: 'Move', direction: 'east' }); send(world, { type: 'Move', direction: 'south' });
    const blocked = send(world, { type: 'Move', direction: 'south' }); assert.equal(blocked.events[0].type, 'Blocked');
    send(world, { type: 'ChangeTravelMode', mode: 'walk' }); send(world, { type: 'Move', direction: 'south' });
    assert.equal(hero(world.snapshot()).position.y, 6);
    assert.equal(send(world, { type: 'ChangeTravelMode', mode: 'drive' }).ok, false);
    assert.equal(hero(world.snapshot()).driver.mode, 'walk');
    send(world, { type: 'Move', direction: 'north' }); assert.equal(send(world, { type: 'ChangeTravelMode', mode: 'drive' }).ok, true);
});
test('sequence, malformed commands, unknown save IDs and unstable saves are rejected', () => {
    const world = new GameWorld(maps); const initial = world.snapshot();
    assert.equal(world.dispatch(2, { type: 'Wait' }).ok, false);
    assert.equal(send(world, { type: 'Move', direction: 'teleport' }).ok, false);
    assert.equal(send(world, { type: 'Move', direction: 'toString' }).ok, false);
    assert.equal(send(world, { type: 'Interact', objectId: 'facility.r01.guild' }).ok, false);
    assert.deepEqual(world.snapshot(), initial);
    const invalid = JSON.parse(JSON.stringify(initial)); invalid.ecs.entities[0].components.identity.persistentId = 'unknown';
    assert.throws(() => GameWorld.restore(maps, invalid));
    invalid.schemaVersion = 999; assert.throws(() => GameWorld.restore(maps, invalid));
    for (const command of route(maps.r01_world, hero(initial).position, maps.r01_world.portals[0])) send(world, command);
    assert.throws(() => GameWorld.restore(maps, world.snapshot()), /stable/);
    const snapshot = world.snapshot(); assert.equal(send(world, { type: 'Wait' }).ok, false); assert.deepEqual(world.snapshot(), snapshot);
});
test('only successful travel inside enabled encounter zones accumulates encounter input', () => {
    const content = JSON.parse(JSON.stringify(maps)); content.r01_world.encounterZones.forEach(zone => zone.enabled = true);
    const world = new GameWorld(content), disabled = new GameWorld(maps);
    const commands = route(content.r01_world, hero(world.snapshot()).position, { x: 22, y: 19 });
    for (const command of commands) { send(world, command); send(disabled, command); }
    assert.equal(disabled.snapshot().map.encounterDistance, 0);
    const before = world.snapshot().map.encounterDistance;
    send(world, { type: 'Move', direction: 'south' }); assert.equal(world.snapshot().map.encounterDistance, before + 1);
    send(world, { type: 'Wait' }); send(world, { type: 'Move', direction: 'west' });
    assert.equal(world.snapshot().map.encounterDistance, before + 1);
    assert.deepEqual(world.snapshot().random, new GameWorld(content).snapshot().random);
});
test('five full round trips create fresh town instances and preserve GameWorld and listener ownership', async () => {
    const port = new FakePort(), app = new GameApplication(maps, port, 88);
    await app.start(); const baseline = app.snapshot.ecs.entities.map(e => ({ ...e.components, position: undefined }));
    let notifications = 0; const off = app.subscribe(() => notifications++);
    for (let i = 0; i < 5; i++) {
        await moveTo(app, maps.r01_world.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_town');
        assert.equal(app.snapshot.flags.R01_FATHER_NEWS, true);
        assert.equal(app.listenerCount, 1);
        await moveTo(app, maps.r01_town.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_world');
        const p = hero(app.snapshot).position; assert.equal(p.x, 30); assert.equal(p.y, 11); assert.equal(p.facing, 'south');
        assert.equal(app.snapshot.pending, null);
        assert.deepEqual(app.snapshot.ecs.entities.map(e => ({ ...e.components, position: undefined })), baseline);
    }
    assert.equal(new Set(port.instances.filter(h => h.instanceId.startsWith('r01_town.')).map(h => h.instanceId)).size, 5);
    assert.equal(port.instances.length, 11); assert.equal(port.disposed.length, 10);
    assert.ok(notifications > 10); off(); assert.equal(app.listenerCount, 0);
    const restored = new GameApplication(maps, new FakePort(), 0, app.save()); await restored.start(); assert.deepEqual(restored.snapshot, app.snapshot);
    app.dispose(); restored.dispose();
});
test('duplicate requests share one load; prepare failure restores safe point and allows retry', async () => {
    const port = new FakePort(), app = new GameApplication(maps, port); await app.start();
    let release; port.delayed = new Promise(resolve => release = resolve);
    const movement = moveTo(app, maps.r01_world.portals[0]);
    const a = app.scenes.transition(), b = app.scenes.transition(); assert.equal(a, b);
    assert.equal(app.send({ type: 'Wait' }).ok, false); assert.throws(() => app.save(), /stable/);
    release(); await movement; assert.equal(port.instances.length, 2);
    await moveTo(app, maps.r01_town.portals[0]);
    port.failPrepare = 1; await moveTo(app, maps.r01_world.portals[0]);
    assert.equal(app.snapshot.map.mapId, 'r01_world'); assert.equal(app.snapshot.pending, null); assert.equal(app.scenes.blocked, false);
    assert.equal(hero(app.snapshot).position.y, 11);
    await moveTo(app, maps.r01_world.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_town'); app.dispose();
});
test('activation failure reloads source; failed recovery blocks input until explicit recovery', async () => {
    const port = new FakePort(), app = new GameApplication(maps, port); await app.start();
    port.failActivate = 1; await moveTo(app, maps.r01_world.portals[0]);
    assert.equal(app.snapshot.map.mapId, 'r01_world'); assert.equal(app.scenes.blocked, false); assert.match(port.active.instanceId, /^r01_world/);
    port.failActivate = 2; await moveTo(app, maps.r01_world.portals[0]);
    assert.equal(app.scenes.blocked, true); assert.equal(app.send({ type: 'Move', direction: 'east' }).ok, false);
    assert.equal(await app.scenes.recover(), true); assert.equal(app.scenes.blocked, false);
    await moveTo(app, maps.r01_world.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_town'); app.dispose();
});
test('late timed-out preparation is disposed and never activates over a newer scene', async () => {
    const port = new FakePort(), app = new GameApplication(maps, port, 1, undefined, 20); await app.start();
    let release; port.delayed = new Promise(resolve => release = resolve);
    await moveTo(app, maps.r01_world.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_world');
    await moveTo(app, maps.r01_world.portals[0]); const active = app.scenes.instanceId;
    release(); await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(app.scenes.instanceId, active); assert.equal(port.active.instanceId, active);
    const late = port.instances.at(-1); assert.ok(port.disposed.includes(late.instanceId)); app.dispose();
});
test('player API cannot forge transitions; observer errors do not interrupt commit', async () => {
    const app = new GameApplication(maps, new FakePort()); await app.start();
    assert.equal(app.send({ type: 'CommitTransition', transitionId: 1 }).ok, false);
    let first = true; app.subscribe(() => { if (!first) throw new Error('broken view'); first = false; });
    await moveTo(app, maps.r01_world.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_town'); app.dispose();
});
test('restored spawn is passed to the scene port and transition event sequences reach observers without gaps', async () => {
    const world = new GameWorld(maps); send(world, { type: 'Move', direction: 'east' });
    const port = new FakePort(), app = new GameApplication(maps, port, 1, world.snapshot()); await app.start();
    assert.equal(port.prepared[0].spawn.x, 5); assert.equal(port.prepared[0].spawn.y, 4);
    const firstSequence = app.snapshot.eventSequence;
    const sequences = [];
    app.subscribe((_, events) => { for (const event of events) sequences.push(event.sequence); });
    await moveTo(app, maps.r01_world.portals[0]); await moveTo(app, maps.r01_town.portals[0]);
    assert.deepEqual(sequences, Array.from({ length: app.snapshot.eventSequence - firstSequence }, (_, i) => firstSequence + i + 1)); app.dispose();
});
test('corrupt numeric/progress/loadout data and unsafe return points are rejected on restore', () => {
    const clean = new GameWorld(maps).snapshot();
    for (const corrupt of [
        data => data.ecs.entities[0].components.actor.maxHp = null,
        data => data.ecs.entities[1].components.vehicle.ammo = -1,
        data => data.ecs.entities[1].components.vehicle.mainGun = null,
        data => data.flags.R01_FATHER_NEWS = 'yes',
        data => data.random.encounter = 0,
        data => data.returnPoints.r01_world = { mapId: 'r01_world', x: 30, y: 10, facing: 'south' },
        data => data.ecs.entities[2].components.inventory.items.push({ instanceId: 'item.toolbag.001', templateId: 'item.family_toolbag' }),
    ]) { const data = JSON.parse(JSON.stringify(clean)); corrupt(data); assert.throws(() => GameWorld.restore(maps, data)); }
});
test('content registry is detached from caller mutations', async () => {
    const content = JSON.parse(JSON.stringify(maps)), app = new GameApplication(content, new FakePort());
    content.r01_world.drive.fill(0); content.r01_town.spawns.south_gate.x = -100;
    await app.start(); assert.equal(app.send({ type: 'Move', direction: 'east' }).events[0].type, 'Moved');
    await moveTo(app, maps.r01_world.portals[0]); assert.equal(app.snapshot.map.mapId, 'r01_town'); app.dispose();
});
test('dependency checker rejects cc, cc/env, engine symbols, indirect UI tools and dynamic loading', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmw-boundary-'));
    fs.mkdirSync(path.join(root, 'simulation')); fs.mkdirSync(path.join(root, 'application')); fs.mkdirSync(path.join(root, 'presentation'));
    const entry = path.join(root, 'simulation', 'entry.ts');
    for (const source of ["import { Node } from 'cc';", "import { DEBUG } from 'cc/env';", "import '../application/helper';", "const c = require('cc');", "const c = import('cc');", 'declare let x: Node;', 'globalThis.cc;', "globalThis['cc'];", "new Function('return cc');"]) {
        fs.writeFileSync(entry, source); fs.writeFileSync(path.join(root, 'application', 'helper.ts'), "import '../presentation/ui';"); fs.writeFileSync(path.join(root, 'presentation', 'ui.ts'), "import { Node } from 'cc';");
        assert.ok(check([entry], root).errors.length, source);
    }
    fs.writeFileSync(entry, 'export const x = 1;'); assert.deepEqual(check([entry], root).errors, []);
    // Explicit test-owned temporary directory only.
    fs.rmSync(root, { recursive: true });
});
