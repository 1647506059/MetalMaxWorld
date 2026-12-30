const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const logic = file => require(path.resolve(__dirname, process.env.MMW_FALLS_LOGIC_BUILD || '../.logic-build', file));
const { battleBounty, scytheContract, echoContract, enemies } = logic('content/definitions/BattleDefinition');
const { chapterItems } = logic('content/definitions/ChapterItems');
const { maps } = logic('content/registries/maps.generated');
const { GameWorld } = logic('simulation/GameWorld');
const { HERO, INVENTORY, TANK } = logic('simulation/contracts/Contracts');
const { startBattle } = logic('simulation/systems/BattleSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { battleWarnings, enemyGroups } = loadPresentation('presentation/shared/BattleTargets.ts');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');

const defend = {type:'Defend'};
const rifle = 'item.tower.flare';
const hit = (events, actorId) => events.find(event => event.actorId === actorId && event.kind === 'attack');
const enemyHit = (events, actionName) => events.find(event => event.weapon === 'enemy' && event.actionName === actionName);

function fixture(contract, {flags = {}, mode = 'drive', weapon, mainGun = 'item.fc.48', allies = [], drivingTalent = 5,
    seed = 6400} = {}) {
    const world = new GameWorld(maps);
    const { ecs, state } = world;
    Object.assign(state.flags, flags);
    const find = id => ecs.query('identity').find(entity => ecs.get(entity, 'identity').persistentId === id);
    const hero = find(HERO), tank = find(TANK), bag = find(INVENTORY);
    const position = ecs.get(hero, 'position');
    const actor = { ...ecs.get(hero, 'actor'), hp:230, maxHp:230, level:6, footTalent:2, drivingTalent, weapon };
    const vehicle = { ...ecs.get(tank, 'vehicle'), sp:1500, maxSp:1500, ammo:mainGun === 'item.fc.48' ? 32 : 48,
        mainGun, secondaryGun:'item.bridge.riveter', engine:'item.fc.82' };
    ecs.set(hero, 'actor', actor);
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode });
    ecs.set(tank, 'vehicle', vehicle);
    const ids = [HERO];
    for (const [index, setup] of allies.entries()) {
        const id = `fixture.ally.${index}`, carId = `fixture.car.${index}`;
        ids.push(id);
        ecs.create({ identity:{persistentId:carId,kind:'vehicle',templateId:carId}, position, vehicle:{...vehicle} });
        ecs.create({ identity:{persistentId:id,kind:'actor',templateId:id}, position,
            actor:{ ...actor, weapon:setup.weapon, footTalent:setup.footTalent ?? 1, drivingTalent:setup.drivingTalent ?? 5 },
            partyMember:{name:`队员 ${index + 1}`,role:'mechanic',home:position},
            driver:{actorId:id,vehicleId:carId,mode:setup.mode ?? 'drive'} });
    }
    ecs.flush();
    state.random.battle = seed;
    startBattle(ecs, state, contract.tableId, 'visible', contract.objectId, 'fixture', () => {});
    const units = () => ecs.query('battleEnemy').map(entity => ecs.get(entity, 'battleUnit'));
    const shoot = (weapon, type = contract === scytheContract ? 'scythe' : 'echo') =>
        ({type:'Attack',weapon,targetId:units().find(unit => unit.definitionId === type && unit.hp > 0).unitId});
    const snapshot = () => world.snapshot();
    const turn = (actions = [], roll) => {
        if (roll !== undefined) state.random.battle = roll;
        const events = [];
        for (const [index, actorId] of ids.entries()) {
            const result = world.dispatch(snapshot().commandSequence + 1, {
                type:'BattleAction', battleId:state.battle.id, action:{ ...(actions[index] ?? defend), actorId },
            });
            assert.ok(result.ok, result.error);
            events.push(...result.events.filter(event => event.type === 'BattleActionResolved').map(event => event.data));
        }
        return events;
    };
    const disrupt = type => {
        const entity = ecs.query('battleEnemy').find(entity => ecs.get(entity, 'battleUnit').definitionId === type);
        ecs.set(entity, 'battleUnit', {...ecs.get(entity,'battleUnit'),disrupted:true});
        ecs.flush();
    };
    return { ids, turn, shoot, units, snapshot, disrupt, money:() => ecs.get(bag,'inventory').money,
        vehicle:() => ecs.get(tank,'vehicle') };
}

test('luring the scythe onto the platform removes cable cover and weakens the telegraphed strike', () => {
    const rail = fixture(scytheContract), platform = fixture(scytheContract, {flags:{FALLS_LURE:true}});
    const firstShot = battle => hit(battle.turn([battle.shoot('main')],6400), HERO);
    assert.ok(firstShot(platform).damage > 2 * firstShot(rail).damage);
    assert.deepEqual(battleWarnings(rail.snapshot()), ['悬索镰将使出吊索摆镰']);
    assert.deepEqual(battleWarnings(platform.snapshot()), ['悬索镰将使出台沿劈击']);
    const railStrike = enemyHit(rail.turn([],6400), '吊索摆镰');
    const platformStrike = enemyHit(platform.turn([],6400), '台沿劈击');
    assert.ok(railStrike.damage > platformStrike.damage);
    const open = fixture(scytheContract), lured = fixture(scytheContract, {flags:{FALLS_LURE:true}});
    // First roll ~8.06%, above the base miss rate but inside the cable evasion window.
    const attack = battle => hit(battle.turn([battle.shoot('main')],1280), HERO);
    assert.match(attack(open).text, /未命中.*借吊索/);
    assert.equal(attack(lured).miss, false);
    const interrupted = fixture(scytheContract);
    interrupted.disrupt('scythe');
    interrupted.turn();
    assert.deepEqual(battleWarnings(interrupted.snapshot()), []);
    assert.ok(enemyHit(interrupted.turn([],6400), '横镰扫击'));
});

test('echo decoys are a separate target group, cover the real unit, and lose power when the beacon stops', () => {
    const live = fixture(echoContract), silent = fixture(echoContract,{flags:{TOWER_SILENT:true}});
    assert.deepEqual(enemyGroups(live.snapshot()).map(g => [g.name,g.unitIds.length]), [['伪报机真身',1],['伪报机分身',2]]);
    assert.deepEqual(enemyGroups(silent.snapshot()).map(g => [g.name,g.unitIds.length]), [['伪报机真身',1]]);
    assert.notEqual(enemies.echo.spriteId,enemies.echo_decoy.spriteId);
    const shot = battle => hit(battle.turn([battle.shoot('main')],2224), HERO);
    assert.match(shot(live).text, /未命中.*假信号/);
    assert.equal(shot(silent).miss, false);
    assert.deepEqual(battleWarnings(live.snapshot()), ['伪报机真身将使出假信标压射']);
    assert.deepEqual(battleWarnings(silent.snapshot()), ['伪报机真身将使出近距点射']);
    const hits = live.turn([live.shoot('secondary','echo_decoy')],6400)
        .filter(event => event.actorId === HERO && ['attack','splash'].includes(event.kind));
    assert.deepEqual(hits.map(attack => [attack.targetName,attack.defeated]), [['伪报机分身',true],['伪报机分身',true]]);
    assert.equal(live.vehicle().ammo, 31);
    assert.equal(shot(live).miss, false);
});

test('the flare marks only a hit, only for later allies and only on that target until the round ends', () => {
    assert.equal(chapterItems[rifle]?.attack,140);
    assert.equal(chapterItems[rifle]?.target,'single');
    const setup = {mode:'walk',weapon:rifle,allies:[{}]};
    const marked = fixture(echoContract,setup);
    const menu = new BattleMenu();
    assert.match(menu.view(marked.snapshot(),true).entries.find(entry => entry.id === 'attack').hint,
        /标灯枪.*本回合.*后手队友.*同一目标.*20 个百分点/);
    const attack = (battle,seed,gunnerTarget = 'echo') => battle.turn(
        [battle.shoot('personal'),battle.shoot('main',gunnerTarget)],seed);
    // The gunner's 28.1% roll misses through signal interference without the mark.
    const withMark = attack(marked,5443);
    assert.match(hit(withMark,HERO).text,/目标已标亮/);
    assert.equal(hit(withMark,marked.ids[1]).miss,false);
    assert.match(hit(withMark,marked.ids[1]).text,/标灯指示/);
    assert.equal(hit(marked.turn([defend,marked.shoot('main')],2224),marked.ids[1]).miss,true);

    const missed = fixture(echoContract,setup), unrelated = fixture(echoContract,setup);
    const miss = attack(missed,9);
    assert.equal(hit(miss,HERO).miss,true);
    assert.equal(hit(miss,missed.ids[1]).miss,true);
    assert.doesNotMatch(hit(miss,missed.ids[1]).text,/标灯指示/);
    const other = attack(unrelated,5452,'echo_decoy');
    assert.equal(hit(other,HERO).miss,false);
    assert.equal(hit(other,unrelated.ids[1]).miss,true);
    assert.doesNotMatch(hit(other,unrelated.ids[1]).text,/标灯指示/);

    const early = fixture(echoContract,{...setup,allies:[{drivingTalent:6}]});
    const earlyShot = attack(early,2224);
    assert.equal(hit(earlyShot,early.ids[1]).miss,true);
    assert.equal(hit(earlyShot,HERO).miss,false);
    assert.ok(earlyShot.indexOf(hit(earlyShot,early.ids[1])) < earlyShot.indexOf(hit(earlyShot,HERO)));
});

test('a second flare hit does not stack its bonus', () => {
    const battle = fixture(scytheContract,{mode:'walk',weapon:rifle,
        allies:[{mode:'walk',weapon:rifle},{drivingTalent:3}]});
    // Cable cover gives 38% miss. Two successful marks still leave an 18%
    // miss threshold, so the third actor's ~13.89% roll must miss.
    const events = battle.turn([battle.shoot('personal'),battle.shoot('personal'),battle.shoot('main')],1301);
    assert.equal(hit(events,HERO).miss,false);
    assert.equal(hit(events,battle.ids[1]).miss,false);
    assert.equal(hit(events,battle.ids[2]).miss,true);
    assert.match(hit(events,battle.ids[2]).text,/标灯指示/);
    assert.equal(events.filter(event => /目标已标亮/.test(event.text)).length,1);
});

test('both visible bounties are winnable without side tasks and report fixed local payouts', () => {
    for (const [contract,payout,gold,mainGun] of [
        [scytheContract,60000,230,'item.fc.49'],[echoContract,78000,280,'item.fc.48'],
    ]) {
        for (const seed of [71,20261228,0xfafad]) {
            const battle = fixture(contract,{mainGun,drivingTalent:2,seed});
            const before = battle.money();
            const flee = battle.turn([{type:'Flee'}]);
            assert.match(flee.find(event => event.kind === 'flee').text,/特殊敌人无法逃跑/);
            for (let i = 0; i < 9 && battle.snapshot().battle.phase === 'command'; i++) {
                const decoys = battle.units().some(unit => unit.definitionId === 'echo_decoy' && unit.hp > 0);
                battle.turn([decoys ? battle.shoot('secondary','echo_decoy') : battle.shoot('main')]);
            }
            const result = battle.snapshot().battle;
            assert.equal(result.outcome,'victory');
            assert.ok(battle.vehicle().sp > 0);
            assert.equal(result.gold,gold);
            assert.equal(battle.money() - before,gold);
            assert.equal(battleBounty(undefined,contract.objectId).payout,payout);
            assert.ok(result.log.some(line => line.includes(`赏金 ${payout}G`)));
        }
    }
});
