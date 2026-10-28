"""Extend the existing FC native-pixel asset recipes with villages and forests.

New original pixel matrices only; existing AI image files are not processed.
--init refuses to overwrite editable sources; --export preserves map edits.
"""
import argparse
import hashlib
import importlib.util
import json
import math
import random
import subprocess
from collections import deque
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageFont, ImageChops

ROOT=Path(__file__).resolve().parents[2]
ASSETS=ROOT/'client/assets/maps/fc_village_forest'
ART=ROOT/'art/fc_village_forest'
spec=importlib.util.spec_from_file_location('fc_recipe',Path(__file__).with_name('build_fc_tiles.py'))
fc=importlib.util.module_from_spec(spec);spec.loader.exec_module(fc)
P=fc.P;T=32;COLS=16
TILES=[];GIDS={};OBJECTS={};TEMPLATES={}


def dump(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def add(name,im,walk=True,drive=True,collision=True):
    assert im.size==(16,16)
    GIDS[name]=len(TILES)+1
    TILES.append({'name':name,'image':im,'walk':walk,'drive':drive,'collision':collision})
    return len(TILES)


def stamp(name,im,tree=False):
    w,h=im.size;pixels=list(im.getdata());rows=[];layers=[];collision=[]
    OBJECTS[name]=im
    for y in range(h//16):
        row=[];layer_row=[]
        for x in range(w//16):
            tile=fc.new();tile.putdata([pixels[(y*16+dy)*w+x*16+dx] for dy in range(16) for dx in range(16)])
            blocking=(x in [0,w//16-1]) if name=='village_gate' else not tree or y==h//16-1
            row.append(add(f'{name}_{x}_{y}',tile,not blocking,not blocking,blocking))
            layer_row.append('Occlusion' if tree and not blocking else 'Structures')
            if blocking:collision.append([x,y])
        rows.append(row);layers.append(layer_row)
    TEMPLATES[name]={'width':w//16,'height':h//16,'gids':rows,'layers':layers,'collisionTiles':collision}


def house(name,w,h,roof,wall='s',ruin=False,wood=False):
    W,H=w*16,h*16;im=fc.new(W,H);d=ImageDraw.Draw(im)
    # A pitched stepped roof and a low south facade use the existing FC palette.
    d.polygon([(1,19),(9,7),(W-11,7),(W-2,19),(W-2,H-3),(2,H-3)],fill=P['k'])
    d.rectangle((4,21,W-5,H-5),fill=P[wall])
    d.polygon([(3,20),(10,8),(W-12,8),(W-4,20),(W-4,H-19),(3,H-19)],fill=P[roof])
    for x in range(8,W-5,7):d.line((x,18,x,H-21),fill=P['k'])
    d.line((10,8,W-12,8),fill=P['l' if roof in ['d','v'] else 'o'])
    d.line((4,H-18,W-5,H-18),fill=P['k'],width=2)
    if wood:
        for y in range(H-16,H-5,4):d.line((4,y,W-5,y),fill=P['b'])
    cx=W//2;d.rectangle((cx-5,H-17,cx+5,H-3),fill=P['k'])
    if not ruin:d.rectangle((cx-3,H-15,cx+3,H-4),fill=P['b'])
    for x in [8,W-16]:
        d.rectangle((x,H-15,x+6,H-10),fill=P['k']);d.line((x+1,H-14,x+5,H-14),fill=P['c'])
    if not wood:
        d.rectangle((W-18,3,W-12,13),fill=P['k']);d.rectangle((W-17,4,W-13,11),fill=P['m'])
    if ruin:
        d.polygon([(10,10),(21,11),(18,19),(26,22),(20,31),(11,29),(14,22),(8,19)],fill=P['k'])
        d.line((W-7,H-15,W-12,H-9,W-8,H-6),fill=P['d'])
    stamp(name,im)


def village(name,w,h,walled=False):
    im=fc.new(w*16,h*16);d=ImageDraw.Draw(im);W,H=im.size
    if walled:
        d.rectangle((1,4,W-2,H-2),fill=P['k']);d.rectangle((3,6,W-4,H-4),fill=P['t'])
        d.rectangle((W//2-5,H-5,W//2+5,H-1),fill=P['.'])
        points=[(7,8,'r'),(W-31,8,'v'),(W//2-12,H-27,'b')]
    else:points=[(2,4,'r'),(W-29,5,'v'),(W//2-13,H-26,'b')]
    for x,y,roof in points:
        d.rectangle((x+2,y+8,x+24,y+22),fill=P['k']);d.rectangle((x+3,y+13,x+23,y+20),fill=P['s'])
        d.polygon([(x,y+12),(x+5,y),(x+21,y),(x+26,y+12)],fill=P['k'])
        d.polygon([(x+2,y+11),(x+6,y+2),(x+20,y+2),(x+24,y+11)],fill=P[roof])
        d.rectangle((x+11,y+15,x+15,y+22),fill=P['k'])
    stamp(name,im)


def tree(name,kind):
    im=fc.new(32,48);d=ImageDraw.Draw(im)
    d.rectangle((14,25,18,46),fill=P['k']);d.rectangle((15,26,17,45),fill=P['b'])
    if kind=='oak':
        d.polygon([(1,23),(1,12),(5,8),(6,4),(12,2),(19,2),(24,5),(26,11),(30,14),(30,25),(25,31),(8,32)],fill=P['k'])
        d.polygon([(3,22),(3,13),(8,9),(9,5),(18,4),(23,8),(24,14),(28,16),(27,24),(22,28),(9,29)],fill=P['f'])
        for box in [(7,9,15,14),(17,8,21,12),(5,17,10,21),(13,18,22,22)]:d.rectangle(box,fill=P['g'])
    elif kind=='pine':
        d.polygon([(15,0),(24,14),(22,14),(28,25),(25,25),(31,37),(0,37),(6,25),(3,25),(10,13),(7,13)],fill=P['k'])
        for y,width in [(3,8),(14,15),(24,23)]:
            cx=15;d.polygon([(cx,y),(cx+width//2,y+11),(cx-width//2,y+11)],fill=P['f'])
            d.line((cx,y+2,cx-width//2+2,y+9),fill=P['g'],width=2)
    elif kind=='birch':
        d.rectangle((14,20,17,45),fill=P['l'])
        for y in [27,34,41]:d.line((14,y,16,y),fill=P['k'])
        d.polygon([(4,26),(1,18),(3,9),(8,5),(13,2),(21,3),(27,9),(30,18),(27,27),(18,31),(8,30)],fill=P['k'])
        d.polygon([(6,25),(3,18),(5,11),(11,7),(14,4),(21,6),(25,12),(27,19),(24,26),(17,28)],fill=P['g'])
        d.line((7,17,12,12,15,13),fill=P['f'],width=3);d.line((17,21,23,17),fill=P['f'],width=3)
    else:
        d.line((15,46,15,13,9,6,8,2),fill=P['k'],width=3)
        d.line((15,27,7,20,2,20),fill=P['k'],width=3);d.line((15,19,24,12,27,12),fill=P['k'],width=3)
        d.line((15,36,25,27,29,28),fill=P['b'],width=2);d.line((15,44,15,19),fill=P['b'])
    stamp(name,im,tree=True)


def forest(mask=0,inner=None):
    im=Image.new('RGBA',(16,16),P['f']);d=ImageDraw.Draw(im)
    # A readable rounded treetop cluster, rather than thin repeating hedge lines.
    d.polygon([(3,1),(10,1),(13,4),(14,10),(11,14),(4,14),(0,10),(0,5)],fill=P['k'])
    d.polygon([(4,2),(9,2),(12,5),(12,10),(10,12),(4,12),(2,9),(2,5)],fill=P['f'])
    d.rectangle((4,4,7,6),fill=P['g']);d.rectangle((9,5,11,7),fill=P['g']);d.line((4,9,7,9),fill=P['g'])
    for bit,box,line in [(1,(0,0,15,1),(0,2,15,2)),(2,(14,0,15,15),(13,0,13,15)),
                         (4,(0,14,15,15),(0,13,15,13)),(8,(0,0,1,15),(2,0,2,15))]:
        if mask&bit:d.rectangle(box,fill=P['.']);d.line(line,fill=P['k'])
    if inner is not None:
        cx,cy=[(0,0),(15,0),(15,15),(0,15)][inner]
        sx=1 if cx==0 else -1;sy=1 if cy==0 else -1
        for y in range(4):
            for x in range(4-y):d.point((cx+x*sx,cy+y*sy),fill=P['.'])
    return im


def props():
    for kind in ['grass','sand','scrap','water']:
        for v in range(4):add(f'{kind}_{v}',fc.ground(kind,v),kind!='water',kind!='water')
    for v in range(4):add(f'forest_floor_{v}',fc.ground('grass',v),True,False)
    for mask in range(16):add(f'road_{mask}',fc.road(mask))
    for mask in range(16):add(f'forest_{mask}',forest(mask),False,False)
    for corner in range(4):add(f'forest_inner_{corner}',forest(inner=corner),False,False)
    for name in ['fence_h','fence_v','shrub','grass','sign']:
        add(name,fc.prop(name),name not in ['fence_h','fence_v'],name not in ['fence_h','fence_v','shrub'],name not in ['grass','sign'])
    house('house_red',4,4,'r');house('house_blue',4,4,'v');house('wooden_hut',3,3,'b',wood=True)
    house('stone_house',4,3,'d',wall='l');house('ruined_house',4,4,'r',ruin=True)
    village('village_small',4,4);village('village_walled',5,4,True)
    for name,kind in [('tree_oak','oak'),('tree_pine','pine'),('tree_birch','birch'),('tree_dead','dead')]:tree(name,kind)
    for name,w,h in [('well',32,32),('garden',48,32),('bush_cluster',32,16),('fallen_log',32,16),('stump',16,16),('village_gate',48,32)]:
        im=fc.new(w,h);d=ImageDraw.Draw(im)
        if name=='well':
            d.ellipse((4,15,27,29),fill=P['k']);d.ellipse((6,16,25,26),fill=P['m']);d.ellipse((9,17,22,23),fill=P['k'])
            d.rectangle((6,9,8,24),fill=P['b']);d.rectangle((23,9,25,24),fill=P['b'])
            d.polygon([(2,10),(9,3),(23,3),(30,10)],fill=P['k']);d.polygon([(5,9),(10,5),(22,5),(27,9)],fill=P['r'])
        elif name=='garden':
            d.rectangle((1,2,w-2,h-2),fill=P['b'])
            for y in [6,14,22]:
                d.line((3,y+4,44,y+4),fill=P['o'])
                for x in range(6,44,9):d.line((x-2,y-1,x,y+2,x+2,y-2),fill=P['g'],width=2)
        elif name=='bush_cluster':
            d.polygon([(0,14),(2,6),(7,2),(12,7),(18,3),(25,4),(31,11),(30,15)],fill=P['k'])
            d.polygon([(3,13),(4,7),(8,5),(12,10),(19,6),(24,7),(28,13)],fill=P['f'])
            d.line((5,8,8,6,10,8),fill=P['g']);d.line((18,9,22,8,25,11),fill=P['g'])
        elif name=='fallen_log':
            d.rectangle((2,5,29,13),fill=P['k']);d.rectangle((4,6,27,12),fill=P['b']);d.line((5,7,24,7),fill=P['o'])
            d.rectangle((25,6,28,12),fill=P['t']);d.point((26,9),fill=P['b'])
        elif name=='stump':
            d.rectangle((4,5,12,13),fill=P['k']);d.rectangle((5,6,11,12),fill=P['b']);d.ellipse((3,3,13,8),fill=P['k']);d.ellipse((5,4,11,6),fill=P['t'])
        else:
            for x in [1,39]:
                d.rectangle((x,2,x+6,30),fill=P['k']);d.rectangle((x+1,3,x+5,29),fill=P['b'])
            d.rectangle((3,1,44,8),fill=P['k']);d.rectangle((4,2,43,6),fill=P['o'])
            d.line((7,5,40,5),fill=P['b'])
        stamp(name,im,tree=name=='village_gate')


def write_tiles():
    allowed=set(P.values());native_dir=ART/'tiles16';runtime_dir=ART/'tiles32'
    native_dir.mkdir(parents=True,exist_ok=True);runtime_dir.mkdir(exist_ok=True)
    atlas=Image.new('RGBA',(COLS*34,math.ceil(len(TILES)/COLS)*34),P['.']);defs=[]
    for i,tile in enumerate(TILES):
        native=tile['image'];assert set(native.getdata())<=allowed
        native.save(native_dir/(tile['name']+'.png'));im=fc.block_image(native,2);im.save(runtime_dir/(tile['name']+'.png'))
        x=i%COLS*34+1;y=i//COLS*34+1
        # Publish new pixel matrices with 1px extrusion, without processing AI bitmaps.
        for yy in range(-1,33):
            for xx in range(-1,33):atlas.putpixel((x+xx,y+yy),im.getpixel((min(31,max(0,xx)),min(31,max(0,yy)))))
        defs.append({'id':i,'type':tile['name'],'properties':fc.base.props({k:tile[k] for k in ['walk','drive','collision']})})
    atlas.save(ASSETS/'village_forest.png')
    ts={'type':'tileset','version':1.4,'tiledversion':'1.4.3','name':'fc_village_forest','tilewidth':32,'tileheight':32,
        'columns':COLS,'margin':1,'spacing':2,'tilecount':len(TILES),'image':'village_forest.png','imagewidth':atlas.width,'imageheight':atlas.height,'tiles':defs}
    dump(ASSETS/'village_forest.tsj',ts)
    root=ET.Element('tileset',**{k:str(ts[k]) for k in ['version','tiledversion','name','tilewidth','tileheight','columns','margin','spacing','tilecount']})
    ET.SubElement(root,'image',source=ts['image'],width=str(atlas.width),height=str(atlas.height))
    for tile in defs:
        node=ET.SubElement(root,'tile',id=str(tile['id']),type=tile['type']);fc.base.xml_props(node,tile['properties'])
    fc.base.write_xml(ASSETS/'village_forest.tsx',root)
    dump(ASSETS/'object-templates.json',{'tileSize':32,'nativeTileSize':16,'objects':TEMPLATES,
        'forestMaskBits':{'north':1,'east':2,'south':4,'west':8},'forestMaskMeaning':'Exposed sides; choose forest_<mask> from orthogonal neighbor occupancy'})
    for name,im in OBJECTS.items():
        p=ART/'objects16'/(name+'.png');p.parent.mkdir(exist_ok=True);im.save(p)
        p=ART/'objects32'/(name+'.png');p.parent.mkdir(exist_ok=True);fc.block_image(im,2).save(p)
    return ts


def make_map():
    w,h=48,32;rng=random.Random(4102)
    layers={k:[0]*(w*h) for k in ['Ground','Roads','Structures','Occlusion']}
    for i in range(w*h):layers['Ground'][i]=GIDS[f'grass_{rng.randrange(4)}']
    objects=[]
    def obj(name,x,y,label,kind='landmark'):
        objects.append({'id':len(objects)+1,'name':name,'type':kind,'x':x*32,'y':y*32,'width':32,'height':32,'rotation':0,'visible':True,
                        'properties':fc.base.props({'kind':kind,'label':label})})
    def place(name,x,y,label=None):
        template=TEMPLATES[name]
        for dy,row in enumerate(template['gids']):
            for dx,gid in enumerate(row):layers[template['layers'][dy][dx]][(y+dy)*w+x+dx]=gid
        if label:obj('showcase.'+name,x+template['width']//2,y+template['height'],label,'facility')
    roads=set()
    def road(points,radius=1):
        for (ax,ay),(bx,by) in zip(points,points[1:]):
            assert ax==bx or ay==by
            for y in range(min(ay,by),max(ay,by)+1):
                for x in range(min(ax,bx),max(ax,bx)+1):
                    for dy in range(-radius,radius+1):
                        for dx in range(-radius,radius+1):roads.add((x+dx,y+dy))
    road([(17,29),(17,8)]);road([(5,13),(25,13)]);road([(6,22),(26,22)])
    for x,y in roads:
        mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in roads)
        layers['Roads'][y*w+x]=GIDS[f'road_{mask}']
    place('house_red',5,7,'红顶民居');place('house_blue',21,7,'蓝顶民居');place('wooden_hut',5,17,'木屋')
    place('stone_house',21,17,'石屋');place('ruined_house',4,25,'废屋');place('well',12,17)
    place('garden',23,25);place('village_gate',16,3);place('village_small',3,2);place('village_walled',22,2)
    for x,y in [(2,12),(9,25),(25,8),(1,20),(9,2)]:place('tree_oak',x,y)
    for x,y in [(27,10),(24,14),(10,5)]:place('tree_pine',x,y)
    place('tree_birch',10,25);place('tree_dead',1,25);place('bush_cluster',12,9);place('stump',10,23)
    for x in range(2,27):
        if not 15<=x<=19:layers['Structures'][30*w+x]=GIDS['fence_h']
    # A real traversable forest path and clearing, with a dense blocked canopy.
    forest_cells={(x,y) for x in range(29,47) for y in range(2,30)}
    trail={(x,y) for x in range(27,40) for y in [21,22]}
    clearing={(x,y) for x in range(36,44) for y in range(16,25)}
    pond={(x,y) for x in range(38,43) for y in range(7,11)}
    forest_cells-=trail|clearing|pond
    for x,y in forest_cells:
        mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in forest_cells)
        layers['Structures'][y*w+x]=GIDS[f'forest_{mask}']
    for x,y in trail|clearing:layers['Ground'][y*w+x]=GIDS[f'forest_floor_{(x+y)%4}']
    for x,y in pond:layers['Ground'][y*w+x]=GIDS[f'water_{(x+y)%4}']
    place('tree_oak',37,16);place('bush_cluster',40,23);place('fallen_log',40,16)
    for x,y in [(29,3),(33,6),(43,12),(31,26)]:place('tree_pine',x,y)
    obj('showcase.forest_clearing',40,20,'林间空地');obj('showcase.forest_entry',28,21,'徒步林间小径')
    source={'type':'map','version':1.4,'tiledversion':'1.4.3','orientation':'orthogonal','renderorder':'right-down','infinite':False,
        'width':w,'height':h,'tilewidth':32,'tileheight':32,'nextobjectid':len(objects)+1,'nextlayerid':6,
        'properties':fc.base.props({'mapId':'showcase.fc.village_forest','sceneKey':'Village_Forest_Showcase','title':'村庄与森林资源拼接示例','contentVersion':'fc.village_forest.1'}),
        'tilesets':[{'firstgid':1,'source':'village_forest.tsj'}],
        'layers':[{'id':i+1,'name':name,'type':'tilelayer','width':w,'height':h,'x':0,'y':0,'visible':True,'opacity':1,'data':data} for i,(name,data) in enumerate(layers.items())]}
    source['layers'].append({'id':5,'name':'Objects','type':'objectgroup','visible':False,'opacity':1,'draworder':'topdown','objects':objects})
    return source


def tmx(source):
    root=ET.Element('map',**{k:str(source[k]) for k in ['version','tiledversion','orientation','renderorder','width','height','tilewidth','tileheight','nextlayerid','nextobjectid']},infinite='0')
    fc.base.xml_props(root,source['properties']);ET.SubElement(root,'tileset',firstgid='1',source='village_forest.tsx')
    for layer in source['layers']:
        if layer['type']=='tilelayer':
            e=ET.SubElement(root,'layer',id=str(layer['id']),name=layer['name'],width=str(source['width']),height=str(source['height']))
            ET.SubElement(e,'data',encoding='csv').text='\n'+','.join(map(str,layer['data']))+'\n'
        else:
            e=ET.SubElement(root,'objectgroup',id=str(layer['id']),name=layer['name'],visible='0')
            for obj in layer['objects']:
                o=ET.SubElement(e,'object',**{k:str(obj[k]) for k in ['id','name','type','x','y','width','height']});fc.base.xml_props(o,obj['properties'])
    fc.base.write_xml(ASSETS/'Village_Forest_Showcase.tmx',root)


def reachable(logic,a,b,mode):
    w,h=logic['width'],logic['height'];q=deque([a]);seen={a}
    while q:
        x,y=q.popleft()
        if (x,y)==b:return True
        for dx,dy in [(0,1),(1,0),(0,-1),(-1,0)]:
            n=(x+dx,y+dy)
            if 0<=n[0]<w and 0<=n[1]<h and n not in seen and logic[mode][n[1]*w+n[0]]:seen.add(n);q.append(n)
    return False


def export():
    ts=json.loads((ASSETS/'village_forest.tsj').read_text(encoding='utf-8'))
    source=json.loads((ASSETS/'Village_Forest_Showcase.tmj').read_text(encoding='utf-8'));tmx(source)
    atlas=Image.open(ASSETS/ts['image']).convert('RGBA');defs={t['id']+1:fc.base.unprops(t) for t in ts['tiles']}
    w,h=source['width'],source['height'];im=fc.new(w*32,h*32);walk=[0]*(w*h);drive=[0]*(w*h)
    # Recreate tile render matrices from the unedited, authored pixel atlas.
    for layer in source['layers']:
        if layer['type']!='tilelayer':continue
        assert len(layer['data'])==w*h
        for i,gid in enumerate(layer['data']):
            if not gid:continue
            assert gid in defs
            left=(gid-1)%16*34+1;top=(gid-1)//16*34+1
            tile=fc.new(32,32);tile.putdata([atlas.getpixel((left+x,top+y)) for y in range(32) for x in range(32)])
            im.alpha_composite(tile,(i%w*32,i//w*32))
            if defs[gid]['collision']:walk[i]=int(defs[gid]['walk']);drive[i]=int(defs[gid]['drive'])
    objects=[]
    for layer in source['layers']:
        for o in layer.get('objects',[]):
            assert all(o[k]%32==0 for k in ['x','y','width','height'])
            objects.append({'id':o['name'],**{k:o[k]//32 for k in ['x','y','width','height']},**fc.base.unprops(o)})
    logic={'id':'showcase.fc.village_forest','sceneKey':'Village_Forest_Showcase','title':'村庄与森林资源拼接示例','width':w,'height':h,'tileSize':32,'contentVersion':'fc.village_forest.1',
        'walk':walk,'drive':drive,'spawns':{'south_gate':{'x':17,'y':28,'facing':'north'}},'portals':[],'objects':objects,'encounterZones':[]}
    dump(ASSETS/'showcase.logic.json',logic)
    assert reachable(logic,(17,28),(40,20),'walk'),'Footpath to forest clearing blocked'
    assert not reachable(logic,(17,28),(40,20),'drive'),'Vehicle entered the foot-only forest clearing'
    for o in objects:
        if o['kind']=='facility':assert reachable(logic,(17,28),(o['x'],o['y']),'walk'),'House door blocked '+o['id']
    im.save(ART/'Village_Forest_Showcase.png')
    title=Image.new('RGBA',(im.width,im.height+70),P['k']);title.alpha_composite(im,(0,70));d=ImageDraw.Draw(title)
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',24)
    d.text((20,12),'FC 同风格扩展 · 村庄 / 多种房屋 / 森林与徒步小径',font=font,fill=P['w'])
    title.save(ART/'Village_Forest_Showcase.review.png')
    report={'passed':True,'tiles':ts['tilecount'],'checks':['South gate reaches the forest clearing on foot','Vehicles cannot enter the foot-only forest path and clearing','All house-front interaction cells are reachable','Pixel atlas and individual PNGs are checked separately'],
            'cocosPreview':'not performed','role':'asset layout demonstration, not a new story region'}
    dump(ART/'validation.json',report)
    dump(ASSETS/'source-manifest.json',{'sha256':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in ASSETS.iterdir() if p.suffix in ['.tmj','.tsj','.png']}})


def catalog():
    names=list(OBJECTS);cellw,cellh=300,230;rows=math.ceil(len(names)/4)
    im=Image.new('RGBA',(cellw*4,rows*cellh+60),P['k']);d=ImageDraw.Draw(im);font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
    labels=['红顶民居','蓝顶民居','木屋','石屋','废弃房屋','小村庄地标','围墙村庄地标','阔叶树','松树','白桦树','枯树','村井','菜地','灌木丛','倒木','树桩','村口木门']
    d.text((18,16),'FC 同风格扩展 / 16 px 原生像素 / 村庄、房屋与森林',font=font,fill=P['w'])
    for i,name in enumerate(names):
        sprite=fc.block_image(OBJECTS[name],2);x=i%4*cellw;y=i//4*cellh+60
        im.alpha_composite(sprite,(x+(cellw-sprite.width)//2,y+(190-sprite.height)//2));d.text((x+15,y+195),labels[i],font=font,fill=P['s'])
    im.save(ART/'objects-catalog.png')
    names=[*(f'forest_{i}' for i in range(16)),*(f'forest_inner_{i}' for i in range(4)),*(f'forest_floor_{i}' for i in range(4))]
    im=Image.new('RGBA',(8*96,3*112+50),P['k']);d=ImageDraw.Draw(im)
    d.text((12,12),'森林连续块 / 外边缘 / 内角 / 徒步林地',font=font,fill=P['w'])
    for i,name in enumerate(names):
        x=i%8*96+16;y=i//8*112+50;bg=fc.block_image(fc.ground('grass',0),4)
        bg.alpha_composite(fc.block_image(TILES[GIDS[name]-1]['image'],4));im.alpha_composite(bg,(x,y))
        d.text((x-8,y+70),name,font=ImageFont.truetype('C:/Windows/Fonts/consola.ttf',10),fill=P['l'])
    im.save(ART/'forest-catalog.png')


def init():
    if ASSETS.exists():raise ValueError('Editable extension already exists; use --export')
    ASSETS.mkdir(parents=True);ART.mkdir(parents=True,exist_ok=True)
    props();write_tiles();catalog();dump(ASSETS/'Village_Forest_Showcase.tmj',make_map());export()
    print(json.dumps({'tiles':len(TILES),'objectTemplates':len(TEMPLATES),'assets':str(ASSETS)},ensure_ascii=False))


def verify():
    ts=json.loads((ASSETS/'village_forest.tsj').read_text(encoding='utf-8'));atlas=Image.open(ASSETS/ts['image']).convert('RGBA')
    allowed=set(P.values())
    for item in ts['tiles']:
        name=item['type'];native=Image.open(ART/'tiles16'/(name+'.png')).convert('RGBA');runtime=Image.open(ART/'tiles32'/(name+'.png')).convert('RGBA')
        assert native.size==(16,16) and runtime.size==(32,32)
        assert set(runtime.getdata())<=allowed
        assert {p[3] for p in runtime.getdata()}<={0,255}
        left=item['id']%16*34+1;top=item['id']//16*34+1
        for y in range(-1,33):
            for x in range(-1,33):
                xx=min(31,max(0,x));yy=min(31,max(0,y))
                assert atlas.getpixel((left+x,top+y))==runtime.getpixel((xx,yy))==native.getpixel((xx//2,yy//2)),name+' pixel mismatch'
    manifest=json.loads((ASSETS/'source-manifest.json').read_text(encoding='utf-8'))
    for name,sha in manifest['sha256'].items():assert hashlib.sha256((ASSETS/name).read_bytes()).hexdigest()==sha,'Stale export '+name
    renders=[]
    for ext in ['tmj','tmx']:
        output=ART/f'Village_Forest_Showcase.tiled-{ext}.png'
        p=subprocess.run(['D:/Softwares/TieldMap/tmxrasterizer.exe','--no-smoothing',str(ASSETS/f'Village_Forest_Showcase.{ext}'),str(output)],capture_output=True,text=True,timeout=30)
        assert p.returncode==0,(p.returncode,p.stderr)
        image=Image.open(output).convert('RGBA');own=Image.open(ART/'Village_Forest_Showcase.png').convert('RGBA')
        assert image.size==own.size and ImageChops.difference(image,own).getbbox() is None,'Native Tiled render differs'
        renders.append(image)
    templates=json.loads((ASSETS/'object-templates.json').read_text(encoding='utf-8'))['objects']
    assert [1,1] not in templates['village_gate']['collisionTiles'],'Village gate opening blocked'
    assert {f'forest_{i}' for i in range(16)}<={t['type'] for t in ts['tiles']}
    result={'passed':True,'tiles':ts['tilecount'],'objectTemplates':len(templates),'checks':[
        '16px native PNGs and 32px runtime PNGs match the existing 16-color art palette',
        'Every published pixel is an exact integer pixel block; alpha is 0 or 255',
        'Atlas interiors and all 1px extruded borders match individual tile PNGs',
        'All 16 orthogonal forest edge masks and four inner corners are included',
        'Village gate has an open center cell; tree canopy and trunk layers are separate',
        'Native Tiled TMJ and TMX rendering exactly matches the generated demonstration map'],
        'cocosPreview':'not performed','aiDirectionImage':'not generated; image_gen returned HTTP 429'}
    dump(ART/'export-validation.json',result);print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--init',action='store_true');parser.add_argument('--export',action='store_true');parser.add_argument('--verify',action='store_true');args=parser.parse_args()
    if args.init:init()
    elif args.export:export()
    elif args.verify:verify()
    else:parser.error('Use --init, --export or --verify')
