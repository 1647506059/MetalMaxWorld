const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterActions } = require('../.logic-build/simulation/ChapterServices');
const { findRoute } = require('../.logic-build/application/Navigation');
const { interactionInReach, movementBarrier, passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { counterMenu } = loadPresentation('presentation/shared/CounterMenu.ts');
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
    assert.deepEqual(supplies.offers().filter(id=>id!=='buy:item.r01.route_beacon'),['buy:item.repair','buy:item.shells','buy:item.r01.armor_rinse','buy:item.fc.cc']);
    assert.equal(supplies.send('buy:item.r01.long_cannon').ok,false);
    const parts = atCounter('r01_town_room_vehicle','facility.r01.vehicle-equipment');
    assert.deepEqual(parts.offers(),['buy:item.r01.long_cannon','buy:part.r01.cargo_engine','buy:item.r01.impulse_bay']);
    assert.equal(parts.send('buy:item.r01.impulse_bay').ok,false);
    assert.equal(parts.send('buy:item.shells').ok,false);
    const tools = atCounter('r01_town_room_tools','facility.r01.tools');
    assert.deepEqual(tools.offers(),['buy:item.heal','buy:item.r01.buffer_gel','buy:item.r01.salvage_probe','buy:item.r01.repair_kit','buy:item.fc.b3','buy:item.fc.a3','buy:item.fc.a7','buy:item.fc.a8','buy:item.fc.a5','buy:item.fc.b2','buy:item.fc.be','buy:item.fc.c0']);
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

test('Rust River mechanics explain their own counter and unlock S-E advice with the actual stock', () => {
    const {chapterGreeting}=require('../.logic-build/simulation/ChapterDialogue');
    const room=maps.r01_town_room_vehicle;
    const left=room.objects.find(o=>o.id==='facility.r01.vehicle');
    const right=room.objects.find(o=>o.id==='facility.r01.vehicle-equipment');
    const s=structuredClone(new GameWorld(maps).snapshot());
    s.map.mapId=room.id;
    const [hero,tank]=s.ecs.entities.map(e=>e.components);
    Object.assign(hero.position,{mapId:room.id,x:right.x,y:right.y,facing:'north'});
    tank.position={...room.spawns.entrance,mapId:room.id};
    s.flags.R01_FIRST_TANK=true;
    assert.match(chapterGreeting(s,left.id).text,/换炮找右边的阿桐/);
    assert.equal(chapterGreeting(s,right.id).speakerName,'炮匠阿桐');
    assert.equal(chapterGreeting(s,right.id).speakerId,'npc.r01.town.gunner');
    const news=object=>counterMenu(s,room,object,'news');
    const line=(object,label)=>news(object).options.find(o=>o.label===label).action.dialogue.lines[0];
    assert.match(line(right,'问S-E装弹').text,/回修理铺报个平安/);
    assert.doesNotMatch(line(left,'问怎么补给').text,/S-E/);
    s.ecs.entities[2].components.inventory.money=500;
    const stock=()=>chapterActions(s,room,right.id).find(o=>o.command.offerId==='buy:item.r01.impulse_bay');
    assert.equal(stock().enabled,false);
    assert.match(stock().unavailableReason,/报平安/);
    s.flags.R01_HOME=true;
    assert.equal(stock().enabled,true);
    assert.match(line(right,'问旧炮的余弹').text,/45炮.*一发也不少.*55炮.*32发/);
    assert.equal(line(right,'问余重').speakerId,'npc.r01.town.gunner');
    assert.match(line(right,'问S-E装弹').text,/空的.*左边.*战车补给/);
    assert.match(line(left,'问怎么补给').text,/S-E/);
    assert.match(news(left).options[0].label,/铆牙/);
    assert.match(line(right,'打听铆牙').text,/炮管.*装甲和炮弹/);
    const bounty=require('../.logic-build/content/registries/chapter-npcs.generated').chapterNpcsData.bounty;
    s.rewards[bounty.id]='pending';
    assert.match(news(right).options[0].action.dialogue.lines[0].text,/公会/);
    s.rewards[bounty.id]='claimed';
    assert.match(news(right).options[0].action.dialogue.lines[0].text,/台钳/);
    assert.deepEqual(counterMenu(s,room,right,'root').options.slice(0,3).map(o=>o.label),['购买','出售','打听消息']);
    assert.match(news(right).body,/45炮 12\/32发/);
    tank.position.mapId='r01_world';
    assert.equal(news(right).body,'您想打听什么？');
    for (const area of ['pine','dune']) {
        s.map.mapId='r01_'+area+'_room_vehicle';
        assert.equal(chapterGreeting(s,right.id,'r01_'+area),undefined);
        assert.equal(chapterGreeting(s,left.id).speakerId,'npc.r01.'+area+'.vehicle');
    }
});

test('shop windows quote instant fitting using the same load, armor and attack as the completed transaction',()=>{
    const map=maps.r01_town_room_vehicle, vendor=map.objects.find(o=>o.id==='facility.r01.vehicle-equipment');
    const save=structuredClone(new GameWorld(maps).snapshot());
    const [hero,tank,bag]=save.ecs.entities.map(e=>e.components);
    hero.position={mapId:map.id,x:vendor.x,y:vendor.y,facing:'north'};
    tank.position={...hero.position};
    save.map.mapId=map.id;save.flags.R01_HOME=save.flags.R01_FIRST_TANK=true;
    bag.inventory.money=500;
    const world=GameWorld.restore(maps,save);
    const before=world.snapshot(), list=counterMenu(before,map,vendor,'buy');
    const cannon=list.options.find(o=>o.action.page.offerId==='buy:item.r01.long_cannon');
    assert.match(cannon.detail,/45炮 → 55炮.*攻击 80 → 120.*余重 3850 → 3450 kg.*20\/405 → 20\/365/s);
    const equip=counterMenu(before,map,vendor,cannon.action.page).options.find(o=>o.label==='购买并装备');
    assert.equal(equip.detail,cannon.detail);
    assert.ok(equip.enabled);
    assert.deepEqual(world.snapshot(),before);
    const purchase=world.dispatch(before.commandSequence+1,equip.action.command);
    assert.ok(purchase.ok,purchase.error);
    const [,loaded,stock]=purchase.snapshot.ecs.entities.map(e=>e.components);
    assert.equal(loaded.vehicle.mainGun,'item.r01.long_cannon');assert.equal(loaded.vehicle.maxSp,365);
    assert.equal(stock.inventory.money,280);
    assert.match(counterMenu(purchase.snapshot,map,vendor,'news').body,/55炮 32\/32发.*余重 3450kg/);
    const poor=structuredClone(before);poor.ecs.entities[2].components.inventory.money=0;
    const supplier=map.objects.find(o=>o.id==='facility.r01.vehicle');
    Object.assign(poor.ecs.entities[0].components.position,{x:supplier.x,y:supplier.y});
    for(const entry of counterMenu(poor,map,supplier,'buy').options) {
        assert.equal(entry.enabled,false);
        assert.match(entry.detail,/持有金钱不足/);
    }
});

test('window shopping previews an affordable future fit without granting credit or armor approval',()=>{
    const map=maps.r01_town_room_vehicle, vendor=map.objects.find(o=>o.id==='facility.r01.vehicle-equipment');
    const state=structuredClone(new GameWorld(maps).snapshot());
    const [hero,tank,bag]=state.ecs.entities.map(e=>e.components);
    hero.position={mapId:map.id,x:vendor.resident.x,y:vendor.resident.y+1,facing:'north'};
    tank.position={...hero.position,y:hero.position.y+1};
    state.map.mapId=map.id;
    state.flags.R01_HOME=state.flags.R01_FIRST_TANK=true;
    tank.vehicle.sp=405;
    bag.inventory.money=59.8;
    const world=GameWorld.restore(maps,state),before=world.snapshot(),unchanged=structuredClone(before);
    const shelf=s=>counterMenu(s,map,vendor,'buy').options;
    const [gun,engine,special]=shelf(before);
    assert.match(gun.counterBody,/59\.8 G.*还差 160\.2 G.*需卸 40 SP/s);
    assert.match(gun.detail,/45炮 → 55炮.*12\/32 → 32\/32.*88 → 132.*405\/405 → 365\/365/s);
    assert.equal(gun.fittedWeapons.mainGun,'item.r01.long_cannon');
    assert.match(engine.detail,/承载 8000 → 9000/);
    assert.match(special.counterBody,/还差 190\.2 G/);
    assert.match(special.detail,/尚未开设对应安装位/);
    assert.equal(special.fittedWeapons,undefined);
    assert.ok(shelf(before).every(o=>o.enabled===false));
    const disabled=counterMenu(before,map,vendor,gun.action.page).options.filter(o=>o.action.command);
    assert.equal(disabled.length,2);
    for(const o of disabled){
        assert.equal(o.enabled,false);
        assert.equal(o.action.armorOption,undefined);
        const result=world.dispatch(before.commandSequence+1,o.action.command);
        assert.equal(result.ok,false);assert.match(result.error,/金钱不足/);
    }
    assert.deepEqual(world.snapshot(),unchanged);
    bag.inventory.money=220;
    const paid=GameWorld.restore(maps,state),s=paid.snapshot(),ready=shelf(s)[0];
    assert.equal(ready.detail,gun.detail);
    assert.match(ready.counterBody,/220 → 0 G.*需卸 40 SP/s);
    const confirm=counterMenu(s,map,vendor,ready.action.page).options.find(o=>o.action.armorOption);
    const bought=paid.dispatch(s.commandSequence+1,confirm.action.command);
    assert.ok(bought.ok,bought.error);
    const [,fitted,inventory]=bought.snapshot.ecs.entities.map(e=>e.components);
    assert.equal(fitted.vehicle.sp,365);assert.equal(fitted.vehicle.ammo,32);
    assert.equal(inventory.inventory.money,0);
    assert.equal(inventory.inventory.items.find(x=>x.templateId==='item.first_main_gun').mainAmmo,12);
    assert.match(bought.events.find(e=>e.type==='Interaction').data.text,/45炮已入库，余弹 12 发/);
});

test('personal weapon trial keeps the same attack and scope when the hunter returns with money',()=>{
    const map=maps.r01_town_room_equipment,vendor=map.objects.find(o=>o.id==='facility.r01.equipment');
    const s=structuredClone(new GameWorld(maps).snapshot());
    s.map.mapId=map.id;s.flags.R01_HOME=true;
    s.ecs.entities[0].components.position={mapId:map.id,x:vendor.x,y:vendor.y,facing:'north'};
    const bag=s.ecs.entities[2].components.inventory;
    const weapon=()=>counterMenu(s,map,vendor,'buy').options.find(o=>o.action.page.offerId==='buy:item.r01.carbine');
    bag.money=60;
    const trial=weapon();
    assert.equal(trial.enabled,false);
    assert.match(trial.counterBody,/还差 10 G/);
    assert.match(trial.detail,/攻击 12 → 22.*单体/s);
    bag.money=70;
    assert.equal(weapon().enabled,true);
    assert.equal(weapon().detail,trial.detail);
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
test('a full bag leaves the garage map and probe in place, and the clue remains readable after reloading',()=>{
    const { createHunterStart } = require('../.logic-build/simulation/HunterStart');
    const { inventoryHasSpace } = require('../.logic-build/simulation/InventoryOwnership');
    const start=createHunterStart(new GameWorld(maps).snapshot(),maps,'小满');
    const chests=Object.values(maps).flatMap(m=>m.objects.filter(o=>o.fieldAction==='chest'));
    assert.equal(chests.length,61);
    for(const [floor,item,hint] of [[1,'item.fc.ab',/没出站/],[2,'item.fc.cf',/应答机/],[3,'item.r01.repair_kit',/假信标/]]) {
        const boxes=maps['r11_radio'+floor].objects.filter(o=>o.fieldAction==='chest');
        assert.equal(boxes.length,1);
        assert.deepEqual(boxes[0].grantItems,[item]);
        assert.match(boxes[0].repeatText,hint);
    }
    assert.deepEqual(chests.filter(o=>o.id.startsWith('chest.r10.')).map(o=>[o.id,...o.grantItems]),[['chest.r10.screen','item.fc.d8']]);
    assert.deepEqual(chests.filter(o=>o.id.startsWith('chest.r09.')).map(o=>[o.id,...o.grantItems]).sort(),
        [['chest.r09.hold','item.fc.b1'],['chest.r09.pier','item.fc.b0']]);
    assert.deepEqual(chests.filter(o=>o.id.startsWith('chest.r08.')).map(o=>o.id).sort(),['chest.r08.mask','chest.r08.towel']);
    const id='chest.r01.father.crate', probe='item.r01.salvage_probe';
    const hero=start.ecs.entities.find(e=>e.components.driver).components;
    Object.assign(hero.position,{x:8,y:2,facing:'west'});
    const bag=s=>s.ecs.entities.find(e=>e.components.inventory).components.inventory.items;
    const inspect=w=>w.dispatch(w.snapshot().commandSequence+1,{type:'Interact',objectId:id});
    assert.equal(inspect(GameWorld.restore(maps,start)).ok,false);
    hero.position.facing='north';
    const packed=structuredClone(start);
    for(let i=0;i<8 && inventoryHasSpace(bag(packed),'actor.protagonist',probe);i++)
        bag(packed).push({templateId:'item.heal',instanceId:'fill.'+bag(packed).length});
    const full=inspect(GameWorld.restore(maps,packed));
    assert.ok(full.ok && !full.snapshot.flags[id]);
    assert.match(full.events[0].data.text,/背包满了/);
    assert.deepEqual(bag(full.snapshot),bag(packed));
    const open=inspect(GameWorld.restore(maps,start));
    assert.equal(open.snapshot.flags[id],true);
    assert.equal(bag(open.snapshot).length,bag(start).length+1);
    assert.equal(bag(open.snapshot).at(-1).templateId,probe);
    const again=inspect(GameWorld.restore(maps,open.snapshot));
    assert.match(again.events[0].data.text,/空了/);
    for (const result of [open,again]) assert.match(result.events[0].presentation.lines.at(-1).text,/东四格.*南四格.*沙脊/);
    assert.deepEqual(bag(again.snapshot),bag(open.snapshot));
});

test('every building loads its own indoor map, including two-way vehicle bays and reloads from inside',()=>{
    const {r01_lab,...legacyMaps} = maps;
    const seed = GameWorld.restore(maps,new GameWorld(legacyMaps).snapshot()).snapshot();
    const actor = state => state.ecs.entities.find(e => e.components.driver).components;
    const tank = state => state.ecs.entities.find(e => e.components.vehicle).components;
    const rooms = Object.values(maps).filter(map => map.parentTownId);
    assert.equal(rooms.length,20);
    const occupants = rooms.flatMap(room => room.objects);
    assert.equal(occupants.filter(object => object.kind !== 'landmark' && !object.recruitment && !object.memoryCenter).length,15);
    assert.ok(occupants.some(object => object.id === 'notice.r01.rivetjaw' && object.kind === 'landmark'));
    assert.deepEqual(maps.r01_town_room_father.objects.filter(o=>o.kind==='landmark').map(o=>o.id),
        ['chest.r01.father.crate','chest.r01.father.bench','chest.r01.father.door','site.r01.bed','site.r01.photo','site.r01.model']);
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
                if (service.fieldAction==='chest' && actor(world.snapshot()).driver.mode==='drive') continue;
                if (service.resident || service.fieldAction==='chest') {
                    const footprint = actor(world.snapshot()).driver.mode==='drive' ? map.vehicleFootprint : 1;
                    const directionTo = (point,ids) => ['north','east','south','west'].find(facing=>
                        facedInteraction(map,{...point,facing},ids,map.objects,service.resident?'talk':'inspect',footprint)?.id===service.id);
                    move(point => !portalAt(map,point) && directionTo(point,
                        map.objects.filter(o=>interactionInReach(o,point,footprint)).map(o=>o.id)));
                    const direction = directionTo(actor(world.snapshot()).position,world.nearbyObjects().map(o=>o.id));
                    assert.ok(direction,map.id+' / '+service.id+' / '+mode);
                    send({type:'Face',direction});
                } else move(p => Math.abs(p.x-service.x)<=1 && Math.abs(p.y-service.y)<=1);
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
