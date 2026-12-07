const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { build } = require('../tools/export-v1-content.cjs');
const { fieldTile, parkingCorners, pickupDecorUnderActors, projectField } = loadPresentation('presentation/shared/FieldProjection.ts');
const { mapCamera } = loadPresentation('presentation/shared/MapMovement.ts');
const { mapPixelZoom, MAP_TILE_SIZE } = loadPresentation('presentation/shared/MapScale.ts');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { maps, views } = require('../assets/resources/gameplay/v1/region01.json');
const authored = build();

function scene(id, content = { maps, views }) {
    const state = JSON.parse(JSON.stringify(new GameWorld(content.maps, 7).snapshot()));
    const hero = state.ecs.entities.find(e => e.components.driver).components;
    const tank = state.ecs.entities.find(e => e.components.vehicle).components.position;
    const map = content.maps[id], view = content.views[id];
    state.map.mapId = hero.position.mapId = id;
    const project = (x,y,cols,rows,focusedId) => {
        Object.assign(hero.position,{x,y});
        const camera = mapCamera(hero.position,view,cols,rows);
        return {camera,...projectField(map,view,state,camera,hero.position,tank,cols*32,rows*32,{focusedId})};
    };
    return {map,view,state,hero,tank,project};
}
function overlap(a,b) {
    return a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y;
}

test('town residents remain visible at their authored tile without portraits or names on the map', () => {
    for (const {id} of Object.values(maps).filter(map => map.parentTownId)) {
        const {map,project} = scene(id);
        for (const [index, object] of map.objects.entries()) {
            if (object.kind !== 'facility' && !object.resident || object.memoryCenter) continue;
            assert.ok(object.resident, id + ' / ' + object.id);
            assert.notDeepEqual(object.resident, {x:object.x,y:object.y});
            const {camera,objects} = project(object.x,object.y,16,11,object.id);
            const npc = objects.find(o => o.index === index);
            assert.ok(npc?.portrait, id + ' / ' + object.id);
            assert.equal(npc.center.x, Math.round((object.resident.x-camera.x)*32)+16);
            assert.equal(npc.center.y, Math.round((object.resident.y-camera.y)*32)+16);
            assert.equal(npc.selected,true);
            assert.deepEqual(npc.sign,{});
            assert.equal(npc.label,undefined);
        }
    }
});

test('fleet projection includes all local cars, offsets a shared tow position, and drops removed or remote cars',()=>{
    const {state,hero,tank,project}=scene('r01_town',authored);
    Object.assign(tank,{mapId:'r01_town',x:16,y:23,facing:'east'});
    const vehicle=state.ecs.entities.find(entry=>entry.components.vehicle).components.vehicle;
    for (const [id,x,y] of [['tow',16,23],['rental',17,25],['crew',16,25],['extra',18,25]]) {
        state.ecs.entities.push({entity:state.ecs.nextEntity++,components:{identity:{persistentId:id,kind:'vehicle',templateId:id},
            position:{x,y,mapId:'r01_town',facing:'east'},vehicle:{...vehicle,...(id==='rental'?{rental:true}:{})}}});
    }
    hero.driver.towedVehicleId='tow';
    let current=project(16,23,16,11).vehicles;
    assert.equal(current.length,5);
    assert.ok(current.find(car=>car.id==='tow').display.x<current.find(car=>car.active).display.x);
    state.ecs.entities.find(entry=>entry.components.identity.persistentId==='crew').components.position.mapId='r01_pine';
    state.ecs.entities=state.ecs.entities.filter(entry=>entry.components.identity.persistentId!=='rental');
    current=project(16,23,16,11).vehicles;
    assert.deepEqual(current.map(car=>car.id),['vehicle.first','tow','extra']);
});

test('every rebuilt hangar layer is hidden before the fall and revealed with the tank afterward', () => {
    const {map,view,state,project} = scene('r01_lab');
    const bounds = map.concealedAreas.find(area => area.requiresFlag === 'R01_FALL');
    const afterFall = {...state.flags,[bounds.requiresFlag]:true};
    let revealedStructures = 0;
    for (let y=bounds.y; y<bounds.y+bounds.height; y++) for (let x=bounds.x; x<bounds.x+bounds.width; x++) {
        for (const layer of view.layers) {
            const gid = layer.data[y*view.width+x];
            assert.equal(fieldTile(view,layer,map,state.flags,x,y),layer.name === 'Ground' ? layer.data[0] : 0);
            assert.equal(fieldTile(view,layer,map,afterFall,x,y),gid);
            if (layer.name === 'Structures' && gid) revealedStructures++;
        }
    }
    assert.ok(revealedStructures > 0, 'the hangar contains authored machinery and walls');
    assert.equal(project(23,16,32,18).tankVisible,false);
    state.flags[bounds.requiresFlag] = true;
    assert.equal(project(23,16,32,18).tankVisible,true);
});

test('nearby laboratory captions are distinct on desktop and phone, and never overlap the walking hero', () => {
    const {map,view,state,project} = scene('r01_lab',authored);
    for (const [cols,rows] of [[32,18],[30,18],[16,11]]) {
        const captions = (x,y) => project(x,y,cols,rows).objects.filter(o=>o.label).map(o=>map.objects[o.index].label);
        assert.deepEqual(captions(4,7),['样本终端','父亲的工具包']);
        assert.ok(captions(21,7).includes('破裂电缆'));
        assert.ok(!captions(27,6).includes('旧升降台'));
        state.flags.R01_BULKHEAD = true;
        assert.ok(captions(27,6).includes('旧升降台'));
        delete state.flags.R01_BULKHEAD;
        for (let y=0; y<view.height; y++) for (let x=0; x<view.width; x++) {
            if (!map.walk[y*view.width+x]) continue;
            const {objects,camera} = project(x,y,cols,rows);
            const occupied = [{x:(x-camera.x)*32,y:(y-camera.y)*32,width:32,height:32}];
            for (const {label} of objects) if (label) {
                assert.ok(label.x >= 0 && label.x+label.width <= cols*32 && label.y >= 0 && label.y+label.height <= rows*32);
                assert.ok(!occupied.some(box=>overlap(box,label)), `caption collides at ${x},${y} in ${cols}x${rows}`);
                occupied.push(label);
            }
        }
    }
});

test('browser device captions follow their world anchors through camera movement and clipping', () => {
    const {map,view,state,hero,tank} = scene('r01_lab');
    const sample = 'chapter.r01.record', tools = 'chapter.r01.toolbag';
    const project = (x,y,camera,width = 512,height = 352) => {
        Object.assign(hero.position,{x,y});
        const {objects} = projectField(map,view,state,camera,hero.position,tank,width,height,
            { signPlacement: 'world', focusedId: x === 6 && y === 7 ? tools : undefined });
        return id => objects.find(o => map.objects[o.index].id === id);
    };
    const left = {x:0,y:0}, scrolled = {x:4,y:1.25};
    const initial = project(4,7,left);
    assert.ok(initial(sample)?.label);
    assert.ok(initial(tools)?.label);
    const afterScroll = project(6,7,scrolled);
    for (const id of [sample,tools]) {
        const start = initial(id).label, moved = afterScroll(id).label;
        assert.deepEqual(moved, {...start,x:start.x-4*32,y:start.y-40});
        assert.equal(moved.x-afterScroll(id).center.x,start.x-initial(id).center.x);
        assert.equal(moved.y-afterScroll(id).center.y,start.y-initial(id).center.y);
    }
    const spill = afterScroll(sample);
    assert.ok(spill.center.x < 0 && spill.label.x < 0 && spill.label.x + spill.label.width > 0,
        'a caption clips at the viewport edge without moving onto the screen');
    assert.equal(afterScroll(tools).selected,true);

    assert.equal(project(3,3,left)(sample)?.label,undefined,'a fixed caption yields to the player');
    assert.deepEqual(project(6,7,left)(sample)?.label,initial(sample).label);
    const moved = project(7,5,left)(tools).label;
    assert.ok(moved && !overlap(moved,{x:7*32,y:5*32,width:32,height:32}),'the pickup marker moves clear of the player');
    assert.notDeepEqual(moved,initial(tools).label);
    assert.deepEqual(project(6,7,left)(tools)?.label,initial(tools).label);
    Object.assign(tank,{mapId:map.id,x:3,y:3});
    assert.equal(project(6,7,left)(sample)?.label,undefined,'the caption also yields to a parked vehicle');
    const hangar = 'chapter.r01.tank_terminal';
    assert.equal(project(29,16,{x:16,y:8})(hangar),undefined);
});

test('the tool bag floor art yields when the player crosses it and returns until collected', () => {
    const {map,view,state,hero,tank} = scene('r01_lab');
    const tools=map.objects.find(o=>o.id==='chapter.r01.toolbag');
    const decor=view.layers.find(layer=>layer.name==='Decor');
    const variant=x=>pickupDecorUnderActors(map,view,state,{x,y:tools.y},tank);
    const draw=(covered,flags=state.flags)=>fieldTile(view,decor,map,flags,tools.x,tools.y,null,covered);
    assert.ok(draw(variant(tools.x-1)));
    assert.equal(draw(variant(tools.x-.5)),0,'an interpolated sprite already overlaps the item');
    assert.equal(draw(variant(tools.x)),0,'the sprite stays clear when standing on the item tile');
    assert.ok(draw(variant(tools.x+1)),'stepping off the tile does not collect the item');
    assert.equal(draw(variant(tools.x+1),{...state.flags,[tools.flag]:true}),0,'the art stays gone after collection');
    assert.notEqual(hero.position.x,tools.x,'rendering does not modify position');
});

test('the observation window caption stays attached to its glass while focus uses the corridor trigger', () => {
    const {map,view,state,hero,tank} = scene('r01_lab',authored);
    const index = map.objects.findIndex(object => object.id === 'chapter.r01.accident');
    const window = map.objects[index];
    assert.deepEqual(window.labelAnchor, { x: 16, y: 2 });
    assert.deepEqual([window.x,window.y,window.width,window.height], [14,5,3,3]);
    const caption = (signPlacement, actor, camera) => {
        Object.assign(hero.position,actor);
        return projectField(map,view,state,camera,hero.position,tank,700,500,
            { signPlacement, focusedId: actor.y === 6 ? window.id : undefined }).objects.find(object => object.index === index);
    };
    for (const placement of ['world','viewport']) {
        const start = caption(placement,{x:16,y:6},{x:0,y:0});
        assert.equal(start.selected,true);
        assert.equal(start.label.x + start.label.width / 2, (window.labelAnchor.x + .5) * 32);
        assert.equal(start.label.y, (window.labelAnchor.y + 1) * 32 + 4);
        const moved = caption(placement,{x:16,y:6},{x:3,y:1});
        assert.deepEqual(moved.label,{...start.label,x:start.label.x-96,y:start.label.y-32});
        assert.equal(caption(placement,{x:16,y:2},{x:0,y:0}).selected,false);
        assert.ok(caption(placement,{x:16,y:13},{x:0,y:0}).label,'the range is measured from the corridor');
    }
});

test('parking corners match the occupied tile only while boarding is available', () => {
    const {hero,tank,state,project} = scene('r01_lab');
    state.flags.R01_FALL = true;
    assert.equal(project(tank.x+2,tank.y+1,16,11).parking,undefined);
    state.flags.R01_FIRST_TANK = true;
    for (const [dx,dy] of [[-1,0],[0,-1],[1,0],[0,1]]) {
        const {parking} = project(tank.x+dx,tank.y+dy,16,11);
        assert.equal(parking.width,32); assert.equal(parking.height,32);
        for (const r of parkingCorners(parking)) {
            assert.ok(r.x >= parking.x && r.x+r.width <= parking.x+32 && r.y >= parking.y && r.y+r.height <= parking.y+32);
        }
    }
    assert.equal(project(tank.x+2,tank.y+2,16,11).parking,undefined);
    hero.driver.mode = 'drive';
    assert.equal(project(tank.x,tank.y,16,11).parking,undefined);
});

test('world projection draws only live objects and uses their restored coordinates', () => {
    const { map, view, state, hero, tank } = scene('r01_world');
    const authored = map.objects.find(object => object.id === 'story.r01.townsperson');
    const { x, y } = authored;
    const live = { ...authored, resident: { x: x + 1, y: y + 1 } };
    const camera = { x: x - 3, y: y - 3 };
    Object.assign(hero.position, { x, y });
    for (const signPlacement of ['viewport','world']) {
        const render = fieldObjects => projectField(map,view,state,camera,hero.position,tank,384,384,
            { signPlacement, fieldObjects, focusedId: live.id }).objects;
        assert.deepEqual(render([]), []);
        const [resident] = render([live]);
        assert.equal(resident.id, live.id);
        assert.equal(resident.selected, true);
        assert.deepEqual(resident.center, { x: 4 * 32 + 16, y: 4 * 32 + 16 });
    }
});

test('published world tiles are empty until the corresponding chunk is installed', () => {
    const { map, view, hero, state } = scene('r01_world');
    const ground = view.layers.find(layer => layer.name === 'Ground');
    const { x, y } = map.spawns.from_factory;
    assert.equal(ground.data.length, 0);
    assert.equal(fieldTile(view,ground,map,state.flags,x,y), 0);
    const tiles = { tileAt: (name, atX, atY) => {
        assert.deepEqual([name,atX,atY], ['Ground',x,y]);
        return 0;
    }};
    assert.equal(fieldTile(view,ground,map,state.flags,x,y,tiles), 0);
    assert.equal(fieldTile(view,ground,map,state.flags,x,y,{ tileAt: () => 7 }), 7);

    const room = scene('r01_lab');
    const layer = room.view.layers.find(value => value.name === 'Ground');
    assert.equal(fieldTile(room.view,layer,room.map,room.state.flags,room.hero.position.x,room.hero.position.y,tiles),
        fieldTile(room.view,layer,room.map,room.state.flags,room.hero.position.x,room.hero.position.y));
});

test('large Creator viewports stay inside the resident chunk margin', () => {
    for (const [width,height,ratio,dpr] of [[8000,500,1,1], [500,5000,2,2], [3840,2160,1,1]]) {
        const zoom = mapPixelZoom(width,height,ratio,dpr,true,false);
        assert.ok(width / (MAP_TILE_SIZE * zoom) <= 60);
        assert.ok(height / (MAP_TILE_SIZE * zoom) <= 60);
    }
});
