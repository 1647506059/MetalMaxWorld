const assert=require('node:assert/strict');
const {execFileSync,spawnSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {test}=require('node:test');
const {generated}=require('../tools/clean-validation.cjs');

test('only generated validation outputs can enter the maintenance plan',()=>{
    for(const name of ['art','tools','fc-audio-reference','fc-music','fc-repair-observations','creator-isolated-my-editor','windows-before-alpha','assets','build','library','save.json']) {
        assert.equal(generated(name,false),undefined,name);
    }
    assert.equal(generated('windows-before-armor-20261029',true),'windows backups');
    assert.equal(generated('creator-isolated-AmoEw5',false),'isolated projects');
    assert.equal(generated('creator-homecoming-uTGHUR',false),'isolated projects');
    assert.equal(generated('creator-homecoming-working',false),undefined);
    assert.equal(generated('dust-voice-balance',false),'audio staging');
    assert.equal(generated('cursor-unpacked',false),'trial packages');
    assert.equal(generated('native-exe-smoke-kWwdeq',true),'test runs');
});

test('validation preview, stale inventory, junction targets and nested saves',t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mmw-maintenance-'));
    const join=(...parts)=>path.join(dir,...parts);
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const options={cwd:dir,encoding:'utf8',windowsHide:true};
    execFileSync('git',['init','-q'],options);
    const project=join('.validation','creator-isolated-000123');
    fs.mkdirSync(join('tools'));
    fs.copyFileSync(path.join(__dirname,'../tools/clean-validation.cjs'),join('tools','clean-validation.cjs'));
    fs.mkdirSync(project,{recursive:true});
    const manifest=path.join(project,'package.json');
    fs.writeFileSync(manifest,'{}');
    fs.mkdirSync(join('node_modules'));
    fs.writeFileSync(join('node_modules','keep.txt'),'not disposable');
    fs.symlinkSync(join('node_modules'),path.join(project,'node_modules'),'junction');
    const run=(...args)=>spawnSync(process.execPath,['tools/clean-validation.cjs',...args],options);
    const preview=()=>{
        const result=run();
        assert.equal(result.status,0,result.stderr);
        return result.stdout.match(/--apply ([0-9a-f]{64})/)[1];
    };
    fs.writeFileSync(join('.validation','latest.log'),'keep report');
    const keep=run('--keep-logs');
    assert.equal(keep.status,0,keep.stderr);
    assert.match(keep.stdout,/--keep-logs --apply/);
    assert.doesNotMatch(keep.stdout,/│ logs/);
    const original=preview();
    assert.ok(fs.existsSync(manifest));
    fs.writeFileSync(manifest,'{"changed":true}');
    assert.match(run('--apply',original).stderr,/Outputs changed/);
    fs.writeFileSync(path.join(project,'keep.sav'),'progress');
    assert.match(run().stderr,/Protected file/);
    fs.unlinkSync(path.join(project,'keep.sav'));
    const audio=join('.validation','dust-voice-balance');
    fs.mkdirSync(path.join(audio,'original'),{recursive:true});
    fs.writeFileSync(path.join(audio,'only-voice.wav'),'unpublished');
    assert.match(run().stderr,/Unrecognized audio staging/);
    fs.unlinkSync(path.join(audio,'only-voice.wav'));
    fs.rmdirSync(path.join(audio,'original'));
    fs.rmdirSync(audio);
    const result=run('--apply',preview());
    assert.equal(result.status,0,result.stderr);
    assert.ok(!fs.existsSync(project));
    assert.equal(fs.readFileSync(join('node_modules','keep.txt'),'utf8'),'not disposable');
    assert.match(run().stdout,/No disposable/);
});

test('a published Windows build no longer depends on its deleted staging project',t=>{
    const {repairPublishedAssets}=require('../tools/windows-local-debug.cjs');
    const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'mmw-published-')));
    t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
    const isolated=path.join(root,'.validation','creator-isolated-ABcd01');
    const data=path.join(root,'build/windows/data'), link=path.join(root,'build/windows/assets');
    fs.mkdirSync(data,{recursive:true});
    fs.writeFileSync(path.join(data,'main.js'),'published');
    fs.symlinkSync(path.join(isolated,'build/windows/data'),link,'junction');
    assert.equal(repairPublishedAssets(root,isolated),true);
    assert.equal(fs.readFileSync(path.join(link,'main.js'),'utf8'),'published');
    assert.equal(repairPublishedAssets(root,isolated),false);
    fs.unlinkSync(link);
    fs.mkdirSync(link);
    assert.equal(repairPublishedAssets(root,isolated),false);
    assert.ok(fs.lstatSync(link).isDirectory());
});
