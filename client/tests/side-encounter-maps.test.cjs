const assert = require('node:assert/strict');
const { test } = require('node:test');
const { build } = require('../tools/export-v1-content.cjs');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { surveyPath } = loadPresentation('application/Navigation.ts');
const { contains, encounterZoneActive, isEncounterSafe } = loadPresentation('content/definitions/MapDefinition.ts');

const { maps } = build();
const modes = ['walk', 'drive'];
const coalCleared = { COAL_CLEARED: true };
const lockReady = { LOCK_DRAINED: true, SALT_WINCH: true };
const gravelReady = { GRAVEL_POWER: true, GRAVEL_FREIGHT: true };
const portalTo = (map, target, route) => map.portals.find(portal =>
    portal.targetMapId === target && (!route || portal.id.endsWith('.' + route)));
const arrivalFrom = (map, previous, route) => map.spawns[portalTo(maps[previous], map.id, route).targetSpawnId];
const cell = point => ({ x: point.x, y: point.y, width: 1, height: 1 });
const cells = bounds => Array.from({ length: bounds.width * bounds.height }, (_, index) => ({
    x: bounds.x + index % bounds.width, y: bounds.y + Math.floor(index / bounds.width),
}));

const locations = [
    { map: maps.r09_lock, name: 'r09.shore', from: 'r08_clinic', flags: {} },
    { map: maps.r12_coal, name: 'r12.firebreak', from: 'r11_falls', flags: coalCleared },
    { map: maps.r13_yard, name: 'r13.siding', from: 'r13_pass', route: 'main', flags: gravelReady },
];

test('each dangerous pocket is reachable in both travel modes and clear of fixtures and arrivals', () => {
    for (const { map, name, from, route, flags } of locations) {
        assert.equal(map.encounterZones.length, 1, map.id);
        const [zone] = map.encounterZones;
        assert.equal(zone.id, 'zone.' + name);
        assert.equal(zone.tableId, 'encounter.' + name);
        assert.deepEqual(map.encounterRules, { minSteps: 4, maxSteps: 10, chance: 0.22, graceSteps: 6 });

        const interactions = map.objects.flatMap(object => [object, ...(object.resident ? [cell(object.resident)] : [])]);
        const protectedBounds = [
            ...map.portals.map(portal => portal.trigger ?? cell(portal)),
            ...Object.values(map.spawns).map(cell),
            ...map.gates,
            ...interactions.map(bounds => ({
                x: bounds.x - 1, y: bounds.y - 1, width: bounds.width + 2, height: bounds.height + 2,
            })),
        ];
        const arrival = arrivalFrom(map, from, route);
        for (const tile of cells(zone)) {
            assert.ok(encounterZoneActive(zone, tile, flags), map.id);
            assert.ok(!isEncounterSafe(map, tile), map.id);
            assert.ok(!protectedBounds.some(bounds => contains(bounds, tile)), map.id + ' intersects a protected tile');
            for (const mode of modes) {
                assert.ok(surveyPath(map, arrival, [tile], mode, flags)?.length > 1, map.id + ' ' + mode);
            }
        }
    }
    const coal = maps.r12_coal;
    const arrival = arrivalFrom(coal, 'r11_falls');
    for (const mode of modes) {
        assert.equal(surveyPath(coal, arrival, cells(coal.encounterZones[0]), mode, {}), undefined);
    }
});

test('main roads, alternate crossings, and fixed events stay outside the random encounter pockets', () => {
    const lock = maps.r09_lock, coal = maps.r12_coal, yard = maps.r13_yard;
    const clinicArrival = arrivalFrom(lock, 'r08_clinic');
    const fallsArrival = arrivalFrom(coal, 'r11_falls');
    const towerArrival = arrivalFrom(coal, 'r11_tower');
    const mainArrival = arrivalFrom(yard, 'r13_pass', 'main');
    const freightArrival = arrivalFrom(yard, 'r13_pass', 'freight');
    const routes = [
        [lock, clinicArrival, portalTo(lock, 'r09_salt', 'saltflats'), modes, {}],
        [lock, clinicArrival, portalTo(lock, 'r09_salt', 'causeway'), modes, lockReady],
        [lock, clinicArrival, portalTo(lock, 'r09_salt', 'ferry_drive'), ['drive'], lockReady],
        [lock, clinicArrival, portalTo(lock, 'r09_salt', 'ferry_walk'), ['walk'], lockReady],
        [lock, clinicArrival, portalTo(lock, 'r09_hold'), ['walk'], lockReady],
        [coal, fallsArrival, portalTo(coal, 'r11_tower'), modes, {}],
        [coal, towerArrival, portalTo(coal, 'r12_canal'), ['walk'], {}],
        [coal, fallsArrival, portalTo(coal, 'r12_town'), modes, coalCleared],
        [coal, towerArrival, portalTo(coal, 'r12_town'), modes, coalCleared],
        [yard, mainArrival, portalTo(yard, 'r13_hub'), modes, gravelReady],
        [yard, freightArrival, portalTo(yard, 'r13_hub'), modes, gravelReady],
        [yard, freightArrival, portalTo(yard, 'r13_transfer'), ['walk'], gravelReady],
        [yard, mainArrival, { x: 23, y: 7 }, modes, gravelReady],
        [yard, { x: 5, y: 7 }, { x: 23, y: 7 }, modes, gravelReady],
    ];
    for (const [map, from, to, travelModes, flags] of routes) {
        assert.ok(from && to, map.id);
        for (const mode of travelModes) {
            const path = surveyPath(map, from, [to], mode, flags);
            assert.ok(path?.length > 1, map.id + ' ' + (to.id ?? 'bounty approach'));
            assert.ok(path.every(tile => map.encounterZones.every(zone => !encounterZoneActive(zone, tile, flags))),
                map.id + ' ' + (to.id ?? 'bounty approach'));
        }
    }
});
