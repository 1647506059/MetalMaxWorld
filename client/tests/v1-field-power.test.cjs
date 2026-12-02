const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { build } = require('../tools/export-v1-content.cjs');
const { FactoryFieldPower } = loadPresentation('presentation/shared/FactoryFieldPower.ts');
const { factoryRampOffset } = loadPresentation('presentation/shared/FactoryFieldArt.ts');
const { MAP_TILE_SIZE: TILE } = loadPresentation('presentation/shared/MapScale.ts');
const { maps } = build();

test('the repair bay stays hidden, then the breaker lights the room in stages and its terminal indicates readiness', () => {
    const lab = maps.r01_lab;
    const paint = new FactoryFieldPower();
    paint.observe(lab,{},0);
    assert.deepEqual(paint.sample(20),[]);

    const room = lab.concealedAreas.find(a=>a.requiresFlag==='R01_FALL');
    const shade = marks => marks.find(r=>r.x===room.x*TILE && r.y===room.y*TILE && r.width===room.width*TILE);
    const litFixtures = marks => marks.filter(r=>r.width===16 && r.height===4 && r.color==='#e5bf75');
    paint.observe(lab,{R01_FALL:true},50);
    assert.equal(shade(paint.sample(60)).opacity,.54);
    assert.equal(litFixtures(paint.sample(60)).length,0);

    paint.observe(lab,{R01_FALL:true,R01_POWER:true},100);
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

    paint.observe(lab,{R01_FALL:true,R01_POWER:true,R01_FIRST_TANK:true},1680);
    const ready = paint.sample(1690);
    assert.equal(terminalScreen(ready).color,'#b2d28e');
    assert.equal(paint.sample(2300),ready);
    const gate = lab.portals.find(p=>p.id==='portal.r01.lab_transfer');
    assert.ok(ready.some(r=>r.x>=gate.x*TILE && r.y>=gate.y*TILE && r.color==='#8ccfdb'));
});

test('the factory shutter lifts at the authored exit and an already open save has no startup animation', () => {
    const factory = maps.r01_factory;
    const exit = factory.portals.find(p=>p.id==='portal.r01.surface');
    const shutter = marks => marks.find(r=>r.x===exit.x*TILE+6 && r.y===exit.y*TILE-44 && r.color==='#555346');
    const lamp = marks => marks.find(r=>r.x===exit.x*TILE+10 && r.y===exit.y*TILE-48 && r.width===4);
    const paint = new FactoryFieldPower();
    paint.observe(factory,{},0);
    assert.equal(shutter(paint.sample(50)).height,80);
    assert.equal(lamp(paint.sample(50)).color,'#d88b62');
    paint.observe(factory,{R01_FACTORY_OPEN:true},100);
    assert.equal(shutter(paint.sample(500)).height,40);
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
