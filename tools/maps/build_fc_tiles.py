"""Export the current Rust River town from its editable TMJ and FC tileset.

Native pixel recipes remain available to shared authoring tools. Export never
redraws the existing 411 tiles or reconstructs the retired finite world map.
"""
from __future__ import annotations
import argparse
import importlib.util
import json
import math
import random
import hashlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
DEST=ROOT/'client/assets/maps/r01_fc'
ART=ROOT/'art/region01_fc'
VERSION='r01.fc.1'
spec=importlib.util.spec_from_file_location('r01_map_export',Path(__file__).with_name('build_region01.py'))
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)

# A single console-inspired art palette. This is not a claim of NES PPU compliance.
P={
    'k':(16,16,24,255),'d':(64,64,80,255),'m':(128,128,136,255),'l':(188,188,188,255),
    'w':(252,252,240,255),'s':(248,216,120,255),'t':(232,184,88,255),'o':(216,144,56,255),
    'b':(136,80,32,255),'r':(184,48,24,255),'h':(240,88,24,255),'g':(64,168,0,255),
    'f':(0,80,0,255),'u':(0,80,248,255),'c':(112,216,248,255),'v':(0,112,184,255),
    '.':(0,0,0,0),
}
NATIVE={}
OBJECTS={}


def new(w=16,h=16):return Image.new('RGBA',(w,h),P['.'])
def color(k):return P[k]
def draw(im):return ImageDraw.Draw(im)


def block_image(im,scale):
    """Publish a freshly-authored pixel matrix as hard, identical square blocks."""
    w,h=im.size;pixels=list(im.getdata());out=Image.new('RGBA',(w*scale,h*scale))
    out.putdata([pixels[(y//scale)*w+x//scale] for y in range(h*scale) for x in range(w*scale)])
    return out


def save_cells(name,im):
    OBJECTS[name]=im
    w,h=im.size;pixels=list(im.getdata())
    assert w%16==h%16==0
    for y in range(h//16):
        for x in range(w//16):
            cell=new();cell.putdata([pixels[(y*16+dy)*w+x*16+dx] for dy in range(16) for dx in range(16)])
            NATIVE[f'{name}_{x}_{y}']=cell


def ground(kind,variant):
    key={'sand':'s','concrete':'l','scrap':'o','water':'u','grass':'g'}[kind]
    im=Image.new('RGBA',(16,16),P[key]);d=draw(im);rng=random.Random(f'fc:{kind}:{variant}')
    if kind in ['sand','scrap']:
        for _ in range(5):
            x,y=rng.randrange(3,13),rng.randrange(3,13)
            d.point((x,y),fill=P['b' if kind=='scrap' else 'o'])
        if variant==3:d.line((8,6,9,6),fill=P['b'])
    elif kind=='grass':
        for x,y in [(3,4),(10,10),(6,13)]:
            x=(x+variant)%11+2;y=(y+variant*2)%11+2
            d.line((x-1,y-1,x,y,x+1,y-1),fill=P['f'])
    elif kind=='water':
        for x,y in [(2,3),(8,10)]:
            y=(y+variant*2)%12+2
            d.line((x,y,x+2,y),fill=P['c']);d.point((x+3,y-1),fill=P['w'])
    else:
        d.line((0,0,15,0),fill=P['m'])
        if variant%2:d.line((7,0,7,6,5,8),fill=P['m'])
        if variant==2:d.line((0,12,15,12),fill=P['m'])
    return im


def road(mask,trail=False):
    im=Image.new('RGBA',(16,16),P['t' if not trail else 'o']);d=draw(im)
    for bit,box,line in [(1,(0,0,15,0),(0,1,15,1)),(2,(15,0,15,15),(14,0,14,15)),(4,(0,15,15,15),(0,14,15,14)),(8,(0,0,0,15),(1,0,1,15))]:
        if mask&bit:d.rectangle(box,fill=P['.']);d.line(line,fill=P['o' if not trail else 'b'])
    for x,y in [(5,5),(10,12)]:d.point((x,y),fill=P['s' if not trail else 't'])
    return im


def rock(variant):
    im=new();d=draw(im)
    d.polygon([(0,14),(1,9),(4,6),(6,2),(8,1),(10,5),(13,7),(15,12),(15,15)],fill=P['k'])
    d.polygon([(2,13),(5,7),(7,3),(9,7),(11,8),(13,13)],fill=P['m' if variant%2 else 'b'])
    d.line((5,8,7,4,8,7),fill=P['l' if variant%2 else 't'])
    d.line((3,14,6,14),fill=P['d' if variant%2 else 'o'])
    return im


def prop(name):
    im=new();d=draw(im)
    if name=='fence_h':
        d.rectangle((0,7,15,12),fill=P['k']);d.line((0,7,15,7),fill=P['l'])
        for x in range(0,16,4):d.line((x,8,x+3,11),fill=P['m'])
        d.line((1,5,1,14),fill=P['l']);d.line((2,5,2,14),fill=P['d'])
    elif name=='fence_v':
        d.rectangle((6,0,10,15),fill=P['k']);d.line((6,0,6,15),fill=P['l'])
        for y in range(0,16,4):d.line((7,y,9,y+2),fill=P['m'])
    elif name=='barrel':
        d.rectangle((4,3,11,13),fill=P['k']);d.rectangle((5,4,10,12),fill=P['r']);d.line((5,4,9,4),fill=P['h'])
        d.line((4,7,11,7),fill=P['k']);d.line((4,11,11,11),fill=P['k']);d.point((6,5),fill=P['s'])
    elif name=='crate':
        d.rectangle((2,3,13,14),fill=P['k']);d.rectangle((3,4,12,13),fill=P['b'])
        d.rectangle((4,5,11,12),outline=P['t']);d.line((4,5,11,12),fill=P['t'])
    elif name=='scrap':
        d.rectangle((1,9,14,14),fill=P['k']);d.rectangle((2,6,7,12),fill=P['r']);d.rectangle((8,3,12,11),fill=P['m'])
        d.line((3,6,6,6),fill=P['t']);d.rectangle((5,9,10,13),fill=P['k']);d.point((7,10),fill=P['l'])
    elif name=='shrub':
        d.polygon([(2,12),(2,8),(5,6),(7,8),(10,5),(13,8),(14,13)],fill=P['f'])
        d.line((4,9,5,8,6,9),fill=P['g']);d.line((9,9,10,7,11,9),fill=P['g'])
    elif name=='dead_tree':
        d.line((8,14,8,4,5,1),fill=P['k'],width=2);d.line((8,8,3,5,1,5),fill=P['b']);d.line((8,5,12,2,14,2),fill=P['b'])
    elif name=='sign':
        d.rectangle((7,6,8,14),fill=P['k']);d.rectangle((2,2,13,7),fill=P['k']);d.rectangle((3,3,12,6),fill=P['t'])
        d.line((5,4,10,4),fill=P['k']);d.point((9,3),fill=P['k']);d.point((9,5),fill=P['k'])
    elif name=='lamp':
        d.line((7,14,7,3,12,3),fill=P['k']);d.line((8,14,8,4,12,4),fill=P['m']);d.rectangle((10,4,13,5),fill=P['s'])
    elif name=='oil':
        d.line((2,10,11,10),fill=P['d'],width=2);d.line((6,8,12,8),fill=P['d'])
    elif name=='grass':
        for x,y in [(3,8),(10,11)]:d.line((x-1,y-1,x,y,x+1,y-2),fill=P['f'])
    elif name=='parking':d.line((0,15,0,0,14,0),fill=P['s'])
    return im


def buildings():
    specs=[('factory',10,6,'m',True),('equipment',5,5,'v',False),('tools',5,5,'r',False),
           ('guild',6,5,'v',False),('father',7,5,'r',True),('vehicle',7,5,'g',True),('house',4,4,'b',False)]
    for name,tw,th,roof,garage in specs:
        W,H=tw*16,th*16;im=new(W,H);d=draw(im);ywall=H-15
        d.rectangle((1,3,W-3,H-2),fill=P['k']);d.rectangle((2,4,W-4,ywall),fill=P[roof])
        for x in range(5,W-5,8):d.line((x,5,x,ywall-1),fill=P['k'])
        d.line((3,4,W-5,4),fill=P['l' if roof in ['m','v'] else 'o'])
        d.rectangle((3,ywall+2,W-5,H-4),fill=P['s']);d.line((3,H-3,W-5,H-3),fill=P['b'])
        for x in range(8,W-8,18):d.rectangle((x,H-12,x+5,H-8),fill=P['k']);d.line((x,H-12,x+5,H-12),fill=P['m'])
        cx=W//2;dw=16 if garage else 8
        d.rectangle((cx-dw//2,H-15,cx+dw//2,H-3),fill=P['k'])
        if garage:
            d.rectangle((cx-dw//2+1,H-14,cx+dw//2-1,H-11),fill=P['d'])
            d.line((cx-dw//2,H-16,cx+dw//2,H-16),fill=P['t'])
        else:d.rectangle((cx-2,H-11,cx+2,H-4),fill=P['b'])
        # Sign icons are pixel shapes, never text baked into the atlas.
        sy=ywall-10;d.rectangle((cx-7,sy,cx+7,sy+8),fill=P['k']);d.rectangle((cx-6,sy+1,cx+6,sy+7),fill=P['s'])
        if name=='father':
            d.line((cx-3,sy+6,cx+3,sy+2),fill=P['k'],width=2);d.line((cx+1,sy+2,cx+4,sy+2),fill=P['k'])
        elif name=='equipment':
            d.line((cx-4,sy+2,cx+3,sy+6),fill=P['k']);d.line((cx+3,sy+2,cx-3,sy+6),fill=P['k'])
        elif name=='tools':d.rectangle((cx-3,sy+2,cx+3,sy+6),outline=P['k']);d.line((cx,sy+2,cx,sy+6),fill=P['k'])
        elif name=='guild':
            for xx in [cx-4,cx,cx+4]:d.line((xx,sy+2,xx,sy+5),fill=P['k'])
        elif name=='vehicle':d.rectangle((cx-4,sy+3,cx+4,sy+5),fill=P['k']);d.point((cx,sy+4),fill=P['s'])
        # Small roof vent in a shared four-color motif.
        d.rectangle((W-18,9,W-8,16),fill=P['k']);d.rectangle((W-17,10,W-9,15),fill=P['l'])
        for yy in [11,13]:d.line((W-16,yy,W-10,yy),fill=P['d'])
        save_cells(name,im)
    # World-map town symbol, assembled at its own logical scale.
    im=new(128,112);d=draw(im)
    d.rectangle((3,3,123,107),fill=P['k']);d.rectangle((5,5,121,105),fill=P['t']);d.rectangle((3,46,11,65),fill=P['.'])
    for x,y,roof in [(10,10,'r'),(72,10,'v'),(45,45,'g'),(12,77,'b'),(80,77,'r')]:
        d.rectangle((x,y+4,x+32,y+22),fill=P['k']);d.rectangle((x+1,y+15,x+31,y+21),fill=P['s'])
        d.polygon([(x,y+13),(x+5,y),(x+27,y),(x+32,y+13)],fill=P[roof]);d.rectangle((x+14,y+16,x+19,y+22),fill=P['k'])
    save_cells('town_marker',im)
    for name,w,h in [('wreck',48,32),('chimney',32,64),('outcrop',48,32),('heap',48,32)]:
        im=new(w,h);d=draw(im)
        if name=='wreck':
            d.rectangle((5,8,42,24),fill=P['k']);d.rectangle((7,9,40,23),fill=P['r'])
            for x in [8,34]:d.rectangle((x,6,x+5,26),fill=P['k'])
            d.rectangle((16,10,31,21),fill=P['k']);d.rectangle((17,11,30,16),fill=P['c']);d.line((16,22,33,22),fill=P['o'])
        elif name=='chimney':
            d.rectangle((4,53,27,62),fill=P['k']);d.rectangle((6,54,25,60),fill=P['m'])
            d.rectangle((8,3,23,55),fill=P['k']);d.rectangle((10,4,21,54),fill=P['r'])
            for yy in range(6,52,5):d.line((10,yy,21,yy),fill=P['b']);d.point((12+(yy%2)*5,yy+1),fill=P['o'])
            d.rectangle((9,2,22,5),fill=P['k']);d.line((11,2,20,2),fill=P['o'])
        elif name=='outcrop':
            d.polygon([(1,29),(3,22),(8,16),(13,5),(17,2),(22,12),(28,5),(32,7),(36,17),(44,22),(47,30)],fill=P['k'])
            d.polygon([(5,27),(14,9),(17,5),(21,16),(27,13),(31,8),(34,20),(41,26)],fill=P['m'])
            d.line((11,17,16,7,20,16),fill=P['l']);d.line((26,16,30,10,33,18),fill=P['l'])
        else:
            d.rectangle((2,18,44,28),fill=P['k']);d.rectangle((5,11,20,25),fill=P['r']);d.rectangle((20,4,32,23),fill=P['m'])
            d.line((22,5,30,5),fill=P['l']);d.rectangle((29,13,43,26),fill=P['b']);d.ellipse((13,15,29,29),fill=P['k']);d.ellipse((18,19,25,25),fill=P['m'])
        save_cells(name,im)


def recipes():
    for k in ['sand','concrete','scrap','water','grass']:
        for v in range(4):NATIVE[f'{k}_{v}']=ground(k,v)
    for i in range(16):NATIVE[f'road_{i}']=road(i);NATIVE[f'trail_{i}']=road(i,True)
    for i in range(4):NATIVE[f'rock_{i}']=rock(i)
    for name in ['fence_h','fence_v','barrel','crate','scrap','shrub','dead_tree','sign','lamp','oil','grass','parking']:NATIVE[name]=prop(name)
    for part in ['top','middle','bottom']:
        im=Image.new('RGBA',(16,16),P['b']);d=draw(im)
        for x in range(0,16,4):d.line((x,0,x,15),fill=P['t'])
        if part!='middle':
            y=1 if part=='top' else 14;d.line((0,y,15,y),fill=P['k'],width=2);d.line((0,y-1,15,y-1),fill=P['l'])
        NATIVE['bridge_'+part]=im
    for mask in range(16):
        im=new();d=draw(im)
        for bit,box,line in [(1,(0,0,15,1),(0,2,15,2)),(2,(14,0,15,15),(13,0,13,15)),(4,(0,14,15,15),(0,13,15,13)),(8,(0,0,1,15),(2,0,2,15))]:
            if mask&bit:d.rectangle(box,fill=P['s']);d.line(line,fill=P['w'])
        NATIVE[f'bank_{mask}']=im
        grass=ground('grass',mask%4);gd=draw(grass)
        for bit,points in [(1,[(x,0) for x in range(16)]),(2,[(15,y) for y in range(16)]),
                           (4,[(x,15) for x in range(16)]),(8,[(0,y) for y in range(16)])]:
            if mask&bit:
                for x,y in points:
                    gd.point((x,y),fill=P['s'])
                    if (x+y)%3==0:
                        gd.point((min(14,max(1,x)),min(14,max(1,y))),fill=P['s'])
        NATIVE[f'grass_edge_{mask}']=grass
    buildings()


def audit_tiles():
    colors=set(P.values())
    for name,im in NATIVE.items():
        assert im.size==(16,16),name
        assert set(im.getdata())<=colors,name+': outside art palette'
        assert {p[3] for p in im.getdata()}<={0,255},name+': partial alpha'
    for kind in ['sand','scrap','grass','water']:
        expected=P[{'sand':'s','scrap':'o','grass':'g','water':'u'}[kind]]
        for v in range(4):
            im=NATIVE[f'{kind}_{v}']
            for k in range(16):
                assert im.getpixel((k,0))==im.getpixel((k,15))==im.getpixel((0,k))==im.getpixel((15,k))==expected


def contact_sheets():
    ART.mkdir(parents=True,exist_ok=True)
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
    names=[*(f'{k}_{v}' for k in ['sand','grass','water','concrete','scrap'] for v in range(4)),
           *(f'road_{v}' for v in [0,1,2,4,8,3,6,12]),*(f'bank_{v}' for v in [1,2,4,8,3,6,12,9]),
           *(f'rock_{v}' for v in range(4)), 'bridge_top','bridge_middle','bridge_bottom','shrub','barrel','crate','scrap','sign']
    im=Image.new('RGBA',(8*112,math.ceil(len(names)/8)*112+60),P['k']);d=draw(im)
    d.text((18,16),'FC 风格工程瓦片 / 原生 16 × 16 / 预览整数倍显示',font=font,fill=P['w'])
    for i,name in enumerate(names):
        x=i%8*112;y=i//8*112+60
        im.alpha_composite(block_image(NATIVE[name],4),(x+24,y+5));d.text((x+5,y+77),name,font=ImageFont.truetype('C:/Windows/Fonts/consola.ttf',12),fill=P['l'])
    im.save(ART/'terrain-catalog.png')
    names=['father','equipment','tools','vehicle','guild','factory','house','town_marker','wreck','chimney','outcrop','heap']
    im=Image.new('RGBA',(4*360,3*260+60),P['k']);d=draw(im)
    d.text((18,16),'FC 风格建筑与道具 / 瓦片拼接用原生像素素材',font=font,fill=P['w'])
    labels=['父亲修理铺','人物装备店','商品工具店','战车店','赏金公会','工厂建筑','居民房屋','大地图城镇地标','废车','烟囱','岩层','废料堆']
    for i,(name,label) in enumerate(zip(names,labels)):
        image=block_image(OBJECTS[name],2);x=i%4*360;y=i//4*260+60
        im.alpha_composite(image,(x+(360-image.width)//2,y+(220-image.height)//2));d.text((x+16,y+225),label,font=font,fill=P['s'])
    im.save(ART/'objects-catalog.png')


def create(authoring_refresh=False):
    raise RuntimeError('Retired initializer: edit the existing Town_RustRiver.tmj; use --export.')


def validate_town(logic,ts,rooms):
    assert logic['id']=='r01_town' and logic['sceneKey']=='Town_RustRiver'
    ids=set()
    for obj in logic['objects']+logic['portals']+logic['encounterZones']:
        assert obj['id'] not in ids,'Duplicate stable ID: '+obj['id']
        ids.add(obj['id'])
        assert 0<=obj['x']<logic['width'] and 0<=obj['y']<logic['height']
        assert obj['x']+obj.get('width',1)<=logic['width'] and obj['y']+obj.get('height',1)<=logic['height']
    for name,spawn in logic['spawns'].items():
        assert base.fits(logic,spawn['x'],spawn['y'],'drive',2),'2x2 spawn blocked: '+name
        assert all((spawn['x'],spawn['y'])!=(p['x'],p['y']) for p in logic['portals'])
    world=json.loads((ROOT/'client/assets/maps/world_r01_streamed/world-manifest.json').read_text(encoding='utf-8'))
    for portal in logic['portals']:
        assert portal['targetMapId']=='r01_world'
        assert portal['targetSpawnId'] in world['spawns']
        assert portal['returnSpawnId'] in logic['spawns']
        assert base.route(logic,logic['spawns'][portal['returnSpawnId']],portal,'drive',2),'Town exit blocked'
    for portal in world['portals']:
        if portal['targetMapId']=='r01_town':
            assert portal['targetSpawnId'] in logic['spawns'] and portal['returnSpawnId'] in world['spawns']
    assert not logic['objects'], 'Town services belong to their separate indoor maps'
    assert len(rooms) == 7 and len({room['key'] for room in rooms}) == len(rooms)
    definitions = {tile['id'] + 1: base.unprops(tile) for tile in ts['tiles']}
    for room in rooms:
        door, entrance, exit = room['door'], room['spawn'], room['exit']
        modes = [('walk', 1), ('drive', 2)] if room.get('vehicle') else [('walk', 1)]
        if room.get('vehicleEntry'):
            modes.append(('drive', 1))
        indoors = {key: room[key] for key in ('width', 'height')}
        size = indoors['width'] * indoors['height']
        for mode, _ in modes:
            indoors[mode] = [0] * size
        for layer in room['layers']:
            assert len(layer['data']) == size, room['key']
            for i, gid in enumerate(layer['data']):
                if gid and definitions[gid]['collision']:
                    for mode, _ in modes:
                        indoors[mode][i] = int(definitions[gid][mode])
        for mode, footprint in modes:
            assert base.route(logic, logic['spawns']['south_gate'], door, mode, footprint), room['key'] + ' outdoor ' + mode
            assert base.route(indoors, entrance, exit, mode, footprint), room['key'] + ' indoor ' + mode
        for service in room['objects']:
            if 'resident' in service:
                assert base.route(indoors, entrance, service, 'walk'), service['id']
                assert base.route(indoors, entrance, service['resident'], 'walk'), service['id'] + ' resident'
            else:
                assert any(base.route(indoors, entrance, {'x':service['x'] + dx, 'y':service['y'] + dy}, 'walk')
                           for dx, dy in ((0,1),(0,-1),(1,0),(-1,0))), service['id']
    atlas=Image.open(DEST/ts['image']).convert('RGBA')
    for i in range(ts['tilecount']):
        x=i%ts['columns']*34+1;y=i//ts['columns']*34+1
        assert atlas.crop((x-1,y,x,y+32)).tobytes()==atlas.crop((x,y,x+1,y+32)).tobytes()
        assert atlas.crop((x+32,y,x+33,y+32)).tobytes()==atlas.crop((x+31,y,x+32,y+32)).tobytes()
        assert atlas.crop((x,y-1,x+32,y)).tobytes()==atlas.crop((x,y,x+32,y+1)).tobytes()
        assert atlas.crop((x,y+32,x+32,y+33)).tobytes()==atlas.crop((x,y+31,x+32,y+32)).tobytes()
    return {'contentVersion':logic['contentVersion'],'passed':True,'checks':[
        'Current town TMJ and TSJ: layers, GIDs, stable IDs and bounds valid',
        'Town spawns and exit accessible with a 2x2 vehicle',
        'Town portals reference current streamed-world spawns; world entry references town spawns',
        'Seven indoor plans have reachable entrances, return routes and service anchors',
        f'{ts["tilecount"]} tile sprites: all four 1px extruded borders validated'],
        'runtimePreview':'not performed in Cocos/PinK'}


def export_existing():
    base.ASSETS=DEST;base.PREVIEW=ART;base.VERSION=VERSION
    ART.mkdir(parents=True,exist_ok=True)
    source=json.loads((DEST/'Town_RustRiver.tmj').read_text(encoding='utf-8'))
    tileset_source=source['tilesets'][0]['source']
    ts=json.loads((DEST/tileset_source).read_text(encoding='utf-8'))
    rooms=json.loads((DEST/'r01_town.rooms.json').read_text(encoding='utf-8'))
    logic,view,events,labels=base.export_map(source,ts)
    report=validate_town(logic,ts,rooms)
    for suffix,data in [('logic',logic),('view',view),('events',events)]:
        base.dump(DEST/f'r01_town.{suffix}.json',data)
    base.to_tmx(source,DEST/'Town_RustRiver.tmx')
    im=base.render(logic,view,ts)
    im.convert('RGB').save(ART/'Town_RustRiver.png')
    base.review(logic,im,labels,report).save(ART/'Town_RustRiver.review.png')
    overlay=Image.new('RGBA',im.size,(0,0,0,0));d=ImageDraw.Draw(overlay)
    for i,v in enumerate(logic['walk']):
        x=i%logic['width']*32;y=i//logic['width']*32
        c=(199,65,62,105) if not v else (225,182,69,110) if not logic['drive'][i] else None
        if c:d.rectangle((x,y,x+31,y+31),fill=c)
    debug=im.copy();debug.alpha_composite(overlay)
    debug.convert('RGB').save(ART/'Town_RustRiver.collision.png')
    hashes={name:hashlib.sha256((DEST/name).read_bytes()).hexdigest()
            for name in ['Town_RustRiver.tmj','r01_town.rooms.json',tileset_source,ts['image']]}
    base.dump(DEST/'source-manifest.json',{'contentVersion':logic['contentVersion'],
        'authoritative':'Town TMJ + TSJ + atlas PNG; TMX/TSX are generated compatibility outputs','sha256':hashes})
    base.dump(ART/'validation.json',report)
    print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--init',action='store_true');parser.add_argument('--export',action='store_true')
    args=parser.parse_args()
    if args.init:parser.error('--init is retired; edit current town sources and use --export')
    elif args.export:export_existing()
    else:parser.error('Use --init or --export')
