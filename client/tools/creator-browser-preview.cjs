// Stage pending game scripts and map edits for a separate, refreshable Creator browser preview.
// The running editor owns temp/, library/ and the preview server. Only read those files.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { isDeepStrictEqual } = require('node:util');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const manifest = '.mmw-local-preview.json';
const scriptName = 'mmw-local-game.js';
const files = ['.gitignore', scriptName, 'index.ejs'];
const hash = source => createHash('sha256').update(source).digest('hex');
const read = file => fs.readFileSync(file,'utf8');
const inside = (dir, file) => file.startsWith(dir + path.sep);

// Only compare existing Creator JsonAssets. New paths and UUIDs require an editor import.
function pendingMaps(project) {
    const base = path.join(project,'assets/resources/gameplay/v1');
    const manifest = path.join(base,'world-chunks.json');
    if (!fs.existsSync(manifest)) return {};
    const names = new Set(['region01','world-chunks',...Object.values(JSON.parse(read(manifest)).chunks)]);
    const maps = {};
    for (const key of ['tank-animations','monsters-animations','battle-data']) {
        if (fs.existsSync(path.join(base,key+'.json'))) names.add(key);
    }
    for (const name of names) {
        if (!/^(region01|tank-animations|monsters-animations|battle-data|world-chunks|world-chunks\/chunk_-?\d+_-?\d+)$/.test(name))
            throw Error('Unexpected map resource: ' + name);
        const file = path.join(base,name+'.json');
        const uuid = JSON.parse(read(file+'.meta')).uuid;
        if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(uuid))
            throw Error('Invalid map UUID: ' + file);
        const cached = path.join(project,'library',uuid.slice(0,2),uuid+'.json');
        if (!fs.existsSync(cached)) throw Error('Import the new map in Creator first: ' + file);
        const current = JSON.parse(read(file));
        if (!isDeepStrictEqual(current,JSON.parse(read(cached)).json)) maps[name] = current;
    }
    return maps;
}

// Carry the known game clips while Creator is still importing them. The bundle
// only serves the opt-in localhost preview, and imported clips go back to the asset library.
function pendingAudio(project) {
    const base = path.join(project,'assets/resources/gameplay/v1');
    const effects = {};
    if (!fs.existsSync(base)) return effects;
    for (const name of fs.readdirSync(base)) {
        const wav = /^interface-[a-zA-Z0-9-]+\.wav$/.test(name);
        const ogg = /^(music-opening|voice-opening|interface-chest|music-fc-(title|town|home|field|drive|battle|encounter)|sound-fc-(cursor|confirm|text|door|item|shot|impact|enemy|victory))\.ogg$/.test(name);
        if (!wav && !ogg) continue;
        const file = path.join(base,name);
        const meta = JSON.parse(read(file+'.meta'));
        if (meta.importer!=='audio-clip' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(meta.uuid))
            throw Error('Invalid game audio metadata: '+name);
        const extension = path.extname(name);
        const cached = path.join(project,'library',meta.uuid.slice(0,2),meta.uuid+extension);
        const bytes = fs.readFileSync(file);
        if (fs.existsSync(cached) && bytes.equals(fs.readFileSync(cached))) continue;
        if (wav && (bytes.length>65536 || bytes.toString('ascii',0,4)!=='RIFF' || bytes.toString('ascii',8,12)!=='WAVE'))
            throw Error('Expected a short WAV interface effect: '+name);
        if (ogg && (bytes.length>1048576 || bytes.toString('ascii',0,4)!=='OggS'))
            throw Error('Expected an Ogg game clip up to 1 MB: '+name);
        effects[path.basename(name,extension)] = bytes.toString('base64');
    }
    return effects;
}

// Stage pending pictures and their matching animation metadata together during editor import.
function pendingIllustrations(project) {
    const base = path.join(project,'assets/resources/gameplay/v1');
    const plates = {};
    if (!fs.existsSync(base)) return plates;
    const vehicles=path.join(base,'vehicle-map');
    const files=fs.readdirSync(base);
    if (fs.existsSync(vehicles)) files.push(...fs.readdirSync(vehicles).map(file=>'vehicle-map/'+file));
    for (const filename of files) {
        if (!/^(?:opening-[1-9][0-9]?|town-atlas|tank-battle-atlas|monsters-atlas|battle-effects|vehicle-map\/(?:0[2-9]-(?!fittings\.)[a-z]+|00-(?:guns|aux)))\.png$/.test(filename)) continue;
        const name = filename.slice(0,-4).replace('/','.');
        const file = path.join(base,filename);
        const meta = JSON.parse(read(file+'.meta'));
        if (meta.importer!=='image' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(meta.uuid))
            throw Error('Invalid preview image metadata: '+name);
        const cached = path.join(project,'library',meta.uuid.slice(0,2),meta.uuid+'.png');
        const bytes = fs.readFileSync(file);
        if (fs.existsSync(cached) && bytes.equals(fs.readFileSync(cached))) continue;
        if (bytes.length > 5*1024*1024 || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')
            throw Error('Expected a PNG plate up to 5 MB: '+name);
        plates[name] = bytes.toString('base64');
    }
    return plates;
}

// A renderer that only constructs Nodes needs the engine import, not a serialized class ID.
// Keep the editor import mandatory for decorated classes and all subclasses.
function needsCreatorId(file) {
    const tree = ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest);
    function check(node) {
        if (ts.isDecorator(node) || (ts.isClassLike(node) && node.heritageClauses?.some(c=>c.token===ts.SyntaxKind.ExtendsKeyword))) return true;
        return ts.forEachChild(node,check);
    }
    return !!check(tree);
}

function pendingScripts(project) {
    const sourceDir = path.join(project, 'assets/scripts/game');
    const cache = path.join(project, 'temp/programming/packer-driver/targets/preview');
    const { imports } = JSON.parse(read(path.join(cache, 'import-map.json')));
    const { modules } = JSON.parse(read(path.join(cache, 'main-record.json')));
    const scripts = new Map();
    for (const [key, target] of Object.entries(imports)) {
        if (!key.startsWith('file:')) continue;
        const file = fileURLToPath(key);
        if (!inside(path.join(project, 'assets/scripts'), file)) continue;
        if (!/^\.\/chunks\/[\da-f]+\/[\da-f]+\.js$/.test(target)) throw Error('Unknown Creator chunk: ' + target);
        scripts.set(file, { url:'/scripting/x/' + target.slice(2), chunk:path.join(cache,target),
            mtime:modules[key]?.mTimestamp?.mtime });
    }
    if (!scripts.has(path.join(sourceDir, 'presentation/cocos/GameBootstrap.ts')))
        throw Error('Open this project in Creator 3.8.8 and preview main.scene first.');
    const maps = pendingMaps(project), effects = pendingAudio(project), plates = pendingIllustrations(project);
    const mapLoader = Object.keys(maps).length || Object.keys(effects).length || Object.keys(plates).length ? path.join(sourceDir,'infrastructure/cocos/V1Resources.ts') : null;
    const pending = [];
    for (const file of scripts.keys()) {
        if (!fs.existsSync(file)) throw Error('Import deleted files in Creator first: ' + file);
    }
    for (const relative of fs.readdirSync(sourceDir,{recursive:true})) {
        if (!relative.endsWith('.ts') || relative.endsWith('.d.ts')) continue;
        const file = path.join(sourceDir,relative);
        const cached = scripts.get(file);
        if (file !== mapLoader && cached?.mtime === fs.statSync(file).mtimeMs) continue;
        if (!cached) scripts.set(file, {url:'/scripting/x/mmw-local/' + hash(relative) + '.js'});
        pending.push(file);
    }
    return pending.sort().map(file => {
        const {url, chunk} = scripts.get(file);
        const output = ts.transpileModule(read(file), { fileName:file, reportDiagnostics:true,
            compilerOptions:{module:ts.ModuleKind.System,target:ts.ScriptTarget.ES2019,
                experimentalDecorators:true,useDefineForClassFields:false,removeComments:true} });
        if (output.diagnostics.length) throw Error(file + ': ' +
            output.diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('\n'));
        const match = output.outputText.match(/^System\.register\((\[[^\]]*\]),\s*(function[\s\S]+)\);\s*$/);
        if (!match) throw Error('Expected a System.register module: ' + file);
        const deps = JSON.parse(match[1]).map(name => {
            if (name === 'cc' || name === 'cc/env') return name;
            const target = name.startsWith('.') && scripts.get(path.resolve(path.dirname(file),name+'.ts'));
            if (!target) throw Error('Missing preview dependency ' + name + ' from ' + file);
            return target.url;
        });
        // Scene deserialization must keep the component IDs assigned by Creator.
        const rf = chunk && read(chunk).match(/_RF\.push\(\{\}, "([^"]+)", "([^"]+)"/);
        if (deps.includes('cc') && !rf && needsCreatorId(file)) throw Error('Import the new Creator component first: ' + file);
        const factory = file === mapLoader
            ? '((__MMW_LOCAL_MAPS__,__MMW_LOCAL_CUES__,__MMW_LOCAL_PLATES__) => (' + match[2] + '))(JSON.parse(' + JSON.stringify(JSON.stringify(maps)) + '),' + JSON.stringify(effects) + ',' + JSON.stringify(plates) + ')'
            : match[2];
        return {url, deps, factory, rf:deps.includes('cc') && rf ? rf.slice(1,3) : null};
    });
}

// Serialized into the opt-in page, before Creator's onload starts the first scene.
function useLocalScripts(system, origin, modules) {
    const original = system.instantiate;
    const pending = new Map(modules.map(([url,...module])=>[origin+url,module]));
    if (!pending.size) return;
    system.instantiate = function (url, ...args) {
        const entry = pending.get(url);
        if (!entry) return original.call(this,url,...args);
        pending.delete(url);
        if (!pending.size) system.instantiate = original;
        const [dependencies, factory, component] = entry;
        const deps = dependencies.map(id=>id.startsWith('/') ? origin+id : id);
        if (!component) return Promise.resolve([deps, factory]);
        return Promise.resolve([deps, (publish,context)=>{
            const module = factory(publish,context);
            const index = deps.indexOf('cc'), setter = module.setters[index], execute = module.execute;
            let engine;
            module.setters[index] = cc => { engine = cc.cclegacy; setter?.(cc); };
            module.execute = function () {
                engine._RF.push({},component[0],component[1],undefined);
                try { return execute.call(this); } finally { engine._RF.pop(); }
            };
            return module;
        }]);
    };
}

// Keep Creator's chosen device size as the upper bound. Changing layout dimensions
// lets Cocos measure the visible canvas and pointer coordinates in the same pixels.
function fitPreviewFrame() {
    const frame = document.getElementById('GameDiv');
    const area = frame?.parentElement;
    if (!area) return;
    const fit = () => {
        const {width,height} = frame.style;
        const w = width.endsWith('px') ? parseFloat(width) : 0;
        const h = height.endsWith('px') ? parseFloat(height) : 0;
        const scale = w && h && area.clientWidth && area.clientHeight
            ? Math.min(area.clientWidth/w,area.clientHeight/h) : 1;
        const maxWidth = scale<1 ? Math.round(w*scale)+'px' : '';
        const maxHeight = scale<1 ? Math.round(h*scale)+'px' : '';
        if (frame.style.maxWidth!==maxWidth) frame.style.maxWidth=maxWidth;
        if (frame.style.maxHeight!==maxHeight) frame.style.maxHeight=maxHeight;
    };
    // Creator's toolbar changes the inline size. Browser resizing changes the available area.
    window.addEventListener('resize',fit);
    new MutationObserver(fit).observe(frame,{attributes:true,attributeFilter:['style']});
    fit();
}

function previewFiles(template, modules) {
    if (!template.includes('include(cocosTemplate,') || !template.includes('</body>'))
        throw Error('Expected the Creator 3.8.8 browser preview template.');
    const code = modules.map(({url,deps,factory,rf}) =>
        '['+[JSON.stringify(url),JSON.stringify(deps),factory,JSON.stringify(rf)].join(',')+']').join(',\n');
    const enabled = "new URLSearchParams(location.search).get('mmw') === 'local' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname)";
    const bundle = 'if (' + enabled + ') {\n'
        + 'if (typeof document !== "undefined") (' + fitPreviewFrame.toString() + ')();\n'
        + '(' + useLocalScripts.toString() + ')(System,location.origin,[\n' + code + '\n]);\n}\n';
    const slot = hash(bundle).slice(0,12);
    const boot = `<script>
if (${enabled}) {
    document.title = '归途 · 本地试玩 ${slot}';
    const script = document.createElement('script');
    script.src = './${scriptName}?v=${slot}';
    script.integrity = 'sha256-${createHash('sha256').update(bundle).digest('base64')}';
    script.onerror = () => {
        window.onload = null;
        document.body.textContent = '本地试玩脚本未载入。请在 client 中运行 npm run preview:local 后刷新。';
    };
    document.head.appendChild(script);
}
</script>`;
    return {
        '.gitignore': [manifest, ...files].map(name=>'/'+name).join('\n')+'\n',
        [scriptName]: bundle,
        'index.ejs': template.replace('</body>',()=>boot+'\n    </body>'),
    };
}

// Never replace a custom template. Cleanup is limited to intact files from this tool.
function stage(directory, generated) {
    const state = path.join(directory,manifest);
    const info = file => fs.lstatSync(file,{throwIfNoEntry:false});
    if (info(directory)?.isSymbolicLink()) throw Error('Linked preview directory: '+directory);
    const saved = info(state);
    if (saved && !saved.isFile()) throw Error('Invalid preview manifest: '+state);
    const previous = saved ? JSON.parse(read(state)) : {};
    if (saved && !files.every(name=>typeof previous?.[name] === 'string'))
        throw Error('Unrecognized preview manifest: '+state);
    const owned = files.filter(name=>info(path.join(directory,name)));
    for (const name of owned) {
        const file = path.join(directory,name);
        if (!fs.lstatSync(file).isFile() || previous[name] !== hash(read(file)))
            throw Error('Keeping an existing or edited preview file: ' + file);
    }
    if (!generated) {
        for (const name of owned) fs.unlinkSync(path.join(directory,name));
        if (fs.existsSync(state)) fs.unlinkSync(state);
        return;
    }
    fs.mkdirSync(directory,{recursive:true});
    const sums = {};
    for (const name of files) {
        sums[name] = hash(generated[name]);
        if (owned.includes(name) && previous[name] === sums[name]) continue;
        fs.writeFileSync(path.join(directory,name),generated[name]);
    }
    fs.writeFileSync(state,JSON.stringify(sums,null,2)+'\n');
}

if (require.main === module) {
    const directory = path.join(root,'preview-template');
    if (process.argv.includes('--clean')) {
        stage(directory,null);
        console.log('Removed the local preview files.');
    } else {
        const exe = process.env.MMW_CREATOR_EXE || 'D:/Softwares/CocosDashboard/resources/editors/Creator/3.8.8/CocosCreator.exe';
        const stock = path.join(path.dirname(exe),'resources/app.asar.unpacked/builtin/preview/static/views/index.ejs');
        const modules = pendingScripts(root);
        stage(directory,previewFiles(read(stock),modules));
        console.log('Prepared '+modules.length+' game modules. Append ?mmw=local to the running Creator browser preview URL.');
    }
}
module.exports = {pendingScripts, previewFiles, stage, useLocalScripts};
