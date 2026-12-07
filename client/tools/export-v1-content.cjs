/* Compile authored source data into first-playable content assets. No source map is changed. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), project = path.dirname(root);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const interiorFiles = ['Laboratory.tmj', 'AssemblyFloor.tmj'];
const outpostTiles = require('./chapter-outpost-tiles.json');
const { addTownRooms } = require('./town-rooms.cjs');
const { addRecruitmentMaps, recruitmentSources } = require('./recruitment-maps.cjs');
const { chapterTableReader } = require('./read-chapter-table.cjs');
const systemSites = 'config/chapter01/system-sites.tsv';
const { publishChapterTables } = require('./export-chapter-tables.cjs');
const previousTowns = [require('./pre-rebuild-town-layouts.json'), require('./pre-house-rebuild-town-layouts.json')];
const outpostAtlas = 'art/world_r01_streamed/World_R01.chapter-outposts-atlas.png';
const worldDir = path.join(root, 'assets/maps/world_r01_streamed');

function assembleOutposts(manifest, layers) {
    const bounds = manifest.authoredBounds;
    const structures = layers.find(layer => layer.name === 'Structures').data;
    const decor = layers.find(layer => layer.name === 'Decor').data;
    const objects = new Map(manifest.objectIndex.map(site => [site.id, site]));
    for (const [id, cells] of Object.entries(outpostTiles.sites)) {
        const site = objects.get(id);
        if (!site) throw new Error(`Unknown chapter outpost ${id}`);
        for (const [dx, dy, gid, clear] of cells) {
            const x = site.x + dx - bounds.x, y = site.y + dy - bounds.y;
            if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height)
                throw new Error(`Chapter outpost ${id} places art outside the world`);
            const i = y * bounds.width + x;
            if (clear) structures[i] = 0;
            decor[i] = gid;
        }
    }
}

function readInterior(file, contentVersion) {
    const source = read(path.join(root, 'assets/maps/r01_interiors', file));
    const properties = object => Object.fromEntries(object.properties.map(p => [p.name, p.value]));
    const layers = source.layers.filter(l => l.type === 'tilelayer');
    const { mapId, title } = properties(source);
    const tile = source.tilewidth;
    const map = { id: mapId, sceneKey: 'Town_RustRiver', title, width: source.width, height: source.height,
        tileSize: tile, vehicleFootprint: 1, contentVersion, spawns: {}, portals: [], gates: [], concealedAreas: [], objects: [], encounterZones: [],
        walk: layers.find(l => l.name === 'Walk').data, drive: layers.find(l => l.name === 'Drive').data };
    const decor = layers.find(l => l.name === 'Decor').data, pickupDecorFlags = {};
    for (const o of source.layers.find(l => l.name === 'Events').objects) {
        const fields = properties(o);
        const point = { x: o.x / tile, y: o.y / tile };
        const bounds = { ...point, width: o.width / tile, height: o.height / tile };
        if (o.type === 'spawn') map.spawns[o.name] = { ...point, facing: fields.facing };
        else if (o.type === 'portal') {
            const portal = { ...point, id: o.name, ...fields };
            if (bounds.width > 1 || bounds.height > 1) portal.trigger = bounds;
            map.portals.push(portal);
        }
        else if (o.type === 'gate') map.gates.push({ ...bounds, ...fields });
        else if (o.type === 'concealed') map.concealedAreas.push({ ...bounds, ...fields });
        else {
            const { labelAnchorX, labelAnchorY, ...details } = fields;
            if (details.grantItems) details.grantItems = details.grantItems.split(',');
            if (labelAnchorX !== undefined || labelAnchorY !== undefined) details.labelAnchor = { x: labelAnchorX, y: labelAnchorY };
            if (details.pickup) {
                const index = point.y * map.width + point.x;
                if (!details.flag || !decor[index] || pickupDecorFlags[index]) throw new Error(`Pickup ${mapId}/${o.name} needs a flag and its own Decor tile`);
                pickupDecorFlags[index] = details.flag;
            }
            map.objects.push({ id: o.name, kind: o.type, ...bounds, ...details });
        }
    }
    const view = { width: map.width, height: map.height, originX: 0, originY: 0, atlas: 'interior', firstGid: 1, pickupDecorFlags,
        layers: layers.filter(l => l.visible).map(l => ({ name: l.name, data: l.data })) };
    return { map, view };
}
function build() {
    const manifest = read(path.join(worldDir, 'world-manifest.json'));
    const bounds = manifest.authoredBounds, n = bounds.width * bounds.height;
    const layers = ['Ground', 'Roads', 'Structures', 'Decor', 'Occlusion'].map(name => ({ name, data: Array(n).fill(0) }));
    const walk = Array(n).fill(0), drive = Array(n).fill(0);
    for (const entry of manifest.chunks) {
        const bytes = fs.readFileSync(path.join(worldDir, entry.file));
        if (crypto.createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error(`Stale chunk ${entry.file}`);
        const chunk = JSON.parse(bytes);
        for (let y = 0; y < chunk.size; y++) for (let x = 0; x < chunk.size; x++) {
            const src = y * chunk.size + x;
            const dst = (chunk.originY + y - bounds.y) * bounds.width + chunk.originX + x - bounds.x;
            walk[dst] = chunk.walk[src]; drive[dst] = chunk.drive[src];
            for (const layer of layers) layer.data[dst] = chunk.layers.find(l => l.name === layer.name).data[src];
        }
    }
    const objects = manifest.objectIndex.filter(o => ['story', 'visible-enemy', 'landmark', 'direction', 'facility'].includes(o.kind)).map(o => ({
        id: o.id, kind: o.kind, x: o.x, y: o.y, width: o.width, height: o.height,
        label: o.label, flag: o.flag, text: o.text, backgroundKey: o.backgroundKey,
        unlockFlag: o.showAfterFlag,
        encounterTableId: o.kind === 'visible-enemy' ? 'encounter.r01.bounty' : undefined,
    }));
    const world = { id: 'r01_world', sceneKey: 'World_R01', title: '锈河地区', width: bounds.width,
        height: bounds.height, tileSize: manifest.tileSize, chunkSize: manifest.chunkSize, originX: bounds.x, originY: bounds.y,
        vehicleFootprint: 1, contentVersion: manifest.version + '.playable.3',
        previousContentVersions: previousTowns.map(data => data.contentVersion), walk, drive,
        spawns: manifest.spawns, portals: manifest.portals, objects,
        // Retire the first-home road exemption. Future special areas must opt in explicitly.
        safeZones: (manifest.safeZones || []).filter(z => z.excludeRandomEncounters === true && z.reason !== 'first-home-route'),
        encounterRules: { minSteps: 8, maxSteps: 24, chance: 0.22, graceSteps: 6 },
        // Roads and wilderness share a world-wide fallback; specialized tables take priority.
        encounterZones: [...manifest.encounterZones.map(z => ({ ...z, enabled: true,
            unlockFlag: z.unlockFlag === 'R01_HOME' ? undefined : z.unlockFlag })),
            { id: 'zone.r01.outer', ...bounds, tableId: 'encounter.r01.wilderness',
                backgroundKey: 'battle.bg.r01.wilderness', enabled: true }],
    };
    const townDir = path.join(root, 'assets/maps/r01_fc');
    const town = read(path.join(townDir, 'r01_town.logic.json'));
    town.vehicleFootprint = 1;
    const rustRooms = read(path.join(townDir, 'r01_town.rooms.json'));
    const townView = read(path.join(townDir, 'r01_town.view.json'));
    const tileset = read(path.join(worldDir, 'overworld_fc.tsj'));
    const interiors = interiorFiles.map(file => readInterior(file, world.contentVersion));
    const rustRiverGate = world.portals.find(p => p.targetMapId === 'r01_town');
    rustRiverGate.trigger = { x:66, y:50, width:4, height:1 };
    world.spawns.from_town = { x:68, y:51, facing:'south' };
    world.spawns.from_factory = { x:31, y:33, facing:'south' };
    town.spawns.south_gate = town.spawns.gate_safe = { x:20, y:26, facing:'north' };
    world.portals.push({ id: 'portal.r01.revisit_factory', x: 30, y: 32, trigger:{ x:30, y:32, width:3, height:1 }, targetMapId: 'r01_factory',
        targetSpawnId: 'from_surface', returnSpawnId: 'from_factory', requiresFlag: 'R01_SURFACE' });
    const facilityTemplates = rustRooms.flatMap(room => room.objects);
    const field = require('./first-chapter-field.cjs').addFieldSites(world, manifest, {...town,objects:facilityTemplates}, townView);
    const townAtlas = read(path.join(townDir, 'wasteland_r01_field.tsj'));
    const townRooms = addTownRooms({r01_town:town,...field.maps},{r01_town:rustRooms,...field.rooms},townAtlas);
    const recruitment = addRecruitmentMaps(world, townRooms.maps, root);
    assembleOutposts(manifest, layers);
    const maps = { r01_world: world, r01_town: town, ...field.maps,...townRooms.maps, ...recruitment.maps,
        ...Object.fromEntries(interiors.map(({ map }) => [map.id, map])) };
    const readSiteTable = chapterTableReader(path.join(root, path.dirname(systemSites)));
    for (const site of readSiteTable(path.basename(systemSites), ['mapId','id','kind','x','y','label','text','unlockFlag','decorGid'])) {
        const {mapId,id,kind,label,text,unlockFlag} = site;
        const map = maps[mapId], x = Number(site.x), y = Number(site.y);
        if (!map || !id || !label || !text || !site.x || !site.y || !Number.isInteger(x) || !Number.isInteger(y)
            || x < 0 || y < 0 || x >= map.width || y >= map.height || !map.walk[y*map.width+x]
            || map.objects.some(object => object.id === id || object.x === x && object.y === y))
            throw Error(`Invalid system site ${mapId}/${id}`);
        const properties = {
            transfer: { transferPad:true, requiresMode:'walk' }, memory: { memoryCenter:true, requiresMode:'walk' },
            buried: { buried:true, fieldAction:'salvage', requiresMode:'walk' }, discovery: { requiresMode:'walk' },
        }[kind];
        if (!properties || kind === 'discovery' && !map.drive[y*map.width+x]) throw Error(`Invalid system site kind ${mapId}/${kind}`);
        if (kind === 'transfer') {
            const view = mapId === 'r01_town' ? townView : field.views[mapId];
            const decor = view?.layers.find(layer => layer.name === 'Decor');
            const gid = Number(site.decorGid), index = y * map.width + x;
            if (!decor || decor.data[index] || map.spawns.transfer || !townAtlas.tiles.some(tile=>tile.id+1 === gid && tile.type === 'parking_bay'))
                throw Error(`Invalid transfer platform ${mapId}/${id}`);
            decor.data[index] = gid;
            map.spawns.transfer = {x,y,facing:'south'};
        }
        map.objects.push({id,kind:kind === 'discovery' || kind === 'buried' ? 'landmark' : 'facility',
            x,y,width:1,height:1,label,text,unlockFlag,...properties});
    }
    for (const map of Object.values(maps)) {
        map.contentVersion = world.contentVersion;
        for (const portal of map.portals) portal.animate = true;
        for (const object of map.objects) {
            const resident = object.resident;
            if (resident && (!Number.isInteger(resident.x) || !Number.isInteger(resident.y) ||
                resident.x < 0 || resident.y < 0 || resident.x >= map.width || resident.y >= map.height)) {
                throw Error(`Invalid resident position for ${map.id} / ${object.id}`);
            }
            const anchor = object.labelAnchor, left = map.originX ?? 0, top = map.originY ?? 0;
            if (anchor !== undefined && (!Number.isFinite(anchor?.x) || !Number.isFinite(anchor?.y) ||
                anchor.x < left || anchor.y < top || anchor.x >= left + map.width || anchor.y >= top + map.height)) {
                throw Error(`Invalid caption anchor for ${map.id} / ${object.id}`);
            }
        }
        for (const {contentVersion, layouts} of previousTowns) {
            const previous = layouts[map.id];
            if (!previous) continue;
            if (map.width !== previous.width || map.height !== previous.height) throw Error(`Previous town bounds do not match ${map.id}`);
            map.previousLayouts ||= {};
            map.previousLayouts[contentVersion] = {
                walk: Array.from(previous.walk, Number), drive: Array.from(previous.drive, Number), portals: previous.portals,
            };
        }
    }
    return { version: 'r01.chapter.3', maps,
        views: { ...field.views, ...townRooms.views, ...recruitment.views, ...Object.fromEntries(interiors.map(({ map, view }) => [map.id, view])),
            r01_world: { ...bounds, originX: bounds.x, originY: bounds.y, atlas: 'world', firstGid: 2049, layers },
            r01_town: { width: town.width, height: town.height, originX: 0, originY: 0,
                atlas: 'town', firstGid: 1, layers: townView.layers } },
        waterAnimations: tileset.tiles.filter(t => t.animation).map(t => ({ localId: t.id,
            frames: t.animation.map(f => ({ localId: f.tileid, durationMs: f.duration })) })),
    };
}
/** Use the authored grid boundaries and the final playable masks, outpost art and objects. */
function buildWorldChunks(content, manifest) {
    const world = content.maps.r01_world, view = content.views.r01_world;
    const { chunkSize: size, tileSize } = manifest;
    const chunks = {};
    const uniqueObjects = new Set(world.objects.map(object => object.id));
    if (uniqueObjects.size !== world.objects.length) throw new Error('Duplicate playable world object ID');
    const coveredObjects = new Set();
    for (const entry of manifest.chunks) {
        const { key, chunkX, chunkY, originX, originY } = entry;
        const left = originX - view.originX, top = originY - view.originY;
        if (key in chunks || key !== [chunkX, chunkY].join(',') || originX !== chunkX * size ||
            originY !== chunkY * size || left < 0 || top < 0 ||
            left + size > view.width || top + size > view.height) throw new Error('Invalid playable chunk bounds ' + key);
        function extract(data) {
            const cells = [];
            for (let y = 0; y < size; y++) {
                const first = (top + y) * view.width + left;
                cells.push(...data.slice(first, first + size));
            }
            return cells;
        }
        const right = originX + size, bottom = originY + size;
        const containsPoint = point => point && point.x >= originX && point.x < right && point.y >= originY && point.y < bottom;
        const objects = world.objects.flatMap((object, order) => {
            const overlaps = object.x < right && object.x + object.width > originX &&
                object.y < bottom && object.y + object.height > originY;
            if (!overlaps && !containsPoint(object.resident) && !containsPoint(object.labelAnchor)) return [];
            coveredObjects.add(object.id);
            return [{ order, object }];
        });
        chunks[key] = {
            worldId: world.id, key, chunkX, chunkY, originX, originY, size, tileSize,
            walk: extract(world.walk), drive: extract(world.drive),
            layers: view.layers.map(({ name, data }) => ({ name, data: extract(data) })), objects,
        };
    }
    if (coveredObjects.size !== uniqueObjects.size) throw new Error('A playable world object lies outside all authored chunks');
    const paths = Object.fromEntries(Object.keys(chunks).map(key => {
        const [x, y] = key.split(',').map(Number);
        return [key, `world-chunks/chunk_${x}_${y}`];
    }));
    return {
        manifest: { worldId: world.id, size, tileSize, chunks: paths },
        chunks,
    };
}

function packMask(mask) {
    let packed = '';
    for (let i = 0; i < mask.length; i += 4) {
        let value = 0;
        for (let bit = 0; bit < 4; bit++) if (mask[i + bit]) value |= 1 << bit;
        packed += value.toString(16);
    }
    return packed;
}

function worldSurveyCode(ground, road, structure) {
    if (road) return 'r';
    if (structure >= 97 && structure <= 102 || structure >= 46 && structure <= 55 && (structure - 46) % 3 === 0) return 'm';
    if (structure >= 44 && structure <= 55 || structure >= 107 && structure <= 114 || ground >= 103 && ground <= 106) return 'f';
    if (structure >= 60 && structure <= 96 || structure >= 115 && structure <= 132) return 'b';
    if (ground >= 8 && ground <= 11) return 'w';
    if (ground >= 4 && ground <= 7 || ground === 126) return 's';
    return 'g';
}

/** Strip full world-only arrays from the startup region file while keeping compact navigation and survey data. */
function buildPublishedContent(content) {
    const map = content.maps.r01_world, view = content.views.r01_world;
    const ground = view.layers.find(layer => layer.name === 'Ground').data;
    const roads = view.layers.find(layer => layer.name === 'Roads').data;
    const structures = view.layers.find(layer => layer.name === 'Structures').data;
    const worldSurvey = Array.from({ length: map.width * map.height }, (_, i) =>
        worldSurveyCode(ground[i] - view.firstGid, !!roads[i], structures[i] - view.firstGid)).join('');
    const maps = { ...content.maps, r01_world: { ...map, walk: [], drive: [],
        navigation: { walk: packMask(map.walk), drive: packMask(map.drive) } } };
    const views = { ...content.views, r01_world: { ...view, worldSurvey,
        layers: view.layers.map(layer => ({ ...layer, data: [] })) } };
    return { ...content, maps, views };
}

function stableJsonMeta(uuid) {
    return JSON.stringify({ ver: '2.0.1', importer: 'json', imported: true, uuid,
        files: ['.json'], subMetas: {}, userData: {} }, null, 2) + '\n';
}

function stableDirectoryMeta(uuid) {
    return JSON.stringify({ ver: '1.2.0', importer: 'directory', imported: true, uuid,
        files: [], subMetas: {}, userData: {} }, null, 2) + '\n';
}

function stableUuid(name) {
    const bytes = crypto.createHash('sha1').update('MetalMaxWorld:' + name).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function publishFile(file, source) {
    const bytes = Buffer.isBuffer(source) ? source : Buffer.from(source);
    if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) return;
    const temp = file + '.' + process.pid + '.tmp';
    try { fs.writeFileSync(temp,bytes); fs.renameSync(temp,file); }
    finally { fs.rmSync(temp,{force:true}); }
}
function resizeAtlasMeta(output, bytes) {
    const file = output + '.meta', meta = read(file);
    const frame = Object.values(meta.subMetas).find(sub => sub.importer === 'sprite-frame').userData;
    if (bytes.toString('ascii', 12, 16) !== 'IHDR' || frame.trimType !== 'none') throw Error(`Expected an untrimmed atlas: ${output}`);
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (width === frame.width && height === frame.height && width === frame.rawWidth && height === frame.rawHeight) return;
    const x = width / 2, y = height / 2;
    Object.assign(frame, {width, height, rawWidth: width, rawHeight: height});
    Object.assign(frame.vertices, {
        rawPosition: [-x, -y, 0, x, -y, 0, -x, y, 0, x, y, 0],
        uv: [0, height, width, height, 0, 0, width, 0], minPos: [-x, -y, 0], maxPos: [x, y, 0],
    });
    publishFile(file, JSON.stringify(meta, null, 2) + '\n');
}
function publish() {
    const output = path.join(root, 'assets/resources/gameplay/v1'); fs.mkdirSync(output, { recursive: true });
    const worldAtlas = path.join(root, 'assets/maps/world_r01_streamed/overworld_fc.png');
    if (crypto.createHash('sha256').update(fs.readFileSync(worldAtlas)).digest('hex') !== outpostTiles.baseSha256)
        throw new Error('World atlas changed. Run python tools/world/build_chapter_outposts.py from the project root.');
    const content = build();
    publishChapterTables(content.maps, publishFile);
    const publishedContent = buildPublishedContent(content);
    publishFile(path.join(output, 'region01.json'), JSON.stringify(publishedContent));
    const worldChunks = buildWorldChunks(content, read(path.join(worldDir, 'world-manifest.json')));
    const chunkDir = path.join(output, 'world-chunks');
    fs.mkdirSync(chunkDir, { recursive: true });
    publishFile(chunkDir + '.meta', stableDirectoryMeta(stableUuid('assets/resources/gameplay/v1/world-chunks')));
    publishFile(path.join(output, 'world-chunks.json'), JSON.stringify(worldChunks.manifest));
    const chunkFiles = new Set(Object.values(worldChunks.manifest.chunks).map(resource => path.basename(resource) + '.json'));
    for (const name of fs.readdirSync(chunkDir)) {
        if (/^chunk_-?\d+_-?\d+\.json(?:\.meta)?$/.test(name) &&
            !chunkFiles.has(name.replace(/\.meta$/, ''))) fs.rmSync(path.join(chunkDir, name), { force: true });
    }
    for (const [key, chunk] of Object.entries(worldChunks.chunks)) {
        const resource = worldChunks.manifest.chunks[key];
        const file = path.join(output, resource + '.json');
        publishFile(file, JSON.stringify(chunk));
        publishFile(file + '.meta', stableJsonMeta(stableUuid('assets/resources/gameplay/v1/' + resource + '.json')));
    }
    const files = {
        'world-atlas.png': outpostAtlas,
        'town-atlas.png': 'client/assets/maps/r01_fc/wasteland_r01_field.png',
        'interior-atlas.png': 'client/assets/maps/r01_interiors/interior_field.png',
        'hero-atlas.png': 'art/characters/hero_r01/animation_v02/hero-r01-atlas.png',
        'hero-animations.json': 'art/characters/hero_r01/animation_v02/hero-r01.animations.json',
        'tank-map-atlas.png': 'art/region01_design/animations/tank_guitu_hd_v03/runtime-map-atlas.png',
        'tank-battle-atlas.png': 'art/region01_design/animations/tank_guitu_hd_v03/runtime-battle-atlas.png',
        'tank-animations.json': 'art/region01_design/animations/tank_guitu_hd_v03/runtime-tank-animations.json',
        'monsters-atlas.png': 'art/region01_design/animations/monsters_r01_v02/monsters-r01-v02-atlas.png',
        'monsters-animations.json': 'art/region01_design/animations/monsters_r01_v02/monsters-r01-v02-metadata.json',
        'battle-backgrounds.png': 'art/battle_r01_v01/battle-backgrounds.png',
        'battle-data.json': 'art/battle_r01_v01/battle-data.json',
        'battle-effects.png': 'art/fc_combat/effects/fc-effects-atlas.png',
        'battle-encounter.mp3': 'art/fc_combat/audio/encounter.mp3',
        'battle-cannon-original.wav': 'art/fc_combat/audio/cannon-fire-original.wav',
        'battle-cannon-impact-original.wav': 'art/fc_combat/audio/cannon-impact-original.wav',
    };
    for (const name of ['shot', 'enemy', 'impact', 'guard', 'heal', 'escape', 'victory', 'defeat'])
        files[`battle-${name}.wav`] = `art/battle_r01_v01/battle-${name}.wav`;
    for (const [dest, src] of Object.entries(files)) {
        const file = path.join(output, dest), bytes = fs.readFileSync(path.join(project, src));
        if (['world-atlas.png', 'town-atlas.png', 'interior-atlas.png', 'tank-map-atlas.png', 'tank-battle-atlas.png'].includes(dest))
            resizeAtlasMeta(file, bytes);
        publishFile(file, bytes);
    }
    publishFile(path.join(output, 'source-manifest.json'), JSON.stringify({ version: content.version,
        world: content.maps.r01_world.contentVersion, chunks: Object.keys(worldChunks.chunks).length,
        chunkManifest: { file: 'world-chunks.json', sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(output, 'world-chunks.json'))).digest('hex') },
        atlases: { world: 'World_R01.chapter-outposts-atlas', town: 'wasteland_r01_field', interior: 'interior_field' },
        interiors: interiorFiles.map(file => {
            const source = 'client/assets/maps/r01_interiors/' + file;
            return { source, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(project, source))).digest('hex') };
        }),
        recruitment: recruitmentSources.map(file => ({ source: `client/${file}`,
            sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') })),
        systemSites: { source: `client/${systemSites}`, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, systemSites))).digest('hex') },
        assets: Object.entries(files).map(([file, source]) => ({ file, source,
            sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(output, file))).digest('hex') })) }, null, 2));
    console.log(`Chapter one: ${Object.keys(content.maps).length} maps, ${Object.keys(worldChunks.chunks).length} overworld chunks, ${content.maps.r01_world.width}x${content.maps.r01_world.height} overworld.`);
}
if (require.main === module) {
    if (process.argv.includes('--chapter-only')) publishChapterTables(build().maps, publishFile, process.argv.includes('--check'));
    else publish();
}
module.exports = { build, publish };
