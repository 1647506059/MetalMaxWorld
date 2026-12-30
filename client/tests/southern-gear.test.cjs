const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterActions, claimedBountyCount } = require('../.logic-build/simulation/ChapterServices');
const { RIVETJAW_BOUNTY, portContract, wardContract } = require('../.logic-build/content/definitions/BattleDefinition');
const { chapterItems } = require('../.logic-build/content/definitions/ChapterItems');
const { movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { HERO, TANK, INVENTORY } = require('../.logic-build/simulation/contracts/Contracts');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');

const armory = 'facility.r01.equipment';
const garage = 'facility.r01.vehicle-equipment';
const fixtures = [
    { map: 'r07_port', cash: 18000, defense: 'item.fc.14', specialty: 'item.port.gloves', slot: 'legs', personCost: 900,
        weapon: 'item.dune.scattergun', part: 'item.fc.45', partCost: 16500, vehicleSlot: 'mainGun',
        secondPart: 'part.dune.twin_turbo', reserve: 600 },
    { map: 'r08_clinic', cash: 24000, defense: 'item.fc.1c', specialty: 'item.clinic.harness', slot: 'protector', personCost: 5200,
        weapon: 'item.dune.rail_rifle', part: 'item.fc.7f', partCost: 15200, vehicleSlot: 'engine',
        secondPart: 'item.dune.rail_cannon', climate: 'item.fc.d6', reserve: 3600 },
];

const person = (s, id) => s.ecs.entities.find(e => e.components.identity?.persistentId === id).components;
const bag = s => person(s, INVENTORY).inventory;
const buyId = itemId => 'buy:' + itemId;
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);

function atCounter(map, id, initial, cash, mode = 'walk') {
    const object = map.objects.find(o => o.id === id);
    assert.ok(object, map.id + '/' + id);
    const save = structuredClone(initial ?? new GameWorld(maps).snapshot());
    save.flags.R01_HOME = save.flags.R01_FIRST_TANK = true;
    save.map.mapId = map.id;
    const pos = { mapId: map.id, x: object.x, y: object.y, facing: 'north' };
    assert.equal(movementBarrier(map, pos, mode, save.flags), undefined);
    assert.equal(portalAt(map, pos), undefined);
    person(save, HERO).position = pos;
    person(save, HERO).driver.mode = mode;
    if (mode === 'drive') person(save, TANK).position = { ...pos };
    if (cash !== undefined) bag(save).money = cash;
    return { world: GameWorld.restore(maps, save), object };
}

function purchase(world, map, object, item, expectedPrice) {
    const before = world.snapshot();
    const offer = chapterActions(before, map, object.id, object).find(o => o.command.offerId === buyId(item));
    assert.equal(offer.balanceAfter, bag(before).money - expectedPrice, offer.label);
    assert.ok(offer.equipNow?.enabled, offer.equipNow?.error);
    const result = send(world, { ...offer.command, equipNow: true });
    assert.ok(result.ok, result.error);
    assert.equal(bag(result.snapshot).money, offer.balanceAfter);
    return result.snapshot;
}

test('southern counters expose only the local stock in previews and commands', () => {
    for (const fixture of fixtures) {
        const map = maps[fixture.map];
        const other = fixtures.find(f => f !== fixture);
        for (const [id, stock, foreign, mode] of [
            [armory, [fixture.weapon, fixture.defense, fixture.specialty], other.specialty, 'walk'],
            [garage, [fixture.part, fixture.secondPart,fixture.climate].filter(Boolean), other.part, 'drive'],
        ]) {
            const { world, object } = atCounter(map, id, undefined, 200000, mode);
            const before = world.snapshot();
            const offers = chapterActions(before, map, id, object).filter(a => a.shopGroup === 'buy');
            assert.deepEqual(offers.map(o => o.command.offerId).sort(), stock.map(buyId).sort());
            assert.ok(stock.every(item => offers.find(o => o.command.offerId === buyId(item)).balanceAfter
                <= bag(before).money - chapterItems[item].sell));
            const rejected = send(world, { type: 'Shop', objectId: id, offerId: buyId(foreign), equipNow: true });
            assert.equal(rejected.ok, false);
            assert.match(rejected.error, /没有这项服务/);
            assert.deepEqual(world.snapshot(), before);
        }
    }
});

test('both southern contracts count toward equipment orders only after payout', () => {
    const rewards = { [RIVETJAW_BOUNTY]: 'claimed', [portContract.id]: 'pending', [wardContract.id]: 'pending' };
    assert.equal(claimedBountyCount(rewards), 1);
    rewards[portContract.id] = 'claimed';
    assert.equal(claimedBountyCount(rewards), 2);
    rewards[wardContract.id] = 'claimed';
    assert.equal(claimedBountyCount(rewards), 3);
});

test('one regional bounty pays for personal protection, a fitted vehicle upgrade and return supplies', () => {
    for (const fixture of fixtures) {
        const map = maps[fixture.map];
        const personal = atCounter(map, armory, undefined, fixture.cash);
        const protectedParty = purchase(personal.world, map, personal.object, fixture.defense, fixture.personCost);
        assert.equal(person(protectedParty, HERO).actor[fixture.slot], fixture.defense);

        const { world, object } = atCounter(map, garage, protectedParty, undefined, 'drive');
        const original = person(world.snapshot(), TANK).vehicle;
        const fitted = purchase(world, map, object, fixture.part, fixture.partCost);
        const vehicle = person(fitted, TANK).vehicle;
        assert.equal(vehicle[fixture.vehicleSlot], fixture.part);
        assert.equal(bag(fitted).money, fixture.reserve);
        const stored = bag(fitted).items.find(i => i.templateId === original[fixture.vehicleSlot]);
        assert.ok(stored, 'the shop preserves the old part for resale');
        if (fixture.vehicleSlot === 'mainGun') {
            assert.equal(stored.mainAmmo, original.ammo);
            assert.equal(vehicle.ammo, chapterItems[fixture.part].ammoCapacity);
        } else assert.equal(vehicle.ammo, original.ammo);

        const restored = GameWorld.restore(maps, fitted);
        const oldPartSale = chapterActions(restored.snapshot(), map, garage, object).find(o =>
            o.command.offerId === (fixture.vehicleSlot === 'mainGun'
                ? 'sell-main:' + stored.instanceId : 'sell:' + stored.templateId));
        assert.ok(oldPartSale?.enabled);
        const sold = send(restored, oldPartSale.command);
        assert.ok(sold.ok, sold.error);
        assert.equal(bag(sold.snapshot).money, fixture.reserve + chapterItems[stored.templateId].sell);
        assert.ok(!bag(sold.snapshot).items.some(i => i.instanceId === stored.instanceId));
        const refill = chapterActions(sold.snapshot,map,garage,object).find(o => o.command.offerId === 'refill');
        assert.ok(refill?.enabled);
        const topped = send(restored, refill.command);
        assert.ok(topped.ok, topped.error);
        const supplied = person(topped.snapshot, TANK).vehicle;
        assert.equal(supplied.sp, supplied.maxSp);
        assert.equal(supplied.ammo, chapterItems[supplied.mainGun].ammoCapacity);
        assert.ok(bag(topped.snapshot).money > 0);
    }
});

test('port gloves and clinic harness can be quoted, worn, saved, removed and cannot be bought short of the price',()=>{
    for(const [area,item,slot,price,defense,effect] of [
        ['r07_port','item.port.gloves','arms',750,9,/酸蚀少 1 回合/],
        ['r08_clinic','item.clinic.harness','armor',1600,25,/多恢复 20 HP/],
    ]){
        const map=maps[area],{world,object}=atCounter(map,armory,undefined,price);
        assert.equal(chapterItems[item].defense,defense);
        assert.equal(chapterItems[item].sell,price/2);
        const initial=world.snapshot();
        const offer=chapterActions(initial,map,armory,object).find(o=>o.command.offerId===buyId(item));
        assert.match(offer.detail,effect);
        assert.match(offer.equipNow.preview,effect);
        assert.deepEqual(world.snapshot(),initial);
        const poor=atCounter(map,armory,undefined,price-1).world;
        const before=poor.snapshot();
        assert.equal(send(poor,{...offer.command,equipNow:true}).ok,false);
        assert.deepEqual(poor.snapshot(),before);
        const worn=purchase(world,map,object,item,price);
        assert.equal(bag(worn).money,0);
        const loaded=GameWorld.restore(maps,structuredClone(worn));
        assert.equal(person(loaded.snapshot(),HERO).actor[slot],item);
        const removed=send(loaded,{type:'Equipment',action:'unequip',slot});
        assert.ok(removed.ok,removed.error);
        assert.notEqual(person(removed.snapshot,HERO).actor[slot],item);
        assert.equal(bag(removed.snapshot).items.filter(i=>i.templateId===item).length,1);
    }
});
