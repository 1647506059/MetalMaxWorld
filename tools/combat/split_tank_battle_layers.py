"""Prepare the existing project battle tank as separable hull and roof-gun layers."""

import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw


ART = Path(__file__).resolve().parents[2] / 'art/region01_design/animations/tank_fc_original'
SOURCE_ATLAS = ART / 'tank-fc-original-battle-atlas-native.png'
SOURCE_ANIMATIONS = ART / 'tank-fc-original.animations.json'
ATLAS = ART / 'tank-fc-layered-battle-atlas.png'
ANIMATIONS = ART / 'tank-fc-layered.animations.json'
SCALE = 3


def upscale_interior(sprite):
    """Keep the silhouette and outline. Soften interior color corners by one HD pixel."""
    w, h = sprite.size
    scaled = sprite.resize((w * SCALE, h * SCALE), Image.Resampling.NEAREST)
    original, pixels = sprite.load(), scaled.load()
    black = (0, 0, 0, 255)
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            center = original[x, y]
            if center[3] != 255 or center == black:
                continue
            north, south = original[x, y-1], original[x, y+1]
            west, east = original[x-1, y], original[x+1, y]
            for a, b, dx, dy in [(north, west, 0, 0), (north, east, 2, 0),
                                 (south, west, 0, 2), (south, east, 2, 2)]:
                if a == b and a[3] == 255 and a != black:
                    pixels[x*SCALE+dx, y*SCALE+dy] = a
    return scaled


def split(sprite, dx, dy):
    mask = Image.new('L', sprite.size)
    draw = ImageDraw.Draw(mask)
    # Left-facing stock attachment. Its lower-right black edge also caps the hull.
    for x1, y1, x2, y2 in [(46, 19, 55, 20), (38, 21, 55, 24), (38, 25, 45, 26)]:
        draw.rectangle((x1+dx, y1+dy, x2+dx, y2+dy), fill=255)
    assert ImageChops.subtract(mask, sprite.getchannel('A')).getbbox() is None

    hi = upscale_interior(sprite)
    alpha = hi.getchannel('A')
    mask = mask.resize(hi.size, Image.Resampling.NEAREST)
    gun_alpha = ImageChops.multiply(alpha, mask)
    hull_alpha = ImageChops.subtract(alpha, gun_alpha)
    hull = Image.new('RGBA', hi.size)
    gun = Image.new('RGBA', hi.size)
    for image, layer_alpha in [(hull, hull_alpha), (gun, gun_alpha)]:
        layer = hi.copy()
        layer.putalpha(layer_alpha)
        image.alpha_composite(layer)

    assert Image.alpha_composite(hull, gun).tobytes() == hi.tobytes()
    cannon = tuple(value*SCALE for value in (24+dx, 31+dy, 45+dx, 37+dy))
    assert hull.crop(cannon).tobytes() == hi.crop(cannon).tobytes()
    assert gun.getbbox() == tuple(SCALE*i for i in (38+dx, 19+dy, 56+dx, 27+dy))
    return hull, gun


def generate():
    animation = json.loads(SOURCE_ANIMATIONS.read_text(encoding='utf-8'))
    meta = animation['meta']
    with Image.open(SOURCE_ATLAS) as image:
        source = image.convert('RGBA')
    keys = list(dict.fromkeys(key for clip, data in animation['animations'].items()
                              if clip.startswith('battle.') for key in data['frames']))
    idle = animation['animations']['battle.left.idle']['frames'][0]
    origin_x, origin_y = meta['sourcePoses'][idle]['translation']
    contact = meta['battleContact']
    w, h = contact['nativeWidth'] * SCALE, contact['nativeHeight'] * SCALE
    gap = 2 * SCALE
    atlas = Image.new('RGBA', ((w+gap)*len(keys), (h+gap)*2))
    gun_frames = {}
    for col, key in enumerate(keys):
        old = animation['frames'][key]['nativeFrame']
        x, y, width, height = (old[c] for c in 'xywh')
        assert (width*SCALE, height*SCALE) == (w, h)
        sprite = source.crop((x, y, x+width, y+height))
        tx, ty = meta['sourcePoses'][key]['translation']
        hull, gun = split(sprite, tx-origin_x, ty-origin_y)
        left, top = (w+gap)*col+SCALE, SCALE
        atlas.alpha_composite(hull, (left, top))
        atlas.alpha_composite(gun, (left, top+h+gap))
        animation['frames'][key] = dict(atlas=ATLAS.name, frame=dict(x=left, y=top, w=w, h=h),
                                        trimmed=False, rotated=False, pixelSha256=sha256(hull.tobytes()).hexdigest())
        gun_frames[key] = dict(x=left, y=top+h+gap, w=w, h=h)

    meta['battleSecondary'] = dict(frames=gun_frames, muzzle=dict(x=38, y=24))
    meta['battleLayerArt'] = dict(source=SOURCE_ATLAS.name, battleScale=SCALE,
                                 processing='Separate existing roof gun, preserve alpha and palette, shape interior corners.')
    png = BytesIO()
    atlas.save(png, format='PNG', optimize=True)
    return {ATLAS: png.getvalue(), ANIMATIONS: (json.dumps(animation, ensure_ascii=False, indent=2)+'\n').encode('utf-8')}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Validate the published layers without writing files')
    args = parser.parse_args()
    for path, data in generate().items():
        if args.check:
            if not path.is_file() or path.read_bytes() != data:
                parser.error(f'Out-of-date battle layer output: {path.name}')
        else:
            path.write_bytes(data)
        print(path.name)


if __name__ == '__main__':
    main()
