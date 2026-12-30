const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../tools/export-v1-content.cjs');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { findRoute } = require('../.logic-build/application/Navigation');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { chapterObjective } = require('../.logic-build/simulation/systems/ChapterSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { fieldMarkers } = loadPresentation('presentation/shared/FieldGuide.ts');
const { fieldTile } = loadPresentation('presentation/shared/FieldProjection.ts');
const { hasRegionalSurvey } = loadPresentation('presentation/shared/RegionSurvey.ts');
const content = build(), maps = content.maps;

function chapterRun(world = new GameWorld(maps, 0x524f31)) {
    const snapshot = () => world.snapshot();
    const part = key => snapshot().ecs.entities.find(e => e.components[key]).components[key];
    const hero = () => snapshot().ecs.entities.find(e => e.components.driver).components.position;
    const dispatch = command => world.dispatch(snapshot().commandSequence + 1, command);
    const send = command => {
        const result = dispatch(command);
        assert.equal(result.ok, true, JSON.stringify(command) + ': ' + result.error);
        return result;
    };
    const battle = () => {
        for (let turn = 0; turn < 80 && snapshot().battle.phase === 'command'; turn++) {
            const target = snapshot().ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0);
            const tank = part('vehicle');
            const weapon = tank.secondaryGun && (!tank.ammo || snapshot().battle.source === 'random') ? 'secondary' : 'main';
            send({ type: 'BattleAction', battleId: snapshot().battle.id, action: { type: 'Attack', weapon, targetId: target.components.battleUnit.unitId } });
        }
        assert.equal(snapshot().battle.outcome, 'victory');
        send({ type: 'FinishBattle', battleId: snapshot().battle.id });
    };
    const travelUntil = goal => {
        const map = maps[snapshot().map.mapId];
        const route = findRoute(map, hero(), goal, part('driver').mode, snapshot().flags);
        for (const direction of route) {
            const result = send({ type:'Move', direction });
            assert.ok(result.events.some(e => e.type === 'Moved'), JSON.stringify(result.events));
            if (snapshot().battle?.source === 'random') battle();
        }
    };
    const travel = (x,y) => {
        const map = maps[snapshot().map.mapId], exit = portalAt(map,{x,y});
        travelUntil(p => exit ? portalAt(map,p) === exit : p.x === x && p.y === y);
    };
    const interact = objectId => send({ type:'Interact',objectId });
    const mode = mode => send({type:'ChangeTravelMode',mode});
    const commit = () => send({type:'CommitTransition', transitionId:snapshot().pending.id});
    const reload = () => {
        const stable = snapshot(); world = GameWorld.restore(maps, stable); assert.deepEqual(snapshot(), stable);
    };
    const nearby = () => world.nearbyObjects();
    return { snapshot, nearby, part, hero, dispatch, send, battle, travel, travelUntil, interact, mode, commit, reload };
}
function assertPickupVisibility(run, objectId, visible) {
    const snapshot = run.snapshot();
    const { mapId } = snapshot.map;
    const map = maps[mapId], view = content.views[mapId];
    const { x, y } = map.objects.find(o => o.id === objectId);
    const decor = view.layers.find(layer => layer.name === 'Decor');
    assert.equal(Boolean(fieldTile(view, decor, map, snapshot.flags, x, y)), visible, 'pickup art');
    assert.equal(run.nearby().some(o => o.id === objectId), visible, 'investigation target');
    assert.equal(fieldMarkers(map, snapshot).some(o => o.id === objectId), visible, 'overview marker');
}
function reachFactory(run) {
    const {snapshot,part,travel,interact,mode,reload,commit} = run;
    assert.equal(snapshot().map.mapId, 'r01_lab');
    assert.equal(part('driver').mode,'walk'); assert.deepEqual(part('inventory').items,[]);
    assert.match(chapterObjective(snapshot()),/工具包/);
    travel(7,6); interact('chapter.r01.toolbag');
    assert.equal(part('inventory').items.filter(item=>item.templateId==='item.family_toolbag').length,1);
    travel(14,6); assert.ok(snapshot().flags.R01_ALARM); reload();
    assert.deepEqual(maps.r01_lab.gates.map(gate => gate.requiresFlag), ['R01_BULKHEAD']);
    travel(23,6);
    const blocked = run.send({type:'Move',direction:'east'});
    assert.ok(blocked.events.some(event => event.type === 'Blocked' && /电缆/.test(event.data.text)));
    travel(21,6); interact('chapter.r01.hazard');
    assert.equal(snapshot().flags.R01_BULKHEAD, true);
    assert.ok(!interact('chapter.r01.hazard').events.some(event => event.type === 'LiftTravel'));
    travel(27,6);
    const hpBeforeLift = part('actor').hp;
    const lift = run.send({type:'Move',direction:'east'}).events.find(event => event.type === 'LiftTravel');
    assert.equal(lift?.data.direction, 'up');
    assert.deepEqual([lift?.data.fromX, lift?.data.fromY], [28,6]);
    assert.deepEqual([lift?.data.entryX, lift?.data.entryY], [29,7]);
    assert.deepEqual([lift?.data.exitX, lift?.data.exitY], [22,16]);
    assert.ok(snapshot().flags.R01_FALL);
    assert.deepEqual(run.hero(),{...maps.r01_lab.spawns.landing,mapId:'r01_lab'});
    assert.equal(part('actor').hp,hpBeforeLift);
    travel(25,14); interact('chapter.r01.power');
    travel(30,16); interact('chapter.r01.tank_terminal');
    const parked = maps.r01_lab.spawns.tank;
    travel(parked.x, parked.y + 1); mode('drive');
    assert.equal(part('vehicle').sp,20); assert.equal(part('vehicle').secondaryGun,null);
    reload(); travel(35,15); commit(); assert.equal(snapshot().map.mapId,'r01_factory');
}
test('chapter can be completed from the laboratory, including mandatory dismount, optional equipment, and return visits',()=>{
    const r=chapterRun(); reachFactory(r);
    assert.equal(hasRegionalSurvey(r.snapshot()),false);
    r.travel(12,13); assert.equal(r.snapshot().battle.sourceObjectId,'event.r01.h07'); r.battle();
    assert.ok(r.snapshot().flags.R01_H07_BATTLE); assert.ok(r.snapshot().flags.R01_EVIDENCE);
    assert.ok(r.part('inventory').items.some(item=>item.templateId==='item.r01.route_recorder'));
    assert.equal(hasRegionalSurvey(r.snapshot()),true);
    const recovered=()=>r.part('inventory').items.filter(i=>i.templateId==='item.r01.20mm').length;
    assert.equal(recovered(),1); r.interact('event.r01.h07'); assert.equal(recovered(),1); r.reload();
    const sp=r.part('vehicle').sp;
    r.send({type:'Equipment',action:'install20mm'}); assert.equal(r.part('vehicle').sp,sp);
    assert.equal(passable(maps.r01_factory,{x:20,y:6},'drive'),false);
    r.travel(20,9); r.mode('walk'); r.travel(20,4); r.interact('chapter.r01.factory_switch');
    assert.ok(r.snapshot().flags.R01_FACTORY_OPEN); r.travel(20,9); r.mode('drive'); r.travel(34,13); r.commit();
    assert.equal(r.snapshot().map.mapId,'r01_world'); assert.ok(r.snapshot().flags.R01_SURFACE);
    r.travel(30,35); assert.ok(r.snapshot().flags.R01_FATHER_NEWS); const townGate=maps.r01_world.portals.find(p=>p.targetMapId==='r01_town').trigger;
    r.travel(townGate.x,townGate.y); r.commit();
    const home = maps.r01_town_room_father;
    const door = maps.r01_town.portals.find(p => p.targetMapId === home.id);
    r.travel(door.x,door.y); r.commit(); assert.equal(r.snapshot().map.mapId,home.id);
    const father = home.objects.find(o => o.id === 'facility.r01.father');
    r.travelUntil(p => Math.abs(p.x-father.x)<=1 && Math.abs(p.y-father.y)<=1);
    r.interact(father.id); assert.equal(r.snapshot().flags.R01_HOME,undefined);
    const vehicle=r.part('vehicle'); r.mode('walk');
    const reunion=r.interact(father.id).events.find(event=>event.type==='Rested').presentation.lines;
    const talk=reunion.map(line=>line.text).join('\n');
    assert.match(talk,/爸，我回来了。[\s\S]*副炮架[\s\S]*归途篇完成/);
    assert.equal(r.snapshot().flags.R01_FATHER_GUN_CHECK,true);
    assert.ok(r.snapshot().flags.R01_HOME); assert.equal(r.part('actor').hp,r.part('actor').maxHp);
    assert.deepEqual(r.part('vehicle'),vehicle); r.reload(); assert.match(chapterObjective(r.snapshot()),/公会/);
    const exit = home.portals[0];
    r.mode('drive'); r.travel(exit.x,exit.y); r.commit();
    r.travel(20,27); r.commit(); r.travel(30,32); r.commit();
    assert.equal(r.snapshot().map.mapId,'r01_factory');
    assert.deepEqual(r.hero(),{...maps.r01_factory.spawns.from_surface,mapId:'r01_factory'});
    r.travel(27,9); r.mode('walk'); r.travel(28,5);
    const notebook = 'chapter.r01.notebook';
    assertPickupVisibility(r, notebook, true);
    r.interact(notebook);
    assertPickupVisibility(r, notebook, false);
    assert.equal(r.dispatch({type:'Interact', objectId:notebook}).ok,false);
    const factory = maps.r01_factory, view = content.views.r01_factory;
    const desk = view.layers.find(layer => layer.name === 'Structures');
    assert.ok(fieldTile(view, desk, factory, r.snapshot().flags, 28, 4), 'the desk survives collection');
    assert.equal(r.part('inventory').items.filter(i=>i.templateId==='item.personal_notebook').length,1); r.reload();
});

test('the toolbag grant resolves the world pickup and survives a reload without duplicating supplies', () => {
    const r = chapterRun(), objectId = 'chapter.r01.toolbag';
    r.travel(7,7);
    assertPickupVisibility(r, objectId, true);
    const first = r.interact(objectId);
    assert.equal(first.events[0].presentation.objectId, objectId);
    const collected = r.snapshot();
    assert.equal(collected.flags.R01_TOOLBAG, true);
    assert.deepEqual(collected.mapChanges.r01_lab.resolvedIds, [objectId]);
    assert.deepEqual(r.part('inventory').items.map(item => item.templateId),
        ['item.family_toolbag', 'item.parts_list', 'item.heal', 'item.heal']);
    assertPickupVisibility(r, objectId, false);
    assert.equal(r.dispatch({ type:'Interact', objectId }).ok, false);
    assert.deepEqual(r.snapshot(), collected);
    r.reload();
    assertPickupVisibility(r, objectId, false);

    const previous = structuredClone(collected);
    delete previous.mapChanges.r01_lab;
    const restored = GameWorld.restore(maps, previous);
    assert.deepEqual(restored.snapshot(), collected);
    assert.equal(restored.dispatch(collected.commandSequence + 1, { type:'Interact', objectId }).ok, false);
});
test('first-battle defeat restores crew, inventory, ammunition and damage at its own checkpoint',()=>{
    const r=chapterRun(); reachFactory(r);
    const actor=r.part('actor'),vehicle=r.part('vehicle'),inventory=r.part('inventory');
    r.travel(12,13);
    for(let i=0;i<150&&r.snapshot().battle.phase==='command';i++) r.send({type:'BattleAction',battleId:r.snapshot().battle.id,action:{type:'Defend'}});
    assert.equal(r.snapshot().battle.outcome,'defeat'); r.send({type:'FinishBattle',battleId:r.snapshot().battle.id});
    assert.deepEqual(r.part('actor'),actor); assert.deepEqual(r.part('vehicle'),vehicle); assert.deepEqual(r.part('inventory'),inventory);
    assert.equal(r.hero().x,maps.r01_factory.spawns.from_lab.x); assert.equal(r.snapshot().flags.R01_H07_BATTLE,undefined);
    r.reload(); r.travel(12,13); r.battle(); assert.ok(r.snapshot().flags.R01_H07_BATTLE);
});
test('the open corridors lead to one gate, and the cable cannot be repaired before collecting the tools',()=>{
    const r=chapterRun(); r.travel(21,6);
    assert.equal(r.snapshot().flags.R01_TOOLBAG,undefined);
    assert.equal(r.snapshot().flags.R01_ALARM,undefined);
    r.interact('chapter.r01.hazard');
    assert.equal(r.snapshot().flags.R01_BULKHEAD,undefined);
    r.travel(23,6);
    const before=r.snapshot().map.movedDistance;
    const result=r.send({type:'Move',direction:'east'});
    assert.equal(r.snapshot().map.movedDistance,before); assert.match(result.events[0].data.text,/电缆/);
    assert.ok(!r.snapshot().flags.R01_FIRST_TANK);
    const locked=new GameWorld(maps);
    const attempt=locked.dispatch(1,{type:'ChangeTravelMode',mode:'drive'});
    assert.equal(attempt.ok,false); assert.equal(locked.snapshot().commandSequence,0);
});

test('the unvisited upper hangar stays hidden in both the exploration map and overview until the lift ride',()=>{
    const { loadPresentation }=require('./helpers/presentation-loader.cjs');
    const { fieldConcealed,fieldMarkers }=loadPresentation('presentation/shared/FieldGuide.ts');
    const r=chapterRun(), lab=maps.r01_lab;
    const hangarObjects=lab.objects.filter(o=>o.y>=12), flags=r.snapshot().flags;
    assert.ok(hangarObjects.length>=3);
    for(const o of hangarObjects) assert.equal(fieldConcealed(lab,flags,o.x,o.y),true);
    assert.equal(fieldConcealed(lab,flags,lab.spawns.tank.x,lab.spawns.tank.y),true);
    assert.ok(!fieldMarkers(lab,r.snapshot()).some(m=>hangarObjects.some(o=>o.label===m.name)));
    const opened={...r.snapshot(),flags:{...flags,R01_FALL:true}};
    for(const o of hangarObjects) assert.equal(fieldConcealed(lab,opened.flags,o.x,o.y),false);
    assert.ok(fieldMarkers(lab,opened).some(m=>m.name==='备用供电'));
    assert.ok(!fieldConcealed(maps.r01_factory,flags,12,13));
});
test('legacy surface saves retain their original vehicle and can return by the surface ramp to earn the H-07 reward',()=>{
    const {r01_lab,...legacyMaps}=maps;
    const old=new GameWorld(legacyMaps,123).snapshot();
    const r=chapterRun(GameWorld.restore(maps,old));
    assert.equal(r.snapshot().map.mapId,'r01_world');
    assert.deepEqual(r.part('vehicle'),old.ecs.entities.find(e=>e.components.vehicle).components.vehicle);
    r.travel(30,32); r.commit(); assert.equal(r.snapshot().map.mapId,'r01_factory');
    r.travel(16,13); r.interact('event.r01.h07'); r.battle();r.reload();
    assert.ok(r.snapshot().flags.R01_H07_BATTLE);
    assert.equal(r.part('inventory').items.filter(i=>i.templateId==='item.r01.20mm').length,1);
});

for (const priorVersion of maps.r01_world.previousContentVersions) {
    test(`town saves from ${priorVersion} recover displaced walking, driving and parked positions`, () => {
        for (const id of ['r01_town', 'r01_pine', 'r01_dune']) {
            const map = maps[id], previous = {...map, ...map.previousLayouts[priorVersion]};
            function replaced(mode) {
                for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
                    const p = {x,y,mapId:id,facing:'north',offsetY:0.25};
                    if (passable(previous,p,mode) && !portalAt(previous,p) && !passable(map,p,mode)) return p;
                }
                assert.fail('Missing replaced '+mode+' cell in '+id);
            }
            const oldFoot = replaced('walk'), oldTank = replaced('drive');
            const saved = structuredClone(new GameWorld(maps).snapshot());
            const hero = saved.ecs.entities.find(e => e.components.driver).components;
            const tank = saved.ecs.entities.find(e => e.components.vehicle).components;
            const inventory = saved.ecs.entities.find(e => e.components.inventory).components.inventory;
            saved.contentVersion = priorVersion;
            saved.map.mapId = id;
            saved.flags.R01_HOME = true;
            saved.rewards['bounty.r01.rivetjaw'] = 'claimed';
            inventory.money = 300;
            hero.position = oldFoot;
            tank.position = oldTank;
            saved.returnPoints[id] = oldTank;
            function assertRestored(mode) {
                const restored = GameWorld.restore(maps,saved).snapshot();
                const p = restored.ecs.entities.find(e => e.components.driver).components.position;
                const parked = restored.ecs.entities.find(e => e.components.vehicle).components.position;
                for (const [point, travel] of [[p,mode],[parked,'drive'],[restored.returnPoints[id],'drive']]) {
                    assert.equal(point.mapId,id);
                    assert.ok(passable(map,point,travel) && !portalAt(map,point));
                    assert.equal(point.offsetY,undefined);
                }
                if (mode === 'drive') assert.deepEqual(p,parked);
                assert.equal(restored.contentVersion,maps.r01_world.contentVersion);
                assert.deepEqual(restored.flags,saved.flags);
                assert.deepEqual(restored.rewards,saved.rewards);
                assert.equal(restored.ecs.entities.find(e => e.components.inventory).components.inventory.money,300);
                assert.deepEqual(GameWorld.restore(maps,restored).snapshot(),restored);
            }
            assertRestored('walk');
            hero.position = oldTank;
            hero.driver.mode = 'drive';
            assertRestored('drive');
            assert.throws(() => GameWorld.restore(maps,{...saved,contentVersion:maps.r01_world.contentVersion}),/Invalid saved map position/);
        }
    });
}

test('previous town saves keep legal coordinates and reject invalid old positions', () => {
    const map = maps.r01_town;
    const data = structuredClone(new GameWorld(maps).snapshot());
    const hero = data.ecs.entities.find(e => e.components.driver).components;
    data.map.mapId = map.id;
    for (const priorVersion of maps.r01_world.previousContentVersions) {
        data.contentVersion = priorVersion;
        hero.position = {...map.spawns.south_gate,mapId:map.id,offsetX:0.25};
        const restored = GameWorld.restore(maps,data).snapshot();
        assert.deepEqual(restored.ecs.entities.find(e => e.components.driver).components.position,hero.position);
        hero.position = {...hero.position,x:-1};
        assert.throws(() => GameWorld.restore(maps,data),/Invalid saved map position/);
    }
});

test('the route recorder takes a new lab crew through the foot passage, back to the parked tank and home to father',()=>{
    const {homecomingWaypoint}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {surveyRoute,paintRegionSurvey}=loadPresentation('presentation/shared/RegionSurvey.ts');
    const r=chapterRun();
    const leg=()=>{
        const s=r.snapshot(),map=maps[s.map.mapId],id=homecomingWaypoint(maps,s);
        const marker=fieldMarkers(map,s).find(m=>m.id===id);
        assert.ok(marker,map.id+' lacks home marker '+id);
        const path=surveyRoute(map,s,marker);
        assert.ok(path,'cannot reach '+id);
        assert.deepEqual(r.snapshot(),s);
        return {id,...path};
    };
    const follow=(route,last=route.points.length-1)=>{
        for(let i=1;i<=last;i++) {
            const {x,y}=r.hero(),to=route.points[i];
            assert.equal(Math.abs(to.x-x)+Math.abs(to.y-y),1);
            const direction=to.x<x?'west':to.x>x?'east':to.y<y?'north':'south';
            r.send({type:'Move',direction});
            if(r.snapshot().battle) r.battle();
            assert.deepEqual([r.hero().x,r.hero().y],[to.x,to.y],route.id+' step '+i);
            if(i<last) assert.equal(r.snapshot().pending,null);
        }
        if(last===route.points.length-1 && route.facing) r.send({type:'Face',direction:route.facing});
    };
    reachFactory(r);
    assert.equal(homecomingWaypoint(maps,r.snapshot()),undefined);
    r.travel(12,13);r.battle();
    r.send({type:'Equipment',action:'install20mm'});
    const toSwitch=leg();
    assert.equal(toSwitch.id,'chapter.r01.factory_switch');
    assert.ok(toSwitch.dismountAt>0);
    assert.deepEqual(toSwitch.points[toSwitch.dismountAt],{x:20,y:9});
    assert.match(toSwitch.text,/驾车12格.*步行5格/);
    const colors=new Set();
    paintRegionSurvey({terrain:[],markers:[]},{x:0,y:0,width:38,height:22},undefined,
        (color)=>colors.add(color),{width:650,height:340},undefined,toSwitch);
    assert.ok(colors.has('#ffe560') && colors.has('#84faff'));
    follow(toSwitch,toSwitch.dismountAt);
    assert.equal(leg().dismountAt,0);
    assert.match(leg().text,/按 V 下车/);
    r.mode('walk');
    const walking=leg();
    assert.equal(walking.dismountAt,undefined);
    assert.deepEqual(walking.points,toSwitch.points.slice(toSwitch.dismountAt));
    follow(walking);
    assert.match(chapterObjective(r.snapshot()),/手摇开关/);
    assert.doesNotMatch(chapterObjective(r.snapshot()),/停车|下车/);
    r.interact(walking.id);
    assert.match(chapterObjective(r.snapshot()),/找车/);
    r.travel(27,4);r.reload();
    const parking=leg();
    assert.equal(parking.id,r.part('driver').vehicleId);
    assert.match(parking.arrival,/上车/);
    follow(parking);r.mode('drive');
    assert.doesNotMatch(chapterObjective(r.snapshot()),/回到战车|找车/);
    const ramp=leg();assert.equal(ramp.id,'portal.r01.surface');
    follow(ramp);r.commit();
    const road=leg();assert.equal(road.id,'story.r01.townsperson');
    assert.match(road.arrival,/回收工/);
    follow(road);assert.ok(r.snapshot().flags.R01_FATHER_NEWS);
    const world=maps.r01_world;
    const onRoad=p=>world.encounterRoads.cells[(p.y-world.originY)*world.width+p.x-world.originX]==='2';
    const toTown=leg();
    assert.match(toTown.text,/沿路驾车/);
    assert.ok(toTown.points.slice(0,-1).every(onRoad),'stay on the main road through the bridge until the gate');
    const offRoad=structuredClone(r.snapshot());
    for (const e of offRoad.ecs.entities) if (e.components.driver || e.components.vehicle)
        Object.assign(e.components.position,{x:31,y:43});
    const town=fieldMarkers(world,offRoad).find(m=>m.id===homecomingWaypoint(maps,offRoad));
    const reroute=surveyRoute(world,offRoad,town);
    assert.ok(!onRoad(reroute.points[0]));
    assert.ok(reroute.points.slice(3,-1).every(onRoad),'an off-road vehicle can rejoin the road');
    for(const destination of ['r01_town','r01_town_room_father']){
        follow(leg());r.commit();
        assert.equal(r.snapshot().map.mapId,destination);
    }
    const dad=leg();assert.equal(dad.id,'facility.r01.father');
    assert.match(dad.arrival,/下车后.*交谈/);
    follow(dad);r.mode('walk');
    assert.doesNotMatch(chapterObjective(r.snapshot()),/下车/);
    assert.doesNotMatch(leg().arrival,/下车/);
    r.interact(dad.id);
    assert.ok(r.snapshot().flags.R01_HOME);
    assert.equal(homecomingWaypoint(maps,r.snapshot()),undefined);
});

test('a player who parks across the transfer gate can walk back before and after H-07, including a legacy save',()=>{
    const {parkingWaypoint,homecomingWaypoint}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {surveyRoute}=loadPresentation('presentation/shared/RegionSurvey.ts');
    for (const boss of [false,true]) {
        const r=chapterRun();reachFactory(r);
        if (boss) {r.travel(12,13);r.battle();}
        const parked=r.hero();r.mode('walk');
        r.travel(3,13);r.commit();
        assert.equal(r.snapshot().map.mapId,'r01_lab');
        assert.ok(r.snapshot().flags.R01_TRANSFER_OPEN);
        assert.equal(parkingWaypoint(maps,r.snapshot()).id,'chapter.r01.transfer_sign');
        r.travel(30,17);
        const terminal=r.interact('chapter.r01.tank_terminal').events.find(e=>e.data.id==='chapter.r01.tank_terminal');
        assert.match(terminal.data.text,/步行也能回装配层/);
        assert.doesNotMatch(terminal.data.text,/仅供战车/);
        if (boss) {
            r.travel(24,16);r.interact('chapter.r01.lift_return');
            const lower=r.snapshot(),lift=homecomingWaypoint(maps,lower);
            assert.equal(lift,'chapter.r01.collapse');
            const pin=fieldMarkers(maps.r01_lab,lower).find(m=>m.id===lift);
            const route=surveyRoute(maps.r01_lab,lower,pin);
            assert.match(route.text,/乘梯上楼/);
            r.interact(lift);
        } else {
            assert.match(chapterObjective(r.snapshot()),/回装配层找车/);
        }
        const old=structuredClone(r.snapshot());delete old.flags.R01_TRANSFER_OPEN;
        assert.ok(old.returnPoints.r01_lab);
        const recovered=chapterRun(GameWorld.restore(maps,old));
        assert.ok(recovered.snapshot().flags.R01_TRANSFER_OPEN);
        assert.equal(old.flags.R01_TRANSFER_OPEN,undefined);
        for(const run of [r,recovered]){
            run.travel(35,15);run.commit();
            assert.equal(run.snapshot().map.mapId,'r01_factory');
            assert.equal(run.part('driver').mode,'walk');
            assert.ok(!run.snapshot().flags.R01_SURFACE && !run.snapshot().flags.R01_FACTORY_OPEN);
            run.travel(parked.x,parked.y);run.mode('drive');
            assert.deepEqual([run.hero().x,run.hero().y],[parked.x,parked.y]);
            assert.equal(!!run.snapshot().flags.R01_H07_BATTLE,boss);
        }
    }
});

test('the ramp opens with either inventory full and the entire switch bundle can be reclaimed once',()=>{
    const {inventoryBinCapacity}=require('../.logic-build/simulation/InventoryOwnership');
    const id='chapter.r01.factory_switch', start=chapterRun();
    reachFactory(start);start.travel(12,13);start.battle();
    start.travel(20,9);start.mode('walk');start.travel(20,4);
    const operate=run=>run.interact(id).events.find(event=>event.data.id===id).data;
    const stock=run=>run.part('inventory').items.filter(item=>item.instanceId.startsWith(id+'.')).map(item=>item.templateId);
    for (const [templateId,bin] of [['item.repair','车载道具'],['item.heal','人物道具']]) {
        const save=structuredClone(start.snapshot());
        const bag=save.ecs.entities.find(e=>e.components.inventory).components.inventory;
        bag.items=bag.items.filter(item=>item.templateId!==templateId);
        for(let i=0;i<inventoryBinCapacity;i++)bag.items.push({templateId,instanceId:'full.'+i});
        save.ecs.entities.find(e=>e.components.vehicle).components.vehicle.wear=18;
        const run=chapterRun(GameWorld.restore(maps,save));
        const original=run.part('inventory');
        const first=operate(run);
        assert.equal(first.operated,true);assert.equal(first.received,false);
        assert.ok(first.text.includes(bin+'已满'));
        assert.match(first.text,/磨损已修复/);
        assert.equal(run.part('vehicle').wear,0);
        assert.equal(run.snapshot().flags.R01_FACTORY_OPEN,true);
        assert.equal(run.snapshot().flags.R01_FACTORY_SUPPLIES_WAITING,true);
        assert.deepEqual(run.part('inventory'),original);
        run.reload();
        const again=operate(run);assert.equal(again.operated,false);assert.equal(again.received,false);
        assert.deepEqual(run.part('inventory'),original);
        const leave=chapterRun(GameWorld.restore(maps,run.snapshot()));
        leave.travel(20,9);leave.mode('drive');leave.travel(34,13);leave.commit();
        assert.equal(leave.snapshot().map.mapId,'r01_world');
        assert.equal(leave.snapshot().flags.R01_FACTORY_SUPPLIES_WAITING,true);
        if(templateId==='item.repair')run.travel(20,8);
        run.send({type:'Party',action:'discardItem',instanceId:'full.0'});
        if(templateId==='item.repair')run.travel(20,4);
        const pickup=operate(run);
        assert.equal(pickup.operated,false);assert.equal(pickup.received,true);
        assert.match(pickup.text,/得到PAG40、参丸/);
        assert.deepEqual(stock(run),['item.repair','item.heal']);
        assert.equal(run.snapshot().flags.R01_FACTORY_SUPPLIES_WAITING,undefined);
        run.reload();assert.ok(!operate(run).received);assert.deepEqual(stock(run),['item.repair','item.heal']);
    }
    const old=structuredClone(start.snapshot());old.flags.R01_FACTORY_OPEN=true;
    const restored=chapterRun(GameWorld.restore(maps,old));
    assert.ok(!operate(restored).received);assert.deepEqual(stock(restored),[]);
});
