const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {build,unpack} = require('../tools/pack-ground-burst.cjs');
const sha = b => require('node:crypto').createHash('sha256').update(b).digest('hex');
const resources = path.join(__dirname,'../assets/resources/gameplay/v1');
const fc = path.join(__dirname,'../../art/fc_combat');
const range = path.join(__dirname,'../../art/vehicle_armament_v2/range');
const impacts = path.join(fc,'impacts');
const battle = require('../assets/resources/gameplay/v1/battle-data.json');
const spec = require('../../art/fc_combat/source/ground-burst.json');
const sourceAudio = require('../../art/fc_combat/source/cannon-audio-extraction.json');
const {mainCannonAnimationTable} = require('../../art/fc_combat/source/effect-catalog.json');
const items = Object.values(require('../.logic-build/content/definitions/ChapterItems').chapterItems);
const read = file => fs.readFileSync(path.join(resources,file));
const firstMainGunSource = parseInt(mainCannonAnimationTable.weaponIdRange[0],16);
const mainGunEffects = {
    1:{clip:'cannon-hit-01',impact:32,ticks:33,sound:'cannonImpact',driver:'1C',audio:'battle-cannon-impact-original.wav'},
    39:{clip:'cannon-hit-27',impact:32,ticks:33,sound:'cannonImpact',driver:'1C',audio:'battle-cannon-impact-original.wav'},
    5:{clip:spec.clip,impact:34,ticks:37,sound:'groundImpact',driver:'2D',audio:'../../'+spec.sound.file},
};
const expectedMainGuns = new Map(items.filter(item=>item.slot==='mainGun').map(({id,sourceId,attack})=>{
    // The folding gun is a project addition without an original source ID.
    const family=sourceId ? mainCannonAnimationTable.values[parseInt(sourceId,16)-firstMainGunSource] : 0;
    const effect=mainGunEffects[sourceId?family:39];
    assert.ok(effect,id);
    return [id,{family,attack,...effect}];
}));

test('cannon clips match the fire and hit captures, including the full original tail', () => {
    for(const [key,kind,id] of [['cannon','fire',0x1b],['cannonImpact','impact',0x1c]]) {
        const entry = sourceAudio.files.find(e=>e.kind===kind);
        assert.equal(entry.driverSoundId,id);
        const file = battle.sounds[key]+'.wav', audio = read(file);
        assert.equal(sha(audio),entry.sha256);
        assert.equal(sha(fs.readFileSync(path.join(fc,'audio',entry.file))),entry.sha256);
        assert.equal(JSON.parse(read(file+'.meta')).importer,'audio-clip');
        const size = audio.readUInt32LE(audio.indexOf('data')+4);
        assert.ok(Math.abs(size*1000/audio.readUInt32LE(28)-entry.durationMs)<.01);
    }
});

test('ground burst reproduces every colored pixel of the specified sheet cuts and leaves 01/27 unchanged', () => {
    const groundGuns=[...expectedMainGuns].filter(([,effect])=>effect.family===5)
        .sort(([,a],[,b])=>a.attack-b.attack).map(([id])=>id);
    assert.deepEqual(spec.weapons,groundGuns);
    const {battle:generated,bytes} = build();
    assert.equal(sha(bytes),sha(read('battle-effects.png')));
    assert.deepEqual(generated.effects,battle.effects);
    const original = unpack(fs.readFileSync(path.join(fc,'effects/fc-effects-atlas.png')));
    const result = unpack(bytes), sheet = unpack(fs.readFileSync(path.join(fc,spec.source)));
    const sequence = battle.effects.animations[spec.clip];
    assert.equal(sequence.length,10);
    assert.deepEqual(sequence.map(c=>Math.round(c.durationMs*60.0988138974405/1000)),[2,3,4,5,10,3,4,3,2,1]);
    assert.deepEqual(spec.frames.slice(5).map(f=>[f.offsetX-Math.floor(f.source[2]/2),-f.source[3]-(f.baselineOffset||0)]),
        [[-34,-58],[-29,-46],[-29,-34],[-19,-22]]);
    assert.equal(spec.replay.firstFrames[0]-spec.replay.launchFrame,34);
    assert.deepEqual([spec.replay.selector,spec.replay.contact,spec.replay.impactSound],['05','1F','2D']);
    assert.equal(spec.replay.launchSound,'1B');
    assert.equal(sha(read('../../'+spec.sound.file)),spec.sound.sha256);
    assert.equal(sha(fs.readFileSync(path.join(fc,'audio/sfx-19.mp3'))),spec.sound.sha256);
    assert.equal(JSON.parse(read('../../'+spec.sound.file+'.meta')).importer,'audio-clip');
    assert.equal(sha(result.pixels.subarray(0,384*768*4)),sha(original.pixels.subarray(0,384*768*4)));
    for (const [i,{source:[sx,sy,w,h],pixels,baselineOffset=0,offsetX=0}] of spec.frames.entries()) {
        const rect = battle.effects.frames[sequence[i].frame];
        let n=0;
        for(let y=0;y<96;y++) for(let x=0;x<96;x++){
            const u=x-48+Math.floor(w/2)-offsetX,v=y-64+h+baselineOffset;
            const rgba = u<0||u>=w||v<0||v>=h ? 0 : sheet.pixels.readUInt32BE(((sy+v)*sheet.w+sx+u)*4);
            const expected = rgba>>>24 > 11 ? rgba : 0;
            const at = ((rect.y+y)*result.w+rect.x+x)*4;
            assert.equal(result.pixels.readUInt32BE(at),expected);
            if(expected)n++;
        }
        assert.equal(n,pixels);
    }
    const clear=battle.effects.frames[sequence.at(-1).frame];
    for(let y=0;y<96;y++)for(let x=0;x<96;x++)
        assert.equal(result.pixels[((clear.y+y)*result.w+clear.x+x)*4+3],0);
    for(const [id,seq] of Object.entries(battle.effects.animations))
        assert.ok(Math.abs(seq.reduce((sum,f)=>sum+f.durationMs,0)-(id===spec.clip?37000:33000)/60.0988138974405)<1e-6);
});

test('offline impact comparison uses the source-table clips, durations and contact audio',()=>{
    const html=fs.readFileSync(path.join(impacts,'preview.html'),'utf8');
    const book=new Function(fs.readFileSync(path.join(impacts,'runtime.generated.js'),'utf8')+';return book')();
    assert.deepEqual(book.guns.map(g=>g.id).sort(),[...expectedMainGuns.keys()].sort());
    assert.deepEqual(book.effects,battle.effects);
    assert.equal(book.frameCount,37);
    for(const gun of book.guns){
        const expected=expectedMainGuns.get(gun.id);
        assert.deepEqual([gun.clip,gun.ticks,gun.soundId,gun.audio],
            [expected.clip,expected.ticks,expected.driver,expected.audio],gun.id);
        const audio=path.resolve(impacts,html.match(/const root='(.+?)'/)[1],gun.audio);
        assert.ok(fs.existsSync(audio),gun.id);
        const render=tick=>{
            const frame={sprites:[],over:[]};
            book.drawAtlasCannonImpact(frame,book.effects,{x:160,y:133},(tick+.01)*book.ms,gun.clip,false,3);
            return frame.sprites.map(s=>s.frame);
        };
        const sequence=book.effects.animations[expected.clip];
        assert.deepEqual(render(0),[book.effects.frames[sequence[0].frame]],gun.id);
        assert.deepEqual(render(gun.ticks-2),[book.effects.frames[sequence.at(-2).frame]],gun.id);
        assert.deepEqual(render(gun.ticks-1),[],gun.id);
    }
});

test('firing sprites and elemental hits retain each sheet pixel and have one clear tick',()=>{
    const cuts=require('../../art/fc_combat/source/vehicle-shot-cuts.json');
    const atlas=unpack(read('battle-effects.png')), source=unpack(fs.readFileSync(path.join(fc,cuts.source)));
    const hand=require('../../art/fc_combat/source/personal-shot-cuts.json');
    assert.equal(hand.source,cuts.source);
    const cells={...cuts.cells,...hand.cells};
    assert.equal(Object.keys(cells).length,47);
    assert.deepEqual(Object.keys(battle.effects.shots),Object.keys(cells));
    const meta=JSON.parse(read('battle-effects.png.meta'));
    const size=Object.values(meta.subMetas).find(s=>s.importer==='sprite-frame').userData;
    assert.deepEqual([size.width,size.height,size.rawWidth,size.rawHeight],[atlas.w,atlas.h,atlas.w,atlas.h]);
    for(const [id,[sx,sy,w,h,count]] of Object.entries(cells)){
        const r=battle.effects.shots[id];
        assert.deepEqual([r.w,r.h],[w,h]);
        assert.ok(r.y>=480 && r.y+h<=atlas.h && r.x>=0 && r.x+w<=atlas.w);
        let opaque=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const p=source.pixels.readUInt32BE(((sy+y)*source.w+sx+x)*4);
            const stored=atlas.pixels.readUInt32BE(((r.y+y)*atlas.w+r.x+x)*4);
            assert.equal(stored,p>>>24>11?p:0,id);
            if(stored)opaque++;
        }
        assert.equal(opaque,count);
    }
    for(const [id,seq] of Object.entries(cuts.contacts)){
        const timeline=battle.effects.contacts[id];
        assert.deepEqual(timeline.map(s=>s.frame),seq.map(s=>s[0]));
        assert.ok(Math.abs(timeline.reduce((sum,f)=>sum+f.durationMs,0)-32000/60.0988138974405)<1e-6);
    }
});

test('offline range covers every weapon and vehicle, with distinct timed weapon sounds per salvo',()=>{
    const html=fs.readFileSync(path.join(range,'preview.html'),'utf8');
    new Function(html.split('<script>')[1].split('</script>')[0]);
    const d=new Function(fs.readFileSync(path.join(range,'range.generated.js'),'utf8')+';return rangeData')();
    const weapons=items.filter(i=>['mainGun','secondaryGun','special'].includes(i.slot));
    assert.deepEqual(d.guns.map(g=>g.id).sort(),weapons.map(i=>i.id).sort());
    assert.equal(d.models.length,9);
    assert.deepEqual(d.effects,battle.effects);
    assert.deepEqual(d.ground,spec);
    assert.deepEqual(d.guns.filter(g=>g.clip===spec.clip).map(g=>g.id),spec.weapons);
    for(const file of [...d.textures.map(t=>t+'.png'),...Object.values(d.sounds)])
        assert.ok(fs.existsSync(path.resolve(range,html.match(/const root='(.+?)'/)[1],file)),file);
    for(const gun of d.guns){
        const secondary=gun.weapon==='secondary';
        const launch=secondary?100:gun.weapon==='main'?0:120;
        const main=expectedMainGuns.get(gun.id);
        if(main){
            assert.equal(gun.family,main.family,gun.id);
            assert.equal(gun.clip,main.clip,gun.id);
            assert.ok(Math.abs(gun.duration-gun.impact-main.ticks*d.dt)<.005,gun.id);
            assert.deepEqual(gun.cues.map(([,key])=>key),['cannon',main.sound],gun.id);
            if(main.family===5){
                assert.match(gun.note,/地爆\s*05/,gun.id);
                assert.match(gun.note,/2D/,gun.id);
                assert.match(gun.note,/四倍/,gun.id);
            }
        }
        const codes=['0F','04','03','0F','3E','16','03','1B','04','05','0C','0D','04','0C','1B','0E',
            '02','02','02','02','02','02','02','07','07','02','0C','02','02','04','0C','02'];
        const source=weapons.find(w=>w.id===gun.id).sourceId;
        const code=gun.id==='item.bridge.riveter'?'02':codes[parseInt(source,16)-0x55];
        assert.equal(gun.code,code,gun.name);
        const voice={
            '02':['1D','1E'], '03':['1F','1C',44], '04':['25','25',44], '05':['1B','2D',34],
            '07':['21','22',32], '0C':['31',null,36], '0D':['5D','1C',35], '0E':['1F','2D',47],
            '0F':['20','1C',41], '16':['1B','25',44], '1B':['2E','2F',42], '3E':['21','2D',41],
        }[code] || ['1B',main.driver,main.impact];
        const expected=[[launch,voice[0]]];
        if(code==='02'){
            const extra=gun.id==='item.fc.67'?[131,162,193,224]:
                ['item.dune.twin_gun','item.fc.69','item.fc.70','item.fc.74'].includes(gun.id)?[187]:[155,210];
            for(const at of extra)expected.push([at,'1D']);
        }
        if(code==='0C')for(const tick of [2,4,6,8])expected.push([launch+tick*d.dt,'31']);
        if(code==='0F')expected.push([launch+6*d.dt,'1F']);
        if(voice[2])assert.ok(Math.abs(gun.impact-launch-voice[2]*d.dt)<.005,gun.name);
        if(voice[1])expected.push([gun.impact,voice[1]]);
        if(code==='07')for(const tick of [12,24])expected.push([gun.impact+tick*d.dt,'22']);
        assert.equal(gun.cues.length,expected.length,gun.name);
        for(const [i,[at,key]] of gun.cues.entries()){
            assert.equal(d.drivers[key],expected[i][1],gun.name);
            assert.ok(Math.abs(expected[i][0]-at)<.005,gun.name);
            assert.ok(gun.timeline.some(([ms])=>Math.abs(ms-at)<.005));
        }
        assert.equal(gun.contacts.length,({single:1,group:2,all:3})[gun.scope]);
        assert.ok(Math.abs(gun.contacts[0]-gun.impact)<.01);
        for(const [i,at] of gun.contacts.entries()){
            assert.ok(gun.timeline.some(([ms])=>Math.abs(ms-at)<.01));
            if(i)assert.ok(at>gun.contacts[i-1]);
        }
        let last=-1, hasPeak=false;
        const drawn=new Map(Object.entries(battle.effects.shots).map(([key,r])=>[r.x+','+r.y,key]));
        const art=new Set();
        for(const [ms,key] of gun.timeline){
            assert.ok(ms>last && ms<gun.duration);last=ms;
            const row=d.bank[key];
            assert.equal(row.length,9);
            for(const draw of row){
                const [under,sprites,over,shake]=d.bank[draw];
                assert.ok(d.bank[under]&&d.bank[over]);
                if(shake)assert.equal(gun.clip,spec.clip);
                for(const index of d.bank[sprites]){
                    const [texture,x,y]=d.bank[index];
                    assert.ok(d.textures.includes(texture));
                    if(texture==='battle-effects'&&x===480&&y===384)hasPeak=true;
                    if(texture==='battle-effects'&&y>=576){
                        const name=drawn.get(x+','+y);
                        assert.ok(name,gun.name);
                        if(ms+.01<gun.impact)assert.ok(!name.startsWith('fire')&&!name.startsWith('arc'));
                        art.add(name);
                    }
                }
            }
        }
        assert.equal(hasPeak,gun.clip===spec.clip,gun.name);
        if(gun.weapon==='main')assert.deepEqual([...art].sort(),['muzzle','shell','spark'],gun.name);
        if(gun.clip==='fire')for(const k of ['flameA','flameB','fire1','fire2','fire3','fire4','fire5','fire6'])assert.ok(art.has(k),gun.name);
        if(gun.clip==='arc')assert.deepEqual([...art].sort(),['arcA','arcB'],gun.name);
        if(gun.id==='item.missile')assert.deepEqual([...art].sort(),['rocketA','rocketB']);
        if(gun.id==='item.r01.20mm')assert.deepEqual([...art].sort(),['spark','tracer']);
    }
});

test('the on-foot range displays every personal weapon with its eligible shooter, shots and contact times',()=>{
    const d=new Function(fs.readFileSync(path.join(range,'range.generated.js'),'utf8')+';return rangeData')();
    const items=Object.values(require('../.logic-build/content/definitions/ChapterItems').chapterItems).filter(i=>i.slot==='weapon');
    assert.equal(items.length,31);
    assert.deepEqual(d.personal.map(g=>g.id).sort(),items.map(i=>i.id).sort());
    const cuts=require('../../art/fc_combat/source/personal-shot-cuts.json').cells;
    const seen=new Set();
    for(const gun of d.personal){
        const item=items.find(i=>i.id===gun.id);
        assert.equal(gun.weapon,'personal');
        assert.equal(gun.name,item.name);
        assert.ok(item.roles.includes(gun.role));
        assert.equal(gun.contacts.length,({single:1,group:2,all:3})[item.target||'single']);
        assert.ok(gun.impact>100 && gun.contacts.at(-1)<gun.duration);
        const melee=['axe','blade'].includes(gun.clip);
        assert.ok(Math.abs(gun.cues[0][0]-(melee?gun.impact:100))<.01);
        assert.equal(gun.cues.filter(([ms])=>ms+.01>=gun.impact).length,1);
        for(const [ms,key] of gun.cues){
            assert.ok(d.sounds[key]&&d.drivers[key],key);
            assert.ok(gun.timeline.some(([t])=>Math.abs(t-ms)<.01),key);
        }
        for(const ms of gun.contacts)assert.ok(gun.timeline.some(([t])=>Math.abs(t-ms)<.01));
        for(const [,key] of gun.timeline){
            const passes=d.bank[key];assert.equal(passes.length,1);
            const sprites=d.bank[d.bank[passes[0]][1]].map(i=>d.bank[i]);
            assert.equal(sprites.filter(s=>s[0]==='companions').length,gun.role==='驾驶员'?0:1);
            assert.ok(!sprites.some(s=>s[0]==='tank-battle-atlas'));
            for(const [texture,x,y] of sprites){
                if(texture!=='battle-effects')continue;
                const entry=Object.entries(battle.effects.shots).find(([,r])=>r.x===x&&r.y===y);
                if(entry)seen.add(entry[0]);
            }
        }
    }
    assert.deepEqual(Object.keys(cuts).filter(k=>!seen.has(k)),[]);
    assert.deepEqual(d.personal.find(i=>i.name==='机枪').cues.slice(0,5).map(([at])=>at),[100,146,192,238,284]);
});

test('the synthetic flight pulse is bounded by 42 ticks and S-E contact uses the existing 20 clip',()=>{
    const wav=read('interface-guidance.wav');
    const rate=wav.readUInt32LE(24),samples=wav.readUInt32LE(40)/2;
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    assert.equal(rate,22050);
    assert.equal(samples,Math.round(42*rate/60.0988138974405));
    assert.equal(wav.readInt16LE(44),0);
    assert.equal(wav.readInt16LE(wav.length-2),0);
    const active=Array.from({length:samples},(_,i)=>Math.abs(wav.readInt16LE(44+2*i)));
    for(let i=0;i<42;i++)assert.ok(Math.max(...active.slice(Math.floor(samples*i/42),Math.floor(samples*(i+1)/42)))>1800);
    assert.ok(Math.max(...active)<9000);
    assert.equal(sha(read('../../fc_combat/audio/sfx-20.mp3')),sha(fs.readFileSync(path.join(fc,'audio/sfx-20.mp3'))));
});
