from pathlib import Path
from PIL import Image

def remove_fringe(cel):
    # The generated sheet contains a pale, nearly-neutral halo. Strip it only
    # where it is connected to the exterior, keeping highlights inside the tank.
    clean=Image.new('RGBA',(cel.width+2,cel.height+2))
    clean.paste(cel,(1,1))
    pixels=clean.load()
    visited=set()
    frontier=[(0,0)]
    while frontier:
        x,y=frontier.pop()
        if (x,y) in visited or not (0<=x<clean.width and 0<=y<clean.height):
            continue
        visited.add((x,y))
        r,g,b,a=pixels[x,y]
        if a and (min(r,g,b)<175 or max(r,g,b)-min(r,g,b)>18):
            continue
        pixels[x,y]=(0,0,0,0)
        frontier.extend((x+dx,y+dy) for dx,dy in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(1,-1),(-1,1),(-1,-1)))
    return clean.crop(clean.getchannel('A').getbbox())
p=Path(__file__).parent
source=Image.open(p/'imagegen-source.png')
sheet=Image.new('RGBA',(256,64))
for i, (left,right) in enumerate([[0,410],[410,1090],[1090,1750],[1750,2172]]):
    region=source.crop((left,0,right,source.height))
    alpha=region.getchannel('A')
    cutoff=220
    hull=alpha.point(lambda a:255 if a>=cutoff else 0)
    bounds=hull.getbbox()
    region.putalpha(alpha.point(lambda a:a if a>=cutoff else 0))
    cel=region.crop(bounds)
    ratio=60/max(cel.size)
    cel=cel.resize(tuple(round(n*ratio) for n in cel.size),Image.Resampling.NEAREST)
    cel=remove_fringe(cel)
    x=i*64+(64-cel.width)//2
    y=62-cel.height
    sheet.paste(cel,(x,y))
    actual=sheet.crop((i*64,0,(i+1)*64,64)).getchannel('A').getbbox()
    assert actual[3]==62
    print(i,actual)
sheet.save(p/'directions.png')
preview=Image.new('RGBA',sheet.size,'#141b20')
preview.alpha_composite(sheet)
preview.convert('RGB').resize((1024,256),Image.Resampling.NEAREST).save(p/'preview-4x.png')
