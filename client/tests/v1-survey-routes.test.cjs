const assert = require('node:assert/strict');
const test = require('node:test');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { surveyPath } = loadPresentation('application/Navigation.ts');
const { movementBarrier, portalAt } = loadPresentation('content/definitions/MapDefinition.ts');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');

const point = (x,y) => ({x,y});
function grid(rows, options = {}) {
    const cells = rows.join('').split('');
    return {
        id: 'test', width: rows[0].length, height: rows.length,
        walk: cells.map(tile => Number(tile !== '#')),
        drive: cells.map(tile => Number(tile === '.')),
        portals: [], objects: [], ...options,
    };
}

function verifySteps(map, route, mode, flags) {
    for (let i = 1; i < route.length; i++) {
        const step = route[i], previous = route[i-1];
        assert.equal(Math.abs(step.x-previous.x) + Math.abs(step.y-previous.y),1);
        assert.equal(movementBarrier(map,step,mode,flags),undefined,JSON.stringify(step));
        if (i < route.length-1) assert.equal(portalAt(map,step),undefined,JSON.stringify(step));
    }
}

test('survey finds the shortest reachable goal on a negative-coordinate map and preserves caller data', () => {
    const map = grid(['..#..','..#..','.....'],{originX:-5,originY:-3});
    const from = Object.freeze(point(-4,-3)), far = Object.freeze(point(-2,-3)), near = Object.freeze(point(-5,-1));
    const goals = Object.freeze([far,near]), flags = Object.freeze({});
    const route = surveyPath(map,from,goals,'walk',flags);
    assert.equal(route.length,4);
    assert.deepEqual(route[0],from);
    assert.deepEqual(route.at(-1),near);
    verifySteps(map,route,'walk',flags);
    assert.equal(surveyPath(map,from,[far],'walk',flags).length,7);
    assert.deepEqual(surveyPath(map,from,[from,near],'walk',flags),[from]);
    assert.equal(surveyPath(map,point(0,-4),goals,'walk',flags),undefined);
    assert.equal(surveyPath(map,from,[point(-9,-3),point(-4.5,-3)],'walk',flags),undefined);
    assert.equal(surveyPath(map,from,[],'walk',flags),undefined);
});

test('the survey honours travel mode, resident occupancy, gates and concealed vehicle tiles', () => {
    const footpath = grid(['.w.']);
    assert.equal(surveyPath(footpath,point(0,0),[point(2,0)],'walk',{}).length,3);
    assert.equal(surveyPath(footpath,point(0,0),[point(2,0)],'drive',{}),undefined);
    const person = {id:'mechanic',recruitment:'mechanic',resident:point(1,0)};
    const staffed = grid(['...'],{objects:[person]});
    assert.equal(surveyPath(staffed,point(0,0),[point(2,0)],'walk',{}),undefined);
    assert.equal(surveyPath(staffed,point(0,0),[point(2,0)],'walk',{PARTY_MECHANIC:true}).length,3);
    const gate = {x:1,y:0,width:1,height:1,requiresFlag:'OPEN',text:'还未开放'};
    const gated = grid(['...'],{gates:[gate]});
    assert.equal(surveyPath(gated,point(0,0),[point(2,0)],'walk',{}),undefined);
    assert.equal(surveyPath(gated,point(0,0),[point(2,0)],'walk',{OPEN:true}).length,3);

    const area = {x:2,y:1,width:1,height:1,requiresFlag:'REVEALED'};
    const hidden = grid(['....','....'],{vehicleFootprint:2,concealedAreas:[area]});
    assert.equal(surveyPath(hidden,point(0,0),[point(2,1)],'walk',{}),undefined);
    assert.equal(surveyPath(hidden,point(0,0),[point(3,0)],'walk',{}).length,4);
    assert.equal(surveyPath(hidden,point(0,0),[point(2,0)],'drive',{}),undefined);
    assert.equal(surveyPath(hidden,point(0,0),[point(2,0)],'drive',{REVEALED:true}).length,3);
});

test('an unlocked portal trigger may be the final step and cannot be used as a shortcut', () => {
    const portal = {id:'door',x:3,y:0,trigger:{x:2,y:0,width:2,height:1},requiresMode:'walk',requiresFlag:'OPEN'};
    const map = grid(['.....'],{portals:[portal]});
    const start = point(0,0), end = point(4,0), goals = [point(3,0),point(2,0)];
    assert.equal(surveyPath(map,start,goals,'walk',{}),undefined);
    assert.equal(surveyPath(map,start,goals,'drive',{OPEN:true}),undefined);
    const route = surveyPath(map,start,goals,'walk',{OPEN:true});
    assert.deepEqual(route,[start,point(1,0),point(2,0)]);
    assert.equal(portalAt(map,route.at(-1)),portal);
    assert.equal(surveyPath(map,start,[end],'walk',{OPEN:true}),undefined);
    const detour = grid(['.....','.....'],{portals:[portal]});
    const around = surveyPath(detour,start,[end],'walk',{OPEN:true});
    assert.equal(around.length,7);
    verifySteps(detour,around,'walk',{OPEN:true});
});

test('the regional chart reaches the Pine town gate and the freight chart crosses the north bridge', () => {
    const world = maps.r01_world;
    const flags = {R01_HOME:true,R01_HUNTER_START:true,R01_FATHER_NEWS:true};
    const portal = world.portals.find(entry => entry.targetMapId === 'r01_pine');
    const {x,y,width} = portal.trigger;
    const goals = [point(portal.x,portal.y), ...Array.from({length:width},(_,i) => point(x+i,y))];
    const route = surveyPath(world,world.spawns.from_town,goals,'drive',flags);
    assert.equal(route.length,172);
    assert.equal(portalAt(world,route.at(-1)),portal);
    verifySteps(world,route,'drive',flags);

    const freight = maps.r06_freight, bridge = freight.objects.find(object => object.id === 'sign.r06.east_bridge');
    for (const mode of ['walk','drive']) {
        const local = surveyPath(freight,freight.spawns.from_world,[bridge],mode,flags);
        verifySteps(freight,local,mode,flags);
        assert.deepEqual(local.at(-1),point(bridge.x,bridge.y));
        assert.ok(local.some(p => p.x === 22 && p.y < 7),'north bridge');
        assert.ok(local.every(p => p.x !== 22 || p.y < 7),'the road across the broken bridge is closed');
    }
});
