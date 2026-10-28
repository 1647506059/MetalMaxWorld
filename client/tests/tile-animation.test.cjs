const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {TileAnimations}=require('../.logic-build/content/world/TileAnimation');
const manifest=require('../assets/maps/world_r01_streamed/world-manifest.json');
const atlas=manifest.atlases.find(a=>a.id==='ow');
const ts=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/maps/world_r01_streamed/overworld_fc.tsj'),'utf8'));
const animations=new TileAnimations(manifest.atlases);

test('actual water and all coast tracks switch A B C B on exact boundaries and wrap',()=>{
    assert.equal(atlas.animations.length,20);
    for(const track of atlas.animations){
        const [a,b,c]=track.frames;
        for(const [time,gid] of [[0,a.gid],[239.999,a.gid],[240,b.gid],[479.999,b.gid],[480,c.gid],[719.999,c.gid],[720,b.gid],[959.999,b.gid],[960,a.gid],[960000240,b.gid],[-1,b.gid]])
            assert.equal(animations.resolve(track.gid,time),gid);
    }
    assert.notEqual(animations.signature(0),animations.signature(240));
    assert.equal(animations.signature(240),animations.signature(720));
    assert.equal(animations.signature(0),animations.signature(960));
});

test('late-loaded chunks share the same world phase; static bridge GIDs stay static',()=>{
    const late=new TileAnimations(manifest.atlases);
    assert.equal(late.signature(55872),animations.signature(55872));
    for(const t of ts.tiles.filter(t=>t.type.startsWith('bridge_'))){
        const gid=2049+t.id;assert.equal(animations.has(gid),false);
        for(const time of [0,240,480,720])assert.equal(animations.resolve(gid,time),gid);
    }
    assert.equal(animations.resolve(0,0),0);
});

test('invalid tracks and recursive tile animations fail during loading',()=>{
    const track={gid:1,frames:[{gid:2,durationMs:240}]};
    for(const durationMs of [0,-1,NaN,Infinity])assert.throws(()=>new TileAnimations([{animations:[{...track,frames:[{gid:2,durationMs}]}]}]));
    assert.throws(()=>new TileAnimations([{animations:[track,track]}]));
    assert.throws(()=>new TileAnimations([{animations:[track,{gid:2,frames:[{gid:1,durationMs:240}]}]}]));
    assert.throws(()=>animations.resolve(atlas.animations[0].gid,NaN));
});

test('viewer repaints all layers over animated cells, caches unchanged phases and synchronizes fresh chunks',()=>{
    // Execute the actual viewer drawing functions with an instrumented canvas.
    const source=fs.readFileSync(path.join(__dirname,'../../tools/world/viewer.js'),'utf8');
    const picture=source.slice(source.indexOf('function picture('),source.indexOf('function draw('));
    const operations=[];
    const paint={clearRect:(...v)=>operations.push(['clear',...v]),drawImage:(...v)=>operations.push(['draw',...v])};
    const context={state:{pictures:new Map(),animations,manifest,images:new Map(manifest.atlases.map(a=>[a.id,a.id]))},document:{createElement:()=>({getContext:()=>paint})}};
    vm.createContext(context);vm.runInContext(picture,context);
    const water=atlas.animations[0],bridge=2049+ts.tiles.find(t=>t.type==='bridge_top').id;
    const layer=()=>Array(1024).fill(0);const ground=layer(),top=layer();ground[31]=water.gid;top[31]=bridge;
    const chunk={key:'0,0',layers:[{name:'Ground',data:ground},{name:'Structures',data:top}]};
    const at=time=>context.picture(chunk,time,animations.signature(time));
    at(0);operations.length=0;at(100);assert.equal(operations.length,0);
    at(240);assert.equal(operations.filter(o=>o[0]==='clear').length,1);
    const drawn=operations.filter(o=>o[0]==='draw');assert.equal(drawn.length,2);
    const local=water.frames[1].gid-atlas.firstGid;
    assert.deepEqual(drawn[0].slice(2,4),[1+local%16*34,1+Math.floor(local/16)*34]);
    const bridgeLocal=bridge-atlas.firstGid;
    assert.deepEqual(drawn[1].slice(2,4),[1+bridgeLocal%16*34,1+Math.floor(bridgeLocal/16)*34]);
    operations.length=0;context.picture({...chunk,key:'1,0'},240,animations.signature(240));
    assert.deepEqual(operations.filter(o=>o[0]==='draw')[0].slice(2,4),drawn[0].slice(2,4));
});
