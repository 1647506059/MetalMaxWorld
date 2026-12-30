const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { build } = require('../tools/export-v1-content.cjs');
const manifest = require('../assets/maps/world_r01_streamed/world-manifest.json');

const sourceDir = path.resolve(__dirname, '../assets/maps/world_r01_streamed');
const tileset = JSON.parse(readFileSync(path.join(sourceDir, 'overworld_fc.tsj'), 'utf8'));
const campId = 'landmark.r01.expansion.merchant_camp_172_49';
const scrapyardId = 'landmark.r01.scrapyard';
const factoryId = 'landmark.r01.factory';
const legacyActions = new Map([
    ['landmark.r01.foot_cache', 'foot-cache'],
    [scrapyardId, undefined],
    ['landmark.r01.abandoned_hamlet', 'salvage'],
    ['landmark.r01.south_village', 'camp-entry'],
]);
const fieldKinds = ['waystation', 'lumberyard', 'merchantCamp'];
const targets = manifest.objectIndex.filter(site => fieldKinds.includes(site.kind) || legacyActions.has(site.id)
    || (site.kind === 'landmark' && site.id.startsWith('landmark.r01.expansion.')));
const townGates = manifest.objectIndex.filter(site => site.kind === 'town' || site.id === 'landmark.r01.town');
const firstNewGid = 2049 + tileset.tilecount;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const bounds = ({ x, y, width, height }) => [x, y, width, height];
const worldBounds = ({ originX, originY, width, height }) => [originX, originY, width, height];
const cellIndex = (view, x, y) => (y - view.originY) * view.width + x - view.originX;
function originalAction(site) {
    if (legacyActions.has(site.id)) return legacyActions.get(site.id);
    if (site.kind === 'merchantCamp') return 'sign';
    if (site.kind === 'waystation') return 'rest';
    if (/村|绿洲|渡口/.test(site.label)) return 'camp-entry';
    return 'salvage';
}

test('the outpost art covers the authored field targets and confines added tiles to the world view', () => {
    const { sites, baseSha256, tileCount } = require('../tools/chapter-outpost-tiles.json');
    const { maps, views } = build();
    const world = views.r01_world;
    const layers = Object.fromEntries(world.layers.map(layer => [layer.name, layer.data]));
    const patches = new Map();
    const factory = manifest.objectIndex.find(site => site.id === factoryId);
    const artTargets = [...targets, factory, ...townGates];

    assert.equal(tileset.tilecount, 181);
    assert.ok(tileCount >= tileset.tilecount);
    assert.equal(sha256(readFileSync(path.join(sourceDir, tileset.image))), baseSha256);
    assert.equal(targets.length, 22);
    assert.equal(targets.filter(site => site.kind === 'waystation').length, 7);
    assert.equal(targets.filter(site => site.kind === 'lumberyard').length, 2);
    assert.equal(targets.filter(site => site.kind === 'merchantCamp').length, 1);
    assert.deepEqual(Object.keys(sites).sort(), artTargets.map(site => site.id).sort());
    assert.equal(world.firstGid, 2049);
    assert.deepEqual(worldBounds(world), bounds(manifest.authoredBounds));

    for (const site of artTargets) {
        for (const [dx, dy, gid, clear] of sites[site.id]) {
            const x = site.x + dx;
            const y = site.y + dy;
            const label = site.label + ' (' + x + ', ' + y + ')';
            assert.ok(Number.isInteger(dx) && Number.isInteger(dy), label);
            assert.ok(x >= world.originX && x < world.originX + world.width, label);
            assert.ok(y >= world.originY && y < world.originY + world.height, label);
            const index = cellIndex(world, x, y);
            assert.ok(!patches.has(index), label + ' is patched twice');
            patches.set(index, { gid, clear });
            assert.equal(typeof clear, 'boolean', label);
            assert.ok(Number.isInteger(gid) && (gid === 0 || (gid >= world.firstGid && gid < world.firstGid + tileCount)), label);
            assert.equal(layers.Decor[index], gid, label);
        }
    }

    const ramp = maps.r01_world.portals.find(portal => portal.id === 'portal.r01.revisit_factory').trigger;
    const landing = cellIndex(world, ramp.x + Math.floor(ramp.width / 2), ramp.y);
    assert.ok(patches.get(landing)?.gid >= firstNewGid, 'the factory landing reaches the center of the return portal');

    for (const { name, data } of world.layers) for (const [index, gid] of data.entries()) {
        if (gid < firstNewGid) continue;
        assert.ok(name === 'Decor' && patches.get(index)?.gid === gid, name + ' cell ' + index);
    }
    for (const id of ['r01_town', 'r01_pine', 'r01_dune']) {
        assert.equal(views[id].atlas, 'town', id);
        assert.ok(views[id].layers.every(layer => layer.data.every(gid => gid < firstNewGid)), id);
        const pad = maps[id].spawns.transfer;
        assert.equal(views[id].layers.find(layer=>layer.name==='Decor').data[cellIndex(views[id],pad.x,pad.y)],748);
    }
    const rustRiver = require('../assets/maps/r01_fc/r01_town.view.json');
    const exported = structuredClone(views.r01_town.layers);
    const pad = maps.r01_town.spawns.transfer;
    exported.find(layer=>layer.name==='Decor').data[cellIndex(views.r01_town,pad.x,pad.y)] = 0;
    assert.deepEqual(exported, rustRiver.layers);

    const sign = maps.r01_world.objects.find(o=>o.id==='landmark.r07.port');
    assert.deepEqual([sign.x, sign.y, sign.fieldAction], [65, 101, 'sign']);
    const index = cellIndex(world, sign.x, sign.y);
    assert.ok(!patches.has(index));
    assert.equal(layers.Decor[index], 2108);
    patches.set(index,{gid:2108,clear:false});

    const arches = [cellIndex(world,43,39),cellIndex(world,44,39)];
    assert.deepEqual(world.decorUnlockFlags,Object.fromEntries(arches.map(i=>[i,'HUB_CLOSED'])));
    for (const i of arches) {
        assert.ok(!patches.has(i));
        assert.equal(layers.Decor[i],2112);
        patches.set(i,{gid:2112,clear:false});
    }

    for (const entry of manifest.chunks) {
        const bytes = readFileSync(path.join(sourceDir, entry.file));
        assert.equal(sha256(bytes), entry.sha256, entry.file);
        const chunk = JSON.parse(bytes);
        const preserved = chunk.layers.filter(layer => !['Structures', 'Decor'].includes(layer.name));
        const patchable = chunk.layers.filter(layer => ['Structures', 'Decor'].includes(layer.name));
        for (let row = 0; row < chunk.size; row++) {
            const start = cellIndex(world, chunk.originX, chunk.originY + row);
            const offset = row * chunk.size;
            for (const layer of preserved) {
                assert.deepEqual(layers[layer.name].slice(start, start + chunk.size),
                    layer.data.slice(offset, offset + chunk.size), entry.file + ' ' + layer.name + ' row ' + row);
            }
            for (const layer of patchable) for (let col = 0; col < chunk.size; col++) {
                const patch = patches.get(start + col);
                let expected = layer.data[offset + col];
                if (patch && layer.name === 'Decor') expected = patch.gid;
                else if (patch?.clear) expected = 0;
                assert.equal(layers[layer.name][start + col], expected, entry.file + ' ' + layer.name + ' cell ' + (offset + col));
            }
            for (let col = 0; col < chunk.size; col++) {
                const sourceIndex = offset + col;
                if (!patches.has(start + col) || chunk.walk[sourceIndex]) continue;
                if (patchable.every(layer => !layer.data[sourceIndex])) continue;
                assert.ok(layers.Structures[start + col] || layers.Decor[start + col] || layers.Occlusion[start + col],
                    entry.file + ' blocked cell ' + sourceIndex + ' lost its visible art');
            }
        }
    }
});

test('the three original-resource town silhouettes differ and their gates keep every vehicle lane', () => {
    const { sites, originalTiles } = require('../tools/chapter-outpost-tiles.json');
    const { maps, views } = build();
    const world = maps.r01_world, view = views.r01_world;
    const signatures = townGates.map(site => {
        const rows = sites[site.id];
        assert.equal(rows.length, 12, site.label);
        const building = rows.filter(([dx, dy, gid]) => gid && !world.walk[cellIndex(view, site.x + dx, site.y + dy)]);
        assert.equal(building.length, 4, site.label);
        assert.ok(building.every(([, , gid]) => Number.isInteger(originalTiles[gid])), site.label);
        return building.map(([, , gid]) => originalTiles[gid]).join(',');
    });
    assert.equal(new Set(signatures).size, 3);
    for (const portal of world.portals.filter(portal => ['r01_town','r01_pine','r01_dune','r01_factory'].includes(portal.targetMapId))) {
        const {x,y,width} = portal.trigger;
        for (let lane = x; lane < x + width; lane++) {
            for (const dx of [0,1]) for (const dy of [0,1]) {
                assert.equal(world.drive[cellIndex(view, lane + dx, y + dy)], 1, portal.id + ' lane ' + lane);
            }
        }
    }
});

test('the old hamlet, market tent and scrapyard use the original world icons, and the camp lane stays clear', () => {
    const { views } = build();
    const world = views.r01_world;
    const overlays = world.layers.filter(layer => ['Structures', 'Decor', 'Occlusion'].includes(layer.name));
    const visibleAt = (x, y) => overlays.map(layer => layer.data[cellIndex(world, x, y)]).filter(Boolean);
    for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
            assert.deepEqual(visibleAt(10 + dx, 70 + dy), [2142 + 2 * dy + dx], 'old hamlet ruin');
        }
        for (let dx = 0; dx < 3; dx++) {
            assert.ok(visibleAt(174 + dx, 49 + dy).includes(2176 + 3 * dy + dx), 'caravan tent');
        }
    }
    for (let x = 172; x <= 178; x++) {
        assert.deepEqual(visibleAt(x, 53), [], 'clear walking lane between parking and the stalls at ' + x);
    }
    for (const [x, y] of [[61, 29], [67, 29], [70, 31], [61, 33], [67, 34]]) {
        assert.ok(visibleAt(x, y).includes(2111), 'original scrapyard wreck at ' + x + ', ' + y);
    }
});

test('field sites retain the verified collision grid, existing interactions and parking approaches', () => {
    const { maps } = build();
    const world = maps.r01_world;
    const objects = new Map(world.objects.map(site => [site.id, site]));
    assert.equal(world.vehicleFootprint, 1);
    assert.deepEqual(worldBounds(world), bounds(manifest.authoredBounds));

    for (const entry of manifest.chunks) {
        const bytes = readFileSync(path.join(sourceDir, entry.file));
        assert.equal(sha256(bytes), entry.sha256, entry.file);
        const chunk = JSON.parse(bytes);
        for (let row = 0; row < chunk.size; row++) {
            const start = cellIndex(world, chunk.originX, chunk.originY + row);
            const offset = row * chunk.size;
            for (const mode of ['walk', 'drive']) {
                assert.deepEqual(world[mode].slice(start, start + chunk.size),
                    chunk[mode].slice(offset, offset + chunk.size), entry.file + ' ' + mode + ' row ' + row);
            }
        }
    }

    for (const site of targets) {
        const object = objects.get(site.id);
        const anchor = originalAction(site)==='camp-entry' ? [site.x,site.y,3,1] : Number.isInteger(site.entryX) ? [site.entryX, site.entryY, 1, 1] : bounds(site);
        assert.ok(object, site.id);
        assert.deepEqual(bounds(object), anchor, site.label);
        assert.equal(object.fieldAction, originalAction(site), site.label);
    }
    const campNpcs = manifest.objectIndex.filter(site => site.id.startsWith('npc.r01.merchant.'));
    assert.equal(campNpcs.length, 3);
    for (const npc of campNpcs) {
        const object = objects.get(npc.id);
        assert.deepEqual(bounds(object), bounds(npc), npc.id);
        assert.equal(object.fieldAction, 'camp-talk', npc.id);
    }

    for (const [id, x, y] of [[campId, 169, 53], ['landmark.r01.expansion.lumberyard_-17_-37', -20, -35],
        ['landmark.r01.expansion.lumberyard_132_78', 129, 80]]) {
        const site = targets.find(site => site.id === id);
        assert.deepEqual([site.parkingX, site.parkingY], [x, y], id);
        for (const dx of [0, 1]) for (const dy of [0, 1]) {
            assert.equal(world.drive[cellIndex(world, x + dx, y + dy)], 1, id);
        }
    }
    const { walkEntryX, walkEntryY } = manifest.merchantCamp;
    assert.deepEqual([walkEntryX, walkEntryY], [172, 53]);
    const campEntrance = cellIndex(world, walkEntryX, walkEntryY);
    assert.equal(world.walk[campEntrance], 1);
    assert.equal(world.drive[campEntrance], 0);
});
