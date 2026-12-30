/* Lease/binding contracts against an engine double, not a Creator runtime result. */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
function load(file,imports,scope={}){
    const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../assets/scripts/game',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2019}}).outputText;
    const module={exports:{}};new Function('require','module','exports',...Object.keys(scope),source)(name=>{if(!(name in imports))throw Error(name);return imports[name];},module,module.exports,...Object.values(scope));return module.exports;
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
    for(const fail of ['', 'world-chunks', 'hero-animations','tank-battle-atlas/texture','guard/frames/native/left.idle.1/texture','object-family-toolbag/texture','interface-record','local-preview','local-failure','optional-original']){
        const local=fail.startsWith('local-'), legacy=fail==='optional-original', revoked=[];
        const state={assets:[],filters:0,signPaths:[],chunkPaths:[],pendingChunk:undefined};class JsonAsset{}class Texture2D{}Texture2D.Filter={NEAREST:0};
        const cc={JsonAsset,Texture2D,resources:{load(key,type,cb){
            if(fail==='optional-original' && /(\/(music|sound)-fc-|^fc_combat\/audio\/)/.test(key)){cb(Error('Creator import pending'));return;}
            if(fail&&key.endsWith(fail)){cb(Error('load failure'));return;}
            if(key.startsWith('gameplay/interaction/'))state.signPaths.push(key);
            const json=key.endsWith('/region01')?{maps}:key===manifestPath?manifest:
                key.endsWith('/battle-data')?{sounds:{cannonImpact:'battle-cannon-impact-original'}}:
                key.endsWith('/monsters-animations')?{monsters:[{id:'r01_pipe_cannon',frames:[]}]}:{id:key};
            const asset={refs:0,json,addRef(){this.refs++;},decRef(){this.refs--;},setFilters(a,b){assert.equal(a,0);assert.equal(b,0);state.filters++;}};
            state.assets.push(asset);
            if (key.startsWith(manifestPath + '/')) {
                assert.equal(type, JsonAsset);
                state.chunkPaths.push(key);
                if (key.endsWith('/chunk_1_0')) { state.pendingChunk = () => cb(null,asset); return; }
            }
            cb(null,asset);
        }}};
        cc.assetManager={loadRemote(url,opts,cb){
            assert.equal(url,'blob:'+opts.ext.slice(1));
            assert.ok(opts.ext==='.wav' || opts.ext==='.ogg');
            if(fail==='local-failure') cb(Error('load failure'));
            else cc.resources.load('decoded'+opts.ext,null,cb);
        }};
        const binary=Buffer.from('abc').toString('base64');
        const scope=local ? {__MMW_LOCAL_CUES__:{'interface-bootA':binary,'music-fc-field':binary},URL:{
            createObjectURL(blob){assert.match(blob.type,/^audio\/(wav|ogg)$/);assert.equal(blob.size,3);return blob.type.replace('audio/','blob:');},
            revokeObjectURL(url){revoked.push(url);},
        }} : {};
        const {loadV1Resources}=load('infrastructure/cocos/V1Resources.ts',{'cc':cc,
            '../../presentation/shared/OpeningSequence':{OPENING_PLATES:9},
            '../../presentation/shared/VehicleSound':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/VehicleSound.ts'),
            '../../presentation/shared/FieldArt':{fieldSign:(_map,object)=>object}},scope);
        if(fail && fail!=='local-preview' && !legacy)await assert.rejects(loadV1Resources(),/load failure/);
        else{
            const resources=await loadV1Resources();
            assert.equal(resources.sounds.bootA.json.id,local?'decoded.wav':'gameplay/v1/interface-bootA');
            assert.equal(resources.sounds.cursor.json.id,legacy?'gameplay/v1/interface-cursor':'gameplay/v1/sound-fc-cursor');
            assert.equal(resources.music.field.json.id,local?'decoded.ogg':legacy?'gameplay/v1/music-field':'gameplay/v1/music-fc-field');
            assert.equal(resources.music.town?.json.id,legacy?undefined:'gameplay/v1/music-fc-town');
            assert.equal(resources.music.drive?.json.id,legacy?undefined:'gameplay/v1/music-fc-drive');
            if (!legacy) {
                const catalog = require('../../art/fc_combat/source/project-audio.json');
                for (const {resource} of catalog.files) {
                    const [,bank,key]=resource.match(/^(music|sound)-fc-(\w+)\.ogg$/);
                    const clip=(bank==='music'?resources.music:resources.sounds)[key];
                    const expected=local && resource==='music-fc-field.ogg' ? 'decoded.ogg' : 'gameplay/v1/'+resource.slice(0,-4);
                    assert.equal(clip?.json.id,expected,resource);
                }
            }
            assert.deepEqual(revoked,[]);
            assert.deepEqual(state.signPaths,imageKeys.map(key=>'gameplay/interaction/'+key+'/texture'));
            assert.equal(state.filters,46);
            assert.equal(state.assets.length,(legacy?85:112));
            assert.equal(resources.sounds.chest.json.id,'gameplay/v1/interface-chest');
            assert.equal(resources.sounds.groundImpact.json.id,legacy?'gameplay/v1/battle-cannon-impact-original':'fc_combat/audio/sfx-19');
            assert.equal(resources.sounds.guidance.json.id,'gameplay/v1/interface-guidance');
            assert.equal(resources.sounds.interceptHit.json.id,legacy?'gameplay/v1/battle-cannon-impact-original':'fc_combat/audio/sfx-20');
            assert.equal(resources.sounds.cannonImpact.json.id,'gameplay/v1/battle-cannon-impact-original');
            assert.equal(resources.music.opening.json.id,'gameplay/v1/music-opening');
            assert.equal(resources.narration.json.id,'gameplay/v1/voice-opening');
            for(let j=1;j<=9;j++) assert.equal(resources.textures['opening-'+j].refs,1);
            for (const role of ['guard','assistant','merchant']) for (const direction of ['up','down','left','right']) for (const i of [0,1]) {
                const clip = direction+'.idle.'+i;
                const texture = resources.textures[role+'.'+clip];
                const assetPath = 'characters/animation_delivery_v02/'+role+'/frames/native/'+clip;
                assert.equal(texture.json.id,assetPath+'/texture');
                const png = fs.readFileSync(path.join(__dirname,'../assets/resources',assetPath+'.png'));
                assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[32,32]);
            }
            const expected=['cursor','confirm','cancel','deny','board','leave','door','record','text','chest',
                'bootA','bootB','treadA','treadB','deflect','armor','hull','aim','spray','payout',
                'grit','beak','steam','oilJet','rocket','mortar','arc','cannonImpact','groundImpact','burstShot','rocketFire','launcher','beamFire','beamImpact','flameJet','discharge','heavyLaunch','bladeHit','boltHit','powderShot','interceptHit','guidance'];
            if(!legacy)for(const [key,n] of Object.entries({burstShot:'03',rocketFire:'05',launcher:'06',beamFire:'07',beamImpact:'08',
                bladeHit:'09',powderShot:'10',boltHit:'16',interceptHit:'20',flameJet:'11',groundImpact:'19',discharge:'22',heavyLaunch:'47'}))
                assert.equal(resources.sounds[key].json.id,'fc_combat/audio/sfx-'+n,key);
            if (!legacy) expected.push('item','shot','impact','enemy','victory');
            assert.deepEqual(Object.keys(resources.sounds).sort(),expected.sort());
            assert.equal(resources.monsters.monsters.find(m=>m.id==='r03_windlock_keeper').texture,'keeper');
            assert.equal(state.assets.find(a=>a.json.monsters).json.monsters.length,1);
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
        assert.deepEqual(revoked,fail==='local-preview' ? ['blob:wav','blob:ogg'] : local ? ['blob:wav'] : []);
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

function musicFixture(){
    const transitions=[];
    class AudioSource {
        static EventType={ENDED:'ended'};
        clip=null;
        play(){transitions.push(['play',this.clip,this.loop]);}
        stop(){if(this.clip)transitions.push(['stop',this.clip]);}
    }
    const { BattlePresenter }=load('presentation/cocos/BattlePresenter.ts',{
        cc:{_decorator:{ccclass:()=>Type=>Type},Component:class{},AudioSource},
        '../../simulation/systems/VehicleSystem':{},
        '../../simulation/systems/BattleRecoverySystem':{},
        '../../content/definitions/BattleDefinition':{},
        '../../content/definitions/ChapterItems':{},
        '../shared/BattleTargets':{},
        '../shared/BattlePlayback':{BattlePlayback:class {intro=0;setAnimations(){}}},
        '../shared/BattleLog':{BattleLogPacing:class {setSpeed(){}}},
        '../shared/BattleMenu':{BattleMenu:class{}},
        '../shared/BattleScene':{},
        './CreatorViewport':{},
    });
    const view=new BattlePresenter();
    let sources=0;
    let ended;
    view.node={addComponent(Type){sources++;return new Type();},
        on(event,callback,context){assert.equal(event,'ended');ended=callback.bind(context);}};
    return {view,transitions,get sources(){return sources;},end:source=>ended(source)};
}

test('the original title, town, home, field and battle cues share one restart-safe music source',()=>{
    const audio=musicFixture(),{view,transitions,end:ended}=audio;
    const mode={music:true,sound:false,animations:true,messageSpeed:18};
    view.setTitleMusic('title');
    view.setFieldMusicActive(false);
    view.setModePreferences({...mode,music:false});
    assert.deepEqual(transitions,[]);
    view.setModePreferences(mode);
    assert.deepEqual(transitions,[['play','title',true]]);
    view.setOpeningActive(true);
    assert.equal(view.music.clip,null);
    view.setOpeningActive(false);
    assert.equal(view.music.clip,'title');
    const mapId='r01_pine_room_tools';
    view.assets={content:{maps:{[mapId]:{parentTownId:'r01_pine'}}},music:{
        town:'town',home:'home',field:'field',drive:'drive',encounter:'encounter',battle:'battle',
    }};
    const driver={mode:'walk'};
    const snapshot={map:{mapId:'r01_town_room_father'},battle:null,ecs:{entities:[{components:{driver}}]}};
    view.frame={snapshot,scene:{instanceId:'scene'}};
    view.setFieldMusicActive(true);
    for(const id of [mapId,'r01_pine','r01_world']){
        snapshot.map.mapId=id;
        view.setModePreferences(mode);
    }
    driver.mode='drive';
    view.setModePreferences(mode);
    snapshot.battle={};
    view.playback.intro=2300;
    view.setModePreferences(mode);
    ended({clip:'encounter'});
    assert.equal(view.music.clip,'encounter');
    ended(view.music);
    assert.equal(view.music.clip,'battle');
    view.playback.intro=0;
    view.setModePreferences({...mode,sound:true});
    view.assets.sounds={victory:'victory'};
    snapshot.battle.outcome='victory';
    view.playBattleSound('victory');
    assert.equal(view.music.clip,'victory');
    snapshot.battle=null;
    view.setModePreferences({...mode,sound:true});
    assert.equal(view.music.clip,'victory');
    ended(view.music);
    assert.equal(view.music.clip,'drive');
    view.setModePreferences(mode);
    driver.mode='walk';
    view.setModePreferences(mode);
    view.setModePreferences({...mode,music:false});
    view.setModePreferences({...mode,music:false});
    assert.equal(audio.sources,1);
    assert.deepEqual(transitions,[
        ['play','title',true],['stop','title'],['play','title',true],['stop','title'],['play','home',true],['stop','home'],
        ['play','town',true],['stop','town'],['play','field',true],['stop','field'],
        ['play','drive',true],['stop','drive'],
        ['play','encounter',false],['stop','encounter'],['play','battle',true],['stop','battle'],
        ['play','victory',false],['stop','victory'],
        ['play','drive',true],['stop','drive'],['play','field',true],['stop','field'],
    ]);
});

test('the current settlement, including camps and late towns, determines the track after travel and combat',()=>{
    const {view,transitions,end}=musicFixture();
    const {maps}=require('../assets/resources/gameplay/v1/region01.json');
    const towns=Object.values(maps).filter(map=>map.spawns.transfer ||
        !map.parentTownId && map.objects.some(o=>o.id==='facility.r01.equipment'));
    const camps=Object.values(maps).filter(map=>map.campCode);
    assert.equal(towns.length,12);
    assert.equal(camps.length,5);
    const places=new Set([...towns,...camps].map(m=>m.id));
    const music={field:'foot',drive:'drive',home:'home',town:'town',battle:'battle',encounter:'alert'};
    view.assets={content:{maps},music,sounds:{victory:'won'}};
    const driver={mode:'walk'};
    const snapshot={map:{mapId:'r01_world'},battle:null,ecs:{entities:[{components:{driver}}]}};
    view.frame={snapshot,scene:{instanceId:'active'}};
    view.ensureMusicSource();
    view.setFieldMusicActive(true);
    const mode={music:true,sound:true,animations:true,messageSpeed:18};
    view.setModePreferences(mode);
    const visit=(mapId,expected)=>{
        snapshot.map.mapId=mapId;
        const count=transitions.length,previous=view.music.clip;
        view.syncMusic();view.syncMusic();
        assert.equal(view.music.clip,expected,mapId+' / '+driver.mode);
        assert.equal(transitions.length-count,previous===expected?0:2,mapId+' restarted');
    };
    for(const travel of ['drive','walk']){
        driver.mode=travel;
        for(const map of Object.values(maps)){
            const track=map.id==='r01_town_room_father'?'home':places.has(map.parentTownId??map.id)?'town'
                :travel==='walk'?'foot':'drive';
            visit(map.id,track);
        }
    }
    driver.mode='drive';
    visit('r07_port','town');
    snapshot.battle={};view.playback.intro=1500;
    visit('r07_port','alert');
    end(view.music);assert.equal(view.music.clip,'battle');
    view.playback.intro=0;snapshot.battle.outcome='victory';
    view.playBattleSound('victory');
    snapshot.battle=null;
    visit('r07_port','won');
    end(view.music);assert.equal(view.music.clip,'town');
    visit('r07_warehouse','drive');
    visit('r13_yard','drive');
    visit('r13_pass','town');
    music.town=undefined;
    visit('r13_pass','drive');
    driver.mode='walk';visit('r01_camp_south','foot');
});

test('all seven project music tracks and nine effects keep their source hashes and distinct Creator audio IDs',()=>{
    const {createHash}=require('node:crypto');
    const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
    const catalog=require('../../art/fc_combat/source/project-audio.json');
    const source=fs.readFileSync(path.join(__dirname,'../..',catalog.source));
    assert.equal(sha(source),catalog.sourceSha256);
    const uuids=new Set();
    for(const entry of catalog.files) {
        const file=path.join(__dirname,'../assets/resources/gameplay/v1',entry.resource);
        const bytes=fs.readFileSync(file);
        assert.equal(bytes.toString('ascii',0,4),'OggS',entry.resource);
        assert.equal(sha(bytes),entry.sha256,entry.resource);
        const meta=JSON.parse(fs.readFileSync(file+'.meta','utf8'));
        assert.equal(meta.importer,'audio-clip');
        assert.ok(meta.files.includes('.ogg') && meta.uuid && !uuids.has(meta.uuid),entry.resource);
        uuids.add(meta.uuid);
    }
    assert.equal(catalog.files.filter(f=>f.resource.startsWith('music-fc-')).length,7);
    assert.equal(catalog.files.filter(f=>f.resource.startsWith('sound-fc-')).length,9);
});
