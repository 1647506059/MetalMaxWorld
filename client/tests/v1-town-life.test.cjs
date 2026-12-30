const assert = require('node:assert/strict');
const test = require('node:test');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { interactionInReach, passable } = require('../.logic-build/content/definitions/MapDefinition');
const { adventureRecord, townLifePrices, reliefTarget, townStorageCapacity } = require('../.logic-build/simulation/systems/TownLifeSystem');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');

const { counterMenu } = loadPresentation('presentation/shared/CounterMenu.ts');
const { fieldMarkers } = loadPresentation('presentation/shared/FieldGuide.ts');
const inventory = snapshot => snapshot.ecs.entities.find(entry => entry.components.inventory).components.inventory;

function room(id, objectId, { home = true, money = 200, items = [] } = {}) {
    const map = maps[id], object = map.objects.find(candidate => candidate.id === objectId);
    const positions = [
        [object.x, object.y + 1], [object.x + 1, object.y], [object.x - 1, object.y], [object.x, object.y],
    ];
    const point = positions.map(([x,y]) => ({ x, y, mapId: id, facing: 'north' }))
        .find(position => passable(map, position, 'walk') && interactionInReach(object, position, 1));
    assert.ok(point, 'authored counter has a walkable interaction position');
    const save = structuredClone(new GameWorld(maps).snapshot());
    const hero = save.ecs.entities.find(entry => entry.components.driver).components;
    hero.position = point;
    hero.driver.mode = 'walk';
    save.map.mapId = id;
    save.flags.R01_HOME = home;
    Object.assign(inventory(save), { money, items });
    const menu = (snapshot, page) => counterMenu(snapshot, map, object, page);
    const command = (action, rest = {}) => ({ type: 'TownLife', objectId, action, ...rest });
    return { save, menu, command };
}

function send(world, command) {
    return world.dispatch(world.snapshot().commandSequence + 1, command);
}

test('the Rust River locker moves an item instance across saves and enforces reach and quest ownership', async () => {
    const scrap = { instanceId: 'test.scrap', templateId: 'item.scrap' };
    const quest = { instanceId: 'test.note', templateId: 'item.parts_list' };
    const office = room('r01_town_room_tools', 'facility.r01.tools', { items: [scrap, quest] });
    const remote = new GameWorld(maps);
    const remoteBefore = remote.snapshot();
    assert.equal(send(remote, office.command('deposit', { instanceId: scrap.instanceId })).ok, false);
    assert.deepEqual(remote.snapshot(), remoteBefore);
    const port = { async prepare() { return { instanceId: 'town-test', async activate() {}, dispose() {} }; } };
    const app = new GameApplication(maps, port, 1, office.save);
    assert.ok(await app.start());
    try {
        assert.equal(app.send(office.command('deposit', { instanceId: quest.instanceId })).ok, false);
        const selection = office.menu(app.snapshot, 'deposit').options;
        assert.deepEqual(selection.map(option => option.label), ['可回收废料']);
        assert.equal(app.send(selection[0].action.command).ok, true);
        const saved = app.save();
        assert.deepEqual(saved.townLife.storage, [scrap]);
        assert.deepEqual(inventory(saved).items, [quest]);
        const reopened = GameWorld.restore(maps, saved);
        const take = office.menu(reopened.snapshot(), 'withdraw').options[0].action.command;
        assert.equal(send(reopened, take).ok, true);
        assert.equal(send(reopened, take).ok, false);
        assert.deepEqual(inventory(reopened.snapshot()).items, [quest, scrap]);
        const duplicated = structuredClone(saved);
        inventory(duplicated).items.push(scrap);
        assert.throws(() => GameWorld.restore(maps, duplicated), /Invalid town life state/);
    } finally {
        app.dispose();
    }
});

test('a tavern drink, a workshop lamp and a relief pledge have persistent outcomes and separate fees', () => {
    const bar = room('r01_town_room_home-2', 'facility.r01.bar', { home: false });
    const drinks = GameWorld.restore(maps, bar.save);
    const receipt = send(drinks, bar.menu(drinks.snapshot(), 'bar-tab').options[0].action.command);
    assert.equal(receipt.ok, true);
    assert.equal(inventory(receipt.snapshot).money, 200 - townLifePrices.drink);
    assert.equal(receipt.snapshot.townLife.drinks, 1);
    assert.equal(receipt.events[0].data.townLifeAction, 'drink');
    const change=room('r01_town_room_home-2','facility.r01.bar',{money:townLifePrices.drink+0.1});
    const paid=send(GameWorld.restore(maps,change.save),change.command('drink'));
    assert.ok(paid.ok,paid.error);
    assert.equal(inventory(GameWorld.restore(maps,paid.snapshot).snapshot()).money,0.1);

    const father = room('r01_town_room_father', 'facility.r01.father');
    const home = GameWorld.restore(maps, father.save);
    assert.equal(send(home, father.command('buyFurniture')).ok, true);
    assert.equal(send(home, father.command('buyFurniture')).ok, false);
    assert.equal(inventory(home.snapshot()).money, 200 - townLifePrices.buyFurniture);
    const loadedHome = GameWorld.restore(maps, home.snapshot()).snapshot();
    assert.equal(loadedHome.townLife.workshopLamp, true);
    assert.match(father.menu(loadedHome, 'furniture').body, /已经.*装/);

    const guild = room('r01_town_room_guild', 'facility.r01.guild');
    const donations = GameWorld.restore(maps, guild.save);
    for (let i = 0; i < reliefTarget / townLifePrices.donate; i++) {
        assert.equal(send(donations, guild.command('donate')).ok, true);
    }
    assert.equal(send(donations, guild.command('donate')).ok, false);
    assert.equal(inventory(donations.snapshot()).money, 200 - reliefTarget);
    assert.match(guild.menu(donations.snapshot(), 'relief').body, /募集完成/);
    const guildMap = maps.r01_town_room_guild, memorialId = 'landmark.r01.relief_memorial';
    assert.ok(!fieldMarkers(guildMap, guild.save).some(marker => marker.id === memorialId));
    assert.equal(donations.snapshot().flags.RELIEF_MEMORIAL, true);
    assert.equal(fieldMarkers(guildMap, donations.snapshot()).filter(marker => marker.id === memorialId).length, 1);

    const visitor = room(guildMap.id, memorialId).save;
    visitor.townLife = { donated: reliefTarget };
    const legacy = GameWorld.restore(maps, visitor);
    assert.equal(legacy.snapshot().flags.RELIEF_MEMORIAL, true);
    const read = send(legacy, {type:'Interact', objectId:memorialId});
    assert.ok(read.ok, read.error);
    assert.match(read.events[0].data.text, /铭牌上记着/);
});

test('existing donation totals and storage items survive changes to configured fees and limits', () => {
    const guild = room('r01_town_room_guild', 'facility.r01.guild');
    const remainder = townLifePrices.donate - 1;
    guild.save.townLife = { donated: reliefTarget - remainder };
    const world = GameWorld.restore(maps, guild.save);
    const donation = guild.menu(world.snapshot(), 'relief').options[0];
    assert.equal(donation.detail, remainder + ' G');
    const paid = send(world, donation.action.command);
    assert.ok(paid.ok, paid.error);
    assert.equal(inventory(paid.snapshot).money, 200 - remainder);
    assert.equal(paid.snapshot.townLife.donated, reliefTarget);

    const scrap = { instanceId: 'fixture.new', templateId: 'item.scrap' };
    const office = room('r01_town_room_tools', 'facility.r01.tools', { items: [scrap] });
    const stored = Array.from({ length: townStorageCapacity + 1 }, (_, index) => ({
        instanceId: 'fixture.old.' + index, templateId: 'item.scrap',
    }));
    office.save.townLife = { storage: stored };
    const reopened = GameWorld.restore(maps, office.save);
    assert.equal(send(reopened, office.command('deposit', { instanceId: scrap.instanceId })).ok, false);
    assert.equal(send(reopened, office.command('withdraw', { instanceId: stored[0].instanceId })).ok, true);
    assert.equal(reopened.snapshot().townLife.storage.length, townStorageCapacity);
});

test('retirement requires opening the home chapter and keeps the stable exploration state', () => {
    const father = room('r01_town_room_father', 'facility.r01.father', { home: false });
    assert.equal(send(GameWorld.restore(maps, father.save), father.command('retire')).ok, false);
    father.save.flags.R01_HOME = true;
    const home = GameWorld.restore(maps, father.save);
    const before = home.snapshot();
    const confirm = father.menu(before, 'retire').options[0].action.command;
    const result = send(home, confirm);
    assert.equal(result.ok, true);
    assert.equal(result.events[0].data.townLifeAction, 'retire');
    assert.deepEqual(result.snapshot.ecs, before.ecs);
    assert.deepEqual(result.snapshot.map, before.map);
    assert.deepEqual(result.snapshot.flags, before.flags);
    assert.equal(result.snapshot.pending, null);
    assert.equal(result.snapshot.battle, null);
    assert.deepEqual(GameWorld.restore(maps, result.snapshot).snapshot(), result.snapshot);
});

test('a saved gold goal announces a later sale once and can be cleared', () => {
    const scrap = { instanceId: 'test.scrap', templateId: 'item.scrap' };
    const fixture = room('r01_town_room_tools', 'facility.r01.tools', { money: 10, items: [scrap] });
    const initial = GameWorld.restore(maps, fixture.save);
    const goal = amount => ({ type: 'TownLife', objectId: 'system.adventure', action: 'setGoldGoal', amount });
    assert.equal(send(initial, goal(1000000)).ok, false);
    const prepared = send(initial, goal(20));
    assert.equal(prepared.ok, true);
    assert.equal(prepared.snapshot.townLife.goldGoal, 20);
    assert.equal(prepared.snapshot.townLife.goldGoalReached, undefined);
    const world = GameWorld.restore(maps, prepared.snapshot);
    const sale = send(world, { type: 'Shop', objectId: 'facility.r01.tools', offerId: 'sell:item.scrap' });
    assert.equal(sale.ok, true);
    assert.equal(sale.snapshot.townLife.goldGoalReached, true);
    assert.equal(sale.events.filter(event => event.data.townLifeAction === 'goldGoalReached').length, 1);
    const reopened = GameWorld.restore(maps, sale.snapshot);
    assert.equal(send(reopened, { type: 'Wait' }).events.some(event => event.data.townLifeAction === 'goldGoalReached'), false);
    const cleared = send(reopened, goal(0));
    assert.equal(cleared.snapshot.townLife.goldGoal, undefined);
    assert.equal(cleared.snapshot.townLife.goldGoalReached, undefined);
});

test('completed battles add defeated enemies to the saved adventure record exactly once', () => {
    const map = {
        id: 'r01_world', sceneKey: 'World_R01', title: '讨伐记录测试', width: 8, height: 8, tileSize: 32,
        contentVersion: 'town-life-test', walk: Array(64).fill(1), drive: Array(64).fill(1),
        spawns: { from_factory: { x: 1, y: 1, facing: 'east' } }, portals: [], safeZones: [], encounterZones: [],
        encounterRules: { minSteps: 2, chance: 0, graceSteps: 6 },
        objects: [{ id: 'visible.test', kind: 'visible-enemy', x: 2, y: 1, width: 1, height: 1,
            label: '测试目标', encounterTableId: 'encounter.r01.wilderness' }],
    };
    const region = { r01_world: map };
    const world = new GameWorld(region, 1);
    const started = send(world, { type: 'Interact', objectId: 'visible.test' });
    assert.ok(started.snapshot.battle, started.error);
    const battleId = started.snapshot.battle.id;
    for (let turn = 0; turn < 20 && world.snapshot().battle.phase === 'command'; turn++) {
        const target = world.snapshot().ecs.entities.find(entry => entry.components.battleUnit?.side === 'enemy'
            && entry.components.battleUnit.hp > 0).components.battleUnit;
        assert.equal(send(world, { type: 'BattleAction', battleId, action: { type: 'Attack', targetId: target.unitId, weapon: 'main' } }).ok, true);
    }
    const outcome = world.snapshot();
    assert.equal(outcome.battle.outcome, 'victory');
    const enemies = outcome.ecs.entities.filter(entry => entry.components.battleUnit?.side === 'enemy')
        .map(entry => entry.components.battleUnit);
    assert.equal(send(world, { type: 'FinishBattle', battleId }).ok, true);
    assert.equal(send(world, { type: 'FinishBattle', battleId }).ok, false);
    const restored = GameWorld.restore(region, world.snapshot()).snapshot();
    assert.equal(restored.townLife.battles.victory, 1);
    assert.equal(Object.values(restored.townLife.defeated).reduce((a,b)=>a+b, 0), enemies.length);
    assert.ok(adventureRecord(restored).includes(enemies[0].name));
});

test('purchasing from the self-service station pays once and preserves its prize through the save', () => {
    const office=room('r01_town_room_tools','facility.r01.tools',{money:50});
    office.save.random.loot=1;
    const world=GameWorld.restore(maps,office.save);
    const command=office.command('vending');
    const result=send(world,command);
    assert.ok(result.ok,result.error);
    assert.match(result.events.at(-1).data.text,/抽中/);
    const bag=inventory(world.snapshot());
    const { vending } = require('../.logic-build/content/definitions/ChapterProgress').chapterProgress.townServices;
    assert.equal(bag.money, 50 - vending.price);
    assert.deepEqual(bag.items.map(item => item.templateId), [vending.itemId, vending.prizeItemId]);
    assert.deepEqual(GameWorld.restore(maps,world.snapshot()).snapshot(),world.snapshot());
});
