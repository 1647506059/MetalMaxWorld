const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { maps } = require('../tools/export-v1-content.cjs').build();

const HERO = 'actor.protagonist', TANK = 'vehicle.first';
const MECHANIC = 'actor.companion.mechanic', FIGHTER = 'actor.companion.fighter';
const shop = maps.r01_town_room_vehicle, father = maps.r01_town_room_father, field = maps.r03_windlock;
// Use an armed formation so the zero-SP vehicle pair cannot simply outlast the local fauna.
field.objects.find(object => object.id === 'enemy.r03.patrol').encounterTableId = 'encounter.r01.bounty';
const get = (snapshot, id) => snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === id).components;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const point = (map, x, y, facing) => ({ x,y,facing,mapId:map.id });

function at(snapshot, destination) {
    const ready = structuredClone(snapshot);
    ready.map.mapId = destination.mapId;
    get(ready,HERO).position = destination;
    return ready;
}

function recruitedCheckpoint() {
    const initial = structuredClone(new GameWorld(maps).snapshot());
    Object.assign(initial.flags,{ R01_HOME:true,R01_H07_BATTLE:true,R01_FIRST_TANK:true,
        R01_SURFACE:true,R01_FACTORY_OPEN:true,TIDEWORKS_PUMP_CLEAR:true });
    const recruit = (mapId, id, snapshot) => {
        const map = maps[mapId], npc = map.objects.find(object => object.id === id);
        const hero = point(map,npc.x,npc.y,'north');
        const world = GameWorld.restore(maps,at(snapshot,hero));
        const result = send(world,{ type:'Party',action:'recruit',objectId:id });
        assert.ok(result.ok,result.error);
        return result.snapshot;
    };
    const lead = get(initial,HERO);
    lead.driver.mode = 'walk';
    const first = get(initial,TANK);
    first.position = { ...maps.r01_town.spawns.garage,mapId:maps.r01_town.id };
    first.vehicle.partDamage = {};
    get(initial,'inventory.party').inventory.money = 1000;
    const mechanic = recruit('r01_pine_room_vehicle','npc.r02.mechanic.wen_lan',initial);
    const fighter = recruit('r01_dune_room_inn','npc.r03.fighter.qiao_lin',mechanic);
    const counter = shop.objects.find(object => object.id === 'facility.r01.vehicle');
    const dealer = GameWorld.restore(maps,at(fighter,point(shop,counter.x,counter.y+1,'north')));
    const bought = send(dealer,{ type:'Expedition',action:'purchase', objectId:counter.id });
    assert.ok(bought.ok,bought.error);

    const fallen = at(bought.snapshot,point(field,24,11,'north'));
    fallen.random.battle=2000;
    const hero=get(fallen,HERO), ally=get(fallen,MECHANIC), carried=get(fallen,FIGHTER);
    hero.actor.hp=1;
    hero.driver.mode='drive';
    get(fallen,TANK).position=hero.position;
    get(fallen,TANK).vehicle.sp=0;
    ally.actor.hp=1;
    ally.position=point(field,23,11,'north');
    ally.driver.mode='drive';
    ally.driver.vehicleId=GARAGE_SECOND;
    get(fallen,GARAGE_SECOND).position=ally.position;
    get(fallen,GARAGE_SECOND).vehicle.sp=0;
    carried.actor.hp=0;
    carried.partyMember.recovery='carried';
    carried.position=hero.position;
    return fallen;
}

test('late total defeat retries both failed scene stages before leaving both vehicles and reviving the leader', async () => {
    let rescueAttempts=0, sourceActivations=0;
    const port = { async prepare(map) {
        const attempt = map.id===father.id ? ++rescueAttempts : 0;
        if (attempt===1) throw new Error('fixture destination load failed');
        return { instanceId:map.id+'-'+attempt, async activate(){
            if (attempt===2) throw new Error('fixture destination activation failed');
            if (map.id===field.id && ++sourceActivations===2) throw new Error('fixture source activation failed');
        }, dispose(){} };
    }};
    const app = new GameApplication(maps,port,124,recruitedCheckpoint());
    try {
        assert.ok(await app.start());
        const balance=s=>s.ecs.entities.find(e=>e.components.inventory).components.inventory.money;
        const startingMoney=balance(app.snapshot);
        const opened=app.send({ type:'Interact',objectId:'enemy.r03.patrol' });
        assert.ok(opened.ok,opened.error);
        for (let i=0;i<18 && app.snapshot.battle.phase==='command';i++) {
            const battle=app.snapshot.battle;
            const defended=app.send({ type:'BattleAction',battleId:battle.id,action:{ type:'Defend',actorId:battle.activeMemberId } });
            assert.ok(defended.ok,defended.error);
        }
        const loss=app.snapshot;
        assert.equal(loss.battle.outcome,'defeat');
        const fee=Math.floor(startingMoney*.1);
        assert.equal(balance(loss),startingMoney-fee);
        assert.ok(loss.battle.log.at(-1).includes('损失 '+fee+'G'));
        const finish={ type:'FinishBattle',battleId:loss.battle.id };
        for (const error of ['load','activation']) {
            const asked=app.send(finish);
            assert.ok(asked.ok,asked.error);
            assert.equal(asked.snapshot.pending.targetMapId,father.id);
            assert.equal(asked.snapshot.battle.id,loss.battle.id);
            assert.equal(await app.completeSceneTransition(),false);
            assert.match(app.currentUpdate.scene.lastError,new RegExp(error+' failed'));
            assert.equal(app.snapshot.pending,null);
            assert.deepEqual(app.snapshot.battle,loss.battle);
            assert.deepEqual(app.snapshot.ecs,loss.ecs);
            assert.deepEqual(app.snapshot.townLife,loss.townLife);
            if (error === 'activation') {
                assert.equal(app.currentUpdate.scene.blocked,true);
                assert.ok(await app.recoverScene());
                assert.equal(app.currentUpdate.scene.blocked,false);
                assert.deepEqual(app.snapshot.ecs,loss.ecs);
            }
        }
        assert.equal(sourceActivations,3,'recovery restores the original field after its first reopening fails');
        assert.ok(app.send(finish).ok);
        assert.ok(await app.completeSceneTransition());
        const recovered=app.save(), leader=get(recovered,HERO);
        assert.equal(recovered.map.mapId,father.id);
        assert.equal(recovered.battle,null);
        assert.deepEqual(leader.position,{ ...father.spawns.entrance,mapId:father.id });
        assert.equal(leader.actor.hp,leader.actor.maxHp);
        assert.equal(leader.driver.mode,'walk');
        for (const id of [TANK,GARAGE_SECOND]) assert.deepEqual(get(recovered,id),get(loss,id));
        for (const id of [MECHANIC,FIGHTER]) {
            const ally=get(recovered,id);
            assert.equal(ally.partyMember.recovery,'down');
            assert.deepEqual(ally.position,ally.partyMember.home);
            assert.equal(ally.driver.mode,'walk');
            assert.equal(ally.driver.vehicleId,'');
        }
        assert.equal(recovered.townLife.battles.defeat,1);
        assert.equal(balance(recovered),startingMoney-fee,'scene retries cannot apply another fee');
        assert.deepEqual(GameWorld.restore(maps,recovered).snapshot(),recovered);
        assert.equal(app.send(finish).ok,false);
    } finally { app.dispose(); }
});
