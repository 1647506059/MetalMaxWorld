const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { claimRivetjawBounty } = require('../.logic-build/simulation/systems/BattleSystem');
const { H07_EVENT, RIVETJAW_OBJECT, RIVETJAW_BOUNTY, RIVETJAW_PAYOUT } = require('../.logic-build/content/definitions/BattleDefinition');
const { recovered20mm, recovered20mmInstance } = require('../.logic-build/simulation/systems/VehicleSystem');

function battleFixture(table, { source = 'visible.test', vehicle = {}, actor = {}, seed = 2000, formationSeed = 1 } = {}) {
    const map = {
        id: 'r01_world', sceneKey: 'World_R01', title: '首区战斗测试', width: 8, height: 8, tileSize: 32,
        contentVersion: 'chapter-battle-test', walk: Array(64).fill(1), drive: Array(64).fill(1), vehicleFootprint: 2,
        spawns: { from_factory: { x: 1, y: 1, facing: 'east' }, from_town: { x: 1, y: 2, facing: 'east' } },
        portals: [], safeZones: [], encounterZones: [], encounterRules: { minSteps: 2, chance: 0, graceSteps: 6 },
        objects: [{ id: source, kind: 'visible-enemy', x: 2, y: 1, width: 1, height: 1, label: '测试目标', encounterTableId: table }],
    };
    const maps = { r01_world: map };
    let world = new GameWorld(maps, 1);
    const initial = JSON.parse(JSON.stringify(world.snapshot()));
    initial.random.battle = seed;
    initial.random.encounter = formationSeed;
    Object.assign(initial.ecs.entities[1].components.vehicle, vehicle);
    Object.assign(initial.ecs.entities[0].components.actor, actor);
    world = GameWorld.restore(maps, initial);
    const send = cmd => world.dispatch(world.snapshot().commandSequence + 1, cmd);
    const start = send({ type: 'Interact', objectId: source });
    assert.ok(start.ok && start.snapshot.battle, start.error);
    const turn = action => send({ type: 'BattleAction', battleId: world.snapshot().battle.id, action });
    const enemies = () => world.snapshot().ecs.entities.map(e => e.components.battleUnit).filter(u => u?.side === 'enemy');
    const shoot = (weapon = 'main') => turn({ type: 'Attack', weapon, targetId: enemies().find(u => u.hp > 0).unitId });
    return { world, maps, turn, send, enemies, shoot };
}

test('H-07 guarantees one intact unequipped gun, persists both flags, and awards level growth', () => {
    const { world, shoot, send } = battleFixture('encounter.r01.h07', { source: H07_EVENT });
    for (let i = 0; i < 12 && world.snapshot().battle.phase === 'command'; i++) shoot();
    const state = world.snapshot();
    assert.equal(state.battle.outcome, 'victory');
    assert.deepEqual(state.battle.loot, [recovered20mm]);
    assert.ok(state.flags.R01_H07_BATTLE && state.flags.R01_20MM_REWARD);
    assert.equal(state.ecs.entities[1].components.vehicle.secondaryGun, null);
    assert.deepEqual(state.ecs.entities[2].components.inventory.items.filter(i => i.templateId === recovered20mm),
        [{ instanceId: recovered20mmInstance, templateId: recovered20mm }]);
    assert.equal(state.ecs.entities[0].components.actor.level, 2);
    assert.equal(state.ecs.entities[0].components.actor.maxHp, 86);
    assert.match(state.battle.log.at(-1), /07机关炮.*2级/);
    assert.equal(state.rewards[RIVETJAW_BOUNTY], undefined);
    send({ type: 'FinishBattle', battleId: state.battle.id });
    send({ type: 'Interact', objectId: H07_EVENT });
    assert.equal(world.snapshot().battle, null);
    assert.equal(world.snapshot().ecs.entities[2].components.inventory.items.filter(i => i.templateId === recovered20mm).length, 1);
});

test('H-07 settlement preserves damage on an existing gun and never bypasses the repair rule',()=>{
    const {world,shoot,send,maps}=battleFixture('encounter.r01.h07',{source:H07_EVENT,
        vehicle:{secondaryGun:'item.machine_gun',partDamage:{secondaryGun:'broken'}}});
    for(let i=0;i<12 && world.snapshot().battle.phase==='command';i++)shoot();
    const battle=world.snapshot().battle;
    assert.equal(battle.outcome,'victory');
    assert.ok(send({type:'FinishBattle',battleId:battle.id}).ok);
    const settled=world.snapshot();
    assert.equal(settled.ecs.entities[1].components.vehicle.partDamage.secondaryGun,'broken');
    const attempt=send({type:'Equipment',action:'install20mm'});
    assert.equal(attempt.ok,false);assert.match(attempt.error,/修复/);
    assert.deepEqual(world.snapshot(),settled);
    assert.deepEqual(GameWorld.restore(maps,settled).snapshot(),settled);
});
test('the recovered 07 autocannon finishes a small enemy on a hit and saves main gun ammunition', () => {
    const vehicle = { secondaryGun: recovered20mm, ammo: 6 };
    const ant = battleFixture('encounter.r01.wilderness', { vehicle });
    assert.equal(ant.enemies()[0].definitionId, 'ant');
    const hit = ant.shoot('secondary');
    const shot = hit.events.find(e => e.type === 'BattleActionResolved' && e.data.weapon === 'secondary');
    assert.ok(shot && !shot.data.miss && shot.data.damage >= 30);
    assert.equal(hit.snapshot.battle.outcome, 'victory');
    assert.equal(hit.snapshot.ecs.entities[1].components.vehicle.ammo, 6);

    const armored = battleFixture('encounter.r01.scrap', { vehicle });
    assert.equal(armored.enemies()[0].definitionId, 'cannon');
    armored.shoot('secondary');
    assert.ok(armored.enemies()[0].hp > 0 && armored.enemies()[0].hp < 19);
});

test('the rivetjaw can be defeated before reading the notice; only the guild pays its bounty, once', () => {
    const { world, shoot, send, maps } = battleFixture('encounter.r01.bounty', { source: RIVETJAW_OBJECT });
    while (world.snapshot().battle.phase === 'command') shoot();
    const settled = world.snapshot();
    assert.equal(settled.rewards[RIVETJAW_BOUNTY], 'pending');
    assert.equal(settled.ecs.entities[2].components.inventory.money, settled.battle.gold);
    send({ type: 'FinishBattle', battleId: settled.battle.id });
    const exploration = JSON.parse(JSON.stringify(world.snapshot()));
    exploration.flags.R01_HOME = true;
    for (const legacy of [false, true]) {
        if (legacy) delete exploration.rewards[RIVETJAW_BOUNTY];
        const full=structuredClone(exploration);
        full.ecs.entities[2].components.inventory.money=Number.MAX_SAFE_INTEGER;
        const refused=GameWorld.restore(maps,full);
        claimRivetjawBounty(refused.ecs,refused.state,(_type,data)=>assert.match(data.text,/赏金给你留着/));
        assert.equal(refused.snapshot().rewards[RIVETJAW_BOUNTY],legacy?undefined:'pending');
        assert.equal(refused.snapshot().ecs.entities[2].components.inventory.money,Number.MAX_SAFE_INTEGER);
        const loaded = GameWorld.restore(maps, exploration);
        const events = [];
        for (let i = 0; i < 2; i++) claimRivetjawBounty(loaded.ecs, loaded.state, (_type, data) => events.push(data.text));
        assert.equal(loaded.snapshot().rewards[RIVETJAW_BOUNTY], 'claimed');
        assert.equal(loaded.snapshot().ecs.entities[2].components.inventory.money, settled.battle.gold + RIVETJAW_PAYOUT);
        assert.match(events[0], /支付赏金/);
        assert.match(events[1], /已经结清/);
        assert.equal(GameWorld.restore(maps, loaded.snapshot()).snapshot().rewards[RIVETJAW_BOUNTY], 'claimed');
    }
});

test('pipe cannon warns for a full turn; snails alternate a guarded shell and a lunge', () => {
    const cannon = battleFixture('encounter.r01.scrap');
    assert.equal(cannon.enemies()[0].definitionId, 'cannon');
    const prepare = cannon.turn({ type: 'Defend' });
    assert.ok(prepare.events.some(e => e.data.kind === 'aim' && e.data.text.includes('下回合')));
    assert.equal(prepare.snapshot.ecs.entities[1].components.vehicle.sp, 20);
    assert.ok(cannon.turn({ type: 'Defend' }).events.some(e => e.data.effect === 'shell' && e.data.spDamage > 0));

    const snail = battleFixture('encounter.r01.wilderness', { formationSeed: 14000 });
    assert.equal(snail.enemies()[0].definitionId, 'snail');
    const shell = snail.turn({ type: 'Defend' });
    assert.ok(shell.events.some(e => e.data.actorId !== 'actor.protagonist' && e.data.kind === 'guard'));
    assert.equal(snail.enemies()[0].guarding, true);
    assert.ok(snail.turn({ type: 'Defend' }).events.some(e => e.data.text?.includes('探头顶撞')));
    assert.equal(snail.enemies()[0].guarding, false);
});

test('an armor-piercing hit can break the selected cannon before initiative reaches the driver', () => {
    const f = battleFixture('encounter.r01.bounty', { vehicle: { wear: 14, sp: 0, secondaryGun: 'item.machine_gun' } });
    const id = f.world.ecs.query('driver')[0];
    f.world.ecs.set(id, 'battleUnit', { ...f.world.ecs.get(id, 'battleUnit'), speed: 1 });
    f.world.ecs.flush();
    const result = f.shoot();
    assert.ok(result.events.some(e => e.data.text?.includes('损坏')));
    assert.ok(result.events.some(e => e.data.kind === 'disabled'));
    assert.equal(result.events.some(e => e.data.weapon === 'main'), false);
    assert.equal(result.snapshot.ecs.entities[1].components.vehicle.ammo, 12);
    const snapshot = f.world.snapshot();
    assert.equal(f.shoot().ok, false);
    assert.deepEqual(snapshot, f.world.snapshot());
    assert.equal(f.shoot('secondary').ok, true);
});
