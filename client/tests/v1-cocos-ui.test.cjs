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
        setAnchorPoint(x,y) { this.anchorPoint={x,y}; }
        get contentSize() { return {width:this.width,height:this.height}; }
        hitTest(p) { return Math.abs(p.x-this.node.position.x)<=this.width/2 && Math.abs(p.y-this.node.position.y)<=this.height/2; }
    }
    class Label { static Overflow = { CLAMP: 2, SHRINK: 3, RESIZE_HEIGHT: 4 }; isValid = true; string = ''; }
    class Camera {}
    class Sprite { static SizeMode = { CUSTOM: 1 }; }
    class AudioSource {
        clip=null;
        played=[];
        transitions=[];
        playOneShot(clip) { this.played.push(clip); }
        play() { this.transitions.push(['play',this.clip]); }
        stop() { if (this.clip) this.transitions.push(['stop',this.clip]); }
    }
    class Graphics { rect() {} fill() {} clear() {} }
    class SpriteFrame { isValid = true; destroy() { this.isValid = false; } }
    class Node {
        static EventType = { TOUCH_START:'start', TOUCH_MOVE:'move', TOUCH_END:'end', TOUCH_CANCEL:'cancel', MOUSE_WHEEL:'wheel' };
        constructor(name='') { this.name=name; this.children=[]; this.events=new Map(); this.components=new Map(); this.isValid=true; this.active=true; }
        addChild(node) { this.children.push(node); }
        setPosition(x,y) { this.position={x,y}; }
        setScale(x,y,z) { this.scale={x,y,z}; }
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
        EditBox:class{static EventType={EDITING_RETURN:'editing-return',TEXT_CHANGED:'text-changed'};static InputMode={SINGLE_LINE:6};static KeyboardReturnType={DONE:1};},
        BlockInputEvents:class{}, Color:class{constructor(...values){this.values=values;}fromHEX(hex){this.hex=hex;return this;}}, Rect:class{},
        _decorator:{ccclass:()=>Type=>Type}, Layers:{Enum:{UI_2D:1,DEFAULT:2}}, director:{addPersistRootNode(){}},
        screen:{windowSize:{width:1280,height:720},devicePixelRatio:1}, view:{setDesignResolutionSize(){}}, ResolutionPolicy:{SHOW_ALL:2},
        Input:{EventType:{KEY_DOWN:'down',KEY_UP:'up'}},Game:{EVENT_HIDE:'hide'},input,game,
        KeyCode:{ARROW_UP:1,KEY_W:2,ARROW_RIGHT:3,KEY_D:4,ARROW_DOWN:5,KEY_S:6,ARROW_LEFT:7,KEY_A:8,
            KEY_E:9,KEY_V:10,KEY_R:11,KEY_I:12,KEY_M:13,KEY_J:14,KEY_X:15,ENTER:16,ESCAPE:17,SPACE:18,F3:19,KEY_Q:20,KEY_T:21,
            DIGIT_1:31,DIGIT_2:32,DIGIT_3:33,DIGIT_4:34,DIGIT_5:35,DIGIT_6:36,DIGIT_7:37,DIGIT_8:38,DIGIT_9:39},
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
async function bootstrapFixture(preferences) {
    const {cc,store}=engine(),context={application:null,collisionDebug:false},state={loadFailures:0,sceneFailures:0,binds:0};
    if (preferences) store.set('mmw.cocos.preferences',JSON.stringify(preferences));
    const assets={content:content(),dispose(){}};
    const viewport=load('CreatorViewport.ts',{cc});
    class Port { async prepare(){ if(state.sceneFailures-->0)throw Error('scene unavailable');return {instanceId:'test',async activate(){},dispose(){}}; } }
    class BattleView { bind(){state.binds++;} setModePreferences(settings){state.audio=settings;} }
    const {GameBootstrap}=load('GameBootstrap.ts',{
        cc,'../../../load':{default:class{}},'../../application/GameApplication':{GameApplication},
        '../../application/FirstChapterSave':require('../.logic-build/application/FirstChapterSave'),
        '../../application/Navigation':require('../.logic-build/application/Navigation'),
        '../../infrastructure/cocos/AppContext':{AppContext:context},'../../infrastructure/cocos/CocosV1ScenePort':{CocosV1ScenePort:Port},
        '../../infrastructure/cocos/V1Resources':{async loadV1Resources(){if(state.loadFailures-->0)throw Error('resource unavailable');return assets;}},
        './BattlePresenter':{BattlePresenter:BattleView},'./CreatorViewport':viewport,'../../simulation/contracts/Contracts':contracts,
        'cc/env':{PREVIEW:false},
        '../../simulation/ecs/World':require('../.logic-build/simulation/ecs/World'),
        '../../simulation/ecs/EntityQueries':require('../.logic-build/simulation/ecs/EntityQueries'),
        './FieldRoute':loadPresentation('presentation/cocos/FieldRoute.ts'),
        './FieldPanel':load('FieldPanel.ts',{cc,'../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts'),
            '../shared/FieldArt':loadPresentation('presentation/shared/FieldArt.ts'),
            '../shared/RegionSurvey':loadPresentation('presentation/shared/RegionSurvey.ts')}),
        '../shared/CounterMenu':loadPresentation('presentation/shared/CounterMenu.ts'),
        '../shared/FieldArt':loadPresentation('presentation/shared/FieldArt.ts'),
        '../shared/FieldCollisionDebug':loadPresentation('presentation/shared/FieldCollisionDebug.ts'),
        '../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts'),
        '../../simulation/ChapterServices':require('../.logic-build/simulation/ChapterServices'),
        '../../simulation/InventoryOwnership':require('../.logic-build/simulation/InventoryOwnership'),
        '../../simulation/ActorProgression':require('../.logic-build/simulation/ActorProgression'),
        '../../simulation/ChapterDialogue':require('../.logic-build/simulation/ChapterDialogue'),
        '../../content/definitions/ChapterItems':require('../.logic-build/content/definitions/ChapterItems'),
        '../../simulation/systems/VehicleSystem':require('../.logic-build/simulation/systems/VehicleSystem'),
        '../../simulation/systems/ChapterSystem':require('../.logic-build/simulation/systems/ChapterSystem'),
        '../../simulation/systems/ExpeditionSystem':require('../.logic-build/simulation/systems/ExpeditionSystem'),
        '../../simulation/systems/TownLifeSystem':require('../.logic-build/simulation/systems/TownLifeSystem'),
        '../../simulation/systems/PartySystem':require('../.logic-build/simulation/systems/PartySystem'),
        '../shared/EncounterStatus':loadPresentation('presentation/shared/EncounterStatus.ts'),
        '../shared/MapLift':loadPresentation('presentation/shared/MapLift.ts'),
        '../shared/MapScale':loadPresentation('presentation/shared/MapScale.ts'),
    });
    const boot=new GameBootstrap();boot.node=new cc.Node('Canvas');boot.node.addComponent(cc.Camera);
    const choose = label=>{
        const panel=boot.panel;
        let index=panel.options.findIndex(option=>option.label===label);
        if(index<0&&panel.pageCount>1){panel.turn(1);index=panel.options.findIndex(option=>option.label===label);}
        assert.notEqual(index,-1,label);panel.choose(index);
    };
    const enterName = async (name='旅人')=>{
        const root=boot.panel.root;
        const input=root.children.find(node=>node.name==='PlayerNameInput').getComponent(cc.EditBox);
        assert.equal(input.inputMode,cc.EditBox.InputMode.SINGLE_LINE);
        assert.equal(input.string,'');
        assert.equal(input.placeholderLabel.string,'输入名字');
        assert.deepEqual(input.placeholderLabel.node.getComponent(cc.UITransform).anchorPoint,{x:0,y:1});
        input.string=name;
        root.children.find(node=>node.name==='ConfirmName').emit('end'); await settle();
    };
    const begin = async()=>{choose('冒险档案');choose('开始新游戏');await enterName();};
    return {boot,cc,store,state,context,assets,choose,enterName,begin,async start(keepTitle=false){
        boot.onLoad();await settle();if(!keepTitle&&boot.assets&&boot.panel.active)await begin();
    }};
}
test('Creator viewport fills portrait and landscape frames with a bottom overlay over the map',()=>{
    const {cc}=engine();
    const renderWindow={width:1280,height:720};
    const resizes=[];
    cc.director.root={mainWindow:renderWindow,resize(width,height){resizes.push([width,height]);Object.assign(renderWindow,{width,height});}};
    const {creatorViewportFor,syncCreatorViewport}=load('CreatorViewport.ts',{cc});
    const desktop=syncCreatorViewport();
    assert.equal(syncCreatorViewport(),desktop);
    for(const [w,h] of [[1280,720],[844,390],[540,720],[390,844],[320,568]]) {
        const v=creatorViewportFor(w,h,2);
        assert.ok(Math.abs(v.width/v.height-w/h)<1e-6);
        assert.ok(Math.abs(v.width*v.scale-w*2)<1e-6);
        for(const box of [v.map,v.rail]) {
            assert.ok(Math.abs(box.x)+box.width/2<=v.width/2);
            assert.ok(Math.abs(box.y)+box.height/2<=v.height/2);
        }
        assert.equal(v.map.width,v.width-v.margin*2);
        assert.ok(Math.abs(v.map.y-v.map.height/2-(v.rail.y-v.rail.height/2))<1e-6);
        assert.ok(v.rail.y+v.rail.height/2 < v.map.y+v.map.height/2);
    }
    cc.screen.windowSize={width:740,height:420};
    assert.notEqual(syncCreatorViewport(),desktop);
    syncCreatorViewport();
    assert.deepEqual(resizes,[[740,420]],'a late fullscreen size should update the render window once');
});
test('the exploration status is hidden until requested and opens over the same portrait map',async()=>{
    const f=await bootstrapFixture();
    f.cc.screen.windowSize={width:390,height:844};
    await f.start();
    const {boot, cc}=f, panel=boot.panel;
    const map=boot.viewport.map, state=f.context.application.snapshot;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const overlay=boot.node.children.find(node=>node.name==='FieldOverlayLayer');
    assert.equal(panel.active,false);
    assert.ok(!boot.node.children.some(node=>node.name==='GameStatus'||node.name==='Objective'));
    assert.equal(boot.notice.node.active,false);
    assert.equal(boot.exploration.active,false);
    tap('KEY_T');
    assert.equal(boot.statusOpen,true);
    assert.ok(overlay.children.includes(panel.root));
    const size=panel.root.getComponent(cc.UITransform);
    assert.equal(panel.root.position.y-size.height*panel.root.scale.y/2,map.y-map.height/2);
    assert.match(panel.root.children.find(node=>node.name==='PanelBody').getComponent(cc.Label).string,/当前目标.*HP/s);
    assert.equal(boot.viewport.map,map);
    assert.equal(f.context.application.snapshot,state);
    tap('KEY_T');
    assert.equal(panel.active,false);
    const button=boot.menus['状态'].node;
    button.emit('end');
    assert.equal(boot.statusOpen,true);
    tap('ESCAPE');
    assert.equal(panel.active,false);
    assert.equal(boot.viewport.map,map);
    assert.equal(boot.exploration.active,false);
    boot.menus['操作'].node.emit('end');
    assert.equal(boot.exploration.active,true);
    boot.menus['操作'].node.emit('end');
    assert.equal(boot.exploration.active,false);
    assert.equal(boot.viewport.map,map);
    f.boot.onDestroy();
});

test('Creator dialogue pages block movement and restore the menu continuation after the final line',async()=>{
    const f=await bootstrapFixture();await f.start();
    const panel=f.boot.panel, app=f.context.application;
    const tap=k=>{const event={keyCode:f.cc.KeyCode[k]}; f.cc.input.emit('down',event); f.cc.input.emit('up',event);};
    const text=()=>panel.interactionNode.children.find(node=>node.name==='InteractionBody').getComponent(f.cc.Label).string;
    panel.showInteraction({mapId:'r01_world',objectId:'test',lines:[
        {kind:'speech',speakerName:'试验员',text:'第一句。'},{kind:'speech',speakerName:'试验员',text:'第二句。'},
    ]},()=>panel.show('服务','对话已完成。'));
    const sequence=app.snapshot.commandSequence;
    assert.equal(text(),'第一句。');
    assert.equal(panel.interactionNode.position.x,f.boot.viewport.rail.x);
    assert.equal(panel.interactionNode.position.y,f.boot.viewport.rail.y);
    tap('ARROW_RIGHT'); f.boot.update(.1);
    assert.equal(app.snapshot.commandSequence,sequence);
    tap('KEY_E'); assert.equal(text(),'第二句。');
    tap('ENTER'); assert.equal(panel.interactionActive,false); assert.equal(panel.active,true);
    f.boot.onDestroy();
});
test('Creator reveals complete dialogue pages and keeps the same panel during resize and page changes',async()=>{
    const f=await bootstrapFixture(); await f.start();
    const {boot,cc}=f, panel=boot.panel;
    const pending=new Map();
    cc.Texture2D=class { static Filter={NEAREST:0}; };
    cc.resources={load(path,_type,done){pending.set(path.split('/').at(-2),done);}};
    const texture={addRef(){},decRef(){},setFilters(){}};
    cc.SpriteFrame=class { rect={width:24,height:32}; destroy(){} };
    const speech=(text,portraitKey)=>({kind:'speech',speakerName:'试验员',portraitKey,text});
    const open=lines=>panel.showInteraction({mapId:'r01_world',objectId:'test',lines});
    open([speech('第一句。','first'),speech('第二句。','missing')]);
    const node=panel.interactionNode;
    const body=node.children.find(child=>child.name==='InteractionBody').getComponent(cc.Label);
    const portrait=node.children.find(child=>child.name==='InteractionVisual').getComponent(cc.Sprite);
    assert.equal(node.active,false);
    panel.advanceInteraction();
    pending.get('first')(null,texture); await settle();
    assert.ok(node.active && portrait.spriteFrame);
    assert.equal(body.string,'第一句。');
    cc.screen.windowSize={width:390,height:844}; boot.update(.016);
    assert.equal(panel.interactionNode,node);
    assert.equal(node.position.y,boot.viewport.rail.y);
    panel.advanceInteraction();
    assert.equal(body.string,'第一句。');
    pending.get('missing')(Error('missing portrait')); await settle();
    assert.equal(panel.interactionNode,node);
    assert.ok(node.active);
    assert.equal(body.string,'第二句。');
    assert.equal(portrait.spriteFrame,null);
    open([speech('已关闭。','late')]);
    const closed=panel.interactionNode;
    assert.equal(closed,node);
    assert.equal(body.string,'第二句。');
    panel.cancelInteraction();
    pending.get('late')(null,texture); await settle();
    assert.equal(closed.active,false);
    assert.equal(panel.interactionActive,false);
    boot.onDestroy();
});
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
    assert.equal(f.context.application,null);assert.match(f.boot.statusText,/初始化失败/);
    await f.boot.retry();await f.begin();const app=f.context.application;assert.ok(app);
    assert.match(f.boot.statusText,/沿主路回锈河镇/);assert.doesNotMatch(f.boot.statusText,/正在加载|加载场景中/);
    assert.match(f.boot.statusText,/随机遇怪.*0\/1000/);
    const pad=f.boot.exploration.children.find(n=>n.name==='Moveeast');
    const pos=()=>continuousPoint(actor(app).position);
    pad.emit('start');f.boot.update(.07);assert.equal(pos().x,1);
    assert.equal(actor(app).position.facing,'east');pad.emit('end');
    f.boot.update(.09);assert.equal(pos().x,1,'a short press only faces east');
    pad.emit('start');f.boot.update(.07);f.boot.update(.07);
    const partial=pos().x;assert.ok(partial>1 && partial<1.5);
    assert.match(f.boot.statusText,/随机遇怪.*0\/1000/);
    pad.emit('cancel');f.boot.update(1);assert.equal(pos().x,partial);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.ARROW_RIGHT});assert.equal(pos().x,partial);
    f.cc.input.emit('down',{keyCode:f.cc.KeyCode.KEY_E});assert.match(f.boot.statusText,/请面向/);
    for(let i=0;i<4;i++)f.boot.update(.07);
    assert.ok(pos().x>2 && pos().x<2.25);
    assert.match(f.boot.statusText,/随机遇怪.*1\/1000/);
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
    assert.equal(f.store.get('mmw.cocos.v1'),'{"schemaVersion":1}');
    assert.equal(f.store.get('mmw.cocos.v1.backup'),'{"schemaVersion":1}');
    f.boot.save();f.context.application.send({type:'Move',direction:'east'});f.boot.save();
    assert.equal(JSON.parse(f.store.get('mmw.cocos.v1.backup')).ecs.entities[0].components.position.x,1);
    const previous=f.context.application;previous.send({type:'Move',direction:'east'});
    await f.boot.load(false);assert.notEqual(f.context.application,previous);assert.equal(previous.listenerCount,0);
    assert.equal(actor(f.context.application).position.x,2);assert.equal(f.state.binds,2);
    const current=f.context.application;f.store.set('mmw.cocos.v1','{"invalid":true}');
    await f.boot.load(false);assert.equal(f.context.application,current);assert.match(f.boot.statusText,/读取失败，当前进度已保留/);
    f.state.sceneFailures=1;await f.boot.load(true);assert.equal(f.context.application,current);assert.equal(actor(current).position.x,2);
    assert.equal(current.scenes.blocked,false);assert.match(f.boot.statusText,/读取失败，当前进度已保留/);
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
    assert.match(f.boot.statusText,/战车需要 2×2 格/);
    assert.match(f.boot.statusText,/E 交互/);
    assert.doesNotMatch(f.boot.statusText,/柜台|路牌/);
    down('KEY_E');down('KEY_E');
    const panel=f.boot.panel;
    const inspect=name=>panel.interactionNode.children.find(n=>n.name===name).getComponent(f.cc.Label).string;
    assert.equal(panel.active,false,'A facing interaction starts without a nearby-target list');
    assert.equal(inspect('InteractionTitle'),'柜台');assert.match(inspect('InteractionBody'),/柜台的对话/);
    down('ENTER');assert.equal(panel.interactionActive,false);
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
        if(barrier!=='terrain')assert.match(f.boot.statusText,barrier==='gate'?/闸门正关闭/:/请先取得通行证/);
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
    stale.emit('end');assert.equal(title(),'携行库存');assert.match(child('PanelBody').getComponent(f.cc.Label).string,/选择人物/);
    tap('ESCAPE');assert.equal(title(),'队伍整备');assert.equal(panel.focus,bag);assert.equal(panel.page,page);
    stale.emit('end');assert.equal(title(),'队伍整备','a destroyed row cannot reopen the bag');
    tap('ENTER');assert.equal(title(),'携行库存');tap('KEY_E');assert.equal(title(),'主角的库存');
    tap('ESCAPE');tap('ESCAPE');assert.equal(title(),'队伍整备');
    key('down','ARROW_LEFT');tap('KEY_X');key('down','ARROW_LEFT');
    for(let i=0;i<6;i++) f.boot.update(.1);
    assert.equal(app.snapshot.commandSequence,savedSeq);
    f.boot.onDestroy();
});
test('one Creator exploration menu keeps the direct shortcuts and opens grouped counter services',async()=>{
    const f=await bootstrapFixture(),map=f.assets.content.maps.r01_world;
    map.objects.push({id:'facility.r01.vehicle',kind:'facility',x:2,y:1,width:1,height:1,label:'战车店',resident:{x:3,y:1}});
    const create=f.boot.createApplication.bind(f.boot);
    f.boot.createApplication=()=>{
        const initial=create(), saved=structuredClone(initial.snapshot);
        initial.dispose();
        saved.ecs.entities.find(e=>e.components.inventory).components.inventory.money=500;
        saved.ecs.entities.find(e=>e.components.vehicle).components.vehicle.partDamage={mainGun:'damaged'};
        return create(saved);
    };
    await f.start();
    const app=f.context.application,panel=f.boot.panel;
    const tap=k=>{const event={keyCode:f.cc.KeyCode[k]};f.cc.input.emit('down',event);f.cc.input.emit('up',event);};
    const child=name=>panel.root.children.find(n=>n.name===name);
    const label=name=>child(name).getComponent(f.cc.Label).string;
    tap('ENTER');assert.equal(label('PanelTitle'),'探索菜单');
    assert.deepEqual(panel.options.map(option=>option.label),['交谈','调查','乘降','状态','整备','道具','炮弹','地图','手记']);
    assert.equal(panel.options[0].enabled,false);
    tap('DIGIT_4');assert.equal(label('PanelTitle'),'队伍状态');
    tap('ESCAPE');tap('DIGIT_7');assert.equal(label('PanelTitle'),'战车炮弹');
    tap('ESCAPE');tap('DIGIT_8');assert.ok(child('MapSurvey'));tap('ESCAPE');
    tap('DIGIT_9');assert.equal(label('PanelTitle'),'旅行手记');tap('ESCAPE');
    tap('ESCAPE');tap('ARROW_RIGHT');tap('ENTER');
    assert.equal(panel.options[0].enabled,true);assert.equal(panel.options[1].enabled,false);
    tap('DIGIT_1');assert.equal(panel.interactionActive,false);
    assert.equal(label('CounterSpeaker'),'战车店');
    assert.equal(label('PanelTitle'),'战车店','Greeting and service options should be open together');
    tap('ESCAPE');assert.equal(label('PanelTitle'),'探索菜单');
    tap('KEY_E');
    assert.equal(label('PanelTitle'),'战车店');
    assert.equal(panel.root.position.x,f.boot.viewport.rail.x);
    assert.equal(panel.root.position.y,f.boot.viewport.rail.y);
    assert.deepEqual(panel.options.map(option=>option.label),['购买','出售','战车补给','维修与改造']);
    const sequence=app.snapshot.commandSequence;
    tap('DIGIT_1');assert.match(label('PanelTitle'),/购买/);assert.match(label('FieldOption0'),/长管主炮/);
    tap('ARROW_DOWN');tap('KEY_E');assert.match(label('FieldOption0'),/确认购买/);
    tap('KEY_X');assert.match(label('PanelTitle'),/购买/);
    assert.match(label('FieldOption1'),/^▶/);
    tap('ESCAPE');tap('DIGIT_3');assert.match(label('PanelTitle'),/补给/);assert.match(label('FieldOption0'),/补装甲/);
    tap('ESCAPE');tap('DIGIT_4');assert.match(label('PanelTitle'),/维修/);assert.ok(panel.options.some(option=>option.label.includes('维修受损战车部件')));
    assert.equal(app.snapshot.commandSequence,sequence);
    tap('ESCAPE');tap('ESCAPE');assert.equal(label('PanelTitle'),'探索菜单');
    tap('KEY_Q');tap('KEY_I');assert.equal(label('PanelTitle'),'队伍整备');tap('ESCAPE');
    tap('KEY_M');assert.ok(child('MapSurvey'));tap('KEY_M');assert.equal(panel.active,false);
    tap('KEY_J');assert.equal(label('PanelTitle'),'旅行手记');
    f.boot.onDestroy();
});
test('Creator survey fits the viewport and keeps zoom through a resize until overview is selected',async()=>{
    const f=await bootstrapFixture();
    await f.start();
    const panel=f.boot.panel;
    const input={keyCode:f.cc.KeyCode.KEY_M};
    f.cc.input.emit('down',input); f.cc.input.emit('up',input);
    const find=name=>panel.root.children.find(node=>node.name===name);
    const size=node=>node.getComponent(f.cc.UITransform).contentSize;
    const zoom=()=>find('MapZoomLevel').getComponent(f.cc.Label).string;
    assert.equal(size(panel.root).width,f.boot.viewport.map.width);
    assert.ok(size(find('MapSurvey')).height>330);
    assert.equal(zoom(),'1×');
    find('MapZoomIn').emit('end');
    assert.equal(zoom(),'2×');
    find('MapSurvey').emit('wheel',{getScrollY:()=>1});
    assert.equal(zoom(),'4×');
    find('MapSurvey').emit('move',{getUIDelta:()=>({x:60,y:-40})});
    f.cc.screen.windowSize={width:393,height:852};
    f.boot.update(.016);
    assert.equal(size(panel.root).width,f.boot.viewport.map.width);
    assert.ok(size(find('MapSurvey')).width<size(panel.root).width);
    assert.equal(zoom(),'4×');
    find('MapOverview').emit('end');
    assert.equal(zoom(),'1×');
    f.boot.onDestroy();
});
test('Creator opens the adventure record and returns from a confirmed retirement without replacing the save',async()=>{
    const f=await bootstrapFixture(), game=f.assets.content, room='r01_town_room_father';
    game.maps[room]={...game.maps.r01_world,id:room,parentTownId:'r01_town',objects:[
        {id:'facility.r01.father',kind:'facility',x:2,y:1,width:1,height:1,label:'父亲修理铺',resident:{x:3,y:1}},
    ],encounterZones:[]};
    game.views[room]={...game.views.r01_world,atlas:'interior'};
    const create=f.boot.createApplication.bind(f.boot);
    f.boot.createApplication=restored=>{
        if(restored)return create(restored);
        const initial=create(), saved=structuredClone(initial.snapshot);
        initial.dispose();
        const hero=saved.ecs.entities.find(entry=>entry.components.driver).components;
        hero.driver.mode='walk';
        hero.position={...hero.position,mapId:room,facing:'east'};
        saved.map.mapId=room;
        saved.flags.R01_FATHER_NEWS=true;
        saved.flags.R01_HOME=true;
        return create(saved);
    };
    await f.start();
    const app=f.context.application,panel=f.boot.panel;
    const tap=k=>{const event={keyCode:f.cc.KeyCode[k]};f.cc.input.emit('down',event);f.cc.input.emit('up',event);};
    const label=name=>panel.root.children.find(n=>n.name===name).getComponent(f.cc.Label).string;
    const select=text=>{
        const index=panel.options.findIndex(option=>option.label===text);
        assert.ok(index>=0,`${text}: ${panel.options.map(option=>option.label).join(', ')}; ${f.boot.message}`);
        tap('DIGIT_'+(index+1));
    };
    tap('KEY_J'); select('讨伐记录');
    assert.equal(label('PanelTitle'),'讨伐记录');
    assert.match(label('PanelBody'),/获胜 0 场/);
    select('设定金币目标');
    assert.equal(label('PanelTitle'),'设定金币目标');
    const input=panel.root.children.find(n=>n.name==='GoldGoalInput').getComponent(f.cc.EditBox);
    input.string='-5';
    input.node.emit('editing-return');
    assert.match(label('RenameHint'),/请输入/);
    input.string='100';
    input.node.emit('editing-return');
    assert.equal(label('PanelTitle'),'讨伐记录');
    assert.match(label('PanelBody'),/100 G/);
    assert.equal(app.snapshot.townLife.goldGoal,100);
    tap('ESCAPE'); tap('ESCAPE');
    f.boot.menus.保存.node.emit('end');
    const stored=f.store.get('mmw.cocos.v1');
    assert.ok(stored);
    tap('KEY_E');
    for(let page=0;panel.interactionActive && page<6;page++) tap('KEY_E');
    select('结束猎人生涯');
    assert.equal(label('PanelTitle'),'隐退');
    const before=app.snapshot;
    select('确认隐退');
    assert.match(label('PanelTitle'),/隐退结局/);
    select('继续探索');
    assert.equal(panel.active,false);
    assert.deepEqual(app.snapshot.map,before.map);
    assert.deepEqual(app.snapshot.ecs,before.ecs);
    assert.equal(f.store.get('mmw.cocos.v1'),stored);
    assert.equal(f.store.has('mmw.cocos.v1.backup'),false);
    f.boot.onDestroy();
});
test('Cocos battle controls follow legal actions, show rewards, finish once and release subscriptions on rebind',async()=>{
    const {cc}=engine(),maps=content(1).maps;
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const initial=new GameApplication(maps,port,123);await initial.start();
    const save=JSON.parse(JSON.stringify(initial.save()));initial.dispose();
    save.ecs.entities.find(e=>e.components.inventory).components.inventory.items.push({instanceId:'test.carbine',templateId:'item.r01.carbine'});
    const app=new GameApplication(maps,port,123,save);await app.start();
    const {BattlePresenter}=load('BattlePresenter.ts',{
        './CreatorViewport':load('CreatorViewport.ts',{cc}),
        '../../simulation/ecs/EntityQueries':require('../.logic-build/simulation/ecs/EntityQueries'),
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
        battle:require('../assets/resources/gameplay/v1/battle-data.json'),
        hero:require('../assets/resources/gameplay/v1/hero-animations.json'),
        tank:require('../assets/resources/gameplay/v1/tank-animations.json'),
        monsters:{monsters:Object.values(definitions.enemies).map(e=>({id:e.spriteId,frames:Array(2).fill({rect:{x:0,y:0,width:32,height:32}})}))}};
    presenter.bind(app,assets);assert.equal(presenter.root.active,false);
    assert.equal(presenter.log.horizontalAlign,0);assert.equal(presenter.status.horizontalAlign,0);
    for(const name of ['CommandHeading','InformationHeading'])assert.ok(presenter.root.children.some(n=>n.name===name));
    assert.ok(!presenter.root.children.some(n=>['PartyHeading','BattleMast','BattleChapter'].includes(n.name)));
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
    for(const [width,height] of [[1280,720],[852,393],[393,852],[320,568]]) {
        cc.screen.windowSize={width,height};presenter.update(0);
        const {stage,stageScale,commands,info,headerHeight}=presenter.layout;
        const {width:viewportWidth,height:viewportHeight}=presenter.viewport;
        const backdrop=presenter.background.getComponent(cc.UITransform).contentSize;
        assert.equal(stage.width,viewportWidth);
        assert.ok(stage.height>=viewportHeight*.55);
        assert.equal(stage.y+stage.height/2,viewportHeight/2);
        assert.ok(Math.abs(backdrop.width/backdrop.height-960/400)<.001);
        assert.ok(backdrop.width*stageScale>=stage.width-.001);
        assert.ok((backdrop.height/2-Math.abs(presenter.background.position.y))*stageScale>=stage.height/2-.001);
        assert.ok(headerHeight<stage.height/3);
        assert.equal(commands.y,info.y);
        assert.ok(commands.y+commands.height/2<stage.y-stage.height/2);
    }
    const click=label=>{const n=presenter.controls.find(n=>n.name===label&&n.active);assert.ok(n,label);n.emit('end');return n;};
    const before=app.snapshot.commandSequence;click('道具');click('应急包');assert.equal(app.snapshot.commandSequence,before);click('返回');
    click('辅助');click('乘降');click('返回');assert.equal(app.snapshot.commandSequence,before);
    click('乘降');click('下车');assert.equal(actor(app).driver.mode,'walk');animate();assert.match(presenter.status.string,/徒步中/);
    assert.deepEqual(presenter.controls.filter(n=>n.active).map(n=>n.name),['攻击','装备','道具','辅助']);
    presenter.keyboard('east');presenter.keyboard('confirm');assert.equal(presenter.menu.page,'loadout');
    assert.match(presenter.context.string,/武器.*防具/);
    const loadout=app.snapshot, enemyHp=loadout.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.hp);
    const equipLabel=presenter.controls.find(n=>n.active&&n.name.includes('装备旧式卡宾枪')).name;
    click(equipLabel);assert.equal(actor(app).actor.weapon,'item.r01.carbine');
    assert.equal(app.snapshot.battle.round,loadout.battle.round);assert.equal(presenter.playback.busy,false);
    assert.equal(actor(app).actor.hp,actor({snapshot:loadout}).actor.hp);
    assert.deepEqual(app.snapshot.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.hp),enemyHp);
    assert.match(presenter.caption.string,/旧式卡宾枪/);assert.equal(presenter.menu.page,'loadout');click('返回');
    click('攻击');assert.equal(presenter.menu.page,'targets');click('返回');
    click('辅助');click('乘降');click('上车');animate();assert.equal(actor(app).driver.mode,'drive');assert.match(presenter.status.string,/归途 SP/);
    const boarded=app.snapshot.commandSequence;
    assert.deepEqual(presenter.controls.filter(n=>n.active).map(n=>n.name),['主炮','副炮','S-E','炮弹','道具','辅助']);
    cc.screen.windowSize={width:390,height:844};presenter.update(0);
    const stageGeometry=()=>({position:presenter.stage.position,scale:presenter.stage.scale,size:presenter.stage.getComponent(cc.UITransform).contentSize});
    const stage=stageGeometry();
    click('主炮');assert.equal(app.snapshot.commandSequence,boarded);assert.equal(presenter.menu.page,'targets');
    assert.deepEqual(stageGeometry(),stage);
    assert.ok(presenter.targets.some(n=>n.active));click('返回');assert.equal(presenter.menu.page,'commands');
    for(let i=0;i<30&&app.snapshot.battle.phase==='command';i++){
        if(actor(app).driver.mode==='drive'&&app.snapshot.ecs.entities[1].components.vehicle.ammo<=0){click('辅助');click('乘降');click('下车');animate();continue;}
        click(actor(app).driver.mode==='drive'?'主炮':'攻击');
        const target=presenter.controls.find(n=>n.active&&/×\d+$/.test(n.name));assert.ok(target);
        assert.doesNotMatch(target.name,/目标\s*\d/);assert.ok(target.getComponent(cc.UITransform).width>=220);
        const control=click(target.name);
        const sequence=app.snapshot.commandSequence;control.emit('end');assert.equal(app.snapshot.commandSequence,sequence,'double input during animation must not take another turn');
        animate();
        assert.deepEqual(stageGeometry(),stage,'logs and results must preserve stage geometry');
    }
    assert.equal(app.snapshot.battle.outcome,'victory');assert.match(presenter.log.string,/获得 .*G、.*经验/);
    const won=app.snapshot,position=actor(app).position,money=won.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
    for(let i=0;i<11;i++)presenter.update(.1);
    assert.ok(app.snapshot.battle,'settlement must remain readable before returning');
    for(let i=0;i<2;i++)presenter.update(.1);
    assert.equal(app.snapshot.battle,null);assert.equal(presenter.root.active,false);
    assert.deepEqual(actor(app).position,position);assert.equal(app.snapshot.map.safeDistance,6);
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.money,money);
    const after=app.snapshot.commandSequence;presenter.finish.emit('end');assert.equal(app.snapshot.commandSequence,after);
    const oldRoot=presenter.root,frames=[...presenter.frames.values()],next=new GameApplication(maps,port,123);await next.start();
    presenter.bind(next,{...assets, music:{ field:'field-loop', battle:'battle-loop' }});
    assert.equal(app.listenerCount,0);assert.equal(oldRoot.isValid,false);assert.ok(frames.every(f=>!f.isValid));
    const mode={music:true, animations:false, messageSpeed:18};
    presenter.setFieldMusicActive(false);
    presenter.setModePreferences(mode);
    const soundtrack=presenter.music;
    assert.deepEqual(soundtrack.transitions,[]);
    assert.equal(soundtrack.loop,true);
    presenter.setFieldMusicActive(true);
    presenter.setModePreferences({ ...mode, sound:false });
    assert.deepEqual(soundtrack.transitions,[['play','field-loop']]);
    next.send({type:'Move',direction:'east'});
    assert.equal(presenter.playback.encounterActive,false);
    assert.equal(presenter.playback.busy,false);
    assert.deepEqual(soundtrack.transitions,[['play','field-loop'],['stop','field-loop'],['play','battle-loop']]);
    const battleId=next.snapshot.battle.id;
    assert.equal(next.send({type:'BattleAction',battleId,action:{type:'Defend'}}).ok,true);
    assert.equal(presenter.playback.busy,false);
    assert.equal(presenter.log.string,'');
    presenter.update(.1);
    assert.equal(Array.from(presenter.log.string).length,1);
    presenter.keyboard('skip');
    assert.match(presenter.log.string,/防御|攻击|命中|受损/);
    presenter.setModePreferences({...mode,music:false});
    presenter.setModePreferences({...mode,music:false});
    presenter.setModePreferences(mode);
    assert.deepEqual(soundtrack.transitions.slice(3),[['stop','battle-loop'],['play','battle-loop']]);
    for(let i=0;i<20&&next.snapshot.battle.phase==='command';i++) {
        const liveTarget=next.snapshot.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
        next.send({type:'BattleAction',battleId,action:{type:'Attack',weapon:'main',targetId:liveTarget}});
    }
    assert.equal(next.snapshot.battle.outcome,'victory');
    assert.equal(presenter.messages.pending,false,'result is readable immediately at a paced message speed');
    assert.match(presenter.log.string,/获得 .*G、.*经验/);
    presenter.keyboard('confirm');
    assert.equal(next.snapshot.battle,null);
    assert.deepEqual(soundtrack.transitions.slice(-2),[['stop','battle-loop'],['play','field-loop']]);
    presenter.onDestroy();assert.equal(next.listenerCount,0);assert.deepEqual(soundtrack.transitions.at(-1),['stop','field-loop']);
    app.dispose();next.dispose();
});

test('Creator settings persist audio independently and can fast-forward a revealing dialogue', async () => {
    const f=await bootstrapFixture({messageSpeed:18,sound:false,encounterMusic:true});
    await f.start();
    const panel=f.boot.panel;
    assert.deepEqual(f.state.audio,{messageSpeed:18,sound:false,music:true,animations:true});
    f.boot.settingsMenu();
    panel.choose(panel.options.findIndex(option=>option.label==='背景音乐'));
    panel.choose(panel.options.findIndex(option=>option.label==='战斗动画'));
    assert.deepEqual(f.state.audio,{messageSpeed:18,sound:false,music:false,animations:false});
    assert.deepEqual(JSON.parse(f.store.get('mmw.cocos.preferences')),f.state.audio);
    panel.showInteraction({mapId:'r01_world',objectId:'test',lines:[
        {kind:'speech',speakerName:'试验员',text:'甲乙丙丁戊己'},
        {kind:'speech',speakerName:'试验员',text:'末句'},
    ]});
    const dialogue=()=>panel.interactionNode.children.find(node=>node.name==='InteractionBody').getComponent(f.cc.Label).string;
    assert.equal(dialogue(),'');
    f.boot.update(.12);
    assert.equal(dialogue(),'甲乙');
    panel.advanceInteraction();
    assert.equal(dialogue(),'甲乙丙丁戊己');
    panel.advanceInteraction();
    assert.equal(dialogue(),'');
    f.boot.update(.2);
    assert.equal(dialogue(),'末句');
    panel.advanceInteraction();
    assert.equal(panel.interactionActive,false);
    f.boot.onDestroy();
});

test('Creator archive confirmation deletes only the chosen slot and new game keeps other saves', async () => {
    const f=await bootstrapFixture();await f.start();
    const first='mmw.cocos.v1',second=first+'.slot2';
    f.boot.save(first); f.boot.save(first);
    f.context.application.send({type:'Move',direction:'east'});
    f.boot.save(second); f.boot.save(second);
    const originalFirst=f.store.get(first), active=f.context.application;
    const panel=f.boot.panel;
    const choose=label=>{
        let index=panel.options.findIndex(option=>option.label===label);
        if(index<0&&panel.pageCount>1){panel.turn(1);index=panel.options.findIndex(option=>option.label===label);}
        assert.notEqual(index,-1,label);panel.choose(index);
    };
    f.boot.archiveMenu();
    choose('删除档案');
    choose('档案二');
    choose('取消');
    assert.ok(f.store.get(second+'.backup'));
    choose('档案二');
    choose('确认删除档案二');
    assert.equal(f.store.has(second),false);
    assert.equal(f.store.has(second+'.backup'),false);
    assert.equal(f.store.get(first),originalFirst);
    assert.equal(f.context.application,active);
    choose('开始新游戏');
    choose('确认开始新游戏');
    await f.enterName('归客');
    assert.notEqual(f.context.application,active);
    assert.equal(actor(f.context.application).position.x,1);
    assert.equal(f.context.application.snapshot.heroName,'归客');
    assert.equal(f.store.get(first),originalFirst);
    assert.equal(f.store.get(first+'.backup'),originalFirst);
    f.boot.onDestroy();
});

test('Cocos archive two stores and restores progress independently from the shortcut slot', async () => {
    const f=await bootstrapFixture(); await f.start();
    const first='mmw.cocos.v1', second=first+'.slot2';
    f.boot.save();
    const original=f.store.get(first);
    assert.ok(original);
    f.context.application.send({type:'Move',direction:'east'});
    f.boot.save(second);
    f.context.application.send({type:'Move',direction:'east'});
    f.boot.save(second);
    assert.equal(f.store.get(first),original);
    assert.equal(f.store.has(first+'.backup'),false);
    assert.equal(actor(f.context.application).position.x,3);
    await f.boot.load(true,second);
    assert.equal(actor(f.context.application).position.x,2);
    await f.boot.load(false,first);
    assert.equal(actor(f.context.application).position.x,1);
    f.boot.onDestroy();
});

test('Creator title opens a named new game and copies a memory center record only into an empty slot',async()=>{
    const f=await bootstrapFixture();await f.start(true);
    const first='mmw.cocos.v1', second=first+'.slot2';
    assert.equal(f.context.application,null);
    await f.begin();
    assert.equal(f.context.application.snapshot.heroName,'旅人');
    f.boot.memoryCenter(); f.choose('记录到档案二');
    assert.equal(f.store.has(first),false);
    assert.equal(JSON.parse(f.store.get(second)).heroName,'旅人');
    f.boot.showTitle(); f.choose('冒险档案'); f.choose('复制到空白档案');
    assert.equal(f.store.get(first),f.store.get(second));
    assert.equal(f.boot.panel.options.find(option=>option.label==='复制到空白档案').enabled,false);
    const old=f.context.application;
    f.choose('继续档案二'); await settle();
    assert.notEqual(f.context.application,old);
    assert.equal(f.context.application.snapshot.heroName,'旅人');
    assert.equal(f.boot.activeSlot,second);
    f.boot.onDestroy();
});
