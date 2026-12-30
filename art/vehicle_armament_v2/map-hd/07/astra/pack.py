"""Slice the roof accessory from 07's existing ImageGen source. Keep the vehicle untouched."""
from pathlib import Path
from PIL import Image

root = Path(__file__).parent
source = Image.open(root.parent / 'imagegen-source.png').convert('RGBA')
base = Image.open(root.parent / 'directions.png').convert('RGBA')
sheet = base.copy()

def slice_part(box, spans, size):
    piece = source.crop(box)
    # Keep only the gun, excluding the turret edge below the side view and
    # the burgundy roof beside the barrel in the overhead view.
    for top, bottom, left, right in spans:
        piece.paste((0, 0, 0, 0), (0, top, left, bottom))
        piece.paste((0, 0, 0, 0), (right, top, piece.width, bottom))
    piece.putalpha(piece.getchannel('A').point(lambda a: 255 if a >= 128 else 0))
    return piece.resize(size, Image.Resampling.NEAREST)

side = slice_part((910,178,1016,222), [(34,37,37,105),(37,44,56,104)], (21,9))
vertical = slice_part((349,173,384,272), [(0,4,4,31),(40,58,6,29),
                                           (58,95,10,25),(95,99,12,24)], (7,19))
# Remove just the old rear-deck accessory above the original deck line.
sheet.paste((0,0,0,0), (64+50,22,64+59,26))
sheet.paste((0,0,0,0), (128+5,22,128+14,26))
sheet.alpha_composite(side, (64+21,3))
sheet.alpha_composite(side.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (128+22,3))
sheet.alpha_composite(vertical, (36,11))
sheet.alpha_composite(vertical.transpose(Image.Transpose.FLIP_TOP_BOTTOM), (192+36,19))
for i in range(4):
    box = (64*i,0,64*i+64,64)
    frame = sheet.crop(box)
    x,y,right,bottom = frame.getchannel('A').getbbox()
    assert bottom == 62 and right-x <= 60 and bottom-y <= 60
    assert frame.crop((0,38,64,64)).tobytes() == base.crop((64*i,38,64*i+64,64)).tobytes()
    print(i, frame.getbbox())
sheet.save(root / 'directions.png')
preview = Image.new('RGBA', sheet.size, '#141b20')
preview.alpha_composite(sheet)
preview.convert('RGB').resize((1024,256), Image.Resampling.NEAREST).save(root / 'preview-4x.png')
