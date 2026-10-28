"""Render exported tile layers for authoring QA; this does not run the engine."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT.parent / "docs" / "previews" / "r01"
DEST.mkdir(parents=True, exist_ok=True)
atlas = Image.open(ROOT / "assets/maps/r01/prototype.png").convert("RGBA")
font_path = Path("C:/Windows/Fonts/msyh.ttc")
font = ImageFont.truetype(str(font_path), 14) if font_path.exists() else ImageFont.load_default()

for map_id in ("r01_world", "r01_town"):
    data = json.loads((ROOT / f"assets/content/maps/{map_id}.json").read_text(encoding="utf-8"))
    logic, view = data["logic"], data["view"]
    image = Image.new("RGBA", (logic["width"] * 32, logic["height"] * 32), "#161c1c")
    for layer in view["layers"]:
        for index, gid in enumerate(layer["data"]):
            if not gid:
                continue
            sx, sy = (gid - 1) % 8 * 32, (gid - 1) // 8 * 32
            tile = atlas.crop((sx, sy, sx + 32, sy + 32))
            image.alpha_composite(tile, (index % logic["width"] * 32, index // logic["width"] * 32))
    draw = ImageDraw.Draw(image)
    for portal in logic["portals"]:
        x, y = portal["x"] * 32, portal["y"] * 32
        draw.rectangle((x + 2, y + 2, x + 29, y + 29), outline="#ffe191", width=3)
    for obj in logic["objects"]:
        x, y = obj["x"] * 32, obj["y"] * 32
        if obj["kind"] in ("story", "visible-enemy"):
            draw.rectangle((x + 9, y + 8, x + 21, y + 27), fill="#e0c98d" if obj["kind"] == "story" else "#d76a52")
        draw.text((max(3, min(x - 5, image.width - 170)), y - 21), obj["label"], fill="#fff1c5", stroke_width=2, stroke_fill="#24251e", font=font)
    draw.text((15, 6), f"{logic['sceneKey']} / 占位资源地图导出预览（非引擎截图）", font=font, fill="white", stroke_width=2, stroke_fill="black")
    image.convert("RGB").save(DEST / f"{logic['sceneKey']}.png")
    if map_id == "r01_world":
        for name, bounds in {"gate": (28, 7, 37, 14), "townsperson": (9, 5, 19, 12)}.items():
            image.crop(tuple(v * 32 for v in bounds)).convert("RGB").save(DEST / f"World_R01.{name}.png")
print(f"Rendered two full maps and two detail previews to {DEST}; engine rendering remains unverified.")
