const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { enemies } = require('../.logic-build/content/definitions/BattleDefinition');
const { HERO, TANK, INVENTORY } = require('../.logic-build/simulation/contracts/Contracts');
const { startBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { vehicleAttack } = require('../.logic-build/simulation/systems/VehicleSystem');
const { maps } = require('../.logic-build/content/registries/maps.generated');

const fighterId = 'actor.companion.fighter';
const bugle = 'item.fc.9c';
const smoke = 'item.fc.9f';
const radar = 'item.fc.d7';

function fixture({ items = [], heroMode = 'drive', enemyId = 'reed_snail' } = {}) {
    const game = new GameWorld(maps);
    const { ecs, state } = game;
    const find = id => ecs.query('identity').find(entity => ecs.get(entity, 'identity').persistentId === id);
    const hero = find(HERO), tank = find(TANK), inventory = find(INVENTORY);
    const home = ecs.get(hero, 'position');
    const vehicle = {
        ...ecs.get(tank, 'vehicle'), sp: 24, ammo: 7, secondaryGun: 'item.machine_gun',
        special: 'item.r01.impulse_bay', mountSlots: ['mainGun', 'secondaryGun', 'special'],
        specialAmmo: 3, loadedShells: { 'shell.fragment': 1 },
    };
    ecs.set(tank, 'vehicle', vehicle);
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode: heroMode });
    ecs.set(hero, 'actor', { ...ecs.get(hero, 'actor'), hp: 50 });
    const fighterTank = ecs.create({
        identity: { persistentId: GARAGE_SECOND, kind: 'vehicle', templateId: GARAGE_SECOND },
        position: home,
        vehicle: { ...vehicle },
    });
    const fighter = ecs.create({
        identity: { persistentId: fighterId, kind: 'actor', templateId: fighterId },
        actor: { hp: 50, maxHp: 61, level: 1, footTalent: 4, drivingTalent: 2 },
        position: home,
        partyMember: { name: '乔临', role: 'fighter', home },
        driver: { actorId: fighterId, vehicleId: GARAGE_SECOND, mode: 'drive' },
    });
    const bag = ecs.get(inventory, 'inventory');
    items.forEach(([templateId, ownerId], index) => bag.items.push({ templateId, ownerId, instanceId: `support.${index}` }));
    ecs.set(inventory, 'inventory', bag);
    ecs.flush();

    const updateUnit = (entity, patch) => {
        ecs.set(entity, 'battleUnit', { ...ecs.get(entity, 'battleUnit'), ...patch });
        ecs.flush();
    };
    const start = () => {
        startBattle(ecs, state, 'encounter.r01.bounty', 'random', null, 'fixture', () => {}, undefined,
            [{ definitionId: enemyId, hp: enemies[enemyId].hp }]);
        const enemy = ecs.query('battleEnemy')[0];
        updateUnit(hero, { speed: 30 });
        updateUnit(fighter, { speed: 20 });
        return enemy;
    };
    const enemy = start();
    const dispatch = command => game.dispatch(game.snapshot().commandSequence + 1, command);
    const command = (actorId, action) => dispatch({ type: 'BattleAction', battleId: state.battle.id, action: { ...action, actorId } });
    const defend = { type: 'Defend' };
    const round = (leader = defend, companion = defend, { seed = 2000, sleep = true } = {}) => {
        state.random.battle = seed;
        if (sleep) updateUnit(enemy, { sleepActions: 1 });
        const queued = command(HERO, leader);
        assert.ok(queued.ok, queued.error);
        const result = command(fighterId, companion);
        assert.ok(result.ok, result.error);
        return result.events.filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    };
    const supply = (itemId, targetId) => ({ type: 'Item', itemId, targetId });
    const shot = (weapon = 'secondary') => ({ type: 'Attack', weapon, targetId: ecs.get(enemy, 'battleUnit').unitId });
    const remaining = templateId => ecs.get(inventory, 'inventory').items.filter(item => item.templateId === templateId);
    const resources = () => structuredClone({
        hero: ecs.get(hero, 'actor'), fighter: ecs.get(fighter, 'actor'),
        tank: ecs.get(tank, 'vehicle'), fighterTank: ecs.get(fighterTank, 'vehicle'),
    });
    return { game, ecs, state, hero, fighter, start, round, command, supply, shot, remaining, resources, dispatch };
}

const attackBy = (cues, actorId) => cues.find(cue => cue.kind === 'attack' && cue.actorId === actorId);
const enemyAttack = cues => cues.find(cue => cue.kind === 'attack' && cue.weapon === 'enemy');

test('a reusable bugle gives its chosen ally 20% power for one weapon attack', () => {
    const f = fixture({ items: [[bugle, HERO]] });
    const resources = f.resources();
    const initialBugle = f.remaining(bugle);
    const rally = f.supply('bugle', fighterId);
    const effect = f.round(rally).find(cue => cue.kind === 'support');
    assert.deepEqual([effect.actorId, effect.targetId, effect.effect, effect.value], [HERO, fighterId, 'rally', 20]);
    assert.equal(f.ecs.get(f.hero, 'battleUnit').rally, undefined);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').rally, 20);
    assert.deepEqual(f.resources(), resources);
    assert.deepEqual(f.remaining(bugle), initialBugle);

    const before = f.game.snapshot();
    assert.match(f.command(HERO, rally).error, /仍在生效/);
    assert.deepEqual(f.game.snapshot(), before);
    const attack = attackBy(f.round(undefined, f.shot()), fighterId);
    const ordinary = attackBy(f.round(undefined, f.shot()), fighterId);
    const base = vehicleAttack(resources.fighterTank, 'secondary');
    // Seed 2000 hits and contributes zero damage variance for both shots.
    assert.equal(attack.miss, false);
    assert.equal(ordinary.miss, false);
    assert.equal(attack.damage - ordinary.damage, Math.floor(base * 1.2) - base);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').rally, undefined);
    assert.deepEqual(f.resources(), resources);

    assert.equal(f.round(rally).find(cue => cue.kind === 'support').value, 20);
    const missed = attackBy(f.round(undefined, f.shot(), { seed: 750 }), fighterId);
    assert.equal(missed.miss, true);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').rally, undefined);
    assert.deepEqual(f.remaining(bugle), initialBugle);
});

test('smoke spends one copy, gives only its chosen ally 40 points of evasion, and expires on the next incoming attack', () => {
    const f = fixture({ items: [[smoke, HERO], [smoke, HERO], [smoke, fighterId]], enemyId: 'jaw' });
    const resources = f.resources();
    const conceal = f.supply('smoke', fighterId);
    const cues = f.round(conceal, conceal);
    assert.deepEqual(cues.filter(cue => cue.kind === 'support').map(cue => [cue.actorId, cue.targetId, cue.effect, cue.value]),
        [[HERO, fighterId, 'smoke', 40]]);
    assert.ok(cues.some(cue => cue.actorId === fighterId && cue.kind === 'disabled' && cue.actionName === '道具已保留'));
    assert.deepEqual(f.remaining(smoke).map(item => item.instanceId), ['support.1', 'support.2']);
    assert.equal(f.ecs.get(f.hero, 'battleUnit').smoke, undefined);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').smoke, 40);
    assert.deepEqual(f.resources(), resources);

    const before = f.game.snapshot();
    assert.match(f.command(HERO, conceal).error, /仍在生效/);
    assert.deepEqual(f.game.snapshot(), before);
    // Seeds pick the leader at a 20.33% miss roll, or the ally at a 47.78% miss roll.
    const leaderHit = enemyAttack(f.round(undefined, undefined, { seed: 13, sleep: false }));
    assert.deepEqual([leaderHit.targetId, leaderHit.miss], [HERO, false]);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').smoke, 40);
    const allyDodge = enemyAttack(f.round(undefined, undefined, { seed: 8286, sleep: false }));
    assert.deepEqual([allyDodge.targetId, allyDodge.miss, allyDodge.hpDamage, allyDodge.spDamage], [fighterId, true, 0, 0]);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').smoke, undefined);
    const allyHit = enemyAttack(f.round(undefined, undefined, { seed: 8286, sleep: false }));
    assert.deepEqual([allyHit.targetId, allyHit.miss], [fighterId, false]);

    // At 48.04%, the attack connects even with smoke and still consumes the protection.
    const beyondBonus = enemyAttack(f.round(conceal, undefined, { seed: 10318, sleep: false }));
    assert.deepEqual([beyondBonus.targetId, beyondBonus.miss], [fighterId, false]);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').smoke, undefined);
    assert.deepEqual(f.remaining(smoke).map(item => item.instanceId), ['support.2']);
});

test('unused rally and smoke disappear when combat ends and their items keep their normal consumption', () => {
    const f = fixture({ items: [[bugle, HERO], [smoke, fighterId]] });
    const initialBugle = f.remaining(bugle);
    f.round(f.supply(bugle, fighterId), f.supply(smoke, fighterId));
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').rally, 20);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').smoke, 40);
    f.round({ type: 'Flee' });
    assert.equal(f.state.battle.outcome, 'fled');
    const finished = f.dispatch({ type: 'FinishBattle', battleId: f.state.battle.id });
    assert.ok(finished.ok, finished.error);
    assert.equal(f.state.battle, null);
    assert.ok(!f.ecs.has(f.fighter, 'battleUnit'));

    f.start();
    const fighter = f.ecs.get(f.fighter, 'battleUnit');
    assert.equal(fighter.rally, undefined);
    assert.equal(fighter.smoke, undefined);
    assert.deepEqual(f.remaining(bugle), initialBugle);
    assert.deepEqual(f.remaining(smoke), []);
});

test('a tank radar adds six points of weapon accuracy on its own vehicle without stacking', () => {
    for (const [owners, seed, leaderMisses, companionMisses] of [
        [[], 750, true, true],
        [[TANK], 750, false, true],
        [[GARAGE_SECOND], 750, true, false],
        [[TANK], 320, false, true],
        [[TANK], 300, true, true],
        [[TANK, TANK], 300, true, true],
    ]) {
        const f = fixture({ items: owners.map(owner => [radar, owner]) });
        const before = f.resources(), radars = f.remaining(radar);
        // Seeds 320 and 300 bracket the 2% radar miss chance at 2.01% and 1.79%.
        // Seed 750 rolls 4.65%, below the unaided 8% miss chance.
        const leader = attackBy(f.round(f.shot(), undefined, { seed }), HERO);
        const companion = attackBy(f.round(undefined, f.shot(), { seed }), fighterId);
        assert.deepEqual([leader.miss, companion.miss], [leaderMisses, companionMisses]);
        assert.deepEqual(f.resources(), before);
        assert.deepEqual(f.remaining(radar), radars);
    }
    const onFoot = fixture({ items: [[radar, TANK]], heroMode: 'walk' });
    assert.equal(attackBy(onFoot.round(onFoot.shot('personal'), undefined, { seed: 750 }), HERO).miss, true);
});

test('a tank radar applies to all of its mounted weapons and each shot spends only its own ammunition', () => {
    for (const [weapon, shellId, expenditure] of [
        ['main', undefined, { ammo: 6 }],
        ['main', 'shell.fragment', { loadedShells: {} }],
        ['special', undefined, { specialAmmo: 2 }],
    ]) {
        for (const hasRadar of [false, true]) {
            const f = fixture({ items: hasRadar ? [[radar, TANK]] : [], enemyId: 'silt_jaw' });
            const before = f.resources();
            const shot = { ...f.shot(weapon), ...(shellId ? { shellId } : {}) };
            const cue = attackBy(f.round(shot, undefined, { seed: 320 }), HERO);
            assert.equal(cue.miss, !hasRadar);
            assert.deepEqual(f.resources(), { ...before, tank: { ...before.tank, ...expenditure } });
            assert.equal(f.remaining(radar).length, Number(hasRadar));
        }
    }
});
