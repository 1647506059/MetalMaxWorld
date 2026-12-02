/* Compile authored source data into one first-playable content asset. No source map is changed. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), project = path.dirname(root);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const interiorFiles = ['Laboratory.tmj', 'AssemblyFloor.tmj'];
function readInterior(file, contentVersion) {
    const source = read(path.join(root, 'assets/maps/r01_interiors', file));
    const properties = object => Object.fromEntries(object.properties.map(p => [p.name, p.value]));
    const layers = source.layers.filter(l => l.type === 'tilelayer');
    const { mapId, title } = properties(source);
    const tile = source.tilewidth;
    const map = { id: mapId, sceneKey: 'Town_RustRiver', title, width: source.width, height: source.height,
        tileSize: tile, vehicleFootprint: 2, contentVersion, spawns: {}, portals: [], gates: [], concealedAreas: [], objects: [], encounterZones: [],
        walk: layers.find(l => l.name === 'Walk').data, drive: layers.find(l => l.name === 'Drive').data };
    for (const o of source.layers.find(l => l.name === 'Events').objects) {
        const fields = properties(o);
        const point = { x: o.x / tile, y: o.y / tile };
        const bounds = { ...point, width: o.width / tile, height: o.height / tile };
        if (o.type === 'spawn') map.spawns[o.name] = { ...point, facing: fields.facing };
        else if (o.type === 'portal') map.portals.push({ ...point, id: o.name, ...fields });
        else if (o.type === 'gate') map.gates.push({ ...bounds, ...fields });
        else if (o.type === 'concealed') map.concealedAreas.push({ ...bounds, ...fields });
        else {
            if (fields.grantItems) fields.grantItems = fields.grantItems.split(',');
            map.objects.push({ id: o.name, kind: o.type, ...bounds, ...fields });
        }
    }
    const view = { width: map.width, height: map.height, originX: 0, originY: 0, atlas: 'interior', firstGid: 1,
        layers: layers.filter(l => l.visible).map(l => ({ name: l.name, data: l.data })) };
    return { map, view };
}
function build() {
    const dir = path.join(root, 'assets/maps/world_r01_streamed');
    const manifest = read(path.join(dir, 'world-manifest.json'));
    const bounds = manifest.authoredBounds, n = bounds.width * bounds.height;
    const layers = ['Ground', 'Roads', 'Structures', 'Decor', 'Occlusion'].map(name => ({ name, data: Array(n).fill(0) }));
    const walk = Array(n).fill(0), drive = Array(n).fill(0);
    for (const entry of manifest.chunks) {
        const bytes = fs.readFileSync(path.join(dir, entry.file));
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
        height: bounds.height, tileSize: 32, originX: bounds.x, originY: bounds.y,
        vehicleFootprint: 2, contentVersion: manifest.version + '.playable.1', walk, drive,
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
    town.vehicleFootprint = 2;
    town.objects.find(o => o.id === 'facility.r01.father').text = '父亲：平安回来就好。坐下让我看看你的伤。';
    const townView = read(path.join(townDir, 'r01_town.view.json'));
    const tileset = read(path.join(dir, 'overworld_fc.tsj'));
    const interiors = interiorFiles.map(file => readInterior(file, world.contentVersion));
    const rustRiverGate = world.portals.find(p => p.targetMapId === 'r01_town');
    rustRiverGate.trigger = { x:66, y:50, width:4, height:1 };
    world.portals.push({ id: 'portal.r01.revisit_factory', x: 30, y: 32, trigger:{ x:30, y:32, width:3, height:1 }, targetMapId: 'r01_factory',
        targetSpawnId: 'from_surface', returnSpawnId: 'from_factory', requiresFlag: 'R01_SURFACE' });
    const field = require('./first-chapter-field.cjs').addFieldSites(world, manifest, town, townView);
    return { version: 'r01.chapter.1', maps: { r01_world: world, r01_town: town, ...field.maps,
            ...Object.fromEntries(interiors.map(({ map }) => [map.id, map])) },
        views: { ...field.views, ...Object.fromEntries(interiors.map(({ map, view }) => [map.id, view])),
            r01_world: { ...bounds, originX: bounds.x, originY: bounds.y, atlas: 'world', firstGid: 2049, layers },
            r01_town: { width: town.width, height: town.height, originX: 0, originY: 0,
                atlas: 'town', firstGid: 1, layers: townView.layers } },
        waterAnimations: tileset.tiles.filter(t => t.animation).map(t => ({ localId: t.id,
            frames: t.animation.map(f => ({ localId: f.tileid, durationMs: f.duration })) })),
    };
}
function publishFile(file, source) {
    const bytes = Buffer.isBuffer(source) ? source : Buffer.from(source);
    if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) return;
    const temp = file + '.' + process.pid + '.tmp';
    try { fs.writeFileSync(temp,bytes); fs.renameSync(temp,file); }
    finally { fs.rmSync(temp,{force:true}); }
}
function publish() {
    const output = path.join(root, 'assets/resources/gameplay/v1'); fs.mkdirSync(output, { recursive: true });
    const content = build();
    publishFile(path.join(output, 'region01.json'), JSON.stringify(content));
    const files = {
        'world-atlas.png': 'client/assets/maps/world_r01_streamed/overworld_fc.png',
        'town-atlas.png': 'client/assets/maps/r01_fc/wasteland_r01.png',
        'interior-atlas.png': 'client/assets/maps/r01_interiors/interior.png',
        'hero-atlas.png': 'art/characters/hero_r01/animation_v02/hero-r01-atlas.png',
        'hero-animations.json': 'art/characters/hero_r01/animation_v02/hero-r01.animations.json',
        'tank-map-atlas.png': 'art/region01_design/animations/tank_fc_original/tank-fc-original-map-atlas.png',
        'tank-battle-atlas.png': 'art/region01_design/animations/tank_fc_original/tank-fc-original-battle-atlas.png',
        'tank-animations.json': 'art/region01_design/animations/tank_fc_original/tank-fc-original.animations.json',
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
    for (const [dest, src] of Object.entries(files)) publishFile(path.join(output, dest), fs.readFileSync(path.join(project, src)));
    publishFile(path.join(output, 'source-manifest.json'), JSON.stringify({ version: content.version,
        world: content.maps.r01_world.contentVersion, chunks: 90, atlases: { world: 'overworld_fc', town: 'wasteland_r01', interior: 'chapter01_interior' },
        interiors: interiorFiles.map(file => {
            const source = 'client/assets/maps/r01_interiors/' + file;
            return { source, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(project, source))).digest('hex') };
        }),
        assets: Object.entries(files).map(([file, source]) => ({ file, source,
            sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(output, file))).digest('hex') })) }, null, 2));
    console.log(`Chapter one: ${Object.keys(content.maps).length} maps, 90 overworld chunks, ${content.maps.r01_world.width}x${content.maps.r01_world.height} overworld.`);
}
if (require.main === module) publish();
module.exports = { build, publish };
