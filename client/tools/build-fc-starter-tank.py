"""Decode the original FC starter tank snapshot; no generated or repainted poses."""
from pathlib import Path
import base64
import hashlib
import json
import shutil
import uuid
import zipfile
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/region01_design/animations/tank_fc_original'
PREFIX = 'tank-fc-original'


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def tile(data, bank, index):
    raw = data['chrBanks'][str(bank)][index * 16:index * 16 + 16]
    result = Image.new('L', (8, 8))
    result.putdata([((raw[y] >> (7 - x)) & 1) | (((raw[y + 8] >> (7 - x)) & 1) << 1)
                    for y in range(8) for x in range(8)])
    return result


def colored(data, indices, palette):
    colors = [(0, 0, 0, 0)] + [tuple(data['palette'][c]) + (255,) for c in palette]
    result = Image.new('RGBA', indices.size)
    result.putdata([colors[c] for c in indices.getdata()])
    return result


def map_pose(data, record):
    pieces = [tile(data, 4 + index // 64, index % 64) for index in record['tiles']]
    pieces = [ImageOps.mirror(p) if record['tileFlipMask'] & (1 << i) else p for i, p in enumerate(pieces)]
    attr = record['attribute']
    if attr & 128:
        pieces = [ImageOps.flip(pieces[i]) for i in [2, 3, 0, 1]]
    if attr & 64:
        pieces = [ImageOps.mirror(pieces[i]) for i in [1, 0, 3, 2]]
    result = Image.new('RGBA', (16, 16))
    for i, piece in enumerate(pieces):
        palette = (attr & 3) if i // 2 else ((attr >> 2) & 3)
        if attr & 128:
            palette = ((attr >> 2) & 3) if i // 2 else (attr & 3)
        result.alpha_composite(colored(data, piece, data['spritePalettes'][palette]), (i % 2 * 8, i // 2 * 8))
    return result


def battle_pose(data):
    model = data['battleModel']
    result = Image.new('RGBA', (model['width'] * 8, model['height'] * 8))
    for i, index in enumerate(model['tiles']):
        if index:
            result.alpha_composite(colored(data, tile(data, 36 + index // 64, index % 64),
                data['battlePalettes'][model['attribute'] & 3]), (i % model['width'] * 8, i // model['width'] * 8))
    # On the original black battlefield, transparent color zero also supplied
    # the tank's dark interior. Retain that black backing inside a one-source-
    # pixel silhouette matte so a detailed ground texture cannot show through
    # the hull. Every nonzero original color pixel remains untouched.
    raw = result.copy()
    matte = Image.new('L', (result.width + 4, result.height + 4))
    matte.paste(result.getchannel('A'), (2, 2))
    matte = matte.filter(ImageFilter.MaxFilter(3))
    outside = matte.copy(); ImageDraw.floodfill(outside, (0, 0), 128)
    matte = outside.point(lambda v: 0 if v == 128 else 255).crop((2, 2, result.width + 2, result.height + 2))
    for y in range(result.height):
        for x in range(result.width):
            if not result.getpixel((x, y))[3] and matte.getpixel((x, y)):
                result.putpixel((x, y), (0, 0, 0, 255))
            if raw.getpixel((x, y))[3]:
                assert result.getpixel((x, y)) == raw.getpixel((x, y))
    return result


def build():
    source = ART / 'source/starter-pixels.json'
    data = json.loads(source.read_text(encoding='utf-8'))
    frames, clips, references = {}, {}, {}
    for heading in ['down', 'left', 'right', 'up']:
        names = []
        for phase, record in enumerate(data['mapFrames'][heading]):
            name = f'{heading}.drive.{phase}'
            original = map_pose(data, record)
            (ART / 'source-poses').mkdir(parents=True, exist_ok=True)
            original.save(ART / f'source-poses/{name}.png')
            frames[name] = original.resize((32, 32), Image.Resampling.NEAREST)
            references[name] = dict(sourceSize=[16, 16], integerScale=2, translation=[0, 0], lookup=record)
            names.append(name)
        clips[f'{heading}.drive'] = dict(frames=names, durationsMs=[100, 100], loop=True)
        clips[f'{heading}.idle'] = dict(frames=[names[0]], durationsMs=[200], loop=True)
    original = battle_pose(data)
    original.save(ART / 'source-poses/battle.left.idle.png')
    for phase, recoil in enumerate([0, 2, 1, 0]):
        name = f'battle.left.fire.{phase}'
        frame = Image.new('RGBA', (96, 64))
        frame.alpha_composite(original.resize((48, 48), Image.Resampling.NEAREST), (24 + recoil, 13))
        frames[name] = frame
        references[name] = dict(sourceSize=[24, 24], integerScale=2, translation=[24 + recoil, 13],
            modelId=0, note='Project recoil translation of the original pose; not a claimed original firing frame.')
    clips['battle.left.idle'] = dict(frames=['battle.left.fire.0'], durationsMs=[440], loop=True)
    clips['battle.left.fire'] = dict(frames=[f'battle.left.fire.{i}' for i in range(4)], durationsMs=[100, 100, 100, 140], loop=False)
    records = {}
    for group, size, rows in [('map', (32, 32), 4), ('battle', (96, 64), 1)]:
        selected = {key: value for key, value in frames.items() if key.startswith('battle.') == (group == 'battle')}
        atlas = Image.new('RGBA', ((size[0] + 2) * 4, (size[1] + 2) * rows))
        for i, (name, image) in enumerate(selected.items()):
            x, y = i % 4 * (size[0] + 2) + 1, i // 4 * (size[1] + 2) + 1
            atlas.alpha_composite(image, (x, y))
            for scale, directory in [(1, 'native'), (2, 'x2')]:
                path = ART / f'frames/{directory}/{name}.png'; path.parent.mkdir(parents=True, exist_ok=True)
                image.resize((image.width * scale, image.height * scale), Image.Resampling.NEAREST).save(path)
            records[name] = dict(atlas=f'{PREFIX}-{group}-atlas.png', nativeAtlas=f'{PREFIX}-{group}-atlas-native.png',
                frame=dict(x=x*2, y=y*2, w=size[0]*2, h=size[1]*2), nativeFrame=dict(x=x, y=y, w=size[0], h=size[1]),
                file=f'frames/x2/{name}.png', nativeFile=f'frames/native/{name}.png', trimmed=False, rotated=False,
                pixelSha256=hashlib.sha256(image.tobytes()).hexdigest())
        atlas.save(ART / f'{PREFIX}-{group}-atlas-native.png')
        atlas.resize((atlas.width*2, atlas.height*2), Image.Resampling.NEAREST).save(ART / f'{PREFIX}-{group}-atlas.png')
    metadata = dict(id='tank_r01', version='tank.fc.original.1', equipment='initial_main_cannon_only',
        logicalFootprint=[2, 2], directions=['down', 'left', 'right', 'up'], frames=records, animations=clips,
        meta=dict(tool='original FC pixel extraction', originalArt=data['originalArt'], source=data['source'], commit=data['commit'],
            sourceSnapshot='source/starter-pixels.json', sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),
            battleAlphaProcessing='Retain original black backdrop inside a one-source-pixel silhouette matte; exterior transparent, nonzero source pixels unchanged.',
            mapAnimationMode='source-frames', filter='nearest', mipmaps=False, alphaLevels=[0,255], runtimeScale=2,
            battleContact=dict(x=36, y=60, w=32, nativeWidth=96, nativeHeight=64), battleMuzzle=dict(x=24,y=29),
            sourcePoses=references, scope='Original map directions and two source movement phases; original battle model 0 with project recoil offsets.'))
    write(ART / f'{PREFIX}.animations.json', metadata)
    return metadata, frames


def preview(metadata, frames):
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
    small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 16)
    board = Image.new('RGBA', (880, 520), '#21362b'); draw = ImageDraw.Draw(board)
    draw.text((24, 16), 'FC 原版初始坦克 · 原始像素与色板', font=font, fill='#f1e2b5')
    for i, (heading, label) in enumerate(zip(metadata['directions'], ['朝下', '朝左', '朝右', '朝上'])):
        board.alpha_composite(frames[f'{heading}.drive.0'].resize((128,128),Image.Resampling.NEAREST), (30+i*210,65))
        draw.text((70+i*210,200),label,font=small,fill='#f1e2b5')
    battle = Image.open(ART / 'source-poses/battle.left.idle.png').convert('RGBA')
    board.alpha_composite(battle.resize((192,192),Image.Resampling.NEAREST), (330,275))
    draw.text((255,480),'原版战斗图 · 只做整数倍最近邻放大',font=small,fill='#f1e2b5')
    board.save(ART / f'{PREFIX}-review.png')
    gifs = []
    for phase in range(2):
        canvas=Image.new('RGBA',(640,160),'#21362b')
        for i, heading in enumerate(metadata['directions']):
            canvas.alpha_composite(frames[f'{heading}.drive.{phase}'].resize((128,128),Image.Resampling.NEAREST),(i*160+16,16-4*phase))
        gifs.append(canvas.convert('RGB'))
    gifs[0].save(ART/f'{PREFIX}-drive.gif',save_all=True,append_images=gifs[1:],duration=200,loop=0)
    data=dict(metadata,images={p.name:'data:image/png;base64,'+base64.b64encode(p.read_bytes()).decode()for p in ART.glob('*-atlas.png')})
    options=''.join(f'<option value="{name}">{name}</option>'for name in metadata['animations'])
    page='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>FC 原版初始坦克</title>
<style>body{background:#21362b;color:#f1e2b5;font:16px/1.8 sans-serif;padding:24px}canvas{image-rendering:pixelated;background:repeating-conic-gradient(#768175 0 25%,#a9b2a3 0 50%) 0/16px 16px;max-width:100%}button,select{font:inherit;margin:6px;padding:6px}</style>
<h1>FC 原版初始坦克</h1><p>直接提取原版像素和色板。地图使用原版两帧切换，战斗后坐为原图整体位移。</p>
<select id="clip">__OPTIONS__</select><button id="play">暂停</button><button id="step">单步</button><button id="restart">重播</button>
<select id="zoom"><option value="1">工程 1×</option><option value="2" selected>工程 2×</option><option value="3">工程 3×</option></select>
<canvas id="view" width="640" height="400"></canvas><p id="status"></p><script>const d=__DATA__,images={};for(const[k,v]of Object.entries(d.images)){const i=new Image();i.src=v;images[k]=i}const $=id=>document.getElementById(id),ctx=$('view').getContext('2d');let playing=true,clock=0,last=0;
$('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'暂停':'播放'};$('step').onclick=()=>{playing=false;clock+=100};$('restart').onclick=()=>{clock=0};$('clip').onchange=()=>{clock=0};
function draw(t){if(playing)clock+=Math.min(100,t-last)*($('clip').value.endsWith('.drive') ? 0.5 : 1);last=t;const c=d.animations[$('clip').value],total=c.durationsMs.reduce((a,b)=>a+b,0);let ms=c.loop?clock%total:Math.min(clock,total-1),index=0;while(index<c.frames.length-1&&ms>=c.durationsMs[index])ms-=c.durationsMs[index++];const f=d.frames[c.frames[index]],r=f.frame,z=Number($('zoom').value),bob=playing&&$('clip').value.endsWith('.drive')&&index%2?-2*z:0;ctx.clearRect(0,0,640,400);ctx.imageSmoothingEnabled=false;const i=images[f.atlas];if(i.complete)ctx.drawImage(i,r.x,r.y,r.w,r.h,Math.floor((640-r.w*z)/2),Math.floor((400-r.h*z)/2)+bob,r.w*z,r.h*z);$('status').textContent=c.frames[index]+' · '+(index+1)+' / '+c.frames.length;requestAnimationFrame(draw)}requestAnimationFrame(draw);</script></html>'''
    (ART/'preview.html').write_text(page.replace('__OPTIONS__',options).replace('__DATA__',json.dumps(data,ensure_ascii=False)),encoding='utf-8')


def publish(metadata):
    target=ROOT/'client/assets/resources/vehicles/tank_fc_original';target.mkdir(parents=True,exist_ok=True)
    template=ROOT/'client/assets/resources/gameplay/v1/tank-map-atlas.png.meta'
    for src in ART.rglob('*'):
        rel=src.relative_to(ART)
        if not src.is_file()or not('frames'in rel.parts or '-atlas'in src.name or src.name.endswith('.animations.json')):continue
        dest=target/rel;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dest)
        meta=dest.with_name(dest.name+'.meta')
        if meta.exists():continue
        identity=str(uuid.uuid5(uuid.NAMESPACE_URL,'metal-max-world/'+dest.relative_to(ROOT).as_posix()))
        if src.suffix=='.png':
            m=json.loads(template.read_text());m=json.loads(json.dumps(m).replace(m['uuid'],identity));w,h=Image.open(src).size
            for sub in m['subMetas'].values():
                sub['displayName']=src.stem
                if sub['importer']=='sprite-frame':
                    sub['userData'].update(width=w,height=h,rawWidth=w,rawHeight=h,trimX=0,trimY=0,offsetX=0,offsetY=0,trimType='none',packable=False);sub['userData'].pop('vertices',None)
        else:m=dict(ver='1.0.0',importer='json',imported=True,uuid=identity,files=['.json'],subMetas={},userData={})
        write(meta,m)
    with zipfile.ZipFile(ROOT/'exports/tank-fc-original.zip','w',zipfile.ZIP_DEFLATED)as z:
        for folder in ['frames','source-poses']:
            for p in sorted((ART/folder).rglob('*')):
                if p.is_file():z.write(p,Path('tank_fc_original')/p.relative_to(ART))
        for p in list(ART.glob('*'))+list((ART/'source').glob('*')):
            if p.is_file()and(p.parent==ART or p.name in ['starter-pixels.json','MetalMaxRe-LICENSE.txt']):z.write(p,Path('tank_fc_original')/p.relative_to(ART))


if __name__=='__main__':
    metadata,frames=build();preview(metadata,frames)
    for name,image in frames.items():
        assert set(image.getchannel('A').getdata())<={0,255}
        ref=metadata['meta']['sourcePoses'][name]
        original=Image.open(ART/('source-poses/battle.left.idle.png'if name.startswith('battle.')else f'source-poses/{name}.png')).convert('RGBA')
        expected=Image.new('RGBA',image.size);expected.alpha_composite(original.resize((original.width*2,original.height*2),Image.Resampling.NEAREST),tuple(ref['translation']))
        assert expected.tobytes()==image.tobytes(),name
    write(ART/'validation.json',dict(passed=True,originalPixelChecks=len(frames),animations=len(metadata['animations']),sourceSha256=metadata['meta']['sourceSha256'],noRepaint=True,cocosSceneVerified=False))
    publish(metadata)
    print('Original FC tank exported: 8 map source phases, 4 translated battle poses, 10 clips; pixel identity verified.')
