/* Executes the actual served browser bundle in a DOM/canvas test harness.
 * This is NOT a real browser renderer or an engine preview. */
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { spawn } = require('node:child_process');
const child = spawn(process.execPath, [path.join(__dirname, 'preview.cjs')], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, MMW_PREVIEW_PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const pause = () => new Promise(resolve => setTimeout(resolve, 0));
async function run() {
    const url = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Preview startup timeout')), 15000);
        let output = '';
        child.stderr.on('data', data => { output += data; });
        child.stdout.on('data', data => { output += data; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) { clearTimeout(timeout); resolve(match[0]); } });
        child.on('exit', code => { clearTimeout(timeout); reject(new Error(`Preview exited ${code}: ${output}`)); });
    });
    assert.equal((await (await fetch(url + '/health')).json()).cocosVerified, false);
    const html = await (await fetch(url)).text();
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
    const elements = new Map(), documentEvents = new Map(), windowEvents = new Map(), storage = new Map(), instances = [];
    let drawCalls = 0;
    const context = new Proxy({}, { get: (_, key) => key === 'drawImage' ? () => drawCalls++ : () => {}, set: () => true });
    class Element {
        textContent = ''; dataset = {}; onclick = null;
        constructor(id) { this.id = id; }
        append(node) { elements.set(node.id, node); if (node.dataset.instance) instances.push(node.dataset.instance); }
        replaceWith(node) { elements.set(node.id, node); if (node.dataset.instance) instances.push(node.dataset.instance); }
        getContext() { return context; }
    }
    ids.forEach(id => elements.set(id, new Element(id)));
    const pad = ['north', 'east', 'south', 'west'].map(direction => { const e = new Element(direction); e.dataset.direction = direction; return e; });
    const document = { body: { dataset: {} }, querySelector: selector => elements.get(selector.slice(1)) || null, querySelectorAll: () => pad, createElement: () => new Element(''), addEventListener: (name, callback) => documentEvents.set(name, callback) };
    const window = { addEventListener: (name, callback) => windowEvents.set(name, callback) };
    class Image { complete = true; src = ''; }
    const realm = vm.createContext({ document, window, Image, requestAnimationFrame: () => {}, setTimeout, clearTimeout, console, localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) } });
    vm.runInContext(await (await fetch(url + '/bundle.js')).text(), realm, { timeout: 3000 });
    await pause();
    const api = window.r01Preview; assert.ok(api); assert.equal(document.body.dataset.map, 'r01_world'); assert.equal(api.diagnostics().listeners, 1); assert.ok(drawCalls > 1000);
    await api.demoTrips(5, 0); assert.equal(document.body.dataset.map, 'r01_world'); assert.equal(instances.length, 11); assert.equal(new Set(instances).size, 11); assert.equal(api.diagnostics().listeners, 1); assert.equal(api.snapshot().flags.R01_FATHER_NEWS, true);
    const hero = () => api.snapshot().ecs.entities.find(e => e.components.identity.persistentId === 'actor.protagonist').components;
    assert.equal(hero().position.y, 11);
    const key = code => { documentEvents.get('keydown')({ key: code, repeat: false, preventDefault() {} }); documentEvents.get('keyup')({ key: code }); };
    elements.get('fail').onclick(); key('ArrowUp'); await pause(); assert.equal(api.snapshot().map.mapId, 'r01_world'); assert.equal(hero().position.y, 11); assert.match(elements.get('log').textContent, /加载失败/);
    key('ArrowUp'); await pause(); assert.equal(api.snapshot().map.mapId, 'r01_town');
    key('ArrowDown'); await pause(); assert.equal(api.snapshot().map.mapId, 'r01_world');
    elements.get('save').onclick(); const saved = JSON.parse(storage.get('mmw.r01.preview'));
    key('ArrowDown'); assert.equal(hero().position.y, 12);
    elements.get('load').onclick(); await pause(); assert.equal(hero().position.y, 11); assert.equal(api.diagnostics().listeners, 1); assert.equal(api.snapshot().commandSequence, saved.commandSequence);
    storage.set('mmw.r01.preview', '{bad'); elements.get('load').onclick(); assert.equal(hero().position.y, 11); assert.match(elements.get('log').textContent, /当前游戏保留/);
    assert.ok(Object.isFrozen(api.snapshot().ecs.entities));
    assert.equal((await fetch(url + '/../../package.json')).status, 404);
    for (const asset of ['/atlas.png', '/units.png']) { const bytes = new Uint8Array(await (await fetch(url + asset)).arrayBuffer()); assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]); }
    console.log(`Preview HTTP and actual-bundle DOM harness passed: ${drawCalls} tile/unit draw calls; five round trips, keyboard controls, fresh DOM instances, failure retry, save/load and malformed-save preservation. Real browser/Cocos rendering remains unverified.`);
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { child.kill(); });
