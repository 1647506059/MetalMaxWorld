"""Add water resources without regenerating terrain, objects or collision."""
import argparse
import hashlib
import json
import zipfile
from datetime import datetime
from PIL import Image
import build_world_r01 as world
import restyle_world_fc as fc
import water_animation as water

RES = world.ROOT / 'client/assets/resources/maps/water_r01'
DELIVERY = world.ART / 'water_animation'


def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def apply():
    sources=json.loads((world.OUT/'source-manifest.json').read_text(encoding='utf-8'))['sha256']
    for name,digest in sources.items():assert sha(world.OUT/name)==digest,'Export stale: '+name
    chunks={p.name:sha(p) for p in world.OUT.glob('chunk_*.json')}
    old=json.loads((world.OUT/'overworld_fc.tsj').read_text(encoding='utf-8'))
    atlas=Image.open(world.OUT/'overworld_fc.png').convert('RGBA')
    backup=world.ART/'history'/('before-water-animation-'+datetime.now().strftime('%Y%m%d-%H%M%S')+'.zip')
    backup.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(backup,'w',zipfile.ZIP_DEFLATED) as z:
        for name in ['overworld_fc.png','overworld_fc.tsj','overworld_fc.tsx','original-art-provenance.json','world-rules.json','world-manifest.json','source-manifest.json']:
            z.write(world.OUT/name,name)
    fc.recipes();fc.use_original_art();fc.write_atlas()
    for tile in old['tiles']:
        i=tile['id'];x=i%16*34+1;y=i//16*34+1
        assert fc.TILES[i][0]==tile['type']
        assert fc.TILES[i][1].resize((32,32),Image.Resampling.NEAREST).tobytes()==atlas.crop((x,y,x+32,y+32)).tobytes()
        assert world.props(fc.TILES[i][2])==tile['properties']
    RES.mkdir(parents=True,exist_ok=True);DELIVERY.mkdir(parents=True,exist_ok=True)
    sheets={size:Image.new('RGBA',(16*(size+2),3*(size+2))) for size in [16,32]}
    frames=[]
    for phase in range(3):
        for mask in range(16):
            im=water.frame(phase,mask)
            entry={'phase':phase,'coastMask':mask,'gid':fc.IDS[f'waterframe_{mask}_{phase}'],'nativeRgbaSha256':hashlib.sha256(im.tobytes()).hexdigest()}
            for size in [16,32]:
                tile=im.resize((size,size),Image.Resampling.NEAREST);name=f'water_{mask:02}_{phase}_{size}px.png';tile.save(RES/name)
                # Extruded 1px borders prevent sampling the adjacent frame.
                border=tile.resize((size+2,size+2),Image.Resampling.NEAREST)
                for y in range(size+2):
                    for x in range(size+2):border.putpixel((x,y),tile.getpixel((min(size-1,max(0,x-1)),min(size-1,max(0,y-1)))))
                sheets[size].alpha_composite(border,(mask*(size+2),phase*(size+2)))
                entry[f'png{size}']=name
            frames.append(entry)
    for size,im in sheets.items():im.save(RES/f'water-atlas-{size}px.png')
    metadata={'version':'water.r01.1','source':water.DATA['source'],'commit':water.DATA['commit'],'sourceSha256':water.SOURCE_SHA,
        'originalArt':water.DATA['originalArt'],'upstreamDataCredit':water.DATA['upstreamDataCredit'],
        'sequence':water.DATA['sequence'],'durationMs':water.DATA['durationMs'],'loopMs':water.DATA['durationMs']*4,
        'timingNote':water.DATA['timingNote'],'coastMask':{'north':1,'east':2,'south':4,'west':8},
        'atlas':{'columns':16,'rows':3,'margin':1,'spacing':2,'order':'row=phase, column=coastMask'},'frames':frames}
    world.dump(RES/'water-animation.json',metadata)
    world.dump(world.OUT/'water-animation.json',{**metadata,'resourceDirectory':'client/assets/resources/maps/water_r01'})
    rules=json.loads((world.OUT/'world-rules.json').read_text(encoding='utf-8'))
    rules['waterAnimation']={'version':'water.r01.1','file':'water-animation.json','sequence':[0,1,2,1],'durationMs':240,'clock':'shared world elapsed milliseconds'}
    world.dump(world.OUT/'world-rules.json',rules)
    world.export()
    assert chunks=={p.name:sha(p) for p in world.OUT.glob('chunk_*.json')},'Runtime chunks changed'
    validate()
    preview()
    doc='''# 首区水面动画资源

三帧水纹，按 A → B → C → B 循环。每帧 240ms，一轮 960ms。
此节奏是本项目的表现配置，并非实测 FC 原版帧时长。
水纹与四向岸边浪花均来自随包记录的参考工程数据；未重新绘制像素。

- 48 个独立组合：3 帧 × 16 岸线遮罩。
- 每个组合提供原生 16×16 与工程用 32×32 PNG，后者为整数近邻放大。
- 两张带 1px 外扩边距的图集；JSON 记录帧序列、遮罩、GID、来源和像素哈希。
- 水面、岸线使用同一时钟。桥梁、植被在水面之上正常绘制。
- overworld_fc.tsj / .tsx 已写入原生 Tiled animation 元数据。
- 旧 133 个图块、全部 90 个地图分块及通行数据保持不变。
- 浏览器地图走查已接入；Cocos 正式场景的实际播放尚未验证。

来源：https://github.com/MetalMaxRemake/metalmax/tree/21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359
原作美术：Crea-Tech / Data East《重装机兵》(FC, 1991)。数据整理：AFoolLove/MetalMaxRe。
'''
    (RES/'README.md').write_text(doc,encoding='utf-8')
    with zipfile.ZipFile(DELIVERY/'water-animation-r01.zip','w',zipfile.ZIP_DEFLATED) as z:
        for p in RES.iterdir():
            if p.is_file() and p.suffix!='.meta':z.write(p,'water_r01/'+p.name)
        for name in ['metal-max-water-animation.json','metal-max-water-reference.cpp']:
            z.write(water.REFERENCE.parent/name,'references/'+name)
        z.write(water.REFERENCE.parent/'metal-max-pixels.json','references/metal-max-pixels.json')
        for name in ['overworld_fc.tsj','overworld_fc.tsx','overworld_fc.png']:z.write(world.OUT/name,'tiled/'+name)
        z.write(DELIVERY/'water-map-preview.gif','water-map-preview.gif')
    world.dump(DELIVERY/'validation.json',{'passed':True,'preservedAtlasSlots':len(old['tiles']),'unchangedRuntimeChunks':len(chunks),'frames':48,'nativeAndScaledPngs':96,'sequence':[0,1,2,1],'loopMs':960,'sourceSha256':water.SOURCE_SHA,'backup':str(backup.relative_to(world.ROOT))})
    print('Water resources delivered; existing atlas slots and all runtime chunks preserved.')


def validate():
    ts=json.loads((world.OUT/'overworld_fc.tsj').read_text(encoding='utf-8'));tiles={t['id']:t for t in ts['tiles']}
    xml=world.ET.parse(world.OUT/'overworld_fc.tsx').getroot();tracks={int(t.attrib['id']):t.find('animation') for t in xml.findall('tile') if t.find('animation') is not None}
    animated=[t for t in tiles.values() if t.get('animation')];assert len(animated)==20==len(tracks)
    assert len({water.frame(p).tobytes() for p in range(3)})==3
    assert list(water.DATA['water'][1])==water.PIXELS['tiles'][15]
    for t in animated:
        a=t['animation'];assert [f['duration'] for f in a]==[240]*4
        assert a[1]==a[3] and len({f['tileid'] for f in a})==3
        assert not any(tiles[f['tileid']].get('animation') for f in a)
        assert [(int(f.attrib['tileid']),int(f.attrib['duration'])) for f in tracks[t['id']]]==[(f['tileid'],f['duration']) for f in a]
    for mask in range(16):
        for phase in range(3):
            a=Image.open(RES/f'water_{mask:02}_{phase}_16px.png').convert('RGBA')
            b=Image.open(RES/f'water_{mask:02}_{phase}_32px.png').convert('RGBA')
            assert a.tobytes()==water.frame(phase,mask).tobytes()
            assert b.tobytes()==a.resize((32,32),Image.Resampling.NEAREST).tobytes()


def preview():
    world.load_tiles();_,chunks,_=world.sources();atlas=Image.open(world.OUT/'overworld_fc.png').convert('RGBA')
    # Actual old bridge and both river banks, composited with every map layer.
    frames=[];x0,y0,w,h=37,33,21,17
    tracks={a['gid']:a['frames'] for ts in world.ATLAS for a in ts.get('animations',[])}
    atlas_images={a['id']:Image.open(world.OUT/a['image']).convert('RGBA') for a in world.ATLAS}
    for step in range(4):
        im=Image.new('RGBA',(w*32,h*32))
        for y in range(h):
            for x in range(w):
                xx,yy=x+x0,y+y0;c=chunks[world.key(xx//32,yy//32)];i=yy%32*32+xx%32
                for layer in world.LAYERS:
                    gid=c['layers'][layer][i]
                    if not gid:continue
                    if gid in tracks:gid=tracks[gid][step]['gid']
                    a=next(a for a in world.ATLAS if a['firstGid']<=gid<a['firstGid']+a['count']);local=gid-a['firstGid'];tx=local%16*34+1;ty=local//16*34+1
                    im.alpha_composite(atlas_images[a['id']].crop((tx,ty,tx+32,ty+32)),(x*32,y*32))
        frames.append(im.convert('RGB'))
    frames[0].save(DELIVERY/'water-map-preview.gif',save_all=True,append_images=frames[1:],duration=240,loop=0,disposal=2,optimize=False)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--apply',action='store_true');parser.add_argument('--verify',action='store_true');args=parser.parse_args()
    if args.apply:apply()
    elif args.verify:validate();print('Water resource validation passed.')
    else:parser.error('Choose --apply or --verify')
