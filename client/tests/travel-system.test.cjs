const test = require('node:test');
const assert = require('node:assert/strict');
const { World } = require('../.logic-build/simulation/ecs/World');
const { prepareTravel, applyTravel, relocateDriver } = require('../.logic-build/simulation/systems/TravelSystem');

const position = { mapId: 'travel-test', x: 1, y: 2, facing: 'east' };
const map = {
    id: position.mapId, width: 6, height: 5, vehicleFootprint: 1,
    walk: Array(30).fill(1), drive: Array(30).fill(1), portals: [],
};
const east = { type: 'Move', direction: 'east' };
function setup() {
    const ecs = new World();
    const vehicle = (id, wear) => ecs.create({ identity: { persistentId: id }, position, vehicle: { wear } });
    const other = vehicle('tank.other', 40), linked = vehicle('tank.linked', 0);
    ecs.create({ identity: { persistentId: 'other' }, position,
        driver: { actorId: 'other', vehicleId: 'tank.other', mode: 'drive' } });
    const actor = ecs.create({ identity: { persistentId: 'player' }, position,
        driver: { actorId: 'player', vehicleId: 'tank.linked', mode: 'drive' } });
    ecs.flush();
    return { ecs, actor, other, linked, events: [],
        session: { mapId: map.id, movedDistance: 0, encounterDistance: 0, safeDistance: 0 } };
}
function run(context, command, definition = map, flags = {}) {
    const { ecs, session, events } = context;
    const plan = prepareTravel(ecs, 'player', definition, flags, command);
    assert.equal(plan.error, undefined);
    return applyTravel(ecs, session, plan, (type, data) => events.push({ type, data }));
}

test('travel checks and updates the selected driver and linked vehicle components', () => {
    const context = setup();
    const { ecs, actor, other, linked, events } = context;
    assert.ok(run(context, east).entered);
    const parked = { ...position, x: 2 };
    assert.deepEqual(ecs.get(actor, 'position'), parked);
    assert.deepEqual(ecs.get(linked, 'position'), parked);
    assert.deepEqual(ecs.get(other, 'position'), position);

    ecs.set(linked, 'vehicle', { wear: 40 });
    ecs.flush();
    assert.match(prepareTravel(ecs, 'player', map, {}, east).error, /发动机损坏/);
    assert.deepEqual(ecs.get(actor, 'position'), parked);

    run(context, { type: 'ChangeTravelMode', mode: 'walk' });
    run(context, { type: 'Face', direction: 'north' });
    assert.deepEqual(ecs.get(actor, 'position'), { ...parked, facing: 'north' });
    assert.deepEqual(ecs.get(linked, 'position'), parked);
    relocateDriver(ecs, 'player', { ...parked, x: 3, facing: 'north' });
    assert.deepEqual(ecs.get(linked, 'position'), parked);
    run(context, { type: 'ChangeTravelMode', mode: 'drive' });
    assert.deepEqual(ecs.get(actor, 'position'), { ...parked, facing: 'north' });
    assert.deepEqual(ecs.get(linked, 'position'), ecs.get(actor, 'position'));
    assert.deepEqual(events.map(event => event.type), ['Moved', 'TravelModeChanged', 'TravelModeChanged']);
});

test('continuous travel obeys footprint and portal gates before yielding a story transition candidate', () => {
    const context = setup();
    const portal = { id: 'test-door', x: 2, y: 2, requiresFlag: 'door', blockedText: 'Locked',
        targetMapId: 'other-map', targetSpawnId: 'entry', returnSpawnId: 'safe' };
    const definition = { ...map, vehicleFootprint: 2, drive: [...map.drive], portals: [portal] };
    const step = { type: 'Step', direction: 'east', distance: .5 };
    assert.equal(run(context, step, definition), undefined);
    assert.equal(context.session.movedDistance, 0);
    assert.deepEqual(context.events.at(-1), { type: 'Blocked', data: { mapId: map.id, x: 2, y: 2, distance: 0, text: 'Locked' } });
    definition.drive[3 * map.width + 3] = 0;
    assert.equal(run(context, step, definition, { door: true }), undefined);
    assert.match(context.events.at(-1).data.text, /2×2/);

    definition.drive[3 * map.width + 3] = 1;
    const arrival = run(context, step, definition, { door: true });
    assert.deepEqual(arrival, { from: position, to: { ...position, x: 2, offsetX: -.5 },
        entered: true, tileCompleted: false, portal });
    assert.equal(context.session.travelRemainder, .5);
    const centered = run(context, step, definition, { door: true });
    assert.equal(centered.entered, false);
    assert.equal(centered.portal, undefined);
    assert.equal(centered.tileCompleted, true);
    assert.equal(context.session.movedDistance, 1);
    assert.equal(context.session.travelRemainder, 0);
    assert.deepEqual(context.events.map(event => event.type), ['Blocked', 'Blocked', 'PositionAdvanced', 'PositionAdvanced']);
});

test('stopped drivers see the damaged part and the right choice between tools and a workshop',()=>{
    const {ecs,linked,actor}=setup();
    for(const [fault,reason] of [
        [{partDamage:{engine:'broken'}},/发动机损坏.*野外维修/],
        [{partDamage:{chassis:'broken'}},/底盘损坏.*野外维修/],
        [{partDamage:{control:'broken'}},/C装置损坏.*野外维修/],
        [{wear:40},/发动机损坏.*整车磨损.*拖车/],
        [{rental:true,partDamage:{control:'broken'}},/C装置损坏.*租用车.*工坊/]
    ]) {
        ecs.set(linked,'vehicle',fault); ecs.flush();
        for(const command of [east,{type:'Step',direction:'east',distance:.1}]){
            assert.match(prepareTravel(ecs,'player',map,{},command).error,reason);
            assert.deepEqual(ecs.get(actor,'position'),position);
        }
    }
});
