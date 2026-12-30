const assert = require('node:assert/strict');
const { test } = require('node:test');
const { RIVETJAW_BOUNTY } = require('../.logic-build/content/definitions/BattleDefinition');
const { startToPort } = require('./helpers/new-game-journey.cjs');

for (const hunter of [true,false]) {
    test('a fresh '+(hunter?'hunter':'laboratory')+' game earns money and drives to Anchor Bay',t=>{
        const world = startToPort(hunter);
        const snapshot = world.snapshot();
        const components = id => snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
        const hero = components('actor.protagonist'), tank = components('vehicle.first');
        const {money,items} = components('inventory.party').inventory;
        assert.deepEqual(hero.position,{mapId:'r01_world',x:64,y:102,facing:'north'});
        assert.deepEqual(tank.position,hero.position);
        assert.equal(hero.driver.mode,'drive');
        assert.ok(snapshot.flags.R01_HOME && snapshot.flags.R01_FIRST_TANK);
        assert.equal(!!snapshot.flags.R01_HUNTER_START,hunter);
        if (hunter) assert.ok(snapshot.flags.R01_HUNTER_BRIEFED && snapshot.flags.R01_HUNTER_BOARDED);
        else assert.ok(snapshot.flags.R01_H07_BATTLE && snapshot.flags.R01_SURFACE);
        for (const id of [RIVETJAW_BOUNTY,'bounty.r01.road_spike','bounty.r01.signal_runner'])
            assert.equal(snapshot.rewards[id],'claimed',id);
        assert.equal(hero.actor.armor,'item.r01.vest');
        assert.equal(tank.vehicle.mainGun,'item.r01.long_cannon');
        assert.ok(tank.vehicle.ammo>8 && tank.vehicle.sp>50);
        assert.ok(money>=6000);
        assert.equal(snapshot.ecs.entities.filter(e=>e.components.partyMember).length,0);
        t.diagnostic(JSON.stringify({money,armor:hero.actor.armor,weapon:hero.actor.weapon,
            vehicle:tank.vehicle.name,sp:tank.vehicle.sp,ammo:tank.vehicle.ammo,items:items.map(item=>item.templateId)}));
    });
}
