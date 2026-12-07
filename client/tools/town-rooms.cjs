const visibleLayers = ['Ground', 'Roads', 'Structures', 'Decor', 'Occlusion'];

function fits(map, point, mode) {
    const size = mode === 'drive' ? (map.vehicleFootprint ?? 1) : 1;
    const {x,y} = point;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 ||
        x + size > map.width || y + size > map.height) return false;
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        if (map[mode][(y+dy)*map.width+x+dx] !== 1) return false;
    }
    return true;
}

/** Compile furnished plans independently from the town facade and connect their two doorways. */
function addTownRooms(towns, plans, tileset) {
    const tiles = Object.fromEntries(tileset.tiles.map(tile => [tile.id+1,
        Object.fromEntries(tile.properties.map(({name,value}) => [name,value]))]));
    const maps = {}, views = {};
    for (const town of Object.values(towns)) {
        town.objects = town.objects.filter(o => o.kind !== 'facility');
        for (const room of plans[town.id]) {
            const {key,title,door,exit,spawn,width,height,objects} = room;
            const driveEntry = room.vehicle || room.vehicleEntry;
            const id = `${town.id}_room_${key}`;
            if (!/^[a-z][a-z0-9-]*$/.test(key) || maps[id]) throw Error(`Invalid room ID ${id}`);
            if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0)
                throw Error(`Invalid room bounds for ${id}`);
            const layers = visibleLayers.map(name => room.layers.find(layer => layer.name === name)
                ?? {name,data:Array(width*height).fill(0)});
            const walk = Array(width*height).fill(0), drive = Array(width*height).fill(0);
            for (const {name,data} of layers) {
                if (data.length !== walk.length) throw Error(`Invalid ${name} length in ${id}`);
                for (const [i,gid] of data.entries()) {
                    if (!gid) continue;
                    const tile = tiles[gid];
                    if (!tile) throw Error(`Unknown room tile ${gid} in ${id}`);
                    if (!tile.collision) continue;
                    walk[i] = Number(tile.walk);
                    drive[i] = Number(Boolean(driveEntry && tile.drive));
                }
            }
            const decorUnlockFlags = {};
            if (room.conditionalDecor?.length) {
                const layerIndex = layers.findIndex(layer => layer.name === 'Decor');
                const decor = { name: 'Decor', data: [...layers[layerIndex].data] };
                layers[layerIndex] = decor;
                for (const {x,y,gid,requiresFlag} of room.conditionalDecor) {
                    const index = y * width + x, tile = tiles[gid];
                    if (![x,y].every(Number.isSafeInteger) || x < 0 || y < 0 || x >= width || y >= height ||
                        !tile || decor.data[index] || !/^HOME_FURNITURE_[A-Z0-9_]+$/.test(requiresFlag) ||
                        tile.collision && (Number(tile.walk) !== walk[index] || (driveEntry && Number(tile.drive) !== drive[index])))
                        throw Error(`Invalid conditional Decor tile in ${id} at ${x},${y}`);
                    decor.data[index] = gid;
                    decorUnlockFlags[index] = requiresFlag;
                }
            }
            const outside = {x:door.x,y:door.y+1,facing:'south'};
            const inside = {...spawn,facing:'north'};
            const townSpawn = `from_${key}`;
            const lanes = room.vehicle ? 2 : 1;
            const passage = (point,targetMapId,targetSpawnId,returnSpawnId) => ({
                ...point,id:`portal.${targetMapId}.${returnSpawnId}`,targetMapId,targetSpawnId,returnSpawnId,animate:true,
                trigger: {...point,width:lanes,height:1},
                ...(driveEntry ? {} : {requiresMode:'walk',blockedText:'请先下车，再从门口进入。'}),
            });
            const enter = passage(door,id,'entrance',townSpawn);
            const leave = passage(exit,town.id,townSpawn,'entrance');
            const map = {
                id, title, parentTownId:town.id, sceneKey:'Town_Interior', width,height,tileSize:town.tileSize,
                vehicleFootprint:town.vehicleFootprint, contentVersion:town.contentVersion,
                walk, drive, spawns:{entrance:inside}, portals:[leave], objects, encounterZones:[],
            };
            const modes = driveEntry ? ['walk','drive'] : ['walk'];
            for (const mode of modes) {
                for (const [name,side,point] of [['door',town,door],['outside landing',town,outside],
                    ['room exit',map,exit],['room landing',map,inside]]) {
                    if (!fits(side,point,mode)) throw Error(`Blocked ${mode} ${name} in ${id} at ${point.x},${point.y}`);
                }
            }
            if (inside.y === exit.y && inside.x >= exit.x && inside.x < exit.x+lanes)
                throw Error(`The arrival point retriggers the door in ${id}`);
            if (town.spawns[townSpawn]) throw Error(`Unexpected pre-existing town spawn ${townSpawn}`);
            town.spawns[townSpawn] = outside;
            town.portals.push(enter);
            town.objects.push({id:`door.${id}`,...door,width:lanes,height:1,kind:'direction',label:title,
                text:`从门口进入${title}。`});
            maps[id] = map;
            views[id] = {width,height,originX:0,originY:0,atlas:'town',firstGid:1,layers,
                ...(room.conditionalDecor?.length ? {decorUnlockFlags} : {})};
        }
    }
    return {maps,views};
}

module.exports = {addTownRooms};
