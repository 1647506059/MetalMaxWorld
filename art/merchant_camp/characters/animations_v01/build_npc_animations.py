"""Extract actual generated NPC animation poses; binarize alpha and quantize consistently.

Source grid contains 28 independently generated poses, never a translated static sprite.
32px native / 64px engineering; logical collision footprint remains one tile.
"""
from pathlib import Path
import hashlib,json
from PIL import Image,ImageDraw,ImageFont,ImageChops

ROOT=Path(__file__).resolve().parent
CHARS={'shazhou':('砂舟','npc.r01.merchant.shazhou','weigh'),'guard':('老栓','npc.r01.merchant.guard','inspect'),'assistant':('阿禾','npc.r01.merchant.assistant','sort')}
DIRS=['down','left','right','up']
FONT='C:/Windows/Fonts/msyh.ttc'

def dump(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def sequences(action):
    result=[]
    for r,direction in enumerate(DIRS):
        for c in range(4):result.append((r,c,f'{direction}.walk.{c}',direction,'walk',120))
    for direction,r,start in [('down',4,0),('up',4,2),('left',5,0),('right',5,2)]:
        for c in range(2):result.append((r,start+c,f'{direction}.idle.{c}',direction,'idle',500))
    for c in range(4):result.append((6,c,f'down.{action}.{c}','down',action,240))
    return result

def checker(size):
    im=Image.new('RGB',size,'#e0e0d3');d=ImageDraw.Draw(im)
    for y in range(0,size[1],8):
        for x in range(0,size[0],8):
            if (x//8+y//8)%2:d.rectangle((x,y,x+7,y+7),fill='#c3c6b9')
    return im

def pose_bounds(raw,rows=7):
    # The generator follows the 4x7 ordering but has slightly uneven row spacing.
    # Isolate whole alpha-connected bodies before sampling, never fixed-grid crops.
    w,h=raw.size;mask=bytearray(v>=192 for v in raw.getchannel('A').tobytes());parts=[]
    for i,on in enumerate(mask):
        if not on:continue
        mask[i]=0;queue=[i];count=0;x0=w;y0=h;x1=0;y1=0
        while queue:
            j=queue.pop();x=j%w;y=j//w;count+=1;x0=min(x0,x);y0=min(y0,y);x1=max(x1,x);y1=max(y1,y)
            for dx,dy in [(1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,1),(1,-1),(-1,-1)]:
                xx=x+dx;yy=y+dy
                if 0<=xx<w and 0<=yy<h:
                    k=yy*w+xx
                    if mask[k]:mask[k]=0;queue.append(k)
        if count>100:parts.append((x0,y0,x1+1,y1+1))
    assert len(parts)==rows*4,f'Expected {rows*4} complete body components, got {len(parts)}'
    parts.sort(key=lambda b:(b[1]+b[3])/2)
    return {(r,c):b for r in range(rows) for c,b in enumerate(sorted(parts[r*4:r*4+4],key=lambda b:b[0]))}

def build(key,label,character_id,action):
    source=ROOT/'sources'/f'{key}-source.png'
    raw=Image.open(source).convert('RGBA');out=ROOT/key
    for p in [out,out/'frames/native',out/'frames/x2',out/'gifs']:p.mkdir(parents=True,exist_ok=True)
    extracted={};alpha_stats={};entries=sequences(action);bounds=pose_bounds(raw);source_cell=round(raw.width/4)
    for r,c,name,direction,act,duration in entries:
        rect=bounds[r,c];pose=raw.crop(rect)
        head_alpha=pose.getchannel('A').crop((0,0,pose.width,max(1,round(pose.height*.33)))).point(lambda v:255 if v>=192 else 0)
        hb=head_alpha.getbbox();head_center=(hb[0]+hb[2])/2
        canonical=Image.new('RGBA',(source_cell,source_cell))
        canonical.alpha_composite(pose,(round(source_cell/2-head_center),source_cell-5-pose.height))
        cell=canonical.resize((32,32),Image.Resampling.NEAREST)
        # True generated alpha, with faint perimeter antialiasing removed explicitly.
        alpha=cell.getchannel('A').point(lambda v:255 if v>=192 else 0);cell.putalpha(alpha)
        b=alpha.getbbox();assert b,'Empty source pose '+name
        # Align each independently drawn pose to the same foot baseline. No X shifts.
        dy=31-b[3]
        aligned=Image.new('RGBA',(32,32));aligned.alpha_composite(cell,(0,dy));extracted[name]=aligned
        alpha_stats[name]={'sourceBodyBounds':list(rect),'nativeBounds':list(b),'baselineCorrectionY':dy,'headAligned':True}
    correction=ROOT/'sources'/'shazhou-up-bag-correction.png'
    if key=='shazhou' and correction.exists():
        corrected=Image.open(correction).convert('RGBA');parts=pose_bounds(corrected,1);unit=round(corrected.width/4)
        for phase in range(4):
            pose=corrected.crop(parts[0,phase]);hb=pose.getchannel('A').crop((0,0,pose.width,round(pose.height*.33))).point(lambda v:255 if v>=192 else 0).getbbox()
            centered=Image.new('RGBA',(unit,unit));centered.alpha_composite(pose,(round(unit/2-(hb[0]+hb[2])/2),unit-5-pose.height));fixed=centered.resize((32,32),Image.Resampling.NEAREST);fixed.putalpha(fixed.getchannel('A').point(lambda v:255 if v>=192 else 0))
            b=fixed.getchannel('A').getbbox();aligned=Image.new('RGBA',(32,32));aligned.alpha_composite(fixed,(0,31-b[3]));name=f'up.walk.{phase}'
            # Generated corrected costume layer, original independently generated alternating boots.
            # Only composite layers: never mirror the actor, shift a static pose, or invent gait pixels.
            aligned.paste(extracted[name].crop((0,27,32,32)),(0,27))
            extracted[name]=aligned;alpha_stats[name]['costumeCorrection']='generated left-hip bag/strap layer, original four-phase boot poses retained'
    # One palette across all frames prevents color flicker after native-size extraction.
    samples=[p[:3] for im in extracted.values() for p in im.getdata() if p[3]]
    sample=Image.new('RGB',(len(samples),1));sample.putdata(samples)
    palette=sample.quantize(colors=32,method=Image.Quantize.MEDIANCUT)
    for name,im in list(extracted.items()):
        quant=im.convert('RGB').quantize(palette=palette,dither=Image.Dither.NONE).convert('RGBA');quant.putalpha(im.getchannel('A'));extracted[name]=quant
    atlas=Image.new('RGBA',(256,448));native=Image.new('RGBA',(128,224));frames={};animations={}
    for r,c,name,direction,act,duration in entries:
        im=extracted[name];runtime=im.resize((64,64),Image.Resampling.NEAREST)
        native.paste(im,(c*32,r*32));atlas.paste(runtime,(c*64,r*64));im.save(out/'frames/native'/f'{name}.png');runtime.save(out/'frames/x2'/f'{name}.png')
        frames[name]={'frame':{'x':c*64,'y':r*64,'w':64,'h':64},'nativeFrame':{'x':c*32,'y':r*32,'w':32,'h':32},'file':f'frames/x2/{name}.png','nativeFile':f'frames/native/{name}.png','sourceSize':{'w':64,'h':64},'spriteSourceSize':{'x':0,'y':0,'w':64,'h':64},'pivot':{'x':.5,'y':1},'duration':duration,'direction':direction,'action':act,'nativeFootBaseline':31,'rotated':False,'trimmed':False}
        clip=f'{direction}.{act}';animations.setdefault(clip,{'frames':[],'durationsMs':[],'loop':True});animations[clip]['frames'].append(name);animations[clip]['durationsMs'].append(duration)
    atlas.save(out/'atlas.png');native.save(out/'native-atlas.png')
    for name,clip in animations.items():
        pictures=[]
        for frame in clip['frames']:
            bg=checker((192,192)).convert('RGBA');bg.alpha_composite(extracted[frame].resize((192,192),Image.Resampling.NEAREST));pictures.append(bg.convert('RGB'))
        gif=f'gifs/{name}.gif';pictures[0].save(out/gif,save_all=True,append_images=pictures[1:],duration=clip['durationsMs'],loop=0,disposal=2,optimize=False);clip['gif']=gif
    payload={'characterId':character_id,'characterName':label,'version':'merchant.animations.1','atlasFile':'atlas.png','displaySize':{'w':64,'h':64},'defaultAnimation':'down.idle','frames':frames,'animations':animations,'gifs':[c['gif'] for c in animations.values()],'meta':{'app':'metal-max-world imagegen pose extraction','version':'merchant.animations.1','image':'atlas.png','nativeImage':'native-atlas.png','size':{'w':256,'h':448},'nativeFrameSize':{'w':32,'h':32},'runtimeFrameSize':{'w':64,'h':64},'scale':2,'pivot':{'x':.5,'y':1},'nativeFootBaseline':31,'logicalFootprint':{'w':1,'h':1},'filter':'nearest','mipmaps':False,'trim':False,'premultiplyAlpha':False,'sourceImage':f'../sources/{key}-source.png','sourceImageSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'designReference':'art/merchant_camp/characters/merchant-characters-v01.png','sourceMethod':'Built-in imagegen generated 28 separate animation poses from the approved design; alpha-connected complete-body extraction ordered 4x7, fixed-scale nearest native sampling, binary alpha threshold 192, shared 32-color palette, head/foot alignment. No static-image translation used to create gait.','engineImportStatus':'PNG and JSON ready; Cocos scene playback not yet verified'}}
    if key=='shazhou' and correction.exists():
        payload['meta']['costumeCorrection']={'source':'../sources/shazhou-up-bag-correction.png','sha256':hashlib.sha256(correction.read_bytes()).hexdigest(),'frames':[f'up.walk.{i}' for i in range(4)],'method':'Use corrected generated left-hip bag/strap upper-body layer; retain original four independent boot poses below native y=27. No whole-actor mirroring.'}
    dump(out/'animations.json',payload)
    colors=sorted(set(p for im in extracted.values() for p in im.getdata() if p[3]));dump(out/'palette.json',{'colors':[list(c) for c in colors],'alphaLevels':[0,255],'nativeSize':[32,32],'runtimeScale':2})
    contact=checker((4*160,7*176)).convert('RGBA');d=ImageDraw.Draw(contact);font=ImageFont.truetype(FONT,14)
    for r,c,name,direction,act,duration in entries:
        contact.alpha_composite(extracted[name].resize((128,128),Image.Resampling.NEAREST),(c*160+16,r*176+8));d.text((c*160+8,r*176+141),name,font=font,fill='#1d2c21')
    contact.save(out/'contact-sheet.png')
    overview=[];font=ImageFont.truetype(FONT,16);clipnames=[f'{d}.walk' for d in DIRS]+[f'down.{action}']
    for phase in range(4):
        bg=Image.new('RGBA',(5*160,210),'#192a22');d=ImageDraw.Draw(bg)
        for col,clipname in enumerate(clipnames):
            d.text((col*160+10,8),label+' '+clipname,font=font,fill='#f2dfab');tile=checker((144,144)).convert('RGBA');tile.alpha_composite(extracted[animations[clipname]['frames'][phase]].resize((144,144),Image.Resampling.NEAREST));bg.alpha_composite(tile,(col*160+8,40))
        overview.append(bg.convert('RGB'))
    overview[0].save(out/'preview.gif',save_all=True,append_images=overview[1:],duration=180,loop=0,disposal=2,optimize=False)
    clip_checks={}
    for name,clip in animations.items():
        ims=[extracted[n] for n in clip['frames']];unique=len({im.tobytes() for im in ims});assert unique==len(ims),f'Duplicate generated poses: {key} {name}'
        clip_checks[name]={'frames':len(ims),'uniqueFrames':unique,'pixelChanges':[sum(a!=b for a,b in zip(ims[i].getdata(),ims[(i+1)%len(ims)].getdata())) for i in range(len(ims))]}
    dump(out/'validation.json',{'passed':True,'nativeFrameCount':len(extracted),'runtimeFrameCount':len(frames),'clipCount':len(animations),'alphaLevels':[0,255],'footBaseline':31,'clips':clip_checks,'sourceExtraction':alpha_stats,'limitations':['Actual imagegen source gait poses, manually reviewed as first-pass animation.','No attack, hit, boarding or death animation delivered.','Cocos-specific .anim import and in-engine playback remain separate integration work.']})
    return {'key':key,'name':label,'manifest':f'{key}/animations.json','atlas':f'{key}/atlas.png','preview':f'{key}/preview.gif','frames':28,'clips':9}

if __name__=='__main__':
    completed=[]
    for key,(label,identity,action) in CHARS.items():
        if (ROOT/'sources'/f'{key}-source.png').exists():completed.append(build(key,label,identity,action))
    dump(ROOT/'manifest.json',{'version':'merchant.animations.1','nativeSize':[32,32],'runtimeSize':[64,64],'logicalFootprint':[1,1],'characters':completed,'totalFrames':sum(c['frames'] for c in completed),'totalClips':sum(c['clips'] for c in completed)})
    print(json.dumps(completed,ensure_ascii=False,indent=2))
