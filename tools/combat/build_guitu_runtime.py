"""Pack the approved Guitu map frames and nine chapter one battle vehicles."""

import argparse
import csv
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

from PIL import Image

import sandcrest
from local_vehicle_parts import mount_local_parts
from muzzle_brakes import standard_gun


ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/region01_design/animations/tank_guitu_hd_v03'
GUITU_GUN_ART = ROOT / 'art/vehicle_armament_v2/samples'
VEHICLE_SOURCES = ROOT / 'art/vehicle_armament_v2/runtime-sources'
EQUIPMENT_TABLE = ROOT / 'client/config/chapter01/vehicle-equipment.tsv'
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


def rgba_image(source):
    with Image.open(source) as image:
        if image.mode != 'RGBA' or not image.getchannel('A').getbbox():
            raise ValueError(f'Expected a visible RGBA layer: {source}')
        return image.copy()


def source_image(archive, part):
    data = archive.read(part['file'])
    if sha256(data).hexdigest() != part['sha256']:
        raise ValueError(f'Vehicle source bytes differ from the approved pack: {part["file"]}')
    return rgba_image(BytesIO(data))


def front_muzzle(image):
    alpha = image.getchannel('A')
    bounds = alpha.point(lambda opacity: 255 if opacity >= 128 else 0).getbbox()
    if bounds is None:
        raise ValueError('Weapon needs a visible firing edge')
    left, top, _, bottom = bounds
    rows = [y for y in range(top, bottom) if alpha.getpixel((left, y)) >= 128]
    return left, rows[len(rows)//2]


def equipment_ids():
    slots = {'mainGun':'main', 'secondaryGun':'secondary', 'special':'special'}
    with EQUIPMENT_TABLE.open(encoding='utf-8-sig', newline='') as table:
        return {row['sourceId'].upper(): (row['id'], slots[row['slot']])
                for row in csv.DictReader(table, delimiter='\t')
                if row['sourceId'] and row['slot'] in slots}


# New independent art replaces only the matching make and weapon entry.
# All placement coordinates use the left/top origin of the source canvas.
GUITU_OVERRIDES = {
    '41': ('45-candidate.png', (91, 77), (2, 12)),
    '42': ('55-candidate.png', (67, 76), (2, 13)),
    '65': ('01-aux/07-candidate.png', (180, 65), None),
    '55': ('01-aux/atm-candidate.png', (220, 84), None),
}
CAPE_OVERRIDES = {
    '4E': ('04/165t-balanced-candidate.png', (97, 101), None),
    '51': ('04/165steel-balanced-candidate.png', (101, 96), None),
}


def pack_vehicle(add, archive, canvas_size, items, model_id, vehicle, sprite, base_image, base_chassis, overrides):
    x, y, w, h = vehicle['visibleBounds']
    if list(sprite.size) != canvas_size or sprite.getchannel('A').getbbox() != (x, y, x+w, y+h):
        raise ValueError(f'Unexpected hull position: {model_id}')
    pickup = model_id == 'vehicle.workshop.sandlark'
    if pickup:
        # The armored compartment and its rotating turret share a single hull.
        closed = sandcrest.chassis()
        w, h = closed.size
        x, y = vehicle['anchor'][0]-w//2, vehicle['anchor'][1]+1-h
        sprite = Image.new("RGBA", canvas_size)
        sprite.paste(closed,(x,y))
    guitu = model_id == 'vehicle.reclaimed_tank'
    if guitu:
        left, top = base_chassis['x'], base_chassis['y']
        canonical = sprite.crop((left, top, left+base_image.width, top+base_image.height))
        if canonical.tobytes() != base_image.tobytes():
            raise ValueError('The Guitu battle hull differs from the approved base')
        model = {'parts': {}}
    else:
        anchor_x, ground = vehicle['anchor']
        if y+h-1 != ground:
            raise ValueError(f'Inconsistent ground line: {model_id}')
        contact_width = round(w*.78)
        impact_y = y+round(h*.73)
        impact_row = sprite.getchannel('A').crop((x, impact_y, x+w, impact_y+1)).getbbox()
        model = {
            'chassis': add(sprite.crop((x, y, x+w, y+h)), x, y),
            'contact': {'x':anchor_x-contact_width//2, 'y':ground+1, 'w':contact_width,
                        'nativeWidth':canvas_size[0], 'nativeHeight':canvas_size[1]},
            'impact': {'x':x+impact_row[0]+10, 'y':impact_y},
            'parts': {},
        }
    adapter = vehicle.get('mainAdapter')
    if adapter:
        plate=source_image(archive, adapter)
        model['mainAdapter'] = add(plate, *adapter['position'])
        sprite.alpha_composite(plate,tuple(adapter['position']))
    if set(vehicle['equipment']) != set(items):
        raise ValueError(f'Missing or unmatched equipment IDs: {model_id}')
    for number, part in vehicle['equipment'].items():
        item_id, slot = items[number]
        if part['slot'] != slot:
            raise ValueError(f'Incorrect slot for {item_id} on {model_id}')
        if pickup and slot == 'main':
            layer, part_x, muzzle = sandcrest.gun(number)
            part_y = sandcrest.SOCKET[1] - muzzle[1]
        elif pickup and number == '55':
            layer = sandcrest.launcher(40)
            part_x, part_y = sandcrest.POD_FOOT[0]-layer.width//2, sandcrest.POD_FOOT[1]-layer.height
            muzzle = (5,7)
        elif number in overrides:
            file, (part_x, part_y), muzzle = overrides[number]
            layer = rgba_image(GUITU_GUN_ART / file)
        else:
            layer = source_image(archive, part)
            mount_x, mount_y = vehicle['mounts'][slot]
            if pickup and slot == 'secondary':
                mount_x, mount_y = 206, 76
            if pickup and slot == 'special':
                mount_x, mount_y = sandcrest.POD_FOOT
            pivot_x, pivot_y = part['pivot']
            part_x, part_y = mount_x-pivot_x, mount_y-pivot_y
            muzzle = None
        if slot == 'main' and not pickup:
            axis = muzzle[1] if muzzle else part['pivot'][1]
            layer, muzzle = standard_gun(layer,number,axis)
        muzzle_x, muzzle_y = muzzle or front_muzzle(layer)
        model['parts'][item_id] = add(layer, part_x, part_y, (part_x+muzzle_x, part_y+muzzle_y))
    mount_local_parts(model_id,model,add,sprite)
    return model


def pack_vehicles(add, base_image, base_chassis, canvas_size, draw_order):
    source = json.loads((VEHICLE_SOURCES / 'vehicle-battle-layout.json').read_text(encoding='utf-8'))
    if source['canvas'] != canvas_size or source['drawOrder'] != draw_order:
        raise ValueError('Vehicle pack and game must agree on canvas and layer order')
    items = equipment_ids()
    models = {}
    original = source['vehicles']
    overrides = {'vehicle.reclaimed_tank': GUITU_OVERRIDES, 'vehicle.workshop.reed': CAPE_OVERRIDES}
    with ZipFile(VEHICLE_SOURCES / 'vehicle-battle-sources.zip') as archive:
        for model_id, vehicle in original.items():
            sprite = source_image(archive, vehicle['sprite'])
            models[model_id] = pack_vehicle(add, archive, canvas_size, items, model_id, vehicle, sprite,
                                            base_image, base_chassis, overrides.get(model_id, {}))
        redfang_path = VEHICLE_SOURCES / 'redfang-battle-layout.json'
        if redfang_path.is_file():
            redfang = json.loads(redfang_path.read_text(encoding='utf-8'))
            sprite = rgba_image(GUITU_GUN_ART / redfang['sprite'])
            redfang['equipment'] = {
                number: original[redfang['partSources'][slot]]['equipment'][number]
                for number, (_, slot) in items.items()
            }
            redfang_id = 'vehicle.workshop.redfang'
            models[redfang_id] = pack_vehicle(add, archive, canvas_size, items, redfang_id, redfang, sprite,
                                             base_image, base_chassis, redfang['overrides'])
    return models

def pack_battle(layout):
    view = layout['battle']
    canvas_width, canvas_height = layout['size']
    if view['width'] * canvas_height != view['height'] * canvas_width:
        raise ValueError('Guitu battle viewport must preserve the art aspect ratio')
    parts = [part for slot in layout['slots'] for part in slot['options'] if 'itemId' in part]
    sprites = []
    def add(image, x, y, muzzle=None, display_size=None):
        w, h = display_size or image.size
        if x<0 or y<0 or x+w>canvas_width or y+h>canvas_height:
            raise ValueError(f'Layer outside battle canvas: {(x, y, w, h)}')
        part = rect(x, y, w, h)
        if muzzle:
            part['muzzle'] = dict(zip(('x', 'y'), muzzle))
        sprites.append((image, part))
        return part

    for part in [layout['chassis'], *parts]:
        image = rgba_image(ART / part['src'])
        muzzle = part.get('muzzle')
        fallback = {'item.first_main_gun':'41','item.r01.long_cannon':'42'}.get(part.get('itemId'))
        if fallback:
            axis = round((muzzle[1]-part['y'])*image.height/part['height'])
            image, (edge, _) = standard_gun(image,fallback,axis)
            muzzle = (part['x']+round(edge*part['width']/image.width), muzzle[1])
        add(image, part['x'], part['y'], muzzle, (part['width'], part['height']))
    base_image, chassis = sprites[0]
    shared_parts = {part['itemId']: placed for part, (_, placed) in zip(parts, sprites[1:])}
    if len({part['itemId'] for part in parts}) != len(parts):
        raise ValueError('Guitu weapon parts must use distinct item IDs')
    models = pack_vehicles(add, base_image, chassis, layout['size'], layout['drawOrder'])

    # Small transparent gutters around every layer prevent sampling the neighboring part.
    padding, width = 2, 1024
    left = top = padding
    row_height = 0
    for image, part in sprites:
        if left+image.width+padding > width:
            left, top, row_height = padding, top+row_height+padding, 0
        part['frame'] = rect(left, top, *image.size)
        left += image.width+padding
        row_height = max(row_height, image.height)
    atlas = Image.new('RGBA', (width, top+row_height+padding))
    for image, part in sprites:
        atlas.paste(image, (part['frame']['x'], part['frame']['y']))
    assembly = {
        'viewport': rect(view['x'],view['y'],view['width'],view['height']),
        'chassis': chassis,
        'drawOrder': layout['drawOrder'],
        'parts': shared_parts,
        'vehicles': models,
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

