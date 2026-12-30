const assert=require('node:assert/strict');
const { test }=require('node:test');
const { maps }=require('../assets/resources/gameplay/v1/region01.json');
const { GameWorld }=require('../.logic-build/simulation/GameWorld');
const { findRoute }=require('../.logic-build/application/Navigation');
const { shopRecipients }=require('../.logic-build/simulation/ChapterServices');
const { driveCrewToDune,driveCrewToPort,crew,fleet,byId }=require('./helpers/crew-journey.cjs');

const {loadPresentation}=require('./helpers/presentation-loader.cjs');
const {fieldCrewOrders,fieldMemberStatus,fieldPartyRows,fieldRescueOrders,fieldSupplyRows}=loadPresentation('presentation/shared/FieldGuide.ts');
const {counterMenu}=loadPresentation('presentation/shared/CounterMenu.ts');
const {projectField}=loadPresentation('presentation/shared/FieldProjection.ts');

test('three drivers regroup beside the port gate, then tow a parked car across it and reassign it after reload',t=>{
    let w=driveCrewToPort(t);
    const snapshot=()=>w.snapshot();
    const drive=(id)=>byId(snapshot(),id).driver;
    const pos=(id)=>byId(snapshot(),id).position;
    function send(command){
        const r=w.dispatch(snapshot().commandSequence+1,command);
        assert.ok(r.ok,JSON.stringify([command,r.error]));
        if(r.snapshot.pending)send({type:'CommitTransition',transitionId:r.snapshot.pending.id});
    }
    function reload(){
        const saved=JSON.parse(JSON.stringify(snapshot()));
        w=GameWorld.restore(maps,saved);
        assert.deepEqual(snapshot(),saved);
    }
    const port=snapshot();
    // Trading the two flank cars leaves the leader in the exit lane. Neither
    // crossing the gate nor boarding from a saved parking row may undo the swap.
    const exchange=w.partyTravelChoices().find(({command})=>
        command.action==='swapDrivers' && command.memberId===crew[1] && command.otherId===crew[2]);
    const stalls=fleet.map(pos);
    send(exchange.command);
    assert.deepEqual(fleet.map(pos),stalls);
    send({type:'Move',direction:'south'});
    assert.equal(snapshot().map.mapId,'r01_world');
    const assigned=[fleet[0],fleet[2],fleet[1]];
    assert.deepEqual(crew.map(id=>drive(id).vehicleId),assigned);
    const outside=fleet.map(pos);
    send({type:'Party',action:'formation',mode:'walk'});
    reload();
    send({type:'Party',action:'formation',mode:'drive'});
    assert.deepEqual(fleet.map(pos),outside);
    send({type:'Move',direction:'north'});
    reload();
    assert.equal(snapshot().map.mapId,'r07_port');
    assert.deepEqual(crew.map(id=>drive(id).vehicleId),assigned);
    for (const [i,id] of assigned.entries()) assert.deepEqual(pos(id),pos(crew[i]));
    w=GameWorld.restore(maps,port);
    send({type:'Move',direction:'south'});
    reload();
    assert.equal(snapshot().map.mapId,'r01_world');
    assert.deepEqual(crew.map(id=>[pos(id).x,pos(id).y]),[[64,102],[65,102],[63,102]]);
    for(const [i,id] of fleet.entries())assert.deepEqual(pos(id),pos(crew[i]));
    const world=maps.r01_world, gate=world.portals.find(p=>p.targetMapId==='r07_port');
    const {views}=require('../assets/resources/gameplay/v1/region01.json');
    for(const [w,h] of [[10,15],[24,12]]){
        const camera={x:pos(crew[0]).x-w/2,y:pos(crew[0]).y-h/2};
        const field=projectField(world,views.r01_world,snapshot(),camera,pos(crew[0]),pos(fleet[0]),w*32,h*32,
            {signPlacement:'world'});
        const sign=field.objects.find(o=>o.id==='landmark.r07.port');
        assert.equal(sign.sign.title,'锚湾港');
        assert.ok(sign.label,'the convoy must not hide the sign');
        assert.equal(sign.label.x+sign.label.width/2,(gate.x+.5-camera.x)*32);
        assert.ok(sign.label.y+sign.label.height<=(gate.y-camera.y)*32);
    }
    send({type:'Move',direction:'north'});
    assert.equal(snapshot().map.mapId,'r07_port');
    w=GameWorld.restore(maps,port);
    const tow={type:'Expedition',action:'tow',vehicleId:fleet[2]};
    const before=snapshot();
    assert.equal(w.dispatch(before.commandSequence+1,tow).ok,false);
    assert.deepEqual(snapshot(),before);
    send({type:'Party',action:'assign',memberId:crew[2],vehicleId:''});
    send(tow);
    send({type:'Move',direction:'south'});
    assert.equal(snapshot().map.mapId,'r01_world');
    reload();
    assert.equal(drive(crew[0]).towedVehicleId,fleet[2]);
    assert.equal(pos(fleet[2]).mapId,'r01_world');
    assert.equal(drive(crew[2]).mode,'walk');
    assert.ok(!w.partyTravelChoices().some(o=>o.changes.some(c=>c.vehicleId===fleet[2])));
    // Leave the third vehicle on the road on a second branch of this same trip.
    const hitched=JSON.parse(JSON.stringify(snapshot()));
    send({type:'Expedition',action:'releaseTow'});
    send({type:'Move',direction:'north'});
    assert.equal(snapshot().map.mapId,'r07_port');
    const shop='facility.r01.vehicle-equipment';
    for(const direction of findRoute(maps.r07_port,pos(crew[0]),p=>p.x===19 && p.y===11,'drive',snapshot().flags))
        send({type:'Move',direction});
    if(pos(crew[0]).facing!=='north')send({type:'Face',direction:'north'});
    const atCounter=snapshot();
    assert.equal(pos(fleet[2]).mapId,'r01_world');
    assert.deepEqual(shopRecipients(atCounter,maps.r07_port,shop,'supply').map(r=>r.id),fleet.slice(0,2));
    const remote=w.dispatch(atCounter.commandSequence+1,{type:'Shop',objectId:shop,recipientId:fleet[2],offerId:'refill'});
    assert.equal(remote.ok,false);
    assert.match(remote.error,/未停在本镇/);
    assert.deepEqual(snapshot(),atCounter);

    w=GameWorld.restore(maps,hitched);
    send({type:'Move',direction:'north'});
    assert.equal(snapshot().map.mapId,'r07_port');
    send({type:'Expedition',action:'releaseTow'});
    reload();
    assert.ok(!drive(crew[0]).towedVehicleId);
    send({type:'Party',action:'formation',mode:'drive'});
    for(const [i,id] of crew.entries()){
        assert.equal(drive(id).vehicleId,fleet[i]);
        assert.deepEqual(pos(id),pos(fleet[i]));
    }
});

test('an injured fighter can be found by room, rescued by either route and reunited with the parked Sandfin',t=>{
    const trip=driveCrewToDune();
    const {act,snapshot,cross,travel,at,assertDriving,reload}=trip;
    const [hero,wen,qiao]=crew;
    const unit=id=>byId(snapshot(),id);
    const bag=()=>unit('inventory.party').inventory;
    const group=mode=>act({type:'Party',action:'formation',mode});
    const pill=()=>bag().items.find(i=>i.templateId==='item.fc.b1');
    const shop='facility.r01.tools';
    group('walk');
    cross('r01_dune_room_tools');
    at(shop);
    const initialCash=bag().money;
    act({type:'Shop',objectId:shop,recipientId:wen,offerId:'buy:item.fc.b1'});
    assert.equal(bag().money,initialCash-540);
    assert.equal(pill().ownerId,wen);
    const dose={type:'Party',action:'useItem',instanceId:pill().instanceId,targetId:qiao};
    cross('r01_dune');
    const garage=maps.r01_dune.spawns.garage;
    travel(garage.x,garage.y);
    group('drive');
    assertDriving();
    act({type:'Party',action:'assign',memberId:qiao,vehicleId:''});
    const parked=unit(fleet[2]);
    cross('r01_world');
    for (const direction of findRoute(maps.r01_world,unit(hero).position,p=>p.x===64&&p.y===102,'drive',snapshot().flags)) {
        act({type:'Move',direction});
        if (snapshot().battle) break;
    }
    const battleId=snapshot().battle.id;
    // Leave the fighter on foot to protect the two drivers in a real encounter.
    for (let i=0;i<480 && snapshot().battle.phase==='command';i++) {
        const s=snapshot(),actorId=s.battle.activeMemberId;
        const enemy=s.ecs.entities.map(e=>e.components.battleUnit).find(u=>u?.side==='enemy' && u.hp>0);
        const action=actorId===qiao ? {type:'Skill',skill:'protect',actorId}
            : unit(qiao).actor.hp>0 ? {type:'Defend',actorId}
            : {type:'Attack',targetId:enemy.unitId,weapon:'main',actorId};
        act({type:'BattleAction',battleId,action});
    }
    assert.equal(snapshot().battle.outcome,'victory');
    const rounds=snapshot().battle.round;
    act({type:'FinishBattle',battleId});
    reload();
    const fallen=snapshot();
    assert.equal(unit(qiao).partyMember.recovery,'down');
    assert.deepEqual(unit(qiao).position,unit(qiao).partyMember.home);
    assert.deepEqual(unit(fleet[2]),parked);
    const room=maps.r01_dune_room_inn;
    const [where]=fieldRescueOrders(fallen,maps);
    assert.equal(where.ready,false);
    assert.ok(where.detail.includes(room.title));
    assert.ok(fieldMemberStatus(fallen,maps).find(row=>row.name==='乔临').warning.includes(room.title));
    assert.ok(fieldPartyRows(fallen,maps).find(row=>row.name==='乔临').warning.includes(room.title));
    assert.ok(fieldSupplyRows(fallen,maps.r01_world,maps).find(row=>row.instanceId===dose.instanceId)
        .targets.find(row=>row.id===qiao).detail.includes(room.title));
    for (const command of [where.command,dose]) {
        assert.equal(trip.world.dispatch(fallen.commandSequence+1,command).ok,false);
        assert.deepEqual(snapshot(),fallen);
    }
    cross('r01_dune');
    travel(garage.x,garage.y);
    group('walk');
    cross(room.id);
    reload();
    const inn=room.objects.find(o=>o.id==='r01_dune.inn');
    const treatment=()=>counterMenu(snapshot(),room,inn,'root').options.find(o=>o.label==='救治队员');
    assert.equal(treatment(),undefined);
    const here=snapshot();
    const rescue=fieldCrewOrders(here,room,trip.world.partyTravelChoices(),undefined,maps).rows.find(row=>row.label==='接回乔临');
    assert.equal(rescue.enabled,true);
    const budget=bag().money;

    // Direct use consumes the mechanic's single pill and restores half health.
    const alternate=GameWorld.restore(maps,JSON.parse(JSON.stringify(here)));
    const used=alternate.dispatch(here.commandSequence+1,dose);
    assert.ok(used.ok,used.error);
    const revivedHp=Math.ceil(byId(here,qiao).actor.maxHp/2);
    assert.ok(used.events.some(e=>e.data.text==='温缆用再生丸救起乔临，恢复 '+revivedHp+' HP。'));
    const saved=GameWorld.restore(maps,JSON.parse(JSON.stringify(used.snapshot))).snapshot();
    const treated=byId(saved,qiao);
    assert.equal(treated.actor.hp,Math.ceil(treated.actor.maxHp/2));
    assert.equal(treated.partyMember.recovery,undefined);
    assert.equal(byId(saved,'inventory.party').inventory.money,budget);
    assert.ok(!byId(saved,'inventory.party').inventory.items.some(i=>i.instanceId===dose.instanceId));
    assert.equal(alternate.dispatch(saved.commandSequence+1,dose).ok,false);

    // The inn treats carried members for free and preserves the dose.
    act(rescue.command);
    reload();
    assert.equal(unit(qiao).partyMember.recovery,'carried');
    assert.equal(fieldRescueOrders(snapshot(),maps)[0].ready,false);
    at(inn.id);
    assert.match(treatment().detail,/乔临.*免费/);
    assert.equal(counterMenu(snapshot(),room,inn,'root').options[0].label,'救治队员');
    act(treatment().action.command);
    reload();
    assert.equal(treatment(),undefined);
    assert.equal(unit(qiao).actor.hp,unit(qiao).actor.maxHp);
    assert.equal(fieldRescueOrders(snapshot(),maps).length,0);
    assert.equal(pill().instanceId,dose.instanceId);
    assert.equal(bag().money,budget);
    assert.deepEqual(unit(fleet[2]),parked);
    cross('r01_dune');
    travel(garage.x,garage.y);
    group('drive');
    reload();
    assertDriving();
    t.diagnostic(JSON.stringify({rounds,waiting:room.title,budget,pill:treated.actor.hp,inn:unit(qiao).actor.hp,car:unit(qiao).driver.vehicleId}));
});
