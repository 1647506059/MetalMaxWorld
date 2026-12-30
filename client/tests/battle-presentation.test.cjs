const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattlePlayback, CANNON_FLIGHT_MS, cueDuration, cueImpact, BATTLE_INTRO_MS, BATTLE_ENTRY_MS, ENCOUNTER_FLASH_MS, VICTORY_HOLD_MS } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { battleWarnings }=loadPresentation('presentation/shared/BattleTargets.ts');
const { composeBattleScene, battleRegion, battleVehicleLayers } = loadPresentation('presentation/shared/BattleScene.ts');
const { enemyBriefings, battleActionReadout, battleLog, BattleLogPacing, completedBattleReport } = loadPresentation('presentation/shared/BattleLog.ts');
const { BattleMenu, battleMember } = loadPresentation('presentation/shared/BattleMenu.ts');
const clone = x => JSON.parse(JSON.stringify(x));
function fixture({ hp=80, sp=20, wear=0, table='encounter.r01.forest', slowCrew=false, battleSeed=2000,
    formation, mode='drive', gear, worn, loadedShells, companionGun, encounterSeed }={}) {
    const maps = { r01_world: { id:'r01_world',sceneKey:'World_R01',title:'Battle test',width:12,height:12,tileSize:32,contentVersion:'battle.scene.test',
        walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,spawns:{from_factory:{x:1,y:1,facing:'east'}},portals:[],objects:[],safeZones:[],
        encounterRules:{minSteps:1,chance:1,graceSteps:6},encounterZones:[{id:'all',x:0,y:0,width:12,height:12,enabled:true,tableId:table,backgroundKey:'battle.bg.r01.forest'}] } };
    let world = new GameWorld(maps,123), state=clone(world.snapshot());
    if(encounterSeed!==undefined)state.random.encounter=encounterSeed;
    state.ecs.entities[0].components.actor.hp=hp;
    state.ecs.entities[0].components.driver.mode=mode;
    Object.assign(state.ecs.entities[0].components.actor, worn);
    if (gear) state.ecs.entities[2].components.inventory.items = clone(gear);
    const vehicle = state.ecs.entities[1].components.vehicle;
    if(loadedShells)vehicle.loadedShells=loadedShells;
    Object.assign(vehicle,{sp:sp === 'full' ? vehicle.maxSp : sp,wear});state.random.battle=battleSeed;
    world=GameWorld.restore(maps,state);
    if(companionGun){
        const position=world.ecs.get(world.ecs.query('actor','driver')[0],'position');
        const vehicleId='vehicle.test.cannon';
        world.ecs.create({identity:{persistentId:vehicleId,kind:'vehicle',templateId:'vehicle.workshop.wayfarer'},
            vehicle:{...vehicle,mainGun:companionGun},position});
        world.ecs.create({identity:{persistentId:'actor.test.gunner',kind:'actor',templateId:'actor.test.gunner'},
            partyMember:{role:'fighter',name:'测试炮手',home:position},position,
            actor:{hp:80,maxHp:80,level:1,footTalent:10,drivingTalent:10},
            driver:{actorId:'actor.test.gunner',vehicleId,mode:'drive'}});
        world.ecs.flush();
    }
    const start=world.dispatch(1,{type:'Move',direction:'east'});
    if(formation){const defs=require('../.logic-build/content/definitions/BattleDefinition').enemies;
        world.ecs.query('battleUnit').filter(e=>world.ecs.get(e,'battleUnit').side==='enemy').forEach((e,i)=>{
            const d=defs[formation[i]],u=world.ecs.get(e,'battleUnit');world.ecs.set(e,'battleUnit',{...u,definitionId:d.id,name:d.name,hp:d.hp,maxHp:d.hp,attack:d.attack,defense:d.defense,speed:d.speed});
        });world.ecs.flush();}
    if(slowCrew){const id=world.ecs.query('battleUnit').find(e=>world.ecs.get(e,'battleUnit').side==='party');world.ecs.set(id,'battleUnit',{...world.ecs.get(id,'battleUnit'),speed:1});world.ecs.flush();}
    const before=world.snapshot();
    const target=before.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy').components.battleUnit.unitId;
    const command=action=>world.dispatch(world.snapshot().commandSequence+1,{type:'BattleAction',battleId:before.battle.id,action});
    return {world,maps,start,before,target,command};
}
const read = name=>JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1',name+'.json'),'utf8'));
const assets={hero:read('hero-animations'),tank:read('tank-animations'),monsters:read('monsters-animations'),battle:read('battle-data')};
const battleTankLayers = scene => scene.sprites.filter(sprite => sprite.texture === 'tank-battle-atlas');

test('the battle renderer uses the same idle and hit timing for original and regional creatures',()=>{
    for(const id of ['ant','oil_walker','barrel_jay','reed_frog']){
        const f=fixture({formation:[id,id],sp:'full'});
        const def=require('../.logic-build/content/definitions/BattleDefinition').enemies[id];
        const data=assets.monsters.monsters.find(m=>m.id===def.spriteId);
        const p=new BattlePlayback();
        p.observe(f.before,f.start.events);p.skip();
        const scene=(snapshot,time)=>composeBattleScene(assets,snapshot,p,time,f.target);
        const frameAt=(snapshot,time)=>{
            const rect=scene(snapshot,time).sprites.find(row=>row.enemyId===f.target).frame;
            return data.frames.findIndex(f=>f.rect.x===rect.x && f.rect.y===rect.y);
        };
        assert.equal(p.speed,1);
        for(const speed of [1,2,4]){
            p.speed=speed;
            assert.deepEqual([0,339,340,679,680].map(t=>frameAt(f.before,t)),[0,0,1,1,0]);
        }
        p.speed=1;
        let action;
        for(let i=0;i<3;i++){
            const result=f.command({type:'Defend'});
            const event=result.events.find(e=>e.type==='BattleActionResolved' && e.data.actorId===f.target);
            if(event?.data.kind==='attack'){action=result;p.observe(action.snapshot,[event]);break}
        }
        assert.ok(action,id);
        for(const [t,pose] of [[0,0],[109,0],[110,2],[219,2],[220,3],[300,3],[369,3],[370,1],[549,1]]){
            p.advance(t-p.elapsed);
            assert.equal(frameAt(action.snapshot,t),pose,id+' at '+t);
        }
    }
});

test('regional weapons launch once from the attacking pose and keep the first-ant impact frame',()=>{
    const cases=[
        ['bell_bloom',2,'spray',220,56,-56],['auger_grub',3,'grit',220,70,-47],
        ['barrel_jay',1,'beak',110,49,-52],['valve_turtle',2,'steam',220,55,-42],
        ['oil_walker',3,'oilJet',220,56,-79],['reed_frog',2,'rocket',110,27,-75],
        ['one_mortar',2,'mortar',110,43,-74],['magnet_crane',2,'arc',220,57,-50],
    ];
    for(const [id,round,sound,launch,x,y] of cases){
        const f=fixture({formation:[id,'ant'],sp:'full'});
        for(let i=1;i<round;i++)f.command({type:'Defend'});
        const before=f.world.snapshot(),result=f.command({type:'Defend'});
        const event=result.events.find(e=>e.type==='BattleActionResolved'&&e.data.actorId===f.target);
        assert.equal(event?.data.kind,'attack',id);
        const start=(speed,evt=event)=>{
            const p=new BattlePlayback();p.speed=speed;p.observe(before);p.skip();
            p.observe(result.snapshot,[evt]);p.advance(0);
            assert.equal(p.current.regional?.sound,sound,id);
            return p;
        };
        const scene=(p,portrait=false)=>composeBattleScene(assets,result.snapshot,p,830,f.target,[],portrait);
        for(const speed of [1,2,4]){
            const p=start(speed),sp=p.sp,hp=p.hp;
            const at=t=>p.advance((t-p.elapsed)/speed);
            at(launch-1);assert.deepEqual(p.takeSounds(),[]);assert.deepEqual(scene(p).over,[]);
            at(launch);assert.deepEqual(p.takeSounds(),[sound],id);
            const sprite=scene(p).sprites.find(s=>s.enemyId===f.target);
            const origin={x:sprite.x+sprite.w/2+x,y:sprite.y+sprite.h+y};
            assert.ok(scene(p).over.some(r=>Math.abs(r.x+r.w/2-origin.x)<=5&&Math.abs(r.y+r.h/2-origin.y)<=2),id);
            at(launch===110?210:292);
            for(const portrait of [false,true]){
                const trail=scene(p,portrait).over;
                assert.ok(trail.some(r=>r.x>origin.x+75&&r.color===p.current.regional.light),id);
                assert.ok(trail.every(r=>r.x>=0&&r.x+r.w<=960&&r.y>=0&&r.w>0&&r.h>0&&r.alpha>0&&r.alpha<=1));
            }
            at(299);assert.deepEqual([p.sp,p.hp,p.impacted],[sp,hp,false]);assert.deepEqual(p.takeSounds(),[]);
            at(300);assert.equal(p.impacted,true);assert.equal(p.takeSounds().length,event.data.miss?0:1);
            assert.deepEqual([p.sp,p.hp],[event.data.sp??sp,event.data.hp??hp]);
            at(490);assert.deepEqual(p.takeSounds(),[]);
            assert.ok(!scene(p).over.some(r=>r.color===p.current.regional.light));
        }
        const gentle=start(1);gentle.reducedMotion=true;gentle.advance(launch);
        const steady=scene(gentle).over;assert.equal(steady.length,2);
        gentle.advance(299-launch);assert.deepEqual(scene(gentle).over,steady);
        const skip=start(4);skip.advance(launch/4);skip.skip();assert.deepEqual(skip.takeSounds(),[]);
        const mute=start(1);mute.sound=false;mute.advanceAction();assert.deepEqual(mute.takeSounds(),[]);
        const miss=start(1,{...event,data:{...event.data,miss:true,damage:0,vehicleImpact:undefined}});
        miss.advanceAction();assert.deepEqual(miss.takeSounds(),[sound]);
        miss.advance(75);assert.ok(!scene(miss).over.some(r=>r.color===miss.current.regional.light));
    }
});

test('the regional attack belongs to one actor, even with identical monsters and a dismounted target',()=>{
    const f=fixture({formation:['barrel_jay','barrel_jay'],mode:'walk'});
    const p=new BattlePlayback();p.observe(f.before);p.skip();
    const result=f.command({type:'Defend'});
    const event=result.events.find(e=>e.type==='BattleActionResolved' && e.data.actorId!==f.target && e.data.effect==='shot');
    assert.ok(event);
    p.observe(result.snapshot,[event]);p.advance(110);
    const scene=()=>composeBattleScene(assets,result.snapshot,p,0,f.target);
    const source=scene().sprites.find(s=>s.enemyId===event.data.actorId);
    assert.ok(scene().over.every(r=>r.x>source.x+source.w/2));
    p.advanceAction();assert.equal(p.impacted,true);assert.equal(p.takeSounds()[0],'beak');
    p.skip();
    const second=f.command({type:'Defend'});
    const melee=second.events.find(e=>e.type==='BattleActionResolved' && e.data.actorId===f.target);
    assert.equal(melee.data.effect,'melee');
    p.observe(second.snapshot,[melee]);p.advance(221);
    assert.equal(p.current.regional,undefined);assert.deepEqual(p.takeSounds(),['enemy']);
});

const shotArt = (scene,key) => scene.sprites.find(s=>s.texture==='battle-effects' && s.frame===assets.battle.effects.shots[key]);
const closeTo = (actual, expected, description) => assert.ok(Math.abs(actual-expected)<=1, `${description}: ${actual}, expected ${expected}`);

function hdTankArt() {
    const art = assets.tank.meta.battleAssembly;
    assert.ok(art,'the active tank must use the Guitu HD assembly');
    return art;
}

function hullHomeX() {
    const { viewport, chassis } = hdTankArt();
    return viewport.x + chassis.x * viewport.w/320;
}

test('H-07 fires its recoverable gun from the horizontal sprite, with one impact even for a three-shot burst',()=>{
    const f=fixture({table:'encounter.r01.h07'});
    const intro=clone(f.before);intro.battle.sourceObjectId='event.r01.h07';
    const menu=new BattleMenu();
    assert.match(menu.view(intro,true).context,/主炮迎击.*装甲 SP/);
    intro.battle.round=1;assert.doesNotMatch(menu.view(intro,true).context,/主炮迎击/);
    const attack=f.command({type:'Defend'});
    const event=attack.events.find(e=>e.type==='BattleActionResolved'&&e.data.actorId===f.target);
    assert.equal(event.data.effect,'shot');assert.match(event.data.actionName,/20mm/);
    const data=assets.monsters.monsters.find(m=>m.id==='r01_h07');
    const shotFrame=data.frames.find(f=>f.id==='attack_01').rect;
    const play=reduced=>{
        const p=new BattlePlayback();p.reducedMotion=reduced;
        p.observe(f.before,f.start.events);p.skip();p.observe(attack.snapshot,[event]);p.advance(0);
        assert.deepEqual(p.takeSounds(),['shot']);
        return p;
    };
    const scene=p=>composeBattleScene(assets,attack.snapshot,p,1000,f.target);
    const p=play(false);
    const tracers=p=>scene(p).over.filter(r=>r.color==='#ad672f');
    p.advance(99);assert.equal(tracers(p).length,0);
    for(const fire of [100,155,210]){
        p.advance(fire-p.elapsed);
        const draw=scene(p);
        const sprite=draw.sprites.find(s=>s.frame.x===shotFrame.x&&s.frame.y===shotFrame.y);
        const flash=draw.over.find(r=>r.color==='#de9b48');
        assert.ok(sprite&&flash);
        closeTo(flash.x+2,sprite.x+133*sprite.w/138,'barrel end');
        closeTo(flash.y+4,sprite.y+40*sprite.h/128,'barrel height');
    }
    assert.equal(tracers(p).length,3);
    const gentle=play(true);gentle.advance(210);
    assert.equal(tracers(gentle).length,1);
    assert.equal(scene(gentle).over.some(r=>r.color==='#de9b48'),false);
    p.advance(89);assert.equal(p.impacted,false);assert.deepEqual(p.takeSounds(),[]);
    p.advance(1);assert.equal(p.impacted,true);assert.equal(tracers(p).length,0);
    assert.equal(p.records.length,1);
    assert.equal(p.takeSounds().length,event.data.miss ? 0 : 1);
    const melee=f.command({type:'Defend'});
    const other=melee.events.find(e=>e.type==='BattleActionResolved'&&e.data.actorId===f.target);
    assert.equal(other.data.effect,'melee');
    p.skip();p.observe(melee.snapshot,[other]);p.advance(210);
    assert.deepEqual(p.takeSounds(),['enemy']);assert.equal(tracers(p).length,0);
});
test('opening target selection leaves the initial log empty without dots or monster shadows',()=>{
    const f=fixture(),p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();
    const units=f.before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit);
    const baseline=composeBattleScene(assets,f.before,p,1000,'');
    assert.deepEqual(baseline.over,[],'idle monsters must have no floating target dots');
    assert.equal(baseline.under.length,2,'only the tank contact shadow remains');
    assert.ok(baseline.under.every(shape=>shape.x>600),'no shadow may remain in the monster formation');
    for(const unit of units){
        const selected=composeBattleScene(assets,f.before,p,1000,unit.unitId);
        assert.deepEqual(selected,baseline,'target changes must not add pixels around monster sprites');
        assert.equal(battleLog(f.before,p,unit.unitId),'');
    }
});

test('the action log starts empty and only reveals actions at their playback impact',()=>{
    const f=fixture({table:'encounter.r01.bounty',slowCrew:true}),p=new BattlePlayback();
    p.observe(f.before,f.start.events);p.skip();
    const committed=JSON.stringify(f.world.snapshot()),before=composeBattleScene(assets,f.before,p,1000,f.target);
    assert.deepEqual(before.texts,[]);
    assert.equal(battleLog(f.before,p,f.target),'');
    assert.equal(JSON.stringify(f.world.snapshot()),committed);
    const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});p.observe(turn.snapshot,turn.events);
    p.advance(299);assert.equal(battleLog(turn.snapshot,p,f.target),'');assert.equal(p.caption,'');
    p.advance(1);const scene=composeBattleScene(assets,turn.snapshot,p,1300,f.target);
    assert.equal(p.caption,p.current.text);
    assert.match(scene.texts[0].text,/装甲受损.*−\d+ SP/);assert.ok(battleLog(turn.snapshot,p,f.target).includes(p.current.text));
    assert.equal(p.records.length,1);
});

test('confirm advances one impact at a time and only spends displayed ammunition on firing',()=>{
    const f=fixture({table:'encounter.r01.bounty',slowCrew:true}),p=new BattlePlayback();
    const id='actor.protagonist',initial=f.before.ecs.entities[1].components.vehicle.ammo;
    p.observe(f.before,f.start.events);p.advanceAction();assert.equal(p.busy,false);
    const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
    const committed=JSON.stringify(f.world.snapshot());
    assert.equal(turn.snapshot.ecs.entities[1].components.vehicle.ammo,initial-1);
    p.observe(turn.snapshot,turn.events);
    p.advance(1);
    const read=()=>battleActionReadout(turn.snapshot,p);
    assert.equal(read().actor,p.current.actorName);assert.equal(read().target,'→ '+p.current.targetName);
    assert.ok(read().action);assert.equal(read().outcome,'');assert.equal(p.partyAmmo[id].main,initial);
    p.advanceAction();
    assert.equal(p.elapsed,300);assert.match(read().outcome,/SP −/);assert.equal(p.partyAmmo[id].main,initial);
    assert.equal(p.records.length,1);assert.equal(p.pending,2);
    p.advanceAction();assert.equal(p.pending,1);
    p.speed=4;p.advance(1);
    assert.equal(read().action,'45炮');assert.equal(read().outcome,'');assert.equal(p.partyAmmo[id].main,initial-1);
    p.advanceAction();assert.equal(p.elapsed,CANNON_FLIGHT_MS);assert.match(read().outcome,/伤害|未命中/);
    assert.equal(p.records.length,2);
    p.advanceAction();assert.equal(read(),undefined);assert.equal(p.busy,false);
    assert.equal(JSON.stringify(f.world.snapshot()),committed);
});

test('battle supplies announce the item before showing the restored armor at impact',()=>{
    const f=fixture({table:'encounter.r01.bounty',gear:[
        {templateId:'item.repair',instanceId:'kit1'},{templateId:'item.shells',instanceId:'box1'},
    ]});
    const p=new BattlePlayback();
    p.observe(f.before,f.start.events);p.skip();
    assert.equal(f.command({type:'Item',itemId:'shells'}).ok,false,'the ammunition box is for exploration only');
    const refill=f.command({type:'Item',itemId:'repair'});assert.equal(refill.ok,true,refill.error);
    p.observe(refill.snapshot,refill.events);
    p.advance(259);assert.equal(p.sp,20);
    assert.equal(battleActionReadout(refill.snapshot,p).action,'PAG40');
    assert.equal(battleActionReadout(refill.snapshot,p).outcome,'');
    p.advance(1);
    assert.equal(p.sp,20+p.current.value);
    assert.equal(battleActionReadout(refill.snapshot,p).outcome,'SP +'+p.current.value);
    assert.deepEqual(p.takeSounds(),['heal']);
});

test('the settlement says what was collected or left behind when the personal inventory is full',()=>{
    for (const full of [false,true]) {
        const gear=full ? Array.from({length:8},(_,i)=>({templateId:'item.heal',instanceId:'kit.'+i})) : [];
        const f=fixture({gear,formation:['ant','ant']}), p=new BattlePlayback();
        p.setAnimations(false);p.observe(f.before);
        let s=f.before;
        for(let i=0;i<5 && s.battle.phase==='command';i++) {
            const targetId=s.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy' && e.components.battleUnit.hp>0).components.battleUnit.unitId;
            const result=f.command({type:'Attack',targetId,weapon:'main'});
            assert.equal(result.ok,true,result.error);s=result.snapshot;p.observe(s,result.events);
        }
        assert.equal(s.battle.outcome,'victory');
        assert.match(battleLog(s,p),full ? /库存已满，未带走/ : /战利品　/);
        assert.doesNotMatch(battleLog(s,p),/回收可回收/);
        assert.equal(s.battle.loot.length,full ? 0 : 1);
        const report=completedBattleReport(s,p);
        assert.equal(report.lines[0],s.battle.log.at(-1));
        assert.match(report.money,new RegExp(s.ecs.entities.find(e=>e.components.inventory).components.inventory.money+' G'));
        assert.match(report.growth,/级还需 \d+ 经验/);
        assert.equal(report.lines.filter(line=>/^第 \d+ 回合/.test(line)).length,s.battle.round);
        assert.equal(report.lines.length,5+p.records.length,'crew, vehicle, training and each action appear once');
        assert.match(report.journalPages[0],/归途　SP .*主炮 \d+→\d+\/\d+/);
        assert.match(report.journalPages[1],/^成长记录\n.*驾驶 Lv\.4　熟练度 \+\d+/);
        assert.deepEqual(report.journalPages.slice(2),report.pages);
        assert.deepEqual(report.pages.join('\n').split('\n').map(line=>line.replace(/^第 \d+ 回合　/,'')),p.records);
        p.records = Array.from({length:11},(_,i)=>'行动'+(i+1));
        p.roundStarts.clear();p.roundStarts.set(1,0);p.roundStarts.set(2,7);
        const long=completedBattleReport(s,p);
        assert.deepEqual(long.pages.map(page=>page.split('\n').length),[3,3,1,3,1]);
        assert.match(long.pages.at(-1),/^第 2 回合　行动11$/);
        assert.equal(long.lines.filter(line=>line.startsWith('第 ')).length,2);
        const kept=JSON.stringify(report);
        p.observe({...s,battle:null});
        assert.equal(p.roundStarts.size,0);
        assert.equal(JSON.stringify(report),kept,'the detached report survives a presentation reset');
    }
});

test('one group shot spends one special round at launch and retains the initial rack in the journal',()=>{
    const f=fixture({formation:['ant','ant'],loadedShells:{'shell.fragment':1,'shell.bore':2}});
    const p=new BattlePlayback();
    p.observe(f.before);p.skip();
    const id=f.before.ecs.entities.find(e=>e.components.actor).components.identity.persistentId;
    const main=p.partyAmmo[id].main;
    const attack=f.command({type:'Attack',targetId:f.target,weapon:'main',shellId:'shell.fragment'});
    assert.equal(attack.ok,true,attack.error);
    p.observe(attack.snapshot,attack.events);
    assert.equal(p.partyAmmo[id].shells,3);
    for(let i=0;i<12 && p.busy && p.current?.actorId!==id;i++)p.advanceAction();
    assert.equal(p.current?.actorId,id);
    assert.equal(p.partyAmmo[id].shells,2);
    assert.equal(p.partyAmmo[id].main,main);
    p.skip();
    assert.equal(p.partyAmmo[id].shells,2);
    let end=attack.snapshot;
    for(let i=0;i<5&&end.battle.phase==='command';i++){
        const unit=end.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0);
        const shot=f.command({type:'Attack',targetId:unit.components.battleUnit.unitId,weapon:'main'});
        assert.equal(shot.ok,true,shot.error);
        p.observe(shot.snapshot,shot.events);p.skip();end=shot.snapshot;
    }
    const report=completedBattleReport(end,p);
    assert.match(report.journalPages[0],/破片弹 1→0.*钻壳弹 2/);
    p.observe({...end,battle:null});
    assert.equal(p.deployed.size,0);
    assert.match(report.journalPages[0],/破片弹 1→0/);
});

test('the journal includes a dismounted vehicle but never a parked one in a foot battle',()=>{
    for(const mode of ['drive','walk']){
        const f=fixture({mode,formation:['ant','ant']}), p=new BattlePlayback();
        p.setAnimations(false);p.observe(f.before);
        if(mode==='drive'){
            const down=f.command({type:'ChangeTravelMode',mode:'walk'});
            assert.equal(down.ok,true,down.error);
            p.observe(down.snapshot,down.events);
        }
        let s=f.world.snapshot();
        for(let i=0;i<8 && s.battle.phase==='command';i++){
            const result=f.command({type:'Flee'});
            assert.equal(result.ok,true,result.error);
            s=result.snapshot;p.observe(s,result.events);
        }
        assert.equal(s.battle.outcome,'fled');
        const report=completedBattleReport(s,p);
        assert.equal(report.journalPages[0].includes('归途　SP'),mode==='drive');
    }
});

test('instant battle commands preserve action text, final HP and settlement without flash or action cues', () => {
    const f = fixture(), playback = new BattlePlayback();
    playback.setAnimations(false);
    playback.observe(f.before, f.start.events);
    assert.equal(playback.busy, false);
    assert.equal(playback.encounterActive, false);
    assert.deepEqual(playback.takeSounds(), []);
    let result;
    for (let i = 0; i < 20 && f.world.snapshot().battle.phase !== 'result'; i++) {
        const targetId = f.world.snapshot().ecs.entities.find(e => e.components.battleUnit?.side === 'enemy' && e.components.battleUnit.hp > 0)
            .components.battleUnit.unitId;
        result = f.command({ type: 'Attack', targetId, weapon: 'main' });
        assert.equal(result.ok, true, result.error);
        playback.observe(result.snapshot, result.events);
        assert.equal(playback.busy, false);
        assert.equal(playback.current, null);
        const sounds = playback.takeSounds();
        assert.equal(sounds.length, 1);
        if (result.snapshot.battle.phase === 'result') assert.equal(sounds[0], 'victory');
    }
    assert.equal(result.snapshot.battle.outcome, 'victory');
    assert.match(battleLog(result.snapshot, playback), /获得 .*G、.*经验/);
    assert.ok(playback.records.some(Boolean));
    assert.equal(playback.hp, result.snapshot.ecs.entities[0].components.actor.hp);
    playback.advance(VICTORY_HOLD_MS - 1);
    assert.equal(playback.victoryReady, false);
    playback.advance(1);
    assert.equal(playback.victoryReady, true);
});

test('battle messages respect the configured character rate and keep progress as the log rolls', () => {
    const text = new BattleLogPacing();
    text.setSpeed(18);
    text.observe('主炮命中🙂\n敌人反击');
    assert.equal(text.visible, '');
    text.advance(.2);
    assert.equal(text.visible, '主炮命');
    text.advance(.1);
    assert.equal(text.visible, '主炮命中🙂');
    text.advance(.1);
    assert.equal(text.visible, '主炮命中🙂\n敌人');
    text.observe('敌人反击\n装甲受损');
    assert.equal(text.visible, '敌人');
    text.setSpeed(36);
    text.advance(.12);
    assert.equal(text.visible, '敌人反击\n装甲');
    text.setSpeed(0);
    assert.equal(text.visible, '敌人反击\n装甲受损');
    assert.equal(text.pending, false);
});

test('battle gun rows distinguish missing, broken and empty weapons, then preview each real ammo pool',()=>{
    const f=fixture(),s=clone(f.before),tank=s.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    const menu=new BattleMenu();menu.observe(s);
    const option=id=>menu.view(s,true).entries.find(e=>e.id===id);
    assert.equal(option('secondary').status,'未装');
    assert.match(option('secondary').unavailable,/副炮未装备/);
    tank.ammo=0;tank.loadedShells={'shell.fragment':2};
    assert.match(option('main').unavailable,/主炮.*用完.*特种弹/);
    tank.wear=15;
    assert.equal(option('main').status,'大破');
    menu.choose('ammo',s,true);
    assert.match(option('shell.fragment').unavailable,/主炮已损坏/);
    assert.match(menu.view(s,true).context,/主炮已损坏，无法发射特种弹/);
    tank.wear=0;menu.choose('shell.fragment',s,true);
    assert.match(menu.view(s,true).entries[0].detail,/破片弹.*同组.*2 → 1 发/);
    menu.choose('back',s,true);menu.choose('back',s,true);
    tank.secondaryGun='item.r01.20mm';tank.special='item.r01.impulse_bay';tank.specialAmmo=3;tank.ammo=1;
    for(const [weapon,detail] of [['secondary',/07机关炮.*单体.*不耗弹/],['special',/喷火.*同组 2 只.*3 → 2 发/],['main',/45炮.*1 → 0 发/]]){
        menu.choose(weapon,s,true);
        assert.match(menu.view(s,true).entries[0].detail,detail);
        menu.choose('back',s,true);
    }
    assert.deepEqual([tank.ammo,tank.specialAmmo,tank.loadedShells['shell.fragment']],[1,3,2]);
});

test('vehicle commands expose six entries and weapon selection spends no turn until a target is confirmed',()=>{
    const f=fixture(),menu=new BattleMenu();menu.observe(f.before);
    const committed=JSON.stringify(f.world.snapshot());
    assert.deepEqual(menu.view(f.before,true).entries.map(e=>e.label),['主炮','副炮','S-E','炮弹','道具','辅助']);
    assert.deepEqual(menu.view(f.before,true).entries.map(e=>e.enabled),[true,false,false,true,true,true]);
    menu.choose('ammo',f.before,true);assert.match(menu.view(f.before,true).context,/特种弹仓已空.*战车店/);
    menu.choose('back',f.before,true);
    menu.choose('main',f.before,true);assert.equal(menu.page,'targets');
    const targetMenu = menu.view(f.before,true);
    const enemyName = f.before.ecs.entities.find(e=>e.components.battleUnit?.unitId===f.target).components.battleUnit.name;
    assert.ok(targetMenu.entries[0].label.includes(enemyName));
    assert.equal(targetMenu.context,'','the readout does not repeat the target list');
    const playback = new BattlePlayback();
    playback.observe(f.before, f.start.events); playback.skip();
    const preview = menu.targetPreview(menu.view(f.before,true).entries[0].id, f.before);
    assert.equal(preview.ids.length,1);
    assert.equal(menu.targetPreview('back',f.before),undefined);
    const selected = composeBattleScene(assets,f.before,playback,1000,'',preview.ids);
    const idle = composeBattleScene(assets,f.before,playback,1000,'');
    const targetSprite = idle.sprites.find(s=>s.texture==='monsters-atlas');
    const marker = selected.over.slice(idle.over.length);
    const outline = marker.filter(r=>r.color==='#080c16'), fill = marker.filter(r=>r.color==='#fff0ac');
    assert.equal(fill.length,5);
    assert.equal(outline.length,fill.length);
    fill.forEach((r,i)=>{
        const border=outline[i];
        assert.equal(r.x+r.w/2,targetSprite.x+targetSprite.w/2,'marker stays centered on the selected monster');
        assert.ok(r.x>border.x && r.y>border.y && r.x+r.w<border.x+border.w && r.y+r.h<border.y+border.h);
        if(i)assert.ok(r.w<fill[i-1].w && r.y===fill[i-1].y+fill[i-1].h);
    });
    assert.deepEqual(selected.texts,idle.texts);
    menu.choose('back',f.before,true);assert.equal(menu.page,'commands');
    assert.equal(JSON.stringify(f.world.snapshot()),committed);
    assert.equal(menu.choose('attack',f.before,true),null);
    assert.equal(menu.page,'commands','personal weapon must be disabled while boarded');
    menu.choose('main',f.before,true);
    assert.equal(menu.choose('enemy:missing',f.before,true),null);
    assert.equal(menu.choose(`enemy:${f.target}`,f.before,false),null);
    assert.deepEqual(menu.choose(`enemy:${f.target}`,f.before,true),{type:'Attack',targetId:f.target,weapon:'main'});
    assert.equal(menu.page,'commands');
});

test('enemy intelligence keeps three witnessed actions per unit across ordinary, skipped and disabled playback',()=>{
    const f=fixture({formation:['ant','ant'],sp:'full'});
    const playback=new BattlePlayback();
    playback.observe(f.before,f.start.events);
    assert.deepEqual(enemyBriefings(f.before,playback),[]);
    playback.skip();
    const rows=enemyBriefings(f.before,playback);
    assert.deepEqual(rows.map(r=>r.name),['拾铁巨蚁 1/2','拾铁巨蚁 2/2']);
    assert.equal(rows[0].pages[0].text,'尚未行动。');
    assert.match(rows[0].pages.at(-1).title,/安眠雾弹.*0 发/);
    const s=clone(f.before);
    for(let turn=1;turn<=4;turn++) {
        s.battle.round=turn;
        const act=(row,kind,actionName)=>({type:'BattleActionResolved',data:{battleId:s.battle.id,
            actorId:row.id,kind,actionName,text:actionName}});
        if(turn===4)playback.setAnimations(false);
        playback.observe(s,[act(rows[0],'aim','架炮'+turn),act(rows[1],'guard','躲藏'+turn)]);
        if(turn===1){
            playback.advance(10);
            assert.equal(playback.enemyActions.size,0);
            assert.deepEqual(enemyBriefings(s,playback),[]);
            playback.advance(3000);
        } else if(turn<4) playback.skip();
        playback.skip();
    }
    const [a,b]=enemyBriefings(s,playback);
    assert.equal(a.pages[0].text,'第 2 回合　架炮2\n第 3 回合　架炮3\n第 4 回合　架炮4');
    assert.equal(b.pages[0].text,'第 2 回合　躲藏2\n第 3 回合　躲藏3\n第 4 回合　躲藏4');
    s.ecs.entities.find(e=>e.components.battleUnit?.unitId===a.id).components.battleUnit.hp=0;
    const last=enemyBriefings(s,playback);
    assert.equal(last.length,1);
    assert.equal(last[0].name,'拾铁巨蚁');
    assert.equal(last[0].pages[0].text,b.pages[0].text);
    playback.observe({...s,battle:null});
    assert.equal(playback.enemyActions.size,0);
});

test('battle intel matches each posted witness and shows shell load and gun condition for this driver only',()=>{
    const {fieldBounties}=require('../.logic-build/simulation/systems/FieldBountySystem');
    const {encounterTables,enemies,RIVETJAW_OBJECT}=require('../.logic-build/content/definitions/BattleDefinition');
    const f=fixture({formation:['bug','bug']}), playback=new BattlePlayback();
    playback.observe(f.before);playback.skip();
    for (const target of fieldBounties) {
        const s=clone(f.before);
        s.battle.bountyId=target.id;
        const id=encounterTables[target.tableId][0].enemies[0];
        Object.assign(s.ecs.entities.find(e=>e.components.battleUnit?.unitId===f.target).components.battleUnit,
            {name:target.label,definitionId:id});
        const info=()=>enemyBriefings(s,playback)[0];
        assert.equal(info().pages.some(p=>p.tab==='口信'),false);
        s.flags[target.id+'.seen']=true;
        const before=clone(s);
        assert.equal(info().pages.find(p=>p.tab==='口信').text,target.report.tracking);
        assert.equal(info().wanted,true);
        assert.equal(info().pages.some(p=>p.tab==='通话'),false);
        assert.deepEqual(s,before);
        s.flags[target.id+'.radio']=true;
        const call=info().pages.find(p=>p.tab==='通话');
        if (target.radio) {
            assert.equal(call.text,'「'+target.radio.calls.tracking.question+'」\n'+target.radio.calls.tracking.answer);
            assert.equal(call.title,info().pages.find(p=>p.tab==='口信').title);
            assert.equal(enemyBriefings(s,playback)[1].pages.some(p=>p.tab==='通话'),false);
        } else assert.equal(call,undefined);
        const mechanical=enemies[id].bodyKind==='mechanical';
        const shell=mechanical ? 'shell.bore' : 'shell.drowse';
        const car=s.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
        car.loadedShells={[shell]:2};
        assert.match(info().pages.at(-1).title,mechanical ? /钻壳弹.*2 发/ : /安眠雾弹.*2 发/);
        assert.match(info().pages.at(-1).text,/可在「炮弹」/);
        car.partDamage={mainGun:'broken'};
        assert.match(info().pages.at(-1).text,/主炮已损坏/);
        s.ecs.entities[0].components.driver.mode='walk';
        assert.match(info().pages.at(-1).title,/步战中/);
    }
    const jaw=clone(f.before);
    jaw.battle.sourceObjectId=RIVETJAW_OBJECT; jaw.flags.R01_BOUNTY_NOTICE=true;
    jaw.ecs.entities.find(e=>e.components.battleUnit?.unitId===f.target).components.battleUnit.definitionId='jaw';
    assert.match(enemyBriefings(jaw,playback)[0].pages.find(p=>p.tab==='口信').text,/铆牙/);
});

test('intel can prepare the matching shell on the second enemy without committing or overwriting an invalid selection',()=>{
    const f=fixture({formation:['ant','ant'],loadedShells:{'shell.drowse':1,'shell.bore':1}});
    const menu=new BattleMenu(),s=f.before,original=clone(s);
    const second=s.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy')[1].components.battleUnit.unitId;
    const playback=new BattlePlayback();playback.observe(s);playback.skip();
    const intel=state=>enemyBriefings(state,playback)[1].pages.find(p=>p.tab==='弹种');
    menu.observe(s);menu.choose('items',s,true);
    assert.equal(intel(s).shellId,'shell.drowse');
    assert.equal(menu.aimFromIntel(s,second,'shell.bore'),undefined);
    assert.equal(menu.aimFromIntel(s,'gone','shell.drowse'),undefined);
    assert.equal(menu.page,'items');
    for(const change of [{ammo:0,loadedShells:{}},{partDamage:{mainGun:'broken'}}]){
        const other=clone(s);
        Object.assign(other.ecs.entities.find(e=>e.components.vehicle).components.vehicle,change);
        assert.equal(intel(other).shellId,undefined);
        assert.equal(menu.aimFromIntel(other,second,'shell.drowse'),undefined);
        assert.equal(menu.page,'items');
    }
    const onFoot=clone(s);
    onFoot.ecs.entities.find(e=>e.components.driver).components.driver.mode='walk';
    assert.equal(intel(onFoot).shellId,undefined);
    assert.equal(menu.aimFromIntel(onFoot,second,'shell.drowse'),undefined);
    const choice=menu.aimFromIntel(s,second,'shell.drowse');
    assert.equal(menu.page,'targets');
    const row=menu.view(s,true).entries[choice.targetCursor];
    assert.equal(menu.targetForEntry(row.id,s),'enemy:'+second);
    assert.match(menu.targetPreview(row.id,s).detail,/目标 2\/2/);
    menu.choose('back',s,true);
    assert.equal(menu.view(s,true).entries[choice.ammoCursor].id,'shell.drowse');
    menu.choose('back',s,true);
    assert.equal(menu.view(s,true).entries[choice.commandCursor].id,'ammo');
    assert.deepEqual(s,original);
});

test('switching weapons keeps a numbered aim through group fire and pays for exactly one confirmed shell',()=>{
    const f=fixture({formation:['ant','ant'],loadedShells:{'shell.fragment':1,'shell.bore':2}});
    const s=f.before,menu=new BattleMenu();menu.observe(s);
    const original=clone(s);
    assert.equal(menu.cycleWeapon(s,1),undefined);
    menu.choose('main',s,true);
    const row=menu.view(s,true).entries[0];
    const ids=s.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.unitId);
    menu.cycleTarget(row.id,1,s);
    const preview=()=>menu.targetPreview(row.id,s);
    assert.deepEqual(preview().ids,[ids[1]]);
    assert.equal(menu.cycleWeapon(s,1).label,'破片弹');
    assert.deepEqual(preview().ids,ids);
    assert.equal(menu.cycleTarget(row.id,1,s),false);
    assert.equal(menu.cycleWeapon(s,1).label,'钻壳弹');
    assert.deepEqual(preview().ids,[ids[1]]);
    assert.equal(menu.cycleWeapon(s,1).label,'主炮');
    assert.equal(menu.cycleWeapon(s,-1).label,'钻壳弹');
    assert.deepEqual(s,original);
    const action=menu.choose(menu.targetForEntry(row.id,s),s,true);
    assert.equal(action.shellId,'shell.bore');assert.equal(action.targetId,ids[1]);
    const fired=f.command(action);
    assert.ok(fired.ok,fired.error);
    const car=fired.snapshot.ecs.entities[1].components.vehicle;
    assert.equal(car.ammo,original.ecs.entities[1].components.vehicle.ammo);
    assert.deepEqual(car.loadedShells,{'shell.fragment':1,'shell.bore':1});
    menu.observe(fired.snapshot,fired.events);
    assert.equal(menu.view(fired.snapshot,true).entries[menu.cursorForPage(fired.snapshot)].id,'ammo');
    menu.choose('ammo',fired.snapshot,true);
    assert.equal(menu.view(fired.snapshot,true).entries[menu.cursorForPage(fired.snapshot)].id,'shell.bore');
});

test('switching to a full-field weapon and back restores the previous enemy row',()=>{
    const f = fixture({formation:['bug','ant']});
    const snapshot = clone(f.before);
    const car = snapshot.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    car.special = 'item.fc.58';
    car.specialAmmo = 2;
    const menu = new BattleMenu();
    menu.observe(snapshot);
    menu.choose('main',snapshot,true);
    const before = menu.view(snapshot,true).entries[1].id;
    assert.equal(menu.targetPreview(before,snapshot).ids.length,1);
    const change = menu.cycleWeapon(snapshot,1,1);
    assert.equal(change.weapon,'special');
    const all = menu.view(snapshot,true).entries[change.targetCursor];
    assert.equal(all.label,'敌方全体 ×2');
    assert.match(all.detail,/LI旋炮.*敌方全体.*2 → 1 发/);
    const targets = menu.targetPreview(all.id,snapshot).ids;
    assert.equal(targets.length,2);
    const playback = new BattlePlayback();
    playback.observe(snapshot);playback.skip();
    for (const portrait of [false,true]) {
        const scene = composeBattleScene(assets,snapshot,playback,0,'',targets,portrait);
        assert.equal(scene.over.filter(shape=>shape.color==='#fff0ac').length,10);
    }
    const restore = menu.cycleWeapon(snapshot,-1,change.targetCursor);
    assert.equal(menu.view(snapshot,true).entries[restore.targetCursor].id,before);
    assert.equal(car.specialAmmo,2);
});

test('quick weapon selection skips missing, broken and empty mounts while keeping special rounds independent',()=>{
    const s=clone(fixture().before),menu=new BattleMenu();menu.observe(s);
    const car=s.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    menu.choose('main',s,true);
    assert.equal(menu.weaponChoices(s),undefined);
    car.secondaryGun='item.r01.20mm';car.special='item.r01.impulse_bay';car.specialAmmo=2;
    car.loadedShells={'shell.drowse':1};
    assert.equal(menu.cycleWeapon(s,1).label,'副炮');
    assert.equal(menu.cycleWeapon(s,1).label,'S-E');
    assert.equal(menu.cycleWeapon(s,1).label,'安眠雾弹');
    car.ammo=0;
    assert.equal(menu.cycleWeapon(s,1).label,'副炮');
    car.partDamage={mainGun:'broken'};
    assert.equal(menu.cycleWeapon(s,-1).label,'S-E');
    assert.equal(menu.cycleWeapon(s,-1).label,'副炮');
    car.specialAmmo=0;
    assert.equal(menu.cycleWeapon(s,1),undefined);
    assert.equal(menu.view(s,true).heading,'副炮 · 选择目标');
    menu.choose('back',s,true);s.ecs.entities[0].components.driver.mode='walk';
    menu.choose('attack',s,true);
    assert.equal(menu.cycleWeapon(s,1),undefined);
});

test('single-target weapons cycle within one enemy row and commit only the chosen unit', () => {
    const f = fixture({ formation: ['bug', 'bug'] });
    const menu = new BattleMenu();
    menu.observe(f.before);
    const units = snapshot => snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy').map(e => e.components.battleUnit);
    const [first, second] = units(f.before);
    const committed = f.world.snapshot();
    menu.choose('main',f.before,true);
    const [row, back] = menu.view(f.before,true).entries;
    assert.match(row.label,/×2$/);
    assert.equal(back.id,'back');
    assert.equal(menu.targetForEntry(row.id,f.before),`enemy:${first.unitId}`);
    assert.equal(menu.cycleTarget(row.id,-1,f.before),true,'left wraps to the last living enemy');
    assert.deepEqual(menu.targetPreview(row.id,f.before),{ids:[second.unitId],detail:'目标 2/2',canCycle:true});
    assert.equal(menu.cycleTarget(row.id,1,f.before),true,'right wraps back to the first living enemy');
    assert.equal(menu.targetForEntry(row.id,f.before),`enemy:${first.unitId}`);
    assert.equal(menu.cycleTarget(row.id,1,f.before),true);

    const casualty = clone(f.before);
    units(casualty)[1].hp = 0;
    assert.equal(menu.cycleTarget(row.id,1,casualty),false);
    assert.deepEqual(menu.targetPreview(row.id,casualty).ids,[first.unitId]);
    assert.equal(menu.targetForEntry(row.id,f.before),`enemy:${second.unitId}`);
    menu.choose('back',f.before,true);
    assert.deepEqual(f.world.snapshot(),committed,'selection and back must spend neither the turn nor ammunition');

    menu.choose('main',f.before,true);
    assert.equal(menu.targetForEntry(row.id,f.before),`enemy:${first.unitId}`);
    menu.cycleTarget(row.id,1,f.before);
    const action = menu.choose(menu.targetForEntry(row.id,f.before),f.before,true);
    const turn = f.command(action);
    assert.equal(turn.ok,true,turn.error);
    assert.equal(turn.events.find(event => event.type === 'BattleActionResolved' && event.data.weapon === 'main').data.targetId,second.unitId);
    assert.deepEqual(units(turn.snapshot).filter(u => u.hp > 0).map(u => u.unitId),[first.unitId]);
    assert.equal(turn.snapshot.ecs.entities[1].components.vehicle.ammo,committed.ecs.entities[1].components.vehicle.ammo-1);
});

test('group attacks mark the living group while direct clicks still resolve to that group', () => {
    const f = fixture({ formation: ['bug','bug'], mode: 'walk', worn: { weapon: 'item.r01.cluster_blaster' } });
    const menu = new BattleMenu();
    menu.observe(f.before);
    assert.equal(menu.view(f.before,true).entries[0].label,'组攻');
    assert.match(menu.view(f.before,true).entries[0].hint,/同组全体/);
    menu.choose('attack',f.before,true);
    const row = menu.view(f.before,true).entries[0];
    const preview = menu.targetPreview(row.id,f.before);
    assert.equal(preview.ids.length,2);
    assert.equal(preview.canCycle,false);
    assert.equal(menu.cycleTarget(row.id,1,f.before),false);
    const selected = menu.choose(`enemy:${preview.ids[1]}`,f.before,true);
    assert.equal(selected.weapon,'personal');
    assert.equal(selected.targetId,preview.ids[1],'clicking a member of the group still selects that group');
});

test('the waiting first vehicle has no battle transport or boarding action until accepted', () => {
    const snapshot = clone(fixture({mode:'walk'}).before);
    const hero = snapshot.ecs.entities[0].components;
    const tank = snapshot.ecs.entities[1].components;
    tank.position = {...hero.position};
    snapshot.flags.R01_HUNTER_START = true;
    delete snapshot.flags.R01_FIRST_TANK;
    const menu = new BattleMenu();
    menu.observe(snapshot);
    assert.equal(battleMember(snapshot).transport,undefined,'do not expose SP or ammunition from the pending vehicle');
    menu.choose('auxiliary',snapshot,true);
    menu.choose('boarding',snapshot,true);
    assert.match(menu.view(snapshot,true).context,/验收.*回收工/);
    assert.equal(menu.view(snapshot,true).entries.find(e => e.id === 'board').enabled,false);
    assert.equal(menu.choose('board',snapshot,true),null);

    snapshot.flags.R01_FIRST_TANK = true;
    assert.equal(battleMember(snapshot).transport,tank);
    assert.equal(menu.view(snapshot,true).entries.find(e => e.id === 'board').enabled,true);
    assert.deepEqual(menu.choose('board',snapshot,true),{type:'ChangeTravelMode',mode:'drive'});
});

test('boarding submenu cancels freely, limits weapons by mode and rejects boarding away from the tank',()=>{
    const f=fixture({hp:30}),menu=new BattleMenu();menu.observe(f.before);
    const committed=JSON.stringify(f.world.snapshot());
    menu.choose('auxiliary',f.before,true);
    assert.deepEqual(menu.view(f.before,true).entries.map(e=>e.label),['乘降','防御','逃跑','返回']);
    menu.choose('boarding',f.before,true);assert.equal(menu.page,'boarding');
    menu.choose('back',f.before,true);assert.equal(menu.page,'auxiliary');
    menu.choose('back',f.before,true);assert.equal(menu.page,'commands');assert.equal(JSON.stringify(f.world.snapshot()),committed);
    menu.choose('items',f.before,true);assert.deepEqual(menu.choose('heal',f.before,true),{type:'Item',itemId:'heal'});
    menu.choose('auxiliary',f.before,true);menu.choose('boarding',f.before,true);assert.equal(menu.choose('disembark',f.before,false),null);
    const action=menu.choose('disembark',f.before,true);assert.deepEqual(action,{type:'ChangeTravelMode',mode:'walk'});
    const down=f.command(action);assert.equal(down.ok,true);menu.observe(down.snapshot);
    assert.deepEqual(menu.view(down.snapshot,true).entries.map(e=>e.label),['攻击','装备','道具','辅助']);
    menu.choose('loadout',down.snapshot,true);assert.match(menu.view(down.snapshot,true).context,/武器.*防具/);
    menu.choose('back',down.snapshot,true);
    assert.equal(menu.choose('main',down.snapshot,true),null);
    menu.choose('attack',down.snapshot,true);assert.equal(menu.page,'targets');
    assert.deepEqual(menu.choose(`enemy:${f.target}`,down.snapshot,true),{type:'Attack',targetId:f.target,weapon:'personal'});
    menu.choose('auxiliary',down.snapshot,true);menu.choose('boarding',down.snapshot,true);assert.deepEqual(menu.choose('board',down.snapshot,true),{type:'ChangeTravelMode',mode:'drive'});
    const remote=clone(down.snapshot);remote.ecs.entities[1].components.position.x++;
    menu.choose('auxiliary',remote,true);menu.choose('boarding',remote,true);assert.match(menu.view(remote,true).context,/不在身边/);
    assert.equal(menu.choose('board',remote,true),null);
});

test('boarding playback switches the sprite and status at its own cue after earlier initiative events',()=>{
    const f=fixture({table:'encounter.r01.bounty',slowCrew:true}),p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();
    const down=f.command({type:'ChangeTravelMode',mode:'walk'});assert.equal(down.ok,true);
    const cues=down.events.filter(e=>e.type==='BattleActionResolved');assert.equal(cues[0].data.weapon,'enemy');
    p.observe(down.snapshot,down.events);assert.equal(p.mode,'drive');
    const texture=()=>composeBattleScene(assets,down.snapshot,p,1000,'').sprites.some(s=>s.texture==='tank-battle-atlas');
    assert.equal(texture(),true);p.advance(850+259);assert.equal(p.mode,'drive');assert.equal(texture(),true);
    p.advance(1);assert.equal(p.mode,'walk');assert.equal(texture(),false);assert.match(p.records.at(-1),/下车/);
    assert.equal(p.takeSounds().at(-1),'leave');p.skip();assert.equal(p.mode,'walk');
    const up=f.command({type:'ChangeTravelMode',mode:'drive'});assert.equal(up.ok,true);
    p.observe(up.snapshot,up.events);assert.equal(p.mode,'walk');p.advance(260);assert.equal(p.mode,'drive');assert.deepEqual(p.takeSounds(),['board']);
    p.skip();assert.equal(p.sp,up.snapshot.ecs.entities[1].components.vehicle.sp);
});

test('battle supplies preview capped restoration and prefer a stocked remedy for the affected target',()=>{
    const gear=['item.heal','item.heal','item.repair','item.r01.buffer_gel','item.r01.armor_rinse']
        .map((templateId,i)=>({templateId,instanceId:'supply.'+i}));
    const f=fixture({hp:73,sp:20,gear}),s=clone(f.before);
    const vehicle=s.ecs.entities.find(e=>e.components.vehicle).components.vehicle;
    vehicle.corrosion=3;
    const menu=new BattleMenu();menu.observe(s);menu.choose('items',s,true);
    const view=menu.view(s,true), find=id=>view.entries.find(o=>o.id===id);
    assert.equal(find('heal').count,2);
    assert.match(find('heal').detail,/HP 73 → 80/);
    assert.match(find('repair').detail,/PAG40.*SP 20 → 60/);
    assert.equal(find('cleanse_person').enabled,false);
    assert.equal(find('cleanse_vehicle').preferred,true);
    assert.match(find('cleanse_vehicle').detail,/酸蚀 3 回合 → 解除/);
    assert.match(view.context,/战车酸蚀 3 回合/);
    menu.choose('back',s,true);
    assert.equal(menu.page,'commands');assert.equal(vehicle.corrosion,3);
    const foot=fixture({mode:'walk',gear,worn:{corrosion:2}});
    menu.observe(foot.before); menu.choose('items',foot.before,true);
    const options=menu.view(foot.before,true).entries;
    assert.equal(options.find(o=>o.preferred)?.id,'cleanse_person');
    assert.ok(!options.some(o=>o.id==='cleanse_vehicle'),'a dismounted actor does not list vehicle-only supplies');
    assert.ok(options.filter(o=>o.id!=='back').every(o=>o.count>0));
});

test('item availability and defensive confirmations use submenus without consuming unavailable items',()=>{
    const f=fixture({hp:80,sp:'full'}),menu=new BattleMenu();menu.observe(f.before);
    menu.choose('items',f.before,true);
    assert.equal(menu.choose('heal',f.before,true),null);assert.equal(menu.choose('repair',f.before,true),null);
    menu.choose('back',f.before,true);menu.choose('auxiliary',f.before,true);menu.choose('defend',f.before,true);
    assert.deepEqual(menu.choose('confirm',f.before,true),{type:'Defend'});
    menu.choose('auxiliary',f.before,true);menu.choose('flee',f.before,true);menu.choose('back',f.before,true);assert.equal(menu.page,'auxiliary');
    menu.choose('back',f.before,true);
    const empty=clone(f.before);empty.ecs.entities.find(e=>e.components.vehicle).components.vehicle.ammo=0;
    assert.equal(menu.choose('main',empty,true),null);assert.equal(menu.page,'commands');
});

test('battle preview identifies group weapons and the actual slot without changing the live loadout',()=>{
    const f=fixture({mode:'walk',gear:[
        {instanceId:'pocket.cluster',templateId:'item.r01.cluster_blaster'},
        {instanceId:'pocket.gloves',templateId:'item.r01.work_gloves'},
    ]});
    const menu=new BattleMenu(true);
    menu.observe(f.before);menu.choose('loadout',f.before,true);
    const entries=menu.view(f.before,true).entries;
    const weapon=entries.find(e=>e.id==='equip:pocket.cluster');
    assert.match(weapon.detail,/弩 → 长枪\n攻击 12 → 48　防御 6 → 6　同组全体/);
    assert.match(entries.find(e=>e.id==='equip:pocket.gloves').detail,/手部防具　空 →/);
    menu.choose('back',f.before,true);
    assert.deepEqual(f.world.snapshot(),f.before);
});

test('foot combat can equip and remove carried gear without a turn, and the next attack uses the new weapon',()=>{
    const gear = [
        { instanceId: 'pocket.carbine', templateId: 'item.r01.carbine' },
        { instanceId: 'pocket.carbine.copy', templateId: 'item.r01.carbine' },
        { instanceId: 'pocket.rifle', templateId: 'item.r02.short_rifle' },
        { instanceId: 'pocket.vest', templateId: 'item.r01.vest' },
        { instanceId: 'pocket.engine', templateId: 'part.r01.cargo_engine' },
    ];
    const f = fixture({ mode: 'walk', gear });
    const inspect = new BattleMenu();
    inspect.observe(f.before);
    inspect.choose('loadout',f.before,true);
    assert.deepEqual(inspect.view(f.before,true).entries.map(entry => entry.id),['back']);
    const menu = new BattleMenu(true);
    const playback = new BattlePlayback();
    playback.observe(f.before,f.start.events);
    playback.skip();
    menu.observe(f.before);
    menu.choose('loadout', f.before, true);
    assert.deepEqual(menu.view(f.before,true).entries.map(entry => entry.id), ['equip:pocket.carbine','equip:pocket.rifle','equip:pocket.vest','back']);
    assert.match(menu.view(f.before,true).entries[0].label, /攻击 12→22/);
    assert.equal(menu.choose('equip:pocket.carbine',f.before,false), null);
    const change = (id, expectedText) => {
        const action = menu.choose(id,f.world.snapshot(),true);
        assert.ok(action,id);
        const result = f.command(action);
        assert.equal(result.ok,true,result.error);
        assert.deepEqual(result.events.map(e => e.type), ['BattleEquipmentChanged']);
        assert.match(result.events[0].data.text, expectedText);
        assert.deepEqual(result.snapshot.battle,f.before.battle);
        assert.deepEqual(result.snapshot.random,f.before.random);
        assert.equal(result.snapshot.ecs.entities[0].components.actor.hp,80);
        playback.observe(result.snapshot,result.events);
        assert.equal(playback.busy,false);
        assert.deepEqual(playback.records,[]);
        assert.equal(menu.page,'loadout');
        return result.snapshot;
    };
    change('equip:pocket.carbine',/已装备短枪/);
    assert.ok(!menu.view(f.world.snapshot(),true).entries.some(entry => entry.id === 'equip:pocket.carbine.copy'));
    const refreshed = change('equip:pocket.rifle',/已装备火枪/);
    assert.deepEqual(refreshed.ecs.entities[2].components.inventory.items.find(item=>item.instanceId==='pocket.carbine'),gear[0]);
    const armored = change('equip:pocket.vest', /已装备皮衣/);
    assert.equal(armored.ecs.entities[0].components.battleUnit.attack,35);
    assert.equal(armored.ecs.entities[0].components.battleUnit.defense,12);
    assert.match(menu.view(armored,true).context,/火枪.*皮衣/);
    const unarmored = change('unequip:armor', /已卸下皮衣/);
    assert.equal(unarmored.ecs.entities[0].components.battleUnit.defense,6);
    assert.deepEqual(unarmored.ecs.entities[2].components.inventory.items.find(item=>item.instanceId==='pocket.vest'),gear[3]);
    menu.choose('back',unarmored,true);
    menu.choose('attack',unarmored,true);
    const attack = menu.choose(`enemy:${f.target}`, unarmored, true);
    const damage = result => result.events.find(e=>e.type==='BattleActionResolved' && e.data.weapon==='personal').data.damage;
    const normal = fixture({ mode: 'walk' });
    assert.equal(damage(f.command(attack)) - damage(normal.command({...attack,targetId:normal.target})),23);
    assert.equal(f.world.snapshot().battle.round,1);
});

test('battle equipment rejects forged, stale and settled commands and preserves legacy equipped IDs safely',()=>{
    const tool = { instanceId: 'starter.weapon', templateId: 'part.r01.cargo_engine' };
    const equip = { type: 'Equip', action: 'equip', instanceId: tool.instanceId };
    const f = fixture({ mode: 'walk', gear: [tool], worn: { weapon: 'item.r01.carbine' } });
    function rejected(owner, action, error, id = owner.before.battle.id) {
        const before = owner.world.snapshot();
        const result = owner.world.dispatch(before.commandSequence+1,{type:'BattleAction',battleId:id,action});
        assert.equal(result.ok,false);
        assert.match(result.error,error);
        assert.deepEqual(result.snapshot,before);
    }
    const takeOff = { type: 'Equip', action: 'unequip', slot: 'weapon' };
    rejected(f,takeOff,/Stale battle command/,'old-battle');
    rejected(f,equip,/背包中没有这件装备/);
    rejected(f,{...equip,instanceId:'missing'},/背包中没有/);
    rejected(f,{...equip,action:'bogus'},/无效的换装指令/);
    rejected(fixture({ gear: [tool] }),equip,/请下车/);
    const result = f.command(takeOff);
    assert.equal(result.ok,true,result.error);
    const spare = result.snapshot.ecs.entities[2].components.inventory.items.find(item=>item.templateId==='item.r01.carbine');
    assert.notEqual(spare.instanceId,tool.instanceId);
    assert.equal(f.command({type:'Flee'}).snapshot.battle.phase,'result');
    rejected(f,takeOff,/not awaiting a command/);
    const done = f.world.dispatch(f.world.snapshot().commandSequence+1,{type:'FinishBattle',battleId:f.before.battle.id});
    assert.equal(done.ok,true,done.error);
    assert.doesNotThrow(()=>GameWorld.restore(f.maps,done.snapshot));
});

test('a full pack blocks unequipping but lets the old weapon occupy the incoming weapon’s slot',()=>{
    const spare = { instanceId:'pocket.rifle', templateId:'item.r02.short_rifle' };
    const fillers = Array.from({length:7},(_,index)=>({ instanceId:`pocket.pad.${index}`, templateId:'item.r01.impact_pad' }));
    const f = fixture({ mode:'walk', gear:[spare,...fillers], worn:{ weapon:'item.r01.carbine' } });
    const menu = new BattleMenu(true);
    menu.observe(f.before);
    menu.choose('loadout',f.before,true);
    const entries = menu.view(f.before,true).entries;
    assert.equal(entries.find(entry=>entry.id==='equip:pocket.rifle').enabled,true);
    const blocked = entries.find(entry=>entry.id==='unequip:weapon');
    assert.equal(blocked.enabled,false);
    assert.match(blocked.label,/库存已满/);
    const rejected = f.command({ type:'Equip', action:'unequip', slot:'weapon' });
    assert.equal(rejected.ok,false);
    assert.deepEqual(rejected.snapshot,f.before);
    const result = f.command(menu.choose('equip:pocket.rifle',f.before,true));
    assert.equal(result.ok,true,result.error);
    const inventory = result.snapshot.ecs.entities[2].components.inventory;
    assert.equal(inventory.items.length,8);
    assert.equal(inventory.equippedIds.weapon,spare.instanceId);
    assert.ok(inventory.items.some(item=>item.templateId==='item.r01.carbine'));
});

test('target buttons group living enemies by name, count remaining enemies and keep a shot single-target',()=>{
    const f=fixture({formation:['ant','ant']}),menu=new BattleMenu();menu.observe(f.before);
    assert.equal(menu.view(f.before,true).context,'敌方　拾铁巨蚁×2');
    menu.choose('main',f.before,true);
    let view=menu.view(f.before,true);assert.deepEqual(view.entries.map(e=>e.label),['拾铁巨蚁×2','返回']);
    assert.equal(view.context,'');
    const targets=f.before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit);
    const action=menu.choose(view.entries[0].id,f.before,true);assert.equal(action.targetId,targets[0].unitId);
    const turn=f.command(action);assert.equal(turn.ok,true);
    assert.equal(turn.snapshot.ecs.entities.find(e=>e.components.battleUnit?.unitId===targets[0].unitId).components.battleUnit.hp,0);
    assert.equal(turn.snapshot.ecs.entities.find(e=>e.components.battleUnit?.unitId===targets[1].unitId).components.battleUnit.hp,targets[1].hp,'group selection must not turn the cannon into an area attack');
    menu.choose('main',turn.snapshot,true);
    view=menu.view(turn.snapshot,true);assert.deepEqual(view.entries.map(e=>e.label),['拾铁巨蚁×1','返回']);
    assert.equal(menu.choose(`enemy:${targets[0].unitId}`,turn.snapshot,true),null);
    assert.equal(menu.choose(view.entries[0].id,turn.snapshot,true).targetId,targets[1].unitId);
    const direct=new BattleMenu();direct.observe(f.before);direct.choose('main',f.before,true);
    assert.equal(direct.choose(`enemy:${targets[1].unitId}`,f.before,true).targetId,targets[1].unitId,'clicking a duplicate sprite still selects that exact living enemy');
    const mixed=fixture({formation:['ant','snail']}),other=new BattleMenu();other.observe(mixed.before);other.choose('main',mixed.before,true);
    assert.deepEqual(other.view(mixed.before,true).entries.map(e=>e.label),['拾铁巨蚁×1','锅壳蜗牛×1','返回']);
});

test('same-species targets keep command numbers through a kill, counterattack, skip and final report', () => {
    for (const chosen of [0, 1]) {
        const f = fixture({formation:['ant','ant']});
        const ids = f.before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.unitId);
        const p = new BattlePlayback();
        p.observe(f.before,f.start.events); p.skip();
        const turn = f.command({type:'Attack',weapon:'main',targetId:ids[chosen]});
        const raw = JSON.stringify(turn);
        const label = '拾铁巨蚁 ' + (chosen+1) + '/2';
        const other = '拾铁巨蚁 ' + (2-chosen) + '/2';
        const turns = turn.events.filter(e=>e.type==='BattleActionResolved');
        assert.ok(turns.some(e=>e.data.targetId===ids[chosen] && e.data.defeated));
        assert.ok(turns.some(e=>e.data.actorId===ids[1-chosen]));
        p.observe(turn.snapshot,turn.events);
        for (const {data} of turns) {
            p.advance(0);
            const before = battleActionReadout(turn.snapshot,p);
            if (data.weapon==='main') {
                assert.equal(before.target, '→ ' + label);
                assert.equal(before.outcome, '');
                p.advanceAction();
                assert.equal(battleActionReadout(turn.snapshot,p).target, before.target);
                assert.ok(p.records.at(-1).includes('攻击' + label));
            } else {
                assert.equal(before.actor, other);
                if (!p.impacted) p.advanceAction();
                assert.ok(p.records.at(-1).startsWith(other + ' '));
            }
            p.advanceAction();
        }
        assert.equal(p.busy,false);
        assert.equal(JSON.stringify(turn),raw,'the replay must not rename domain entities or events');
        const fast = new BattlePlayback();
        fast.observe(f.before); fast.skip(); fast.observe(turn.snapshot,turn.events); fast.skip();
        assert.deepEqual(fast.records, p.records);
        const end = f.command({type:'Attack',weapon:'main',targetId:ids[1-chosen]});
        p.observe(end.snapshot,end.events); p.advance(0);
        assert.equal(battleActionReadout(end.snapshot,p).target,'→ 拾铁巨蚁');
        p.skip();
        const report = completedBattleReport(end.snapshot,p);
        assert.ok(report.pages[0].includes(label) && report.pages[0].includes(other));
        assert.doesNotMatch(report.pages.at(-1),/\d\/\d/);
    }
});

test('a player named like an enemy keeps their name when targets and extra hits are numbered', () => {
    const f = fixture({formation:['ant','ant']});
    const p = new BattlePlayback();
    p.observe(f.before); p.skip();
    const second = f.before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy')[1].components.battleUnit.unitId;
    const data = { battleId:f.before.battle.id, kind:'splash', actorId:'actor.protagonist', actorName:'拾铁巨蚁',
        targetId:second, targetName:'拾铁巨蚁', text:'拾铁巨蚁攻击拾铁巨蚁，造成 3 伤害。', damage:3 };
    p.observe(f.before,[{type:'BattleActionResolved',data}]); p.advance(0);
    const read = battleActionReadout(f.before,p);
    assert.equal(read.actor,'拾铁巨蚁');
    assert.equal(read.target,'→ 拾铁巨蚁 2/2');
    assert.equal(p.caption,'拾铁巨蚁攻击拾铁巨蚁 2/2，造成 3 伤害。');
});

test('cannon sound, barrel, shell, hit points and blast use one timeline at every playback speed', () => {
    const fps = require('../../art/fc_combat/manifest.json').fps;
    const [, fire, hit] = assets.battle.provenance.cannon.reference.match(/projectile frame (\d+).*impact frame (\d+)/);
    const flight = (hit - fire) * 1000 / fps;
    const f = fixture({table:'encounter.r01.bounty'});
    const turn = f.command({type:'Attack',weapon:'main',targetId:f.target});
    const shot = turn.events.find(e=>e.data.weapon==='main');
    assert.ok(shot && !shot.data.miss);
    for (const speed of [1, 2, 4]) {
        const p = new BattlePlayback();
        p.speed = speed;
        p.observe(f.before,f.start.events); p.skip(); p.observe(turn.snapshot,[shot]); p.advance(0);
        const scene = () => composeBattleScene(assets, turn.snapshot, p, p.elapsed, f.target);
        const shell = () => shotArt(scene(),'shell');
        const initialHp = p.enemyHp[f.target];
        assert.ok(Math.abs(cueImpact(p.current)-flight) < 1e-6);
        for (const key of ['cannon-hit-01','cannon-hit-27','cannon-hit-ground']) {
            const duration = assets.battle.effects.animations[key].reduce((ms,f)=>ms+f.durationMs,0);
            const cue={...p.current,mainGunId:key==='cannon-hit-ground'?'item.fc.54':p.current.mainGunId};
            assert.ok(Math.abs(cueDuration(cue)-cueImpact(cue)-duration) < 1e-6);
        }
        assert.deepEqual(p.takeSounds(),['cannon']);
        assert.ok(shotArt(scene(),'muzzle'));
        assert.equal(shell(),undefined);
        p.advance(20/speed);
        const start = shell();
        p.advance(150 / speed);
        const midway = shell();
        p.advance(150 / speed);
        assert.ok(Math.abs(midway.x - (start.x + shell().x)/2) <= 1, 'recoil cannot drag a flying shell');
        assert.equal(p.enemyHp[f.target], initialHp);
        assert.equal(p.caption, '');
        assert.deepEqual(p.takeSounds(), []);
        p.advanceAction();
        assert.equal(shell(), undefined);
        assert.ok(scene().sprites.some(s=>s.texture==='battle-effects'));
        assert.deepEqual(p.takeSounds(), ['cannonImpact']);
        assert.equal(p.enemyHp[f.target], shot.data.targetHp);
        assert.ok(p.enemyHp[f.target] < initialHp);
        assert.equal(p.caption, shot.data.text);
        p.advanceAction();
        assert.equal(p.busy, false);
        assert.deepEqual(p.takeSounds(), []);

        const timed = new BattlePlayback();
        timed.speed = speed;
        timed.observe(f.before, f.start.events); timed.skip(); timed.observe(turn.snapshot,[shot]); timed.advance(0);
        assert.deepEqual(timed.takeSounds(), ['cannon']);
        for (let frame = 0; frame < hit - fire; frame += speed) {
            assert.equal(timed.impacted, false);
            assert.equal(timed.enemyHp[f.target], initialHp);
            timed.advance(1000 / fps);
        }
        assert.equal(timed.impacted, true);
        assert.equal(timed.enemyHp[f.target], shot.data.targetHp);
        assert.deepEqual(timed.takeSounds(), ['cannonImpact']);
    }
});

test('the 45 cannon sounds at impact and the legacy driver effects remain available',()=>{
    const f=fixture(),turn=f.command({type:'Attack',weapon:'main',targetId:f.target});
    const shot=turn.events.find(e=>e.data.weapon==='main'),p=new BattlePlayback();assert.ok(shot);
    p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,[shot]);p.advance(0);
    assert.deepEqual(p.takeSounds(),['cannon']);p.advance(CANNON_FLIGHT_MS-1);assert.deepEqual(p.takeSounds(),[]);
    p.advance(1);assert.deepEqual(p.takeSounds(),['cannonImpact']);p.advance(50);assert.deepEqual(p.takeSounds(),[]);
    assert.equal(assets.battle.sounds.cannon,'battle-cannon-original');assert.equal(assets.battle.sounds.cannonImpact,'battle-cannon-impact-original');
    const crypto=require('node:crypto'),audio=assets.battle.provenance.cannon;
    const nsf=fs.readFileSync(path.join(__dirname,'../../art/fc_combat/source/metal-max-with-sfx.nsf'));
    assert.equal(crypto.createHash('sha256').update(nsf).digest('hex'),audio.sourceSha256);
    for(const source of audio.files){
        const target=source.kind==='fire'?'battle-cannon-original.wav':'battle-cannon-impact-original.wav';
        const bytes=fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1',target));
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),source.sha256);
        assert.deepEqual(bytes,fs.readFileSync(path.join(__dirname,'../../art/fc_combat/audio',source.file)));
        assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.readUInt32LE(24),44100);
    }
});

test('tank enters from beyond the right edge, settles before commands and shares its shadow anchor',()=>{
    const f=fixture(),p=new BattlePlayback();p.observe(f.before,f.start.events);
    const committed=JSON.stringify(f.world.snapshot());
    const tank=()=>composeBattleScene(assets,f.before,p,1000,f.target).sprites.find(s=>s.texture==='tank-battle-atlas');
    const start=tank();assert.ok(start.x>=960);assert.equal(p.busy,true);
    assert.equal(BATTLE_ENTRY_MS,1800);assert.equal(BATTLE_INTRO_MS,2300);
    assert.ok(composeBattleScene(assets,f.before,p,1000,f.target).over.every(shape=>shape.alpha<=1));
    p.advance(BATTLE_INTRO_MS/2);const middle=tank();assert.ok(middle.x<start.x&&middle.x>hullHomeX());
    assert.equal(composeBattleScene(assets,f.before,p,1000,f.target).over.length,0,'the slower visible entry must not be hidden behind the old fade');
    p.advance(BATTLE_INTRO_MS/2);assert.equal(p.busy,false);closeTo(tank().x,hullHomeX(),'settled hull');
    const noFlash=new BattlePlayback();noFlash.reducedMotion=true;noFlash.observe(f.before,f.start.events);
    noFlash.advance(BATTLE_INTRO_MS/2);
    const reduced=composeBattleScene(assets,f.before,noFlash,1000,f.target).sprites.find(s=>s.texture==='tank-battle-atlas');
    closeTo(reduced.x,hullHomeX(),'reduced-motion hull');assert.equal(reduced.alpha,1-(BATTLE_INTRO_MS/2)/BATTLE_ENTRY_MS);
    assert.equal(JSON.stringify(f.world.snapshot()),committed);
});

test('encounters flash over the map before battle entry and play the original cue once per battle',()=>{
    const f=fixture(),p=new BattlePlayback(),before=JSON.stringify(f.world.snapshot());
    p.observe(f.before,f.start.events);assert.equal(p.encounterActive,true);assert.equal(p.encounterFlashAlpha,1);
    assert.deepEqual(p.takeSounds(),['encounter']);p.observe(f.before);assert.deepEqual(p.takeSounds(),[]);
    p.advance(49);assert.equal(p.encounterFlashAlpha,1);p.advance(1);assert.equal(p.encounterFlashAlpha,0);
    p.speed=4;p.advance(50);assert.equal(p.encounterFlashAlpha,1,'action tempo must not speed up encounter flashing');
    p.advance(ENCOUNTER_FLASH_MS-100);assert.equal(p.encounterActive,false);assert.equal(p.intro,BATTLE_ENTRY_MS);assert.equal(p.busy,true);
    p.skip();assert.equal(p.busy,false);assert.equal(JSON.stringify(f.world.snapshot()),before);
    const muted=new BattlePlayback();muted.sound=false;muted.reducedMotion=true;muted.observe(f.before,f.start.events);
    assert.deepEqual(muted.takeSounds(),[]);assert.equal(muted.encounterFlashAlpha,0);muted.advance(250);
    const musicOnly = new BattlePlayback(); musicOnly.sound = false; musicOnly.encounterMusic = true;
    musicOnly.observe(f.before,f.start.events);assert.deepEqual(musicOnly.takeSounds(),['encounter']);
    const effectsOnly = new BattlePlayback(); effectsOnly.sound = true; effectsOnly.encounterMusic = false;
    effectsOnly.observe(f.before,f.start.events);assert.deepEqual(effectsOnly.takeSounds(),[]);
    assert.equal(muted.encounterFlashAlpha,.5);muted.skip();assert.equal(muted.encounterActive,false);
    const resource=assets.battle.sounds.encounter;assert.equal(resource,'battle-encounter.mp3');
    const original=fs.readFileSync(path.join(__dirname,'../../art/fc_combat/audio/encounter.mp3'));
    assert.deepEqual(fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1',resource)),original);
    assert.equal(require('node:crypto').createHash('sha256').update(original).digest('hex'),assets.battle.provenance.encounter.sha256);
});

test('successful flight sounds once, failed flight cannot play the escape cue and fixed encounters block the command',()=>{
    for(const success of [true,false]){
        const f=fixture({battleSeed:success?2000:16000}),p=new BattlePlayback();
        p.observe(f.before,f.start.events);p.skip();
        const result=f.command({type:'Flee'});
        assert.equal(result.events.find(e=>e.data.kind==='flee').data.success,success);
        p.observe(result.snapshot,result.events);p.advance(0);
        assert.deepEqual(p.takeSounds(),[success?'escape':'deny']);
        p.advance(600);
        assert.deepEqual(p.takeSounds(),[]);
        p.advance(10000);
        assert.ok(!p.takeSounds().includes('escape'));
    }
    const f=fixture(),before=clone(f.before),menu=new BattleMenu();
    before.battle.source='visible';
    menu.observe(before);menu.choose('auxiliary',before,true);
    const retreat=menu.view(before,true).entries.find(e=>e.id==='flee');
    assert.equal(retreat.enabled,false);assert.match(retreat.unavailable,/无法逃跑/);
    assert.equal(menu.choose('flee',before,true),null);
    assert.equal(menu.page,'auxiliary');
});

test('skip keeps only the final cue once, including a single-step finish, while mute stays silent',()=>{
    for(const outcome of ['victory','defeat','fled']){
        const f=outcome==='defeat'?fixture({hp:1,sp:0,table:'encounter.r01.bounty',slowCrew:true}):fixture();
        let before=f.before,turn;
        for(let i=0;i<10;i++){
            before=f.world.snapshot();
            const targetId=before.ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
            turn=f.command(outcome==='fled'?{type:'Flee'}:{type:'Attack',weapon:'main',targetId});
            if(turn.snapshot.battle.phase==='result')break;
        }
        assert.equal(turn.snapshot.battle.outcome,outcome);
        for(const speed of [1,2,4])for(const muted of [true,false]){
            const p=new BattlePlayback();p.speed=speed;p.sound=!muted;
            p.observe(before);p.skip();p.observe(turn.snapshot,turn.events);
            if(speed===2)p.advanceAction();
            if(speed===4)for(let i=0;i<64&&p.busy;i++)p.advanceAction();
            p.skip();
            const report=completedBattleReport(turn.snapshot,p);
            assert.equal(report.title,{fled:'脱离',victory:'胜利',defeat:'战败'}[outcome]+'　'+turn.snapshot.battle.round+' 回合');
            assert.equal(report.lines[0],turn.snapshot.battle.log.at(-1));
            assert.ok(report.pages.length);
            assert.deepEqual(p.takeSounds(),muted?[]:[outcome==='fled'?'escape':outcome]);
            p.skip();p.advance(1);
            assert.deepEqual(p.takeSounds(),[]);
        }
    }
});

test('victory settlement waits for the last action and holds real reading time despite speed and skip',()=>{
    for(const speed of [1,4]){
        const f=fixture(),p=new BattlePlayback();p.speed=speed;p.observe(f.before,f.start.events);p.skip();
        for(let i=0;i<30&&f.world.snapshot().battle.phase==='command';i++){
            const target=f.world.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
            const turn=f.command({type:'Attack',targetId:target,weapon:'main'});p.observe(turn.snapshot,turn.events);
            assert.equal(p.victoryReady,false);
            assert.equal(completedBattleReport(turn.snapshot,p),undefined,'no result text before the last cue');
            p.skip();
        }
        assert.equal(f.world.snapshot().battle.outcome,'victory');assert.equal(p.resultElapsed,0);
        const committed=JSON.stringify(f.world.snapshot());
        const scene=composeBattleScene(assets,f.world.snapshot(),p,1000,f.target);
        assert.deepEqual(scene.texts,[]);assert.deepEqual(scene.over,[],'settlement must not add a third window');
        assert.match(battleLog(f.world.snapshot(),p),/获得 .*G、.*经验/);
        p.advance(VICTORY_HOLD_MS-1);assert.equal(p.victoryReady,false);p.skip();assert.equal(p.victoryReady,false);
        p.advance(1);assert.equal(p.victoryReady,true);assert.equal(JSON.stringify(f.world.snapshot()),committed);
    }
});

test('actual initiative events delay HP/SP projection until impact, then skip reaches the exact committed state',()=>{
    const f=fixture({table:'encounter.r01.bounty',slowCrew:true}),p=new BattlePlayback();p.observe(f.before,f.start.events);p.advance(BATTLE_INTRO_MS);
    const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'}), cues=turn.events.filter(e=>e.type==='BattleActionResolved');
    assert.equal(cues[0].data.weapon,'enemy','armed foe acts before the slow test crew');
    assert.ok(cues.some(e=>e.data.weapon==='main'));assert.ok(cues[0].data.spDamage>0);
    const committed=JSON.stringify(f.world.snapshot());p.observe(turn.snapshot,turn.events);
    const startingSp=f.before.ecs.entities[1].components.vehicle.sp;
    assert.equal(p.sp,startingSp,'final domain snapshot must not jump the visible armor bar ahead');
    p.advance(299);assert.equal(p.sp,startingSp);p.advance(1);assert.equal(p.sp,cues[0].data.sp);
    p.skip();assert.equal(p.busy,false);assert.equal(p.hp,turn.snapshot.ecs.entities[0].components.actor.hp);
    assert.equal(p.sp,turn.snapshot.ecs.entities[1].components.vehicle.sp);
    for(const e of turn.snapshot.ecs.entities)if(e.components.battleUnit?.side==='enemy')assert.equal(p.enemyHp[e.components.battleUnit.unitId],e.components.battleUnit.hp);
    assert.equal(JSON.stringify(f.world.snapshot()),committed,'presentation must never mutate rewards, ammo, RNG or command sequence');
});

test('speed, mute, reduced motion and skip leave the same authoritative outcome and cannot replay resource consumption',()=>{
    const f=fixture(),turn=f.command({type:'Attack',targetId:f.target,weapon:'main'}), authoritative=JSON.stringify(f.world.snapshot());
    const values=[];
    for(const speed of [1,2,4]){
        const p=new BattlePlayback();p.speed=speed;p.sound=false;p.reducedMotion=true;
        p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,turn.events);
        for(let i=0;i<200&&p.busy;i++)p.advance(50);
        assert.equal(p.busy,false);assert.deepEqual(p.takeSounds(),[]);values.push([p.hp,p.sp,p.enemyHp]);
        p.skip();assert.equal(JSON.stringify(f.world.snapshot()),authoritative);
    }
    assert.deepEqual(values[0],values[1]);assert.deepEqual(values[1],values[2]);
});

test('a preemptive fatal strike emits no cannon cue and does not consume the unexecuted cannon round',()=>{
    const f=fixture({hp:1,sp:0,table:'encounter.r01.bounty',slowCrew:true}),ammo=f.before.ecs.entities[1].components.vehicle.ammo;
    const result=f.command({type:'Attack',targetId:f.target,weapon:'main'});
    assert.equal(result.snapshot.battle.outcome,'defeat');assert.equal(result.snapshot.ecs.entities[1].components.vehicle.ammo,ammo);
    assert.equal(result.events.some(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main'),false);
    const p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();p.observe(result.snapshot,result.events);p.skip();assert.equal(p.hp,0);
});

test('deflected hits produce a glancing spark and light recoil without HP/SP loss',()=>{
    const f=fixture(),turn=f.command({type:'Defend'});
    const blocked=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.kind==='attack'&&!e.data.miss);
    assert.ok(blocked);assert.equal(blocked.data.damage,0);assert.equal(blocked.data.vehicleImpact,'deflected');
    const p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,[blocked]);p.advance(350);
    const scene=composeBattleScene(assets,turn.snapshot,p,1000,f.target);
    assert.deepEqual(scene.texts.map(text=>text.text),['装甲挡住']);assert.match(battleLog(turn.snapshot,p,f.target),/未能击穿装甲/);
    const tank=scene.sprites.find(s=>s.texture==='tank-battle-atlas');
    assert.equal(tank.alpha,1);closeTo(tank.x,hullHomeX()+4,'deflected hull recoil');
    assert.ok(scene.over.some(shape=>shape.color==='#cbe4e8'&&shape.x>760));
    assert.equal(p.hp,80);assert.equal(p.sp,f.before.ecs.entities[1].components.vehicle.sp);assert.deepEqual(p.takeSounds(),['spray','deflect']);
});

test('the six local bounties announce only a performed tell, surviving skipped animations until the announced attack',()=>{
    for(const [enemy,round] of [['tar_shell',1],['hose_reel',1],['bell_midge',1],['silt_jaw',2],['toll_gun',1],['span_walker',2]]){
        const f=fixture({table:'encounter.bounty.'+enemy,sp:'full'}), p=new BattlePlayback();
        assert.deepEqual(battleWarnings(f.before),[]);
        p.observe(f.before,f.start.events);p.skip();
        let signal;
        for(let i=1;i<=round;i++){
            signal=f.command({type:'Defend'});assert.ok(signal.ok,signal.error);
            p.observe(signal.snapshot,signal.events);
            const stage=()=>composeBattleScene(assets,signal.snapshot,p,0,'',[f.target]);
            assert.ok(!stage().over.some(m=>m.color==='#ffad55'),'never leak the settled turn into playback');
            p.skip();
            if (i<round) assert.deepEqual(battleWarnings(signal.snapshot),[]);
        }
        const noLog=clone(signal.snapshot);noLog.battle.log=[];
        const hint=battleWarnings(noLog);assert.equal(hint.length,1,enemy);
        const next=f.command({type:'Defend'}), attack=next.events.find(e=>e.data.actorId===f.target && e.data.kind==='attack');
        assert.ok(attack);assert.equal(hint[0],attack.data.actorName+'将使出'+attack.data.actionName);
        assert.deepEqual(battleWarnings(next.snapshot),[]);
    }
});

test('an interrupted wind-up with identical enemies leaves just one numbered warning and an independent targeting arrow',()=>{
    const f=fixture({table:'encounter.bounty.dry_pump',formation:['cannon','cannon'],sp:'full'});
    const first=f.world.ecs.query('battleEnemy')[0];
    f.world.ecs.set(first,'battleUnit',{...f.world.ecs.get(first,'battleUnit'),disrupted:true});f.world.ecs.flush();
    const p=new BattlePlayback();p.setAnimations(false);p.observe(f.before,f.start.events);
    const action=f.command({type:'Defend'});p.observe(action.snapshot,action.events);
    assert.deepEqual(battleWarnings(action.snapshot),['断管生物炮 2/2将使出断管炮击']);
    const frame=composeBattleScene(assets,action.snapshot,p,0,'',[f.target]);
    const alerts=frame.over.filter(m=>m.color==='#ffad55'),arrows=frame.over.filter(m=>m.color==='#fff0ac');
    assert.equal(alerts.length,3);assert.ok(alerts.every(m=>m.x>300));
    assert.ok(arrows.length && arrows.every(m=>m.x<300));
    const enemy=action.snapshot.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy')[1].components.battleUnit;
    for (const change of [{hp:0},{sleepActions:1},{disrupted:true}]){
        const changed=clone(action.snapshot);
        Object.assign(changed.ecs.entities.find(e=>e.components.battleUnit?.unitId===enemy.unitId).components.battleUnit,change);
        assert.deepEqual(battleWarnings(changed),[]);
    }
    assert.deepEqual(battleWarnings(f.command({type:'Defend'}).snapshot),[]);
    const both=f.command({type:'Defend'}).snapshot;
    assert.deepEqual(battleWarnings(both),['断管生物炮×2将使出断管炮击']);
});

test('aim and corrosive spray announce their own actions before the glancing hit',()=>{
    const f=fixture(),turn=f.command({type:'Defend'});
    const hit=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.vehicleImpact==='deflected');
    const p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();
    p.observe(turn.snapshot,[{...hit,data:{...hit.data,kind:'aim'}},{...hit,data:{...hit.data,effect:'acid'}}]);
    p.advance(0);assert.deepEqual(p.takeSounds(),['aim']);
    p.advance(601);assert.deepEqual(p.takeSounds(),['spray']);
    p.advance(298);assert.deepEqual(p.takeSounds(),[]);
    p.advance(1);assert.deepEqual(p.takeSounds(),['deflect']);
    p.skip();assert.deepEqual(p.takeSounds(),[]);
});

test('vehicle cues distinguish armor damage, hull damage and misses at every playback speed',()=>{
    for (const [options, kind, status, fault] of [
        [{sp:20}, 'armor', /装甲受损.*−\d+ SP/, ''],
        [{sp:2,wear:14}, 'hull', /装甲击穿.*−2 SP.*乘员 −\d+ HP/, '主炮损坏'],
        [{sp:0,wear:39}, 'hull', /装甲击穿.*乘员 −\d+ HP/, '发动机停转'],
        [{battleSeed:1}, undefined, /^未命中$/, ''],
    ]) {
        const f=fixture({table:'encounter.r01.bounty',slowCrew:true,...options});
        const turn=f.command({type:'ChangeTravelMode',mode:'walk'});
        assert.equal(turn.ok,true,turn.error);
        const hit=turn.events.find(event=>event.data.weapon==='enemy');
        assert.ok(hit);assert.equal(hit.data.vehicleImpact,kind);assert.equal(hit.data.miss,!kind);
        for (const speed of [1,2,4]) for (const reducedMotion of [false,true]) {
            const p=new BattlePlayback();p.reducedMotion=reducedMotion;p.speed=speed;
            p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,turn.events);
            const scene=()=>composeBattleScene(assets,turn.snapshot,p,1000,f.target);
            const tank=()=>scene().sprites.find(s=>s.texture==='tank-battle-atlas');
            p.advance(300/speed-.5/speed);
            assert.deepEqual(scene().texts,[]);assert.equal(p.sp,f.before.ecs.entities[1].components.vehicle.sp);closeTo(tank().x,hullHomeX(),'hull before contact');
            p.advance(.5/speed);
            assert.equal(p.sp,hit.data.sp);assert.equal(p.hp,hit.data.hp);
            assert.match(scene().texts[0].text,status);assert.equal(scene().texts[1]?.text||'',fault);
            if (!kind) { closeTo(tank().x,hullHomeX(),'hull when the shot misses');assert.deepEqual(scene().over,[]);assert.deepEqual(p.takeSounds(),['enemy']); }
            else {
                const recoil = reducedMotion ? 0 : kind==='hull' ? 16 : 10;
                closeTo(tank().x,hullHomeX()+recoil,'hull recoil after contact');
                assert.ok(scene().over.some(shape=>shape.color===(kind==='hull'?'#ff9a64':'#ffe499')));
                assert.deepEqual(p.takeSounds(),['enemy',kind]);
            }
            const effect=scene().over;
            p.advance(130/speed);
            if (reducedMotion) assert.deepEqual(scene().over,effect,'reduced motion keeps one stable contact frame');
            else if (kind) assert.notDeepEqual(scene().over,effect,'the hull recoil and sparks settle after contact');
            p.skip();assert.deepEqual(scene().texts,[]);assert.equal(p.sp,turn.snapshot.ecs.entities[1].components.vehicle.sp);
            assert.equal(p.hp,turn.snapshot.ecs.entities[0].components.actor.hp);
        }
    }
});

test('shared scene keeps killed enemies until hit/death, samples verified effect times and uses each region background',()=>{
    const f=fixture({formation:['ant','ant']}),turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
    const cannon=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');assert.ok(cannon);
    const p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,[cannon]);
    p.advance(CANNON_FLIGHT_MS-1);let scene=composeBattleScene(assets,turn.snapshot,p,1000,f.target);
    assert.ok(shotArt(scene,'shell'));
    p.advance(1);scene=composeBattleScene(assets,turn.snapshot,p,1001,f.target);
    const impact=scene.sprites.find(s=>s.texture==='battle-effects');assert.ok(impact);
    assert.equal(impact.w,impact.frame.w*3);assert.equal(impact.h,impact.frame.h*3);
    assert.ok(impact.w>=288,'transparent margins must not shrink the main-cannon impact');
    assert.deepEqual(scene.texts,[]);
    assert.equal(battleLog(turn.snapshot,p,f.target),cannon.data.text.replace('攻击拾铁巨蚁','攻击拾铁巨蚁 1/2'));
    for(const [key,expected] of [['battle.bg.r01.wilderness','wilderness'],['battle.bg.r01.forest','forest'],['battle.bg.r01.scrapyard','scrapyard'],['battle.bg.r01.factory','factory']]){
        assert.equal(battleRegion(key),expected);const state=clone(turn.snapshot);state.battle.backgroundKey=key;
        const frame=composeBattleScene(assets,state,p,1000,f.target).sprites[0];assert.deepEqual(frame.frame,assets.battle.backgrounds[expected].frame);
    }
    const clip=assets.battle.effects.animations['cannon-hit-01'];
    p.advance(clip[0].durationMs+.01);
    scene=composeBattleScene(assets,turn.snapshot,p,1050,f.target);assert.deepEqual(scene.sprites.find(s=>s.texture==='battle-effects').frame,assets.battle.effects.frames[clip[1].frame]);
});

test('actual main-cannon hits, kills and misses receive their own impact effect with or without motion',()=>{
    for(const kind of ['hit','kill','miss']){
        let found;
        for(let seed=1;seed<=128&&!found;seed++){
            const f=fixture({table:kind==='kill'?'encounter.r01.forest':'encounter.r01.bounty',battleSeed:seed*2000});
            const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
            const cue=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');
            if(cue&&(kind==='miss'?cue.data.miss:!cue.data.miss&&cue.data.defeated===(kind==='kill')))found={f,turn,cue};
        }
        assert.ok(found,kind);const {f,turn,cue}=found;const committed=JSON.stringify(f.world.snapshot());
        for(const reducedMotion of [false,true]){
            const p=new BattlePlayback();p.reducedMotion=reducedMotion;p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,[cue]);
            p.advance(CANNON_FLIGHT_MS);const first=composeBattleScene(assets,turn.snapshot,p,1000,f.target);
            const blast=first.sprites.find(s=>s.texture==='battle-effects');
            if(kind==='miss'){
                assert.equal(blast,undefined);
                assert.deepEqual(first.over,[],'no artificial debris on misses');
                assert.deepEqual(first.texts,[]);assert.ok(battleLog(turn.snapshot,p,f.target).includes(cue.data.text));
                assert.equal(cue.data.damage,0);assert.equal(p.enemyHp[f.target],cue.data.targetHp);
            } else {
                assert.ok(blast,kind+' must visibly explode');
                assert.equal(blast.w,288);assert.equal(blast.h,288);
            }
            p.advance(200);
            const next=composeBattleScene(assets,turn.snapshot,p,1200,f.target);
            if(kind==='miss') {
                assert.deepEqual(next.over,[]);
                if(reducedMotion)assert.deepEqual(next.over,first.over);
            } else {
                const sprite=next.sprites.find(s=>s.texture==='battle-effects');assert.ok(sprite);
                if(reducedMotion)assert.deepEqual(sprite.frame,blast.frame,'no-flash mode must hold a visible static explosion');
            }
            assert.deepEqual(p.takeSounds(),kind==='miss'?['cannon']:['cannon','cannonImpact']);
            p.skip();assert.equal(JSON.stringify(f.world.snapshot()),committed);
        }
    }
});

function armedCannonFixture(mainGun, options = {}) {
    const f=fixture({formation:['ant','ant'], ...options});
    const ecs=f.world.ecs, tank=ecs.query('vehicle')[0];
    ecs.set(tank,'vehicle',{...ecs.get(tank,'vehicle'),mainGun});
    for(const target of ecs.query('battleEnemy')){
        ecs.set(target,'battleUnit',{...ecs.get(target,'battleUnit'),hp:5000,maxHp:5000});
    }
    ecs.flush();
    return {...f,before:f.world.snapshot()};
}

test('main guns follow the source table and play only the mapped atlas cells with a separate heavy camera impulse',()=>{
    const {chapterItems}=require('../.logic-build/content/definitions/ChapterItems');
    const mainGuns=Object.values(chapterItems).filter(item=>item.slot==='mainGun');
    assert.equal(mainGuns.length,21);
    const {weaponIdRange,values}=require('../../art/fc_combat/source/effect-catalog.json').mainCannonAnimationTable;
    const [first,last]=weaponIdRange.map(id=>parseInt(id,16));
    const sourceIds=mainGuns.filter(gun=>gun.sourceId).map(gun=>parseInt(gun.sourceId,16));
    assert.deepEqual(sourceIds.sort((a,b)=>a-b),Array.from({length:last-first+1},(_,i)=>first+i));
    assert.deepEqual(mainGuns.filter(gun=>!gun.sourceId).map(gun=>gun.id),['item.gravel.fold']);
    const clips={1:'cannon-hit-01',39:'cannon-hit-27',5:'cannon-hit-ground'};
    const {CANNON_FRAME_MS}=loadPresentation('presentation/shared/BattlePlayback.ts');
    const seen=new Map(), sounds=new Set(), originalCounts={};
    for(const {id,sourceId} of mainGuns){
        // The chapter's folding gun has no FC source ID and retains the project's 27 clip.
        const clip=sourceId ? clips[values[parseInt(sourceId,16)-first]] : clips[39];
        assert.ok(clip,id);
        if(sourceId)originalCounts[clip]=(originalCounts[clip]??0)+1;
        const ground=clip===clips[5], flightTicks=ground?34:32, contactTicks=ground?37:33;
        const f=armedCannonFixture(id);
        const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
        const event=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');
        assert.equal(event?.data.mainGunId,id);
        assert.equal(event.data.miss,false);
        const scene=p=>composeBattleScene(assets,turn.snapshot,p,0,f.target);
        const run=(data={},reduced=false)=>{
            const p=new BattlePlayback();p.reducedMotion=reduced;p.observe(f.before,f.start.events);p.skip();
            p.observe(turn.snapshot,[{...event,data:{...event.data,...data}}]);p.advance(0);
            assert.equal(Math.round(cueImpact(p.current)/CANNON_FRAME_MS),flightTicks,id);
            assert.equal(Math.round((cueDuration(p.current)-cueImpact(p.current))/CANNON_FRAME_MS),contactTicks,id);
            const muzzle=shotArt(scene(p),'muzzle');
            if(reduced)assert.equal(muzzle,undefined,id);
            else assert.equal(muzzle.w,assets.battle.effects.shots.muzzle.w*(ground?3:2),id);
            p.advance(flightTicks*CANNON_FRAME_MS-1);
            assert.equal(p.enemyHp[f.target],5000);
            const inFlight=scene(p), shell=shotArt(inFlight,'shell');
            assert.equal(shell.w,assets.battle.effects.shots.shell.w*(clip===clips[1]?1:2),id);
            assert.equal(inFlight.sprites.filter(s=>s.texture==='battle-effects').length,1,id);
            assert.deepEqual(p.takeSounds(),['cannon']);p.advance(1);
            assert.equal(p.enemyHp[f.target],data.targetHp??event.data.targetHp);
            if(ground){
                const target=inFlight.sprites.find(s=>s.enemyId===f.target);
                const burst=scene(p).sprites.find(s=>s.texture==='battle-effects');
                const scale=burst.w/burst.frame.w;
                assert.ok(Math.abs(shell.x+shell.w/2-(target.x+target.w/2))<=2,id+' shell reaches the selected target');
                closeTo(shell.y+shell.h/2,target.y+target.h-7*scale,id+' shell reaches the ground-burst entry');
            }
            return p;
        };
        const p=run();
        assert.equal(p.current.mainGunId,id);
        const hitSounds=p.takeSounds();assert.deepEqual(hitSounds,[ground?'groundImpact':'cannonImpact']);sounds.add(hitSounds[0]);
        const effect=(playback)=>{
            const frame=scene(playback);
            assert.deepEqual(frame.over,[],id+' must not add painted fragments');
            return {sprites:frame.sprites.filter(s=>s.texture==='battle-effects'),shake:frame.shakeY ?? 0};
        };
        const signature=[effect(p)];
        const timeline=assets.battle.effects.animations[clip];
        for(let tick=0;tick<contactTicks-1;tick++){
            const sample=(tick+.01)*CANNON_FRAME_MS;
            let end=0;
            const {frame}=timeline.find(cell=>sample<(end+=cell.durationMs));
            if(tick){p.advance(cueImpact(p.current)+sample-p.elapsed);signature.push(effect(p));}
            assert.deepEqual(signature[tick].sprites.map(s=>s.frame),[assets.battle.effects.frames[frame]],`${id} contact tick ${tick}`);
        }
        p.advance(CANNON_FRAME_MS);
        assert.deepEqual(effect(p),{sprites:[],shake:0},id+' clears on the final frame');
        assert.deepEqual(p.takeSounds(),[],id);
        seen.set(id,Math.min(...signature.map(s=>s.shake)));
        const hit=run({},true),graze=run({damage:1,targetHp:4999},true),kill=run({defeated:true,targetHp:0},true);
        const held=effect(hit);
        assert.equal(held.shake,0);
        assert.deepEqual(effect(graze),held);
        assert.deepEqual(effect(kill),held);
        hit.advance(200);assert.deepEqual(effect(hit),held,id+' reduced motion');
        hit.advance((contactTicks-1+.01)*CANNON_FRAME_MS-200);
        assert.deepEqual(effect(hit),{sprites:[],shake:0},id+' reduced motion clears on the final frame');
    }
    assert.deepEqual(originalCounts,{'cannon-hit-01':5,'cannon-hit-27':12,'cannon-hit-ground':3});
    assert.deepEqual(new Map([...seen].filter(([,y])=>y!==0)),new Map([['item.fc.50',-4],['item.fc.53',-4],['item.fc.54',-6]]));
    assert.deepEqual([...sounds],['cannonImpact','groundImpact']);
});

test('the companion fires their own equipped cannon and hears its cue after their own flight',()=>{
    const id='actor.test.gunner', f=fixture({formation:['ant','ant'],companionGun:'item.fc.49'});
    const ecs=f.world.ecs, target=ecs.query('battleEnemy')[0];
    ecs.set(target,'battleUnit',{...ecs.get(target,'battleUnit'),hp:5000,maxHp:5000});ecs.flush();
    const before=f.world.snapshot();
    assert.ok(before.battle.partyIds.includes(id));
    assert.ok(f.command({type:'Attack',targetId:f.target,weapon:'main'}).ok);
    const turn=f.command({type:'Attack',actorId:id,targetId:f.target,weapon:'main'});assert.ok(turn.ok);
    const shots=turn.events.filter(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');
    assert.equal(shots.length,2);
    assert.equal(shots.find(e=>e.data.actorId==='actor.protagonist').data.mainGunId,'item.first_main_gun');
    const companion=shots.find(e=>e.data.actorId===id);
    assert.equal(companion.data.mainGunId,'item.fc.49');
    const p=new BattlePlayback();p.observe(before,f.start.events);p.skip();p.observe(turn.snapshot,[companion]);
    p.advance(CANNON_FLIGHT_MS-1);assert.deepEqual(p.takeSounds(),['cannon']);
    const scene=()=>composeBattleScene(assets,turn.snapshot,p,p.elapsed,f.target);
    assert.ok(shotArt(scene(),'shell'));
    p.advance(1);assert.deepEqual(p.takeSounds(),['cannonImpact']);
    const blast=scene();
    assert.ok(blast.sprites.some(s=>s.texture==='battle-effects'));
    assert.deepEqual(blast.over,[]);
});

test('consecutive cannon shots each restart their own explosion through the final killing shot',()=>{
    const f=fixture({table:'encounter.r01.bounty'}),p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();
    let shots=0;for(let i=0;i<3&&f.world.snapshot().battle.phase==='command';i++){
        const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
        const cue=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');assert.ok(cue);shots++;
        p.observe(turn.snapshot,[cue]);p.advance(CANNON_FLIGHT_MS-1);
        assert.ok(shotArt(composeBattleScene(assets,turn.snapshot,p,1000,f.target),'shell'));
        p.advance(1);assert.ok(composeBattleScene(assets,turn.snapshot,p,1001,f.target).sprites.some(s=>s.texture==='battle-effects'));
        p.skip();
    }
    assert.ok(shots>=2);
});

test('compact battlefield keeps native tank scale and enemy formations out of the party column',()=>{
    const f=fixture(),p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();
    const { viewport, chassis } = hdTankArt(), contact = assets.tank.meta.battleContact;
    assert.deepEqual(viewport,{x:700,y:159,w:192,h:108});
    const sx = viewport.w/contact.nativeWidth, sy = viewport.h/contact.nativeHeight;
    const original=f.before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy');
    for(const count of [1,2,3]) {
        const state=clone(f.before);
        state.ecs.entities=state.ecs.entities.filter(e=>e.components.battleUnit?.side!=='enemy');
        for(let i=0;i<count;i++) {const enemy=clone(original[0]);enemy.components.battleUnit.unitId='layout.'+i;state.ecs.entities.push(enemy);}
        const scene=composeBattleScene(assets,state,p,1000,'layout.0');
        const tank=battleTankLayers(scene)[0];
        closeTo(tank.w,chassis.w*sx,'hull display width');
        closeTo(tank.h,chassis.h*sy,'hull display height');
        const shadows=scene.under.filter(s=>s.x>tank.x&&s.x<tank.x+tank.w);
        assert.equal(shadows.length,2);
        for(const shadow of shadows){
            assert.ok(shadow.h<=4&&shadow.alpha<=.22,'contact shadow must stay thin and subtle');
            assert.ok(shadow.x>=viewport.x+contact.x*sx-1,'shadow must not extend under the barrel');
            assert.ok(shadow.y>=viewport.y+contact.y*sy-1&&shadow.y+shadow.h<=tank.y+tank.h+7,'shadow must touch the tread baseline');
        }
        const monsters=scene.sprites.filter(s=>s.texture==='monsters-atlas');assert.equal(monsters.length,count);
        for(const enemy of monsters){assert.ok(enemy.w<=160);assert.ok(enemy.x+enemy.w<560);assert.ok(enemy.y>=0&&enemy.y+enemy.h<=350);assert.ok(enemy.x+enemy.w+100<tank.x);}
        for(let i=0;i<monsters.length;i++)for(let j=i+1;j<monsters.length;j++){
            const a=monsters[i],b=monsters[j];assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,'enemy silhouettes must not overlap');
        }
        assert.equal(scene.texts.some(t=>t.text.startsWith('HP ')),false,'party status belongs in its bottom window');
    }
});

function withRecoveredRoofGun(f) {
    const { recovered20mm } = require('../.logic-build/simulation/systems/VehicleSystem');
    const vehicle = f.world.ecs.query('vehicle')[0];
    f.world.ecs.set(vehicle,'vehicle',{...f.world.ecs.get(vehicle,'vehicle'),secondaryGun:recovered20mm});
    f.world.ecs.flush();
    return f.world.snapshot();
}

test('the archived FC battle palette still composes its original chassis and recovered roof gun',()=>{
    const originalPath = path.join(__dirname,'../../art/region01_design/animations/tank_fc_original/tank-fc-layered.animations.json');
    const legacyAssets = {...assets,tank:JSON.parse(fs.readFileSync(originalPath,'utf8'))};
    const f=fixture(), mounted=withRecoveredRoofGun(f), p=new BattlePlayback();
    const secondary=legacyAssets.tank.meta.battleSecondary;
    assert.ok(secondary,'the archived tank data must contain the original gun layer');
    assert.deepEqual(secondary.muzzle,{x:38,y:24});
    p.observe(mounted,f.start.events);p.skip();
    const scene=state=>composeBattleScene(legacyAssets,state,p,1000,f.target);
    const idleKey=legacyAssets.tank.animations['battle.left.idle'].frames[0];
    const idle=scene(f.before), armed=scene(mounted);
    assert.equal(battleTankLayers(idle).length,1);
    assert.equal(battleTankLayers(armed).length,2);
    assert.deepEqual(battleTankLayers(armed)[0],battleTankLayers(idle)[0]);
    assert.deepEqual(battleTankLayers(armed)[1].frame,secondary.frames[idleKey]);
    assert.deepEqual(armed.over,idle.over,'equipping must not also draw the old geometric gun');

    const bare=clone(mounted);
    bare.ecs.entities.find(e=>e.components.vehicle).components.vehicle.secondaryGun=null;
    assert.deepEqual(scene(bare),idle,'removing the gun must restore the single hull layer');
    const turn=f.command({type:'Attack',weapon:'main',targetId:f.target});
    const shot=turn.events.find(e=>e.data.weapon==='main');
    assert.ok(shot);
    p.observe(turn.snapshot,[shot]);p.advance(0);
    const fire=legacyAssets.tank.animations['battle.left.fire'];
    const sourceRects=[];
    for(const [index,key] of fire.frames.entries()){
        const [hull,gun,...duplicates]=battleTankLayers(scene(turn.snapshot));
        assert.equal(duplicates.length,0);
        assert.deepEqual(hull.frame,legacyAssets.tank.frames[key].frame);
        assert.deepEqual(gun.frame,secondary.frames[key]);
        assert.deepEqual([gun.x,gun.y,gun.w,gun.h,gun.alpha],[hull.x,hull.y,hull.w,hull.h,hull.alpha]);
        assert.notDeepEqual(gun.frame,hull.frame);
        sourceRects.push(JSON.stringify(gun.frame));
        if(index<fire.frames.length-1)p.advance(fire.durationsMs[index]);
    }
    assert.ok(new Set(sourceRects).size>1,'the main-cannon recoil poses need separate source layers');
});

test('Guitu HD switches its dedicated guns and unknown chassis retain the legacy artwork',()=>{
    const f = fixture(), mounted = withRecoveredRoofGun(f), p = new BattlePlayback();
    const {viewport,chassis,parts,vehicles} = hdTankArt();
    const guituGuns = vehicles['vehicle.reclaimed_tank'].parts;
    const atlas = fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1/tank-battle-atlas.png'));
    const approvedAtlas = path.join(__dirname,'../../art/region01_design/animations/tank_guitu_hd_v03/runtime-battle-atlas.png');
    assert.deepEqual(atlas,fs.readFileSync(approvedAtlas));
    const atlasWidth = atlas.readUInt32BE(16), atlasHeight = atlas.readUInt32BE(20);
    for (const {frame} of [chassis,...Object.values(parts),...Object.values(guituGuns)]) {
        assert.ok(frame.x>=0 && frame.y>=0 && frame.x+frame.w<=atlasWidth && frame.y+frame.h<=atlasHeight);
    }
    const starter = guituGuns['item.first_main_gun'];
    const long = guituGuns['item.r01.long_cannon'];
    const secondary = guituGuns['item.r01.20mm'];
    assert.deepEqual([starter.muzzle,long.muzzle,secondary.muzzle],[{x:91,y:89},{x:67,y:89},{x:181,y:70}]);
    for (const gun of [starter,long]) {
        assert.equal(gun.w,gun.frame.w);
        assert.equal(gun.h,gun.frame.h);
        assert.ok(gun.x<=161 && gun.x+gun.w>161 && gun.y<=89 && gun.y+gun.h>89);
        assert.ok(gun.x+gun.w<secondary.x,'the main gun must leave the roof gun clear');
    }
    assert.notDeepEqual(starter.frame,long.frame);
    p.observe(mounted,f.start.events); p.skip();
    const layers = state => battleTankLayers(composeBattleScene(assets,state,p,1000,f.target));
    const plainLayers = layers(f.before), armedLayers = layers(mounted);
    const scaled = (part,key,dimension) => Math.round(part[key]*viewport[dimension]/(dimension==='w' ? 320 : 180));
    const expected = part => ({ texture:'tank-battle-atlas', frame:part.frame,
        x:viewport.x+scaled(part,'x','w'), y:viewport.y+scaled(part,'y','h'),
        w:scaled(part,'w','w'), h:scaled(part,'h','h'), alpha:1 });
    assert.deepEqual(plainLayers,[expected(chassis),expected(starter)]);
    assert.deepEqual(armedLayers,[...plainLayers,expected(secondary)]);

    const upgraded = clone(mounted);
    const {vehicle,identity} = upgraded.ecs.entities.find(e=>e.components.vehicle).components;
    vehicle.mainGun='item.r01.long_cannon';
    assert.deepEqual(layers(upgraded),[plainLayers[0],expected(long),armedLayers[2]]);
    for(const [mainGun,secondaryGun] of [['item.pine.field_cannon','item.pine.chain_gun'],
        ['item.dune.heavy_cannon','item.dune.twin_gun'],['item.dune.rail_cannon','item.dune.twin_gun']]){
        Object.assign(vehicle,{mainGun,secondaryGun});
        assert.deepEqual(layers(upgraded),[plainLayers[0],expected(guituGuns[mainGun]),expected(guituGuns[secondaryGun])]);
    }
    Object.assign(vehicle,{mainGun:'item.gravel.fold',secondaryGun:'item.bridge.riveter'});
    const fold=guituGuns[vehicle.mainGun], riveter=guituGuns[vehicle.secondaryGun];
    assert.deepEqual(layers(upgraded),[plainLayers[0],expected(fold),expected(riveter)]);
    assert.notDeepEqual(fold.muzzle,long.muzzle);
    assert.notDeepEqual(riveter.muzzle,secondary.muzzle);
    identity.templateId='vehicle.test.other_chassis';
    assert.deepEqual(layers(upgraded),[plainLayers[0],expected(parts['item.r01.long_cannon']),expected(parts['item.r01.20mm'])]);
    for (const mainGun of ['item.first_main_gun','item.r01.long_cannon']) {
        Object.assign(vehicle,{mainGun,secondaryGun:'item.r01.20mm'});
        assert.deepEqual(layers(upgraded),[plainLayers[0],expected(parts[mainGun]),expected(parts['item.r01.20mm'])]);
    }

    const turn = f.command({type:'Attack',weapon:'main',targetId:f.target});
    const shot = turn.events.find(e=>e.data.weapon==='main');
    assert.ok(shot);
    p.observe(turn.snapshot,[shot]); p.advance(0);
    const shifts = new Set();
    const durations = assets.tank.animations['battle.left.fire'].durationsMs;
    for (const [index,duration] of durations.entries()) {
        const fired = layers(turn.snapshot);
        assert.deepEqual(fired.map(layer=>layer.frame),armedLayers.map(layer=>layer.frame));
        const dx = fired[0].x-armedLayers[0].x, dy = fired[0].y-armedLayers[0].y;
        shifts.add(`${dx},${dy}`);
        for (const [i,layer] of fired.entries()) {
            closeTo(layer.x-armedLayers[i].x,dx,'mounted gun follows hull recoil horizontally');
            closeTo(layer.y-armedLayers[i].y,dy,'mounted gun follows hull recoil vertically');
        }
        if (index < durations.length-1) p.advance(duration);
    }
    assert.ok(shifts.size>1,'the chassis and modules must move together through recoil');
});

test('each Guitu HD main gun fires from its own muzzle',()=>{
    const {viewport,vehicles} = hdTankArt(), sx = viewport.w/320, sy = viewport.h/180;
    const {parts} = vehicles['vehicle.reclaimed_tank'];
    for (const itemId of ['item.first_main_gun','item.r01.long_cannon']) {
        const f = fixture(), entity = f.world.ecs.query('vehicle')[0];
        const vehicle = f.world.ecs.get(entity,'vehicle');
        f.world.ecs.set(entity,'vehicle',{...vehicle,mainGun:itemId}); f.world.ecs.flush();
        const armed = f.world.snapshot();
        const turn = f.command({type:'Attack',weapon:'main',targetId:f.target});
        const shot = turn.events.find(e=>e.data.weapon==='main');
        assert.ok(shot,itemId);
        const p = new BattlePlayback(); p.observe(armed,f.start.events); p.skip();
        p.observe(turn.snapshot,[shot]); p.advance(0);
        const scene = composeBattleScene(assets,turn.snapshot,p,1000,f.target);
        const gun = battleTankLayers(scene)[1], art = parts[itemId];
        assert.deepEqual(gun.frame,art.frame);
        const flash = shotArt(scene,'muzzle');
        assert.ok(flash,itemId);
        closeTo(flash.x+flash.w-flash.w/flash.frame.w,gun.x+(art.muzzle.x-art.x)*sx,itemId+' muzzle X');
        closeTo(flash.y+flash.h/2,gun.y+(art.muzzle.y-art.y)*sy,itemId+' muzzle Y');
        p.advance(100);
        const recoiled = composeBattleScene(assets,turn.snapshot,p,1100,f.target);
        const shifted = battleTankLayers(recoiled)[1];
        assert.equal(shifted.x,Math.round(viewport.x+art.x*sx)+Math.round(6*sx));
        assert.ok(shifted.x>gun.x);
        assert.equal(shifted.y,gun.y);
    }
});

test('all nine stable vehicle templates use their own bare hull and only the slots fitted to that vehicle',()=>{
    const {vehicleModels} = loadPresentation('content/definitions/VehicleModels.ts');
    const {chassis,vehicles,viewport} = hdTankArt();
    assert.deepEqual(Object.keys(vehicles),Object.keys(vehicleModels));
    assert.equal(Object.keys(vehicles).length,9);
    assert.equal(Object.keys(vehicles).at(-1),'vehicle.workshop.redfang');
    const atlas = fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1/tank-battle-atlas.png'));
    const atlasWidth = atlas.readUInt32BE(16), atlasHeight = atlas.readUInt32BE(20);
    const {before,target,start} = fixture();
    const p = new BattlePlayback();
    p.observe(before,start.events);p.skip();
    const hulls = new Set();
    for (const [templateId,model] of Object.entries(vehicles)) {
        const state = clone(before);
        const {vehicle,identity} = state.ecs.entities.find(e=>e.components.vehicle).components;
        identity.templateId=templateId;
        // A shared nickname and starting loadout must never determine the silhouette.
        vehicle.name='归途';
        assert.equal(Object.keys(model.parts).length,54,templateId);
        const hull = model.chassis ?? chassis;
        hulls.add(JSON.stringify(hull.frame));
        for (const part of [hull,...Object.values(model.parts),...(model.mainAdapter ? [model.mainAdapter] : [])]) {
            const frame = part.frame;
            assert.ok(frame.x>0 && frame.y>0 && frame.x+frame.w<atlasWidth && frame.y+frame.h<atlasHeight,templateId);
            assert.ok(part.x>=0 && part.y>=0 && part.x+part.w<=320 && part.y+part.h<=180,templateId);
            if (part.muzzle) {
                assert.equal(frame.w,part.w);
                assert.equal(frame.h,part.h);
                assert.ok(part.muzzle.x>=part.x && part.muzzle.x<part.x+part.w);
                assert.ok(part.muzzle.y>=part.y && part.muzzle.y<part.y+part.h);
            }
        }
        Object.assign(vehicle,{mainGun:'',secondaryGun:null,special:null});
        const draw = portrait => battleTankLayers(composeBattleScene(assets,state,p,1000,target,[],portrait));
        const layers = () => draw(false).map(s=>s.frame);
        assert.deepEqual(layers(),[hull.frame],templateId);
        const bare = draw(false)[0];
        closeTo(bare.y+bare.h,viewport.y+167*viewport.h/180,templateId+' ground line');
        vehicle.mainGun='item.first_main_gun';
        const mainFrames = [hull.frame,model.mainAdapter?.frame,model.parts[vehicle.mainGun].frame].filter(Boolean);
        assert.deepEqual(layers(),mainFrames,templateId);
        vehicle.secondaryGun='item.r01.20mm';
        assert.deepEqual(layers(),[...mainFrames,model.parts[vehicle.secondaryGun].frame],templateId);
        vehicle.special='item.missile';
        const full = [hull.frame,model.parts[vehicle.special].frame,...mainFrames.slice(1),model.parts[vehicle.secondaryGun].frame];
        assert.deepEqual(layers(),full,templateId);
        vehicle.name='改名后的战车';
        assert.deepEqual(draw(true).map(s=>s.frame),full,templateId);
        assert.ok(draw(true).every(s=>s.x>=550 && s.x+s.w<=796),templateId);
        vehicle.mainGun='';
        assert.deepEqual(layers(),[hull.frame,model.parts[vehicle.special].frame,model.parts[vehicle.secondaryGun].frame],templateId);
    }
    assert.equal(hulls.size,9);
});

test('Sandcrest has an integral turret, a raised secondary and an inclined rear ATM pod',()=>{
    const model = hdTankArt().vehicles['vehicle.workshop.sandlark'];
    assert.equal(model.mainAdapter,undefined);
    const pod=model.parts['item.missile'];
    assert.ok(pod.x>model.chassis.x+model.chassis.w*.7 && pod.y<model.chassis.y);
    assert.ok(pod.muzzle.x<pod.x+pod.w/3 && pod.muzzle.y<pod.y+pod.h/2);
    const {chapterItems} = require('../.logic-build/content/definitions/ChapterItems');
    const guns = Object.values(chapterItems).filter(item=>item.slot==='mainGun' && item.sourceId)
        .sort((a,b)=>a.sourceId.localeCompare(b.sourceId)).map(item=>model.parts[item.id]);
    assert.equal(guns.length,20);
    assert.equal(new Set(guns.map(gun=>JSON.stringify(gun.frame))).size,20);
    for (const part of guns) {
        assert.equal(part.x+part.w,189);
        assert.ok(part.muzzle.x<model.chassis.x);
        assert.equal(part.muzzle.y,85);
        assert.ok(part.y+part.h<=model.chassis.y+22);
    }
    assert.ok(guns[19].muzzle.x<guns[1].muzzle.x && guns[1].muzzle.x<guns[0].muzzle.x);
    for (const id of ['item.machine_gun','item.r01.20mm']) {
        const part=model.parts[id];
        assert.ok(part.y<model.chassis.y && part.y+part.h>model.chassis.y);
    }
});

test('the three weapon slots and both local weapons use their own firing anchors on all nine vehicles',()=>{
    const {vehicles,viewport} = hdTankArt();
    const {before,start,target} = fixture(), sx=viewport.w/320, sy=viewport.h/180;
    const actorId = 'actor.protagonist';
    const arms = [
        ['main','mainGun','item.fc.4e'],
        ['secondary','secondaryGun','item.r01.20mm'],
        ['special','special','item.missile'],
        ['main','mainGun','item.gravel.fold','item.r01.long_cannon'],
        ['secondary','secondaryGun','item.bridge.riveter','item.r01.20mm'],
    ];
    const time = {main:0,secondary:100,special:120};
    for (const [templateId,model] of Object.entries(vehicles)) {
        const state = clone(before);
        const {identity,vehicle} = state.ecs.entities.find(e=>e.components.vehicle).components;
        identity.templateId=templateId;
        for (const [weapon,slot,id,alias] of arms) {
            vehicle[slot]=id;
            const part=model.parts[id];
            assert.ok(part,templateId+' '+id);
            if (alias) assert.notDeepEqual(part.frame,model.parts[alias].frame,templateId+' '+id);
            const p = new BattlePlayback();
            p.observe(state,start.events);p.skip();
            p.observe(state,[{type:'BattleActionResolved',data:{battleId:state.battle.id,kind:'attack',
                actorId,targetId:target,weapon,effect:weapon==='secondary' ? 'shot' : 'shell',damage:1}}]);
            p.advance(time[weapon]);
            const frame = composeBattleScene(assets,state,p,1000,target);
            const layer = battleTankLayers(frame).find(s=>s.frame===part.frame);
            const flash = shotArt(frame,weapon==='secondary'?'spark':weapon==='special'?'rocketA':'muzzle');
            assert.ok(layer && flash,templateId+' '+weapon);
            const anchor=weapon==='special'?flash.w/2:flash.w-flash.w/flash.frame.w;
            closeTo(flash.x+anchor,layer.x+(part.muzzle.x-part.x)*sx,templateId+' '+weapon+' X');
            closeTo(flash.y+flash.h/2,layer.y+(part.muzzle.y-part.y)*sy,templateId+' '+weapon+' Y');
            if (weapon==='special' && templateId==='vehicle.workshop.sandlark') {
                p.advance(75);
                const mid=composeBattleScene(assets,state,p,1075,target);
                const exhaust=shotArt(mid,'rocketA') ?? shotArt(mid,'rocketB');
                assert.ok(exhaust && exhaust.y<flash.y-8,'the ATM must fly above the turret');
            }
        }
    }
});

test('battle still mounts the previous cuts when loading a model without local weapon art',()=>{
    const template='vehicle.reclaimed_tank', battleAssembly=clone(hdTankArt());
    const {parts}=battleAssembly.vehicles[template];
    delete parts['item.gravel.fold'];
    delete parts['item.bridge.riveter'];
    const fit=battleVehicleLayers({battleAssembly},template,{
        mainGun:'item.gravel.fold',secondaryGun:'item.bridge.riveter',special:null,
    });
    assert.equal(fit.equipped.main,parts['item.r01.long_cannon']);
    assert.equal(fit.equipped.secondary,parts['item.r01.20mm']);
});

test('Redfang keeps each of its three weapon mounts when switching from 07 to 09 autocannon',()=>{
    const {before:originalState,start,target} = fixture();
    const before = clone(originalState);
    const {vehicle,identity} = before.ecs.entities.find(e=>e.components.vehicle).components;
    const id = identity.templateId='vehicle.workshop.redfang';
    const {vehicles} = hdTankArt();
    const redfang = vehicles[id], p = new BattlePlayback();
    Object.assign(vehicle,{mainGun:'item.fc.4e',secondaryGun:'item.r01.20mm',special:'item.missile'});
    p.observe(before,start.events);p.skip();
    const layers = () => battleTankLayers(composeBattleScene(assets,before,p,1000,target));
    const parts = redfang.parts;
    const heavy = parts[vehicle.mainGun];
    assert.equal(heavy.w,134);
    assert.deepEqual([heavy.frame.w,heavy.frame.h],[heavy.w,heavy.h]);
    assert.equal(heavy.muzzle.x,heavy.x,'fire starts at the front of the new brake');
    assert.notDeepEqual([heavy.w,heavy.h],
        [vehicles['vehicle.workshop.reed'].parts[vehicle.mainGun].w,vehicles['vehicle.workshop.reed'].parts[vehicle.mainGun].h]);
    const original = layers();
    assert.deepEqual(original.map(sprite=>sprite.frame),[redfang.chassis.frame,parts[vehicle.special].frame,
        parts[vehicle.mainGun].frame,parts[vehicle.secondaryGun].frame]);
    vehicle.secondaryGun='item.machine_gun';
    const roof = parts[vehicle.secondaryGun];
    assert.deepEqual([roof.w,roof.h],[32,17]);
    assert.ok(roof.muzzle.y<parts['item.r01.20mm'].muzzle.y,'the raised muzzle clears the hatch');
    const upgraded=layers();
    assert.deepEqual(upgraded.slice(0,3),original.slice(0,3));
    assert.deepEqual(upgraded[3].frame,parts[vehicle.secondaryGun].frame);
    assert.notDeepEqual(upgraded[3].frame,original[3].frame);
});

test('the recovered HD gun fires from its mounted muzzle and reduced motion keeps a readable strike',()=>{
    const f=fixture(), mounted=withRecoveredRoofGun(f);
    const turn=f.command({type:'Attack',weapon:'secondary',targetId:f.target});
    const shot=turn.events.find(e=>e.data.weapon==='secondary');
    assert.ok(shot);assert.equal(shot.data.miss,false);
    const {viewport,vehicles}=hdTankArt(), gun=vehicles['vehicle.reclaimed_tank'].parts['item.r01.20mm'];
    const sx=viewport.w/320, sy=viewport.h/180;
    const playback=reducedMotion=>{
        const p=new BattlePlayback();p.reducedMotion=reducedMotion;
        p.observe(mounted,f.start.events);p.skip();p.observe(turn.snapshot,[shot]);p.advance(0);
        assert.deepEqual(p.takeSounds(),[]);
        return p;
    };
    const scene=p=>composeBattleScene(assets,turn.snapshot,p,1000,f.target);
    const normal=playback(false), gentle=playback(true);
    const glowTimes=[];
    let warmTracer=false, gentleTracer=false;
    for(let elapsed=5;elapsed<=245;elapsed+=5){
        normal.advance(5);gentle.advance(5);
        const actual=scene(normal), reduced=scene(gentle), actualLayers=battleTankLayers(actual);
        assert.equal(actualLayers.length,3);
        assert.equal(battleTankLayers(reduced).length,3);
        const roof=actualLayers[2];
        assert.deepEqual(roof.frame,gun.frame);
        const x=roof.x+(gun.muzzle.x-gun.x)*sx, y=roof.y+(gun.muzzle.y-gun.y)*sy;
        const core=shotArt(actual,'spark');
        if(core){
            assert.ok(Math.abs(core.x+core.w-core.w/core.frame.w-x)<=1 && Math.abs(core.y+core.h/2-y)<=1,'flash must sit over the recovered barrel');
            glowTimes.push(elapsed);
        }
        assert.ok(!shotArt(reduced,'spark'),'reduced motion has no flare');
        const trace=shotArt(actual,'tracer'),dim=shotArt(reduced,'tracer');
        warmTracer ||= trace && trace.x<x && trace.x>x-140;
        gentleTracer ||= dim && dim.x<x && dim.x>x-140 && dim.alpha>0 && dim.alpha<1;
    }
    for(const [start,end] of [[85,125],[140,180],[195,235]]){
        assert.ok(glowTimes.some(time=>time>=start && time<=end),'each round needs its own flash');
    }
    assert.ok(warmTracer,'short tracer must depart toward the target from the roof');
    assert.ok(gentleTracer,'reduced motion keeps a dimmer tracer');
    gentle.advance(75);
    const blast=()=>scene(gentle).sprites.find(s=>s.texture==='battle-effects');
    const impact=blast();assert.ok(impact,'reduced motion keeps a stable impact cue');
    assert.deepEqual(gentle.takeSounds(),['burstShot','burstShot','burstShot','impact']);
    gentle.advance(45);
    assert.deepEqual(blast(),impact);
});

test('ground burst and fire keep their feet on the selected row and leave room for rays in both layouts',()=>{
    const {battleEnemySlot}=loadPresentation('presentation/shared/BattleScene.ts');
    const {CANNON_FRAME_MS:step}=loadPresentation('presentation/shared/BattlePlayback.ts');
    const spec=require('../../art/fc_combat/source/ground-burst.json');
    const f=fixture({table:'encounter.r13.siding',encounterSeed:39});
    const ids=f.before.ecs.entities.map(e=>e.components.battleUnit).filter(u=>u?.side==='enemy').map(u=>u.unitId);
    assert.equal(ids.length,3);
    for (const portrait of [false,true])for(const [index,targetId] of ids.entries()){
        const foot=battleEnemySlot(3,index,portrait);
        for (const reduced of [false,true])for (const id of [...spec.weapons,'item.fc.61','item.fc.59']) {
            const main=spec.weapons.includes(id), fire=id==='item.fc.61';
            const p=new BattlePlayback();p.reducedMotion=reduced;p.observe(f.before,f.start.events);p.skip();
            const event={type:'BattleActionResolved',data:{battleId:f.before.battle.id,actorId:'actor.protagonist',targetId,
                kind:main?'attack':'splash',damage:5,weapon:main?'main':'special',mainGunId:main?id:undefined,auxiliaryId:main?undefined:id}};
            p.observe(f.before,[event]);p.advance((main?34*step:0)+.01);
            let prev,full=false;
            const clear=main?36:32;
            for(let tick=0;tick<=clear;tick++){
                if(tick)p.advance(step);
                const draw=composeBattleScene(assets,f.before,p,1000,targetId,[],portrait);
                const effects=draw.sprites.filter(s=>s.texture==='battle-effects');
                assert.equal(effects.length,tick===clear?0:1,id+' frame '+tick);
                if(tick===clear)break;
                const s=effects[0],scale=s.w/s.frame.w;
                assert.equal(scale,Math.floor(scale));
                assert.ok(Math.abs(s.x+s.w/2-foot.x)<=1);
                if(reduced){
                    if(prev)assert.deepEqual(s,prev);
                    assert.equal(draw.shakeY??0,0);
                    prev=s;
                }
                if(main){
                    assert.equal(scale,(portrait?[2,4,4]:[3,4,4])[index],id);
                    if(!reduced && tick===14)assert.equal(draw.shakeY,id==='item.fc.54'?-6:-4);
                    const cellIndex=assets.battle.effects.animations[spec.clip]
                        .findIndex(({frame})=>assets.battle.effects.frames[frame]===s.frame);
                    const cell=spec.frames[cellIndex];
                    assert.equal(s.y+spec.baseline*scale,foot.y);
                    assert.ok(foot.y-(cell.source[3]+(cell.baselineOffset??0))*scale+(draw.shakeY??0)>=0);
                    full ||= cell.source[2]===64;
                }else if(fire){
                    assert.equal(s.y+s.h,foot.y);
                    full ||= s.frame.h===40;
                }else{
                    assert.ok([assets.battle.effects.shots.arcA,assets.battle.effects.shots.arcB].includes(s.frame));
                    full=true;
                }
            }
            assert.ok(full,id);
        }
    }
});

test('195 fragment shells use one launch and one ground-impact sound across actual attack and splash events',()=>{
    const id='item.fc.50', shellId='shell.fragment';
    const {CANNON_FRAME_MS:step}=loadPresentation('presentation/shared/BattlePlayback.ts');
    const {battleEnemySlot}=loadPresentation('presentation/shared/BattleScene.ts');
    const {baseline}=require('../../art/fc_combat/source/ground-burst.json');
    const groundFrame=index=>assets.battle.effects.frames[`cannon-hit-ground-0${index}`];
    for(const [battleSeed,misses] of [[2000,[false,false]],[18000,[true,false]],[6000,[false,true]]]){
        const f=armedCannonFixture(id,{battleSeed,loadedShells:{[shellId]:1}});
        const turn=f.command({type:'Attack',targetId:f.target,weapon:'main',shellId});
        assert.ok(turn.ok,turn.error);
        const events=turn.events.filter(e=>e.type==='BattleActionResolved'&&e.data.mainGunId===id);
        assert.deepEqual(events.map(e=>e.data.kind),['attack','splash']);
        assert.deepEqual(events.map(e=>e.data.miss),misses);
        assert.ok(events.every(e=>e.data.shellId===shellId));
        assert.notEqual(events[0].data.targetId,events[1].data.targetId);
        const targets=f.before.ecs.entities.map(e=>e.components.battleUnit).filter(u=>u?.side==='enemy');
        for(const speed of [1,2,4])for(const reducedMotion of [false,true]){
            const p=new BattlePlayback();p.speed=speed;p.reducedMotion=reducedMotion;
            p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,events);
            const draw=()=>composeBattleScene(assets,turn.snapshot,p,p.elapsed,f.target);
            const effects=()=>draw().sprites.filter(s=>s.texture==='battle-effects');
            const at=elapsed=>p.advance((elapsed-p.elapsed)/speed);
            at(32*step);
            assert.deepEqual(p.takeSounds(),['cannon']);
            assert.equal(p.impacted,false);
            assert.deepEqual(effects(),[shotArt(draw(),'shell')]);
            at(34*step-.01);
            assert.equal(p.impacted,false);
            assert.deepEqual(p.takeSounds(),[]);
            p.advanceAction();
            for(const [index,{data}] of events.entries()){
                const start=index?0:34*step;
                assert.equal(p.current.kind,data.kind);
                assert.equal(p.current.targetId,data.targetId);
                assert.ok(Math.abs(cueDuration(p.current)-start-37*step)<1e-6);
                assert.deepEqual(p.takeSounds(),index===misses.indexOf(false)?['groundImpact']:[]);
                assert.equal(p.enemyHp[data.targetId],data.targetHp);
                const first=effects();
                assert.equal(first.length,data.miss?0:1);
                if(data.miss){
                    assert.equal(draw().shakeY??0,0);
                }else{
                    const blast=first[0],scale=blast.w/blast.frame.w;
                    const foot=battleEnemySlot(targets.length,targets.findIndex(unit=>unit.unitId===data.targetId));
                    assert.deepEqual(blast.frame,groundFrame(reducedMotion?4:0));
                    assert.equal(blast.x+blast.w/2,foot.x);
                    assert.equal(blast.y+baseline*scale,foot.y);
                }
                at(start+35.1*step);
                if(data.miss)assert.deepEqual(effects(),[]);
                else if(reducedMotion)assert.deepEqual(effects(),first);
                else assert.deepEqual(effects().map(s=>s.frame),[groundFrame(8)]);
                at(start+36.1*step);
                assert.deepEqual(effects(),[]);
                assert.deepEqual(p.takeSounds(),[]);
                at(start+37.1*step);
            }
            assert.equal(p.busy,false);
            assert.deepEqual(p.takeSounds(),[]);
        }
    }
});

test('the three laser pulses belong to the first hit at any speed, including a follow-up after a miss',()=>{
    const f=fixture({formation:['ant','ant']});
    const {CANNON_FRAME_MS:dt}=loadPresentation('presentation/shared/BattlePlayback.ts');
    const ids=f.before.ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy').map(e=>e.components.battleUnit.unitId);
    const event=(i,miss)=>({type:'BattleActionResolved',data:{battleId:f.before.battle.id,
        actorId:'actor.protagonist',targetId:ids[i],kind:i?'splash':'attack',damage:miss?0:3,
        weapon:'secondary',auxiliaryId:'item.fc.6d',miss}});
    for(const speed of [1,2,4])for(const first of [0,1,2]){
        const p=new BattlePlayback();p.speed=speed;p.observe(f.before,f.start.events);p.skip();
        p.observe(f.before,[event(0,first>0),event(1,first>1)]);
        const sequence=[];
        for(let i=0;i<2;i++){
            p.advance(0);
            const tc=cueImpact(p.current);
            if(!i){
                assert.ok(Math.abs(tc-100-32*dt)<.001);
                p.advance(100/speed);assert.deepEqual(p.takeSounds(),['beamFire']);
                p.advance((tc-100-.5)/speed);assert.deepEqual(p.takeSounds(),[]);
                p.advance(.51/speed);
            }
            for(let pulse=0;pulse<3;pulse++){
                if(pulse){p.advance((12*dt-.25)/speed);assert.deepEqual(p.takeSounds(),[]);p.advance(.26/speed);}
                const heard=p.takeSounds();sequence.push(...heard);
                assert.deepEqual(heard,i===first?['beamImpact']:[]);
            }
            p.advanceAction();assert.deepEqual(p.takeSounds(),[]);
        }
        assert.equal(sequence.length,first===2?0:3);
    }
});

test('on-foot battle events preserve the weapon at order time, including the default crossbow and its delayed hit',()=>{
    for(const speed of [1,2,4]){
        const f=fixture({mode:'walk'});
        const turn=f.command({type:'Attack',weapon:'personal',targetId:f.target});
        const action=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.personalWeaponId);
        assert.equal(action.data.personalWeaponId,'item.r01.default_sidearm');
        assert.equal(action.data.actionName,'弩');
        assert.match(action.data.text,/（弩）/);
        assert.equal(action.data.miss,false);
        const p=new BattlePlayback();
        p.observe(f.before,f.start.events);p.skip();p.takeSounds();p.speed=speed;
        p.observe(turn.snapshot,[action]);
        const scene=()=>composeBattleScene(assets,turn.snapshot,p,p.elapsed,f.target);
        p.advance(95/speed);
        assert.ok(shotArt(scene(),'bowLoaded'));
        assert.deepEqual(p.takeSounds(),[]);
        p.advance(45/speed);
        assert.ok(shotArt(scene(),'bow'));
        const bolt=shotArt(scene(),'bolt');
        assert.deepEqual(p.takeSounds(),['shot']);
        p.advance((cueImpact(p.current)-p.elapsed-1)/speed);
        assert.ok(shotArt(scene(),'bolt').x<bolt.x);
        assert.equal(p.impacted,false);
        p.advance(2/speed);
        assert.deepEqual(p.takeSounds(),['boltHit']);
        assert.ok(shotArt(scene(),'chipHit'));
        assert.ok(!shotArt(scene(),'bolt'));
        assert.ok(p.impacted);
    }
});

test('axe fighters step up to an enemy and return, with stationary reduced motion and silent misses',()=>{
    const f=fixture({mode:'walk',worn:{weapon:'item.fc.2c'}});
    const turn=f.command({type:'Attack',weapon:'personal',targetId:f.target});
    const e=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.personalWeaponId);
    assert.equal(e.data.actionName,'战斧');
    for(const reduced of [true,false])for(const miss of [true,false]){
        const p=new BattlePlayback();
        p.observe(f.before,f.start.events);p.skip();p.takeSounds();p.reducedMotion=reduced;
        p.observe(f.before,[{...e,data:{...e.data,miss,defeated:false}}]);p.advance(0);
        const scene=()=>composeBattleScene(assets,f.before,p,p.elapsed,f.target);
        const x=()=>scene().sprites.find(s=>s.texture==='hero-atlas').x;
        const home=x(),duration=cueDuration(p.current);
        p.advance(cueImpact(p.current)+3);
        assert.ok(reduced?x()===home:x()<home-100);
        assert.ok(shotArt(scene(),reduced?'axeReady':'axeDown'));
        assert.equal(!!shotArt(scene(),'cut'),!miss);
        assert.deepEqual(p.takeSounds(),miss?[]:['bladeHit']);
        p.advance(duration-p.elapsed-1);assert.equal(x(),home);
    }
});

test('a personal group attack launches once and plays contact only for the first successful target',()=>{
    const f=fixture({mode:'walk',formation:['ant','ant'],worn:{weapon:'item.r01.cluster_blaster'}});
    const turn=f.command({type:'Attack',weapon:'personal',targetId:f.target});
    const actions=turn.events.filter(e=>e.type==='BattleActionResolved'&&e.data.personalWeaponId);
    assert.equal(actions.length,2);
    assert.equal(actions[1].data.personalWeaponId,'item.r01.cluster_blaster');
    for(const misses of [[true,true],[true,false],[false,false]]){
        const p=new BattlePlayback();
        p.observe(f.before,f.start.events);p.skip();p.takeSounds();
        p.observe(f.before,actions.map((e,i)=>({...e,data:{...e.data,miss:misses[i]}})));
        p.advance(3000);
        assert.deepEqual(p.takeSounds(),['burstShot','burstShot',...(misses.every(Boolean)?[]:['impact'])]);
    }
});

test('the action window names the actual cannon, selected shell and follow-up weapon independent of the current loadout',()=>{
    const f=fixture({formation:['ant','ant']});
    for(const [data,name] of [
        [{mainGunId:'item.fc.53'},'205加农炮'],
        [{mainGunId:'item.fc.54',shellId:'shell.bore',actionName:'钻壳弹'},'220加农炮·钻壳弹'],
        [{weapon:'special',kind:'splash',auxiliaryId:'item.fc.63'},'追加·截击'],
        [{weapon:'secondary',auxiliaryId:'item.fc.67'},'格林炮'],
        [{},'主炮']
    ]){
        const p=new BattlePlayback();p.observe(f.before);p.skip();
        p.observe(f.before,[{type:'BattleActionResolved',data:{actorId:'actor.protagonist',targetId:f.target,
            battleId:f.before.battle.id,kind:'attack',weapon:'main',damage:1,...data}}]);
        p.advance(0);assert.equal(battleActionReadout(f.before,p).action,name);
    }
});
