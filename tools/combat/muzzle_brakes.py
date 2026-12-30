"""Fit conventional, source-drawn side-view muzzle brakes to battle guns.

The source artwork lives in art/vehicle_armament_v2/brakes. The function keeps
the gun canvas, coupling position and axis unchanged. It replaces only the
forward section and returns the firing point in the returned layer's pixels.
"""
from functools import lru_cache
from pathlib import Path

from PIL import Image


FOLD = 'item.gravel.fold'
ART = Path(__file__).resolve().parents[2] / 'art/vehicle_armament_v2/brakes'


@lru_cache(maxsize=4)
def _brake(index):
    with Image.open(ART / f'brake-{index}.png') as src:
        if src.mode != 'RGBA' or not src.getchannel('A').getbbox():
            raise ValueError('Muzzle brake must be a visible RGBA layer')
        return src.copy()


def profile(n):
    if n == FOLD:
        return 2
    return 1 if n <= 0x42 else 2 if n <= 0x4A else 3 if n <= 0x51 else 4


@lru_cache(maxsize=16)
def map_brake(index, width):
    original = _brake(index)
    height = round(width * original.height / original.width)
    return original.resize((width,height),Image.Resampling.NEAREST)


def standard_gun(image, number, axis=None):
    """Return (new layer, (muzzle x, muzzle y)) for a numbered or chapter-only main gun.

    `axis` is the gun bore's y coordinate in `image`. It should be supplied
    from the source mount pivot, or from the authored override's muzzle.
    The default midpoint is intended only for symmetric source artwork.
    No source image is mutated. Images are resized without changing aspect.
    """
    n = number if number == FOLD else (int(number, 16) if isinstance(number, str) else int(number))
    if n != FOLD and not 0x41 <= n <= 0x54:
        raise ValueError(f'Not a main cannon source ID: {number}')
    if image.mode != 'RGBA':
        raise ValueError('Gun layer must be RGBA')
    w, h = image.size
    axis = h // 2 if axis is None else int(axis)
    if not 0 <= axis < h:
        raise ValueError('Gun axis is outside the layer')
    # Preserve the original gun silhouette and connection at the right.
    index = profile(n)
    src = _brake(index)
    available_height = min(axis * 2 + 1, (h - axis) * 2 - 1)
    max_width = max(1, min(w - 2, round(w * .24)))
    scale = min(available_height / src.height, max_width / src.width)
    size = (max(1, round(src.width * scale)), max(1, round(src.height * scale)))
    fitted = src.resize(size, Image.Resampling.NEAREST)
    result = image.copy()
    # The short rear collar overlaps the original barrel by two pixels.
    result.paste((0, 0, 0, 0), (0, 0, max(0, size[0] - 2), h))
    result.alpha_composite(fitted, (0, axis - size[1] // 2))
    alpha = result.getchannel('A')
    visible = [x for x in range(w) if alpha.getpixel((x, axis)) >= 128]
    if not visible:
        raise ValueError('The fitted muzzle is empty on its bore axis')
    return result, (visible[0], axis)
