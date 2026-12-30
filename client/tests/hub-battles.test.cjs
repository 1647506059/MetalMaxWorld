const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const logic = file => require(path.resolve(__dirname, process.env.MMW_HUB_LOGIC_BUILD || '../.logic-build', file));
const { battleBounty, enemies, HUB_DISPATCHER } = logic('content/definitions/BattleDefinition');
const { movementBarrier } = logic('content/definitions/MapDefinition');
const { GameWorld } = logic('simulation/GameWorld');
const { HERO, TANK } = logic('simulation/contracts/Contracts');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');
const { BattlePlayback, cueImpact } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { composeBattleScene, battlePartySlot } = loadPresentation('presentation/shared/BattleScene.ts');
const { battleWarnings, enemyGroups } = loadPresentation('presentation/shared/BattleTargets.ts');

const defend = {type:'Defend'};
const flee = {type:'Flee'};
const event = (round, actionName) => round.find(cue=>cue.actionName===actionName);
const named = (snapshot,id) => snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const maps = {r01_world:{
    id:'r01_world',title:'北线中枢',sceneKey:'World_R01',contentVersion:'dispatcher-test',
    width:8,height:8,tileSize:32,walk:Array(64).fill(1),drive:Array(64).fill(1),vehicleFootprint:1,
    spawns:{from_factory:{x:3,y:3,facing:'east'}},portals:[],safeZones:[],encounterZones:[],
    objects:[{id:HUB_DISPATCHER,kind:'visible-enemy',label:'总调度机',x:4,y:3,width:1,height:1,
        encounterTableId:'encounter.r14.dispatcher',backgroundKey:'battle.bg.r01.factory'}],
}};

function fixture({relayCut=false, mode='drive', mainGun='item.fc.4c', allies=false, hp=80, realMap=false}={}) {
    const registry=realMap ? require('../assets/resources/gameplay/v1/region01.json').maps : maps;
    const world=new GameWorld(registry);
    const {ecs,state}=world;
    state.flags.R01_HOME=true;
    if (relayCut) state.flags.HUB_RELAY=true;
    const entity = id => ecs.query('identity').find(e=>ecs.get(e,'identity').persistentId===id);
    const hero=entity(HERO), tank=entity(TANK);
    const core=registry.r14_core;
    const scene=realMap ? core.objects.find(o=>o.id===HUB_DISPATCHER) : undefined;
    const position=scene ? {mapId:core.id,x:scene.x,y:scene.y+1,facing:'north'} : ecs.get(hero,'position');
    if (scene) {
        state.map.mapId=core.id;
        ecs.set(hero,'position',position);
    }
    const actor={...ecs.get(hero,'actor'),hp,maxHp:hp,level:9,armor:'item.coal.cloak',weapon:'item.fc.3d'};
    const vehicle={...ecs.get(tank,'vehicle'),sp:1359,maxSp:1359,mainGun,engine:'item.fc.89',ammo:mainGun==='item.fc.51'?16:32,
        secondaryGun:'item.bridge.riveter'};
    ecs.set(hero,'actor',actor);
    ecs.set(hero,'driver',{...ecs.get(hero,'driver'),mode});
    ecs.set(tank,'position',position);
    ecs.set(tank,'vehicle',vehicle);
    const ids=[HERO];
    for (const role of allies ? ['mechanic','fighter'] : []) {
        const id='fixture.'+role, vehicleId=id+'.tank';
        ecs.create({identity:{persistentId:vehicleId,kind:'vehicle',templateId:vehicleId},position,vehicle:{...vehicle}});
        ecs.create({identity:{persistentId:id,kind:'actor',templateId:id},position,actor:{...actor},
            driver:{actorId:id,vehicleId,mode:'drive'},partyMember:{role,name:role==='mechanic'?'机师':'格斗家',home:position}});
        ids.push(id);
    }
    ecs.flush();
    const snapshot=()=>world.snapshot();
    const send=command=>world.dispatch(snapshot().commandSequence+1,command);
    const start=()=>send({type:'Interact',objectId:HUB_DISPATCHER});
    const turn=(orders=[defend],roll=6400)=>{
        state.random.battle=roll;
        return ids.flatMap((actorId,index)=>{
            const result=send({type:'BattleAction',battleId:snapshot().battle.id,action:{...(orders[index] ?? defend),actorId}});
            assert.ok(result.ok,result.error);
            return result.events.flatMap(e=>e.type==='BattleActionResolved'?[e.data]:[]);
        });
    };
    const attack=(definitionId='dispatcher',weapon=mode==='drive'?'main':'personal')=>{
        const group=enemyGroups(snapshot()).find(g=>g.definitionId===definitionId);
        return {type:'Attack',weapon,targetId:group.unitIds[0]};
    };
    const result=start();
    assert.ok(result.ok,result.error);
    assert.ok(snapshot().battle,'the visible dispatcher should be interactive in a map without field encounters');
    return { snapshot,start,turn,attack,send,ids,registry };
}

test('the lane lock telegraphs its chosen tank and only that tank loses its shot',()=>{
    const boss=fixture({allies:true});
    const initial=boss.snapshot();
    assert.equal(battleBounty(initial.battle.bountyId,initial.battle.sourceObjectId),undefined);
    assert.deepEqual(battleWarnings(initial),[]);
    const tell=event(boss.turn(),'扫描车道');
    assert.match(tell.text,/下一?回合锁住.*其余队员仍可攻击/);
    assert.match(battleWarnings(boss.snapshot()).join(),/封锁车道.*战车，可防御/);
    const shot=boss.attack();
    const locked=boss.turn([shot,shot,shot]);
    assert.equal(event(locked,'封锁车道').snareResult,'latched');
    assert.equal(event(locked,'封锁车道').targetId,HERO);
    assert.match(event(locked,'车道封锁').text,/弹药已保留/);
    assert.equal(named(boss.snapshot(),TANK).vehicle.ammo,named(initial,TANK).vehicle.ammo);
    assert.deepEqual(locked.filter(e=>e.kind==='attack' && e.weapon==='main').map(e=>e.actorId).sort(),boss.ids.slice(1).sort());
    assert.equal(boss.snapshot().battle.activeMemberId,HERO);
    assert.equal(boss.snapshot().battle.queuedActions,undefined);

    const braced=fixture({allies:true});
    braced.turn();
    const aimed=braced.attack();
    const guarded=braced.turn([defend,aimed,aimed]);
    assert.equal(event(guarded,'封锁车道').snareResult,'blocked');
    assert.match(event(guarded,'封锁车道').text,/挡住了车道锁扣/);
    assert.equal(guarded.filter(e=>e.kind==='attack' && e.weapon==='main').length,2);
    assert.equal(event(guarded,'车道封锁'),undefined);
});

test('mixed party lane markers track the mechanic across rotation and disappear after the clamp',()=>{
    const boss=fixture({mode:'walk',allies:true}),play=new BattlePlayback();
    const art={hero:require('../assets/resources/gameplay/v1/hero-animations.json'),
        tank:require('../assets/resources/gameplay/v1/tank-animations.json'),
        monsters:require('../assets/resources/gameplay/v1/monsters-animations.json')};
    const observe=events=>play.observe(boss.snapshot(),events.map(data=>({type:'BattleActionResolved',data})));
    const draw=portrait=>composeBattleScene(art,boss.snapshot(),play,0,'',[],portrait);
    const check=color=>{
        for (const portrait of [false,true]) {
            const marks=draw(portrait).over.filter(p=>p.color===color);
            const target=battlePartySlot(1,portrait,3);
            assert.equal(marks.length,8);
            assert.ok(marks.every(p=>p.x>=target.left && p.x<=target.right && Math.abs(p.y-target.y)<target.height/2));
        }
    };
    observe([]);play.skip();
    observe(boss.turn());play.skip();
    assert.match(battleWarnings(boss.snapshot()).join(),/机师的战车/);
    check('#ffb756');
    const events=boss.turn([boss.attack(),defend,boss.attack('dispatcher','main')]);
    assert.equal(event(events,'封锁车道').targetId,boss.ids[1]);
    observe(events);
    for(let i=0;i<20 && play.current?.kind!=='snare';i++)play.advanceAction();
    assert.equal(play.current?.kind,'snare');
    play.advance(cueImpact(play.current)-play.elapsed);
    check('#89e6ff');
    play.skip();
    assert.ok(!draw(false).over.some(p=>p.color==='#ffb756'||p.color==='#89e6ff'||p.color==='#baaa90'));
});

test('a walking party gets a shock forecast, and a relay-disabled fight never locks the lane',()=>{
    const foot=fixture({mode:'walk',hp:190});
    foot.turn();
    assert.deepEqual(battleWarnings(foot.snapshot()),['总调度机将使出轨道冲击']);
    assert.ok(event(foot.turn(),'轨道冲击').hpDamage>0);
    const weak=fixture({relayCut:true});
    weak.turn();
    assert.deepEqual(battleWarnings(weak.snapshot()),['总调度机将使出轨道冲击']);
    const round=weak.turn([weak.attack()]);
    assert.ok(event(round,'轨道冲击'));
    assert.equal(event(round,'封锁车道'),undefined);
    assert.equal(named(weak.snapshot(),TANK).vehicle.ammo,31);
});

test('both routes show the empty-car and circuit forecasts, and the relay changes armor and damage',()=>{
    const intact=fixture(), weak=fixture({relayCut:true});
    for (const [boss,count] of [[intact,2],[weak,1]]) {
        boss.turn();
        boss.turn();
        assert.match(event(boss.turn(),'拨动空车道岔').text,/下回合调来.*空车/);
        assert.deepEqual(battleWarnings(boss.snapshot()),[`总调度机将使出调来空车（${count} 辆）`]);
        assert.equal(event(boss.turn(),'调来空车').value,count);
        assert.equal(enemyGroups(boss.snapshot()).find(g=>g.definitionId==='dispatcher_car').unitIds.length,count);
        const clearing=boss.turn([boss.attack('dispatcher_car','secondary')]);
        assert.equal(clearing.filter(e=>e.actorId===HERO && e.defeated).length,count);
    }
    assert.deepEqual(battleWarnings(intact.snapshot()),['总调度机将使出回路放电']);
    assert.deepEqual(battleWarnings(weak.snapshot()),['总调度机将使出残余放电']);
    const braced=fixture(), unpowered=fixture({relayCut:true});
    for(const boss of [braced,unpowered]) for(let i=0;i<5;i++) boss.turn();
    assert.ok(event(unpowered.turn(),'残余放电').spDamage < event(braced.turn(),'回路放电').spDamage);
    const standard=intact.turn([intact.attack()]);
    const bypass=weak.turn([weak.attack()]);
    const shot=round=>round.find(e=>e.actorId===HERO && e.weapon==='main');
    assert.match(shot(standard).text,/护板挡去了一半/);
    assert.equal(shot(standard).damage,Math.floor(shot(bypass).damage/2));
    assert.deepEqual(battleWarnings(intact.snapshot()),[]);
});

test('retreat is available in the menu, costs no new shot, and a fresh attempt restarts the fight',()=>{
    const boss=fixture();
    const position={...named(boss.snapshot(),HERO).position};
    boss.turn([boss.attack()]);
    boss.turn();
    boss.turn();
    boss.turn();
    const snapshot=boss.snapshot(), menu=new BattleMenu();
    menu.choose('auxiliary',snapshot,true);
    assert.equal(menu.view(snapshot,true).entries.find(e=>e.id==='flee').enabled,true);
    const spent=named(snapshot,TANK).vehicle;
    assert.ok(spent.ammo<32);
    assert.equal(boss.turn([flee]).find(e=>e.kind==='flee').success,true);
    assert.equal(boss.snapshot().battle.outcome,'fled');
    assert.ok(!boss.snapshot().mapChanges.r01_world?.resolvedIds.includes(HUB_DISPATCHER));
    assert.ok(boss.send({type:'FinishBattle',battleId:snapshot.battle.id}).ok);
    assert.deepEqual(named(boss.snapshot(),HERO).position,position);
    assert.ok(boss.start().ok);
    const retry=boss.snapshot();
    assert.equal(retry.battle.round,0);
    assert.notEqual(retry.battle.id,snapshot.battle.id);
    assert.deepEqual(enemyGroups(retry).map(g=>g.definitionId),['dispatcher']);
    assert.equal(retry.ecs.entities.find(e=>e.components.battleUnit?.definitionId==='dispatcher').components.battleUnit.hp,enemies.dispatcher.hp);
    assert.equal(named(retry,TANK).vehicle.ammo,spent.ammo);
    assert.equal(named(retry,TANK).vehicle.sp,spent.sp);
});

test('both solo routes can beat the boss on ordinary shells, including a missed lead shot',()=>{
    for (const relayCut of [false,true]) for (const mainGun of ['item.fc.4c','item.fc.51']) {
        const boss=fixture({relayCut,mainGun});
        const miss=boss.turn([boss.attack()],1).find(e=>e.actorId===HERO && e.weapon==='main');
        assert.equal(miss.miss,true);
        for (let round=0;round<24 && boss.snapshot().battle.phase==='command';round++) {
            const snapshot=boss.snapshot(), groups=enemyGroups(snapshot);
            const warnings=battleWarnings(snapshot).join();
            const action=warnings.includes('封锁车道') || warnings.includes('放电') ? defend
                : groups.some(group=>group.definitionId==='dispatcher_car') ? boss.attack('dispatcher_car')
                    : boss.attack();
            boss.turn([action]);
        }
        const snapshot=boss.snapshot();
        assert.equal(snapshot.battle.outcome,'victory');
        assert.equal(snapshot.battle.gold,0);
        assert.equal(snapshot.battle.experience,900);
        assert.ok(named(snapshot,TANK).vehicle.sp>500,JSON.stringify({relayCut,mainGun,sp:named(snapshot,TANK).vehicle.sp,ammo:named(snapshot,TANK).vehicle.ammo,round:snapshot.battle.round}));
        assert.deepEqual(snapshot.mapChanges.r01_world.resolvedIds,[HUB_DISPATCHER]);
        assert.equal(Object.keys(snapshot.rewards).length,0);
        assert.ok(boss.send({type:'FinishBattle',battleId:snapshot.battle.id}).ok);
        assert.ok(!boss.start().ok);
        assert.equal(boss.snapshot().battle,null);
    }
});

test('three drivers can finish coordinated commands after reinforcement without losing a party turn',()=>{
    const boss=fixture({allies:true});
    for (let round=0;round<4;round++) {
        boss.turn();
        assert.equal(boss.snapshot().battle.activeMemberId,HERO);
    }
    const sweeping=boss.turn([boss.attack('dispatcher_car','secondary'),boss.attack(),boss.attack()]);
    assert.equal(sweeping.filter(e=>e.actorId===HERO && e.defeated).length,2);
    assert.ok(boss.ids.slice(1).every(id=>sweeping.some(e=>e.actorId===id && e.weapon==='main')));
    for (let round=0;round<10 && boss.snapshot().battle.phase==='command';round++) {
        const shot=boss.attack();
        boss.turn([shot,shot,shot]);
    }
    assert.equal(boss.snapshot().battle.outcome,'victory');
    for (const id of boss.ids) assert.ok(named(boss.snapshot(),id).actor.hp>0);
});

test('winning on the shipped core map opens its door and the dispatcher stays gone on reload',()=>{
    const boss=fixture({realMap:true,relayCut:true,mainGun:'item.fc.51'});
    const core=boss.registry.r14_core;
    const gate=core.gates.find(site=>site.requiresFlag==='HUB_CLEAR');
    assert.match(movementBarrier(core,gate,'walk',boss.snapshot().flags).text,/总调度机/);
    assert.ok(!boss.snapshot().flags.HUB_CLEAR);
    for (let round=0;round<20 && boss.snapshot().battle.phase==='command';round++) {
        const cars=enemyGroups(boss.snapshot()).some(group=>group.definitionId==='dispatcher_car');
        boss.turn([boss.attack(cars?'dispatcher_car':'dispatcher',cars?'secondary':'main')]);
    }
    const resolved=boss.snapshot();
    assert.equal(resolved.battle.outcome,'victory');
    assert.ok(boss.send({type:'FinishBattle',battleId:resolved.battle.id}).ok);
    const loaded=GameWorld.restore(boss.registry,boss.snapshot());
    const snapshot=loaded.snapshot();
    assert.ok(snapshot.flags.HUB_CLEAR);
    assert.equal(movementBarrier(core,gate,'walk',snapshot.flags),undefined);
    assert.deepEqual(snapshot.mapChanges.r14_core.resolvedIds,[HUB_DISPATCHER]);
    const interaction=loaded.dispatch(snapshot.commandSequence+1,{type:'Interact',objectId:HUB_DISPATCHER});
    assert.ok(!interaction.ok);
    assert.equal(loaded.snapshot().battle,null);
});

test('the battle scene uses a different signal color each stage and leaves the three targets apart',()=>{
    const atlas=require('../assets/resources/gameplay/v1/monsters-animations.json');
    const monsters={monsters:[...atlas.monsters,{id:'r03_windlock_keeper',texture:'keeper',
        frames:[{rect:{x:0,y:0,width:192,height:128}}]}]};
    const assets={hero:{},tank:{},monsters};
    const fight=fixture();
    function draw(portrait) {
        const snapshot=fight.snapshot(), playback=new BattlePlayback();
        playback.observe(snapshot);
        playback.skip();
        return composeBattleScene(assets,snapshot,playback,0,'',[],portrait);
    }
    fight.turn();
    assert.ok(draw(false).over.some(shape=>shape.color==='#ef6363'));
    fight.turn();
    fight.turn();
    assert.ok(draw(false).over.some(shape=>shape.color==='#f3c46d'));
    fight.turn();
    fight.turn();
    for (const portrait of [false,true]) {
        const frame=draw(portrait);
        assert.ok(frame.over.some(shape=>shape.color==='#82d7ff'));
        const bodies=frame.sprites.filter(sprite=>sprite.enemyId);
        assert.equal(bodies.length,3);
        assert.equal(bodies[1].texture,'keeper');
        assert.equal(bodies[2].texture,'keeper');
        assert.ok(bodies[0].y>=28,JSON.stringify({portrait,bodies}));
        const hitboxes=bodies.map(sprite=>{
            const w=Math.max(180,sprite.w),h=Math.max(132,sprite.h);
            return {x:sprite.x+(sprite.w-w)/2,y:sprite.y+sprite.h-h,w,h};
        });
        for (const [index,a] of hitboxes.entries()) for (const b of hitboxes.slice(index+1)) {
            assert.ok(a.x+a.w<=b.x || b.x+b.w<=a.x || a.y+a.h<=b.y || b.y+b.h<=a.y);
        }
    }
});


test('a shortwave tuner aboard a manned car identifies only the locked driver and automatic fire braces that driver',()=>{
    const {automaticPlan,automaticChoices}=loadPresentation('presentation/shared/BattleMenu.ts');
    const boss=fixture({allies:true,mode:'walk'});
    boss.turn();
    const plain=boss.snapshot(),s=structuredClone(plain);
    const [,driver,partner]=boss.ids;
    named(s,partner+'.tank').vehicle.name='后卫';
    named(s,driver+'.tank').vehicle.name='开路车';
    const items=named(s,'inventory.party').inventory.items;
    items.push({instanceId:'radio',templateId:'item.tower.tuner',ownerId:TANK});
    assert.deepEqual(battleWarnings(s),battleWarnings(plain),'an unattended vehicle cannot relay');
    items.at(-1).ownerId=partner+'.tank';
    const before=structuredClone(s);
    assert.match(battleWarnings(s).join(),/短波.*车道锁.*机师·开路车.*辅助→防御/);
    assert.equal(automaticPlan(s,'standard').preview.order.type,'Attack');
    assert.deepEqual(s,before);
    s.battle.activeMemberId=driver;
    const manual=new BattleMenu().view(s,true).entries.find(row=>row.id==='main');
    assert.ok(manual.enabled);
    assert.match(manual.hint,/弹药保留/);
    for(const {preview} of automaticChoices(s)){
        assert.deepEqual(preview.order,{type:'Defend',actorId:driver});
        assert.match(preview.next,/防御.*短波预警.*车道锁/);
    }
    const auto=automaticPlan(s,'standard').preview.order;
    s.battle.activeMemberId=partner;
    s.battle.queuedActions={[driver]:auto};
    assert.match(battleWarnings(s).join(),/已选防御/);
    assert.equal(automaticPlan(s,'standard').preview.order.type,'Attack');
    s.battle.queuedActions[driver]=boss.attack('dispatcher','main');
    assert.match(battleWarnings(s).join(),/开火会被拦/);
    s.battle.queuedActions[driver]={type:'SwapDrivers',actorId:driver,otherId:partner};
    assert.match(battleWarnings(s).join(),/机师·后卫.*换驾后锁车/);
    const events=boss.turn([boss.attack(),auto,boss.attack('dispatcher','main')]);
    assert.equal(event(events,'封锁车道').snareResult,'blocked');
    assert.equal(named(boss.snapshot(),partner+'.tank').vehicle.ammo,31);
    assert.deepEqual(battleWarnings(boss.snapshot()),[]);
});

test('shortwave does not predict unmarked shock damage, hide low HP treatment or act for a dead or interrupted sender',()=>{
    const {automaticPlan}=loadPresentation('presentation/shared/BattleMenu.ts');
    for(const mode of ['cut','heal','disrupted','dead','normal']){
        const boss=fixture({relayCut:mode==='cut'});
        boss.turn();
        const s=structuredClone(boss.snapshot());
        const items=named(s,'inventory.party').inventory.items;
        items.push({instanceId:'radio',templateId:'item.tower.tuner'});
        const enemy=s.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit;
        if(mode==='disrupted')enemy.disrupted=true;
        if(mode==='dead')enemy.hp=0;
        if(mode==='heal'){
            named(s,HERO).actor.hp=10;
            items.push({instanceId:'medicine',templateId:'item.heal'});
            assert.equal(automaticPlan(s,'standard').preview.order.type,'Item');
            assert.match(automaticPlan(s,'conserve').reason,/参丸/);
        }else if(mode==='normal'){
            assert.deepEqual(automaticPlan(s,'standard').preview.order,defend);
        }else{
            assert.doesNotMatch(battleWarnings(s).join(),/短波/);
            assert.notEqual(automaticPlan(s,'standard').preview?.order.type,'Defend');
        }
    }
});
