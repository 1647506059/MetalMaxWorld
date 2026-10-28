const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname, '../..');
const ts = require(path.join(root, 'client/node_modules/typescript'));
const source = fs.readFileSync(path.join(root, 'client/assets/scripts/game/content/world/WorldGrid.ts'), 'utf8');
const built = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS, strict: true }, reportDiagnostics: true });
if (built.diagnostics?.length) throw Error(ts.formatDiagnosticsWithColorAndContext(built.diagnostics, { getCanonicalFileName: x => x, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
const grid = `(function(){const exports={};${built.outputText}\nwindow.WorldGridApi=exports;})();`;
const animationSource=fs.readFileSync(path.join(root,'client/assets/scripts/game/content/world/TileAnimation.ts'),'utf8');
const animationBuilt=ts.transpileModule(animationSource,{compilerOptions:{target:ts.ScriptTarget.ES2019,module:ts.ModuleKind.CommonJS,strict:true},reportDiagnostics:true});
if(animationBuilt.diagnostics?.length)throw Error('Tile animation module compilation failed');
const animations=`(function(){const exports={};${animationBuilt.outputText}\nwindow.TileAnimationApi=exports;})();`;
const merchantSource=fs.readFileSync(path.join(root,'client/assets/scripts/game/simulation/MerchantTrade.ts'),'utf8');
const merchantBuilt=ts.transpileModule(merchantSource,{compilerOptions:{target:ts.ScriptTarget.ES2019,module:ts.ModuleKind.CommonJS,strict:true},reportDiagnostics:true});
if(merchantBuilt.diagnostics?.length)throw Error('Merchant module compilation failed');
const merchant=`(function(){const exports={};${merchantBuilt.outputText}\nwindow.MerchantTradeApi=exports;})();`;
if (process.argv.includes('--build-only')) { console.log('World review and shared WorldGrid module prepared.'); process.exit(0); }
const world = path.join(root, 'client/assets/maps/world_r01_streamed');
const art = path.join(root, 'art/world_r01_streamed');
const fixed = {
    '/': ['text/html; charset=utf-8', path.join(__dirname, 'viewer.html')],
    '/viewer.js': ['text/javascript; charset=utf-8', path.join(__dirname, 'viewer.js')],
    '/merchant-ui.js': ['text/javascript; charset=utf-8', path.join(__dirname,'merchant-ui.js')],
    '/camp-concept.png': ['image/png',path.join(root,'art/merchant_camp/merchant-camp-concept-v01.png')],
    '/camp-characters.png': ['image/png',path.join(root,'art/merchant_camp/characters/merchant-characters-v01.png')],
    '/character-player.js': ['text/javascript; charset=utf-8',path.join(__dirname,'character-player.js')],
    '/character-index.json': ['application/json',path.join(root,'art/animation_delivery/characters.json')],
    '/animations/': ['text/html; charset=utf-8',path.join(root,'art/animation_delivery/preview.html')],
    '/animations/character-animations-v01.zip': ['application/zip',path.join(root,'art/animation_delivery/character-animations-v01.zip')],
    '/animations/character-animations-v02.zip': ['application/zip',path.join(root,'art/animation_delivery/character-animations-v02.zip')],
    '/animations/characters-animation-preview.gif': ['image/gif',path.join(root,'art/animation_delivery/characters-animation-preview.gif')],
    '/overview.png': ['image/png', path.join(art, 'World_R01.png')],
    '/chunks.png': ['image/png', path.join(art, 'World_R01.chunks.png')],
    '/report.json': ['application/json', path.join(art, 'validation.json')],
};
const server = http.createServer((req, res) => {
    let url; try { url = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400); res.end(); return; }
    res.setHeader('Cache-Control', 'no-store');
    if (url === '/world-grid.js') { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.end(grid); return; }
    if (url === '/tile-animation.js') { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.end(animations); return; }
    if (url === '/merchant-trade.js') { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.end(merchant); return; }
    if (url === '/health') { const manifest=JSON.parse(fs.readFileSync(path.join(world,'world-manifest.json'),'utf8'));res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ready: true, chunks: manifest.chunks.length, bounds: manifest.authoredBounds, cocosVerified: false })); return; }
    let entry = fixed[url];
    if(!entry&&url.startsWith('/character-assets/')){
        const parts=url.slice('/character-assets/'.length).split('/'),id=parts.shift();
        const indexFile=path.join(root,'art/animation_delivery/characters.json');
        if(fs.existsSync(indexFile)){
            const character=JSON.parse(fs.readFileSync(indexFile,'utf8')).characters.find(c=>c.id===id);
            const relative=parts.join('/');
            if(character&&/^[A-Za-z0-9_./-]+\.(png|gif|json)$/.test(relative)&&!parts.includes('..')){
                const folder=path.resolve(root,character.directory),file=path.resolve(folder,relative);
                if(!path.relative(folder,file).startsWith('..'))entry=[relative.endsWith('.json')?'application/json':relative.endsWith('.gif')?'image/gif':'image/png',file];
            }
        }
    }
    if (!entry && url.startsWith('/world/')) {
        const filename = url.slice(7);
        if (filename !== path.basename(filename) || !/^[a-zA-Z0-9_.-]+\.(json|png)$/.test(filename)) { res.writeHead(400); res.end(); return; }
        entry = [filename.endsWith('.png') ? 'image/png' : 'application/json', path.join(world, filename)];
    }
    if (!entry || !fs.existsSync(entry[1])) { res.writeHead(404); res.end('Not found'); return; }
    res.setHeader('Content-Type', entry[0]); fs.createReadStream(entry[1]).pipe(res);
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(Number(process.env.MMW_WORLD_PORT || 4186), '127.0.0.1', () => console.log(`Continuous world review: http://127.0.0.1:${server.address().port}`));
