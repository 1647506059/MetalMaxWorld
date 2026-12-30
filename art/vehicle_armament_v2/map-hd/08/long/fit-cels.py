from pathlib import Path
from PIL import Image

folder=Path(__file__).parent
source=Image.open(folder/'side-source.png')
assert source.mode=='RGBA'
width,height=source.size
split=width//2
sheet=Image.open(folder.parent/'directions.png').copy()
base=sheet.copy()
assert sheet.mode=='RGBA' and sheet.size==(256,64)
for i,(left,right) in enumerate(((0,split),(split,width)),1):
    region=source.crop((left,0,right,height))
    # Match the map gun reach to the tank body. Remove only a straight,
    # featureless span of barrel in open air, keeping the muzzle and mount.
    gap=248
    cut=132 if i==1 else region.width-132-gap
    joined=Image.new('RGBA',(region.width-gap,region.height))
    joined.paste(region.crop((0,0,cut,region.height)),(0,0))
    joined.paste(region.crop((cut+gap,0,region.width,region.height)),(cut,0))
    region=joined
    alpha=region.getchannel('A')
    mask=alpha.point(lambda a:255 if a>=128 else 0)
    region.putalpha(alpha.point(lambda a:a if a>=128 else 0))
    cel=region.crop(mask.getbbox())
    ratio=60/max(cel.size)
    cel=cel.resize(tuple(round(n*ratio) for n in cel.size),Image.Resampling.NEAREST)
    rim=cel.getchannel('A').getbbox()
    cel=cel.crop(rim)
    x=(64-cel.width)//2
    y=62-cel.height
    sheet.paste((0,0,0,0),(64*i,0,64*(i+1),64))
    sheet.paste(cel,(64*i+x,y))
    bbox=sheet.crop((i*64,0,(i+1)*64,64)).getchannel('A').getbbox()
    assert bbox[3]==62 and bbox[2]-bbox[0]<=60 and bbox[3]-bbox[1]<=60
    print(i,cel.size,bbox)
for x in (0,192):
    box=(x,0,x+64,64)
    assert base.crop(box).tobytes()==sheet.crop(box).tobytes()
sheet.save(folder/'directions.png')
preview=Image.new('RGBA',sheet.size,'#141b20')
preview.alpha_composite(sheet)
preview.convert('RGB').resize((1024,256),Image.Resampling.NEAREST).save(folder/'preview-4x.png')
