/* Run the installed Creator, including its asset importer, script compiler and native builder. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const { configureWindowsDebug, requireLocalDebugBuild } = require('./windows-local-debug.cjs');
const root = process.env.MMW_CREATOR_PROJECT ? path.resolve(process.env.MMW_CREATOR_PROJECT) : path.resolve(__dirname, '..');
const executable = process.env.MMW_CREATOR_EXE || 'D:\\Softwares\\CocosDashboard\\resources\\editors\\Creator\\3.8.8\\CocosCreator.exe';
const engine = path.join(path.dirname(executable), 'resources/resources/3d/engine/package.json');
// PinK and Creator use different engines but both write library/ and temp/.
// Never start a second importer/compiler in a project owned by a live backend.
if (!process.argv.includes('--run')) {
    const ownerFile = path.join(root, 'temp/.cocos-cli-backend/owner.json');
    if (fs.existsSync(ownerFile)) {
        let owner;
        try { owner = JSON.parse(fs.readFileSync(ownerFile, 'utf8')); } catch { /* An incomplete record does not identify an owner. */ }
        if (owner && Number.isInteger(owner.pid) && typeof owner.project === 'string' && path.resolve(owner.project).toLowerCase() === root.toLowerCase()) {
            let alive = true;
            try { process.kill(owner.pid, 0); } catch (error) { alive = error.code !== 'ESRCH'; }
            if (alive) throw Error('PinK owns this project cache. Preview in PinK, or use npm run build:creator:windows for an isolated native build. Close PinK before opening this same project in Creator 3.8.8.');
        }
    }
}
if (!fs.existsSync(executable) || !fs.existsSync(engine)) throw Error('Set MMW_CREATOR_EXE to your installed Creator 3.8.8 executable.');
if (JSON.parse(fs.readFileSync(engine, 'utf8')).version !== '3.8.8') throw Error('This project requires Creator 3.8.8.');
const output = path.join(root, '.validation/creator');
fs.mkdirSync(output, { recursive: true });
const env = { ...process.env };
// Codex/Electron hosts may otherwise make Creator execute as Node and immediately exit.
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_TLS_REJECT_UNAUTHORIZED;

function launch(args, log, detached = false, binary = executable, cwd = root) {
    const fd = fs.openSync(log, 'w');
    const child = spawn(binary, args, { cwd, env, detached, windowsHide: true, stdio: ['ignore', fd, fd] });
    fs.closeSync(fd);
    return child;
}

function verifySceneBindings(dataRoot) {
    return ['assets/scene/main.scene', 'assets/resources/scenes/World_R01.scene',
        'assets/resources/scenes/Town_RustRiver.scene', 'assets/resources/scenes/Town_Interior.scene'].map(source => {
        const uuid = JSON.parse(fs.readFileSync(path.join(root, source + '.meta'), 'utf8')).uuid;
        const bundle = source.includes('/resources/') ? 'resources' : 'main';
        const file = path.join(dataRoot, 'assets', bundle, 'import', uuid.slice(0, 2), uuid + '.json');
        const compiled = fs.readFileSync(file, 'utf8');
        const types = [...new Set(JSON.parse(fs.readFileSync(path.join(root, source), 'utf8'))
            .map(value => value?.__type__).filter(type => /^[a-f0-9]{5}[A-Za-z0-9+/]{18}$/i.test(type || '')))];
        for (const type of types) {
            if (!compiled.includes(type)) throw Error(`Creator removed script ${type} from ${source}. Reset this project's generated compilation caches after closing any other engine's background compiler.`);
        }
        return { source, uuid, scriptTypes: types };
    });
}

function verifyNativeResources() {
    const exported = path.join(root, 'build/windows/data');
    const packaged = path.join(root, 'build/windows/proj/Debug/Resources');
    for (const name of ['main.js', 'jsb-adapter/web-adapter.js', 'assets/main/index.js']) {
        const hash = base => crypto.createHash('sha256').update(fs.readFileSync(path.join(base, name))).digest('hex');
        if (hash(exported) !== hash(packaged)) throw Error(`Packaged native resource is stale: ${name}`);
    }
    return true;
}

async function build(stage) {
    if (stage === 'make') configureWindowsDebug(root);
    const log = path.join(output, `windows-${stage}.log`);
    const config = path.join(__dirname, 'creator/windows.json');
    fs.writeFileSync(log, '');
    console.log(`Creator 3.8.8 native ${stage}: ${log}`);
    const child = launch(['--project', root, '--build', `configPath=${config};stage=${stage};logDest=${log}`], log + '.process.log');
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    // Creator's documented successful build exit status is 36.
    const result = { stage, exitCode: code, passed: code === 36, log: path.relative(root, log) };
    if (result.passed) {
        try {
            result.scenes = verifySceneBindings(path.join(root, 'build/windows/data'));
            if (stage === 'build') configureWindowsDebug(root);
            if (stage === 'make') {
                requireLocalDebugBuild(path.join(root,'build/windows/proj/Debug/MetalMaxWorld.exe'));
                result.resourcesMatchExport = verifyNativeResources();
            }
        } catch (error) { result.passed = false; result.validationError = error.message; }
    }
    fs.writeFileSync(path.join(output, `windows-${stage}.json`), JSON.stringify(result, null, 2) + '\n');
    if (!result.passed) throw Error(result.validationError || `Creator ${stage} failed with exit ${code}. See ${log}`);
    console.log(`Creator native ${stage} completed (exit ${code}).`);
}

(async () => {
    if (process.argv.includes('--build')) {
        await build('build');
        if (process.argv.includes('--make')) await build('make');
    } else if (process.argv.includes('--make')) {
        await build('make');
    } else if (process.argv.includes('--run')) {
        const binary = path.join(root, 'build/windows/proj/Debug/MetalMaxWorld.exe');
        if (!fs.existsSync(binary)) throw Error('Run npm run build:creator:windows first.');
        const log = path.join(output, 'game.log');
        const child = launch([], log, true, binary, path.dirname(binary));
        child.once('error', error => { console.error(error); process.exitCode = 1; });
        child.unref();
        console.log(`Cocos Windows native client: ${binary}`);
    } else {
        const log = path.join(output, 'editor.log');
        const child = launch(['--project', root], log, true);
        child.once('error', error => { console.error(error); process.exitCode = 1; });
        child.unref();
        console.log(`Creator 3.8.8 project opened. Entry: assets/scene/main.scene. Log: ${log}`);
    }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
