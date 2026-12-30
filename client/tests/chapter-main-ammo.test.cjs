const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterActions } = require('../.logic-build/simulation/ChapterServices');
const { passable, interactionInReach } = require('../.logic-build/content/definitions/MapDefinition');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');

const { counterMenu } = loadPresentation('presentation/shared/CounterMenu.ts');
const { fieldInventoryRows } = loadPresentation('presentation/shared/FieldGuide.ts');
const parts = state => state.ecs.entities.map(e=>e.components);
const restore = state => GameWorld.restore(maps,state);
const send = (world,command) => world.dispatch(world.snapshot().commandSequence+1,command);

test('the locker and field inventory display and move same-model cannons with different ammunition separately', () => {
    const map=maps.r01_town_room_tools, counter=map.objects.find(o=>o.id==='facility.r01.tools');
    const templateId='item.first_main_gun';
    const rounds0={instanceId:'cannon.empty',templateId,mainAmmo:0};
    const rounds7={instanceId:'cannon.partial',templateId,mainAmmo:7};
    const roundsFull={instanceId:'cannon.old.save',templateId};
    const save=structuredClone(new GameWorld(maps).snapshot());
    const [hero,tank,bag]=parts(save);
    save.flags.R01_HOME=true;
    save.flags.R01_FIRST_TANK=true;
    const point=[[0,1],[1,0],[-1,0],[0,0]].map(([dx,dy])=>({
        x:counter.x+dx,y:counter.y+dy,mapId:map.id,facing:'north',
    })).find(p=>passable(map,p,'walk') && interactionInReach(counter,p,1));
    assert.ok(point);
    save.map.mapId=map.id;
    hero.position=point;
    hero.driver.mode='walk';
    tank.position={...point};
    bag.inventory.items=[rounds0,rounds7,roundsFull];
    const world=restore(save);
    const list=(world,page)=>counterMenu(world.snapshot(),map,counter,page).options;
    const rows=fieldInventoryRows(bag.inventory.items,'vehicle.first');
    assert.deepEqual(rows.map(row=>row.mainAmmo),[0,7,32]);
    const outgoing=list(world,'deposit');
    assert.deepEqual(outgoing.map(row=>row.detail),['余弹 0/32 发','余弹 7/32 发','余弹 32/32 发']);
    assert.ok(send(world,outgoing[0].action.command).ok);
    assert.ok(send(world,outgoing[1].action.command).ok);

    const saved=world.snapshot();
    assert.deepEqual(saved.townLife.storage,[rounds0,rounds7]);
    for (const invalidAmmo of [-1,1.5,33,'7',null]) {
        const badBag=structuredClone(saved);
        parts(badBag)[2].inventory.items[0].mainAmmo=invalidAmmo;
        assert.throws(()=>restore(badBag),/Invalid stored main cannon ammunition/);
        const badLocker=structuredClone(saved);
        badLocker.townLife.storage[0].mainAmmo=invalidAmmo;
        assert.throws(()=>restore(badLocker),/Invalid town life state/);
    }
    const reopened=restore(saved);
    const incoming=list(reopened,'withdraw');
    assert.deepEqual(incoming.map(row=>row.detail),['余弹 0/32 发','余弹 7/32 发']);
    assert.ok(send(reopened,incoming[1].action.command).ok);
    const swapped=chapterActions(reopened.snapshot(),map).find(o=>o.command.instanceId===rounds7.instanceId);
    assert.ok(swapped?.enabled);
    assert.ok(send(reopened,swapped.command).ok);
    assert.equal(parts(reopened.snapshot())[1].vehicle.ammo,7);
    assert.deepEqual(reopened.snapshot().townLife.storage,[rounds0]);
});

test('transferring a spare cannon between nearby cars preserves its ammunition and the donor’s active load', () => {
    const map=maps.r01_town;
    const save=structuredClone(new GameWorld(maps).snapshot());
    const [hero,tank,bag]=parts(save);
    save.flags.R01_HOME=true;
    save.flags.R01_FIRST_TANK=true;
    save.map.mapId=map.id;
    const point={mapId:map.id,x:20,y:22,facing:'north'};
    const otherPoint={...point,x:21};
    assert.ok(passable(map,point,'drive') && passable(map,otherPoint,'drive'));
    hero.position={...point};
    hero.driver.mode='walk';
    tank.position={...point};
    tank.vehicle.ammo=31;
    const other=structuredClone(tank);
    other.identity.persistentId=GARAGE_SECOND;
    other.position=otherPoint;
    other.vehicle.ammo=13;
    save.ecs.entities.push({entity:save.ecs.nextEntity++,components:other});
    const spare={instanceId:'swap.partial',templateId:'item.first_main_gun',mainAmmo:2};
    bag.inventory.items.push(spare);
    const world=restore(save);
    const dispatch=(command)=>{
        const answer=send(world,command);
        assert.ok(answer.ok,answer.error);
    };
    dispatch({type:'Party',action:'moveItem',instanceId:spare.instanceId,ownerId:GARAGE_SECOND});
    assert.deepEqual(parts(world.snapshot())[2].inventory.items.find(item=>item.instanceId===spare.instanceId),
        {...spare,ownerId:GARAGE_SECOND});
    dispatch({type:'Expedition',action:'board',vehicleId:GARAGE_SECOND});
    dispatch({type:'Equipment',action:'equip',instanceId:spare.instanceId});
    const swapped=restore(world.snapshot()).snapshot();
    const byId=id=>parts(swapped).find(p=>p.identity.persistentId===id);
    assert.equal(byId('vehicle.first').vehicle.ammo,31);
    assert.equal(byId(GARAGE_SECOND).vehicle.ammo,2);
    assert.ok(byId('inventory.party').inventory.items
        .some(item=>item.ownerId===GARAGE_SECOND && item.templateId===spare.templateId && item.mainAmmo===13));
});
