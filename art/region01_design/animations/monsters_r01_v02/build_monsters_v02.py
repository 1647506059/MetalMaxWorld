from __future__ import annotations

import json
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "source-sheets"
FRAMES = ROOT / "frames"
SCALED = ROOT / "sprites"
PREVIEWS = ROOT / "previews"
CLIENT = ROOT.parents[3] / "client" / "assets" / "resources" / "monsters" / "region01_v02"
ATLAS_PATH = ROOT / "monsters-r01-v02-atlas.png"
META_PATH = ROOT / "monsters-r01-v02-metadata.json"

SPECS = [
    ("r01_scrap_ant", "拾铁巨蚁", "scrap-ant-four-pose.png", "forward bite"),
    ("r01_acid_killer_bug", "酸囊杀人虫", "acid-bug-four-pose.png", "forward bite"),
    ("r01_boiler_snail", "锅壳蜗牛", "boiler-snail-four-pose.png", "head and eyestalk lunge"),
    ("r01_pipe_cannon", "断管生物炮", "pipe-cannon-four-pose.png", "braced cannon recoil, no projectile"),
    ("r01_h07", "失控试验体 H-07", "h07-four-pose.png", "raise weapon into attack pose, no projectile"),
    ("r01_rivet_jaw", "铆牙", "rivet-jaw-four-pose.png", "clamp bite"),
]

# Four generated columns map to idle A, idle B, attack wind-up, attack strike.
CELL_W, CELL_H = 256, 160
MAX_W, MAX_H = 160, 128
POSES = ("idle_00", "idle_01", "attack_00", "attack_01")


def ranges_from_occupancy(image: Image.Image, threshold: int = 128) -> list[tuple[int, int]]:
    alpha = image.getchannel("A")
    w, h = image.size
    active = [False] * w
    for x in range(w):
        active[x] = any(alpha.getpixel((x, y)) >= threshold for y in range(h))
    runs: list[tuple[int, int]] = []
    start = None
    for x, value in enumerate(active + [False]):
        if value and start is None:
            start = x
        elif not value and start is not None:
            runs.append((start, x))
            start = None
    return runs


def threshold_bbox(image: Image.Image, threshold: int = 32) -> tuple[int, int, int, int] | None:
    alpha = image.getchannel("A")
    mask = alpha.point(lambda value: 255 if value >= threshold else 0)
    return mask.getbbox()


def trim_alpha(image: Image.Image, pad: int = 8) -> Image.Image:
    box = threshold_bbox(image)
    if box is None:
        return image.copy()
    left, top, right, bottom = box
    return image.crop((max(0, left - pad), max(0, top - pad),
                       min(image.width, right + pad), min(image.height, bottom + pad)))


def crisp_alpha(image: Image.Image) -> Image.Image:
    red, green, blue, alpha = image.split()
    alpha = alpha.point(lambda value: 255 if value >= 128 else 0)
    return Image.merge("RGBA", (red, green, blue, alpha))


def checker(size: tuple[int, int], tile: int = 12) -> Image.Image:
    image = Image.new("RGBA", size, (0, 0, 0, 255))
    draw = ImageDraw.Draw(image)
    colors = ((52, 54, 56, 255), (72, 74, 76, 255))
    for y in range(0, size[1], tile):
        for x in range(0, size[0], tile):
            draw.rectangle((x, y, min(size[0] - 1, x + tile - 1), min(size[1] - 1, y + tile - 1)),
                           fill=colors[((x // tile) + (y // tile)) % 2])
    return image


def font(size: int) -> ImageFont.ImageFont:
    for candidate in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"):
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            pass
    return ImageFont.load_default()


def main() -> None:
    for path in (FRAMES, SCALED, PREVIEWS):
        path.mkdir(parents=True, exist_ok=True)

    atlas = Image.new("RGBA", (CELL_W * 4, CELL_H * len(SPECS)), (0, 0, 0, 0))
    metadata = {
        "id": "monsters_r01_v02",
        "source": "AI-redrawn from the approved region01 monster design board, preserving approved character identities and style cues.",
        "background": "transparent binary alpha; no baked paper, shadow, or projectile pixels",
        "direction": "right",
        "frameCell": {"width": CELL_W, "height": CELL_H},
        "atlas": ATLAS_PATH.name,
        "monsters": [],
    }

    preview_w, preview_h = 192, 146
    contact = Image.new("RGBA", (4 * preview_w + 180, len(SPECS) * preview_h), (35, 36, 37, 255))
    label_font = font(16)
    frame_font = font(12)
    draw = ImageDraw.Draw(contact)
    captions = ("待机 A", "待机 B", "攻击起势", "攻击动作")

    for row, (monster_id, name, filename, attack_name) in enumerate(SPECS):
        source_path = SOURCE / filename
        sheet = Image.open(source_path).convert("RGBA")
        runs = ranges_from_occupancy(sheet)
        if len(runs) != 4:
            raise ValueError(f"{filename}: expected 4 separated poses, found {len(runs)}: {runs}")

        raw_frames: list[Image.Image] = []
        for x0, x1 in runs:
            cell = sheet.crop((x0, 0, x1, sheet.height))
            raw_frames.append(trim_alpha(cell, pad=6))

        union_w = max(frame.width for frame in raw_frames)
        union_h = max(frame.height for frame in raw_frames)
        scale = min(MAX_W / union_w, MAX_H / union_h, 1.0)
        target_w = max(1, int(round(union_w * scale)))
        target_h = max(1, int(round(union_h * scale)))
        scale = min(target_w / union_w, target_h / union_h)

        out_frames: list[Image.Image] = []
        frame_records = []
        monster_frames_dir = FRAMES / monster_id
        monster_sprites_dir = SCALED / monster_id
        monster_frames_dir.mkdir(parents=True, exist_ok=True)
        monster_sprites_dir.mkdir(parents=True, exist_ok=True)

        for index, raw in enumerate(raw_frames):
            new_size = (max(1, int(round(raw.width * scale))), max(1, int(round(raw.height * scale))))
            resized = raw.resize(new_size, Image.Resampling.NEAREST)
            resized = crisp_alpha(resized)
            # Every pose shares a fixed canvas and a bottom-center anchor to prevent frame jitter.
            canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
            place_x = (target_w - resized.width) // 2
            place_y = target_h - resized.height
            canvas.alpha_composite(resized, (place_x, place_y))
            out_frames.append(canvas)
            filename_out = f"{POSES[index]}.png"
            canvas.save(monster_frames_dir / filename_out)
            canvas.save(monster_sprites_dir / filename_out)

            atlas_x = index * CELL_W + (CELL_W - target_w) // 2
            atlas_y = row * CELL_H + CELL_H - 8 - target_h
            atlas.alpha_composite(canvas, (atlas_x, atlas_y))
            frame_records.append({
                "id": POSES[index],
                "rect": {"x": atlas_x, "y": atlas_y, "width": target_w, "height": target_h},
                "anchor": {"x": target_w // 2, "y": target_h},
                "sourcePoseColumn": index,
            })

            checker_cell = checker((preview_w, preview_h))
            view = resized.copy()
            view.thumbnail((preview_w - 16, preview_h - 32), Image.Resampling.NEAREST)
            checker_cell.alpha_composite(view, ((preview_w - view.width) // 2, 22 + preview_h - 32 - view.height))
            contact.alpha_composite(checker_cell, (180 + index * preview_w, row * preview_h))
            draw.text((180 + index * preview_w + 5, row * preview_h + 4), captions[index], font=frame_font,
                      fill=(245, 238, 218, 255))

        idle = [out_frames[0], out_frames[1]]
        attack = [out_frames[0], out_frames[2], out_frames[3], out_frames[1]]
        durations = {"idle": [340, 340], "attack": [110, 110, 150, 180]}
        idle[0].save(PREVIEWS / f"{monster_id}-idle.gif", save_all=True, append_images=idle[1:],
                     duration=durations["idle"], loop=0, disposal=2, transparency=0)
        attack[0].save(PREVIEWS / f"{monster_id}-attack.gif", save_all=True, append_images=attack[1:],
                       duration=durations["attack"], loop=0, disposal=2, transparency=0)

        draw.text((12, row * preview_h + 10), name, font=label_font, fill=(255, 244, 215, 255))
        draw.text((12, row * preview_h + 36), monster_id, font=frame_font, fill=(180, 186, 178, 255))
        metadata["monsters"].append({
            "id": monster_id,
            "name": name,
            "attackPose": attack_name,
            "frames": frame_records,
            "clips": {
                "idle": {"frames": [POSES[0], POSES[1]], "durationsMs": durations["idle"], "loop": True},
                "attack": {"frames": [POSES[0], POSES[2], POSES[3], POSES[1]], "durationsMs": durations["attack"], "loop": False},
            },
        })

    atlas.save(ATLAS_PATH)
    contact.save(ROOT / "animation-contact-sheet.png")
    META_PATH.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    template = (ROOT / "preview.template.html").read_text(encoding="utf-8")
    preview_html = template.replace("__MONSTER_DATA__", json.dumps(metadata, ensure_ascii=False, separators=(",", ":")))
    (ROOT / "preview.html").write_text(preview_html, encoding="utf-8")

    # The versioned client folder is kept separate from v01 until the user chooses to switch.
    CLIENT.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(SCALED, CLIENT / "sprites", dirs_exist_ok=True)
    shutil.copy2(ATLAS_PATH, CLIENT / ATLAS_PATH.name)
    shutil.copy2(META_PATH, CLIENT / META_PATH.name)
    shutil.copy2(ROOT / "animation-contact-sheet.png", CLIENT / "animation-contact-sheet.png")
    shutil.copy2(ROOT / "preview.html", CLIENT / "preview.html")


if __name__ == "__main__":
    main()
