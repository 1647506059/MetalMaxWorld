"""Author the FC overworld revision as editable, fixed-coordinate Tiled chunks.

Original Metal Max 16px pixel data, decoded from the credited reference snapshot.
Run with --apply. A dated backup precedes each application. Export refuses stale
sources, and the explicit art migration records the replacement edge contract.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import math
import zipfile
from datetime import datetime
from PIL import Image, ImageDraw
import build_world_r01 as world
import water_animation as water

OUT=world.OUT; ART=world.ART
VERSION='world.r01.metal-max-art.3'
P={'grass':'#79ca10','sand':'#fed18e','water':'#153cfe'}
TILES=[]; IDS={}; STAMPS={}


def native(w=16,h=16):return Image.new('RGBA',(w,h),(0,0,0,0))
def add(name,im,blocked=False,collision=True,drive=True):
    IDS[name]=2049+len(TILES)
    TILES.append((name,im,{'collision':collision,'walk':not blocked,'drive':not blocked and drive}))
    return IDS[name]
def stamp_asset(name,im):
    rows=[]
    for y in range(im.height//16):
        row=[]
        for x in range(im.width//16):
            tile=im.crop((x*16,y*16,x*16+16,y*16+16))
            row.append(add(f'{name}_{x}_{y}',tile,True))
        rows.append(row)
    STAMPS[name]=rows


def recipes():
    """Define stable atlas slots and gameplay metadata; pixels come from source IDs."""
    TILES.clear();IDS.clear();STAMPS.clear()
    for kind in ['grass','sand','water']:
        for v in range(4):add(f'{kind}_{v}',native(),kind=='water')
    for mask in range(16):
        add(f'road_{mask}',native());add(f'bank_{mask}',native(),collision=False)
    for v in range(4):
        for name in ['tree','pine','mountain']:add(f'{name}_{v}',native(),True)
    for name in ['reeds','dune','rocks','sign','fence_h','fence_v','wreck','cave']:
        add(name,native(),name in ['fence_h','fence_v','wreck','cave'],collision=name not in ['sign','rocks','reeds','dune'])
    for part in ['top','middle','bottom']:add('bridge_'+part,native())
    for name,w,h in [('factory',4,2),('town',4,3),('village',3,2),('ruin',2,2)]:stamp_asset(name,native(w*16,h*16))
    # Append rather than renumber the original 97 slots used by authored maps.
    for v in range(4):add(f'mountain_sand_{v}',native(),True)
    for terrain in ['grass','sand']:add(f'mountain_single_{terrain}',native(),True)
    # Separate traversal variants reuse original pixels without changing dense woods.
    for terrain in ['grass','tree','pine']:
        for v in range(4):add(f'woodland_{terrain}_{v}',native(),drive=False)
    # Append traced original hut, canopy, water and timber pieces for varied stations.
    for source_id in [21,23,46,110,161,174,239,261,298,611,645]:
        add(f'stationpart_{source_id}',native(),True)
    add('campground',native(),drive=False)
    stamp_asset('merchanttent',native(48,32))
    # Append independent frames; authored GIDs and all earlier pixels stay stable.
    for mask in range(16):
        for phase in range(3):add(f'waterframe_{mask}_{phase}',native(),mask==0,collision=mask==0)


def merchant_tent_pixels(palette):
    """Project-original 48x32 tent icon using exact colors from the source palette."""
    def color(rgb):return min(palette,key=lambda c:sum((c[i]-rgb[i])**2 for i in range(3)))
    sand=color((254,209,142));dark=color((36,24,20));gold=color((238,153,35));cream=color((255,242,202));wood=color((139,75,26))
    im=native(48,32);im.paste(sand,(0,0,48,32));d=ImageDraw.Draw(im)
    d.polygon([(24,1),(43,10),(47,25),(24,21),(0,25),(5,10)],fill=dark)
    d.polygon([(24,3),(41,12),(44,22),(24,18),(3,22),(7,12)],fill=cream)
    d.polygon([(24,3),(19,10),(17,20),(10,21),(14,9)],fill=gold)
    d.polygon([(24,3),(30,10),(34,20),(41,21),(36,10)],fill=gold)
    d.rectangle((5,23,7,30),fill=wood);d.rectangle((40,23,42,30),fill=wood)
    d.polygon([(24,17),(13,30),(35,30)],fill=dark)
    d.polygon([(23,20),(18,29),(23,27)],fill=gold);d.polygon([(25,20),(25,27),(31,29)],fill=cream)
    d.line((3,17,0,30),fill=wood);d.line((44,17,47,30),fill=wood)
    return im


def town_foreground(tile):
    """Remove the FC terrain visible outside the buildings' black pixel outlines."""
    result=tile.copy()
    pixels=result.load()
    width,height=result.size
    edge=[(x,y) for y in range(height) for x in range(width)
          if x in (0,width-1) or y in (0,height-1)]
    clear=(0,0,0,0)
    while edge:
        x,y=edge.pop()
        if 0<=x<width and 0<=y<height and pixels[x,y] not in (clear,(0,0,0,255)):
            pixels[x,y]=clear
            edge.extend(((x-1,y),(x+1,y),(x,y-1),(x,y+1)))
    return result


def write_atlas():
    im=Image.new('RGBA',(16*34,math.ceil(len(TILES)/16)*34));tiles=[]
    for i,(name,tile,attributes) in enumerate(TILES):
        tile32=tile.resize((32,32),Image.Resampling.NEAREST);x=i%16*34+1;y=i//16*34+1
        im.paste(tile32,(x,y))
        # Extrude padding for Tiled/Cocos, while preserving native pixel blocks.
        im.paste(tile32.crop((0,0,32,1)),(x,y-1));im.paste(tile32.crop((0,31,32,32)),(x,y+32))
        im.paste(tile32.crop((0,0,1,32)),(x-1,y));im.paste(tile32.crop((31,0,32,32)),(x+32,y))
        for dx,dy,sx,sy in [(-1,-1,0,0),(32,-1,31,0),(-1,32,0,31),(32,32,31,31)]:im.putpixel((x+dx,y+dy),tile32.getpixel((sx,sy)))
        record={'id':i,'type':name,'properties':world.props(attributes)}
        animation=water.frames_for(name,IDS)
        if animation:record['animation']=animation
        tiles.append(record)
    im.save(OUT/'overworld_fc.png')
    ts={'type':'tileset','version':1.4,'tiledversion':'1.4.3','name':'overworld_fc','tilewidth':32,'tileheight':32,'tilecount':len(TILES),'columns':16,'margin':1,'spacing':2,'image':'overworld_fc.png','imagewidth':im.width,'imageheight':im.height,'tiles':tiles}
    world.dump(OUT/'overworld_fc.tsj',ts)
    root=world.ET.Element('tileset',**{k:str(ts[k]) for k in ['version','tiledversion','name','tilewidth','tileheight','columns','margin','spacing','tilecount']})
    world.ET.SubElement(root,'image',source=ts['image'],width=str(im.width),height=str(im.height))
    for tile in tiles:
        node=world.ET.SubElement(root,'tile',id=str(tile['id']),type=tile['type']);world.xml_props(node,tile['properties'])
        if tile.get('animation'):
            animation=world.ET.SubElement(node,'animation')
            for frame in tile['animation']:world.ET.SubElement(animation,'frame',tileid=str(frame['tileid']),duration=str(frame['duration']))
    world.save_xml(OUT/'overworld_fc.tsx',root)
    sheet=Image.new('RGBA',(16*64,math.ceil(len(TILES)/16)*64),P['grass'])
    for i,(_,tile,_) in enumerate(TILES):sheet.alpha_composite(tile.resize((64,64),Image.Resampling.NEAREST),(i%16*64,i//16*64))
    sheet.save(ART/'overworld-tiles.png')


def use_original_art():
    """Fill each stable atlas slot with a traced, original game pixel tile.

    Source IDs and pixel hashes are retained for visual/provenance verification.
    The atlas is only padded and doubled with nearest-neighbor sampling.
    """
    raw=json.loads((ART/'references/metal-max-pixels.json').read_text(encoding='utf-8'))
    palette=[((c>>16)&255,(c>>8)&255,c&255,255) for c in raw['palette']]
    frames=[]
    for row in raw['tiles']:
        im=native();im.putdata([palette[p] for p in row]);frames.append(im)
    coast={0:15,1:35,2:112,3:344,4:39,5:547,6:47,7:545,8:13,9:31,10:677,11:398,12:85,13:218,14:154,15:1040}
    buildings={
        'factory':[[26,1626,1627,26],[26,1647,1658,26]],
        'town':[[26,392,26,26],[566,443,0,566],[26,0,26,26]],
        'village':[[566,26,566],[26,0,26]],
        'ruin':[[1356,1366],[1382,1389]],
    }
    fixed={'reeds':164,'dune':180,'rocks':321,'sign':269,'fence_h':799,'fence_v':7,'wreck':216,'cave':160,
           'bridge_top':856,'bridge_middle':0,'bridge_bottom':883}
    trace=[]
    for i,(name,im,attributes) in enumerate(TILES):
        parts=name.split('_');kind=parts[0];background_swap=None
        if kind=='waterframe':
            mask,phase=map(int,parts[1:]);tile=water.frame(phase,mask);TILES[i]=(name,tile,attributes)
            trace.append({'name':name,'gid':2049+i,'animationSource':'metal-max-water-animation.json','sourceSha256':water.SOURCE_SHA,'phase':phase,'coastMask':mask,'nativeRgbaSha256':hashlib.sha256(tile.tobytes()).hexdigest()})
            continue
        if kind=='merchanttent':
            art=merchant_tent_pixels(palette);x=int(parts[1])*16;y=int(parts[2])*16;tile=art.crop((x,y,x+16,y+16))
            TILES[i]=(name,tile,attributes)
            trace.append({'name':name,'gid':2049+i,'authorship':'project-original','designRecipe':'merchant_tent_pixels.v1','nativeRgbaSha256':hashlib.sha256(tile.tobytes()).hexdigest()})
            continue
        if kind=='woodland':gid={'grass':[26,3,26,3],'tree':[27,2,27,2],'pine':[285]*4}[parts[1]][int(parts[2])]
        elif kind=='stationpart':gid=int(parts[1])
        elif kind=='campground':gid=0
        elif kind=='grass':gid=[26,3,26,3][int(parts[1])]
        elif kind=='sand':gid=[0,11,0,11][int(parts[1])]
        elif kind=='water':gid=15
        elif kind=='road':gid=0
        elif kind=='bank':gid=coast[int(parts[1])]
        elif kind=='tree':gid=[27,2,27,2][int(parts[1])]
        elif kind=='pine':gid=285
        elif name.startswith('mountain_sand_'):
            gid=[1,5,9,22][int(parts[2])];background_swap={'from':2,'to':0}
        elif name.startswith('mountain_single_'):
            gid=216
            if parts[2]=='grass':background_swap={'from':0,'to':2}
        elif kind=='mountain':gid=[1,5,9,22][int(parts[1])]
        elif kind in buildings:gid=buildings[kind][int(parts[2])][int(parts[1])]
        else:gid=fixed[name]
        if kind in buildings and gid in [0,3,26]:attributes={'collision':True,'walk':True,'drive':True}
        tile=frames[gid]
        if background_swap:
            tile=native();tile.putdata([palette[background_swap['to'] if p==background_swap['from'] else p] for p in raw['tiles'][gid]])
        mask={}
        if kind=='town':
            mask={'backgroundMask':'outside-black-outline','sourceNativeRgbaSha256':hashlib.sha256(tile.tobytes()).hexdigest()}
            tile=town_foreground(tile)
        TILES[i]=(name,tile,attributes)
        trace.append({'name':name,'gid':2049+i,'originalTileId':gid,'nativeRgbaSha256':hashlib.sha256(tile.tobytes()).hexdigest(),**({'backgroundPaletteSwap':background_swap} if background_swap else {}),**mask})
    # Ground and foliage must share the original grass color, including blank
    # margins baked into the original opaque symbols.
    P.update(grass='#79ca10',sand='#fed18e',water='#153cfe')
    world.dump(OUT/'original-art-provenance.json',{'source':raw['source'],'commit':raw['commit'],'upstreamDataCredit':raw['upstreamDataCredit'],'originalArt':raw['originalArt'],'processing':'Original 16x16 pixels, integer 2x nearest scaling, 1px padding. Mountain backgrounds explicitly swap the grass/sand palette entry to match the underlying terrain; mountain artwork is retained. No AI redraw. Town building overlays make terrain outside the original black outlines transparent so the authored ground and road show through.','tiles':trace})


def mountain_name(x,y,cells,sandy=False):
    """The original 22/9 tiles are end caps, not random mountain variants."""
    west=(x-1,y) in cells;east=(x+1,y) in cells
    if not west and not east:return 'mountain_single_'+('sand' if sandy else 'grass')
    variant=3 if not west else 2 if not east else (x+y)%2
    return f'mountain_{"sand_" if sandy else ""}{variant}'


def polygon(points):
    im=Image.new('1',(104,104));ImageDraw.Draw(im).polygon([(x+4,y+4) for x,y in points],fill=1)
    return {(x-4,y-4) for y in range(104) for x in range(104) if im.getpixel((x,y))}


class Overworld:
    def __init__(self):
        self.layers={n:{} for n in world.LAYERS};self.roads=set();self.water=set();self.rock=set();self.forest=set();self.sand=set();self.occupied=set()
        self.plan={'version':VERSION,'reference':'https://github.com/MetalMaxRemake/metalmax','mountains':[], 'forests':[], 'roads':[]}
    def put(self,n,x,y,gid):self.layers[n][x,y]=IDS[gid] if isinstance(gid,str) else gid
    def stamp(self,name,x,y):
        for dy,row in enumerate(STAMPS[name]):
            for dx,gid in enumerate(row):self.put('Structures',x+dx,y+dy,gid);self.occupied.add((x+dx,y+dy))
    def path(self,points,width=3):
        self.plan['roads'].append({'points':points,'width':width})
        for (ax,ay),(bx,by) in zip(points,points[1:]):
            assert ax==bx or ay==by
            for y in range(min(ay,by),max(ay,by)+1):
                for x in range(min(ax,bx),max(ax,bx)+1):
                    for dy in range(width):
                        for dx in range(width):self.roads.add((x+dx,y+dy))
    def build(self):
        mountains=[
            [(-4,-4),(38,-4),(40,3),(35,5),(36,8),(29,11),(25,15),(21,14),(16,18),(10,16),(7,12),(1,13),(-4,9)],
            [(57,-4),(100,-4),(100,11),(92,10),(89,15),(82,17),(75,13),(70,15),(64,10),(58,9),(61,5)],
            [(-4,31),(3,30),(7,32),(11,31),(14,33),(18,32),(23,34),(27,34),(27,38),(22,39),(17,37),(12,39),(7,38),(3,40),(-4,38)],
            [(33,34),(37,32),(41,33),(44,35),(46,35),(46,37),(42,39),(38,37),(34,37),(33,37)],
            [(-4,48),(4,48),(7,51),(10,50),(14,54),(18,55),(20,59),(16,64),(12,63),(9,66),(5,63),(1,65),(-4,62)],
            [(24,54),(28,52),(32,54),(34,58),(32,62),(28,61),(26,58)],
            [(74,29),(78,26),(83,27),(85,30),(91,30),(92,34),(88,38),(82,36),(80,33),(76,34)],
            [(74,73),(77,70),(81,71),(83,74),(88,75),(89,79),(85,82),(80,79),(77,80)],
        ]
        forests=[
            [(-4,15),(4,14),(7,18),(12,18),(13,24),(17,27),(15,31),(9,29),(5,31),(-4,27)],
            [(17,17),(21,15),(26,16),(28,20),(26,24),(22,26),(17,23)],
            [(34,18),(38,17),(40,20),(42,20),(42,26),(38,29),(34,26),(32,23)],
            [(53,16),(58,14),(64,17),(65,20),(62,23),(57,24),(54,21)],
            [(76,18),(82,17),(87,21),(93,20),(100,24),(100,29),(92,27),(88,29),(83,24),(78,24)],
            [(1,43),(6,41),(12,44),(15,46),(13,49),(7,49),(3,47)],
            [(31,46),(35,45),(37,49),(35,52),(31,51)],
            [(76,47),(81,44),(85,47),(90,46),(96,50),(100,49),(100,69),(93,68),(90,65),(84,67),(81,63),(77,62),(78,57),(73,55)],
            [(27,67),(32,65),(36,67),(39,71),(37,75),(40,78),(38,84),(34,86),(30,82),(29,76),(25,73)],
            [(3,80),(7,78),(13,81),(13,86),(18,88),(16,94),(11,96),(7,92),(3,93),(-4,90)],
            [(52,64),(57,62),(60,64),(61,68),(57,71),(53,70),(51,67)],
            [(72,57),(76,59),(76,63),(72,67),(68,65),(69,60)],
        ]
        for points in mountains:self.rock.update(polygon(points))
        for points in forests:self.forest.update(polygon(points))
        self.plan['mountains']=mountains;self.plan['forests']=forests
        self.sand=polygon([(74,68),(82,67),(87,70),(91,69),(100,73),(100,100),(62,100),(61,91),(65,85),(63,80),(68,76),(68,72)])
        # A stepped, varying-width river with coves, one small island, and a lake.
        knots=[(-4,44,5),(6,47,5),(14,50,6),(23,47,5),(31,43,6),(40,45,4),(46,46,5),(54,46,5),(62,47,5),(70,48,6),(78,44,5),(87,45,5),(100,47,4)]
        self.plan['riverSections']=knots
        for y in range(-4,100):
            a,b=next((a,b) for a,b in zip(knots,knots[1:]) if a[0]<=y<=b[0]);t=(y-a[0])/(b[0]-a[0]);left=round(a[1]+(b[1]-a[1])*t);width=round(a[2]+(b[2]-a[2])*t)
            for x in range(left,left+width):self.water.add((x,y))
        self.water.update(polygon([(44,57),(49,54),(54,55),(57,59),(57,64),(53,67),(48,66),(44,62)]))
        self.water.update(polygon([(24,82),(27,81),(29,84),(28,88),(24,89),(22,86)]))
        self.water.difference_update({(51,60),(52,60),(51,61),(52,61)})
        self.path([(30,32),(30,38),(38,38),(38,41),(54,41),(54,51),(65,51)],3)
        self.path([(39,41),(39,47),(37,47),(37,57),(34,57),(34,62),(22,62),(22,69),(18,69),(18,73),(-4,73)],3)
        self.path([(60,51),(60,57),(64,57),(64,63),(68,63),(68,100)],3)
        self.path([(64,77),(60,77),(60,80)],2)
        self.path([(59,41),(59,36),(63,36),(63,32),(68,32)],3)
        self.path([(68,36),(70,36),(70,41),(78,41),(78,42),(100,42)],3)
        self.path([(18,73),(18,77),(12,77),(12,72)],2)
        self.path([(65,51),(68,51)],3)
        # Sandy clearings near compact landmarks, with no large concrete rectangles.
        for points in [[(26,28),(33,28),(35,31),(33,34),(28,34),(26,32)],[(64,46),(71,46),(73,49),(72,53),(66,53),(64,51)],[(59,27),(69,27),(72,30),(71,35),(65,37),(59,35)],[(56,75),(62,74),(65,77),(63,81),(58,81),(55,79)]]:self.sand.update(polygon(points))
        # Entire first-news pass remains unavoidable; mountains taper into the river.
        for y in [35,36,37]:
            left=min(x for x,yy in self.water if yy==y)
            for x in range(-4,left):
                if not 28<=x<=32:self.rock.add((x,y))
        # Nothing can overwrite the path or its 2x2 vehicle footprint.
        self.rock.difference_update(self.roads);self.forest.difference_update(self.roads)
        self.stamp('factory',28,30);self.stamp('town',66,48)
        self.stamp('village',58,77);self.stamp('ruin',10,70)
        for x in range(27,34):self.put('Structures',x,29,'fence_h')
        for y in range(30,34):self.put('Structures',26,y,'fence_v');self.put('Structures',34,y,'fence_v')
        for x in range(59,72):self.put('Structures',x,27,'fence_h')
        for y in range(28,36):self.put('Structures',59,y,'fence_v');self.put('Structures',72,y,'fence_v')
        for x,y in [(61,29),(67,29),(70,31),(61,33),(67,34)]:self.put('Structures',x,y,'wreck')
        for x,y in [(20,12),(78,12)]:self.put('Structures',x,y,'cave')
        for x,y in [(33,39),(53,43),(61,52),(78,40),(14,74),(67,76)]:self.put('Decor',x,y,'sign')
        visible_mountains=self.rock-self.water-self.occupied
        for y in range(-4,100):
            for x in range(-4,100):
                p=(x,y);v=world.noise(x,y)%4
                self.put('Ground',x,y,f'{"water" if p in self.water else "sand" if p in self.sand else "grass"}_{v}')
                if p in self.water:
                    mask=sum(b for b,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in self.water)
                    if mask:self.put('Decor',x,y,f'bank_{mask}')
                elif p in self.rock and p not in self.occupied:
                    self.put('Structures',x,y,mountain_name(x,y,visible_mountains,p in self.sand))
                elif p in self.forest and p not in self.occupied:self.put('Structures',x,y,f'{"pine" if x<18 or x>85 else "tree"}_{v}')
                elif p not in self.roads and p not in self.occupied and not self.layers['Structures'].get(p):
                    near=any((x+dx,y+dy) in self.water for dx,dy in [(0,1),(1,0),(-1,0),(0,-1)])
                    if near and v==0:self.put('Decor',x,y,'reeds')
                    elif p in self.sand and world.noise(x,y)%17==0:self.put('Decor',x,y,'dune')
                if p in self.roads:
                    if p in self.water:
                        self.put('Roads',x,y,'bridge_top' if (x,y-1) not in self.roads else 'bridge_bottom' if (x,y+1) not in self.roads else 'bridge_middle')
                        self.put('Decor',x,y,0)
                    else:
                        mask=sum(b for b,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in self.roads)
                        self.put('Roads',x,y,f'road_{mask}')
        return self
    def sample(self,x,y):
        return {n:self.layers[n].get((x,y),IDS[f'grass_{world.noise(x,y)%4}'] if n=='Ground' else 0) for n in world.LAYERS}


def apply():
    current=json.loads((OUT/'source-manifest.json').read_text(encoding='utf-8'))
    for name,sha in current['sha256'].items():
        assert hashlib.sha256((OUT/name).read_bytes()).hexdigest()==sha, 'Unexported author edits: '+name+'; export first'
    previous=json.loads((OUT/'world-manifest.json').read_text(encoding='utf-8'))
    backup=ART/'history'/('before-fc-overworld-'+datetime.now().strftime('%Y%m%d-%H%M%S')+'.zip');backup.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(backup,'w',zipfile.ZIP_DEFLATED) as z:
        for p in OUT.iterdir():
            if p.is_file():z.write(p,'source/'+p.name)
        for name in ['World_R01.png','World_R01.review.png','validation.json']:
            z.write(ART/name,'preview/'+name)
    recipes();use_original_art();write_atlas();world.load_tiles();design=Overworld().build()
    objects=previous['objectIndex'];world.VERSION=VERSION
    for entry in previous['chunks']:
        src=world.make_chunk(entry['chunkX'],entry['chunkY'],design.sample,objects);world.dump(OUT/(world.file_key(entry['chunkX'],entry['chunkY'])+'.tmj'),src)
    rules=json.loads((OUT/'world-rules.json').read_text(encoding='utf-8'));rules['version']=VERSION
    # Coordinates and every persistent event ID stay stable. Only visuals/collision
    # around those anchors change; record the collar migration explicitly.
    rules['artRevision']={'id':VERSION,'from':previous['version'],'backup':str(backup.relative_to(world.ROOT)).replace('\\','/'),'globalCoordinates':'unchanged','stableObjectIds':'unchanged','reference':design.plan['reference']}
    for port in rules['extensionPorts']:
        if port['type']=='river':
            yy=-1 if port['side']=='north' else 96;xs=[x for x,y in design.water if y==yy];port['x']=min(xs);port['width']=max(xs)-min(xs)+1
        elif port['type']=='road':port['width']=3
    world.dump(OUT/'world-rules.json',rules)
    collar={f'{x},{y}':design.sample(x,y) for y in range(-2,98) for x in range(-2,98) if x<2 or x>=94 or y<2 or y>=94}
    world.dump(OUT/'edge-contracts.json',{'version':2,'contentVersion':VERSION,'migration':rules['artRevision'],'collarWidth':2,'originalBounds':{'x':0,'y':0,'width':96,'height':96},'samples':collar,'rule':'FC art revision explicitly replaces the old collar. Keep this collar fixed for later expansion; coordinates are unchanged.'})
    world.dump(OUT/'overworld-art-plan.json',design.plan)
    world.export();world.verify()
    # Share an honest compact review at native scale and an opening local view.
    im=Image.open(ART/'World_R01.png')
    im.resize((1536,1536),Image.Resampling.NEAREST).save(ART/'World_R01.fc-overworld.png')
    im.crop((23*32,26*32,43*32,44*32)).save(ART/'World_R01.factory-closeup.png')
    print('Previous revision saved to',backup)


def repair_mountains():
    """Repair only authored mountain cells; preserve all other user/Tiled edits."""
    current=json.loads((OUT/'source-manifest.json').read_text(encoding='utf-8'))
    for name,sha in current['sha256'].items():
        assert hashlib.sha256((OUT/name).read_bytes()).hexdigest()==sha,'Unexported author edits: '+name+'; export first'
    world.load_tiles();_,chunks,objects=world.sources()
    previous={k:json.loads((OUT/(world.file_key(c['cx'],c['cy'])+'.json')).read_text(encoding='utf-8')) for k,c in chunks.items()}
    contracts=json.loads((OUT/'edge-contracts.json').read_text(encoding='utf-8'))
    mountain_gids={gid for name,gid in world.G.items() if name.startswith('ow.mountain_')}
    sand_gids={gid for name,gid in world.G.items() if name.split('.',1)[1].startswith('sand_')}
    cells={}
    for coord,cell in contracts['samples'].items():cells[tuple(map(int,coord.split(',')))]=dict(cell)
    for chunk in chunks.values():
        for y in range(32):
            for x in range(32):cells[chunk['cx']*32+x,chunk['cy']*32+y]={n:chunk['layers'][n][y*32+x] for n in world.LAYERS}
    mountains={p for p,c in cells.items() if c['Structures'] in mountain_gids}
    # The contract reaches two cells outside the world. Continue its outermost
    # mountain row for the one extra neighbor needed to choose the cap there.
    neighbors=set(mountains)
    for x,y in mountains:
        if x==-2:neighbors.add((x-1,y))
        if x==97:neighbors.add((x+1,y))
    backup=ART/'history'/('before-mountain-joins-'+datetime.now().strftime('%Y%m%d-%H%M%S')+'.zip')
    with zipfile.ZipFile(backup,'w',zipfile.ZIP_DEFLATED) as z:
        for p in OUT.iterdir():
            if p.is_file():z.write(p,'source/'+p.name)
        z.write(ART/'World_R01.png','preview/World_R01.png')
    recipes();use_original_art();write_atlas();world.load_tiles()
    changed=0
    for x,y in mountains:
        cell=cells[x,y];old=cell['Structures'];cell['Structures']=IDS[mountain_name(x,y,neighbors,cell['Ground'] in sand_gids)]
        changed+=old!=cell['Structures']
    for chunk in chunks.values():
        layer=next(l for l in chunk['source']['layers'] if l['name']=='Structures')
        layer['data']=[cells[chunk['cx']*32+x,chunk['cy']*32+y]['Structures'] for y in range(32) for x in range(32)]
        world.dump(OUT/(world.file_key(chunk['cx'],chunk['cy'])+'.tmj'),chunk['source'])
    for coord in contracts['samples']:
        p=tuple(map(int,coord.split(',')))
        if p in mountains:contracts['samples'][coord]=cells[p]
    revision={'version':1,'backup':str(backup.relative_to(world.ROOT)).replace('\\','/'),'changedCells':changed,'rule':'Interior alternates original 1/5 by global (x+y) parity, 22 caps the west end, 9 caps the east end; isolated cells use original rubble 216. Sand/grass background follows Ground. Mountain footprint and gameplay data are unchanged.'}
    contracts['mountainJoinRevision']=revision;world.dump(OUT/'edge-contracts.json',contracts)
    rules=json.loads((OUT/'world-rules.json').read_text(encoding='utf-8'));rules['mountainJoinRevision']=revision;world.dump(OUT/'world-rules.json',rules)
    world.export()
    # This is an art fix, so compare collision, events and all unrelated layers.
    for k,old in previous.items():
        new=json.loads((OUT/(world.file_key(old['chunkX'],old['chunkY'])+'.json')).read_text(encoding='utf-8'))
        for name in ['walk','drive','objects','objectRefs']:assert new[name]==old[name],f'Art repair changed {name}: {k}'
        for a,b in zip(old['layers'],new['layers']):
            if a['name']!='Structures':assert a==b,'Art repair changed unrelated layer '+a['name']
            else:
                for before,after in zip(a['data'],b['data']):assert before==after or before in mountain_gids,'Non-mountain structure changed'
    world.verify()
    im=Image.open(ART/'World_R01.png')
    im.resize((1536,1536),Image.Resampling.NEAREST).save(ART/'World_R01.fc-overworld.png')
    im.crop((23*32,26*32,43*32,44*32)).save(ART/'World_R01.factory-closeup.png')
    im.crop((0,29*32,36*32,42*32)).save(ART/'World_R01.mountain-joins-grass.png')
    im.crop((71*32,69*32,94*32,85*32)).save(ART/'World_R01.mountain-joins-sand.png')
    print('Mountain cells repaired:',changed,'; collision, events and other layers unchanged. Backup:',backup)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--apply',action='store_true');mode.add_argument('--repair-mountains',action='store_true');args=parser.parse_args()
    if args.repair_mountains:repair_mountains()
    else:apply()
