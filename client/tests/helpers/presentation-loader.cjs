const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
function loadPresentation(file) {
    const absolute = path.resolve(__dirname, '../../assets/scripts/game', file);
    if (cache.has(absolute)) return cache.get(absolute).exports;
    const module = { exports: {} }; cache.set(absolute, module);
    const source = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
    }).outputText;
    new Function('require', 'module', 'exports', source)(name => {
        if (!name.startsWith('.')) throw Error('Host dependency in shared presentation: ' + name);
        return loadPresentation(path.relative(path.resolve(__dirname, '../../assets/scripts/game'), path.resolve(path.dirname(absolute), name + '.ts')));
    }, module, module.exports);
    return module.exports;
}
module.exports = { loadPresentation };
