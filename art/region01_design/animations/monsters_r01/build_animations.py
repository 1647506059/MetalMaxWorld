from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageChops

ROOT = Path(__file__).resolve().parent
MASTERS = ROOT / "masters"
FRAMES = ROOT / "frames"
IDS = [
    "r01_scrap_ant", "r01_acid_killer_bug", "r01_boiler_snail",
    "r01_pipe_cannon", "r01_h07", "r01_rivet_jaw",
]
NAMES = ["拾铁巨蚁", "酸囊杀人虫", "锅壳蜗牛", "断管生物炮", "失控试验体 H-07", "铆牙"]

def shift_region(base: Image.Image, box, dx: int, dy: int) -> Image.Image:
    """Move a hand-selected articulated patch by integer pixels, no filtering."""
    x0,y0,x1,y1=box
    out=base.copy()
    patch=base.crop(box)
    clear=Image.new("RGBA",patch.size,(0,0,0,0))
    out.paste(clear,(x0,y0))
    out.alpha_composite(patch,(x0+dx,y0+dy))
    return out

def shift_polygon(base: Image.Image, points, dx: int, dy: int) -> Image.Image:
    """Move only a hand-outlined articulated silhouette, leaving neighboring pixels."""
    mask=Image.new("L",base.size,0)
    ImageDraw.Draw(mask).polygon(points,fill=255)
    patch=base.copy()
    a=ImageChops.multiply(base.getchannel("A"),mask)
    patch.putalpha(a)
    out=base.copy(); alpha=out.getchannel("A")
    # Clear only the polygon's selected opaque pixels, not a rectangular cutout.
    out.putalpha(ImageChops.multiply(alpha,ImageChops.invert(mask)))
    out.alpha_composite(patch,(dx,dy))
    return out

def attack_pose(base: Image.Image, ident: str, phase: int) -> Image.Image:
    """Move only the named articulated part; all transforms use whole pixels."""
    if ident=="r01_scrap_ant":
        if phase==1: return shift_region(base,(126,40,147,61),5,0) # mandibles jab
        if phase==2: return shift_region(base,(102,50,124,77),5,1) # front foot thrust
        if phase==3: return shift_region(base,(126,40,147,61),2,0) # recoil
        if phase==3: return shift_region(base,(126,40,147,61),1,0) # recoil
    elif ident=="r01_acid_killer_bug":
        if phase==1: return shift_region(base,(117,20,143,59),-4,1) # head draws in
        if phase==2: return shift_region(base,(117,20,143,59),6,-1) # head lunges
        if phase==3: return shift_region(base,(117,20,143,59),2,0) # head settles
        if phase==3: return shift_region(base,(117,20,143,59),2,0) # head settles
    elif ident=="r01_boiler_snail":
        if phase==1: return shift_region(base,(122,8,150,39),7,-2) # eye stalks extend
        if phase==2: return shift_region(base,(122,8,150,39),2,0) # retract
        if phase==3: return shift_region(base,(122,8,150,39),1,0) # stalks settle
        if phase==3: return shift_region(base,(122,8,150,39),2,0) # stalks settle
    elif ident=="r01_pipe_cannon":
        if phase==1: return base.copy() # charge in place; barrel remains aligned
        if phase==2: return shift_region(base,(82,4,147,19),-8,0) # barrel recoil
        if phase==3: return shift_region(base,(82,4,147,19),-2,0) # barrel returns
    elif ident=="r01_h07":
        if phase==1:
            out=shift_region(base,(22,59,97,79),0,-7) # raises firearm
            return shift_region(out,(84,43,105,63),0,-5) # forearm follows
        if phase==2:
            out=shift_region(base,(22,59,97,79),-2,-2) # firing recoil
            return shift_region(out,(84,43,105,63),-1,-1)
        if phase==3:
            out=shift_region(base,(22,59,97,79),0,-2) # weapon settles
            return shift_region(out,(84,43,105,63),0,-1)
        if phase==3:
            out=shift_region(base,(22,59,97,79),0,-2) # weapon settles
            return shift_region(out,(84,43,105,63),0,-1)
    elif ident=="r01_rivet_jaw":
        if phase==1:
            out=shift_region(base,(125,8,147,45),0,-7) # upper jaw opens
            return shift_region(out,(124,55,147,87),0,7) # lower jaw drops
        if phase==2:
            out=shift_region(base,(125,8,147,45),0,3) # clamps close
            return shift_region(out,(124,55,147,87),0,-3)
        if phase==3:
            out=shift_region(base,(125,8,147,45),0,-1) # jaws settle
            return shift_region(out,(124,55,147,87),0,1)
        if phase==3:
            out=shift_region(base,(125,8,147,45),0,-1) # jaws settle
            return shift_region(out,(124,55,147,87),0,1)
    return base.copy()

def subtle_idle(base: Image.Image, ident: str) -> Image.Image:
    im = base.copy()
    d = ImageDraw.Draw(im)
    # Two-pixel breathing/blink cues, placed on existing highlights; no silhouette
    # or body structure is moved and no source pixel is resampled.
    pulse = {
        "r01_scrap_ant": (113, 34, (242, 184, 65, 255)),
        "r01_acid_killer_bug": (128, 37, (243, 197, 68, 255)),
        "r01_boiler_snail": (124, 15, (247, 206, 90, 255)),
        "r01_pipe_cannon": (123, 57, (213, 170, 80, 255)),
        "r01_h07": (91, 12, (214, 74, 46, 255)),
        "r01_rivet_jaw": (89, 24, (239, 171, 40, 255)),
    }[ident]
    x, y, color = pulse
    for xx, yy in ((x,y),(x+1,y)):
        if xx < im.width and yy < im.height and im.getpixel((xx,yy))[3]:
            im.putpixel((xx,yy), color)
    return im

def burst(base: Image.Image, ident: str, phase: int) -> Image.Image:
    im = base.copy()
    d = ImageDraw.Draw(im)
    # Attack effects attach to mouth / muzzle and change visibly between the
    # active and traveling/fading poses. Coordinates are local native pixels.
    effects = {
        "r01_scrap_ant": (132, 43, "bite"),
        "r01_acid_killer_bug": (132, 41, "acid"),
        "r01_boiler_snail": (133, 50, "acid"),
        "r01_pipe_cannon": (138, 5, "muzzle"),
        "r01_h07": (84, 67, "muzzle"),
        "r01_rivet_jaw": (128, 56, "clamp"),
    }
    x, y, kind = effects[ident]
    part_shift={
        "r01_scrap_ant":((5,0),(0,0)),
        "r01_acid_killer_bug":((-4,1),(6,-1)),
        "r01_boiler_snail":((7,-2),(2,0)),
        "r01_pipe_cannon":((0,0),(-8,0)),
        "r01_h07":((0,-7),(-2,-2)),
        "r01_rivet_jaw":((0,0),(0,0)),
    }[ident][phase-1]
    x+=part_shift[0]; y+=part_shift[1]
    if phase == 1:
        if kind == "acid":
            # Ochre / pale green droplet pixels travel a short distance right.
            d.rectangle((x, y, x+3, y+3), fill=(221, 185, 73, 255))
            d.rectangle((x+1, y+1, x+2, y+2), fill=(255, 233, 133, 255))
            d.point((x+4, y+1), fill=(170, 191, 57, 255))
        elif kind == "bite":
            d.rectangle((x,y,x+2,y+3),fill=(241,174,61,255))
            d.point((x+1,y+1),fill=(255,231,117,255))
            d.point((x+3,y),fill=(238,194,70,255))
        elif kind == "clamp":
            d.rectangle((x,y,x+3,y+2),fill=(244,190,67,255))
            d.point((x+1,y+1),fill=(255,229,118,255))
            d.point((x+4,y-1),fill=(225,216,185,255))
        else:
            # Crisp compact flash attaches directly to the barrel end.
            d.rectangle((x, y, x + 3, y + 4), fill=(255, 241, 171, 255))
            d.rectangle((x + 1, y + 1, x + 2, y + 3), fill=(255, 250, 205, 255))
            d.point((x + 4, y + 1), fill=(243, 155, 47, 255))
    elif phase == 2:
        if kind == "acid":
            d.rectangle((x + 4, y, x + 6, y+2), fill=(221, 185, 73, 255))
            d.point((x + 5, y+1), fill=(255, 233, 133, 255))
        elif kind == "bite":
            d.rectangle((x + 3, y, x + 4, y+2), fill=(238, 194, 70, 255))
            d.point((x + 5, y+1), fill=(241, 174, 61, 255))
        elif kind == "clamp":
            d.rectangle((x + 4, y, x + 5, y+1), fill=(224, 136, 44, 255))
            d.point((x + 6, y), fill=(225, 216, 185, 255))
        else:
            d.rectangle((x + 3, y + 1, x + 5, y + 3), fill=(210, 111, 40, 255))
    return im

def main():
    FRAMES.mkdir(parents=True, exist_ok=True)
    entries = []
    atlas_cells = []
    for ident, name in zip(IDS, NAMES):
        base = Image.open(MASTERS / f"{ident}-idle-master.png").convert("RGBA")
        # Two idle poses; frame 0 is the exact extracted approved master.
        idle = [base, subtle_idle(base, ident)]
        # Four-frame, non-looping attacks: anticipation, active effect, decay, settle.
        attack = [base.copy(), burst(attack_pose(base, ident, 1), ident, 1),
                  burst(attack_pose(base, ident, 2), ident, 2), attack_pose(base, ident, 3)]
        actions = {"idle": idle, "attack": attack}
        action_meta = {}
        for action, sequence in actions.items():
            paths = []
            durations = [320, 320] if action == "idle" else [100, 100, 140, 180]
            for i, frame in enumerate(sequence):
                rel = Path("frames") / ident / f"{action}_{i:02d}.png"
                path = ROOT / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                frame.save(path)
                paths.append(rel.as_posix())
                atlas_cells.append((name, action, i, frame.copy(), durations[i]))
            action_meta[action] = {
                "frames": paths,
                "durationsMs": durations,
                "loop": action == "idle",
            }
        entries.append({
            "id": ident, "name": name,
            "sourceMaster": f"masters/{ident}-idle-master.png",
            "size": {"width": base.width, "height": base.height},
            "anchor": {"x": base.width // 2 - 8, "y": base.height - 1},
            "facing": "right",
            "actions": action_meta,
            "notes": "idle_00逐像素保留批准稿；idle_01为局部高光变化。attack为原生像素整数位移与独立效果帧，不缩放。管炮虫炮管保持固定，身体暂静止，以炮口闪光表现攻击。",
        })
    # Deterministic packed atlas: each strip is padded to the largest native
    # sprite size; no frame is scaled. Metadata retains exact frame rectangles.
    max_w = max(c[3].width for c in atlas_cells)
    max_h = max(c[3].height for c in atlas_cells)
    cols = 4
    rows = (len(atlas_cells) + cols - 1) // cols
    atlas = Image.new("RGBA", (cols * max_w, rows * max_h), (0, 0, 0, 0))
    atlas_frames = []
    for i, (name, action, idx, frame, duration) in enumerate(atlas_cells):
        col, row = i % cols, i // cols
        x, y = col * max_w, row * max_h
        atlas.alpha_composite(frame, (x, y))
        atlas_frames.append({"name": name, "action": action, "index": idx,
                             "rect": {"x": x, "y": y, "width": frame.width, "height": frame.height},
                             "durationMs": duration})
    atlas.save(ROOT / "monsters-r01-atlas.png")
    metadata = {
        "version": "region01-monsters-animations-v01",
        "reference": "../../enemies-r01-approved-v01.png",
        "frameOrigin": "each idle_00 is an exact-RGB extraction of the approved illustration; card stock, frame/text and documented internal paper regions are transparent",
        "atlas": {"file": "monsters-r01-atlas.png", "width": atlas.width, "height": atlas.height,
                  "framePacking": "4 columns, native pixel size, no scaling", "frames": atlas_frames},
        "monsters": entries,
    }
    (ROOT / "monsters-r01-metadata.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    # Contact sheet, enlarged only with nearest-neighbor for visual checking.
    cw, ch = 360, 300
    preview_cells = []
    for i, ident in enumerate(IDS):
        name = NAMES[i]
        preview_cells.append((name, "idle", 0, Image.open(FRAMES/ident/"idle_00.png").convert("RGBA")))
        for attack_idx in (1,2,3):
            preview_cells.append((name, "attack", attack_idx, Image.open(FRAMES/ident/f"attack_{attack_idx:02d}.png").convert("RGBA")))
    sheet = Image.new("RGBA", (4*cw, 6*ch), (35,37,34,255)); draw = ImageDraw.Draw(sheet)
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 15)
    except OSError:
        font = None
    for i, (name, action, idx, frame) in enumerate(preview_cells):
        x, y = (i % 4) * cw, (i // 4) * ch
        tile=20
        for yy in range(y,y+ch,tile):
            for xx in range(x,x+cw,tile):
                c=(44,46,44,255) if ((xx-x)//tile+(yy-y)//tile)%2==0 else (61,63,59,255)
                draw.rectangle((xx,yy,min(xx+tile-1,x+cw-1),min(yy+tile-1,y+ch-1)),fill=c)
        draw.rectangle((x+2,y+2,x+cw-3,y+ch-3), outline=(117,110,92,255))
        draw.text((x+10,y+7), f"{name} / {action} {idx}", fill=(242,232,206,255), font=font)
        show = frame.resize((frame.width*2, frame.height*2), Image.Resampling.NEAREST)
        sheet.alpha_composite(show, (x+(cw-show.width)//2, y+36+(ch-40-show.height)//2))
    sheet.save(ROOT / "animation-contact-sheet.png")
    # Animated previews for quick review. Individual PNGs and atlas remain the
    # lossless, native-size production sources.
    for ident in IDS:
        for action in ("idle", "attack"):
            sequence = [Image.open(FRAMES/ident/f"{action}_{i:02d}.png").convert("RGBA") for i in range(2 if action=="idle" else 4)]
            durations = [320,320] if action=="idle" else [100,100,140,180]
            sequence[0].save(ROOT/f"{ident}-{action}.gif",save_all=True,append_images=sequence[1:],duration=durations,loop=0 if action=="idle" else 1,disposal=2,transparency=0)
    print("built", len(entries), "monsters;", len(atlas_cells), "frames")

if __name__ == "__main__":
    main()
