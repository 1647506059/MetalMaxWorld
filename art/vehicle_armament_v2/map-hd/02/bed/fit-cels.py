"""Slice the pickup's map views and rear carrier from the same approved design."""
from pathlib import Path

from PIL import Image


folder = Path(__file__).resolve().parent
source = Image.open(folder / "source.png")
assert source.mode == "RGBA" and source.size == (1254, 1254)
sheet = Image.new("RGBA", (256, 64))
quadrants = [(0, 0, 600, 600), (600, 0, 1254, 600),
             (0, 600, 600, 1254), (600, 600, 1254, 1254)]
for index, box in enumerate(quadrants):
    tile = source.crop(box)
    tile.putalpha(tile.getchannel("A").point(lambda a: 255 if a >= 144 else 0))
    tile = tile.crop(tile.getbbox())
    # Match the body and wheelbase across turns, even when the far gun is occluded.
    scale = 60 / (478 if index in (1, 2) else 466)
    tile = tile.resize(tuple(round(n * scale) for n in tile.size), Image.Resampling.NEAREST)
    print(index, tile.size)
    sheet.paste(tile, (64 * index + (64 - tile.width) // 2, 62 - tile.height))

# North shows the top of the steel tip, with the bore facing away.
with Image.open(folder.parent / "north-source.png") as north:
    cap = north.crop((520, 147, 613, 255)).resize((4, 5), Image.Resampling.NEAREST)
    sheet.paste(cap, (192 + 18, 2))
sheet.save(folder / "directions.png")
sheet.resize((1024, 256), Image.Resampling.NEAREST).save(folder / "preview-4x.png")

# Cut the left-facing cargo-bed bracket and its sleeve up to the weapon socket.
# The selected gun contributes the remaining barrel, muzzle and firing point.
carrier = Image.new("RGBA", (1085 - 780, 372 - 290))
for x0, y0, x1, y1 in [
        (780, 329, 965, 359), (780, 325, 791, 363), (869, 324, 899, 363),
        (965, 316, 1001, 368), (972, 313, 1001, 371), (999, 297, 1067, 354),
        (1005, 291, 1060, 297), (1067, 316, 1078, 356), (1078, 322, 1084, 358)]:
    carrier.paste(source.crop((x0, y0, x1, y1)), (x0 - 780, y0 - 290))
carrier.resize((90, 24), Image.Resampling.NEAREST).save(folder / "carrier.png")

# Keep the original forward tube as a separate, removable 45 mm part.
barrel = Image.new("RGBA", (127, 40))
for box in [(662, 325, 698, 365), (698, 329, 764, 360), (764, 325, 789, 364)]:
    barrel.paste(source.crop(box), (box[0] - 662, box[1] - 325))
barrel.resize((37, 12), Image.Resampling.NEAREST).save(folder / "45.png")

# The upgrades have separate silhouettes. Preserve the aspect of each source.
with Image.open(folder / "modules.png") as modules:
    for name, y0, y1, width in (("55", 0, 300, 100), ("165t", 300, 610, 120),
                                ("165steel", 610, modules.height, 90)):
        part = modules.crop((0, y0, modules.width, y1))
        part.putalpha(part.getchannel("A").point(lambda a: 255 if a > 160 else 0))
        part = part.crop(part.getbbox())
        height = round(width * part.height / part.width)
        part.resize((width, height), Image.Resampling.BOX).save(folder / (name + ".png"))
