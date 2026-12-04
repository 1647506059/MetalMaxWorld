"""Shared Tiled serialization, grid, routing and preview helpers.

The former finite-world CLI is retired. Current town export uses
build_fc_tiles.py --export; the streamed world has its own authoring tools.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import math
import random
from collections import deque
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'client/assets/maps/r01_fc'
PREVIEW = ROOT / 'art/region01_fc'
T = 32
COLS = 16
VERSION = 'r01.fc.1'
TILES: list[dict] = []
GIDS: dict[str, int] = {}
BUILDINGS: dict[str, list[list[int]]] = {}
FONT = Path('C:/Windows/Fonts/msyh.ttc')
SAND = (137, 121, 88, 255)
DARK = (44, 48, 43, 255)


def dump(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def props(values):
    return [{'name': k, 'type': 'bool' if isinstance(v, bool) else 'int' if isinstance(v, int) else 'string', 'value': v}
            for k, v in values.items()]


def unprops(value):
    return {p['name']: p['value'] for p in value.get('properties', [])}


def add(name, image, walk=True, drive=True, collision=True):
    gid = len(TILES) + 1
    GIDS[name] = gid
    TILES.append({'name': name, 'image': image, 'walk': walk, 'drive': drive, 'collision': collision})
    return gid


def texture(kind, variant):
    rng = random.Random(f'{kind}:{variant}')
    palettes = {
        'sand': [(137,121,88), (143,127,93), (133,119,88), (139,124,93)],
        'concrete': [(111,114,101), (116,117,104), (107,111,102), (119,118,104)],
        'scrap': [(112,99,77), (116,102,80), (109,97,77), (119,104,81)],
        'water': [(53,76,70), (54,79,73), (50,75,70), (56,79,73)],
    }
    # Keep the outer color identical across variants: random tile choice must not
    # turn the desert into an obvious checkerboard.
    base = palettes[kind][0]
    im = Image.new('RGBA', (T,T), base + (255,))
    d = ImageDraw.Draw(im)
    if kind in ['sand','scrap']:
        stain=tuple(v-3 for v in base)+(255,)
        d.ellipse((3+variant,5,27,25-variant),fill=stain)
    # A restrained shared edge palette makes repeated tiles join without dark seams.
    for _ in range(55):
        x,y = rng.randrange(T),rng.randrange(T)
        delta = rng.choice([-6,-3,3,5])
        c = tuple(max(0,min(255,v+delta)) for v in base) + (255,)
        d.line((x,y,min(31,x+rng.randrange(1,3)),y), fill=c)
    if kind == 'water':
        for y in (7,19,28):
            x=rng.randrange(2,18)
            d.line((x,y,x+8,y), fill=(82,103,89,255))
    if kind == 'concrete':
        d.line((0,0,31,0), fill=(92,98,89,255))
        if variant % 2: d.line((9,9,12,16,10,22,16,31), fill=(86,91,82,255))
    return im


def road_tile(mask, foot=False):
    im=Image.new('RGBA',(T,T),(0,0,0,0)); d=ImageDraw.Draw(im)
    c=(168,147,104,255) if not foot else (158,138,98,255)
    edge=(113,103,79,255)
    d.rectangle((0,0,31,31),fill=c)
    # mask identifies exposed sides of a filled road region, not connections.
    for bit,box,line in [(1,(0,0,31,3),(0,3,31,3)),(2,(28,0,31,31),(28,0,28,31)),
                         (4,(0,28,31,31),(0,28,31,28)),(8,(0,0,3,31),(3,0,3,31))]:
        if mask & bit:
            d.rectangle(box,fill=(0,0,0,0)); d.line(line,fill=edge)
    rng=random.Random(6100+mask+100*foot)
    for _ in range(20):
        x,y=rng.randrange(5,27),rng.randrange(5,27)
        d.point((x,y), fill=(184,162,117,255))
    # Sparse wheel wear; no large printed squares at tile boundaries.
    if not foot:
        d.line((11,5,11,26),fill=(151,132,94,255))
        d.line((22,5,22,26),fill=(151,132,94,255))
    return im


def rock_tile(variant):
    im=Image.new('RGBA',(T,T),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.ellipse((0,12,32,32),fill=(75,73,58,255))
    points=[(1,15),(6,6),(17,2),(28,8),(32,22),(24,28),(8,27)]
    d.polygon(points,fill=(103+variant*3,101+variant*2,82,255))
    d.polygon([(6,6),(17,2),(24,10),(14,18),(1,15)],fill=(137,132,105,255))
    d.line([(4,15),(14,18),(24,10),(29,13)],fill=(153,144,112,255),width=2)
    d.line([(14,18),(13,26)],fill=(76,80,67,255),width=2)
    return im


def prop_tile(kind):
    im=Image.new('RGBA',(T,T),(0,0,0,0)); d=ImageDraw.Draw(im)
    if kind=='fence_h':
        d.rectangle((0,12,31,23),fill=(64,70,62,255)); d.line((0,12,31,12),fill=(162,151,111,255),width=2)
        for x in range(0,32,8): d.line((x,12,x+7,23),fill=(103,108,88,255))
        d.rectangle((1,9,4,27),fill=(84,85,67,255))
    elif kind=='fence_v':
        d.rectangle((12,0,21,31),fill=(66,72,63,255)); d.line((12,0,12,31),fill=(146,140,105,255),width=2)
        for y in range(0,32,8): d.line((13,y,20,y+7),fill=(103,108,88,255))
    elif kind=='barrel':
        d.ellipse((6,20,28,29),fill=(64,65,53,200)); d.rounded_rectangle((7,8,24,25),radius=3,fill=(133,75,49,255))
        for y in (12,21): d.line((7,y,24,y),fill=(69,77,64,255),width=3)
        d.ellipse((7,5,24,12),fill=(159,113,68,255),outline=(68,74,61,255)); d.ellipse((17,7,20,9),fill=DARK)
    elif kind=='crate':
        d.rectangle((3,10,29,29),fill=(62,64,52,210)); d.rectangle((3,5,26,25),fill=(118,112,73,255),outline=(63,70,56,255),width=2)
        d.line((5,7,24,23),fill=(160,147,91,255),width=3); d.line((24,7,5,23),fill=(79,86,63,255),width=3)
    elif kind=='scrap':
        for box,c in [((2,17,28,29),(66,68,56)),((3,12,18,23),(123,87,57)),((14,7,29,22),(86,100,88))]:
            d.rectangle(box,fill=c+(255,)); d.line((box[0],box[1],box[2],box[1]),fill=(161,139,96,255),width=2)
        d.ellipse((6,5,18,17),fill=(55,65,58,255),outline=(139,121,81,255),width=3)
    elif kind=='shrub':
        d.ellipse((5,20,28,28),fill=(83,79,58,110))
        for x,y in [(8,17),(16,13),(23,17),(13,20),(20,22)]:
            d.polygon([(x-6,y+5),(x-3,y-6),(x+1,y-2),(x+6,y+5)],fill=(100,111,71,255))
            d.line((x,y,x+1,y+4),fill=(151,143,87,255))
    elif kind=='dead_tree':
        d.line((17,28,16,9,11,3),fill=(68,72,57,255),width=3)
        for line in [(16,17,7,11,3,11),(16,11,23,5,26,5),(16,22,25,16,29,17)]:d.line(line,fill=(99,94,65,255),width=2)
    elif kind=='sign':
        d.rectangle((14,14,17,29),fill=(75,78,58,255)); d.rectangle((3,5,29,16),fill=(138,118,72,255),outline=DARK,width=2)
        d.line((9,10,22,10),fill=(231,207,139,255),width=2); d.line((18,7,22,10,18,13),fill=(231,207,139,255),width=2)
    elif kind=='lamp':
        d.ellipse((11,25,27,30),fill=(66,68,54,160)); d.rectangle((15,8,18,28),fill=(76,83,69,255)); d.line((16,9,25,6,25,10),fill=(112,120,96,255),width=3)
        d.rectangle((22,9,28,12),fill=(222,188,111,255))
    elif kind=='oil':
        d.ellipse((3,11,27,23),fill=(58,62,51,110)); d.ellipse((11,7,25,21),fill=(58,62,51,110))
    elif kind=='grass':
        for x,y in [(6,17),(16,11),(24,23)]: d.line((x-3,y-4,x,y,x+2,y-5),fill=(129,132,81,255))
    elif kind=='parking':
        d.line((1,0,1,31),fill=(205,185,126,255),width=2);d.line((1,1,29,1),fill=(205,185,126,255),width=2)
    return im


def building(name,w,h,color,kind='shop'):
    im=Image.new('RGBA',(w*T,h*T),(0,0,0,0));d=ImageDraw.Draw(im)
    W,H=im.size; roof_bottom=H-25
    d.rectangle((7,12,W-1,H-1),fill=(37,44,39,100))
    d.rectangle((3,7,W-7,H-7),fill=(66,72,62,255),outline=(38,46,41,255),width=2)
    d.rectangle((5,roof_bottom,W-9,H-9),fill=(148,132,95,255))
    d.rectangle((5,6,W-9,roof_bottom),fill=color+(255,))
    light=tuple(min(255,c+24) for c in color)+(255,)
    shade=tuple(max(0,c-21) for c in color)+(255,)
    for x in range(7,W-10,7):d.line((x,7,x,roof_bottom),fill=light if x%3 else shade)
    d.line((5,6,W-9,6),fill=(204,183,121,255),width=2)
    d.line((5,roof_bottom,W-9,roof_bottom),fill=(49,57,48,255),width=3)
    for x in range(14,W-16,30):
        d.rectangle((x,H-22,x+14,H-13),fill=(49,70,65,255),outline=(185,162,104,255))
        d.line((x+6,H-21,x+6,H-13),fill=(115,132,105,255))
    door_x=W//2
    dw=22 if kind=='shop' else 48
    d.rectangle((door_x-dw//2,H-26,door_x+dw//2,H-8),fill=(48,58,50,255),outline=(179,159,103,255),width=2)
    if kind!='shop':
        for x in range(door_x-dw//2+3,door_x+dw//2,6):d.line((x,H-24,x,H-10),fill=(96,107,89,255))
        for x in range(door_x-dw//2,door_x+dw//2,8):d.polygon([(x,H-29),(x+5,H-29),(x+2,H-26),(x-3,H-26)],fill=(217,181,83,255))
    # Roof vents and sun-bleached patches establish scale without unique painted backgrounds.
    for x,y in [(W//4,20),(W*3//4,32)]:
        d.rectangle((x-10,y-6,x+10,y+7),fill=(70,83,74,255),outline=(174,165,115,255))
        for yy in range(y-4,y+6,3):d.line((x-7,yy,x+7,yy),fill=(39,56,51,255))
    d.rectangle((W//2-12,roof_bottom-19,W//2+12,roof_bottom-4),fill=(54,64,54,255),outline=(181,158,95,255))
    symbols={'equipment':'E','tools':'+','guild':'H','father':'R','vehicle':'T','factory':'01','house':''}
    d.text((W//2-5,roof_bottom-18),symbols.get(name,''),fill=(227,207,147,255))
    rows=[]
    for y in range(h):
        rows.append([add(f'{name}_{x}_{y}',im.crop((x*T,y*T,(x+1)*T,(y+1)*T)),False,False) for x in range(w)])
    BUILDINGS[name]=rows


def create_tiles():
    for kind in ['sand','concrete','scrap','water']:
        for v in range(4):add(f'{kind}_{v}',texture(kind,v),kind!='water',kind!='water')
    for m in range(16):add(f'road_{m}',road_tile(m))
    for m in range(16):add(f'trail_{m}',road_tile(m,True),True,False)
    for v in range(4):add(f'rock_{v}',rock_tile(v),False,False)
    for name in ['fence_h','fence_v','barrel','crate','scrap','shrub','dead_tree','sign','lamp','oil','grass','parking']:
        add(name,prop_tile(name),name not in ['fence_h','fence_v','barrel','crate','scrap','dead_tree'],
            name not in ['fence_h','fence_v','barrel','crate','scrap','dead_tree','shrub'],name not in ['oil','grass','parking','lamp','sign'])
    for part in ['top','middle','bottom']:
        im=texture('concrete',0);d=ImageDraw.Draw(im)
        for x in range(0,32,8):d.rectangle((x,0,x+5,31),fill=(119,114,86,255))
        if part!='middle':
            y=3 if part=='top' else 28
            d.line((0,y,31,y),fill=(53,67,59,255),width=4)
            d.line((0,y-2,31,y-2),fill=(192,167,99,255),width=2)
        add('bridge_'+part,im)
    # Riverbank overlays do not affect the underlying water collision rule.
    for mask in range(16):
        im=Image.new('RGBA',(T,T),(0,0,0,0));d=ImageDraw.Draw(im)
        for bit,box,line in [(1,(0,0,31,3),(0,4,31,4)),(2,(28,0,31,31),(27,0,27,31)),(4,(0,28,31,31),(0,27,31,27)),(8,(0,0,3,31),(4,0,4,31))]:
            if mask&bit:d.rectangle(box,fill=(109,107,78,255));d.line(line,fill=(142,144,101,255))
        add(f'bank_{mask}',im,collision=False)
    building('factory',10,6,(119,91,65),'garage')
    building('equipment',5,5,(96,112,91))
    building('tools',5,5,(156,126,78))
    building('guild',6,5,(90,113,113))
    building('father',7,5,(133,94,62),'garage')
    building('vehicle',7,5,(109,121,88),'garage')
    building('house',4,4,(112,101,77))
    # A town landmark assembled from the same modular building artwork at world-map scale.
    small=Image.new('RGBA',(8*T,7*T),(0,0,0,0));d=ImageDraw.Draw(small)
    d.rectangle((6,6,246,211),fill=(105,109,82,255),outline=(57,70,57,255),width=6)
    for x,y,col in [(19,20,(132,99,62)),(139,20,(102,119,94)),(89,91,(109,128,124)),(157,137,(142,115,71)),(18,141,(110,111,79))]:
        d.rectangle((x+5,y+8,x+75,y+48),fill=(43,56,48,255));d.rectangle((x,y,x+70,y+30),fill=col+(255,),outline=(178,157,100,255),width=2)
        for yy in range(y+6,y+29,5):d.line((x+2,yy,x+68,yy),fill=(73,84,65,255))
    d.rectangle((6,96,26,134),fill=(0,0,0,0))
    BUILDINGS['town_marker']=[[add(f'town_marker_{x}_{y}',small.crop((x*T,y*T,(x+1)*T,(y+1)*T)),False,False) for x in range(8)] for y in range(7)]
    # Additional reusable multi-tile props. They are appended to preserve prior GIDs.
    for name,w,h in [('wreck',3,2),('chimney',2,4),('outcrop',3,2),('heap',3,2)]:
        im=Image.new('RGBA',(w*T,h*T),(0,0,0,0));d=ImageDraw.Draw(im);W,H=im.size
        if name=='wreck':
            d.ellipse((4,28,94,61),fill=(40,48,42,140))
            for xx in [13,65]:d.rounded_rectangle((xx,18,xx+14,53),radius=4,fill=(36,45,40,255))
            d.polygon([(10,18),(28,10),(67,10),(85,21),(82,48),(13,49)],fill=(119,76,48,255),outline=(55,65,53,255))
            d.polygon([(30,16),(58,15),(70,24),(63,38),(29,36),(23,25)],fill=(70,91,80,255),outline=(164,131,79,255))
            d.line((14,43,78,43),fill=(181,145,86,255),width=3)
            for xx in [17,74]:d.rectangle((xx,21,xx+6,26),fill=(202,174,109,255))
        elif name=='chimney':
            d.ellipse((3,H-22,61,H-2),fill=(44,53,45,150))
            d.rectangle((12,11,48,H-15),fill=(122,86,60,255),outline=(62,72,57,255),width=3)
            for yy in range(12,H-15,11):
                d.line((15,yy,45,yy),fill=(169,131,83,255));d.line((31+(yy//11%2)*9,yy,31+(yy//11%2)*9,yy+10),fill=(80,85,63,255))
            d.ellipse((11,4,49,20),fill=(170,135,85,255),outline=(61,74,57,255),width=3)
            d.ellipse((18,7,42,16),fill=(39,54,47,255))
            d.rectangle((15,H-40,45,H-15),fill=(75,86,65,255));d.rectangle((21,H-35,39,H-16),fill=(36,49,43,255))
        elif name=='outcrop':
            d.ellipse((2,25,94,62),fill=(71,72,55,170))
            d.polygon([(4,34),(17,16),(37,5),(61,13),(79,7),(92,31),(78,51),(20,52)],fill=(111,112,88,255))
            d.polygon([(17,16),(37,5),(61,13),(49,29),(4,34)],fill=(151,144,108,255))
            d.polygon([(61,13),(79,7),(87,27),(69,32),(49,29)],fill=(137,132,98,255))
            d.line((4,34,49,29,69,32,78,51),fill=(74,85,66,255),width=3)
        else:
            d.ellipse((0,30,95,63),fill=(43,54,45,140))
            for xx,yy,ww,hh,col in [(3,26,38,25,(117,86,54)),(36,11,34,39,(88,104,83)),(59,26,32,30,(139,108,65)),(14,13,28,30,(130,112,71))]:
                d.rectangle((xx,yy,xx+ww,yy+hh),fill=col+(255,),outline=(51,68,55,255),width=2)
                d.line((xx+3,yy+3,xx+ww-2,yy+3),fill=(190,159,95,255),width=2)
            d.ellipse((30,27,61,55),fill=(43,59,49,255),outline=(145,126,75,255),width=4)
        BUILDINGS[name]=[[add(f'{name}_{x}_{y}',im.crop((x*T,y*T,(x+1)*T,(y+1)*T)),False,False) for x in range(w)] for y in range(h)]


class Map:
    def __init__(self,map_id,scene,title,w,h,ground='sand'):
        self.id,self.scene,self.title,self.w,self.h=map_id,scene,title,w,h
        self.rng=random.Random(map_id)
        self.layers={k:[0]*(w*h) for k in ['Ground','Roads','Decor','Structures','Occlusion']}
        for y in range(h):
            for x in range(w):self.put('Ground',x,y,f'{ground}_{self.rng.randrange(4)}')
        self.objects={k:[] for k in ['Spawns','Portals','Objects','EncounterZones','SafeZones','ReviewLabels']}
        self.roads=set();self.trails=set();self.counter=1

    def put(self,layer,x,y,tile):
        if 0<=x<self.w and 0<=y<self.h:self.layers[layer][y*self.w+x]=GIDS[tile] if isinstance(tile,str) else tile

    def rect(self,layer,x,y,w,h,tile):
        for yy in range(y,y+h):
            for xx in range(x,x+w):self.put(layer,xx,yy,tile)

    def path(self,points,width=3,foot=False):
        dest=self.trails if foot else self.roads
        lo=-(width//2);hi=lo+width
        for (x,y),(xx,yy) in zip(points,points[1:]):
            assert x==xx or y==yy
            for cy in range(min(y,yy),max(y,yy)+1):
                for cx in range(min(x,xx),max(x,xx)+1):
                    for dy in range(lo,hi):
                        for dx in range(lo,hi):
                            if 0<cx+dx<self.w-1 and 0<cy+dy<self.h-1:dest.add((cx+dx,cy+dy))

    def road_tiles(self):
        for cells,prefix in [(self.trails,'trail'),(self.roads,'road')]:
            for x,y in cells:
                mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in cells)
                self.put('Roads',x,y,f'{prefix}_{mask}')

    def building(self,name,x,y):
        for dy,row in enumerate(BUILDINGS[name]):
            for dx,gid in enumerate(row):self.put('Structures',x+dx,y+dy,gid)

    def fence(self,x,y,w,h,gap=None):
        for yy in [y,y+h-1]:
            for xx in range(x,x+w):
                if not gap or not gap(xx,yy):self.put('Structures',xx,yy,'fence_h')
        for xx in [x,x+w-1]:
            for yy in range(y+1,y+h-1):
                if not gap or not gap(xx,yy):self.put('Structures',xx,yy,'fence_v')

    def obj(self,group,name,x,y,w=1,h=1,**p):
        self.objects[group].append({'id':self.counter,'name':name,'type':p.get('kind',group.lower()),
            'x':x*T,'y':y*T,'width':w*T,'height':h*T,'rotation':0,'visible':True,'properties':props(p)})
        self.counter+=1

    def label(self,label,x,y,num):self.obj('ReviewLabels',f'review.{self.id}.{num}',x,y,label=label,number=num)

    def finish(self):
        for x in range(self.w):
            self.put('Structures',x,0,'rock_0');self.put('Structures',x,self.h-1,'rock_1')
        for y in range(self.h):
            self.put('Structures',0,y,'rock_2');self.put('Structures',self.w-1,y,'rock_3')
        self.road_tiles()
        result={'type':'map','version':1.4,'tiledversion':'1.4.3','orientation':'orthogonal','renderorder':'right-down',
            'infinite':False,'width':self.w,'height':self.h,'tilewidth':T,'tileheight':T,
            'nextobjectid':self.counter,'properties':props({'mapId':self.id,'sceneKey':self.scene,'title':self.title,'contentVersion':VERSION}),
            'tilesets':[{'firstgid':1,'source':'wasteland_r01.tsj'}],'layers':[]}
        for i,(name,data) in enumerate(self.layers.items(),1):
            result['layers'].append({'id':i,'name':name,'type':'tilelayer','width':self.w,'height':self.h,'x':0,'y':0,'opacity':1,'visible':True,'data':data})
        for name,objects in self.objects.items():
            result['layers'].append({'id':len(result['layers'])+1,'name':name,'type':'objectgroup','draworder':'topdown','opacity':1,'visible':False,'objects':objects})
        result['nextlayerid']=len(result['layers'])+1
        return result


def world_source():
    m=Map('r01_world','World_R01','锈河地区 · 工厂外旧路',64,48)
    river=set()
    for y in range(m.h):
        left=29+round(math.sin(y/7))
        for x in range(left,left+4):river.add((x,y));m.put('Ground',x,y,f'water_{(x+y)%4}')
    for x,y in river:
        mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in river)
        m.put('Decor',x,y,f'bank_{mask}')
    # The ridge and river form a real choke point for the first townsperson event.
    for y in (20,21):
        for x in range(1,30):
            if not 12<=x<=16:m.put('Structures',x,y,f'rock_{(x+y)%4}')
    m.rect('Ground',5,4,19,12,'concrete_0')
    m.fence(5,4,19,12,lambda x,y:y==15 and 12<=x<=16)
    m.building('factory',7,5)
    m.building('chimney',19,6)
    m.path([(14,13),(14,22),(24,22),(24,25),(39,25),(39,35),(49,35)])
    m.path([(39,25),(46,25),(46,19),(52,19)])
    m.path([(39,25),(60,25),(60,6),(61,6)])
    m.path([(24,25),(24,35),(10,35),(10,31)],width=2,foot=True)
    # Distinct enclosed scrapyard, optional and off the home route.
    m.rect('Ground',42,9,17,14,'scrap_1')
    m.fence(42,9,17,14,lambda x,y:y==22 and 44<=x<=48)
    for x,y in [(43,11),(44,11),(45,11),(54,10),(55,10),(56,10),(56,12),(43,16),(44,16),(55,20),(56,20)]:m.put('Structures',x,y,'scrap')
    for x,y in [(44,12),(49,10),(54,12),(44,16),(48,15)]:m.building('wreck',x,y)
    for x,y in [(43,10),(53,19),(55,15)]:m.building('heap',x,y)
    m.rect('Ground',48,29,14,14,'concrete_1')
    m.fence(48,29,14,14,lambda x,y:x==48 and 33<=y<=37)
    m.building('town_marker',51,31)
    for x,y in [(18,12),(19,12),(21,13),(7,13),(8,13)]:m.put('Structures',x,y,'barrel' if x%2 else 'crate')
    # Scatter by a fixed seed and avoid authored corridors and landmark rectangles.
    reserved=m.roads|m.trails
    for _ in range(240):
        x,y=m.rng.randrange(2,62),m.rng.randrange(2,46)
        if (x,y) in reserved or (x,y) in river or (5<=x<=24 and 4<=y<=17) or (41<=x<=62 and 8<=y<=43):continue
        if m.layers['Structures'][y*m.w+x]:continue
        kind=m.rng.choice(['grass','grass','shrub','dead_tree','rock_0','rock_1'])
        m.put('Decor' if kind in ['grass','shrub'] else 'Structures',x,y,kind)
    for x,y in [(17,18),(37,25),(43,24),(47,34),(60,8)]:m.put('Decor',x,y,'sign')
    for x,y in [(3,31),(18,38),(21,8),(36,8),(35,42),(2,11),(56,44)]:m.building('outcrop',x,y)
    # Bridge overrides water in the same canonical tile source, including collision.
    for y in range(24,27):
        for x in range(26,35):m.put('Roads',x,y,'bridge_'+('top' if y==24 else 'bottom' if y==26 else 'middle'))
    # road_tiles will be applied by finish; restore bridge afterwards.
    m.obj('Spawns','from_factory',14,17,facing='south')
    m.obj('Spawns','from_town',46,35,facing='west')
    m.obj('Portals','portal.r01.rust_river',49,35,targetMapId='r01_town',targetSpawnId='south_gate',returnSpawnId='from_town')
    m.obj('Objects','landmark.r01.factory',12,14,3,2,kind='landmark',label='北岸回收厂出口',text='地下与厂房使用独立地图，此处为地表出口。')
    m.obj('Objects','story.r01.townsperson',12,19,5,3,kind='story',label='镇民相遇点',flag='R01_FATHER_NEWS',text='回收工：你这几天去哪儿了？你爹一直在找你，快回家报平安。')
    m.obj('Objects','landmark.r01.town',49,34,2,3,kind='landmark',label='锈河镇入口')
    m.obj('Objects','landmark.r01.scrapyard',44,21,5,2,kind='landmark',label='回收场支路')
    m.obj('Objects','visible.r01.scrap_guard',52,14,3,3,kind='visible-enemy',label='铆牙 · 本地赏金',backgroundKey='battle.bg.r01.scrapyard',spriteKey='enemy.rivetjaw.overworld',showAfterFlag='R01_HOME',bountyId='bounty.r01.rivetjaw')
    m.obj('Objects','direction.r01.next',60,5,2,3,kind='direction',label='下一地区方向',text='旧公路通向第二地区；本版只保留方向，不配置跳转或伙伴入队。')
    m.obj('Objects','landmark.r01.foot_cache',9,30,2,2,kind='landmark',label='徒步废料调查点',text='支路窄，仅步行通行；不是首次回家的前置。')
    m.obj('EncounterZones','zone.r01.wilderness',4,27,18,16,tableId='encounter.r01.wilderness',backgroundKey='battle.bg.r01.wilderness',enabled=False,unlockFlag='R01_HOME')
    m.obj('EncounterZones','zone.r01.scrapyard',43,10,14,11,tableId='encounter.r01.scrap',backgroundKey='battle.bg.r01.scrapyard',enabled=False,unlockFlag='R01_HOME')
    # Safe cells are priority exclusions when encounters are enabled by the runtime.
    for i,(x,y,w,h) in enumerate([(12,15,5,9),(13,21,13,3),(23,23,18,4),(37,24,4,13),(38,33,12,5)]):
        m.obj('SafeZones',f'safe.r01.home_route.{i}',x,y,w,h,reason='first-home-route',excludeRandomEncounters=True)
    for n,label,x,y in [(1,'北岸回收厂',10,5),(2,'镇民相遇',14,19),(3,'旧桥',30,25),(4,'锈河镇',54,32),(5,'回收场 / 铆牙',50,12),(6,'下一地区',60,6),(7,'徒步调查支路',10,31)]:m.label(label,x,y,n)
    result=m.finish()
    roads=next(l for l in result['layers'] if l['name']=='Roads')['data']
    for y in range(24,27):
        for x in range(26,35):roads[y*m.w+x]=GIDS['bridge_'+('top' if y==24 else 'bottom' if y==26 else 'middle')]
    return result


def town_source():
    m=Map('r01_town','Town_RustRiver','锈河镇 · 维修师的家',40,30,'concrete')
    m.fence(1,1,38,28,lambda x,y:y==28 and 18<=x<=22)
    m.path([(20,27),(20,10)],width=3)
    m.path([(6,11),(33,11)])
    m.path([(4,20),(35,20)])
    m.path([(8,11),(8,13)])
    m.path([(8,19),(8,20)])
    m.path([(29,19),(29,20)])
    m.path([(8,11),(8,10)])
    m.path([(17,11),(17,9)])
    m.path([(30,11),(30,10)])
    m.building('equipment',5,5)
    m.building('tools',15,4)
    m.building('guild',27,5)
    m.building('father',5,14)
    m.building('vehicle',26,14)
    m.building('house',4,23);m.building('house',28,23)
    for x,y in [(3,5),(3,6),(12,15),(12,16),(34,15),(34,16),(25,6),(25,7)]:m.put('Structures',x,y,'barrel' if x%2 else 'crate')
    for x,y in [(5,12),(13,20),(24,20),(34,12),(18,25)]:m.put('Decor',x,y,'lamp')
    for x in range(13,18):
        for y in range(23,26):m.put('Decor',x,y,'parking')
    for x,y in [(3,17),(36,23),(35,5),(10,25),(24,25),(12,3)]:m.put('Decor',x,y,'shrub')
    m.obj('Spawns','south_gate',20,25,facing='north')
    m.obj('Spawns','gate_safe',20,25,facing='north')
    m.obj('Portals','portal.r01.world',20,27,targetMapId='r01_world',targetSpawnId='from_town',returnSpawnId='gate_safe')
    facilities=[('father',8,19,'父亲修理铺','R01_HOME'),('equipment',7,10,'人物装备店',None),('tools',17,9,'商品工具店',None),('vehicle',29,19,'战车店',None),('guild',29,10,'赏金猎人公会',None)]
    for key,x,y,label,flag in facilities:
        p={'kind':'facility','label':label,'text':'交互入口已定位；服务规则由 ECS 命令系统实现。'}
        # The existing ECS treats facility Interact separately. Keep event identity in a sidecar,
        # rather than claiming a map object alone implements the story or repairs.
        if flag:p['storyEventId']=flag
        m.obj('Objects','facility.r01.'+key,x,y,**p)
    for n,label,x,y in [(1,'父亲修理铺 / 回家报平安',8,16),(2,'人物装备店',7,7),(3,'商品工具店',17,6),(4,'战车店',29,16),(5,'赏金猎人公会',30,7),(6,'南门 / 返回大地图',20,27)]:m.label(label,x,y,n)
    return m.finish()


# The occupied rooms are cutaways. Single-cell modules come from
# town_field_source.py and keep collision on furniture and masonry, never over
# a room entrance. The footprints align with the existing service coordinates.
RUST_ROOM_MODULES = {
    '#': 794, 'P': 569,
    'v': 763, 'V': 764, 'k': 785,
    'b': 766, 'B': 795, 'o': 767, 'q': 768, 'f': 769, 'd': 770, 'u': 771,
    'g': 772, 't': 773, 's': 774, 'n': 776, 'h': 777, 'e': 778,
    'z': 779, 'm': 780, 'a': 781, 'p': 782, 'c': 783, 'w': 784,
}

# The source atlas stores every edge of each room material in the same order.
# These cells replace mismatched facade or floor tiles at indoor wall joins.
ROOM_WALL_FAMILIES = {'timber': 828, 'adobe': 840, 'metal': 852}
ROOM_WALL_ROLES = {'A': 0, '-': 1, 'Z': 2, '|': 3, '!': 4, 'l': 5, '^': 6, 'r': 7}


def rust_rooms():
    """Produce separate FC-sourced shop, guild, garage and residential rooms."""
    room_layers = ('Ground', 'Roads', 'Structures', 'Decor', 'Occlusion')

    def room(key, title, floor, rows, door, exit_x, guest=None, resident=None, vehicle=False, material='metal'):
        width = len(rows[0])
        exit_y, opening_width = len(rows) - 1, 2 if vehicle else 1

        def wall_tile(symbol, x, y):
            if key == 'father' and x == 4:
                if y == 0:
                    return 868
                if symbol == '=':
                    return {2: 871, 4: 872}.get(y, 870)
                if y == exit_y:
                    return 873
            role = ROOM_WALL_ROLES.get(symbol)
            if role is not None:
                family = ('timber' if x < 5 else 'metal') if key == 'father' else material
                if symbol == '^' and x == exit_x - 1:
                    role = 8
                if symbol == '^' and x == exit_x + opening_width:
                    role = 9
                return ROOM_WALL_FAMILIES[family] + role
            return None

        if vehicle:
            rows = (*rows, ' ' * exit_x + 'vv' + ' ' * (width - exit_x - 2))
        assert len({len(row) for row in rows}) == 1, (key, rows)
        data = {layer: [0] * (width * len(rows)) for layer in room_layers}
        for y, row in enumerate(rows):
            for x, cell in enumerate(row):
                if cell == ' ':
                    continue
                i = y * width + x
                wall = wall_tile(cell, x, y)
                if wall is not None:
                    data['Structures'][i] = wall
                else:
                    data['Ground'][i] = 761 if key == 'father' and x >= 5 else floor
                    if cell != '.':
                        data['Structures'][i] = RUST_ROOM_MODULES[cell]
        objects = []
        if guest and resident:
            objects.append({'id': 'facility.r01.' + key, 'kind': 'facility', 'label': title,
                            'x': guest[0], 'y': guest[1], 'width': 1, 'height': 1,
                            'resident': {'x': resident[0], 'y': resident[1]}})
        descriptor = {'key': key, 'title': title, 'width': width, 'height': len(rows),
                      'door': {'x': door[0], 'y': door[1]}, 'exit': {'x': exit_x, 'y': exit_y},
                      'spawn': {'x': exit_x, 'y': exit_y - 1}, 'objects': objects,
                      'layers': [{'name': name, 'data': data[name]} for name in room_layers]}
        if vehicle:
            descriptor['vehicle'] = True
        if key == 'tools':
            descriptor['vehicleEntry'] = True
        return descriptor

    rooms = [
        room('equipment', '人物装备店', 761, (
            'A------Z',
            '|ggg..d!',
            '|kk....!',
            '|.mmm..!',
            '|......!',
            '|f.....!',
            'l^^.^^^r',
        ), (7, 12), 3, (3, 4), (3, 2)),
        room('tools', '人物道具店', 759, (
            'A-----Z',
            '|uu.cp!',
            '|...#.!',
            '|u....!',
            '|.tmm.!',
            '|PPPPP!',
            '|.....!',
            'l^^^.^r',
        ), (17, 10), 4, (4, 5), (4, 3), material='adobe'),
        room('guild', '赏金猎人中心', 760, (
            'A--------Z',
            '|..u.p...!',
            '|......n.!',
            '|.f....p.!',
            '|.q......!',
            '|.o..mmm.!',
            '|..k...k.!',
            '|........!',
            'l^^^^.^^^r',
        ), (29, 12), 5, (5, 6), (5, 4)),
        room('father', '父亲修理铺', 759, (
            'A--------Z',
            '|bwa=t..c!',
            '|B..=mm..!',
            '|....vv..!',
            '|of.=vv..!',
            '|...=vvvt!',
            '|...=vvv.!',
            'l^^^^vv^^r',
        ), (8, 21), 5, (5, 5), (7, 4), vehicle=True),
        room('vehicle', '战车店', 761, (
            'A--------Z',
            '|pm.z..zc!',
            '|...VV.s.!',
            '|...VV...!',
            '|u..vv...!',
            '|...VV...!',
            '|..vvvv..!',
            'l^^^vv^^^r',
        ), (29, 22), 4, (4, 4), (6, 3), vehicle=True),
        room('home-1', '南街住家', 759, (
            'A----Z',
            '|bwa.!',
            '|B...!',
            '|o.f.!',
            'l^^^.r',
        ), (6, 26), 4, material='timber'),
        room('home-2', '东岸酒吧', 762, (
            'A----Z',
            '|u..p!',
            '|..mm!',
            '|....!',
            'l^.^^r',
        ), (32, 6), 2, (2, 3), (2, 1), material='adobe'),
    ]
    rooms_by_key = {plan['key']: plan for plan in rooms}
    rooms_by_key['vehicle']['objects'][0]['label'] = '战车道具柜台'
    rooms_by_key['vehicle']['objects'].append({
        'id': 'facility.r01.vehicle-equipment', 'kind': 'facility', 'label': '战车装备柜台',
        'text': '主炮和发动机都在右边这柜。换大件之前，先算算还剩多少载重。',
        'x': 8, 'y': 4, 'width': 1, 'height': 1, 'resident': {'x': 8, 'y': 2},
    })
    rooms_by_key['guild']['objects'].append({
        'id': 'notice.r01.rivetjaw', 'kind': 'landmark', 'label': '通缉海报',
        'x': 7, 'y': 2, 'width': 1, 'height': 1,
    })
    rooms_by_key['home-2']['objects'][0]['id'] = 'facility.r01.bar'
    return rooms


def rebuild_rust_rooms(source, rooms):
    """Build the exterior doorways on the same town street and river map."""
    layers = {layer['name']: layer for layer in source['layers']}
    width, height = source['width'], source['height']
    cells = {l: layers[l]['data'] for l in ('Ground', 'Roads', 'Structures', 'Decor', 'Occlusion')}

    def index(x, y):
        assert 0 <= x < width and 0 <= y < height, (x, y)
        return y * width + x

    def clear_cell(x, y, floor):
        i = index(x, y)
        for name, data in cells.items():
            data[i] = floor if name == 'Ground' else 0

    def apron(x, y, w, h, material):
        for ty in range(y, y + h):
            for tx in range(x, x + w):
                clear_cell(tx, ty, material)

    def foot_yard(x, y, w, h):
        for ty in range(y, y + h):
            for tx in range(x, x + w):
                i = index(tx, ty)
                if 692 <= cells['Ground'][i] <= 695:
                    cells['Ground'][i] = 796

    def facade(left, bottom, size, first, door_x=None, garage=False):
        for dy in range(3):
            for dx in range(size):
                i = index(left + dx, bottom - 2 + dy)
                slot = 0 if dx == 0 else 2 if dx == size - 1 else 1
                cells['Structures'][i] = first + dy * 3 + slot
        if door_x is not None:
            cells['Structures'][index(door_x, bottom)] = 826 if garage else first + 9
            if garage:
                cells['Structures'][index(door_x + 1, bottom)] = 827

    for i, gid in enumerate(cells['Structures']):
        if 414 <= gid <= 543:
            cells['Structures'][i] = 0

    # Reset the facility lots to their exterior grass or stone surfaces. No
    # interior walls, stock rooms or furniture are visible from the street.
    for x, y, w, h in ((4, 5, 9, 8), (13, 4, 7, 7), (24, 4, 10, 9),
                       (3, 14, 10, 8), (25, 15, 10, 8), (2, 23, 8, 5),
                       (28, 25, 7, 3), (28, 4, 9, 5)):
        apron(x, y, w, h, 692)
    for x in range(22, 25):
        cells['Structures'][index(x, 1)] = 567
    apron(7, 13, 2, 1, 688)
    apron(16, 11, 2, 2, 688)
    apron(26, 13, 5, 2, 688)
    apron(5, 22, 10, 2, 688)
    apron(23, 23, 13, 2, 688)
    apron(5, 27, 3, 1, 716)
    apron(31, 7, 3, 2, 716)
    apron(20, 3, 1, 2, 692)
    apron(12, 5, 1, 3, 692)

    doors = {room['key']: room['door'] for room in rooms}
    facade(4, doors['equipment']['y'], 8, 797, doors['equipment']['x'])
    facade(13, doors['tools']['y'], 7, 807, doors['tools']['x'])
    facade(24, doors['guild']['y'], 10, 807, doors['guild']['x'])
    facade(3, doors['father']['y'], 10, 797, doors['father']['x'], garage=True)
    facade(25, doors['vehicle']['y'], 10, 807, doors['vehicle']['x'], garage=True)
    facade(2, doors['home-1']['y'], 6, 797, doors['home-1']['x'])
    facade(29, doors['home-2']['y'], 7, 807, doors['home-2']['x'])
    facade(3, 4, 3, 797)
    facade(10, 4, 3, 807)
    facade(21, 4, 3, 797)

    cells['Decor'][index(6, 12)] = RUST_ROOM_MODULES['e']
    cells['Decor'][index(16, 10)] = RUST_ROOM_MODULES['h']
    cells['Decor'][index(31, 12)] = RUST_ROOM_MODULES['n']
    cells['Decor'][index(31, 6)] = RUST_ROOM_MODULES['q']

    for yard in ((5, 2, 5, 4), (13, 2, 8, 2), (24, 2, 15, 3),
                 (36, 4, 3, 10), (34, 7, 5, 10), (2, 5, 2, 9), (1, 17, 2, 6)):
        foot_yard(*yard)
    for dy in range(2):
        for dx in range(2):
            cells['Decor'][index(14 + dx, 23 + dy)] = 748

    keys = ('father', 'equipment', 'tools', 'vehicle', 'guild')
    for obj in layers['ReviewLabels']['objects']:
        suffix = int(obj['name'].rsplit('.', 1)[-1]) - 1
        if 0 <= suffix < len(keys):
            door = doors[keys[suffix]]
            obj['x'], obj['y'] = door['x'] * T, door['y'] * T
    layers['Objects']['objects'] = []
    return source


def xml_props(parent,items):
    e=ET.SubElement(parent,'properties')
    for p in items:
        value=str(p['value']).lower() if isinstance(p['value'],bool) else str(p['value'])
        ET.SubElement(e,'property',name=p['name'],type=p['type'],value=value)


def write_xml(path,root):
    ET.indent(root,space='  ')
    ET.ElementTree(root).write(path,encoding='UTF-8',xml_declaration=True)


def to_tmx(source,path):
    a={k:str(source[k]).lower() if isinstance(source[k],bool) else str(source[k]) for k in ['version','tiledversion','orientation','renderorder','width','height','tilewidth','tileheight','nextlayerid','nextobjectid']}
    a['infinite']='0';root=ET.Element('map',a);xml_props(root,source['properties'])
    for tileset in source['tilesets']:
        ET.SubElement(root,'tileset',firstgid=str(tileset['firstgid']),
                      source=Path(tileset['source']).with_suffix('.tsx').as_posix())
    for layer in source['layers']:
        if layer['type']=='tilelayer':
            e=ET.SubElement(root,'layer',id=str(layer['id']),name=layer['name'],width=str(source['width']),height=str(source['height']))
            data=ET.SubElement(e,'data',encoding='csv')
            data.text='\n'+',\n'.join(','.join(map(str,layer['data'][y*source['width']:(y+1)*source['width']])) for y in range(source['height']))+'\n'
        else:
            e=ET.SubElement(root,'objectgroup',id=str(layer['id']),name=layer['name'],visible='0')
            for o in layer['objects']:
                node=ET.SubElement(e,'object',**{k:str(o[k]) for k in ['id','name','type','x','y','width','height']})
                xml_props(node,o['properties'])
    write_xml(path,root)


def write_tiles():
    rows=math.ceil(len(TILES)/COLS)
    atlas=Image.new('RGBA',(COLS*34,rows*34),(0,0,0,0))
    tile_defs=[]
    for i,tile in enumerate(TILES):
        x=(i%COLS)*34+1;y=(i//COLS)*34+1;im=tile['image']
        atlas.paste(im,(x,y))
        atlas.paste(im.crop((0,0,1,32)),(x-1,y));atlas.paste(im.crop((31,0,32,32)),(x+32,y))
        atlas.paste(im.crop((0,0,32,1)),(x,y-1));atlas.paste(im.crop((0,31,32,32)),(x,y+32))
        for xx,yy,sx,sy in [(x-1,y-1,0,0),(x+32,y-1,31,0),(x-1,y+32,0,31),(x+32,y+32,31,31)]:atlas.putpixel((xx,yy),im.getpixel((sx,sy)))
        tile_defs.append({'id':i,'type':tile['name'],'properties':props({k:tile[k] for k in ['walk','drive','collision']})})
    atlas.save(ASSETS/'wasteland_r01.png')
    ts={'type':'tileset','version':1.4,'tiledversion':'1.4.3','name':'wasteland_r01','tilewidth':32,'tileheight':32,'spacing':2,'margin':1,'columns':COLS,'tilecount':len(TILES),'image':'wasteland_r01.png','imagewidth':atlas.width,'imageheight':atlas.height,'tiles':tile_defs}
    dump(ASSETS/'wasteland_r01.tsj',ts)
    write_tsx(ts)


def write_tsx(ts):
    tsx=ET.Element('tileset',**{k:str(ts[k]) for k in ['version','tiledversion','name','tilewidth','tileheight','spacing','margin','tilecount','columns']})
    ET.SubElement(tsx,'image',source=ts['image'],width=str(ts['imagewidth']),height=str(ts['imageheight']))
    for tile in ts['tiles']:
        node=ET.SubElement(tsx,'tile',id=str(tile['id']),type=tile['type']);xml_props(node,tile['properties'])
    write_xml(ASSETS/'wasteland_r01.tsx',tsx)


def init_sources():
    targets=[ASSETS/f'{name}.{ext}' for name in ['World_R01','Town_RustRiver'] for ext in ['tmj','tmx']]+[ASSETS/'wasteland_r01.png',ASSETS/'wasteland_r01.tsj',ASSETS/'wasteland_r01.tsx']
    if any(p.exists() for p in targets):raise ValueError('Source exists; --init refuses to replace Tiled edits. Use --export.')
    ASSETS.mkdir(parents=True,exist_ok=True)
    create_tiles();write_tiles()
    for source in [world_source(),town_source()]:
        name=unprops(source)['sceneKey']
        dump(ASSETS/f'{name}.tmj',source)
        to_tmx(source,ASSETS/f'{name}.tmx')


def export_map(source,ts):
    p=unprops(source);w,h=source['width'],source['height']
    assert source['orientation']=='orthogonal' and not source['infinite'] and source['tilewidth']==source['tileheight']==T
    assert len(source['tilesets'])==1 and source['tilesets'][0]['firstgid']==1
    assert Path(source['tilesets'][0]['source']).stem==Path(ts['image']).stem
    defs={tile['id']+1:unprops(tile) for tile in ts['tiles']}
    walk=[0]*(w*h);drive=[0]*(w*h);visual=[]
    for layer in source['layers']:
        if layer['type']!='tilelayer':continue
        assert layer['width']==w and layer['height']==h and len(layer['data'])==w*h
        visual.append({'name':layer['name'],'data':layer['data']})
        for i,gid in enumerate(layer['data']):
            assert isinstance(gid,int) and (gid==0 or gid in defs),f'Unknown or flipped gid {gid}'
            if layer['name']=='Ground':assert gid,'Ground hole'
            if gid and defs[gid]['collision']:
                # Upper collision-bearing tiles override terrain: the bridge makes water passable.
                walk[i]=int(defs[gid]['walk']);drive[i]=int(defs[gid]['drive'])
    objects={}
    all_ids=[]
    for layer in source['layers']:
        if layer['type']!='objectgroup':continue
        result=[]
        for obj in layer['objects']:
            assert all(obj[k]%T==0 for k in ['x','y','width','height']),f'Off-grid {obj["name"]}'
            assert obj['rotation']==0,f'Rotated logic object {obj["name"]}'
            all_ids.append(obj['id'])
            result.append({'id':obj['name'],**{k:obj[k]//T for k in ['x','y','width','height']},**unprops(obj)})
        objects[layer['name']]=result
    assert len(all_ids)==len(set(all_ids)),'Duplicate Tiled object ID'
    logic={'id':p['mapId'],'sceneKey':p['sceneKey'],'title':p['title'],'width':w,'height':h,'tileSize':T,'contentVersion':p['contentVersion'],
        'walk':walk,'drive':drive,'spawns':{o['id']:{k:o[k] for k in ['x','y','facing']} for o in objects['Spawns']},
        'portals':[{k:v for k,v in o.items() if k not in ['width','height']} for o in objects['Portals']],
        'objects':[{k:v for k,v in o.items() if k in ['id','x','y','width','height','kind','label','flag','text',
                                                     'backgroundKey','residentX','residentY']} for o in objects['Objects']],
        'encounterZones':[{k:v for k,v in o.items() if k in ['id','x','y','width','height','tableId','backgroundKey','enabled']} for o in objects['EncounterZones']]}
    view={'width':w,'height':h,'tileSize':T,'layers':visual,'atlas':(ASSETS.relative_to(ROOT/'client')/ts['image']).as_posix(),
        'columns':ts['columns'],'margin':ts['margin'],'spacing':ts['spacing'],'placeholder':True}
    events={'safeZones':objects['SafeZones'],'eventObjects':objects['Objects'],'encounterRules':objects['EncounterZones'],
        'actorFootprint':{'walk':[1,1],'drive':[2,2]},'coordinates':'top-left tile origin, x east, y south',
        'encounterPolicy':'safeZones exclude random encounters; enable encounter zones only after runtime encounter implementation and R01_HOME',
        'renderPolicy':'visible-enemy spriteKey is a dynamic entity; never bake it into the tile ground or respawn resolved IDs'}
    return logic,view,events,objects['ReviewLabels']


def fits(logic,x,y,mode,footprint=1):
    return all(0<=x+dx<logic['width'] and 0<=y+dy<logic['height'] and logic[mode][(y+dy)*logic['width']+x+dx]
               for dy in range(footprint) for dx in range(footprint))


def route(logic,start,target,mode='drive',footprint=1,forbidden=None):
    a=(start['x'],start['y']);b=(target['x'],target['y']);q=deque([a]);prev={a:None}
    def allowed(x,y):
        return fits(logic,x,y,mode,footprint) and (not forbidden or not any(forbidden[0]<=x+dx<forbidden[0]+forbidden[2] and forbidden[1]<=y+dy<forbidden[1]+forbidden[3] for dy in range(footprint) for dx in range(footprint)))
    if not allowed(*a):return None
    while q:
        p=q.popleft()
        if p==b:
            points=[]
            while p is not None:points.append(p);p=prev[p]
            return points[::-1]
        for dx,dy in [(0,-1),(1,0),(0,1),(-1,0)]:
            n=(p[0]+dx,p[1]+dy)
            if n not in prev and allowed(*n):prev[n]=p;q.append(n)
    return None


def validate(entries,ts):
    checks=[];ids=set();maps={entry[0]['id']:entry[0] for entry in entries}
    for logic,view,events,labels in entries:
        for obj in logic['objects']+logic['portals']+logic['encounterZones']:
            assert obj['id'] not in ids,f'Duplicate stable ID: {obj["id"]}'
            ids.add(obj['id']);assert 0<=obj['x']<logic['width'] and 0<=obj['y']<logic['height']
            assert obj['x']+obj.get('width',1)<=logic['width'] and obj['y']+obj.get('height',1)<=logic['height']
        for name,spawn in logic['spawns'].items():
            assert fits(logic,spawn['x'],spawn['y'],'drive',2),f'2x2 spawn blocked {logic["id"]}:{name}'
            assert all((spawn['x'],spawn['y'])!=(p['x'],p['y']) for p in logic['portals'])
        for portal in logic['portals']:
            assert portal['targetMapId'] in maps
            assert portal['targetSpawnId'] in maps[portal['targetMapId']]['spawns']
            assert portal['returnSpawnId'] in logic['spawns']
            assert route(logic,logic['spawns'][portal['returnSpawnId']],portal,'drive',2),f'Portal access {portal["id"]}'
        checks.append(f'{logic["id"]}: layers, GIDs, stable IDs, bounds, safe 2x2 spawns and round-trip portal references valid')
    world=maps['r01_world'];town=maps['r01_town'];start=world['spawns']['from_factory'];gate=world['portals'][0]
    for mode,size in [('walk',1),('drive',1),('drive',2)]:
        p=route(world,start,gate,mode,size);assert p,f'No factory-town path {mode}/{size}'
        checks.append(f'Factory to town: {mode}, {size}x{size} footprint, {len(p)-1} successful steps')
    story=next(o for o in world['objects'] if o['kind']=='story');blocked=tuple(story[k] for k in ['x','y','width','height'])
    for mode in ['walk','drive']:
        assert route(world,start,gate,mode,1,blocked) is None,f'Townsperson bypass {mode}'
    checks.append('Townsperson is unavoidable before entering town, on foot and by vehicle')
    # Validate the authored home road. An unrestricted shortest path can deliberately
    # leave it and cut across wilderness, which remains a legitimate player choice.
    roads=next(l['data'] for l in entries[0][1]['layers'] if l['name']=='Roads')
    road_map={**world,'drive':[int(bool(v and roads[i])) for i,v in enumerate(world['drive'])]}
    main=route(road_map,start,gate,'drive',2)
    assert main,'The continuous 2x2 home road is broken'
    zones=entries[0][2]['safeZones']
    assert all(any(z['x']<=x<z['x']+z['width'] and z['y']<=y<z['y']+z['height'] for z in zones) for x,y in main),'Safe route has a gap'
    assert not any(z['x']<=x<z['x']+z['width'] and z['y']<=y<z['y']+z['height'] for x,y in main for z in world['encounterZones']),'Encounter zone crosses mandatory route'
    checks.append('Mandatory home route is fully covered by safe zones and does not cross encounter rectangles')
    for obj in town['objects']:
        if obj['kind']=='facility':assert route(town,town['spawns']['south_gate'],obj,'walk'),f'Unreachable facility: {obj["id"]}'
    checks.append('All five town facilities reachable on foot from the south gate')
    boss=next(o for o in world['objects'] if o['kind']=='visible-enemy')
    assert route(world,world['spawns']['from_town'],{'x':boss['x'],'y':boss['y']+boss['height']},'drive',2),'Bounty approach blocked'
    checks.append('Optional bounty approach accessible with a 2x2 vehicle without blocking return home')
    # Padded atlas boundaries must equal the outer pixels of each actual tile.
    atlas=Image.open(ASSETS/ts['image']).convert('RGBA')
    for i in range(ts['tilecount']):
        x=i%COLS*34+1;y=i//COLS*34+1
        assert atlas.crop((x-1,y,x,y+32)).tobytes()==atlas.crop((x,y,x+1,y+32)).tobytes()
        assert atlas.crop((x+32,y,x+33,y+32)).tobytes()==atlas.crop((x+31,y,x+32,y+32)).tobytes()
        assert atlas.crop((x,y-1,x+32,y)).tobytes()==atlas.crop((x,y,x+32,y+1)).tobytes()
        assert atlas.crop((x,y+32,x+32,y+33)).tobytes()==atlas.crop((x,y+31,x+32,y+32)).tobytes()
    checks.append(f'{ts["tilecount"]} tile sprites: all four 1px extruded borders validated')
    return {'contentVersion':VERSION,'checks':checks,'passed':True,'runtimePreview':'not performed in Cocos/PinK','mainRoute':main}


def render(logic,view,ts):
    atlas=Image.open(ASSETS/ts['image']).convert('RGBA');tiles={}
    for i in range(ts['tilecount']):
        x=i%COLS*34+1;y=i//COLS*34+1;tiles[i+1]=atlas.crop((x,y,x+T,y+T))
    im=Image.new('RGBA',(logic['width']*T,logic['height']*T),SAND)
    for layer in view['layers']:
        for i,gid in enumerate(layer['data']):
            if gid:im.alpha_composite(tiles[gid],(i%logic['width']*T,i//logic['width']*T))
    return im


def review(logic,im,labels,report):
    W,H=im.size;canvas=Image.new('RGB',(W+480,H+120),(24,33,32));canvas.paste(im,(0,100));d=ImageDraw.Draw(canvas)
    font=lambda size:ImageFont.truetype(str(FONT),size)
    d.text((26,19),logic['title'],font=font(31),fill=(232,218,171))
    d.text((27,62),f'{logic["width"]} × {logic["height"]} 格   /   32 px 瓦片   /   首版布局与通路评审',font=font(19),fill=(151,170,155))
    if logic['id']=='r01_world':
        pts=[(x*T+16,y*T+116) for x,y in report['mainRoute']]
        d.line(pts,fill=(73,169,151),width=5)
    for label in labels:
        x,y=label['x']*T+16,label['y']*T+116;n=label['number']
        d.ellipse((x-16,y-16,x+16,y+16),fill=(28,46,42),outline=(231,192,109),width=2)
        d.text((x-7,y-12),str(n),font=font(18),fill=(243,221,165))
    x=W+30
    d.text((x,125),'地点与游玩顺序',font=font(26),fill=(230,212,164))
    y=184
    for label in labels:
        n=label['number'];d.text((x,y),f'{n:02}  {label["label"]}',font=font(20),fill=(224,216,185));y+=49
    y+=30
    notes=['青绿色路线：首次回家主路','支路内容不阻挡回家','暗雷区域待战斗系统启用','特殊怪为独立事件对象','建筑和地形均由瓦片拼接','人物 / 战车动画另行接入','地下研究室与厂房另设地图'] if logic['id']=='r01_world' else ['南门进入独立城镇场景','先回修理铺向父亲报平安','四类设施入口已预留','商店规则由 ECS 系统实现','出城回到大地图安全落点','此图不含人物和车辆动画']
    for line in notes:d.text((x,y),line,font=font(18),fill=(149,171,155));y+=39
    d.text((x,H+65),'R01 / 工程瓦片',font=font(18),fill=(151,135,95))
    return canvas


def export_all():
    PREVIEW.mkdir(parents=True,exist_ok=True)
    ts=json.loads((ASSETS/'wasteland_r01.tsj').read_text(encoding='utf-8'))
    write_tsx(ts)
    entries=[];sources=[]
    for name in ['World_R01','Town_RustRiver']:
        source=json.loads((ASSETS/f'{name}.tmj').read_text(encoding='utf-8'))
        sources.append(source);entries.append(export_map(source,ts))
    report=validate(entries,ts)
    for source,(logic,view,events,labels) in zip(sources,entries):
        dump(ASSETS/f'{logic["id"]}.logic.json',logic)
        dump(ASSETS/f'{logic["id"]}.view.json',view)
        dump(ASSETS/f'{logic["id"]}.events.json',events)
        to_tmx(source,ASSETS/f'{logic["sceneKey"]}.tmx')
        im=render(logic,view,ts)
        im.convert('RGB').save(PREVIEW/f'{logic["sceneKey"]}.png')
        review(logic,im,labels,report).save(PREVIEW/f'{logic["sceneKey"]}.review.png')
        # Collision is a generated diagnostic only; it is not a second editable source.
        debug=im.copy();overlay=Image.new('RGBA',im.size,(0,0,0,0));d=ImageDraw.Draw(overlay)
        for i,v in enumerate(logic['walk']):
            x=i%logic['width']*T;y=i//logic['width']*T
            c=(199,65,62,105) if not v else (225,182,69,110) if not logic['drive'][i] else None
            if c:d.rectangle((x,y,x+31,y+31),fill=c)
        debug.alpha_composite(overlay);debug.convert('RGB').save(PREVIEW/f'{logic["sceneKey"]}.collision.png')
    world_im=Image.open(PREVIEW/'World_R01.png')
    for name,box in [('factory_and_meeting',(8,13,21,24)),('town_gate',(43,28,62,43))]:
        world_im.crop(tuple(v*T for v in box)).resize(((box[2]-box[0])*T*2,(box[3]-box[1])*T*2),Image.Resampling.NEAREST).save(PREVIEW/f'{name}.png')
    hashes={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in ASSETS.iterdir() if p.suffix in ['.tmj','.tsj','.png']}
    dump(ASSETS/'source-manifest.json',{'contentVersion':VERSION,'authoritative':'TMJ + TSJ + atlas PNG; TMX/TSX are generated compatibility outputs','sha256':hashes})
    dump(PREVIEW/'validation.json',report)
    print(json.dumps({k:v for k,v in report.items() if k!='mainRoute'},ensure_ascii=False,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rust-rooms', action='store_true', help='apply the Rust River room plan to its TMJ')
    if not parser.parse_args().rust_rooms:
        parser.error('Use --rust-rooms or export the current town with build_fc_tiles.py --export.')
    target = ASSETS/'Town_RustRiver.tmj'
    rooms = rust_rooms()
    dump(target, rebuild_rust_rooms(json.loads(target.read_text(encoding='utf-8')), rooms))
    dump(ASSETS/'r01_town.rooms.json', rooms)
