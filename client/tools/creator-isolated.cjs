/* Keep Creator's script/import caches separate from an IDE background compiler. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const validation = path.join(root, '.validation');
fs.mkdirSync(validation, { recursive: true });
const isolated = fs.mkdtempSync(path.join(validation, 'creator-isolated-'));
const inside = file => { const rel = path.relative(root, path.resolve(file)); if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('Build operation outside workspace: ' + file); };
for (const name of ['assets', 'extensions', 'settings', 'profiles', '.creator', 'native', 'ui.d.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.logic.json']) {
    const source = path.join(root, name); if (fs.existsSync(source)) fs.cpSync(source, path.join(isolated, name), { recursive: true });
}
if (fs.existsSync(path.join(root, 'node_modules'))) fs.symlinkSync(path.join(root, 'node_modules'), path.join(isolated, 'node_modules'), 'junction');
console.log('Isolated Creator project: ' + isolated);
const child = spawn(process.execPath, [path.join(__dirname, 'creator.cjs'), '--build', 'windows', '--make'], {
    cwd: root, env: { ...process.env, MMW_CREATOR_PROJECT: isolated }, stdio: 'inherit', windowsHide: true,
});
child.once('error', error => { console.error(error); process.exitCode = 1; });
child.once('exit', code => {
    if (code !== 0) { process.exitCode = code || 1; return; }
    const source = path.join(isolated, 'build/windows'), target = path.join(root, 'build/windows');
    inside(source); inside(target);
    const report = path.join(validation, 'creator'); fs.mkdirSync(report, { recursive: true });
    let backup = null;
    if (fs.existsSync(target)) {
        backup = path.join(report, 'windows-before-' + path.basename(isolated)); inside(backup);
        fs.renameSync(target, backup);
    }
    try { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.renameSync(source, target); }
    catch (error) { if (backup && !fs.existsSync(target)) fs.renameSync(backup, target); throw error; }
    require('./windows-local-debug.cjs').repairPublishedAssets(root, isolated);
    for (const name of ['windows-build.json', 'windows-make.json', 'windows-build.log', 'windows-make.log'])
        fs.copyFileSync(path.join(isolated, '.validation/creator', name), path.join(report, name));
    fs.writeFileSync(path.join(report, 'isolated-build.json'), JSON.stringify({ passed: true, isolatedProject: isolated,
        output: target, previousOutput: backup, entryScriptValidated: true, nativeResourcesVerified: true }, null, 2) + '\n');
    console.log('Validated native client published: ' + path.join(target, 'proj/Debug/MetalMaxWorld.exe'));
});
