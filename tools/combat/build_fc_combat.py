"""Build the cannon hit effect from sprite calls captured during rendering.

Original graphics/executor: Crea-Tech / Data East. Capture: JSNES 2.1.0.
Never infer a CHR bank from the PPU state at the end of a frame: the game
switches banks while rendering. Never infer an animation from model ID order.
"""
from pathlib import Path
import hashlib
import json
import shutil

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/fc_combat'
CLIENT = ROOT / 'client/assets/resources/fc_combat'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def dump(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def mp3_duration(data):
    """Check MPEG frame headers and count samples (not container byte size)."""
    pos = 0
    if data[:3] == b'ID3':
        pos = 10 + sum((data[6+i] & 127) << (21-i*7) for i in range(4))
    seconds = 0.0
    count = 0
    while pos + 4 <= len(data):
        h = int.from_bytes(data[pos:pos+4], 'big')
        if h >> 21 != 0x7ff:
            pos += 1
            continue
        version, layer, rate, freq = (h >> 19) & 3, (h >> 17) & 3, (h >> 12) & 15, (h >> 10) & 3
        if version == 1 or layer != 1 or rate in (0, 15) or freq == 3:
            pos += 1
            continue
        sample_rate = (44100, 48000, 32000)[freq] // (1 if version == 3 else 2 if version == 2 else 4)
        bitrate = ((0,32,40,48,56,64,80,96,112,128,160,192,224,256,320) if version == 3 else
                   (0,8,16,24,32,40,48,56,64,80,96,112,128,144,160))[rate] * 1000
        length = (144 if version == 3 else 72) * bitrate // sample_rate + ((h >> 9) & 1)
        if pos + length > len(data):
            break
        seconds += (1152 if version == 3 else 576) / sample_rate
        count += 1
        pos += length
    assert count >= 3, 'No complete MPEG audio frames'
    return round(seconds, 4)


def render_trace_frame(source, frame):
    im = Image.new('RGBA', tuple(source['canvas']))
    # Respect the captured scanline clip and sprite priority on each pixel.
    priorities = [255] * (im.width * im.height)
    for x,y,x1,y1,x2,y2,tile,palette,hflip,vflip,priority in frame['draws']:
        pixels = source['tiles'][tile]['pixels']
        colors = source['palettes'][palette]
        for yy in range(y1,y2):
            for xx in range(x1,x2):
                px,py=x+xx,y+yy
                if not (0<=px<im.width and 0<=py<im.height):
                    continue
                index=pixels[(7-yy if vflip else yy)*8+(7-xx if hflip else xx)]
                pos=py*im.width+px
                if index and priority<=priorities[pos]:
                    im.putpixel((px,py),tuple(colors[index]))
                    priorities[pos]=priority
    return im


def main():
    downloads = json.loads((ART/'downloads/download-manifest.json').read_text(encoding='utf-8'))
    catalog_path = ART/'source/effect-catalog.json'
    catalog = json.loads(catalog_path.read_text(encoding='utf-8'))
    sources = {entry['id']: json.loads((ART/entry['source']).read_text(encoding='utf-8')) for entry in catalog['effects']}
    first_source = sources[catalog['effects'][0]['id']]
    source = first_source
    frames_dir = ART/'effects/frames'
    frames_dir.mkdir(parents=True, exist_ok=True)
    (CLIENT/'audio').mkdir(parents=True, exist_ok=True)
    (CLIENT/'effects/frames').mkdir(parents=True, exist_ok=True)
    groups = []
    by_effect = {}
    for entry in catalog['effects']:
        trace = sources[entry['id']]
        assert trace['canvas']==first_source['canvas'] and trace['anchor']==first_source['anchor']
        local = []
        for raw in trace['frames']:
            image = render_trace_frame(trace, raw)
            if local and local[-1]['image'].tobytes()==image.tobytes():
                local[-1]['hardwareFrames']+=1
                local[-1]['lastEngineFrame']=raw['engineFrame']
            else:
                local.append(dict(image=image,hardwareFrames=1,firstEngineFrame=raw['engineFrame'],lastEngineFrame=raw['engineFrame']))
        for number,group in enumerate(local):
            group.update(animationId=entry['id'],number=number,sourceTrace=entry['source'])
        by_effect[entry['id']]=local
        groups.extend(local)
    size=first_source['canvas'][0]
    atlas=Image.new('RGBA',(8*size,((len(groups)+7)//8)*size))
    review=Image.new('RGB',(8*size,((len(groups)+7)//8)*(size+32)),(24,25,31))
    draw=ImageDraw.Draw(review)
    frames=[]
    for i,group in enumerate(groups):
        im=group['image'];trace=sources[group['animationId']]
        key=f"{group['animationId']}-{group['number']:02}"
        path=frames_dir/f'{key}.png';im.save(path)
        x,y=(i%8)*size,(i//8)*size
        atlas.alpha_composite(im,(x,y));review.paste(im,(x,(i//8)*(size+32)),im)
        duration=group['hardwareFrames']*1000/trace['fps']
        draw.text((x+3,(i//8)*(size+32)+size+2),f"{group['animationId'][-2:]}-{group['number']+1:02} {duration:.1f}ms",fill='white')
        frames.append(dict(id=key,animationId=group['animationId'],sourceTrace=group['sourceTrace'],file=f'effects/frames/{key}.png',resource=f'fc_combat/effects/frames/{key}/spriteFrame',rect=[x,y,size,size],anchor=trace['anchor'],durationMs=duration,hardwareFrames=group['hardwareFrames'],firstEngineFrame=group['firstEngineFrame'],lastEngineFrame=group['lastEngineFrame'],pixelSha256=hashlib.sha256(im.tobytes()).hexdigest(),sha256=digest(path)))
        shutil.copy2(path,CLIENT/'effects/frames'/path.name)
    atlas.save(ART/'effects/fc-effects-atlas.png');review.save(ART/'effects/effects-review.png')
    shutil.copy2(ART/'effects/fc-effects-atlas.png',CLIENT/'effects/fc-effects-atlas.png')
    animations=[]
    for entry in catalog['effects']:
        trace=sources[entry['id']];local=by_effect[entry['id']]
        gif_frames=[]
        for group in local:
            canvas=Image.new('RGBA',(size,size),(24,25,31,255));canvas.alpha_composite(group['image'])
            gif_frames.append(canvas.convert('RGB').resize((size*4,size*4),Image.Resampling.NEAREST))
        gif_frames[0].save(ART/f"effects/{entry['id']}-preview.gif",save_all=True,append_images=gif_frames[1:],duration=[max(10,round(g['hardwareFrames']*100/trace['fps'])*10) for g in local],loop=0,disposal=2)
        reference='references/engine-frame-12856.png' if entry['effectId']==1 else 'references/engine-frames-27/12859.png'
        animations.append(dict(id=entry['id'],label=entry['label'],effectId=entry['effectId'],referenceImage=reference,loop=False,timingStatus='captured-from-original-animation-executor',sourceTimelineVerified=True,weaponMappingVerified=True,scope=trace['scope'],sourceTrace=entry['source'],frames=[dict(frame=f['id'],durationMs=f['durationMs']) for f in frames if f['animationId']==entry['id']]))
    sounds = []
    for n in range(1,54):
        path=ART/'audio'/f'sfx-{n:02}.mp3'
        duration=mp3_duration(path.read_bytes())
        sounds.append(dict(id=f'sfx-{n:02}', sourceLabel=f'SFX {n}', file=f'audio/{path.name}',
                           resource=f'fc_combat/audio/sfx-{n:02}', durationSeconds=duration,
                           bytes=path.stat().st_size, sha256=digest(path),
                           sourceUrl=f'https://fi.zophar.net/soundfiles/nintendo-nes-nsf/metal-max/SFX%20{n}.mp3',
                           originalAttackUsage=None, mappingStatus='unverified'))
        shutil.copy2(path, CLIENT/'audio'/path.name)
    manifest = dict(version='fc-combat.3', date='2026-10-28', game='Metal Max (FC/NES, Japan)',
                    status='engine-traced-cannon-hit-and-unverified-sound-mapping',
                    sourceTrace='source/cannon-hit-engine-trace.json',
                    sourceCatalog='source/effect-catalog.json',sourceCatalogSha256=digest(catalog_path),
                    sourceTraces={entry['source']:digest(ART/entry['source']) for entry in catalog['effects']},
                    sourcePixelsSha256=digest(ART/'source/cannon-hit-engine-trace.json'),
                    downloadedSheets=downloads['sheets'],
                    coverage=dict(downloadedSfx=53, preservedNsfTracks=96,
                                  downloadedAttackSheet=True, allExplosionAnimationsVerified=False,
                                  otherArchiveExpectedWav=65, otherArchiveDownloadedWav=0,
                                  allAttackSoundsVerified=False, cannonHitTimelineVerified=True,cannonFullAttackVerified=False,mainCannonEffectIds=sorted(set(catalog['mainCannonAnimationTable']['values'])),readyMainCannonEffectIds=[e['effectId'] for e in catalog['effects']],pendingMainCannonEffectIds=[e['effectId'] for e in catalog['pending']]),
                    sources=[dict(url='https://www.zophar.net/music/nintendo-nes-nsf/metal-max', role='53 numbered MP3 SFX'),
                             dict(url='https://github.com/AFoolLove/MetalMaxRe',role='original game data and weapon animation table'),
                             dict(url='https://github.com/bfirsh/jsnes',role='2.1.0 original animation executor capture'),
                             dict(url='https://github.com/MetalMaxRemake/metalmax/tree/21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359', role='96-track NSF snapshot'),
                             dict(url='https://sounds.spriters-resource.com/nes/metalmax/asset/398397/', role='65-WAV archive; download blocked'),
                             dict(url='https://www.spriters-resource.com/nes/metalmax/asset/252912/', role='complete original attack sheet downloaded; see downloadedSheets')],
                    frameCanvas=source['canvas'], anchor=source['anchor'],fps=source['fps'],atlas='effects/fc-effects-atlas.png', frames=frames,
                    animations=animations, sounds=sounds,
                    notes=['Captured during sprite rendering with dynamic CHR selection, hardware scanline clipping, flipping and priority.',
                           'Timeline and fixed anchor come from engine replay; adjacent identical frames retain their full duration.',
                           'Only catalog entries with verified rendering context are active; unresolved effect 05 is not published. Invalid v1 combinations remain archived.',
                           'SFX numbering is the Zophar archive numbering, not a confirmed game sound ID.',
                           'Character/monster/weapon assignments remain unverified; no guessed default bindings.'])
    dump(ART/'manifest.json', manifest)
    shutil.copy2(ART/'manifest.json', CLIENT/'manifest.json')
    template=(ROOT/'tools/combat/preview.template.html').read_text(encoding='utf-8')
    (ART/'preview.html').write_text(template.replace('__MANIFEST__',json.dumps(manifest,ensure_ascii=False).replace('</','<\\/')),encoding='utf-8')
    print(f"Built {len(frames)} engine-traced effect frames ({sum(f['hardwareFrames'] for f in frames)} hardware frames); {len(sounds)} MP3 files.")


if __name__ == '__main__':
    main()
