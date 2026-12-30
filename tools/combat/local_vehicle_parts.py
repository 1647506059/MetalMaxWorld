"""Fit the two chapter-only items from the archived Arcstep and Fieldhaven art.

All dimensions below are in the same 320x180 coordinates as the battle
compositor. A folded-joint barrel rests against the mantlet, a roof pod rests
on its bottom rail. Never use a base game's source ID for a local item.
"""
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops

from muzzle_brakes import FOLD, standard_gun
from sandcrest import scaled

RIVETER = 'item.bridge.riveter'
ART = Path(__file__).resolve().parents[2]/'art/vehicle_armament_v2/local-parts'

# Gun axis and rear contact (x, y, width), then the center of the roof rail
# (x, bottom inclusive, width). The gun slightly overlaps the supporting armor.
FITTINGS = {
    'vehicle.reclaimed_tank':    ((168,89,85),  (212,71,33)),
    'vehicle.workshop.sandlark': ((189,85,92),  (205,76,26)),
    'vehicle.workshop.sluice':   ((182,75,45),  (158,90,21)),
    'vehicle.workshop.reed':     ((165,107,56), (208,117,25)),
    'vehicle.workshop.railskate':((153,120,61), (186,99,26)),
    'vehicle.workshop.wayfarer': ((160,116,67), (207,100,26)),
    'vehicle.workshop.sandfin':  ((208,111,81), (227,98,25)),
    'vehicle.workshop.stonework':((153,104,67), (193,82,25)),
    'vehicle.workshop.redfang':  ((161,121,63), (238,113,28)),
}


@lru_cache(maxsize=2)
def source(item):
    if item==FOLD:
        # Replace the original end shroud with the project's regular brake.
        name, box, axis = '05-arcstep.png', (275,0,1254,450), 245
    elif item==RIVETER:
        name, box, axis = '03-fieldhaven.png', (0,500,1024,1024), 766
    else:
        raise ValueError(item)
    with Image.open(ART/name) as sheet:
        raw=sheet.crop(box)
    raw.putalpha(raw.getchannel('A').point(lambda a: 255 if a>=205 else 0))
    bounds=raw.getbbox()
    return raw.crop(bounds), axis-box[1]-bounds[1]


def fitting(item, socket):
    x,y,width = socket
    sample,axis = source(item)
    part = scaled(sample,width)
    center=round(axis*part.height/sample.height)
    if item==FOLD:
        part, muzzle = standard_gun(part,FOLD,center)
        return part, x-width, y-center, muzzle
    # The tank-facing end of the rail is behind the center of the housing.
    rail=part.getchannel('A').crop((0,part.height-1,width,part.height)).getbbox()
    edge=part.getchannel('A').crop((0,center,width,center+1)).getbbox()[0]
    return part, x-(rail[0]+rail[2])//2, y-part.height+1, (edge,center)


def mount_local_parts(model_id, model, add, support):
    for item, socket in zip((FOLD,RIVETER),FITTINGS[model_id]):
        part,x,y,(mx,my)=fitting(item,socket)
        if part.getpixel((mx,my))[3]<128:
            raise ValueError(f'Invisible muzzle on {model_id}/{item}')
        base=support.crop((x,y,x+part.width,y+part.height))
        if not ImageChops.multiply(base.getchannel('A'),part.getchannel('A')).getbbox():
            raise ValueError(f'Floating mount on {model_id}/{item}')
        model['parts'][item]=add(part,x,y,(x+mx,y+my))
