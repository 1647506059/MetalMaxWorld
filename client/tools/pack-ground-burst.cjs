// Mechanical atlas packing only. Keep the traced 01/27 archive and the source sheet intact.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const assert = require('node:assert/strict');
const sha = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const art = path.resolve(__dirname, '../../art'), fc = path.join(art, 'fc_combat');
const scene = path.join(art, 'battle_r01_v01');
const spec = require('../../art/fc_combat/source/ground-burst.json');
const { chapterTableReader } = require('./read-chapter-table.cjs');
const { mainCannonEffectForSource } = require('./chapter-item-tables.cjs');

const shots = require('../../art/fc_combat/source/vehicle-shot-cuts.json');
const personal = require('../../art/fc_combat/source/personal-shot-cuts.json');

// Both project inputs are non-interlaced RGBA8. Decode only that format.
function unpack(png) {
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20), stride = w * 4;
    assert.deepEqual([...png.subarray(24, 29)], [8, 6, 0, 0, 0]);
    const blocks = [];
    for (let pos = 8; pos < png.length;) {
        const n = png.readUInt32BE(pos);
        if (png.toString('ascii', pos+4, pos+8) === 'IDAT') blocks.push(png.subarray(pos+8, pos+8+n));
        pos += 12 + n;
    }
    const encoded = zlib.inflateSync(Buffer.concat(blocks)), pixels = Buffer.alloc(h * stride);
    assert.equal(encoded.length, h * (stride+1));
    for (let y=0; y<h; ++y) {
        const filter = encoded[y*(stride+1)];
        assert.ok(filter <= 4);
        for (let x=0; x<stride; ++x) {
            const i = y*stride+x, a = x<4 ? 0 : pixels[i-4], b = y ? pixels[i-stride] : 0;
            const c = x>=4 && y ? pixels[i-stride-4] : 0;
            const da = Math.abs(b-c), db = Math.abs(a-c), dc = Math.abs(a+b-2*c);
            const pred = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b :
                filter === 3 ? (a+b)>>1 : da<=db && da<=dc ? a : db<=dc ? b : c;
            pixels[i] = encoded[i+y+1]+pred;
        }
    }
    return {w,h,pixels};
}

function pack(original, {w,h,pixels}) {
    const rows = Buffer.alloc(h*(4*w+1));
    for(let y=0; y<h; ++y) pixels.copy(rows, y*(4*w+1)+1, y*4*w, (y+1)*4*w);
    const data = zlib.deflateSync(rows, {level:9}), chunk = Buffer.alloc(data.length+12);
    chunk.writeUInt32BE(data.length); chunk.write('IDAT',4); data.copy(chunk,8);
    chunk.writeUInt32BE(zlib.crc32(chunk.subarray(4,-4)),chunk.length-4);
    const header=Buffer.from(original.subarray(0,33));
    header.writeUInt32BE(h,20);
    header.writeUInt32BE(zlib.crc32(header.subarray(12,29)),29);
    return Buffer.concat([header,chunk,original.subarray(-12)]);
}

// Separate strip below every 96px impact cell. Never place a shot in another clip's transparent margin.
function packShots(sheet,atlas,effects,dt) {
    assert.equal(shots.source,spec.source);
    assert.equal(personal.source,spec.source);
    const top=atlas.h;
    atlas.h+=48;
    atlas.pixels=Buffer.concat([atlas.pixels,Buffer.alloc(48*atlas.w*4)]);
    const cuts=effects.shots={};
    let left=1;
    for(const [name,[sx,sy,w,h,pixels]] of [...Object.entries(shots.cells),...Object.entries(personal.cells)]){
        assert.ok(!cuts[name],name);
        const rect=cuts[name]={x:left,y:top+1,w,h};
        assert.ok(left+w<atlas.w && rect.y+h<atlas.h);
        let count=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const rgba=sheet.pixels.readUInt32BE(((sy+y)*sheet.w+sx+x)*4);
            if(!rgba||rgba===0xff||rgba===0x0b0b0bff)continue;
            atlas.pixels.writeUInt32BE(rgba,((rect.y+y)*atlas.w+left+x)*4);
            count++;
        }
        assert.equal(count,pixels,name);
        left+=w+2;
    }
    const contacts=effects.contacts={};
    for(const [id,frames] of Object.entries(shots.contacts)){
        assert.equal(frames.reduce((n,[,ticks])=>n+ticks,0),32);
        contacts[id]=frames.map(([frame,ticks])=>{
            assert.ok(cuts[frame]);
            return {frame,durationMs:ticks*dt};
        });
    }
}

function build() {
    const readTable = chapterTableReader(path.resolve(__dirname,'../config/chapter01'));
    const guns = readTable('vehicle-equipment.tsv')
        .filter(row => row.slot === 'mainGun' && mainCannonEffectForSource(row.sourceId) === parseInt(spec.replay.selector,16))
        .sort((a,b) => Number(a.attack) - Number(b.attack));
    assert.deepEqual(spec.weapons, guns.map(gun => gun.id), 'Ground burst weapons differ from the FC table');
    const source = fs.readFileSync(path.join(fc,spec.source));
    assert.equal(sha(source),spec.sha256);
    const base = fs.readFileSync(path.join(fc,'effects/fc-effects-atlas.png'));
    const sheet = unpack(source), atlas = unpack(base);
    assert.deepEqual([atlas.w,atlas.h],[768,480]);
    const battle = JSON.parse(fs.readFileSync(path.join(scene,'battle-data.json'),'utf8'));
    const {frames,animations} = battle.effects;
    const sequence = animations[spec.clip] = [];
    const dt = 1000 / require('../../art/fc_combat/manifest.json').fps;
    // Retain all 33 cells from the 01/27 atlas. Continue the nine cuts on a new row.
    const first=Object.keys(frames).filter(name=>!name.startsWith(spec.clip+'-')).length;
    assert.equal(first,33);
    const columns=atlas.w/96;
    const height=Math.ceil((first+spec.frames.length)/columns)*96;
    atlas.pixels=Buffer.concat([atlas.pixels,Buffer.alloc((height-atlas.h)*atlas.w*4)]);
    atlas.h=height;
    let ticks = 0;
    for (const [i,cell] of spec.frames.entries()) {
        const [sx,sy,w,h] = cell.source;
        const name = spec.clip+'-0'+i;
        assert.equal(ticks,spec.replay.firstFrames[i]-spec.replay.firstFrames[0]);
        const rect = frames[name] = {x:(first+i)%columns*96,y:Math.floor((first+i)/columns)*96,w:96,h:96};
        const left = rect.x + spec.impact[0] - Math.floor(w/2) + (cell.offsetX || 0);
        const top = rect.y + spec.baseline - h - (cell.baselineOffset || 0);
        assert.ok(left>=rect.x && top>=rect.y && left+w<=rect.x+96 && top+h<=rect.y+96);
        let count = 0;
        for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
            const from = ((sy+y)*sheet.w+sx+x)*4, color = sheet.pixels.readUInt32BE(from);
            if (color === 0 || color === 0x000000ff || color === 0x0b0b0bff) continue;
            assert.ok(color===0xd84060ff || color===0xff7830ff || color===0xffd8a0ff);
            const to = ((top+y)*atlas.w+left+x)*4;
            assert.equal(atlas.pixels[to+3],0);
            atlas.pixels.writeUInt32BE(color,to);
            count++;
        }
        assert.equal(count,cell.pixels,name);
        sequence.push({frame:name,durationMs:dt*cell.ticks});
        ticks += cell.ticks;
    }
    assert.equal(ticks,spec.replay.clearFrame-spec.replay.firstFrames[0]);
    sequence.push({frame:'cannon-hit-27-20',durationMs:dt*spec.clearTicks}); // transparent cell
    assert.ok(Number.isFinite(dt));
    packShots(sheet,atlas,battle.effects,dt);
    battle.provenance.personalShots = 'fc_combat/source/personal-shot-cuts.json — user sheet pixels with project timing';
    battle.provenance.vehicleShots = 'fc_combat/source/vehicle-shot-cuts.json — sheet pixels with project timing';
    battle.provenance.groundBurst = 'fc_combat/source/ground-burst.json — ' + guns.map(gun => gun.name).join(' / ') +
        ', sheet pixels with 05 replay timing';
    return {battle, bytes:pack(base,atlas)};
}

if (require.main===module) {
    const {battle,bytes} = build(), files = {'battle-effects.png':bytes,
        'battle-data.json':Buffer.from(JSON.stringify(battle,null,2)+'\n')};
    const validation = JSON.parse(fs.readFileSync(path.join(scene,'validation.json'),'utf8'));
    validation.effectFrames = Object.keys(battle.effects.frames).length;
    validation.effectTimelines = Object.keys(battle.effects.animations).length;
    validation.vehicleShotFrames=Object.keys(shots.cells).length;
    validation.personalShotFrames=Object.keys(personal.cells).length;
    validation.vehicleContactTimelines=Object.keys(battle.effects.contacts).length;
    for(const [key,value] of Object.entries(files)) validation.files[key]=sha(value);
    files['validation.json']=Buffer.from(JSON.stringify(validation,null,2)+'\n');
    for(const [key,value] of Object.entries(files)) {
        const file=path.join(scene,key);
        if(process.argv.includes('--check')) assert.equal(sha(fs.readFileSync(file)),sha(value),key);
        else fs.writeFileSync(file,value);
    }
    console.log('Ground burst:',spec.frames.length,'sheet frames,',spec.frames.reduce((n,f)=>n+f.pixels,0),'source pixels,',spec.replay.clearFrame-spec.replay.firstFrames[0]+spec.clearTicks,'ticks');
}
module.exports={build,unpack};
