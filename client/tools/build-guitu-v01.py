"""Package the user's selected Guitu V01 design as reproducible game sprites.

Imagegen supplies the five transparent source poses. This exporter only cuts,
nearest-samples and packs them, and animates tread pixels / whole-hull recoil.
"""
from pathlib import Path
import base64
import hashlib
import json
import shutil
import uuid
import zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/region01_design/animations/tank_guitu_v01'
PREFIX = 'tank-guitu-v01'
HEADINGS = ['down', 'left', 'right', 'up']


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def cutout(source, rect):
    """Preserve the generated source; threshold only production alpha/halo."""
    im = source.crop(rect).convert('RGBA')
    alpha = im.getchannel('A').point(lambda a: 255 if a >= 224 else 0)
    im.putalpha(alpha)
    points = {(x,y) for y in range(im.height) for x in range(im.width) if alpha.getpixel((x,y))}
    parts = []
    while points:
        seed = points.pop(); pending = [seed]; component = []
        while pending:
            x,y = pending.pop(); component.append((x,y))
            for dx in [-1,0,1]:
                for dy in [-1,0,1]:
                    point = (x+dx,y+dy)
                    if point in points: points.remove(point); pending.append(point)
        parts.append(component)
    assert parts, rect
    mask = Image.new('L',im.size)
    for point in max(parts,key=len): mask.putpixel(point,255)
    im.putalpha(mask)
    box = mask.getbbox()
    assert box, rect
    return im.crop(box)


def canonical_poses(source):
    # Exact layout requested in the imagegen source-sheet brief.
    front_rear = Image.open(ART/'source-sheets/front-rear-locked-source.png').convert('RGBA')
    crops = {heading: cutout(front_rear if heading in ['up','down'] else source,
                            (i * 384, 0, (i + 1) * 384, 512))
             for i, heading in enumerate(['up', 'right', 'down', 'left'])}
    poses = {}
    for heading, crop in crops.items():
        # Author each map direction on the same coarse 16px logical grid as
        # the user's FC reference, then integer-double for production sampling.
        scale = min(14/crop.width,14/crop.height)
        size = (max(1,round(crop.width*scale)),max(1,round(crop.height*scale)))
        out = Image.new('RGBA',(16,16))
        out.alpha_composite(crop.resize(size,Image.Resampling.NEAREST),((16-size[0])//2,(16-size[1])//2))
        palette=[(10,13,7),(61,69,17),(122,132,30),(211,207,89)]
        for y in range(16):
            for x in range(16):
                red,green,blue,alpha=out.getpixel((x,y))
                if alpha:
                    rgb=min(palette,key=lambda p:(p[0]-red)**2+(p[1]-green)**2+(p[2]-blue)**2)
                    out.putpixel((x,y),(*rgb,255))
        poses[heading]=out.resize((32,32),Image.Resampling.NEAREST)
    # Map perspective iterations must not alter the already-selected battle pose.
    battle_source = Image.open(ART/'source-sheets/battle-locked-source.png').convert('RGBA')
    crop = cutout(battle_source, (0, 512, 1536, 1024))
    scale = min(88 / crop.width, 49 / crop.height)
    size = (max(1, round(crop.width * scale)), max(1, round(crop.height * scale)))
    battle = Image.new('RGBA', (96, 64))
    battle.alpha_composite(crop.resize(size, Image.Resampling.NEAREST), (93 - size[0], 61 - size[1]))
    return poses, battle


def track_bands(heading, image):
    # Tread strips only. The opaque silhouette and turret never change phase.
    l, t, r, b = image.getbbox()
    if heading in ['up', 'down']:
        start = t + round((b - t) * (0.4 if heading == 'up' else 0.2)/2)*2
        length = max(4, round((b - t) * 0.4/2)*2)
        return [dict(x=l + 2, y=start, w=2, h=min(length, b - start - 2)),
                dict(x=r - 4, y=start, w=2, h=min(length, b - start - 2))]
    # A true side elevation exposes a horizontal track at the bottom, not at
    # the roofline. Never animate turret or side-armor pixels as tread texture.
    start = l + (2 if heading == 'right' else 6)
    length = max(4, r - l - 8)
    return [dict(x=start, y=b - 8, w=length, h=2),
            dict(x=start, y=b - 4, w=length, h=2)]


def tread_phase(base, heading, bands):
    out = base.copy()
    vertical = heading in ['up', 'down']
    for band in bands:
        for cross in range(band['w'] if vertical else band['h']):
            points = [(band['x'] + (cross if vertical else i), band['y'] + (i if vertical else cross))
                      for i in range(band['h'] if vertical else band['w'])]
            points = [p for p in points if base.getpixel(p)[3] == 255]
            if len(points) < 2:
                continue
            sign = -1 if heading in ['up', 'left'] else 1
            colors = [base.getpixel(p) for p in points]
            for i, p in enumerate(points):
                out.putpixel(p, colors[(i - sign*2) % len(points)])
    assert out.getchannel('A').tobytes() == base.getchannel('A').tobytes()
    assert out.tobytes() != base.tobytes(), f'{heading}: tread strip needs visible texture'
    return out


def build():
    source_path = ART / 'source-sheets/tank-poses.png'
    source = Image.open(source_path).convert('RGBA')
    assert source.size == (1536, 1024)
    assert source.getchannel('A').getextrema()[0] == 0
    poses, battle = canonical_poses(source)
    frames, clips, bands = {}, {}, {}
    for heading, image in poses.items():
        bands[heading] = track_bands(heading, image)
        pair = [image, tread_phase(image, heading, bands[heading])]
        names = []
        for phase, frame in enumerate(pair):
            name = f'{heading}.drive.{phase}'; frames[name] = frame; names.append(name)
        clips[f'{heading}.drive'] = dict(frames=names, durationsMs=[100, 100], loop=True)
        clips[f'{heading}.idle'] = dict(frames=[names[0]], durationsMs=[200], loop=True)
    for i, recoil in enumerate([0, 2, 1, 0]):
        out = Image.new('RGBA', battle.size); out.alpha_composite(battle, (recoil, 0))
        frames[f'battle.left.fire.{i}'] = out
    clips['battle.left.idle'] = dict(frames=['battle.left.fire.0'], durationsMs=[440], loop=True)
    clips['battle.left.fire'] = dict(frames=[f'battle.left.fire.{i}' for i in range(4)],
                                    durationsMs=[100, 100, 100, 140], loop=False)
    records = {}
    for group, size in [('map', (32, 32)), ('battle', (96, 64))]:
        items = [(k, v) for k, v in frames.items() if k.startswith('battle.') == (group == 'battle')]
        atlas = Image.new('RGBA', ((size[0] + 2) * 4, (size[1] + 2) * ((len(items) + 3) // 4)))
        for i, (name, image) in enumerate(items):
            x, y = i % 4 * (size[0] + 2) + 1, i // 4 * (size[1] + 2) + 1
            atlas.alpha_composite(image, (x, y))
            for folder, scale in [('native', 1), ('x2', 2)]:
                path = ART / f'frames/{folder}/{name}.png'; path.parent.mkdir(parents=True, exist_ok=True)
                image.resize((image.width * scale, image.height * scale), Image.Resampling.NEAREST).save(path)
            records[name] = dict(atlas=f'{PREFIX}-{group}-atlas.png', nativeAtlas=f'{PREFIX}-{group}-atlas-native.png',
                frame=dict(x=x*2,y=y*2,w=size[0]*2,h=size[1]*2),
                nativeFrame=dict(x=x,y=y,w=size[0],h=size[1]),
                file=f'frames/x2/{name}.png',nativeFile=f'frames/native/{name}.png',trimmed=False,rotated=False,
                pixelSha256=hashlib.sha256(image.tobytes()).hexdigest())
        atlas.save(ART / f'{PREFIX}-{group}-atlas-native.png')
        atlas.resize((atlas.width*2,atlas.height*2),Image.Resampling.NEAREST).save(ART / f'{PREFIX}-{group}-atlas.png')
    metadata = dict(id='tank_r01',version='tank.guitu.design-v01.1',equipment='initial_main_cannon_only',
        logicalFootprint=[2,2],directions=HEADINGS,frames=records,animations=clips,
        meta=dict(tool='built-in imagegen',designReference='art/region01_design/tank_starter_design_v01/tank-starter-design-v01-draft.png',
            selectedDesign='Long barrel, low hull, four road wheels: user-selected first draft.',
            mapProjection='directional-pixel-perspective',mapFrontRearElevationDegrees=60,
            mapViewProjections=dict(up='raised-rear-view',down='raised-front-view',
                                    left='full-side-elevation',right='full-side-elevation'),mapAnimationMode='source-frames',
            mapLogicalPixels=16,mapPaletteSize=4,
            mapPhaseConstruction='Preserve the base pose and alpha silhouette; cycle only opaque tread-strip pixels.',
            mapTrackBands=bands,filter='nearest',mipmaps=False,alphaLevels=[0,255],runtimeScale=2,
            battleContact=dict(x=30,y=60,w=60,nativeWidth=96,nativeHeight=64),battleMuzzle=dict(x=5,y=37),
            sourceSha256=hashlib.sha256(source_path.read_bytes()).hexdigest(),
            battleSourceSha256=hashlib.sha256((ART/'source-sheets/battle-locked-source.png').read_bytes()).hexdigest(),
            mapFrontRearSourceSha256=hashlib.sha256((ART/'source-sheets/front-rear-locked-source.png').read_bytes()).hexdigest(),
            processing='Threshold source alpha at 224, nearest-neighbor sampling, fixed canvases and two tread phases. Battle recoil translates the whole tank by 0/2/1/0 pixels.',
            displayMapSize=32,movementRepeatMs=280,mapAnimationRate=.5))
    write(ART / f'{PREFIX}.animations.json',metadata)
    write(ART / 'validation.json',dict(passed=True,frames=len(frames),animations=len(clips),
        sourceSheetSha256=metadata['meta']['sourceSha256'],binaryAlpha=True,stableMapSilhouettes=True,
        treadOnlyChanges=True,allHeadingsInsideOneCell=True,nativeWindowsVerified=False))
    return metadata, frames


def preview(metadata, frames):
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',22)
    small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',17)
    board = Image.new('RGBA',(1000,640),'#21362b'); draw=ImageDraw.Draw(board)
    draw.text((24,16),'归途 V01 · 用户选定初稿 · 地图立体俯视 / 战斗侧视',font=font,fill='#f1e2b5')
    for i,(heading,label)in enumerate(zip(HEADINGS,['朝下','朝左','朝右','朝上'])):
        board.alpha_composite(frames[f'{heading}.drive.0'].resize((128,128),Image.Resampling.NEAREST),(30+i*245,65))
        draw.text((65+i*245,200),label,font=small,fill='#f1e2b5')
    board.alpha_composite(frames['battle.left.fire.0'].resize((576,384),Image.Resampling.NEAREST),(210,200))
    board.save(ART/f'{PREFIX}-review.png')
    gifs=[]
    for phase in range(2):
        image=Image.new('RGBA',(640,160),'#21362b')
        for i,heading in enumerate(HEADINGS):
            image.alpha_composite(frames[f'{heading}.drive.{phase}'].resize((128,128),Image.Resampling.NEAREST),(i*160+16,16-phase*8))
        gifs.append(image.convert('RGB'))
    gifs[0].save(ART/f'{PREFIX}-drive.gif',save_all=True,append_images=gifs[1:],duration=200,loop=0)
    data=dict(metadata,images={p.name:'data:image/png;base64,'+base64.b64encode(p.read_bytes()).decode()for p in ART.glob('*-atlas.png')})
    template=(ROOT/'art/region01_design/animations/tank_fc_original/preview.html').read_text(encoding='utf-8')
    start=template.index('const d=');end=template.index(',images={}',start)
    template=template[:start]+'const d='+json.dumps(data,ensure_ascii=False)+template[end:]
    template=template.replace('FC 原版初始坦克','归途 V01 用户选定初稿').replace('直接提取原版像素和色板。地图使用原版两帧切换，战斗后坐为原图整体位移。','按选定初稿制作，地图四向使用有体积的立体俯视，履带两帧，战斗为侧视后坐。地图一格显示，行驶动作半速。')
    (ART/'preview.html').write_text(template,encoding='utf-8')


def publish(metadata):
    target=ROOT/'client/assets/resources/vehicles/tank_guitu_v01';target.mkdir(parents=True,exist_ok=True)
    template=json.loads((ROOT/'client/assets/resources/gameplay/v1/tank-map-atlas.png.meta').read_text(encoding='utf-8'))
    for src in ART.rglob('*'):
        rel=src.relative_to(ART)
        if not src.is_file() or not ('frames'in rel.parts or '-atlas'in src.name or src.name.endswith('.animations.json')):continue
        dest=target/rel;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dest)
        meta=dest.with_name(dest.name+'.meta')
        if meta.exists():continue
        identity=str(uuid.uuid5(uuid.NAMESPACE_URL,'metal-max-world/'+dest.relative_to(ROOT).as_posix()))
        if src.suffix=='.png':
            m=json.loads(json.dumps(template).replace(template['uuid'],identity));w,h=Image.open(src).size
            for sub in m['subMetas'].values():
                sub['displayName']=src.stem
                if sub['importer']=='sprite-frame':
                    sub['userData'].update(width=w,height=h,rawWidth=w,rawHeight=h,trimX=0,trimY=0,offsetX=0,offsetY=0,trimType='none',packable=False);sub['userData'].pop('vertices',None)
        else:m=dict(ver='1.0.0',importer='json',imported=True,uuid=identity,files=['.json'],subMetas={},userData={})
        write(meta,m)
    with zipfile.ZipFile(ROOT/'exports/tank-guitu-v01.zip','w',zipfile.ZIP_DEFLATED)as archive:
        for src in sorted(ART.rglob('*')):
            if src.is_file():archive.write(src,Path('tank_guitu_v01')/src.relative_to(ART))


if __name__=='__main__':
    metadata,frames=build();preview(metadata,frames);publish(metadata)
    print(json.dumps(dict(version=metadata['version'],frames=len(frames),bands=metadata['meta']['mapTrackBands']),ensure_ascii=False))
