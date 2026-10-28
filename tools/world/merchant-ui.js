'use strict';
(()=>{
    const api=window.MerchantTradeApi,$=id=>document.getElementById(id),key='mmw.merchant-camp.review.v1';
    let trade=null,error='',actor=api.CAMP_CHARACTERS[0].id;
    try{const saved=localStorage.getItem(key);trade=saved?api.restoreMerchantState(JSON.parse(saved)):api.createMerchantState(3500,{R01_HOME:true});}
    catch(e){error='营地走查记录读取失败，已停止交易以保留原记录。';}
    const errors={invalid_request:'请求无效，未扣款。',duplicate_request:'该笔购买已经处理，未重复扣款。',unknown_product:'没有这件商品。',locked:'请先回家报平安，再来挑东部装备。',sold_out:'这件货已经售罄，本趟不再补货。',insufficient_gold:'金币不足，请先挑其他商品。',inventory_full:'背包已满，请预留物品空间。'};
    function goods(){
        $('merchant-goods').hidden=false;$('merchant-products').replaceChildren();
        if(!trade){$('merchant-result').textContent=error;return;}
        $('merchant-wallet').textContent=`${trade.gold} G`;
        for(const product of api.MERCHANT_CATALOG){
            const card=document.createElement('div');card.style.cssText='padding:12px 0;border-bottom:1px solid #405546';
            const title=document.createElement('strong');title.textContent=`${product.name} · ${product.price} G · ${product.region==='r02'?'下一区域限量装备':'普通补给'} · 库存 ${trade.stock[product.id]}`;
            const description=document.createElement('p');description.textContent=product.description;
            const button=document.createElement('button');button.textContent=trade.stock[product.id]?'购买 '+product.name:'已售罄 · '+product.name;button.disabled=!trade.stock[product.id];
            button.onclick=()=>{
                const result=api.purchaseMerchant(trade,{requestId:crypto.randomUUID(),productId:product.id,quantity:1});
                if(!result.ok){$('merchant-result').textContent=errors[result.error];return;}
                try{localStorage.setItem(key,JSON.stringify(result.state));}
                catch(e){$('merchant-result').textContent='购买记录未能保存，未扣款，请稍后重试。';return;}
                trade=result.state;goods();$('merchant-result').textContent=`已支付 ${result.total} G，${product.name} 已放入走查背包。`;
            };
            card.append(title,description,button);$('merchant-products').append(card);
        }
        const counts=new Map();for(const item of trade.items)counts.set(item.templateId,(counts.get(item.templateId)||0)+1);
        $('merchant-inventory').textContent=counts.size?[...counts].map(([id,count])=>`${api.MERCHANT_CATALOG.find(p=>p.id===id).name} × ${count}`).join('；'):'暂无购买物品。';
    }
    function speak(topic='greeting'){
        const line=api.merchantDialogue(trade||api.createMerchantState(),actor,topic);$('merchant-line').textContent=`${api.CAMP_CHARACTERS.find(p=>p.id===actor).name}：${line.text}`;$('merchant-options').replaceChildren();
        for(const option of line.options){const button=document.createElement('button');button.textContent=option.label;button.onclick=()=>{if(option.id==='goods')goods();else if(option.id==='close')$('merchant-dialog').close();else speak(option.id);};$('merchant-options').append(button);}
    }
    for(const person of api.CAMP_CHARACTERS){const button=document.createElement('button');button.textContent=`${person.name} · ${person.role}`;button.onclick=()=>{actor=person.id;speak();};$('merchant-actors').append(button);}
    $('merchant-close').onclick=()=>$('merchant-dialog').close();
    $('merchant').onclick=()=>{if(state.auto||state.moving)return;const camp=state.manifest?.merchantCamp;if(camp){state.follow=false;state.camera={x:(camp.x+4)*32,y:(camp.y+3)*32};state.zoom=1;void sync();}speak();$('merchant-result').textContent=error;$('merchant-dialog').showModal();};
})();
