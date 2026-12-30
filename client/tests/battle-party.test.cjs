const test = require('node:test');
const assert = require('node:assert/strict');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO } = require('../.logic-build/simulation/contracts/Contracts');
const { actorAttributes, advanceExperience, skillRank, skillThreshold, skillProgress, startingProficiency, trainSkill } = require('../.logic-build/simulation/ActorProgression');
const { startBattle, finishBattle, refreshBattleParty } = require('../.logic-build/simulation/systems/BattleSystem');
const { maps } = require('../.logic-build/content/registries/maps.generated');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { battleWarnings }=loadPresentation('presentation/shared/BattleTargets.ts');
const { automaticBattleOrder, automaticOrderPreview, automaticPlan, automaticChoices, BattleMenu, battleOrderInfo, queuedAttackAims, queuedOrderLabel, queuedOrderPreview } = loadPresentation('presentation/shared/BattleMenu.ts');
const { BattlePlayback, CANNON_FLIGHT_MS, cueImpact } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { composeBattleScene, battlePartySlot, battleEnemySlot, monsterPose } = loadPresentation('presentation/shared/BattleScene.ts');

const mechanicId = 'actor.test.mechanic';
const fighterId = 'actor.test.fighter';

function fixture({ heroHp = 80, heroSp = 20, fighter = true, supplies = [], battleSeed = 2000, flags = {}, enemies = [{definitionId: 'jaw', hp: 105}] } = {}) {
    const game = new GameWorld(maps);
    const ecs = game.ecs;
    const hero = ecs.query('actor', 'driver')[0], primaryTank = ecs.query('vehicle')[0];
    const home = ecs.get(hero, 'position');
    ecs.set(hero, 'actor', { ...ecs.get(hero, 'actor'), hp: heroHp });
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode: 'drive' });
    ecs.set(primaryTank, 'position', home);
    ecs.set(primaryTank, 'vehicle', { ...ecs.get(primaryTank, 'vehicle'), sp: heroSp });
    const makeMember = (id, role, name, vehicleId = '') => ecs.create({
        identity: { persistentId: id, kind: 'actor', templateId: id },
        partyMember: { role, name, home }, position: home,
        actor: { hp: 50, maxHp: 80, level: 1, footTalent: 10, drivingTalent: 10 },
        driver: { actorId: id, vehicleId, mode: vehicleId ? 'drive' : 'walk' },
    });
    const mechanic = makeMember(mechanicId, 'mechanic', '测试技师');
    const alternateId = 'vehicle.test.party';
    const secondTank = ecs.create({
        identity: { persistentId: alternateId, kind: 'vehicle', templateId: alternateId }, position: home,
        vehicle: { ...ecs.get(primaryTank, 'vehicle'), sp: 40, ammo: 7 },
    });
    if (fighter) makeMember(fighterId, 'fighter', '测试格斗家', alternateId);
    const inventory = ecs.query('inventory')[0];
    const bag = ecs.get(inventory, 'inventory');
    supplies.forEach((entry, i) => bag.items.push({ instanceId: 'test.supply.' + i,
        ...(typeof entry === 'string' ? { templateId:entry } : entry) }));
    ecs.set(inventory, 'inventory', bag);
    ecs.flush();
    game.state.random.battle = battleSeed;
    Object.assign(game.state.flags, flags);
    startBattle(ecs, game.state, 'encounter.r01.bounty', 'visible', null, 'fixture', () => {}, undefined, enemies);
    const turn = action => game.dispatch(game.snapshot().commandSequence + 1, { type: 'BattleAction', battleId: game.state.battle.id, action });
    const target = () => game.snapshot().ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0).components.battleUnit.unitId;
    return { game, ecs, hero, mechanic, primaryTank, secondTank, inventory, turn, target };
}

test('party order readouts name the actual gun on each tank when the cursor moves to the next person',()=>{
    const f=fixture(), menu=new BattleMenu(true);
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),name:'归途',mainGun:'item.dune.heavy_cannon'});
    f.ecs.set(f.secondTank,'vehicle',{...f.ecs.get(f.secondTank,'vehicle'),name:'巡路车',mainGun:'item.pine.field_cannon'});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),weapon:'item.pine.rivet_blaster'});
    f.ecs.flush();
    const before=f.game.snapshot();
    menu.observe(before);
    assert.match(menu.view(before,true).heading,/主角.*归途.*战车指令/);
    const targetId=f.target();
    const first=f.turn({type:'Attack',weapon:'main',actorId:HERO,targetId});
    assert.ok(first.ok,first.error);
    const second=f.turn({type:'Attack',weapon:'personal',actorId:mechanicId,targetId});
    assert.ok(second.ok,second.error);
    const s=second.snapshot;
    menu.observe(s);
    assert.match(menu.view(s,true).heading,/测试格斗家.*巡路车.*战车指令/);
    assert.equal(queuedOrderLabel(s,HERO,s.battle.queuedActions[HERO]),'80炮');
    assert.equal(queuedOrderLabel(s,mechanicId,s.battle.queuedActions[mechanicId]),'排炮');
    assert.match(queuedOrderPreview(s,HERO,queuedAttackAims(s)).text,/80炮 →/);
    assert.equal(queuedOrderLabel(s,fighterId,{type:'Attack',weapon:'main',actorId:fighterId,targetId}),'75炮');
    assert.equal(queuedOrderLabel(s,fighterId,{type:'Attack',weapon:'main',actorId:fighterId,targetId,shellId:'shell.fragment'}),'破片弹');
    assert.deepEqual(f.game.snapshot(),s);
});

test('mechanic can spend shared carried scrap on urgent repair, visible in the battle menu and readout', () => {
    const f=fixture({fighter:false,supplies:['item.scrap']});
    assert.equal(f.turn({type:'Skill',skill:'repair',actorId:HERO}).ok,false,'other professions may not use the skill');
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    const snapshot=f.game.snapshot(), menu=new BattleMenu(true);
    menu.observe(snapshot);menu.choose('auxiliary',snapshot,true);
    assert.ok(menu.view(snapshot,true).entries.some(entry=>entry.id==='repair-skill'&&entry.enabled));
    const result=f.turn(menu.choose('repair-skill',snapshot,true));
    const repair=result.events.find(event=>event.data.kind==='repair');
    assert.ok(result.ok&&repair, result.error);
    assert.equal(repair.data.targetId,HERO);
    assert.equal(repair.data.value,14);
    assert.equal(repair.data.sp,34);
    assert.equal(f.ecs.get(f.inventory,'inventory').items.some(i=>i.templateId==='item.scrap'),false);
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.equal(f.turn({type:'Skill',skill:'repair',actorId:mechanicId}).ok,false,'consumed scrap cannot be reused');
});

test('fighter protects a teammate from one incoming attack and cracks enemy guard using their foot weapon', () => {
    const f=fixture({enemies:[{definitionId:'jaw',hp:105},{definitionId:'jaw',hp:105}]});
    const fighter=f.ecs.query('partyMember').find(entity=>f.ecs.get(entity,'partyMember').role==='fighter');
    f.ecs.set(fighter,'driver',{...f.ecs.get(fighter,'driver'),mode:'walk'});
    refreshBattleParty(f.ecs,f.game.state.battle);
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const snapshot=f.game.snapshot(),menu=new BattleMenu();
    menu.observe(snapshot);menu.choose('auxiliary',snapshot,true);
    assert.ok(menu.view(snapshot,true).entries.some(entry=>entry.id==='protect-skill'&&entry.enabled));
    const guarded=f.turn(menu.choose('protect-skill',snapshot,true));
    assert.ok(guarded.ok,guarded.error);
    assert.equal(guarded.snapshot.battle.practice[fighterId].combat,4);
    assert.ok(guarded.events.some(event=>event.data.kind==='guard'&&String(event.data.text).includes('挡下这一击')));
    const target=f.ecs.query('battleEnemy')[0];
    f.ecs.set(target,'battleUnit',{...f.ecs.get(target,'battleUnit'),guarding:true});
    f.ecs.flush();
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const attack=f.turn({type:'Attack',weapon:'personal',actorId:fighterId,targetId:f.target()});
    assert.ok(attack.events.some(event=>event.data.kind==='attack'&&String(event.data.text).includes('格斗家击开了护甲')));
});

test('windlock keeper telegraphs fire, changes phase and responds to field sabotage',()=>{
    const normal=fixture({fighter:false,heroSp:80,enemies:[{definitionId:'keeper',hp:172}]});
    const disabled=fixture({fighter:false,heroSp:80,flags:{R03_SCREEN_BREACHED:true,R03_SENTRY_DISABLED:true},enemies:[{definitionId:'keeper',hp:172}]});
    const unit=f=>f.ecs.get(f.ecs.query('battleEnemy')[0],'battleUnit');
    assert.equal(unit(normal).guarding,true);
    assert.equal(unit(disabled).guarding,false);
    for(const f of [normal,disabled]){
        assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
        const aim=f.turn({type:'Defend',actorId:mechanicId});
        assert.ok(aim.events.some(event=>event.data.kind==='aim'&&String(event.data.text).includes('扰频弹')));
        assert.equal(unit(f).keeperCharging,true);
        assert.deepEqual(battleWarnings(f.game.snapshot()),['风阀守门机将使出沿轨压射']);
    }
    const nextAttack=f=>{
        assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
        const fired=f.turn({type:'Defend',actorId:mechanicId});
        return fired.events.find(event=>event.data.weapon==='enemy'&&event.data.kind==='attack').data.damage;
    };
    assert.ok(nextAttack(normal)>nextAttack(disabled),'cutting power reduces the shot');
    const enemy=disabled.ecs.query('battleEnemy')[0];
    disabled.ecs.set(enemy,'battleUnit',{...unit(disabled),hp:90});
    disabled.ecs.flush();
    assert.ok(disabled.turn({type:'Attack',weapon:'main',actorId:HERO,targetId:disabled.target()}).ok);
    const phase=disabled.turn({type:'Defend',actorId:mechanicId});
    assert.ok(phase.events.some(event=>String(event.data.text).includes('进入第二阶段')));
    assert.equal(unit(disabled).keeperCoreOpen,true);
    assert.equal(unit(disabled).keeperCharging,true);
    assert.deepEqual(battleWarnings(disabled.game.snapshot()),['风阀守门机将使出核心炮管 · 全力压射']);
});

test('a successful disruptor shell interrupts a charged keeper before the cannon fires',()=>{
    const f=fixture({fighter:false,heroSp:80,enemies:[{definitionId:'keeper',hp:172}]});
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const target=f.ecs.query('battleEnemy')[0];
    assert.equal(f.ecs.get(target,'battleUnit').keeperCharging,true);
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),loadedShells:{'shell.disruptor':1}});
    f.ecs.flush(); f.game.state.random.battle=2000;
    assert.ok(f.turn({type:'Attack',weapon:'main',shellId:'shell.disruptor',actorId:HERO,targetId:f.target()}).ok);
    const interrupted=f.turn({type:'Defend',actorId:mechanicId});
    assert.ok(interrupted.events.some(event=>String(event.data.text).includes('蓄力中断')));
    assert.ok(interrupted.events.some(event=>event.data.kind==='disabled'&&String(event.data.text).includes('受到干扰')));
    assert.equal(interrupted.events.some(event=>event.data.kind==='attack'&&event.data.weapon==='enemy'),false);
    assert.equal(f.ecs.get(target,'battleUnit').keeperCharging,undefined);
    assert.deepEqual(battleWarnings(interrupted.snapshot),[]);
});

test('back from the command window revises one ally at a time without spending the round', () => {
    const f = fixture({ heroHp: 45, supplies: ['item.heal'] }), menu = new BattleMenu(true);
    const start = f.game.snapshot();
    const point = () => { const s = f.game.snapshot(); menu.observe(s); return s; };
    assert.equal(menu.choose('back', point(), true), null);
    const fire = { type: 'Attack', weapon: 'main', targetId: f.target(), actorId: HERO };
    assert.ok(f.turn(fire).ok);
    assert.deepEqual(battleOrderInfo(fire), {label:'主炮',entry:'main'});
    const second = point();
    assert.ok(menu.view(second,true).entries.some(e=>e.id==='back' && e.label.includes('主角')));
    menu.choose('attack', second, true);
    assert.equal(menu.choose('back', second, true), null, 'back in a target list just closes the list');
    const undoHero = menu.choose('back', second, true);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const third = point(), undoMechanic = menu.choose('back', third, true);
    assert.equal(undoMechanic.previousId,mechanicId);
    assert.equal(menu.choose('back', third, false), null);
    for (const invalid of [undoHero, {...undoMechanic,previousId:HERO}, {...undoMechanic,round:1}]) {
        assert.equal(f.turn(invalid).ok,false);
        assert.deepEqual(f.game.snapshot(),third);
    }
    const revision = f.turn(undoMechanic);
    assert.ok(revision.ok);
    assert.deepEqual(revision.events,[]);
    assert.deepEqual(point().battle, second.battle);
    assert.equal(f.turn(undoMechanic).ok,false);
    assert.ok(f.turn(undoHero).ok);
    const revised = point();
    assert.deepEqual(revised.battle,start.battle);
    assert.deepEqual(revised.random,start.random);
    assert.deepEqual(revised.ecs,start.ecs);
    assert.ok(f.turn({type:'Item',itemId:'heal',actorId:HERO}).ok);
    assert.ok(f.turn(menu.choose('back',point(),true)).ok);
    assert.deepEqual(point().ecs,start.ecs);
    for (const actorId of [HERO,mechanicId,fighterId]) assert.ok(f.turn({ type:'Defend',actorId }).ok);
    assert.equal(point().battle.round,1);
    assert.equal(f.ecs.get(f.primaryTank,'vehicle').ammo,12);
    assert.equal(f.turn(undoHero).ok,false);
});

test('command rollback skips an ally unable to act and never reopens a resolved round', () => {
    const f = fixture(), menu = new BattleMenu();
    const unit = f.ecs.get(f.mechanic, 'battleUnit');
    f.ecs.set(f.mechanic, 'battleUnit', {...unit,paralysisTurns:2});
    f.ecs.flush();
    const queued = f.turn({type:'Defend'}).snapshot;
    assert.equal(queued.battle.activeMemberId,fighterId);
    menu.observe(queued);
    const undo = menu.choose('back',queued,true);
    assert.equal(undo.previousId,HERO);
    assert.equal(f.turn(undo).snapshot.battle.activeMemberId,HERO);
    assert.ok(f.turn({type:'Defend'}).ok);
    assert.equal(f.turn({type:'Defend'}).snapshot.battle.round,1);
    assert.equal(f.turn({type:'Defend'}).snapshot.battle.activeMemberId,fighterId);
    assert.equal(f.turn(undo).ok,false,'an old undo may not cancel a later order by the same ally');
});

test('a full-health driver can select an injured ally, cancel or undo, and only spend their own kit on impact',()=>{
    const f=fixture({heroHp:80,supplies:['item.heal',{templateId:'item.heal',ownerId:mechanicId}]}), menu=new BattleMenu(true);
    const s=f.game.snapshot(), turn=(id)=>menu.choose(id,s,true);
    const items=()=>f.ecs.get(f.inventory,'inventory').items.filter(i=>i.templateId==='item.heal');
    menu.observe(s);turn('items');
    const option=menu.view(s,true).entries.find(e=>e.id==='heal');
    assert.ok(option.enabled);assert.equal(option.count,1);
    assert.equal(turn('heal'),null);assert.equal(menu.page,'recipients');
    const choices=menu.view(s,true).entries;
    assert.equal(choices[0].enabled,false);
    assert.match(choices[0].detail,/已满/);
    const ally=choices[menu.initialCursor(s)];
    assert.equal(ally.id,'ally:'+mechanicId);assert.match(ally.detail,/HP 50 → 80/);
    const preview=menu.targetPreview(ally.id,s);
    assert.deepEqual(preview.ids,[mechanicId]);
    const p=new BattlePlayback();p.observe(s);p.skip();
    const scene=composeBattleScene(crewArt,s,p,0,'',preview.ids);
    assert.ok(scene.texts.some(row=>row.text==='→ 测试技师'));
    assert.equal(turn('ally:'+HERO),null);
    turn('back');assert.equal(menu.page,'items');
    assert.deepEqual(f.game.snapshot(),s);
    turn('heal');const action=turn(ally.id);
    assert.deepEqual(action,{type:'Item',actorId:HERO,itemId:'heal',targetId:mechanicId});
    const queued=f.turn(action);assert.ok(queued.ok,queued.error);
    assert.equal(queued.snapshot.battle.queuedActions[HERO].targetId,mechanicId);
    assert.equal(items().length,2);
    menu.observe(queued.snapshot);
    assert.ok(f.turn(menu.choose('back',queued.snapshot,true)).ok);
    assert.deepEqual(f.game.snapshot().ecs,s.ecs);
    assert.ok(f.turn(action).ok);
    assert.ok(f.turn({type:'Defend'}).ok);
    const result=f.turn({type:'Defend'});
    const event=result.events.find(e=>e.data.kind==='heal');
    assert.ok(event);
    assert.equal(event.data.actorId,HERO);assert.equal(event.data.targetId,mechanicId);
    assert.equal(event.data.hp,80);assert.match(event.data.text,/测试技师.*参丸/);
    assert.deepEqual(items().map(i=>i.ownerId),[mechanicId]);
    p.observe(result.snapshot,[event]);p.advance(1);
    const {battleActionReadout}=loadPresentation('presentation/shared/BattleLog.ts');
    assert.equal(battleActionReadout(result.snapshot,p).target,'→ 测试技师');
    assert.equal(p.partyHp[mechanicId],50);
    p.advanceAction();
    assert.equal(p.partyHp[mechanicId],80);assert.equal(p.partyHp[HERO],80);
});

test('a stale second cleanse, fallen member and non-party targets cannot spend supplies',()=>{
    const gel='item.r01.buffer_gel';
    const f=fixture({supplies:[gel,{templateId:gel,ownerId:mechanicId}]});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),corrosion:3});
    f.ecs.flush();
    const action={type:'Item',itemId:'cleanse_person',targetId:mechanicId};
    const initial=f.game.snapshot();
    for (const targetId of [f.target(),'vehicle.first','',null,'not-a-member']) {
        assert.equal(f.turn({...action,targetId}).ok,false);
        assert.deepEqual(f.game.snapshot(),initial);
    }
    assert.ok(f.turn(action).ok);assert.ok(f.turn(action).ok);
    const result=f.turn({type:'Defend'});
    assert.equal(result.events.filter(e=>e.data.kind==='cleanse').length,1);
    assert.ok(result.events.some(e=>e.data.kind==='disabled' && e.data.text.includes('道具已保留')));
    assert.equal(f.ecs.get(f.inventory,'inventory').items.filter(i=>i.templateId===gel).length,1);
    assert.equal(f.ecs.get(f.mechanic,'actor').corrosion,undefined);
    const g=fixture({supplies:['item.heal']});
    g.ecs.set(g.mechanic,'actor',{...g.ecs.get(g.mechanic,'actor'),hp:0});g.ecs.flush();
    const before=g.game.snapshot();
    assert.equal(g.turn({type:'Item',itemId:'heal',targetId:mechanicId}).ok,false);
    assert.deepEqual(g.game.snapshot(),before);
});

test('vehicle aid uses the sender’s cargo and heals only the target driver’s armor',()=>{
    const f=fixture({supplies:['item.repair',{templateId:'item.repair',ownerId:'vehicle.test.party'}]});
    const s=f.game.snapshot(), menu=new BattleMenu();
    menu.observe(s);menu.choose('items',s,true);menu.choose('repair',s,true);
    const entries=menu.view(s,true).entries;
    assert.equal(entries[1].enabled,false);
    assert.match(entries[1].detail,/未驾驶/);
    assert.match(entries[2].detail,/PAG40.*SP 40 → 80/);
    const action=menu.choose('ally:'+fighterId,s,true);
    assert.equal(f.turn({...action,targetId:mechanicId}).ok,false);
    assert.ok(f.turn(action).ok);assert.ok(f.turn({type:'Defend'}).ok);
    const result=f.turn({type:'Defend'});
    const repair=result.events.find(e=>e.data.kind==='repair');
    assert.equal(repair.data.targetId,fighterId);assert.equal(repair.data.sp,80);
    assert.ok(f.ecs.get(f.primaryTank,'vehicle').sp<=20);
    assert.deepEqual(f.ecs.get(f.inventory,'inventory').items.filter(i=>i.templateId==='item.repair').map(i=>i.ownerId),['vehicle.test.party']);
});

test('automatic orders spend only each injured member’s own supply and ignore another actor’s queued heal',()=>{
    const f=fixture({heroHp:10,fighter:false,supplies:['item.heal',{templateId:'item.heal',ownerId:mechanicId}]});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),hp:10});
    f.ecs.flush();
    const before=f.game.snapshot(), plan=automaticOrderPreview(before);
    assert.deepEqual(plan.ids,[HERO]);
    assert.equal(plan.entry,'items');assert.match(plan.text,/参丸.*HP 10 → 80/);
    assert.deepEqual(f.game.snapshot(),before);
    const hero=automaticBattleOrder(before);
    assert.deepEqual(hero,{type:'Item',itemId:'heal',actorId:HERO});
    const first=f.turn(hero);assert.ok(first.ok,first.error);
    const nextPlan=automaticOrderPreview(first.snapshot);
    assert.deepEqual(nextPlan.ids,[mechanicId]);assert.match(nextPlan.text,/参丸 → 测试技师.*HP 10 → 80/);
    const second=automaticBattleOrder(first.snapshot);
    assert.deepEqual(second,{type:'Item',itemId:'heal',actorId:mechanicId});
    const onlyLeader=structuredClone(first.snapshot);
    const bag=onlyLeader.ecs.entities.find(e=>e.components.inventory).components.inventory;
    bag.items=bag.items.filter(item=>item.ownerId!==mechanicId);
    assert.equal(automaticBattleOrder(onlyLeader).type,'Attack');
    const result=f.turn(second);assert.ok(result.ok,result.error);
    assert.equal(result.events.filter(e=>e.data.kind==='heal').length,2);
    assert.equal(f.ecs.get(f.inventory,'inventory').items.filter(i=>i.templateId==='item.heal').length,0);
});

test('automatic attack previews match single and group targeting, free shots and forced disembark',()=>{
    const f=fixture({enemies:[{definitionId:'jaw',hp:300},{definitionId:'jaw',hp:300},{definitionId:'bug',hp:150}]});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),weapon:'item.r01.cluster_blaster'});
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),ammo:0});
    f.ecs.flush();
    const onFoot=automaticOrderPreview(f.game.snapshot());
    assert.deepEqual(onFoot.ids,[]);assert.equal(onFoot.entry,'auxiliary');assert.match(onFoot.text,/下车/);
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),secondaryGun:'item.r01.20mm'});
    f.ecs.flush();
    const before=f.game.snapshot();
    const [a,b]=before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.unitId);
    const auto=automaticOrderPreview(before);
    assert.equal(auto.entry,'secondary');assert.match(auto.text,/副炮.*1\/2.*不耗弹/);
    assert.deepEqual(auto.ids,[a]);assert.equal(auto.order.targetId,a);
    const first=f.turn(auto.order);assert.ok(first.ok,first.error);
    const group=automaticOrderPreview(first.snapshot);
    assert.deepEqual(group.ids,[a,b]);assert.equal(group.entry,'attack');assert.match(group.text,/测试技师.*攻击 → .+×2/);
    const second=f.turn(group.order);assert.ok(second.ok,second.error);
    assert.deepEqual(queuedAttackAims(second.snapshot)[1].ids,group.ids);
});

test('a dry automatic gun uses only the current driver’s working ammunition, with the real target and cost in its preview',()=>{
    const f=fixture({enemies:[{definitionId:'bug',hp:500},{definitionId:'tug',hp:500}]});
    const dry={...f.ecs.get(f.primaryTank,'vehicle'),ammo:0,loadedShells:{'shell.bore':2,'shell.disruptor':1}};
    f.ecs.set(f.primaryTank,'vehicle',dry);
    f.ecs.set(f.secondTank,'vehicle',{...f.ecs.get(f.secondTank,'vehicle'),ammo:0,loadedShells:{'shell.drowse':1}});
    f.ecs.flush();
    const before=f.game.snapshot();
    const [bug,tug]=before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.unitId);
    const plan=automaticOrderPreview(before);
    assert.deepEqual(plan.order,{type:'Attack',actorId:HERO,weapon:'main',shellId:'shell.bore',targetId:tug});
    assert.equal(plan.entry,'ammo');
    assert.deepEqual(plan.ids,[tug]);
    assert.match(plan.text,/钻壳弹.*钩尾拖轮.*2 → 1 发/);
    assert.deepEqual(f.game.snapshot(),before);
    const queued=f.turn(plan.order);assert.ok(queued.ok,queued.error);
    assert.deepEqual(queuedAttackAims(queued.snapshot)[0].ids,[tug]);
    assert.equal(f.ecs.get(f.primaryTank,'vehicle').loadedShells['shell.bore'],2);
    assert.equal(automaticBattleOrder(queued.snapshot).weapon,'personal');
    const next=f.turn({type:'Defend',actorId:mechanicId});assert.ok(next.ok,next.error);
    const other=automaticOrderPreview(next.snapshot);
    assert.equal(other.order.shellId,'shell.drowse');assert.deepEqual(other.ids,[bug]);
    assert.match(other.text,/测试格斗家.*安眠雾弹.*1 → 0 发/);
    const result=f.turn(other.order);assert.ok(result.ok,result.error);
    assert.deepEqual(f.ecs.get(f.primaryTank,'vehicle').loadedShells,{'shell.bore':1,'shell.disruptor':1});
    assert.equal(f.ecs.get(f.secondTank,'vehicle').loadedShells['shell.drowse']??0,0);
    for(const id of [f.primaryTank,f.secondTank])assert.equal(f.ecs.get(id,'vehicle').ammo,0);
});

test('automatic fallback takes one group shot after regular weapons run dry and never fires a broken main gun',()=>{
    const f=fixture({fighter:false,enemies:[{definitionId:'bug',hp:500},{definitionId:'ant',hp:400},{definitionId:'ant',hp:400}]});
    const base={...f.ecs.get(f.primaryTank,'vehicle'),ammo:0,loadedShells:{'shell.fragment':1,'shell.drowse':1}};
    const state=extra=>{
        f.ecs.set(f.primaryTank,'vehicle',{...base,...extra});
        f.ecs.flush();
        return f.game.snapshot();
    };
    const menu=new BattleMenu();
    const focus=s=>menu.view(s,true).entries[menu.initialCursor(s)];
    const full=state({ammo:1});
    assert.equal(automaticBattleOrder(full).weapon,'main');
    const aux=state({secondaryGun:'item.r01.20mm'});
    assert.equal(focus(aux).id,'secondary');
    assert.equal(automaticBattleOrder(aux).weapon,'secondary');
    const se=state({special:'item.missile',specialAmmo:2});
    assert.equal(automaticBattleOrder(se).weapon,'special');
    const broken=state({partDamage:{mainGun:'broken'}});
    assert.equal(focus(broken).id,'auxiliary');
    assert.match(focus(broken).hint,/乘降/);
    assert.equal(automaticBattleOrder(broken).type,'ChangeTravelMode');
    const active=state({});
    assert.equal(focus(active).id,'ammo');
    menu.choose('ammo',active,true);
    assert.equal(focus(active).id,'shell.fragment');
    const plan=automaticOrderPreview(active);
    assert.equal(plan.order.shellId,'shell.fragment');
    assert.match(plan.text,/破片弹.*×2.*1 → 0 发/);
    const ids=active.ecs.entities.filter(e=>e.components.battleUnit?.definitionId==='ant').map(e=>e.components.battleUnit.unitId);
    assert.deepEqual(plan.ids,ids);
    menu.choose('shell.fragment',active,true);
    assert.deepEqual(menu.targetPreview(focus(active).id,active).ids,ids);
    assert.ok(f.turn(plan.order).ok);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const after=f.ecs.get(f.primaryTank,'vehicle');
    assert.deepEqual(after.loadedShells,{'shell.drowse':1});assert.equal(after.ammo,0);
});

test('vehicle weapon ranges match manual and automatic targeting and spend one round per attack',()=>{
    for (const {slot, template, scope, count, specialAmmo} of [
        {slot:'secondary',template:'item.r01.20mm',scope:'单体',count:1,specialAmmo:0},
        {slot:'secondary',template:'item.dune.twin_gun',scope:'同组全体',count:2,specialAmmo:0},
        {slot:'special',template:'item.fc.58',scope:'敌方全体',count:3,specialAmmo:2},
        {slot:'secondary',template:'item.fc.73',scope:'同组全体',count:2,specialAmmo:0},
        {slot:'special',template:'item.fc.62',scope:'敌方全体',count:3,specialAmmo:4},
        {slot:'special',template:'item.fc.64',scope:'同组全体',count:2,specialAmmo:16},
        {slot:'special',template:'item.fc.5c',scope:'单体',count:1,specialAmmo:2},
        {slot:'special',template:'item.fc.63',scope:'同组全体',count:2,specialAmmo:2},
    ]) {
        const f = fixture({fighter:false,enemies:[
            {definitionId:'jaw',hp:105},{definitionId:'jaw',hp:105},{definitionId:'bug',hp:27},
        ]});
        f.ecs.set(f.primaryTank,'vehicle',{
            ...f.ecs.get(f.primaryTank,'vehicle'), ammo:0, specialAmmo,
            engine:'item.fc.90',
            secondaryGun:slot==='secondary' ? template : null,
            special:slot==='special' ? template : null,
        });
        f.ecs.flush();
        const before = f.game.snapshot();
        const enemies = before.ecs.entities.flatMap(e=>e.components.battleUnit?.side==='enemy' ? [e.components.battleUnit.unitId] : []);
        const intended = enemies.slice(0,count);
        const menu = new BattleMenu();
        menu.observe(before);
        assert.match(menu.view(before,true).entries.find(row=>row.id===slot).hint,new RegExp(scope));
        assert.deepEqual(automaticOrderPreview(before).ids,intended);
        assert.equal(menu.choose(slot,before,true),null);
        const rows = menu.view(before,true).entries;
        assert.deepEqual(menu.targetPreview(rows[0].id,before).ids,intended);
        if (count===3) assert.deepEqual(rows.map(row=>row.label),['敌方全体 ×3','返回']);
        const queued = f.turn(menu.choose(menu.targetForEntry(rows[0].id,before),before,true));
        assert.ok(queued.ok,queued.error);
        assert.deepEqual(queuedAttackAims(queued.snapshot)[0].ids,intended);
        assert.equal(f.ecs.get(f.primaryTank,'vehicle').specialAmmo,specialAmmo);
        const round = f.turn({type:'Defend',actorId:mechanicId});
        assert.ok(round.ok,round.error);
        const shots = round.events.filter(e=>e.data.actorId===HERO && e.data.weapon===slot);
        assert.deepEqual(shots.map(e=>e.data.targetId),intended);
        assert.deepEqual(shots.map(e=>e.data.kind),['attack',...Array(count-1).fill('splash')]);
        assert.equal(round.snapshot.battle.practice?.[HERO]?.driving??0,shots.some(e=>e.data.damage>0)?4:0);
        assert.equal(f.ecs.get(f.primaryTank,'vehicle').ammo,0);
        assert.equal(f.ecs.get(f.primaryTank,'vehicle').specialAmmo,slot==='special' ? specialAmmo-1 : 0);
        assert.ok(shots.slice(1).every(e=>e.data.specialAmmoAfter===undefined));
        assert.ok(shots.every(e=>e.data.auxiliaryId===template));
        const name=require('../.logic-build/content/definitions/ChapterItems').chapterItems[template].name;
        assert.ok(shots.every(e=>e.data.actionName===name && e.data.text.includes(name)));
        // Move the first actual hit through the salvo, including a complete miss.
        for(let first=0;first<=count;first++){
            const p=new BattlePlayback();
            p.observe(before);p.skip();p.takeSounds();
            p.observe(round.snapshot,shots.map((e,i)=>({...e,data:{...e.data,miss:i<first}})));
            const launch=slot==='special'?120:100;
            p.advance(launch-1);
            assert.deepEqual(p.takeSounds(),[]);
            p.advance(1);
            const [fire,extra,contact]=({
                'item.r01.20mm':['burstShot',['burstShot','burstShot'],'impact'],
                'item.dune.twin_gun':['burstShot',['burstShot'],'impact'],
                'item.fc.58':['launcher',['rocketFire'],'cannonImpact'],
                'item.fc.73':['discharge',Array(4).fill('discharge'),null],
                'item.fc.62':['discharge',Array(4).fill('discharge'),null],
                'item.fc.64':['rocketFire',[],'groundImpact'],
                'item.fc.5c':['guidance',[],'interceptHit'],
                'item.fc.63':['guidance',[],'interceptHit'],
            })[template];
            assert.deepEqual(p.takeSounds(),[fire]);
            p.advance(cueImpact(p.current)-launch-1);
            assert.deepEqual(p.takeSounds(),extra);
            p.advance(1);
            for(let i=0;i<count;i++){
                if(i)p.advance(0);
                assert.equal(p.current.targetId,intended[i]);
                assert.deepEqual(p.takeSounds(),i===first&&contact?[contact]:[]);
                p.advanceAction();
            }
        }
    }
});

test('an all-enemy foot weapon can be aimed by clicking any living enemy',()=>{
    const f = fixture({enemies:[{definitionId:'jaw',hp:105},{definitionId:'bug',hp:27}]});
    const fighter = f.ecs.query('partyMember').find(entity=>f.ecs.get(entity,'partyMember').role==='fighter');
    f.ecs.set(fighter,'driver',{...f.ecs.get(fighter,'driver'),mode:'walk'});
    f.ecs.set(fighter,'actor',{...f.ecs.get(fighter,'actor'),weapon:'item.fc.3f'});
    refreshBattleParty(f.ecs,f.game.state.battle);
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const before = f.game.snapshot();
    const [jaw,bug] = before.ecs.entities.flatMap(e=>e.components.battleUnit?.side==='enemy' ? [e.components.battleUnit.unitId] : []);
    const menu = new BattleMenu();
    menu.observe(before);
    assert.match(menu.view(before,true).entries[0].hint,/迫击炮.*敌方全体/);
    menu.choose('attack',before,true);
    assert.equal(menu.choose('enemy:missing',before,true),null);
    const action = menu.choose(`enemy:${bug}`,before,true);
    assert.equal(action.targetId,bug);
    const round = f.turn(action);
    assert.ok(round.ok,round.error);
    const impacts = round.events.filter(e=>e.data.actorId===fighterId && e.data.weapon==='personal');
    assert.deepEqual(impacts.map(e=>[e.data.kind,e.data.targetId]),[['attack',bug],['splash',jaw]]);
});

test('the reusable spray can cleanse acid in two battle rounds from one inventory instance',()=>{
    const f = fixture({fighter:false,supplies:['item.fc.ad']});
    const itemCount = () => f.ecs.get(f.inventory,'inventory').items.filter(item=>item.templateId==='item.fc.ad').length;
    for (let use=0;use<2;use++) {
        f.ecs.set(f.hero,'actor',{...f.ecs.get(f.hero,'actor'),corrosion:2});
        f.ecs.flush();
        assert.ok(f.turn({type:'Item',actorId:HERO,itemId:'spray'}).ok);
        const result = f.turn({type:'Defend',actorId:mechanicId});
        assert.ok(result.ok,result.error);
        assert.ok(result.events.some(e=>e.data.kind==='cleanse' && e.data.actionName==='喷雾剂'));
        assert.equal(f.ecs.get(f.hero,'actor').corrosion,undefined);
        assert.equal(itemCount(),1);
    }
});

test('revising a party round remembers each actor, shell and exact target until the round ends',()=>{
    const f=fixture({enemies:[{definitionId:'bug',hp:150},{definitionId:'jaw',hp:300},{definitionId:'jaw',hp:300}]});
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),loadedShells:{'shell.fragment':1,'shell.bore':2}});
    f.ecs.flush();
    const menu=new BattleMenu(true);
    let snapshot=f.game.snapshot();
    const start=snapshot;
    menu.observe(snapshot);
    const turn=action=>{
        const result=f.turn(action);assert.ok(result.ok,result.error);
        snapshot=result.snapshot;menu.observe(snapshot,result.events);
    };
    const choose=id=>menu.choose(id,snapshot,true);
    const focus=()=>menu.view(snapshot,true).entries[menu.cursorForPage(snapshot)]?.id;
    const enemies=snapshot.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit);
    const target=enemies[2].unitId;
    turn({type:'Attack',actorId:HERO,weapon:'main',shellId:'shell.bore',targetId:target});
    turn({type:'Defend',actorId:mechanicId});
    turn(choose('back'));turn(choose('back'));
    assert.equal(focus(),'ammo');
    choose(focus());assert.equal(focus(),'shell.bore');
    choose(focus());assert.equal(focus(),'enemy:'+enemies[1].unitId);
    assert.deepEqual(menu.targetPreview(focus(),snapshot).ids,[target]);
    assert.equal(menu.targetForEntry(focus(),snapshot),'enemy:'+target);
    choose('back');choose('back');
    assert.deepEqual(snapshot.ecs,start.ecs);assert.deepEqual(snapshot.random,start.random);
    turn({type:'Defend',actorId:HERO});
    assert.equal(focus(),'auxiliary');choose(focus());assert.equal(focus(),'defend');
    choose(focus());turn(choose('confirm'));
    turn({type:'Defend',actorId:fighterId});
    assert.equal(snapshot.battle.round,1);
    assert.equal(focus(),'main','a withdrawn shot is not an executed weapon preference');
    choose(focus());assert.equal(focus(),'enemy:'+enemies[0].unitId);
    assert.equal(f.ecs.get(f.primaryTank,'vehicle').loadedShells['shell.bore'],2);
});

test('reopening a withdrawn vehicle supply restores the chosen driver and skips invalid recipients',()=>{
    const f=fixture({heroHp:35,supplies:['item.heal','item.repair']});
    const menu=new BattleMenu(true);
    const start=f.game.snapshot();menu.observe(start);
    const queued=f.turn({type:'Item',actorId:HERO,itemId:'repair',targetId:fighterId});
    assert.ok(queued.ok,queued.error);menu.observe(queued.snapshot);
    const undo=f.turn(menu.choose('back',queued.snapshot,true));
    assert.ok(undo.ok,undo.error);const s=undo.snapshot;menu.observe(s);
    const focused=state=>menu.view(state,true).entries[menu.cursorForPage(state)]?.id;
    assert.equal(focused(s),'items');
    menu.choose('items',s,true);assert.equal(focused(s),'repair');
    menu.choose('repair',s,true);assert.equal(focused(s),'ally:'+fighterId);
    const disabled=structuredClone(s);
    disabled.ecs.entities.find(e=>e.components.identity?.persistentId===fighterId).components.driver.mode='walk';
    assert.equal(focused(disabled),'ally:'+HERO);
    menu.choose('back',s,true);menu.choose('heal',s,true);
    assert.equal(focused(s),'ally:'+HERO,'different items choose a fresh recipient');
    assert.deepEqual(f.game.snapshot().ecs,start.ecs);
});

test('queued aim distinguishes a single enemy from its group, tracks the shooter and clears on undo',()=>{
    const f=fixture({enemies:[{definitionId:'jaw',hp:300},{definitionId:'jaw',hp:300},{definitionId:'bug',hp:150}]});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),weapon:'item.r01.cluster_blaster'});
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),loadedShells:{'shell.fragment':2}});
    f.ecs.flush();
    const menu=new BattleMenu(true);
    const [a,b]=f.game.snapshot().ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit);
    const shot={type:'Attack',weapon:'main',actorId:HERO,targetId:b.unitId};
    const commit=action=>{
        const r=f.turn(action);assert.ok(r.ok,r.error);menu.observe(r.snapshot,r.events);return r.snapshot;
    };
    const first=commit(shot);
    const aim=queuedAttackAims(first);
    assert.deepEqual(aim.map(p=>[p.actorId,p.label,p.ids]),[[HERO,b.name+' 2/2',[b.unitId]]]);
    const second=commit({...shot,actorId:mechanicId,weapon:'personal'});
    assert.deepEqual(queuedAttackAims(second),[...aim,{actorId:mechanicId,name:'测试技师',ids:[a.unitId,b.unitId],label:b.name+'×2'}]);
    const undo=s=>commit(menu.choose('back',s,true));
    const restored=undo(second);
    assert.deepEqual(queuedAttackAims(restored),aim);
    assert.deepEqual(queuedAttackAims(undo(restored)),[]);
    const shell=commit({...shot,shellId:'shell.fragment'});
    assert.deepEqual(queuedAttackAims(shell)[0].ids,[a.unitId,b.unitId]);
    assert.equal(f.ecs.get(f.primaryTank,'vehicle').loadedShells['shell.fragment'],2);
    const partial=structuredClone(shell);
    partial.ecs.entities.find(e=>e.components.battleUnit?.unitId===a.unitId).components.battleUnit.hp=0;
    assert.deepEqual(queuedAttackAims(partial)[0].ids,[b.unitId]);
    assert.equal(queuedAttackAims(partial)[0].label,b.name);
    const outcome=structuredClone(shell);
    outcome.battle.phase='result';assert.deepEqual(queuedAttackAims(outcome),[]);
});

test('manual orders remember only executed shots and keep target cursors separate for each crew member',()=>{
    const f=fixture({enemies:[{definitionId:'jaw',hp:300},{definitionId:'jaw',hp:300}]});
    f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),secondaryGun:'item.r01.20mm'});
    f.ecs.flush();
    const menu=new BattleMenu(true);
    let s=f.game.snapshot();
    menu.observe(s);
    const [a,b]=s.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.unitId);
    const choose=action=>{
        const turn=f.turn(action);assert.ok(turn.ok,turn.error);
        s=turn.snapshot;menu.observe(s,turn.events);
    };
    const cursor=()=>menu.view(s,true).entries[menu.initialCursor(s)].id;
    choose({type:'Attack',weapon:'secondary',actorId:HERO,targetId:b});
    assert.equal(cursor(),'attack');
    choose({type:'Attack',weapon:'personal',actorId:mechanicId,targetId:a});
    choose({type:'Attack',weapon:'main',actorId:fighterId,targetId:a});
    assert.equal(s.battle.activeMemberId,HERO);
    assert.equal(cursor(),'secondary');
    menu.choose(cursor(),s,true);
    assert.equal(menu.targetForEntry(cursor(),s),'enemy:'+b);
    menu.choose('back',s,true);
    choose({type:'Attack',weapon:'main',actorId:HERO,targetId:a});
    assert.equal(cursor(),'attack');
    menu.choose(cursor(),s,true);
    assert.equal(menu.targetForEntry(cursor(),s),'enemy:'+a);
    menu.choose('back',s,true);
    choose(menu.choose('back',s,true));
    assert.equal(cursor(),'secondary','an undone shot does not overwrite the last volley');
    const revision=()=>menu.view(s,true).entries[menu.cursorForPage(s)].id;
    assert.equal(revision(),'main','reselecting the withdrawn order opens the main gun');
    menu.choose('main',s,true);
    assert.equal(menu.targetForEntry(revision(),s),'enemy:'+a);
    menu.choose('back',s,true);menu.choose('secondary',s,true);
    assert.equal(menu.targetForEntry(revision(),s),'enemy:'+b,'switching weapons restores the last executed target');
    menu.choose('back',s,true);
    const changed=structuredClone(s);
    changed.ecs.entities.find(e=>e.components.battleUnit?.unitId===b).components.battleUnit.hp=0;
    s=changed;
    menu.choose('secondary',s,true);
    assert.equal(menu.targetForEntry(cursor(),s),'enemy:'+a);
    menu.choose('back',s,true);
    const tank=s.ecs.entities.find(e=>e.components.identity?.persistentId==='vehicle.first').components.vehicle;
    tank.partDamage={secondaryGun:'broken'};
    assert.equal(cursor(),'main','a broken armament is not restored');
    delete tank.partDamage;
    s.battle.id='battle.next';menu.observe(s);
    assert.equal(cursor(),'main','new battles start without the previous encounter selection');
});

const crewArt = {
    hero: require('../assets/resources/gameplay/v1/hero-animations.json'),
    tank: require('../assets/resources/gameplay/v1/tank-animations.json'),
    monsters: require('../assets/resources/gameplay/v1/monsters-animations.json'),
    battle: require('../assets/resources/gameplay/v1/battle-data.json'),
    textures: {companions: true},
};
const tankParts = frame => frame.sprites.filter(sprite => sprite.texture === 'tank-battle-atlas');
function armedCrew({walk = false, third = false} = {}) {
    const f = fixture();
    const outfitted = {...f.ecs.get(f.secondTank, 'vehicle'),
        mainGun: 'item.r01.long_cannon', secondaryGun: 'item.r01.20mm'};
    f.ecs.set(f.secondTank, 'vehicle', outfitted);
    if (third) {
        const vehicleId = 'vehicle.test.tech';
        f.ecs.create({identity:{persistentId:vehicleId,kind:'vehicle',templateId:vehicleId},
            position:f.ecs.get(f.mechanic, 'position'), vehicle:{...outfitted}});
        f.ecs.set(f.mechanic, 'driver', {...f.ecs.get(f.mechanic, 'driver'), vehicleId, mode:'drive'});
    }
    if (walk) f.ecs.set(f.hero, 'driver', {...f.ecs.get(f.hero, 'driver'), mode: 'walk'});
    f.ecs.flush();
    refreshBattleParty(f.ecs, f.game.state.battle);
    const snapshot = f.game.snapshot();
    const p = new BattlePlayback();
    p.observe(snapshot); p.skip();
    const targetId = f.target();
    const scene = (s = snapshot) => composeBattleScene(crewArt, s, p, 1000, targetId);
    return { f, snapshot, p, scene };
}

test('phone formations keep all three hulls, names and target arrows in their own rows',()=>{
    const { f, snapshot, p } = armedCrew({third:true});
    const frame=composeBattleScene(crewArt,snapshot,p,1000,'',[f.target(),mechanicId],true);
    const hulls=tankParts(frame).filter(part=>part.frame.x===crewArt.tank.meta.battleAssembly.chassis.frame.x
        && part.frame.y===crewArt.tank.meta.battleAssembly.chassis.frame.y);
    assert.equal(hulls.length,3);
    const names=frame.texts.filter(t=>t.size===22);
    assert.equal(names.length,3);
    assert.equal(names[1].text,'→ 测试技师');
    hulls.forEach((hull,index)=>{
        const slot=battlePartySlot(index,true,3), name=names[index];
        assert.ok(hull.x>=slot.left && hull.x+hull.w<=slot.right);
        assert.ok(hull.y>=slot.y-slot.height/2 && hull.y+hull.h<name.y-name.size/2);
        assert.ok(name.y+name.size/2<=slot.y+slot.height/2);
        if(index) assert.ok(names[index-1].y+names[index-1].size/2<hull.y);
    });
    const enemy=frame.sprites.find(sprite=>sprite.enemyId===f.target());
    const pointer=frame.over.filter(s=>s.color==='#fff0ac');
    assert.equal(pointer.length,5);
    for(const row of pointer){
        assert.equal(row.x+row.w/2,enemy.x+enemy.w/2);
        assert.ok(row.y+row.h<=enemy.y && row.y>=-135);
    }
});

test('shared insect art stays distinguishable and enemy groups fit the phone battlefield',()=>{
    const {encounterTables}=require('../.logic-build/content/definitions/BattleDefinition');
    const art={monsters:{monsters:[...crewArt.monsters.monsters,
        {id:'r03_windlock_keeper',texture:'keeper',frames:[{rect:{x:0,y:0,width:192,height:128}}]}]}};
    for(const {enemies} of Object.values(encounterTables).flat()){
        const slots=enemies.map((id,i)=>{
            const slot=battleEnemySlot(enemies.length,i,true), pose=monsterPose(art,id);
            const w=Math.max(180,Math.round(pose.rect.width*pose.scale)),h=Math.max(132,Math.round(pose.rect.height*pose.scale));
            assert.ok(slot.x-w/2>=160 && slot.x+w/2<550 && slot.y-h-48>=-135 && slot.y<=535,id);
            return {top:slot.y-h,bottom:slot.y};
        });
        for(let i=1;i<slots.length;i++) assert.ok(slots[i-1].bottom<slots[i].top,enemies.join(','));
    }
    for(let i=0;i<4;i++) {
        const hunter=monsterPose(art,'pine_runner',i), bug=monsterPose(art,'bug',i);
        assert.deepEqual(hunter.rect,bug.rect);
        assert.notEqual(hunter.tint,bug.tint);
    }
});

test('a crew cannon animates its own long barrel, ammunition and hit without firing the leader’s gun', () => {
    const { f, snapshot, p, scene } = armedCrew();
    const art = crewArt.tank.meta.battleAssembly, gun = art.parts['item.r01.long_cannon'];
    const idle = tankParts(scene());
    const starter = art.vehicles['vehicle.reclaimed_tank'].parts['item.first_main_gun'];
    assert.deepEqual(idle.map(part=>part.frame), [art.chassis.frame, starter.frame,
        art.chassis.frame, gun.frame, art.parts['item.r01.20mm'].frame]);
    assert.equal(idle[0].w, idle[2].w);
    assert.ok(idle[0].y + idle[0].h < idle[2].y && idle[2].y + idle[2].h < 400);
    for (const actorId of [HERO, mechanicId]) assert.ok(f.turn({type:'Defend', actorId}).ok);
    const turn = f.turn({type:'Attack', actorId:fighterId, weapon:'main', targetId:f.target()});
    const shot = turn.events.find(e => e.data.kind==='attack' && e.data.actorId===fighterId);
    assert.ok(shot);
    p.observe(turn.snapshot, [shot]); p.advance(0);
    assert.deepEqual(p.takeSounds(), ['cannon']);
    assert.deepEqual([p.partyAmmo[HERO].main, p.partyAmmo[fighterId].main], [12, 6]);
    const firing = scene(turn.snapshot), parts = tankParts(firing);
    assert.deepEqual(parts.slice(0, 2), idle.slice(0, 2));
    const flash = firing.sprites.find(s=>s.frame===crewArt.battle.effects.shots.muzzle);
    assert.ok(Math.abs(flash.x + flash.w-flash.w/flash.frame.w - parts[3].x - (gun.muzzle.x-gun.x)*art.viewport.w/320) <= 1);
    assert.ok(Math.abs(flash.y + flash.h/2 - parts[3].y - (gun.muzzle.y-gun.y)*art.viewport.h/180) <= 1);
    p.advance(CANNON_FLIGHT_MS - 1);
    assert.ok(scene(turn.snapshot).sprites.some(sprite=>sprite.frame===crewArt.battle.effects.shots.shell));
    p.advance(1);
    assert.ok(scene(turn.snapshot).sprites.some(sprite=>sprite.texture==='battle-effects'));
    assert.equal(shot.data.mainGunId,'item.r01.long_cannon');
    assert.deepEqual(p.takeSounds(), ['cannonImpact']);
    assert.equal(snapshot.ecs.entities.find(e=>e.components.identity?.persistentId==='vehicle.test.party').components.vehicle.ammo, 7);
});

test('three deployed vehicle models draw their own hulls and share no weapon frame', () => {
    const {f,snapshot} = armedCrew({third:true});
    const state = structuredClone(snapshot);
    const art = crewArt.tank.meta.battleAssembly;
    const modelIds = ['vehicle.reclaimed_tank','vehicle.workshop.sandlark','vehicle.workshop.stonework'];
    const weapon = 'item.r01.long_cannon';
    const get = id => state.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    for (const [i,actorId] of [HERO,mechanicId,fighterId].entries()) {
        const tank = get(get(actorId).driver.vehicleId);
        tank.identity.templateId=modelIds[i];
        Object.assign(tank.vehicle,{mainGun:weapon,secondaryGun:null,special:null});
    }
    const p = new BattlePlayback();
    p.observe(state);p.skip();
    const scene = () => composeBattleScene(crewArt,state,p,1000,f.target());
    const idle = tankParts(scene());
    assert.deepEqual(idle.map(layer=>layer.frame),modelIds.flatMap(id=>{
        const model = art.vehicles[id];
        return [(model.chassis ?? art.chassis).frame,model.parts[weapon].frame];
    }));
    p.observe(state,[{type:'BattleActionResolved',data:{
        battleId:state.battle.id,kind:'attack',actorId:mechanicId,targetId:f.target(),weapon:'main',effect:'shell',damage:1,
    }}]);
    p.advance(100);
    const fired = tankParts(scene());
    assert.deepEqual(fired.slice(0,2),idle.slice(0,2));
    assert.deepEqual(fired.slice(4),idle.slice(4));
    const recoil = fired[2].x-idle[2].x;
    assert.ok(recoil>0);
    // The integral turret and fitted main gun recoil together.
    for (const i of [2,3]) {
        assert.equal(fired[i].frame,idle[i].frame);
        assert.equal(fired[i].x-idle[i].x,recoil);
        assert.equal(fired[i].y,idle[i].y);
    }
});

test('a mounted ally fires the 07 autocannon in a burst while the leader stays on foot', () => {
    const { f, p, scene } = armedCrew({walk:true});
    for (const actorId of [HERO, mechanicId]) assert.ok(f.turn({type:'Defend', actorId}).ok);
    const turn = f.turn({type:'Attack', actorId:fighterId, weapon:'secondary', targetId:f.target()});
    const shot = turn.events.find(e => e.data.kind==='attack' && e.data.actorId===fighterId);
    assert.ok(shot);
    p.observe(turn.snapshot, [shot]);
    for (const delay of [100, 55, 55]) {
        p.advance(delay);
        const frame = scene(turn.snapshot), layers = tankParts(frame);
        assert.equal(layers.length, 3);
        assert.ok(frame.sprites.some(sprite => sprite.texture==='hero-atlas'));
        const flash = frame.sprites.find(s=>s.frame===crewArt.battle.effects.shots.spark), roof = layers[2];
        assert.ok(flash && Math.abs(flash.x + flash.w - flash.w/flash.frame.w - roof.x) <= 8 && Math.abs(flash.y - roof.y) <= 6);
    }
    assert.deepEqual(p.takeSounds(), ['burstShot','burstShot','burstShot']);
    assert.equal(p.partyAmmo[fighterId].main, 7);
});

test('companion armor contact is timed, localized and reported once even in reduced motion', () => {
    for (const reducedMotion of [false,true]) {
        const { f, p, scene, snapshot } = armedCrew();
        p.reducedMotion = reducedMotion;
        const event = {type:'BattleActionResolved',data:{battleId:snapshot.battle.id, kind:'attack',
            actorId:f.target(), targetId:fighterId, effect:'shot', vehicleImpact:'hull',
            damage:42, spDamage:40, hpDamage:2, sp:0, hp:48, mainGunBroken:true}};
        p.observe(snapshot, [event]); p.advance(299);
        const before = scene(), idle = tankParts(before);
        assert.deepEqual(before.texts, []);
        assert.equal(p.partySp[fighterId], 40);
        p.advance(1);
        const hit = scene(), layers = tankParts(hit);
        assert.deepEqual(hit.texts.map(t=>t.text), ['装甲击穿  −40 SP', '乘员 −2 HP', '主炮损坏']);
        assert.ok(hit.texts.every(t=>t.y>270 && t.y<390 && t.x<720));
        assert.ok(hit.over.some(m=>m.color==='#fff5cf' && m.y>305));
        assert.deepEqual(layers.slice(0,2), idle.slice(0,2));
        for (let i=2; i<5; i++) assert.equal(layers[i].x-idle[i].x, reducedMotion ? 0 : 16);
        assert.deepEqual([p.partySp[fighterId],p.partyHp[fighterId],p.sp,p.hp], [0,48,20,80]);
        assert.deepEqual(p.takeSounds(), ['enemy','hull']);
        const box = hit.over.find(s=>s.color==='#080c16');
        assert.ok(box && hit.texts.every(t=>t.y>box.y && t.y<box.y+box.h));
        p.advance(110);
        assert.deepEqual(scene().texts, hit.texts, 'the readout holds steady through hull recoil');
    }
});

test('three armed vehicles fit the battlefield and retreat as a formation without reviving a fallen crew member', () => {
    const { snapshot, p, scene } = armedCrew({third:true});
    const home = tankParts(scene());
    assert.equal(home.length, 8);
    const hulls = home.filter(s=>s.frame===crewArt.tank.meta.battleAssembly.chassis.frame).sort((a,b)=>a.y-b.y);
    assert.equal(hulls.length, 3);
    assert.ok(hulls.every((h,i)=>h.y>0 && h.y+h.h < (hulls[i+1]?.y ?? 400)));
    p.partyHp[mechanicId] = 0;
    p.observe(snapshot, [{type:'BattleActionResolved',data:{battleId:snapshot.battle.id,kind:'flee',actorId:HERO,success:true}}]);
    p.advance(180);
    const moving = tankParts(scene());
    moving.forEach((part,i)=>{
        assert.equal(part.x-home[i].x,90);
        assert.equal(part.alpha===0, i>=2 && i<5);
    });
});

test('three members queue separate mounted and foot actions and then commit one shared round', () => {
    const f = fixture({ enemies: [{definitionId: 'jaw', hp: 105}, {definitionId: 'jaw', hp: 105}] });
    let s = f.game.snapshot();
    const { partyIds } = s.battle;
    assert.deepEqual(partyIds, [HERO, mechanicId, fighterId]);
    assert.equal(s.battle.activeMemberId, HERO);
    const menu = new BattleMenu(true);
    menu.observe(s);
    assert.match(menu.view(s, true).heading, /主角.*战车指令/);
    const first = { type: 'Attack', weapon: 'main', targetId: f.target(), actorId: HERO };
    assert.equal(f.turn(first).ok, true);
    s = f.game.snapshot();
    assert.equal(s.battle.round, 0);
    assert.equal(s.battle.activeMemberId, mechanicId);
    assert.equal(f.turn(first).ok, false);
    assert.deepEqual(f.game.snapshot(), s);
    menu.observe(s);
    assert.match(menu.view(s, true).heading, /测试技师.*步战指令/);
    const projection = new BattlePlayback();
    projection.observe(s); projection.skip();
    const art = { frames: {}, animations: {} };
    const drawn = composeBattleScene({ hero: art, tank: art, monsters: { monsters: [] } }, s, projection, 0, '');
    assert.deepEqual(drawn.sprites.map(sprite => sprite.texture), ['tank-battle-atlas', 'hero-atlas', 'tank-battle-atlas']);
    assert.ok(drawn.texts.some(label => label.text === '▸ 测试技师'));
    const labels = drawn.over.filter(rect=>rect.h===26 && rect.color==='#080c16');
    assert.equal(labels.length,3);
    for (const box of labels) {
        assert.ok(box.x>=526 && box.x+box.w<=708, 'nameplates leave clearance before the longest main gun');
        assert.ok(drawn.texts.some(t=>t.x===box.x+box.w/2 && t.y-t.size/3===box.y+box.h/2));
    }
    menu.choose('attack', s, true);
    const onFoot = menu.choose('enemy:' + f.target(), s, true);
    assert.equal(onFoot.actorId, mechanicId);
    assert.equal(onFoot.weapon, 'personal');
    assert.equal(f.turn(onFoot).ok, true);
    assert.equal(f.game.snapshot().battle.activeMemberId, fighterId);
    assert.equal(f.ecs.get(f.primaryTank, 'vehicle').ammo, 12);
    const result = f.turn({ type: 'Attack', weapon: 'main', targetId: f.target(), actorId: fighterId });
    assert.equal(result.snapshot.battle.round, 1);
    assert.equal(result.snapshot.battle.activeMemberId, HERO);
    assert.equal(result.snapshot.battle.queuedActions, undefined);
    projection.observe(result.snapshot,result.events);
    assert.equal(projection.busy,true);
    const playing = composeBattleScene({ hero: art, tank: art, monsters: { monsters: [] } }, result.snapshot, projection, 0, '');
    assert.ok(!playing.texts.some(label=>label.text.includes('测试技师')), 'nameplates leave the stage during combat');
    assert.equal(f.ecs.get(f.primaryTank, 'vehicle').ammo, 11);
    assert.equal(f.ecs.get(f.secondTank, 'vehicle').ammo, 6);
    const rounds = () => [projection.partyAmmo[HERO].main,projection.partyAmmo[fighterId].main];
    assert.deepEqual(rounds(),[12,7]);
    const shots = [];
    while (projection.busy) {
        projection.advance(1);
        if (projection.current?.weapon === 'main') shots.push(rounds());
        projection.advanceAction();
        if (projection.current) projection.advanceAction();
    }
    assert.deepEqual(shots,[[12,6],[11,6]]);
    const attack = result.events.filter(event => event.data.kind === 'attack' && partyIds.includes(event.data.actorId));
    assert.deepEqual(attack.map(event => [event.data.actorId, event.data.weapon]), [
        [mechanicId, 'personal'], [fighterId, 'main'], [HERO, 'main'],
    ]);
});

test('disembarking a second driver changes only their own displayed mode and health',()=>{
    const f = fixture(), p = new BattlePlayback();
    p.observe(f.game.snapshot());p.skip();
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.ok(f.turn({type:'Defend',actorId:mechanicId}).ok);
    const result=f.turn({type:'ChangeTravelMode',mode:'walk',actorId:fighterId});
    assert.equal(result.ok,true,result.error);
    p.observe(result.snapshot,result.events);
    while (p.busy && p.current?.kind !== 'disembark') p.advance(100);
    assert.equal(p.current?.actorId,fighterId);
    const hp=p.hp,sp=p.sp;
    const frame=()=>composeBattleScene(crewArt,result.snapshot,p,1000,f.target());
    const bodies=()=>tankParts(frame()).filter(sprite=>sprite.frame===crewArt.tank.meta.battleAssembly.chassis.frame);
    assert.equal(bodies().length,2,'a queued dismount must not hide the tank before playback');
    assert.equal(frame().sprites.filter(sprite=>sprite.texture==='companions').length,1);
    p.advanceAction();
    assert.equal(bodies().length,1);
    assert.deepEqual(frame().sprites.filter(sprite=>sprite.texture==='companions').map(sprite=>sprite.frame.y),[0,32]);
    assert.equal(p.partyMode[fighterId],'walk');assert.equal(p.mode,'drive');
    assert.equal(p.hp,hp);assert.equal(p.sp,sp);
});

test('a later foot group attack keeps its intended enemy type when an ally kills the group’s representative', () => {
    const f = fixture({ fighter:false,battleSeed:20000,enemies:[
        {definitionId:'ant',hp:1},{definitionId:'bug',hp:27},{definitionId:'ant',hp:22},
    ] });
    const [first, unrelated, survivor] = f.ecs.query('battleEnemy').map(entity=>f.ecs.get(entity,'battleUnit'));
    f.ecs.set(f.hero,'battleUnit',{...f.ecs.get(f.hero,'battleUnit'),speed:99});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),weapon:'item.r01.cluster_blaster'});
    f.ecs.flush();
    const firstAction=f.turn({type:'Attack',actorId:HERO,targetId:first.unitId,weapon:'main'});
    assert.equal(firstAction.snapshot.battle.round,0);
    const sequence=f.turn({type:'Attack',actorId:mechanicId,targetId:first.unitId,weapon:'personal'});
    assert.ok(sequence.ok,sequence.error);
    assert.ok(sequence.events.some(event=>event.data.actorId===HERO && event.data.targetId===first.unitId && event.data.defeated));
    const shots=sequence.events.filter(event=>event.data.actorId===mechanicId && event.data.weapon==='personal');
    assert.deepEqual(shots.map(event=>event.data.targetId),[survivor.unitId]);
    const remaining=sequence.snapshot.ecs.entities.find(entry=>entry.components.battleUnit?.unitId===unrelated.unitId);
    assert.equal(remaining.components.battleUnit.hp,unrelated.hp);
});

test('the leader may fall while a living companion takes another turn and only full defeat ends battle', () => {
    const f = fixture({ fighter: false, heroHp: 1, heroSp: 0, battleSeed: 2000 });
    const initial = f.game.snapshot();
    const playback = new BattlePlayback();
    playback.observe(initial); playback.skip();
    assert.equal(f.turn({ type: 'Defend', actorId: HERO }).ok, true);
    const lostLeader = f.turn({ type: 'Defend', actorId: mechanicId });
    assert.ok(lostLeader.events.some(event => event.data.targetId === HERO && event.data.defeated));
    assert.equal(lostLeader.snapshot.battle.outcome, null);
    assert.equal(lostLeader.snapshot.battle.activeMemberId, mechanicId);
    playback.observe(lostLeader.snapshot, lostLeader.events); playback.skip();
    assert.equal(playback.hp, 0);
    assert.equal(playback.partyHp[mechanicId], 50);
    f.ecs.set(f.mechanic, 'actor', { ...f.ecs.get(f.mechanic, 'actor'), hp: 1 });
    f.ecs.flush();
    f.game.state.random.battle = 2000;
    const defeat = f.turn({ type: 'Defend', actorId: mechanicId });
    assert.equal(defeat.snapshot.battle.outcome, 'defeat');
    assert.equal(f.ecs.get(f.mechanic, 'partyMember').recovery, 'down');
    finishBattle(f.ecs, f.game.state);
    assert.deepEqual(f.ecs.query('battleUnit'), []);
    assert.equal(f.ecs.get(f.mechanic, 'actor').hp, 0);
});

test('each member can use only their own personal items, even while another use is queued', () => {
    const f = fixture({ fighter: false, heroHp: 40, supplies: ['item.heal'] });
    const first = f.turn({ type: 'Item', itemId: 'heal', actorId: HERO });
    assert.ok(first.ok && first.snapshot.battle.activeMemberId === mechanicId);
    const duplicate = f.turn({ type: 'Item', itemId: 'item.heal', actorId: mechanicId });
    assert.equal(duplicate.ok, false);
    assert.deepEqual(duplicate.snapshot, first.snapshot);
    const g = fixture({ fighter:false,heroHp:40,supplies:['item.heal',{ templateId:'item.heal',ownerId:mechanicId }] });
    assert.equal(g.turn({ type:'Item',itemId:'heal',actorId:HERO }).ok,true);
    const healed = g.turn({ type: 'Item', itemId: 'heal', actorId: mechanicId });
    assert.equal(healed.ok, true);
    assert.ok(healed.events.some(event => event.data.kind === 'heal' && event.data.targetId === mechanicId));
    assert.ok(healed.events.some(event => event.data.kind === 'heal' && event.data.targetId === HERO));
    assert.equal(g.ecs.get(g.inventory, 'inventory').items.some(item => item.templateId === 'item.heal'), false);
});

test('a companion can equip and stow a personal item without advancing the round', () => {
    const f = fixture({ fighter:false,supplies:['item.r01.impact_pad',{templateId:'item.r01.impact_pad',ownerId:mechanicId}] });
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    let snapshot = f.game.snapshot();
    const menu = new BattleMenu(true);
    menu.observe(snapshot);
    menu.choose('loadout',snapshot,true);
    assert.equal(menu.view(snapshot,true).entries.some(entry=>entry.id==='equip:test.supply.0'),false);
    const action=menu.choose('equip:test.supply.1',snapshot,true);
    assert.equal(action.actorId,mechanicId);
    const armed = f.turn(action);
    assert.ok(armed.ok,armed.error);
    assert.ok(armed.events.some(event=>event.type==='BattleEquipmentChanged' && event.data.actorId===mechanicId));
    assert.equal(armed.snapshot.battle.round,0);
    assert.equal(armed.snapshot.battle.activeMemberId,mechanicId);
    assert.equal(f.ecs.get(f.mechanic,'actor').protector,'item.r01.impact_pad');
    assert.equal(f.ecs.get(f.mechanic,'partyMember').mounts.protector,'test.supply.1');
    const stored = f.turn(menu.choose('unequip:protector',armed.snapshot,true));
    assert.ok(stored.ok,stored.error);
    assert.equal(stored.snapshot.battle.round,0);
    assert.equal(f.ecs.get(f.mechanic,'partyMember').mounts?.protector,undefined);
    assert.deepEqual(f.ecs.get(f.inventory,'inventory').items.find(item=>item.instanceId==='test.supply.1'),
        { instanceId:'test.supply.1',templateId:'item.r01.impact_pad',ownerId:mechanicId });
});

test('a paralyzed member is skipped for command input and can recover while a teammate acts', () => {
    const f = fixture({ fighter:false,battleSeed:12000,enemies:[{definitionId:'bug',hp:27}] });
    const bug = f.ecs.query('battleEnemy')[0];
    f.ecs.set(bug,'battleUnit',{...f.ecs.get(bug,'battleUnit'),speed:99});
    f.ecs.flush();
    f.game.state.battle.round=3;
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    const hit = f.turn({type:'Attack',actorId:mechanicId,targetId:f.target(),weapon:'personal'});
    assert.ok(hit.events.some(event=>/遭到麻痹/.test(event.data.text)));
    assert.equal(f.ecs.get(f.mechanic,'battleUnit').paralysisTurns,2);
    assert.equal(hit.snapshot.battle.outcome,null);
    assert.equal(hit.snapshot.battle.activeMemberId,HERO);
    for(let i=0;i<2;i++) assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.equal(f.ecs.get(f.mechanic,'battleUnit').paralysisTurns,undefined);
    const request = f.turn({type:'Defend',actorId:HERO});
    assert.equal(request.snapshot.battle.activeMemberId,mechanicId);
});

test('a shared victory raises character stats but only the first successful attacker trains', () => {
    const f = fixture({ fighter:false,enemies:[{definitionId:'jaw',hp:1}] });
    const heroBefore = actorAttributes(f.ecs.get(f.hero,'actor'));
    const mechanicBefore = actorAttributes(f.ecs.get(f.mechanic,'actor'),'mechanic');
    assert.equal(f.turn({type:'Attack',actorId:HERO,targetId:f.target(),weapon:'main'}).ok,true);
    const won = f.turn({type:'Attack',actorId:mechanicId,targetId:f.target(),weapon:'personal'});
    assert.equal(won.snapshot.battle.outcome,'victory');
    const heroAfter = actorAttributes(f.ecs.get(f.hero,'actor'));
    const mechanicAfter = actorAttributes(f.ecs.get(f.mechanic,'actor'),'mechanic');
    for (const key of ['strength','vitality']) {
        assert.ok(heroAfter[key] > heroBefore[key],key);
        assert.ok(mechanicAfter[key] > mechanicBefore[key],key);
    }
    for (const key of ['combatLevel','drivingLevel','repairLevel']) {
        assert.equal(heroAfter[key],heroBefore[key]);
        assert.equal(mechanicAfter[key],mechanicBefore[key]);
    }
    assert.deepEqual(won.snapshot.battle.practice,{[mechanicId]:{driving:0,repair:0,combat:2}});
    assert.ok(actorAttributes({...f.ecs.get(f.hero,'actor'),level:7}).speed > heroBefore.speed);
});

test('a companion protector breaks only the companion-mounted instance', () => {
    const f = fixture({ fighter: false, battleSeed: 12000 });
    f.ecs.set(f.mechanic, 'partyMember', { ...f.ecs.get(f.mechanic, 'partyMember'), mounts: { protector: 'test.companion.pad' } });
    f.ecs.set(f.mechanic, 'actor', { ...f.ecs.get(f.mechanic, 'actor'), protector: 'item.r01.impact_pad', protectorWear: 2 });
    f.ecs.set(f.inventory, 'inventory', { ...f.ecs.get(f.inventory, 'inventory'), equippedIds: { protector: 'test.hero.pad' } });
    f.ecs.flush();
    assert.equal(f.turn({ type: 'Defend', actorId: HERO }).ok, true);
    const turn = f.turn({ type: 'Defend', actorId: mechanicId });
    assert.ok(turn.events.some(event => event.data.targetId === mechanicId && /背心损坏报废/.test(event.data.text)));
    assert.equal(f.ecs.get(f.mechanic, 'partyMember').mounts.protector, undefined);
    assert.equal(f.ecs.get(f.inventory, 'inventory').equippedIds.protector, 'test.hero.pad');
    assert.deepEqual(f.ecs.get(f.inventory,'inventory').items.filter(item=>item.templateId==='item.fc.17'),
        [{instanceId:'test.companion.pad',templateId:'item.fc.17',ownerId:mechanicId}]);
});

test('a recruit with no recorded experience advances from the current level without repeating earlier HP gains',()=>{
    const {advanceExperience,actorExperience,experienceToNextLevel}=require('../.logic-build/simulation/ActorProgression');
    for (const experience of [undefined,0,40]) {
        const actor={level:6,experience,hp:50,maxHp:92,footTalent:0,drivingTalent:2};
        assert.equal(actorExperience(actor),750);
        assert.equal(experienceToNextLevel(actor),300);
        assert.equal(advanceExperience(actor,299),0);
        assert.equal(actor.hp,50);
        assert.equal(advanceExperience(actor,1),1);
        assert.deepEqual([actor.level,actor.experience,actor.hp,actor.maxHp],[7,1050,56,98]);
        assert.equal(experienceToNextLevel(actor),350);
    }
    const high={level:1,footTalent:4,drivingTalent:2,proficiency:{driving:19404,repair:19404,combat:19404}};
    assert.deepEqual([undefined,'mechanic','fighter'].map(role=>actorAttributes(high,role).drivingBonus),[50,25,18]);
    assert.equal(actorAttributes(high,'fighter').footBonus,50);
});

test('the actual driver and walker determine attack power for all four weapon commands',()=>{
    const shooters=[HERO,mechanicId,fighterId];
    function damage(shooter,weapon){
        const f=fixture({heroSp:200,enemies:[{definitionId:'ant',hp:5000}]});
        const {ecs}=f;
        const tank={...ecs.get(f.primaryTank,'vehicle'),mainGun:'item.fc.53',secondaryGun:'item.r01.20mm',
            special:'item.fc.5c',engine:'item.fc.90',ammo:8,specialAmmo:4,mountSlots:['mainGun','secondaryGun','special']};
        for(const e of [f.primaryTank,f.secondTank]) ecs.set(e,'vehicle',{...tank});
        for(const e of ecs.query('actor','driver')){
            const driver=ecs.get(e,'driver'), id=driver.actorId;
            const drive=id===shooter && weapon!=='personal';
            ecs.set(e,'actor',{...ecs.get(e,'actor'),hp:80,maxHp:80,level:6,experience:750,weapon:'item.r01.carbine',
                footTalent:id===HERO?1:id===mechanicId?0:4,drivingTalent:id===fighterId?0:2});
            ecs.set(e,'driver',{...driver,mode:drive?'drive':'walk',
                vehicleId:id===HERO?driver.vehicleId:drive?'vehicle.test.party':''});
        }
        ecs.flush();
        refreshBattleParty(ecs,f.game.state.battle);
        let round;
        for(const actorId of shooters){
            round=f.turn(actorId===shooter?{type:'Attack',weapon,actorId,targetId:f.target()}:{type:'Defend',actorId});
            assert.ok(round.ok,round.error);
        }
        const shot=round.events.find(e=>e.type==='BattleActionResolved'&&e.data.actorId===shooter&&e.data.weapon===weapon);
        assert.ok(shot&&!shot.data.miss,shooter+' '+weapon);
        return shot.data.damage;
    }
    for (const weapon of ['main','secondary','special','personal']){
        const [hunter,mechanic,fighter]=shooters.map(id=>damage(id,weapon));
        const comparison=weapon+' '+[hunter,mechanic,fighter].join('/');
        if (weapon==='personal') assert.ok(fighter>hunter && fighter>mechanic,comparison);
        else assert.ok(hunter>mechanic && hunter>fighter,comparison);
    }
});

test('a mechanic with rank eight repair can restore 24 SP with one scrap in battle',()=>{
    const f=fixture({fighter:false,supplies:['item.scrap']});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),proficiency:{driving:12,repair:112,combat:0}});
    f.ecs.flush();
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    const result=f.turn({type:'Skill',skill:'repair',actorId:mechanicId});
    assert.ok(result.ok,result.error);
    const repair=result.events.find(e=>e.data.kind==='repair');
    assert.deepEqual([repair.data.value,repair.data.sp],[24,44]);
    assert.deepEqual(result.snapshot.battle.practice[mechanicId],{driving:0,repair:8,combat:0});
    assert.equal(f.ecs.get(f.mechanic,'actor').proficiency.repair,112,'wait for victory');
});

test('the settlement and journal describe each actual promotion without changing action pages',()=>{
    const {completedBattleReport}=loadPresentation('presentation/shared/BattleLog.ts');
    const f=fixture({enemies:[{definitionId:'ant',hp:1}]});
    for(const entity of f.ecs.query('actor','driver')){
        const id=f.ecs.get(entity,'driver').actorId;
        f.ecs.set(entity,'actor',{...f.ecs.get(entity,'actor'),level:6,experience:1045,
            proficiency:id===HERO?{driving:218,repair:0,combat:12}:startingProficiency(id===mechanicId?'mechanic':'fighter'),
            footTalent:id===HERO?1:id===mechanicId?0:4,drivingTalent:id===fighterId?0:2});
    }
    f.ecs.flush();
    refreshBattleParty(f.ecs,f.game.state.battle);
    const playback=new BattlePlayback();
    playback.setAnimations(false);
    playback.observe(f.game.snapshot());
    let round;
    for(const actorId of [HERO,mechanicId,fighterId]){
        round=f.turn(actorId===HERO?{type:'Attack',weapon:'main',actorId,targetId:f.target()}:{type:'Defend',actorId});
        assert.ok(round.ok,round.error);
        playback.observe(round.snapshot,round.events);
    }
    const end=round.snapshot, report=completedBattleReport(end,playback);
    assert.equal(end.battle.outcome,'victory');
    assert.match(report.lines[0],/角色升至7级、驾驶升至11级/);
    assert.equal(report.memberGrowth.length,3);
    assert.deepEqual(report.memberGrowth.map(row=>row.promotions),['角色 7　驾驶 11','角色 7','角色 7']);
    const [driver,tech,guard]=report.memberGrowth;
    assert.equal(driver.rows[0].values.join('　'),'角色 Lv.6→7　HP上限 80→86　经验 +10');
    assert.deepEqual(driver.rows[1].values,['驾驶 Lv.10→11','熟练度 +4　2/44','车载攻击 +17%']);
    assert.equal(tech.rows[2].values[2],'抢修 14 SP');
    assert.equal(guard.rows[3].values[2],'步战攻击 +18%');
    assert.match(end.battle.rewardSummary,/获得 .*G、10经验/);
    assert.doesNotMatch(end.battle.rewardSummary,/升至/);
    const growth=report.journalPages.filter(s=>s.startsWith('成长记录'));
    assert.equal(growth.length,1);
    assert.match(growth[0],/角色 Lv.6→7.*HP上限 80→86\n驾驶 Lv\.10→11　熟练度 \+4/);
    for(const name of ['测试技师','测试格斗家']) assert.ok(growth[0].includes(name+'　角色 Lv.6→7'));
    assert.doesNotMatch(growth[0],/维修|战斗/);
    assert.ok(report.pages.every(page=>!page.includes('成长记录')));
    for(const entry of end.ecs.entities.filter(e=>e.components.actor)){
        assert.equal(entry.components.actor.experience,1055);
        assert.equal(entry.components.actor.maxHp,86);
    }
});

test('a mechanic chooses either vehicle, cancels and revises the exact recipient before committing one scrap',()=>{
    const f=fixture({supplies:['item.scrap']});
    f.ecs.set(f.secondTank,'vehicle',{...f.ecs.get(f.secondTank,'vehicle'),name:'巡路车'});
    f.ecs.flush();
    const menu=new BattleMenu(), first=f.turn({type:'Defend',actorId:HERO});
    assert.ok(first.ok,first.error);
    const s=first.snapshot;
    const available=()=>f.ecs.get(f.inventory,'inventory').items.filter(i=>i.templateId==='item.scrap').length;
    const focus=state=>menu.view(state,true).entries[menu.cursorForPage(state)].id;
    menu.observe(s);menu.choose('auxiliary',s,true);
    assert.equal(menu.choose('repair-skill',s,true),null);
    assert.equal(menu.page,'recipients');
    const rows=menu.view(s,true).entries;
    assert.deepEqual(rows.map(r=>r.id),['ally:'+HERO,'ally:'+fighterId,'back']);
    assert.equal(focus(s),'ally:'+HERO);
    assert.match(rows[1].detail,/SP 40 → 54 .*恢复 14 SP/);
    assert.deepEqual(menu.targetPreview(rows[1].id,s).ids,[fighterId]);
    menu.choose('back',s,true);
    assert.equal(menu.page,'auxiliary');
    assert.deepEqual(f.game.snapshot(),s);
    menu.choose('repair-skill',s,true);
    const action=menu.choose(rows[1].id,s,true);
    assert.deepEqual(action,{type:'Skill',skill:'repair',actorId:mechanicId,targetId:fighterId});
    for(const targetId of [mechanicId,'vehicle.test.party','missing','']){
        assert.equal(f.turn({...action,targetId}).ok,false);
        assert.deepEqual(f.game.snapshot(),s);
    }
    const queued=f.turn(action);assert.ok(queued.ok,queued.error);
    menu.observe(queued.snapshot);
    assert.equal(available(),1);
    const preview=queuedOrderPreview(queued.snapshot,mechanicId,[]);
    assert.deepEqual(preview.ids,[fighterId]);assert.match(preview.text,/抢修→巡路车/);
    const undone=f.turn(menu.choose('back',queued.snapshot,true));
    assert.ok(undone.ok,undone.error);
    menu.observe(undone.snapshot);
    assert.equal(focus(undone.snapshot),'auxiliary');
    menu.choose('auxiliary',undone.snapshot,true);
    assert.equal(focus(undone.snapshot),'repair-skill');
    menu.choose('repair-skill',undone.snapshot,true);
    assert.equal(focus(undone.snapshot),'ally:'+fighterId);
    assert.ok(f.turn(menu.choose(focus(undone.snapshot),undone.snapshot,true)).ok);
    assert.equal(available(),1);
    const result=f.turn({type:'Defend',actorId:fighterId});
    assert.ok(result.ok,result.error);
    const repairs=result.events.filter(e=>e.data.kind==='repair');
    assert.equal(repairs.length,1);
    assert.deepEqual([repairs[0].data.targetId,repairs[0].data.sp],[fighterId,54]);
    assert.equal(available(),0);
});

test('a faster driver leaving before the mechanic does not redirect repair or spend scrap',()=>{
    const f=fixture({supplies:['item.scrap']});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),footTalent:0});
    f.ecs.flush();
    refreshBattleParty(f.ecs,f.game.state.battle);
    assert.ok(f.turn({type:'Defend',actorId:HERO}).ok);
    assert.ok(f.turn({type:'Skill',skill:'repair',actorId:mechanicId,targetId:fighterId}).ok);
    const result=f.turn({type:'ChangeTravelMode',mode:'walk',actorId:fighterId});
    assert.ok(result.ok,result.error);
    assert.ok(result.events.some(e=>e.data.kind==='disabled'&&e.data.actorId===mechanicId&&/未消耗/.test(e.data.text)));
    assert.ok(!result.events.some(e=>e.data.kind==='repair'));
    assert.equal(f.ecs.get(f.inventory,'inventory').items.filter(i=>i.templateId==='item.scrap').length,1);
    assert.equal(f.ecs.get(f.secondTank,'vehicle').sp,40);
});

test('single eligible repair skips selection, caps SP and never spends on a rented, full or invalid target',()=>{
    const {battleRepairChoices}=require('../.logic-build/simulation/systems/BattleProfession');
    for(const other of ['rental','full']){
        const f=fixture({supplies:['item.scrap']});
        const primary=f.ecs.get(f.primaryTank,'vehicle'), second=f.ecs.get(f.secondTank,'vehicle');
        f.ecs.set(f.primaryTank,'vehicle',{...primary,sp:primary.maxSp-3});
        f.ecs.set(f.secondTank,'vehicle',{...second,...(other==='rental'?{rental:true}:{sp:second.maxSp})});
        f.ecs.flush();refreshBattleParty(f.ecs,f.game.state.battle);
        const first=f.turn({type:'Defend',actorId:HERO});
        assert.ok(first.ok,first.error);
        const s=first.snapshot,menu=new BattleMenu();
        menu.observe(s);menu.choose('auxiliary',s,true);
        const {plans}=battleRepairChoices(s,mechanicId);
        assert.deepEqual(plans.map(plan=>[plan.targetId,plan.amount]),[[HERO,3]]);
        const action=menu.choose('repair-skill',s,true);
        assert.deepEqual(action,{type:'Skill',skill:'repair',targetId:HERO,actorId:mechanicId});
        assert.equal(f.turn({...action,targetId:fighterId}).ok,false);
        assert.deepEqual(f.game.snapshot(),s);
        assert.ok(f.turn(action).ok);
        const result=f.turn({type:'Defend',actorId:fighterId});
        const event=result.events.find(event=>event.data.kind==='repair');
        assert.deepEqual([event.data.value,event.data.sp],[3,primary.maxSp]);
    }
    const f=fixture({supplies:[{templateId:'item.scrap',ownerId:'vehicle.test.party'}]});
    const first=f.turn({type:'Defend',actorId:HERO});
    assert.ok(first.ok,first.error);
    const menu=new BattleMenu();
    menu.observe(first.snapshot);menu.choose('auxiliary',first.snapshot,true);
    const option=menu.view(first.snapshot,true).entries.find(r=>r.id==='repair-skill');
    assert.equal(option.enabled,false);
    assert.match(option.unavailable,/随身.*回收废料/);
});

test('character XP and the three profession tracks have separate thresholds, gains and caps',()=>{
    const actor={level:1,hp:27,maxHp:80,experience:0,drivingTalent:2,footTalent:1,proficiency:startingProficiency()};
    assert.deepEqual(actor.proficiency,{driving:24,repair:0,combat:4});
    assert.equal(advanceExperience(actor,750),5);
    assert.deepEqual(actor.proficiency,{driving:24,repair:0,combat:4});
    assert.equal(trainSkill(actor,undefined,'driving',16),16);
    assert.deepEqual(actor.proficiency,{driving:40,repair:0,combat:4});
    assert.deepEqual([actor.level,actor.experience,actor.hp,actor.maxHp],[6,750,57,110]);
    assert.deepEqual(skillProgress(40),{rank:5,current:0,needed:20});
    for(let n=2;n<=99;n++){
        assert.equal(skillRank(skillThreshold(n)-1),n-1);
        assert.equal(skillRank(skillThreshold(n)),n);
    }
    assert.equal(trainSkill(actor,undefined,'combat',20000),19400);
    assert.equal(trainSkill(actor,undefined,'combat',4),0);
    assert.deepEqual(skillProgress(actor.proficiency.combat),{rank:99,current:0,needed:0});
    assert.deepEqual([actor.level,actor.experience,actor.hp,actor.maxHp],[6,750,57,110]);
});

test('a driving promotion alone is reported even without a character level and cannot change HP',()=>{
    const f=fixture({fighter:false,enemies:[{definitionId:'ant',hp:1}]});
    const {completedBattleReport}=loadPresentation('presentation/shared/BattleLog.ts');
    f.ecs.set(f.hero,'actor',{...f.ecs.get(f.hero,'actor'),proficiency:{driving:36,repair:0,combat:4}});
    f.ecs.flush();
    const p=new BattlePlayback();p.setAnimations(false);p.observe(f.game.snapshot());
    for(const action of [{type:'Attack',actorId:HERO,weapon:'main',targetId:f.target()},{type:'Defend',actorId:mechanicId}]){
        const turn=f.turn(action);assert.ok(turn.ok,turn.error);p.observe(turn.snapshot,turn.events);
    }
    const s=f.game.snapshot(),hero=f.ecs.get(f.hero,'actor'),report=completedBattleReport(s,p);
    assert.equal(s.battle.outcome,'victory');
    assert.deepEqual([hero.level,hero.experience,hero.hp,hero.maxHp],[1,10,80,80]);
    assert.deepEqual(hero.proficiency,{driving:40,repair:0,combat:4});
    assert.equal(s.battle.levelsBeforeGain,undefined);
    assert.match(report.lines[0],/驾驶升至5级/);
    assert.equal(report.memberGrowth[0].promotions,'驾驶 5');
    assert.equal(report.memberGrowth[0].rows[0].improved,false);
    assert.equal(report.memberGrowth[0].rows[1].improved,true);
    assert.deepEqual(report.memberGrowth[0].rows[1].values.slice(0,2),['驾驶 Lv.4→5','熟练度 +4　0/20']);
    const page=report.journalPages.find(s=>s.startsWith('成长记录'));
    assert.match(page,/驾驶 Lv\.4→5　熟练度 \+4/);
    assert.doesNotMatch(page,/角色|HP上限|测试技师/);
});

test('practice gains highlight training separately from ranks, including the last point at the cap',()=>{
    const {completedBattleReport}=loadPresentation('presentation/shared/BattleLog.ts');
    for (const [xp,level,progress,promoted] of [
        [skillThreshold(4)+4,'驾驶 Lv.4','熟练度 +4　8/16',false],
        [skillThreshold(99)-1,'驾驶 Lv.98→99','熟练度 +1　已满级',true],
    ]) {
        const f=fixture({fighter:false,enemies:[{definitionId:'ant',hp:1}]});
        f.ecs.set(f.hero,'actor',{...f.ecs.get(f.hero,'actor'),proficiency:{driving:xp,repair:0,combat:4}});
        f.ecs.flush();
        const p=new BattlePlayback();p.setAnimations(false);p.observe(f.game.snapshot());
        for (const action of [{type:'Attack',actorId:HERO,weapon:'main',targetId:f.target()},{type:'Defend',actorId:mechanicId}]) {
            const turn=f.turn(action);assert.ok(turn.ok,turn.error);p.observe(turn.snapshot,turn.events);
        }
        const report=completedBattleReport(f.game.snapshot(),p),driver=report.memberGrowth[0];
        const [,driving,repair]=driver.rows;
        assert.deepEqual(driving.values.slice(0,2),[level,progress]);
        assert.equal(driving.practiced,true);
        assert.equal(driving.improved,promoted);
        assert.equal(repair.practiced,false);
        assert.equal(Boolean(driver.promotions),promoted);
        assert.ok(report.journalPages.some(page=>page.includes(level+'　'+progress.split('　')[0])));
    }
});

test('a capped driver and a fallen mechanic get accurate growth rows without phantom gains',()=>{
    const f=fixture({fighter:false,enemies:[{definitionId:'ant',hp:1}]});
    const {completedBattleReport}=loadPresentation('presentation/shared/BattleLog.ts');
    f.ecs.set(f.hero,'actor',{...f.ecs.get(f.hero,'actor'),proficiency:{driving:skillThreshold(99),repair:0,combat:4}});
    f.ecs.set(f.mechanic,'actor',{...f.ecs.get(f.mechanic,'actor'),hp:0});
    f.ecs.flush();
    refreshBattleParty(f.ecs,f.game.state.battle);
    const playback=new BattlePlayback();
    playback.setAnimations(false);playback.observe(f.game.snapshot());
    const won=f.turn({type:'Attack',actorId:HERO,weapon:'main',targetId:f.target()});
    assert.ok(won.ok,won.error);
    assert.equal(won.snapshot.battle.outcome,'victory');
    playback.observe(won.snapshot,won.events);
    const report=completedBattleReport(won.snapshot,playback);
    const [driver,mechanic]=report.memberGrowth;
    assert.deepEqual(driver.rows[1].values,['驾驶 Lv.99','已满级','车载攻击 +50%']);
    assert.equal(driver.promotions,'');
    assert.equal(driver.rows[1].improved,false);
    assert.match(mechanic.rows[0].values[2],/倒地，未获经验/);
    assert.ok(mechanic.rows.every(row=>!row.improved));
    assert.doesNotMatch(mechanic.level,/升级还需/);
    assert.equal(report.journalPages.some(page=>page.includes('成长记录')),false);
});

test('a missed mounted attack does not grant progress',()=>{
    const f=fixture({fighter:false,battleSeed:1,enemies:[{definitionId:'jaw',hp:500}]});
    const targetId=f.target();
    assert.ok(f.turn({type:'Attack',weapon:'main',actorId:HERO,targetId}).ok);
    const result=f.turn({type:'Defend',actorId:mechanicId});
    assert.ok(result.events.some(e=>e.data.actorId===HERO&&e.data.miss));
    assert.equal(result.snapshot.battle.practice,undefined);
});

test('automatic strategies aim at the largest living group and pause before spending another driver’s reserves',()=>{
    const f=fixture({enemies:[{definitionId:'bug',hp:400},{definitionId:'ant',hp:400},{definitionId:'ant',hp:400}]});
    const equip=(id,parts)=>f.ecs.set(id,'vehicle',{...f.ecs.get(id,'vehicle'),...parts});
    equip(f.primaryTank,{secondaryGun:'item.fc.67',ammo:3});
    equip(f.secondTank,{ammo:0,special:'item.missile',specialAmmo:2,loadedShells:{'shell.fragment':1}});
    f.ecs.flush();
    const before=f.game.snapshot();
    const choices=automaticChoices(before);
    assert.deepEqual(choices.map(c=>c.preview.order.weapon),['secondary','secondary','main']);
    assert.deepEqual(f.game.snapshot(),before);
    const ants=before.ecs.entities.filter(e=>e.components.battleUnit?.definitionId==='ant').map(e=>e.components.battleUnit.unitId);
    for (const plan of choices.slice(0,2)) {
        assert.deepEqual(plan.preview.ids,ants);
        assert.match(plan.preview.next,/格林炮.*拾铁巨蚁.*2.*不耗弹/);
    }
    const first=f.turn(choices[0].preview.order);assert.ok(first.ok,first.error);
    const foot=automaticPlan(first.snapshot,'free').preview;
    assert.equal(foot.order.actorId,mechanicId);assert.equal(foot.order.weapon,'personal');
    const second=f.turn(foot.order);assert.ok(second.ok,second.error);
    for(const mode of ['conserve','free']) {
        const plan=automaticPlan(second.snapshot,mode);
        assert.ok(!plan.preview);assert.match(plan.reason,/测试格斗家.*副炮未装/);
        assert.equal(automaticBattleOrder(second.snapshot,mode),undefined);
    }
    assert.equal(automaticBattleOrder(second.snapshot).weapon,'special');
    assert.equal(second.snapshot.battle.activeMemberId,fighterId);
    assert.deepEqual(Object.keys(second.snapshot.battle.queuedActions),[HERO,mechanicId]);
    assert.deepEqual(f.game.snapshot(),second.snapshot);
    const last=f.turn({type:'Defend',actorId:fighterId});assert.ok(last.ok,last.error);
    assert.equal(f.ecs.get(f.primaryTank,'vehicle').ammo,3);
    assert.equal(f.ecs.get(f.secondTank,'vehicle').specialAmmo,2);
    assert.equal(f.ecs.get(f.secondTank,'vehicle').loadedShells['shell.fragment'],1);
});

test('conserving auto never consumes a healing item or dismounts and rejects broken secondary guns',()=>{
    const f=fixture({heroHp:20,supplies:['item.heal']});
    const low=f.game.snapshot();
    assert.equal(automaticBattleOrder(low).type,'Item');
    for(const policy of ['free','conserve']){
        assert.match(automaticPlan(low,policy).reason,/参丸/);
        assert.equal(automaticOrderPreview(low,policy),undefined);
    }
    assert.deepEqual(f.game.snapshot(),low);
    f.ecs.set(f.hero,'actor',{...f.ecs.get(f.hero,'actor'),hp:80});
    const state=ammo=>{
        f.ecs.set(f.primaryTank,'vehicle',{...f.ecs.get(f.primaryTank,'vehicle'),ammo,secondaryGun:'item.fc.67',
            partDamage:{secondaryGun:'broken'}});
        f.ecs.flush();return f.game.snapshot();
    };
    const loaded=state(1);
    assert.match(automaticPlan(loaded,'free').reason,/大破/);
    assert.match(automaticOrderPreview(loaded,'conserve').next,/45炮.*1 → 0 发/);
    const dry=state(0);
    assert.equal(automaticBattleOrder(dry).type,'ChangeTravelMode');
    assert.match(automaticPlan(dry,'conserve').reason,/副炮大破.*主炮无弹/);
    assert.equal(automaticPlan(dry,'free').preview,undefined);
});

test('battle driver swap rejects stale, unreachable, unfit or reserved seats without advancing combat',()=>{
    const {battleDriverSwaps}=require('../.logic-build/simulation/systems/BattleProfession');
    const f=fixture(), s=f.game.snapshot(), [command]=battleDriverSwaps(s);
    assert.equal(command.otherId,fighterId);
    for(const patch of [{actorId:undefined},{otherId:mechanicId},{otherId:HERO},{vehicleId:'bad'},{otherVehicleId:'bad'},{round:1}]){
        assert.equal(f.turn({...command,...patch}).ok,false);
        assert.deepEqual(f.game.snapshot(),s);
    }
    for(const edit of [
        (lead)=>lead.driver.towedVehicleId='vehicle.towed',
        (lead,peer)=>peer.actor.hp=0,
        (lead,peer)=>peer.driver.mode='walk',
        (lead,peer)=>peer.battleUnit.paralysisTurns=1,
        (lead,peer,car)=>peer.position.x=car.position.x=lead.position.x+2,
        (lead,peer,car)=>car.position.x++,
        (lead,peer,car,st)=>st.battle.queuedActions={[fighterId]:{type:'Defend'}},
        (lead,peer,car,st)=>st.flags={R01_HUNTER_START:true},
    ]){
        const copy=structuredClone(s);
        const read=id=>copy.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
        edit(read(HERO),read(fighterId),read(command.otherVehicleId),copy);
        assert.deepEqual(battleDriverSwaps(copy),[]);
    }
    const queued=f.turn(command);
    assert.equal(queued.snapshot.battle.activeMemberId,mechanicId);
    assert.equal(f.turn(command).ok,false);
    assert.deepEqual(f.game.snapshot(),queued.snapshot);
});

test('battle driver swap keeps the mechanic repair on the selected vehicle, even after the new driver takes over',()=>{
    for(const targetId of [HERO,fighterId]){
        const f=fixture({supplies:['item.scrap']});
        const enemy=f.ecs.query('battleEnemy')[0];
        f.ecs.set(enemy,'battleUnit',{...f.ecs.get(enemy,'battleUnit'),sleepActions:1});
        f.ecs.flush();
        const {battleDriverSwaps}=require('../.logic-build/simulation/systems/BattleProfession');
        const [command]=battleDriverSwaps(f.game.snapshot());
        const other=targetId===HERO?fighterId:HERO;
        assert.ok(f.turn(command).ok);
        const result=f.turn({type:'Skill',skill:'repair',actorId:mechanicId,targetId});
        assert.ok(result.ok,result.error);
        const repair=result.events.find(e=>e.data.kind==='repair').data;
        assert.equal(repair.targetId,other);
        assert.equal(repair.value,14);
        assert.equal(f.ecs.get(f.primaryTank,'vehicle').sp,targetId===HERO?34:20);
        assert.equal(f.ecs.get(f.secondTank,'vehicle').sp,targetId===fighterId?54:40);
        assert.equal(f.ecs.get(f.inventory,'inventory').items.some(i=>i.templateId==='item.scrap'),false);
    }
});

function convoyAid(swapFirst,itemId,templateId) {
    const {battleDriverSwaps}=require('../.logic-build/simulation/systems/BattleProfession');
    const thirdId='vehicle.test.third', sender=swapFirst?mechanicId:HERO;
    const ownerId=swapFirst?(itemId==='heal'?mechanicId:thirdId):undefined;
    const f=fixture({supplies:[{templateId,ownerId}],heroHp:35});
    const {ecs}=f, enemy=ecs.query('battleEnemy')[0];
    const third=ecs.create({
        identity:{persistentId:thirdId,kind:'vehicle',templateId:thirdId},
        position:ecs.get(f.mechanic,'position'), vehicle:{...ecs.get(f.primaryTank,'vehicle'),name:'巡路车',sp:30},
    });
    ecs.set(f.mechanic,'driver',{...ecs.get(f.mechanic,'driver'),vehicleId:thirdId,mode:'drive'});
    ecs.set(f.primaryTank,'vehicle',{...ecs.get(f.primaryTank,'vehicle'),name:'归途'});
    ecs.set(f.secondTank,'vehicle',{...ecs.get(f.secondTank,'vehicle'),name:'工坊备车',...(itemId==='cleanse_vehicle'?{corrosion:3}:{})});
    ecs.set(enemy,'battleUnit',{...ecs.get(enemy,'battleUnit'),sleepActions:1});
    ecs.flush();
    const swap=()=>f.turn(battleDriverSwaps(f.game.snapshot()).find(c=>c.otherId===fighterId));
    const use=()=>f.turn({type:'Item',actorId:sender,itemId,targetId:fighterId});
    const first=swapFirst?swap():use();
    assert.ok(first.ok,first.error);
    const result=swapFirst?use():swap();
    assert.ok(result.ok,result.error);
    const event=result.events.find(e=>e.data.effect===({repair:'restoreSp',cleanse_vehicle:'cleanseVehicle',heal:'restoreHp',medicine_kit:'restoreHp'})[itemId]);
    assert.ok(event,JSON.stringify(result.events.map(e=>e.data.text)));
    assert.equal(event.data.actorId,sender);
    assert.equal(event.data.targetId,event.data.effect==='restoreHp'?fighterId:swapFirst?HERO:mechanicId);
    assert.equal(ecs.get(f.inventory,'inventory').items.some(item=>item.instanceId==='test.supply.0'),itemId==='medicine_kit');
    assert.equal(ecs.get(f.primaryTank,'vehicle').sp,20);
    assert.equal(ecs.get(third,'vehicle').sp,30);
    return {f,first,result,event};
}

test('convoy aid stays with the selected hull for both command orders during a swap',()=>{
    for(const swapFirst of [true,false]){
        const {f,event}=convoyAid(swapFirst,'repair','item.repair');
        assert.equal(event.data.targetName,'工坊备车');
        assert.equal(f.ecs.get(f.secondTank,'vehicle').sp,80);
        const rinse=convoyAid(swapFirst,'cleanse_vehicle','item.r01.armor_rinse');
        assert.equal(rinse.event.data.targetName,'工坊备车');
        assert.ok(!rinse.f.ecs.get(rinse.f.secondTank,'vehicle').corrosion);
    }
});

test('convoy aid keeps personal medicine on the selected person during the same swap',()=>{
    for(const swapFirst of [true,false]) for(const [itemId,templateId] of [['heal','item.heal'],['medicine_kit','item.fc.d1']]){
        const {f,event}=convoyAid(swapFirst,itemId,templateId);
        assert.equal(event.data.targetName,'测试格斗家');
        assert.equal(f.ecs.get(f.hero,'actor').hp,35);
        assert.equal(f.ecs.get(f.mechanic,'actor').hp,50);
        assert.equal(f.ecs.get(f.secondTank,'vehicle').sp,40);
        assert.ok(event.data.hp>50);
    }
});

test('convoy aid from an onboard kit can heal a walking teammate but the walker cannot take it from a tank',()=>{
    const f=fixture({supplies:['item.fc.d1']}),menu=new BattleMenu();
    const s=f.game.snapshot();
    menu.observe(s);menu.choose('items',s,true);
    assert.match(menu.view(s,true).entries.find(e=>e.id==='medicine_kit').detail,/名队员/);
    menu.choose('medicine_kit',s,true);
    const panel=menu.view(s,true);
    assert.equal(panel.heading,'药箱 · 给谁用');
    assert.equal(panel.entries[1].label,'测试技师');
    assert.match(panel.entries[1].detail,/HP 50 → 80/);
    const order=menu.choose('ally:'+mechanicId,s,true);
    const first=f.turn(order);
    assert.ok(first.ok,first.error);
    assert.match(queuedOrderPreview(first.snapshot,HERO,[]).text,/药箱 → 测试技师/);
    assert.equal(f.turn({type:'Item',actorId:mechanicId,itemId:'medicine_kit'}).ok,false);
    assert.ok(f.turn({type:'Defend'}).ok);
    const result=f.turn({type:'Defend'});
    assert.ok(result.ok,result.error);
    const heal=result.events.find(e=>e.data.kind==='heal').data;
    assert.equal(heal.targetName,'测试技师');
    assert.equal(heal.hp,80);
    assert.ok(f.ecs.get(f.inventory,'inventory').items.some(i=>i.templateId==='item.fc.d1'));
});
