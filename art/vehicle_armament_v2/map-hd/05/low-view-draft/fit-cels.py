from pathlib import Path
from PIL import Image
p=Path(__file__).parent
source=Image.open(p/'imagegen-source.png')
sheet=Image.new('RGBA',(256,64))
for i, (left,right) in enumerate([[0,420],[420,1085],[1085,1745],[1745,2172]]):
    region=source.crop((left,0,right,source.height))
    alpha=region.getchannel('A')
    cutoff=128
    hull=alpha.point(lambda a:255 if a>=cutoff else 0)
    bounds=hull.getbbox()
    region.putalpha(alpha.point(lambda a:a if a>=cutoff else 0))
    cel=region.crop(bounds)
    ratio=min(60/cel.height,(54 if i in (0,3) else 60)/cel.width)
    cel=cel.resize(tuple(round(n*ratio) for n in cel.size),Image.Resampling.NEAREST)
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
