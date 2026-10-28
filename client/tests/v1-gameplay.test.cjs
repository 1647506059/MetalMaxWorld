const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { findRoute } = require('../.logic-build/application/Navigation');
const { passable } = require('../.logic-build/content/definitions/MapDefinition');
const { build } = require('../tools/export-v1-content.cjs');
const send = (w, c) => w.dispatch(w.snapshot().commandSequence + 1, c);
const component = (w, key, id='actor.protagonist') => w.snapshot().ecs.entities.find(e=>e.components.identity.persistentId===id).components[key];
const clone = v => JSON.parse(JSON.stringify(v));
function fixture({hp=80,sp=20,ammo=12,minSteps=2,chance=1,table='encounter.r01.wilderness',battleSeed=1}={}) {
    const map = {id:'r01_world',sceneKey:'World_R01',title:'test',width:12,height:12,tileSize:32,contentVersion:'v1.test',
        walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,
        spawns:{from_factory:{x:1,y:1,facing:'south'},from_town:{x:1,y:1,facing:'south'}},portals:[],objects:[],safeZones:[],
        encounterRules:{minSteps,chance,graceSteps:6},encounterZones:[{id:'zone',x:0,y:0,width:12,height:12,tableId:table,backgroundKey:'bg',enabled:true}]};
    const maps={r01_world:map};let world=new GameWorld(maps,123);
    const data=clone(world.snapshot()); data.ecs.entities[0].components.actor.hp=hp;data.ecs.entities[1].components.vehicle.sp=sp;
    data.ecs.entities[1].components.vehicle.ammo=ammo;data.random.battle=battleSeed;
    world=GameWorld.restore(maps,data); return {world,maps};
}
function enter(w) {send(w,{type:'Move',direction:'east'});send(w,{type:'Move',direction:'south'});assert.ok(w.snapshot().battle);}
function act(w, action) {return send(w,{type:'BattleAction',battleId:w.snapshot().battle.id,action});}
function win(w) {
    for(let i=0;i<60&&w.snapshot().battle.phase==='command';i++) {
        const s=w.snapshot(), target=s.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit;
        const actor=component(w,'actor'), tank=component(w,'vehicle','vehicle.first'), inv=component(w,'inventory','inventory.party');
        if(actor.hp<35&&inv.items.some(i=>i.templateId==='item.heal')) act(w,{type:'Item',itemId:'heal'});
        else act(w,{type:'Attack',targetId:target.unitId,weapon:tank.ammo>0?'main':'personal'});
    }
    assert.equal(w.snapshot().battle.outcome,'victory');
}
test('steps, collision, safe zones and grace are the only encounter clock; waiting does not draw RNG',()=>{
    const {world:w}=fixture({minSteps:3});const rng=w.snapshot().random;
    send(w,{type:'Wait'});send(w,{type:'Move',direction:'north'});send(w,{type:'Move',direction:'north'});
    assert.equal(w.snapshot().map.movedDistance,1);assert.deepEqual(w.snapshot().random,rng);
    send(w,{type:'Move',direction:'east'});assert.equal(w.snapshot().battle,null);
    send(w,{type:'Move',direction:'south'});assert.ok(w.snapshot().battle);
    const {maps}=fixture();maps.r01_world.safeZones=[{x:0,y:0,width:12,height:12}];const safe=new GameWorld(maps,123);
    for(let i=0;i<6;i++)send(safe,{type:'Move',direction:i%2?'north':'south'});
    assert.equal(safe.snapshot().battle,null);assert.equal(safe.snapshot().map.encounterDistance,0);
});
test('battle is ECS data; invalid/stale commands are atomic; exploration and unstable saves are locked',()=>{
    const {world:w,maps}=fixture({ammo:0});enter(w);
    assert.ok(w.snapshot().ecs.entities.some(e=>e.components.identity.kind==='enemy'));
    const before=w.snapshot();assert.equal(send(w,{type:'Move',direction:'east'}).ok,false);
    assert.equal(send(w,{type:'FinishBattle',battleId:before.battle.id}).ok,false);
    assert.equal(act(w,{type:'Attack',targetId:'missing',weapon:'personal'}).ok,false);
    const target=before.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit.unitId;
    assert.equal(act(w,{type:'Attack',targetId:target,weapon:'main'}).ok,false);
    assert.equal(send(w,{type:'BattleAction',battleId:'old',action:{type:'Defend'}}).ok,false);
    assert.deepEqual(w.snapshot(),before);assert.throws(()=>GameWorld.restore(maps,before),/stable/);
});
test('victory commits gold/experience/drops once, cleans combatants and returns to exact source position',()=>{
    const {world:w,maps}=fixture();enter(w);const position=component(w,'position');win(w);
    const settled=w.snapshot();assert.ok(component(w,'inventory','inventory.party').money>0);assert.ok(component(w,'actor').experience>0);
    assert.equal(act(w,{type:'Defend'}).ok,false);assert.deepEqual(w.snapshot(),settled);
    assert.equal(send(w,{type:'FinishBattle',battleId:settled.battle.id}).ok,true);
    assert.deepEqual(component(w,'position'),position);assert.equal(w.snapshot().battle,null);
    assert.equal(w.snapshot().ecs.entities.length,3);assert.equal(w.snapshot().ecs.entities.some(e=>e.components.battleUnit),false);
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    for(let i=0;i<6;i++)send(w,{type:'Move',direction:i%2?'north':'south'});
    assert.equal(w.snapshot().battle,null);assert.equal(w.snapshot().map.encounterDistance,0);
});
test('SP absorbs hits, consumables are owned by inventory, personal weapon works without cannon ammunition',()=>{
    const {world:w}=fixture({hp:30,sp:10,ammo:0,battleSeed:2000});enter(w);
    const before=component(w,'inventory','inventory.party').items.length;
    assert.equal(act(w,{type:'Item',itemId:'heal'}).ok,true);
    assert.equal(component(w,'inventory','inventory.party').items.length,before-1);
    assert.ok(component(w,'actor').hp>30);assert.ok(component(w,'vehicle','vehicle.first').sp<10);
    const target=w.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
    assert.equal(act(w,{type:'Attack',targetId:target,weapon:'personal'}).ok,true);
    assert.equal(component(w,'vehicle','vehicle.first').ammo,0);
});
test('flee gives no reward and preserves location; defeat recovers without resetting one-time progress',()=>{
    const {world:w}=fixture({battleSeed:1});enter(w);const p=component(w,'position');
    act(w,{type:'Flee'});assert.equal(w.snapshot().battle.outcome,'fled');assert.equal(component(w,'inventory','inventory.party').money,0);
    send(w,{type:'FinishBattle',battleId:w.snapshot().battle.id});assert.deepEqual(component(w,'position'),p);
    const {world:dead}=fixture({hp:1,sp:0});enter(dead);
    for(let i=0;i<10&&dead.snapshot().battle.phase==='command';i++)act(dead,{type:'Defend'});
    assert.equal(dead.snapshot().battle.outcome,'defeat');send(dead,{type:'FinishBattle',battleId:dead.snapshot().battle.id});
    assert.equal(component(dead,'actor').hp,80);assert.equal(component(dead,'vehicle','vehicle.first').sp,20);
    assert.equal(component(dead,'position').x,1);assert.equal(dead.snapshot().committedBattleIds.length,1);
});
test('visible enemy has priority, cannot escape and remains resolved across save/load',()=>{
    const {maps}=fixture({table:'encounter.r01.h07'});
    maps.r01_world.objects=[{id:'visible.test',kind:'visible-enemy',x:2,y:1,width:1,height:1,label:'ant',encounterTableId:'encounter.r01.wilderness'}];
    let w=new GameWorld(maps,123);send(w,{type:'Move',direction:'east'});assert.equal(w.snapshot().battle.source,'visible');
    act(w,{type:'Flee'});assert.equal(w.snapshot().battle.phase,'command');win(w);
    send(w,{type:'FinishBattle',battleId:w.snapshot().battle.id});w=GameWorld.restore(maps,w.snapshot());
    send(w,{type:'Interact',objectId:'visible.test'});assert.equal(w.snapshot().battle,null);
    assert.deepEqual(w.snapshot().mapChanges.r01_world.resolvedIds,['visible.test']);
});
test('same seed and gameplay command stream are deterministic through combat and rewards',()=>{
    const a=fixture().world,b=fixture().world;enter(a);enter(b);
    for(let i=0;i<20&&a.snapshot().battle.phase==='command';i++) {
        const t=a.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
        const cmd={type:'BattleAction',battleId:a.snapshot().battle.id,action:{type:'Attack',targetId:t,weapon:'main'}};
        assert.deepEqual(send(a,cmd),send(b,cmd));
    }
    assert.equal(a.snapshot().battle.outcome,'victory');assert.deepEqual(a.snapshot(),b.snapshot());
});
test('latest 90-chunk content supports 2x2 home route, town rest, return and real random encounters',()=>{
    const content=build(),w=new GameWorld(content.maps,123);let map=content.maps.r01_world;
    assert.equal(map.width*map.height,92160);assert.equal(passable(map,{x:-97,y:33},'drive'),false);
    const travel=goal=>{const current=content.maps[w.snapshot().map.mapId];for(const direction of findRoute(current,component(w,'position'),goal,component(w,'driver').mode))assert.equal(send(w,{type:'Move',direction}).ok,true);};
    travel(p=>p.x===65&&p.y===51);assert.equal(w.snapshot().battle,null);assert.ok(w.snapshot().pending);
    send(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id});
    const father=content.maps.r01_town.objects.find(o=>o.id==='facility.r01.father');
    travel(p=>p.x>=father.x-1&&p.x<=father.x+1&&p.y>=father.y-1&&p.y<=father.y+1);
    send(w,{type:'Interact',objectId:father.id});assert.equal(w.snapshot().flags.R01_HOME,true);assert.equal(component(w,'vehicle','vehicle.first').sp,100);
    travel(p=>p.x===20&&p.y===27);send(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id});
    assert.equal(w.snapshot().map.mapId,'r01_world');
    const route=findRoute(map,component(w,'position'),p=>p.x===70&&p.y===42,'drive');
    for(const direction of route){send(w,{type:'Move',direction});if(w.snapshot().battle)break;}
    for(let i=0;i<80&&!w.snapshot().battle;i++)send(w,{type:'Move',direction:i%2?'west':'east'});
    assert.ok(w.snapshot().battle,'Real current-map encounter should occur');
});
test('application publishes battle transitions without a separate logic scene or reward callback',async()=>{
    const {maps}=fixture();let mounts=0;
    const port={prepare:async()=>({instanceId:String(++mounts),activate:async()=>{},dispose(){}})};
    const app=new GameApplication(maps,port,123);await app.start();let events=[];app.subscribe((_,e)=>events.push(...e));
    app.send({type:'Move',direction:'east'});app.send({type:'Move',direction:'south'});
    assert.ok(app.snapshot.battle);assert.throws(()=>app.save(),/stable/);assert.equal(mounts,1);
    assert.ok(events.some(e=>e.type==='BattleStarted'));app.dispose();
});
test('boarding synchronizes facing for stable saves; falsy battle payloads cannot enter exploration saves',()=>{
    const {world:w,maps}=fixture({minSteps:100});
    send(w,{type:'ChangeTravelMode',mode:'walk'});send(w,{type:'Move',direction:'east'});send(w,{type:'Move',direction:'west'});
    assert.equal(send(w,{type:'ChangeTravelMode',mode:'drive'}).ok,true);
    assert.equal(component(w,'position').facing,'west');
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    for(const invalid of [false,0,'']){const data=clone(w.snapshot());data.battle=invalid;assert.throws(()=>GameWorld.restore(maps,data),/stable/);}
});
