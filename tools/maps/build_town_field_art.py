"""Pack the supplied FC tiles for Chapter One while keeping legacy atlas GIDs."""

import argparse
import json
import random
import xml.etree.ElementTree as ET
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw

from town_field_source import source_tiles
from town_wall_profiles import DEPTH as WALL_DEPTH, wall_piece


ROOT = Path(__file__).resolve().parents[2]
MAPS = ROOT / 'client/assets/maps/r01_fc'
SOURCE = MAPS / 'wasteland_r01.png'
OUTPUT = MAPS / 'wasteland_r01_field.png'
ORIGINAL_RASTER = ROOT / 'art/world_r01_streamed/references/original-tile-contact.png'
NATIVE = 16
SCALE = 2
TILE = NATIVE * SCALE
STRIDE = TILE + 2

TRANSPARENT = (0, 0, 0, 0)
INK = (32, 27, 15, 255)
SAND = (254, 209, 142, 255)
SAND_GRAIN = (254, 147, 8, 255)
GRASS = (121, 202, 16, 255)
GRASS_GRAIN = (45, 115, 0, 255)
WATER = (21, 60, 254, 255)
WAVE = (94, 137, 254, 255)
FOAM = (255, 255, 255, 255)
CLAY = (170, 68, 0, 255)
WHEAT = (255, 227, 171, 255)
PINE_DARK = (31, 67, 13, 255)
PINE_LIGHT = (94, 160, 12, 255)

# Legacy details keep their authored silhouettes and adopt the field's earth and material colors.
PROPS = {
    (16, 16, 24, 255): INK,
    (64, 64, 80, 255): (81, 67, 42, 255),
    (128, 128, 136, 255): (144, 119, 69, 255),
    (188, 188, 188, 255): (207, 178, 115, 255),
    (248, 216, 120, 255): WHEAT,
    (232, 184, 88, 255): (233, 164, 69, 255),
    (216, 144, 56, 255): SAND_GRAIN,
    (136, 80, 32, 255): (137, 74, 23, 255),
    (184, 48, 24, 255): CLAY,
    (240, 88, 24, 255): (233, 121, 27, 255),
    (64, 168, 0, 255): GRASS,
    (0, 80, 0, 255): GRASS_GRAIN,
    (0, 112, 184, 255): (48, 110, 151, 255),
    (0, 80, 248, 255): WATER,
    (112, 216, 248, 255): WAVE,
    (252, 252, 240, 255): FOAM,
}

# Roof color planes and trim. Service types use their own doors and facade signs.
BUILDINGS = {
    'factory': ((160, 139, 87, 255), (111, 87, 47, 255), (203, 174, 112, 255), 'garage'),
    'equipment': ((219, 132, 44, 255), (154, 76, 22, 255), (245, 172, 62, 255), 'window'),
    'tools': ((222, 129, 32, 255), (162, 73, 16, 255), (255, 172, 51, 255), 'shop'),
    'guild': ((194, 128, 55, 255), (125, 74, 27, 255), (237, 171, 75, 255), 'guild'),
    'father': ((193, 108, 34, 255), (129, 60, 20, 255), (236, 155, 49, 255), 'garage'),
    'vehicle': ((174, 139, 61, 255), (113, 87, 32, 255), (216, 177, 77, 255), 'garage'),
    'house': ((172, 107, 39, 255), (113, 62, 19, 255), (229, 155, 63, 255), 'house'),
}


def ground(variant, base, detail):
    image = Image.new('RGBA', (NATIVE, NATIVE), base)
    draw = ImageDraw.Draw(image)
    rng = random.Random(f'ground:{variant}')
    # One grain per small staggered patch gives the native field's fine-grained terrain rhythm.
    for y in range(1, NATIVE, 3):
        for x in range(1, NATIVE, 4):
            draw.point(((x + rng.randrange(3)) % NATIVE, (y + rng.randrange(3)) % NATIVE), fill=detail)
    return image


def terrain_edges(image, mask, rim, shore=False):
    draw = ImageDraw.Draw(image)
    for bit, side in ((1, 'top'), (2, 'right'), (4, 'bottom'), (8, 'left')):
        if not mask & bit:
            continue
        for n in range(NATIVE):
            edge = int((n + 2 * bit) % 7 in (1, 2))
            for depth in range(edge + (2 if shore else 1)):
                point = {
                    'top': (n, depth), 'right': (NATIVE - 1 - depth, n),
                    'bottom': (n, NATIVE - 1 - depth), 'left': (depth, n),
                }[side]
                color = FOAM if shore and depth == edge + 1 else rim
                draw.point(point, fill=color)
    return image


def water(variant):
    image = Image.new('RGBA', (NATIVE, NATIVE), WATER)
    draw = ImageDraw.Draw(image)
    for y in range(-1, NATIVE, 4):
        for x in range(-4, NATIVE, 7):
            start = x + (y % 3) + variant
            draw.line((start, y + 1, start + 2, y + 1), fill=WAVE)
            draw.line((start + 2, y + 2, start + 6, y + 2), fill=WAVE)
            draw.point((start + 6, y + 3), fill=WAVE)
    return image


def pine_detail(tall):
    image = Image.new('RGBA', (NATIVE, NATIVE), TRANSPARENT)
    draw = ImageDraw.Draw(image)
    if tall:
        draw.rectangle((7, 10, 9, 15), fill=INK)
        draw.line((8, 12, 8, 15), fill=CLAY)
        draw.polygon(((8, 0), (12, 6), (11, 6), (15, 11), (12, 11), (13, 13),
                      (3, 13), (4, 11), (1, 11), (5, 6), (4, 6)), fill=PINE_DARK)
        draw.polygon(((8, 2), (8, 5), (10, 8), (8, 8), (11, 11), (3, 11)), fill=PINE_LIGHT)
        draw.point((7, 7), fill=GRASS)
    else:
        draw.polygon(((1, 13), (3, 10), (6, 10), (8, 6), (10, 9), (12, 8), (15, 12), (14, 14),
                      (3, 14)), fill=PINE_DARK)
        draw.line(((2, 13), (5, 11), (7, 12), (9, 9), (11, 11), (13, 10)), fill=PINE_LIGHT)
        draw.line((6, 13, 10, 13), fill=GRASS_GRAIN)
    return image


def building(kind, width, height):
    light, shade, highlight, entrance = BUILDINGS[kind]
    image = Image.new('RGBA', (width, height), TRANSPARENT)
    draw = ImageDraw.Draw(image)
    center = width // 2
    ridge = height // 6
    eave = height - 22
    wall = (237, 173, 79, 255) if entrance == 'garage' else WHEAT
    rng = random.Random(f'roof:{kind}')

    # The facade and door land inside the existing wall collision footprint.
    draw.rectangle((2, eave - 2, width - 3, height - 2), fill=INK)
    draw.rectangle((4, eave, width - 5, height - 4), fill=wall)
    for y in range(eave + 3, height - 4, 5):
        draw.line((5, y, width - 6, y), fill=(179, 115, 43, 255))
        for x in range(8 + (y % 2) * 5, width - 8, 10):
            draw.line((x, y + 1, x, y + 3), fill=(207, 147, 64, 255))

    roof = [(1, eave - 1), (2, ridge), (9, 3), (width - 10, 3),
            (width - 3, ridge), (width - 2, eave - 1), (width - 6, eave + 2), (5, eave + 2)]
    draw.polygon(roof, fill=INK)
    draw.polygon(((4, ridge + 1), (10, 5), (width - 11, 5), (width - 5, ridge + 1)), fill=highlight)
    draw.polygon(((4, ridge + 2), (width - 5, ridge + 2), (width - 4, eave), (3, eave)), fill=light)
    draw.polygon(((width - 19, ridge + 2), (width - 5, ridge + 2), (width - 4, eave),
                  (width - 12, eave)), fill=shade)
    for y in range(ridge + 4, eave - 1, 5):
        draw.line((4, y, width - 5, y), fill=shade)
        for x in range(6 + (y % 2) * 4, width - 5, 8):
            draw.line((x, y - 2, x, y - 1), fill=shade)
            if rng.randrange(3) != 0:
                draw.point((x + 1, y - 3), fill=highlight)
    draw.line((5, eave + 1, width - 6, eave + 1), fill=highlight)

    # Windows and vents carry the same deep outlines as field landmarks.
    for x in (10, width - 19):
        draw.rectangle((x, eave + 7, x + 8, eave + 15), fill=INK)
        draw.line((x + 2, eave + 9, x + 6, eave + 9), fill=highlight)
        draw.line((x + 4, eave + 9, x + 4, eave + 13), fill=highlight)
    vent = width - 26
    draw.rectangle((vent, ridge + 5, vent + 8, ridge + 12), fill=INK)
    draw.rectangle((vent + 1, ridge + 6, vent + 7, ridge + 8), fill=highlight)
    draw.line((vent + 2, ridge + 10, vent + 6, ridge + 10), fill=light)

    half = 14 if entrance == 'garage' else 8
    draw.rectangle((center - half, eave + 4, center + half, height - 2), fill=INK)
    draw.rectangle((center - half + 2, eave + 7, center + half - 2, height - 4), fill=shade)
    if entrance == 'garage':
        for y in range(eave + 9, height - 4, 3):
            draw.line((center - half + 2, y, center + half - 2, y), fill=light)
    else:
        draw.rectangle((center - 4, eave + 8, center + 4, eave + 13), fill=INK)
        draw.point((center + 4, height - 6), fill=highlight)
    draw.line((center - half, height - 3, center + half, height - 3), fill=highlight)

    if entrance != 'house':
        sign_y = eave - 10
        draw.rectangle((center - 8, sign_y, center + 8, sign_y + 7), fill=INK)
        draw.rectangle((center - 7, sign_y + 1, center + 7, sign_y + 6), fill=WHEAT)
        glyphs = {
            'garage': ((-3, 5), (1, 2), (4, 2)),
            'window': ((-4, 2), (0, 5), (4, 2)),
            'shop': ((-3, 2), (-3, 5), (3, 5), (3, 2), (-3, 2)),
            'guild': ((-4, 5), (-2, 2), (0, 5), (2, 2), (4, 5)),
        }
        draw.line([(center + x, sign_y + y) for x, y in glyphs[entrance]], fill=INK)
    return image


def building_cells(tiles):
    cells = {}
    sizes = {}
    for tile in tiles:
        parts = tile['type'].split('_')
        if parts[0] in BUILDINGS:
            kind, x, y = parts[0], int(parts[1]), int(parts[2])
            cells[tile['id']] = (kind, x, y)
            width, height = sizes.get(kind, (0, 0))
            sizes[kind] = (max(width, x + 1), max(height, y + 1))
    sheets = {kind: building(kind, width * NATIVE, height * NATIVE) for kind, (width, height) in sizes.items()}
    return {id: sheets[kind].crop((x*NATIVE, y*NATIVE, (x+1)*NATIVE, (y+1)*NATIVE))
            for id, (kind, x, y) in cells.items()}


def field_tile(tile, name):
    kind, _, value = name.partition('_')
    if kind == 'concrete':
        return ground(value, GRASS, GRASS_GRAIN)
    if kind == 'sand':
        return ground(value, WHEAT, SAND_GRAIN)
    if kind in ('road', 'trail'):
        return terrain_edges(ground(value, SAND, SAND_GRAIN), int(value), TRANSPARENT)
    if kind == 'water':
        return water(int(value))
    if kind == 'bank':
        shore = Image.new('RGBA', (NATIVE, NATIVE), TRANSPARENT)
        return terrain_edges(shore, int(value), SAND, shore=True)
    pixels = Image.new('RGBA', tile.size)
    pixels.putdata([PROPS.get(color, color) for color in tile.getdata()])
    return pixels


def tile_position(index, columns):
    row, column = divmod(index, columns)
    return 1 + column * STRIDE, 1 + row * STRIDE


def paste_tile(atlas, native, x, y):
    new = native.resize((TILE, TILE), Image.Resampling.NEAREST)
    # Extrude a pixel in each direction, including the four corners.
    padded = Image.new('RGBA', (STRIDE, STRIDE))
    padded.paste(new, (1, 1))
    padded.paste(new.crop((0, 0, TILE, 1)), (1, 0))
    padded.paste(new.crop((0, TILE - 1, TILE, TILE)), (1, TILE + 1))
    padded.paste(padded.crop((1, 0, 2, STRIDE)), (0, 0))
    padded.paste(padded.crop((TILE, 0, TILE + 1, STRIDE)), (TILE + 1, 0))
    atlas.paste(padded, (x - 1, y - 1))


def native_tile(raster, original_id):
    row, column = divmod(original_id, 40)
    x, y = column * 40, row * 50
    if x + TILE > raster.width or y + TILE > raster.height:
        raise ValueError(f'Original tile {original_id} falls outside its supplied raster')
    enlarged = raster.crop((x, y, x+TILE, y+TILE))
    native = enlarged.resize((NATIVE, NATIVE), Image.Resampling.NEAREST)
    if native.resize(enlarged.size, Image.Resampling.NEAREST).tobytes() != enlarged.tobytes():
        raise ValueError(f'Original tile {original_id} is not at integer 2× scale')
    return native


def wall_profile(image, column, first_row):
    return tuple(image.getpixel((column, y)) for y in range(first_row, first_row+WALL_DEPTH))


def original_tile(raster, source):
    native = native_tile(raster, source.original_id)
    if source.wall:
        wall = source.wall
        primary = wall_profile(native, wall.column, wall.first_row)
        secondary = None
        if wall.secondary:
            tile_id, column, first_row = wall.secondary
            secondary = wall_profile(native_tile(raster, tile_id), column, first_row)
        return wall_piece(wall.role, primary, secondary)
    if source.door_side:
        # Widen the original opening by continuing its center toward the
        # shared seam. Keep the outer jamb and repeat each row's original ink.
        center_x = NATIVE // 2
        interior = native.crop((center_x, 0, center_x+1, NATIVE)).resize((center_x, NATIVE), Image.Resampling.NEAREST)
        native.paste(interior, (center_x if source.door_side == 'west' else 0, 0))
    if source.clear:
        # Key out only background-connected pixels of the selected original colors.
        pixels = native.load()
        pending = deque((x, y) for y in range(NATIVE) for x in range(NATIVE)
                        if x in (0, NATIVE-1) or y in (0, NATIVE-1))
        while pending:
            x, y = pending.popleft()
            if 0 <= x < NATIVE and 0 <= y < NATIVE and pixels[x, y] in source.clear:
                pixels[x, y] = TRANSPARENT
                pending.extend(((x-1, y), (x+1, y), (x, y-1), (x, y+1)))
    return native


def properties(**values):
    types = {bool: 'bool', int: 'int', str: 'string'}
    return [{'name': name, 'type': types[type(value)], 'value': value}
            for name, value in values.items()]


def profile_rect(column, first_row):
    return f'{column},{first_row},{column+1},{first_row+WALL_DEPTH}'


def build_atlas():
    source = Image.open(SOURCE).convert('RGBA')
    tileset = json.loads(SOURCE.with_suffix('.tsj').read_text(encoding='utf-8'))
    native_tiles = source_tiles()
    columns = tileset['columns']
    rows = (max(native_tiles) + columns - 1) // columns
    atlas = Image.new('RGBA', (columns * STRIDE, rows * STRIDE))
    atlas.paste(source, (0, 0))
    buildings = building_cells(tileset['tiles'])
    extras = {411: pine_detail(tall=False), 412: pine_detail(tall=True)}
    tiles = {tile['id']: tile['type'] for tile in tileset['tiles']}
    for tile_id in [*tiles, *extras]:
        x, y = tile_position(tile_id, columns)
        native = buildings.get(tile_id, extras.get(tile_id))
        if native is None:
            original = source.crop((x, y, x + TILE, y + TILE)).resize((NATIVE, NATIVE), Image.Resampling.NEAREST)
            native = field_tile(original, tiles[tile_id])
        paste_tile(atlas, native, x, y)
    tileset['tiles'].extend({'id': tile_id, 'type': name, 'properties': properties(walk=True, drive=True, collision=False)}
                            for tile_id, name in ((411, 'legacy_pine_brush'), (412, 'legacy_pine_fence_tree')))

    original = Image.open(ORIGINAL_RASTER).convert('RGBA')
    for gid, recipe in sorted(native_tiles.items()):
        paste_tile(atlas, original_tile(original, recipe), *tile_position(gid-1, columns))
        props = properties(walk=recipe.walk, drive=recipe.drive, collision=recipe.collision, originalTileId=recipe.original_id)
        if recipe.door_side:
            props.extend(properties(keptDoorJamb=recipe.door_side))
        if recipe.wall:
            wall = recipe.wall
            props.extend(properties(wallJoin=wall.role, originalProfileLTRB=profile_rect(wall.column, wall.first_row)))
            if wall.secondary:
                tile_id, column, first_row = wall.secondary
                props.extend(properties(secondaryOriginalTileId=tile_id, secondaryProfileLTRB=profile_rect(column, first_row)))
        tileset['tiles'].append({'id': gid-1, 'type': recipe.name, 'properties': props})
    tileset.update(name=OUTPUT.stem, tilecount=max(native_tiles), image=OUTPUT.name,
                   imagewidth=atlas.width, imageheight=atlas.height)
    return atlas, tileset


def compatibility_tileset(tileset):
    root = ET.Element('tileset', {'version': str(tileset['version']), 'tiledversion': tileset['tiledversion']})
    for key in ('name', 'tilewidth', 'tileheight', 'spacing', 'margin', 'columns', 'tilecount'):
        root.set(key, str(tileset[key]))
    ET.SubElement(root, 'image', {'source': tileset['image'], 'width': str(tileset['imagewidth']),
                                  'height': str(tileset['imageheight'])})
    for definition in tileset['tiles']:
        tile = ET.SubElement(root, 'tile', {'id': str(definition['id']), 'type': definition['type']})
        props = ET.SubElement(tile, 'properties')
        for prop in definition['properties']:
            value = str(prop['value']).lower() if prop['type'] == 'bool' else str(prop['value'])
            ET.SubElement(props, 'property', {'name': prop['name'], 'type': prop['type'], 'value': value})
    ET.indent(root, space='  ')
    return ET.tostring(root, encoding='UTF-8', xml_declaration=True).decode('utf-8') + '\n'


def image_metadata(size):
    width, height = size
    metadata = json.loads(OUTPUT.with_suffix('.png.meta').read_text(encoding='utf-8'))
    frame = next(meta['userData'] for meta in metadata['subMetas'].values() if meta['importer'] == 'sprite-frame')
    frame.update(width=width, height=height, rawWidth=width, rawHeight=height)
    x, y = width//2, height//2
    frame['vertices'].update(rawPosition=[-x,-y,0,x,-y,0,-x,y,0,x,y,0],
                             uv=[0,height,width,height,0,0,width,0], minPos=[-x,-y,0], maxPos=[x,y,0])
    return json.dumps(metadata, indent=2) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify the checked-in atlas against the source recipes.')
    args = parser.parse_args()
    atlas, tileset = build_atlas()
    descriptors = {
        OUTPUT.with_suffix('.tsj'): json.dumps(tileset, indent=2) + '\n',
        OUTPUT.with_suffix('.tsx'): compatibility_tileset(tileset),
        OUTPUT.with_suffix('.png.meta'): image_metadata(atlas.size),
    }
    if args.check:
        published = Image.open(OUTPUT).convert('RGBA')
        if published.size != atlas.size or published.tobytes() != atlas.tobytes():
            parser.error(f'{OUTPUT.name} differs from the source tiles')
        for path, document in descriptors.items():
            if path.read_text(encoding='utf-8') != document:
                parser.error(f'{path.name} differs from the source tiles')
        print(f'Verified {tileset["tilecount"]} GIDs in {OUTPUT.name} ({atlas.width} x {atlas.height})')
    else:
        atlas.save(OUTPUT, optimize=True)
        for path, document in descriptors.items():
            path.write_text(document, encoding='utf-8', newline='\n')
        print(f'Generated {tileset["tilecount"]} GIDs in {OUTPUT.name} ({atlas.width} x {atlas.height})')


if __name__ == '__main__':
    main()
