// Creator generates native/ outside version control. Limit the game's inspector to
// the local verification process, without changing the installed editor or firewall.
const fs = require('node:fs');
const path = require('node:path');
const inspectorVariable = 'MMW_LOCAL_JSB_INSPECTOR_V1';

function configureWindowsDebug(root) {
    const file = path.join(root,'native/engine/common/Classes/Game.cpp');
    const source = fs.readFileSync(file,'utf8');
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    let code = source.replace(/\r\n/g,'\n');
    const original = /#if CC_DEBUG\n[ \t]+_debuggerInfo\.enabled = true;\n#else\n[ \t]+_debuggerInfo\.enabled = false;\n#endif/;
    const local = `#if CC_DEBUG && defined(_WIN32)
  const char *localInspector = std::getenv("${inspectorVariable}");
  _debuggerInfo.enabled = localInspector && localInspector[0] == '1' && localInspector[1] == '\\0';
#else
  _debuggerInfo.enabled = false;
#endif`;
    if (!code.includes(local)) {
        if (!original.test(code)) throw Error('Unknown Creator debugger configuration in ' + file);
        code = code.replace(original,local);
        if (!code.includes('#include <cstdlib>')) code = code.replace('#include "Game.h"', '#include "Game.h"\n#include <cstdlib>');
    }
    code = code.replace('_debuggerInfo.address = "0.0.0.0";', '_debuggerInfo.address = "127.0.0.1";');
    if (!code.includes('#include <cstdlib>') || !code.includes('_debuggerInfo.address = "127.0.0.1";')
        || (code.match(/_debuggerInfo\.address\s*=/g) || []).length !== 1) {
        throw Error('Cannot verify the local inspector address in ' + file);
    }
    const output = code.replace(/\n/g,eol);
    if (output !== source) fs.writeFileSync(file,output);
}

function requireLocalDebugBuild(file) {
    if (!fs.readFileSync(file).includes(Buffer.from(inspectorVariable))) {
        throw Error('Rebuild Windows with npm run build:creator:windows before native verification. The old debugger may listen on all network interfaces.');
    }
}

// Creator writes an absolute junction inside its output. After publishing by
// rename, this still points to the now-empty isolated project.
function repairPublishedAssets(client, isolated) {
    const root = path.resolve(client);
    const output = path.join(root,'build/windows');
    const link = path.join(output,'assets'), data = path.join(output,'data');
    if (path.dirname(isolated)!==path.join(root,'.validation') || !/^creator-isolated-[a-z0-9]{6}$/i.test(path.basename(isolated)))
        throw Error('Unexpected isolated project path');
    if (!fs.lstatSync(link,{throwIfNoEntry:false})?.isSymbolicLink()) return false;
    const previous = fs.readlinkSync(link);
    if (path.resolve(output,previous)!==path.join(isolated,'build/windows/data')) return false;
    if (fs.realpathSync.native(data)!==data || !fs.existsSync(path.join(data,'main.js')))
        throw Error('Missing published Windows resources');
    fs.unlinkSync(link);
    try { fs.symlinkSync(data,link,'junction'); }
    catch (error) { fs.symlinkSync(previous,link,'junction'); throw error; }
    return true;
}

module.exports = { configureWindowsDebug, inspectorVariable, requireLocalDebugBuild, repairPublishedAssets };
