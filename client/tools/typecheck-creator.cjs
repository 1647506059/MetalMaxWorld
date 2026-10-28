/* Validate against an explicitly supplied installed 3.8.8 engine, without touching temp. */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const engine = process.argv[2] || process.env.MMW_CREATOR_ENGINE;
if (!engine) { console.error('Unverified: supply the Creator 3.8.8 engine directory as the first argument or MMW_CREATOR_ENGINE.'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(path.join(engine, 'package.json'), 'utf8'));
if (manifest.version !== '3.8.8') throw new Error(`Expected engine 3.8.8; received ${manifest.version}`);
const declaration = path.join(engine, 'bin/.declarations/cc.d.ts');
const parsed = ts.parseJsonConfigFileContent({ compilerOptions: { target: 'ES2015', module: 'ES2015', moduleResolution: 'node', experimentalDecorators: true, strict: false, skipLibCheck: true, lib: ['ES2019', 'DOM'], types: [], noEmit: true }, include: ['assets/**/*.ts', 'ui.d.ts/**/*.d.ts'], exclude: ['temp', 'node_modules', 'extensions', 'library'] }, ts.sys, root);
// cc/env is generated in memory by this installed engine's own ConstantManager.
const { ConstantManager } = require(path.join(path.resolve(engine), 'packages/build-engine/lib/constant-manager.js'));
const environmentFile = path.join(root, '.validation/cc.env.creator-3.8.8.d.ts');
const environmentSource = new ConstantManager(path.resolve(engine)).genCCEnv();
const host = ts.createCompilerHost(parsed.options);
const getSourceFile = host.getSourceFile.bind(host);
host.getSourceFile = (file, languageVersion, ...rest) => path.resolve(file) === environmentFile ? ts.createSourceFile(file, environmentSource, languageVersion, true) : getSourceFile(file, languageVersion, ...rest);
const program = ts.createProgram([...parsed.fileNames, declaration, environmentFile], parsed.options, host);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) { console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: f => f, getCurrentDirectory: () => root, getNewLine: () => '\n' })); process.exitCode = 1; }
else console.log(`Creator ${manifest.version} declarations: ${parsed.fileNames.length} project TS files passed (no engine preview or build implied; temp untouched).`);
