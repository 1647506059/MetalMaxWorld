const test=require('node:test');
const assert=require('node:assert/strict');
const {loadPresentation}=require('./helpers/presentation-loader.cjs');
const {OpeningSequence}=loadPresentation('presentation/shared/OpeningSequence.ts');
test('opening allows a skip in each of the nine illustrated scenes',()=>{
    [0,6.5,15,25.8,31.7,41,45.2,54.9,59.6].forEach((at,shot)=>{
        const sequence=new OpeningSequence();
        sequence.advance(at);
        const frame=sequence.frame;
        assert.equal(frame.shot,shot);
        assert.ok(frame.caption && !frame.caption.includes('film.'));
        sequence.press(false);sequence.advance(120);
        sequence.press(false);
        assert.deepEqual(sequence.frame,frame);
        sequence.press(true); sequence.press(true);
        assert.ok(sequence.finished);
    });
});
test('opening tells the twenty-year history before the disappearances, even without audio',()=>{
    const s=new OpeningSequence();
    s.pause(true);s.advance(64);s.press(true);
    s.pause(false);assert.equal(s.frame.skip,false);
    let last=0;
    for(const [at,caption] of [[0,/大破坏/],[7,/二十年前/],[15,/停火/],[22,/水源/],[26,/镇子/],[32,/悬赏/],[36,/赏金猎人/],
        [41,/第四年/],[46,/第十二年/],[50,/药车/],[55,/失踪/],[60,/工钱簿/]]){
        s.advance(at-last);last=at;
        assert.match(s.frame.caption,caption);
        assert.equal(s.finished,false);
    }
    s.advance(4);assert.ok(s.finished);
    const realtime=new OpeningSequence();
    for(let frame=0;frame<64*60;frame++) realtime.advance(1/60);
    assert.ok(realtime.finished);
});

test('opening follows the voice across dropped frames without rewinding or advancing while paused',()=>{
    const s=new OpeningSequence();
    s.advance(.016,6.49);
    s.advance(.08,6.49);
    assert.equal(s.frame.shot,0);
    s.advance(.016,6.5);
    assert.equal(s.frame.shot,1);
    s.pause(true);s.advance(20,29);s.pause(false);
    s.press(false);s.advance(20,30);s.press(false);
    assert.equal(s.frame.t,0);
    s.advance(.016,21.6);
    assert.match(s.frame.caption,/水源/);
    s.advance(.016,6);
    assert.match(s.frame.caption,/水源/);
    s.advance(.016,59.6);
    assert.match(s.frame.caption,/工钱簿/);
    s.advance(.016,64);
    assert.ok(s.finished);
});

test('missing, invalid and stalled audio clocks still let the opening finish',()=>{
    for(const position of [undefined,0,-1,NaN,Infinity,65000,12]){
        const s=new OpeningSequence();
        s.advance(.016,12);
        for(let i=0;i<10;i++) s.advance(.1,position);
        assert.equal(s.frame.shot,1);
        assert.ok(s.frame.t>6);
        for(let i=0;i<520;i++) s.advance(.1,position);
        assert.ok(s.finished);
    }
});

test('the exported subtitle file follows the same twelve narration cues as the game',()=>{
    const fs=require('node:fs'),path=require('node:path');
    const subs=fs.readFileSync(path.join(__dirname,'../../art/intro_wasteland/years-of-dust-zh.srt'),'utf8');
    const sequence=new OpeningSequence();
    const cues=subs.trim().split(/\r?\n\r?\n/);
    const seconds=time=>time.replace(',','.').split(':').reduce((total,v)=>total*60+Number(v),0);
    let last=0, elapsed=0;
    assert.equal(cues.length,12);
    for (const cue of cues) {
        const [,times,caption]=cue.split(/\r?\n/);
        const [start,end]=times.split(' --> ').map(seconds);
        assert.equal(start,last);
        const midpoint=(start+end)/2;
        sequence.advance(midpoint-elapsed);
        elapsed=midpoint;
        last=end;
        assert.equal(sequence.frame.caption,caption);
        assert.ok(Math.abs(sequence.frame.duration-(end-start))<1e-6);
    }
    sequence.advance(last-elapsed);
    assert.ok(sequence.finished);
});

test('opening media contains nine widescreen plates and matching Ogg tracks with unique Creator IDs',()=>{
    const fs=require('node:fs'),path=require('node:path');
    const dir=path.join(__dirname,'../assets/resources/gameplay/v1');
    const seen=new Set();
    const media=(file,importer)=>{
        const meta=JSON.parse(fs.readFileSync(path.join(dir,file+'.meta'),'utf8'));
        assert.equal(meta.importer,importer);
        assert.ok(meta.uuid && !seen.has(meta.uuid),file);
        seen.add(meta.uuid);
        return fs.readFileSync(path.join(dir,file));
    };
    for(let j=1;j<=9;j++){
        const png=media('opening-'+j+'.png','image');
        assert.ok(Math.abs(png.readUInt32BE(16)/png.readUInt32BE(20)-16/9)<.01);
    }
    for(const [clip,duration] of [['music-opening',64],['voice-opening',64]]){
        const bytes=media(clip+'.ogg','audio-clip');
        const rate=bytes.readUInt32LE(bytes.indexOf(Buffer.from('vorbis'))+11);
        const page=bytes.lastIndexOf('OggS');
        assert.ok(page>0);
        assert.equal(Number(bytes.readBigUInt64LE(page+6))/rate,duration);
    }
});
