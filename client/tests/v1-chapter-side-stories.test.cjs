const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterStoryOptions, chapterSideStories } = require('../.logic-build/simulation/systems/ChapterSideStories');
const { southRoadObjective } = require('../.logic-build/simulation/systems/ChapterSystem');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { findRoute } = require('../.logic-build/application/Navigation');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');

const heroId = 'actor.protagonist', tankId = 'vehicle.first';
const father = 'facility.r01.father', recycler = 'story.r01.townsperson', bar = 'facility.r01.bar';
const guild = 'facility.r01.guild', wen = 'npc.r02.mechanic.wen_lan', qiao = 'npc.r03.fighter.qiao_lin';
const pump = 'site.r02.pump', rescue = 'site.r03.rescue', aid = 'aid.r02.pump';
const component = (s,id) => s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const dispatch = (world,command) => world.dispatch(world.snapshot().commandSequence+1,command);
const doAction = (world,objectId,action) => dispatch(world,{type:'Interact',objectId,action});
function accepted(result) { assert.ok(result.ok,result.error); return result; }
function nearObject(map,id) {
    const o = map.objects.find(row=>row.id===id);
    for (const [dx,dy] of [[0,1],[0,-1],[-1,0],[1,0],[0,0]]) {
        const p = {x:o.x+dx,y:o.y+dy,mapId:map.id,facing:'north'};
        if (passable(map,p,'walk') && !portalAt(map,p)) return p;
    }
    assert.fail('No walkable interaction position for '+id);
}
function setAt(world,mapId,id,initialFlags={},bringTank=false) {
    const s=structuredClone(world.snapshot()), map=maps[mapId], position=nearObject(map,id);
    Object.assign(s.flags,{R01_HOME:true,R01_FATHER_NEWS:true,R01_FIRST_TANK:true,R01_SURFACE:true,...initialFlags});
    s.map.mapId=mapId;
    component(s,heroId).position=position;
    component(s,heroId).driver.mode='walk';
    for(const entity of s.ecs.entities) if(entity.components.partyMember) entity.components.position={...position};
    if (bringTank) component(s,tankId).position={...position};
    return GameWorld.restore(maps,s);
}
function initial(){return new GameWorld(maps,1234);}
function follow(world,goal) {
    const s=world.snapshot(),map=maps[s.map.mapId],hero=component(s,heroId);
    for(const direction of findRoute(map,hero.position,goal,hero.driver.mode,s.flags))
        accepted(dispatch(world,{type:'Move',direction}));
}
function transition(world) {
    assert.ok(world.snapshot().pending);
    accepted(dispatch(world,{type:'CommitTransition',transitionId:world.snapshot().pending.id}));
}
const restore=world=>GameWorld.restore(maps,world.snapshot());

test('the old notebook starts a drive around Rust River and only a real visit to the south gate completes it',()=>{
    const home='r01_town_room_father', town='r01_town';
    let world=setAt(initial(),home,father,{R01_NOTEBOOK:true},true);
    const named=structuredClone(world.snapshot());
    component(named,tankId).vehicle.name='铁豆';
    world=GameWorld.restore(maps,named);
    const s=world.snapshot(), options=chapterStoryOptions(s,home,father,'walk');
    assert.doesNotMatch(JSON.stringify(chapterSideStories(s)),/归途/);
    assert.ok(options.some(row=>row.action==='familyTest'&&row.enabled));
    assert.equal(doAction(world,father,'familyReport').ok,false);
    const invitation=doAction(world,father,'familyTest');
    accepted(invitation);
    assert.doesNotMatch(JSON.stringify(invitation.events),/归途/);
    assert.match(JSON.stringify(invitation.events),/第一辆战车/);
    assert.doesNotMatch(JSON.stringify(chapterStoryOptions(world.snapshot(),home,father,'walk')),/归途/);
    assert.equal(doAction(world,father,'familyTest').ok,false);
    world=restore(world);
    // The initial vehicle is parked beside the protagonist in the workshop.
    accepted(dispatch(world,{type:'ChangeTravelMode',mode:'drive'}));
    follow(world,p=>portalAt(maps[home],p)?.targetMapId===town);
    transition(world);
    follow(world,p=>p.x===20&&p.y===26);
    assert.equal(world.snapshot().flags.R01_FAMILY_TEST_DRIVEN,true);
    follow(world,p=>portalAt(maps[town],p)?.targetMapId===home);
    transition(world);
    accepted(dispatch(world,{type:'ChangeTravelMode',mode:'walk'}));
    accepted(doAction(world,father,'familyReport'));
    assert.equal(world.snapshot().flags.R01_FAMILY_TEST_DONE,true);
    assert.ok(chapterSideStories(world.snapshot()).some(row=>row.title==='让爹也试试'&&row.complete));
    assert.equal(doAction(world,father,'familyReport').ok,false);
    assert.deepEqual(restore(world).snapshot(),world.snapshot());
});

test('search and laboratory clues require the corresponding speakers, then persist on a home report',()=>{
    const home='r01_town_room_father';
    let world=setAt(initial(),home,father,{R01_EVIDENCE:true,R01_RECORD:true});
    assert.equal(doAction(world,father,'searchReview').ok,false);
    assert.equal(doAction(world,father,'experimentGuild').ok,false);
    world=setAt(world,'r01_world',recycler);
    accepted(doAction(world,recycler,'searchRecycler'));
    world=setAt(world,'r01_town_room_home-2',bar);
    accepted(doAction(world,bar,'searchBar'));
    world=setAt(world,'r01_town_room_guild',guild);
    accepted(doAction(world,guild,'experimentGuild'));
    world=setAt(world,home,father);
    accepted(doAction(world,father,'searchReview'));
    assert.equal(doAction(world,father,'experimentReview').ok,false);
    world=setAt(world,'r01_pine_room_vehicle',wen,{TIDEWORKS_PUMP_CLEAR:true});
    accepted(dispatch(world,{type:'Party',action:'recruit',objectId:wen}));
    world=setAt(world,'r01_dune_room_inn',qiao);
    accepted(dispatch(world,{type:'Party',action:'recruit',objectId:qiao}));
    world=setAt(world,home,father);
    accepted(doAction(world,father,'experimentReview'));
    assert.equal(world.snapshot().flags.R01_EXPERIMENT_WEN,true);
    assert.equal(world.snapshot().flags.R01_EXPERIMENT_QIAO,true);
    const finished=chapterSideStories(world.snapshot()).filter(row=>row.complete);
    assert.ok(finished.some(row=>row.title==='失踪的那几天'));
    assert.ok(finished.some(row=>row.title==='没有名字的实验体'));
    assert.deepEqual(restore(world).snapshot(),world.snapshot());
});

test('full bags keep the pump seal but leave consumables for later, including after a reload',()=>{
    const reeds='cache.r02.reeds', station='r02_tideworks';
    const save=structuredClone(setAt(initial(),station,reeds,{TIDEWORKS_PUMP_CLEAR:true}).snapshot());
    const bag=component(save,'inventory.party').inventory;
    bag.items=Array.from({length:8},(_,i)=>({templateId:'item.heal',instanceId:'full.'+i}));
    const almost=structuredClone(save);
    component(almost,'inventory.party').inventory.items.pop();
    const seven=accepted(doAction(GameWorld.restore(maps,almost),reeds));
    const summary=seven.events.find(e=>e.data.id===reeds).data.text;
    assert.match(summary,/密封圈.*腾出1格/);assert.doesNotMatch(summary,/已满/);
    assert.equal(seven.snapshot.flags.R02_PUMP_SEAL,true);
    assert.equal(component(seven.snapshot,'inventory.party').inventory.items.length,7);
    let world=GameWorld.restore(maps,save);
    const result=accepted(doAction(world,reeds));
    assert.match(result.events.find(e=>e.data.id===reeds).data.text,/密封圈.*背包已满.*腾出2格/);
    assert.equal(world.snapshot().flags.R02_PUMP_SEAL,true);
    assert.ok(!world.snapshot().flags[reeds]);
    world=setAt(restore(world),station,pump);
    accepted(doAction(world,pump,'repairPump'));
    const free=structuredClone(setAt(world,station,reeds).snapshot());
    component(free,'inventory.party').inventory.items.splice(0,2);
    world=GameWorld.restore(maps,free);
    accepted(doAction(world,reeds));
    assert.equal(world.snapshot().flags[reeds],true);
    const items=component(world.snapshot(),'inventory.party').inventory.items;
    accepted(doAction(world,reeds));
    assert.equal(items.length,8);
    assert.deepEqual(component(world.snapshot(),'inventory.party').inventory.items,items);
});

test('the pump requires the recovered spare and casualties must be escorted before the bell can be hung',()=>{
    let world=setAt(initial(),'r02_tideworks',pump);
    assert.equal(doAction(world,pump,'repairPump').ok,false);
    world=setAt(world,'r02_tideworks',pump,{TIDEWORKS_PUMP_CLEAR:true});
    assert.equal(doAction(world,pump,'repairPump').ok,false);
    world=setAt(world,'r02_tideworks','cache.r02.reeds');
    accepted(doAction(world,'cache.r02.reeds'));
    assert.equal(world.snapshot().flags['cache.r02.reeds'],true);
    world=setAt(world,'r02_tideworks',pump);
    accepted(doAction(world,pump,'repairPump'));
    assert.equal(doAction(world,pump,'repairPump').ok,false);
    world=setAt(world,'r01_pine_room_vehicle',wen);
    accepted(dispatch(world,{type:'Party',action:'recruit',objectId:wen}));
    world=setAt(world,'r01_dune_room_inn',qiao);
    accepted(dispatch(world,{type:'Party',action:'recruit',objectId:qiao}));
    world=setAt(world,'r03_windlock',rescue,{WINDLOCK_KEEPER_CLEAR:true});
    assert.equal(doAction(world,rescue,'startRescue').ok,false);
    world=setAt(world,'r03_windlock',rescue,{R03_SENTRY_DISABLED:true});
    accepted(doAction(world,rescue,'startRescue'));
    assert.match(southRoadObjective(world.snapshot()),/急救铺/);
    assert.equal(doAction(world,rescue,'startRescue').ok,false);
    world=setAt(world,'r02_tideworks',aid);
    accepted(doAction(world,aid,'finishRescue'));
    assert.match(southRoadObjective(world.snapshot()),/旧铜钟/);
    world=setAt(world,'r01_town_room_father',father);
    accepted(doAction(world,father,'hangBell'));
    assert.match(southRoadObjective(world.snapshot()),/隐退/);
    assert.equal(doAction(world,father,'hangBell').ok,false);
    const complete=chapterSideStories(world.snapshot()).filter(row=>row.complete);
    assert.ok(complete.some(row=>row.title==='温缆的旧水泵'));
    assert.ok(complete.some(row=>row.title==='乔临的救援行动'));
    assert.ok(complete.some(row=>row.title==='最后一声铜钟'));
    assert.deepEqual(restore(world).snapshot(),world.snapshot());
});

test('a south-first party gets the remaining guild and freight leads without being sent to recruit its mechanic twice',()=>{
    const {chapterObjective}=require('../.logic-build/simulation/systems/ChapterSystem');
    const {RIVETJAW_BOUNTY,RIVETJAW_OBJECT}=require('../.logic-build/content/definitions/BattleDefinition');
    const {fieldBreakRepairLevel}=require('../.logic-build/simulation/ActorProgression');
    const clues=w=>chapterSideStories(w.snapshot()).find(row=>row.title==='没有名字的实验体').text;
    let world=setAt(initial(),'r01_world',recycler,{R01_EVIDENCE:true,R01_EXPERIMENT_GUILD:true});
    assert.match(chapterObjective(world.snapshot()),/公会通缉.*松原找温缆/);
    assert.match(clues(world),/松原找温缆/);
    for(const flag of ['TIDEWORKS_MECHANIC_MET','TIDEWORKS_PUMP_CLEAR']){
        const progress=setAt(world,'r01_world',recycler,{[flag]:true}).snapshot();
        assert.match(chapterObjective(progress),/赏金猎人中心.*通缉单/);
        assert.doesNotMatch(chapterObjective(progress),/找温缆/);
        assert.match(southRoadObjective(progress),flag==='TIDEWORKS_MECHANIC_MET'?/清除东边/:/把消息带给温缆/);
    }
    world=setAt(world,'r01_pine_room_vehicle',wen,{TIDEWORKS_PUMP_CLEAR:true});
    const joined=accepted(dispatch(world,{type:'Party',action:'recruit',objectId:wen}));
    const greeting=joined.events.find(e=>e.presentation)?.presentation.lines[0];
    assert.equal(greeting.portraitKey,'speaker-wen-lan');
    assert.match(greeting.text,new RegExp('花板或修理箱.*'+fieldBreakRepairLevel+'级.*大破.*破损.*下车.*回收废料.*补装甲'));
    world=setAt(world,'r01_world',recycler);
    assert.doesNotMatch(chapterObjective(world.snapshot()),/温缆/);
    assert.match(southRoadObjective(world.snapshot()),/去鸣沙镇旅店找乔临/);
    assert.match(clues(world),/鸣沙镇旅店.*乔临.*货单/);
    assert.doesNotMatch(clues(world),/松原找温缆/);
    world=setAt(world,'r01_dune_room_inn',qiao);
    accepted(dispatch(world,{type:'Party',action:'recruit',objectId:qiao}));
    world=setAt(world,'r01_town_room_guild',guild);
    assert.doesNotMatch(chapterObjective(world.snapshot()),/温缆|乔临/);
    assert.match(clues(world),/终端/);
    accepted(doAction(world,guild,'notice'));
    assert.match(chapterObjective(world.snapshot()),/铆牙悬赏/);
    const pending=structuredClone(world.snapshot());
    pending.mapChanges.r01_world={resolvedIds:[RIVETJAW_OBJECT]};
    pending.rewards[RIVETJAW_BOUNTY]='pending';
    world=GameWorld.restore(maps,pending);
    assert.match(chapterObjective(world.snapshot()),/公会|猎人中心/);
    accepted(doAction(world,guild,'report'));
    const prior=component(world.snapshot(),'inventory.party').inventory.money;
    const again=accepted(doAction(world,guild,'report')).events[0].data.text;
    assert.match(again,/已经付清|已经结清/);
    assert.doesNotMatch(again,/先去松原|温缆/);
    assert.equal(component(world.snapshot(),'inventory.party').inventory.money,prior);
    assert.match(chapterObjective(world.snapshot()),/试跑道/);
});
