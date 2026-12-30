"""Extract four conventional side-view brakes from the generated RGBA sheet."""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
ROWS = ((0, 350), (350, 700), (700, 1100), (1100, 1536))

with Image.open(HERE / 'source.png') as image:
    if image.mode != 'RGBA' or image.size != (1024, 1536):
        raise ValueError('Unexpected generated source')
    for index, (top, bottom) in enumerate(ROWS, 1):
        part = image.crop((0, top, image.width, bottom))
        # Remove the soft generation halo. Keep the dark material and ports.
        part.putalpha(part.getchannel('A').point(lambda a: 255 if a >= 220 else 0))
        box = part.getchannel('A').getbbox()
        if not box:
            raise ValueError(f'Empty source brake {index}')
        part.crop(box).save(HERE / f'brake-{index}.png')
