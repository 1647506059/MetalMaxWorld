const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const gameRoot = path.resolve(__dirname, '../assets/scripts/game');
function check(entries, allowedRoot = gameRoot) {
    const seen = new Set(), errors = [];
    const visit = file => {
        file = path.resolve(file);
        if (seen.has(file)) return;
        seen.add(file);
        const relative = path.relative(allowedRoot, file).replaceAll('\\', '/');
        if (!/^(simulation|application|content)\//.test(relative)) { errors.push(`Forbidden transitive dependency: ${file}`); return; }
        const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        const dependency = spec => {
            if (!ts.isStringLiteral(spec) || !spec.text.startsWith('.')) { errors.push(`${file}: external/dynamic dependency ${spec.getText(source)}`); return; }
            const resolved = ts.resolveModuleName(spec.text, file, { moduleResolution: ts.ModuleResolutionKind.Node10 }, ts.sys).resolvedModule;
            if (!resolved) errors.push(`${file}: unresolved ${spec.text}`); else visit(resolved.resolvedFileName);
        };
        const walk = node => {
            if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) dependency(node.moduleSpecifier);
            if (ts.isImportEqualsDeclaration(node)) errors.push(`${file}: import-equals is not allowed`);
            if (ts.isImportTypeNode(node)) {
                if (ts.isLiteralTypeNode(node.argument)) dependency(node.argument.literal); else errors.push(`${file}: dynamic import type`);
            }
            if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && ['require', 'eval', 'Function'].includes(node.expression.text)))) errors.push(`${file}: dynamic code/module loading is not allowed`);
            if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') errors.push(`${file}: dynamic function construction is not allowed`);
            if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteral(node.argumentExpression) && ['cc', 'Node', 'director', 'ViewMgr', 'LayerMgr'].includes(node.argumentExpression.text)) errors.push(`${file}: engine/UI property access is not allowed`);
            if (ts.isIdentifier(node) && ['cc', 'Node', 'Component', 'Sprite', 'director', 'ViewMgr', 'LayerMgr', 'ParticleSystem2D'].includes(node.text)) errors.push(`${file}: engine/UI symbol ${node.text}`);
            ts.forEachChild(node, walk);
        };
        walk(source);
    };
    entries.forEach(visit);
    return { files: seen.size, errors: [...new Set(errors)] };
}
function files(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(path.join(dir, entry.name)) : entry.name.endsWith('.ts') ? [path.join(dir, entry.name)] : []); }
if (require.main === module) {
    const result = check(['simulation', 'application', 'content'].flatMap(dir => files(path.join(gameRoot, dir))));
    if (result.errors.length) { console.error(result.errors.join('\n')); process.exitCode = 1; }
    else console.log(`Pure logic boundary passed: ${result.files} files and all transitive imports; no engine/UI, external or dynamic dependencies.`);
}
module.exports = { check };
