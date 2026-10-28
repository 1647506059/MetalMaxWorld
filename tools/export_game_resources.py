"""Export the 2026-10-27 art delivery without changing client assets.

Run from any directory: python tools/export_game_resources.py
Requires Pillow. The output is an engine-neutral, self-contained PNG/JSON pack.
"""
from pathlib import Path
from collections import Counter
import hashlib
import html
import json
import re
import shutil
import zipfile
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'exports' / '2026-10-27-game-resources'
GAME = OUT / 'game' / 'assets'
COPIES = {}
ACTORS = []
TILES = []
CHECKS = Counter()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def rel(path):
    return path.relative_to(OUT).as_posix()


def copy(source, target):
    source = Path(source)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    COPIES[rel(target)] = source.relative_to(ROOT).as_posix()


def copy_tree(source, target, suffixes):
    for file in sorted(source.rglob('*')):
        if file.is_file() and file.suffix in suffixes:
            copy(file, target / file.relative_to(source))


def check_crop(image, rect, expected):
    x, y, w, h = [rect[k] for k in ('x', 'y', 'w', 'h')]
    assert x >= 0 and y >= 0 and w > 0 and h > 0
    assert x + w <= image.width and y + h <= image.height
    actual = image.crop((x, y, x + w, y + h)).convert('RGBA')
    assert actual.size == expected.size and actual.tobytes() == expected.convert('RGBA').tobytes()
    CHECKS['atlasFramePixelMatches'] += 1


def character(entry):
    source = ROOT / entry['directory']
    target = GAME / 'resources/characters/animation_delivery_v02' / entry['id']
    manifest = read(source / entry['manifest'])
    images = [manifest.get('atlasFile') or manifest['meta']['image'], manifest['meta']['nativeImage']]
    for name in images + ['palette.json']:
        if (source / name).exists():
            copy(source / name, target / name)
    copy_tree(source / 'frames', target / 'frames', {'.png'})
    copy(source / entry['manifest'], target / 'animations.json')
    atlas = Image.open(target / images[0]).convert('RGBA')
    frames = {}
    for key, value in manifest['frames'].items():
        file = value.get('filename') or value['file']
        check_crop(atlas, value['frame'], Image.open(target / file))
        frames[key] = dict(atlas=rel(target / images[0]), rect=value['frame'],
                           file=rel(target / file), pivotTopLeft=value['pivot'])
    ACTORS.append(dict(id=entry['id'], name=entry['name'], frames=frames,
                       animations=manifest['animations'], sourceManifest=rel(target / 'animations.json')))


def tank():
    source = ROOT / 'art/region01_design/animations/tank_r01'
    target = GAME / 'resources/vehicles/tank_r01'
    v = read(source / 'tank-r01.animations.json')
    for name in ['tank-r01.animations.json', 'palette.json']:
        copy(source / name, target / name)
    for file in source.glob('*atlas*.png'):
        copy(file, target / file.name)
    copy_tree(source / 'frames', target / 'frames', {'.png'})
    frames = {}
    for category, rects in [('runtime', v['frameRects']['runtime']),
                            ('battleRuntime', v['frameRects']['battleRuntime']),
                            ('effectsRuntime', v['frameRects']['effectsRuntime'])]:
        for key, rect in rects.items():
            if category == 'runtime':
                atlas = v['atlases'][key.split('.')[0]]['runtime']
                pivot = v['pivot']
            elif category == 'battleRuntime':
                atlas = v['battleAtlases'][key.split('.')[1]]['runtime']
                pivot = [0.5, 1.0]
            else:
                atlas = v['effectsAtlas']['runtime']
                pivot = [0.5, 0.5]
            file = target / 'frames/x2' / (key + '.png')
            check_crop(Image.open(target / atlas), rect, Image.open(file))
            frames[key] = dict(atlas=rel(target / atlas), rect=rect, file=rel(file), pivotTopLeft=pivot)
    animations = dict(v['animations'])
    animations.update({'battle.' + k: val for k, val in v['battleAnimations'].items()})
    animations = {k: dict(frames=val['frames'], durationsMs=val['frameDurationsMs'], loop=val['loop'])
                  for k, val in animations.items()}
    effect = v['effects']['muzzle_flash']
    animations['muzzle_flash'] = dict(frames=effect['frames'],
        durationsMs=[effect['frameDurationMs']] * len(effect['frames']), loop=False)
    ACTORS.append(dict(id='tank_r01', name='归途战车及炮口火光', frames=frames,
        animations=animations, sourceManifest=rel(target / 'tank-r01.animations.json'),
        effectsPlacement=effect['placement'],
        anchorNote='地图锚点取原始 pivot；战斗和特效的规范化预览锚点为本次导出约定，装配偏移以 effectsPlacement 为准。'))


def monsters():
    source = ROOT / 'art/region01_design/animations/monsters_r01_v02'
    target = GAME / 'resources/monsters/region01_v02'
    v = read(source / 'monsters-r01-v02-metadata.json')
    copy(source / v['atlas'], target / v['atlas'])
    copy(source / 'monsters-r01-v02-metadata.json', target / 'monsters-r01-v02-metadata.json')
    copy_tree(source / 'frames', target / 'frames', {'.png'})
    image = Image.open(target / v['atlas'])
    for monster in v['monsters']:
        frames = {}
        for f in monster['frames']:
            r = f['rect']
            rect = dict(x=r['x'], y=r['y'], w=r['width'], h=r['height'])
            file = target / 'frames' / monster['id'] / (f['id'] + '.png')
            check_crop(image, rect, Image.open(file))
            frames[f['id']] = dict(atlas=rel(target / v['atlas']), rect=rect, file=rel(file),
                anchorPixelsTopLeft=f['anchor'], pivotTopLeft=dict(
                    x=f['anchor']['x'] / r['width'], y=f['anchor']['y'] / r['height']))
        ACTORS.append(dict(id=monster['id'], name=monster['name'], frames=frames,
            animations=monster['clips'], sourceManifest=rel(target / 'monsters-r01-v02-metadata.json')))


def tiles(source, name, first_gid):
    v = read(source)
    atlas = Image.open(source.parent / v['image']).convert('RGBA')
    target = GAME / 'resources/tiles' / name
    records = []
    types = {t['id']: t for t in v['tiles']}
    for i in range(v['tilecount']):
        tile = types[i]
        x = v['margin'] + (i % v['columns']) * (v['tilewidth'] + v['spacing'])
        y = v['margin'] + (i // v['columns']) * (v['tileheight'] + v['spacing'])
        crop = atlas.crop((x, y, x + 32, y + 32))
        native = crop.resize((16, 16), Image.Resampling.NEAREST)
        assert native.resize((32, 32), Image.Resampling.NEAREST).tobytes() == crop.tobytes()
        CHECKS['tileNearest2xMatches'] += 1
        stem = f'{i:03d}_' + re.sub(r'[^\w.-]', '_', tile.get('type', 'tile'))
        p32, p16 = target / 'tiles32' / (stem + '.png'), target / 'tiles16' / (stem + '.png')
        for p, im in [(p32, crop), (p16, native)]:
            p.parent.mkdir(parents=True, exist_ok=True)
            im.save(p)
        records.append(dict(localId=i, worldGid=first_gid + i, type=tile.get('type'),
            png32=rel(p32), png16=rel(p16), atlasRect=dict(x=x, y=y, w=32, h=32),
            properties={p['name']: p['value'] for p in tile.get('properties', [])},
            animation=tile.get('animation', [])))
    write(target / 'tiles.json', dict(name=name, firstGid=first_gid, tileSize=32,
          nativeTileSize=16, count=len(records), tiles=records))
    TILES.append(dict(id=name, count=len(records), index=rel(target / 'tiles.json')))


def alternatives():
    for src, dst, names in [
        ('art/characters/hero_r01/animation', 'hero_16px_v01',
         ['hero-r01-atlas.png', 'hero-r01-atlas-native.png', 'hero-r01.animations.json', 'palette.json']),
        ('art/region01_design/animations/monsters_r01', 'monsters_v01',
         ['monsters-r01-atlas.png', 'monsters-r01-metadata.json'])]:
        source, target = ROOT / src, OUT / 'alternatives' / dst
        for name in names:
            copy(source / name, target / name)
        copy_tree(source / 'frames', target / 'frames', {'.png'})


def preview_files():
    paths = [
        ('art/animation_delivery/characters-animation-preview.gif', '人物动画.gif'),
        ('art/region01_design/animations/tank_r01/tank-r01-animation-contact-sheet.png', '战车动画.png'),
        ('art/region01_design/animations/monsters_r01_v02/animation-contact-sheet.png', '怪物动画.png'),
        ('art/region01_fc/terrain-catalog.png', '原创地形.png'),
        ('art/region01_fc/objects-catalog.png', '原创建筑道具.png'),
        ('art/fc_village_forest/objects-catalog.png', '村庄森林物件.png'),
        ('art/world_r01_streamed/World_R01.review.png', '当前世界地图.png'),
        ('art/world_r01_streamed/water_animation/water-map-preview.gif', '水面动画.gif')]
    for source, name in paths:
        copy(ROOT / source, OUT / 'previews' / name)
    for source in [
        'art/characters/hero_r01/hero-r01-design-v01.png',
        'art/region01_design/tank-r01-approved-v01.png',
        'art/region01_design/enemies-r01-approved-v01.png',
        'art/merchant_camp/characters/merchant-characters-v01.png',
        'art/merchant_camp/merchant-camp-concept-v01.png',
        'art/region01_fc/ai-direction/fc-terrain-sheet-v02.png',
        'art/region01_fc/ai-direction/fc-props-sheet-v02.png']:
        copy(ROOT / source, OUT / 'reference' / Path(source).name)
    for name in ['original-art-provenance.json']:
        copy(ROOT / 'client/assets/maps/world_r01_streamed' / name, OUT / 'provenance' / name)
    copy(ROOT / 'art/world_r01_streamed/references/metalmax-source-LICENSE.txt', OUT / 'provenance/upstream-LICENSE.txt')


def validate():
    for actor in ACTORS:
        for clip in actor['animations'].values():
            assert clip['frames'] and len(clip['frames']) == len(clip['durationsMs'])
            assert all(t > 0 for t in clip['durationsMs'])
            assert all(f in actor['frames'] for f in clip['frames'])
            CHECKS['validAnimationClips'] += 1
    # All map dependencies must resolve inside the exported pack.
    import xml.etree.ElementTree as ET
    for file in (GAME / 'maps').rglob('*'):
        if file.suffix in {'.tmx', '.tsx'}:
            for elem in ET.parse(file).iter():
                if 'source' in elem.attrib:
                    assert (file.parent / elem.attrib['source']).is_file(), (file, elem.attrib['source'])
                    CHECKS['mapDependencyMatches'] += 1
        elif file.suffix in {'.tmj', '.tsj', '.world'}:
            v = read(file)
            deps = [a['source'] for a in v.get('tilesets', []) if 'source' in a]
            deps += [a['fileName'] for a in v.get('maps', [])]
            if 'image' in v:
                deps.append(v['image'])
            for dep in deps:
                assert (file.parent / dep).is_file(), (file, dep)
                CHECKS['mapDependencyMatches'] += 1
    world = read(GAME / 'maps/world_r01_streamed/world-manifest.json')
    for chunk in world['chunks']:
        file = GAME / 'maps/world_r01_streamed' / chunk['file']
        assert hashlib.sha256(file.read_bytes()).hexdigest() == chunk['sha256']
        CHECKS['worldChunkHashMatches'] += 1
    for p in OUT.rglob('*.png'):
        with Image.open(p) as im:
            im.verify()
        CHECKS['readablePngs'] += 1
    for destination, source in COPIES.items():
        assert (OUT / destination).read_bytes() == (ROOT / source).read_bytes()
        CHECKS['sourceCopyMatches'] += 1


def document():
    rows = '\n'.join(f"| {a['name']} | {len(a['frames'])} | {len(a['animations'])} | `{a['sourceManifest']}` |" for a in ACTORS)
    md = f'''# 2026年10月27日游戏资源导出与使用说明

本包汇总 MetalMaxWorld 在 2026 年 10 月 27 日制作并保留的游戏美术资源，采用当天最后保存的版本。主用资源位于 `game/assets/`，包含透明逐帧 PNG、图集、动画数据、独立瓦片及完整地图依赖。解压后打开本说明或 `资源使用说明.html` 即可查阅。

## 资源总览

| 类别 | 导出内容 | 使用位置 |
| --- | --- | --- |
| 主角与营地人物 v02 | 4 人，108 帧，35 段动作；32 原生像素和 64 工程像素 | `game/assets/resources/characters/animation_delivery_v02/` |
| 归途战车 | 初始及副炮配置；48 地图帧、12 战斗帧、2 火光帧；共 21 段动作 | `game/assets/resources/vehicles/tank_r01/` |
| 六只怪物 v02 | 每只 4 姿势、待机及攻击各一段，共 24 帧、12 段动作 | `game/assets/resources/monsters/region01_v02/` |
| 当前世界瓦片 | 181 格，每格提供 16 与 32 像素独立 PNG | `game/assets/resources/tiles/world_r01/` |
| 原创 FC 地形建筑 | 411 格，提供独立瓦片、原图集及地图 | `game/assets/resources/tiles/fc_original/` |
| 村庄森林扩展 | 211 格，17 个完整物件，提供物件 PNG 与阻挡模板 | `game/assets/resources/tiles/village_forest/` |
| 水纹与岸线 | 16 岸线遮罩 × 3 相位，共 48 组；两种像素尺寸 | `game/assets/resources/maps/water_r01/` |
| 最新首区世界 | 320 × 288 格，90 分块，版本 `world.r01.area10.5` | `game/assets/maps/world_r01_streamed/` |
| 原创地图及森林示例 | 大地图、锈河镇、村庄森林展示地图 | `game/assets/maps/r01_fc/`、`game/assets/maps/fc_village_forest/` |

803 是三个图集的格数之和，包含部件、变体与水纹帧槽位，不代表 803 种物件。水面 48 组属于当前世界瓦片的动画补充，不能再作为新增物件重复计数。

## 人物动画

![人物动画](previews/人物动画.gif)

| 资源 | 帧数 | 动作数 | 原始清单 |
| --- | --- | --- | --- |
{rows}

主用主角仅含出厂装束 `escape`。四向分别有 4 帧行走和 2 帧待机，行走单帧 120ms，待机单帧 480ms。砂舟、老栓、阿禾在四向行走与待机之外，分别含称货、检查工具、整理货物动作；每人 28 帧、9 段动作。读取各动作的 `durationsMs`，不要将所有动作强制设置为同一速度。

每人目录保留图集、`animations.json`、`frames/native/`、`frames/x2/` 和色板。游戏使用 `x2` 的 64 × 64 画布；人物逻辑占地仍为 1 格。读取 `atlasFile` 或 `meta.image` 定位图集，读取 `frames[帧名].frame` 获取左上原点矩形。

## 战车与战斗怪物

![战车动画](previews/战车动画.png)

战车地图帧为原生 32 × 32、工程 64 × 64；战斗侧视为 96 × 64、工程 192 × 128；独立炮口火光为 16 × 12、工程 32 × 24。四向行驶单帧 120ms，待机单帧 440ms，开火姿势单帧 100ms。战车地图锚点沿用 `[0.5, 0.85]`，逻辑占地为 2 × 2 格。

原始清单的 `animations`、`battleAnimations`、`effects` 分别保存地图、战斗与特效动作。火光触发帧和挂点偏移保留在 `effects.muzzle_flash.placement`；装配时需要独立特效层。

![怪物动画](previews/怪物动画.png)

六只怪物为拾铁巨蚁、酸囊杀人虫、锅壳蜗牛、断管生物炮、失控试验体 H-07、铆牙，统一朝右。各自的实际宽高及脚底锚点在原始元数据中；不要强行缩成同一种尺寸。待机 A/B 各 340ms；攻击为待机 A、起势、攻击、待机 B，时长依次 110、110、150、180ms，播放一次。怪物图不含子弹、酸液、炮弹等飞行物，尚无受击及死亡动作。

## 独立瓦片和完整物件

![原创地形](previews/原创地形.png)

![原创建筑道具](previews/原创建筑道具.png)

![村庄森林物件](previews/村庄森林物件.png)

三套瓦片均按图集内的精确矩形导出，不包含边距与相邻格像素。每套 `tiles.json` 给出 `localId`、`worldGid`、类型、独立 PNG 路径、图集矩形、通行属性和原有动画引用。命名采用 `编号_类型.png`；16 像素版本在 `tiles16/`，32 像素版本在 `tiles32/`。

完整村庄物件位于 `game/assets/resources/tiles/village_forest/objects16/` 和 `objects32/`。`object-templates.json` 保存拼接 GID、层级与阻挡格。树冠的透明包围框不能全部视为碰撞；应使用模板中的树干阻挡格。房屋、森林边缘等图块依照各自属性决定是否可步行或驾车。

当前世界 GID 起点分别为原创 FC 1、村庄森林 1025、当前世界 2049。GID 属于具体地图，独立使用某套图集时应使用 `localId`，不能直接把当前世界 GID 写进其他地图。Tiled 的 `animation.tileid` 同样是图集局部编号。

## 世界地图与水面

![当前世界地图](previews/当前世界地图.png)

使用 Tiled 打开 `game/assets/maps/world_r01_streamed/World_R01.world` 编辑 90 个分块；Cocos 可读取同目录的 TMX，程序化加载使用 `world-manifest.json` 和 `chunk_x_y.json`。每块 32 × 32 格，每格 32 像素。全局 x 向东、y 向南，范围 x=-96…223、y=-96…191，负坐标必须使用向下取整划分分块。

图层、步行/驾车数组、入口、出生点、剧情对象、森林通行、停车点与相邻边界数据均按原文件保留。未加载格保持不可通行；过分块边界继续使用同一个世界状态。锈河镇仍是独立地点，镇内地图参见 `game/assets/maps/r01_fc/Town_RustRiver.tmx`；正式接入时需处理版本与坐标映射，不能把不同版本地图坐标直接混用。

![水面动画](previews/水面动画.gif)

水纹按 A → B → C → B 循环，每步 240ms，一轮 960ms，此时长是项目配置。48 组独立水纹 PNG 同时提供 16 与 32 像素；图集及 `water-animation.json` 位于 `game/assets/resources/maps/water_r01/`。世界 TSJ/TSX 已保留 Tiled animation。水面使用共享时钟，桥梁和前景应在水面上方绘制。

## Cocos 导入与播放

1. 先在目标工程选择需要的类别，将 `game/assets/` 中对应文件夹复制到工程 `assets/` 下；地图应连同同目录 PNG、TSX、TSJ 和数据一起复制。包中未带旧 `.meta`，导入时由目标工程生成 UUID。
2. 像素贴图使用 Nearest，关闭 mipmap、自动裁边、旋转打包和有损缩放。独立帧保持原画布尺寸和共同锚点，使用整数倍缩放。
3. `animation-index.json` 将本批主用人物、车辆、特效和怪物统一成 `actors[].frames` 与 `actors[].animations`。每帧给出相对本包根目录的 `atlas`、`file`、`rect`；动作给出帧名、`durationsMs` 与循环标记。原始 JSON 同时保留，现有项目代码可继续读取原格式。
4. 图集矩形以左上为原点，`pivotTopLeft` 也按左上原点描述；转换到 Cocos `UITransform` 时，锚点为 `(x, 1-y)`。导出新增的战斗和火光预览锚点只是统一读取的约定，特效实际挂点仍使用原始 placement。
5. `integration/CharacterAnimationLoader.ts` 是项目现有人物加载器副本，支持人物 PNG/JSON 和等时长循环。例如加载目录 `characters/animation_delivery_v02/hero`，动作 `escape.down.walk`；它不支持怪物的不等时长攻击。怪物及其他动作应按各帧时长推进播放。

本包提供可导入素材与动画描述，未生成 `.anim`、`.prefab` 或 `.plist`。现有浏览器走查已有部分播放，Cocos 正式场景替换与运行验证仍需在实际场景完成；本次导出没有改动客户端场景或游戏逻辑。

## 备选版本和概念参考

`alternatives/hero_16px_v01/` 保留旧版 16 原生像素、32 工程像素主角，包含 `lab`、`escape`、`home` 三套外观、72 帧、24 段循环；`alternatives/monsters_v01/` 保留旧版六怪物图集和逐帧资源。两者均与主用 v02 分开，不应覆盖同名资源。

`reference/` 保留主角、战车、怪物、营地人物、营地概念图与两张 AI 地形建筑方向稿。它们用于核对设计；概念图的格距与背景不作为可直接切图的工程约束。预览、棋盘底接触表与 GIF 集中在 `previews/`，不放入游戏资源目录。旧地图占位稿、历史 ZIP、过程截图与缓存未重复打包。

## 来源与资源清单

原创 FC 工程地形、村庄森林、人物、战车与怪物按项目原有版本保留。当前世界地形和水纹含 FC《重装机兵》原版像素，原作署名 Crea-Tech / Data East；部分帐篷为项目原创。具体来源沿用 `provenance/original-art-provenance.json`、`provenance/upstream-LICENSE.txt` 和水纹 JSON 中的记录。导出不改变这些资源的来源与权利状态。

`resource-manifest.json` 逐项列出导出文件、字节数、SHA-256、图像尺寸及原项目路径。`validation.json` 记录本次复制一致性、图集切片、像素缩放、动画引用及地图依赖检查。资源总数包含原生/工程两份及图集重复表示，不能当作独立设计数量。
'''
    (OUT / '资源使用说明.md').write_text(md, encoding='utf-8')
    # Simple offline rendering of this same document, with local images and links.
    parts, table, code = [], False, False
    for line in md.splitlines():
        if line.startswith('|'):
            if not table:
                parts.append('<table>'); table = True
            cells = [x.strip() for x in line.strip('|').split('|')]
            if all(re.fullmatch(r'[-: ]+', x) for x in cells):
                continue
            parts.append('<tr>' + ''.join('<td>' + html.escape(x).replace('`', '') + '</td>' for x in cells) + '</tr>')
            continue
        if table:
            parts.append('</table>'); table = False
        match = re.fullmatch(r'!\[(.*?)\]\((.*?)\)', line)
        if match:
            parts.append(f'<figure><img loading="lazy" src="{html.escape(match[2])}" alt="{html.escape(match[1])}"><figcaption>{html.escape(match[1])}</figcaption></figure>')
        elif line.startswith('#'):
            level = len(line) - len(line.lstrip('#'))
            parts.append(f'<h{level}>{html.escape(line.lstrip("# "))}</h{level}>')
        elif line.strip():
            escaped = html.escape(line)
            escaped = re.sub(r'`([^`]+)`', r'<code>\1</code>', escaped)
            parts.append('<p>' + escaped + '</p>')
    if table:
        parts.append('</table>')
    page = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>昨日游戏资源使用说明</title><style>
body{margin:0;background:#f3f1e9;color:#233529;font:16px/1.8 "Microsoft YaHei",sans-serif}main{max-width:1180px;margin:auto;padding:40px}h1{font-size:30px}h2{margin-top:48px;border-bottom:2px solid #8b9f80;padding-bottom:8px}table{width:100%;border-collapse:collapse;font-size:14px;background:#fff}td{border:1px solid #ccd2c4;padding:10px;overflow-wrap:anywhere}tr:first-child{font-weight:bold;background:#e2e9dc}figure{margin:24px 0;padding:16px;background:#fff;border:1px solid #ccd2c4}img{display:block;max-width:100%;max-height:700px;object-fit:contain;margin:auto;image-rendering:pixelated}figcaption{color:#687661;text-align:center}code{background:#e5e9df;padding:2px 4px;overflow-wrap:anywhere;font-size:13px}a{color:#315c3f}@media(max-width:700px){main{padding:16px}table{font-size:12px}}
</style><main>'''
    (OUT / '资源使用说明.html').write_text(page + '\n'.join(parts) + '</main></html>', encoding='utf-8')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for entry in read(ROOT / 'art/animation_delivery/characters.json')['characters']:
        character(entry)
    tank()
    monsters()
    for name in ['world_r01_streamed', 'r01_fc', 'fc_village_forest']:
        copy_tree(ROOT / 'client/assets/maps' / name, GAME / 'maps' / name,
                  {'.png', '.json', '.tmj', '.tmx', '.tsj', '.tsx', '.world'})
    copy_tree(ROOT / 'client/assets/resources/maps/water_r01', GAME / 'resources/maps/water_r01', {'.png', '.json'})
    for src, name, first in [
        ('client/assets/maps/world_r01_streamed/overworld_fc.tsj', 'world_r01', 2049),
        ('client/assets/maps/r01_fc/wasteland_r01.tsj', 'fc_original', 1),
        ('client/assets/maps/fc_village_forest/village_forest.tsj', 'village_forest', 1025)]:
        tiles(ROOT / src, name, first)
    target = GAME / 'resources/tiles/village_forest'
    for folder in ['objects16', 'objects32']:
        copy_tree(ROOT / 'art/fc_village_forest' / folder, target / folder, {'.png'})
    copy(ROOT / 'client/assets/maps/fc_village_forest/object-templates.json', target / 'object-templates.json')
    copy(ROOT / 'client/assets/scripts/game/infrastructure/cocos/CharacterAnimationLoader.ts', OUT / 'integration/CharacterAnimationLoader.ts')
    alternatives()
    preview_files()
    write(OUT / 'animation-index.json', dict(version=1, assetDate='2026-10-27',
        rectOrigin='top-left', pathBase='package-root',
        pivotConvention='top-left normalized; Cocos anchor=(x,1-y)', actors=ACTORS))
    document()
    validate()
    write(OUT / 'validation.json', dict(passed=True, checks=dict(CHECKS),
        actorCount=len(ACTORS), runtimeFrameCount=sum(len(a['frames']) for a in ACTORS),
        clipCount=sum(len(a['animations']) for a in ACTORS), tilesets=TILES,
        cocosScenePlaybackVerified=False))
    inventory = []
    for file in sorted(OUT.rglob('*')):
        if not file.is_file() or file.name == 'resource-manifest.json':
            continue
        entry = dict(path=rel(file), bytes=file.stat().st_size,
                     sha256=hashlib.sha256(file.read_bytes()).hexdigest())
        if rel(file) in COPIES:
            entry['source'] = COPIES[rel(file)]
        if file.suffix == '.png':
            with Image.open(file) as im:
                entry.update(width=im.width, height=im.height, mode=im.mode)
        inventory.append(entry)
    write(OUT / 'resource-manifest.json', dict(assetDate='2026-10-27', exportDate='2026-10-28',
        fileCount=len(inventory), fileCountExcludes='resource-manifest.json', files=inventory))
    archive = OUT.with_suffix('.zip')
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
        for file in sorted(OUT.rglob('*')):
            if file.is_file():
                z.write(file, file.relative_to(OUT.parent))
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        assert len(z.infolist()) == len(inventory) + 1
    print(json.dumps(dict(output=str(OUT), archive=str(archive), archiveBytes=archive.stat().st_size,
        files=len(inventory) + 1, checks=dict(CHECKS)), ensure_ascii=False))


if __name__ == '__main__':
    main()
