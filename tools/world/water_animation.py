"""Offline, source-traced FC water frames. Coast mask: N=1 E=2 S=4 W=8."""
import hashlib
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
REFERENCE = ROOT / 'art/world_r01_streamed/references/metal-max-water-animation.json'
DATA = json.loads(REFERENCE.read_text(encoding='utf-8'))
PIXELS = json.loads((REFERENCE.parent / 'metal-max-pixels.json').read_text(encoding='utf-8'))
PALETTE = [((c >> 16) & 255, (c >> 8) & 255, c & 255, 255) for c in PIXELS['palette']]
SOURCE_SHA = hashlib.sha256(REFERENCE.read_bytes()).hexdigest()


def frame(phase, mask=0):
    assert phase in range(3) and mask in range(16)
    pixels = list(DATA['water'][phase])
    # Same rotation and painting order as the credited bitmap renderer.
    for bit in [1, 4, 8, 2]:
        if not mask & bit:
            continue
        for i in range(4):
            for j in range(16):
                color = DATA['wave'][phase][i * 16 + j]
                if color == DATA['transparentPaletteIndex']:
                    continue
                x, y = {1: (j, i), 4: (j, 15-i), 8: (i, j), 2: (15-i, j)}[bit]
                pixels[y * 16 + x] = color
    image = Image.new('RGBA', (16, 16))
    image.putdata([PALETTE[p] for p in pixels])
    return image


def frames_for(name, ids):
    if name.startswith('water_'):
        mask = 0
    elif name.startswith('bank_'):
        mask = int(name.split('_')[1])
    else:
        return []
    return [{'tileid': ids[f'waterframe_{mask}_{phase}'] - 2049,
             'duration': DATA['durationMs']} for phase in DATA['sequence']]
