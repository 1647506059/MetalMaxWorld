const test=require('node:test');
const assert=require('node:assert/strict');
const {loadPresentation}=require('./helpers/presentation-loader.cjs');
const {MapMotion,mapCamera}=loadPresentation('presentation/shared/MapMovement.ts');
const {FC_MAP_CELL_PIXELS,MapGait,mapMotionLift,mapUnitRect}=loadPresentation('presentation/shared/MapScale.ts');
const point=(x,y=0,mapId='world')=>({x,y,mapId});

test('committed grid steps render continuously at 280ms per tile without stop/start easing',()=>{
    const motion=new MapMotion(),start=point(0),target=Object.freeze(point(1));
    motion.reset(start,0);motion.observe(target,0,true);
    assert.equal(motion.sample(0).x,0);assert.equal(motion.sample(140).x,.5);
    assert.equal(motion.sample(280).x,1);motion.observe(point(2),280,true);
    assert.equal(motion.sample(420).x,1.5);assert.equal(motion.sample(560).x,2);
    assert.equal(motion.moving,false);assert.deepEqual(target,point(1));
});

test('an early turn follows the grid corner instead of taking a diagonal through collision tiles',()=>{
    const motion=new MapMotion();motion.reset(point(0),0);motion.observe(point(1),0,true);
    motion.observe(point(1,1),140,true);
    assert.equal(motion.facing('south'),'east');
    assert.deepEqual(motion.sample(210),point(.75));
    assert.deepEqual(motion.sample(280),point(1));
    assert.equal(motion.facing('east'),'south');
    assert.deepEqual(motion.sample(420),point(1,.5));
    assert.deepEqual(motion.sample(560),point(1,1));
});

test('blocked steps keep the valid path; map transitions, restore and reset do not replay travel',()=>{
    const motion=new MapMotion();motion.reset(point(0),0);motion.observe(point(1),0,true);
    motion.observe(point(1),140,false);assert.equal(motion.sample(210).x,.75);
    motion.observe(point(50,20,'town'),210,true);assert.deepEqual(motion.sample(210),point(50,20,'town'));
    motion.observe(point(51,20,'town'),210,true);motion.reset(point(51,20,'town'),220);
    assert.deepEqual(motion.sample(1000),point(51,20,'town'));assert.equal(motion.moving,false);
});

test('camera scrolls with intermediate positions, stays in map bounds and aligns to display pixels',()=>{
    const view={originX:0,originY:0,width:100,height:100};
    assert.deepEqual(mapCamera(point(16.5,9.25),view,32,18),{x:.5,y:.25});
    assert.deepEqual(mapCamera(point(0),view,32,18),{x:0,y:0});
    assert.deepEqual(mapCamera(point(100,100),view,32,18),{x:68,y:82});
    const result=mapCamera(point(16.1234,9.4567),view,32,18);
    assert.ok(Number.isInteger(result.x*32)&&Number.isInteger(result.y*32));
});

test('horizontal camera travel keeps the tank fixed onscreen across source-pixel boundaries',()=>{
    const view={originX:-10,originY:-5,width:100,height:80};
    for (const [width,pixels] of [[960,FC_MAP_CELL_PIXELS],[483,FC_MAP_CELL_PIXELS],[960,32]]) {
        const anchors=new Set();
        const cameraPositions=[];
        for (let i=0;i<120;i++) {
            const tank=point(40+i*0.073,12);
            const camera=mapCamera(tank,view,width/32,18,pixels);
            anchors.add(mapUnitRect(tank.x,tank.y,camera.x,camera.y,0,pixels).x);
            cameraPositions.push(camera.x);
        }
        assert.equal(anchors.size,1);
        assert.ok(cameraPositions.at(-1)>cameraPositions[0]);
    }
});

test('walking keeps fractional lift on the pixel-aligned map and settles over successive frames',()=>{
    const gait = new MapGait(), stepMs = 240;
    gait.advance(90,true);
    const poseY = () => mapUnitRect(6,4,0,1,-mapMotionLift(gait.elapsed,stepMs,gait.strength),FC_MAP_CELL_PIXELS).y;
    const ground = mapUnitRect(6,4,0,1).y;
    const heights = [poseY()];
    for (let i=0;i<6;i++) {
        gait.advance(15,false);
        heights.push(poseY());
    }
    assert.equal(gait.elapsed,90);
    assert.equal(new Set(heights).size,7);
    assert.equal(heights.at(-1),ground);
    assert.ok(heights.every((y,i) => i === 0 || y > heights[i-1] && y - heights[i-1] < .25));
    gait.advance(15,true);
    assert.equal(gait.elapsed,105);
    assert.ok(poseY() < ground && poseY() > ground-.1);
});
