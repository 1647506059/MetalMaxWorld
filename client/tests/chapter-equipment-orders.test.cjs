const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { createHunterStart } = require('../.logic-build/simulation/HunterStart');
const { chapterActions, claimedBountyCount } = require('../.logic-build/simulation/ChapterServices');
const { vehicleLoad } = require('../.logic-build/simulation/systems/VehicleSystem');
const { HERO, TANK, INVENTORY } = require('../.logic-build/simulation/contracts/Contracts');
const { chapterItems, chapterShopRows } = require('../.logic-build/content/definitions/ChapterItems');
const { chapterNpcsData } = require('../.logic-build/content/registries/chapter-npcs.generated');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { counterMenu, counterBack } = loadPresentation('presentation/shared/CounterMenu.ts');
const orders = chapterShopRows.filter(r=>r.ordersAfter!==undefined);
const targets = [chapterNpcsData.bounty,...chapterNpcsData.fieldBounties];
const towns = {'rust-river':'r01_town',pine:'r01_pine',dune:'r01_dune'};
const fighter = 'actor.companion.fighter';
const byId = (s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const bag = s=>byId(s,INVENTORY).inventory;
const car = s=>byId(s,TANK).vehicle;
const send = (w,cmd)=>w.dispatch(w.snapshot().commandSequence+1,cmd);
function commit(w,cmd){
    const r=send(w,cmd);
    assert.ok(r.ok,JSON.stringify(cmd)+' '+r.error);
    return r.snapshot;
}
function blocked(w,cmd,error) {
    const before=w.snapshot(),r=send(w,cmd);
    assert.equal(r.ok,false);
    assert.match(r.error,error);
    assert.deepEqual(w.snapshot(),before);
}
function moveCounter(s,map,object){
    s.map.mapId=map.id;
    for(const {components:c} of s.ecs.entities) if(c.actor)
        c.position={mapId:map.id,x:object.x,y:object.y,facing:'north'};
    byId(s,TANK).position={mapId:map.parentTownId,...maps[map.parentTownId].spawns.garage};
    return GameWorld.restore(maps,s);
}
function fixture(order,{count=17,keeper=true,stock=false,crew=false}={}) {
    let s=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    Object.assign(s.flags,{R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,R01_SURFACE:true,WINDLOCK_KEEPER_CLEAR:keeper});
    s.rewards=Object.fromEntries(targets.slice(0,count).map(t=>[t.id,'claimed']));
    bag(s).money=600000;
    if(!stock) {
        const v=car(s);
        v.mountSlots.push('special');
        v.engine=order.itemId==='item.fc.90'?'part.first_engine':'item.fc.90';
        v.maxSp=vehicleLoad(v).armorLimit;
    }
    if(crew) {
        s.flags.TIDEWORKS_PUMP_CLEAR=true;
        for(const map of [maps.r01_pine_room_vehicle,maps.r01_dune_room_inn]){
            const o=map.objects.find(o=>o.recruitment);
            const w=moveCounter(s,map,o);
            s=structuredClone(commit(w,{type:'Party',action:'recruit',objectId:o.id}));
        }
    }
    const town=towns[order.scope],personal=order.shopId==='facility.r01.equipment';
    const map=maps[town+'_room_'+(personal?'equipment':'vehicle')];
    const object=map.objects.find(o=>o.id===order.shopId);
    const w=moveCounter(s,map,object);
    const menu=page=>counterMenu(w.snapshot(),map,object,page,maps[town]);
    return {w,map,object,menu};
}
const buy=row=>({type:'Shop',objectId:row.shopId,offerId:row.offerId});
const orderFor=id=>orders.find(row=>row.itemId===id);

test('all 82 special orders fit an eligible owner, survive saving and resell at a local counter',()=>{
    assert.equal(orders.length,82);
    assert.equal(new Set(orders.map(o=>o.itemId)).size,82);
    for(const row of orders) {
        const item=chapterItems[row.itemId], personal=item.kind==='personalEquipment';
        const restricted=personal&&!item.roles.includes('驾驶员');
        const {w,map,object,menu}=fixture(row,{crew:restricted});
        const ordinary=menu('buy').options;
        assert.ok(!ordinary.some(o=>o.action.page?.offerId===row.offerId));
        const sheet=menu('orders').options.find(o=>o.action.page.orderSlot===item.slot).action.page;
        const list=restricted ? menu(sheet).options.find(o=>o.action.page.recipientId===fighter).action.page : sheet;
        const confirm=menu(list).options.find(o=>o.action.page.offerId===row.offerId);
        assert.ok(confirm.enabled,item.name);
        const page=confirm.action.page;
        assert.deepEqual(counterBack(page),list);
        assert.equal(counterBack(sheet),'orders');
        if(restricted) {
            assert.deepEqual(counterBack(list),sheet);
            blocked(w,{...buy(row),equipNow:true},/仅限格斗家/);
        }
        const options=menu(page).options;
        const fit=options.find(o=>o.action.command?.equipNow);
        assert.ok(fit.enabled,item.name+': '+fit.detail);
        const before=w.snapshot();
        const equipped=commit(w,fit.action.command);
        const restored=GameWorld.restore(maps,equipped).snapshot();
        assert.equal(bag(restored).money,bag(before).money-row.price);
        const target=personal?byId(restored,restricted?fighter:HERO).actor:car(restored);
        assert.equal(target[item.slot],item.id);
        if(item.slot==='mainGun'){
            assert.equal(target.ammo,item.ammoCapacity);
            assert.equal(bag(restored).items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,car(before).ammo);
        }
        const spare=GameWorld.restore(maps,before);
        const bought=commit(spare,buy(row));
        const sell=chapterActions(bought,map,object.id,object).find(o=>o.shopGroup==='sell'&&o.label.startsWith(item.name+' '));
        assert.ok(sell?.enabled,item.name+' must have an exit from inventory');
        const sold=commit(spare,sell.command);
        assert.equal(bag(sold).money,bag(before).money-row.price+Math.floor(row.price/2));
        assert.ok(!bag(sold).items.some(i=>i.templateId===item.id));
    }
});

test('only paid registered contracts open their town shelf and the keeper condition also applies to direct purchase',()=>{
    const row=orderFor('item.fc.54'),cmd=buy(row);
    const {w,menu}=fixture(row,{count:12});
    const pending=structuredClone(w.snapshot());
    pending.rewards[targets[12].id]='pending';
    pending.rewards['obsolete.bounty']='claimed';
    assert.equal(claimedBountyCount(pending.rewards),12);
    const unpaid=GameWorld.restore(maps,pending);
    blocked(unpaid,cmd,/再领 1 单/);
    blocked(unpaid,{...cmd,equipNow:true},/再领 1 单/);
    const option=menu({group:'buy',orderSlot:'mainGun'}).options.find(o=>o.action.page.offerId===row.offerId);
    assert.equal(option.enabled,false);assert.match(option.detail,/再领 1 单/);
    blocked(fixture(row,{count:13,keeper:false}).w,cmd,/击败风阀守门机/);
    blocked(fixture(orderFor('item.fc.49')).w,cmd,/没有这项服务/);
    const light=fixture(row,{count:13,stock:true}).w;
    blocked(light,{...cmd,equipNow:true},/超载/);
    commit(light,{...buy(orderFor('item.fc.90')),equipNow:true});
    assert.equal(car(commit(light,{...cmd,equipNow:true})).ammo,62);
});
