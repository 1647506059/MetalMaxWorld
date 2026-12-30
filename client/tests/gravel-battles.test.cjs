const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const logic = file => require(path.resolve(__dirname, process.env.MMW_GRAVEL_LOGIC_BUILD || '../.logic-build', file));
const { battleBounty, cutterContract, trainContract } = logic('content/definitions/BattleDefinition');
const { maps } = logic('content/registries/maps.generated');
const { GameWorld } = logic('simulation/GameWorld');
const { HERO, INVENTORY, TANK } = logic('simulation/contracts/Contracts');
const { startBattle } = logic('simulation/systems/BattleSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { battleWarnings, enemyGroups } = loadPresentation('presentation/shared/BattleTargets.ts');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');
const { monsterPose, battleEnemySlot, composeBattleScene } = loadPresentation('presentation/shared/BattleScene.ts');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');

const armorPiercer = 'item.fc.a2';
const bore = 'shell.bore';
const defend = { type:'Defend' };
const heroHit = events => events.find(event => event.actorId === HERO && event.kind === 'attack');
const enemyAttack = (events, name) => events.find(event => event.weapon === 'enemy' && event.actionName === name);
const named = (snapshot, id) => snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id).components;

function encounter(contract, { flags = {}, mode = 'drive', survivors } = {}) {
    const init = structuredClone(new GameWorld(maps).snapshot());
    const hero = named(init,HERO);
    const tank = named(init,TANK);
    const bag = named(init,INVENTORY);
    Object.assign(init.flags,flags);
    Object.assign(hero.actor,{hp:80,maxHp:80,level:9,weapon:'item.fc.3d',armor:'item.coal.cloak'});
    hero.driver.mode=mode;
    tank.position={...hero.position};
    Object.assign(tank.vehicle,{
        sp:1359,maxSp:1359,ammo:32,mainGun:'item.fc.4c',engine:'item.fc.89',
        secondaryGun:'item.bridge.riveter',loadedShells:{[bore]:1},
    });
    bag.inventory.items.push({templateId:armorPiercer,instanceId:'fixture.piercer'});
    const world = GameWorld.restore(maps,init);
    startBattle(world.ecs,world.state,contract.tableId,'visible',contract.objectId,'battle.bg.r01.scrapyard',()=>{},undefined,survivors);
    const snapshot = () => world.snapshot();
    const groups = () => enemyGroups(snapshot());
    const target = (type = contract === cutterContract ? 'cutter' : 'train') => groups().find(group => group.definitionId === type).unitIds[0];
    const attack = (weapon = mode === 'walk' ? 'personal' : 'main', targetId = target()) => ({ type:'Attack',weapon,targetId });
    const turn = (action = defend) => {
        world.state.random.battle=6400;
        const result=world.dispatch(snapshot().commandSequence+1,{type:'BattleAction',battleId:snapshot().battle.id,action});
        assert.ok(result.ok,result.error);
        return result.events.filter(event => event.type==='BattleActionResolved').map(event => event.data);
    };
    return { snapshot, groups, target, attack, turn };
}

test('the cutter warns before both versions of its clamp and the power switch weakens it',()=>{
    const live=encounter(cutterContract);
    const cut=encounter(cutterContract,{flags:{GRAVEL_POWER:true}});
    assert.deepEqual(battleWarnings(live.snapshot()),[]);
    assert.match(live.turn().find(e => e.actionName==='扣上拦车护板').text,/下回合双臂重夹/);
    assert.match(cut.turn().find(e => e.kind==='aim').text,/断开一侧供电/);
    assert.deepEqual(battleWarnings(live.snapshot()),['履带闸刀将使出双臂重夹']);
    assert.deepEqual(battleWarnings(cut.snapshot()),['履带闸刀将使出单臂夹击']);
    assert.match(new BattleMenu().view(cut.snapshot(),true).context,/只剩单臂/);
    const strong=enemyAttack(live.turn(),'双臂重夹');
    const weak=enemyAttack(cut.turn(),'单臂夹击');
    assert.ok(weak.spDamage > 0 && weak.spDamage < strong.spDamage);
    assert.deepEqual(battleWarnings(live.snapshot()),[]);
});

test('the intact cutter plate halves ordinary hits, while both kinds of piercing break the charge',()=>{
    const intact=encounter(cutterContract);
    const cut=encounter(cutterContract,{flags:{GRAVEL_POWER:true}});
    intact.turn();
    cut.turn();
    const blocked=heroHit(intact.turn(intact.attack()));
    const full=heroHit(cut.turn(cut.attack()));
    assert.equal(blocked.damage,Math.floor(full.damage/2));
    assert.match(blocked.text,/护板挡去了一半/);

    const truck=encounter(cutterContract);
    truck.turn();
    const shellResults=truck.turn({...truck.attack(),shellId:bore});
    assert.match(heroHit(shellResults).text,/护板被贯穿。.*夹击中断/);
    assert.equal(enemyAttack(shellResults,'双臂重夹'),undefined);
    assert.ok(enemyAttack(shellResults,'履带低速推撞'));
    const car=named(truck.snapshot(),TANK).vehicle;
    assert.equal(car.loadedShells?.[bore] ?? 0,0);
    assert.equal(car.ammo,32);

    const foot=encounter(cutterContract,{mode:'walk'});
    foot.turn();
    const itemResults=foot.turn({type:'UseOffensiveItem',itemId:armorPiercer,targetId:foot.target()});
    assert.match(heroHit(itemResults).text,/护板被贯穿。.*夹击中断/);
    assert.equal(enemyAttack(itemResults,'双臂重夹'),undefined);
    assert.ok(named(foot.snapshot(),HERO).actor.hp>0);
    assert.ok(!named(foot.snapshot(),INVENTORY).inventory.items.some(item=>item.templateId===armorPiercer));
});

test('the train charge depends on living switchers, and one group volley can clear both',()=>{
    const served=encounter(trainContract);
    const cut=encounter(trainContract,{flags:{GRAVEL_SUPPORT:true}});
    const swept=encounter(trainContract);
    assert.deepEqual(served.groups().map(g=>g.unitIds.length),[1,2]);
    assert.deepEqual(cut.groups().map(g=>g.definitionId),['train']);
    for (const battle of [served,cut,swept]) {
        assert.match(battle.turn().find(e=>e.kind==='aim').text,/下回合沿轨冲撞/);
        assert.deepEqual(battleWarnings(battle.snapshot()),['末班货列将使出沿轨冲撞']);
    }
    assert.match(new BattleMenu().view(served.snapshot(),true).context,/副炮组攻/);
    const rally=enemyAttack(served.turn(),'沿轨冲撞');
    const solo=enemyAttack(cut.turn(),'沿轨冲撞');
    assert.equal(rally.spDamage-solo.spDamage,18);
    assert.match(rally.text,/调车机拉紧/);
    assert.deepEqual(battleWarnings(served.snapshot()),[]);
    const both=swept.groups().find(g=>g.definitionId==='train_switcher').unitIds;
    const attacks=swept.turn(swept.attack('secondary',both[0]));
    const defeated=attacks.filter(e=>e.actorId===HERO && e.defeated).map(e=>e.targetId);
    assert.deepEqual(defeated,both);
    assert.doesNotMatch(enemyAttack(attacks,'沿轨冲撞').text,/调车机拉紧/);
    assert.deepEqual(swept.groups().map(g=>g.definitionId),['train']);
});

test('disabling train support removes only escorts from a saved field encounter',()=>{
    const survivors=[{definitionId:'train',hp:731},{definitionId:'train_switcher',hp:20}];
    const battle=encounter(trainContract,{survivors,flags:{GRAVEL_SUPPORT:true}});
    const units=battle.snapshot().ecs.entities.flatMap(e=>e.components.battleUnit?.side==='enemy'?[e.components.battleUnit]:[]);
    assert.deepEqual(units.map(({definitionId,hp})=>[definitionId,hp]),[['train',731]]);
});

function trainAtlas(){
    const atlas=require('../assets/resources/gameplay/v1/monsters-animations.json');
    // V1Resources adds the existing standalone crawler to the six-species atlas.
    return {monsters:[...atlas.monsters,{id:'r03_windlock_keeper',texture:'keeper',
        frames:[{rect:{x:0,y:0,width:192,height:128}}]}]};
}

test('the full train formation keeps the charge lamps and target slots below the header',()=>{
    const monsters=trainAtlas();
    const assets={hero:{},tank:{},monsters};
    const battle=encounter(trainContract);
    battle.turn();
    const snapshot=battle.snapshot();
    const playback=new BattlePlayback();
    playback.observe(snapshot);
    playback.skip();
    for (const portrait of [false,true]) {
        const frame=composeBattleScene(assets,snapshot,playback,0,'',[],portrait);
        const sprites=frame.sprites.filter(sprite=>sprite.enemyId);
        assert.equal(sprites.length,3);
        assert.ok(sprites[0].y>=28);
        assert.ok(frame.over.some(shape=>shape.color==='#ffd775'));
        for (const [index,sprite] of sprites.entries()) {
            const {x,y}=battleEnemySlot(3,index,portrait,'train');
            assert.equal(sprite.x+sprite.w/2,x);
            assert.equal(sprite.y+sprite.h,y);
        }
        const escorts=sprites.slice(1).map(sprite=>sprite.enemyId);
        const selected=composeBattleScene(assets,snapshot,playback,0,'',escorts,portrait);
        const arrows=selected.over.filter(shape=>shape.color==='#fff0ac');
        assert.equal(arrows.length,10);
        for(const mark of arrows) for(const hull of sprites){
            assert.ok(mark.x+mark.w<=hull.x || mark.x>=hull.x+hull.w ||
                mark.y+mark.h<=hull.y || mark.y>=hull.y+hull.h,'the targeting arrow touches another vehicle');
        }
        if (portrait) {
            assert.ok(sprites[0].y+sprites[0].h <= sprites[1].y+sprites[1].h-Math.max(132,sprites[1].h));
        }
    }
});

test('both new contracts settle victory rewards with earlier-region vehicle equipment and valid atlas art',()=>{
    const monsters=trainAtlas();
    const variants=['cutter','train','train_switcher'].map(id=>monsterPose({monsters},id));
    assert.ok(variants.every(variant=>variant?.rect.width>0 && variant.tint));
    assert.equal(variants[1].texture,'keeper');
    assert.equal(variants[2].rect,monsters.monsters.find(m=>m.id==='r01_rivet_jaw').frames[0].rect);
    assert.ok(variants[2].scale<variants[0].scale);
    assert.equal(new Set(variants.map(variant=>variant.tint)).size,3);
    for (const [contract,flags,gold,exp,collection] of [
        [cutterContract,{GRAVEL_POWER:true},510,460,/梁钳/],
        [trainContract,{GRAVEL_SUPPORT:true},650,510,/许哨/],
    ]) {
        const battle=encounter(contract,{flags});
        assert.equal(battleBounty(contract.id,contract.objectId).payout,contract.payout);
        assert.match(battleBounty(contract.id,contract.objectId).collection,collection);
        for(let i=0;i<12 && battle.snapshot().battle.phase==='command';i++) {
            const warned=battleWarnings(battle.snapshot()).length>0;
            battle.turn(warned?defend:battle.attack());
        }
        const victory=battle.snapshot().battle;
        assert.equal(victory.outcome,'victory');
        assert.equal(victory.gold,gold);
        assert.equal(victory.experience,exp);
        assert.match(victory.log.join('\n'),collection);
        assert.ok(named(battle.snapshot(),TANK).vehicle.sp>1000);
    }
});
