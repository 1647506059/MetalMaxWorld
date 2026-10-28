const test=require('node:test');
const assert=require('node:assert/strict');
const {MERCHANT_CATALOG,createMerchantState,restoreMerchantState,purchaseMerchant,merchantDialogue,CAMP_CHARACTERS}=require('../.logic-build/simulation/MerchantTrade');
const buy=(state,id='item.r02.short_rifle',requestId='request.1',quantity=1)=>purchaseMerchant(state,{requestId,productId:id,quantity});
test('R02 stock is limited to three early equipment pieces and opens after going home',()=>{
    const early=MERCHANT_CATALOG.filter(p=>p.region==='r02');assert.equal(early.length,3);assert.ok(early.every(p=>p.stock===1&&p.unlockFlag==='R01_HOME'));
    const before=createMerchantState(3500);assert.equal(buy(before).error,'locked');assert.equal(before.gold,3500);
    const initial=createMerchantState(3500,{R01_HOME:true}),result=buy(initial);assert.equal(result.ok,true);assert.equal(result.state.gold,2600);assert.equal(result.state.stock['item.r02.short_rifle'],0);assert.equal(result.state.items[0].templateId,'item.r02.short_rifle');assert.equal(initial.items.length,0);
    assert.equal(buy(result.state,'item.r02.short_rifle','request.2').error,'sold_out');
});
test('trade failures leave money, inventory and stock intact; duplicate requests cannot charge twice',()=>{
    const poor=createMerchantState(0,{R01_HOME:true}),snapshot=JSON.stringify(poor);assert.equal(buy(poor).error,'insufficient_gold');assert.equal(JSON.stringify(poor),snapshot);
    const full=buy(createMerchantState(5000,{R01_HOME:true},1)).state;assert.equal(buy(full,'item.r02.dust_coat','request.2').error,'inventory_full');assert.equal(buy(full).error,'duplicate_request');
    assert.equal(buy(poor,'unknown').error,'unknown_product');assert.equal(buy(poor,'item.r01.emergency_pack','bad id').error,'invalid_request');assert.equal(buy(poor,'item.r01.emergency_pack','ok',-1).error,'invalid_request');
});
test('saved stock survives reopening; corrupt quantities, gold and receipts are rejected',()=>{
    const bought=buy(createMerchantState(3500,{R01_HOME:true})).state;const restored=restoreMerchantState(JSON.parse(JSON.stringify(bought)));assert.deepEqual(restored,bought);assert.equal(buy(restored,'item.r02.short_rifle','new.request').error,'sold_out');
    for(const mutate of [s=>s.gold=-1,s=>s.stock['item.r02.short_rifle']=1,s=>s.receipts[0].total=1,s=>s.items.push(s.items[0]),s=>s.stock.unlisted=2]){const bad=JSON.parse(JSON.stringify(bought));mutate(bad);assert.throws(()=>restoreMerchantState(bad));}
});
test('all three camp characters have repeatable dialogue without awarding money or quest progress',()=>{
    const state=createMerchantState();for(const actor of CAMP_CHARACTERS){const line=merchantDialogue(state,actor.id);assert.ok(line.text&&line.options.length);assert.deepEqual(merchantDialogue(state,actor.id),line);}assert.equal(state.gold,0);assert.deepEqual(state.flags,{});
});
