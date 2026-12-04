"""Pack the approved Guitu map frames and equipped battle parts for chapter one."""

import argparse
from io import BytesIO
import json
from pathlib import Path
import subprocess

from PIL import Image


ART = Path(__file__).resolve().parents[2] / 'art/region01_design/animations/tank_guitu_hd_v03'
BATTLE_ATLAS = ART / 'runtime-battle-atlas.png'
MAP_ATLAS = ART / 'runtime-map-atlas.png'
ANIMATIONS = ART / 'runtime-tank-animations.json'
MAP_CELLS = [('down',2,2), ('left',138,2), ('right',2,70), ('up',138,70)]

# The battle chassis uses olive armor, warm light at worn edges and gray treads.
# Keep the light and dark shapes of the approved map cels when applying those tones.
ARMOR_TONES = (
    (0, (0, 0, 0)),
    (16, (17, 12, 10)),
    (35, (24, 40, 17)),
    (58, (30, 63, 22)),
    (79, (47, 84, 27)),
    (110, (78, 108, 35)),
    (143, (118, 138, 51)),
    (181, (183, 176, 73)),
    (255, (245, 232, 140)),
)
TRACK_TONES = (
    (0, (0, 0, 0)),
    (16, (17, 13, 11)),
    (40, (37, 32, 28)),
    (66, (61, 56, 49)),
    (95, (88, 81, 70)),
    (135, (133, 125, 111)),
    (181, (177, 166, 146)),
    (255, (238, 224, 197)),
)


def project_layout():
    # Art review and the game share the layer positions authored in layers.js.
    script = """const fs = require('node:fs');
const vm = require('node:vm');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(process.argv[1], 'utf8'), context);
process.stdout.write(JSON.stringify(context.window.GUITU_HD));"""
    result = subprocess.run(['node', '-e', script, str(ART / 'layers.js')],
                            check=True, capture_output=True, text=True, encoding='utf-8')
    return json.loads(result.stdout)


def rect(x, y, width, height):
    return {'x':x, 'y':y, 'w':width, 'h':height}


def pack_battle(layout):
    parts = [part for slot in layout['slots'] for part in slot['options'] if 'itemId' in part]
    definitions = [layout['chassis'], *parts]
    sprites = []
    for definition in definitions:
        with Image.open(ART / definition['src']) as image:
            if image.mode != 'RGBA' or not image.getchannel('A').getbbox():
                raise ValueError(f'Expected a visible transparent layer: {definition["src"]}')
            sprites.append(image.copy())  # Keep the approved layer's exact pixels.

    padding = 2
    atlas = Image.new('RGBA', (padding+sum(image.width+padding for image in sprites),
                               2*padding+max(image.height for image in sprites)))
    frames = []
    x = padding
    for definition, image in zip(definitions, sprites):
        atlas.paste(image, (x, padding))
        display = rect(definition['x'], definition['y'], definition['width'], definition['height'])
        display['frame'] = rect(x, padding, *image.size)
        if 'muzzle' in definition:
            display['muzzle'] = dict(zip(('x','y'), definition['muzzle']))
        frames.append(display)
        x += image.width + padding
    if len({part['itemId'] for part in parts}) != len(parts):
        raise ValueError('Guitu weapon parts must use distinct item IDs')
    view = layout['battle']
    canvas_width, canvas_height = layout['size']
    if view['width'] * canvas_height != view['height'] * canvas_width:
        raise ValueError('Guitu battle viewport must preserve the art aspect ratio')
    assembly = {
        'viewport': rect(view['x'],view['y'],view['width'],view['height']),
        'chassis': frames[0],
        'drawOrder': layout['drawOrder'],
        'parts': {definition['itemId']:frame for definition,frame in zip(parts, frames[1:])},
        'impact': {'x':135, 'y':139},
    }
    return atlas, assembly


def palette_ramp(stops):
    ramp = []
    for (start, low), (end, high) in zip(stops, stops[1:]):
        for brightness in range(start, end):
            fraction = (brightness - start) / (end - start)
            ramp.append(tuple(round(a + (b - a) * fraction) for a, b in zip(low, high)))
    return [*ramp, stops[-1][1]]


def color_map_atlas():
    with Image.open(ART / 'map/hd-atlas.png') as original:
        if original.mode != 'RGBA' or original.size != (272, 272):
            raise ValueError('The approved 64-pixel map frames must be in a 272-square RGBA atlas')
        atlas = original.copy()
    armor, track = palette_ramp(ARMOR_TONES), palette_ramp(TRACK_TONES)
    pixels = atlas.load()
    for direction, left, top in MAP_CELLS:
        for phase in range(2):
            start = left + 68 * phase
            for y in range(64):
                for x in range(64):
                    r, g, b, alpha = pixels[start + x, top + y]
                    if not alpha:
                        continue
                    # Broadside treads sit at the bottom; front and rear treads flank the hull.
                    tread = y >= 44 if direction in ('left', 'right') else (y >= 18 and (x < 16 or x >= 48))
                    brightness = round((213*r + 715*g + 72*b) / 1000)
                    tone = (track if tread else armor)[brightness]
                    pixels[start + x, top + y] = (*tone, alpha)
    return atlas


def png_bytes(image):
    png = BytesIO()
    image.save(png, format='PNG', optimize=True)
    return png.getvalue()


def generate():
    layout = project_layout()
    atlas, assembly = pack_battle(layout)
    frames, animations, poses = {}, {}, {}
    for direction, x, y in MAP_CELLS:
        keys = [f'{direction}.drive.{index}' for index in range(2)]
        for index, key in enumerate(keys):
            frames[key] = {'frame':rect(x+68*index,y,64,64)}
        animations[direction+'.drive'] = {'frames':keys,'durationsMs':[100,100],'loop':True}
        animations[direction+'.idle'] = {'frames':keys[:1],'durationsMs':[200],'loop':True}

    keys = [f'battle.left.fire.{index}' for index in range(4)]
    for key, travel in zip(keys, (0,6,3,0)):
        frames[key] = {'frame':assembly['chassis']['frame']}
        poses[key] = {'translation':[travel,0]}
    animations['battle.left.idle'] = {'frames':keys[:1],'durationsMs':[440],'loop':True}
    animations['battle.left.fire'] = {'frames':keys,'durationsMs':[100,100,100,140],'loop':False}
    data = {
        'meta': {
            'art': 'Guitu HD v03',
            'mapAnimationMode': 'source-frames',
            'mapGroundedFrames': True,
            'battleContact': {'x':139,'y':167,'w':105,'nativeWidth':layout['size'][0],'nativeHeight':layout['size'][1]},
            'battleAssembly': assembly,
            'sourcePoses': poses,
        },
        'frames': frames,
        'animations': animations,
    }
    return {
        BATTLE_ATLAS: png_bytes(atlas),
        MAP_ATLAS: png_bytes(color_map_atlas()),
        ANIMATIONS: (json.dumps(data, indent=2) + '\n').encode('utf-8'),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify the packed files without rewriting them')
    check = parser.parse_args().check
    for path, data in generate().items():
        if path.is_file() and path.read_bytes() == data:
            continue
        if check:
            parser.error(f'Stale Guitu runtime asset: {path.name}')
        path.write_bytes(data)
    print('Guitu HD runtime atlas and poses are current.')


if __name__ == '__main__':
    main()

