const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { Random } = require('../.logic-build/simulation/random/Random');
const { HERO, INVENTORY, TANK } = require('../.logic-build/simulation/contracts/Contracts');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');

const templateId = 'item.fc.cc';
const byId = (snapshot, id) => snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === id).components;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const move = (world, direction) => {
    const result = send(world, { type:'Move', direction });
    assert.ok(result.ok, result.error);
    assert.ok(result.events.some(event => event.type === 'Moved'));
    return result.snapshot;
};
const remaining = (snapshot, id = TANK) => byId(snapshot, id).vehicle.camouflageSteps;
const use = (world, instanceId = 'strip.1', targetId = TANK) =>
    send(world, { type:'Party', action:'useItem', instanceId, targetId });

function fixture(configure) {
    const id = 'r01_world';
    const tableId = 'encounter.r01.forest', backgroundKey = 'battle.bg.r01.forest';
    const map = {
        id, title:'测试野地', sceneKey:id, contentVersion:'camouflage.fixture',
        width:12, height:12, tileSize:16, vehicleFootprint:1,
        walk:Array(144).fill(1), drive:Array(144).fill(1), portals:[],
        spawns:{ from_factory:{x:4,y:4,facing:'east'}, garage:{x:5,y:4,facing:'east'} },
        objects:[{ id:'facility.r01.vehicle', kind:'facility', label:'工坊', x:4,y:4,width:1,height:1 }],
        encounterRules:{ chance:0, minSteps:1, graceSteps:0 },
        encounterZones:[{ id:'fixture.wild', x:0,y:0,width:12,height:12, enabled:true, tableId, backgroundKey }],
    };
    const maps = { [id]:map };
    const state = structuredClone(new GameWorld(maps).snapshot());
    const bag = byId(state, INVENTORY).inventory;
    bag.items.push({ instanceId:'strip.1', templateId }, { instanceId:'strip.2', templateId });
    bag.money = 900;
    state.flags.R01_HOME = true;
    configure?.(map, state);
    return { maps, world:GameWorld.restore(maps, state) };
}

test('camouflage consumes one strip, halves eligible encounter progress and rolls, and expires after 64 steps', () => {
    const { maps, world } = fixture((_, state) => { state.map.encounterDistance = 3; });
    const original = world.snapshot();
    assert.equal(remaining(original), undefined);
    assert.equal(GameWorld.restore(maps, original).snapshot().map.encounterDistance, 3);
    const applied = use(world);
    assert.ok(applied.ok, applied.error);
    assert.equal(remaining(applied.snapshot), 64);
    const applyAgain = use(world, 'strip.2');
    assert.equal(applyAgain.ok, false);
    const stock = byId(world.snapshot(), INVENTORY).inventory.items.filter(item => item.templateId === templateId);
    assert.deepEqual(stock.map(item => item.instanceId), ['strip.2']);

    const before = world.snapshot();
    const first = move(world, 'east');
    assert.equal(first.map.encounterDistance, 3);
    assert.equal(remaining(first), 63);
    assert.equal(first.random.encounter, before.random.encounter);
    const rng = new Random(before.random.encounter);
    const restored = GameWorld.restore(maps, first);
    assert.deepEqual(restored.snapshot(), first);
    for (let steps = 2; steps <= 64; steps++) {
        const snapshot = move(restored, steps % 2 === 0 ? 'west' : 'east');
        if (steps % 2 === 0) rng.next();
        assert.equal(snapshot.map.encounterDistance, 3 + Math.floor(steps / 2));
        assert.equal(snapshot.random.encounter, rng.save());
        assert.equal(remaining(snapshot), 64 - steps);
    }
    assert.equal(move(restored, 'east').map.encounterDistance, 36);
    assert.ok(use(restored, 'strip.2').ok);
});

test('camouflage requires the driven vehicle and its own cargo, and stays with a parked vehicle on save and vehicle switch', () => {
    const { maps, world } = fixture();
    assert.ok(send(world, { type:'ChangeTravelMode', mode:'walk' }).ok);
    assert.equal(use(world).ok, false);
    const purchase = send(world, { type:'Expedition', action:'purchase', objectId:'facility.r01.vehicle' });
    assert.ok(purchase.ok, purchase.error);
    assert.ok(send(world, { type:'ChangeTravelMode', mode:'drive' }).ok);
    assert.equal(use(world, 'strip.1', GARAGE_SECOND).ok, false);
    assert.ok(use(world).ok);
    move(world, 'east');
    assert.ok(send(world, { type:'ChangeTravelMode', mode:'walk' }).ok);
    assert.equal(move(world, 'west').map.encounterDistance, 1);
    assert.equal(remaining(world.snapshot()), 63);
    const board = send(world, { type:'Expedition', action:'board', vehicleId:GARAGE_SECOND });
    assert.ok(board.ok, board.error);
    const restored = GameWorld.restore(maps, board.snapshot);
    assert.equal(remaining(restored.snapshot()), 63);
    assert.equal(byId(restored.snapshot(), HERO).driver.vehicleId, GARAGE_SECOND);
    assert.equal(use(restored, 'strip.2', GARAGE_SECOND).ok, false);
    assert.equal(move(restored, 'west').map.encounterDistance, 2);
    assert.equal(remaining(restored.snapshot(), GARAGE_SECOND), undefined);
    assert.equal(remaining(restored.snapshot()), 63);
    const transfer = send(restored, { type:'Party', action:'moveItem', instanceId:'strip.2', ownerId:GARAGE_SECOND });
    assert.ok(transfer.ok, transfer.error);
    assert.ok(use(restored, 'strip.2', GARAGE_SECOND).ok);
    assert.equal(remaining(restored.snapshot(), GARAGE_SECOND), 64);
    const invalidSave = structuredClone(restored.snapshot());
    byId(invalidSave, TANK).vehicle.camouflageSteps = 65;
    assert.throws(() => GameWorld.restore(maps, invalidSave), /Invalid vehicle camouflage/);
});

test('grace steps, safe zones and story triggers leave a strip intact while visible encounters still start', () => {
    const { world } = fixture((map, state) => {
        state.map.safeDistance = 1;
        map.safeZones = [{ x:6,y:4,width:1,height:1, excludeRandomEncounters:true }];
        map.objects.push(
            { id:'story.fixture', kind:'story', label:'事件', flag:'FIXTURE_STORY', x:7,y:4,width:1,height:1 },
            { id:'enemy.fixture', kind:'visible-enemy', label:'明雷', encounterTableId:'encounter.r01.forest', x:8,y:4,width:1,height:1 },
        );
    });
    assert.ok(use(world).ok);
    assert.equal(remaining(move(world, 'east')), 64);
    assert.equal(remaining(move(world, 'east')), 64);
    const story = move(world, 'east');
    assert.equal(story.flags.FIXTURE_STORY, true);
    assert.equal(remaining(story), 64);
    const visible = move(world, 'east');
    assert.equal(visible.battle.source, 'visible');
    assert.equal(remaining(visible), 64);
});

test('guaranteed encounters still begin when camouflaged progress reaches the authored threshold', () => {
    const { world } = fixture(map => { map.encounterRules.maxSteps = 2; });
    assert.ok(use(world).ok);
    for (const direction of ['east','west','east']) assert.equal(move(world, direction).battle, null);
    const fight = move(world, 'west');
    assert.equal(fight.battle.source, 'random');
    assert.equal(remaining(fight), 60);
});
