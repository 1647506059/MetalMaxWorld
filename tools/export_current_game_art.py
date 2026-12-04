"""Collect the checked-in first-chapter art and split its atlases for review."""

import argparse
from collections import defaultdict
import csv
import hashlib
import json
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'client/assets'
RUNTIME = ASSETS / 'resources/gameplay/v1'
INTERIORS = ASSETS / 'maps/r01_interiors'
DESTINATION = ROOT / 'exports/current-game-art'
TILESETS = {
    'world': ASSETS / 'maps/world_r01_streamed/overworld_fc.tsj',
    'town': ASSETS / 'maps/r01_fc/wasteland_r01_field.tsj',
    'interior': INTERIORS / 'interior.tsj',
}


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def crop(image, rect, key):
    x, y, w, h = (rect[k] for k in ('x', 'y', 'w', 'h'))
    if min(x, y) < 0 or min(w, h) < 1 or x + w > image.width or y + h > image.height:
        raise ValueError(f'{key}: crop {rect} outside {image.size}')
    return image.crop((x, y, x + w, y + h))


class ArtExport:
    def __init__(self, folder):
        self.folder = folder
        self.sources = {}
        self.frames = {}
        self.runtime_sources = {entry['file']: entry for entry in read(RUNTIME / 'source-manifest.json')['assets']}

    def copy(self, source, target, authored_source=None):
        destination = self.folder / target
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, destination)
        info = {'path': source.relative_to(ROOT).as_posix(), 'sha256': sha256(source)}
        if authored_source:
            info['authoredSource'] = authored_source
        self.sources[destination.relative_to(self.folder).as_posix()] = info
        return destination

    def runtime(self, name, target):
        entry = self.runtime_sources[name]
        authored = entry['source']
        if sha256(RUNTIME / name) != entry['sha256'] or sha256(ROOT / authored) != entry['sha256']:
            raise ValueError(f'Source manifest does not match {name}')
        return self.copy(RUNTIME / name, target, authored)

    def split(self, atlas, frames):
        with Image.open(atlas) as image:
            for name, rect, destination in frames:
                file = atlas.parent / destination
                file.parent.mkdir(parents=True, exist_ok=True)
                crop(image, rect, name).save(file)
                self.frames[file.relative_to(self.folder).as_posix()] = {
                    'id': name, 'atlas': atlas.relative_to(self.folder).as_posix(), 'rect': rect,
                }


def tile_usage(content, atlas):
    usage = defaultdict(dict)
    views = {key: view for key, view in content['views'].items() if view['atlas'] == atlas}
    first_gids = {view['firstGid'] for view in views.values()}
    if len(first_gids) != 1:
        raise ValueError(f'{atlas}: expected a common firstGid')
    first_gid = first_gids.pop()
    for map_id, view in views.items():
        map_data = content['maps'][map_id]
        size = view['width'] * view['height']
        walk, drive = map_data['walk'], map_data['drive']
        if len(walk) != size or len(drive) != size:
            raise ValueError(f'{map_id}: traversal masks have different dimensions')
        for layer in view['layers']:
            if len(layer['data']) != size:
                raise ValueError(f"{map_id}: {layer['name']} layer has different dimensions")
            for cell, gid in enumerate(layer['data']):
                if gid:
                    by_layer = usage[gid - first_gid].setdefault(map_id, {})
                    stats = by_layer.setdefault(layer['name'], dict(cells=0, walkMask1=0, driveMask1=0))
                    stats['cells'] += 1
                    stats['walkMask1'] += walk[cell] == 1
                    stats['driveMask1'] += drive[cell] == 1
    return first_gid, views, usage


def tile_review(folder, records):
    visible = [tile for tile in records if tile['category'] != 'unused']
    columns, width, height = 12, 72, 86
    sheet = Image.new('RGB', (columns * width, 28 + ((len(visible) + columns - 1) // columns) * height), '#222d29')
    draw = ImageDraw.Draw(sheet)
    draw.text((8, 8), f'{folder.name}  |  {len(visible)} tiles  |  labels: local ID / GID', fill='#e9e2cd')
    for i, tile in enumerate(visible):
        x, y = i % columns * width + 4, i // columns * height + 28
        draw.rectangle((x, y, x + 63, y + 63), fill='#535853')
        with Image.open(folder / tile['png']) as source:
            image = source.convert('RGBA').resize((64, 64), Image.Resampling.NEAREST)
        sheet.paste(image, (x, y), image)
        draw.text((x, y + 66), f"{tile['localId']} / {tile['gid']}", fill='#e9e2cd')
    sheet.save(folder / 'tile-review.png')


def tile_category(placements, animated):
    layers = {layer for map_layers in placements.values() for layer in map_layers}
    if len(layers) == 1:
        return layers.pop().lower()
    if layers:
        return 'multiple-layers'
    return 'water-animation' if animated else 'unused'


def export_tiles(export, content, name, tileset):
    folder = f'maps/{name}'
    atlas = export.runtime(f'{name}-atlas.png', f'{folder}/{name}-atlas.png')
    spec = read(tileset)
    by_id = {tile['id']: tile for tile in spec['tiles']}
    count = spec['tilecount']
    first_gid, views, usage = tile_usage(content, name)
    animations = {}
    outpost_sources = {}
    if name == 'world':
        outposts = read(ROOT / 'client/tools/chapter-outpost-tiles.json')
        count = outposts['tileCount']
        outpost_sources = outposts['originalTiles']
        animations = {item['localId']: item['frames'] for item in content['waterAnimations']}
    water_frames = {frame['localId'] for key in usage for frame in animations.get(key, [])}
    if not (usage.keys() | water_frames) <= set(range(count)):
        raise ValueError(f'{name}: runtime uses undeclared tile IDs')

    margin, gap, columns = (spec[key] for key in ('margin', 'spacing', 'columns'))
    width, height = spec['tilewidth'], spec['tileheight']
    records = []
    with Image.open(atlas) as image:
        atlas_size = list(image.size)
        for tile_id in range(count):
            source = by_id.get(tile_id, {})
            placement = usage.get(tile_id, {})
            category = tile_category(placement, tile_id in water_frames)
            gid = first_gid + tile_id
            label = source.get('type', f'outpost_{gid}')
            stem = re.sub(r'[^a-zA-Z0-9_.-]+', '_', label)
            png = f'tiles/{category}/{tile_id:03d}_{stem}.png'
            rect = dict(x=margin + (tile_id % columns) * (width + gap),
                        y=margin + (tile_id // columns) * (height + gap), w=width, h=height)
            target = atlas.parent / png
            target.parent.mkdir(parents=True, exist_ok=True)
            crop(image, rect, gid).save(target)
            record = dict(localId=tile_id, gid=gid, type=label, category=category, png=png, rect=rect,
                          maps=placement, properties={p['name']: p['value'] for p in source.get('properties', [])})
            if tile_id in animations:
                record['animation'] = animations[tile_id]
            if str(gid) in outpost_sources:
                record['properties']['fcSourceTile'] = outpost_sources[str(gid)]
            records.append(record)
    write(atlas.parent / 'tiles.json', {
        'atlas': atlas.name, 'atlasSize': atlas_size, 'firstGid': first_gid,
        'tileSize': [width, height], 'columns': columns, 'margin': margin, 'spacing': gap,
        'sourceTileset': tileset.relative_to(ROOT).as_posix(),
        'tilesetProperties': {p['name']: p['value'] for p in spec.get('properties', [])},
        'maps': {key: content['maps'][key]['title'] for key in views}, 'tiles': records,
    })
    tile_review(atlas.parent, records)
    return {'maps': len(views), 'slots': count, 'placed': len(usage), 'usedIncludingAnimation': len(usage.keys() | water_frames)}


def export_interior_grids(export, content):
    folder = export.folder / 'maps/interior'
    for map_id, name, source in [('r01_lab', 'laboratory', 'Laboratory.tmj'),
                                 ('r01_factory', 'assembly-floor', 'AssemblyFloor.tmj')]:
        view = content['views'][map_id]
        map_data = content['maps'][map_id]
        layers = view['layers']
        with (folder / f'{name}-grid.csv').open('w', encoding='utf-8-sig', newline='') as file:
            writer = csv.writer(file)
            writer.writerow(['x', 'y', 'walk', 'drive', *(layer['name'] + ' GID' for layer in layers)])
            for i, (walk, drive) in enumerate(zip(map_data['walk'], map_data['drive'])):
                writer.writerow([i % view['width'] + view['originX'], i // view['width'] + view['originY'],
                                 walk, drive, *(layer['data'][i] for layer in layers)])
        export.copy(INTERIORS / source, f'maps/interior/tiled/{source}')
    for name in ('interior.tsj', 'interior.png'):
        export.copy(INTERIORS / name, f'maps/interior/tiled/{name}')


def export_sprites(export):
    hero = read(export.runtime('hero-animations.json', 'characters/hero/hero-animations.json'))
    hero_atlas = export.runtime('hero-atlas.png', f"characters/hero/{hero['meta']['image']}")
    hero_source = ROOT / export.runtime_sources['hero-atlas.png']['source']
    hero_native = export.copy(hero_source.with_name(hero['meta']['nativeImage']), f"characters/hero/{hero['meta']['nativeImage']}")
    design_reference = (hero_source.parent / hero['meta']['designReference']).resolve()
    export.copy(design_reference, f'characters/{design_reference.name}')
    export.split(hero_atlas, ((key, frame['frame'], frame['filename']) for key, frame in hero['frames'].items()))
    export.split(hero_native, ((key, frame['nativeFrame'], frame['nativeFilename']) for key, frame in hero['frames'].items()))
    for role in ('merchant', 'guard', 'assistant'):
        for index in (0, 1):
            name = f'down.idle.{index}.png'
            source = ASSETS / f'resources/characters/animation_delivery_v02/{role}/frames/native/{name}'
            export.copy(source, f'characters/npc/{role}/{name}')

    monsters = read(export.runtime('monsters-animations.json', 'monsters/monsters-animations.json'))
    atlas = export.runtime('monsters-atlas.png', f"monsters/{monsters['atlas']}")
    monster_frames = []
    for monster in monsters['monsters']:
        for frame in monster['frames']:
            key = f"{monster['id']}/{frame['id']}"
            rect = frame['rect']
            monster_frames.append((key, dict(x=rect['x'], y=rect['y'], w=rect['width'], h=rect['height']), f'{key}.png'))
    export.split(atlas, monster_frames)

    tank = read(export.runtime('tank-animations.json', 'vehicles/guitu/tank-animations.json'))
    map_atlas = export.runtime('tank-map-atlas.png', 'vehicles/guitu/tank-map-atlas.png')
    battle_atlas = export.runtime('tank-battle-atlas.png', 'vehicles/guitu/tank-battle-atlas.png')
    export.split(map_atlas, ((key, frame['frame'], f'map-frames/{key}.png')
                             for key, frame in tank['frames'].items() if not key.startswith('battle.')))
    assembly = tank['meta']['battleAssembly']
    export.split(battle_atlas, [('chassis', assembly['chassis']['frame'], 'battle-parts/chassis.png'),
                               *((key, part['frame'], f'battle-parts/{key}.png') for key, part in assembly['parts'].items())])


def export_battle_and_interactions(export):
    battle = read(export.runtime('battle-data.json', 'battle/battle-data.json'))
    backgrounds = export.runtime('battle-backgrounds.png', 'battle/battle-backgrounds.png')
    effects = export.runtime('battle-effects.png', 'battle/battle-effects.png')
    export.split(backgrounds, ((key, backdrop['frame'], f'backgrounds/{key}.png')
                               for key, backdrop in battle['backgrounds'].items()))
    export.split(effects, ((key, rect, f'effects/{key}.png') for key, rect in battle['effects']['frames'].items()))

    interactions = ASSETS / 'resources/gameplay/interaction'
    for source in sorted(interactions.iterdir()):
        if source.suffix != '.png':
            continue
        category = 'portraits' if source.name.startswith('speaker-') else 'objects'
        export.copy(source, f'interactions/{category}/{source.name}')


def read_runtime_content():
    content = read(RUNTIME / 'region01.json')
    manifest = read(RUNTIME / 'world-chunks.json')
    world_id = manifest['worldId']
    view, map_data = content['views'][world_id], content['maps'][world_id]
    width, height, size = view['width'], view['height'], manifest['size']
    masks = {mode: [0] * (width * height) for mode in ('walk', 'drive')}
    layers = {layer['name']: [0] * (width * height) for layer in view['layers']}
    for resource in manifest['chunks'].values():
        chunk = read(RUNTIME / (resource + '.json'))
        left = chunk['originX'] - view['originX']
        top = chunk['originY'] - view['originY']
        source_layers = {layer['name']: layer['data'] for layer in chunk['layers']}
        for y in range(size):
            a, b = y * size, (top + y) * width + left
            for mode, data in masks.items():
                data[b:b + size] = chunk[mode][a:a + size]
            for name, data in layers.items():
                data[b:b + size] = source_layers[name][a:a + size]
    map_data.update(masks)
    for layer in view['layers']:
        layer['data'] = layers[layer['name']]
    return content


def publish(folder):
    export = ArtExport(folder)
    content = read_runtime_content()
    tiles = {name: export_tiles(export, content, name, tileset) for name, tileset in TILESETS.items()}
    export_interior_grids(export, content)
    export_sprites(export)
    export_battle_and_interactions(export)
    for name in ('prototype.png', 'units-placeholder.png'):
        export.copy(ASSETS / 'resources/maps' / name, f'legacy-ecs/{name}')
    provenance = TILESETS['world'].with_name('original-art-provenance.json')
    export.copy(provenance, f'sources/{provenance.name}')
    license_file = ROOT / 'art/world_r01_streamed/references/metalmax-source-LICENSE.txt'
    export.copy(license_file, 'sources/metalmax-source-LICENSE.txt')
    for name in ('MetalMaxRemake-LICENSE.txt', 'MetalMaxRe-LICENSE.txt'):
        export.copy(ROOT / 'art/fc_combat/source' / name, f'sources/battle/{name}')
    export.copy(RUNTIME / 'source-manifest.json', 'sources/runtime-source-manifest.json')
    labels = {'world': '大地图', 'town': '城镇与房间', 'interior': '研究所与装配层'}
    rows = [f"| {labels[name]} | {stats['maps']} | [瓦片索引](maps/{name}/tiles.json) | "
            f"{stats['placed']} | {stats['usedIncludingAnimation']} | {stats['slots']} |" for name, stats in tiles.items()]
    readme = (ROOT / 'tools/current-game-art-readme.md').read_text(encoding='utf-8')
    (folder / 'README.md').write_text(readme.replace('<!-- tile-counts -->', '\n'.join(rows)), encoding='utf-8')
    write(folder / 'manifest.json', {
        'contentVersion': content['version'], 'contentSource': (RUNTIME / 'region01.json').relative_to(ROOT).as_posix(),
        'contentSha256': sha256(RUNTIME / 'region01.json'), 'mapAtlases': tiles,
        'copiedFiles': export.sources, 'splitFrames': export.frames,
    })
    return tiles


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=DESTINATION, help='Destination directory to create')
    output = parser.parse_args().output.resolve()
    if output.exists():
        parser.error(f'Destination already exists: {output}')
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='.current-game-art-', dir=output.parent) as staging:
        package = Path(staging) / 'package'
        print(json.dumps(publish(package)))
        package.rename(output)
