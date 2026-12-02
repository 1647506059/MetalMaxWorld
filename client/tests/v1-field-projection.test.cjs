const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { fieldTile, parkingCorners, projectField } = loadPresentation('presentation/shared/FieldProjection.ts');
const { mapCamera } = loadPresentation('presentation/shared/MapMovement.ts');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { maps, views } = require('../assets/resources/gameplay/v1/region01.json');

function scene(id) {
    const state = JSON.parse(JSON.stringify(new GameWorld(maps, 7).snapshot()));
    const hero = state.ecs.entities.find(e => e.components.driver).components;
    const tank = state.ecs.entities.find(e => e.components.vehicle).components.position;
    const map = maps[id], view = views[id];
    state.map.mapId = hero.position.mapId = id;
    const project = (x,y,cols,rows) => {
        Object.assign(hero.position,{x,y});
        const camera = mapCamera(hero.position,view,cols,rows);
        return {camera,...projectField(map,view,state,camera,hero.position,tank,cols*32,rows*32)};
    };
    return {map,view,state,hero,tank,project};
}
function overlap(a,b) {
    return a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y;
}

test('the unrevealed hangar and its overhanging pipes use the same void tiles as the outside walls', () => {
    const {map,view,state,project} = scene('r01_lab');
    const layer = view.layers.find(l => l.name === 'Structures');
    assert.ok(layer.data[10*view.width+23], 'the top of the pipe extends above the hangar wall');
    const bounds = map.concealedAreas[0];
    for (let y=bounds.y; y<bounds.y+bounds.height; y++) for (let x=bounds.x; x<bounds.x+bounds.width; x++) {
        for (const tileLayer of view.layers) {
            assert.equal(fieldTile(view,tileLayer,map,state.flags,x,y),tileLayer.name === 'Ground' ? tileLayer.data[0] : 0);
        }
    }
    assert.equal(project(23,16,32,18).tankVisible,false);
    state.flags.R01_FALL = true;
    assert.equal(fieldTile(view,layer,map,state.flags,23,10),layer.data[10*view.width+23]);
    assert.equal(project(23,16,32,18).tankVisible,true);
});

test('nearby laboratory captions are distinct on desktop and phone, and never overlap the walking hero', () => {
    const {map,view,project} = scene('r01_lab');
    for (const [cols,rows] of [[32,18],[30,18],[16,11]]) {
        const captions = (x,y) => project(x,y,cols,rows).objects.filter(o=>o.label).map(o=>map.objects[o.index].label);
        assert.deepEqual(captions(4,7),['样本终端','父亲的工具包']);
        assert.ok(captions(27,4).includes('破裂电缆'));
        assert.ok(captions(27,4).includes('旧升降台'));
        for (let y=0; y<view.height; y++) for (let x=0; x<view.width; x++) {
            if (!map.walk[y*view.width+x]) continue;
            const {objects,camera} = project(x,y,cols,rows);
            const occupied = [{x:(x-camera.x)*32,y:(y-camera.y)*32,width:32,height:32}];
            for (const {label} of objects) if (label) {
                assert.ok(label.x >= 0 && label.x+label.width <= cols*32 && label.y >= 0 && label.y+label.height <= rows*32);
                assert.ok(!occupied.some(box=>overlap(box,label)), `caption collides at ${x},${y} in ${cols}x${rows}`);
                occupied.push(label);
            }
        }
    }
});

test('parking corners match the four sides of the two-cell tank only while boarding is available', () => {
    const {hero,tank,state,project} = scene('r01_lab');
    state.flags.R01_FALL = true;
    assert.equal(project(tank.x+2,tank.y+1,16,11).parking,undefined);
    state.flags.R01_FIRST_TANK = true;
    for (const [dx,dy] of [[-1,0],[0,-1],[2,1],[1,2]]) {
        const {parking} = project(tank.x+dx,tank.y+dy,16,11);
        assert.equal(parking.width,64); assert.equal(parking.height,64);
        for (const r of parkingCorners(parking)) {
            assert.ok(r.x >= parking.x && r.x+r.width <= parking.x+64 && r.y >= parking.y && r.y+r.height <= parking.y+64);
        }
    }
    assert.equal(project(tank.x+2,tank.y+2,16,11).parking,undefined);
    hero.driver.mode = 'drive';
    assert.equal(project(tank.x,tank.y,16,11).parking,undefined);
});
