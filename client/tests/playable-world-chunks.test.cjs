const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../tools/export-v1-content.cjs');
const { address, decodeWorldChunk, WorldGrid } = require('../.logic-build/content/world/WorldGrid');

const runtime = path.join(__dirname, '../assets/resources/gameplay/v1');
const bytes = fs.readFileSync(path.join(runtime, 'world-chunks.json'));
const pack = JSON.parse(bytes);
const source = require('../assets/maps/world_r01_streamed/world-manifest.json');
const outputManifest = require('../assets/resources/gameplay/v1/source-manifest.json');

test('published world chunks match the final playable world and keep authored object order across seams', () => {
    const { maps, views } = build();
    const world = maps.r01_world, view = views.r01_world;
    assert.equal(pack.worldId, world.id);
    assert.equal(pack.size, world.chunkSize);
    assert.equal(pack.tileSize, world.tileSize);
    assert.deepEqual(Object.keys(pack.chunks), source.chunks.map(({ key }) => key));
    assert.equal(outputManifest.chunkPack.file, 'world-chunks.json');
    assert.equal(outputManifest.chunkPack.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
    const grid = new WorldGrid(pack.worldId, pack.size, pack.tileSize);
    const covered = new Map();
    for (const key of Object.keys(pack.chunks)) {
        assert.equal(typeof pack.chunks[key], 'string');
        const chunk = decodeWorldChunk(pack, key);
        grid.install(chunk);
        assert.equal(address(chunk.originX, chunk.originY, pack.size).key, key);
        const slice = layer => Array.from({ length: pack.size }, (_, y) => {
            const from = (chunk.originY - view.originY + y) * view.width + chunk.originX - view.originX;
            return layer.slice(from, from + pack.size);
        }).flat();
        assert.deepEqual(chunk.walk, slice(world.walk), key + ' walk mask');
        assert.deepEqual(chunk.drive, slice(world.drive), key + ' drive mask');
        assert.deepEqual(chunk.layers, view.layers.map(layer => ({ name: layer.name, data: slice(layer.data) })));
        for (const { order, object } of chunk.objects) {
            assert.deepEqual(object, JSON.parse(JSON.stringify(world.objects[order])));
            covered.set(order, (covered.get(order) || 0) + 1);
        }
    }
    assert.equal(covered.size, world.objects.length);
    const bounty = world.objects.findIndex(({ id }) => id === 'visible.r01.scrap_guard');
    assert.equal(covered.get(bounty), 2, 'the visible enemy straddles a 32-tile seam');
    assert.equal(grid.keys().length, 90);
});

test('chunk decoder rejects unknown keys and mismatched payloads without decoding distant chunks', () => {
    const [key, nextKey] = Object.keys(pack.chunks), encoded = pack.chunks[key];
    const invalid = { ...pack, chunks: { [key]: encoded, [nextKey]: 'not JSON' } };
    assert.equal(decodeWorldChunk(invalid, key).key, key);
    assert.throws(() => decodeWorldChunk(invalid, nextKey), SyntaxError);
    assert.throws(() => decodeWorldChunk(pack, '100,100'), /Missing world chunk/);
    assert.throws(() => decodeWorldChunk(pack, 'constructor'), /Missing world chunk/);
    assert.throws(() => decodeWorldChunk({ ...pack, chunks: { [nextKey]: encoded } }, nextKey), /Invalid playable world chunk/);
});
