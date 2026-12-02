const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { passable, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { build } = require('../tools/export-v1-content.cjs');
const { maps, views } = build();
const towns = ['r01_town','r01_pine','r01_dune'].map(id => maps[id]);
const atlas = JSON.parse(readFileSync(path.resolve(__dirname,'../assets/maps/r01_fc/wasteland_r01.tsj'),'utf8'));
const tiles = atlas.tiles.map(tile => Object.fromEntries(tile.properties.map(p=>[p.name,p.value])));

function reachable(map,mode) {
    const start=map.spawns.south_gate, points=[start], seen=new Set([start.y*map.width+start.x]);
    for (const p of points) for (const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
        const q={x:p.x+dx,y:p.y+dy}, index=q.y*map.width+q.x;
        if (seen.has(index) || !passable(map,q,mode) || portalAt(map,q)) continue;
        seen.add(index); points.push(q);
    }
    return seen;
}
test('all town terrain cells match the atlas collisions; every entrance and marked garage is on the reachable street network',()=>{
    for (const map of towns) {
        const layers=views[map.id].layers, walk=reachable(map,'walk'), drive=reachable(map,'drive');
        for (let i=0;i<map.width*map.height;i++) {
            let terrain;
            for (const {data} of layers) if (tiles[data[i]-1]?.collision) terrain=tiles[data[i]-1];
            assert.equal(map.walk[i],Number(terrain.walk),map.id+' walk '+i);
            assert.equal(map.drive[i],Number(terrain.drive),map.id+' drive '+i);
            const point={x:i%map.width,y:Math.floor(i/map.width)};
            if (portalAt(map,point)) continue;
            assert.equal(walk.has(i),passable(map,point,'walk'),map.id+' disconnected pedestrian cell '+i);
            assert.equal(drive.has(i),passable(map,point,'drive'),map.id+' disconnected vehicle anchor '+i);
        }
        for (const door of map.objects) assert.ok(walk.has(door.y*map.width+door.x),map.id+' '+door.label);
        const parking=map.spawns.garage, decor=layers.find(l=>l.name==='Decor').data;
        for (const spawn of Object.values(map.spawns)) assert.ok(drive.has(spawn.y*map.width+spawn.x),map.id+' '+JSON.stringify(spawn));
        for (let dy=0;dy<2;dy++) for (let dx=0;dx<2;dx++) assert.equal(decor[(parking.y+dy)*map.width+parking.x+dx],64,map.id+' painted parking bay');
    }
});
test('each open lane exits town with the actual actor footprint and restores at the world-side return point',()=>{
    const {r01_lab,...legacyMaps}=maps;
    const seed=GameWorld.restore(maps,new GameWorld(legacyMaps).snapshot()).snapshot();
    const actor=s=>s.ecs.entities.find(e=>e.components.driver).components;
    const tank=s=>s.ecs.entities.find(e=>e.components.vehicle).components;
    const widths={'r01_town':5,'r01_pine':4,'r01_dune':4};
    for (const map of towns) for (const mode of ['walk','drive']) {
        const exit=map.portals[0], gate=exit.trigger, size=mode==='drive'?2:1;
        assert.equal(gate.width,widths[map.id]);
        assert.ok(!portalAt(map,{x:gate.x-1,y:exit.y}));
        for (let x=gate.x;x<gate.x+gate.width-size+1;x++) {
            const p={x,y:exit.y-1,mapId:map.id,facing:'south'}, save=JSON.parse(JSON.stringify(seed));
            actor(save).position=p; actor(save).driver.mode=mode; save.map.mapId=map.id;
            tank(save).position=mode==='drive' ? {...p} : {...map.spawns.garage,mapId:map.id};
            const w=GameWorld.restore(maps,save);
            const moved=w.dispatch(save.commandSequence+1,{type:'Move',direction:'south'});
            assert.ok(moved.ok && w.snapshot().pending,map.id+' '+mode+' lane '+x);
            const pending=w.snapshot().pending; assert.equal(pending.portalId,exit.id);
            assert.ok(w.dispatch(w.snapshot().commandSequence+1,{type:'CommitTransition',transitionId:pending.id}).ok);
            assert.equal(w.snapshot().map.mapId,'r01_world');
            assert.deepEqual(actor(w.snapshot()).position,{...maps.r01_world.spawns[exit.targetSpawnId],mapId:'r01_world'});
            assert.deepEqual(GameWorld.restore(maps,w.snapshot()).snapshot(),w.snapshot());
        }
        if (mode==='drive') assert.equal(passable(map,{x:gate.x+gate.width-1,y:exit.y},'drive'),false,'outer fence blocks half a tank');
    }
});
test('the Dune Town pool keeps its blocked footprint and every exposed water edge has a matching bank',()=>{
    const map=maps.r01_dune;
    const {Ground,Decor,Structures}=Object.fromEntries(views[map.id].layers.map(layer=>[layer.name,layer.data]));
    const water=(x,y)=>Ground[y*map.width+x]>=13 && Ground[y*map.width+x]<=16;
    let wet=0, rock=0;
    for (let y=15;y<=18;y++) for (let x=22;x<=26;x++) {
        const i=y*map.width+x;
        assert.equal(map.walk[i],0); assert.equal(map.drive[i],0);
        if (!water(x,y)) {
            assert.ok(Structures[i]>=49 && Structures[i]<=52,'dry blocked corners must visibly contain rock');
            rock++; continue;
        }
        wet++;
        const edge=(water(x,y-1)?0:1)+(water(x+1,y)?0:2)+(water(x,y+1)?0:4)+(water(x-1,y)?0:8);
        assert.equal(Decor[i],edge ? 68+edge : 0,'shore mask '+x+','+y);
    }
    assert.equal(wet,17); assert.equal(rock,3);
});
