const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { encounterTables, enemies, enemyMove } = require('../.logic-build/content/definitions/BattleDefinition');
const { maps } = require('../tools/export-v1-content.cjs').build();
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { monsterPose } = loadPresentation('presentation/shared/BattleScene.ts');
const { announcedAttack } = loadPresentation('presentation/shared/BattleTargets.ts');
const { enemyBriefings } = loadPresentation('presentation/shared/BattleLog.ts');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');
const monsters = require('../assets/resources/gameplay/v1/monsters-animations.json');
const {chapterProgress,victoryLoot}=require('../.logic-build/content/definitions/ChapterProgress');
const {chapterItems}=require('../.logic-build/content/definitions/ChapterItems');
const {Random}=require('../.logic-build/simulation/random/Random');
const {inventoryOwner}=require('../.logic-build/simulation/InventoryOwnership');
const bag=s=>s.ecs.entities.find(e=>e.components.inventory).components.inventory;
const species = ['bell_bloom','auger_grub','barrel_jay','valve_turtle','oil_walker','reed_frog','one_mortar','magnet_crane'];
const creatures = state => state.ecs.entities.map(e=>e.components.battleUnit).filter(u=>u?.side==='enemy');
const ids = state => creatures(state).map(u=>u.definitionId);
const initial = new GameWorld(maps).snapshot();

// Stand one tile west of each actual encounter position, with no active notice or scripted opponent.
const sites = {
    'r01.pine':['r01_world',142,-36], 'r01.dune':['r01_world',146,128], 'r01.scrub':['r01_world',59,63],
    'r01.bank':['r01_world',58,97], 'r01.east':['r01_world',100,44],
    'r02.east':['r02_tideworks',20,6], 'r02.reeds':['r02_tideworks',9,15,'walk'],
    'r03.track':['r03_windlock',24,12], 'r03.service':['r03_windlock',9,8],
    'r04.west':['r04_oilworks',6,9], 'r04.east':['r04_oilworks',22,9],
    'r05.north':['r05_spillway',14,5], 'r05.south':['r05_spillway',14,16],
    'r06.west':['r06_freight',10,11], 'r06.east':['r06_freight',27,12],
    'r09.shore':['r09_lock',23,16], 'r12.firebreak':['r12_coal',20,4], 'r13.siding':['r13_yard',8,6],
};
function entry([mapId,x,y,mode='drive'],seed,fieldEntityStates,setup) {
    const state=structuredClone(initial);
    const part=id=>state.ecs.entities.find(e=>e.components.identity?.persistentId===id).components;
    const hero=part('actor.protagonist'), tank=part('vehicle.first');
    Object.assign(state.flags,{R01_HOME:true,R01_HUNTER_START:true,R01_FIRST_TANK:true,R01_SURFACE:true,
        COAL_CLEARED:true,LOCK_DRAINED:true,SALT_WINCH:true,GRAVEL_POWER:true,GRAVEL_FREIGHT:true});
    Object.assign(state.map,{mapId,safeDistance:0,encounterDistance:55});
    hero.position={mapId,x,y,facing:'east'};
    hero.driver.mode=mode;
    if(mode==='drive') tank.position={...hero.position};
    Object.assign(tank.vehicle,{sp:tank.vehicle.maxSp,ammo:24,loadedShells:{'shell.bore':2,'shell.drowse':2}});
    state.random.encounter=seed;state.random.battle=2000;
    if(fieldEntityStates) state.fieldEntityStates=fieldEntityStates;
    setup?.(state,hero);
    const w=GameWorld.restore(maps,state);
    const send=action=>{
        const r=w.dispatch(w.snapshot().commandSequence+1,action);
        assert.ok(r.ok,r.error);
        return r;
    };
    const start=send({type:'Move',direction:'east'});
    const before=start.snapshot;
    assert.equal(before.battle?.source,'random',mapId+' '+x+','+y);
    assert.equal(before.battle.bountyId,undefined);
    const turn=action=>send({type:'BattleAction',battleId:before.battle.id,action});
    return {before,turn,start,send,w};
}

test('each regional pool selects its four own formations on actual field steps, without touching the starter packs',()=>{
    const found=new Set();
    for(const [area,site] of Object.entries(sites)){
        const table=encounterTables['encounter.'+area];
        assert.equal(table.length,4);
        assert.equal(table.reduce((n,row)=>n+row.weight,0),10);
        // After one encounter roll the next draw falls into the four non-overlapping weight intervals.
        const seeds=[1,area==='r04.west'?26:20,39,51];
        for(const [index,row] of table.entries()){
            const {before}=entry(site,seeds[index]);
            assert.deepEqual(ids(before),row.enemies,area+' #'+index);
            assert.ok(row.weight>0 && row.enemies.length<=3);
            for(const id of row.enemies){
                found.add(id);
                assert.ok(enemies[id].gold>0 && enemies[id].experience>0);
            }
        }
    }
    assert.ok(species.every(id=>found.has(id)));
    for(const table of ['wilderness','forest','scrap'])
        assert.ok(encounterTables['encounter.r01.'+table].every(row=>row.enemies.every(id=>!species.includes(id))));
    assert.ok(encounterTables['encounter.r02.reeds'].every(row=>row.enemies.every(id=>enemies[id].bodyKind!=='mechanical')));
    assert.ok(encounterTables['encounter.r13.siding'].every(row=>row.enemies.every(id=>enemies[id].bodyKind==='mechanical')));
});

test('the original idle and attack clips drive every new species without per-enemy speed overrides',()=>{
    const image=fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1/monsters-atlas.png'));
    const base=monsters.monsters.find(m=>m.id==='r01_scrap_ant');
    const seen=new Set();
    for (const id of species) {
        const def=enemies[id], record=monsters.monsters.find(m=>m.id===def.spriteId);
        assert.equal(record.name,def.name);
        assert.deepEqual(record.clips,base.clips);
        assert.match(def.spriteId,/^wild_/);
        for(const {rect:r,anchor} of record.frames){
            assert.ok(r.x>=0 && r.x+r.width<=image.readUInt32BE(16) && r.y>=0 && r.y+r.height<=image.readUInt32BE(20));
            assert.deepEqual(anchor,record.frames[0].anchor);
            const key=r.x+','+r.y;
            assert.ok(!seen.has(key));seen.add(key);
        }
        for (const [clip,points] of Object.entries({idle:[[0,0],[339,0],[340,1],[679,1],[680,0]],
                attack:[[0,0],[109,0],[110,2],[219,2],[220,3],[369,3],[370,1],[549,1],[700,1]]})){
            for(const [elapsed,index] of points)assert.deepEqual(monsterPose({monsters},id,{clip,elapsed}).rect,record.frames[index].rect);
        }
    }
    assert.equal(seen.size,32);
});

test('ordinary units offer a first-turn tip and body-specific ammunition without exposing bounty pages',()=>{
    for(const area of ['r01.scrub','r01.dune','r03.track','r01.bank','r04.west','r05.north','r04.east','r06.east']){
        const {before,start}=entry(sites[area],area==='r04.west'?1:20);
        const playback=new BattlePlayback();playback.observe(before,start.events);playback.skip();
        const info=enemyBriefings(before,playback)[0],def=enemies[ids(before)[0]];
        assert.ok(def.tactic);
        assert.deepEqual(info.pages.map(p=>p.tab),['行动','弹种','回收']);
        const loot=chapterItems[chapterProgress.enemySalvage[def.id]];
        assert.match(info.pages[2].title,new RegExp('人物道具.*'+loot.name+'.*'+loot.sell+'G'));
        assert.match(info.pages[2].text,/有机会.*最多一件/);
        assert.equal(info.pages[2].shellId,undefined);
        assert.equal(info.pages[0].text,def.tactic);
        assert.equal(info.pages[1].shellId,def.bodyKind==='mechanical'?'shell.bore':'shell.drowse');
    }
});

function win(f){
    let s=f.before;
    for(let i=0;i<40 && s.battle.phase==='command';i++){
        const targetId=creatures(s).find(u=>u.hp>0).unitId;
        const actorId=s.battle.activeMemberId;
        const order=actorId && actorId!=='actor.protagonist' ? {type:'Defend',actorId} : {type:'Attack',targetId,weapon:'main'};
        s=f.turn(order).snapshot;
    }
    assert.equal(s.battle.outcome,'victory');
    return s;
}
function salvageFight(area,seed,loot=1,setup){
    return entry(sites[area],seed,undefined,(state,hero)=>{
        state.random.loot=loot;bag(state).items=[];
        setup?.(state,hero);
    });
}

test('eight regional salvage items appear in the actual bag and report with one draw per fight',()=>{
    const items=['item.fc.a6','item.fc.a3','item.fc.a2','item.fc.aa','item.fc.a5','item.fc.a4','item.fc.9f','item.r01.repair_kit'];
    assert.deepEqual(Object.keys(chapterProgress.enemySalvage).sort(),[...species].sort());
    for(const [i,area] of ['r01.scrub','r01.dune','r03.track','r01.bank','r04.west','r05.north','r04.east','r06.east'].entries()){
        const f=salvageFight(area,area==='r04.west'?1:20);
        assert.equal(ids(f.before)[0],species[i]);
        const item=items[i], definition=chapterItems[item];
        assert.equal(definition.kind,'personalItem');assert.ok(definition.sell>0);
        assert.equal(chapterProgress.enemySalvage[species[i]],item);
        const p=new BattlePlayback();p.observe(f.before);p.skip();
        const hint=enemyBriefings(f.before,p)[0].pages.at(-1);
        assert.ok(hint.title.includes(definition.name));
        assert.deepEqual(f.w.snapshot(),f.before);
        const final=win(f),id=final.battle.id;
        const rng=new Random(1);rng.next();
        assert.equal(final.random.loot,rng.save());
        assert.equal(final.random.encounter,f.before.random.encounter);
        assert.deepEqual(final.battle.loot,[item]);
        assert.ok(final.battle.log.at(-1).includes('战利品　'+definition.name));
        assert.deepEqual(bag(final).items,[{instanceId:id+'.loot.0',templateId:item}]);
        assert.equal(f.w.dispatch(final.commandSequence+1,{type:'BattleAction',battleId:id,action:{type:'Defend'}}).ok,false);
        assert.deepEqual(f.w.snapshot(),final);
        const returned=f.send({type:'FinishBattle',battleId:id}).snapshot;
        const restored=GameWorld.restore(maps,returned).snapshot();
        assert.deepEqual(bag(restored).items,bag(final).items);
        assert.equal(restored.random.loot,final.random.loot);
    }
});

test('a mixed pack splits its single recovery chance, retaining the old drop intervals for ordinary fights',()=>{
    const table=['item.fc.9f','item.r01.repair_kit'];
    const samples=[0,.0999,.1,.1999,.2,.3999,.4,.6999,.7,.999];
    assert.deepEqual(samples.map(r=>victoryLoot(r,table)),[table[0],table[0],table[1],table[1],'item.heal','item.heal','item.scrap','item.scrap',undefined,undefined]);
    assert.deepEqual(samples.map(r=>victoryLoot(r,[])),[...Array(6).fill('item.heal'),'item.scrap','item.scrap',undefined,undefined]);
    const signatures=[];
    for(const [seed,item] of [[1,table[0]],[2000,table[1]],[4200,'item.heal'],[8000,'item.scrap'],[13000,null]]){
        const f=salvageFight('r13.siding',20,seed);
        assert.deepEqual(ids(f.before),['one_mortar','magnet_crane']);
        const s=win(f);
        assert.deepEqual(s.battle.loot,item?[item]:[]);
        const rng=new Random(seed);rng.next();assert.equal(s.random.loot,rng.save());
        signatures.push([s.random.battle,s.random.encounter,s.battle.gold,s.battle.experience]);
    }
    assert.ok(signatures.every(row=>row.join()===signatures[0].join()));
    const old=salvageFight('r01.scrub',1);
    assert.deepEqual(ids(old.before),['ant','bug']);
    assert.deepEqual(win(old).battle.loot,['item.heal']);
});

test('only settled kills enter the bestiary, with the same encounter sites and salvage after reloading',()=>{
    const {monsterRecords}=loadPresentation('presentation/shared/FieldGuide.ts');
    const f=salvageFight('r01.scrub',20), result=win(f);
    assert.deepEqual(monsterRecords(result,maps),[]);
    const done=f.send({type:'FinishBattle',battleId:result.battle.id}).snapshot;
    const restored=GameWorld.restore(maps,JSON.parse(JSON.stringify(done))).snapshot();
    const rows=monsterRecords(restored,maps);
    assert.equal(rows.length,1);
    assert.equal(rows[0].id,'bell_bloom');
    assert.equal(rows[0].count,1);
    assert.match(rows[0].area,/锈河南坡/);
    assert.match(rows[0].reward,/酸瓶/);
    assert.match(rows[0].notes,/安眠雾弹/);
    assert.equal(rows[0].hp,enemies.bell_bloom.hp);
    assert.deepEqual(rows,monsterRecords(done,maps));
});

test('every known monster has a location and the journal retains all 29 contracts, with pending collections first',()=>{
    const {monsterRecords}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {RIVETJAW_BOUNTY,southernContracts}=require('../.logic-build/content/definitions/BattleDefinition');
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const {adventureBounties,adventureSummary,adventureRecord}=require('../.logic-build/simulation/systems/TownLifeSystem');
    const s=structuredClone(initial);
    s.townLife={defeated:Object.fromEntries(Object.keys(enemies).map(id=>[id,1]))};
    for(const {id} of [...fieldBounties,...southernContracts])s.rewards[id]='claimed';
    s.rewards[RIVETJAW_BOUNTY]='claimed';
    s.rewards[southernContracts[0].id]='pending';
    const before=JSON.stringify(s),records=monsterRecords(s,maps),notices=adventureBounties(s);
    assert.equal(records.length,Object.keys(enemies).length);
    for(const row of records) {
        assert.ok(row.area && !row.area.includes('暂无'),row.id);
        assert.doesNotMatch(row.notes,/undefined|NaN/);
    }
    assert.equal(notices.length,29);
    assert.equal(notices[0].id,southernContracts[0].id);
    assert.match(adventureSummary(s)[1],/已领 28　待领 1/);
    assert.match(records.find(r=>r.id==='tug').notes,/锚湾码头工领赏/);
    const ending=adventureRecord(s);
    for(const n of notices) assert.ok(ending.includes(n.label+'　'+n.payout+'G'),n.id);
    assert.ok(ending.split('\n').every(line=>line.split('×').length<=3));
    assert.equal(JSON.stringify(s),before);
});

test('a full personal bag passes salvage to a present ally or reports the item left behind',()=>{
    for(const companion of [false,true]){
        const member=chapterProgress.partyMembers.mechanic;
        const f=salvageFight('r01.scrub',20,1,(s,hero)=>{
            bag(s).items=Array.from({length:8},(_,i)=>({instanceId:'kit.'+i,templateId:'item.heal'}));
            if(!companion)return;
            s.flags[member.flag]=true;
            s.ecs.entities.push({entity:s.ecs.nextEntity++,components:{
                identity:{persistentId:member.id,templateId:member.id,kind:'actor'},
                position:{...hero.position},driver:{actorId:member.id,mode:'walk',vehicleId:''},
                actor:{hp:member.maxHp,maxHp:member.maxHp,level:1,drivingTalent:member.drivingTalent,footTalent:member.footTalent},
                partyMember:{role:'mechanic',name:'温缆',home:{...hero.position}},
            }});
        });
        const s=win(f);
        assert.match(s.battle.log.at(-1),companion?/战利品　酸瓶（温缆携带）/:/库存已满，未带走酸瓶/);
        assert.deepEqual(s.battle.loot,companion?['item.fc.a6']:[]);
        assert.equal(bag(s).items.length,companion?9:8);
        const after=f.send({type:'FinishBattle',battleId:s.battle.id}).snapshot;
        const inventory=bag(GameWorld.restore(maps,after).snapshot());
        if(companion)assert.equal(inventoryOwner(inventory.items.at(-1)),member.id);
    }
});

test('the next encounter lists the recovered acid without empty slots and uses it without firing a shell',()=>{
    const {BattleMenu}=loadPresentation('presentation/shared/BattleMenu.ts');
    const f=salvageFight('r01.scrub',20), result=win(f);
    let s=f.send({type:'FinishBattle',battleId:result.battle.id}).snapshot;
    for(let i=0;i<40 && !s.battle;i++)s=f.send({type:'Move',direction:i%2?'east':'west'}).snapshot;
    assert.deepEqual(ids(s),['ant','bug']);
    const ammo=state=>state.ecs.entities.find(e=>e.components.identity?.persistentId==='vehicle.first').components.vehicle.ammo;
    const menu=new BattleMenu();
    menu.observe(s);menu.choose('items',s,true);
    assert.deepEqual(menu.view(s,true).entries.map(e=>e.id),['item.fc.a6','back']);
    menu.choose('item.fc.a6',s,true);
    const ant=creatures(s)[0];
    const action=menu.choose('enemy:'+ant.unitId,s,true);
    assert.equal(action.type,'UseOffensiveItem');
    const hit=f.send({type:'BattleAction',battleId:s.battle.id,action});
    assert.equal(ammo(hit.snapshot),ammo(s));
    assert.equal(bag(hit.snapshot).items.length,0);
    assert.equal(creatures(hit.snapshot).find(enemy=>enemy.unitId===ant.unitId).hp,0);
    menu.observe(hit.snapshot,hit.events);menu.choose('items',hit.snapshot,true);
    assert.deepEqual(menu.view(hit.snapshot,true).entries.map(e=>e.id),['back']);
    assert.match(menu.view(hit.snapshot,true).context,/没有可用的战斗道具/);
});

test('fleeing from a regional pack never rolls salvage or adds it to inventory',()=>{
    const f=salvageFight('r01.scrub',20);
    let s=f.before;
    for(let i=0;i<10 && s.battle.phase==='command';i++)s=f.turn({type:'Flee'}).snapshot;
    assert.equal(s.battle.outcome,'fled');
    assert.equal(s.random.loot,f.before.random.loot);
    assert.deepEqual(bag(s).items,[]);
});

test('a single-round mortar telegraphs once and never conjures a second shell after being interrupted',()=>{
    const {turn}=entry(sites['r04.east'],20);
    const defend=()=>turn({type:'Defend'});
    const r1=defend();
    assert.equal(announcedAttack(creatures(r1.snapshot)[0],1,r1.snapshot),'独响重弹');
    const names=result=>result.events.filter(e=>e.type==='BattleActionResolved').map(e=>e.data.actionName);
    assert.ok(names(defend()).includes('独响重弹'));
    assert.ok(names(defend()).includes('轮轴撞击'));
    assert.equal(enemyMove('one_mortar',2,{prepared:false}).effect,'melee');
    for(const id of species) for(let round=1;round<=5;round++){
        const move=enemyMove(id,round);
        if(move.warning)assert.notEqual(enemyMove(id,round+1,{prepared:false}).name,enemyMove(id,round+1).name);
    }
});

test('two habitats in a single world chunk independently restore living units and their remaining HP',()=>{
    const scrub=['r01_world',44,64], bank=['r01_world',39,74];
    const brushId=entry(scrub,20).before.battle.fieldEntityId;
    const waterId=entry(bank,20).before.battle.fieldEntityId;
    assert.ok(brushId && waterId);
    assert.notEqual(brushId,waterId);
    const saved={r01_world:{
        [brushId]:{encounters:1,lastOutcome:'fled',survivors:[{definitionId:'bell_bloom',hp:7}]},
        [waterId]:{encounters:1,lastOutcome:'fled',survivors:[{definitionId:'valve_turtle',hp:13}]},
    }};
    for(const [site,id] of [[scrub,brushId],[bank,waterId]]){
        const before=entry(site,1,saved).before;
        assert.deepEqual(creatures(before).map(({definitionId,hp})=>({definitionId,hp})),saved.r01_world[id].survivors);
        assert.equal(before.fieldEntityStates.r01_world[id].encounters,2);
        assert.equal(before.fieldEntityStates.r01_world[id===waterId?brushId:waterId].encounters,1);
    }
});
