"""Paint the two authored chapter maps at 16 px, then export padded 2x Tiled tiles.

The Walk, Drive and Events layers in each TMJ are authoritative. Coordinates below
are in map tiles; furniture attached to an investigation follows its event anchor.
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'client/assets/maps/r01_interiors'
PREVIEW = ROOT / 'docs/previews/chapter01'
LAYERS = ['Ground', 'Roads', 'Structures', 'Decor', 'Occlusion']
TILE = 16
INK = '#18202a'
BLACK = '#101820'
STEEL = '#596975'
LIGHT = '#95a9a9'
CREAM = '#d4cfad'
CYAN = '#69c5b9'
GOLD = '#d6a858'
RUST = '#905641'


class Brush:
    """Integer primitives relative to a machine, wall panel or tile origin."""
    def __init__(self, image, x=0, y=0):
        self.d = ImageDraw.Draw(image)
        self.x, self.y = x, y

    def r(self, x, y, w, h, color):
        self.d.rectangle((self.x+x, self.y+y, self.x+x+w-1, self.y+y+h-1), fill=color)

    def line(self, points, color, width=1):
        self.d.line([(self.x+x, self.y+y) for x, y in points], fill=color, width=width)

    def poly(self, points, color):
        self.d.polygon([(self.x+x, self.y+y) for x, y in points], fill=color)

    def oval(self, x, y, w, h, color):
        self.d.ellipse((self.x+x, self.y+y, self.x+x+w-1, self.y+y+h-1), fill=color)

    def frame(self, x, y, w, h, face, top=LIGHT):
        self.r(x,y,w,h,INK); self.r(x+1,y+1,w-3,h-3,face)
        self.r(x+1,y+1,w-3,1,top); self.r(x+1,y+2,1,h-4,top)


def floor_tile(p, x, y, kind):
    shade = (x*3+y*5) % 7
    factory = kind in ('plant', 'shop')
    base, seam, light = {
        'clinical': ('#708383', '#506267', '#91a09a'),
        'hall': ('#596e76', '#40535f', '#72868a'),
        'hangar': ('#485a60', '#34474e', '#607276'),
        'plant': ('#706454', '#544e45', '#897b61'),
        'shop': ('#847a68', '#605c53', '#9a8d75'),
    }[kind]
    p.r(0,0,16,16,base)
    p.r(0,15,16,1,seam); p.r(15,0,1,15,seam)
    p.r(0,0,14,1,light)
    if kind == 'clinical':
        p.r(7,0,1,15,seam); p.r(0,7,15,1,seam)
        if shade == 2: p.r(2,9,3,1,light)
    elif shade in (0, 4):
        p.r(2,2,1,1,seam); p.r(12,12,1,1,seam)
        if factory: p.line([(4,11),(6,10),(8,10)],light)
    elif shade == 3:
        p.line([(3,6),(5,6),(6,5)],seam)


def bulkhead(p, x, factory):
    face, top, trim = ('#554b4a','#817465','#a0997f') if factory else ('#354d59','#617781','#9aa8a4')
    p.r(0,0,16,16,INK); p.r(0,1,16,3,top)
    p.r(0,4,16,9,face); p.r(0,4,16,1,trim); p.r(0,13,16,1,'#27323a')
    if x%4 == 1:
        p.r(3,6,10,5,'#253038')
        for i in (4,6,8,10): p.r(i,7,1,3,top)
    else:
        p.r(2,7,1,1,trim); p.r(13,10,1,1,trim)
    p.r(15,1,1,13,INK)


def console(p, warm=False):
    p.r(3,13,13,3,'#30393c'); p.frame(1,2,13,11,STEEL)
    p.frame(3,0,10,7,'#21424d',CREAM)
    p.r(5,2,6,2,'#91bf96' if not warm else GOLD)
    p.r(4,8,8,1,INK); p.r(4,10,2,1,CYAN); p.r(8,10,3,1,GOLD)
    p.r(2,13,2,2,INK); p.r(11,13,2,2,INK)


def bed(p):
    # Head raised on a wheeled steel frame, blanket folded back at the foot.
    p.r(3,17,25,3,'#465859')
    for x in (3,23):
        p.r(x,10,3,8,STEEL); p.oval(x,16,4,4,INK)
    p.frame(0,5,28,10,'#a7b5a7'); p.r(3,5,7,7,'#dee1c9')
    p.r(4,5,5,1,'#f0ead3'); p.r(11,6,15,7,'#5c9995')
    p.r(12,6,1,6,'#91c4b6'); p.r(21,11,5,2,'#477976')
    p.r(0,3,2,11,STEEL); p.r(25,10,2,5,LIGHT)
    p.r(28,-4,1,18,STEEL); p.r(25,-4,5,1,LIGHT)
    p.r(24,-3,3,6,'#c4d8c7'); p.r(25,0,2,2,CYAN)


def toolcase(p):
    p.r(2,12,14,3,'#3a4748'); p.frame(1,7,13,7,'#80543b',GOLD)
    p.r(5,4,6,1,INK); p.r(5,5,1,2,INK); p.r(10,5,1,2,INK)
    p.r(1,10,12,1,'#583c32'); p.r(4,9,2,3,CREAM); p.r(10,9,2,3,CREAM)


def specimen_window(p):
    p.frame(0,0,66,22,'#22333c','#8a9895')
    p.r(3,3,60,14,'#49777b'); p.r(3,3,60,2,'#34606a')
    for x in (7,28,48):
        p.r(x,5,12,10,'#719c97'); p.r(x+1,5,10,2,'#98beb1')
        p.r(x+4,8,4,4,'#3e6468'); p.r(x+3,11,7,3,'#3e6468')
        p.line([(x+1,12),(x+6,7)],'#90b0a3')
    for x in (23,44): p.r(x,2,3,15,INK); p.r(x,2,1,15,LIGHT)
    p.r(1,17,63,3,STEEL); p.r(6,20,11,1,CYAN); p.r(48,20,9,1,'#a45242')


def pump(p, warm=False):
    p.frame(0,2,23,18,'#465d63' if not warm else '#66574b')
    p.r(3,5,7,10,'#26373e'); p.oval(4,5,6,6,CREAM)
    p.line([(7,8),(8,6)],RUST); p.r(5,12,4,1,'#9ab199')
    p.r(13,4,6,12,INK)
    for y in (5,8,11,14): p.r(14,y,5,1,STEEL)
    p.r(0,18,23,3,INK); p.r(2,19,3,1,GOLD); p.r(18,19,3,1,GOLD)
    p.r(5,-3,4,5,STEEL); p.r(4,-3,6,2,LIGHT)


def tool_wall(p):
    p.frame(0,0,30,15,'#6e6453','#b8a88a')
    for x, col in ((4,LIGHT),(10,GOLD),(17,LIGHT),(23,RUST)):
        p.r(x+1,4,2,8,col); p.r(x,3,1,3,col); p.r(x+3,3,1,3,col)
    p.frame(0,14,31,9,'#67513e',CREAM); p.r(3,18,11,1,INK); p.r(17,18,9,1,INK)


def cabinet(p):
    p.frame(0,0,16,17,'#47636a')
    p.r(8,3,1,12,INK)
    for x in (3,10):
        p.r(x,4,3,1,INK); p.r(x,6,3,1,INK); p.r(x,10,2,2,GOLD)
    p.r(0,15,16,2,INK)


def lever(p):
    p.frame(1,2,13,13,STEEL)
    p.r(3,4,3,2,CYAN); p.r(8,4,3,2,GOLD); p.r(5,8,6,5,INK)
    p.line([(7,11),(10,7)],CREAM,2); p.r(9,6,3,2,'#cd704b')


def paperwork(p, blue):
    p.r(2,12,2,4,INK); p.r(13,12,2,4,INK)
    p.frame(0,4,17,9,'#84654c','#c3a17a')
    p.r(3,5,9,6,'#57919c' if blue else '#d3bb8c')
    if blue: p.line([(4,9),(4,6),(9,6),(9,8),(7,8)],'#bbd3c1')
    else:
        p.r(4,6,1,5,'#704e41'); p.r(6,6,4,1,'#7a6654'); p.r(6,8,3,1,'#7a6654')
    p.r(13,6,2,4,STEEL)


def conveyor(p, length):
    width = length*TILE
    p.r(0,8,width,7,'#3b3837'); p.frame(0,1,width,11,'#353e40','#a09272')
    for x in range(2,width-4,5):
        p.r(x,4,3,5,'#827d69'); p.r(x,4,1,4,'#a09675')
    p.r(2,10,width-4,1,'#bc915b')
    for x in range(5,width-3,22): p.r(x,12,3,3,INK)


def gantry(p):
    p.frame(0,0,88,6,'#756650',GOLD)
    for x in range(2,81,10): p.line([(x,4),(x+4,1),(x+8,4)],'#383d3c')
    p.frame(40,1,13,6,STEEL); p.r(44,6,2,11,INK); p.r(48,6,1,11,LIGHT)
    p.frame(42,16,10,6,'#ab7846',GOLD)
    p.line([(46,22),(46,25),(50,26),(52,23)],INK,2)


def circulation_fan(p, warm=False):
    p.frame(0,0,28,25,'#494347' if warm else '#30424a',STEEL)
    p.oval(3,2,21,20,INK); p.oval(5,4,17,16,'#5e594f' if warm else '#465f67')
    blades = [[(13,12),(9,5),(14,5),(16,8)], [(13,12),(21,10),(20,15),(15,15)],
              [(13,12),(13,20),(9,17),(10,14)], [(13,12),(5,13),(6,9),(10,9)]]
    for blade in blades: p.poly(blade,'#a0916e' if warm else '#809a97')
    p.oval(11,10,5,5,INK); p.r(13,12,1,1,CREAM)
    for x in (4,22): p.r(x,3,1,19,'#455058')
    p.r(3,7,20,1,'#404950'); p.r(3,17,20,1,'#404950')


def pipes(p, points, warm=False):
    # Elbows, shadow and collars are separate bands, retaining the metal profile at 1x.
    p.line([(x+2,y+2) for x,y in points],INK,5)
    p.line(points,'#665550' if warm else '#344e5a',5)
    p.line([(x,y-1) for x,y in points],'#9b7458' if warm else '#66858a')
    for (x,y),(end,finish) in zip(points,points[1:]):
        if y == finish:
            for cx in range(min(x,end)+8,max(x,end)-2,19):
                p.r(cx,y-3,3,7,'#45484a'); p.r(cx,y-3,1,6,LIGHT if not warm else '#a98b68')


def pressure_vat(p, hot=False):
    # Pressure vessel with a domed cap, sight glass, riveted rings and a drain valve.
    p.r(4,35,22,5,INK); p.r(6,34,4,7,STEEL); p.r(21,34,4,7,STEEL)
    p.oval(2,4,28,34,INK); p.oval(4,4,24,30,'#906f51' if hot else '#537881')
    p.r(4,13,24,16,'#947957' if hot else '#537881'); p.r(6,10,3,19,'#b69463' if hot else '#88aaaa')
    for y in (12,28):
        p.r(2,y,28,3,INK); p.r(3,y,26,1,'#a99578')
        for x in (5,13,21): p.r(x,y+1,1,1,'#c5b69a')
    p.frame(12,15,8,11,'#334953'); p.r(15,18,2,6,'#d38e4c' if hot else CYAN)
    p.r(12,2,8,4,STEEL); p.r(10,1,12,2,LIGHT)
    p.line([(25,34),(31,34),(31,23)],STEEL,2)
    p.r(28,22,7,2,'#b46247')


def bench_press(p):
    p.frame(0,0,30,7,'#72614b',CREAM); stripes(p,2,3,6)
    p.r(2,7,4,19,STEEL); p.r(5,7,2,19,'#a39c84')
    p.r(24,7,4,19,STEEL); p.r(24,7,1,19,'#a39c84')
    p.r(12,6,7,9,INK); p.r(13,7,4,7,'#c0b89a'); p.frame(9,13,14,5,'#8d7960')
    p.frame(0,23,30,7,'#71614f'); p.r(5,23,19,2,GOLD)


def stripes(p, x, y, count):
    p.r(x,y,count*4+2,4,'#393838')
    for i in range(count):
        p.line([(x+4*i,y+3),(x+4*i+3,y)],GOLD,2)


def surface_ramp(road, wall, roof):
    # The deck gains eleven source pixels of height between the floor joint and the landing.
    road.r(-48, -11, 20, 39, '#827962')
    road.line([(-48, -11), (-28, -11)], '#a59877')
    road.poly([(-28, -11), (10, -22), (10, 16), (-28, 27)], '#95876e')
    road.r(10, -22, 26, 39, '#ada07e')
    road.r(20, -22, 16, 39, '#b6a98a')
    road.line([(-28, -10), (-28, 26)], '#716652')
    road.line([(-10, -15), (-10, 21)], '#867860')
    road.line([(15, -21), (15, 15)], '#97896f')
    for x, y in [(-43, -4), (-38, 16), (-24, 3), (-17, 17), (-4, -2), (3, 7), (17, 1), (24, -8)]:
        road.r(x, y, 2, 1, '#7e715a')

    # The sloped curb and the growing side face make the rise visible from above.
    wall.poly([(-34, -16), (-28, -16), (10, -27), (35, -27), (35, -21),
               (10, -21), (-28, -10), (-34, -10)], '#71654f')
    wall.line([(-34, -15), (-28, -15), (10, -26), (35, -26)], '#a59773')
    wall.poly([(-32, 27), (-28, 27), (10, 16), (35, 16), (35, 29), (-32, 29)], '#534b3b')
    wall.poly([(-28, 28), (10, 18), (35, 18), (35, 23), (10, 23), (-9, 28)], '#73684f')
    wall.line([(9, 22), (9, 28)], '#4c4638')
    wall.line([(22, 22), (22, 28)], '#4c4638')
    roof.line([(-32, 27), (-28, 27), (10, 16), (35, 16)], '#b4a47e', 2)

    # A light stone sill ends the upper landing at the outside seam.
    wall.r(30, -21, 6, 37, '#c7b98f')
    wall.r(33, -21, 3, 37, '#decea1')


def draw_room(source, factory):
    w, h = source['width'], source['height']
    fields = {l['name']:l for l in source['layers']}
    walk = fields['Walk']['data']
    events = {o['name']:(round(o['x']/source['tilewidth']),round(o['y']/source['tileheight']))
              for o in fields['Events']['objects']}
    images = {name: Image.new('RGBA',(w*TILE,h*TILE)) for name in LAYERS}
    def brush(layer, x, y, dx=0, dy=0): return Brush(images[layer], x*TILE+dx, y*TILE+dy)
    def event(layer, name, dx=0, dy=0): return brush(layer,*events[name],dx,dy)
    def open_cell(x,y): return 0 <= x < w and 0 <= y < h and walk[y*w+x]
    for y in range(h):
        for x in range(w):
            p = brush('Ground',x,y)
            if open_cell(x,y):
                kind = ('shop' if y<8 else 'plant') if factory else ('clinical' if x<11 else 'hall') if y<11 else 'hangar'
                floor_tile(p,x,y,kind)
                if not open_cell(x,y-1): p.r(0,0,16,2,'#484a42' if factory else '#425257')
                if not open_cell(x-1,y): p.r(0,0,2,15,'#45453f' if factory else '#3c4c52')
                continue
            p.r(0,0,16,16,'#1b1c23' if factory else '#172129')
            t = brush('Structures',x,y)
            if open_cell(x,y+1): bulkhead(t,x,factory)
            elif open_cell(x-1,y) or open_cell(x+1,y):
                edge = 0 if open_cell(x-1,y) else 12
                t.r(edge,0,4,16,'#544c48' if factory else '#344954'); t.r(edge+1,0,1,15,STEEL)
            elif open_cell(x,y-1):
                t.r(0,0,16,4,'#81715c' if factory else '#627a80'); t.r(0,1,15,1,INK)
    if factory:
        pipes(brush('Structures',2,8),[(1,34),(1,5),(86,5),(86,22),(145,22)],True)
        circulation_fan(brush('Structures',9,8,4,2),True)
        pipes(brush('Structures',25,4),[(8,31),(8,45),(54,45),(54,27)],True)
        pressure_vat(brush('Structures',32,8,-8,-5),True)
        pressure_vat(brush('Structures',34,8,-6,-2),True)
        bench_press(brush('Structures',27,8,-7,-5))
        # Reserve the whole turning lane for vehicles; approach lamps sit on the wall.
        for x in (4,9,18,25,33):
            p=brush('Structures',x,10 if x<13 else 8)
            p.frame(1,-8,12,5,'#9b8156'); p.r(3,-7,8,1,'#eed398')
        # Track lanes are paint, with service machines along their shoulders.
        for x in range(3,31):
            for y in (12,15):
                p = brush('Roads',x,y); p.r(1,12 if y==15 else 1,10,2,'#af9561')
        for x in (6,10,17,24,29):
            p = brush('Roads',x,13); p.line([(3,3),(8,7),(3,11)],'#968866',2)
        conveyor(brush('Decor',16,9,3,2),7)
        conveyor(brush('Decor',22,17,2,0),7)
        for x in (17,23,29):
            p = brush('Structures',x,9)
            pump(p,True)
        gantry(brush('Occlusion',16,8,0,-4))
        for x in (4,7):
            p=brush('Structures',x,10); p.frame(1,0,14,14,'#69524b')
            p.r(3,4,10,2,'#a97557'); p.r(3,9,10,2,STEEL)
        p = event('Decor','event.r01.h07',-13,1)
        p.r(0,0,3,12,'#6e443e'); p.r(0,0,12,3,'#875343')
        tool_wall(brush('Structures',18,2,-1,-5))
        lever(event('Decor','chapter.r01.factory_switch'))
        paperwork(event('Decor','chapter.r01.notebook'),False)
        paperwork(event('Decor','chapter.r01.plans'),True)
        p = event('Structures','chapter.r01.plans',-9,-22)
        p.frame(0,0,28,12,'#406b74',GOLD)
        p.line([(3,8),(3,3),(12,3),(12,7),(20,7),(20,4),(24,4)],'#a7c2b7')
        p.r(15,3,1,6,'#748e92')
        cabinet(event('Decor','chapter.r01.cabinet'))
        for x in (24,27,30): brush('Structures',x,1).r(1,9,20,3,'#ad9b72')
        exit_id = 'portal.r01.surface'
        surface_ramp(event('Roads', exit_id), event('Structures', exit_id), event('Occlusion', exit_id))
    else:
        pipes(brush('Structures',1,2),[(0,70),(0,4),(58,4),(58,0),(132,0)])
        pipes(brush('Structures',11,2),[(0,45),(0,4),(69,4),(69,-6),(107,-6)])
        circulation_fan(brush('Structures',18,1,7,1))
        pipes(brush('Structures',26,3),[(1,8),(1,-6),(78,-6),(78,2)])
        bed(brush('Decor',3,6)); bed(brush('Structures',5,3))
        console(event('Decor','chapter.r01.record')); toolcase(event('Decor','chapter.r01.toolbag'))
        cabinet(brush('Structures',8,3))
        # Ivory medic cross and twin ceiling strips distinguish the recovery room.
        p=brush('Structures',2,2); p.frame(0,3,14,11,'#776460'); p.r(6,4,3,8,CREAM); p.r(3,7,9,2,CREAM)
        for x in (4,7,14,18):
            p=brush('Structures',x,2); p.r(2,3,18,4,INK); p.r(3,4,16,1,'#cce1ce')
        specimen_window(event('Structures','chapter.r01.accident',-12,-30))
        for x in (20,24):
            p=brush('Structures',x,5,-1,-9); p.frame(0,2,7,7,'#753e38')
            p.r(2,2,3,2,'#f0a368'); p.r(1,8,6,2,STEEL)
        for x in (13,16,19):
            p=brush('Decor',x,7); p.r(2,12,8,2,'#9bb8ac')
        lever(event('Decor','chapter.r01.bulkhead'))
        for x in (10,20,24):
            p=brush('Structures',x,5)
            p.frame(0,1,4,13,STEEL); p.r(1,3,2,4,'#e77b53')
        p=event('Roads','chapter.r01.collapse',-14,16)
        p.poly([(0,3),(11,7),(20,1),(31,8),(45,7),(53,17),(38,23),(24,18),(12,25),(5,16)],'#202730')
        p.line([(1,2),(12,6),(21,0),(32,7),(43,5)],'#a1987c',2)
        for x,y in [(3,20),(14,1),(29,18),(41,14),(49,3)]: p.poly([(x,y),(x+5,y-2),(x+8,y+2),(x+2,y+4)],'#717576')
        pump(event('Decor','chapter.r01.power',-4,-2))
        console(event('Decor','chapter.r01.tank_terminal'))
        circulation_fan(brush('Structures',20,11,-6,0))
        pressure_vat(brush('Structures',22,11,-2,5))
        pressure_vat(brush('Structures',24,11,-2,5))
        pipes(brush('Structures',23,11),[(0,5),(0,0),(30,0),(30,5)])
        # Perimeter cabling on the bottom wall picks out the depth of the maintenance pit.
        pipes(brush('Structures',21,20),[(0,3),(0,8),(70,8),(70,12),(182,12),(182,7),(222,7)])
        for x in (22,24,27,30):
            p=brush('Structures',x,11); p.r(0,5,29,3,STEEL); p.r(0,5,28,1,LIGHT)
            p.r(3,4,3,5,'#798d8d')
        p=event('Roads','tank',-14,-7)
        for dx,dy,sx,sy in [(0,0,1,1),(50,0,-1,1),(0,50,1,-1),(50,50,-1,-1)]:
            p.line([(dx+9*sx,dy),(dx,dy),(dx,dy+8*sy)],'#c3ae75',2)
        for y in (14,17): stripes(brush('Roads',26,y),1,4,5)
        gantry(brush('Occlusion',26,12,0,-5)); tool_wall(brush('Structures',33,12))
        for x in range(32,36):
            p=brush('Roads',x,15); p.line([(4,2),(10,7),(4,12)],'#a6a78a',2)
    return images


def main():
    PREVIEW.mkdir(parents=True,exist_ok=True)
    ids, tiles, names = {}, [], []
    for filename, preview, factory in [('Laboratory','laboratory',False),('AssemblyFloor','assembly-floor',True)]:
        path = SOURCE / (filename+'.tmj')
        source = json.loads(path.read_text(encoding='utf-8'))
        images = draw_room(source,factory)
        composite = Image.new('RGBA', images['Ground'].size)
        for layer in source['layers']:
            name = layer['name']
            if name not in images: continue
            image = images[name]; composite.alpha_composite(image)
            data = []
            for y in range(source['height']):
                for x in range(source['width']):
                    tile = image.crop((x*16,y*16,x*16+16,y*16+16)); key = tile.tobytes()
                    if not tile.getbbox(): data.append(0); continue
                    if key not in ids:
                        ids[key] = len(tiles)+1; tiles.append(tile)
                        names.append(f'{preview}.{name.lower()}.{x}.{y}')
                    data.append(ids[key])
            layer['data'] = data
        source['tilesets'] = [{'firstgid':1,'source':'interior.tsj'}]
        path.write_text(json.dumps(source,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        composite.convert('RGB').save(PREVIEW/(preview+'.png'))
    atlas = Image.new('RGBA',(16*34,((len(tiles)+15)//16)*34))
    for i,tile in enumerate(tiles):
        tile = tile.resize((32,32),Image.Resampling.NEAREST)
        # Duplicate each edge pixel through the gutter to prevent interpolation bleed.
        padded = Image.new('RGBA',(34,34)); padded.paste(tile,(1,1))
        for x in range(34):
            for y in [0,33]: padded.putpixel((x,y),tile.getpixel((min(31,max(0,x-1)),min(31,max(0,y-1)))))
        for y in range(1,33):
            padded.putpixel((0,y),tile.getpixel((0,y-1))); padded.putpixel((33,y),tile.getpixel((31,y-1)))
        atlas.paste(padded,(i%16*34,i//16*34))
    atlas.save(SOURCE/'interior.png')
    info = dict(type='tileset', version=1.4, tiledversion='1.4.3', name='chapter01_interior',
        tilewidth=32,tileheight=32,spacing=2,margin=1,columns=16,tilecount=len(tiles),image='interior.png',
        imagewidth=atlas.width,imageheight=atlas.height,tiles=[{'id':i,'type':name} for i,name in enumerate(names)])
    (SOURCE/'interior.tsj').write_text(json.dumps(info,indent=2)+'\n',encoding='utf-8')
    print(f'{len(tiles)} unique tiles, {atlas.width} x {atlas.height} atlas')


if __name__ == '__main__':
    main()
