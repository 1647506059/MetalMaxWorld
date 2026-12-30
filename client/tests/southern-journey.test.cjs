const assert=require('node:assert/strict');
const test=require('node:test');
const {maps}=require('../assets/resources/gameplay/v1/region01.json');
const {driveCrewToPort,crew,fleet,byId}=require('./helpers/crew-journey.cjs');
const {planVehicleShot}=require('../.logic-build/simulation/systems/VehicleSystem');
const {GameWorld}=require('../.logic-build/simulation/GameWorld');
const {createHunterStart}=require('../.logic-build/simulation/HunterStart');
const {findRoute}=require('../.logic-build/application/Navigation');
const {claimedBountyCount}=require('../.logic-build/simulation/ChapterServices');
const {inventoryOwner,inventoryHasSpace}=require('../.logic-build/simulation/InventoryOwnership');
const {chapterProgress}=require('../.logic-build/content/definitions/ChapterProgress');
const {chapterItems}=require('../.logic-build/content/definitions/ChapterItems');
const {northMarkerText,southernObjective}=require('../.logic-build/simulation/systems/SouthernRoute');
const {drillContract,anchorContract,portContract,wardContract,rivetsContract,broodContract,scytheContract,echoContract,furnaceContract,pupaContract,cutterContract,trainContract}=require('../.logic-build/content/definitions/BattleDefinition');
const {fieldTargets,fieldMarkers}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');

const {counterMenu}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/CounterMenu.ts');

function ask(s,id,label,speaker) {
    const map=maps[s.map.mapId],object=map.objects.find(row=>row.id===id);
    const root=counterMenu(s,map,object,'root');
    const page=root.options.find(o=>o.label==='打听消息')?.action.page;
    const menu=page ? counterMenu(s,map,object,page) : root;
    const dialogue=menu.options.find(o=>o.label===label)?.action.dialogue;
    assert.equal(dialogue?.objectId,id,label);
    assert.equal(dialogue.lines.length,1);
    const [line]=dialogue.lines;
    assert.equal(line.speakerId,speaker);
    assert.equal(line.kind,'speech');
    return line.text;
}

const person=s=>s.ecs.entities.find(e=>e.components.driver).components;
const car=s=>s.ecs.entities.find(e=>e.components.vehicle).components;
const bag=s=>s.ecs.entities.find(e=>e.components.inventory).components.inventory;
function stage(mapId,x,y,gear=[],drive=false){
    const s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    Object.assign(s.flags,{R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    s.map.mapId=mapId;
    person(s).position={x,y,mapId,facing:'north'};
    person(s).actor.weapon='item.dune.scattergun';
    person(s).actor.armor='item.r01.vest';
    car(s).vehicle.sp=car(s).vehicle.maxSp;
    if(drive){
        car(s).position={...person(s).position};
        person(s).driver.mode='drive';
    }
    bag(s).items=gear.map((templateId,i)=>({templateId,instanceId:'supply.'+i}));
    return GameWorld.restore(maps,s);
}
const reload=w=>GameWorld.restore(maps,JSON.parse(JSON.stringify(w.snapshot())));
function act(w,c){
    const result=w.dispatch(w.snapshot().commandSequence+1,c);
    assert.ok(result.ok,JSON.stringify([c,person(w.snapshot()).position,result.error]));
    if(result.snapshot.pending)act(w,{type:'CommitTransition',transitionId:result.snapshot.pending.id});
    return result;
}
function walk(w,x,y,face){
    const s=w.snapshot(), h=person(s);
    for(const direction of findRoute(maps[s.map.mapId],h.position,p=>p.x===x&&p.y===y,h.driver.mode,s.flags)){
        const result=act(w,{type:'Move',direction});
        assert.ok(result.events.some(e=>e.type==='Moved'),JSON.stringify(result.events));
    }
    if(face)act(w,{type:'Face',direction:face});
}
function interact(w,objectId){
    const snapshot=w.snapshot();
    const picked=fieldTargets(maps[snapshot.map.mapId],{snapshot,fieldObjects:w.fieldObjects(),nearby:w.nearbyObjects()});
    assert.equal(picked.primary?.id,objectId,JSON.stringify([person(snapshot).position,picked.primary?.id,objectId]));
    return act(w,{type:'Interact',objectId});
}
function crewStatus(s){
    return fleet.map((id,i)=>{
        const {actor,driver,partyMember}=byId(s,crew[i]),{vehicle}=byId(s,id);
        return {hp:actor.hp,sp:vehicle.sp,ammo:vehicle.ammo,assigned:driver.vehicleId,recovery:partyMember?.recovery};
    });
}
function battleTurn(w,battleId,command){
    const snap=w.snapshot(),actorId=snap.battle.activeMemberId;
    if (actorId && actorId!==crew[0]) {
        const driver=byId(snap,actorId).driver;
        const v=driver.mode==='drive' ? byId(snap,driver.vehicleId).vehicle : null;
        const weapon=!v?'personal':['secondary','main','special'].find(slot=>!planVehicleShot(v,slot).error);
        command=command.type==='Attack' && weapon?{...command,weapon,actorId}:{type:'Defend',actorId};
    }
    return act(w,{type:'BattleAction',battleId,action:command});
}
function fight(w,contract,weapon){
    interact(w,contract.objectId);
    const battleId=w.snapshot().battle.id;
    for(let i=0;i<40&&w.snapshot().battle.phase==='command';i++){
        const enemy=w.snapshot().ecs.entities.map(e=>e.components.battleUnit).find(u=>u?.side==='enemy' && u.hp>0);
        battleTurn(w,battleId,{type:'Attack',targetId:enemy.unitId,weapon});
    }
    assert.equal(w.snapshot().battle.outcome,'victory',JSON.stringify(w.snapshot().battle.log.slice(-3)));
    act(w,{type:'FinishBattle',battleId});
    assert.equal(w.snapshot().rewards[contract.id],'pending');
}
function board(w,mode) {
    if (!w.snapshot().flags.PARTY_FIGHTER) return act(w,{type:'ChangeTravelMode',mode});
    const result=act(w,{type:'Party',action:'formation',mode});
    const s=w.snapshot();
    for(const [i,id] of crew.entries()) {
        const member=byId(s,id),vehicle=byId(s,fleet[i]);
        assert.equal(member.driver.mode,mode,JSON.stringify([id,member.position,member.driver,vehicle.position,vehicle.vehicle.sp,member.actor.hp,member.partyMember?.recovery]));
        if(mode==='drive') assert.equal(member.driver.vehicleId,fleet[i]);
    }
    return result;
}
const equip=(w,objectId,item)=>act(w,{type:'Shop',objectId,offerId:'buy:'+item,equipNow:true});
const armor='facility.r01.equipment', garage='facility.r01.vehicle-equipment';
function getPaid(w,id,contract){
    const before=bag(w.snapshot()).money;
    interact(w,id);
    assert.equal(w.snapshot().rewards[contract.id],'claimed');
    interact(w,id);
    assert.equal(bag(w.snapshot()).money*10,before*10+contract.payout*10);
}

function reachClinicGarage(prefix){
    let w=prefix??stage('r01_world',64,102,[],true);
    const portCash=bag(w.snapshot()).money;
    if(w.snapshot().map.mapId==='r01_world')walk(w,64,101);
    assert.equal(w.snapshot().map.mapId,'r07_port');
    walk(w,6,7,'north');
    interact(w,portContract.objectId);
    assert.equal(w.snapshot().battle,null);
    board(w,'walk');
    walk(w,6,5,'north');
    interact(w,'npc.r07.docker');interact(w,'npc.r07.docker');
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.fc.b6').length,1);
    walk(w,6,8,'north');
    interact(w,'site.r07.cable');
    walk(w,6,7,'north');
    board(w,'drive');
    fight(w,portContract,'main');
    board(w,'walk');
    walk(w,6,5,'north');
    getPaid(w,'npc.r07.docker',portContract);
    walk(w,4,12,'north');
    interact(w,armor);
    if (prefix) equip(w,armor,'item.dune.scattergun');
    equip(w,armor,'item.fc.14');
    walk(w,6,7);board(w,'drive');
    walk(w,19,11,'north');interact(w,garage);installAtGarage(w,'item.fc.45');
    assert.equal(car(w.snapshot()).vehicle.mainGun,'item.fc.45');
    assert.equal(car(w.snapshot()).vehicle.ammo,32);
    const afterPort=bag(w.snapshot()).money;
    assert.equal(afterPort*10,portCash*10+10*(110+18000-900-16500-(prefix?6500:0)));
    walk(w,19,7);board(w,'walk');walk(w,19,6);
    assert.equal(w.snapshot().map.mapId,'r07_warehouse');
    walk(w,4,8,'north');interact(w,'site.r07.key_gate');
    assert.ok(w.snapshot().flags.PORT_KEY_OPEN);
    assert.ok(!bag(w.snapshot()).items.some(i=>i.templateId==='item.fc.b6'));
    w=reload(w);
    walk(w,8,3,'north');interact(w,'npc.r07.inspector');
    assert.ok(w.snapshot().flags.PORT_MANIFEST);
    assert.match(ask(reload(w).snapshot(),'npc.r07.inspector','查老鲁的签名','npc.r07.inspector'),/墨点/);
    walk(w,8,12);
    board(w,'drive');
    walk(w,11,0);
    assert.equal(w.snapshot().map.mapId,'r08_clinic');
    walk(w,11,5);board(w,'walk');
    walk(w,8,7,'north');interact(w,'npc.r08.nurse');
    assert.ok(w.snapshot().flags.WARD_MASK);
    walk(w,11,4);
    const parked=car(w.snapshot()).position;
    assert.equal(w.snapshot().map.mapId,'r08_ward');
    walk(w,5,9,'north');interact(w,'site.r08.valve');
    assert.equal(w.snapshot().flags.WARD_VENT_OFF,true);
    walk(w,8,6,'north');
    assert.equal(person(w.snapshot()).driver.mode,'walk');
    fight(w,wardContract,'personal');
    w=reload(w);
    walk(w,8,2,'north');
    assert.match(ask(w.snapshot(),'npc.r08.patient','问药车司机','npc.r08.patient'),/老鲁.*椅子一直空着/);
    interact(w,'npc.r08.patient');
    assert.ok(!w.snapshot().flags.WARD_RESCUED);
    assert.ok(w.snapshot().map.wardEscort);
    walk(w,8,10);
    w=reload(w);
    assert.ok(w.snapshot().map.wardEscort);
    assert.ok(!fieldMarkers(maps.r08_ward,w.snapshot()).some(o=>o.id==='npc.r08.patient'));
    walk(w,8,13);
    assert.equal(w.snapshot().flags.WARD_RESCUED,true);
    assert.equal(w.snapshot().map.wardEscort,undefined);
    assert.ok(fieldMarkers(maps.r08_clinic,w.snapshot()).some(o=>o.id==='npc.r08.patient'));
    assert.deepEqual(car(w.snapshot()).position,parked);
    assert.match(ask(reload(w).snapshot(),'npc.r08.patient','问药车司机','npc.r08.patient'),/暖风/);
    walk(w,8,7,'north');
    getPaid(w,'npc.r08.nurse',wardContract);
    walk(w,4,11,'north');interact(w,armor);equip(w,armor,'item.fc.1c');
    walk(w,11,5);board(w,'drive');
    walk(w,19,11,'north');interact(w,garage);equip(w,garage,'item.fc.7f');
    assert.equal(car(w.snapshot()).vehicle.engine,'item.fc.7f');
    assert.equal(bag(w.snapshot()).money*10,afterPort*10+10*(95+24000-5200-15200));
    return {w,afterPort};
}

test('enter port by road, unlock warehouse, settle both hunts, upgrade twice and recover the same vehicle',t=>{
    let {w,afterPort}=reachClinicGarage();
    walk(w,11,16);walk(w,11,16);
    w=reload(w);
    assert.equal(w.snapshot().map.mapId,'r01_world');
    assert.equal(person(w.snapshot()).driver.mode,'drive');
    assert.equal(car(w.snapshot()).vehicle.mainGun,'item.fc.45');
    assert.equal(car(w.snapshot()).vehicle.engine,'item.fc.7f');
    assert.equal(w.snapshot().rewards[wardContract.id],'claimed');
    t.diagnostic(JSON.stringify({afterPort,afterClinic:bag(w.snapshot()).money,flags:w.snapshot().flags}));
});

test('wrench stays reusable and both doors stay locked without the correct tool',()=>{
    let w=stage('r07_warehouse',4,8,['item.fc.b7']);
    interact(w,'site.r07.key_gate');
    assert.ok(!w.snapshot().flags.PORT_KEY_OPEN);
    walk(w,12,8,'north');interact(w,'site.r07.wrench_gate');
    w=reload(w);
    assert.equal(w.snapshot().flags.PORT_WRENCH_OPEN,true);
    assert.equal(bag(w.snapshot()).items[0].templateId,'item.fc.b7');
    walk(w,8,3,'north');interact(w,'npc.r07.inspector');
    assert.ok(w.snapshot().flags.PORT_MANIFEST);
    const closed=stage('r07_warehouse',12,8);
    interact(closed,'site.r07.wrench_gate');
    assert.ok(!closed.snapshot().flags.PORT_WRENCH_OPEN);
});

test('gas exposure uses the best personal protection, leaves one HP and stops when the valve closes',()=>{
    for(const [items,loss] of [[[],8],[['99'],6],[['9b'],4],[['9a'],1],[['99','9a','9b'],1]]){
        const w=stage('r08_ward',8,10,items.map(n=>'item.fc.'+n));
        walk(w,8,9);
        assert.equal(person(w.snapshot()).actor.hp,80-loss);
        assert.equal(bag(w.snapshot()).items.length,items.length);
        walk(w,5,9,'north');interact(w,'site.r08.valve');
        const clean=reload(w),before=person(clean.snapshot()).actor.hp;
        walk(clean,8,6);
        assert.equal(person(clean.snapshot()).actor.hp,before);
    }
    const trapped=stage('r08_ward',8,10);
    for(let i=0;i<8;i++){walk(trapped,8,9);walk(trapped,8,8);}
    assert.equal(person(trapped.snapshot()).actor.hp,1);
});

test('the prologue ledger can be investigated in either order without accepting a quest or changing a save',()=>{
    const bar=stage('r01_town_room_home-2',2,4).snapshot();
    const ledger=s=>ask(s,'facility.r01.bar','问工钱簿','npc.r01.town.bar');
    const original=structuredClone(bar);
    assert.match(ledger(bar),/工钱簿.*老鲁.*锚湾旧仓/);
    assert.deepEqual(bar,original);
    const warehouse=stage('r07_warehouse',8,3).snapshot();
    assert.match(ask(warehouse,'npc.r07.inspector','查老鲁的签名','npc.r07.inspector'),/湾七三/);
    const visit=stage('r07_warehouse',12,8,['item.fc.b7']);
    interact(visit,'site.r07.wrench_gate');
    walk(visit,8,3,'north');
    interact(visit,'npc.r07.inspector');
    const back=structuredClone(bar);
    Object.assign(back.flags,visit.snapshot().flags);
    const returned=GameWorld.restore(maps,back).snapshot();
    assert.equal(returned.flags.PORT_MANIFEST,true);
    const before=structuredClone(returned);
    assert.match(ledger(returned),/老鲁.*小鱼.*条条都不一样/);
    assert.deepEqual(returned,before);
});

const dispatch=(w,cmd)=>w.dispatch(w.snapshot().commandSequence+1,cmd);
test('the salt ledger brings back the first repair at home, even without a port visit or a free bag slot',()=>{
    const home=stage('r01_town_room_father',7,5).snapshot();
    const father=s=>ask(s,'facility.r01.father','问第一次补胎','npc.r01.town.father');
    assert.match(father(home),/内胎.*一个泡/);
    const w=stage('r09_salt',13,9,Array(8).fill('item.heal'));
    const first=interact(w,'npc.r09.master');
    assert.match(JSON.stringify(first.events),/初次补胎/);
    assert.ok(w.snapshot().flags.SALT_PASS);
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.heal').length,8);
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.salt.pass').length,1);
    const back=structuredClone(home);
    Object.assign(back.flags,reload(w).snapshot().flags);
    const after=GameWorld.restore(maps,back).snapshot();
    assert.ok(!after.flags.PORT_MANIFEST);
    assert.match(father(after),/免工钱.*七号车.*盐渡.*足足的/);
    const shifted=structuredClone(w.snapshot());
    bag(shifted).items=bag(shifted).items.filter(i=>i.templateId!=='item.salt.pass');
    const retry=GameWorld.restore(maps,shifted);
    interact(retry,'npc.r09.master');
    assert.equal(bag(retry.snapshot()).items.filter(i=>i.templateId==='item.salt.pass').length,1);
    assert.ok(retry.snapshot().flags.SALT_PASS);
});

const crossing=(direction,ferryFare)=>({type:'Move',direction,ferryFare});
function ferryFixture(mode,money,flags={},map='r09_lock'){
    const s=structuredClone(stage(map,mode==='drive'?12:9,map==='r09_lock'?1:17,[],mode==='drive').snapshot());
    bag(s).money=money;
    Object.assign(s.flags,flags);
    return GameWorld.restore(maps,s);
}

test('the ferry quotes before boarding, rejects a stale price, and charges only on a successful arrival',()=>{
    for(const [mode,drained,fare] of [['walk',false,8],['drive',false,120],['drive',true,40]]){
        const flags={SALT_WINCH:true,LOCK_DRAINED:drained};
        const w=ferryFixture(mode,155.5,flags),start=w.snapshot();
        const offer=dispatch(w,crossing('north'));
        assert.equal(offer.ok,false);
        assert.deepEqual(offer.ferryQuote,{fare,balance:155.5,mode,destination:'盐渡镇'});
        assert.deepEqual(w.snapshot(),start);
        assert.equal(dispatch(w,crossing('north',0)).ok,false);
        const first=dispatch(w,crossing('north',fare));
        assert.equal(bag(first.snapshot).money,155.5);
        act(w,{type:'AbortTransition',transitionId:first.snapshot.pending.id});
        assert.equal(w.snapshot().map.mapId,'r09_lock');
        assert.equal(bag(w.snapshot()).money,155.5);
        walk(w,mode==='drive'?12:9,1);
        const ticket=dispatch(w,crossing('north',fare));
        const commit={type:'CommitTransition',transitionId:ticket.snapshot.pending.id};
        act(w,commit);
        assert.equal(dispatch(w,commit).ok,false);
        assert.equal(w.snapshot().map.mapId,'r09_salt');
        assert.equal(bag(reload(w).snapshot()).money,155.5-fare);
        assert.equal(car(w.snapshot()).position.mapId,mode==='drive'?'r09_salt':car(start).position.mapId);
        walk(w,mode==='drive'?12:9,17);
        assert.equal(dispatch(w,crossing('south')).ferryQuote.fare,0);
        act(w,crossing('south',0));
        assert.equal(w.snapshot().map.mapId,'r09_lock');
        assert.equal(bag(w.snapshot()).money,155.5-fare);
    }
});

test('continuous movement offers the same ticket at the shoreline and supports turning away without paying',()=>{
    const step={type:'Step',direction:'north',distance:0.25};
    for(const [money,allowed] of [[39.9,false],[40,true]]){
        const w=ferryFixture('drive',money,{SALT_WINCH:true,LOCK_DRAINED:true});
        act(w,step);act(w,step);
        const edge=w.snapshot();
        const result=dispatch(w,step);
        assert.equal(result.ok,false);
        assert.equal(result.ferryQuote.fare,40);
        assert.deepEqual(w.snapshot(),edge);
        if(allowed){
            act(w,{...step,ferryFare:40});
            assert.equal(w.snapshot().map.mapId,'r09_salt');
            assert.equal(bag(w.snapshot()).money,0);
            assert.equal(car(w.snapshot()).position.y,17);
        }else{
            assert.equal(dispatch(w,{...step,ferryFare:40}).ok,false);
            act(w,{...step,direction:'south',distance:0.5});
            assert.equal(bag(w.snapshot()).money,39.9);
            assert.equal(w.snapshot().map.mapId,'r09_lock');
            assert.equal(car(w.snapshot()).position.offsetY??0,0);
        }
    }
});

test('a broken winch or empty wallet never boards by mistake, free reverse passage also works before repair',()=>{
    const w=ferryFixture('drive',60);
    const shut=dispatch(w,crossing('north'));
    assert.equal(shut.ferryQuote,undefined);
    assert.ok(shut.events.some(e=>e.type==='Blocked' && /绞盘/.test(e.data.text)));
    const poor=ferryFixture('walk',7.5,{SALT_WINCH:true});
    const before=poor.snapshot();
    assert.match(dispatch(poor,crossing('north',8)).error,/船费不足/);
    assert.deepEqual(poor.snapshot(),before);
    assert.equal(dispatch(poor,{type:'Step',direction:'north',distance:0.5}).snapshot.pending,null);
    const free=ferryFixture('drive',0,{},'r09_salt');
    act(free,crossing('south',0));
    assert.equal(free.snapshot().map.mapId,'r09_lock');
    assert.equal(bag(free.snapshot()).money,0);
    walk(free,26,0);
    assert.equal(free.snapshot().map.mapId,'r09_salt');
    assert.equal(bag(free.snapshot()).money,0);
});

test('walk aboard with a car parked at the lock, reload at Salt Ferry, then return free and drive away',()=>{
    let w=stage('r09_lock',9,6,[],true);
    board(w,'walk');
    const parked=car(w.snapshot()).position;
    walk(w,14,6,'north');interact(w,'site.r09.winch');
    walk(w,9,1,'north');act(w,crossing('north',8));
    w=reload(w);
    assert.equal(w.snapshot().map.mapId,'r09_salt');
    assert.deepEqual(car(w.snapshot()).position,parked);
    assert.equal(bag(w.snapshot()).money,52);
    walk(w,9,17,'south');act(w,crossing('south',0));
    w=reload(w);
    assert.deepEqual(car(w.snapshot()).position,parked);
    assert.equal(bag(w.snapshot()).money,52);
    walk(w,9,6);board(w,'drive');walk(w,0,12);
    assert.equal(car(w.snapshot()).position.mapId,'r08_clinic');
    assert.equal(person(w.snapshot()).driver.mode,'drive');
});

function crossLockAndReturn(w,t,fromFresh=false){
    walk(w,23,8);
    assert.equal(w.snapshot().map.mapId,'r09_lock');
    walk(w,16,7,'north');board(w,'walk');
    const pump=()=>interact(w,'site.r09.pump');
    assert.match(JSON.stringify(pump().events),/侧阀/);
    assert.ok(!w.snapshot().flags.LOCK_DRAINED);
    walk(w,14,6,'north');interact(w,'site.r09.winch');
    assert.ok(w.snapshot().flags.SALT_WINCH);
    walk(w,15,4,'east');interact(w,'site.r09.valve');
    w=reload(w);
    assert.ok(w.snapshot().flags.LOCK_VALVE);
    walk(w,16,7,'north');assert.match(JSON.stringify(pump().events),/逆流钻/);
    assert.ok(!w.snapshot().flags.LOCK_DRAINED);
    board(w,'drive');
    walk(w,16,3,'north');fight(w,drillContract,'main');
    w=reload(w);
    assert.ok(w.snapshot().flags.LOCK_DRILL_CLEAR);
    walk(w,16,7,'north');board(w,'walk');pump();
    assert.equal(w.snapshot().flags.LOCK_DRAINED,true);
    walk(w,4,7,'north');getPaid(w,'npc.r09.lockman',drillContract);
    const paid=bag(w.snapshot()).money;
    walk(w,6,12);
    assert.equal(w.snapshot().map.mapId,'r09_hold');
    walk(w,9,4,'north');interact(w,'chest.r09.hold');
    w=reload(w);interact(w,'chest.r09.hold');
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.fc.b1').length,1);
    walk(w,6,10);
    walk(w,16,7);board(w,'drive');
    walk(w,18,0);assert.equal(w.snapshot().map.mapId,'r09_salt');
    assert.equal(bag(w.snapshot()).money,paid);
    walk(w,21,8,'north');interact(w,garage);equip(w,garage,'item.fc.80');
    assert.equal(car(w.snapshot()).vehicle.engine,'item.fc.80');
    const refillBefore=bag(w.snapshot()).money;
    act(w,{type:'Shop',objectId:garage,offerId:'refill'});
    const refill=Math.round((refillBefore-bag(w.snapshot()).money)*10)/10;
    assert.ok(refill>0);
    walk(w,5,15);board(w,'walk');
    walk(w,4,7,'north');interact(w,armor);equip(w,armor,'item.fc.39');
    assert.equal(person(w.snapshot()).actor.weapon,'item.fc.39');
    let resale=0;
    if (fromFresh) {
        // Clear the leader's common drops before collecting lens parts and northern supplies.
        const drops=new Set(['item.heal','item.scrap',...Object.values(chapterProgress.enemySalvage)]);
        const stock=bag(w.snapshot()).items.filter(i=>inventoryOwner(i)===crew[0] && drops.has(i.templateId));
        for (const {templateId} of stock) {
            const before=bag(w.snapshot()).money;
            act(w,{type:'Shop',objectId:armor,offerId:'sell:'+templateId});
            const price=chapterItems[templateId].sell;
            assert.equal(Math.round((bag(w.snapshot()).money-before)*10),price*10);
            resale+=price;
        }
    }
    const afterFirst=bag(w.snapshot()).money;
    assert.equal(afterFirst*10,paid*10-264000-refill*10+resale*10);
    walk(w,13,9,'north');
    interact(w,'npc.r09.master');w=reload(w);interact(w,'npc.r09.master');
    assert.equal(w.snapshot().flags.SALT_LEDGER,true);
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.salt.pass').length,1);
    walk(w,6,13,'south');interact(w,'site.r09.chain');
    assert.equal(w.snapshot().flags.SALT_CHAIN,true);
    walk(w,5,15,'south');board(w,'drive');
    fight(w,anchorContract,'main');
    board(w,'walk');walk(w,8,12,'north');
    getPaid(w,'npc.r09.ferryman',anchorContract);
    const both=bag(w.snapshot()).money;
    walk(w,5,15);board(w,'drive');walk(w,21,8,'north');
    const beforeFit=w.snapshot(), salt=maps.r09_salt;
    const deal=counterMenu(beforeFit,salt,salt.objects.find(o=>o.id===garage),{group:'buy',offerId:'buy:item.fc.47'});
    const fromPort=car(beforeFit).vehicle.mainGun==='item.fc.45';
    // The 115T adds 600 kg over the 95, or 1600 kg over the starting 45.
    const oldGun=car(beforeFit).vehicle;
    assert.equal(oldGun.mainGun,fromPort?'item.fc.45':'item.first_main_gun');
    const expectedUnload=Math.max(0,oldGun.sp-(oldGun.maxSp-(fromPort?60:160)));
    const choice=deal.options.find(o=>o.label===(expectedUnload?'购买并卸甲换装':'购买并装备'));
    assert.ok(choice?.enabled,JSON.stringify(deal));
    if(expectedUnload){
        const {fromSp,toSp}=choice.action.armorOption.change;
        assert.equal(fromSp-toSp,expectedUnload);
        const skipped=dispatch(w,{...choice.action.command,armorChange:undefined});
        assert.match(skipped.error,new RegExp(expectedUnload*10+" kg.*"+expectedUnload+" SP"));
        assert.deepEqual(w.snapshot(),beforeFit);
        t.diagnostic(JSON.stringify({fromSp,toSp}));
    }
    act(w,choice.action.command);
    assert.equal(car(w.snapshot()).vehicle.sp,expectedUnload?choice.action.armorOption.change.toSp:car(beforeFit).vehicle.sp);
    assert.equal(car(w.snapshot()).vehicle.mainGun,'item.fc.47');
    assert.ok(bag(w.snapshot()).items.some(i=>i.templateId===oldGun.mainGun && i.mainAmmo===oldGun.ammo));
    assert.equal(car(w.snapshot()).vehicle.ammo,48);
    walk(w,12,17);
    act(w,crossing('south',0));
    walk(w,0,12);w=reload(w);
    assert.equal(w.snapshot().map.mapId,'r08_clinic');
    assert.equal(person(w.snapshot()).driver.mode,'drive');
    assert.equal(bag(w.snapshot()).money*10,both*10-260000);
    assert.equal(w.snapshot().rewards[anchorContract.id],'claimed');
    assert.equal(w.snapshot().rewards[drillContract.id],'claimed');
    t.diagnostic(JSON.stringify({paid,refill,afterFirst,both,final:bag(w.snapshot()).money}));
    return w;
}

test('drive from the clinic, drain the lock, reclaim the car, settle both contracts, refit and take the free ferry home',t=>{
    crossLockAndReturn(stage('r08_clinic',22,8,[],true),t);
});

test('one party earns four local bounties from the port through Salt Ferry, keeps the old guns and drives home',t=>{
    let {w,afterPort}=reachClinicGarage();
    const atClinic=bag(w.snapshot()).money, driver=person(w.snapshot()).driver.vehicleId;
    const rounds95=car(w.snapshot()).vehicle.ammo;
    w=crossLockAndReturn(reload(w),t);
    walk(w,11,16);walk(w,11,16);
    const end=reload(w).snapshot();
    assert.equal(end.map.mapId,'r01_world');
    assert.equal(person(end).driver.vehicleId,driver);
    assert.equal(person(end).driver.mode,'drive');
    assert.equal(car(end).vehicle.mainGun,'item.fc.47');
    assert.equal(car(end).vehicle.engine,'item.fc.80');
    assert.equal(car(end).vehicle.ammo,48);
    const oldGun=bag(end).items.find(i=>i.templateId==='item.fc.45');
    assert.ok(oldGun && oldGun.mainAmmo>0 && oldGun.mainAmmo<rounds95);
    assert.ok(bag(end).items.some(i=>i.templateId==='item.fc.7f'));
    assert.ok(bag(end).items.some(i=>i.templateId==='item.salt.pass'));
    for(const {id} of [portContract,wardContract,drillContract,anchorContract])assert.equal(end.rewards[id],'claimed');
    assert.ok(end.flags.PORT_MANIFEST && end.flags.SALT_LEDGER && end.flags.WARD_RESCUED);
    t.diagnostic(JSON.stringify({afterPort,atClinic,rounds95,stowedRounds:oldGun.mainAmmo,returnGold:bag(end).money}));
});

const markerCount=w=>bag(w.snapshot()).items.filter(item=>item.templateId==='item.north.marker').length;
const relay={type:'Interact',objectId:'npc.r09.master',action:'northRelay'};
function atCounter(w,id,page){
    const s=w.snapshot(),map=maps[s.map.mapId];
    return counterMenu(s,map,map.objects.find(o=>o.id===id),page);
}
function customerShelf(w,id,group,customer) {
    const menu=atCounter(w,id,group);
    const choice=menu.options.find(o=>o.action.page?.recipientId===customer);
    return choice ? atCounter(w,id,choice.action.page) : menu;
}
function installAtGarage(w,item){
    const page=atCounter(w,garage,{group:'buy',offerId:'buy:'+item});
    const pick=page.options.find(o=>o.enabled && o.action.command?.equipNow);
    assert.ok(pick,JSON.stringify(page));
    act(w,pick.action.command);
}
function viaBridge(w){
    walk(w,0,9);
    assert.equal(w.snapshot().map.mapId,'r10_bridge');
    walk(w,20,12,'north');
    interact(w,'site.r10.sluice');
    assert.ok(!w.snapshot().flags.BRIDGE_DRAINED);
    board(w,'walk');interact(w,'site.r10.sluice');
    assert.ok(w.snapshot().flags.BRIDGE_DRAINED);
    const parked=car(w.snapshot()).position;
    walk(w,15,4);assert.equal(w.snapshot().map.mapId,'r10_vault');
    walk(w,9,4,'north');interact(w,'chest.r10.screen');
    w=reload(w);interact(w,'chest.r10.screen');
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.fc.d8').length,1);
    walk(w,6,10);assert.deepEqual(car(w.snapshot()).position,parked);
    walk(w,7,16,'north');interact(w,armor);equip(w,armor,'item.bridge.boots');
    assert.equal(person(w.snapshot()).actor.legs,'item.bridge.boots');
    walk(w,20,12);board(w,'drive');
    walk(w,23,16,'north');interact(w,garage);installAtGarage(w,'item.bridge.riveter');
    assert.equal(car(w.snapshot()).vehicle.secondaryGun,'item.bridge.riveter');
    const rounds=car(w.snapshot()).vehicle.ammo, count=claimedBountyCount(w.snapshot().rewards);
    walk(w,24,13,'north');fight(w,rivetsContract,'secondary');
    w=reload(w);
    assert.equal(claimedBountyCount(w.snapshot().rewards),count);
    assert.equal(car(w.snapshot()).vehicle.ammo,rounds);
    board(w,'walk');walk(w,13,14,'north');
    getPaid(w,'npc.r10.keeper',rivetsContract);
    assert.equal(claimedBountyCount(w.snapshot().rewards),count+1);
    walk(w,24,13);board(w,'drive');
    walk(w,23,16,'north');installAtGarage(w,'item.fc.48');
    assert.equal(car(w.snapshot()).vehicle.mainGun,'item.fc.48');
    assert.equal(car(w.snapshot()).vehicle.ammo,32);
    walk(w,28,15);
    return reload(w);
}

const buyLens={type:'Shop',objectId:armor,offerId:'buy:item.fc.b9'};
test('wind lenses wait for the station, digging without reading the tracks still opens the counter',()=>{
    const s=structuredClone(stage('r10_wind',6,5).snapshot());
    bag(s).money=5000;
    let w=GameWorld.restore(maps,s);
    interact(w,armor);
    assert.match(dispatch(w,buyLens).error,/老井正北三格/);
    assert.equal(bag(w.snapshot()).money,5000);
    walk(w,14,12);
    assert.ok(!w.snapshot().flags['probe.site.r10.platform']);
    interact(w,'site.r10.platform');
    w=reload(w);
    assert.ok(w.snapshot().flags.WIND_STATION);
    walk(w,6,5,'north');interact(w,armor);
    act(w,buyLens);
    assert.equal(bag(w.snapshot()).money,2400);
    assert.equal(bag(w.snapshot()).items.filter(i=>i.templateId==='item.fc.b9').length,1);
});

function viaWind(w,storedAmmo){
    walk(w,29,9);
    assert.equal(w.snapshot().map.mapId,'r10_wind');
    walk(w,17,16,'north');board(w,'walk');
    interact(w,'site.r10.tracks');w=reload(w);
    assert.ok(w.snapshot().flags['probe.site.r10.platform']);
    walk(w,14,13,'north');
    assert.match(dispatch(w,{type:'Interact',objectId:'site.r10.platform'}).error,/埋藏格/);
    walk(w,14,12);interact(w,'site.r10.platform');
    assert.ok(w.snapshot().flags.WIND_STATION);
    assert.ok(!w.snapshot().flags['probe.site.r10.platform']);
    assert.match(dispatch(w,{type:'Interact',objectId:'site.r10.platform'}).error,/挖过/);
    walk(w,6,5,'north');interact(w,armor);equip(w,armor,'item.wind.goggles');
    assert.equal(person(w.snapshot()).actor.head,'item.wind.goggles');
    act(w,buyLens);
    w=reload(w);
    assert.match(dispatch(w,buyLens).error,/售罄/);
    act(w,{...buyLens,offerId:'buy:item.fc.bc'});
    assert.match(ask(w.snapshot(),armor,'问配镜材料','npc.r10.wind.equipment'),/光镜.*眼镜.*激光炮200/);
    walk(w,17,16);board(w,'drive');walk(w,10,12,'north');
    fight(w,broodContract,'main');
    w=reload(w);board(w,'walk');walk(w,7,15,'north');
    getPaid(w,'npc.r10.porter',broodContract);
    walk(w,10,12);board(w,'drive');walk(w,20,5,'north');
    interact(w,garage);installAtGarage(w,'item.fc.82');
    assert.equal(car(w.snapshot()).vehicle.engine,'item.fc.82');
    if(w.snapshot().flags.BRIDGE_RIVETS_REWARDED){
        const spare=bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.45');
        assert.equal(spare.mainAmmo,storedAmmo);
        assert.ok(storedAmmo>0 && storedAmmo<32);
        act(w,{type:'Shop',objectId:garage,offerId:'sell-main:'+spare.instanceId});
        installAtGarage(w,'item.fc.49');
        assert.equal(car(w.snapshot()).vehicle.mainGun,'item.fc.49');
        assert.equal(car(w.snapshot()).vehicle.ammo,48);
        assert.ok(bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.48').mainAmmo<32);
    }
    walk(w,0,15);
    return reload(w);
}

function throughRelay(bridgeFirst,t,prefix){
    let w=crossLockAndReturn(reachClinicGarage(prefix).w,t,!!prefix);
    const storedAmmo=bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.45').mainAmmo;
    walk(w,11,16);walk(w,11,16);
    assert.equal(w.snapshot().map.mapId,'r01_world');
    const starting=bag(w.snapshot()).money;
    if (!prefix) assert.equal(starting,16163.4);
    walk(w,64,101);walk(w,11,0);walk(w,23,8);walk(w,18,0);
    assert.equal(w.snapshot().map.mapId,'r09_salt');
    assert.equal(markerCount(w),0);
    w=(bridgeFirst?viaBridge:viaWind)(w);
    assert.equal(w.snapshot().map.mapId,'r09_salt');
    assert.equal(markerCount(w),1);
    const halfway=bag(w.snapshot()).money;
    assert.equal(halfway*10,starting*10+(bridgeFirst?-20200:163750));
    assert.match(northMarkerText(w.snapshot().flags),bridgeFirst?/东口.*风井/:/西口.*桥腹/);
    walk(w,15,9,'north');board(w,'walk');
    assert.match(JSON.stringify(interact(w,'site.r09.roster').events),bridgeFirst?/差风井/:/差桥腹/);
    walk(w,13,9,'north');
    assert.ok(!dispatch(w,relay).ok);
    assert.ok(!atCounter(w,relay.objectId,'root').options.some(o=>o.action.command?.action==='northRelay'));
    walk(w,15,9);board(w,'drive');
    w=bridgeFirst?viaWind(w,storedAmmo):viaBridge(w);
    assert.equal(w.snapshot().map.mapId,'r09_salt');
    assert.equal(markerCount(w),1);
    assert.equal(claimedBountyCount(w.snapshot().rewards),6+(prefix?3:0));
    assert.ok(!w.snapshot().flags.NORTH_RELAY);
    assert.match(southernObjective('r09_salt',w.snapshot().flags),/排药车/);
    walk(w,13,9,'north');assert.ok(!dispatch(w,relay).ok);
    board(w,'walk');interact(w,relay.objectId);
    const choice=atCounter(w,relay.objectId,'root').options.find(o=>o.label==='排药车的班');
    assert.ok(choice.enabled);assert.deepEqual(choice.action.command,relay);
    const result=act(w,choice.action.command);
    assert.equal(result.events.find(e=>e.presentation).presentation.lines.length,3);
    w=reload(w);
    assert.equal(w.snapshot().flags.NORTH_RELAY,true);
    assert.match(northMarkerText(w.snapshot().flags),/本人签字/);
    assert.equal(dispatch(w,relay).ok,false);
    walk(w,15,9,'north');assert.match(JSON.stringify(interact(w,'site.r09.roster').events),/两枚新鲜的指印/);
    walk(w,13,9);board(w,'drive');walk(w,12,17);act(w,crossing('south',0));
    walk(w,0,12);walk(w,11,16);walk(w,11,16);
    assert.equal(w.snapshot().map.mapId,'r01_world');
    assert.equal(bag(w.snapshot()).money*10,starting*10+(bridgeFirst?-71450:143550));
    t.diagnostic(JSON.stringify({bridgeFirst,starting,halfway,returnGold:bag(w.snapshot()).money,
        main:car(w.snapshot()).vehicle.mainGun,sp:car(w.snapshot()).vehicle.sp,ammo:car(w.snapshot()).vehicle.ammo}));
    return w;
}

const crane='npc.r11.crane', radio='npc.r11.radio', beacon='site.r11.beacon';
const storyAction=(w,id,action)=>atCounter(w,id,'root')?.options.find(o=>o.action.command?.action===action);
const fireStory=(w,id,action,expectedLines=3)=>{
    const row=storyAction(w,id,action);
    assert.ok(row?.enabled,JSON.stringify(row));
    const result=act(w,row.action.command);
    assert.equal(result.events.find(e=>e.presentation).presentation.lines.length,expectedLines);
    assert.equal(dispatch(w,row.action.command).ok,false);
    return result;
};
const eventText=r=>r.events.find(e=>e.type==='Interaction').data.text;
const clueNames=w=>bag(w.snapshot()).items.filter(i=>i.templateId==='item.falls.key');

function liftBoth(w,peopleFirst){
    walk(w,16,12,'north');
    const first=peopleFirst?'liftPeople':'liftMedicine',last=peopleFirst?'liftMedicine':'liftPeople';
    assert.ok(!dispatch(w,{type:'Interact',objectId:crane,action:first}).ok);
    board(w,'walk');interact(w,crane);
    assert.deepEqual(atCounter(w,crane,'root').options.slice(0,2).map(o=>o.label),['先吊人上岸','先吊药箱']);
    fireStory(w,crane,first);
    w=reload(w);
    const pending=storyAction(w,crane,last);
    assert.equal(pending.enabled,false);
    assert.ok(!dispatch(w,pending.action.command).ok);
    assert.match(southernObjective('r11_falls',w.snapshot().flags),peopleFirst?/黄钩/:/放下/);
    walk(w,20,14,'north');
    const key=interact(w,'npc.r11.driver');
    assert.match(eventText(key),peopleFirst?/轻点两下/:/听见小苇/);
    w=reload(w);
    assert.equal(clueNames(w).length,1);
    assert.ok(!w.nearbyObjects().some(o=>o.id==='npc.r11.driver'));
    assert.ok(!fieldMarkers(maps.r11_falls,w.snapshot()).some(o=>o.id==='npc.r11.driver'));
    assert.ok(!dispatch(w,{type:'Interact',objectId:'npc.r11.driver'}).ok);
    walk(w,23,13,'north');
    assert.match(eventText(interact(w,'site.r11.truck')),/四月初九/);
    assert.equal(w.snapshot().flags.FALLS_RECORD,true);
    walk(w,20,6,'north');interact(w,'site.r11.lure');
    assert.ok(w.snapshot().flags.FALLS_LURE);
    assert.ok(w.snapshot().flags[peopleFirst?'FALLS_HOOK':'FALLS_ROPE']);
    w=reload(w);
    if(peopleFirst){
        walk(w,19,12,'north');assert.match(eventText(interact(w,'npc.r11.wheel')),/钩子挂牢/);
        walk(w,21,12,'north');assert.match(eventText(interact(w,'npc.r11.medic')),/绞盘/);
    }
    walk(w,16,12,'north');interact(w,crane);
    assert.match(storyAction(w,crane,last).label,peopleFirst?/吊回药箱/:/拉上来/);
    const receipt=fireStory(w,crane,last,4);
    assert.match(receipt.events.find(e=>e.presentation).presentation.lines.at(-1).text,/双程救援索/);
    w=reload(w);
    const f=w.snapshot().flags;
    assert.ok(f.FALLS_PEOPLE && f.FALLS_MEDICINE && f.FALLS_SAVED);
    assert.equal(!!f.FALLS_PEOPLE_FIRST,peopleFirst);
    assert.match(ask(w.snapshot(),crane,'问第二趟',crane),/全上来了/);
    assert.equal(storyAction(w,crane,'takeLine').label,'领取双程救援索');
    walk(w,19,12,'north');
    assert.match(eventText(interact(w,'npc.r11.wheel')),peopleFirst?/替你接药箱/:/扔下来一条绳/);
    assert.match(ask(w.snapshot(),'npc.r11.wheel','问那辆空车','npc.r11.wheel'),/脚踏板/);
    walk(w,21,12,'north');assert.match(eventText(interact(w,'npc.r11.medic')),/四十支/);
    walk(w,16,12);
    board(w,'drive');
    return w;
}

function climbTower(w,contact=true){
    walk(w,14,9);board(w,'walk');
    const parked=car(w.snapshot()).position;
    walk(w,14,8);assert.equal(w.snapshot().map.mapId,'r11_radio1');
    walk(w,6,4,'north');interact(w,'site.r11.list');
    walk(w,3,2);assert.equal(w.snapshot().map.mapId,'r11_radio2');
    if(contact){
        walk(w,6,5,'north');
        const screen=fieldTargets(maps.r11_radio2,{snapshot:w.snapshot(),nearby:w.nearbyObjects(),fieldObjects:w.fieldObjects()});
        assert.equal(screen.inspect?.id,'site.r11.voice');
        const r=interact(w,'site.r11.voice');
        assert.match(eventText(r),w.snapshot().flags.FALLS_KEY?/我哥还在追/:/我是闻苇/);
        assert.ok(r.events[0].presentation.lines.every(line=>line.speakerName==='闻苇'));
        assert.match(eventText(interact(w,'site.r11.voice')),/三下轻响/);
    }
    walk(w,3,2);assert.equal(w.snapshot().map.mapId,'r11_radio3');
    walk(w,6,5,'south');
    assert.equal(dispatch(w,{type:'Interact',objectId:beacon,action:'cutSignal'}).ok,false);
    walk(w,6,5,'north');interact(w,beacon);
    assert.ok(!w.snapshot().flags.TOWER_SILENT);
    fireStory(w,beacon,'cutSignal');
    w=reload(w);
    assert.ok(w.snapshot().flags.TOWER_SILENT);
    walk(w,9,2);walk(w,6,5,'north');
    assert.match(eventText(interact(w,'site.r11.voice')),contact?/断电了/:/发报底稿/);
    assert.equal(!!w.snapshot().flags.TOWER_CONTACT,contact);
    assert.equal(!!w.snapshot().flags.TOWER_TRANSCRIPT,!contact);
    walk(w,9,2);walk(w,6,4,'north');
    assert.match(eventText(interact(w,'site.r11.list')),/粉笔/);
    walk(w,6,10);
    assert.equal(w.snapshot().map.mapId,'r11_tower');
    assert.deepEqual(car(w.snapshot()).position,parked);
    walk(w,17,10,'north');
    const proof=eventText(interact(w,'site.r11.paper'));
    assert.match(proof,/北线中枢/);assert.match(proof,/没发车/);
    walk(w,12,10,'north');interact(w,radio);
    assert.match(ask(w.snapshot(),radio,'问人工报站',radio),/北线中枢/);
    walk(w,14,9);board(w,'drive');
    return reload(w);
}

test('missing the driver and switching off the radio before hearing his sister still leaves the written evidence and both roads',()=>{
    let w=stage('r11_tower',14,9,[],true);
    w=climbTower(w,false);
    walk(w,28,5);walk(w,4,14);
    assert.equal(w.snapshot().map.mapId,'r11_falls');
    walk(w,23,13,'north');board(w,'walk');
    assert.match(eventText(interact(w,'site.r11.truck')),/上锁/);
    assert.equal(clueNames(w).length,0);
    assert.ok(w.snapshot().flags.TOWER_PROOF && !w.snapshot().flags.TOWER_CONTACT);
    board(w,'drive');walk(w,28,15);walk(w,28,15);
    assert.equal(w.snapshot().map.mapId,'r09_salt');
    assert.equal(claimedBountyCount(w.snapshot().rewards),0);
});

function upgradeAbove(w,falls,first){
    const id=falls?crane:radio, contract=falls?scytheContract:echoContract;
    const destination=falls?[22,6]:[22,12];
    walk(w,...destination,'north');
    const paid=bag(w.snapshot()).money;
    fight(w,contract,'main');
    w=reload(w);
    const victory=bag(w.snapshot()).money;
    assert.equal(victory*10,paid*10+(falls?2300:2800));
    assert.match(southernObjective(w.snapshot().map.mapId,w.snapshot().flags),falls?/60000/:/78000/);
    board(w,'walk');walk(w,...(falls?[16,12]:[12,10]),'north');
    getPaid(w,id,contract);
    walk(w,...(falls?[6,17]:[6,8]),'north');
    interact(w,armor);
    const weapon=falls?'item.fc.3b':first?'item.tower.flare':'item.fc.3c';
    if(weapon==='item.tower.flare'){
        const preview=customerShelf(w,armor,'buy',crew[0]).options.find(o=>o.label.includes('标灯枪'));
        assert.match(preview.detail,/单体.*队友追打命中\+20点/);
    }
    equip(w,armor,weapon);
    assert.equal(person(w.snapshot()).actor.weapon,weapon);
    walk(w,...destination);board(w,'drive');
    walk(w,...(falls?[23,18]:[22,8]),'north');interact(w,garage);
    if(first){
        const old=bag(w.snapshot()).items.find(i=>i.templateId===(falls?'item.fc.48':'item.fc.45'));
        act(w,{type:'Shop',objectId:garage,offerId:'sell-main:'+old.instanceId});
        installAtGarage(w,falls?'item.fc.84':'item.fc.86');
    } else {
        act(w,{type:'Shop',objectId:garage,offerId:'sell:item.fc.82'});
    }
    if(!falls || first) {
        const rounds=car(w.snapshot()).vehicle.ammo, before=car(w.snapshot()).vehicle.mainGun;
        installAtGarage(w,falls?'item.fc.4a':'item.fc.4b');
        assert.equal(car(w.snapshot()).vehicle.ammo,falls?32:62);
        assert.ok(bag(w.snapshot()).items.some(i=>i.templateId===before && i.mainAmmo===rounds));
    }
    return reload(w);
}

function throughUpper(fallsFirst,t,prefix){
    let w=throughRelay(fallsFirst,t,prefix);
    walk(w,64,101);walk(w,11,0);walk(w,23,8);walk(w,18,0);
    walk(w,fallsFirst?0:29,9);walk(w,fallsFirst?0:28,15);
    const start=bag(w.snapshot()).money;
    let halfway;
    for(const first of [true,false]){
        const falls=first===fallsFirst;
        assert.equal(w.snapshot().map.mapId,falls?'r11_falls':'r11_tower');
        w=falls?liftBoth(w,fallsFirst):climbTower(w);
        w=upgradeAbove(w,falls,first);
        if(first){
            halfway=bag(w.snapshot()).money;
            assert.equal(halfway*10,start*10+(fallsFirst?7300:-100200));
            walk(w,falls?0:28,5);
            assert.equal(w.snapshot().map.mapId,'r12_coal');
            walk(w,falls?22:4,14);
        }
    }
    walk(w,fallsFirst?0:28,15);walk(w,fallsFirst?0:28,15);
    assert.equal(w.snapshot().map.mapId,'r09_salt');
    walk(w,15,9,'north');board(w,'walk');
    const record=eventText(interact(w,'site.r09.roster'));
    assert.match(record,fallsFirst?/先送来两张平安条/:/先到的是药箱/);
    assert.match(record,/人工|本人应声/);
    assert.match(record,/两枚新鲜/);
    board(w,'drive');walk(w,12,17);act(w,crossing('south',0));
    walk(w,0,12);walk(w,11,16);walk(w,11,16);
    w=reload(w);
    const s=w.snapshot();
    assert.equal(s.map.mapId,'r01_world');
    assert.equal(car(s).vehicle.mainGun,'item.fc.4b');
    assert.equal(claimedBountyCount(s.rewards),8+(prefix?3:0));
    assert.equal(bag(s).money*10,start*10+(fallsFirst?283600:544600));
    assert.equal(car(s).vehicle.engine,fallsFirst?'item.fc.84':'item.fc.86');
    assert.equal(car(s).vehicle.ammo,fallsFirst?62:60);
    assert.ok(s.flags.FALLS_RECORD && s.flags.TOWER_PROOF && s.flags.TOWER_CONTACT && s.flags.COAL_SOUTH_VISITED);
    assert.equal(clueNames(w).length,1);
    t.diagnostic(JSON.stringify({fallsFirst,start,halfway,returnGold:bag(s).money,main:car(s).vehicle.mainGun,engine:car(s).vehicle.engine,sp:car(s).vehicle.sp,ammo:car(s).vehicle.ammo}));
    return w;
}
for(const fallsFirst of [true,false])test('one vehicle, eight contracts, both flood rescues and radio evidence, first stop '+(fallsFirst?'falls':'tower'),t=>{
    throughUpper(fallsFirst,t);
});

test('the two drivers are absent and not interactable until they are rescued, even across saves',()=>{
    const w=stage('r11_falls',19,12);
    const visible=w=>fieldMarkers(maps.r11_falls,w.snapshot()).filter(o=>['npc.r11.wheel','npc.r11.medic'].includes(o.id)).length;
    assert.equal(visible(w),0);
    assert.ok(!dispatch(w,{type:'Interact',objectId:'npc.r11.wheel'}).ok);
    walk(w,16,12,'north');fireStory(w,crane,'liftPeople');
    const back=reload(w);
    assert.equal(visible(back),2);
    walk(back,19,12,'north');
    assert.match(eventText(interact(back,'npc.r11.wheel')),/白箱/);
    assert.ok(!back.snapshot().flags.FALLS_MEDICINE);
});

const forester='npc.r12.forester', firefighter='npc.r12.fireman', scholar='npc.r12.scholar';
const countItem=(w,id)=>bag(w.snapshot()).items.filter(i=>i.templateId===id).length;
function openForestRoad(w) {
    walk(w,10,7,'north');
    assert.match(eventText(interact(w,firefighter)),/下车/);
    assert.equal(countItem(w,'item.fc.a0'),0);
    board(w,'walk');const result=interact(w,firefighter);interact(w,firefighter);
    assert.equal(countItem(w,'item.fc.a0'),1,JSON.stringify([eventText(result),bag(w.snapshot()).items.map(i=>i.templateId)]));
    assert.match(ask(w.snapshot(),firefighter,'问怎么通车',firefighter),/接水口/);
    walk(w,12,6,'south');
    assert.equal(dispatch(w,{type:'Interact',objectId:'site.r12.fire'}).ok,false);
    walk(w,12,6,'north');
    assert.match(eventText(interact(w,'site.r12.fire')),/战车也能往返/);
    w=reload(w);
    assert.ok(w.snapshot().flags.COAL_CLEARED);
    assert.match(eventText(interact(w,'site.r12.fire')),/消炎栓收好了/);
    assert.equal(countItem(w,'item.fc.a0'),1);
    walk(w,10,7,'north');
    assert.match(ask(w.snapshot(),firefighter,'问怎么通车',firefighter),/灰底下/);
    board(w,'drive');walk(w,14,0);
    assert.equal(w.snapshot().map.mapId,'r12_town');
    return w;
}
function takeCanal(w){
    walk(w,1,8);board(w,'walk');
    const parked=car(w.snapshot()).position;
    walk(w,0,8);
    assert.equal(w.snapshot().map.mapId,'r12_canal');
    walk(w,8,6,'north');
    assert.match(eventText(interact(w,'site.r12.valve')),/管子瘪/);
    w=reload(w);
    assert.ok(w.snapshot().flags.COAL_VALVE);
    walk(w,12,0);
    assert.equal(w.snapshot().map.mapId,'r12_town');
    assert.ok(!w.snapshot().flags.COAL_CLEARED);
    walk(w,19,10,'north');interact(w,forester);
    assert.match(ask(w.snapshot(),forester,'问怎么泄压',forester),/旁管/);
    walk(w,0,14);walk(w,4,12);
    assert.equal(w.snapshot().map.mapId,'r12_coal');
    assert.deepEqual(car(w.snapshot()).position,parked);
    board(w,'drive');
    return reload(w);
}
function visitLab(w){
    walk(w,14,9);board(w,'walk');
    const parked=car(w.snapshot()).position;
    walk(w,14,8);walk(w,5,8,'north');
    assert.match(eventText(interact(w,scholar)),/不许代签/);
    assert.match(ask(w.snapshot(),scholar,'问闻苇',scholar),/塔上/);
    w=reload(w);
    assert.equal(countItem(w,'item.coal.page'),1);
    walk(w,12,5,'north');
    assert.match(eventText(interact(w,'site.r12.lens')),/铁梯/);
    assert.ok(w.snapshot().flags.COAL_LENS && w.snapshot().flags.COAL_COOLANT && !w.snapshot().flags.COAL_MANUAL);
    walk(w,8,0);walk(w,4,5,'north');interact(w,'site.r12.shade');
    w=reload(w);
    assert.ok(w.snapshot().flags.COAL_SHADE);
    walk(w,11,5,'north');
    const before=bag(w.snapshot()).money;
    fight(w,pupaContract,'personal');
    w=reload(w);
    assert.equal(bag(w.snapshot()).money,before+420);
    assert.match(southernObjective('r12_greenhouse',w.snapshot().flags),/110000G/);
    walk(w,8,12);walk(w,5,8,'north');
    getPaid(w,scholar,pupaContract);
    assert.equal(countItem(w,'item.coal.page'),1);
    walk(w,8,12);
    assert.deepEqual(car(w.snapshot()).position,parked);
    board(w,'drive');
    return reload(w);
}
function throughCoal(viaWater,t,prefix){
    let w=throughUpper(viaWater,t,prefix);
    const starting=bag(w.snapshot()).money;
    walk(w,64,101);walk(w,11,0);walk(w,23,8);walk(w,18,0);
    walk(w,viaWater?0:29,9);walk(w,viaWater?0:28,15);walk(w,viaWater?0:28,5);
    assert.equal(w.snapshot().map.mapId,'r12_coal');
    if(viaWater) w=takeCanal(w);
    w=openForestRoad(w);
    walk(w,23,12,'north');interact(w,garage);
    const fan=customerShelf(w,garage,'buy',fleet[0]).options.find(o=>o.label.includes('冷风机'));
    assert.match(fan.detail,/45%/);
    act(w,{type:'Shop',objectId:garage,offerId:'buy:item.fc.d5'});
    assert.equal(countItem(w,'item.fc.d5'),1);
    walk(w,22,15,'north');
    fight(w,furnaceContract,'main');w=reload(w);
    assert.equal(bag(w.snapshot()).money*10,starting*10-28600);
    assert.match(southernObjective('r12_town',w.snapshot().flags),/92000G/);
    walk(w,19,10,'north');board(w,'walk');getPaid(w,forester,furnaceContract);
    walk(w,6,12,'north');interact(w,armor);
    equip(w,armor,'item.coal.cloak');
    assert.equal(person(w.snapshot()).actor.armor,'item.coal.cloak');
    equip(w,armor,'item.fc.3d');
    assert.equal(person(w.snapshot()).actor.weapon,'item.fc.3d');
    walk(w,19,10);board(w,'drive');
    w=visitLab(w);
    walk(w,23,12,'north');interact(w,garage);
    installAtGarage(w,'item.fc.89');
    const oldAmmo=car(w.snapshot()).vehicle.ammo;
    const extraSale=prefix && !viaWater;
    if(viaWater || extraSale){
        const blocked=dispatch(w,{type:'Shop',objectId:garage,offerId:'buy:item.fc.4c',equipNow:true});
        assert.ok(!blocked.ok);
        assert.match(blocked.error,/零件库存已满/);
        const spare=bag(w.snapshot()).items.find(i=>i.templateId===(extraSale?'item.r01.long_cannon':'item.fc.4a'));
        act(w,{type:'Shop',objectId:garage,offerId:'sell-main:'+spare.instanceId});
    }
    installAtGarage(w,'item.fc.4c');
    assert.ok(bag(w.snapshot()).items.some(i=>i.templateId==='item.fc.4b' && i.mainAmmo===oldAmmo));
    walk(w,14,20);
    assert.equal(w.snapshot().map.mapId,'r12_coal');
    walk(w,viaWater?22:4,14);walk(w,viaWater?0:28,15);walk(w,viaWater?0:28,15);
    walk(w,15,9,'north');board(w,'walk');
    assert.match(eventText(interact(w,'site.r09.roster')),/代签无效/);
    board(w,'drive');walk(w,12,17);act(w,crossing('south',0));
    walk(w,0,12);walk(w,11,16);walk(w,11,16);
    w=reload(w);
    const s=w.snapshot(),tank=car(s).vehicle;
    assert.equal(s.map.mapId,'r01_world');
    assert.equal(claimedBountyCount(s.rewards),10+(prefix?3:0));
    assert.equal(tank.mainGun,'item.fc.4c');
    assert.equal(tank.engine,'item.fc.89');
    assert.equal(tank.ammo,32);
    assert.equal(bag(s).money*10,starting*10+10*(-3200+340+92000-22000-31800+420+110000-55800-54000+(viaWater?41000:extraSale?110:0)));
    assert.equal(!!s.flags.COAL_VALVE,viaWater);
    t.diagnostic(JSON.stringify({coal:viaWater?'canal':'road',starting,gold:bag(s).money,sp:tank.sp,ammo:tank.ammo,oldAmmo}));
    return w;
}
for(const viaWater of [true,false])test('charcoal town: ten contracts, new armor and vehicle and a signed page via '+(viaWater?'canal':'forest road'),t=>throughCoal(viaWater,t));

test('forest road requires an actual hydrant; the borrowed hydrant fits even when all regular slots are full',()=>{
    let w=stage('r12_coal',12,6,Array(8).fill('item.heal'));
    assert.match(eventText(interact(w,'site.r12.fire')),/消防员/);
    walk(w,10,7,'north');assert.match(eventText(interact(w,firefighter)),/接过消炎栓/);
    assert.ok(w.snapshot().flags.COAL_HYDRANT);
    w=reload(w);
    interact(w,firefighter);
    assert.equal(countItem(w,'item.fc.a0'),1);
    assert.equal(countItem(w,'item.heal'),8);
    const item=bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.a0');
    assert.ok(!dispatch(w,{type:'Party',action:'discardItem',instanceId:item.instanceId}).ok);
    assert.equal(countItem(w,'item.fc.a0'),1);
});
test('glasshouse research without a tower call or loose lenses uses the written instructions and respects first contact',()=>{
    for(const transcript of [false,true]){
        const s=structuredClone(stage('r12_lab',5,8).snapshot());
        if(transcript)s.flags.TOWER_TRANSCRIPT=true;
        const w=GameWorld.restore(maps,s);
        assert.match(eventText(interact(w,scholar)),transcript?/底稿/:/七号车/);
        assert.match(ask(w.snapshot(),scholar,'问闻苇',scholar),/转运所/);
        walk(w,12,5,'north');assert.match(eventText(interact(w,'site.r12.lens')),/手册/);
        assert.ok(!w.snapshot().flags.COAL_COOLANT);
        walk(w,7,5,'north');assert.match(eventText(interact(w,'site.r12.manual')),/铁梯/);
        assert.ok(reload(w).snapshot().flags.COAL_COOLANT);
    }
    const s=structuredClone(stage('r12_lab',12,5).snapshot());
    person(s).actor.weapon='item.fc.23';
    const w=GameWorld.restore(maps,s);
    interact(w,'site.r12.lens');
    assert.ok(w.snapshot().flags.COAL_LENS);
    assert.equal(person(w.snapshot()).actor.weapon,'item.fc.23');
});

const marshal='npc.r13.marshal',dispatchNpc='npc.r13.dispatch',wei='npc.r13.wei';
const wake='site.r13.wake',release='site.r13.release',power='site.r13.power',freight='site.r13.freight';
function visitOuterStation(w) {
    walk(w,14,0);
    assert.equal(w.snapshot().map.mapId,'r13_hub');
    walk(w,4,6,'north');board(w,'walk');
    assert.match(eventText(interact(w,'site.r13.record')),/陆衡.*拒签/);
    assert.ok(w.snapshot().flags.GRAVEL_RECORD);
    board(w,'drive');walk(w,7,12);
    assert.equal(w.snapshot().map.mapId,'r13_yard');
}
function reachWei(w) {
    walk(w,6,16);board(w,'walk');
    const parked=car(w.snapshot()).position;
    walk(w,6,15);
    assert.equal(w.snapshot().map.mapId,'r13_transfer');
    walk(w,12,5,'north');
    assert.ok(!storyAction(w,release,'freeCrew').enabled);
    assert.ok(!dispatch(w,{type:'Interact',objectId:release,action:'freeCrew'}).ok);
    walk(w,9,7,'north');
    assert.ok(!dispatch(w,{type:'Interact',objectId:wei}).ok);
    walk(w,9,5,'north');
    const text=eventText(interact(w,wake));
    assert.match(text,w.snapshot().flags.GRAVEL_RECORD?/已离站/:w.snapshot().flags.TOWER_CONTACT?/塔上/:w.snapshot().flags.TOWER_TRANSCRIPT?/发报底稿/:/玻璃/);
    fireStory(w,wake,'wakeWei',5);
    w=reload(w);
    assert.ok(w.snapshot().flags.GRAVEL_AWAKE);
    assert.deepEqual(car(w.snapshot()).position,parked);
    assert.equal(storyAction(w,wake,'wakeWei'),undefined);
    walk(w,9,7,'north');
    const speech=interact(w,wei).events.find(e=>e.presentation).presentation.lines;
    assert.equal(speech[0].speakerId,wei);
    assert.match(speech[0].text,w.snapshot().flags.GRAVEL_HUB_FIRST?/外站/:w.snapshot().flags.TOWER_CONTACT?/塔上/:w.snapshot().flags.TOWER_TRANSCRIPT?/底稿/:/闻苇/);
    assert.match(ask(w.snapshot(),wei,'问是谁代签',wei),/陆衡/);
    return w;
}
function givePage(w) {
    walk(w,9,7,'north');
    assert.equal(countItem(w,'item.coal.page'),1);
    assert.equal(atCounter(w,wei,'root').options[0].label,'先留在手里');
    fireStory(w,wei,'returnPage');
    w=reload(w);
    assert.equal(countItem(w,'item.coal.page'),0);
    assert.ok(w.snapshot().flags.COAL_PAGE && w.snapshot().flags.GRAVEL_PAGE_RETURNED);
    assert.match(ask(w.snapshot(),wei,'问是谁代签',wei),/原件/);
    return w;
}
function releaseCrew(w) {
    walk(w,12,5,'north');interact(w,release);
    fireStory(w,release,'freeCrew');
    w=reload(w);
    assert.match(eventText(interact(w,release)),/短哨/);
    return w;
}
function leaveTransfer(w) {
    const parked=car(w.snapshot()).position;
    walk(w,8,12);
    assert.equal(w.snapshot().map.mapId,'r13_yard');
    assert.deepEqual(car(w.snapshot()).position,parked);
    board(w,'drive');
}
test('gravel: missing the tower or hearing only a transcript never blocks rescue without the page, power or a single bounty',()=>{
    for (const dark of [false,true]) {
        const s=structuredClone(stage('r13_yard',14,20,[],true).snapshot());
        if(dark)Object.assign(s.flags,{TOWER_TRANSCRIPT:true,TOWER_SILENT:true});
        let w=reachWei(GameWorld.restore(maps,s));
        assert.equal(storyAction(w,wei,'returnPage'),undefined);
        w=releaseCrew(w);
        assert.ok(!w.snapshot().flags.GRAVEL_PAGE_RETURNED && !w.snapshot().flags.GRAVEL_REUNITED);
        leaveTransfer(w);
        visitOuterStation(w);
        assert.ok(!w.snapshot().flags.GRAVEL_HUB_FIRST);
        assert.equal(claimedBountyCount(w.snapshot().rewards),0);
    }
});
test('gravel: the bypass needs a tool and the hand crank still works with a full pack',()=>{
    let w=stage('r13_ramp',11,5);
    assert.match(eventText(interact(w,freight)),/工具箱/);
    assert.ok(!w.snapshot().flags.GRAVEL_FREIGHT);
    walk(w,3,6,'north');interact(w,'chest.r13.ramp');
    walk(w,11,5,'north');interact(w,freight);
    assert.equal(countItem(w,'item.fc.b7'),1);
    assert.ok(w.snapshot().flags.GRAVEL_FREIGHT && !w.snapshot().flags.GRAVEL_POWER);
    w=stage('r13_ramp',5,5,Array(8).fill('item.fc.ab'));
    interact(w,power);walk(w,11,5,'north');
    assert.match(eventText(interact(w,freight)),/活动把手/);
    assert.equal(countItem(w,'item.fc.ab'),8);
    assert.ok(reload(w).snapshot().flags.GRAVEL_FREIGHT);
});
test('gravel: page handover verifies the actual item owner and the shop cannot sell freight stock before the winch',()=>{
    const s=structuredClone(stage('r13_transfer',9,7,['item.coal.page']).snapshot());
    Object.assign(s.flags,{GRAVEL_AWAKE:true,COAL_PAGE:true});
    const member='actor.companion.mechanic',spot=person(s).position;
    s.flags.PARTY_MECHANIC=true;
    s.ecs.entities.push({entity:s.ecs.nextEntity++,components:{
        identity:{persistentId:member,kind:'actor',templateId:member},position:{...spot},
        partyMember:{role:'mechanic',name:'温缆',home:{...spot}},
        actor:{hp:62,maxHp:62,level:1,footTalent:0,drivingTalent:2},
        driver:{actorId:member,vehicleId:'',mode:'walk'}
    }});
    bag(s).items[0].ownerId=member;
    const w=GameWorld.restore(maps,s);
    assert.match(dispatch(w,{type:'Interact',objectId:wei,action:'returnPage'}).error,/领队/);
    assert.equal(countItem(w,'item.coal.page'),1);
    assert.ok(!w.snapshot().flags.GRAVEL_PAGE_RETURNED);
    const shop=structuredClone(stage('r13_pass',23,17,[],true).snapshot());
    bag(shop).money=200000;
    const p=GameWorld.restore(maps,shop);
    assert.match(dispatch(p,{type:'Shop',objectId:garage,offerId:'buy:item.gravel.fold',equipNow:true}).error,/检修坡/);
    assert.equal(bag(p.snapshot()).money,200000);
});

function toGravel(w,west) {
    walk(w,64,101);walk(w,11,0);walk(w,23,8);walk(w,18,0);
    walk(w,west?0:29,9);walk(w,west?0:28,15);walk(w,west?0:28,5);
    walk(w,14,0);walk(w,24,0);
    assert.equal(w.snapshot().map.mapId,'r13_pass');
    assert.equal(w.snapshot().flags.GRAVEL_VISITED,true);
    walk(w,1,14);board(w,'walk');
    const parked=car(w.snapshot()).position;
    walk(w,0,14);
    assert.equal(w.snapshot().map.mapId,'r13_ramp');
    if (west) {
        walk(w,5,5,'north');interact(w,power);
        assert.ok(!w.snapshot().flags.GRAVEL_FREIGHT);
    } else {
        act(w,{type:'UseSupply',itemId:'heal'});
        walk(w,3,6,'north');interact(w,'chest.r13.ramp');
        assert.equal(countItem(w,'item.fc.b7'),1);
        walk(w,11,5,'north');interact(w,freight);
        assert.ok(!w.snapshot().flags.GRAVEL_POWER);
    }
    w=reload(w);
    walk(w,8,12);assert.deepEqual(car(w.snapshot()).position,parked);board(w,'drive');
    return w;
}
function upgradePass(w,west) {
    walk(w,22,12,'north');fight(w,cutterContract,'main');
    w=reload(w);
    assert.match(southernObjective('r13_pass',w.snapshot().flags),/138000/);
    walk(w,10,12,'north');board(w,'walk');getPaid(w,marshal,cutterContract);
    walk(w,6,10,'north');interact(w,armor);
    equip(w,armor,'item.fc.1b');assert.equal(person(w.snapshot()).actor.protector,'item.fc.1b');
    assert.ok(atCounter(w,armor,'root').options.find(o=>o.label==='镜片工房'));
    if (west) {
        act(w,{type:'UseSupply',itemId:'heal'});
        act(w,{type:'Shop',objectId:armor,offerId:'buy:item.fc.bb'});
        act(w,{type:'Shop',objectId:armor,offerId:'optics.build.item.fc.25'});
        const gem=bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.25');
        act(w,{type:'Equipment',action:'equip',instanceId:gem.instanceId});
        assert.equal(person(w.snapshot()).actor.weapon,'item.fc.25');
    }
    walk(w,10,12);board(w,'drive');
    walk(w,23,17,'north');interact(w,garage);
    const sale=bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.47');
    act(w,{type:'Shop',objectId:garage,offerId:'sell-main:'+sale.instanceId});
    act(w,{type:'Shop',objectId:garage,offerId:west?'sell:item.fc.84':'sell:item.fc.86'});
    installAtGarage(w,'item.fc.90');
    const oldAmmo=car(w.snapshot()).vehicle.ammo;
    const gun=west?'item.fc.51':'item.gravel.fold';
    installAtGarage(w,gun);
    assert.equal(car(w.snapshot()).vehicle.mainGun,gun);
    assert.equal(car(w.snapshot()).vehicle.ammo,west?16:24);
    assert.ok(bag(w.snapshot()).items.some(i=>i.templateId==='item.fc.4c' && i.mainAmmo===oldAmmo));
    walk(w,...(west?[14,0]:[29,5]));
    assert.equal(w.snapshot().map.mapId,'r13_yard');
    return reload(w);
}
function throughGravel(west,t,prefix) {
    let w=throughCoal(west,t,prefix);
    const starting=bag(w.snapshot()).money;
    w=toGravel(w,west);
    w=upgradePass(w,west);
    const postShop=bag(w.snapshot()).money,expected=starting+510+138000-17600-(west?20400:0)+26000+(west?26250:34000)-89200-(west?86400:67400);
    assert.equal(Math.round(postShop*10),Math.round(expected*10));
    if(!west)visitOuterStation(w);
    w=reachWei(w);
    if(west) {w=givePage(w);assert.ok(!w.snapshot().flags.GRAVEL_FREED);w=releaseCrew(w);}
    else {w=releaseCrew(w);assert.ok(!w.snapshot().flags.GRAVEL_PAGE_RETURNED);w=givePage(w);}
    walk(w,9,7,'north');
    const reunion=interact(w,wei).events.find(e=>e.presentation).presentation.lines;
    assert.ok(reunion.some(row=>row.speakerId==='npc.r11.driver'));
    assert.match(reunion.at(-1).text,/接班/);
    w=reload(w);assert.ok(w.snapshot().flags.GRAVEL_REUNITED);
    interact(w,wei);leaveTransfer(w);
    if(west){
        walk(w,5,7,'north');board(w,'walk');interact(w,'site.r13.support');board(w,'drive');
    }
    walk(w,23,7,'north');fight(w,trainContract,'main');
    w=reload(w);
    assert.match(southernObjective('r13_yard',w.snapshot().flags),/180000/);
    walk(w,11,13,'north');board(w,'walk');getPaid(w,dispatchNpc,trainContract);
    assert.match(ask(w.snapshot(),dispatchNpc,'问七号车',dispatchNpc),/一个没少/);
    board(w,'drive');
    const before=bag(w.snapshot()).money;
    assert.equal(before*10,postShop*10+1806500);
    walk(w,20,17,'north');interact(w,garage);
    assert.ok(atCounter(w,garage,'root').options.every(o=>!o.label.includes('购买')));
    assert.ok(!dispatch(w,{type:'Shop',objectId:garage,offerId:'buy:item.fc.51'}).ok);
    const tank=car(w.snapshot()).vehicle;
    const cost=(tank.maxSp-tank.sp)*.1+((west?16:24)-tank.ammo)*4;
    act(w,{type:'Shop',objectId:garage,offerId:'refill'});
    assert.equal(Math.round(bag(w.snapshot()).money*10),Math.round((before-cost)*10));
    if(west)visitOuterStation(w);
    walk(w,...(west?[14,21]:[0,12]));walk(w,14,21);
    assert.equal(w.snapshot().map.mapId,'r12_town');
    walk(w,14,9);board(w,'walk');walk(w,14,8);walk(w,5,8,'north');
    const response=interact(w,scholar);
    assert.match(response.events.find(e=>e.presentation).presentation.lines[0].text,/小苇拿回原件/);
    assert.equal(countItem(w,'item.coal.page'),0);
    walk(w,8,12);board(w,'drive');walk(w,14,20);
    walk(w,west?22:4,14);walk(w,west?0:28,15);walk(w,west?0:28,15);
    walk(w,15,9,'north');board(w,'walk');
    assert.match(eventText(interact(w,'site.r09.roster')),/三人已撤出.*\n.*闻苇在桥头/);
    board(w,'drive');walk(w,12,17);act(w,crossing('south',0));
    walk(w,0,12);walk(w,11,16);walk(w,11,16);
    w=reload(w);
    const s=w.snapshot(),v=car(s).vehicle;
    assert.equal(s.map.mapId,'r01_world');
    assert.equal(claimedBountyCount(s.rewards),12+(prefix?3:0));
    assert.equal(v.engine,'item.fc.90');
    assert.equal(v.ammo,west?16:24);
    assert.equal(v.sp,v.maxSp);
    assert.equal(!!s.flags.GRAVEL_POWER,west);
    assert.equal(!!s.flags.GRAVEL_FREIGHT,!west);
    assert.equal(!!s.flags.GRAVEL_HUB_FIRST,!west);
    assert.ok(s.flags.GRAVEL_RECORD && s.flags.GRAVEL_FREED && s.flags.GRAVEL_AWAKE && s.flags.GRAVEL_REUNITED);
    t.diagnostic(JSON.stringify({gravel:west?'main':'freight',starting,postShop,cost,final:bag(s).money,sp:v.sp,ammo:v.ammo}));
    return w;
}
for(const west of [true,false])test('gravel: carry twelve contracts, signed consent and vehicle upgrades back via '+(west?'pass':'freight'),t=>throughGravel(west,t));

test('gravel: waking the driver first closes the old radio clue without forging a call, even when the tower is dark',()=>{
    const {chapterSideStories}=require('../.logic-build/simulation/systems/ChapterSideStories');
    for (const silent of [false,true]){
        const s=structuredClone(stage('r11_radio2',6,5).snapshot());
        Object.assign(s.flags,{TOWER_VISITED:true,TOWER_SILENT:silent,GRAVEL_AWAKE:true});
        const w=GameWorld.restore(maps,s);
        const story=chapterSideStories(w.snapshot()).find(row=>row.title==='话筒里的水声');
        assert.ok(story.complete);
        assert.match(story.text,/七号舱已经空/);
        assert.match(eventText(interact(w,'site.r11.voice')),silent?/底稿/:/七号舱空/);
        assert.ok(!reload(w).snapshot().flags.TOWER_CONTACT);
        for (const [map,id,reply] of [['r11_tower',radio,/水管/],['r12_lab',scholar,/搪瓷杯/]]){
            const visit=structuredClone(stage(map,5,8).snapshot());
            Object.assign(visit.flags,{GRAVEL_AWAKE:true,TOWER_SILENT:silent,TOWER_CONTACT:!silent});
            assert.match(ask(visit,id,'问闻苇',id),reply);
        }
    }
});

test('gravel: a full first tank confirms the SP cost once and carries the old cannon rounds separately',()=>{
    const s=structuredClone(stage('r13_pass',23,17,[],true).snapshot());
    bag(s).money=70000;
    s.flags.GRAVEL_FREIGHT=true;
    car(s).vehicle.ammo=13;
    const w=GameWorld.restore(maps,s), before=w.snapshot();
    const sale=atCounter(w,garage,{group:'buy',offerId:'buy:item.gravel.fold'});
    const pick=sale.options.find(o=>o.action.armorOption);
    assert.ok(pick?.enabled,JSON.stringify(sale));
    const {command,armorOption:{change}}=pick.action;
    assert.equal(change.fromSp-change.toSp,90);
    assert.match(dispatch(w,{...command,armorChange:undefined}).error,/900 kg.*90 SP/);
    assert.deepEqual(w.snapshot(),before);
    act(w,command);
    const after=reload(w).snapshot(),v=car(after).vehicle;
    assert.deepEqual([bag(after).money,v.mainGun,v.ammo,v.sp],[2600,'item.gravel.fold',24,change.toSp]);
    assert.equal(bag(after).items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,13);
});

test('gravel: repairs and bore shells at both garages leave SP and the current gun magazine intact',()=>{
    for (const [map,x] of [['r13_pass',23],['r13_yard',20]]){
        const s=structuredClone(stage(map,x,17,[],true).snapshot());
        Object.assign(car(s).vehicle,{sp:50,ammo:7,partDamage:{control:'damaged'}});
        bag(s).money=300;
        const w=GameWorld.restore(maps,s);
        act(w,{type:'Shop',objectId:garage,offerId:'shell:bore'});
        assert.equal(bag(w.snapshot()).money,268);
        act(w,{type:'Shop',objectId:garage,offerId:'repair'});
        const result=reload(w).snapshot(),v=car(result).vehicle;
        assert.ok(bag(result).money<268);
        assert.deepEqual([v.sp,v.ammo,v.loadedShells['shell.bore']],[50,7,1]);
        assert.ok(!v.partDamage?.control);
        assert.ok(!dispatch(w,{type:'Shop',objectId:garage,offerId:'repair'}).ok);
    }
});

const {chapterSideStories:hubJournal}=require('../.logic-build/simulation/systems/ChapterSideStories');
const {hubEnding,supplyPlan,hubRoutes,supplyNotes}=require('../.logic-build/simulation/systems/NorthernHub');
const {retirementEnding}=require('../.logic-build/simulation/systems/TownLifeSystem');
const {battleWarnings}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/BattleTargets.ts');
const terminal='site.r14.console', commander='enemy.r14.dispatcher';
function hubFixture(flags={},map='r14_core',x=14,y=3,drive=false) {
    const s=structuredClone(stage(map,x,y,[],drive).snapshot());
    Object.assign(s.flags,{GRAVEL_HUB_VISITED:true},flags);
    return GameWorld.restore(maps,s);
}
test('hub: each errand advances with its own prerequisites, including alternate supplies after a halt',()=>{
    assert.deepEqual(hubRoutes({}),[]);
    const f={GRAVEL_HUB_VISITED:true};
    const stop=id=>hubRoutes(f).find(r=>r.id===id)?.objectId;
    assert.deepEqual(hubRoutes(f).map(r=>r.id),['bridge','wind','falls','clinic','salt','tower']);
    assert.equal(stop('salt'),'site.r10.sluice');
    f.BRIDGE_DRAINED=true;
    assert.equal(stop('bridge'),undefined);
    assert.equal(stop('wind'),undefined);
    assert.equal(stop('salt'),'site.r10.tracks');
    assert.match(supplyNotes(f)[2].text,/先清出风井/);
    f.WIND_TRACKS=true;
    assert.equal(stop('salt'),'site.r10.platform');
    f.WIND_STATION=true;
    assert.equal(stop('salt'),'npc.r09.master');
    assert.match(supplyNotes(f)[2].text,/陶站长/);
    f.TOWER_SILENT=true;
    assert.equal(stop('tower'),'npc.r11.radio');
    assert.match(supplyNotes(f)[2].text,/陶站长.*程笛/);
    assert.equal(stop('falls'),'npc.r11.crane');
    f.FALLS_PEOPLE=true;
    assert.equal(stop('falls'),'site.r11.truck');
    assert.match(supplyNotes(f)[1].text,/挂好/);
    f.FALLS_HOOK=true;
    assert.equal(stop('falls'),'npc.r11.crane');
    assert.match(supplyNotes(f)[1].text,/黄钩挂好/);
    assert.equal(stop('clinic'),'site.r08.valve');
    f.WARD_VENT_OFF=true;
    assert.equal(stop('clinic'),'enemy.r08.stretcher');
    f.WARD_CLEAR=true;
    assert.equal(stop('clinic'),'npc.r08.patient');
    f.WARD_ESCORT=true;
    assert.equal(stop('clinic'),'npc.r08.nurse');
    f.WARD_RESCUED=true;
    assert.match(supplyNotes(f)[1].text,/林护士/);
    f.HUB_MEDICINE=f.HUB_DRIVERS=true;
    assert.equal(stop('dispatch'),commander);
    f.HUB_CLEAR=true;
    assert.equal(stop('dispatch'),terminal);
    f.HUB_HALTED=f.HUB_CLOSED=true;
    assert.deepEqual(hubRoutes(f).map(r=>r.id),['dispatch','ward']);
    f.HUB_RESUPPLIED=true;
    assert.equal(stop('dispatch'),undefined);
    assert.equal(stop('ward'),'site.r14.ward');
    f.HUB_WARD_OPEN=true;
    assert.equal(stop('ward'),'facility.r01.father');
    f.HUB_WARD_HOME=true;
    assert.deepEqual(hubRoutes(f),[]);
});
test('hub: all six errands resolve traversable exit pins across maps and ignore stale coordinates on reload',()=>{
    const load=require('./helpers/presentation-loader.cjs').loadPresentation;
    const {savedMapTrail,restoreMapTrail,trailWaypoint}=load('presentation/shared/FieldGuide.ts');
    const {trailSummary}=load('presentation/shared/RegionSurvey.ts');
    const start=hubFixture({R01_HOME:true,HUB_VISITED:true,HUB_CLEAR:true,COAL_CLEARED:true,GRAVEL_POWER:true,
        GRAVEL_FREIGHT:true,SALT_WINCH:true,LOCK_DRAINED:true,GRAVEL_RECORD:true}).snapshot();
    assert.equal(restoreMapTrail(start,{kind:'hub',route:'ward'}),undefined);
    for(const route of hubRoutes(start.flags)){
        const s=structuredClone(start), trail={hub:route.id};
        const raw=savedMapTrail(trail);
        assert.deepEqual(raw,{kind:'hub',route:route.id});
        assert.deepEqual(restoreMapTrail(s,{...raw,x:1,y:1,objectId:'fake'}),trail);
        const visited=new Set();
        while(true){
            const map=maps[s.map.mapId], pin=trailWaypoint(maps,s,trail);
            const loc=route.id+' @ '+map.id;
            assert.ok(!visited.has(map.id) && pin,loc);
            visited.add(map.id);
            const marker=fieldMarkers(map,s).find(m=>m.id===pin.id);
            const summary=trailSummary(maps,s,trail);
            assert.ok(summary && marker,loc);
            assert.doesNotMatch(summary.direction,/暂时/,loc);
            if (map.id===route.mapId) {assert.equal(marker.id,route.objectId);break;}
            const exit=map.portals.find(p=>p.x===marker.x && p.y===marker.y);
            assert.ok(exit && exit.fareKind!=='ferry',loc);
            s.map.mapId=exit.targetMapId;
            person(s).position={mapId:s.map.mapId,...maps[s.map.mapId].spawns[exit.targetSpawnId]};
        }
        Object.assign(s.flags,{BRIDGE_DRAINED:true,FALLS_MEDICINE:true,NORTH_RELAY:true});
        assert.equal(restoreMapTrail(s,raw),undefined);
    }
});
test('hub: delivery directs drivers to dismount at both the ward and the father, then clears the marker',()=>{
    const {trailSummary}=require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/RegionSurvey.ts');
    for(const [mapId,x,y,open] of [['r14_tunnel',18,9,false],['r01_town_room_father',7,5,true]]){
        const flags={R01_HOME:true,HUB_CLEAR:true,HUB_CLOSED:true,HUB_HANDOVER:true,HUB_WARD_OPEN:open};
        const s=structuredClone(hubFixture(flags,mapId,x,y,true).snapshot());
        const text=()=>trailSummary(maps,s,{hub:'ward'})?.direction;
        assert.equal(text(),'下车后朝北按 E '+(open?'交谈':'调查'));
        person(s).driver.mode='walk';
        assert.equal(text(),'朝北按 E '+(open?'交谈':'调查'));
        s.flags.HUB_WARD_HOME=true;
        assert.equal(text(),undefined);
    }
});
function confirmDispatch(w,choice) {
    const root=atCounter(w,terminal,'root');
    assert.deepEqual(root.options[0].action,{close:true});
    const page=root.options.find(row=>row.action.page?.hubChoice===choice);
    assert.ok(page?.enabled,JSON.stringify(page));
    const prompt=atCounter(w,terminal,page.action.page);
    assert.equal(prompt.options[0].action.back,true);
    assert.equal(prompt.options[1].action.command.action,choice);
    return act(w,prompt.options[1].action.command);
}
test('hub: all eight supply combinations gate handover, always permit emergency stop and preserve the original ending',()=>{
    for(let bits=0;bits<8;bits++){
        const flags={HUB_CLEAR:true,BRIDGE_DRAINED:!!(bits&1),FALLS_MEDICINE:!!(bits&2),NORTH_RELAY:!!(bits&4)};
        let w=hubFixture(flags);
        const first=eventText(interact(w,terminal));
        assert.match(first,/陆衡.*|采样/);
        assert.ok(w.snapshot().flags.HUB_LOG);
        const ready=bits===7;
        assert.equal(supplyPlan(w.snapshot().flags).ready,ready);
        const notes=hubJournal(w.snapshot()).filter(note=>/^[路药人] ·/.test(note.title));
        assert.deepEqual(notes.map(note=>note.complete),[1,2,4].map(n=>!!(bits&n)));
        const option=atCounter(w,terminal,'root').options.find(row=>row.label==='人工接力');
        assert.equal(option.enabled,ready);
        const before=w.snapshot();
        if(!ready) {
            assert.ok(!dispatch(w,{type:'Interact',objectId:terminal,action:'startRelay'}).ok);
            assert.deepEqual(w.snapshot(),before);
        } else {
            const relay=reload(w);
            confirmDispatch(relay,'startRelay');
            assert.equal(hubEnding(reload(relay).snapshot().flags),'relay');
            assert.ok(!dispatch(relay,{type:'Interact',objectId:terminal,action:'haltLine'}).ok);
            assert.equal(atCounter(relay,terminal,'root'),undefined);
        }
        confirmDispatch(w,'haltLine');
        w=reload(w);
        assert.equal(retirementEnding(w.snapshot()).title,'车站熄灯');
        assert.equal(atCounter(w,terminal,'root').options[1].enabled,ready);
        for(const action of ['startRelay','haltLine']) assert.ok(!dispatch(w,{type:'Interact',objectId:terminal,action}).ok);
        if(!ready) assert.ok(!dispatch(w,{type:'Interact',objectId:terminal,action:'resumeRelay'}).ok);
        const after=structuredClone(w.snapshot());
        Object.assign(after.flags,{WIND_STATION:true,HUB_MEDICINE:true,HUB_DRIVERS:true,GRAVEL_AWAKE:true});
        w=GameWorld.restore(maps,after);
        const lines=confirmDispatch(w,'resumeRelay').events.find(e=>e.presentation).presentation.lines;
        assert.ok(lines.some(line=>line.speakerId==='npc.r13.wei' && line.text.includes('不去')));
        w=reload(w);
        assert.equal(hubEnding(w.snapshot().flags),'restored');
        assert.equal(retirementEnding(w.snapshot()).title,'熄灯后的第一班车');
        assert.ok(w.snapshot().flags.HUB_HALTED && !w.snapshot().flags.HUB_HANDOVER && !w.snapshot().flags.HUB_WEI_SHIFT);
        assert.ok(!dispatch(w,{type:'Interact',objectId:terminal,action:'resumeRelay'}).ok);
        assert.equal(atCounter(w,terminal,'root'),undefined);
        assert.deepEqual(w.snapshot().rewards,before.rewards);
        assert.equal(bag(w.snapshot()).money,bag(before).money);
    }
});
test('hub: pharmacy and manual radio volunteers are independent alternatives with actual NPCs',()=>{
    for(const [map,x,y,id,action,prior,key] of [
        ['r08_clinic',8,7,'npc.r08.nurse','reserveMedicine','WARD_RESCUED','HUB_MEDICINE'],
        ['r11_tower',12,10,radio,'callDrivers','TOWER_SILENT','HUB_DRIVERS']
    ]){
        const denied=hubFixture({},map,x,y);
        assert.ok(!dispatch(denied,{type:'Interact',objectId:id,action}).ok);
        let w=hubFixture({[prior]:true,HUB_HALTED:true},map,x,y);
        interact(w,id);
        const request=storyAction(w,id,action);
        assert.ok(request?.enabled);
        const line=act(w,request.action.command).events.find(e=>e.presentation).presentation.lines[0];
        assert.equal(line.speakerId,id);
        w=reload(w);
        assert.ok(w.snapshot().flags[key]);
        assert.ok(!storyAction(w,id,action));
        assert.ok(!dispatch(w,request.action.command).ok);
    }
});
test('hub: station access, on-foot facing, archive variants and one-time relay stay separate from victory',()=>{
    const coolant='site.r14.coolant';
    const outer=hubFixture({},'r13_hub',3,8,true);
    assert.ok(!dispatch(outer,{type:'Interact',objectId:coolant}).ok);
    board(outer,'walk');
    assert.match(eventText(interact(outer,coolant)),/机房手册/);
    assert.ok(!outer.snapshot().flags.HUB_COOLANT);
    const closed=hubFixture();
    assert.ok(!dispatch(closed,{type:'Interact',objectId:terminal}).ok);
    assert.ok(!dispatch(closed,{type:'Interact',objectId:terminal,action:'haltLine'}).ok);
    const lab=hubFixture({R01_HUNTER_START:false,R01_WAKE:true,GRAVEL_RECORD:true},'r14_core',7,15);
    assert.match(eventText(interact(lab,'site.r14.log')),/心跳停止[\s\S]*外站录音/);
    assert.ok(!lab.snapshot().flags.HUB_CLEAR);
    const restored=hubFixture({HUB_CLEAR:true},'r14_coolant',8,7);
    assert.match(eventText(interact(restored,'site.r14.relay')),/电流表/);
    assert.ok(!restored.snapshot().flags.HUB_RELAY);
});
function dispatchFight(w){
    const original=w.snapshot();
    interact(w,commander);
    const battleId=w.snapshot().battle.id;
    const maxCommands=32*(w.snapshot().battle.partyIds?.length||1);
    for(let n=0;n<maxCommands && w.snapshot().battle.phase==='command';n++){
        const snap=w.snapshot();
        const units=snap.ecs.entities.map(e=>e.components.battleUnit).filter(u=>u?.side==='enemy' && u.hp>0);
        const car=units.find(u=>u.definitionId==='dispatcher_car');
        const action=/封锁车道|放电/.test(battleWarnings(snap).join())?{type:'Defend'}:
            {type:'Attack',targetId:(car||units[0]).unitId,weapon:car?'secondary':'main'};
        battleTurn(w,battleId,action);
    }
    assert.equal(w.snapshot().battle.outcome,'victory',JSON.stringify(w.snapshot().battle.log.slice(-5)));
    act(w,{type:'FinishBattle',battleId});
    assert.ok(w.snapshot().flags.HUB_CLEAR);
    assert.deepEqual(w.snapshot().rewards,original.rewards);
    assert.equal(bag(w.snapshot()).money,bag(original).money);
    assert.ok(!dispatch(reload(w),{type:'Interact',objectId:commander}).ok);
}
function throughHub(west,t,prefix) {
    let w=throughGravel(west,t,prefix);
    const start=w.snapshot();
    walk(w,64,101);walk(w,11,0);walk(w,23,8);walk(w,18,0);
    walk(w,west?0:29,9);walk(w,west?0:28,15);walk(w,west?0:28,5);
    walk(w,14,0);walk(w,24,0);walk(w,...(west?[14,0]:[29,5]));walk(w,14,0);
    assert.equal(w.snapshot().map.mapId,'r13_hub');
    if(west) {
        walk(w,3,8,'north');board(w,'walk');interact(w,'site.r14.coolant');
        assert.ok(w.snapshot().flags.HUB_COOLANT);
        board(w,'drive');walk(w,1,9);
        const parked=car(w.snapshot()).position;
        board(w,'walk');walk(w,0,9);
        walk(w,8,7,'north');interact(w,'site.r14.relay');
        walk(w,11,0);walk(w,7,15,'north');
        assert.match(eventText(interact(w,'site.r14.log')),/陆衡[\s\S]*闻苇[\s\S]*原件/);
        w=reload(w);walk(w,0,9);walk(w,7,12);
        assert.deepEqual(car(w.snapshot()).position,parked);board(w,'drive');
    }
    walk(w,7,0);w=reload(w);
    assert.equal(w.snapshot().map.mapId,'r14_core');
    assert.equal(!!w.snapshot().flags.HUB_RELAY,west);
    walk(w,20,10,'north');
    if(w.snapshot().flags.PARTY_FIGHTER) {
        const paid=bag(w.snapshot()).money;
        const used=[];
        for(const targetId of crew.slice(1)) {
            const {hp,maxHp}=byId(w.snapshot(),targetId).actor;
            if (hp===maxHp) continue;
            const med=bag(w.snapshot()).items.find(i=>i.templateId==='item.heal' && i.ownerId===targetId);
            assert.ok(med,targetId);
            act(w,{type:'Party',action:'useItem',targetId,instanceId:med.instanceId});
            assert.equal(byId(w.snapshot(),targetId).actor.hp,Math.min(maxHp,hp+100));
            assert.ok(!bag(w.snapshot()).items.some(i=>i.instanceId===med.instanceId));
            used.push({targetId,hp,maxHp});
        }
        assert.ok(used.length>0);
        assert.equal(bag(w.snapshot()).money,paid);
        w=reload(w);
        t.diagnostic(JSON.stringify({used,beforeCore:crewStatus(w.snapshot())}));
    }
    dispatchFight(w);
    if(w.snapshot().flags.PARTY_FIGHTER)t.diagnostic(JSON.stringify({afterCore:crewStatus(w.snapshot())}));
    w=reload(w);
    const v=car(w.snapshot()).vehicle;
    walk(w,14,3,'north');board(w,'walk');
    const verdict=eventText(interact(w,terminal));
    assert.match(verdict,/已备/);
    assert.equal(verdict.includes('批文'),!west);
    if (!west) assert.match(verdict,w.snapshot().flags.R01_HUNTER_START?/试车员死亡/:/你的名字.*心跳停止/);
    assert.ok(supplyPlan(w.snapshot().flags).ready);
    const result=confirmDispatch(w,west?'startRelay':'haltLine');
    if(west)assert.ok(result.events.find(e=>e.presentation).presentation.lines.some(line=>line.text.includes('我自己签')));
    w=reload(w);
    assert.equal(hubEnding(w.snapshot().flags),west?'relay':'halt');
    if(!west){
        interact(w,terminal);
        confirmDispatch(w,'resumeRelay');
        assert.ok(w.snapshot().flags.HUB_HALTED && w.snapshot().flags.HUB_RESUPPLIED);
    }
    assert.ok(w.snapshot().flags.HUB_WEI_SHIFT);
    driveHome(reload(w),west,t);
    board(w,'drive');walk(w,14,21);walk(w,7,12);walk(w,...(west?[14,21]:[0,12]));walk(w,14,21);
    walk(w,14,20);walk(w,west?22:4,14);walk(w,west?0:28,15);walk(w,west?0:28,15);
    walk(w,15,9,'north');board(w,'walk');
    assert.match(eventText(interact(w,'site.r09.roster')),west?/两个人|两个手印/:/停发的红章/);
    board(w,'drive');walk(w,12,17);act(w,crossing('south',0));walk(w,0,12);walk(w,11,16);walk(w,11,16);
    w=reload(w);
    assert.equal(w.snapshot().map.mapId,'r01_world');
    assert.equal(hubEnding(w.snapshot().flags),west?'relay':'restored');
    assert.equal(claimedBountyCount(w.snapshot().rewards),12+(prefix?3:0));
    assert.equal(bag(w.snapshot()).money,bag(start).money);
    t.diagnostic(JSON.stringify({relayCut:west,outcome:hubEnding(w.snapshot().flags),sp:v.sp,ammo:v.ammo,finalGold:bag(start).money}));
    return w;
}
for(const west of [true,false])test('hub: carry real resources from Anchor Bay via '+(west?'the maintenance shaft':'the front gate'),t=>throughHub(west,t));

function driveHome(w,west,t) {
    const ward='site.r14.ward', dad='facility.r01.father';
    const {portalAt}=require('../.logic-build/content/definitions/MapDefinition');
    assert.ok(w.snapshot().flags.HUB_CLOSED);
    board(w,'drive');walk(w,19,0);
    assert.equal(w.snapshot().map.mapId,'r14_tunnel');
    walk(w,18,11);board(w,'walk');walk(w,18,9,'north');
    const parked=car(w.snapshot()).position;
    assert.match(eventText(interact(w,ward)),w.snapshot().flags.R01_HUNTER_START?/敲了三下/:/你认得这扇门.*两张床/);
    const rescue=storyAction(w,ward,'openWard');
    assert.ok(rescue.enabled);
    act(w,rescue.action.command);w=reload(w);
    assert.ok(w.snapshot().flags.HUB_WARD_OPEN && !w.snapshot().flags.HUB_WARD_HOME);
    assert.ok(!dispatch(w,rescue.action.command).ok);
    assert.deepEqual(car(w.snapshot()).position,parked);
    walk(w,18,11);board(w,'drive');walk(w,12,0);
    const world=maps.r01_world, start=w.snapshot();
    assert.equal(start.map.mapId,world.id);
    assert.ok(fieldMarkers(world,start).some(m=>m.role==='exit' && m.x===43 && m.y===39));
    const route=findRoute(world,person(start).position,p=>portalAt(world,p)?.targetMapId==='r01_town','drive',start.flags);
    for(const direction of route){
        act(w,{type:'Move',direction});
        const battleId=w.snapshot().battle?.id;
        if(battleId===undefined) continue;
        for(let round=0;round<40 && w.snapshot().battle.phase==='command';round++){
            const enemy=w.snapshot().ecs.entities.map(e=>e.components.battleUnit).find(u=>u?.side==='enemy' && u.hp>0);
            battleTurn(w,battleId,{type:'Attack',targetId:enemy.unitId,weapon:'secondary'});
        }
        assert.equal(w.snapshot().battle.outcome,'victory');
        act(w,{type:'FinishBattle',battleId});
    }
    assert.equal(w.snapshot().map.mapId,'r01_town');
    board(w,'walk');
    const homeCar=car(w.snapshot()).position;
    const parking=w.snapshot().flags.PARTY_FIGHTER ? fleet.map(id=>byId(w.snapshot(),id).position) : null;
    walk(w,8,21);walk(w,7,5,'north');
    const arrived=interact(w,dad).events.find(e=>e.type==='Rested');
    assert.match(arrived.data.text,/折叠床/);
    assert.match(arrived.data.text,/热汤/);
    assert.match(arrived.data.text,west?/借扳手/:/我倒睡着了/);
    w=reload(w);
    assert.equal(w.snapshot().flags.HUB_WARD_HOME,true);
    assert.deepEqual(car(w.snapshot()).position,homeCar);
    if(parking) {
        assert.ok(parking.every(p=>p.mapId==='r01_town'));
        assert.deepEqual(fleet.map(id=>byId(w.snapshot(),id).position),parking);
        assert.ok(crew.every(id=>byId(w.snapshot(),id).position.mapId==='r01_town_room_father'));
    }
    assert.doesNotMatch(interact(w,dad).events.find(e=>e.type==='Rested').data.text,/折叠床/);
    const before=w.snapshot();
    const receipt=act(w,{type:'TownLife',objectId:dad,action:'retire'});
    assert.ok(receipt.events.some(e=>e.data.townLifeAction==='retire'));
    assert.equal(retirementEnding(w.snapshot()).title,west?'人工接力':'熄灯后的第一班车');
    assert.deepEqual(w.snapshot().ecs,before.ecs);
    assert.deepEqual(w.snapshot().rewards,before.rewards);
    if(parking) {
        walk(w,5,7);
        assert.equal(w.snapshot().map.mapId,'r01_town');
        walk(w,homeCar.x,homeCar.y);
        board(w,'drive');
    }
    t.diagnostic(JSON.stringify({home:west?'relay':'restored',roadSteps:route.length,sp:car(before).vehicle.sp,ammo:car(before).vehicle.ammo}));
}

test('vehicle climate supplies use the local shelf, travel with the car and resell for half after reload',()=>{
    const stores=[
        ['r08_clinic',19,11,'d6','气扇',1800,/毒气伤害降低45%/],
        ['r11_tower',22,8,'d4','暖风机',2800,/寒冰伤害降低45%/],
        ['r12_town',23,12,'d5','冷风机',3200,/喷火伤害降低45%/],
        ['r13_pass',23,17,'d3','空调',4800,/冰、火、毒气伤害降低25%/],
    ];
    for(const [map,x,y,code,name,price,detail] of stores){
        const id='item.fc.'+code;
        const save=structuredClone(stage(map,x,y,[],true).snapshot());
        bag(save).money=price;
        let w=GameWorld.restore(maps,save);
        interact(w,garage);
        const goods=atCounter(w,garage,'buy').options;
        const offers=goods.filter(option=>stores.some(row=>option.label.includes(row[4])));
        assert.equal(offers.length,1,map);
        assert.ok(offers[0].label.includes(name));
        assert.match(offers[0].detail,detail);
        const before=structuredClone(car(w.snapshot()).vehicle);
        act(w,{type:'Shop',objectId:garage,offerId:'buy:'+id});
        assert.equal(bag(w.snapshot()).money,0);
        assert.ok(!dispatch(w,{type:'Shop',objectId:garage,offerId:'buy:'+id}).ok);
        w=reload(w);
        const stock=bag(w.snapshot()).items.filter(i=>i.templateId===id);
        assert.equal(stock.length,1);
        assert.equal(inventoryOwner(stock[0]),car(w.snapshot()).identity.persistentId);
        assert.deepEqual(car(w.snapshot()).vehicle,before);
        act(w,{type:'Shop',objectId:garage,offerId:'sell:'+id});
        assert.equal(bag(w.snapshot()).money,price/2);
        assert.equal(countItem(w,id),0);
    }
});

const linenBed='site.r01.bed', manual='site.r12.manual';
function giftFixture(map,x,y,flags,cargo=[],parked=false) {
    const save=structuredClone(stage(map,x,y,cargo,parked && map==='r12_coal').snapshot());
    Object.assign(save.flags,flags);
    person(save).driver.mode='walk';
    if (map==='r01_town_room_father') person(save).position.facing='west';
    return GameWorld.restore(maps,save);
}

test('a volunteer can leave the sealed sample and fire cylinder behind, then collect each once on foot',()=>{
    for (const [map,x,y,objectId,action,id,flag,full] of [
        ['r12_lab',7,5,manual,'takeSample','item.fc.9d','COAL_MANUAL','item.heal'],
        ['r12_coal',10,7,firefighter,'takeCylinder','item.fc.d9','COAL_CLEARED','item.repair']
    ]) {
        const command={type:'Interact',objectId,action};
        const before=giftFixture(map,x,y,{});
        assert.ok(!dispatch(before,command).ok);
        const w=giftFixture(map,x,y,{[flag]:true},Array(8).fill(full),true);
        assert.match(dispatch(w,command).error,/满/);
        assert.equal(countItem(w,id),0);
        assert.ok(storyAction(w,objectId,action)?.enabled);
        if (action==='takeCylinder') {
            const away=giftFixture(map,x,y,{[flag]:true});
            assert.match(dispatch(away,command).error,/车.*身旁/);
        }
        const ready=giftFixture(map,x,y,{[flag]:true},[],true);
        interact(ready,objectId);
        assert.equal(countItem(ready,id),0);
        const item=storyAction(ready,objectId,action);
        assert.ok(item.enabled);
        const event=act(ready,item.action.command).events.find(e=>e.presentation);
        assert.equal(event.presentation.lines.length,2);
        const reloaded=reload(ready);
        assert.equal(countItem(reloaded,id),1);
        assert.ok(!dispatch(reloaded,command).ok);
        assert.equal(storyAction(reloaded,objectId,action),undefined);
    }
});

test('the two bundles under the bed are optional, independent and available only after returning home',()=>{
    const home='r01_town_room_father', gift=(action)=>({type:'Interact',objectId:linenBed,action});
    const before=giftFixture(home,2,3,{R01_HOME:true});
    assert.ok(!dispatch(before,gift('packBlue')).ok);
    const flags={R01_HOME:true,HUB_CLOSED:true,HUB_HOME:true,HUB_HALTED:true};
    const full=giftFixture(home,2,3,flags,Array(7).fill('item.heal'));
    act(full,gift('packBlue'));
    assert.match(dispatch(full,gift('packGrey')).error,/满/);
    assert.equal(countItem(full,'item.fc.c2'),0);
    assert.match(eventText(interact(full,linenBed)),/剩一个/);
    let w=giftFixture(home,2,3,flags);
    assert.match(eventText(interact(w,linenBed)),/旧衣箱/);
    assert.equal(atCounter(w,linenBed,'root').options[0].action.close,true);
    for(const [action,id] of [['packGrey','item.fc.c2'],['packBlue','item.fc.c1']]){
        const item=storyAction(w,linenBed,action);
        const result=act(w,item.action.command);
        assert.equal(result.events.find(e=>e.presentation).presentation.lines[1].speakerId,'npc.r01.town.father');
        w=reload(w);
        assert.equal(countItem(w,id),1);
        assert.ok(!dispatch(w,item.action.command).ok);
    }
    assert.match(eventText(interact(w,linenBed)),/纸条/);
    assert.equal(atCounter(w,linenBed,'root'),undefined);
});

for (const hunter of [true,false]) test('new game to retirement: '+(hunter?'hunter and handover':'lab and restored supply'),t=>{
    const w=require('./helpers/new-game-journey.cjs').startToPort(hunter);
    const origin=w.snapshot(), original=car(origin).identity.persistentId;
    t.diagnostic(JSON.stringify({hunter,port:bag(origin).money,sp:car(origin).vehicle.sp,rounds:car(origin).vehicle.ammo}));
    const end=throughHub(hunter,t,w).snapshot();
    assert.equal(car(end).identity.persistentId,original);
    assert.equal(!!end.flags.R01_HUNTER_START,hunter);
    assert.ok(end.flags.R01_FIRST_TANK && end.flags.HUB_CLOSED);
    for(const {id} of [portContract,wardContract,drillContract,anchorContract,rivetsContract,broodContract,
        scytheContract,echoContract,furnaceContract,pupaContract,cutterContract,trainContract])
        assert.equal(end.rewards[id],'claimed',id);
});

for(const hunter of [true,false])test('convoy to retirement: '+(hunter?'hunter and handover':'lab and restored supply'),t=>{
    const w=driveCrewToPort(t,hunter);
    walk(w,19,11,'north');
    const cash=bag(w.snapshot()).money;
    for (const recipientId of fleet) {
        const recipient=atCounter(w,garage,'supply').options.find(o=>o.action.page?.recipientId===recipientId);
        assert.ok(recipient,'garage must reach '+recipientId);
        const refill=atCounter(w,garage,recipient.action.page).options.find(o=>o.action.page?.offerId==='refill');
        assert.ok(refill,JSON.stringify(recipient));
        const confirmation=atCounter(w,garage,refill.action.page).options[0];
        assert.equal(confirmation.action.command.recipientId,recipientId);
        act(w,confirmation.action.command);
        const v=byId(w.snapshot(),recipientId).vehicle;
        assert.equal(v.sp,v.maxSp);
        assert.ok(v.ammo>0);
    }
    t.diagnostic(JSON.stringify({fleetRefill:Math.round((cash-bag(w.snapshot()).money)*10)/10}));
    const cargo=bag(w.snapshot()).items.filter(i=>inventoryOwner(i)===crew[0]);
    const spares=[...cargo.filter(i=>i.templateId==='item.heal').slice(1),...cargo.filter(i=>i.templateId==='item.scrap')];
    for(const [index,item] of spares.entries()){
        const items=bag(w.snapshot()).items;
        const ownerId=[crew[1+index%2],crew[2-index%2]].find(id=>inventoryHasSpace(items,id,item.templateId));
        if(!ownerId)break;
        act(w,{type:'Party',action:'moveItem',instanceId:item.instanceId,ownerId});
    }
    const end=throughHub(hunter,t,w).snapshot();
    assert.equal(!!end.flags.R01_HUNTER_START,hunter);
    assert.ok(end.flags.HUB_CLOSED);
    assert.deepEqual(crew.map(id=>byId(end,id).driver.vehicleId),fleet);
    for(const [i,id] of crew.entries()){
        assert.ok(byId(end,id).actor.hp>0);
        assert.deepEqual(byId(end,id).position,byId(end,fleet[i]).position);
    }
});

test('the falls crew keeps the line for a returning driver when the vehicle is too far or has full cargo',()=>{
    const w=stage('r11_falls',16,12,Array(8).fill('item.repair'),true);
    board(w,'walk');
    const claim={type:'Interact',objectId:crane,action:'takeLine'};
    assert.equal(dispatch(w,claim).ok,false);
    const save=structuredClone(w.snapshot());
    Object.assign(save.flags,{FALLS_MEDICINE:true,FALLS_PEOPLE:true,FALLS_SAVED:true,FALLS_ROPE:true});
    const full=GameWorld.restore(maps,save);
    const before=full.snapshot();
    assert.match(dispatch(full,claim).error,/车载道具栏满/);
    assert.deepEqual(full.snapshot(),before);
    bag(save).items.pop();
    const far=structuredClone(save);car(far).position.x=14;
    const other=GameWorld.restore(maps,far);
    assert.match(dispatch(other,claim).error,/吊机/);
    assert.equal(other.snapshot().flags.FALLS_LINE,undefined);
    const success=GameWorld.restore(maps,save);
    fireStory(success,crane,'takeLine');
    const restored=reload(success);
    assert.equal(restored.snapshot().flags.FALLS_LINE,true);
    assert.equal(storyAction(restored,crane,'takeLine'),undefined);
    const lines=bag(restored.snapshot()).items.filter(i=>i.templateId==='item.falls.line');
    assert.equal(lines.length,1);
    const {inventoryOwner,canDiscardItem}=require('../.logic-build/simulation/InventoryOwnership');
    assert.equal(inventoryOwner(lines[0]),person(save).driver.vehicleId);
    assert.equal(canDiscardItem(lines[0].templateId),false);
});

test('the radio desk installs one shortwave tuner after the switch, independently of bounty and volunteer recruitment',()=>{
    const w=stage('r11_tower',12,10,Array(8).fill('item.repair'),true);
    board(w,'walk');
    const claim={type:'Interact',objectId:radio,action:'takeTuner'};
    assert.equal(dispatch(w,claim).ok,false);
    const save=structuredClone(w.snapshot());
    Object.assign(save.flags,{TOWER_VISITED:true,TOWER_SILENT:true,HUB_VISITED:true});
    const full=GameWorld.restore(maps,save),before=full.snapshot();
    assert.match(dispatch(full,claim).error,/车载道具栏满/);
    assert.deepEqual(full.snapshot(),before);
    bag(save).items.pop();
    const far=structuredClone(save);car(far).position.x=14;
    const other=GameWorld.restore(maps,far);
    assert.match(dispatch(other,claim).error,/报务台/);
    assert.ok(!other.snapshot().flags.TOWER_TUNER);
    const ready=GameWorld.restore(maps,save);
    assert.ok(storyAction(ready,radio,'callDrivers'));
    assert.equal(storyAction(ready,radio,'takeTuner').label,'装上短波校准盒');
    fireStory(ready,radio,'takeTuner');
    const restored=reload(ready);
    assert.equal(restored.snapshot().flags.TOWER_TUNER,true);
    assert.equal(storyAction(restored,radio,'takeTuner'),undefined);
    assert.ok(storyAction(restored,radio,'callDrivers'));
    const items=bag(restored.snapshot()).items.filter(i=>i.templateId==='item.tower.tuner');
    assert.equal(items.length,1);
    const {inventoryOwner,canDiscardItem}=require('../.logic-build/simulation/InventoryOwnership');
    assert.equal(inventoryOwner(items[0]),person(save).driver.vehicleId);
    assert.equal(canDiscardItem(items[0].templateId),false);
});
