"""Expand the authored first region to exactly 10x its area, preserving its sources.

One-time authoring migration. Subsequent Tiled edits use build_world_r01 --export.
"""
from __future__ import annotations
import hashlib
import argparse
import json
import math
import zipfile
from datetime import datetime
from PIL import Image, ImageDraw
import build_world_r01 as w
import restyle_world_fc as fc

VERSION='world.r01.area10.5'
B={'x':-96,'y':-96,'width':320,'height':288}


def read(name):return json.loads((w.OUT/name).read_text(encoding='utf-8'))


class Expansion:
    def __init__(self,chunks,contracts):
        self.old=chunks;self.locked=contracts['samples'];self.roads=set();self.rock=set();self.forest=set();self.sand=set();self.water=set();self.placed={};self.objects=[]
        self.shoulder=set()
        self.groves=set();self.grove_objects=[];self.clearings=set()
        self.camp_cells=set()
        self.plan={'version':VERSION,'bounds':B,'areaMultiplier':10,'roadRevision':'fixed-seed-meanders.1','roads':[],'biomes':[],'landmarks':[]}
        self.near=fc.Overworld().build()
        # A timber yard combines the existing original house, workshop and timber fence tiles.
        yard=[[fc.IDS['grass_0']]*6 for _ in range(4)]
        for name,ox,oy in [('village',0,0),('factory',2,2)]:
            for dy,row in enumerate(fc.STAMPS[name]):
                for dx,gid in enumerate(row):yard[oy+dy][ox+dx]=gid
        yard[2][0]=yard[2][1]=yard[3][0]=yard[3][1]=fc.IDS['fence_h']
        fc.STAMPS['lumberyard']=yard
        g=fc.IDS['grass_0'];s=fc.IDS['sand_0'];h=fc.IDS['village_0_0'];f=fc.IDS['fence_h'];tree=fc.IDS['tree_0']
        p=lambda n:fc.IDS[f'stationpart_{n}']
        # Each station has a different footprint and arrangement, at the same anchor.
        layouts={
            'station_pine_lodge':[[tree,g,h,g,g],[g,g,g,g,f],[g,g,h,g,f],[g,g,f,f,f]],
            'station_ridge_hut':[[s,p(21),s,s],[s,s,s,p(46)],[s,s,p(239),p(239)]],
            'station_timber_camp':[[s,p(161),s,p(23),p(239)],[s,s,s,p(239),p(239)],[s,s,s,s,s]],
            'station_road_garage':[[s,fc.IDS['factory_1_0'],fc.IDS['factory_2_0'],s,s],[s,fc.IDS['factory_1_1'],fc.IDS['factory_2_1'],s,p(174)],[s,s,s,s,fc.IDS['sign']]],
            'station_forest_workshop':[[g,p(110),g,p(298),g],[g,p(611),g,p(645),g],[g,g,g,p(46),p(46)]],
            'station_desert_canopy':[[s,p(261),s,s],[s,s,s,p(174)],[s,s,p(161),s]],
            'station_oasis_courtyard':[[tree,g,p(21),g,tree],[g,g,g,g,g],[g,p(174),g,p(261),g],[tree,g,f,f,g]],
        }
        fc.STAMPS.update(layouts)
        self.station_styles={'松林驿站':'station_pine_lodge','北岭林间驿站':'station_ridge_hut','东林驿站':'station_timber_camp','旱原驿站':'station_road_garage','西南林间驿站':'station_forest_workshop','沙海驿站':'station_desert_canopy','流沙驿站':'station_oasis_courtyard'}
        self.plan['stationStyles']={label:{'template':name,'gids':layouts[name]} for label,name in self.station_styles.items()}
        camp=[[0]*8 for _ in range(6)]
        for dy,row in enumerate(fc.STAMPS['merchanttent']):
            for dx,gid in enumerate(row):camp[dy][dx+2]=gid
        camp[2][0]=p(21);camp[2][7]=p(239);camp[3][7]=p(174)
        for xx in [1,3,5,7]:camp[5][xx]=f
        fc.STAMPS['merchant_camp']=camp

    def poly(self,kind,points):
        self.plan['biomes'].append({'kind':kind,'polygon':points})
        im=Image.new('1',(B['width']+12,B['height']+12))
        ImageDraw.Draw(im).polygon([(x-B['x']+6,y-B['y']+6) for x,y in points],fill=1)
        target=getattr(self,kind)
        target.update((x+B['x']-6,y+B['y']-6) for y in range(im.height) for x in range(im.width) if im.getpixel((x,y)))

    def path(self,points,width=3):
        self.plan['roads'].append({'points':points,'width':width,'style':'fixed-seed smooth meanders; 3-4 tile core with irregular shoulders'})
        for (ax,ay),(bx,by) in zip(points,points[1:]):
            assert ax==bx or ay==by
            length=abs(bx-ax)+abs(by-ay)
            if not length:continue
            seed=w.noise(ax+bx,ay+by);phase=(seed%628)/100
            amplitude=min(7,length/9) if length>=16 else 0
            for i in range(length*2+1):
                t=i/(length*2);x=ax+(bx-ax)*t;y=ay+(by-ay)*t
                # Ease back to all authored junctions, bridges, and fixed old interfaces.
                wave=amplitude*math.sin(math.pi*t)**2*(math.sin(t*math.pi*2*max(1,length/65)+phase)+.3*math.sin(t*math.pi*4+phase))
                near_water=any((round(x)+dx,round(y)+dy) in self.water for dx in range(-5,6) for dy in range(-5,6))
                near_core=-9<x<105 and -9<y<105
                near_edge=x<-88 or x>216 or y<-88 or y>184
                if near_water or near_core or near_edge:wave=0
                if ax==bx:x+=wave
                else:y+=wave
                x,y=round(x),round(y)
                lane=3+(width>3 and math.sin(i/14+phase)>.55)
                self.roads.update((x+dx,y+dy) for dx in range(lane) for dy in range(lane))
                # Broken shoulders soften the ribbon without reducing vehicle clearance.
                if i%5==0:
                    for dx,dy in [(-1,0),(lane,1),(1,-1),(0,lane)]:
                        if w.noise(x+dx,y+dy)%3==0:self.shoulder.add((x+dx,y+dy))

    def stamp(self,name,x,y,label,settlement_type='landmark',stable_id=None):
        for dy,row in enumerate(fc.STAMPS[name]):
            for dx,gid in enumerate(row):self.placed[x+dx,y+dy]=gid
        obj={'id':stable_id or f'landmark.r01.expansion.{name}_{x}_{y}','kind':settlement_type,'visualTemplate':name,'x':x,'y':y,'width':len(fc.STAMPS[name][0]),'height':len(fc.STAMPS[name]),'label':label,'entryX':x-2,'entryY':y+2,'sceneStatus':'planned','text':'首区扩展地图地标；内部场景、商店、住宿和任务尚未接入。'}
        self.objects.append(obj);self.plan['landmarks'].append(obj)
        # A compact clearing lets a vehicle approach each landmark from its spur.
        for yy in range(y-3,y+5):
            for xx in range(x-3,x+7):
                self.clearings.add((xx,yy))
                self.rock.discard((xx,yy));self.forest.discard((xx,yy));self.water.discard((xx,yy));self.sand.add((xx,yy))
        if name=='merchant_camp':
            for yy in range(y-3,y+9):
                for xx in range(x-4,x+11):
                    self.clearings.add((xx,yy));self.rock.discard((xx,yy));self.forest.discard((xx,yy));self.water.discard((xx,yy));self.sand.add((xx,yy))
            self.camp_cells.update((xx,yy) for yy in range(y,y+6) for xx in range(x,x+8))
            obj.update(campId='camp.r01.caravan',shopId='shop.r01.caravan',parkingX=x-3,parkingY=y+4)

    def protected(self,x,y):
        c=self.old.get(w.key(x//32,y//32))
        if c:return {n:c['layers'][n][y%32*32+x%32] for n in w.LAYERS}
        return self.locked.get(f'{x},{y}')

    def build(self):
        # Fixed, individually planned ridges and woodland belts, never runtime noise.
        for p in [
            [(-102,-102),(30,-102),(26,-86),(8,-79),(-5,-61),(-31,-57),(-47,-38),(-72,-39),(-102,-19)],
            [(73,-102),(160,-102),(151,-83),(126,-78),(116,-62),(94,-54),(81,-65)],
            [(178,-102),(230,-102),(230,-10),(212,-16),(203,-38),(187,-43),(193,-70)],
            [(-93,-9),(-70,-18),(-52,-10),(-49,4),(-61,16),(-79,11),(-93,19)],
            [(-102,32),(-30,32),(-16,35),(-3,35),(-3,37),(-24,43),(-51,40),(-71,47),(-102,43)],
            [(104,5),(116,-4),(128,1),(131,16),(122,24),(108,19)],
            [(159,13),(178,8),(197,17),(198,32),(182,35),(169,29)],
            [(-102,100),(-76,93),(-60,99),(-51,119),(-64,133),(-85,126),(-102,140)],
            [(-21,119),(-4,113),(13,120),(18,138),(1,149),(-19,141)],
            [(96,91),(115,83),(133,92),(134,107),(117,118),(100,111)],
            [(174,66),(193,63),(212,72),(230,70),(230,98),(207,100),(190,90),(176,91)],
            [(138,142),(159,134),(176,145),(189,166),(230,172),(230,198),(133,198),(127,178)],
            [(-102,177),(-72,164),(-55,171),(-28,166),(-8,181),(21,176),(29,198),(-102,198)],
        ]:self.poly('rock',p)
        for p in [
            [(-62,-71),(-33,-77),(-12,-62),(-23,-43),(-43,-32),(-64,-43)],
            [(-44,-19),(-26,-28),(4,-19),(13,-4),(5,10),(-18,15),(-33,6)],
            [(1,-62),(20,-73),(34,-60),(30,-39),(17,-27),(-2,-32)],
            [(65,-46),(81,-53),(98,-43),(113,-49),(128,-34),(119,-16),(93,-13),(74,-25)],
            [(142,-66),(166,-76),(181,-62),(176,-39),(189,-22),(176,-7),(155,-18),(144,-36)],
            [(-102,56),(-73,50),(-54,58),(-47,77),(-61,88),(-83,80),(-102,85)],
            [(-40,48),(-19,46),(-10,59),(-17,72),(-35,67)],
            [(105,31),(125,25),(137,34),(135,56),(122,67),(105,58)],
            [(145,53),(163,46),(175,60),(167,79),(152,85),(141,71)],
            [(193,108),(230,101),(230,147),(212,150),(201,139),(186,131)],
            [(-56,116),(-39,105),(-24,113),(-27,138),(-41,154),(-62,143)],
            [(9,103),(27,94),(38,106),(36,122),(27,137),(11,130)],
            [(60,119),(75,110),(91,121),(86,146),(101,159),(89,176),(67,165),(57,142)],
            [(103,147),(116,135),(133,144),(138,162),(125,180),(108,174)],
        ]:self.poly('forest',p)
        for p in [
            [(131,-10),(155,-4),(168,14),(164,39),(183,48),(207,41),(230,49),(230,109),(196,119),(175,108),(153,114),(140,93),(139,64),(128,47)],
            [(88,103),(111,117),(140,110),(157,124),(165,146),(142,163),(126,181),(97,198),(44,198),(37,176),(49,153),(46,133),(67,120)],
            [(-102,-102),(-79,-102),(-71,-83),(-80,-65),(-102,-57)],
            [(-102,139),(-76,135),(-54,149),(-37,150),(-26,171),(-37,186),(-102,198)],
        ]:self.poly('sand',p)
        # The existing river continues north and south; the original opening basin stays fixed.
        for y in range(-102,198):
            if -4<=y<100:
                self.water.update((x,y) for x,yy in self.near.water if yy==y)
            else:
                left=44+round(7*math.sin((y+4)/21)) if y<0 else 47+round(9*math.sin((y-100)/24))
                self.water.update((x,y) for x in range(left,left+5+(abs(y)//17)%3))
        for p in [
            [(-35,82),(-20,77),(-4,81),(4,91),(-1,103),(-20,106),(-38,97)],
            [(83,-83),(98,-87),(111,-78),(108,-65),(92,-61),(79,-70)],
            [(91,126),(111,120),(123,128),(121,140),(106,146),(88,139)],
            [(175,116),(187,112),(198,119),(196,131),(181,134),(172,125)],
        ]:self.poly('water',p)
        # Outer exploration circuits reconnect to the three established road ports.
        routes=[
            [(-100,73),(-62,73),(-62,96),(-46,96),(-46,156),(22,156),(22,177),(22,196)],
            [(-62,73),(-25,73),(-25,73),(-3,73)],
            [(68,98),(68,107),(75,107),(75,155),(137,155),(137,126),(165,126),(165,82),(190,82),(190,42),(98,42)],
            [(22,156),(75,156)],[(190,42),(226,42)],
            [(150,42),(150,-19),(133,-19),(133,-52),(75,-52),(75,-95)],
            [(133,-52),(165,-52),(165,-82),(226,-82)],
            [(190,82),(190,151),(211,151),(211,196)],
            [(137,126),(150,126),(150,100)],
            [(30,-3),(30,-24),(9,-24),(9,-45),(-32,-45),(-32,25),(-85,25),(-85,-30),(-100,-30)],
            [(9,-24),(75,-24)],
        ]
        for points in routes:self.path(points,4)
        # Every landmark has an authored spur, and a vehicle-sized approach.
        places=[
            ('ruin',-76,-31,'西北旧哨站',[(-85,-30),(-76,-30)]),
            ('village',-25,-46,'松林驿站',[(-32,-45),(-25,-45)]),
            ('village',16,-25,'北岭林间驿站',[(9,-24),(16,-24)]),
            ('village',82,-53,'北岸湖畔村',[(75,-52),(82,-52)]),
            ('ruin',175,-83,'东北古道遗址',[(165,-82),(175,-82)]),
            ('factory',157,-20,'东岭废厂',[(150,-19),(157,-19)]),
            ('village',199,41,'旱原驿站',[(190,42),(199,42)]),
            ('village',-55,95,'西河村落',[(-62,96),(-55,96)]),
            ('village',-39,155,'西南林间驿站',[(-46,156),(-39,156)]),
            ('village',29,155,'南河渡口',[(22,156),(29,156)]),
            ('village',82,154,'沙海驿站',[(75,155),(82,155)]),
            ('factory',157,99,'旱原回收站',[(150,100),(157,100)]),
            ('village',198,150,'东南绿洲',[(190,151),(198,151)]),
            ('town',118,-53,'松原镇',[(133,-52),(118,-52)]),
            ('town',172,110,'鸣沙镇',[(165,126),(165,111),(172,111)]),
            ('village',142,65,'东林驿站',[(150,42),(150,66),(142,66)]),
            ('village',114,157,'流沙驿站',[(137,155),(114,155),(114,158)]),
            ('lumberyard',-17,-37,'松林伐木场',[(-32,-45),(-32,-36),(-19,-36)]),
            ('lumberyard',132,78,'东林伐木场',[(150,66),(150,83),(129,83),(129,79),(130,79)]),
            ('merchant_camp',172,49,'砂舟商人营地',[(190,42),(184,42),(184,57),(169,57),(169,53),(170,53)]),
        ]
        replaced_towers={(16,-25),(199,41),(-39,155),(82,154)}
        for name,x,y,label,points in places:
            self.path(points,3)
            stable_id=f'landmark.r01.expansion.ruin_{x}_{y}' if (x,y) in replaced_towers else None
            kind='town' if name=='town' else 'waystation' if '驿站' in label else 'lumberyard' if name=='lumberyard' else 'merchantCamp' if name=='merchant_camp' else 'landmark'
            if kind=='waystation':
                stable_id=stable_id or f'landmark.r01.expansion.{name}_{x}_{y}'
                name=self.station_styles[label]
            self.stamp(name,x,y,label,kind,stable_id)
            if name=='lumberyard':
                for yy in range(y+1,y+5):
                    for xx in range(x-4,x):
                        self.roads.add((xx,yy));self.rock.discard((xx,yy));self.forest.discard((xx,yy));self.water.discard((xx,yy))
                self.objects[-1].update(parkingX=x-3,parkingY=y+2,parkingWidth=2,parkingHeight=2)
        self.plan['settlementRevision']={'towns':['松原镇','鸣沙镇'],'towerSites':2,'waystations':7,'rule':'Two remote tower ruins retained; four repeated towers replaced with small waystations. Two towns and two additional forest/desert waystations added. Existing object IDs and road meanders retained. Interior scenes and services are planned.'}
        grove_specs=[('松林疏林',-25,-43,16,12,-20,-35),('东林疏林',134,68,12,14,129,80),('西南疏林',-39,140,13,13,-41,157),('南岸疏林',77,141,13,12,80,156)]
        for i,(label,x,y,width,height,px,py) in enumerate(grove_specs):
            cells={(xx,yy) for yy in range(y,y+height) for xx in range(x,x+width)}
            # Round, irregular small groves are distinct from the solid dense forest belts.
            cells={(xx,yy) for xx,yy in cells if ((xx-x-width/2)/(width/2))**2+((yy-y-height/2)/(height/2))**2 <= 1+.12*math.sin(xx+yy)}
            cells.difference_update(self.roads|self.shoulder|self.water|set(self.placed)|self.clearings)
            self.groves.update(cells);self.rock.difference_update(cells);self.forest.difference_update(cells)
            gx,gy=min(cells,key=lambda p:abs(p[0]-px)+abs(p[1]-py))
            obj={'id':f'grove.r01.{i}','kind':'grove','label':label,'x':x,'y':y,'width':width,'height':height,'walk':True,'drive':False,'sampleX':gx,'sampleY':gy,'parkingX':px,'parkingY':py,'text':'小树林仅限下车步行；战车停在林外。大树林仍不可通行。'}
            self.grove_objects.append(obj);self.objects.append(obj)
        self.plan['forestTraversal']={'smallGroves':self.grove_objects,'denseForest':'blocked for walk and drive','lumberyards':2}
        self.objects.extend([
            {'id':'npc.r01.merchant.shazhou','kind':'npc','label':'砂舟','x':175,'y':52,'width':1,'height':1,'campId':'camp.r01.caravan'},
            {'id':'npc.r01.merchant.guard','kind':'npc','label':'老栓','x':173,'y':54,'width':1,'height':1,'campId':'camp.r01.caravan'},
            {'id':'npc.r01.merchant.assistant','kind':'npc','label':'阿禾','x':178,'y':52,'width':1,'height':1,'campId':'camp.r01.caravan'},
        ])
        self.plan['merchantCamp']={'id':'camp.r01.caravan','x':172,'y':49,'width':8,'height':6,'parkingX':169,'parkingY':53,'walkEntryX':172,'walkEntryY':53,'shopId':'shop.r01.caravan','tentAuthorship':'project-original; original FC palette; not an original-game tent tile'}
        self.rock.difference_update(self.water|self.roads|self.shoulder);self.forest.difference_update(self.water|self.roads|self.shoulder|self.rock)
        # Protected collar cells also participate in join decisions outside the core.
        mountain_gids={gid for name,gid in w.G.items() if name.startswith('ow.mountain_')}
        for y in range(-4,100):
            for x in range(-4,100):
                p=self.protected(x,y) or self.near.sample(x,y)
                if p['Structures'] in mountain_gids:self.rock.add((x,y))
                else:self.rock.discard((x,y))
        # Honor the original repaired cap/phase choices at the locked collar edges.
        provenance=read('original-art-provenance.json')
        kinds={t['gid']:t['originalTileId'] for t in provenance['tiles'] if t['name'].startswith('mountain_')}
        for coord,p in self.locked.items():
            x,y=map(int,coord.split(','));art=kinds.get(p['Structures'])
            if art is None:continue
            for dx,exists in [(-1,art in [1,5,9]),(1,art in [1,5,22])]:
                if self.protected(x+dx,y):continue
                if exists:self.rock.add((x+dx,y))
                else:self.rock.discard((x+dx,y))
        return self

    def sample(self,x,y):
        protected=self.protected(x,y)
        if protected:return protected
        if -4<=x<100 and -4<=y<100:
            cell=self.near.sample(x,y)
            if (x,y) in self.rock:cell['Structures']=fc.IDS[fc.mountain_name(x,y,self.rock,cell['Ground'] in {fc.IDS[f'sand_{v}'] for v in range(4)})]
            return cell
        p=x,y;v=w.noise(x,y)%4;water=p in self.water;sand=p in self.sand
        cell={n:0 for n in w.LAYERS};cell['Ground']=fc.IDS[f'{"water" if water else "sand" if sand else "grass"}_{v}']
        if p in self.shoulder and not water:cell['Ground']=fc.IDS[f'sand_{v}']
        if water:
            mask=sum(b for b,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in self.water)
            if mask:cell['Decor']=fc.IDS[f'bank_{mask}']
        elif p in self.rock:cell['Structures']=fc.IDS[fc.mountain_name(x,y,self.rock,sand)]
        elif p in self.forest:cell['Structures']=fc.IDS[f'{"pine" if y<0 else "tree"}_{v}']
        elif sand and w.noise(x,y)%17==0:cell['Decor']=fc.IDS['dune']
        if p in self.roads:
            cell['Structures']=0;cell['Decor']=0
            if water:cell['Roads']=fc.IDS['bridge_top' if (x,y-1) not in self.roads else 'bridge_bottom' if (x,y+1) not in self.roads else 'bridge_middle']
            else:
                mask=sum(b for b,dx,dy in [(1,0,-1),(2,1,0),(4,0,1),(8,-1,0)] if (x+dx,y+dy) not in self.roads)
                cell['Roads']=fc.IDS[f'road_{mask}']
                if w.noise(x,y)%47==0:cell['Decor']=fc.IDS['rocks']
        if p in self.placed:cell['Structures']=self.placed[p]
        if p in self.camp_cells:cell['Ground']=fc.IDS['campground'];cell['Roads']=0
        if p in self.groves:
            cell['Ground']=fc.IDS[f'woodland_grass_{v}'];cell['Roads']=0;cell['Decor']=0
            cell['Structures']=fc.IDS[f'woodland_{"pine" if y<0 else "tree"}_{v}'] if w.noise(x,y)%5<2 else 0
        return cell


def apply(refresh=False):
    current=read('source-manifest.json')
    for name,sha in current['sha256'].items():assert hashlib.sha256((w.OUT/name).read_bytes()).hexdigest()==sha,'Export outstanding edits first: '+name
    previous=read('world-manifest.json');assert len(previous['chunks'])==(90 if refresh else 9),'Expansion already applied or baseline differs'
    backup=w.ART/'history'/('before-area10-'+datetime.now().strftime('%Y%m%d-%H%M%S')+'.zip')
    with zipfile.ZipFile(backup,'w',zipfile.ZIP_DEFLATED) as z:
        for p in w.OUT.iterdir():
            if p.is_file():z.write(p,'source/'+p.name)
        for name in ['World_R01.png','World_R01.review.png','validation.json']:z.write(w.ART/name,'preview/'+name)
    fc.recipes();fc.use_original_art();fc.write_atlas();w.load_tiles();world,chunks,objects=w.sources();contracts=read('edge-contracts.json')
    if refresh:
        original_names=previous['expansion']['originalChunkSha256']
        chunks={k:c for k,c in chunks.items() if c['entry']['fileName'] in original_names}
        world['maps']=[c['entry'] for c in chunks.values()]
        contracts['samples']={coord:cell for coord,cell in contracts['samples'].items() if all(-2<=int(a)<98 for a in coord.split(','))}
    design=Expansion(chunks,contracts).build();w.VERSION=VERSION
    old_hashes={c['entry']['fileName']:hashlib.sha256((w.OUT/c['entry']['fileName']).read_bytes()).hexdigest() for c in chunks.values()}
    for cy in range(-3,6):
        for cx in range(-3,7):
            if w.key(cx,cy) in chunks:continue
            filename=w.file_key(cx,cy)+'.tmj';assert refresh or not (w.OUT/filename).exists(),'Unregistered draft would be overwritten: '+filename
            w.dump(w.OUT/filename,w.make_chunk(cx,cy,design.sample,design.objects))
            world['maps'].append({'fileName':filename,'x':cx*1024,'y':cy*1024,'width':1024,'height':1024})
    world['maps'].sort(key=lambda e:(e['y'],e['x']));w.dump(w.OUT/'World_R01.world',world)
    # Keep every old collar sample; add a new perimeter for the expanded region.
    for y in range(-98,194):
        for x in range(-98,226):
            if x<-94 or x>=222 or y<-94 or y>=190:contracts['samples'][f'{x},{y}']=design.sample(x,y)
    contracts['expansionBounds']=B;contracts['expansionVersion']=VERSION;w.dump(w.OUT/'edge-contracts.json',contracts)
    rules=read('world-rules.json');rules['version']=VERSION
    rules['forestTraversal']=design.plan['forestTraversal']
    rules['merchantCamp']=design.plan['merchantCamp']
    rules['expansion']={'version':VERSION,'areaMultiplier':10,'previousBounds':previous.get('expansion',{}).get('previousBounds',previous['authoredBounds']),'bounds':B,'originalChunkSha256':old_hashes,'backup':previous.get('expansion',{}).get('backup',str(backup.relative_to(w.ROOT)).replace('\\','/')),'preservation':'All nine original TMJ sources, original coordinates, first-home route, events and original collar preserved byte-for-byte.'}
    rules['extensionPorts']=[
        {'id':'r01.west.road','side':'west','x':-97,'y':73,'width':4,'type':'road'},
        {'id':'r01.east.road','side':'east','x':224,'y':42,'width':4,'type':'road','nextRegion':'region.r02','requiresFlag':'R01_HOME'},
        {'id':'r01.south.road','side':'south','x':22,'y':192,'width':4,'type':'road'},
        {'id':'r01.southeast.road','side':'south','x':211,'y':192,'width':4,'type':'road'},
    ]
    w.dump(w.OUT/'world-rules.json',rules)
    plan=read('overworld-art-plan.json');plan['expansion']=design.plan;w.dump(w.OUT/'overworld-art-plan.json',plan)
    w.export()
    for name,sha in old_hashes.items():assert hashlib.sha256((w.OUT/name).read_bytes()).hexdigest()==sha,'Original chunk changed: '+name
    print('Original nine sources preserved; 81 authored chunks added. Backup:',backup,flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--refresh-expansion',action='store_true',help='Explicitly reauthor only the 81 added chunks, after checking current export hashes')
    apply(parser.parse_args().refresh_expansion)
