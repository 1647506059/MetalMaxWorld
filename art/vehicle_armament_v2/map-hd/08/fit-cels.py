from pathlib import Path
from PIL import Image

folder=Path(__file__).parent
source=Image.open(folder/'source-forward.png')
assert source.mode=='RGBA'
width,height=source.size
sx,sy=(width//2,height//2)
sides = Image.open(folder/'source-forward-sides.png')
assert sides.mode == 'RGBA'
mid = sides.width // 2
regions = [
    source.crop((0, 0, sx-60, sy)),
    sides.crop((0, 0, mid, sides.height)),
    sides.crop((mid, 0, sides.width, sides.height)),
    source.crop((sx+60, sy, width, height)),
]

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
for i,region in enumerate(regions):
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
# Take only the two uninterrupted top faces of the 165T muzzle brake.
# The side ports and the south-facing bore remain in the original cels.
original_alpha = sheet.getchannel('A')
with Image.open(folder/'source-smooth.png') as retouch:
    for region, pixel_scale, pos in [
        ((312, 400, 356, 444), 60/439, (29, 49)),
        ((928, 682, 968, 722), 60/486, (192+29, 3)),
    ]:
        face = retouch.crop(region)
        size = tuple(round(n*pixel_scale) for n in face.size)
        sheet.paste(face.resize(size, Image.Resampling.NEAREST), pos)
sheet.putalpha(original_alpha)
sheet.save(folder/'directions.png')
preview=Image.new('RGBA',sheet.size,'#141b20')
preview.alpha_composite(sheet)
preview.convert('RGB').resize((1024,256),Image.Resampling.NEAREST).save(folder/'preview-4x.png')
