"""Validate and publish the confirmed, independently drawn vehicle direction sheets."""
from io import BytesIO
from pathlib import Path
import argparse
import csv
import json
from uuid import NAMESPACE_URL, uuid5

from PIL import Image, ImageChops

from sandcrest import bare_sheet
from vehicle_map_layers import assemble, make_layers, data, remove_permanent_barrel


ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "art/vehicle_armament_v2"
V1 = ROOT / "client/assets/resources/gameplay/v1"
OUTPUT = V1 / "vehicle-map"
CELL = 64
HD = ART / "map-hd"
LAYOUTS = ART / "design/vehicle-layouts.tsv"


def stable_uuid(path):
    return str(uuid5(NAMESPACE_URL, "metal-max-world/" + path.relative_to(ROOT).as_posix()))


def load_sheet(path):
    with Image.open(path) as image:
        if image.format != "PNG" or image.mode != "RGBA" or image.size != (256, 64):
            raise ValueError(f"{path} 须是 256×64 的透明 RGBA PNG")
        for row in range(image.height // CELL):
            views = []
            for column in range(4):
                x, y = column * CELL, row * CELL
                view = image.crop((x, y, x + CELL, y + CELL))
                alpha = view.getchannel("A")
                if not alpha.getbbox() or alpha.getextrema()[0] != 0:
                    raise ValueError(f"{path} 第 {row + 1} 行第 {column + 1} 格必须有透明边及可见像素")
                views.append(view.tobytes())
            if len(set(views)) != 4:
                raise ValueError(f"{path} 第 {row + 1} 行必须包含四个方向")
        return image.copy()


# Each entry is local to a 64px view. These are the tread contact strips and
# wheel hubs in the artwork, not generated replacement wheels or extra shadows.
# Down / up: (x of left strip, x of right strip, width, top, bottom).
TREADS = {
    '02': ((16, 45, 3, 40, 53), (15, 46, 3, 44, 57)),
    '03': ((16, 45, 3, 54, 60), (17, 43, 3, 54, 60)),
    '04': ((15, 46, 3, 39, 53), (15, 45, 3, 39, 52)),
    '05': ((13, 47, 3, 17, 49), (14, 46, 3, 22, 51)),
    '06': ((11, 48, 4, 21, 49), (14, 46, 3, 23, 51)),
    '07': ((14, 46, 4, 17, 45), (16, 44, 4, 22, 48)),
    '08': ((11, 50, 3, 21, 51), (12, 48, 3, 30, 52)),
    '09': ((11, 48, 4, 18, 54), (15, 46, 3, 23, 52)),
}
# West / east: wheel centers and the radius of a square hub patch.
HUBS = {
    '02': ((22, 49), (15, 41), 56, 3),
    '03': ((13, 47), (17, 51), 56, 3),
    '04': ((16, 31, 47), (17, 33, 48), 55, 4),
    '05': ((14, 21, 28, 36, 43, 51), (13, 21, 28, 36, 43, 50), 55, 2),
    '06': ((15, 26, 38, 49), (15, 26, 38, 49), 54, 3),
    '07': ((14, 26, 38, 49), (15, 26, 38, 50), 54, 3),
    '08': ((21, 27, 34, 41, 47, 54), (10, 17, 23, 30, 37, 43), 57, 2),
    '09': ((15, 24, 34, 43, 53), (11, 21, 30, 40, 49), 56, 3),
}


def driving_frame(cel, model, col):
    result = cel.copy()
    if col in (0, 3):
        left, right, width, top, bottom = TREADS[model][int(col == 3)]
        for x in (left, right):
            strip = cel.crop((x, top, x + width, bottom))
            result.paste(ImageChops.offset(strip, 0, 2 if col == 0 else -2), (x, top))
    else:
        west, east, y, r = HUBS[model]
        for x in west if col == 1 else east:
            box = x-r, y-r, x+r, y+r
            hub = cel.crop(box)
            result.paste(hub.transpose(Image.Transpose.ROTATE_90 if col == 1 else Image.Transpose.ROTATE_270), box)
        if model not in ('02', '03', '04'):
            start, end = (18, 46) if model == '08' else (12, 52)
            belt = cel.crop((start, 59, end, 61))
            result.paste(ImageChops.offset(belt, 2 if col == 1 else -2, 0), (start, 59))
    # Never move a silhouette edge outside its mask.
    valid = ImageChops.multiply(result.getchannel("A"), cel.getchannel("A"))
    result = Image.composite(result, cel, valid)
    result.putalpha(cel.getchannel("A"))
    if result.tobytes() == cel.tobytes():
        raise ValueError(f"{model} 方向 {col} 缺少行驶变化")
    return result


def pack(hulls, number):
    atlas = Image.new("RGBA", (256, 128))
    for col in range(4):
        raw = hulls.crop((col*CELL, 0, (col+1)*CELL, CELL))
        body = raw.crop(raw.getchannel('A').getbbox())
        if body.width > 62 or body.height > 62:
            raise ValueError(f'{number} 方向 {col} 没有足够透明边')
        cel = Image.new("RGBA", (CELL, CELL))
        cel.paste(body, ((CELL-body.width)//2, 62-body.height))
        atlas.paste(cel, (col*CELL, 0))
        atlas.paste(driving_frame(cel, number, col), (col*CELL, CELL))
    return atlas


def image_meta(path, width, height, old):
    meta = json.loads((V1 / "tank-map-atlas.png.meta").read_text(encoding="utf-8"))
    identifier = old["uuid"] if old else stable_uuid(path)
    meta["uuid"] = identifier
    for suffix, part in meta["subMetas"].items():
        part["uuid"] = identifier + "@" + suffix
        part["displayName"] = path.stem
    texture = meta["subMetas"]["6c48a"]["userData"]
    texture["imageUuidOrDatabaseUri"] = identifier
    texture["minfilter"] = texture["magfilter"] = "nearest"
    sprite = meta["subMetas"]["f9941"]["userData"]
    sprite.update(width=width, height=height, rawWidth=width, rawHeight=height,
                  imageUuidOrDatabaseUri=identifier + "@6c48a")
    x, y = width / 2, height / 2
    sprite["vertices"].update(rawPosition=[-x, -y, 0, x, -y, 0, -x, y, 0, x, y, 0],
                              uv=[0, height, width, height, 0, 0, width, 0],
                              minPos=[-x, -y, 0], maxPos=[x, y, 0])
    meta["userData"]["redirect"] = identifier + "@6c48a"
    return meta


def fitted_sheets():
    with LAYOUTS.open(encoding='utf-8',newline='') as file:
        keys=[r['id'] for r in csv.DictReader(file,delimiter='\t')]+['09-redfang']
    heads=[key[:2] for key in keys]
    assert heads==[f'{i:02d}' for i in range(1,10)]
    hulls={}
    # Retain the actual two original Guitu drive phases, including their anchors.
    starter=Image.new('RGBA',(256,128))
    with Image.open(V1/'tank-map-atlas.png') as original:
        for i,(x,y) in enumerate(((2,2),(138,2),(2,70),(138,70))):
            for phase in range(2):
                a=x+68*phase
                starter.paste(original.crop((a,y,a+64,y+64)),(64*i,phase*64))
    hulls['01']=remove_permanent_barrel('01',starter)
    for number in heads[1:]:
        if number=='02':
            source=bare_sheet()
        elif number in ('04','06'):
            source=pack(load_sheet(HD/number/'directions.png'),number).crop((0,0,256,64))
        else:
            source=load_sheet(HD/number/'mounts/hull.png')
        base=remove_permanent_barrel(number,source)
        pair=Image.new('RGBA',(256,128))
        pair.paste(base)
        for col in range(4):
            cell=base.crop((col*64,0,col*64+64,64))
            pair.paste(driving_frame(cell,number,col),(col*64,64))
        hulls[number]=pair
    assembly,equipment=data()
    with Image.open(V1/'tank-battle-atlas.png') as atlas:
        guns,aux=make_layers(assembly,atlas,equipment,hulls)
    return keys,assembly,equipment,guns,aux


def publish(check):
    keys,assembly,equipment,guns,aux=fitted_sheets()
    sheets=[('00-guns',HD/'guns.png',guns),('00-aux',HD/'accessories.png',aux)]
    with (ROOT/'client/config/chapter01/garage-stock.tsv').open(encoding='utf-8-sig') as file:
        rows={r["id"]:r for r in csv.DictReader(file,delimiter="\t")}
    rows['vehicle.reclaimed_tank']=dict(mainGun='item.first_main_gun',secondaryGun='',special='')
    ids={r['id']:code for code,r in equipment.items()}
    for key,template in zip(keys,assembly['vehicles']):
        number=key[:2]
        stock=rows[template]
        default=assemble(guns,aux,number,*(ids[stock[slot]] if stock[slot] else None
                                      for slot in ('mainGun','secondaryGun','special')))
        if number=='01':
            path=HD/number/'drive.png'
            if check:
                with Image.open(path) as im:
                    if im.tobytes()!=default.tobytes():
                        raise ValueError('归途预览图未同步')
            else:
                default.save(path)
        else:
            sheets.append((key,HD/number/'drive.png',default))
    directory_meta = OUTPUT.with_suffix(".meta")
    if not check:
        OUTPUT.mkdir(exist_ok=True)
        if not directory_meta.is_file():
            directory_meta.write_text(json.dumps({
                "ver": "1.2.0", "importer": "directory", "imported": True,
                "uuid": stable_uuid(OUTPUT), "files": [], "subMetas": {}, "userData": {},
            }, indent=2) + "\n", encoding="utf-8")
    elif not directory_meta.is_file():
        raise ValueError(f"缺少 {directory_meta}")
    for key, proof, atlas in sheets:
        width, height = atlas.size
        destination = OUTPUT / (key + ".png")
        meta_path = OUTPUT / (key + ".png.meta")
        old = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.is_file() else None
        meta = image_meta(destination, width, height, old)
        output = BytesIO()
        atlas.save(output, format='PNG')
        encoded = output.getvalue()
        if check:
            if (not destination.is_file() or destination.read_bytes() != encoded or old != meta
                    or not proof.is_file() or proof.read_bytes() != encoded):
                raise ValueError(f"{key} 发布资源尚未同步")
        else:
            if not proof.is_file() or proof.read_bytes() != encoded:
                proof.write_bytes(encoded)
            if not destination.is_file() or destination.read_bytes() != encoded:
                destination.write_bytes(encoded)
            if old != meta:
                meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
        print(f"{key} {width}x{height}")
    print(f"车体方向图 {len(keys)} 套，另有两张通用换装图。归途保留原始履带动画。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="仅检查已确认方向图和发布文件是否同步")
    publish(parser.parse_args().check)
