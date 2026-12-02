"""Build the exploration palette from the padded chapter atlas without moving tiles."""
import argparse
import io
import json
import random
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageColor


SOURCE = Path(__file__).resolve().parents[2] / 'client/assets/maps/r01_interiors'
COLORS = {
    # Graphite walls and stepped stone/steel values keep the room footprint readable.
    '#172129': '#1b221d', '#1b1c23': '#211f1a', '#18202a': '#25291f',
    '#202730': '#2d3228', '#27323a': '#343a2d', '#344e5a': '#454e3d',
    '#354d59': '#464d3f', '#617781': '#737c65', '#95a9a9': '#afaf8c',
    '#708383': '#828873', '#506267': '#626e58', '#91a09a': '#a1a789',
    '#596e76': '#6d7761', '#40535f': '#515f49', '#72868a': '#889478',
    '#485a60': '#57634e', '#34474e': '#444f3f', '#607276': '#6f7d65',
    '#425257': '#4c5849', '#3c4c52': '#495344', '#627a80': '#78836b',
    '#706454': '#77684f', '#544e45': '#534e3f', '#897b61': '#958761',
    '#847a68': '#898061', '#605c53': '#625d49', '#9a8d75': '#a59971',
    '#554b4a': '#514b3c', '#817465': '#84775b', '#a0997f': '#a89b72',
    # Surface rust, brass guards and the green instruments survive the warmer base.
    '#665550': '#6a5240', '#9b7458': '#a77c53', '#905641': '#9d5b40',
    '#d6a858': '#d8ae61', '#bc915b': '#c19759', '#af9561': '#b29b64',
    '#69c5b9': '#9ec896', '#91bf96': '#aecf91', '#57919c': '#739e86',
    '#49777b': '#587a66', '#537881': '#5f7f6b', '#719c97': '#88a48d',
    '#34606a': '#465f50', '#21424d': '#374e42', '#cce1ce': '#d5dfb9',
    '#5c9995': '#769781', '#91c4b6': '#a3c3a6', '#477976': '#597968',
    '#718489': '#7b8473', '#536169': '#5b6655', '#9dafaa': '#aaa98a',
}
GROUND_FLECKS = {
    '#828873': ('#777e68', '#8b907c'), '#6d7761': ('#646f57', '#778068'),
    '#57634e': ('#4e5b46', '#616e55'), '#77684f': ('#6c5f46', '#817254'),
    '#898061': ('#7c7557', '#958967'),
}
RGB_COLORS = {ImageColor.getrgb(k): ImageColor.getrgb(v) for k, v in COLORS.items()}
RGB_FLECKS = {ImageColor.getrgb(k): tuple(ImageColor.getrgb(v) for v in flecks)
             for k, flecks in GROUND_FLECKS.items()}


@lru_cache(maxsize=None)
def recolor(pixel):
    r, g, b, alpha = pixel
    if not alpha:
        return pixel
    replacement = RGB_COLORS.get((r, g, b))
    if replacement is not None:
        return (*replacement, alpha)
    if b >= r + 5 and g > r and 100*b >= 96*g:
        # Bring the other cool machinery onto the same range without flattening its shading.
        value = (3*r + 6*g + b) / 10
        return (round(.89*value + 10), round(.90*value + 13), round(.76*value + 14), alpha)
    return pixel


def render():
    with Image.open(SOURCE / 'interior.png') as original:
        image = Image.new('RGBA', original.size)
        image.putdata([recolor(pixel) for pixel in original.getdata()])
    tileset = json.loads((SOURCE / 'interior.tsj').read_text(encoding='utf-8'))
    pixels = image.load()
    stride = tileset['tilewidth'] + tileset['spacing']
    margin = tileset['margin']
    interior_cells = tileset['tilewidth'] // 2 - 2
    for tile in tileset['tiles']:
        if '.ground.' not in tile['type']:
            continue
        index = tile['id']
        left = index % tileset['columns'] * stride + margin
        top = index // tileset['columns'] * stride + margin
        # Each source pixel occupies a 2 x 2 square. Leave the gutter and edge pixels alone.
        rng = random.Random(index)
        for cell in rng.sample(range(interior_cells**2), 12):
            x = left + 2 + 2*(cell % interior_cells)
            y = top + 2 + 2*(cell // interior_cells)
            r, g, b, alpha = pixels[x, y]
            flecks = RGB_FLECKS.get((r, g, b))
            if alpha == 255 and flecks:
                color = (*rng.choice(flecks), alpha)
                for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
                    pixels[x + dx, y + dy] = color
    output = io.BytesIO()
    image.save(output, format='PNG', optimize=True)
    return output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='check the current generated atlas')
    args = parser.parse_args()
    target = SOURCE / 'interior_field.png'
    rendered = render()
    if args.check:
        if not target.is_file() or target.read_bytes() != rendered:
            parser.exit(1, 'The field interior atlas is out of date.\n')
        print('Field interior atlas is current.')
    else:
        target.write_bytes(rendered)


if __name__ == '__main__':
    main()
