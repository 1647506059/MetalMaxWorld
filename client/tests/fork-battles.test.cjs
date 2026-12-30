const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const logic = file => require(path.resolve(__dirname, process.env.MMW_FORK_LOGIC_BUILD || '../.logic-build', file));
const { broodContract, rivetsContract, southernContracts, battleBounty } = logic('content/definitions/BattleDefinition');
const { maps } = logic('content/registries/maps.generated');
const { GameWorld } = logic('simulation/GameWorld');
const { HERO, INVENTORY, TANK } = logic('simulation/contracts/Contracts');
const { startBattle } = logic('simulation/systems/BattleSystem');
const { GARAGE_SECOND } = logic('simulation/systems/ExpeditionSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { battleWarnings, enemyGroups } = loadPresentation('presentation/shared/BattleTargets.ts');
const { composeBattleScene } = loadPresentation('presentation/shared/BattleScene.ts');

const defend = { type: 'Defend' };
const allyId = 'actor.companion.fighter';
const enemyHits = events => events.filter(event => event.data.kind === 'attack' && event.data.weapon === 'enemy');
const resolved = (events, kind) => events.find(event => event.type === 'BattleActionResolved' && event.data.kind === kind)?.data;

function fixture(contract, { flags = {}, mode = 'drive', boots, goggles, armor, shieldOwner, secondCar = false,
    secondaryGun = 'item.fc.67' } = {}) {
    const world = new GameWorld(maps);
    const { ecs, state } = world;
    Object.assign(state.flags, flags);
    const find = id => ecs.query('identity').find(entity => ecs.get(entity, 'identity').persistentId === id);
    const hero = find(HERO), tank = find(TANK);
    const position = ecs.get(hero, 'position');
    const actor = { ...ecs.get(hero, 'actor'), hp: 190, maxHp: 190, level: 6, weapon: 'item.fc.39', armor,
        ...(boots ? { legs:'item.bridge.boots' } : {}), ...(goggles ? { head:'item.wind.goggles' } : {}) };
    const vehicle = { ...ecs.get(tank, 'vehicle'), sp: 480, maxSp: 480, ammo: 48, mainGun: 'item.fc.47',
        secondaryGun, engine: 'item.fc.80' };
    ecs.set(hero, 'actor', actor);
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode });
    ecs.set(tank, 'vehicle', vehicle);
    if (secondCar) {
        ecs.create({ identity: { persistentId: GARAGE_SECOND, kind: 'vehicle', templateId: GARAGE_SECOND }, position, vehicle: { ...vehicle } });
        ecs.create({
            identity: { persistentId: allyId, kind: 'actor', templateId: allyId }, position,
            actor: { ...actor }, partyMember: { name: '乔临', role: 'fighter', home: position },
            driver: { actorId: allyId, vehicleId: GARAGE_SECOND, mode: 'drive' },
        });
    }
    if (shieldOwner) {
        const store = find(INVENTORY), inventory = ecs.get(store, 'inventory');
        inventory.items.push({ instanceId:'fixture.screen', templateId:'item.fc.d8', ownerId:shieldOwner });
        ecs.set(store, 'inventory', inventory);
    }
    ecs.flush();
    startBattle(ecs, state, contract.tableId, 'visible', contract.objectId, 'fixture', () => {});
    const enemies = () => ecs.query('battleEnemy').map(entity => ecs.get(entity, 'battleUnit'));
    const send = (actorId, action) => {
        const result = world.dispatch(world.snapshot().commandSequence + 1, {
            type:'BattleAction', battleId:state.battle.id, action: { ...action, actorId },
        });
        assert.ok(result.ok, result.error);
        return result.events;
    };
    const turn = (action = defend) => {
        state.random.battle = 2000;
        const events = send(HERO, action);
        return secondCar ? send(allyId, defend) : events;
    };
    const shoot = (weapon = 'main', definitionId) => ({ type:'Attack', weapon,
        targetId:enemies().find(unit => unit.hp > 0 && (!definitionId || unit.definitionId === definitionId)).unitId });
    const disrupt = () => {
        const enemy = ecs.query('battleEnemy')[0];
        ecs.set(enemy, 'battleUnit', { ...enemies()[0], disrupted:true });
        ecs.flush();
    };
    const snapshot = () => world.snapshot();
    const ammo = () => ecs.get(tank, 'vehicle').ammo;
    return { world, enemies, turn, shoot, disrupt, snapshot, ammo };
}

test('the collectible local contracts include both sides of the Salt Ferry fork', () => {
    assert.equal(southernContracts.length, 12);
    assert.deepEqual(southernContracts.slice(-4).map(b=>[b.objectId, b.payout]),[
        ['enemy.r12.furnace',92000],['enemy.r12.pupa',110000],
        ['enemy.r13.cutter',138000],['enemy.r13.train',180000],
    ]);
    assert.equal(battleBounty(undefined,rivetsContract.objectId).payout, 42000);
    assert.equal(battleBounty(undefined,broodContract.objectId).payout, 48000);
});

test('drainage lowers each rivet defense, weakens a telegraphed shock and lets a secondary hit all three', () => {
    const wet = fixture(rivetsContract), drained = fixture(rivetsContract,{flags:{BRIDGE_DRAINED:true}});
    for (const battle of [wet,drained]) {
        assert.deepEqual(enemyGroups(battle.snapshot()).map(g=>g.unitIds.length),[3]);
        const first = battle.turn(battle.shoot('secondary'));
        const shots = first.filter(e=>e.type==='BattleActionResolved' && e.data.actorId===HERO && ['attack','splash'].includes(e.data.kind));
        assert.equal(shots.length,3);
        assert.equal(new Set(shots.map(e=>e.data.targetId)).size,3);
        assert.equal(battle.ammo(),48);
    }
    assert.ok(drained.enemies().every((unit,index)=>unit.hp < wet.enemies()[index].hp));
    assert.deepEqual(battleWarnings(wet.snapshot()),['桥墩钉群×3将使出沿水放电']);
    assert.deepEqual(battleWarnings(drained.snapshot()),['桥墩钉群×3将使出残轨放电']);
    const flooded = enemyHits(wet.turn()).map(event=>event.data.damage);
    const exposed = enemyHits(drained.turn()).map(event=>event.data.damage);
    assert.equal(flooded.length,3);
    assert.ok(exposed.every((damage,index)=>damage < flooded[index]));
});

test('an installed screen protects only its own driven car and insulated boots work only on foot', () => {
    const shock = options => {
        const battle = fixture(rivetsContract, options);
        battle.turn();
        return enemyHits(battle.turn()).map(event=>event.data);
    };
    const bare = shock({secondCar:true}), screen = shock({secondCar:true,shieldOwner:TANK});
    assert.deepEqual(screen.map(hit=>hit.targetId),bare.map(hit=>hit.targetId));
    assert.ok(screen.some(hit=>hit.targetId===HERO) && screen.some(hit=>hit.targetId===allyId));
    for (const [index, hit] of screen.entries()) {
        if (hit.targetId===HERO) {
            assert.equal(hit.damage,Math.floor(bare[index].damage * 0.6));
            assert.match(hit.text,/护屏减轻了电击/);
        } else {
            assert.equal(hit.damage,bare[index].damage);
            assert.doesNotMatch(hit.text,/护屏/);
        }
    }
    const walk = shock({mode:'walk',shieldOwner:TANK}), booted = shock({mode:'walk',boots:true});
    assert.ok(walk.every(hit=>!hit.text.includes('护屏')));
    assert.ok(booted.every((hit,index)=>hit.damage < walk[index].damage && /绝缘靴/.test(hit.text)));
    assert.ok(shock({boots:true}).every(hit=>!hit.text.includes('绝缘靴')));
});

test('the mother summons once, its live brood halves damage, and earlier knowledge limits the summoned group', () => {
    for (const stationFound of [false,true]) {
        const battle = fixture(broodContract,{flags:{WIND_STATION:stationFound},secondaryGun:'item.bridge.riveter'});
        battle.turn();
        assert.deepEqual(battleWarnings(battle.snapshot()),['沙钟母虫将使出召唤沙钟幼虫（'+(stationFound?'一':'两')+'只）']);
        const call = resolved(battle.turn(),'summon');
        assert.equal(call.value,stationFound?1:2);
        const expected = stationFound?1:2;
        assert.equal(battle.enemies().filter(unit=>unit.definitionId==='broodling').length,expected);
        const shot = () => battle.turn(battle.shoot()).find(e=>e.data.kind==='attack' && e.data.actorId===HERO).data;
        const intercepted = shot();
        assert.match(intercepted.text,/伤害减半/);
        assert.ok(resolved(battle.turn(battle.shoot('secondary','broodling')),'attack'));
        assert.equal(battle.enemies().filter(unit=>unit.definitionId==='broodling' && unit.hp>0).length,0);
        const open = shot();
        assert.ok(open.damage >= intercepted.damage * 2 - 2);
        assert.doesNotMatch(open.text,/幼虫挡/);
        assert.equal(battle.enemies().length,expected+1);
    }
});

test('a disrupted bell cannot summon, and wind goggles reduce sand only outside the car', () => {
    const sand = options => {
        const battle = fixture(broodContract,options);
        battle.disrupt();
        assert.ok(resolved(battle.turn(),'disabled'));
        assert.deepEqual(battleWarnings(battle.snapshot()),[]);
        assert.equal(resolved(battle.turn(),'summon'),undefined);
        const hit = enemyHits(battle.turn())[0].data;
        assert.equal(hit.effect,'sand');
        return hit;
    };
    const bare = sand({mode:'walk'}), sheltered = sand({mode:'walk',goggles:true});
    assert.match(sheltered.text,/风镜挡住了飞沙/);
    assert.ok(sheltered.damage <= Math.floor(bare.damage/2));
    assert.doesNotMatch(sand({goggles:true}).text,/风镜/);
});

test('the summon cue reveals the new enemies at impact, and settling clears every transient combatant', () => {
    const battle = fixture(broodContract);
    const playback = new BattlePlayback();
    const frame = { x:0, y:0, width:32, height:32 };
    const assets = {hero:{},tank:{},monsters:{monsters:['r01_scrap_ant','r01_acid_killer_bug']
        .map(id=>({id,frames:[{rect:frame}]}))}};
    const visible = () => composeBattleScene(assets,battle.snapshot(),playback,0,'').sprites.filter(sprite=>sprite.enemyId).length;
    playback.observe(battle.snapshot());
    playback.advance(60000);
    const tell = battle.turn();
    playback.observe(battle.snapshot(),tell);
    playback.advance(60000);
    const arrival = battle.turn();
    playback.observe(battle.snapshot(),arrival);
    assert.equal(visible(),1);
    for (let i=0;i<4 && playback.busy && playback.current?.kind!=='summon';i++) playback.advanceAction();
    assert.equal(playback.current?.kind,'summon');
    assert.ok(playback.impacted);
    assert.equal(visible(),3);
    assert.ok(playback.records.some(text=>text.includes('沙钟幼虫从沙下钻出')));
    for (let i=0;i<8 && battle.snapshot().battle.phase==='command';i++) {
        const small = battle.enemies().some(unit=>unit.hp && unit.definitionId==='broodling');
        battle.turn(small ? battle.shoot('secondary','broodling') : battle.shoot());
    }
    const before = battle.snapshot();
    assert.equal(before.battle.outcome,'victory');
    assert.equal(before.battle.gold,175);
    const result = battle.world.dispatch(before.commandSequence + 1,{type:'FinishBattle',battleId:before.battle.id});
    assert.ok(result.ok,result.error);
    assert.equal(battle.snapshot().battle,null);
    assert.equal(battle.enemies().length,0);
});

test('both bounties can be won on foot with Salt Ferry weapons, even before either shortcut opens', () => {
    for (const contract of [rivetsContract,broodContract]) {
        const battle = fixture(contract,{mode:'walk',armor:'item.dune.plate'});
        for (let i=0;i<12 && battle.snapshot().battle.phase==='command';i++) {
            const young = battle.enemies().some(unit=>unit.hp > 0 && unit.definitionId==='broodling');
            battle.turn(battle.shoot('personal',young ? 'broodling' : undefined));
        }
        assert.equal(battle.snapshot().battle.outcome,'victory');
        assert.equal(battle.ammo(),48);
    }
});
