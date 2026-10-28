/* One-time authored layout. export:maps never overwrites these editable Tiled sources. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.join(__dirname, '..', 'assets', 'maps', 'r01');
if (fs.existsSync(path.join(root, 'World_R01.tmj'))) throw new Error('Sources already exist; edit the TMJ files in Tiled instead of reseeding');
fs.mkdirSync(root, { recursive: true });
const props = object => Object.entries(object).map(([name, value]) => ({ name, type: typeof value === 'boolean' ? 'bool' : typeof value === 'number' ? 'int' : 'string', value }));
const tiles = Array.from({ length: 32 }, (_, id) => {
    const gid = id + 1;
    const walk = ![3, 4, 5, 8, 16].includes(gid);
    const drive = [2, 7, 9, 10, 12].includes(gid) || gid >= 17;
    return { id, properties: props({ walk, drive, collision: ![13, 14, 15].includes(gid), placeholder: true }) };
});
fs.writeFileSync(path.join(root, 'prototype.tsj'), JSON.stringify({ type: 'tileset', version: '1.10', name: 'PROTOTYPE ONLY / 占位瓦片', tilewidth: 32, tileheight: 32, tilecount: 32, columns: 8, image: 'prototype.png', imagewidth: 256, imageheight: 128, margin: 0, spacing: 0, tiles }, null, 2) + '\n');

// Code-drawn repeatable atlas; no concept art is treated as production animation.
const colors = ['#9c895b', '#bfa775', '#55595a', '#345b65', '#795349', '#68724b', '#858674', '#775e4c', '#c5b875', '#a38a63', '#a89766', '#95917b', '#80715b', '#526048', '#a69364', '#655c50'];
const pixels = Buffer.alloc(256 * 128 * 4);
const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
for (let id = 0; id < 32; id++) for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const gid = id + 1;
    let color = rgb(colors[id < 16 ? id : 1]);
    const noise = ((x * 17 + y * 29 + (x * y) % 13) % 11) - 5;
    color = color.map(v => Math.max(0, Math.min(255, v + noise)));
    if (gid >= 17) {
        const mask = gid - 17;
        const edge = (!(mask & 1) && y < 2) || (!(mask & 2) && x > 29) || (!(mask & 4) && y > 29) || (!(mask & 8) && x < 2);
        if (edge) color = rgb('#8b774f');
        if ((x === 9 || x === 22) && y % 8 < 4) color = rgb('#ad9567');
    }
    if (gid === 3 && (x + y) % 19 < 2) color = rgb('#797b72');
    if (gid === 4 && y % 9 === 2 && x % 13 < 8) color = rgb('#597e80');
    if (gid === 8 && (y % 8 === 0 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0)) color = rgb('#463e35');
    if (gid === 10 && y % 7 < 2) color = rgb('#544c40');
    if (gid === 9 && (x < 4 || x > 27)) color = rgb('#ceae55');
    let alpha = 255;
    if ([13, 14, 15].includes(gid)) {
        alpha = gid === 14 ? ((x - 16) ** 2 + (y - 16) ** 2 < 110 ? 230 : 0) : ((x + y * 7) % 29 < 3 ? 210 : 0);
    }
    const offset = ((Math.floor(id / 8) * 32 + y) * 256 + id % 8 * 32 + x) * 4;
    pixels.set([...color, alpha], offset);
}
const crc32 = data => { let crc = 0xffffffff; for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const name = Buffer.from(type); const size = Buffer.alloc(4); size.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([name, data]))); return Buffer.concat([size, name, data, crc]); };
const header = Buffer.alloc(13); header.writeUInt32BE(256); header.writeUInt32BE(128, 4); header[8] = 8; header[9] = 6;
const rows = []; for (let y = 0; y < 128; y++) rows.push(Buffer.from([0]), pixels.subarray(y * 1024, (y + 1) * 1024));
fs.writeFileSync(path.join(root, 'prototype.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]));

function author(name, id, title, w, h) {
    const layers = ['Ground', 'Roads', 'Decor', 'Occlusion'].map((name, index) => ({ id: index + 1, name, type: 'tilelayer', width: w, height: h, x: 0, y: 0, visible: true, opacity: 1, data: Array(w * h).fill(index ? 0 : 1) }));
    const objects = { Spawns: [], Portals: [], EncounterZones: [], Objects: [] };
    let objectId = 1;
    const rect = (layer, x, y, width, height, gid) => { for (let yy = y; yy < y + height; yy++) for (let xx = x; xx < x + width; xx++) layers[layer].data[yy * w + xx] = gid; };
    const object = (layer, name, x, y, width, height, properties) => objects[layer].push({ id: objectId++, name, x: x * 32, y: y * 32, width: width * 32, height: height * 32, rotation: 0, visible: true, properties: props(properties) });
    const spawn = (name, x, y, facing) => object('Spawns', name, x, y, 0, 0, { facing });
    const portal = (name, x, y, targetMapId, targetSpawnId, returnSpawnId) => { rect(1, x, y, 1, 1, 9); object('Portals', name, x, y, 1, 1, { targetMapId, targetSpawnId, returnSpawnId }); };
    const landmark = (name, kind, label, x, y, width, height, extra = {}) => object('Objects', name, x, y, width, height, { kind, label, ...extra });
    rect(0, 0, 0, w, 1, 3); rect(0, 0, h - 1, w, 1, 3); rect(0, 0, 0, 1, h, 3); rect(0, w - 1, 0, 1, h, 3);
    return { rect, spawn, portal, landmark, object, write() {
        const road = layers[1].data;
        const connects = (x, y) => x >= 0 && y >= 0 && x < w && y < h && [2, 9, 10].includes(road[y * w + x]);
        const original = road.slice();
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (original[y * w + x] === 2) {
            let mask = 0; [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]].forEach(([dx, dy, bit]) => { if (connects(x + dx, y + dy) || (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && original[(y + dy) * w + x + dx] === 2)) mask |= bit; });
            road[y * w + x] = 17 + mask;
        }
        const objectLayers = Object.entries(objects).map(([name, objects], i) => ({ id: i + 5, name, type: 'objectgroup', draworder: 'topdown', x: 0, y: 0, visible: false, opacity: 1, objects }));
        fs.writeFileSync(path.join(root, name + '.tmj'), JSON.stringify({ type: 'map', version: '1.10', tiledversion: '1.11.2', orientation: 'orthogonal', renderorder: 'right-down', infinite: false, width: w, height: h, tilewidth: 32, tileheight: 32, nextlayerid: 9, nextobjectid: objectId, properties: props({ mapId: id, title, sceneKey: name, contentVersion: 'r01.prototype.1', placeholder: true }), tilesets: [{ firstgid: 1, source: 'prototype.tsj' }], layers: [...layers, ...objectLayers] }, null, 2) + '\n');
    } };
}
const world = author('World_R01', 'r01_world', '第一地区 · 工厂外旧路', 40, 24);
world.rect(0, 2, 1, 7, 3, 8); world.rect(0, 26, 1, 2, 22, 4);
world.rect(0, 29, 6, 7, 4, 8); world.rect(0, 19, 17, 6, 5, 5);
world.rect(1, 4, 4, 10, 2, 2); world.rect(1, 12, 4, 2, 14, 2);
world.rect(1, 12, 16, 27, 2, 2); world.rect(1, 30, 10, 2, 8, 2);
world.rect(1, 14, 10, 10, 2, 2); world.rect(1, 22, 10, 2, 11, 2);
world.rect(1, 26, 16, 2, 2, 10);
world.rect(1, 5, 6, 1, 5, 11); world.rect(1, 5, 10, 7, 1, 11);
world.rect(2, 7, 7, 3, 2, 13); world.rect(3, 17, 4, 2, 2, 14);
world.spawn('from_factory', 4, 4, 'east'); world.spawn('from_town', 30, 11, 'south');
world.portal('portal.r01.rust_river', 30, 10, 'r01_town', 'south_gate', 'from_town');
world.landmark('landmark.r01.factory', 'landmark', '工厂出口', 4, 3, 1, 1);
world.landmark('story.r01.townsperson', 'story', '镇民相遇点', 12, 8, 2, 1, { flag: 'R01_FATHER_NEWS', text: '回收工：你已经失联几天了！你爹一直在找你。快回锈河镇报个平安。' });
world.landmark('landmark.r01.town', 'landmark', '锈河镇', 30, 8, 2, 1);
world.landmark('landmark.r01.scrapyard', 'landmark', '回收场支路', 21, 13, 2, 1);
world.landmark('direction.r01.next', 'direction', '下一地区（未开放）', 37, 16, 1, 2, { text: '通向下一地区的旧公路；阶段 0–2 到此为止。' });
world.landmark('visible.r01.scrap_guard', 'visible-enemy', '回收场特殊怪（战斗未开放）', 22, 20, 1, 1, { backgroundKey: 'battle.bg.r01.scrapyard' });
world.object('EncounterZones', 'zone.r01.wilderness', 14, 18, 4, 4, { tableId: 'encounter.r01.wilderness', backgroundKey: 'battle.bg.r01.wilderness', enabled: false });
world.object('EncounterZones', 'zone.r01.scrapyard', 21, 18, 4, 4, { tableId: 'encounter.r01.scrap', backgroundKey: 'battle.bg.r01.scrapyard', enabled: false });
world.write();
const town = author('Town_RustRiver', 'r01_town', '锈河镇 · 独立城镇实例', 24, 20);
town.rect(0, 1, 1, 22, 18, 6);
town.rect(1, 10, 5, 2, 14, 2); town.rect(1, 3, 9, 18, 2, 2); town.rect(1, 7, 5, 10, 3, 2);
town.rect(0, 3, 4, 4, 4, 8); town.rect(0, 16, 3, 5, 5, 8);
town.rect(0, 3, 12, 4, 4, 8); town.rect(0, 16, 12, 5, 4, 8); town.rect(0, 9, 1, 4, 3, 8);
town.rect(1, 5, 8, 1, 2, 11); town.rect(1, 18, 8, 1, 2, 11);
town.rect(1, 5, 11, 1, 1, 11); town.rect(1, 18, 11, 1, 1, 11);
town.spawn('south_gate', 10, 17, 'north'); town.spawn('gate_safe', 10, 17, 'north');
town.portal('portal.r01.world', 10, 18, 'r01_world', 'from_town', 'gate_safe');
town.landmark('facility.r01.father', 'facility', '父亲修理铺', 10, 4, 1, 1, { text: '父亲修理铺：阶段 0–2 地标占位，报平安剧情与修理服务将在后续阶段接入。' });
town.landmark('facility.r01.equipment', 'facility', '装备店', 5, 8, 1, 1);
town.landmark('facility.r01.vehicle', 'facility', '战车店', 18, 8, 1, 1);
town.landmark('facility.r01.tools', 'facility', '商品工具店', 5, 11, 1, 1);
town.landmark('facility.r01.guild', 'facility', '赏金猎人公会', 18, 11, 1, 1);
town.write();
console.log('Created fixed editable Tiled sources and placeholder atlas.');
