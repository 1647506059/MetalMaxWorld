/* Populate the authored R01 field landmarks and connect the two trading towns. */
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
function driveAt(map, x, y) {
    const ix = x - map.originX, iy = y - map.originY;
    return [0, 1].every(dx => [0, 1].every(dy => map.drive[(iy + dy) * map.width + ix + dx] === 1));
}
// Native 32px building stamps in the authored wasteland_r01 town tileset.
const stamps = {
    equipment: [144,5,5], tools: [169,5,5], vehicle: [259,7,5],
    inn: [294,4,4], house: [294,4,4], heap: [386,3,2], wreck: [366,3,2],
};
// Two town-atlas decor cells authored by build_town_field_art.py.
const pineBrush = 412, pineFenceTree = 413;
function tradingTown(template, title, id, pine) {
    const width = pine ? 34 : 38, height = 24, gate = pine ? 19 : 12;
    const count = width*height, walk = Array(count).fill(1), drive = Array(count).fill(1);
    const layers = ['Ground','Roads','Structures','Decor','Occlusion'].map(name => ({name,data:Array(count).fill(0)}));
    const [ground,roads,structures,decor] = layers.map(l => l.data);
    const objects = [];
    const block = i => { walk[i]=drive[i]=0; };
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
        const i = y*width+x;
        ground[i] = (pine ? 5 : 1) + ((x*13+y*7+x*y)%4);
        if (y === 0 || x === 0 || x === width-1 || (y === height-1 && (x<gate-1 || x>gate+2))) {
            structures[i] = y === 0 || y === height-1 ? 53 : 54; block(i);
        }
    }
    const blocks = pine ? [
        ['equipment',3,4],['tools',12,3],['inn',25,4],['vehicle',4,14],['house',27,15],['heap',12,16],
    ] : [
        ['tools',3,4],['vehicle',18,3],['equipment',28,5],['inn',3,15],['house',30,16],['wreck',18,17],
    ];
    for (const [kind,x,y] of blocks) {
        const [gid,w,h] = stamps[kind];
        for (let dy=0;dy<h;dy++) for (let dx=0;dx<w;dx++) {
            const i=(y+dy)*width+x+dx;
            structures[i]=gid+dy*w+dx; block(i);
        }
        const point = {x:x+Math.floor(w/2),y:y+h,width:1,height:1,kind:'facility'};
        const shopId = 'facility.r01.'+kind;
        if (shops[shopId]) objects.push({...template.objects.find(o=>o.id===shopId),...point,text:shops[shopId]});
        else if (kind === 'inn') objects.push({...point,id:id+'.inn',fieldAction:'rest',label:'旅人之家',
            text:pine ? '老板娘放下热乎的松籽汤，给你腾了一张床。' : '店主抖了抖床铺上的黄沙。歇够了再上路。'});
    }
    if (pine) {
        for (const [x,y] of [[3,2],[5,2],[8,2],[23,17],[26,13],[30,13],[16,17],[7,21],
            [3,20],[11,21],[15,22],[23,21],[28,21],[32,22]]) decor[y*width+x]=pineBrush;
        // Taller conifers sit on the already blocked fence cells.
        for (const x of [3,4,9,10,14,15,25,26,30,31]) decor[x]=pineFenceTree;
        for (const x of [2,3,8,9,14,15,23,24,29,30]) decor[(height-1)*width+x]=pineFenceTree;
    } else {
        // Sandstone corners soften the pool without changing its original collision footprint.
        const shoreRows=[[23,25],[22,26],[22,26],[23,26]];
        const waterAt=(x,y)=>y>=15 && y<15+shoreRows.length && x>=shoreRows[y-15][0] && x<=shoreRows[y-15][1];
        for (let y=15;y<=18;y++) for (let x=22;x<=26;x++) {
            const i=y*width+x;
            block(i);
            if (!waterAt(x,y)) { structures[i]=49+(x+y)%4; continue; }
            ground[i]=13+(x+y)%4;
            const mask=(waterAt(x,y-1)?0:1)+(waterAt(x+1,y)?0:2)+(waterAt(x,y+1)?0:4)+(waterAt(x-1,y)?0:8);
            if (mask) decor[i]=68+mask;
        }
        for (const [x,y] of [[21,15],[21,17],[26,14],[26,19]]) decor[y*width+x]=63;
    }
    // The dirt road is a drivable lane. Bare sand and grass remain freely traversable.
    const lanes = new Set();
    const pave = (x,y) => { if (drive[y*width+x]) lanes.add(y*width+x); };
    for (let y=10;y<height;y++) for (let x=gate-1;x<=gate+2;x++) pave(x,y);
    for (let y=10;y<=12;y++) for (let x=3;x<width-3;x++) pave(x,y);
    for (const door of objects) {
        if (door.y<=12) {
            for (let y=door.y;y<=10;y++) for (let x=door.x;x<=door.x+1;x++) pave(x,y);
        } else {
            for (let y=door.y;y<=door.y+1;y++)
                for (let x=Math.min(gate,door.x);x<=Math.max(gate,door.x)+1;x++) pave(x,y);
        }
    }
    for (const i of lanes) {
        const mask=(lanes.has(i-width)?0:1)+(lanes.has(i+1)?0:2)+(lanes.has(i+width)?0:4)+(lanes.has(i-1)?0:8);
        // Continue the dirt road through the southern edge and out of town.
        roads[i]=17+(Math.floor(i/width)===height-1 ? mask & ~4 : mask);
    }
    const garage = pine ? {x:8,y:19,facing:'south'} : {x:22,y:8,facing:'south'};
    for (let dy=0;dy<2;dy++) for (let dx=0;dx<2;dx++) decor[(garage.y+dy)*width+garage.x+dx]=64;
    const safe = { x:gate,y:height-3,facing:'north' };
    return {
        map:{...template,id,title,width,height,objects,walk,drive,spawns:{south_gate:safe,gate_safe:safe,garage},
            portals:[{...template.portals[0],x:gate,y:height-2,id:'portal.from.'+id,targetSpawnId:id}]},
        view:{width,height,originX:0,originY:0,atlas:'town',firstGid:1,layers}
    };
}
function addFieldSites(world, manifest, town) {
    const maps = {}, views = {};
    const objects = new Map(world.objects.map(o => [o.id, o]));
    for (const source of manifest.objectIndex) {
        const obj = objects.get(source.id) || { id: source.id, kind: source.kind === 'npc' ? 'facility' : 'landmark',
            label: source.label, x: source.x, y: source.y, width: source.width, height: source.height };
        if (!objects.has(obj.id)) world.objects.push(obj);
        if (source.kind === 'town') {
            const north = source.label === '松原镇';
            const id = north ? 'r01_pine' : 'r01_dune';
            const x = source.entryX, y = source.entryY;
            const approach = { x:source.x+1, y:source.y+source.height, facing:'south' };
            if (!driveAt(world,x,y) || !driveAt(world,approach.x,approach.y)) throw Error('World town entrance is not drivable: ' + id);
            world.spawns[id] = approach;
            world.portals.push({ id: 'portal.to.' + id, x, y, targetMapId: id, targetSpawnId: 'south_gate', returnSpawnId: id,
                trigger: {x:source.x, y:source.y+source.height-1, width:source.width, height:1} });
            obj.x = x; obj.y = y; obj.width = obj.height = 1;
            obj.text = source.label + '城门。沿城门地标入镇，南门返回荒野。';
            const settlement = tradingTown(town,source.label,id,north);
            maps[id] = settlement.map;
            views[id] = settlement.view;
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
    return { maps, views };
}
module.exports = { addFieldSites };
