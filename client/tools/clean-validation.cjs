/* Offline maintenance for disposable Creator builds and trial runs. No user paths.
 * Preview first. Applying requires the matching inventory from the preview. */
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');

const client = fs.realpathSync.native(path.join(__dirname,'..'));
const root = path.join(client,'.validation');
const creator = path.join(root,'creator');

function generated(name, inCreator) {
    if (inCreator) {
        if (/^windows-before-[\w-]+$/.test(name)) return 'windows backups';
        if (/^(native-exe-smoke|native-tank-motion|native-world-drive-(profile|stress)|simulator-smoke|regular-start)-[A-Za-z0-9]{6}$/.test(name)) return 'test runs';
        if (/^rejected-guitu-cached-assets(\.meta)?$/.test(name)) return 'old previews';
    } else {
        if (/^(creator-(?:isolated|homecoming)-[A-Za-z0-9]{6}|field-ui-creator|retro-release|retro-preview|town-life-preview-kOCzQb)$/.test(name)) return 'isolated projects';
        if (name==='dust-voice-balance') return 'audio staging';
        if (/^(command|cursor|crew|loopback|orders|pad|ramp|retro|story)-(stage|unpacked|before-release)$/.test(name) ||
            /^(crew|cursor|loopback|MetalMaxWorld|orders|pad|ramp|story)-Hunter-Windows-x64\.zip$/.test(name) ||
            ['first-chapter-distribution','local-inspector-backup','retro-before-journal','chapter-windows-final-20261202-1407'].includes(name)) return 'trial packages';
        if (/^(chapter-(art-audit|fc-rebuild|house-joins|houses|interior-fc|playtest-browser|wall-stair)|systems-chrome-profile|creator-cache-backup|regional-ui-review|cocos-parity-jsb-7b538f4a0e594777bde79ae514db0a47)$/.test(name)) return 'old previews';
        if (/^(home-road|camo|gun|offensive|encounter)-logic$/.test(name)) return 'compiled tests';
        if (/^(BattlePresenter\.(before-scene|next)\.ts|earlier-route-optics-(ring|list)\.jpg)$/.test(name)) return 'old previews';
    }
    if (name.endsWith('.log')) return 'logs';
}

function checkDirectory(dir) {
    if (!fs.lstatSync(dir).isDirectory() || fs.realpathSync.native(dir)!==dir) throw Error('Unexpected directory or link: '+dir);
}

// A remix can be the only copy of recorded speech until it has been published.
function checkAudioStaging(dir) {
    const clips=['music-opening.ogg','voice-opening.ogg'];
    const movie=['years-of-dust-voice.mp3','years-of-dust-narrated.mp3','years-of-dust-narrated.wav','years-of-dust.mp4'];
    const outputs=[...clips,...movie];
    const saved=path.join(dir,'original');
    checkDirectory(saved);
    const matches=(where,list)=>JSON.stringify(fs.readdirSync(where).sort())===JSON.stringify([...list].sort());
    if (!matches(saved,outputs) ||
        !matches(dir,[...outputs,'original','checked.zip','voice.wav','voice2.wav','music2.wav','master.wav','match.wav']))
        throw Error('Unrecognized audio staging contents: '+dir);
    for (const name of outputs) {
        const copy=path.join(client,clips.includes(name)?'assets/resources/gameplay/v1':'../art/intro_wasteland',name);
        if (!fs.readFileSync(path.join(dir,name)).equals(fs.readFileSync(copy))) throw Error('Unpublished audio: '+name);
    }
    const receipt=JSON.parse(fs.readFileSync(path.join(client,'../docs/previews/chapter01-hunter/windows-homecoming.json'),'utf8'));
    if (!/^MetalMaxWorld-Homecoming-Windows-x64-[0-9]{8}$/.test(receipt.version)) throw Error('Invalid release name');
    for (const zip of [path.join(dir,'checked.zip'),path.join(client,'../exports',receipt.version+'.zip')])
        if(createHash('sha256').update(fs.readFileSync(zip)).digest('hex')!==receipt.sha256) throw Error('Unverified release: '+zip);
}

function inventory(keepLogs) {
    const records = [], totals = {}, digest = createHash('sha256');
    if (fs.existsSync(root)) checkDirectory(root);
    const tracked = execFileSync('git',['ls-files','-z','--','.validation'],{cwd:client,windowsHide:true});
    if (tracked.length) throw Error('Inspect versioned files in .validation before cleanup.');
    function visit(file,group,top) {
        const rel = path.relative(root,file);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error(file);
        const name = path.basename(file);
        if (['.git','AGENTS.md'].includes(name) || /\.(sav|save)$/i.test(name)) throw Error('Protected file: '+file);
        const stat = fs.lstatSync(file);
        const type = stat.isSymbolicLink() ? 'link' : stat.isDirectory() ? 'dir' : stat.isFile() ? 'file' : '';
        if (!type || (type==='link' && (top || !['node_modules','assets','data','Resources','windows'].includes(name)))) throw Error('Unexpected file or link: '+file);
        if (top && type!==(name.includes('.') && /\.(log|zip|meta|ts|jpg)$/.test(name) ? 'file':'dir')) throw Error('Unexpected output type: '+file);
        const info = totals[group] ??= {roots:0,files:0,links:0,bytes:0};
        if (top) info.roots++;
        if (type==='dir') {
            if (top && group==='windows backups' && !fs.readdirSync(file).includes('cocos.compile.config.json')) throw Error('Unrecognized backup: '+file);
            if (top && group==='isolated projects' && !fs.readdirSync(file).includes('package.json')) throw Error('Unrecognized project: '+file);
            for (const item of fs.readdirSync(file).sort()) visit(path.join(file,item),group,false);
        } else if (type==='link') info.links++;
        else {info.files++; info.bytes+=stat.size;}
        digest.update(JSON.stringify([rel,type,stat.ino,stat.size,stat.mtimeMs,type==='link' ? fs.readlinkSync(file) : '']));
        records.push({file,type,ino:stat.ino,size:stat.size,mtime:stat.mtimeMs});
    }
    for (const dir of [root,creator]) {
        if (!fs.existsSync(dir)) continue;
        checkDirectory(dir);
        for (const name of fs.readdirSync(dir).sort()) {
            const group = generated(name,dir===creator);
            if (!group || (keepLogs && group==='logs')) continue;
            const file=path.join(dir,name);
            visit(file,group,true);
            if (group==='audio staging') checkAudioStaging(file);
        }
    }
    return {records,totals,hash:digest.digest('hex')};
}

function main() {
    const args=process.argv.slice(2);
    const keepLogs=args[0]==='--keep-logs';
    if (keepLogs) args.shift();
    if (args.length && (args.length!==2 || args[0]!=='--apply' || !/^[a-f0-9]{64}$/.test(args[1]))) throw Error('Expected no arguments or --apply <inventory digest>');
    const {records,totals,hash}=inventory(keepLogs);
    console.table(totals);
    if (!records.length) return console.log('No disposable outputs.');
    if (!args.length) return console.log('Preview only. To remove these outputs: npm run clean:validation -- '+(keepLogs?'--keep-logs ':'')+'--apply '+hash);
    if (args[1]!==hash) throw Error('Outputs changed. Review a new preview.');
    // Delete individual entries in postorder. Never traverse a junction or recursively
    // remove a directory. New files prevent removal of their parent.
    for (const entry of records) {
        const stat=fs.lstatSync(entry.file);
        if (stat.ino!==entry.ino || (entry.type==='dir' ? !stat.isDirectory() :
            stat.size!==entry.size || stat.mtimeMs!==entry.mtime || stat.isSymbolicLink()!==(entry.type==='link')))
            throw Error('Changed during cleanup: '+entry.file);
        if (entry.type==='dir') fs.rmdirSync(entry.file);
        else fs.unlinkSync(entry.file);
    }
    console.log('Removed '+records.length+' reviewed entries.');
}
if (require.main===module) main();
module.exports={generated};
