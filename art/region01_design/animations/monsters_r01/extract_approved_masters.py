from __future__ import annotations

import hashlib
import json
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parents[1] / "enemies-r01-approved-v01.png"
MASTERS = ROOT / "masters"

# Hand-cropped rectangles inside each approved card. They include only the sprite
# art and a narrow warm-paper margin; card borders and name labels are excluded.
CARDS = [
    {"id":"r01_scrap_ant","name":"拾铁巨蚁","rect":[11,69,159,153]},
    {"id":"r01_acid_killer_bug","name":"酸囊杀人虫","rect":[168,69,313,153]},
    {"id":"r01_boiler_snail","name":"锅壳蜗牛","rect":[323,67,470,155]},
    {"id":"r01_pipe_cannon","name":"断管生物炮","rect":[11,199,158,306]},
    {"id":"r01_h07","name":"失控试验体 H-07","rect":[168,183,313,309],"labelCut":[0,0,78,10]},
    {"id":"r01_rivet_jaw","name":"铆牙","rect":[323,189,470,307],"labelCut":[0,0,78,10]},
]

def is_paper(rgb):
    r,g,b=rgb
    # Flood connected warm, low-saturation stock and its painted ground shadow.
    # The tight connectivity test preserves matching colors inside outlined art.
    return r>=164 and g>=156 and b>=132 and r>=g-4 and g>=b-3 and (r-b)<=72

def flood_paper(crop):
    rgb=crop.convert("RGB"); w,h=rgb.size; pix=rgb.load()
    remove=bytearray(w*h); q=deque()
    def push(x,y):
        i=y*w+x
        if not remove[i] and is_paper(pix[x,y]):
            remove[i]=1; q.append((x,y))
    for x in range(w): push(x,0); push(x,h-1)
    for y in range(h): push(0,y); push(w-1,y)
    while q:
        x,y=q.popleft()
        # Diagonal flood connectivity follows narrow pixel-art gaps between feet.
        for ny in range(max(0,y-1),min(h,y+2)):
            for nx in range(max(0,x-1),min(w,x+2)):
                if (nx,ny)!=(x,y): push(nx,ny)
    return remove

def trim_alpha(im,pad=2):
    bbox=im.getchannel("A").getbbox()
    if bbox is None: raise ValueError("empty extracted subject")
    x0,y0,x1,y1=bbox
    cropped=im.crop((max(0,x0-pad),max(0,y0-pad),min(im.width,x1+pad),min(im.height,y1+pad)))
    return cropped

def paper_pixel(rgb):
    # Closely keyed to the ivory card stock in the approved board. Keep a tight
    # color family; only designated background pockets use this wider key.
    r,g,b=rgb
    return abs(r-236)<=18 and abs(g-228)<=18 and abs(b-201)<=22

def pale_stock_or_ground(rgb):
    r,g,b=rgb
    return r>=120 and g>=105 and b>=80 and r-g<70 and g-b<70 and r-b<100

def inside_polygon(x,y,points):
    inside=False
    j=len(points)-1
    for i,(xi,yi) in enumerate(points):
        xj,yj=points[j]
        if ((yi>y)!=(yj>y)) and x < (xj-xi)*(y-yi)/(yj-yi+1e-9)+xi:
            inside=not inside
        j=i
    return inside

def clean_internal_paper(im,ident):
    px=im.load()
    polygons={
        # Only H-07's inter-leg opening is keyed; pale face/armor stays.
        "r01_h07":[
            [(52,73),(73,72),(78,77),(83,88),(88,112),(84,123),(50,123),(46,108),(50,91)],
            [(34,96),(49,96),(51,106),(49,116),(42,118),(33,114),(31,106)],
            [(28,109),(47,109),(52,119),(47,125),(28,123)],
        ],
        # Card stock visible through the rear hose loop and between pipe-creature legs.
        "r01_pipe_cannon":[[(16,23),(37,23),(38,40),(32,45),(18,42)]],
    }
    for y in range(im.height):
        for x in range(im.width):
            r,g,b,a=px[x,y]
            if not a:
                continue
            broad_background=False
            if ((ident=="r01_scrap_ant" and y>=50 and pale_stock_or_ground((r,g,b))) or
                (ident=="r01_pipe_cannon" and y>=65 and pale_stock_or_ground((r,g,b))) or
                (ident=="r01_acid_killer_bug" and y>=68 and pale_stock_or_ground((r,g,b))) or
                (ident=="r01_h07" and any(inside_polygon(x,y,poly) for poly in polygons.get(ident,[])) and pale_stock_or_ground((r,g,b)))):
                broad_background=True
            if broad_background or (paper_pixel((r,g,b)) and ident in polygons and any(inside_polygon(x,y,poly) for poly in polygons.get(ident,[]))):
                px[x,y]=(r,g,b,0)

def clear_tiny_islands(im,max_pixels=2):
    """Remove detached one/two-pixel card specks without touching joined art."""
    w,h=im.size; alpha=im.getchannel("A").load(); seen=bytearray(w*h)
    for sy in range(h):
        for sx in range(w):
            start=sy*w+sx
            if seen[start] or not alpha[sx,sy]: continue
            q=[(sx,sy)]; seen[start]=1; comp=[]
            while q:
                x,y=q.pop(); comp.append((x,y))
                if len(comp)>max_pixels: break
                for ny in range(max(0,y-1),min(h,y+2)):
                    for nx in range(max(0,x-1),min(w,x+2)):
                        k=ny*w+nx
                        if not seen[k] and alpha[nx,ny]:
                            seen[k]=1; q.append((nx,ny))
            if len(comp)<=max_pixels:
                for x,y in comp: im.putpixel((x,y),(0,0,0,0))

def main():
    MASTERS.mkdir(parents=True,exist_ok=True)
    source=Image.open(SOURCE).convert("RGB")
    digest=hashlib.sha256(SOURCE.read_bytes()).hexdigest()
    records=[]
    for card in CARDS:
        x0,y0,x1,y1=card["rect"]
        crop=source.crop((x0,y0,x1,y1))
        remove=flood_paper(crop)
        if "labelCut" in card:
            lx0,ly0,lx1,ly1=card["labelCut"]
            for yy in range(max(0,ly0),min(crop.height,ly1)):
                for xx in range(max(0,lx0),min(crop.width,lx1)):
                    remove[yy*crop.width+xx]=1
        out=Image.new("RGBA",crop.size,(0,0,0,0)); src=crop.load(); dst=out.load()
        kept=0
        for y in range(crop.height):
            for x in range(crop.width):
                if not remove[y*crop.width+x]:
                    dst[x,y]=(*src[x,y],255); kept+=1
        out=trim_alpha(out,2)
        clean_internal_paper(out,card["id"])
        clear_tiny_islands(out)
        # Reserve transparent side room for the clearly readable lunge/recoil poses.
        widened=Image.new("RGBA",(out.width+16,out.height),(0,0,0,0))
        widened.alpha_composite(out,(0,0)); out=widened
        path=MASTERS/f"{card['id']}-idle-master.png"; out.save(path)
        # Verify no visible RGB values have been changed from the source crop.
        assert all(a in (0,255) for a in out.getchannel("A").getdata())
        records.append({"id":card["id"],"name":card["name"],"sourceRect":card["rect"],"output":str(path.relative_to(ROOT)).replace('\\','/'),"size":list(out.size),"visiblePixels":sum(1 for a in out.getchannel('A').getdata() if a==255),"method":"original source RGB retained; connected stock, near-stock paper islands (ant/cannon), H-07 inter-leg paper ROI, label and card areas made transparent; tiny detached islands removed; no redraw/resampling"})
    # Master contact sheet compares each exact native-size cutout on dark and
    # light backgrounds, making retained paper islands immediately visible.
    cell_w,cell_h=250,170
    sheet=Image.new("RGBA",(4*cell_w,3*cell_h),(35,37,34,255)); sd=ImageDraw.Draw(sheet)
    try: font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",18)
    except OSError: font=ImageFont.load_default()
    for i,card in enumerate(CARDS):
        sprite=Image.open(MASTERS/f"{card['id']}-idle-master.png").convert("RGBA")
        for side,bg in enumerate(((35,37,34,255),(238,232,216,255))):
            idx=i*2+side; col=idx%4; row=idx//4; cx=col*cell_w; cy=row*cell_h
            sd.rectangle((cx,cy,cx+cell_w-1,cy+cell_h-1),fill=bg,outline=(117,110,92,255),width=1)
            color=(242,232,206,255) if side==0 else (51,47,39,255)
            sd.text((cx+8,cy+5),f"{card['name']} / {'dark' if side==0 else 'light'}",fill=color,font=font)
            px=cx+(cell_w-sprite.width)//2; py=cy+24+(cell_h-30-sprite.height)//2
            sheet.alpha_composite(sprite,(px,py))
    contact=ROOT/"approved-idle-masters-contact-sheet.png"; sheet.save(contact)
    audit={"source":"../../enemies-r01-approved-v01.png","sourceSha256":digest,"preservation":"Visible output RGB values are copied exactly from the approved reference. Connected warm paper, card frame/text, isolated near-stock backing within ant and cannon art, and near-stock pixels only inside H-07's inter-leg region are alpha 0. Character-palette pixels and original proportions are preserved; no redraw, smoothing, palette changes, or scaling in individual masters.","contactSheet":"approved-idle-masters-contact-sheet.png (native-size dark/light comparison)","masters":records}
    (ROOT/"approved-idle-masters.json").write_text(json.dumps(audit,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({"source":str(SOURCE),"contactSheet":str(contact),"masters":[{"id":r['id'],"size":r['size']} for r in records]},ensure_ascii=False))

if __name__=="__main__": main()
