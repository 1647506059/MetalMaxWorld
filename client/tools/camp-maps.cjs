'use strict';

// Two tent entrances are interactions, never movement triggers on the overworld.
function addCamps({world, maps, rows, layout, townAtlas, layers}) {
    const {width,height} = layout, views = {};
    const decor = layers.find(layer=>layer.name==='Decor').data;
    const gids = new Set(townAtlas.tiles.map(tile=>tile.id+1));
    const posts = [
        ['keeper','管理员',6,6,7], ['inn','旅店老板',3,2,4],
        ['trader','商人',9,2,4], ['local','当地人',1,5,6],
    ];
    for (const row of rows) {
        const {code,landmarkId,label} = row, x = Number(row.x), y = Number(row.y);
        const id = 'r01_camp_'+code, floor = Number(row.floorGid), wall = Number(row.wallGid);
        const object = world.objects.find(o=>o.id===landmarkId);
        const index = (y-world.originY)*world.width + x-world.originX;
        if (!/^[a-z]+$/.test(code) || maps[id] || object?.fieldAction!=='rest' || !label
            || decor[index]!==2136 || decor[index+2]!==2138 || ![828,840].includes(wall)
            || ![759,760,761,762].includes(floor)) throw Error('Invalid camp '+code);
        Object.assign(object, {x,y,width:3,height:1,fieldAction:'camp-entry',campMapId:id,
            label:label+'营地',text:'请下车，站在帐篷门前朝北进入。'});
        world.safeZones.push({id:'camp.'+code,x,y:y+1,width:3,height:1,reason:'camp-door',excludeRandomEncounters:true});
        const cells = layout.layers.map(({name,data})=>({name,data:data.map(gid=>{
            const tile = gid===759 ? floor : gid>=828 && gid<=839 ? gid-828+wall : gid;
            if (tile && !gids.has(tile)) throw Error('Missing camp tile '+tile);
            return tile;
        })}));
        const ground = cells.find(l=>l.name==='Ground'), walls = cells.find(l=>l.name==='Structures');
        const walk = ground.data.map((gid,i)=>Number(!!gid && !walls.data[i]));
        const objects = posts.map(([role,label,x,ry,y])=>({
            id:'camp.'+code+'.'+role,kind:'facility',x,y,width:1,height:1,label,resident:{x,y:ry},
            ...(role==='inn'?{fieldAction:'rest'}:{}),
        }));
        const spawns = {}, portals = [];
        for (const [side,door,dx] of [['left',3,0],['right',9,2]]) {
            if (!world.walk[index+world.width+dx] || !walk[9*width+door]) throw Error('Blocked camp door '+id);
            const targetSpawnId = 'from_camp_'+code+'_'+side;
            world.spawns[targetSpawnId] = {x:x+dx,y:y+1,facing:'south'};
            const alternateSpawnIds = [];
            for (const [sx,sy] of [[0,1],[-1,0],[1,0],[-1,1],[1,1],[0,2]]) {
                const spot = {x:x+dx+sx,y:y+1+sy,facing:'south'};
                if (!world.walk[index+(1+sy)*world.width+dx+sx] || world.portals.some(p=>{
                    const t = p.trigger || {...p,width:1,height:1};
                    return spot.x>=t.x && spot.x<t.x+t.width && spot.y>=t.y && spot.y<t.y+t.height;
                })) continue;
                const key = targetSpawnId+'_safe_'+alternateSpawnIds.length;
                world.spawns[key] = spot;
                alternateSpawnIds.push(key);
            }
            if (alternateSpawnIds.length < 3 || !world.drive[index+world.width+dx]) throw Error('No safe parking '+id);
            spawns[side] = {x:door,y:8,facing:'north'};
            portals.push({id:'portal.camp.'+code+'.'+side,x:door,y:9,trigger:{x:door,y:9,width:1,height:1},
                targetMapId:world.id,targetSpawnId,alternateSpawnIds,returnSpawnId:side,requiresMode:'walk'});
        }
        const open = new Set([8*width+3]);
        const residents = new Set(objects.map(o=>o.resident.y*width+o.resident.x));
        for (const i of open) for (const j of [i-1,i+1,i+width,i-width]) {
            if (walk[j] && !residents.has(j)) open.add(j);
        }
        if (!open.has(8*width+9) || residents.size!==objects.length ||
            objects.some(o=>!open.has(o.y*width+o.x) || !walk[o.resident.y*width+o.resident.x]))
            throw Error('Unreachable camp service '+code);
        maps[id] = {id,campCode:code,title:object.label,sceneKey:'Town_Interior',width,height,tileSize:layout.tilewidth,
            walk,drive:walk.map(()=>0),vehicleFootprint:1,objects,spawns,portals,encounterZones:[]};
        views[id] = {width,height,originX:0,originY:0,atlas:'town',firstGid:1,layers:cells};
    }
    return views;
}
module.exports = { addCamps };
