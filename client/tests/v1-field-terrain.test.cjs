const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { FieldTerrain } = loadPresentation('presentation/shared/FieldTerrain.ts');
const { GameWorld } = loadPresentation('simulation/GameWorld.ts');
const { passable } = loadPresentation('content/definitions/MapDefinition.ts');
const { maps } = require('../assets/resources/gameplay/v1/region01.json');
const opened = {R01_TOOLBAG:true,R01_ALARM:true,R01_BULKHEAD:true,R01_FALL:true,R01_POWER:true,R01_FIRST_TANK:true,R01_H07_BATTLE:true,R01_FACTORY_OPEN:true};

function at(id,x,y,mode,flags=opened) {
    const data = JSON.parse(JSON.stringify(new GameWorld(maps).snapshot()));
    const hero = data.ecs.entities.find(e=>e.components.driver).components;
    Object.assign(data.flags,flags); data.map.mapId=id;
    hero.driver.mode=mode; Object.assign(hero.position,{mapId:id,x,y});
    if (mode === 'drive') Object.assign(data.ecs.entities.find(e=>e.components.vehicle).components.position, hero.position);
    return GameWorld.restore(maps,data);
}
function move(world,direction) {
    return world.dispatch(world.snapshot().commandSequence+1,{type:'Move',direction});
}
const pixelIn = (r,cell) => r.x>=cell.x*32 && r.y>=cell.y*32 && r.x<(cell.x+cell.width)*32 && r.y<(cell.y+cell.height)*32;

test('the factory fight barrier clears on the same flag as movement', () => {
    const locations = [['r01_factory','R01_H07_BATTLE',16,13,'west','drive']];
    for (const [id,flag,x,y,facing,mode] of locations) {
        const map=maps[id], gate=map.gates.find(g=>g.requiresFlag===flag), ink=new FieldTerrain();
        const locked=move(at(id,x,y,mode,{...opened,[flag]:false}),facing);
        assert.ok(locked.events.some(e=>e.type==='Blocked'),flag);
        ink.observe(map,locked.snapshot,locked.events,0);
        const closedMarks = ink.sample(10).filter(r=>pixelIn(r,gate));
        assert.ok(!ink.sample(10).some(r=>r.color==='#ff9c68'),flag);
        const unlocked=move(at(id,x,y,mode),facing);
        assert.ok(unlocked.events.some(e=>e.type==='Moved'),flag);
        ink.observe(map,unlocked.snapshot,unlocked.events,100);
        const openMarks = ink.sample(110).filter(r=>pixelIn(r,gate));
        assert.ok(openMarks.every(r=>closedMarks.includes(r)),flag);
        assert.ok(closedMarks.length>openMarks.length,flag);
    }
});

test('the laboratory isolation gate blocks both corridor tiles until the cable is repaired', () => {
    const map=maps.r01_lab;
    assert.equal(map.gates.length, 1);
    const [gate]=map.gates;
    assert.equal(gate.requiresFlag,'R01_BULKHEAD');
    assert.equal(gate.height,2);
    for (const y of [gate.y,gate.y+1]) {
        assert.ok(move(at(map.id,gate.x-1,y,'walk',{...opened,R01_BULKHEAD:false}),'east').events.some(event=>event.type==='Blocked'));
        assert.ok(move(at(map.id,gate.x-1,y,'walk'),'east').events.some(event=>event.type==='Moved'));
    }
});

test('the floor beside the laboratory breaker accepts the tank and only the actual obstacle is highlighted', () => {
    const map=maps.r01_lab, world=at(map.id,23,13,'drive'), ink=new FieldTerrain();
    const approach=move(world,'north'); assert.ok(approach.events.some(e=>e.type==='Moved'));
    const {position}=approach.snapshot.ecs.entities.find(e=>e.components.driver).components;
    assert.deepEqual([position.x,position.y],[23,12]);
    const hit=move(world,'east'); assert.ok(hit.events.some(e=>e.type==='Blocked'));
    ink.observe(map,hit.snapshot,hit.events,100);
    const marks=ink.sample(110);
    assert.ok(marks.filter(r=>r.color==='#ff9c68').length>0);
    assert.ok(marks.filter(r=>r.color==='#ff9c68').every(r=>pixelIn(r,{x:24,y:12,width:1,height:1})));
    assert.ok(!marks.some(r=>r.color==='#d5c59a'));
    assert.ok(!ink.sample(801).some(r=>r.color==='#ff9c68'));
    ink.observe(map,hit.snapshot,hit.events,900);
    const south=move(world,'south'); ink.observe(map,south.snapshot,south.events,920);
    assert.ok(!ink.sample(930).some(r=>r.color==='#ff9c68'));
    ink.observe(map,hit.snapshot,hit.events,1000); ink.observe(maps.r01_factory,hit.snapshot,[],1010);
    assert.ok(!ink.sample(1020).some(r=>r.color==='#ff9c68'));
});

test('walkers and tanks can cross rail lines and broken flooring in both factory maps', () => {
    for (const mode of ['walk','drive']) for (const [id,x,y,direction] of [
        ['r01_lab',26,18,'south'], ['r01_factory',23,14,'south'], ['r01_factory',9,14,'east'],
    ]) {
        const moved=move(at(id,x,y,mode),direction);
        assert.ok(moved.events.some(e=>e.type==='Moved'),`${id} ${x},${y} ${mode} ${direction}`);
    }
});

test('the tank can approach the factory cabinet and turn in its aisle before the south wall', () => {
    const map=maps.r01_factory, cabinet=map.objects.find(o=>o.id==='chapter.r01.cabinet');
    const world=at(map.id,cabinet.x,cabinet.y-2,'drive');
    const approach=move(world,'south');
    assert.ok(approach.events.some(e=>e.type==='Moved'));
    const position = result => result.snapshot.ecs.entities.find(e=>e.components.driver).components.position;
    assert.deepEqual([position(approach).x,position(approach).y],[cabinet.x,cabinet.y-1]);
    const visit=world.dispatch(world.snapshot().commandSequence+1,{type:'Interact',objectId:cabinet.id});
    assert.equal(visit.snapshot.flags.R01_CABINET,true);
    const turn=move(world,'east');
    assert.ok(turn.events.some(e=>e.type==='Moved'));
    assert.deepEqual([position(turn).x,position(turn).y],[cabinet.x+1,cabinet.y-1]);
    assert.ok(move(world,'south').events.some(e=>e.type==='Moved'));
    assert.ok(move(world,'south').events.some(e=>e.type==='Moved'));
    assert.ok(move(world,'south').events.some(e=>e.type==='Blocked'));
});

test('each interior walking room and all drivable tiles have a route to a chapter spawn', () => {
    function reachable(map,spawn,mode) {
        const queue=[spawn], visited=new Set([spawn.x+','+spawn.y]);
        for (let head=0;head<queue.length;head++) for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const p={x:queue[head].x+dx,y:queue[head].y+dy}, key=p.x+','+p.y;
            if (!visited.has(key) && passable(map,p,mode)) { visited.add(key); queue.push(p); }
        }
        return visited;
    }
    for (const map of [maps.r01_lab,maps.r01_factory]) {
        const lab=map.id==='r01_lab', start=lab ? map.spawns.landing : map.spawns.from_lab;
        const walked=reachable(map,start,'walk'), driven=reachable(map,lab ? map.spawns.tank : start,'drive');
        const upper=lab ? reachable(map,map.spawns.awakening,'walk') : new Set();
        if (lab) assert.ok(!upper.has(start.x+','+start.y),'the lift is the only connection to the hangar');
        for (let y=0;y<map.height;y++) for (let x=0;x<map.width;x++) {
            const key=x+','+y;
            assert.equal(walked.has(key)||upper.has(key),passable(map,{x,y},'walk'));
            assert.equal(driven.has(key),passable(map,{x,y},'drive'));
        }
        for (const p of map.portals) assert.ok(driven.has(p.x+','+p.y),p.id);
        if (!lab) for (const x of [20,27]) {
            assert.ok(walked.has(x+',7')); assert.ok(!driven.has(x+',7'),'repair room stairs are foot-only');
        }
    }
});
