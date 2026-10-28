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
    const asset={scene:{},addRef(){state.refs++;},decRef(){state.refs--;}};
    const app={},assets={content:{}};
    class Old{}class Latest{}
    const cc={resources:{loadScene(key,cb){assert.equal(key,'World_R01');cb(null,asset);}},
        instantiate(){const scene={isValid:true,destroy(){this.isValid=false;state.disposed++;},getComponentInChildren(type){assert.equal(type,Old);return {enabled:true,node:{addComponent(type){assert.equal(type,Latest);return {bind(...args){if(state.fail)throw Error('bind failure');state.bindings.push(args);}};}}};}};state.scenes.push(scene);return scene;},
        director:{getScene:()=>state.active,runScene(scene,_,cb){state.active=scene;cb(null);}}};
    const {CocosV1ScenePort}=load('infrastructure/cocos/CocosV1ScenePort.ts',{'cc':cc,
        '../../presentation/cocos/MapPresenter':{MapPresenter:Old},'../../presentation/cocos/V1MapPresenter':{V1MapPresenter:Latest}});
    return {state,port:new CocosV1ScenePort(()=>app,assets),app,assets};
}
test('first playable scene port binds latest presenter to persistent application and fresh scene instances',async()=>{
    const f=portFixture(),map={id:'r01_world',sceneKey:'World_R01'};
    const a=await f.port.prepare(map),b=await f.port.prepare(map);assert.equal(f.state.refs,2);
    await a.activate();await b.activate();assert.equal(f.state.scenes.length,2);
    assert.deepEqual(f.state.bindings[0],['r01_world',f.app,f.assets]);
    a.dispose();a.dispose();b.dispose();assert.equal(f.state.refs,0);assert.equal(f.state.disposed,1);
    await assert.rejects(a.activate(),/Disposed/);
});
test('first playable scene binding errors propagate and leases can still be released',async()=>{
    const f=portFixture();f.state.fail=true;
    const handle=await f.port.prepare({id:'r01_world',sceneKey:'World_R01'});
    await assert.rejects(handle.activate(),/bind failure/);handle.dispose();assert.equal(f.state.refs,0);
});
test('first playable resource loader uses nearest filtering and releases all acquired leases on failure or disposal',async()=>{
    for(const fail of ['', 'hero-animations','tank-battle-atlas/texture']){
        const state={assets:[],filters:0};class JsonAsset{}class Texture2D{}Texture2D.Filter={NEAREST:0};
        const cc={JsonAsset,Texture2D,resources:{load(key,type,cb){
            if(fail&&key.endsWith(fail)){cb(Error('load failure'));return;}
            const asset={refs:0,json:{id:key},addRef(){this.refs++;},decRef(){this.refs--;},setFilters(a,b){assert.equal(a,0);assert.equal(b,0);state.filters++;}};
            state.assets.push(asset);cb(null,asset);
        }}};
        const {loadV1Resources}=load('infrastructure/cocos/V1Resources.ts',{'cc':cc});
        if(fail)await assert.rejects(loadV1Resources(),/load failure/);
        else{const resources=await loadV1Resources();assert.equal(state.filters,6);assert.equal(state.assets.length,10);resources.dispose();resources.dispose();}
        assert.ok(state.assets.every(a=>a.refs===0));
    }
});
