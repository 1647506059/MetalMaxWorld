const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { build } = require('../tools/export-v1-content.cjs');
const { fieldTile, parkingCorners, pickupDecorUnderActors, projectField } = loadPresentation('presentation/shared/FieldProjection.ts');
const { fieldTargets, fieldMarkers } = loadPresentation('presentation/shared/FieldGuide.ts');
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

test('a field sign reveals a detected buried cache only until its supplies have been collected',()=>{
    const {map,state,hero,tank,view}=scene('r02_tideworks');
    const spot=map.objects.find(o=>o.buried);
    const sign=(signPlacement='world')=>projectField(map,view,state,{x:4,y:2},hero.position,tank,18*32,14*32,
        {signPlacement}).objects.find(o=>o.id===spot.id);
    Object.assign(hero.position,{x:spot.x,y:spot.y-1});
    state.flags.R01_HOME=true;
    assert.equal(sign(),undefined);
    state.flags['probe.'+spot.id]=true;
    assert.equal(sign().sign.title,spot.label);
    for (const style of ['world','viewport']) {
        hero.position.y=spot.y-1;
        assert.ok(sign(style).label.y>sign(style).center.y,'move the label below a signal when the player is directly north');
        hero.position.y=spot.y+1;
        assert.ok(sign(style).label.y<sign(style).center.y);
    }
    state.flags[spot.id]=true;
    assert.equal(sign(),undefined);
});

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

test('only the faced garage resident turns, and looking at an empty visitor tile does not call a mechanic',()=>{
    const {state,hero,tank,map,view}=scene('r01_town_room_vehicle');
    const vendor=map.objects.find(o=>o.id==='facility.r01.vehicle');
    const nearby=map.objects.slice().reverse();
    for(const [x,y,facing,expected] of [[7,3,'west','right'],[5,3,'east','left'],[6,2,'south','up'],[6,4,'north','down'],[4,5,'north',undefined],[4,4,'east',undefined],[7,3,'south',undefined]]) {
        Object.assign(hero.position,{x,y,facing});
        const {primary,talk,inspect}=fieldTargets(map,{snapshot:state,nearby,fieldObjects:map.objects});
        assert.equal(primary?.id,expected ? vendor.id : undefined);
        assert.equal(primary,talk);assert.equal(inspect,undefined);
        const render=display=>projectField(map,view,state,{x:0,y:0},display,tank,384,352,
            {focusedId:primary?.id}).objects;
        const atRest=render(hero.position);
        assert.equal(atRest.find(o=>o.id===vendor.id).residentHeading,expected);
        assert.ok(atRest.filter(o=>o.id!==vendor.id).every(o=>!o.residentHeading));
        assert.ok(render({...hero.position,x:x-.25}).every(o=>!o.residentHeading));
    }
});

test('a solid counter allows conversation from its customer side but a floor tile does not',()=>{
    for (const [room,x,y,expected] of [
        ['r01_town_room_guild',5,6,'facility.r01.guild'],
        ['r01_town_room_guild',5,7,undefined],
        ['r01_town_room_father',5,6,undefined],
        ['r01_town_room_father',7,5,'facility.r01.father'],
        ['r01_town_room_home-2',2,3,undefined],
        ['r01_town_room_home-2',2,2,'facility.r01.bar'],
        ['r01_pine_room_tools',3,4,'facility.r01.tools'],
        ['r01_pine_room_tools',4,4,'facility.r01.tools'],
    ]) {
        const {state,hero,map}=scene(room);
        hero.driver.mode='walk';
        const talk=facing=>{
            Object.assign(hero.position,{x,y,facing});
            return fieldTargets(map,{snapshot:state,nearby:map.objects,fieldObjects:map.objects}).talk?.id;
        };
        assert.equal(talk('north'),expected,room+' '+x+','+y);
        assert.equal(talk('south'),undefined,room+' facing away');
    }
});

test('the survey locates each indoor resident at their sprite, away from the customer position',()=>{
    for (const room of Object.values(maps).filter(m=>m.parentTownId && m.objects.some(o=>o.resident))) {
        const {state}=scene(room.id);
        const markers=fieldMarkers(room,state);
        for (const resident of room.objects.filter(o=>o.resident&&!o.unlockFlag)) {
            const mark=markers.find(m=>m.id===resident.id);
            assert.deepEqual([mark?.x,mark?.y],[resident.resident.x,resident.resident.y],room.id+' '+resident.id);
        }
    }
});

test('the recycler faces the driver from the visible post, independent of the wider conversation zone',()=>{
    const {state,project}=scene('r01_world');
    Object.assign(state.flags,{R01_HUNTER_START:true,R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true});
    const id='story.r01.townsperson';
    const facing=(x,y,focus)=>project(x,y,26,13,focus).objects.find(o=>o.id===id).residentHeading;
    assert.equal(facing(31,34,id),'right');
    assert.equal(facing(30,33,id),'up');
    assert.equal(facing(29,34,id),'left');
    const {camera,objects}=project(31,34,26,13,id);
    assert.deepEqual(objects.find(o=>o.id===id).center,{x:(30-camera.x)*32+16,y:(34-camera.y)*32+16});
    assert.equal(facing(31,34,undefined),undefined);
});

test('field zoom uses whole source pixels, with space to see the road on smaller screens',()=>{
    for (const [w,h,pixels] of [[1248,592,48],[960,450,32],[720,420,32]]) {
        assert.equal(mapPixelZoom(w,h,1,1,true,false)*MAP_TILE_SIZE,pixels);
    }
    assert.equal(mapPixelZoom(1248,592,1,1,false,true,{width:9,height:8})*MAP_TILE_SIZE,64);
});

test('a forest sign in front of a rest stop wins direct interaction and leaves both commands available',()=>{
    const {state,hero,map}=scene('r01_world');
    const nearby=map.objects.filter(o=>o.id==='grove.r01.1'||o.id==='landmark.r01.expansion.village_142_65');
    Object.assign(hero.position,{x:140,y:67,facing:'south'});
    const targets=()=>fieldTargets(map,{snapshot:state,nearby,fieldObjects:map.objects});
    assert.equal(targets().primary?.id,'grove.r01.1');
    assert.equal(targets().talk?.id,'landmark.r01.expansion.village_142_65');
    assert.equal(targets().inspect?.id,'grove.r01.1');
    Object.assign(hero.position,{y:68,facing:'north'});
    assert.equal(targets().primary?.id,'landmark.r01.expansion.village_142_65');
});

test('a grove never hides a wreck, road sign or lumberyard and the mooring does not fight the tug on selection',()=>{
    for (const [mapId,x,y,facing,front,floor] of [
        ['r01_world',144,80,'east','cache.r01.overturned','grove.r01.1'],
        ['r01_world',145,81,'east','sign.r01.to_freight','grove.r01.1'],
        ['r01_world',-20,-35,'east','landmark.r01.expansion.lumberyard_-17_-37','grove.r01.0'],
        ['r07_port',6,6,'south','site.r07.cable','enemy.r07.tug'],
    ]){
        const {state,hero,map}=scene(mapId);
        Object.assign(hero.position,{x,y,facing});
        const nearby=[floor,front,front].map(id=>map.objects.find(o=>o.id===id));
        const targets=fieldTargets(map,{snapshot:state,nearby,fieldObjects:map.objects});
        assert.equal(targets.primary.id,front);
        assert.deepEqual(targets.inspections.map(o=>o.site.id),[front,floor]);
        assert.match(targets.inspections[0].label,/^前方/);
        assert.match(targets.inspections[1].label,/^脚下/);
        if (mapId==='r07_port') assert.match(targets.inspections[1].detail,/开战/);
        const hidden=fieldTargets(map,{snapshot:state,nearby,fieldObjects:map.objects.filter(o=>o.id!==front)});
        assert.deepEqual(hidden.inspections.map(o=>o.site.id),[floor]);
    }
});

test('hunter rooms reveal an inspection caption only when settled and facing its tile',()=>{
    const {state,hero,tank,map,view}=scene('r01_town_room_father');
    Object.assign(state.flags,{R01_HUNTER_START:true,R01_HOME:true});
    hero.driver.mode='walk';
    Object.assign(hero.position,{x:3,y:3,facing:'north'});
    for(const signPlacement of ['world','viewport']){
        const signs=(focusedId,display=hero.position)=>projectField(map,view,state,{x:-1,y:-1},display,tank,384,352,
            {focusedId,signPlacement}).objects.filter(o=>o.label).map(o=>o.sign.title);
        assert.deepEqual(signs(),[]);
        assert.deepEqual(signs('site.r01.photo',{x:3.25,y:3}),[],'no caption during the step');
        assert.deepEqual(signs('site.r01.photo'),['旧合照']);
        hero.position.facing='south';
        assert.deepEqual(signs('site.r01.photo'),[],'turning away clears a nearby hint');
        hero.position.facing='north';
        state.flags.R01_HUNTER_START=false;
        assert.ok(signs().includes('旧合照'),'the laboratory route keeps its existing sign rules');
        state.flags.R01_HUNTER_START=true;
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
    const id='actor.companion.mechanic';
    state.ecs.entities.push({components:{identity:{persistentId:id},partyMember:{role:'mechanic'},
        position:{mapId:map.id,x:tools.x+1,y:tools.y},driver:{mode:'walk'}}});
    const covered=x=>pickupDecorUnderActors(map,view,state,{x:tools.x+2,y:tools.y},tank,new Map([[id,{x,y:tools.y}]]));
    assert.equal(draw(covered(tools.x+.5)),0,'a trailing actor still covers the bag halfway through a step');
    assert.ok(draw(covered(tools.x+1)));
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

test('facing the recycling box never hides the next crate behind its name or empty caption',()=>{
    const {map,state,view,hero,tank}=scene('r01_town');
    const north=map.objects.find(o=>o.id==='chest.goods.rust.north');
    const south=map.objects.find(o=>o.id==='chest.goods.rust.south');
    const camera={x:6,y:14};
    for (const signPlacement of ['viewport','world']) for (const facing of ['north','east','west']) {
        const dx=facing==='east'?-1:facing==='west'?1:0;
        Object.assign(hero.position,{x:south.x+dx,y:south.y+(dx?0:1),facing});
        for(const open of [false,true]){
            state.flags[south.id]=open;
            const frame=projectField(map,view,state,camera,hero.position,tank,576,352,{signPlacement,focusedId:south.id});
            const row=frame.objects.find(o=>o.id===south.id);
            assert.ok(row.label);
            assert.equal(row.sign.title,open?'空箱':'回收箱');
            for(const point of [north,south,hero.position]) {
                const tile={x:32*(point.x-camera.x),y:32*(point.y-camera.y),width:32,height:32};
                assert.ok(!overlap(row.label,tile),facing+' '+row.sign.title+' covers '+point.x+','+point.y);
            }
        }
    }
});
