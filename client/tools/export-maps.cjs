const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sourceDir = path.join(__dirname, '..', 'assets', 'maps', 'r01');
const jsonDir = path.join(__dirname, '..', 'assets', 'content', 'maps');
const outputTs = path.join(__dirname, '..', 'assets', 'scripts', 'game', 'content', 'registries', 'maps.generated.ts');
const properties = object => Object.fromEntries((object.properties || []).map(p => [p.name, p.value]));
const assert = (test, message) => { if (!test) throw new Error(message); };
function exportMap(file) {
    const source = JSON.parse(fs.readFileSync(path.join(sourceDir, file), 'utf8'));
    const p = properties(source);
    assert(source.orientation === 'orthogonal' && !source.infinite && source.tilewidth === 32 && source.tileheight === 32, `${file}: unsupported grid`);
    assert(source.tilesets.length === 1 && source.tilesets[0].firstgid === 1 && source.tilesets[0].source === 'prototype.tsj', 'Unexpected tileset');
    const tsj = JSON.parse(fs.readFileSync(path.join(sourceDir, 'prototype.tsj'), 'utf8'));
    const tiles = Object.fromEntries(tsj.tiles.map(tile => [tile.id + 1, properties(tile)]));
    const count = source.width * source.height;
    const visual = [];
    const walk = Array(count).fill(0), drive = Array(count).fill(0);
    for (const name of ['Ground', 'Roads', 'Decor', 'Occlusion']) {
        const layer = source.layers.find(l => l.name === name);
        assert(layer?.type === 'tilelayer' && layer.data.length === count && layer.width === source.width && layer.height === source.height, `${file}: invalid ${name}`);
        layer.data.forEach((gid, i) => {
            assert(Number.isInteger(gid) && (gid === 0 || tiles[gid]), `${file}: unknown/flipped tile ${gid}`);
            assert(name !== 'Ground' || gid !== 0, `${file}: ground gap at ${i}`);
            if (gid && tiles[gid].collision) { walk[i] = Number(tiles[gid].walk); drive[i] = Number(tiles[gid].drive); }
        });
        visual.push({ name, data: layer.data });
    }
    const objects = name => {
        const layer = source.layers.find(l => l.name === name);
        assert(layer?.type === 'objectgroup', `${file}: missing ${name}`);
        return layer.objects.map(o => {
            assert([o.x, o.y, o.width, o.height].every(v => v % 32 === 0), `${file}: object not grid aligned ${o.name}`);
            return { id: o.name, x: o.x / 32, y: o.y / 32, width: o.width / 32, height: o.height / 32, ...properties(o) };
        });
    };
    const spawnObjects = objects('Spawns');
    assert(new Set(spawnObjects.map(o => o.id)).size === spawnObjects.length, `${file}: duplicate spawn names`);
    const spawns = Object.fromEntries(spawnObjects.map(({ id, x, y, facing }) => [id, { x, y, facing }]));
    const portals = objects('Portals').map(({ width, height, ...o }) => { assert(width === 1 && height === 1, 'Portal must occupy one cell'); return o; });
    const map = { id: p.mapId, sceneKey: p.sceneKey, title: p.title, width: source.width, height: source.height, tileSize: 32, contentVersion: p.contentVersion, walk, drive, spawns, portals, objects: objects('Objects'), encounterZones: objects('EncounterZones') };
    return { map, view: { width: map.width, height: map.height, layers: visual, atlas: 'assets/maps/r01/prototype.png', placeholder: true }, source };
}
function reachable(map, from, to, mode, footprint = false) {
    const allowed = (x, y) => x >= 0 && y >= 0 && x < map.width && y < map.height && map[mode][y * map.width + x] && (!footprint || (x + 1 < map.width && map[mode][y * map.width + x + 1]));
    const queue = [from], visited = new Set([`${from.x},${from.y}`]);
    for (let n = 0; n < queue.length; n++) {
        const p = queue[n]; if (p.x === to.x && p.y === to.y) return true;
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const x = p.x + dx, y = p.y + dy, key = `${x},${y}`;
            if (allowed(x, y) && !visited.has(key)) { queue.push({ x, y }); visited.add(key); }
        }
    }
    return false;
}
function validate(all) {
    const maps = Object.fromEntries(all.map(entry => [entry.map.id, entry.map]));
    assert(Object.keys(maps).length === all.length, 'Duplicate map IDs');
    assert(all.every(entry => entry.map.contentVersion === all[0].map.contentVersion), 'Mixed map content versions');
    const stableIds = new Set();
    for (const { map, source } of all) {
        const ids = source.layers.flatMap(l => (l.objects || []).map(o => o.id));
        assert(new Set(ids).size === ids.length, 'Duplicate Tiled object IDs');
        const valid = (p, mode) => p && Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < map.width && p.y < map.height && map[mode][p.y * map.width + p.x];
        for (const spawn of Object.values(map.spawns)) {
            assert(valid(spawn, 'walk') && valid(spawn, 'drive'), `${map.id}: invalid spawn`);
            assert(['north', 'east', 'south', 'west'].includes(spawn.facing), 'Invalid facing');
            assert(!map.portals.some(p => p.x === spawn.x && p.y === spawn.y), 'Spawn overlaps portal');
        }
        for (const object of [...map.objects, ...map.portals, ...map.encounterZones]) {
            assert(object.id && !stableIds.has(object.id), `Duplicate business ID: ${object.id}`); stableIds.add(object.id);
            assert(object.x >= 0 && object.y >= 0 && object.x + (object.width || 1) <= map.width && object.y + (object.height || 1) <= map.height, 'Object out of bounds');
        }
        for (const portal of map.portals) {
            assert(valid(portal, 'drive') && valid(portal, 'walk'), 'Blocked portal');
            assert(maps[portal.targetMapId]?.spawns[portal.targetSpawnId], 'Unknown destination');
            assert(map.spawns[portal.returnSpawnId], 'Missing safe return');
            assert(reachable(map, map.spawns[portal.returnSpawnId], portal, 'drive'), 'Unsafe return route');
            assert(!map.objects.some(o => ['story', 'visible-enemy'].includes(o.kind) && portal.x >= o.x && portal.x < o.x + o.width && portal.y >= o.y && portal.y < o.y + o.height), 'Overlapping transition triggers');
        }
        assert(map.encounterZones.every(zone => zone.backgroundKey && zone.tableId && typeof zone.enabled === 'boolean'), 'Invalid encounter config');
        for (const object of map.objects.filter(o => o.kind === 'facility')) assert(reachable(map, Object.values(map.spawns)[0], object, 'walk'), `Unreachable facility ${object.id}`);
    }
    const world = maps.r01_world, town = world.portals[0];
    for (const mode of ['walk', 'drive']) assert(reachable(world, world.spawns.from_factory, town, mode), `No ${mode} factory-town route`);
    assert(reachable(world, world.spawns.from_factory, town, 'drive', true), 'Two-cell-wide vehicle corridor is broken');
    const story = world.objects.find(o => o.kind === 'story');
    const blocked = { ...world, drive: world.drive.slice() };
    for (let y = story.y; y < story.y + story.height; y++) for (let x = story.x; x < story.x + story.width; x++) blocked.drive[y * world.width + x] = 0;
    assert(!reachable(blocked, world.spawns.from_factory, town, 'drive'), 'Normal driving route bypasses townsperson');
    return maps;
}
function outputs() {
    const all = ['World_R01.tmj', 'Town_RustRiver.tmj'].map(exportMap);
    const maps = validate(all);
    const views = Object.fromEntries(all.map(entry => [entry.map.id, entry.view]));
    const manifest = { format: 1, inputs: Object.fromEntries(['World_R01.tmj', 'Town_RustRiver.tmj', 'prototype.tsj', 'prototype.png'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(sourceDir, file))).digest('hex')])) };
    const result = new Map();
    result.set(path.join(__dirname, '..', 'assets', 'resources', 'maps', 'prototype.png'), fs.readFileSync(path.join(sourceDir, 'prototype.png')));
    for (const { map, view } of all) result.set(path.join(jsonDir, map.id + '.json'), JSON.stringify({ logic: map, view }, null, 2) + '\n');
    result.set(path.join(jsonDir, 'source-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    result.set(outputTs, `// Generated by tools/export-maps.cjs from editable TMJ/TSJ. Do not hand edit.\nimport type { MapRegistry } from '../definitions/MapDefinition';\nexport const maps: MapRegistry = ${JSON.stringify(maps)};\nexport const mapViews = ${JSON.stringify(views)};\n`);
    // SVG previews use the same tile IDs and atlas as runtime, including alpha layers.
    for (const { map, view } of all) {
        const cells = [];
        for (const layer of view.layers) layer.data.forEach((gid, i) => { if (!gid) return; const tx = (gid - 1) % 8 * 32, ty = Math.floor((gid - 1) / 8) * 32; cells.push(`<svg x="${i % map.width * 32}" y="${Math.floor(i / map.width) * 32}" width="32" height="32" viewBox="${tx} ${ty} 32 32"><image href="prototype.png" width="256" height="128"/></svg>`); });
        const xml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        const labels = map.objects.map(o => `<text x="${o.x * 32}" y="${o.y * 32 + 14}" fill="#fff4cf" font-family="sans-serif" font-size="12" stroke="#201e18" stroke-width="3" paint-order="stroke">${xml(o.label)}</text>`);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${map.width * 32}" height="${map.height * 32}" viewBox="0 0 ${map.width * 32} ${map.height * 32}"><title>占位地图预览 ${map.title}</title>${cells.join('')}${labels.join('')}</svg>\n`;
        result.set(path.join(sourceDir, map.sceneKey + '.preview.svg'), svg);
        if (map.id === 'r01_world') for (const [name, bounds] of [['gate', [28, 8, 6, 6]], ['townsperson', [10, 6, 7, 6]]]) result.set(path.join(sourceDir, `World_R01.${name}.svg`), svg.replace(`viewBox="0 0 ${map.width * 32} ${map.height * 32}"`, `viewBox="${bounds.map(v => v * 32).join(' ')}"`));
    }
    return result;
}
if (require.main === module) {
    const check = process.argv.includes('--check');
    for (const [file, content] of outputs()) {
        if (check) assert(fs.existsSync(file) && fs.readFileSync(file).equals(Buffer.isBuffer(content) ? content : Buffer.from(content)), `Stale map export: ${file}`);
        else { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); }
    }
    console.log(`Maps ${check ? 'verified' : 'exported'}: layers, IDs, spawns, portals, facility access, two-cell vehicle corridor, mandatory road meeting, source hashes.`);
}
module.exports = { outputs, reachable };
