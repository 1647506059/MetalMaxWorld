"""Author a fixed-coordinate, extensible first region using the existing FC assets.

Canonical sources: World_R01.world + 32x32 chunk TMJ files. --export preserves edits.
No terrain is generated at runtime. Unauthored neighbors are not playable terrain.
"""
from __future__ import annotations
import argparse
from collections import deque
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageFont, ImageChops

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'client/assets/maps/world_r01_streamed'
ART=ROOT/'art/world_r01_streamed'
FC=ROOT/'client/assets/maps/r01_fc'
VF=ROOT/'client/assets/maps/fc_village_forest'
SIZE=32;TILE=32;HALO=2;VERSION='world.r01.1'
LAYERS=['Ground','Roads','Decor','Structures','Occlusion']
G={};DEFS={};ATLAS=[]


def dump(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def props(v):
    return [{'name':k,'type':'bool' if isinstance(x,bool) else 'int' if isinstance(x,int) else 'string','value':x} for k,x in v.items()]


def unprops(obj):return {p['name']:p['value'] for p in obj.get('properties',[])}
def key(cx,cy):return f'{cx},{cy}'
def file_key(cx,cy):return f'chunk_{cx}_{cy}'
def noise(x,y):return ((x*73856093)^(y*19349663)^4102719)&0xffffffff


def xml_props(root,items):
    p=ET.SubElement(root,'properties')
    for item in items:
        x=item['value'];ET.SubElement(p,'property',name=item['name'],type=item['type'],value=str(x).lower() if isinstance(x,bool) else str(x))


def save_xml(path,root):
    ET.indent(root,space='  ');ET.ElementTree(root).write(path,encoding='UTF-8',xml_declaration=True)


def load_tiles(copy=False):
    G.clear();DEFS.clear();ATLAS.clear()
    # Current authored chunks use only the overworld atlas. The old palettes
    # are needed solely when explicitly creating the historical initial layout.
    legacy = copy or not (OUT/'overworld_fc.tsj').exists()
    for prefix,folder,original,name,first in ([('fc',FC,'wasteland_r01','terrain_fc',1),('vf',VF,'village_forest','village_forest',1025)] if legacy else []):
        ts=json.loads((folder/(original+'.tsj')).read_text(encoding='utf-8'))
        assert ts['tilecount']<=1024,'Tileset exhausted its reserved GID range'
        if copy:
            shutil.copyfile(folder/ts['image'],OUT/(name+'.png'))
            ts['name']=name;ts['image']=name+'.png';dump(OUT/(name+'.tsj'),ts)
            root=ET.Element('tileset',**{k:str(ts[k]) for k in ['version','tiledversion','name','tilewidth','tileheight','columns','margin','spacing','tilecount']})
            ET.SubElement(root,'image',source=name+'.png',width=str(ts['imagewidth']),height=str(ts['imageheight']))
            for tile in ts['tiles']:
                n=ET.SubElement(root,'tile',id=str(tile['id']),type=tile['type']);xml_props(n,tile['properties'])
            save_xml(OUT/(name+'.tsx'),root)
        else:ts=json.loads((OUT/(name+'.tsj')).read_text(encoding='utf-8'))
        assert ts['tilecount']<=1024 and all(0<=t['id']<1024 for t in ts['tiles']),'Reserved GID range exceeded'
        for tile in ts['tiles']:
            gid=first+tile['id'];G[prefix+'.'+tile['type']]=gid;DEFS[gid]=unprops(tile)
        ATLAS.append({'id':prefix,'firstGid':first,'count':ts['tilecount'],'image':name+'.png','tsx':name+'.tsx','tsj':name+'.tsj','columns':16,'margin':1,'spacing':2,'tileSize':32})
    # An additive overworld-scale atlas leaves the older town/interior assets intact.
    path=OUT/'overworld_fc.tsj'
    if path.exists():
        ts=json.loads(path.read_text(encoding='utf-8'));first=2049
        assert ts['tilecount']<=1024
        for tile in ts['tiles']:
            gid=first+tile['id'];G['ow.'+tile['type']]=gid;DEFS[gid]=unprops(tile)
        animations=[{'gid':first+t['id'],'frames':[{'gid':first+f['tileid'],'durationMs':f['duration']} for f in t['animation']]} for t in ts['tiles'] if t.get('animation')]
        ATLAS.append({'id':'ow','firstGid':first,'count':ts['tilecount'],'image':ts['image'],'tsx':'overworld_fc.tsx','tsj':path.name,'columns':16,'margin':1,'spacing':2,'tileSize':32,'animations':animations})


def tile_sets():return [{'firstgid':a['firstGid'],'source':a['tsj']} for a in ATLAS]


def draft_design():
    if any(a['id']=='ow' for a in ATLAS):
        import restyle_world_fc as current
        current.recipes()
        return current.Overworld().build()
    return Design().build()


def template(prefix,name):
    if prefix=='vf':
        t=json.loads((VF/'object-templates.json').read_text(encoding='utf-8'))['objects'][name]
        return [[gid+1024 for gid in row] for row in t['gids']],t['layers']
    cells={}
    for n,gid in G.items():
        start='fc.'+name+'_'
        if n.startswith(start):
            tail=n[len(start):].split('_')
            if len(tail)==2 and all(s.isdigit() for s in tail):cells[(int(tail[0]),int(tail[1]))]=gid
    w=max(x for x,y in cells)+1;h=max(y for x,y in cells)+1
    return [[cells[(x,y)] for x in range(w)] for y in range(h)],[['Structures']*w for _ in range(h)]


class Design:
    def __init__(self):
        self.layers={n:{} for n in LAYERS};self.roads=set();self.reserved=set();self.objects=[];self.safe=[];self.encounters=[]

    def river_left(self,y):
        if 16<=y<64:return 45+round(math.sin((y-16)/7))
        return 45+round(math.sin((y-(16 if y<16 else 64))/12))

    def woods(self,x,y):
        return (x<12+round(3*math.sin(y/7)) and y<28) or (y<10+round(3*math.sin(x/10)) and x<43) or x>80+round(4*math.sin(y/9)) or (y>84+round(4*math.sin(x/10)) and x<42) or (x<10 and 46<y<58)

    def outside(self,x,y):
        river=self.river_left(y)
        if river<=x<river+4:ground=G[f'fc.water_{noise(x,y)%4}']
        else:
            green=self.woods(x,y) or x<35 and y>56 or 50<x<80 and y>72 or abs(x-river)<7
            ground=G[f'fc.{"grass" if green else "sand"}_{noise(x,y)%4}']
        def forest(xx,yy):
            left=self.river_left(yy)
            return self.woods(xx,yy) and not left<=xx<left+4 and all((xx+dx,yy+dy) not in self.roads for dx in range(-2,3) for dy in range(-2,3))
        structure=0
        if forest(x,y):
            mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if not forest(x+dx,y+dy))
            structure=G[f'vf.forest_{mask}']
        return {'Ground':ground,'Roads':self.road_gid(x,y) if (x,y) in self.roads else 0,'Decor':0,'Structures':structure,'Occlusion':0}

    def road_gid(self,x,y):
        mask=sum(b for b,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in self.roads)
        return G[f'fc.road_{mask}']

    def put(self,layer,x,y,gid):self.layers[layer][(x,y)]=G[gid] if isinstance(gid,str) else gid

    def stamp(self,prefix,name,x,y):
        rows,layer_rows=template(prefix,name)
        for dy,row in enumerate(rows):
            for dx,gid in enumerate(row):self.put(layer_rows[dy][dx],x+dx,y+dy,gid);self.reserved.add((x+dx,y+dy))

    def road(self,points,width=3):
        lo=-(width//2)
        for (ax,ay),(bx,by) in zip(points,points[1:]):
            assert ax==bx or ay==by
            for y in range(min(ay,by),max(ay,by)+1):
                for x in range(min(ax,bx),max(ax,bx)+1):
                    for dy in range(lo,lo+width):
                        for dx in range(lo,lo+width):self.roads.add((x+dx,y+dy))

    def sample(self,x,y):
        result=self.outside(x,y)
        for name in LAYERS:
            if (x,y) in self.layers[name]:result[name]=self.layers[name][(x,y)]
        return result

    def build(self):
        source=json.loads((FC/'World_R01.tmj').read_text(encoding='utf-8'))
        # Preserve the established first-home route, shifted once into global coordinates.
        for layer in source['layers']:
            if layer['type']!='tilelayer':continue
            for i,gid in enumerate(layer['data']):
                x=i%source['width'];y=i//source['width']
                # Discard the old rectangular rock frame; the landscape continues outward.
                if x in [0,source['width']-1] or y in [0,source['height']-1]:continue
                self.put(layer['name'],x+16,y+16,gid)
                if layer['name']=='Roads' and gid:self.roads.add((x+16,y+16))
        events=json.loads((FC/'r01_world.events.json').read_text(encoding='utf-8'))
        for collection,target in [('eventObjects',self.objects),('safeZones',self.safe),('encounterRules',self.encounters)]:
            for old in events[collection]:target.append({**old,'x':old['x']+16,'y':old['y']+16})
        # A continuous ridge makes the first townsperson event unavoidable within R01.
        for y in [36,37]:
            for x in range(0,self.river_left(y)):
                if not 28<=x<=32:self.put('Structures',x,y,f'fc.rock_{noise(x,y)%4}')
        self.road([(40,41),(40,62),(18,62),(18,73),(-6,73)],4)
        self.road([(62,51),(60,51),(60,64),(68,64),(68,101)],4)
        self.road([(76,22),(89,22),(89,42),(101,42)],4)
        self.road([(18,73),(18,82),(28,82)],3)
        self.road([(68,72),(60,72),(60,78)],3)
        self.safe.append({'id':'safe.r01.bridge_widening','x':38,'y':39,'width':5,'height':5,'excludeRandomEncounters':True,'reason':'first-home-route'})
        for x,y in self.roads:
            if not (16<=x<80 and 16<=y<64) or self.layers['Roads'].get((x,y),0)==0:
                self.put('Roads',x,y,self.road_gid(x,y))
        # Newly added outdoor points use the village/forest expansion assets.
        self.stamp('vf','ruined_house',7,66);self.stamp('vf','wooden_hut',23,65)
        self.stamp('vf','stone_house',8,77);self.stamp('vf','well',22,76);self.stamp('vf','garden',24,77)
        self.stamp('vf','village_small',58,77)
        for name,x,y in [('tree_oak',4,62),('tree_birch',28,69),('tree_pine',31,80),('tree_dead',5,75),('bush_cluster',23,82),('fallen_log',81,70)]:
            self.stamp('vf',name,x,y)
        self.objects.extend([
            {'id':'landmark.r01.abandoned_hamlet','x':9,'y':71,'width':3,'height':2,'kind':'landmark','label':'旧林聚落遗址'},
            {'id':'landmark.r01.south_village','x':58,'y':77,'width':4,'height':4,'kind':'landmark','label':'南岸村落地标','text':'仅为地标预留，村内场景与任务尚未接入。'},
            {'id':'direction.r01.west','x':1,'y':72,'width':2,'height':3,'kind':'direction','label':'西部旧道延伸口'},
            {'id':'direction.r01.south','x':67,'y':93,'width':3,'height':2,'kind':'direction','label':'南部荒原延伸口'},
        ])
        for o in self.objects:
            if o['id']=='direction.r01.next':o.update(x=93,y=41,width=2,height=3,label='第二地区方向 · 东部旧公路')
        self.encounters.append({'id':'zone.r01.outer_forest','x':81,'y':58,'width':14,'height':29,'tableId':'encounter.r01.forest','backgroundKey':'battle.bg.r01.forest','enabled':False,'unlockFlag':'R01_HOME'})
        # Calculate forest edge tiles in GLOBAL space, never independently per chunk.
        def forest_here(x,y):
            return self.woods(x,y) and self.sample(x,y)['Ground'] not in {G[f'fc.water_{v}'] for v in range(4)} and all((x+dx,y+dy) not in self.roads for dx in range(-2,3) for dy in range(-2,3)) and (x,y) not in self.reserved and self.layers['Structures'].get((x,y),0)==0
        forest_cells={(x,y) for y in range(-HALO-1,96+HALO+1) for x in range(-HALO-1,96+HALO+1) if forest_here(x,y)}
        for y in range(-HALO,96+HALO):
            for x in range(-HALO,96+HALO):
                p=self.sample(x,y);water=p['Ground'] in {G[f'fc.water_{v}'] for v in range(4)}
                if (x,y) in forest_cells:
                    mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in forest_cells)
                    self.put('Ground',x,y,f'fc.grass_{noise(x,y)%4}');self.put('Structures',x,y,f'vf.forest_{mask}')
                elif water and not self.layers['Decor'].get((x,y),0):
                    mask=sum(bit for bit,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if not self.river_left(y+dy)<=x+dx<self.river_left(y+dy)+4)
                    self.put('Decor',x,y,f'fc.bank_{mask}')
        return self


def write_tmx(source,path):
    root=ET.Element('map',version='1.4',tiledversion='1.4.3',orientation='orthogonal',renderorder='right-down',width=str(source['width']),height=str(source['height']),tilewidth='32',tileheight='32',infinite='0',nextlayerid=str(source['nextlayerid']),nextobjectid=str(source['nextobjectid']))
    xml_props(root,source['properties'])
    for ts in source['tilesets']:ET.SubElement(root,'tileset',firstgid=str(ts['firstgid']),source=ts['source'].replace('.tsj','.tsx'))
    for layer in source['layers']:
        if layer['type']=='tilelayer':
            e=ET.SubElement(root,'layer',id=str(layer['id']),name=layer['name'],width=str(source['width']),height=str(source['height']))
            ET.SubElement(e,'data',encoding='csv').text='\n'+','.join(map(str,layer['data']))+'\n'
        else:
            e=ET.SubElement(root,'objectgroup',id=str(layer['id']),name=layer['name'],visible='0')
            for o in layer['objects']:
                n=ET.SubElement(e,'object',**{k:str(o[k]) for k in ['id','name','type','x','y','width','height']});xml_props(n,o['properties'])
    save_xml(path,root)


def make_chunk(cx,cy,sample,objects):
    ox,oy=cx*SIZE,cy*SIZE
    source={'type':'map','version':1.4,'tiledversion':'1.4.3','orientation':'orthogonal','renderorder':'right-down','width':SIZE,'height':SIZE,'tilewidth':32,'tileheight':32,'infinite':False,
        'nextlayerid':7,'nextobjectid':1,'properties':props({'worldId':'world.wasteland','regionId':'region.rust_river','chunkX':cx,'chunkY':cy,'worldTileX':ox,'worldTileY':oy,'contentVersion':VERSION}),
        'tilesets':tile_sets(),'layers':[]}
    for name in LAYERS:
        source['layers'].append({'id':len(source['layers'])+1,'name':name,'type':'tilelayer','x':0,'y':0,'width':SIZE,'height':SIZE,'visible':True,'opacity':1,
            'data':[sample(ox+x,oy+y)[name] for y in range(SIZE) for x in range(SIZE)]})
    owned=[]
    for obj in objects:
        if obj['x']//SIZE!=cx or obj['y']//SIZE!=cy:continue
        fields={k:v for k,v in obj.items() if k not in ['id','x','y','width','height']}
        owned.append({'id':len(owned)+1,'name':obj['id'],'type':obj.get('kind','landmark'),'x':(obj['x']-ox)*32,'y':(obj['y']-oy)*32,'width':obj.get('width',1)*32,'height':obj.get('height',1)*32,'rotation':0,'visible':True,'properties':props(fields)})
    source['layers'].append({'id':6,'name':'WorldObjects','type':'objectgroup','visible':False,'opacity':1,'draworder':'topdown','objects':owned});source['nextobjectid']=len(owned)+1
    return source


def init():
    if OUT.exists():raise ValueError('World sources already exist; use --export, never rerun initial layout over Tiled edits')
    OUT.mkdir(parents=True);ART.mkdir(parents=True,exist_ok=True);load_tiles(copy=True)
    design=Design().build();entries=[]
    for cy in range(3):
        for cx in range(3):
            file=file_key(cx,cy)+'.tmj';dump(OUT/file,make_chunk(cx,cy,design.sample,design.objects))
            entries.append({'fileName':file,'x':cx*SIZE*TILE,'y':cy*SIZE*TILE,'width':SIZE*TILE,'height':SIZE*TILE})
    dump(OUT/'World_R01.world',{'type':'world','onlyShowAdjacentMaps':True,'maps':entries})
    dump(OUT/'world-rules.json',{'worldId':'world.wasteland','regionId':'region.rust_river','version':VERSION,'chunkSize':SIZE,'tileSize':TILE,'haloSize':HALO,
        'spawns':{'from_factory':{'x':30,'y':33,'facing':'south'},'from_town':{'x':62,'y':51,'facing':'west'}},
        'portals':[{'id':'portal.r01.rust_river','x':65,'y':51,'width':1,'height':1,'targetMapId':'r01_town','targetSpawnId':'south_gate','returnSpawnId':'from_town','requiresFlag':'R01_FATHER_NEWS'}],
        'safeZones':design.safe,'encounterZones':design.encounters,
        'extensionPorts':[{'id':'r01.east.road','side':'east','x':96,'y':42,'width':4,'type':'road','nextRegion':'region.r02','requiresFlag':'R01_HOME'},
            {'id':'r01.west.road','side':'west','x':-1,'y':73,'width':4,'type':'road'},
            {'id':'r01.south.road','side':'south','x':68,'y':96,'width':4,'type':'road'},
            {'id':'r01.north.river','side':'north','x':design.river_left(-1),'y':-1,'width':4,'type':'river'},
            {'id':'r01.south.river','side':'south','x':design.river_left(96),'y':96,'width':4,'type':'river'}],
        'coordinates':'global integer tiles; x east, y south; chunks floor-divided including negative coordinates',
        'migration':{'fromContentVersion':'r01.fc.1','legacyMapId':'r01_world','tileOffset':{'x':16,'y':16},'otherVersions':'require explicit migration; do not apply this offset to r01.prototype.1'}})
    # Lock a two-tile collar, both inside and outside the current authored boundary.
    collar={}
    for y in range(-HALO,96+HALO):
        for x in range(-HALO,96+HALO):
            if x<HALO or x>=96-HALO or y<HALO or y>=96-HALO:collar[f'{x},{y}']=design.sample(x,y)
    dump(OUT/'edge-contracts.json',{'version':1,'collarWidth':HALO,'originalBounds':{'x':0,'y':0,'width':96,'height':96},'samples':collar,
        'rule':'Existing outer collar is locked. New neighbors must match samples at their shared edge. Change contracts only with an explicit content migration.'})
    export()


def sources():
    world=json.loads((OUT/'World_R01.world').read_text(encoding='utf-8'));chunks={};objects=[]
    for entry in world['maps']:
        src=json.loads((OUT/entry['fileName']).read_text(encoding='utf-8'));p=unprops(src)
        cx,cy=p['chunkX'],p['chunkY'];assert p['worldTileX']==cx*SIZE and p['worldTileY']==cy*SIZE
        assert entry['x']==cx*SIZE*TILE and entry['y']==cy*SIZE*TILE,'Do not move established chunk coordinates'
        assert entry['width']==entry['height']==SIZE*TILE,'World entry dimensions must equal the chunk dimensions'
        assert src['width']==src['height']==SIZE and src['tilewidth']==src['tileheight']==32
        assert src['tilesets']==tile_sets()
        assert key(cx,cy) not in chunks,'Duplicate chunk coordinate'
        layers={l['name']:l['data'] for l in src['layers'] if l['type']=='tilelayer'}
        assert set(layers)==set(LAYERS)
        for name,data in layers.items():
            assert len(data)==SIZE*SIZE
            assert all(isinstance(gid,int) and (gid==0 or gid in DEFS) for gid in data)
            if name=='Ground':assert all(data)
        for layer in src['layers']:
            for o in layer.get('objects',[]):
                assert o['rotation']==0 and all(o[k]%32==0 for k in ['x','y','width','height'])
                x,y=o['x']//32+cx*SIZE,o['y']//32+cy*SIZE
                assert x//SIZE==cx and y//SIZE==cy,'Object must be stored once, in its anchor owner chunk'
                objects.append({'id':o['name'],'x':x,'y':y,'width':o['width']//32,'height':o['height']//32,**unprops(o)})
        chunks[key(cx,cy)]={'cx':cx,'cy':cy,'source':src,'entry':entry,'layers':layers}
    assert len({o['id'] for o in objects})==len(objects),'Duplicate persistent world object'
    return world,chunks,objects


def passability(sample):
    walk,drive=0,0
    for name in LAYERS:
        gid=sample[name]
        if gid and DEFS[gid]['collision']:walk=int(DEFS[gid]['walk']);drive=int(DEFS[gid]['drive'])
    return walk,drive


def export():
    load_tiles();ART.mkdir(parents=True,exist_ok=True)
    world,chunks,objects=sources();rules=json.loads((OUT/'world-rules.json').read_text(encoding='utf-8'))
    contracts=json.loads((OUT/'edge-contracts.json').read_text(encoding='utf-8'))
    def sample(x,y):
        chunk=chunks.get(key(x//SIZE,y//SIZE))
        if chunk:
            i=(y%SIZE)*SIZE+x%SIZE
            return {n:chunk['layers'][n][i] for n in LAYERS}
        return contracts['samples'].get(f'{x},{y}',{n:0 for n in LAYERS})
    for coord,expected in contracts['samples'].items():
        x,y=map(int,coord.split(','))
        if key(x//SIZE,y//SIZE) in chunks:assert sample(x,y)==expected,'Locked extension edge changed: '+coord
    index=[]
    for k,chunk in chunks.items():
        cx,cy=chunk['cx'],chunk['cy'];ox,oy=cx*SIZE,cy*SIZE
        walk=[];drive=[]
        for y in range(SIZE):
            for x in range(SIZE):
                a,b=passability(sample(ox+x,oy+y));walk.append(a);drive.append(b)
        refs=[o['id'] for o in objects if o['x']<ox+SIZE and o['x']+o['width']>ox and o['y']<oy+SIZE and o['y']+o['height']>oy]
        owned=[o for o in objects if o['x']//SIZE==cx and o['y']//SIZE==cy]
        apron={'size':SIZE+2*HALO,'originX':ox-HALO,'originY':oy-HALO,'layers':[
            {'name':name,'data':[sample(ox+x,oy+y)[name] for y in range(-HALO,SIZE+HALO) for x in range(-HALO,SIZE+HALO)]} for name in LAYERS]}
        chunk_properties=unprops(chunk['source'])
        payload={'worldId':rules['worldId'],'regionId':chunk_properties['regionId'],'key':k,'chunkX':cx,'chunkY':cy,'originX':ox,'originY':oy,'size':SIZE,'tileSize':TILE,'contentVersion':chunk_properties['contentVersion'],
            'layers':[{'name':name,'data':chunk['layers'][name]} for name in LAYERS],'walk':walk,'drive':drive,'objects':owned,'objectRefs':refs,'apron':apron}
        filename=file_key(cx,cy)+'.json';dump(OUT/filename,payload);write_tmx(chunk['source'],OUT/(file_key(cx,cy)+'.tmx'))
        index.append({'key':k,'regionId':chunk_properties['regionId'],'chunkX':cx,'chunkY':cy,'originX':ox,'originY':oy,'file':filename,'tmx':file_key(cx,cy)+'.tmx','sha256':hashlib.sha256((OUT/filename).read_bytes()).hexdigest()})
    minx=min(c['cx'] for c in chunks.values())*SIZE;miny=min(c['cy'] for c in chunks.values())*SIZE
    maxx=(max(c['cx'] for c in chunks.values())+1)*SIZE;maxy=(max(c['cy'] for c in chunks.values())+1)*SIZE
    bounds={'x':minx,'y':miny,'width':maxx-minx,'height':maxy-miny}
    manifest={**rules,'authoredBounds':bounds,'chunks':index,'atlases':ATLAS,'objectIndex':objects,'unloadedCellPolicy':'blocked-until-loaded; never reset actor state or change scene at a chunk edge',
        'townPolicy':'Town_RustRiver remains an independent scene; overworld chunks share one world scene'}
    dump(OUT/'world-manifest.json',manifest)
    dump(OUT/'World_R01.tmx.world',{'type':'world','onlyShowAdjacentMaps':False,'maps':[{**entry,'fileName':entry['fileName'].replace('.tmj','.tmx')} for entry in world['maps']]})
    render(sample,bounds,objects)
    dump(OUT/'source-manifest.json',{'sha256':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in OUT.iterdir() if p.suffix in ['.world','.tmj','.tsj','.tsx','.png'] or p.name in ['world-rules.json','edge-contracts.json','original-art-provenance.json','overworld-art-plan.json','water-animation.json']}})
    print(f'World exported: {len(chunks)} chunks, {bounds["width"]}x{bounds["height"]} tiles; fixed global coordinates, {len(ATLAS)} atlases.')


def render(sample,bounds,objects):
    frames={}
    for a in ATLAS:
        atlas=Image.open(OUT/a['image']).convert('RGBA')
        for i in range(a['count']):
            x=i%16*34+1;y=i//16*34+1
            tile=Image.new('RGBA',(32,32));tile.putdata([atlas.getpixel((x+dx,y+dy)) for dy in range(32) for dx in range(32)])
            frames[a['firstGid']+i]=tile
    # Tiled renders the first frame of animated tiles in its static export.
    for a in ATLAS:
        for animation in a.get('animations',[]):frames[animation['gid']]=frames[animation['frames'][0]['gid']]
    im=Image.new('RGBA',(bounds['width']*32,bounds['height']*32))
    for y in range(bounds['height']):
        for x in range(bounds['width']):
            cell=sample(x+bounds['x'],y+bounds['y'])
            for layer in LAYERS:
                if cell[layer]:im.alpha_composite(frames[cell[layer]],(x*32,y*32))
    im.save(ART/'World_R01.png')
    scale=min(16,1920/bounds['width']);step=SIZE*scale
    overview=im.resize((round(bounds['width']*scale),round(bounds['height']*scale)),Image.Resampling.NEAREST)
    labels=[('北岸回收厂',30,26),('镇民相遇',30,35),('旧桥',46,41),('锈河镇',70,51),('回收场 / 铆牙',69,31),('旧林聚落',17,72),('南岸村落',61,80)]
    labels += [(o['label'],o['x'],o['y']) for o in objects if o['id'].startswith('landmark.r01.expansion.')]
    review=Image.new('RGBA',(overview.width+360,overview.height+90),(17,25,24,255));review.alpha_composite(overview,(0,90));d=ImageDraw.Draw(review)
    font=lambda n:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n)
    d.text((22,15),'首区连续世界 · 锈河地区',font=font(29),fill=(241,226,179))
    d.text((22,55),f'{bounds["width"]} × {bounds["height"]} 格 / {bounds["width"]*bounds["height"]//1024} 个 32 × 32 分块 / FC 原版图块',font=font(18),fill=(153,180,162))
    for i,(label,x,y) in enumerate(labels,1):
        px=(x-bounds['x']+.5)*scale;py=(y-bounds['y']+.5)*scale+90
        d.ellipse((px-12,py-12,px+12,py+12),fill=(17,30,26),outline=(248,216,120),width=2)
        d.text((px-6,py-11),str(i),font=font(16),fill=(248,216,120))
        d.text((overview.width+20,110+(i-1)*38),f'{i:02}  {label}',font=font(17),fill=(241,226,179))
    for n,line in enumerate(['野外跨块不切换场景','镇内仍加载独立场景','东西南道路预留续接','河流与森林连续出界','外圈不绘制封闭石墙','人物车辆通行独立','未加载区域暂不可通行']):
        d.text((overview.width+20,140+len(labels)*38+n*32),line,font=font(17),fill=(153,180,162))
    review.save(ART/'World_R01.review.png')
    grid=overview.copy();gd=ImageDraw.Draw(grid)
    for x in range(bounds['width']//SIZE+1):gd.line((round(x*step),0,round(x*step),grid.height),fill=(248,216,120),width=2)
    for y in range(bounds['height']//SIZE+1):gd.line((0,round(y*step),grid.width,round(y*step)),fill=(248,216,120),width=2)
    for cy in range(bounds['height']//SIZE):
        for cx in range(bounds['width']//SIZE):gd.text((round(cx*step)+8,round(cy*step)+8),f'{cx+bounds["x"]//SIZE},{cy+bounds["y"]//SIZE}',font=font(16),fill=(252,252,240),stroke_width=2,stroke_fill=(16,16,24))
    grid.save(ART/'World_R01.chunks.png')


def route(manifest,chunks,start,goal,mode='drive',footprint=1,forbidden=None,road_only=False):
    def valid(x,y):
        for dy in range(footprint):
            for dx in range(footprint):
                xx,yy=x+dx,y+dy;c=chunks.get(key(xx//SIZE,yy//SIZE))
                if c is None or not c[mode][(yy%SIZE)*SIZE+xx%SIZE]:return False
                if forbidden and forbidden['x']<=xx<forbidden['x']+forbidden['width'] and forbidden['y']<=yy<forbidden['y']+forbidden['height']:return False
                if road_only and not next(l['data'] for l in c['layers'] if l['name']=='Roads')[(yy%SIZE)*SIZE+xx%SIZE]:return False
        return True
    a=(start['x'],start['y']);b=(goal['x'],goal['y']);q=deque([a]);previous={a:None}
    if not valid(*a):return None
    while q:
        p=q.popleft()
        if p==b:
            result=[]
            while p is not None:result.append(p);p=previous[p]
            return result[::-1]
        for dx,dy in [(0,1),(1,0),(0,-1),(-1,0)]:
            n=(p[0]+dx,p[1]+dy)
            if n not in previous and valid(*n):previous[n]=p;q.append(n)
    return None


def verify():
    load_tiles();manifest=json.loads((OUT/'world-manifest.json').read_text(encoding='utf-8'))
    sources_manifest=json.loads((OUT/'source-manifest.json').read_text(encoding='utf-8'))
    for filename,expected in sources_manifest['sha256'].items():
        assert hashlib.sha256((OUT/filename).read_bytes()).hexdigest()==expected,'Source export is stale: '+filename
    chunks={e['key']:json.loads((OUT/e['file']).read_text(encoding='utf-8')) for e in manifest['chunks']};checks=[]
    provenance=OUT/'original-art-provenance.json'
    if provenance.exists():
        original=json.loads((ART/'references/metal-max-pixels.json').read_text(encoding='utf-8'))
        colors=[((c>>16)&255,(c>>8)&255,c&255,255) for c in original['palette']]
        atlas=Image.open(OUT/'overworld_fc.png').convert('RGBA')
        trace=json.loads(provenance.read_text(encoding='utf-8'))['tiles']
        for tile in trace:
            i=tile['gid']-2049;x=i%16*34+1;y=i//16*34+1
            if tile.get('animationSource'):
                import water_animation as water
                assert tile['sourceSha256']==water.SOURCE_SHA
                native=water.frame(tile['phase'],tile['coastMask'])
                assert hashlib.sha256(native.tobytes()).hexdigest()==tile['nativeRgbaSha256']
                assert native.resize((32,32),Image.Resampling.NEAREST).tobytes()==atlas.crop((x,y,x+32,y+32)).tobytes()
                continue
            if tile.get('authorship')=='project-original':
                import restyle_world_fc as fc_art
                parts=tile['name'].split('_');art=fc_art.merchant_tent_pixels(colors);tx=int(parts[1])*16;ty=int(parts[2])*16
                native=art.crop((tx,ty,tx+16,ty+16))
                assert hashlib.sha256(native.tobytes()).hexdigest()==tile['nativeRgbaSha256']
                assert native.resize((32,32),Image.Resampling.NEAREST).tobytes()==atlas.crop((x,y,x+32,y+32)).tobytes()
                continue
            swap=tile.get('backgroundPaletteSwap')
            native=Image.new('RGBA',(16,16));native.putdata([colors[swap['to'] if swap and p==swap['from'] else p] for p in original['tiles'][tile['originalTileId']]])
            if tile['name'].startswith('town_'):
                import restyle_world_fc as fc_art
                assert tile.get('backgroundMask')=='outside-black-outline'
                assert hashlib.sha256(native.tobytes()).hexdigest()==tile['sourceNativeRgbaSha256']
                original_pixels=native
                native=fc_art.town_foreground(original_pixels)
                opaque=sum(p[3]==255 for p in native.getdata())
                assert opaque=={0:0,26:0,392:227,443:256,566:179}[tile['originalTileId']],tile['name']
                assert all(p==(0,0,0,0) or p==old for p,old in zip(native.getdata(),original_pixels.getdata())),tile['name']
            assert hashlib.sha256(native.tobytes()).hexdigest()==tile['nativeRgbaSha256']
            assert native.resize((32,32),Image.Resampling.NEAREST).tobytes()==atlas.crop((x,y,x+32,y+32)).tobytes(),'Original art pixels changed: '+tile['name']
        custom=sum(t.get('authorship')=='project-original' for t in trace);animated=sum(bool(t.get('animationSource')) for t in trace)
        checks.append(f'{len(trace)-custom-animated} atlas tiles match traced Metal Max pixels at integer 2x scale; {custom} project-original tent tiles match their recorded design recipe; {animated} water frames match traced source arrays and coast rotations')
        if manifest.get('mountainJoinRevision'):
            mountain_tiles={t['gid']:t for t in trace if t['name'].startswith('mountain_')}
            sand_gids={gid for name,gid in G.items() if name.split('.',1)[1].startswith('sand_')}
            collar=json.loads((OUT/'edge-contracts.json').read_text(encoding='utf-8'))['samples']
            def mountain_sample(x,y):
                c=chunks.get(key(x//SIZE,y//SIZE))
                if c:return {l['name']:l['data'][(y%SIZE)*SIZE+x%SIZE] for l in c['layers']}
                return collar.get(f'{x},{y}',{})
            count=0
            for c in chunks.values():
                structures=next(l['data'] for l in c['layers'] if l['name']=='Structures')
                for i,gid in enumerate(structures):
                    if gid not in mountain_tiles:continue
                    x=c['originX']+i%SIZE;y=c['originY']+i//SIZE
                    west=mountain_sample(x-1,y).get('Structures') in mountain_tiles
                    east=mountain_sample(x+1,y).get('Structures') in mountain_tiles
                    tile=mountain_tiles[gid];art=tile['originalTileId']
                    if west and east:assert art==[1,5][(x+y)%2],f'Mountain interior/cap or global phase mismatch at {x},{y}'
                    elif east:assert art==22,f'Mountain west cap missing at {x},{y}'
                    elif west:assert art==9,f'Mountain east cap missing at {x},{y}'
                    else:assert art==216,f'Isolated mountain is an open seam at {x},{y}'
                    ground=mountain_sample(x,y)['Ground']
                    sandy=ground in sand_gids
                    swap=tile.get('backgroundPaletteSwap')
                    if art in [1,5,9,22]:assert bool(swap)==bool(sandy),f'Mountain background mismatch at {x},{y}'
                    count+=1
            checks.append(f'{count} mountain cells use connected interior/end-cap roles and global phases across chunks; sand mountains match their ground backgrounds')
    for entry in manifest['chunks']:assert hashlib.sha256((OUT/entry['file']).read_bytes()).hexdigest()==entry['sha256']
    for k,c in chunks.items():
        assert c['originX']==c['chunkX']*SIZE and c['originY']==c['chunkY']*SIZE
        for layer in c['apron']['layers']:
            for y in range(-HALO,SIZE+HALO):
                for x in range(-HALO,SIZE+HALO):
                    xx,yy=c['originX']+x,c['originY']+y;neighbor=chunks.get(key(xx//SIZE,yy//SIZE))
                    if neighbor:
                        expected=next(l['data'] for l in neighbor['layers'] if l['name']==layer['name'])[(yy%SIZE)*SIZE+xx%SIZE]
                        assert layer['data'][(y+HALO)*(SIZE+2*HALO)+x+HALO]==expected,f'Apron seam mismatch {k}'
    checks.append('Every two-tile neighbor apron matches actual neighboring tiles on all five layers, including corner joins')
    objects=manifest['objectIndex'];ids=[o['id'] for c in chunks.values() for o in c['objects']]
    assert len(ids)==len(set(ids))==len(objects)
    story=next(o for o in objects if o.get('flag')=='R01_FATHER_NEWS')
    assert sum(story['id'] in c['objectRefs'] for c in chunks.values())>=2
    checks.append('World objects have one owner; the townsperson trigger spans chunk references without duplicating its persistent ID')
    if manifest.get('expansion'):
        expansion=manifest['expansion'];old=expansion['previousBounds'];bounds=manifest['authoredBounds']
        assert len(chunks)==90 and bounds==expansion['bounds']
        assert bounds['width']*bounds['height']==old['width']*old['height']*10
        for name,sha in expansion['originalChunkSha256'].items():
            assert hashlib.sha256((OUT/name).read_bytes()).hexdigest()==sha,'Original chunk modified: '+name
        checks.append('Exactly 10x authored area (92,160 tiles / 90 chunks); all nine original TMJ sources match their preserved baseline hashes')
        expansion_objects=[o for o in objects if o['id'].startswith('landmark.r01.expansion.')]
        for obj in expansion_objects:
            if obj['id'].startswith('landmark.r01.expansion.'):
                assert route(manifest,chunks,manifest['spawns']['from_town'],{'x':obj['x']-2,'y':obj['y']+2},'drive',2),'New landmark approach unreachable: '+obj['label']
        if any(o.get('kind')=='town' for o in expansion_objects):
            assert len([o for o in expansion_objects if o.get('kind')=='town'])==2
            assert len([o for o in expansion_objects if o.get('kind')=='waystation'])==7
            assert len([o for o in expansion_objects if o.get('visualTemplate')=='ruin'])==2
            checks.append('Two new towns and seven forest/desert waystations have distinct house templates; expansion tower sites reduced from six to two')
            stations=[o for o in expansion_objects if o.get('kind')=='waystation']
            if all(o.get('visualTemplate','').startswith('station_') for o in stations):
                assert len({o['visualTemplate'] for o in stations})==7
                patterns=[]
                for o in stations:
                    cells=[]
                    for yy in range(o['y'],o['y']+o['height']):
                        for xx in range(o['x'],o['x']+o['width']):
                            c=chunks[key(xx//SIZE,yy//SIZE)]
                            cells.append(next(l['data'] for l in c['layers'] if l['name']=='Structures')[(yy%SIZE)*SIZE+xx%SIZE])
                    patterns.append((o['width'],o['height'],tuple(cells)))
                assert len(set(patterns))==7,'Waystation templates must differ in actual map contents'
                checks.append('All seven waystations use distinct original-art silhouettes, layouts and props; anchors and persistent IDs retained')
        if manifest.get('forestTraversal'):
            assert len([o for o in expansion_objects if o.get('kind')=='lumberyard'])==2
            def cell_value(x,y,mode):return chunks[key(x//SIZE,y//SIZE)][mode][(y%SIZE)*SIZE+x%SIZE]
            for grove in manifest['forestTraversal']['smallGroves']:
                sx,sy=grove['sampleX'],grove['sampleY'];px,py=grove['parkingX'],grove['parkingY']
                assert cell_value(sx,sy,'walk')==1 and cell_value(sx,sy,'drive')==0,'Grove traversal invalid: '+grove['label']
                assert route(manifest,chunks,{'x':px,'y':py},{'x':sx,'y':sy},'walk'),'Grove walking approach blocked: '+grove['label']
                assert route(manifest,chunks,manifest['spawns']['from_town'],{'x':px,'y':py},'drive',2),'Parking approach blocked: '+grove['label']
            for name,gid in G.items():
                if name.startswith(('ow.tree_','ow.pine_')):assert not DEFS[gid]['walk'] and not DEFS[gid]['drive']
            checks.append('Four small groves allow walking and reject vehicles; dense woods reject both; all grove parking areas and two lumberyards are reachable by 2x2 vehicles')
        if manifest.get('merchantCamp'):
            camp=manifest['merchantCamp'];parking={'x':camp['parkingX'],'y':camp['parkingY']}
            assert route(manifest,chunks,manifest['spawns']['from_town'],parking,'drive',2)
            entry={'x':camp['walkEntryX'],'y':camp['walkEntryY']}
            assert route(manifest,chunks,parking,entry,'walk')
            c=chunks[key(entry['x']//SIZE,entry['y']//SIZE)];i=entry['y']%SIZE*SIZE+entry['x']%SIZE
            assert c['walk'][i]==1 and c['drive'][i]==0
            checks.append('Merchant camp has a reachable 2x2 parking space and foot-only entry; tent originality is explicitly recorded')
        for port in manifest['extensionPorts']:
            if port['type']!='road':continue
            target={'x':max(bounds['x']+1,min(port['x'],bounds['x']+bounds['width']-2)), 'y':max(bounds['y']+1,min(port['y'],bounds['y']+bounds['height']-2))}
            assert route(manifest,chunks,manifest['spawns']['from_town'],target,'drive',2),'Outer port unreachable: '+port['id']
        checks.append(f'All {len(expansion_objects)} expansion landmark approaches and all four outer road ports are reachable by 2x2 vehicles from town')
    home=route(manifest,chunks,manifest['spawns']['from_factory'],manifest['portals'][0],'drive',2,road_only=True)
    assert home,'Continuous 2x2 home road broken'
    assert all(any(z['x']<=x<z['x']+z['width'] and z['y']<=y<z['y']+z['height'] for z in manifest['safeZones']) for x,y in home)
    for mode in ['walk','drive']:
        assert route(manifest,chunks,manifest['spawns']['from_factory'],manifest['portals'][0],mode)
        assert route(manifest,chunks,manifest['spawns']['from_factory'],manifest['portals'][0],mode,forbidden=story) is None,'First news bypassed'
    checks.append(f'Factory to town: uninterrupted 2x2 vehicle road ({len(home)-1} steps), safe route retained, first-news trigger cannot be bypassed inside R01')
    for target in [{'x':1,'y':73},{'x':94,'y':42},{'x':68,'y':94}]:
        assert route(manifest,chunks,manifest['spawns']['from_town'],target,'drive',2),'Extension road blocked '+str(target)
    checks.append('West, east and south extension ports reachable by 2x2 vehicles; no decorative wall closes the world boundary')
    # Native Tiled renders every authored TMJ source as ONE world image.
    dest=ART/'World_R01.tiled.png'
    p=subprocess.run(['D:/Softwares/TieldMap/tmxrasterizer.exe','--no-smoothing',str(OUT/'World_R01.world'),str(dest)],capture_output=True,text=True,timeout=180)
    assert p.returncode==0,(p.returncode,p.stderr)
    own=Image.open(ART/'World_R01.png').convert('RGBA');native=Image.open(dest).convert('RGBA')
    assert own.size==native.size and ImageChops.difference(own,native).getbbox() is None,'Native Tiled world composition differs'
    checks.append(f'Native Tiled .world rendering of all {len(chunks)} chunks is pixel-identical to the combined reference image')
    locked=json.loads((OUT/'edge-contracts.json').read_text(encoding='utf-8'))['samples']
    assert any(int(k.split(',')[0])<0 for k in locked) and any(int(k.split(',')[0])>=96 for k in locked)
    checks.append('Locked continuation collar includes negative-coordinate west/north and future east/south cells; old chunk coordinates never renumber')
    # Exercise future east and negative-coordinate west drafting without saving a new region.
    fingerprints={p:hashlib.sha256((OUT/p).read_bytes()).hexdigest() for p in sources_manifest['sha256']}
    design=draft_design()
    def planned(x,y):return locked.get(f'{x},{y}',design.sample(x,y))
    bounds=manifest['authoredBounds']
    draft_coords=[((bounds['x']+bounds['width'])//SIZE,1),(bounds['x']//SIZE-1,2)]
    for cx,cy in draft_coords:
        draft=make_chunk(cx,cy,planned,[])
        for layer in draft['layers']:
            if layer['type']!='tilelayer':continue
            for y in range(SIZE):
                for x in range(SIZE):
                    coordinate=f'{cx*SIZE+x},{cy*SIZE+y}'
                    if coordinate in locked:assert layer['data'][y*SIZE+x]==locked[coordinate][layer['name']]
    assert all(hashlib.sha256((OUT/p).read_bytes()).hexdigest()==sha for p,sha in fingerprints.items())
    checks.append(f'East {draft_coords[0]} and west {draft_coords[1]} draft seams satisfy locked continuation samples without changing any existing world source')
    dump(ART/'validation.json',{'passed':True,'chunkCount':len(chunks),'checks':checks,'cocosScenePreview':'not performed','homeRoute':home})
    print(json.dumps({'passed':True,'chunks':len(chunks),'checks':checks},ensure_ascii=False,indent=2))


def scaffold(cx,cy):
    load_tiles();world,chunks,objects=sources();assert key(cx,cy) not in chunks
    file=OUT/(file_key(cx,cy)+'.tmj');assert not file.exists(),'Draft file already exists'
    design=draft_design();contracts=json.loads((OUT/'edge-contracts.json').read_text(encoding='utf-8'))['samples']
    def sample(x,y):return contracts.get(f'{x},{y}',design.sample(x,y))
    src=make_chunk(cx,cy,sample,[]);dump(file,src);write_tmx(src,file.with_suffix('.tmx'))
    print(f'Draft {file.name} created with locked connecting tiles. Author it, then add its fixed position to World_R01.world; existing chunks were not changed.')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--init',action='store_true');parser.add_argument('--export',action='store_true');parser.add_argument('--verify',action='store_true');parser.add_argument('--scaffold',nargs=2,type=int,metavar=('CX','CY'));a=parser.parse_args()
    if a.init:init()
    elif a.export:export()
    elif a.verify:verify()
    elif a.scaffold:scaffold(*a.scaffold)
    else:parser.error('Choose --init, --export, --verify or --scaffold CX CY')
