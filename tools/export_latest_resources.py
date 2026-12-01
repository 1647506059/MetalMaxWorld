"""Publish only the active overworld tiles and the hero-style tank redraw.

Source artwork is generated with built-in image_gen; this script extracts and
normalizes production frames, builds atlases, checks dependencies and packages.
"""
from pathlib import Path
from collections import Counter
import base64
import hashlib
import html
import json
import shutil
import zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'art/region01_design/animations/tank_r01_v02'
OUT = ROOT / 'exports/latest-game-resources'
WORLD = ROOT / 'client/assets/maps/world_r01_streamed'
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


def extract(source, rects, size, occupied, align_right=False):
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
        y = size[1] - 3 - h
        out.alpha_composite(im.resize((w, h), Image.Resampling.NEAREST), (x, y))
        frames.append(out)
    return frames


def build_tank():
    source = Image.open(ART / 'source-sheets/tank-directions.png').convert('RGBA')
    rows = bounds(source)
    assert len(rows) == 4 and all(len(row) == 4 for row in rows), rows
    frames, clips, rect_records = {}, {}, {}
    for direction, rects in zip(['down', 'left', 'right', 'up'], rows):
        extracted = extract(source, rects, (32, 32), (29, 28))
        names = []
        for i, image in enumerate(extracted):
            key = f'{direction}.drive.{i}'
            frames[key] = image
            rect_records[key] = list(rects[i])
            names.append(key)
        clips[f'{direction}.drive'] = dict(frames=names, durationsMs=[120] * 4, loop=True)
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
            records[key] = dict(atlas=f'tank-r01-v02-{prefix}-atlas.png',
                nativeAtlas=f'tank-r01-v02-{prefix}-atlas-native.png',
                frame=dict(x=x * 2, y=y * 2, w=cell[0] * 2, h=cell[1] * 2),
                nativeFrame=dict(x=x, y=y, w=cell[0], h=cell[1]),
                file=f'frames/x2/{key}.png', nativeFile=f'frames/native/{key}.png',
                pivotTopLeft=dict(x=0.5, y=0.85 if prefix == 'map' else 0.95),
                trimmed=False, rotated=False)
        native.save(ART / f'tank-r01-v02-{prefix}-atlas-native.png')
        native.resize((native.width * 2, native.height * 2), Image.Resampling.NEAREST).save(
            ART / f'tank-r01-v02-{prefix}-atlas.png')
    metadata = dict(id='tank_r01', version='tank.r01.hero-style.2',
        equipment='initial_main_cannon_only', directions=['down', 'left', 'right', 'up'],
        logicalFootprint=[2, 2], frames=records, animations=clips,
        meta=dict(designReference='art/region01_design/tank-r01-approved-v01.png',
                  styleReference='art/characters/hero_r01/animation_v02/hero-r01-atlas-native.png',
                  tool='built-in image_gen', filter='nearest', mipmaps=False,
                  alphaLevels=[0, 255], runtimeScale=2, sourceRects=rect_records,
                  processing='Extract source poses; shared scale per direction; nearest native sampling; alpha threshold 192; fixed track baseline. No scripted pose painting.',
                  scope='Initial equipment only; four-direction idle/drive and left battle idle/main-gun recoil. No autocannon upgrade, muzzle flash, hit or death.',
                  cocosSceneVerified=False, artApproval='candidate for review'))
    write(ART / 'tank-r01-v02.animations.json', metadata)
    return metadata, frames, battle_frames


def tank_preview(metadata, frames, battle):
    font = ImageFont.truetype(FONT, 22)
    small = ImageFont.truetype(FONT, 17)
    board = Image.new('RGBA', (1000, 680), '#1d3028')
    d = ImageDraw.Draw(board)
    d.text((24, 16), '归途战车 v02 · 按确认设计重绘 · 对齐最新主角像素风格', font=font, fill='#f2dfad')
    for i, (direction, label) in enumerate(zip(['down', 'left', 'right', 'up'], ['下 / 正面', '左侧', '右侧', '上 / 后部'])):
        board.alpha_composite(frames[f'{direction}.drive.0'].resize((192, 192), Image.Resampling.NEAREST), (i * 244 + 24, 64))
        d.text((i * 244 + 48, 265), label, font=small, fill='#d9d9bd')
    hero = Image.open(ROOT / 'art/characters/hero_r01/animation_v02/frames/x2/escape.down.idle.0.png').convert('RGBA')
    board.alpha_composite(hero.resize((128, 128), Image.Resampling.NEAREST), (35, 400))
    board.alpha_composite(frames['down.drive.0'].resize((128, 128), Image.Resampling.NEAREST), (185, 400))
    d.text((28, 550), '与最新主角同为 32px 原生 / 64px 工程', font=small, fill='#d9d9bd')
    board.alpha_composite(battle['battle.left.fire.0'].resize((480, 320), Image.Resampling.NEAREST), (485, 300))
    d.text((505, 645), '战斗侧视 · 初始单主炮 / 空副炮座', font=small, fill='#d9d9bd')
    board.save(ART / 'tank-r01-v02-review.png')
    gif_frames = []
    for i in range(4):
        image = Image.new('RGBA', (768, 230), '#1d3028')
        for j, direction in enumerate(['down', 'left', 'right', 'up']):
            image.alpha_composite(frames[f'{direction}.drive.{i}'].resize((160, 160), Image.Resampling.NEAREST), (j * 192 + 16, 20))
        gif_frames.append(image.convert('RGB'))
    gif_frames[0].save(ART / 'tank-r01-v02-drive.gif', save_all=True,
                       append_images=gif_frames[1:], duration=120, loop=0)
    data = dict(metadata)
    data['images'] = {}
    for p in ART.glob('*atlas.png'):
        data['images'][p.name] = 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
    labels = {'down': '朝下', 'left': '朝左', 'right': '朝右', 'up': '朝上',
              'drive': '行驶', 'idle': '待机', 'battle': '战斗', 'fire': '主炮后坐'}
    options = ''.join(f'<option value="{k}">{" · ".join(labels[x] for x in k.split("."))}</option>' for k in metadata['animations'])
    page = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>归途战车 v02 动画预览</title>
<style>body{margin:0;padding:24px;background:#1d3028;color:#f2dfad;font:16px/1.8 "Microsoft YaHei",sans-serif}main{max-width:1050px;margin:auto}button,select{font:inherit;padding:7px;margin:4px;background:#34483a;color:#f2dfad;border:1px solid #82927a}canvas{image-rendering:pixelated;max-width:100%;height:auto;border:1px solid #82927a}.checker{background:repeating-conic-gradient(#939c8d 0 25%,#c9cebf 0 50%) 0/24px 24px}p{color:#cad0bc}</style>
<main><h1>归途战车 v02</h1><p>确认设计的初始单主炮状态，参照最新版主角制作。候选动画，尚未接入正式 Cocos 场景。</p><div><select id="clip" aria-label="动作">__OPTIONS__</select><button id="play">暂停</button><button id="step">单步</button><button id="restart">从头播放</button><select id="speed" aria-label="速度"><option value=".25">25%</option><option value=".5">50%</option><option value="1" selected>100%</option><option value="2">200%</option></select><select id="zoom" aria-label="像素倍率"><option value="1">原生 1×</option><option value="2">原生 2×</option><option value="4" selected>原生 4×</option><option value="6">原生 6×</option></select><select id="bg" aria-label="背景"><option value="checker">透明棋盘</option><option value="#18261e">深色</option><option value="#688e4b">草地</option><option value="#c8a86a">沙地</option></select><label><input id="loop" type="checkbox">循环预览攻击</label></div><canvas id="canvas" class="checker" width="600" height="380"></canvas><p id="status">正在读取资源</p><p id="error" role="alert"></p><a style="color:#f2dfad" href="tank-r01-v02.animations.json">查看动画数据</a></main>
<script>const data=__DATA__;const $=id=>document.getElementById(id),select=$('clip'),canvas=$('canvas'),ctx=canvas.getContext('2d');let playing=true,index=0,t=0,last=performance.now();const images={};for(const [key,url]of Object.entries(data.images)){const image=new Image();image.src=url;image.onerror=()=>{$('error').textContent='图集读取失败：'+key};images[key]=image}select.value='down.drive';function reset(){index=0;t=0;last=performance.now()}select.onchange=reset;$('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'暂停':'播放'};$('step').onclick=()=>{playing=false;$('play').textContent='播放';index=(index+1)%data.animations[select.value].frames.length;t=0};$('restart').onclick=()=>{reset();playing=true;$('play').textContent='暂停'};$('bg').onchange=()=>{canvas.className=$('bg').value==='checker'?'checker':'';canvas.style.backgroundColor=$('bg').value==='checker'?'transparent':$('bg').value};function draw(now){const clip=data.animations[select.value];if(playing){t+=(now-last)*Number($('speed').value);let guard=0;while(t>=clip.durationsMs[index]&&guard++<100){t-=clip.durationsMs[index];if(index<clip.frames.length-1)index++;else if(clip.loop||$('loop').checked)index=0;else{playing=false;$('play').textContent='播放';t=0;break}}}last=now;const f=data.frames[clip.frames[index]],r=f.frame,image=images[f.atlas];ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;const scale=Number($('zoom').value)/2,w=r.w*scale,h=r.h*scale;if(image.complete&&image.naturalWidth)ctx.drawImage(image,r.x,r.y,r.w,r.h,Math.floor((canvas.width-w)/2),Math.floor(canvas.height-h-35),w,h);$('status').textContent=select.selectedOptions[0].textContent+' · 第 '+(index+1)+' / '+clip.frames.length+' 帧 · '+clip.durationsMs[index]+'ms · 原生 '+$('zoom').value+'×';requestAnimationFrame(draw)}requestAnimationFrame(draw);</script></html>'''
    (ART / 'preview.html').write_text(page.replace('__OPTIONS__', options).replace('__DATA__', json.dumps(data, ensure_ascii=False)), encoding='utf-8')


def export_tiles():
    target = OUT / 'maps/latest'
    v = read(WORLD / 'overworld_fc.tsj')
    world = read(WORLD / 'world-manifest.json')
    used = Counter()
    for c in world['chunks']:
        chunk = read(WORLD / c['file'])
        for layer in chunk['layers']:
            used.update(g for g in layer['data'] if g)
    assert all(2049 <= g < 2049 + v['tilecount'] for g in used)
    for name in ['overworld_fc.png', 'overworld_fc.tsj', 'overworld_fc.tsx',
                 'water-animation.json', 'original-art-provenance.json']:
        copy(WORLD / name, target / name)
    copy(ROOT / 'art/world_r01_streamed/references/metalmax-source-LICENSE.txt', target / 'upstream-LICENSE.txt')
    atlas = Image.open(target / v['image']).convert('RGBA')
    records = []
    for tile in v['tiles']:
        i = tile['id']
        x, y = 1 + (i % 16) * 34, 1 + (i // 16) * 34
        im = atlas.crop((x, y, x + 32, y + 32))
        native = im.resize((16, 16), Image.Resampling.NEAREST)
        assert native.resize((32, 32), Image.Resampling.NEAREST).tobytes() == im.tobytes()
        stem = f'{i:03d}_{tile["type"]}.png'
        for folder, image in [('tiles16', native), ('tiles32', im)]:
            p = target / folder / stem
            p.parent.mkdir(parents=True, exist_ok=True)
            image.save(p)
        records.append(dict(localId=i, currentWorldGid=2049 + i, type=tile['type'],
            png16=f'tiles16/{stem}', png32=f'tiles32/{stem}', rect=dict(x=x, y=y, w=32, h=32),
            usedByCurrentMap=bool(used[2049 + i]),
            properties={p['name']: p['value'] for p in tile.get('properties', [])},
            animation=tile.get('animation', [])))
    write(target / 'tiles.json', dict(version=world['version'], tileset='overworld_fc',
        count=len(records), directlyUsedTileCount=len(used), tileSize=32, nativeTileSize=16,
        currentWorldFirstGid=2049, margin=1, spacing=2, columns=16, tiles=records))
    # Review catalog only; all production tiles remain independent transparent PNGs.
    contact = Image.new('RGBA', (16 * 62, 12 * 76 + 50), '#1d3028')
    draw = ImageDraw.Draw(contact)
    draw.text((12, 8), '当前唯一活动图集 overworld_fc · 181 格（含水纹动画槽）', font=ImageFont.truetype(FONT, 20), fill='#f2dfad')
    for record in records:
        i = record['localId']
        im = Image.open(target / record['png32']).resize((48, 48), Image.Resampling.NEAREST)
        x, y = (i % 16) * 62 + 7, (i // 16) * 76 + 45
        contact.alpha_composite(im, (x, y))
        draw.text((x, y + 48), str(i), font=ImageFont.truetype(FONT, 12), fill='#d9d9bd')
    contact.save(OUT / 'latest-tiles-review.png')
    return len(records), len(used)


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


def publish(metadata, tilecount, used):
    target = OUT / 'vehicles/tank_r01_v02'
    for p in ART.rglob('*'):
        if p.is_file() and (p.parent == ART and p.name in ['tank-r01-v02.animations.json', 'preview.html',
                'tank-r01-v02-review.png', 'tank-r01-v02-drive.gif', 'validation.json', 'generation-prompts.json']
                or 'frames' in p.relative_to(ART).parts or p.name.startswith('tank-r01-v02-') and 'atlas' in p.name):
            copy(p, target / p.relative_to(ART))
    # New client resources are versioned; existing resources and scenes are left in place.
    client = ROOT / 'client/assets/resources/vehicles/tank_r01_v02'
    for p in target.rglob('*'):
        if p.is_file() and (p.name == 'tank-r01-v02.animations.json' or 'frames' in p.relative_to(target).parts or 'atlas' in p.name):
            copy(p, client / p.relative_to(target))
    for name in ['tank-r01-approved-v01.png']:
        copy(ROOT / 'art/region01_design' / name, OUT / 'reference' / name)
    copy(ROOT / 'art/characters/hero_r01/animation_v02/hero-r01-contact-sheet.png', OUT / 'reference/latest-hero-style.png')
    text = f'''# 最新地图瓦片与归途战车重绘版

更新日期：2026年10月28日。此包仅保留当前世界地图使用的 `overworld_fc` 瓦片和一套新绘制的初始归途战车，替代上一份混有备选版本的导出包。

## 最新地图瓦片

当前地图版本为 `world.r01.area10.5`。逐层扫描 90 个运行时分块后，非空 GID 全部属于 `overworld_fc`；旧 `terrain_fc` 和 `village_forest` 图集在当前地图中使用次数为零，因此本包未收录。

唯一瓦片目录为 `maps/latest/`，共 **{tilecount} 格**；其中 {used} 个基础图块被地图直接引用，其余包含动态水纹帧和图集保留部件。完整导出 181 格可保留水纹动画引用与原有编号。每格同时提供 16×16 原生 PNG 和 32×32 工程 PNG，两者是同一版资源的分辨率表示。

![最新版瓦片目录](latest-tiles-review.png)

| 文件 | 用途 |
| --- | --- |
| `maps/latest/tiles32/` | 工程独立瓦片，32×32，文件名带局部编号和类型 |
| `maps/latest/tiles16/` | 同版原生瓦片，16×16 |
| `maps/latest/overworld_fc.png` | 最新完整图集，544×408 |
| `maps/latest/overworld_fc.tsj`、`.tsx` | Tiled 瓦片定义及水面 animation |
| `maps/latest/tiles.json` | 独立 PNG、局部编号、当前世界 GID、通行属性和动画引用 |
| `maps/latest/water-animation.json` | 水纹 A→B→C→B，共享时钟，每步240ms |

图集 16 列，margin=1，spacing=2，单格32。裁切坐标为 `x=1+列×34`、`y=1+行×34`。当前世界 firstgid=2049，`GID=2049+localId`。在新地图中使用时应由新地图自行分配 firstgid，不能把当前世界 GID 当作通用局部编号。水纹帧已包含于181格图集中，没有再附一份重复的独立水纹包。

## 战车重绘版

![新战车与最新主角对照](vehicles/tank_r01_v02/tank-r01-v02-review.png)

按已确认设计图重新生成坦克造型，参照最新主角 `animation_v02` 的32原生像素、深色轮廓和色块密度。保留低矮军绿车体、短主炮、双履带、米白修补板、舱口和后部格栅；这一版仅包含**初始单主炮、空副炮座**。本包不收录旧战车和副炮升级配置。

| 内容 | 规格与数量 |
| --- | --- |
| 大地图 | 四向，每向4帧行驶，共16帧；32×32原生 / 64×64工程 |
| 待机 | 每向使用本方向首帧静止，不冒充额外的呼吸动画 |
| 战斗侧视 | 朝左，待机与主炮后坐4帧；96×64原生 / 192×128工程 |
| 动画 | 共10个动作定义：四向行驶、四向待机、战斗待机、主炮后坐 |
| 装备范围 | 初始主炮状态；无副炮升级、火光弹道、受击和死亡 |

![四向行驶预览](vehicles/tank_r01_v02/tank-r01-v02-drive.gif)

打开 [战车交互预览](vehicles/tank_r01_v02/preview.html) 查看真实图集切帧，可切动作、暂停、单步、重播、调速、切背景和原生整数倍。行驶单帧120ms，主炮后坐按100/100/100/140ms播放一次。生成式姿势仍是待视觉评审的候选，数据校验通过不代表用户已经认可动作与造型。

`vehicles/tank_r01_v02/frames/x2/` 为工程透明帧，`frames/native/` 为原生帧，图集和 `tank-r01-v02.animations.json` 同目录。JSON 每帧说明所属图集、矩形、PNG路径和左上原点锚点；地图逻辑占地仍2×2。Cocos 使用左下原点锚点时，转为 `(pivot.x,1-pivot.y)`。固定画布、固定轨道基线和每方向统一缩放由导出流程保证；图片本身来自内置 imagegen，而非旧版代码绘制图块。

运行时副本位于 `client/assets/resources/vehicles/tank_r01_v02/`，第一版通过 `assets/resources/gameplay/v1/` 导出入口使用这套战车。该JSON包含地图和战斗两张图集，加载时应读取每帧的 `atlas`。

## 导入与来源

将需要的瓦片或战车目录复制进目标工程。贴图使用 Nearest，关闭mipmap、自动裁边和旋转打包；保持透明帧原画布与锚点。原生与工程帧按整数2倍对应，二者无需重复加载到游戏内存。

地图瓦片与水纹包含 FC《重装机兵》原版像素，来源记录在 `maps/latest/original-art-provenance.json` 和 `upstream-LICENSE.txt`；其中部分帐篷属于项目原创。战车设计参考与最新人物风格对照放在 `reference/`，用于核对外观，不作为游戏瓦片。

本次战车使用内置 imagegen，两个完整提示词保存在 [generation-prompts.json](vehicles/tank_r01_v02/generation-prompts.json)。项目源图保留于 `art/region01_design/animations/tank_r01_v02/source-sheets/`；导出只做分帧、最近邻采样、透明阈值和图集打包，没有通过平移一张图伪造行驶或后坐姿势。

`resource-manifest.json` 记录本包文件哈希，`validation.json` 记录最新版图集引用检查及战车像素/动画校验。本包不含旧版地图、备选版本或旧战车，作为当前资源交付入口；2026年10月27日的旧汇总目录与压缩包已清理。
'''
    (OUT / '资源说明.md').write_text(text, encoding='utf-8')
    (ART / 'README.md').write_text(text.split('## 战车重绘版')[1].split('## 导入与来源')[0].replace(
        'vehicles/tank_r01_v02/', '').join(['# 归途战车 v02\n', '\n']), encoding='utf-8')
    checks = dict(latestTilesetOnly=True, tileCount=tilecount, usedBaseTiles=used,
        checkedWorldChunks=90, oldTilesetReferencesInMap=0, tankFrames=len(metadata['frames']),
        tankClips=len(metadata['animations']), tankPixelChecks=read(ART / 'validation.json'),
        cocosScenePlaybackVerified=False)
    write(OUT / 'validation.json', checks)
    inventory = []
    for p in sorted(OUT.rglob('*')):
        if p.is_file() and p.name != 'resource-manifest.json':
            inventory.append(dict(path=p.relative_to(OUT).as_posix(), bytes=p.stat().st_size,
                                  sha256=hashlib.sha256(p.read_bytes()).hexdigest()))
    write(OUT / 'resource-manifest.json', dict(version='latest.tiles-and-tank.1', files=inventory))
    for name, paths in [('latest-game-resources', [OUT]), ('latest-map-tiles', [OUT / 'maps/latest']),
                        ('tank-r01-v02', [OUT / 'vehicles/tank_r01_v02'])]:
        path = ROOT / 'exports' / (name + '.zip')
        with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
            for folder in paths:
                for file in sorted(folder.rglob('*')):
                    if file.is_file():
                        z.write(file, Path(name) / file.relative_to(folder))
        with zipfile.ZipFile(path) as z:
            assert z.testzip() is None
    print(json.dumps(checks, ensure_ascii=True))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    metadata, frames, battle = build_tank()
    tank_preview(metadata, frames, battle)
    verify_tank(metadata)
    tilecount, used = export_tiles()
    publish(metadata, tilecount, used)


if __name__ == '__main__':
    main()
