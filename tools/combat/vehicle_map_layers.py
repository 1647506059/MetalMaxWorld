"""Pack aligned map layers from the chapter's reviewed body, barrel and accessory art."""
import csv
import json
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops

import sandcrest
from muzzle_brakes import FOLD, map_brake, profile
from local_vehicle_parts import RIVETER

ROOT = Path(__file__).resolve().parents[2]
V1 = ROOT / 'client/assets/resources/gameplay/v1'
HD = sandcrest.HD
# Unnumbered items keep their own identifiers. No equipment codes are invented.
MAIN = (*range(0x41,0x55), FOLD)
SPECIAL = tuple(range(0x55,0x65))
SECONDARY = (*range(0x65,0x75), RIVETER)
AUX = SPECIAL + SECONDARY
HULL_STRIDE = 2 + len(MAIN)
AUX_STRIDE = len(AUX)
BANDS = ((0, 10, 10, 28), (12, 0, 0, 8))
# Down, west, east, up. The bearing is the last pixel of the barrel inside
# the mantlet. The roof and rear tuples specify feet for profiles, centers for ends.
SOCKETS = {
    '01': ((32,25),(24,19),(38,17),(32,14)),
    '02': ((32,29),(34,31),(30,31),(32,22)),
    '03': ((33,24),(25,20),(40,19),(31,15)),
    '04': ((31,34),(28,37),(34,38),(31,23)),
    '05': ((32,39),(17,26),(47,26),(31,18)),
    '06': ((31,38),(18,28),(46,28),(31,19)),
    '07': ((32,35),(20,25),(44,25),(32,21)),
    '08': ((32,38),(24,38),(40,38),(32,18)),
    '09': ((32,35),(23,33),(41,33),(32,21)),
}
ROOF = {
    '01': ((41,21),(36,10),(28,10),(23,20)),
    '02': ((38,27),(39,28),(25,28),(25,25)),
    '03': ((23,21),(19,29),(45,29),(41,19)),
    '04': ((38,27),(42,31),(22,31),(24,28)),
    '05': ((24,26),(29,16),(35,16),(39,24)),
    '06': ((39,26),(33,21),(31,21),(23,27)),
    '07': ((39,21),(35,9),(29,9),(40,27)),
    '08': ((37,25),(36,29),(28,29),(25,26)),
    '09': ((23,24),(35,26),(29,26),(40,25)),
}
REAR = {
    '01': ((23,10),(52,25),(12,25),(41,40)),
    '02': ((32,9),(55,32),(9,32),(32,47)),
    '03': ((39,10),(51,21),(13,21),(24,40)),
    '04': ((24,17),(53,34),(11,34),(38,48)),
    '05': ((41,10),(50,33),(14,33),(23,40)),
    '06': ((24,10),(50,32),(14,32),(39,44)),
    '07': ((24,10),(54,31),(10,31),(24,43)),
    '08': ((25,13),(53,36),(11,36),(38,41)),
    '09': ((42,14),(53,34),(11,34),(23,44)),
}


def block(k, height):
    x, y = k % 8 * 256, k // 8 * height
    return (x, y, x + 256, y + height)


def index(number, source):
    model = int(number)-1
    if source in MAIN:
        return model*HULL_STRIDE+2+MAIN.index(source)
    return model*AUX_STRIDE+AUX.index(source)


def stamp(view, image, x, y):
    """A bad crop must not bleed into a neighboring direction or atlas row."""
    a,b,c,d = image.getbbox()
    if a+x<0 or b+y<0 or c+x>view.width or d+y>view.height:
        raise ValueError(f'Part at {(x,y)} {image.getbbox()} crosses {view.size}')
    view.alpha_composite(image,(x,y))


def scaled(image,width):
    # Premultiplied filtering keeps narrow bright collars on a dark shaft.
    size=width,max(1,round(image.height*width/image.width))
    result=image.resize(size,Image.Resampling.BOX)
    # A 1px barrel or cable may only cover a fraction of its output pixel.
    result.putalpha(result.getchannel('A').point(lambda a: 255 if a>=50 else 0))
    return result


@lru_cache(maxsize=12)
def end_piece(north,width):
    region = (799,715,1074,1180) if north else (185,715,445,1180)
    return sandcrest.cut('ends',region,width)


def readable_tube(layer, vertical):
    """Preserve the barrel when nearest filtering samples one in two texels."""
    if vertical:
        layer=layer.transpose(Image.Transpose.TRANSPOSE)
    mask=layer.getchannel('A')
    for x in range(layer.width):
        line=mask.crop((x,0,x+1,layer.height)).getbbox()
        if not line or line[3]-line[1]!=1:
            continue
        y=line[1]
        # Snap subpixel shaft coverage to two adjacent texels. Do not widen
        # the whole part or move either endpoint (muzzle and socket).
        layer.paste(layer.crop((x,y,x+1,y+1)),(x,y+1 if y%2==0 else y-1))
    if vertical:
        return layer.transpose(Image.Transpose.TRANSPOSE)
    return layer


def barrel(number, code, original, joint):
    if number=='02' and code!=FOLD:
        view=Image.new('RGBA',(256,64))
        sandcrest.map_barrel(view,f'{code:02X}')
        for col in range(4):
            part=view.crop((col*64,0,col*64+64,64))
            view.paste(readable_tube(part,col in (0,3)),(col*64,0))
        return view
    sockets=SOCKETS[number]
    result=Image.new('RGBA',(256,64))
    # Main gun shapes are the actual model-specific battle parts, including
    # their own collars and breeches. Reserve the same rim on both sides.
    style=profile(code)
    for col,(x,y) in enumerate(sockets):
        view=Image.new('RGBA',(64,64))
        if col in (1,2):
            available = (x if col==1 else 64-x)-1
            reach = max(10,available - (5,3,1,0)[style-1])
            if code==0x4E and number in ('08','09'):
                reach=available
            part=scaled(original,reach)
            axis=min(part.height-1,round(joint*part.height/original.height))
            brake=map_brake(style,min((7,9,10,12)[style-1],reach//2+2))
            top=max(axis,brake.height//2)
            weapon=Image.new('RGBA',(reach,top+max(part.height-axis,brake.height-brake.height//2)))
            weapon.alpha_composite(part,(0,top-axis))
            weapon.alpha_composite(brake,(0,top-brake.height//2))
            if col==2:
                weapon=weapon.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            stamp(view,weapon,x-reach if col==1 else x,y-top)
        else:
            # Separate sight lines: a single bore facing the camera and the
            # plain top of the same cuff when looking toward the horizon.
            north=col==3
            available=y-1 if north else 63-y
            reach=max(10,available-(3,2,1,0)[style-1]) if north else min(31,available)-(5,3,1,0)[style-1]
            width=min((5,6,7,7)[style-1],max(4,reach//2))
            cap=end_piece(north,width)
            if north:
                # Do not hide the jacket behind the long shank of the end piece.
                cap=cap.crop((0,0,cap.width,min(cap.height,reach-5,round(width*1.12))))
            # Omit the side ports completely. Only the neck, jacket and
            # breech are visible between the cap and the turret.
            neck=original.crop((round(original.width*.25),0,original.width,original.height))
            tube=scaled(neck,max(5,reach-cap.height//2))
            axis=min(tube.height-1,round(joint*tube.height/original.height))
            tube=tube.transpose(Image.Transpose.ROTATE_90)
            if north:
                tube=tube.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            stamp(view,tube,x-axis,y-tube.height if north else y)
            stamp(view,cap,x-width//2,y-reach if north else y+reach-cap.height)
        result.paste(readable_tube(view,col in (0,3)),(col*64,0))
    return result


# Keep the original canted pod and its directional end plates with the
# corresponding item, so they disappear when that item is removed.
POD_CUTS = {
    ('05',0x56): ((36,2,46,19),(39,13,57,31),(7,13,25,31),(18,28,29,48)),
    ('08',0x56): ((26,0,39,13),(49,29,63,43),(1,29,15,43),(21,34,43,49)),
    ('09',0x55): ((36,5,47,21),(46,25,61,39),(3,25,18,39),(18,37,33,50)),
}


@lru_cache(maxsize=3)
def fitted_pod(number,code):
    strip=Image.new('RGBA',(256,32))
    with Image.open(HD/number/'mounts/before.png') as before:
        for col,(x,y,r,b) in enumerate(POD_CUTS[number,code]):
            x+=col*64
            strip.paste(before.crop((x,y,col*64+r,b)),(x,y-BANDS[0][col]))
    return strip


def auxiliary(number,code,source):
    secondary=code in SECONDARY
    seats=ROOF[number] if secondary else REAR[number]
    bands=BANDS[int(secondary)]
    strip=Image.new('RGBA',(256,32))
    src=source.crop(source.getbbox())
    for col,(x,y) in enumerate(seats):
        piece=Image.new('RGBA',(64,32))
        y-=bands[col]
        if (number,code) in POD_CUTS and (number=='05' or col in (0,3)):
            piece=fitted_pod(number,code).crop((col*64,0,col*64+64,32))
        elif number=='02' and code in (0x65,0x66) and (col in (1,2) or code==0x65):
            left,down=sandcrest.roof_guns()[SECONDARY.index(code)]
            if col in (1,2):
                part=left if col==1 else left.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                stamp(piece,part,42-left.width if col==1 else 22,20)
            else:
                part=down if col==0 else down.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
                stamp(piece,part,35 if col==0 else 22,6 if col==0 else 8)
        elif col in (1,2):
            if secondary:
                width=min((19,23,20,22,18,21,21,16,18,22,16,21,24,19,22,18,18)[SECONDARY.index(code)],
                          round((x if col==1 else 64-x)*1.15),round(src.width*y/src.height))
                part=scaled(src,width)
                left=x-round(width*.78)
                if col==2:
                    left=x-(width-round(width*.78))
            else:
                width=min((17,15,14,16,17,14,17,15,14,17,17,19,15,15,17,17)[code-0x55],
                          round(src.width*y/src.height))
                part=scaled(src,width)
                left=x-part.width//2
            if col==2:
                part=part.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            stamp(piece,part,max(1,min(left,63-part.width)),y-part.height)
        else:
            if code==0x55:
                part=sandcrest.accessories()[col]
            else:
                # Use the actual cut for each make. For canted pods discard
                # the support foot before aligning their long axis to travel.
                if secondary:
                    span=(15,18,16,17,15,17,18,14,15,17,14,17,19,16,18,15,14)[SECONDARY.index(code)]
                    part=scaled(src,span).transpose(Image.Transpose.ROTATE_90)
                else:
                    case=src.crop((0,0,src.width,max(1,round(src.height*.83))))
                    case=case.rotate(24,Image.Resampling.NEAREST,expand=True)
                    case=case.crop(case.getbbox())
                    part=scaled(case,14).transpose(Image.Transpose.ROTATE_90)
                if col==3:
                    part=part.transpose(Image.Transpose.ROTATE_180)
            stamp(piece,part,x-part.width//2,max(0,min(y-part.height//2,32-part.height)))
        strip.paste(piece,(col*64,0))
    return strip


# Trim old barrels in clear space. The narrow strip below the south mantlet
# uses a matching piece of the same vehicle's hood or deck.
PROFILES = {
    '01': ((18,14,23),(16,13,22)),
    '03': ((15,17,24),(15,16,23)),
    '04': ((10,35,39),(10,35,40)),
    '05': ((9,23,29),(9,23,29)),
    '06': ((12,25,31),(12,25,31)),
    '07': ((12,21,28),(12,21,28)),
}
# Left edge, start, right edge, end of front deck patch, donor x and last
# clear row ahead of the north-facing mantlet. Never move the chassis itself.
DECKS = {
    '03': (30,27,37,39,37,11),
    '04': (29,37,34,62,34,14),
    '05': (29,43,35,62,35,14),
    '06': (28,42,35,62,35,13),
    '07': (29,38,35,61,35,14),
}


def remove_permanent_barrel(number,base):
    if number not in PROFILES:
        return base
    strip=base.copy()
    for row in range(0,base.height,64):
        for col,(end,a,b) in enumerate(PROFILES[number],1):
            x=64 if col==1 else 192-end
            strip.paste((0,0,0,0),(x,row+a,x+end,row+b))
            if number=='03':
                x=64 if col==1 else 171
                strip.paste((0,0,0,0),(x,row+17,x+21,row+22))
        if number=='01':
            strip.paste((0,0,0,0),(192+27,row,192+37,row+7))
        else:
            left,top,right,end,donor,clear=DECKS[number]
            strip.paste(base.crop((donor,top,donor+right-left,end)),(left,top))
            strip.paste((0,0,0,0),(192+27,0,192+37,clear))
    return strip


def make_layers(assembly, atlas, equipment, hulls):
    count=len(assembly['vehicles'])
    guns=Image.new('RGBA',(2048,((HULL_STRIDE*count+7)//8)*64))
    aux=Image.new('RGBA',(2048,((AUX_STRIDE*count+7)//8)*32))
    for i,model in enumerate(assembly['vehicles'].values()):
        number=f'{i+1:02}'
        if number not in hulls:
            continue
        for j in range(2):
            guns.paste(hulls[number].crop((0,j*64,256,j*64+64)),block(i*HULL_STRIDE+j,64))
        for code in MAIN+AUX:
            item=equipment[code]['id']
            piece=model['parts'][item]
            f=piece['frame']
            source=atlas.crop((f['x'],f['y'],f['x']+f['w'],f['y']+f['h']))
            k=index(number,code)
            if code in MAIN:
                view=barrel(number,code,source,piece['muzzle']['y']-piece['y'])
                guns.paste(view,block(k,64))
            else:
                view=auxiliary(number,code,source)
                aux.paste(view,block(k,32))
            for col in range(4):
                if view.crop((col*64,0,col*64+64,view.height)).getbbox() is None:
                    raise ValueError(f'Empty attachment {number}/{code}/{col}')
        validate(number,guns,aux)
    return guns,aux


def validate(number,guns,aux):
    """A missing mount pixel or an accidental repeated crop fails the publish."""
    body=guns.crop(block((int(number)-1)*HULL_STRIDE,64)).getchannel('A')
    for group,height,atlas in ((MAIN,64,guns),(SPECIAL,32,aux),(SECONDARY,32,aux)):
        unique=[set() for _ in range(4)]
        for code in group:
            strip=atlas.crop(block(index(number,code),height))
            for col in range(4):
                cell=strip.crop((col*64,0,col*64+64,height))
                unique[col].add(cell.tobytes())
                y=0 if group==MAIN else BANDS[int(group==SECONDARY)][col]
                base=body.crop((col*64,y,col*64+64,y+height))
                if not ImageChops.multiply(base,cell.getchannel('A')).getbbox():
                    raise ValueError(f'Floating mount for {number}/{code}/{col}')
                if col in (0,3):
                    cell=cell.transpose(Image.Transpose.ROTATE_90)
                if group==MAIN:
                    for size in (32,48):
                        sampled=cell.resize((size,size),Image.Resampling.NEAREST)
                        span=sampled.crop(sampled.getbbox())
                        if any(not span.crop((x,0,x+1,span.height)).getbbox() for x in range(span.width)):
                            raise ValueError(f'Broken shaft at {size}px for {number}/{code}/{col}')
                span=cell.crop(cell.getbbox())
                if any(not span.crop((x,0,x+1,span.height)).getbbox() for x in range(span.width)):
                    raise ValueError(f'Disconnected part for {number}/{code}/{col}')
        if any(len(cuts)!=len(group) for cuts in unique):
            raise ValueError(f'Duplicate map layer for {number}/{group[0]:X}')


def assemble(guns,aux,number,main,secondary=None,special=None):
    """Read exactly the runtime regions, including the two suspension phases."""
    result=Image.new('RGBA',(256,128))
    for phase in range(2):
        frame=guns.crop(block((int(number)-1)*HULL_STRIDE+phase,64))
        for code in (special,main,secondary):
            if not code:
                continue
            k=index(number,code)
            if code in MAIN:
                frame.alpha_composite(guns.crop(block(k,64)))
            else:
                layer=aux.crop(block(k,32))
                for col,y in enumerate(BANDS[int(code in SECONDARY)]):
                    frame.alpha_composite(layer.crop((col*64,0,col*64+64,32)),(col*64,y))
        result.paste(frame,(0,phase*64))
    return result


def data():
    assembly=json.loads((V1/'tank-animations.json').read_text(encoding='utf-8'))['meta']['battleAssembly']
    with (ROOT/'client/config/chapter01/vehicle-equipment.tsv').open(encoding='utf-8-sig') as file:
        equipment={int(r['sourceId'],16) if r['sourceId'] else r['id']:r
                   for r in csv.DictReader(file,delimiter='\t')
                   if r['slot'] in ('mainGun','secondaryGun','special')}
    assert len(assembly['vehicles'])==9 and set(equipment)==set(MAIN+AUX)
    for slot,codes in (('mainGun',MAIN),('secondaryGun',SECONDARY),('special',SPECIAL)):
        assert all(equipment[code]['slot']==slot for code in codes)
    return assembly,equipment
