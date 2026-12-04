const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../tools/export-v1-content.cjs');
const { address, validateWorldChunk, WorldGrid } = require('../.logic-build/content/world/WorldGrid');

const runtime = path.join(__dirname, '../assets/resources/gameplay/v1');
const manifestBytes = fs.readFileSync(path.join(runtime, 'world-chunks.json'));
const chunkManifest = JSON.parse(manifestBytes);
const source = require('../assets/maps/world_r01_streamed/world-manifest.json');
const outputManifest = require('../assets/resources/gameplay/v1/source-manifest.json');
const published = require('../assets/resources/gameplay/v1/region01.json');

test('published world chunks match the final playable world and keep authored object order across seams', () => {
    const { maps, views } = build();
    const world = maps.r01_world, view = views.r01_world;
    assert.equal(chunkManifest.worldId, world.id);
    assert.equal(chunkManifest.size, world.chunkSize);
    assert.equal(chunkManifest.tileSize, world.tileSize);
    assert.deepEqual(Object.keys(chunkManifest.chunks), source.chunks.map(({ key }) => key));
    assert.deepEqual(Object.keys(chunkManifest).sort(), ['chunks', 'size', 'tileSize', 'worldId']);
    assert.equal(outputManifest.chunkManifest.file, 'world-chunks.json');
    assert.equal(outputManifest.chunkManifest.sha256, crypto.createHash('sha256').update(manifestBytes).digest('hex'));
    const grid = new WorldGrid(chunkManifest.worldId, chunkManifest.size, chunkManifest.tileSize);
    const covered = new Map();
    for (const key of Object.keys(chunkManifest.chunks)) {
        const resource = chunkManifest.chunks[key];
        assert.match(resource, /^world-chunks\/chunk_-?\d+_-?\d+$/);
        const chunkFile = path.join(runtime, resource + '.json');
        const chunk = validateWorldChunk(chunkManifest, key, JSON.parse(fs.readFileSync(chunkFile, 'utf8')));
        grid.install(chunk);
        assert.equal(address(chunk.originX, chunk.originY, chunkManifest.size).key, key);
        assert.ok(fs.existsSync(chunkFile + '.meta'), key + ' has stable Creator JSON metadata');
        const slice = layer => Array.from({ length: chunkManifest.size }, (_, y) => {
            const from = (chunk.originY - view.originY + y) * view.width + chunk.originX - view.originX;
            return layer.slice(from, from + chunkManifest.size);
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

test('chunk validator accepts only manifest paths and matching independent chunk payloads', () => {
    const [key, nextKey] = Object.keys(chunkManifest.chunks);
    const chunk = JSON.parse(fs.readFileSync(path.join(runtime, chunkManifest.chunks[key] + '.json'), 'utf8'));
    assert.equal(validateWorldChunk(chunkManifest, key, chunk).key, key);
    assert.throws(() => validateWorldChunk(chunkManifest, '100,100', chunk), /Missing world chunk/);
    assert.throws(() => validateWorldChunk(chunkManifest, 'constructor', chunk), /Missing world chunk/);
    assert.throws(() => validateWorldChunk({ ...chunkManifest, chunks: { ...chunkManifest.chunks,
        [nextKey]: '../region01' } }, nextKey, chunk), /Invalid world chunk resource path/);
    assert.throws(() => validateWorldChunk(chunkManifest, nextKey, chunk), /Invalid playable world chunk/);
    assert.throws(() => validateWorldChunk(chunkManifest, key, { ...chunk, walk: [] }), /Invalid collision data/);
});

test('published region metadata excludes full world arrays and keeps exact compact navigation and survey grids', () => {
    const { maps, views } = build();
    const sourceMap = maps.r01_world, sourceView = views.r01_world;
    const map = published.maps.r01_world, view = published.views.r01_world;
    assert.deepEqual(map.walk, []);
    assert.deepEqual(map.drive, []);
    assert.deepEqual(map.navigation, {
        walk: packMask(sourceMap.walk), drive: packMask(sourceMap.drive),
    });
    assert.deepEqual(view.layers.map(({ name, data }) => ({ name, data })),
        sourceView.layers.map(({ name }) => ({ name, data: [] })));
    assert.equal(view.worldSurvey.length, sourceMap.width * sourceMap.height);
    assert.match(view.worldSurvey, /^[rmfbwsg]+$/);
    const ground = sourceView.layers.find(layer => layer.name === 'Ground').data;
    const roads = sourceView.layers.find(layer => layer.name === 'Roads').data;
    const structures = sourceView.layers.find(layer => layer.name === 'Structures').data;
    const expected = Array.from({ length: sourceMap.width * sourceMap.height }, (_, i) => {
        const g = ground[i] - sourceView.firstGid, s = structures[i] - sourceView.firstGid;
        if (roads[i]) return 'r';
        if (s >= 97 && s <= 102 || s >= 46 && s <= 55 && (s - 46) % 3 === 0) return 'm';
        if (s >= 44 && s <= 55 || s >= 107 && s <= 114 || g >= 103 && g <= 106) return 'f';
        if (s >= 60 && s <= 96 || s >= 115 && s <= 132) return 'b';
        if (g >= 8 && g <= 11) return 'w';
        if (g >= 4 && g <= 7 || g === 126) return 's';
        return 'g';
    }).join('');
    assert.equal(view.worldSurvey, expected);
    assert.ok(Buffer.byteLength(fs.readFileSync(path.join(runtime, 'region01.json'))) < 900_000,
        'startup region metadata stays below 900 KB after removing full world arrays');
});

function packMask(mask) {
    let result = '';
    for (let i = 0; i < mask.length; i += 4) {
        let nibble = 0;
        for (let bit = 0; bit < 4; bit++) if (mask[i + bit]) nibble |= 1 << bit;
        result += nibble.toString(16);
    }
    return result;
}
