const { test } = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../tools/export-v1-content.cjs');
const { findRoute } = require('../.logic-build/application/Navigation');
const { movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { facedInteraction } = require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');

const { maps,views }=build();
const world=maps.r01_world,port=maps.r07_port,clinic=maps.r08_clinic,warehouse=maps.r07_warehouse,ward=maps.r08_ward;
const isAt = ({x,y})=>p=>p.x===x&&p.y===y;
const find = (map,id)=>map.objects.find(o=>o.id===id);

test('the south route links the existing world road to both new markets by driveable gates',()=>{
    const first=world.portals.find(p=>p.targetMapId===port.id);
    assert.equal(portalAt(world,first),first);
    assert.ok(findRoute(world,{x:69,y:101},isAt(first),'drive').length);
    const buoy=find(port,'site.r07.cable'), tug=find(port,'enemy.r07.tug');
    const tugApproach={x:buoy.x,y:buoy.y,facing:'north',mapId:port.id};
    assert.ok(findRoute(port,port.spawns.from_r01_world,isAt(tugApproach),'drive').length);
    assert.equal(facedInteraction(port,tugApproach,[buoy.id,tug.id],port.objects,'inspect')?.id,tug.id);
    for (const town of [port,clinic]) {
        const north=town.portals.find(p=>!p.requiresMode&&p.targetMapId!==world.id&&p.targetMapId!==port.id);
        const start=town===port?town.spawns.from_r01_world:town.spawns.from_r07_port;
        if (north) assert.ok(findRoute(town,start,isAt(north),'drive').length);
        const shop=find(town,'facility.r01.vehicle-equipment');
        assert.ok(findRoute(town,start,isAt(shop),'drive').length,town.id);
        assert.equal(facedInteraction(town,{...shop,mapId:town.id,facing:'north'},[shop.id],town.objects)?.id,shop.id);
        const armory=find(town,'facility.r01.equipment');
        assert.ok(findRoute(town,start,isAt(armory),'walk').length,town.id);
        assert.ok(movementBarrier(town,armory,'drive'),town.id+' pedestrian stall');
    }
});

test('the warehouse key door and maintenance hatch each open their own route and both lead back out',()=>{
    const start=warehouse.spawns.from_r07_port, inspector=find(warehouse,'npc.r07.inspector');
    const access=flags=>findRoute(warehouse,start,isAt(inspector),'walk',flags);
    assert.throws(()=>access({}),/目的地不可达/);
    for(const [flag,id] of [['PORT_KEY_OPEN','site.r07.key_gate'],['PORT_WRENCH_OPEN','site.r07.wrench_gate']]) {
        const gate=find(warehouse,id);
        const visitor={x:gate.x,y:gate.y+1,facing:'north',mapId:warehouse.id};
        assert.equal(facedInteraction(warehouse,visitor,[id],warehouse.objects,'inspect')?.id,id);
        assert.ok(findRoute(warehouse,start,isAt(visitor),'walk').length,id);
        assert.ok(access({[flag]:true}).length,id);
        assert.ok(findRoute(warehouse,inspector,isAt(warehouse.portals[0]),'walk',{[flag]:true}).length,id);
    }
});

test('the ward valve is outside the spray tiles, the ward battle guards the bed area, and both rooms require dismounting',()=>{
    const start=ward.spawns.from_r08_clinic;
    const valve=find(ward,'site.r08.valve'), hunt=find(ward,'enemy.r08.stretcher'), patient=find(ward,'npc.r08.patient');
    const clearSight={x:valve.x,y:valve.y+1,facing:'north',mapId:ward.id};
    assert.equal(facedInteraction(ward,clearSight,[valve.id],ward.objects,'inspect')?.id,valve.id);
    assert.ok(findRoute(ward,start,isAt(clearSight),'walk').length);
    assert.ok(findRoute(ward,start,isAt({x:hunt.x,y:hunt.y+1}),'walk').length);
    const atPatient=isAt(patient);
    assert.throws(()=>findRoute(ward,start,atPatient,'walk'),/目的地不可达/);
    assert.ok(findRoute(ward,start,atPatient,'walk',{WARD_CLEAR:true}).length);
    for(const map of [warehouse,ward]) {
        const town=maps[map.portals[0].targetMapId];
        const incoming=town.portals.find(p=>p.targetMapId===map.id);
        assert.equal(incoming.requiresMode,'walk');
        assert.match(movementBarrier(town,incoming,'drive',{}).text,/下车/);
        assert.equal(map.drive.every(gid=>!gid),true);
        const exit=map.portals[0];
        assert.ok(exit.alternateSpawnIds.length>=1);
        assert.ok(exit.alternateSpawnIds.every(id=>{
            const spot=town.spawns[id];
            return !movementBarrier(town,spot,'walk')&&!portalAt(town,spot);
        }));
    }
    assert.deepEqual(ward.gasZone,{x:6,y:7,width:5,height:3,disabledFlag:'WARD_VENT_OFF'});
    const ground=views[ward.id].layers.find(l=>l.name==='Ground').data;
    for(let y=7;y<=9;y++)for(let x=6;x<=10;x++)assert.equal(ground[y*ward.width+x],760);
    for(const [map,id,item] of [[clinic,'chest.r08.towel','item.fc.99'],[ward,'chest.r08.mask','item.fc.9a']]) {
        const chest=find(map,id), visitor={ x:chest.x+1,y:chest.y,facing:'west',mapId:map.id };
        assert.equal(chest.fieldAction,'chest');
        assert.deepEqual(chest.grantItems,[item]);
        assert.ok(movementBarrier(map,chest,'walk',{}));
        assert.equal(facedInteraction(map,visitor,[id],map.objects,'inspect')?.id,id);
    }
});
