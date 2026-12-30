const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { MapMovement, mapCamera, riderOffset } = loadPresentation('presentation/shared/MapMovement.ts');
const { gridGaitRate, gridStepSeconds, MapGait, mapUnitRect } = loadPresentation('presentation/shared/MapScale.ts');
const { mapPassage } = loadPresentation('presentation/shared/MapPassage.ts');
const { tankMapPose } = loadPresentation('presentation/shared/TankMapPose.ts');

const mapId = 'r01_world';
const point = (x, y, facing = 'east') => ({ x, y, mapId, facing });
const displayed = (x, y) => ({ x, y, mapId });
const heroId = 'actor.protagonist';
const tankId = 'vehicle.first';
const event = type => [{ type }];

function frame(hero, mode, tank = mode === 'drive' ? hero : point(35, 14), hunter = true) {
    return { battle:null, flags:hunter ? {R01_HUNTER_START:true} : {}, ecs:{ entities:[
        { components:{ identity:{persistentId:heroId}, position:hero, driver:{mode, vehicleId:tankId} } },
        { components:{ identity:{persistentId:tankId}, position:tank } },
    ] } };
}

test('the rider crosses the last tile in eight frames while ECS facing and parked coordinates stay committed',()=>{
    const motion=new MapMovement(), parked=point(40,20,'south'), drive=frame(point(40,20),'drive');
    const walk=frame(point(41,20),'walk',parked), duration=gridStepSeconds(true)*1000;
    motion.observe(walk,[],0);
    assert.equal(motion.sampleMount(0),undefined);
    motion.observe(drive,event('TravelModeChanged'),0);
    assert.deepEqual(motion.sampleMount(0).position,displayed(41,20));
    const half=motion.sampleMount(duration/2);
    assert.equal(half.facing,'west');
    assert.equal(drive.ecs.entities[0].components.position.facing,'east');
    assert.deepEqual(half.position,displayed(40.5,20));
    assert.deepEqual(motion.tank.sample(duration/2),displayed(40,20));
    assert.equal(motion.sampleMount(duration),undefined);
    assert.deepEqual(motion.hero.sample(duration),displayed(40,20));
    motion.observe(frame(parked,'walk',parked),event('TravelModeChanged'),200);
    assert.equal(motion.sampleMount(200).boarding,false);
    assert.deepEqual(riderOffset(parked,parked,motion.sampleMount(200).hatch),{x:0,y:-10});
    assert.deepEqual(riderOffset(parked,parked),{x:10,y:6});
    assert.deepEqual(riderOffset(point(41,20),parked),{x:0,y:0});
    motion.observe(walk,event('Moved'),220);
    assert.equal(motion.sampleMount(220),undefined);
    assert.deepEqual(motion.hero.sample(320),displayed(40.5,20));
});

test('turning around mid-ride uses the displayed tile and never leaks a rider into combat or another map',()=>{
    const motion=new MapMovement(), park=point(40,20), walk=frame(park,'walk',park);
    motion.observe(frame(point(39,20),'drive'),[],0);
    motion.observe(frame(park,'drive'),event('Moved'),0);
    motion.observe(walk,event('TravelModeChanged'),60);
    const off=motion.sampleMount(60);
    assert.equal(off.rolling,true);
    assert.equal(off.position.x,39.45);
    const current=motion.sampleMount(90).position;
    motion.observe(frame(park,'drive'),event('TravelModeChanged'),90);
    assert.deepEqual(motion.sampleMount(90).position,current);
    motion.observe({...walk,battle:{}},event('TravelModeChanged'),95);
    assert.equal(motion.sampleMount(95),undefined);
    motion.observe(walk,event('BattleFinished'),110);
    motion.observe(frame(park,'drive'),event('TravelModeChanged'),115);
    motion.observe(frame({...park,mapId:'r01_town'},'drive'),event('TransitionCommitted'),120);
    assert.equal(motion.sampleMount(120),undefined);
    motion.observe(walk,event('TravelModeChanged'),125);
    assert.equal(motion.sampleMount(125),undefined);
    motion.observe(frame(park,'drive',park,false),event('TravelModeChanged'),130);
    assert.equal(motion.sampleMount(130),undefined);
});

test('a single walking or driving rhythm controls the whole-cell command and the visible path', () => {
    const walkMs = gridStepSeconds(false) * 1000, driveMs = gridStepSeconds(true) * 1000;
    assert.equal(walkMs, 200);
    assert.ok(Math.abs(driveMs - 1000 * 8 / 60) < 1e-9);
    const walk = new MapMovement(), drive = new MapMovement();
    for (const [motion, mode] of [[walk, 'walk'], [drive, 'drive']]) {
        motion.observe(frame(point(40, 20), mode), [], 0);
        motion.observe(frame(point(41, 20), mode), event('Moved'), 0);
    }
    assert.ok(walk.hero.sample(driveMs/2).x < 40.5);
    assert.deepEqual(drive.hero.sample(driveMs/2), displayed(40.5, 20));
    assert.deepEqual(drive.tank.sample(driveMs/2), displayed(40.5, 20));

    const view = { originX:0, originY:0, width:90, height:70 };
    const anchors = new Set();
    for (const fraction of [.6, .7, .8, .9, 1]) {
        const now = driveMs * fraction;
        const hero = drive.hero.sample(now), tank = drive.tank.sample(now);
        const camera = mapCamera(hero, view, 32, 18);
        anchors.add(mapUnitRect(tank.x, tank.y, camera.x, camera.y).x);
    }
    assert.equal(anchors.size, 1, 'the leading tank stays aligned with the scrolling camera');
    assert.deepEqual(drive.hero.sample(driveMs), displayed(41, 20));
    drive.observe(frame(point(41, 21, 'south'), 'drive'), event('Moved'), driveMs);
    assert.deepEqual(drive.hero.sample(1.5 * driveMs), displayed(41, 20.5));
    assert.deepEqual(drive.tank.sample(1.5 * driveMs), displayed(41, 20.5));
    assert.deepEqual(drive.hero.sample(2 * driveMs), displayed(41, 21));
    assert.deepEqual(walk.hero.sample(walkMs/2), displayed(40.5, 20));
    assert.deepEqual(walk.tank.sample(walkMs/2), displayed(35, 14));
    assert.deepEqual(walk.hero.sample(walkMs), displayed(41, 20));
});

for (const mode of ['walk','drive']) test('a '+mode+' encounter completes the last visible step with the party and resets on return',()=>{
    const motion = new MapMovement(),duration=gridStepSeconds(mode==='drive')*1000;
    const party=x=>{
        const s=frame(point(x,20),mode);
        s.ecs.entities.push({components:{identity:{persistentId:'member'},partyMember:{role:'mechanic'},position:point(x-1,20),
            driver:{mode:'walk',vehicleId:''}}});
        return s;
    };
    const start=party(40),met=party(41);
    met.battle={id:'battle.1'};
    motion.observe(start,[],0);
    motion.observe(met,[...event('Moved'),...event('BattleStarted')],0);
    assert.deepEqual(motion.hero.sample(0),displayed(40,20));
    motion.observe(met,[],duration/4);
    assert.deepEqual(motion.hero.sample(duration/2),displayed(40.5,20));
    assert.deepEqual(motion.tank.sample(duration/2),mode==='drive'?displayed(40.5,20):displayed(35,14));
    assert.equal(motion.sampleFollowers(duration/2).get('member').x,39.5);
    assert.deepEqual(motion.hero.sample(duration),displayed(41,20));
    assert.equal(motion.sampleFollowers(duration).get('member').moving,false);
    assert.equal(met.ecs.entities[0].components.position.x,41);
    motion.observe(start,event('BattleFinished'),duration+1);
    assert.deepEqual(motion.hero.sample(duration+1),displayed(40,20));
    assert.equal(motion.hero.moving,false);
});

test('walking companions and their vehicles follow the leader cadence without cutting across a corner',()=>{
    const motion=new MapMovement();
    const party=(x,y,mode='walk')=>{
        const s=frame(point(x+1,y-1),'walk');
        const pos=point(x,y);
        s.ecs.entities.push({components:{identity:{persistentId:'friend'},partyMember:{role:'mechanic'},position:pos,
            driver:{mode,vehicleId:mode==='drive'?'second':''}}});
        if(mode==='drive')s.ecs.entities.push({components:{identity:{persistentId:'second'},position:{...pos},vehicle:{}}});
        return s;
    };
    motion.observe(party(39,20),[],0);
    motion.observe(party(40,20),event('Moved'),0);
    const sample=(ms,id='friend')=>motion.sampleFollowers(ms).get(id);
    assert.deepEqual(sample(100),{...displayed(39.5,20),facing:'east',moving:true,phase:.5});
    motion.observe(party(40,19),event('Moved'),185);
    assert.deepEqual(sample(200),{...displayed(40,20),facing:'north',moving:true,phase:0});
    assert.equal(sample(300).y,19.5);
    assert.equal(sample(400).moving,false);
    motion.observe(party(40,19,'drive'),event('TravelModeChanged'),400);
    assert.equal(sample(400),undefined);
    motion.observe(party(41,19,'drive'),event('Moved'),400);
    assert.equal(sample(500,'second').x,40.5);
    motion.observe(party(42,19,'drive'),event('TransitionCommitted'),520);
    assert.equal(sample(520,'second').x,42);
    assert.equal(sample(520,'second').moving,false);
    motion.observe(frame(point(44,18),'walk'),[],550);
    assert.equal(motion.sampleFollowers(580).size,0);
});

test('old continuous offsets and canceled passages reset display coordinates immediately', () => {
    const motion = new MapMovement();
    const oldWalk = hero => frame(hero,'walk',undefined,false);
    motion.observe(oldWalk(point(40, 20)), [], 0);
    motion.observe(oldWalk({ ...point(40, 20), offsetX:.3 }), event('PositionAdvanced'), 100);
    assert.deepEqual(motion.hero.sample(100), displayed(40.3, 20));
    assert.deepEqual(motion.hero.sample(250), displayed(40.3, 20));

    motion.observe(oldWalk(point(40, 20)), event('TransitionCommitted'), 250);
    motion.observe(oldWalk(point(41, 20)), event('Moved'), 250);
    assert.deepEqual(motion.hero.sample(390), displayed(40.5, 20));
    motion.observe(oldWalk(point(40, 20)), event('TransitionAborted'), 400);
    assert.deepEqual(motion.hero.sample(400), displayed(40, 20));
    assert.deepEqual(motion.hero.sample(800), displayed(40, 20));
    assert.equal(motion.hero.moving, false);
});

test('a short drive displays both source tread frames within one grid tile', () => {
    const tank = require('../assets/resources/gameplay/v1/tank-animations.json');
    const clip = tank.animations['right.drive'];
    const cycle = clip.durationsMs.reduce((sum, duration) => sum + duration, 0);
    const rate = gridGaitRate(true,cycle);
    const gait = new MapGait();
    const pose = () => tankMapPose(tank,'right',gait.elapsed,true).frame;
    assert.deepEqual(pose(),tank.frames[clip.frames[0]].frame);
    gait.advance(gridStepSeconds(true)*1000*.55,true,rate);
    assert.deepEqual(pose(),tank.frames[clip.frames[1]].frame);
    gait.advance(gridStepSeconds(true)*1000*.50,true,rate);
    assert.deepEqual(pose(),tank.frames[clip.frames[0]].frame);
});

test('a departure continues from the visible approach, through the corner and into the arrival fade', () => {
    const departure = {
        phase:'departure', mapId, from:{x:41, y:20.5}, to:{x:41, y:21.2}, facing:'south',
        mode:'walk', startedAt:1000, durationMs:240,
    };
    const lastRendered = { x:40.8, y:20 };
    assert.deepEqual(mapPassage(departure, mapId, 1000, lastRendered).position, lastRendered);
    const approach = mapPassage(departure, mapId, 1120, lastRendered).position;
    assert.equal(approach.x, 41);
    assert.ok(Math.abs(approach.y - 20.5) < 1e-9);
    assert.deepEqual(mapPassage(departure, mapId, 1240, lastRendered).position, departure.to);
    const arrival = { ...departure, phase:'arrival', mapId:'r01_town', from:{x:20,y:26.85}, to:{x:20,y:26}, facing:'north' };
    assert.equal(mapPassage(arrival, mapId, 1240, lastRendered), null);
    assert.deepEqual(mapPassage(arrival, arrival.mapId, 1000, lastRendered).position, arrival.from);
    assert.deepEqual(mapPassage(arrival, arrival.mapId, 1240, lastRendered).position, arrival.to);
});
