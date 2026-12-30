const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { findRoute } = require('../.logic-build/application/Navigation');
const { passable, contains, portalAt, encounterRulesAt } = require('../.logic-build/content/definitions/MapDefinition');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { encounterStatus } = loadPresentation('presentation/shared/EncounterStatus.ts');
const { build } = require('../tools/export-v1-content.cjs');
const send = (w, c) => w.dispatch(w.snapshot().commandSequence + 1, c);
const component = (w, key, id='actor.protagonist') => w.snapshot().ecs.entities.find(e=>e.components.identity.persistentId===id).components[key];
const clone = v => JSON.parse(JSON.stringify(v));
function legacySurfaceStart(maps, seed, mode = 'drive') {
    const { r01_lab, ...surfaceMaps } = maps;
    const save = clone(new GameWorld(surfaceMaps, seed).snapshot());
    save.ecs.entities.find(e => e.components.driver).components.driver.mode = mode;
    return GameWorld.restore(maps, save);
}
function fixture({hp=80,sp=20,ammo=12,secondaryGun=null,special=null,specialAmmo,minSteps=2,chance=1,table='encounter.r01.wilderness',battleSeed=1,encounterSeed}={}) {
    const map = {id:'r01_world',sceneKey:'World_R01',title:'test',width:12,height:12,tileSize:32,contentVersion:'v1.test',
        walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,
        spawns:{from_factory:{x:1,y:1,facing:'south'},from_town:{x:1,y:1,facing:'south'}},portals:[],objects:[],safeZones:[],
        encounterRules:{minSteps,chance,graceSteps:6},encounterZones:[{id:'zone',x:0,y:0,width:12,height:12,tableId:table,backgroundKey:'bg',enabled:true}]};
    const maps={r01_world:map};let world=new GameWorld(maps,123);
    const data=clone(world.snapshot()); data.ecs.entities[0].components.actor.hp=hp;data.ecs.entities[1].components.vehicle.sp=sp;
    data.ecs.entities[1].components.vehicle.ammo=ammo;data.random.battle=battleSeed;
    Object.assign(data.ecs.entities[1].components.vehicle,{secondaryGun,special,...(specialAmmo===undefined?{}:{specialAmmo})});
    if (special) data.ecs.entities[1].components.vehicle.mountSlots.push('special');
    if(encounterSeed!==undefined)data.random.encounter=encounterSeed;
    world=GameWorld.restore(maps,data); return {world,maps};
}
function enter(w) {send(w,{type:'Move',direction:'east'});send(w,{type:'Move',direction:'south'});assert.ok(w.snapshot().battle);}
function act(w, action) {return send(w,{type:'BattleAction',battleId:w.snapshot().battle.id,action});}
// Exercise initiative with a deliberately slow crew and an actually armed foe;
// weak bugs should never be made armor-piercing just to satisfy a test fixture.
function slowCrew(w) {
    const id=w.ecs.query('battleUnit').find(e=>w.ecs.get(e,'battleUnit').side==='party');
    w.ecs.set(id,'battleUnit',{...w.ecs.get(id,'battleUnit'),speed:1});w.ecs.flush();
}
function win(w) {
    for(let i=0;i<60&&w.snapshot().battle.phase==='command';i++) {
        const s=w.snapshot(), target=s.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit;
        const actor=component(w,'actor'), tank=component(w,'vehicle','vehicle.first'), inv=component(w,'inventory','inventory.party');
        if(actor.hp<35&&inv.items.some(i=>i.templateId==='item.heal')) act(w,{type:'Item',itemId:'heal'});
        else if(component(w,'driver').mode==='drive'&&tank.ammo<=0) act(w,{type:'ChangeTravelMode',mode:'walk'});
        else act(w,{type:'Attack',targetId:target.unitId,weapon:component(w,'driver').mode==='drive'?'main':'personal'});
    }
    assert.equal(w.snapshot().battle.outcome,'victory');
}
test('steps, collision, safe zones and grace are the only encounter clock; waiting does not draw RNG',()=>{
    const {world:w}=fixture({minSteps:3});const rng=w.snapshot().random;
    send(w,{type:'Wait'});send(w,{type:'Move',direction:'north'});send(w,{type:'Move',direction:'north'});
    assert.equal(w.snapshot().map.movedDistance,1);assert.deepEqual(w.snapshot().random,rng);
    send(w,{type:'Move',direction:'east'});assert.equal(w.snapshot().battle,null);
    send(w,{type:'Move',direction:'south'});assert.ok(w.snapshot().battle);
    const {maps}=fixture();maps.r01_world.safeZones=[{x:0,y:0,width:12,height:12,excludeRandomEncounters:true}];const safe=new GameWorld(maps,123);
    for(let i=0;i<6;i++)send(safe,{type:'Move',direction:i%2?'north':'south'});
    assert.equal(safe.snapshot().battle,null);assert.equal(safe.snapshot().map.encounterDistance,0);
});
test('bad random rolls still encounter at the configured limit, while waiting and blocked moves do not count',()=>{
    const {maps}=fixture({minSteps:3,chance:0});maps.r01_world.encounterRules.maxSteps=5;
    const w=new GameWorld(maps,123);
    const before=w.snapshot().random;
    send(w,{type:'Wait'});assert.deepEqual(w.snapshot().random,before);
    send(w,{type:'Move',direction:'north'});send(w,{type:'Move',direction:'north'});
    assert.equal(w.snapshot().map.encounterDistance,1);
    for(let i=0;i<3;i++)send(w,{type:'Move',direction:i%2?'north':'south'});
    assert.equal(w.snapshot().map.encounterDistance,4);assert.equal(w.snapshot().battle,null);
    const result=send(w,{type:'Move',direction:'south'});
    assert.ok(result.events.some(e=>e.type==='BattleStarted'));assert.equal(w.snapshot().battle.source,'random');
});

test('only an explicitly enabled no-encounter marker suppresses random encounters',()=>{
    for(const marker of [{},{excludeRandomEncounters:false},{excludeRandomEncounters:true}]) {
        const {maps}=fixture({minSteps:2});
        maps.r01_world.safeZones=[{x:0,y:0,width:12,height:12,...marker}];
        const w=new GameWorld(maps,123);
        send(w,{type:'Move',direction:'east'});send(w,{type:'Move',direction:'south'});
        assert.equal(!!w.snapshot().battle,marker.excludeRandomEncounters!==true);
        assert.match(encounterStatus(maps.r01_world,{x:2,y:2},{},0,0),
            marker.excludeRandomEncounters===true?/特殊安全区/:/随机遇怪/);
    }
});

test('the former protected main road encounters before home, for walkers and tanks',()=>{
    const content=build(),map=content.maps.r01_world;
    assert.equal(map.safeZones.some(z=>z.reason==='first-home-route'),false);
    const road=content.views.r01_world.layers.find(l=>l.name==='Roads');
    for(const mode of ['walk','drive']) {
        const w=legacySurfaceStart(content.maps,0x524f31,mode);
        for(let i=0;i<map.encounterRoads.main.maxSteps&&!w.snapshot().battle;i++) {
            const result=send(w,{type:'Move',direction:i%2?'west':'east'});
            assert.ok(result.events.some(e=>e.type==='Moved'));
            const p=component(w,'position');
            assert.ok(road.data[(p.y-map.originY)*map.width+p.x-map.originX],'must stay on authored road tiles');
        }
        assert.equal(w.snapshot().flags.R01_HOME,undefined);
        assert.equal(w.snapshot().battle?.source,'random',mode+' must encounter on the road');
        assert.ok(w.snapshot().map.movedDistance >= map.encounterRoads.branch.minSteps);
    }
    // Every passable overworld cell has an active encounter table, including expansion roads.
    for(let i=0;i<map.walk.length;i++)if(map.walk[i]||map.drive[i]) {
        const p={x:map.originX+i%map.width,y:map.originY+Math.floor(i/map.width)};
        assert.ok(map.encounterZones.some(z=>z.enabled&&!z.unlockFlag&&contains(z,p)));
    }
});

test('roads lower encounter frequency only outside authored hunting grounds',()=>{
    const map=build().maps.r01_world;
    const fallback=map.encounterZones.find(zone=>zone.id==='zone.r01.outer');
    for(const [kind,expected] of [['0',map.encounterRoads.open],['1',map.encounterRoads.branch],['2',map.encounterRoads.main]]) {
        const index=map.encounterRoads.cells.indexOf(kind);
        assert.ok(index>=0);
        const point={x:map.originX+index%map.width,y:map.originY+Math.floor(index/map.width)};
        assert.equal(encounterRulesAt(map,point,fallback),expected);
        assert.equal(encounterRulesAt(map,point,map.encounterZones[0]),map.encounterRules);
    }
    assert.ok(map.encounterRoads.open.minSteps > map.encounterRules.minSteps);
    assert.ok(map.encounterRoads.branch.minSteps > map.encounterRoads.open.minSteps);
    assert.ok(map.encounterRoads.main.minSteps > map.encounterRoads.branch.minSteps);
    assert.equal(fallback.regions.find(region=>contains(region,{x:116,y:-51})).tableId,'encounter.r01.pine');
    assert.equal(fallback.regions.find(region=>contains(region,{x:170,y:112})).tableId,'encounter.r01.dune');
});

test('current content encounters in wilderness before reporting home, on foot and in the tank',()=>{
    const content=build(),map=content.maps.r01_world;
    for(const mode of ['walk','drive']) {
        const w=legacySurfaceStart(content.maps,0x524f31,mode);
        const route=findRoute(map,component(w,'position'),p=>p.x===30&&p.y===44,mode);
        assert.ok(route.length);
        for(const direction of route){send(w,{type:'Move',direction});if(w.snapshot().battle)break;}
        for(let i=0;i<24&&!w.snapshot().battle;i++)send(w,{type:'Move',direction:i%2?'west':'east'});
        assert.equal(w.snapshot().flags.R01_HOME,undefined);
        assert.ok(w.snapshot().battle,`${mode}: wilderness must allow an encounter`);
        assert.equal(w.snapshot().battle.source,'random');
        assert.equal(w.snapshot().battle.backgroundKey,'battle.bg.r01.wilderness');
        assert.equal(map.safeZones.some(z=>contains(z,component(w,'position'))),false);
        assert.equal(send(w,{type:'Move',direction:'east'}).ok,false,'battle must lock exploration');
    }
});

test('encounter feedback shows road encounters, town safety and battle grace',()=>{
    const content=build(),map=content.maps.r01_world;
    assert.match(encounterStatus(map,map.spawns.from_factory,{},0,0),/随机遇怪/);
    assert.match(encounterStatus(content.maps.r01_town,{x:20,y:25},{},0,0),/安全区域/);
    assert.match(encounterStatus(map,{x:30,y:44},{},4,0),/随机遇怪.*4\/8/);
    assert.match(encounterStatus(map,{x:30,y:44},{},9,0),/最迟 24 步/);
    assert.match(encounterStatus(map,{x:30,y:44},{},0,6),/保护.*6 步/);
});

test('battle is ECS data; invalid/stale commands are atomic; exploration and unstable saves are locked',()=>{
    const {world:w,maps}=fixture({ammo:0});enter(w);
    const entities = w.snapshot().ecs.entities;
    const hero = entities.find(e => e.components.driver);
    const crew = hero.components.battleCrew;
    assert.equal(crew.vehicleEntity, entities.find(e => e.components.vehicle).entity);
    assert.equal(crew.inventoryEntity, entities.find(e => e.components.inventory).entity);
    assert.deepEqual(Object.values(crew.enemiesByUnitId), entities.filter(e => e.components.battleEnemy).map(e => e.entity));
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
    assert.equal(w.snapshot().ecs.entities.length,3);
    assert.ok(w.snapshot().ecs.entities.every(({ components }) => !components.battleUnit && !components.battleCrew && !components.battleEnemy));
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
    const malformed = structuredClone(w.snapshot());
    malformed.ecs.entities.find(({ components }) => components.driver).components.battleCrew =
        { vehicleEntity: 2, inventoryEntity: 3, enemiesByUnitId: {} };
    assert.throws(() => GameWorld.restore(maps, malformed), /Transient combatants/);
    for(let i=0;i<6;i++)send(w,{type:'Move',direction:i%2?'north':'south'});
    assert.equal(w.snapshot().battle,null);assert.equal(w.snapshot().map.encounterDistance,0);
});
test('SP absorbs hits, personal items work while boarded, and personal weapons require disembarking even without ammunition',()=>{
    const {world:w}=fixture({hp:30,sp:10,ammo:0,battleSeed:2000,table:'encounter.r01.h07'});enter(w);
    const before=component(w,'inventory','inventory.party').items.length;
    assert.equal(act(w,{type:'Item',itemId:'heal'}).ok,true);
    assert.equal(component(w,'inventory','inventory.party').items.length,before-1);
    assert.ok(component(w,'actor').hp>30);assert.ok(component(w,'vehicle','vehicle.first').sp<10);
    const target=w.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
    const boarded=w.snapshot();
    assert.equal(act(w,{type:'Attack',targetId:target,weapon:'personal'}).ok,false);assert.deepEqual(w.snapshot(),boarded);
    assert.equal(act(w,{type:'ChangeTravelMode',mode:'walk'}).ok,true);
    assert.equal(act(w,{type:'Attack',targetId:target,weapon:'personal'}).ok,true);
    assert.equal(component(w,'vehicle','vehicle.first').ammo,0);
});

test('vehicle weapons require their own installed slot; secondary fire preserves ammo and S-E consumes its own stock',()=>{
    const empty=fixture().world;enter(empty);const targetOf=w=>w.snapshot().ecs.entities.find(e=>
        e.components.battleUnit?.side==='enemy' && e.components.battleUnit.hp>0).components.battleUnit.unitId;
    const before=empty.snapshot();
    for(const weapon of ['secondary','special']){assert.equal(act(empty,{type:'Attack',weapon,targetId:targetOf(empty)}).ok,false);assert.deepEqual(empty.snapshot(),before);}
    const {world:w}=fixture({table:'encounter.bounty.dry_pump',ammo:0,secondaryGun:'item.machine_gun',special:'item.missile',specialAmmo:1,battleSeed:2000});enter(w);
    let result=act(w,{type:'Attack',weapon:'secondary',targetId:targetOf(w)});assert.equal(result.ok,true);
    assert.ok(result.events.some(e=>e.data.weapon==='secondary'));assert.equal(component(w,'vehicle','vehicle.first').ammo,0);assert.equal(component(w,'vehicle','vehicle.first').specialAmmo,1);
    result=act(w,{type:'Attack',weapon:'special',targetId:targetOf(w)});assert.equal(result.ok,true);
    assert.ok(result.events.some(e=>e.data.weapon==='special'));assert.equal(component(w,'vehicle','vehicle.first').specialAmmo,0);
    const spent=w.snapshot();assert.match(act(w,{type:'Attack',weapon:'special',targetId:targetOf(w)}).error,/弹药已用完/);assert.deepEqual(w.snapshot(),spent);
    assert.equal(act(w,{type:'ChangeTravelMode',mode:'walk'}).ok,true);
    const foot=w.snapshot();for(const weapon of ['main','secondary','special']){assert.equal(act(w,{type:'Attack',weapon,targetId:targetOf(w)}).ok,false);assert.deepEqual(w.snapshot(),foot);}
    for(const specialAmmo of [-1,1.5,'1',null])assert.throws(()=>fixture({specialAmmo}),/S-E ammunition/);
});

test('battle boarding takes a turn, switches armor and weapons, and preserves the parked tank',()=>{
    // The ant bites on turn one. The snail's opening shell stance deals no damage.
    const {world:w}=fixture({battleSeed:2000,encounterSeed:1});enter(w);
    const position=component(w,'position'),sp=component(w,'vehicle','vehicle.first').sp;
    const target=w.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit.unitId;
    const down=act(w,{type:'ChangeTravelMode',mode:'walk'});assert.equal(down.ok,true);
    assert.equal(w.snapshot().battle.round,1);assert.equal(component(w,'driver').mode,'walk');
    assert.deepEqual(component(w,'position','vehicle.first'),position);
    assert.equal(component(w,'vehicle','vehicle.first').sp,sp);assert.ok(component(w,'actor').hp<80);
    assert.equal(component(w,'battleUnit').defense,6);assert.equal(component(w,'battleUnit').speed,12);
    assert.equal(component(w,'battleUnit').maxHp,80);assert.equal(component(w,'battleUnit').name,'主角');
    assert.equal(down.events.filter(e=>e.type==='BattleActionResolved'&&e.data.kind==='disembark').length,1);
    const onFoot=w.snapshot();
    for(const action of [{type:'Attack',weapon:'main',targetId:target},{type:'Item',itemId:'repair'},
        {type:'ChangeTravelMode',mode:'walk'},{type:'ChangeTravelMode',mode:'invalid'}]){
        assert.equal(act(w,action).ok,false);assert.deepEqual(w.snapshot(),onFoot);
    }
    const personal=act(w,{type:'Attack',weapon:'personal',targetId:target});assert.equal(personal.ok,true);
    assert.ok(personal.events.some(e=>e.data.weapon==='personal'));assert.equal(component(w,'vehicle','vehicle.first').ammo,12);
    const hp=component(w,'actor').hp;
    assert.equal(act(w,{type:'ChangeTravelMode',mode:'drive'}).ok,true);
    assert.equal(component(w,'driver').mode,'drive');assert.equal(component(w,'actor').hp,hp);
    assert.equal(component(w,'battleUnit').maxHp,80+component(w,'vehicle','vehicle.first').maxSp);assert.equal(component(w,'battleUnit').speed,10);
    assert.equal(component(w,'battleUnit').defense,14);assert.equal(component(w,'battleUnit').name,'归途与主角');
    assert.equal(component(w,'battleUnit').hp,hp+sp);
    const before=w.snapshot();assert.equal(act(w,{type:'ChangeTravelMode',mode:'drive'}).ok,false);assert.deepEqual(w.snapshot(),before);
    assert.equal(act(w,{type:'Attack',weapon:'main',targetId:target}).ok,true);
});

test('foot encounters cannot summon a distant parked tank; finishing on foot remains a valid exploration save',()=>{
    const {world:w,maps}=fixture({battleSeed:2000});
    send(w,{type:'ChangeTravelMode',mode:'walk'});enter(w);
    const before=w.snapshot();assert.equal(act(w,{type:'ChangeTravelMode',mode:'drive'}).ok,false);assert.deepEqual(w.snapshot(),before);
    win(w);assert.equal(send(w,{type:'FinishBattle',battleId:w.snapshot().battle.id}).ok,true);
    assert.equal(component(w,'driver').mode,'walk');assert.deepEqual(component(w,'position','vehicle.first'),before.ecs.entities[1].components.position);
    assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
});

test('a faster enemy hits the tank before disembarking and the person before boarding',()=>{
    const {world:w}=fixture({table:'encounter.r01.bounty',sp:100,battleSeed:2000});enter(w);slowCrew(w);
    let result=act(w,{type:'ChangeTravelMode',mode:'walk'}),cues=result.events.filter(e=>e.type==='BattleActionResolved');
    assert.equal(cues[0].data.weapon,'enemy');assert.ok(cues[0].data.spDamage>0);assert.equal(cues[0].data.hpDamage,0);
    assert.equal(cues.at(-1).data.kind,'disembark');slowCrew(w);
    result=act(w,{type:'ChangeTravelMode',mode:'drive'});cues=result.events.filter(e=>e.type==='BattleActionResolved');
    assert.equal(cues[0].data.weapon,'enemy');assert.ok(cues[0].data.hpDamage>0);assert.equal(cues[0].data.spDamage,0);
    assert.equal(cues.at(-1).data.kind,'board');
});
test('flee gives no reward and preserves location; defeat recovers without resetting one-time progress',()=>{
    const {world:w}=fixture({battleSeed:1});enter(w);const p=component(w,'position');
    act(w,{type:'Flee'});assert.equal(w.snapshot().battle.outcome,'fled');assert.equal(component(w,'inventory','inventory.party').money,0);
    send(w,{type:'FinishBattle',battleId:w.snapshot().battle.id});assert.deepEqual(component(w,'position'),p);
    const {world:dead}=fixture({hp:1,sp:0,table:'encounter.r01.bounty',battleSeed:2000});enter(dead);
    for(let i=0;i<10&&dead.snapshot().battle.phase==='command';i++)act(dead,{type:'Defend'});
    assert.equal(dead.snapshot().battle.outcome,'defeat');send(dead,{type:'FinishBattle',battleId:dead.snapshot().battle.id});
    const recovered=component(dead,'vehicle','vehicle.first');
    assert.equal(component(dead,'actor').hp,80);assert.equal(recovered.sp,Math.floor(recovered.maxSp/5));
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

test('the starter cannon kills each ordinary early enemy in one shot across damage and accuracy rolls',()=>{
    const seen=new Set();
    for(const table of ['encounter.r01.wilderness','encounter.r01.forest','encounter.r01.scrap'])for(let seed=1;seed<=32;seed++){
        const {world:w}=fixture({table,battleSeed:seed*2000,encounterSeed:(seed*0x9e3779b9)>>>0});enter(w);
        const targets=w.snapshot().ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit);
        for(const target of targets){
            seen.add(target.definitionId);const ammo=component(w,'vehicle','vehicle.first').ammo;
            const result=act(w,{type:'Attack',weapon:'main',targetId:target.unitId});assert.equal(result.ok,true);
            const shot=result.events.find(e=>e.data.weapon==='main');assert.ok(shot);assert.equal(shot.data.miss,false);
            assert.equal(shot.data.defeated,true);assert.equal(shot.data.targetHp,0);assert.ok(shot.data.damage>=target.maxHp);
            assert.equal(component(w,'vehicle','vehicle.first').ammo,ammo-1);
        }
        assert.equal(w.snapshot().battle.outcome,'victory');
    }
    assert.deepEqual([...seen].sort(),['ant','bug','cannon','snail']);
    for(const table of ['encounter.r01.h07','encounter.r01.bounty']){
        const {world:w}=fixture({table,battleSeed:2000});enter(w);
        const target=w.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit;
        assert.equal(act(w,{type:'Attack',weapon:'main',targetId:target.unitId}).ok,true);
        assert.equal(w.snapshot().battle.phase,'command','special enemies retain their own battle difficulty');
    }
});
test('latest 90-chunk content supports 2x2 home route, town rest, return and real random encounters',()=>{
    const content=build(),w=legacySurfaceStart(content.maps,123);let map=content.maps.r01_world;
    assert.equal(map.width*map.height,92160);assert.equal(passable(map,{x:-97,y:33},'drive'),false);
    let roadBattles=0;
    const travel=goal=>{const current=content.maps[w.snapshot().map.mapId];for(const direction of findRoute(current,component(w,'position'),goal,component(w,'driver').mode)){
        if(w.snapshot().battle){roadBattles++;win(w);send(w,{type:'FinishBattle',battleId:w.snapshot().battle.id});}
        assert.equal(send(w,{type:'Move',direction}).ok,true);
    }};
    travel(p=>portalAt(map,p)?.targetMapId==='r01_town');assert.equal(w.snapshot().battle,null);assert.ok(w.snapshot().pending);
    assert.ok(roadBattles>0,'returning home must include road encounters');
    send(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id});
    const home = content.maps.r01_town_room_father;
    const town = content.maps.r01_town;
    travel(p => portalAt(town,p)?.targetMapId===home.id);
    send(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id});
    const father=home.objects.find(o=>o.id==='facility.r01.father');
    travel(p=>p.x>=father.x-1&&p.x<=father.x+1&&p.y>=father.y-1&&p.y<=father.y+1);
    const before=component(w,'vehicle','vehicle.first');
    send(w,{type:'ChangeTravelMode',mode:'walk'});
    travel(p=>p.x>=father.x-1&&p.x<=father.x+1&&p.y>=father.y-1&&p.y<=father.y+1);
    send(w,{type:'Interact',objectId:father.id});assert.equal(w.snapshot().flags.R01_HOME,true);
    assert.equal(component(w,'vehicle','vehicle.first').sp,before.sp);
    assert.equal(component(w,'vehicle','vehicle.first').ammo,before.ammo);
    travel(p=>p.x===component(w,'position','vehicle.first').x&&p.y===component(w,'position','vehicle.first').y);
    send(w,{type:'ChangeTravelMode',mode:'drive'});
    travel(p=>portalAt(home,p)?.targetMapId===town.id);
    send(w,{type:'CommitTransition',transitionId:w.snapshot().pending.id});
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
test('defense protects against the faster enemy before the player acts',()=>{
    const defending=fixture({table:'encounter.r01.bounty',sp:100,battleSeed:2000}).world;
    const attacking=fixture({table:'encounter.r01.bounty',sp:100,battleSeed:2000}).world;
    enter(defending);enter(attacking);slowCrew(defending);slowCrew(attacking);
    const target=attacking.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit;
    assert.ok(target.speed>1,'The armed enemy must act before the slow test crew');
    act(defending,{type:'Defend'});
    act(attacking,{type:'Attack',weapon:'main',targetId:target.unitId});
    const firstHit=w=>w.snapshot().battle.log.find(line=>line.startsWith('铆牙攻击'));
    const damage=w=>Number(firstHit(w).match(/造成 (\d+) 伤害/)[1]);
    assert.ok(damage(attacking)>1);
    assert.equal(damage(defending),Math.floor(damage(attacking)/2));
    const log=defending.snapshot().battle.log;
    assert.ok(log.indexOf(firstHit(defending))<log.indexOf('本回合防御，受到的伤害减半。'));
});
test('a faster fatal attack cancels the pending cannon or item without consuming resources',()=>{
    for(const actionType of ['main','heal','disembark']) {
        const w=fixture({table:'encounter.r01.bounty',hp:1,sp:0,battleSeed:2000}).world;enter(w);slowCrew(w);
        const before=clone(w.snapshot());
        const target=before.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit;
        const action=actionType==='main'?{type:'Attack',weapon:'main',targetId:target.unitId}:actionType==='heal'?{type:'Item',itemId:'heal'}:{type:'ChangeTravelMode',mode:'walk'};
        assert.equal(act(w,action).ok,true);
        assert.equal(w.snapshot().battle.outcome,'defeat');
        assert.equal(component(w,'vehicle','vehicle.first').ammo,12);
        assert.equal(component(w,'driver').mode,'drive');assert.equal(w.snapshot().battle.log.some(line=>line.includes('主角下车')),false);
        const initialItems=before.ecs.entities.find(e=>e.components.identity.persistentId==='inventory.party').components.inventory.items;
        assert.deepEqual(component(w,'inventory','inventory.party').items,initialItems);
        assert.equal(w.snapshot().ecs.entities.find(e=>e.components.battleUnit?.unitId===target.unitId).components.battleUnit.hp,target.hp);
    }
});

test('local ants, bugs and snails cannot chip tank armor, including zero SP and defending',()=>{
    const encountered=new Set();let connected=0;
    for(const table of ['encounter.r01.wilderness','encounter.r01.forest'])for(let seed=1;seed<=32;seed++)for(const sp of [0,20]) {
        const w=fixture({table,sp,battleSeed:seed*2000,encounterSeed:(seed*0x9e3779b9)>>>0}).world;enter(w);
        w.snapshot().ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').forEach(e=>encountered.add(e.components.battleUnit.definitionId));
        for(let turn=0;turn<3;turn++){
            const result=act(w,{type:'Defend'});assert.ok(result.ok);
            for(const e of result.events.filter(e=>e.type==='BattleActionResolved'&&e.data.kind==='attack'&&e.data.actorId!=='actor.protagonist')){
                assert.equal(e.data.damage,0);assert.equal(e.data.spDamage,0);assert.equal(e.data.hpDamage,0);
                if(!e.data.miss){connected++;assert.match(e.data.text,/未能击穿装甲/);}
            }
            assert.equal(component(w,'actor').hp,80);assert.equal(component(w,'vehicle','vehicle.first').sp,sp);
            assert.equal(w.snapshot().battle.phase,'command');
        }
    }
    assert.deepEqual([...encountered].sort(),['ant','bug','snail']);assert.ok(connected>100);
});

test('armed enemies can penetrate the tank while ordinary bugs remain dangerous on foot',()=>{
    for(const table of ['encounter.r01.scrap','encounter.r01.h07','encounter.r01.bounty']){
        let penetrated=false;
        for(let seed=1;seed<=20;seed++){
            const w=fixture({table,sp:20,battleSeed:seed*2000,encounterSeed:(seed*0x9e3779b9)>>>0}).world;enter(w);
            // The pipe cannon telegraphs on its first turn, then fires.
            for(let turn=0;turn<2;turn++) {
                const result=act(w,{type:'Defend'});
                penetrated ||= result.events.some(e=>e.type==='BattleActionResolved'&&e.data.spDamage>0);
            }
            assert.equal(component(w,'actor').hp,80,'armor must absorb these small penetrating hits');
        }
        assert.ok(penetrated,table);
    }
    const w=fixture({table:'encounter.r01.forest',battleSeed:2000}).world;
    send(w,{type:'ChangeTravelMode',mode:'walk'});enter(w);
    const result=act(w,{type:'Defend'});
    assert.ok(result.events.some(e=>e.type==='BattleActionResolved'&&e.data.hpDamage>0));
    assert.equal(component(w,'vehicle','vehicle.first').sp,20,'parked vehicle must not absorb foot combat damage');
});
