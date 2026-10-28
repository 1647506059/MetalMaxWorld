from __future__ import annotations

import json
import shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageChops

ROOT = Path(__file__).resolve().parent
CLIENT = Path(__file__).resolve().parents[4] / "client" / "assets" / "resources" / "monsters" / "region01"
BG = (0, 0, 0, 0)
INK = "#201b1a"
SHADOW = "#47312a"
RUST_DARK = "#843717"
RUST = "#bd4d18"
ORANGE = "#e47726"
GOLD = "#f3ae42"
GREEN_DARK = "#334929"
GREEN = "#607735"
GREEN_LIGHT = "#99a848"
CREAM = "#ead6a0"
METAL_DARK = "#394046"
METAL = "#737778"
METAL_LIGHT = "#b5aaa0"
OCHRE = "#b77c2f"
OCHRE_LIGHT = "#e1b752"

SPECIES = [
    {"id":"r01_scrap_ant","name":"拾铁巨蚁","size":[64,48],"fps":6,"anchor":[0.5,1.0],"idle":2,"attack":4},
    {"id":"r01_acid_killer_bug","name":"酸囊杀人虫","size":[64,48],"fps":6,"anchor":[0.5,1.0],"idle":2,"attack":4},
    {"id":"r01_boiler_snail","name":"锅壳蜗牛","size":[64,48],"fps":5,"anchor":[0.5,1.0],"idle":2,"attack":3},
    {"id":"r01_pipe_cannon","name":"断管生物炮","size":[64,48],"fps":5,"anchor":[0.5,1.0],"idle":2,"attack":4},
    {"id":"r01_h07","name":"失控试验体 H-07","size":[64,80],"fps":6,"anchor":[0.5,1.0],"idle":2,"attack":4},
    {"id":"r01_rivet_jaw","name":"铆牙","size":[96,64],"fps":5,"anchor":[0.5,1.0],"idle":2,"attack":4},
]

def canvas(spec):
    return Image.new("RGBA", tuple(spec["size"]), BG)

def outline_line(d, pts, fill=INK, width=4):
    d.line(pts, fill=fill, width=width, joint="curve")

def poly(d, pts, fill, outline=INK, width=1):
    d.polygon(pts, fill=fill)
    if outline:
        d.line(pts + [pts[0]], fill=outline, width=width, joint="curve")

def ell(d, box, fill, outline=INK, width=1):
    d.ellipse(box, fill=fill, outline=outline, width=width)

def rect(d, box, fill, outline=INK, width=1):
    d.rectangle(box, fill=fill, outline=outline, width=width)

def ant(spec, pose):
    im=canvas(spec); d=ImageDraw.Draw(im); dy=[0,0,-1,0,1,0][pose] if pose >= 0 else 0
    # Six separate legs; the attack raises the foremost pair without moving the body anchor.
    legs=[((24,29),(18,34),(15,43)),((31,31),(29,37),(27,44)),((39,30),(43,36),(46,43))]
    if pose>=2:
        legs[2]=((39,30),(47,31),(51,37+(pose%2)))
    for a,b,c in legs:
        outline_line(d,[a,b,c],INK,4); outline_line(d,[a,b,c],RUST_DARK,2)
        d.point(c,fill=GOLD)
        aa=(a[0],a[1]+5); bb=(b[0]-2,b[1]+2); cc=(c[0]-1,c[1]+1)
        outline_line(d,[aa,bb,cc],INK,4); outline_line(d,[aa,bb,cc],RUST_DARK,2)
    # Three body segments, compact head and mandibles facing right.
    ell(d,(12,20+dy,34,37+dy),RUST,INK,2)
    ell(d,(27,20+dy,43,35+dy),ORANGE,INK,2)
    ell(d,(39,19+dy,54,33+dy),RUST,INK,2)
    ell(d,(46,20+dy,58,31+dy),ORANGE,INK,2)
    # thin scavenged plate on the abdomen
    poly(d,[(19,21+dy),(29,18+dy),(35,20+dy),(32,27+dy),(21,28+dy)],METAL_LIGHT,INK,1)
    d.line((21,23+dy,32,21+dy),fill=METAL_DARK,width=2)
    rect(d,(23,21+dy,25,23+dy),OCHRE_LIGHT,INK,1)
    # antennae and mandibles
    antenna_y=13 if pose%2==0 else 12
    outline_line(d,[(51,21+dy),(54,antenna_y),(61,8+(pose%2))],INK,2)
    outline_line(d,[(53,22+dy),(59,16),(62,16+pose%2)],INK,2)
    outline_line(d,[(52,28+dy),(57,33),(61,32)],INK,3)
    outline_line(d,[(52,27+dy),(58,25),(61,26)],INK,3)
    d.point((53,22+dy),fill=CREAM)
    return im

def killer_bug(spec, pose):
    im=canvas(spec); d=ImageDraw.Draw(im); lunge=2 if pose>=2 else 0; dy=[0,-1,0,-1,0,1][pose] if pose>=0 else 0
    # little gripping feet under the arched segmented body
    for i,x in enumerate((18,26,35,43)):
        hip=(x,34+dy); knee=(x-3,39+(i%2)); foot=(x-6,43)
        outline_line(d,[hip,knee,foot],INK,3); outline_line(d,[hip,knee,foot],GREEN_DARK,1)
    # Five overlapping segments; cream belly follows the low curved profile.
    segments=[(11,23),(19,17),(28,15),(37,17),(45,21)]
    for i,(x,y) in enumerate(segments):
        x+=lunge if i==4 else 0; y+=dy
        ell(d,(x,y,x+12,y+17),GREEN if i%2 else GREEN_LIGHT,INK,2)
        ell(d,(x+2,y+10,x+11,y+18),CREAM,INK,1)
    # Four visible ochre acid sacs
    for i,(x,y) in enumerate(((17,24),(26,20),(35,21),(43,25))):
        ell(d,(x,y+dy,x+6,y+7+dy),GOLD,INK,1); d.point((x+2,y+2+dy),fill=CREAM)
    # head and paired black mouth pincers
    hx=48+lunge; hy=20+dy
    ell(d,(hx,hy,hx+12,hy+12),GREEN_DARK,INK,2)
    ell(d,(hx+8,hy+4,hx+10,hy+6),CREAM,None)
    outline_line(d,[(hx+8,hy+9),(hx+12,hy+13),(hx+16,hy+12)],INK,2)
    outline_line(d,[(hx+9,hy+10),(hx+14,hy+9),(hx+16,hy+10)],INK,2)
    return im

def snail(spec, pose):
    im=canvas(spec); d=ImageDraw.Draw(im); stretch=2 if pose==2 else 0; dy=-1 if pose==1 else 0
    # trailing soft body and low contact shadow omitted (transparent background)
    poly(d,[(8,37),(13,31),(21,29),(28,31),(37,31),(44,34),(57,37),(60,42),(55,44),(14,44),(7,42)],OCHRE_LIGHT,INK,2)
    # shell: old pressure-vessel lid, still clearly a spiral snail shell
    ell(d,(13,8+dy,46,39+dy),RUST_DARK,INK,2)
    ell(d,(17,11+dy,43,36+dy),OCHRE,INK,2)
    # concentric spiral plates and old rim
    d.arc((21,14+dy,40,34+dy),25,330,fill=INK,width=2)
    d.arc((24,17+dy,37,31+dy),35,320,fill=METAL_DARK,width=2)
    d.arc((27,19+dy,35,29+dy),20,340,fill=OCHRE_LIGHT,width=2)
    d.line((18,31+dy,40,29+dy),fill=METAL_LIGHT,width=3)
    # riveted hatch on the shell
    ell(d,(24,16+dy,36,27+dy),METAL,INK,1)
    ell(d,(27,18+dy,33,24+dy),METAL_DARK,INK,1)
    for x,y in ((26,18+dy),(33,19+dy),(27,25+dy),(34,25+dy)):
        d.point((x,y),fill=CREAM)
    # eye stalks and head extend right; attack is a short forward body nudge
    headx=45+stretch
    outline_line(d,[(47,34),(50,27+dy),(52,20)],INK,3)
    outline_line(d,[(52,35),(56,28+dy),(59,21)],INK,3)
    ell(d,(49,16,54,21),OCHRE_LIGHT,INK,1); ell(d,(56,17,61,22),OCHRE_LIGHT,INK,1)
    d.point((52,18),fill=INK); d.point((59,19),fill=INK)
    poly(d,[(headx,34),(54+stretch,32),(60+stretch,35),(62+stretch,40),(56+stretch,43),(48+stretch,41)],OCHRE_LIGHT,INK,1)
    return im

def pipe_cannon(spec, pose):
    im=canvas(spec); d=ImageDraw.Draw(im); recoil=2 if pose==2 else (-1 if pose==3 else 0); dy=-1 if pose in (1,3) else 0
    # six insect legs
    for x in (22,31,40):
        for sign in (-1,1):
            a=(x,32+dy); b=(x+sign*4,37); c=(x+sign*7,43)
            outline_line(d,[a,b,c],INK,4); outline_line(d,[a,b,c],GREEN_DARK,2)
    # organism, not a vehicle: low six-legged body with a short fixed cannon over its back
    ell(d,(15+recoil,25+dy,43+recoil,39+dy),GREEN,INK,2)
    ell(d,(23+recoil,21+dy,39+recoil,31+dy),GREEN_LIGHT,INK,1)
    ell(d,(39+recoil,27+dy,50+recoil,37+dy),GREEN,INK,2)
    d.point((48+recoil,30+dy),fill=CREAM)
    # receiver and single short barrel, kept on the same line in every frame
    poly(d,[(21+recoil,21+dy),(26+recoil,14+dy),(44+recoil,14+dy),(49+recoil,18+dy),(45+recoil,25+dy),(28+recoil,26+dy)],METAL_DARK,INK,2)
    rect(d,(39+recoil,17+dy,60+recoil,21+dy),METAL,INK,1)
    rect(d,(57+recoil,18+dy,63+recoil,20+dy),METAL_LIGHT,INK,1)
    rect(d,(29+recoil,16+dy,35+recoil,18+dy),OCHRE,INK,1)
    # single torn hose
    outline_line(d,[(23+recoil,26+dy),(16+recoil,27),(12+recoil,32),(16+recoil,36),(21+recoil,34)],INK,3)
    outline_line(d,[(23+recoil,26+dy),(16+recoil,27),(12+recoil,32),(16+recoil,36),(21+recoil,34)],RUST,1)
    # subtle muzzle spark on the last firing pose; separate layer exported below too
    if pose==3:
        poly(d,[(63+recoil,15),(67+recoil,18),(63+recoil,19),(67+recoil,22),(62+recoil,21)],GOLD,None)
    return im

def h07(spec, pose):
    im=canvas(spec); d=ImageDraw.Draw(im); recoil=2 if pose==2 else 0; lean=1 if pose==1 else 0
    # legs, stable boots and restrained human proportions
    outline_line(d,[(27,48),(24,59),(19,71),(11,75)],INK,7); outline_line(d,[(27,48),(24,59),(19,71),(11,75)],METAL_DARK,4)
    outline_line(d,[(37,48),(40,60),(43,71),(50,75)],INK,7); outline_line(d,[(37,48),(40,60),(43,71),(50,75)],OCHRE,4)
    rect(d,(6,73,18,78),METAL_DARK,INK,2); rect(d,(45,73,56,78),METAL_DARK,INK,2)
    # armored torso and shoulders; the body stays non-gory and compact
    poly(d,[(25,25+lean),(34,21+lean),(44,26+lean),(47,42),(40,51),(25,47),(21,36)],METAL,INK,2)
    poly(d,[(26,30+lean),(34,27+lean),(41,31),(40,42),(29,43)],OCHRE,INK,1)
    # restraint harness: crossed gray straps, bolts, and a small amber indicator
    outline_line(d,[(24,28),(43,45)],INK,4); outline_line(d,[(24,28),(43,45)],METAL_LIGHT,2)
    outline_line(d,[(43,27),(25,44)],INK,4); outline_line(d,[(43,27),(25,44)],METAL_DARK,2)
    ell(d,(31,33,35,37),OCHRE_LIGHT,INK,1)
    # head and torn protective collar
    ell(d,(28,9,42,24),OCHRE_LIGHT,INK,2)
    poly(d,[(26,13),(29,8),(38,8),(43,13),(40,17),(31,16)],METAL_DARK,INK,1)
    rect(d,(36,16,40,19),METAL_LIGHT,INK,1)
    # left arm hangs separately; right forearm carries the salvageable 20mm module
    outline_line(d,[(24,29),(18,37),(20,45)],INK,7); outline_line(d,[(24,29),(18,37),(20,45)],OCHRE,4)
    outline_line(d,[(43,29),(48,35),(49+recoil,39)],INK,7); outline_line(d,[(43,29),(48,35),(49+recoil,39)],OCHRE,4)
    # single straight barrel; three vents and the clamp are stable and distinct
    rect(d,(41+recoil,35,53+recoil,41),METAL_LIGHT,INK,1)
    rect(d,(50+recoil,36,63+recoil,39),METAL_DARK,INK,1)
    rect(d,(61+recoil,37,64+recoil,38),METAL_LIGHT,INK,1)
    for x in (43+recoil,46+recoil,49+recoil): d.line((x,36,x,38),fill=METAL_DARK,width=1)
    rect(d,(47+recoil,34,51+recoil,35),RUST,INK,1)
    # tiny firing flash separate only on attack frame 2
    if pose==2:
        poly(d,[(64+recoil,35),(68+recoil,37),(64+recoil,39),(67+recoil,41),(62+recoil,40)],GOLD,None)
    return im

def crusher(spec, pose):
    im=canvas(spec); d=ImageDraw.Draw(im); swing=[0,0,2,-1][pose] if pose>=0 else 0
    # base and short heavy continuous treads
    rect(d,(13,42,79,59),METAL_DARK,INK,2)
    rect(d,(17,45,75,57),SHADOW,INK,1)
    for x in range(20,73,10):
        ell(d,(x,46,x+7,55),METAL,INK,1); d.point((x+3,50),fill=OCHRE_LIGHT)
    # broad yellow-ochre dismantler chassis
    poly(d,[(18,28),(27,20),(56,20),(70,27),(77,39),(70,48),(20,47)],OCHRE,INK,2)
    poly(d,[(25,25),(33,21),(53,22),(59,29),(48,31),(37,29)],OCHRE_LIGHT,INK,1)
    # one articulated arm ending in the asymmetric riveted crusher clamp
    outline_line(d,[(58,31),(68,26),(74,21+swing)],INK,9); outline_line(d,[(58,31),(68,26),(74,21+swing)],METAL,5)
    ell(d,(64,24,72,32),OCHRE,INK,2); ell(d,(67,27,69,29),METAL_LIGHT,INK,1)
    # upper and lower pincers remain a single clamp, animating open / close
    open_amount=7 if pose in (0,2) else (3 if pose==1 else 0)
    poly(d,[(72,20+swing),(81,8+open_amount),(91,10+open_amount),(84,23+swing),(79,28+swing)],METAL,INK,2)
    poly(d,[(74,30+swing),(84,35-open_amount),(92,31-open_amount),(84,25+swing),(79,27+swing)],METAL_DARK,INK,2)
    for x,y in ((81,15+open_amount),(84,29-open_amount),(69,28)):
        ell(d,(x-1,y-1,x+2,y+2),OCHRE_LIGHT,INK,1)
    # warning plate and bolted service cover
    rect(d,(30,30,47,39),OCHRE_LIGHT,INK,1)
    d.line((33,32,44,32),fill=RUST,width=2); d.line((34,35,43,35),fill=RUST,width=2)
    ell(d,(52,34,61,43),METAL_DARK,INK,1); ell(d,(55,37,58,40),OCHRE_LIGHT,None)
    return im

DRAW = [ant,killer_bug,snail,pipe_cannon,h07,crusher]

def make_effect(name, size, kind):
    im=Image.new("RGBA",size,BG); d=ImageDraw.Draw(im)
    if kind=="muzzle":
        poly(d,[(1,4),(8,7),(3,10),(10,12),(1,13),(5,9)],GOLD,None)
        d.point((5,8),fill=CREAM)
    elif kind=="acid":
        ell(d,(3,4,9,10),GREEN_LIGHT,INK,1); d.point((6,6),fill=CREAM)
    return im

def build():
    frames_root=ROOT/"frames"; frames_root.mkdir(parents=True,exist_ok=True)
    all_meta={"version":1,"style":"hard-edge pixel clusters; nearest-neighbor only","transparency":"RGBA alpha 0/255","direction":"enemy faces right","species":[]}
    contact=Image.new("RGBA",(3*200,2*120),(25,27,25,255)); cd=ImageDraw.Draw(contact)
    try:
        label_font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",12)
    except OSError:
        label_font=ImageFont.load_default()
    clips=[]
    for spec,drawfn,row in zip(SPECIES,DRAW,range(6)):
        w,h=spec["size"]; sdir=frames_root/spec["id"]; sdir.mkdir(exist_ok=True)
        ordered=[]; frame_records={}; clip_data={}
        clip_specs=[("idle",2,420,True),("attack",spec["attack"],120,False)]
        # Keep the two still poses genuinely distinct without changing identity.
        for clip,count,ms,loop in clip_specs:
            names=[]
            for index in range(count):
                img=drawfn(spec,index if clip=="attack" else index)
                filename=f"{clip}_{index:02d}.png"; img.save(sdir/filename)
                names.append(filename); ordered.append((clip,index,img.copy()))
                frame_records[filename]={"x":None,"y":None,"w":w,"h":h,"durationMs":ms,"anchor":{"x":spec["anchor"][0],"y":spec["anchor"][1]}}
            clip_data[clip]={"frames":names,"loop":loop,"frameDurationMs":ms}
        atlas=Image.new("RGBA",(w*len(ordered),h),BG)
        for i,(clip,index,img) in enumerate(ordered):
            atlas.alpha_composite(img,(w*i,0))
            filename=f"{clip}_{index:02d}.png"; frame_records[filename]["x"]=i*w; frame_records[filename]["y"]=0
        atlas_path=ROOT/f"{spec['id']}-atlas.png"; atlas.save(atlas_path)
        clip_data["atlas"]=atlas_path.name; clip_data["frameSize"]=[w,h]
        (sdir/f"{spec['id']}.json").write_text(json.dumps({"id":spec["id"],"name":spec["name"],"nativeSize":[w,h],"direction":"right","footAnchor":spec["anchor"],"clips":clip_data,"frames":frame_records},ensure_ascii=False,indent=2),encoding="utf-8")
        # Preview GIF for one continuous idle + attack demonstrator, no implicit game timing.
        preview_frames=[drawfn(spec,i) for i in range(2)] + [drawfn(spec,i) for i in range(spec["attack"])]
        gif_path=ROOT/f"{spec['id']}-preview.gif"
        preview_frames[0].save(gif_path,save_all=True,append_images=preview_frames[1:],duration=[420,420]+[120]*spec["attack"],loop=0,disposal=2,transparency=0)
        # composite contact sheet for visual review on a neutral dark slate
        cx=(row%3)*200; cy=(row//3)*120
        contact.alpha_composite(ordered[0][2],(cx+2,cy+20))
        contact.alpha_composite(ordered[2][2],(cx+w+6,cy+20))
        cd.text((cx+4,cy+3),spec["name"],fill=(239,230,203,255),font=label_font)
        all_meta["species"].append({"id":spec["id"],"name":spec["name"],"nativeSize":[w,h],"footAnchor":{"x":spec["anchor"][0],"y":spec["anchor"][1]},"clips":clip_data,"frames":frame_records,"atlas":atlas_path.name})
        clips.append({"id":spec["id"],"path":str(atlas_path),"preview":str(gif_path)})
    # separate FX overlays, independent of the creature's silhouette frames
    fxdir=ROOT/"effects"; fxdir.mkdir(exist_ok=True)
    make_effect("muzzle",(12,18),"muzzle").save(fxdir/"muzzle-pixel.png")
    make_effect("acid",(12,12),"acid").save(fxdir/"acid-droplet-pixel.png")
    contact.resize((1200,480),Image.Resampling.NEAREST).save(ROOT/"monster-r01-contact-sheet.png")
    (ROOT/"monsters-r01.animations.json").write_text(json.dumps(all_meta,ensure_ascii=False,indent=2),encoding="utf-8")
    # Bundle runtime-ready transparent atlases and the shared metadata.
    CLIENT.mkdir(parents=True,exist_ok=True)
    for item in clips:
        shutil.copy2(item["path"],CLIENT/Path(item["path"]).name)
    shutil.copy2(ROOT/"monsters-r01.animations.json",CLIENT/"monsters-r01.animations.json")
    for p in (fxdir/"muzzle-pixel.png",fxdir/"acid-droplet-pixel.png"):
        shutil.copy2(p,CLIENT/p.name)
    # Structural validation recorded beside the deliverable.
    checks=[]
    for spec in SPECIES:
        w,h=spec["size"]
        atlas=Image.open(ROOT/f"{spec['id']}-atlas.png").convert("RGBA")
        expected_w=w*(2+spec["attack"])
        assert atlas.size==(expected_w,h), (spec["id"],atlas.size)
        assert all(a in (0,255) for a in atlas.getchannel("A").getdata())
        folder=frames_root/spec["id"]
        idle0=Image.open(folder/"idle_00.png").convert("RGBA")
        idle1=Image.open(folder/"idle_01.png").convert("RGBA")
        assert ImageChops.difference(idle0,idle1).getbbox() is not None, f"{spec['id']} idle frames identical"
        attack_frames=[Image.open(folder/f"attack_{i:02d}.png").convert("RGBA") for i in range(spec["attack"])]
        assert all(ImageChops.difference(attack_frames[i],attack_frames[i+1]).getbbox() is not None for i in range(len(attack_frames)-1)), f"{spec['id']} attack poses do not change"
        checks.append(f"{spec['id']}: {2+spec['attack']} transparent frames in {expected_w}x{h} atlas; native dimensions {w}x{h}")
        checks.append(f"{spec['id']}: idle poses and each adjacent attack pose have distinct pixels")
    validation={"passed":True,"speciesCount":len(SPECIES),"idleClipCount":len(SPECIES),"attackClipCount":len(SPECIES),"checks":checks,"notes":["Each species has 2 distinct idle poses and a 3-4 frame attack clip.","Only transparent PNG frames are used; no interpolation, frame translation or concept-sheet crops.","Muzzle / acid cue pixels are separate optional overlays.","Hit and death clips are not included in this first pass."]}
    (ROOT/"validation.json").write_text(json.dumps(validation,ensure_ascii=False,indent=2),encoding="utf-8")

if __name__=="__main__": build()
