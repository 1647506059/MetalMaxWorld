const test = require('node:test');
const assert = require('node:assert/strict');
const {maps,views} = require('../assets/resources/gameplay/v1/region01.json');
const {GameWorld} = require('../.logic-build/simulation/GameWorld');
const {createHunterStart} = require('../.logic-build/simulation/HunterStart');
const {inventoryOwner,isVehicleCargo,inventoryBinCapacity} = require('../.logic-build/simulation/InventoryOwnership');
const {HERO} = require('../.logic-build/simulation/contracts/Contracts');
const {findRoute} = require('../.logic-build/application/Navigation');
const {portalAt} = require('../.logic-build/content/definitions/MapDefinition');
const {fieldTargets} = require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');

const actor = s => s.ecs.entities.find(e=>e.components.driver).components;
const bag = s => s.ecs.entities.find(e=>e.components.inventory).components.inventory.items;
const inspect = (w,id) => w.dispatch(w.snapshot().commandSequence+1,{type:'Interact',objectId:id});
const flags = {R01_HUNTER_BRIEFED:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,
    BRIDGE_DRAINED:true,WIND_STATION:true,PORT_KEY_OPEN:true,PORT_WRENCH_OPEN:true,LOCK_DRAINED:true,SALT_ANCHOR_CLEAR:true};

function beside(map,box) {
    const from = Object.values(map.spawns)[0];
    const s = createHunterStart(new GameWorld(maps).snapshot(),maps,'朝生');
    Object.assign(s.flags,flags);
    s.map.mapId = map.id;
    bag(s).length = 0;
    for (const [dx,dy,facing] of [[0,1,'north'],[-1,0,'east'],[1,0,'west'],[0,-1,'south']]) {
        const x = box.x+dx, y = box.y+dy;
        if (!map.walk[y*map.width+x] || portalAt(map,{x,y})) continue;
        try { findRoute(map,from,p=>p.x===x && p.y===y,'walk',s.flags); } catch { continue; }
        actor(s).position = {mapId:map.id,x,y,facing};
        const w = GameWorld.restore(maps,s);
        const target = fieldTargets(map,{snapshot:w.snapshot(),fieldObjects:w.fieldObjects(),nearby:w.nearbyObjects()});
        if (target.inspect?.id===box.id) return w;
    }
    assert.fail('No reachable inspection tile for '+box.id);
}

test('each visible town or interior crate can be reached, inspected and looted exactly once across reloads',()=>{
    const ids = new Set();
    for (const map of Object.values(maps)) {
        const view = views[map.id];
        if (view.atlas!=='town') continue;
        for (const layer of view.layers) layer.data.forEach((gid,i)=>{
            if (![571,773,783].includes(gid)) return;
            const x = i%map.width, y = Math.floor(i/map.width);
            const boxes = map.objects.filter(o=>o.fieldAction==='chest' && o.x===x && o.y===y);
            assert.equal(boxes.length,1,map.id+' '+x+','+y);
            const [box] = boxes;
            assert.ok(!ids.has(box.id),box.id);
            ids.add(box.id);
            const w = beside(map,box);
            const open = inspect(w,box.id);
            assert.ok(open.ok && open.snapshot.flags[box.id],box.id+' '+open.error);
            const items = bag(open.snapshot);
            assert.deepEqual(items.map(i=>i.templateId),box.grantItems);
            const owner = isVehicleCargo(items[0].templateId) ? actor(open.snapshot).driver.vehicleId : HERO;
            assert.equal(inventoryOwner(items[0]),owner,box.id);
            const again = inspect(GameWorld.restore(maps,JSON.parse(JSON.stringify(open.snapshot))),box.id);
            assert.match(again.events[0].data.text,/空了/);
            assert.deepEqual(bag(again.snapshot),items);
            if (box.repeatText) {
                for (const result of [open,again]) {
                    assert.ok(result.events[0].presentation.lines.some(l=>l.text===box.repeatText),box.id);
                }
            }
        });
    }
    assert.equal(ids.size,61);
    assert.equal(ids.size,Object.values(maps).flatMap(m=>m.objects.filter(o=>o.fieldAction==='chest')).length);
});

test('a full crate identifies the exact inventory to sort and survives a save before retry',()=>{
    for (const map of Object.values(maps)) for (const box of map.objects.filter(o=>o.fieldAction==='chest')) {
        const s=structuredClone(beside(map,box).snapshot());
        const [item]=box.grantItems, cargo=isVehicleCargo(item);
        const owner=cargo ? actor(s).driver.vehicleId : HERO;
        for (let i=0;i<inventoryBinCapacity;i++) bag(s).push({
            instanceId:'packed.'+i,templateId:cargo ? 'item.repair' : 'item.heal',ownerId:owner,
        });
        const full=inspect(GameWorld.restore(maps,s),box.id);
        assert.ok(full.ok && !full.snapshot.flags[box.id],box.id);
        assert.equal(full.events[0].data.waitingItem,item,box.id);
        assert.equal(full.events[0].data.waitingOwner,owner,box.id);
        assert.deepEqual(bag(full.snapshot),bag(s));
        const retry=JSON.parse(JSON.stringify(full.snapshot));
        bag(retry).pop();
        const open=inspect(GameWorld.restore(maps,retry),box.id);
        assert.ok(open.snapshot.flags[box.id],box.id);
        assert.equal(bag(open.snapshot).at(-1).templateId,item);
        assert.equal(open.events[0].data.waitingItem,undefined);
    }
});

test('a full vehicle leaves the screen in the machine room and identifies the right bin',()=>{
    const map = maps.r10_vault, box = map.objects.find(o=>o.id==='chest.r10.screen');
    const s = structuredClone(beside(map,box).snapshot());
    for (let i=0;i<inventoryBinCapacity;i++) bag(s).push({instanceId:'spare.'+i,templateId:'item.repair',ownerId:actor(s).driver.vehicleId});
    const full = inspect(GameWorld.restore(maps,s),box.id);
    assert.ok(full.ok && !full.snapshot.flags[box.id]);
    assert.match(full.events[0].data.text,/车载道具栏满了/);
    assert.deepEqual(bag(full.snapshot),bag(s));
    const retry = structuredClone(full.snapshot);
    bag(retry).pop();
    const open = inspect(GameWorld.restore(maps,retry),box.id);
    assert.equal(bag(open.snapshot).at(-1).templateId,'item.fc.d8');
    assert.equal(open.snapshot.flags[box.id],true);
});
