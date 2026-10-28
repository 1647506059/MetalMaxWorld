/* API contract/lease tests using a fake engine. These do not establish Cocos runtime compatibility. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function fixture() {
    const state = { sceneRequests: [], textureRequests: [], active: null, instances: [], failTexture: '', failBinding: false };
    const asset = name => ({ name, refs: 0, addRef() { this.refs++; }, decRef() { this.refs--; } });
    const sceneAsset = { ...asset('scene'), scene: { template: true } }, atlas = asset('atlas'), units = asset('units');
    const cc = {
        Texture2D: class {},
        resources: {
            loadScene(key, callback) { state.sceneRequests.push(key); callback(null, sceneAsset); },
            load(key, type, callback) {
                state.textureRequests.push(key); assert.equal(type, cc.Texture2D);
                callback(key === state.failTexture ? new Error('texture unavailable') : null, key.includes('units') ? units : atlas);
            },
        },
        instantiate(template) {
            assert.equal(template, sceneAsset.scene);
            const scene = { isValid: true, destroyed: false, destroy() { this.destroyed = true; this.isValid = false; }, getComponentInChildren() { return { bind(mapId, a, u) { if (state.failBinding) throw new Error('view bind failed'); assert.equal(mapId, 'r01_town'); assert.equal(a, atlas); assert.equal(u, units); } }; } };
            state.instances.push(scene); return scene;
        },
        director: { getScene: () => state.active, runScene(scene, before, callback) { state.active = scene; callback(null, scene); } },
    };
    const file = path.resolve(__dirname, '../assets/scripts/game/infrastructure/cocos/CocosScenePort.ts');
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', source)(name => { if (name === 'cc') return cc; if (name.endsWith('/MapPresenter')) return { MapPresenter: class {} }; throw new Error(`Unexpected runtime dependency ${name}`); }, module, module.exports);
    return { state, port: new module.exports.CocosScenePort(), sceneAsset, atlas, units };
}
const map = { id: 'r01_town', sceneKey: 'Town_RustRiver' };
test('Cocos adapter loads from scene table and creates new scene instances from cached assets', async () => {
    const f = fixture(), a = await f.port.prepare(map), b = await f.port.prepare(map);
    assert.deepEqual(f.state.sceneRequests, ['Town_RustRiver', 'Town_RustRiver']);
    assert.deepEqual(f.state.textureRequests, ['maps/prototype/texture', 'maps/units-placeholder/texture', 'maps/prototype/texture', 'maps/units-placeholder/texture']);
    assert.equal(f.state.instances.length, 0); assert.equal(f.sceneAsset.refs, 2);
    await a.activate(); await b.activate(); assert.equal(f.state.instances.length, 2); assert.notEqual(f.state.instances[0], f.state.instances[1]); assert.notEqual(a.instanceId, b.instanceId);
    a.dispose(); assert.equal(f.state.instances[0].destroyed, true); assert.equal(f.state.instances[1].destroyed, false);
    a.dispose(); b.dispose(); assert.equal(f.sceneAsset.refs, 0); assert.equal(f.atlas.refs, 0); assert.equal(f.units.refs, 0);
});
test('Cocos adapter releases earlier asset leases after partial preparation failure', async () => {
    const f = fixture(); f.state.failTexture = 'maps/units-placeholder/texture';
    await assert.rejects(f.port.prepare(map), /texture unavailable/);
    assert.equal(f.sceneAsset.refs, 0); assert.equal(f.atlas.refs, 0); assert.equal(f.units.refs, 0); assert.equal(f.state.instances.length, 0);
});
test('binding failures reject activation and disposed preparations cannot be activated', async () => {
    const f = fixture(), handle = await f.port.prepare(map); f.state.failBinding = true;
    await assert.rejects(handle.activate(), /view bind failed/); handle.dispose(); assert.equal(f.sceneAsset.refs, 0);
    const cancelled = await f.port.prepare(map); cancelled.dispose(); const count = f.state.instances.length;
    await assert.rejects(cancelled.activate(), /disposed/); assert.equal(f.state.instances.length, count);
});
