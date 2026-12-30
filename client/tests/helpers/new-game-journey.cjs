const assert = require('node:assert/strict');
const { maps } = require('../../assets/resources/gameplay/v1/region01.json');
const { GameWorld } = require('../../.logic-build/simulation/GameWorld');
const { createHunterStart, HUNTER_RECYCLER } = require('../../.logic-build/simulation/HunterStart');
const { findRoute } = require('../../.logic-build/application/Navigation');
const { interactionInReach, portalAt } = require('../../.logic-build/content/definitions/MapDefinition');
const { RIVETJAW_BOUNTY, RIVETJAW_OBJECT } = require('../../.logic-build/content/definitions/BattleDefinition');
const { chapterActions, goldAfter } = require('../../.logic-build/simulation/ChapterServices');

const guild = 'facility.r01.guild';
const father = 'facility.r01.father';
const repair = 'facility.r01.vehicle';
const vehicleShop = 'facility.r01.vehicle-equipment';
const armory = 'facility.r01.equipment';
const protagonist = 'actor.protagonist';
const firstTank = 'vehicle.first';
const roadSpike = 'bounty.r01.road_spike';
const signalRunner = 'bounty.r01.signal_runner';
const byId = (snapshot,id) => snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const sameTile = (a,b) => a.x===b.x && a.y===b.y;

function journey(hunter) {
    const fresh = new GameWorld(maps);
    let world = hunter ? GameWorld.restore(maps,createHunterStart(fresh.snapshot(),maps,'路生')) : fresh;
    const snapshot = () => world.snapshot();
    const hero = () => byId(snapshot(),protagonist);
    const tank = () => byId(snapshot(),firstTank);
    const inventory = () => byId(snapshot(),'inventory.party').inventory;
    const map = () => maps[snapshot().map.mapId];
    function act(command) {
        const result = world.dispatch(snapshot().commandSequence+1,command);
        assert.ok(result.ok,JSON.stringify([hero().position,command,result.error]));
        if (result.snapshot.pending) act({type:'CommitTransition',transitionId:result.snapshot.pending.id});
        return result;
    }
    function reload() {
        const saved = JSON.parse(JSON.stringify(snapshot()));
        world = GameWorld.restore(maps,saved);
        assert.deepEqual(snapshot(),saved);
    }
    function fight() {
        const initial = snapshot().battle;
        if (!initial) return;
        for (let step=0;step<40 && snapshot().battle.phase==='command';step++) {
            const target = snapshot().ecs.entities
                .map(e=>e.components.battleUnit).find(unit=>unit?.side==='enemy' && unit.hp>0);
            const {vehicle} = tank();
            let weapon = 'personal';
            if (hero().driver.mode==='drive') {
                weapon = vehicle.secondaryGun && initial.source==='random' && !initial.bountyId && target.hp<=40
                    ? 'secondary' : vehicle.ammo ? 'main' : 'secondary';
            }
            act({type:'BattleAction',battleId:initial.id,action:{type:'Attack',weapon,targetId:target.unitId}});
        }
        assert.equal(snapshot().battle.outcome,'victory',JSON.stringify(snapshot().battle.log.slice(-5)));
        act({type:'FinishBattle',battleId:initial.id});
    }
    function follow(goal) {
        const current = map();
        for (const direction of findRoute(current,hero().position,goal,hero().driver.mode,snapshot().flags)) {
            const result = act({type:'Move',direction});
            assert.ok(result.events.some(event=>event.type==='Moved'),JSON.stringify([hero().position,result.events]));
            fight();
        }
    }
    function face(direction) {
        if (hero().position.facing!==direction) act({type:'Face',direction});
    }
    function travel(x,y,facing) {
        follow(point=>sameTile(point,{x,y}));
        if (facing) face(facing);
    }
    function cross(target) {
        const current = map();
        follow(point=>portalAt(current,point,snapshot().flags)?.targetMapId===target);
        assert.equal(map().id,target,'cross from '+current.id);
    }
    function at(id) {
        const object = map().objects.find(entry=>entry.id===id);
        assert.ok(object,map().id+'/'+id);
        follow(point=>interactionInReach(object,point,1));
    }
    const board = mode => act({type:'ChangeTravelMode',mode});
    const talk = (objectId,action) => act({type:'Interact',objectId,...(action ? {action} : {})});
    function trade(objectId,offerId,equipNow=false) {
        at(objectId);
        const before = inventory().money;
        const offer = chapterActions(snapshot(),map(),objectId).find(entry=>entry.command.offerId===offerId);
        assert.ok(offer?.enabled!==false && offer,JSON.stringify([offerId,offer?.detail,offer?.error,before,map().id]));
        act({type:'Shop',objectId,offerId,equipNow});
        if (offer.balanceAfter!==undefined) assert.equal(inventory().money,offer.balanceAfter);
    }
    function parkAndVisit(room) {
        board('walk');
        cross(room);
    }
    function leaveAndBoard() {
        cross('r01_town');
        follow(point=>sameTile(point,tank().position));
        board('drive');
    }
    function fillTank() {
        at(repair);
        if (chapterActions(snapshot(),map(),repair).some(offer=>offer.command.offerId==='repair' && offer.enabled))
            trade(repair,'repair');
        if (tank().vehicle.sp<tank().vehicle.maxSp) trade(repair,'armor:full');
        const refill = chapterActions(snapshot(),map(),repair).find(offer=>offer.command.offerId==='refill' && offer.enabled);
        if (refill) trade(repair,'refill');
    }
    function startFromHome() {
        assert.equal(map().id,'r01_town_room_father');
        talk(father);
        assert.ok(snapshot().flags.R01_HUNTER_BRIEFED);
        cross('r01_town');
        cross('r01_world');
        travel(31,34,'west');
        talk(HUNTER_RECYCLER);
        assert.ok(snapshot().flags.R01_FIRST_TANK);
        board('drive');
        assert.ok(snapshot().flags.R01_HUNTER_BOARDED);
        cross('r01_town');
    }
    function startBelowFactory() {
        assert.equal(map().id,'r01_lab');
        travel(7,6);
        talk('chapter.r01.toolbag');
        travel(14,6);
        assert.ok(snapshot().flags.R01_ALARM);
        travel(21,6);
        talk('chapter.r01.hazard');
        assert.ok(snapshot().flags.R01_BULKHEAD);
        travel(27,6);
        act({type:'Move',direction:'east'});
        assert.ok(snapshot().flags.R01_FALL);
        travel(25,14);
        talk('chapter.r01.power');
        travel(30,16);
        talk('chapter.r01.tank_terminal');
        const parked = tank().position;
        travel(parked.x,parked.y+1);
        board('drive');
        assert.ok(snapshot().flags.R01_FIRST_TANK);
        cross('r01_factory');
        travel(12,13);
        assert.ok(snapshot().flags.R01_H07_BATTLE);
        act({type:'Equipment',action:'install20mm'});
        travel(20,9);
        board('walk');
        travel(20,4);
        talk('chapter.r01.factory_switch');
        assert.ok(snapshot().flags.R01_FACTORY_OPEN);
        travel(20,9);
        board('drive');
        cross('r01_world');
        travel(30,35);
        assert.ok(snapshot().flags.R01_FATHER_NEWS);
        cross('r01_town');
        cross('r01_town_room_father');
        at(father);
        board('walk');
        talk(father);
        assert.ok(snapshot().flags.R01_HOME);
        board('drive');
        cross('r01_town');
    }
    function huntsAndSupplies() {
        parkAndVisit('r01_town_room_guild');
        at(guild);
        talk(guild,'notice');
        for (const bountyId of [roadSpike,signalRunner]) act({type:'FieldBounty',action:'notice',objectId:guild,bountyId});
        leaveAndBoard();

        cross('r01_town_room_vehicle');
        fillTank();
        cross('r01_town');
        cross('r01_world');
        at(RIVETJAW_OBJECT);
        talk(RIVETJAW_OBJECT);
        assert.equal(snapshot().battle?.sourceObjectId,RIVETJAW_OBJECT);
        fight();
        assert.equal(snapshot().rewards[RIVETJAW_BOUNTY],'pending');
        cross('r01_town');
        parkAndVisit('r01_town_room_guild');
        at(guild);
        const before = inventory().money;
        talk(guild,'report');
        assert.equal(snapshot().rewards[RIVETJAW_BOUNTY],'claimed');
        assert.ok(inventory().money>before);
        cross('r01_town');
        cross('r01_town_room_equipment');
        trade(armory,'buy:item.r01.vest',true);
        leaveAndBoard();
        cross('r01_town_room_vehicle');
        trade(vehicleShop,'buy:part.r01.cargo_engine',true);
        trade(vehicleShop,'buy:item.r01.long_cannon',true);
        fillTank();
        cross('r01_town');
        cross('r01_world');

        // Patrol a small loop on open ground inside the old-road hunting zone.
        const huntZone = map().encounterZones.find(zone=>zone.id==='zone.r01.wilderness');
        const loop = [{x:35,y:43},{x:37,y:43},{x:37,y:44},{x:35,y:44}];
        const pendingBoth = () => [roadSpike,signalRunner].every(id=>snapshot().rewards[id]==='pending');
        for (let pass=0;pass<64 && !pendingBoth();pass++) {
            for (const leg of loop) {
                assert.ok(leg.x>=huntZone.x && leg.x<huntZone.x+huntZone.width &&
                    leg.y>=huntZone.y && leg.y<huntZone.y+huntZone.height);
                travel(leg.x,leg.y);
                if (pendingBoth()) break;
            }
        }
        assert.ok(pendingBoth(),JSON.stringify([snapshot().rewards,tank().vehicle,snapshot().map]));
        cross('r01_town');
        parkAndVisit('r01_town_room_guild');
        at(guild);
        for (const [bountyId,payout] of [[roadSpike,3000],[signalRunner,5000]]) {
            const cash = inventory().money;
            act({type:'FieldBounty',action:'report',objectId:guild,bountyId});
            assert.equal(snapshot().rewards[bountyId],'claimed');
            assert.equal(inventory().money,goldAfter(cash,payout));
        }
        // Make room before heading south. Purchases, sales and recovered ammunition all use normal commands.
        cross('r01_town');
        cross('r01_town_room_tools');
        const tools='facility.r01.tools';
        for (const id of ['item.scrap','item.heal']) {
            while (inventory().items.filter(i=>i.templateId===id).length>(id==='item.heal'?1:0))
                trade(tools,'sell:'+id);
        }
        leaveAndBoard();
        cross('r01_town_room_vehicle');
        const spare=inventory().items.find(i=>i.templateId==='item.first_main_gun');
        trade(vehicleShop,'sell-main:'+spare.instanceId);
        trade(vehicleShop,'sell:part.first_engine');
        fillTank();
        cross('r01_town');
        cross('r01_world');
    }
    return {snapshot,inventory,hero,tank,travel,reload,startFromHome,startBelowFactory,huntsAndSupplies,
        completed:()=>world};
}

function startToPort(hunter) {
    const run = journey(hunter);
    if (hunter) run.startFromHome();
    else run.startBelowFactory();
    run.reload();
    run.huntsAndSupplies();
    run.travel(64,102,'north');
    run.reload();
    assert.equal(run.snapshot().map.mapId,'r01_world');
    assert.equal(run.hero().driver.mode,'drive');
    assert.equal(run.hero().actor.armor,'item.r01.vest');
    assert.equal(run.tank().vehicle.mainGun,'item.r01.long_cannon');
    assert.ok(run.inventory().money>=6000,JSON.stringify(run.inventory()));
    return run.completed();
}

module.exports = { startToPort };
