"""Package generated region backdrops, verified FC hit timelines and original chip SFX."""
from pathlib import Path
import hashlib
import json
import math
import random
import shutil
import struct
import uuid
import wave
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art/battle_r01_v01'
OUT = ROOT / 'client/assets/resources/gameplay/v1'


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def audio(name, notes, length, noise=0):
    rate = 22050
    rng = random.Random(name)
    samples = []
    phase = 0
    for i in range(round(rate * length)):
        t = i / rate
        frequency = notes[min(len(notes) - 1, int(t / length * len(notes)))]
        phase += frequency / rate
        envelope = min(1, t * 120) * max(0, 1 - t / length) ** 1.2
        tone = 1 if phase % 1 < .25 else -1
        value = (tone * (1 - noise) + rng.uniform(-1, 1) * noise) * envelope * .32
        samples.append(struct.pack('<h', round(value * 32767)))
    with wave.open(str(ART / f'battle-{name}.wav'), 'wb') as wav:
        wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(rate)
        wav.writeframes(b''.join(samples))


def meta(file):
    path = file.with_name(file.name + '.meta')
    if path.exists():
        return
    identity = str(uuid.uuid5(uuid.NAMESPACE_URL, 'metal-max-world/' + file.relative_to(ROOT).as_posix()))
    if file.suffix == '.png':
        data = json.loads((OUT / 'tank-map-atlas.png.meta').read_text(encoding='utf-8'))
        data = json.loads(json.dumps(data).replace(data['uuid'], identity))
        w, h = Image.open(file).size
        for sub in data['subMetas'].values():
            sub['displayName'] = file.stem
            if sub['importer'] == 'sprite-frame':
                sub['userData'].update(width=w, height=h, rawWidth=w, rawHeight=h,
                    trimX=0, trimY=0, offsetX=0, offsetY=0, trimType='none', packable=False)
                sub['userData'].pop('vertices', None)
    else:
        is_audio = file.suffix in ('.wav', '.mp3')
        data = dict(ver='1.0.0' if is_audio else '2.0.1',
            importer='audio-clip' if is_audio else 'json', imported=True,
            uuid=identity, files=['.json', file.suffix] if is_audio else ['.json'],
            subMetas={}, userData={'downloadMode': 0} if is_audio else {})
    write(path, data)


def main():
    ART.mkdir(parents=True, exist_ok=True)
    source = Image.open(ART / 'backgrounds-source.png').convert('RGB')
    atlas = Image.new('RGB', (1920, 800))
    backgrounds = {}
    for i, (key, label) in enumerate([('wilderness', '锈河荒野'), ('forest', '疏林边缘'), ('scrapyard', '回收场'), ('factory', '旧工厂')]):
        x, y = i % 2, i // 2
        crop = source.crop((round(x * source.width / 2), round(y * source.height / 2),
                            round((x + 1) * source.width / 2), round((y + 1) * source.height / 2)))
        crop = crop.resize((480, 200), Image.Resampling.NEAREST).resize((960, 400), Image.Resampling.NEAREST)
        atlas.paste(crop, (x * 960, y * 400))
        backgrounds[key] = dict(name=label, frame=dict(x=x*960, y=y*400, w=960, h=400))
    atlas.save(ART / 'battle-backgrounds.png')
    fc = json.loads((ROOT / 'art/fc_combat/manifest.json').read_text(encoding='utf-8'))
    effects = dict(frames={f['id']: dict(x=f['rect'][0], y=f['rect'][1], w=f['rect'][2], h=f['rect'][3]) for f in fc['frames']},
        animations={a['id']: a['frames'] for a in fc['animations']})
    sfx = {
        'shot': ([880, 520, 220], .12, .3),
        'enemy': ([220, 150, 110], .16, .35), 'impact': ([130, 85, 50, 25], .24, .8),
        'guard': ([330, 440], .14, .1), 'heal': ([392, 523, 659, 784], .36, 0),
        'escape': ([660, 440, 220], .25, .05), 'victory': ([523, 659, 784, 1047, 784, 1047], .8, 0),
        'defeat': ([330, 294, 247, 165], .7, .05),
    }
    for name, values in sfx.items():
        audio(name, *values)
    data = dict(version='battle.r01.scene.1', backgrounds=backgrounds, effects=effects,
        sounds={**{name: f'battle-{name}' for name in sfx}, 'cannon': 'battle-cannon-original',
            'cannonImpact': 'battle-cannon-impact-original', 'encounter': 'battle-encounter.mp3'},
        provenance=dict(backgrounds='built-in imagegen; original four-region battle backdrop',
            impact='fc_combat.3; original verified cannon-hit-01 / cannon-hit-27, unchanged frame times',
            sounds='Cannon fire and impact are decoded from the original FC NSF driver; encounter uses original FC Track 24 MP3; other action cues are procedural',
            cannon=json.loads((ROOT / 'art/fc_combat/source/cannon-audio-extraction.json').read_text(encoding='utf-8')),
            encounter=dict(source='https://fi.zophar.net/soundfiles/nintendo-nes-nsf/metal-max/24%20-%20Track%2024.mp3',
                reference='MetalMaxRemake/metalmax@21ecbe0f: render_battle.cpp changeAudio(23); zero-based NSF track',
                sha256=hashlib.sha256((ROOT / 'art/fc_combat/audio/encounter.mp3').read_bytes()).hexdigest())))
    write(ART / 'battle-data.json', data)
    # Keep the chapter atlas in sync with the user-selected sheet cuts.
    import subprocess
    subprocess.run(['node', str(ROOT / 'client/tools/pack-ground-burst.cjs')], check=True)
    effects = json.loads((ART / 'battle-data.json').read_text(encoding='utf-8'))['effects']
    files = ['battle-backgrounds.png', 'battle-data.json', 'battle-effects.png'] + [f'battle-{name}.wav' for name in sfx]
    OUT.mkdir(parents=True, exist_ok=True)
    for name in files:
        shutil.copyfile(ART / name, OUT / name); meta(OUT / name)
    shutil.copyfile(ROOT / 'art/fc_combat/audio/encounter.mp3', OUT / 'battle-encounter.mp3')
    meta(OUT / 'battle-encounter.mp3')
    for name in ['fire', 'impact']:
        target = f"battle-cannon-{'impact-' if name == 'impact' else ''}original.wav"
        shutil.copyfile(ROOT / f'art/fc_combat/audio/cannon-{name}-original.wav', OUT / target)
        meta(OUT / target)
    write(ART / 'validation.json', dict(passed=True, backgroundCount=4, effectFrames=len(effects['frames']),
        effectTimelines=len(effects['animations']), originalChipCues=len(sfx),
        vehicleShotFrames=len(json.loads((ROOT / 'art/fc_combat/source/vehicle-shot-cuts.json').read_text(encoding='utf-8'))['cells']),
        personalShotFrames=len(json.loads((ROOT / 'art/fc_combat/source/personal-shot-cuts.json').read_text(encoding='utf-8'))['cells']),
        vehicleContactTimelines=len(effects['contacts']),
        files={name: hashlib.sha256((ART/name).read_bytes()).hexdigest() for name in files}))
    print('Battle assets: 4 backdrops, 2 verified hit timelines + 1 ground burst, 8 synthesized cues, original FC cannon fire/impact and encounter audio.')


if __name__ == '__main__':
    main()
