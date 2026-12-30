"""Pack the retained two end views, matching launcher banks and revised sides."""
from pathlib import Path
from PIL import Image


root = Path(__file__).parent
sheet = Image.new("RGBA", (256, 64))
with Image.open(root / "overhead.png") as source:
    boxes = [(100, 60, 540, 570), (540, 100, 1220, 555),
             (40, 720, 740, 1170), (740, 620, 1170, 1210)]
    for i, box in enumerate(boxes):
        if i in (1, 2):
            continue
        sprite = source.crop(box)
        coverage = sprite.getchannel("A").point(lambda a: 255 if a >= 192 else 0)
        sprite.putalpha(coverage)
        sprite = sprite.crop(coverage.getbbox())
        factor = (56 if i == 0 else 62) / max(sprite.size)
        size = tuple(round(n * factor) for n in sprite.size)
        # Preserve small lights and the gaps between track shoes for a 32px field tile.
        cel = sprite.resize((size[0]*3, size[1]*3), Image.Resampling.BOX).resize(size, Image.Resampling.NEAREST)
        cel.putalpha(cel.getchannel("A").point(lambda a: 255 if a >= 119 else 0))
        # The port-side rack changes screen sides on the return journey.
        if i == 0:
            cel = cel.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        sheet.paste(cel, (i * 64 + (64 - size[0]) // 2, 62 - size[1]))
    # Use the same 3 x 2 bank for both ends. Keep each tube on a four-pixel
    # pitch so the openings survive the half-size field projection.
    end_plate = source.crop((836, 975, 910, 1023)).resize((12, 8), Image.Resampling.BOX)
    sheet.paste(end_plate, (192 + 19, 40))
    sheet.paste(end_plate, (37, 12))
with Image.open(root / "astra/sides.png") as sides:
    assert sides.size == (128, 64) and sides.mode == "RGBA"
    sheet.paste(sides, (64, 0))
sheet.save(root / "directions.png")
sheet.resize((1024, 256), Image.Resampling.NEAREST).save(root / "preview-4x.png")
