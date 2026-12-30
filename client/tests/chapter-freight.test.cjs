const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterItems, chapterShopRows, freightItems } = require('../.logic-build/content/definitions/ChapterItems');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { canDiscardItem } = require('../.logic-build/simulation/InventoryOwnership');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { equipmentBook } = loadPresentation('presentation/shared/FieldGuide.ts');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const bag=s=>s.ecs.entities.find(e=>e.components.inventory).components.inventory;
const send=(w,cmd)=>w.dispatch(w.snapshot().commandSequence+1,cmd);
function initial(items=[]) {
    const save=structuredClone(new GameWorld(maps).snapshot());
    save.flags.R01_HOME=true;
    bag(save).money=5000;
    bag(save).items=items.map((templateId,i)=>({templateId,instanceId:'trip.'+i}));
    return save;
}
function at(s,map,point){
    const state=structuredClone(s);
    state.map.mapId=map.id;
    const hero=state.ecs.entities.find(e=>e.components.driver).components;
    hero.driver.mode='walk';
    hero.position={mapId:map.id,x:point.x,y:point.y,facing:'north'};
    return GameWorld.restore(maps,state);
}
function take(s,code){
    const id='cache.freight.'+code;
    const map=Object.values(maps).find(m=>m.objects.some(o=>o.id===id));
    const site=map.objects.find(o=>o.id===id);
    const result=send(at(s,map,site),{type:'Interact',objectId:id});
    assert.ok(result.ok,result.error);
    return {s:result.snapshot,...result.events[0].data};
}
test('eight field clues lead to walkable exact tiles, four sellable finds and a key which cannot be discarded',()=>{
    const book=equipmentBook().flatMap(g=>g.rows);
    assert.equal(freightItems.length,8);
    let save=initial(['item.fc.b7','item.r01.salvage_probe']);
    const sold=new Map([['c6',100],['c5',200],['b8',300],['bf',500]]);
    for (const item of freightItems) {
        const code=item.slice(-2),id='cache.freight.'+code;
        const map=Object.values(maps).find(m=>m.objects.some(o=>o.id===id));
        const site=map.objects.find(o=>o.id===id);
        const source=book.find(r=>r.id===item).source;
        assert.ok(source.includes(map.title)&&source.includes('（'+site.x+'，'+site.y+'）'),source);
        const queue=[Object.values(map.spawns)[0]],visited=new Set();
        for(let i=0;i<queue.length;i++){
            const {x,y}=queue[i],key=y*map.width+x;
            if(visited.has(key))continue;
            visited.add(key);
            for(const [dx,dy] of [[0,1],[1,0],[0,-1],[-1,0]]){
                const p={x:x+dx,y:y+dy};
                if(passable(map,p,'walk')&&!portalAt(map,p))queue.push(p);
            }
        }
        assert.ok(visited.has(site.y*map.width+site.x),id);
        const w=at(save,map,site);
        const scan=send(w,{type:'Expedition',action:'scan'});
        assert.equal(scan.events[0].data.signalId,id);
        const result=take(w.snapshot(),code);
        assert.ok(result.opened,result.text);
        assert.equal(take(result.s,code).opened,false);
        save=result.s;
        assert.equal(bag(save).items.filter(i=>i.templateId===item).length,1);
        if(sold.has(code)){
            const shop=maps.r01_town_room_tools,objectId='facility.r01.tools';
            const counter=at(save,shop,shop.objects.find(o=>o.id===objectId));
            const trade=send(counter,{type:'Shop',objectId,offerId:'sell:'+item});
            assert.ok(trade.ok,trade.error);
            assert.equal(bag(trade.snapshot).money,bag(save).money+sold.get(code));
            save=trade.snapshot;
        }
    }
    assert.equal(bag(save).money,6100);
    assert.ok(bag(save).items.some(i=>i.templateId==='item.fc.b7'));
    assert.ok(!bag(save).items.some(i=>i.templateId==='item.fc.b6'));
    assert.equal(canDiscardItem('item.fc.b6'),false);
});
test('locked finds require the leader tool, retain a reusable wrench and can replace the last key in a full bag',()=>{
    for (const [code,key] of [['bf','b6'],['b8','b7']]){
        const template='item.fc.'+key;
        const locked=take(initial(),code);
        assert.equal(locked.opened,false);
        assert.ok(locked.text.includes(chapterItems[template].name));
        assert.ok(!locked.s.flags['cache.freight.'+code]);
        const full=initial([template,...Array(7).fill('item.heal')]);
        const result=take(full,code);
        assert.equal(result.opened,key==='b6',result.text);
        assert.equal(bag(result.s).items.length,8);
        if(key==='b7')assert.deepEqual(bag(result.s).items,bag(full).items);
        else assert.ok(!bag(result.s).items.some(i=>i.templateId===template));
    }
});
test('all new utility goods reach the listed town shop and survive a purchase and save',()=>{
    for(const code of ['9c','9f','b7','be','c0','da','d7']){
        const itemId='item.fc.'+code;
        const row=chapterShopRows.find(r=>r.itemId===itemId);
        const town={pine:'r01_pine',dune:'r01_dune',other:'r01_pine','rust-river':'r01_town'}[row.scope];
        const map=maps[town+'_room_'+row.shopId.split('.').pop()];
        const w=at(initial(),map,map.objects.find(o=>o.id===row.shopId));
        const buy=send(w,{type:'Shop',objectId:row.shopId,offerId:row.offerId});
        assert.ok(buy.ok,code+': '+buy.error);
        const saved=GameWorld.restore(maps,buy.snapshot).snapshot();
        assert.equal(bag(saved).money,5000-row.price);
        assert.equal(bag(saved).items[0].templateId,itemId);
    }
});

test('all buried supply sites recheck space and tool ownership before the player takes the find',()=>{
    const {pendingSupply}=loadPresentation('presentation/shared/FieldGuide.ts');
    const matches=Object.values(maps).flatMap(map=>map.objects.filter(o=>o.buried && o.fieldAction==='salvage').map(site=>({map,site})));
    assert.equal(matches.length,13);
    for(const {map,site} of matches){
        const start=initial([site.lockItemId || 'item.r01.salvage_probe',...Array(7).fill('item.heal')]);
        const w=at(start,map,site),cmd={type:'Interact',objectId:site.id};
        const first=send(w,cmd),event=first.events[0].data;
        if(site.lockItemId==='item.fc.b6'){
            assert.ok(event.opened);
            assert.ok(!event.waitingSupply);
            assert.equal(bag(first.snapshot).items.length,8);
            assert.equal(bag(first.snapshot).items.at(-1).templateId,'item.fc.bf');
            assert.match(event.text,/折在锁里。.*\n得到金棒。$/);
            assert.equal(pendingSupply(first.snapshot,site),undefined);
            continue;
        }
        assert.ok(first.ok && !event.opened && event.waitingSupply,site.id);
        assert.deepEqual(bag(first.snapshot),bag(start));
        if (site.lockItemId==='item.fc.b7') {
            const lost=structuredClone(first.snapshot);
            bag(lost).items.shift();
            assert.equal(pendingSupply(lost,site).locked,'扳手');
            const locked=send(GameWorld.restore(maps,lost),cmd);
            assert.ok(!locked.events[0].data.opened && !locked.events[0].data.waitingSupply);
            assert.deepEqual(bag(locked.snapshot),bag(lost));
        }
        const resumed=GameWorld.restore(maps,first.snapshot);
        const count=site.grantItems ? 1 : 2;
        const planned=pendingSupply(resumed.snapshot(),site);
        assert.equal(planned.blocked.missing,count,site.id);
        assert.equal(planned.name,site.grantItems ? chapterItems[site.grantItems[0]].name : '可回收废料 ×2');
        for(let i=1;i<=count;i++){
            assert.ok(send(resumed,{type:'Party',action:'discardItem',instanceId:'trip.'+i}).ok);
            const preview=pendingSupply(resumed.snapshot(),site);
            assert.equal(preview.blocked?.missing ?? 0,count-i);
        }
        const got=send(resumed,cmd);
        assert.ok(got.ok && got.events[0].data.opened);
        assert.ok(got.events[0].data.text.endsWith('\n得到'+planned.name+'。'));
        assert.deepEqual(bag(got.snapshot).items.slice(-count).map(i=>i.templateId),site.grantItems ?? ['item.scrap','item.scrap']);
        assert.ok(bag(got.snapshot).items.some(i=>i.instanceId==='trip.0'));
        assert.equal(pendingSupply(got.snapshot,site),undefined);
        const retry=send(GameWorld.restore(maps,got.snapshot),cmd);
        assert.deepEqual(bag(retry.snapshot),bag(got.snapshot));
    }
});
