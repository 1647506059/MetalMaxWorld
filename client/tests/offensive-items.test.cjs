const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { offensiveItem, offensiveItemDetail, offensiveItemPower } = require('../.logic-build/content/definitions/OffensiveItems');
const { HERO, INVENTORY, TANK } = require('../.logic-build/simulation/contracts/Contracts');
const { driverDefense } = require('../.logic-build/simulation/systems/VehicleSystem');
const { startBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattleMenu, queuedAttackAims, queuedOrderPreview } = loadPresentation('presentation/shared/BattleMenu.ts');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { battleActionReadout } = loadPresentation('presentation/shared/BattleLog.ts');

const scout = 'actor.companion.mechanic';
const spareTank = 'vehicle.test.offensive';
const grenade = 'item.fc.a1', armorPiercer = 'item.fc.a2', missile = 'item.fc.a4';
const fireBottle = 'item.fc.a5', acidBottle = 'item.fc.a6', wallet = 'item.fc.a8';
const satelliteMap = 'item.fc.ae', liquid = 'item.fc.c4', ram = 'item.fc.db';
const maps = {r01_world:{
    id:'r01_world',title:'道具测试场',sceneKey:'World_R01',contentVersion:'offensive-item-test',
    width:8,height:8,tileSize:32,walk:Array(64).fill(1),drive:Array(64).fill(1),vehicleFootprint:1,
    spawns:{from_factory:{x:2,y:2,facing:'east'}},objects:[],portals:[],safeZones:[],encounterZones:[],
}};
const part = (snapshot,id) => snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const enemyUnits = world => world.snapshot().ecs.entities.flatMap(e=>
    e.components.battleUnit?.side==='enemy' ? [e.components.battleUnit] : []);
const items = world => part(world.snapshot(),INVENTORY).inventory.items;
const owns = (world,id) => items(world).some(item=>item.templateId===id);
const attackItem = (itemId,targetId) => ({type:'UseOffensiveItem',itemId,targetId});
const defend = {type:'Defend'};
const roster = [{definitionId:'jaw',hp:105},{definitionId:'jaw',hp:105},{definitionId:'bug',hp:27}];
function send(world,command) { return world.dispatch(world.snapshot().commandSequence+1,command); }
function turn(world,action) {
    return send(world,{type:'BattleAction',battleId:world.snapshot().battle.id,action});
}
function begin(world,formation) {
    world.state.random.battle=2000;
    startBattle(world.ecs,world.state,'encounter.r01.bounty','visible',null,'battle.bg.r01.forest',()=>{},undefined,formation);
    return world;
}
function fixture({stock=[],mode='walk',crew=false,formation=roster,armorUpgrade,spare=false}={}) {
    const save=structuredClone(new GameWorld(maps).snapshot());
    const hero=part(save,HERO);
    hero.driver.mode=mode;
    const car=part(save,TANK);
    car.position={...hero.position};
    Object.assign(car.vehicle,{sp:20,ammo:12,...(armorUpgrade ? {armorUpgrade} : {})});
    const world=GameWorld.restore(maps,save);
    if (crew) {
        world.ecs.create({
            identity:{persistentId:scout,kind:'actor',templateId:scout},
            partyMember:{role:'mechanic',name:'勤修',home:{...hero.position}},
            position:{...hero.position},driver:{actorId:scout,vehicleId:'',mode:'walk'},
            actor:{hp:60,maxHp:60,level:1,footTalent:10,drivingTalent:10},
        });
    }
    if (spare) world.ecs.create({
        identity:{persistentId:spareTank,kind:'vehicle',templateId:spareTank},
        position:{...hero.position,x:hero.position.x+2},vehicle:{...car.vehicle},
    });
    const inventory=world.ecs.query('inventory')[0];
    world.ecs.set(inventory,'inventory',{...world.ecs.get(inventory,'inventory'),items:stock.map((item,i)=>({
        instanceId:'item.test.'+i,
        ...(typeof item==='string' ? {templateId:item} : item),
    }))});
    world.ecs.flush();
    return begin(world,formation);
}
function impacts(result,itemId) {
    return result.events.filter(event=>event.type==='BattleActionResolved' && event.data.itemId===itemId);
}

test('the project catalog defines every offensive item, with published 归途 tuning and catalog reuse',()=>{
    for (const [id,name,scope,reusable] of [
        [grenade,'榴弹','group',false],[armorPiercer,'穿甲弹','single',false],['item.fc.a3','手雷','single',false],
        [missile,'导弹','single',false],[fireBottle,'火瓶','single',false],[acidBottle,'酸瓶','single',false],
        ['item.fc.a7','石子','single',false],[wallet,'钱包','single',true],
        [satelliteMap,'地图','all',true],[liquid,'药液','single',true],[ram,'撞击板','single',false],
    ]) {
        const item=offensiveItem(id);
        assert.deepEqual([item.name,item.scope,item.reusable],[name,scope,reusable]);
        assert.match(offensiveItemDetail(id),scope==='single' ? /敌方单体/ : scope==='group' ? /同组全体/ : /敌方全体/);
        assert.match(offensiveItemDetail(id),reusable ? /可重复使用/ : /消耗 1 件/);
    }
    assert.equal(offensiveItemDetail('item.heal'),undefined);
    assert.match(offensiveItemDetail(ram,14),/威力 46.*驾驶中使用/);
    assert.match(offensiveItemDetail(fireBottle),/灼伤 2 回合.*7 HP/);
});

test('group item orders preview and undo the selected group, spend one instance and reject an ally using another owner’s stock',()=>{
    const world=fixture({crew:true,stock:[grenade,{templateId:liquid,ownerId:scout}]});
    const [jaw1,jaw2,bug]=enemyUnits(world), before=world.snapshot();
    const menu=new BattleMenu();
    menu.observe(before);menu.choose('items',before,true);
    assert.equal(menu.view(before,true).entries.find(row=>row.id===grenade).count,1);
    assert.ok(!menu.view(before,true).entries.some(row=>row.id===liquid),'the leader cannot see the companion’s item in their bag');
    assert.equal(menu.choose(grenade,before,true),null);
    assert.match(menu.view(before,true).heading,/榴弹.*敌群/);
    assert.deepEqual(menu.targetPreview(menu.view(before,true).entries[0].id,before).ids,[jaw1.unitId,jaw2.unitId]);
    assert.equal(menu.choose('enemy:missing',before,true),null);
    menu.choose('back',before,true);
    assert.equal(menu.page,'items');assert.deepEqual(world.snapshot(),before);
    menu.choose(grenade,before,true);
    const order=menu.choose('enemy:'+jaw2.unitId,before,true);
    const waiting=turn(world,order);
    assert.ok(waiting.ok,waiting.error);
    menu.observe(waiting.snapshot,waiting.events);
    assert.ok(owns(world,grenade));
    assert.equal(waiting.snapshot.battle.activeMemberId,scout);
    const queued=queuedAttackAims(waiting.snapshot);
    assert.deepEqual(queued[0].ids,[jaw1.unitId,jaw2.unitId]);
    assert.match(queuedOrderPreview(waiting.snapshot,HERO,queued).text,/榴弹.*×2/);
    assert.match(turn(world,attackItem(grenade,jaw1.unitId)).error,/没有携带/);
    assert.deepEqual(world.snapshot(),waiting.snapshot);
    const undo=turn(world,menu.choose('back',waiting.snapshot,true));
    assert.ok(undo.ok,undo.error);menu.observe(undo.snapshot,undo.events);
    menu.choose('items',undo.snapshot,true);
    assert.equal(menu.view(undo.snapshot,true).entries[menu.cursorForPage(undo.snapshot)].id,grenade);
    menu.choose(grenade,undo.snapshot,true);
    const row=menu.view(undo.snapshot,true).entries[menu.cursorForPage(undo.snapshot)];
    assert.equal(menu.targetForEntry(row.id,undo.snapshot),'enemy:'+jaw2.unitId);
    assert.ok(turn(world,order).ok);
    const resolved=turn(world,attackItem(liquid,bug.unitId));
    assert.ok(resolved.ok,resolved.error);
    assert.deepEqual(impacts(resolved,grenade).map(e=>[e.data.kind,e.data.targetId]),[['attack',jaw2.unitId],['splash',jaw1.unitId]]);
    assert.equal(impacts(resolved,liquid)[0].data.targetId,bug.unitId);
    assert.ok(!owns(world,grenade) && owns(world,liquid));
    assert.equal(part(resolved.snapshot,TANK).vehicle.ammo,12);
});

test('a selected target killed before a queued item acts leaves the unused item in its owner’s inventory',()=>{
    const world=fixture({crew:true,mode:'drive',stock:[{templateId:missile,ownerId:scout}],
        formation:[{definitionId:'ant',hp:1},{definitionId:'jaw',hp:105}]});
    const [first,second]=enemyUnits(world);
    const hero=world.ecs.query('battleUnit').find(entity=>world.ecs.get(entity,'battleUnit').unitId===HERO);
    world.ecs.set(hero,'battleUnit',{...world.ecs.get(hero,'battleUnit'),speed:99});world.ecs.flush();
    assert.ok(turn(world,{type:'Attack',weapon:'main',targetId:first.unitId}).ok);
    const result=turn(world,attackItem(missile,first.unitId));
    assert.ok(result.ok,result.error);
    assert.deepEqual(impacts(result,missile),[]);
    assert.ok(result.events.some(e=>e.data.kind==='disabled' && /导弹已保留/.test(e.data.text)));
    assert.equal(enemyUnits(world).find(unit=>unit.unitId===second.unitId).hp,105);
    assert.ok(owns(world,missile));
});

test('satellite mapping selects all species, never spends ammunition, and survives two legitimate uses',()=>{
    const world=fixture({mode:'drive',stock:[satelliteMap]});
    const before=world.snapshot(), initial=enemyUnits(world), menu=new BattleMenu();
    assert.match(turn(world,{type:'Item',itemId:satelliteMap,targetId:initial[0].unitId}).error,/Unknown battle item/);
    assert.match(turn(world,attackItem(satelliteMap,HERO)).error,/请选择仍在场的敌人/);
    menu.observe(before);menu.choose('items',before,true);menu.choose(satelliteMap,before,true);
    const row=menu.view(before,true).entries[0];
    assert.equal(row.label,'敌方全体 ×3');
    assert.deepEqual(menu.targetPreview(row.id,before).ids,initial.map(unit=>unit.unitId));
    const hit=turn(world,menu.choose('enemy:'+initial[2].unitId,before,true));
    assert.ok(hit.ok,hit.error);
    assert.equal(impacts(hit,satelliteMap).length,3);
    assert.equal(impacts(hit,satelliteMap)[0].data.targetId,initial[2].unitId);
    assert.ok(impacts(hit,satelliteMap).every(e=>e.data.effect==='satellite' && e.data.ammoAfter===undefined));
    const again=turn(world,attackItem(satelliteMap,initial[0].unitId));assert.ok(again.ok,again.error);
    assert.equal(impacts(again,satelliteMap).length,3);
    assert.deepEqual(items(world),part(before,INVENTORY).inventory.items);
    assert.equal(part(again.snapshot,TANK).vehicle.ammo,12);
});

test('each bottle refreshes a non-stacking burn and its next two round-end hits appear at playback impact',()=>{
    const world=fixture({stock:[fireBottle,acidBottle],formation:[{definitionId:'jaw',hp:105}]});
    const target=enemyUnits(world)[0].unitId;
    const fire=turn(world,attackItem(fireBottle,target));
    assert.ok(fire.ok,fire.error);
    assert.deepEqual(enemyUnits(world)[0].burn,{damage:7,turns:2});
    assert.ok(!fire.events.some(e=>e.data.kind==='burn'));
    world.state.random.battle=2000;
    const acid=turn(world,attackItem(acidBottle,target));
    assert.ok(acid.ok,acid.error);
    assert.deepEqual(enemyUnits(world)[0].burn,{damage:10,turns:2});
    assert.ok(!acid.events.some(e=>e.data.kind==='burn'));
    assert.ok(!owns(world,fireBottle) && !owns(world,acidBottle));
    const playback=new BattlePlayback();playback.observe(acid.snapshot);playback.skip();
    const startingHp=enemyUnits(world)[0].hp;
    const first=turn(world,defend);assert.ok(first.ok,first.error);
    assert.equal(enemyUnits(world)[0].hp,startingHp-10);
    assert.deepEqual(enemyUnits(world)[0].burn,{damage:10,turns:1});
    playback.observe(first.snapshot,first.events);
    playback.advance(0);
    for(let i=0;i<8 && playback.current?.kind!=='burn';i++) {
        if (playback.current) playback.advanceAction();
        else playback.advance(0);
    }
    assert.equal(playback.current?.kind,'burn');
    assert.equal(playback.enemyHp[target],startingHp);
    playback.advanceAction();
    assert.equal(playback.enemyHp[target],startingHp-10);
    assert.match(battleActionReadout(first.snapshot,playback).outcome,/10 伤害/);
    playback.skip();
    assert.ok(playback.enemyActions.get(target).every(cue=>cue.kind!=='burn'));
    const second=turn(world,defend);assert.ok(second.ok,second.error);
    assert.equal(enemyUnits(world)[0].hp,startingHp-20);
    assert.equal(enemyUnits(world)[0].burn,undefined);
    assert.ok(!turn(world,defend).events.some(e=>e.data.kind==='burn'));
});

test('burn damage can win the battle and is included in the settled action log',()=>{
    const world=fixture({stock:[fireBottle],formation:[{definitionId:'jaw',hp:25}]});
    const fire=turn(world,attackItem(fireBottle,enemyUnits(world)[0].unitId));
    assert.ok(fire.ok,fire.error);
    assert.equal(fire.snapshot.battle.phase,'command');
    const burn=turn(world,defend);
    assert.ok(burn.ok,burn.error);
    const cue=burn.events.find(event=>event.data.kind==='burn');
    assert.ok(cue.data.defeated);assert.equal(cue.data.targetHp,0);
    assert.equal(burn.snapshot.battle.outcome,'victory');
    assert.ok(burn.snapshot.battle.log.some(line=>line.includes('受到灼伤')));
    assert.ok(burn.events.some(event=>event.type==='BattleSettled' && event.data.outcome==='victory'));
});

test('an armor-piercing item bypasses half the enemy defense without loading the main gun',()=>{
    const handGrenade='item.fc.a3';
    const fire = itemId => {
        const world=fixture({stock:[itemId],formation:[{definitionId:'jaw',hp:105}]});
        const enemy=world.ecs.query('battleEnemy')[0];
        world.ecs.set(enemy,'battleUnit',{...world.ecs.get(enemy,'battleUnit'),defense:30});world.ecs.flush();
        const result=turn(world,attackItem(itemId,enemyUnits(world)[0].unitId));
        assert.ok(result.ok,result.error);
        assert.equal(part(result.snapshot,TANK).vehicle.ammo,12);
        return impacts(result,itemId)[0].data;
    };
    const pierced=fire(armorPiercer), normal=fire(handGrenade);
    assert.ok(!pierced.miss && !normal.miss);
    assert.match(pierced.text,/穿透了部分防护/);
    assert.equal(pierced.damage-normal.damage,4);
});

test('ramming requires the driver’s own cargo and tracks the assembled defensive rating',()=>{
    const formation=[{definitionId:'jaw',hp:105}];
    const parked=fixture({stock:[ram],formation});
    assert.match(turn(parked,attackItem(ram,enemyUnits(parked)[0].unitId)).error,/驾驶战车/);
    const foreign=fixture({mode:'drive',spare:true,stock:[{templateId:ram,ownerId:spareTank}],formation});
    assert.match(turn(foreign,attackItem(ram,enemyUnits(foreign)[0].unitId)).error,/没有携带/);
    const attempts=[0,2].map(armorUpgrade=>{
        const world=fixture({mode:'drive',stock:[ram],formation,armorUpgrade});
        const car=part(world.snapshot(),TANK).vehicle, power=offensiveItemPower(offensiveItem(ram),driverDefense(car));
        const hit=turn(world,attackItem(ram,enemyUnits(world)[0].unitId));assert.ok(hit.ok,hit.error);
        const cue=impacts(hit,ram)[0].data;
        assert.equal(cue.effect,'ram');assert.ok(!cue.miss);
        assert.ok(!owns(world,ram));
        return {power,damage:cue.damage};
    });
    assert.equal(attempts[1].damage-attempts[0].damage,attempts[1].power-attempts[0].power);
});

test('after victory and reload a thrown item stays spent and reusable items remain available',()=>{
    const world=fixture({stock:[missile,wallet],formation:[{definitionId:'ant',hp:1}]});
    assert.throws(()=>GameWorld.restore(maps,world.snapshot()),/battle is active/);
    const hit=turn(world,attackItem(missile,enemyUnits(world)[0].unitId));
    assert.equal(hit.snapshot.battle.outcome,'victory');
    assert.ok(send(world,{type:'FinishBattle',battleId:hit.snapshot.battle.id}).ok);
    const restored=GameWorld.restore(maps,world.snapshot());
    assert.ok(!owns(restored,missile) && owns(restored,wallet));
    begin(restored,[{definitionId:'ant',hp:1}]);
    const next=turn(restored,attackItem(wallet,enemyUnits(restored)[0].unitId));
    assert.equal(next.snapshot.battle.outcome,'victory');
    assert.ok(send(restored,{type:'FinishBattle',battleId:next.snapshot.battle.id}).ok);
    assert.ok(owns(GameWorld.restore(maps,restored.snapshot()),wallet));
});
