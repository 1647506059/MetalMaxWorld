"""Read-only QA for character animation deliveries (PNG/atlas/JSON/GIF/Cocos).

Usage: python tools/characters/verify_character_animation_deliverables.py PATH [...]
Optional --report writes only the requested JSON report, never modifies assets.
Supports frames+animations manifests and Aseprite frames+meta.frameTags. Native
and display sizes come from metadata; 16/32 and 32/64 deliveries are both valid.
This is file/format QA, not proof of successful Cocos Editor import or anatomy.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import sys
from PIL import Image, ImageChops, ImageSequence


def read(path):return json.loads(path.read_text(encoding='utf-8-sig'))
def size(value):
    if isinstance(value,dict):return (int(value.get('w',value.get('width',0))),int(value.get('h',value.get('height',0))))
    if isinstance(value,(list,tuple)) and len(value)==2:return tuple(map(int,value))
    return None
def rect(value):
    return tuple(int(value.get(k,value.get({'w':'width','h':'height'}.get(k,k),0))) for k in ['x','y','w','h'])
def pivot(value):
    if isinstance(value,dict) and 'x' in value and 'y' in value:return (value['x'],value['y'])
    if isinstance(value,(list,tuple)) and len(value)==2:return tuple(value)
    return None
def digest(im):return hashlib.sha256(im.tobytes()).hexdigest()
def visible(im):
    im=im.convert('RGBA');im.putdata([p if p[3] else (0,0,0,0) for p in im.getdata()]);return im
def walk_tree(obj):
    if isinstance(obj,dict):
        yield obj
        for value in obj.values():yield from walk_tree(value)
    elif isinstance(obj,list):
        for value in obj:yield from walk_tree(value)


class Audit:
    def __init__(self,strict_alpha=False):
        self.errors=[];self.warnings=[];self.manifests=[];self.gifs=[];self.cocos=[];self.strict_alpha=strict_alpha
    def issue(self,level,path,message):getattr(self,level).append({'file':str(path),'message':message})
    def error(self,path,message):self.issue('errors',path,message)
    def warn(self,path,message):self.issue('warnings',path,message)
    def png(self,path,label):
        im=Image.open(path)
        if im.format!='PNG':self.error(path,label+': expected PNG')
        rgba=visible(im);alpha=rgba.getchannel('A');lo,hi=alpha.getextrema()
        if lo!=0:self.error(path,label+': no fully transparent pixels; possible baked background')
        if hi==0:self.error(path,label+': empty transparent image')
        values=set(alpha.getdata())
        if values-{0,255}:
            (self.error if self.strict_alpha else self.warn)(path,label+': soft alpha present; inspect pixel-art edges')
        return rgba
    def manifest(self,path,data):
        base=path.parent;meta=data.get('meta',{});raw=data['frames']
        if not isinstance(meta,dict):self.error(path,'Manifest meta must be an object');return
        records=raw if isinstance(raw,dict) else {r.get('filename',str(i)):r for i,r in enumerate(raw)}
        names=list(records);animations=data.get('animations',{})
        if not animations and meta.get('frameTags'):
            animations={t['name']:{'frames':names[t['from']:t['to']+1]} for t in meta['frameTags']}
        if isinstance(animations,list):animations={a.get('name',str(i)):a for i,a in enumerate(animations)}
        atlas_path=base/meta['image'] if isinstance(meta.get('image'),str) else None
        atlas=self.png(atlas_path,'runtime atlas') if atlas_path and atlas_path.exists() else None
        if atlas is not None and size(meta.get('size')) and atlas.size!=size(meta['size']):self.error(path,'Declared atlas dimensions do not match PNG')
        if atlas_path and not atlas_path.exists():self.error(path,'Missing declared atlas: '+str(atlas_path))
        native_path=base/meta['nativeImage'] if isinstance(meta.get('nativeImage'),str) else None
        native_atlas=self.png(native_path,'native atlas') if native_path and native_path.exists() else None
        if native_path and not native_path.exists():self.error(path,'Missing declared native atlas: '+str(native_path))
        expected=size(meta.get('runtimeFrameSize'));native_expected=size(meta.get('nativeFrameSize'))
        scale=float(meta.get('scale',1));frames={};metrics={};pivots=set();native_matches=0;individual_matches=0
        if not math.isfinite(scale) or scale<1:self.error(path,'Invalid display scale');scale=1
        for name,record in records.items():
            try:
                image=None;crop=None
                if atlas is not None and isinstance(record.get('frame'),dict):
                    x,y,width,height=rect(record['frame'])
                    if min(x,y)<0 or min(width,height)<=0 or x+width>atlas.width or y+height>atlas.height:
                        self.error(path,'Atlas rectangle out of bounds: '+name);continue
                    crop=visible(atlas.crop((x,y,x+width,y+height)))
                    if record.get('rotated'):
                        self.warn(path,'Rotated packing requires manual importer check: '+name)
                        crop=crop.transpose(Image.Transpose.ROTATE_90)
                declared=record.get('file') or record.get('filename')
                candidates=[base/declared] if declared else [base/'frames/x2'/f'{name}.png',base/'frames'/f'{name}.png']
                frame_path=next((p for p in candidates if p.exists()),None)
                if declared and not frame_path and (record.get('file') or '/' in declared or '\\' in declared or crop is None):self.error(path,'Missing declared frame file: '+str(declared))
                if frame_path:
                    image=self.png(frame_path,name)
                    if crop is not None:
                        if image.size!=crop.size or image.tobytes()!=crop.tobytes():self.error(path,'Frame differs from atlas extraction: '+name)
                        else:individual_matches+=1
                else:image=crop
                if image is None:self.error(path,'No frame image or usable atlas rectangle: '+name);continue
                if image.getchannel('A').getextrema()[0]!=0:self.error(path,'Frame has no transparency: '+name)
                if image.getchannel('A').getbbox() is None:self.error(path,'Frame is empty: '+name)
                if record.get('trimmed'):
                    source=size(record.get('sourceSize'));offset=record.get('spriteSourceSize',{})
                    if source:
                        restored=Image.new('RGBA',source);restored.paste(image,(int(offset.get('x',0)),int(offset.get('y',0))));image=restored
                    else:self.warn(path,'Trimmed frame has no reconstruction sourceSize: '+name)
                elif size(record.get('sourceSize')) and image.size!=size(record['sourceSize']):self.error(path,'Untrimmed frame sourceSize differs from actual canvas: '+name)
                if expected and image.size!=expected:self.error(path,f'Unexpected runtime frame size {image.size}, expected {expected}: {name}')
                p=pivot(record.get('pivot',meta.get('pivot')))
                if p:
                    if not all(isinstance(v,(float,int)) and math.isfinite(v) for v in p):self.error(path,'Invalid pivot: '+name)
                    else:pivots.add(p)
                native_file=record.get('nativeFile') or record.get('nativeFilename');native=None
                if native_file:
                    np=base/native_file
                    if not np.exists():self.error(path,'Missing declared native frame: '+native_file)
                    else:native=self.png(np,name+' native')
                elif native_atlas is not None and record.get('nativeFrame'):
                    nx,ny,nw,nh=rect(record['nativeFrame'])
                    if min(nx,ny)<0 or min(nw,nh)<=0 or nx+nw>native_atlas.width or ny+nh>native_atlas.height:self.error(path,'Native rectangle out of bounds: '+name)
                    else:native=visible(native_atlas.crop((nx,ny,nx+nw,ny+nh)))
                if native is not None:
                    if native_expected and native.size!=native_expected:self.error(path,'Unexpected native frame size: '+name)
                    target=(round(native.width*scale),round(native.height*scale))
                    if image.size!=target or image.tobytes()!=native.resize(target,Image.Resampling.NEAREST).tobytes():self.error(path,'Runtime frame is not exact declared nearest-neighbor scale: '+name)
                    else:native_matches+=1
                bbox=image.getchannel('A').getbbox();frames[name]=image
                metrics[name]={'bbox':bbox,'alphaPixels':sum(a>0 for a in image.getchannel('A').getdata())}
            except (OSError,TypeError,ValueError,KeyError,AttributeError) as exc:self.error(path,f'{name}: {exc}')
        if len(pivots)>1:self.warn(path,'Multiple declared pivots; inspect intentional action-specific anchors: '+str(sorted(pivots)))
        if not pivots:self.warn(path,'No declared pivot/foot anchor; content bbox alone cannot prove a consistent anchor')
        clips=[]
        for name,sequence in animations.items():
            if isinstance(sequence,list):sequence={'frames':sequence}
            refs=sequence.get('frames',[])
            refs=[r.get('name',r.get('frame')) if isinstance(r,dict) else r for r in refs]
            refs=[names[r] if isinstance(r,int) and 0<=r<len(names) else r for r in refs]
            if not refs:self.error(path,'Empty animation: '+name);continue
            missing=[r for r in refs if r not in frames]
            if missing:self.error(path,'Unknown animation frames '+name+': '+str(missing));continue
            times=sequence.get('durationsMs')
            if times is not None and (len(times)!=len(refs) or any(not isinstance(t,(int,float)) or not math.isfinite(t) or t<=0 for t in times)):
                self.error(path,'Invalid durationsMs for '+name)
            sizes={frames[r].size for r in refs}
            if len(sizes)>1:self.error(path,'Frame canvas dimensions change within clip: '+name)
            unique=len({digest(frames[r]) for r in refs});is_walk=bool(re.search(r'walk|run|walking',name,re.I))
            if len(refs)>1 and unique==1:
                (self.error if is_walk else self.warn)(path,'Clip repeats one static image: '+name)
            cropped={digest(frames[r].crop(metrics[r]['bbox'])) for r in refs if metrics[r]['bbox']}
            if unique>1 and len(cropped)==1:
                (self.error if is_walk else self.warn)(path,'Only whole-sprite translation detected; no articulated pose changes: '+name)
            changed=[]
            for a,b in zip(refs,refs[1:]):
                if frames[a].size==frames[b].size:changed.append(sum(x!=y for x,y in zip(frames[a].getdata(),frames[b].getdata())))
            boxes=[metrics[r]['bbox'] for r in refs if metrics[r]['bbox']]
            bottom_span=max(b[3] for b in boxes)-min(b[3] for b in boxes) if boxes else 0
            clips.append({'name':name,'frames':len(refs),'uniqueVisibleFrames':unique,'adjacentChangedPixels':changed,'contentBottomSpanPx':bottom_span,'note':'Content bbox variation is reported, not treated as anchor failure.'})
        self.manifests.append({'file':str(path),'frameCount':len(frames),'clipCount':len(clips),'nativeScaleMatches':native_matches,'individualAtlasMatches':individual_matches,'declaredPivots':list(pivots),'clips':clips})
    def gif(self,path):
        try:
            gif=Image.open(path);images=[];durations=[]
            for frame in ImageSequence.Iterator(gif):images.append(digest(visible(frame)));durations.append(frame.info.get('duration',gif.info.get('duration',0)))
            if len(images)<2:self.error(path,'GIF has fewer than two frames')
            if len(set(images))<2:self.error(path,'GIF has no visible animation changes')
            if any(t<=0 for t in durations):self.warn(path,'Some GIF frames have zero/absent duration')
            self.gifs.append({'file':str(path),'frames':len(images),'uniqueFrames':len(set(images)),'durationsMs':durations,'loop':gif.info.get('loop')})
        except (OSError,ValueError) as exc:self.error(path,'Invalid GIF: '+str(exc))
    def anim(self,path,known_uuids):
        try:
            raw=read(path);nodes=list(walk_tree(raw));clips=[n for n in nodes if n.get('__type__')=='cc.AnimationClip']
            if not clips:self.error(path,'No cc.AnimationClip object');return
            data=clips[0];duration=float(data.get('_duration',data.get('duration',0)))
            rate=float(data.get('sample',data.get('_sample',0)))
            if duration<=0 or not math.isfinite(duration):self.error(path,'Animation duration must be finite and positive')
            if rate<=0 or not math.isfinite(rate):self.error(path,'Animation sample rate must be finite and positive')
            tracks=[]
            for n in nodes:
                if n.get('__type__') in ['cc.ObjectCurve','cc.KeyframeCurve'] and isinstance(n.get('_times'),list) and isinstance(n.get('_values'),list):
                    if len(n['_times'])!=len(n['_values']):self.error(path,'ObjectCurve times/values count differs')
                for value in n.values():
                    if isinstance(value,list) and value and all(isinstance(v,dict) and isinstance(v.get('frame'),(int,float)) for v in value):tracks.append([v['frame'] for v in value])
                for k in ['_times','times','_keyFrames']:
                    value=n.get(k)
                    if isinstance(value,list) and value and all(isinstance(v,(int,float)) for v in value):tracks.append(value)
            for times in tracks:
                if any(not math.isfinite(t) or t<0 or t>duration+1e-5 for t in times):self.error(path,'Keyframe time is outside clip duration')
                if any(b<a for a,b in zip(times,times[1:])):self.error(path,'Keyframe times are not ordered')
            refs=[n['__uuid__'] for n in nodes if '__uuid__' in n]
            unresolved=[r for r in refs if r not in known_uuids]
            if unresolved:(self.error if known_uuids else self.warn)(path,'Unresolved asset UUIDs: '+str(unresolved[:8]))
            if isinstance(raw,list):
                for n in nodes:
                    if '__id__' in n and (not isinstance(n['__id__'],int) or not 0<=n['__id__']<len(raw)):self.error(path,'Serialized __id__ reference is out of bounds')
            if not tracks:self.warn(path,'No recognized frame-time arrays; manual Cocos track inspection required')
            if not refs:self.warn(path,'No sprite asset UUID references; confirm clip actually animates spriteFrame')
            self.cocos.append({'file':str(path),'duration':duration,'sample':rate,'timeArrays':len(tracks),'assetRefs':len(refs),'unresolvedRefs':len(unresolved),'editorImportVerified':False})
        except (OSError,ValueError,TypeError) as exc:self.error(path,'Invalid Cocos animation: '+str(exc))


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('paths',nargs='+',type=Path);parser.add_argument('--report',type=Path);parser.add_argument('--strict-binary-alpha',action='store_true');parser.add_argument('--require-gifs',action='store_true');parser.add_argument('--require-cocos',action='store_true');args=parser.parse_args()
    audit=Audit(args.strict_binary_alpha);json_paths=set();roots=[]
    for path in args.paths:
        if not path.exists():audit.error(path,'Input path does not exist');continue
        roots.append(path if path.is_dir() else path.parent)
        json_paths.update(path.rglob('*.json') if path.is_dir() else [path])
    for path in sorted(json_paths):
        try:data=read(path)
        except (OSError,ValueError) as exc:audit.warn(path,'Unreadable JSON: '+str(exc));continue
        if isinstance(data,dict) and isinstance(data.get('frames'),(dict,list)) and ('animations' in data or data.get('meta',{}).get('frameTags')):
            try:audit.manifest(path,data)
            except (OSError,ValueError,TypeError,KeyError,AttributeError) as exc:audit.error(path,'Manifest validation failed: '+str(exc))
    gif_paths={p for root in roots for p in root.rglob('*.gif')};anim_paths={p for root in roots for p in root.rglob('*.anim')};known_uuids=set()
    for root in roots:
        for path in root.rglob('*.meta'):
            try:
                for node in walk_tree(read(path)):
                    if isinstance(node.get('uuid'),str):known_uuids.add(node['uuid'])
            except (OSError,ValueError):continue
    for path in sorted(gif_paths):audit.gif(path)
    for path in sorted(anim_paths):audit.anim(path,known_uuids)
    if not audit.manifests:audit.error(args.paths[0],'No supported character animation manifest found')
    if args.require_gifs and not gif_paths:audit.error(args.paths[0],'No GIF deliverable found')
    if args.require_cocos and not anim_paths:audit.error(args.paths[0],'No Cocos .anim deliverable found')
    report={'passed':not audit.errors,'scope':'Read-only file/format QA; no Cocos Editor import or anatomy approval is implied.','manifestCount':len(audit.manifests),'frameCount':sum(m['frameCount'] for m in audit.manifests),'clipCount':sum(m['clipCount'] for m in audit.manifests),'gifCount':len(audit.gifs),'cocosClipCount':len(audit.cocos),'errors':audit.errors,'warnings':audit.warnings,'manifests':audit.manifests,'gifs':audit.gifs,'cocos':audit.cocos}
    if args.report:args.report.parent.mkdir(parents=True,exist_ok=True);args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k not in ['manifests','gifs','cocos']},ensure_ascii=False,indent=2))
    return 0 if report['passed'] else 1


if __name__=='__main__':sys.exit(main())
