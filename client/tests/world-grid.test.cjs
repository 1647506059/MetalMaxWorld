const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { address, windowKeys, WorldGrid, ChunkWindow } = require('../.logic-build/content/world/WorldGrid');
const root = path.resolve(__dirname, '../assets/maps/world_r01_streamed');
const read = key => JSON.parse(fs.readFileSync(path.join(root, `chunk_${key.replace(',', '_')}.json`), 'utf8'));

test('signed global coordinates round-trip at negative and positive chunk edges', () => {
    for (const x of [-65,-64,-33,-32,-1,0,31,32,63,64]) for (const y of [-33,-1,0,31,32]) {
        const a = address(x,y); assert.ok(a.localX >= 0 && a.localX < 32); assert.ok(a.localY >= 0 && a.localY < 32);
        assert.equal(a.chunkX * 32 + a.localX,x); assert.equal(a.chunkY * 32 + a.localY,y);
    }
    assert.deepEqual(address(-1,-1),{ key:'-1,-1', chunkX:-1,chunkY:-1,localX:31,localY:31 });
    assert.equal(new Set(windowKeys(31,31)).size,9);
    assert.throws(() => address(NaN,0));
});

test('2x2 occupancy requires all four neighboring chunks; unloaded cells never become empty ground', () => {
    const grid = new WorldGrid('world.wasteland');
    const make = (x,y) => ({ worldId:'world.wasteland',key:`${x},${y}`,chunkX:x,chunkY:y,originX:x*32,originY:y*32,size:32,tileSize:32,walk:Array(1024).fill(1),drive:Array(1024).fill(1),layers:[] });
    grid.install(make(0,0)); assert.equal(grid.canOccupy(31,31,'drive',2,2),'unloaded');
    for (const [x,y] of [[1,0],[0,1],[1,1]]) grid.install(make(x,y));
    assert.equal(grid.canOccupy(31,31,'drive',2,2),'passable');
    const blocked = make(1,1);blocked.drive[0]=0;grid.install(blocked);
    assert.equal(grid.canOccupy(31,31,'drive',2,2),'blocked');
    assert.throws(() => grid.install({...make(1,1),originX:0}));
});

test('late asynchronous loads cannot revive an abandoned neighborhood; reads are shared', async () => {
    const grid = new WorldGrid('world.wasteland'),resolvers=new Map(),reads=[];
    const loader = key => { reads.push(key); return new Promise(resolve => resolvers.set(key,resolve)); };
    const manager = new ChunkWindow(grid,loader);
    const old=manager.reconcile(['0,0','1,0']);const current=manager.reconcile(['1,0','2,0']);
    await Promise.resolve();
    assert.equal(reads.filter(k=>k==='1,0').length,1);
    resolvers.get('1,0')(read('1,0'));resolvers.get('2,0')(read('2,0'));await current;
    resolvers.get('0,0')(read('0,0'));assert.equal((await old).stale,true);
    assert.deepEqual(grid.keys().sort(),['1,0','2,0']);
});

test('failed replacements preserve the previously ready chunks', async () => {
    const grid=new WorldGrid('world.wasteland');grid.install(read('0,0'));
    const manager=new ChunkWindow(grid,async()=>{throw Error('offline');});
    assert.deepEqual((await manager.reconcile(['1,0'])).failures,['1,0']);
    assert.ok(grid.get('0,0'));
});

test('synchronous provider errors are reported as load failures', async () => {
    const grid=new WorldGrid('world.wasteland');
    const manager=new ChunkWindow(grid,()=>{throw Error('provider not ready');});
    assert.deepEqual((await manager.reconcile(['0,0'])).failures,['0,0']);
    assert.deepEqual(grid.keys(),[]);
});

test('actual home route crosses chunks without coordinate resets and has one townsperson owner', () => {
    const grid=new WorldGrid('world.wasteland'),manifest=JSON.parse(fs.readFileSync(path.join(root,'world-manifest.json'),'utf8'));
    let owners=0; for(const entry of manifest.chunks){const chunk=read(entry.key);grid.install(chunk);owners+=chunk.objects.filter(o=>o.id==='story.r01.townsperson').length;}
    assert.equal(owners,1);
    const report=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../art/world_r01_streamed/validation.json'),'utf8'));
    const crossed=new Set(); for(const [i,[x,y]] of report.homeRoute.entries()) {
        crossed.add(address(x,y).key);assert.equal(grid.canOccupy(x,y,'drive',2,2),'passable');
        if(i){const [px,py]=report.homeRoute[i-1];assert.equal(Math.abs(px-x)+Math.abs(py-y),1);}
    }
    assert.ok(crossed.size>1);const b=manifest.authoredBounds;assert.equal(grid.canOccupy(b.x+b.width,42,'drive',2,2),'unloaded');
});

test('authored small groves require leaving the vehicle; dense forests block both modes', () => {
    const manifest=JSON.parse(fs.readFileSync(path.join(root,'world-manifest.json'),'utf8'));
    const grid=new WorldGrid(manifest.worldId);for(const entry of manifest.chunks)grid.install(read(entry.key));
    assert.equal(manifest.forestTraversal.smallGroves.length,4);
    for(const grove of manifest.forestTraversal.smallGroves){
        assert.equal(grid.canOccupy(grove.parkingX,grove.parkingY,'drive',2,2),'passable');
        assert.equal(grid.canOccupy(grove.sampleX,grove.sampleY,'walk'),'passable');
        assert.equal(grid.canOccupy(grove.sampleX,grove.sampleY,'drive'),'blocked');
    }
    const denseIds=new Set(JSON.parse(fs.readFileSync(path.join(root,'overworld_fc.tsj'),'utf8')).tiles.filter(t=>/^(tree|pine)_/.test(t.type)).map(t=>2049+t.id));
    let checked=0;for(const entry of manifest.chunks){const c=grid.get(entry.key);const layer=c.layers.find(l=>l.name==='Structures');layer.data.forEach((gid,i)=>{if(denseIds.has(gid)){assert.equal(c.walk[i],0);assert.equal(c.drive[i],0);checked++;}});}
    assert.ok(checked>100);
});
