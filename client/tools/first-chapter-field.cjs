/* Populate the authored R01 field landmarks and connect the two trading towns. */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const stops = {
    waystation: ['rest', '守站人递来一碗清水。床铺收拾好了，在这里歇一会儿吧。'],
    lumberyard: ['salvage', '木料堆后还压着一只工具箱，里面的旧零件可以卖给工具店。'],
    merchantCamp: ['sign', '砂舟商队。请把战车留在营地西边，下车到帐篷前找砂舟看货。'],
    grove: ['sign', '车身过不了树缝。记住停车处，步行穿过疏林。'],
};
const shops = {
    'facility.r01.equipment': '掌柜把武器和护具摆上柜台。荒野里下了车，就靠这些东西了。',
    'facility.r01.vehicle': '整备员：装甲片、炮弹和部件分开计价。把车开过来，我给你看看。',
    'facility.r01.tools': '店员：应急包治伤，维修包补装甲。收来的废料也可以在这里换钱。',
};
const shopLabels = {equipment:'人物装备店',tools:'商品工具店',vehicle:'战车店'};
function driveAt(map, x, y) {
    const ix = x - map.originX, iy = y - map.originY;
    const size = map.vehicleFootprint ?? 1;
    if (ix < 0 || iy < 0 || ix + size > map.width || iy + size > map.height) return false;
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        if (map.drive[(iy + dy) * map.width + ix + dx] !== 1) return false;
    }
    return true;
}
// Each building plan is north-up. The characters select matching original
// pieces from the town tileset, which also defines surface and wall collision.
const roomTiles = {
    '.':759, ':':760, ',':761, ';':762, '+':763, '*':764,
    b:766, B:795, o:767, s:768, p:769, c:770, h:771, k:772, t:773, d:774, i:775,
    u:777, g:778, x:779, r:780, f:781, w:782, a:783, q:784, z:785, P:569,
};
const roomWallStarts = {timber:828,adobe:840,steel:852};
const wallOffsets = {
    A:0, F:0, M:0, '-':1, '=':1, '~':1, C:2, H:2, N:2,
    '[':3, '(':3, ']':4, ')':4, _:10,
};
const features = {
    pineCanopy: 564, trunk: 566, woodFence: 567, uprightFence: 568, timber: 570, crate: 571, stool: 572, well: 573,
    drum: 583, cactus: 584, rock: 585, wheel: 587,
    parking: 748,
};
const facadeTiles = {timber:[797,806],adobe:[807,816],steel:[817,826]};
const facadeSigns = {equipment:778,tools:777,inn:775};
const townLayers = (count) => ['Ground','Roads','Structures','Decor','Occlusion'].map(name => ({name,data:Array(count).fill(0)}));
const pineTown = {
    id: 'r01_pine', size: [34,24], gate: 19, ground: 560, roadTile: 732, facade:'timber',
    garage: {x:8,y:19,facing:'south'},
    garageApron: [6,19,5,2],
    services: [ ['equipment',5,9,5,7], ['tools',14,8,15,6], ['inn',27,8,27,6], ['vehicle',7,17,6,17] ],
    buildings: [
        // Armory, with stocked display bays and a service desk off the front aisle.
        [2,5,'equipment','松原装备店',3,[
            'F======H',
            '[h..k..]',
            '[..,.,g]',
            '[.dd..k]',
            '[..,,,,]',
            '[k,,.s.]',
            '###.####',
        ]],
        // Stock shelves enclose the offset aisles inside the continuous outside wall.
        [11,4,'tools','松原工具店',3,[
            'A--------C',
            '[hhh.cahh]',
            '[a.....th]',
            '[.ddd..th]',
            '[..,,.t..]',
            '[hPPPkPPa]',
            '[hq....ah]',
            '###.######',
        ]],
        // Lodge with a sitting room, reception, and a rear pair of sleeping bays.
        [23,2,'inn','松原旅人之家',4,[
            'F=======H',
            '[bq...qb]',
            '[B..q..B]',
            '[_..h.._]',
            '[o....fw]',
            '[s.dd..i]',
            '[p..,o..]',
            '[..zz.s.]',
            '####.####',
        ]],
        // Timber-yard workshop. The two vehicle lanes continue into the service court.
        [3,13,'vehicle','松原战车工棚',4,[
            'A-------C',
            '[xq.++xh]',
            '[t..**.a]',
            '[f..++..]',
            '[x..**..]',
            '####++###',
        ]],
        // Two cottages and a larger family house, each with its own room.
        [1,1,'home-1','林边人家',3,[
            'F=====H',
            '(bpo.f)',
            '(B.z..)',
            '###.###',
        ]],
        [13,14,'home-2','伐木工住处',3,[
            'F====H',
            '(bc..)',
            '(B.zp)',
            '(...o)',
            '###.##',
        ]],
        [25,15,'home-3','松原居民家',2,[
            'F=====H',
            '(bfq.b)',
            '(B.c.B)',
            '(o.z.f)',
            '(s.p..)',
            '##.####',
        ]],
    ],
    lanes: [ [18,12,4,12], [10,12,14,3], [5,19,16,3], [4,12,8,1],
        [13,11,4,3], [20,11,5,3], [20,21,12,2] ],
    footpath: [ [8,3,3,1], [10,10,3,2], [25,11,4,2], [1,12,2,6] ],
    trees: [ [2,2], [5,2], [8,1], [10,1], [11,2], [12,1], [14,1], [17,3], [20,1], [28,1],
        [5,5], [8,4], [12,4], [16,3], [19,5], [23,5],
        [2,17], [3,20], [13,21], [15,20], [25,17], [26,20], [31,20] ],
    props: [ ['woodFence',22,16], ['woodFence',23,16], ['timber',21,15], ['timber',22,15], ['timber',23,15],
        ['crate',24,16], ['stool',29,11], ['stool',24,11], ['woodFence',11,4], ['wheel',4,22] ],
    inn: '老板娘放下热乎的松籽汤，给你腾了一张床。',
};
const duneTown = {
    id: 'r01_dune', size: [38,24], gate: 12, ground: 684, roadTile: 544, facade:'adobe',
    garage: {x:22,y:8,facing:'south'},
    garageApron: [20,8,5,2],
    services: [ ['tools',5,9,5,7], ['vehicle',21,6,20,6], ['equipment',30,10,30,8], ['inn',5,19,5,17] ],
    buildings: [
        // Pantry and connected stock aisle behind the supply counters.
        [2,4,'tools','鸣沙工具商铺',3,[
            'M~~~~~~~N',
            '(hh.hth.)',
            '(w..h.a.)',
            '(h......)',
            '(drr...r)',
            '(PPPPPPP)',
            '(w;..u..)',
            '###.#####',
        ]],
        // Sand-cleaning garage. Equipment stays in the wings beside the long paved bay.
        [17,1,'vehicle','鸣沙战车车库',4,[
            'A-------C',
            '[hx.++qw]',
            '[w..**.h]',
            '[..r++a.]',
            '[.t.**..]',
            '[...++x.]',
            '####++###',
        ]],
        // Armory with a small fitting area open to the waiting aisle.
        [28,5,'equipment','鸣沙装备店',2,[
            'M~~~~~~N',
            '(h.g..k)',
            '(k,.,kp)',
            '(q...s.)',
            '(.rr...)',
            '(.;;...)',
            '(o.z.s.)',
            '##.#####',
        ]],
        // Inn with screened sleeping rooms and water by the street door.
        [2,13,'inn','鸣沙旅人之家',3,[
            'M~~~~~~~N',
            '(bq...qb)',
            '(B..q..B)',
            '(..p.q..)',
            '(o...f,w)',
            '(.rr.i..)',
            '(..,,.s.)',
            '(w..z.o.)',
            '###.#####',
        ]],
        [29,1,'home-1','鸣沙北街民居',2,[
            'M~~~~N',
            '(o.bp)',
            '(.zBf)',
            '##.###',
        ]],
        [30,16,'home-2','鸣沙南街民居',2,[
            'M~~~~~N',
            '(bqp..)',
            '(B.h..)',
            '(o...w)',
            '(f..zs)',
            '##.####',
        ]],
    ],
    awnings: [[18,14],[27,15]],
    lanes: [ [11,16,4,8], [11,14,5,2], [12,12,5,2], [14,10,11,2], [19,8,5,3],
        [23,11,9,3], [7,11,8,3], [5,10,3,3], [7,16,5,4], [11,6,3,4] ],
    footpath: [ [5,12,2,1], [5,22,6,1], [16,14,2,2], [17,15,5,2],
        [27,16,3,2], [27,22,7,1], [34,1,3,4] ],
    props: [ ['well',20,17], ['stool',19,16],
        ['drum',17,13], ['crate',10,16], ['wheel',25,9], ['cactus',4,3],
        ['cactus',33,5], ['cactus',34,9], ['cactus',34,20], ['cactus',3,14],
        ['rock',4,4], ['rock',35,8], ['rock',35,15], ['rock',7,3], ['rock',9,18] ],
    inn: '店主抖了抖床铺上的黄沙。歇够了再上路。',
};
function roomWallOffset(row, x, y, exit, doorWidth) {
    if (row[x] !== '#') return wallOffsets[row[x]];
    if (y === exit.y && x === exit.x-1) return 8;
    if (y === exit.y && x === exit.x+doorWidth) return 9;
    if (x === 0 || row[x-1] === ' ') return 5;
    if (x === row.length-1 || row[x+1] === ' ') return 7;
    return 6;
}
function composeRoom(layout, building, tiles) {
    const [x,y,key,title,opening,plan] = building;
    const width = plan[0].length, vehicle = key === 'vehicle';
    const exit = {x:opening,y:plan.length-1};
    const spawn = {x:opening,y:exit.y-1};
    const door = {x:x+opening,y:y+exit.y};
    const rows = vehicle ? [...plan,' '.repeat(opening)+'++'+' '.repeat(width-opening-2)] : plan;
    const height = rows.length, layers = townLayers(width*height);
    const ground = layers[0].data, structures = layers[2].data;
    const floor = vehicle ? 763 : layout.facade === 'adobe' ? 762 : 759;
    const wallStart = roomWallStarts[vehicle ? 'steel' : layout.facade];
    for (const [rowY,row] of rows.entries()) for (const [rowX,cell] of Array.from(row).entries()) {
        if (cell === ' ') continue;
        const wall = roomWallOffset(row,rowX,rowY,exit,vehicle ? 2 : 1);
        const gid = wall === undefined ? roomTiles[cell] : wallStart+wall;
        if (!gid || !tiles[gid] || row.length !== width) throw Error(`Invalid ${layout.id} room cell ${key} ${rowX},${rowY}`);
        const index = rowY*width+rowX;
        const fixture = cell === 'P' || !tiles[gid].walk;
        if (wall === undefined || wall >= 10) ground[index] = fixture ? floor : gid;
        if (fixture) structures[index] = gid;
    }
    const service = layout.services.find(([kind])=>kind===key);
    const objects = [];
    if (service) {
        const [kind,shopX,shopY,residentX,residentY] = service;
        const point = {x:shopX-x,y:shopY-y,width:1,height:1,kind:'facility',resident:{x:residentX-x,y:residentY-y}};
        if (kind === 'inn') objects.push({...point,id:layout.id+'.inn',fieldAction:'rest',label:'旅人之家',text:layout.inn});
        else {
            const id = 'facility.r01.'+kind;
            objects.push({...point,id,label:shopLabels[kind],text:shops[id]});
        }
    }
    return {key,title,door,exit,spawn,width,height,layers,objects,
        ...(vehicle ? {vehicle:true} : {}), ...(key === 'tools' ? {vehicleEntry:true} : {})};
}
function tradingTown(template, title, layout, tiles) {
    const { id, gate, garage } = layout;
    const [width,height] = layout.size;
    const count = width*height;
    const layers = townLayers(count);
    const [ground,roads,structures,decor,occlusion] = layers.map(layer => layer.data);
    const pine = layout === pineTown;
    const index = (x,y) => y*width+x;
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
        const i = index(x,y);
        ground[i] = layout.ground + ((x*13+y*7+x*y)%4);
        if (y === 0 || x === 0 || x === width-1 || (y === height-1 && (x<gate-1 || x>gate+2))) {
            structures[i] = pine ? (y === 0 || y === height-1 ? features.woodFence : features.uprightFence) : features.rock;
        }
    }
    const rooms = layout.buildings.map(building=>composeRoom(layout,building,tiles));
    for (const room of rooms) {
        const [first,doorTile] = facadeTiles[room.vehicle ? 'steel' : layout.facade];
        const left = room.door.x-room.exit.x, top = room.door.y-2;
        // Widen the matching left/middle/right FC facade to the width needed by the parcel.
        for (let dy=0;dy<3;dy++) for (let dx=0;dx<room.width;dx++) {
            const x=left+dx, y=top+dy;
            if (x<=0 || y<=0 || x>=width-1 || y>=height-1) throw Error(`Invalid ${id} facade cell ${room.key} ${x},${y}`);
            const side = dx === 0 ? 0 : dx === room.width-1 ? 2 : 1;
            structures[index(x,y)]=first+dy*3+side;
        }
        structures[index(room.door.x,room.door.y)] = doorTile;
        if (room.vehicle) structures[index(room.door.x+1,room.door.y)] = doorTile+1;
        const sign = facadeSigns[room.key];
        if (sign) decor[index(room.door.x+1,room.door.y-1)] = sign;
    }
    for (const [x,y] of layout.awnings || []) {
        structures[index(x,y)] = 574;
        structures[index(x+1,y)] = 575;
        structures[index(x,y+1)] = 576;
        structures[index(x+1,y+1)] = 577;
    }
    for (const [kind,x,y] of layout.props) {
        if (!structures[index(x,y)]) decor[index(x,y)] = features[kind];
    }
    for (const [x,y] of layout.trees || []) {
        if (structures[index(x,y)] || structures[index(x,y+1)]) continue;
        structures[index(x,y+1)] = features.trunk;
        occlusion[index(x,y)] = features.pineCanopy;
    }
    if (!pine) {
        // Sandstone corners soften the pool without changing its original collision footprint.
        const shoreRows=[[23,25],[22,26],[22,26],[23,26]];
        const waterAt=(x,y)=>y>=15 && y<15+shoreRows.length && x>=shoreRows[y-15][0] && x<=shoreRows[y-15][1];
        for (let y=15;y<=18;y++) for (let x=22;x<=26;x++) {
            const i=index(x,y);
            if (!waterAt(x,y)) { structures[i]=features.rock; continue; }
            const mask=(waterAt(x,y-1)?0:1)+(waterAt(x+1,y)?0:2)+(waterAt(x,y+1)?0:4)+(waterAt(x-1,y)?0:8);
            ground[i]=mask ? 700+mask : 696+(x+y)%4;
        }
    }
    function pave(regions, tile, keepRoad) {
        const lane = new Set();
        for (const [x,y,w,h] of regions) for (let dy=0;dy<h;dy++) for (let dx=0;dx<w;dx++) {
            const i=index(x+dx,y+dy);
            if (tiles[ground[i]].drive && (!keepRoad || !roads[i])) lane.add(i);
        }
        for (const i of lane) {
            const mask = (lane.has(i-width)?0:1)+(lane.has(i+1)?0:2)+(lane.has(i+width)?0:4)+(lane.has(i-1)?0:8);
            roads[i]=tile+(Math.floor(i/width)===height-1 ? mask & ~4 : mask);
        }
    }
    pave(layout.lanes,layout.roadTile,false);
    pave(layout.footpath,716,true);
    // The parking bay sits one cell to the side of the garage mouth.
    // A continuous level apron joins the two and leaves room to line up a tank.
    const [apronX,apronY,apronWidth,apronDepth] = layout.garageApron;
    for (let y=apronY; y<apronY+apronDepth; y++) for (let x=apronX; x<apronX+apronWidth; x++) {
        const i=index(x,y);
        ground[i] = 688+(x+y)%4;
        roads[i] = 0;
    }
    for (let dy=0;dy<2;dy++) for (let dx=0;dx<2;dx++) decor[index(garage.x+dx,garage.y+dy)]=features.parking;
    const walk = Array(count).fill(0), drive = Array(count).fill(0);
    for (const {data} of layers) for (const [i,gid] of data.entries()) {
        if (gid && tiles[gid].collision) {
            walk[i]=Number(tiles[gid].walk);
            drive[i]=Number(tiles[gid].drive);
        }
    }
    const safe = { x:gate,y:height-3,facing:'north' };
    return {
        map:{...template,id,title,width,height,objects:[],walk,drive,spawns:{south_gate:safe,gate_safe:safe,garage},
            portals:[{...template.portals[0],x:gate,y:height-2,id:'portal.from.'+id,targetSpawnId:id}]},
        view:{width,height,originX:0,originY:0,atlas:'town',firstGid:1,layers}, rooms,
    };
}
function addFieldSites(world, manifest, town) {
    const maps = {}, views = {}, rooms = {};
    const objects = new Map(world.objects.map(o => [o.id, o]));
    const townTiles = JSON.parse(readFileSync(join(__dirname,'../assets/maps/r01_fc/wasteland_r01_field.tsj'),'utf8'));
    const traversal = Object.fromEntries(townTiles.tiles.map(tile => [tile.id+1,
        Object.fromEntries(tile.properties.map(prop => [prop.name,prop.value]))]));
    for (const source of manifest.objectIndex) {
        const obj = objects.get(source.id) || { id: source.id, kind: source.kind === 'npc' ? 'facility' : 'landmark',
            label: source.label, x: source.x, y: source.y, width: source.width, height: source.height };
        if (!objects.has(obj.id)) world.objects.push(obj);
        if (source.id === 'story.r01.townsperson') {
            // Keep the original story trigger. The mechanic stands on the west shoulder,
            // one step from the handover tile, leaving the factory lane clear for vehicles.
            const gate = world.spawns.from_factory;
            const post = { x:gate.x-1, y:gate.y+1 };
            if (!driveAt(world,post.x,post.y) || !driveAt(world,gate.x,post.y))
                throw Error('Missing road at the first vehicle handover');
            obj.resident = post;
        }
        if (source.kind === 'town') {
            const north = source.label === '松原镇';
            const id = north ? 'r01_pine' : 'r01_dune';
            const x = source.entryX, y = source.entryY;
            const approach = { x:source.x+1, y:source.y+source.height, facing:'south' };
            if (!driveAt(world,x,y) || !driveAt(world,approach.x,approach.y)) throw Error('World town entrance is not drivable: ' + id);
            world.spawns[id] = approach;
            world.portals.push({ id: 'portal.to.' + id, x:source.x, y:source.y+source.height-1, targetMapId: id, targetSpawnId: 'south_gate', returnSpawnId: id,
                trigger: {x:source.x, y:source.y+source.height-1, width:source.width, height:1} });
            obj.x = x; obj.y = y; obj.width = obj.height = 1;
            obj.text = source.label + '城门。沿城门地标入镇，南门返回荒野。';
            const settlement = tradingTown(town,source.label,north ? pineTown : duneTown,traversal);
            maps[id] = settlement.map;
            views[id] = settlement.view;
            rooms[id] = settlement.rooms;
            continue;
        }
        let stop = stops[source.kind];
        if (!stop && source.id.includes('.expansion.') && source.kind === 'landmark') {
            stop = /村|绿洲|渡口/.test(source.label)
                ? ['rest', '当地人挪开行李，招呼你坐下吃顿热饭，养好精神再赶路。']
                : ['salvage', '你顺着断掉的电线找到了旧物资箱，拆出了能卖钱的零件。'];
        }
        if (source.id === 'landmark.r01.abandoned_hamlet') stop = ['salvage', '倒塌的灶台下，埋着一袋还可用的机械零件。'];
        if (source.id === 'landmark.r01.south_village') stop = ['rest', '河边的住户给你留了床铺。隔着水能望见锈河镇的炊烟。'];
        if (source.id === 'landmark.r01.foot_cache') stop = ['foot-cache', '你钻过窄缝，在废料箱里翻出应急包和旧零件。'];
        if (stop) {
            [obj.fieldAction, obj.text] = stop;
            if (Number.isInteger(source.entryX)) { obj.x = source.entryX; obj.y = source.entryY; obj.width = obj.height = 1; }
        }
        if (source.id.startsWith('npc.r01.merchant.')) obj.fieldAction = 'camp-talk';
        if (source.id.startsWith('direction.')) obj.text = source.label + '。前方道路已封，沿路折返可以继续探索锈河地区。';
        if (source.id === 'landmark.r01.scrapyard') obj.text = '履带印往东北去了。回收工说，一台叫铆牙的拆解机常在那边出没。';
    }
    for (const obj of town.objects) if (shops[obj.id]) obj.text = shops[obj.id];
    for (const settlement of [town,...Object.values(maps)]) {
        const exit=settlement.portals[0], row=(exit.y+1)*settlement.width;
        let left=exit.x, right=exit.x;
        while (left>0 && settlement.walk[row+left-1]) left--;
        while (right+1<settlement.width && settlement.walk[row+right+1]) right++;
        exit.trigger={x:left,y:exit.y,width:right-left+1,height:settlement.height-exit.y};
    }
    return { maps, views, rooms };
}
module.exports = { addFieldSites };
