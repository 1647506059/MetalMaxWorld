const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { surveyPath } = require('../.logic-build/application/Navigation');
const { movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { facedInteraction } = require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/FieldGuide.ts');

const { maps, views } = build();
const { r08_clinic: clinic, r09_lock: lock, r09_salt: salt, r09_hold: hold } = maps;
const modes = ['walk', 'drive'];
const ferryOpen = { SALT_WINCH: true };
const drained = { LOCK_DRAINED: true };
const lockEntrance = lock.spawns.from_r08_clinic;
const saltEntrance = salt.spawns.from_r09_lock_saltflats;
const route = (map, name) => map.portals.find(portal => portal.id.endsWith('.' + name));
const doorTo = (map, target) => map.portals.find(portal => portal.targetMapId === target.id);
const path = (map, from, to, mode = 'walk', flags = {}) => surveyPath(map, from, [to], mode, flags);
const objectAt = (map, id) => map.objects.find(object => object.id === id);

test('the short pier stays guarded even after cutting the chain and opens only after defeating the anchor',()=>{
    const layers=views[salt.id].layers;
    const road=layers.find(l=>l.name==='Roads').data;
    assert.deepEqual([15,16,17].map(y=>road[y*salt.width+5]),[65,66,67]);
    const berth=objectAt(salt,'enemy.r09.anchor'),box=objectAt(salt,'chest.r09.pier');
    assert.equal(layers.find(l=>l.name==='Structures').data[17*salt.width+5],783);
    assert.deepEqual(box.grantItems,['item.fc.b0']);
    assert.match(box.repeatText,/药车/);
    const open={SALT_ANCHOR_CLEAR:true};
    for(const mode of modes){
        for(const flags of [{},{SALT_CHAIN:true}])
            assert.match(movementBarrier(salt,berth,mode,flags).text,/拖锚兽/);
        assert.ok(path(salt,saltEntrance,berth,mode,open)?.length>1);
        assert.ok(movementBarrier(salt,box,mode,open));
        assert.ok(!portalAt(salt,berth,open));
    }
    const visitor={mapId:salt.id,x:5,y:16,facing:'south'};
    assert.equal(facedInteraction(salt,visitor,[box.id],[box],'inspect')?.id,box.id);
});

test('both lanes of the White Rampart eastern exit support foot and vehicle return', () => {
    for (const [map, start, destination] of [[clinic, clinic.spawns.from_r07_port, lock], [lock, lockEntrance, clinic]]) {
        const portal = doorTo(map, destination);
        for (const mode of modes) for (const y of [portal.y, portal.y + 1]) {
            const threshold = { x: portal.x, y };
            assert.equal(portalAt(map, threshold), portal);
            assert.ok(path(map, start, threshold, mode)?.length > 1);
        }
    }
    assert.deepEqual(clinic.portals.map(portal => portal.targetMapId).sort(), ['r07_port', 'r08_ward', 'r09_lock']);
});

test('person and vehicle ferry decks have separate safe landings on each bank and require the winch on departure only', () => {
    for (const [map, start, target] of [[lock, lockEntrance, salt], [salt, saltEntrance, lock]]) {
        const boarding = modes.map(mode => route(map, 'ferry_' + mode));
        assert.notEqual(boarding[0].returnSpawnId, boarding[1].returnSpawnId);
        assert.notEqual(boarding[0].targetSpawnId, boarding[1].targetSpawnId);
        for (const [index, mode] of modes.entries()) {
            const portal = boarding[index];
            const landing=target.spawns[portal.targetSpawnId];
            const reverse=route(target,'ferry_'+mode);
            assert.equal(landing.x,reverse.x);
            assert.equal(Math.abs(landing.y-reverse.y),1);
            assert.equal(portal.fareKind, 'ferry');
            assert.equal(portal.requiresMode, mode);
            assert.equal(portal.requiresFlag, map === lock ? 'SALT_WINCH' : undefined);
            assert.equal(!!path(map, start, portal, mode), map === salt);
            assert.ok(path(map, start, portal, mode, ferryOpen)?.length > 1);
            assert.equal(path(map, start, portal, modes[1 - index], ferryOpen), undefined);
            for (const key of [portal.targetSpawnId, ...portal.alternateSpawnIds]) {
                const landing = target.spawns[key];
                assert.ok(landing);
                assert.equal(portalAt(target, landing), undefined);
                assert.equal(movementBarrier(target, landing, mode, {}), undefined);
            }
        }
    }
});

test('the salt flats stay free while the drained causeway opens in both directions', () => {
    for (const [map, start] of [[lock, lockEntrance], [salt, saltEntrance]]) {
        const bypass = route(map, 'saltflats');
        const causeway = route(map, 'causeway');
        assert.equal(bypass.fareKind, undefined);
        assert.equal(new Set(map.portals.map(portal => portal.id)).size, map.portals.length);
        const triggers = map.portals.flatMap(portal => Array.from(
            { length: portal.trigger.width * portal.trigger.height },
            (_, index) => `${portal.x + index % portal.trigger.width},${portal.y + Math.floor(index / portal.trigger.width)}`,
        ));
        assert.equal(new Set(triggers).size, triggers.length);
        for (const mode of modes) {
            for (let offset = 0; offset < 2; offset++) {
                assert.ok(path(map, start, { x: bypass.x + offset, y: bypass.y }, mode)?.length > 1);
                const destination = { x: causeway.x + offset, y: causeway.y };
                assert.equal(path(map, start, destination, mode), undefined);
                assert.ok(path(map, start, destination, mode, drained)?.length > 1);
            }
        }
    }
});

test('mechanisms, bounty shore positions and the Salt Ferry services are reachable from the dry routes', () => {
    const examine = [
        [lock, lockEntrance, 'site.r09.valve', 15, 4, 'east'],
        [lock, lockEntrance, 'site.r09.pump', 16, 7, 'north'],
        [lock, lockEntrance, 'site.r09.winch', 14, 6, 'north'],
        [lock, lockEntrance, 'enemy.r09.drill', 16, 3, 'north', 'encounter.bounty.drill'],
        [salt, saltEntrance, 'site.r09.chain', 6, 13, 'south'],
        [salt, saltEntrance, 'enemy.r09.anchor', 5, 15, 'south', 'encounter.bounty.anchor'],
    ];
    for (const [map, start, id, x, y, facing, table] of examine) {
        const position = { mapId: map.id, x, y, facing };
        assert.ok(path(map, start, position)?.length > 1, id);
        const object = facedInteraction(map, position, map.objects.map(site => site.id), map.objects, 'inspect');
        assert.equal(object?.id, id);
        if (table) {
            assert.equal(object.encounterTableId, table);
            assert.ok(path(map, start, position, 'drive')?.length > 1, 'the tank can line up a shot at '+id);
        }
    }
    const shops = ['npc.r09.ferryman', 'npc.r09.master', 'facility.r01.inn', 'facility.r01.equipment', 'facility.r01.vehicle-equipment'];
    for (const [map, start, ids] of [[lock, lockEntrance, ['npc.r09.lockman']], [salt, saltEntrance, shops]]) {
        for (const id of ids) {
            const object = objectAt(map, id);
            assert.ok(path(map, start, object)?.length > 1, id);
            const position = { mapId: map.id, x: object.x, y: object.y, facing: 'north' };
            assert.equal(facedInteraction(map, position, [id], map.objects, 'talk')?.id, id);
        }
    }
    assert.ok(path(salt, saltEntrance, objectAt(salt, 'facility.r01.vehicle-equipment'), 'drive')?.length > 1);
});

test('the ship hold opens after drainage on foot, with a legal chest item and clearance outside', () => {
    const entrance = doorTo(lock, hold);
    const exit = doorTo(hold, lock);
    assert.match(movementBarrier(lock, entrance, 'walk', {}).text, /排水/);
    assert.match(movementBarrier(lock, entrance, 'drive', drained).text, /下车/);
    assert.ok(path(lock, lockEntrance, entrance, 'walk', drained)?.length > 1);
    assert.ok(hold.drive.every(cell => cell === 0));
    assert.ok(exit.alternateSpawnIds.length >= 1);
    for (const key of exit.alternateSpawnIds) {
        const point = lock.spawns[key];
        assert.notDeepEqual(point, lock.spawns[exit.targetSpawnId]);
        assert.equal(movementBarrier(lock, point, 'walk', drained), undefined);
        assert.equal(portalAt(lock, point), undefined);
    }
    const land = hold.spawns[entrance.targetSpawnId];
    const chest = objectAt(hold, 'chest.r09.hold');
    const visitor = { mapId: hold.id, x: 9, y: 4, facing: 'north' };
    assert.equal(chest.fieldAction, 'chest');
    assert.equal(chest.requiresMode, 'walk');
    assert.ok(movementBarrier(hold, chest, 'walk', drained));
    assert.equal(facedInteraction(hold, visitor, [chest.id], hold.objects, 'inspect')?.id, chest.id);
    const items = readFileSync(join(__dirname, '../config/chapter01/personal-items.tsv'), 'utf8').split(/\r?\n/);
    assert.ok(chest.grantItems.every(id => items.some(line => {
        const [itemId, , category] = line.split('\t');
        return itemId === id && category !== 'quest';
    })));
    assert.ok(path(hold, land, visitor)?.length > 1);
    assert.ok(path(hold, visitor, exit)?.length > 1);
    assert.equal(views[hold.id].layers.find(layer => layer.name === 'Structures').data[chest.y * hold.width + chest.x], 783);
});
