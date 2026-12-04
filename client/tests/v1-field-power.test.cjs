const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { build } = require('../tools/export-v1-content.cjs');
const { FactoryFieldPower } = loadPresentation('presentation/shared/FactoryFieldPower.ts');
const { factoryRampOffset, factoryLandingRise } = loadPresentation('presentation/shared/FactoryFieldArt.ts');
const { MAP_TILE_SIZE: TILE } = loadPresentation('presentation/shared/MapScale.ts');
const { maps } = build();

test('the repair bay stays hidden, then the breaker lights the room in stages and its terminal indicates readiness', () => {
    const lab = maps.r01_lab;
    const paint = new FactoryFieldPower();
    paint.observe(lab,{},0);

    const room = lab.concealedAreas.find(a=>a.requiresFlag==='R01_FALL');
    const shade = marks => marks.find(r=>r.x===room.x*TILE && r.y===room.y*TILE && r.width===room.width*TILE);
    const litFixtures = marks => marks.filter(r=>r.width===16 && r.height===4 && r.color==='#e5bf75');
    assert.equal(shade(paint.sample(20)),undefined);
    const reachedUpperFloor = { R01_TOOLBAG: true, R01_ALARM: true, R01_BULKHEAD: true, R01_FALL: true };
    paint.observe(lab,reachedUpperFloor,50);
    assert.equal(shade(paint.sample(60,false)),undefined);
    assert.equal(shade(paint.sample(60)).opacity,.54);
    assert.equal(litFixtures(paint.sample(60)).length,0);

    paint.observe(lab,{...reachedUpperFloor,R01_POWER:true},100);
    const warming = paint.sample(410);
    assert.equal(litFixtures(warming).length,2);
    assert.ok(shade(warming).opacity < .54);
    assert.equal(paint.sample(440),warming);

    const terminal = lab.objects.find(o=>o.id==='chapter.r01.tank_terminal');
    const terminalScreen = marks => marks.find(r=>r.x===terminal.x*TILE+10 && r.y===terminal.y*TILE+4);
    const lit = paint.sample(1120);
    assert.equal(shade(lit),undefined);
    assert.equal(litFixtures(lit).length,4);
    assert.notEqual(terminalScreen(lit).color,terminalScreen(paint.sample(1670)).color);

    paint.observe(lab,{...reachedUpperFloor,R01_POWER:true,R01_FIRST_TANK:true},1680);
    const ready = paint.sample(1690);
    assert.equal(terminalScreen(ready).color,'#b2d28e');
    assert.equal(paint.sample(2300),ready);
    const gate = lab.portals.find(p=>p.id==='portal.r01.lab_transfer');
    assert.ok(ready.some(r=>r.x>=gate.x*TILE && r.y>=gate.y*TILE && r.color==='#8ccfdb'));
});

test('the exposed laboratory cable sparks before acquiring the tools and stops when repair opens the isolation shutter', () => {
    const lab = maps.r01_lab, [gate] = lab.gates;
    assert.equal(lab.gates.length, 1);
    const cable = lab.objects.find(object => object.id === 'chapter.r01.hazard');
    const cableMarks = marks => marks.filter(mark => mark.x >= cable.x*TILE && mark.x < (cable.x+1)*TILE &&
        mark.y >= cable.y*TILE && mark.y < (cable.y+1)*TILE);
    const shutter = marks => marks.find(mark => mark.x>=gate.x*TILE && mark.x < (gate.x+gate.width)*TILE && mark.color==='#485052');
    const hasSpark = marks => cableMarks(marks).some(mark => mark.color === '#f4feff');
    const paint = new FactoryFieldPower();
    paint.observe(lab,{},0);
    assert.equal(hasSpark(paint.sample(20)),true);
    const closedHeight = shutter(paint.sample(20)).height;
    assert.equal(hasSpark(paint.sample(160)),false);
    paint.observe(lab,{R01_TOOLBAG:true},200);
    assert.equal(hasSpark(paint.sample(430)),true);
    paint.observe(lab,{R01_TOOLBAG:true,R01_ALARM:true},500);
    assert.equal(hasSpark(paint.sample(840)),true);
    paint.observe(lab,{R01_TOOLBAG:true,R01_ALARM:true,R01_BULKHEAD:true},1000);
    const midway = paint.sample(1180);
    assert.ok(shutter(midway).height < closedHeight);
    assert.equal(hasSpark(midway),false);
    assert.ok(cableMarks(midway).some(mark => mark.color === '#abd799'));
    assert.equal(shutter(paint.sample(1400)),undefined);
    assert.equal(hasSpark(paint.sample(1680)),false);
    const loaded = new FactoryFieldPower();
    loaded.observe(lab,{R01_TOOLBAG:true,R01_ALARM:true,R01_BULKHEAD:true},1700);
    assert.deepEqual(loaded.sample(1700),paint.sample(1700));
});

test('the factory shutter lifts at the authored exit and an already open save has no startup animation', () => {
    const factory = maps.r01_factory;
    const exit = factory.portals.find(p=>p.id==='portal.r01.surface');
    const openingEdge = (exit.x+2)*TILE-12, landingTop = exit.y*TILE-factoryLandingRise;
    const shutter = marks => marks.find(r=>r.x===openingEdge && r.y===landingTop && r.color==='#585858');
    const lamp = marks => marks.find(r=>r.x===openingEdge+4 && r.y===landingTop-2 && r.width===4);
    const paint = new FactoryFieldPower();
    paint.observe(factory,{},0);
    assert.equal(shutter(paint.sample(50)).height,2*TILE);
    assert.equal(lamp(paint.sample(50)).color,'#d88b62');
    paint.observe(factory,{R01_FACTORY_OPEN:true},100);
    assert.equal(shutter(paint.sample(500)).height,TILE);
    assert.equal(lamp(paint.sample(500)).color,'#e5bf75');
    const open = paint.sample(900);
    assert.equal(shutter(open),undefined);
    assert.equal(lamp(open).color,'#b2d28e');
    assert.ok(open.filter(r=>r.x>=exit.x*TILE).every(r=>r.y+r.height<=exit.y*TILE));
    assert.equal(paint.sample(1600),open);

    const restored = new FactoryFieldPower();
    restored.observe(factory,{R01_FACTORY_OPEN:true},1000);
    assert.deepEqual(restored.sample(1000),open);
    restored.observe(maps.r01_world,{},1050);
    assert.deepEqual(restored.sample(1050),[]);
});

test('the east ramp lifts actor art from the approach to the upper landing', () => {
    const factory = maps.r01_factory;
    const exit = factory.portals.find(p=>p.id==='portal.r01.surface');
    const at = dx => factoryRampOffset(factory, {x:exit.x+dx, y:exit.y});
    assert.equal(at(-3),0);
    assert.ok(at(-1)<0 && at(0)<at(-1));
    assert.equal(at(1),-22);
    assert.equal(at(2),at(1));
    assert.equal(factoryRampOffset(factory, {x:exit.x, y:exit.y+2}),0);
    assert.equal(factoryRampOffset(maps.r01_world, exit),0);
});
