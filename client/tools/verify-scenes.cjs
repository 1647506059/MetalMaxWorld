const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function scriptId(uuid) { const hex = uuid.replaceAll('-', ''); let id = hex.slice(0, 5); for (let i = 5; i < 32; i += 3) { const n = parseInt(hex.slice(i, i + 3), 16); id += b64[n >> 6] + b64[n & 63]; } return id; }
function meta(file) { return JSON.parse(fs.readFileSync(path.join(root, file + '.meta'), 'utf8')); }
const bootstrap = scriptId(meta('assets/scripts/game/presentation/cocos/GameBootstrap.ts').uuid);
const presenter = scriptId(meta('assets/scripts/game/presentation/cocos/MapPresenter.ts').uuid);
const scenes = ['assets/scene/main.scene', 'assets/resources/scenes/World_R01.scene', 'assets/resources/scenes/Town_RustRiver.scene'];
const uuids = new Set();
for (const file of scenes) {
    const data = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    assert.equal(data[0].__type__, 'cc.SceneAsset'); assert.equal(data[1].__type__, 'cc.Scene');
    assert.equal(data[1]._id, meta(file).uuid); assert.ok(!uuids.has(meta(file).uuid)); uuids.add(meta(file).uuid);
    function refs(value) {
        if (!value || typeof value !== 'object') return;
        if ('__id__' in value) assert.ok(Number.isInteger(value.__id__) && value.__id__ >= 0 && value.__id__ < data.length, `${file}: invalid object reference`);
        Object.values(value).forEach(refs);
    }
    refs(data);
    for (let i = 0; i < data.length; i++) {
        const node = data[i];
        if (node.__type__ === 'cc.Node') {
            for (const child of node._children) assert.equal(data[child.__id__]._parent.__id__, i, `${file}: broken parent`);
            for (const component of node._components) assert.equal(data[component.__id__].node.__id__, i, `${file}: broken component`);
        }
    }
    if (file.endsWith('main.scene')) {
        assert.equal(data.filter(o => o.__type__ === bootstrap).length, 1);
        assert.equal(meta(file).uuid, '27d9ea13-54b3-440c-bc5f-e26322567666');
    } else {
        assert.equal(data.filter(o => o.__type__ === presenter).length, 1); assert.equal(data.filter(o => o.__type__ === bootstrap).length, 0);
        const uiLoad = scriptId(meta('assets/scripts/load.ts').uuid); assert.equal(data.filter(o => o.__type__ === uiLoad).length, 0);
        assert.equal(data.find(o => o.__type__ === 'cc.Camera')._visibility, 1073741824);
    }
}
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.equal(packageJson.creator.version, '3.8.8'); assert.equal(packageJson.uuid, 'd0555cef-1042-4336-956a-1b3b3f459abd'); assert.equal(packageJson.pink.uuid, 'aadf444a-d8d7-4114-9e29-695a5d2cdfbd');
for (const plugin of ['export-ui', 'funplay-cocos-mcp']) {
    const directory = path.join(root, 'extensions', plugin);
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    assert.equal(manifest.name, plugin);
    assert.ok(fs.existsSync(path.join(directory, manifest.main)), `${plugin}: extension entry is missing`);
}
console.log('Scene serialization, script UUID references, isolated scene roots, single main bootstrap, original project/scene UUIDs and project extension entry points passed. Editor execution is not verified by this check.');
