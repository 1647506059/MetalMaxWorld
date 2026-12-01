/* Compile authored source data into one first-playable content asset. No source map is changed. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), project = path.dirname(root);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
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
    town.objects.find(o => o.id === 'facility.r01.father').text = '父亲：平安回来就好。车和补给都给你准备好了。';
    const townView = read(path.join(townDir, 'r01_town.view.json'));
    const tileset = read(path.join(dir, 'overworld_fc.tsj'));
    return { version: 'r01.playable.1', maps: { r01_world: world, r01_town: town },
        views: { r01_world: { ...bounds, originX: bounds.x, originY: bounds.y, atlas: 'world', firstGid: 2049, layers },
            r01_town: { width: town.width, height: town.height, originX: 0, originY: 0,
                atlas: 'town', firstGid: 1, layers: townView.layers } },
        waterAnimations: tileset.tiles.filter(t => t.animation).map(t => ({ localId: t.id,
            frames: t.animation.map(f => ({ localId: f.tileid, durationMs: f.duration })) })),
    };
}
function publish() {
    const output = path.join(root, 'assets/resources/gameplay/v1'); fs.mkdirSync(output, { recursive: true });
    const content = build();
    fs.writeFileSync(path.join(output, 'region01.json'), JSON.stringify(content));
    const files = {
        'world-atlas.png': 'client/assets/maps/world_r01_streamed/overworld_fc.png',
        'town-atlas.png': 'client/assets/maps/r01_fc/wasteland_r01.png',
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
    for (const [dest, src] of Object.entries(files)) fs.copyFileSync(path.join(project, src), path.join(output, dest));
    fs.writeFileSync(path.join(output, 'source-manifest.json'), JSON.stringify({ version: content.version,
        world: content.maps.r01_world.contentVersion, chunks: 90, atlases: { world: 'overworld_fc', town: 'wasteland_r01' },
        assets: Object.entries(files).map(([file, source]) => ({ file, source,
            sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(output, file))).digest('hex') })) }, null, 2));
    console.log(`First playable content: 90 chunks, ${content.maps.r01_world.width}x${content.maps.r01_world.height}, latest world/tank/hero, separate town.`);
}
if (require.main === module) publish();
module.exports = { build, publish };
