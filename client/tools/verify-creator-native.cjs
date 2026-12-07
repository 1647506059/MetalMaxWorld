/* Exercise the exported Cocos JSB game in its own native process and save directory.
 * No renderer doubles, rewritten bundles, coordinate edits or forged battle results. */
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const creator = process.env.MMW_CREATOR_EXE || 'D:\\Softwares\\CocosDashboard\\resources\\editors\\Creator\\3.8.8\\CocosCreator.exe';
const engine = path.join(path.dirname(creator), 'resources/resources/3d/engine');
const simulator = path.join(engine, 'native/simulator/Release/SimulatorApp-Win32.exe');
const arg = process.argv.indexOf('--exe');
if (arg >= 0 && !process.argv[arg + 1]) throw Error('--exe requires the final Debug executable path.');
const nativeExe = arg < 0 ? null : path.resolve(process.argv[arg + 1] || '');
const data = path.resolve(process.env.MMW_NATIVE_DATA || path.join(root, 'build/windows/data'));
const walkFirstChapter = require('./walk-first-chapter.cjs');
const output = path.join(root, '.validation/creator');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let child, socket, appDataLink, executableLink, runDir, consoleLog, writable;
const report = { passed: false, host: 'Cocos Creator native JSB', engineVersion: '3.8.8', mode: nativeExe ? 'windows-executable' : 'installed-simulator', data, startedAt: new Date().toISOString() };

async function requireFree(port) {
    await new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', () => reject(Error(`Debug port ${port} is already occupied; no existing process was touched.`)));
        server.listen(port, '127.0.0.1', () => server.close(resolve));
    });
}
function assertOwnedPort(port) {
    if (process.platform !== 'win32') throw Error('This native verification targets Windows.');
    const value = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique) -join ','`], { encoding: 'utf8', windowsHide: true }).trim();
    assert.equal(value, String(child.pid), 'Only the debugger belonging to the spawned test process may be used');
}
async function debugUrl(port) {
    const until = Date.now() + 90000;
    while (Date.now() < until) {
        if (child.exitCode !== null || child.signalCode !== null) throw Error(`Native process exited before the debugger was ready: ${child.exitCode ?? child.signalCode}`);
        if (report.spawnError) throw Error(report.spawnError);
        for (const endpoint of ['/json/list', '/json']) {
            try {
                const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, { signal: AbortSignal.timeout(700) });
                if (!response.ok) continue;
                const targets = await response.json();
                const target = targets.find(item => item.webSocketDebuggerUrl || item.id);
                if (target) {
                    assertOwnedPort(port);
                    return target.webSocketDebuggerUrl?.replace('0.0.0.0', '127.0.0.1') || `ws://127.0.0.1:${port}/${target.id}`;
                }
            } catch (error) { if (/Only the debugger/.test(error.message)) throw error; }
        }
        await sleep(200);
    }
    throw Error(`Native debugger ${port} did not become ready; see ${consoleLog}`);
}
async function connect(url) {
    socket = new WebSocket(url);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
    let serial = 0;
    const pending = new Map();
    socket.addEventListener('message', event => {
        const message = JSON.parse(String(event.data));
        if (message.id && pending.has(message.id)) {
            const call = pending.get(message.id); pending.delete(message.id); clearTimeout(call.timer);
            message.error ? call.reject(Error(JSON.stringify(message.error))) : call.resolve(message.result);
        } else if (message.method === 'Runtime.consoleAPICalled' || message.method === 'Runtime.exceptionThrown') {
            fs.appendFileSync(consoleLog, JSON.stringify(message) + '\n');
        }
    });
    socket.addEventListener('close', () => {
        for (const call of pending.values()) { clearTimeout(call.timer); call.reject(Error('The spawned native debugger disconnected.')); }
        pending.clear();
    });
    return (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++serial;
        const timer = setTimeout(() => { pending.delete(id); reject(Error(`Native protocol timed out: ${method}`)); }, method === 'Runtime.evaluate' ? 300000 : 120000);
        pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
}

// This function runs inside the unmodified generated game's V8 context.
async function exercise(expectedWritable, captureImages, walkChapter) {
    const ensure = (value, text) => { if (!value) throw Error(text); };
    const pause = () => new Promise(resolve => setTimeout(resolve, 20));
    const wait = async (check, label, attempts = 2000) => {
        for (let i = 0; i < attempts; i++) { if (check()) return; await pause(); }
        throw Error(`Native game timeout: ${label}`);
    };
    await wait(() => typeof System !== 'undefined' && System.has('chunks:///_virtual/AppContext.ts'), 'game modules');
    const [cc, context, bootstrapModule, navigation, presenterModule] = await Promise.all([
        System.import('cc'), System.import('chunks:///_virtual/AppContext.ts'),
        System.import('chunks:///_virtual/GameBootstrap.ts'), System.import('chunks:///_virtual/Navigation.ts'),
        System.import('chunks:///_virtual/V1MapPresenter.ts'),
    ]);
    const getApp = () => context.AppContext.application;
    const getBoot = () => cc.director.getScene()?.getComponentInChildren(bootstrapModule.GameBootstrap);
    await wait(() => getApp() && getBoot() && !getBoot().loading && !getApp().scenes.busy, 'initial map');
    const boot = getBoot(), fileUtils = jsb.fileUtils;
    const manifest = boot.assets.worldChunks?.manifest;
    ensure(manifest?.worldId === 'r01_world' && manifest.size === 32 && Object.keys(manifest.chunks).length === 90,
        'The native resource loader did not open the world chunk manifest');
    const initialChunks = getApp().worldChunkDiagnostics();
    ensure(initialChunks?.reads === 0 && initialChunks.resident.length === 0,
        'The laboratory must start before loading any world chunk files');
    ensure(boot.assets.content.views[manifest.worldId].layers.every(layer => layer.data.length === 0),
        'The native startup region data contains a flattened world tile layer');
    ensure(cc.sys.isNative, 'The test must execute inside native Cocos JSB');
    const actualWritable = fileUtils.getWritablePath();
    ensure(actualWritable.replace(/\\/g, '/').toLowerCase().startsWith(expectedWritable.replace(/\\/g, '/').toLowerCase()), 'Native writable path is not isolated');
    const stable = async () => {
        await wait(() => getApp() && !getApp().scenes.busy && !getBoot().loading, 'scene commit');
        ensure(!getApp().scenes.blocked, 'Scene coordinator blocked: ' + getApp().scenes.lastError);
    };
    const snapshot = () => getApp().snapshot;
    const components = (s, id) => s.ecs.entities.find(e => e.components.identity?.persistentId === id).components;
    const hero = (s = snapshot()) => components(s, 'actor.protagonist');
    const tank = (s = snapshot()) => components(s, 'vehicle.first');
    const bag = (s = snapshot()) => components(s, 'inventory.party').inventory;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const loadedFiles = ['main.js', 'jsb-adapter/web-adapter.js', 'assets/main/index.js'].map(file => {
        const resolvedPath = fileUtils.fullPathForFilename(file);
        ensure(resolvedPath && fileUtils.isFileExist(resolvedPath), 'Native resource did not resolve to an existing file: ' + file);
        return { file, resolvedPath };
    });
    const evidence = { native: cc.sys.isNative, writablePath: actualWritable, loadedFiles,
        engineVersion: cc.ENGINE_VERSION || cc.VERSION, checkpoints: [], commands: {}, battleActions: [], menuChecks: [], captures: [], cannonExplosions: [], passages: [], worldStreaming: { loaded: 0, released: 0, maxActive: 0, fileReads: 0, leaseReleases: 0, maxResident: 0 } };
    const capture = async name => {
        if (!captureImages) return;
        const cameras = [...new Set([...cc.director.getScene().getComponentsInChildren(cc.Camera),
            ...getBoot().node.getComponentsInChildren(cc.Camera)])].filter(camera=>camera.enabledInHierarchy);
        const texture = new cc.RenderTexture();
        texture.reset({width:1280,height:720}); const previous = cameras.map(camera=>camera.targetTexture);
        try {
            cameras.forEach(camera=>camera.targetTexture=texture);
            await new Promise(resolve => cc.director.once(cc.Director.EVENT_AFTER_DRAW, resolve));
            await new Promise(resolve => cc.director.once(cc.Director.EVENT_AFTER_DRAW, resolve));
            const pixels = texture.readPixels(); ensure(pixels && pixels.length === 1280*720*4, 'Native render texture readback failed');
            const file = actualWritable.replace(/\\/g,'/').replace(/\/$/,'') + '/' + name + '.png';
            const upright = new Uint8Array(pixels.length), stride = 1280 * 4;
            for (let y = 0; y < 720; y++) upright.set(pixels.subarray((719-y)*stride,(720-y)*stride),y*stride);
            await cc.native.saveImageData(upright,1280,720,file);
            evidence.captures.push({name,file,width:1280,height:720,battle:snapshot().battle?.id,
                caption:getBoot().battleView.playback.caption, elapsed:getBoot().battleView.playback.elapsed,
                textureKeys:Object.keys(getBoot().assets.textures), sounds:Object.keys(getBoot().assets.sounds), readbackVerticalFlip:true});
        } finally { cameras.forEach((camera,i)=>camera.targetTexture=previous[i]); texture.destroy(); }
    };
    const mark = name => {
        const s = snapshot(), scene = cc.director.getScene(), sprites = scene.getComponentsInChildren(cc.Sprite);
        evidence.checkpoints.push({ name, actualScene: scene.name, logicMap: s.map.mapId, sceneInstance: getApp().scenes.instanceId,
            actorPosition: hero(s).position, actor: hero(s).actor, vehicle: tank(s).vehicle, inventory: bag(s), flags: s.flags,
            battle: s.battle, map: s.map, status: getBoot().status.string,
            spriteCount: sprites.length, spritesWithFrames: sprites.filter(sprite => sprite.spriteFrame).length,
            mapPresenterEnabled: !!scene.getComponentInChildren(presenterModule.V1MapPresenter)?.enabled });
    };
    const emit = (name, parent = boot.node) => {
        const node = parent.children.find(child => child.name === name && child.activeInHierarchy); ensure(node, 'Missing active Cocos control: ' + name);
        node.emit(cc.Node.EventType.TOUCH_END);
    };
    const overlay = () => boot.node.getChildByName('BattleOverlay');
    const active = (parent, name) => parent.children.find(node => node.name === name && node.activeInHierarchy);
    const panel = () => active(boot.node, 'FieldPanel');
    const interaction = () => active(boot.node, 'InteractionPanel');
    const labelText = (parent, name) => active(parent,name)?.getComponent(cc.Label)?.string || '';
    const closeField = () => {
        if (interaction()) emit('InteractionClose', interaction());
        for (let depth = 0; depth < 4 && panel(); depth++) emit('FieldClose', panel());
        ensure(!panel() && !interaction(), 'Field menu did not close');
    };
    const nextFrame = () => new Promise(resolve => cc.director.once(cc.Director.EVENT_AFTER_DRAW,resolve));
    evidence.nativeInputs = {};
    const count = name => { evidence.nativeInputs[name] = (evidence.nativeInputs[name] || 0) + 1; };
    const tap = async (code, keyCode) => {
        ensure(typeof jsb.onKeyDown === 'function' && typeof jsb.onKeyUp === 'function','Missing native keyboard input adapter');
        const event = {code, keyCode, windowId:0};
        jsb.onKeyDown(event); jsb.onKeyUp(event); await nextFrame();
        count(code);
    };
    const findOption = text => {
        while (Number(labelText(panel(),'Page').split(' / ')[0])>1) emit('PrevPage',panel());
        for (let i=0;i<8;i++) {
            const p=panel();
            ensure(p,'No active menu to select ' + text);
            const option=p.children.find(n=>n.name.startsWith('FieldOption') && n.activeInHierarchy && n.getComponent(cc.Label)?.string.includes(text));
            if (option) return option;
            const page=labelText(p,'Page').split(' / ').map(Number);
            if (!(page[0]<page[1])) break;
            emit('NextPage',p);
        }
        throw Error('Visible menu option missing: '+text);
    };
    const selectOption = text => { findOption(text).emit(cc.Node.EventType.TOUCH_END); count('menu-selection'); };
    const selectOffer = text => { selectOption(text); selectOption('确认'); };
    const checkFieldInput = async () => {
        const start=snapshot(), original=getApp();
        emit('Menu保存');
        await tap('KeyQ',81);
        ensure(labelText(panel(),'PanelTitle')==='探索菜单','Q did not open the exploration menu');
        selectOption('状态');
        ensure(labelText(panel(),'PanelTitle')==='队伍状态','Exploration menu did not show the party status');
        await tap('Escape',27);
        ensure(labelText(panel(),'PanelTitle')==='探索菜单','Status did not return to the exploration menu');
        closeField();
        await tap('KeyI',73);
        ensure(labelText(panel(),'PanelTitle')==='队伍整备','I did not open the equipment menu');
        const slot=Number(findOption('查看背包').name.slice('FieldOption'.length));
        for(let n=0;n<slot;n++)await tap('ArrowDown',40);
        await tap('Enter',13);
        ensure(labelText(panel(),'PanelTitle')==='随身背包','Menu cursor did not open the highlighted bag');
        await tap('Escape',27); await tap('Enter',13);
        ensure(labelText(panel(),'PanelTitle')==='随身背包','Returning from the bag lost the equipment selection');
        const up={code:'ArrowUp',keyCode:38,windowId:0},right={code:'ArrowRight',keyCode:39,windowId:0};
        jsb.onKeyDown(up);
        try {
            await nextFrame(); await tap('KeyX',88); jsb.onKeyDown(up);
            for(let i=0;i<24;i++)await nextFrame();
            ensure(!panel() && same(snapshot(),start),'Closing the panel turned a held menu key into a map step');
        } finally { jsb.onKeyUp(up); await nextFrame(); }
        await tap('ArrowLeft',37);
        const turned = hero().position;
        ensure(turned.x===hero(start).position.x && turned.y===hero(start).position.y && turned.facing==='west' &&
            !turned.offsetX && !turned.offsetY && snapshot().map.movedDistance===start.map.movedDistance,
            'A brief direction press should only change facing');
        jsb.onKeyDown(right);
        try {
            await wait(()=>hero().position.offsetX>0,'continuous movement before the next tile',200);
        } finally { jsb.onKeyUp(right); }
        const released = {...hero().position};
        for(let i=0;i<20;i++)await nextFrame();
        ensure(same(hero().position,released) && released.offsetX>0,'Releasing the direction did not stop at the current partial position');
        emit('Menu保存');
        getApp().send({type:'Move',direction:'south'});
        emit('Menu读取');
        await wait(()=>getApp()!==original && !getBoot().loading && !getApp().scenes.busy,'restore partial position');
        ensure(same(hero().position,released),'Save and load moved a stopped character to a different position');
        // West and north from the awakening cot is a wall with a clear eastward passage.
        for(const direction of ['west','north','north']) getApp().send({type:'Move',direction});
        ensure(hero().position.x===3 && hero().position.y===5,'Laboratory wall approach failed');
        let wall, slide;
        const off=getApp().subscribe((s,events)=>{
            for(const e of events) {
                if(e.type==='Blocked' && !wall) wall={position:{...hero(s).position},distance:s.map.movedDistance,text:e.data.text};
                if(e.type==='PositionAdvanced' && e.data.tileCompleted && wall && !slide)
                    slide={position:{...hero(s).position},distance:s.map.movedDistance};
            }
        });
        try {
            jsb.onKeyDown(up);
            await wait(()=>!!wall,'held direction blocked by the laboratory wall',200);
            jsb.onKeyDown(right);
            await wait(()=>!!slide,'held directions at the laboratory wall',200);
        } finally { jsb.onKeyUp(up); jsb.onKeyUp(right); off(); await nextFrame(); }
        ensure(wall.position.x===3 && wall.position.y===5 && wall.position.facing==='north' && wall.text.includes('无法通行'),
            'The blocked first step did not turn toward the laboratory wall or explain the terrain');
        ensure(slide.position.x===4 && slide.position.y===5 && slide.position.facing==='east' && slide.distance===wall.distance+1,
            'Holding both directions at the wall did not take exactly one legal eastward step');
        const afterInput=getApp();
        emit('Menu备份'); await wait(()=>getApp()!==afterInput && !getBoot().loading && !getApp().scenes.busy,'restore awakening after input check');
        ensure(same(snapshot(),start),'Field input check did not restore the original chapter state');
        evidence.fieldInput={turned,released,wall,slide,restored:true};
        evidence.menuChecks.push('keyboard-bag-return','held-menu-key-release','tap-faces-only','partial-stop-and-save','held-turn-at-laboratory-wall');
    };
    const send = async command => {
        if (command.type !== 'Shop' && !(command.type === 'Interact' && command.action)) closeField();
        const before=snapshot(), events=[], previousChunks=getApp().currentUpdate.fieldChunkKeys;
        const off=getApp().subscribe((_,batch)=>events.push(...batch));
        try {
            if (command.type === 'Move') {
                // The input timing and renderer are exercised above. Route playback uses
                // the same application command with a full cell for an exact checkpoint.
                const moved=await getApp().sendWhenReady(command);
                ensure(moved.ok,'Route command failed: '+moved.error);
                if (moved.snapshot.map.mapId === manifest.worldId) {
                    const { fieldChunkKeys, worldTiles } = getApp().currentUpdate, p = hero().position;
                    const center = Math.floor(p.x / manifest.size) + ',' + Math.floor(p.y / manifest.size);
                    ensure(fieldChunkKeys.includes(center) && fieldChunkKeys.length <= 9 && worldTiles?.tileAt('Ground',p.x,p.y),
                        'The native explorer must draw from its active world chunk window');
                    evidence.worldStreaming.loaded += fieldChunkKeys.filter(key => !previousChunks.includes(key)).length;
                    evidence.worldStreaming.released += previousChunks.filter(key => !fieldChunkKeys.includes(key)).length;
                    evidence.worldStreaming.maxActive = Math.max(evidence.worldStreaming.maxActive, fieldChunkKeys.length);
                    const { reads, releases, resident } = getApp().worldChunkDiagnostics();
                    ensure(fieldChunkKeys.every(key => resident.includes(key)) && resident.length <= 16,
                        'The native active window must stay within the bounded chunk file cache');
                    evidence.worldStreaming.fileReads = Math.max(evidence.worldStreaming.fileReads, reads);
                    evidence.worldStreaming.leaseReleases = Math.max(evidence.worldStreaming.leaseReleases, releases);
                    evidence.worldStreaming.maxResident = Math.max(evidence.worldStreaming.maxResident, resident.length);
                }
                if (moved.events.some(event=>event.type==='LiftTravel')) {
                    ensure(getBoot().liftUntil>Date.now(),'The lift should start its Cocos presentation');
                    await wait(()=>!getBoot().liftUntil,'lift travel');
                }
                if (moved.snapshot.pending && getApp().scenes.passage) {
                    const scenes=getApp().scenes, leaving=scenes.passage;
                    ensure(leaving.phase==='departure' && leaving.mapId===before.map.mapId && scenes.busy,
                        'The portal should animate its departure while holding input');
                    await wait(()=>scenes.passage?.phase==='arrival','visible portal arrival',350);
                    const arriving=scenes.passage;
                    ensure(scenes.busy && arriving.mapId===snapshot().map.mapId && arriving.mode===hero().driver.mode,
                        'Portal arrival should animate the current traveler in the destination scene');
                    await stable();
                    ensure(!scenes.passage && !hero().position.offsetX && !hero().position.offsetY &&
                        hero().position.x===arriving.to.x && hero().position.y===arriving.to.y,
                        'Stable traveler should occupy the arrival point on the portal approach');
                    if (hero().driver.mode==='drive') ensure(same(hero().position,tank().position),'Vehicle did not arrive with its driver');
                    evidence.passages.push({from:leaving.mapId,to:arriving.mapId,mode:arriving.mode,entry:arriving.to});
                }
            } else if (command.type === 'ChangeTravelMode') {
                await tap('KeyV',86);
                ensure(hero().driver.mode===command.mode,'V did not switch to '+command.mode);
            } else if (command.type === 'Interact') {
                const object=boot.assets.content.maps[before.map.mapId].objects.find(o=>o.id===command.objectId) ||
                    boot.frame.fieldObjects.find(o=>o.id===command.objectId);
                if (command.action) {
                    selectOption({notice:'查看通缉令',reward:'查看抓捕奖励',report:'提交战果'}[command.action]);
                } else {
                    for (const key of [['ArrowUp',38],['ArrowRight',39],['ArrowDown',40],['ArrowLeft',37]]) {
                        if (boot.interactionTarget()?.id === object.id) break;
                        await tap(...key);
                    }
                    ensure(boot.interactionTarget()?.id === object.id,'Unable to face '+object.id);
                    await tap('KeyE',69);
                }
                if (!snapshot().battle && (panel() || interaction())) {
                    const dialog = interaction() ? labelText(interaction(),'InteractionBody') : labelText(panel(),'PanelBody');
                    ensure(dialog.length>0,'Blank conversation for '+object.id);
                    if (object.id==='facility.r01.father' || object.id==='facility.r01.guild') {
                        evidence.menuChecks.push({dialog:object.id,body:dialog,money:bag().money});
                        if (object.id==='facility.r01.father') await capture('father-dialogue');
                        if (snapshot().rewards['bounty.r01.rivetjaw']==='claimed' && before.rewards['bounty.r01.rivetjaw']!=='claimed') await capture('guild-payout-dialogue');
                    }
                    for (let page = 0; page < 16 && interaction(); page++) await tap('KeyE',69);
                    ensure(!interaction(),'Conversation did not finish for '+object.id);
                }
            } else if (command.type === 'Shop') {
                ensure(command.offerId==='armor' && panel() && labelText(panel(),'PanelTitle')==='战车道具柜台','Expected open vehicle shop');
                await capture('vehicle-shop'); selectOption('补给'); selectOffer('补装甲');
                ensure(tank().vehicle.sp>tank(before).vehicle.sp && bag().money<bag(before).money,'Shop menu did not exchange gold for armor');
                evidence.menuChecks.push('paid-armor-through-shop');
            } else throw Error('Missing native UI input for '+command.type);
            ensure(snapshot().commandSequence>before.commandSequence, 'Input was not accepted: '+JSON.stringify(command)+' / '+getBoot().status.string);
            evidence.commands[command.type]=(evidence.commands[command.type]||0)+1;
            return {events};
        } finally { off(); }
    };
    const survey = async () => {
        closeField(); await tap('KeyM',77);
        const s=snapshot(), map=boot.assets.content.maps[s.map.mapId], p=panel();
        ensure(map.id==='r01_world' && map.width===320 && map.height===288,'Expected full Rust River overworld');
        ensure(p && labelText(p,'PanelTitle').includes(map.title) && active(p,'MapSurvey')?.getComponent(cc.Graphics),'M did not render the overworld survey');
        const guide=await System.import('chunks:///_virtual/FieldGuide.ts');
        const marks=guide.fieldMarkers(map,s);
        const player=marks.find(m=>m.name==='当前位置'),parked=marks.find(m=>m.name==='停车处');
        const matches=(m,pos)=>m&&m.x===pos.x&&m.y===pos.y;
        ensure(hero().driver.mode==='walk' && matches(player,hero().position) && matches(parked,tank().position)
            && Math.max(Math.abs(player.x-parked.x),Math.abs(player.y-parked.y))>=6,'Survey missed separated actor/parked tank markers');
        const legend=labelText(p,'MapLegend');
        ensure(legend.includes('白色 · 当前位置') && legend.includes('停车处　('+parked.x+', '+parked.y+')'),'Survey legend omitted the parked tank');
        evidence.worldSurvey={title:labelText(p,'PanelTitle'),width:map.width,height:map.height,player,parked,legend};
        await capture('rust-river-survey'); closeField();
    };
    const checkpoint = async name => {
        mark(name);
        console.info('[chapter-verify] ' + name);
        await capture(name);
        if(name==='laboratory-awakening')await checkFieldInput();
    };
    const install = async () => {
        closeField();
        emit('整备 I', boot.exploration);
        let button;
        for (let page = 0; page < 5; page++) {
            const panel = active(boot.node, 'FieldPanel');
            ensure(panel, 'Equipment menu is not visible');
            button = panel.children.find(n => n.activeInHierarchy && n.name.startsWith('FieldOption') &&
                n.getComponent(cc.Label).string.includes('装备20mm机关炮'));
            if (button || !active(panel, 'NextPage')) break;
            emit('NextPage', panel);
        }
        ensure(button, 'Recovered 20mm gun was not offered in equipment');
        button.emit(cc.Node.EventType.TOUCH_END);
        emit('FieldClose', active(boot.node, 'FieldPanel'));
        evidence.menuChecks.push('equip-recovered-gun');
    };
    const fight = async () => {
        const initial = snapshot(), battle = initial.battle;
        ensure(battle, 'Missing battle');
        const firstBoss = battle.sourceObjectId === 'event.r01.h07';
        const bounty = battle.sourceObjectId === 'visible.r01.scrap_guard';
        const at = { ...hero().position };
        // The encounter flash precedes the active battle controls.
        await wait(() => active(overlay(), '跳过演出'), 'battle controls');
        emit('跳过演出', overlay());
        if (firstBoss || bounty) await checkpoint(firstBoss ? 'h07-encounter' : 'rivetjaw-encounter');
        else evidence.roadEncounters = (evidence.roadEncounters || 0) + 1;
        for (let turn = 0; turn < 100 && snapshot().battle?.phase === 'command'; turn++) {
            const state = snapshot(), h = hero(state), v = tank(state).vehicle, ammo = v.ammo;
            const weapon = h.driver.mode === 'walk' ? '个人武器' : v.secondaryGun && !bounty ? '20mm机关炮' :
                ammo > 0 && (v.wear || 0) < 15 ? '主炮' : '20mm机关炮';
            const target = state.ecs.entities.map(e => e.components.battleUnit).filter(u => u?.side === 'enemy').findIndex(u => u.hp > 0);
            ensure(target >= 0, 'No living enemy to target');
            const sequence = state.commandSequence;
            const command = weapon === '个人武器' ? '攻击' : weapon === '20mm机关炮' ? '副炮' : weapon;
            emit(command, overlay());
            ensure(snapshot().commandSequence === sequence && boot.battleView.menu.page === 'targets', 'Weapon selection spent a turn');
            if (captureImages && firstBoss && turn === 0) await capture('battle-target-menu');
            emit('Enemy' + target, active(overlay(), 'Battlefield'));
            ensure(snapshot().commandSequence === sequence + 1, 'Target did not execute an attack');
            ensure(tank().vehicle.ammo === ammo - (weapon === '主炮' ? 1 : 0), 'Unexpected ammunition change');
            evidence.battleActions.push({ battle: battle.id, round: turn + 1, weapon });
            if (captureImages && firstBoss && turn === 0) {
                await wait(() => boot.battleView.playback.current?.weapon === 'main' && boot.battleView.playback.elapsed >= 370, 'H-07 cannon impact');
                const explosions = boot.battleView.sprites.filter(n => n.activeInHierarchy &&
                    n.getComponent(cc.Sprite)?.spriteFrame?.texture === boot.assets.textures['battle-effects']);
                ensure(explosions.length === 1, 'Expected a real cannon effect in the native renderer');
                evidence.cannonExplosions.push({ battle: battle.id, round: turn + 1, visible: explosions.length });
                await capture('h07-cannon-hit');
            }
            emit('跳过演出', overlay());
        }
        ensure(snapshot().battle?.outcome === 'victory', 'Encounter did not finish in victory: ' + battle.id);
        if (firstBoss || bounty) await checkpoint(firstBoss ? 'h07-victory' : 'rivetjaw-victory');
        const gold = bag().money, experience = hero().actor.experience;
        emit('结束战斗，返回地图', overlay());
        ensure(!snapshot().battle && same(hero().position, at) && snapshot().ecs.entities.length === 3, 'Battle failed to restore exploration');
        ensure(bag().money === gold && hero().actor.experience === experience, 'Victory rewards repeated on return');
    };
    const provision = async ({investigate,travel}) => {
        const ledger=evidence.townEconomy={openingGold:bag().money,receipts:[]};
        ensure(snapshot().rewards['bounty.r01.rivetjaw']==='claimed','Need earned bounty before town operations');
        const copies = id => bag().items.filter(i=>i.templateId===id).length;
        const trade = (label,id,delta,price) => {
            const balance=bag().money,quantity=copies(id),seq=snapshot().commandSequence;
            selectOffer(label);
            ensure(snapshot().commandSequence===seq+1 && bag().money===balance-price && copies(id)===quantity+delta,
                'Wrong shop transaction for '+label);
            ledger.receipts.push({label,price,quantity:copies(id),balance:bag().money});
        };
        const equipmentMenu = async () => {
            closeField(); await tap('KeyI',73);
            ensure(panel() && labelText(panel(),'PanelTitle')==='队伍整备','I did not open the equipment screen');
        };
        const rifle='item.r01.carbine',vest='item.r01.vest';
        await investigate('facility.r01.equipment');
        selectOption('购买');
        trade('旧式卡宾枪 70G',rifle,1,70);
        trade('旧式卡宾枪 70G',rifle,1,70);
        emit('FieldClose',panel());selectOption('出售');
        trade('旧式卡宾枪 35G',rifle,-1,-35);
        emit('FieldClose',panel());selectOption('购买');
        trade('防护背心 50G',vest,1,50);
        await equipmentMenu();
        for (const [slot,id,caption] of [['weapon',rifle,'装备旧式卡宾枪'],['armor',vest,'装备防护背心']]) {
            const held=bag().items.find(i=>i.templateId===id),funds=bag().money;
            selectOption(caption);
            ensure(held && hero().actor[slot]===id && bag().equippedIds[slot]===held.instanceId &&
                !bag().items.some(i=>i.instanceId===held.instanceId) && bag().money===funds,'Incorrect equipped item identity in '+slot);
        }
        ensure(labelText(panel(),'PanelBody').includes('旧式卡宾枪 / 防护背心'),'Equipment display omits bought and fitted items');
        await capture('equipped-protagonist');
        await investigate('facility.r01.tools');
        selectOption('购买');
        trade('应急包 20G','item.heal',1,20);
        await investigate('facility.r01.vehicle');
        selectOption('购买');
        trade('备用炮弹箱 24G','item.shells',1,24);
        emit('FieldClose',panel());
        selectOption('维修');
        const initial=tank().vehicle,funds=bag().money;
        const upgradeCost=100+(initial.armorUpgrade||0)*60;
        selectOffer('强化底盘 '+upgradeCost+'G');
        ensure(tank().vehicle.armorUpgrade===(initial.armorUpgrade||0)+1 && tank().vehicle.maxSp<initial.maxSp &&
            tank().vehicle.sp===initial.sp && tank().vehicle.ammo===initial.ammo && bag().money===funds-upgradeCost,
            'Chassis upgrade changed supplies or added no load');
        ledger.receipts.push({label:'强化底盘',price:upgradeCost,balance:bag().money});
        const quote=findOption('维修受损战车部件'), repairPrice=Math.ceil(((tank().vehicle.wear||0) +
            Object.values(tank().vehicle.partDamage || {}).reduce((total,condition)=>total+(condition==='broken' ? 20 : 8),0))/2);
        const quoted=quote.getComponent(cc.Label).string;
        const quoteIndex=Number(quote.name.replace('FieldOption',''));
        for (let index=0; index<quoteIndex; index++) await tap('ArrowDown',40);
        const detail=labelText(panel(),'CounterDetail');
        ensure(quoted.includes(repairPrice+'G') && detail.includes('维修车损'),'Vehicle repair quote does not match its condition');
        ledger.repairQuote={label:quoted,detail}; await capture('workshop-quote');
        const parked=tank().position;
        await travel(p=>p.x===parked.x&&p.y===parked.y);
        await equipmentMenu();
        const ammunition=tank().vehicle.ammo,boxes=copies('item.shells'),balance=bag().money;
        const capacity=Number(labelText(panel(),'PanelBody').match(/弹 \d+\/(\d+)/)?.[1]);
        ensure(ammunition<capacity,'The equipped cannon must have room for more shells');
        selectOption('备用炮弹箱 ×');
        ensure(tank().vehicle.ammo===Math.min(capacity,ammunition+4) && copies('item.shells')===boxes-1 && bag().money===balance,
            'Using a purchased shell box must consume one box and refill up to four shells');
        ledger.ammunition={before:ammunition,after:tank().vehicle.ammo};
        await investigate('facility.r01.vehicle-equipment');
        selectOption('购买');
        const stock = panel().children.filter(node => node.name.startsWith('FieldOption'))
            .map(node => node.getComponent(cc.Label).string).join(' ');
        ensure(stock.includes('长管主炮') && stock.includes('增载发动机') && !stock.includes('炮弹箱'),'Vehicle gear stock is incorrect');
        if (bag().money >= 180) trade('增载发动机 180G','part.r01.cargo_engine',1,180);
        await investigate('facility.r01.bar');
        selectOption('打听消息'); selectOption('问北边的路');
        ensure(interaction() && labelText(interaction(),'InteractionBody').includes('旧桥'),'Bar should open the road-rumor dialogue');
        await tap('KeyE',69);
        ensure(panel() && labelText(panel(),'PanelTitle').includes('东岸酒吧'),'Bar menu should return after the rumor');
        ledger.closingGold=bag().money; ledger.equippedIds=bag().equippedIds;
        ensure(ledger.openingGold-ledger.receipts.reduce((total,r)=>total+r.price,0)===ledger.closingGold,'Town ledger does not balance');
        evidence.menuChecks.push('bought-and-equipped-human-gear','sold-spare-gun','bought-field-supplies',
            'upgraded-chassis','verified-repair-quote','used-purchased-shell-box','vehicle-equipment-counter','bar-rumor');
        await checkpoint('post-bounty-outfit');
        closeField();
    };
    await walkChapter({ snapshot, hero, tank, bag, maps: boot.assets.content.maps, findRoute: navigation.findRoute,
        send, fight, stable, checkpoint, install, survey, provision });
    ensure(evidence.passages.some(p=>p.from==='r01_factory' && p.to==='r01_world') &&
        evidence.passages.some(p=>p.from==='r01_world' && p.to==='r01_town') &&
        evidence.passages.some(p=>p.from==='r01_town' && p.to==='r01_world'),'Missing factory or town arrival checks');
    for (const key of ['father','vehicle','guild','equipment','tools','home-2']) {
        const id = 'r01_town_room_' + key, mode = key === 'vehicle' ? 'drive' : 'walk';
        ensure(evidence.passages.some(p=>p.from==='r01_town' && p.to===id && p.mode===mode) &&
            evidence.passages.some(p=>p.from===id && p.to==='r01_town' && p.mode===mode),
            'Missing walk-in/return through the ' + key + ' doorway');
    }
    evidence.menuChecks.push('town-room-round-trips');
    closeField();
    ensure(evidence.battleActions.some(a => a.weapon === '20mm机关炮'), 'Road battles did not exercise the recovered gun');
    ensure(cc.director.getScene().name === 'Town_RustRiver', 'Town should use its own native scene');
    emit('地图 M', boot.exploration);
    ensure(active(active(boot.node, 'FieldPanel'), 'MapSurvey'), 'Region map did not produce a map widget');
    await capture('town-map'); emit('FieldClose', active(boot.node, 'FieldPanel'));
    evidence.menuChecks.push('region-map', 'story-vehicle-battle', 'guild-payout');
    const sourcePosition = { ...hero().position };
    const geometry = await System.import('chunks:///_virtual/MapDefinition.ts');
    const town = boot.assets.content.maps.r01_town;
    const step = [['east',1,0],['west',-1,0],['north',0,-1],['south',0,1]].find(([,dx,dy]) => {
        const p = { x: sourcePosition.x + dx, y: sourcePosition.y + dy };
        return geometry.passable(town, p, 'walk') && !geometry.portalAt(town,p);
    });
    ensure(step, 'No reachable save/load walk cell');
    emit('Menu保存'); const saved = cc.sys.localStorage.getItem('mmw.cocos.v1'), savedSnapshot = JSON.parse(saved);
    const oldApp = getApp(); await send({ type: 'Move', direction: step[0] });
    ensure(!same(hero().position, sourcePosition), 'Post-save movement failed');
    emit('Menu读取'); await wait(() => getApp() !== oldApp && !getBoot().loading && !getApp().scenes.busy, 'native save menu restore');
    ensure(same(snapshot(), savedSnapshot), 'Native load menu did not restore the exact exploration snapshot');
    ensure(bag().money===evidence.townEconomy.closingGold && same(bag().equippedIds,evidence.townEconomy.equippedIds) &&
        hero().actor.weapon==='item.r01.carbine' && hero().actor.armor==='item.r01.vest' && tank().vehicle.armorUpgrade===1 &&
        tank().vehicle.ammo===evidence.townEconomy.ammunition.after,'Reload did not retain post-bounty purchases and equipment');
    evidence.menuChecks.push('restored-post-bounty-equipment-and-ledger');
    evidence.menuChecks.push('exact-save-move-load'); mark('save-restored');
    await send({ type: 'Move', direction: step[0] }); emit('Menu保存');
    ensure(cc.sys.localStorage.getItem('mmw.cocos.v1.backup') === saved, 'Saving did not retain the previous native slot');
    const beforeBackup = getApp(); emit('Menu备份');
    await wait(() => getApp() !== beforeBackup && !getBoot().loading && !getApp().scenes.busy, 'native backup menu restore');
    ensure(same(snapshot(), savedSnapshot), 'Backup menu did not restore the previous save');
    evidence.menuChecks.push('backup-save-restore');
    const beforeBad = getApp(), beforeBadSnapshot = snapshot();
    cc.sys.localStorage.setItem('mmw.cocos.v1', '{broken'); emit('Menu读取'); await pause();
    ensure(getApp() === beforeBad && same(snapshot(), beforeBadSnapshot), 'Malformed native save destroyed active progress');
    ensure(getBoot().status.string.includes('当前进度已保留'), 'Failed native load did not show progress preservation');
    evidence.menuChecks.push('corrupt-save-preserves-current-game');
    // Repair only the isolated test storage; gameplay remains exclusively command-driven.
    cc.sys.localStorage.setItem('mmw.cocos.v1', saved);
    mark('bad-save-preserved');
    const streaming = evidence.worldStreaming;
    ensure(streaming.loaded > 0 && streaming.released > 0 &&
        streaming.fileReads > 0 && streaming.fileReads < Object.keys(manifest.chunks).length && streaming.leaseReleases > 0,
        'The native route must read individual world files on demand and release old leases');
    evidence.finalSnapshot = snapshot(); evidence.finalScene = cc.director.getScene().name;
    return evidence;
}

(async () => {
    fs.mkdirSync(output, { recursive: true });
    if (JSON.parse(fs.readFileSync(path.join(engine, 'package.json'), 'utf8')).version !== '3.8.8') throw Error('Creator 3.8.8 is required.');
    const inputs = ['main.js', 'jsb-adapter/web-adapter.js', 'assets/main/index.js'];
    for (const file of inputs) assert.ok(fs.existsSync(path.join(data, file)), `Run the Creator Windows resource build first: ${file}`);
    report.generatedInputs = inputs.map(file => ({ file, sha256: hash(path.join(data, file)) }));
    for (const port of [5086, 6086]) await requireFree(port);
    runDir = fs.mkdtempSync(path.join(output, nativeExe ? 'native-exe-smoke-' : 'simulator-smoke-'));
    writable = path.join(runDir, 'writable'); fs.mkdirSync(writable);
    consoleLog = path.join(runDir, 'console.log'); fs.writeFileSync(consoleLog, '');
    const processLog = path.join(runDir, 'process.log'), fd = fs.openSync(processLog, 'w');
    let executable = simulator, args = ['-workdir', data, '-writable-path', writable, '-resolution', '1280x720', '-console', 'disable', '-write-debug-log', path.join(runDir, 'engine.log')];
    let expectedWritable = writable;
    if (nativeExe) {
        assert.ok(fs.existsSync(nativeExe), 'The supplied native executable does not exist');
        const name = `MMWNativeSmoke_${path.basename(runDir).replace(/[^a-zA-Z0-9_]/g, '_')}_${process.pid}`;
        executableLink = path.join(path.dirname(nativeExe), `${name}.exe`);
        // Same binary, same resource directory; only its unique name changes the native save namespace.
        fs.linkSync(nativeExe, executableLink);
        assert.equal(hash(executableLink), hash(nativeExe));
        appDataLink = path.join(process.env.LOCALAPPDATA, name);
        assert.ok(!fs.existsSync(appDataLink), 'Native smoke storage namespace must be new');
        fs.symlinkSync(writable, appDataLink, 'junction');
        executable = executableLink; args = []; expectedWritable = appDataLink;
    }
    report.executable = nativeExe || simulator; report.launchedExecutable = executable; report.executableSha256 = hash(executable);
    report.runDirectory = runDir; report.writableDirectory = writable; report.logs = { process: processLog, protocolConsole: consoleLog, engine: path.join(runDir, 'engine.log') };
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    child = spawn(executable, args, { cwd: nativeExe ? path.dirname(nativeExe) : data, env, windowsHide: true, stdio: ['ignore', fd, fd] }); fs.closeSync(fd);
    child.once('error', error => { report.spawnError = error.message; }); report.pid = child.pid;
    console.log(`Cocos native smoke started: ${report.mode}, PID ${child.pid}, ${runDir}`);
    const port = nativeExe ? 6086 : 5086, url = await debugUrl(port), call = await connect(url);
    report.debugPort = port;
    await call('Runtime.enable');
    const result = await call('Runtime.evaluate', { expression: `(${exercise.toString()})(${JSON.stringify(expectedWritable.replace(/\\/g, '/') + '/')},${process.argv.includes('--capture')},(${walkFirstChapter.toString()}))`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    report.game = result.result?.value; assert.ok(report.game?.native, 'No actual native game result was returned');
    assert.equal(report.game.engineVersion, '3.8.8', 'The running JSB engine must be Creator 3.8.8');
    assert.equal(report.game.loadedFiles?.length, report.generatedInputs.length, 'Native runtime must identify every loaded game input');
    report.loadedInputs = report.generatedInputs.map(expected => {
        const loaded = report.game.loadedFiles.find(item => item.file === expected.file);
        assert.ok(loaded?.resolvedPath, 'Native runtime did not identify its loaded resource: ' + expected.file);
        const resolvedPath = fs.realpathSync(loaded.resolvedPath);
        const sha256 = hash(resolvedPath);
        return { file: expected.file, resolvedPath, sha256, expectedPath: path.join(data, expected.file),
            expectedSha256: expected.sha256, matchesExpected: sha256 === expected.sha256 };
    });
    for (const input of report.loadedInputs) assert.ok(input.matchesExpected,
        `Native executable loaded stale resources: ${input.resolvedPath}; synchronize the Windows Resources directory with a Creator make before verification.`);
    report.loadedInputsMatchExport = true;
    assert.equal(fs.realpathSync(report.game.writablePath), fs.realpathSync(writable), 'Native save database must be isolated');
    assert.ok(fs.existsSync(path.join(writable, 'jsb.sqlite')), 'Native sqlite save medium was not created in the isolated directory');
    report.nativeSaveDatabase = path.join(writable, 'jsb.sqlite');
    const events = fs.readFileSync(consoleLog, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
    report.runtimeExceptions = events.filter(event => event.method === 'Runtime.exceptionThrown');
    assert.equal(report.runtimeExceptions.length, 0, 'Native runtime emitted an uncaught exception');
    for (const input of report.generatedInputs) assert.equal(hash(path.join(data, input.file)), input.sha256, 'Verification must not rewrite generated game modules');
    report.generatedInputsUnchanged = true;
    report.passed = true;
    console.log(`Native JSB smoke passed: ${report.game.checkpoints.length} scene checkpoints; ${report.game.menuChecks.join(', ')}.`);
})().catch(error => {
    report.error = error.stack || String(error); console.error(report.error); process.exitCode = 1;
}).finally(async () => {
    report.cleanup = {};
    try {
        socket?.close();
        if (child && child.exitCode === null && child.signalCode === null) {
            const stopped = new Promise(resolve => child.once('exit', resolve)); child.kill();
            await Promise.race([stopped, sleep(5000)]);
        }
        report.cleanup.testProcessStopped = !child || child.exitCode !== null || child.signalCode !== null;
        assert.ok(report.cleanup.testProcessStopped, 'The owned native test process did not stop');
        if (executableLink && fs.existsSync(executableLink)) fs.unlinkSync(executableLink);
        if (appDataLink && fs.existsSync(appDataLink)) {
            assert.ok(fs.lstatSync(appDataLink).isSymbolicLink());
            assert.equal(fs.realpathSync(appDataLink), fs.realpathSync(writable)); fs.unlinkSync(appDataLink);
        }
        report.cleanup.executableAliasRemoved = !executableLink || !fs.existsSync(executableLink);
        report.cleanup.saveJunctionRemoved = !appDataLink || !fs.existsSync(appDataLink);
    } catch (error) {
        report.passed = false; report.cleanup.error = String(error); console.error(error); process.exitCode = 1;
    }
    report.finishedAt = new Date().toISOString();
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, nativeExe ? 'native-smoke.json' : 'simulator-smoke.json'), JSON.stringify(report, null, 2) + '\n');
    // Keep the requested current report explicit about which binary actually ran.
    if (!nativeExe) fs.writeFileSync(path.join(output, 'native-smoke.json'), JSON.stringify(report, null, 2) + '\n');
});
