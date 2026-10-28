const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
function meta(file, importer, ver, extra = {}) {
    if (fs.existsSync(file + '.meta')) return JSON.parse(fs.readFileSync(file + '.meta', 'utf8'));
    const value = { ver, importer, imported: true, uuid: crypto.randomUUID(), files: [], subMetas: {}, userData: {}, ...extra };
    fs.writeFileSync(file + '.meta', JSON.stringify(value, null, 2) + '\n'); return value;
}
function scriptId(uuid) {
    const hex = uuid.replaceAll('-', ''), b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let result = hex.slice(0, 5); for (let i = 5; i < 32; i += 3) { const n = parseInt(hex.slice(i, i + 3), 16); result += b64[n >> 6] + b64[n & 63]; } return result;
}
const bootstrap = meta(path.join(root, 'assets/scripts/game/presentation/cocos/GameBootstrap.ts'), 'typescript', '4.0.24');
const presenter = meta(path.join(root, 'assets/scripts/game/presentation/cocos/MapPresenter.ts'), 'typescript', '4.0.24');
const mainPath = path.join(root, 'assets/scene/main.scene');
const template = JSON.parse(fs.readFileSync(mainPath, 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
function attach(scene, type, nodeId) {
    if (scene.some(object => object.__type__ === type)) return;
    const id = scene.length;
    scene.push({ __type__: type, _name: '', _objFlags: 0, __editorExtras__: {}, node: { __id__: nodeId }, _enabled: true, __prefab: null, _id: crypto.randomUUID() });
    scene[nodeId]._components.push({ __id__: id });
}
const destination = path.join(root, 'assets/resources/scenes'); fs.mkdirSync(destination, { recursive: true });
for (const name of ['World_R01', 'Town_RustRiver']) {
    const file = path.join(destination, name + '.scene'); if (fs.existsSync(file)) continue;
    const scene = clone(template);
    const uuid = crypto.randomUUID();
    scene[0]._name = name; scene[1]._name = name; scene[1]._id = uuid;
    // Template has no game code before this one-time initializer; preserve all existing main content.
    const canvas = scene.findIndex(o => o.__type__ === 'cc.Node' && o._name === 'Canvas');
    scene[canvas]._name = 'MapCanvas';
    for (const object of scene) if (object.__type__ === 'cc.Node') { object._layer = 1073741824; object._id = crypto.randomUUID(); }
    const camera = scene.find(o => o.__type__ === 'cc.Camera'); camera._visibility = 1073741824; camera._priority = 0;
    attach(scene, scriptId(presenter.uuid), canvas);
    fs.writeFileSync(file, JSON.stringify(scene, null, 2) + '\n');
    meta(file, 'scene', '1.1.50', { uuid, files: ['.json'] });
}
attach(template, scriptId(bootstrap.uuid), template.findIndex(o => o.__type__ === 'cc.Node' && o._name === 'Canvas'));
fs.writeFileSync(mainPath, JSON.stringify(template, null, 2) + '\n');
// Supply metas for new directories/scripts/data only; never replace an existing UUID.
function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { meta(file, 'directory', '1.2.0'); walk(file); }
        else if (entry.name.endsWith('.ts')) meta(file, 'typescript', '4.0.24');
        else if (entry.name.endsWith('.json')) meta(file, 'json', '1.0.3', { files: ['.json'] });
    }
}
for (const dir of ['assets/scripts/game', 'assets/content', 'assets/resources', 'assets/maps']) {
    const file = path.join(root, dir); meta(file, 'directory', '1.2.0'); walk(file);
}
console.log('Bootstrapped main and two fresh-scene resources; preserved existing metas/UUIDs.');
