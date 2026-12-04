/* Lease/binding contracts against an engine double, not a Creator runtime result. */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
function load(file,imports){
    const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../assets/scripts/game',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2019}}).outputText;
    const module={exports:{}};new Function('require','module','exports',source)(name=>{if(!(name in imports))throw Error(name);return imports[name];},module,module.exports);return module.exports;
}
function portFixture(){
    const state={refs:0,scenes:[],bindings:[],disposed:0,fail:false};
    const app={},assets={content:{}};
    class Old{}class Latest{}
    // Creator does not cache SceneAsset. Scene._instantiate() returns null;
    // loadScene itself supplies the fresh instance to run.
    const cc={resources:{loadScene(key,cb){
        assert.equal(key,'World_R01');
        const scene={isValid:true,destroy(){this.isValid=false;state.disposed++;},getComponentInChildren(type){assert.equal(type,Old);return {enabled:true,node:{addComponent(type){assert.equal(type,Latest);return {bind(...args){if(state.fail)throw Error('bind failure');state.bindings.push(args);}};}}};}};
        state.scenes.push(scene);
        cb(null,{scene,addRef(){state.refs++;},decRef(){state.refs--;}});
    }},
        instantiate(){return null;},
        director:{getScene:()=>state.active,runScene(scene,_,cb){state.active=scene;cb(null);}}};
    const {CocosV1ScenePort}=load('infrastructure/cocos/CocosV1ScenePort.ts',{'cc':cc,
        '../../presentation/cocos/MapPresenter':{MapPresenter:Old},'../../presentation/cocos/V1MapPresenter':{V1MapPresenter:Latest}});
    return {state,port:new CocosV1ScenePort(()=>app,assets),app,assets};
}
test('first playable scene port binds latest presenter to persistent application and fresh scene instances',async()=>{
    const f=portFixture(),map={id:'r01_world',sceneKey:'World_R01'};
    const a=await f.port.prepare(map),b=await f.port.prepare(map);assert.equal(f.state.refs,2);
    await a.activate();await b.activate();assert.equal(f.state.scenes.length,2);
    assert.equal(f.state.active,f.state.scenes[1]);
    assert.deepEqual(f.state.bindings[0],['r01_world',f.app,f.assets]);
    await assert.rejects(b.activate(),/already activated/);
    a.dispose();a.dispose();b.dispose();assert.equal(f.state.refs,0);assert.equal(f.state.disposed,1);
    await assert.rejects(a.activate(),/Disposed/);
});
test('cancelling a prepared first playable scene destroys its unlaunched instance',async()=>{
    const f=portFixture(),handle=await f.port.prepare({id:'r01_world',sceneKey:'World_R01'});
    handle.dispose();handle.dispose();
    assert.equal(f.state.scenes[0].isValid,false);assert.equal(f.state.refs,0);assert.equal(f.state.disposed,1);
    await assert.rejects(handle.activate(),/Disposed/);
});
test('first playable scene binding errors propagate and leases can still be released',async()=>{
    const f=portFixture();f.state.fail=true;
    const handle=await f.port.prepare({id:'r01_world',sceneKey:'World_R01'});
    await assert.rejects(handle.activate(),/bind failure/);handle.dispose();assert.equal(f.state.refs,0);
});
test('first playable resource loader uses nearest filtering and releases all acquired leases on failure or disposal',async()=>{
    const imageKeys=['speaker-father','object-family-toolbag'];
    const maps={town:{objects:[{imageKey:imageKeys[0]},{title:'父亲修理铺'}]},lab:{objects:[{imageKey:imageKeys[1]},{imageKey:imageKeys[0]}]}};
    const manifest = {worldId:'r01_world',size:32,tileSize:32,chunks:{'0,0':'world-chunks/chunk_0_0','1,0':'world-chunks/chunk_1_0'}};
    const manifestPath = 'gameplay/v1/world-chunks';
    for(const fail of ['', 'world-chunks', 'hero-animations','tank-battle-atlas/texture','object-family-toolbag/texture']){
        const state={assets:[],filters:0,signPaths:[],chunkPaths:[],pendingChunk:undefined};class JsonAsset{}class Texture2D{}Texture2D.Filter={NEAREST:0};
        const cc={JsonAsset,Texture2D,resources:{load(key,type,cb){
            if(fail&&key.endsWith(fail)){cb(Error('load failure'));return;}
            if(key.startsWith('gameplay/interaction/'))state.signPaths.push(key);
            const json=key.endsWith('/region01')?{maps}:key===manifestPath?manifest:{id:key};
            const asset={refs:0,json,addRef(){this.refs++;},decRef(){this.refs--;},setFilters(a,b){assert.equal(a,0);assert.equal(b,0);state.filters++;}};
            state.assets.push(asset);
            if (key.startsWith(manifestPath + '/')) {
                assert.equal(type, JsonAsset);
                state.chunkPaths.push(key);
                if (key.endsWith('/chunk_1_0')) { state.pendingChunk = () => cb(null,asset); return; }
            }
            cb(null,asset);
        }}};
        const {loadV1Resources}=load('infrastructure/cocos/V1Resources.ts',{'cc':cc,
            '../../presentation/shared/FieldArt':{fieldSign:(_map,object)=>object}});
        if(fail)await assert.rejects(loadV1Resources(),/load failure/);
        else{
            const resources=await loadV1Resources();
            assert.deepEqual(state.signPaths,imageKeys.map(key=>'gameplay/interaction/'+key+'/texture'));
            assert.equal(state.filters,17);assert.equal(state.assets.length,23);
            assert.equal(resources.worldChunks.manifest, manifest);
            assert.deepEqual(state.chunkPaths, [], 'asset initialization reads only the manifest');
            await assert.rejects(resources.worldChunks.load('toString'),/区块资源无法读取/);
            const chunkPath = 'gameplay/v1/world-chunks/chunk_0_0';
            const first = await resources.worldChunks.load('0,0');
            assert.deepEqual(state.chunkPaths, [chunkPath]);
            assert.deepEqual(first.chunk, {id:chunkPath});
            assert.equal(state.assets.at(-1).refs, 1);
            first.release(); first.release();
            assert.equal(state.assets.at(-1).refs, 0, 'independent chunk is released before other assets');
            assert.ok(imageKeys.every(key=>resources.textures[key]?.refs===1));
            const pending = resources.worldChunks.load('1,0');
            resources.dispose();resources.dispose();
            state.pendingChunk();
            await assert.rejects(pending, /区块资源已关闭/);
        }
        assert.ok(state.assets.every(a=>a.refs===0));
    }
});
test('first playable atlas import settings preserve pixel sampling and the complete source rectangles',()=>{
    const dir=path.join(__dirname,'../assets/resources/gameplay/v1');
    for(const name of ['world-atlas','town-atlas','interior-atlas','hero-atlas','tank-map-atlas','tank-battle-atlas','monsters-atlas','battle-backgrounds','battle-effects']) {
        const png=fs.readFileSync(path.join(dir,name+'.png')),width=png.readUInt32BE(16),height=png.readUInt32BE(20);
        const meta=JSON.parse(fs.readFileSync(path.join(dir,name+'.png.meta'),'utf8'));
        const texture=Object.values(meta.subMetas).find(m=>m.importer==='texture').userData;
        assert.equal(texture.minfilter,'nearest',name);assert.equal(texture.magfilter,'nearest',name);assert.equal(texture.mipfilter,'none',name);
        const frame=Object.values(meta.subMetas).find(m=>m.importer==='sprite-frame').userData;
        assert.equal(frame.trimType,'none',name);assert.equal(frame.packable,false,name);
        assert.deepEqual([frame.trimX,frame.trimY,frame.offsetX,frame.offsetY],[0,0,0,0],name);
        assert.deepEqual([frame.width,frame.height,frame.rawWidth,frame.rawHeight],[width,height,width,height],name);
    }
});
