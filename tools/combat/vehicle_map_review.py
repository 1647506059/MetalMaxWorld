"""Pack a local contact sheet from the published Cocos frames and starting loadouts."""
import csv
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from publish_vehicle_map_sheets import HD, LAYOUTS, OUTPUT, ROOT, V1
from vehicle_map_layers import assemble, data, index, BANDS, HULL_STRIDE, MAIN, SECONDARY, SPECIAL
from local_vehicle_parts import ART as LOCAL_ART, RIVETER
from muzzle_brakes import FOLD


def grid(frame):
    x, y = frame["x"], frame["y"]
    return (x, y, x+frame["w"], y+frame["h"])


def compose(tank, assembly, atlas, stock):
    result = Image.new("RGBA", (320, 180))
    def paste(piece):
        result.alpha_composite(atlas.crop(grid(piece["frame"])), (piece["x"], piece["y"]))
    paste(tank.get("chassis", assembly["chassis"]))
    for slot in assembly["drawOrder"]:
        equipment = stock[{"main":"mainGun","secondary":"secondaryGun","special":"special"}[slot]]
        if equipment:
            if slot == "main" and "mainAdapter" in tank:
                paste(tank["mainAdapter"])
            paste(tank["parts"].get(equipment) or assembly["parts"][equipment])
    return result


def focus_sheet(table, assembly, battle, stock):
    """Enlarge the two revised silhouettes and compare the pickup's sockets."""
    image = Image.new("RGBA", (968, 515), "#10171e")
    image.paste(table.crop((0, 0, 968, 60)))
    for row, model in enumerate((2, 8)):
        y = 60 + (model-1) * 140
        image.paste(table.crop((0, y, 968, y+140)), (0, 60+140*row))
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(os.getenv("MMW_REVIEW_FONT", "msyhbd.ttc"), 16)
    tank = assembly["vehicles"]["vehicle.workshop.sandlark"]
    for i, (key, name) in enumerate((("item.first_main_gun", "45 炮"),
                                     ("item.r01.long_cannon", "55 炮"),
                                     ("item.fc.4e", "165T 型炮"))):
        view = compose(tank, assembly, battle, dict(stock["vehicle.workshop.sandlark"], mainGun=key))
        # Preserve identical scale and chassis position in all three crops.
        view = view.crop((52, 53, 273, 173))
        image.alpha_composite(view, (50 + 322*i, 343))
        draw.text((160 + 322*i, 472), "沙脊  /  " + name, font=font, anchor="mm", fill="#efbf81")
    image.convert("RGB").save(HD/"pickup-heavy.png")


def lineup(guns,aux,names):
    """Static review of empty mounts, stock-like and fully occupied fittings."""
    page=Image.new('RGB',(1232,9*106+65),'#10171e')
    ink=ImageDraw.Draw(page)
    font=ImageFont.truetype(os.getenv("MMW_REVIEW_FONT","msyhbd.ttc"),18)
    for i,(title,parts) in enumerate((('45 炮',(0x41,None,None)),('165T   /   09 机关炮   /   ATM',(0x4E,0x66,0x55)),
                                     ('220 加农炮   /   格林炮   /   喷火',(0x54,0x67,0x56)))):
        x=80+384*i
        ink.text((x+192,33),title,font=font,anchor='mm',fill='#edb770')
        for n,name in enumerate(names):
            number=f'{n+1:02}'
            y=65+n*106
            if i==0:
                if not n%2:
                    ink.rectangle((0,y,1231,y+105),fill='#1d2932')
                ink.text((41,y+33),number,font=font,anchor='mm',fill='#edb770')
                ink.text((41,y+66),name,font=font,anchor='mm',fill='#e7ecee')
            frame=assemble(guns,aux,number,*parts).crop((0,0,256,64)).resize((384,96),Image.Resampling.NEAREST)
            page.paste(frame,(x,y+5),frame)
    page.save(HD/'loadouts.png')


def local_review(guns,aux,assembly,battle,names):
    """The two local items at battle scale and 2x map scale on all chassis."""
    page=Image.new('RGB',(1216,1330),'#10171e')
    ink=ImageDraw.Draw(page)
    font=ImageFont.truetype(os.getenv('MMW_REVIEW_FONT','msyhbd.ttc'),18)
    title=ImageFont.truetype(os.getenv('MMW_REVIEW_FONT','msyhbd.ttc'),24)
    def text(x,y,t,f=font,fill='#e7ecee'):
        ink.text((x,y),t,font=f,anchor='mm',fill=fill)
    text(202,37,'归途   /   折管炮 · 轻型铆钉炮',title,'#ffbf6b')
    sample=assembly['vehicles']['vehicle.workshop.sandlark']
    for item,at in ((FOLD,428),(RIVETER,881)):
        part=battle.crop(grid(sample['parts'][item]['frame']))
        part=part.resize((4*part.width,4*part.height),Image.Resampling.NEAREST)
        page.paste(part,(at,55-part.height//2),part)
    text(202,75,'砾关主炮    /    桥腹副炮')
    for x,t in ((53,'车型'),(240,'55 炮 · 07 机关炮'),(521,'折管炮 · 轻型铆钉炮'),
                (741,'下'),(874,'左'),(1007,'右'),(1140,'上')):
        text(x,116,t)
    for j,(key,model) in enumerate(assembly['vehicles'].items()):
        y=139+j*132
        if j%2==0:
            ink.rectangle((0,y,1215,y+131),fill='#1d2932')
        number=f'{j+1:02}'
        text(53,y+43,number,font,'#ffbf6b')
        text(53,y+78,names[j])
        for col,(main,side) in enumerate((('item.r01.long_cannon','item.r01.20mm'), (FOLD,RIVETER))):
            vehicle=compose(model,assembly,battle,dict(mainGun=main,secondaryGun=side,special=''))
            vehicle=vehicle.crop(vehicle.getbbox())
            vehicle.thumbnail((266,116),Image.Resampling.NEAREST)
            page.paste(vehicle,(240+281*col-vehicle.width//2,y+62-vehicle.height//2),vehicle)
        strip=assemble(guns,aux,number,FOLD,RIVETER)
        for col in range(4):
            part=strip.crop((64*col,0,64*col+64,64)).resize((128,128),Image.Resampling.NEAREST)
            page.paste(part,(677+133*col,y+1),part)
    page.save(LOCAL_ART/'comparison.png')


def pickup_review(assembly, atlas, stock, names):
    """Use the actual exported atlas, names, positions and the matching four world views."""
    template = "vehicle.workshop.sandlark"
    model = assembly["vehicles"][template]
    base = stock[template]
    with (ROOT/"client/config/chapter01/vehicle-equipment.tsv").open(encoding="utf-8-sig") as f:
        guns = {int(r["sourceId"],16): r for r in csv.DictReader(f,delimiter="\t")
                if r["slot"]=="mainGun" and r["sourceId"]}
    assert sorted(guns) == list(range(0x41,0x55))
    image = Image.new("RGB",(1176,1100),"#10171e")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(os.getenv("MMW_REVIEW_FONT","msyhbd.ttc"),17)
    for col in range(2):
        for label,x in zip(("沙脊","战斗","下","左","右","上"),(58,213,344,410,476,542)):
            draw.text((col*588+x,25),label,font=font,anchor="mm",fill="#e7ecee")
    assert (HD/'guns.png').read_bytes()==(OUTPUT/'00-guns.png').read_bytes()
    assert (HD/'accessories.png').read_bytes()==(OUTPUT/'00-aux.png').read_bytes()
    with Image.open(OUTPUT/'00-guns.png') as big, Image.open(OUTPUT/'00-aux.png') as small:
        assert big.size==(2048,1664) and small.size==(2048,1216)
        local_review(big,small,assembly,atlas,names)
        lineup(big,small,names)
        for i,(_,g) in enumerate(sorted(guns.items())):
            x,y = i//10*588,50+i%10*105
            if i%2==0:
                draw.rectangle((x,y,x+587,y+104),fill="#1d2932")
            draw.line((587,y,587,y+104),fill="#374753")
            draw.text((x+57,y+52),g["name"],font=font,anchor="mm",fill="#ffbc72")
            gun = model["parts"][g["id"]]
            assert gun["muzzle"]["y"] == 85 and gun["muzzle"]["x"] < model["chassis"]["x"]
            body = compose(model,assembly,atlas,dict(base,mainGun=g["id"]))
            crop = body.crop((55,61,271,169))
            crop.thumbnail((190,99),Image.Resampling.NEAREST)
            image.paste(crop,(x+116,y+5),crop)
            sheet=assemble(big,small,'02',0x41+i,None,0x55)
            for col in range(4):
                tile = sheet.crop((64*col,0,64*col+64,64))
                image.paste(tile,(x+312+col*66,y+16),tile)
        assemble(big,small,'02',0x41,None,0x55).crop((0,0,256,64)).resize((1024,256),Image.Resampling.NEAREST).save(HD/"02/turret/preview-4x.png")
        hero = Image.new("RGB",(1120,676),"#10171e")
        ink=ImageDraw.Draw(hero)
        title=ImageFont.truetype(os.getenv("MMW_REVIEW_FONT","msyhbd.ttc"),22)
        ink.text((35,26),"02   沙脊    /    封闭车厢",font=title,fill="#ffb161")
        ink.text((1085,41),"车顶炮塔    ·    后置斜挂 S-E",font=font,anchor="rm",fill="#c2d0d9")
        for row,(idx,roof,info) in enumerate(((0,0,"45 炮   /   ATM 导弹"),(13,2,"165T 型炮   /   09 机关炮   /   ATM 导弹"))):
            y=75+row*215
            ink.rectangle((0,y,1119,y+205),fill="#1d2932")
            loadout=dict(base, mainGun=guns[0x41+idx]["id"],secondaryGun="item.machine_gun" if roof else "")
            plate=compose(model,assembly,atlas,loadout).crop((38,44,288,172)).resize((400,205),Image.Resampling.NEAREST)
            hero.paste(plate,(0,y),plate)
            ink.text((24,y+6),info,font=font,fill="#e9edf1")
            sheet=assemble(big,small,'02',0x41+idx,0x66 if roof else None,0x55)
            for col in range(4):
                pic=sheet.crop((64*col,0,64*col+64,64)).resize((160,160),Image.Resampling.NEAREST)
                hero.paste(pic,(400+col*178,y+16),pic)
        for col,(idx,label) in enumerate(((0,"紧凑单室"),(5,"双室"),(13,"重型双室"),(19,"三室"))):
            part=model["parts"][guns[0x41+idx]["id"]]
            piece=atlas.crop(grid(part["frame"]))
            piece=piece.crop((0,0,57,piece.height)).resize((228,piece.height*4),Image.Resampling.NEAREST)
            hero.paste(piece,(26+col*280,557-piece.height//2),piece)
            ink.text((140+col*280,621),label,font=font,fill="#efbf81",anchor="mm")
        hero.save(HD/"02/turret/review.png")
    image.save(HD/"02/turret/loadouts.png")
    _,equipment=data()
    profiles=[]
    # Share the actual published map block numbers instead of duplicating the
    # item codes or adding artificial source IDs in the standalone gallery.
    for n,(key,tank) in enumerate(assembly["vehicles"].items()):
        profiles.append(dict(
            body=tank.get("chassis",assembly["chassis"]),carrier=tank.get("mainAdapter"),
            base=n*HULL_STRIDE,
            parts={r['id']:dict(tank['parts'][r['id']],block=index(f'{n+1:02}',code))
                   for code,r in equipment.items()},
            initial=[stock[key][slot] for slot in ('mainGun','secondaryGun','special')]))
    return dict(names={r['id']:r['name'] for r in equipment.values()},
                options=[[equipment[i]['id'] for i in group] for group in (MAIN,SECONDARY,SPECIAL)],
                profiles=profiles,bands=BANDS,size=list(atlas.size))


def main():
    meta = json.loads((V1/"tank-animations.json").read_text(encoding="utf-8"))
    assembly = meta["meta"]["battleAssembly"]
    with (ROOT/"client/config/chapter01/garage-stock.tsv").open(encoding="utf-8-sig") as f:
        stock = {row["id"]:row for row in csv.DictReader(f, delimiter="\t")}
    stock["vehicle.reclaimed_tank"] = dict(name="归途", mainGun="item.first_main_gun", secondaryGun="", special="")
    with LAYOUTS.open(encoding="utf-8") as f:
        keys = [row["id"] for row in csv.DictReader(f, delimiter="\t")] + ["09-redfang"]
    ids=list(assembly["vehicles"])
    assert len(keys)==len(ids)==9
    times = meta["animations"]["down.drive"]["durationsMs"]
    assert all(meta["animations"][d+".drive"]["durationsMs"]==times==[100,100]
               for d in ("down","left","right","up"))
    table=Image.new("RGBA",(968,60+9*140),"#10171e")
    ink=ImageDraw.Draw(table)
    font=ImageFont.truetype(os.getenv("MMW_REVIEW_FONT","msyhbd.ttc"),18)
    def title(x,y,label,fill="#d1e0e9"):
        ink.text((x,y),label,fill=fill,font=font,anchor="mm")
    title(63,30,"车号")
    title(271,30,"战斗 · 初始配装")
    for i,name in enumerate(("下","左","右","上")):
        title(495+132*i,30,"朝"+name)
    names=[]
    with Image.open(V1/"tank-battle-atlas.png") as battle:
        for n,(key,template) in enumerate(zip(keys,ids)):
            number=key[:2]
            name=stock[template]["name"]
            names.append(name)
            y=60+140*n
            if not n%2:
                ink.rectangle((0,y,968,y+139),fill="#1d2932")
            title(63,y+50,number,"#edb770")
            title(63,y+83,name,"#f1f1ea")
            body=compose(assembly["vehicles"][template],assembly,battle,stock[template])
            body.save(HD/number/"battle.png")
            cropped=body.crop(body.getbbox())
            cropped.thumbnail((280,122), Image.Resampling.NEAREST)
            table.alpha_composite(cropped,(271-cropped.width//2,y+70-cropped.height//2))
            with Image.open(HD/number/"drive.png") as directions:
                if n:
                    assert (HD/number/"drive.png").read_bytes()==(OUTPUT/(key+".png")).read_bytes()
                for i in range(4):
                    frame=directions.crop((i*64,0,i*64+64,64))
                    table.alpha_composite(frame.resize((128,128), Image.Resampling.NEAREST),(431+i*132,y+3))
        focus_sheet(table,assembly,battle,stock)
        fitting = pickup_review(assembly,battle,stock,names)
    table.convert("RGB").save(HD/"compare.png")
    (HD/"review-data.js").write_text("const fleet = "+json.dumps(dict(names=names,frameMs=times,rate=0.5,fitting=fitting),
        ensure_ascii=False)+";\n",encoding="utf-8")


if __name__=="__main__":
    main()
