const assert = require('node:assert/strict');
const test = require('node:test');
const { findRoute } = require('../.logic-build/application/Navigation');
const { enemies, encounterTables } = require('../.logic-build/content/definitions/BattleDefinition');
const { contains, isEncounterSafe, movementBarrier, portalAt } = require('../.logic-build/content/definitions/MapDefinition');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { Random } = require('../.logic-build/simulation/random/Random');
const { encounterBounty, fieldBounties } = require('../.logic-build/simulation/systems/FieldBountySystem');
const { vehicleAmmoCapacity } = require('../.logic-build/simulation/systems/VehicleSystem');
const { maps } = require('../tools/export-v1-content.cjs').build();

const heroId = 'actor.protagonist';
const guildId = 'r01_town_room_guild';
const counterId = 'facility.r01.guild';
const bountyCommand = (action, bounty) => ({ type: 'FieldBounty', action, objectId: counterId, bountyId: bounty.id });
const send = (world, command) => world.dispatch(world.snapshot().commandSequence + 1, command);
const components = (snapshot, id) => snapshot.ecs.entities.find(entity => entity.components.identity?.persistentId === id).components;
const inventory = snapshot => snapshot.ecs.entities.find(entity => entity.components.inventory).components.inventory;

function relocate(save, map, point, mode) {
    const staged = structuredClone(save);
    const hero = components(staged, heroId);
    hero.driver.mode = mode;
    hero.position = { ...point, mapId: map.id };
    staged.map.mapId = map.id;
    if (mode === 'drive') {
        const vehicle = components(staged, hero.driver.vehicleId);
        vehicle.position = { ...hero.position };
        vehicle.vehicle.sp = vehicle.vehicle.maxSp;
        vehicle.vehicle.ammo = vehicleAmmoCapacity(vehicle.vehicle);
    }
    return staged;
}

function startGuild(save) {
    const starting = save || new GameWorld(maps).snapshot();
    const office = maps[guildId].objects.find(object => object.id === counterId);
    const staged = relocate(starting, maps[guildId], { x: office.x, y: office.y, facing: 'north' }, 'walk');
    staged.flags.R01_HOME = true;
    staged.flags.R01_FIRST_TANK = true;
    return GameWorld.restore(maps, staged);
}

function chooseStep(map, zone, flags, mode) {
    for (let y = zone.y; y < zone.y + zone.height; y++) {
        for (let x = zone.x; x < zone.x + zone.width - 1; x++) {
            const point = { x, y, facing: 'east' };
            const next = { x: x + 1, y };
            if (isEncounterSafe(map, next) || portalAt(map, next) || map.objects.some(object => object.kind === 'visible-enemy' && contains(object,next)))
                continue;
            if (map.encounterZones.find(candidate => candidate.enabled && !candidate.unlockFlag && contains(candidate,next)) !== zone)
                continue;
            if (!movementBarrier(map, point, mode, flags) && !movementBarrier(map, next, mode, flags)) return point;
        }
    }
}

function seedFor(pick) {
    for (let seed = 1; seed < 5000; seed++) {
        const rng = new Random(seed);
        rng.next();
        const bountyRoll = rng.next();
        if (pick === 'second' ? bountyRoll >= .15 && bountyRoll < .30 : bountyRoll < .15) return seed;
    }
    throw new Error('No deterministic seed found.');
}

function startEncounter(save, bounty, pick) {
    const map = maps[bounty.mapId];
    const zone = map.encounterZones.find(candidate => candidate.id === bounty.zoneId);
    const drive = chooseStep(map, zone, save.flags, 'drive');
    const from = drive || chooseStep(map, zone, save.flags, 'walk');
    assert.ok(from, bounty.label + ' has a reachable field cell');
    const staged = relocate(save, map, from, drive ? 'drive' : 'walk');
    staged.map.safeDistance = 0;
    staged.map.encounterDistance = map.encounterRules.maxSteps;
    staged.random.encounter = seedFor(pick);
    const world = GameWorld.restore(maps, staged);
    const stepped = send(world, { type: 'Move', direction: 'east' });
    assert.equal(stepped.ok, true, stepped.error);
    assert.equal(world.snapshot().battle?.bountyId, bounty.id);
    return world;
}

function fight(world, bounty) {
    for (let turn = 0; turn < 30 && world.snapshot().battle.phase === 'command'; turn++) {
        const snapshot = world.snapshot();
        const target = snapshot.ecs.entities.find(entity => entity.components.battleUnit?.side === 'enemy' && entity.components.battleUnit.hp > 0);
        const weapon = components(snapshot, heroId).driver.mode === 'drive' ? 'main' : 'personal';
        const result = send(world, {
            type: 'BattleAction', battleId: snapshot.battle.id,
            action: { type: 'Attack', weapon, targetId: target.components.battleUnit.unitId },
        });
        assert.ok(result.ok, result.error);
    }
    assert.equal(world.snapshot().battle.outcome, 'victory');
    const finish = send(world, { type: 'FinishBattle', battleId: world.snapshot().battle.id });
    assert.equal(finish.snapshot.rewards[bounty.id], 'pending');
    assert.match(finish.events.find(event => event.data.id === 'FieldBounty').data.text, /领取赏金/);
    return finish.snapshot;
}

test('seventeen local bounties have distinct enemy formations and registered hunting grounds', () => {
    const guild = startGuild();
    assert.equal(fieldBounties.length + 1, 17);
    const mapsAndZones = new Map(), registeredIds = new Set();
    for (const bounty of fieldBounties) {
        assert.ok(!registeredIds.has(bounty.id));
        registeredIds.add(bounty.id);
        assert.ok(bounty.areaName.length > 0 && bounty.hint.length > 5);
        assert.ok(encounterTables[bounty.tableId].every(formation => formation.enemies.every(id => enemies[id])));
        const map = maps[bounty.mapId];
        const key = map.id+'/'+bounty.zoneId;
        const zone = map.encounterZones.find(candidate => candidate.id === bounty.zoneId);
        if (!mapsAndZones.has(key)) {
            mapsAndZones.set(key, zone);
            const start = map.spawns.from_town || map.spawns.from_world || map.spawns.from_tideworks;
            const route = findRoute(map, start, point => contains(zone,point) && !isEncounterSafe(map,point), 'walk', guild.snapshot().flags);
            assert.ok(route.length, key + ' is reachable on foot from its scene arrival');
        }
        const inquiry = send(guild, bountyCommand('notice', bounty));
        assert.ok(inquiry.ok, inquiry.error);
        assert.ok(inquiry.events[0].data.text.includes(bounty.areaName));
        const staged = structuredClone(guild.snapshot());
        for (const other of fieldBounties) {
            if (other.id !== bounty.id) delete staged.flags[other.id+'.seen'];
        }
        const hunt = startEncounter(staged, bounty, 'first');
        const firstEnemy = hunt.snapshot().ecs.entities.find(entity => entity.components.battleUnit?.side === 'enemy').components.battleUnit;
        assert.equal(firstEnemy.definitionId, encounterTables[bounty.tableId][0].enemies[0]);
    }
    assert.equal(mapsAndZones.size, 13);
});

const {chapterNpcsData}=require('../.logic-build/content/registries/chapter-npcs.generated');
const {enemyMove}=require('../.logic-build/content/definitions/BattleDefinition');
const {loadPresentation}=require('./helpers/presentation-loader.cjs');
const {surveyRoute,routeFrame,zoomSurveyWindow,surveyZoomLevels}=loadPresentation('presentation/shared/RegionSurvey.ts');
const {conversationTopics,fieldMarkers,fieldTargets,bountyLandmark,bountyWaypoint,witnessWaypoint,parkingWaypoint,bountyPoster}=loadPresentation('presentation/shared/FieldGuide.ts');
const newGrounds=['r04_oilworks','r05_spillway','r06_freight'];

test('every field notice shares its pose with the battlefield and differs from its escort in colour and size',()=>{
    const {monsterPose}=loadPresentation('presentation/shared/BattleScene.ts');
    const monsters=structuredClone(require('../assets/resources/gameplay/v1/monsters-animations.json'));
    monsters.monsters.push({id:'r03_windlock_keeper',texture:'keeper',frames:[{rect:{x:0,y:0,width:192,height:128}}]});
    const palettes=new Set(),save=startGuild().snapshot();
    for(const bounty of fieldBounties){
        const poster=bountyPoster(save,bounty),pose=monsterPose({monsters},poster.enemy);
        assert.match(pose.tint,/^#[0-9a-f]{6}$/);palettes.add(pose.tint);
        for(let frame=1;frame<4;frame++){
            const shot=monsterPose({monsters},poster.enemy,frame);
            assert.equal(shot.tint,pose.tint);assert.equal(shot.scale,pose.scale);
        }
        for(const id of encounterTables[bounty.tableId][0].enemies.slice(1)){
            const escort=monsterPose({monsters},id);
            assert.notEqual(pose.tint,escort.tint);
            if(enemies[id].spriteId===enemies[poster.enemy].spriteId)assert.ok(pose.scale>escort.scale);
        }
    }
    assert.equal(palettes.size,fieldBounties.length);
});

test('witness topics follow each notice independently without accepting, paying or hiding the local bounty',()=>{
    const {counterMenu}=loadPresentation('presentation/shared/CounterMenu.ts');
    const guild=startGuild();
    for(const b of fieldBounties){
        const {report}=b, profile=chapterNpcsData.profiles[report.npcId];
        const [mapId,id]=Object.entries(chapterNpcsData.placements).find(([,npc])=>npc===report.npcId)[0].split('/');
        const save=relocate(guild.snapshot(),maps[mapId],{x:0,y:0,facing:'north'},'walk');
        const topics=()=>conversationTopics(id,save,maps[mapId].parentTownId);
        save.heroName='松子';
        const witness=()=>topics().find(t=>t.label.includes(b.label));
        const check=(phase,verb)=>{
            const before=structuredClone(save);
            const topic=witness();
            assert.equal(topic.label,verb+' · '+b.label);
            const map=maps[mapId], object=map.objects.find(o=>o.id===id);
            const menu=page=>counterMenu(save,map,object,page,maps[map.parentTownId]);
            const root=menu('root');
            const offers=root.options.some(o=>o.action.page==='news') ? menu('news') : root;
            const option=offers.options.find(o=>o.label===topic.label);
            assert.deepEqual(option?.action.dialogue,topic.presentation,b.label);
            const {lines}=topic.presentation;
            assert.equal(lines.length,2);
            assert.deepEqual(lines.map(l=>l.bountyId),[undefined,b.id]);
            assert.deepEqual(lines.map(l=>[l.kind,l.speakerId,l.speakerName,l.portraitKey,l.text]),[
                ['speech',heroId,save.heroName,'speaker-hero',report.questions[phase]],
                ['speech',report.npcId,profile.name,profile.portraitKey,report[phase]],
            ]);
            assert.equal(topic.text,lines.map(l=>l.speakerName+'：'+l.text).join('\n'));
            assert.deepEqual(save,before);
        };
        assert.equal(new Set(Object.values(report.questions)).size,4);
        check('rumor','打听');
        assert.equal(save.flags[b.id+'.seen'],undefined);
        save.flags.R01_HOME=false;assert.equal(witness(),undefined);save.flags.R01_HOME=true;
        const notice=send(guild,bountyCommand('notice',b));
        const lines=notice.events.find(e=>e.data.id===b.id).presentation.lines;
        assert.equal(lines[0].speakerId,'npc.r01.town.guild');
        assert.equal(lines.at(-1).bountyId,b.id);
        assert.equal(lines.at(-1).speakerId,report.npcId);assert.equal(lines.at(-1).text,report.tracking);
        save.flags[b.id+'.seen']=true;
        check('tracking','追查');
        save.rewards[b.id]='pending';check('pending','报捷');
        save.rewards[b.id]='claimed';check('aftermath','近况');
        assert.equal(new Set([report.rumor,report.tracking,report.pending,report.aftermath]).size,4);
    }
});

test('all six hunting radios connect the named hero to the right witness, without accepting or paying a bounty',()=>{
    const stations=fieldBounties.filter(b=>b.radio);
    assert.equal(stations.length,6);
    const source=startGuild().snapshot();
    for(const b of stations) {
        const map=maps[b.mapId], sign=bountyLandmark(map,b);
        assert.equal(sign.id,b.radio.objectId);
        const profile=chapterNpcsData.profiles[b.report.npcId];
        assert.equal(new Set(Object.values(b.radio.calls).map(call=>call.answer)).size,4);
        assert.equal(new Set(Object.values(b.radio.calls).map(call=>call.observation)).size,4);
        for(const mode of ['drive','walk']) {
            const save=relocate(source,map,{x:sign.x,y:sign.y,facing:'south'},mode);
            save.heroName='苇子';
            const other=stations.find(o=>o.id!==b.id&&o.mapId===b.mapId);
            save.rewards[other.id]='claimed';
            const visit=()=>send(GameWorld.restore(maps,save),{type:'Interact',objectId:sign.id});
            for(const phase of ['rumor','tracking','pending','aftermath']){
                if(phase==='tracking')save.flags[b.id+'.seen']=true;
                if(phase==='pending')save.rewards[b.id]='pending';
                if(phase==='aftermath')save.rewards[b.id]='claimed';
                const result=visit();assert.ok(result.ok,result.error);
                const [intro,question,answer]=result.events[0].presentation.lines;
                assert.deepEqual([intro,question,answer].map(l=>l.bountyId),[undefined,undefined,b.id]);
                assert.equal(intro.kind,'inspect');
                assert.ok(intro.text.startsWith(b.radio.calls[phase].observation+'\n'));
                assert.equal(result.snapshot.flags[b.id+'.radio'],phase==='tracking' ? true : undefined);
                assert.equal(result.snapshot.flags[other.id+'.radio'],undefined);
                assert.ok(intro.text.includes(profile.name));
                assert.deepEqual([question.speakerId,question.speakerName,question.portraitKey,question.text],
                    [heroId,save.heroName,'speaker-hero',b.radio.calls[phase].question]);
                assert.deepEqual([answer.speakerId,answer.speakerName,answer.portraitKey,answer.text],
                    [b.report.npcId,profile.name,profile.portraitKey,b.radio.calls[phase].answer]);
                assert.equal(result.snapshot.flags[b.id+'.seen'],save.flags[b.id+'.seen']);
                assert.deepEqual(result.snapshot.rewards,save.rewards);
                assert.equal(inventory(result.snapshot).money,inventory(save).money);
                assert.equal(result.snapshot.map.encounterDistance,save.map.encounterDistance);
            }
            save.flags.R01_HOME=false;
            const ordinary=visit().events[0].presentation.lines;
            assert.equal(ordinary.length,1);assert.equal(ordinary[0].text,sign.text);
        }
    }
});

test('only a call on the matching hunt records a combat tip and it survives saving and leaving the site',()=>{
    for (const b of fieldBounties.filter(target=>target.radio)) {
        const map=maps[b.mapId], sign=map.objects.find(o=>o.id===b.radio.objectId);
        const guide=map.objects.find(o=>o.id.endsWith('.guide'));
        const inspect=(from,object)=>send(GameWorld.restore(maps,relocate(from,map,
            {x:object.x,y:object.y,facing:'north'},'walk')),{type:'Interact',objectId:object.id});
        const seed=structuredClone(startGuild().snapshot());
        seed.flags[b.id+'.seen']=true;
        const entry=inspect(seed,guide);
        assert.ok(entry.ok,entry.error);
        assert.deepEqual(entry.snapshot.flags,seed.flags);
        const first=inspect(seed,sign);
        assert.ok(first.ok,first.error);
        const away=startGuild(JSON.parse(JSON.stringify(first.snapshot))).snapshot();
        assert.equal(away.flags[b.id+'.radio'],true);
        const repeat=inspect(away,sign);
        assert.ok(repeat.ok,repeat.error);
        assert.deepEqual(repeat.snapshot.flags,away.flags);
        assert.deepEqual(repeat.snapshot.rewards,seed.rewards);
    }
});

test('a full wallet retains pending notices and never reports a payout until money fits',()=>{
    const b=fieldBounties.find(b=>b.radio), save=structuredClone(startGuild().snapshot());
    save.rewards[b.id]='pending';
    inventory(save).money=Number.MAX_SAFE_INTEGER;
    const refused=send(startGuild(save),bountyCommand('report',b));
    assert.match(refused.events[0].data.text,/赏金给你留着/);
    assert.equal(inventory(refused.snapshot).money,Number.MAX_SAFE_INTEGER);
    assert.equal(refused.snapshot.rewards[b.id],'pending');
    const small=structuredClone(refused.snapshot);
    inventory(small).money=0.1;
    const awarded=send(startGuild(small),bountyCommand('report',b));
    const reloaded=startGuild(awarded.snapshot).snapshot();
    assert.equal(inventory(reloaded).money,b.payout+0.1);
    assert.equal(reloaded.rewards[b.id],'claimed');
    const lighter=structuredClone(refused.snapshot);inventory(lighter).money-=b.payout;
    const paid=send(startGuild(lighter),bountyCommand('report',b));
    assert.equal(inventory(paid.snapshot).money,Number.MAX_SAFE_INTEGER);
    assert.equal(paid.snapshot.rewards[b.id],'claimed');
});

test('the new grounds connect to the overworld, post two messages and mark the correct hunting areas',()=>{
    const field=maps.r01_world;
    for(const mapId of newGrounds){
        const map=maps[mapId], entrance=field.portals.find(portal=>portal.targetMapId===mapId);
        const from=field.spawns[entrance.returnSpawnId];
        const bounty=fieldBounties.filter(b=>b.mapId===mapId);
        assert.equal(bounty.length,2);
        const initial=startGuild().snapshot();
        for(const mode of ['walk','drive']){
            const game=GameWorld.restore(maps,relocate(initial,field,from,mode));
            const dir=entrance.x>from.x?'east':entrance.x<from.x?'west':entrance.y>from.y?'south':'north';
            const step=send(game,{type:'Move',direction:dir});
            assert.equal(step.snapshot.pending?.targetMapId,mapId);
            const arrival=send(game,{type:'CommitTransition',transitionId:step.snapshot.pending.id});
            assert.equal(arrival.snapshot.map.mapId,mapId);
            assert.deepEqual(components(arrival.snapshot,heroId).position,{...map.spawns.from_world,mapId});
            const exit=map.portals.find(p=>p.targetMapId===field.id);
            const route=findRoute(map,map.spawns.from_world,pos=>portalAt(map,pos)===exit,mode,initial.flags);
            for(const direction of route) assert.ok(send(game,{type:'Move',direction}).ok);
            const back=send(game,{type:'CommitTransition',transitionId:game.snapshot().pending.id});
            assert.equal(back.snapshot.map.mapId,field.id);
            assert.equal(portalAt(field,components(back.snapshot,heroId).position),undefined);
        }
        const guide=map.objects.find(o=>o.id.endsWith('.guide'));
        const atGuide=relocate(initial,map,{x:guide.x,y:guide.y,facing:'north'},'walk');
        const inspect=save=>send(GameWorld.restore(maps,save),{type:'Interact',objectId:guide.id});
        const first=inspect(atGuide);
        assert.ok(first.ok,first.error);
        const posted=event=>event.presentation.lines.filter(line=>line.kind==='speech').map(line=>line.text);
        assert.deepEqual(posted(first.events[0]),bounty.map(b=>b.report.rumor));
        assert.ok(!fieldMarkers(map,first.snapshot).some(m=>m.role==='threat'));
        for(const b of bounty){
            assert.ok(b.hint.includes('('+entrance.x+','+entrance.y+')'));
            const gate=bountyLandmark(field,b);
            const pin=fieldMarkers(field,initial).find(m=>m.id===gate.id);
            assert.deepEqual([pin.role,pin.x,pin.y],['exit',entrance.x,entrance.y]);
            atGuide.flags[b.id+'.seen']=true;
            const zone=map.encounterZones.find(z=>z.id===b.zoneId);
            const sign=bountyLandmark(map,b);
            assert.ok(contains(zone,sign));
            assert.equal(map.title+sign.label,b.areaName);
            assert.ok(b.report.tracking.includes(sign.label));
            const other={...sign,id:'sign.unrelated',label:'去往别处'};
            assert.equal(bountyLandmark({...map,objects:[other,...map.objects]},b).id,sign.id);
            const marker=fieldMarkers(map,atGuide).find(m=>m.id===sign.id);
            assert.equal(marker.role,'threat');assert.ok(marker.name.includes(b.label));
            for(const mode of ['walk','drive']){
                const route=findRoute(map,map.spawns.from_world,p=>contains(zone,p)&&!isEncounterSafe(map,p),mode,atGuide.flags);
                assert.ok(route.length,b.zoneId+' '+mode);
            }
        }
        assert.deepEqual(posted(inspect(atGuide).events[0]),bounty.map(b=>b.report.tracking));
        atGuide.rewards[bounty[0].id]='claimed';atGuide.rewards[bounty[1].id]='pending';
        const cleared=inspect(atGuide);
        assert.deepEqual(posted(cleared.events[0]),[bounty[0].report.aftermath,bounty[1].report.pending]);
        assert.ok(!fieldMarkers(map,cleared.snapshot).some(m=>m.role==='threat'));
    }
});

test('searching every notice ends at the first encounter tile, respecting travel mode, safe areas and the first call',()=>{
    const {trailSummary}=loadPresentation('presentation/shared/RegionSurvey.ts');
    const seed=structuredClone(startGuild().snapshot());
    seed.flags.R01_FATHER_NEWS=true;
    for(const target of fieldBounties) for(const mode of ['walk','drive']){
        const map=maps[target.mapId],p=map.spawns.from_town ?? map.spawns.from_world ?? map.spawns.from_tideworks;
        const s=relocate(seed,map,p,mode);
        s.flags[target.id+'.seen']=true;
        const route=state=>{
            const pin=bountyWaypoint(maps,state,target);
            const mark=fieldMarkers(map,state).find(m=>m.id===pin.id);
            return surveyRoute(map,state,mark);
        };
        if(target.radio){
            const first=route(s);
            assert.equal(first.search,undefined);
            assert.match(first.arrival,/按 E 调查/);
            const stop=first.points.at(-1);
            const visit=relocate(s,map,{...stop,facing:first.facing},first.mode);
            const call=send(GameWorld.restore(maps,visit),{type:'Interact',objectId:target.radio.objectId});
            assert.ok(call.ok,call.error);
            assert.ok(route(call.snapshot).search.length);
            s.flags[target.id+'.radio']=true;
        }
        const before=structuredClone(s),leg=route(s);
        assert.ok(leg.search.length,target.label);
        assert.equal(leg.facing,undefined);
        assert.deepEqual(s,before);
        const inArea=point=>leg.search.some(a=>a.x===point.x && a.y===point.y);
        assert.ok(inArea(leg.points.at(-1)));
        assert.ok(!leg.points.slice(0,-1).some(inArea));
        for(const tile of leg.search){
            assert.equal(movementBarrier(map,tile,leg.mode,s.flags),undefined);
            assert.equal(portalAt(map,tile),undefined);
            assert.ok(!isEncounterSafe(map,tile));
            assert.equal(map.encounterZones.find(z=>z.enabled && (!z.unlockFlag || s.flags[z.unlockFlag]) && contains(z,tile))?.id,target.zoneId);
        }
        if(target.label==='芦潮响螺' && mode==='drive') assert.match(leg.text,/下车步行/);
        for(const here of [leg.points.at(-1),leg.search.at(-1)]){
            const roaming=relocate(s,map,{...here,facing:'south'},leg.mode);
            roaming.map.safeDistance=2;
            const arrived=route(roaming);
            assert.equal(arrived.points.length,1);
            assert.equal(arrived.text,'已进猎区　走动搜寻');
            assert.equal(trailSummary(maps,roaming,{target}).direction,arrived.text);
        }
    }
});

test('a hunt map frames the whole driving area and paints its dots under the route and pins',()=>{
    const {paintRegionSurvey}=loadPresentation('presentation/shared/RegionSurvey.ts');
    const target=fieldBounties.find(b=>b.label==='拒水旧泵'),map=maps[target.mapId];
    const s=relocate(startGuild().snapshot(),map,map.spawns.from_world,'drive');
    s.flags[target.id+'.seen']=true;
    const mark=fieldMarkers(map,s).find(m=>m.id===bountyWaypoint(maps,s,target).id);
    const leg=surveyRoute(map,s,mark),bounds={x:0,y:0,width:map.width,height:map.height};
    const canvas={width:650,height:340},fit=routeFrame(bounds,canvas,leg.points,mark,leg.search);
    const frame=zoomSurveyWindow(bounds,fit.center,surveyZoomLevels[fit.zoomIndex],canvas);
    assert.equal(leg.search.length,4);
    for(const tile of leg.search) assert.ok(contains(frame,tile));
    const colors=[];
    paintRegionSurvey({terrain:[],markers:[mark]},frame,mark,(color,x,y,w,h)=>{
        assert.ok(x>=0 && x+w<=canvas.width && y>=0 && y+h<=canvas.height);
        colors.push(color);
    },canvas,undefined,leg);
    assert.equal(colors.filter(c=>c==='#ff9647').length,leg.search.length);
    assert.ok(colors.lastIndexOf('#ff9647')<colors.indexOf('#ffe560'));
    assert.ok(colors.lastIndexOf('#ffe560')<colors.indexOf(mark.color));
});

test('a rumor points only to the public desk until its own poster is read, across all sixteen witness locations',()=>{
    const {savedMapTrail,restoreMapTrail,trailWaypoint}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {trailSummary}=loadPresentation('presentation/shared/RegionSurvey.ts');
    const guild=structuredClone(startGuild().snapshot());
    guild.flags.R01_FATHER_NEWS=true;
    for(const target of fieldBounties){
        const [id]=Object.entries(chapterNpcsData.placements).find(([,npc])=>npc===target.report.npcId)[0].split('/');
        const map=maps[id],visit=relocate(guild,map,map.spawns.from_town??map.spawns.entrance,'walk');
        const raw=savedMapTrail({target,notice:true});
        assert.deepEqual(raw,{kind:'notice',bountyId:target.id});
        const trail=restoreMapTrail(visit,raw);
        assert.ok(trail?.notice);
        const first=trailWaypoint(maps,visit,trail);
        assert.ok(fieldMarkers(map,visit).some(m=>m.id===first.id && m.role==='exit'),target.label);
        assert.ok(trailSummary(maps,visit,trail).direction.includes('步行'),target.label);
        assert.equal(bountyWaypoint(maps,visit,target),undefined);
        const atDesk=trailSummary(maps,guild,trail);
        assert.equal(atDesk.heading,'看榜　'+target.label);
        assert.equal(atDesk.place,'锈河公会　野外通缉');
        assert.match(atDesk.direction,/按 E 交谈/);
        assert.ok(!visit.flags[target.id+'.seen']);
        visit.flags[target.id+'.seen']=true;
        assert.deepEqual(restoreMapTrail(visit,raw),{target});
        visit.rewards[target.id]='claimed';
        assert.equal(restoreMapTrail(visit,raw),undefined);
    }
});
test('saved routes need a known notice, follow pending rewards and never add a witness to the scrapyard contract',()=>{
    const {savedMapTrail,restoreMapTrail}=loadPresentation('presentation/shared/FieldGuide.ts');
    const {trailSummary}=loadPresentation('presentation/shared/RegionSurvey.ts');
    const {RIVETJAW_BOUNTY}=require('../.logic-build/content/definitions/BattleDefinition');
    const seed=structuredClone(startGuild().snapshot());
    const jaw=savedMapTrail({});
    assert.equal(jaw.bountyId,RIVETJAW_BOUNTY);
    assert.equal(restoreMapTrail(seed,jaw),undefined);
    seed.flags.R01_BOUNTY_NOTICE=true;
    assert.deepEqual(restoreMapTrail(seed,jaw),{});
    assert.equal(restoreMapTrail(seed,{...jaw,kind:'witness'}),undefined);
    seed.rewards[RIVETJAW_BOUNTY]='pending';
    const returnTrip=trailSummary(maps,seed,restoreMapTrail(seed,jaw));
    assert.match(returnTrip.heading,/领赏.*铆牙/);assert.match(returnTrip.place,/1000 G/);
    assert.match(returnTrip.direction,/按 E 交谈/);
    seed.rewards[RIVETJAW_BOUNTY]='claimed';
    assert.equal(restoreMapTrail(seed,jaw),undefined);
    for(const raw of [undefined,null,{},'hunt',true,[],{kind:'hunt',bountyId:'unknown'}])assert.equal(restoreMapTrail(seed,raw),undefined);
    for(const target of fieldBounties){
        const s=structuredClone(seed),hunt=savedMapTrail({target}),witness=savedMapTrail({target,witness:true});
        assert.equal(restoreMapTrail(s,hunt),undefined);
        assert.equal(restoreMapTrail(s,witness),undefined);
        s.flags[target.id+'.seen']=true;
        assert.equal(restoreMapTrail(s,hunt).target.id,target.id);
        assert.equal(restoreMapTrail(s,{...hunt,kind:'pin'}),undefined);
        s.rewards[target.id]='pending';
        const summary=trailSummary(maps,s,restoreMapTrail(s,{...hunt,payout:0}));
        assert.equal(summary.heading,'领赏　'+target.label);
        assert.match(summary.direction,/按 E 交谈/);
        assert.ok(summary.place.includes(target.payout+' G'));
        s.rewards[target.id]='claimed';
        assert.equal(restoreMapTrail(s,hunt),undefined);
        assert.equal(restoreMapTrail(s,witness).witness,true);
        s.flags.R01_HOME=false;
        assert.equal(restoreMapTrail(s,witness),undefined);
    }
});

test('journal witness routes end at real interaction positions for all 16 speakers and survive payout',()=>{
    const state=structuredClone(startGuild().snapshot());
    state.flags.R01_FATHER_NEWS=true;
    for (const b of fieldBounties) {
        assert.equal(witnessWaypoint(maps,state,b),undefined);
        const [id,objectId]=Object.entries(chapterNpcsData.placements).find(([,npc])=>npc===b.report.npcId)[0].split('/');
        const map=maps[id], start=map.spawns.from_town ?? map.spawns.entrance;
        const visit=relocate(state,map,start,'walk');
        visit.flags[b.id+'.seen']=true;
        const point=witnessWaypoint(maps,visit,b);
        assert.equal(point?.id,objectId);
        const mark=fieldMarkers(map,visit).find(m=>m.id===point.id);
        const leg=surveyRoute(map,visit,mark);
        assert.ok(leg?.facing,b.label);
        const end={...leg.points.at(-1),facing:leg.facing};
        const world=GameWorld.restore(maps,relocate(visit,map,end,leg.mode));
        const target=fieldTargets(map,{snapshot:world.snapshot(),nearby:world.nearbyObjects(),fieldObjects:world.fieldObjects()});
        if (target.inspect?.campMapId) {
            assert.equal(target.inspect.id,objectId);
            assert.match(surveyRoute(map,world.snapshot(),mark).text,/按 E 进营/);
            assert.ok(send(world,{type:'Interact',objectId}).ok);
            assert.ok(send(world,{type:'CommitTransition',transitionId:world.snapshot().pending.id}).ok);
            const inside=world.snapshot(), camp=maps[inside.map.mapId], person=witnessWaypoint(maps,inside,b);
            assert.equal(chapterNpcsData.placements[camp.id+'/'+person.id],b.report.npcId);
            const pin=fieldMarkers(camp,inside).find(m=>m.id===person.id), path=surveyRoute(camp,inside,pin);
            const meet=GameWorld.restore(maps,relocate(inside,camp,{...path.points.at(-1),facing:path.facing},'walk'));
            const goal=fieldTargets(camp,{snapshot:meet.snapshot(),nearby:meet.nearbyObjects(),fieldObjects:meet.fieldObjects()});
            assert.equal(goal.talk?.id,person.id,b.label);
            assert.match(surveyRoute(camp,meet.snapshot(),pin).text,/按 E 交谈/);
            assert.ok(send(meet,{type:'Interact',objectId:person.id}).ok);
        } else {
            assert.equal(target.talk?.id,objectId,b.label);
            assert.match(surveyRoute(map,world.snapshot(),mark).text,/按 E 交谈/);
            assert.ok(send(world,{type:'Interact',objectId}).ok);
        }
        for(const status of ['pending','claimed']){
            visit.rewards[b.id]=status;
            assert.deepEqual(witnessWaypoint(maps,visit,b),point);
        }
        visit.flags.R01_HOME=false;
        assert.equal(witnessWaypoint(maps,visit,b),undefined);
    }
});

test('finding a parked tank walks to boarding range, skips drive-only exits and respects ownership',()=>{
    const origin=maps.r01_world;
    const parked=relocate(startGuild().snapshot(),origin,origin.spawns.from_town,'drive');
    assert.equal(parkingWaypoint(maps,parked),undefined);
    const s=structuredClone(GameWorld.restore(maps,relocate(parked,origin,{x:71,y:51,facing:'west'},'walk')).snapshot());
    const marker=fieldMarkers(origin,s).find(m=>m.id===parkingWaypoint(maps,s).id);
    const leg=surveyRoute(origin,s,marker);
    assert.equal(leg.mode,'walk');
    assert.deepEqual(leg.points.at(-1),{x:69,y:51});
    assert.equal(leg.arrival,'按 V 上车');
    const world=GameWorld.restore(maps,relocate(s,origin,{...leg.points.at(-1),facing:'west'},'walk'));
    assert.equal(surveyRoute(origin,world.snapshot(),marker).points.length,1);
    assert.ok(send(world,{type:'ChangeTravelMode',mode:'drive'}).ok);
    for(const id of newGrounds){
        const map=maps[id], a=relocate(s,map,map.spawns.from_world,'walk');
        const pin=parkingWaypoint(maps,a);
        const exit=fieldMarkers(map,a).find(m=>m.id===pin.id);
        assert.equal(exit.role,'exit');
        assert.equal(portalAt(map,surveyRoute(map,a,exit).points.at(-1)).targetMapId,origin.id);
        const locked={...map,portals:map.portals.map(p=>({...p,requiresMode:'drive'}))};
        assert.equal(parkingWaypoint({...maps,[id]:locked},a),undefined);
    }
    s.flags.R01_HUNTER_START=true;s.flags.R01_FIRST_TANK=false;
    assert.equal(parkingWaypoint(maps,s),undefined);
});

test('witness, hunt and return routes use distinct doors, allow dismounting, and frame a complete detour',()=>{
    const state=structuredClone(startGuild().snapshot()), oil=fieldBounties.find(b=>b.label==='油皮甲螺');
    const walker=fieldBounties.find(b=>b.label==='拆桥行者');
    Object.assign(state.flags,{R01_FATHER_NEWS:true,[oil.id+'.seen']:true,[walker.id+'.seen']:true});
    const visit=(id,spawn)=>relocate(state,maps[id],maps[id].spawns[spawn],'drive');
    const leg=(s,target)=>{
        const map=maps[s.map.mapId],mark=fieldMarkers(map,s).find(m=>m.id===target?.id);
        assert.ok(mark);
        const route=surveyRoute(map,s,mark);
        assert.ok(route?.points.length,mark.name);
        return {...route,mark};
    };
    const world=visit('r01_world','from_town');
    const market=leg(world,witnessWaypoint(maps,world,oil));
    assert.equal(portalAt(maps.r01_world,market.points.at(-1)).targetMapId,'r01_pine');
    const plant=leg(world,bountyWaypoint(maps,world,oil));
    assert.equal(portalAt(maps.r01_world,plant.points.at(-1)).targetMapId,oil.mapId);
    const town=visit('r01_pine','south_gate');
    assert.equal(witnessWaypoint(maps,town,oil).id,'door.r01_pine_room_tools');
    const indoors=visit('r01_pine_room_tools','entrance');
    const counter=leg(indoors,witnessWaypoint(maps,indoors,oil));
    assert.equal(counter.mode,'walk');assert.match(counter.text,/下车步行2格/);
    assert.deepEqual(counter.points.at(-1),{x:3,y:4});assert.equal(counter.facing,'north');
    const yard=visit(walker.mapId,'from_world'),map=maps[walker.mapId];
    const toSign=leg(yard,bountyWaypoint(maps,yard,walker));
    assert.ok(toSign.points.some(p=>p.y===6 && p.x===22));
    for (const canvas of [{width:780,height:430},{width:504,height:660},{width:390,height:150}]){
        const bounds={x:0,y:0,width:map.width,height:map.height};
        const fit=routeFrame(bounds,canvas,toSign.points,toSign.mark);
        const frame=zoomSurveyWindow(bounds,fit.center,surveyZoomLevels[fit.zoomIndex],canvas);
        for(const p of [...toSign.points,toSign.mark])
            assert.ok(p.x+.5>=frame.x && p.y+.5>=frame.y && p.x+.5<frame.x+frame.width && p.y+.5<frame.y+frame.height);
    }
    yard.rewards[walker.id]='pending';
    assert.equal(leg(yard,bountyWaypoint(maps,yard,walker)).mark.id,'portal.r06.to_world');
});

test('the journal marks every active hunt and guides the party back through unlocked gates only',()=>{
    const state=structuredClone(startGuild().snapshot());
    Object.assign(state.flags,{R01_FATHER_NEWS:true,PARTY_FIGHTER:true});
    const visit=(id,s=state)=>relocate(s,maps[id],{x:1,y:1,facing:'south'},'walk');
    const marker=(id,b)=>{
        const s=visit(id), step=bountyWaypoint(maps,s,b);
        assert.ok(step, id+' '+b?.label);
        const mark=fieldMarkers(maps[id],s).find(m=>m.id===step.id);
        assert.ok(mark,step.id);
        return {...step,...mark};
    };
    for(const target of fieldBounties) {
        assert.equal(bountyWaypoint(maps,state,target),undefined);
        state.flags[target.id+'.seen']=true;
        const zone=maps[target.mapId].encounterZones.find(z=>z.id===target.zoneId);
        const site=marker(target.mapId,target);
        assert.equal(site.role,'threat');
        assert.ok(site.name.includes(target.label));assert.ok(contains(zone,site));
        assert.ok(!isEncounterSafe(maps[target.mapId],site));
        assert.equal(marker(guildId,target).role,'exit');
        const card=bountyPoster(state,target);
        assert.equal(card.status,'追查');assert.equal(enemies[card.enemy].name,target.label);
        assert.equal(card.payout,target.payout);
    }
    const oldRoad=fieldBounties.filter(b=>b.zoneId==='zone.r01.wilderness');
    const shared=marker('r01_world',oldRoad[0]);
    assert.ok(oldRoad.every(b=>shared.name.includes(b.label)));
    const locked=fieldBounties.find(b=>b.mapId==='r03_windlock');
    state.flags.PARTY_FIGHTER=false;
    assert.equal(bountyWaypoint(maps,visit('r01_world'),locked),undefined);
    state.flags.PARTY_FIGHTER=true;
    assert.equal(marker('r01_world',locked).id,'portal.r01.to_tideworks');
    const sample=fieldBounties.find(b=>b.mapId==='r06_freight');
    state.rewards[sample.id]='pending';
    assert.equal(marker(sample.mapId,sample).id,'portal.r06.to_world');
    assert.equal(marker('r03_windlock',sample).id,'portal.r03.to_tideworks');
    assert.equal(marker('r01_pine_room_tools',sample).role,'exit');
    assert.equal(marker('r01_world',sample).id,'landmark.r01.town');
    const door=marker('r01_town',sample);
    assert.equal(door.id,'door.r01_town_room_guild');assert.match(door.detail,/步行/);
    const desk=marker(guildId,sample),clerk=maps[guildId].objects.find(o=>o.id===counterId);
    assert.deepEqual([desk.name,desk.x,desk.y],['领赏柜台',clerk.x,clerk.y]);
    assert.notEqual(desk.y,clerk.resident.y);
    assert.ok(!movementBarrier(maps[guildId],desk,'walk',state.flags));
    state.rewards[sample.id]='claimed';
    assert.equal(bountyWaypoint(maps,state,sample),undefined);
    state.flags.R01_BOUNTY_NOTICE=true;
    assert.equal(marker('r01_world').id,'visible.r01.scrap_guard');
    state.mapChanges.r01_world={resolvedIds:['visible.r01.scrap_guard']};
    assert.equal(marker('r01_world').id,'landmark.r01.town');
});

// Move between real counters without buying travel time or bypassing service checks.
function atShop(save,town,vehicle,park=town){
    const room=maps[town+'_room_'+(vehicle?'vehicle':'equipment')];
    const counter=vehicle ? (town==='r01_town'?'vehicle-equipment':'vehicle') : 'equipment';
    const object=room.objects.find(o=>o.id==='facility.r01.'+counter);
    const staged=relocate(save,room,{x:object.x,y:object.y,facing:'north'},'walk');
    components(staged,'vehicle.first').position={...maps[park].spawns.garage,mapId:park};
    const shop=GameWorld.restore(maps,staged);
    const trade=(item,equipNow=true)=>send(shop,{type:'Shop',objectId:object.id,offerId:'buy:'+item,equipNow});
    const offers=()=>require('../.logic-build/simulation/ChapterServices').chapterActions(shop.snapshot(),room,object.id);
    return {shop,trade,offers};
}
function fit(save,town,vehicle,items){
    const {shop,trade}=atShop(save,town,vehicle);
    for(const item of items){
        const result=trade(item);
        assert.ok(result.ok,item+' '+result.error);
    }
    return GameWorld.restore(maps,shop.snapshot()).snapshot();
}
test('the guild lists escalating prices and pays each posted amount exactly once, even for an earlier pending save',()=>{
    const {RIVETJAW_PAYOUT}=require('../.logic-build/content/definitions/BattleDefinition');
    const {counterMenu}=loadPresentation('presentation/shared/CounterMenu.ts');
    const guild=startGuild(),seed=structuredClone(guild.snapshot()),room=maps[guildId];
    const desk=room.objects.find(o=>o.id===counterId);
    const board=counterMenu(seed,room,desk,'field-bounties').options;
    assert.deepEqual([RIVETJAW_PAYOUT,...board.map(o=>o.poster.payout)],
        [1000,3000,5000,10000,14000,18000,22000,26000,32000,40000,50000,65000,81500,99800,125000,160000,200000]);
    assert.deepEqual(board.slice(0,3).map(o=>o.poster.name),['路钉群主','三足信号车','铁背蜗']);
    for(const row of board){
        const b=fieldBounties.find(b=>b.label===row.poster.name);
        const quest=send(guild,bountyCommand('notice',b));
        assert.ok(quest.events[0].data.text.includes(row.poster.payout+'G'));
        const done=structuredClone(quest.snapshot);done.rewards[b.id]='pending';
        const w=startGuild(done),amount=inventory(done).money+row.poster.payout;
        const paid=send(w,bountyCommand('report',b));assert.equal(inventory(paid.snapshot).money,amount);
        assert.ok(paid.events[0].data.text.includes(row.poster.payout+'G'));
        const again=send(startGuild(paid.snapshot),bountyCommand('report',b));
        assert.equal(inventory(again.snapshot).money,amount);
    }
});
test('three town upgrades spend the quoted amounts, starting with a fully loaded 45 and a single bounty',()=>{
    const {RIVETJAW_PAYOUT}=require('../.logic-build/content/definitions/BattleDefinition');
    const {personalAttack,personalDefense,vehicleAttack,engineCapacity}=require('../.logic-build/simulation/systems/VehicleSystem');
    const seed=structuredClone(startGuild().snapshot());
    inventory(seed).money=RIVETJAW_PAYOUT;
    const tank=save=>components(save,'vehicle.first').vehicle;
    assert.equal(tank(seed).mainGun,'item.first_main_gun');
    tank(seed).ammo=32;
    let save=seed;
    for(const [town,person,car,price,power] of [
        ['r01_town',['item.r01.carbine','item.r01.vest'],['item.r01.long_cannon','part.r01.cargo_engine'],520,[22,12,120,9000]],
        ['r01_pine',['item.pine.hunter_rifle','item.pine.hide_vest'],['part.pine.diesel','item.pine.field_cannon'],4070,[70,28,160,12000]],
        ['r01_dune',['item.dune.caravan_rifle','item.dune.plate'],['part.dune.turbo','item.dune.heavy_cannon'],33800,[110,65,200,15000]],
    ]){
        const next=structuredClone(save);
        if(town!=='r01_town') inventory(next).money=price;
        save=fit(fit(next,town,false,person),town,true,car);
        assert.equal(inventory(save).money,town==='r01_town'?480:0);
        const actor=components(save,heroId).actor,vehicle=tank(save);
        assert.deepEqual([personalAttack(actor),personalDefense(actor),vehicleAttack(vehicle,'main'),engineCapacity(vehicle.engine)],power);
        assert.equal(vehicle.ammo,vehicleAmmoCapacity(vehicle));
        assert.equal(inventory(save).items.find(i=>i.templateId==='item.first_main_gun').mainAmmo,32);
    }
});

test('a 3000 G payment funds a new gun, vest and cannon in Pine, then Dune offers a real step up',()=>{
    const {personalAttack,personalDefense,vehicleAttack,engineCapacity,vehicleLoad}=require('../.logic-build/simulation/systems/VehicleSystem');
    const target=fieldBounties.find(b=>b.label==='路钉群主'),seed=structuredClone(startGuild().snapshot());
    inventory(seed).money=0;seed.rewards[target.id]='pending';
    const paid=send(startGuild(seed),bountyCommand('report',target)).snapshot;
    assert.equal(inventory(paid).money,3000);
    const pine=fit(fit(paid,'r01_pine',false,['item.pine.hunter_rifle','item.pine.hide_vest']),'r01_pine',true,['item.pine.field_cannon']);
    assert.equal(inventory(pine).money,180);
    const power=s=>[personalAttack(components(s,heroId).actor),personalDefense(components(s,heroId).actor),vehicleAttack(components(s,'vehicle.first').vehicle,'main')];
    assert.deepEqual(power(pine),[70,28,160]);
    const rich=structuredClone(pine);inventory(rich).money=200000;
    for(const [town,vehicle,item,park] of [
        ['r01_town',false,'item.pine.hunter_rifle'],['r01_pine',true,'item.dune.heavy_cannon'],
        ['r01_dune',false,'item.pine.hide_vest'],['r01_dune',true,'item.dune.rail_cannon'],
        ['r01_dune',true,'item.dune.heavy_cannon','r01_pine']]){
        const {trade,shop}=atShop(rich,town,vehicle,park),before=shop.snapshot();
        const rejected=trade(item);assert.equal(rejected.ok,false,item);assert.deepEqual(shop.snapshot(),before);
        if(park)assert.ok(trade(item,false).ok,'a remote tank can receive a spare part without a remote installation');
    }
    const local=atShop(rich,'r01_dune',true);
    assert.equal(local.offers().find(o=>o.command.offerId==='buy:item.dune.rail_cannon').detail.split('风阀守门机').length,2);
    assert.match(local.offers().find(o=>o.command.offerId==='buy:item.dune.heavy_cannon').equipNow.preview,/攻击 160 → 200/);
    const dune=fit(fit(rich,'r01_dune',false,['item.dune.caravan_rifle','item.dune.plate']),'r01_dune',true,['part.dune.turbo','item.dune.heavy_cannon','item.dune.twin_gun','part.dune.rangefinder']);
    assert.deepEqual(power(dune),[110,65,200]);
    const v=components(dune,'vehicle.first').vehicle;
    assert.equal(engineCapacity(v.engine),15000);assert.equal(vehicleAttack(v,'secondary'),130);
    assert.equal(vehicleLoad(v).armorLimit,505);assert.equal(v.ammo,62);
    const cleared=structuredClone(dune);cleared.flags.WINDLOCK_KEEPER_CLEAR=true;inventory(cleared).money=222000;
    const end=fit(fit(cleared,'r01_dune',false,['item.dune.rail_rifle','item.dune.guard']),'r01_dune',true,['item.dune.rail_cannon','part.dune.twin_turbo']);
    assert.deepEqual(power(end),[135,75,300]);assert.equal(inventory(end).money,0);
});
test('early notices finance the Pine and Dune loadouts on the way to the freight yard',()=>{
    // Keep one wallet, party, inventory and quest history. Travel and refills are outside this budget.
    const seed=structuredClone(startGuild().snapshot());
    inventory(seed).money=0;
    function collect(save,id){
        const b=fieldBounties.find(row=>row.id===id),guild=startGuild(save);
        const posted=send(guild,bountyCommand('notice',b));
        assert.ok(posted.ok,posted.error);
        const won=fight(startEncounter(posted.snapshot,b,'first'),b);
        const paid=send(startGuild(won),bountyCommand('report',b));
        assert.ok(paid.ok,paid.error);
        assert.equal(inventory(paid.snapshot).money,inventory(won).money+b.payout);
        return paid.snapshot;
    }
    const early=collect(collect(seed,'bounty.r01.road_spike'),'bounty.r01.signal_runner');
    const pine=fit(fit(early,'r01_pine',false,['item.pine.hunter_rifle','item.pine.hide_vest']),
        'r01_pine',true,['part.pine.diesel','item.pine.field_cannon','part.pine.tracker']);
    assert.equal(inventory(pine).money,inventory(early).money-4920);
    const oil=collect(pine,'bounty.r04.hose_reel');
    const dune=fit(fit(oil,'r01_dune',false,['item.dune.caravan_rifle','item.dune.plate']),
        'r01_dune',true,['part.dune.turbo','item.dune.heavy_cannon']);
    assert.equal(inventory(dune).money,inventory(oil).money-33800);
    const freight=collect(dune,'bounty.r06.span_walker');
    assert.ok(inventory(freight).money>=200000);
    assert.equal(Object.values(freight.rewards).filter(value=>value==='claimed').length,4);
});

test('all six new bounties match their warnings and survive save, battle and one-time payout',()=>{
    const patterns={tar_shell:'guard acid melee',hose_reel:'aim shell aim',bell_midge:'aim paralyze acid',
        silt_jaw:'melee guard melee',toll_gun:'aim shell shot',span_walker:'guard aim shell'};
    for(const b of fieldBounties.filter(b=>newGrounds.includes(b.mapId))){
        const enemy=encounterTables[b.tableId][0].enemies[0];
        assert.equal(enemies[enemy].name,b.label);
        assert.equal([1,2,3].map(turn=>enemyMove(enemy,turn).effect).join(' '),patterns[enemy]);
        const guild=startGuild();assert.ok(send(guild,bountyCommand('notice',b)).ok);
        const start=structuredClone(guild.snapshot());
        // The late freight yard now calls for upgraded gear. Use the actual Dune shop before leaving.
        if (b.mapId==='r06_freight') inventory(start).money=32000;
        const ready=b.mapId==='r06_freight' ? fit(start,'r01_dune',true,['part.dune.turbo','item.dune.heavy_cannon']) : start;
        const hunt=startEncounter(ready,b,'first');
        const result=fight(hunt,b);
        const office=startGuild(result),before=inventory(office.snapshot()).money;
        assert.equal(office.snapshot().rewards[b.id],'pending');
        const paid=send(office,bountyCommand('report',b));
        assert.equal(paid.snapshot.rewards[b.id],'claimed');
        assert.equal(inventory(paid.snapshot).money,before+b.payout);
        const revisit=startGuild(paid.snapshot);
        send(revisit,bountyCommand('report',b));
        assert.equal(inventory(revisit.snapshot()).money,before+b.payout);
        assert.equal(encounterBounty({...paid.snapshot,map:{mapId:b.mapId}},b.zoneId,()=>0),undefined);
    }
});

test('two simultaneous notices in one zone can be fought and paid independently in either order', () => {
    const pair = fieldBounties.filter(bounty => bounty.zoneId === 'zone.r01.wilderness');
    assert.equal(pair.length, 2);
    for (const pick of ['first', 'second']) {
        const guild = startGuild();
        for (const bounty of pair) assert.ok(send(guild, bountyCommand('notice', bounty)).ok);
        const first = pair[pick === 'first' ? 0 : 1];
        const next = pair.find(bounty => bounty !== first);
        const hunt = startEncounter(guild.snapshot(), first, pick);
        const settled = fight(hunt, first);
        assert.equal(settled.rewards[next.id], undefined);
        const afterRest = startGuild(settled);
        assert.ok(send(afterRest, bountyCommand('notice', first)).ok);
        assert.equal(afterRest.snapshot().rewards[first.id], 'pending');
        const secondHunt = startEncounter(afterRest.snapshot(), next, 'first');
        const resolved = fight(secondHunt, next);
        assert.equal(resolved.rewards[first.id], 'pending');

        const receipt = startGuild(resolved);
        const balance = inventory(receipt.snapshot()).money;
        assert.ok(send(receipt, bountyCommand('report', next)).ok);
        assert.equal(receipt.snapshot().rewards[next.id], 'claimed');
        assert.equal(receipt.snapshot().rewards[first.id], 'pending');
        assert.ok(send(receipt, bountyCommand('report', first)).ok);
        const earned = inventory(receipt.snapshot()).money;
        assert.equal(earned, balance + first.payout + next.payout);
        assert.ok(send(receipt, bountyCommand('report', first)).ok);
        assert.equal(inventory(receipt.snapshot()).money, earned);
        const sameZone = { ...receipt.snapshot(), map: { mapId: first.mapId } };
        assert.equal(encounterBounty(sameZone, first.zoneId, () => 0), undefined);
    }
});
