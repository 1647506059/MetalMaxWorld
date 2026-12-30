const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');

const shop = 'facility.r01.vehicle';
const armory = 'facility.r01.vehicle-equipment';
const outfitter = 'facility.r01.equipment';
const clusterBlaster = 'item.r01.cluster_blaster';
const targetObject = 'visible.shell-test';
const fragment = 'shell.fragment';
const disruptor = 'shell.disruptor';
const drowse = 'shell.drowse';
const bore = 'shell.bore';
const byKind = (snapshot, kind) => snapshot.ecs.entities.find(entry => entry.components[kind]).components[kind];

function fixture({ table = 'encounter.r01.forest', formation = 12000, vehicle = {}, actor = {}, items = [], equippedIds, money = 100, mode = 'drive', home = true } = {}) {
    const maps = { r01_world: {
        id: 'r01_world', sceneKey: 'World_R01', title: '特种炮弹测试场', width: 8, height: 8, tileSize: 32,
        contentVersion: 'shell-test', walk: Array(64).fill(1), drive: Array(64).fill(1), vehicleFootprint: 2,
        spawns: { from_factory: { x: 1, y: 1, facing: 'east' }, garage: { x: 5, y: 5, facing: 'east' } },
        portals: [], safeZones: [], encounterZones: [],
        encounterRules: { minSteps: 2, chance: 0, graceSteps: 6 },
        objects: [
            { id: shop, kind: 'facility', x: 1, y: 1, width: 1, height: 1, label: '补给处' },
            { id: armory, kind: 'facility', x: 1, y: 2, width: 1, height: 1, label: '车载装备' },
            { id: outfitter, kind: 'facility', x: 1, y: 1, width: 1, height: 1, label: '人物装备' },
            { id: targetObject, kind: 'visible-enemy', x: 2, y: 1, width: 1, height: 1, label: '试射目标', encounterTableId: table },
        ],
    } };
    const save = JSON.parse(JSON.stringify(new GameWorld(maps, 1).snapshot()));
    if (home) save.flags.R01_HOME = true;
    Object.assign(byKind(save, 'vehicle'), vehicle);
    Object.assign(byKind(save, 'actor'), actor);
    byKind(save, 'driver').mode = mode;
    byKind(save, 'inventory').money = money;
    if (equippedIds) byKind(save, 'inventory').equippedIds = equippedIds;
    for (const templateId of items) {
        const bag = byKind(save, 'inventory');
        bag.items.push({ templateId, instanceId: templateId + '.' + bag.items.length });
    }
    save.random.encounter = formation;
    save.random.battle = 2000;
    const world = GameWorld.restore(maps, save);
    const send = command => world.dispatch(world.snapshot().commandSequence + 1, command);
    return { world, maps, send,
        buy: offerId => send({ type: 'Shop', objectId: shop, offerId }),
        start: () => send({ type: 'Interact', objectId: targetObject }),
        turn: action => send({ type: 'BattleAction', battleId: world.snapshot().battle.id, action }),
        units: () => world.snapshot().ecs.entities.map(entry => entry.components.battleUnit).filter(unit => unit?.side === 'enemy'),
    };
}

test('the next command remembers the exact special shell only while that shell is loaded',()=>{
    // The target must survive two boosted rounds to exercise both cursor states.
    const f=fixture({table:'encounter.r01.bounty',vehicle:{ammo:4,loadedShells:{[disruptor]:2,[fragment]:1}}});
    f.start();
    const menu=new BattleMenu();
    let s=f.world.snapshot();menu.observe(s);
    const cursor=()=>menu.view(s,true).entries[menu.initialCursor(s)].id;
    for(const left of [1,0]){
        menu.choose('ammo',s,true);
        if(left===1)assert.equal(cursor(),fragment);
        else assert.equal(cursor(),disruptor);
        menu.choose(disruptor,s,true);
        const shot=menu.choose(menu.targetForEntry(cursor(),s),s,true);
        const turn=f.turn(shot);assert.ok(turn.ok,turn.error);
        s=turn.snapshot;menu.observe(s,turn.events);
        assert.equal(s.battle.phase,'command');
        assert.equal(byKind(s,'vehicle').loadedShells[disruptor]??0,left);
        assert.equal(cursor(),left?'ammo':'main');
    }
    assert.equal(byKind(s,'vehicle').ammo,4);
    assert.equal(byKind(s,'vehicle').loadedShells[fragment],1);
});

test('the workshop fills a shared special magazine without spending bag slots or changing ordinary and S-E ammunition', () => {
    const { world, maps, buy } = fixture({ vehicle: { ammo: 5, specialAmmo: 3 } });
    const before = world.snapshot();
    assert.equal(fixture({ home: false }).buy('shell:fragment').ok, false);
    for (const id of ['shell:fragment', 'shell:disruptor', 'shell:fragment', 'shell:disruptor']) assert.equal(buy(id).ok, true);
    const filled = world.snapshot();
    assert.equal(byKind(filled, 'vehicle').ammo, 5);
    assert.equal(byKind(filled, 'vehicle').specialAmmo, 3);
    assert.deepEqual(byKind(filled, 'vehicle').loadedShells, { [fragment]: 2, [disruptor]: 2 });
    assert.deepEqual(byKind(filled, 'inventory').items, byKind(before, 'inventory').items);
    assert.equal(byKind(filled, 'inventory').money, 24);
    assert.match(buy('shell:fragment').error, /特种弹仓已满/);
    assert.deepEqual(world.snapshot(), filled);
    assert.deepEqual(GameWorld.restore(maps, filled).snapshot(), filled);
    const invalid = JSON.parse(JSON.stringify(filled));
    byKind(invalid, 'vehicle').loadedShells[fragment] = 3;
    assert.throws(() => GameWorld.restore(maps, invalid), /Invalid special shell ammunition/);
});

test('a loaded fragment shell is selected from the gun menu and blasts its group with zero ordinary ammo', () => {
    const f = fixture({ vehicle: { ammo: 0, specialAmmo: 3 } });
    assert.equal(f.buy('shell:fragment').ok, true);
    assert.equal(f.start().ok, true);
    const initial = f.world.snapshot(), units = f.units();
    assert.deepEqual(units.map(unit => unit.definitionId), ['bug', 'bug']);
    const menu = new BattleMenu(true);
    menu.observe(initial);
    assert.equal(menu.view(initial, true).entries.find(entry => entry.id === 'main').enabled, false);
    assert.equal(menu.choose('ammo', initial, true), null);
    assert.match(menu.view(initial, true).context, /普通炮弹已用完，仍可发射特种弹/);
    assert.equal(menu.choose(disruptor, initial, true), null);
    assert.equal(menu.page, 'ammo');
    assert.equal(menu.choose(fragment, initial, true), null);
    assert.match(menu.view(initial, true).heading, /破片弹/);
    const action = menu.choose(`enemy:${units[0].unitId}`, initial, true);
    assert.deepEqual(action, { type: 'Attack', weapon: 'main', targetId: units[0].unitId, shellId: fragment });
    assert.equal(f.turn({ ...action, weapon: 'secondary' }).ok, false);
    assert.deepEqual(f.world.snapshot(), initial);
    const result = f.turn(action);
    assert.equal(result.ok, true);
    const shots = result.events.filter(event => event.data.shellId === fragment);
    assert.deepEqual(shots.map(event => event.data.kind), ['attack', 'splash']);
    assert.equal(result.snapshot.battle.outcome, 'victory');
    assert.equal(byKind(result.snapshot, 'vehicle').ammo, 0);
    assert.equal(byKind(result.snapshot, 'vehicle').specialAmmo, 3);
    assert.deepEqual(byKind(result.snapshot, 'vehicle').loadedShells, {});
});

test('a disruptor shell blocks one action after it hits and an empty shell is rejected atomically', () => {
    const f = fixture({ table: 'encounter.r01.h07' });
    assert.equal(f.buy('shell:disruptor').ok, true);
    assert.equal(f.start().ok, true);
    const targetId = f.units()[0].unitId;
    const shot = { type: 'Attack', weapon: 'main', targetId, shellId: disruptor };
    const jammed = f.turn(shot);
    assert.ok(jammed.events.some(event => event.data.targetId === targetId && event.data.kind === 'disabled'));
    assert.ok(!jammed.events.some(event => event.data.actorId === targetId && event.data.kind === 'attack'));
    const before = f.world.snapshot();
    assert.equal(f.turn(shot).ok, false);
    assert.deepEqual(f.world.snapshot(), before);
    const next = f.turn({ type: 'Defend' });
    assert.ok(next.events.some(event => event.data.actorId === targetId && event.data.kind === 'attack'));
});

test('shop-bought drowse rounds sleep organic foes for two actions and cannot sleep machines', () => {
    const organic = fixture({ table:'encounter.r01.wilderness',formation:15000, vehicle:{ammo:0} });
    assert.ok(organic.buy('shell:drowse').ok && organic.start().ok);
    const target = organic.units()[0];
    assert.equal(target.definitionId,'snail');
    const menu = new BattleMenu(true), snapshot = organic.world.snapshot();
    menu.observe(snapshot);
    menu.choose('ammo',snapshot,true);
    menu.choose(drowse,snapshot,true);
    const selected = menu.view(snapshot,true).entries[0];
    assert.match(selected.label,/锅壳蜗牛/);
    assert.match(menu.targetPreview(selected.id,snapshot).detail,/适用附加效果/);
    const action = menu.choose('enemy:'+target.unitId,snapshot,true);
    assert.deepEqual(action,{type:'Attack',targetId:target.unitId,weapon:'main',shellId:drowse});
    const slept = organic.turn(action);
    assert.ok(slept.ok && slept.events.some(event=>/目标陷入沉睡/.test(event.data.text)));
    assert.equal(organic.units()[0].sleepActions,1);
    const second = organic.turn({type:'Defend'});
    assert.ok(second.events.some(event=>event.data.kind==='disabled' && /仍在沉睡/.test(event.data.text)));
    assert.equal(organic.units()[0].sleepActions,undefined);
    const recovered = organic.turn({type:'Defend'});
    assert.ok(recovered.events.some(event=>event.data.kind==='guard' && event.data.actorId===target.unitId));

    const mechanical = fixture({table:'encounter.r01.h07'});
    assert.ok(mechanical.buy('shell:drowse').ok && mechanical.start().ok);
    const unaffected = mechanical.turn({...action,targetId:mechanical.units()[0].unitId});
    assert.ok(unaffected.ok && unaffected.events.some(event=>/不受特种弹/.test(event.data.text)));
    assert.equal(mechanical.units()[0].sleepActions,undefined);
});

test('a bore round ignores mechanical defense without granting armor penetration against an organism', () => {
    for (const [table, formation, damage, armored] of [
        ['encounter.r01.h07',1,68,true],
        ['encounter.r01.wilderness',15000,62,false],
    ]) {
        const f = fixture({table,formation,vehicle:{ammo:0}});
        assert.ok(f.buy('shell:bore').ok && f.start().ok);
        const attack = f.turn({type:'Attack',targetId:f.units()[0].unitId,weapon:'main',shellId:bore});
        const shot = attack.events.find(event=>event.data.shellId===bore);
        assert.ok(shot);
        assert.equal(shot.data.damage,damage);
        assert.equal(/穿透了部分防护/.test(shot.data.text),armored);
        assert.equal(byKind(attack.snapshot,'vehicle').ammo,0);
        assert.deepEqual(byKind(attack.snapshot,'vehicle').loadedShells,{});
    }
});

test('paralysis defeats a still-living crew if no member can act', () => {
    const f = fixture({ mode:'walk', actor:{hp:100,maxHp:100,footTalent:0} });
    assert.ok(f.start().ok);
    f.world.state.battle.round = 3;
    const done = f.turn({type:'Attack',targetId:f.units()[0].unitId,weapon:'personal'});
    assert.equal(done.snapshot.battle.outcome,'defeat');
    assert.ok(byKind(done.snapshot,'actor').hp > 0);
    assert.ok(done.events.some(event=>/遭到麻痹/.test(event.data.text)));
    assert.ok(!done.events.some(event=>event.data.weapon === 'personal'));
});

test('a foot weapon bought from the chapter outfitter attacks every living member of the selected type', () => {
    const f = fixture({ mode:'walk',money:112 });
    const purchase = f.send({type:'Shop',objectId:outfitter,offerId:'buy:'+clusterBlaster,equipNow:true});
    assert.ok(purchase.ok,purchase.error);
    assert.equal(byKind(purchase.snapshot,'actor').weapon,clusterBlaster);
    assert.equal(byKind(purchase.snapshot,'inventory').money,0);
    assert.ok(f.start().ok);
    const snapshot=f.world.snapshot(), targets=f.units(), menu=new BattleMenu(true);
    menu.observe(snapshot);
    assert.equal(menu.view(snapshot,true).entries.find(entry=>entry.id==='attack').label,'组攻');
    menu.choose('attack',snapshot,true);
    assert.match(menu.view(snapshot,true).heading,/长枪 · 选择敌群/);
    assert.equal(targets.length,2);
    const action=menu.choose('enemy:'+targets[1].unitId,snapshot,true);
    const result=f.turn(action);
    const attacks=result.events.filter(event=>event.data.weapon==='personal');
    assert.deepEqual(attacks.map(event=>[event.data.kind,event.data.targetId]),
        [['attack',targets[1].unitId],['splash',targets[0].unitId]]);
    assert.ok(attacks.every(event=>event.data.damage>0));
    assert.equal(byKind(result.snapshot,'vehicle').ammo,byKind(snapshot,'vehicle').ammo);
});

test('an unprotected vehicle takes component damage before crew injury while the chassis still works', () => {
    const f = fixture({ table: 'encounter.r01.bounty', vehicle: { sp: 0, partDamage: {} } });
    assert.equal(f.start().ok, true);
    const before = f.world.snapshot();
    const result = f.turn({ type: 'Defend' });
    assert.equal(result.ok, true);
    assert.equal(byKind(result.snapshot, 'actor').hp, byKind(before, 'actor').hp);
    assert.deepEqual(Object.values(byKind(result.snapshot, 'vehicle').partDamage), ['damaged']);
    assert.ok(result.events.some(event => event.data.vehicleImpact === 'hull' && event.data.hpDamage === 0 && /破损/.test(event.data.text)));
});

test('a purchased S-E launcher uses only S-E ammunition from the vehicle counter', () => {
    const f = fixture({ table: 'encounter.r01.bounty', money: 436, vehicle: { ammo: 0, loadedShells: { [fragment]: 1 } } });
    const order = { type: 'Shop', objectId: armory, offerId: 'buy:item.r01.impulse_bay', equipNow: true };
    assert.equal(fixture({ home: false, money: 400 }).send(order).ok, false);
    assert.match(f.buy('special-ammo').error, /先安装 S-E/);
    assert.match(f.send(order).error, /尚未开设/);
    assert.equal(f.send({type:'ChangeTravelMode',mode:'walk'}).ok,true);
    assert.equal(f.send({type:'Expedition',action:'mount',objectId:shop,slot:'special'}).ok,true);
    assert.equal(f.send({type:'ChangeTravelMode',mode:'drive'}).ok,true);
    const installation = f.send(order);
    assert.equal(installation.ok, true, installation.error);
    for (let i = 0; i < 8; ++i) assert.equal(f.buy('special-ammo').ok, true);
    assert.match(f.buy('special-ammo').error, /弹仓已满/);
    const loaded = f.world.snapshot();
    assert.equal(byKind(loaded, 'vehicle').special, 'item.r01.impulse_bay');
    assert.equal(byKind(loaded, 'vehicle').specialAmmo, 8);
    assert.equal(byKind(loaded, 'inventory').money, 0);
    assert.deepEqual(GameWorld.restore(f.maps, loaded).snapshot(), loaded);
    assert.equal(f.start().ok, true);
    const shot = f.turn({ type: 'Attack', weapon: 'special', targetId: f.units()[0].unitId });
    assert.ok(shot.events.some(event => event.data.weapon === 'special'));
    assert.equal(byKind(shot.snapshot, 'vehicle').specialAmmo, 7);
    assert.equal(byKind(shot.snapshot, 'vehicle').ammo, 0);
    assert.deepEqual(byKind(shot.snapshot, 'vehicle').loadedShells, { [fragment]: 1 });
});

test('acid clings to the exposed person or vehicle and ticks their separate resource from the next turn', () => {
    for (const mode of ['walk', 'drive']) {
        const f = fixture({ mode, formation: 1, vehicle: { secondaryGun: 'item.machine_gun' } });
        assert.equal(f.start().ok, true);
        const first = f.turn(mode === 'drive'
            ? { type: 'Attack', weapon: 'secondary', targetId: f.units().find(unit => unit.definitionId === 'ant').unitId }
            : { type: 'Defend' });
        const contaminated = mode === 'drive' ? 'vehicle' : 'actor';
        const protectedKind = mode === 'drive' ? 'actor' : 'vehicle';
        assert.equal(byKind(first.snapshot, contaminated).corrosion, 3);
        assert.equal(byKind(first.snapshot, protectedKind).corrosion, undefined);
        assert.ok(!first.events.some(event => event.data.kind === 'corrode'));
        const second = f.turn({ type: 'Defend' });
        const corrosion = second.events.find(event => event.data.kind === 'corrode');
        assert.equal(corrosion.data.hpDamage, mode === 'walk' ? 2 : 0);
        assert.equal(corrosion.data.spDamage, mode === 'drive' ? 3 : 0);
        assert.equal(byKind(second.snapshot, contaminated).corrosion, 2);
    }
});

test('acid cleaners clear their target in combat and exploration and leave the other condition intact', () => {
    const stock = ['item.r01.buffer_gel', 'item.r01.armor_rinse'];
    const { world, send, start, turn } = fixture({ items: stock, actor: { corrosion: 3 }, vehicle: { corrosion: 3 }, table: 'encounter.r01.bounty' });
    const cleaning = send({ type: 'UseSupply', itemId: 'cleanse_person' });
    assert.equal(cleaning.ok, true);
    assert.equal(byKind(cleaning.snapshot, 'actor').corrosion, undefined);
    assert.equal(byKind(cleaning.snapshot, 'vehicle').corrosion, 3);
    assert.equal(start().ok, true);
    const done = turn({ type: 'Item', itemId: 'cleanse_vehicle' });
    assert.equal(done.ok, true);
    assert.equal(byKind(done.snapshot, 'vehicle').corrosion, undefined);
    assert.ok(done.events.some(event => event.data.kind === 'cleanse'));
    assert.ok(!done.events.some(event => event.data.kind === 'corrode'));
    assert.ok(!byKind(world.snapshot(), 'inventory').items.some(i => stock.includes(i.templateId)));
});

test('a worn protector is removed from the equipped inventory after a damaging hit on foot', () => {
    const f = fixture({
        mode: 'walk', table: 'encounter.r01.bounty',
        actor: { protector: 'item.r01.impact_pad', protectorWear: 2 },
        equippedIds: { protector: 'trade.protector' },
    });
    assert.equal(f.start().ok, true);
    const result = f.turn({ type: 'Defend' });
    assert.equal(result.ok, true);
    assert.equal(byKind(result.snapshot, 'actor').protector, null);
    assert.equal(byKind(result.snapshot, 'actor').protectorWear, undefined);
    assert.equal(byKind(result.snapshot, 'inventory').equippedIds.protector, undefined);
    assert.ok(result.events.some(event => event.data.hpDamage > 0 && /背心损坏报废。回收护甲残骸/.test(event.data.text)));
    const scrap = {templateId:'item.fc.17',instanceId:'trade.protector'};
    const scraps = s=>byKind(s,'inventory').items.filter(item=>item.templateId===scrap.templateId);
    assert.deepEqual(scraps(result.snapshot),[scrap]);
    const attempt=f.turn({type:'Equip',action:'equip',instanceId:scrap.instanceId});
    assert.match(attempt.error,/残骸不能装备/);
    assert.deepEqual(f.world.snapshot(),result.snapshot);
    assert.ok(f.turn({type:'Defend'}).ok);
    assert.deepEqual(scraps(f.world.snapshot()),[scrap]);
    const resale=fixture({mode:'walk',items:[scrap.templateId]});
    const stored=GameWorld.restore(resale.maps,resale.world.snapshot());
    const send=cmd=>stored.dispatch(stored.snapshot().commandSequence+1,cmd);
    const equip=send({type:'Equipment',action:'equip',instanceId:scraps(stored.snapshot())[0].instanceId});
    assert.match(equip.error,/残骸不能装备/);
    const sold=send({type:'Shop',objectId:outfitter,offerId:'sell:'+scrap.templateId});
    assert.ok(sold.ok,sold.error);
    assert.equal(byKind(sold.snapshot,'inventory').money,105);
    assert.deepEqual(scraps(sold.snapshot),[]);
});

test('a full equipment bag keeps its contents when a protector breaks on the last hit',()=>{
    const f=fixture({mode:'walk',table:'encounter.r01.bounty',actor:{hp:1,protector:'item.r01.impact_pad',protectorWear:2},
        equippedIds:{protector:'trade.pad'},items:Array(8).fill('item.r01.vest')});
    const before=byKind(f.world.snapshot(),'inventory').items;
    assert.ok(f.start().ok);
    const result=f.turn({type:'Defend'});
    assert.ok(result.ok,result.error);
    assert.equal(result.snapshot.battle.outcome,'defeat');
    assert.ok(result.events.some(e=>/装备已满，未带走残骸/.test(e.data.text)));
    assert.deepEqual(byKind(result.snapshot,'inventory').items,before);
    assert.equal(byKind(result.snapshot,'inventory').equippedIds.protector,undefined);
});

test('port gloves shorten only a new personal acid exposure, never a vehicle splash or an existing condition',()=>{
    for(const mode of ['walk','drive']){
        const f=fixture({mode,formation:1,vehicle:{secondaryGun:'item.machine_gun'},
            actor:{arms:'item.port.gloves'},equippedIds:{arms:'harbor.gloves'}});
        assert.equal(f.start().ok,true);
        const first=f.turn(mode==='drive'?{type:'Attack',weapon:'secondary',targetId:f.units().find(u=>u.definitionId==='ant').unitId}:{type:'Defend'});
        const kind=mode==='drive'?'vehicle':'actor';
        assert.equal(byKind(first.snapshot,kind).corrosion,mode==='drive'?3:2);
        assert.equal(first.events.some(e=>e.data.text?.includes('防潮手套')),mode==='walk');
        const second=f.turn({type:'Defend'});
        assert.equal(byKind(second.snapshot,kind).corrosion,mode==='drive'?2:1);
    }
    const f=fixture({mode:'walk',actor:{arms:'item.port.gloves',corrosion:3},equippedIds:{arms:'wet.gloves'}});
    assert.equal(f.start().ok,true);
    assert.equal(byKind(f.turn({type:'Defend'}).snapshot,'actor').corrosion,2);
});

test('clinic harness improves personal medicines in field and battle without increasing kit or revival healing',()=>{
    const {chapterSupply}=require('../.logic-build/content/definitions/ChapterItems');
    const {planSupply}=require('../.logic-build/simulation/systems/VehicleSystem');
    const {advanceExperience}=require('../.logic-build/simulation/ActorProgression');
    const actor={hp:10,maxHp:80,level:1};
    advanceExperience(actor,16000);
    Object.assign(actor,{hp:10,armor:'item.clinic.harness'});
    const load={actor,equippedIds:{armor:'ward.harness'},items:['item.heal','item.fc.d1']};
    const field=fixture(load);
    const result=field.send({type:'UseSupply',itemId:'heal'});
    assert.ok(result.ok,result.error);
    assert.equal(byKind(result.snapshot,'actor').hp,130);
    const f=fixture(load);
    const s=f.start().snapshot;
    const menu=new BattleMenu();menu.observe(s);menu.choose('items',s,true);
    const detail=id=>menu.view(s,true).entries.find(e=>e.id===id).detail;
    assert.match(detail('heal'),/HP 10 → 130/);
    assert.match(detail('medicine_kit'),/HP 10 → 110/);
    assert.equal(f.turn({type:'Item',itemId:'heal'}).events.find(e=>e.data.kind==='heal').data.value,120);
    const target={...actor,maxHp:5000};
    const dose=(id,hp=10,armor=actor.armor)=>planSupply(chapterSupply(id),'battle',{...target,hp,armor},undefined,{driving:false,atVehicle:false}).amount;
    for(const [id,n] of [['heal',100],['item.fc.aa',300],['item.fc.ab',1000],['item.fc.ac',4000]]){
        assert.equal(dose(id),n+20);
        assert.equal(dose(id,10,'item.coal.cloak'),n);
        assert.equal(dose(id,4995),5);
    }
    assert.equal(dose('revive_pill',0),2500);
});
