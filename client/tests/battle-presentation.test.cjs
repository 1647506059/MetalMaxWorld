const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattlePlayback, BATTLE_INTRO_MS, BATTLE_ENTRY_MS, ENCOUNTER_FLASH_MS, VICTORY_HOLD_MS } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { composeBattleScene, battleRegion } = loadPresentation('presentation/shared/BattleScene.ts');
const { battleLog, BattleLogPacing } = loadPresentation('presentation/shared/BattleLog.ts');
const { BattleMenu } = loadPresentation('presentation/shared/BattleMenu.ts');
const clone = x => JSON.parse(JSON.stringify(x));
function fixture({ hp=80, sp=20, wear=0, table='encounter.r01.forest', slowCrew=false, battleSeed=2000,
    formation, mode='drive', gear, worn }={}) {
    const maps = { r01_world: { id:'r01_world',sceneKey:'World_R01',title:'Battle test',width:12,height:12,tileSize:32,contentVersion:'battle.scene.test',
        walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,spawns:{from_factory:{x:1,y:1,facing:'east'}},portals:[],objects:[],safeZones:[],
        encounterRules:{minSteps:1,chance:1,graceSteps:6},encounterZones:[{id:'all',x:0,y:0,width:12,height:12,enabled:true,tableId:table,backgroundKey:'battle.bg.r01.forest'}] } };
    let world = new GameWorld(maps,123), state=clone(world.snapshot());
    state.ecs.entities[0].components.actor.hp=hp;
    state.ecs.entities[0].components.driver.mode=mode;
    Object.assign(state.ecs.entities[0].components.actor, worn);
    if (gear) state.ecs.entities[2].components.inventory.items = clone(gear);
    const vehicle = state.ecs.entities[1].components.vehicle;
    Object.assign(vehicle,{sp:sp === 'full' ? vehicle.maxSp : sp,wear});state.random.battle=battleSeed;
    world=GameWorld.restore(maps,state);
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
    p.advance(299);assert.equal(battleLog(turn.snapshot,p,f.target),'');
    p.advance(1);const scene=composeBattleScene(assets,turn.snapshot,p,1300,f.target);
    assert.match(scene.texts[0].text,/装甲受损.*−\d+ SP/);assert.ok(battleLog(turn.snapshot,p,f.target).includes(p.current.text));
    assert.equal(p.records.length,1);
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

test('vehicle commands expose six entries and weapon selection spends no turn until a target is confirmed',()=>{
    const f=fixture(),menu=new BattleMenu();menu.observe(f.before);
    const committed=JSON.stringify(f.world.snapshot());
    assert.deepEqual(menu.view(f.before,true).entries.map(e=>e.label),['主炮','副炮','S-E','炮弹','道具','辅助']);
    assert.deepEqual(menu.view(f.before,true).entries.map(e=>e.enabled),[true,false,false,true,true,true]);
    menu.choose('ammo',f.before,true);assert.match(menu.view(f.before,true).context,/发.*暂无可用的特殊炮弹/);
    menu.choose('back',f.before,true);
    menu.choose('main',f.before,true);assert.equal(menu.page,'targets');
    assert.ok(menu.view(f.before,true).context.includes(f.before.ecs.entities.find(e=>e.components.battleUnit?.unitId===f.target).components.battleUnit.name));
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
    assert.equal(p.takeSounds().includes('heal'),false);p.skip();assert.equal(p.mode,'walk');
    const up=f.command({type:'ChangeTravelMode',mode:'drive'});assert.equal(up.ok,true);
    p.observe(up.snapshot,up.events);assert.equal(p.mode,'walk');p.advance(260);assert.equal(p.mode,'drive');
    p.skip();assert.equal(p.sp,up.snapshot.ecs.entities[1].components.vehicle.sp);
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
    assert.match(menu.view(f.before,true).entries[0].label, /攻击 16→24/);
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
    change('equip:pocket.carbine',/已装备旧式卡宾枪/);
    assert.ok(!menu.view(f.world.snapshot(),true).entries.some(entry => entry.id === 'equip:pocket.carbine.copy'));
    const refreshed = change('equip:pocket.rifle',/已装备短管步枪/);
    assert.deepEqual(refreshed.ecs.entities[2].components.inventory.items.find(item=>item.instanceId==='pocket.carbine'),gear[0]);
    const armored = change('equip:pocket.vest', /已装备防护背心/);
    assert.equal(armored.ecs.entities[0].components.battleUnit.attack,34);
    assert.equal(armored.ecs.entities[0].components.battleUnit.defense,8);
    assert.match(menu.view(armored,true).context,/短管步枪.*防护背心/);
    const unarmored = change('unequip:armor', /已卸下防护背心/);
    assert.equal(unarmored.ecs.entities[0].components.battleUnit.defense,4);
    assert.deepEqual(unarmored.ecs.entities[2].components.inventory.items.find(item=>item.instanceId==='pocket.vest'),gear[3]);
    menu.choose('back',unarmored,true);
    menu.choose('attack',unarmored,true);
    const attack = menu.choose(`enemy:${f.target}`, unarmored, true);
    const damage = result => result.events.find(e=>e.type==='BattleActionResolved' && e.data.weapon==='personal').data.damage;
    const normal = fixture({ mode: 'walk' });
    assert.equal(damage(f.command(attack)) - damage(normal.command({...attack,targetId:normal.target})),18);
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
    menu.choose('main',f.before,true);
    let view=menu.view(f.before,true);assert.deepEqual(view.entries.map(e=>e.label),['拾铁巨蚁×2','返回']);
    assert.equal(view.context,'拾铁巨蚁×2');assert.doesNotMatch(view.context,/目标\s*\d/);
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

test('cannon audio uses original driver files and fires the explosion sound exactly at impact',()=>{
    const f=fixture(),turn=f.command({type:'Attack',weapon:'main',targetId:f.target});
    const shot=turn.events.find(e=>e.data.weapon==='main'),p=new BattlePlayback();assert.ok(shot);
    p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,[shot]);p.advance(0);
    assert.deepEqual(p.takeSounds(),['cannon']);p.advance(299);assert.deepEqual(p.takeSounds(),[]);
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

test('victory settlement waits for the last action and holds real reading time despite speed and skip',()=>{
    for(const speed of [1,4]){
        const f=fixture(),p=new BattlePlayback();p.speed=speed;p.observe(f.before,f.start.events);p.skip();
        for(let i=0;i<30&&f.world.snapshot().battle.phase==='command';i++){
            const target=f.world.snapshot().ecs.entities.find(e=>e.components.battleUnit?.side==='enemy'&&e.components.battleUnit.hp>0).components.battleUnit.unitId;
            const turn=f.command({type:'Attack',targetId:target,weapon:'main'});p.observe(turn.snapshot,turn.events);
            assert.equal(p.victoryReady,false);p.skip();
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
    assert.equal(p.hp,80);assert.equal(p.sp,f.before.ecs.entities[1].components.vehicle.sp);assert.ok(p.takeSounds().includes('guard'));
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
                assert.ok(p.takeSounds().includes('impact'));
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
    const f=fixture(),turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
    const cannon=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');assert.ok(cannon);
    const p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();p.observe(turn.snapshot,[cannon]);
    p.advance(299);let scene=composeBattleScene(assets,turn.snapshot,p,1000,f.target);
    assert.equal(scene.sprites.some(s=>s.texture==='battle-effects'),false);
    p.advance(1);scene=composeBattleScene(assets,turn.snapshot,p,1001,f.target);
    const impact=scene.sprites.find(s=>s.texture==='battle-effects');assert.ok(impact);
    assert.equal(impact.w,impact.frame.w*3);assert.equal(impact.h,impact.frame.h*3);
    assert.ok(impact.w>=288,'transparent margins must not shrink the main-cannon impact');
    assert.deepEqual(scene.texts,[]);assert.ok(battleLog(turn.snapshot,p,f.target).includes(cannon.data.text));
    for(const [key,expected] of [['battle.bg.r01.wilderness','wilderness'],['battle.bg.r01.forest','forest'],['battle.bg.r01.scrapyard','scrapyard'],['battle.bg.r01.factory','factory']]){
        assert.equal(battleRegion(key),expected);const state=clone(turn.snapshot);state.battle.backgroundKey=key;
        const frame=composeBattleScene(assets,state,p,1000,f.target).sprites[0];assert.deepEqual(frame.frame,assets.battle.backgrounds[expected].frame);
    }
    const clip=assets.battle.effects.animations[cannon.data.defeated?'cannon-hit-27':'cannon-hit-01'];
    p.advance(clip[0].durationMs+.01);
    scene=composeBattleScene(assets,turn.snapshot,p,1050,f.target);assert.deepEqual(scene.sprites.find(s=>s.texture==='battle-effects').frame,assets.battle.effects.frames[clip[1].frame]);
});

test('every actual main-cannon shot explodes, including nonfatal hits, kills, misses and flashing disabled',()=>{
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
            p.advance(300);const first=composeBattleScene(assets,turn.snapshot,p,1000,f.target);
            const blast=first.sprites.find(s=>s.texture==='battle-effects');assert.ok(blast,kind+' must visibly explode');
            assert.equal(blast.w,288);assert.equal(blast.h,288);
            if(kind==='miss'){
                assert.deepEqual(first.texts,[]);assert.ok(battleLog(turn.snapshot,p,f.target).includes(cue.data.text));
                assert.equal(cue.data.damage,0);assert.equal(p.enemyHp[f.target],cue.data.targetHp);
            }
            p.advance(200);const next=composeBattleScene(assets,turn.snapshot,p,1200,f.target).sprites.find(s=>s.texture==='battle-effects');
            assert.ok(next);
            if(reducedMotion)assert.deepEqual(next.frame,blast.frame,'no-flash mode must hold a visible static explosion');
            assert.ok(p.takeSounds().includes('cannonImpact'),'even a missed shell detonates with the cannon explosion sound');
            p.skip();assert.equal(JSON.stringify(f.world.snapshot()),committed);
        }
    }
});

test('consecutive cannon shots each restart their own explosion through the final killing shot',()=>{
    const f=fixture({table:'encounter.r01.bounty'}),p=new BattlePlayback();p.observe(f.before,f.start.events);p.skip();
    let shots=0;for(let i=0;i<3&&f.world.snapshot().battle.phase==='command';i++){
        const turn=f.command({type:'Attack',targetId:f.target,weapon:'main'});
        const cue=turn.events.find(e=>e.type==='BattleActionResolved'&&e.data.weapon==='main');assert.ok(cue);shots++;
        p.observe(turn.snapshot,[cue]);p.advance(299);
        assert.equal(composeBattleScene(assets,turn.snapshot,p,1000,f.target).sprites.some(s=>s.texture==='battle-effects'),false);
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

test('Guitu HD uses the authored chassis, swaps its two main guns, and mounts the recovered gun independently',()=>{
    const f = fixture(), mounted = withRecoveredRoofGun(f), p = new BattlePlayback();
    const {viewport,chassis,parts} = hdTankArt();
    const atlas = fs.readFileSync(path.join(__dirname,'../assets/resources/gameplay/v1/tank-battle-atlas.png'));
    const approvedAtlas = path.join(__dirname,'../../art/region01_design/animations/tank_guitu_hd_v03/runtime-battle-atlas.png');
    assert.deepEqual(atlas,fs.readFileSync(approvedAtlas));
    const atlasWidth = atlas.readUInt32BE(16), atlasHeight = atlas.readUInt32BE(20);
    for (const {frame} of [chassis,...Object.values(parts)]) {
        assert.ok(frame.x>=0 && frame.y>=0 && frame.x+frame.w<=atlasWidth && frame.y+frame.h<=atlasHeight);
    }
    const starter = parts['item.first_main_gun'];
    const long = parts['item.r01.long_cannon'];
    const secondary = parts['item.r01.20mm'];
    assert.deepEqual([starter.muzzle,long.muzzle,secondary.muzzle],[{x:95,y:89},{x:49,y:89},{x:181,y:67}]);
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
    upgraded.ecs.entities.find(e=>e.components.vehicle).components.vehicle.mainGun='item.r01.long_cannon';
    assert.deepEqual(layers(upgraded),[plainLayers[0],expected(long),armedLayers[2]]);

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
    const {viewport,parts} = hdTankArt(), sx = viewport.w/320, sy = viewport.h/180;
    for (const itemId of ['item.first_main_gun','item.r01.long_cannon']) {
        const f = fixture(), entity = f.world.ecs.query('vehicle')[0];
        const vehicle = f.world.ecs.get(entity,'vehicle');
        f.world.ecs.set(entity,'vehicle',{...vehicle,mainGun:itemId}); f.world.ecs.flush();
        const armed = f.world.snapshot();
        const turn = f.command({type:'Attack',weapon:'main',targetId:f.target});
        const shot = turn.events.find(e=>e.data.weapon==='main');
        assert.ok(shot,itemId);
        const p = new BattlePlayback(); p.observe(armed,f.start.events); p.skip();
        p.observe(turn.snapshot,[shot]); p.advance(121);
        const scene = composeBattleScene(assets,turn.snapshot,p,1000,f.target);
        const gun = battleTankLayers(scene)[1], art = parts[itemId];
        assert.deepEqual(gun.frame,art.frame);
        const flash = scene.over.find(mark=>mark.color==='#fff1b5');
        assert.ok(flash,itemId);
        closeTo(flash.x+flash.w/2,gun.x+(art.muzzle.x-art.x)*sx,itemId+' muzzle X');
        closeTo(flash.y+flash.h/2,gun.y+(art.muzzle.y-art.y)*sy,itemId+' muzzle Y');
    }
});

test('the recovered HD gun fires from its mounted muzzle and reduced motion keeps a readable strike',()=>{
    const f=fixture(), mounted=withRecoveredRoofGun(f);
    const turn=f.command({type:'Attack',weapon:'secondary',targetId:f.target});
    const shot=turn.events.find(e=>e.data.weapon==='secondary');
    assert.ok(shot);assert.equal(shot.data.miss,false);
    const {viewport,parts}=hdTankArt(), gun=parts['item.r01.20mm'];
    const sx=viewport.w/320, sy=viewport.h/180;
    const playback=reducedMotion=>{
        const p=new BattlePlayback();p.reducedMotion=reducedMotion;
        p.observe(mounted,f.start.events);p.skip();p.observe(turn.snapshot,[shot]);p.advance(0);
        assert.deepEqual(p.takeSounds(),['shot']);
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
        for(const core of actual.over.filter(mark=>mark.color==='#fff2bf')){
            assert.ok(Math.abs(core.x+core.w/2-x)<=6 && Math.abs(core.y+core.h/2-y)<=6,'flash must sit over the recovered barrel');
            glowTimes.push(elapsed);
        }
        assert.ok(!reduced.over.some(mark=>mark.color==='#fff2bf'),'reduced motion has no flare');
        warmTracer ||= actual.over.some(mark=>mark.color==='#ffe4a0' && mark.x<x && mark.x>x-140);
        gentleTracer ||= reduced.over.some(mark=>mark.x<x && mark.x>x-140 && mark.alpha>0 && mark.alpha<1);
    }
    for(const [start,end] of [[85,125],[140,180],[195,235]]){
        assert.ok(glowTimes.some(time=>time>=start && time<=end),'each round needs its own flash');
    }
    assert.ok(warmTracer,'short tracer must depart toward the target from the roof');
    assert.ok(gentleTracer,'reduced motion keeps a dimmer tracer');
    gentle.advance(75);
    const impact=scene(gentle).over;
    assert.ok(impact.length,'reduced motion keeps a stable impact cue');
    gentle.advance(45);
    assert.deepEqual(scene(gentle).over,impact);
});
