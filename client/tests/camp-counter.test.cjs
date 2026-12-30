const assert = require('node:assert/strict');
const test = require('node:test');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO, INVENTORY, TANK } = require('../.logic-build/simulation/contracts/Contracts');
const { chapterItems } = require('../.logic-build/content/definitions/ChapterItems');
const { chapterProgress } = require('../.logic-build/content/definitions/ChapterProgress');
const { interactionInReach, movementBarrier } = require('../.logic-build/content/definitions/MapDefinition');
const { inventoryBinCapacity, inventoryOwner } = require('../.logic-build/simulation/InventoryOwnership');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { counterMenu } = loadPresentation('presentation/shared/CounterMenu.ts');

const camps = { south: 4, lake: 6, west: 6, ferry: 8, oasis: 10 };
const byId = (s,id) => s.ecs.entities.find(e => e.components.identity?.persistentId === id).components;
const bag = s => byId(s,INVENTORY).inventory;
const actor = (s,id = HERO) => byId(s,id).actor;
const send = (w,command) => w.dispatch(w.snapshot().commandSequence+1,command);
const flag = code => 'CAMP_WEAPONS_' + code.toUpperCase();

function site(code, role) {
    const map = maps['r01_camp_' + code];
    const object = map.objects.find(o => o.id === 'camp.' + code + '.' + role);
    assert.ok(object);
    return { map, object };
}

function checkpoint(map, object, gold) {
    const save = structuredClone(new GameWorld(maps).snapshot());
    Object.assign(save.flags, { R01_HOME:true, R01_FIRST_TANK:true, TIDEWORKS_PUMP_CLEAR:true });
    const candidates = [
        { x:object.x, y:object.y+1, facing:'north' },
        { x:object.x-1, y:object.y, facing:'east' },
        { x:object.x+1, y:object.y, facing:'west' },
        { x:object.x, y:object.y-1, facing:'south' },
        { x:object.x, y:object.y, facing:'north' },
    ];
    const position = candidates.find(p => !movementBarrier(map,p,'walk',save.flags) && interactionInReach(object,p));
    assert.ok(position,'expected a walkable position at '+object.id);
    Object.assign(byId(save,HERO), { position:{ ...position, mapId:map.id } });
    byId(save,HERO).driver.mode = 'walk';
    save.map.mapId = map.id;
    bag(save).money = gold;
    bag(save).items = [];
    return save;
}

function addCompanion(save, role, hp, recovery) {
    const member = chapterProgress.partyMembers[role], spot = byId(save,HERO).position;
    save.flags[member.flag] = true;
    save.ecs.entities.push({ entity:save.ecs.nextEntity++, components:{
        identity:{ persistentId:member.id, templateId:member.id, kind:'actor' },
        position:{ ...spot },
        driver:{ actorId:member.id, mode:'walk', vehicleId:'' },
        actor:{ hp, maxHp:member.maxHp, level:1, drivingTalent:member.drivingTalent, footTalent:member.footTalent },
        partyMember:{ role, name:role === 'mechanic' ? '温缆' : '乔临', home:{ ...spot }, ...(recovery && { recovery }) },
    } });
    return member;
}

function denied(world, command, reason) {
    const before = world.snapshot();
    const result = send(world,command);
    assert.equal(result.ok,false);
    if (reason) assert.match(result.error,reason);
    assert.deepEqual(world.snapshot(),before);
}

test('all camps use the saved trader role and their own shelves for menus, purchases, and sales', () => {
    const seen = { weapons:new Set(), items:new Set() };
    const goods = [
        { instanceId:'medicine', templateId:'item.heal' },
        { instanceId:'weapon', templateId:'item.r01.carbine' },
        { instanceId:'armor', templateId:'item.r01.vest' },
        { instanceId:'vehicle-supply', templateId:'item.repair', ownerId:TANK },
    ];
    for (const code of Object.keys(camps)) {
        const { map, object } = site(code,'trader');
        const save = checkpoint(map,object,10000);
        bag(save).items = structuredClone(goods);
        const offerIds = {};
        for (const weapons of [false,true]) {
            const kind = weapons ? 'weapons' : 'items';
            if (weapons || code !== 'south') save.flags[flag(code)] = weapons;
            const world = GameWorld.restore(maps,save);
            const open = page => counterMenu(world.snapshot(),map,object,page);
            assert.equal(open('root').title,weapons ? '武器商' : '道具商');
            const buy = open('buy').options;
            const ids = buy.map(o=>o.action.page.offerId);
            assert.equal(ids.length,4);
            for (const id of ids) {
                assert.ok(id.startsWith(kind+':'));
                const item = chapterItems[id.slice(kind.length+1)];
                assert.equal(item.kind,weapons ? 'personalEquipment' : 'personalItem');
                if (weapons) assert.equal(item.slot,'weapon');
            }
            seen[kind].add(ids.join('|'));
            offerIds[kind] = ids[0];
            const sale = open('sell').options;
            assert.deepEqual(sale.map(o=>o.action.page.offerId),[weapons ? 'sell:item.r01.carbine' : 'sell:item.heal']);
            for (const item of goods.filter(item => 'sell:'+item.templateId !== sale[0].action.page.offerId))
                denied(world,{ type:'Shop', objectId:object.id, offerId:'sell:'+item.templateId });
            const sellOrder = open(sale[0].action.page).options[0].action.command;
            const sold = send(world,sellOrder);
            assert.ok(sold.ok,sold.error);
            const sellItem = chapterItems[sellOrder.offerId.slice('sell:'.length)];
            assert.equal(bag(sold.snapshot).money,10000+sellItem.sell);
            if (weapons) denied(world,{ type:'Shop', objectId:object.id, offerId:offerIds.items });
            else {
                const option = buy[0], quote = open(option.action.page);
                const cancel = quote.options.find(o=>o.label==='取消');
                assert.equal(cancel.action.page,'buy');
                const before = world.snapshot(), price = Number(/ (\d+)G$/.exec(option.label)[1]);
                assert.match(quote.body,new RegExp(`金钱　${bag(before).money} → ${bag(before).money-price} G`));
                assert.deepEqual(world.snapshot(),before);
                const bought = send(world,quote.options[0].action.command);
                assert.ok(bought.ok,bought.error);
                assert.equal(bag(bought.snapshot).money,bag(before).money-price);
                const restored = GameWorld.restore(maps,bought.snapshot);
                assert.deepEqual(counterMenu(restored.snapshot(),map,object,'buy').options.map(o=>o.action.page.offerId),ids);
                const resold = send(restored,{ ...sellOrder, offerId:'sell:'+option.action.page.offerId.slice('items:'.length) });
                assert.ok(resold.ok,resold.error);
                assert.ok(bag(resold.snapshot).money <= bag(before).money);
            }
        }
        save.flags[flag(code)] = false;
        denied(GameWorld.restore(maps,save),{ type:'Shop', objectId:object.id, offerId:offerIds.weapons });
    }
    assert.equal(seen.items.size,5);
    assert.equal(seen.weapons.size,5);
});

test('camp orders reject absent customers, bad quantities, insufficient funds, and full bins atomically', () => {
    const { map, object } = site('south','trader');
    const save = checkpoint(map,object,0);
    const order = { type:'Shop', objectId:object.id, offerId:'items:item.heal' };
    denied(GameWorld.restore(maps,save),order,/不足/);
    bag(save).money = 50;
    denied(GameWorld.restore(maps,save),{ ...order, quantity:2 },/数量/);
    const remote = structuredClone(save), foreignMap = maps.r01_pine_room_inn;
    remote.map.mapId = foreignMap.id;
    byId(remote,HERO).position = { ...foreignMap.spawns.entrance, mapId:foreignMap.id };
    denied(GameWorld.restore(maps,remote),order,/靠近/);
    bag(save).items = Array.from({ length:inventoryBinCapacity },(_,i)=>({ instanceId:'heal.'+i, templateId:'item.heal' }));
    denied(GameWorld.restore(maps,save),order,/库存已满/);
    const mechanic = addCompanion(save,'mechanic',10);
    const world = GameWorld.restore(maps,save);
    const orderForMate = {...order,recipientId:mechanic.id};
    const delivered=send(world,orderForMate);
    assert.ok(delivered.ok,delivered.error);
    assert.equal(bag(delivered.snapshot).items.filter(i=>inventoryOwner(i)===mechanic.id).length,1);
    const sold=send(world,{...orderForMate,offerId:'sell:item.heal'});
    assert.ok(sold.ok,sold.error);
    assert.deepEqual(bag(sold.snapshot).items,bag(save).items);
    const rebought=send(world,orderForMate);
    assert.ok(rebought.ok,rebought.error);
    assert.equal(bag(rebought.snapshot).money,50-22*2+chapterItems['item.heal'].sell);
    assert.equal(bag(rebought.snapshot).items.filter(i=>inventoryOwner(i)===mechanic.id).length,1);
});

test('weapon counters use the selected companion, show attack and enforce equip roles', () => {
    const { map, object } = site('lake','trader');
    const save = checkpoint(map,object,500), mechanic = addCompanion(save,'mechanic',10);
    save.flags[flag('lake')] = true;
    const world = GameWorld.restore(maps,save);
    const open = page => counterMenu(world.snapshot(),map,object,page);
    const targets = open('buy').options;
    const recipient = id => targets.find(o=>o.action.page.recipientId===id).action.page;
    const quote = id => {
        const list = open(recipient(id));
        const boomerang = list.options.find(o=>o.action.page.offerId==='weapons:item.fc.2e');
        return open(boomerang.action.page);
    };
    const equip = id => quote(id).options.find(o=>o.label==='购买并装备');
    assert.equal(equip(HERO).enabled,false);
    assert.match(equip(HERO).detail,/仅限机械师/);
    denied(world,equip(HERO).action.command,/仅限机械师/);
    const allowed = equip(mechanic.id);
    assert.equal(allowed.enabled,true);
    assert.match(allowed.detail,/攻击.*→.*攻击范围/s);
    const packed = send(GameWorld.restore(maps,save),quote(mechanic.id).options[0].action.command);
    assert.ok(packed.ok,packed.error);
    const purchased = bag(packed.snapshot).items.find(i=>i.templateId==='item.fc.2e');
    assert.equal(inventoryOwner(purchased),mechanic.id);
    const result = send(world,allowed.action.command);
    assert.ok(result.ok,result.error);
    assert.equal(actor(result.snapshot,mechanic.id).weapon,'item.fc.2e');
    assert.equal(actor(result.snapshot).weapon,actor(save).weapon);
    assert.equal(bag(result.snapshot).money,176);
});

test('all camp inns quote and charge their fixed price once for a wounded party', () => {
    for (const [code,price] of Object.entries(camps)) {
        const { map, object } = site(code,'inn');
        const save = checkpoint(map,object,60);
        Object.assign(actor(save),{ hp:21, maxHp:80 });
        const mechanic = addCompanion(save,'mechanic',9);
        const fallen = addCompanion(save,'fighter',0,'down');
        Object.assign(byId(save,TANK).vehicle,{ sp:15, ammo:7 });
        const world = GameWorld.restore(maps,save);
        const greeting = send(world,{ type:'Interact', objectId:object.id });
        assert.ok(greeting.ok,greeting.error);
        assert.equal(actor(greeting.snapshot).hp,21);
        assert.equal(bag(greeting.snapshot).money,60);
        const open = page => counterMenu(world.snapshot(),map,object,page);
        const quote = open(open('root').options.find(o=>o.label==='住宿').action.page);
        assert.match(quote.body,new RegExp(`住宿收取 ${price} G`));
        assert.match(quote.body,new RegExp(`住宿后余额　${60-price} G`));
        assert.match(quote.body,/倒地队员需要单独救援/);
        assert.deepEqual(quote.options[1].action,{ page:'root' });
        assert.equal(quote.options[0].enabled,true);
        const command = quote.options[0].action.command, result = send(world,command);
        assert.ok(result.ok,result.error);
        assert.equal(bag(result.snapshot).money,60-price);
        assert.equal(actor(result.snapshot).hp,80);
        assert.equal(actor(result.snapshot,mechanic.id).hp,mechanic.maxHp);
        assert.equal(actor(result.snapshot,fallen.id).hp,0);
        assert.equal(byId(result.snapshot,fallen.id).partyMember.recovery,'down');
        assert.deepEqual(byId(result.snapshot,TANK).vehicle,byId(save,TANK).vehicle);
        assert.match(result.events.find(event=>event.data.townLifeAction==='stay').data.text,/余额 .*倒地队员/);
        assert.equal(open('lodging').options[0].enabled,false);
        denied(world,command,/体力已满/);
    }
});

test('camp inn balance, cancellation and stale wrong-map confirmations leave the save intact', () => {
    const { map, object } = site('south','inn');
    const save = checkpoint(map,object,3);
    actor(save).hp = 2;
    let world = GameWorld.restore(maps,save);
    const menu = counterMenu(world.snapshot(),map,object,'lodging'), command = menu.options[0].action.command;
    assert.match(menu.body,/还差 1 G/);
    assert.equal(menu.options[0].enabled,false);
    assert.equal(menu.options[1].label,'取消');
    counterMenu(world.snapshot(),map,object,menu.options[1].action.page);
    assert.equal(bag(world.snapshot()).money,3);
    denied(world,command,/还差 1 G/);
    bag(save).money = 4;
    world = GameWorld.restore(maps,save);
    assert.equal(counterMenu(world.snapshot(),map,object,'lodging').options[0].enabled,true);
    assert.ok(send(world,command).ok);
    assert.equal(bag(world.snapshot()).money,0);
    const next = site('lake','inn');
    denied(GameWorld.restore(maps,checkpoint(next.map,next.object,60)),command,/无法办理/);
    actor(save).hp = actor(save).maxHp;
    world = GameWorld.restore(maps,save);
    assert.match(counterMenu(world.snapshot(),map,object,'lodging').body,/大家精神都很好/);
    denied(world,command,/大家精神都很好/);
});
