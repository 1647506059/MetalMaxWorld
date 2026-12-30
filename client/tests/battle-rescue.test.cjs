const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO, TANK, INVENTORY } = require('../.logic-build/simulation/contracts/Contracts');
const { refreshBattleParty, startBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { maps } = require('../.logic-build/content/registries/maps.generated');

const mechanicId = 'actor.companion.mechanic';
const fighterId = 'actor.companion.fighter';
const revivePill = 'item.fc.b1';
const acidCure = 'item.fc.b5';

function fixture({ fighterCondition, heroCondition, enemy = 'snail', drivesSecondTank = false, supplies = [] } = {}) {
    const game = new GameWorld(maps);
    const { ecs, state } = game;
    const find = id => ecs.query('identity').find(entity => ecs.get(entity, 'identity').persistentId === id);
    const hero = find(HERO);
    const home = ecs.get(hero, 'position');
    const primaryTank = find(TANK);
    ecs.set(hero, 'actor', { ...ecs.get(hero, 'actor'), ...heroCondition });
    ecs.set(primaryTank, 'vehicle', { ...ecs.get(primaryTank, 'vehicle'), sp: 0 });
    const makeMember = (id, role, name, condition, vehicleId = '') => ecs.create({
        identity: { persistentId: id, kind: 'actor', templateId: id },
        actor: { hp: 61, maxHp: 61, level: 1, footTalent: 4, drivingTalent: 2, ...condition },
        partyMember: { name, role, home, ...(condition?.hp === 0 ? { recovery: 'down' } : {}) },
        driver: { actorId: id, vehicleId, mode: vehicleId ? 'drive' : 'walk' },
        position: home,
    });
    const mechanic = makeMember(mechanicId, 'mechanic', '温缆');
    const fighterTank = drivesSecondTank ? ecs.create({
        identity: { persistentId: GARAGE_SECOND, kind: 'vehicle', templateId: GARAGE_SECOND },
        vehicle: { ...ecs.get(primaryTank, 'vehicle'), sp: 24, ammo: 7 },
        position: home,
    }) : undefined;
    const fighter = makeMember(fighterId, 'fighter', '乔临', fighterCondition, drivesSecondTank ? GARAGE_SECOND : '');
    const inventory = find(INVENTORY);
    const bag = ecs.get(inventory, 'inventory');
    supplies.forEach(([templateId, ownerId], index) => bag.items.push({
        instanceId: 'test.rescue.' + index, templateId, ownerId,
    }));
    ecs.set(inventory, 'inventory', bag);
    ecs.flush();
    state.random.battle = 2000;
    startBattle(ecs, state, 'encounter.r01.bounty', 'visible', null, 'fixture', () => {}, undefined,
        [{ definitionId: enemy, hp: 34 }]);
    const unit = ecs.query('battleEnemy')[0];
    const targetId = ecs.get(unit, 'battleUnit').unitId;

    const dispatch = command => game.dispatch(game.snapshot().commandSequence + 1, command);
    const turn = action => dispatch({ type: 'BattleAction', battleId: state.battle.id, action });
    const command = action => {
        const result = turn(action);
        assert.ok(result.ok, result.error);
        return result;
    };
    const dose = (actorId, itemId, targetId) => ({ type: 'Item', actorId, itemId, targetId });
    const defend = actorId => command({ type: 'Defend', actorId });
    const remaining = id => ecs.get(inventory, 'inventory').items.filter(item => item.templateId === id);
    return { game, ecs, state, hero, primaryTank, mechanic, fighter, fighterTank, unit, targetId, dispatch, turn, command, dose, defend, remaining };
}

test('a fallen tank driver revives into the same seat and gives orders in the next round', () => {
    const f = fixture({
        fighterCondition: { hp: 1, corrosion: 3 }, drivesSecondTank: true,
        supplies: [[revivePill, HERO], [revivePill, mechanicId], ['item.heal', HERO]],
    });
    f.defend(HERO);
    f.defend(mechanicId);
    f.defend(fighterId);
    assert.equal(f.ecs.get(f.fighter, 'actor').hp, 0);
    assert.equal(f.ecs.get(f.fighter, 'partyMember').recovery, 'down');
    f.ecs.set(f.fighter, 'battleUnit', { ...f.ecs.get(f.fighter, 'battleUnit'), paralysisTurns: 2 });
    f.ecs.set(f.unit, 'battleUnit', { ...f.ecs.get(f.unit, 'battleUnit'), sleepActions: 1 });
    f.ecs.flush();
    refreshBattleParty(f.ecs, f.state.battle);

    assert.equal(f.turn(f.dose(HERO, 'heal', fighterId)).ok, false);
    assert.equal(f.turn(f.dose(HERO, revivePill, mechanicId)).ok, false);
    const before = f.ecs.get(f.fighterTank, 'vehicle');
    const queued = f.command(f.dose(HERO, 'revive_pill', fighterId));
    assert.equal(queued.snapshot.battle.activeMemberId, mechanicId);
    assert.equal(f.remaining(revivePill).length, 2);
    const turn = f.command(f.dose(mechanicId, revivePill, fighterId));
    const cues = turn.events.filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    const heals = cues.filter(cue => cue.kind === 'heal');
    assert.equal(heals.length, 1);
    assert.equal(heals[0].targetId, fighterId);
    assert.equal(heals[0].value, 31);
    assert.ok(cues.some(cue => cue.kind === 'disabled' && cue.actionName === '道具已保留'));
    assert.ok(!cues.some(cue => cue.actorId === fighterId));
    assert.equal(f.remaining(revivePill).length, 1);
    assert.deepEqual(f.ecs.get(f.fighterTank, 'vehicle'), before);
    assert.equal(f.ecs.get(f.fighter, 'driver').mode, 'drive');
    assert.equal(f.ecs.get(f.fighter, 'actor').hp, 31);
    assert.equal(f.ecs.get(f.fighter, 'actor').corrosion, undefined);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').hp, 31 + before.sp);
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').paralysisTurns, undefined);
    assert.equal(f.ecs.get(f.fighter, 'partyMember').recovery, undefined);

    f.defend(HERO);
    const after = f.defend(mechanicId);
    assert.equal(after.snapshot.battle.activeMemberId, fighterId);
    f.defend(fighterId);
    assert.equal(f.state.battle.phase, 'command');
});

test('a companion can revive the fallen leader while a member who missed the battle remains unavailable', () => {
    const f = fixture({
        heroCondition: { hp: 1, corrosion: 2 },
        fighterCondition: { hp: 0 },
        supplies: [[revivePill, mechanicId]],
    });
    assert.deepEqual(f.state.battle.partyIds, [HERO, mechanicId]);
    f.defend(HERO);
    f.defend(mechanicId);
    assert.equal(f.ecs.get(f.hero, 'actor').hp, 0);
    assert.equal(f.state.battle.activeMemberId, mechanicId);
    assert.equal(f.turn(f.dose(mechanicId, revivePill, fighterId)).ok, false);
    assert.equal(f.remaining(revivePill).length, 1);
    f.ecs.set(f.unit, 'battleUnit', { ...f.ecs.get(f.unit, 'battleUnit'), sleepActions: 1, hp: 1 });
    f.ecs.flush();
    const restored = f.command(f.dose(mechanicId, revivePill, HERO));
    assert.equal(restored.snapshot.battle.activeMemberId, HERO);
    assert.equal(f.ecs.get(f.hero, 'actor').hp, Math.ceil(f.ecs.get(f.hero, 'actor').maxHp / 2));
    assert.equal(f.remaining(revivePill).length, 0);
    f.command({ type: 'Attack', weapon: 'main', targetId: f.targetId, actorId: HERO });
    const result = f.defend(mechanicId);
    assert.equal(result.snapshot.battle.outcome, 'victory');
    assert.ok(f.dispatch({ type: 'FinishBattle', battleId: result.snapshot.battle.id }).ok);
    assert.ok(f.ecs.get(f.hero, 'actor').hp > 0);
    assert.equal(f.ecs.get(f.fighter, 'partyMember').recovery, 'down');
});

test('battle menu prefers paralysis medicine to corrosion treatment and previews the correct ally', () => {
    const { loadPresentation } = require('./helpers/presentation-loader.cjs');
    const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');
    const f = fixture({ fighterCondition: { corrosion: 3 },
        supplies: [['item.r01.buffer_gel', HERO], [acidCure, HERO], [revivePill, HERO]] });
    f.ecs.set(f.fighter, 'battleUnit', { ...f.ecs.get(f.fighter, 'battleUnit'), paralysisTurns: 2 });
    f.ecs.flush();
    const menu = new BattleMenu(), s = f.game.snapshot();
    const selected = () => menu.view(s,true).entries[menu.initialCursor(s)];
    menu.choose('items',s,true);
    assert.equal(selected().id,'paralysis_cure');
    menu.choose(selected().id,s,true);
    assert.equal(selected().label,'乔临');
    assert.match(selected().detail,/麻痹 2 回合 → 解除/);
    assert.deepEqual(f.game.snapshot(),s);
});

test('酸药 restores a paralyzed ally’s next order and preserves a redundant queued dose', () => {
    const f = fixture({
        fighterCondition: { corrosion: 3 },
        supplies: [[acidCure, HERO], [acidCure, mechanicId]],
    });
    assert.equal(f.turn(f.dose(HERO, acidCure, fighterId)).ok, false);
    f.ecs.set(f.fighter, 'battleUnit', { ...f.ecs.get(f.fighter, 'battleUnit'), paralysisTurns: 2 });
    f.ecs.flush();
    const queued = f.command(f.dose(HERO, 'paralysis_cure', fighterId));
    assert.equal(queued.snapshot.battle.activeMemberId, mechanicId);
    assert.equal(f.turn({ type: 'Defend', actorId: fighterId }).ok, false);
    const treated = f.command(f.dose(mechanicId, acidCure, fighterId));
    const cues = treated.events.filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    const cleanses = cues.filter(cue => cue.kind === 'cleanse');
    assert.equal(cleanses.length, 1);
    assert.equal(cleanses[0].targetId, fighterId);
    assert.equal(cleanses[0].actionName, '酸药');
    assert.ok(cues.some(cue => cue.kind === 'disabled' && cue.actionName === '道具已保留'));
    assert.equal(f.ecs.get(f.fighter, 'battleUnit').paralysisTurns, undefined);
    assert.equal(f.ecs.get(f.fighter, 'actor').corrosion, 2);
    assert.equal(f.remaining(acidCure).length, 1);
    f.defend(HERO);
    assert.equal(f.defend(mechanicId).snapshot.battle.activeMemberId, fighterId);
});

test('a revived driver rejoins enemy targeting and in-round repairs before receiving the next order', () => {
    const f = fixture({
        fighterCondition: { hp: 1, corrosion: 3 }, drivesSecondTank: true,
        supplies: [[revivePill, HERO], ['item.scrap', mechanicId]],
    });
    f.defend(HERO);
    f.defend(mechanicId);
    f.defend(fighterId);
    // Restoration, the enemy's shove, then the mechanic's recalculated repair.
    f.ecs.set(f.hero, 'battleUnit', { ...f.ecs.get(f.hero, 'battleUnit'), speed: 30 });
    f.ecs.set(f.unit, 'battleUnit', { ...f.ecs.get(f.unit, 'battleUnit'), speed: 20 });
    f.ecs.set(f.mechanic, 'battleUnit', { ...f.ecs.get(f.mechanic, 'battleUnit'), speed: 10 });
    f.ecs.set(f.primaryTank, 'vehicle', { ...f.ecs.get(f.primaryTank, 'vehicle'), sp: 60 });
    f.ecs.flush();
    f.state.random.battle = 12000;
    f.command(f.dose(HERO, revivePill, fighterId));
    const treated = f.command({ type: 'Skill', skill: 'repair', actorId: mechanicId });
    const cues = treated.events.filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    assert.deepEqual(cues.map(cue => [cue.kind, cue.targetId]), [
        ['heal', fighterId], ['attack', fighterId], ['repair', fighterId],
    ]);
    assert.equal(f.ecs.get(f.primaryTank, 'vehicle').sp, 60);
    assert.equal(f.remaining('item.scrap').length, 0);
    assert.equal(f.ecs.get(f.fighter, 'driver').mode, 'drive');
    assert.equal(treated.snapshot.battle.phase, 'command');
});
