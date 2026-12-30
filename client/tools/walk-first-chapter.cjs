/* Used by the native smoke test. Each step goes through a player command or a menu. */
module.exports = async function walkFirstChapter(host) {
    const { snapshot, hero, tank, bag, maps, findRoute, send, fight, stable, checkpoint, install, survey } = host;
    const assert = (value, reason) => { if (!value) throw Error(reason); };
    const map = () => maps[snapshot().map.mapId];
    const has = flag => assert(snapshot().flags[flag], 'Missing story flag: ' + flag);
    const at = (a, b) => a.x === b.x && a.y === b.y;
    const within = (p, object, margin) => p.x >= object.x - margin && p.x < object.x + object.width + margin &&
        p.y >= object.y - margin && p.y < object.y + object.height + margin;
    const approach = (p,object) => {
        const dx = Math.max(object.x-p.x,0,p.x-object.x-object.width+1);
        const dy = Math.max(object.y-p.y,0,p.y-object.y-object.height+1);
        return dx+dy <= 1;
    };
    const portalContains = (portal, point) => portal.trigger ? within(point, portal.trigger, 0) : at(portal, point);

    async function travel(goal, options = {}) {
        const before = map(), path = findRoute(before, hero().position, goal, hero().driver.mode, snapshot().flags);
        for (const direction of path) {
            const r = await send({ type: 'Move', direction });
            assert(r.events.some(e => e.type === 'Moved'), 'Blocked on route from ' + JSON.stringify(hero().position) + ' going ' + direction);
            if (snapshot().pending || map() !== before) { await stable(); return; }
            if (snapshot().battle) await fight();
            if (options.until?.()) return;
        }
        assert(goal(hero().position) || options.until?.(), 'Did not reach destination in ' + before.id);
    }
    const objectById = id => {
        const object = map().objects.find(o => o.id === id);
        assert(object, 'Missing map object: ' + id);
        return object;
    };
    async function investigate(id, action) {
        if (!map().objects.some(object => object.id === id) && id.startsWith('facility.')) {
            const townId = map().parentTownId || map().id;
            const room = Object.values(maps).find(candidate => candidate.parentTownId === townId &&
                candidate.objects.some(object => object.id === id));
            assert(room, 'Missing indoor facility: ' + id);
            await leaveRoom();
            const door = map().portals.find(portal => portal.targetMapId === room.id);
            assert(door, 'Missing town entrance to ' + room.id);
            const mode = door.requiresMode || (room.id.endsWith('_room_vehicle') ? 'drive' : 'walk');
            if (mode === 'drive') await board();
            else await dismount();
            await through(room.id);
        }
        const object = objectById(id);
        await travel(p => approach(p,object) && !map().portals.some(portal => portalContains(portal, p)));
        await send({ type: 'Interact', objectId: id });
        if (action) await send({ type: 'Interact', objectId: id, action });
    }
    async function stepOn(id, flag) {
        const object = objectById(id);
        await travel(p => within(p, object, 0), { until: () => snapshot().flags[flag] });
        has(flag);
    }
    async function through(target) {
        const portal = map().portals.find(p => p.targetMapId === target);
        assert(portal, 'Missing portal to ' + target);
        await travel(p => portalContains(portal, p));
        await stable();
        assert(map().id === target, 'Portal did not enter ' + target);
    }
    async function leaveRoom() {
        if (map().parentTownId) await through(map().parentTownId);
    }
    async function board() {
        if (hero().driver.mode === 'drive') return;
        const parked = tank().position;
        assert(parked.mapId === map().id, 'Parked tank is on another map');
        await travel(p => at(p, parked));
        await send({ type: 'ChangeTravelMode', mode: 'drive' });
    }
    const dismount = () => hero().driver.mode === 'drive' && send({ type: 'ChangeTravelMode', mode: 'walk' });

    assert(map().id === 'r01_lab' && hero().driver.mode === 'walk' && !snapshot().flags.R01_FIRST_TANK, 'Expected an on-foot laboratory opening');
    await checkpoint('laboratory-awakening');
    await investigate('chapter.r01.record');
    await investigate('chapter.r01.toolbag'); has('R01_TOOLBAG');
    await stepOn('chapter.r01.accident', 'R01_ALARM');
    await investigate('chapter.r01.hazard'); has('R01_BULKHEAD');
    await travel(p => p.x === 25 && p.y === 7);
    await stepOn('chapter.r01.collapse', 'R01_FALL');
    await investigate('chapter.r01.power');
    await investigate('chapter.r01.tank_terminal'); has('R01_FIRST_TANK');
    await board();
    assert(tank().vehicle.sp === 20 && tank().vehicle.maxSp === 120 && !tank().vehicle.secondaryGun, 'Starter vehicle loadout is wrong');
    await checkpoint('first-vehicle');
    await through('r01_factory');
    await stepOn('event.r01.h07', 'R01_H07_BATTLE'); has('R01_20MM_REWARD');
    assert(bag().items.filter(i => i.templateId === 'item.r01.20mm').length === 1, 'H-07 must drop exactly one secondary gun');
    const sp = tank().vehicle.sp;
    await install();
    assert(tank().vehicle.secondaryGun === 'item.r01.20mm' && tank().vehicle.sp === sp, 'Installation must equip the gun without repairing armor');
    await checkpoint('first-upgrade');
    await dismount();
    await investigate('chapter.r01.factory_switch'); has('R01_FACTORY_OPEN');
    for (const id of ['notebook','plans','cabinet']) await investigate('chapter.r01.' + id);
    await board(); await through('r01_world');
    await stepOn('story.r01.townsperson', 'R01_FATHER_NEWS');
    await checkpoint('factory-survivor-on-the-road');
    await through('r01_town');
    await dismount(); await investigate('facility.r01.father'); has('R01_HOME');
    assert(hero().actor.hp === hero().actor.maxHp, 'Father did not restore the protagonist');
    await checkpoint('father-reunion');
    await investigate('facility.r01.guild', 'notice'); has('R01_BOUNTY_NOTICE');
    await investigate('facility.r01.vehicle');
    const armorBefore = tank().vehicle.sp, goldBefore = bag().money;
    await send({ type: 'Shop', objectId: 'facility.r01.vehicle', offerId: 'armor' });
    assert(tank().vehicle.sp > armorBefore && Math.round((goldBefore - bag().money) * 10) === tank().vehicle.sp - armorBefore,
        'Paid armor supply mismatch');
    await leaveRoom(); await board(); await through('r01_world');
    if (survey) {
        const parked = tank().position; await dismount();
        // Leave enough room between the two symbols on the full-region survey.
        await travel(p => Math.max(Math.abs(p.x-parked.x),Math.abs(p.y-parked.y)) >= 6);
        await survey(); await board();
    }
    const target = objectById('visible.r01.scrap_guard');
    await travel(p => approach(p,target));
    if (!snapshot().rewards['bounty.r01.rivetjaw']) {
        await send({ type: 'Interact', objectId: target.id });
        assert(snapshot().battle?.sourceObjectId === target.id, 'Visible bounty did not start');
        await fight();
    }
    assert(snapshot().rewards['bounty.r01.rivetjaw'] === 'pending', 'Defeated bounty was not recorded');
    await through('r01_town'); await dismount();
    const before = bag().money;
    await investigate('facility.r01.guild', 'report');
    assert(snapshot().rewards['bounty.r01.rivetjaw'] === 'claimed' && bag().money > before, 'Guild did not pay the bounty');
    const after = bag().money;
    await investigate('facility.r01.guild', 'report'); assert(bag().money === after, 'Guild paid twice');
    await checkpoint('bounty-claimed');
    if (host.provision) await host.provision({investigate, travel});
    await leaveRoom(); await dismount();
};
