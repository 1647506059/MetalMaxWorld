"""Pack the west source using the same alpha and pixel sampling as ../fit-cels.py."""
from pathlib import Path

from PIL import Image

root = Path(__file__).parent
with Image.open(root / "source-west.png") as source:
    sprite = source.convert("RGBA")
    coverage = sprite.getchannel("A").point(lambda a: 255 if a >= 192 else 0)
    sprite.putalpha(coverage)
    sprite = sprite.crop(coverage.getbbox())
    factor = 60 / max(sprite.size)
    size = tuple(round(n * factor) for n in sprite.size)
    cel = sprite.resize((size[0] * 3, size[1] * 3), Image.Resampling.BOX)
    cel = cel.resize(size, Image.Resampling.NEAREST)
    cel.putalpha(cel.getchannel("A").point(lambda a: 255 if a >= 119 else 0))

west = Image.new("RGBA", (64, 64))
west.paste(cel, ((64 - size[0]) // 2, 62 - size[1]))
east = west.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
sheet = Image.new("RGBA", (128, 64))
sheet.paste(west, (0, 0))
sheet.paste(east, (64, 0))
sheet.save(root / "sides.png")
sheet.resize((512, 256), Image.Resampling.NEAREST).save(root / "preview-4x.png")
