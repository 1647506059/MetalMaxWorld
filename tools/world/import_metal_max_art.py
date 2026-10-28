"""Decode publicly documented FC pixel arrays without running upstream code.

Source: MetalMaxRemake/metalmax, commit 21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359.
The source project's data is credited to AFoolLove/MetalMaxRe. Original game
art remains credited to Crea-Tech / Data East; this is a local reference build.
"""
import hashlib
import json
import re
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
REF=ROOT/'art/world_r01_streamed/references'
SOURCE=REF/'metalmax-source/app/src/main/cpp'


def decode():
    snapshot=REF/'metal-max-pixels.json'
    if snapshot.exists():
        raw=json.loads(snapshot.read_text(encoding='utf-8'));rows=raw['tiles'];palette=raw['palette']
        rgba=[((c>>16)&255,(c>>8)&255,c&255,255) for c in palette]
        frames=[]
        for row in rows:
            im=Image.new('RGBA',(16,16));im.putdata([rgba[p] for p in row]);frames.append(im)
        return frames,rows,palette
    text=(SOURCE/'maps/tile_bmp.cpp').read_text(encoding='utf-8').split('};',1)[0]
    rows=[list(map(int,re.findall(r'\d+',row))) for row in re.findall(r'\{([^{}]+)\}',text)]
    assert len(rows)==1904 and all(len(row)==256 for row in rows)
    text=(SOURCE/'graphic/palette_data.cpp').read_text(encoding='utf-8')
    palette=list(map(int,re.findall(r'-?\d+',text.split('={',1)[1].split('}',1)[0])))
    rgba=[((c>>16)&255,(c>>8)&255,c&255,255) for c in palette]
    frames=[]
    for row in rows:
        im=Image.new('RGBA',(16,16));im.putdata([rgba[p] for p in row]);frames.append(im)
    return frames,rows,palette


if __name__=='__main__':
    frames,rows,palette=decode()
    sheet=Image.new('RGBA',(1024,10*84),(32,32,40,255));d=ImageDraw.Draw(sheet)
    for i,im in enumerate(frames[:160]):
        x=i%16*64;y=i//16*84;sheet.alpha_composite(im.resize((64,64),Image.Resampling.NEAREST),(x,y));d.text((x+3,y+66),str(i),fill='white')
    sheet.save(REF/'metal-max-native-tile-index.png')
    # Keep a small, self-contained pixel source so later builds do not need git/network.
    (REF/'metal-max-pixels.json').write_text(json.dumps({'source':'https://github.com/MetalMaxRemake/metalmax','commit':'21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359','upstreamDataCredit':'AFoolLove/MetalMaxRe','originalArt':'Crea-Tech / Data East, Metal Max (FC, 1991)','palette':palette,'tiles':rows},separators=(',',':')),encoding='utf-8')
    print('Decoded',len(frames),'original 16x16 pixel tiles')
