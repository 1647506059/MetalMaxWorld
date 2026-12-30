const assert = require('node:assert/strict');
const test = require('node:test');
const { loadPresentation: load } = require('./helpers/presentation-loader.cjs');
const { GameWorld } = load('simulation/GameWorld.ts');
const { HERO, INVENTORY, TANK } = load('simulation/contracts/Contracts.ts');
const { startBattle } = load('simulation/systems/BattleSystem.ts');
const { enemyMove, enemies, furnaceContract, trainContract } = load('content/definitions/BattleDefinition.ts');
const { inventoryOwner } = load('simulation/InventoryOwnership.ts');

const AC = 'item.fc.d3', HEATER = 'item.fc.d4', COOLER = 'item.fc.d5', VENT = 'item.fc.d6';
const { GARAGE_SECOND: spareTank } = load('simulation/systems/ExpeditionSystem.ts');
const defend = {type:'Defend'};
const r01 = 'r01_world';
const maps = {[r01]:{
    id:r01,title:'车载用品测试场',sceneKey:r01,contentVersion:'climate-fixture',
    width:10,height:10,tileSize:32,walk:Array(100).fill(1),drive:Array(100).fill(1),vehicleFootprint:1,
    spawns:{from_factory:{x:4,y:4,facing:'east'}},portals:[],objects:[],safeZones:[],encounterZones:[],
}};
const byId = (snapshot,id) => snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const send = (world,command) => world.dispatch(world.snapshot().commandSequence+1,command);

function fixture(ids=[],mode='drive') {
    const world=new GameWorld(maps);
    const save=structuredClone(world.snapshot());
    Object.assign(save.flags,{R01_HOME:true,R01_FIRST_TANK:true});
    const hero=byId(save,HERO), tank=byId(save,TANK);
    hero.driver.mode=mode;
    Object.assign(hero.actor,{hp:420,maxHp:420,level:6,armor:'item.r01.vest'});
    tank.position={...hero.position};
    Object.assign(tank.vehicle,{sp:1500,maxSp:1500});
    const bag=byId(save,INVENTORY).inventory;
    ids.forEach((templateId,index)=>bag.items.push({templateId,instanceId:'climate.'+index}));
    const withCargo=GameWorld.restore(maps,save);
    const {ecs}=withCargo;
    ecs.create({
        identity:{persistentId:spareTank,kind:'vehicle',templateId:spareTank},
        position:{...hero.position,x:hero.position.x+1},vehicle:{...tank.vehicle},
    });
    ecs.flush();
    return withCargo;
}

const fire={enemy:'furnace',table:furnaceContract.tableId,round:2,name:'高压喷火',damageName:'喷火'};
const ice={enemy:'rail_validator',table:'encounter.bounty.rail_validator',round:2,name:'沿轨投射',damageName:'冷冻'};
const gas={enemy:'hose_reel',table:'encounter.bounty.hose_reel',round:2,name:'油渣炮',damageName:'毒气'};
const acid={enemy:'tar_shell',table:'encounter.bounty.tar_shell',round:2,name:'废酸喷雾'};
const shock={enemy:'rivets',table:'encounter.bounty.rivets',round:2,name:'沿水放电'};

function receive(world, {table,enemy,round,name}) {
    const {ecs,state}=world;
    startBattle(ecs,state,table,'visible','fixture.climate','battle.bg.r01.scrapyard',()=>{},
        undefined,[{definitionId:enemy,hp:enemies[enemy].hp}]);
    let hit;
    let before;
    for (let i=0;i<round;i++) {
        before=world.snapshot();
        state.random.battle=6400;
        const result=send(world,{type:'BattleAction',battleId:state.battle.id,action:defend});
        assert.ok(result.ok,result.error);
        hit=result.events.find(event=>event.type==='BattleActionResolved' && event.data.actionName===name && event.data.weapon==='enemy')?.data;
    }
    assert.ok(hit && !hit.miss && hit.damage>0,JSON.stringify({enemy,round,hit}));
    const after=world.snapshot();
    assert.deepEqual(byId(after,INVENTORY).inventory.items,byId(before,INVENTORY).inventory.items);
    assert.equal(hit.spDamage,byId(before,byId(before,HERO).driver.vehicleId).vehicle.sp-byId(after,byId(after,HERO).driver.vehicleId).vehicle.sp);
    return hit;
}

for (const [attack,specialized,specializedName] of [[fire,COOLER,'冷风机'],[ice,HEATER,'暖风机'],[gas,VENT,'气扇']]) {
    test(`vehicle climate resists ${attack.damageName} with one strongest carried unit`,t=>{
        const baseline=receive(fixture(),attack);
        const allClimate=receive(fixture([AC,AC]),attack);
        const correct=receive(fixture([specialized]),attack);
        const stacked=receive(fixture([AC,specialized,specialized]),attack);
        const misplaced=receive(fixture([HEATER,COOLER,VENT].filter(id=>id!==specialized)),attack);
        assert.ok(baseline.spDamage>=5);
        t.diagnostic(`普通装甲损失 ${baseline.spDamage} SP，空调 ${allClimate.spDamage} SP，专用品 ${correct.spDamage} SP。`);
        assert.equal(allClimate.spDamage,Math.floor(baseline.spDamage*.75));
        assert.equal(correct.spDamage,Math.floor(baseline.spDamage*.55));
        assert.equal(stacked.spDamage,correct.spDamage);
        assert.equal(misplaced.spDamage,baseline.spDamage);
        assert.match(allClimate.text,new RegExp(`空调减轻了${attack.damageName}`));
        assert.match(stacked.text,new RegExp(`${specializedName}减轻了${attack.damageName}`));
        assert.doesNotMatch(stacked.text,/空调减轻/);
        assert.equal(stacked.hpDamage,0);
    });
}

test('the same appliances do not protect a walking actor or add a status to ice or gas',()=>{
    for (const attack of [fire,ice,gas]) {
        const baseline=receive(fixture([],'walk'),attack);
        const loaded=fixture([AC,HEATER,COOLER,VENT],'walk');
        const compared=receive(loaded,attack);
        assert.equal(compared.hpDamage,baseline.hpDamage);
        assert.equal(compared.spDamage,0);
        assert.equal(compared.text,baseline.text);
        const actor=byId(loaded.snapshot(),HERO);
        assert.equal(actor.actor.corrosion,undefined);
        if (attack!==fire) {
            assert.equal(actor.battleUnit.paralysisTurns,undefined);
            assert.equal(actor.battleUnit.burn,undefined);
        }
    }
});

test('portable resistance follows the vehicle receiving the item and stays with its cargo across a save',()=>{
    const world=fixture([HEATER],'walk');
    const boarded=send(world,{type:'Expedition',action:'board',vehicleId:spareTank});
    assert.ok(boarded.ok,boarded.error);
    assert.equal(byId(boarded.snapshot,HERO).driver.vehicleId,spareTank);
    const swapped=GameWorld.restore(maps,boarded.snapshot);
    const unprotected=receive(swapped,ice);
    assert.doesNotMatch(unprotected.text,/暖风机/);
    const moved=send(world,{type:'Party',action:'moveItem',instanceId:'climate.0',ownerId:spareTank});
    assert.ok(moved.ok,moved.error);
    const restored=GameWorld.restore(maps,moved.snapshot);
    const item=byId(restored.snapshot(),INVENTORY).inventory.items.find(entry=>entry.instanceId==='climate.0');
    assert.equal(inventoryOwner(item),spareTank);
    const inNewCar=receive(restored,ice);
    assert.equal(inNewCar.spDamage,Math.floor(unprotected.spDamage*.55));
    assert.match(inNewCar.text,/暖风机减轻了冷冻伤害/);
    const back=GameWorld.restore(maps,moved.snapshot);
    const dismount=send(back,{type:'ChangeTravelMode',mode:'walk'});
    assert.ok(dismount.ok,dismount.error);
    const original=send(back,{type:'Expedition',action:'board',vehicleId:TANK});
    assert.ok(original.ok,original.error);
    assert.equal(receive(back,ice).spDamage,unprotected.spDamage);
});

test('ice and gas attributes preserve projectile types and the earlier telegraphs',()=>{
    assert.equal(enemyMove('rail_validator',1).name,'夹住导轨，鸣笛校准');
    assert.equal(enemyMove('rail_validator',2).effect,'shell');
    assert.equal(enemyMove('rail_validator',2).element,'ice');
    assert.equal(enemyMove('rail_validator',3).effect,'guard');
    assert.match(enemyMove('hose_reel',1).warning,/下回合将开炮/);
    assert.equal(enemyMove('hose_reel',2).effect,'shell');
    assert.equal(enemyMove('hose_reel',2).element,'gas');
    assert.equal(enemyMove('furnace',2).effect,'fire');
    assert.equal(enemyMove('furnace',3).name,'履带推撞');
    assert.equal(enemyMove('train',2).name,'沿轨冲撞');
    assert.match(receive(fixture([VENT]),{...fire,round:3,name:'履带推撞'}).text,/气扇减轻了毒气伤害/);
    assert.match(receive(fixture([HEATER]),{enemy:'train',table:trainContract.tableId,round:3,name:'护轨装置扫击'}).text,
        /暖风机减轻了冷冻伤害/);
});

test('gas resistance does not reduce acid damage or electrical shocks',()=>{
    for (const attack of [acid,shock]) {
        const baseline=receive(fixture(),attack);
        const withClimate=receive(fixture([AC,HEATER,COOLER,VENT]),attack);
        assert.equal(withClimate.spDamage,baseline.spDamage);
        assert.equal(withClimate.text,baseline.text);
    }
});
