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
    class Label { static Overflow = { CLAMP: 2, SHRINK: 3, RESIZE_HEIGHT: 4 }; static VerticalAlign={CENTER:1}; static HorizontalAlign={CENTER:1}; isValid = true; string = ''; }
    class Camera {}
    class Sprite { static SizeMode = { CUSTOM: 1 }; color={a:255}; }
    class AudioSource {
        static EventType={ENDED:'ended'};
        clip=null;
        played=[];
        transitions=[];
        gains=[];
        playOneShot(clip,volume) { this.played.push(clip); this.gains.push(volume); }
        pause() { this.transitions.push(['pause',this.clip]); }
        play() { this.transitions.push(['play',this.clip]); }
        stop() { if (this.clip) this.transitions.push(['stop',this.clip]); }
    }
    class Graphics { rect() {} fill() {} clear() {} }
    class SpriteFrame { isValid = true; destroy() { this.isValid = false; } }
    class Node {
        static EventType = { TOUCH_START:'start', TOUCH_MOVE:'move', TOUCH_END:'end', TOUCH_CANCEL:'cancel', MOUSE_WHEEL:'wheel' };
        constructor(name='') { this.name=name; this.children=[]; this.events=new Map(); this.components=new Map(); this.isValid=true; this.active=true; }
        addChild(node) { node.parent=this;this.children.push(node); }
        setSiblingIndex(index) {
            const siblings=this.parent.children;
            siblings.splice(siblings.indexOf(this),1);siblings.splice(index,0,this);
        }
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
        EditBox:class{static EventType={EDITING_RETURN:'editing-return',TEXT_CHANGED:'text-changed'};static InputMode={SINGLE_LINE:6};static KeyboardReturnType={DONE:1};isFocused(){return !!this.focused;}},
        BlockInputEvents:class{}, Color:class{constructor(...values){this.values=values;}fromHEX(hex){this.hex=hex;return this;}},
        Rect:class{constructor(x,y,width,height){Object.assign(this,{x,y,width,height});}},
        _decorator:{ccclass:()=>Type=>Type}, Layers:{Enum:{UI_2D:1,DEFAULT:2}}, director:{addPersistRootNode(){}},
        screen:{windowSize:{width:1280,height:720},devicePixelRatio:1}, view:{setDesignResolutionSize(){}}, ResolutionPolicy:{SHOW_ALL:2},
        Input:{EventType:{KEY_DOWN:'down',KEY_UP:'up',GAMEPAD_INPUT:'pad',GAMEPAD_CHANGE:'plug'}},Game:{EVENT_HIDE:'hide',EVENT_SHOW:'show'},input,game,
        KeyCode:{ARROW_UP:1,KEY_W:2,ARROW_RIGHT:3,KEY_D:4,ARROW_DOWN:5,KEY_S:6,ARROW_LEFT:7,KEY_A:8,
            KEY_E:9,KEY_V:10,KEY_R:11,KEY_I:12,KEY_M:13,KEY_J:14,KEY_X:15,ENTER:16,ESCAPE:17,SPACE:18,F3:19,KEY_Q:20,KEY_T:21,KEY_Z:22,BACKSPACE:23,PAGE_UP:24,PAGE_DOWN:25,
            DIGIT_0:30,DIGIT_1:31,DIGIT_2:32,DIGIT_3:33,DIGIT_4:34,DIGIT_5:35,DIGIT_6:36,DIGIT_7:37,DIGIT_8:38,DIGIT_9:39},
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
    const {OpeningFilm}=load('OpeningFilm.ts',{cc,'../shared/OpeningSequence':loadPresentation('presentation/shared/OpeningSequence.ts')});
    class BattleView { setOpeningActive(enabled){state.openingActive=enabled;} setTitleMusic(){} bind(){state.binds++;} setModePreferences(settings){state.audio=settings;} releaseInput(){} }
    const {GameBootstrap}=load('GameBootstrap.ts',{
        '../../content/definitions/MapDefinition':require('../.logic-build/content/definitions/MapDefinition'),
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
        '../../simulation/HunterStart':require('../.logic-build/simulation/HunterStart'),
        './TitleScreen':load('TitleScreen.ts',{cc}),
        '../shared/OpeningSequence':loadPresentation('presentation/shared/OpeningSequence.ts'),
        './OpeningFilm':{OpeningFilm:class extends OpeningFilm {
            constructor(...args){super(...args);state.back=args[3];}
            draw(view,frame){super.draw(view,frame);state.film=frame;}
            dispose(){super.dispose();state.disposals=(state.disposals||0)+1;}
        }},
        './FieldPanel':load('FieldPanel.ts',{cc,'../shared/BattleScene':loadPresentation('presentation/shared/BattleScene.ts'),'../shared/EntryGrid':loadPresentation('presentation/shared/EntryGrid.ts'),'../shared/FieldGuide':loadPresentation('presentation/shared/FieldGuide.ts'),
            '../shared/MapMovement':loadPresentation('presentation/shared/MapMovement.ts'),
            '../shared/MapScale':loadPresentation('presentation/shared/MapScale.ts'),
            '../shared/TankMapPose':loadPresentation('presentation/shared/TankMapPose.ts'),
            '../shared/FieldArt':loadPresentation('presentation/shared/FieldArt.ts'),
            '../shared/RegionSurvey':loadPresentation('presentation/shared/RegionSurvey.ts')}),
        '../shared/RegionSurvey':loadPresentation('presentation/shared/RegionSurvey.ts'),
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
        '../../simulation/systems/NorthernHub':require('../.logic-build/simulation/systems/NorthernHub'),
        '../../simulation/systems/SouthernRoute':require('../.logic-build/simulation/systems/SouthernRoute'),
        '../../simulation/systems/ChapterSideStories':require('../.logic-build/simulation/systems/ChapterSideStories'),
        '../../simulation/systems/FieldBountySystem':require('../.logic-build/simulation/systems/FieldBountySystem'),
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
test('scene teardown releases owned frames without destroying title and dialogue nodes twice',async()=>{
    const f=await bootstrapFixture();
    await f.start(true);
    const {panel,titleScreen}=f.boot;
    const released=node=>{
        assert.ok(node.isValid);
        node.destroy();
        node.destroy=()=>assert.fail('second destroy: '+node.name);
    };
    const sprite=new f.cc.SpriteFrame();
    titleScreen.frames.push(sprite);
    released(panel.root);
    released(titleScreen.root);
    panel.showInteraction({mapId:'r01_world',objectId:'test',lines:[{kind:'narration',text:'再会。'}]});
    released(panel.interactionNode);
    f.boot.onDestroy();
    assert.equal(sprite.isValid,false);
    assert.equal(panel.active,false);
    assert.equal(panel.interactionActive,false);
});

test('vehicle register art uses the battle layers and keeps its bookmarked row across reflow and fallback',async t=>{
    const f=await bootstrapFixture(), {assets,boot,cc}=f;
    t.after(()=>boot.onDestroy());
    assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    const texture={width:1024,height:1039};
    assets.textures={'tank-battle-atlas':texture};
    await f.start();
    const panel=boot.panel;
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    const {battleVehicleLayers}=loadPresentation('presentation/shared/BattleScene.ts');
    const car={mainGun:'item.fc.51',secondaryGun:null,special:'item.missile'};
    const template='vehicle.workshop.reed', label='04　岬盾', body='已登记　改名车\n锈河镇　(8, 21)\n装甲　60 / 85 SP';
    const select=()=>panel.showVehicle(label,body,template,car,assets,panel.menuBookmark());
    const list=Array.from({length:8},(_,i)=>({label:String(i+1),select}));
    const node=name=>panel.root.children.find(child=>child.name===name);
    const size=node=>node.getComponent(cc.UITransform).contentSize;
    const compareLayers=()=>{
        const picture=node('VehiclePreview');
        const expected=battleVehicleLayers(assets.tank.meta,template,car).layers.map(layer=>layer.part);
        const scale=size(picture.children[0]).width/expected[0].w;
        assert.equal(picture.children.length,expected.length);
        for(const [i,child] of picture.children.entries()){
            const {x,y,w,h}=expected[i], {width,height}=size(child), first=expected[0];
            assert.equal(child.getComponent(cc.Sprite).spriteFrame.texture,texture);
            assert.ok(Math.abs(width/w-scale)<1e-9 && Math.abs(height/h-scale)<1e-9);
            assert.ok(Math.abs(child.position.x-picture.children[0].position.x-(x+w/2-first.x-first.w/2)*scale)<1e-9);
            assert.ok(Math.abs(child.position.y-picture.children[0].position.y+(y+h/2-first.y-first.h/2)*scale)<1e-9);
            assert.ok(Math.abs(child.position.x)+width/2<=size(picture).width/2);
            assert.ok(Math.abs(child.position.y)+height/2<=size(picture).height/2);
        }
        return picture.children.map(child=>child.getComponent(cc.Sprite).spriteFrame);
    };
    panel.setViewport(creatorViewportFor(1280,720));
    panel.show('战车名册','车型与线索',list,false,'',{sheet:true});
    panel.turn(1);
    panel.choose(1);
    assert.ok(node('VehiclePreview').position.x<node('PanelBody').position.x);
    const landscape=compareLayers();
    assert.equal(landscape.length,4,'tank, missile, adapter and main gun');
    panel.setViewport(creatorViewportFor(390,844));
    assert.ok(landscape.every(frame=>!frame.isValid));
    const portrait=compareLayers();
    assert.ok(node('VehiclePreview').position.y-size(node('VehiclePreview')).height/2>node('PanelBody').position.y+size(node('PanelBody')).height/2);
    assert.equal(node('PanelBody').getComponent(cc.Label).string,body);
    fieldControls(f).keys('KEY_X');
    assert.ok(portrait.every(frame=>!frame.isValid));
    assert.deepEqual(panel.menuSelection,{page:1,focus:1});
    car.mainGun='';
    panel.choose(1);
    assert.equal(compareLayers().length,2,'taking off the gun also removes the turret adapter');
    node('FieldContinue').emit('end');
    delete assets.textures['tank-battle-atlas'];
    panel.choose(1);
    assert.equal(node('VehiclePreview'),undefined);
    assert.equal(node('PanelBody').getComponent(cc.Label).string,body);
    panel.confirm();
    assert.deepEqual(panel.menuSelection,{page:1,focus:1});
});

test('field party vehicle icons follow the model and still work with missing map sheets',async t=>{
    const f=await bootstrapFixture(), {assets,boot,cc}=f;
    t.after(()=>boot.onDestroy());
    assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    const base={width:272,height:272}, orange={width:64,height:32}, red={width:64,height:16};
    assets.textures={'tank-map-atlas':base,'vehicle-map.02-sandcrest':orange,'vehicle-map.07-duskbronze':red};
    await f.start();
    const panel=boot.panel;
    const rows=['vehicle.reclaimed_tank','vehicle.workshop.sandlark','vehicle.workshop.sandfin','vehicle.workshop.sluice']
        .map(templateId=>({templateId,icon:'vehicle',name:'同名',state:'行驶中',current:22,maximum:30,extra:''}));
    const drawNodes=()=>{
        panel.showCommands('field','探索菜单',[{label:'调查',select(){}}],'',0,{assets,rows,player:{mapId:'r01_world',x:1,y:1}});
        return panel.root.children.find(node=>node.name==='FieldParty').children.filter(node=>node.name.startsWith('PartySprite'));
    };
    const frame=node=>node.getComponent(cc.Sprite).spriteFrame;
    const draw=()=>drawNodes().map(frame);
    const frames=draw();
    assert.deepEqual(frames.map(frame=>frame.texture),[base,orange,red,base]);
    assert.notEqual(frames[1],frames[2]);
    assert.equal(frames[0],frames[3]);
    assert.deepEqual(draw(),frames);
    const missing={width:256,height:128};
    assets.textures['vehicle-map.03-fieldhaven']=missing;
    assert.equal(draw()[3].texture,missing);
    const hulls={width:2048,height:1664}, accessories={width:2048,height:1216};
    assets.textures['vehicle-map.00-guns']=hulls;
    assets.textures['vehicle-map.00-aux']=accessories;
    rows[1].loadout={mainGun:'item.r01.long_cannon',secondaryGun:null,special:null};
    const armed=drawNodes()[1], shell=frame(armed), barrel=frame(armed.children[0]);
    assert.equal(shell.texture,hulls);
    assert.equal(barrel.texture,hulls);
    assert.notEqual(shell,barrel);
    rows[1].loadout.secondaryGun='item.machine_gun';
    rows[1].loadout.special='item.missile';
    const fitted=drawNodes()[1];
    assert.equal(frame(fitted),shell);
    assert.deepEqual(fitted.children.map(node=>frame(node).texture),[accessories,hulls,accessories]);
    assert.deepEqual(fitted.children.map(node=>node.position.y),[4.5,0,12]);
    assert.equal(frame(fitted.children[1]),barrel);
    const secondary=frame(fitted.children[2]);
    rows[1].loadout.mainGun='item.gravel.fold';
    rows[1].loadout.secondaryGun='item.bridge.riveter';
    const local=drawNodes()[1];
    assert.equal(frame(local),shell);
    assert.notDeepEqual(frame(local.children[1]).rect,barrel.rect);
    assert.notDeepEqual(frame(local.children[2]).rect,secondary.rect);
    rows[1].loadout.mainGun='item.r01.long_cannon';
    rows[1].loadout.secondaryGun=null;
    rows[1].loadout.special=null;
    assert.deepEqual(drawNodes()[1].children.map(frame),[barrel]);
    rows[1].loadout.mainGun='item.first_main_gun';
    assert.notEqual(frame(drawNodes()[1].children[0]),barrel);
    delete assets.textures['vehicle-map.00-aux'];
    const factory=drawNodes()[1];
    assert.equal(frame(factory),frames[1]);
    assert.equal(factory.children.length,0);
    assets.textures['vehicle-map.00-aux']=accessories;
    for(const [model,paint] of [['ranger','#ffc76a'],['loaner','#8cdeff']]){
        rows[1].templateId='vehicle.workshop.'+model;
        rows[1].loadout.secondaryGun='item.machine_gun';
        const icon=drawNodes()[1],parts=[icon,...icon.children].map(n=>n.getComponent(cc.Sprite));
        assert.deepEqual(parts.map(p=>p.color.hex),[paint,paint,undefined]);
        assert.deepEqual(parts.map(p=>!!p.grayscale),[true,true,false]);
    }
});

test('weapon fitting shows the candidate in place without re-scaling the chassis or retaining stale frames',async t=>{
    const f=await bootstrapFixture(),{assets,boot,cc}=f;
    t.after(()=>boot.onDestroy());
    assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    assets.textures={'tank-battle-atlas':{width:1024,height:1024}};
    await f.start();
    const panel=boot.panel,templateId='vehicle.workshop.sandlark';
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    const options=['item.first_main_gun','item.fc.54',null].map(mainGun=>({
        label:mainGun ?? '查看背包',preview:mainGun ?? undefined,
        fittedWeapons:mainGun ? {mainGun,secondaryGun:null,special:null} : undefined,
        select(){throw Error('moving the cursor cannot install a gun');},
    }));
    const open=()=>panel.show('队伍整备','车辆\n余重\n弹药\n装甲',options,false,'',{sheet:true,fitting:{assets,templateId}});
    const picture=()=>panel.root.children.find(n=>n.active && n.name.startsWith('FittingPreview'));
    const hull=p=>p.children[0].getComponent(cc.UITransform).contentSize;
    panel.setViewport(creatorViewportFor(1280,720));
    open();
    const first=picture();
    assert.equal(first.children.length,2);
    const frames=first.children.map(n=>n.getComponent(cc.Sprite).spriteFrame);
    panel.moveFocus(1);
    const next=picture();
    assert.notEqual(first,next);
    assert.deepEqual(hull(first),hull(next));
    assert.deepEqual(first.children[0].position,next.children[0].position);
    assert.ok(next.children[1].position.x-next.children[1].getComponent(cc.UITransform).width/2>=-next.getComponent(cc.UITransform).width/2);
    panel.moveFocus(1);
    assert.equal(picture(),undefined);
    panel.moveFocus(1);
    assert.equal(picture(),first);
    panel.setViewport(creatorViewportFor(390,844));
    assert.ok(frames.every(frame=>!frame.isValid));
    delete assets.textures['tank-battle-atlas'];
    open();
    assert.equal(picture(),undefined);
    assert.equal(panel.root.children.find(n=>n.name==='PanelBody').getComponent(cc.Label).string,'item.first_main_gun');
});

function walkFromFatherToDoor(boot,tap){
    for(const key of ['ARROW_DOWN','ARROW_DOWN','ARROW_LEFT','ARROW_LEFT','ARROW_LEFT']){
        tap(key);
        for(let frame=0;frame<15;frame++)boot.update(1/60);
    }
    assert.deepEqual(boot.frame.snapshot.ecs.entities.find(e=>e.components.driver).components.position,
        {mapId:'r01_town_room_father',x:5,y:6,facing:'west'});
}

test('hunter title, two-button controls, cursor sounds and a disconnected controller share one input path',async t=>{
    const f=await bootstrapFixture();
    const runtime='../assets/resources/gameplay/v1/';
    f.assets.content=require(runtime+'region01.json');
    f.assets.sounds=Object.fromEntries(['cursor','confirm','cancel','deny','text','door','record'].map(id=>[id,id]));
    const manifest=require(runtime+'world-chunks.json');
    f.assets.worldChunks={manifest,async load(key){
        return {chunk:require(runtime+manifest.chunks[key]+'.json'),release(){}};
    }};
    await f.start(true);t.after(()=>f.boot.onDestroy());
    const {boot,cc}=f, panel=boot.panel, played=boot.effects.played;
    const tap=k=>{const keyCode=cc.KeyCode[k];cc.input.emit('down',{keyCode});cc.input.emit('up',{keyCode});};
    const hold=(x=0,y=0,keys=[])=>{
        const pad={connected:true,deviceId:1,dpad:{getValue:()=>({x,y})},leftStick:{getValue:()=>({x:0,y:0})}};
        for (const button of ['South','East','West','North','Start','L1','R1'])
            pad['button'+button]={getValue:()=>Number(keys.includes(button))};
        cc.input.emit('pad',{gamepad:pad});
    };
    const push=button=>{hold(0,0,[button]);hold(0,0,[button]);hold();};
    assert.ok(panel.showingTitle);
    assert.equal(panel.options[0].label,'锈河出发');
    hold(0,-1);hold(0,-1);hold();assert.equal(panel.focus,1);
    tap('ARROW_UP');tap('KEY_Z');
    assert.deepEqual(played,['cursor','cursor','confirm']);
    assert.ok(panel.enteringName);
    hold(1);hold();push('South');await settle();
    const app=f.context.application;
    assert.equal(app.snapshot.heroName,'阿岚');
    assert.equal(app.snapshot.map.mapId,'r01_town_room_father');
    assert.equal(boot.statusFleet().length,0);
    hold(0,0,['South','West']);hold();
    assert.equal(panel.options[panel.focus].label,'交谈');
    assert.equal(panel.interactionActive,false,'one simultaneous button sample cannot open a menu and confirm its first command');
    hold(0,0,['South','East']);hold();
    assert.equal(panel.active,false);assert.equal(panel.interactionActive,false);
    tap('KEY_Z');assert.equal(panel.options[panel.focus].label,'交谈');
    tap('DIGIT_3');assert.equal(played.at(-1),'deny');assert.equal(panel.focus,0);
    tap('ARROW_DOWN');assert.equal(panel.focus,3);
    push('South');assert.ok(panel.active);push('East');assert.equal(panel.focus,3);
    tap('ARROW_UP');tap('KEY_Z');assert.ok(panel.dialogueActive);
    assert.ok(app.snapshot.flags.R01_HUNTER_BRIEFED);
    const speak = panel.interactionNode;
    assert.equal(speak.position.y+speak.getComponent(cc.UITransform).height/2,boot.viewport.map.y+boot.viewport.map.height/2);
    assert.equal(speak.getComponent(cc.UITransform).height,184,'short exchanges keep room for the two people');
    for(let i=0;panel.dialogueActive && i<8;i++)tap('KEY_Z');
    assert.ok(panel.atCounter);
    assert.equal(panel.options[panel.focus].label,'维修与拖车');
    assert.equal(panel.root.children.find(n=>n.name==='CounterDetail').getComponent(cc.Label).string,'尚未取得战车。');
    const panelTop=()=>panel.root.position.y+panel.root.getComponent(cc.UITransform).height*panel.root.scale.y/2;
    assert.equal(panelTop(),boot.viewport.map.y+boot.viewport.map.height/2,'a lower-room conversation leaves both actors visible');
    tap('KEY_Z');
    assert.equal(panelTop(),boot.viewport.map.y+boot.viewport.map.height/2,'subpages stay on the same side');
    tap('KEY_X');tap('KEY_X');if(panel.active)tap('KEY_X');
    tap('KEY_J');
    const body = panel.root.children.find(child=>child.name==='PanelBody').getComponent(cc.Label).string;
    assert.match(body,/北岸厂外找回收工/);
    assert.doesNotMatch(body,/原身|南路|研究所/);
    assert.ok(panel.options.some(o=>o.label==='沿旧路找回收工'));
    assert.ok(panel.options.every(o=>!o.detail?.includes('研究所')));
    tap('KEY_X');
    const pos=()=>actor(app).position;
    hold(-1);assert.equal(pos().facing,'west');
    cc.input.emit('plug',{gamepad:{connected:false,deviceId:1}});
    const sequence=app.snapshot.commandSequence;
    for(let i=0;i<12;i++)boot.update(.05);
    assert.equal(app.snapshot.commandSequence,sequence);
    walkFromFatherToDoor(boot,tap);
    tap('ARROW_DOWN');tap('ARROW_DOWN');await settle();
    assert.equal(app.snapshot.map.mapId,'r01_town');
    assert.ok(played.includes('door'));
    boot.updateSettings({sound:false});
    const before=played.length;
    tap('KEY_Z');tap('ARROW_DOWN');tap('KEY_X');boot.save();
    assert.equal(played.length,before);
    assert.ok(JSON.parse(f.store.get('mmw.cocos.v1')).flags.R01_HUNTER_START);
});

function fieldControls(f) {
    const {boot,cc}=f;
    const keys=(...names)=>{for(const name of names){
        const keyCode=cc.KeyCode[name];assert.notEqual(keyCode,undefined,name);
        cc.input.emit('down',{keyCode});cc.input.emit('up',{keyCode});
    }};
    const hold=(x=0,y=0,button='')=>{
        const gamepad={connected:true,deviceId:4,dpad:{getValue:()=>({x,y})},leftStick:{getValue:()=>({x:0,y:0})}};
        for(const key of ['North','South','East','West','L1','R1','Start']) gamepad['button'+key]={getValue:()=>Number(button===key)};
        cc.input.emit('pad',{gamepad});
    };
    const press=(...commands)=>{for(const key of commands){
        const [x,y]=({left:[-1,0],right:[1,0],up:[0,1],down:[0,-1]})[key]||[0,0];
        hold(x,y,key);hold(x,y,key);hold();
    }};
    const node=name=>boot.panel.root.children.find(child=>child.name===name);
    const label=name=>node(name).getComponent(cc.Label).string;
    return {node,label,keys,hold,press};
}
test('the repair shop chest plays one latch only on first collection, including after a reload', async t=>{
    const f=await bootstrapFixture(), {boot,assets,context}=f;
    t.after(()=>boot.onDestroy());
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {maps}=assets.content, seed=structuredClone(new GameWorld(maps).snapshot());
    const mapId='r01_town_room_father', id='chest.r01.father.crate';
    const hero=seed.ecs.entities.find(row=>row.components.identity?.persistentId==='actor.protagonist').components;
    hero.position={x:8,y:2,mapId,facing:'north'};
    hero.driver.mode='walk';
    seed.map.mapId=mapId;
    assets.sounds={chest:'lid',item:'pickup',confirm:'confirm'};
    assets.textures={'town-atlas':{width:544,height:1870}};
    await f.start(true);
    const {keys}=fieldControls(f);
    const open=async snapshot=>{
        await boot.launchApplication(()=>boot.createApplication(snapshot),'','修理铺');
        boot.effects.played.length=0;
        keys('KEY_E');
        return context.application.snapshot;
    };
    const packed=structuredClone(seed);
    const {inventoryBinCapacity}=require('../.logic-build/simulation/InventoryOwnership');
    const bag=packed.ecs.entities.find(row=>row.components.inventory).components.inventory;
    bag.items=Array.from({length:inventoryBinCapacity},(_,i)=>({
        instanceId:'full.'+i,ownerId:contracts.HERO,templateId:'item.heal'
    }));
    const failed=await open(packed);
    assert.ok(!failed.flags[id]);
    assert.ok(!boot.effects.played.includes('lid') && !boot.effects.played.includes('pickup'));
    const closed=boot.panel.interactionView.portrait.spriteFrame;
    assert.deepEqual({...closed.rect},{x:477,y:1633,width:32,height:32});
    const taken=await open(seed);
    assert.equal(taken.flags[id],true);
    assert.deepEqual(boot.effects.played,['lid']);
    const icon=boot.panel.interactionView.portrait.spriteFrame;
    assert.equal(icon.texture,assets.textures['town-atlas']);
    assert.deepEqual({...icon.rect},{x:307,y:1837,width:32,height:32});
    await open(taken);
    assert.equal(boot.panel.interactionView.portrait.spriteFrame,icon);
    assert.ok(!boot.effects.played.includes('lid') && !boot.effects.played.includes('pickup'));
    boot.settings.sound=false;
    assert.equal((await open(seed)).flags[id],true);
    assert.deepEqual(boot.effects.played,[]);
    boot.settings.sound=true;
    delete assets.sounds.chest;
    await open(seed);
    assert.deepEqual(boot.effects.played,['pickup']);
});
test('the controller writes a custom hero and vehicle name without a mouse, including page switches, held input and cancellation',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    await f.start(true);t.after(()=>boot.onDestroy());
    const {node,label,press,keys,hold}=fieldControls(f);
    f.choose('冒险档案');f.choose('开始新游戏');
    const box=node('PlayerNameInput').getComponent(cc.EditBox);
    const stale=node('EntryKey0');
    assert.equal(label('EntryKey0'),'阿');
    press('down','South','right','South');assert.equal(box.string,'阿岚');
    press('West','R1','South');assert.equal(box.string,'阿途');
    press('R1');assert.equal(label('EntryKey0'),'A');
    hold(1);boot.update(.1);boot.update(.1);boot.update(.1);hold();
    press('South');assert.equal(box.string,'阿途D');
    for(const size of [[393,852],[852,393],[1280,720]]){
        cc.screen.windowSize={width:size[0],height:size[1]};boot.update(.016);
        const panel=boot.panel.root,area=panel.getComponent(cc.UITransform);
        for(const key of panel.children.filter(n=>/^Entry(Key|Action)|^ConfirmName|^Name(Left|Right)/.test(n.name))){
            const dim=key.getComponent(cc.UITransform);
            assert.ok(Math.abs(key.position.x)+dim.width/2<=area.width/2,key.name);
            assert.ok(Math.abs(key.position.y)+dim.height/2<=area.height/2,key.name);
        }
        assert.equal(box.string,'阿途D');assert.equal(label('EntryKey0'),'A');
    }
    box.focused=true;keys('KEY_X','KEY_A','ARROW_DOWN','PAGE_DOWN','KEY_Z','SPACE','BACKSPACE','ENTER');
    assert.equal(box.string,'阿途D');assert.equal(label('EntryKey0'),'A');assert.equal(boot.panel.enteringName,true);
    box.focused=false;box.string='甲乙丙丁戊己庚🚙';press('South');
    assert.match(label('RenameHint'),/最多 8/);assert.equal(Array.from(box.string).length,8);
    press('West');assert.equal(box.string,'甲乙丙丁戊己庚');
    press('South','Start');await settle();
    const app=f.context.application;
    assert.equal(app.snapshot.heroName,'甲乙丙丁戊己庚D');
    stale.emit('end');assert.equal(boot.panel.active,false);
    const tank=()=>app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    const seq=app.snapshot.commandSequence;
    keys('KEY_I');f.choose('为战车命名');
    const car=node('VehicleNameInput').getComponent(cc.EditBox);
    assert.equal(car.string,'归途');press('right');assert.equal(car.string,'铁豆');
    press('East');assert.equal(tank().name||'归途','归途');assert.equal(app.snapshot.commandSequence,seq);
    f.choose('为战车命名');press('up','left','South','up','South','Start');
    assert.equal(Array.from(tank().name).length,1);
    assert.equal(app.snapshot.commandSequence,seq+1);
});
test('hunter commands fit beside the party or stack in portrait, and buffer a single grid tap', async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const app=f.context.application;
    const label=(n,key)=>n.children.find(child=>child.name===key).getComponent(cc.Label).string;
    assert.ok(boot.commandBadge.active && !boot.headerPlate.active);
    boot.commandBadge.children.find(n=>n.name==='QuickCommands').emit('end');
    for (const [width,height] of [[1280,720],[960,720],[740,420],[390,844],[320,480]]) {
        cc.screen.windowSize={width,height};boot.update(.02);
        const menu=boot.panel.root, party=menu.children.find(n=>n.name==='FieldParty');
        assert.equal(label(party,'PartyName0'),'灰雀');
        assert.equal(label(party,'PartyMeter0'),'HP 80/80');
        assert.ok(!party.children.some(n=>n.name==='PartyName1'));
        const scale=menu.scale.x, map=boot.viewport.map;
        const rect=n=>{
            const t=n.getComponent(cc.UITransform);
            const x=menu.position.x+(n===menu?0:n.position.x*scale),y=menu.position.y+(n===menu?0:n.position.y*scale);
            assert.ok(Math.abs(x-map.x)+t.width*scale/2<=map.width/2+.01);
            assert.ok(Math.abs(y-map.y)+t.height*scale/2<=map.height/2+.01);
            return {x,y,w:t.width*scale,h:t.height*scale};
        };
        const a=rect(menu),b=rect(party);
        assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2 || Math.abs(a.y-b.y)>=(a.h+b.h)/2);
    }
    tap('DIGIT_6');
    assert.match(label(boot.panel.root,'PanelBody'),/随身 4 件.*车载 2 件（领车后取用）/);
    assert.ok(boot.panel.options.every(o=>!o.label.includes('PAG40')));
    tap('KEY_X');tap('KEY_X');boot.update(.1);
    boot.commandBadge.children.find(n=>n.name==='QuickControls').emit('end');
    assert.ok(boot.headerPlate.active && boot.exploration.active);
    tap('KEY_X');
    walkFromFatherToDoor(boot,tap);
    tap('ARROW_DOWN');tap('ARROW_DOWN');await settle();
    assert.equal(app.snapshot.map.mapId,'r01_town');
    boot.update(.3);
    const start=actor(app).position.y;
    tap('ARROW_DOWN');tap('ARROW_DOWN');tap('ARROW_DOWN');
    assert.equal(actor(app).position.y,start+1);
    for(let frame=0;frame<24;frame++)boot.update(1/60);
    assert.equal(actor(app).position.y,start+2,'several taps during a stride queue at most one step');
    tap('ARROW_DOWN');tap('ARROW_DOWN');tap('KEY_Z');boot.update(.35);tap('KEY_X');boot.update(.35);
    assert.equal(actor(app).position.y,start+3,'opening commands clears a buffered step');
});

test('hunter direction inputs turn briefly, resume immediately after walls and discard canceled touch steps', async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content.maps.r01_world.walk[4*12+5]=0;
    await f.start();
    const save=structuredClone(f.context.application.save());
    Object.assign(save.flags,{R01_HUNTER_START:true,R01_HOME:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    const hero=save.ecs.entities.find(e=>e.components.identity.persistentId===contracts.HERO).components;
    Object.assign(hero.position,{x:4,y:4,facing:'east'});
    hero.driver.mode='walk';
    await boot.launchApplication(()=>boot.createApplication(save),'','测试步行');
    const app=f.context.application, pos=()=>actor(app).position;
    const key=(action,name)=>cc.input.emit(action,{keyCode:cc.KeyCode[name]});
    const tap=name=>{key('down',name);key('up',name);};
    const tick=n=>{for(let i=0;i<n;i++)boot.update(1/60);};

    key('down','ARROW_RIGHT');
    assert.equal(pos().x,4);
    const blocked=app.snapshot.commandSequence;
    tick(6);
    assert.equal(app.snapshot.commandSequence,blocked,'held wall inputs are throttled');
    key('down','ARROW_UP');
    assert.equal(pos().facing,'north');
    tick(2);assert.equal(pos().y,4);
    tick(1);assert.equal(pos().y,3,'a new direction only waits for the brief turn window');
    key('up','ARROW_UP');key('up','ARROW_RIGHT');
    tap('ARROW_LEFT');
    assert.equal(pos().facing,'west');
    assert.equal(pos().x,4,'a quick tap can face a target without moving');
    tap('ARROW_LEFT');
    tick(11);assert.equal(pos().x,4);
    tick(1);assert.equal(pos().x,3,'one queued step survives a normal key release');

    const west=boot.exploration.children.find(node=>node.name==='Movewest');
    const touch={getID:()=>7};
    west.emit('start',touch);west.emit('cancel',touch);
    tick(15);
    assert.equal(pos().x,3,'a canceled touch must not replay its queued step');
    key('down','ARROW_LEFT');assert.equal(pos().x,2);
    boot.panel.show('暂停','');
    tick(1);boot.panel.close();
    tick(15);
    assert.equal(pos().x,2,'a key held into a modal stays silent until released');
    key('up','ARROW_LEFT');
    tap('ARROW_LEFT');assert.equal(pos().x,1);
    tick(12);
    app.send({type:'Move',direction:'east'});
    tap('ARROW_RIGHT');
    tick(11);assert.equal(pos().x,2,'an assisted step keeps the same handoff to manual control');
    tick(1);assert.equal(pos().x,3);
});

async function hunterInput(t,mode='walk',minSteps=1000,tableId) {
    const f=await bootstrapFixture(), {boot,cc}=f;
    f.assets.content.maps.r01_world.encounterRules.minSteps=minSteps;
    if(tableId)f.assets.content.maps.r01_world.encounterZones[0].tableId=tableId;
    t.after(()=>boot.onDestroy());
    await f.start();
    const save=structuredClone(f.context.application.save());
    Object.assign(save.flags,{R01_HUNTER_START:true,R01_HOME:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    for(const {components:c} of save.ecs.entities) {
        if(c.position) Object.assign(c.position,{x:2,y:4,facing:'east'});
        if(c.driver) c.driver.mode=mode;
    }
    await boot.launchApplication(()=>boot.createApplication(save),'','测试逐格输入');
    const key=(action,name)=>cc.input.emit(action,{keyCode:cc.KeyCode[name]});
    const tap=name=>{key('down',name);key('up',name);};
    const tick=(frames,fps=60)=>{for(let i=0;i<frames;i++)boot.update(1/fps);};
    return {...f,key,tap,tick,pos:()=>actor(f.context.application).position};
}

test('investigation opens the garage crate, offers a cancellable dig and allows boarding before the main handover',async t=>{
    const f=await bootstrapFixture(), {boot}=f;
    t.after(()=>boot.onDestroy());
    const runtime='../assets/resources/gameplay/v1/';
    f.assets.content=require(runtime+'region01.json');
    const manifest=require(runtime+'world-chunks.json');
    f.assets.worldChunks={manifest,async load(key){
        return {chunk:require(runtime+manifest.chunks[key]+'.json'),release(){}};
    }};
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const panel=boot.panel,{keys,label}=fieldControls(f);
    const loadAt=async(mapId,x,y,facing)=>{
        const save=structuredClone(f.context.application.save());
        save.map.mapId=mapId;
        Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x,y,facing});
        await boot.launchApplication(()=>boot.createApplication(save),'','从临时进度继续');
        await settle();
    };
    const finish=()=>{
        for(let i=0;i<8 && panel.interactionActive;i++) keys('KEY_Z');
        assert.equal(panel.interactionActive,false);
    };
    const current=()=>f.context.application.snapshot;
    const probeCount=()=>current().ecs.entities.find(e=>e.components.inventory).components.inventory.items
        .filter(item=>item.templateId==='item.r01.salvage_probe').length;
    const car='vehicle.workshop.sandlark',site='salvage.r01.sandlark';
    await loadAt('r01_town_room_father',8,2,'north');
    const before=probeCount();
    keys('KEY_Z');assert.equal(panel.options[panel.focus].label,'调查');
    assert.match(label('CommandDetail'),/旧木箱/);
    keys('KEY_Z');finish();assert.equal(panel.active,false);
    assert.equal(probeCount(),before+1);
    assert.match(boot.hintLabel.string,/手记.*战车名册.*沙脊/);
    keys('KEY_J');f.choose('战车名册');f.choose('02　沙脊');
    assert.match(label('PanelBody'),/东四格.*南四格/);
    keys('KEY_X','KEY_X','KEY_X');
    keys('KEY_E');finish();assert.equal(probeCount(),before+1);
    await loadAt('r01_world',71,55,'east');
    keys('KEY_Z');f.choose('调查');
    assert.equal(panel.active,false);
    assert.match(boot.message,/什么也没发现/);
    await loadAt('r01_world',72,55,'south');
    const beforeDig=structuredClone(f.context.application.save());
    keys('KEY_Z');assert.equal(label('CommandDetail'),'调查脚下');
    keys('KEY_Z');finish();assert.match(panel.options[0].label,/挖出并登记/);
    f.choose('稍后再挖');assert.ok(!current().flags[site]);
    if(panel.active)keys('KEY_X');
    keys('KEY_Z');f.choose('道具');f.choose('探测仪');
    assert.equal(panel.options[panel.focus].label,'调查脚下');
    assert.match(label('PanelBody'),/脚下/);
    keys('KEY_Z');finish();keys('KEY_Z');
    assert.equal(current().flags[site],true);
    const parked=current().ecs.entities.find(e=>e.components.identity.persistentId===car).components.position;
    assert.equal(Math.abs(parked.x-72)+Math.abs(parked.y-55),1);
    assert.ok(panel.enteringName);
    keys('KEY_X','KEY_V');
    assert.equal(actor(f.context.application).driver.vehicleId,car);
    assert.equal(actor(f.context.application).driver.mode,'drive');
    assert.ok(!current().flags.R01_FIRST_TANK && !current().flags.R01_HUNTER_BOARDED);
    const save=structuredClone(f.context.application.save());
    await boot.launchApplication(()=>boot.createApplication(save),'','读档后继续驾驶');
    await settle();
    assert.equal(actor(f.context.application).driver.vehicleId,car);
    keys('KEY_V','KEY_V');
    assert.equal(actor(f.context.application).driver.mode,'drive');

    // In a different run the first car may already be parked on the signal.
    const driver=beforeDig.ecs.entities.find(row=>row.components.driver).components;
    driver.driver.mode='drive';
    const first=beforeDig.ecs.entities.find(row=>row.components.identity?.persistentId===driver.driver.vehicleId).components;
    first.position={...driver.position};
    Object.assign(beforeDig.flags,{R01_FIRST_TANK:true,R01_HUNTER_BRIEFED:true,R01_HUNTER_BOARDED:true});
    await boot.launchApplication(()=>boot.createApplication(beforeDig),'','驾车探测');
    keys('KEY_Z');f.choose('道具');f.choose('探测仪');
    assert.match(label('PanelBody'),/脚下.*\n先下车/);
    assert.ok(!panel.options.some(row=>row.label==='调查脚下'));
    assert.ok(!current().flags[site]);
    assert.equal(actor(f.context.application).driver.mode,'drive');
});

test('inspection separates the pump infirmary from the buried parcel and keeps E, X and touch consistent',async t=>{
    const f=await bootstrapFixture(), {boot}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('小泵');
    const save=structuredClone(f.context.application.save());
    f.assets.sounds={item:'pickup',chest:'lid'};
    const mapId='r02_tideworks',cache='cache.freight.c7';
    save.map.mapId=mapId;
    const hero=save.ecs.entities.find(e=>e.components.driver).components;
    Object.assign(hero.position,{mapId,x:11,y:3,facing:'west'});
    hero.actor.hp-=10;
    await boot.launchApplication(()=>boot.createApplication(save),'','回潮堤站');
    await settle();
    const app=f.context.application, {keys,label,press,node}=fieldControls(f), panel=boot.panel;
    const before=app.snapshot, bag=()=>app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.items;
    const finish=()=>{for(let i=0;i<10 && panel.interactionActive;i++) keys('KEY_Z');};
    keys('KEY_Z');
    assert.equal(label('CommandDetail'),'选择调查地点　2 处');
    keys('KEY_Z');
    assert.deepEqual(panel.options.map(o=>o.label),['脚下　埋藏物','前方　堤站急救铺']);
    assert.ok(!JSON.stringify(panel.options).includes('油布包'));
    press('down','East');
    assert.equal(panel.options[panel.focus].label,'调查');
    keys('KEY_X','KEY_E');
    assert.equal(label('PanelTitle'),'调查哪里？');
    keys('KEY_X');
    assert.equal(panel.active,false);
    assert.deepEqual(app.snapshot,before);
    keys('KEY_E');
    const old=node('FieldRow1');
    old.emit('end');old.emit('end');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(actor(app).actor.hp,hero.actor.maxHp);
    assert.ok(!app.snapshot.flags[cache]);
    finish();if(panel.active)keys('KEY_X');
    keys('KEY_Z','KEY_Z');
    assert.equal(panel.options[panel.focus].label,'脚下　埋藏物');
    boot.effects.played.length=0;
    press('South');
    assert.deepEqual(boot.effects.played,['pickup']);
    assert.ok(app.snapshot.flags[cache]);
    assert.equal(bag().filter(i=>i.templateId==='item.fc.c7').length,1);
    finish();
    keys('KEY_Z');
    assert.match(label('CommandDetail'),/堤站急救铺/);
    keys('KEY_Z');
    assert.ok(panel.interactionActive,'only one object remains, so there is no extra menu');
    assert.equal(bag().filter(i=>i.templateId==='item.fc.c7').length,1);

    // A scan on this same square should neither select the shop nor heal the hero.
    const probed=structuredClone(before);
    probed.ecs.entities.find(e=>e.components.inventory).components.inventory.items.push({
        instanceId:'near.clinic',templateId:'item.r01.salvage_probe'
    });
    await boot.launchApplication(()=>boot.createApplication(probed),'','堤站探测');
    const scanApp=f.context.application;
    keys('KEY_Z');f.choose('道具');f.choose('探测仪');
    assert.equal(panel.options[panel.focus].label,'调查脚下');
    assert.ok(!scanApp.snapshot.flags[cache]);
    f.choose('地图定位');keys('KEY_X');
    assert.equal(panel.options[panel.focus].label,'调查脚下');
    boot.effects.played.length=0;
    const scanSequence=scanApp.snapshot.commandSequence;
    const inspect=node('FieldRow0');
    inspect.emit('end');inspect.emit('end');
    assert.equal(scanApp.snapshot.commandSequence,scanSequence+1);
    assert.deepEqual(boot.effects.played,['pickup']);
    assert.equal(actor(scanApp).actor.hp,hero.actor.hp);
    assert.ok(scanApp.snapshot.flags[cache]);
});

test('the salvage probe opens the marked square and returning through map and kit screens never rescans',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const saved=structuredClone(f.context.application.save());
    const map=f.assets.content.maps.r02_tideworks, spot=map.objects.find(o=>o.buried);
    saved.flags['bounty.r02.dry_pump.seen']=true;
    const hero=saved.ecs.entities.find(e=>e.components.driver).components;
    saved.map.mapId=map.id;
    Object.assign(hero.position,{mapId:map.id,x:spot.x,y:spot.y-1,facing:'south'});
    saved.ecs.entities.find(e=>e.components.inventory).components.inventory.items.push({templateId:'item.r01.salvage_probe',instanceId:'probe'});
    await boot.launchApplication(()=>boot.createApplication(saved),'','试用探测仪');
    const app=f.context.application, panel=boot.panel;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const text=name=>panel.root.children.find(n=>n.name===name).getComponent(cc.Label).string;
    tap('KEY_M');assert.ok(!panel.options.some(r=>r.label===spot.label));tap('KEY_X');
    const seq=app.snapshot.commandSequence;
    tap('KEY_J');f.choose('赏金追踪');f.choose('拒水旧泵');f.choose('定位猎区');f.choose('记住赏金路线');
    for(let i=0;i<4;i++)tap('KEY_X');
    tap('KEY_Z');f.choose('道具');f.choose('探测仪');
    assert.equal(panel.options[panel.focus].label,'地图定位');
    assert.match(text('PanelBody'),/南侧约 1 格/);
    assert.ok(panel.sheet.height<300);
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    panel.setViewport(creatorViewportFor(1280,720));
    assert.ok(panel.root.position.x+panel.sheet.width/2<0,'probe leaves the hunter visible');
    panel.setViewport(creatorViewportFor(390,844));
    assert.equal(panel.root.position.x,0);
    assert.ok(panel.root.position.y+panel.sheet.height/2<0);
    assert.equal(panel.options[panel.focus].label,'地图定位');
    assert.equal(app.snapshot.commandSequence,seq+1);
    panel.setViewport(creatorViewportFor(1280,720));
    assert.match(text('FieldHelp'),/1–2 直选/);
    tap('KEY_Z');
    assert.equal(panel.options[panel.focus].label,spot.label);
    assert.ok(text('MapScope').includes(spot.label+'　('+spot.x+', '+spot.y+')'));
    assert.equal(text('MapListTitle'),'地标目录 · 由近及远');
    assert.ok(!panel.root.children.some(n=>n.name==='MapTrack'));
    tap('KEY_X');assert.equal(panel.options[panel.focus].label,'地图定位');
    tap('KEY_X');assert.ok(panel.options.some(r=>r.label==='探测仪'));
    tap('KEY_X');tap('KEY_X');
    assert.equal(app.snapshot.commandSequence,seq+1);
    tap('KEY_M');assert.match(text('MapTrack'),/取消追踪/);assert.match(text('MapScope'),/拒水旧泵.*橙点为步行搜寻范围/);
    assert.equal(text('MapCoordinates'+panel.focus),'猎区');
    f.choose('取消追踪');tap('KEY_X');
    tap('KEY_M');assert.ok(panel.options.some(r=>r.label===spot.label));tap('KEY_X');
    tap('ARROW_DOWN');boot.update(.3);tap('KEY_Z');
    assert.equal(panel.options[panel.focus].label,'调查');
    tap('KEY_Z');
    assert.equal(app.snapshot.flags[spot.id],true);
    for(let i=0;i<6&&panel.interactionActive;i++)tap('KEY_Z');
    assert.ok(!app.currentUpdate.nearby.some(o=>o.id===spot.id));
    if(panel.active){
        assert.notEqual(panel.options[panel.focus]?.label,'调查');
        tap('KEY_X');
    }
    tap('KEY_M');assert.ok(panel.surveying);
    assert.ok(!panel.options.some(r=>r.label===spot.label));
    tap('KEY_X');tap('KEY_Z');f.choose('道具');f.choose('探测仪');
    assert.match(text('PanelBody'),/没有埋藏物/);
    assert.ok(panel.sheet.height<180);
    assert.match(text('FieldContinue'),/返回　Z \/ X/);
    tap('KEY_Z');assert.ok(panel.options.some(r=>r.label==='探测仪'));

    // From the other side, the panel leaves both the hero and the western signal clear.
    tap('KEY_X');tap('KEY_X');
    assert.ok(boot.canExplore());
    const east=structuredClone(saved);
    Object.assign(east.ecs.entities.find(e=>e.components.driver).components.position,{x:spot.x+3,y:spot.y-1});
    await boot.launchApplication(()=>boot.createApplication(east),'','从东侧探测');
    tap('KEY_Z');f.choose('道具');f.choose('探测仪');
    assert.match(text('PanelBody'),/西 3 格，南 1 格/);
    assert.ok(panel.root.position.x-panel.sheet.width/2>0);
});

test('the two touch rows fill their width before and after obtaining a tank without shifting the D-pad',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    boot.toggleControls();
    const initial=boot.frame;
    const received={...initial,snapshot:{...initial.snapshot,flags:{...initial.snapshot.flags,R01_FIRST_TANK:true}}};
    const layout=hasTank=>{
        boot.frame=hasTank ? received : initial;
        boot.refresh();
        boot.showFieldHint('提示');boot.update(1/60);
        assert.ok(boot.exploration.active);
        const rect=node=>{
            const {width,height}=node.getComponent(cc.UITransform),{x,y}=node.position;
            return {x,y,l:x-width/2,r:x+width/2,t:y+height/2,b:y-height/2};
        };
        const controls=boot.fieldActions.filter(a=>a.label.node.active);
        const rows=controls.map(a=>{
            assert.ok(a.plate.active);
            const plate=rect(a.plate),label=rect(a.label.node);
            assert.ok(plate.x===label.x&&plate.y===label.y&&label.l>=plate.l&&label.r<=plate.r);
            return plate;
        });
        const top=rows.filter(a=>a.y===rows[0].y),bottom=rows.filter(a=>a.y<rows[0].y);
        assert.equal(top.length,hasTank?4:3);assert.equal(bottom.length,3);
        assert.equal(top[0].l,bottom[0].l);
        assert.ok(Math.abs(top.at(-1).r-bottom.at(-1).r)<.01);
        const pad=boot.directionButtons.map(a=>rect(a.plate));
        for(const row of [top,bottom]){
            assert.ok(row.at(-1).r<Math.min(...pad.map(b=>b.l)));
            for(let i=1;i<row.length;i++)assert.ok(Math.abs(row[i].l-row[i-1].r-6)<.01);
        }
        assert.ok(rect(boot.hintPlate).b>=Math.max(...pad.map(a=>a.t),top[0].t)+6);
        assert.ok(top[0].b>bottom[0].t);
        return {pad,bottom};
    };
    for(const [width,height] of [[1280,720],[740,420],[390,844],[320,480]]){
        cc.screen.windowSize={width,height};boot.update(.01);
        const before=layout(false);
        assert.deepEqual(layout(true),before);
        assert.deepEqual(layout(false),before);
    }
});

test('field shortcut keys and touch controls play a single cue for each open and close, including mute',async t=>{
    const {boot,assets,context,key,tap}=await hunterInput(t);
    assets.sounds={confirm:'confirm',cancel:'cancel',deny:'deny'};
    const cues=boot.effects.played, sequence=context.application.snapshot.commandSequence;
    const check=(open,close)=>{
        cues.length=0;
        open();assert.equal(boot.panel.active,true);assert.deepEqual(cues,['confirm']);
        close();assert.equal(boot.panel.active,false);assert.deepEqual(cues,['confirm','cancel']);
    };
    for(const [open,close] of [['I','X'],['M','M'],['J','X'],['T','T'],['Q','Q'],['Z','X']]){
        check(()=>{key('down','KEY_'+open);key('down','KEY_'+open);key('up','KEY_'+open);},()=>tap('KEY_'+close));
    }
    cues.length=0;
    boot.toggleControls();assert.deepEqual(cues,['confirm']);
    for(const name of ['菜单 Q','整备 I','地图 M','手记 J']){
        const label=boot.fieldActions.find(r=>r.label.string===name).label;
        check(()=>label.node.emit('end'),()=>tap('KEY_X'));
    }
    check(()=>boot.menus['状态'].node.emit('end'),()=>tap('KEY_T'));
    cues.length=0;
    tap('KEY_Z');tap('DIGIT_8');tap('KEY_X');tap('KEY_X');
    assert.deepEqual(cues,['confirm','confirm','cancel','cancel']);
    boot.settings.sound=false;cues.length=0;
    tap('KEY_M');tap('KEY_M');boot.toggleControls();tap('KEY_X');
    assert.deepEqual(cues,[]);
    assert.equal(context.application.snapshot.commandSequence,sequence);
});

test('doorway arrival keeps only the latest new press and never carries a held departure key',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const app=f.context.application;
    app.scenes.port.animatePassages=true;
    const key=(action,name)=>cc.input.emit(action,{keyCode:cc.KeyCode[name]});
    const tap=name=>{key('down',name);key('up',name);};
    const crossing=async (direction,onArrival)=>{
        let seen=false;
        const off=app.subscribeUpdates(u=>{
            if(!seen&&u.scene.passage?.phase==='arrival') {
                seen=true;onArrival();boot.update(1/60);
            }
        });
        tap(direction);key('down',direction);
        assert.equal(app.currentUpdate.scene.passage.phase,'departure');
        tap('KEY_M');
        assert.equal(await app.completeSceneTransition(),true);
        off();
        assert.ok(seen);
        assert.equal(boot.panel.active,false);
        for(let i=0;i<32;i++)boot.update(1/60);
        key('up',direction);
    };
    walkFromFatherToDoor(boot,tap);
    await crossing('ARROW_DOWN',()=>{tap('ARROW_LEFT');tap('KEY_Z');});
    assert.equal(boot.panel.active,true);
    assert.deepEqual(actor(app).position,{mapId:'r01_town',x:8,y:22,facing:'south'});
    tap('KEY_X');
    await crossing('ARROW_UP',()=>tap('ARROW_LEFT'));
    assert.equal(boot.panel.active,false);
    assert.deepEqual(actor(app).position,{mapId:'r01_town_room_father',x:5,y:6,facing:'west'});
    await crossing('ARROW_DOWN',()=>key('down','ARROW_DOWN'));
    assert.deepEqual(actor(app).position,{mapId:'r01_town',x:8,y:22,facing:'south'});
    await crossing('ARROW_UP',()=>{key('up','ARROW_UP');tap('ARROW_UP');});
    assert.deepEqual(actor(app).position,{mapId:'r01_town_room_father',x:5,y:5,facing:'north'});
});

test('South Bank tents animate both ways, keep held keys outside and restore the travelling crew at either door',async t=>{
    const {driveCrewToDune,crew,fleet,byId}=require('./helpers/crew-journey.cjs');
    const trip=driveCrewToDune();
    trip.cross('r01_world');trip.travel(58,79);
    trip.act({type:'Party',action:'formation',mode:'walk'});
    trip.act({type:'Face',direction:'north'});
    const seed=structuredClone(trip.snapshot());
    const signal='probe.salvage.r01.sandlark';
    seed.flags[signal]=true; // simulate an earlier signal, without digging up the tank
    const f=await bootstrapFixture(),{boot,cc,assets,context}=f;
    t.after(()=>boot.onDestroy());
    const runtime='../assets/resources/gameplay/v1/';
    assets.content=require(runtime+'region01.json');
    assets.sounds={door:'door'};
    const manifest=require(runtime+'world-chunks.json');
    assets.worldChunks={manifest,async load(key){
        return {chunk:require(runtime+manifest.chunks[key]+'.json'),release(){}};
    }};
    await f.start(true);
    await boot.launchApplication(()=>boot.createApplication(seed),'','南岸');
    const state=()=>context.application.snapshot;
    const pos=(id=crew[0])=>byId(state(),id).position;
    const key=(action,k)=>cc.input.emit(action,{keyCode:cc.KeyCode[k]});
    const tick=(n=15)=>{for(let i=0;i<n;i++)boot.update(1/60);};
    const tap=k=>{key('down',k);key('up',k);tick();};
    const step=d=>tap('ARROW_'+d);
    const doors=()=>boot.effects.played.filter(e=>e==='door').length;
    async function cross(k,expected,x,y,facing){
        const app=context.application;
        app.scenes.port.animatePassages=true;
        const count=doors(),before={...pos()};
        key('down',k);
        const passage=app.currentUpdate.scene.passage;
        assert.equal(passage?.phase,'departure',JSON.stringify([pos(),k,boot.message]));
        if(expected==='r01_camp_south'){
            assert.equal(passage.from.y,before.y);
            assert.ok(passage.to.y<before.y);
        }
        tap('KEY_M');
        assert.ok(await app.completeSceneTransition());
        key('down',k);tick(45);key('up',k);
        assert.deepEqual(pos(),{mapId:expected,x,y,facing});
        assert.equal(boot.panel.active,false);
        assert.equal(boot.panel.interactionActive,false);
        assert.equal(doors(),count+1);
        assert.equal(state().flags[signal],true);
        for(const [i,id] of crew.entries()){
            assert.equal(pos(id).mapId,expected);
            if(i)assert.ok(crew.slice(0,i).some(other=>
                Math.abs(pos(other).x-pos(id).x)+Math.abs(pos(other).y-pos(id).y)===1),
                'no companion may appear beyond a tent wall');
        }
        for(const id of fleet)assert.deepEqual(byId(state(),id),byId(seed,id));
    }
    step('UP');
    step('RIGHT');step('RIGHT');step('RIGHT');
    assert.equal(pos().x,60);assert.equal(pos().mapId,'r01_world');
    step('LEFT');step('LEFT');step('LEFT');step('UP');
    assert.deepEqual(pos(),{mapId:'r01_world',x:58,y:78,facing:'north'});
    tap('KEY_Z');
    assert.equal(boot.panel.options[boot.panel.focus].label,'调查');
    await cross('KEY_Z','r01_camp_south',3,8,'north');
    const first='mmw.cocos.v1',inside=state();
    assert.equal(boot.save(first),true);
    boot.showTitle();
    await boot.load(false,first);
    assert.deepEqual(state().returnPoints,inside.returnPoints);
    assert.deepEqual(state().random,inside.random);
    for(const id of crew)assert.deepEqual(byId(state(),id),byId(inside,id));
    const changeDoor=(direction,positions)=>{
        step('UP');step(direction);
        for(let i=0;i<6;i++)step(direction);
        assert.deepEqual(crew.map(id=>pos(id).x),positions);
        step('DOWN');step('DOWN');
    };
    changeDoor('RIGHT',[9,8,7]);
    await cross('ARROW_DOWN','r01_world',60,78,'south');
    assert.equal(state().map.safeDistance,2);
    step('UP');
    await cross('KEY_E','r01_camp_south',9,8,'north');
    changeDoor('LEFT',[3,4,5]);
    await cross('ARROW_DOWN','r01_world',58,78,'south');
    assert.deepEqual(state().random,inside.random);
    boot.battleView.releaseConfirm=source=>assert.equal(source,cc.KeyCode.ARROW_DOWN);
    for(let n=0;n<40 && !state().battle;n++)step('DOWN');
    assert.ok(state().battle,'encounters must resume outside the village');
});

test('arrival input expires on cancel, app hide, controller removal or a newer field action', async t=>{
    const {boot,cc,tap,tick,pos}=await hunterInput(t);
    const arrival=fn=>{
        const frame=boot.frame;
        boot.frame={...frame,scene:{...frame.scene,busy:true,passage:{phase:'arrival',mapId:frame.snapshot.map.mapId}}};
        fn();
        boot.frame=frame;
    };
    const pad=x=>{
        const gamepad={connected:true,deviceId:5,dpad:{getValue:()=>({x,y:0})},leftStick:{getValue:()=>({x:0,y:0})}};
        for(const button of ['South','East','West','North','Start','L1','R1'])gamepad['button'+button]={getValue:()=>0};
        cc.input.emit('pad',{gamepad});
    };
    arrival(()=>{tap('KEY_Z');tap('KEY_X');});tick(1);
    assert.equal(boot.panel.active,false);
    arrival(()=>{tap('ARROW_RIGHT');cc.game.emit('hide');});tick(15);
    assert.equal(pos().x,2);
    arrival(()=>{pad(1);pad(0);cc.input.emit('plug',{gamepad:{connected:false,deviceId:5}});});tick(15);
    assert.equal(pos().x,2);
    arrival(()=>tap('KEY_Z'));tap('ARROW_UP');tick(15);
    assert.equal(boot.panel.active,false);
    assert.equal(pos().facing,'north');
    arrival(()=>{pad(1);pad(0);});tick(15);
    assert.equal(pos().facing,'east');
    assert.equal(pos().x,2);
    arrival(()=>{pad(1);pad(0);});tick(32);
    assert.equal(pos().x,3);
});

test('Creator journal leads to a witness after payout, keeps the map leg stable, then restores the topic',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const target=fieldBounties.find(b=>b.label==='油皮甲螺');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const save=structuredClone(f.context.application.save()),mapId='r01_pine_room_tools';
    save.flags[target.id+'.seen']=true;
    save.rewards[target.id]='claimed';
    save.map.mapId=mapId;
    Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x:3,y:6,facing:'north'});
    await boot.launchApplication(()=>boot.createApplication(save),'','走到柜台');
    const {panel}=boot,{keys,label,node}=fieldControls(f),before=f.context.application.snapshot;
    keys('KEY_J');f.choose('赏金追踪');f.choose(target.label);
    assert.deepEqual(panel.options.map(o=>o.label),['查看口信','找报信人']);
    f.choose('找报信人');
    assert.match(label('MapScope'),/松原工具店店员.*站位 \(3, 4\).*朝北按 E 交谈/);
    assert.match(label('MapListTitle'),/步行2格.*北/);
    const stale=node('MapTrack');
    assert.match(label('MapTrack'),/记住找人路线/);
    stale.emit('end');
    assert.match(label('MapTrack'),/取消追踪/);
    for(const [width,height] of [[390,844],[844,390],[1280,720]]){
        cc.screen.windowSize={width,height};boot.update(.016);
        assert.match(label('MapListTitle'),/步行2格/);
        assert.ok(node('MapSurvey').getComponent(cc.UITransform).height>60);
        const pin=node('MapTrack'),close=node('FieldClose');
        assert.ok(pin.position.x+pin.getComponent(cc.UITransform).width/2 < close.position.x-close.getComponent(cc.UITransform).width/2);
    }
    keys('SPACE','ARROW_UP','KEY_X','KEY_X');
    assert.equal(panel.options[panel.focus].label,'找报信人');
    keys('KEY_X','KEY_X','KEY_X','KEY_M');
    assert.match(label('MapTrack'),/取消追踪/);
    assert.match(label('MapScope'),/站位 \(3, 4\)/);
    assert.deepEqual(f.context.application.snapshot,before);
    keys('KEY_M','ARROW_UP');boot.update(.3);
    keys('KEY_M');assert.match(label('MapListTitle'),/步行1格.*北/);
    f.choose('取消追踪');
    stale.emit('end');
    keys('KEY_M','KEY_M');
    assert.equal(node('MapTrack'),undefined);
    keys('KEY_M','KEY_J');f.choose('赏金追踪');f.choose(target.label);
    f.choose('找报信人');f.choose('记住找人路线');
    keys('KEY_X','KEY_X','KEY_X','KEY_X');
    assert.equal(boot.mapTrail.target.id,target.id);
    const previous=f.context.application;
    await boot.launchApplication(()=>boot.createApplication(save),'','读档');
    assert.notEqual(f.context.application,previous);
    keys('KEY_M');
    assert.equal(node('MapTrack'),undefined);
});
test('a personal bounty enquiry shows the named hunter first and returns to the same shop topic without a command',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const target=fieldBounties.find(b=>b.label==='灰翅蚀蛾');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const save=structuredClone(f.context.application.save()),mapId='r01_town_room_tools';
    save.flags[target.id+'.seen']=true;
    save.map.mapId=mapId;
    Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x:4,y:5,facing:'north'});
    await boot.launchApplication(()=>boot.createApplication(save),'','测试打听通缉');
    const {keys}=fieldControls(f),{panel}=boot;
    const label=name=>panel.interactionNode.children.find(n=>n.name===name).getComponent(cc.Label).string;
    keys('KEY_Z','KEY_Z');
    f.choose('打听消息');
    const before=f.context.application.snapshot;
    const topic='追查 · '+target.label;
    f.choose(topic);
    assert.equal(label('InteractionTitle'),'灰雀');
    assert.equal(label('InteractionBody'),target.report.questions.tracking);
    const mapKey=()=>panel.interactionNode.children.find(n=>n.name==='InteractionRoute');
    assert.equal(mapKey().active,false);
    keys('KEY_M','KEY_Z');
    assert.equal(label('InteractionBody'),target.report.tracking);
    assert.match(label('InteractionTitle'),/工具店店员/);
    assert.match(label('InteractionRoute'),/猎区路线.*M/);
    const route=mapKey();
    const controls=fieldControls(f);
    for(const [action,backKey] of [[()=>keys('KEY_M'),'KEY_M'],[()=>controls.press('Start'),'KEY_X'],[()=>mapKey().emit('end'),'KEY_X']]){
        action();
        assert.ok(panel.surveying);
        assert.match(controls.label('MapListTitle'),/步行/);
        assert.match(controls.label('MapTrack'),/记住赏金路线/);
        assert.equal(panel.interactionActive,false);
        keys(backKey);
        assert.equal(panel.interaction.index,1);
        assert.equal(label('InteractionBody'),target.report.tracking);
        route.emit('end');
        assert.equal(panel.surveying,false);
    }
    keys('KEY_Z');
    assert.equal(panel.options[panel.focus].label,topic);
    keys('KEY_Z','KEY_X');
    assert.equal(panel.options[panel.focus].label,topic);
    assert.deepEqual(f.context.application.snapshot,before);
});
test('a radio reply leads to the guild before posting, the hunt after posting and a single payout afterwards',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const target=fieldBounties.find(b=>b.label==='油皮甲螺');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const seed=structuredClone(f.context.application.save()),mapId=target.mapId;
    const sign=f.assets.content.maps[mapId].objects.find(o=>o.id===target.radio.objectId);
    seed.map.mapId=mapId;
    const hero=seed.ecs.entities.find(e=>e.components.driver).components;
    Object.assign(hero.position,{mapId,x:sign.x,y:sign.y+1,facing:'north'});
    const {keys,label}=fieldControls(f),panel=boot.panel;
    for (const stage of ['rumor','tracking','pending','claimed']){
        if (stage==='tracking') seed.flags[target.id+'.seen']=true;
        if (stage==='pending' || stage==='claimed') seed.rewards[target.id]=stage;
        await boot.launchApplication(()=>boot.createApplication(structuredClone(seed)),'','电台路线');
        keys('KEY_E','KEY_Z','KEY_Z');
        const snapshot=f.context.application.snapshot;
        const route=panel.interactionNode.children.find(n=>n.name==='InteractionRoute');
        const unlocked=stage!=='claimed';
        assert.equal(route.active,unlocked,stage);
        const reply=panel.interaction.presentation.lines[2];
        assert.equal(reply.bountyId,target.id);
        if (unlocked) {
            assert.ok(route.getComponent(cc.Label).string.startsWith(stage==='rumor'?'看榜路线':stage==='tracking'?'猎区路线':'领奖路线'));
            keys('KEY_M');
            assert.match(label('MapScope'),stage==='tracking'?/西罐区.*油皮甲螺.*橙点为步行搜寻范围/:/锈河地区/);
            if(stage==='tracking') assert.equal(label('MapListTitle'),'已进猎区　走动搜寻');
            f.choose(stage==='rumor'?'记住看榜路线':'记住赏金路线');
            assert.equal(boot.mapTrail.target.id,target.id);
            assert.equal(!!boot.mapTrail.notice,stage==='rumor');
            if(stage==='rumor'){
                assert.ok(!snapshot.flags[target.id+'.seen']);
                assert.ok(!snapshot.flags[target.id+'.radio']);
            }
            keys('KEY_X');
            assert.equal(panel.interaction.index,2);
            assert.equal(panel.interaction.presentation.lines[2],reply);
        } else {
            keys('KEY_M');
            assert.equal(panel.surveying,false);
        }
        keys('KEY_Z');
        assert.equal(panel.interactionActive,false);
        assert.deepEqual(f.context.application.snapshot,snapshot);
    }
});

test('the tool shop is reached across its counter and keeps both actors visible during paging and rotation',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const save=structuredClone(f.context.application.save()),mapId='r01_town_room_tools';
    save.map.mapId=mapId;
    Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x:4,y:6,facing:'north'});
    await boot.launchApplication(()=>boot.createApplication(save),'','测试柜台避让');
    const {keys,label}=fieldControls(f),panel=boot.panel;
    const {mapCamera}=loadPresentation('presentation/shared/MapMovement.ts');
    const {MAP_TILE_SIZE,FC_MAP_CELL_PIXELS,mapPixelZoom}=loadPresentation('presentation/shared/MapScale.ts');
    const view=f.assets.content.views[mapId];
    function checkWindow(){
        const v=boot.viewport,a=v.map,root=panel.root,box=root.getComponent(cc.UITransform);
        const cell=MAP_TILE_SIZE*mapPixelZoom(a.width,a.height,v.scale,cc.screen.devicePixelRatio,false,true,view);
        const camera=mapCamera({x:4,y:5},view,a.width/cell,a.height/cell,FC_MAP_CELL_PIXELS);
        const head=a.y+a.height/2-(3-camera.y)*cell,feet=head-3*cell;
        const top=root.position.y+box.height*root.scale.y/2,bottom=root.position.y-box.height*root.scale.y/2;
        assert.ok(bottom>=head+5.99||top<=feet-5.99,JSON.stringify({top,bottom,head,feet}));
        assert.ok(top<=v.height/2-v.margin+.01&&bottom>=a.y-a.height/2-.01);
        assert.ok(box.width*root.scale.x<=a.width+.01);
    }
    assert.equal(boot.interactAction.string,'交互 E');
    keys('KEY_Z');assert.equal(label('CommandDetail'),'查看人物与战车');
    keys('KEY_X','ARROW_UP');boot.update(.3);
    assert.equal(actor(f.context.application).position.y,5);
    keys('KEY_Z');assert.match(label('CommandDetail'),/交谈.*工具店店员/);
    keys('KEY_Z');assert.ok(panel.atCounter);
    checkWindow();assert.equal(panel.root.scale.y,1);
    assert.match(label('PanelBody'),/药品这边.*\n持有金钱　60 G/);
    assert.equal(label('CounterDetail'),'可买 9 种　参丸 20G…');
    keys('ARROW_DOWN');assert.match(label('CounterDetail'),/可卖 1 种　参丸/);
    keys('ARROW_UP');assert.equal(panel.focus,0);
    keys('ARROW_RIGHT');assert.equal(panel.page,1);
    for (const [width,height,dpr] of [[390,844,1],[844,390,1],[320,480,1],[740,420,1],[780,1688,2],[1280,720,1]]){
        cc.screen.devicePixelRatio=dpr;cc.screen.windowSize={width,height};boot.update(.016);
        checkWindow();assert.equal(label('Page'),'2 / 2');assert.equal(panel.focus,0);
    }
    keys('ARROW_LEFT','KEY_Z');assert.match(label('PanelTitle'),/购买/);checkWindow();
    keys('KEY_X');assert.equal(panel.page,0);assert.equal(panel.focus,0);checkWindow();
    const app=f.context.application,sequence=app.snapshot.commandSequence;
    keys('KEY_Z');
    for(let i=1;i<=3;i++){
        keys('KEY_Z','KEY_Z');
        assert.equal(app.snapshot.commandSequence,sequence+i);
        assert.ok(label('PanelBody').includes('持有金钱　'+(60-i*20)+' G'));
    }
    keys('KEY_X');assert.equal(label('CounterDetail'),'持有金钱不足。');
    keys('KEY_Z');assert.match(label('CounterDetail'),/持有金钱不足/);
    keys('KEY_Z');assert.equal(app.snapshot.commandSequence,sequence+3);
    keys('KEY_X','KEY_X','KEY_X','KEY_M');
    assert.match(label('PanelTitle'),/室内平面图/);
    assert.match(label('MapSite0'),/▶ 工具店店员/);
    assert.equal(label('MapCoordinates0'),'(4, 3)');
    const graph=panel.root.children.find(n=>n.name==='MapSurvey').getComponent(cc.Graphics);
    const boxes=[];
    graph.rect=(...args)=>boxes.push(args);
    keys('ARROW_DOWN');const exitCorner=boxes.at(-1);
    assert.match(label('MapSite1'),/▶ 通往锈河镇/);
    keys('ARROW_UP');assert.ok(boxes.at(-1)[1]>exitCorner[1],'brackets follow the menu without zooming');
    assert.equal(label('MapZoomLevel'),'1×');assert.equal(app.snapshot.commandSequence,sequence+3);
});

test('turning between the two garage residents updates the menu and direct action before a step',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const save=structuredClone(f.context.application.save());
    save.map.mapId='r01_town_room_vehicle';
    const hero=save.ecs.entities.find(e=>e.components.driver).components;
    Object.assign(hero.position,{mapId:save.map.mapId,x:7,y:3,facing:'south'});
    await boot.launchApplication(()=>boot.createApplication(save),'','测试柜台朝向');
    const app=f.context.application, panel=boot.panel;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const text=name=>panel.root.children.find(n=>n.name===name).getComponent(cc.Label).string;
    assert.equal(boot.interactAction.string,'交互 E');
    tap('ARROW_LEFT');
    assert.equal(app.currentUpdate.nearby[0].id,'facility.r01.vehicle-equipment','the nearby suggestion alone would point to the wrong shop');
    assert.equal(boot.interactAction.string,'交谈 E');
    tap('KEY_Z');
    assert.equal(panel.focus,0);
    assert.match(text('CommandDetail'),/交谈/);
    tap('KEY_Z');
    assert.equal(app.currentUpdate.events.find(e=>e.type==='Interaction').data.id,'facility.r01.vehicle');
    for(let i=0;panel.interactionActive&&i<8;i++)tap('KEY_Z');
    if(panel.active)tap('KEY_X');
    if(panel.active)tap('KEY_X');
    tap('ARROW_DOWN');assert.equal(boot.interactAction.string,'交互 E');
    tap('ARROW_LEFT');tap('KEY_E');
    assert.equal(app.currentUpdate.events.find(e=>e.type==='Interaction').data.id,'facility.r01.vehicle');
    assert.deepEqual(actor(app).position,{mapId:save.map.mapId,x:7,y:3,facing:'west'});
});

test('the field journal opens the latest battle, pages through actions and returns to its row without a game command', async t=>{
    const {boot,cc,context,tap,choose}=await hunterInput(t,'drive');
    const panel=boot.panel;
    const label=name=>panel.root.children.find(n=>n.name===name).getComponent(cc.Label).string;
    const before=context.application.snapshot;
    tap('KEY_J');
    assert.ok(!panel.options.some(option=>option.label==='上场战报'));
    tap('KEY_X');
    boot.battleView.recentBattle={title:'胜利　2 回合',journalPages:[
        '获得 28G、24经验。\n持有金钱　88 G\n旅人 Lv.1　HP 80/80　升级还需 26 经验\n\n归途　SP 20/405　主炮 12→11/32',
        '第 1 回合　酸液喷吐。\n命中。\n未能击穿装甲。','第 2 回合　击破巨蚁。',
    ]};
    tap('KEY_J');
    choose('上场战报');
    assert.equal(label('PanelTitle'),'上场战报　胜利　2 回合');
    assert.match(label('PanelBody'),/获得 28G.*升级还需 26 经验.*主炮 12→11/s);
    const height=panel.card().height;
    assert.ok(height<340);
    tap('PAGE_DOWN');assert.match(label('PanelBody'),/第 1 回合/);
    tap('PAGE_DOWN');assert.match(label('PanelBody'),/第 2 回合/);
    assert.equal(panel.card().height,height);
    tap('PAGE_UP');assert.match(label('PanelBody'),/第 1 回合/);
    tap('KEY_X');assert.equal(label('PanelTitle'),'旅行手记');
    assert.equal(panel.options[panel.focus].label,'上场战报');
    tap('KEY_X');assert.equal(panel.active,false);
    assert.deepEqual(context.application.snapshot,before);
});

for (const mode of ['walk','drive']) test('hunter '+mode+' turns from rest without drifting on a short press',async t=>{
    const {boot,key,tap,tick,pos}=await hunterInput(t,mode);
    key('down','ARROW_DOWN'); tick(5); key('up','ARROW_DOWN'); tick(10);
    assert.deepEqual([pos().x,pos().y,pos().facing],[2,4,'south']);
    tap('ARROW_DOWN');
    assert.equal(pos().y,5,'pressing again in the direction faced moves immediately');
    tick(15);
    key('down','ARROW_RIGHT');boot.update(.1);key('up','ARROW_RIGHT');tick(10);
    assert.deepEqual([pos().x,pos().y,pos().facing],[2,5,'east'],'one slow frame cannot consume a stationary turn');
    key('down','ARROW_UP');tick(6);
    assert.equal(pos().y,4,'holding through the sixth frame begins walking');
    key('up','ARROW_UP');tick(16);assert.equal(pos().y,4);
});

test('each archive restores only its own marked route and field commands show a fresh leg from the saved location',async t=>{
    const f=await bootstrapFixture(),{boot,context,assets,cc,store,state}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const target=fieldBounties.find(b=>b.label==='拆桥行者'),topic=target.id;
    const first='mmw.cocos.v1',second=first+'.slot2';
    const {keys,label,node}=fieldControls(f);
    await f.start(true); f.choose('锈河出发'); await f.enterName('寻桥');
    const save=structuredClone(context.application.save()),mapId='r06_freight';
    save.flags[topic+'.seen']=true;
    save.map.mapId=mapId;
    Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x:24,y:14,facing:'east'});
    await boot.launchApplication(()=>boot.createApplication(save),'','追查');
    const before=context.application.snapshot;
    const route=()=>node('FieldTrail');
    const read=id=>route().children.find(n=>n.name===id).getComponent(cc.Label).string;
    keys('KEY_Z');
    assert.equal(route(),undefined);
    keys('KEY_X','KEY_J');f.choose('赏金追踪');f.choose(target.label);f.choose('定位猎区');f.choose('记住赏金路线');
    keys('KEY_X','KEY_X','KEY_X','KEY_X');
    assert.equal(boot.save(first),true);
    assert.deepEqual(JSON.parse(store.get(first)).mapTrail,{bountyId:topic,kind:'hunt'});
    keys('KEY_Z');
    assert.match(read('TrailTitle'),/追查.*拆桥行者/);
    assert.equal(read('TrailPlace'),target.areaName);
    assert.match(read('TrailStep'),/步行1格.*东/);
    for(const [width,height] of [[390,844],[844,390],[1280,720]]){
        cc.screen.windowSize={width,height};boot.update(.016);
        const root=boot.panel.root, m=boot.viewport.map, scale=root.scale.x;
        const box=n=>{const size=n.getComponent(cc.UITransform);
            const x=root.position.x+n.position.x*scale,y=root.position.y+n.position.y*scale;
            return {l:x-size.width*scale/2,r:x+size.width*scale/2,t:y+size.height*scale/2,b:y-size.height*scale/2}};
        const card=box(route()),crew=box(node('FieldParty'));
        assert.ok(card.l>=m.x-m.width/2-.01&&card.r<=m.x+m.width/2+.01&&card.b>=m.y-m.height/2-.01);
        assert.ok(card.t<root.position.y-root.getComponent(cc.UITransform).height*scale/2);
        assert.ok(card.r<crew.l||card.b>crew.t);
    }
    const old=route();old.emit('end');
    assert.equal(boot.panel.surveying,true);
    assert.match(label('MapListTitle'),/步行1格.*东/);
    keys('KEY_X');old.emit('end');
    assert.ok(boot.panel.showingFieldCommands);
    assert.equal(boot.panel.options[boot.panel.focus].label,'地图');
    keys('KEY_M');f.choose('取消追踪');keys('KEY_X');assert.equal(route(),undefined);
    keys('KEY_X');
    assert.deepEqual(context.application.snapshot,before);
    assert.equal(boot.save(first),true);
    assert.equal(JSON.parse(store.get(first)).mapTrail,undefined);
    await boot.load(true,first);
    assert.equal(boot.mapTrail.target.id,topic);
    assert.equal(Object.hasOwn(context.application.snapshot,'mapTrail'),false);
    keys('ARROW_RIGHT'); for(let i=0;i<14;i++)boot.update(1/60);
    keys('KEY_Z');
    assert.match(read('TrailStep'),/朝东按 E 调查/);
    keys('KEY_X','KEY_J');f.choose('赏金追踪');f.choose(target.label);f.choose('找报信人');f.choose('记住找人路线');
    keys('KEY_X','KEY_X','KEY_X','KEY_X');
    assert.equal(boot.save(second),true);
    assert.deepEqual(JSON.parse(store.get(second)).mapTrail,{bountyId:topic,kind:'witness'});
    state.sceneFailures=1;await boot.load(false,first);
    assert.equal(boot.mapTrail.witness,true,'failed scene swap retains the original selection');
    await boot.load(false,first); assert.equal(boot.mapTrail,undefined);
    await boot.load(false,second); keys('KEY_Z');
    assert.match(read('TrailTitle'),/找人.*鸣沙旅店店主/);
    assert.match(read('TrailPlace'),/锈河地区/);
    keys('KEY_X');
    const loaded=JSON.parse(store.get(first+'.backup')); loaded.rewards[topic]='pending';
    store.set(first,JSON.stringify(loaded));await boot.load(false,first);keys('KEY_Z');
    assert.match(read('TrailTitle'),/领赏.*拆桥行者/);assert.match(read('TrailPlace'),/锈河地区/);
    keys('KEY_X');
    loaded.rewards[topic]='claimed';store.set(first,JSON.stringify(loaded));await boot.load(false,first);
    assert.equal(boot.mapTrail,undefined);
    loaded.mapTrail={kind:'witness',bountyId:'unknown'};
    store.set(first,JSON.stringify(loaded));const prev=context.application;await boot.load(false,first);
    assert.notEqual(context.application,prev);assert.equal(boot.mapTrail,undefined);
    assert.equal(boot.save(first),true);assert.equal(JSON.parse(store.get(first)).mapTrail,undefined);
});

test('the field command windows leave the tank visible at the west gate and the person at the counter on rotation',async t=>{
    const f=await bootstrapFixture(),{boot,assets,cc}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true); f.choose('锈河出发'); await f.enterName('阿岚');
    const original=f.context.application.save();
    const {keys,node}=fieldControls(f);
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const target=fieldBounties.find(b=>b.label==='拆桥行者');
    const {mapCamera}=loadPresentation('presentation/shared/MapMovement.ts');
    const {mapPixelZoom,MAP_TILE_SIZE,FC_MAP_CELL_PIXELS}=loadPresentation('presentation/shared/MapScale.ts');
    for (const [mapId,x,y,facing,withTank] of [['r06_freight',1,17,'east',true],['r01_town_room_father',5,6,'north',false]]) {
        const s=structuredClone(original),hero=s.ecs.entities[0].components;
        const map=assets.content.maps[mapId],view=assets.content.views[mapId];
        if(withTank){
            s.flags.R01_FIRST_TANK=true;
            hero.driver.mode='drive';
            hero.position={mapId,x,y,facing};
            s.ecs.entities.find(e=>e.components.vehicle).components.position={...hero.position};
        }
        s.flags[target.id+'.seen']=true;
        s.map.mapId=mapId;
        await boot.launchApplication(()=>boot.readArchive(JSON.stringify({...s,mapTrail:{kind:'hunt',bountyId:target.id}})),'','西口');
        const marks=[hero.position];
        if (!withTank) marks.push(map.objects.find(o=>o.id==='facility.r01.father').resident);
        keys('KEY_Z');
        for (const [w,h] of [[1280,720],[390,844],[844,390],[960,720],[320,480]]){
            cc.screen.windowSize={width:w,height:h};boot.update(.016);
            const {map:a,scale:pixel}=boot.viewport,root=boot.panel.root,k=root.scale.x;
            const cell=MAP_TILE_SIZE*mapPixelZoom(a.width,a.height,pixel,1,false,view.atlas==='interior',map.parentTownId?view:undefined);
            const camera=mapCamera(hero.position,view,a.width/cell,a.height/cell,FC_MAP_CELL_PIXELS,false);
            const boxes=[root,node('FieldParty'),node('FieldTrail')].map(n=>{
                const r=n.getComponent(cc.UITransform);
                return {x:root.position.x+(n===root?0:n.position.x*k),y:root.position.y+(n===root?0:n.position.y*k),w:r.width*k,h:r.height*k};
            });
            for (const [i,b] of boxes.entries()){
                for(const prior of boxes.slice(0,i)) assert.ok(Math.abs(b.x-prior.x)>=(b.w+prior.w)/2 || Math.abs(b.y-prior.y)>=(b.h+prior.h)/2);
                for(const p of marks){
                    const px=a.x-a.width/2+(p.x+.5-camera.x)*cell,py=a.y+a.height/2-(p.y+.5-camera.y)*cell;
                    assert.ok(Math.abs(px-b.x)>=(cell+b.w)/2||Math.abs(py-b.y)>=(cell+b.h)/2,mapId+' '+w+' window '+i+' over '+p.x+','+p.y);
                }
            }
        }
        keys('KEY_X');
    }
});

test('the remote boarding cell opens a one-time parking route and returns to the same command without touching the hunt',async t=>{
    const f=await hunterInput(t), {boot,context}=f;
    const {keys,node,label}=fieldControls(f);
    const save=structuredClone(context.application.snapshot);
    const car=save.ecs.entities.find(e=>e.components.vehicle).components;
    car.position.x=7;
    await boot.launchApplication(()=>boot.createApplication(save),'','停车处');
    const trail=boot.mapTrail={target:{id:'bounty.other'}};
    const before=context.application.snapshot;
    keys('KEY_Z');
    assert.ok(boot.panel.options[2].enabled);
    assert.match(boot.panel.options[2].detail,/找车/);
    keys('DIGIT_3');
    assert.ok(boot.panel.surveying);
    assert.ok(!node('MapTrack'));
    assert.match(label('MapScope'),/停车处.*按 V 上车/);
    assert.match(label('MapListTitle'),/步行.*向东/);
    keys('KEY_X');
    assert.equal(boot.panel.options[boot.panel.focus].label,'乘降');
    keys('KEY_X');
    assert.equal(boot.panel.active,false);
    assert.equal(boot.mapTrail,trail);
    assert.deepEqual(context.application.snapshot,before);
    keys('KEY_V');
    assert.equal(boot.panel.active,false);
    assert.equal(actor(context.application).driver.mode,'walk');
    assert.match(boot.message,/战车旁/);
});

test('hunter boarding from the command window plays one action cue and keeps disabled rejection',async t=>{
    const {boot,assets,tap,pos}=await hunterInput(t,'drive');
    assets.sounds={confirm:'confirm',board:'board',leave:'leave',deny:'deny'};
    const sounds=boot.effects.played;
    sounds.length=0;
    tap('KEY_Z');tap('DIGIT_3');
    assert.deepEqual(sounds,['confirm','leave']);
    tap('KEY_Z');tap('DIGIT_3');
    assert.deepEqual(sounds,['confirm','leave','confirm','board']);
    assert.equal(pos().x,2);
    tap('KEY_Z');
    const disabled=boot.panel.options.findIndex(row=>row.enabled===false);
    assert.ok(disabled>=0);
    boot.panel.choose(disabled);
    assert.deepEqual(sounds.slice(-2),['confirm','deny']);
});

async function garageFleet(t) {
    const { GameWorld }=require('../.logic-build/simulation/GameWorld');
    const { GARAGE_SECOND, GARAGE_RENTAL }=require('../.logic-build/simulation/systems/ExpeditionSystem');
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const {maps}=f.assets.content, town=maps.r01_town, shop=maps.r01_town_room_vehicle;
    const counter=shop.objects.find(o=>o.id==='facility.r01.vehicle');
    const save=structuredClone(f.context.application.save());
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    Object.assign(save.flags,{R01_HUNTER_BRIEFED:true,R01_HUNTER_BOARDED:true,R01_HOME:true,R01_FIRST_TANK:true,R01_SURFACE:true,R01_FACTORY_OPEN:true});
    save.map.mapId=shop.id;
    get(save,contracts.HERO).position={x:counter.x,y:counter.y+1,facing:'north',mapId:shop.id};
    get(save,contracts.TANK).position={...town.spawns.garage,mapId:town.id};
    get(save,contracts.INVENTORY).inventory.money=900;
    const world=GameWorld.restore(maps,save);
    for(const action of ['purchase','rent']){
        const r=world.dispatch(world.snapshot().commandSequence+1,{type:'Expedition',action,objectId:counter.id});
        assert.ok(r.ok,r.error);
    }
    const ready=structuredClone(world.snapshot());
    ready.map.mapId=town.id;
    const park=(id,x)=>get(ready,id).position={x,y:22,facing:'east',mapId:town.id};
    park(contracts.HERO,20);park(GARAGE_SECOND,19);park(GARAGE_RENTAL,21);
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    return {f,boot,cc,ready,get,park,tap,GARAGE_SECOND,GARAGE_RENTAL};
}

test('garage quotes stay on the selected parked car, preview weight and charge only after confirmation',async t=>{
    const {f,boot,ready,get,GARAGE_SECOND,GARAGE_RENTAL}=await garageFleet(t);
    const {keys,label}=fieldControls(f), {maps}=f.assets.content;
    const shop=maps.r01_town_room_vehicle, counter=shop.objects.find(o=>o.id==='facility.r01.vehicle');
    ready.map.mapId=shop.id;
    get(ready,contracts.HERO).position={mapId:shop.id,x:counter.resident.x-1,y:counter.resident.y,facing:'east'};
    await boot.launchApplication(()=>boot.createApplication(ready),'','车库工坊测试');
    const app=f.context.application, read=id=>get(app.snapshot,id);
    const active=()=>boot.panel.options[boot.panel.focus].label;
    keys('KEY_E');
    f.choose('车库工坊');
    assert.ok(boot.panel.atCounter);
    assert.ok(!boot.panel.options.some(o=>o.label==='改装　工坊备车'));
    const initial=app.snapshot;
    f.choose('改装　巡路车');
    assert.match(label('CounterDetail'),/9000 → 10000 kg/);
    f.choose('强化发动机');
    assert.match(label('PanelBody'),/装甲上限.*→.*SP/);
    assert.match(label('PanelBody'),/160G\n金钱　620 → 460 G/);
    keys('KEY_X');assert.equal(active(),'强化发动机');
    keys('KEY_X');assert.equal(active(),'改装　巡路车');
    assert.deepEqual(app.snapshot,initial);
    keys('KEY_Z','KEY_Z','KEY_Z');
    assert.equal(read(GARAGE_SECOND).vehicle.engineUpgrade,1);
    assert.equal(read(contracts.INVENTORY).inventory.money,460);
    assert.match(label('CounterDetail'),/10000 → 11000 kg/);
    f.choose('扩充特种弹仓');
    assert.match(label('PanelBody'),/特种弹仓 .*→.*发/);
    f.choose('确认改装');
    assert.equal(read(GARAGE_SECOND).vehicle.shellCapacityUpgrade,1);
    assert.equal(read(contracts.INVENTORY).inventory.money,340);
    assert.equal(active(),'扩充特种弹仓');
    assert.deepEqual(read(contracts.TANK),get(initial,contracts.TANK));
    assert.deepEqual(read(GARAGE_RENTAL),get(initial,GARAGE_RENTAL));
    assert.deepEqual(read(contracts.HERO).driver,get(initial,contracts.HERO).driver);
    keys('KEY_X');assert.equal(active(),'改装　巡路车');
    keys('KEY_X');assert.equal(active(),'车库工坊');
    assert.equal(app.snapshot.commandSequence,initial.commandSequence+2);
});

test('the workshop can kit out, refill and board a second car without moving the first car or its mounts',async t=>{
    const {f,boot,ready,get,GARAGE_SECOND,GARAGE_RENTAL}=await garageFleet(t);
    const {maps}=f.assets.content,{GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {keys,label,press}=fieldControls(f);
    const mapId='r01_pine_room_vehicle',shopId='facility.r01.vehicle';
    ready.map.mapId=mapId;
    const lead=get(ready,contracts.HERO),main=get(ready,contracts.TANK),bag=get(ready,contracts.INVENTORY).inventory;
    lead.position={x:4,y:4,facing:'west',mapId};
    bag.money=12000;
    main.position={mapId:'r01_pine',...maps.r01_pine.spawns.garage};
    for(const id of [GARAGE_SECOND,GARAGE_RENTAL])get(ready,id).position={...main.position};
    bag.equippedIds={mainGun:'first.equipped'};
    const second=get(ready,GARAGE_SECOND);
    Object.assign(second.vehicle,{sp:70,ammo:6,storedMounts:{mainGun:'second.equipped'}});
    await boot.launchApplication(()=>boot.createApplication(ready),'','车队柜台');
    const app=f.context.application,read=id=>get(app.snapshot,id);
    keys('KEY_E','DIGIT_1');
    const starting=app.snapshot;
    assert.match(label('PanelBody'),/给谁买/);
    assert.deepEqual(boot.panel.options.map(o=>o.label.split('　')[0]),['归途',second.vehicle.name,get(ready,GARAGE_RENTAL).vehicle.name]);
    press('down','South');assert.match(label('PanelTitle'),/巡路车/);
    keys('KEY_Z','DIGIT_3');assert.match(label('PanelTitle'),/巡路车/);
    keys('KEY_X');assert.equal(boot.panel.focus,1);
    assert.deepEqual(app.snapshot,starting);
    keys('KEY_Z','DIGIT_1','DIGIT_2');
    const cannon=read(GARAGE_SECOND).vehicle.storedMounts.mainGun;
    assert.match(cannon,/^trade\./);assert.equal(read(GARAGE_SECOND).vehicle.mainGun,'item.pine.field_cannon');
    assert.deepEqual(read(contracts.INVENTORY).inventory.equippedIds,bag.equippedIds);
    assert.equal(read(contracts.INVENTORY).inventory.items.find(i=>i.instanceId==='second.equipped').ownerId,GARAGE_SECOND);
    assert.equal(read(contracts.INVENTORY).inventory.money,10220);
    keys('KEY_X','KEY_X','DIGIT_3','DIGIT_2','DIGIT_1','KEY_Z');
    const filled=read(GARAGE_SECOND).vehicle;
    assert.equal(filled.ammo,32);assert.equal(filled.sp,filled.maxSp);
    assert.deepEqual(read(contracts.TANK),get(starting,contracts.TANK));
    assert.deepEqual(read(GARAGE_RENTAL),get(starting,GARAGE_RENTAL));
    assert.deepEqual(read(contracts.HERO).driver,get(starting,contracts.HERO).driver);
    assert.equal(app.snapshot.commandSequence,starting.commandSequence+2);
    const load=GameWorld.restore(maps,app.save());
    const cmd={type:'Shop',objectId:shopId,recipientId:GARAGE_RENTAL,offerId:'buy:item.pine.field_cannon',equipNow:true};
    const reject=(world,command)=>{
        const before=world.snapshot(),r=world.dispatch(before.commandSequence+1,command);
        assert.equal(r.ok,false);assert.deepEqual(world.snapshot(),before);
    };
    reject(load,cmd);reject(load,{...cmd,recipientId:contracts.HERO});
    reject(load,{...cmd,recipientId:'vehicle.missing'});
    const remote=structuredClone(load.snapshot());
    get(remote,GARAGE_SECOND).position={mapId:'r01_town',...maps.r01_town.spawns.garage};
    reject(GameWorld.restore(maps,remote),{...cmd,recipientId:GARAGE_SECOND,equipNow:false});
    const parked=structuredClone(load.snapshot());
    parked.map.mapId='r01_pine';get(parked,contracts.HERO).position={...second.position};
    const w=GameWorld.restore(maps,parked);
    const switched=w.dispatch(parked.commandSequence+1,{type:'Expedition',action:'board',vehicleId:GARAGE_SECOND});
    assert.ok(switched.ok,switched.error);
    const after=GameWorld.restore(maps,switched.snapshot).snapshot();
    assert.equal(get(after,contracts.INVENTORY).inventory.equippedIds.mainGun,cannon);
    assert.equal(get(after,contracts.TANK).vehicle.storedMounts.mainGun,'first.equipped');
    assert.equal(get(after,GARAGE_SECOND).vehicle.storedMounts,undefined);
});

test('vehicle data fits all ten readings and keeps the car, measure and field cursors on return',async t=>{
    const {f,boot,cc,ready,get,tap,GARAGE_SECOND}=await garageFleet(t);
    Object.assign(get(ready,GARAGE_SECOND).vehicle,{name:'巡路车',ammo:27,loadedShells:{'shell.bore':3}});
    await boot.launchApplication(()=>boot.createApplication(ready),'','车队读数');
    const panel=boot.panel,seq=f.context.application.snapshot.commandSequence;
    const child=id=>panel.root.children.find(n=>n.name===id);
    const label=id=>child(id).getComponent(cc.Label).string;
    const selected=()=>panel.options[panel.focus].label;
    tap('KEY_Z');tap('DIGIT_4');f.choose('战车数据');
    assert.equal(panel.options.length,10);assert.equal(panel.pageCount,1);
    assert.equal(panel.options[9].label,'S-E');assert.match(panel.options[7].detail,/炮/);
    tap('DIGIT_0');assert.equal(label('PanelTitle'),'S-E · 状态');
    tap('KEY_X');assert.equal(selected(),'S-E');
    tap('ARROW_UP');assert.equal(selected(),'主炮');tap('KEY_Z');
    assert.equal(panel.options.length,3);
    assert.ok(panel.options.some(o=>o.label.includes('租赁')));
    tap('ARROW_DOWN');assert.equal(selected(),'巡路车');
    tap('ARROW_RIGHT');assert.equal(label('PanelTitle'),'主炮 · 重量');
    assert.equal(selected(),'巡路车');assert.match(panel.options[panel.focus].detail,/ t$/);
    assert.equal(label('PrevReading'),'← 状态');assert.equal(label('NextReading'),'攻击 →');
    child('PrevReading').emit('end');assert.equal(label('PanelTitle'),'主炮 · 状态');
    child('PrevReading').emit('end');assert.equal(label('PanelTitle'),'主炮 · 防御');
    child('NextReading').emit('end');assert.equal(label('PanelTitle'),'主炮 · 状态');
    tap('ARROW_RIGHT');
    const button=child('NextReading');button.emit('end');button.emit('end');
    assert.equal(label('PanelTitle'),'主炮 · 攻击');assert.equal(selected(),'巡路车');
    assert.match(label('PanelBody'),/基础攻击 → 驾驶后攻击/);
    assert.equal(panel.options[panel.focus].detail,'灰雀试驾　80 → 88');
    tap('KEY_Z');assert.equal(label('PanelTitle'),'巡路车');
    assert.match(label('PanelBody'),/主炮.*27\/.*发[\s\S]*特种弹仓　3\//);
    assert.match(label('PanelBody'),/灰雀试驾　驾驶 \+10%　主炮 88/);
    tap('KEY_X');assert.equal(label('PanelTitle'),'主炮 · 攻击');assert.equal(selected(),'巡路车');
    tap('KEY_X');assert.equal(selected(),'主炮');
    tap('KEY_X');assert.equal(selected(),'战车数据');
    f.choose('巡路车');tap('KEY_X');assert.equal(selected(),'巡路车');
    tap('KEY_X');assert.equal(selected(),'状态');
    assert.equal(f.context.application.snapshot.commandSequence,seq);
});

test('field ammunition previews a two-car transfer, cancels cleanly and updates both stocks after confirmation',async t=>{
    const {f,boot,cc,ready,get,park,tap,GARAGE_SECOND,GARAGE_RENTAL}=await garageFleet(t);
    park(contracts.TANK,20);
    Object.assign(get(ready,contracts.TANK).vehicle,{name:'归途',ammo:12,loadedShells:{'shell.fragment':2}});
    Object.assign(get(ready,GARAGE_SECOND).vehicle,{name:'巡路车',ammo:27,loadedShells:{'shell.bore':3}});
    get(ready,contracts.INVENTORY).inventory.items.push({templateId:'item.shells',instanceId:'give.box'});
    f.assets.sounds={confirm:'confirm',cancel:'cancel',deny:'deny',cursor:'cursor',heal:'heal'};
    await boot.launchApplication(()=>boot.createApplication(ready),'','测试弹药转交');
    const {panel}=boot,app=f.context.application,sounds=boot.effects.played;
    const label=name=>panel.root.children.find(child=>child.name===name)?.getComponent(cc.Label)?.string;
    const car=id=>get(app.snapshot,id).vehicle;
    const seq=app.snapshot.commandSequence;
    tap('KEY_Z');tap('DIGIT_7');
    assert.equal(panel.options.length,3);
    assert.match(panel.options[0].label,/归途.*当前.*身边/);
    assert.match(panel.options[1].label,/巡路车/);
    assert.match(panel.options[2].label,/租赁/);
    tap('DIGIT_3');assert.match(label('PanelBody'),/租赁战车不能转交/);
    assert.ok(!panel.options.some(row=>row.label==='转交炮弹'));
    tap('KEY_X');assert.equal(panel.focus,2);
    tap('DIGIT_1');f.choose('特种弹说明');
    assert.match(label('CounterDetail'),/同类敌群/);tap('KEY_X');
    f.choose('转交炮弹');
    assert.equal(label('PanelBody'),'归途 → 巡路车');
    assert.match(label('CounterDetail'),/最多可给 5 发/);
    tap('KEY_Z');tap('ARROW_RIGHT');
    assert.match(label('PanelBody'),/归途.*12 → 10 发\n巡路车.*27 → 29 发/);
    f.choose('最多');assert.match(label('PanelBody'),/27 → 32 发/);
    tap('ARROW_LEFT');assert.match(label('PanelBody'),/12 → 8 发/);
    tap('KEY_X');assert.equal(label('PanelTitle'),'转交炮弹');
    assert.equal(app.snapshot.commandSequence,seq);
    tap('KEY_Z');tap('ARROW_RIGHT');sounds.length=0;tap('KEY_Z');
    assert.deepEqual(sounds,['heal']);
    assert.deepEqual([car(contracts.TANK).ammo,car(GARAGE_SECOND).ammo],[10,29]);
    assert.match(label('FieldHelp'),/归途交给巡路车 2 发主炮弹/);
    f.choose('转交炮弹');f.choose('破片弹 ×2');
    assert.match(label('PanelBody'),/2 → 1 发\n巡路车.*0 → 1 发/);
    tap('KEY_Z');f.choose('转交炮弹');f.choose('破片弹 ×1');
    assert.match(label('CounterDetail'),/特种弹仓已满/);
    assert.equal(sounds.at(-1),'deny');
    assert.equal(app.snapshot.commandSequence,seq+2);
    assert.deepEqual(car(GARAGE_SECOND).loadedShells,{'shell.bore':3,'shell.fragment':1});
    tap('KEY_X');tap('KEY_X');
    assert.match(panel.options[1].detail,/29\/32.*4\/4/);
    tap('DIGIT_2');assert.match(panel.options[0].detail,/归途.*29 → 32/);
    tap('KEY_Z');assert.equal(car(GARAGE_SECOND).ammo,32);assert.equal(car(contracts.TANK).ammo,10);
    assert.equal(car(GARAGE_RENTAL).ammo,get(ready,GARAGE_RENTAL).vehicle.ammo);
    tap('KEY_X');assert.equal(panel.focus,1);tap('KEY_X');assert.equal(panel.focus,6);
    assert.equal(app.snapshot.commandSequence,seq+3);
    assert.equal(app.snapshot.map.encounterDistance,ready.map.encounterDistance);
});

async function crewTravelFixture(t){
    const {f,boot,ready,get,GARAGE_SECOND,GARAGE_RENTAL}=await garageFleet(t);
    const {maps}=f.assets.content,{GameWorld}=require('../.logic-build/simulation/GameWorld');
    let s=structuredClone(ready);
    s.flags.TIDEWORKS_PUMP_CLEAR=true;
    for (const [mapId,x,y,facing,objectId] of [
        ['r01_pine_room_vehicle',6,3,'east','npc.r02.mechanic.wen_lan'],
        ['r01_dune_room_inn',5,7,'north','npc.r03.fighter.qiao_lin'],
    ]) {
        s.map.mapId=mapId;get(s,contracts.HERO).position={mapId,x,y,facing};
        const r=GameWorld.restore(maps,s).dispatch(s.commandSequence+1,{type:'Party',action:'recruit',objectId});
        assert.ok(r.ok,r.error);
        s=structuredClone(r.snapshot);
    }
    const tech='actor.companion.mechanic',guard='actor.companion.fighter';
    s.map.mapId=ready.map.mapId;
    for(const id of [contracts.HERO,contracts.TANK,tech,guard]) get(s,id).position={...get(ready,contracts.HERO).position};
    get(s,contracts.INVENTORY).inventory.items.push({instanceId:'spare.rifle',ownerId:tech,templateId:'item.pine.hunter_rifle'});
    await boot.launchApplication(()=>boot.createApplication(s),'','编成检查');
    return {f,boot,get,GARAGE_SECOND,GARAGE_RENTAL,tech,guard,maps,GameWorld};
}

test('a previous post-battle archive opens with a free companion seat and the travel menu can put the driver back',async t=>{
    const {f,boot,get,GARAGE_SECOND,tech}=await crewTravelFixture(t);
    const {keys}=fieldControls(f);
    keys('KEY_Z','DIGIT_3','KEY_Z');
    const legacy=JSON.parse(boot.writeArchive(f.context.application));
    assert.equal(get(legacy,tech).driver.vehicleId,GARAGE_SECOND);
    get(legacy,tech).driver.mode='walk';
    legacy.committedBattleIds.push('battle.'+(++legacy.battleSequence));
    const slot=JSON.stringify(legacy);
    await boot.launchApplication(()=>boot.readArchive(slot),'','战后读档');
    const app=f.context.application;
    assert.deepEqual(get(app.snapshot,tech).driver,{actorId:tech,mode:'walk',vehicleId:''});
    assert.equal(get(app.snapshot,tech).partyMember.lastVehicleId,GARAGE_SECOND);
    const saved=boot.writeArchive(app);
    assert.equal(get(JSON.parse(saved),tech).driver.vehicleId,'');
    assert.equal(get(JSON.parse(slot),tech).driver.vehicleId,GARAGE_SECOND);
    keys('KEY_Z','DIGIT_3');
    f.choose('全员登车');
    const reloaded=boot.readArchive(boot.writeArchive(app)).app.snapshot;
    assert.equal(get(reloaded,tech).driver.vehicleId,GARAGE_SECOND);
    assert.equal(get(reloaded,tech).driver.mode,'drive');
    assert.deepEqual(get(reloaded,GARAGE_SECOND).vehicle,get(legacy,GARAGE_SECOND).vehicle);
    assert.deepEqual(get(reloaded,tech).actor,get(legacy,tech).actor);
});

test('swap preview preserves parked cars and returning to formation restores the exchanged member',async t=>{
    const {f,boot,get,GARAGE_SECOND,GARAGE_RENTAL,tech,guard,maps,GameWorld}=await crewTravelFixture(t);
    const {keys,label,press,node}=fieldControls(f), panel=boot.panel, app=f.context.application;
    const active=()=>panel.options[panel.focus]?.label;
    const sites=()=>[contracts.TANK,GARAGE_SECOND,GARAGE_RENTAL].map(id=>get(app.snapshot,id).position);
    const parked=sites(), sounds=boot.effects.played;
    f.assets.sounds={confirm:'confirm',board:'board',leave:'leave',cancel:'cancel'};
    keys('KEY_Z','DIGIT_3','KEY_Z');
    assert.deepEqual(sites(),parked);
    const seated=app.snapshot;
    keys('KEY_Z','DIGIT_3');f.choose('温缆　巡路车');
    assert.equal(active(),'离开　巡路车');
    press('down');assert.equal(active(),'与灰雀换车');
    assert.match(label('CounterDetail'),/温缆 → 归途　主炮 88 → 82\n灰雀 → 巡路车　主炮 82 → 88/);
    press('East');assert.equal(active(),'温缆　巡路车');
    assert.deepEqual(app.snapshot,seated);
    press('South','down');
    sounds.length=0;
    const swap=node('FieldRow1');swap.emit('end');swap.emit('end');
    assert.deepEqual(sounds,['board']);
    assert.equal(app.snapshot.commandSequence,seated.commandSequence+1);
    assert.equal(panel.active,false);
    assert.equal(get(app.snapshot,contracts.HERO).driver.vehicleId,GARAGE_SECOND);
    assert.equal(get(app.snapshot,tech).driver.vehicleId,contracts.TANK);
    assert.deepEqual(sites(),parked);
    keys('KEY_Z','DIGIT_5');f.choose('小队编成');f.choose('温缆　归途');
    f.choose('与乔临换车');
    assert.equal(active(),'温缆　工坊备车');
    assert.equal(get(app.snapshot,guard).driver.vehicleId,contracts.TANK);
    assert.equal(get(app.snapshot,tech).driver.vehicleId,GARAGE_RENTAL);
    assert.deepEqual(sites(),parked);
    assert.deepEqual(GameWorld.restore(maps,app.save()).snapshot(),app.snapshot);
});

test('crew travel previews drivers, compares companion gear and keeps solo boarding and cancellation separate',async t=>{
    const {f,boot,get,GARAGE_SECOND,GARAGE_RENTAL,tech,guard,maps,GameWorld}=await crewTravelFixture(t);
    const {keys,label,press}=fieldControls(f), panel=boot.panel, app=f.context.application;
    const active=()=>panel.options[panel.focus]?.label, read=id=>get(app.snapshot,id);
    const sounds=boot.effects.played;
    f.assets.sounds={confirm:'confirm',board:'board',leave:'leave',cancel:'cancel'};
    const before=app.snapshot;
    keys('KEY_Z','DIGIT_3');
    assert.equal(active(),'全员登车');
    assert.match(label('CounterDetail'),/灰雀 → 归途.*\n温缆 → 巡路车.*\n乔临 → 工坊备车/);
    press('down','South');
    assert.equal(label('PanelTitle'),'选择战车');
    keys('KEY_X');assert.match(active(),/单独上车/);
    keys('KEY_X');assert.equal(active(),'乘降');
    assert.deepEqual(app.snapshot,before);
    keys('KEY_Z');
    f.choose('温缆　步行');
    assert.match(label('CounterDetail'),/炮/);
    assert.ok(panel.options.some(o=>o.label.startsWith('装备弹筒枪')));
    const gun=panel.options.findIndex(o=>o.label.startsWith('装备弹筒枪'));
    for(let i=0;i<gun;i++)keys('ARROW_DOWN');
    assert.match(label('CounterDetail'),/攻击.*→/);
    keys('KEY_Z');
    assert.equal(read(tech).actor.weapon,'item.pine.hunter_rifle');
    keys('KEY_X');assert.equal(active(),'温缆　步行');
    sounds.length=0;
    f.choose('全员登车');
    assert.equal(panel.active,false);
    assert.deepEqual(sounds,['board']);
    assert.equal(read(contracts.HERO).driver.mode,'drive');
    assert.equal(read(tech).driver.vehicleId,GARAGE_SECOND);
    assert.equal(read(guard).driver.vehicleId,GARAGE_RENTAL);
    keys('KEY_Z','DIGIT_3');assert.equal(active(),'全员下车');
    sounds.length=0;keys('KEY_Z');
    assert.deepEqual(sounds,['leave']);
    for(const id of [contracts.HERO,tech,guard])assert.equal(read(id).driver.mode,'walk');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+3);
    keys('KEY_Z','DIGIT_3');f.choose('温缆　步行');
    f.choose('驾驶　巡路车');
    assert.equal(read(tech).driver.vehicleId,GARAGE_SECOND);
    assert.equal(read(contracts.HERO).driver.mode,'walk');
    assert.equal(read(guard).driver.mode,'walk');
    assert.deepEqual(GameWorld.restore(maps,app.save()).snapshot(),app.snapshot);

    const remote=structuredClone(app.save());
    remote.flags.R01_HUNTER_START=true;
    get(remote,contracts.TANK).position.x=14;
    get(remote,GARAGE_RENTAL).position.x=15;
    await boot.launchApplication(()=>boot.createApplication(remote),'','队员驾驶时找车');
    const parked=f.context.application.snapshot;
    keys('KEY_Z','DIGIT_3');
    f.choose('找车　归途');
    assert.ok(panel.surveying);
    assert.match(label('MapScope'),/停车处.*按 V 上车/);
    keys('KEY_X');
    assert.equal(active(),'找车　归途');
    assert.deepEqual(f.context.application.snapshot,parked);
});

test('field boarding picks a facing car, cancels to the same cell and boards a lone alternate car immediately',async t=>{
    const {f,boot,ready,get,park,tap,GARAGE_SECOND,GARAGE_RENTAL}=await garageFleet(t);
    await boot.launchApplication(()=>boot.createApplication(ready),'','测试多车乘降');
    const {panel}=boot, app=f.context.application, sounds=boot.effects.played;
    f.assets.sounds={confirm:'confirm',board:'board',leave:'leave',cancel:'cancel'};
    const seq=app.snapshot.commandSequence;
    tap('KEY_Z');
    assert.equal(panel.focus,2);
    assert.equal(boot.locationName.string,'锈河镇');
    assert.equal(panel.options[7].detail,boot.locationName.string);
    assert.match(panel.options[2].detail,/选择战车.*2/);
    tap('KEY_Z');
    assert.equal(panel.options[panel.focus].label,'东侧　'+get(ready,GARAGE_RENTAL).vehicle.name);
    assert.equal(panel.options[1].label,'西侧　'+get(ready,GARAGE_SECOND).vehicle.name);
    assert.match(panel.options[0].detail,/租借.*\nSP.*主炮/);
    tap('ARROW_DOWN');tap('KEY_X');
    assert.equal(panel.focus,2);
    assert.equal(panel.options[2].label,'乘降');
    tap('KEY_X');tap('KEY_V');tap('KEY_X');
    assert.equal(panel.active,false);
    assert.equal(app.snapshot.commandSequence,seq);
    sounds.length=0;
    tap('KEY_V');tap('KEY_Z');
    assert.equal(actor(app).driver.vehicleId,GARAGE_RENTAL);
    assert.equal(actor(app).position.x,21);
    assert.equal(panel.active,false);
    assert.deepEqual(sounds,['confirm','board']);
    const checkVehicle=(vehicle,app)=>{
        const seq=app.snapshot.commandSequence;
        tap('KEY_T');f.choose('战车数据');f.choose('主炮');
        assert.equal(panel.options[panel.focus].label,vehicle.name+(vehicle.rental ? '（租赁）' : ''));
        tap('ARROW_LEFT');assert.match(panel.options[panel.focus].label,new RegExp(vehicle.name));
        tap('KEY_T');assert.equal(panel.active,false);assert.equal(app.snapshot.commandSequence,seq);
    };
    checkVehicle(get(ready,GARAGE_RENTAL).vehicle,app);
    tap('KEY_V');assert.equal(actor(app).driver.mode,'walk');
    assert.equal(sounds.at(-1),'leave');
    park(GARAGE_RENTAL,22);
    await boot.launchApplication(()=>boot.createApplication(ready),'','测试换车');
    const active=f.context.application;
    tap('KEY_Z');
    assert.ok(panel.options[2].detail.endsWith(get(ready,GARAGE_SECOND).vehicle.name));
    tap('KEY_X');sounds.length=0;tap('KEY_V');
    assert.equal(actor(active).driver.vehicleId,GARAGE_SECOND);
    assert.equal(actor(active).position.x,19);
    assert.equal(panel.active,false);
    assert.deepEqual(sounds,['board']);
    checkVehicle(get(ready,GARAGE_SECOND).vehicle,active);
    const changed=active.snapshot;
    assert.ok(get(changed,contracts.TANK).vehicle.storedMounts);
    assert.equal(get(changed,GARAGE_SECOND).vehicle.storedMounts,undefined);
    assert.deepEqual(get(changed,contracts.TANK).position,get(ready,contracts.TANK).position);
});

for(const mode of ['walk','drive']) test(mode+' alternates quiet contact sounds at stride time, never on facing or interrupted steps',async t=>{
    const {boot,tap,tick,assets,pos}=await hunterInput(t,mode);
    assets.sounds={bootA:'bootA',bootB:'bootB',treadA:'treadA',treadB:'treadB'};
    const cue=mode==='drive'?'tread':'boot', before=mode==='drive'?1:6;
    const {played,gains}=boot.effects;
    tap('ARROW_RIGHT');tick(before);
    assert.deepEqual(played,[]);
    tick(1);assert.deepEqual(played,[cue+'A']);assert.equal(gains.at(-1),mode==='drive'?.10:.15);
    tick(15);tap('ARROW_RIGHT');tick(15);assert.deepEqual(played,[cue+'A',cue+'B']);
    tap('ARROW_DOWN');tick(15);assert.equal(pos().facing,'south');assert.equal(pos().y,4);
    tap('ARROW_DOWN');tap('KEY_Z');tap('KEY_X');tick(15);assert.equal(pos().y,5);
    boot.updateSettings({sound:false});
    tap('ARROW_DOWN');tick(15);assert.equal(pos().y,6);
    boot.updateSettings({sound:true,travelVolume:0});
    tap('ARROW_DOWN');tick(15);assert.equal(pos().y,7);
    assert.deepEqual(played,[cue+'A',cue+'B']);
});

test('the travel volume has its own sixth slot, preview and saved preference under master mute',async t=>{
    const f=await bootstrapFixture({travelVolume:99}),{boot,assets}=f;
    t.after(()=>boot.onDestroy());
    await f.start(true);assets.sounds={bootA:'step',cancel:'cancel',confirm:'confirm'};
    f.choose('模式');const {panel,effects}=boot;
    assert.equal(panel.options[5].detail,'轻声');
    const tap=k=>{const event={keyCode:f.cc.KeyCode[k]};f.cc.input.emit('down',event);f.cc.input.emit('up',event);};
    tap('DIGIT_6');assert.equal(panel.page,0);assert.equal(panel.focus,5);
    assert.equal(panel.options[5].detail,'标准');assert.equal(JSON.parse(f.store.get('mmw.cocos.preferences')).travelVolume,2);
    assert.equal(effects.played.at(-1),'step');assert.equal(effects.gains.at(-1),.30);
    tap('KEY_Z');assert.equal(panel.options[5].detail,'关闭');assert.equal(effects.played.at(-1),'cancel');
    f.choose('操作与战斗音效');const before=effects.played.length;
    tap('DIGIT_6');assert.equal(panel.options[5].detail,'轻声 · 已静音');
    assert.equal(effects.played.length,before);assert.equal(JSON.parse(f.store.get('mmw.cocos.preferences')).travelVolume,1);
});

test('hunter corners keep a deliberate turn for one step and never repeat a normal release', async t=>{
    const {boot,key,tap,tick,pos}=await hunterInput(t);
    tap('ARROW_RIGHT');
    key('down','ARROW_DOWN');tick(4);key('up','ARROW_DOWN');
    tick(7);assert.deepEqual([pos().x,pos().y],[3,4]);
    tick(1);assert.deepEqual([pos().x,pos().y],[3,5]);
    tick(14);assert.equal(pos().y,5);
    key('down','ARROW_DOWN');tick(6);key('up','ARROW_DOWN');tick(16);
    assert.equal(pos().y,6,'letting go of an ordinary stride must stop in the current cell');
    tap('ARROW_DOWN');
    key('down','ARROW_LEFT');tick(2);key('up','ARROW_LEFT');tick(12);
    assert.deepEqual([pos().x,pos().y,pos().facing],[3,7,'west'],'a two-frame tap just turns');
    tap('ARROW_LEFT');
    key('down','ARROW_UP');tick(4);key('up','ARROW_UP');
    tap('KEY_Z');tap('KEY_X');tick(14);
    assert.deepEqual([pos().x,pos().y],[2,7],'a command window cancels a buffered turn even if it closes before the next frame');
    assert.equal(boot.panel.active,false);
});

for (const mode of ['walk','drive']) test(mode+' corner taps across a slow frame turn without adding a stride', async t=>{
    const {boot,key,tap,tick,pos}=await hunterInput(t,mode);
    for (const before of [0, mode==='walk' ? 10 : 6]) {
        tap('ARROW_RIGHT');
        tick(before);
        const {x,y}=pos();
        key('down','ARROW_DOWN'); boot.update(.1); key('up','ARROW_DOWN');
        tick(15);
        assert.deepEqual([pos().x,pos().y,pos().facing],[x,y,'south'],'one late frame must not schedule or execute a corner');
        tap('ARROW_RIGHT');
        assert.equal(pos().facing,'east');
        assert.equal(pos().x,x);
    }
    tap('ARROW_RIGHT'); const {x,y}=pos();
    key('down','ARROW_DOWN'); tick(3); key('up','ARROW_DOWN'); tick(15);
    assert.deepEqual([pos().x,pos().y],[x,y+1],'a three-frame deliberate turn still buffers one stride');
});

test('a direct interaction with empty ground stops buffered and held movement like a menu interaction', async t=>{
    const {boot,key,tap,tick,pos,assets}=await hunterInput(t);
    assets.sounds={deny:'deny'};
    tap('ARROW_RIGHT');
    key('down','ARROW_DOWN'); tick(4);
    const {x,y}=pos();
    tap('KEY_E');
    assert.equal(boot.effects.played.at(-1),'deny');
    assert.equal(boot.panel.active,false);
    tick(25);
    assert.deepEqual([pos().x,pos().y,pos().facing],[x,y,'south']);
    key('up','ARROW_DOWN');tap('ARROW_DOWN');
    assert.equal(pos().y,y+1,'the next fresh press starts a new stride');
});

for(const mode of ['walk','drive']) test('hunter '+mode+' keeps the grid cadence at uneven frame rates',async t=>{
    const {key,tick,pos}=await hunterInput(t,mode);
    key('down','ARROW_RIGHT');
    const frames=mode==='walk'?24:16;
    tick(frames-1,24);
    assert.equal(pos().x,7,'five moves before the last deadline');
    tick(1,24);assert.equal(pos().x,8,'six moves including the initial press');
    key('up','ARROW_RIGHT');tick(6,24);
    assert.equal(pos().x,8);
});

test('analog stick jitter cannot add menu commands or walk after returning to neutral',async t=>{
    const {boot,cc,tap,tick,pos}=await hunterInput(t);
    const stick=(x,y=0)=>{
        const gamepad={connected:true,deviceId:5,dpad:{getValue:()=>({x:0,y:0})},leftStick:{getValue:()=>({x,y})}};
        for(const button of ['South','East','West','North','Start','L1','R1']) gamepad['button'+button]={getValue:()=>0};
        cc.input.emit('pad',{gamepad});
    };
    stick(.57);stick(.53);stick(.58);stick(.15);tick(20);
    assert.equal(pos().x,3,'a noisy first press does not queue a second cell');
    tap('KEY_Z');
    stick(.71,.69);
    const index=boot.panel.focus;
    stick(.69,.71);stick(.72,.68);stick(.54,.51);stick(.57,.54);
    assert.equal(boot.panel.focus,index,'near-diagonal samples must not retrigger the cursor');
    stick(.22,.87);assert.notEqual(boot.panel.focus,index,'a clear turn takes effect without crossing neutral');
    const changed=boot.panel.focus;
    stick(0);tick(40);assert.equal(boot.panel.focus,changed);
    tap('KEY_X');tick(20);assert.deepEqual([pos().x,pos().y],[3,4]);
});

test('hunter driving repeats after eight frames and clears buffered controller presses on disconnect',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    await f.start();
    const save=structuredClone(f.context.application.save());
    Object.assign(save.flags,{R01_HUNTER_START:true,R01_HOME:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    for(const entity of save.ecs.entities) if(entity.components.position) {
        Object.assign(entity.components.position,{x:4,y:4,facing:'east'});
    }
    await boot.launchApplication(()=>boot.createApplication(save),'','测试驾驶');
    const app=f.context.application, pos=()=>actor(app).position;
    const tick=n=>{for(let i=0;i<n;i++)boot.update(1/60);};
    const pad=x=>{
        const gamepad={connected:true,deviceId:5,dpad:{getValue:()=>({x,y:0})},leftStick:{getValue:()=>({x:0,y:0})}};
        for(const button of ['South','East','West','North','Start','L1','R1']) gamepad['button'+button]={getValue:()=>0};
        cc.input.emit('pad',{gamepad});
    };
    pad(1);assert.equal(pos().x,5);
    tick(7);assert.equal(pos().x,5);tick(1);assert.equal(pos().x,6);
    pad(0);pad(1);
    cc.input.emit('plug',{gamepad:{connected:false,deviceId:5}});
    tick(12);
    assert.equal(pos().x,6);
    pad(1);assert.equal(pos().x,7);pad(0);
});

test('portrait command sheets enlarge single-column targets, retain the cursor across rotations and keep pages stable',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    await f.start();t.after(()=>boot.onDestroy());
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    const panel=boot.panel,{node}=fieldControls(f);
    const hits=[];
    const actions=Array.from({length:6},(_,i)=>({label:'调查'+i,detail:'查看林间道路',select:()=>hits.push(i)}));
    const box=i=>node('FieldRow'+i).getComponent(cc.UITransform);
    panel.show('调查哪里？','',actions.slice(0,2),false,'',{sheet:true});
    panel.moveFocus(1);
    const old=node('FieldRow1');
    for(const [w,h] of [[320,568],[390,844],[540,720],[844,390],[1280,720]]){
        const v=creatorViewportFor(w,h,2);
        panel.setViewport(v);
        assert.equal(panel.focus,1);
        assert.ok(panel.sheet.height<=v.map.height*2/3);
        assert.ok(node('FieldRow0').position.y-node('FieldRow1').position.y>box(0).height);
        if(w<h){
            assert.ok(box(0).height*v.scale/2>=40);
            assert.ok(node('FieldOption1').getComponent(cc.Label).fontSize>=25);
            assert.ok(node('FieldDetail1').getComponent(cc.Label).fontSize>=22);
        }else assert.equal(box(0).height,39);
    }
    old.emit('end');
    assert.deepEqual(hits,[]);
    node('FieldRow1').emit('end');
    assert.deepEqual(hits,[1]);
    panel.setViewport(creatorViewportFor(390,844,1));
    panel.show('查看物资','余款 60G',actions,false,'',{sheet:true});
    const before=[panel.root.position.y,node('FieldRow0').position.y,box(0).height];
    panel.turn(1);
    assert.equal(panel.options.length,1);
    assert.deepEqual([panel.root.position.y,node('FieldRow0').position.y,box(0).height],before);
});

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
    assert.equal(panel.interactionNode.position.y-panel.interactionNode.getComponent(f.cc.UITransform).height/2,
        f.boot.viewport.rail.y-f.boot.viewport.rail.height/2);
    tap('ARROW_RIGHT'); f.boot.update(.1);
    assert.equal(app.snapshot.commandSequence,sequence);
    tap('KEY_E'); assert.equal(text(),'第二句。');
    tap('ENTER'); assert.equal(panel.interactionActive,false); assert.equal(panel.active,true);
    f.boot.onDestroy();
});
test('short radio replies break at punctuation without altering text, typing pace or the portrait margin',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());await f.start();
    const panel=boot.panel;
    const line=text=>({kind:'speech',speakerName:'店员',portraitKey:'speaker-npc',text});
    cc.resources={load(){throw Error('portrait should be cached');}};
    panel.interactionFrames.set('speaker-npc',{rect:{width:64,height:64},destroy(){}});
    const first='半箱呢！壳缝一冒泡就防御。先喷酸，接着连壳撞过来。石蜡还放在你的战车上吧？';
    const long=first+'那张沾油的货单到现在还在我这儿。';
    panel.setMessageSpeed(18);
    panel.showInteraction({mapId:'r04_oilworks',objectId:'sign.r04.west_tanks',lines:[line(first),line(long)]});
    const body=panel.interactionNode.children.find(child=>child.name==='InteractionBody');
    const label=body.getComponent(cc.Label), width=()=>body.getComponent(cc.UITransform).width;
    const left=()=>body.position.x-width()/2;
    const initial=width(),origin=left();
    assert.equal(Math.floor(initial/21),25,'the warning ends at the second full stop');
    panel.updateMessage(.5);assert.equal(label.string,first.slice(0,9));assert.equal(width(),initial);
    panel.advanceInteraction();assert.equal(label.string,first);
    panel.advanceInteraction();assert.equal(left(),origin);assert.ok(width()>initial);
    panel.advanceInteraction();assert.equal(label.string,long);
});

test('resident portraits use the matching idle sprite only when a dedicated portrait is missing',async t=>{
    const f=await bootstrapFixture(), {boot,assets,cc}=f;
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {residentSpeakerTexture}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {chapterSpeech}=require('../.logic-build/simulation/ChapterDialogue');
    const refs=new Map();
    assets.textures={};
    for(const role of ['guard','merchant','assistant']){
        const key=role+'.down.idle.0';
        refs.set(key,0);
        assets.textures[key]={addRef(){refs.set(key,refs.get(key)+1);},decRef(){refs.set(key,refs.get(key)-1);}};
    }
    cc.SpriteFrame=class { rect={width:32,height:32}; destroy(){} };
    await f.start(true);
    t.after(()=>boot.onDestroy());
    const panel=boot.panel;
    const clerk=chapterSpeech('npc.r01.town.gunner','换炮。');
    const frame=panel.speechFrame(clerk);
    assert.equal(frame.texture,assets.textures['assistant.down.idle.0']);
    panel.showInteraction({mapId:'r01_town_room_vehicle',objectId:'facility.r01.vehicle-equipment',lines:[clerk]});
    assert.equal(panel.interactionView.portrait.spriteFrame,frame);
    panel.dismissInteraction();
    panel.show('装备','',[{label:'购买',select(){}}],false,'',{counter:true,greeting:clerk});
    await Promise.resolve();
    assert.equal(panel.root.children.find(n=>n.name==='CounterPortrait').getComponent(cc.Sprite).spriteFrame,frame);
    assert.equal(refs.get('assistant.down.idle.0'),1);
    cc.resources={load(){throw Error('a cached portrait must not reload');}};
    const portrait=new cc.SpriteFrame();
    portrait.texture={decRef(){}};
    panel.interactionFrames.set('speaker-town-vehicle',portrait);
    assert.equal(panel.speechFrame(chapterSpeech('npc.r01.town.vehicle','补给。')),portrait);
    assert.equal(panel.speechFrame(chapterSpeech('npc.r01.camp.south.keeper','问路。')).texture,assets.textures['guard.down.idle.0']);
    assert.equal(panel.speechFrame(chapterSpeech('npc.r01.camp.south.trader','买货。')).texture,assets.textures['merchant.down.idle.0']);
    assert.equal(residentSpeakerTexture(assets.content.maps,'npc.r11.wei'),undefined,'radio contact has no resident on the map');
    assert.equal(residentSpeakerTexture(assets.content.maps,'npc.r13.wei'),'assistant.down.idle.0');
    assert.equal(residentSpeakerTexture({},clerk.speakerId),undefined);
    panel.dispose();
    assert.deepEqual([...refs.values()],[0,0,0]);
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
    assert.equal(node.position.y-node.getComponent(cc.UITransform).height/2,boot.viewport.rail.y-boot.viewport.rail.height/2);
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
test('prologue turns, taps one cell on the same heading and still releases a continuous hold in place',async t=>{
    const f=await bootstrapFixture(),{cc,boot}=f;
    t.after(()=>boot.onDestroy());
    await f.start();
    const app=f.context.application,{keys,press,hold}=fieldControls(f);
    const pos=()=>continuousPoint(actor(app).position);
    const pad=boot.exploration.children.find(n=>n.name==='Moveeast');
    assert.ok(!app.snapshot.flags.R01_HUNTER_START);
    keys('ARROW_RIGHT');
    assert.equal(actor(app).position.facing,'east');
    assert.deepEqual(pos(),{x:1,y:1});
    keys('KEY_D');
    assert.deepEqual(pos(),{x:2,y:1});
    press('right');
    assert.deepEqual(pos(),{x:3,y:1});
    pad.emit('start');boot.update(.04);pad.emit('end');
    assert.deepEqual(pos(),{x:4,y:1});
    assert.equal(app.snapshot.map.movedDistance,3);
    pad.emit('start');boot.update(.07);boot.update(.07);
    const partial=pos();
    assert.ok(partial.x>4 && partial.x<4.5);
    pad.emit('end');boot.update(.2);
    assert.deepEqual(pos(),partial);
    keys('ARROW_RIGHT');
    assert.deepEqual(pos(),{x:partial.x+1,y:1});
    const stopped=pos();
    pad.emit('start');pad.emit('cancel');
    hold(1);cc.input.emit('plug',{gamepad:{connected:false,deviceId:4}});hold();
    pad.emit('start');cc.game.emit('hide');pad.emit('end');
    pad.emit('start');keys('KEY_E');pad.emit('end');
    pad.emit('start');keys('KEY_Z');pad.emit('end');keys('KEY_X');
    hold(1);hold(0,1);hold();
    assert.equal(actor(app).position.facing,'north');
    assert.deepEqual(pos(),stopped);
    assert.equal(boot.continuousTap,undefined);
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
    assert.match(f.boot.statusText,/E 调查/);
    assert.equal(f.boot.interactAction.string,'调查 E');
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
test('a full tank can refuse or accept the armor cost in loot, equipment, cargo and the parts shop',async t=>{
    const f=await bootstrapFixture(),{boot}=f;
    const {recovered20mm,recovered20mmInstance}=require('../.logic-build/simulation/systems/VehicleSystem');
    f.assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    f.assets.textures={'tank-battle-atlas':{width:1024,height:1024}};
    f.assets.content.maps.r01_world.objects.push({id:'facility.r01.vehicle',kind:'facility',x:2,y:1,width:1,height:1,label:'战车店',resident:{x:3,y:1}});
    await f.start();t.after(()=>boot.onDestroy());
    const base=f.context.application.save(), {keys,label,node}=fieldControls(f),panel=boot.panel;
    const selected=()=>panel.options[panel.focus].label;
    const car=s=>s.ecs.entities.find(e=>e.components.vehicle).components;
    const bag=s=>s.ecs.entities.find(e=>e.components.inventory).components.inventory;
    for(const route of ['loot','gear','cargo','shop','legacy']){
        const save=structuredClone(base);
        const hero=save.ecs.entities.find(e=>e.components.actor).components;
        hero.driver.mode='drive';car(save).position={...hero.position};
        car(save).vehicle.sp=405;bag(save).money=500;
        if(route!=='shop'){
            save.flags.R01_20MM_REWARD=true;
            bag(save).items.push({templateId:recovered20mm,instanceId:recovered20mmInstance});
        }
        if(route==='legacy')car(save).vehicle.sp=415;
        await boot.launchApplication(()=>boot.createApplication(save),'','装甲换装');
        const app=f.context.application;
        if(route==='loot')boot.offerRecoveredGun();
        else if(route==='shop')keys('ARROW_RIGHT','KEY_Z','DIGIT_1','DIGIT_1','DIGIT_1','ARROW_DOWN');
        else {
            keys('KEY_I');
            if(route==='cargo'){
                f.choose('查看背包');f.choose('归途');f.choose('07机关炮');
            }
        }
        const before=app.snapshot, from=selected(), seq=before.commandSequence;
        if(route==='legacy')assert.equal(from,'卸下超载装甲');
        if(route==='shop'){
            assert.equal(from,'购买并卸甲换装');
            const picture=panel.root.children.find(n=>n.active && n.name.startsWith('FittingPreview'));
            assert.equal(picture.children.length,2);
            assert.equal(panel.options[panel.focus].fittedWeapons.mainGun,'item.r01.long_cannon');
        }
        keys('KEY_Z');
        assert.equal(label('PanelTitle'),'确认卸甲',route+' '+from);
        assert.match(label('PanelBody'),/不能回收/);
        if(route==='shop')assert.match(label('PanelBody'),/220G/);
        assert.equal(selected(),'取消');
        const stale=node('FieldRow0');
        keys('KEY_Z');stale.emit('end');
        assert.equal(selected(),from);assert.deepEqual(app.snapshot,before);
        keys('KEY_Z','KEY_X');
        assert.equal(selected(),from);assert.deepEqual(app.snapshot,before);
        keys('KEY_Z','ARROW_UP','KEY_Z');
        const after=app.snapshot;
        assert.equal(after.commandSequence,seq+1,route);
        assert.equal(car(after).vehicle.sp,route==='shop'?365:route==='legacy'?405:325);
        assert.equal(bag(after).money,route==='shop'?280:500);
        if(route==='shop'){
            assert.equal(car(after).vehicle.mainGun,'item.r01.long_cannon');
            assert.equal(car(after).vehicle.ammo,32);
            assert.equal(bag(after).items.find(item=>item.templateId==='item.first_main_gun').mainAmmo,car(before).vehicle.ammo);
        }else{
            if(route!=='legacy')assert.equal(car(after).vehicle.secondaryGun,recovered20mm);
            assert.equal(car(after).vehicle.ammo,car(before).vehicle.ammo);
        }
        panel.close();
    }
});
test('H-07 returns to an optional equipment comparison after settlement, without losing the gun or reloading the tank',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    const {H07_EVENT}=definitions;
    const {recovered20mm,recovered20mmInstance,vehicleLoad}=require('../.logic-build/simulation/systems/VehicleSystem');
    const map=f.assets.content.maps.r01_world;
    map.objects.push({id:H07_EVENT,kind:'visible-enemy',x:2,y:1,width:1,height:1,label:'H-07',encounterTableId:'encounter.r01.h07',backgroundKey:'factory'});
    await f.start();t.after(()=>boot.onDestroy());
    const base=f.context.application.save();
    const panel=boot.panel;
    const label=key=>panel.root.children.find(c=>c.name===key).getComponent(cc.Label).string;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const part=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const gunCount=s=>part(s,contracts.INVENTORY).inventory.items.filter(i=>i.instanceId===recovered20mmInstance).length;
    const tank=s=>part(s,contracts.TANK).vehicle;
    for(const route of ['install','keep','cancel','blocked']){
        const save=structuredClone(base);
        save.random.battle=2000;
        const hero=part(save,contracts.HERO);
        hero.driver.mode='drive';part(save,contracts.TANK).position={...hero.position};
        if(route==='blocked')tank(save).mountSlots=['mainGun'];
        await boot.launchApplication(()=>boot.createApplication(save),'','测试首战');
        const app=f.context.application;
        const start=app.send({type:'Interact',objectId:H07_EVENT});
        assert.ok(start.ok&&app.snapshot.battle,start.error);
        const battleId=app.snapshot.battle.id;
        for(let i=0;i<12&&app.snapshot.battle.phase==='command';i++){
            const target=app.snapshot.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit;
            assert.ok(app.send({type:'BattleAction',battleId,action:{type:'Attack',weapon:'main',targetId:target.unitId}}).ok);
        }
        assert.equal(app.snapshot.battle.outcome,'victory');
        assert.equal(panel.active,false,'loot cannot open over the battle presentation');
        assert.ok(app.send({type:'FinishBattle',battleId}).ok);
        const before=app.snapshot, {sp,ammo}=tank(before);
        assert.equal(gunCount(before),1);assert.ok(before.flags.R01_EVIDENCE);
        assert.equal(label('PanelTitle'),'战利品　07机关炮');
        assert.match(label('PanelBody'),new RegExp('主炮余弹 '+ammo+' 发'));
        const stale=panel.root.children.find(n=>n.name==='FieldRow0');
        if(route==='blocked'){
            assert.equal(panel.focus,1);assert.match(label('PanelBody'),/尚未开设/);
            stale.emit('end');assert.equal(panel.active,true);
            tap('KEY_Z');assert.equal(panel.active,false);assert.deepEqual(app.snapshot,before);
            continue;
        }
        assert.match(label('PanelBody'),/副炮　空 → 07机关炮\n基础攻击 — → 40　不耗弹\n.*驾驶 \+10%　— → 44/);
        const load=vehicleLoad(tank(before));
        assert.ok(label('PanelBody').includes('余重 '+load.remainingKg+' → '+(load.remainingKg-800)+' kg'));
        assert.ok(label('PanelBody').includes('装甲 SP '+sp+'/405 → '+sp+'/325'));
        if(route==='install')tap('KEY_Z');
        else{
            if(route==='cancel')tap('KEY_X');
            else{tap('ARROW_DOWN');tap('KEY_Z');}
            assert.equal(panel.active,false);assert.deepEqual(app.snapshot,before);
            stale.emit('end');assert.deepEqual(app.snapshot,before);
            if(route==='cancel'){
                const kept=app.save();
                await boot.launchApplication(()=>boot.createApplication(kept),'','读档');
                assert.equal(boot.panel.active,false,'loading the settled save cannot reopen the offer');
                assert.equal(gunCount(f.context.application.snapshot),1);
                continue;
            }
            tap('KEY_I');assert.match(label('PanelBody'),/副炮　空 → 07机关炮/);
            tap('ARROW_DOWN');assert.doesNotMatch(label('PanelBody'),/副炮　空 → 07机关炮/);
            tap('ARROW_UP');assert.match(label('PanelBody'),/攻击 — → 40/);
            tap('KEY_Z');assert.match(label('FieldHelp'),/已装备07机关炮/);tap('KEY_X');
        }
        assert.equal(panel.active,false);
        const after=app.snapshot;
        assert.equal(after.commandSequence,before.commandSequence+1);
        assert.equal(tank(after).secondaryGun,recovered20mm);
        assert.equal(tank(after).sp,sp);assert.equal(tank(after).ammo,ammo);
        assert.equal(tank(after).maxSp,325);assert.ok(after.flags.R01_20MM_EQUIP);
        assert.equal(gunCount(after),0);
        assert.equal(part(after,contracts.INVENTORY).inventory.equippedIds.secondaryGun,recovered20mmInstance);
        stale.emit('end');assert.deepEqual(app.snapshot,after);
    }
});
test('exploration shows corrosion on the correct row and refreshes treatment and ammunition without spending a step',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    f.assets.sounds={heal:'heal',deny:'deny',confirm:'confirm'};
    await f.start();t.after(()=>boot.onDestroy());
    const save=structuredClone(f.context.application.save());
    const find=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const hero=find(save,contracts.HERO),tank=find(save,contracts.TANK);
    hero.actor.hp=65;hero.actor.corrosion=2;
    hero.driver.mode='drive';tank.position={...hero.position};
    Object.assign(tank.vehicle,{ammo:30,corrosion:2});
    find(save,contracts.INVENTORY).inventory.items=[
        {templateId:'item.heal',instanceId:'kit'},
        {templateId:'item.r01.buffer_gel',instanceId:'gel'},
        {templateId:'item.r01.armor_rinse',instanceId:'rinse'},
        {templateId:'item.shells',instanceId:'box'},
    ];
    await boot.launchApplication(()=>boot.createApplication(save),'','测试补给');
    const panel=boot.panel,app=f.context.application;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const label=(key,n=panel.root)=>n.children.find(c=>c.name===key)?.getComponent(cc.Label)?.string;
    const party=()=>panel.root.children.find(c=>c.name==='FieldParty');
    const seq=app.snapshot.commandSequence;
    tap('KEY_Z');
    assert.match(label('PartyWarning0',party()),/酸蚀 2.*解药/);
    assert.match(label('PartyWarning1',party()),/酸蚀 2.*石蜡/);
    assert.match(label('PartyExtra1',party()),/主炮 30\/32/);
    for (const [w,h] of [[393,852],[852,393],[1280,720]]) {
        cc.screen.windowSize={width:w,height:h};boot.update(.02);
        const r=panel.root,p=party(),map=boot.viewport.map,scale=r.scale.x;
        assert.ok(Math.abs(r.position.y+p.position.y*scale-map.y)+p.getComponent(cc.UITransform).height*scale/2<=map.height/2+.01);
    }
    assert.equal(panel.options[panel.focus].label,'道具');
    tap('KEY_Z');assert.equal(label('PanelTitle'),'道具');
    assert.match(label('PanelBody'),/随身 2 件.*车载 2 件/);
    assert.match(label('PanelBody'),/石蜡/);
    assert.equal(panel.options[panel.focus].label,'解药 ×1');
    assert.equal(app.snapshot.commandSequence,seq);
    assert.match(panel.options.find(row=>row.label==='参丸 ×1').detail,/旅人.*65 → 80/);
    const treatmentSounds=boot.effects.played.length;
    f.choose('石蜡 ×1');
    assert.deepEqual(boot.effects.played.slice(treatmentSounds),['heal']);
    assert.equal(find(app.snapshot,contracts.TANK).vehicle.corrosion,undefined);
    assert.equal(actor(app).actor.corrosion,2);
    assert.match(label('FieldHelp'),/归途.*清除战车酸蚀/);
    assert.equal(boot.effects.played.at(-1),'heal');
    tap('KEY_X');tap('KEY_Z');
    assert.equal(panel.options[panel.focus].label,'解药 ×1');
    tap('KEY_Z');f.choose('参丸 ×1');assert.equal(actor(app).actor.hp,80);
    tap('KEY_X');assert.equal(panel.focus,5);assert.equal(label('PartyWarning0',party()),undefined);
    assert.equal(label('PartyWarning1',party()),undefined);
    tap('DIGIT_7');assert.equal(label('PanelTitle'),'战车炮弹');
    assert.match(panel.options[0].detail,/30 → 32 发/);
    tap('KEY_Z');assert.match(label('FieldHelp'),/补充2发主炮弹/);
    assert.match(label('PanelBody'),/32\/32 发/);assert.equal(panel.options.length,0);
    tap('KEY_X');assert.equal(panel.focus,6);assert.match(label('PartyExtra1',party()),/32\/32/);
    assert.equal(app.snapshot.commandSequence,seq+4);
    assert.equal(app.snapshot.map.encounterDistance,save.map.encounterDistance);
    assert.equal(find(app.snapshot,contracts.INVENTORY).inventory.items.length,0);
});

test('member pages use individual gear, repair skill, condition and movement stats without changing a turn',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f,{maps}=f.assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {personalAttack,personalDefense,initiative}=require('../.logic-build/simulation/systems/VehicleSystem');
    for(const role of ['mechanic','fighter']) maps.r01_world.objects.push({
        id:'fixture.'+role,kind:'facility',label:role,recruitment:role,x:1,y:1,width:1,height:1,
    });
    await f.start();t.after(()=>boot.onDestroy());
    const panel=boot.panel,child=id=>panel.root.children.find(n=>n.name===id);
    const label=id=>child(id)?.getComponent(cc.Label).string;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    tap('KEY_T');tap('KEY_Z');
    assert.equal(label('MemberName'),'旅人');assert.equal(label('Gearweapon'),'弩');
    assert.deepEqual([5,6,7].map(i=>label('StatName'+i)),['驾驶等级','维修等级','战斗等级']);
    assert.match(label('MemberRole'),/驾驶员　角色 Lv\.1/);
    assert.deepEqual([5,6,7].map(i=>label('StatValue'+i)),['4','1','2']);
    assert.deepEqual([0,1,2].map(i=>label('SkillProgress'+i)),['熟练 0 / 16','熟练 0 / 4','熟练 0 / 8']);
    assert.match(label('MemberSpecialty'),/车载武器攻击 \+\d+%/);
    assert.equal(label('GearDetailweapon'),'单体');assert.equal(child('NextPage'),undefined);
    tap('KEY_X');tap('KEY_X');
    const initial=structuredClone(f.context.application.save());initial.flags.R01_HOME=true;
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    get(initial,contracts.HERO).driver.mode='walk';
    const world=GameWorld.restore(maps,initial);
    for (const role of ['mechanic','fighter']) {
        const r=world.dispatch(world.snapshot().commandSequence+1,{type:'Party',action:'recruit',objectId:'fixture.'+role});
        assert.ok(r.ok,r.error);
    }
    const save=structuredClone(world.snapshot()),mechanic=get(save,'actor.companion.mechanic'),fighter=get(save,'actor.companion.fighter');
    const actor=mechanic.actor;
    Object.assign(actor,{weapon:'item.r01.cluster_blaster',head:'item.r01.work_helmet',protector:'item.r01.impact_pad',protectorWear:1,corrosion:2,hp:17});
    mechanic.partyMember.mounts={weapon:'test.cluster',head:'test.helmet',protector:'test.pad'};
    fighter.actor.armor='item.r01.vest';fighter.partyMember.mounts={armor:'test.vest'};
    await boot.launchApplication(()=>boot.createApplication(save),'','队员装备');
    assert.doesNotMatch(boot.message,/失败/);
    const app=f.context.application,seq=app.snapshot.commandSequence;
    tap('KEY_T');tap('KEY_Z');tap('ARROW_RIGHT');
    assert.equal(label('MemberName'),mechanic.partyMember.name);
    assert.equal(label('Gearweapon'),'长枪');assert.equal(label('GearDetailweapon'),'整组');
    assert.equal(label('Gearhead'),'皮帽');assert.equal(label('GearDetailprotector'),'磨损 1');
    assert.match(label('MemberWarning'),/酸蚀 2.*解药/);
    assert.match(label('MemberSpecialty'),/战斗抢修.*SP/);
    assert.match(label('MemberRole'),/^机械师/);
    for (const [index,stat] of [[0,personalAttack(actor)],[1,personalDefense(actor)],[6,3],[8,initiative(actor,false)],[9,initiative(actor,true)]])
        assert.equal(label('StatValue'+index),String(stat));
    for (const [width,height] of [[390,844],[844,390],[320,568],[1280,720]]) {
        cc.screen.windowSize={width,height};boot.update(.02);
        assert.equal(label('Page'),'2 / 3');assert.equal(label('MemberName'),mechanic.partyMember.name);
        const size=panel.root.getComponent(cc.UITransform),scale=panel.root.scale.x;
        assert.ok(size.width*scale<=boot.viewport.map.width+.01 && size.height*scale<=boot.viewport.map.height+.01);
    }
    const next=child('NextPage');next.emit('end');next.emit('end');
    assert.equal(label('MemberName'),fighter.partyMember.name);assert.equal(label('Geararmor'),'皮衣');
    assert.equal(label('Gearhead'),'空');assert.equal(label('MemberWarning'),undefined);
    assert.equal(label('StatValue0'),String(personalAttack(fighter.actor,'fighter')));
    assert.match(label('MemberRole'),/^格斗家/);
    assert.equal(label('StatValue7'),'6');
    assert.match(label('MemberSpecialty'),/步战攻击 \+\d+%/);
    tap('ARROW_RIGHT');assert.equal(label('Page'),'3 / 3');
    tap('PAGE_UP');assert.equal(label('Page'),'2 / 3');tap('ARROW_LEFT');assert.equal(label('Page'),'1 / 3');
    tap('KEY_Z');assert.equal(label('PanelTitle'),'队伍状态');
    tap('KEY_T');assert.equal(panel.active,false);
    assert.equal(app.snapshot.commandSequence,seq);
});

test('a carried ally gets priority over corrosion, with pad cancel and one touch confirmation',async t=>{
    const f=await bootstrapFixture(),{boot}=f, {maps}=f.assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    maps.r01_world.objects.push({id:'fixture.rescue',kind:'facility',label:'温缆',recruitment:'mechanic',x:1,y:1,width:1,height:1});
    await f.start();t.after(()=>boot.onDestroy());
    const state=structuredClone(f.context.application.save());
    state.flags.R01_HOME=true;
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    get(state,contracts.HERO).driver.mode='walk';
    const world=GameWorld.restore(maps,state);
    const hired=world.dispatch(state.commandSequence+1,{type:'Party',action:'recruit',objectId:'fixture.rescue'});
    assert.equal(hired.ok,true,hired.error);
    const start=structuredClone(hired.snapshot),memberId='actor.companion.mechanic';
    const member=get(start,memberId);
    member.actor.hp=0;member.partyMember.recovery='down';member.position={...member.partyMember.home};
    get(start,contracts.HERO).actor.corrosion=2;
    get(start,contracts.INVENTORY).inventory.items=[
        {templateId:'item.r01.buffer_gel',instanceId:'gel'},
        {templateId:'item.fc.b1',instanceId:'pill'},
        {templateId:'item.fc.b5',instanceId:'acid'},
    ];
    await boot.launchApplication(()=>boot.createApplication(start),'','测试救援');
    const app=f.context.application,panel=boot.panel,{keys,press,node}=fieldControls(f);
    const beforeCarry=app.snapshot.commandSequence;
    keys('KEY_Z');
    assert.equal(panel.options[4].detail,'接回温缆');
    keys('DIGIT_5');
    assert.equal(panel.options[panel.focus].label,'接回温缆');
    const carryRow=node('FieldRow'+panel.focus);
    carryRow.emit('end');carryRow.emit('end');
    assert.equal(panel.active,false,'a second tap after pickup must not remove equipment');
    assert.match(boot.hintLabel.string,/已接回温缆.*救治队员/);
    const sequence=app.snapshot.commandSequence;
    assert.equal(sequence,beforeCarry+1);
    assert.equal(get(app.snapshot,memberId).partyMember.recovery,'carried');
    keys('KEY_Z');
    assert.equal(panel.options[5].detail,'救起队员　再生丸');
    keys('DIGIT_6');
    assert.equal(panel.options[panel.focus].label,'再生丸 ×1');
    const selection=panel.menuSelection;
    keys('KEY_Z');
    assert.equal(panel.options[0].enabled,false);
    assert.equal(panel.options[panel.focus].label,member.partyMember.name);
    assert.match(panel.options[panel.focus].detail,/0 → 31/);
    press('East');
    assert.deepEqual(panel.menuSelection,selection);assert.equal(app.snapshot.commandSequence,sequence);
    press('South');
    const selected=node('FieldRow'+panel.focus);
    selected.emit('end');selected.emit('end');
    assert.equal(app.snapshot.commandSequence,sequence+1);
    assert.equal(get(app.snapshot,memberId).actor.hp,31);
    assert.deepEqual(get(app.snapshot,contracts.INVENTORY).inventory.items.map(i=>i.instanceId),['gel','acid']);
    keys('KEY_X');
    assert.equal(panel.options[5].detail,'解除酸蚀　解药');
});

test('field treatment targets travelling allies, preserves the item cursor on X and rejects a second tap on an old row',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f, {maps}=f.assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    maps.r01_world.objects.push({id:'fixture.field.mech',kind:'facility',label:'机械师',recruitment:'mechanic',x:1,y:1,width:1,height:1});
    await f.start();t.after(()=>boot.onDestroy());
    const state=structuredClone(f.context.application.save());
    state.flags.R01_HOME=true;
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    get(state,contracts.HERO).driver.mode='walk';
    const world=GameWorld.restore(maps,state);
    const hired=world.dispatch(state.commandSequence+1,{type:'Party',action:'recruit',objectId:'fixture.field.mech'});
    assert.equal(hired.ok,true,hired.error);
    const start=structuredClone(hired.snapshot),memberId='actor.companion.mechanic';
    const member=get(start,memberId);
    member.actor.hp=21;member.actor.corrosion=2;
    get(start,contracts.INVENTORY).inventory.items=[
        {templateId:'item.heal',instanceId:'hero.kit'},
        {templateId:'item.r01.buffer_gel',instanceId:'hero.gel'},
    ];
    await boot.launchApplication(()=>boot.createApplication(start),'','测试同行队员');
    const app=f.context.application,panel=boot.panel;
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const sequence=app.snapshot.commandSequence;
    tap('KEY_Z');tap('DIGIT_6');
    assert.equal(panel.options[panel.focus].label,'解药 ×1','an available cleanser takes priority over ordinary healing');
    const selection=panel.menuSelection;
    tap('KEY_Z');
    assert.equal(panel.options[0].label,'旅人');assert.equal(panel.options[0].enabled,false);
    assert.equal(panel.options[panel.focus].label,member.partyMember.name);
    assert.match(panel.options[panel.focus].detail,/酸蚀 2 回合 → 解除/);
    tap('KEY_X');assert.deepEqual(panel.menuSelection,selection);assert.equal(app.snapshot.commandSequence,sequence);
    tap('KEY_Z');
    const selected=panel.root.children.find(node=>node.name==='FieldRow'+panel.focus);
    selected.emit('end');selected.emit('end');
    assert.equal(app.snapshot.commandSequence,sequence+1);
    assert.equal(get(app.snapshot,memberId).actor.corrosion,undefined);
    assert.equal(get(app.snapshot,memberId).actor.hp,21);
    f.choose('参丸 ×1');assert.equal(panel.options[panel.focus].label,member.partyMember.name);
    tap('KEY_Z');
    assert.equal(get(app.snapshot,memberId).actor.hp,member.actor.maxHp);
    assert.equal(get(app.snapshot,contracts.INVENTORY).inventory.items.length,0);
    assert.equal(app.snapshot.commandSequence,sequence+2);
});

async function inventoryFixture(t,party=false,extraItems=[]) {
    const f=await bootstrapFixture(),{boot}=f,{maps}=f.assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    if(party) for(const role of ['mechanic','fighter']) maps.r01_world.objects.push({
        id:'fixture.'+role,kind:'facility',label:role,recruitment:role,x:1,y:1,width:1,height:1,
    });
    await f.start();t.after(()=>boot.onDestroy());
    const initial=structuredClone(f.context.application.save());
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const hero=get(initial,contracts.HERO),car=get(initial,contracts.TANK);
    Object.assign(initial.flags,{R01_HOME:true,R01_FIRST_TANK:true});
    hero.driver.mode=party?'walk':'drive';car.position={...hero.position};car.vehicle.sp=20;
    const world=GameWorld.restore(maps,initial);
    if(party) for(const role of ['mechanic','fighter']){
        const r=world.dispatch(world.snapshot().commandSequence+1,{type:'Party',action:'recruit',objectId:'fixture.'+role});
        assert.ok(r.ok,r.error);
    }
    const save=structuredClone(world.snapshot()),bag=get(save,contracts.INVENTORY).inventory;
    const tech='actor.companion.mechanic',guard='actor.companion.fighter';
    const ids=['item.family_toolbag','item.heal','item.scrap','item.heal','item.repair','item.repair',
        'item.r01.carbine','item.r01.vest','item.r01.work_helmet','item.r01.work_gloves','item.r01.rubber_boots',
        'item.r01.20mm','part.first_engine','part.first_engine','part.first_engine'];
    bag.items=ids.map((templateId,i)=>({templateId,instanceId:'pack.'+i,...i>=13?{engineUpgrade:2}:{}}));
    if(party) {
        for(let i=0;i<8;i++) bag.items.push({instanceId:'full.'+i,ownerId:guard,templateId:'item.heal'});
        get(save,tech).actor.hp=17;
    }
    bag.items.push(...extraItems);
    await boot.launchApplication(()=>boot.createApplication(save),'','背包检查');
    assert.doesNotMatch(boot.message,/失败/);
    const app=f.context.application,panel=boot.panel,controls=fieldControls(f);
    const selected=()=>panel.options[panel.focus]?.label;
    const open=()=>{controls.keys('KEY_Z','DIGIT_6');f.choose('查看背包');};
    f.assets.sounds={confirm:'confirm',cancel:'cancel',heal:'heal',deny:'deny'};
    return {...f,...controls,selected,app,open,panel,tech,guard,get:id=>get(app.snapshot,id),items:()=>get(app.snapshot,contracts.INVENTORY).inventory.items};
}

test('a companion at the counter receives the purchase, keeps the old gun and can sell it after reload',async t=>{
    const f=await inventoryFixture(t,true),{boot,tech,guard,keys,label}=f;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const maps=f.assets.content.maps,objectId='facility.r01.equipment';
    maps.r01_world.objects=maps.r01_world.objects.filter(o=>!o.recruitment);
    maps.r01_world.objects.push({id:objectId,kind:'facility',label:'装备店',x:1,y:1,width:1,height:1,resident:{x:2,y:1}});
    const initial=structuredClone(f.app.save());
    const get=(save,id)=>save.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const bag=get(initial,contracts.INVENTORY).inventory,member=get(initial,tech);
    bag.money=600;bag.equippedIds={armor:'hero.vest'};
    get(initial,contracts.HERO).actor.armor='item.r01.vest';
    member.actor.weapon='item.r01.cluster_blaster';member.partyMember.mounts={weapon:'old.mechanic'};
    await boot.launchApplication(()=>boot.createApplication(initial),'','队员购物');
    const app=f.context.application;
    keys('ARROW_RIGHT','KEY_E');
    const seq=app.snapshot.commandSequence;
    assert.ok(boot.panel.atCounter);
    keys('DIGIT_1');
    assert.match(label('PanelBody'),/给谁买/);assert.equal(boot.panel.options.length,3);
    keys('ARROW_DOWN');assert.match(label('CounterDetail'),/长枪/);
    keys('KEY_Z');assert.match(label('PanelTitle'),/mechanic/);
    assert.match(label('CounterDetail'),/长枪 → 短枪/);
    keys('KEY_Z','DIGIT_2');
    assert.equal(app.snapshot.commandSequence,seq+1);
    const saved=app.save(),inventory=get(saved,contracts.INVENTORY).inventory;
    assert.deepEqual(inventory.equippedIds,bag.equippedIds);
    assert.equal(inventory.items.find(i=>i.instanceId==='old.mechanic').ownerId,tech);
    assert.equal(get(saved,tech).actor.weapon,'item.r01.carbine');
    assert.match(get(saved,tech).partyMember.mounts.weapon,/^trade\./);
    assert.deepEqual(get(saved,guard).actor,get(initial,guard).actor);
    assert.equal(get(saved,contracts.HERO).actor.weapon,undefined);
    const load=GameWorld.restore(maps,saved);
    const trade={type:'Shop',recipientId:tech,objectId,offerId:'sell:item.r01.cluster_blaster'};
    assert.ok(load.dispatch(saved.commandSequence+1,trade).ok);
    assert.equal(get(load.snapshot(),contracts.INVENTORY).inventory.money,586);
    const down=structuredClone(load.snapshot()),unit=get(down,tech);
    unit.partyMember.recovery='carried';unit.actor.hp=0;
    const world=GameWorld.restore(maps,down),before=world.snapshot();
    assert.equal(world.dispatch(before.commandSequence+1,{...trade,offerId:'buy:item.r01.vest'}).ok,false);
    assert.deepEqual(world.snapshot(),before);
});

test('inventory groups identical items, keeps focus across pages and cannot discard on repeated confirms',async t=>{
    const {open,choose,panel,selected,keys,label,app,items,boot,node}=await inventoryFixture(t);
    const before=app.snapshot;open();choose('旅人');
    assert.equal(panel.pageCount,2);assert.match(label('PanelBody'),/道具 3\/8.*装备 5\/8.*剧情 1/);
    assert.equal(panel.options.filter(o=>o.label.includes('参丸')).length,1);
    choose('父亲的工具包');assert.ok(!panel.options.some(o=>o.label==='丢弃'));
    keys('KEY_X');choose('参丸 ×2');
    assert.equal(selected(),'返回');assert.match(panel.options[0].detail,/HP 80.*已满/);
    keys('KEY_Z','KEY_Z','KEY_Z');assert.equal(selected(),'参丸 ×2');
    keys('KEY_Z');choose('丢弃');assert.equal(selected(),'取消');
    const stale=node('FieldRow1');
    keys('KEY_Z');stale.emit('end');assert.equal(selected(),'丢弃');assert.deepEqual(app.snapshot,before);
    keys('KEY_Z','ARROW_DOWN','KEY_Z');
    assert.equal(selected(),'参丸');assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.ok(items().some(i=>i.instanceId==='pack.3'));assert.ok(!items().some(i=>i.instanceId==='pack.1'));
    assert.match(label('FieldHelp'),/丢弃参丸/);
    choose('皮帽');assert.match(label('PanelBody'),/防御.*→/);
    keys('KEY_X');assert.equal(panel.page,1);assert.equal(selected(),'皮帽');
    const cues=boot.effects.played;
    keys('KEY_Z','KEY_Z');assert.deepEqual(cues.slice(-2),['confirm','confirm']);
    assert.equal(actor(app).actor.head,'item.r01.work_helmet');
    keys('KEY_X','KEY_X');assert.equal(selected(),'查看背包');
});

test('inventory distinguishes engine upgrades, retains old parts and consumes one kit per confirmation',async t=>{
    const {open,choose,get,keys,label,panel,selected,items,boot}=await inventoryFixture(t);
    open();choose('归途');
    assert.deepEqual(panel.options.map(o=>o.label),['PAG40 ×2','07机关炮','MOT1','MOT1 +2 ×2']);
    assert.match(panel.options[3].detail,/10000kg/);
    choose('MOT1 +2 ×2');assert.match(label('PanelBody'),/承载 8000 → 10000 kg/);
    keys('KEY_Z');assert.equal(selected(),'MOT1 +2');
    assert.equal(get(contracts.TANK).vehicle.engineUpgrade,2);
    assert.match(label('FieldHelp'),/MOT1 \+2/);
    assert.equal(items().filter(i=>i.templateId==='part.first_engine'&&!i.engineUpgrade).length,2);
    choose('07机关炮');assert.ok(!panel.options.some(o=>o.label==='丢弃'));
    assert.match(label('PanelBody'),/不耗弹/);choose('装备');
    assert.equal(get(contracts.TANK).vehicle.secondaryGun,'item.r01.20mm');
    choose('PAG40 ×2');assert.match(panel.options[0].detail,/SP 20 → 60/);
    const cues=boot.effects.played;cues.length=0;
    keys('KEY_Z');assert.deepEqual(cues,['heal']);assert.equal(selected(),'PAG40');
    assert.equal(get(contracts.TANK).vehicle.sp,60);
    keys('KEY_Z','KEY_Z');assert.equal(get(contracts.TANK).vehicle.sp,100);
    keys('KEY_X');assert.equal(selected(),'归途');keys('KEY_X');assert.equal(selected(),'查看背包');
});

test('inventory only offers the probe held by the hero and explains the parked navigator',async t=>{
    const {open,choose,get,keys,panel,tech,app,label}=await inventoryFixture(t,true,[
        {templateId:'item.r01.salvage_probe',instanceId:'hero.probe'},
        {templateId:'item.r01.salvage_probe',instanceId:'tech.probe',ownerId:'actor.companion.mechanic'},
        {templateId:'item.r01.route_beacon',instanceId:'car.radio'},
    ]);
    const before=app.snapshot;open();choose(get(tech).partyMember.name);choose('探测仪');
    assert.match(label('PanelBody'),/交给主角/);
    assert.ok(!panel.options.some(o=>o.label==='探测仪'));
    keys('KEY_X','KEY_X');choose('归途');choose('传真');
    assert.match(label('PanelBody'),/先驾驶归途/);
    assert.ok(!panel.options.some(o=>o.label.startsWith('传真')));
    keys('KEY_X','KEY_X');choose('旅人');choose('探测仪');
    assert.ok(panel.options.some(o=>o.label==='探测仪'&&o.enabled));
    assert.deepEqual(app.snapshot,before);
});

test('inventory transfer checks the receiving bin, preserves ownership and equips only the chosen party member',async t=>{
    const {open,choose,get,keys,panel,selected,items,boot,tech,guard,app,label}=await inventoryFixture(t,true);
    const technician=get(tech).partyMember.name, fighter=get(guard).partyMember.name;
    const before=app.snapshot; open();choose('旅人');choose('参丸 ×2');choose('转交');
    const full=panel.options.find(o=>o.label===fighter);
    assert.equal(full.enabled,false);assert.match(full.detail,/8\/8.*已满/);
    choose(fighter);assert.deepEqual(app.snapshot,before);assert.equal(boot.effects.played.at(-1),'deny');
    keys('KEY_X');assert.equal(selected(),'转交');keys('KEY_Z');choose(technician);
    assert.equal(selected(),'参丸');
    assert.equal(items().find(i=>i.instanceId==='pack.1').ownerId,tech);
    assert.equal(items().find(i=>i.instanceId==='pack.3').ownerId,undefined);
    choose('短枪');choose('转交');choose(technician);
    keys('KEY_X');choose(technician);choose('短枪');
    assert.match(label('PanelBody'),/攻击.*→/);
    choose('装备');assert.equal(get(tech).actor.weapon,'item.r01.carbine');
    assert.equal(actor(app).actor.weapon,actor({snapshot:before}).actor.weapon);
    choose('参丸');choose('使用');choose(technician);
    assert.equal(get(tech).actor.hp,get(tech).actor.maxHp);
    assert.equal(items().filter(item=>item.ownerId===guard).length,8);
    assert.ok(items().some(item=>item.instanceId==='pack.3'));
    keys('KEY_X');assert.equal(selected(),technician);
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
    assert.ok(panel.options.every(o=>!/[×x]\s*0(?!\d)/.test(o.label+' '+o.detail)));
    assert.equal(app.snapshot.commandSequence,seq);
    const rename=goToOption('为战车命名');
    child('FieldDetail'+rename).emit('end');assert.equal(panel.enteringName,true);
    const box=child('VehicleNameInput').getComponent(f.cc.EditBox);
    assert.equal(box.textLabel.verticalAlign,f.cc.Label.VerticalAlign.CENTER);
    box.focused=true;
    tap('KEY_E');tap('KEY_X');tap('DIGIT_1');tap('KEY_W');tap('KEY_Z');assert.equal(panel.enteringName,true);
    box.focused=false;
    box.string='';box.node.emit('editing-return');
    assert.equal(panel.enteringName,true);
    assert.match(child('RenameHint').getComponent(f.cc.Label).string,/1至8/);
    box.string='河岸';box.focused=true;tap('ENTER');assert.equal(panel.enteringName,true);
    box.focused=false;tap('ENTER');
    assert.equal(title(),'队伍整备');
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle.name,'河岸');
    const savedSeq=app.snapshot.commandSequence;
    box.node.emit('editing-return');assert.equal(app.snapshot.commandSequence,savedSeq);
    const bag=goToOption('查看背包'),page=panel.page,stale=child('FieldRow'+bag);
    tap('KEY_W');tap('KEY_S');
    stale.emit('end');assert.equal(title(),'携行库存');assert.match(child('PanelBody').getComponent(f.cc.Label).string,/选择人物/);
    tap('ESCAPE');assert.equal(title(),'队伍整备');assert.equal(panel.focus,bag);assert.equal(panel.page,page);
    stale.emit('end');assert.equal(title(),'队伍整备','a destroyed row cannot reopen the bag');
    tap('ENTER');assert.equal(title(),'携行库存');tap('KEY_E');assert.equal(title(),'旅人的库存');
    tap('ESCAPE');tap('ESCAPE');assert.equal(title(),'队伍整备');
    key('down','ARROW_LEFT');tap('KEY_X');key('down','ARROW_LEFT');
    for(let i=0;i<6;i++) f.boot.update(.1);
    assert.equal(app.snapshot.commandSequence,savedSeq);
    f.boot.onDestroy();
});

test('the laboratory breaker and first tank terminal operate in the scene, with naming available in equipment',async()=>{
    const f=await bootstrapFixture();
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true); f.choose('实验室序章'); await f.enterName();
    const {boot,cc}=f, panel=boot.panel;
    const tap=key=>{const event={keyCode:cc.KeyCode[key]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const stage=async (x,y)=>{
        const snapshot=structuredClone(f.context.application.snapshot);
        Object.assign(snapshot.flags,{R01_TOOLBAG:true,R01_ALARM:true,R01_BULKHEAD:true,R01_FALL:true});
        actor({snapshot}).position={mapId:'r01_lab',x,y,facing:'north'};
        await boot.launchApplication(()=>boot.createApplication(snapshot),'','测试');
        return f.context.application;
    };
    let app=await stage(25,14);
    tap('KEY_Q');f.choose('调查');
    assert.equal(app.snapshot.flags.R01_POWER,true);
    assert.equal(panel.active,false);
    assert.equal(panel.interactionActive,false);
    assert.match(boot.statusText,/库房亮了起来/);
    assert.equal(boot.hintPlate.active,true);
    assert.match(boot.hintLabel.string,/车辆状态终端/);
    boot.update(5);
    assert.equal(boot.hintPlate.active,false);
    tap('KEY_E');
    assert.equal(panel.interactionActive,false);
    app=await stage(30,16);
    tap('KEY_E');
    assert.equal(app.snapshot.flags.R01_FIRST_TANK,true);
    assert.equal(panel.active,false);
    assert.equal(panel.interactionActive,false);
    assert.match(boot.statusText,/取下车钥匙/);
    assert.match(boot.hintLabel.string,/按 V 登车/);
    const parking=app.snapshot.ecs.entities.find(entry=>entry.components.vehicle).components.position;
    app=await stage(parking.x,parking.y+1);
    tap('KEY_I');f.choose('为战车命名');
    const box=panel.root.children.find(node=>node.name==='VehicleNameInput').getComponent(cc.EditBox);
    assert.equal(box.string,'归途');
    box.string='夜行';tap('ENTER');
    assert.equal(app.snapshot.ecs.entities.find(entry=>entry.components.vehicle).components.vehicle.name,'夜行');
    boot.onDestroy();
});
test('a workshop quotes quantity changes before charging and returns to the same supply row',async t=>{
    const f=await bootstrapFixture(),{boot}=f,map=f.assets.content.maps.r01_world;
    map.objects.push({id:'facility.r01.vehicle',kind:'facility',x:2,y:1,width:1,height:1,label:'战车店',resident:{x:3,y:1}});
    const create=boot.createApplication.bind(boot);
    boot.createApplication=()=>{
        const initial=create(),saved=structuredClone(initial.snapshot);initial.dispose();
        saved.ecs.entities.find(e=>e.components.inventory).components.inventory.money=500;
        Object.assign(saved.ecs.entities.find(e=>e.components.vehicle).components.vehicle,{sp:47,ammo:17});
        return create(saved);
    };
    await f.start();t.after(()=>boot.onDestroy());
    const {node,label,keys,press}=fieldControls(f),app=f.context.application,panel=boot.panel;
    f.assets.sounds={confirm:'confirm',cursor:'cursor',heal:'heal',deny:'deny'};
    const cues=boot.effects.played;
    const money=()=>app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
    const vehicle=()=>app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    keys('ARROW_RIGHT','KEY_E','DIGIT_3');
    const sequence=app.snapshot.commandSequence;
    assert.match(label('CounterDetail'),/47 → 405.*35\.8G/);
    keys('DIGIT_4');assert.equal(label('SupplyAmount'),'4发');
    assert.match(label('PanelBody'),/500 → 484 G/);
    const size=n=>n.getComponent(f.cc.UITransform);
    for(const [width,height] of [[390,844],[320,568],[844,390],[1280,720]]){
        f.cc.screen.windowSize={width,height};boot.update(.016);
        const menu=node('CounterCommands'),readout=node('CounterReadout');
        if(height>width){
            assert.ok(menu.position.y+size(menu).height/2<readout.position.y-size(readout).height/2);
            assert.ok(size(node('SupplyMore')).height>=56);
            assert.ok(node('PanelBody').getComponent(f.cc.Label).fontSize>=25);
        }else assert.ok(menu.position.x+size(menu).width/2<readout.position.x-size(readout).width/2);
        assert.equal(label('SupplyAmount'),'4发');
        assert.ok(size(panel.root).height*panel.root.scale.y<=boot.viewport.map.height+.01);
    }
    const stale=node('SupplyMore');
    keys('ARROW_RIGHT');assert.equal(label('SupplyAmount'),'5发');
    stale.emit('end');assert.equal(label('SupplyAmount'),'5发');
    node('SupplyLess').emit('end');assert.equal(label('SupplyAmount'),'4发');
    press('R1');assert.equal(label('SupplyAmount'),'14发');
    keys('DIGIT_2');assert.equal(label('SupplyAmount'),'15发');
    assert.match(label('PanelBody'),/17 → 32\/32/);assert.match(label('PanelBody'),/60G/);
    cues.length=0;keys('ARROW_RIGHT');assert.deepEqual(cues,[]);
    press('East');assert.equal(panel.focus,3);
    assert.equal(app.snapshot.commandSequence,sequence);
    keys('KEY_Z','DIGIT_3');assert.equal(label('SupplyAmount'),'1发');
    node('SupplyMore').emit('end');assert.equal(label('SupplyAmount'),'2发');
    cues.length=0;keys('KEY_Z');assert.deepEqual(cues,['heal']);assert.equal(money(),492);assert.equal(vehicle().ammo,19);assert.equal(panel.focus,3);
    keys('DIGIT_1');assert.match(label('PanelBody'),/87\.8G/);
    cues.length=0;keys('KEY_Z');assert.deepEqual(cues,['heal']);assert.equal(money(),404.2);assert.equal(vehicle().sp,405);assert.equal(vehicle().ammo,32);
    assert.equal(app.snapshot.commandSequence,sequence+2);
    assert.equal(panel.options[0].enabled,false);
    keys('KEY_Z');assert.equal(app.snapshot.commandSequence,sequence+2);assert.deepEqual(cues,['heal','deny']);
    keys('KEY_X','KEY_X');assert.equal(panel.active,false);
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
    assert.equal(panel.options[0].enabled,true);assert.equal(panel.options[1].enabled,true);
    assert.match(panel.options[1].detail,/调查前方和脚下/);
    tap('DIGIT_1');assert.equal(panel.interactionActive,false);
    assert.equal(label('CounterSpeaker'),'战车店');
    assert.equal(label('PanelTitle'),'战车店','Greeting and service options should be open together');
    tap('ESCAPE');assert.equal(label('PanelTitle'),'探索菜单');
    tap('KEY_E');
    assert.equal(label('PanelTitle'),'战车店');
    assert.equal(panel.root.position.x,f.boot.viewport.rail.x);
    const rail=f.boot.viewport.rail, size=node=>node.getComponent(f.cc.UITransform);
    assert.equal(panel.root.position.y-size(panel.root).height/2,rail.y-rail.height/2);
    assert.ok(size(panel.root).height < rail.height);
    assert.ok(child('CounterCommands').position.x+size(child('CounterCommands')).width/2 <
        child('CounterReadout').position.x-size(child('CounterReadout')).width/2);
    assert.ok(child('CommandCursor').position.x<child('FieldOption0').position.x);
    assert.deepEqual(panel.options.map(option=>option.label),['购买','出售','战车补给','维修与改造']);
    const sequence=app.snapshot.commandSequence;
    tap('DIGIT_1');assert.match(label('PanelTitle'),/购买/);assert.match(label('FieldOption0'),/55炮/);
    tap('ARROW_DOWN');tap('KEY_E');assert.match(label('FieldOption0'),/确认购买/);
    tap('KEY_X');assert.match(label('PanelTitle'),/购买/);
    assert.doesNotMatch(label('FieldOption1'),/^▶/);
    assert.equal(child('CommandCursor').position.y,child('FieldOption1').position.y);
    tap('ESCAPE');tap('DIGIT_3');assert.match(label('PanelTitle'),/补给/);assert.match(label('FieldOption0'),/补装甲/);
    tap('ESCAPE');tap('DIGIT_4');assert.match(label('PanelTitle'),/维修/);assert.ok(panel.options.some(option=>option.label.includes('维修受损战车部件')));
    assert.equal(app.snapshot.commandSequence,sequence);
    tap('ESCAPE');tap('ESCAPE');assert.equal(label('PanelTitle'),'探索菜单');
    tap('KEY_Q');tap('KEY_I');assert.equal(label('PanelTitle'),'队伍整备');tap('ESCAPE');
    tap('KEY_M');assert.ok(child('MapSurvey'));tap('KEY_M');assert.equal(panel.active,false);
    tap('KEY_J');assert.equal(label('PanelTitle'),'旅行手记');
    f.boot.onDestroy();
});
test('controller map cursor reads coordinates, pans and zooms without moving the crew or losing the directory focus',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    f.assets.sounds={cursor:'cursor',confirm:'confirm',cancel:'cancel'};
    await f.start();t.after(()=>boot.onDestroy());
    const {node,label,keys,hold,press}=fieldControls(f);
    const panel=boot.panel,app=f.context.application;
    const before=app.snapshot;
    keys('KEY_Z','DIGIT_8');
    assert.ok(panel.surveying);
    press('down');const index=panel.focus;
    press('Start');
    assert.equal(panel.readingMap,true);
    assert.match(label('MapScope'),/当前位置.*1, 1/);
    assert.match(label('MapControls'),/Z 缩放/);
    press('left','up','up','left');
    assert.match(label('MapScope'),/0, 0.*西1 北1/);
    press('R1','R1','R1');assert.equal(label('MapZoomLevel'),'8×');
    press('L1');assert.equal(label('MapZoomLevel'),'4×');
    hold(1);for(let i=0;i<5;i++)boot.update(.1);hold();
    assert.match(label('MapScope'),/4, 0.*东3 北1/);
    const spot=label('MapScope');
    cc.screen.windowSize={width:393,height:852};boot.update(.016);
    assert.equal(label('MapScope'),spot);
    press('South','South');assert.equal(label('MapZoomLevel'),'1×');
    press('East');assert.equal(panel.readingMap,false);assert.equal(panel.focus,index);
    const cue=boot.effects.played.length;
    node('MapBrowse').emit('end');assert.equal(label('MapScope'),spot);
    assert.deepEqual(boot.effects.played.slice(cue),['confirm']);
    press('East','South');
    assert.equal(panel.readingMap,true);
    assert.deepEqual(boot.effects.played.slice(cue),['confirm','cancel','confirm']);
    node('MapLocateHero').emit('end');assert.equal(panel.readingMap,false);
    assert.match(label('MapScope'),/当前位置/);
    keys('SPACE','ARROW_RIGHT','KEY_X','KEY_X');
    assert.equal(panel.options[panel.focus].label,'地图');
    assert.deepEqual(app.snapshot,before);
    keys('KEY_X');assert.equal(panel.active,false);
});
test('the survey cycles visible vehicles starting with the assigned one, including after changing drivers',async t=>{
    const f=await bootstrapFixture();await f.start();t.after(()=>f.boot.onDestroy());
    const s=structuredClone(f.context.application.snapshot);
    const second=structuredClone(s.ecs.entities.find(e=>e.components.vehicle));
    second.components.identity.persistentId='vehicle.extra';second.components.vehicle.name='河豚';
    Object.assign(second.components.position,{x:7,y:8});s.ecs.entities.push(second);
    s.ecs.entities.find(e=>e.components.driver).components.driver.vehicleId='vehicle.extra';
    const {maps,views}=f.assets.content;
    f.boot.panel.map(maps.r01_world,s,views.r01_world);
    const {node,label}=fieldControls(f);
    assert.match(label('MapLegend'),/7, 8/);
    node('MapLocateVehicle').emit('end');assert.match(label('MapScope'),/河豚.*7, 8/);
    node('MapLocateVehicle').emit('end');assert.match(label('MapScope'),/停车处.*1, 1/);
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
test('saving a rumor guides the hunter to the unread poster on page four and only reading it starts the hunt',async t=>{
    const f=await bootstrapFixture(), {boot,assets}=f;
    t.after(()=>boot.onDestroy());
    const {maps,views}=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const id='r01_town_room_guild', office=maps[id].objects.find(o=>o.id==='facility.r01.guild');
    assets.content={maps,views};
    assets.monsters=require('../assets/resources/gameplay/v1/monsters-animations.json');
    assets.textures={'monsters-atlas':{}};
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const save=structuredClone(new GameWorld(maps).snapshot()), target=fieldBounties.find(b=>b.label==='拆桥行者');
    const hero=save.ecs.entities.find(e=>e.components.driver).components;
    hero.driver.mode='walk';hero.position={x:office.x,y:office.y,mapId:id,facing:'north'};
    save.map.mapId=id;save.flags.R01_HOME=true;
    save.mapTrail={kind:'notice',bountyId:target.id};
    await f.start(true);await boot.launchApplication(()=>boot.readArchive(JSON.stringify(save)),'','看榜');
    const {keys,label}=fieldControls(f),panel=boot.panel,app=f.context.application;
    keys('KEY_M');assert.match(label('MapListTitle'),/按 E 交谈/);
    const heading=()=>panel.root.children.find(n=>n.name==='FieldTrail').children.find(n=>n.name==='TrailTitle').getComponent(f.cc.Label).string;
    keys('KEY_X','KEY_Z');assert.match(heading(),/看榜.*拆桥行者/);
    keys('KEY_Z','DIGIT_4');
    assert.equal(panel.page,3);
    assert.match(panel.options[panel.focus].label,/拆桥行者.*查看通缉/);
    assert.equal(label('PosterReward'),'200000 G');
    assert.ok(!app.snapshot.flags[target.id+'.seen']);
    keys('KEY_Z');
    assert.equal(app.snapshot.flags[target.id+'.seen'],true);
    assert.equal(boot.mapTrail.target.id,target.id);
    assert.ok(!boot.mapTrail.notice);
    keys('KEY_Z','KEY_Z','KEY_Z');
    assert.equal(panel.page,3);assert.match(panel.options[panel.focus].label,/拆桥行者.*查阅线索/);
    keys('KEY_X','KEY_X','KEY_X','KEY_Z');
    assert.match(heading(),/追查.*拆桥行者/);
});
test('the journal shows the original idle timing, keeps the selected monster across notes and paginates bounty receipts',async t=>{
    const f=await bootstrapFixture(),{boot,cc,assets}=f;
    t.after(()=>boot.onDestroy());
    const {maps,views}=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    assets.content={maps,views};
    assets.monsters=require('../assets/resources/gameplay/v1/monsters-animations.json');
    assets.textures={'monsters-atlas':{}};
    const save=structuredClone(new GameWorld(maps).snapshot());
    save.townLife={battles:{victory:5},defeated:{ant:1,bug:1,reed_frog:2,one_mortar:1,magnet_crane:1,bell_bloom:2}};
    save.flags.R01_HOME=true;
    for(const b of fieldBounties.slice(0,4)){save.rewards[b.id]='pending';save.flags[b.id+'.seen']=true;}
    await f.start(true);await boot.launchApplication(()=>boot.createApplication(save),'','');
    const {keys,label,node}=fieldControls(f), panel=boot.panel;
    const start=f.context.application.snapshot.commandSequence;
    keys('KEY_J');f.choose('讨伐记录');
    assert.match(label('PanelBody'),/击倒 6 种　合计 8 只/);
    f.choose('击破图鉴');
    assert.equal(label('CounterSpeaker'),'烟囱花');
    assert.equal(label('Page'),'1 / 2');
    assert.match(label('PosterRewardLabel'),/击倒 ×2/);
    assert.match(label('CounterDetail'),/酸瓶/);
    const frame=()=>node('PosterEnemy').getComponent(cc.Sprite).spriteFrame;
    const first=frame();assert.ok(first);
    panel.updateMessage(.339);assert.equal(frame(),first);
    panel.updateMessage(.001);assert.notEqual(frame(),first);
    keys('ARROW_RIGHT');assert.equal(label('Page'),'2 / 2');
    const name=label('CounterSpeaker');
    keys('KEY_Z');assert.match(label('PanelTitle'),/作战笔记/);
    assert.match(label('PanelBody'),/出没地/);assert.equal(panel.updateMonster,undefined);
    keys('KEY_X');assert.equal(label('Page'),'2 / 2');assert.equal(label('CounterSpeaker'),name);
    keys('KEY_X');f.choose('赏金明细');
    assert.match(label('PanelBody'),/回锈河猎人公会领赏/);
    keys('ARROW_RIGHT');assert.ok(label('PanelBody').includes(fieldBounties[3].label));
    keys('KEY_X');assert.equal(label('PanelTitle'),'讨伐记录');
    keys('KEY_X');assert.equal(panel.options[panel.focus].label,'讨伐记录');
    assert.equal(f.context.application.snapshot.commandSequence,start);
    boot.settings.reducedMotion=true;
    keys('KEY_Z','KEY_Z');assert.equal(label('CounterSpeaker'),'烟囱花');
    assert.equal(panel.updateMonster,undefined);
});

test('guild posters follow the selection, resize in place and show aftermath without a second payment',async t=>{
    const f=await bootstrapFixture(), {boot,cc,assets}=f;
    t.after(()=>boot.onDestroy());
    const {maps,views}=require('../assets/resources/gameplay/v1/region01.json');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const id='r01_town_room_guild', office=maps[id].objects.find(o=>o.id==='facility.r01.guild');
    assets.content={maps,views};
    assets.monsters=require('../assets/resources/gameplay/v1/monsters-animations.json');
    assets.textures={'monsters-atlas':{}};
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const save=structuredClone(new GameWorld(maps).snapshot());
    const hero=save.ecs.entities.find(e=>e.components.driver).components;
    hero.driver.mode='walk';
    hero.position={x:office.x,y:office.y,mapId:id,facing:'north'};
    save.map.mapId=id;save.flags.R01_HOME=true;
    const cannon=fieldBounties.find(b=>b.label==='绞管炮车');
    save.rewards[cannon.id]='pending';save.flags[cannon.id+'.seen']=true;
    await f.start(true);await boot.launchApplication(()=>boot.createApplication(save),'','通缉测试');
    const {keys,node,label}=fieldControls(f), panel=boot.panel, app=f.context.application;
    const money=()=>app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
    const before=money();
    keys('KEY_J');f.choose('赏金追踪');f.choose(cannon.label);f.choose('定位柜台');
    assert.match(label('MapListTitle'),/按 E 交谈/);
    f.choose('记住赏金路线');
    keys('KEY_X','KEY_X','KEY_X','KEY_X','KEY_M');
    assert.match(label('MapTrack'),/取消追踪/);
    assert.match(label('MapScope'),/领赏柜台/);
    keys('KEY_M','KEY_Z','KEY_Z','DIGIT_4');
    const start=app.snapshot.commandSequence;
    assert.equal(label('PosterStatus0'),'待领');
    assert.equal(label('PosterReward'),'32000 G');
    assert.equal(label('PosterEscort'),'拾铁巨蚁×1');
    const image=()=>node('PosterEnemy').getComponent(cc.Sprite);
    const sprite=image().spriteFrame;
    assert.ok(sprite);assert.equal(image().color.hex,'#93ebff');
    const stale=node('PosterAction');
    keys('ARROW_DOWN');
    assert.equal(label('PosterStatus1'),'未读');assert.equal(label('PosterEscort'),'拾铁巨蚁×1');
    assert.equal(label('PosterReward'),'3000 G');
    assert.notEqual(image().spriteFrame,sprite);assert.equal(image().color.hex,'#ff8757');
    const size=n=>n.getComponent(cc.UITransform).contentSize;
    for(const [width,height,stacked] of [[390,844,true],[844,390,false],[1280,720,false]]){
        cc.screen.windowSize={width,height};boot.update(.016);
        assert.equal(panel.focus,1);
        const photo=node('CounterReadout'),menu=node('CounterCommands');
        if(stacked){
            assert.ok(photo.position.y-size(photo).height/2>menu.position.y+size(menu).height/2);
            assert.ok(node('FieldOption0').getComponent(cc.Label).fontSize>=26);
        }else assert.ok(menu.position.x+size(menu).width/2<photo.position.x-size(photo).width/2);
        for(const child of panel.root.children){
            const {width:w,height:h}=size(child);
            assert.ok(Math.abs(child.position.x)+w/2<=size(panel.root).width/2,child.name+' width');
            assert.ok(Math.abs(child.position.y)+h/2<=size(panel.root).height/2,child.name+' height');
        }
    }
    stale.emit('end');
    assert.equal(app.snapshot.commandSequence,start);
    keys('ARROW_UP');assert.equal(image().spriteFrame,sprite);
    assets.sounds={confirm:'confirm',payout:'payout',deny:'deny'};
    const sounds=boot.effects.played, startCue=sounds.length;
    node('PosterAction').emit('end');
    assert.deepEqual(sounds.slice(startCue),['payout']);
    assert.equal(money(),before+32000);assert.equal(app.snapshot.rewards[cannon.id],'claimed');
    assert.equal(boot.mapTrail,undefined);
    keys('ESCAPE','PAGE_DOWN','PAGE_DOWN','PAGE_DOWN');
    assert.equal(label('PosterStatus0'),'结案');assert.equal(label('PosterRewardLabel'),'已领赏金');
    node('PosterAction').emit('end');
    assert.equal(panel.interaction.presentation.lines[0].text,cannon.report.aftermath);
    assert.equal(sounds.filter(s=>s==='payout').length,1);
    keys('ESCAPE');assert.equal(panel.page,3);
    assert.equal(app.snapshot.commandSequence,start+1);assert.equal(money(),before+32000);
    panel.dispose();assert.equal(sprite.isValid,false);
});

test('the journal locates the matching entrance, reopens the witness and separates paid from outstanding bounties',async t=>{
    const f=await bootstrapFixture(), map=f.assets.content.maps.r01_world;
    t.after(()=>f.boot.onDestroy());
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const [snail,cannon,fly]=fieldBounties.filter(b=>['r04_oilworks','r05_spillway'].includes(b.mapId));
    const gate={id:'sign.oilworks',kind:'direction',label:'废油分离场',x:8,y:7,width:1,height:1};
    map.objects.push(gate);
    map.portals.push({id:'to.oilworks',x:8,y:7,width:1,height:1,targetMapId:snail.mapId,targetSpawnId:'from_world'});
    const create=f.boot.createApplication.bind(f.boot);
    f.boot.createApplication=restored=>{
        if(restored)return create(restored);
        const initial=create(), saved=structuredClone(initial.snapshot);
        initial.dispose();
        saved.flags.R01_HOME=true;
        for(const b of [snail,cannon,fly])saved.flags[b.id+'.seen']=true;
        saved.rewards[cannon.id]='pending';
        saved.rewards[fly.id]='claimed';
        return create(saved);
    };
    await f.start();
    const panel=f.boot.panel,{label,keys}=fieldControls(f),app=f.context.application;
    const seq=app.snapshot.commandSequence;
    keys('KEY_J');f.choose('赏金追踪');
    assert.deepEqual(panel.options.map(o=>o.label),[cannon.label,snail.label,fly.label,'铆牙']);
    f.choose(snail.label);f.choose('定位入口');
    assert.equal(panel.options[panel.focus].label,gate.label);
    assert.match(label('MapScope'),/废油分离场/);
    keys('ESCAPE');assert.equal(label('PanelTitle'),snail.label);
    f.choose('查看口信');
    const body=panel.interactionNode.children.find(n=>n.name==='InteractionBody').getComponent(f.cc.Label);
    assert.equal(body.string,snail.report.tracking);
    keys('ESCAPE','ESCAPE');
    for(const [target,phase] of [[cannon,'pending'],[fly,'aftermath']]){
        f.choose(target.label);
        assert.deepEqual(panel.options.map(o=>o.label),['查看口信']);
        assert.ok(label('PanelBody').includes(target.report[phase]));
        keys('ESCAPE');
    }
    assert.equal(app.snapshot.commandSequence,seq);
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
        hero.position={...hero.position,mapId:room,x:2,y:1,facing:'east'};
        saved.map.mapId=room;
        saved.flags.R01_FATHER_NEWS=true;
        saved.flags.R01_HOME=true;
        return create(saved);
    };
    await f.start(true); f.choose('实验室序章'); await f.enterName();
    const app=f.context.application,panel=f.boot.panel;
    const tap=k=>{const event={keyCode:f.cc.KeyCode[k]};f.cc.input.emit('down',event);f.cc.input.emit('up',event);};
    const label=name=>panel.root.children.find(n=>n.name===name).getComponent(f.cc.Label).string;
    const select=text=>{
        const index=panel.options.findIndex(option=>option.label===text);
        assert.ok(index>=0,`${text}: ${panel.options.map(option=>option.label).join(', ')}; ${f.boot.message}`);
        tap('DIGIT_'+(index+1));
    };
    tap('KEY_J'); select('调查线索');
    select('让爹也试试');
    assert.match(label('PanelBody'),/旧记事本/);
    tap('ESCAPE'); assert.equal(label('PanelTitle'),'调查线索');
    tap('ESCAPE'); select('赏金追踪'); assert.match(label('PanelBody'),/公会/);
    tap('ESCAPE'); select('旅程回顾'); assert.match(label('PanelBody'),/与父亲团聚/);
    tap('ESCAPE'); select('讨伐记录');
    assert.equal(label('PanelTitle'),'讨伐记录');
    assert.match(label('PanelBody'),/获胜 0 场/);
    select('设定金币目标');
    assert.equal(label('PanelTitle'),'设定金币目标');
    const input=panel.root.children.find(n=>n.name==='GoldGoalInput').getComponent(f.cc.EditBox);
    input.string='-5';
    input.node.emit('editing-return');
    assert.match(label('RenameHint'),/请输入/);
    const {press}=fieldControls(f);
    press('up','left','South');assert.equal(input.string,'');
    press('down','down','South');assert.equal(input.string,'1');
    press('down','left','South','South');assert.equal(input.string,'100');
    assert.equal(app.snapshot.townLife?.goldGoal||0,0,'choosing digits alone cannot change the goal');
    press('Start');
    assert.equal(label('PanelTitle'),'讨伐记录');
    assert.match(label('PanelBody'),/100 G/);
    assert.equal(app.snapshot.townLife.goldGoal,100);
    tap('ESCAPE'); tap('ESCAPE');
    f.boot.menus.保存.node.emit('end');
    const stored=f.store.get('mmw.cocos.v1');
    assert.ok(stored);
    tap('KEY_E');
    for(let page=0;panel.interactionActive && page<6;page++) tap('KEY_E');
    select('回家隐退');
    assert.equal(label('PanelTitle'),'隐退');
    const before=app.snapshot;
    select('确认隐退');
    assert.match(label('PanelTitle'),/隐退结局/);
    select('查看战绩');
    assert.match(label('PanelBody'),/获胜 0 场/);
    tap('ESCAPE'); assert.match(label('PanelTitle'),/隐退结局/);
    select('继续探索');
    assert.equal(panel.active,false);
    assert.deepEqual(app.snapshot.map,before.map);
    assert.deepEqual(app.snapshot.ecs,before.ecs);
    assert.equal(f.store.get('mmw.cocos.v1'),stored);
    assert.equal(f.store.has('mmw.cocos.v1.backup'),false);
    f.boot.onDestroy();
});
function battleViewFixture(cc) {
    const {BattlePresenter}=load('BattlePresenter.ts',{
        '../../simulation/systems/BattleRecoverySystem':loadPresentation('simulation/systems/BattleRecoverySystem.ts'),
        './CreatorViewport':load('CreatorViewport.ts',{cc}),
        '../../simulation/ecs/EntityQueries':require('../.logic-build/simulation/ecs/EntityQueries'),
        '../../simulation/systems/VehicleSystem':require('../.logic-build/simulation/systems/VehicleSystem'),
        '../../content/definitions/ChapterItems':require('../.logic-build/content/definitions/ChapterItems'),
        cc,'../../infrastructure/cocos/V1Resources':{animationFrame:()=>({x:0,y:0,w:32,h:32})},
        '../../simulation/contracts/Contracts':contracts,'../../content/definitions/BattleDefinition':definitions,
        '../shared/BattlePlayback':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattlePlayback.ts'),
        '../shared/BattleLog':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleLog.ts'),
        '../shared/BattleTargets':loadPresentation('presentation/shared/BattleTargets.ts'),
        '../shared/BattleMenu':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleMenu.ts'),
        '../shared/BattleScene':require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleScene.ts'),
    });
    const presenter=new BattlePresenter();presenter.node=new cc.Node();
    const assets={sounds:{encounter:'original-encounter',cursor:'cursor',confirm:'confirm',cancel:'cancel',deny:'deny',
            cannon:'cannon',cannonImpact:'cannonImpact',enemy:'enemy',impact:'impact',guard:'guard',shot:'shot',victory:'victory',
            deflect:'deflect',armor:'armor',hull:'hull',aim:'aim',spray:'spray'},textures:{},
        battle:require('../assets/resources/gameplay/v1/battle-data.json'),
        hero:require('../assets/resources/gameplay/v1/hero-animations.json'),
        tank:require('../assets/resources/gameplay/v1/tank-animations.json'),
        monsters:{monsters:Object.values(definitions.enemies).map(e=>({id:e.spriteId,frames:Array(2).fill({rect:{x:0,y:0,width:32,height:32}})}))}};
    return { presenter, assets };
}

function freightBattleSave(maps,vehicle={}) {
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const save=structuredClone(new GameWorld(maps).snapshot()),mapId='r06_freight';
    Object.assign(save.flags,{R01_HOME:true,R01_FIRST_TANK:true,'bounty.r06.span_walker.seen':true});
    const part=key=>save.ecs.entities.find(e=>e.components.identity?.persistentId===key).components;
    for(const key of [contracts.HERO,contracts.TANK])part(key).position={mapId,x:25,y:14,facing:'east'};
    part(contracts.HERO).driver.mode='drive';
    const car=part(contracts.TANK).vehicle;
    Object.assign(car,{sp:car.maxSp,ammo:32},vehicle);
    Object.assign(save.map,{mapId,safeDistance:0,encounterDistance:maps[mapId].encounterRules.maxSteps});
    save.random.encounter=1;
    return save;
}

test('enemy intelligence follows a numbered target, never fires on sprite tap and resumes the intended attack',async t=>{
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const {maps}=assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const port={async prepare(){return {instanceId:'freight',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,1,freightBattleSave(maps));
    t.after(()=>{p.onDestroy();app.dispose();});
    assert.ok(await app.start());p.bind(app,assets);
    assert.ok(app.send({type:'Interact',objectId:'sign.r06.east_bridge'}).ok);
    assert.ok(app.snapshot.flags['bounty.r06.span_walker.radio']);
    assert.ok(app.send({type:'Move',direction:'east'}).ok);
    const keys=(...values)=>values.forEach(k=>p.keyboard(k));
    keys('intel');assert.equal(p.intel,undefined);
    keys('skip','intel');
    assert.match(p.status.string,/通话 3\/4.*鸣沙旅店店主/);
    assert.match(p.log.string,/两排窟窿[\s\S]*防重炮/);
    keys('west');
    assert.match(p.status.string,/口信.*鸣沙旅店店主/);
    assert.match(p.log.string,/支腿一钉死/);
    keys('confirm','confirm');assert.match(p.status.string,/钻壳弹.*0 发/);
    assert.match(p.log.string,/未装填/);
    keys('back',5,1,'confirm','skip',5,1,'confirm','skip');
    const before=app.snapshot;
    assert.equal(before.battle.round,2);
    keys('confirm','south','east');
    const aim=()=>p.menu.targetForEntry(p.entries[p.menuCursor].id,app.snapshot);
    const second=aim(),oldScope=p.cursorScope;
    assert.match(p.context.string,/目标 2\/2/);
    p.intelButton.emit('end');
    assert.notEqual(p.cursorScope,oldScope);
    assert.match(p.informationHeading.string,/拾铁巨蚁 2\/2/);
    assert.equal(p.intel.rows[p.intel.index].id,second.slice(6));
    assert.match(p.log.string,/第 1 回合.*啃咬[\s\S]*第 2 回合/);
    p.targets[0].emit('end');
    assert.match(p.informationHeading.string,/拆桥行者/);
    assert.match(p.status.string,/预警.*拆桥重炮/);
    assert.match(p.log.string,/打下支腿/);
    for(const [width,height] of [[390,844],[844,390],[1280,720]]){
        cc.screen.windowSize={width,height};p.update(.016);
        const prev=p.intelPage, next=p.intelButton;
        assert.ok(prev.position.x+prev.getComponent(cc.UITransform).width/2<=next.position.x-next.getComponent(cc.UITransform).width/2+.01);
        next.emit('end'); assert.match(p.log.string,/支腿一钉死/);
        prev.emit('end'); assert.match(p.log.string,/打下支腿/);
    }
    keys('intel');
    assert.equal(p.cursorScope,oldScope);assert.equal(aim(),second);
    assert.deepEqual(app.snapshot,before);
    keys('confirm','intel');
    assert.equal(p.intel,undefined);
    assert.equal(app.snapshot.battle.round,3);
    keys('skip');
    assert.equal(p.playback.partyAmmo[contracts.HERO].main,31);
});

async function freightBattleInput(t,vehicle) {
    const f=await bootstrapFixture(),{boot,cc}=f;
    await f.start();
    const {presenter:p,assets}=battleViewFixture(cc);
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    Object.assign(f.assets,assets);
    const save=freightBattleSave(assets.content.maps,vehicle);
    boot.battleView=p;
    t.after(()=>{p.onDestroy();boot.onDestroy();});
    await boot.launchApplication(()=>boot.createApplication(save),'','测试断桥货场');
    const app=f.context.application,{keys,press}=fieldControls(f);
    assert.equal(app.snapshot.map.mapId,'r06_freight');
    const encounter=app.send({type:'Move',direction:'east'});
    assert.ok(encounter.ok,encounter.error);
    assert.equal(app.snapshot.battle?.bountyId,'bounty.r06.span_walker');
    keys('SPACE');
    assert.equal(p.playback.busy,false);
    const slot=id=>p.controls[p.entries.findIndex(entry=>entry.id===id)];
    const focus=()=>p.entries[p.menuCursor].id;
    const car=()=>app.snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===contracts.TANK).components.vehicle;
    return {app,p,cc,keys,press,slot,focus,car};
}

test('enemy intelligence shell aiming preserves the second ant until a separate confirmation',async t=>{
    const {app,p,cc,keys,press,focus,car}=await freightBattleInput(t,{loadedShells:{'shell.drowse':2}});
    const before=app.snapshot;
    const ants=before.ecs.entities.filter(e=>e.components.battleUnit?.definitionId==='ant').map(e=>e.components.battleUnit.unitId);
    assert.equal(ants.length,2);
    const second=ants[1];
    const shellPage=()=>{
        assert.match(p.informationHeading.string,/拾铁巨蚁 2\/2/);
        assert.match(p.status.string,/弹种.*安眠雾弹.*2 发/);
        assert.ok(p.intelAim.active);
    };
    const aimed=()=>{
        assert.equal(p.intel,undefined);
        assert.equal(p.menu.page,'targets');
        assert.equal(p.menu.targetForEntry(focus(),app.snapshot),'enemy:'+second);
        assert.match(p.context.string,/目标 2\/2/);
        assert.match(p.commandHeading.string,/安眠雾弹/);
        assert.deepEqual(app.snapshot,before);
    };

    keys('KEY_M','ARROW_DOWN','ARROW_DOWN','PAGE_DOWN');
    shellPage();
    keys('KEY_Z');aimed();
    keys('KEY_X');
    assert.equal(focus(),'shell.drowse');
    keys('KEY_X');
    assert.equal(focus(),'ammo');
    assert.deepEqual(app.snapshot,before);

    p.intelButton.emit('end');
    p.controls[p.intel.rows.findIndex(row=>row.id===second)].emit('end');
    p.intelButton.emit('end');
    shellPage();
    for(const [width,height] of [[1280,720],[390,844],[844,390],[320,568]]) {
        cc.screen.windowSize={width,height};p.update(.016);
        const back=p.controls[p.intel.rows.length],aim=p.intelAim;
        const edge=(node,side)=>node.position.x+side*node.getComponent(cc.UITransform).width/2;
        assert.ok(back.active&&aim.active);
        assert.ok(edge(back,1)<=edge(aim,-1)+.01,width+'×'+height);
        assert.ok(edge(back,-1)>=p.layout.commands.x-p.layout.commands.width/2);
        assert.ok(edge(aim,1)<=p.layout.commands.x+p.layout.commands.width/2);
    }
    p.intelAim.emit('end');aimed();
    keys('KEY_X','KEY_X');
    assert.deepEqual(app.snapshot,before);

    press('North','down','down','right');
    shellPage();
    press('South');aimed();
    press('South');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(app.snapshot.battle.round,before.battle.round+1);
    const shot=app.currentUpdate.events.find(e=>e.type==='BattleActionResolved'&&e.data.shellId==='shell.drowse');
    assert.equal(shot?.data.targetId,second);
    assert.equal(car().loadedShells['shell.drowse'],1);
    assert.equal(car().ammo,32);
});

test('enemy intelligence shows shell stock without aiming when the main gun is broken',async t=>{
    const {app,p,keys}=await freightBattleInput(t,{loadedShells:{'shell.drowse':2},partDamage:{mainGun:'broken'}});
    const before=app.snapshot;
    keys('KEY_M','ARROW_DOWN','ARROW_DOWN','PAGE_DOWN');
    assert.match(p.informationHeading.string,/拾铁巨蚁 2\/2/);
    assert.match(p.status.string,/弹种.*安眠雾弹.*2 发/);
    assert.match(p.log.string,/已损坏/);
    assert.equal(p.intelAim.active,false);
    keys('KEY_Z');
    assert.ok(p.intel);
    keys('KEY_X');
    assert.deepEqual(app.snapshot,before);
});

test('enemy intelligence can cancel the automatic reserve shell after the last regular round',async t=>{
    const {app,p,keys,car,slot}=await freightBattleInput(t,{
        ammo:1,secondaryGun:null,special:null,loadedShells:{'shell.bore':2},
    });
    keys('KEY_Z','KEY_Z','SPACE');
    assert.equal(car().ammo,0);
    const before=app.snapshot;
    const tick=n=>{for(let i=0;i<n;i++)p.update(.1);};
    const start=()=>{
        for(const id of ['auxiliary','presentation','automatic']) slot(id).emit('end');
        assert.ok(p.autoButton.active);
        assert.match(p.caption.string,/钻壳弹.*拆桥行者.*2 → 1 发/);
    };
    start();tick(6);
    keys('KEY_M');tick(10);
    assert.ok(p.intel);
    assert.equal(p.autoButton.active,false);
    keys('KEY_X');tick(10);
    assert.deepEqual(app.snapshot,before);

    start();tick(6);
    p.autoButton.emit('start');p.autoButton.emit('end');tick(10);
    assert.equal(p.autoButton.active,false);
    assert.deepEqual(app.snapshot,before);
    start();tick(7);
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(car().ammo,0);
    assert.equal(car().loadedShells['shell.bore'],1);
});

test('bounty targeting uses the full enemy pose and keeps the accompanying gun separate in both orientations',async t=>{
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {maps}=assets.content=require('../assets/resources/gameplay/v1/region01.json');
    assets.monsters=require('../assets/resources/gameplay/v1/monsters-animations.json');
    const save=structuredClone(new GameWorld(maps).snapshot()),mapId='r02_tideworks';
    Object.assign(save.flags,{R01_HOME:true,R01_FIRST_TANK:true,'bounty.r02.dry_pump.seen':true});
    const part=key=>save.ecs.entities.find(e=>e.components.identity?.persistentId===key).components;
    for(const key of [contracts.HERO,contracts.TANK])part(key).position={mapId,x:20,y:6,facing:'east'};
    part(contracts.HERO).driver.mode='drive';
    const car=part(contracts.TANK).vehicle;car.sp=car.maxSp;car.ammo=32;
    Object.assign(save.map,{mapId,safeDistance:0,encounterDistance:maps[mapId].encounterRules.maxSteps});
    save.random.encounter=1;
    const port={async prepare(){return {instanceId:'pump',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,1,save);
    t.after(()=>{p.onDestroy();app.dispose();});
    assert.ok(await app.start());p.bind(app,assets);assert.ok(app.send({type:'Move',direction:'east'}).ok);
    p.keyboard('skip');p.keyboard(5);p.keyboard(1);p.keyboard('confirm');p.keyboard('skip');
    assert.equal(app.snapshot.battle.round,1);
    for(const [width,height] of [[1280,720],[390,844]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.match(p.threat.string,/拒水旧泵将使出碎渣压喷[\s\S]*断管生物炮将使出断管炮击/);
        assert.equal(p.threat.string.includes('\n'),width<height);
        p.keyboard('confirm');assert.equal(p.menu.page,'targets');
        assert.deepEqual(p.entries.slice(0,2).map(e=>e.status),['通缉',undefined]);
        const [boss,gun]=p.targets.map(n=>n.getComponent(cc.UITransform));
        assert.equal(boss.width,Math.round(155*1.24));assert.equal(boss.height,Math.round(128*1.24));
        assert.equal(gun.width,180);assert.equal(gun.height,132);
        if (width<height) {
            assert.ok(p.layout.vertical);
            assert.ok(p.targets[0].position.y-boss.height/2>p.targets[1].position.y+gun.height/2);
        } else {
            assert.ok(!p.layout.vertical);
            assert.ok(p.targets[0].position.x+boss.width/2<p.targets[1].position.x-gun.width/2);
        }
        p.keyboard('back');
    }
    p.keyboard('confirm');p.targets[1].emit('end');
    assert.equal(app.snapshot.battle.round,2);assert.equal(app.snapshot.ecs.entities[1].components.vehicle.ammo,31);
});

test('bounty victories wait for confirmation and keep deferred payment out of the battle wallet',async t=>{
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {maps}=assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const save=structuredClone(new GameWorld(maps).snapshot()),mapId='r04_oilworks',id='bounty.r04.tar_shell';
    Object.assign(save.flags,{R01_HOME:true,R01_FIRST_TANK:true,[id+'.seen']:true});
    const part=key=>save.ecs.entities.find(e=>e.components.identity?.persistentId===key).components;
    for(const key of [contracts.HERO,contracts.TANK])part(key).position={mapId,x:8,y:8,facing:'east'};
    part(contracts.HERO).driver.mode='drive';
    const car=part(contracts.TANK).vehicle;
    car.sp=car.maxSp;car.ammo=32;
    save.map.mapId=mapId;save.map.safeDistance=0;save.map.encounterDistance=maps[mapId].encounterRules.maxSteps;
    save.random.encounter=1;
    const port={async prepare(){return {instanceId:'oilworks',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,1,save);
    t.after(()=>{p.onDestroy();app.dispose();});
    assert.ok(await app.start());p.bind(app,assets);
    const gold=()=>app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
    const before=gold();
    assert.ok(app.send({type:'Move',direction:'east'}).ok);p.keyboard('skip');
    assert.equal(app.snapshot.battle?.bountyId,id);assert.match(p.wanted.string,/通缉.*油皮甲螺/);
    assert.ok(!p.threat.node.active);
    p.keyboard('confirm');p.keyboard('confirm');
    assert.equal(app.snapshot.battle.round,1);assert.ok(!p.threat.node.active,'no spoiler while the enemy is still acting');
    p.keyboard('skip');assert.ok(p.threat.node.active);
    assert.match(p.threat.string,/油皮甲螺将使出废酸喷雾/);
    const seq=app.snapshot.commandSequence;
    for(const [width,height] of [[1280,720],[960,540],[640,480],[390,844]]){
        cc.screen.windowSize={width,height};p.update(0);
        p.keyboard('confirm');assert.equal(p.menu.page,'targets');assert.ok(p.threat.node.active);
        const box=label=>{const {x,y}=label.node.position,{width:w,height:h}=label.node.getComponent(cc.UITransform);
            return {l:x-w/2,r:x+w/2,t:y+h/2,b:y-h/2};};
        const alert=box(p.threat);
        for(const other of [p.title,p.region,p.wanted]) {
            const q=box(other);assert.ok(alert.l>=q.r || alert.r<=q.l || alert.t<=q.b);
        }
        assert.ok(alert.t<=p.layout.top && alert.b>p.layout.captionY);
        p.keyboard('back');assert.equal(app.snapshot.commandSequence,seq);
    }
    p.keyboard('confirm');p.keyboard('confirm');p.keyboard('skip');
    assert.equal(app.snapshot.battle.round,2);assert.ok(!p.threat.node.active);
    for(let i=0;i<20&&app.snapshot.battle.phase==='command';i++){
        p.keyboard('confirm');p.keyboard('confirm');p.keyboard('skip');
    }
    assert.ok(!p.threat.node.active);
    assert.equal(app.snapshot.battle.outcome,'victory');
    for(let i=0;i<40;i++)p.update(.1);
    assert.equal(app.snapshot.battle.phase,'result');assert.ok(p.wanted.node.active);
    assert.match(p.wanted.string,/讨伐成功.*油皮甲螺.*26000G/);assert.match(p.caption.string,/回锈河公会/);
    assert.match(p.report.journalPages[0],/26000G 由锈河公会另付/);
    assert.equal(gold(),before+app.snapshot.battle.gold);
    p.keyboard('back');p.keyboard('back');p.keyboard('confirm');
    assert.equal(app.snapshot.battle,null);assert.equal(app.snapshot.rewards[id],'pending');
    assert.equal(gold(),before+definitions.enemies.tar_shell.gold);
    assert.equal(definitions.battleBounty(undefined,definitions.RIVETJAW_OBJECT).payout,1000);
    assert.equal(definitions.battleBounty(undefined,definitions.H07_EVENT),undefined);
});

for(const surface of [true,false]) test('H-07 defeat directs the crew to the '+(surface?'surface ramp':'transfer room')+' and keeps checkpoint money in the journal',async t=>{
    const {cc}=engine(), {presenter,assets}=battleViewFixture(cc);
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {maps}=assets.content, {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
    const save=createHunterStart(new GameWorld(maps).snapshot(),maps,'灰雀');
    save.map.mapId='r01_factory';
    Object.assign(save.flags,{R01_HUNTER_START:surface,R01_HOME:surface,R01_FIRST_TANK:true,
        R01_HUNTER_BOARDED:surface,R01_FACTORY_OPEN:true,R01_SURFACE:surface});
    const part=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const direction=surface?'west':'east';
    for(const id of [contracts.HERO,contracts.TANK]) {
        Object.assign(part(save,id).position,{mapId:'r01_factory',x:surface?17:11,y:13,facing:direction});
    }
    part(save,contracts.HERO).driver.mode='drive';
    Object.assign(part(save,contracts.TANK).vehicle,{ammo:0,sp:0});
    part(save,contracts.INVENTORY).inventory.money=183;
    const port={async prepare(){return {instanceId:'factory',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,1,save);
    t.after(()=>{presenter.onDestroy();app.dispose()});
    assert.ok(await app.start());presenter.bind(app,assets);presenter.setModePreferences({animations:false});
    const first=app.send({type:'Move',direction});
    assert.ok(first.ok&&first.snapshot.battle,first.error);
    const battleId=app.snapshot.battle.id;
    for(let n=0;n<80&&app.snapshot.battle.phase==='command';n++)
        assert.ok(app.send({type:'BattleAction',battleId,action:{type:'Defend'}}).ok);
    assert.equal(app.snapshot.battle.outcome,'defeat');
    const where=surface?'地表坡道':'转运间';
    assert.ok(presenter.finish.getComponent(cc.Label).string.includes(where));
    assert.ok(presenter.log.string.includes(where));
    assert.match(presenter.balances.string,/183 G/);
    assert.doesNotMatch(presenter.log.string,/损失|修理铺/);
    presenter.keyboard('confirm');
    assert.equal(app.snapshot.battle,null);
    assert.deepEqual(actor(app).position,{...maps.r01_factory.spawns[surface?'from_surface':'from_lab'],mapId:'r01_factory'});
    assert.equal(part(app.snapshot,contracts.INVENTORY).inventory.money,183);
    assert.deepEqual(part(app.snapshot,contracts.TANK).vehicle,part(save,contracts.TANK).vehicle);
    assert.match(presenter.recentBattle.money,/183 G/);
    assert.ok(presenter.recentBattle.lines[0].includes(where));
    assert.ok(app.currentUpdate.events.find(e=>e.type==='BattleFinished').data.text.includes(where));
});

test('full crew reports snap to whole measured rows and page without sending another battle order', async t => {
    const {cc}=engine(), {presenter,assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();
    t.after(()=>{presenter.onDestroy();app.dispose()});
    presenter.bind(app,assets);
    app.send({type:'Move',direction:'east'});
    presenter.playback.skip();presenter.update(0);
    const sequence=app.snapshot.commandSequence;
    let y=0;
    const height=node=>node.getComponent(cc.UITransform).height;
    presenter.readoutScroll={
        scrollToTop(){y=0},scrollToBottom(){y=height(presenter.readoutContent)-height(presenter.readout)},
        getScrollOffset(){return {x:0,y}},stopAutoScroll(){},scrollToOffset(position){y=position.y},
    };
    for(const [w,h] of [[1280,720],[852,393],[393,852],[320,568]]){
        cc.screen.windowSize={width:w,height:h};
        presenter.applyLayout();presenter.placeReadout(3);
        const log=presenter.log, line=log.lineHeight, padding=5.2;
        log.updateRenderData=()=>log.node.getComponent(cc.UITransform).setContentSize(presenter.readoutWidth,line*9+padding);
        presenter.updateReadout('', '战报'.repeat(9),false);
        const visible=height(presenter.readout);
        assert.ok(visible<=presenter.readoutAvailable);
        const rows=Math.round((visible-padding)/line);
        assert.ok(rows>=1 && Math.abs(rows*line+padding-visible)<.01);
        const bottom=y;
        assert.ok(Math.abs(bottom-(9-rows)*line)<.01);
        presenter.keyboard('pageUp');
        assert.ok(Math.abs(y-Math.max(0,bottom-rows*line))<.01);
        presenter.keyboard('pageDown');
        assert.ok(Math.abs(y-bottom)<.01);
        presenter.updateReadout('PAG40','',false);
        presenter.keyboard('pageDown');
        assert.equal(y,0);
        assert.equal(app.snapshot.commandSequence,sequence);
    }
});

test('battle supplies page through stocked medicines and armor packs with a visible return button', async t=>{
    const {cc} = engine(), {presenter,assets} = battleViewFixture(cc);
    const {GameWorld} = require('../.logic-build/simulation/GameWorld');
    const {maps} = content(1);
    const save = structuredClone(new GameWorld(maps).snapshot());
    const find = (state,id) => state.ecs.entities.find(entry=>entry.components.identity.persistentId===id).components;
    Object.assign(find(save,contracts.HERO).actor,{hp:37,corrosion:2});
    find(save,contracts.TANK).vehicle.sp=20;
    find(save,contracts.INVENTORY).inventory.items=[
        'item.heal','item.fc.aa','item.fc.ab','item.fc.ac','item.fc.ad',
        'item.repair','item.fc.ce','item.fc.cf','item.fc.d0','item.fc.d1',
    ].map((templateId,i)=>({instanceId:'battle.supply.'+i,templateId}));
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,123,save);
    t.after(()=>{presenter.onDestroy();app.dispose();});
    assert.ok(await app.start());
    presenter.bind(app,assets);
    assert.ok(app.send({type:'Move',direction:'east'}).ok);
    presenter.playback.skip();presenter.update(0);
    const before=app.snapshot;
    const control=id=>presenter.controls[presenter.entries.findIndex(row=>row.id===id)];
    const click=id=>{const button=control(id);assert.ok(button?.active,id);button.emit('end');};
    const focus=()=>presenter.entries[presenter.menuCursor]?.id;
    click('items');
    assert.equal(focus(),'spray','an available remedy can be on an item page after the first page');
    assert.match(control('items-next').getComponent(cc.Label).string,/2\/3/);
    presenter.keyboard('pageUp');
    assert.match(control('items-next').getComponent(cc.Label).string,/1\/3/);
    assert.ok(control('back').active);
    click('items-next');click('items-next');
    assert.match(control('items-next').getComponent(cc.Label).string,/3\/3/);
    for (const [width,height] of [[390,844],[844,390]]) {
        cc.screen.windowSize={width,height};presenter.update(0);
        assert.ok(control('back').active && control('pag_max').active);
        assert.deepEqual(app.snapshot,before);
    }
    click('back');assert.equal(focus(),'items');
    click('items');presenter.keyboard('pageDown');
    click('pag_max');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    const inventory=find(app.snapshot,contracts.INVENTORY).inventory;
    assert.ok(!inventory.items.some(item=>item.templateId==='item.fc.d0'));
    assert.ok(inventory.items.some(item=>item.templateId==='item.fc.ad'));
    assert.ok(app.currentUpdate.events.some(event=>event.data.kind==='repair'&&event.data.actionName==='PAGLL'));
});

test('rescue shows a translucent target only during selection and the fallen sprite accepts a single tap',async t=>{
    const {cc}=engine(), {presenter:p,assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();t.after(()=>{p.onDestroy();app.dispose();});
    const ecs=app.world.ecs, id='actor.test.mechanic', home=actor(app).position;
    ecs.create({identity:{persistentId:id,kind:'actor',templateId:id},partyMember:{role:'mechanic',name:'温缆',home},position:home,
        actor:{hp:1,maxHp:62,corrosion:2,level:1,footTalent:4,drivingTalent:2},driver:{actorId:id,vehicleId:'',mode:'walk'}});
    const inv=ecs.query('inventory')[0], bag=ecs.get(inv,'inventory');
    bag.items.push({templateId:'item.fc.b1',instanceId:'test.ally.pill'});ecs.set(inv,'inventory',bag);ecs.flush();
    p.bind(app,assets);
    assert.ok(app.send({type:'Move',direction:'east'}).ok);
    for(const actorId of [contracts.HERO,id]) {
        const r=app.send({type:'BattleAction',battleId:app.snapshot.battle.id,action:{type:'Defend',actorId}});
        assert.ok(r.ok,r.error);
    }
    p.playback.skip();p.update(0);
    const before=app.snapshot;
    const translucent=()=>p.sprites.filter(n=>n.active&&n.getComponent(cc.Sprite).color.values[3]===115).length;
    assert.equal(translucent(),0);
    p.controls[p.entries.findIndex(row=>row.id==='items')].emit('end');
    assert.equal(p.entries[p.menuCursor].id,'revive_pill');
    p.keyboard('confirm');assert.equal(p.menu.page,'recipients');
    assert.match(p.context.string,/0 → 31/);
    for(const [width,height] of [[390,844],[1280,720]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.equal(translucent(),1);
        assert.ok(p.texts.some(t=>t.node.active && t.string==='→ 温缆 倒地'));
    }
    p.keyboard('back');assert.equal(translucent(),0);
    assert.deepEqual(app.snapshot,before);
    p.keyboard('confirm');
    const ally=p.targets[1];assert.ok(ally.active);ally.emit('end');ally.emit('end');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id).components.actor.hp,31);
});

test('touching a party sprite directs a kit, tapping again does not submit for the next member, and X restores items',async t=>{
    const {cc}=engine(), {presenter:p,assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();t.after(()=>{p.onDestroy();app.dispose();});
    const ecs=app.world.ecs, id='actor.test.mechanic', home=actor(app).position;
    ecs.create({identity:{persistentId:id,kind:'actor',templateId:id},partyMember:{role:'mechanic',name:'温缆',home},position:home,
        actor:{hp:37,maxHp:80,level:1,footTalent:10,drivingTalent:10},driver:{actorId:id,vehicleId:'',mode:'walk'}});
    const inv=ecs.query('inventory')[0], bag=ecs.get(inv,'inventory');
    bag.items.push({templateId:'item.heal',instanceId:'test.ally.kit'});ecs.set(inv,'inventory',bag);ecs.flush();
    p.bind(app,assets);
    assert.ok(app.send({type:'Move',direction:'east'}).ok);
    p.playback.skip();p.update(0);
    const before=app.snapshot;
    const click=id=>p.controls[p.entries.findIndex(row=>row.id===id)].emit('end');
    click('items');click('heal');
    assert.equal(p.menu.page,'recipients');assert.equal(p.menuCursor,1);
    assert.match(p.context.string,/37 → 80/);
    assert.match(p.status.string,/→ 温缆/);
    const [leader,ally,third]=p.targets;
    assert.equal(third.active,false);
    assert.ok(ally.active&&leader.active&&ally.position.y>leader.position.y);
    assert.ok(ally.position.y-leader.position.y>ally.getComponent(cc.UITransform).height);
    assert.ok(p.background.position.y>ally.position.y, 'the upper driver stays below the forest horizon');
    cc.screen.windowSize={width:390,height:844};p.update(0);
    assert.ok(p.layout.vertical);
    assert.ok(leader.position.y-ally.position.y>ally.getComponent(cc.UITransform).height);
    const tag=p.texts.find(t=>t.node.active && t.string==='→ 温缆');
    assert.ok(tag && tag.node.position.y<ally.position.y);
    assert.ok(tag.node.position.y-tag.fontSize/2>ally.position.y-ally.getComponent(cc.UITransform).height/2);
    leader.emit('end');assert.match(p.context.string,/已满/);
    assert.deepEqual(app.snapshot,before);
    p.keyboard('back');assert.equal(p.entries[p.menuCursor].id,'heal');
    p.keyboard('confirm');ally.emit('end');
    assert.equal(app.snapshot.battle.queuedActions[contracts.HERO].targetId,id);
    assert.match(p.status.string,/参丸→温缆/);
    assert.equal(ally.active,false);
    const queued=app.snapshot;ally.emit('end');assert.deepEqual(app.snapshot,queued);
    p.keyboard('north');
    assert.match(p.caption.string,/撤回预览.*参丸 → 温缆/);
    assert.ok(p.texts.some(t=>t.node.active && t.string==='→ 温缆'));
    for (const [width,height] of [[390,844],[320,568],[844,390],[1280,720]]){
        cc.screen.windowSize={width,height};p.update(0);
        const {commands,info,stage}=p.layout;
        if(width<height){
            assert.equal(info.width,commands.width);
            assert.ok(info.width>560 && info.y-info.height/2>commands.y+commands.height/2);
            assert.ok(stage.y-stage.height/2>info.y+info.height/2);
        } else assert.equal(info.y,commands.y);
        const edge=p.readout.getComponent(cc.UITransform).height/2;
        assert.ok(p.readout.position.y-edge>=info.y-info.height/2,'message pane stays above commands');
        assert.ok(p.readout.position.y+edge<=p.status.node.position.y-p.status.node.getComponent(cc.UITransform).height/2);
        assert.match(p.caption.string,/撤回预览.*参丸 → 温缆/);
        assert.equal(p.entries[p.menuCursor].id,'back');
    }
    assert.equal(ally.active,false);assert.deepEqual(app.snapshot,queued);
    p.keyboard('back');
    assert.equal(p.entries[p.menuCursor].id,'items');assert.deepEqual(app.snapshot.ecs,before.ecs);
    assert.doesNotMatch(p.caption.string,/撤回/);
    p.keyboard('confirm');assert.equal(p.entries[p.menuCursor].id,'heal');
    p.keyboard('confirm');assert.equal(p.entries[p.menuCursor].id,'ally:'+id);
    p.keyboard('back');p.keyboard('back');
    assert.deepEqual(app.snapshot.ecs,before.ecs);
    click('main');
    assert.ok(leader.active&&leader.position.x<0);
    assert.equal(leader.getComponent(cc.UITransform).width,180);
    leader.emit('end');
    const aim=app.snapshot;
    assert.match(p.status.string,/45炮→/);
    assert.equal(aim.battle.activeMemberId,id);
    p.keyboard('north');
    assert.equal(p.entries[p.menuCursor].id,'back');
    assert.match(p.caption.string,/撤回预览.*45炮/);
    assert.ok(!leader.active,'the marker is a preview, not a second clickable attack');
    click('attack');
    assert.match(p.caption.string,/也瞄准了这个目标/);
    assert.deepEqual(app.snapshot,aim);
    p.keyboard('back');p.keyboard('back');
    assert.doesNotMatch(p.status.string,/45炮→/);
    assert.doesNotMatch(p.caption.string,/瞄准|撤回/);
    assert.deepEqual(app.snapshot.ecs,before.ecs);
});

test('shoulder buttons, touch and page keys switch only legal shots, keep aim and unwind to the current weapon',async t=>{
    const f=await hunterInput(t,'drive',1),{boot,cc}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys,press}=fieldControls(f);
    const ecs=app.world.ecs, vehicle=ecs.query('vehicle')[0], car=ecs.get(vehicle,'vehicle');
    car.loadedShells={'shell.fragment':1,'shell.bore':1};
    ecs.set(vehicle,'vehicle',car);ecs.flush();
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE');
    const before=app.snapshot,focus=()=>p.entries[p.menuCursor].id;
    assert.equal(p.nextWeapon.active,false);
    keys('KEY_Z');
    const target=focus();
    assert.match(target,/^enemy:/);
    const name=node=>node.getComponent(cc.Label).string;
    assert.match(name(p.previousWeapon),/钻壳弹/);assert.match(name(p.nextWeapon),/破片弹/);
    assert.match(p.caption.string,/PgDn 换武器/);
    for(const [width,height] of [[1280,720],[390,844],[844,390],[320,568]]){
        cc.screen.windowSize={width,height};p.update(.016);
        const row=[p.controls[p.entries.length-1],p.previousWeapon,p.nextWeapon];
        const edge=(n,side)=>n.position.x+side*n.getComponent(cc.UITransform).width/2;
        row.forEach((n,i)=>{
            assert.ok(n.active);
            assert.ok(edge(n,-1)>=p.layout.commands.x-p.layout.commands.width/2);
            assert.ok(edge(n,1)<=p.layout.commands.x+p.layout.commands.width/2);
            if(i)assert.ok(edge(row[i-1],1)<=edge(n,-1)+.01);
        });
    }
    const finger={getID:()=>7};
    p.controls[p.menuCursor].emit('start',finger);
    press('R1');
    p.controls[p.menuCursor].emit('end',finger);
    assert.equal(focus(),target);
    assert.match(p.commandHeading.string,/破片弹.*敌群/);assert.match(p.context.string,/1 → 0 发/);
    keys('KEY_M');assert.ok(!p.nextWeapon.active&&!p.previousWeapon.active);
    press('R1');keys('KEY_X');assert.match(p.commandHeading.string,/破片弹/);
    p.nextWeapon.emit('end');assert.match(p.commandHeading.string,/钻壳弹/);
    assert.ok(p.context.string.split('\n').length<=3);
    assert.equal(p.context.overflow,cc.Label.Overflow.SHRINK);
    assert.equal(p.context.node.getComponent(cc.UITransform).height,p.readoutAvailable);
    p.previousWeapon.emit('end');assert.match(p.commandHeading.string,/破片弹/);
    keys('PAGE_UP');assert.match(p.commandHeading.string,/主炮/);
    press('L1');assert.match(p.commandHeading.string,/钻壳弹/);
    keys('KEY_X');assert.equal(focus(),'shell.bore');assert.ok(!p.nextWeapon.active);
    assert.equal(p.context.overflow,cc.Label.Overflow.RESIZE_HEIGHT);
    keys('KEY_X');assert.equal(focus(),'ammo');
    keys('KEY_Z','KEY_Z','PAGE_UP','KEY_X');assert.equal(focus(),'main');
    assert.deepEqual(app.snapshot,before);
    keys('KEY_Z','PAGE_DOWN','KEY_Z');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(p.nextWeapon.active,false);
    const after=app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    assert.equal(after.loadedShells['shell.fragment']||0,0);
    assert.equal(after.loadedShells['shell.bore'],1);
    assert.equal(after.ammo,before.ecs.entities.find(e=>e.components.vehicle).components.vehicle.ammo);
});

test('hold acceleration can be switched off in the title and battle menus and survives a restart',async t=>{
    const f=await bootstrapFixture({holdToFastForward:'false'});t.after(()=>f.boot.onDestroy());await f.start(true);
    const name='mmw.cocos.preferences';
    f.choose('模式');const panel=f.boot.panel;
    assert.equal(panel.pageCount,1);
    assert.match(panel.options.find(o=>o.label==='长按快进').detail,/开启/);
    f.choose('长按快进');assert.match(panel.options[panel.focus].detail,/关闭/);
    const saved=JSON.parse(f.store.get(name));
    assert.equal(saved.holdToFastForward,false);
    panel.back();assert.equal(panel.options[panel.focus].label,'模式');
    const next=await bootstrapFixture(saved);t.after(()=>next.boot.onDestroy());await next.start();
    assert.equal(next.state.audio.holdToFastForward,false);
    next.boot.journal();next.choose('模式');const menu=next.boot.panel;
    assert.match(menu.options.find(o=>o.label==='长按快进').detail,/保持所选速度/);
    next.choose('战斗闪烁');assert.equal(next.state.audio.holdToFastForward,false);
    next.choose('长按快进');assert.equal(next.state.audio.holdToFastForward,true);
    menu.back();assert.equal(menu.options[menu.focus].label,'模式');
});

test('hold disabled preserves battle tempo for a held order, touch and gamepad without losing short taps',async t=>{
    for(const control of ['keyboard','gamepad','touch']){
        const f=await hunterInput(t,'drive',1,'encounter.bounty.span_walker'),{boot,cc,key}=f;
        const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys,hold}=fieldControls(f);
        boot.battleView=p;p.bind(app,assets);boot.applyModeSettings();t.after(()=>p.onDestroy());
        const pref=()=>JSON.parse(f.store.get('mmw.cocos.preferences'));
        keys('ARROW_RIGHT','SPACE','DIGIT_6','DIGIT_4');
        assert.match(p.title.string,/1×/);
        const before=app.snapshot;
        assert.equal(p.entries[3].id,'automatic');
        assert.equal(p.entries[4].id,'hold');
        keys('DIGIT_5');
        assert.equal(pref().holdToFastForward,false);
        assert.match(p.context.string,/保持所选速度/);
        assert.equal(p.entries[p.menuCursor].label,'长按快进　关');
        keys('DIGIT_1');assert.match(p.title.string,/2×/);
        keys('DIGIT_1');assert.match(p.title.string,/4×/);
        keys('DIGIT_1');assert.match(p.title.string,/1×/);
        assert.equal(pref().holdToFastForward,false);
        keys('KEY_X','KEY_X','DIGIT_1');
        assert.equal(p.menu.page,'targets');
        assert.deepEqual(app.snapshot,before);
        const finger={getID:()=>51};
        if(control==='gamepad')hold(0,0,'South');
        else if(control==='keyboard')key('down','KEY_Z');
        else { keys('KEY_Z');p.actionAdvance.emit('start',finger); }
        assert.equal(p.playback.current.weapon,'main',control);
        const committed=app.snapshot;
        assert.equal(committed.commandSequence,before.commandSequence+1);
        for(let i=0;i<4;i++)p.update(.1);
        assert.equal(p.playback.elapsed,400,control);
        assert.equal(p.advanceHeldSince,undefined);
        assert.match(p.title.string,/1×/);
        assert.doesNotMatch(p.actionAdvance.getComponent(cc.Label).string,/快进/);
        if(control==='gamepad')hold();
        else if(control==='keyboard')key('up','KEY_Z');
        else p.actionAdvance.emit('end',finger);
        assert.equal(p.playback.elapsed,400);
        assert.equal(p.playback.impacted,false);
        if(control==='touch'){p.actionAdvance.emit('start',finger);p.actionAdvance.emit('end',finger);}
        else keys('KEY_Z');
        assert.equal(p.playback.impacted,true,control);
        keys('SPACE');assert.deepEqual(app.snapshot,committed);
        keys('DIGIT_6','DIGIT_4','DIGIT_5');
        assert.equal(pref().holdToFastForward,true);
        assert.match(p.context.string,/临时切到 4×/);
        assert.equal(p.playback.speed,1);
    }
});

test('mid-action holds start from the visible frame on keyboard, pad and touch, including when fast forward is disabled',async t=>{
    for (const enabled of [false,true]) for (const device of ['keyboard','gamepad','touch']) {
        const f=await hunterInput(t,'drive',1,'encounter.bounty.span_walker'),{boot,cc,key}=f;
        const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys,hold}=fieldControls(f);
        boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
        keys('ARROW_RIGHT','SPACE');
        if(!enabled)keys('DIGIT_6','DIGIT_4','DIGIT_5','KEY_X','KEY_X');
        keys('DIGIT_1','KEY_Z');
        const shot=p.playback.current, state=app.snapshot;
        assert.equal(shot.weapon,'main');
        const finger={getID:()=>15};
        const press=down=>{
            if(device==='keyboard')key(down?'down':'up','KEY_Z');
            else if(device==='gamepad')hold(0,0,down?'South':'');
            else p.actionAdvance.emit(down?'start':'end',finger);
        };
        p.update(.05);
        press(true);
        assert.equal(p.playback.elapsed,50,device+' should not jump to impact on press');
        for(let i=0;i<4;i++)p.update(.1);
        assert.equal(p.playback.elapsed,enabled?750:450);
        assert.equal(p.playback.impacted,enabled);
        assert.match(p.title.string,enabled?/4×/:/1×/);
        press(false);
        assert.equal(p.playback.current,shot);
        assert.equal(p.playback.elapsed,enabled?750:450);
        p.update(.01);assert.match(p.title.string,/1×/);
        assert.deepEqual(app.snapshot,state);
    }
});

test('a short confirm only advances its original phase, with no deferred tap on disconnection, focus loss or a new action',async t=>{
    const f=await hunterInput(t,'drive',1,'encounter.bounty.span_walker'),{boot,cc,key}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys,hold}=fieldControls(f);
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE','KEY_Z','KEY_Z');
    const shot=p.playback.current, state=app.snapshot;
    const {cueDuration,cueImpact}=loadPresentation('presentation/shared/BattlePlayback.ts');
    const until=elapsed=>{while(p.playback.current===shot && p.playback.elapsed<elapsed-1e-6)
        p.update(Math.min(.1,(elapsed-p.playback.elapsed)/1000));};
    hold(0,0,'South');p.update(.05);
    cc.input.emit('plug',{gamepad:{connected:false,deviceId:4}});
    assert.equal(p.playback.elapsed,50);
    key('down','KEY_E');p.update(.05);cc.game.emit('hide');key('up','KEY_E');
    assert.equal(p.playback.elapsed,100);
    hold(0,0,'South');hold(0,0,'East');hold();
    assert.equal(p.playback.elapsed,100,'the cancel button wins over a simultaneous release');
    until(cueImpact(shot)-15);
    key('down','KEY_Z');p.update(.03);key('up','KEY_Z');
    assert.equal(p.playback.current,shot);assert.ok(p.playback.impacted);
    assert.ok(Math.abs(p.playback.elapsed-cueImpact(shot)-15)<1e-6);
    until(cueDuration(shot)-10);
    hold(0,0,'South');p.update(.03);hold();
    assert.notEqual(p.playback.current,shot);
    assert.ok(Math.abs(p.playback.elapsed-20)<1e-6);
    assert.deepEqual(app.snapshot,state);
});

test('pressing confirm during a regional windup preserves launch audio, impact time and armor feedback',async t=>{
    const f=await hunterInput(t,'drive',1,'encounter.r13.siding'),{boot,cc,key}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys}=fieldControls(f);
    Object.assign(assets.sounds,{arc:'arc',mortar:'mortar'});
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE','DIGIT_6','DIGIT_2','KEY_Z','SPACE','DIGIT_6','DIGIT_2','KEY_Z');
    const committed=app.snapshot;
    for(let i=0;i<80 && !p.playback.current?.regional;i++)p.update(.05);
    const cue=p.playback.current;
    assert.ok(cue?.regional);
    const {launch,sound}=cue.regional;
    const before=p.playback.sp, log=p.playback.records.length, audio=p.audio.played.length;
    key('down','ENTER');
    const until=ms=>{
        for(let i=0;i<10 && p.playback.elapsed<ms;i++)p.update(Math.min(.1,(ms-p.playback.elapsed)/1000));
        assert.equal(p.playback.elapsed,ms);
    };
    until(launch-1);assert.equal(p.audio.played.length,audio);
    until(launch);assert.deepEqual(p.audio.played.slice(audio),[sound]);
    until(299);
    assert.equal(p.playback.impacted,false);assert.equal(p.playback.sp,before);
    assert.equal(p.playback.records.length,log);
    until(300);key('up','ENTER');
    assert.equal(p.playback.current,cue);assert.equal(p.playback.impacted,true);
    assert.equal(p.playback.sp,cue.sp);
    assert.ok(p.playback.sp<before);
    assert.equal(p.playback.records.length,log+1);
    assert.equal(p.audio.played.slice(audio).filter(name=>name===sound).length,1);
    assert.deepEqual(app.snapshot,committed);
});

test('holding confirm during automatic playback keeps the selected speed and the next preview intact',async t=>{
    const {app,p,start,tick}=await automaticFixture(t);
    const ecs=app.world.ecs;
    for(const id of ecs.query('battleUnit')){
        const u=ecs.get(id,'battleUnit');
        if(u.side==='enemy')ecs.set(id,'battleUnit',{...u,hp:500,maxHp:500});
    }
    ecs.flush();
    start();tick(7);
    const order=app.snapshot.commandSequence;
    assert.equal(p.playback.current.weapon,'main');
    p.pressConfirm('pad-key.1');tick(4);
    assert.equal(p.playback.elapsed,400);
    assert.match(p.title.string,/1×/);
    for(let n=0;n<100 && p.playback.busy;n++)tick(1);
    assert.ok(p.plannedOrder);
    p.releaseConfirm('pad-key.1');tick(6);
    assert.ok(p.automatic && p.plannedOrder);
    assert.equal(app.snapshot.commandSequence,order);
    tick(1);assert.equal(app.snapshot.commandSequence,order+1);
});

test('holding confirm accelerates only the committed action, restores tempo and never orders the following turn',async t=>{
    const f=await hunterInput(t,'drive',1,'encounter.bounty.span_walker'),{boot,cc,key}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys,hold}=fieldControls(f);
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE','KEY_Z');
    const opening=app.snapshot.commandSequence;
    const tick=n=>{for(let i=0;i<n;i++)p.update(.1);};
    key('down','KEY_Z');
    const committed=app.snapshot;
    assert.equal(committed.commandSequence,opening+1);
    assert.equal(p.playback.current.weapon,'main');
    tick(2);p.update(.08);assert.equal(p.playback.elapsed,280);
    p.update(.06);assert.equal(p.playback.elapsed,460);assert.match(p.title.string,/4×/);
    assert.match(p.actionAdvance.getComponent(cc.Label).string,/快进中/);
    key('up','KEY_E');p.update(.01);assert.equal(p.playback.elapsed,500);
    key('up','KEY_Z');p.update(.01);assert.equal(p.playback.elapsed,510);assert.match(p.title.string,/1×/);
    assert.equal(p.playback.speed,1);
    assert.equal(p.playback.impacted,false);
    hold(0,0,'South');assert.equal(p.playback.impacted,false);
    assert.ok(p.confirmHold);
    cc.input.emit('plug',{gamepad:{connected:false,deviceId:4}});
    assert.equal(p.confirmHold,undefined);
    assert.equal(p.playback.elapsed,510);
    key('down','KEY_Z');assert.ok(p.confirmHold);
    cc.game.emit('hide');assert.equal(p.confirmHold,undefined);
    keys('SPACE');
    assert.equal(p.playback.busy,false);
    assert.deepEqual(app.snapshot,committed);
    assert.equal(p.menu.page,'commands');
    keys('KEY_Z');hold(0,0,'South');
    const next=app.snapshot.commandSequence;
    assert.equal(next,opening+2);
    for(let i=0;i<11;i++){hold(0,0,'South');tick(1);}
    assert.equal(p.playback.busy,false);
    assert.equal(p.confirmHold,undefined);
    assert.equal(p.menu.page,'commands');
    assert.equal(app.snapshot.commandSequence,next);
    hold();
});

test('holding Continue on touch does not advance on release, preserves the selected 2x tempo and stops on cancellation',async t=>{
    const {p,app,cc}=await automaticFixture(t,true);
    p.playback.speed=2;
    p.keyboard('confirm');p.keyboard('confirm');p.keyboard('confirm');p.keyboard('confirm');
    const finger={getID:()=>3},state=app.snapshot;
    const live=p.playback.current;
    assert.ok(live);
    const {cueDuration}=loadPresentation('presentation/shared/BattlePlayback.ts');
    const position=()=>p.playback.records.length;
    const before=position();
    p.actionAdvance.emit('start',finger);
    for(let i=0;i<3;i++)p.update(.1);
    p.update(.035);
    assert.equal(p.playback.elapsed,740%cueDuration(live));assert.match(p.title.string,/4×/);
    assert.match(p.actionAdvance.getComponent(cc.Label).string,/快进中/);
    const at=p.playback.elapsed;
    p.actionAdvance.emit('end',finger);assert.equal(p.playback.elapsed,at);
    p.update(.01);assert.equal(p.playback.elapsed,at+20);assert.match(p.title.string,/2×/);
    p.actionAdvance.emit('start',finger);p.actionAdvance.emit('cancel',finger);
    assert.equal(p.advanceHeldSince,undefined);
    assert.ok(position()>before);
    p.keyboard('skip');assert.equal(p.playback.speed,2);
    assert.deepEqual(app.snapshot,state);
});

test('holding direction and confirm across an encounter cannot fire a second shot or issue field commands on return',async t=>{
    const f=await hunterInput(t,'drive',1), {boot,cc,key,tap,pos}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc);
    const {hold}=fieldControls(f);
    boot.battleView=p;p.bind(app,assets);
    t.after(()=>p.onDestroy());
    const frames=n=>{for(let i=0;i<n;i++){boot.update(1/60);p.update(1/60);}};
    key('down','ARROW_RIGHT');
    assert.ok(app.snapshot.battle);assert.equal(pos().x,3);
    const opening=app.snapshot.commandSequence;
    for(let i=0;i<6;i++){key('down','ARROW_RIGHT');frames(2);}
    tap('SPACE');frames(30);
    assert.equal(p.entries[p.menuCursor].id,'main');
    assert.equal(app.snapshot.commandSequence,opening);
    key('down','KEY_Z');
    for(let i=0;i<8;i++){key('down','KEY_Z');frames(4);}
    assert.equal(p.menu.page,'targets');assert.equal(app.snapshot.commandSequence,opening);
    key('up','KEY_Z');tap('KEY_X');
    for(const digit of ['DIGIT_6','DIGIT_4','DIGIT_4'])tap(digit);
    assert.equal(p.automatic,true);
    hold(0,0,'East');hold(0,0,'East');frames(50);hold();
    assert.equal(p.automatic,false);assert.equal(app.snapshot.commandSequence,opening);
    for(let i=0;i<8&&app.snapshot.battle.phase==='command';i++){
        tap('KEY_Z');tap('KEY_Z');tap('SPACE');
    }
    assert.equal(app.snapshot.battle.outcome,'victory');
    const victory=app.snapshot.commandSequence;
    key('down','KEY_Z');
    for(let i=0;i<10;i++){key('down','KEY_Z');key('down','ARROW_RIGHT');frames(3);}
    assert.equal(app.snapshot.battle,null);assert.equal(boot.panel.active,false);
    assert.equal(app.snapshot.commandSequence,victory+1);
    assert.equal(pos().x,3);
    key('up','KEY_Z');key('up','ARROW_RIGHT');tap('ARROW_RIGHT');
    assert.equal(pos().x,4,'a new press moves immediately after the held input is released');
});

test('the intel key, gamepad and held touch interrupt automatic commands without undoing party orders',async t=>{
    const f=await hunterInput(t,'drive',1),{boot,cc}=f;
    const {presenter:p,assets}=battleViewFixture(cc), {keys,press}=fieldControls(f);
    boot.battleView=p;p.bind(f.context.application,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE');
    const original=f.context.application.snapshot;
    const tick=n=>{for(let i=0;i<n;i++)p.update(.1);};
    for(const open of [()=>keys('KEY_M'),()=>press('North'),()=>{
        p.intelButton.emit('start');tick(10);p.intelButton.emit('end');
    }]){
        keys('DIGIT_6','DIGIT_4','DIGIT_4');
        assert.ok(p.automatic && p.plannedOrder);
        tick(6);open();tick(10);
        assert.ok(p.intel);assert.equal(p.automatic,false);
        assert.equal(p.plannedOrder,undefined);
        keys('KEY_X');tick(12);
        assert.deepEqual(f.context.application.snapshot,original);
    }
    const crew=await automaticFixture(t,true);
    crew.start();crew.tick(7);
    const queued=crew.app.snapshot;
    crew.p.keyboard('intel');crew.tick(10);
    assert.match(crew.p.status.string,/行动/);
    crew.p.keyboard('back');
    assert.deepEqual(crew.app.snapshot,queued);
    crew.p.keyboard('back');
    assert.equal(crew.app.snapshot.battle.activeMemberId,contracts.HERO);
});

test('leaving the game during an automatic preview never spends ammo on resume',async t=>{
    const f=await hunterInput(t,'drive',1), {boot,cc,tap}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc);
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    const {keys}=fieldControls(f);
    keys('ARROW_RIGHT','SPACE','DIGIT_6','DIGIT_4','DIGIT_4');
    const before=app.snapshot;
    assert.ok(p.automatic && p.plannedOrder);
    for(let n=0;n<6;n++)p.update(.1);
    cc.game.emit('hide');
    for(let n=0;n<20;n++){boot.update(.1);p.update(.1);}
    assert.equal(p.autoButton.active,false);assert.deepEqual(app.snapshot,before);
    tap('KEY_Z');assert.equal(p.menu.page,'targets');
});

async function automaticFixture(t,party=false) {
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();t.after(()=>{p.onDestroy();app.dispose();});
    const ecs=app.world.ecs, home=actor(app).position, id='actor.test.mechanic';
    if(party) {
        ecs.create({identity:{persistentId:id,kind:'actor',templateId:id},partyMember:{role:'mechanic',name:'温缆',home},position:home,
            actor:{hp:37,maxHp:80,level:1,footTalent:10,drivingTalent:10},driver:{actorId:id,vehicleId:'',mode:'walk'}});
        ecs.flush();
    }
    p.bind(app,assets);
    assert.ok(app.send({type:'Move',direction:'east'}).ok);
    p.keyboard('skip');
    const slot=id=>p.controls[p.entries.findIndex(e=>e.id===id)];
    const start=()=>{
        for (const id of ['auxiliary','presentation','automatic']) slot(id).emit('end');
        assert.equal(p.automatic,true);assert.equal(p.autoButton.active,true);
        assert.equal(p.commandHeading.string,'自动指令');
    };
    const tick=n=>{for(let i=0;i<n;i++)p.update(.1);};
    return {app,p,cc,start,slot,tick,id};
}

test('an upgrade waits for confirmation and the growth view switches members without touching action history or rewards',async t=>{
    const {app,p,cc,id,tick}=await automaticFixture(t,true);
    const ecs=app.world.ecs;
    for(const entity of ecs.query('actor','driver')) {
        const hero=ecs.get(entity,'driver').actorId===contracts.HERO;
        ecs.set(entity,'actor',{...ecs.get(entity,'actor'),level:6,experience:1049,
            proficiency:hero ? {driving:218,repair:0,combat:4} : {driving:12,repair:112,combat:0}});
    }
    ecs.flush();
    for(let n=0;n<20 && app.snapshot.battle.phase==='command';n++){
        const s=app.snapshot, actorId=s.battle.activeMemberId;
        const targetId=s.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
        const action=actorId===id ? {type:'Defend',actorId} : {type:'Attack',actorId,weapon:'main',targetId};
        const result=app.send({type:'BattleAction',battleId:s.battle.id,action});
        assert.ok(result.ok,result.error);
        p.keyboard('skip');
    }
    const won=app.snapshot;
    assert.equal(won.battle.outcome,'victory');
    tick(25);
    assert.ok(p.finish.active && p.intelButton.active);
    assert.equal(p.intelButton.getComponent(cc.Label).string,'成长 M');
    assert.match(p.caption.string,/升级.*成长/);
    assert.match(p.crewCells[0][4].string,/角色 7.*驾驶 11/);
    assert.match(p.crewCells[1][4].string,/角色 7/);
    assert.equal(p.log.string,won.battle.rewardSummary);
    assert.match(p.log.string,/获得 .*G、.*经验/);
    assert.doesNotMatch(p.log.string,/升至/);
    assert.match(p.report.lines[0],/角色升至7级/);
    p.intelButton.emit('start');p.intelButton.emit('end');
    assert.match(p.informationHeading.string,/驾驶员.*1 \/ 2/);
    assert.match(p.log.string,/角色 Lv\.6→7.*HP上限.*经验 \+\d+/);
    assert.match(p.log.string,/驾驶 Lv\.10→11　熟练度 \+\d+　\d+\/44　车载攻击 \+17%/);
    if (!p.log.enabled) {
        const [rank,practice]=p.growthCells[1];
        assert.equal(rank.string,'驾驶 Lv.10→11');
        assert.match(practice.string,/^熟练度 \+\d+　\d+\/44$/);
        assert.deepEqual(practice.color.values,[255,240,182,255]);
    }
    assert.equal(p.intelButton.active,false);
    assert.equal(p.previousReport.active,false);
    assert.equal(p.nextReport.active,true);
    assert.equal(p.status.node.active,false);
    p.nextReport.emit('end');
    assert.match(p.informationHeading.string,/温缆.*机械师.*2 \/ 2/);
    assert.match(p.log.string,/维修 Lv\.8.*熟练度 0\/32.*抢修 24 SP.*可修大破/);
    assert.match(p.balances.string,/温缆 Lv.7/);
    assert.doesNotMatch(p.log.string,/驾驶 Lv\.10|战斗 Lv\.1（/);
    assert.equal(p.nextReport.active,false);
    for(const [width,height] of [[390,844],[720,720],[1280,720]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.equal(p.logScrollRange,0);
        assert.equal(p.log.overflow,cc.Label.Overflow.SHRINK);
        assert.match(p.log.string,/抢修 24 SP/);
        assert.equal(p.log.enabled,p.readoutWidth<440);
        if(!p.log.enabled){
            assert.ok(p.growthCells.flat().every(cell=>cell.node.active));
            assert.match(p.growthCells[2][2].string,/抢修 24 SP/);
            assert.deepEqual(p.growthCells[0][0].color.values,[255,240,182,255]);
            for(const row of p.growthCells) {
                let edge=-p.readoutWidth/2;
                for(const cell of row) {
                    const {width:w,height:h}=cell.node.getComponent(cc.UITransform);
                    const {x,y}=cell.node.position;
                    assert.ok(x-w/2>=edge-.001 && x+w/2<=p.readoutWidth/2+.001);
                    assert.ok(Math.abs(y)+h/2<=p.readoutHeight/2+.001);
                    edge=x+w/2;
                }
            }
        }
        assert.ok(p.crewCells.flat().every(c=>!c.node.active));
    }
    p.keyboard('west');assert.match(p.informationHeading.string,/驾驶员/);
    p.keyboard('pageDown');assert.match(p.informationHeading.string,/机械师/);
    p.keyboard('back');assert.equal(p.log.string,won.battle.rewardSummary);
    assert.ok(p.log.enabled && p.growthCells.flat().every(cell=>!cell.node.active));
    p.keyboard('intel');assert.match(p.informationHeading.string,/驾驶员/);
    p.keyboard('intel');p.keyboard('back');
    assert.match(p.informationHeading.string,/本场战报/);
    assert.match(p.log.string,/第 1 回合/);
    p.keyboard('back');tick(20);
    assert.deepEqual(app.snapshot,won);
    p.keyboard('confirm');p.finish.emit('end');
    assert.equal(app.snapshot.commandSequence,won.commandSequence+1);
    assert.equal(app.snapshot.battle,null);
});

test('crew columns follow playback, survive resize and give way to intel without losing an order',async t=>{
    const {app,p,cc,id}=await automaticFixture(t,true);
    const [driver,mechanic,unused]=p.crewCells;
    const text=row=>row.map(cell=>cell.string);
    const amber=[255,205,121,255], red=[255,151,135,255];
    const before=app.snapshot;
    assert.equal(p.status.enabled,false);
    assert.match(driver[0].string,/▸/);
    assert.match(driver[2].string,/^SP \d+\/\d+$/);
    assert.deepEqual(text(mechanic).slice(1),['HP 37/80','徒步','','']);
    assert.ok(unused.every(cell=>!cell.node.active));
    // A new ECS result must not replace the displayed figures until the cue reaches its target.
    p.playback.partyHp[id]=20;
    p.playback.partySp[contracts.HERO]=0;
    p.playback.partyAmmo[contracts.HERO].main=0;
    p.update(0);
    assert.equal(mechanic[1].string,'HP 20/80');
    assert.deepEqual(mechanic[1].color.values,amber);
    assert.match(driver[2].string,/^SP 0\//);
    assert.deepEqual(driver[2].color.values,red);
    assert.match(driver[3].string,/^主(炮 )?0/);
    assert.deepEqual(driver[3].color.values,red);
    assert.deepEqual(app.snapshot,before);
    p.keyboard('confirm');p.keyboard('confirm');
    assert.equal(app.snapshot.battle.activeMemberId,id);
    const queued=app.snapshot;
    assert.match(driver[4].string,/45炮→/);
    assert.match(mechanic[0].string,/▸ 温缆/);
    for (const [width,height] of [[390,844],[844,390],[720,720],[320,568],[1280,720]]) {
        cc.screen.windowSize={width,height};p.update(0);
        if(width===height) {
            assert.ok(p.status.enabled && p.crewCells.flat().every(c=>!c.node.active));
            assert.match(p.status.string,/45炮→.*\n▸ 温缆.*徒步/);
            continue;
        }
        assert.equal(p.status.enabled,false);
        assert.ok(driver.every(cell=>cell.node.active) && mechanic.every(cell=>cell.node.active));
        let right=-p.readoutWidth/2;
        driver.forEach((cell,i)=>{
            const {x,y}=cell.node.position, other=mechanic[i].node;
            const {width:w,height:h}=cell.node.getComponent(cc.UITransform);
            assert.equal(other.position.x,x);
            assert.ok(x-w/2>=right && y-h/2>=other.position.y+h/2);
            right=x+w/2;
        });
        assert.ok(right<=p.readoutWidth/2);
        assert.match(driver[4].string,/45炮→/);
        assert.equal(mechanic[1].string.includes('/80'),width>height);
    }
    p.keyboard('intel');
    assert.ok(p.status.enabled && p.crewCells.flat().every(c=>!c.node.active));
    p.keyboard('back');
    assert.ok(driver[4].node.active);assert.match(driver[4].string,/45炮→/);
    assert.deepEqual(app.snapshot,queued);
    p.keyboard('back');
    assert.equal(driver[4].string,'');
});

test('a held battle row cannot confirm the target that replaces it, even after reopening or changing fingers',async t=>{
    const {app,p,slot,tick,cc}=await automaticFixture(t);
    const first={getID:()=>5}, second={getID:()=>6}, before=app.snapshot;
    const main=slot('main');
    main.emit('start',first);p.keyboard('confirm');
    assert.equal(p.menu.page,'targets');assert.equal(p.controls[0],main);
    const sounds=p.audio.played.length;
    main.emit('end',first);
    assert.equal(p.menu.page,'targets');assert.equal(p.audio.played.length,sounds);
    const enemy=p.targets[0];enemy.emit('start',first);
    p.keyboard('back');p.keyboard('confirm');enemy.emit('end',first);
    assert.equal(p.menu.page,'targets');
    const back=slot('back');
    main.emit('start',first);back.emit('start',second);main.emit('end',first);back.emit('end',second);
    assert.equal(p.menu.page,'commands');
    main.emit('start',first);main.emit('start',second);main.emit('end',first);
    assert.equal(p.menu.page,'commands');
    main.emit('cancel',second);main.emit('end',second);assert.equal(p.menu.page,'commands');
    main.emit('start',first);p.releaseInput();main.emit('end',first);assert.equal(p.menu.page,'commands');
    main.emit('start',first);cc.screen.windowSize={width:390,height:844};tick(1);main.emit('end',first);
    assert.equal(p.menu.page,'commands');assert.deepEqual(app.snapshot,before);
    main.emit('start',second);tick(3);main.emit('end',second);assert.equal(p.menu.page,'targets');
    enemy.emit('start',first);enemy.emit('end',first);enemy.emit('end',first);
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle.ammo,11);
});

test('touch release cannot spend the next party member’s order or advance a different combat action',async t=>{
    const {app,p,slot,tick,id}=await automaticFixture(t,true);
    const first={getID:()=>1},second={getID:()=>2},before=app.snapshot;
    slot('main').emit('start',first);slot('main').emit('end',first);
    const target=p.controls[0];
    target.emit('start',first);p.targets[0].emit('start',second);p.targets[0].emit('end',second);
    assert.equal(app.snapshot.battle.activeMemberId,id);
    target.emit('end',first);
    assert.equal(p.menu.page,'commands');assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    p.keyboard('confirm');p.keyboard('confirm');
    const cue=p.playback.current;
    assert.ok(cue && !p.playback.impacted);
    p.actionAdvance.emit('start',first);
    for(let i=0;i<20 && !p.playback.impacted && p.playback.current===cue;i++)tick(1);
    assert.ok(p.playback.impacted||p.playback.current!==cue);
    const elapsed=p.playback.elapsed,current=p.playback.current;
    p.actionAdvance.emit('end',first);assert.equal(p.playback.current,current);assert.equal(p.playback.elapsed,elapsed);
});

test('manual commands take over automatic fire before targeting, including a held touch and cancelled shot',async t=>{
    const {app,p,cc,start,slot,tick}=await automaticFixture(t);
    const before=app.snapshot;
    start();
    assert.match(p.caption.string,/自动.*主炮 → .+余弹 12 → 11 发/);
    assert.ok(p.targets.every(n=>!n.active));
    assert.equal(p.entries[p.menuCursor].id,'main');
    p.keyboard(0);assert.equal(p.menu.page,'targets');assert.equal(p.automatic,false);
    tick(12);p.keyboard('back');tick(12);
    assert.equal(p.menu.page,'commands');assert.deepEqual(app.snapshot,before);
    start();tick(6);
    const main=slot('main');
    main.emit('start');tick(10);main.emit('end');
    assert.equal(p.menu.page,'targets');p.keyboard('back');tick(10);
    assert.deepEqual(app.snapshot,before);
    start();p.keyboard('east');tick(10);
    assert.equal(p.entries[p.menuCursor].id,'ammo');assert.equal(p.autoButton.active,false);
    start();const sounds=p.audio.played.length;
    p.autoButton.emit('start');p.autoButton.emit('end');tick(10);
    assert.deepEqual(p.audio.played.slice(sounds),['cancel']);
    assert.equal(p.autoButton.active,false);
    start();p.keyboard('confirm');p.keyboard('back');tick(12);
    assert.deepEqual(app.snapshot,before);
    start();tick(3);
    cc.screen.windowSize={width:390,height:844};tick(3);
    assert.deepEqual(app.snapshot,before);assert.ok(p.plannedOrder);
    tick(1);assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(app.snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle.ammo,11);
});

test('stopping automatic party orders keeps queued allies until a second X explicitly undoes one',async t=>{
    const {app,p,start,tick,id}=await automaticFixture(t,true);
    const before=app.snapshot;
    start();tick(7);
    const queued=app.snapshot;
    assert.equal(queued.battle.activeMemberId,id);
    assert.equal(queued.battle.queuedActions[contracts.HERO].weapon,'main');
    assert.equal(p.audio.played.at(-1),'confirm');
    assert.match(p.caption.string,/自动.*温缆.*攻击 →/);
    assert.equal(p.entries.some(entry=>entry.id==='back'),false);
    p.keyboard('back');tick(12);
    assert.equal(p.autoButton.active,false);
    assert.ok(p.entries.some(entry=>entry.id==='back'));
    assert.deepEqual(app.snapshot,queued);
    p.keyboard('back');
    assert.equal(app.snapshot.battle.activeMemberId,contracts.HERO);
    assert.deepEqual(app.snapshot.ecs,before.ecs);
});

test('each automatic order gets a fresh input window after playback or a skip',async t=>{
    const {app,p,start,tick}=await automaticFixture(t);
    const ecs=app.world.ecs;
    for(const enemy of ecs.query('battleUnit')) {
        const unit=ecs.get(enemy,'battleUnit');
        if(unit.side==='enemy')ecs.set(enemy,'battleUnit',{...unit,hp:500,maxHp:500});
    }
    ecs.flush();
    const before=app.snapshot.commandSequence;
    start();tick(7);
    assert.ok(p.playback.busy);assert.equal(p.plannedOrder,undefined);
    for(let n=0;n<100&&p.playback.busy;n++)tick(1);
    assert.equal(p.playback.busy,false);assert.equal(app.snapshot.commandSequence,before+1);
    assert.match(p.caption.string,/余弹 11 → 10 发/);
    tick(6);assert.equal(app.snapshot.commandSequence,before+1);
    tick(1);assert.equal(app.snapshot.commandSequence,before+2);
    assert.ok(p.playback.busy);
    p.keyboard('skip');tick(6);assert.equal(app.snapshot.commandSequence,before+2);
    assert.match(p.caption.string,/余弹 10 → 9 发/);
    p.keyboard('back');tick(10);
    assert.equal(app.snapshot.commandSequence,before+2);
    start();tick(7);assert.ok(p.playback.busy);
    p.keyboard('back');assert.equal(p.autoButton.active,false);
    assert.equal(p.playback.busy,true);p.keyboard('skip');tick(10);
    assert.equal(app.snapshot.commandSequence,before+3);
});

test('Cocos retains the impact sprite behind a full queue of three enemies and three armed tanks', async () => {
    const {cc}=engine(), {presenter, assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();
    app.send({type:'Move',direction:'east'});
    const snapshot=structuredClone(app.snapshot), {battle,ecs}=snapshot;
    const hero=ecs.entities.find(e=>e.components.identity?.persistentId===contracts.HERO).components;
    const tank=ecs.entities.find(e=>e.components.vehicle).components;
    tank.vehicle.secondaryGun='item.r01.20mm';
    const enemies=ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy');
    for (let index=enemies.length;index<3;index++) {
        const added=structuredClone(enemies[0]);
        added.components.battleUnit.unitId='enemy.extra.'+index;
        ecs.entities.push(added);
    }
    battle.partyIds=[contracts.HERO];
    for (const role of ['mechanic','fighter']) {
        const driver=structuredClone(hero), car=structuredClone(tank);
        const id='actor.test.'+role, vehicleId='vehicle.test.'+role;
        driver.identity.persistentId=id;
        driver.partyMember={role,name:role};
        driver.driver={actorId:id,vehicleId,mode:'drive'};
        car.identity.persistentId=vehicleId;
        battle.partyIds.push(id);
        ecs.entities.push({components:driver},{components:car});
    }
    assets.textures['battle-effects']='impact-texture';
    let emit;
    presenter.bind({subscribeUpdates(fn){emit=fn;return ()=>{};}},assets);
    emit({snapshot,events:[]});
    presenter.playback.skip();presenter.update(0);
    assert.equal(presenter.sprites.filter(n=>n.active).length,12);
    emit({snapshot,events:[{type:'BattleActionResolved', data:{battleId:battle.id,kind:'attack',
        actorId:battle.partyIds[2],targetId:enemies[0].components.battleUnit.unitId,weapon:'main',damage:8}}]});
    presenter.playback.advanceAction();presenter.update(0);
    const visible=presenter.sprites.filter(n=>n.active);
    assert.equal(visible.length,13);
    assert.equal(visible.at(-1).getComponent(cc.Sprite).spriteFrame.texture,'impact-texture');
    assert.deepEqual(presenter.audio.played.slice(-2),['cannon','cannonImpact']);
    presenter.playback.skip();presenter.update(0);
    assert.equal(presenter.sprites.filter(n=>n.active).length,12);
    presenter.onDestroy();app.dispose();
});

function createV1MapPresenter(cc) {
    const imports={cc:{...cc,Mask:class {static Type={GRAPHICS_RECT:1};}},
        '../../content/definitions/MapDefinition':require('../.logic-build/content/definitions/MapDefinition'),
        '../../simulation/ecs/EntityQueries':require('../.logic-build/simulation/ecs/EntityQueries'),
        '../../simulation/contracts/Contracts':contracts,'../../infrastructure/cocos/AppContext':{AppContext:{}},
        '../../infrastructure/cocos/V1Resources':{animationFrame:()=>({x:0,y:0,w:32,h:32})}};
    for (const name of ['TankTrackMotion','TankMapPose','MapScale','MapMovement','MapPassage','MapLift','FieldGuide','HarborBattle',
        'FieldProjection','FieldTerrain','FieldCollisionDebug','FactoryFieldPower','FactoryFieldArt','FieldArt'])
        imports['../shared/'+name]=loadPresentation('presentation/shared/'+name+'.ts');
    return new cc.Node('MapCanvas').addComponent(load('V1MapPresenter.ts',imports).V1MapPresenter);
}

test('driving and remote vehicles keep their weapon nodes through turning, parking and unequipping',t=>{
    const {cc}=engine(), {assets}=battleViewFixture(cc);
    assets.content={...content(),waterAnimations:[]};
    assets.textures={
        'vehicle-map.00-guns':{width:2048,height:1664},
        'vehicle-map.00-aux':{width:2048,height:1216},
        'vehicle-map.09-redfang':{width:256,height:128},
        'tank-map-atlas':{width:272,height:272},
    };
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const snapshot=structuredClone(new GameWorld(assets.content.maps).snapshot());
    const hero=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===contracts.HERO).components;
    const starter=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===contracts.TANK).components;
    Object.assign(snapshot.flags,{R01_HOME:true,R01_FIRST_TANK:true});
    Object.assign(hero.driver,{mode:'drive'});
    Object.assign(starter.position,{x:2,y:2,facing:'west'});
    Object.assign(hero.position,starter.position);
    const companion=structuredClone(starter);
    const id='vehicle.workshop.redfang';
    Object.assign(companion.identity,{templateId:id,persistentId:id});
    Object.assign(companion.position,{x:4,y:2,facing:'north'});
    Object.assign(companion.vehicle,{mainGun:'item.fc.4e',secondaryGun:'item.r01.20mm',special:'item.missile'});
    snapshot.ecs.entities.push({components:companion});
    const map=createV1MapPresenter(cc);
    t.after(()=>map.onDestroy());
    let render;
    map.bind('r01_world',{subscribeUpdates(fn){render=fn;return ()=>{};}},assets);
    const draw=(events=[],dt=0)=>{
        render({snapshot:structuredClone(snapshot),events,scene:{},fieldObjects:[],nearby:[]});
        map.update(dt);
    };
    const picture=node=>node.getComponent(cc.Sprite).spriteFrame;
    const visible=nodes=>nodes.filter(node=>node.active);
    draw();
    const leadNodes=map.vehicleWeapons;
    const remote=map.parkedVehicles.get(id);
    assert.equal(visible(leadNodes).length,1);
    assert.equal(visible(remote.weapons).length,3);
    assert.deepEqual(remote.weapons.map(picture).map(p=>p.texture),
        ['vehicle-map.00-aux','vehicle-map.00-guns','vehicle-map.00-aux'].map(key=>assets.textures[key]));
    const [,originalMain,originalSecondary]=remote.weapons.map(picture);
    Object.assign(companion.vehicle,{mainGun:'item.gravel.fold',secondaryGun:'item.bridge.riveter'});
    draw();
    assert.equal(map.parkedVehicles.get(id),remote);
    assert.notDeepEqual(picture(remote.weapons[1]).rect,originalMain.rect);
    assert.notDeepEqual(picture(remote.weapons[2]).rect,originalSecondary.rect);
    const west=picture(leadNodes[0]);
    const paint=node=>node.getComponent(cc.Sprite).color?.hex;
    const original=starter.identity.templateId;
    for(const [template,colour] of [['vehicle.workshop.ranger','#ffc76a'],['vehicle.workshop.loaner','#8cdeff'],[original,undefined]]){
        starter.identity.templateId=template;
        draw();
        assert.equal(paint(map.vehicle),colour);
        assert.equal(paint(leadNodes[0]),colour);
        assert.equal(map.vehicle.getComponent(cc.Sprite).grayscale,!!colour);
        assert.equal(paint(remote.node),undefined);
    }
    Object.assign(starter.position,{facing:'east'});
    Object.assign(hero.position,starter.position);
    Object.assign(hero.driver,{mode:'walk'});
    draw();
    assert.equal(map.vehicleWeapons,leadNodes);
    assert.notEqual(picture(leadNodes[0]),west);
    assert.equal(map.parkedVehicles.get(id),remote);
    Object.assign(companion.vehicle,{secondaryGun:null,special:null});
    draw();
    assert.deepEqual(visible(remote.weapons),[remote.weapons[0]]);
    assert.equal(picture(remote.weapons[1]),null);
    assert.equal(picture(remote.weapons[2]),null);
    assert.equal(picture(remote.weapons[0]).texture,assets.textures['vehicle-map.00-guns']);
    snapshot.flags.R01_HUNTER_START=true;
    Object.assign(hero.driver,{mode:'drive',towedVehicleId:id});
    companion.position.facing='west';
    draw();
    const stopped=picture(remote.node), towedBarrel=picture(remote.weapons[0]);
    const from=remote.node.position;
    companion.position.x--;
    draw([{type:'Moved',data:{mode:'drive'}}],.1);
    assert.equal(map.parkedVehicles.get(id),remote);
    assert.ok(remote.node.position.x<from.x);
    assert.equal(picture(remote.node).rect.x,stopped.rect.x+256,'the towed car advances its own wheel phase');
    assert.equal(picture(remote.weapons[0]),towedBarrel);
    delete assets.textures['vehicle-map.00-aux'];
    draw();
    assert.equal(visible(leadNodes).length,0);
    assert.equal(visible(remote.weapons).length,0);
    assert.equal(picture(remote.node).texture,assets.textures['vehicle-map.09-redfang']);
});

test('the map stays behind the encounter overlay until the battlefield replaces it, including skip and disabled effects',async t=>{
    const {cc}=engine();
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    for (const mode of ['normal','skip','fade','off']) {
        const {presenter,assets}=battleViewFixture(cc);
        assets.content={...content(1),waterAnimations:[]};
        const app=new GameApplication(assets.content.maps,port,123);await app.start();
        const map=createV1MapPresenter(cc);
        t.after(()=>{map.onDestroy();presenter.onDestroy();app.dispose();});
        const bindMap=()=>map.bind('r01_world',app,assets,undefined,id=>presenter.showsFieldDuringEncounter(id));
        if(mode==='normal')bindMap();
        presenter.bind(app,assets);
        if(mode!=='normal')bindMap();
        const changes=[];
        presenter.setModePreferences({music:false,animations:mode!=='off',reducedMotion:mode==='fade',messageSpeed:18},undefined,value=>changes.push(value));
        assert.ok(app.send({type:'Move',direction:'east'}).ok);
        const id=app.snapshot.battle.id,seq=app.snapshot.commandSequence;
        assert.equal(presenter.showsFieldDuringEncounter('stale'),false);
        if(mode!=='off'){
            presenter.update(.06);map.lateUpdate();
            assert.equal(presenter.playback.encounterFlashAlpha,mode==='fade' ? .12 : 0);
            assert.equal(presenter.stage.active,false);
            assert.equal(map.node.active,true,'the transparent interval must expose the field');
            if(mode==='skip')presenter.keyboard('skip');
            else for(let i=0;i<5;i++)presenter.update(.1);
        }
        map.lateUpdate();
        assert.equal(presenter.showsFieldDuringEncounter(id),false);assert.equal(presenter.stage.active,true);
        assert.equal(map.node.active,false);assert.equal(app.snapshot.commandSequence,seq);
        if(mode==='fade'){
            presenter.keyboard('skip');presenter.choose('auxiliary');presenter.choose('presentation');
            assert.equal(presenter.entries.find(e=>e.id==='motion').label,'闪烁　关');
            presenter.choose('motion');assert.deepEqual(changes,[false]);
            assert.equal(presenter.playback.reducedMotion,false);
            presenter.choose('motion');assert.deepEqual(changes,[false,true]);
            presenter.bind(app,assets);
            assert.equal(presenter.playback.reducedMotion,true);
            presenter.keyboard('skip');
        }
        for(let round=0;round<8&&app.snapshot.battle.phase==='command';round++){
            const target=app.snapshot.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy' && e.components.battleUnit.hp>0);
            assert.ok(app.send({type:'BattleAction',battleId:id,action:{type:'Attack',weapon:'main',targetId:target.components.battleUnit.unitId}}).ok);
        }
        assert.equal(app.snapshot.battle.outcome,'victory');
        map.walkGait.advance(45,true);
        map.driveGait.advance(45,true);
        let returned;
        const draw=map.drawFrame.bind(map);
        map.drawFrame=ms=>{
            try { draw(ms); } catch (e) { returned=e.stack; return; }
            returned=[ms,map.movement.hero.sample(map.clock).x,map.walkGait.strength,map.driveGait.strength];
        };
        assert.ok(app.send({type:'FinishBattle',battleId:id}).ok);
        assert.equal(map.node.active,true);assert.equal(presenter.root.active,false);
        assert.deepEqual(returned,[0,actor(app).position.x,0,0],'refresh the camera before the first post-battle draw');
    }
});

test('Cocos battle controls follow legal actions, show rewards, finish once and release subscriptions on rebind',async()=>{
    const {cc}=engine(),maps=content(1).maps;
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const initial=new GameApplication(maps,port,123);await initial.start();
    const save=JSON.parse(JSON.stringify(initial.save()));initial.dispose();
    const bag=save.ecs.entities.find(e=>e.components.inventory).components.inventory;
    for(const item of ['carbine','vest','work_helmet','work_gloves','rubber_boots']){
        bag.items.push({instanceId:'test.'+item,templateId:'item.r01.'+item});
    }
    const app=new GameApplication(maps,port,123,save);await app.start();
    const { presenter, assets } = battleViewFixture(cc);
    presenter.bind(app,assets);assert.equal(presenter.root.active,false);
    assert.equal(presenter.log.horizontalAlign,0);assert.equal(presenter.status.horizontalAlign,0);
    for(const name of ['CommandHeading','InformationHeading'])assert.ok(presenter.root.children.some(n=>n.name===name));
    assert.ok(!presenter.root.children.some(n=>['PartyHeading','BattleMast','BattleChapter'].includes(n.name)));
    app.send({type:'Move',direction:'east'});assert.ok(app.snapshot.battle);assert.equal(presenter.root.active,true);
    assert.equal(presenter.playback.encounterActive,true);assert.ok(presenter.root.children.every(n=>!n.active));
    presenter.update(.1);presenter.update(.1);presenter.update(.1);presenter.update(.1);presenter.update(.1);
    assert.equal(presenter.playback.encounterActive,false);assert.equal(presenter.stage.active,true);assert.equal(presenter.playback.busy,true);
    assert.deepEqual(presenter.audio.played,['original-encounter']);
    assert.equal(presenter.commandHeading.string,'遭遇敌人');
    assert.match(presenter.actionRows[0].string,/×\d+/);
    assert.equal(presenter.actionAdvance.active,true);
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
        if(width<height){
            assert.equal(commands.width,info.width);
            assert.ok(commands.y+commands.height/2<info.y-info.height/2);
            assert.ok(info.y+info.height/2<stage.y-stage.height/2);
            assert.ok(presenter.controls[0].getComponent(cc.UITransform).height>=48);
        } else assert.equal(commands.y,info.y);
        assert.ok(commands.y+commands.height/2<stage.y-stage.height/2);
        assert.equal(presenter.status.fontSize,width<height?25:17);
        assert.equal(presenter.controls[0].getComponent(cc.Label).fontSize,width<height?28:19);
        assert.match(presenter.caption.string,/45炮　单体　余弹 12 发/);
    }
    const click=label=>{const n=presenter.controls.find(n=>n.name===label&&n.active);assert.ok(n,label);n.emit('end');return n;};
    const before=app.snapshot.commandSequence;
    const cursor=()=>presenter.controls[presenter.menuCursor].name;
    const commandsScope=presenter.cursorScope;
    assert.ok(commandsScope);
    presenter.keyboard('south');assert.equal(cursor(),'炮弹');
    assert.equal(presenter.cursorScope,commandsScope);
    presenter.keyboard('confirm');assert.equal(presenter.menu.page,'ammo');
    assert.notEqual(presenter.cursorScope,commandsScope);
    presenter.keyboard('back');assert.equal(cursor(),'炮弹','return restores focus on the parent command');
    presenter.keyboard(1);assert.equal(presenter.menu.page,'commands','a disabled weapon cannot submit');
    assert.deepEqual(presenter.audio.played.slice(1),['cursor','confirm','cancel','deny']);
    assert.match(presenter.context.string,/副炮未装备/);
    assert.match(presenter.controls[1].getComponent(cc.Label).string,/副炮.*未装/);
    assert.equal(cursor(),'炮弹','a rejected shortcut never takes the cursor away');
    presenter.setAudioPreferences(false,true);
    presenter.keyboard('north');assert.equal(cursor(),'主炮');
    assert.doesNotMatch(presenter.context.string,/副炮未装备/);
    presenter.keyboard('confirm');assert.equal(presenter.menu.page,'targets');
    assert.match(presenter.context.string,/45炮.*单体.*12 → 11 发/);
    presenter.keyboard('back');assert.equal(cursor(),'主炮');
    assert.equal(presenter.audio.played.length,5,'all navigation feedback follows the effects setting');
    presenter.keyboard('east');assert.equal(cursor(),'炮弹','an empty secondary slot does not trap right input');
    assert.match(presenter.caption.string,/特种弹仓已空/);
    presenter.keyboard('west');assert.equal(cursor(),'主炮');
    presenter.keyboard('north');assert.equal(cursor(),'道具');
    presenter.keyboard('east');assert.equal(cursor(),'辅助','an adjacent enabled command wins');
    presenter.keyboard('west');presenter.keyboard('south');assert.equal(cursor(),'主炮');
    assert.equal(presenter.audio.played.length,5);
    presenter.setAudioPreferences(true,true);
    assert.equal(app.snapshot.commandSequence,before);
    click('辅助');click('演出设置');
    click('速度　1×');assert.equal(presenter.playback.speed,2);
    click('速度　2×');click('速度　4×');assert.equal(presenter.playback.speed,1);
    click('返回');assert.equal(cursor(),'演出设置');click('返回');assert.equal(cursor(),'辅助');
    click('道具');click('参丸');assert.equal(app.snapshot.commandSequence,before);
    assert.match(presenter.context.string,/参丸.*已满/);click('返回');
    assert.doesNotMatch(presenter.context.string,/参丸.*已满/);
    click('辅助');click('乘降');click('返回');assert.equal(app.snapshot.commandSequence,before);
    click('乘降');click('下车');assert.equal(actor(app).driver.mode,'walk');animate();assert.match(presenter.status.string,/徒步中/);
    assert.deepEqual(presenter.controls.filter(n=>n.active).map(n=>n.name),['攻击','装备','道具','辅助']);
    presenter.keyboard('east');presenter.keyboard('confirm');assert.equal(presenter.menu.page,'loadout');
    assert.match(presenter.context.string,/武器.*防具/);
    const loadout=app.snapshot, enemyHp=loadout.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.hp);
    const firstPageScope=presenter.cursorScope;
    assert.match(presenter.context.string,/人用武器　弩 → 短枪\n攻击 12 → 22.*单体/);
    const firstGear=presenter.context.string;
    const pageText=()=>presenter.controls[presenter.entries.findIndex(row=>row.id==='loadout-next')].getComponent(cc.Label).string;
    assert.ok(presenter.controls.every(node=>!node.name.includes('/')));
    assert.match(pageText(),/翻页 1\/2/);
    presenter.keyboard('pageDown');assert.equal(presenter.loadoutPage,1);
    assert.match(cursor(),/草鞋/);assert.notEqual(presenter.cursorScope,firstPageScope);
    assert.ok(presenter.controls.every(node=>!node.name.includes('/')));
    assert.match(pageText(),/翻页 2\/2/);
    assert.match(presenter.context.string,/足部防具　空 → 草鞋\n攻击 .*防御 \d+ → \d+/);
    assert.doesNotMatch(presenter.context.string,/短枪/);
    presenter.keyboard('south');assert.equal(cursor(),'返回');
    assert.match(presenter.context.string,/换装后可继续/);
    assert.doesNotMatch(presenter.context.string,/→/);
    presenter.keyboard('pageUp');assert.equal(presenter.loadoutPage,0);
    assert.equal(presenter.context.string,firstGear);
    presenter.keyboard('west');assert.equal(presenter.loadoutPage,1);
    presenter.keyboard('east');assert.equal(presenter.loadoutPage,0);
    assert.deepEqual(app.snapshot,loadout,'paging must not spend a turn or change equipment');
    const equipLabel=presenter.controls.find(n=>n.active&&n.name.includes('装备短枪')).name;
    click(equipLabel);assert.equal(actor(app).actor.weapon,'item.r01.carbine');
    assert.equal(app.snapshot.battle.round,loadout.battle.round);assert.equal(presenter.playback.busy,false);
    assert.equal(actor(app).actor.hp,actor({snapshot:loadout}).actor.hp);
    assert.deepEqual(app.snapshot.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.hp),enemyHp);
    assert.match(presenter.caption.string,/短枪/);assert.equal(presenter.menu.page,'loadout');
    presenter.keyboard('pageDown');
    assert.match(presenter.context.string,/人用武器　短枪 → 弩\n攻击 22 → 12/);
    click('返回');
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
        const soundBefore=presenter.audio.played.length;
        const control=click(target.name);
        const first=presenter.playback.current;
        const effect=first.weapon==='main'?'cannon':first.weapon==='enemy'?'enemy':'shot';
        assert.deepEqual(presenter.audio.played.slice(soundBefore),[effect],'the first attack sounds immediately without an overlapping confirmation');
        const sequence=app.snapshot.commandSequence;control.emit('end');assert.equal(app.snapshot.commandSequence,sequence,'double input during animation must not take another turn');
        presenter.update(.01);
        assert.equal(presenter.commandHeading.string,presenter.playback.current.actorName);
        assert.match(presenter.actionRows[1].string,/^→ /);
        assert.equal(presenter.actionRows[2].node.active,false);
        presenter.keyboard('confirm');
        if(first.weapon==='main')assert.deepEqual(presenter.audio.played.slice(soundBefore),first.miss?['cannon']:['cannon','cannonImpact']);
        assert.equal(presenter.playback.impacted,true);
        assert.ok(presenter.actionRows[2].string);
        presenter.actionAdvance.emit('end');
        assert.equal(app.snapshot.commandSequence,sequence,'advancing the presentation never dispatches a new command');
        if(app.snapshot.battle.phase==='result'){
            presenter.keyboard('skip');presenter.keyboard('skip');
            assert.equal(presenter.audio.played.filter(name=>name==='victory').length,1);
            assert.equal(presenter.audio.played.at(-1),'victory');
        }
        animate();
        assert.ok(presenter.actionRows.every(row=>!row.node.active));assert.equal(presenter.actionAdvance.active,false);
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
    assert.equal(presenter.recentBattle.lines[0],won.battle.log.at(-1),'ordinary timeout also keeps the receipt');
    assert.equal(presenter.recentBattle.money,'持有金钱　'+money+' G');
    const after=app.snapshot.commandSequence;presenter.finish.emit('end');assert.equal(app.snapshot.commandSequence,after);
    const affected=JSON.parse(JSON.stringify(save));
    Object.assign(affected.ecs.entities.find(e=>e.components.vehicle).components.vehicle,{sp:20,corrosion:3,
        loadedShells:{'shell.fragment':1,'shell.disruptor':2}});
    affected.ecs.entities.find(e=>e.components.inventory).components.inventory.items.push({instanceId:'test.rinse',templateId:'item.r01.armor_rinse'});
    const oldRoot=presenter.root,frames=[...presenter.frames.values()],next=new GameApplication(maps,port,123,affected);await next.start();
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
    const beforeItems=next.snapshot.commandSequence;
    click('道具');
    assert.equal(cursor(),'石蜡');
    assert.match(presenter.controls[presenter.menuCursor].getComponent(cc.Label).string,/石蜡 ×1/);
    assert.match(presenter.context.string,/酸蚀 3 回合 → 解除/);
    presenter.keyboard('north');
    assert.equal(cursor(),'PAG40');
    assert.match(presenter.context.string,/SP 20 → 60/);
    presenter.keyboard('back');
    assert.equal(cursor(),'道具');
    assert.equal(next.snapshot.commandSequence,beforeItems);
    const battleId=next.snapshot.battle.id;
    assert.equal(next.send({type:'BattleAction',battleId,action:{type:'Defend'}}).ok,true);
    assert.equal(presenter.playback.busy,false);
    assert.equal(presenter.log.string,'');
    presenter.update(.1);
    assert.equal(Array.from(presenter.log.string).length,1);
    presenter.keyboard('skip');
    assert.match(presenter.log.string,/防御|攻击|命中|受损/);
    const lastRound=presenter.log.string;
    click('道具');
    assert.ok(presenter.context.string);
    assert.equal(presenter.log.node.active,false,'the item forecast must not show a clipped prior report');
    presenter.keyboard('back');
    assert.equal(presenter.log.string,lastRound,'the complete report returns when the item preview closes');
    assert.match(presenter.status.string,/特种弹 3\/4发/);
    click('炮弹');
    assert.match(presenter.context.string,/不扣普通炮弹/);
    assert.doesNotMatch(presenter.context.string,/3\/4发|S-E 未装备/);
    click('扰频弹 ×2');
    assert.equal(presenter.menu.page,'targets');
    assert.match(presenter.context.string,/扰频弹.*2 → 1 发/);
    assert.equal(presenter.log.node.active,false,'target preview takes the entire readout');
    const beforeShell=next.snapshot.commandSequence;
    presenter.keyboard('confirm');
    assert.equal(next.snapshot.commandSequence,beforeShell+1);
    assert.match(presenter.status.string,/特种弹 2\/4发/);
    assert.equal(cursor(),'炮弹','with animations off, the next round remembers the last shot');
    presenter.keyboard('confirm');
    assert.equal(cursor(),'扰频弹 ×1');
    presenter.keyboard('back');
    assert.equal(cursor(),'炮弹');
    assert.equal(next.snapshot.commandSequence,beforeShell+1,'returning from the remembered shell cannot fire again');
    presenter.setModePreferences({...mode,music:false});
    presenter.setModePreferences({...mode,music:false});
    presenter.setModePreferences(mode);
    assert.deepEqual(soundtrack.transitions.slice(3),[['stop','battle-loop'],['play','battle-loop']]);
    for(let i=0;i<20&&next.snapshot.battle.phase==='command';i++) {
        const liveTarget=next.snapshot.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
        next.send({type:'BattleAction',battleId,action:{type:'Attack',weapon:'main',targetId:liveTarget}});
    }
    assert.equal(next.snapshot.battle.outcome,'victory');
    assert.equal(presenter.recentBattle,undefined,'rebind clears the previous adventure');
    const settledSeq=next.snapshot.commandSequence, snapshotAtWin=next.snapshot;
    assert.ok(presenter.review.active && presenter.balances.node.active);
    assert.equal(presenter.log.string,snapshotAtWin.battle.log.at(-1));
    assert.equal(presenter.logScrollRange,0,'the entire receipt fits above the bottom edge');
    assert.match(presenter.balances.string,/持有金钱.*\n.*Lv\./);
    assert.match(presenter.caption.string,/X 停留/);
    const reviewTouch={getID:()=>9};
    presenter.review.emit('start',reviewTouch);
    for(let n=0;n<20;n++)presenter.update(.1);
    assert.equal(next.snapshot.commandSequence,settledSeq,'pressing the report pauses the victory timeout before release');
    presenter.review.emit('end',reviewTouch);
    assert.match(presenter.informationHeading.string,/本场战报/);
    assert.match(presenter.log.string,/第 1 回合/);
    assert.doesNotMatch(presenter.log.string,/持有金钱|升级还需/);
    assert.equal(presenter.log.overflow,cc.Label.Overflow.SHRINK);
    const report=presenter.report;
    assert.ok(report.pages.length>1);
    presenter.nextReport.emit('end');
    assert.equal(presenter.log.string,report.pages[1]);
    presenter.keyboard('west');
    assert.equal(presenter.log.string,report.pages[0]);
    presenter.keyboard('east');
    presenter.previousReport.emit('end');
    assert.equal(presenter.previousReport.active,false);
    assert.equal(presenter.status.node.active,false);
    for(let n=0;n<22;n++)presenter.update(.1);
    presenter.keyboard('pageDown');presenter.keyboard('pageUp');
    presenter.review.emit('end');
    assert.equal(presenter.status.node.active,true);
    assert.match(presenter.caption.string,/已停留/);
    assert.equal(presenter.log.overflow,cc.Label.Overflow.SHRINK);
    assert.equal(presenter.log.string,snapshotAtWin.battle.log.at(-1));
    assert.ok(report.pages.join('\n').includes(presenter.playback.records.at(-1)),'the last action stays in the report');
    assert.equal(presenter.nextReport.active,false);
    for(let n=0;n<15;n++)presenter.update(.1);
    assert.equal(next.snapshot.commandSequence,settledSeq);
    assert.deepEqual(next.snapshot,snapshotAtWin);
    assert.equal(presenter.messages.pending,false,'result is readable immediately at a paced message speed');
    assert.match(presenter.log.string,/获得 .*G、.*经验/);
    presenter.keyboard('confirm');
    assert.equal(next.snapshot.battle,null);
    assert.equal(next.snapshot.commandSequence,settledSeq+1);
    assert.equal(presenter.recentBattle.lines[0],snapshotAtWin.battle.log.at(-1));
    assert.equal(presenter.recentBattle.lines.filter(text=>/^第 \d+ 回合/.test(text)).length,snapshotAtWin.battle.round);
    assert.deepEqual(soundtrack.transitions.slice(-2),[['stop','battle-loop'],['play','field-loop']]);
    presenter.onDestroy();assert.equal(next.listenerCount,0);assert.deepEqual(soundtrack.transitions.at(-1),['stop','field-loop']);
    app.dispose();next.dispose();
});

test('hidden field buttons cannot open a save over the title and empty slots lead to new game',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;await f.start(true);t.after(()=>boot.onDestroy());
    const panel=boot.panel,art=boot.titleScreen.root;
    const checkHidden=()=>{
        assert.equal(boot.headerPlate.active,false);
        for(const label of Object.values(boot.menus)){
            assert.equal(label.node.active,false);
            label.node.emit('end');
        }
        assert.equal(f.context.application,null);
    };
    checkHidden();assert.equal(panel.showingTitle,true);
    f.choose('冒险档案');
    assert.equal(panel.options[panel.focus].label,'开始新游戏');
    assert.equal(panel.options.find(o=>o.label==='删除档案').enabled,false);
    for(const [width,height] of [[1280,720],[844,390],[390,844],[320,480]]){
        cc.screen.windowSize={width,height};boot.update(.02);checkHidden();
        assert.ok(art.active);assert.ok(art.position.y-171*art.scale.y>panel.titlePanelTop);
        assert.ok(art.position.y+171*art.scale.y<boot.viewport.height/2);
        assert.ok(art.position.y-171*art.scale.y-panel.titlePanelTop<100);
        assert.equal(panel.options[panel.focus].label,'开始新游戏');
    }
    panel.back();assert.equal(panel.options[panel.focus].label,'冒险档案');
    f.choose('实验室序章');panel.back();
    assert.equal(panel.options[panel.focus].label,'实验室序章');
    f.choose('模式');boot.update(.02);checkHidden();
    assert.ok(art.active);assert.ok(art.position.y-171*art.scale.y>panel.titlePanelTop);
    panel.back();assert.equal(panel.options[panel.focus].label,'模式');
    f.store.set('mmw.cocos.v1.backup','example');
    f.choose('冒险档案');
    assert.equal(panel.options[panel.focus].label,'恢复档案一的备份');
    assert.equal(panel.options.find(o=>o.label==='删除档案').enabled,true);
    f.choose('开始新游戏');panel.back();
    assert.equal(panel.options[panel.focus].label,'开始新游戏');
    assert.equal(panel.page,1);
    panel.moveFocus(-1);assert.equal(panel.page,0);
    assert.equal(panel.options[panel.focus].label,'删除档案');
    panel.confirm();panel.back();
    assert.equal(panel.options[panel.focus].label,'删除档案');
    checkHidden();assert.equal(f.store.get('mmw.cocos.v1.backup'),'example');
});

test('encounter flash preferences survive a restart and return to the same title and journal rows',async t=>{
    const f=await bootstrapFixture();t.after(()=>f.boot.onDestroy());await f.start(true);
    const panel=f.boot.panel;
    f.choose('模式');f.choose('战斗闪烁');
    assert.equal(panel.options[panel.focus].detail,'关闭　遇敌渐暗');
    assert.equal(f.boot.settings.animations,true);
    const prefs=JSON.parse(f.store.get('mmw.cocos.preferences'));
    assert.equal(prefs.reducedMotion,true);assert.equal(prefs.sound,true);
    panel.back();assert.equal(panel.options[panel.focus].label,'模式');
    const next=await bootstrapFixture(prefs);t.after(()=>next.boot.onDestroy());await next.start();
    assert.equal(next.state.audio.reducedMotion,true);
    next.boot.journal();
    next.choose('模式');const menu=next.boot.panel;
    assert.equal(menu.options.find(o=>o.label==='战斗闪烁').detail,'关闭　遇敌渐暗');
    next.choose('战斗闪烁');assert.equal(next.state.audio.reducedMotion,false);
    menu.back();assert.equal(menu.options[menu.focus].label,'模式');
    next.choose('档案管理');menu.back();
    assert.equal(menu.options[menu.focus].label,'档案管理');
});

test('Creator settings persist audio independently and can fast-forward a revealing dialogue', async () => {
    const f=await bootstrapFixture({messageSpeed:18,sound:false,encounterMusic:true});
    await f.start();
    const panel=f.boot.panel;
    assert.deepEqual(f.state.audio,{messageSpeed:18,sound:false,travelVolume:1,narration:false,music:true,animations:true,reducedMotion:false,holdToFastForward:true});
    f.boot.settingsMenu();
    panel.choose(panel.options.findIndex(option=>option.label==='背景音乐'));
    panel.choose(panel.options.findIndex(option=>option.label==='战斗动画'));
    assert.deepEqual(f.state.audio,{messageSpeed:18,sound:false,travelVolume:1,narration:false,music:false,animations:false,reducedMotion:false,holdToFastForward:true});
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
    assert.equal(panel.options[panel.focus].label,'档案二');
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
    await f.boot.load(false);
    assert.equal(actor(f.context.application).position.x,3,'shortcut load follows the active second slot');
    await f.boot.load(true);
    assert.equal(actor(f.context.application).position.x,2,'shortcut backup stays in the same slot');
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

test('only held directions repeat, with a delay, and never escape into a submenu, into the field or across disconnect',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true); f.choose('锈河出发'); await f.enterName('灰雀');
    const input=(kind,key)=>cc.input.emit(kind,{keyCode:cc.KeyCode[key]});
    const tap=key=>{input('down',key);input('up',key);};
    const frames=n=>{for(let i=0;i<n;i++)boot.update(1/60);};
    const panel=boot.panel, start=f.context.application.snapshot;
    tap('KEY_Z'); tap('ARROW_DOWN');
    assert.equal(panel.focus,3);
    input('down','ARROW_RIGHT');
    input('down','ARROW_RIGHT'); // OS repeats may arrive before the in-game timer.
    frames(17); assert.equal(panel.focus,4);
    frames(1); assert.equal(panel.focus,5);
    frames(5); assert.equal(panel.focus,5);
    frames(1); assert.equal(panel.focus,3);
    input('down','KEY_Z'); frames(32);
    assert.equal(panel.root.children.find(n=>n.name==='PanelTitle').getComponent(cc.Label).string,'队伍状态');
    assert.equal(panel.focus,0);
    input('up','KEY_Z'); input('up','ARROW_RIGHT');
    tap('KEY_X'); assert.equal(panel.focus,3);
    input('down','KEY_D'); panel.close(); frames(60);
    assert.equal(boot.cursorHold,undefined);
    assert.deepEqual(f.context.application.snapshot,start);
    input('up','KEY_D');
    tap('KEY_Z'); tap('ARROW_DOWN');
    const pad={connected:true,deviceId:12,dpad:{getValue:()=>({x:1,y:0})},leftStick:{getValue:()=>({x:0,y:0})}};
    for(const button of ['South','East','West','North','Start','L1','R1']) pad['button'+button]={getValue:()=>0};
    cc.input.emit('pad',{gamepad:pad});
    assert.equal(panel.focus,4);
    frames(18); assert.equal(panel.focus,5);
    cc.input.emit('plug',{gamepad:{connected:false,deviceId:12}});
    frames(36); assert.equal(panel.focus,5);
    input('down','KEY_A'); frames(9); boot.releaseInput(); frames(32);
    assert.equal(panel.focus,4);
    assert.equal(boot.cursorHold,undefined);
});

test('the shop keeps unavailable offers readable on small screens and never dispatches their actions',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());await f.start();
    const p=boot.panel, cues=[];
    p.sound=key=>cues.push(key);
    const node=name=>p.root.children.find(n=>n.name===name);
    const size=n=>n.getComponent(cc.UITransform);
    const options=Array.from({length:8},(_,i)=>({label:'零件 '+i+'　200 G',enabled:i===0,
        detail:i===0?'余重　300 → 240 kg':'缺少零件 '+i+'，持有金钱不足。',select:()=>assert.fail('no order')}));
    p.show('战车装备柜台','持有金钱　60 G',options,false,'',{counter:true});
    p.moveFocus(1);assert.equal(p.focus,1);
    assert.match(node('CounterDetail').getComponent(cc.Label).string,/缺少零件 1/);
    p.confirm();assert.equal(cues.at(-1),'deny');
    node('FieldRow4').emit('end');assert.equal(cues.at(-1),'deny');assert.equal(p.focus,4);
    p.moveFocus(1);assert.deepEqual(p.menuSelection,{page:1,focus:0});
    for (const [width,height] of [[1280,720],[852,393],[393,852],[320,568]]) {
        cc.screen.windowSize={width,height};boot.update(1/60);
        assert.deepEqual(p.menuSelection,{page:1,focus:0});
        assert.match(node('CounterDetail').getComponent(cc.Label).string,/缺少零件 5/);
        const body=node('PanelBody'), detail=node('CounterDetail'), menu=node('CounterCommands'), note=node('CounterReadout');
        assert.ok(body.position.y-size(body).height/2>=detail.position.y+size(detail).height/2-.01);
        assert.ok(menu.position.x+size(menu).width/2<note.position.x-size(note).width/2);
        assert.ok(size(p.root).width*p.root.scale.x<=boot.viewport.map.width+.01);
        assert.ok(node('CommandCursor').position.x<node('FieldOption0').position.x);
    }
    p.moveFocus(-1);assert.deepEqual(p.menuSelection,{page:0,focus:4});
    p.confirm();assert.equal(cues.at(-1),'deny');
});

test('cursor paging reaches the next sheet by D-pad and stops there until a fresh press',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    await f.start();
    const panel=boot.panel, down=()=>cc.input.emit('down',{keyCode:cc.KeyCode.ARROW_DOWN});
    const up=()=>cc.input.emit('up',{keyCode:cc.KeyCode.ARROW_DOWN});
    const tick=n=>{ for(let i=0;i<n;i++)boot.update(1/60); };
    const entries=Array.from({length:13},(_,i)=>({label:String(i),enabled:i!==9,select:()=>assert.fail('cursor confirmed an option')}));
    panel.show('整备','',entries,false,'',{columns:2,sheet:true});
    panel.horizontal(1); down();
    tick(30); assert.deepEqual(panel.menuSelection,{page:1,focus:1});
    tick(30); assert.deepEqual(panel.menuSelection,{page:1,focus:1});
    up(); panel.moveFocus(-1);
    assert.deepEqual(panel.menuSelection,{page:0,focus:7});
    panel.moveFocus(1); assert.equal(panel.options[panel.focus].label,'10');
    panel.moveFocus(1); assert.equal(panel.options[panel.focus].label,'12');
    panel.moveFocus(1); assert.equal(panel.options[panel.focus].label,'12');
    panel.show('柜台','',entries,false,'',{counter:true});
    down(); tick(36); up();
    assert.deepEqual(panel.menuSelection,{page:1,focus:0});
    panel.moveFocus(-1); assert.deepEqual(panel.menuSelection,{page:0,focus:4});
    panel.moveFocus(1); assert.deepEqual(panel.menuSelection,{page:1,focus:0});
    panel.turn(1); assert.deepEqual(panel.menuSelection,{page:2,focus:0});
});

test('page keys, shoulders and touch retain a shopping row through a short page without buying or playing two cues',async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    f.assets.sounds={cursor:'cursor',confirm:'confirm',deny:'deny'};
    t.after(()=>boot.onDestroy());
    await f.start();
    const panel=boot.panel,{keys,press,node}=fieldControls(f);
    const entries=Array.from({length:12},(_,i)=>({
        label:'库存'+i,detail:'标价'+i,enabled:i!==8,select:()=>assert.fail('page turn bought an item'),
    }));
    const at=(page,focus)=>assert.deepEqual(panel.menuSelection,{page,focus});
    panel.show('武器商','',entries,false,'',{counter:true,initialIndex:3});
    const played=boot.effects.played, count=played.length;
    const first=node('NextPage');
    keys('PAGE_DOWN');at(1,3);
    assert.equal(panel.options[3].enabled,false,'unavailable stock still has a readable price');
    first.emit('end');at(1,3);
    press('R1');at(2,1);
    keys('PAGE_DOWN');at(2,1);
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    panel.setViewport(creatorViewportFor(390,844,1));
    node('PrevPage').emit('end');at(1,3);
    keys('ARROW_LEFT');at(0,3);
    assert.deepEqual(played.slice(count),Array(4).fill('cursor'));
    keys('ARROW_RIGHT','ARROW_RIGHT','ARROW_UP','PAGE_UP');at(1,0);
    keys('ARROW_UP');at(0,4);
    panel.show('人物装备','',entries,false,'',{columns:2,sheet:true,initialIndex:7});
    press('R1');at(1,1);
    press('L1');at(0,7);
    entries[10].enabled=false;
    keys('PAGE_DOWN');at(1,2);
    keys('PAGE_UP');at(0,7);
    panel.show('另一份清单','',entries,false,'',{sheet:true});
    keys('PAGE_DOWN');at(1,0);
});

test('field commands use a separate cursor and identify the person or object ahead, including after resizing', async t=>{
    const f=await bootstrapFixture(), {boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('灰雀');
    const tap=k=>{const event={keyCode:cc.KeyCode[k]};cc.input.emit('down',event);cc.input.emit('up',event);};
    const tick=()=>{for(let i=0;i<14;i++)boot.update(1/60);};
    const child=name=>boot.panel.root.children.find(n=>n.name===name);
    const label=name=>child(name).getComponent(cc.Label).string;
    tap('KEY_Z');
    assert.equal(label('CommandDetail'),'交谈　父亲');
    assert.equal(label('PanelBody'),'60 G');
    const labels=()=>boot.panel.options.map((_,i)=>[label('FieldOption'+i),child('FieldOption'+i).position]);
    const initial=labels(),cursor=child('CommandCursor');
    const from={...cursor.position};
    tap('ARROW_DOWN');tap('ARROW_RIGHT');
    assert.deepEqual(labels(),initial);
    assert.ok(cursor.position.x>from.x && cursor.position.y<from.y);
    tap('ARROW_LEFT');tap('KEY_Z');
    assert.equal(label('PanelTitle'),'队伍状态');
    assert.ok(boot.panel.root.getComponent(cc.UITransform).height<300);
    assert.match(label('PanelBody'),/灰雀.*HP 80\/80/);
    assert.doesNotMatch(label('PanelBody'),/清早|交互|\(5,6\)|随机遇怪|归途/);
    tap('KEY_X');assert.equal(boot.panel.focus,3);
    tap('KEY_X');
    for(const key of ['ARROW_LEFT','ARROW_LEFT','ARROW_LEFT','ARROW_UP','ARROW_UP','ARROW_UP','ARROW_LEFT','ARROW_LEFT','ARROW_LEFT','ARROW_UP']){
        tap(key);tick();
    }
    tap('KEY_Z');assert.equal(boot.panel.focus,1);
    for(const [width,height] of [[390,844],[960,720],[1280,720]]){
        cc.screen.windowSize={width,height};boot.update(.02);
        assert.equal(label('CommandDetail'),'调查　旧合照');
        assert.equal(boot.panel.focus,1);
        assert.ok(child('CommandCursor').position.x<child('FieldOption1').position.x);
    }
    tap('KEY_Z');assert.equal(boot.panel.interactionActive,true);
    assert.equal(boot.panel.interaction.presentation.objectId,'site.r01.photo');
});

test('offensive items return to their inventory page and a battlefield tap throws once at the selected enemy group',async t=>{
    const {cc}=engine(),{presenter,assets}=battleViewFixture(cc);
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {maps}=content(1);
    const save=structuredClone(new GameWorld(maps).snapshot());
    const inventory=state=>state.ecs.entities.find(e=>e.components.inventory).components.inventory.items;
    // Fill a real page with four stocked but unusable remedies before the grenade.
    inventory(save).splice(0,inventory(save).length,...['item.heal','item.fc.aa','item.fc.ab','item.fc.ac','item.fc.a1'].map((templateId,index)=>
        ({templateId,instanceId:'offense.'+index})));
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,123,save);
    t.after(()=>{presenter.onDestroy();app.dispose();});
    assert.ok(await app.start());
    presenter.bind(app,assets);
    assert.ok(app.send({type:'Move',direction:'east'}).ok);
    presenter.playback.skip();presenter.update(0);
    const sequence=app.snapshot.commandSequence;
    const targetItem='item.fc.a1';
    const focus=()=>presenter.entries[presenter.menuCursor]?.id;
    const click=id=>{
        const node=presenter.controls[presenter.entries.findIndex(entry=>entry.id===id)];
        assert.ok(node?.active,id);node.emit('end');
    };
    click('items');
    assert.equal(focus(),targetItem,'skip the disabled first page when only a later attack item is usable');
    presenter.keyboard('pageUp');
    assert.ok(!presenter.entries.some(row=>row.id===targetItem));
    presenter.keyboard('pageDown');click(targetItem);
    assert.equal(presenter.menu.page,'targets');
    assert.match(presenter.commandHeading.string,/榴弹.*敌群/);
    assert.match(presenter.context.string,/同组全体.*威力 36/);
    presenter.keyboard('pageDown');
    assert.match(presenter.commandHeading.string,/榴弹/);
    click('back');
    assert.equal(presenter.menu.page,'items');assert.equal(focus(),targetItem);
    assert.equal(app.snapshot.commandSequence,sequence);
    assert.ok(inventory(app.snapshot).some(i=>i.templateId===targetItem));
    click(targetItem);
    const target=presenter.targets.find(node=>node.active);
    assert.ok(target);target.emit('end');target.emit('end');
    assert.equal(app.snapshot.commandSequence,sequence+1);
    assert.ok(app.currentUpdate.events.some(event=>event.data.kind==='attack' && event.data.actionName==='榴弹'));
    assert.ok(!inventory(app.snapshot).some(i=>i.templateId===targetItem));
});

test('a full leader bag can be sorted at the dock or clinic and the gift retried without a second payout',async t=>{
    const f=await bootstrapFixture(),{boot,assets,context}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    assets.sounds={payout:'paid',item:'received'};
    const {maps}=assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
    const {keys,label,node}=fieldControls(f);
    const state=()=>context.application.snapshot;
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const bag=()=>get(state(),contracts.INVENTORY).inventory;
    const finish=()=>{
        for(let n=0;n<12 && boot.panel.interactionActive;n++) keys('KEY_Z');
        assert.equal(boot.panel.interactionActive,false);
    };
    await f.start(true);
    for(const [mapId,npc,id,flag,name] of [
        ['r07_port','npc.r07.docker','item.fc.b6','PORT_KEY_RECEIVED','库门钥匙'],
        ['r08_clinic','npc.r08.nurse','item.fc.9b','WARD_MASK','口罩'],
    ]){
        const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
        const {x,y}=maps[mapId].objects.find(o=>o.id===npc);
        s.map.mapId=mapId;
        const hero=get(s,contracts.HERO),stock=get(s,contracts.INVENTORY).inventory;
        hero.position={mapId,x,y,facing:'north'};hero.actor.hp=17;
        stock.items=Array.from({length:8},(_,i)=>({instanceId:'heal.'+i,templateId:'item.heal'}));
        stock.money=8920.4;
        if(mapId==='r07_port'){
            s.flags.PORT_TUG_CLEAR=true;
            s.rewards[definitions.portContract.id]='pending';
        }
        const gold=mapId==='r07_port'?26920.4:8920.4;
        await boot.launchApplication(()=>boot.createApplication(s),'','');
        keys('KEY_E');finish();
        assert.equal(label('PanelTitle'),'待领取　'+name);
        assert.equal(bag().money,gold);
        assert.ok(!state().flags[flag]);
        keys('KEY_X');assert.equal(boot.panel.active,false);
        keys('KEY_E');finish();
        f.choose('整理背包');keys('KEY_X');
        assert.equal(boot.panel.options[0].label,'整理背包');
        f.choose('整理背包');f.choose('参丸 ×8');f.choose('使用');
        assert.equal(bag().items.length,7);
        keys('KEY_X');assert.equal(boot.panel.options[0].label,'领取'+name);
        const old=node('FieldRow0');
        old.emit('end');old.emit('end');
        assert.match(boot.panel.interactionView.line.text,new RegExp('收好.*'+name));
        finish();
        assert.equal(state().flags[flag],true);
        assert.equal(bag().items.filter(item=>item.templateId===id).length,1);
        assert.equal(bag().money,gold);
        keys('KEY_X','KEY_E');finish();
        assert.equal(bag().items.filter(item=>item.templateId===id).length,1);
        assert.equal(bag().money,gold);
        keys('KEY_X');
    }
    assert.equal(boot.effects.played.filter(c=>c==='paid').length,1);
    assert.equal(boot.effects.played.filter(c=>c==='received').length,2);
});

test('a full pier chest stays shut until the leader makes room and retries the same inspection',async t=>{
    const f=await bootstrapFixture(),{boot,assets,context}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {maps}=assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
    const {keys,label,node}=fieldControls(f);
    const get=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const state=()=>context.application.snapshot;
    const bag=()=>get(state(),contracts.INVENTORY).inventory.items;
    const inspectLines=()=>{
        const lines=new Set();
        for(let i=0;i<12 && boot.panel.interactionActive;i++){
            lines.add(boot.panel.interactionView.line.text);keys('KEY_Z');
        }
        assert.equal(boot.panel.interactionActive,false);
        return [...lines].join('');
    };
    await f.start(true);
    const mapId='r09_salt';
    for(const [id,vehicle] of [['chest.r09.pier',false],['chest.goods.salt.road',true]]){
        const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
        const box=maps[mapId].objects.find(o=>o.id===id);
        const hero=get(s,contracts.HERO);
        Object.assign(s.flags,{R01_FIRST_TANK:true,SALT_ANCHOR_CLEAR:true});
        s.mapChanges[mapId]={resolvedIds:['enemy.r09.anchor']};
        s.map.mapId=mapId;
        hero.position={mapId,x:box.x,y:box.y-1,facing:'south'};hero.actor.hp=17;
        get(s,contracts.INVENTORY).inventory.items=Array.from({length:8},(_,i)=>({
            instanceId:'spare.'+i,templateId:vehicle ? 'item.repair' : 'item.heal',
        }));
        await boot.launchApplication(()=>boot.createApplication(s),'','');
        keys('KEY_E');assert.match(inspectLines(),/满了/,mapId);
        assert.ok(!state().flags[id]);
        if(vehicle) assert.deepEqual(boot.panel.options.map(o=>o.label),['稍后再取']);
        else assert.equal(label('PanelTitle'),'待领取　修理箱');
        f.choose('稍后再取');assert.equal(boot.panel.active,false);
        if(vehicle){
            const parked=structuredClone(s);
            get(parked,hero.driver.vehicleId).position={...hero.position};
            await boot.launchApplication(()=>boot.createApplication(parked),'','');
            keys('KEY_E');inspectLines();
            f.choose('整理车载道具');keys('KEY_X');
            assert.equal(boot.panel.options[0].label,'整理车载道具');
            assert.equal(bag().length,8);
            continue;
        }
        keys('KEY_E');inspectLines();
        f.choose('整理背包');keys('KEY_X');
        assert.equal(boot.panel.options[0].label,'整理背包');
        f.choose('整理背包');f.choose('参丸 ×8');f.choose('使用');keys('KEY_X');
        assert.equal(boot.panel.options[0].label,'取出修理箱');
        assert.equal(bag().length,7);
        assert.ok(!state().flags[id]);
        const old=node('FieldRow0');
        old.emit('end');old.emit('end');
        assert.match(inspectLines(),/得到修理箱.*北去的药车/);
        assert.equal(state().flags[id],true);
        keys('KEY_E');assert.match(inspectLines(),/空了.*北去的药车/);
        assert.equal(bag().filter(i=>i.templateId==='item.fc.b0').length,1);
    }
});

test('shop fitting uses the selected parked car and its other weapons without installing or charging on focus',async t=>{
    const f=await bootstrapFixture(), {boot,cc,assets}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    assets.textures={'tank-battle-atlas':{width:1024,height:1024}};
    const {maps}=assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
    const {chapterProgress}=require('../.logic-build/content/definitions/ChapterProgress');
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    await f.start(true);
    const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    const get=(snap,id)=>snap.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const id='vehicle.workshop.sandlark', park=chapterProgress.garageStock.find(e=>e.id===id);
    Object.assign(s.flags,{R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,R01_SURFACE:true,R01_HOME:true});
    get(s,contracts.INVENTORY).inventory.money=10000;
    s.map.mapId='r10_bridge';
    const hero=get(s,contracts.HERO);
    hero.position={mapId:s.map.mapId,x:23,y:16,facing:'north'};
    hero.driver.mode='drive';
    get(s,contracts.TANK).position={...hero.position};
    s.ecs.entities.push({entity:s.ecs.nextEntity++,components:{identity:{templateId:id,persistentId:id,kind:'vehicle'},
        position:{...hero.position,x:22},vehicle:{...park.vehicle,engine:'item.fc.85'}}});
    await boot.launchApplication(()=>boot.createApplication(s),'','桥腹试装');
    const {keys,node,label}=fieldControls(f);
    const app=f.context.application,panel=boot.panel;
    const picture=()=>panel.root.children.find(n=>n.active && n.name.startsWith('FittingPreview'));
    const frames=()=>picture().children.map(n=>n.getComponent(cc.Sprite).spriteFrame.rect);
    const layers=assets.tank.meta.battleAssembly.vehicles[id];
    const inspect=()=>{
        assert.match(label('CounterSpeaker'),/轻型铆钉炮|购买并装备/);
        const art=frames();
        const expected=[layers.chassis,layers.parts['item.missile'],layers.parts['item.first_main_gun'],layers.parts['item.bridge.riveter']];
        assert.deepEqual(art.map(r=>[r.x,r.y,r.width,r.height]),expected.map(({frame:r})=>[r.x,r.y,r.w,r.h]));
        const info=node('PanelBody'),detail=node('CounterDetail'),gun=picture();
        const half=(n,axis)=>n.getComponent(cc.UITransform)[axis]/2;
        assert.ok(info.position.x+half(info,'width')<gun.position.x-half(gun,'width'));
        assert.ok(gun.position.y-half(gun,'height')>detail.position.y+half(detail,'height'));
    };
    keys('KEY_E');
    const before=app.snapshot;
    f.choose('购买');keys('ARROW_DOWN','KEY_Z','ARROW_DOWN');
    inspect();
    const preview=picture().children[0].getComponent(cc.Sprite).spriteFrame;
    panel.setViewport(creatorViewportFor(390,844));
    assert.equal(preview.isValid,false);
    inspect();
    panel.setViewport(creatorViewportFor(1280,720));
    keys('KEY_Z');
    assert.equal(picture(),undefined);
    assert.match(label('CounterDetail'),/库存/);
    keys('ARROW_DOWN');inspect();
    keys('ARROW_DOWN');assert.equal(picture(),undefined);
    keys('KEY_X');inspect();
    assert.deepEqual(app.snapshot,before);
    keys('KEY_Z','ARROW_DOWN','KEY_Z');
    assert.equal(picture(),undefined);
    assert.equal(get(app.snapshot,id).vehicle.secondaryGun,'item.bridge.riveter');
    assert.equal(get(app.snapshot,contracts.TANK).vehicle.secondaryGun,null);
    assert.equal(get(app.snapshot,contracts.INVENTORY).inventory.money,2400);
});

test('poor hunters can inspect the actual 55 cannon without spending, then get a legible receipt after buying',async t=>{
    const f=await bootstrapFixture(),{boot,cc,assets}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    assets.textures={'tank-battle-atlas':{width:1024,height:1024}};
    const {maps}=assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
    const {creatorViewportFor}=load('CreatorViewport.ts',{cc});
    await f.start(true);
    const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'林生');
    const get=(snap,id)=>snap.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    Object.assign(s.flags,{R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,R01_HOME:true});
    s.map.mapId='r01_town_room_vehicle';
    get(s,contracts.HERO).position={mapId:s.map.mapId,x:8,y:3,facing:'north'};
    get(s,contracts.TANK).position={mapId:s.map.mapId,x:8,y:4,facing:'north'};
    const {keys,label,node,press}=fieldControls(f);
    const picture=()=>boot.panel.root.children.find(n=>n.active && n.name.startsWith('FittingPreview'));
    const enter=async money=>{
        get(s,contracts.INVENTORY).inventory.money=money;
        await boot.launchApplication(()=>boot.createApplication(s),'','柜台试装');
        keys('KEY_E','KEY_Z');
        return f.context.application;
    };
    const app=await enter(60),before=structuredClone(app.snapshot);
    assert.match(label('PanelBody'),/还差 160 G/);
    assert.match(label('CounterDetail'),/45炮 → 55炮.*88 → 132/s);
    assert.ok(picture());
    assert.equal(boot.panel.options[0].enabled,false);
    keys('KEY_Z');press('South');
    node('FieldRow0').emit(cc.Node.EventType.TOUCH_END);
    assert.deepEqual(app.snapshot,before);
    boot.panel.setViewport(creatorViewportFor(390,844));
    assert.ok(picture());assert.match(label('PanelBody'),/还差 160 G/);
    press('down','down');
    assert.equal(picture(),undefined);
    assert.match(label('CounterDetail'),/安装位/);
    assert.match(label('PanelBody'),/还差 190 G/);
    assert.deepEqual(app.snapshot,before);
    keys('KEY_X','KEY_X');
    boot.panel.setViewport(creatorViewportFor(1280,720));
    const funded=await enter(1660);
    assert.match(label('PanelBody'),/1660 → 1440 G/);
    keys('KEY_Z','ARROW_DOWN');
    assert.match(label('PanelBody'),/1660 → 1440 G/);
    keys('KEY_Z');
    assert.equal(label('CounterSpeaker'),'交易完成');
    assert.match(label('PanelBody'),/1440 G.*已购买并装备55炮.*45炮已入库，余弹 12 发/s);
    assert.equal(label('CounterDetail'),'');
    assert.equal(picture(),undefined);
    assert.equal(get(funded.snapshot,contracts.TANK).vehicle.ammo,32);
    keys('ARROW_DOWN');
    assert.doesNotMatch(label('PanelBody'),/已入库/);
    assert.match(label('PanelBody'),/1440 → 1260 G/);
    assert.match(label('CounterDetail'),/MOT2/);
    keys('ARROW_UP');
    assert.ok(picture());
    assert.notEqual(label('CounterSpeaker'),'交易完成');
    assert.equal(get(funded.snapshot,contracts.INVENTORY).inventory.money,1440);
});

test('equipment orders remember the shelf and page on cancel, then fit and charge once',async t=>{
    const f=await bootstrapFixture(), {boot}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {maps}=f.assets.content;
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
    const {chapterNpcsData:npcs}=require('../.logic-build/content/registries/chapter-npcs.generated');
    await f.start(true);
    const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    const get=(snap,id)=>snap.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    Object.assign(s.flags,{R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,R01_SURFACE:true,WINDLOCK_KEEPER_CLEAR:true});
    s.rewards=Object.fromEntries([npcs.bounty,...npcs.fieldBounties].map(t=>[t.id,'claimed']));
    get(s,contracts.INVENTORY).inventory.money=600000;
    s.map.mapId='r01_dune_room_vehicle';
    get(s,contracts.HERO).position={mapId:s.map.mapId,x:4,y:5,facing:'west'};
    get(s,contracts.TANK).position={mapId:'r01_dune',...maps.r01_dune.spawns.garage};
    await boot.launchApplication(()=>boot.createApplication(s),'','订货');
    const {keys,press}=fieldControls(f);
    const app=f.context.application, active=()=>boot.panel.options[boot.panel.focus].label;
    keys('KEY_E');
    f.choose('装备订货');
    keys('DIGIT_4','ARROW_RIGHT');
    assert.match(active(),/V100/);
    keys('KEY_Z','DIGIT_2');
    assert.equal(get(app.snapshot,contracts.TANK).vehicle.engine,'item.fc.90');
    press('East','up','up','up','South','R1');
    assert.match(active(),/220加农炮/);
    const before=app.snapshot;
    press('South','East');
    assert.match(active(),/220加农炮/);
    assert.deepEqual(app.snapshot,before);
    press('South');
    f.choose('购买并装备');
    const tank=get(app.snapshot,contracts.TANK).vehicle, bag=get(app.snapshot,contracts.INVENTORY).inventory;
    assert.equal(tank.mainGun,'item.fc.54');
    assert.equal(tank.ammo,62);
    assert.equal(bag.money,257000);
    assert.equal(bag.items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,12);
});

test('field records and the pocket lamp game return to the same inventory without advancing any simulation stream',async t=>{
    const extra=['c7','c8','c9','be','c0','da'].map(code=>({instanceId:'trip.'+code,templateId:'item.fc.'+code}));
    const {open,choose,selected,keys,label,app,panel}=await inventoryFixture(t,false,extra);
    const before=app.snapshot;
    open();choose('旅人');
    for(const [name,hint] of [['笔记',/南渡板路标/],['日记',/北闸/],['密码本',/钥匙/],['纹身',/燕子/]]){
        choose(name);choose(name==='纹身'?'端详':'阅读');
        assert.match(label('PanelBody'),hint);
        keys('KEY_X','KEY_X');assert.equal(selected(),name);
    }
    choose('游戏机');choose('玩一局');
    for(let moves=3;moves>0;moves--){
        const text=label('PanelBody');
        if(text.includes('车灯全亮'))break;
        const lights=text.split('\n')[0].split(/\s+/).reduce((value,sign)=>value*2+Number(sign==='亮'),0);
        const solution=[1,2,3,4,5,6,7].find(mask=>((mask&1?6:0)^(mask&2?3:0)^(mask&4?7:0)^lights)===7);
        keys('DIGIT_'+(solution&1?1:solution&2?2:3));
    }
    assert.match(label('PanelBody'),/车灯全亮/);
    choose('再玩一局');assert.equal(label('PanelTitle'),'点亮车灯');choose('收起来');
    keys('KEY_X','KEY_X');choose('归途');choose('卡通兔');choose('端详');
    assert.match(label('PanelBody'),/歇脚/);
    keys('KEY_X');assert.ok(panel.active);
    assert.deepEqual(app.snapshot,before);
});

async function openingFixture(t) {
    const f=await bootstrapFixture();
    const runtime='../assets/resources/gameplay/v1/';
    f.assets.content=require(runtime+'region01.json');
    f.assets.textures={'hero-atlas':{}};
    for(let i=1;i<=9;i++) f.assets.textures['opening-'+i]={plate:i};
    f.assets.music={title:'title',opening:'score'};
    f.assets.narration='full';
    const manifest=require(runtime+'world-chunks.json');
    f.assets.worldChunks={manifest,async load(key){
        return {chunk:require(runtime+manifest.chunks[key]+'.json'),release(){}};
    }};
    await f.start(true);
    t.after(()=>f.boot.onDestroy());
    f.key=(key,down=true)=>f.cc.input.emit(down?'down':'up',{keyCode:f.cc.KeyCode[key]});
    f.tick=n=>{for(let frame=0;frame<n;frame++) f.boot.update(.1);};
    return f;
}
test('opening replay freezes on hide, restores the title and writes no saves',async t=>{
    const f=await openingFixture(t);
    const before=[...f.store];
    f.choose('回看开场');
    assert.equal(f.state.film.shot,0);
    const scene=f.boot.opening.scene,tracks=[...scene.tracks];
    assert.equal(f.state.openingActive,true);
    assert.deepEqual(tracks.map(s=>s.clip),['score','full']);
    assert.ok(tracks.every(s=>!s.loop));
    assert.equal(scene.picture.spriteFrame.texture.plate,1);
    f.tick(24);
    const stopped=f.state.film;
    f.cc.game.emit('hide'); f.tick(90);
    assert.deepEqual(f.state.film,stopped);
    f.cc.game.emit('show'); f.tick(51);
    assert.equal(f.state.film.shot,1);
    assert.equal(scene.picture.spriteFrame.texture.plate,2);
    f.key('KEY_Z'); f.key('KEY_Z');
    assert.ok(f.state.film.skip);
    f.key('KEY_Z',false);
    const paused=f.state.film;
    f.tick(30); assert.deepEqual(f.state.film,paused);
    f.key('KEY_X');f.key('KEY_X',false);
    f.tick(565);
    assert.equal(f.state.openingActive,false);
    for (const source of tracks) {
        assert.deepEqual(source.transitions.map(x=>x[0]),['play','pause','play','pause','play','stop']);
        assert.equal(source.clip,null);
    }
    assert.equal(f.boot.opening,undefined);
    assert.equal(f.boot.panel.options[f.boot.panel.focus].label,'回看开场');
    assert.equal(f.context.application,null);
    assert.deepEqual([...f.store],before);
    assert.equal(f.state.disposals,1);
});
test('opening syncs the picture and text to speech or to the score when speech is off',async t=>{
    const f=await openingFixture(t);
    const before=[...f.store];
    f.choose('回看开场');
    const scene=f.boot.opening.scene;
    const [score,voice]=scene.tracks;
    Object.assign(score,{playing:true,currentTime:58});
    Object.assign(voice,{playing:true,currentTime:41});
    f.boot.update(.016);
    assert.match(scene.subtitle.string,/第四年/);
    assert.equal(scene.picture.spriteFrame.texture.plate,6);
    f.cc.game.emit('hide');
    voice.currentTime=49;
    assert.equal(scene.playbackSeconds,undefined);
    f.boot.update(.016);
    assert.match(scene.subtitle.string,/第四年/);
    f.cc.game.emit('show');
    f.boot.update(.016);
    assert.match(scene.subtitle.string,/药车/);
    voice.playing=false;
    f.boot.update(.016);
    assert.match(scene.subtitle.string,/药车/);
    f.tick(150);
    assert.equal(f.boot.opening,undefined);
    assert.deepEqual([...f.store],before);
    f.choose('模式');f.choose('开场旁白');f.boot.panel.back();
    f.choose('回看开场');
    const musicOnly=f.boot.opening.scene;
    Object.assign(musicOnly.tracks[0],{playing:true,currentTime:59.6});
    f.boot.update(.016);
    assert.equal(musicOnly.picture.spriteFrame.texture.plate,9);
    assert.match(musicOnly.subtitle.string,/工钱簿/);
});
test('opening confirmation creates the named lab game exactly once with no held command leakage',async t=>{
    const f=await openingFixture(t);
    f.choose('实验室序章');await f.enterName('青');
    assert.equal(f.context.application,null);
    assert.match(f.state.film.caption,/大破坏/);
    f.key('ARROW_RIGHT'); f.key('SPACE'); f.tick(12);
    assert.ok(f.state.film.skip);
    f.key('KEY_Z'); f.key('KEY_Z'); await settle();f.tick(4);
    assert.equal(f.state.disposals,1);
    assert.equal(f.context.application.snapshot.heroName,'青');
    assert.equal(f.context.application.snapshot.map.mapId,'r01_lab');
    assert.equal(f.boot.panel.active,false);
    assert.equal(f.boot.directionHolds.length,0);
});
test('opening hunter path plays the full wasteland history and supports touch cancel',async t=>{
    const f=await openingFixture(t);
    f.choose('锈河出发');await f.enterName('阿岚');
    assert.match(f.state.film.caption,/大破坏/);
    assert.deepEqual(f.boot.opening.scene.tracks.map(s=>s.clip),['score','full']);
    f.state.back();assert.ok(f.state.film.skip);f.state.back();
    f.tick(639);assert.equal(f.context.application,null);
    f.tick(1);await settle();
    assert.equal(f.context.application.snapshot.map.mapId,'r01_town_room_father');
    assert.equal(f.state.disposals,1);
});

test('opening narration and score mute independently, with text always available',async t=>{
    const f=await openingFixture(t);
    for(const [setting,expected] of [['开场旁白',['score']],['背景音乐',[]],['开场旁白',['full']]]){
        f.choose('模式');f.choose(setting);f.boot.panel.back();
        f.choose('回看开场');
        const scene=f.boot.opening.scene;
        assert.deepEqual(scene.tracks.map(a=>a.clip),expected);
        assert.match(scene.subtitle.string,/大破坏/);
        f.state.back(); f.cc.game.emit('hide'); f.cc.game.emit('show');
        assert.equal(scene.paused,true);
        f.key('KEY_Z'); f.key('KEY_Z',false);
    }
    assert.equal(JSON.parse(f.store.get('mmw.cocos.preferences')).narration,true);
});

test('opening replay from a live run preserves the party, money and random state, and loading bypasses the film',async t=>{
    const f=await openingFixture(t);
    f.choose('锈河出发'); await f.enterName('渡鸦');
    f.tick(640); await settle();
    const {boot,context}=f;
    const original=JSON.stringify(context.application.snapshot);
    assert.equal(boot.save(),true);
    const saved=[...f.store];
    boot.showTitle(); f.choose('回看开场');
    f.tick(157);
    f.key('KEY_X');f.key('KEY_X',false);f.key('KEY_Z');f.key('KEY_Z',false);
    assert.equal(boot.opening,undefined);
    assert.equal(JSON.stringify(context.application.snapshot),original);
    assert.deepEqual([...f.store],saved);
    assert.equal(boot.panel.options[boot.panel.focus].label,'回看开场');
    await boot.load(false);
    assert.equal(boot.opening,undefined);
    assert.equal(f.state.disposals,2);
    assert.equal(context.application.snapshot.heroName,'渡鸦');
    assert.equal(context.application.snapshot.map.mapId,'r01_town_room_father');
    assert.equal(boot.titleOpen,false);
});

test('Salt Ferry quotes on approach, leaving the controls idle until a fresh confirmation',async t=>{
    const f=await bootstrapFixture(),{boot,cc}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('归舟');
    const save=structuredClone(f.context.application.save()),mapId='r09_lock';
    save.flags.SALT_WINCH=true;
    save.map.mapId=mapId;
    const actor=save.ecs.entities.find(e=>e.components.driver).components;
    Object.assign(actor.position,{mapId,x:9,y:1,facing:'north'});
    const money=()=>f.context.application.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
    const {keys}=fieldControls(f);
    await boot.launchApplication(()=>boot.createApplication(save),'','上栈桥');
    const before=money();
    cc.input.emit('down',{keyCode:cc.KeyCode.ARROW_UP});
    for(let i=0;i<60;i++) boot.update(1/60);
    cc.input.emit('up',{keyCode:cc.KeyCode.ARROW_UP});
    assert.deepEqual(boot.panel.options.map(o=>o.label),['买票上船','暂不乘船']);
    keys('KEY_X');
    assert.equal(boot.panel.active,false);
    assert.equal(money(),before);
    keys('ARROW_UP','KEY_Z');await settle();
    assert.equal(f.context.application.snapshot.map.mapId,'r09_salt');
    assert.equal(money(),before-8);
    for(let i=0;i<60;i++) boot.update(1/60);
    const landed=f.context.application.snapshot.ecs.entities.find(e=>e.components.driver).components;
    assert.equal(landed.position.y,17);
    assert.equal(boot.panel.active,false);
    save.ecs.entities.find(e=>e.components.inventory).components.inventory.money=7;
    await boot.launchApplication(()=>boot.createApplication(save),'','余额不足');
    keys('ARROW_UP');
    assert.equal(boot.panel.options[0].enabled,false);
    assert.equal(boot.panel.focus,1);
    keys('KEY_Z');await settle();
    assert.equal(money(),7);
    assert.equal(f.context.application.snapshot.map.mapId,'r09_lock');
});

test('Falls rescue and relay cutoff use fresh confirm presses and return control to the field',async t=>{
    const f=await bootstrapFixture(),{boot}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('小满');
    const base=structuredClone(f.context.application.save()),{keys}=fieldControls(f);
    const state=()=>f.context.application.snapshot;
    const enter=async(mapId,x,y,flags={})=>{
        const save=structuredClone(base);
        save.map.mapId=mapId;
        Object.assign(save.flags,flags);
        Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x,y,facing:'north'});
        await boot.launchApplication(()=>boot.createApplication(save),'','');
        await settle();
        assert.equal(state().map.mapId,mapId);
    };
    const finish=()=>{
        for(let i=0;i<8 && boot.panel.interactionActive;i++) keys('KEY_Z');
        assert.equal(boot.panel.interactionActive,false);
    };
    const sounds=[];
    boot.playEffect=cue=>sounds.push(cue);
    await enter('r11_falls',16,12);
    keys('KEY_E');
    assert.deepEqual(boot.panel.options.slice(0,2).map(o=>o.label),['先吊人上岸','先吊药箱']);
    keys('ARROW_DOWN','KEY_Z');finish();
    assert.equal(sounds.filter(c=>c==='door').length,1);
    assert.equal(boot.panel.active,false);
    assert.ok(state().flags.FALLS_MEDICINE && !state().flags.FALLS_PEOPLE);
    keys('KEY_E');
    assert.equal(boot.panel.options[0].enabled,false);
    assert.match(boot.panel.options[0].detail,/绳/);
    keys('KEY_X');
    await enter('r11_radio3',6,5);
    keys('KEY_E');finish();
    assert.deepEqual(boot.panel.options.map(o=>o.label),['保留供电','拉闸停假信标']);
    keys('KEY_Z');
    assert.ok(!state().flags.TOWER_SILENT);
    assert.equal(boot.panel.active,false);
    keys('KEY_E');finish();keys('ARROW_DOWN','KEY_Z');finish();
    assert.equal(boot.panel.active,false);
    assert.equal(state().flags.TOWER_SILENT,true);
    assert.equal(sounds.filter(c=>c==='door').length,2);
    keys('KEY_E');finish();
    assert.equal(boot.panel.active,false);
});

test('the borrowed hydrant works from the item menu, clears the road and closes the stale tools list',async t=>{
    const f=await bootstrapFixture(),{boot}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('小满');
    const base=structuredClone(f.context.application.save()),{keys}=fieldControls(f);
    const state=()=>f.context.application.snapshot;
    const mapId='r12_coal',sounds=[];
    boot.playEffect=cue=>sounds.push(cue);
    const enter=async(input,x,y)=>{
        const save=structuredClone(input);
        Object.assign(save.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
        save.map.mapId=mapId;
        Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x,y,facing:'north'});
        await boot.launchApplication(()=>boot.createApplication(save),'','');
        await settle();
    };
    await enter(base,10,7);
    keys('KEY_E');assert.equal(state().flags.COAL_HYDRANT,true);
    assert.ok(sounds.includes('item'));
    const received=f.context.application.save();
    keys('KEY_Z','KEY_Z','KEY_X');
    await enter(received,12,6);
    const doorCount=()=>sounds.filter(c=>c==='door').length;
    const before=doorCount();
    keys('KEY_Q','ARROW_RIGHT','ARROW_DOWN','KEY_Z');
    const choice=boot.panel.options.find(o=>o.label.startsWith('消炎栓'));
    assert.ok(choice?.enabled,JSON.stringify(boot.panel.options));
    assert.match(choice.detail,/接上水管/);
    f.choose(choice.label);
    assert.equal(state().flags.COAL_CLEARED,true);
    assert.equal(doorCount(),before+1);
    keys('KEY_Z');
    assert.equal(boot.panel.active,false);
    keys('KEY_E','KEY_Z');
    assert.equal(doorCount(),before+1);
    assert.equal(state().ecs.entities.find(e=>e.components.inventory).components.inventory.items.filter(i=>i.templateId==='item.fc.a0').length,1);
});

test('the north line console defaults to waiting, separates confirmation from dialogue, and returns to the same station',async t=>{
    const f=await bootstrapFixture(),{boot}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('锈河出发');await f.enterName('小满');
    const save=structuredClone(f.context.application.save()),{keys}=fieldControls(f);
    const state=()=>f.context.application.snapshot, panel=boot.panel;
    const mapId='r14_core';
    Object.assign(save.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,HUB_VISITED:true,
        HUB_CLEAR:true,HUB_LOG:true,WIND_STATION:true,FALLS_MEDICINE:true,HUB_DRIVERS:true});
    save.map.mapId=mapId;
    save.mapChanges[mapId]={resolvedIds:['enemy.r14.dispatcher']};
    Object.assign(save.ecs.entities.find(e=>e.components.driver).components.position,{mapId,x:14,y:3,facing:'north'});
    await boot.launchApplication(()=>boot.createApplication(save),'','');
    await settle();
    const finish=()=>{for(let i=0;i<15 && panel.interactionActive;i++) keys('KEY_Z');};
    const start=state();
    keys('KEY_J');f.choose('北线指路');f.choose('交接台');f.choose('记住北线路线');
    assert.deepEqual(boot.mapTrail,{hub:'dispatch'});
    assert.deepEqual(boot.readArchive(boot.writeArchive(f.context.application)).trail,{hub:'dispatch'});
    keys('KEY_X','KEY_X','KEY_X');
    keys('KEY_E');finish();
    assert.equal(panel.options[0].label,'暂不操作');
    f.choose('紧急停机');
    assert.equal(panel.options[0].label,'再想想');
    keys('KEY_X');
    assert.ok(!state().flags.HUB_HALTED);
    f.choose('人工接力');f.choose('再想想');
    assert.ok(!state().flags.HUB_HANDOVER);
    f.choose('人工接力');f.choose('确定人工接力');
    assert.ok(panel.interactionActive && state().flags.HUB_HANDOVER);
    assert.deepEqual(boot.mapTrail,{hub:'ward'});
    assert.deepEqual(boot.readArchive(boot.writeArchive(f.context.application)).trail,{hub:'ward'});
    finish();
    assert.equal(panel.options[0].label,'继续探索');
    f.choose('查看战绩');keys('KEY_X');f.choose('继续探索');
    assert.equal(panel.active,false);
    assert.deepEqual(state().map,start.map);
    assert.deepEqual(state().ecs,start.ecs);
    keys('KEY_E');finish();
    assert.equal(panel.active,false);
    const missing=structuredClone(save);
    Object.assign(missing.flags,{R01_HOME:true,COAL_CLEARED:true,GRAVEL_POWER:true,GRAVEL_FREIGHT:true,
        SALT_WINCH:true,LOCK_DRAINED:true,GRAVEL_RECORD:true});
    delete missing.flags.WIND_STATION;
    delete missing.flags.FALLS_MEDICINE;
    delete missing.flags.HUB_DRIVERS;
    await boot.launchApplication(()=>boot.createApplication(missing),'','');
    await settle();keys('KEY_E');finish();
    assert.equal(panel.options.find(row=>row.label==='人工接力').enabled,false);
    f.choose('北线指路');f.choose('药　白垒备药');f.choose('记住北线路线');
    assert.deepEqual(boot.mapTrail,{hub:'clinic'});
    keys('KEY_X');f.choose('人　塔集招募');f.choose('记住北线路线');
    assert.deepEqual(boot.mapTrail,{hub:'tower'});
    keys('KEY_X','KEY_X','KEY_X','KEY_M');f.choose('取消追踪');
    assert.equal(boot.mapTrail,undefined);
});

test('parties of three can undo, reselect and touch their own burning tank',async t=>{
    const f=await hunterInput(t,'drive',1,'encounter.bounty.furnace'), {boot,cc}=f;
    const app=f.context.application, {presenter:p,assets}=battleViewFixture(cc), {keys,press}=fieldControls(f);
    const ecs=app.world.ecs, lead=actor(app), home=lead.position;
    const mechanic='actor.test.mechanic', fighter='actor.test.fighter', car='vehicle.test.extra';
    const create=(id,role,name,vehicleId,mode)=>ecs.create({
        identity:{persistentId:id,kind:'actor',templateId:id},position:home,partyMember:{role,name,home},
        actor:{...lead.actor,hp:60,maxHp:80},driver:{actorId:id,vehicleId,mode},
    });
    const first=ecs.query('vehicle')[0];
    const inv=ecs.query('inventory')[0], bag=ecs.get(inv,'inventory');
    bag.items.push({instanceId:'fixture.emergency',templateId:'item.fc.d9',ownerId:car});
    create(mechanic,'mechanic','温缆','','walk');
    const wing=create(fighter,'fighter','夏铆',car,'drive');
    ecs.create({identity:{persistentId:car,kind:'vehicle',templateId:car},position:home,vehicle:{...ecs.get(first,'vehicle'),sp:200}});
    ecs.set(inv,'inventory',bag);ecs.flush();
    cc.screen.windowSize={width:390,height:844};
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE');
    assert.deepEqual(app.snapshot.battle.partyIds,[contracts.HERO,mechanic,fighter]);
    const click=id=>{const index=p.entries.findIndex(e=>e.id===id);assert.ok(index>=0,id);p.controls[index].emit('end');};
    keys('KEY_Z','KEY_Z');
    assert.equal(app.snapshot.battle.activeMemberId,mechanic);
    press('South','South');
    assert.equal(app.snapshot.battle.activeMemberId,fighter);
    // Stage the short-lived condition on the third driver's own vehicle in a command frame.
    ecs.set(wing,'battleUnit',{...ecs.get(wing,'battleUnit'),vehicleBurn:{turns:2,damage:8}});
    ecs.flush(); p.frame={...p.frame,snapshot:app.world.snapshot()};p.update(0);
    const [driver,walker,gunner]=p.crewCells;
    assert.ok(gunner.every(cell=>cell.node.active));
    assert.match(gunner[0].string,/▸ 夏铆/);
    assert.equal(walker[2].string,'徒步');
    assert.equal(gunner[2].string,'SP 200');
    assert.match(gunner[4].string,/车体着火/);
    assert.deepEqual(gunner.map(c=>c.node.position.x),driver.map(c=>c.node.position.x));
    const showExtinguisher=()=>{
        click('items');
        assert.equal(p.entries[p.menuCursor].id,'vehicle_extinguisher');
        click('vehicle_extinguisher');
        assert.equal(p.menu.page,'recipients');
        assert.deepEqual(p.targets.map(target=>target.active),[false,false,true]);
        assert.equal(p.entries[p.menuCursor].id,'ally:'+fighter);
    };
    const stock=()=>app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.items.some(i=>i.instanceId==='fixture.emergency');
    assert.equal(stock(),true);
    const touch={getID:()=>7};
    showExtinguisher();
    const untouched=app.snapshot, original=untouched.battle.queuedActions[contracts.HERO];
    p.targets[2].emit('start',touch);
    keys('KEY_X');
    p.targets[2].emit('end',touch);
    assert.ok(stock());
    assert.deepEqual(app.snapshot,untouched);
    assert.equal(p.menu.page,'items');
    assert.equal(p.entries[p.menuCursor].id,'vehicle_extinguisher');

    keys('KEY_X');
    press('East');
    assert.equal(app.snapshot.battle.activeMemberId,mechanic);
    assert.deepEqual(app.snapshot.battle.queuedActions[contracts.HERO],original);
    assert.equal(app.snapshot.battle.queuedActions[mechanic],undefined);
    assert.equal(p.entries[p.menuCursor].id,'attack');
    press('South','South');
    assert.equal(app.snapshot.battle.activeMemberId,fighter);
    showExtinguisher();
    for (const [width,height] of [[320,568],[844,390],[1280,720],[390,844]]) {
        cc.screen.windowSize={width,height};p.update(0);
        assert.deepEqual(p.targets.map(target=>target.active),[false,false,true]);
        assert.equal(p.entries[p.menuCursor].id,'ally:'+fighter);
        const row=p.controls[p.menuCursor], bounds=row.getComponent(cc.UITransform), box=p.layout.commands;
        assert.ok(Math.abs(row.position.x-box.x)+bounds.width/2<=box.width/2);
        assert.ok(Math.abs(row.position.y-box.y)+bounds.height/2<=box.height/2);
    }
    p.targets[0].emit('end');
    assert.ok(stock());
    p.targets[2].emit('start',touch);p.targets[2].emit('end',touch);p.targets[2].emit('end',touch);
    assert.equal(stock(),false,'the third marked driver can use the extinguisher');
    assert.equal(app.snapshot.battle.round,1);
});

test('mounted automatic fire retriggers one Cocos source and releases it on mute, skip and teardown', async () => {
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();app.send({type:'Move',direction:'east'});
    const snapshot=app.snapshot;
    Object.assign(assets.sounds,{burstShot:'sfx-03',discharge:'sfx-22'});
    let emit;
    p.bind({subscribeUpdates(fn){emit=fn;return ()=>{};}},assets);
    emit({snapshot,events:[]});p.playback.skip();p.update(0);
    const targetId=snapshot.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit.unitId;
    const shoot=()=>emit({snapshot,events:[{type:'BattleActionResolved',data:{
        battleId:snapshot.battle.id,kind:'attack',actorId:contracts.HERO,targetId,damage:4,
        weapon:'secondary',auxiliaryId:'item.fc.67'}}]});
    shoot();
    for(let i=0;i<25;i++)p.update(.01);
    const channel=p.automaticFire;
    assert.ok(channel && channel!==p.audio);
    assert.equal(channel.volume,.45);
    assert.deepEqual(channel.transitions.filter(a=>a[0]==='play'),Array(5).fill(['play','sfx-03']));
    assert.equal(channel.transitions.filter(a=>a[0]==='stop').length,4);
    assert.ok(!p.audio.played.includes('sfx-03'));
    p.setAudioPreferences(false,true);
    assert.deepEqual(channel.transitions.at(-1),['stop','sfx-03']);
    p.skipPresentation();shoot();for(let i=0;i<25;i++)p.update(.01);
    assert.equal(channel.transitions.filter(a=>a[0]==='play').length,5);
    p.skipPresentation();p.setAudioPreferences(true,true);shoot();p.update(.1);
    assert.equal(p.automaticFire,channel);
    assert.deepEqual(channel.transitions.at(-1),['play','sfx-03']);
    p.skipPresentation();
    assert.deepEqual(channel.transitions.at(-1),['stop','sfx-03']);
    p.onDestroy();assert.equal(channel.clip,null);
});

test('guided S-E flight stops on contact, miss, fast advance, mute, skip, disabled animation and teardown',async()=>{
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const port={async prepare(){return {instanceId:'test',async activate(){},dispose(){}};}};
    const app=new GameApplication(content(1).maps,port,123);
    await app.start();app.send({type:'Move',direction:'east'});
    const snapshot=app.snapshot;
    Object.assign(assets.sounds,{guidance:'pulse',interceptHit:'sfx-20'});
    let emit;
    p.bind({subscribeUpdates(fn){emit=fn;return ()=>{};}},assets);
    emit({snapshot,events:[]});p.playback.skip();p.update(0);
    const targetId=snapshot.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit.unitId;
    const shoot=(miss=false)=>emit({snapshot,events:[{type:'BattleActionResolved',data:{
        battleId:snapshot.battle.id,kind:'attack',actorId:contracts.HERO,targetId,damage:4,miss,
        weapon:'special',auxiliaryId:'item.fc.63'}}]});
    const hits=()=>p.audio.played.filter(name=>name==='sfx-20').length;
    let count=0;
    for(const speed of [1,2,4])for(const miss of [false,true]){
        shoot(miss);p.playback.speed=speed;
        for(let n=0;n<11;n++)p.update(.01/speed);
        assert.equal(p.playback.guidedFlight,undefined);
        p.update(.02/speed);
        assert.equal(p.actionRows[0].string,'截击');
        const source=p.guidance;
        assert.equal(source.loop,false);
        assert.equal(p.guidanceOwner,p.playback.current);
        assert.deepEqual(source.transitions.at(-1),['play','pulse']);
        assert.equal(hits(),count);
        for(let n=0;n<70;n++)p.update(.01/speed);
        assert.deepEqual(source.transitions.at(-1),['stop','pulse']);
        assert.equal(p.guidanceOwner,undefined);
        assert.equal(hits(),count+=Number(!miss));
        p.skipPresentation();
    }
    p.playback.speed=1;
    const start=()=>{shoot();p.update(.1);p.update(.05);assert.ok(p.guidanceOwner);};
    const stopped=()=>{assert.equal(p.guidanceOwner,undefined);assert.deepEqual(p.guidance.transitions.at(-1),['stop','pulse']);};
    start();p.setAudioPreferences(false,true);stopped();p.skipPresentation();
    p.setAudioPreferences(true,true);start();p.skipPresentation();stopped();
    start();p.playback.advanceAction();p.update(0);stopped();p.skipPresentation();
    shoot();p.playback.advanceAction();p.update(0);stopped();p.skipPresentation();
    const mode=animations=>p.setModePreferences({music:false,messageSpeed:0,sound:true,animations});
    const calls=p.guidance.transitions.length;
    mode(false);const before=hits();shoot();p.update(0);
    assert.equal(hits(),before+1);assert.equal(p.guidance.transitions.length,calls);
    mode(true);start();const source=p.guidance;p.onDestroy();
    assert.equal(source.clip,null);
    assert.deepEqual(source.transitions.at(-1),['stop','pulse']);
});

test('the mechanic can touch a non-default car to repair, cancel safely and restore its cursor on undo',async t=>{
    const f=await hunterInput(t,'drive',1,'encounter.bounty.furnace'),{boot,cc}=f;
    const app=f.context.application,{presenter:p,assets}=battleViewFixture(cc),{keys,press}=fieldControls(f);
    const ecs=app.world.ecs,lead=actor(app),home=lead.position;
    const mechanic='actor.test.mechanic', fighter='actor.test.fighter', car='vehicle.test.extra';
    const first=ecs.query('vehicle')[0],base=ecs.get(first,'vehicle');
    ecs.set(first,'vehicle',{...base,sp:30});
    for(const [role,id,name,vehicleId] of [['mechanic',mechanic,'温缆',''],['fighter',fighter,'乔临',car]]){
        ecs.create({identity:{persistentId:id,kind:'actor',templateId:id},position:home,partyMember:{role,name,home},
            actor:{...lead.actor,level:6,hp:90,maxHp:110,proficiency:role==='mechanic'
                ? {driving:12,repair:112,combat:0} : {driving:0,repair:0,combat:60}},driver:{actorId:id,vehicleId,mode:vehicleId?'drive':'walk'}});
    }
    ecs.create({identity:{persistentId:car,kind:'vehicle',templateId:car},position:home,vehicle:{...base,name:'巡路车',sp:100}});
    const inv=ecs.query('inventory')[0],bag=ecs.get(inv,'inventory');
    bag.items.push({instanceId:'test.scrap',templateId:'item.scrap'});
    ecs.set(inv,'inventory',bag);ecs.flush();
    boot.battleView=p;p.bind(app,assets);t.after(()=>p.onDestroy());
    keys('ARROW_RIGHT','SPACE','KEY_Z','KEY_Z');
    assert.equal(app.snapshot.battle.activeMemberId,mechanic);
    const click=id=>{const index=p.entries.findIndex(e=>e.id===id);assert.ok(index>=0,id);p.controls[index].emit('end');};
    const focus=()=>p.entries[p.menuCursor].id;
    const before=app.snapshot,touch={getID:()=>7};
    click('auxiliary');click('repair-skill');
    assert.equal(focus(),'ally:'+contracts.HERO);
    assert.match(p.entries[0].detail,/SP 30 → 54/);
    for(const [width,height] of [[320,568],[844,390],[1280,720],[390,844]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.deepEqual(p.targets.map(target=>target.active),[true,false,true]);
        assert.equal(p.menu.page,'recipients');
        assert.match(p.entries[1].detail,/SP 100 → 124/);
    }
    p.targets[2].emit('start',touch);keys('KEY_X');p.targets[2].emit('end',touch);
    assert.equal(focus(),'repair-skill');
    assert.deepEqual(app.snapshot,before);
    press('South');
    p.targets[2].emit('start',touch);p.targets[2].emit('end',touch);p.targets[2].emit('end',touch);
    assert.equal(app.snapshot.battle.activeMemberId,fighter);
    assert.equal(app.snapshot.battle.queuedActions[mechanic].targetId,fighter);
    assert.match(p.crewCells[1][4].string,/抢修→巡路车/);
    assert.equal(ecs.get(inv,'inventory').items.filter(i=>i.instanceId==='test.scrap').length,1);
    keys('KEY_X');assert.equal(focus(),'auxiliary');
    press('South','South');
    assert.equal(focus(),'ally:'+fighter);
    press('South');
    assert.equal(app.snapshot.battle.queuedActions[mechanic].targetId,fighter);
});

test('nearby car inventory shows its own fit and can exchange a loaded cannon after cancel and explicit armor approval',async t=>{
    const {f,boot,ready,get,GARAGE_SECOND}=await garageFleet(t);
    const {keys,label,node}=fieldControls(f);
    const car=get(ready,GARAGE_SECOND).vehicle,inventory=get(ready,contracts.INVENTORY).inventory;
    f.assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    f.assets.textures={'tank-battle-atlas':{width:1024,height:1024}};
    car.sp=car.maxSp;
    car.storedMounts={mainGun:'ranger.old'};
    inventory.items.push({instanceId:'ranger.new',ownerId:GARAGE_SECOND,templateId:'item.r01.long_cannon',mainAmmo:11});
    await boot.launchApplication(()=>boot.createApplication(ready),'','车旁换炮');
    const app=f.context.application, panel=boot.panel, before=app.snapshot;
    keys('KEY_I');f.choose('查看背包');f.choose('巡路车');keys('KEY_Z');
    assert.equal(panel.options[panel.focus].label,'卸甲后装备');
    assert.match(label('PanelBody'),/基础攻击 80 → 120.*主炮弹 8\/32 → 11\/32\n灰雀试驾 \+10%　88 → 132/);
    assert.match(label('PanelBody'),/装甲 SP 495\/495 → 455\/455/);
    const picture=panel.root.children.find(n=>n.active && n.name.startsWith('FittingPreview'));
    assert.ok(picture && picture.children.length>=2);
    assert.equal(picture.children[0].getComponent(f.cc.Sprite).color.hex,'#ffc76a');
    keys('KEY_Z');assert.equal(label('PanelTitle'),'确认卸甲');
    assert.equal(panel.options[panel.focus].label,'取消');
    keys('KEY_Z');assert.deepEqual(app.snapshot,before);
    keys('KEY_Z','ARROW_UP');
    const button=node('FieldRow0');button.emit('end');button.emit('end');
    const after=app.snapshot, fitted=get(after,GARAGE_SECOND).vehicle;
    assert.equal(after.commandSequence,before.commandSequence+1);
    assert.equal(label('PanelTitle'),'巡路车的库存');
    assert.ok(panel.options.some(row=>row.label.startsWith('45炮')));
    assert.deepEqual([fitted.mainGun,fitted.ammo,fitted.sp],['item.r01.long_cannon',11,455]);
    assert.equal(fitted.storedMounts.mainGun,'ranger.new');
    assert.deepEqual(get(before,contracts.HERO),get(after,contracts.HERO));
    assert.deepEqual(get(before,contracts.TANK),get(after,contracts.TANK));
    assert.equal(get(after,contracts.INVENTORY).inventory.items.find(i=>i.instanceId==='ranger.old').mainAmmo,8);
    keys('KEY_X','KEY_X','KEY_X','KEY_T');f.choose('巡路车');
    assert.match(label('PanelBody'),/主炮.*55炮.*11\/32 发[\s\S]*灰雀试驾　驾驶 \+10%　主炮 132/);
    const {battleVehicleLayers}=loadPresentation('presentation/shared/BattleScene.ts');
    const expected=battleVehicleLayers(f.assets.tank.meta,GARAGE_SECOND,fitted).layers;
    const parts=node('VehiclePreview').children;
    assert.equal(parts[0].getComponent(f.cc.Sprite).color.hex,'#ffc76a');
    assert.equal(parts.length,expected.length);
    for(const [i,part] of parts.entries()){
        const {x,y,w,h}=expected[i].part.frame;
        const frame=part.getComponent(f.cc.Sprite).spriteFrame.rect;
        assert.deepEqual([frame.x,frame.y,frame.width,frame.height],[x,y,w,h]);
    }
    keys('KEY_Z');assert.equal(panel.options[panel.focus].label,'巡路车');
    assert.deepEqual(app.snapshot,after);
});

test('Creator recomputes the lab home route without saving a hunt or moving the crew',async t=>{
    const f=await bootstrapFixture(),{boot,cc,context}=f;
    t.after(()=>boot.onDestroy());
    f.assets.content=require('../assets/resources/gameplay/v1/region01.json');
    await f.start(true);f.choose('实验室序章');await f.enterName('林生');
    const {keys,label,node}=fieldControls(f);
    const enter=async (mode,open,x,y)=>{
        const save=structuredClone(context.application.save());
        Object.assign(save.flags,{R01_FIRST_TANK:true,R01_EVIDENCE:true,R01_H07_BATTLE:true,R01_FACTORY_OPEN:open});
        const mapId=save.map.mapId='r01_factory',driving=mode==='drive';
        const hero=save.ecs.entities.find(e=>e.components.driver).components;
        hero.driver.mode=mode;
        Object.assign(hero.position,{mapId,x,y,facing:'north'});
        Object.assign(save.ecs.entities.find(e=>e.components.vehicle).components.position,
            {mapId,x:driving?x:20,y:driving?y:9,facing:'north'});
        await boot.launchApplication(()=>boot.createApplication(save),'','装配层');
    };
    await enter('drive',false,12,13);
    const before=context.application.snapshot;
    keys('KEY_M');
    assert.match(label('MapScope'),/青框 \(20, 9\).*按 V 下车.*朝北按 E/);
    for(const [width,height] of [[390,844],[844,390],[1280,720]]){
        cc.screen.windowSize={width,height};boot.update(.016);
        assert.match(label('MapListTitle'),/驾车12格.*步行5格/);
        assert.equal(node('MapTrack'),undefined);
    }
    keys('KEY_X');
    assert.deepEqual(context.application.snapshot,before);
    assert.equal(boot.mapTrail,undefined);
    await enter('drive',false,20,9);keys('KEY_M');
    assert.match(label('MapScope'),/原地按 V 下车/);
    keys('KEY_X','KEY_V','KEY_M');
    assert.match(label('MapListTitle'),/^步行5格/);
    keys('KEY_X');
    await enter('walk',true,27,4);
    keys('KEY_Z','DIGIT_3');
    assert.match(label('MapScope'),/停车处.*上车/);
    keys('KEY_X');assert.equal(boot.panel.options[boot.panel.focus].label,'乘降');
    keys('KEY_X','KEY_M');
    assert.match(label('MapScope'),/停车处.*上车/);
    keys('KEY_X');
    await enter('drive',true,20,9);
    keys('KEY_M');
    assert.match(label('MapScope'),/锈河地区.*34, 13/);
    keys('KEY_X');
    assert.equal(boot.mapTrail,undefined);
});

test('the factory switch shows the actual pickup above the route without stopping the scene',async t=>{
    const f=await bootstrapFixture(), {boot,assets,context,cc}=f;
    t.after(()=>boot.onDestroy());
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {inventoryBinCapacity}=require('../.logic-build/simulation/InventoryOwnership');
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    assets.sounds={door:'crank',item:'pickup',confirm:'confirm'};
    await f.start(true);
    const {keys}=fieldControls(f);
    for(const packed of [false,true]){
        const seed=structuredClone(new GameWorld(assets.content.maps).snapshot());
        const [hero,tank,bag]=seed.ecs.entities.map(e=>e.components);
        const mapId=seed.map.mapId='r01_factory';
        Object.assign(seed.flags,{R01_TOOLBAG:true,R01_ALARM:true,R01_BULKHEAD:true,R01_FALL:true,R01_POWER:true,
            R01_FIRST_TANK:true,R01_H07_BATTLE:true,R01_EVIDENCE:true,R01_TRANSFER_OPEN:true});
        hero.position={x:20,y:4,mapId,facing:'north'};
        tank.position={x:20,y:9,mapId,facing:'north'};
        if(packed)bag.inventory.items=Array.from({length:inventoryBinCapacity},(_,i)=>({instanceId:'pack.'+i,templateId:'item.heal'}));
        await boot.launchApplication(()=>boot.createApplication(seed),'','维修间');
        boot.effects.played.length=0;keys('KEY_E');
        const app=context.application, before=app.snapshot;
        assert.equal(before.flags.R01_FACTORY_OPEN,true);
        assert.deepEqual(boot.effects.played,[packed?'crank':'pickup']);
        assert.equal(boot.panel.interactionActive,false);
        for(const [width,height] of [[390,844],[844,390],[1280,720]]){
            cc.screen.windowSize={width,height};boot.update(.016);
            assert.ok(boot.hintPlate.active);
            const [receipt,route]=boot.hintLabel.string.split('\n');
            assert.match(receipt,packed?/人物道具已满.*补给留在开关旁/:/^得到PAG40、参丸$/);
            assert.match(route,/地表闸门已开.*按 M 找车.*按 V 登车/);
        }
        boot.effects.played.length=0;keys('KEY_E');
        assert.doesNotMatch(boot.hintLabel.string,/得到|找车/);
        assert.ok(!boot.effects.played.includes('crank') && !boot.effects.played.includes('pickup'));
        assert.deepEqual(app.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory,
            before.ecs.entities.find(e=>e.components.inventory).components.inventory);
    }
});

test('five roadside and factory cases open in place with a matching inspection icon and a single latch',async t=>{
    const f=await bootstrapFixture(),{cc,boot,assets,context}=f;
    t.after(()=>boot.onDestroy());
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {inventoryBinCapacity}=require('../.logic-build/simulation/InventoryOwnership');
    const {fieldAtlasRect}=loadPresentation('presentation/shared/FieldArt.ts');
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {maps,views}=assets.content;
    assets.sounds={chest:'lid',item:'pickup',confirm:'confirm'};
    assets.tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    assets.hero=require('../assets/resources/gameplay/v1/hero-animations.json');
    assets.textures={'town-atlas':{width:544,height:1870},'interior-atlas':{},'world-atlas':{}};
    const townRect=gid=>{
        const {x,y,w,h}=fieldAtlasRect(gid-1);
        return {x,y,width:w,height:h};
    };
    await f.start(true);
    const {keys}=fieldControls(f);
    const run=async (seed,viaMenu=false)=>{
        await boot.launchApplication(()=>boot.createApplication(seed),'','箱柜');
        if (viaMenu) keys('KEY_Z');
        boot.effects.played.length=0;
        keys(viaMenu?'DIGIT_2':'KEY_E');
        return context.application.snapshot;
    };
    for (const [mapId,id,gid] of [
        ['r01_factory','chapter.r01.cabinet',773],['r03_windlock','cache.r03.service',783],
        ['r04_oilworks','cache.r04.rack_box',783],['r05_spillway','cache.r05.sluice_box',783],
        ['r06_freight','cache.r06.depot_box',773],
    ]) {
        const site=maps[mapId].objects.find(o=>o.id===id),view=views[mapId],flag=site.flag??site.id;
        const state=structuredClone(new GameWorld(maps).snapshot());
        state.map.mapId=mapId;
        Object.assign(state.flags,{R01_H07_BATTLE:true,R01_FIRST_TANK:true,R01_POWER:true,R01_EVIDENCE:true});
        state.ecs.entities[0].components.position={mapId,x:site.x,y:site.y-1,facing:'south'};
        const full=structuredClone(state);
        full.ecs.entities.find(e=>e.components.inventory).components.inventory.items=Array.from({length:inventoryBinCapacity},
            (_,i)=>({instanceId:'bag.'+i,templateId:'item.heal'}));
        const untouched=await run(full);
        assert.ok(!untouched.flags[flag]);assert.ok(!boot.effects.played.includes('lid'));
        const portrait=()=>boot.panel.interactionView.portrait.spriteFrame;
        assert.deepEqual({...portrait().rect},townRect(gid),id);
        const opened=await run(state);
        assert.equal(opened.flags[flag],true);
        assert.deepEqual(boot.effects.played,['lid']);
        assert.deepEqual({...portrait().rect},townRect(874));
        assert.equal(portrait().texture,assets.textures['town-atlas']);
        for (const [width,height] of [[844,390],[390,844],[1280,720]]) {
            cc.screen.windowSize={width,height};boot.update(.016);
            const panel=boot.panel.interactionNode,area=boot.viewport.map;
            const {camera,cell}=boot.panel.partyProjection(assets,state.ecs.entities[0].components.position);
            const top=area.y+area.height/2-(site.y-1-camera.y)*cell;
            const bottom=area.y+area.height/2-(site.y+1-camera.y)*cell;
            const half=panel.getComponent(cc.UITransform).height*panel.scale.y/2;
            assert.ok(panel.position.y-half>=top || panel.position.y+half<=bottom,
                id+' at '+width+'x'+height+' must leave the item and the player visible');
        }
        const viaMenu=await run(state,true);
        assert.deepEqual(boot.effects.played,['lid'],id+' via Z → 2');
        assert.deepEqual({...portrait().rect},townRect(874));
        assert.deepEqual(viaMenu.ecs.entities.find(e=>e.components.inventory).components.inventory,
            opened.ecs.entities.find(e=>e.components.inventory).components.inventory);
        const restored=await run(opened,true);
        assert.deepEqual({...portrait().rect},townRect(874));
        assert.ok(!boot.effects.played.includes('lid') && !boot.effects.played.includes('pickup'));
        const presenter=createV1MapPresenter(cc);
        t.after(()=>presenter.onDestroy());
        let draw;
        presenter.bind(mapId,{subscribeUpdates(callback){draw=callback;return ()=>{};}},assets);
        const render=snapshot=>{
            draw({snapshot,events:[],scene:{},fieldObjects:[],nearby:[]});
            presenter.update(0);
            const layer=view.layers.findIndex(l=>l.name==='Decor');
            const i=site.x-presenter.gridX+(site.y-presenter.gridY)*presenter.poolCols;
            const tile=presenter.tiles[layer][i];assert.ok(tile.active);
            const frame=tile.getComponent(cc.Sprite).spriteFrame;
            assert.equal(frame.texture,assets.textures['town-atlas']);
            return {...frame.rect};
        };
        assert.deepEqual(render(state),townRect(gid));
        assert.deepEqual(render(untouched),townRect(gid));
        assert.deepEqual(render(opened),townRect(874));
        assert.deepEqual(render(restored),townRect(874));
        assert.deepEqual(render(state),townRect(gid));
    }
});

test('sorting a two-item supply bundle rechecks the whole inventory and returns to the same place', async t=>{
    const f=await bootstrapFixture(),{boot,assets,context}=f;
    t.after(()=>boot.onDestroy());
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {GameWorld}=require('../.logic-build/simulation/GameWorld'),{maps}=assets.content;
    const seed=structuredClone(new GameWorld(maps).snapshot()),[hero,tank,bag]=seed.ecs.entities.map(e=>e.components);
    Object.assign(seed.flags,{R01_POWER:true,R01_FIRST_TANK:true,R01_H07_BATTLE:true,R01_EVIDENCE:true,R01_FACTORY_OPEN:true});
    const id='cache.r03.service',mapId=seed.map.mapId='r03_windlock';
    hero.position={mapId,x:6,y:14,facing:'south'};hero.actor.hp=22;
    tank.position={mapId:'r01_factory',x:20,y:9,facing:'north'};
    const fill=(templateId,count)=>Array.from({length:count},(_,i)=>({templateId,instanceId:templateId+'.'+i}));
    bag.inventory.items=fill('item.heal',7);
    assets.sounds={chest:'lid',item:'pickup',confirm:'confirm'};
    assets.textures={'town-atlas':{width:544,height:1870}};
    await f.start(true);
    const {keys,label,node}=fieldControls(f);
    const close=()=>{for(let i=0;i<12 && boot.panel.interactionActive;i++)keys('KEY_Z');};
    const inspect=()=>{keys('KEY_E');close();};
    const state=()=>context.application.snapshot;
    const items=()=>state().ecs.entities.find(e=>e.components.inventory).components.inventory.items;
    await boot.launchApplication(()=>boot.createApplication(seed),'','补给');
    inspect();assert.match(label('PanelBody'),/还差1格/);
    f.choose('稍后再取');assert.equal(items().length,7);
    inspect();f.choose('整理背包');keys('KEY_X');
    assert.equal(boot.panel.options[0].label,'整理背包');
    f.choose('整理背包');f.choose('参丸 ×7');f.choose('使用');keys('KEY_X');
    assert.equal(boot.panel.options[0].label,'取出补给');
    assert.equal(items().length,6);assert.ok(!state().flags[id]);
    const button=node('FieldRow0');boot.effects.played.length=0;
    button.emit('end');button.emit('end');
    assert.deepEqual(boot.effects.played,['lid']);
    assert.equal(state().flags[id],true);
    assert.deepEqual(items().slice(-2).map(i=>i.templateId),['item.scrap','item.heal']);
    assert.equal(items().length,8);close();
    inspect();assert.equal(items().length,8);
    assert.equal(boot.effects.played.filter(s=>s==='lid').length,1);
    seed.map.mapId='r01_factory';
    hero.position={mapId:seed.map.mapId,x:23,y:16,facing:'south'};
    bag.inventory.items=fill('item.repair',8);
    await boot.launchApplication(()=>boot.createApplication(seed),'','柜台');
    inspect();assert.deepEqual(boot.panel.options.map(o=>o.label),['稍后再取']);
    assert.match(label('PanelBody'),/战车旁/);assert.ok(!state().flags.R01_CABINET);
    f.choose('稍后再取');
    tank.position={...hero.position};
    await boot.launchApplication(()=>boot.createApplication(seed),'','柜台');
    inspect();assert.equal(boot.panel.options[0].label,'整理车载道具');
});

test('full buried finds resume at the exact tile from the menu, the probe or E without playing a lid sound',async t=>{
    const f=await bootstrapFixture(),{boot,cc,assets,context}=f;
    t.after(()=>boot.onDestroy());
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const {maps}=assets.content;
    assets.sounds={confirm:'confirm',chest:'lid',item:'pickup'};
    await f.start(true);
    const {keys,label,node}=fieldControls(f),panel=boot.panel;
    const close=()=>{for(let i=0;i<12 && panel.interactionActive;i++)keys('KEY_Z');};
    const state=()=>context.application.snapshot;
    const bag=()=>state().ecs.entities.find(e=>e.components.inventory).components.inventory.items;
    for(const [mapId,id,tool,amount,reason,found] of [
        ['r02_tideworks','cache.r02.buried','item.r01.salvage_probe',6,'可回收废料 ×2','item.scrap'],
        ['r02_tideworks','cache.freight.c7','item.r01.salvage_probe',7,'笔记','item.fc.c7'],
        ['r05_spillway','cache.freight.b8','item.fc.b7',7,'象牙','item.fc.b8'],
    ]){
        const seed=structuredClone(new GameWorld(maps).snapshot()),[hero,tank,items]=seed.ecs.entities.map(e=>e.components);
        const site=maps[mapId].objects.find(o=>o.id===id);
        seed.map.mapId=mapId;
        Object.assign(seed.flags,{R01_HOME:true,R01_SURFACE:true,R01_POWER:true,R01_FIRST_TANK:true,R01_H07_BATTLE:true,R01_EVIDENCE:true});
        hero.position={mapId,x:site.x,y:site.y,facing:found==='item.fc.c7'?'west':'south'};
        hero.actor.hp=22;
        tank.position={mapId:'r01_factory',x:20,y:9,facing:'north'};
        items.inventory.items=[...Array.from({length:amount},(_,i)=>({templateId:'item.heal',instanceId:'heal.'+i})),
            {templateId:tool,instanceId:'tool'}];
        await boot.launchApplication(()=>boot.createApplication(seed),'','满包调查');
        if(found==='item.fc.c7'){
            keys('KEY_Z');f.choose('道具');f.choose('探测仪');f.choose('调查脚下');
        }else if(found==='item.scrap') keys('KEY_Z','DIGIT_2');
        else keys('KEY_E');
        close();
        assert.equal(panel.options[0].label,'整理背包');
        assert.ok(label('PanelBody').includes(reason));
        assert.ok(!state().flags[id]);
        assert.deepEqual(bag(),items.inventory.items);
        const clearOfPlayer=()=>{
            const {cell,camera}=panel.partyProjection(assets,hero.position),area=boot.viewport.map;
            const top=area.y+area.height/2-(site.y-camera.y)*cell;
            const half=panel.sheet.height*panel.root.scale.y/2;
            assert.ok(panel.root.position.y-half>=top || panel.root.position.y+half<=top-cell,id+' hidden behind sheet');
        };
        for (const [width,height] of [[844,390],[390,844],[1280,720]]) {
            cc.screen.windowSize={width,height};boot.update(.016);clearOfPlayer();
        }
        f.choose('稍后再取');if(panel.active)keys('KEY_X');
        assert.ok(!state().flags[id]);
        keys('KEY_E');
        if (panel.options.some(o=>o.label==='脚下　埋藏物')) f.choose('脚下　埋藏物');
        close();
        assert.ok(!state().flags[id]);
        f.choose('整理背包');f.choose('参丸 ×'+amount);f.choose('使用');keys('KEY_X');
        assert.equal(panel.options[0].label,'挖出物资');
        clearOfPlayer();
        assert.ok(!state().flags[id]);
        boot.effects.played.length=0;
        const button=node('FieldRow0'),seq=state().commandSequence;
        button.emit('end');button.emit('end');
        assert.equal(state().commandSequence,seq+1);
        assert.deepEqual(boot.effects.played,['pickup']);
        assert.equal(state().flags[id],true);
        assert.equal(bag().length,8);
        assert.equal(bag().filter(i=>i.templateId===found).length,8-amount);
        assert.ok(bag().some(i=>i.instanceId==='tool'));
        close();assert.ok(boot.canExplore());
    }
});

test('automatic tactics preview real guns and groups, allow inspection and cancel before the shot',async t=>{
    const {app,p,cc,keys,press,slot,focus,car}=await freightBattleInput(t,{
        sp:190,secondaryGun:'item.fc.67',ammo:5,loadedShells:{'shell.fragment':1}
    });
    const opening=app.snapshot;
    const tick=n=>{for(let i=0;i<n;i++)p.update(.1);};
    keys('DIGIT_6','DIGIT_5');
    assert.equal(p.commandHeading.string,'自动作战');
    assert.equal(focus(),'conserve');
    assert.match(p.caption.string,/下一步.*格林炮.*拾铁巨蚁×2.*不耗弹/);
    keys('ARROW_DOWN','ARROW_DOWN');
    assert.equal(focus(),'standard');
    assert.match(p.caption.string,/45炮.*拆桥行者.*5 → 4/);
    press('North');
    assert.ok(p.intel);
    press('East');
    assert.equal(focus(),'standard');
    press('East');
    assert.equal(focus(),'tactics');
    keys('DIGIT_4');
    assert.equal(focus(),'speed');
    keys('ARROW_DOWN','ARROW_DOWN','ARROW_DOWN');
    assert.match(p.context.string,/火力优先.*特种弹/);
    keys('KEY_X');
    slot('tactics').emit('end');
    for(const [width,height] of [[390,844],[844,390],[1280,720],[320,568]]) {
        cc.screen.windowSize={width,height};p.update(.016);
        const buttons=['conserve','free','standard','back'].map(slot);
        const edge=(node,side)=>node.position.y+side*node.getComponent(cc.UITransform).height/2;
        assert.ok(buttons.every(button=>button.active));
        for(let i=1;i<buttons.length;i++)assert.ok(edge(buttons[i-1],-1)>=edge(buttons[i],1)-.01,width+'×'+height);
    }
    slot('free').emit('end');
    assert.match(p.commandHeading.string,/不耗弹/);
    assert.equal(p.plannedOrder.ids.length,2);
    assert.equal(p.plannedOrder.order.weapon,'secondary');
    tick(6);keys('KEY_X');tick(10);
    assert.equal(p.automatic,false);
    assert.deepEqual(app.snapshot,opening);
    keys('DIGIT_6','DIGIT_5','DIGIT_2');tick(8);
    assert.equal(p.playback.busy,true);
    keys('KEY_X','SPACE');tick(12);
    assert.equal(app.snapshot.commandSequence,opening.commandSequence+1);
    assert.equal(car().ammo,5);
    assert.equal(car().loadedShells['shell.fragment'],1);
});

test('automatic tactics stop on empty main without spending special shells or leaving the vehicle',async t=>{
    const {app,p,keys,focus,slot,car}=await freightBattleInput(t,{
        sp:190,ammo:1,special:null,secondaryGun:null,loadedShells:{'shell.bore':2}
    });
    const tick=n=>{for(let i=0;i<n;i++)p.update(.1);};
    const opening=app.snapshot.commandSequence;
    keys('DIGIT_6','DIGIT_5','DIGIT_2');
    assert.equal(p.automatic,false);
    assert.match(p.context.string,/副炮未装/);
    assert.equal(app.snapshot.commandSequence,opening);
    keys('DIGIT_1');
    assert.match(p.caption.string,/45炮.*1 → 0/);
    tick(8);keys('SPACE');tick(15);
    assert.equal(p.automatic,false);
    assert.equal(p.autoButton.active,false);
    assert.match(p.context.string,/自动已停.*副炮未装.*主炮无弹/);
    assert.equal(car().ammo,0);
    assert.equal(actor(app).driver.mode,'drive');
    keys('DIGIT_6','DIGIT_5');
    assert.equal(focus(),'back');
    assert.match(p.context.string,/副炮未装.*主炮无弹/);
    slot('standard').emit('end');
    assert.equal(p.plannedOrder.order.shellId,'shell.bore');
    keys('KEY_X');tick(10);
    assert.equal(app.snapshot.commandSequence,opening+1);
    assert.equal(car().loadedShells['shell.bore'],2);
});

test('field workshop repairs a gun, unlocks a broken engine and preserves the selected toolbox through a reload',async t=>{
    const {f,boot,get,tech,guard}=await crewTravelFixture(t);
    const {keys,label,press,node}=fieldControls(f),{cc}=f;
    const s=structuredClone(f.context.application.snapshot);
    const tank=get(s,contracts.TANK).vehicle;
    tank.partDamage={engine:'broken',mainGun:'damaged'};
    tank.ammo=9;tank.sp=7;
    get(s,tech).actor.proficiency.repair=100;
    const bag=state=>get(state,contracts.INVENTORY).inventory.items;
    bag(s).push({instanceId:'test.wood',templateId:'item.r01.repair_kit'},
        {instanceId:'test.tools',templateId:'item.fc.b0',ownerId:guard});
    await boot.launchApplication(()=>boot.createApplication(s),'','维修检查');
    const app=f.context.application,before=app.snapshot;
    const focus=()=>boot.panel.options[boot.panel.focus]?.label;
    keys('KEY_Z','DIGIT_5');assert.equal(focus(),'野外维修');
    press('South');
    assert.equal(focus(),'归途　发动机');
    assert.match(label('CounterDetail'),/大破.*\n.*维修等级 8.*当前 7/);
    assert.match(label('PanelBody'),/温缆.*7\n乔临.*修理箱/);
    keys('KEY_Z');assert.deepEqual(app.snapshot,before);
    press('down');
    assert.match(label('CounterDetail'),/45炮.*破损 → 正常\n.*余弹 9 发\n维修等级 7 → 8/);
    press('South','East');
    assert.equal(focus(),'归途　主炮');
    assert.deepEqual(app.snapshot,before);
    for(const [width,height] of [[390,844],[844,390],[320,568],[1280,720]]){
        cc.screen.windowSize={width,height};boot.update(.016);
        assert.equal(focus(),'归途　主炮');
        const body=node('PanelBody'),detail=node('CounterDetail');
        const edge=(n,d)=>n.position.y+d*n.getComponent(cc.UITransform).height/2;
        assert.ok(edge(body,-1)>=edge(detail,1)-.01,width+'×'+height);
    }
    node('FieldRow1').emit('end');
    const confirm=node('FieldRow0');confirm.emit('end');confirm.emit('end');
    assert.equal(app.snapshot.commandSequence,before.commandSequence+1);
    assert.equal(label('CounterSpeaker'),'维修完成');
    assert.match(label('PanelBody'),/归途的主炮.*修理箱保留.*维修等级 7→8/);
    assert.equal(label('CounterDetail'),'');
    assert.equal(focus(),'归途　发动机');
    keys('KEY_Z');
    assert.match(label('CounterDetail'),/大破 → 破损\n修后可行驶\n维修熟练度 \+12/);
    keys('KEY_Z');
    assert.deepEqual(get(app.snapshot,contracts.TANK).vehicle.partDamage,{engine:'damaged'});
    assert.equal(get(app.snapshot,tech).actor.proficiency.repair,124);
    keys('KEY_X','KEY_X','KEY_X');
    assert.equal(boot.panel.active,false);
    const slot=boot.writeArchive(app);
    await boot.launchApplication(()=>boot.readArchive(slot),'','维修后读档');
    const next=f.context.application;
    assert.notEqual(next,app);
    keys('KEY_I','KEY_Z');
    assert.equal(label('PanelTitle'),'野外维修');
    assert.match(label('CounterDetail'),/破损 → 正常/);
    keys('KEY_Z','KEY_Z');
    assert.equal(focus(),'返回整备');
    assert.equal(get(next.snapshot,tech).actor.proficiency.repair,136);
    assert.equal(get(next.snapshot,tech).actor.level,get(before,tech).actor.level);
    assert.deepEqual(bag(next.snapshot),bag(before));
    const repaired=get(next.snapshot,contracts.TANK).vehicle;
    assert.deepEqual([repaired.sp,repaired.ammo,repaired.partDamage],[7,9,{}]);
    keys('KEY_X');
    assert.equal(label('PanelTitle'),'队伍整备');
    assert.ok(!boot.panel.options.some(o=>o.label==='野外维修'));
});

test('field workshop shows the last board cost and lets the player inspect the remaining disabled row',async t=>{
    const {f,boot,get,tech}=await crewTravelFixture(t);
    const s=structuredClone(f.context.application.snapshot);
    get(s,contracts.TANK).vehicle.partDamage={engine:'broken',mainGun:'damaged'};
    get(s,tech).actor.proficiency.repair=100;
    get(s,contracts.INVENTORY).inventory.items.push({instanceId:'last.board',templateId:'item.r01.repair_kit'});
    await boot.launchApplication(()=>boot.createApplication(s),'','最后的花板');
    const app=f.context.application,seq=app.snapshot.commandSequence,{keys,label}=fieldControls(f);
    keys('KEY_I','KEY_Z','ARROW_DOWN','KEY_Z');
    assert.match(label('CounterDetail'),/花板 1 → 0.*维修等级 7 → 8/);
    keys('KEY_X');assert.equal(app.snapshot.commandSequence,seq);
    keys('KEY_Z','KEY_Z');
    assert.match(label('PanelBody'),/消耗一块花板/);
    assert.equal(label('CounterSpeaker'),'维修完成');
    keys('KEY_Z');
    assert.match(label('CounterDetail'),/工具店.*花板或修理箱/);
    assert.equal(get(app.snapshot,contracts.TANK).vehicle.partDamage.engine,'broken');
    assert.equal(app.snapshot.commandSequence,seq+1);
});

async function fatherFleet(t) {
    const fleet=await garageFleet(t);
    const {ready,get,GARAGE_SECOND}=fleet;
    const mapId=ready.map.mapId='r01_town_room_father';
    get(ready,contracts.HERO).position={mapId,x:7,y:5,facing:'north'};
    const car=get(ready,GARAGE_SECOND);
    car.position={mapId:'r01_world',x:31,y:37,facing:'south'};
    Object.assign(car.vehicle,{sp:7,ammo:9,wear:40,storedMounts:{mainGun:'ranger.old'},
        partDamage:{engine:'broken',mainGun:'damaged'}});
    return fleet;
}

test('father recovers the stranded second car to a free berth, then repairs it separately without changing the crew or stores',async t=>{
    const {f,boot,cc,ready,get,GARAGE_SECOND,GARAGE_RENTAL}=await fatherFleet(t);
    const {keys,label,press,node}=fieldControls(f),sounds=[];
    await boot.launchApplication(()=>boot.createApplication(ready),'','父亲修理铺');
    boot.playEffect=cue=>sounds.push(cue);
    const app=f.context.application,focus=()=>boot.panel.options[boot.panel.focus].label;
    keys('KEY_E');
    for(let i=0;boot.panel.dialogueActive && i<8;i++)keys('KEY_Z');
    f.choose('维修与拖车');
    const initial=app.snapshot,read=id=>get(app.snapshot,id);
    assert.equal(boot.panel.options.length,3);
    press('down');
    assert.equal(focus(),'巡路车　镇外　无法行驶');
    assert.match(label('CounterDetail'),/锈河地区 \(31,37\).*\n先拖回，再维修.*SP 7.*9 发/);
    keys('KEY_Z');
    assert.equal(boot.panel.options[0].enabled,false);
    assert.equal(focus(),'拖车回修理铺 0G');
    keys('KEY_Z');
    assert.match(label('PanelBody'),/巡路车 → 锈河镇 \(15,23\)。维修另办/);
    cc.screen.windowSize={width:640,height:360};boot.update(.016);
    press('East','East');
    assert.equal(focus(),'巡路车　镇外　无法行驶');
    assert.deepEqual(app.snapshot,initial);
    keys('KEY_Z','KEY_Z');
    assert.equal(focus(),'确认拖车');
    node('FieldRow0').emit('end');
    assert.equal(sounds.at(-1),'board');
    assert.match(label('PanelBody'),/巡路车已拖到锈河镇 \(15,23\)。还需维修/);
    assert.equal(focus(),'维修受损战车部件 0G');
    assert.equal(boot.panel.options[1].enabled,false);
    assert.match(label('CounterDetail'),/发动机大破、主炮大破、磨损 40/);
    const parked={...f.assets.content.maps.r01_town.spawns.garage,mapId:'r01_town',x:15,y:23};
    assert.deepEqual(read(GARAGE_SECOND).position,parked);
    assert.deepEqual(read(GARAGE_SECOND).vehicle,get(initial,GARAGE_SECOND).vehicle);
    keys('KEY_Z','KEY_X');
    assert.equal(app.snapshot.commandSequence,initial.commandSequence+1);
    keys('KEY_Z');assert.equal(focus(),'确认维修');
    keys('KEY_Z');assert.equal(sounds.at(-1),'heal');
    assert.match(label('PanelBody'),/巡路车已修好/);
    assert.equal(app.snapshot.commandSequence,initial.commandSequence+2);
    assert.ok(boot.panel.options.every(o=>o.enabled===false));
    keys('KEY_X');assert.equal(focus(),'巡路车　在镇　完好');
    assert.match(label('CounterDetail'),/锈河镇 \(15,23\).*\n.*SP 7.*9 发/);
    keys('KEY_X','KEY_X');
    const expected=structuredClone(get(initial,GARAGE_SECOND));
    expected.position=parked;delete expected.vehicle.wear;expected.vehicle.partDamage={};
    assert.deepEqual(read(GARAGE_SECOND),expected);
    for(const id of [contracts.HERO,contracts.TANK,contracts.INVENTORY,GARAGE_RENTAL])
        assert.deepEqual(read(id),get(initial,id));
    const archive=boot.writeArchive(app);
    await boot.launchApplication(()=>boot.readArchive(archive),'','拖回后读档');
    assert.notEqual(f.context.application,app);
    assert.deepEqual(get(f.context.application.snapshot,GARAGE_SECOND),expected);
});

test('father rejects remote repairs, missing cars and repeat towing, and other shops cannot service a remote car',async t=>{
    const {f,ready,get,GARAGE_SECOND,GARAGE_RENTAL}=await fatherFleet(t);
    const {GameWorld}=require('../.logic-build/simulation/GameWorld');
    const {availableBerth,garageBay}=require('../.logic-build/simulation/systems/VehicleSystem');
    const {maps}=f.assets.content,town=maps.r01_town;
    const tow={type:'Shop',objectId:'facility.r01.father',offerId:'tow',recipientId:GARAGE_SECOND};
    const denied=(world,cmd,reason)=>{
        const before=world.snapshot(),result=world.dispatch(before.commandSequence+1,cmd);
        assert.equal(result.ok,false);assert.match(result.error,reason);
        assert.deepEqual(world.snapshot(),before);
    };
    const world=GameWorld.restore(maps,ready);
    denied(world,{...tow,offerId:'repair'},/先拖回/);
    denied(world,{...tow,recipientId:contracts.HERO},/办理对象|队员/);
    denied(world,{...tow,recipientId:'vehicle.unknown'},/办理对象/);
    denied(world,{...tow,recipientId:contracts.TANK},/车位上/);
    const result=world.dispatch(ready.commandSequence+1,tow);
    assert.ok(result.ok,result.error);
    denied(world,tow,/车位上/);
    const next=structuredClone(world.snapshot());
    get(next,contracts.TANK).position={...get(ready,GARAGE_RENTAL).position,x:20};
    denied(GameWorld.restore(maps,next),tow,/车位上/);
    const shop=maps.r01_town_room_vehicle,counter=shop.objects.find(o=>o.id==='facility.r01.vehicle');
    ready.map.mapId=shop.id;
    get(ready,contracts.HERO).position={x:counter.resident.x-1,y:counter.resident.y,mapId:shop.id,facing:'east'};
    denied(GameWorld.restore(maps,ready),{...tow,objectId:counter.id,offerId:'repair'},/未停在本镇/);
    const bay=garageBay(town);
    assert.deepEqual(bay.map(p=>[p.x,p.y]),[[14,23],[15,23],[14,24],[15,24]]);
    for(let i=0;i<4;i++)assert.deepEqual(availableBerth(town,town.spawns.garage,ready.flags,bay.slice(0,i)),bay[i]);
    const overflow=availableBerth(town,town.spawns.garage,ready.flags,bay);
    assert.ok(overflow && !bay.some(p=>p.x===overflow.x && p.y===overflow.y));
    const full=Array.from({length:town.width*town.height},(_,i)=>({x:i%town.width,y:Math.floor(i/town.width)}));
    assert.equal(availableBerth(town,town.spawns.garage,ready.flags,full),undefined);
});

test('battle nodes reset paint when a vehicle layer gives way to a monster tint or a hit flash',()=>{
    const {cc}=engine(),{presenter,assets}=battleViewFixture(cc);
    presenter.assets=assets;
    const parent=new cc.Node('Subjects'),pool=[];
    const draw=(props)=>{
        presenter.drawSprites(parent,pool,[{x:0,y:0,w:100,h:80,frame:{x:0,y:0,w:100,h:80},alpha:.5,...props}]);
        return pool[0].getComponent(cc.Sprite);
    };
    const car=draw({texture:'tank-battle-atlas',paint:'#8cdeff'});
    assert.equal(car.grayscale,true);assert.deepEqual(car.color.values,[140,222,255,128]);
    const enemy=draw({texture:'monsters-atlas',tint:'#ff8757'});
    assert.equal(car,enemy);assert.equal(enemy.grayscale,false);assert.deepEqual(enemy.color.values,[255,135,87,128]);
    draw({texture:'tank-battle-atlas',paint:'#ffc76a'});
    const hit=draw({texture:'battle-effects'});
    assert.equal(hit.grayscale,false);assert.deepEqual(hit.color.values,[255,255,255,128]);
});

async function freightBattleFixture(t,cargo=[]) {
    const {f,boot,get,GARAGE_SECOND,GARAGE_RENTAL,tech,guard,maps}=await crewTravelFixture(t);
    const {cc}=f,{presenter:p,assets}=battleViewFixture(cc);
    delete assets.content;
    Object.assign(f.assets,assets);
    const save=structuredClone(f.context.application.save()), mapId='r06_freight';
    save.flags['bounty.r06.span_walker.seen']=true;
    Object.assign(save.map,{mapId,safeDistance:0,encounterDistance:maps[mapId].encounterRules.maxSteps});
    save.random.encounter=1;
    Object.assign(get(save,GARAGE_SECOND).vehicle,{mainGun:'item.r01.long_cannon',ammo:32,maxSp:455,storedMounts:{mainGun:'ranger.gun'}});
    for(const [id,vehicleId,x,y] of [[contracts.HERO,contracts.TANK,25,14],[tech,GARAGE_SECOND,24,14],[guard,GARAGE_RENTAL,24,15]]){
        Object.assign(get(save,id).driver,{mode:'drive',vehicleId});
        for(const who of [id,vehicleId])get(save,who).position={mapId,x,y,facing:'east'};
    }
    get(save,contracts.INVENTORY).inventory.items.push(...cargo.map(([templateId,fromRental],index)=>({
        instanceId:'freight.kit.'+index,templateId,...(fromRental?{ownerId:GARAGE_RENTAL}:{}),
    })));
    boot.battleView=p;
    t.after(()=>p.onDestroy());
    await boot.launchApplication(()=>boot.createApplication(save),'','战斗换驾');
    const app=f.context.application,{keys}=fieldControls(f);
    const result=app.send({type:'Move',direction:'east'});
    assert.ok(result.ok,result.error);
    keys('SPACE');
    return {cc,p,app,get,GARAGE_SECOND,GARAGE_RENTAL,tech,guard,keys};
}

test('Creator battle exchange lists both drivers, restores the pair and keeps weapon stats over a long report',async t=>{
    const {cc,p,app,get,GARAGE_SECOND,GARAGE_RENTAL,tech,guard,keys}=await freightBattleFixture(t);
    keys('ARROW_UP','ARROW_RIGHT','KEY_Z','KEY_Z','ARROW_DOWN');
    const focus=()=>p.entries[p.menuCursor];
    assert.equal(focus().id,'swap:'+tech);
    for(const [width,height] of [[390,844],[844,390]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.match(p.context.string,/灰雀→巡路车.*主炮 88→132\n温缆→归途.*123→82/);
        assert.match(p.context.string,/双方各耗 1 回合/);
    }
    const before=app.snapshot;
    keys('KEY_Z');
    assert.equal(app.snapshot.battle.activeMemberId,guard);
    assert.match(p.status.string,/换驾→巡路车.*换驾→归途/s);
    keys('KEY_X');
    assert.deepEqual(app.snapshot.ecs,before.ecs);
    assert.equal(focus().id,'auxiliary');
    keys('KEY_Z','KEY_Z');
    assert.equal(focus().id,'swap:'+tech);
    keys('KEY_Z','KEY_Z','KEY_Z','SPACE');
    assert.equal(app.snapshot.battle.round,1);
    assert.equal(get(app.snapshot,contracts.HERO).driver.vehicleId,GARAGE_SECOND);
    assert.equal(get(app.snapshot,GARAGE_RENTAL).vehicle.ammo,4);
    p.log.updateRenderData=()=>p.log.node.getComponent(cc.UITransform).setContentSize(p.readoutWidth,p.log.lineHeight*12);
    for(const [width,height] of [[390,844],[844,390]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.ok(p.logScrollRange>0);
        assert.match(p.caption.string,/55炮.*余弹 32 发.*攻击 132.*战报/);
        assert.match(p.caption.string,width<height?/滑动战报/:/PgUp\/PgDn/);
    }
});

test('Creator convoy aid names the chosen tank before undo, shows its incoming driver and consumes only the sender’s cargo',async t=>{
    const {cc,p,app,get,GARAGE_SECOND,tech,guard,keys}=await freightBattleFixture(t,[['item.repair',false],['item.repair',true]]);
    const focused=()=>p.entries[p.menuCursor];
    const before=app.snapshot;
    keys('ARROW_UP','KEY_Z');
    assert.match(p.context.string,/可用于 3 辆战车/);
    keys('KEY_Z','ARROW_DOWN','KEY_Z');
    assert.match(p.status.string,/PAG40→巡路车/);
    keys('ARROW_UP');assert.match(p.caption.string,/撤回预览.*PAG40 → 巡路车/);
    keys('KEY_X','KEY_Z','KEY_Z');
    assert.equal(focused().id,'ally:'+tech);
    assert.deepEqual(app.snapshot.ecs,before.ecs);
    const click=id=>{
        const index=p.entries.findIndex(row=>row.id===id);
        assert.ok(index>=0,id);p.controls[index].emit('end');
    };
    keys('KEY_X','KEY_X');click('auxiliary');click('boarding');click('swap:'+tech);
    assert.equal(app.snapshot.battle.activeMemberId,guard);
    click('items');click('repair');
    for (const [width,height] of [[844,390],[390,844]]){
        cc.screen.windowSize={width,height};p.update(0);
        assert.equal(focused().id,'ally:'+contracts.HERO);
        assert.match(p.context.string,/SP 20 → 60.*\n换驾后由温缆驾驶/);
        assert.match(p.entries[1].label,/巡路车.*温缆/);
        assert.match(p.entries[1].detail,/65 → 105.*\n换驾后由灰雀驾驶/);
        assert.doesNotMatch(p.entries[2].detail,/换驾/);
    }
    const touch={getID:()=>7};
    p.targets[1].emit('start',touch);p.targets[1].emit('end',touch);p.targets[1].emit('end',touch);
    keys('SPACE');
    const after=app.snapshot;
    assert.equal(after.battle.round,1);
    assert.equal(get(after,contracts.HERO).driver.vehicleId,GARAGE_SECOND);
    assert.match(after.battle.log.join('\n'),/乔临为巡路车使用PAG40/);
    assert.deepEqual(get(after,contracts.INVENTORY).inventory.items.map(i=>i.instanceId).filter(i=>i.startsWith('freight.kit.')),['freight.kit.0']);
});

test('Creator falls winch previews the detour, cancels, then hitches and releases the disabled vehicle',async t=>{
    const {f,boot,cc,ready,get,GARAGE_SECOND}=await garageFleet(t);
    const {keys,label}=fieldControls(f);
    const {damageVehiclePart}=require('../.logic-build/simulation/systems/VehicleSystem');
    const s=structuredClone(ready);
    s.map.mapId='r06_freight';s.map.safeDistance=12;
    const pose=(x,y)=>({x,y,facing:'west',mapId:s.map.mapId});
    get(s,contracts.HERO).position=pose(8,12);
    get(s,contracts.TANK).position=pose(8,12);
    get(s,contracts.HERO).driver.mode='drive';
    const target=get(s,GARAGE_SECOND);target.position=pose(15,12);
    damageVehiclePart(target.vehicle,'engine');damageVehiclePart(target.vehicle,'engine');
    get(s,contracts.INVENTORY).inventory.items.push({templateId:'item.falls.line',instanceId:'test.winch'});
    await boot.launchApplication(()=>boot.createApplication(s),'','救援索');
    const app=f.context.application,before=app.snapshot;
    const sounds=[];boot.playEffect=cue=>sounds.push(cue);
    keys('KEY_Z','DIGIT_6');f.choose('双程救援索 ×1');
    assert.match(boot.panel.options[0].detail,/沿车道 9 格/);
    f.choose('巡路车');
    for(const [width,height] of [[390,844],[844,390]]){
        cc.screen.windowSize={width,height};boot.update(0);
        assert.match(label('PanelBody'),/沿车道 9 格.*\n保留车损与弹药/);
    }
    keys('KEY_X');assert.deepEqual(app.snapshot,before);
    assert.equal(boot.panel.options[boot.panel.focus].label,'巡路车');
    assert.ok(!sounds.includes('board'));
    f.choose('巡路车');f.choose('确认挂接');
    assert.equal(get(app.snapshot,contracts.HERO).driver.towedVehicleId,GARAGE_SECOND);
    assert.equal(sounds.filter(s=>s==='board').length,1);
    assert.deepEqual(get(app.snapshot,GARAGE_SECOND).vehicle,get(before,GARAGE_SECOND).vehicle);
    assert.deepEqual(get(app.snapshot,contracts.INVENTORY),get(before,contracts.INVENTORY));
    keys('KEY_X','KEY_X','KEY_Z','DIGIT_5');f.choose('车队与旅途');f.choose('解除拖行');
    assert.equal(get(app.snapshot,contracts.HERO).driver.towedVehicleId,undefined);
    assert.equal(app.snapshot.commandSequence,before.commandSequence+2);
});

test('Creator shortwave lock identifies the vehicle on rotation and gives a cancellable automatic defense preview',async t=>{
    const {cc}=engine(),{presenter:p,assets}=battleViewFixture(cc);
    const {maps}=assets.content=require('../assets/resources/gameplay/v1/region01.json');
    const save=freightBattleSave(maps),mapId='r14_core';
    const part=key=>save.ecs.entities.find(e=>e.components.identity?.persistentId===key).components;
    save.map.mapId=mapId;save.map.encounterDistance=0;
    for(const key of [contracts.HERO,contracts.TANK])part(key).position={mapId,x:20,y:10,facing:'north'};
    part(contracts.INVENTORY).inventory.items.push({templateId:'item.tower.tuner',instanceId:'test.tuner'});
    const port={async prepare(){return {instanceId:'hub',async activate(){},dispose(){}};}};
    const app=new GameApplication(maps,port,1,save);
    t.after(()=>{p.onDestroy();app.dispose();});
    assert.ok(await app.start());p.bind(app,assets);
    const slot=id=>p.controls[p.entries.findIndex(e=>e.id===id)];
    const begin=app.send({type:'Interact',objectId:'enemy.r14.dispatcher'});
    assert.ok(begin.ok,begin.error);
    p.keyboard('skip');
    assert.ok(app.send({type:'BattleAction',battleId:app.snapshot.battle.id,action:{type:'Defend'}}).ok);
    p.keyboard('skip');
    const before=app.snapshot;
    for(const [width,height] of [[390,844],[844,390]]){
        cc.screen.windowSize={width,height};p.update(.016);
        assert.equal(p.threat.node.active,true);
        assert.match(p.threat.string,/短波.*车道锁.*归途.*辅助→防御/);
        assert.match(p.caption.string,/开炮会被拦截/);
    }
    const open=()=>{slot('auxiliary').emit('end');slot('tactics').emit('end');slot('standard').emit('end');};
    open();assert.equal(p.plannedOrder.order.type,'Defend');
    assert.match(p.caption.string,/短波预警/);
    p.keyboard('cancel');assert.equal(p.automatic,false);
    assert.deepEqual(app.snapshot,before);
    open();
    for(let i=0;i<13 && app.snapshot.battle.round===1;i++)p.update(.1);
    assert.equal(app.snapshot.battle.round,2);
    assert.match(app.snapshot.battle.log.join(),/挡住了车道锁扣/);
    assert.equal(p.threat.node.active,false);
});
