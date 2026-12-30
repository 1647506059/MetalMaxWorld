const assert = require('node:assert/strict');
const test = require('node:test');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { chapterItems } = require('../.logic-build/content/definitions/ChapterItems');
const { vehicleLoad } = require('../.logic-build/simulation/systems/VehicleSystem');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { equipmentBook, fieldSupplyRows } = loadPresentation('presentation/shared/FieldGuide.ts');
const parts = save => save.ecs.entities.map(e=>e.components);
const send = (world,command) => world.dispatch(world.snapshot().commandSequence+1,command);
function nearCar(items) {
    const save = structuredClone(new GameWorld(maps).snapshot());
    const [hero,tank,bag] = parts(save);
    Object.assign(save.flags,{R01_HOME:true,R01_FIRST_TANK:true,R01_SURFACE:true});
    save.map.mapId = 'r01_world';
    hero.position = {mapId:save.map.mapId,x:70,y:53,facing:'south'};
    hero.driver.mode = 'walk';
    tank.position = {...hero.position};
    bag.inventory.items = items;
    return save;
}

test('the nine book sections cover the source once, with the early gun progression and town price',()=>{
    const sections = equipmentBook();
    assert.deepEqual(sections.map(s=>s.rows.length),[30,34,49,20,16,16,24,4,19]);
    const entries = sections.flatMap(s=>s.rows);
    assert.equal(new Set(entries.map(r=>chapterItems[r.id].sourceId)).size,212);
    const guns = sections.find(s=>s.name==='战车主炮').rows;
    assert.deepEqual(guns.slice(0,4).map(r=>{
        const {name,attack,ammoCapacity,kg} = chapterItems[r.id];
        return [name,attack,ammoCapacity,kg];
    }),[['45炮',80,32,1200],['55炮',120,32,1600],['75炮',160,32,1800],['80炮',200,62,4000]]);
    assert.equal(guns[1].source,'三镇 220G');
    assert.deepEqual(sections.map(s=>s.rows.filter(r=>r.available).length),[30,34,49,20,16,16,24,4,19]);
    const entry = id=>entries.find(r=>r.id===id);
    for (const id of ['item.first_main_gun','part.first_engine','part.first_control'])
        assert.match(entry(id).source,/初始战车「归途」预装/);
    for (const id of ['item.fc.99','item.fc.9a','item.fc.9b']) assert.match(entry(id).source,/白垒/);
    assert.match(entry('item.fc.9e').source,/炭林 180G/);
    assert.match(entry('item.fc.a0').source,/炭林南口.*消防员/);
    assert.match(entry('item.fc.9d').source,/研究所.*手册/);
    assert.match(entry('item.fc.d9').source,/岑灰/);
    assert.match(entry('item.fc.c1').source,/修理铺.*蓝布包/);
    assert.match(entry('item.fc.c2').source,/修理铺.*灰布包/);
    assert.match(entry('item.fc.dc').source,/松原旅馆/);
    assert.match(entry('item.fc.dd').source,/鸣沙旅馆/);
    assert.match(entry('item.fc.dd').detail,/100 kg.*洗车/);
    assert.match(entry('item.fc.d3').source,/砾关 4800G/);
    assert.match(entry('item.fc.d3').detail,/冰、火、毒气伤害降低25%/);
    assert.match(entry('item.fc.d4').source,/塔集 2800G/);
    assert.match(entry('item.fc.d4').detail,/寒冰伤害降低45%/);
    assert.match(entry('item.fc.d6').source,/白垒 1800G/);
    assert.match(entry('item.fc.d6').detail,/毒气伤害降低45%/);
    assert.match(entry('item.fc.d5').source,/炭林 3200G/);
    assert.match(entry('item.fc.d5').detail,/本车喷火伤害降低45%/);
    assert.match(entry('item.fc.4c').source,/炭林 54000G/);
    assert.match(entry('item.fc.89').source,/炭林 55800G/);
    assert.match(entry('item.fc.3d').source,/炭林 31800G/);
    assert.match(entry('item.fc.d8').source,/桥腹.*机房/);
    assert.match(entry('item.fc.d8').detail,/本车电击伤害降低四成/);
    assert.match(entry('item.fc.b9').source,/废油分离场.*风井 2600G.*旧站台/);
    assert.match(entry('item.fc.bc').source,/断桥货场.*风井 1800G.*旧站台/);
    assert.match(entry('item.fc.48').source,/桥腹 32800G/);
    assert.match(entry('item.fc.49').source,/风井 37500G/);
    assert.match(entry('item.fc.45').source,/锚湾 16500G/);
    assert.match(entry('item.fc.7f').source,/白垒 15200G/);
    assert.match(entry('item.machine_gun').source,/白栈.*暮铜.*工坊备车/);
    assert.match(entry('item.r01.20mm').source,/H-07/);
    assert.ok(entries.every(r=>r.available && r.source && !r.source.startsWith('仅供查阅')));
    assert.match(entry('item.fc.b1').detail,/恢复 50% HP/);
    const {enemySalvage}=require('../.logic-build/content/definitions/ChapterProgress').chapterProgress;
    const {enemies}=require('../.logic-build/content/definitions/BattleDefinition');
    for(const [enemyId,itemId] of Object.entries(enemySalvage)){
        const [ground,stores]=entry(itemId).source.split('\n');
        assert.ok(ground.endsWith('的'+enemies[enemyId].name+'有机会取得'));
        assert.match(stores,/\d+G/);
    }
    assert.match(entry('item.fc.a6').source,/锈河南坡的烟囱花.*\n松原、鸣沙 42G/);
    assert.match(entry('item.r01.repair_kit').source,/断桥货场西区的吸铁吊机.*\n三镇 100G/);
    assert.match(entry('item.fc.cc').detail,/64 个有效步/);
    assert.match(entry('item.fc.54').source,/鸣沙.*订货.*13 单.*185000G.*风阀守门机/);
    assert.match(entry('item.fc.29').source,/锈河.*订货 12G/);
});

test('a fully loaded 80 cannon swaps straight to an empty 55 and back after a save',()=>{
    const save = nearCar([{instanceId:'spare.empty',templateId:'item.r01.long_cannon',mainAmmo:0}]);
    const v = parts(save)[1].vehicle;
    Object.assign(v,{engine:'part.dune.turbo',mainGun:'item.dune.heavy_cannon',ammo:62});
    v.maxSp = vehicleLoad(v).armorLimit;
    const equip = instanceId=>({type:'Equipment',action:'equip',instanceId});
    const world = GameWorld.restore(maps,save);
    assert.ok(send(world,equip('spare.empty')).ok);
    const [,tank,bag] = parts(world.snapshot());
    assert.equal(tank.vehicle.ammo,0);
    const eighty = bag.inventory.items.find(i=>i.templateId==='item.dune.heavy_cannon');
    assert.equal(eighty.mainAmmo,62);
    const restored = GameWorld.restore(maps,world.snapshot());
    assert.ok(send(restored,equip(eighty.instanceId)).ok);
    const [,after,stock] = parts(restored.snapshot());
    assert.equal(after.vehicle.ammo,62);
    assert.equal(stock.inventory.items.find(i=>i.templateId==='item.r01.long_cannon').mainAmmo,0);
});

test('the hunter cannot equip the mechanic-only boomerang and the vehicle medicine kit heals without being consumed',()=>{
    const save = nearCar([{instanceId:'boomerang',templateId:'item.fc.2e'},
        {instanceId:'kit',templateId:'item.fc.d1',ownerId:'vehicle.first'}]);
    parts(save)[0].actor.hp = 10;
    const world = GameWorld.restore(maps,save);
    const before = world.snapshot();
    const reject = send(world,{type:'Equipment',action:'equip',instanceId:'boomerang'});
    assert.match(reject.error,/机械师/);
    assert.deepEqual(world.snapshot(),before);
    const targetId = 'actor.protagonist';
    const kit = fieldSupplyRows(before,maps.r01_world).find(r=>r.instanceId==='kit');
    assert.ok(kit.targets.find(t=>t.id===targetId).enabled);
    assert.ok(send(world,{type:'Party',action:'useItem',instanceId:'kit',targetId}).ok);
    const [hero,,bag] = parts(world.snapshot());
    assert.equal(hero.actor.hp,hero.actor.maxHp);
    assert.deepEqual(bag.inventory.items,parts(before)[2].inventory.items);
});

test('buried vehicles two squares diagonally away are within the 7 by 7 detector but outside the 3 by 3 probe',()=>{
    const save = nearCar([{instanceId:'small',templateId:'item.fc.b3'},
        {instanceId:'large',templateId:'item.r01.salvage_probe'}]);
    const world = GameWorld.restore(maps,save);
    const scan = toolId=>send(world,{type:'Expedition',action:'scan',toolId}).events[0].data;
    assert.equal(scan('item.fc.b3').signalId,undefined);
    assert.equal(scan('item.r01.salvage_probe').signalId,'salvage.r01.sandlark');
    assert.deepEqual(parts(world.snapshot())[2].inventory.items,parts(save)[2].inventory.items);
});
