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
    r.travel(30,35); assert.ok(r.snapshot().flags.R01_FATHER_NEWS); r.travel(65,51); r.commit();
    const home = maps.r01_town_room_father;
    const door = maps.r01_town.portals.find(p => p.targetMapId === home.id);
    r.travel(door.x,door.y); r.commit(); assert.equal(r.snapshot().map.mapId,home.id);
    const father = home.objects.find(o => o.id === 'facility.r01.father');
    r.travelUntil(p => Math.abs(p.x-father.x)<=1 && Math.abs(p.y-father.y)<=1);
    r.interact(father.id); assert.equal(r.snapshot().flags.R01_HOME,undefined);
    const vehicle=r.part('vehicle'); r.mode('walk'); r.interact(father.id);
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
