const assert = require('node:assert/strict');
const test = require('node:test');
const {loadPresentation:load} = require('./helpers/presentation-loader.cjs');
const {GameWorld} = load('simulation/GameWorld.ts');
const {HERO, INVENTORY, TANK} = load('simulation/contracts/Contracts.ts');
const {startBattle} = load('simulation/systems/BattleSystem.ts');
const {mountedAttack} = load('simulation/systems/VehicleSystem.ts');
const {furnaceContract, HUB_DISPATCHER} = load('content/definitions/BattleDefinition.ts');
const {BattleMenu} = load('presentation/shared/BattleMenu.ts');
const {BattlePlayback} = load('presentation/shared/BattlePlayback.ts');
const {battleActionReadout} = load('presentation/shared/BattleLog.ts');

const STIMULANT='item.fc.9d', BUGLE='item.fc.9c', VEHICLE_EXTINGUISHER='item.fc.d9', EXTINGUISHER='item.fc.9e';
const WINGMAN='actor.fixture.escort', WINGMAN_TANK='vehicle.fixture.escort';
const defend={type:'Defend'};
const item=(id,targetId)=>({type:'Item',itemId:id,targetId});
const boost=targetId=>item('stimulant',targetId);
const hullExtinguisher=targetId=>item('vehicle_extinguisher',targetId);
const send=(world,cmd)=>world.dispatch(world.snapshot().commandSequence+1,cmd);
const resultCues=result=>result.events.flatMap(e=>e.type==='BattleActionResolved'?[e.data]:[]);
const attackBy=(cues,id)=>cues.find(e=>e.kind==='attack' && e.actorId===id);
const flame=cues=>cues.find(e=>e.actionName==='高压喷火' || e.actionName==='泄压喷火');
const burningHull=cues=>cues.find(e=>e.kind==='burn' && e.effect==='vehicleBurn');
const r01='r01_world';
const maps={[r01]:{
    id:r01,title:'战斗测试场',sceneKey:r01,contentVersion:'emergency-fixture',
    width:10,height:10,tileSize:32,walk:Array(100).fill(1),drive:Array(100).fill(1),vehicleFootprint:1,
    spawns:{from_factory:{x:4,y:4,facing:'east'}},portals:[],objects:[],safeZones:[],encounterZones:[],
}};

function fixture({stock=[],crew=false,relay=false,mode='drive',vented=false,hub=false,sp=1500}={}) {
    const world=new GameWorld(maps), {ecs,state}=world;
    Object.assign(state.flags,{R01_HOME:true,R01_FIRST_TANK:true,COAL_VALVE:vented,HUB_RELAY:relay});
    const entity=id=>ecs.query('identity').find(e=>ecs.get(e,'identity').persistentId===id);
    const hero=entity(HERO), tank=entity(TANK), bag=entity(INVENTORY);
    const position=ecs.get(hero,'position');
    const actor={...ecs.get(hero,'actor'),hp:420,maxHp:420,level:6,footTalent:5,drivingTalent:5,
        armor:'item.coal.cloak',weapon:'item.fc.3d'};
    const vehicle={...ecs.get(tank,'vehicle'),sp,maxSp:1500,ammo:32,mainGun:'item.fc.4c',secondaryGun:'item.bridge.riveter'};
    ecs.set(hero,'actor',actor);
    ecs.set(hero,'driver',{...ecs.get(hero,'driver'),mode});
    ecs.set(tank,'position',position);
    ecs.set(tank,'vehicle',vehicle);
    const inventory=ecs.get(bag,'inventory');
    stock.forEach((entry,index)=>{
        const [templateId,ownerId]=Array.isArray(entry)?entry:[entry];
        inventory.items.push({instanceId:'emergency.'+index,templateId,...(ownerId?{ownerId}:{})});
    });
    ecs.set(bag,'inventory',inventory);
    const members=[HERO];
    if (crew) {
        ecs.create({identity:{persistentId:WINGMAN_TANK,kind:'vehicle',templateId:WINGMAN_TANK},position,vehicle:{...vehicle}});
        ecs.create({identity:{persistentId:WINGMAN,kind:'actor',templateId:WINGMAN},position,actor:{...actor},
            driver:{actorId:WINGMAN,vehicleId:WINGMAN_TANK,mode:'drive'},
            partyMember:{role:'mechanic',name:'机师',home:position}});
        members.push(WINGMAN);
    }
    ecs.flush();
    const start=()=>startBattle(ecs,state,hub?'encounter.r14.dispatcher':furnaceContract.tableId,'visible',
        hub?HUB_DISPATCHER:furnaceContract.objectId,'battle.bg.r01.factory',()=>{});
    const snapshot=()=>world.snapshot();
    const unit=id=>ecs.get(entity(id),'battleUnit');
    const hit=(weapon='secondary')=>({
        type:'Attack',weapon,targetId:ecs.get(ecs.query('battleEnemy')[0],'battleUnit').unitId,
    });
    const command=(id,action)=>send(world,{type:'BattleAction',battleId:state.battle.id,action:{...action,actorId:id}});
    const turn=(orders=[],roll=6400)=>{
        state.random.battle=roll;
        return members.flatMap((id,index)=>{
            const result=command(id,orders[index] ?? defend);
            assert.ok(result.ok,result.error);
            return resultCues(result);
        });
    };
    const remaining=id=>ecs.get(bag,'inventory').items.filter(entry=>entry.templateId===id).length;
    const finish=()=>send(world,{type:'FinishBattle',battleId:state.battle.id});
    const vehicleState=(id=TANK)=>ecs.get(entity(id),'vehicle');
    start();
    return {ecs,state,start,snapshot,hit,unit,command,turn,remaining,finish,vehicleState};
}

test('stimulant lasts through repeated weapon shots and a miss, takes priority over the bugle, and costs exactly one',()=>{
    const fighter=fixture({stock:[STIMULANT,STIMULANT,BUGLE]});
    const baseline=fixture();
    fighter.turn([item('bugle',HERO)]);
    assert.equal(fighter.unit(HERO).rally,20);
    const support=fighter.turn([boost(HERO)]).find(e=>e.effect==='stimulant');
    assert.equal(support.value,25);
    assert.equal(fighter.remaining(STIMULANT),1);
    assert.equal(fighter.unit(HERO).rally,undefined);
    assert.equal(fighter.unit(HERO).stimulant,25);
    const refuse=fighter.snapshot();
    assert.match(fighter.command(HERO,item('bugle',HERO)).error,/更强.*生效/);
    assert.match(fighter.command(HERO,boost(HERO)).error,/同等.*生效/);
    assert.deepEqual(fighter.snapshot(),refuse);
    baseline.turn();
    baseline.turn();
    const driver=fighter.snapshot().ecs.entities.find(e=>e.components.driver?.actorId===HERO).components.actor;
    const attack=mountedAttack(fighter.vehicleState(),'secondary',driver);
    const delta=Math.floor(attack*1.25)-attack;
    for (let i=0;i<2;i++) {
        const plain=attackBy(baseline.turn([baseline.hit()]),HERO);
        const boosted=attackBy(fighter.turn([fighter.hit()]),HERO);
        assert.equal(boosted.damage-plain.damage,delta);
    }
    assert.equal(attackBy(fighter.turn([fighter.hit()],1),HERO).miss,true);
    assert.equal(fighter.unit(HERO).stimulant,25);
    assert.equal(fighter.remaining(STIMULANT),1);
});

test('the item menu offers stimulant to living allies and the boost follows the recipient on foot',()=>{
    const fight=fixture({crew:true,stock:[[STIMULANT,HERO]],mode:'walk'});
    const menu=new BattleMenu(), before = fight.snapshot();
    menu.choose('items',before,true);
    assert.match(menu.view(before,true).entries.find(row=>row.id==='stimulant').detail,/可用于 2 名队员/);
    menu.choose('stimulant',before,true);
    assert.ok(menu.view(before,true).entries.find(row=>row.id==='ally:'+WINGMAN).enabled);
    assert.match(fight.command(HERO,boost('enemy.fixture')).error,/本场战斗中的队员/);

    const cues=fight.turn([boost(WINGMAN),fight.hit()]);
    assert.ok(cues.some(cue=>cue.effect==='stimulant' && cue.targetId===WINGMAN));
    assert.equal(fight.unit(HERO).stimulant,undefined);
    assert.equal(fight.unit(WINGMAN).stimulant,25);
    assert.equal(fight.remaining(STIMULANT),0);
    const steps=fight.turn([defend,{type:'ChangeTravelMode',mode:'walk'}]);
    assert.ok(steps.some(cue=>cue.kind==='disembark' && cue.actorId===WINGMAN));
    const boosted=attackBy(fight.turn([defend,fight.hit('personal')]),WINGMAN);
    assert.ok(boosted && boosted.damage>0);
    assert.equal(fight.unit(WINGMAN).stimulant,25);

    const fallen=fixture({crew:true,stock:[STIMULANT]});
    const wingman=fallen.ecs.query('identity').find(e=>fallen.ecs.get(e,'identity').persistentId===WINGMAN);
    fallen.ecs.set(wingman,'actor',{...fallen.ecs.get(wingman,'actor'),hp:0});
    fallen.ecs.flush();
    assert.match(fallen.command(HERO,boost(WINGMAN)).error,/未倒下/);
    assert.equal(fallen.remaining(STIMULANT),1);
});

test('stimulant wears off after the battle and never restores the spent dose',()=>{
    const fighter=fixture({hub:true,relay:true,stock:[STIMULANT]});
    fighter.turn([boost(HERO)]);
    assert.equal(fighter.unit(HERO).stimulant,25);
    fighter.turn([{type:'Flee'}]);
    assert.ok(fighter.finish().ok);
    assert.equal(fighter.remaining(STIMULANT),0);
    fighter.start();
    assert.equal(fighter.unit(HERO).stimulant,undefined);
});

test('high-pressure flame burns undefended armor for two additional turns unless extinguished',()=>{
    const tank=fixture();
    tank.turn();
    const ignition=tank.turn([tank.hit()]);
    assert.match(flame(ignition).text,/车体着火/);
    assert.equal(burningHull(ignition),undefined);
    assert.deepEqual(tank.unit(HERO).vehicleBurn,{damage:8,turns:2});
    assert.equal(tank.unit(HERO).burn,undefined);
    assert.equal(burningHull(tank.turn()).spDamage,8);
    assert.equal(tank.unit(HERO).vehicleBurn.turns,1);
    const last=burningHull(tank.turn());
    assert.equal(last.spDamage,8);
    assert.equal(last.hpDamage,undefined);
    assert.match(last.text,/熄灭/);
    assert.equal(tank.unit(HERO).vehicleBurn,undefined);

    for (const [vented,order] of [[true,'shot'],[false,'defend']]) {
        const safe=fixture({vented});
        safe.turn();
        assert.ok(flame(safe.turn(order==='defend'?[defend]:[safe.hit()])));
        assert.equal(safe.unit(HERO).vehicleBurn,undefined);
    }
});

test('the hull extinguisher is preselected on a burning tank, consumes once, and leaves the personal extinguisher alone',()=>{
    const tank=fixture({stock:[VEHICLE_EXTINGUISHER,VEHICLE_EXTINGUISHER,EXTINGUISHER]});
    assert.match(tank.command(HERO,hullExtinguisher(HERO)).error,/本车没有着火/);
    assert.equal(tank.remaining(VEHICLE_EXTINGUISHER),2);
    tank.turn();
    tank.turn([tank.hit()]);
    assert.equal(tank.unit(HERO).vehicleBurn.turns,2);
    assert.match(tank.command(HERO,item('extinguish',HERO)).error,/队员没有着火/);
    const menu=new BattleMenu(), before=tank.snapshot();
    menu.choose('items',before,true);
    const view=menu.view(before,true);
    const selected=view.entries[menu.initialCursor(before)];
    assert.equal(selected.id,'vehicle_extinguisher');
    assert.match(selected.detail,/本车着火 2 回合 → 扑灭/);
    assert.match(view.context,/损失 8 SP/);
    const command=menu.choose(selected.id,before,true);
    assert.deepEqual(command,{type:'Item',itemId:'vehicle_extinguisher'});
    const use=tank.turn([command]);
    assert.ok(use.find(cue=>cue.kind==='cleanse' && cue.effect==='extinguishVehicle'));
    assert.equal(burningHull(use),undefined);
    assert.equal(tank.unit(HERO).vehicleBurn,undefined);
    assert.equal(tank.remaining(VEHICLE_EXTINGUISHER),1);
    assert.equal(tank.remaining(EXTINGUISHER),1);
    assert.match(tank.command(HERO,hullExtinguisher(HERO)).error,/本车没有着火/);
});

test('the hull extinguisher rejects an ally, the wrong cargo hold, and a dismounted user',()=>{
    const mixed=fixture({crew:true,stock:[[VEHICLE_EXTINGUISHER,WINGMAN_TANK]]});
    assert.match(mixed.command(HERO,hullExtinguisher(WINGMAN)).error,/只能扑灭本车/);
    assert.match(mixed.command(HERO,hullExtinguisher(HERO)).error,/No such item/);
    assert.equal(mixed.remaining(VEHICLE_EXTINGUISHER),1);

    const tank=fixture({stock:[VEHICLE_EXTINGUISHER]});
    tank.turn();
    tank.turn([tank.hit()]);
    const parked=tank.turn([{type:'ChangeTravelMode',mode:'walk'}]);
    assert.ok(parked.some(cue=>cue.kind==='disembark'));
    assert.equal(burningHull(parked).spDamage,8);
    assert.equal(tank.unit(HERO).vehicleBurn.turns,1);
    assert.match(tank.command(HERO,hullExtinguisher(HERO)).error,/驾驶时只能/);
    assert.equal(tank.remaining(VEHICLE_EXTINGUISHER),1);
    const lit=tank.snapshot(), menu=new BattleMenu();
    menu.choose('items',lit,true);
    assert.ok(!menu.view(lit,true).entries.some(row=>row.id==='vehicle_extinguisher' && row.enabled));

    const foot=fixture({mode:'walk',stock:[VEHICLE_EXTINGUISHER,EXTINGUISHER]});
    foot.turn();
    foot.turn([foot.hit('personal')]);
    assert.equal(foot.unit(HERO).vehicleBurn,undefined);
    assert.equal(foot.unit(HERO).burn.turns,2);
    assert.match(foot.command(HERO,hullExtinguisher(HERO)).error,/驾驶时只能/);
    assert.ok(foot.turn([item('extinguish',HERO)]).some(cue=>cue.effect==='extinguish'));
    assert.equal(foot.remaining(VEHICLE_EXTINGUISHER),1);
});

test('battle playback reports hull fire as SP loss and a hull extinguish as fire treatment',()=>{
    const tank=fixture({stock:[VEHICLE_EXTINGUISHER]});
    tank.turn();
    tank.turn([tank.hit()]);
    const playback=new BattlePlayback();
    playback.observe(tank.snapshot());
    playback.skip();
    let result=tank.command(HERO,defend);
    playback.observe(result.snapshot,result.events);
    let action;
    for(let i=0;i<12;i++) {
        playback.advanceAction();
        if (playback.current?.effect==='vehicleBurn' && playback.impacted) {
            action=battleActionReadout(result.snapshot,playback);
            break;
        }
    }
    assert.equal(action?.action,'车体燃烧');
    assert.equal(action?.outcome,'SP −8');
    playback.skip();
    result=tank.command(HERO,hullExtinguisher(HERO));
    playback.observe(result.snapshot,result.events);
    playback.advanceAction();
    const readout=battleActionReadout(result.snapshot,playback);
    assert.equal(readout?.outcome,'本车火势已扑灭');
});
