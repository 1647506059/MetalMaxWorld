const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { lodgingPrice } = require('../.logic-build/simulation/systems/FieldSites');
const { chapterProgress } = require('../.logic-build/content/definitions/ChapterProgress');
const { interactionInReach, passable } = require('../.logic-build/content/definitions/MapDefinition');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { counterBack, counterMenu } = loadPresentation('presentation/shared/CounterMenu.ts');
const { fieldTile } = loadPresentation('presentation/shared/FieldProjection.ts');
const { maps, views } = build();

const HERO = 'actor.protagonist', TANK = 'vehicle.first', INVENTORY = 'inventory.party';
const MECHANIC = 'actor.companion.mechanic', FIGHTER = 'actor.companion.fighter';
const byId = (save, id) => save.ecs.entities.find(entry => entry.components.identity?.persistentId === id).components;
const money = save => byId(save, INVENTORY).inventory.money;
const point = (map, x, y) => ({ x, y, facing: 'north', mapId: map.id });
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);

function putAtCounter(save, map, object) {
    const position = [
        point(map, object.x, object.y + 1), point(map, object.x, object.y),
        point(map, object.x - 1, object.y), point(map, object.x + 1, object.y),
    ].find(candidate => passable(map, candidate, 'walk') && interactionInReach(object, candidate, 1));
    assert.ok(position, 'the counter must have a walkable reach position');
    byId(save, HERO).position = position;
    save.map.mapId = map.id;
    return save;
}

function checkpoint(map, object, gold = 200) {
    const save = structuredClone(new GameWorld(maps).snapshot());
    Object.assign(save.flags, { R01_HOME: true, R01_FATHER_NEWS: true, R01_FIRST_TANK: true, TIDEWORKS_PUMP_CLEAR: true });
    byId(save, HERO).driver.mode = 'walk';
    byId(save, INVENTORY).inventory.money = gold;
    return putAtCounter(save, map, object);
}

function mixedParty(save) {
    const spot = byId(save, HERO).position;
    for (const definition of Object.values(chapterProgress.partyMembers)) {
        const role = definition.id === MECHANIC ? 'mechanic' : 'fighter';
        save.flags[definition.flag] = true;
        save.ecs.entities.push({ entity: save.ecs.nextEntity++, components: {
            identity: { persistentId: definition.id, kind: 'actor', templateId: definition.id },
            position: { ...spot },
            driver: { actorId: definition.id, vehicleId: '', mode: 'walk' },
            actor: { hp: 3, maxHp: definition.maxHp, level: 1, drivingTalent: definition.drivingTalent, footTalent: definition.footTalent },
            partyMember: { role, name: role === 'mechanic' ? '温缆' : '乔临', home: { ...spot } },
        } });
    }
    byId(save, HERO).actor.hp = 2;
    return save;
}

function readyToStay(save, map, inn) {
    const world = GameWorld.restore(maps, save);
    const interaction = send(world, { type: 'Interact', objectId: inn.id });
    assert.ok(interaction.ok, interaction.error);
    assert.equal(money(interaction.snapshot), money(save));
    assert.equal(byId(interaction.snapshot, HERO).actor.hp, 2);
    const menu = counterMenu(interaction.snapshot, map, inn, 'root');
    const stay = menu.options.find(option => option.label === '住宿');
    const confirm = counterMenu(interaction.snapshot, map, inn, stay.action.page);
    assert.match(confirm.body, new RegExp(String(lodgingPrice(map.id, inn.id)) + ' G'));
    assert.deepEqual(confirm.options[1].action, { page: 'root' });
    return { world, option: confirm.options[0] };
}

test('both inns charge once on confirmation and restore every living companion in the room', () => {
    for (const map of [maps.r01_pine_room_inn, maps.r01_dune_room_inn]) {
        const inn = map.objects.find(object => object.fieldAction === 'rest');
        const save = mixedParty(checkpoint(map, inn));
        const { world, option } = readyToStay(save, map, inn);
        const result = send(world, option.action.command);
        assert.ok(result.ok, result.error);
        assert.equal(money(result.snapshot), 200 - lodgingPrice(map.id, inn.id));
        for (const id of [HERO, MECHANIC, FIGHTER]) {
            const { actor } = byId(result.snapshot, id);
            assert.equal(actor.hp, actor.maxHp);
        }
        assert.deepEqual(byId(result.snapshot, TANK).vehicle, byId(save, TANK).vehicle);
    }
});

test('an unaffordable stay is atomic, and lodging leaves remote and incapacitated companions alone', () => {
    const map = maps.r01_pine_room_inn, inn = map.objects.find(object => object.fieldAction === 'rest');
    const save = mixedParty(checkpoint(map, inn, lodgingPrice(map.id, inn.id) - 1));
    const { world, option } = readyToStay(save, map, inn);
    const before = world.snapshot();
    assert.equal(option.enabled, false);
    assert.equal(send(world, option.action.command).ok, false);
    assert.deepEqual(world.snapshot(), before);
    byId(save, INVENTORY).inventory.money = 100;
    byId(save, MECHANIC).position = { ...maps.r01_dune_room_inn.spawns.entrance, mapId: 'r01_dune_room_inn' };
    for (const status of ['down', 'carried']) {
        const fighter = byId(save, FIGHTER);
        fighter.actor.hp = 0;
        fighter.partyMember.recovery = status;
        const party = GameWorld.restore(maps, save), beforeRest = party.snapshot();
        assert.deepEqual(byId(beforeRest, MECHANIC).actor.proficiency, { driving: 12, repair: 12, combat: 0 });
        const rested = send(party, option.action.command);
        assert.ok(rested.ok, rested.error);
        for (const id of [MECHANIC, FIGHTER]) assert.deepEqual(byId(rested.snapshot, id), byId(beforeRest, id));
    }
});

test('the aid station restores one walking and one driving companion and leaves both vehicles intact', () => {
    const map = maps.r02_tideworks, aid = map.objects.find(object => object.id === 'aid.r02.pump');
    const save = mixedParty(checkpoint(map, aid));
    const mechanic = byId(save, MECHANIC), spare = structuredClone(byId(save, TANK));
    mechanic.position = point(map, 13, 3);
    mechanic.driver = { actorId: MECHANIC, vehicleId: GARAGE_SECOND, mode: 'drive' };
    spare.position = { ...mechanic.position };
    spare.identity = { persistentId: GARAGE_SECOND, kind: 'vehicle', templateId: GARAGE_SECOND };
    spare.vehicle.sp = 3;
    spare.vehicle.ammo = 1;
    save.ecs.entities.push({ entity: save.ecs.nextEntity++, components: spare });
    const world = GameWorld.restore(maps, save), before = world.snapshot();
    const result = send(world, { type: 'Interact', objectId: aid.id });
    assert.ok(result.ok, result.error);
    for (const id of [HERO, MECHANIC, FIGHTER]) {
        const { actor, driver } = byId(result.snapshot, id);
        assert.equal(actor.hp, actor.maxHp);
        assert.deepEqual(driver, byId(before, id).driver);
    }
    assert.equal(money(result.snapshot), money(before));
    for (const id of [TANK, GARAGE_SECOND]) assert.deepEqual(byId(result.snapshot, id), byId(before, id));
});

test('resting at the family repair shop shares the team recovery and charges no fee', () => {
    const home = maps.r01_town_room_father, father = home.objects.find(object => object.id === 'facility.r01.father');
    const world = GameWorld.restore(maps, mixedParty(checkpoint(home, father)));
    const result = send(world, { type: 'Interact', objectId: father.id });
    assert.ok(result.ok, result.error);
    assert.equal(result.events[0].type, 'Rested');
    for (const id of [HERO, MECHANIC, FIGHTER]) {
        const { actor } = byId(result.snapshot, id);
        assert.equal(actor.hp, actor.maxHp);
    }
    assert.equal(money(result.snapshot), 200);
});

test('the furniture counter shows separately priced goods, and purchased tiles only appear in the saved home', () => {
    const shop = maps.r01_town_room_tools, shopkeeper = shop.objects.find(object => object.id === 'facility.r01.tools');
    const home = maps.r01_town_room_father, view = views[home.id], decor = view.layers.find(layer => layer.name === 'Decor');
    const save = checkpoint(shop, shopkeeper);
    save.townLife = { workshopLamp: true };
    const world = GameWorld.restore(maps, save);
    const open = (snapshot, page) => counterMenu(snapshot, shop, shopkeeper, page);
    const catalogue = open(world.snapshot(), 'furniture');
    assert.deepEqual(catalogue.options.map(option => option.label), ['墙画', '编织地毯']);
    assert.equal(Object.keys(view.decorUnlockFlags).length, 2);
    for (const [i, option] of catalogue.options.entries()) {
        const page = option.action.page;
        const product = chapterProgress.townServices.furniture[i];
        const index = Number(Object.keys(view.decorUnlockFlags).find(key => view.decorUnlockFlags[key] === product.flag));
        assert.ok(Number.isSafeInteger(index));
        const tile = snapshot => fieldTile(view, decor, home, snapshot.flags, index % view.width, Math.floor(index / view.width));
        const before = world.snapshot(), sale = open(before, page);
        assert.equal(tile(before), 0);
        assert.equal(counterBack(page), 'furniture');
        assert.deepEqual(sale.options[1].action, { page: 'furniture' });
        assert.equal(money(world.snapshot()), money(before));

        const command = sale.options[0].action.command;
        const result = send(world, command);
        assert.ok(result.ok, result.error);
        assert.equal(money(result.snapshot), money(before) - product.price);
        assert.equal(send(world, command).ok, false);
        assert.deepEqual(world.snapshot(), result.snapshot);
        const loaded = GameWorld.restore(maps, world.snapshot()).snapshot();
        assert.equal(loaded.townLife.workshopLamp, true);
        assert.equal(tile(loaded), decor.data[index]);
        assert.equal(open(loaded, 'furniture').options[i].enabled, false);

        const budget = GameWorld.restore(maps, checkpoint(shop, shopkeeper, product.price - 1));
        const lowFunds = budget.snapshot();
        assert.equal(open(lowFunds, page).options[0].enabled, false);
        assert.equal(send(budget, command).ok, false);
        assert.deepEqual(budget.snapshot(), lowFunds);
    }
});
