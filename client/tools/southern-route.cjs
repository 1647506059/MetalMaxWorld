'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const layerNames = ['Ground', 'Roads', 'Structures', 'Decor', 'Occlusion'];

// Town and room geometry is authored in the four South*.tmj sources. All GIDs come from
// wasteland_r01_field.tsj. Port uses water 696–699 and bridge ends 65/67, timber
// facade 797–805 with door 806, and steel facade 817–825 with door 826. Clinic
// uses adobe facade 807–815 and door 816. SouthWarehouse uses steel walls 852–863
// and garage floor 763. SouthWard uses adobe walls 840–851, tiled floor 761,
// and checker floor 760 to mark the spray zone. Counters and storage use 770–784.
// The two supply chests use 783 (town) and 773 (ward), the same collision tiles
// used by the earlier rooms. World entrance sign 2108 is from overworld_fc.tsj.
const approach = { x:64, y:102, facing:'south' };
const arrival = { x:64, y:101 };

function resident(id,label,x,y,npcX=x,npcY=y-1) {
    return { id,label,x,y,width:1,height:1,kind:'facility',resident:{ x:npcX,y:npcY } };
}
function site(id,label,x,y,text) {
    return { id,label,x,y,text,width:1,height:1,kind:'landmark' };
}
function bounty(id,label,x,y,table) {
    return { id,label,x,y,width:1,height:1,kind:'visible-enemy',
        encounterTableId:'encounter.bounty.'+table,backgroundKey:table==='stretcher'?'battle.bg.r01.factory':'battle.bg.r01.scrapyard' };
}
function area(x,y,width,height) {
    return { x,y,width,height };
}
function within(p,bounds) {
    return p.x>=bounds.x && p.x<bounds.x+bounds.width && p.y>=bounds.y && p.y<bounds.y+bounds.height;
}
function objectGate(x,y,requiresFlag,text) {
    return { ...area(x,y,1,1),requiresFlag,text };
}
function mapFromTiled(root,atlas,id,title,file,objects,footpaths=[],walkOnly=false) {
    const source = JSON.parse(readFileSync(join(root,'assets/maps/r01_fc',file),'utf8'));
    const {width,height,tilewidth,tileheight} = source;
    const layers = source.layers.map(({name,data})=>({name,data}));
    if (!Number.isInteger(width) || !Number.isInteger(height) || tilewidth!==32 || tileheight!==32 ||
        source.tilesets.length!==1 || source.tilesets[0].source!=='wasteland_r01_field.tsj' ||
        source.tilesets[0].firstgid!==1 || layers.length!==layerNames.length ||
        layers.some((layer,i)=>layer.name!==layerNames[i] || layer.data.length!==width*height)) {
        throw new Error('Invalid southern Tiled map '+file);
    }
    const walk = Array(width*height).fill(0), drive = walk.slice();
    for (const {name,data} of layers) for (const [i,gid] of data.entries()) {
        if (!gid) continue;
        const tile = atlas.get(gid);
        if (!tile) throw new Error('Unknown southern map tile '+gid+' in '+file+'/'+name);
        if (tile.collision === true) {
            walk[i] = Number(tile.walk===true);
            drive[i] = Number(tile.drive===true && !walkOnly
                && !footpaths.some(zone=>within({x:i%width,y:Math.floor(i/width)},zone)));
        }
    }
    const map = {id,title,sceneKey:walkOnly?'Town_Interior':'Town_RustRiver',width,height,tileSize:tilewidth,
        vehicleFootprint:1,walk,drive,objects,spawns:{},portals:[],encounterZones:[],gates:[]};
    const view = {width,height,originX:0,originY:0,atlas:'town',firstGid:1,layers};
    const checked = new Set();
    for (const object of objects) {
        if (checked.has(object.id)) throw new Error('Duplicate southern object '+id+'/'+object.id);
        checked.add(object.id);
        if (object.resident && (!passable(map,object,'walk') || !passable(map,object.resident,'walk'))) {
            throw new Error('Blocked southern counter '+id+'/'+object.id);
        }
    }
    return {map,view};
}
function passable(map,point,mode) {
    const x=point.x-(map.originX||0),y=point.y-(map.originY||0);
    return Number.isInteger(x) && Number.isInteger(y) && x>=0 && x<map.width && y>=0 && y<map.height
        && map[mode][y*map.width+x]===1;
}
function addDoorway(source,door,spawn,other,requiresMode,options={}) {
    const {route,width=1,height=1,alternates=[],...fields} = options;
    const suffix = route ? '.'+route : '';
    const spawnSuffix = route ? '_'+route : '';
    const id='portal.'+source.id+'.to.'+other.id+suffix;
    const returnSpawnId='from_'+other.id+spawnSuffix;
    const targetSpawnId='from_'+source.id+spawnSuffix;
    const mode=requiresMode || 'drive';
    const trigger=area(door.x,door.y,width,height);
    const doorCells=Array.from({length:width*height},(_,i)=>({x:door.x+i%width,y:door.y+Math.floor(i/width)}));
    const landings=[spawn,...alternates];
    const existingSpawn=source.spawns[returnSpawnId];
    if ([...doorCells,...landings].some(p=>!passable(source,p,'walk') || !passable(source,p,mode)
        || source.portals.some(portal=>within(p,portal.trigger || area(portal.x,portal.y,1,1))))
        || landings.some(p=>within(p,trigger))
        || Object.values(source.spawns).some(p=>within(p,trigger))
        || source.portals.some(portal=>portal.id===id)
        || existingSpawn && (existingSpawn.x!==spawn.x || existingSpawn.y!==spawn.y || existingSpawn.facing!==spawn.facing)) {
        throw new Error('Blocked or duplicate southern doorway '+id);
    }
    source.spawns[returnSpawnId]=spawn;
    const alternateSpawnIds = alternates.map((point,index)=>{
        const key = '_arrival_'+(index+1);
        source.spawns[returnSpawnId+key] = point;
        return targetSpawnId+key;
    });
    const modeText = requiresMode==='walk' ? '车停在外面，下车步行进入。' : '这里是载车渡船，请从旁边的步行栈桥过河。';
    source.portals.push({id,...door,trigger,returnSpawnId,targetSpawnId,
        targetMapId:other.id,animate:true,...(requiresMode&&{requiresMode,blockedText:modeText}),
        ...(alternateSpawnIds.length&&{alternateSpawnIds}),...fields});
}
function connect(a,aDoor,aSpawn,b,bDoor,bSpawn,requiresMode) {
    addDoorway(a,aDoor,aSpawn,b,requiresMode);
    addDoorway(b,bDoor,bSpawn,a,requiresMode);
    // On-foot exits give way to an outdoor vehicle parked at the doorway.
    if (requiresMode==='walk') {
        const exit=b.portals.at(-1);
        exit.alternateSpawnIds = [-1,1].flatMap(dx=>{
            const side={...aSpawn,x:aSpawn.x+dx};
            if (!passable(a,side,'walk') || a.portals.some(p=>within(side,p.trigger || area(p.x,p.y,1,1)))) return [];
            const spawnId='from_'+b.id+(dx<0?'_west':'_east');
            a.spawns[spawnId]=side;
            return [spawnId];
        });
        if (!exit.alternateSpawnIds.length) throw new Error('Missing walk exit clearance at '+b.id);
    }
}

function sign(id,label,x,y,text) {
    return {...site(id,label,x,y,text),fieldAction:'sign',labelAnchor:{x,y}};
}

function addSideEncounter(map,name,bounds,background) {
    const region = map.id.split('_')[0];
    map.encounterRules = {minSteps:4,maxSteps:10,chance:0.22,graceSteps:6};
    map.encounterZones.push({id:'zone.'+region+'.'+name,...bounds,enabled:true,
        tableId:'encounter.'+region+'.'+name,backgroundKey:'battle.bg.r01.'+background});
}

function addLockRoute(root,atlas,clinic) {
    const fareText='人票 8G，车票 120G。排水后车票 40G，回程免费。';
    const lock = mapFromTiled(root,atlas,'r09_lock','旧船闸','SouthLock.tmj',[
        resident('npc.r09.lockman','闸工',4,7),
        {...site('site.r09.valve','侧阀',16,4,'先扳侧阀压住返涌，再查看闸边的排水泵。'),requiresMode:'walk'},
        {...site('site.r09.pump','排水泵',16,6,'下车查看排水泵。排水以后，闸顶大道和废船舱都会开放。'),requiresMode:'walk'},
        {...site('site.r09.winch','绞盘',14,5,'下车查看绞盘。把它修好，北面的渡船才能开。'),requiresMode:'walk'},
        bounty('enemy.r09.drill','逆流钻',16,2,'drill'),
        sign('sign.r09.lock.clinic','白垒镇',2,11,'沿路向西返回白垒镇。往北去渡船和闸顶，免费盐滩在最东边。'),
        sign('sign.r09.lock.ferry_walk','步行渡船',8,5,'北面单格木栈桥是步行渡船。'+fareText),
        sign('sign.r09.lock.ferry_drive','战车渡船',11,5,'北面双格栈桥是战车渡船。'+fareText),
        sign('sign.r09.lock.controls','闸务设施',15,7,'下车查看前方的侧阀、排水泵与绞盘。排水让闸顶通车，修绞盘让渡船开航。'),
        sign('sign.r09.lock.causeway','闸顶大道',20,6,'沿双栏大道向北，排水后可步行或驾车直达盐渡。'),
        sign('sign.r09.lock.saltflats','盐滩绕道',25,8,'沿东侧沙脊向北绕过船闸，不用排水，也不用买票。'),
        sign('sign.r09.lock.hold','废船舱',7,13,'排水后从旁边的铁门步行进舱。车可停在门口。'),
    ],[area(9,0,1,5),area(16,4,1,1)]);
    const salt = mapFromTiled(root,atlas,'r09_salt','盐渡镇','SaltFerry.tmj',[
        resident('npc.r09.ferryman','船工',8,12),
        resident('npc.r09.master','站长',13,9),
        site('site.r09.roster','接力簿',15,8,'站长把河谷与高地两班车的接力簿贴在这里。'),
        {...resident('facility.r01.inn','盐渡旅店',7,9),fieldAction:'rest'},
        resident('facility.r01.equipment','盐渡人物装备',4,7),
        resident('facility.r01.vehicle-equipment','盐渡战车店',21,8),
        site('site.r09.chain','锚链',6,14,'断锚横在西边泊位。从泊位边缘能看清拖锚兽。'),
        bounty('enemy.r09.anchor','盐渡拖锚兽',5,16,'anchor'),
        sign('sign.r09.salt.ferry_walk','步行渡船',8,14,'南面单格木栈桥是步行渡船。'+fareText),
        sign('sign.r09.salt.ferry_drive','战车渡船',14,14,'南面双格栈桥是战车渡船。'+fareText),
        sign('sign.r09.salt.causeway','闸顶大道',20,14,'排水后沿双栏大道向南，可步行或驾车回旧船闸。'),
        sign('sign.r09.salt.saltflats','盐滩绕道',25,12,'从最东边的沙脊向南回船闸，步行、驾车都免费。'),
        sign('sign.r09.salt.bridge','桥腹镇',1,8,'走镇子西口下河谷，去桥腹镇。'),
        sign('sign.r09.salt.wind','风井镇',28,8,'走镇子东口上高地，去风井镇。'),
    ],[area(4,6,1,3),area(9,14,1,5)]);
    salt.map.gates.push(objectGate(5,16,'SALT_ANCHOR_CLEAR','拖锚兽堵住了短栈桥。朝南按 E 迎战。'));
    const hold = mapFromTiled(root,atlas,'r09_hold','废船舱','LockHold.tmj',[
    ],[],true);

    clinic.objects.push(sign('sign.r09.clinic.lock','旧船闸',22,7,'沿东边的缺口去旧船闸。那边有渡船、闸顶大道和免费的盐滩绕路。'));
    const clinicArrival = {x:22,y:8,facing:'west'};
    const lockArrival = {x:1,y:12,facing:'east'};
    addDoorway(clinic,{x:23,y:8},clinicArrival,lock.map,undefined,{height:2,alternates:[{...clinicArrival,y:9}]});
    addDoorway(lock.map,{x:0,y:12},lockArrival,clinic,undefined,{height:2,alternates:[{...lockArrival,y:13}]});
    // Arrivals face away from the paired deck. Only occupied landings use the backup bays.
    for (const [route,x,width,mode] of [['ferry_walk',9,1,'walk'],['ferry_drive',12,2,'drive']]) {
        const ferry = {fareKind:'ferry'};
        const lockFerry = {x,y:1,facing:'south'};
        const saltFerry = {x,y:17,facing:'north'};
        const lockAlternates = [{...lockFerry,y:2},{...lockFerry,y:3}];
        const saltAlternates = [{...saltFerry,y:16},{...saltFerry,y:15}];
        const laneText = mode==='walk' ? '人票走单格栈桥。' : '车票走双格栈桥。';
        addDoorway(lock.map,{x,y:0},lockFerry,salt.map,mode,{
            ...ferry,route,width,alternates:lockAlternates,requiresFlag:'SALT_WINCH',
            blockedText:laneText+'渡船开航前要下车修好绞盘，也可以走东边盐滩。',
        });
        addDoorway(salt.map,{x,y:18},saltFerry,lock.map,mode,{...ferry,route,width,alternates:saltAlternates});
    }
    for (const [route,x] of [['causeway',18],['saltflats',26]]) {
        const south = {x,y:1,facing:'south'};
        const north = {x,y:17,facing:'north'};
        addDoorway(lock.map,{x,y:0},south,salt.map,undefined,{route,width:2,alternates:[{...south,x:x+1}]});
        addDoorway(salt.map,{x,y:18},north,lock.map,undefined,{route,width:2,alternates:[{...north,x:x+1}]});
    }
    const gateText='闸顶大道仍封闭。排水后可通行，也可走东边的盐滩绕道。';
    for (const [map,y] of [[lock.map,2],[salt.map,16]]) {
        map.gates.push({...area(18,y,2,1),requiresFlag:'LOCK_DRAINED',text:gateText});
    }
    connect(lock.map,{x:6,y:12},{x:6,y:13,facing:'south'},hold.map,{x:6,y:10},{x:6,y:9,facing:'north'},'walk');
    lock.map.gates.push(objectGate(6,12,'LOCK_DRAINED','舱口还泡在水里，排水后再下车进入。'));
    addSideEncounter(lock.map,'shore',area(22,14,4,4),'forest');
    return [lock,salt,hold];
}

function addForkRoute(root,atlas,salt) {
    const bridge = mapFromTiled(root,atlas,'r10_bridge','桥腹镇','BridgeTown.tmj',[
        resident('facility.r01.equipment','桥腹人物装备',7,16),
        resident('facility.r01.vehicle-equipment','桥腹战车店',23,16),
        {...resident('facility.r01.inn','桥腹旅店',11,16),fieldAction:'rest'},
        resident('npc.r10.keeper','水尺看守',13,14),
        {...site('site.r10.sluice','闸轮',20,11,'下车扳动闸轮，泄掉检修道上的水。'),requiresMode:'walk'},
        bounty('enemy.r10.rivets','桥墩钉群',24,12,'rivets'),
        sign('sign.r10.bridge.salt','盐渡镇',26,14,'从东口可返回盐渡镇。'),
        sign('sign.r10.bridge.west','西桥',6,11,'西侧旧桥可直接过渠。'),
        sign('sign.r10.bridge.east','检修桥',18,12,'闸轮放水后，东侧的检修桥和北岸机房可以通行。'),
        sign('sign.r10.bridge.vault','桥下机房',17,5,'机房门在北侧，放水后下车进入。'),
    ]);
    const wind = mapFromTiled(root,atlas,'r10_wind','风井镇','WindWell.tmj',[
        resident('facility.r01.equipment','风井人物装备',6,5),
        resident('facility.r01.vehicle-equipment','风井战车店',20,5),
        {...resident('facility.r01.inn','风井旅店',12,5),fieldAction:'rest'},
        resident('npc.r10.porter','向导脚夫',7,15),
        {...site('site.r10.tracks','相反车辙',17,15,'下车仔细看，两道车辙在井旁分向两边。'),requiresMode:'walk'},
        {...site('site.r10.platform','旧站台',14,12,'旧井正北三格，夹在两块石头中间。'),buried:true,requiresMode:'walk'},
        bounty('enemy.r10.brood','沙钟母虫',10,11,'brood'),
        sign('sign.r10.wind.salt','盐渡镇',2,14,'从西口下高地，回盐渡镇。'),
        sign('sign.r10.wind.ramp','盘坡道',23,11,'东面的盘坡道通向坡上三家店，步行开车都能走。'),
        sign('sign.r10.wind.cut','旧站坡道',16,12,'把井北的旧站台挖出来，正中坡道就能通车。'),
    ]);
    const vault = mapFromTiled(root,atlas,'r10_vault','桥下机房','BridgeVault.tmj',[
    ],[],true);

    const westSalt = {x:1,y:9,facing:'east'};
    const eastSalt = {x:28,y:9,facing:'west'};
    const bridgeArrival = {x:27,y:15,facing:'west'};
    const windArrival = {x:1,y:15,facing:'east'};
    addDoorway(salt,{x:0,y:9},westSalt,bridge.map,undefined,{height:2,alternates:[{...westSalt,y:10}]});
    addDoorway(bridge.map,{x:28,y:15},bridgeArrival,salt,undefined,{height:2,alternates:[{...bridgeArrival,y:16}]});
    addDoorway(salt,{x:29,y:9},eastSalt,wind.map,undefined,{height:2,alternates:[{...eastSalt,y:10}]});
    addDoorway(wind.map,{x:0,y:15},windArrival,salt,undefined,{height:2,alternates:[{...windArrival,y:16}]});

    const vaultEntrance = {x:15,y:4};
    const vaultReturn = {x:15,y:5,facing:'south'};
    connect(bridge.map,vaultEntrance,vaultReturn,vault.map,{x:6,y:10},{x:6,y:9,facing:'north'},'walk');
    bridge.map.portals.at(-1).requiresFlag = 'BRIDGE_DRAINED';
    bridge.map.gates.push(
        objectGate(19,9,'BRIDGE_DRAINED','检修桥还没打开。请在南岸下车转动闸轮，或者走西桥。'),
        objectGate(20,9,'BRIDGE_DRAINED','检修桥还没打开。请在南岸下车转动闸轮，或者走西桥。'),
        objectGate(vaultEntrance.x,vaultEntrance.y,'BRIDGE_DRAINED','机房门仍然被水压顶住。请在南岸下车转动闸轮。'),
    );
    const rampClosed = '掩埋的站台堵住了坡道。可以调查井北，或先走东边的盘坡道。';
    for (const x of [13,14]) wind.map.gates.push(objectGate(x,8,'WIND_STATION',rampClosed));

    for (const [map,key,x,y] of [
        [salt,'salt.bridge',0,9],[salt,'salt.wind',28,9],
        [bridge.map,'bridge.salt',27,15],[wind.map,'wind.salt',0,15],
    ]) {
        (map.safeZones ??= []).push({id:'arrival.r10.'+key,...area(x,y,2,2),reason:'town-gate',excludeRandomEncounters:true});
    }
    return [bridge,wind,vault];
}

function addFallsRoute(root,atlas,bridge,wind) {
    const inspect = (id,label,x,y,text) => ({...site(id,label,x,y,text),requiresMode:'walk'});
    const falls = mapFromTiled(root,atlas,'r11_falls','鸣瀑镇','FallsTown.tmj',[
        resident('facility.r01.equipment','鸣瀑人物装备',6,17),
        {...resident('facility.r01.inn','鸣瀑旅店',10,17),fieldAction:'rest'},
        resident('facility.r01.vehicle-equipment','鸣瀑战车店',23,18),
        resident('npc.r11.crane','吊车工',16,12),
        {...resident('npc.r11.wheel','获救的司机',19,12),unlockFlag:'FALLS_PEOPLE'},
        {...resident('npc.r11.medic','押车的司机',21,12),unlockFlag:'FALLS_PEOPLE'},
        {...resident('npc.r11.driver','闻岬',20,14),leaveFlag:'FALLS_KEY'},
        inspect('site.r11.lure','上台诱饵铃',20,5,'平台栏杆上挂着一口诱饵铃，铃绳垂到河面上。'),
        inspect('site.r11.truck','事故药车',23,12,'药车卡在南岸。驾驶座旁挂着一本维修记录。'),
        bounty('enemy.r11.scythe','悬索镰',22,5,'scythe'),
        sign('sign.r11.falls.bridge','桥腹镇',26,14,'沿车道向东返回桥腹镇。'),
        sign('sign.r11.falls.coal','炭林南口',1,4,'西口通往炭林南口，从南口东岔还能绕到塔集。'),
        sign('sign.r11.falls.winch','绞盘与悬索桥',15,12,'下车找绞盘旁的吊车工。过悬索桥去北岸上平台。'),
    ],[area(19,11,1,1),area(21,11,1,1)]);
    const tower = mapFromTiled(root,atlas,'r11_tower','塔集','TowerMarket.tmj',[
        resident('facility.r01.equipment','塔集人物装备',6,8),
        {...resident('facility.r01.inn','塔集旅店',9,15),fieldAction:'rest'},
        resident('facility.r01.vehicle-equipment','塔集战车店',22,8),
        resident('npc.r11.radio','报务员',12,10),
        inspect('site.r11.paper','签收单',17,9,'两份签收单压在报务台旁，上面有相同的收货人。'),
        bounty('enemy.r11.echo','伪报机',22,11,'echo'),
        sign('sign.r11.tower.wind','风井镇',2,14,'沿车道向西返回风井镇。'),
        sign('sign.r11.tower.coal','炭林南口',27,4,'东口通往炭林南口，从南口西岔还能绕到鸣瀑镇。'),
        sign('sign.r11.tower.radio','旧中继塔',15,10,'把车停在塔门外，步行从正门入塔。'),
    ]);
    const coal = mapFromTiled(root,atlas,'r12_coal','炭林南口','CoalSouth.tmj',[
        sign('sign.r12.coal.falls','鸣瀑镇',3,12,'从西南岔口回鸣瀑镇。从东南岔口去塔集。'),
        sign('sign.r12.coal.tower','塔集',24,12,'从东南岔口回塔集。从西南岔口去鸣瀑镇。'),
        sign('sign.r12.coal.fire','林道',13,6,'北边林道可通往炭林镇。遇山火封路，先找消防员，或到西口走废水渠。'),
        sign('sign.r12.coal.canal','废水渠',2,7,'在西口停车，下车沿废水渠进入炭林镇。'),
        resident('npc.r12.fireman','消防员',10,7),
        inspect('site.r12.fire','接水口',12,5,'路旁有个消炎栓接口，正对着北路的火线。'),
    ]);
    const radio1 = mapFromTiled(root,atlas,'r11_radio1','旧塔一层','RadioTower1.tmj',[
        inspect('site.r11.list','发车牌',6,3,'发车牌挂在一层报站台后。'),
        sign('sign.r11.radio1.up','上二层',5,1,'走西边楼梯上二层。'),
    ],[],true);
    const radio2 = mapFromTiled(root,atlas,'r11_radio2','旧塔二层','RadioTower2.tmj',[
        inspect('site.r11.voice','应答机',6,4,'这台应答机还在重复播送到站号。'),
        sign('sign.r11.radio2.up','上三层',5,1,'走西边楼梯上三层。'),
        sign('sign.r11.radio2.down','下一层',7,1,'走东边楼梯回一层。'),
    ],[],true);
    const radio3 = mapFromTiled(root,atlas,'r11_radio3','旧塔三层','RadioTower3.tmj',[
        inspect('site.r11.beacon','假信标',6,4,'架在窗前的信标借用了旧塔的线路。'),
        sign('sign.r11.radio3.down','下二层',7,1,'走东边楼梯回二层。'),
    ],[],true);

    bridge.objects.push(sign('sign.r10.bridge.falls','鸣瀑镇',2,14,'沿南岸车道向西去鸣瀑镇。'));
    wind.objects.push(sign('sign.r10.wind.tower','塔集',26,14,'沿车道向东上高地，去塔集。'));
    for (const [source,target,x,y,spawnX,spawnY,facing] of [
        [bridge,falls.map,0,15,1,15,'east'],
        [falls.map,bridge,28,15,27,15,'west'],
        [wind,tower.map,28,15,27,15,'west'],
        [tower.map,wind,0,15,1,15,'east'],
        [falls.map,coal.map,0,5,1,5,'east'],
        [coal.map,falls.map,4,14,4,13,'north'],
        [tower.map,coal.map,28,5,27,5,'west'],
        [coal.map,tower.map,22,14,22,13,'north'],
    ]) {
        const southGate = facing==='north';
        const spawn = {x:spawnX,y:spawnY,facing};
        const alternate = southGate ? {...spawn,x:spawnX+1} : {...spawn,y:spawnY+1};
        const dimensions = southGate ? {width:2} : {height:2};
        addDoorway(source,{x,y},spawn,target,undefined,{...dimensions,alternates:[alternate]});
        (source.safeZones ??= []).push({
            id:'arrival.'+source.id+'.'+target.id,...area(Math.min(x,spawnX),Math.min(y,spawnY),2,2),
            reason:'town-gate',excludeRandomEncounters:true,
        });
    }
    connect(tower.map,{x:14,y:8},{x:14,y:9,facing:'south'},radio1.map,{x:6,y:10},{x:6,y:9,facing:'north'},'walk');
    for (const [lower,upper] of [[radio1.map,radio2.map],[radio2.map,radio3.map]]) {
        connect(lower,{x:3,y:2},{x:3,y:3,facing:'south'},upper,{x:9,y:2},{x:9,y:3,facing:'south'},'walk');
    }
    return [falls,tower,coal,radio1,radio2,radio3];
}

function addCoalRoute(root,atlas,coal) {
    const inspect = (id,label,x,y,text) => ({...site(id,label,x,y,text),requiresMode:'walk'});
    const town = mapFromTiled(root,atlas,'r12_town','炭林镇','CoalTown.tmj',[
        resident('facility.r01.equipment','炭林人物装备',6,12),
        resident('facility.r01.vehicle-equipment','炭林战车装备',23,12),
        {...resident('facility.r01.inn','炭林旅店',6,6),fieldAction:'rest'},
        resident('npc.r12.forester','林场巡护员',19,10),
        {...bounty('enemy.r12.furnace','喷炉车',22,14,'furnace'),backgroundKey:'battle.bg.r01.forest'},
        sign('sign.r12.town.road','炭林南口',13,18,'南边林道通往炭林南口。山火封路时可从镇西走废水渠。'),
        sign('sign.r12.town.canal','废水渠',2,13,'从镇西下到废水渠，可步行返回炭林南口。'),
        sign('sign.r12.town.lab','炭林研究所',16,10,'研究所设在镇北的塔里。把车停在塔门外，步行进入。'),
        sign('sign.r12.town.gravel','砾关北口',26,2,'沿车库东侧的灰石路绕到镇北，可去砾关。'),
    ]);
    const canal = mapFromTiled(root,atlas,'r12_canal','废水渠','CoalCanal.tmj',[
        inspect('site.r12.valve','水闸',8,5,'手轮连着废水渠的分流闸。'),
    ],[],true);
    const lab = mapFromTiled(root,atlas,'r12_lab','炭林研究所','CoalLab.tmj',[
        resident('npc.r12.scholar','研究员',5,8),
        inspect('site.r12.manual','机房手册',7,4,'机房手册摊在桌上，书边夹着一张管路图。'),
        inspect('site.r12.lens','观测镜',12,4,'观测镜的镜座还在，旁边刻着对焦刻度。'),
    ],[],true);
    const greenhouse = mapFromTiled(root,atlas,'r12_greenhouse','玻璃温室','CoalGreenhouse.tmj',[
        inspect('site.r12.shade','遮光板',4,4,'遮光板滑轨能从过道上操作。'),
        {...bounty('enemy.r12.pupa','玻璃蛹',11,4,'pupa'),requiresMode:'walk',backgroundKey:'battle.bg.r01.factory'},
    ],[],true);

    const roadClosed = '山火封住了林道。先找南口的消防员，或走西边的废水渠。';
    for (const [source,target,y,arrivalY,facing,gateY] of [
        [coal,town.map,0,1,'south',5],
        [town.map,coal,20,19,'north',20],
    ]) {
        const spawn = {x:14,y:arrivalY,facing};
        addDoorway(source,{x:14,y},spawn,target,undefined,{
            width:2,alternates:[{...spawn,x:15}],requiresFlag:'COAL_CLEARED',blockedText:roadClosed,
        });
        for (const x of [14,15]) source.gates.push(objectGate(x,gateY,'COAL_CLEARED',roadClosed));
    }

    // A vehicle may park on the approach. Returning on foot leaves room next to it.
    for (const [outdoors,doorY,inside,insideY,facing] of [
        [coal,8,{x:4,y:12},11,'north'],
        [town.map,14,{x:12,y:0},1,'south'],
    ]) {
        addDoorway(outdoors,{x:0,y:doorY},{x:1,y:doorY,facing:'east'},canal.map,'walk',{
            blockedText:'车停在渠口，下车进入废水渠。',
            alternates:[{x:1,y:doorY-1,facing:'east'},{x:1,y:doorY+1,facing:'east'}],
        });
        addDoorway(canal.map,inside,{...inside,y:insideY,facing},outdoors,'walk',{
            alternates:[{...inside,x:inside.x+1,y:insideY,facing}],
        });
    }
    connect(town.map,{x:14,y:8},{x:14,y:9,facing:'south'},lab.map,{x:8,y:12},{x:8,y:11,facing:'north'},'walk');
    connect(lab.map,{x:8,y:0},{x:8,y:1,facing:'south'},greenhouse.map,{x:8,y:12},{x:8,y:11,facing:'north'},'walk');
    addSideEncounter(coal,'firebreak',area(20,3,3,2),'forest');
    markSafeSpawnCells([coal,town.map,canal.map,lab.map,greenhouse.map]);
    return [town,canal,lab,greenhouse];
}

function markSafeSpawnCells(maps) {
    for (const map of maps) {
        const safeZones = map.safeZones ??= [];
        for (const [id,spawn] of Object.entries(map.spawns)) {
            if (safeZones.some(zone=>within(spawn,zone))) continue;
            safeZones.push({
                id:'arrival.'+map.id+'.'+id,...area(spawn.x,spawn.y,1,1),reason:'town-gate',excludeRandomEncounters:true,
            });
        }
    }
}

function addGravelRoute(root,atlas,coalTown) {
    const inspect = (id,label,x,y,text) => ({...site(id,label,x,y,text),requiresMode:'walk'});
    const pass = mapFromTiled(root,atlas,'r13_pass','砾关','GravelPass.tmj',[
        {...resident('facility.r01.inn','砾关旅店',5,17),fieldAction:'rest'},
        resident('facility.r01.equipment','砾关人物装备',6,10),
        resident('facility.r01.vehicle-equipment','砾关战车店',23,17),
        resident('npc.r13.marshal','整备员',10,12),
        bounty('enemy.r13.cutter','履带闸刀',22,11,'cutter'),
        sign('sign.r13.pass.coal','炭林镇',13,20,'沿南门回炭林镇。'),
        sign('sign.r13.pass.ramp','检修坡',2,13,'在西边坡口停车，步行下去可到分区电闸和货道绞盘。'),
        sign('sign.r13.pass.main','北门',13,6,'北门通向北线货场。到检修坡切断北门供电，闸板会抬起。'),
        sign('sign.r13.pass.freight','重车道',27,7,'东边的重车道也通北线货场。用检修坡的绞盘收起路障。'),
    ]);
    const ramp = mapFromTiled(root,atlas,'r13_ramp','砾关检修坡','GravelRamp.tmj',[
        inspect('site.r13.power','分区电闸',5,4,'左边的分区电闸控制北门和闸刀的拦车臂。'),
        inspect('site.r13.freight','货道绞盘',11,4,'右边的绞盘连着重车道的路障。'),
    ],[],true);
    const yard = mapFromTiled(root,atlas,'r13_yard','北线货场','NorthYard.tmj',[
        resident('facility.r01.vehicle-equipment','北线补给场',20,17),
        resident('npc.r13.dispatch','调度员',11,13),
        bounty('enemy.r13.train','末班货列',23,6,'train'),
        inspect('site.r13.support','分线闸',5,6,'这道分线闸控制货列侧轨。'),
        sign('sign.r13.yard.transfer','地下转运所',4,17,'西南台阶通往地下转运所。把车停在台阶南侧。'),
        sign('sign.r13.yard.main','砾关北门',13,20,'从南面经砾关北门回镇。'),
        sign('sign.r13.yard.freight','砾关重车道',2,11,'从西边走重车道可回砾关。'),
        sign('sign.r13.yard.hub','中枢外站',13,2,'北端通车道可去中枢外站。'),
    ]);
    const transfer = mapFromTiled(root,atlas,'r13_transfer','地下转运所','NorthTransfer.tmj',[
        {...resident('npc.r13.wei','闻苇',9,7),unlockFlag:'GRAVEL_AWAKE'},
        inspect('site.r13.wake','唤醒台',9,4,'唤醒台连着编号属于闻苇的舱位。'),
        inspect('site.r13.release','同车舱门',12,4,'三处舱号拴在同一块车签上。旁边有手动开门的控制台。'),
    ],[],true);
    const hub = mapFromTiled(root,atlas,'r13_hub','中枢外站','NorthHubOuter.tmj',[
        inspect('site.r13.record','值班录音',4,5,'录音机接在报站扬声器上，磁带停在最后一段。'),
        sign('sign.r13.hub.inner','中枢正门',10,2,'北面的双格车道通往北线中枢。向南可回北线货场。'),
        inspect('site.r14.coolant','冷却口',3,7,'西墙内的冷却管在震动，机台下方有一道检修通道。'),
        sign('sign.r14.hub.coolant','冷却检修道',2,10,'西墙的检修门只供步行通行。冷却口的控制机台在北面。'),
    ]);

    // Each two-lane roadway has the same forward and return clearance.
    const roads = [
        {
            first:[coalTown,{x:24,y:0},{x:24,y:1,facing:'south'}, {x:25,y:1,facing:'south'}],
            second:[pass.map,{x:14,y:21},{x:14,y:20,facing:'north'}, {x:15,y:20,facing:'north'}],
            options:{width:2},
        },
        {
            first:[pass.map,{x:14,y:0},{x:14,y:1,facing:'south'}, {x:15,y:1,facing:'south'}],
            second:[yard.map,{x:14,y:21},{x:14,y:20,facing:'north'}, {x:15,y:20,facing:'north'}],
            options:{route:'main',width:2,requiresFlag:'GRAVEL_POWER',
                blockedText:'北门供电还接通着。到砾关西边的检修坡断开分区电闸。'},
        },
        {
            first:[pass.map,{x:29,y:5},{x:28,y:5,facing:'west'}, {x:28,y:6,facing:'west'}],
            second:[yard.map,{x:0,y:12},{x:1,y:12,facing:'east'}, {x:1,y:13,facing:'east'}],
            options:{route:'freight',height:2,requiresFlag:'GRAVEL_FREIGHT',
                blockedText:'重车道还有路障。去检修坡扳动货道绞盘。'},
        },
        {
            first:[yard.map,{x:14,y:0},{x:14,y:1,facing:'south'}, {x:15,y:1,facing:'south'}],
            second:[hub.map,{x:7,y:12},{x:7,y:11,facing:'north'}, {x:8,y:11,facing:'north'}],
            options:{width:2},
        },
    ];
    for (const {first,second,options} of roads) {
        for (const [[source,door,spawn,alternate],[target]] of [[first,second],[second,first]]) {
            addDoorway(source,door,spawn,target,undefined,{...options,alternates:[alternate]});
        }
    }
    const [,mainRoad,freightRoad] = roads;
    for (const {options,cells} of [
        {options:mainRoad.options,cells:[[14,4],[15,4]]},
        {options:freightRoad.options,cells:[[29,5],[29,6]]},
    ]) {
        for (const [x,y] of cells) pass.map.gates.push(objectGate(x,y,options.requiresFlag,options.blockedText));
    }
    for (const [outdoor,door,spawn,spares,indoor,blockedText] of [
        [pass.map,{x:0,y:14},{x:1,y:14,facing:'east'},[{x:1,y:13,facing:'east'},{x:1,y:15,facing:'east'}],
            ramp.map,'车停在坡口，下车进入检修坡。'],
        [yard.map,{x:6,y:15},{x:6,y:16,facing:'south'},[{x:5,y:16,facing:'south'},{x:7,y:16,facing:'south'}],
            transfer.map,'把车停在台阶外，下车进入地下转运所。'],
    ]) {
        // Alternates on a portal refer to landings in its destination.
        addDoorway(outdoor,door,spawn,indoor,'walk',{blockedText});
        addDoorway(indoor,{x:8,y:12},{x:8,y:11,facing:'north'},outdoor,'walk');
        setReturnLandings(indoor.portals.at(-1),outdoor,spares);
    }
    markSafeSpawnCells([coalTown,pass.map,ramp.map,yard.map,transfer.map,hub.map]);
    addSideEncounter(yard.map,'siding',area(7,4,4,3),'scrapyard');
    return [pass,ramp,yard,transfer,hub];
}

function setReturnLandings(portal,destination,spares) {
    portal.alternateSpawnIds = spares.map((spare,index)=>{
        if (!passable(destination,spare,'walk') ||
            destination.portals.some(p=>within(spare,p.trigger || area(p.x,p.y,1,1)))) {
            throw new Error('Blocked southern return landing '+destination.id);
        }
        const id = portal.targetSpawnId+'_arrival_'+(index+1);
        destination.spawns[id] = spare;
        return id;
    });
}

function addHubRoute(root,atlas,outer) {
    const inspect = (id,label,x,y,text) => ({...site(id,label,x,y,text),requiresMode:'walk'});
    const coolant = mapFromTiled(root,atlas,'r14_coolant','冷却检修道','NorthHubCoolant.tmj',[
        inspect('site.r14.relay','断电继电器',8,6,'继电器仍在往总调度机输送备用电源。'),
        sign('sign.r14.coolant.core','中枢旁路',12,2,'北端的通道接到中枢侧面。'),
        sign('sign.r14.coolant.outer','中枢外站',6,10,'经南门返回中枢外站。'),
    ],[],true);
    const core = mapFromTiled(root,atlas,'r14_core','北线中枢','NorthHubCore.tmj',[
        inspect('site.r14.log','档案终端',7,14,'档案终端的屏幕上停着旧运输记录。'),
        {id:'enemy.r14.dispatcher',label:'总调度机',x:20,y:9,width:1,height:1,kind:'visible-enemy',
            encounterTableId:'encounter.r14.dispatcher',backgroundKey:'battle.bg.r01.factory'},
        inspect('site.r14.console','交接台',14,2,'交接台上的操作指令仍未生效。'),
        sign('sign.r14.core.console','交接台',13,7,'总调度机停机后，北侧门禁通往交接台。'),
        sign('sign.r14.core.coolant','冷却检修道',2,8,'西边的检修通道只供步行。'),
    ]);

    addDoorway(outer,{x:7,y:0},{x:7,y:1,facing:'south'},core.map,undefined,{
        width:2,alternates:[{x:8,y:1,facing:'south'}],
    });
    addDoorway(core.map,{x:14,y:21},{x:14,y:20,facing:'north'},outer,undefined,{
        width:2,alternates:[{x:15,y:20,facing:'north'}],
    });

    const closed = '检修门还未打开。请先查看外站西墙的冷却口。';
    for (const [outdoor,door,spawn,spares,indoorDoor,indoorSpawn,blockedText] of [
        [outer,{x:0,y:9},{x:1,y:9,facing:'east'},[{x:1,y:8,facing:'east'},{x:1,y:10,facing:'east'}],
            {x:7,y:12},{x:7,y:11,facing:'north'},'把车停在检修门外，下车步行进入。'],
        [core.map,{x:0,y:9},{x:1,y:9,facing:'east'},[{x:1,y:8,facing:'east'},{x:1,y:10,facing:'east'}],
            {x:11,y:0},{x:11,y:1,facing:'south'},'车过不了中枢侧面的检修门，请下车。'],
    ]) {
        const options = {requiresFlag:'HUB_COOLANT'};
        addDoorway(outdoor,door,spawn,coolant.map,'walk',{...options,blockedText});
        addDoorway(coolant.map,indoorDoor,indoorSpawn,outdoor,'walk',options);
        setReturnLandings(coolant.map.portals.at(-1),outdoor,spares);
        outdoor.gates.push(objectGate(door.x,door.y,'HUB_COOLANT',closed));
    }
    for (const x of [14,15]) {
        core.map.gates.push(objectGate(x,5,'HUB_CLEAR','通往交接台的门禁还由总调度机控制。'));
    }
    markSafeSpawnCells([outer,coolant.map,core.map]);
    return [coolant,core];
}

function addHubReturn(root,atlas,core,world,worldView) {
    const tunnel = mapFromTiled(root,atlas,'r14_tunnel','运输隧道','NorthHubReturnTunnel.tmj',[
        {...site('site.r14.ward','北岸留观室',18,8,'门上的编号和北岸实验室病房相同。'),requiresMode:'walk'},
        sign('sign.r14.tunnel.world','回收厂外',10,2,'往北出隧道，从北岸回收厂东南坡脚回到锈河地区。'),
        sign('sign.r14.tunnel.core','北线中枢',10,14,'南口返回北线中枢交接室。'),
    ]);
    const closed = '运输隧道仍封着。完成交接台上的选择后，返乡门才会开放。';
    const options = {width:2,requiresFlag:'HUB_CLOSED',blockedText:closed};
    const worldDoor = {x:43,y:39};
    const worldLanding = {x:43,y:40,facing:'south'};
    const adjacentLanding = {...worldLanding,x:44};
    const approach = area(worldDoor.x,worldDoor.y,2,2);
    if (world.objects.some(object=>object.x<approach.x+approach.width && object.x+object.width>approach.x &&
        object.y<approach.y+approach.height && object.y+object.height>approach.y)) {
        throw new Error('Hub return portal overlaps an existing world landmark');
    }
    addDoorway(core,{x:19,y:0},{x:19,y:1,facing:'south'},tunnel.map,undefined,{
        ...options,alternates:[{x:20,y:1,facing:'south'}],
    });
    addDoorway(tunnel.map,{x:12,y:16},{x:12,y:15,facing:'north'},core,undefined,{
        ...options,alternates:[{x:13,y:15,facing:'north'}],
    });
    addDoorway(tunnel.map,{x:12,y:0},{x:12,y:1,facing:'south'},world,undefined,{
        ...options,alternates:[{x:13,y:1,facing:'south'}],
    });
    // Only this mouth shares ordinary field tiles. Once visible it behaves like any two-lane portal.
    addDoorway(world,worldDoor,worldLanding,tunnel.map,undefined,{
        ...options,alternates:[adjacentLanding],unlockFlag:'HUB_CLOSED',
    });
    for (const x of [19,20]) core.gates.push(objectGate(x,0,'HUB_CLOSED',closed));
    core.objects.push(sign('sign.r14.core.tunnel','运输隧道',21,2,'交接室北端的双格门通往运输隧道。'));
    world.objects.push({...sign('sign.r14.world.tunnel','运输隧道',worldDoor.x,worldDoor.y,
        '坡脚的运输隧道可以驾车或步行通往北线中枢。'),unlockFlag:'HUB_CLOSED',
        labelAnchor:{x:worldDoor.x+.5,y:worldDoor.y-2}});
    // The two existing arch tiles and the portal go live together. Spawn cells below must stay clear.
    const decor = worldView.layers.find(layer=>layer.name==='Decor').data;
    for (const x of [worldDoor.x,worldDoor.x+1]) {
        const i = (worldDoor.y-worldView.originY)*worldView.width+x-worldView.originX;
        if (decor[i]) throw new Error('Tunnel entrance overlaps world decor');
        decor[i] = worldView.firstGid+63;
        (worldView.decorUnlockFlags ??= {})[i] = 'HUB_CLOSED';
    }
    markSafeSpawnCells([core,tunnel.map]);
    return tunnel;
}

function addSouthernRoute({world,maps,worldView,townAtlas,root}) {
    const {layers} = worldView;
    const props = new Map(townAtlas.tiles.map(tile=>[tile.id+1,Object.fromEntries(tile.properties.map(p=>[p.name,p.value]))]));
    const port = mapFromTiled(root,props,'r07_port','锚湾港','SouthPort.tmj',[
        resident('facility.r01.equipment','锚湾人物装备',4,12),
        resident('facility.r01.vehicle-equipment','锚湾战车装备',19,11),
        resident('npc.r07.docker','码头搬运工',6,5),
        site('site.r07.cable','缆桩',6,7,'旧缆绷紧了，另一端在水里。'),
        bounty('enemy.r07.tug','钩尾拖轮',6,6,'tug'),
    ],[area(2,3,4,5),area(2,10,5,4)]);
    const warehouse = mapFromTiled(root,props,'r07_warehouse','锚湾旧仓','SouthWarehouse.tmj',[
        site('site.r07.key_gate','仓库正门',4,7,'门上挂着可用钥匙打开的锁。'),
        site('site.r07.wrench_gate','检修门',12,7,'门闩锈住了。旁边留着可伸进扳手的缺口。'),
        resident('npc.r07.inspector','验货员',8,3),
    ],[],true);
    const clinic = mapFromTiled(root,props,'r08_clinic','白垒镇','SouthClinic.tmj',[
        resident('facility.r01.equipment','白垒人物装备',4,11),
        resident('facility.r01.vehicle-equipment','白垒战车装备',19,11),
        resident('npc.r08.nurse','值班护士',8,7),
        {...resident('npc.r08.patient','老周',6,8),unlockFlag:'WARD_RESCUED'},
    ],[area(2,6,5,2),area(2,10,5,3)]);
    const ward = mapFromTiled(root,props,'r08_ward','白垒病院','SouthWard.tmj',[
        site('site.r08.valve','消毒喷口阀',5,8,'病区消毒喷口的控制阀。'),
        bounty('enemy.r08.stretcher','担架螳',8,5,'stretcher'),
        {...resident('npc.r08.patient','病区伤员',8,2,8,1),leaveFlag:'WARD_ESCORT'},
    ],[],true);

    warehouse.map.gates.push(objectGate(4,7,'PORT_KEY_OPEN','正门锁住了。调查后用库门钥匙开启。'),
        objectGate(12,7,'PORT_WRENCH_OPEN','检修门锈住了。用扳手松开门闩。'));
    ward.map.gasZone={...area(6,7,5,3),disabledFlag:'WARD_VENT_OFF'};
    ward.map.gates.push(objectGate(8,3,'WARD_CLEAR','担架螳挡住了病床区。'));

    connect(world,arrival,approach,port.map,{x:11,y:16},{x:11,y:15,facing:'north'});
    connect(port.map,{x:11,y:0},{x:11,y:1,facing:'south'},clinic.map,{x:11,y:16},{x:11,y:15,facing:'north'});
    connect(port.map,{x:19,y:6},{x:19,y:7,facing:'south'},warehouse.map,{x:8,y:12},{x:8,y:11,facing:'north'},'walk');
    connect(clinic.map,{x:11,y:4},{x:11,y:5,facing:'south'},ward.map,{x:8,y:13},{x:8,y:12,facing:'north'},'walk');

    const sign={x:65,y:101};
    const index=(sign.y-world.originY)*world.width+(sign.x-world.originX);
    const decor=layers.find(layer=>layer.name==='Decor').data;
    if (layers.slice(2).some(layer=>layer.data[index]) || world.objects.some(o=>within(sign,o))) {
        throw new Error('Southern world sign overlaps an existing site');
    }
    decor[index]=2108; // Existing overworld directional sign with no collision.
    // Centre the caption above the actual gate. The three vehicles line up just south of it.
    world.objects.push({...site('landmark.r07.port','锚湾港',sign.x,sign.y,'路牌左侧通往锚湾港。'),
        fieldAction:'sign',labelAnchor:{x:arrival.x,y:arrival.y-2}});
    world.safeZones.push({id:'arrival.r07.port',...area(63,101,3,2),reason:'town-gate',excludeRandomEncounters:true});
    const views={};
    const [lock,salt,hold] = addLockRoute(root,props,clinic.map);
    const [bridge,wind,vault] = addForkRoute(root,props,salt.map);
    const fallsRoute = addFallsRoute(root,props,bridge.map,wind.map);
    const coalRoute = addCoalRoute(root,props,fallsRoute[2].map);
    const gravelRoute = addGravelRoute(root,props,coalRoute[0].map);
    const hubRoute = addHubRoute(root,props,gravelRoute[4].map);
    const tunnel = addHubReturn(root,props,hubRoute[1].map,world,worldView);
    for (const {map,view} of [port,warehouse,clinic,ward,lock,salt,hold,bridge,wind,vault,
        ...fallsRoute,...coalRoute,...gravelRoute,...hubRoute,tunnel]) {
        if (maps[map.id]) throw new Error('Duplicate southern map '+map.id);
        maps[map.id]=map;
        views[map.id]=view;
    }
    return views;
}

module.exports = { addSouthernRoute };
