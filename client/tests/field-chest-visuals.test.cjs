const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { maps, views } = require('../assets/resources/gameplay/v1/region01.json');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { createHunterStart } = require('../.logic-build/simulation/HunterStart');
const { HERO } = require('../.logic-build/simulation/contracts/Contracts');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');

const { fieldTile } = loadPresentation('presentation/shared/FieldProjection.ts');
const closedGids = new Set([571, 773, 783]);
const atlasDir = join(__dirname, '../assets/maps/r01_fc');
const { tiles } = JSON.parse(readFileSync(join(atlasDir, 'wasteland_r01_field.tsj'), 'utf8'));
const openGid = 1 + tiles.find(tile => tile.type === 'open_crate').id;

test('each authored chest switches its original layer from closed to open independently', () => {
    const layouts = new Set();
    for (const map of Object.values(maps)) {
        const view = views[map.id];
        for (const chest of map.objects.filter(object => object.fieldAction === 'chest')) {
            const { x, y, id } = chest;
            const index = (y - view.originY) * view.width + x - view.originX;
            const chestLayers = view.layers.filter(layer =>
                ['Structures', 'Decor'].includes(layer.name) && closedGids.has(layer.data[index]));
            assert.equal(chestLayers.length, 1, id);
            const [chestLayer] = chestLayers;
            layouts.add(chestLayer.name + '/' + chestLayer.data[index]);
            for (const layer of view.layers) {
                const initial = layer.data[index];
                assert.equal(fieldTile(view, layer, map, {}, x, y), initial, id);
                assert.equal(fieldTile(view, layer, map, { [id]: true }, x, y),
                    layer === chestLayer ? openGid : initial, id);
            }
            const other = map.objects.find(object => object.fieldAction === 'chest' && object.id !== id);
            if (other) {
                assert.equal(fieldTile(view, chestLayer, map, { [other.id]: true }, x, y), chestLayer.data[index], id);
            }
        }
    }
    assert.ok(layouts.has('Decor/571'));
    assert.ok(layouts.has('Structures/773'));
    assert.ok(layouts.has('Structures/783'));
});

test('the repair shop chest keeps its open frame on a restored save and an empty inspection', () => {
    const map = maps.r01_town_room_father;
    const view = views[map.id];
    const chest = map.objects.find(object => object.id === 'chest.r01.father.crate');
    const state = createHunterStart(new GameWorld(maps).snapshot(), maps, '朝生');
    const hero = state.ecs.entities.find(entity => entity.components.identity?.persistentId === HERO).components;
    hero.position = { ...hero.position, mapId: map.id, x: chest.x, y: chest.y + 1, facing: 'north' };
    const layer = view.layers.find(entry => entry.name === 'Structures');
    const frame = snapshot => fieldTile(view, layer, map, snapshot.flags, chest.x, chest.y);
    const inspect = world => world.dispatch(world.snapshot().commandSequence + 1, { type: 'Interact', objectId: chest.id });

    assert.equal(frame(state), 783);
    const result = inspect(GameWorld.restore(maps, state));
    assert.ok(result.ok, result.error);
    assert.equal(frame(result.snapshot), openGid);
    const restored = GameWorld.restore(maps, JSON.parse(JSON.stringify(result.snapshot)));
    assert.equal(frame(restored.snapshot()), openGid);
    const empty = inspect(restored);
    assert.ok(empty.ok, empty.error);
    assert.equal(frame(empty.snapshot), openGid);
});

test('factory cabinet and four roadside containers track their own grants without changing passage or old flags',()=>{
    const {fieldContainer, movementBarrier}=require('../.logic-build/content/definitions/MapDefinition');
    const {inventoryBinCapacity}=require('../.logic-build/simulation/InventoryOwnership');
    const {supplyChestGid}=loadPresentation('presentation/shared/FieldArt.ts');
    const {fieldMarkers}=loadPresentation('presentation/shared/FieldGuide.ts');
    const visited=[];
    for (const map of Object.values(maps)) for (const site of map.objects) {
        if (!fieldContainer(site) || site.fieldAction==='chest') continue;
        visited.push(site.id);
        const factory=site.id==='chapter.r01.cabinet', cabinet=factory||site.id==='cache.r06.depot_box';
        const claim=site.flag ?? site.id, closed=cabinet?773:783;
        const seed=structuredClone(new GameWorld(maps).snapshot());
        const [person,car,bag]=seed.ecs.entities.map(e=>e.components);
        seed.map.mapId=map.id;
        Object.assign(seed.flags,{R01_POWER:true,R01_FIRST_TANK:true,R01_H07_BATTLE:true,R01_EVIDENCE:true});
        person.position={x:site.x,y:site.y-1,mapId:map.id,facing:'south'};
        const interact=w=>w.dispatch(w.snapshot().commandSequence+1,{type:'Interact',objectId:site.id});
        if (!movementBarrier(map,person.position,'drive',seed.flags)) {
            car.position={...person.position};
            const drive=structuredClone(seed);
            drive.ecs.entities[0].components.driver.mode='drive';
            const attempt=interact(GameWorld.restore(maps,drive));
            assert.equal(!!attempt.snapshot.flags[claim],factory,site.id);
        } else assert.equal(site.id,'cache.r03.service');
        if(factory){
            const locked=structuredClone(seed);delete locked.flags.R01_H07_BATTLE;
            const before=interact(GameWorld.restore(maps,locked));
            assert.equal(supplyChestGid(site,before.snapshot.flags),closed);
            assert.ok(!before.events.some(e=>e.data.opened));
        }
        for(const templateId of factory?['item.heal','item.repair']:['item.heal']){
            bag.inventory.items=Array.from({length:inventoryBinCapacity},(_,i)=>({templateId,instanceId:'filled.'+i}));
            const run=GameWorld.restore(maps,seed),before=run.snapshot();
            const full=interact(run);
            assert.ok(full.ok,full.error);assert.equal(full.events.find(e=>e.data.id===site.id).data.opened,false);
            assert.equal(supplyChestGid(site,full.snapshot.flags),closed);
            assert.deepEqual(full.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory,bag.inventory);
            const freed=structuredClone(full.snapshot);
            const items=freed.ecs.entities.find(e=>e.components.inventory).components.inventory.items;
            items.splice(0,factory?1:2);
            const take=interact(GameWorld.restore(maps,freed));
            assert.ok(take.ok,take.error);
            const event=take.events.find(e=>e.data.id===site.id);
            assert.equal(event.data.opened,true);assert.equal(take.snapshot.flags[claim],true);
            assert.match(event.data.text,factory?/得到PAG40、可回收废料/:/得到可回收废料、参丸/);
            const actual=take.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory;
            assert.deepEqual(actual.items.filter(row=>row.instanceId.startsWith(site.id+'.')).map(row=>row.templateId),
                factory?['item.repair','item.scrap']:['item.scrap','item.heal']);
            const restored=GameWorld.restore(maps,JSON.parse(JSON.stringify(take.snapshot)));
            assert.equal(supplyChestGid(site,restored.snapshot().flags),openGid);
            assert.equal(fieldMarkers(map,restored.snapshot()).find(m=>m.id===site.id)?.name,cabinet?'空柜':'空箱');
            assert.equal(restored.nearbyObjects().find(o=>o.id===site.id)?.label,cabinet?'空柜':'空箱');
            for(const mode of ['walk','drive'])assert.deepEqual(movementBarrier(map,site,mode,before.flags),movementBarrier(map,site,mode,restored.snapshot().flags));
            const empty=interact(restored);
            assert.equal(empty.events.find(e=>e.data.id===site.id).data.opened,false);
            assert.deepEqual(empty.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory,actual);
        }
    }
    assert.deepEqual(visited.sort(),['cache.r03.service','cache.r04.rack_box','cache.r05.sluice_box','cache.r06.depot_box','chapter.r01.cabinet']);
});

test('searching the old settlement groups both pieces of scrap and marks only that site',()=>{
    const {fieldMarkers}=loadPresentation('presentation/shared/FieldGuide.ts');
    const map=maps.r01_world,id='landmark.r01.abandoned_hamlet';
    const site=map.objects.find(o=>o.id===id);
    const save=structuredClone(new GameWorld(maps).snapshot());
    save.map.mapId=map.id;
    Object.assign(save.flags,{R01_SURFACE:true,R01_HOME:true});
    Object.assign(save.ecs.entities[0].components.position,{mapId:map.id,x:site.x,y:site.y-1,facing:'south'});
    const world=GameWorld.restore(maps,save);
    const take=()=>world.dispatch(world.snapshot().commandSequence+1,{type:'Interact',objectId:id});
    const first=take();
    assert.ok(first.ok,first.error);
    assert.match(first.events.find(e=>e.data.id===id).data.text,/得到可回收废料 ×2/);
    assert.deepEqual(fieldMarkers(map,world.snapshot()).filter(m=>m.name.endsWith('（已搜）')).map(m=>m.id),[id]);
    const again=take();
    assert.equal(again.events.find(e=>e.data.id===id).data.opened,false);
    assert.equal(again.snapshot.ecs.entities.find(e=>e.components.inventory).components.inventory.items.length,2);
});
