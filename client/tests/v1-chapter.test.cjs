const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../tools/export-v1-content.cjs');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { findRoute } = require('../.logic-build/application/Navigation');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { chapterObjective } = require('../.logic-build/simulation/systems/ChapterSystem');
const content = build(), maps = content.maps;

function chapterRun(world = new GameWorld(maps, 0x524f31)) {
    const snapshot = () => world.snapshot();
    const part = key => snapshot().ecs.entities.find(e => e.components[key]).components[key];
    const hero = () => snapshot().ecs.entities.find(e => e.components.driver).components.position;
    const send = command => {
        const result = world.dispatch(snapshot().commandSequence + 1, command);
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
    const travel = (x,y) => {
        const map = maps[snapshot().map.mapId], exit = portalAt(map,{x,y});
        const route = findRoute(map, hero(), p => exit ? portalAt(map,p) === exit : p.x === x && p.y === y, part('driver').mode);
        for (const direction of route) {
            const result = send({ type:'Move', direction });
            assert.ok(result.events.some(e => e.type === 'Moved'), JSON.stringify(result.events));
            if (snapshot().battle?.source === 'random') battle();
        }
    };
    const interact = objectId => send({ type:'Interact',objectId });
    const mode = mode => send({type:'ChangeTravelMode',mode});
    const commit = () => send({type:'CommitTransition', transitionId:snapshot().pending.id});
    const reload = () => {
        const stable = snapshot(); world = GameWorld.restore(maps, stable); assert.deepEqual(snapshot(), stable);
    };
    return { snapshot, part, hero, send, battle, travel, interact, mode, commit, reload };
}
function reachFactory(run) {
    const {snapshot,part,travel,interact,mode,reload,commit} = run;
    assert.equal(snapshot().map.mapId, 'r01_lab');
    assert.equal(part('driver').mode,'walk'); assert.deepEqual(part('inventory').items,[]);
    assert.match(chapterObjective(snapshot()),/工具包/);
    travel(7,6); interact('chapter.r01.toolbag'); interact('chapter.r01.toolbag');
    assert.equal(part('inventory').items.filter(item=>item.templateId==='item.family_toolbag').length,1);
    travel(14,6); assert.ok(snapshot().flags.R01_ALARM); reload();
    travel(21,6); interact('chapter.r01.bulkhead');
    travel(26,6); travel(28,6); assert.ok(snapshot().flags.R01_FALL);
    assert.equal(run.hero().x,23); assert.equal(run.hero().y,16);
    travel(25,14); interact('chapter.r01.power');
    travel(30,16); interact('chapter.r01.tank_terminal'); mode('drive');
    assert.equal(part('vehicle').sp,20); assert.equal(part('vehicle').secondaryGun,null);
    reload(); travel(35,15); commit(); assert.equal(snapshot().map.mapId,'r01_factory');
}
test('chapter can be completed from the laboratory, including mandatory dismount, optional equipment, and return visits',()=>{
    const r=chapterRun(); reachFactory(r);
    r.travel(12,13); assert.equal(r.snapshot().battle.sourceObjectId,'event.r01.h07'); r.battle();
    assert.ok(r.snapshot().flags.R01_H07_BATTLE); assert.ok(r.snapshot().flags.R01_EVIDENCE);
    const recovered=()=>r.part('inventory').items.filter(i=>i.templateId==='item.r01.20mm').length;
    assert.equal(recovered(),1); r.interact('event.r01.h07'); assert.equal(recovered(),1); r.reload();
    const sp=r.part('vehicle').sp;
    r.send({type:'Equipment',action:'install20mm'}); assert.equal(r.part('vehicle').sp,sp);
    assert.equal(passable(maps.r01_factory,{x:20,y:6},'drive'),false);
    r.travel(20,9); r.mode('walk'); r.travel(20,4); r.interact('chapter.r01.factory_switch');
    assert.ok(r.snapshot().flags.R01_FACTORY_OPEN); r.travel(20,9); r.mode('drive'); r.travel(34,13); r.commit();
    assert.equal(r.snapshot().map.mapId,'r01_world'); assert.ok(r.snapshot().flags.R01_SURFACE);
    r.travel(30,35); assert.ok(r.snapshot().flags.R01_FATHER_NEWS); r.travel(65,51); r.commit();
    r.travel(9,20); r.interact('facility.r01.father'); assert.equal(r.snapshot().flags.R01_HOME,undefined);
    const vehicle=r.part('vehicle'); r.mode('walk'); r.travel(9,20); r.interact('facility.r01.father');
    assert.ok(r.snapshot().flags.R01_HOME); assert.equal(r.part('actor').hp,r.part('actor').maxHp);
    assert.deepEqual(r.part('vehicle'),vehicle); r.reload(); assert.match(chapterObjective(r.snapshot()),/公会/);
    r.mode('drive'); r.travel(20,27); r.commit(); r.travel(30,32); r.commit();
    assert.equal(r.snapshot().map.mapId,'r01_factory');
    assert.deepEqual(r.hero(),{...maps.r01_factory.spawns.from_surface,mapId:'r01_factory'});
    r.travel(27,9); r.mode('walk'); r.travel(28,5); r.interact('chapter.r01.notebook'); r.interact('chapter.r01.notebook');
    assert.equal(r.part('inventory').items.filter(i=>i.templateId==='item.personal_notebook').length,1); r.reload();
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
test('foot-only escape cannot skip the bag, prematurely activate the tank, or retain movement into a locked gate',()=>{
    const r=chapterRun(); r.travel(9,5);
    const before=r.snapshot().map.movedDistance;
    const result=r.send({type:'Move',direction:'east'});
    assert.equal(r.snapshot().map.movedDistance,before); assert.match(result.events[0].data.text,/工具包/);
    assert.ok(!r.snapshot().flags.R01_FIRST_TANK);
    const locked=new GameWorld(maps);
    const attempt=locked.dispatch(1,{type:'ChangeTravelMode',mode:'drive'});
    assert.equal(attempt.ok,false); assert.equal(locked.snapshot().commandSequence,0);
});

test('the unvisited hangar stays hidden in both the exploration map and overview until the fall',()=>{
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
