/* Host behavior contracts with an engine double; Creator runtime is verified separately. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const contracts = require('../.logic-build/simulation/contracts/Contracts');
const definitions = require('../.logic-build/content/definitions/BattleDefinition');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
function load(file, imports) {
    const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../assets/scripts/game/presentation/cocos', file), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, experimentalDecorators: true },
    }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', source)(name => {
        if (!(name in imports)) throw Error('Unexpected import: ' + name);
        return imports[name];
    }, module, module.exports);
    return module.exports;
}
function engine() {
    class Component { isValid = true; }
    class UITransform { setContentSize(w,h) { this.width=w; this.height=h; } }
    class Label { static Overflow = { CLAMP: 2 }; isValid = true; string = ''; }
    class Camera {}
    class Sprite { static SizeMode = { CUSTOM: 1 }; }
    class AudioSource { played=[];playOneShot(clip){this.played.push(clip);}stop(){} }
    class Graphics { rect() {} fill() {} clear() {} }
    class SpriteFrame { isValid = true; destroy() { this.isValid = false; } }
    class Node {
        static EventType = { TOUCH_START:'start', TOUCH_END:'end', TOUCH_CANCEL:'cancel' };
        constructor(name='') { this.name=name; this.children=[]; this.events=new Map(); this.components=new Map(); this.isValid=true; this.active=true; }
        addChild(node) { this.children.push(node); }
        setPosition(x,y) { this.position={x,y}; }
        addComponent(Type) { const c=new Type(); c.node=this; this.components.set(Type,c); return c; }
        getComponent(Type) { return this.components.get(Type) || null; }
        getComponentInChildren(Type) { return this.getComponent(Type) || this.children.map(n=>n.getComponentInChildren(Type)).find(Boolean); }
        on(event,fn,target) { const list=this.events.get(event)||[]; list.push([fn,target]); this.events.set(event,list); }
        off(event,fn,target) { this.events.set(event,(this.events.get(event)||[]).filter(x=>x[0]!==fn||x[1]!==target)); }
        emit(event,value) { for(const [fn,target] of this.events.get(event)||[])fn.call(target,value); }
        destroy() { this.isValid=false; this.active=false; }
    }
    const input=new Node(),game=new Node(),store=new Map();
    const cc={ Component,Node,Camera,Label,UITransform,Sprite,Graphics,SpriteFrame,AudioSource,
        BlockInputEvents:class{}, Color:class{constructor(...values){this.values=values;}}, Rect:class{},
        _decorator:{ccclass:()=>Type=>Type}, Layers:{Enum:{UI_2D:1,DEFAULT:2}}, director:{addPersistRootNode(){}},
        Input:{EventType:{KEY_DOWN:'down',KEY_UP:'up'}},Game:{EVENT_HIDE:'hide'},input,game,
        KeyCode:{ARROW_UP:1,KEY_W:2,ARROW_RIGHT:3,KEY_D:4,ARROW_DOWN:5,KEY_S:6,ARROW_LEFT:7,KEY_A:8,KEY_E:9,KEY_V:10,KEY_R:11},
        sys:{localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}},
    };
    return {cc,store};
}
function content(minSteps=1000) {
    return { maps:{r01_world:{id:'r01_world',sceneKey:'World_R01',title:'测试地区',width:12,height:12,tileSize:32,contentVersion:'cocos.ui.test',
        walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,
        spawns:{from_factory:{x:1,y:1,facing:'south'},from_town:{x:1,y:1,facing:'south'}},portals:[],objects:[],safeZones:[],
        encounterRules:{minSteps,chance:1,graceSteps:6},encounterZones:[{id:'all',x:0,y:0,width:12,height:12,tableId:'encounter.r01.wilderness',backgroundKey:'bg',enabled:true}],
    }}};
}
function actor(app) { return app.snapshot.ecs.entities.find(e=>e.components.identity.persistentId===contracts.HERO).components; }
const settle = () => new Promise(resolve=>setImmediate(resolve));
async function bootstrapFixture() {
    const {cc,store}=engine(),context={application:null},state={loadFailures:0,sceneFailures:0,binds:0};
    const assets={content:content(),dispose(){}};
    class Port { async prepare(){ if(state.sceneFailures-->0)throw Error('scene unavailable');return {instanceId:'test',async activate(){},dispose(){}}; } }
    class BattleView { bind(){state.binds++;} }
    const {GameBootstrap}=load('GameBootstrap.ts',{
        cc,'../../../load':{default:class{}},'../../application/GameApplication':{GameApplication},
        '../../infrastructure/cocos/AppContext':{AppContext:context},'../../infrastructure/cocos/CocosV1ScenePort':{CocosV1ScenePort:Port},
        '../../infrastructure/cocos/V1Resources':{async loadV1Resources(){if(state.loadFailures-->0)throw Error('resource unavailable');return assets;}},
        './BattlePresenter':{BattlePresenter:BattleView},'../../simulation/contracts/Contracts':contracts,
        './FieldPanel':load('FieldPanel.ts',{cc,'../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts')}),
        '../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts'),
        '../../simulation/ChapterServices':require('../.logic-build/simulation/ChapterServices'),
        '../../simulation/systems/VehicleSystem':require('../.logic-build/simulation/systems/VehicleSystem'),
        '../../simulation/systems/ChapterSystem':require('../.logic-build/simulation/systems/ChapterSystem'),
        '../shared/EncounterStatus':loadPresentation('presentation/shared/EncounterStatus.ts'),
        '../shared/MapScale':loadPresentation('presentation/shared/MapScale.ts'),
    });
    const boot=new GameBootstrap();boot.node=new cc.Node('Canvas');boot.node.addComponent(cc.Camera);
    return {boot,cc,store,state,context,assets,async start(){boot.onLoad();await settle();}};
}
test('Cocos retries initial resource failure and touch holds stop on cancel/loading without stale movement',async()=>{
    const f=await bootstrapFixture();f.state.loadFailures=1;await f.start();
    assert.equal(f.context.application,null);assert.match(f.boot.status.string,/初始化失败/);
    await f.boot.retry();const app=f.context.application;assert.ok(app);
    assert.match(f.boot.status.string,/沿主路回锈河镇/);assert.doesNotMatch(f.boot.status.string,/正在加载|加载场景中/);
    assert.match(f.boot.status.string,/随机遇怪.*0\/1000/);
    const pad=f.boot.exploration.children.find(n=>n.name==='Moveeast');
    pad.emit('start');assert.equal(actor(app).position.x,2);
    assert.match(f.boot.status.string,/随机遇怪.*1\/1000/);
    for(let i=0;i<3;i++)f.boot.update(.07);assert.equal(actor(app).position.x,2,'holding for 210ms must not repeat the move');
    f.boot.update(.07);assert.equal(actor(app).position.x,3);
    pad.emit('cancel');f.boot.update(1);assert.equal(actor(app).position.x,3);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.ARROW_RIGHT});assert.equal(actor(app).position.x,4);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.KEY_E});assert.match(f.boot.status.string,/附近没有/);
    for(let i=0;i<3;i++)f.boot.update(.07);assert.equal(actor(app).position.x,4);
    f.boot.update(.07);assert.equal(actor(app).position.x,5);
    f.cc.game.emit('hide');f.boot.update(1);assert.equal(actor(app).position.x,5);
    pad.emit('start');f.boot.loading=true;f.boot.update(1);f.boot.loading=false;f.boot.update(1);
    assert.equal(actor(app).position.x,6);f.boot.onDestroy();
});
test('Cocos saves and restores via application validation; malformed saves and failed scene loads retain current progress',async()=>{
    const f=await bootstrapFixture();await f.start();
    f.boot.save();f.context.application.send({type:'Move',direction:'east'});f.boot.save();
    assert.equal(JSON.parse(f.store.get('mmw.cocos.v1.backup')).ecs.entities[0].components.position.x,1);
    const previous=f.context.application;previous.send({type:'Move',direction:'east'});
    await f.boot.load(false);assert.notEqual(f.context.application,previous);assert.equal(previous.listenerCount,0);
    assert.equal(actor(f.context.application).position.x,2);assert.equal(f.state.binds,2);
    const current=f.context.application;f.store.set('mmw.cocos.v1','{"invalid":true}');
    await f.boot.load(false);assert.equal(f.context.application,current);assert.match(f.boot.status.string,/读取失败，当前进度已保留/);
    f.state.sceneFailures=1;await f.boot.load(true);assert.equal(f.context.application,current);assert.equal(actor(current).position.x,2);
    assert.equal(current.scenes.blocked,false);assert.match(f.boot.status.string,/读取失败，当前进度已保留/);
    await f.boot.load(true);assert.equal(actor(f.context.application).position.x,1);
    f.boot.onDestroy();
});
test('Cocos battle controls follow legal actions, show rewards, finish once and release subscriptions on rebind',async()=>{
    const {cc}=engine(),maps=content(1).maps;
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,123);await app.start();
    const {BattlePresenter}=load('BattlePresenter.ts',{
        '../../simulation/systems/VehicleSystem':require('../.logic-build/simulation/systems/VehicleSystem'),
        cc,'../../infrastructure/cocos/V1Resources':{animationFrame:()=>({x:0,y:0,w:32,h:32})},
        '../../simulation/contracts/Contracts':contracts,'../../content/definitions/BattleDefinition':definitions,
        '../shared/BattlePlayback':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattlePlayback.ts'),
        '../shared/BattleLog':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleLog.ts'),
        '../shared/BattleMenu':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleMenu.ts'),
        '../shared/BattleScene':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleScene.ts'),
    });
    const presenter=new BattlePresenter();presenter.node=new cc.Node();
    const assets={sounds:{encounter:'original-encounter'},textures:{},hero:{},tank:{},monsters:{monsters:Object.values(definitions.enemies).map(e=>({id:e.spriteId,frames:Array(2).fill({rect:{x:0,y:0,width:32,height:32}})}))}};
    presenter.bind(app,assets);assert.equal(presenter.root.active,false);
    assert.equal(presenter.log.horizontalAlign,0);assert.equal(presenter.status.horizontalAlign,0);
    for(const name of ['CommandHeading','InformationHeading'])assert.ok(presenter.root.children.some(n=>n.name===name));
    assert.ok(!presenter.root.children.some(n=>n.name==='PartyHeading'));
    app.send({type:'Move',direction:'east'});assert.ok(app.snapshot.battle);assert.equal(presenter.root.active,true);
    assert.equal(presenter.playback.encounterActive,true);assert.ok(presenter.root.children.every(n=>!n.active));
    presenter.update(.1);presenter.update(.1);presenter.update(.1);presenter.update(.1);presenter.update(.1);
    assert.equal(presenter.playback.encounterActive,false);assert.equal(presenter.stage.active,true);assert.equal(presenter.playback.busy,true);
    assert.deepEqual(presenter.audio.played,['original-encounter']);
    const animate=()=>{for(let i=0;i<200&&presenter.playback.busy;i++)presenter.update(.1);assert.equal(presenter.playback.busy,false);};
    animate();
    assert.match(presenter.status.string,/主角 HP 80\/80.*归途 SP/);
    assert.equal(presenter.log.string,'');
    assert.ok(presenter.texts.every(label=>!label.node.active),'battle actors must have no nameplates, bars or floating text');
    const click=label=>{const n=presenter.controls.find(n=>n.name===label&&n.active);assert.ok(n,label);n.emit('end');return n;};
    const before=app.snapshot.commandSequence;click('道具');click('应急包');assert.equal(app.snapshot.commandSequence,before);click('返回');
    click('乘降');click('返回');assert.equal(app.snapshot.commandSequence,before);
    click('乘降');click('下车');assert.equal(actor(app).driver.mode,'walk');animate();assert.match(presenter.status.string,/徒步中/);
    click('攻击');assert.ok(!presenter.controls.some(n=>n.name==='主炮'&&n.active));assert.equal(presenter.menu.page,'weapons');click('返回');
    click('乘降');click('上车');animate();assert.equal(actor(app).driver.mode,'drive');assert.match(presenter.status.string,/归途 SP/);
    const boarded=app.snapshot.commandSequence;
    click('攻击');assert.deepEqual(presenter.controls.filter(n=>n.active).map(n=>n.name),['主炮','副炮','S-E','返回']);click('返回');
    click('攻击');click('主炮');assert.equal(app.snapshot.commandSequence,boarded);assert.equal(presenter.menu.page,'targets');
    assert.ok(presenter.targets.some(n=>n.active));click('返回');click('返回');assert.equal(presenter.menu.page,'commands');
    for(let i=0;i<30&&app.snapshot.battle.phase==='command';i++){
        if(actor(app).driver.mode==='drive'&&app.snapshot.ecs.entities[1].components.vehicle.ammo<=0){click('乘降');click('下车');animate();continue;}
        click('攻击');click(actor(app).driver.mode==='drive'?'主炮':'个人武器');
        const target=presenter.controls.find(n=>n.active&&/×\d+$/.test(n.name));assert.ok(target);
        assert.doesNotMatch(target.name,/目标\s*\d/);assert.equal(target.getComponent(cc.UITransform).width,288);
        const control=click(target.name);
        const sequence=app.snapshot.commandSequence;control.emit('end');assert.equal(app.snapshot.commandSequence,sequence,'double input during animation must not take another turn');
        animate();
    }
    assert.equal(app.snapshot.battle.outcome,'victory');assert.match(presenter.log.string,/获得 .*G、.*经验/);
    const won=app.snapshot,position=actor(app).position,money=won.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
    for(let i=0;i<27;i++)presenter.update(.1);
    assert.ok(app.snapshot.battle,'settlement must remain readable before returning');
    for(let i=0;i<2;i++)presenter.update(.1);
    assert.equal(app.snapshot.battle,null);assert.equal(presenter.root.active,false);
    assert.deepEqual(actor(app).position,position);assert.equal(app.snapshot.map.safeDistance,6);
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.money,money);
    const after=app.snapshot.commandSequence;presenter.finish.emit('end');assert.equal(app.snapshot.commandSequence,after);
    const oldRoot=presenter.root,frames=[...presenter.frames.values()],next=new GameApplication(maps,port,123);await next.start();
    presenter.bind(next,assets);assert.equal(app.listenerCount,0);assert.equal(oldRoot.isValid,false);assert.ok(frames.every(f=>!f.isValid));
    presenter.onDestroy();assert.equal(next.listenerCount,0);app.dispose();next.dispose();
});
