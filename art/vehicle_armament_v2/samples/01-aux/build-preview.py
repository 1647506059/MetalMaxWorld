from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
def candidate(name):
    source = Image.open(HERE / f'{name}-imagegen-source.png').convert('RGBA')
    mask = source.getchannel('A').point(lambda a: 255 if a >= 16 else 0)
    left, top, right, bottom = mask.getbbox()
    margin = 22
    left, top = max(0, left - margin), max(0, top - margin)
    right, bottom = min(source.width, right + margin), min(source.height, bottom + margin)
    crop = source.crop((left, top, right, bottom))
    size = (round(crop.width / 22), round(crop.height / 22))
    result = crop.resize(size, Image.Resampling.NEAREST)
    result.save(HERE / f'{name}-candidate.png')
    print(name, 'source', source.size, 'crop', (left, top, right, bottom), 'candidate', size)
    return result

gun = candidate('07')
atm = candidate('atm')
canvas = Image.open(HERE.parent / '55-mount-preview.png').convert('RGBA')
canvas.alpha_composite(gun, (180, 65))
canvas.alpha_composite(atm, (220, 84))
canvas.save(HERE / '01-full-loadout.png')
canvas.resize((1280,720), Image.Resampling.NEAREST).save(HERE / '01-full-loadout-4x.png')
canvas.resize((192,108), Image.Resampling.NEAREST).resize((768,432), Image.Resampling.NEAREST).save(HERE / '01-battle-scale-4x.png')
