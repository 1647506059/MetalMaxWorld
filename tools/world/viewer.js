'use strict';
const $=id=>document.getElementById(id), canvas=$('map'),ctx=canvas.getContext('2d');
// These original objects mark entrances; place names belong above the buildings.
const startingPlaceLabels={
    'landmark.r01.factory':{label:'北岸回收厂',x:30,y:30,kind:'factory'},
    'landmark.r01.town':{label:'锈河镇',x:68,y:48,kind:'town'},
};
const state={manifest:null,index:new Map(),images:[],pictures:new Map(),grid:null,window:null,player:{x:30,y:33},mode:'drive',parked:null,facing:'south',walkUntil:0,camera:{x:30.5*32,y:33.5*32},zoom:1,follow:true,drag:null,flags:new Set(),moving:false,auto:false,needed:'',busy:false,route:[]};
const say=text=>{$('message').textContent=text;};
function size(){const box=canvas.getBoundingClientRect();canvas.width=Math.round(box.width);canvas.height=Math.round(box.height);}
function visibleKeys(){
    const keys=new Set(WorldGridApi.windowKeys(state.player.x,state.player.y,1));
    const hw=canvas.width/2/state.zoom,hh=canvas.height/2/state.zoom;
    const x0=Math.floor((state.camera.x-hw)/1024),x1=Math.floor((state.camera.x+hw)/1024),y0=Math.floor((state.camera.y-hh)/1024),y1=Math.floor((state.camera.y+hh)/1024);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)keys.add(`${x},${y}`);
    return [...keys].filter(k=>state.index.has(k)).sort();
}
async function sync(){
    if(!state.window)return;
    const keys=visibleKeys(),signature=keys.join('|');if(signature===state.needed)return;
    state.needed=signature;state.busy=true;$('loading').textContent='正在补入邻块…';
    const result=await state.window.reconcile(keys);
    if(result.stale)return;
    state.busy=false;if(result.failures.length){state.needed='';say('部分地图读取失败，保留现有位置与地图，可继续重试。');}
    for(const key of state.pictures.keys())if(!state.grid.get(key))state.pictures.delete(key);
    $('loading').textContent=result.failures.length?'读取失败':'邻块已就绪';updateStats();
}
function updateStats(){
    const at=WorldGridApi.address(state.player.x,state.player.y);
    $('position').textContent=`${state.player.x}, ${state.player.y}`;$('chunk').textContent=`${at.chunkX}, ${at.chunkY}`;
    $('loaded').textContent=String(state.grid.keys().length);$('travel').textContent=state.mode==='drive'?'战车 2×2':'人物 1×1';
    $('news').textContent=state.flags.has('R01_FATHER_NEWS')?'已获知父亲寻人':'尚未遇见镇民';
}
function moveTarget(x,y){if(state.follow){state.camera.x=(x+(state.mode==='drive'?1:.5))*32;state.camera.y=(y+(state.mode==='drive'?1:.5))*32;}}
function overlaps(o){const n=state.mode==='drive'?2:1;return state.player.x<o.x+o.width&&state.player.x+n>o.x&&state.player.y<o.y+o.height&&state.player.y+n>o.y;}
function events(){
    for(const o of state.manifest.objectIndex){if(o.flag&&!state.flags.has(o.flag)&&overlaps(o)){state.flags.add(o.flag);say(o.text||o.label);}}
    if(state.mode==='walk'&&state.grid.cell(state.player.x,state.player.y,'drive')===0&&state.manifest.forestTraversal?.smallGroves.some(o=>overlaps(o)))say('已进入小树林。战车停在林外，步行探索后请回停车点上车；密林仍不可通行。');
    for(const portal of state.manifest.portals){if(overlaps(portal)){say(state.flags.has(portal.requiresFlag)?'已抵达锈河镇入口。镇内地图单独加载；这里先走查连续野外。':'先沿出厂旧路与镇民相遇，了解父亲寻人的消息。');}}
}
async function move(dx,dy,automatic=false){
    if(!state.grid||state.moving||state.auto&&!automatic)return false;state.moving=true;
    try{
        state.facing=dy>0?'south':dy<0?'north':dx>0?'east':'west';
        const x=state.player.x+dx,y=state.player.y+dy,n=state.mode==='drive'?2:1;
        let result=state.grid.canOccupy(x,y,state.mode,n,n);
        if(result==='unloaded'){
            const keys=new Set([...visibleKeys(),...WorldGridApi.windowKeys(x,y,1).filter(k=>state.index.has(k))]);
            await state.window.reconcile([...keys]);state.needed='';result=state.grid.canOccupy(x,y,state.mode,n,n);
        }
        if(result!=='passable'){say(result==='unloaded'?'前方地区尚未制作或尚未读取。后续可添加相邻分块继续扩展。':'前方地形不允许当前移动方式通行。');return false;}
        const previous=WorldGridApi.address(state.player.x,state.player.y).key;state.player={x,y};state.walkUntil=performance.now()+180;moveTarget(x,y);events();
        if(previous!==WorldGridApi.address(x,y).key&&!state.flags.has('R01_FATHER_NEWS'))say('已跨过分块边界，位置连续保留。继续沿旧路回镇。');
        updateStats();void sync();return true;
    }finally{state.moving=false;}
}
function toWorld(x,y){return {x:state.camera.x+(x-canvas.width/2)/state.zoom,y:state.camera.y+(y-canvas.height/2)/state.zoom};}
function picture(chunk,now,phase){
    let entry=state.pictures.get(chunk.key),fresh=!entry;
    if(fresh){
        const buffer=document.createElement('canvas');buffer.width=buffer.height=1024;
        const paint=buffer.getContext('2d');paint.imageSmoothingEnabled=false;
        const cells=new Set();for(const layer of chunk.layers)layer.data.forEach((gid,i)=>{if(state.animations.has(gid))cells.add(i);});
        entry={buffer,paint,cells,phase:null};state.pictures.set(chunk.key,entry);
    }
    if(!fresh&&entry.phase===phase)return entry.buffer;
    // Repaint every layer in changed cells so bridges, reeds and structures
    // remain above water. Static cells retain their cached pixels.
    const cells=fresh?Array.from({length:1024},(_,i)=>i):entry.cells;
    for(const i of cells){
        const x=i%32*32,y=Math.floor(i/32)*32;entry.paint.clearRect(x,y,32,32);
        for(const layer of chunk.layers){
            const gid=state.animations.resolve(layer.data[i],now);if(!gid)continue;
            const a=state.manifest.atlases.find(a=>gid>=a.firstGid&&gid<a.firstGid+a.count);if(!a)continue;
            const local=gid-a.firstGid;entry.paint.drawImage(state.images.get(a.id),1+local%16*34,1+Math.floor(local/16)*34,32,32,x,y,32,32);
        }
    }
    entry.phase=phase;return entry.buffer;
}
function draw(){
    ctx.imageSmoothingEnabled=false;ctx.fillStyle='#101918';ctx.fillRect(0,0,canvas.width,canvas.height);
    if(!state.manifest){requestAnimationFrame(draw);return;}
    const now=performance.now(),phase=state.animations.signature(now);
    ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.scale(state.zoom,state.zoom);ctx.translate(-state.camera.x,-state.camera.y);
    const minx=state.camera.x-canvas.width/2/state.zoom,maxx=state.camera.x+canvas.width/2/state.zoom,miny=state.camera.y-canvas.height/2/state.zoom,maxy=state.camera.y+canvas.height/2/state.zoom;
    for(const key of state.grid.keys()){
        const chunk=state.grid.get(key),ox=chunk.originX*32,oy=chunk.originY*32;
        if(ox>maxx||ox+1024<minx||oy>maxy||oy+1024<miny)continue;
        // Composite tiles at integer native positions, then share rounded screen edges
        // between neighbors. Fractional overview zoom must not reveal hairline gaps.
        const left=Math.round((ox-state.camera.x)*state.zoom+canvas.width/2),right=Math.round((ox+1024-state.camera.x)*state.zoom+canvas.width/2);
        const top=Math.round((oy-state.camera.y)*state.zoom+canvas.height/2),bottom=Math.round((oy+1024-state.camera.y)*state.zoom+canvas.height/2);
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(picture(chunk,now,phase),left,top,right-left,bottom-top);ctx.restore();
        if($('collision').checked){ctx.fillStyle='#ec655866';chunk[state.mode].forEach((v,i)=>{if(!v)ctx.fillRect(ox+i%32*32,oy+Math.floor(i/32)*32,32,32);});}
        if($('grid').checked){ctx.strokeStyle='#ffe39d';ctx.lineWidth=2/state.zoom;ctx.strokeRect(ox,oy,1024,1024);ctx.fillStyle='#ffe39d';ctx.font=`${16/state.zoom}px sans-serif`;ctx.fillText(`块 ${key}`,ox+10/state.zoom,oy+24/state.zoom);}
    }
    for(const o of state.manifest.objectIndex){
        const place=startingPlaceLabels[o.id];
        if(!place&&!['town','lumberyard','merchantCamp'].includes(o.kind)&&(o.kind!=='waystation'||state.zoom<.45))continue;
        const label=place?.label||o.label,kind=place?.kind||o.kind;
        const x=(place?place.x:o.x+o.width/2)*32,y=(place?place.y:o.y)*32-8/state.zoom;
        if(x<minx||x>maxx||y<miny||y>maxy)continue;
        ctx.font=`${13/state.zoom}px 'Microsoft YaHei',sans-serif`;ctx.textAlign='center';
        const width=ctx.measureText(label).width+12/state.zoom;
        ctx.fillStyle='#14251de8';ctx.fillRect(x-width/2,y-15/state.zoom,width,20/state.zoom);
        ctx.fillStyle=kind==='town'?'#ffe39d':'#d4e8c6';ctx.fillText(label,x,y);ctx.textAlign='start';
    }
    if(state.parked){const p=state.parked;ctx.fillStyle='#d4973988';ctx.fillRect(p.x*32+3,p.y*32+3,58,58);ctx.strokeStyle='#f6cd74';ctx.lineWidth=2/state.zoom;ctx.strokeRect(p.x*32+3,p.y*32+3,58,58);ctx.font=`${12/state.zoom}px sans-serif`;ctx.fillStyle='#ffe39d';ctx.fillText('停放战车',p.x*32,p.y*32-6/state.zoom);}
    const npcIds={'npc.r01.merchant.shazhou':'merchant','npc.r01.merchant.guard':'guard','npc.r01.merchant.assistant':'assistant'};
    for(const o of state.manifest.objectIndex){if(npcIds[o.id])window.CharacterSprites?.draw(ctx,npcIds[o.id],o.x,o.y,now%9000<2200?'special':'idle','south',now);}
    const p=state.player,n=state.mode==='drive'?2:1;
    const drawn=state.mode==='walk'&&window.CharacterSprites?.draw(ctx,'hero',p.x,p.y,now<state.walkUntil?'walk':'idle',state.facing,now);
    if(!drawn){ctx.fillStyle=state.mode==='drive'?'#ffbb3f99':'#f7faf2aa';ctx.fillRect(p.x*32+3,p.y*32+3,n*32-6,n*32-6);ctx.strokeStyle='#fcfcf0';ctx.lineWidth=2/state.zoom;ctx.strokeRect(p.x*32+3,p.y*32+3,n*32-6,n*32-6);}
    ctx.restore();requestAnimationFrame(draw);
}
window.addEventListener('resize',()=>{size();void sync();});
canvas.addEventListener('pointerdown',e=>{canvas.focus();canvas.setPointerCapture(e.pointerId);state.drag={x:e.clientX,y:e.clientY,camera:{...state.camera}};});
canvas.addEventListener('pointermove',e=>{
    if(state.drag){state.follow=false;state.camera.x=state.drag.camera.x-(e.clientX-state.drag.x)/state.zoom;state.camera.y=state.drag.camera.y-(e.clientY-state.drag.y)/state.zoom;void sync();}
    const box=canvas.getBoundingClientRect(),p=toWorld(e.clientX-box.left,e.clientY-box.top),x=Math.floor(p.x/32),y=Math.floor(p.y/32),at=WorldGridApi.address(x,y);
    $('tooltip').textContent=`全局 ${x}, ${y}　分块 ${at.key}　块内 ${at.localX}, ${at.localY}`;
});
canvas.addEventListener('pointerup',()=>{state.drag=null;});canvas.addEventListener('pointercancel',()=>{state.drag=null;});
canvas.addEventListener('wheel',e=>{e.preventDefault();const b=state.manifest?.authoredBounds;const minimum=b?Math.min(.2,canvas.width/(b.width*32),canvas.height/(b.height*32))*.7:.05;state.zoom=Math.max(minimum,Math.min(3,state.zoom*(e.deltaY<0?1.15:1/1.15)));void sync();},{passive:false});
const keys={ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0]};let lastMove=0;
window.addEventListener('keydown',e=>{if($('merchant-dialog').open)return;const dir=keys[e.key];if(dir&&!e.ctrlKey&&!e.metaKey){e.preventDefault();if(performance.now()-lastMove>95){lastMove=performance.now();void move(...dir);}}});
$('mode').onclick=()=>{if(!state.grid)return;const mode=state.mode==='drive'?'walk':'drive',n=mode==='drive'?2:1;if(mode==='drive'&&state.parked&&(state.player.x!==state.parked.x||state.player.y!==state.parked.y)){say(`请先步行返回停放的战车（${state.parked.x}, ${state.parked.y}）再上车。`);return;}if(state.grid.canOccupy(state.player.x,state.player.y,mode,n,n)!=='passable'){say('此处无法上车，小树林仅允许步行进入。');return;}state.parked=mode==='walk'?{...state.player}:null;state.mode=mode;$('mode').textContent=mode==='drive'?'下车步行':'返回战车';say(mode==='walk'?'战车已停在原地，探索后回到停车点上车。':'已回到战车。');moveTarget(state.player.x,state.player.y);updateStats();};
$('follow').onclick=()=>{state.follow=true;state.zoom=1;moveTarget(state.player.x,state.player.y);void sync();};
$('fit').onclick=()=>{if(!state.manifest)return;const b=state.manifest.authoredBounds;state.follow=false;state.camera={x:(b.x+b.width/2)*32,y:(b.y+b.height/2)*32};state.zoom=Math.min(canvas.width/(b.width*32),canvas.height/(b.height*32))*.96;void sync();};
$('locations').onclick=e=>{const button=e.target.closest('[data-poi]');if(!button)return;const [x,y]=button.dataset.poi.split(',').map(Number);state.follow=false;state.camera={x:x*32,y:y*32};state.zoom=1;void sync();};
$('grove').onclick=async()=>{if(!state.manifest||state.auto||state.moving)return;const grove=state.manifest.forestTraversal?.smallGroves[0];if(!grove)return;state.mode='drive';state.parked=null;state.player={x:grove.parkingX,y:grove.parkingY};state.follow=true;state.zoom=1;$('mode').textContent='下车步行';moveTarget(state.player.x,state.player.y);state.needed='';await sync();updateStats();say('已定位松林伐木场外停车点。点击“下车步行”后可沿林缘进入小树林，战车会停在原地。');};
$('mini').onclick=e=>{const b=state.manifest.authoredBounds,rect=e.target.getBoundingClientRect();state.follow=false;state.camera={x:(b.x+(e.clientX-rect.left)/rect.width*b.width)*32,y:(b.y+(e.clientY-rect.top)/rect.height*b.height)*32};void sync();};
$('route').onclick=async()=>{
    if(state.auto)return;state.auto=true;$('route').disabled=true;
    try{
        state.mode='drive';state.parked=null;$('mode').textContent='下车步行';state.player={...state.manifest.spawns.from_factory};state.follow=true;state.zoom=1;moveTarget(state.player.x,state.player.y);state.needed='';await sync();
        for(const [x,y] of state.route.slice(1)){
            if(!await move(x-state.player.x,y-state.player.y,true))break;
            await new Promise(r=>setTimeout(r,95));
        }
        const last=state.route[state.route.length-1];
        say(state.player.x===last[0]&&state.player.y===last[1]?'回家主路走查完成：已连续跨块到达锈河镇入口。':'主路走查暂停，位置保留，可检查加载或通行状态后重试。');
    }finally{state.auto=false;$('route').disabled=false;updateStats();}
};
(async()=>{
    try{
        state.manifest=await fetch('/world/world-manifest.json').then(r=>r.json());state.index=new Map(state.manifest.chunks.map(c=>[c.key,c]));
        state.animations=new TileAnimationApi.TileAnimations(state.manifest.atlases);
        const b=state.manifest.authoredBounds;$('world-size').textContent=`《重装机兵》原版图块 · ${b.width} × ${b.height} 格 · 首区 ${state.index.size} 块 · 面积 10 倍`;
        const locations=state.manifest.objectIndex.filter(o=>o.id.startsWith('landmark.r01.expansion.')).sort((a,b)=>(a.kind==='town'?0:a.kind==='lumberyard'?1:a.kind==='waystation'?2:3)-(b.kind==='town'?0:b.kind==='lumberyard'?1:b.kind==='waystation'?2:3));
        for(const o of locations){const button=document.createElement('button');button.dataset.poi=`${o.x},${o.y}`;button.textContent=o.label;if(o.kind==='town')button.style.borderColor='#eac87d';$('locations').append(button);}
        state.grid=new WorldGridApi.WorldGrid(state.manifest.worldId);state.window=new WorldGridApi.ChunkWindow(state.grid,async key=>{const entry=state.index.get(key);if(!entry)throw Error('Unauthored');const r=await fetch('/world/'+entry.file);if(!r.ok)throw Error('Read failed');return r.json();});
        state.images=new Map();await Promise.all(state.manifest.atlases.map(async a=>{const image=new Image();image.src='/world/'+a.image;await image.decode();state.images.set(a.id,image);}));
        const report=await fetch('/report.json').then(r=>r.json());state.route=report.homeRoute;state.player={...state.manifest.spawns.from_factory};size();moveTarget(state.player.x,state.player.y);await sync();updateStats();
        say('地图已就绪。方向键行走可验证跨块连续性，也可以自动走查工厂到镇口的主路。');canvas.focus();requestAnimationFrame(draw);
    }catch(error){$('loading').textContent='读取失败';say('地图启动失败：'+error.message);console.error(error);}
})();
