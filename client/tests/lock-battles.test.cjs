const test = require('node:test');
const assert = require('node:assert/strict');
const {
    anchorContract, battleBounty, drillContract, portContract, southernContract, wardContract,
} = require('../.logic-build/content/definitions/BattleDefinition');
const { maps } = require('../.logic-build/content/registries/maps.generated');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { HERO, TANK } = require('../.logic-build/simulation/contracts/Contracts');
const { startBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { GARAGE_SECOND } = require('../.logic-build/simulation/systems/ExpeditionSystem');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { battleWarnings } = loadPresentation('presentation/shared/BattleTargets.ts');
const { composeBattleScene } = loadPresentation('presentation/shared/BattleScene.ts');
const { battleActionReadout } = loadPresentation('presentation/shared/BattleLog.ts');
const { cueImpact } = loadPresentation('presentation/shared/BattlePlayback.ts');
const art = {
    hero:require('../assets/resources/gameplay/v1/hero-animations.json'),
    tank:require('../assets/resources/gameplay/v1/tank-animations.json'),
    monsters:require('../assets/resources/gameplay/v1/monsters-animations.json'),
    battle:require('../assets/resources/gameplay/v1/battle-data.json'),
    textures:{keeper:true},
};

const allyId = 'actor.companion.fighter';
const defend = { type: 'Defend' };

function fixture(contract, { flags = {}, mode = 'drive', secondMode, geared = false } = {}) {
    const world = new GameWorld(maps);
    const { ecs, state } = world;
    Object.assign(state.flags, flags);
    const find = id => ecs.query('identity').find(entity => ecs.get(entity, 'identity').persistentId === id);
    const hero = find(HERO), tank = find(TANK);
    const position = ecs.get(hero, 'position');
    const actor = { ...ecs.get(hero, 'actor'), hp: 92, maxHp: 92, drivingTalent: 9,
        ...(geared ? { level: 6, weapon: 'item.fc.33', head: 'item.fc.04', arms: 'item.fc.1e' } : {}) };
    const vehicle = { ...ecs.get(tank, 'vehicle'), sp: 120, maxSp: 120, ammo: 12 };
    ecs.set(hero, 'actor', actor);
    ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode });
    ecs.set(tank, 'vehicle', vehicle);
    if (secondMode) {
        ecs.create({ identity: { persistentId: GARAGE_SECOND, kind: 'vehicle', templateId: GARAGE_SECOND }, position, vehicle: { ...vehicle } });
        ecs.create({
            identity: { persistentId: allyId, kind: 'actor', templateId: allyId }, position,
            actor: { ...actor }, partyMember: { name: '乔临', role: 'fighter', home: position },
            driver: { actorId: allyId, vehicleId: GARAGE_SECOND, mode: secondMode },
        });
    }
    ecs.flush();
    startBattle(ecs, state, contract.tableId, 'visible', contract.objectId, 'fixture', () => {});
    const enemy = ecs.query('battleEnemy')[0];
    const unit = () => ecs.get(enemy, 'battleUnit');
    const shoot = (weapon = 'main') => ({ type: 'Attack', weapon, targetId: unit().unitId });
    const send = (actorId, action) => {
        const result = world.dispatch(world.snapshot().commandSequence + 1, {
            type: 'BattleAction', battleId: state.battle.id, action: { ...action, actorId },
        });
        assert.ok(result.ok, result.error);
        return result;
    };
    const turn = (leader = defend, ally = defend) => {
        state.random.battle = 2000;
        const result = send(HERO, leader);
        return (secondMode ? send(allyId, ally) : result).events
            .filter(event => event.type === 'BattleActionResolved').map(event => event.data);
    };
    const ammo = (id = TANK) => ecs.get(find(id), 'vehicle').ammo;
    const warnings = () => battleWarnings(world.snapshot());
    const disrupt = () => { ecs.set(enemy, 'battleUnit', { ...unit(), disrupted: true }); ecs.flush(); };
    return { world, unit, shoot, turn, ammo, warnings, disrupt };
}

const cue = (events, kind) => events.find(event => event.kind === kind);
const enemyAttack = events => events.find(event => event.kind === 'attack' && event.weapon === 'enemy');

function replay(crew) {
    const play=new BattlePlayback();
    const observe=(events=[])=>play.observe(crew.world.snapshot(),events.map(data=>({type:'BattleActionResolved',data})));
    observe();play.skip();play.takeSounds();
    const render=(time=0,portrait=false)=>composeBattleScene(art,crew.world.snapshot(),play,time,'',[],portrait,
        portrait ? {width:640,height:670} : {width:1060,height:400});
    const until=kind=>{
        for(let i=0;i<50;i++){
            play.advance(0);
            if(play.current?.kind===kind) return;
            if(!play.busy)break;
            play.advanceAction();
        }
        assert.fail('missing cue '+kind);
    };
    return {play,observe,render,until};
}

test('the port tug uses one target, bounded atlas parts, a stable waterline and a timed anchor strike',()=>{
    const c=fixture(portContract), {play,observe,render,until}=replay(c);
    const sizes={};
    for(const name of ['battle-backgrounds','keeper','tank-battle-atlas','monsters-atlas']) {
        const bytes=require('node:fs').readFileSync(require('node:path').join(__dirname,'../assets/resources/gameplay/v1',name+'.png'));
        sizes[name]=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
    }
    const frame0=render();
    assert.equal(frame0.sprites.filter(s=>s.enemyId).length,1);
    const cabin=frame0.sprites.find(s=>s.enemyId);
    assert.equal(cabin.texture,'keeper');
    assert.equal(cabin.targetSize.w,224);
    assert.ok(frame0.scenery.some(s=>s.flipY));
    assert.notDeepEqual(frame0.under,render(920).under);
    play.reducedMotion=true;
    assert.deepEqual(render(1200).scenery,render().scenery);
    assert.deepEqual(render(1200).under,render().under);
    play.reducedMotion=false;
    observe(c.turn());play.skip();
    const ready=render();
    assert.notDeepEqual(ready.sprites.find(s=>s.texture==='monsters-atlas').frame,
        frame0.sprites.find(s=>s.texture==='monsters-atlas').frame);
    for(const frame of [frame0,ready,render(750,true)]) for (const s of [...frame.sprites,...frame.scenery]) {
        const {x,y,w,h}=s.frame, [width,height]=sizes[s.texture];
        assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=width && y+h<=height,s.texture);
    }
    observe(c.turn());until('attack');
    assert.equal(play.current.actorId,c.unit().unitId);
    const hp=play.sp, committed=c.world.snapshot();
    play.advance(cueImpact(play.current)-1);
    assert.equal(play.sp,hp);
    assert.ok(render().over.some(s=>s.color==='#baaa90'));
    play.advance(1);
    assert.equal(play.sp,play.current.sp);
    play.advance(270);
    assert.ok(!render().over.some(s=>s.color==='#baaa90'));
    assert.deepEqual(c.world.snapshot(),committed);
    assert.ok(!replay(fixture(drillContract)).render().scenery);
});

test('the mooring chain signals only the marked driver and reveals defense and sound at contact',()=>{
    for(const result of ['latched','blocked','missed']){
        const c=fixture(anchorContract,{mode:'walk',secondMode:'drive'}), {play,observe,render,until}=replay(c);
        observe(c.turn());play.skip();
        assert.equal(c.unit().anchorTargetId,allyId);
        for(const vertical of [true,false]){
            const marks=render(0,vertical).over.filter(s=>s.color==='#ffb756');
            assert.equal(marks.length,8);
            assert.ok(marks.every(p=>p.x>520));
        }
        if(result==='missed'){
            // Restore a marked driver who is no longer mounted before the round resolves.
            const {ecs}=c.world, driver=ecs.query('identity').find(e=>ecs.get(e,'identity').persistentId===allyId);
            ecs.set(driver,'driver',{...ecs.get(driver,'driver'),mode:'walk'});ecs.flush();
        }
        const events=c.turn(defend,result==='latched'?c.shoot():defend);
        const action=cue(events,'snare');
        assert.equal(action.snareResult,result);
        observe(events);until('snare');play.takeSounds();
        const read=()=>battleActionReadout(c.world.snapshot(),play);
        assert.equal(read().outcome,'');
        assert.equal(read().target,result==='missed'?'':'→ 乔临');
        play.advance(cueImpact(play.current)-1);
        assert.equal(read().outcome,'');
        assert.deepEqual(play.takeSounds(),[]);
        play.advance(1);
        assert.equal(read().outcome,{latched:'本回合车载武器被锁',blocked:'防御成功',missed:'落空'}[result]);
        assert.deepEqual(play.takeSounds(),{latched:['impact'],blocked:['deflect'],missed:[]}[result]);
        const marks=render().over.filter(s=>s.color==='#ff7655' || s.color==='#89e6ff');
        assert.equal(marks.length,result==='missed'?0:8);
        if(marks.length) assert.equal(marks[0].color,result==='blocked'?'#89e6ff':'#ff7655');
        play.skip();
        assert.ok(!render().over.some(s=>s.color==='#baaa90'));
    }
});

test('stage-three encounters register their own bounty IDs while preserving the two southern contracts', () => {
    for (const [contract, payout] of [[portContract, 18000], [wardContract, 24000], [drillContract, 28000], [anchorContract, 36000]]) {
        assert.equal(southernContract(contract.objectId), contract);
        assert.equal(battleBounty(undefined, contract.objectId).payout, payout);
    }
    assert.equal(fixture(drillContract).unit().definitionId, 'drill');
    assert.equal(fixture(anchorContract).unit().definitionId, 'anchor');
});

test('a closed side valve lets the drill submerge and charge, and an open valve keeps it exposed', () => {
    const closed = fixture(drillContract);
    const dive = closed.turn().find(event => event.actionName === '潜入回水');
    assert.equal(dive.kind, 'guard');
    assert.equal(closed.unit().guarding, true);
    assert.match(closed.warnings().join(), /破水钻撞/);
    const charged = closed.turn(closed.shoot());
    assert.equal(enemyAttack(charged).actionName, '破水钻撞');
    assert.deepEqual(closed.warnings(), []);

    const open = fixture(drillContract, { flags: { LOCK_VALVE: true } });
    assert.equal(enemyAttack(open.turn()).actionName, '浅水横钻');
    assert.equal(open.unit().guarding, false);
    const exposed = open.turn(open.shoot());
    assert.equal(enemyAttack(exposed).actionName, '浅水横钻');
    assert.deepEqual(open.warnings(), []);
    assert.ok(exposed.find(event => event.actorId === HERO && event.kind === 'attack').damage >
        charged.find(event => event.actorId === HERO && event.kind === 'attack').damage);
});

test('an interrupted drill wind-up produces no warning or charged strike', () => {
    const drill = fixture(drillContract);
    drill.disrupt();
    assert.equal(cue(drill.turn(), 'disabled').actorId, drill.unit().unitId);
    assert.deepEqual(drill.warnings(), []);
    assert.equal(enemyAttack(drill.turn()).actionName, '浅水横钻');
});

test('an intact anchor chain warns and stops exactly the targeted car before it spends ammunition', () => {
    const crew = fixture(anchorContract, { secondMode: 'drive' });
    const playback = new BattlePlayback();
    playback.observe(crew.world.snapshot(), []);
    assert.match(cue(crew.turn(), 'aim').text, /下回合拖住主角的战车，防御可挡住锚链/);
    assert.match(crew.warnings().join(), /拖锚锁车（主角的战车，可防御）/);
    const round = crew.turn(crew.shoot(), crew.shoot());
    assert.equal(cue(round, 'snare').targetId, HERO);
    assert.equal(cue(round, 'disabled').actorId, HERO);
    assert.equal(crew.ammo(), 12);
    assert.equal(crew.ammo(GARAGE_SECOND), 11);
    assert.deepEqual(crew.warnings(), []);
    playback.observe(crew.world.snapshot(), round.map(data => ({ type: 'BattleActionResolved', data })));
    playback.advance(60000);
    assert.equal(playback.enemyActions.get(crew.unit().unitId).at(-1).targetName, '主角');
    assert.ok(crew.turn(crew.shoot()).some(event => event.actorId === HERO && event.kind === 'attack'));
    assert.equal(crew.ammo(), 11);
});

test('the anchor picks the driving companion in a mixed crew, and their defense blocks the chain', () => {
    const crew = fixture(anchorContract, { mode: 'walk', secondMode: 'drive' });
    crew.turn();
    assert.match(crew.warnings().join(), /乔临的战车/);
    const round = crew.turn(crew.shoot('personal'));
    assert.equal(cue(round, 'snare').targetId, allyId);
    assert.match(cue(round, 'snare').text, /挡住了锚链/);
    assert.ok(round.some(event => event.actorId === HERO && event.kind === 'attack'));
    assert.equal(cue(round, 'disabled'), undefined);
});

test('a lone driver can defend and continue; a cut chain leaves car weapons ready on both rounds', () => {
    const lone = fixture(anchorContract);
    lone.turn();
    assert.match(cue(lone.turn(), 'snare').text, /挡住了锚链/);
    assert.equal(lone.world.snapshot().battle.phase, 'command');
    assert.ok(lone.turn(lone.shoot()).some(event => event.actorId === HERO && event.kind === 'attack'));

    const cut = fixture(anchorContract, { flags: { SALT_CHAIN:true } });
    for (let round = 1; round <= 2; round++) {
        const events = cut.turn(cut.shoot());
        assert.equal(enemyAttack(events).actionName, '撞翻盐架');
        assert.equal(cue(events, 'snare'), undefined);
        assert.deepEqual(cut.warnings(), []);
        assert.equal(cut.ammo(), 12 - round);
    }
});

test('both bounties can be defeated on foot with no map preparation', () => {
    for (const contract of [drillContract, anchorContract]) {
        const foot = fixture(contract, { mode: 'walk', geared: true });
        for (let round = 0; round < 15 && foot.world.snapshot().battle.phase === 'command'; round++) {
            const events = foot.turn(foot.shoot('personal'));
            assert.equal(cue(events, 'snare'), undefined);
        }
        assert.equal(foot.world.snapshot().battle.outcome, 'victory');
        assert.equal(foot.ammo(), 12);
    }
});

test('a single car can win both unprepared encounters using the warnings to time defenses', () => {
    for (const contract of [drillContract, anchorContract]) {
        const car = fixture(contract);
        for (let round = 0; round < 18 && car.world.snapshot().battle.phase === 'command'; round++) {
            car.turn(car.warnings().length ? defend : car.shoot());
        }
        assert.equal(car.world.snapshot().battle.outcome, 'victory');
        assert.ok(car.ammo() < 12);
    }
});

test('battle driver swap preserves the anchor mark, hull fire and ammo while leaving personal bonuses alone',()=>{
    const c=fixture(anchorContract,{secondMode:'drive'}), {world}=c, {ecs}=world;
    const {battleDriverSwaps}=require('../.logic-build/simulation/systems/BattleProfession');
    const find=id=>ecs.query('identity').find(e=>ecs.get(e,'identity').persistentId===id);
    const hero=find(HERO),ally=find(allyId);
    const vehicle=find(GARAGE_SECOND);
    ecs.set(vehicle,'vehicle',{...ecs.get(vehicle,'vehicle'),ammo:6,sp:75,name:'巡路车'});
    ecs.flush();
    c.turn();
    const marked=c.unit().anchorTargetId;
    assert.ok(marked===HERO || marked===allyId);
    ecs.set(hero,'battleUnit',{...ecs.get(hero,'battleUnit'),rally:10,vehicleBurn:{turns:2,damage:5}});
    ecs.flush();
    const before=world.snapshot(), action=battleDriverSwaps(before)[0];
    const play=new BattlePlayback();
    play.observe(before);play.skip();play.takeSounds();
    const result=world.dispatch(before.commandSequence+1,{type:'BattleAction',battleId:before.battle.id,action});
    assert.ok(result.ok,result.error);
    const snare=result.events.find(e=>e.data.kind==='snare').data;
    assert.equal(snare.targetId,marked===HERO?allyId:HERO);
    assert.equal(snare.snareResult,'latched');
    assert.equal(ecs.get(hero,'battleUnit').rally,10);
    assert.equal(ecs.get(hero,'battleUnit').vehicleBurn,undefined);
    assert.deepEqual(ecs.get(ally,'battleUnit').vehicleBurn,{turns:1,damage:5});
    assert.equal(ecs.get(find(TANK),'vehicle').sp,115);
    assert.equal(ecs.get(vehicle,'vehicle').sp,75);
    play.observe(result.snapshot,result.events);play.advance(1);
    assert.equal(play.current.kind,'swapDrivers');
    assert.equal(battleActionReadout(result.snapshot,play).target,'↔ 乔临');
    assert.deepEqual([play.partySp[HERO],play.partySp[allyId]],[75,120]);
    assert.deepEqual([play.partyAmmo[HERO].main,play.partyAmmo[allyId].main],[6,12]);
    play.advance(cueImpact(play.current));
    assert.ok(play.takeSounds().includes('board'));
    play.skip();
    assert.deepEqual([play.partySp[HERO],play.partySp[allyId]],[75,115]);
    assert.deepEqual([c.ammo(),c.ammo(GARAGE_SECOND)],[12,6]);
    assert.equal(world.dispatch(result.snapshot.commandSequence+1,{type:'BattleAction',battleId:before.battle.id,action}).ok,false);
    assert.deepEqual(world.snapshot(),result.snapshot);
});

test('the shortwave tuner hears the intact anchor but does not spend an action or ammo when the chain has been cut',()=>{
    const {automaticPlan}=loadPresentation('presentation/shared/BattleMenu.ts');
    const crew=fixture(anchorContract);
    crew.turn();
    const s=structuredClone(crew.world.snapshot());
    const bag=s.ecs.entities.find(e=>e.components.inventory).components.inventory;
    bag.items.push({instanceId:'radio',templateId:'item.tower.tuner'});
    assert.match(battleWarnings(s).join(),/短波.*锚链.*主角.*辅助→防御/);
    const preview=automaticPlan(s,'standard').preview;
    assert.equal(preview.order.type,'Defend');
    assert.equal(cue(crew.turn(preview.order),'snare').snareResult,'blocked');
    assert.equal(crew.ammo(),12);
    s.flags.SALT_CHAIN=true;
    assert.doesNotMatch(battleWarnings(s).join(),/短波/);
    assert.equal(automaticPlan(s,'standard').preview.order.type,'Attack');
});
