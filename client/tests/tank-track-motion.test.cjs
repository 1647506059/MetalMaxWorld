const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { tankMapPose } = loadPresentation('presentation/shared/TankMapPose.ts');
const { FC_MAP_CELL_PIXELS, MAP_PIXEL_SCALE, MAP_TILE_SIZE, MAP_UNIT_SIZE, MAP_MOVEMENT_FRAME_RATE, mapUnitRect } = loadPresentation('presentation/shared/MapScale.ts');
const source = fs.readFileSync(path.join(__dirname, '../assets/scripts/game/presentation/shared/TankTrackMotion.ts'), 'utf8');
const moduleValue = { exports: {} };
new Function('exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText)(moduleValue.exports);
const { tankTrackPatches } = moduleValue.exports;
test('FC map proportions keep actors and terrain at one cell with a shared anchor across scrolling',()=>{
    assert.equal(FC_MAP_CELL_PIXELS,16);assert.equal(MAP_PIXEL_SCALE,2);
    assert.equal(MAP_UNIT_SIZE/MAP_TILE_SIZE,1);
    const a=mapUnitRect(31,33,15,24),b=mapUnitRect(31,34,15,24);
    assert.deepEqual([a.w,a.h],[32,32]);assert.equal(b.y-a.y,MAP_TILE_SIZE);assert.equal(b.x,a.x);
    const scroll=mapUnitRect(31,33,16,25);
    assert.deepEqual([a.x-scroll.x,a.y-scroll.y],[MAP_TILE_SIZE,MAP_TILE_SIZE]);
    assert.equal(mapUnitRect(31,33,15,24,-2).y,a.y-2);
});
// The optional band compositor remains available for legacy authored maps.
const motion = {nativeSize:32,stepMs:60,bands:{
    down:[{x:4,y:4,w:2,h:16},{x:25,y:4,w:2,h:16}],
    up:[{x:4,y:4,w:2,h:16},{x:25,y:4,w:2,h:16}],
    left:[{x:4,y:4,w:16,h:2},{x:4,y:25,w:16,h:2}],
    right:[{x:4,y:4,w:16,h:2},{x:4,y:25,w:16,h:2}],
}};
const base = { x: 2, y: 2, w: 64, h: 64 };

test('tread motion preserves every armor pixel, uses integer atlas samples and closes the loop in every heading', () => {
    assert.ok(motion);
    for (const heading of ['down', 'left', 'right', 'up']) {
        assert.deepEqual(tankTrackPatches(base, motion, heading, 0), []);
        assert.deepEqual(tankTrackPatches(base, motion, heading, 16 * motion.stepMs), []);
        const bands = motion.bands[heading].map(r => ({ x: r.x * 2, y: r.y * 2, w: r.w * 2, h: r.h * 2 }));
        for (let phase = 1; phase < 16; phase++) {
            const patches = tankTrackPatches(base, motion, heading, phase * motion.stepMs);
            const coverage = new Uint8Array(64 * 64);
            for (const { source, target } of patches) {
                assert.ok(Object.values(source).every(Number.isInteger));
                assert.equal(source.w, target.w); assert.equal(source.h, target.h);
                assert.ok(source.x >= base.x && source.y >= base.y && source.x + source.w <= base.x + 64 && source.y + source.h <= base.y + 64);
                assert.ok(bands.some(b => target.x >= b.x && target.y >= b.y && target.x + target.w <= b.x + b.w && target.y + target.h <= b.y + b.h));
                for (let y = target.y; y < target.y + target.h; y++) for (let x = target.x; x < target.x + target.w; x++) coverage[y * 64 + x]++;
            }
            for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
                const tread = bands.some(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
                assert.equal(coverage[y * 64 + x], tread ? 1 : 0, `${heading}: no holes/overlaps, no armor writes at ${x},${y}`);
            }
        }
    }
});

test('opposite headings scroll in opposite directions and a frozen clock preserves the exact parked phase', () => {
    for (const heading of ['down', 'right', 'up', 'left']) {
        const first = tankTrackPatches(base, motion, heading, motion.stepMs);
        const second = tankTrackPatches(base, motion, heading, motion.stepMs);
        assert.deepEqual(first, second);
        const firstRunLength = heading === 'up' || heading === 'down' ? first[0].target.h : first[0].target.w;
        assert.equal(firstRunLength, heading === 'down' || heading === 'right' ? 2 : 30);
    }
    assert.deepEqual(tankTrackPatches(base, undefined, 'down', 1000), []);
});

const runtime = path.join(__dirname,'../assets/resources/gameplay/v1');
const originals = path.join(__dirname,'../../art/region01_design/animations/tank_fc_original');
const hd = path.join(__dirname,'../../art/region01_design/animations/tank_guitu_hd_v03');

test('the archived FC tank preserves its source movement frames and distinct tread phases',()=>{
    const data = JSON.parse(fs.readFileSync(path.join(originals,'tank-fc-layered.animations.json'),'utf8'));
    assert.equal(data.version,'tank.fc.original.1');assert.equal(data.meta.mapAnimationMode,'source-frames');
    assert.equal(data.meta.tool,'original FC pixel extraction');
    assert.equal(data.meta.trackMotion,undefined,'original source frames must not be altered by a synthetic track overlay');
    for(const heading of ['down','left','right','up']){
        const clip=data.animations[heading+'.drive'];assert.equal(clip.frames.length,2);
        const [a,b]=clip.frames.map(name=>data.frames[name]);
        assert.deepEqual([a.frame.w,a.frame.h,b.frame.w,b.frame.h],[64,64,64,64]);
        assert.notEqual(a.pixelSha256,b.pixelSha256,'source phases must actually animate the treads');
        assert.deepEqual(data.animations[heading+'.idle'].frames,[clip.frames[0]]);
        const secondPhase = clip.durationsMs[0] / MAP_MOVEMENT_FRAME_RATE;
        assert.equal(tankMapPose(data,heading,secondPhase,true).yOffset,-2);
        assert.equal(tankMapPose(data,heading,secondPhase,false).yOffset,0);
    }
});

test('the active Guitu HD map uses the approved four-direction atlas at its authored crop positions',()=>{
    const data = JSON.parse(fs.readFileSync(path.join(runtime,'tank-animations.json'),'utf8'));
    const atlas = fs.readFileSync(path.join(runtime,'tank-map-atlas.png'));
    assert.deepEqual(atlas,fs.readFileSync(path.join(hd,'runtime-map-atlas.png')));
    assert.equal(data.meta.mapAnimationMode,'source-frames');
    assert.equal(data.meta.trackMotion,undefined,'do not scroll arbitrary pixels of the authored HD treads');
    for (const [heading,[x,y]] of Object.entries({down:[2,2],left:[138,2],right:[2,70],up:[138,70]})) {
        const { frames } = data.animations[heading+'.drive'];
        assert.deepEqual(frames.map(name=>data.frames[name].frame),[
            {x,y,w:64,h:64}, {x:x+68,y,w:64,h:64},
        ]);
        assert.deepEqual(data.animations[heading+'.idle'].frames,[frames[0]]);
    }
});

test('Guitu HD switches tread frames without jumping in height and freezes the tread phase when parked',()=>{
    const data=JSON.parse(fs.readFileSync(path.join(runtime,'tank-animations.json'),'utf8'));
    assert.deepEqual(data,JSON.parse(fs.readFileSync(path.join(hd,'runtime-tank-animations.json'),'utf8')));
    const unchanged=JSON.stringify(data);
    for(const heading of ['down','left','right','up']){
        const names=data.animations[heading+'.drive'].frames;
        const sample = (ms, moving = true, strength) => tankMapPose(data,heading,ms,moving,strength);
        const poses = [0,100,199,200,300,399,400].map(ms => sample(ms));
        assert.deepEqual(poses.map(p=>p.frame),[0,0,0,1,1,1,0].map(phase => data.frames[names[phase]].frame));
        assert.equal(poses[0].yOffset,0);
        assert.ok(Math.abs(poses[1].yOffset + 1) < 1e-9);
        assert.equal(poses[3].yOffset,-2);
        assert.ok(Math.abs(poses[2].yOffset - poses[3].yOffset) < .001,heading);
        assert.ok(Math.abs(poses[5].yOffset - poses[6].yOffset) < .001,heading);
        assert.deepEqual(sample(200,false,.5),{frame:poses[3].frame,yOffset:-1});
        assert.deepEqual(sample(200,false),{frame:poses[3].frame,yOffset:0});
    }
    assert.equal(JSON.stringify(data),unchanged);
});
