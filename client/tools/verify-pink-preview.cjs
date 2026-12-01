/* Diagnose the running PinK preview's generated modules without changing editor state. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const origin = process.argv[2] || 'http://localhost:9527';
const packBase = new URL('/scripting/x/', origin);
async function get(url) {
    const response = await fetch(url, {signal: AbortSignal.timeout(10000)});
    assert.equal(response.status, 200, `Preview resource failed: ${url}`);
    return response.text();
}
function resolveIn(table, specifier) {
    if (table?.[specifier]) return table[specifier];
    const prefix = Object.keys(table || {}).filter(key => key.endsWith('/') && specifier.startsWith(key)).sort((a,b) => b.length-a.length)[0];
    return prefix ? table[prefix] + specifier.slice(prefix.length) : null;
}
(async () => {
    const pack = JSON.parse(await get(new URL('pack-import-map-url', packBase)));
    const global = JSON.parse(await get(new URL('/scripting/import-map-global', origin)));
    const record = JSON.parse(fs.readFileSync(path.join(root, 'temp/programming/packer-driver/targets/preview/assembly-record.json'), 'utf8'));
    const mainRecord = JSON.parse(fs.readFileSync(path.join(root, 'temp/programming/packer-driver/targets/preview/main-record.json'), 'utf8'));
    const facadeId = mainRecord.modules['cce:/internal/x/cc']?.chunkId;
    const modules = new Map();
    const ids = Object.keys(record.chunks);
    // Use small batches so the editor remains responsive during diagnostics.
    for(let i=0;i<ids.length;i+=6) {
        await Promise.all(ids.slice(i,i+6).map(async id => {
            const relative = `./chunks/${id.slice(0,2)}/${id}.js`;
            const source = await get(new URL(relative, packBase));
            let dependencies;
            vm.runInNewContext(source, {System:{register(deps){dependencies=deps;}}}, {timeout:1000});
            assert.ok(Array.isArray(dependencies), `Invalid System.register module: ${id}`);
            modules.set(relative, {source,dependencies});
        }));
    }
    let dependencyCount = 0;
    for (const [relative,module] of modules) {
        if (facadeId && relative.endsWith(`/${facadeId}.js`)) continue;
        for(const specifier of module.dependencies) {
            // The generated cc facade uses engine feature units and is intentionally
            // removed from the HTTP pack map; the engine supplies cc separately.
            if (specifier.startsWith('cce:/internal/x/cc-fu/')) continue;
            const scopes = Object.keys(pack.scopes || {}).filter(scope => relative.startsWith(scope)).sort((a,b)=>b.length-a.length);
            let target;
            for (const scope of scopes) { target = resolveIn(pack.scopes[scope],specifier); if(target) break; }
            target ||= resolveIn(pack.imports,specifier) || resolveIn(global.imports,specifier);
            if (!target && /^\.{1,2}\//.test(specifier)) target = new URL(specifier,new URL(relative,packBase)).href;
            assert.ok(target, `Unresolved import ${specifier} in ${relative}`);
            if (target.startsWith('./chunks/')) assert.ok(modules.has(target), `Missing dependency: ${target}`);
            dependencyCount++;
        }
    }
    const bootstrapSource = 'assets/scripts/game/presentation/cocos/GameBootstrap.ts';
    const bootstrapChunk = pack.imports[require('node:url').pathToFileURL(path.join(root,bootstrapSource)).href];
    // Windows drive/path case is preserved by the editor, so compare normalized URLs.
    const matched = bootstrapChunk || Object.entries(pack.imports).find(([name])=>name.toLowerCase().endsWith('/'+bootstrapSource.toLowerCase()))?.[1];
    assert.ok(matched && modules.get(matched)?.source.includes('R01GameBootstrap'), 'Preview is missing the game bootstrap');
    const scenes = ['assets/scene/main.scene','assets/resources/scenes/World_R01.scene','assets/resources/scenes/Town_RustRiver.scene'];
    for (const file of scenes) {
        const uuid = JSON.parse(fs.readFileSync(path.join(root,file+'.meta'),'utf8')).uuid;
        const imported = await get(new URL(`/scripting/asset-library/${uuid.slice(0,2)}/${uuid}.json`,origin));
        const types = JSON.parse(fs.readFileSync(path.join(root,file),'utf8')).map(value=>value?.__type__).filter(type=>/^[a-f0-9]{5}[A-Za-z0-9+/]{18}$/i.test(type || ''));
        for (const type of types) assert.ok(imported.includes(type), `Imported scene lost script ${type}: ${file}`);
    }
    const result = {passed:true, checkedAt:new Date().toISOString(), origin, chunks:modules.size, dependencies:dependencyCount,
        bootstrap:matched, importedScenes:scenes, editorExecutionVerified:false};
    fs.mkdirSync(path.join(root,'.validation/creator'),{recursive:true});
    fs.writeFileSync(path.join(root,'.validation/creator/pink-preview-cache.json'),JSON.stringify(result,null,2)+'\n');
    console.log(`PinK preview cache passed: ${modules.size} HTTP modules, ${dependencyCount} resolved imports, game bootstrap and 3 imported scene bindings present. Editor execution still requires reloading the open preview.`);
})().catch(error=>{console.error(error.message);process.exitCode=1;});
