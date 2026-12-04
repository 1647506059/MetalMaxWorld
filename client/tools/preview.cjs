const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const firstPlayable = process.argv.includes('--v1');
if (firstPlayable) require('./export-v1-content.cjs').publish();
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', path.join(root, 'tsconfig.preview.json')], { cwd: root, stdio: 'inherit', windowsHide: true });
const modules = new Map();
function collect(file) {
    file = path.resolve(file); const id = path.relative(path.join(root, '.preview-build'), file).replaceAll('\\', '/');
    if (modules.has(id)) return id;
    const code = fs.readFileSync(file, 'utf8'); modules.set(id, code);
    for (const match of code.matchAll(/require\("(\.[^"]+)"\)/g)) collect(path.resolve(path.dirname(file), match[1] + '.js'));
    return id;
}
const entry = collect(path.join(root, `.preview-build/tools/preview/${firstPlayable ? 'entry.v1' : 'entry'}.js`));
const bundle = `(function(){'use strict';const mods={${[...modules].map(([id, code]) => `${JSON.stringify(id)}:function(require,module,exports){${code}\n}`).join(',')}};const cache={};function load(id){if(cache[id])return cache[id].exports;const mod=cache[id]={exports:{}};mods[id](function(spec){const p=id.split('/');p.pop();for(const s of spec.split('/')){if(s==='..')p.pop();else if(s!=='.')p.push(s);}return load(p.join('/')+'.js');},mod,mod.exports);return mod.exports;}load(${JSON.stringify(entry)});})();`;
if (process.argv.includes('--build-only')) { console.log(`Independent preview compiled: ${modules.size} modules.`); process.exit(0); }
const routes = {
    '/': ['text/html; charset=utf-8', fs.readFileSync(path.join(__dirname, firstPlayable ? 'preview/v1.html' : 'preview/index.html'))],
    '/bundle.js': ['application/javascript; charset=utf-8', bundle],
    '/atlas.png': ['image/png', fs.readFileSync(path.join(root, 'assets/maps/r01/prototype.png'))],
    '/units.png': ['image/png', fs.readFileSync(path.join(root, 'assets/resources/maps/units-placeholder.png'))],
    '/health': ['application/json', JSON.stringify({ status: 'ready', adapter: 'browser', cocosVerified: false })],
};
let worldChunkManifest;
if (firstPlayable) {
    routes['/game'] = routes['/'];
    routes['/preview'] = ['text/html; charset=utf-8', fs.readFileSync(path.join(__dirname, 'preview/device.html'))];
    const assets = path.join(root, 'assets/resources/gameplay/v1');
    worldChunkManifest = JSON.parse(fs.readFileSync(path.join(assets, 'world-chunks.json'), 'utf8'));
    for (const role of ['merchant','guard','assistant']) for (const frame of [0,1]) {
        const file = path.join(root, 'assets/resources/characters/animation_delivery_v02',role,'frames/native','down.idle.'+frame+'.png');
        routes['/v1/npc-'+role+frame+'.png'] = ['image/png',fs.readFileSync(file)];
    }
    const interactionArt = path.join(root, 'assets/resources/gameplay/interaction');
    for (const name of fs.readdirSync(interactionArt).filter(name => name.endsWith('.png'))) {
        routes['/v1/interaction/' + name] = ['image/png', fs.readFileSync(path.join(interactionArt, name))];
    }
    for (const name of fs.readdirSync(assets).filter(n => /\.(json|png|wav|mp3)$/.test(n))) {
        routes['/v1/' + name] = [name.endsWith('.json') ? 'application/json' : name.endsWith('.wav') ? 'audio/wav' : name.endsWith('.mp3') ? 'audio/mpeg' : 'image/png', fs.readFileSync(path.join(assets, name))];
    }
}
const port = Number(process.env.MMW_PREVIEW_PORT || (firstPlayable ? 4210 : 4173));
const server = http.createServer((req, res) => {
    const pathname = req.url?.split('?')[0];
    const chunkRequest = firstPlayable && pathname?.match(/^\/v1\/world-chunks\/(chunk_-?\d+_-?\d+)\.json$/);
    if (chunkRequest) {
        const fileName = chunkRequest[1], match = fileName.match(/^chunk_(-?\d+)_(-?\d+)$/);
        const key = `${Number(match[1])},${Number(match[2])}`;
        const resource = worldChunkManifest.chunks?.[key];
        if (resource !== `world-chunks/${fileName}`) { res.writeHead(404); res.end('Not found'); return; }
        const file = path.join(root, 'assets/resources/gameplay/v1', resource + '.json');
        fs.readFile(file, (error, bytes) => {
            if (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 500); res.end('Not found'); return; }
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(bytes);
        });
        return;
    }
    const route = routes[pathname];
    if (!route) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': route[0], 'Cache-Control': 'no-store' }); res.end(route[1]);
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log(`Independent ECS preview: http://127.0.0.1:${server.address().port} (not a Cocos preview)`));
