from pathlib import Path
from PIL import Image
here=Path(__file__).parent
num=here.parent.name
drive=Image.open(here/'before.png').convert('RGBA')
source=Image.open(here/'source.png').convert('RGBA')
boxes={
'03':[(100,20,540,570),(600,80,1180,570),(90,620,690,1150),(760,570,1130,1130)],
'05':[(270,0,640,470),(630,70,1140,470),(350,450,950,960),(1000,450,1470,980)],
'07':[(100,0,520,510),(600,30,1160,520),(70,660,650,1130),(730,570,1120,1140)]}
regions={
'03':[(18,12,26,30),(4,23,21,31),(43,21,61,30),(36,8,46,24)],
'05':[(36,2,46,19),(39,13,57,31),(7,13,25,31),(18,27,29,48)],
'07':[(36,10,43,30),(20,4,42,16),(22,4,44,16),(36,10,46,37)]}
for i,(box,region) in enumerate(zip(boxes[num],regions[num])):
 original=drive.crop((i*64,0,i*64+64,64))
 a=source.crop(box)
 a.putalpha(a.getchannel('A').point(lambda x:255 if x>=205 else 0))
 bb=a.getbbox()
 ob=original.getbbox()
 a=a.crop(bb).resize((ob[2]-ob[0],ob[3]-ob[1]),Image.Resampling.NEAREST)
 normalized=Image.new('RGBA',(64,64));normalized.paste(a,ob[:2])
 x,y,x1,y1=region
 original.paste(normalized.crop(region),(x,y))
 drive.paste(original,(i*64,0))
drive.save(here/'hull.png')
drive.resize((1024,256),Image.Resampling.NEAREST).save(here/'preview-4x.png')
