"""Extract imagegen v05 source poses, build pixel atlases, preview and client copies.

Generated poses are extracted without repainting. Map motion uses runtime tread patches. Run from any working directory.
"""
from pathlib import Path
from collections import Counter
import base64
import hashlib
import json
import shutil
import subprocess
import uuid
import zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/region01_design/animations/tank_r01_v05'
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
    source = Image.open(ART / 'source-sheets/tank-poses.png').convert('RGBA')
    # Explicit grid cells retain thin vertical gun barrels that a row-count
    # detector would trim away. Threshold only the generated transparency.
    rows = [[rect] * 4 for rect in [(60, 150, 320, 550), (370, 150, 750, 550),
                                     (790, 150, 1170, 550), (1220, 150, 1490, 550)]]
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
    battle_source = source
    battle_rows = [[(i * 384, 640, (i + 1) * 384, 1024) for i in range(4)]]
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
            records[key] = dict(atlas=f'tank-r01-v05-{prefix}-atlas.png',
                nativeAtlas=f'tank-r01-v05-{prefix}-atlas-native.png',
                frame=dict(x=x * 2, y=y * 2, w=cell[0] * 2, h=cell[1] * 2),
                nativeFrame=dict(x=x, y=y, w=cell[0], h=cell[1]),
                file=f'frames/x2/{key}.png', nativeFile=f'frames/native/{key}.png',
                pivotTopLeft=dict(x=0.5, y=0.85 if prefix == 'map' else 0.95),
                trimmed=False, rotated=False)
        native.save(ART / f'tank-r01-v05-{prefix}-atlas-native.png')
        native.resize((native.width * 2, native.height * 2), Image.Resampling.NEAREST).save(
            ART / f'tank-r01-v05-{prefix}-atlas.png')
    metadata = dict(id='tank_r01', version='tank.r01.fc-starter.5',
        equipment='initial_main_cannon_only', directions=['down', 'left', 'right', 'up'],
        logicalFootprint=[2, 2], frames=records, animations=clips,
        meta=dict(designReference='art/region01_design/animations/tank_r01_v05/references/fc-metal-max-sprites-reference.jpg',
                  styleReference='art/characters/hero_r01/animation_v02/hero-r01-atlas-native.png',
                  tool='built-in image_gen', filter='nearest', mipmaps=False,
                  mapProjection='orthographic-top-down', battleProjection='side-view',
                  battleContact=dict(x=33, y=60, w=52, nativeWidth=96, nativeHeight=64),
                  trackMotion=dict(nativeSize=32, stepMs=60, bands={
                      'down': [dict(x=8, y=7, w=2, h=16), dict(x=22, y=7, w=2, h=16)],
                      'left': [dict(x=10, y=7, w=16, h=2), dict(x=10, y=22, w=16, h=2)],
                      'right': [dict(x=6, y=7, w=16, h=2), dict(x=6, y=22, w=16, h=2)],
                      'up': [dict(x=8, y=9, w=2, h=16), dict(x=22, y=9, w=2, h=16)],
                  }),
                  alphaLevels=[0, 255], runtimeScale=2, sourceRects=rect_records,
                  processing='Extract generated artwork; map rendering holds idle frame armor fixed and scrolls only the configured track texture bands using TankTrackMotion.ts. Battle retains fixed contact baseline and hull-local contact metadata; no baked cast shadow. Nearest native sampling and alpha threshold 192.',
                  scope='Initial equipment only; four-direction idle/drive and left battle idle/main-gun recoil. No autocannon upgrade, muzzle flash, hit or death.',
                  cocosSceneVerified=False, artApproval='candidate for review'))
    write(ART / 'tank-r01-v05.animations.json', metadata)
    return metadata, frames, battle_frames


def tank_preview(metadata, frames, battle):
    font = ImageFont.truetype(FONT, 22)
    small = ImageFont.truetype(FONT, 17)
    board = Image.new('RGBA', (1000, 680), '#1d3028')
    d = ImageDraw.Draw(board)
    d.text((24, 16), '归途战车 v05 · FC 初始轻坦参考 · 地图四向俯视', font=font, fill='#f2dfad')
    for i, (direction, label) in enumerate(zip(['down', 'left', 'right', 'up'], ['俯视 / 朝下', '俯视 / 朝左', '俯视 / 朝右', '俯视 / 朝上'])):
        board.alpha_composite(frames[f'{direction}.drive.0'].resize((192, 192), Image.Resampling.NEAREST), (i * 244 + 24, 64))
        d.text((i * 244 + 48, 265), label, font=small, fill='#d9d9bd')
    hero = Image.open(ROOT / 'art/characters/hero_r01/animation_v02/frames/x2/escape.down.idle.0.png').convert('RGBA')
    board.alpha_composite(hero.resize((128, 128), Image.Resampling.NEAREST), (35, 400))
    board.alpha_composite(frames['down.drive.0'].resize((128, 128), Image.Resampling.NEAREST), (185, 400))
    d.text((28, 550), '与最新主角同为 32px 原生 / 64px 工程', font=small, fill='#d9d9bd')
    board.alpha_composite(battle['battle.left.fire.0'].resize((480, 320), Image.Resampling.NEAREST), (485, 300))
    d.text((505, 645), '战斗侧视 · 初始单主炮 / 空副炮座', font=small, fill='#d9d9bd')
    board.save(ART / 'tank-r01-v05-review.png')
    data = dict(metadata)
    data['images'] = {}
    for p in ART.glob('*atlas.png'):
        data['images'][p.name] = 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
    labels = {'down': '朝下', 'left': '朝左', 'right': '朝右', 'up': '朝上',
              'drive': '行驶', 'idle': '待机', 'battle': '战斗', 'fire': '主炮后坐'}
    options = ''.join(f'<option value="{k}">{" · ".join(labels[x] for x in k.split("."))}</option>' for k in metadata['animations'])
    compiler = "const fs=require('node:fs'),ts=require('typescript');process.stdout.write(ts.transpileModule(fs.readFileSync('assets/scripts/game/presentation/shared/TankTrackMotion.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2019}}).outputText)"
    runtime = subprocess.run(['node', '-e', compiler], cwd=ROOT / 'client',
        check=True, capture_output=True, text=True).stdout
    copy(ROOT / 'client/assets/scripts/game/presentation/shared/TankTrackMotion.ts',
        ART / 'integration/TankTrackMotion.ts')
    (ART / 'integration/tank-track-motion.cjs').write_text(runtime, encoding='utf-8')
    # Render an animation preview with the exact compositor used by the game.
    native_bases = {direction: dict(x=0, y=0, w=32, h=32) for direction in metadata['directions']}
    renderer = runtime + '\nconst m=' + json.dumps(metadata['meta']['trackMotion'])
    renderer += ';const b=' + json.dumps(native_bases)
    renderer += ';process.stdout.write(JSON.stringify(Array.from({length:16},(_,i)=>Object.fromEntries(Object.keys(b).map(d=>[d,exports.tankTrackPatches(b[d],m,d,i*m.stepMs)])))));'
    phases = json.loads(subprocess.run(['node', '-e', renderer], cwd=ROOT / 'client',
        check=True, capture_output=True, text=True).stdout)
    gif_frames = []
    for i, phase in enumerate(phases):
        image = Image.new('RGBA', (768, 230), '#1d3028')
        for j, direction in enumerate(metadata['directions']):
            base = frames[f'{direction}.drive.0']
            rendered = base.copy()
            for patch in phase[direction]:
                s, t = patch['source'], patch['target']
                rendered.paste(base.crop((s['x'], s['y'], s['x'] + s['w'], s['y'] + s['h'])), (t['x'], t['y']))
            image.alpha_composite(rendered.resize((160, 160), Image.Resampling.NEAREST), (j * 192 + 16, 20))
        gif_frames.append(image.convert('RGB'))
    # One shared palette also prevents GIF quantization from flickering armor.
    palette = gif_frames[0].quantize(colors=256)
    gif_frames = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in gif_frames]
    gif_frames[0].save(ART / 'tank-r01-v05-drive.gif', save_all=True,
        append_images=gif_frames[1:], duration=60, loop=0, optimize=False)
    template = (ROOT / 'client/tools/preview/tank-tracks.html').read_text(encoding='utf-8')
    page = template.replace('v04', 'v05').replace('__OPTIONS__', options).replace('__DATA__', json.dumps(data, ensure_ascii=False))
    page = page.replace('__TRACK_RUNTIME__', runtime)
    (ART / 'preview.html').write_text(page, encoding='utf-8')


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
    target = ROOT / 'client/assets/resources/vehicles/tank_r01_v05'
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
    archive = ROOT / 'exports/tank-r01-v05.zip'
    archive.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as package:
        for file in sorted(ART.rglob('*')):
            if file.is_file() and not file.name.startswith('draft-'):
                package.write(file, Path('tank_r01_v05') / file.relative_to(ART))
    with zipfile.ZipFile(archive) as package:
        assert package.testzip() is None


def main():
    metadata, frames, battle = build_tank()
    tank_preview(metadata, frames, battle)
    verify_tank(metadata)
    for direction in metadata['directions']:
        assert metadata['animations'][f'{direction}.idle']['frames'] == [f'{direction}.drive.0']
    publish_client(metadata)
    print(json.dumps(read(ART / 'validation.json'), ensure_ascii=False))


if __name__ == '__main__':
    main()
