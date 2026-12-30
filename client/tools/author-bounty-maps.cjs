/* Assemble the three hunting grounds in Tiled from the existing overworld atlas. */
const fs = require('node:fs');
const path = require('node:path');

const mapsDir = path.join(__dirname, '../assets/maps/recruitment');
const tilesetSource = '../world_r01_streamed/overworld_fc.tsj';
const tileset = JSON.parse(fs.readFileSync(path.join(mapsDir, tilesetSource), 'utf8'));
const { tilewidth: tileSize } = tileset;
const firstgid = 2049;
const tiles = new Map(tileset.tiles.map(tile => [tile.type, tile]));
const civicLayers = ['Ground', 'Roads', 'Structures', 'Decor', 'Occlusion'];
const layerOrder = [...civicLayers, 'Walk', 'Drive'];
const fileNames = ['Oilworks.tmj', 'Spillway.tmj', 'Freight.tmj'];

const properties = fields => Object.entries(fields).map(([name, value]) =>
    ({ name, type: Number.isInteger(value) ? 'int' : typeof value, value }));

function ground(site, terrain) {
    const { width, height, prefix, mapId, title, worldEntrance, worldReturn, worldFacing } = site;
    const exit = 'from_' + mapId.split('_')[1];
    const layers = Object.fromEntries(layerOrder.map(name => [name, Array(width * height).fill(0)]));
    const objects = [];
    const index = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) throw Error(`${mapId} has an out-of-bounds tile (${x},${y})`);
        return y * width + x;
    };
    const variety = (x, y) => (x * 3 + y * 5 + ((x * y) >> 2)) & 3;
    const rect = (name, x, y, w, h, paint) => {
        for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) {
            const kind = typeof paint === 'function' ? paint(col, row) : paint;
            const tile = tiles.get(kind);
            if (!tile) throw Error('Unknown overworld tile ' + kind);
            layers[name][index(col, row)] = firstgid + tile.id;
        }
    };
    // Tiled's collision layers use a visible grass GID as a passability marker.
    const stamp = (name, x, y, rows) => rows.forEach((row, dy) =>
        row.forEach((tile, dx) => rect(name, x + dx, y + dy, 1, 1, tile)));
    const scatter = (name, cells, paint) => cells.forEach(([x, y]) => rect(name, x, y, 1, 1, paint));
    const event = (type, name, x, y, w, h, fields = {}) => {
        index(x, y); index(x + w - 1, y + h - 1);
        objects.push({ id: objects.length + 1, name, type, x: x * tileSize, y: y * tileSize,
            width: w * tileSize, height: h * tileSize, rotation: 0, visible: true, properties: properties(fields) });
    };
    const arrive = ({ x, y, facing }, [gateX, gateY, gateWidth, gateHeight]) => {
        event('spawn', 'from_world', x, y, 1, 1, { facing });
        event('portal', `portal.${prefix}.to_world`, gateX, gateY, gateWidth, gateHeight,
            { targetMapId: 'r01_world', targetSpawnId: exit, returnSpawnId: 'from_world' });
    };
    const zone = (suffix, bounds, background) =>
        event('encounter-zone', `zone.${prefix}.${suffix}`, ...bounds, {
            tableId: `encounter.${prefix}.${suffix}`, backgroundKey: 'battle.bg.r01.' + background,
        });
    const safe = bounds => event('safe-zone', `safe.${prefix}.entrance`, ...bounds, { reason: 'hunting-ground-entrance' });
    const sign = (suffix, x, y) => {
        rect('Decor', x, y, 1, 1, 'sign');
        event('direction', `sign.${prefix}.${suffix}`, x, y, 1, 1);
    };
    const cache = (suffix, x, y) => event('landmark', `cache.${prefix}.${suffix}`, x, y, 1, 1, { fieldAction: 'foot-cache' });
    const huts = (x, y) => stamp('Structures', x, y, [
        ['factory_0_0', 'factory_1_0', 'factory_2_0', 'factory_3_0'],
        ['factory_0_1', 'factory_1_1', 'factory_2_1', 'factory_3_1'],
    ]);
    const ruin = (x, y) => stamp('Structures', x, y, [
        ['ruin_0_0', 'ruin_1_0'],
        ['ruin_0_1', 'ruin_1_1'],
    ]);
    const fence = (x, y, w, h) => rect('Structures', x, y, w, h, w > 1 ? 'fence_h' : 'fence_v');
    const road = (x, y, w, h) => rect('Roads', x, y, w, h, 'road_0');
    // Only bridge_top in the shared atlas has a full timber span. The middle is bare sand.
    const bridge = (x, y, w, h) => rect('Roads', x, y, w, h, 'bridge_top');
    const water = (x, y, w, h) => rect('Ground', x, y, w, h, (col, row) => 'water_' + variety(col, row));
    const grit = (x, y, w, h) => rect('Ground', x, y, w, h, (col, row) => 'sand_' + variety(col, row));
    const grass = (x, y, w, h) => rect('Ground', x, y, w, h, (col, row) => 'grass_' + variety(col, row));
    const tree = (x, y) => 'tree_' + variety(x, y);
    const cliff = (x, y) => 'mountain_sand_' + variety(x, y);
    const rim = side => {
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            if (x !== 0 && y !== 0 && x !== width - 1 && y !== height - 1) continue;
            if (!side(x, y)) rect('Structures', x, y, 1, 1, terrain === 'grass' ? tree : cliff);
        }
    };
    rect('Ground', 0, 0, width, height, (x, y) => terrain + '_' + variety(x, y));
    return {
        arrive, zone, safe, sign, cache, huts, ruin, fence, road, bridge, water, grit, grass, tree, cliff, rim, rect, scatter,
        finish() {
            const tilesByGid = new Map(tileset.tiles.map(tile =>
                [tile.id + firstgid, Object.fromEntries(tile.properties.map(p => [p.name, p.value]))]));
            for (let i = 0; i < width * height; i++) {
                let passable = tilesByGid.get(layers.Ground[i]);
                for (const name of civicLayers.slice(1)) {
                    const tile = tilesByGid.get(layers[name][i]);
                    if (!tile) continue;
                    if (name === 'Roads') passable = tile;
                    else passable = { walk: passable.walk && tile.walk, drive: passable.drive && tile.drive };
                }
                layers.Walk[i] = passable.walk ? firstgid : 0;
                layers.Drive[i] = passable.drive ? firstgid : 0;
            }
            return { compressionlevel: -1, width, height, infinite: false, orientation: 'orthogonal', renderorder: 'right-down',
                nextlayerid: layerOrder.length + 2, nextobjectid: objects.length + 1,
                layers: [...layerOrder.map((name, i) => ({ id: i + 1, name, type: 'tilelayer', width, height, opacity: 1,
                    visible: civicLayers.includes(name), x: 0, y: 0, data: layers[name] })),
                { id: layerOrder.length + 1, name: 'Events', type: 'objectgroup', objects, draworder: 'topdown', opacity: 1, visible: true, x: 0, y: 0 }],
                tilewidth: tileSize, tileheight: tileSize, tiledversion: '1.11.2', type: 'map', version: '1.10',
                tilesets: [{ firstgid, source: tilesetSource }],
                properties: properties({ mapId, title, evacuationSpawn: exit, worldEntranceX: worldEntrance[0], worldEntranceY: worldEntrance[1],
                    worldReturnX: worldReturn[0], worldReturnY: worldReturn[1], worldFacing }) };
        },
    };
}

function oilworks() {
    const map = ground({ width: 32, height: 23, prefix: 'r04', mapId: 'r04_oilworks', title: '废油分离场',
        worldEntrance: [102, 40], worldReturn: [102, 41], worldFacing: 'south' }, 'sand');
    map.rim((x, y) => y === 22 && x >= 15 && x <= 17);
    map.grass(1, 1, 3, 5);
    map.grass(1, 19, 9, 3);
    map.grass(23, 19, 8, 3);
    map.grass(29, 6, 2, 3);
    map.road(15, 2, 3, 21);
    map.road(3, 16, 27, 2);
    map.road(3, 4, 2, 14);
    map.road(27, 4, 2, 14);
    map.road(4, 4, 24, 2);
    map.fence(7, 7, 5, 1);
    map.fence(7, 13, 5, 1);
    map.fence(13, 8, 1, 5);
    map.fence(19, 7, 5, 1);
    map.fence(24, 8, 1, 5);
    map.huts(7, 9);
    map.huts(7, 2);
    map.huts(19, 2);
    map.huts(20, 10);
    map.ruin(20, 13);
    map.scatter('Structures', [[12, 2], [10, 12], [25, 15], [29, 10]], 'wreck');
    map.scatter('Structures', [[2, 3], [6, 20], [25, 20], [27, 20], [29, 7]], map.tree);
    map.scatter('Decor', [[5, 6], [5, 14], [11, 15], [12, 11], [19, 12], [25, 6], [26, 18]], 'rocks');
    map.sign('guide', 14, 19);
    map.sign('west_tanks', 6, 9);
    map.sign('east_rack', 25, 11);
    map.cache('rack_box', 19, 14);
    map.arrive({ x: 16, y: 21, facing: 'north' }, [15, 22, 3, 1]);
    map.safe([12, 18, 9, 5]);
    map.zone('west', [1, 1, 14, 17], 'scrapyard');
    map.zone('east', [18, 1, 13, 17], 'scrapyard');
    return map.finish();
}

function spillway() {
    const map = ground({ width: 30, height: 24, prefix: 'r05', mapId: 'r05_spillway', title: '沉井水道',
        worldEntrance: [128, -39], worldReturn: [129, -39], worldFacing: 'east' }, 'grass');
    map.rim((x, y) => y === 23 && x >= 13 && x <= 15);
    map.grit(1, 8, 28, 8);
    map.grit(3, 16, 23, 3);
    map.water(1, 10, 28, 3);
    map.water(1, 13, 5, 2);
    map.water(10, 13, 9, 1);
    map.water(25, 9, 4, 1);
    map.water(25, 13, 4, 2);
    map.road(5, 6, 20, 2);
    map.road(5, 16, 20, 2);
    map.road(6, 7, 2, 3);
    map.road(6, 13, 2, 4);
    map.road(22, 7, 2, 3);
    map.road(22, 13, 2, 4);
    map.road(13, 17, 3, 7);
    map.bridge(6, 10, 2, 3);
    map.bridge(22, 10, 2, 3);
    map.huts(11, 4);
    map.fence(12, 3, 5, 1);
    map.fence(16, 4, 1, 2);
    map.scatter('Structures', [[3, 4], [4, 4], [18, 3], [27, 4], [27, 5], [4, 19], [25, 19], [26, 19]], map.tree);
    map.scatter('Decor', [[2, 9], [3, 9], [8, 9], [21, 9], [8, 13], [9, 13], [4, 15], [5, 15], [11, 14], [12, 14],
        [16, 14], [17, 14], [18, 14], [24, 13], [24, 15], [25, 15], [26, 15], [26, 18]], 'reeds');
    map.sign('guide', 12, 21);
    map.sign('north_sluice', 15, 6);
    map.sign('south_reeds', 20, 15);
    map.cache('sluice_box', 17, 5);
    map.arrive({ x: 14, y: 22, facing: 'north' }, [13, 23, 3, 1]);
    map.safe([10, 19, 9, 5]);
    map.zone('north', [1, 1, 28, 9], 'scrapyard');
    map.zone('south', [1, 13, 28, 6], 'forest');
    return map.finish();
}

function freight() {
    const map = ground({ width: 34, height: 24, prefix: 'r06', mapId: 'r06_freight', title: '断桥货场',
        worldEntrance: [146, 81], worldReturn: [147, 81], worldFacing: 'east' }, 'sand');
    map.rim((x, y) => x === 0 && y >= 16 && y <= 18);
    map.water(21, 0, 3, 24);
    map.water(20, 8, 1, 4);
    map.water(24, 15, 1, 3);
    map.grit(24, 15, 1, 1);
    map.grass(1, 1, 5, 4);
    map.grass(27, 1, 6, 3);
    map.grass(1, 20, 7, 3);
    map.road(0, 16, 18, 3);
    map.road(7, 5, 2, 13);
    map.road(8, 5, 13, 2);
    map.road(24, 5, 7, 2);
    map.road(27, 6, 3, 14);
    map.road(15, 10, 3, 7);
    map.road(17, 14, 4, 2);
    map.road(24, 15, 4, 2);
    map.bridge(21, 5, 3, 2);
    // Two surviving ends of the freight bridge leave an impassable gap.
    map.bridge(21, 15, 1, 1);
    map.bridge(23, 15, 1, 1);
    map.fence(3, 7, 1, 7);
    map.fence(4, 13, 3, 1);
    map.fence(10, 12, 4, 1);
    map.fence(25, 10, 1, 4);
    map.huts(3, 3);
    map.huts(10, 8);
    map.huts(11, 19);
    map.ruin(31, 11);
    map.ruin(30, 18);
    map.scatter('Structures', [[5, 10], [6, 15], [16, 8], [18, 18], [19, 21], [26, 19], [30, 9]], 'wreck');
    map.scatter('Structures', [[1, 2], [2, 3], [29, 1], [31, 2], [4, 21]], map.tree);
    map.scatter('Decor', [[5, 14], [10, 14], [14, 19], [17, 20], [19, 16], [20, 13], [25, 14], [29, 21], [30, 17]], 'rocks');
    map.sign('guide', 3, 15);
    map.sign('west_depot', 9, 10);
    map.sign('east_bridge', 26, 14);
    map.cache('depot_box', 12, 11);
    map.arrive({ x: 1, y: 17, facing: 'east' }, [0, 16, 1, 3]);
    map.safe([0, 14, 6, 7]);
    map.zone('west', [2, 1, 18, 22], 'scrapyard');
    map.zone('east', [24, 1, 9, 22], 'scrapyard');
    return map.finish();
}

function formatMap(map) {
    // Keep tile rows compact and diffable while retaining Tiled's ordinary JSON representation.
    return JSON.stringify(map, null, 2).replace(/"data": \[\n([\d,\s]+)\n      \]/g, (_, data) => {
        const cells = data.trim().split(/,\s*/);
        const rows = [];
        for (let i = 0; i < cells.length; i += map.width) rows.push('        ' + cells.slice(i, i + map.width).join(', '));
        return '"data": [\n' + rows.join(',\n') + '\n      ]';
    }) + '\n';
}

const write = process.argv.includes('--write');
for (const [index, makeMap] of [oilworks, spillway, freight].entries()) {
    const file = path.join(mapsDir, fileNames[index]), result = formatMap(makeMap());
    if (write) fs.writeFileSync(file, result);
    else if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== result)
        throw Error(fileNames[index] + ' differs from the map recipe.');
}
console.log(write ? 'Wrote three hunting ground TMJ sources.' : 'Verified three hunting ground TMJ sources.');
