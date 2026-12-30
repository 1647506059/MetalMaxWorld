const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { GameApplication } = require('../.logic-build/application/GameApplication');
const { findRoute } = require('../.logic-build/application/Navigation');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { createHunterStart, hunterRoadSafe, HUNTER_RECYCLER } = require('../.logic-build/simulation/HunterStart');
const { retirementEnding } = require('../.logic-build/simulation/systems/TownLifeSystem');
const { chapterLine } = require('../.logic-build/simulation/ChapterDialogue');
const { chapterObjective } = require('../.logic-build/simulation/systems/ChapterSystem');
const { chapterSideStories } = require('../.logic-build/simulation/systems/ChapterSideStories');
const { RIVETJAW_BOUNTY, RIVETJAW_OBJECT, RIVETJAW_PAYOUT } = require('../.logic-build/content/definitions/BattleDefinition');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { facedInteraction, fieldMarkers, journeyRecord } = loadPresentation('presentation/shared/FieldGuide.ts');
const { counterMenu } = loadPresentation('presentation/shared/CounterMenu.ts');
const { FieldRoute } = loadPresentation('presentation/cocos/FieldRoute.ts');
const { fieldVehicles } = loadPresentation('presentation/shared/FieldProjection.ts');
const { interactionInReach, movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');

const runtime = path.join(__dirname, '../assets/resources/gameplay/v1');
const { maps } = require(path.join(runtime, 'region01.json'));
const manifest = require(path.join(runtime, 'world-chunks.json'));
const chunks = { manifest, async load(key) {
    return { chunk: require(path.join(runtime, manifest.chunks[key] + '.json')), release() {} };
} };
const port = { async prepare(map, spawn, id) {
    return { instanceId: map.id + ':' + id, async activate() {}, dispose() {} };
} };
const protagonist = 'actor.protagonist';
const tank = 'vehicle.first';
const father = 'facility.r01.father';
const part = (app, key, id = protagonist) => app.snapshot.ecs.entities
    .find(entry => entry.components.identity.persistentId === id).components[key];

async function send(app, command) {
    const result = await app.sendWhenReady(command);
    assert.equal(result.ok, true, result.error && JSON.stringify([part(app,'position'),command,result.error]));
    if (result.snapshot.pending) assert.equal(await app.completeSceneTransition(), true, app.currentUpdate.scene.lastError);
    return result;
}

async function follow(app, goal, mode = 'walk', map = maps[app.snapshot.map.mapId], onStep) {
    const route = findRoute(map, part(app, 'position'), goal, mode, app.snapshot.flags);
    for (const direction of route) {
        const result = await send(app, { type: 'Move', direction });
        assert.ok(result.events.some(event => event.type === 'Moved'), JSON.stringify(result.events));
        assert.equal(app.snapshot.battle, null);
        onStep?.(part(app,'position'));
    }
    return route.length;
}

function faceTarget(app, kind = 'talk') {
    const { nearby, fieldObjects } = app.currentUpdate;
    return facedInteraction(maps[app.snapshot.map.mapId], part(app, 'position'), nearby.map(object => object.id), fieldObjects, kind);
}

async function winEncounter(app) {
    const initial = app.snapshot.battle;
    if (!initial) return;
    for (let turns = 0; turns < 20 && app.snapshot.battle.phase === 'command'; turns++) {
        const target = app.snapshot.ecs.entities.map(entry => entry.components.battleUnit)
            .find(unit => unit?.side === 'enemy' && unit.hp > 0);
        await send(app, { type: 'BattleAction', battleId: initial.id,
            action: { type: 'Attack', targetId: target.unitId, weapon: 'main' } });
    }
    assert.equal(app.snapshot.battle.outcome, 'victory');
    await send(app, { type: 'FinishBattle', battleId: initial.id });
}

async function driveField(app, goal) {
    const world = maps.r01_world;
    const directions = findRoute(world, part(app, 'position'), goal, 'drive', app.snapshot.flags);
    for (const direction of directions) {
        await send(app, { type: 'Move', direction });
        await winEncounter(app);
    }
}

test('new hunter walks from home to the recycler, claims the first tank, collects the bounty, recruits and rescues the mechanic without skipping maps', async t => {
    const legacy = new GameWorld(maps).snapshot();
    assert.equal(legacy.map.mapId, 'r01_lab');
    const start = createHunterStart(legacy, maps, '路生');
    let app = new GameApplication(maps, port, 1, start, 5000, chunks);
    t.after(() => app.dispose());
    const ledger = [];
    const track = () => app.subscribeUpdates(({snapshot})=>{
        const money = part({snapshot},'inventory','inventory.party').money;
        if (ledger.at(-1)?.money!==money) ledger.push({map:snapshot.map.mapId,money});
    });
    track();
    assert.equal(await app.start(), true, app.currentUpdate.scene.lastError);
    assert.equal(app.snapshot.map.mapId, 'r01_town_room_father');
    assert.equal(app.snapshot.heroName, '路生');
    assert.equal(part(app, 'actor').hp, part(app, 'actor').maxHp);
    assert.equal(part(app, 'inventory', 'inventory.party').items.filter(item => item.templateId === 'item.heal').length, 3);
    assert.match(chapterObjective(app.snapshot), /父亲/);
    assert.equal(faceTarget(app)?.id, father);
    const handover = part(app,'position');
    assert.deepEqual(faceTarget(app).resident,{x:handover.x,y:handover.y-1});
    assert.equal(handover.facing,'north');
    const briefing = await send(app, { type: 'Interact', objectId: father });
    assert.ok(briefing.events.find(event => event.presentation)?.presentation.lines.some(line => /北岸/.test(line.text)));
    const homeLines=briefing.events.find(event=>event.presentation).presentation.lines;
    assert.equal(homeLines.find(line=>line.speakerId==='actor.protagonist').speakerName,'路生');
    assert.equal(app.snapshot.flags.R01_HUNTER_BRIEFED, true);
    assert.match(chapterObjective(app.snapshot), /北岸/);
    const reminder = await send(app, { type: 'Interact', objectId: father });
    const reminderLines = reminder.events.find(event => event.type === 'Rested').presentation.lines;
    assert.equal(reminderLines[0].speakerName, '父亲');
    assert.match(reminderLines[0].text, /北岸/);
    assert.match(reminderLines.at(-1).text, /HP 已恢复/);
    const stay = retirementEnding(app.snapshot);
    assert.match(chapterLine(stay.receipt), /车钥匙/);
    assert.doesNotMatch(chapterLine(stay.summary), /去北岸领车/);

    await follow(app, point => portalAt(maps.r01_town_room_father,point)?.targetMapId === 'r01_town');
    assert.equal(app.snapshot.map.mapId, 'r01_town');
    await follow(app, point => portalAt(maps.r01_town, point)?.id === 'portal.r01.world');
    assert.equal(app.snapshot.map.mapId, 'r01_world');
    const before = GameWorld.restore(maps, app.save()).snapshot();
    assert.equal(before.flags.R01_FIRST_TANK, undefined);
    assert.equal(before.flags.R01_WAKE, undefined);
    assert.ok(!fieldMarkers(maps.r01_world, before).some(marker => marker.id === tank));
    const marker=fieldMarkers(maps.r01_world,before).find(m=>m.id===HUNTER_RECYCLER);
    assert.match(marker.name,/回收工/);
    assert.deepEqual([marker.x,marker.y],[30,34]);
    assert.deepEqual(fieldVehicles(maps.r01_world, before), []);
    assert.ok(!chapterSideStories(before).some(story => story.title.includes('失踪')));

    const world = maps.r01_world;
    // Build the reference directly from the published road layer, independently
    // of the patrol predicate. Check the live position after every actual move.
    const roads = { ...world, walk: Array.from(world.encounterRoads.cells,cell=>Number(cell==='2')) };
    const goal = point => point.x === 31 && point.y === 34;
    const steps = await follow(app,goal,'walk',world,point=>{
        assert.ok(hunterRoadSafe(world,point,app.snapshot.flags), 'outside the patrol at '+point.x+','+point.y);
    });
    assert.ok(goal(part(app,'position')));
    assert.equal(steps,findRoute(roads,part({snapshot:before},'position'),goal,'walk',before.flags).length);
    assert.equal(app.snapshot.random.encounter, before.random.encounter);
    assert.ok(steps > 30, 'the route crosses multiple published world chunks');
    assert.ok(app.currentUpdate.fieldChunkKeys.length > 1);
    const premature = await app.sendWhenReady({ type: 'ChangeTravelMode', mode: 'drive' });
    assert.match(premature.error, /回收工/);
    await send(app, { type: 'Face', direction: 'south' });
    assert.equal(faceTarget(app),undefined,'the old story trigger is not a person standing in the road');
    for (const mode of ['walk','drive']) {
        assert.equal(movementBarrier(world,marker,mode,before.flags)?.kind,'terrain');
        assert.equal(movementBarrier(world,{x:31,y:35},mode,before.flags),undefined);
    }
    const route = new FieldRoute(()=>{});
    await route.run('recycler',app,maps,()=>false);
    assert.equal(part(app,'position').facing,'west');
    assert.equal(faceTarget(app)?.id, HUNTER_RECYCLER);
    assert.deepEqual(faceTarget(app).resident,{x:marker.x,y:marker.y});
    assert.equal(app.snapshot.random.encounter,before.random.encounter);
    const claim = await send(app, { type: 'Interact', objectId: HUNTER_RECYCLER });
    assert.equal(claim.events.find(event => event.type === 'Story')?.data.vehicleId, tank);
    const claimLines=claim.events.find(event=>event.presentation).presentation.lines;
    assert.equal(claimLines[0].speakerName,'回收工');
    assert.equal(claimLines[1].speakerName,'路生');
    assert.equal(claimLines[1].portraitKey,'speaker-hero');
    assert.equal(app.snapshot.flags.R01_FIRST_TANK, true);
    assert.equal(app.snapshot.flags.R01_HUNTER_BOARDED, undefined);
    assert.match(chapterObjective(app.snapshot), /首次驾驶/);
    assert.ok(fieldMarkers(world, app.snapshot).some(marker => marker.id === tank));
    const talkAgain = await send(app, { type: 'Interact', objectId: HUNTER_RECYCLER });
    assert.ok(!talkAgain.events.some(event => event.type === 'Story'));
    assert.deepEqual(part(app, 'vehicle', tank), part({ snapshot: before }, 'vehicle', tank));

    assert.match(talkAgain.events.find(event=>event.presentation).data.text, /车在路北/);
    await send(app, {type:'Equipment', action:'name', name:'铁豆', vehicleId:tank});
    assert.match(chapterObjective(app.snapshot), /铁豆/);
    assert.doesNotMatch(chapterObjective(app.snapshot), /归途/);
    const board = await send(app, { type: 'ChangeTravelMode', mode: 'drive' });
    assert.ok(board.events.some(event => event.type === 'TravelModeChanged'));
    assert.equal(app.snapshot.flags.R01_HUNTER_BOARDED, true);
    assert.equal(part(app, 'driver').mode, 'drive');
    assert.match(chapterObjective(app.snapshot), /通缉/);
    assert.match(journeyRecord(app.snapshot), /铁豆.*第一次坐上驾驶席/);
    await send(app, {type:'Move', direction:'south'});
    const greeting = await send(app, {type:'Interact', objectId:HUNTER_RECYCLER});
    const spoken = greeting.events.find(event => event.presentation).presentation.lines[0];
    assert.equal(spoken.speakerName, '回收工');
    const post = world.objects.find(o=>o.id===HUNTER_RECYCLER);
    assert.equal(counterMenu(app.snapshot,world,post,'root').title, '北岸过磅处 · 回收工');
    assert.match(spoken.text, /铁豆/);
    assert.doesNotMatch(spoken.text, /车在路北|归途/);
    await send(app, {type:'Move', direction:'north'});
    assert.doesNotMatch(journeyRecord(app.snapshot), /实验|团聚|失踪/);

    await send(app, { type: 'ChangeTravelMode', mode: 'walk' });
    await send(app, { type: 'Move', direction: 'north' });
    assert.equal(app.snapshot.map.mapId, 'r01_factory');
    await send(app, { type: 'Move', direction: 'east' });
    assert.equal(app.snapshot.map.mapId, 'r01_world');
    await send(app, { type: 'ChangeTravelMode', mode: 'drive' });

    await driveField(app, point => portalAt(world, point)?.id === 'portal.r01.rust_river');
    assert.equal(app.snapshot.map.mapId, 'r01_town');
    await send(app, { type: 'ChangeTravelMode', mode: 'walk' });
    await follow(app, point => portalAt(maps.r01_town, point)?.targetMapId === 'r01_town_room_father');
    assert.equal(app.snapshot.map.mapId, 'r01_town_room_father');
    const dad = maps.r01_town_room_father.objects.find(o=>o.id===father).resident;
    const distanceToDad = () => Math.abs(part(app,'position').x-dad.x)+Math.abs(part(app,'position').y-dad.y);
    assert.ok(distanceToDad()>1,'the original service point is across the room');
    await route.run('home',app,maps,()=>false);
    assert.equal(distanceToDad(),1);
    assert.equal(faceTarget(app)?.id,father);
    assert.ok(app.currentUpdate.events.some(event=>event.type==='Rested'));
    const here=part(app,'position');
    const away={west:'east',east:'west',north:'south',south:'north'}[here.facing];
    await send(app,{type:'Face',direction:away});
    await route.run('home',app,maps,()=>false);
    assert.deepEqual(part(app,'position'),here,'already adjacent, turn in place');
    assert.ok(app.currentUpdate.events.some(event=>event.type==='Rested'));
    const ending = retirementEnding(app.snapshot);
    assert.match(chapterLine(ending.receipt), /两只木箱/);
    assert.match(chapterLine(ending.summary), /去北岸领车/);
    assert.deepEqual(GameWorld.restore(maps, app.save()).snapshot().flags, app.snapshot.flags);
    assert.deepEqual(GameWorld.restore(maps, legacy).snapshot().flags, legacy.flags);

    const town = maps.r01_town, guild = maps.r01_town_room_guild, store = maps.r01_town_room_vehicle;
    const toRoom = room => point => portalAt(town, point)?.targetMapId === room;
    const at = (map, id) => point => interactionInReach(map.objects.find(object => object.id === id), point);
    const parked = () => point => {
        const position = part(app, 'position', tank);
        return point.x === position.x && point.y === position.y;
    };
    const visitGuild = async () => {
        await follow(app, toRoom(guild.id));
        await follow(app, at(guild, 'facility.r01.guild'));
    };
    const leaveRoom = async room => follow(app, point => !!portalAt(room, point), part(app, 'driver').mode);

    await leaveRoom(maps.r01_town_room_father);
    await visitGuild();
    await send(app, { type: 'Interact', objectId: 'facility.r01.guild', action: 'notice' });
    assert.equal(app.snapshot.flags.R01_BOUNTY_NOTICE, true);
    await leaveRoom(guild);
    await follow(app, parked());
    await send(app, { type: 'ChangeTravelMode', mode: 'drive' });
    await follow(app, toRoom(store.id), 'drive');
    await follow(app, at(store, 'facility.r01.vehicle'), 'drive');
    const sp = part(app, 'vehicle', tank).sp;
    await send(app, { type: 'Shop', objectId: 'facility.r01.vehicle', offerId: 'armor:full' });
    assert.ok(part(app, 'vehicle', tank).sp > sp);
    await send(app, { type: 'Shop', objectId: 'facility.r01.vehicle', offerId: 'ammo' });
    await leaveRoom(store);
    await follow(app, point => portalAt(town, point)?.targetMapId === world.id, 'drive');
    // Detour to South Bank on the actual streamed map and restart inside the camp.
    await driveField(app,p=>p.x===58 && p.y===78);
    await send(app,{type:'ChangeTravelMode',mode:'walk'});
    await send(app,{type:'Face',direction:'north'});
    const entrance=faceTarget(app,'inspect');
    assert.equal(entrance?.campMapId,'r01_camp_south');
    const parkedOutside=part(app,'position',tank), condition=part(app,'vehicle',tank);
    await send(app,{type:'Interact',objectId:entrance.id});
    assert.equal(app.snapshot.map.mapId,'r01_camp_south');
    await follow(app,p=>p.x===6 && p.y===7);
    await send(app,{type:'Face',direction:'north'});
    assert.equal(faceTarget(app)?.id,'camp.south.keeper');
    await send(app,{type:'Interact',objectId:'camp.south.keeper'});
    await follow(app,p=>p.x===9 && p.y===4);
    await send(app,{type:'Face',direction:'north'});
    assert.equal(faceTarget(app)?.id,'camp.south.trader');
    await send(app,{type:'Interact',objectId:'camp.south.trader'});
    const cash=part(app,'inventory','inventory.party').money;
    await send(app,{type:'Shop',objectId:'camp.south.trader',offerId:'items:item.heal'});
    assert.equal(part(app,'inventory','inventory.party').money,cash-22);
    const saved=app.save(), beforeRestart=app.snapshot;
    app.dispose();
    app=new GameApplication(maps,port,2,JSON.parse(JSON.stringify(saved)),5000,chunks);
    track();
    assert.equal(await app.start(),true,app.currentUpdate.scene.lastError);
    assert.deepEqual(app.snapshot.flags,beforeRestart.flags);
    assert.deepEqual(part(app,'inventory','inventory.party'),part({snapshot:beforeRestart},'inventory','inventory.party'));
    assert.equal(faceTarget(app)?.id,'camp.south.trader');
    await follow(app,p=>p.x===9 && p.y===9);
    assert.equal(app.snapshot.map.mapId,world.id);
    assert.deepEqual(part(app,'position',tank),parkedOutside);
    assert.deepEqual(part(app,'vehicle',tank),condition);
    await follow(app,parked());
    await send(app,{type:'ChangeTravelMode',mode:'drive'});
    await driveField(app, at(world, RIVETJAW_OBJECT));
    await send(app, { type: 'Interact', objectId: RIVETJAW_OBJECT });
    await winEncounter(app);
    assert.equal(app.snapshot.rewards[RIVETJAW_BOUNTY], 'pending');

    await driveField(app, point => portalAt(world, point)?.targetMapId === town.id);
    await send(app, { type: 'ChangeTravelMode', mode: 'walk' });
    await visitGuild();
    const money = part(app, 'inventory', 'inventory.party').money;
    await send(app, { type: 'Interact', objectId: 'facility.r01.guild', action: 'report' });
    assert.equal(app.snapshot.rewards[RIVETJAW_BOUNTY], 'claimed');
    assert.equal(part(app, 'inventory', 'inventory.party').money, money + RIVETJAW_PAYOUT);
    await continueHunt(app,t);
    t.diagnostic('South Bank ledger '+JSON.stringify(ledger));
});

// Continue the same application, inventory, RNG and streamed maps after the first bounty.
// No teleport, snapshot edits or artificial damage. A recruit defends in a normal encounter until down.
async function continueHunt(app,t) {
    const town='r01_town', pine='r01_pine', world='r01_world';
    const mechanic='actor.companion.mechanic', pill='item.fc.b1';
    const position=(id=protagonist)=>part(app,'position',id);
    const vehicle=()=>part(app,'vehicle',tank);
    const bag=()=>part(app,'inventory','inventory.party');
    const mode=()=>part(app,'driver').mode;
    const map=()=>maps[app.snapshot.map.mapId];
    let rescued=false,steps=0,battles=0,firstShot;
    const visit = new Set();
    const act = command => send(app,command);
    async function fight(){
        const start=app.snapshot.battle;
        if (!start) return;
        battles++;
        const practice=!rescued && start.partyIds?.includes(mechanic);
        let actions=0;
        while (app.snapshot.battle.phase==='command') {
            const s=app.snapshot,b=s.battle,actorId=b.activeMemberId||protagonist;
            const target=s.ecs.entities.map(e=>e.components.battleUnit).find(u=>u?.side==='enemy'&&u.hp>0);
            assert.ok(++actions<180,'encounter did not resolve '+JSON.stringify([position(),target?.name,vehicle(),b.log?.slice(-3)]));
            let action;
            if (practice&&!rescued) {
                const down=part(app,'actor',mechanic).hp===0;
                action=down && actorId===protagonist ? {type:'Item',actorId,itemId:'revive_pill',targetId:mechanic}
                    : {type:'Defend',actorId};
            } else {
                const driving=part(app,'driver',actorId).mode==='drive';
                action={type:'Attack',actorId,targetId:target.unitId,weapon:driving?'main':'personal'};
            }
            const round=await act({type:'BattleAction',battleId:b.id,action});
            if (!firstShot && vehicle().mainGun==='item.r01.long_cannon') {
                const fired=round.events.find(e=>e.data.mainGunId);
                if(fired) {
                    assert.equal(fired.data.mainGunId,'item.r01.long_cannon');
                    assert.equal(fired.data.ammoAfter,31);
                    firstShot=map().title;
                }
            }
            if(action.type==='Item'){
                assert.ok(part(app,'actor',mechanic).hp>0);
                assert.ok(!bag().items.some(i=>i.templateId===pill));
                rescued=true;
            }
        }
        assert.equal(app.snapshot.battle.outcome,'victory');
        await act({type:'FinishBattle',battleId:start.id});
    }
    async function walk(goal) {
        const path=findRoute(map(),position(),goal,mode(),app.snapshot.flags);
        for(const direction of path){
            const step=await act({type:'Move',direction});
            assert.ok(step.events.some(e=>e.type==='Moved'),JSON.stringify([position(),direction,step.events.map(e=>e.data)]));
            steps++;
            await fight();
        }
    }
    async function cross(to){
        const from=map();
        await walk(p=>portalAt(from,p)?.targetMapId===to);
        assert.equal(map().id,to,from.id+' -> '+to);
        visit.add(to);
    }
    async function at(id){
        const object=map().objects.find(o=>o.id===id);
        assert.ok(object,id);
        await walk(p=>interactionInReach(object,p,1));
    }
    const ride=mode=>act({type:'ChangeTravelMode',mode});
    async function board(){
        const car=position(tank);
        assert.equal(car.mapId,map().id);
        await walk(p=>p.x===car.x&&p.y===car.y);
        await ride('drive');
    }
    async function trade(objectId,offerId,equipNow=false){
        await at(objectId);
        await act({type:'Shop',objectId,offerId,equipNow});
    }

    await cross(town);
    await cross(town+'_room_tools');
    const money=bag().money;
    await trade('facility.r01.tools','sell:item.heal');
    assert.ok(bag().money>money);
    await cross(town);
    await cross(town+'_room_equipment');
    await trade('facility.r01.equipment','buy:item.r01.carbine',true);
    await cross(town);
    await board();
    await cross(town+'_room_vehicle');
    await trade('facility.r01.vehicle-equipment','buy:part.r01.cargo_engine',true);
    const rounds=vehicle().ammo, funds=bag().money;
    const counter=map().objects.find(o=>o.id==='facility.r01.vehicle-equipment');
    const before=app.snapshot;
    const gun=counterMenu(before,map(),counter,'buy').options.find(o=>o.action.page.offerId==='buy:item.r01.long_cannon');
    assert.match(gun.detail,/45炮 → 55炮/);
    assert.match(gun.counterBody,new RegExp(funds+' → '+(funds-220)+' G'));
    const deal=counterMenu(before,map(),counter,gun.action.page).options.find(o=>o.label==='购买并装备');
    assert.equal(deal.enabled,true);assert.equal(deal.detail,gun.detail);
    const purchase=await act(deal.action.command);
    const receipt=purchase.events.find(e=>e.type==='Interaction').data.text;
    assert.ok(receipt.includes('45炮已入库，余弹 '+rounds+' 发'));
    assert.equal(bag().money,funds-220);
    assert.equal(vehicle().ammo,32);
    assert.equal(bag().items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,rounds);
    await trade('facility.r01.vehicle','armor:full');
    await cross(town);await cross(world);
    await cross('r02_tideworks');
    await at('enemy.r02.scrap');
    await act({type:'Interact',objectId:'enemy.r02.scrap'});
    await fight();
    assert.ok(app.snapshot.flags.TIDEWORKS_PUMP_CLEAR);
    assert.ok(firstShot);
    t.diagnostic(JSON.stringify({funds,receipt,firstShot,ammoAfterFirstShot:31}));
    await cross(world);await cross(pine);
    await ride('walk');
    await cross(pine+'_room_tools');
    await trade('facility.r01.tools','sell:item.heal');
    await trade('facility.r01.tools','buy:'+pill);
    await cross(pine);
    await cross(pine+'_room_vehicle');
    const objectId='npc.r02.mechanic.wen_lan';
    await at(objectId);
    await act({type:'Party',action:'recruit',objectId});
    assert.ok(app.snapshot.flags.PARTY_MECHANIC);
    await cross(pine);
    await board();
    await cross(world);
    await cross(town);
    assert.ok(rescued, 'the return journey must include an actual knockout and revival');
    await ride('walk');
    await cross(town+'_room_father');
    await at(father);
    await act({type:'Interact',objectId:father});
    const save=app.save(),reload=GameWorld.restore(maps,save).snapshot();
    assert.equal(reload.rewards[RIVETJAW_BOUNTY],'claimed');
    assert.equal(reload.map.mapId,'r01_town_room_father');
    assert.equal(part({snapshot:reload},'partyMember',mechanic).recovery,undefined);
    assert.ok(part({snapshot:reload},'actor',mechanic).hp>0);
    assert.equal(part({snapshot:reload},'inventory','inventory.party').campPurchases.pineRevive,1);
    assert.equal(part({snapshot:reload},'vehicle',tank).mainGun,'item.r01.long_cannon');
    assert.equal(part({snapshot:reload},'vehicle',tank).ammo,vehicle().ammo);
    assert.deepEqual(part({snapshot:reload},'inventory','inventory.party'),bag());
    t.diagnostic(JSON.stringify({steps,battles,visited:[...visit],ammo:vehicle().ammo,money:bag().money,mechanic:part(app,'actor',mechanic).hp}));
}


test('a hunter returning on foot after a reload gets the current news without reclaiming the vehicle', () => {
    for (const [reward, notice, bell, expected] of [
        [undefined, false, false, /铁豆/], [undefined, true, false, /岔路/],
        ['pending', true, false, /记得去领/], ['claimed', true, false, /运料车就排上了队/],
        ['claimed', true, true, /铜钟/], ['pending', true, true, /记得去领/],
    ]) {
        const save = createHunterStart(new GameWorld(maps).snapshot(), maps, '路生');
        Object.assign(save.flags, {R01_FIRST_TANK:true, R01_HUNTER_BOARDED:true, R01_SURFACE:true});
        if (notice) save.flags.R01_BOUNTY_NOTICE = true;
        if (bell) save.flags.R03_BELL_HUNG = true;
        if (reward) save.rewards[RIVETJAW_BOUNTY] = reward;
        save.map.mapId = 'r01_world';
        Object.assign(part({snapshot:save},'position'), {mapId:'r01_world',x:31,y:34,facing:'south'});
        Object.assign(part({snapshot:save},'position',tank), {mapId:'r01_town',x:7,y:6});
        part({snapshot:save},'vehicle',tank).name = '铁豆';
        const world = GameWorld.restore(maps,save);
        const result = world.dispatch(1,{type:'Interact',objectId:HUNTER_RECYCLER});
        assert.equal(result.ok,true,result.error);
        const event = result.events.find(entry=>entry.presentation?.objectId === HUNTER_RECYCLER);
        assert.equal(event.type,'Interaction');
        assert.match(event.data.text,expected);
        assert.match(event.presentation.lines[0].text,expected);
        assert.doesNotMatch(event.data.text, /车在路北/);
        assert.deepEqual(part(result,'position',tank),part({snapshot:save},'position',tank));
        assert.deepEqual(result.snapshot.rewards,save.rewards);
        assert.match(journeyRecord(result.snapshot), /铁豆/);
    }
});

test('an unclaimed tank cannot be boarded during a battle in its parking space', () => {
    const native = maps.r01_world;
    const testMap = { ...native, encounterRoads: undefined, safeZones: [],
        encounterRules: { minSteps: 1, chance: 1, graceSteps: 1 },
        encounterZones: [{ id:'fixture', x:30, y:33, width:2, height:2, tableId:'encounter.r01.wilderness',
            backgroundKey: 'battle.bg.r01.wilderness', enabled:true }] };
    const registry = { ...maps, r01_world: testMap };
    const start = createHunterStart(new GameWorld(registry).snapshot(), registry, '路生');
    start.map.mapId = testMap.id;
    start.ecs.entities.find(entry => entry.components.driver).components.position = { mapId: testMap.id, x:31, y:34, facing:'north' };
    const world = GameWorld.restore(registry, start);
    assert.equal(world.dispatch(1, { type: 'Move', direction: 'north' }).ok, true);
    assert.ok(world.snapshot().battle);
    const result = world.dispatch(2, { type: 'BattleAction', battleId: world.snapshot().battle.id,
        action: { type: 'ChangeTravelMode', mode: 'drive' } });
    assert.equal(result.ok, false);
    assert.match(result.error, /验收/);
    assert.equal(part({ snapshot: world.snapshot() }, 'driver').mode, 'walk');
});

test('home, notebook and southern road inspections stay consistent across both openings and reloads', () => {
    for (const [mapId,x,y,id,current,legacy] of [
        ['r01_town_room_father',3,3,'site.r01.photo',/离合/,/寻人启事/],
        ['r01_factory',28,5,'chapter.r01.notebook',/小时候画的战车/,/原身/],
        ['r01_world',67,93,'direction.r01.south',/检修通道/,/报平安/],
    ]) {
        for (const hunter of [true,false]) {
            const initial = new GameWorld(maps).snapshot();
            const save = hunter ? createHunterStart(initial, maps, '路生') : structuredClone(initial);
            Object.assign(save.flags, { R01_HOME:true, R01_FIRST_TANK:true, R01_SURFACE:true });
            save.map.mapId = mapId;
            Object.assign(part({snapshot:save}, 'position'), {mapId,x,y,facing:'north'});
            const world = GameWorld.restore(maps,save);
            const nearby = world.nearbyObjects().find(object => object.id === id);
            assert.ok(nearby, id);
            const result = world.dispatch(1, {type:'Interact', objectId:id});
            assert.equal(result.ok,true,result.error);
            const event = result.events.find(event => event.presentation?.objectId === id);
            assert.match(event.data.text, hunter ? current : legacy);
            assert.equal(event.presentation.lines[0].text, event.data.text);
            assert.equal(event.presentation.lines[0].objectName, nearby.label);
            if (hunter) assert.doesNotMatch(event.data.text, legacy);
            if (id === 'chapter.r01.notebook') {
                assert.equal(nearby.label, hunter ? '旧记事本' : '被没收的笔记');
                const restored = GameWorld.restore(maps, result.snapshot);
                assert.ok(restored.snapshot().flags.R01_NOTEBOOK);
                assert.equal(restored.dispatch(2, {type:'Interact', objectId:id}).ok, false);
                assert.equal(part({snapshot:restored.snapshot()},'inventory','inventory.party').items
                    .filter(item => item.templateId === 'item.personal_notebook').length,1);
            }
        }
    }
});

test('father looks at the actual mounted or stored H-07 gun once, only when its vehicle is back in town',()=>{
    const {recovered20mm,recovered20mmInstance,vehicleLoad}=require('../.logic-build/simulation/systems/VehicleSystem');
    const talk=world=>{
        const result=world.dispatch(world.snapshot().commandSequence+1,{type:'Interact',objectId:father});
        assert.equal(result.ok,true,result.error);
        return result.events.find(e=>e.type==='Rested').presentation.lines;
    };
    for(const mounted of [false,true]){
        const start=createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
        Object.assign(start.flags,{R01_FIRST_TANK:true,R01_HUNTER_BOARDED:true,R01_H07_BATTLE:true,R01_20MM_REWARD:true});
        const car=part({snapshot:start},'vehicle',tank),bag=part({snapshot:start},'inventory','inventory.party');
        car.name='铁豆';car.ammo=3;car.sp=8;
        if(mounted){
            car.secondaryGun=recovered20mm;
            car.maxSp=vehicleLoad(car).armorLimit;
            bag.equippedIds={secondaryGun:recovered20mmInstance};
            start.flags.R01_20MM_EQUIP=true;
        }else bag.items.push({templateId:recovered20mm,instanceId:recovered20mmInstance});
        const away=GameWorld.restore(maps,start);
        assert.doesNotMatch(talk(away).map(line=>line.text).join(''),/铁箍|铁豆/);
        assert.equal(away.snapshot().flags.R01_FATHER_GUN_CHECK,undefined);
        const home=structuredClone(away.snapshot());
        Object.assign(part({snapshot:home},'position',tank),maps.r01_town.spawns.garage,{mapId:'r01_town'});
        const world=GameWorld.restore(maps,home);
        const lines=talk(world);
        assert.match(lines[0].text,new RegExp(`铁豆.*装甲 8/${car.maxSp}.*还剩 3 发`));
        assert.equal(lines[1].speakerId,'npc.r01.town.father');
        assert.match(lines[1].text,mounted ? /副炮架/ : /箱里/);
        assert.ok(lines[1].portraitKey);
        assert.equal(lines[2].speakerName,'路生');assert.ok(lines[2].portraitKey);
        assert.match(lines.at(-1).text,/HP 已恢复/);
        assert.deepEqual(part({snapshot:world.snapshot()},'vehicle',tank),car);
        assert.deepEqual(part({snapshot:world.snapshot()},'inventory','inventory.party'),bag);
        assert.match(journeyRecord(world.snapshot()),/铁箍/);
        const loaded=GameWorld.restore(maps,world.snapshot());
        assert.equal(loaded.snapshot().flags.R01_FATHER_GUN_CHECK,true);
        assert.doesNotMatch(talk(loaded).map(line=>line.text).join(''),/铁箍|绑在胳膊/);
    }
});
test('a hunter can approach H-07 from the surface, visit both laboratory floors and drive out again', async t => {
    const start = createHunterStart(new GameWorld(maps).snapshot(), maps, '路生');
    Object.assign(start.flags, { R01_FIRST_TANK:true, R01_HUNTER_BOARDED:true, R01_SURFACE:true, R01_FACTORY_OPEN:true });
    start.map.mapId = 'r01_world';
    Object.assign(part({snapshot:start},'position'), part({snapshot:start},'position',tank));
    part({snapshot:start},'driver').mode = 'drive';
    const app = new GameApplication(maps,port,1,start,5000,chunks);
    t.after(() => app.dispose());
    assert.equal(await app.start(),true,app.currentUpdate.scene.lastError);
    const go = (x,y) => follow(app,p => p.x === x && p.y === y, part(app,'driver').mode);
    const inspect = id => send(app,{type:'Interact',objectId:'chapter.r01.'+id});
    await send(app,{type:'Move',direction:'north'});
    assert.equal(app.snapshot.map.mapId,'r01_factory');
    await go(17,13);
    await send(app,{type:'Move',direction:'west'});
    assert.equal(app.snapshot.battle?.sourceObjectId,'event.r01.h07');
    await winEncounter(app);
    assert.equal(app.snapshot.flags.R01_H07_BATTLE,true);
    await go(3,13);
    assert.equal(app.snapshot.map.mapId,'r01_lab');
    assert.equal(app.snapshot.flags.R01_FALL,true);
    assert.equal(app.snapshot.flags.R01_WAKE,undefined);
    assert.ok(fieldMarkers(maps.r01_lab,app.snapshot).some(marker => marker.id === 'chapter.r01.power'));
    const oldSave = structuredClone(app.snapshot);
    delete oldSave.flags.R01_FALL;
    assert.equal(GameWorld.restore(maps,oldSave).snapshot().flags.R01_FALL,true);
    await send(app,{type:'ChangeTravelMode',mode:'walk'});
    await go(23,15);
    assert.match((await inspect('lift_return')).events[0].data.text,/电闸/);
    await go(25,14);
    await inspect('power');
    await go(23,15);
    const down = (await inspect('lift_return')).events.find(event => event.type === 'LiftTravel');
    assert.equal(down?.data.direction,'down');
    assert.doesNotMatch(down.data.text,/醒来/);
    await go(3,5);
    assert.equal(app.snapshot.flags.R01_ALARM,true);
    assert.match((await inspect('record')).events[0].data.text,/腕带编号/);
    await go(27,7);
    assert.equal((await inspect('collapse')).events[0].data.direction,'up');
    assert.doesNotMatch(journeyRecord(app.snapshot),/醒来|目睹实验失控|团聚|失踪/);
    await go(34,15);
    await send(app,{type:'ChangeTravelMode',mode:'drive'});
    await go(35,15);
    assert.equal(app.snapshot.map.mapId,'r01_factory');
    await go(34,13);
    assert.equal(app.snapshot.map.mapId,'r01_world');
    assert.equal(part(app,'driver').mode,'drive');
    assert.equal(part(app,'inventory','inventory.party').items.filter(item=>item.templateId==='item.r01.20mm').length,1);
});

test('losing to H-07 with no ammunition leaves the surface ramp reachable for resupply', () => {
    const save = createHunterStart(new GameWorld(maps).snapshot(),maps,'路生');
    Object.assign(save.flags,{ R01_FIRST_TANK:true, R01_HUNTER_BOARDED:true, R01_FACTORY_OPEN:true, R01_SURFACE:true });
    save.map.mapId = 'r01_factory';
    const start = { snapshot:save };
    for (const id of [protagonist,tank]) Object.assign(part(start,'position',id), {mapId:'r01_factory',x:17,y:13,facing:'west'});
    part(start,'driver').mode = 'drive';
    part(start,'vehicle',tank).ammo = 0;
    const world = GameWorld.restore(maps,save);
    let seq = 0;
    const act = command => {
        const result = world.dispatch(++seq,command);
        assert.equal(result.ok,true,result.error);
        return result.snapshot;
    };
    const { battle } = act({type:'Move',direction:'west'});
    for (let i=0; i<150 && world.snapshot().battle.phase==='command'; i++)
        act({type:'BattleAction',battleId:battle.id,action:{type:'Defend'}});
    assert.equal(world.snapshot().battle.outcome,'defeat');
    const snapshot = act({type:'FinishBattle',battleId:battle.id});
    assert.equal(snapshot.flags.R01_H07_BATTLE,undefined);
    assert.deepEqual(part({snapshot},'vehicle',tank), part(start,'vehicle',tank));
    assert.deepEqual(part({snapshot},'position'), {...maps.r01_factory.spawns.from_surface,mapId:'r01_factory'});
    const { pending } = act({type:'Move',direction:'east'});
    assert.equal(act({type:'CommitTransition',transitionId:pending.id}).map.mapId,'r01_world');
});

test('new hunter follows the sketch from the repair shop to the forest, saves the bearing and drives away',async t=>{
    const {vehicleRegister}=loadPresentation('presentation/shared/FieldGuide.ts');
    const start=createHunterStart(new GameWorld(maps).snapshot(),maps,'林生');
    let app=new GameApplication(maps,port,1,start,5000,chunks);
    t.after(()=>app.dispose());
    assert.ok(await app.start());
    const id='vehicle.workshop.sandlark', site='salvage.r01.sandlark';
    const page=()=>vehicleRegister(maps,app.snapshot).find(row=>row.template===id);
    const onMap=()=>fieldMarkers(maps.r01_world,app.snapshot).some(pin=>pin.id===site);
    const scan=async()=> (await send(app,{type:'Expedition',action:'scan'})).events.find(event=>event.type==='Interaction').data;
    assert.doesNotMatch(page().body,/东四格|信号方位/);
    await send(app,{type:'Interact',objectId:father});
    await follow(app,p=>p.x===8 && p.y===2);
    await send(app,{type:'Face',direction:'north'});
    const box=faceTarget(app,'inspect');
    assert.equal(box.id,'chest.r01.father.crate');
    await send(app,{type:'Interact',objectId:box.id});
    assert.ok(page().body.includes(box.repeatText));
    assert.match(page().body,/东四格.*南四格/);
    await follow(app,p=>portalAt(maps.r01_town_room_father,p)?.targetMapId==='r01_town');
    await follow(app,p=>portalAt(maps.r01_town,p)?.id==='portal.r01.world');
    assert.equal(app.snapshot.map.mapId,'r01_world');
    assert.equal((await scan()).signalId,undefined);
    assert.equal(onMap(),false);
    for(const dir of ['east','east','east','east','south']) await send(app,{type:'Move',direction:dir});
    assert.equal((await scan()).signalId,site);
    assert.equal(onMap(),true);
    const saved=JSON.parse(JSON.stringify(app.save()));
    app.dispose();
    app=new GameApplication(maps,port,1,saved,5000,chunks);
    assert.ok(await app.start());
    assert.match(page().body,/信号方位.*南侧约 3 格/);
    assert.ok(onMap());
    await send(app,{type:'Move',direction:'west'});
    await send(app,{type:'Move',direction:'south'});
    const diagonal=await scan();
    assert.equal(diagonal.signalId,site);
    assert.match(diagonal.text,/东 1 格，南 2 格/);
    assert.match(page().body,/东 1 格，南 2 格/);
    for(const dir of ['east','south','south']) await send(app,{type:'Move',direction:dir});
    assert.equal(faceTarget(app,'inspect')?.id,site);
    assert.match(page().body,/就在脚下/);
    await send(app,{type:'Interact',objectId:site});
    await send(app,{type:'Expedition',action:'acquire',objectId:site,vehicleId:id});
    assert.ok(page().owned);
    assert.match(page().body,/主炮　45炮　6\/32 发\n副炮　未装备\nS-E　ATM导弹　2\/8 发/);
    assert.doesNotMatch(page().body,/手绘图|信号方位|脚下/);
    assert.equal(onMap(),false);
    await send(app,{type:'Expedition',action:'board',vehicleId:id});
    assert.equal(part(app,'driver').vehicleId,id);
    assert.equal(part(app,'driver').mode,'drive');
    assert.ok(!app.snapshot.flags.R01_FIRST_TANK);
    assert.match(chapterObjective(app.snapshot),/回收工|北岸/);
});
