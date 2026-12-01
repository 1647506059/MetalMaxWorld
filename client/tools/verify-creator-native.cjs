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
        const timer = setTimeout(() => { pending.delete(id); reject(Error(`Native protocol timed out: ${method}`)); }, 120000);
        pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
}

// This function runs inside the unmodified generated game's V8 context.
async function exercise(expectedWritable, captureImages) {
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
        engineVersion: cc.ENGINE_VERSION || cc.VERSION, checkpoints: [], commands: {}, battleActions: [], menuChecks: [], captures: [], cannonExplosions: [] };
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
    const send = command => {
        const result = getApp().send(command);
        ensure(result.ok, `Player command rejected ${command.type}: ${result.error}`);
        evidence.commands[command.type] = (evidence.commands[command.type] || 0) + 1;
        return result;
    };
    const emit = (name, parent = boot.node) => {
        const node = parent.getChildByName(name); ensure(node && node.activeInHierarchy, 'Missing active Cocos control: ' + name);
        node.emit(cc.Node.EventType.TOUCH_END);
    };
    const selectCommand = (label, preferredIndex = 0) => {
        const overlay=boot.node.getChildByName('BattleOverlay');
        if(label==='主炮'||label==='个人武器') {
            emit('攻击',overlay);emit(label,overlay);
            const units=snapshot().ecs.entities.filter(e=>e.components.battleUnit?.side==='enemy');
            const index=units[preferredIndex]?.components.battleUnit.hp>0?preferredIndex:units.findIndex(e=>e.components.battleUnit.hp>0);
            const selectedId=units[index].components.battleUnit.unitId, events=[];
            const unsubscribe=getApp().subscribe((_, emitted)=>events.push(...emitted));
            try { emit(`Enemy${index}`,overlay.getChildByName('Battlefield')); } finally { unsubscribe(); }
            ensure(events.some(e=>e.type==='BattleActionResolved'&&e.data.actorId==='actor.protagonist'&&e.data.targetId===selectedId),'Attack must use the explicitly chosen enemy');
        } else if(label==='应急包'||label==='维修包') { emit('道具',overlay);emit(label,overlay); }
        else { emit(label,overlay);emit(label==='防御'?'确认防御':'确认逃跑',overlay); }
    };
    const clearRoadBattle = async () => {
        if(!snapshot().battle)return;
        const at={...hero().position};evidence.roadEncounters=(evidence.roadEncounters||0)+1;
        for(let i=0;i<120&&snapshot().battle?.phase==='command';i++) {
            emit('跳过演出',boot.node.getChildByName('BattleOverlay'));
            selectCommand('个人武器');
            await pause();
        }
        ensure(snapshot().battle?.outcome==='victory','Road battle must reach a real victory');
        emit('跳过演出',boot.node.getChildByName('BattleOverlay'));
        emit('结束战斗，返回地图',boot.node.getChildByName('BattleOverlay'));
        ensure(!snapshot().battle&&hero().position.x===at.x&&hero().position.y===at.y,'Road battle must return to its source cell');
    };
    const route = async (goal, fightOnRoad = false) => {
        const s = snapshot(), h = hero(s);
        const path = navigation.findRoute(boot.assets.content.maps[s.map.mapId], h.position, goal, h.driver.mode);
        for (const direction of path) {
            if (snapshot().battle) { if(fightOnRoad)await clearRoadBattle();else return; }
            send({ type: 'Move', direction });
            if (snapshot().pending || getApp().scenes.busy) { await stable(); return; }
        }
    };
    ensure(cc.director.getScene().name === 'World_R01', 'World scene was not launched');
    ensure(snapshot().map.mapId === 'r01_world' && !snapshot().flags.R01_HOME, 'Fresh test must begin at the factory');
    mark('factory-exit');
    const mapScaleModule=await System.import('chunks:///_virtual/MapScale.ts');
    ensure(mapScaleModule.MAP_MOVE_REPEAT_SECONDS===0.28,'World movement must repeat at 280ms per tile');
    evidence.movementRepeatMs=280;
    ensure(boot.assets.tank.version==='tank.fc.original.1','Native game must load the original FC tank pixels');
    evidence.activeTankVersion=boot.assets.tank.version;
    evidence.tankMapProjection='original FC direction and pose lookup';
    if (captureImages) {
        const mapView = cc.director.getScene().getComponentInChildren(presenterModule.V1MapPresenter);
        const mapSize=mapView.vehicle.getComponent(cc.UITransform).contentSize;
        ensure(mapSize.width===32&&mapSize.height===32,'World tank must display at one 32px tile');
        evidence.worldTankSize={width:mapSize.width,height:mapSize.height};
        const heroSize=mapView.actor.getComponent(cc.UITransform).contentSize;
        const tileSize=mapView.tiles[0][0].getComponent(cc.UITransform).contentSize;
        ensure(heroSize.width===tileSize.width&&heroSize.height===tileSize.height&&mapSize.width===tileSize.width,'Hero, vehicle and map cells must share the FC 1:1 ratio');
        evidence.mapProportions={originalCellPixels:16,displayScale:2,tile:{width:tileSize.width,height:tileSize.height},hero:{width:heroSize.width,height:heroSize.height},tank:{width:mapSize.width,height:mapSize.height}};
        const firstStep = navigation.findRoute(boot.assets.content.maps.r01_world, hero().position, p => p.x === 65 && p.y === 51, 'drive')[0];
        ensure(firstStep, 'No driving route for animation check');
        const visual = () => { const r=mapView.vehicle.getComponent(cc.Sprite).spriteFrame.rect;
            return {rect:[r.x,r.y,r.width,r.height],y:mapView.vehicle.position.y,clock:mapView.trackClock}; };
        await wait(() => !!mapView.vehicle.getComponent(cc.Sprite).spriteFrame, 'initial source tank frame');
        const pad=boot.exploration.getChildByName(`Move${firstStep}`);ensure(pad?.activeInHierarchy,'Missing native driving control');
        const heading={north:'up',east:'right',south:'down',west:'left'}[firstStep];
        const phases=boot.assets.tank.animations[`${heading}.drive`].frames.map(key=>{
            const r=boot.assets.tank.frames[key].frame;return JSON.stringify([r.x,r.y,r.w,r.h]);
        });
        const first = visual();await capture('world-drive-a');
        const travelFrom={...hero().position};
        pad.emit(cc.Node.EventType.TOUCH_START);
        const travelTo={...hero().position};
        await wait(()=>{const point=mapView.movement.tank.sample(mapView.clock);
            return (point.x!==travelFrom.x||point.y!==travelFrom.y)&&(point.x!==travelTo.x||point.y!==travelTo.y);},'intermediate smooth tank position');
        const intermediate=mapView.movement.tank.sample(mapView.clock);
        ensure(hero().position.x===travelTo.x&&hero().position.y===travelTo.y,'Render interpolation must not rewrite the committed tile position');
        ensure(!!mapView.viewport.getComponent(cc.Mask),'Smooth map viewport must clip its extra border tiles');
        evidence.smoothMapMovement={from:travelFrom,to:travelTo,intermediate,viewportClipped:true,
            pooledColumns:33,pooledRows:19,renderDoesNotChangeWorld:true};
        await capture('world-move-midpoint');
        await wait(() => mapView.trackClock>0&&JSON.stringify(visual().rect)===phases[1]&&visual().y===first.y+2, 'moving source tread frame and suspension',60);
        const second = visual();await capture('world-drive-b');pad.emit(cc.Node.EventType.TOUCH_CANCEL);
        ensure(second.clock-first.clock>=200,'Tank source pose changed before the new 200ms display interval');
        evidence.mapMotionRate=0.5;evidence.tankPoseIntervalMs=200;
        const authoritative = JSON.stringify(snapshot());
        ensure(second.y-first.y===2, 'Driving tank must have a visible 2px suspension lift: '+JSON.stringify({first,second}));
        await wait(() => mapView.clock-mapView.movedAt>=340, 'parked suspension');
        const parked = visual();await new Promise(resolve=>setTimeout(resolve,160));const still = visual();
        ensure(JSON.stringify(parked)===JSON.stringify(still), 'Parked tank continued animating');
        ensure(parked.y===first.y, 'Parked suspension did not settle');
        ensure(JSON.stringify(snapshot())===authoritative, 'Settling animation changed authoritative world state');
        send({type:'ChangeTravelMode',mode:'walk'});
        await new Promise(resolve=>setTimeout(resolve,120));const onFoot=visual();
        ensure(onFoot.clock===parked.clock&&JSON.stringify(onFoot.rect)===JSON.stringify(parked.rect), 'Leaving the vehicle restarted the treads');
        ensure(mapView.actor.position.x===mapView.vehicle.position.x&&mapView.actor.position.y===mapView.vehicle.position.y,'Disembarked hero and vehicle must share a cell anchor');
        const footStep=navigation.findRoute(boot.assets.content.maps.r01_world,hero().position,p=>p.x===65&&p.y===51,'walk')[0];
        const parkedPosition={...hero().position},walkStart=mapView.walkClock;send({type:'Move',direction:footStep});
        await wait(()=>mapView.walkClock-walkStart>=240,'slower walking frame');
        const walkHeading={north:'up',east:'right',south:'down',west:'left'}[footStep];
        const expectedWalk=boot.assets.hero.frames[boot.assets.hero.animations[`escape.${walkHeading}.walk`].frames[1]].frame;
        const actualWalk=mapView.actor.getComponent(cc.Sprite).spriteFrame.rect;
        ensure(actualWalk.x===expectedWalk.x&&actualWalk.y===expectedWalk.y,'Walking must reach its second pose after 240ms, not race through it');
        evidence.walkPoseIntervalMs=240;
        await capture('world-original-proportions');
        send({type:'Move',direction:{north:'south',east:'west',south:'north',west:'east'}[footStep]});
        ensure(hero().position.x===parkedPosition.x&&hero().position.y===parkedPosition.y,'Scale preview must return to the parked vehicle');
        send({type:'ChangeTravelMode',mode:'drive'});
        evidence.drivingAnimation={first,second,parked,onFoot,sourceFrameChanged:true,suspensionPixels:2,parkedStable:true,animationDidNotChangeWorld:true};
        await capture('world-parked');
    }
    await route(p => p.x === 65 && p.y === 51, true);
    await clearRoadBattle();
    ensure(evidence.roadEncounters>0,'The main road must encounter before home');
    ensure(snapshot().map.mapId === 'r01_town' && snapshot().flags.R01_FATHER_NEWS, 'Town entry must follow the townsperson event');
    ensure(cc.director.getScene().name === 'Town_RustRiver', 'Town must use a separate real Cocos scene');
    const father = boot.assets.content.maps.r01_town.objects.find(o => o.id === 'facility.r01.father');
    await route(p => p.x >= father.x - 1 && p.x <= father.x + 1 && p.y >= father.y - 1 && p.y <= father.y + 1);
    send({ type: 'Interact', objectId: father.id });
    ensure(snapshot().flags.R01_HOME && hero().actor.hp === hero().actor.maxHp && tank().vehicle.sp === tank().vehicle.maxSp && tank().vehicle.ammo === 12, 'Father rest must restore HP/SP and 12 cannon rounds');
    if(captureImages) {
        const mapView = cc.director.getScene().getComponentInChildren(presenterModule.V1MapPresenter);
        const geometry=await System.import('chunks:///_virtual/MapDefinition.ts'),map=boot.assets.content.maps.r01_town;
        const turns=[['north',0,-1,'up'],['east',1,0,'right'],['south',0,1,'down'],['west',-1,0,'left']];
        const origin={...hero().position};
        await route(p=>Math.abs(p.x-origin.x)+Math.abs(p.y-origin.y)<=6
            &&turns.every(([,dx,dy])=>geometry.passable(map,{x:p.x+dx,y:p.y+dy},'drive')));
        await wait(()=>!mapView.movement.hero.moving&&!mapView.movement.tank.moving,'safe map arrival');
        evidence.tankHeadings=[];
        for(const [direction,dx,dy,heading] of turns){
            const before={...hero().position};send({type:'Move',direction});
            ensure(hero().position.x===before.x+dx&&hero().position.y===before.y+dy,'Tank heading check must use real movement');
            const expected=boot.assets.tank.animations[`${heading}.drive`].frames.map(key=>boot.assets.tank.frames[key].frame);
            await wait(()=>{const rect=mapView.vehicle.getComponent(cc.Sprite).spriteFrame.rect;return expected.some(frame=>rect.x===frame.x&&rect.y===frame.y);},`native tank ${heading} frame`);
            await wait(()=>!mapView.movement.hero.moving&&!mapView.movement.tank.moving,`tank ${heading} arrival`);
            await capture(`original-map-${heading}`);evidence.tankHeadings.push(heading);
            send({type:'Move',direction:{north:'south',east:'west',south:'north',west:'east'}[direction]});
            ensure(hero().position.x===before.x&&hero().position.y===before.y,'Heading check must return to its safe origin');
            await wait(()=>!mapView.movement.hero.moving&&!mapView.movement.tank.moving,'heading return arrival');
        }
    }
    mark('father-rest');
    emit('Menu保存');
    ensure(cc.sys.localStorage.getItem('mmw.cocos.v1'), 'Native save menu did not persist a snapshot');
    evidence.menuChecks.push('save-after-home');
    await route(p => p.x === 20 && p.y === 27);
    ensure(snapshot().map.mapId === 'r01_world' && cc.director.getScene().name === 'World_R01', 'Town exit did not return to the real world scene');
    await route(p => p.x === 70 && p.y === 42);
    for (let i = 0; i < 160 && !snapshot().battle; i++) send({ type: 'Move', direction: i % 2 ? 'west' : 'east' });
    ensure(snapshot().battle, 'Successful wilderness movement did not trigger an encounter');
    const sourcePosition = JSON.parse(JSON.stringify(hero().position)), startingAmmo = tank().vehicle.ammo;
    mark('random-encounter');
    const overlay = boot.node.getChildByName('BattleOverlay');
    ensure(overlay?.activeInHierarchy, 'Cocos battle overlay is inactive');
    if(captureImages){
        const playbackModule=await System.import('chunks:///_virtual/BattlePlayback.ts');
        ensure(playbackModule.BATTLE_INTRO_MS===1800,'Tank entry must slow to 1800ms');
        evidence.tankEntryDurationMs=playbackModule.BATTLE_INTRO_MS;
        const tankNode=()=>boot.battleView.sprites.find(node=>node.activeInHierarchy&&node.getComponent(cc.Sprite)?.spriteFrame?.texture===boot.assets.textures['tank-battle-atlas']);
        await wait(()=>!!tankNode()&&boot.battleView.playback.intro>700&&boot.battleView.playback.intro<=1100,'tank entering battlefield');
        const from=tankNode().position.x;await capture('battle-entry');
        await wait(()=>!boot.battleView.playback.busy,'tank entry complete');
        const to=tankNode().position.x;ensure(from>to,'Tank entry must move from the right into its battle slot');
        evidence.tankEntry={from,to,completed:true};
    }
    await wait(() => !boot.battleView.playback.busy, 'battle introduction');
    await capture('battle-command');
    const enemies = snapshot().ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy');
    const targetIndex = enemies.length > 1 ? 1 : 0;
    const battlefield = overlay.getChildByName('Battlefield');
    ensure(battlefield?.activeInHierarchy, 'Cocos battlefield is inactive');
    ensure(boot.battleView.log.string==='','Fresh battle action records must be empty');
    const menuSequence=snapshot().commandSequence;
    emit('攻击',overlay);await capture('battle-weapon-menu');emit('主炮',overlay);
    ensure(snapshot().commandSequence===menuSequence,'Opening weapon/target menus must not spend a turn');
    ensure(boot.battleView.menu.page==='targets'&&boot.battleView.context.string.includes(enemies[targetIndex].components.battleUnit.name),'Target submenu must list enemy names in information');
    await capture('battle-target-menu');emit('返回',overlay);emit('返回',overlay);
    ensure(snapshot().commandSequence===menuSequence&&boot.battleView.log.string==='','Cancelling a submenu must preserve turn and empty records');
    ensure(boot.battleView.texts.every(label=>!label.node.activeInHierarchy),'Battlefield must not show names, health bars or floating labels');
    ensure(/主角 HP.*归途 SP/.test(boot.battleView.status.string),'Information window must contain party health');
    ensure(!overlay.getChildByName('PartyHeading')&&!!overlay.getChildByName('InformationHeading'),'Battle UI must use two windows');
    evidence.twoPanelBattleUI=true;evidence.emptyInitialActionLog=true;evidence.nestedMenusSpendNoTurn=true;
    const battleSceneModule=await System.import('chunks:///_virtual/BattleScene.ts');
    const selectedPlan=battleSceneModule.composeBattleScene(boot.assets,snapshot(),boot.battleView.playback,boot.battleView.clock,boot.battleView.target);
    ensure(selectedPlan.over.length===0,'Selected monsters must have no floating head/tail target dots');
    ensure(selectedPlan.under.length===2&&selectedPlan.under.every(shape=>shape.x>600),'Monster shadows must be removed while tank contact stays intact');
    evidence.monsterShadowsDisabled=true;evidence.targetDotsDisabled=true;
    await capture('monster-selected-clean');
    const action = async label => {
        await wait(() => !boot.battleView.playback.busy, 'battle action queue');
        if (label === '主炮' && evidence.cannonExplosions.length === 1) emit('闪烁', overlay);
        const before = snapshot(); selectCommand(label,targetIndex);
        ensure(snapshot().tick > before.tick, 'Cocos battle control did not issue a legal player command: ' + label);
        evidence.battleActions.push(label);
        if (captureImages && label === '防御' && snapshot().battle.log.some(line => line.includes('未能击穿装甲'))) {
            await wait(() => boot.battleView.playback.current?.kind === 'attack' && !boot.battleView.playback.current.miss
                && boot.battleView.playback.current.damage === 0 && boot.battleView.playback.elapsed >= 350, 'visible armor block');
            await capture('armor-blocked');
        }
        if (captureImages && label === '主炮') {
            await wait(() => boot.battleView.playback.current?.weapon === 'main' && boot.battleView.playback.elapsed >= 400, 'visible cannon hit');
            const cue=boot.battleView.playback.current;
            const explosions=boot.battleView.sprites.filter(node=>node.activeInHierarchy&&node.getComponent(cc.Sprite)?.spriteFrame?.texture===boot.assets.textures['battle-effects']);
            ensure(explosions.length===1, 'Every fired cannon round needs its own visible explosion');
            ensure(boot.battleView.texts.every(label=>!label.node.activeInHierarchy),'Cannon impact must not create floating names or damage text');
            ensure(boot.battleView.log.string.includes(cue.text),'Cannon outcome must appear in the battle log');
            evidence.cannonExplosions.push({round:snapshot().battle.round,miss:cue.miss,defeated:cue.defeated,flashingDisabled:boot.battleView.playback.reducedMotion,visible:explosions.length});
            await capture(evidence.cannonExplosions.length===1?'cannon-hit':`cannon-shot-${evidence.cannonExplosions.length}`);
        }
        await wait(() => !boot.battleView.playback.busy, 'battle animation completion');
    };
    const previousSave = cc.sys.localStorage.getItem('mmw.cocos.v1');
    emit('Menu保存'); ensure(cc.sys.localStorage.getItem('mmw.cocos.v1') === previousSave, 'Battle save must not overwrite stable exploration');
    evidence.menuChecks.push('battle-save-rejected');
    await action('防御'); ensure(tank().vehicle.ammo === startingAmmo, 'Defending consumed ammunition');
    if (tank().vehicle.sp < tank().vehicle.maxSp) await action('维修包');
    else {
        ensure(snapshot().battle.log.some(line => line.includes('未能击穿装甲')), 'Undamaged tank must report blocked weak attacks');
        emit('道具',overlay);
        const repairIndex=boot.battleView.controls.findIndex(node=>node.name==='维修包');
        ensure(!boot.battleView.available[repairIndex], 'Full armor must disable the repair control');
        await capture('battle-item-menu');emit('返回',overlay);
        evidence.menuChecks.push('weak-attacks-blocked-no-repair-needed');
    }
    await action('主炮'); ensure(tank().vehicle.ammo === startingAmmo - 1, 'Cannon control did not consume one round');
    if (snapshot().battle.phase === 'command') { await action('个人武器'); ensure(tank().vehicle.ammo === startingAmmo - 1, 'Personal weapon consumed cannon ammunition'); }
    for (let i = 0; i < 60 && snapshot().battle.phase === 'command'; i++) {
        if (hero().actor.hp < 35 && bag().items.some(item => item.templateId === 'item.heal')) await action('应急包');
        else await action(tank().vehicle.ammo ? '主炮' : '个人武器');
    }
    ensure(snapshot().battle.outcome === 'victory', 'The actual native battle did not reach victory');
    if(captureImages)ensure(evidence.cannonExplosions.length>=2&&evidence.cannonExplosions.some(c=>c.flashingDisabled), 'Native check must include repeated cannon shots and flashing disabled');
    mark('victory-result');
    await capture('battle-victory');
    const victoryGold = bag().money, victoryExperience = hero().actor.experience;
    await wait(()=>!snapshot().battle,'automatic return after victory settlement');
    evidence.victoryAutoReturn=true;
    ensure(same(hero().position, sourcePosition) && snapshot().map.safeDistance === 6, 'Victory did not return to the exact encounter position with grace');
    ensure(bag().money === victoryGold && hero().actor.experience === victoryExperience && snapshot().ecs.entities.length === 3, 'Finishing battle changed rewards or retained temporary enemies');
    mark('victory-return');
    await capture('world-after-victory');
    emit('Menu保存'); const saved = cc.sys.localStorage.getItem('mmw.cocos.v1'), savedSnapshot = JSON.parse(saved);
    const oldApp = getApp(); send({ type: 'Move', direction: 'east' });
    ensure(!same(hero().position, sourcePosition), 'Post-save movement failed');
    emit('Menu读取'); await wait(() => getApp() !== oldApp && !getBoot().loading && !getApp().scenes.busy, 'native save menu restore');
    ensure(same(snapshot(), savedSnapshot), 'Native load menu did not restore the exact exploration snapshot');
    evidence.menuChecks.push('exact-save-move-load'); mark('save-restored');
    send({ type: 'Move', direction: 'east' }); emit('Menu保存');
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
    const result = await call('Runtime.evaluate', { expression: `(${exercise.toString()})(${JSON.stringify(expectedWritable.replace(/\\/g, '/') + '/')},${process.argv.includes('--capture')})`, awaitPromise: true, returnByValue: true });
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
