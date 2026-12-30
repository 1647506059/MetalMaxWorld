const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { RIVETJAW_OBJECT, RIVETJAW_BOUNTY, RIVETJAW_PAYOUT } = require('../.logic-build/content/definitions/BattleDefinition');
const { chapterObjective } = require('../.logic-build/simulation/systems/ChapterSystem');
const { chapterNpcProfile } = require('../.logic-build/simulation/ChapterDialogue');
const { findRoute } = require('../.logic-build/application/Navigation');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { conversationTopics, journeyRecord } = loadPresentation('presentation/shared/FieldGuide.ts');
const manifest = require('../assets/maps/world_r01_streamed/world-manifest.json');
const { maps } = require('../tools/export-v1-content.cjs').build();
const field = maps.r01_world;
const anchor = field.spawns.from_factory;
const vector = { north: [0,-1], east: [1,0], south:[0,1], west:[-1,0] };
const state = (w,key) => w.snapshot().ecs.entities.find(e=>e.components[key]).components[key];
const pos = w => w.snapshot().ecs.entities.find(e=>e.components.driver).components.position;
const vehiclePos = w => w.snapshot().ecs.entities.find(e=>e.components.vehicle).components.position;
const commands = (w,c) => {
    const result=w.dispatch(w.snapshot().commandSequence+1,c);
    assert.equal(result.ok,true,JSON.stringify(c)+': '+result.error);
    return result;
};
function fieldCheckpoint(position,mode='drive',parked=position,hp=7) {
    const { r01_lab, ...oldMaps } = maps;
    const s = JSON.parse(JSON.stringify(new GameWorld(oldMaps).snapshot()));
    s.flags.R01_HOME=true; s.flags.R01_FATHER_NEWS=true;
    const hero=s.ecs.entities.find(e=>e.components.driver).components;
    hero.actor.hp=hp; hero.driver.mode=mode;
    hero.position={...position,mapId:field.id,facing:'east'};
    s.ecs.entities.find(e=>e.components.vehicle).components.position={...parked,mapId:field.id,facing:'east'};
    return GameWorld.restore(maps,s);
}
function travel(w,goal) {
    const map=maps[w.snapshot().map.mapId];
    for(const direction of findRoute(map,pos(w),goal,state(w,'driver').mode)) {
        const result = commands(w,{type:'Move',direction});
        assert.ok(result.events.some(e=>e.type==='Moved'),JSON.stringify(result.events));
        if (w.snapshot().battle) {
            const id=w.snapshot().battle.id;
            for(let turn=0;turn<30&&w.snapshot().battle.phase==='command';turn++)
                commands(w,{type:'BattleAction',battleId:id,action:{type:'Flee'}});
            assert.equal(w.snapshot().battle.outcome,'fled');
            commands(w,{type:'FinishBattle',battleId:id});
        }
    }
}
function commit(w) { commands(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id}); }
const reach = object => p=>p.x>=object.x-1&&p.x<=object.x+object.width&&p.y>=object.y-1&&p.y<=object.y+object.height;
function endpoint(from,goal,mode) {
    let x=from.x,y=from.y;
    for(const dir of findRoute(field,from,goal,mode)){x+=vector[dir][0];y+=vector[dir][1];}
    return {x,y};
}
test('all seven authored waystations restore HP, and every field cache is reachable on foot and awards only once across reloads',()=>{
    const stations=manifest.objectIndex.filter(o=>o.kind==='waystation');
    assert.equal(stations.length,7);
    const sites=field.objects.filter(o=>['salvage','foot-cache'].includes(o.fieldAction));
    assert.ok(sites.length>=7);
    for(const source of stations) {
        const o=field.objects.find(o=>o.id===source.id);
        assert.equal(o.fieldAction,'rest');
        const point=endpoint(anchor,reach(o),'drive'), w=fieldCheckpoint(point);
        commands(w,{type:'Interact',objectId:o.id});
        assert.equal(state(w,'actor').hp,state(w,'actor').maxHp, o.label);
    }
    for(const site of sites) {
        const p=endpoint(anchor,reach(site),'walk');
        let w=fieldCheckpoint(p,'walk',anchor);
        const initial=state(w,'inventory').items.length;
        commands(w,{type:'Interact',objectId:site.id});
        assert.equal(state(w,'inventory').items.length,initial+2,site.label);
        w=GameWorld.restore(maps,w.snapshot());
        commands(w,{type:'Interact',objectId:site.id});
        assert.equal(state(w,'inventory').items.length,initial+2,site.label);
        assert.equal(w.snapshot().flags[site.id],true);
    }
});
test('the caravan driveway reaches a real 2×2 parking spot and its three characters are accessible on foot',()=>{
    const camp=manifest.objectIndex.find(o=>o.kind==='merchantCamp');
    const parking={x:camp.parkingX,y:camp.parkingY}, npcs=field.objects.filter(o=>o.fieldAction==='camp-talk');
    assert.equal(npcs.length,3);assert.ok(passable(field,parking,'drive'));
    assert.deepEqual(endpoint(anchor,p=>p.x===parking.x&&p.y===parking.y,'drive'),parking);
    let w=fieldCheckpoint(parking,'drive',parking,80); commands(w,{type:'ChangeTravelMode',mode:'walk'});
    const parked=vehiclePos(w);
    for(const o of npcs){
        // The three short conversations should also work in any order after a reload.
        travel(w,reach(o));
        const talk=commands(w,{type:'Interact',objectId:o.id}).events.find(e=>e.type==='Interaction');
        assert.ok(talk.data.text.includes(o.label)); assert.deepEqual(vehiclePos(w),parked);
        w=GameWorld.restore(maps,w.snapshot());
    }
    travel(w,p=>p.x===parking.x&&p.y===parking.y);
    commands(w,{type:'ChangeTravelMode',mode:'drive'});
    assert.deepEqual(vehiclePos(w),pos(w));
});
test('both outlying trading towns admit a tank, expose their services, and return a pedestrian to the correct gate and parked vehicle',()=>{
    for(const mapId of ['r01_pine','r01_dune']){
        const inward=field.portals.find(p=>p.targetMapId===mapId);
        const safe=field.spawns[inward.returnSpawnId];
        assert.deepEqual(endpoint(anchor,p=>p.x===safe.x&&p.y===safe.y,'drive'),{x:safe.x,y:safe.y});
        let w=fieldCheckpoint(safe);
        travel(w,p=>portalAt(field,p)===inward);commit(w);
        assert.equal(w.snapshot().map.mapId,mapId);assert.equal(vehiclePos(w).mapId,mapId);
        const town=maps[mapId];const parked=vehiclePos(w);
        commands(w,{type:'ChangeTravelMode',mode:'walk'});
        for(const door of town.portals.filter(p => maps[p.targetMapId].parentTownId === town.id)){
            travel(w,p=>portalAt(town,p)===door);commit(w);
            const room = maps[door.targetMapId];
            for (const o of room.objects) {
                if (o.fieldAction==='chest') {
                    travel(w,p=>Math.abs(p.x-o.x)+Math.abs(p.y-o.y)===1);
                    const direction=Object.keys(vector).find(d=>pos(w).x+vector[d][0]===o.x && pos(w).y+vector[d][1]===o.y);
                    commands(w,{type:'Face',direction});
                } else travel(w,reach(o));
                assert.ok(commands(w,{type:'Interact',objectId:o.id}).events.length,o.label);
            }
            travel(w,p=>!!portalAt(room,p));commit(w);
            assert.equal(w.snapshot().map.mapId,town.id);
        }
        const exit=town.portals[0];
        travel(w,p=>p.x===exit.x&&p.y===exit.y);commit(w);
        assert.deepEqual(pos(w),{...safe,mapId:'r01_world'}); assert.deepEqual(vehiclePos(w),parked);
        w=GameWorld.restore(maps,w.snapshot());travel(w,p=>portalAt(field,p)===inward);commit(w);
        assert.equal(w.snapshot().map.mapId,mapId);assert.deepEqual(vehiclePos(w),parked);
        travel(w,p=>p.x===parked.x&&p.y===parked.y);commands(w,{type:'ChangeTravelMode',mode:'drive'});
        travel(w,p=>p.x===exit.x&&p.y===exit.y);commit(w);
        assert.deepEqual(pos(w),{...safe,mapId:'r01_world'});assert.deepEqual(vehiclePos(w),pos(w));
    }
});

test('travelling west and east on each town approach stays outside until moving north into the gate',()=>{
    for (const [id,x,y] of [['r01_town',65,51],['r01_pine',116,-51],['r01_dune',170,112]]) {
        const gate=field.portals.find(p=>p.targetMapId===id), safe=field.spawns[gate.returnSpawnId];
        assert.equal(portalAt(field,{x,y}),undefined,id+' legacy coordinate');
        for (const mode of ['walk','drive']) {
            const w=fieldCheckpoint(safe,mode,safe,80);
            for (const offset of [-1,-2,-3,-2,-1,0]) {
                travel(w,p=>p.x===safe.x+offset && p.y===safe.y);
                assert.equal(w.snapshot().map.mapId,field.id);
                assert.ok(!w.snapshot().pending,id+' '+mode+' at '+pos(w).x+','+pos(w).y);
            }
            const result=commands(w,{type:'Move',direction:'north'});
            assert.equal(result.snapshot.pending?.portalId,gate.id,id+' '+mode);
        }
    }
});

test('every south-facing town entrance lane accepts a real foot or tank move and returns to the safe world spawn',()=>{
    for(const id of ['r01_town','r01_pine','r01_dune']) {
        const town=maps[id], entry=field.portals.find(p=>p.targetMapId===id), exit=town.portals[0];
        const gate=entry.trigger, safe=field.spawns[entry.returnSpawnId];
        assert.ok(gate.width>=4,entry.id);
        for(const mode of ['walk','drive']) for(let lane=0;lane<gate.width;lane++) {
            const x=gate.x+lane, y=gate.y, from={x,y:y+1}, label=id+' '+mode+' '+x+','+y;
            assert.ok(passable(field,from,mode),label+' approach');
            assert.equal(portalAt(field,from),undefined,label+' approach must be outside the entrance');
            const w=fieldCheckpoint(from,mode,mode==='walk'?safe:from), parked=vehiclePos(w);
            const enter=commands(w,{type:'Move',direction:'north'});
            assert.equal(enter.snapshot.pending?.portalId,entry.id,label);
            commit(w);
            assert.deepEqual(pos(w),{...town.spawns[entry.targetSpawnId], mapId:id},label);
            assert.equal(state(w,'driver').mode,mode,label);
            assert.deepEqual(vehiclePos(w),mode==='drive'?pos(w):parked,label);
            const capacity=exit.trigger.width-(mode==='drive'?town.vehicleFootprint-1:0);
            const returnLane=exit.trigger.x+lane%capacity;
            travel(w,p=>p.x===returnLane && p.y===exit.trigger.y-1);
            const leave=commands(w,{type:'Move',direction:'south'});
            assert.equal(leave.snapshot.pending?.portalId,exit.id,label+' return');
            commit(w);
            assert.deepEqual(pos(w),{...safe,mapId:field.id},label);
            assert.deepEqual(vehiclePos(w),mode==='drive'?pos(w):parked,label);
        }
    }
});

function lockFlag(world,flag) {
    const save=JSON.parse(JSON.stringify(world.snapshot()));
    save.flags[flag]=false;
    return GameWorld.restore(maps,save);
}
test('all three factory ramp lanes preserve their story lock and pass the whole tank from the road',()=>{
    const ramp=field.portals.find(p=>p.targetMapId==='r01_factory'), gate=ramp.trigger;
    assert.equal(gate.width,3);
    for(const mode of ['walk','drive']) for(let lane=0;lane<gate.width;lane++) {
        const from={x:gate.x+lane,y:gate.y+1}, label=mode+' lane '+lane;
        assert.ok(passable(field,from,mode),label+' approach');
        const w=fieldCheckpoint(from,mode,mode==='walk'?anchor:from);
        const locked=lockFlag(w,ramp.requiresFlag);
        const denied=commands(locked,{type:'Move',direction:'north'});
        assert.ok(denied.events.some(e=>e.type==='Blocked' && e.data.text),label);
        assert.equal(denied.snapshot.pending,null,label);
        const entered=commands(w,{type:'Move',direction:'north'});
        assert.equal(entered.snapshot.pending?.portalId,ramp.id,label);
        commit(w); assert.equal(pos(w).mapId,'r01_factory',label);
        const outside=maps.r01_factory.portals.find(p=>p.targetMapId===field.id);
        travel(w,p=>p.x===outside.x-1&&p.y===outside.y);
        const unpowered=lockFlag(w,outside.requiresFlag);
        assert.ok(commands(unpowered,{type:'Move',direction:'east'}).events.some(e=>e.type==='Blocked'));
        const leave=commands(w,{type:'Move',direction:'east'});
        if(mode==='drive') {
            assert.equal(leave.snapshot.pending?.portalId,outside.id,label);
            commit(w); assert.deepEqual(pos(w),{...anchor,mapId:field.id});
        } else {
            assert.ok(leave.events.some(e=>e.type==='Blocked' && e.data.text===outside.blockedText),label);
            assert.equal(leave.snapshot.pending,null); assert.equal(vehiclePos(w).mapId,field.id);
        }
    }
});

test('the story lock also covers the full Rust River entrance frontage',()=>{
    const gate=field.portals.find(p=>p.targetMapId==='r01_town');
    for(const mode of ['walk','drive']) for(let lane=0;lane<gate.trigger.width;lane++) {
        const from={x:gate.trigger.x+lane,y:gate.trigger.y+1};
        const w=lockFlag(fieldCheckpoint(from,mode),gate.requiresFlag);
        const step=commands(w,{type:'Move',direction:'north'});
        assert.ok(step.events.some(e=>e.type==='Blocked' && e.data.text));
        assert.equal(step.snapshot.pending,null);
        assert.deepEqual([pos(w).x,pos(w).y],[from.x,from.y]);
    }
});

test('all 47 field sites have a reachable pedestrian interaction edge without crossing another map entrance',()=>{
    const visited=new Uint8Array(field.width*field.height), queue=[anchor];
    const index=(x,y)=>(y-field.originY)*field.width+x-field.originX;
    visited[index(anchor.x,anchor.y)]=1;
    for(let head=0;head<queue.length;head++) for(const [dx,dy] of Object.values(vector)) {
        const to={x:queue[head].x+dx,y:queue[head].y+dy};
        if(!passable(field,to,'walk')||visited[index(to.x,to.y)]||portalAt(field,to)) continue;
        visited[index(to.x,to.y)]=1; queue.push(to);
    }
    assert.equal(field.objects.length,47);
    const tunnel=field.objects.find(o=>o.id==='sign.r14.world.tunnel');
    assert.equal(tunnel.unlockFlag,'HUB_CLOSED');
    assert.ok(visited[index(tunnel.x,tunnel.y+1)],'the return lane faces the tunnel sign');
    assert.ok(field.objects.some(o=>o.id==='landmark.r07.port'));
    for(const o of field.objects) {
        if(o.buried) { assert.ok(visited[index(o.x,o.y)],o.id+' must be reachable on foot'); continue; }
        const edge=[];
        for(let x=o.x;x<o.x+o.width;x++) edge.push([x,o.y-1],[x,o.y+o.height]);
        for(let y=o.y;y<o.y+o.height;y++) edge.push([o.x-1,y],[o.x+o.width,y]);
        assert.ok(edge.some(([x,y])=>passable(field,{x,y},'walk')&&visited[index(x,y)]),o.id+' '+o.label);
    }
});

test('each surface speaker has an individual playable bounty clue after the player returns home', () => {
    const snapshot = fieldCheckpoint(anchor, 'walk').snapshot();
    const speakers = [field, ...Object.values(maps).filter(map => map.parentTownId || map.campCode)].flatMap(map =>
        map.objects.filter(o => map === field ? ['rest', 'camp-talk'].includes(o.fieldAction) || o.id === 'story.r01.townsperson'
            : map.campCode ? o.id.endsWith('.local') : !o.recruitment && !!chapterNpcProfile(map.id, o.id, map.parentTownId))
            .map(o => ({ mapId: map.id, id: o.id })));
    const clues = new Set();
    for (const { mapId, id } of speakers) {
        const home = { ...snapshot, map: { ...snapshot.map, mapId } };
        const before = { ...home, flags: { ...home.flags, R01_HOME: false } };
        const parentTown = maps[mapId].parentTownId;
        assert.ok(!conversationTopics(id, before, parentTown).some(topic => topic.label === '打听铆牙'), id);
        const [clue] = conversationTopics(id, home, parentTown);
        assert.equal(clue?.label, '打听铆牙', id);
        assert.match(clue.text, /.+：.+/);
        clues.add(clue.text.split('：')[1]);
    }
    assert.equal(speakers.length, 31);
    assert.ok(speakers.some(s=>s.mapId==='r01_town_room_vehicle' && s.id==='facility.r01.vehicle-equipment'));
    assert.equal(clues.size, speakers.length);
    assert.deepEqual(conversationTopics('npc.r01.merchant.guard', fieldCheckpoint(anchor, 'drive').snapshot()), []);
});

test('the guild notice follows the drivable scrap route and the clue advances from searching to reward to aftermath', () => {
    const town = maps.r01_town;
    const office = maps.r01_town_room_guild;
    const guild = office.objects.find(o => o.id === 'facility.r01.guild');
    const notice = office.objects.find(o => o.id === 'notice.r01.rivetjaw');
    const scrapyard = field.objects.find(o => o.id === 'landmark.r01.scrapyard');
    const jaw = field.objects.find(o => o.id === RIVETJAW_OBJECT);
    const exit = town.portals[0];
    const entrance = field.portals.find(p => p.targetMapId === town.id);
    const interact = (world, object, action) => commands(world, { type: 'Interact', objectId: object.id, action })
        .events.find(e => e.type === 'Interaction')?.data.text;
    const start = JSON.parse(JSON.stringify(fieldCheckpoint(field.spawns.from_town).snapshot()));
    start.map.safeDistance = 100;
    start.ecs.entities.find(e => e.components.vehicle).components.vehicle.sp = 100;
    start.random.battle = 2000;
    let w = GameWorld.restore(maps, start);
    travel(w, p => portalAt(field, p) === entrance);
    commit(w);
    const parked = vehiclePos(w);
    commands(w,{type:'ChangeTravelMode',mode:'walk'});
    travel(w,p=>portalAt(town,p)?.targetMapId===office.id);
    commit(w);
    travel(w, reach(guild));
    assert.match(interact(w, guild), /通缉单在墙上/);
    assert.match(interact(w, guild, 'reward'), /1000G/);
    assert.match(interact(w, guild, 'report'), /还没有铆牙停机的记录/);
    assert.equal(w.snapshot().flags.R01_BOUNTY_NOTICE, undefined);
    travel(w, reach(notice));
    assert.match(interact(w, notice), /铆牙.*赏金 1000G.*向西.*向北.*向东.*东北/);
    assert.equal(w.snapshot().flags.R01_BOUNTY_NOTICE, true);
    assert.match(chapterObjective(w.snapshot()), /铆牙悬赏.*镇北回收场支路/);
    assert.match(journeyRecord(w.snapshot()), /围栏缺口/);
    travel(w,p=>!!portalAt(office,p));
    commit(w);
    travel(w,p=>p.x===parked.x && p.y===parked.y);
    commands(w,{type:'ChangeTravelMode',mode:'drive'});
    travel(w, p => portalAt(town, p) === exit);
    commit(w);
    assert.deepEqual(pos(w), { ...field.spawns.from_town, mapId: field.id });
    for (const [x, y] of [[55, 51], [55, 41], [60, 41]]) travel(w, p => p.x === x && p.y === y);
    travel(w, reach(scrapyard));
    assert.match(interact(w, scrapyard), /围栏缺口.*东北/);
    travel(w, reach(jaw));
    commands(w, { type: 'Interact', objectId: jaw.id });
    for (let turn = 0; turn < 12 && w.snapshot().battle.phase === 'command'; turn++) {
        const target = w.snapshot().ecs.entities.map(e => e.components.battleUnit).find(u => u?.side === 'enemy');
        commands(w, { type: 'BattleAction', battleId: w.snapshot().battle.id,
            action: { type: 'Attack', weapon: 'main', targetId: target.unitId } });
    }
    assert.equal(w.snapshot().battle.outcome, 'victory');
    commands(w, { type: 'FinishBattle', battleId: w.snapshot().battle.id });
    w = GameWorld.restore(maps, w.snapshot());
    const witness = 'story.r01.townsperson';
    assert.match(conversationTopics(witness, w.snapshot())[0].text, /已经停机.*猎人公会领赏.*1000G/);
    const legacy = { ...w.snapshot(), rewards: {} };
    assert.match(journeyRecord(legacy), /已击败.*猎人公会领赏/);
    travel(w, p => portalAt(field, p) === entrance);
    commit(w);
    commands(w,{type:'ChangeTravelMode',mode:'walk'});
    travel(w,p=>portalAt(town,p)?.targetMapId===office.id);
    commit(w);
    travel(w, reach(guild));
    const before = state(w, 'inventory').money;
    assert.match(interact(w, guild), /通缉单在墙上/);
    assert.match(interact(w, guild, 'reward'), /已确认停机/);
    assert.equal(state(w, 'inventory').money, before);
    assert.match(interact(w, guild, 'report'), /支付赏金 1000G/);
    assert.match(interact(w, guild, 'report'), /已经结清/);
    assert.equal(state(w, 'inventory').money, before + RIVETJAW_PAYOUT);
    assert.equal(w.snapshot().rewards[RIVETJAW_BOUNTY], 'claimed');
    assert.equal(conversationTopics(guild.id, w.snapshot(), town.id)[0].label, '问回收场近况');
});
