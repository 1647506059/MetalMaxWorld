const assert = require('node:assert/strict');
const { maps } = require('../../assets/resources/gameplay/v1/region01.json');
const { GameWorld } = require('../../.logic-build/simulation/GameWorld');
const { HERO, INVENTORY, TANK } = require('../../.logic-build/simulation/contracts/Contracts');
const { findRoute } = require('../../.logic-build/application/Navigation');
const { interactionInReach, portalAt } = require('../../.logic-build/content/definitions/MapDefinition');
const { startToPort } = require('./new-game-journey.cjs');

const mechanic = 'actor.companion.mechanic', fighter = 'actor.companion.fighter';
const wayfarer = 'vehicle.workshop.wayfarer', sandfin = 'vehicle.workshop.sandfin';
const shop = 'facility.r01.vehicle';
const crew = [HERO,mechanic,fighter];
const fleet = [TANK,wayfarer,sandfin];
const byId = (snapshot,id) => snapshot.ecs.entities.find(row=>row.components.identity?.persistentId===id).components;
const position = (snapshot,id=HERO) => byId(snapshot,id).position;
const driver = (snapshot,id=HERO) => byId(snapshot,id).driver;
const cash = snapshot => byId(snapshot,INVENTORY).inventory.money;

function driveCrewToDune(hunter=true) {
    let world = startToPort(hunter);
    const snapshot = () => world.snapshot();
    const map = () => maps[snapshot().map.mapId];
    const visited = new Set([map().id]);
    const act = command => {
        const result = world.dispatch(snapshot().commandSequence+1,command);
        assert.ok(result.ok,JSON.stringify([position(snapshot()),command,result.error]));
        if (result.snapshot.pending) {
            act({type:'CommitTransition',transitionId:result.snapshot.pending.id});
            visited.add(map().id);
        }
        return result;
    };
    function fight() {
        const battle = snapshot().battle;
        if (!battle) return;
        for (let n=0;n<72 && snapshot().battle.phase==='command';n++) {
            const s = snapshot(), actorId = s.battle.activeMemberId || HERO;
            const target = s.ecs.entities.map(e=>e.components.battleUnit)
                .find(unit=>unit?.side==='enemy' && unit.hp>0);
            const action = {type:'Attack',actorId,targetId:target.unitId,weapon:'personal'};
            const travel = driver(s,actorId);
            if (travel.mode==='drive') {
                const { vehicle } = byId(s,travel.vehicleId);
                if (vehicle.ammo) action.weapon = 'main';
                else if (vehicle.secondaryGun) action.weapon = 'secondary';
                else {
                    act({type:'BattleAction',battleId:battle.id,action:{type:'Defend',actorId}});
                    continue;
                }
            }
            act({type:'BattleAction',battleId:battle.id,action});
        }
        assert.equal(snapshot().battle.outcome,'victory',JSON.stringify(snapshot().battle.log.slice(-6)));
        act({type:'FinishBattle',battleId:battle.id});
    }
    function follow(goal) {
        const current = map(), s = snapshot();
        for (const direction of findRoute(current,position(s),goal,driver(s).mode,s.flags)) {
            const result = act({type:'Move',direction});
            assert.ok(result.events.some(event=>event.type==='Moved'),JSON.stringify(result.events));
            fight();
        }
    }
    function travel(x,y) { follow(point=>point.x===x && point.y===y); }
    function cross(target) {
        const current = map();
        follow(point=>portalAt(current,point,snapshot().flags)?.targetMapId===target);
        assert.equal(map().id,target,current.id+' -> '+target);
    }
    function at(id) {
        const object = map().objects.find(entry=>entry.id===id);
        assert.ok(object,map().id+'/'+id);
        follow(point=>interactionInReach(object,point,1));
    }
    function atCar(id) {
        const parked = position(snapshot(),id);
        assert.equal(parked.mapId,map().id,id);
        travel(parked.x,parked.y);
    }
    function board(mode) { act({type:'ChangeTravelMode',mode}); }
    function assign(id,car) {
        atCar(car);
        act({type:'Party',action:'assign',memberId:id,vehicleId:car});
    }
    function reload() {
        const before = JSON.parse(JSON.stringify(snapshot()));
        world = GameWorld.restore(maps,before);
        assert.deepEqual(snapshot(),before);
    }
    function mountFullFleet() {
        assign(mechanic,wayfarer);
        assign(fighter,sandfin);
        atCar(TANK);
        board('drive');
    }
    function assertDriving() {
        const s = snapshot();
        assert.deepEqual(crew.map(id=>[driver(s,id).mode,driver(s,id).vehicleId]),fleet.map(id=>['drive',id]));
        for (const [index,id] of crew.entries()) {
            assert.equal(position(s,id).mapId,map().id);
            assert.deepEqual(position(s,id),position(s,fleet[index]));
        }
    }

    cross('r02_tideworks');
    travel(21,6);
    act({type:'Interact',objectId:'enemy.r02.scrap'});
    assert.equal(snapshot().battle?.sourceObjectId,'enemy.r02.scrap');
    fight();
    assert.ok(snapshot().flags.TIDEWORKS_PUMP_CLEAR);
    cross('r01_world');
    cross('r01_pine');
    travel(map().spawns.garage.x,map().spawns.garage.y);
    board('walk');
    cross('r01_pine_room_vehicle');
    const mechanicNpc = 'npc.r02.mechanic.wen_lan';
    at(mechanicNpc);
    act({type:'Party',action:'recruit',objectId:mechanicNpc});
    assert.ok(snapshot().flags.PARTY_MECHANIC);
    at(shop);
    act({type:'Expedition',action:'acquire',objectId:shop,vehicleId:wayfarer});
    cross('r01_pine');
    assign(mechanic,wayfarer);
    atCar(TANK);
    board('drive');
    cross('r01_world');
    cross('r01_dune');
    assert.deepEqual(position(snapshot(),mechanic),position(snapshot(),wayfarer));
    assert.equal(position(snapshot(),wayfarer).mapId,'r01_dune');
    travel(map().spawns.garage.x,map().spawns.garage.y);

    const beforeInn = [TANK,wayfarer].map(id=>position(snapshot(),id));
    act({type:'Party',action:'formation',mode:'walk'});
    assert.deepEqual([HERO,mechanic].map(id=>driver(snapshot(),id).mode),['walk','walk']);
    cross('r01_dune_room_inn');
    assert.deepEqual([TANK,wayfarer].map(id=>position(snapshot(),id)),beforeInn);
    assert.equal(position(snapshot(),mechanic).mapId,'r01_dune_room_inn');
    const fighterNpc = 'npc.r03.fighter.qiao_lin';
    at(fighterNpc);
    act({type:'Party',action:'recruit',objectId:fighterNpc});
    assert.ok(snapshot().flags.PARTY_FIGHTER);
    reload();
    cross('r01_dune');
    assert.deepEqual([TANK,wayfarer].map(id=>position(snapshot(),id)),beforeInn);
    cross('r01_dune_room_vehicle');
    at(shop);
    const beforePurchase = cash(snapshot());
    act({type:'Expedition',action:'purchaseStock',objectId:shop,vehicleId:sandfin});
    assert.equal(cash(snapshot()),beforePurchase-480);
    cross('r01_dune');
    mountFullFleet();
    assertDriving();

    const parkedFleet = fleet.map(id=>position(snapshot(),id));
    act({type:'Party',action:'formation',mode:'walk'});
    assert.deepEqual(crew.map(id=>driver(snapshot(),id).mode),['walk','walk','walk']);
    cross('r01_dune_room_inn');
    assert.deepEqual(crew.map(id=>position(snapshot(),id).mapId),crew.map(()=>'r01_dune_room_inn'));
    assert.deepEqual(fleet.map(id=>position(snapshot(),id)),parkedFleet);
    reload();
    cross('r01_dune');
    assert.deepEqual(fleet.map(id=>position(snapshot(),id)),parkedFleet);
    mountFullFleet();
    assertDriving();
    reload();
    assertDriving();
    return {get world(){return world;},snapshot,act,travel,at,cross,assertDriving,reload,visited};
}

function driveCrewToPort(t,hunter=true) {
    const trip=driveCrewToDune(hunter);
    const {snapshot,cross,travel,assertDriving,reload,visited}=trip;
    cross('r01_world');
    assertDriving();
    travel(64,102);
    assertDriving();
    reload();
    assertDriving();
    cross('r07_port');
    assertDriving();
    reload();
    assertDriving();
    t.diagnostic(JSON.stringify({visited:[...visited],cash:cash(snapshot()),crew:fleet.map(id=>[id,position(snapshot(),id)])}));
    return trip.world;
}

module.exports={driveCrewToDune,driveCrewToPort,crew,fleet,byId};
