"""Compose the chapter-one field icons from the existing FC pixel data."""

from __future__ import annotations

import argparse
from collections import deque
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
WORLD = ROOT / 'client/assets/maps/world_r01_streamed'
TOWN = ROOT / 'client/assets/maps/r01_fc/wasteland_r01_field.png'
ATLAS = ROOT / 'art/world_r01_streamed/World_R01.chapter-outposts-atlas.png'
PATCH = ROOT / 'client/tools/chapter-outpost-tiles.json'
ORIGINAL_PIXELS = ROOT / 'art/world_r01_streamed/references/metal-max-pixels.json'
FIRST_GID = 2049
NATIVE = 16
STRIDE = 34


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def native_cell(image, index):
    row, col = divmod(index, 16)
    x, y = col * STRIDE + 1, row * STRIDE + 1
    return image.crop((x, y, x + 32, y + 32)).resize((NATIVE, NATIVE), Image.Resampling.NEAREST)


def pad_cell(native):
    tile = native.resize((32, 32), Image.Resampling.NEAREST)
    padded = Image.new('RGBA', (STRIDE, STRIDE))
    padded.paste(tile, (1, 1))
    padded.paste(tile.crop((0, 0, 32, 1)), (1, 0))
    padded.paste(tile.crop((0, 31, 32, 32)), (1, 33))
    padded.paste(padded.crop((1, 0, 2, STRIDE)), (0, 0))
    padded.paste(padded.crop((32, 0, 33, STRIDE)), (33, 0))
    return padded


def transparent_ground(image, color):
    """Remove the source tile's exterior ground while keeping highlights inside the icon."""
    pixels = image.load()
    edges = deque([(x, y) for y in (0, NATIVE - 1) for x in range(NATIVE)])
    edges.extend((x, y) for x in (0, NATIVE - 1) for y in range(NATIVE))
    while edges:
        x, y = edges.popleft()
        if 0 <= x < NATIVE and 0 <= y < NATIVE and pixels[x, y] == color:
            pixels[x, y] = (0, 0, 0, 0)
            edges.extend(((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)))
    return image


def fit_fragment(image, bounds, size, at):
    canvas = Image.new('RGBA', (NATIVE, NATIVE))
    canvas.paste(image.crop(bounds).resize(size, Image.Resampling.NEAREST), at)
    return canvas


class TileKit:
    def __init__(self):
        self.world = Image.open(WORLD / 'overworld_fc.png').convert('RGBA')
        world_tiles = read_json(WORLD / 'overworld_fc.tsj')
        self.count = world_tiles['tilecount']
        self.ids = {tile['type']: FIRST_GID + tile['id'] for tile in world_tiles['tiles']}
        self.added = []
        self.source = read_json(ORIGINAL_PIXELS)
        self.originals = {}

    def add(self, name, tile):
        self.ids[name] = FIRST_GID + self.count + len(self.added)
        self.added.append(pad_cell(tile))

    def original(self, tile_id):
        """Append the supplied FC tile once, with its original pixels and palette."""
        if tile_id not in self.originals:
            tile = Image.new('RGBA', (NATIVE, NATIVE))
            colors = self.source['palette']
            tile.putdata([((colors[index] >> 16) & 255, (colors[index] >> 8) & 255,
                           colors[index] & 255, 255) for index in self.source['tiles'][tile_id]])
            name = f'original_{tile_id}'
            self.add(name, tile)
            self.originals[tile_id] = self.ids[name]
        return self.originals[tile_id]

    def add_native_fragments(self):
        sand = (254, 209, 142, 255)
        grass = (121, 202, 16, 255)
        horizontal = transparent_ground(native_cell(self.world, self.ids['fence_h'] - FIRST_GID), grass)
        vertical = transparent_ground(native_cell(self.world, self.ids['fence_v'] - FIRST_GID), sand)
        self.add('camp_edge_south', fit_fragment(horizontal, (0, 4, 16, 15), (12, 5), (2, 10)))
        self.add('camp_edge_east', fit_fragment(vertical, (8, 1, 16, 16), (4, 16), (10, 0)))
        self.add('camp_post', fit_fragment(horizontal, (6, 4, 10, 15), (4, 5), (6, 2)))
        debris = transparent_ground(native_cell(self.world, self.ids['rocks'] - FIRST_GID), sand)
        self.add('cache_debris', debris)

    def add_parking(self):
        # Crop and mirror the existing parking stencil at its original pixel size.
        with Image.open(TOWN) as town:
            parking = native_cell(town.convert('RGBA'), 63)
        backing = Image.new('RGBA', parking.size, '#8b592d')
        backing.putalpha(parking.getchannel('A').filter(ImageFilter.MaxFilter(3)))
        corner = Image.alpha_composite(backing, parking)
        other_side = corner.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        self.add('park_nw', corner)
        self.add('park_ne', other_side)
        self.add('park_sw', corner.transpose(Image.Transpose.FLIP_TOP_BOTTOM))
        self.add('park_se', other_side.transpose(Image.Transpose.FLIP_TOP_BOTTOM))

    def atlas(self):
        rows = (self.count + len(self.added) + 15) // 16
        atlas = Image.new('RGBA', (self.world.width, rows * STRIDE))
        atlas.paste(self.world, (0, 0))
        for index, tile in enumerate(self.added, self.count):
            row, col = divmod(index, 16)
            atlas.paste(tile, (col * STRIDE, row * STRIDE))
        return atlas


class Site:
    def __init__(self, source, chunks, kit):
        self.source, self.chunks, self.kit = source, chunks, kit
        self.x, self.y = source['x'], source['y']
        self.tiles = {}

    def cell(self, dx, dy):
        x, y = self.x + dx, self.y + dy
        chunk = self.chunks[x // 32, y // 32]
        i = (y % 32) * 32 + x % 32
        return chunk['walk'][i], chunk['drive'][i], chunk['structures'][i]

    def place(self, x, y, gid, structure=True):
        walk, _, original = self.cell(x, y)
        if structure and (walk or not original):
            raise ValueError(f'{self.source["id"]}: structure on a tile without an original obstacle ({x},{y})')
        self.tiles[x, y] = (gid, structure)

    def tile(self, x, y, name, structure=True):
        self.place(x, y, self.kit.ids[name], structure)

    def retain(self, *cells):
        for x, y in cells:
            self.place(x, y, self.cell(x, y)[2])

    def replace_stamp(self, x, y, gid, solid):
        walk, _, original = self.cell(x, y)
        if not original or walk != int(not solid):
            raise ValueError(f'{self.source["id"]}: gate stamp does not match its collision at ({x},{y})')
        self.tiles[x, y] = (gid, True)

    def rectangle(self, x, y, width, height):
        self.retain(*((x + dx, y + dy) for dy in range(height) for dx in range(width)))

    def parking(self):
        x = self.source['parkingX'] - self.x
        y = self.source['parkingY'] - self.y
        for dx, dy, corner in [(0, 0, 'nw'), (1, 0, 'ne'), (0, 1, 'sw'), (1, 1, 'se')]:
            if not self.cell(x + dx, y + dy)[1]:
                raise ValueError(f'{self.source["id"]}: parking tile is no longer drivable')
            self.tile(x + dx, y + dy, f'park_{corner}', structure=False)

    def export(self):
        return [[x, y, gid, structure] for (x, y), (gid, structure) in sorted(
            self.tiles.items(), key=lambda item: (item[0][1], item[0][0]))]


# Keep existing blocking terrain as an edge around each icon. All coordinates
# are relative to the position in the authored world manifest.
STATION_ICONS = {
    'station_pine_lodge': (
        (2, 2, 'stationpart_110'), (2, 3, 'stationpart_611'),
        (2, 0, 'tree_0'), (4, 1, 'tree_0'), (4, 2, 'tree_1'), (3, 3, 'tree_1'), (4, 3, 'tree_0'),
    ),
    'station_ridge_hut': (
        (3, 1, 'stationpart_110'), (3, 2, 'stationpart_611'),
        (1, 0, 'mountain_single_sand'), (2, 2, 'stationpart_46'),
    ),
    'station_timber_camp': (
        (3, 0, 'stationpart_110'), (3, 1, 'stationpart_611'),
        (1, 0, 'tree_0'), (4, 0, 'stationpart_239'), (4, 1, 'stationpart_46'),
    ),
    'station_forest_workshop': (
        (3, 0, 'stationpart_298'), (3, 1, 'stationpart_645'),
        (1, 0, 'tree_1'), (1, 1, 'tree_0'), (3, 2, 'stationpart_46'), (4, 2, 'stationpart_239'),
    ),
    'station_desert_canopy': (
        (1, 0, 'stationpart_261'), (3, 1, 'stationpart_174'), (2, 2, 'mountain_single_sand'),
    ),
    'station_oasis_courtyard': (
        (3, 2, 'stationpart_110'), (3, 3, 'stationpart_611'),
        (2, 0, 'tree_0'), (1, 2, 'stationpart_174'), (2, 3, 'tree_1'),
    ),
}

# Each town's four solid silhouette cells have their own FC components.
# The open southern row remains the entrance for every existing caravan lane.
TOWN_GATES = {
    'landmark.r01.town': ((1, -2), (1627, 245, 1658, 443), 166),
    'landmark.r01.expansion.town_118_-53': ((0, 0), (110, 566, 611, 27), None),
    'landmark.r01.expansion.town_172_110': ((0, 0), (392, 239, 261, 174), 180),
}


def town_gate(site):
    (left, top), silhouette, paving = TOWN_GATES[site.source['id']]
    solid_tiles = dict(zip(((1, 0), (0, 1), (1, 1), (3, 1)), silhouette))
    for y in range(3):
        for x in range(4):
            tile_id = solid_tiles.get((x, y))
            solid = tile_id is not None
            if not solid and y == 2:
                tile_id = paving
            gid = 0 if tile_id is None else site.kit.original(tile_id)
            site.replace_stamp(left + x, top + y, gid, solid)


def scrapyard(site):
    # The roadside object is a clue. These are the five actual wreck cells inside the fence.
    wrecks = [(61, 29), (67, 29), (70, 31), (61, 33), (67, 34)]
    site.retain(*((x - site.x, y - site.y) for x, y in wrecks))


def caravan(site):
    # The original tent and old blocked boundary frame the empty pedestrian lane.
    site.rectangle(2, 0, 3, 2)
    site.tile(0, 2, 'camp_post')
    for y in (2, 3):
        site.tile(7, y, 'camp_edge_east')
    for x in (1, 3, 5, 7):
        site.tile(x, 5, 'camp_edge_south')
    site.parking()


def lumberyard(site):
    site.rectangle(3, 2, 2, 2)
    site.tile(0, 0, 'tree_0')
    site.tile(2, 0, 'tree_1')
    site.tile(0, 2, 'stationpart_239')
    site.tile(1, 2, 'stationpart_46')
    site.parking()


def factory_entrance(site):
    # Direct FC industrial panels and a stock metal apron across the return lanes.
    for x, y, tile_id in [(1, 0, 1626), (2, 0, 1627), (1, 1, 1647), (2, 1, 1658)]:
        site.place(x, y, site.kit.original(tile_id))
    for x in (2, 3, 4):
        if not site.cell(x, 2)[1]:
            raise ValueError('Factory apron crossed a blocked return lane')
        site.place(x, 2, site.kit.original(230), structure=False)


def compose(site):
    source = site.source
    name = source.get('visualTemplate', source['id'].split('.')[-1])
    if source['id'] == 'landmark.r01.factory':
        factory_entrance(site)
    elif source['id'] in TOWN_GATES:
        town_gate(site)
    elif name in STATION_ICONS:
        for x, y, tile in STATION_ICONS[name]:
            site.tile(x, y, tile)
        if name == 'station_pine_lodge':
            site.place(1, 1, 0, structure=False)
    elif name in ('factory', 'station_road_garage'):
        site.rectangle(1, 0, 2, 2)
    elif name in ('village', 'south_village'):
        site.retain((0, 0), (2, 0))
    elif name == 'ruin':
        site.rectangle(0, 0, 2, 2)
    elif name == 'abandoned_hamlet':
        site.rectangle(1, -1, 2, 2)
    elif name == 'lumberyard':
        lumberyard(site)
    elif name == 'merchant_camp':
        caravan(site)
    elif name == 'scrapyard':
        scrapyard(site)
    elif name == 'foot_cache':
        # The native debris marks the small cache without claiming a blocked tile.
        site.tile(1, 0, 'cache_debris', structure=False)
    else:
        raise ValueError(f'No art for {source["id"]}')


def authored_chunk(record):
    chunk = read_json(WORLD / record['file'])
    chunk['structures'] = next(layer['data'] for layer in chunk['layers'] if layer['name'] == 'Structures')
    return chunk


def build():
    manifest = read_json(WORLD / 'world-manifest.json')
    chunks = {(r['chunkX'], r['chunkY']): authored_chunk(r) for r in manifest['chunks']}
    kit = TileKit()
    kit.add_parking()
    kit.add_native_fragments()
    sites = {}
    for source in manifest['objectIndex']:
        if (source['kind'] in ('waystation', 'lumberyard', 'merchantCamp')
                or source.get('visualTemplate') in ('factory', 'ruin', 'village')
                or source['id'] == 'landmark.r01.factory'
                or source['id'] in TOWN_GATES
                or source['id'].split('.')[-1] in ('abandoned_hamlet', 'south_village', 'foot_cache', 'scrapyard')):
            site = Site(source, chunks, kit)
            compose(site)
            sites[source['id']] = site.export()
    patch = {
        'baseSha256': hashlib.sha256((WORLD / 'overworld_fc.png').read_bytes()).hexdigest(),
        'tileCount': kit.count + len(kit.added),
        'originalTiles': {str(gid): tile_id for tile_id, gid in kit.originals.items()},
        'sites': sites,
    }
    return kit.atlas(), patch


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify the saved atlas and placements.')
    args = parser.parse_args()
    atlas, patch = build()
    if args.check:
        with Image.open(ATLAS) as current:
            if current.size != atlas.size or current.convert('RGBA').tobytes() != atlas.tobytes() or read_json(PATCH) != patch:
                parser.error('The outpost atlas or the placement data is stale.')
    else:
        atlas.save(ATLAS, optimize=True)
        lines = [f'  {json.dumps(key)}: {json.dumps(value)},' for key, value in patch.items() if key != 'sites']
        entries = ',\n'.join(f'    {json.dumps(key)}: {json.dumps(value, separators=(",", ":"))}'
                             for key, value in patch['sites'].items())
        PATCH.write_text('{\n' + '\n'.join(lines) + '\n  "sites": {\n' + entries + '\n  }\n}\n', encoding='utf-8')
    print(f'{len(patch["sites"])} outposts, {patch["tileCount"]} total tiles, {atlas.width} × {atlas.height}')


if __name__ == '__main__':
    main()
