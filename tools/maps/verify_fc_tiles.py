"""Inspect exported PNGs, not just source recipes: grid, palette and logic identity."""
import json
from pathlib import Path
from PIL import Image

ROOT=Path(__file__).resolve().parents[2]
ART=ROOT/'art/region01_fc'
ASSETS=ROOT/'client/assets/maps/r01_fc'


def main():
    spec=json.loads((ART/'pixel-validation.json').read_text(encoding='utf-8'))
    allowed={tuple(c) for c in spec['palette'].values()}
    ts=json.loads((ASSETS/'wasteland_r01.tsj').read_text(encoding='utf-8'))
    atlas=Image.open(ASSETS/'wasteland_r01.png').convert('RGBA')
    for tile in ts['tiles']:
        name=tile['type'];native=Image.open(ART/'tiles16'/(name+'.png')).convert('RGBA')
        runtime=Image.open(ART/'tiles32'/(name+'.png')).convert('RGBA')
        assert native.size==(16,16) and runtime.size==(32,32),name
        assert set(runtime.getdata())<=allowed,name+' palette mismatch'
        assert {p[3] for p in runtime.getdata()}<={0,255},name+' non-binary alpha'
        left=(tile['id']%ts['columns'])*34+1;top=(tile['id']//ts['columns'])*34+1
        for y in range(32):
            for x in range(32):
                assert runtime.getpixel((x,y))==native.getpixel((x//2,y//2)),name+' subpixel detail'
                assert atlas.getpixel((left+x,top+y))==runtime.getpixel((x,y)),name+' atlas packing mismatch'
    for map_id in ['r01_world','r01_town']:
        original=json.loads((ROOT/'client/assets/maps/r01_authored'/(map_id+'.logic.json')).read_text(encoding='utf-8'))
        current=json.loads((ASSETS/(map_id+'.logic.json')).read_text(encoding='utf-8'))
        for field in ['id','sceneKey','width','height','tileSize','walk','drive','spawns','portals','objects','encounterZones']:
            assert original[field]==current[field],map_id+' gameplay changed: '+field
        view=json.loads((ASSETS/(map_id+'.view.json')).read_text(encoding='utf-8'))
        assert view['atlas']=='assets/maps/r01_fc/wasteland_r01.png'
    result={'passed':True,'tiles':ts['tilecount'],'checks':[
        'Every native PNG is 16x16; every runtime PNG is an exact 2x pixel-block publication',
        'All tile PNGs use only the 16-color art palette plus transparent alpha',
        'Alpha values are binary 0/255, without soft edges',
        'Every packed atlas pixel matches its individual runtime tile',
        'World and town gameplay arrays, portals, spawns and events equal the authored map',
        'View manifests reference the separate FC atlas directory']}
    (ART/'export-validation.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':main()
