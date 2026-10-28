/* Exercise the real export plugin against an isolated asset database fixture. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const project = path.resolve(__dirname, '..');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'metal-max-ui-export-'));
const errors = [];
const assetPath = url => path.join(fixture, url.replace('db://', ''));

global.Editor = {
    Project: { path: fixture },
    App: { path: project },
    Message: {
        async request(service, method, url, text) {
            assert.equal(service, 'asset-db');
            if (method === 'query-asset-info') return fs.existsSync(assetPath(url)) ? { url } : null;
            if (method === 'create-asset') {
                // Deliberately delay creation to detect generator ordering races.
                await new Promise(resolve => setTimeout(resolve, 30));
                fs.mkdirSync(path.dirname(assetPath(url)), { recursive: true });
                fs.writeFileSync(assetPath(url), text);
                return { url };
            }
            if (method === 'refresh-asset') return;
            throw new Error(`Unexpected asset API: ${method}`);
        },
    },
};

async function main() {
    fs.cpSync(path.join(project, 'assets/scripts'), path.join(fixture, 'assets/scripts'), { recursive: true });
    for (const name of ['assets/scripts/const/UIDefine.ts', 'assets/scripts/load.ts', 'assets/scripts/auto/Bundle.ts']) {
        fs.mkdirSync(path.dirname(path.join(fixture, name)), { recursive: true });
        fs.copyFileSync(path.join(project, name), path.join(fixture, name));
    }
    fs.mkdirSync(path.join(fixture, 'ui.d.ts'));
    fs.mkdirSync(path.join(fixture, 'settings'));
    const bundle = path.join(fixture, 'assets/testui');
    fs.mkdirSync(bundle, { recursive: true });
    fs.writeFileSync(`${bundle}.meta`, JSON.stringify({ userData: { isBundle: true, bundleName: 'testui' } }));
    const file = path.join(bundle, 'DVerifyView.prefab');
    fs.writeFileSync(file, JSON.stringify([
        { __type__: 'cc.Prefab' },
        { __type__: 'cc.Node', _name: 'DVerifyView', _parent: null, _children: [{ __id__: 2 }] },
        { __type__: 'cc.Node', _name: 'btnClose', _parent: { __id__: 1 }, _children: [] },
    ]));
    const entry = require('../extensions/export-ui/src/main.js');
    const api = require('../extensions/export-ui/src/editor2DApi.js');
    api.Editor2D.error = error => errors.push(error);
    const menu = entry.onAssetMenu({ type: 'cc.Prefab', file, url: 'db://assets/testui/DVerifyView.prefab' });
    await menu[0].click();
    assert.deepEqual(errors, []);
    const generated = path.join(fixture, 'assets/scripts/module/testui/DVerifyView.ts');
    const read = name => fs.readFileSync(path.join(fixture, name), 'utf8');
    assert.match(fs.readFileSync(generated, 'utf8'), /this\.addClick\(this\.ui\.btnClose/);
    assert.match(read('ui.d.ts/IDVerifyView.d.ts'), /export interface IDVerifyView/);
    assert.match(read('assets/scripts/const/UIDefine.ts'), /D_VERIFY_VIEW = "DVerifyView"/);
    assert.match(read('assets/scripts/load.ts'), /\[UI\.D_VERIFY_VIEW\]: \[DVerifyView\]/);
    assert.match(read('assets/scripts/auto/Bundle.ts'), /TESTUI: "testui"/);
    // Re-export must preserve manually written handlers and avoid duplicate registration.
    fs.appendFileSync(generated, '\n// preserved manual code\n');
    await menu[0].click();
    assert.deepEqual(errors, []);
    assert.match(fs.readFileSync(generated, 'utf8'), /preserved manual code/);
    assert.equal((read('assets/scripts/load.ts').match(/\[UI\.D_VERIFY_VIEW\]/g) || []).length, 1);
    // Compile generated code with the project's actual Creator declarations.
    fs.writeFileSync(path.join(fixture, 'tsconfig.json'), JSON.stringify({
        extends: path.join(project, 'tsconfig.json'),
        compilerOptions: { types: ['cc', 'cc.custom-macro', 'cc.env', 'jsb'].map(name => path.join(project, `temp/declarations/${name}.d.ts`)) },
        include: [path.join(fixture, 'assets/**/*.ts'), path.join(fixture, 'ui.d.ts/**/*.d.ts')],
        exclude: [path.join(project, 'extensions'), path.join(project, 'node_modules')],
    }));
    execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--project', path.join(fixture, 'tsconfig.json'), '--pretty', 'false'], { stdio: 'pipe' });
    console.log('PASS: UI export, typed nodes, button binding, registration, bundle generation, repeat export and generated-code typecheck.');
}

main().catch(error => {
    console.error(error.stdout?.toString() || error);
    process.exitCode = 1;
}).finally(() => {
    delete global.Editor;
    fs.rmSync(fixture, { recursive: true, force: true });
});
