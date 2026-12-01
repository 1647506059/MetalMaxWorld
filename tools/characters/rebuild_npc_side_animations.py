"""Replace only three NPCs' left/right poses with reviewed generated gait sources.

Input: side-animation-review/accepted-sources.json, keyed shazhou/guard/assistant.
Current non-side frames are the baseline; no discarded release is required.
"""
from pathlib import Path
import hashlib
import json
import statistics
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'art/merchant_camp/characters'
OUT=BASE/'animations_v02';REVIEW=BASE/'side-animation-review'
FONT='C:/Windows/Fonts/msyh.ttc'
KEYS=['shazhou','guard','assistant']
LABELS={'shazhou':'砂舟','guard':'老栓','assistant':'阿禾'}


def dump(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def checker(size):
    image=Image.new('RGBA',size,'#e0e0d3');d=ImageDraw.Draw(image)
    for y in range(0,size[1],8):
        for x in range(0,size[0],8):
            if (x//8+y//8)%2:d.rectangle((x,y,x+7,y+7),fill='#c3c6b9')
    return image


def names():
    result=[(r,c,f'{direction}.walk.{c}') for r,direction in enumerate(['left','right']) for c in range(4)]
    return result+[(2,c,f'left.idle.{c}') for c in range(2)]+[(2,c+2,f'right.idle.{c}') for c in range(2)]


def isolate_body(image):
    """Discard disconnected neighboring-row fragments before measuring body scale."""
    w,h=image.size;mask=bytearray(a>=192 for a in image.getchannel('A').tobytes());best=[]
    for i,value in enumerate(mask):
        if not value:continue
        mask[i]=0;queue=[i];pixels=[]
        while queue:
            current=queue.pop();pixels.append(current);x=current%w;y=current//w
            for dx,dy in [(1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,1),(1,-1),(-1,-1)]:
                xx=x+dx;yy=y+dy
                if 0<=xx<w and 0<=yy<h:
                    index=yy*w+xx
                    if mask[index]:mask[index]=0;queue.append(index)
        if len(pixels)>len(best):best=pixels
    assert best,'Missing visible actor body'
    alpha=Image.new('L',image.size);values=bytearray(w*h)
    for i in best:values[i]=255
    alpha.frombytes(bytes(values));result=image.copy();result.putalpha(alpha)
    return result.crop(alpha.getbbox())


def pose_bounds(raw,rows=3):
    """Find complete alpha-connected poses, preserving the reviewed row order."""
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


def extract(key,source,overrides=None):
    raw=Image.open(source).convert('RGBA');bounds=pose_bounds(raw,rows=3)
    heights=[Image.open(OUT/key/'frames/native'/f'down.walk.{i}.png').getchannel('A').getbbox()[3]-Image.open(OUT/key/'frames/native'/f'down.walk.{i}.png').getchannel('A').getbbox()[1] for i in range(4)]
    target_height=statistics.median(heights)
    scale=target_height/statistics.median(b[3]-b[1] for b in bounds.values())
    assert max(b[3]-b[1] for b in bounds.values())*scale<=31.5,'Source body-height changes too much: '+key
    colors=json.loads((OUT/key/'palette.json').read_text(encoding='utf-8'))['colors']
    palette=Image.new('P',(1,1));rgb=[tuple(c[:3]) for c in colors];palette.putpalette([v for color in (rgb+[rgb[-1]]*(256-len(rgb))) for v in color])
    poses={};metrics={}
    for r,c,name in names():
        body=isolate_body(raw.crop(bounds[r,c]));pose_scale=scale;override=None
        if overrides and name in overrides:
            override=overrides[name];replacement=Image.open(ROOT/override['file']).convert('RGBA')
            if override.get('sourceCell'):replacement=replacement.crop(override['sourceCell'])
            box=override.get('bodyBounds') or replacement.getchannel('A').point(lambda a:255 if a>=192 else 0).getbbox()
            body=isolate_body(replacement.crop(box));pose_scale=target_height/body.height
        alpha=body.getchannel('A').point(lambda a:255 if a>=192 else 0);body.putalpha(alpha)
        head=alpha.crop((0,0,body.width,max(1,round(body.height*.33)))).getbbox();center=(head[0]+head[2])/2
        size=(max(1,round(body.width*pose_scale)),max(1,round(body.height*pose_scale)))
        scaled=body.resize(size,Image.Resampling.NEAREST)
        dx=16-round(center*pose_scale);dy=31-size[1]
        assert dx>=0 and dx+size[0]<=32 and dy>=0,'Pose exceeds native canvas: '+key+' '+name
        image=Image.new('RGBA',(32,32));image.paste(scaled,(dx,dy));a=image.getchannel('A').point(lambda v:255 if v>=192 else 0)
        image=image.convert('RGB').quantize(palette=palette,dither=Image.Dither.NONE).convert('RGBA');image.putalpha(a)
        bbox=a.getbbox();foot=a.crop((0,26,32,31)).getbbox();head_bbox=a.crop((0,bbox[1],32,min(32,bbox[1]+10))).getbbox()
        poses[name]=image
        metrics[name]={'sourceBounds':bounds[r,c],'nativeBounds':bbox,'bootSpan':foot[2]-foot[0] if foot else 0,'headWidth':head_bbox[2]-head_bbox[0] if head_bbox else 0}
        if override:metrics[name]['generatedPoseOverride']={**override,'sourceSha256':digest(ROOT/override['file']),'scale':pose_scale}
    for direction in ['left','right']:
        walk=[metrics[f'{direction}.walk.{i}'] for i in range(4)]
        spans=[m['bootSpan'] for m in walk]
        # At least one clear contact/passing difference is essential; visual phase
        # and prop/face checks are also recorded separately in the accepted source.
        assert max(spans[0],spans[2])-min(spans[1],spans[3])>=2,'No visible leg-gathering phase: '+key+' '+direction
        assert max(m['headWidth'] for m in walk)-min(m['headWidth'] for m in walk)<=3,'Unstable head silhouette: '+key+' '+direction
    return poses,{'source':str(source.relative_to(ROOT)).replace('\\','/'),'sourceSha256':digest(source),'fixedScale':scale,'referenceHeight':target_height,'metrics':metrics}


def export_character(key,poses,review):
    dest=OUT/key
    manifest=json.loads((dest/'animations.json').read_text(encoding='utf-8'))
    preserved={record[field]:digest(dest/record[field]) for name,record in manifest['frames'].items() if name not in poses for field in ['file','nativeFile']}
    native=Image.open(dest/'native-atlas.png').convert('RGBA');atlas=Image.open(dest/'atlas.png').convert('RGBA')
    for name,image in poses.items():
        record=manifest['frames'][name];r=record['frame'];nr=record['nativeFrame']
        runtime=image.resize((64,64),Image.Resampling.NEAREST)
        image.save(dest/record['nativeFile']);runtime.save(dest/record['file'])
        native.paste(image,(nr['x'],nr['y']));atlas.paste(runtime,(r['x'],r['y']))
    native.save(dest/'native-atlas.png');atlas.save(dest/'atlas.png')
    manifest['version']='merchant.animations.2';manifest['meta']['version']='merchant.animations.2'
    manifest['meta']['sideCorrection']={**review,'frames':list(poses),'scope':'Only left/right walk and idle replaced; head scale/hip-side/alternating contact-passing phases manually reviewed; original non-side PNGs preserved byte-for-byte.'}
    dump(dest/'animations.json',manifest)
    for clip_name,clip in manifest['animations'].items():
        if not clip_name.startswith(('left.','right.')):continue
        pictures=[]
        for name in clip['frames']:
            image=Image.open(dest/manifest['frames'][name]['nativeFile']).convert('RGBA');bg=checker((192,192));bg.alpha_composite(image.resize((192,192),Image.Resampling.NEAREST));pictures.append(bg.convert('RGB'))
        pictures[0].save(dest/clip['gif'],save_all=True,append_images=pictures[1:],duration=clip['durationsMs'],loop=0,disposal=2,optimize=False)
    # Frame contact sheet and the existing five-action overview reference new poses.
    sheet=checker((640,1232));d=ImageDraw.Draw(sheet);font=ImageFont.truetype(FONT,14)
    for name,record in manifest['frames'].items():
        r=record['nativeFrame'];col=r['x']//32;row=r['y']//32
        image=Image.open(dest/record['nativeFile']).convert('RGBA');sheet.alpha_composite(image.resize((128,128),Image.Resampling.NEAREST),(col*160+16,row*176+8));d.text((col*160+8,row*176+141),name,font=font,fill='#1d2c21')
    sheet.save(dest/'contact-sheet.png')
    font=ImageFont.truetype(FONT,16);special=next(n for n in manifest['animations'] if not any(a in n for a in ['walk','idle']))
    clip_names=['down.walk','left.walk','right.walk','up.walk',special];images=[]
    for phase in range(4):
        frame=Image.new('RGBA',(800,210),'#192a22');d=ImageDraw.Draw(frame)
        for col,name in enumerate(clip_names):
            d.text((col*160+10,8),LABELS[key]+' '+name,font=font,fill='#f2dfab');tile=checker((144,144));image=Image.open(dest/manifest['frames'][manifest['animations'][name]['frames'][phase]]['nativeFile']).convert('RGBA');tile.alpha_composite(image.resize((144,144),Image.Resampling.NEAREST));frame.alpha_composite(tile,(col*160+8,40))
        images.append(frame.convert('RGB'))
    images[0].save(dest/'preview.gif',save_all=True,append_images=images[1:],duration=180,loop=0,disposal=2,optimize=False)
    unchanged=[]
    for name,record in manifest['frames'].items():
        if name in poses:continue
        for field in ['file','nativeFile']:assert preserved[record[field]]==digest(dest/record[field]),'Unrelated pose changed: '+key+' '+name
        unchanged.append(name)
    dump(dest/'validation.json',{'passed':True,'nativeFrameCount':len(manifest['frames']),'runtimeFrameCount':len(manifest['frames']),'clipCount':len(manifest['animations']),'correctedSideFrames':len(poses),'unchangedNonSideFrames':len(unchanged),'review':review,'editorImportVerified':False})


def preview():
    frames=[];font=ImageFont.truetype(FONT,21);small=ImageFont.truetype(FONT,16)
    contact=Image.new('RGBA',(1128,1056),'#e0e0d3');cd=ImageDraw.Draw(contact);label_font=ImageFont.truetype(FONT,14)
    for character_row,key in enumerate(KEYS):
        for direction_row,direction in enumerate(['left','right']):
            y=(character_row*2+direction_row)*176;cd.text((5,y+12),LABELS[key]+' '+direction,font=label_font,fill='#19251a')
            frame_names=[f'{direction}.walk.{i}' for i in range(4)]+[f'{direction}.idle.{i}' for i in range(2)]
            for col,name in enumerate(frame_names):
                image=Image.open(OUT/key/'frames/native'/f'{name}.png').convert('RGBA');contact.alpha_composite(image.resize((144,144),Image.Resampling.NEAREST),(120+col*168,y));cd.text((120+col*168,y+150),name,font=label_font,fill='#19251a')
    contact.save(REVIEW/'corrected-side-frames.png')
    for direction,label in [('left','向左'),('right','向右')]:
        for phase in range(4):
            frame=Image.new('RGBA',(720,270),'#18291f');d=ImageDraw.Draw(frame);d.text((18,10),'营地人物侧走修正 · '+label,font=font,fill='#f3dda3')
            for col,key in enumerate(KEYS):
                image=Image.open(OUT/key/'frames/native'/f'{direction}.walk.{phase}.png').convert('RGBA');tile=checker((176,176));tile.alpha_composite(image.resize((176,176),Image.Resampling.NEAREST));frame.alpha_composite(tile,(col*240+32,49));d.text((col*240+35,237),LABELS[key],font=small,fill='#f3dda3')
            frames.append(frame.convert('RGB'))
    frames[0].save(REVIEW/'npc-side-correction-preview.gif',save_all=True,append_images=frames[1:],duration=180,loop=0,disposal=2,optimize=False)


def main():
    accepted=json.loads((REVIEW/'accepted-sources.json').read_text(encoding='utf-8'))
    pending={key:extract(key,ROOT/accepted[key]['file'],accepted[key].get('overrides')) for key in KEYS}
    for key,(poses,review) in pending.items():
        review['artReview']=accepted[key].get('artReview',[]);export_character(key,poses,review)
    dump(OUT/'manifest.json',{'version':'merchant.animations.2','nativeSize':[32,32],'runtimeSize':[64,64],'characters':[{'key':key,'name':LABELS[key],'manifest':key+'/animations.json','frames':28,'clips':9} for key in KEYS],'totalFrames':84,'totalClips':27,'scope':'36 side poses corrected; all other original frames preserved'})
    preview()
    print('Three characters: 36 side poses rebuilt; 48 current non-side poses preserved.')


if __name__=='__main__':main()
