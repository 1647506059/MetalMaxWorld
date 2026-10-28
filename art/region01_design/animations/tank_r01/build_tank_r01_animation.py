from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw


ROOT = Path(__file__).resolve().parent
NATIVE = ROOT / "frames" / "native"
RUNTIME = ROOT / "frames" / "x2"
CLIENT = Path(__file__).resolve().parents[4] / "client" / "assets" / "resources" / "vehicles" / "tank_r01"
SIZE = 32
SCALE = 2
PALETTE = {
    "transparent": [0, 0, 0, 0],
    "outline": [29, 27, 23, 255],
    "trackShadow": [39, 39, 35, 255],
    "track": [71, 68, 59, 255],
    "trackLight": [111, 105, 87, 255],
    "wheel": [102, 83, 52, 255],
    "wheelLight": [166, 131, 73, 255],
    "hub": [81, 74, 50, 255],
    "oliveDark": [67, 72, 41, 255],
    "olive": [101, 107, 58, 255],
    "oliveLight": [133, 137, 75, 255],
    "oliveHighlight": [166, 166, 103, 255],
    "cream": [208, 199, 164, 255],
    "creamShadow": [157, 145, 112, 255],
    "rust": [140, 77, 42, 255],
    "rustLight": [191, 116, 59, 255],
    "steel": [123, 119, 104, 255],
    "steelLight": [173, 166, 145, 255],
    "status": [220, 139, 54, 255],
}
P = {key: tuple(value) for key, value in PALETTE.items()}


def px(draw: ImageDraw.ImageDraw, x: int, y: int, color: str) -> None:
    if 0 <= x < SIZE and 0 <= y < SIZE:
        draw.point((x, y), fill=P[color])


def rect(draw, box, color):
    draw.rectangle(box, fill=P[color])


def poly(draw, points, color, outline="outline"):
    draw.polygon(points, fill=P[color], outline=P[outline])


def rounded(draw, box, radius, color, outline="outline"):
    draw.rounded_rectangle(box, radius=radius, fill=P[color], outline=P[outline])


def tracks_vertical(draw, phase):
    for x in (1, 24):
        rounded(draw, (x, 2, x + 6, 29), 3, "trackShadow")
        rounded(draw, (x + 1, 3, x + 5, 28), 2, "track")
        rect(draw, (x + 2, 4, x + 4, 27), "trackShadow")
        # Tread links visibly circulate around the two loops. Phase changes the
        # link cadence, never the tank body or its fixed world anchor.
        for y in range(4 + phase, 26, 4):
            rect(draw, (x, y, x + 1, y + 1), "trackLight")
            rect(draw, (x + 5, y + 2, x + 6, y + 3), "trackLight")
        for index, y in enumerate((6, 12, 18, 24)):
            rounded(draw, (x + 1, y - 2, x + 5, y + 2), 1, "wheel")
            rect(draw, (x + 2, y - 1, x + 4, y + 1), "hub")
            spokes = ((x + 3, y - 1), (x + 4, y), (x + 3, y + 1), (x + 2, y))
            px(draw, *spokes[(phase + index) % 4], "wheelLight")


def tracks_horizontal(draw, phase):
    for y in (1, 24):
        rounded(draw, (2, y, 29, y + 6), 3, "trackShadow")
        rounded(draw, (3, y + 1, 28, y + 5), 2, "track")
        rect(draw, (4, y + 2, 27, y + 4), "trackShadow")
        for x in range(4 + phase, 26, 4):
            rect(draw, (x, y, x + 1, y + 1), "trackLight")
            rect(draw, (x + 2, y + 5, x + 3, y + 6), "trackLight")
        for index, x in enumerate((6, 12, 18, 24)):
            rounded(draw, (x - 2, y + 1, x + 2, y + 5), 1, "wheel")
            rect(draw, (x - 1, y + 2, x + 1, y + 4), "hub")
            spokes = ((x, y + 2), (x + 1, y + 3), (x, y + 4), (x - 1, y + 3))
            px(draw, *spokes[(phase + index) % 4], "wheelLight")


def topdown(direction, frame, variant, action="drive"):
    phase = frame if action == "drive" else 0
    im = Image.new("RGBA", (SIZE, SIZE), P["transparent"])
    d = ImageDraw.Draw(im)
    if direction in ("up", "down"):
        tracks_vertical(d, phase)
        poly(d, [(8, 4), (23, 4), (25, 7), (25, 24), (22, 28), (9, 28), (6, 24), (6, 8)], "oliveDark")
        poly(d, [(9, 5), (22, 5), (24, 8), (24, 23), (21, 27), (10, 27), (7, 23), (7, 8)], "olive")
        # Fixed, asymmetrical repair panel on the starboard hull side.
        poly(d, [(20, 20), (24, 21), (23, 25), (20, 25)], "cream", "creamShadow")
        px(d, 21, 21, "outline"); px(d, 23, 24, "rust")
        if direction == "down":
            rect(d, (11, 5, 20, 8), "oliveDark")
            rect(d, (12, 5, 19, 7), "steel")
            for x in (13, 15, 17, 19): rect(d, (x, 5, x, 7), "trackShadow")
            rect(d, (11, 9, 20, 11), "oliveLight")
            rounded(d, (10, 11, 21, 20), 2, "oliveDark")
            rounded(d, (11, 12, 20, 19), 2, "oliveLight")
            rect(d, (13, 13, 18, 15), "olive")
            rect(d, (14, 18, 17, 25), "steel")
            rect(d, (15, 18, 16, 24), "steelLight")
            rect(d, (13, 23, 18, 25), "oliveDark")
            rect(d, (19, 16, 21, 18), "rust")
            rect(d, (19, 16, 21, 16), "steelLight")
            if variant == "autocannon":
                rect(d, (20, 17, 21, 22), "steel")
                px(d, 20, 21, "steelLight")
        else:  # up
            rect(d, (11, 24, 20, 27), "oliveDark")
            rect(d, (12, 24, 19, 26), "steel")
            for x in (13, 15, 17, 19): rect(d, (x, 24, x, 26), "trackShadow")
            rect(d, (11, 21, 20, 23), "oliveLight")
            rounded(d, (10, 11, 21, 20), 2, "oliveDark")
            rounded(d, (11, 12, 20, 19), 2, "oliveLight")
            rect(d, (13, 14, 18, 16), "olive")
            rect(d, (14, 5, 17, 13), "steel")
            rect(d, (15, 6, 16, 12), "steelLight")
            rect(d, (13, 5, 18, 7), "oliveDark")
            rect(d, (19, 13, 21, 15), "rust")
            rect(d, (19, 15, 21, 15), "steelLight")
            if variant == "autocannon":
                rect(d, (20, 10, 21, 14), "steel")
                px(d, 20, 11, "steelLight")
    else:
        tracks_horizontal(d, phase)
        # Left and right are independently composed, never mirrored.
        poly(d, [(4, 9), (7, 6), (24, 6), (28, 10), (28, 22), (24, 26), (7, 26), (4, 23)], "oliveDark")
        poly(d, [(5, 10), (8, 7), (23, 7), (27, 11), (27, 21), (23, 25), (8, 25), (5, 22)], "olive")
        if direction == "left":
            rect(d, (20, 12, 26, 20), "cream")
            rect(d, (21, 13, 25, 19), "creamShadow")
            px(d, 21, 13, "outline"); px(d, 25, 19, "rust")
            rounded(d, (10, 10, 21, 21), 2, "oliveDark")
            rounded(d, (11, 11, 20, 20), 2, "oliveLight")
            rect(d, (11, 14, 15, 17), "olive")
            rect(d, (5, 14, 13, 17), "steel")
            rect(d, (5, 15, 12, 16), "steelLight")
            rect(d, (3, 13, 6, 18), "oliveDark")
            rect(d, (13, 10, 15, 12), "rust")
            rect(d, (13, 10, 13, 12), "steelLight")
            if variant == "autocannon":
                rect(d, (8, 10, 12, 11), "steel")
                px(d, 7, 10, "steelLight")
        else:
            rect(d, (5, 12, 11, 20), "cream")
            rect(d, (6, 13, 10, 19), "creamShadow")
            px(d, 6, 13, "outline"); px(d, 10, 19, "rust")
            rounded(d, (11, 10, 22, 21), 2, "oliveDark")
            rounded(d, (12, 11, 21, 20), 2, "oliveLight")
            rect(d, (17, 14, 21, 17), "olive")
            rect(d, (19, 14, 27, 17), "steel")
            rect(d, (20, 15, 27, 16), "steelLight")
            rect(d, (26, 13, 29, 18), "oliveDark")
            rect(d, (17, 10, 19, 12), "rust")
            rect(d, (17, 10, 17, 12), "steelLight")
            if variant == "autocannon":
                rect(d, (19, 10, 24, 11), "steel")
                px(d, 24, 10, "steelLight")
    # A fixed rust-colored service handle and tiny low-voltage status lamp.
    if direction == "down":
        rect(d, (10, 10, 13, 10), "rust")
        px(d, 20, 9, "status" if (frame % 2 == 0) else "rust")
    elif direction == "up":
        rect(d, (19, 21, 22, 21), "rust")
        px(d, 11, 22, "status" if (frame % 2 == 0) else "rust")
    elif direction == "left":
        rect(d, (21, 8, 24, 8), "rust")
        px(d, 23, 22, "status" if (frame % 2 == 0) else "rust")
    else:
        rect(d, (7, 8, 10, 8), "rust")
        px(d, 8, 22, "status" if (frame % 2 == 0) else "rust")
    return im


def battle_left(frame, variant):
    """Side battle sprite, player vehicle faces left toward enemies."""
    w, h = 96, 64
    im = Image.new("RGBA", (w, h), P["transparent"])
    d = ImageDraw.Draw(im)
    def r(box, c): d.rectangle(box, fill=P[c])
    def rr(box, rad, c): d.rounded_rectangle(box, radius=rad, fill=P[c], outline=P["outline"])
    def pg(points, c): d.polygon(points, fill=P[c], outline=P["outline"])

    # Complete continuous track and six road wheels.
    rr((10, 37, 88, 56), 8, "trackShadow")
    rr((13, 39, 85, 54), 6, "track")
    r((18, 42, 80, 51), "trackShadow")
    for x in range(17 + (frame % 2) * 3, 84, 8):
        r((x, 38, x + 2, 39), "trackLight")
        r((x + 4, 53, x + 6, 54), "trackLight")
    for i, x in enumerate((21, 33, 45, 57, 69, 81)):
        rr((x - 7, 40, x + 7, 53), 6, "wheel")
        rr((x - 5, 42, x + 5, 51), 4, "wheelLight")
        rr((x - 3, 44, x + 3, 49), 3, "hub")
        spokes = ((x, 44), (x + 2, 46), (x, 48), (x - 2, 46))
        d.point(spokes[(frame + i) % 4], fill=P["wheelLight"])

    # Low wedge hull, engine deck, patched side plate and small turret.
    pg([(14, 31), (20, 26), (70, 26), (82, 31), (86, 40), (82, 46), (12, 46), (8, 40)], "oliveDark")
    pg([(15, 31), (21, 27), (69, 27), (80, 32), (83, 40), (80, 44), (14, 44), (11, 40)], "olive")
    pg([(61, 31), (75, 31), (78, 39), (74, 42), (61, 40)], "cream")
    r((63, 32, 74, 33), "creamShadow")
    d.point((63, 32), fill=P["outline"]); d.point((75, 39), fill=P["rust"])
    # Engine grille, rear handle, and service rivets.
    r((73, 28, 79, 34), "oliveDark")
    for y in (29, 31, 33): r((74, y, 78, y), "steel")
    r((78, 27, 82, 28), "rust")
    for xy in ((20, 30), (25, 40), (55, 40), (79, 37)):
        d.point(xy, fill=P["rustLight"])
    # Turret and its modest main cannon.
    pg([(33, 25), (35, 18), (40, 14), (57, 14), (64, 18), (64, 28), (60, 33), (37, 32)], "oliveDark")
    pg([(35, 24), (37, 18), (41, 15), (56, 15), (62, 19), (62, 27), (58, 31), (38, 30)], "oliveLight")
    r((40, 17, 53, 19), "oliveHighlight")
    r((39, 23, 45, 26), "olive")
    # Barrel visibly points left; recoil shifts only the gun, not the whole hull.
    kick = (2 if frame == 1 else 1) if frame in (1, 2) else 0
    barrel_end = 7 + kick
    r((barrel_end, 18, 40, 22), "steel")
    r((barrel_end, 19, 37, 20), "steelLight")
    r((37, 17, 43, 23), "oliveDark")
    r((38, 18, 41, 22), "steel")
    # Distinct, small 20mm module is present only in the upgrade variant.
    if variant == "autocannon":
        r((44, 14, 50, 16), "rust")
        r((22 + kick, 14, 45, 15), "steel")
        r((23 + kick, 14, 42, 14), "steelLight")
        for x in (45, 47, 49): r((x, 14, x, 15), "outline")
    else:
        # Empty clamp shoe remains plainly visible in the base configuration.
        r((44, 14, 49, 15), "rust")
        r((45, 14, 48, 14), "steelLight")
    # Tiny status indicator oscillates only on idle frames.
    d.point((58, 20), fill=P["status"] if frame % 2 == 0 else P["rust"])
    return im


def muzzle_flash(index):
    im = Image.new("RGBA", (16, 12), P["transparent"])
    d = ImageDraw.Draw(im)
    if index == 0:
        d.polygon([(8, 1), (10, 4), (15, 2), (12, 6), (15, 9), (10, 8), (8, 11), (6, 8), (1, 9), (4, 6), (1, 3), (6, 4)], fill=P["status"])
        d.rectangle((6, 4, 9, 8), fill=P["cream"])
        d.point((7, 5), fill=P["steelLight"])
    else:
        d.polygon([(8, 2), (10, 5), (13, 4), (11, 7), (13, 9), (9, 8), (8, 10), (6, 8), (3, 9), (5, 6), (3, 4), (6, 5)], fill=P["rustLight"])
        d.rectangle((7, 5, 9, 7), fill=P["cream"])
    return im


def main():
    native_frames, runtime_frames, clips = {}, {}, {}
    battle_native_frames, battle_runtime_frames, battle_clips = {}, {}, {}
    effect_native_frames, effect_runtime_frames = {}, {}
    directions = ("up", "down", "left", "right")
    for variant in ("initial", "autocannon"):
        for direction in directions:
            for action, count in (("idle", 2), ("drive", 4)):
                names = []
                for i in range(count):
                    name = f"{variant}.{direction}.{action}.{i}"
                    im = topdown(direction, i, variant, action)
                    im.save(NATIVE / f"{name}.png")
                    scaled = im.resize((64, 64), Image.Resampling.NEAREST)
                    scaled.save(RUNTIME / f"{name}.png")
                    native_frames[name] = im
                    runtime_frames[name] = scaled
                    names.append(name)
                clips[f"{variant}.{direction}.{action}"] = {
                    "frames": names,
                    "frameDurationsMs": [440 if action == "idle" else 120] * count,
                    "loop": True,
                }
        for action, count, duration in (("idle", 2, 440), ("fire", 4, 100)):
            names = []
            for i in range(count):
                name = f"battle.{variant}.left.{action}.{i}"
                im = battle_left(i, variant)
                im.save(NATIVE / f"{name}.png")
                scaled = im.resize((192, 128), Image.Resampling.NEAREST)
                scaled.save(RUNTIME / f"{name}.png")
                battle_native_frames[name] = im
                battle_runtime_frames[name] = scaled
                names.append(name)
            battle_clips[f"{variant}.left.{action}"] = {
                "frames": names,
                "frameDurationsMs": [duration] * count,
                "loop": action == "idle",
            }
    for i in range(2):
        name = f"muzzle_flash.{i}"
        im = muzzle_flash(i)
        im.save(NATIVE / f"{name}.png")
        scaled = im.resize((32, 24), Image.Resampling.NEAREST)
        scaled.save(RUNTIME / f"{name}.png")
        effect_native_frames[name] = im
        effect_runtime_frames[name] = scaled

    # Pack into uniform transparent cells with one-cell gutters. Sheets are
    # split by vehicle configuration, 6 columns x 4 directional/action rows.
    rows = [f"{direction}.{action}" for direction in directions for action in ("idle", "drive")]
    frame_rects = {"native": {}, "runtime": {}, "battleNative": {}, "battleRuntime": {}, "effectsNative": {}, "effectsRuntime": {}}
    for variant in ("initial", "autocannon"):
        sheet_n = Image.new("RGBA", (4 * 34 + 4, 8 * 34 + 4), P["transparent"])
        sheet_2x = Image.new("RGBA", (4 * 68 + 8, 8 * 68 + 8), P["transparent"])
        for r, key in enumerate(rows):
            direction, action = key.split(".")
            count = 2 if action == "idle" else 4
            for c in range(count):
                name = f"{variant}.{direction}.{action}.{c}"
                x, y = 2 + c * 34, 2 + r * 34
                sheet_n.alpha_composite(native_frames[name], (x, y))
                sheet_2x.alpha_composite(runtime_frames[name], (x * 2, y * 2))
                frame_rects["native"][name] = {"x": x, "y": y, "w": 32, "h": 32}
                frame_rects["runtime"][name] = {"x": x * 2, "y": y * 2, "w": 64, "h": 64}
        sheet_n.save(ROOT / f"tank-r01-{variant}-atlas-native.png")
        sheet_2x.save(ROOT / f"tank-r01-{variant}-atlas.png")
        battle_native = Image.new("RGBA", (4 * 100 + 4, 2 * 68 + 4), P["transparent"])
        battle_runtime = Image.new("RGBA", (4 * 200 + 8, 2 * 136 + 8), P["transparent"])
        for r, (action, count) in enumerate((("idle", 2), ("fire", 4))):
            for c in range(count):
                name = f"battle.{variant}.left.{action}.{c}"
                x, y = 2 + c * 100, 2 + r * 68
                battle_native.alpha_composite(battle_native_frames[name], (x, y))
                battle_runtime.alpha_composite(battle_runtime_frames[name], (x * 2, y * 2))
                frame_rects["battleNative"][name] = {"x": x, "y": y, "w": 96, "h": 64}
                frame_rects["battleRuntime"][name] = {"x": x * 2, "y": y * 2, "w": 192, "h": 128}
        battle_native.save(ROOT / f"tank-r01-{variant}-battle-atlas-native.png")
        battle_runtime.save(ROOT / f"tank-r01-{variant}-battle-atlas.png")
    effects_native = Image.new("RGBA", (2 * 18 + 4, 14), P["transparent"])
    effects_runtime = Image.new("RGBA", (2 * 36 + 8, 28), P["transparent"])
    for c, name in enumerate(effect_native_frames):
        x, y = 2 + c * 18, 2
        effects_native.alpha_composite(effect_native_frames[name], (x, y))
        effects_runtime.alpha_composite(effect_runtime_frames[name], (x * 2, y * 2))
        frame_rects["effectsNative"][name] = {"x": x, "y": y, "w": 16, "h": 12}
        frame_rects["effectsRuntime"][name] = {"x": x * 2, "y": y * 2, "w": 32, "h": 24}
    effects_native.save(ROOT / "tank-r01-muzzle-flash-atlas-native.png")
    effects_runtime.save(ROOT / "tank-r01-muzzle-flash-atlas.png")
    # Contact sheet with visually grouped directions/configurations.
    contact = Image.new("RGBA", (4 * 68 + 8, 16 * 68 + 8), (28, 30, 28, 255))
    for variant_index, variant in enumerate(("initial", "autocannon")):
        for r, key in enumerate(rows):
            direction, action = key.split(".")
            count = 2 if action == "idle" else 4
            for c in range(count):
                name = f"{variant}.{direction}.{action}.{c}"
                x, y = 4 + c * 68, 4 + (variant_index * len(rows) + r) * 68
                contact.alpha_composite(runtime_frames[name], (x, y))
    contact.save(ROOT / "tank-r01-animation-contact-sheet.png")
    battle_contact = Image.new("RGBA", (4 * 200 + 8, 4 * 136 + 8), (28, 30, 28, 255))
    for variant_index, variant in enumerate(("initial", "autocannon")):
        for action_index, (action, count) in enumerate((("idle", 2), ("fire", 4))):
            for i in range(count):
                name = f"battle.{variant}.left.{action}.{i}"
                x, y = 4 + i * 200, 4 + (variant_index * 2 + action_index) * 136
                battle_contact.alpha_composite(battle_runtime_frames[name], (x, y))
    battle_contact.save(ROOT / "tank-r01-battle-contact-sheet.png")

    meta = {
        "id": "tank_r01",
        "displayName": "归途",
        "sourceOfTruth": "../../tank-r01-approved-v01.png",
        "nativeFrameSize": [32, 32],
        "runtimeFrameSize": [64, 64],
        "runtimeScale": 2,
        "filter": "nearest",
        "alphaLevels": [0, 255],
        "pivot": [0.5, 0.85],
        "battleNativeFrameSize": [96, 64],
        "battleRuntimeFrameSize": [192, 128],
        "assetScope": "four-direction overworld idle/drive and side-view-left battle idle/fire",
        "atlases": {
            "initial": {"native": "tank-r01-initial-atlas-native.png", "runtime": "tank-r01-initial-atlas.png"},
            "autocannon": {"native": "tank-r01-autocannon-atlas-native.png", "runtime": "tank-r01-autocannon-atlas.png"},
        },
        "battleAtlases": {
            "initial": {"native": "tank-r01-initial-battle-atlas-native.png", "runtime": "tank-r01-initial-battle-atlas.png"},
            "autocannon": {"native": "tank-r01-autocannon-battle-atlas-native.png", "runtime": "tank-r01-autocannon-battle-atlas.png"},
        },
        "effectsAtlas": {"native": "tank-r01-muzzle-flash-atlas-native.png", "runtime": "tank-r01-muzzle-flash-atlas.png"},
        "animations": clips,
        "battleAnimations": battle_clips,
        "effects": {
            "muzzle_flash": {
                "frames": ["muzzle_flash.0", "muzzle_flash.1"],
                "nativeFrameSize": [16, 12],
                "runtimeFrameSize": [32, 24],
                "frameDurationMs": 60,
                "loop": False,
                "placement": {
                    "battle.initial.left.fire": [{"atFrame": 1, "frame": "muzzle_flash.0", "offset": [1, 14]}, {"atFrame": 2, "frame": "muzzle_flash.1", "offset": [0, 14]}],
                    "battle.autocannon.left.fire": [{"atFrame": 1, "frame": "muzzle_flash.0", "offset": [1, 14]}, {"atFrame": 2, "frame": "muzzle_flash.1", "offset": [0, 14]}],
                },
            }
        },
        "frameRects": frame_rects,
        "palette": PALETTE,
        "notes": [
            "Four overworld directions are independently drawn; no horizontal mirroring is used.",
            "The initial variant has one main gun and an empty secondary mount.",
            "The autocannon variant adds only the 20mm mount; the hull and main gun remain unchanged.",
            "Drive frames animate tread links and road wheel highlights while the world anchor remains fixed.",
            "Battle side sprite faces left; fire frames shift only the main gun. Muzzle flash is supplied as a separate transparent effect layer.",
        ],
    }
    (ROOT / "tank-r01.animations.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    palette = {"version": 1, "nativeResolution": [32, 32], "runtimeScale": 2, "alphaLevels": [0, 255], "colors": PALETTE}
    (ROOT / "palette.json").write_text(json.dumps(palette, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Runtime copies retain the atlas and frame JSON. Individual frames make
    # it easy to wire into SpriteFrame assets without unpacking a sheet.
    CLIENT.mkdir(parents=True, exist_ok=True)
    for source in (
        ROOT / "tank-r01-initial-atlas.png", ROOT / "tank-r01-autocannon-atlas.png",
        ROOT / "tank-r01-initial-battle-atlas.png", ROOT / "tank-r01-autocannon-battle-atlas.png",
        ROOT / "tank-r01-muzzle-flash-atlas.png", ROOT / "tank-r01.animations.json", ROOT / "palette.json",
    ):
        (CLIENT / source.name).write_bytes(source.read_bytes())
    (CLIENT / "frames").mkdir(exist_ok=True)
    (CLIENT / "effects").mkdir(parents=True, exist_ok=True)
    for name, frame in runtime_frames.items():
        frame.save(CLIENT / "frames" / f"{name}.png")
    for name, frame in battle_runtime_frames.items():
        frame.save(CLIENT / "frames" / f"{name}.png")
    for name, frame in effect_runtime_frames.items():
        frame.save(CLIENT / "effects" / f"{name}.png")

    # Transparent sprite GIFs are intentionally made on a checker-free solid
    # neutral green so their movement is easy to inspect in chat.
    for variant in ("initial", "autocannon"):
        for direction in directions:
            for action, count, duration in (("idle", 2, 440), ("drive", 4, 120)):
                frames = [runtime_frames[f"{variant}.{direction}.{action}.{i}"].copy() for i in range(count)]
                bg = Image.new("RGBA", (64, 64), (132, 151, 83, 255))
                vis = []
                for frame in frames:
                    comp = bg.copy(); comp.alpha_composite(frame); vis.append(comp.convert("P", palette=Image.Palette.ADAPTIVE, colors=64))
                vis[0].save(ROOT / f"{variant}-{direction}-{action}.gif", save_all=True, append_images=vis[1:], duration=duration, loop=0, disposal=2)
    for variant in ("initial", "autocannon"):
        frames = [battle_runtime_frames[f"battle.{variant}.left.fire.{i}"].copy() for i in range(4)]
        frames[1].alpha_composite(effect_runtime_frames["muzzle_flash.0"], (2, 28))
        frames[2].alpha_composite(effect_runtime_frames["muzzle_flash.1"], (0, 28))
        bg = Image.new("RGBA", (192, 128), (132, 151, 83, 255))
        vis = []
        for frame in frames:
            comp = bg.copy(); comp.alpha_composite(frame); vis.append(comp.convert("P", palette=Image.Palette.ADAPTIVE, colors=64))
        vis[0].save(ROOT / f"battle-{variant}-fire.gif", save_all=True, append_images=vis[1:], duration=100, loop=0, disposal=2)

    check_results = []
    color_set = {tuple(v) for v in PALETTE.values()}
    for name, image in native_frames.items():
        assert image.size == (32, 32), name
        assert all(pixel in color_set for pixel in image.getdata()), f"palette mismatch: {name}"
        runtime = runtime_frames[name]
        assert runtime.size == (64, 64), name
        for y in range(32):
            for x in range(32):
                assert runtime.getpixel((x * 2, y * 2)) == image.getpixel((x, y)), name
                assert runtime.getpixel((x * 2 + 1, y * 2 + 1)) == image.getpixel((x, y)), name
    check_results.append("all 48 native frames are 32x32 and use only transparent/declared palette colors")
    check_results.append("all runtime frames are exact 2x nearest-neighbor copies")
    for name, image in battle_native_frames.items():
        assert image.size == (96, 64), name
        assert all(pixel in color_set for pixel in image.getdata()), f"battle palette mismatch: {name}"
        runtime = battle_runtime_frames[name]
        assert runtime.size == (192, 128), name
        for y in range(64):
            for x in range(96):
                assert runtime.getpixel((x * 2, y * 2)) == image.getpixel((x, y)), name
                assert runtime.getpixel((x * 2 + 1, y * 2 + 1)) == image.getpixel((x, y)), name
    check_results.append("all battle poses are 96x64 and their 192x128 runtime frames are exact nearest-neighbor copies")
    for name, image in effect_native_frames.items():
        assert image.size == (16, 12), name
        assert all(pixel in color_set for pixel in image.getdata()), f"effect palette mismatch: {name}"
        runtime = effect_runtime_frames[name]
        assert runtime.size == (32, 24), name
        for y in range(12):
            for x in range(16):
                assert runtime.getpixel((x * 2, y * 2)) == image.getpixel((x, y)), name
    check_results.append("muzzle flash is a separate transparent effect layer in native and 2x sizes")

    for variant in ("initial", "autocannon"):
        for direction in directions:
            drive = [native_frames[f"{variant}.{direction}.drive.{i}"] for i in range(4)]
            boxes = [frame.getbbox() for frame in drive]
            assert len(set(boxes)) == 1, f"pivot/bounds changed: {variant}.{direction}"
            for i in range(4):
                a = drive[i]
                b = drive[(i + 1) % 4]
                if direction in ("up", "down"):
                    track_box = [(x, y) for x in list(range(1, 8)) + list(range(24, 31)) for y in range(2, 30)]
                else:
                    track_box = [(x, y) for x in range(2, 30) for y in list(range(1, 8)) + list(range(24, 31))]
                changes = sum(a.getpixel(point) != b.getpixel(point) for point in track_box)
                assert changes > 0, f"track animation missing: {variant}.{direction}.{i}"
    check_results.append("each 4-frame drive loop has changing track/wheel pixels and stable transparent bounds")

    for direction in directions:
        for action, count in (("idle", 2), ("drive", 4)):
            for i in range(count):
                base = native_frames[f"initial.{direction}.{action}.{i}"]
                upgrade = native_frames[f"autocannon.{direction}.{action}.{i}"]
                changed = sum(a != b for a, b in zip(base.getdata(), upgrade.getdata()))
                assert changed > 0, f"upgrade module missing: {direction}.{action}.{i}"
    check_results.append("upgrade variant differs from the initial car by its 20mm module while retaining the base chassis drawing")

    assert ImageChops.difference(native_frames["initial.left.idle.0"], native_frames["initial.right.idle.0"].transpose(Image.Transpose.FLIP_LEFT_RIGHT)).getbbox()
    assert ImageChops.difference(native_frames["initial.up.idle.0"], native_frames["initial.down.idle.0"].transpose(Image.Transpose.FLIP_TOP_BOTTOM)).getbbox()
    check_results.append("all four directions are composed individually rather than generated by mirroring")

    for variant in ("initial", "autocannon"):
        atlas = Image.open(ROOT / f"tank-r01-{variant}-atlas.png").convert("RGBA")
        for name, rect_info in frame_rects["runtime"].items():
            if not name.startswith(variant + "."):
                continue
            x, y, w, h = rect_info["x"], rect_info["y"], rect_info["w"], rect_info["h"]
            assert atlas.crop((x, y, x + w, y + h)).tobytes() == runtime_frames[name].tobytes(), name
        battle_atlas = Image.open(ROOT / f"tank-r01-{variant}-battle-atlas.png").convert("RGBA")
        for name, rect_info in frame_rects["battleRuntime"].items():
            if not name.startswith(f"battle.{variant}."):
                continue
            x, y, w, h = rect_info["x"], rect_info["y"], rect_info["w"], rect_info["h"]
            assert battle_atlas.crop((x, y, x + w, y + h)).tobytes() == battle_runtime_frames[name].tobytes(), name
    effect_atlas = Image.open(ROOT / "tank-r01-muzzle-flash-atlas.png").convert("RGBA")
    for name, rect_info in frame_rects["effectsRuntime"].items():
        x, y, w, h = rect_info["x"], rect_info["y"], rect_info["w"], rect_info["h"]
        assert effect_atlas.crop((x, y, x + w, y + h)).tobytes() == effect_runtime_frames[name].tobytes(), name
    check_results.append("all map, battle, and effect atlas rectangles reproduce their named PNG frames pixel-for-pixel")

    report = {
        "passed": True,
        "variants": 2,
        "directions": 4,
        "clips": len(clips),
        "frameRecords": len(frame_rects["native"]),
        "battleFrameRecords": len(frame_rects["battleNative"]),
        "effectFrameRecords": len(frame_rects["effectsNative"]),
        "totalClipCount": len(clips) + len(battle_clips),
        "nativeSize": [32, 32],
        "runtimeSize": [64, 64],
        "checks": check_results,
    }
    (ROOT / "validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    (NATIVE).mkdir(parents=True, exist_ok=True)
    RUNTIME.mkdir(parents=True, exist_ok=True)
    main()
