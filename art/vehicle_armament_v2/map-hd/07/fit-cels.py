from pathlib import Path
from PIL import Image

folder=Path(__file__).parent
source=Image.open(folder/'imagegen-source.png')
assert source.mode=='RGBA'
width,height=source.size
top_x,bottom_x,sy=(525,710,625)
quadrants=[(0,0,top_x,sy),(top_x,0,width,sy),(0,sy,bottom_x,height),(bottom_x,sy,width,height)]

def remove_specks(cel):
    mask=cel.getchannel('A')
    pending={(x,y) for y in range(cel.height) for x in range(cel.width) if mask.getpixel((x,y))>=128}
    pixels=cel.load()
    while pending:
        origin=pending.pop()
        group=[origin]
        fringe=[origin]
        while fringe:
            x,y=fringe.pop()
            for dx,dy in ((0,1),(0,-1),(-1,0),(1,0),(-1,-1),(-1,1),(1,-1),(1,1)):
                q=x+dx,y+dy
                if q in pending:
                    pending.remove(q)
                    fringe.append(q)
                    group.append(q)
        if len(group)<3:
            for x,y in group: pixels[x,y]=(0,0,0,0)
    return cel.crop(cel.getchannel('A').getbbox())

sheet=Image.new('RGBA',(256,64))
for i,(left,top,right,bottom) in enumerate(quadrants):
    region=source.crop((left,top,right,bottom))
    alpha=region.getchannel('A')
    bounds=alpha.point(lambda a:255 if a>=128 else 0).getbbox()
    region.putalpha(alpha.point(lambda a:a if a>=128 else 0))
    cel=region.crop(bounds)
    ratio=60/max(cel.size)
    cel=cel.resize(tuple(round(n*ratio) for n in cel.size),Image.Resampling.NEAREST)
    cel=remove_specks(cel)
    sheet.paste(cel,(i*64+(64-cel.width)//2,62-cel.height))
    visible=sheet.crop((i*64,0,(i+1)*64,64)).getchannel('A').getbbox()
    assert visible[3]==62
    print(i,visible,'size',cel.size)
sheet.save(folder/'directions.png')
preview=Image.new('RGBA',sheet.size,'#141b20')
preview.alpha_composite(sheet)
preview.convert('RGB').resize((1024,256),Image.Resampling.NEAREST).save(folder/'preview-4x.png')
