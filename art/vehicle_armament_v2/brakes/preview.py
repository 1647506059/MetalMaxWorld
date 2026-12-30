"""Compare actual game parts in the published battle atlas."""
import csv
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]

sys.path.insert(0, str(ROOT/'tools/combat'))
from muzzle_brakes import FOLD, profile
from vehicle_map_layers import assemble as map_view, MAIN

V1 = ROOT / 'client/assets/resources/gameplay/v1'
HERE = Path(__file__).resolve().parent
meta = json.loads((V1 / 'tank-animations.json').read_text(encoding='utf8'))
assembly = meta['meta']['battleAssembly']
with (ROOT / 'client/config/chapter01/vehicle-equipment.tsv').open(encoding='utf-8-sig') as file:
    table = {r['sourceId'].upper() or r['id']: r for r in csv.DictReader(file, delimiter='\t')
             if r['slot'] == 'mainGun'}
assert set(table) == {f'{i:02X}' if isinstance(i, int) else i for i in MAIN}

def crop(atlas, piece):
    r = piece['frame']
    return atlas.crop((r['x'], r['y'], r['x'] + r['w'], r['y'] + r['h']))

def assemble(atlas, tank, gun):
    target = Image.new('RGBA', (320, 180))
    body = tank.get('chassis', assembly['chassis'])
    target.alpha_composite(crop(atlas, body), (body['x'], body['y']))
    adapter = tank.get('mainAdapter')
    if adapter:
        target.alpha_composite(crop(atlas, adapter), (adapter['x'], adapter['y']))
    part = tank['parts'].get(gun['id']) or assembly['parts'][gun['id']]
    image = crop(atlas, part)
    assert 0 <= part['muzzle']['y']-part['y'] < image.height
    assert image.size == (part['w'], part['h'])
    target.alpha_composite(image, (part['x'], part['y']))
    return target

ids = ('41', '45', '4C', '4E', '51', '54')
vehicles = list(assembly['vehicles'].items())
font = ImageFont.truetype('msyh.ttc', 18)
small = ImageFont.truetype('msyh.ttc', 14)
sheet = Image.new('RGB', (6 * 320, 60 + len(vehicles) * 150), '#10171e')
draw = ImageDraw.Draw(sheet)
for i, key in enumerate(ids):
    draw.text((i * 320 + 160, 26), table[key]['name'], font=font, anchor='mm', fill='#f2bb7e')
with Image.open(V1 / 'tank-battle-atlas.png') as atlas:
    for row, (model, tank) in enumerate(vehicles):
        y = 60 + row * 150
        if row % 2 == 0:
            draw.rectangle((0, y, sheet.width, y + 149), fill='#1d2932')
        draw.text((3, y + 7), f'{row + 1:02}', font=font, fill='#f2bb7e')
        for col, key in enumerate(ids):
            vehicle = assemble(atlas, tank, table[key])
            # Fixed crop makes chassis, gun length and mounting directly comparable.
            vehicle = vehicle.crop((0, 35, 320, 180))
            sheet.paste(vehicle, (col * 320, y), vehicle)
sheet.save(HERE / 'nine-vehicle-preview.png')
print('Reviewed', len(vehicles), 'vehicles,', len(ids), 'gun types each')


def all_guns(atlas):
    """Compare the approved side profiles and their actual in-game reductions."""
    plate = Image.new('RGB', (1152, 1020), '#10171e')
    ink = ImageDraw.Draw(plate)
    title = ImageFont.truetype('msyhbd.ttc', 22)
    medium = ImageFont.truetype('msyhbd.ttc', 18)
    labels = ['紧凑单室', '标准双室', '加粗双室', '三室']
    def center(x, y, s, face=medium, fill='#f1f2ec'):
        ink.text((x, y), s, font=face, anchor='mm', fill=fill)
    ink.text((28, 28), '归途   /   主炮制退器', font=title, anchor='lm', fill='#ffbf6b')
    ink.text((1122, 28), '侧面开窗    ·    正面单孔', font=font, anchor='rm', fill='#c4cfd6')
    for i, name in enumerate(labels):
        x = i*288
        ink.rectangle((x+6, 57, x+281, 192), fill='#1d2932')
        with Image.open(HERE / f'brake-{i+1}.png') as source:
            part = source.copy()
            part.thumbnail((138+26*i, 72), Image.Resampling.LANCZOS)
            plate.paste(part, (x+144-part.width//2, 105-part.height//2), part)
        center(x+144, 164, name)
    ink.text((28, 222), '02   沙脊', font=medium, anchor='lm', fill='#ffbf6b')
    ink.text((1122, 222), '战斗图集   /   同比例放大 3 倍', font=font, anchor='rm', fill='#c4cfd6')
    pickup = assembly['vehicles']['vehicle.workshop.sandlark']
    for n, key in enumerate(MAIN):
        row = table[f'{key:02X}' if isinstance(key, int) else key]
        for model, vehicle in vehicles:
            piece = vehicle['parts'][row['id']]
            point = tuple(piece['muzzle'][k] - piece[k] for k in ('x', 'y'))
            gun = crop(atlas, piece)
            assert 0 <= point[0] < gun.width and 0 <= point[1] < gun.height, (model, key)
            assert gun.getpixel(point)[3] >= 128, (model, key, point)
        x = n//10 * 576
        y = 250 + n%10 * 65
        if key == FOLD:
            x, y = 0, 926
            ink.rectangle((6, 906, 1145, 1013), fill='#1d2932')
        elif n%2 == 0:
            ink.rectangle((x+6, y, x+569, y+64), fill='#1d2932')
        center(x+79, y+21, row['name'], medium, '#ffbf6b')
        center(x+79, y+45, labels[profile(key)-1], small, '#a8bdcb')
        info = pickup['parts'][row['id']]
        arm = crop(atlas, info)
        part = arm.resize((arm.width*3, arm.height*3), Image.Resampling.NEAREST)
        axis = info['muzzle']['y'] - info['y']
        plate.paste(part, (x+542-part.width, y+31-axis*3), part)
    with Image.open(V1/'vehicle-map/00-guns.png') as guns, Image.open(V1/'vehicle-map/00-aux.png') as aux:
        views = map_view(guns, aux, '02', FOLD).crop((0, 0, 256, 64)).resize((416, 104), Image.Resampling.NEAREST)
        plate.paste(views, (716, 907), views)
    center(654, 947, '折管炮', medium, '#ffbf6b')
    center(654, 971, '地图四向', small, '#a8bdcb')
    plate.save(HERE/'main-guns.png')
    print('Visible firing points checked:', len(vehicles) * len(MAIN))


with Image.open(V1 / 'tank-battle-atlas.png') as atlas:
    all_guns(atlas)
