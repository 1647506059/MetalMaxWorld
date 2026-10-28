"""Check production files against captured original game frames and audio."""
from pathlib import Path
import hashlib
import json
import re
from PIL import Image
from build_fc_combat import mp3_duration, render_trace_frame

ROOT=Path(__file__).resolve().parents[2]
ART=ROOT/'art/fc_combat'
CLIENT=ROOT/'client/assets/resources/fc_combat'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    manifest=json.loads((ART/'manifest.json').read_text(encoding='utf-8'))
    downloads=json.loads((ART/'downloads/download-manifest.json').read_text(encoding='utf-8'))
    assert manifest['downloadedSheets']==downloads['sheets']
    for sheet in downloads['sheets']:
        path=ART/sheet['file']
        assert path.stat().st_size==sheet['bytes'] and sha(path)==sheet['sha256']
        with Image.open(path) as image:
            assert image.format=='PNG' and list(image.size)==sheet['dimensions']
            image.verify()
    sources={name:json.loads((ART/name).read_text(encoding='utf-8')) for name in manifest['sourceTraces']}
    for name,expected in manifest['sourceTraces'].items():assert sha(ART/name)==expected
    source=sources[manifest['sourceTrace']]
    assert sha(ART/manifest['sourceCatalog'])==manifest['sourceCatalogSha256']
    assert sha(ART/manifest['sourceTrace'])==manifest['sourcePixelsSha256']
    assert len(manifest['sounds'])==53 and len(manifest['frames'])==33
    assert sum(f['hardwareFrames'] for f in manifest['frames'])==66
    assert source['sourceWeaponAnimationTable']['values']==[1,1,1,1,1]
    assert not list((ART/'effects/frames').glob('model-*.png'))
    assert not list((CLIENT/'effects/frames').glob('model-*.png'))
    atlas=Image.open(ART/manifest['atlas']).convert('RGBA')
    opaque_matches=hardware_frames=0
    by_animation={}
    for f in manifest['frames']:
        source=sources[f['sourceTrace']]
        capture={entry['engineFrame']:entry for entry in source['frames']}
        counts=by_animation.setdefault(f['animationId'],dict(opaquePixels=0,gameFrames=0,outputFrames=0))
        counts['outputFrames']+=1
        path=ART/f['file'];im=Image.open(path).convert('RGBA')
        assert im.size==(96,96) and f['anchor']==[48,48] and sha(path)==f['sha256']
        assert hashlib.sha256(im.tobytes()).hexdigest()==f['pixelSha256']
        assert path.read_bytes()==(CLIENT/f['file']).read_bytes()
        x,y,w,h=f['rect'];assert atlas.crop((x,y,x+w,y+h)).tobytes()==im.tobytes()
        assert f['lastEngineFrame']-f['firstEngineFrame']+1==f['hardwareFrames']
        assert abs(f['durationMs']-f['hardwareFrames']*1000/source['fps'])<1e-8
        for engine in range(f['firstEngineFrame'],f['lastEngineFrame']+1):
            assert render_trace_frame(source,capture[engine]).tobytes()==im.tobytes()
            if not capture[engine]['draws']:
                assert im.getbbox() is None
                continue
            # Compare with a visible frame emitted by the original renderer,
            # independently of our transparent sprite composition.
            screen=Image.open(ART/f"{source['referenceDirectory']}/{engine}.png").convert('RGBA')
            count=0
            for py in range(im.height):
                for px in range(im.width):
                    color=im.getpixel((px,py))
                    if color[3]:
                        assert color[:3]==screen.getpixel((px+35,py+32))[:3],(engine,px,py)
                        count+=1
            assert count>0
            opaque_matches+=count;hardware_frames+=1
            counts['opaquePixels']+=count;counts['gameFrames']+=1
    assert by_animation['cannon-hit-01']['opaquePixels']==7701 and hardware_frames==64
    for i,s in enumerate(manifest['sounds'],1):
        path=ART/s['file'];data=path.read_bytes()
        assert s['id']==f'sfx-{i:02}' and sha(path)==s['sha256']
        assert data==(CLIENT/s['file']).read_bytes()
        assert abs(mp3_duration(data)-s['durationSeconds'])<.0002
        assert s['originalAttackUsage'] is None and s['mappingStatus']=='unverified'
    for relative in ['manifest.json',manifest['atlas']]:
        assert (ART/relative).read_bytes()==(CLIENT/relative).read_bytes()
    nsf=(ART/'source/metal-max-with-sfx.nsf').read_bytes();assert nsf[:5]==b'NESM\x1a' and nsf[6]==96
    html=(ART/'preview.html').read_text(encoding='utf-8');assert '__MANIFEST__' not in html
    assert 'id="downloadedSheet"' in html and downloads['sheets'][0]['file'] in html
    inline=re.search(r'const data=(.*?);\nconst \$=',html,re.S)[1]
    assert json.loads(inline.replace('<\\/','</'))==manifest
    assert len(manifest['animations'])==2
    assert {a['effectId'] for a in manifest['animations']}=={1,39}
    assert manifest['coverage']['pendingMainCannonEffectIds']==[5]
    for action in manifest['animations']:
        assert action['sourceTimelineVerified'] and not action['loop']
        frames=[f for f in manifest['frames'] if f['animationId']==action['id']]
        assert [f['frame'] for f in action['frames']]==[f['id'] for f in frames]
        assert Image.open(ART/frames[-1]['file']).convert('RGBA').getbbox() is None
    (ART/'references/pixel-comparison.json').write_text(json.dumps(dict(matchedOpaquePixels=opaque_matches,totalOpaquePixels=opaque_matches,hardwareFrames=hardware_frames,animations=by_animation),indent=2)+'\n')
    print(f'PASS: 2 effects, 33 output frames, 66 hardware frames, {opaque_matches} opaque pixels match 64 game screenshots, 53 audio files and client copies.')


if __name__=='__main__':
    main()
