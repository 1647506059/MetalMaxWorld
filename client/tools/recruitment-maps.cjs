const fs = require('node:fs');
const path = require('node:path');
const { chapterTableReader } = require('./read-chapter-table.cjs');

const mapFiles = ['Tideworks.tmj', 'Windlock.tmj', 'Oilworks.tmj', 'Spillway.tmj', 'Freight.tmj']
    .map(file => `assets/maps/recruitment/${file}`);
const routeTable = 'config/chapter01/recruitment-routes.tsv';
const recruitmentSources = [...mapFiles, routeTable];
const properties = node => Object.fromEntries((node.properties ?? []).map(({ name, value }) => [name, value]));

function readRecruitmentMap(file, lookup) {
    const source = JSON.parse(fs.readFileSync(file, 'utf8'));
    const { mapId, title, evacuationSpawn, worldEntranceX, worldEntranceY, worldReturnX, worldReturnY, worldFacing } = properties(source);
    const { width, height, tilewidth: tileSize } = source;
    const firstGid = source.tilesets[0].firstgid;
    const tileLayers = source.layers.filter(layer => layer.type === 'tilelayer');
    for (const layer of tileLayers) {
        if (layer.data.length !== width * height) throw Error(`Invalid layer ${mapId}/${layer.name}`);
    }
    const collision = name => tileLayers.find(layer => layer.name === name).data.map(gid => Number(gid !== 0));
    const map = { id: mapId, title, width, height, tileSize, sceneKey: 'World_R01', vehicleFootprint: 1,
        walk: collision('Walk'), drive: collision('Drive'), spawns: {}, portals: [], objects: [], safeZones: [],
        encounterRules: { minSteps: 9, maxSteps: 22, chance: 0.22, graceSteps: 5 }, encounterZones: [] };
    if (evacuationSpawn) map.evacuation = { targetMapId: 'r01_world', targetSpawnId: evacuationSpawn };
    const view = { width, height, originX: 0, originY: 0, atlas: 'world', firstGid,
        layers: tileLayers.filter(layer => layer.visible).map(({ name, data }) => ({ name, data })) };
    for (const object of source.layers.find(layer => layer.name === 'Events').objects) {
        const { type, name: id } = object;
        const x = object.x / tileSize, y = object.y / tileSize;
        const bounds = { x, y, width: object.width / tileSize, height: object.height / tileSize };
        if (!Object.values(bounds).every(Number.isInteger) || x < 0 || y < 0 || bounds.width < 1 || bounds.height < 1 ||
            x + bounds.width > width || y + bounds.height > height) throw Error(`Invalid bounds ${mapId}/${id}`);
        const fields = properties(object);
        if (type === 'spawn') map.spawns[id] = { x, y, facing: fields.facing };
        else if (type === 'safe-zone') map.safeZones.push({ id, ...bounds, ...fields, excludeRandomEncounters: true });
        else if (type === 'encounter-zone') map.encounterZones.push({ id, ...bounds, ...fields, enabled: true });
        else if (type === 'portal') {
            const row = lookup(mapId, id);
            const portal = { id, x: x + Math.floor(bounds.width / 2), y, trigger: bounds, ...fields };
            if (row) Object.assign(portal, { requiresFlag: row.requiresFlag, blockedText: row.text });
            map.portals.push(portal);
        } else {
            const row = lookup(mapId, id);
            if (!row?.label || !row.text) throw Error(`Missing event text ${mapId}/${id}`);
            const { residentX, residentY, tableId, ...details } = fields;
            const event = { id, kind: type, ...bounds, ...details, label: row.label, text: row.text };
            if (residentX !== undefined) event.resident = { x: residentX, y: residentY };
            if (tableId) event.encounterTableId = tableId;
            if (type === 'cannon-zone') {
                if (!details.flag || !Number.isSafeInteger(details.damage) || details.damage < 1)
                    throw Error(`Invalid cannon zone ${mapId}/${id}`);
                (map.cannonZones ??= []).push({ id, ...bounds, label: row.label, text: row.text,
                    disabledFlag: details.flag, damage: details.damage });
                continue;
            }
            if (event.fieldAction === 'foot-cache' || event.fieldAction === 'disable-cannon') event.requiresMode = 'walk';
            if (event.fieldAction === 'breach') {
                if (!event.flag) throw Error(`Missing breach flag ${mapId}/${id}`);
                (map.gates ??= []).push({ ...bounds, requiresFlag: event.flag, text: row.text });
            }
            map.objects.push(event);
        }
    }
    for (const zone of map.cannonZones ?? []) if (!map.objects.some(event => event.fieldAction === 'disable-cannon' && event.flag === zone.disabledFlag))
        throw Error(`Missing control for cannon zone ${mapId}/${zone.id}`);
    const worldEntrance = worldEntranceX === undefined ? undefined : {
        entrance: { x: worldEntranceX, y: worldEntranceY }, returnPoint: { x: worldReturnX, y: worldReturnY, facing: worldFacing },
    };
    return { map, view, worldEntrance };
}

function addHuntingEntrance(world, map, { entrance, returnPoint }, lookup) {
    const area = map.id.split('_')[1];
    const row = lookup(world.id, 'portal.r01.to_' + area);
    const sign = lookup(world.id, 'sign.r01.to_' + area);
    const spawnId = map.evacuation?.targetSpawnId;
    const onPortal = point => world.portals.some(({x,y,trigger}) => (point.x === x && point.y === y) || (trigger
        && point.x >= trigger.x && point.x < trigger.x + trigger.width && point.y >= trigger.y && point.y < trigger.y + trigger.height));
    const passable = point => {
        const x = point.x - world.originX, y = point.y - world.originY;
        const index = y * world.width + x;
        return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < world.width && y < world.height
            && world.walk[index] && world.drive[index] && !onPortal(point);
    };
    if (!row?.requiresFlag || !row.text || !sign?.label || !sign.text || !spawnId || world.spawns[spawnId]
        || !map.spawns.from_world || !map.portals.some(portal=>portal.targetMapId===world.id && portal.targetSpawnId===spawnId)
        || !passable(entrance) || !passable(returnPoint)
        || Math.abs(entrance.x - returnPoint.x) + Math.abs(entrance.y - returnPoint.y) !== 1
        || !['north','south','east','west'].includes(returnPoint.facing)) throw Error('Invalid hunting ground entrance ' + map.id);
    world.spawns[spawnId] = returnPoint;
    world.portals.push({ id: row.id, ...entrance, requiresFlag: row.requiresFlag, blockedText: row.text,
        targetMapId: map.id, targetSpawnId: 'from_world', returnSpawnId: spawnId });
    world.objects.push({ id: sign.id, kind: 'direction', ...entrance, width: 1, height: 1,
        label: sign.label, text: sign.text, unlockFlag: row.requiresFlag });
}

function addRecruitmentMaps(world, towns, root) {
    const readTable = chapterTableReader(path.join(root, path.dirname(routeTable)));
    const rows = readTable(path.basename(routeTable), ['mapId', 'id', 'label', 'text', 'requiresFlag']);
    const entries = new Map(rows.map(row => [`${row.mapId}/${row.id}`, row]));
    if (entries.size !== rows.length) throw Error('Duplicate recruitment route entry');
    function take(mapId, id) {
        const key = `${mapId}/${id}`;
        const entry = entries.get(key);
        entries.delete(key);
        return entry;
    }

    const direction = world.objects.find(object => object.id === 'direction.r01.south');
    direction.text = take(world.id, direction.id).text;
    const gate = take(world.id, 'portal.r01.to_tideworks');
    world.spawns.from_tideworks = { x: 69, y: 94, facing: 'north' };
    world.portals.push({ id: gate.id, x: 69, y: 95, trigger: { x: 68, y: 95, width: 3, height: 1 },
        targetMapId: 'r02_tideworks', targetSpawnId: 'from_world', returnSpawnId: 'from_tideworks',
        requiresFlag: gate.requiresFlag, blockedText: gate.text });

    for (const [mapId, id, recruitment, visitor, resident] of [
        ['r01_pine_room_vehicle', 'npc.r02.mechanic.wen_lan', 'mechanic', { x: 6, y: 3 }, { x: 7, y: 3 }],
        ['r01_dune_room_inn', 'npc.r03.fighter.qiao_lin', 'fighter', { x: 5, y: 7 }, { x: 5, y: 6 }],
    ]) {
        const row = take(mapId, id);
        const map = towns[mapId];
        if (!row || !map || ![visitor, resident].every(({ x, y }) => map.walk[y * map.width + x]))
            throw Error(`Invalid recruit ${mapId}/${id}`);
        map.objects.push({ id, kind: 'facility', ...visitor, width: 1, height: 1, resident, recruitment,
            requiresMode: 'walk', requiresFlag: row.requiresFlag, label: row.label, text: row.text });
    }
    const authored = mapFiles.map(file => readRecruitmentMap(path.join(root, file), take));
    for (const { map, worldEntrance } of authored) if (worldEntrance) addHuntingEntrance(world, map, worldEntrance, take);
    for (const { map } of authored) if (map.evacuation && !world.spawns[map.evacuation.targetSpawnId])
        throw Error(`Unknown evacuation spawn ${map.id}/${map.evacuation.targetSpawnId}`);
    if (entries.size) throw Error(`Unused recruitment route entries ${Array.from(entries.keys()).join(', ')}`);
    return {
        maps: Object.fromEntries(authored.map(({ map }) => [map.id, map])),
        views: Object.fromEntries(authored.map(({ map, view }) => [map.id, view])),
    };
}

module.exports = { addRecruitmentMaps, recruitmentSources };
