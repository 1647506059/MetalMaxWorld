"""Check source hashes and TMJ/TMX rendering with Tiled's native rasterizer."""
import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from PIL import Image, ImageChops

ROOT=Path(__file__).resolve().parents[2]
ASSETS=ROOT/'client/assets/maps/r01_authored'
PREVIEW=ROOT/'art/region01'


def main():
    global ASSETS,PREVIEW
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rasterizer',default=shutil.which('tmxrasterizer') or 'D:/Softwares/TieldMap/tmxrasterizer.exe')
    parser.add_argument('--asset-dir',type=Path,default=ASSETS)
    parser.add_argument('--preview-dir',type=Path,default=PREVIEW)
    args=parser.parse_args()
    ASSETS=args.asset_dir.resolve();PREVIEW=args.preview_dir.resolve()
    if not Path(args.rasterizer).is_file():parser.error('Specify the installed Tiled tmxrasterizer executable')
    manifest=json.loads((ASSETS/'source-manifest.json').read_text(encoding='utf-8'))
    for name,expected in manifest['sha256'].items():
        assert hashlib.sha256((ASSETS/name).read_bytes()).hexdigest()==expected,'Stale export: '+name
    out=PREVIEW/'tiled-check';out.mkdir(exist_ok=True)
    checks=[]
    for name in ['World_R01','Town_RustRiver']:
        own=Image.open(PREVIEW/(name+'.png')).convert('RGB')
        renders=[]
        for ext in ['tmj','tmx']:
            dest=out/(name+'.'+ext+'.png')
            result=subprocess.run([args.rasterizer,'--no-smoothing',str(ASSETS/(name+'.'+ext)),str(dest)],capture_output=True,text=True,timeout=30)
            assert result.returncode==0,(result.returncode,result.stdout,result.stderr)
            assert dest.exists(),'Rasterizer did not create '+str(dest)
            rendered=Image.open(dest).convert('RGB')
            assert rendered.size==own.size,(rendered.size,own.size)
            # Qt uses premultiplied alpha. Pillow and Qt may round shadow channels
            # differently by one level; geometry and opaque tile colors must match.
            max_delta=max(high for low,high in ImageChops.difference(own,rendered).getextrema())
            assert max_delta<=1,f'{name}.{ext}: mismatched tile output, max channel delta {max_delta}'
            renders.append(rendered)
            checks.append(f'{name}.{ext}: Tiled loads and renders all tile layers; max channel delta vs Pillow {max_delta}/255')
        assert ImageChops.difference(*renders).getbbox() is None,name+': TMJ and TMX disagree'
        checks.append(name+': TMJ and TMX native Tiled renders are pixel-identical')
    version=subprocess.run([args.rasterizer,'--version'],capture_output=True,text=True,timeout=10)
    result={'passed':True,'rasterizer':version.stdout.strip() or version.stderr.strip(),
            'checks':checks,'cocosScenePreview':'not performed; map import and scene integration are separate checks'}
    (out/'results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':main()
