"""Slice the ImageGen barrel tip at the same scale as the north-facing car."""
from pathlib import Path

from PIL import Image


root = Path(__file__).parent
with Image.open(root / "directions-overhead.png") as original:
    sheet = original.copy()
# Retain the original two end-view crops without fragments of adjacent cels.
sheet.paste((0, 0, 0, 0), (59, 26, 62, 32))
sheet.paste((0, 0, 0, 0), (196, 28, 198, 33))
with Image.open(root / "north-source.png") as source:
    alpha = source.getchannel("A").point(lambda a: 255 if a >= 128 else 0)
    bounds = alpha.getbbox()
    scale = 60 / (bounds[3] - bounds[1])
    tip = source.crop((520, 147, 613, 344))
    size = tuple(round(n * scale) for n in tip.size)
    assert size == (5, 12)
    tip = tip.resize(size, Image.Resampling.NEAREST)
    sheet.paste(tip, (3 * 64 + 38, 2))
sheet.save(root / "directions.png")
sheet.resize((1024, 256), Image.Resampling.NEAREST).save(root / "preview-4x.png")
