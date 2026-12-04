const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { build } = require('../tools/export-v1-content.cjs');
const { projectFieldCollision } = loadPresentation('presentation/shared/FieldCollisionDebug.ts');
const { MAP_TILE_SIZE: TILE } = loadPresentation('presentation/shared/MapScale.ts');
const { maps, views } = build();

const cellAt = (cells,x,y) => cells.find(cell=>cell.tileX===x && cell.tileY===y);

test('laboratory walls and their foreground agree with the walking and driving grid', () => {
    const map = maps.r01_lab;
    const layers = Object.fromEntries(views.r01_lab.layers.map(layer=>[layer.name,layer.data]));
    const index = (x,y) => y*map.width+x;
    const cells = projectFieldCollision(map,{R01_FALL:true,R01_BULKHEAD:true}, {x:0,y:0},map.width*TILE,map.height*TILE);
    for (const x of [10,11,12]) {
        assert.equal(cellAt(cells,x,6).kind,'walk','the observation corridor remains open');
        assert.equal(cellAt(cells,x,7).kind,'blocked','the corridor wall blocks the adjacent cell');
        assert.ok(layers.Occlusion[index(x,7)],'the wall and its backing cover sprite overhang');
    }
    assert.equal(cellAt(cells,35,18).kind,'both','the maintenance aisle remains usable');
    assert.ok(layers.Structures[index(36,18)],'the fixture is mounted in the adjacent wall');
    for (let i=0;i<map.walk.length;i++) if (map.walk[i]) {
        assert.equal(layers.Structures[i],0,`wall fixture in passable cell ${i}`);
        assert.equal(layers.Occlusion[i],0,`foreground covering passable cell ${i}`);
    }
});

test('factory floor and rails allow both travel modes up to the wall, with foot-only stairs', () => {
    const map = maps.r01_factory;
    const cells = projectFieldCollision(map,{R01_H07_BATTLE:true}, {x:0,y:0},map.width*TILE,map.height*TILE);
    assert.equal(cellAt(cells,23,15).kind,'both','traversable railway');
    assert.equal(cellAt(cells,23,18).kind,'both','the last floor row is passable beside the wall');
    assert.equal(cellAt(cells,23,19).kind,'blocked');
    for (const x of [20,27]) assert.equal(cellAt(cells,x,7).kind,'walk','vehicles cannot enter the repair room stairs');
});

test('gates block their own tiles and entrances impose their actual mode requirement', () => {
    const factory = maps.r01_factory;
    const closed = projectFieldCollision(factory,{}, {x:13,y:12},4*TILE,4*TILE);
    assert.equal(cellAt(closed,14,13).kind,'both','floor beside a closed story gate is passable');
    assert.equal(cellAt(closed,15,13).kind,'blocked');
    const clear = projectFieldCollision(factory,{R01_H07_BATTLE:true}, {x:13,y:12},4*TILE,4*TILE);
    assert.equal(cellAt(clear,14,13).kind,'both');
    assert.equal(cellAt(clear,15,13).kind,'both');

    const lab = maps.r01_lab, exit = lab.portals.find(p=>p.id==='portal.r01.lab_transfer');
    const window = {x:exit.x-1,y:exit.y-1};
    const locked = projectFieldCollision(lab,{R01_FALL:true},window,3*TILE,3*TILE);
    assert.equal(cellAt(locked,exit.x,exit.y).kind,'blocked');
    const unlocked = projectFieldCollision(lab,{R01_FALL:true,R01_FIRST_TANK:true},window,3*TILE,3*TILE);
    assert.equal(cellAt(unlocked,exit.x,exit.y).kind,'drive');
});

test('open floor beside the laboratory transit gate stays drivable up to actual walls', () => {
    const lab = maps.r01_lab;
    const cells = projectFieldCollision(lab,{R01_FALL:true,R01_FIRST_TANK:true},{x:31,y:11},7*TILE,9*TILE);
    for (const [x,y] of [[35,12],[35,13],[34,14],[35,14],[36,14],[32,17],[33,17],[34,17],[35,17]]) {
        assert.equal(cellAt(cells,x,y).kind,'both',`open transit floor ${x},${y}`);
    }
    for (const [x,y] of [[36,12],[37,14],[37,15],[37,16],[36,17]]) assert.equal(cellAt(cells,x,y).kind,'blocked');
    for (const y of [15,16]) for (const x of [35,36]) {
        assert.equal(cellAt(cells,x,y).kind,'drive',`vehicle-only transfer entrance ${x},${y}`);
    }
});

test('the overlay clips fractional view edges and does not disclose concealed areas', () => {
    const map = {...maps.r01_lab,width:3,height:2,originX:-4,originY:-2,vehicleFootprint:2,portals:[],gates:[],
        walk:Array(6).fill(1),drive:Array(6).fill(1),
        concealedAreas:[{x:-3,y:-2,width:1,height:2,requiresFlag:'seen'}]};
    const camera = {x:-3.5,y:-1.75};
    const hidden = projectFieldCollision(map,{},camera,68,40);
    assert.deepEqual(cellAt(hidden,-4,-2),{tileX:-4,tileY:-2,kind:'walk',x:0,y:0,width:16,height:24});
    assert.equal(cellAt(hidden,-3,-2),undefined);
    assert.equal(cellAt(hidden,-3,-1),undefined);
    assert.deepEqual(cellAt(hidden,-2,-1),{tileX:-2,tileY:-1,kind:'walk',x:48,y:24,width:20,height:16});

    const visible = projectFieldCollision(map,{seen:true},camera,68,40);
    assert.equal(cellAt(visible,-4,-2).kind,'both');
    assert.equal(cellAt(visible,-3,-2).kind,'both');
    assert.equal(cellAt(visible,-2,-2).kind,'walk','the whole vehicle still needs to fit inside the map');
});
