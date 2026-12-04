const test = require('node:test');
const assert = require('node:assert/strict');
const { WorldChunkResidency } = require('../.logic-build/application/WorldChunkResidency');

const size = 32, worldId = 'r01_world';
const pos = (x, y = 16) => ({ mapId: worldId, x, y, facing: 'east' });
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(deferKey) {
    const chunks = {};
    for (let y = -2; y <= 2; y++) for (let x = -3; x <= 5; x++) chunks[x + ',' + y] = 'world-chunks/chunk_' + x + '_' + y;
    const manifest = { worldId, size, tileSize: 32, chunks };
    const reads = [], released = [], attempts = new Map();
    let finishDeferred;
    const files = { manifest, async load(key) {
        reads.push(key);
        attempts.set(key, (attempts.get(key) ?? 0) + 1);
        const [chunkX, chunkY] = key.split(',').map(Number);
        const data = Array(size * size).fill(1);
        const lease = { chunk: {
            key, worldId, chunkX, chunkY, originX: chunkX * size, originY: chunkY * size, size, tileSize: 32,
            walk: data, drive: data, layers: [{name: 'Ground', data}], objects: [],
        }, release: () => released.push(key) };
        if (key === deferKey && attempts.get(key) === 1) return new Promise(resolve => { finishDeferred = () => resolve(lease); });
        return lease;
    }};
    return { files, reads, released, finishDeferred: () => finishDeferred() };
}

test('preloads the next file strip near the edge and drops leases outside the new window', async () => {
    const f = fixture(), reader = new WorldChunkResidency(f.files, 500);
    const center = pos(16);
    assert.deepEqual(f.reads, []);
    await reader.prepare(center);
    reader.follow(center);
    await tick();
    assert.equal(f.reads.length, 9);
    reader.follow(pos(25));
    await tick();
    assert.equal(f.reads.length, 12);
    assert.deepEqual(f.reads.slice(9).sort(), ['2,-1', '2,0', '2,1']);
    await reader.prepare(pos(32));
    assert.equal(f.reads.length, 12, 'the crossing reuses preloaded leases');
    reader.follow(pos(48));
    await tick();
    assert.deepEqual(f.released.sort(), ['-1,-1', '-1,0', '-1,1']);
    assert.equal(reader.diagnostics().resident.length, 9);
    reader.dispose();
    assert.equal(f.released.length, 12);
});

test('a prefetch that completes after moving away is released and cannot revive the previous window', async () => {
    const f = fixture('2,0'), reader = new WorldChunkResidency(f.files, 500);
    await reader.prepare(pos(16));
    reader.follow(pos(25));
    await tick();
    assert.ok(f.reads.includes('2,0'));
    reader.follow(pos(144));
    await tick();
    f.finishDeferred();
    await tick();
    assert.ok(f.released.includes('2,0'));
    assert.equal(reader.get('2,0'), undefined);
    assert.ok(reader.diagnostics().resident.every(key => Number(key.split(',')[0]) >= 3));
    reader.dispose();
    assert.equal(f.released.length, f.reads.length);
});
