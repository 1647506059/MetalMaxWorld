const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterActions } = require('../.logic-build/simulation/ChapterServices');
const { findRoute } = require('../.logic-build/application/Navigation');
const { movementBarrier, passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { facedInteraction } = loadPresentation('presentation/shared/FieldGuide.ts');
const { maps, views } = build();
const towns = ['r01_town','r01_pine','r01_dune'].map(id => maps[id]);
const atlas = JSON.parse(readFileSync(path.resolve(__dirname,'../assets/maps/r01_fc/wasteland_r01_field.tsj'),'utf8'));
const tiles = atlas.tiles.map(tile => Object.fromEntries(tile.properties.map(p=>[p.name,p.value])));

test('Rust River counters quote and accept only goods they stock, and immediate fitting is atomic', () => {
    const seed = new GameWorld(maps).snapshot();
    const atCounter = (roomId, id) => {
        const room = maps[roomId], object = room.objects.find(o => o.id === id);
        const save = structuredClone(seed);
        const [hero,tank,bag] = save.ecs.entities.map(e => e.components);
        hero.position = {x:object.x,y:object.y,mapId:room.id,facing:'north'};
        if (roomId === 'r01_town_room_vehicle') tank.position = {...room.spawns.entrance,mapId:roomId};
        save.map.mapId = roomId;
        save.flags.R01_FIRST_TANK = true;
        bag.inventory.money = 400;
        const world = GameWorld.restore(maps,save);
        const send = (offerId, equipNow) => world.dispatch(world.snapshot().commandSequence+1,
            {type:'Shop',objectId:id,offerId,equipNow});
        const offers = () => chapterActions(world.snapshot(),room,id)
            .filter(o => o.shopGroup === 'buy').map(o => o.command.offerId);
        return {world,send,offers};
    };
    const supplies = atCounter('r01_town_room_vehicle','facility.r01.vehicle');
    assert.ok(supplies.offers().includes('buy:item.r01.route_beacon'));
    assert.deepEqual(supplies.offers().filter(id=>id!=='buy:item.r01.route_beacon'),['buy:item.repair','buy:item.shells','buy:item.r01.armor_rinse']);
    assert.equal(supplies.send('buy:item.r01.long_cannon').ok,false);
    const parts = atCounter('r01_town_room_vehicle','facility.r01.vehicle-equipment');
    assert.deepEqual(parts.offers(),['buy:item.r01.long_cannon','buy:part.r01.cargo_engine','buy:item.r01.impulse_bay']);
    assert.equal(parts.send('buy:item.r01.impulse_bay').ok,false);
    assert.equal(parts.send('buy:item.shells').ok,false);
    const tools = atCounter('r01_town_room_tools','facility.r01.tools');
    assert.deepEqual(tools.offers(),['buy:item.heal','buy:item.r01.buffer_gel','buy:item.r01.salvage_probe','buy:item.r01.repair_kit']);
    assert.equal(tools.send('buy:item.repair').ok,false);
    const armory = atCounter('r01_town_room_equipment','facility.r01.equipment');
    const equipped = armory.send('buy:item.r01.carbine',true);
    assert.equal(equipped.ok,true,equipped.error);
    assert.equal(equipped.snapshot.ecs.entities[0].components.actor.weapon,'item.r01.carbine');
    const bag = equipped.snapshot.ecs.entities[2].components.inventory;
    assert.equal(bag.money,330);
    assert.ok(bag.equippedIds.weapon);
    assert.equal(armory.send('buy:item.r01.carbine',true).ok,false);
    assert.deepEqual(armory.world.snapshot(),equipped.snapshot);
});

test('garage residents block movement and accept conversation and purchases at their visible position', () => {
    const map = maps.r01_town_room_vehicle;
    const counters = [
        ['facility.r01.vehicle-equipment', 'buy:item.r01.long_cannon'],
        ['facility.r01.vehicle', 'buy:item.repair'],
    ];
    for (const mode of ['walk','drive']) for (const [id,offerId] of counters) {
        const vendor = map.objects.find(object => object.id === id);
        const worldSeed = structuredClone(new GameWorld(maps).snapshot());
        const [hero,tank,bag] = worldSeed.ecs.entities.map(e => e.components);
        const {x,y} = vendor.resident;
        const approach = {x,y:y+1,mapId:map.id,facing:'west'};
        hero.position = approach;
        hero.driver.mode = mode;
        tank.position = mode === 'drive' ? {...approach} : {...map.spawns.entrance,mapId:map.id};
        worldSeed.map.mapId = map.id;
        worldSeed.flags.R01_FIRST_TANK = true;
        bag.inventory.money = 400;
        const world = GameWorld.restore(maps,worldSeed);
        const send = command => {
            const result = world.dispatch(world.snapshot().commandSequence+1,command);
            assert.ok(result.ok,result.error);
            return result;
        };
        assert.ok(passable(map,vendor.resident,mode));
        for (const movement of [{type:'Move'}, {type:'Step',distance:.5}]) {
            const blocked = send({...movement,direction:'north'});
            assert.ok(blocked.events.some(event => event.type === 'Blocked' && /前面有人/.test(event.data.text)));
            assert.deepEqual(blocked.snapshot.ecs.entities[0].components.position,{...approach,facing:'north'});
        }
        const nearbyIds = world.nearbyObjects().map(object => object.id);
        const target = facedInteraction(map,world.snapshot().ecs.entities[0].components.position,nearbyIds,map.objects);
        assert.equal(target?.id,id);
        assert.ok(send({type:'Interact',objectId:id}).events.some(event => event.type === 'Interaction' && event.data.id === id));
        const sale = send({type:'Shop',objectId:id,offerId});
        assert.ok(sale.snapshot.ecs.entities[2].components.inventory.money < bag.inventory.money);
    }
});

function reachable(map,mode) {
    const start=map.spawns.south_gate, points=[start], seen=new Set([start.y*map.width+start.x]);
    for (const p of points) for (const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
        const q={x:p.x+dx,y:p.y+dy}, index=q.y*map.width+q.x;
        if (seen.has(index) || !passable(map,q,mode) || portalAt(map,q)) continue;
        seen.add(index); points.push(q);
    }
    return seen;
}
test('all town terrain cells match the atlas collisions; every entrance and marked garage is on the reachable street network',()=>{
    for (const map of towns) {
        const layers=views[map.id].layers, walk=reachable(map,'walk'), drive=reachable(map,'drive');
        for (const layer of layers) {
            assert.ok(layer.data.every(gid => gid === 0 || (gid >= 414 && gid <= atlas.tilecount)),
                map.id+' '+layer.name+' uses sourced town tiles');
        }
        for (let i=0;i<map.width*map.height;i++) {
            let terrain;
            for (const {data} of layers) if (tiles[data[i]-1]?.collision) terrain=tiles[data[i]-1];
            assert.equal(map.walk[i],Number(terrain.walk),map.id+' walk '+i);
            assert.equal(map.drive[i],Number(terrain.drive),map.id+' drive '+i);
            if (map.walk[i] !== map.drive[i]) {
                const structure = layers.find(layer => layer.name === 'Structures').data[i];
                assert.equal(atlas.tiles[structure-1]?.type,'fence_post',map.id+' visible vehicle stop '+i);
            }
            const point={x:i%map.width,y:Math.floor(i/map.width)};
            if (portalAt(map,point)) continue;
            assert.equal(walk.has(i),passable(map,point,'walk'),map.id+' disconnected pedestrian cell '+i);
        }
        const parking=map.spawns.garage, decor=layers.find(l=>l.name==='Decor').data;
        for (const [name,spawn] of Object.entries(map.spawns)) {
            const portal = map.portals.find(item => item.returnSpawnId === name);
            const positions = portal?.requiresMode === 'walk' ? walk : drive;
            assert.ok(positions.has(spawn.y*map.width+spawn.x),map.id+' '+name);
        }
        for (let dy=0;dy<2;dy++) for (let dx=0;dx<2;dx++) assert.equal(decor[(parking.y+dy)*map.width+parking.x+dx],748,map.id+' paved parking bay');
    }
});
test('every building loads its own indoor map, including two-way vehicle bays and reloads from inside',()=>{
    const {r01_lab,...legacyMaps} = maps;
    const seed = GameWorld.restore(maps,new GameWorld(legacyMaps).snapshot()).snapshot();
    const actor = state => state.ecs.entities.find(e => e.components.driver).components;
    const tank = state => state.ecs.entities.find(e => e.components.vehicle).components;
    const rooms = Object.values(maps).filter(map => map.parentTownId);
    assert.equal(rooms.length,20);
    const occupants = rooms.flatMap(room => room.objects);
    assert.equal(occupants.filter(object => object.id !== 'landmark.r01.relief_memorial' && !object.recruitment && !object.memoryCenter).length,16);
    assert.ok(occupants.some(object => object.memoryCenter));
    assert.ok(occupants.some(object => object.id === 'landmark.r01.relief_memorial'));
    assert.deepEqual(occupants.flatMap(object => object.recruitment ?? []).sort(), ['fighter','mechanic']);
    assert.ok(towns.every(town => town.objects.filter(o => o.kind === 'facility').every(o => o.transferPad)));
    for (const map of rooms) {
        const town = maps[map.parentTownId];
        const door = town.portals.find(portal => portal.targetMapId === map.id);
        const exit = map.portals[0], arrival = town.spawns[door.returnSpawnId];
        assert.equal(map.sceneKey,'Town_Interior',map.id);
        const at = (x,y) => y*map.width+x;
        const namesAt = p => views[map.id].layers.map(layer => atlas.tiles[layer.data[at(p.x,p.y)]-1]?.type);
        for (const service of map.objects) {
            if (service.kind === 'landmark' || service.memoryCenter) continue;
            const {resident} = service;
            assert.ok(resident && passable(map,resident,'walk'),map.id+' / '+service.id+' resident floor');
            assert.ok(namesAt(resident).some(name => /^(room_floor|garage_floor|room_rug)/.test(name || '')),
                map.id+' / '+service.id+' resident stands indoors');
            assert.notEqual(at(service.x,service.y),at(resident.x,resident.y),service.id+' visitor position');
        }
        if (door.requiresMode === 'walk') assert.equal(movementBarrier(town,door,'drive',{}).kind,'entry');
        for (const mode of door.requiresMode === 'walk' ? ['walk'] : ['walk','drive']) {
            const save = structuredClone(seed);
            save.map.mapId = town.id;
            actor(save).driver.mode = mode;
            actor(save).position = {...arrival,mapId:town.id};
            tank(save).position = mode === 'drive' ? {...actor(save).position} : {...town.spawns.garage,mapId:town.id};
            const parked = tank(save).position;
            let world = GameWorld.restore(maps,save);
            const send = command => {
                const result = world.dispatch(world.snapshot().commandSequence+1,command);
                assert.ok(result.ok,map.id+' / '+JSON.stringify(command)+' / '+result.error);
            };
            const commit = portal => {
                const pending = world.snapshot().pending;
                assert.equal(pending?.portalId,portal.id,map.id);
                send({type:'CommitTransition',transitionId:pending.id});
            };
            send({type:'Move',direction:'north'}); commit(door);
            assert.equal(world.snapshot().map.mapId,map.id);
            const move = goal => {
                const {position,driver} = actor(world.snapshot());
                for (const direction of findRoute(map,position,goal,driver.mode,world.snapshot().flags)) send({type:'Move',direction});
            };
            const entry = map.spawns.entrance;
            const shopStop = mode === 'drive' && map.id.endsWith('_room_tools');
            if (shopStop) {
                const stop = {x:entry.x,y:entry.y-1};
                assert.ok(namesAt(stop).includes('fence_post'), map.id);
                assert.ok(passable(map,stop,'walk'),map.id);
                assert.equal(passable(map,stop,'drive'),false,map.id);
                assert.throws(() => findRoute(map,entry,p=>p.y<stop.y,'drive'),/目的地不可达/);
                const result = world.dispatch(world.snapshot().commandSequence+1,{type:'Move',direction:'north'});
                assert.ok(result.events.some(event=>event.type==='Blocked'),map.id);
                send({type:'ChangeTravelMode',mode:'walk'});
                send({type:'Move',direction:'north'});
                assert.equal(actor(world.snapshot()).position.y,stop.y,map.id);
            }
            for (const service of map.objects.filter(item=>item.id!=='landmark.r01.relief_memorial')) {
                move(p => Math.abs(p.x-service.x)<=1 && Math.abs(p.y-service.y)<=1);
                send({type:'Interact',objectId:service.id});
            }
            const inside = world.snapshot();
            world = GameWorld.restore(maps,inside);
            assert.deepEqual(world.snapshot(),inside);
            if (shopStop) {
                move(p => p.x === entry.x && p.y === entry.y);
                send({type:'ChangeTravelMode',mode:'drive'});
            }
            move(p => portalAt(map,p) === exit); commit(exit);
            assert.deepEqual(actor(world.snapshot()).position,{...arrival,mapId:town.id});
            assert.deepEqual(tank(world.snapshot()).position,mode === 'drive' ? actor(world.snapshot()).position : parked);
            assert.deepEqual(GameWorld.restore(maps,world.snapshot()).snapshot(),world.snapshot());
        }
    }
});
test('each open lane exits town with the actual actor footprint and restores at the world-side return point',()=>{
    const {r01_lab,...legacyMaps}=maps;
    const seed=GameWorld.restore(maps,new GameWorld(legacyMaps).snapshot()).snapshot();
    const actor=s=>s.ecs.entities.find(e=>e.components.driver).components;
    const tank=s=>s.ecs.entities.find(e=>e.components.vehicle).components;
    const widths={'r01_town':5,'r01_pine':4,'r01_dune':4};
    for (const map of towns) for (const mode of ['walk','drive']) {
        const exit=map.portals[0], gate=exit.trigger, size=mode==='drive'?(map.vehicleFootprint ?? 1):1;
        assert.equal(gate.width,widths[map.id]);
        assert.ok(!portalAt(map,{x:gate.x-1,y:exit.y}));
        assert.ok(!portalAt(map,{x:gate.x+gate.width,y:exit.y}));
        for (let x=gate.x;x<gate.x+gate.width-size+1;x++) {
            const p={x,y:exit.y-1,mapId:map.id,facing:'south'}, save=JSON.parse(JSON.stringify(seed));
            actor(save).position=p; actor(save).driver.mode=mode; save.map.mapId=map.id;
            tank(save).position=mode==='drive' ? {...p} : {...map.spawns.garage,mapId:map.id};
            const w=GameWorld.restore(maps,save);
            const moved=w.dispatch(save.commandSequence+1,{type:'Move',direction:'south'});
            assert.ok(moved.ok && w.snapshot().pending,map.id+' '+mode+' lane '+x);
            const pending=w.snapshot().pending; assert.equal(pending.portalId,exit.id);
            assert.ok(w.dispatch(w.snapshot().commandSequence+1,{type:'CommitTransition',transitionId:pending.id}).ok);
            assert.equal(w.snapshot().map.mapId,'r01_world');
            assert.deepEqual(actor(w.snapshot()).position,{...maps.r01_world.spawns[exit.targetSpawnId],mapId:'r01_world'});
            assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
        }
    }
});
test('the Dune Town pool keeps its blocked footprint and every exposed water edge has a matching bank',()=>{
    const map=maps.r01_dune;
    const {Ground,Structures}=Object.fromEntries(views[map.id].layers.map(layer=>[layer.name,layer.data]));
    const water=(x,y)=>Ground[y*map.width+x]>=696 && Ground[y*map.width+x]<=715;
    let wet=0, rock=0;
    for (let y=15;y<=18;y++) for (let x=22;x<=26;x++) {
        const i=y*map.width+x;
        assert.equal(map.walk[i],0); assert.equal(map.drive[i],0);
        if (!water(x,y)) {
            assert.equal(Structures[i],585,'dry blocked corners must visibly contain rock');
            rock++; continue;
        }
        wet++;
        const edge=(water(x,y-1)?0:1)+(water(x+1,y)?0:2)+(water(x,y+1)?0:4)+(water(x-1,y)?0:8);
        if (edge) assert.equal(Ground[i],700+edge,'shore mask '+x+','+y);
        else assert.ok(Ground[i]>=696 && Ground[i]<=699,'open water '+x+','+y);
    }
    assert.equal(wet,17); assert.equal(rock,3);
});
