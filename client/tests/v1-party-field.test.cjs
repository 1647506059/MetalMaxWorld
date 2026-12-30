const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { startingProficiency, skillThreshold } = require('../.logic-build/simulation/ActorProgression');
const { chapterProgress } = require('../.logic-build/content/definitions/ChapterProgress');
const { GARAGE_SECOND, GARAGE_RENTAL } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { damageVehiclePart, vehiclePartCondition } = require('../.logic-build/simulation/systems/VehicleSystem');
const { fieldSupplyRows, fieldPartyRows, fieldCrewOrders } = require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');
const byId = (s, id) => s.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence+1,command);
const mechanic='actor.companion.mechanic', fighter='actor.companion.fighter';
function fixture() {
    const id='r01_world';
    const maps={ [id]:{id,title:'收容站测试场',sceneKey:id,contentVersion:'party.fixture',
        width:14,height:14,tileSize:16,vehicleFootprint:1,walk:Array(196).fill(1),drive:Array(196).fill(1),portals:[],encounterZones:[],
        spawns:{from_factory:{x:4,y:5,facing:'north'},garage:{x:5,y:5,facing:'north'}},
        objects:[
            {id:'fixture.mechanic',label:'机械师试验对象',kind:'facility',x:4,y:5,width:1,height:1,recruitment:'mechanic'},
            {id:'fixture.fighter',label:'格斗家试验对象',kind:'facility',x:4,y:5,width:1,height:1,recruitment:'fighter'},
            {id:'fixture.aid',label:'急救点',kind:'facility',x:4,y:5,width:1,height:1,recoveryPoint:true},
            {id:'facility.r01.vehicle',label:'工坊',kind:'facility',x:4,y:5,width:1,height:1},
        ]} };
    const state=structuredClone(new GameWorld(maps).snapshot());
    state.flags.R01_HOME=true;
    const hero=byId(state,'actor.protagonist');
    hero.driver.mode='walk';
    hero.actor.level=4;
    byId(state,'inventory.party').inventory.money=900;
    return {maps,world:GameWorld.restore(maps,state)};
}
test('formal recruitment opens the next role, preserves one driver per vehicle and keeps roster state', () => {
    const {maps,world}=fixture();
    const recruit=(id)=>send(world,{type:'Party',action:'recruit',objectId:id});
    assert.equal(recruit('fixture.fighter').ok,false);
    assert.ok(recruit('fixture.mechanic').ok);
    assert.ok(recruit('fixture.fighter').ok);
    assert.equal(recruit('fixture.fighter').ok,false);
    const recruited = world.snapshot();
    for (const { id, flag, maxHp, drivingTalent, footTalent, levelBehind } of Object.values(chapterProgress.partyMembers)) {
        assert.equal(recruited.flags[flag], true);
        assert.deepEqual(byId(recruited, id).actor, {
            hp: maxHp+12, maxHp: maxHp+12, level: Math.max(1, byId(recruited, 'actor.protagonist').actor.level - levelBehind),
            drivingTalent, footTalent, experience:150, proficiency:startingProficiency(byId(recruited,id).partyMember.role),
        });
    }
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    assert.equal(send(world,{type:'Party',action:'assign',memberId:mechanic,vehicleId:'vehicle.first'}).ok,false);
    const assignment=send(world,{type:'Party',action:'assign',memberId:mechanic,vehicleId:GARAGE_SECOND});
    assert.ok(assignment.ok,assignment.error);
    assert.equal(send(world,{type:'Party',action:'assign',memberId:fighter,vehicleId:GARAGE_SECOND}).ok,false);
    assert.equal(send(world,{type:'Expedition',action:'board',vehicleId:GARAGE_SECOND}).ok,false);
    assert.ok(send(world,{type:'Move',direction:'south'}).ok);
    const current=world.snapshot();
    assert.deepEqual(byId(current,GARAGE_SECOND).position,byId(current,mechanic).position);
    assert.equal(byId(current,fighter).driver.mode,'walk');
    assert.deepEqual(GameWorld.restore(maps,current).snapshot(),current);
});
test('hunter companions trace a corner one at a time, including a driven vehicle and a restored save',()=>{
    const {maps,world}=fixture();
    const state=structuredClone(world.snapshot());
    Object.assign(state.flags,{R01_HUNTER_START:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    const game=GameWorld.restore(maps,state);
    for(const objectId of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(game,{type:'Party',action:'recruit',objectId}).ok);
    assert.ok(send(game,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    assert.ok(send(game,{type:'Party',action:'assign',memberId:mechanic,vehicleId:GARAGE_SECOND}).ok);
    const check=(g,expected)=>{
        const s=g.snapshot();
        assert.deepEqual(byId(s,GARAGE_SECOND).position,byId(s,mechanic).position);
        assert.deepEqual([mechanic,fighter].map(id=>{
            const {x,y,facing}=byId(s,id).position;return [x,y,facing];
        }),expected);
    };
    const advance=(g,direction)=>assert.ok(send(g,{type:'Move',direction}).events.some(e=>e.type==='Moved'));
    // The mechanic starts in the bay east of the leader. The first step is west,
    // while the fighter takes the vacated walking spot instead of leaping to the bay.
    assert.deepEqual(byId(game.snapshot(),mechanic).position,byId(game.snapshot(),GARAGE_SECOND).position);
    assert.equal(byId(game.snapshot(),mechanic).position.x,5);
    advance(game,'north');
    const column=[[4,5,'west'],[4,6,'north']];
    check(game,column);
    assert.ok(send(game,{type:'Face',direction:'east'}).ok);check(game,column);
    advance(game,'east');
    const corner=[[4,4,'north'],[4,5,'north']];
    check(game,corner);
    const restored=GameWorld.restore(maps,game.snapshot());
    assert.ok(send(restored,{type:'Wait'}).ok);check(restored,corner);
    advance(restored,'east');check(restored,[[5,4,'east'],[4,4,'north']]);
    advance(restored,'east');check(restored,[[6,4,'east'],[5,4,'east']]);
    advance(restored,'west');check(restored,[[7,4,'east'],[6,4,'east']]);
    advance(restored,'west');check(restored,[[6,4,'west'],[7,4,'east']]);
    assert.deepEqual(GameWorld.restore(maps,restored.snapshot()).snapshot(),restored.snapshot());
});

test('formation slots respect locked gates even when the floor underneath is passable',()=>{
    const {maps,world}=fixture();
    const region=structuredClone(maps.r01_world);
    region.gates=[{x:4,y:6,width:1,height:1,requiresFlag:'R01_SURFACE',text:'关闭'}];
    const state=structuredClone(world.snapshot());
    Object.assign(state.flags,{R01_HUNTER_START:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    const game=GameWorld.restore({r01_world:region},state);
    assert.ok(send(game,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    const pos=byId(game.snapshot(),mechanic).position;
    assert.equal(pos.y,5);assert.equal(Math.abs(pos.x-4),1);
    assert.ok(send(game,{type:'Move',direction:'south'}).events.some(e=>e.type==='Blocked'));
    assert.deepEqual(byId(game.snapshot(),mechanic).position,pos,'walking into the gate does not shift the companion');
});

test('an encounter on a bend keeps the last grid step through victory and the return to the field',()=>{
    const {maps,world}=fixture();
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    const state=structuredClone(world.snapshot());
    Object.assign(state.flags,{R01_HUNTER_START:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    const map=structuredClone(maps.r01_world);
    map.encounterRules={chance:1,minSteps:1,graceSteps:6};
    map.encounterZones=[{id:'bend',x:5,y:4,width:1,height:1,enabled:true,tableId:'encounter.r01.forest',backgroundKey:'battle.bg.r01.forest'}];
    state.map.safeDistance=0;
    const game=GameWorld.restore({r01_world:map},state);
    assert.ok(send(game,{type:'Move',direction:'north'}).ok);
    assert.ok(send(game,{type:'Move',direction:'east'}).ok);
    const onBend=()=>assert.deepEqual(byId(game.snapshot(),mechanic).position,{x:4,y:4,facing:'north',mapId:'r01_world'});
    assert.ok(game.snapshot().battle);onBend();
    for(let i=0;i<40&&game.snapshot().battle.phase==='command';i++){
        const s=game.snapshot();
        const target=s.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
        const result=send(game,{type:'BattleAction',battleId:s.battle.id,action:{type:'Attack',weapon:'personal',targetId:target}});
        assert.ok(result.ok,result.error);
    }
    assert.equal(game.snapshot().battle.outcome,'victory');
    assert.ok(send(game,{type:'FinishBattle',battleId:game.snapshot().battle.id}).ok);
    onBend();
    assert.ok(send(game,{type:'Move',direction:'east'}).ok);
    assert.deepEqual(byId(game.snapshot(),mechanic).position,{x:5,y:4,facing:'east',mapId:'r01_world'});
});

test('a travelling hunter leaves the first trail slot for a towed car and keeps the party behind it',()=>{
    const {maps,world}=fixture();
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    const state=structuredClone(world.snapshot()), lead=byId(state,'actor.protagonist');
    Object.assign(state.flags,{R01_HUNTER_START:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    lead.driver.mode='drive';
    byId(state,'vehicle.first').position={...lead.position};
    byId(state,GARAGE_SECOND).position={...lead.position,y:6};
    byId(state,mechanic).position={...lead.position,y:7};
    const game=GameWorld.restore(maps,state);
    assert.ok(send(game,{type:'Expedition',action:'tow',vehicleId:GARAGE_SECOND}).ok);
    const cells=()=>['vehicle.first',GARAGE_SECOND,mechanic].map(id=>{
        const {x,y}=byId(game.snapshot(),id).position;return [x,y];
    });
    assert.ok(send(game,{type:'Move',direction:'north'}).ok);
    assert.deepEqual(cells(),[[4,4],[4,5],[4,6]]);
    assert.ok(send(game,{type:'Move',direction:'east'}).ok);
    assert.deepEqual(cells(),[[5,4],[4,4],[4,5]]);
    assert.deepEqual(GameWorld.restore(maps,game.snapshot()).snapshot(),game.snapshot());
});

function depotFixture() {
    const {maps,world}=fixture();
    const buy=send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'});
    assert.ok(buy.ok,buy.error);
    const save=structuredClone(world.snapshot());
    const first=byId(save,'vehicle.first'), second=byId(save,GARAGE_SECOND);
    first.vehicle.ammo=8;
    first.vehicle.loadedShells={'shell.disruptor':2,'shell.fragment':2};
    second.vehicle.ammo=30;
    second.vehicle.loadedShells={'shell.bore':3};
    return {maps,save,first,second};
}
const giveAmmo=(ammoId,amount,fromId='vehicle.first',toId=GARAGE_SECOND)=>({type:'Party',action:'transferAmmo',fromId,toId,ammoId,amount});

test('a transfer moves only the chosen magazine, respects shared shell space, and survives reload',()=>{
    const {maps,save}=depotFixture();
    const game=GameWorld.restore(maps,save);
    const before=game.snapshot();
    const result=send(game,giveAmmo('main',2));
    assert.ok(result.ok,result.error);
    assert.match(result.events.find(e=>e.data.partyAction==='transferAmmo').data.text,/2 发主炮弹/);
    const give=send(game,giveAmmo('shell.disruptor',1));
    assert.ok(give.ok,give.error);
    const next=GameWorld.restore(maps,game.snapshot()).snapshot();
    const a=byId(next,'vehicle.first').vehicle,b=byId(next,GARAGE_SECOND).vehicle;
    assert.deepEqual([a.ammo,b.ammo],[6,32]);
    assert.deepEqual(a.loadedShells,{'shell.disruptor':1,'shell.fragment':2});
    assert.deepEqual(b.loadedShells,{'shell.bore':3,'shell.disruptor':1});
    assert.deepEqual(next.map,before.map);
    assert.deepEqual(next.random,before.random);
    assert.deepEqual(byId(next,'inventory.party'),byId(before,'inventory.party'));
    assert.equal(send(game,giveAmmo('shell.fragment',1)).ok,false);
    assert.ok(send(game,giveAmmo('shell.disruptor',1,GARAGE_SECOND,'vehicle.first')).ok);
    assert.deepEqual(byId(game.snapshot(),GARAGE_SECOND).vehicle.loadedShells,{'shell.bore':3});
    assert.doesNotThrow(()=>GameWorld.restore(maps,game.snapshot()));
});

test('unavailable, remote, malformed and over-capacity transfers reject without state changes',()=>{
    const {maps,save,first,second}=depotFixture();
    const reject=(cmd,reason)=>{
        const game=GameWorld.restore(maps,save), before=game.snapshot(), result=send(game,cmd);
        assert.equal(result.ok,false,JSON.stringify(cmd));
        assert.match(result.error,reason);
        assert.deepEqual(game.snapshot(),before);
    };
    for(const n of [0,-1,1.5,NaN,Infinity,'2',3]) reject(giveAmmo('main',n),/1 至 2/);
    reject(giveAmmo('shell.fragment',2),/1 至 1/);
    reject(giveAmmo('shell.bore',1),/没有可转交/);
    reject(giveAmmo('special',1),/装有 S-E/);
    reject(giveAmmo('fake',1),/没有这种/);
    reject(giveAmmo('main',1,GARAGE_SECOND,GARAGE_SECOND),/另一辆/);
    reject(giveAmmo('main',1,'actor.protagonist'),/靠近/);
    reject(giveAmmo('main',1,'vehicle.first','vehicle.missing'),/靠近/);
    first.vehicle.ammo=0;
    reject(giveAmmo('main',1),/没有可转交/);
    first.vehicle.ammo=8;second.vehicle.ammo=32;
    reject(giveAmmo('main',1),/已满/);
    second.position.x=11;
    reject(giveAmmo('main',1),/靠近/);
    reject(giveAmmo('main',1,GARAGE_SECOND,'vehicle.first'),/靠近/);
});

test('S-E transfer leaves regular shells intact, with no access to fixed rental stocks',()=>{
    const {maps,save,first,second}=depotFixture();
    for(const car of [first.vehicle,second.vehicle]) {
        car.special='item.r01.impulse_bay';
        car.mountSlots=['mainGun','secondaryGun','special'];
        car.specialAmmo=car===second.vehicle?6:3;
    }
    const game=GameWorld.restore(maps,save);
    const result=send(game,giveAmmo('special',2));
    assert.ok(result.ok,result.error);
    const a=byId(result.snapshot,'vehicle.first').vehicle,b=byId(result.snapshot,GARAGE_SECOND).vehicle;
    assert.deepEqual([a.ammo,b.ammo,a.specialAmmo,b.specialAmmo],[8,30,1,8]);
    assert.ok(!send(game,giveAmmo('special',1)).ok);
    const {transferAmmo}=require('../.logic-build/simulation/systems/VehicleSystem');
    assert.match(transferAmmo(a,{...b,rental:true},'main',1).error,/租赁/);
    assert.match(transferAmmo({...b,rental:true},a,'main',1).error,/租赁/);
});

test('inventory follows its holder and rejects cross-type transfers, full bins and important discards', () => {
    const {maps,world}=fixture();
    for (const id of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId:id}).ok);
    const staged=structuredClone(world.snapshot());
    byId(staged,mechanic).actor.hp=16;
    const bag=byId(staged,'inventory.party').inventory;
    bag.items.push({instanceId:'move.heal',templateId:'item.heal'},
        {instanceId:'move.quest',templateId:'item.parts_list'});
    for(let i=0;i<8;i++) bag.items.push({instanceId:'full.'+i,templateId:'item.heal',ownerId:fighter});
    const game=GameWorld.restore(maps,staged);
    const transfer=ownerId=>send(game,{type:'Party',action:'moveItem',instanceId:'move.heal',ownerId});
    assert.equal(transfer(fighter).ok,false);
    assert.equal(transfer('vehicle.first').ok,false);
    assert.equal(send(game,{type:'Party',action:'discardItem',instanceId:'move.quest'}).ok,false);
    assert.ok(transfer(mechanic).ok);
    const equipped=game.snapshot();
    assert.equal(byId(equipped,'inventory.party').inventory.items.find(item=>item.instanceId==='move.heal').ownerId,mechanic);
    assert.deepEqual(GameWorld.restore(maps,equipped).snapshot(),equipped);
    assert.ok(send(game,{type:'Party',action:'useItem',instanceId:'move.heal'}).ok);
    assert.ok(byId(game.snapshot(),mechanic).actor.hp>16);
    assert.ok(send(game,{type:'Party',action:'discardItem',instanceId:'full.0'}).ok);
    assert.equal(byId(game.snapshot(),'inventory.party').inventory.items.some(item=>item.instanceId==='full.0'),false);
});

test('field supplies consume one item from the specified owner and treat only the selected travelling ally',()=>{
    const {maps,world}=fixture();
    for(const objectId of ['fixture.mechanic','fixture.fighter']) assert.ok(send(world,{type:'Party',action:'recruit',objectId}).ok);
    const staged=structuredClone(world.snapshot()), id='actor.protagonist';
    staged.heroName='阿岚';
    byId(staged,mechanic).actor.hp=51;
    byId(staged,fighter).actor.corrosion=2;
    byId(staged,'inventory.party').inventory.items=[
        {instanceId:'lead.kit',templateId:'item.heal'},
        {instanceId:'ally.kit',templateId:'item.heal',ownerId:fighter},
        {instanceId:'gel',templateId:'item.r01.buffer_gel',ownerId:mechanic},
    ];
    const game=GameWorld.restore(maps,staged), before=game.snapshot();
    const supplies=fieldSupplyRows(before,maps.r01_world);
    assert.deepEqual(supplies.filter(r=>r.name==='参丸').map(r=>[r.ownerId,r.count]),[[id,1],[fighter,1]]);
    const kit=supplies.find(r=>r.instanceId==='lead.kit');
    assert.equal(kit.ownerName,'阿岚');
    assert.equal(kit.targets.find(t=>t.id===id).enabled,false);
    assert.equal(kit.targets.find(t=>t.id===mechanic).detail,'HP 51 → 74');
    const use=(instanceId,targetId)=>send(game,{type:'Party',action:'useItem',instanceId,targetId});
    for(const target of [id,'vehicle.first','missing']) assert.equal(use('lead.kit',target).ok,false);
    assert.deepEqual(game.snapshot(),before);
    assert.ok(use('lead.kit',mechanic).ok);
    assert.equal(byId(game.snapshot(),mechanic).actor.hp,74);
    assert.equal(use('lead.kit',mechanic).ok,false);
    assert.ok(fieldPartyRows(game.snapshot()).some(row=>row.icon==='fighter' && /酸蚀 2/.test(row.warning)));
    assert.ok(use('gel',fighter).ok);
    assert.equal(byId(game.snapshot(),fighter).actor.corrosion,undefined);
    assert.deepEqual(byId(game.snapshot(),'inventory.party').inventory.items.map(i=>i.instanceId),['ally.kit']);
    assert.deepEqual(GameWorld.restore(maps,game.snapshot()).snapshot(),game.snapshot());
});

test('field supplies check the position of both vehicles and cap the reload before any stock changes',()=>{
    const {maps,world}=fixture();
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    const state=structuredClone(world.snapshot()), first='vehicle.first', lead=byId(state,'actor.protagonist');
    byId(state,first).position={...lead.position};
    const other=byId(state,GARAGE_SECOND);
    other.position={...lead.position,x:lead.position.x+1};
    const {vehicleAmmoCapacity}=require('../.logic-build/simulation/systems/VehicleSystem');
    const capacity=vehicleAmmoCapacity(other.vehicle);
    other.vehicle.ammo=capacity-1;
    const bag=byId(state,'inventory.party').inventory;
    bag.items=[{templateId:'item.shells',instanceId:'box'}];
    const action={type:'Party',action:'useItem',instanceId:'box',targetId:GARAGE_SECOND};
    for (const remote of [first,GARAGE_SECOND]) {
        const saved=structuredClone(state);byId(saved,remote).position.x=10;
        const game=GameWorld.restore(maps,saved), before=game.snapshot();
        assert.equal(send(game,action).ok,false);assert.deepEqual(game.snapshot(),before);
        assert.ok(!fieldSupplyRows(before,maps.r01_world).some(row=>row.targets.some(t=>t.id===GARAGE_SECOND)));
    }
    const game=GameWorld.restore(maps,state);
    const row=fieldSupplyRows(game.snapshot(),maps.r01_world).find(r=>r.instanceId==='box');
    assert.equal(row.targets.find(t=>t.id===GARAGE_SECOND).detail,'主炮 '+(capacity-1)+' → '+capacity+' 发');
    const result=send(game,action);assert.equal(result.ok,true,result.error);
    assert.equal(byId(result.snapshot,GARAGE_SECOND).vehicle.ammo,capacity);
    assert.equal(byId(result.snapshot,first).vehicle.ammo,byId(state,first).vehicle.ammo);
    assert.equal(byId(result.snapshot,'inventory.party').inventory.items.length,0);
});

test('a crew previews the maximum reachable seats before boarding and keeps a free car for the last person',()=>{
    const {maps,world}=fixture();
    for (const id of ['fixture.mechanic','fixture.fighter']) assert.ok(send(world,{type:'Party',action:'recruit',objectId:id}).ok);
    for (const action of ['purchase','rent']) assert.ok(send(world,{type:'Expedition',action,objectId:'facility.r01.vehicle'}).ok);
    const state=structuredClone(world.snapshot());
    const hero='actor.protagonist', tank='vehicle.first';
    for (const [id,x,y] of [[hero,4,5],[tank,4,5],[mechanic,4,6],[fighter,4,7],[GARAGE_SECOND,4,6],[GARAGE_RENTAL,5,6]])
        Object.assign(byId(state,id).position,{x,y});
    const play=GameWorld.restore(maps,state), before=play.snapshot();
    const orders=play.partyTravelChoices();
    const group=orders.find(o=>o.command.action==='formation');
    assert.deepEqual(group.changes,[{actorId:hero,vehicleId:tank},{actorId:mechanic,vehicleId:GARAGE_RENTAL},{actorId:fighter,vehicleId:GARAGE_SECOND}]);
    assert.ok(!orders.some(o=>o.command.memberId===fighter && o.command.vehicleId===GARAGE_RENTAL));
    const menu=fieldCrewOrders(before,maps.r01_world,orders);
    assert.equal(menu.rows[0].label,'全员登车');
    assert.match(menu.rows[0].detail,/机械师试验对象 → 工坊备车（租）/);
    assert.deepEqual(play.snapshot(),before);
    const result=send(play,group.command);
    assert.ok(result.ok,result.error);
    for (const {actorId,vehicleId} of group.changes) {
        assert.equal(byId(result.snapshot,actorId).driver.vehicleId,vehicleId);
        assert.equal(byId(result.snapshot,actorId).driver.mode,'drive');
        assert.deepEqual(byId(result.snapshot,actorId).position,byId(result.snapshot,vehicleId).position);
    }
    const restored=GameWorld.restore(maps,result.snapshot);
    const leave=restored.partyTravelChoices().find(o=>o.command.action==='formation');
    assert.equal(leave.command.mode,'walk');assert.equal(leave.changes.length,3);
    const next=send(restored,leave.command);
    assert.ok(next.ok,next.error);
    for (const {actorId,vehicleId} of group.changes) {
        assert.equal(byId(next.snapshot,actorId).driver.mode,'walk');
        assert.deepEqual(byId(next.snapshot,vehicleId).position,byId(result.snapshot,vehicleId).position);
    }
    const broken=structuredClone(state);
    damageVehiclePart(byId(broken,GARAGE_RENTAL).vehicle,'engine');
    damageVehiclePart(byId(broken,GARAGE_RENTAL).vehicle,'engine');
    const stuck=GameWorld.restore(maps,broken);
    const limited=stuck.partyTravelChoices();
    assert.equal(limited[0].changes.length,2);
    assert.ok(!limited.some(row=>row.changes.some(c=>c.vehicleId===GARAGE_RENTAL)));
    const partial=fieldCrewOrders(stuck.snapshot(),maps.r01_world,limited);
    assert.equal(partial.rows[0].label,'就近登车');
    assert.match(partial.rows[0].detail,/格斗家试验对象　步行/);
    assert.equal(send(stuck,{type:'Party',action:'assign',memberId:mechanic,vehicleId:GARAGE_RENTAL}).ok,false);
    assert.deepEqual(stuck.snapshot(),broken);
    const towed=structuredClone(state);
    byId(towed,hero).driver.towedVehicleId=GARAGE_SECOND;
    const towing=GameWorld.restore(maps,towed);
    assert.ok(!towing.partyTravelChoices().some(row=>row.changes.some(c=>c.vehicleId===GARAGE_SECOND)));
});

test('batch boarding uses available vehicles and batch disembarking keeps their parked locations', () => {
    const {maps,world}=fixture();
    for (const id of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId:id}).ok);
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    const staged=structuredClone(world.snapshot());
    const lead=byId(staged,'actor.protagonist');
    for (const id of [mechanic,fighter]) byId(staged,id).position={...lead.position};
    byId(staged,GARAGE_SECOND).position={...lead.position,x:lead.position.x+1};
    const game=GameWorld.restore(maps,staged);
    const form=mode=>send(game,{type:'Party',action:'formation',mode});
    const mounted=form('drive');
    assert.ok(mounted.ok,mounted.error);
    assert.equal(byId(mounted.snapshot,'actor.protagonist').driver.mode,'drive');
    assert.equal(byId(mounted.snapshot,mechanic).driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(mounted.snapshot,fighter).driver.mode,'walk');
    assert.deepEqual(GameWorld.restore(maps,mounted.snapshot).snapshot(),mounted.snapshot);
    const parked=byId(mounted.snapshot,GARAGE_SECOND).position;
    const foot=form('walk');
    assert.ok(foot.ok,foot.error);
    assert.equal(byId(foot.snapshot,mechanic).driver.mode,'walk');
    assert.equal(byId(foot.snapshot,'actor.protagonist').driver.mode,'walk');
    assert.deepEqual(byId(foot.snapshot,GARAGE_SECOND).position,parked);
});

test('the mechanic repairs a damaged part once, and carrying a fallen companion enables aid', () => {
    const {maps,world}=fixture();
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.fighter'}).ok);
    const state=structuredClone(world.snapshot());
    const injury=byId(state,fighter);
    injury.partyMember.recovery='down'; injury.actor.hp=0;
    injury.position=injury.partyMember.home;
    const tank=byId(state,'vehicle.first');
    damageVehiclePart(tank.vehicle,'control');
    damageVehiclePart(tank.vehicle,'engine');
    damageVehiclePart(tank.vehicle,'engine');
    byId(state,'inventory.party').inventory.items.push({instanceId:'fixture.scrap',templateId:'item.scrap'},
        {instanceId:'fixture.tools',templateId:'item.r01.repair_kit'});
    const play=GameWorld.restore(maps,state);
    assert.equal(send(play,{type:'Party',action:'service',vehicleId:'vehicle.first',slot:'engine',toolId:'fixture.tools'}).ok,false);
    assert.ok(send(play,{type:'Party',action:'service',vehicleId:'vehicle.first',slot:'control',toolId:'fixture.tools'}).ok);
    assert.equal(vehiclePartCondition(byId(play.snapshot(),'vehicle.first').vehicle,'control'),undefined);
    assert.deepEqual(byId(play.snapshot(),'inventory.party').inventory.items.filter(item=>item.instanceId.startsWith('fixture.')),
        [{instanceId:'fixture.scrap',templateId:'item.scrap'}]);
    assert.equal(send(play,{type:'Party',action:'revive',objectId:'fixture.aid'}).ok,false);
    assert.ok(send(play,{type:'Party',action:'carry',memberId:fighter}).ok);
    assert.ok(send(play,{type:'Party',action:'revive',objectId:'fixture.aid'}).ok);
    const revived=byId(play.snapshot(),fighter);
    assert.equal(revived.actor.hp,revived.actor.maxHp);
    assert.equal(revived.partyMember.recovery,undefined);
});

test('group boarding remembers a parked line through reload, but stops at a gap, a broken car or a tow',()=>{
    const {maps,world}=fixture();
    for (const objectId of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId}).ok);
    for (const action of ['purchase','rent'])
        assert.ok(send(world,{type:'Expedition',action,objectId:'facility.r01.vehicle'}).ok);
    const hero='actor.protagonist', first='vehicle.first', state=structuredClone(world.snapshot());
    for(const [actorId,vehicleId,y] of [[hero,first,5],[mechanic,GARAGE_RENTAL,6],[fighter,GARAGE_SECOND,7]]) {
        const actor=byId(state,actorId);
        Object.assign(actor.driver,{mode:'drive',vehicleId});
        Object.assign(actor.position,{x:4,y});
        byId(state,vehicleId).position={...actor.position};
    }
    const parked=send(GameWorld.restore(maps,state),{type:'Party',action:'formation',mode:'walk'});
    assert.ok(parked.ok,parked.error);
    const walking=structuredClone(parked.snapshot);
    for(const id of [mechanic,fighter]){
        assert.equal(byId(walking,id).driver.vehicleId,'');
        byId(walking,id).position={...byId(walking,hero).position};
    }
    const restored=GameWorld.restore(maps,walking);
    const opts=restored.partyTravelChoices(), all=opts.find(o=>o.command.mode==='drive');
    assert.equal(fieldCrewOrders(restored.snapshot(),maps.r01_world,opts).rows[0].label,'全员登车');
    assert.deepEqual(all.changes.map(m=>[m.actorId,m.vehicleId]),
        [[hero,first],[mechanic,GARAGE_RENTAL],[fighter,GARAGE_SECOND]]);
    const alone=send(restored,{type:'Party',action:'assign',memberId:fighter,vehicleId:GARAGE_SECOND});
    assert.equal(alone.ok,false,'only a group order can follow a row of parked vehicles');
    const result=send(restored,all.command);
    assert.ok(result.ok,result.error);
    for(const {actorId,vehicleId} of all.changes){
        assert.equal(byId(result.snapshot,actorId).driver.vehicleId,vehicleId);
        assert.deepEqual(byId(result.snapshot,actorId).position,byId(result.snapshot,vehicleId).position);
    }
    for(const variant of ['gap','broken','tow','other driver']){
        const parked=structuredClone(walking);
        if(variant==='gap')byId(parked,GARAGE_SECOND).position.y++;
        if(variant==='broken')for(let i=0;i<2;i++)damageVehiclePart(byId(parked,GARAGE_RENTAL).vehicle,'engine');
        if(variant==='tow')byId(parked,hero).driver.towedVehicleId=GARAGE_SECOND;
        if(variant==='other driver'){
            byId(parked,mechanic).position={...byId(parked,GARAGE_SECOND).position};
            Object.assign(byId(parked,mechanic).driver,{mode:'drive',vehicleId:GARAGE_SECOND});
        }
        const choices=GameWorld.restore(maps,parked).partyTravelChoices();
        assert.ok(!choices.some(o=>o.changes.some(c=>c.vehicleId===GARAGE_SECOND && o.command.mode==='drive')),variant);
    }
    const malformed=structuredClone(walking);
    byId(malformed,mechanic).partyMember.lastVehicleId=[];
    assert.throws(()=>GameWorld.restore(maps,malformed),/Invalid party member/);
});

test('engine repair requires rank 8 for a breakdown, persists across saves, and never clears chassis wear',()=>{
    const {fieldRepairOptions}=require('../.logic-build/simulation/systems/PartySystem');
    const {maps,world}=fixture();
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    const staged=structuredClone(world.snapshot()),vehicleId='vehicle.first';
    const crew=byId(staged,mechanic).actor, tank=byId(staged,vehicleId).vehicle;
    Object.assign(crew,{level:6,experience:750});
    crew.proficiency.repair=100;
    damageVehiclePart(tank,'engine');
    damageVehiclePart(tank,'engine');
    const bag=s=>byId(s,'inventory.party').inventory.items;
    const toolId='fixture.board',box='fixture.box';
    bag(staged).push({instanceId:toolId,templateId:'item.r01.repair_kit'},{instanceId:box,templateId:'item.fc.b0'});
    const row=(game,id)=>fieldRepairOptions(game.snapshot(),maps.r01_world,id).find(r=>r.command.slot==='engine');
    const low=GameWorld.restore(maps,staged), locked=row(low,toolId);
    assert.equal(locked.enabled,false);
    assert.match(locked.detail,/维修等级 8，当前 7/);
    assert.equal(send(low,locked.command).ok,false);
    assert.deepEqual(bag(low.snapshot()),bag(staged));
    assert.deepEqual(byId(low.snapshot(),mechanic).actor,crew);
    crew.proficiency.repair=112;
    const high=GameWorld.restore(maps,staged), enabled=row(high,toolId);
    assert.equal(enabled.enabled,true);
    assert.match(enabled.detail,/大破 → 破损.*\n.*花板/);
    const first=send(high,enabled.command);
    assert.ok(first.ok,first.error);
    assert.equal(bag(first.snapshot).some(i=>i.instanceId===toolId),false);
    const restored=GameWorld.restore(maps,first.snapshot);
    const engine=game=>vehiclePartCondition(byId(game.snapshot(),vehicleId).vehicle,'engine');
    assert.equal(engine(restored),'damaged');
    assert.equal(byId(restored.snapshot(),mechanic).actor.proficiency.repair,124);
    assert.match(row(restored,box).detail,/破损 → 正常.*\n.*可重复/);
    assert.ok(send(restored,row(restored,box).command).ok);
    assert.equal(engine(restored),undefined);
    assert.deepEqual(byId(restored.snapshot(),mechanic).actor,{...crew,proficiency:{...crew.proficiency,repair:136}});
    assert.ok(bag(restored.snapshot()).some(i=>i.instanceId===box));
    const after=byId(restored.snapshot(),vehicleId).vehicle;
    assert.deepEqual([after.sp,after.ammo],[tank.sp,tank.ammo]);
    tank.wear=40;
    const worn=GameWorld.restore(maps,staged);
    assert.equal(row(worn,box).enabled,false);
    assert.match(row(worn,box).detail,/工坊/);
    assert.equal(send(worn,row(worn,box).command).ok,false);
    assert.equal(engine(worn),'broken');
});

test('late recruits have the same HP and experience as companions who earned the levels on the road',()=>{
    const {maps,world}=fixture();
    const {advanceExperience}=require('../.logic-build/simulation/ActorProgression');
    const state=structuredClone(world.snapshot());
    Object.assign(byId(state,'actor.protagonist').actor,{level:7,experience:1050});
    const party=GameWorld.restore(maps,state);
    for(const role of ['mechanic','fighter']){
        assert.ok(send(party,{type:'Party',action:'recruit',objectId:'fixture.'+role}).ok);
        const {id,maxHp,drivingTalent,footTalent}=chapterProgress.partyMembers[role];
        const trained={level:1,hp:maxHp,maxHp,experience:0,drivingTalent,footTalent,proficiency:startingProficiency(role)};
        advanceExperience(trained,750);
        assert.deepEqual(byId(party.snapshot(),id).actor,trained);
        assert.deepEqual(byId(GameWorld.restore(maps,party.snapshot()).snapshot(),id).actor,trained);
    }
});

test('boarding previews use the prospective driver and flag empty or disabled mounts without a phantom fallback gun',()=>{
    const {fieldMountedFirepower}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');
    const {world}=fixture();
    const vehicle={...byId(world.snapshot(),'vehicle.first').vehicle,mainGun:'item.fc.53',ammo:8,
        secondaryGun:'item.machine_gun',special:'item.fc.5c',specialAmmo:5};
    const actor={level:6,footTalent:1,drivingTalent:2,hp:110,maxHp:110,proficiency:{...startingProficiency(),driving:skillThreshold(11)}};
    assert.equal(fieldMountedFirepower(vehicle,actor),'驾驶 +17%　主炮 912　副炮 70　S-E 725');
    assert.equal(fieldMountedFirepower(vehicle,{...actor,proficiency:{...startingProficiency('mechanic'),driving:skillThreshold(8)}},'mechanic'),'驾驶 +8%　主炮 842　副炮 64　S-E 669');
    assert.equal(fieldMountedFirepower(vehicle,{...actor,drivingTalent:0,proficiency:{...startingProficiency('fighter'),driving:skillThreshold(6)}},'fighter'),'驾驶 +6%　主炮 826　副炮 63　S-E 657');
    assert.equal(fieldMountedFirepower({...vehicle,ammo:0,secondaryGun:null,partDamage:{special:'broken'}},actor),
        '驾驶 +17%　主炮 无弹　S-E 大破');
    assert.equal(fieldMountedFirepower({...vehicle,mainGun:null,secondaryGun:null,special:null},actor),
        '驾驶 +17%　未装武器');
});

test('legacy saves convert existing ranks once and keep even unusually low or high proficiency on later loads',()=>{
    const {world,maps}=fixture(),hero='actor.protagonist';
    for(const role of ['mechanic','fighter']) assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.'+role}).ok);
    const old=structuredClone(world.snapshot());
    for(const id of [hero,mechanic,fighter]) delete byId(old,id).actor.proficiency;
    const loaded=structuredClone(GameWorld.restore(maps,old).snapshot());
    for(const id of [hero,mechanic,fighter]){
        const {level,drivingTalent,footTalent}=byId(old,id).actor;
        const expected={
            driving:skillThreshold(level+drivingTalent+(id===hero?Math.ceil(level/2):0)),
            repair:skillThreshold(id===mechanic?level+2:1+Math.floor((level-1)/3)),
            combat:skillThreshold(level+footTalent+(id===fighter?Math.ceil(level/2):0))
        };
        assert.deepEqual(byId(loaded,id).actor,{...byId(old,id).actor,proficiency:expected});
        byId(loaded,id).actor.proficiency={driving:0,repair:19404,combat:101};
    }
    const saved=GameWorld.restore(maps,loaded).snapshot();
    for(const id of [hero,mechanic,fighter]) assert.deepEqual(byId(saved,id).actor,byId(loaded,id).actor);
});
test('invalid or partial skill tracks are rejected for all members instead of turning into free levels',()=>{
    const {world,maps}=fixture();
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    for(const id of ['actor.protagonist',mechanic]){
        for(const xp of [null,[],{driving:4,combat:5},{...startingProficiency(),extra:1},
            ...[-1,1.5,19405,'20'].map(repair=>({...startingProficiency(),repair}))]){
            const save=structuredClone(world.snapshot());
            byId(save,id).actor.proficiency=xp;
            assert.throws(()=>GameWorld.restore(maps,save),/Invalid profession experience/);
        }
    }
});

test('nearby cargo fits a companion tank directly, with pilot attack, per-gun ammo, and no transfer of the lead vehicle',()=>{
    const {vehicleInventoryAction,vehiclePilot,vehicleWeaponRating}=require('../.logic-build/simulation/ChapterServices');
    const {world,maps}=fixture(), map=maps.r01_world;
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    assert.ok(send(world,{type:'Party',action:'assign',memberId:mechanic,vehicleId:GARAGE_SECOND}).ok);
    const s=structuredClone(world.snapshot()), hero='actor.protagonist', lead='vehicle.first';
    const bag=save=>byId(save,'inventory.party').inventory, second=save=>byId(save,GARAGE_SECOND).vehicle;
    const instanceId='ranger.55.partial';
    bag(s).items.push({templateId:'item.r01.long_cannon',ownerId:GARAGE_SECOND,instanceId,mainAmmo:11},
        {templateId:'item.r01.long_cannon',ownerId:GARAGE_SECOND,instanceId:'ranger.55.empty',mainAmmo:0},
        {templateId:'item.r01.carbine',instanceId:'hero.personal'});
    second(s).storedMounts={mainGun:'ranger.45'};
    const w=GameWorld.restore(maps,s),before=w.snapshot();
    const preview=vehicleInventoryAction(before,map,GARAGE_SECOND,instanceId);
    assert.ok(preview.enabled);
    assert.match(preview.preview,/基础攻击 80 → 120.*主炮弹 8\/32 → 11\/32\n机械师试验对象驾驶 \+3%　82 → 123/);
    assert.match(vehicleInventoryAction(before,map,GARAGE_SECOND,'ranger.55.empty').preview,/→ 0\/32/);
    assert.equal(vehicleInventoryAction(before,map,lead,instanceId),undefined);
    for(const bad of [{vehicleId:lead},{vehicleId:mechanic},{vehicleId:'none'},{instanceId:'hero.personal'}]){
        assert.equal(send(w,{...preview.command,...bad}).ok,false);
        assert.deepEqual(w.snapshot(),before);
    }
    const fit=send(w,preview.command);
    assert.ok(fit.ok,fit.error);
    const after=GameWorld.restore(maps,fit.snapshot).snapshot();
    for(const id of [hero,mechanic,lead]) assert.deepEqual(byId(after,id),byId(before,id));
    assert.deepEqual(bag(after).equippedIds,bag(before).equippedIds);
    assert.equal(bag(after).money,bag(before).money);
    assert.equal(second(after).storedMounts.mainGun,instanceId);
    assert.deepEqual([second(after).mainGun,second(after).ammo],['item.r01.long_cannon',11]);
    assert.deepEqual(bag(after).items.find(i=>i.instanceId==='ranger.45'),
        {templateId:'item.first_main_gun',instanceId:'ranger.45',mainAmmo:8,ownerId:GARAGE_SECOND});
    assert.equal(bag(after).items.find(i=>i.instanceId==='ranger.55.empty').mainAmmo,0);
    assert.equal(send(w,preview.command).ok,false);
    const parker=structuredClone(after), member=byId(parker,mechanic);
    member.driver.mode='walk';member.driver.vehicleId='';member.partyMember.lastVehicleId=GARAGE_SECOND;
    const pilot=vehiclePilot(parker,GARAGE_SECOND);
    assert.equal(pilot.name,'机械师试验对象');assert.equal(pilot.seated,false);
    assert.equal(vehicleWeaponRating(second(parker),'mainGun',pilot).attack,123);
    member.partyMember.recovery='down';member.actor.hp=0;
    assert.equal(vehiclePilot(parker,GARAGE_SECOND).name,parker.heroName||'主角');
    assert.equal(vehicleWeaponRating(second(parker),'special',pilot),undefined);
});

test('field fitting refuses remote vehicle access and stale armor changes, including when driving another car',()=>{
    const {vehicleInventoryAction}=require('../.logic-build/simulation/ChapterServices');
    const {world,maps}=fixture(), map=maps.r01_world;
    assert.ok(send(world,{type:'Expedition',action:'purchase',objectId:'facility.r01.vehicle'}).ok);
    const s=structuredClone(world.snapshot()),target=byId(s,GARAGE_SECOND),leader=byId(s,'actor.protagonist');
    leader.driver.mode='drive';byId(s,'vehicle.first').position={...leader.position};
    const instanceId='ranger.heavy';
    byId(s,'inventory.party').inventory.items.push({instanceId,ownerId:GARAGE_SECOND,templateId:'item.r01.long_cannon',mainAmmo:9});
    target.vehicle.sp=target.vehicle.maxSp;
    const entry=vehicleInventoryAction(s,map,GARAGE_SECOND,instanceId);
    const approved=entry.armorOption.command;
    assert.deepEqual(approved.armorChange,{vehicleId:GARAGE_SECOND,fromSp:495,toSp:455});
    for(const variant of ['unconfirmed','location','sp','wrongTank','rental']){
        const altered=structuredClone(s), car=byId(altered,GARAGE_SECOND);
        let command=approved;
        if(variant==='unconfirmed')command=entry.command;
        if(variant==='location'){car.position.x=10;assert.equal(vehicleInventoryAction(altered,map,GARAGE_SECOND,instanceId),undefined);}
        if(variant==='sp')car.vehicle.sp-=1;
        if(variant==='wrongTank')command={...approved,armorChange:{...approved.armorChange,vehicleId:'vehicle.first'}};
        if(variant==='rental'){
            car.vehicle.rental=true;
            assert.match(vehicleInventoryAction(altered,map,GARAGE_SECOND,instanceId).unavailableReason,/出租/);
            continue;
        }
        const w=GameWorld.restore(maps,altered),before=w.snapshot();
        assert.equal(send(w,command).ok,false,variant);
        assert.deepEqual(w.snapshot(),before);
    }
    const w=GameWorld.restore(maps,s),fit=send(w,approved);
    assert.ok(fit.ok,fit.error);
    assert.equal(byId(fit.snapshot,GARAGE_SECOND).vehicle.sp,455);
    assert.deepEqual(byId(fit.snapshot,'vehicle.first').vehicle,byId(s,'vehicle.first').vehicle);
});

test('fighter comparison uses the same attack for list, field details and equipped actor',()=>{
    const {battleEquipmentOptions}=require('../.logic-build/simulation/ChapterServices');
    const {personalAttack}=require('../.logic-build/simulation/systems/VehicleSystem');
    const {world,maps}=fixture();
    for(const role of ['mechanic','fighter']) assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.'+role}).ok);
    const s=structuredClone(world.snapshot()), id='fighter.carbine';
    byId(s,'inventory.party').inventory.items.push({templateId:'item.r01.carbine',instanceId:id,ownerId:fighter});
    const w=GameWorld.restore(maps,s), from=personalAttack(byId(s,fighter).actor,'fighter');
    const row=battleEquipmentOptions(w.snapshot(),fighter).find(r=>r.command.instanceId===id);
    const fit=send(w,{type:'Party',action:'loadout',memberId:fighter,gear:row.command});
    assert.ok(fit.ok,fit.error);
    const to=personalAttack(byId(fit.snapshot,fighter).actor,'fighter');
    assert.ok(row.label.includes('攻击 '+from+'→'+to),row.label);
    assert.ok(row.preview.includes('攻击 '+from+' → '+to),row.preview);
    assert.ok(to>personalAttack(byId(fit.snapshot,fighter).actor));
    const off=battleEquipmentOptions(fit.snapshot,fighter).find(r=>r.command.action==='unequip');
    assert.ok(off.label.includes('攻击 '+to+'→'+from),off.label);
});

function parkedCrew() {
    const {maps,world}=fixture();
    for (const objectId of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId}).ok);
    for (const action of ['purchase','rent'])
        assert.ok(send(world,{type:'Expedition',action,objectId:'facility.r01.vehicle'}).ok);
    const state=structuredClone(world.snapshot()), hero='actor.protagonist',first='vehicle.first';
    const point=(x,y)=>({x,y,facing:'north',mapId:'r01_world'});
    for (const [id,x,y] of [[hero,4,5],[first,4,5],[mechanic,4,6],[fighter,4,7],[GARAGE_SECOND,5,5],[GARAGE_RENTAL,3,5]])
        byId(state,id).position=point(x,y);
    state.heroName='灰雀';
    byId(state,hero).actor.weapon='item.r01.carbine';
    byId(state,'inventory.party').inventory.equippedIds={weapon:'hero.carbine',mainGun:'first.gun'};
    Object.assign(byId(state,GARAGE_SECOND).vehicle,{storedMounts:{mainGun:'ranger.gun'},mainGun:'item.r01.long_cannon',ammo:11,maxSp:455});
    Object.assign(state.flags,{R01_FIRST_TANK:true,R01_HUNTER_START:true,R01_HUNTER_BOARDED:true});
    return {maps,state,hero,first,point};
}

test('side-by-side vehicles stay put on solo and group boarding and merge into a single file one cell at a time',()=>{
    for (const hunter of [true,false]) {
        const {maps,state,hero,first,point}=parkedCrew();
        if (!hunter) delete state.flags.R01_HUNTER_START;
        const ids=[first,GARAGE_SECOND,GARAGE_RENTAL];
        const game=GameWorld.restore(maps,state);
        const cars=s=>ids.map(id=>byId(s,id).position);
        const act=cmd=>{const r=send(game,cmd);assert.ok(r.ok,r.error);return r.snapshot};
        const original=cars(state);
        const assign=vehicleId=>act({type:'Party',action:'assign',memberId:mechanic,vehicleId});
        assert.deepEqual(cars(assign(GARAGE_SECOND)),original);
        assert.deepEqual(byId(game.snapshot(),mechanic).position,point(5,5));
        assert.deepEqual(cars(assign('')),original);
        assert.deepEqual(byId(game.snapshot(),mechanic).position,point(5,5));
        const ride=mode=>act({type:'Party',action:'formation',mode});
        assert.deepEqual(cars(ride('drive')),original);
        assert.deepEqual(cars(ride('walk')),original);
        assert.deepEqual(cars(ride('drive')),original);
        assert.deepEqual(cars(act({type:'Wait'})),original);
        for (const direction of ['north','north','east','north']) {
            const before=cars(game.snapshot()), after=act({type:'Move',direction}), positions=cars(after);
            for(const [i,id] of [hero,mechanic,fighter].entries()){
                const {x,y}=positions[i];
                assert.ok(Math.abs(x-before[i].x)+Math.abs(y-before[i].y)<=1,id+' skipped a tile');
                assert.deepEqual(byId(after,id).position,positions[i]);
            }
            assert.equal(new Set(positions.map(p=>p.x+','+p.y)).size,3);
            assert.deepEqual(GameWorld.restore(maps,after).snapshot(),after);
        }
    }
});

test('driver exchange keeps ammo, mounts, cargo, HP and skills with their owners and remembers the new seats',()=>{
    const {maps,state,hero,first}=parkedCrew(), game=GameWorld.restore(maps,state);
    const form=(world,mode)=>send(world,{type:'Party',action:'formation',mode}).snapshot;
    const before=form(game,'drive'), bag=s=>byId(s,'inventory.party').inventory;
    const orders=game.partyTravelChoices(), choices=fieldCrewOrders(before,maps.r01_world,orders,mechanic);
    const swap=choices.rows.find(row=>row.command?.otherId===hero);
    assert.equal(swap.label,'与灰雀换车');
    assert.match(swap.detail,/→ 归途　主炮 88 → 82\n灰雀 → 巡路车　主炮 123 → 132/);
    const r=send(game,swap.command);assert.ok(r.ok,r.error);
    const after=r.snapshot;
    assert.equal(byId(after,hero).driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(after,mechanic).driver.vehicleId,first);
    for(const id of [hero,mechanic,fighter]) {
        const unit=byId(after,id);
        assert.deepEqual(unit.actor,byId(before,id).actor);
        assert.deepEqual(unit.position,byId(after,unit.driver.vehicleId).position);
    }
    for(const id of [first,GARAGE_SECOND,GARAGE_RENTAL]){
        const physical=s=>{const car=structuredClone(byId(s,id));delete car.vehicle.storedMounts;return car};
        assert.deepEqual(physical(after),physical(before));
    }
    assert.deepEqual(bag(after),{...bag(before),equippedIds:{weapon:'hero.carbine',mainGun:'ranger.gun'}});
    assert.deepEqual(byId(after,first).vehicle.storedMounts,{mainGun:'first.gun'});
    assert.equal(byId(after,GARAGE_SECOND).vehicle.storedMounts,undefined);
    assert.equal(send(game,swap.command).ok,false,'stale or double selection');
    assert.deepEqual(game.snapshot(),after);
    const restored=GameWorld.restore(maps,after);
    const companionSwap=restored.partyTravelChoices().find(o=>o.command.memberId===mechanic && o.command.otherId===fighter);
    const both=send(restored,companionSwap.command);assert.ok(both.ok,both.error);
    assert.deepEqual(bag(both.snapshot),bag(after));
    assert.deepEqual(byId(both.snapshot,hero),byId(after,hero));
    const parked=form(restored,'walk');
    const w=GameWorld.restore(maps,parked), again=form(w,'drive');
    assert.equal(byId(again,mechanic).driver.vehicleId,GARAGE_RENTAL);
    assert.equal(byId(again,fighter).driver.vehicleId,first);
    assert.equal(byId(again,hero).driver.vehicleId,GARAGE_SECOND);
    const moved=send(w,{type:'Move',direction:'north'}).snapshot;
    for (const id of [hero,mechanic,fighter]) {
        const a=byId(again,id).position, b=byId(moved,id).position;
        assert.equal(Math.abs(a.x-b.x)+Math.abs(a.y-b.y),1);
    }
    assert.deepEqual(GameWorld.restore(maps,moved).snapshot(),moved);
});

test('driver exchange refuses a separated convoy, broken engine, tow and stale pilot without moving a car',()=>{
    const {maps,state,hero,first,point}=parkedCrew();
    const game=GameWorld.restore(maps,state);
    const riding=send(game,{type:'Party',action:'formation',mode:'drive'}).snapshot;
    const order=game.partyTravelChoices().find(o=>o.command.memberId===mechanic && o.command.otherId===hero).command;
    for (const reason of ['gap','damage','tow','on foot','stale']) {
        const s=structuredClone(riding);
        if(reason==='gap') for(const id of [mechanic,GARAGE_SECOND]) byId(s,id).position=point(8,5);
        if(reason==='damage') byId(s,first).vehicle.partDamage={engine:'broken'};
        if(reason==='tow' || reason==='on foot') {
            Object.assign(byId(s,mechanic).driver,{mode:'walk',vehicleId:''});
            if(reason==='tow') byId(s,hero).driver.towedVehicleId=GARAGE_SECOND;
        }
        const w=GameWorld.restore(maps,s), before=w.snapshot();
        const command=reason==='stale' ? {...order,otherVehicleId:GARAGE_RENTAL} : order;
        assert.ok(!w.partyTravelChoices().some(row=>JSON.stringify(row.command)===JSON.stringify(command)),reason);
        assert.equal(send(w,command).ok,false,reason);
        assert.deepEqual(w.snapshot(),before);
    }
});

function crewBattle() {
    const {startBattle}=require('../.logic-build/simulation/systems/BattleSystem');
    const {maps,state,hero,first}=parkedCrew();
    byId(state,'inventory.party').inventory.items.push({ownerId:mechanic,templateId:'item.r01.carbine',instanceId:'mechanic.gun'});
    const game=GameWorld.restore(maps,state), snapshot=()=>game.snapshot();
    assert.ok(send(game,{type:'Party',action:'formation',mode:'drive'}).ok);
    assert.equal(byId(snapshot(),mechanic).driver.vehicleId,GARAGE_SECOND);
    startBattle(game.ecs,game.state,'encounter.r01.forest','random',null,'battle.bg.r01.forest',()=>{},undefined,[{definitionId:'jaw',hp:1}]);
    const targetId=snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit.unitId;
    const resolved=[];
    function act(action) {
        const battle=snapshot().battle;
        const result=send(game,{type:'BattleAction',battleId:battle.id,action:{...action,actorId:battle.activeMemberId}});
        assert.ok(result.ok,result.error);
        resolved.push(...result.events.filter(e=>e.type==='BattleActionResolved').map(e=>e.data));
        return result.snapshot;
    }
    function finish(){
        for(let i=0;i<12 && snapshot().battle.phase==='command';i++)
            act(snapshot().battle.activeMemberId===hero ? {type:'Attack',weapon:'main',targetId} : {type:'Defend'});
        assert.equal(snapshot().battle.outcome,'victory');
        const result=send(game,{type:'FinishBattle',battleId:snapshot().battle.id});
        assert.ok(result.ok,result.error);
        return result.snapshot;
    }
    return {snapshot,act,finish,maps,hero,first,targetId,resolved};
}

test('a companion who ends combat on foot can save, reload and take the same vehicle without losing its mounts',()=>{
    const {act,finish,maps,hero,first}=crewBattle();
    act({type:'Defend'});
    act({type:'ChangeTravelMode',mode:'walk'});
    const mid=act({type:'Defend'});
    assert.equal(byId(mid,mechanic).driver.vehicleId,GARAGE_SECOND);
    const end=finish();
    assert.deepEqual(byId(end,mechanic).driver,{actorId:mechanic,mode:'walk',vehicleId:''});
    assert.equal(byId(end,mechanic).partyMember.lastVehicleId,GARAGE_SECOND);
    assert.equal(byId(end,hero).driver.vehicleId,first);
    const game=GameWorld.restore(maps,end);
    const order=game.partyTravelChoices().find(row=>row.command.memberId===mechanic && row.command.vehicleId===GARAGE_SECOND);
    assert.ok(order);
    const result=send(game,order.command);
    assert.ok(result.ok,result.error);
    const s=GameWorld.restore(maps,result.snapshot).snapshot();
    assert.equal(byId(s,mechanic).driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(s,mechanic).driver.mode,'drive');
    assert.equal(byId(s,GARAGE_SECOND).vehicle.ammo,11);
    assert.deepEqual(byId(s,GARAGE_SECOND).vehicle.storedMounts,{mainGun:'ranger.gun'});
    assert.deepEqual(byId(s,'inventory.party').inventory.equippedIds,byId(mid,'inventory.party').inventory.equippedIds);
});

test('only stale, verifiable post-battle walking reservations are repaired on restore',()=>{
    const {act,finish,maps}=crewBattle();
    act({type:'Defend'});
    act({type:'ChangeTravelMode',mode:'walk'});
    act({type:'Defend'});
    const old=structuredClone(finish());
    byId(old,mechanic).driver.vehicleId=GARAGE_SECOND;
    for(const hasLast of [true,false]) {
        if (!hasLast) delete byId(old,mechanic).partyMember.lastVehicleId;
        const loaded=GameWorld.restore(maps,old).snapshot();
        assert.equal(byId(old,mechanic).driver.vehicleId,GARAGE_SECOND);
        assert.equal(byId(loaded,mechanic).driver.vehicleId,'');
        assert.equal(byId(loaded,mechanic).partyMember.lastVehicleId,GARAGE_SECOND);
        assert.deepEqual(GameWorld.restore(maps,loaded).snapshot(),loaded);
    }
    for(const issue of ['missing','contradiction','no-battle','occupied']) {
        const bad=structuredClone(old), tech=byId(bad,mechanic);
        if(issue==='missing') tech.driver.vehicleId='vehicle.unknown';
        if(issue==='contradiction') tech.partyMember.lastVehicleId=GARAGE_RENTAL;
        if(issue==='no-battle') bad.committedBattleIds=[];
        if(issue==='occupied') Object.assign(tech.driver,{mode:'drive',vehicleId:GARAGE_RENTAL});
        assert.throws(()=>GameWorld.restore(maps,bad),/companion (on foot|driver link)/,issue);
    }
});

test('combat boarding preview uses the active actor and tank, undo spends no ammo and boarding again retains the seat',()=>{
    const {BattleMenu}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleMenu.ts');
    const {personalAttack,mountedAttack}=require('../.logic-build/simulation/systems/VehicleSystem');
    const {act,snapshot,finish,maps,targetId}=crewBattle();
    const boarding=s=>{
        const menu=new BattleMenu(true);
        menu.observe(s);
        menu.choose('auxiliary',s,true);
        menu.choose('boarding',s,true);
        return menu.view(s,true);
    };
    const driving=act({type:'Defend'}), foot=boarding(driving);
    assert.equal(foot.entries[0].id,'disembark');
    assert.match(foot.entries[0].detail,/HP 74\/74.*耗 1 回合/);
    assert.ok(foot.context.includes('攻击 '+personalAttack(byId(driving,mechanic).actor,'mechanic')));
    for(const action of [{type:'Attack',weapon:'main',targetId},{type:'ChangeTravelMode',mode:'walk'}]){
        const queued=act(action);
        assert.equal(queued.battle.activeMemberId,fighter);
        const undo=act({type:'UndoOrder',previousId:mechanic,round:queued.battle.round});
        assert.equal(undo.battle.activeMemberId,mechanic);
        assert.equal(byId(undo,mechanic).driver.mode,'drive');
        assert.equal(byId(undo,GARAGE_SECOND).vehicle.ammo,11);
    }
    act({type:'ChangeTravelMode',mode:'walk'});
    act({type:'Defend'});
    const walking=act({type:'Defend'}), board=boarding(walking);
    assert.equal(board.entries[0].id,'board');
    assert.ok(board.entries[0].enabled);
    assert.match(board.entries[0].detail,/SP .*普通弹 ×11.*耗 1 回合/);
    assert.ok(board.context.includes('主炮 '+mountedAttack(byId(walking,GARAGE_SECOND).vehicle,'main',byId(walking,mechanic).actor,'mechanic')));
    const bare=structuredClone(walking);
    Object.assign(byId(bare,GARAGE_SECOND).vehicle,{sp:0,ammo:0});
    assert.match(boarding(bare).entries[0].detail,/装甲已耗尽/);
    assert.match(boarding(bare).context,/弹/);
    act({type:'ChangeTravelMode',mode:'drive'});
    act({type:'Defend'});
    assert.equal(byId(snapshot(),mechanic).driver.mode,'drive');
    const loaded=GameWorld.restore(maps,finish()).snapshot();
    assert.equal(byId(loaded,mechanic).driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(loaded,GARAGE_SECOND).vehicle.ammo,11);
});

test('after dismounting, equipping and firing on the same turn trains combat without touching cannon ammo or driving rank',()=>{
    const {BattleMenu}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleMenu.ts');
    const {act,finish,maps,targetId,resolved}=crewBattle();
    act({type:'Defend'});
    act({type:'ChangeTravelMode',mode:'walk'});
    act({type:'Defend'});
    const before=act({type:'Defend'}), menu=new BattleMenu(true);
    menu.observe(before);
    menu.choose('loadout',before,true);
    const armed=act(menu.choose('equip:mechanic.gun',before,true));
    assert.equal(armed.battle.round,before.battle.round);
    assert.equal(armed.battle.activeMemberId,mechanic);
    menu.observe(armed);
    menu.choose('back',armed,true);
    assert.match(menu.view(armed,true).entries.find(row=>row.id==='attack').hint,/短枪/);
    act({type:'Attack',weapon:'personal',targetId});
    act({type:'Defend'});
    const shot=resolved.find(event=>event.actorId===mechanic && event.kind==='attack');
    assert.equal(shot.personalWeaponId,'item.r01.carbine');
    assert.ok(shot.damage>0);
    const end=GameWorld.restore(maps,finish()).snapshot(), tech=byId(end,mechanic);
    const xp=byId(before,mechanic).actor.proficiency;
    assert.ok(tech.actor.proficiency.combat>xp.combat);
    assert.equal(tech.actor.proficiency.driving,xp.driving);
    assert.equal(tech.actor.proficiency.repair,xp.repair);
    assert.equal(tech.partyMember.mounts.weapon,'mechanic.gun');
    assert.equal(byId(end,GARAGE_SECOND).vehicle.ammo,11);
});

test('field service prefers a reusable toolbox across owners but respects a chosen board and never substitutes a missing tool',()=>{
    const {fieldRepairOptions}=require('../.logic-build/simulation/systems/PartySystem');
    const {maps,world}=fixture();
    for(const objectId of ['fixture.mechanic','fixture.fighter'])
        assert.ok(send(world,{type:'Party',action:'recruit',objectId}).ok);
    const state=structuredClone(world.snapshot()),car=byId(state,'vehicle.first').vehicle;
    const items=s=>byId(s,'inventory.party').inventory.items;
    damageVehiclePart(car,'mainGun');
    const board={instanceId:'test.board',templateId:'item.r01.repair_kit'};
    const box={instanceId:'test.box',templateId:'item.fc.b0',ownerId:fighter};
    items(state).push(board,box);
    const menu=(s,tool)=>fieldRepairOptions(s,maps.r01_world,tool).find(row=>row.command.slot==='mainGun');
    const auto=menu(state);
    assert.match(auto.detail,/修理箱/);
    assert.equal(auto.command.toolId,box.instanceId);
    assert.equal(menu(state,board.instanceId).command.toolId,board.instanceId);
    const before=structuredClone(state);
    for(const toolId of [undefined,box.instanceId,board.instanceId]){
        const game=GameWorld.restore(maps,state);
        const result=send(game,{...auto.command,toolId});
        assert.ok(result.ok,result.error);
        assert.equal(items(result.snapshot).some(i=>i.instanceId===board.instanceId),toolId!==board.instanceId);
        assert.ok(items(result.snapshot).some(i=>i.instanceId===box.instanceId));
        assert.equal(vehiclePartCondition(byId(result.snapshot,'vehicle.first').vehicle,'mainGun'),undefined);
        assert.equal(send(game,auto.command).ok,false);
    }
    assert.deepEqual(state,before);
    items(state).pop();
    const missing=GameWorld.restore(maps,state),unmodified=missing.snapshot();
    assert.equal(send(missing,auto.command).ok,false);
    assert.deepEqual(missing.snapshot(),unmodified);
    assert.match(menu(state).detail,/花板/);
    byId(state,'vehicle.first').position.x+=5;
    const away=GameWorld.restore(maps,state);
    assert.equal(menu(away.snapshot()),undefined);
    assert.equal(send(away,{...auto.command,toolId:board.instanceId}).ok,false);
});

test('field workshop explains disabled repairs and checks the projected engine and weapon separately',()=>{
    const {fieldWorkshop}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');
    const {maps,world}=fixture(),map=maps.r01_world,carId='vehicle.first';
    const view=s=>fieldWorkshop(s,map);
    const row=(s,slot)=>view(s).options.find(o=>o.command.slot===slot);
    const state=structuredClone(world.snapshot());
    byId(state,carId).vehicle.partDamage={mainGun:'damaged'};
    assert.match(row(state,'mainGun').detail,/松原镇.*温缆/);
    assert.ok(send(world,{type:'Party',action:'recruit',objectId:'fixture.mechanic'}).ok);
    const ready=structuredClone(world.snapshot());
    const car=byId(ready,carId).vehicle,actor=byId(ready,mechanic).actor;
    Object.assign(car,{ammo:0,partDamage:{engine:'broken',control:'broken',mainGun:'damaged'}});
    actor.proficiency.repair=112;
    const items=byId(ready,'inventory.party').inventory.items;
    assert.match(row(ready,'engine').detail,/花板或修理箱/);
    assert.ok(view(ready).options.every(o=>!o.enabled));
    items.push({instanceId:'field.board',templateId:'item.r01.repair_kit'});
    const before=structuredClone(ready);
    assert.match(row(ready,'engine').detail,/另有行驶部件大破/);
    assert.match(row(ready,'mainGun').detail,/仍需补弹.*\n花板 1 → 0/);
    assert.deepEqual(ready,before);
    const game=GameWorld.restore(maps,ready),one=row(game.snapshot(),'engine');
    const fix=send(game,one.command);
    assert.ok(fix.ok,fix.error);
    assert.equal(byId(fix.snapshot,carId).vehicle.partDamage.engine,'damaged');
    assert.ok(view(fix.snapshot).options.every(o=>!o.enabled));
    assert.equal(send(game,one.command).ok,false);
    assert.equal(byId(game.snapshot(),mechanic).actor.proficiency.repair,124);
    actor.proficiency.repair=skillThreshold(99);
    assert.match(row(ready,'control').detail,/维修等级已满/);
    car.wear=40;
    assert.match(row(ready,'engine').detail,/整车磨损.*工坊/);
    car.rental=true;
    assert.match(row(ready,'control').detail,/租用.*工坊/);
    delete car.rental;
    actor.hp=0;
    byId(ready,mechanic).partyMember.recovery='down';
    assert.match(row(ready,'control').detail,/救治/);
});

test('battle exchange reserves both seats, previews both guns and supports undo before committing either driver',()=>{
    const {snapshot,act,finish,maps,hero,first,resolved}=crewBattle();
    const {BattleMenu,queuedOrderPreview,queuedOrderLabel}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleMenu.ts');
    const menu=new BattleMenu(true), state=snapshot();
    menu.observe(state);
    const choose=id=>menu.choose(id,snapshot(),true);
    choose('auxiliary');choose('boarding');
    const rows=()=>menu.view(snapshot(),true).entries;
    const target='swap:'+mechanic;
    const row=rows().find(o=>o.id===target);
    assert.ok(row);
    assert.match(row.detail,/灰雀→巡路车.*主炮 88→132\n机械师试验对象→归途.*主炮 123→82\n双方各耗 1 回合/);
    assert.ok(rows().some(o=>o.id==='swap:'+fighter));
    choose('back');choose('back');
    assert.deepEqual(snapshot(),state);
    choose('auxiliary');choose('boarding');
    const command=choose(target);
    const queued=act(command);
    assert.equal(queued.battle.activeMemberId,fighter);
    assert.equal(queued.battle.round,0);
    assert.equal(byId(queued,hero).driver.vehicleId,first);
    assert.equal(queuedOrderLabel(queued,hero,command),'换驾→巡路车');
    assert.equal(queuedOrderLabel(queued,mechanic,command),'换驾→归途');
    assert.deepEqual(queuedOrderPreview(queued,hero,[]).ids,[hero,mechanic]);
    menu.observe(queued);
    choose('auxiliary');choose('boarding');
    assert.ok(!rows().some(o=>o.id.startsWith('swap:')));
    choose('back');choose('back');
    const undo=choose('back');
    assert.equal(undo.previousId,hero);
    const restored=act(undo);
    assert.equal(restored.battle.activeMemberId,hero);
    assert.deepEqual(restored.ecs,state.ecs);
    menu.observe(restored);
    choose('auxiliary');choose('boarding');
    assert.equal(rows()[menu.cursorForPage(restored)].id,target);
    act(choose(target));
    const after=act({type:'Defend'});
    assert.equal(after.battle.round,1);
    assert.equal(resolved.filter(row=>row.kind==='swapDrivers').length,1);
    assert.equal(resolved.find(row=>row.kind==='guard'&&row.actorId===fighter)?.actorId,fighter);
    assert.equal(byId(after,hero).driver.vehicleId,GARAGE_SECOND);
    assert.equal(byId(after,mechanic).driver.vehicleId,first);
    assert.equal(byId(after,mechanic).partyMember.lastVehicleId,first);
    assert.equal(byId(after,hero).battleCrew.vehicleEntity,after.ecs.entities.find(e=>e.components.identity?.persistentId===GARAGE_SECOND).entity);
    for(const id of [hero,mechanic,fighter]){
        const person=byId(after,id);
        assert.deepEqual(person.position,byId(after,person.driver.vehicleId).position);
    }
    for(const id of [first,GARAGE_SECOND,GARAGE_RENTAL]){
        assert.deepEqual(byId(after,id).position,byId(state,id).position);
        assert.equal(byId(after,id).vehicle.ammo,byId(state,id).vehicle.ammo);
    }
    const bag=s=>byId(s,'inventory.party').inventory;
    assert.deepEqual(bag(after).equippedIds,{weapon:'hero.carbine',mainGun:'ranger.gun'});
    assert.deepEqual(bag(after).items,bag(state).items);
    assert.deepEqual(byId(after,first).vehicle.storedMounts,{mainGun:'first.gun'});
    assert.equal(byId(after,GARAGE_SECOND).vehicle.storedMounts,undefined);
    const end=finish(), reloaded=GameWorld.restore(maps,end).snapshot();
    assert.equal(byId(reloaded,hero).driver.vehicleId,GARAGE_SECOND);
    assert.ok(byId(reloaded,GARAGE_SECOND).vehicle.ammo<11);
    assert.equal(byId(reloaded,first).vehicle.ammo,byId(state,first).vehicle.ammo);
    assert.deepEqual(bag(reloaded).equippedIds,bag(after).equippedIds);
    assert.equal(byId(reloaded,mechanic).driver.vehicleId,first);
});

test('two companions may exchange vehicles after the leader gives an order without touching the active mounts',()=>{
    const {battleDriverSwaps}=require('../.logic-build/simulation/systems/BattleProfession');
    const {act,finish,hero,first,maps}=crewBattle();
    const lead=act({type:'Defend'});
    const choices=battleDriverSwaps(lead);
    assert.deepEqual(choices.map(c=>c.otherId),[fighter]);
    const result=act(choices[0]);
    assert.equal(result.battle.round,1);
    assert.equal(byId(result,hero).driver.vehicleId,first);
    assert.equal(byId(result,mechanic).driver.vehicleId,GARAGE_RENTAL);
    assert.equal(byId(result,fighter).driver.vehicleId,GARAGE_SECOND);
    assert.deepEqual(byId(result,'inventory.party').inventory,byId(lead,'inventory.party').inventory);
    const reloaded=GameWorld.restore(maps,finish()).snapshot();
    assert.equal(byId(reloaded,fighter).partyMember.lastVehicleId,GARAGE_SECOND);
    assert.equal(byId(reloaded,mechanic).partyMember.lastVehicleId,GARAGE_RENTAL);
});
