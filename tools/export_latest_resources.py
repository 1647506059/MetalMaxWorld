"""Package the active map tiles and the approved Guitu HD art and generation reference."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import zipfile

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'art/region01_design/animations/tank_guitu_hd_v03'
WORLD = ROOT / 'client/assets/maps/world_r01_streamed'
FONT = 'C:/Windows/Fonts/msyh.ttc'
PACKAGE = 'latest-game-resources'
MAP_ARCHIVE = 'latest-map-tiles'
TANK_ARCHIVE = 'tank-guitu-hd-v03'


def read(p):
    return json.loads(p.read_text(encoding='utf-8'))


def write(p, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)


def export_tiles(package):
    target = package / 'maps/latest'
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
    contact.save(package / 'latest-tiles-review.png')


def finish_package(package):
    vehicle = package / 'vehicles' / ART.name
    shutil.copytree(ART, vehicle)
    for name in ('parts/chassis.png', 'chassis-generation-prompt.txt', 'layers.js',
                 'preview.html', 'map-preview.html', 'map/hd-atlas.png'):
        if not (vehicle / name).is_file():
            raise FileNotFoundError(vehicle / name)
    with Image.open(vehicle / 'parts/chassis.png') as chassis:
        if chassis.size != (134, 140) or chassis.mode != 'RGBA':
            raise ValueError('The approved chassis must be a 134 × 140 RGBA layer.')
    copy(ROOT / 'art/characters/hero_r01/animation_v02/hero-r01-contact-sheet.png',
         package / 'reference/latest-hero-style.png')

    tiles = read(package / 'maps/latest/tiles.json')
    description = f"""# 最新地图瓦片与归途高清定稿

## 归途高清战车

[车体定稿与生成规则](vehicles/{ART.name}/README.md) · [透明车体模板](vehicles/{ART.name}/parts/chassis.png) · [车体生成提示词](vehicles/{ART.name}/chassis-generation-prompt.txt)

[战斗换装预览](vehicles/{ART.name}/preview.html) · [大世界行驶预览](vehicles/{ART.name}/map-preview.html)

## 地图瓦片

[瓦片目录](maps/latest/tiles.json) 记录 {tiles['count']} 格瓦片，其中 {tiles['directlyUsedTileCount']} 格被地图直接引用。[图集总览](latest-tiles-review.png)

| 文件 | 用途 |
| --- | --- |
| `maps/latest/tiles32/`、`tiles16/` | 同一瓦片的 32×32 工程图和 16×16 原生图，文件名带局部编号和类型 |
| `maps/latest/overworld_fc.png` | 544×408 的完整图集 |
| `maps/latest/overworld_fc.tsj`、`.tsx` | Tiled 瓦片定义及水面动画 |
| `maps/latest/tiles.json` | 局部编号、当前世界 GID、通行属性与动画引用 |
| `maps/latest/water-animation.json` | 水纹 A→B→C→B，共享时钟，每步 240 毫秒 |

图集每行 16 格，单格 32 像素，边距 1 像素，格间隔 2 像素。裁切起点为 `x=1+列×34`、`y=1+行×34`。当前世界的 firstgid 为 {tiles['currentWorldFirstGid']}，移入其他地图时按该地图的 firstgid 加上局部编号。瓦片采用最近邻采样，关闭 mipmap、自动裁边和旋转打包。

地图与水纹包含 FC《重装机兵》原版像素，部分帐篷为项目原创。[来源记录](maps/latest/original-art-provenance.json) · [许可证](maps/latest/upstream-LICENSE.txt)

[导出清单](resource-manifest.json) 收录随包文件的 SHA-256。角色风格对照见[主角图集](reference/latest-hero-style.png)。
"""
    (package / '资源说明.md').write_text(description, encoding='utf-8')
    write(package / 'validation.json', dict(tileset=tiles['tileset'], tileCount=tiles['count'],
          usedBaseTiles=tiles['directlyUsedTileCount'], tankDirectory=vehicle.relative_to(package).as_posix(),
          chassisSize=[134, 140], chassisSha256=hashlib.sha256((vehicle / 'parts/chassis.png').read_bytes()).hexdigest()))
    files = [dict(path=p.relative_to(package).as_posix(), bytes=p.stat().st_size,
                  sha256=hashlib.sha256(p.read_bytes()).hexdigest())
             for p in sorted(package.rglob('*')) if p.is_file()]
    write(package / 'resource-manifest.json', dict(version='latest.tiles-and-tank.2', files=files))


def make_archive(path, folder):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as archive:
        for file in sorted(folder.rglob('*')):
            if file.is_file():
                archive.write(file, Path(path.stem) / file.relative_to(folder))
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            raise ValueError(f'Invalid ZIP: {path.name}')


def publish(exports, keep_exported_maps=False):
    exports.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='.publish-', dir=exports) as workdir:
        work = Path(workdir)
        package = work / PACKAGE
        map_tiles = package / 'maps/latest'
        previous = exports / PACKAGE
        if keep_exported_maps:
            shutil.copytree(previous / 'maps/latest', map_tiles)
            shutil.copy2(previous / 'latest-tiles-review.png', package / 'latest-tiles-review.png')
        else:
            export_tiles(package)
        finish_package(package)
        outputs = [PACKAGE, f'{PACKAGE}.zip', f'{TANK_ARCHIVE}.zip']
        make_archive(work / f'{PACKAGE}.zip', package)
        make_archive(work / f'{TANK_ARCHIVE}.zip', package / 'vehicles' / ART.name)
        if not keep_exported_maps or not (exports / f'{MAP_ARCHIVE}.zip').exists():
            make_archive(work / f'{MAP_ARCHIVE}.zip', map_tiles)
            outputs.append(f'{MAP_ARCHIVE}.zip')

        # Stage all artifacts first. Restore the last publication if a file is locked.
        backup = work / 'previous'
        backup.mkdir()
        installed = []
        saved = []
        try:
            for name in outputs:
                if (exports / name).exists():
                    (exports / name).rename(backup / name)
                    saved.append(name)
                (work / name).rename(exports / name)
                installed.append(name)
        except OSError:
            for name in reversed(installed):
                (exports / name).rename(work / name)
            for name in reversed(saved):
                (backup / name).rename(exports / name)
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--keep-exported-maps', action='store_true',
                        help='Reuse the published map tiles, catalog image and existing map-only ZIP.')
    args = parser.parse_args()
    publish(ROOT / 'exports', args.keep_exported_maps)
