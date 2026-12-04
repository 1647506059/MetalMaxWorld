const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO } = require('../.logic-build/simulation/contracts/Contracts');
const { actorAttributes } = require('../.logic-build/simulation/ActorProgression');
const { startBattle, finishBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { maps } = require('../.logic-build/content/registries/maps.generated');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { composeBattleScene } = loadPresentation('presentation/shared/BattleScene.ts');

const mechanicId = 'actor.test.mechanic';
const fighterId = 'actor.test.fighter';

function fixture({ heroHp = 80, heroSp = 20, fighter = true, supplies = [], battleSeed = 2000, enemies = [{definitionId: 'jaw', hp: 105}] } = {}) {
    const game = new GameWorld(maps);
    const ecs = game.ecs;
    const hero = ecs.query('actor', 'driver')[0], primaryTank = ecs.query('vehicle')[0];
    const home = ecs.get(hero, 'position');
    ecs.set(hero, 'actor', { ...ecs.get(hero, 'actor'), hp: heroHp });
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode: 'drive' });
    ecs.set(primaryTank, 'position', home);
    ecs.set(primaryTank, 'vehicle', { ...ecs.get(primaryTank, 'vehicle'), sp: heroSp });
    const makeMember = (id, role, name, vehicleId = '') => ecs.create({
        identity: { persistentId: id, kind: 'actor', templateId: id },
        partyMember: { role, name, home }, position: home,
        actor: { hp: 50, maxHp: 80, level: 1, footTalent: 10, drivingTalent: 10 },
        driver: { actorId: id, vehicleId, mode: vehicleId ? 'drive' : 'walk' },
    });
    const mechanic = makeMember(mechanicId, 'mechanic', '测试技师');
    const alternateId = 'vehicle.test.party';
    const secondTank = ecs.create({
        identity: { persistentId: alternateId, kind: 'vehicle', templateId: alternateId }, position: home,
        vehicle: { ...ecs.get(primaryTank, 'vehicle'), sp: 40, ammo: 7 },
    });
    if (fighter) makeMember(fighterId, 'fighter', '测试斗士', alternateId);
    const inventory = ecs.query('inventory')[0];
    const bag = ecs.get(inventory, 'inventory');
    supplies.forEach((entry, i) => bag.items.push({ instanceId: 'test.supply.' + i,
        ...(typeof entry === 'string' ? { templateId:entry } : entry) }));
    ecs.set(inventory, 'inventory', bag);
    ecs.flush();
    game.state.random.battle = battleSeed;
    startBattle(ecs, game.state, 'encounter.r01.bounty', 'visible', null, 'fixture', () => {}, undefined, enemies);
    const turn = action => game.dispatch(game.snapshot().commandSequence + 1, { type: 'BattleAction', battleId: game.state.battle.id, action });
    const target = () => game.snapshot().ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0).components.battleUnit.unitId;
    return { game, ecs, hero, mechanic, primaryTank, secondTank, inventory, turn, target };
}

test('three members queue separate mounted and foot actions and then commit one shared round', () => {
    const f = fixture({ enemies: [{definitionId: 'jaw', hp: 105}, {definitionId: 'jaw', hp: 105}] });
    let s = f.game.snapshot();
    const { partyIds } = s.battle;
    assert.deepEqual(partyIds, [HERO, mechanicId, fighterId]);
    assert.equal(s.battle.activeMemberId, HERO);
    const menu = new BattleMenu(true);
    menu.observe(s);
    assert.match(menu.view(s, true).heading, /主角.*战车指令/);
    const first = { type: 'Attack', weapon: 'main', targetId: f.target(), actorId: HERO };
    assert.equal(f.turn(first).ok, true);
    s = f.game.snapshot();
    assert.equal(s.battle.round, 0);
    assert.equal(s.battle.activeMemberId, mechanicId);
    assert.equal(f.turn(first).ok, false);
    assert.deepEqual(f.game.snapshot(), s);
    menu.observe(s);
    assert.match(menu.view(s, true).heading, /测试技师.*步战指令/);
    const projection = new BattlePlayback();
    projection.observe(s); projection.skip();
    const art = { frames: {}, animations: {} };
    const drawn = composeBattleScene({ hero: art, tank: art, monsters: { monsters: [] } }, s, projection, 0, '');
    assert.deepEqual(drawn.sprites.map(sprite => sprite.texture), ['tank-battle-atlas', 'hero-atlas', 'tank-battle-atlas']);
    assert.ok(drawn.texts.some(label => label.text === '▸ 测试技师'));
    menu.choose('attack', s, true);
    const onFoot = menu.choose('enemy:' + f.target(), s, true);
    assert.equal(onFoot.actorId, mechanicId);
    assert.equal(onFoot.weapon, 'personal');
    assert.equal(f.turn(onFoot).ok, true);
    assert.equal(f.game.snapshot().battle.activeMemberId, fighterId);
    assert.equal(f.ecs.get(f.primaryTank, 'vehicle').ammo, 12);
    const result = f.turn({ type: 'Attack', weapon: 'main', targetId: f.target(), actorId: fighterId });
    assert.equal(result.snapshot.battle.round, 1);
    assert.equal(result.snapshot.battle.activeMemberId, HERO);
    assert.equal(result.snapshot.battle.queuedActions, undefined);
    assert.equal(f.ecs.get(f.primaryTank, 'vehicle').ammo, 11);
    assert.equal(f.ecs.get(f.secondTank, 'vehicle').ammo, 6);
    const attack = result.events.filter(event => event.data.kind === 'attack' && partyIds.includes(event.data.actorId));
    assert.deepEqual(attack.map(event => [event.data.actorId, event.data.weapon]), [
        [mechanicId, 'personal'], [fighterId, 'main'], [HERO, 'main'],
    ]);
});

test('a later foot group attack keeps its intended enemy type when an ally kills the group’s representative', () => {
    const f = fixture({ fighter:false,battleSeed:20000,enemies:[
        {definitionId:'ant',hp:1},{definitionId:'bug',hp:27},{definitionId:'ant',hp:22},
    ] });
    const [first, unrelated, survivor] = f.ecs.query('battleEnemy').map(entity=>f.ecs.get(entity,'battleUnit'));
    f.ecs.set(f.hero,'battleUnit',{...f.ecs.get(f.hero,'battleUnit'),speed:99});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),weapon:'item.r01.cluster_blaster'});
    f.ecs.flush();
    const firstAction=f.turn({type:'Attack',actorId:HERO,targetId:first.unitId,weapon:'main'});
    assert.equal(firstAction.snapshot.battle.round,0);
    const sequence=f.turn({type:'Attack',actorId:mechanicId,targetId:first.unitId,weapon:'personal'});
    assert.ok(sequence.ok,sequence.error);
    assert.ok(sequence.events.some(event=>event.data.actorId===HERO && event.data.targetId===first.unitId && event.data.defeated));
    const shots=sequence.events.filter(event=>event.data.actorId===mechanicId && event.data.weapon==='personal');
    assert.deepEqual(shots.map(event=>event.data.targetId),[survivor.unitId]);
    const remaining=sequence.snapshot.ecs.entities.find(entry=>entry.components.battleUnit?.unitId===unrelated.unitId);
    assert.equal(remaining.components.battleUnit.hp,unrelated.hp);
});

test('the leader may fall while a living companion takes another turn and only full defeat ends battle', () => {
    const f = fixture({ fighter: false, heroHp: 1, heroSp: 0, battleSeed: 2000 });
    const initial = f.game.snapshot();
    const playback = new BattlePlayback();
    playback.observe(initial); playback.skip();
    assert.equal(f.turn({ type: 'Defend', actorId: HERO }).ok, true);
    const lostLeader = f.turn({ type: 'Defend', actorId: mechanicId });
    assert.ok(lostLeader.events.some(event => event.data.targetId === HERO && event.data.defeated));
    assert.equal(lostLeader.snapshot.battle.outcome, null);
    assert.equal(lostLeader.snapshot.battle.activeMemberId, mechanicId);
    playback.observe(lostLeader.snapshot, lostLeader.events); playback.skip();
    assert.equal(playback.hp, 0);
    assert.equal(playback.partyHp[mechanicId], 50);
    f.ecs.set(f.mechanic, 'actor', { ...f.ecs.get(f.mechanic, 'actor'), hp: 1 });
    f.ecs.flush();
    f.game.state.random.battle = 2000;
    const defeat = f.turn({ type: 'Defend', actorId: mechanicId });
    assert.equal(defeat.snapshot.battle.outcome, 'defeat');
    assert.equal(f.ecs.get(f.mechanic, 'partyMember').recovery, 'down');
    finishBattle(f.ecs, f.game.state);
    assert.deepEqual(f.ecs.query('battleUnit'), []);
    assert.equal(f.ecs.get(f.mechanic, 'actor').hp, 0);
});

test('each member can use only their own personal items, even while another use is queued', () => {
    const f = fixture({ fighter: false, heroHp: 40, supplies: ['item.heal'] });
    const first = f.turn({ type: 'Item', itemId: 'heal', actorId: HERO });
    assert.ok(first.ok && first.snapshot.battle.activeMemberId === mechanicId);
    const duplicate = f.turn({ type: 'Item', itemId: 'item.heal', actorId: mechanicId });
    assert.equal(duplicate.ok, false);
    assert.deepEqual(duplicate.snapshot, first.snapshot);
    const g = fixture({ fighter:false,heroHp:40,supplies:['item.heal',{ templateId:'item.heal',ownerId:mechanicId }] });
    assert.equal(g.turn({ type:'Item',itemId:'heal',actorId:HERO }).ok,true);
    const healed = g.turn({ type: 'Item', itemId: 'heal', actorId: mechanicId });
    assert.equal(healed.ok, true);
    assert.ok(healed.events.some(event => event.data.kind === 'heal' && event.data.targetId === mechanicId));
    assert.ok(healed.events.some(event => event.data.kind === 'heal' && event.data.targetId === HERO));
    assert.equal(g.ecs.get(g.inventory, 'inventory').items.some(item => item.templateId === 'item.heal'), false);
});

test('a companion can equip and stow a personal item without advancing the round', () => {
    const f = fixture({ fighter:false,supplies:['item.r01.impact_pad',{templateId:'item.r01.impact_pad',ownerId:mechanicId}] });
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    let snapshot = f.game.snapshot();
    const menu = new BattleMenu(true);
    menu.observe(snapshot);
    menu.choose('loadout',snapshot,true);
    assert.equal(menu.view(snapshot,true).entries.some(entry=>entry.id==='equip:test.supply.0'),false);
    const action=menu.choose('equip:test.supply.1',snapshot,true);
    assert.equal(action.actorId,mechanicId);
    const armed = f.turn(action);
    assert.ok(armed.ok,armed.error);
    assert.ok(armed.events.some(event=>event.type==='BattleEquipmentChanged' && event.data.actorId===mechanicId));
    assert.equal(armed.snapshot.battle.round,0);
    assert.equal(armed.snapshot.battle.activeMemberId,mechanicId);
    assert.equal(f.ecs.get(f.mechanic,'actor').protector,'item.r01.impact_pad');
    assert.equal(f.ecs.get(f.mechanic,'partyMember').mounts.protector,'test.supply.1');
    const stored = f.turn(menu.choose('unequip:protector',armed.snapshot,true));
    assert.ok(stored.ok,stored.error);
    assert.equal(stored.snapshot.battle.round,0);
    assert.equal(f.ecs.get(f.mechanic,'partyMember').mounts?.protector,undefined);
    assert.deepEqual(f.ecs.get(f.inventory,'inventory').items.find(item=>item.instanceId==='test.supply.1'),
        { instanceId:'test.supply.1',templateId:'item.r01.impact_pad',ownerId:mechanicId });
});

test('a paralyzed member is skipped for command input and can recover while a teammate acts', () => {
    const f = fixture({ fighter:false,battleSeed:12000,enemies:[{definitionId:'bug',hp:27}] });
    const bug = f.ecs.query('battleEnemy')[0];
    f.ecs.set(bug,'battleUnit',{...f.ecs.get(bug,'battleUnit'),speed:99});
    f.ecs.flush();
    f.game.state.battle.round=3;
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    const hit = f.turn({type:'Attack',actorId:mechanicId,targetId:f.target(),weapon:'personal'});
    assert.ok(hit.events.some(event=>/遭到麻痹/.test(event.data.text)));
    assert.equal(f.ecs.get(f.mechanic,'battleUnit').paralysisTurns,2);
    assert.equal(hit.snapshot.battle.outcome,null);
    assert.equal(hit.snapshot.battle.activeMemberId,HERO);
    for(let i=0;i<2;i++) assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.equal(f.ecs.get(f.mechanic,'battleUnit').paralysisTurns,undefined);
    const request = f.turn({type:'Defend',actorId:HERO});
    assert.equal(request.snapshot.battle.activeMemberId,mechanicId);
});

test('a victory improves the character attributes derived from legacy level and talents', () => {
    const f = fixture({ fighter:false,enemies:[{definitionId:'jaw',hp:1}] });
    const heroBefore = actorAttributes(f.ecs.get(f.hero,'actor'));
    const mechanicBefore = actorAttributes(f.ecs.get(f.mechanic,'actor'),'mechanic');
    assert.equal(f.turn({type:'Attack',actorId:HERO,targetId:f.target(),weapon:'main'}).ok,true);
    const won = f.turn({type:'Attack',actorId:mechanicId,targetId:f.target(),weapon:'personal'});
    assert.equal(won.snapshot.battle.outcome,'victory');
    const heroAfter = actorAttributes(f.ecs.get(f.hero,'actor'));
    const mechanicAfter = actorAttributes(f.ecs.get(f.mechanic,'actor'),'mechanic');
    for (const key of ['strength','vitality','combatLevel','drivingLevel']) {
        assert.ok(heroAfter[key] > heroBefore[key],key);
        assert.ok(mechanicAfter[key] > mechanicBefore[key],key);
    }
    assert.ok(mechanicAfter.repairLevel > mechanicBefore.repairLevel);
    assert.ok(actorAttributes({...f.ecs.get(f.hero,'actor'),level:7}).speed > heroBefore.speed);
});

test('a companion protector breaks only the companion-mounted instance', () => {
    const f = fixture({ fighter: false, battleSeed: 12000 });
    f.ecs.set(f.mechanic, 'partyMember', { ...f.ecs.get(f.mechanic, 'partyMember'), mounts: { protector: 'test.companion.pad' } });
    f.ecs.set(f.mechanic, 'actor', { ...f.ecs.get(f.mechanic, 'actor'), protector: 'item.r01.impact_pad', protectorWear: 2 });
    f.ecs.set(f.inventory, 'inventory', { ...f.ecs.get(f.inventory, 'inventory'), equippedIds: { protector: 'test.hero.pad' } });
    f.ecs.flush();
    assert.equal(f.turn({ type: 'Defend', actorId: HERO }).ok, true);
    const turn = f.turn({ type: 'Defend', actorId: mechanicId });
    assert.ok(turn.events.some(event => event.data.targetId === mechanicId && /护具损坏报废/.test(event.data.text)));
    assert.equal(f.ecs.get(f.mechanic, 'partyMember').mounts.protector, undefined);
    assert.equal(f.ecs.get(f.inventory, 'inventory').equippedIds.protector, 'test.hero.pad');
});
