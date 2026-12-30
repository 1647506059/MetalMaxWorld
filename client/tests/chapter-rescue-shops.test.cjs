const test=require('node:test');
const assert=require('node:assert/strict');
const { chapterActions } = require('../.logic-build/simulation/ChapterServices');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { equipmentBook } = loadPresentation('presentation/shared/FieldGuide.ts');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO, INVENTORY } = require('../.logic-build/simulation/contracts/Contracts');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const mechanic='actor.companion.mechanic';
const byId=(s,id)=>s.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
const send=(w,command)=>w.dispatch(w.snapshot().commandSequence+1,command);
function place(s,mapId,x,y,facing='north'){
    s.map.mapId=mapId;
    for(const e of s.ecs.entities) {
        const c=e.components;
        if(c.identity?.persistentId===HERO||c.partyMember) c.position={mapId,x,y,facing};
    }
    return s;
}
function start(){
    const s=structuredClone(new GameWorld(maps).snapshot());
    Object.assign(s.flags,{R01_HOME:true,R01_FIRST_TANK:true,R01_SURFACE:true,TIDEWORKS_PUMP_CLEAR:true});
    byId(s,HERO).driver.mode='walk';
    const bag=byId(s,INVENTORY).inventory;
    bag.money=2200;bag.items=[];
    const world=GameWorld.restore(maps,place(s,'r01_pine_room_vehicle',6,3));
    const result=send(world,{type:'Party',action:'recruit',objectId:'npc.r02.mechanic.wen_lan'});
    if(!result.ok)throw Error(result.error);
    return structuredClone(result.snapshot);
}
const objectId='facility.r01.tools';
const buy=(recipientId,item='item.fc.b1')=>({type:'Shop',objectId,offerId:'buy:'+item,recipientId});
function offer(world){
    const s=world.snapshot(),m=maps[s.map.mapId],o=m.objects.find(o=>o.id===objectId);
    return chapterActions(s,m,objectId,o).find(a=>a.command.offerId===buy().offerId);
}
function rejected(w,cmd,pattern) {
    const before=w.snapshot(),r=send(w,cmd);
    assert.equal(r.ok,false);assert.match(r.error,pattern);
    assert.deepEqual(w.snapshot(),before);
}
test('revival pill stock belongs to each town, survives reload and cannot be bypassed by changing recipient',()=>{
    const book=equipmentBook().flatMap(s=>s.rows);
    assert.match(book.find(r=>r.id==='item.fc.b1').source,/松原 540G（限1件）.*鸣沙 540G（限2件）/);
    const s=place(start(),'r01_pine_room_tools',3,4);
    byId(s,INVENTORY).inventory.money=539;
    const poor=GameWorld.restore(maps,s);
    rejected(poor,buy(HERO),/不足/);
    assert.match(offer(poor).detail,/余1件/);
    byId(s,INVENTORY).inventory.money=2200;
    const full=structuredClone(s);
    byId(full,INVENTORY).inventory.items=Array.from({length:8},(_,i)=>({instanceId:'medicine.'+i,templateId:'item.heal'}));
    const crowded=GameWorld.restore(maps,full);
    rejected(crowded,buy(HERO),/人物道具库存已满（8\/8），请先腾出一格/);
    assert.match(offer(crowded).detail,/余1件/);
    assert.ok(send(crowded,buy(mechanic)).ok);
    const pine=GameWorld.restore(maps,s);
    assert.ok(send(pine,buy(mechanic)).ok);
    const reload=GameWorld.restore(maps,pine.snapshot());
    assert.equal(offer(reload).enabled,false);
    assert.match(offer(reload).detail,/余0件.*售罄/);
    rejected(reload,buy(HERO),/本店已经售罄/);
    const dune=GameWorld.restore(maps,place(structuredClone(reload.snapshot()),'r01_dune_room_tools',3,5));
    assert.match(offer(dune).detail,/余2件/);
    assert.ok(send(dune,buy(HERO)).ok);
    assert.match(offer(dune).detail,/余1件/);
    assert.ok(send(dune,buy(mechanic)).ok);
    rejected(dune,buy(HERO),/本店已经售罄/);
    assert.ok(send(dune,buy(HERO,'item.fc.b5')).ok);
    const bag=byId(dune.snapshot(),INVENTORY).inventory;
    assert.equal(bag.money,2200-3*540-30);
    assert.deepEqual(bag.campPurchases,{pineRevive:1,duneRevive:2});
    assert.equal(bag.items.filter(i=>i.ownerId===mechanic&&i.templateId==='item.fc.b1').length,2);
    const rust=GameWorld.restore(maps,place(structuredClone(dune.snapshot()),'r01_town_room_tools',4,5));
    assert.equal(offer(rust),undefined);
    rejected(rust,buy(HERO),/没有这项服务/);
});
