"""Extract imagegen v03 source poses, build pixel atlases, preview and client copies.

No poses are painted by this exporter. Run from any working directory.
"""
from pathlib import Path
from collections import Counter
import base64
import hashlib
import json
import shutil
import uuid
import zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/region01_design/animations/tank_r01_v03'
FONT = 'C:/Windows/Fonts/msyh.ttc'

def read(p):
    return json.loads(p.read_text(encoding='utf-8'))


def write(p, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)


def runs(values):
    result = []
    for value in values:
        if not result or value > result[-1][1] + 1:
            result.append([value, value])
        else:
            result[-1][1] = value
    return result


def bounds(image, min_row=25, min_column=12):
    a = image.getchannel('A')
    p = a.load()
    rows = runs([y for y in range(image.height)
                 if sum(p[x, y] > 192 for x in range(image.width)) > min_row])
    result = []
    for top, bottom in rows:
        if bottom - top < 30:
            continue
        columns = runs([x for x in range(image.width)
                        if sum(p[x, y] > 192 for y in range(top, bottom + 1)) > min_column])
        columns = [(l, r) for l, r in columns if r - l > 30]
        result.append([(max(0, l - 3), max(0, top - 3), min(image.width, r + 4),
                        min(image.height, bottom + 4)) for l, r in columns])
    return result


def extract(source, rects, size, occupied, align_right=False, centered=False):
    # A shared scale across an animation; alpha threshold is production cutout,
    # no geometry or poses are drawn or synthesized by the export script.
    crops = []
    for rect in rects:
        im = source.crop(rect)
        alpha = im.getchannel('A').point(lambda value: 255 if value > 192 else 0)
        im.putalpha(alpha)
        box = alpha.getbbox()
        assert box
        crops.append(im.crop(box))
    scale = min(occupied[0] / max(im.width for im in crops),
                occupied[1] / max(im.height for im in crops))
    frames = []
    for im in crops:
        w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
        out = Image.new('RGBA', size)
        x = size[0] - 3 - w if align_right else (size[0] - w) // 2
        y = (size[1] - h) // 2 if centered else size[1] - 3 - h
        out.alpha_composite(im.resize((w, h), Image.Resampling.NEAREST), (x, y))
        frames.append(out)
    return frames


def build_tank():
    source = Image.open(ART / 'source-sheets/tank-directions.png').convert('RGBA')
    rows = bounds(source)
    assert len(rows) == 4 and all(len(row) == 4 for row in rows), rows
    frames, clips, rect_records = {}, {}, {}
    # Overhead headings share one scale and canvas center. A contact baseline
    # is only meaningful for the separate side-view battle sprites.
    map_images = extract(source, [rect for row in rows for rect in row],
                         (32, 32), (28, 28), centered=True)
    for row_index, (direction, rects) in enumerate(zip(['down', 'left', 'right', 'up'], rows)):
        extracted = map_images[row_index * 4:(row_index + 1) * 4]
        names = []
        for i, image in enumerate(extracted):
            key = f'{direction}.drive.{i}'
            frames[key] = image
            rect_records[key] = list(rects[i])
            names.append(key)
        clips[f'{direction}.drive'] = dict(frames=names, durationsMs=[100] * 4, loop=True)
        clips[f'{direction}.idle'] = dict(frames=[names[0]], durationsMs=[440], loop=True)
    battle_source = Image.open(ART / 'source-sheets/tank-battle.png').convert('RGBA')
    battle_rows = bounds(battle_source, min_row=25, min_column=12)
    assert len(battle_rows) == 1 and len(battle_rows[0]) == 4, battle_rows
    battle = extract(battle_source, battle_rows[0], (96, 64), (88, 49), align_right=True)
    battle_frames = {}
    for i, image in enumerate(battle):
        key = f'battle.left.fire.{i}'
        battle_frames[key] = image
        rect_records[key] = list(battle_rows[0][i])
    clips['battle.left.idle'] = dict(frames=['battle.left.fire.0'], durationsMs=[440], loop=True)
    clips['battle.left.fire'] = dict(frames=list(battle_frames), durationsMs=[100, 100, 100, 140], loop=False)
    records = {}
    for prefix, images, cell, cols in [('map', frames, (32, 32), 4),
                                       ('battle', battle_frames, (96, 64), 4)]:
        native = Image.new('RGBA', ((cell[0] + 2) * cols,
                                   (cell[1] + 2) * ((len(images) + cols - 1) // cols)))
        for i, (key, image) in enumerate(images.items()):
            x, y = (i % cols) * (cell[0] + 2) + 1, (i // cols) * (cell[1] + 2) + 1
            native.alpha_composite(image, (x, y))
            p = ART / 'frames/native' / (key + '.png')
            p.parent.mkdir(parents=True, exist_ok=True)
            image.save(p)
            runtime = image.resize((image.width * 2, image.height * 2), Image.Resampling.NEAREST)
            p2 = ART / 'frames/x2' / p.name
            p2.parent.mkdir(parents=True, exist_ok=True)
            runtime.save(p2)
            records[key] = dict(atlas=f'tank-r01-v03-{prefix}-atlas.png',
                nativeAtlas=f'tank-r01-v03-{prefix}-atlas-native.png',
                frame=dict(x=x * 2, y=y * 2, w=cell[0] * 2, h=cell[1] * 2),
                nativeFrame=dict(x=x, y=y, w=cell[0], h=cell[1]),
                file=f'frames/x2/{key}.png', nativeFile=f'frames/native/{key}.png',
                pivotTopLeft=dict(x=0.5, y=0.85 if prefix == 'map' else 0.95),
                trimmed=False, rotated=False)
        native.save(ART / f'tank-r01-v03-{prefix}-atlas-native.png')
        native.resize((native.width * 2, native.height * 2), Image.Resampling.NEAREST).save(
            ART / f'tank-r01-v03-{prefix}-atlas.png')
    metadata = dict(id='tank_r01', version='tank.r01.fc-tracks.3.overhead.1',
        equipment='initial_main_cannon_only', directions=['down', 'left', 'right', 'up'],
        logicalFootprint=[2, 2], frames=records, animations=clips,
        meta=dict(designReference='art/region01_design/references/fc-tank-forms-reference.png',
                  styleReference='art/characters/hero_r01/animation_v02/hero-r01-atlas-native.png',
                  tool='built-in image_gen', filter='nearest', mipmaps=False,
                  mapProjection='orthographic-top-down', battleProjection='side-view',
                  alphaLevels=[0, 255], runtimeScale=2, sourceRects=rect_records,
                  processing='Extract generated poses; map uses one scale for all sixteen overhead frames and centered canvases; battle retains fixed contact baseline; nearest native sampling and alpha threshold 192. Generated tread phases; no scripted pose painting.',
                  scope='Initial equipment only; four-direction idle/drive and left battle idle/main-gun recoil. No autocannon upgrade, muzzle flash, hit or death.',
                  cocosSceneVerified=False, artApproval='candidate for review'))
    write(ART / 'tank-r01-v03.animations.json', metadata)
    return metadata, frames, battle_frames


def tank_preview(metadata, frames, battle):
    font = ImageFont.truetype(FONT, 22)
    small = ImageFont.truetype(FONT, 17)
    board = Image.new('RGBA', (1000, 680), '#1d3028')
    d = ImageDraw.Draw(board)
    d.text((24, 16), '归途战车 v03 · 地图四向俯视 · 履带循环', font=font, fill='#f2dfad')
    for i, (direction, label) in enumerate(zip(['down', 'left', 'right', 'up'], ['俯视 / 朝下', '俯视 / 朝左', '俯视 / 朝右', '俯视 / 朝上'])):
        board.alpha_composite(frames[f'{direction}.drive.0'].resize((192, 192), Image.Resampling.NEAREST), (i * 244 + 24, 64))
        d.text((i * 244 + 48, 265), label, font=small, fill='#d9d9bd')
    hero = Image.open(ROOT / 'art/characters/hero_r01/animation_v02/frames/x2/escape.down.idle.0.png').convert('RGBA')
    board.alpha_composite(hero.resize((128, 128), Image.Resampling.NEAREST), (35, 400))
    board.alpha_composite(frames['down.drive.0'].resize((128, 128), Image.Resampling.NEAREST), (185, 400))
    d.text((28, 550), '与最新主角同为 32px 原生 / 64px 工程', font=small, fill='#d9d9bd')
    board.alpha_composite(battle['battle.left.fire.0'].resize((480, 320), Image.Resampling.NEAREST), (485, 300))
    d.text((505, 645), '战斗侧视 · 初始单主炮 / 空副炮座', font=small, fill='#d9d9bd')
    board.save(ART / 'tank-r01-v03-review.png')
    gif_frames = []
    for i in range(4):
        image = Image.new('RGBA', (768, 230), '#1d3028')
        for j, direction in enumerate(['down', 'left', 'right', 'up']):
            image.alpha_composite(frames[f'{direction}.drive.{i}'].resize((160, 160), Image.Resampling.NEAREST), (j * 192 + 16, 20))
        gif_frames.append(image.convert('RGB'))
    gif_frames[0].save(ART / 'tank-r01-v03-drive.gif', save_all=True,
                       append_images=gif_frames[1:], duration=100, loop=0)
    data = dict(metadata)
    data['images'] = {}
    for p in ART.glob('*atlas.png'):
        data['images'][p.name] = 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
    labels = {'down': '朝下', 'left': '朝左', 'right': '朝右', 'up': '朝上',
              'drive': '行驶', 'idle': '待机', 'battle': '战斗', 'fire': '主炮后坐'}
    options = ''.join(f'<option value="{k}">{" · ".join(labels[x] for x in k.split("."))}</option>' for k in metadata['animations'])
    page = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>归途战车 v03 动画预览</title>
<style>body{margin:0;padding:24px;background:#1d3028;color:#f2dfad;font:16px/1.8 "Microsoft YaHei",sans-serif}main{max-width:1050px;margin:auto}button,select{font:inherit;padding:7px;margin:4px;background:#34483a;color:#f2dfad;border:1px solid #82927a}canvas{image-rendering:pixelated;max-width:100%;height:auto;border:1px solid #82927a}.checker{background:repeating-conic-gradient(#939c8d 0 25%,#c9cebf 0 50%) 0/24px 24px}p{color:#cad0bc}</style>
<main><h1>归途战车 v02</h1><p>确认设计的初始单主炮状态，参照最新版主角制作。候选动画，尚未接入正式 Cocos 场景。</p><div><select id="clip" aria-label="动作">__OPTIONS__</select><button id="play">暂停</button><button id="step">单步</button><button id="restart">从头播放</button><select id="speed" aria-label="速度"><option value=".25">25%</option><option value=".5">50%</option><option value="1" selected>100%</option><option value="2">200%</option></select><select id="zoom" aria-label="像素倍率"><option value="1">原生 1×</option><option value="2">原生 2×</option><option value="4" selected>原生 4×</option><option value="6">原生 6×</option></select><select id="bg" aria-label="背景"><option value="checker">透明棋盘</option><option value="#18261e">深色</option><option value="#688e4b">草地</option><option value="#c8a86a">沙地</option></select><label><input id="loop" type="checkbox">循环预览攻击</label></div><canvas id="canvas" class="checker" width="600" height="380"></canvas><p id="status">正在读取资源</p><p id="error" role="alert"></p><a style="color:#f2dfad" href="tank-r01-v03.animations.json">查看动画数据</a></main>
<script>const data=__DATA__;const $=id=>document.getElementById(id),select=$('clip'),canvas=$('canvas'),ctx=canvas.getContext('2d');let playing=true,index=0,t=0,last=performance.now();const images={};for(const [key,url]of Object.entries(data.images)){const image=new Image();image.src=url;image.onerror=()=>{$('error').textContent='图集读取失败：'+key};images[key]=image}select.value='down.drive';function reset(){index=0;t=0;last=performance.now()}select.onchange=reset;$('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'暂停':'播放'};$('step').onclick=()=>{playing=false;$('play').textContent='播放';index=(index+1)%data.animations[select.value].frames.length;t=0};$('restart').onclick=()=>{reset();playing=true;$('play').textContent='暂停'};$('bg').onchange=()=>{canvas.className=$('bg').value==='checker'?'checker':'';canvas.style.backgroundColor=$('bg').value==='checker'?'transparent':$('bg').value};function draw(now){const clip=data.animations[select.value];if(playing){t+=(now-last)*Number($('speed').value);let guard=0;while(t>=clip.durationsMs[index]&&guard++<100){t-=clip.durationsMs[index];if(index<clip.frames.length-1)index++;else if(clip.loop||$('loop').checked)index=0;else{playing=false;$('play').textContent='播放';t=0;break}}}last=now;const f=data.frames[clip.frames[index]],r=f.frame,image=images[f.atlas];ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;const scale=Number($('zoom').value)/2,w=r.w*scale,h=r.h*scale;if(image.complete&&image.naturalWidth)ctx.drawImage(image,r.x,r.y,r.w,r.h,Math.floor((canvas.width-w)/2),Math.floor(canvas.height-h-35),w,h);$('status').textContent=select.selectedOptions[0].textContent+' · 第 '+(index+1)+' / '+clip.frames.length+' 帧 · '+clip.durationsMs[index]+'ms · 原生 '+$('zoom').value+'×';requestAnimationFrame(draw)}requestAnimationFrame(draw);</script></html>'''
    page = page.replace('归途战车 v02', '归途战车 v03').replace(
        '确认设计的初始单主炮状态，参照最新版主角制作。候选动画，尚未接入正式 Cocos 场景。',
        '地图采用统一四向俯视：可见车顶和两条平行履带；侧视仅用于战斗。行驶每帧100ms，停车静止。已接入游戏资源；造型待评审。')
    (ART / 'preview.html').write_text(page.replace('__OPTIONS__', options).replace('__DATA__', json.dumps(data, ensure_ascii=False)), encoding='utf-8')

def verify_tank(metadata):
    counts = Counter()
    for key, f in metadata['frames'].items():
        im = Image.open(ART / f['file']).convert('RGBA')
        native = Image.open(ART / f['nativeFile']).convert('RGBA')
        assert native.resize(im.size, Image.Resampling.NEAREST).tobytes() == im.tobytes()
        assert set(im.getchannel('A').getdata()) <= {0, 255}
        assert im.getbbox()
        r = f['frame']
        crop = Image.open(ART / f['atlas']).convert('RGBA').crop((r['x'], r['y'], r['x'] + r['w'], r['y'] + r['h']))
        assert crop.tobytes() == im.tobytes()
        counts['framePixelChecks'] += 1
    for name, clip in metadata['animations'].items():
        assert len(clip['frames']) == len(clip['durationsMs']) and all(ms > 0 for ms in clip['durationsMs'])
        assert all(f in metadata['frames'] for f in clip['frames'])
        counts['clipReferenceChecks'] += 1
    counts['uniqueMapFrames'] = len({hashlib.sha256(Image.open(ART / f['file']).tobytes()).hexdigest()
        for key, f in metadata['frames'].items() if not key.startswith('battle.')})
    write(ART / 'validation.json', dict(passed=True, checks=dict(counts),
        scope='Pixel/data integrity only; new generated animation remains a visual candidate.', cocosSceneVerified=False))


def publish_client(metadata):
    target = ROOT / 'client/assets/resources/vehicles/tank_r01_v03'
    target.mkdir(parents=True, exist_ok=True)
    templates = ROOT / 'client/assets/resources/gameplay/v1'
    for source in ART.rglob('*'):
        relative = source.relative_to(ART)
        if not source.is_file() or not (source.name.endswith('.animations.json') or
                'frames' in relative.parts or 'atlas' in source.name):
            continue
        dest = target / relative
        copy(source, dest)
        meta = dest.with_name(dest.name + '.meta')
        if meta.exists():
            continue
        identity = str(uuid.uuid5(uuid.NAMESPACE_URL, 'metal-max-world/' + dest.relative_to(ROOT).as_posix()))
        if source.suffix == '.png':
            template = templates / ('tank-battle-atlas.png.meta' if 'battle' in source.name else 'tank-map-atlas.png.meta')
            data = read(template)
            old = data['uuid']
            data = json.loads(json.dumps(data).replace(old, identity))
            width, height = Image.open(source).size
            for sub in data['subMetas'].values():
                sub['displayName'] = source.stem
                if sub['importer'] == 'sprite-frame':
                    sub['userData'].update(width=width, height=height, rawWidth=width,
                        rawHeight=height, trimX=0, trimY=0, offsetX=0, offsetY=0,
                        trimType='none', packable=False)
                    sub['userData'].pop('vertices', None)
        else:
            data = dict(ver='1.0.0', importer='json', imported=True, uuid=identity,
                files=['.json'], subMetas={}, userData={})
        write(meta, data)
    archive = ROOT / 'exports/tank-r01-v03.zip'
    archive.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as package:
        for file in sorted(ART.rglob('*')):
            if file.is_file() and not file.name.startswith('draft-'):
                package.write(file, Path('tank_r01_v03') / file.relative_to(ART))
    with zipfile.ZipFile(archive) as package:
        assert package.testzip() is None


def main():
    metadata, frames, battle = build_tank()
    tank_preview(metadata, frames, battle)
    verify_tank(metadata)
    for direction in metadata['directions']:
        assert len({frames[f'{direction}.drive.{i}'].tobytes() for i in range(4)}) == 4, direction
        assert metadata['animations'][f'{direction}.idle']['frames'] == [f'{direction}.drive.0']
    publish_client(metadata)
    print(json.dumps(read(ART / 'validation.json'), ensure_ascii=False))


if __name__ == '__main__':
    main()
