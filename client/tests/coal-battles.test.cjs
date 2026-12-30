const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const logic = file => require(path.resolve(__dirname, '../.logic-build', file));
const { battleBounty, furnaceContract, pupaContract } = logic('content/definitions/BattleDefinition');
const { chapterItems } = logic('content/definitions/ChapterItems');
const { maps } = logic('content/registries/maps.generated');
const { GameWorld } = logic('simulation/GameWorld');
const { HERO, INVENTORY, TANK } = logic('simulation/contracts/Contracts');
const { startBattle } = logic('simulation/systems/BattleSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { battleWarnings } = loadPresentation('presentation/shared/BattleTargets.ts');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');

const fan = 'item.fc.d5';
const cloak = 'item.coal.cloak';
const defend = {type:'Defend'};
const heroHit = events => events.find(event => event.actorId === HERO && event.kind === 'attack');
const enemyHit = events => events.find(event => event.weapon === 'enemy');

function fixture(contract, {flags = {}, mode = contract === pupaContract ? 'walk' : 'drive', hp = 120,
    actor = {}, mainGun = 'item.fc.49', fans = [], extinguisher = false, seed = 6400} = {}) {
    const world = new GameWorld(maps);
    const { ecs, state } = world;
    Object.assign(state.flags, flags);
    const find = id => ecs.query('identity').find(entity => ecs.get(entity, 'identity').persistentId === id);
    const hero = find(HERO), tank = find(TANK), bag = find(INVENTORY);
    ecs.set(hero, 'actor', { ...ecs.get(hero, 'actor'), hp, maxHp:hp, level:6, footTalent:2, drivingTalent:2, ...actor });
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode });
    ecs.set(tank, 'position', ecs.get(hero, 'position'));
    ecs.set(tank, 'vehicle', { ...ecs.get(tank, 'vehicle'), sp:1500, maxSp:1500, ammo:48, mainGun });
    const inventory = ecs.get(bag, 'inventory');
    if (extinguisher) inventory.items.push({instanceId:'fixture.fire',templateId:'item.fc.9e'});
    inventory.items.push(...fans.map((ownerId,index) => ({instanceId:'fixture.fan.'+index,templateId:fan,ownerId})));
    ecs.set(bag, 'inventory', inventory);
    ecs.flush();
    state.random.battle = seed;
    startBattle(ecs, state, contract.tableId, 'visible', contract.objectId, 'fixture', () => {});

    const snapshot = () => world.snapshot();
    const unit = () => ecs.get(ecs.query('battleEnemy')[0], 'battleUnit');
    const shoot = () => ({type:'Attack',weapon:mode === 'walk' ? 'personal' : 'main',targetId:unit().unitId});
    const dispatch = command => world.dispatch(snapshot().commandSequence + 1, {battleId:state.battle.id,...command});
    const command = action => dispatch({type:'BattleAction',action});
    const turn = (action = defend, roll) => {
        if (roll !== undefined) state.random.battle = roll;
        const result = command(action);
        assert.ok(result.ok,result.error);
        return result.events.filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    };
    return { snapshot, shoot, command, turn, finish:() => dispatch({type:'FinishBattle'}),
        hp:() => ecs.get(hero,'actor').hp, sp:() => ecs.get(tank,'vehicle').sp, money:() => ecs.get(bag,'inventory').money };
}

test('the furnace warns a turn in advance and the valve reduces its fire against a defending tank', () => {
    const regular = fixture(furnaceContract);
    const vented = fixture(furnaceContract,{flags:{COAL_VALVE:true}});
    assert.deepEqual(battleWarnings(regular.snapshot()), []);
    assert.match(regular.turn().find(event => event.kind === 'aim').text,/进气孔亮起.*下回合.*可防御/);
    vented.turn();
    assert.deepEqual(battleWarnings(regular.snapshot()), ['喷炉车将使出高压喷火']);
    assert.deepEqual(battleWarnings(vented.snapshot()), ['喷炉车将使出泄压喷火']);
    const high = enemyHit(regular.turn(defend,6400));
    const low = enemyHit(vented.turn(defend,6400));
    assert.equal(high.effect,'fire');
    assert.equal(high.damage,high.spDamage);
    assert.ok(low.damage > 0 && low.damage < high.damage);
    assert.deepEqual(battleWarnings(regular.snapshot()), []);
    assert.equal(enemyHit(regular.turn(defend,6400)).actionName,'履带推撞');
    const attacking = fixture(furnaceContract);
    attacking.turn();
    assert.ok(enemyHit(attacking.turn(attacking.shoot(),6400)).damage > high.damage);
});

test('fire resistance applies only to equipped walking actors or the tank actually carrying the fan', () => {
    const damage = options => {
        const battle = fixture(furnaceContract,options);
        battle.turn();
        return enemyHit(battle.turn(defend,6400));
    };
    const exposed = damage();
    const cooled = damage({fans:[TANK]});
    assert.equal(cooled.damage,Math.floor(exposed.damage*55/100));
    assert.equal(damage({fans:[TANK,TANK]}).damage,cooled.damage);
    assert.equal(damage({fans:['fixture.other-car'],actor:{armor:cloak}}).damage,exposed.damage);
    assert.match(cooled.text,/冷风机减轻/);
    assert.equal(chapterItems[cloak].defense,58);
    const walking = damage({mode:'walk',fans:[TANK]});
    assert.equal(walking.damage,damage({mode:'walk'}).damage);
    assert.equal(walking.damage,walking.hpDamage);
    const covered = damage({mode:'walk',actor:{armor:cloak}});
    const equalDefense = damage({mode:'walk',actor:{armor:'item.r01.default_workwear',head:'item.fc.05',legs:'item.fc.13'}});
    assert.equal(covered.hpDamage,Math.floor(equalDefense.hpDamage*65/100));
    assert.ok(covered.hpDamage < walking.hpDamage);
    assert.match(covered.text,/耐热斗篷减轻/);
});

test('the shade defeats the shell and weakens the flash, while the unshaded pupa exposes a counterattack window', () => {
    const bright = fixture(pupaContract,{actor:{weapon:'item.tower.flare'}});
    const shady = fixture(pupaContract,{actor:{weapon:'item.tower.flare'},flags:{COAL_SHADE:true}});
    const menu = new BattleMenu();
    assert.match(menu.view(bright.snapshot(),true).context,/闭合时伤害减半.*防御强光.*开壳攻击/);
    assert.match(menu.view(shady.snapshot(),true).context,/反射外壳失效/);
    const attack = battle => heroHit(battle.turn(battle.shoot(),6400));
    const blocked = attack(bright);
    const full = attack(shady);
    assert.equal(blocked.damage,Math.floor(full.damage/2));
    assert.match(blocked.text,/反射外壳.*一半伤害/);
    assert.deepEqual(battleWarnings(bright.snapshot()), ['玻璃蛹将使出聚光反射']);
    assert.deepEqual(battleWarnings(shady.snapshot()), ['玻璃蛹将使出散光照射']);
    const glare = enemyHit(bright.turn(defend,6400));
    const diffuse = enemyHit(shady.turn(defend,6400));
    assert.match(glare.text,/趁机攻击/);
    assert.ok(glare.damage > diffuse.damage);
    assert.deepEqual(battleWarnings(bright.snapshot()), []);
    assert.deepEqual(battleWarnings(shady.snapshot()), []);
    assert.doesNotMatch(attack(bright).text,/反射外壳/);
});

test('the pupa battle disallows boarding even if the walking party is at its parked vehicle', () => {
    const battle = fixture(pupaContract);
    const menu = new BattleMenu();
    menu.choose('auxiliary',battle.snapshot(),true);
    menu.choose('boarding',battle.snapshot(),true);
    assert.match(menu.view(battle.snapshot(),true).context,/温室内只能步战/);
    assert.equal(menu.view(battle.snapshot(),true).entries.find(entry => entry.id === 'board').enabled,false);
    const attempt = battle.command({type:'ChangeTravelMode',mode:'drive'});
    assert.equal(attempt.ok,false);
    assert.match(attempt.error,/温室内只能步战/);
    assert.equal(battle.snapshot().battle.round,0);
});

test('solo hunters with C19 gear can beat both contracts without using map levers', () => {
    for (const [contract,payout,gold,defeated,options] of [
        [furnaceContract,92000,340,'COAL_FURNACE_DEFEATED',{mainGun:'item.fc.49'}],
        [furnaceContract,92000,340,'COAL_FURNACE_DEFEATED',{mainGun:'item.fc.4b'}],
        [pupaContract,110000,420,'COAL_PUPA_DEFEATED',{hp:80,actor:{weapon:'item.tower.flare',head:'item.wind.goggles',armor:'item.r02.dust_coat',legs:'item.bridge.boots'}}],
        [pupaContract,110000,420,'COAL_PUPA_DEFEATED',{hp:110,actor:{weapon:'item.fc.3b',head:'item.wind.goggles',armor:'item.r02.dust_coat',legs:'item.bridge.boots'}}],
    ]) {
        for (const seed of [71,20261228,0xfafad]) {
            const battle = fixture(contract,{...options,seed});
            const before = battle.money();
            for (let i = 0; i < 12 && battle.snapshot().battle.phase === 'command'; i++) {
                const warned = battleWarnings(battle.snapshot()).length;
                battle.turn(warned ? defend : battle.shoot());
            }
            const snapshot = battle.snapshot();
            assert.equal(snapshot.battle.outcome,'victory',[contract.id+' seed '+seed,...snapshot.battle.log].join('\n'));
            assert.ok(battle.hp() > 0 && battle.sp() > 0);
            assert.equal(snapshot.battle.gold,gold);
            assert.equal(battle.money() - before,gold);
            assert.equal(battleBounty(undefined,contract.objectId).payout,payout);
            assert.ok(snapshot.battle.log.some(line => line.includes(`赏金 ${payout}G`)));
            const finished = battle.finish();
            assert.ok(finished.ok,finished.error);
            assert.equal(finished.snapshot.flags[defeated],true);
            assert.equal(finished.snapshot.rewards[contract.id],'pending');
            assert.equal(battle.money() - before,gold);
        }
    }
});

test('walking into the flame leaves two burn ticks, guarding or driving prevents ignition and the cloak halves the ticks',()=>{
    for (const [options,expected] of [[{},6],[{actor:{armor:cloak}},3],[{mode:'drive'},0],[{guard:true},0]]){
        const b=fixture(furnaceContract,{mode:'walk',hp:460,...options});
        b.turn(defend);
        const fire=b.turn(options.guard?defend:b.shoot(),6400);
        assert.equal(enemyHit(fire)?.effect,'fire');
        const burn=()=>b.snapshot().ecs.entities.find(e=>e.components.driver).components.battleUnit.burn;
        assert.equal(burn()?.turns??0,expected?2:0);
        assert.ok(!fire.some(e=>e.kind==='burn'));
        for(let i=0;i<2;i++){
            const hp=b.hp(),events=b.turn(defend,6400);
            const tick=events.find(e=>e.kind==='burn');
            assert.equal(tick?.hpDamage??0,expected);
            if(expected) {
                assert.equal(tick.hp,b.hp());
                assert.equal(b.hp(),hp-(enemyHit(events)?.hpDamage??0)-expected);
            }
        }
        assert.equal(burn(),undefined);
    }
});

test('extinguisher only spends a charge on a burning party member, and is preselected over healing',()=>{
    const b=fixture(furnaceContract,{mode:'walk',hp:460,extinguisher:true});
    const use={type:'Item',actorId:HERO,itemId:'extinguish',targetId:HERO};
    const count=()=>b.snapshot().ecs.entities.find(e=>e.components.inventory).components.inventory.items.filter(i=>i.templateId==='item.fc.9e').length;
    assert.match(b.command(use).error,/没有着火/);
    assert.equal(count(),1);
    b.turn(defend);
    b.turn(b.shoot(),6400);
    const menu=new BattleMenu(),s=b.snapshot();
    menu.choose('items',s,true);
    const chosen=menu.view(s,true).entries[menu.initialCursor(s)];
    assert.equal(chosen.id,'extinguish');
    assert.match(menu.view(s,true).context,/灼伤每回合损失 6 HP/);
    assert.match(chosen.detail,/着火 2 回合 → 扑灭/);
    const events=b.turn(use);
    assert.equal(count(),0);
    assert.match(events.find(e=>e.kind==='cleanse').text,/灭火器/);
    assert.ok(!events.some(e=>e.kind==='burn'));
    assert.ok(!b.turn(defend).some(e=>e.kind==='burn'));
});
