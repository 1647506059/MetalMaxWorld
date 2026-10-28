// Run migrated event/timer code with only Cocos's isValid boundary simulated.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const cache = new Map();

function load(file) {
    file = path.resolve(__dirname, '..', 'assets/scripts', file);
    if (!file.endsWith('.ts')) file += '.ts';
    if (cache.has(file)) return cache.get(file).exports;
    const mod = new Module(file, module);
    cache.set(file, mod);
    mod.require = name => {
        if (name === 'cc') return { isValid: value => value != null && value.isValid !== false };
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name));
        return require(name);
    };
    mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
    }).outputText, file);
    return mod.exports;
}

const events = load('manager/EventMgr').EventMgr.inst;
const timers = load('manager/TimerMgr').default.inst;
const Evt = load('const/EventDefine').Evt;
let count = 0;
const host = {};
events.once(Evt.UI_SHOW, () => count++, host);
events.fire(Evt.UI_SHOW);
events.fire(Evt.UI_SHOW);
assert.equal(count, 1, 'One-shot listeners must run once');
events.on(Evt.UI_SHOW, () => count++, host);
events.removeByHost(host);
events.fire(Evt.UI_SHOW);
assert.equal(count, 1, 'Closed views must lose their listeners');
const invalid = { isValid: false };
events.on(Evt.UI_SHOW, () => { throw new Error('Invalid host callback ran'); }, invalid);
events.fire(Evt.UI_SHOW);
assert.equal(events.has(Evt.UI_SHOW), false, 'Invalid listener must be removed');

let frames = 0;
timers.frameUpdate(() => frames++, host);
timers.update(1 / 60);
assert.equal(frames, 1);
timers.removeByHost(host);
timers.update(1 / 60);
assert.equal(frames, 1, 'Closing a view must remove its frame timer');
timers.frameUpdate(() => frames++, host);
timers.once(0.1, () => frames++, host);
timers.clear();
timers.update(1);
assert.equal(frames, 1, 'Scene teardown must clear frame and delayed timers');
events.clear();
console.log('PASS: one-shot events, host cleanup, invalid listeners, frame timer removal and scene teardown.');
