const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { pendingScripts, previewFiles, stage } = require('../tools/creator-browser-preview.cjs');

const template = '<body><%- include(cocosTemplate, {}) %></body>';
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmw-browser-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    return dir;
}

test('browser preview selects pending game scripts without changing Creator files',async t=>{
    const dir = fixture(t), source = path.join(dir,'assets/scripts/game');
    const cache = path.join(dir,'temp/programming/packer-driver/targets/preview');
    const component = path.join(source,'presentation/cocos/GameBootstrap.ts');
    const shared = path.join(source,'existing.ts');
    fs.mkdirSync(path.dirname(component),{recursive:true});
    fs.mkdirSync(path.join(cache,'chunks/aa'),{recursive:true});
    fs.writeFileSync(shared,'export const value = 1;');
    fs.writeFileSync(path.join(source,'added.ts'),'export const next = 2;');
    fs.writeFileSync(component,"import { Component } from 'cc'; import { next } from '../../added'; import { value } from '../../existing'; export class Boot extends Component { n=next+value; }");
    const cached = 'engine._RF.push({}, "game-id", "GameBootstrap", undefined);';
    fs.writeFileSync(path.join(cache,'chunks/aa/aa.js'),cached);
    const imports = {}, modules = {};
    for (const [file,key,time] of [[component,'aa',0],[shared,'bb',fs.statSync(shared).mtimeMs]]) {
        const url = pathToFileURL(file).href;
        imports[url] = './chunks/aa/'+key+'.js';
        modules[url] = {mTimestamp:{mtime:time}};
    }
    fs.writeFileSync(path.join(cache,'import-map.json'),JSON.stringify({imports}));
    fs.writeFileSync(path.join(cache,'main-record.json'),JSON.stringify({modules}));
    const pending = pendingScripts(dir);
    assert.equal(pending.length,2);
    const added = pending.find(m=>!m.rf);
    const generated = previewFiles(template,pending);
    const origin = 'http://127.0.0.1:7457';
    const location = new URL(origin+'/?mmw=local');
    const original = url=>'creator:'+url;
    const System = {instantiate:original};
    vm.runInNewContext(generated['mmw-local-game.js'],{location,System,URLSearchParams});
    assert.equal(System.instantiate('cc/env'),'creator:cc/env');
    const [deps,define] = await System.instantiate(origin+'/scripting/x/chunks/aa/aa.js');
    assert.deepEqual([...deps],['cc',origin+added.url,origin+'/scripting/x/chunks/aa/bb.js']);
    const seen = [], exports = {};
    const instance = define((id,value)=>{exports[id]=value;},{id:'test'});
    instance.setters[0]({cclegacy:{_RF:{push:(_,id,name)=>seen.push(id,name),pop:()=>seen.push('pop')}},Component:class{}});
    instance.setters[1]({next:2});instance.setters[2]({value:1});
    instance.execute();
    assert.deepEqual(seen,['game-id','GameBootstrap','pop']);
    assert.equal(new exports.Boot().n,3);
    await System.instantiate(origin+added.url);
    assert.equal(System.instantiate,original);
    assert.equal(fs.readFileSync(path.join(cache,'chunks/aa/aa.js'),'utf8'),cached);
    const renderer=path.join(source,'film.ts');
    fs.writeFileSync(renderer,"import { Node } from 'cc'; export class SceneFilm { node=new Node(); }");
    assert.equal(pendingScripts(dir).find(m=>m.deps.includes('cc') && !m.rf).rf,null);
    for(const declaration of ['class Film extends Base {}',"@_decorator.ccclass('Film') class Film {}"]){
        fs.writeFileSync(renderer,"import { Component as Base, _decorator } from 'cc'; "+declaration);
        assert.throws(()=>pendingScripts(dir),/Import the new Creator component/);
    }
});

test('pending audio and stale maps are scoped to the local resource loader until Creator imports them',async t=>{
    const dir = fixture(t), source = path.join(dir,'assets/scripts/game');
    const cache = path.join(dir,'temp/programming/packer-driver/targets/preview');
    const base = path.join(dir,'assets/resources/gameplay/v1');
    const write = (file,value) => {
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(file,typeof value === 'string' ? value : JSON.stringify(value));
    };
    const imports = {}, modules = {};
    for (const [name,key] of [['presentation/cocos/GameBootstrap','aa'],['infrastructure/cocos/V1Resources','bb']]) {
        const file = path.join(source,name+'.ts'), url = pathToFileURL(file).href;
        write(file,'export const values = __MMW_LOCAL_MAPS__; export const cues = __MMW_LOCAL_CUES__; export const plates = __MMW_LOCAL_PLATES__;');
        imports[url] = './chunks/aa/'+key+'.js';
        modules[url] = {mTimestamp:{mtime:fs.statSync(file).mtimeMs}};
        write(path.join(cache,imports[url]),'');
    }
    write(path.join(cache,'import-map.json'),{imports});
    write(path.join(cache,'main-record.json'),{modules});
    const cue=path.join(base,'interface-bootA.wav'), uuid='ab456789-0000-0000-0000-000000000001';
    const wav='RIFFxxxxWAVEdata';
    write(cue,wav);write(cue+'.meta',{uuid,importer:'audio-clip'});
    const music=path.join(base,'music-fc-town.ogg'), musicUuid='ab456789-0000-0000-0000-000000000002';
    const ogg='OggSxxxxdata';
    write(music,ogg);write(music+'.meta',{uuid:musicUuid,importer:'audio-clip'});
    write(path.join(base,'music.wav'),'ignored');
    const pngFile=path.join(base,'opening-1.png'), plateUuid='ab456789-0000-0000-0000-000000000003';
    const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
    fs.writeFileSync(pngFile,png);
    write(pngFile+'.meta',{uuid:plateUuid,importer:'image'});
    const tankImages={'tank-battle-atlas':'ab456789-0000-0000-0000-000000000004',
        'vehicle-map/03-fieldhaven':'ab456789-0000-0000-0000-000000000005',
        'vehicle-map/00-guns':'ab456789-0000-0000-0000-000000000006',
        'vehicle-map/00-aux':'ab456789-0000-0000-0000-000000000007',
        'vehicle-map/00-brakes':'ab456789-0000-0000-0000-000000000008',
        'vehicle-map/02-fittings':'ab456789-0000-0000-0000-000000000009'};
    for (const [key,uuid] of Object.entries(tankImages)) {
        const file=path.join(base,key+'.png');
        write(file+'.meta',{uuid,importer:'image'});
        fs.writeFileSync(file,png);
    }
    const chunk = 'world-chunks/chunk_0_1', manifest = {chunks:{'0,1':chunk}};
    const sources = {region01:{name:'新站位 "西"'}, 'world-chunks':manifest, [chunk]:{x:30,y:34},'tank-animations':{v:2}};
    const library = {};
    let index = 0;
    for (const [name,json] of Object.entries(sources)) {
        const uuid = 'ac456789-0000-0000-0000-00000000000'+index++;
        const file = path.join(base,name+'.json');
        write(file,json);
        write(file+'.meta',{uuid});
        library[name] = path.join(dir,'library/ac',uuid+'.json');
        write(library[name],{json:name === 'world-chunks' ? manifest : {old:true}});
    }
    const pending = pendingScripts(dir);
    assert.equal(pending.length,1);
    assert.equal(pending[0].url,'/scripting/x/chunks/aa/bb.js');
    const context = {location:new URL('http://localhost:7457/?mmw=local'),System:{},URLSearchParams};
    vm.runInNewContext(previewFiles(template,pending)['mmw-local-game.js'],context);
    const [,define] = await context.System.instantiate(context.location.origin+pending[0].url);
    const published = {};
    define((name,value)=>{published[name]=value;},{}).execute();
    assert.deepEqual(JSON.parse(JSON.stringify(published.values)),{region01:sources.region01,[chunk]:sources[chunk],'tank-animations':{v:2}});
    assert.equal(context.__MMW_LOCAL_MAPS__,undefined);
    assert.equal(context.__MMW_LOCAL_CUES__,undefined);
    assert.equal(context.__MMW_LOCAL_PLATES__,undefined);
    assert.deepEqual({...published.plates},{'opening-1':png.toString('base64'),
        'tank-battle-atlas':png.toString('base64'),'vehicle-map.03-fieldhaven':png.toString('base64'),
        'vehicle-map.00-guns':png.toString('base64'),'vehicle-map.00-aux':png.toString('base64')});
    assert.deepEqual({...published.cues},{
        'interface-bootA':Buffer.from(wav).toString('base64'),
        'music-fc-town':Buffer.from(ogg).toString('base64'),
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(library[chunk])),{json:{old:true}});
    for (const [name,json] of Object.entries(sources)) write(library[name],{json});
    assert.equal(pendingScripts(dir).length,1);
    write(cue,'invalid');assert.throws(()=>pendingScripts(dir),/short WAV/);
    write(cue,wav);write(path.join(dir,'library/ab',uuid+'.wav'),wav);
    write(music,'invalid');assert.throws(()=>pendingScripts(dir),/Ogg game clip/);
    write(music,ogg);write(path.join(dir,'library/ab',musicUuid+'.ogg'),ogg);
    write(pngFile,'invalid');
    assert.throws(()=>pendingScripts(dir),/PNG plate/);
    fs.writeFileSync(pngFile,png);
    fs.writeFileSync(path.join(dir,'library/ab',plateUuid+'.png'),png);
    for (const uuid of Object.values(tankImages)) fs.writeFileSync(path.join(dir,'library/ab',uuid+'.png'),png);
    assert.equal(pendingScripts(dir).length,0);
    write(path.join(base,'world-chunks.json'),{chunks:{'0,1':'../other'}});
    assert.throws(()=>pendingScripts(dir),/Unexpected map resource/);
});

test('only an opted-in loopback browser loads the matching script, with a content-specific URL',()=>{
    const generated = previewFiles(template,[]);
    const boot = generated['index.ejs'].match(/<script>([\s\S]+)<\/script>/)[1];
    const loaded = [];
    for (const url of ['http://127.0.0.1:7457/','http://example.test/?mmw=local','http://localhost:7457/?mmw=local']) {
        const document = {head:{appendChild:element=>loaded.push(element)},createElement:()=>({})};
        vm.runInNewContext(boot,{URLSearchParams,location:new URL(url),document});
    }
    assert.equal(loaded.length,1);
    const digest = createHash('sha256').update(generated['mmw-local-game.js']).digest();
    assert.equal(loaded[0].integrity,'sha256-'+digest.toString('base64'));
    assert.equal(loaded[0].src,'./mmw-local-game.js?v='+digest.toString('hex').slice(0,12));
});

test('local preview fits the selected device into the area below the toolbar without changing the preset',()=>{
    const bundle=previewFiles(template,[])['mmw-local-game.js'];
    const area={clientWidth:1110,clientHeight:1219};
    const style={width:'1280px',height:'720px',maxWidth:'',maxHeight:''};
    const frame={parentElement:area,style};
    const listeners={};
    class MutationObserver {
        constructor(callback){listeners.device=callback;}
        observe(target){assert.equal(target,frame);}
    }
    const context={window:{addEventListener:(event,callback)=>listeners[event]=callback},
        document:{getElementById:id=>id==='GameDiv'?frame:null},
        URLSearchParams,MutationObserver,System:{},location:new URL('http://localhost:7457/')};
    vm.runInNewContext(bundle,context);
    assert.deepEqual(listeners,{});
    context.location.search='?mmw=local';
    vm.runInNewContext(bundle,context);
    const limits=()=>[style.maxWidth,style.maxHeight];
    assert.deepEqual(limits(),['1110px','624px']);
    Object.assign(area,{clientWidth:1280,clientHeight:670});listeners.resize();
    assert.deepEqual(limits(),['1191px','670px']);
    assert.equal(style.width,'1280px');assert.equal(style.height,'720px');
    Object.assign(style,{width:'390px',height:'844px'});listeners.device();
    assert.deepEqual(limits(),['310px','670px']);
    area.clientHeight=900;listeners.resize();
    assert.deepEqual(limits(),['','']);
    Object.assign(style,{width:'844px',height:'390px'});listeners.device();
    assert.deepEqual(limits(),['','']);
    assert.equal(style.transform,undefined);
});

test('staging and cleanup preserve custom templates, later edits and other files',t=>{
    const dir=fixture(t), file=path.join(dir,'index.ejs'), other=path.join(dir,'custom.css');
    const generated=previewFiles(template,[]);
    fs.writeFileSync(file,'custom');
    assert.throws(()=>stage(dir,generated),/Keeping an existing/);
    assert.equal(fs.readFileSync(file,'utf8'),'custom');
    fs.unlinkSync(file);
    fs.writeFileSync(other,'keep');
    stage(dir,generated);
    stage(dir,generated);
    fs.appendFileSync(file,'edited');
    assert.throws(()=>stage(dir,null),/Keeping an existing/);
    assert.equal(fs.readFileSync(file,'utf8'),generated['index.ejs']+'edited');
    fs.writeFileSync(file,generated['index.ejs']);
    stage(dir,null);
    assert.deepEqual(fs.readdirSync(dir),['custom.css']);
});
