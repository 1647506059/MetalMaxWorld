"""Rebuild the approved-identity imagegen hero into transparent native animation assets.

Source artwork is preserved. Processing only extracts components, normalizes cell
scale/foot anchor, applies a finite shared palette, and packs actual drawn poses.
"""
from pathlib import Path
from collections import deque
import json,hashlib,base64
from PIL import Image,ImageDraw,ImageFont

OUT=Path(__file__).resolve().parent
RIGHT_ARM_SOURCE = OUT / 'source' / 'right-walk-arm-swing-imagegen.png'
DIRS=['down','left','right','up']
COLORS=[(12,12,18),(22,32,64),(32,60,120),(10,34,100),(12,55,160),(18,72,220),(24,100,250),(55,140,255),(10,25,60),(20,45,88),(30,65,112),(55,90,145),(74,110,165),(255,216,169),(238,181,119),(193,126,75),(239,225,184),(255,244,214),(196,181,138),(84,47,21),(116,70,25),(151,95,36),(183,126,53),(213,164,81),(161,169,177),(207,211,216),(246,244,224),(92,105,118)]

def dump(name,value):
    (OUT/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def extract(im):
    im=im.convert('RGBA');a=im.getchannel('A');points={(x,y) for y in range(im.height) for x in range(im.width) if a.getpixel((x,y))>=200};components=[]
    while points:
        start=points.pop();group={start};q=deque([start])
        while q:
            x,y=q.popleft()
            for p in [(x-1,y),(x+1,y),(x,y-1),(x,y+1)]:
                if p in points:points.remove(p);group.add(p);q.append(p)
        components.append(group)
    main=max(components,key=len);xs=[p[0] for p in main];ys=[p[1] for p in main];box=(min(xs),min(ys),max(xs)+1,max(ys)+1)
    keep=set(main)
    for group in components:
        if len(group)>=5 and all(box[0]-4<=x<box[2]+4 and box[1]-4<=y<box[3]+4 for x,y in group):keep.update(group)
    clean=Image.new('RGBA',im.size)
    for x,y in keep:clean.putpixel((x,y),im.getpixel((x,y))[:3]+(255,))
    return clean.crop(clean.getbbox())

def normalize(im):
    h=29;w=round(im.width*h/im.height);tiny=im.resize((w,h),Image.Resampling.NEAREST);rgba=Image.new('RGBA',tiny.size)
    for y in range(h):
        for x in range(w):
            p=tiny.getpixel((x,y))
            if p[3]:rgba.putpixel((x,y),min(COLORS,key=lambda c:sum((c[i]-p[i])**2 for i in range(3)))+(255,))
    frame=Image.new('RGBA',(32,32));frame.alpha_composite(rgba,((32-w)//2,32-h));return frame

def right_walk_arm(frame, sheet, phase):
    width, height = sheet.width // 2, sheet.height // 2
    x, y = (phase % 2) * width, (phase // 2) * height
    pose = normalize(extract(sheet.crop((x, y, x + width, y + height))))
    # Take the sleeve, hand and adjacent torso so the head and planted boots stay registered.
    frame.paste(pose.crop((0, 13, 32, 24)), (0, 13))

def hand_center_x(frame):
    skin = set(COLORS[13:19])
    hand = [x for y in range(16, 24) for x in range(32)
            if frame.getpixel((x, y))[:3] in skin and frame.getpixel((x, y))[3] == 255]
    return round(sum(hand) / len(hand), 2)

def checker(size,step=16):
    im=Image.new('RGBA',size,'#ddd9cb');d=ImageDraw.Draw(im)
    for y in range(0,size[1],step):
        for x in range(0,size[0],step):
            if (x//step+y//step)%2:d.rectangle((x,y,x+step-1,y+step-1),fill='#c5c8bc')
    return im

def build():
    for name in ['frames/native','frames/x2','gifs']:(OUT/name).mkdir(parents=True,exist_ok=True)
    source=Image.open(OUT/'source/hero-animation-sheet-imagegen-v02.png').convert('RGBA');repair=Image.open(OUT/'source/west-passing-repair-imagegen.png').convert('RGBA')
    arm_sheet=Image.open(RIGHT_ARM_SOURCE).convert('RGBA')
    frames={};records={};animations={};native=Image.new('RGBA',(204,136));runtime=Image.new('RGBA',(408,272))
    for row,direction in enumerate(DIRS):
        for col in range(6):
            art=repair if (row,col)==(1,3) else source.crop((col*256,row*256,(col+1)*256,(row+1)*256))
            im=normalize(extract(art));action='walk' if col<4 else 'idle';phase=col if col<4 else col-4;name=f'escape.{direction}.{action}.{phase}'
            if direction == 'right' and action == 'walk':
                right_walk_arm(im, arm_sheet, phase)
            frames[name]=im
            nx,ny=col*34+1,row*34+1;native.paste(im,(nx,ny));big=im.resize((64,64),Image.Resampling.NEAREST);runtime.paste(big,(nx*2,ny*2));nf=f'frames/native/{name}.png';rf=f'frames/x2/{name}.png';im.save(OUT/nf);big.save(OUT/rf)
            records[name]={'frame':{'x':nx*2,'y':ny*2,'w':64,'h':64},'nativeFrame':{'x':nx,'y':ny,'w':32,'h':32},'filename':rf,'nativeFilename':nf,'sourceSize':{'w':64,'h':64},'spriteSourceSize':{'x':0,'y':0,'w':64,'h':64},'pivot':{'x':.5,'y':1},'duration':120 if action=='walk' else 480,'trimmed':False,'rotated':False,'action':action,'direction':direction,'costume':'escape'}
        for action,count,ms in [('walk',4,120),('idle',2,480)]:animations[f'escape.{direction}.{action}']={'frames':[f'escape.{direction}.{action}.{p}' for p in range(count)],'durationsMs':[ms]*count,'loop':True}
    native.save(OUT/'hero-r01-atlas-native.png');runtime.save(OUT/'hero-r01-atlas.png')
    payload={'frames':records,'animations':animations,'meta':{'version':'hero.r01.animation.v02','image':'hero-r01-atlas.png','nativeImage':'hero-r01-atlas-native.png','size':{'w':408,'h':272},'nativeFrameSize':{'w':32,'h':32},'runtimeFrameSize':{'w':64,'h':64},'scale':2,'paddingPx':2,'filter':'nearest','mipmaps':False,'trim':False,'premultiplyAlpha':False,'pivot':{'x':.5,'y':1},'defaultCostume':'escape','directions':DIRS,'logicalOccupancy':[1,1],'designReference':'../hero-r01-design-v01.png','generationMethod':'Approved-reference imagegen articulated sprite sheet plus a separate west-facing passing frame; extracted to a common binary-alpha palette and foot anchor. No whole-sprite sliding or horizontal-mirror direction reuse.','scope':'Escape costume only; laboratory/home variants and combat/boarding actions are not included.','cocosImportStatus':'PNG + JSON available; .anim/editor import not produced or verified.'}}
    dump('hero-r01.animations.json',payload);dump('palette.json',{'nativeResolution':[32,32],'runtimeScale':2,'alphaLevels':[0,255],'colors':[list(c)+[255] for c in COLORS]})
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18);sheet=Image.new('RGBA',(6*144+120,4*164+60),'#17251e');d=ImageDraw.Draw(sheet);d.text((16,15),'主角动画 v02 · 黑发蓝工装 · 32px 原生 / 64px 工程',font=font,fill='#f0dfba')
    for row,direction in enumerate(DIRS):
        d.text((12,100+row*164),direction,font=font,fill='#d9d5be')
        for col in range(6):
            name=f'escape.{direction}.{"walk" if col<4 else "idle"}.{col if col<4 else col-4}';tile=checker((128,128));tile.alpha_composite(frames[name].resize((128,128),Image.Resampling.NEAREST));sheet.alpha_composite(tile,(120+col*144,55+row*164));d.text((120+col*144,185+row*164),f'{"walk" if col<4 else "idle"} {col if col<4 else col-4}',font=font,fill='#d9d5be')
    sheet.save(OUT/'hero-r01-contact-sheet.png')
    for direction in DIRS:
        for action,count,ms in [('walk',4,120),('idle',2,480)]:
            imgs=[]
            for p in range(count):
                tile=checker((256,256));tile.alpha_composite(frames[f'escape.{direction}.{action}.{p}'].resize((256,256),Image.Resampling.NEAREST));imgs.append(tile.convert('RGB'))
            imgs[0].save(OUT/f'gifs/hero-r01-{direction}-{action}.gif',save_all=True,append_images=imgs[1:],duration=ms,loop=0,disposal=2,optimize=False)
    overview=[]
    for phase in range(4):
        im=Image.new('RGB',(4*192,260),'#17251e');dd=ImageDraw.Draw(im)
        for i,direction in enumerate(DIRS):
            tile=checker((160,160));tile.alpha_composite(frames[f'escape.{direction}.walk.{phase}'].resize((160,160),Image.Resampling.NEAREST));im.paste(tile.convert('RGB'),(16+i*192,30));dd.text((i*192+35,205),direction,font=font,fill='#f0dfba')
        overview.append(im)
    overview[0].save(OUT/'hero-r01-four-directions-walk.gif',save_all=True,append_images=overview[1:],duration=120,loop=0,disposal=2,optimize=False)
    checks=[]
    for direction in DIRS:
        for action,count in [('walk',4),('idle',2)]:
            seq=[frames[f'escape.{direction}.{action}.{p}'] for p in range(count)];assert len({im.tobytes() for im in seq})==count,(direction,action,'duplicate frames');assert all(im.getchannel('A').getbbox()[3]==32 for im in seq)
            checks.append({'clip':direction+'.'+action,'frames':count,'unique':count,'lowerBodyUnique':len({im.crop((0,20,32,32)).tobytes() for im in seq})})
    hand_x = [hand_center_x(frames[f'escape.right.walk.{phase}']) for phase in range(4)]
    assert hand_x[0] - hand_x[2] >= 7 and hand_x[2] < hand_x[1] < hand_x[0] and hand_x[2] < hand_x[3] < hand_x[0], hand_x
    dump('validation.json',{'passed':True,'frameCount':24,'clipCount':8,'nativeSize':[32,32],'runtimeSize':[64,64],'binaryAlpha':all(set(im.getchannel('A').getdata())=={0,255} for im in frames.values()),'footBaseline':32,'rightWalkHandCentersX':hand_x,'clips':checks,'limitations':['Imagegen-derived poses require final human visual review for stylistic micro-jitter.','Only escape costume is rebuilt; no lab/home/combat/boarding clips.','Cocos .anim import not supplied or verified.']})
    encoded=base64.b64encode((OUT/'hero-r01-atlas.png').read_bytes()).decode('ascii')
    html='''<!doctype html><meta charset="utf-8"><title>主角动画 v02</title><style>body{background:#17251e;color:#f0dfba;font:16px sans-serif}canvas{image-rendering:pixelated;border:1px solid #6a785a;background:#b9bdad}button{margin:6px;padding:10px}h1{font-size:24px}</style><h1>主角动画 v02 · 四向行走 / 待机</h1><p>32×32 原生，64×64 工程；工具包固定左髋。仅出厂回家状态。</p><button id="walk">行走</button><button id="idle">待机</button><br><canvas width="768" height="240"></canvas><script>const DATA=__DATA__;const img=new Image();img.src='data:image/png;base64,__ATLAS__';let action='walk';document.getElementById('walk').onclick=()=>action='walk';document.getElementById('idle').onclick=()=>action='idle';const ctx=document.querySelector('canvas').getContext('2d');ctx.imageSmoothingEnabled=false;function draw(t){ctx.clearRect(0,0,768,240);for(let i=0;i<4;i++){const d=['down','left','right','up'][i],clip=DATA.animations['escape.'+d+'.'+action],name=clip.frames[Math.floor(t/(action==='walk'?120:480))%clip.frames.length],r=DATA.frames[name].frame;ctx.drawImage(img,r.x,r.y,r.w,r.h,i*192+24,12,144,144);ctx.fillText(d,i*192+65,192)}requestAnimationFrame(draw)}img.onload=()=>requestAnimationFrame(draw)</script>'''.replace('__DATA__',json.dumps(payload,ensure_ascii=False)).replace('__ATLAS__',encoded)
    (OUT/'preview.html').write_text(html,encoding='utf-8')
    dump('source-manifest.json',{'sourceFiles':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (OUT/'source').glob('*.png')},'approvedReference':'../hero-r01-design-v01.png','sourceArtwork':'built-in imagegen','processing':['alpha >=200 threshold, largest connected character component extraction','fit visible figure to 29px high inside 32px canvas, foot baseline at32','nearest-neighbor downsampling and shared 28-color palette','composite the four right-walk sleeve and hand poses onto the original head and foot anchors','exact 2x nearest-neighbor runtime copies, untrimmed frame atlas packing']})
    print(f'Built {len(frames)} frames / 8 clips / 9 GIFs: {OUT}')

if __name__=='__main__':build()
