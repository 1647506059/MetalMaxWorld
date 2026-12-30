"""Rebuild the 08 weapon-free map frames from the original and edited artwork."""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
QUADS = ((0, 0, 540, 725), (540, 0, 1085, 725),
         (1085, 0, 1630, 725), (1630, 0, 2170, 725))
TARGETS = ((8, 8, 56, 62), (13, 27, 62, 62),
           (2, 27, 51, 62), (10, 8, 53, 62))
REGIONS = (
    ((17, 0, 46, 18), (25, 16, 38, 34), (28, 39, 37, 64)),
    ((0, 33, 25, 43), (31, 22, 41, 34), (49, 29, 63, 43)),
    ((39, 33, 64, 43), (23, 22, 33, 34), (1, 29, 15, 43)),
    ((27, 0, 37, 22), (24, 18, 38, 32), (21, 34, 43, 49)),
)

with Image.open(HERE / 'source.png') as generated, Image.open(HERE / 'before.png') as drive:
    assert generated.mode == 'RGBA' and generated.size == (2170, 725)
    assert drive.mode == 'RGBA' and drive.size == (256, 128)
    original = drive.crop((0, 0, 256, 64))
    result = original.copy()
    for col, (quad, target, regions) in enumerate(zip(QUADS, TARGETS, REGIONS)):
        sample = generated.crop(quad)
        sample.putalpha(sample.getchannel('A').point(lambda a: 255 if a >= 210 else 0))
        sample = sample.crop(sample.getbbox()).resize(
            (target[2] - target[0], target[3] - target[1]), Image.Resampling.NEAREST)
        replacement = Image.new('RGBA', (64, 64))
        replacement.paste(sample, target[:2])
        for x0, y0, x1, y1 in regions:
            result.paste(replacement.crop((x0, y0, x1, y1)), (64 * col + x0, y0))
    for col in (1, 2):
        box = (64 * col, 49, 64 * (col + 1), 64)
        assert result.crop(box).tobytes() == original.crop(box).tobytes()
    for col, (left, right) in ((0, ((8, 16), (48, 56))), (3, ((10, 18), (45, 53)))):
        for a, b in (left, right):
            box = (64 * col + a, 16, 64 * col + b, 64)
            assert result.crop(box).tobytes() == original.crop(box).tobytes()
    result.save(HERE / 'hull.png')
    result.resize((1024, 256), Image.Resampling.NEAREST).save(HERE / 'preview-4x.png')
