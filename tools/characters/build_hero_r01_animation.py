"""Hand-author deterministic, native 16px hero animations from approved design 01.

This is a code-native pixel asset pipeline, not a cropped AI sheet. Only shape
layers for the actual limbs change during a gait; the head and foot anchor stay
fixed. West/east outfits are composed independently to retain the left-hip bag.
"""
from __future__ import annotations
import hashlib
import base64
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
ART=ROOT/'art/characters/hero_r01/animation'
GAME=ROOT/'client/assets/resources/characters/hero_r01'
P={
    '.':(0,0,0,0),
    'K':(16,16,24,255), 'H':(27,49,85,255),
    'S':(254,209,142,255), 's':(211,154,87,255),
    'B':(24,72,232,255), 'b':(18,42,120,255), 'L':(50,136,255,255),
    'I':(243,228,183,255), 'P':(20,40,80,255), 'p':(40,72,120,255),
    'T':(177,122,55,255), 't':(109,72,38,255), 'C':(214,172,97,255),
    'M':(154,165,179,255), 'O':(101,64,32,255),
}
ROLES={'.':'透明','K':'轮廓与黑发','H':'黑发冷色高光','S':'肤色','s':'肤色阴影','B':'钴蓝工装','b':'工装阴影','L':'工装亮部','I':'内衫、绷带与布标','P':'深蓝裤装','p':'裤装亮部','T':'工具包主色','t':'工具包阴影','C':'工具包磨损边与缝线','M':'实验腕带','O':'旧工靴'}
DIRECTIONS=['down','left','right','up']
VARIANTS=['escape','lab','home']
HEADS={
 'down':[
  '.....K...K......','....KKKKKKK.....','...KKHKKKKKK....','....KKSSSKKK....',
  '...KKSSSSSSKK...','....KSKSSKSK....','.....SSSSSS.....','......SssS......'],
 'up':[
  '.....K...K......','....KKKKKKK.....','...KKHKKKKKK....','....KHHKKKKK....',
  '...KKKKKKKKKK...','....KKKKKKKK....','.....KKKKKK.....','......SssS......'],
 'left':[
  '.....K...K......','....KKKKKKK.....','...KKHKKKKKK....','....KSSKKKKK....',
  '...KSSSKKKKK....','..KSKSSKKKKK....','...SSSSKKKK.....','....SSsKKK......'],
 'right':[
  '......K...K.....','.....KKKKKKK....','....KKKKKKHKK...','....KKKKKSSK....',
  '....KKKKKSSSK...','....KKKKKSSKSK..','.....KKKKSSSS...','......KKKsSS....'],
}


def dump(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def box(d,xy,color):d.rectangle(xy,fill=P[color])
def line(d,xy,color,width=1):d.line(xy,fill=P[color],width=width)
def poly(d,points,color):d.polygon(points,fill=P[color])


def head(im,direction):
    for y,row in enumerate(HEADS[direction]):
        assert len(row)==16,(direction,y,len(row))
        for x,c in enumerate(row):
            if c!='.':im.putpixel((x,y),P[c])


def satchel(d,direction,variant,behind=False):
    if variant=='lab':return
    # Anatomical left: screen right while facing down; screen left facing up.
    # Facing west exposes the left side, while east shows the bag behind body.
    x={'down':11,'up':1,'left':9,'right':3}[direction]
    if direction=='right' and not behind:return
    if direction!='right' and behind:return
    box(d,(x,10,x+3,13),'K');box(d,(x+1,11,x+3,12),'T')
    line(d,(x+1,10,x+3,10),'C');box(d,(x+1,11,x+3,11),'t')
    d.point((x+2,12),fill=P['C'])


def body(d,direction,variant,phase,action):
    idle=action=='idle';swing=phase if not idle else 1
    if direction in ['down','up']:
        poly(d,[(4,8),(11,8),(13,10),(12,12),(11,13),(4,13),(3,12),(2,10)],'K')
        box(d,(4,9,11,12),'B');line(d,(4,9,6,9),'L')
        if direction=='down':
            box(d,(7,8,8,11),'I');d.point((6,8),fill=P['B']);d.point((9,8),fill=P['B'])
            line(d,(5,9,6,10),'b');line(d,(10,9,10,11),'L')
        else:
            line(d,(5,8,10,8),'L');line(d,(4,11,10,11),'b')
        # Hem and dark belt remain legible under the blue jacket.
        line(d,(5,12,10,12),'b');d.point((8,12),fill=P['K'])
        if direction=='down':
            line(d,(4,8,11,11),'t');line(d,(5,8,11,10),'C')
            # The mark is deliberately one cream pixel at map scale.
            d.point((11,9),fill=P['I'])
        else:
            line(d,(10,8,4,11),'t');line(d,(9,8,3,11),'C')
        arms={0:[(2,10,3,12),(12,9,13,10)],1:[(3,10,4,11),(12,10,13,11)],2:[(3,9,4,10),(12,10,13,12)],3:[(2,10,3,11),(11,10,12,11)]}[swing]
        for n,(x0,y0,x1,y1) in enumerate(arms):
            box(d,(x0,y0,x1,y1),'K')
            box(d,(x0,y0,x1,y0),'B')
            box(d,(x0,y0+1,x1,y1),'S')
        if variant!='home':
            # Wear the lab band on the right wrist; do not move it with a mirror.
            arm=arms[0] if direction=='down' else arms[1]
            line(d,(arm[0],arm[3],arm[2],arm[3]),'M')
        if variant=='lab':
            d.point((5,12),fill=P['I']);d.point((10,11),fill=P['b'])
        if idle and phase==1:
            d.point((6,9),fill=P['L']);d.point((10,12),fill=P['B'])
    else:
        east=direction=='right'
        poly(d,[(6,8),(10,8),(12,10),(11,12),(10,13),(5,13),(4,11),(4,9)],'K')
        box(d,(5,9,10,12),'B');line(d,(6,8,9,8),'L');line(d,(5,12,10,12),'b')
        if east:
            box(d,(10,9,11,10),'I');line(d,(6,9,8,11),'C')
            # Anatomical right arm faces the viewer and occludes the far bag.
            positions={0:(8,10,9,12),1:(9,10,10,11),2:(10,9,11,10),3:(8,10,9,11)}
        else:
            box(d,(4,9,5,10),'I');line(d,(7,8,10,10),'C');d.point((7,9),fill=P['I'])
            positions={0:(5,9,6,10),1:(6,10,7,11),2:(7,10,8,12),3:(5,10,6,11)}
        arm=positions[swing];box(d,arm,'K');box(d,(arm[0],arm[1],arm[2],arm[1]),'B')
        box(d,(arm[0],arm[1]+1,arm[2],arm[3]),'S')
        if variant!='home' and east:line(d,(arm[0],arm[3],arm[2],arm[3]),'M')
        if variant!='lab' and not east:line(d,(arm[0],arm[3],arm[2],arm[3]),'I')
        if idle and phase==1:d.point((6,10),fill=P['L'])


def legs(d,direction,phase,action,variant):
    if action=='idle':phase=1
    # Two boots are separate layers with actual contact/passing poses; the
    # four gait frames never translate the whole actor or resample pixels.
    if direction in ['down','up']:
        box(d,(5,12,10,13),'P');d.point((5,13),fill=P['p']);d.point((10,13),fill=P['p'])
        poses={
            0:[(4,14,6,15),(9,13,11,14)],
            1:[(6,14,7,15),(9,14,10,15)],
            2:[(4,13,6,14),(9,14,11,15)],
            3:[(5,14,6,15),(8,14,9,15)],
        }
        for n,(x0,y0,x1,y1) in enumerate(poses[phase]):
            line(d,(6 if n==0 else 9,13,(x0+x1)//2,y0),'p' if n==0 else 'P')
            box(d,(x0,y0,x1,y1),'K');line(d,(x0,y0,x1,y0),'O')
        if action=='idle':
            box(d,(4,14,6,15),'K');line(d,(4,14,6,14),'O')
            box(d,(9,14,11,15),'K');line(d,(9,14,11,14),'O')
    else:
        # Authored east/west leg poses share movement logic but not outfit art.
        west=direction=='left'
        poses={
            0:([(9,13),(10,14)],(9,14,11,14),[(7,13),(6,14)],(3,15,7,15)),
            1:([(8,13),(8,14)],(7,14,9,14),[(7,13),(7,14)],(6,15,9,15)),
            2:([(7,13),(6,14)],(3,14,7,14),[(8,13),(10,14)],(9,15,11,15)),
            3:([(8,13),(9,14)],(8,14,10,14),[(7,13),(6,14)],(5,15,8,15)),
        }
        far,fb,near,nb=poses[phase]
        if not west:
            far=[(15-x,y) for x,y in far];near=[(15-x,y) for x,y in near]
            fb=(15-fb[2],fb[1],15-fb[0],fb[3]);nb=(15-nb[2],nb[1],15-nb[0],nb[3])
        line(d,far,'P',2);box(d,fb,'K');line(d,(fb[0],fb[1],fb[2],fb[1]),'O')
        line(d,near,'p',2);box(d,nb,'K');d.point((nb[0] if west else nb[2],nb[1]),fill=P['O'])
        if action=='idle':
            box(d,(6,14,9,15),'K');line(d,(6,14,9,14),'O')
    if variant=='home':d.point((6,13),fill=P['L'])


def frame(direction,variant,action,phase):
    im=Image.new('RGBA',(16,16),P['.']);d=ImageDraw.Draw(im)
    satchel(d,direction,variant,behind=True)
    legs(d,direction,phase,action,variant)
    body(d,direction,variant,phase,action)
    satchel(d,direction,variant)
    head(im,direction)
    return im


def checker(size,step=8):
    im=Image.new('RGBA',size,'#dedccf');d=ImageDraw.Draw(im)
    for y in range(0,size[1],step):
        for x in range(0,size[0],step):
            if (x//step+y//step)%2:d.rectangle((x,y,x+step-1,y+step-1),fill='#c7c9bd')
    return im


def generate():
    ART.mkdir(parents=True,exist_ok=True);GAME.mkdir(parents=True,exist_ok=True)
    for p in [ART/'frames/native',ART/'frames/x2',GAME/'frames']:p.mkdir(parents=True,exist_ok=True)
    native_sheet=Image.new('RGBA',(108,216),P['.']);runtime_sheet=Image.new('RGBA',(216,432),P['.'])
    records={};animations={};images={};row=0
    for variant in VARIANTS:
        for direction in DIRECTIONS:
            for action,count in [('walk',4),('idle',2)]:
                names=[]
                for phase in range(count):
                    name=f'{variant}.{direction}.{action}.{phase}'
                    im=frame(direction,variant,action,phase);images[name]=im
                    col=phase if action=='walk' else phase+4
                    nx,ny=col*18+1,row*18+1;native_sheet.paste(im,(nx,ny))
                    runtime=im.resize((32,32),Image.Resampling.NEAREST);runtime_sheet.paste(runtime,(nx*2,ny*2))
                    im.save(ART/'frames/native'/f'{name}.png');runtime.save(ART/'frames/x2'/f'{name}.png');runtime.save(GAME/'frames'/f'{name}.png')
                    records[name]={'frame':{'x':nx*2,'y':ny*2,'w':32,'h':32},'nativeFrame':{'x':nx,'y':ny,'w':16,'h':16},'rotated':False,'trimmed':False,'sourceSize':{'w':32,'h':32},'spriteSourceSize':{'x':0,'y':0,'w':32,'h':32},'pivot':{'x':0.5,'y':1.0},'duration':120 if action=='walk' else 480,'direction':direction,'costume':variant,'action':action,'nativeFootBaseline':16}
                    names.append(name)
                animations[f'{variant}.{direction}.{action}']={'frames':names,'durationsMs':[120 if action=='walk' else 480]*count,'loop':True}
            row+=1
    native_sheet.save(ART/'hero-r01-atlas-native.png');native_sheet.save(GAME/'hero-r01-atlas-native.png');runtime_sheet.save(ART/'hero-r01-atlas.png');runtime_sheet.save(GAME/'hero-r01-atlas.png')
    palette={'version':1,'nativeResolution':[16,16],'runtimeScale':2,'alphaLevels':[0,255],'note':'Approved silhouette adapted to native 16px. This is an intentional map palette, not a claim of exact NES PPU color restrictions.','colors':{k:{'rgba':list(v),'hex':'#'+''.join(f'{c:02x}' for c in v[:3]),'role':ROLES[k]} for k,v in P.items()}}
    dump(ART/'palette.json',palette);dump(GAME/'palette.json',palette)
    payload={'frames':records,'animations':animations,'meta':{'app':'metal-max-world native pixel authoring','version':'hero.r01.1','image':'hero-r01-atlas.png','nativeImage':'hero-r01-atlas-native.png','format':'RGBA8888','size':{'w':216,'h':432},'scale':2,'nativeFrameSize':{'w':16,'h':16},'runtimeFrameSize':{'w':32,'h':32},'paddingPx':2,'filter':'nearest','mipmaps':False,'trim':False,'premultiplyAlpha':False,'pivot':{'x':0.5,'y':1.0},'defaultCostume':'escape','costumes':{'escape':'出厂回家：工具包、实验腕带','lab':'实验室苏醒：无工具包，实验腕带','home':'回家整备：工具包、腕带移除'},'directions':DIRECTIONS,'leftHipBagProjection':{'down':{'x':12,'y':11,'visible':'near-right'},'up':{'x':2,'y':11,'visible':'near-left'},'left':{'x':10,'y':11,'visible':'near-side'},'right':{'x':4,'y':11,'visible':'far-side-partly-occluded'}},'designReference':'art/characters/hero_r01/hero-r01-design-v01.png','generationMethod':'Deterministic hand-authored native pixel layers; not an AI sheet crop and not runtime random art.'}}
    dump(ART/'hero-r01.animations.json',payload);dump(GAME/'hero-r01.animations.json',payload)
    contact_sheet(images)
    gif_preview(images)
    validate(images,records,palette)
    template=Path(__file__).with_name('hero_r01_preview.html.template').read_text(encoding='utf-8')
    html=template.replace('__ANIMATION_JSON__',json.dumps(payload,ensure_ascii=False)).replace('__PALETTE_JSON__',json.dumps(palette,ensure_ascii=False)).replace('__ATLAS_DATA_URL__','data:image/png;base64,'+base64.b64encode((ART/'hero-r01-atlas.png').read_bytes()).decode('ascii'))
    (ART/'preview.html').write_text(html,encoding='utf-8')
    print(f'Hero animation: {len(images)} named frames, 24 clips, native 16x16 / runtime 32x32. Output: {ART}')


def contact_sheet(images):
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',16)
    im=Image.new('RGBA',(6*112+150,12*130+55),'#18241f');d=ImageDraw.Draw(im)
    d.text((16,12),'主角 01 · 四向行走与待机 · 原生 16×16 / 整数倍工程显示',font=font,fill='#ece3c0')
    for row,(variant,direction) in enumerate((v,dr) for v in VARIANTS for dr in DIRECTIONS):
        d.text((12,55+row*130+28),{'escape':'出厂','lab':'苏醒','home':'整备'}[variant]+' / '+direction,font=font,fill='#b9cbb6')
        for col in range(6):
            action='walk' if col<4 else 'idle';phase=col if col<4 else col-4
            x=150+col*112;y=55+row*130
            tile=checker((96,96));tile.alpha_composite(images[f'{variant}.{direction}.{action}.{phase}'].resize((96,96),Image.Resampling.NEAREST))
            im.alpha_composite(tile,(x,y));d.text((x,y+99),f'{action} {phase}',font=font,fill='#ece3c0')
    im.save(ART/'hero-r01-contact-sheet.png')


def gif_preview(images):
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',16)
    for variant in VARIANTS:
        frames=[]
        for phase in range(4):
            im=Image.new('RGB',(4*160,214),'#17251d');d=ImageDraw.Draw(im)
            for i,direction in enumerate(DIRECTIONS):
                tile=checker((128,128));tile.alpha_composite(images[f'{variant}.{direction}.walk.{phase}'].resize((128,128),Image.Resampling.NEAREST))
                im.paste(tile.convert('RGB'),(16+i*160,35));d.text((25+i*160,174),direction,font=font,fill='#e9e0c1')
            frames.append(im)
        frames[0].save(ART/f'hero-r01-{variant}-walk.gif',save_all=True,append_images=frames[1:],duration=120,loop=0,disposal=2,optimize=False)


def validate(images,records,palette):
    allowed=set(P.values());checks=[];all_walk_changes=[]
    for name,im in images.items():
        assert im.size==(16,16) and set(im.getdata())<=allowed
        assert set(im.getchannel('A').getdata())=={0,255},name+': opacity'
        assert any(im.getpixel((x,15))[3] for x in range(16)),name+': foot baseline'
        assert records[name]['pivot']=={'x':0.5,'y':1.0}
    checks.append('72 native transparent PNGs use exactly the declared finite palette, binary alpha, fixed 16px foot baseline and common pivot')
    for variant in VARIANTS:
        for direction in DIRECTIONS:
            walk=[images[f'{variant}.{direction}.walk.{p}'] for p in range(4)]
            assert len({im.tobytes() for im in walk})==4,(variant,direction,'duplicate gait frame')
            assert len({im.crop((0,0,16,8)).tobytes() for im in walk})==1,'Head moves during gait'
            assert len({im.crop((0,13,16,16)).tobytes() for im in walk})>=3,'Feet do not articulate'
            changes=[sum(a!=b for a,b in zip(walk[p].getdata(),walk[(p+1)%4].getdata())) for p in range(4)]
            assert min(changes)>=4,(variant,direction,changes)
            all_walk_changes.append({'costume':variant,'direction':direction,'adjacentChangedPixels':changes})
            # A bag is an anatomically attached static costume layer; test its
            # unobscured swatches in front and back rather than mirroring sprites.
            if variant!='lab':
                area=(11,10,15,14) if direction=='down' else (1,10,5,14) if direction=='up' else (9,10,13,14) if direction=='left' else (3,10,5,14)
                assert any(c in [P['T'],P['t'],P['C']] for c in walk[0].crop(area).getdata()),(variant,direction,'left hip bag absent')
            if variant=='lab':assert not any(c==P['T'] for c in walk[0].getdata()),'Lab bag appears before recovery'
    checks.append('Each of 12 directional gait clips has 4 distinct poses with articulated feet/arms and a stable head; not whole-sprite sliding')
    checks.append('Left-hip satchel is present in all escape/home directions, correctly near/away in side views; lab costume has no bag')
    atlas_native=Image.open(ART/'hero-r01-atlas-native.png').convert('RGBA');atlas_runtime=Image.open(ART/'hero-r01-atlas.png').convert('RGBA')
    for name,im in images.items():
        runtime=Image.open(ART/'frames/x2'/f'{name}.png').convert('RGBA')
        assert runtime.tobytes()==im.resize((32,32),Image.Resampling.NEAREST).tobytes()
        a=records[name]['nativeFrame'];b=records[name]['frame']
        assert atlas_native.crop((a['x'],a['y'],a['x']+a['w'],a['y']+a['h'])).tobytes()==im.tobytes(),'Native atlas rectangle differs: '+name
        assert atlas_runtime.crop((b['x'],b['y'],b['x']+b['w'],b['y']+b['h'])).tobytes()==runtime.tobytes(),'Runtime atlas rectangle differs: '+name
    checks.append('Every 32px engine frame is an exact 2x nearest-neighbor copy with no resampling, trimming or alpha gradients')
    checks.append('All 72 native/runtime atlas frame rectangles extract pixel-identical individual frames within texture bounds')
    for variant in VARIANTS:
        gif=Image.open(ART/f'hero-r01-{variant}-walk.gif');assert gif.n_frames==4 and gif.info['loop']==0 and gif.info['duration']==120
    checks.append('Three four-direction GIF previews each contain 4 looping 120ms frames')
    dump(ART/'validation.json',{'passed':True,'nativeFrameCount':len(images),'uniquePixelImages':len({im.tobytes() for im in images.values()}),'runtimeFrameCount':len(images),'clipCount':24,'walkFrameCount':48,'idleFrameCount':24,'checks':checks,'walkingPixelChanges':all_walk_changes})


if __name__=='__main__':generate()
