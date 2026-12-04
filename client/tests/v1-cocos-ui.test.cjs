/* Host behavior contracts with an engine double; Creator runtime is verified separately. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { continuousPoint } = require('../.logic-build/simulation/Movement');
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
    class UITransform {
        setContentSize(w,h) { this.width=w; this.height=h; }
        hitTest(p) { return Math.abs(p.x-this.node.position.x)<=this.width/2 && Math.abs(p.y-this.node.position.y)<=this.height/2; }
    }
    class Label { static Overflow = { CLAMP: 2 }; isValid = true; string = ''; }
    class Camera {}
    class Sprite { static SizeMode = { CUSTOM: 1 }; }
    class AudioSource { played=[];playOneShot(clip){this.played.push(clip);}stop(){} }
    class Graphics { rect() {} fill() {} clear() {} }
    class SpriteFrame { isValid = true; destroy() { this.isValid = false; } }
    class Node {
        static EventType = { TOUCH_START:'start', TOUCH_MOVE:'move', TOUCH_END:'end', TOUCH_CANCEL:'cancel' };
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
        EditBox:class{static EventType={EDITING_RETURN:'editing-return'};},
        BlockInputEvents:class{}, Color:class{constructor(...values){this.values=values;}fromHEX(hex){this.hex=hex;return this;}}, Rect:class{},
        _decorator:{ccclass:()=>Type=>Type}, Layers:{Enum:{UI_2D:1,DEFAULT:2}}, director:{addPersistRootNode(){}},
        Input:{EventType:{KEY_DOWN:'down',KEY_UP:'up'}},Game:{EVENT_HIDE:'hide'},input,game,
        KeyCode:{ARROW_UP:1,KEY_W:2,ARROW_RIGHT:3,KEY_D:4,ARROW_DOWN:5,KEY_S:6,ARROW_LEFT:7,KEY_A:8,
            KEY_E:9,KEY_V:10,KEY_R:11,KEY_I:12,KEY_M:13,KEY_J:14,KEY_X:15,ENTER:16,ESCAPE:17,SPACE:18,F3:19,
            DIGIT_1:31,DIGIT_2:32,DIGIT_3:33,DIGIT_4:34,DIGIT_5:35,DIGIT_6:36},
        sys:{localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}},
    };
    return {cc,store};
}
function content(minSteps=1000) {
    const view={atlas:'world',originX:0,originY:0,width:12,height:12,firstGid:1,
        layers:['Ground','Roads','Structures'].map(name=>({name,data:Array(144).fill(name==='Ground'?1:0)}))};
    return { views:{r01_world:view},maps:{r01_world:{id:'r01_world',sceneKey:'World_R01',title:'测试地区',width:12,height:12,tileSize:32,contentVersion:'cocos.ui.test',
        walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,
        spawns:{from_factory:{x:1,y:1,facing:'south'},from_town:{x:1,y:1,facing:'south'}},portals:[],objects:[],safeZones:[],
        encounterRules:{minSteps,chance:1,graceSteps:6},encounterZones:[{id:'all',x:0,y:0,width:12,height:12,tableId:'encounter.r01.wilderness',backgroundKey:'bg',enabled:true}],
    }}};
}
function actor(app) { return app.snapshot.ecs.entities.find(e=>e.components.identity.persistentId===contracts.HERO).components; }
const settle = () => new Promise(resolve=>setImmediate(resolve));
async function bootstrapFixture() {
    const {cc,store}=engine(),context={application:null,collisionDebug:false},state={loadFailures:0,sceneFailures:0,binds:0};
    const assets={content:content(),dispose(){}};
    class Port { async prepare(){ if(state.sceneFailures-->0)throw Error('scene unavailable');return {instanceId:'test',async activate(){},dispose(){}}; } }
    class BattleView { bind(){state.binds++;} }
    const {GameBootstrap}=load('GameBootstrap.ts',{
        cc,'../../../load':{default:class{}},'../../application/GameApplication':{GameApplication},
        '../../application/FirstChapterSave':require('../.logic-build/application/FirstChapterSave'),
        '../../application/Navigation':require('../.logic-build/application/Navigation'),
        '../../infrastructure/cocos/AppContext':{AppContext:context},'../../infrastructure/cocos/CocosV1ScenePort':{CocosV1ScenePort:Port},
        '../../infrastructure/cocos/V1Resources':{async loadV1Resources(){if(state.loadFailures-->0)throw Error('resource unavailable');return assets;}},
        './BattlePresenter':{BattlePresenter:BattleView},'../../simulation/contracts/Contracts':contracts,
        './FieldPanel':load('FieldPanel.ts',{cc,'../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts'),
            '../shared/FieldArt':loadPresentation('presentation/shared/FieldArt.ts'),
            '../shared/RegionSurvey':loadPresentation('presentation/shared/RegionSurvey.ts')}),
        '../shared/FieldArt':loadPresentation('presentation/shared/FieldArt.ts'),
        '../shared/FieldCollisionDebug':loadPresentation('presentation/shared/FieldCollisionDebug.ts'),
        '../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts'),
        '../../simulation/ChapterServices':require('../.logic-build/simulation/ChapterServices'),
        '../../simulation/systems/VehicleSystem':require('../.logic-build/simulation/systems/VehicleSystem'),
        '../../simulation/systems/ChapterSystem':require('../.logic-build/simulation/systems/ChapterSystem'),
        '../shared/EncounterStatus':loadPresentation('presentation/shared/EncounterStatus.ts'),
        '../shared/MapLift':loadPresentation('presentation/shared/MapLift.ts'),
        '../shared/MapScale':loadPresentation('presentation/shared/MapScale.ts'),
    });
    const boot=new GameBootstrap();boot.node=new cc.Node('Canvas');boot.node.addComponent(cc.Camera);
    return {boot,cc,store,state,context,assets,async start(){boot.onLoad();await settle();}};
}
test('Cocos collision debug toggles by F3 and by the exploration control without advancing the world',async()=>{
    const f=await bootstrapFixture();await f.start();
    const sequence=f.context.application.snapshot.commandSequence;
    assert.equal(f.boot.collisionLegend.active,false);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.F3});
    f.cc.input.emit('up',{keyCode:f.cc.KeyCode.F3});
    assert.equal(f.context.collisionDebug,true);
    assert.equal(f.boot.collisionLegend.active,true);
    assert.match(f.boot.collisionFootprint.string,/2×2/);
    f.boot.collisionButton.node.emit('end');
    assert.equal(f.context.collisionDebug,false);
    assert.equal(f.boot.collisionLegend.active,false);
    assert.equal(f.context.application.snapshot.commandSequence,sequence);
    f.boot.onDestroy();
});
test('Cocos retries initial resource failure and touch holds stop on cancel/loading without stale movement',async()=>{
    const f=await bootstrapFixture();f.state.loadFailures=1;await f.start();
    assert.equal(f.context.application,null);assert.match(f.boot.status.string,/初始化失败/);
    await f.boot.retry();const app=f.context.application;assert.ok(app);
    assert.match(f.boot.status.string,/沿主路回锈河镇/);assert.doesNotMatch(f.boot.status.string,/正在加载|加载场景中/);
    assert.match(f.boot.status.string,/随机遇怪.*0\/1000/);
    const pad=f.boot.exploration.children.find(n=>n.name==='Moveeast');
    const pos=()=>continuousPoint(actor(app).position);
    pad.emit('start');f.boot.update(.07);assert.equal(pos().x,1);
    assert.equal(actor(app).position.facing,'east');pad.emit('end');
    f.boot.update(.09);assert.equal(pos().x,1,'a short press only faces east');
    pad.emit('start');f.boot.update(.07);f.boot.update(.07);
    const partial=pos().x;assert.ok(partial>1 && partial<1.5);
    assert.match(f.boot.status.string,/随机遇怪.*0\/1000/);
    pad.emit('cancel');f.boot.update(1);assert.equal(pos().x,partial);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.ARROW_RIGHT});assert.equal(pos().x,partial);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.KEY_E});assert.match(f.boot.status.string,/附近没有/);
    for(let i=0;i<4;i++)f.boot.update(.07);
    assert.ok(pos().x>2 && pos().x<2.25);
    assert.match(f.boot.status.string,/随机遇怪.*1\/1000/);
    const stopped=pos().x;
    f.cc.game.emit('hide');f.boot.update(1);assert.equal(pos().x,stopped);
    pad.emit('start');f.boot.loading=true;f.boot.update(1);f.boot.loading=false;f.boot.update(1);
    assert.equal(pos().x,stopped);f.boot.onDestroy();
});
test('Cocos saves and restores via application validation; malformed saves and failed scene loads retain current progress',async()=>{
    const f=await bootstrapFixture();
    f.store.set('mmw.cocos.v1', '{"schemaVersion":1}');
    f.store.set('mmw.cocos.v1.backup', '{"schemaVersion":1}');
    await f.start();
    assert.equal(f.store.has('mmw.cocos.v1'),false);
    assert.equal(f.store.has('mmw.cocos.v1.backup'),false);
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
test('a blocked turn aims at the counter and held keys do not confirm a dialogue or carry movement through it',async()=>{
    const f=await bootstrapFixture(),map=f.assets.content.maps.r01_world;
    for(const [id,x,y,label] of [['side',1,2,'路牌'],['hidden',2,2,'暗门'],['shop',2,1,'柜台']]) {
        map.objects.push({id,kind:'landmark',x,y,width:1,height:1,label,text:label+'的对话'});
    }
    map.concealedAreas=[{x:2,y:2,width:1,height:1,requiresFlag:'reveal'}];
    map.drive[map.width+3]=0;
    await f.start();
    const down=k=>f.cc.input.emit('down',{keyCode:f.cc.KeyCode[k]});
    const up=k=>f.cc.input.emit('up',{keyCode:f.cc.KeyCode[k]});
    const app=f.context.application;
    down('ARROW_RIGHT');
    f.boot.update(.1);
    assert.deepEqual(actor(app).position,{mapId:'r01_world',x:1,y:1,facing:'east'});
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.position.facing,'east');
    assert.equal(app.snapshot.map.movedDistance,0);assert.equal(app.snapshot.map.encounterDistance,0);
    assert.match(f.boot.status.string,/战车需要 2×2 格/);
    assert.match(f.boot.status.string,/E 调查 · 柜台（附近 2 处）/);
    down('KEY_E');down('KEY_E');
    const panel=f.boot.panel;
    const label=name=>panel.root.children.find(n=>n.name===name).getComponent(f.cc.Label).string;
    assert.equal(label('PanelTitle'),'调查附近');
    assert.match(label('FieldOption0'),/柜台/);assert.match(label('FieldOption1'),/路牌/);
    up('KEY_E');down('KEY_E');down('KEY_E');
    assert.equal(label('PanelTitle'),'柜台');assert.match(label('PanelBody'),/柜台的对话/);
    down('ENTER');assert.equal(panel.active,false);
    down('ARROW_RIGHT');
    const seq=app.snapshot.commandSequence;
    for(let i=0;i<8;i++) f.boot.update(.1);
    assert.equal(app.snapshot.commandSequence,seq);
    up('ARROW_RIGHT');down('ARROW_RIGHT');
    assert.equal(app.snapshot.commandSequence,seq+1);
    f.boot.onDestroy();
});
test('holding perpendicular directions follows terrain one cell at a time and respects gates and the full portal width',async()=>{
    for(const barrier of ['terrain','gate','portal']){
        const f=await bootstrapFixture(),map=f.assets.content.maps.r01_world;
        map.drive.fill(0,0,map.width);
        if(barrier==='gate')map.gates=[{x:3,y:0,width:1,height:1,requiresFlag:'open',text:'闸门正关闭。'}];
        if(barrier==='portal')map.portals=[{id:'door',x:4,y:0,trigger:{x:2,y:0,width:3,height:1},requiresFlag:'open',
            blockedText:'请先取得通行证。',returnSpawnId:'from_factory',targetSpawnId:'from_town',targetMapId:map.id}];
        await f.start();
        const app=f.context.application, cc=f.cc;
        const key=(kind,name)=>cc.input.emit(kind,{keyCode:cc.KeyCode[name]});
        const beat=()=>{for(let i=0;i<4;i++)f.boot.update(.07);};
        key('down','ARROW_RIGHT');key('down','KEY_D');
        assert.equal(actor(app).position.x,1,'two bindings still only face');
        beat();assert.equal(actor(app).position.x,2);
        key('down','ARROW_UP');
        assert.equal(actor(app).position.facing,'north');
        const steps=app.snapshot.map.movedDistance;
        beat();
        assert.equal(actor(app).position.x,barrier==='terrain'?3:2);
        assert.equal(actor(app).position.y,1);
        assert.equal(app.snapshot.map.movedDistance-steps,barrier==='terrain'?2:0);
        if(barrier!=='terrain')assert.match(f.boot.status.string,barrier==='gate'?/闸门正关闭/:/请先取得通行证/);
        key('up','ARROW_UP');key('up','KEY_D');beat();
        assert.equal(actor(app).position.x,barrier==='terrain'?5:3);
        f.boot.onDestroy();
    }
});
test('touch holds resume after a second finger lifts, drag across buttons, and share priority with the keyboard',async()=>{
    const f=await bootstrapFixture();await f.start();
    const app=f.context.application,pad=dir=>f.boot.exploration.children.find(n=>n.name==='Move'+dir);
    const finger=(id,point)=>({getID:()=>id,getLocation:()=>point,windowId:0});
    const key=(kind,name)=>f.cc.input.emit(kind,{keyCode:f.cc.KeyCode[name]});
    const beat=()=>{for(let i=0;i<4;i++)f.boot.update(.07);};
    const east=pad('east'),south=pad('south');
    east.emit('start',finger(4,east.position));south.emit('start',finger(6,south.position));
    south.emit('end',finger(6,south.position));beat();
    assert.deepEqual([actor(app).position.x,actor(app).position.y],[2,1]);
    key('down','ARROW_DOWN');beat();
    assert.deepEqual([actor(app).position.x,actor(app).position.y],[2,2]);
    key('up','ARROW_DOWN');east.emit('move',finger(4,south.position));beat();
    assert.deepEqual([actor(app).position.x,actor(app).position.y],[2,4]);
    east.emit('move',finger(4,{x:0,y:0}));beat();
    assert.deepEqual([actor(app).position.x,actor(app).position.y],[2,4]);
    east.emit('move',finger(4,east.position));east.emit('cancel',finger(4,east.position));beat();
    assert.deepEqual([actor(app).position.x,actor(app).position.y],[2,4]);
    f.boot.onDestroy();
});
test('equipment pages support keyboard and whole-row touches, preserve focus on back, and keep rename errors editable',async()=>{
    const f=await bootstrapFixture();await f.start();
    const panel=f.boot.panel, app=f.context.application;
    const key=(kind,name)=>f.cc.input.emit(kind,{keyCode:f.cc.KeyCode[name]});
    const tap=name=>{key('down',name);key('up',name);};
    const child=name=>panel.root.children.find(n=>n.name===name);
    const title=()=>child('PanelTitle').getComponent(f.cc.Label).string;
    const goToOption=text=>{
        for(let page=0;page<panel.pageCount;page++){
            const option=panel.options.findIndex(o=>o.label===text);
            if(option>=0)return option;
            tap('KEY_D');
        }
        throw Error('Missing option '+text);
    };
    tap('KEY_I');assert.equal(title(),'队伍整备');
    const seq=app.snapshot.commandSequence;
    assert.equal(panel.options[0].enabled,false);
    tap('ENTER');assert.equal(app.snapshot.commandSequence,seq);
    const rename=goToOption('为战车命名');
    child('FieldDetail'+rename).emit('end');assert.equal(panel.enteringName,true);
    const box=child('VehicleNameInput').getComponent(f.cc.EditBox);
    tap('KEY_E');tap('KEY_X');tap('DIGIT_1');assert.equal(panel.enteringName,true);
    box.string='';box.node.emit('editing-return');
    assert.equal(panel.enteringName,true);
    assert.match(child('RenameHint').getComponent(f.cc.Label).string,/1至8/);
    box.string='河岸';box.node.emit('editing-return');
    assert.equal(title(),'队伍整备');
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle.name,'河岸');
    const savedSeq=app.snapshot.commandSequence;
    box.node.emit('editing-return');assert.equal(app.snapshot.commandSequence,savedSeq);
    const bag=goToOption('查看背包'),page=panel.page,stale=child('FieldRow'+bag);
    tap('KEY_W');tap('KEY_S');
    stale.emit('end');assert.equal(title(),'随身背包');assert.match(child('PanelBody').getComponent(f.cc.Label).string,/×/);
    tap('ESCAPE');assert.equal(title(),'队伍整备');assert.equal(panel.focus,bag);assert.equal(panel.page,page);
    stale.emit('end');assert.equal(title(),'队伍整备','a destroyed row cannot reopen the bag');
    tap('ENTER');assert.equal(title(),'随身背包');tap('KEY_E');assert.equal(title(),'队伍整备');
    key('down','ARROW_LEFT');tap('KEY_X');key('down','ARROW_LEFT');
    for(let i=0;i<6;i++) f.boot.update(.1);
    assert.equal(app.snapshot.commandSequence,savedSeq);
    f.boot.onDestroy();
});
test('Cocos battle controls follow legal actions, show rewards, finish once and release subscriptions on rebind',async()=>{
    const {cc}=engine(),maps=content(1).maps;
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,123);await app.start();
    const {BattlePresenter}=load('BattlePresenter.ts',{
        '../../simulation/systems/VehicleSystem':require('../.logic-build/simulation/systems/VehicleSystem'),
        '../../content/definitions/ChapterItems':require('../.logic-build/content/definitions/ChapterItems'),
        cc,'../../infrastructure/cocos/V1Resources':{animationFrame:()=>({x:0,y:0,w:32,h:32})},
        '../../simulation/contracts/Contracts':contracts,'../../content/definitions/BattleDefinition':definitions,
        '../shared/BattlePlayback':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattlePlayback.ts'),
        '../shared/BattleLog':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleLog.ts'),
        '../shared/BattleMenu':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleMenu.ts'),
        '../shared/BattleScene':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleScene.ts'),
    });
    const presenter=new BattlePresenter();presenter.node=new cc.Node();
    const assets={sounds:{encounter:'original-encounter'},textures:{},
        hero:require('../assets/resources/gameplay/v1/hero-animations.json'),
        tank:require('../assets/resources/gameplay/v1/tank-animations.json'),
        monsters:{monsters:Object.values(definitions.enemies).map(e=>({id:e.spriteId,frames:Array(2).fill({rect:{x:0,y:0,width:32,height:32}})}))}};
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
