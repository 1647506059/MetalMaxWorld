"""Shared cuts for the pickup's turret-mounted battle guns and four map views."""
from functools import lru_cache
from pathlib import Path

from PIL import Image

from muzzle_brakes import standard_gun, profile, map_brake


HD = Path(__file__).resolve().parents[2] / 'art/vehicle_armament_v2/map-hd'
BED = HD / '02/bed'
TURRET = HD / '02/turret'
# Alignment is in the battle compositor's 320x180 coordinate system.
SOCKET = (189, 85)
POD_FOOT = (244, 97)

# Each entry picks a different drawing. The y coordinate is the centreline of
# its joint, not necessarily the centre of the sprite (e.g. high AA shrouds).
# Source, top, bottom, shaft y, fitted length, forward x on 320x180 canvas.
MODULES = {
    '43': ('light', 0, 173, 95, 98, 111),
    '44': ('light', 173, 334, 266, 101, 109),
    '45': ('light', 334, 484, 418, 102, 108),
    '46': ('light', 484, 631, 566, 111, 99),
    '47': ('light', 631, 788, 710, 111, 99),
    '48': ('light', 788, 944, 866, 107, 102),
    '49': ('light', 944, 1080, 1006, 114, 96),
    '4A': ('light', 1080, 1254, 1160, 111, 99),
    '4B': ('heavy', 0, 180, 117, 114, 96),
    '4C': ('heavy', 180, 362, 274, 117, 93),
    '4D': ('heavy', 362, 495, 425, 120, 90),
    '4F': ('heavy', 495, 660, 570, 120, 90),
    '52': ('heavy', 660, 822, 761, 118, 92),
    '50': ('heavy', 822, 985, 907, 121, 89),
    '53': ('heavy', 977, 1113, 1054, 123, 87),
    '54': ('heavy', 1113, 1254, 1188, 127, 83),
}
FIRST = {'41': ('45', 114), '42': ('55', 108), '4E': ('165t', 91), '51': ('165steel', 97)}


@lru_cache(maxsize=2)
def source(name):
    with Image.open(BED / (name + '-source.png')) as sheet:
        assert sheet.mode == 'RGBA' and sheet.size == (1254, 1254)
        return sheet.copy()


def barrel(number):
    """Return a native-size component and the anchor of the forward coupling."""
    if number in FIRST:
        filename, x = FIRST[number]
        with Image.open(BED / (filename + '.png')) as image:
            return image.copy(), x, image.height // 2
    sheet, top, bottom, axle, width, x = MODULES[number]
    cut = source(sheet).crop((0, top, 1254, bottom))
    # The flared 195 lip and the high 205 rear shoulder share a few rows of
    # whitespace, on opposite ends of the sheet.
    if number == '50':
        cut.paste((0, 0, 0, 0), (400, 977-top, 1254, bottom-top))
    elif number == '53':
        cut.paste((0, 0, 0, 0), (0, 0, 400, 989-top))
    cut.putalpha(cut.getchannel('A').point(lambda a: 255 if a >= 175 else 0))
    bbox = cut.getbbox()
    cut = cut.crop(bbox)
    scale = width / cut.width
    height = round(cut.height * scale)
    image = cut.resize((width, height), Image.Resampling.BOX)
    y = round((axle - top - bbox[1]) * scale)
    assert 0 < y < height and x+width in range(205, 213)
    return image, x, y


@lru_cache(maxsize=1)
def roof_guns():
    """Existing 07 and 09 ImageGen roof accessories, cut at map scale."""
    with Image.open(HD / '07/astra/directions.png') as sprite:
        short = sprite.crop((64+21, 3, 64+42, 12))
    # Isolate the overhead component from 07's full-resolution donor.
    with Image.open(HD / '07/imagegen-source.png') as source_image:
        down = source_image.crop((349, 173, 384, 272))
    for a,b,left,right in [(0,4,4,31),(40,58,6,29),(58,95,10,25),(95,99,12,24)]:
        down.paste((0,0,0,0), (0,a,left,b))
        down.paste((0,0,0,0), (right,a,down.width,b))
    down = down.resize((7,19), Image.Resampling.NEAREST)
    with Image.open(HD / '09/astra/sides.png') as sprite:
        long = sprite.crop((14,15,43,22))
        # The support is on the far right. Do not include the red turret lip.
        long.paste((0,0,0,0), (0,6,20,7))
    return [(short,down),(long,down)]



def cut(sheet, region, width):
    """Scale each source cut uniformly and remove the soft transparent halo."""
    with Image.open(TURRET / (sheet + '-source.png')) as source:
        tile = source.crop(region)
    tile.putalpha(tile.getchannel('A').point(lambda a: 255 if a >= 205 else 0))
    tile = tile.crop(tile.getbbox())
    return scaled(tile, width)


def scaled(image, width):
    h = round(image.height * width / image.width)
    fitted = image.resize((width,h),Image.Resampling.BOX)
    fitted.putalpha(fitted.getchannel('A').point(lambda a: 255 if a >= 100 else 0))
    return fitted


def chassis():
    return cut('closed',(300,40,1190,650),138)


def launcher(width):
    return cut('closed',(550,680,970,958),width)


def gun(number):
    """Align all barrels with the new turret. The 45 keeps its original collar."""
    part, _, joint = barrel(number)
    if number == '41':
        with Image.open(BED/'carrier.png') as fitting:
            stem = fitting.crop((0,10,52,22))
        light = Image.new('RGBA',(86,12))
        light.alpha_composite(stem,(34,0))
        light.alpha_composite(part.crop((0,0,part.width,11)))
        part=light
    fitted, (edge, axis) = standard_gun(part,number,joint)
    return fitted, SOCKET[0]-part.width, (edge,axis)


def bare_sheet():
    """One closed hull per heading. The cannon and pod never move its wheels."""
    strip=Image.new('RGBA',(256,64))
    quadrants = [(150,80,462,540),(640,107,1145,514),(85,732,603,1157),(760,681,1111,1172)]
    for col,(box,width,x,bottom) in enumerate(zip(quadrants,(32,49,49,34),(16,11,4,15),(58,62,62,62))):
        tile=cut('map',box,width)
        strip.paste(tile,(col*64+x,bottom-tile.height))
    return strip


@lru_cache(maxsize=1)
def accessories():
    down = cut('ends',(140,157,490,590),10)
    up = cut('ends',(765,157,1110,590),10)
    side = launcher(15)
    return (down,side,side.transpose(Image.Transpose.FLIP_LEFT_RIGHT),up)


def map_barrel(view, number):
    image, _, (_,joint) = gun(number)
    # Foreshorten the vertical views. Omit the vented section and use an
    # actual single-bore front and a plain rear cap instead of rotated vents.
    width = min(33,26+round((image.width-86)/6))
    part = scaled(image,width)
    axis = round(joint * part.height / image.height)
    style = profile(int(number,16))
    tip_piece = map_brake(style,(7,9,10,12)[style-1])
    # The side ports must survive the native map resolution.
    depth = max(axis,tip_piece.height//2)
    side = Image.new('RGBA',(width,depth+max(part.height-axis,(tip_piece.height+1)//2)))
    side.alpha_composite(part,(0,depth-axis))
    side.alpha_composite(tip_piece,(0,depth-tip_piece.height//2))
    view.alpha_composite(side,(64+34-width,31-depth))
    view.alpha_composite(side.transpose(Image.Transpose.FLIP_LEFT_RIGHT),(128+30,31-depth))
    cap_width = 5 if number<='44' else 6 if number<='4A' else 7
    front = cut('ends',(185,715,445,1180),cap_width)
    rear = cut('ends',(799,715,1074,1180),cap_width)
    tube=part.crop((round(width*.25),0,width,part.height))
    south=tube.transpose(Image.Transpose.ROTATE_90)
    north=south.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    tip=30+width
    view.alpha_composite(south,(32-axis,29))
    view.alpha_composite(front,(32-front.width//2,tip-front.height))
    top=8-(width-26)
    view.alpha_composite(north.crop((0,0,north.width,22-top-4)), (192+32-axis,top+4))
    view.alpha_composite(rear,(192+32-rear.width//2,top))
