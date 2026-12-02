const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { build } = require('../tools/export-v1-content.cjs');
const { projectFieldCollision } = loadPresentation('presentation/shared/FieldCollisionDebug.ts');
const { MAP_TILE_SIZE: TILE } = loadPresentation('presentation/shared/MapScale.ts');
const { maps } = build();

const cellAt = (cells,x,y) => cells.find(cell=>cell.tileX===x && cell.tileY===y);

test('factory cells show the full vehicle footprint and preserve foot-only stairs', () => {
    const map = maps.r01_factory;
    const cells = projectFieldCollision(map,{R01_H07_BATTLE:true}, {x:0,y:0},map.width*TILE,map.height*TILE);
    assert.equal(cellAt(cells,23,16).kind,'both','the widened cabinet approach fits the full tank');
    assert.equal(cellAt(cells,23,18).kind,'walk','the last floor row is too close to the south wall for the tank');
    assert.equal(cellAt(cells,23,19).kind,'blocked');
    for (const x of [20,27]) assert.equal(cellAt(cells,x,7).kind,'walk','vehicles cannot enter the repair room stairs');
});

test('held gates include the second vehicle column and entrances impose their actual mode requirement', () => {
    const factory = maps.r01_factory;
    const closed = projectFieldCollision(factory,{}, {x:13,y:12},4*TILE,4*TILE);
    assert.equal(cellAt(closed,14,13).kind,'walk','the second half of the tank would hit the locked story gate');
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

test('the overlay clips fractional view edges and does not disclose concealed areas', () => {
    const map = {...maps.r01_lab,width:3,height:2,originX:-4,originY:-2,portals:[],gates:[],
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
