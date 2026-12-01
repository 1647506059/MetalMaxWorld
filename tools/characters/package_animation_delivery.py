"""Bundle approved-design character animations and create an offline player."""
from pathlib import Path
import base64
import argparse
import json
import shutil
import zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'art/animation_delivery'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--art-only',action='store_true',help='Update artwork preview and ZIP without copying client assets')
    args=parser.parse_args()
    index=json.loads((OUT/'characters.json').read_text(encoding='utf-8'))
    archive_name=index['archiveFile']
    resource_folder=index['resourceFolder']
    data=[];counts=[]
    for entry in index['characters']:
        folder=ROOT/entry['directory'];manifest=json.loads((folder/entry['manifest']).read_text(encoding='utf-8'))
        atlas=folder/(manifest.get('atlasFile') or manifest['meta']['image'])
        data.append({'id':entry['id'],'name':entry['name'],'frames':manifest['frames'],'animations':manifest['animations'],'atlas':'data:image/png;base64,'+base64.b64encode(atlas.read_bytes()).decode()})
        counts.append({'name':entry['name'],'frames':len(manifest['frames']),'clips':len(manifest['animations'])})
        if args.art_only:continue
        target=ROOT/'client/assets/resources/characters'/resource_folder/entry['id'];target.mkdir(parents=True,exist_ok=True)
        for path in folder.rglob('*.png'):
            if 'source' in path.relative_to(folder).parts or 'sources' in path.relative_to(folder).parts:continue
            dest=target/path.relative_to(folder);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(path,dest)
        for name in ['palette.json',entry['manifest']]:
            if (folder/name).exists():shutil.copyfile(folder/name,target/('animations.json' if name==entry['manifest'] else name))
    html='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>主角与商人营地人物 · 动画预览</title>
<style>body{margin:0;background:#16251e;color:#f2dfb5;font:16px "Microsoft YaHei",sans-serif;padding:28px}h1{font-size:25px}p{color:#b4c7b3;line-height:1.7}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.card{background:#21342a;border:1px solid #5f7658;padding:18px;border-radius:8px}canvas{width:100%;image-rendering:pixelated;background:repeating-conic-gradient(#bdc4ae 0% 25%,#e2e4d6 0% 50%) 0/24px 24px}select,button{font:inherit;padding:8px;background:#2d4435;color:#f2dfb5;border:1px solid #809270}a{color:#f2d18e}</style>
<h1>主角与商人营地人物 · 动画预览</h1><p>按已确认设定制作：四向行走与待机；砂舟称货、老栓检查工具、阿禾整理货物。32×32 原生 / 64×64 工程帧。透明棋盘仅用于预览。</p>
<button id="pause">暂停</button> <a id="download" href="character-animations-v02.zip">下载全部动画文件</a><div class="grid" id="cards"></div>
<p>当前提供透明 PNG、GIF 与动画清单，尚未完成 Cocos 场景内播放验证。</p>
<script>const data=__DATA__;if(location.protocol==='file:')document.getElementById('download').hidden=true;let paused=false,time=0,last=performance.now();const players=[];document.getElementById('pause').onclick=e=>{paused=!paused;e.target.textContent=paused?'播放':'暂停'};
const directions={down:'朝南',up:'朝北',left:'朝西',right:'朝东'},actions={walk:'行走',idle:'待机',weigh:'称货',inspect:'检查工具',sort:'整理货物'};
for(const actor of data){const card=document.createElement('section');card.className='card';const h=document.createElement('h2');h.textContent=actor.name;const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const select=document.createElement('select');select.setAttribute('aria-label',actor.name+'动画');for(const name of Object.keys(actor.animations)){const option=document.createElement('option');option.value=name;option.textContent=name.split(/[._-]/).map(w=>directions[w]||actions[w]||'').filter(Boolean).join(' · ');select.append(option)}if(actor.animations['left.walk'])select.value='left.walk';card.append(h,canvas,select);document.getElementById('cards').append(card);const image=new Image();image.src=actor.atlas;players.push({actor,canvas,select,image})}
function draw(now){if(!paused)time+=now-last;last=now;for(const p of players){if(!p.image.complete)continue;const clip=p.actor.animations[p.select.value];const durations=clip.durationsMs||clip.frames.map(()=>120);let t=time%durations.reduce((a,b)=>a+b,0),i=0;while(i<clip.frames.length-1&&t>=durations[i])t-=durations[i++];const r=p.actor.frames[clip.frames[i]].frame,c=p.canvas.getContext('2d');c.clearRect(0,0,256,256);c.imageSmoothingEnabled=false;c.drawImage(p.image,r.x,r.y,r.w,r.h,0,0,256,256)}requestAnimationFrame(draw)}requestAnimationFrame(draw);</script></html>'''
    html=html.replace('character-animations-v02.zip',archive_name)
    if index.get('revisionLabel'):
        html=html.replace('主角与商人营地人物 · 动画预览',index['revisionLabel'])
    (OUT/'preview.html').write_text(html.replace('__DATA__',json.dumps(data,ensure_ascii=False).replace('</','<\\/')),encoding='utf-8')
    # Shareable real GIF, built from actual delivered frames without editing poses.
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20);small=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',15)
    sheets=[Image.open(ROOT/e['directory']/(json.loads((ROOT/e['directory']/e['manifest']).read_text(encoding='utf-8')).get('atlasFile') or json.loads((ROOT/e['directory']/e['manifest']).read_text(encoding='utf-8'))['meta']['image'])).convert('RGBA') for e in index['characters']]
    frames=[];timings=[]
    for direction,label in [('down','朝南'),('left','朝西'),('right','朝东'),('up','朝北'),('special','特色动作')]:
        for phase in range(4):
            frame=Image.new('RGBA',(768,260),'#18291f');draw=ImageDraw.Draw(frame)
            draw.text((18,10),'主角与营地人物 · '+label,font=font,fill='#f4dda4')
            for col,(actor,atlas) in enumerate(zip(data,sheets)):
                keys=list(actor['animations']);name=next((k for k in keys if direction in k.split('.') and 'walk' in k.split('.')),None) if direction!='special' else next((k for k in keys if 'walk' not in k and 'idle' not in k),None)
                if name is None:name=next(k for k in keys if 'down' in k and 'idle' in k)
                clip=actor['animations'][name];rect=actor['frames'][clip['frames'][phase%len(clip['frames'])]]['frame']
                tile=atlas.crop((rect['x'],rect['y'],rect['x']+rect['w'],rect['y']+rect['h'])).resize((160,160),Image.Resampling.NEAREST)
                frame.alpha_composite(tile,(col*192+16,57));draw.text((col*192+18,225),actor['name'],font=small,fill='#e9dfbd')
            frames.append(frame.convert('RGB'));timings.append(180 if direction!='special' else 260)
    frames[0].save(OUT/'characters-animation-preview.gif',save_all=True,append_images=frames[1:],duration=timings,loop=0,optimize=False,disposal=2)
    summary={'nativeFrameCount':sum(c['frames'] for c in counts),'clipCount':sum(c['clips'] for c in counts),'characters':counts,'nativeSize':[32,32],'displaySize':[64,64],'cocosEditorVerified':False,'cocosClipFiles':0,'creatorAdapter':'client/assets/scripts/game/infrastructure/cocos/CharacterAnimationLoader.ts'}
    summary['archiveFile']=archive_name
    summary['revision']=index.get('revisionLabel','initial release')
    (OUT/'delivery-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    (OUT/'README.txt').write_text('主角及商人营地动画交付\n\n四人合计108动作帧、35段动画。主角为出厂状态的四向走路与待机；三NPC另有称货、检查工具及整理货物。每帧原生32×32，工程64×64，PNG真透明。逻辑占地仍一格。\n\n打开 preview.html 可离线播放、切换动作；characters-animation-preview.gif 是可分享的动态总览。每人目录包含PNG图集、逐帧PNG、动画JSON、色板及GIF。设计参考、生成提示词和独立验收报告随包提供。\n\n当前没有Cocos .anim文件，未验证编辑器导入。工程已复制资源到client/assets/resources/characters/animation_delivery_v02，CharacterAnimationLoader通过Creator 3.8.8官方API创建运行时clip，已通过该版本类型检查。正式场景替换与战斗/上下车动作尚未完成。\n\n商人营地/人物概念用内置imagegen生成。图稿是原创设计参考，不冒充FC原版截图。动画参照已确认设定，用imagegen生成独立步态并提取帧，未用整图平移冒充行走。\n',encoding='utf-8')
    readme=(OUT/'README.txt').read_text(encoding='utf-8').replace('animation_delivery_v02',resource_folder)
    if index.get('revisionLabel'):readme=index['revisionLabel']+'\n\n本轮替换营地三人左右走路与待机36帧，保留其余48个NPC帧与主角全部帧。被替代的旧版动画与ZIP已清理。修正来源、提示词、逐格检查与播放预览随交付保留。\n\n'+readme
    (OUT/'README.txt').write_text(readme,encoding='utf-8')
    with zipfile.ZipFile(OUT/archive_name,'w',zipfile.ZIP_DEFLATED) as archive:
        for entry in index['characters']:
            folder=ROOT/entry['directory']
            for path in folder.rglob('*'):
                rel=path.relative_to(folder)
                if not path.is_file() or path.suffix=='.zip' or 'source' in rel.parts or 'sources' in rel.parts or path.suffix=='.py':continue
                archive.write(path,Path(entry['id'])/rel)
        for path in OUT.iterdir():
            if path.is_file() and path.suffix in ['.html','.json','.txt','.gif']:archive.write(path,path.name)
        for source,name in [('art/characters/hero_r01/hero-r01-design-v01.png','hero-approved-design.png'),('art/merchant_camp/characters/merchant-characters-v01.png','merchant-approved-design.png'),('art/merchant_camp/merchant-camp-concept-v01.png','merchant-camp-design.png')]:archive.write(ROOT/source,'designs/'+name)
        for path in [ROOT/'art/characters/hero_r01/animation_v02/generation-prompts.json',ROOT/'art/merchant_camp/characters/generation-prompt.txt',ROOT/'art/merchant_camp/merchant-camp-concept-v01.prompt.json']:
            if path.exists():archive.write(path,'prompts/'+path.name)
        for path in (ROOT/'art/merchant_camp/characters/animations_v02/sources').glob('*prompt.txt'):archive.write(path,'prompts/'+path.name)
        side_review=ROOT/'art/merchant_camp/characters/side-animation-review'
        if index.get('revisionLabel') and side_review.exists():
            for path in side_review.rglob('*'):
                if path.is_file() and path.suffix in ['.txt','.json']:
                    archive.write(path,Path('side-correction-records')/path.relative_to(side_review))
    print(json.dumps(summary,ensure_ascii=False))


if __name__=='__main__':main()
