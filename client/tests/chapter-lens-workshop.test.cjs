const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterItems, lensRecipes } = require('../.logic-build/content/definitions/ChapterItems');
const { chapterSideStories } = require('../.logic-build/simulation/systems/ChapterSideStories');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { canDiscardItem } = require('../.logic-build/simulation/InventoryOwnership');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { counterMenu, counterBack } = loadPresentation('presentation/shared/CounterMenu.ts');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');

const shop = maps.r01_dune_room_equipment;
const counter = shop.objects.find(o=>o.id==='facility.r01.equipment');
const parts = save=>save.ecs.entities.map(e=>e.components);
const bag = save=>parts(save)[2].inventory;
const send = (w,cmd)=>w.dispatch(w.snapshot().commandSequence+1,cmd);
const order = offerId=>({type:'Shop',objectId:counter.id,offerId});
const restore = save=>GameWorld.restore(maps,save);
function position(save,map,point) {
    const next = structuredClone(save);
    next.map.mapId = map.id;
    parts(next)[0].position = {mapId:map.id,x:point.x,y:point.y,facing:'north'};
    return next;
}
function setup(ids=[],money=60000) {
    const save = position(new GameWorld(maps).snapshot(),shop,counter);
    save.flags.R01_HOME = true;
    parts(save)[0].driver.mode = 'walk';
    bag(save).money = money;
    bag(save).items = ids.map((templateId,i)=>({instanceId:'part.'+i,templateId}));
    return save;
}
const ok = (w,cmd)=>{
    const response = send(w,cmd);
    assert.equal(response.ok,true,response.error);
    return response;
};
const reject = (w,cmd)=>{
    const before = w.snapshot(), response = send(w,cmd);
    assert.equal(response.ok,false);
    assert.deepEqual(w.snapshot(),before);
    return response.error;
};
const choice = (w,page,label)=>counterMenu(w.snapshot(),shop,counter,page).options.find(o=>o.label===label);

test('all four lens sites are reachable on foot, detect from a nearby square and collect only once',()=>{
    let save = setup(['item.r01.salvage_probe']);
    for (const [mapId,x,y,id] of [
        ['r03_windlock',16,6,'item.fc.bd'],['r04_oilworks',4,9,'item.fc.b9'],
        ['r05_spillway',22,15,'item.fc.bb'],['r06_freight',9,8,'item.fc.bc'],
    ]) {
        const map = maps[mapId], site = map.objects.find(o=>o.buried && o.x===x && o.y===y);
        assert.deepEqual(site.grantItems,[id]);
        const queue = Object.values(map.spawns).slice(0,1), visited = new Set();
        for (let i=0;i<queue.length;i++) {
            const p=queue[i], key=p.y*map.width+p.x;
            if (visited.has(key)) continue;
            visited.add(key);
            for (const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
                const q={x:p.x+dx,y:p.y+dy};
                if (passable(map,q,'walk') && !portalAt(map,q)) queue.push(q);
            }
        }
        assert.ok(visited.has(y*map.width+x),site.id);
        const near=queue.find(p=>Math.abs(p.x-x)+Math.abs(p.y-y)===1);
        const world=restore(position(save,map,near)), take={type:'Interact',objectId:site.id};
        assert.equal(ok(world,{type:'Expedition',action:'scan'}).events[0].data.signalId,site.id);
        reject(world,take);
        const exact=restore(position(world.snapshot(),map,site));
        assert.equal(ok(exact,take).events[0].data.opened,true);
        const reopened=restore(exact.snapshot());
        send(reopened,take);
        save=reopened.snapshot();
        assert.equal(bag(save).items.filter(i=>i.templateId===id).length,1);
        assert.equal(canDiscardItem(id),false);
        assert.ok(chapterSideStories(save).some(s=>s.title==='沙里的镜片' && !s.complete));
    }
    const w=restore(position(save,shop,counter));
    assert.equal(choice(w,'root','镜片工房').action.page,'optics');
    const trade = choice(w,'optics','戒指换宝石镜').action.page;
    ok(w,choice(w,trade,'确认换取').action.command);
    assert.ok(w.snapshot().flags.OPTICS_GEM);
    reject(w,order('optics.exchange'));
    const build=choice(w,'optics-build','激光炮500').action.page;
    assert.equal(counterBack(build),'optics-build');
    ok(w,choice(w,build,'确认组装').action.command);
    assert.equal(bag(w.snapshot()).money,20000);
    assert.ok(chapterSideStories(w.snapshot()).find(s=>s.title==='沙里的镜片').complete);
    const gun=bag(w.snapshot()).items.find(i=>i.templateId==='item.fc.28');
    ok(w,{type:'Equipment',action:'equip',instanceId:gun.instanceId});
    assert.equal(parts(w.snapshot())[0].actor.weapon,'item.fc.28');
    reject(w,order('optics.strip.item.fc.28'));
    ok(w,{type:'Equipment',action:'unequip',slot:'weapon'});
    ok(w,order('optics.strip.item.fc.28'));
    assert.equal(bag(w.snapshot()).money,20000);
    assert.deepEqual(bag(w.snapshot()).items.map(i=>i.templateId).sort(),
        ['item.fc.b9','item.fc.ba','item.fc.bb','item.fc.bc','item.r01.salvage_probe']);
});

test('all six optical builds reverse into exactly the original pair and reject stale, forged or unpayable orders',()=>{
    assert.equal(lensRecipes.length,6);
    for (const {left,right,weapon,price} of lensRecipes) {
        const cmd=order('optics.build.'+weapon);
        const poor=restore(setup([left,right],price-1));
        assert.match(reject(poor,cmd),/金钱/);
        const save=setup([left,right],price);
        const w=restore(save);
        reject(w,{...cmd,equipNow:true});
        reject(w,{...cmd,quantity:1});
        reject(w,{...cmd,offerId:'optics.build.unknown'});
        const elsewhere=maps.r01_town_room_equipment;
        reject(restore(position(save,elsewhere,elsewhere.objects.find(o=>o.id===counter.id))),cmd);
        ok(w,cmd);
        assert.equal(bag(w.snapshot()).money,0);
        assert.deepEqual(bag(w.snapshot()).items.map(i=>i.templateId),[weapon]);
        assert.ok(chapterItems[weapon].attack);
        assert.equal(canDiscardItem(weapon),false);
        reject(w,cmd);
        const reopened=restore(w.snapshot());
        const strip=choice(reopened,'optics-strip','拆回'+chapterItems[weapon].name).action.page;
        ok(reopened,choice(reopened,strip,'确认拆回').action.command);
        assert.deepEqual(bag(reopened.snapshot()).items.map(i=>i.templateId),[left,right]);
    }
});

test('full bags leave the buried ring in place and block oversized outputs without losing gold or ingredients',()=>{
    const map=maps.r03_windlock, site=map.objects.find(o=>o.id==='cache.optics.ring');
    const full=restore(position(setup(Array(8).fill('item.scrap')),map,site));
    const take={type:'Interact',objectId:site.id};
    const before=bag(full.snapshot());
    const waiting=ok(full,take).events[0].data;
    assert.match(waiting.text,/人物道具还得腾出1格/);
    assert.equal(waiting.waitingSupply,true);
    assert.equal(waiting.opened,false);
    assert.deepEqual(bag(full.snapshot()),before);
    assert.equal(full.snapshot().flags[site.id],undefined);
    ok(full,{type:'Party',action:'discardItem',instanceId:'part.0'});
    const found=ok(full,take).events[0].data;
    assert.equal(found.opened,true);
    assert.match(found.text,/得到戒指。$/);
    const w=restore(position(full.snapshot(),shop,counter));
    ok(w,order('optics.exchange'));
    assert.equal(bag(w.snapshot()).items.length,8);
    const {left,right,weapon}=lensRecipes[0];
    reject(restore(setup([left,right,...Array(8).fill('item.r01.carbine')])),order('optics.build.'+weapon));
    reject(restore(setup([weapon,...Array(7).fill('item.scrap')])),order('optics.strip.'+weapon));
});

test('one 40000G bounty and four different lenses can equip two companions without duplicating a part',()=>{
    const pine=maps.r01_pine_room_vehicle;
    const mechanic=pine.objects.find(o=>o.recruitment==='mechanic');
    const id='actor.companion.mechanic';
    const crew=state=>parts(state).find(c=>c.identity?.persistentId===id);
    const save=position(setup(['item.fc.b9','item.fc.ba','item.fc.bb','item.fc.bc'],40000),pine,mechanic);
    save.flags.TIDEWORKS_PUMP_CLEAR=true;
    const recruit=restore(save);
    ok(recruit,{type:'Party',action:'recruit',objectId:mechanic.id});
    const atStore=position(recruit.snapshot(),shop,counter);
    crew(atStore).position={...parts(atStore)[0].position};
    const w=restore(atStore);
    ok(w,order('optics.build.item.fc.25'));
    ok(w,order('optics.build.item.fc.27'));
    const gear=bag(w.snapshot()).items;
    assert.equal(bag(w.snapshot()).money,0);
    assert.deepEqual(gear.map(i=>i.templateId).sort(),['item.fc.25','item.fc.27']);
    const solo=gear.find(i=>i.templateId==='item.fc.25').instanceId;
    const group=gear.find(i=>i.templateId==='item.fc.27').instanceId;
    ok(w,{type:'Equipment',action:'equip',instanceId:solo});
    ok(w,{type:'Party',action:'moveItem',instanceId:group,ownerId:id});
    reject(w,order('optics.strip.item.fc.27'));
    ok(w,{type:'Party',action:'loadout',memberId:id,gear:{type:'Equip',action:'equip',instanceId:group}});
    const loaded=restore(w.snapshot()).snapshot();
    assert.equal(parts(loaded)[0].actor.weapon,'item.fc.25');
    assert.equal(crew(loaded).actor.weapon,'item.fc.27');
    assert.ok(!bag(loaded).items.some(i=>i.templateId.startsWith('item.fc.')));
});
