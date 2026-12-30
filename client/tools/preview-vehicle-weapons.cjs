// Offline battle viewer. Sample accepted shots through the game timeline and renderer.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),assetsDir=path.join(root,'assets/resources/gameplay/v1');
const folder=path.join(root,'../art/vehicle_armament_v2/range');
const {loadPresentation}=require('../tests/helpers/presentation-loader.cjs');
const {BattlePlayback,CANNON_FRAME_MS:dt,cueDuration,cueImpact,cannonClipForWeapon}=loadPresentation('presentation/shared/BattlePlayback.ts');
const {vehicleClips,weaponSelector,soundPattern}=loadPresentation('presentation/shared/VehicleSound.ts');
const ground=require('../../art/fc_combat/source/ground-burst.json');
const {personalShot}=loadPresentation('presentation/shared/PersonalShot.ts');
const {vehicleShot,contactArt}=loadPresentation('presentation/shared/VehicleShot.ts');
const {composeBattleScene}=loadPresentation('presentation/shared/BattleScene.ts');
const {GameWorld}=require('../.logic-build/simulation/GameWorld');
const {chapterProgress}=require('../.logic-build/content/definitions/ChapterProgress');
const {chapterItems}=require('../.logic-build/content/definitions/ChapterItems');
const {vehicleModels}=require('../.logic-build/content/definitions/VehicleModels');
const {HERO}=require('../.logic-build/simulation/contracts/Contracts');
const read=id=>JSON.parse(fs.readFileSync(path.join(assetsDir,id+'.json'),'utf8'));
const assets={textures:{companions:true},hero:read('hero-animations'),monsters:read('monsters-animations'),tank:read('tank-animations'),battle:read('battle-data')};
const map={id:'r01_world',title:'试射场',sceneKey:'World_R01',width:12,height:12,tileSize:32,contentVersion:'range.1',
    walk:Array(144).fill(1),drive:Array(144).fill(1),vehicleFootprint:2,spawns:{from_factory:{x:1,y:1,facing:'east'}},
    portals:[],objects:[],safeZones:[],encounterRules:{minSteps:1,chance:1,graceSteps:0},
    encounterZones:[{id:'all',x:0,y:0,width:12,height:12,enabled:true,tableId:'encounter.r13.siding',backgroundKey:'battle.bg.r01.scrapyard'}]};
const maps={[map.id]:map};
const initial=structuredClone(new GameWorld(maps,123).snapshot());
initial.ecs.entities.find(e=>e.components.driver).components.driver.mode='drive';
initial.random.encounter=39;
const slots={mainGun:'main',secondaryGun:'secondary',special:'special'};
const items=Object.values(chapterItems).filter(i=>Object.hasOwn(slots,i.slot)).sort((a,b)=>a.attack-b.attack);
const handheld=Object.values(chapterItems).filter(i=>i.slot==='weapon').sort((a,b)=>a.attack-b.attack);
const category=item=>item.slot==='weapon'?'personal':slots[item.slot];
const models=Object.entries(vehicleModels);
const bank=[],numbers=new Map(),textures=new Set(['battle-backgrounds']),sounds={};
function intern(value){
    const key=JSON.stringify(value,(k,v)=>typeof v==='number'?Math.round(v*1000)/1000:v);
    if(!numbers.has(key)){numbers.set(key,bank.length);bank.push(JSON.parse(key));}
    return numbers.get(key);
}
// Long beams consist of many tiny rectangles. Store one style index and two
// ten-bit coordinates instead of repeating the full color and dimensions.
const styles=[],styleIds=new Map();
function shapes(list){
    const data=list.map(({color,x,y,w,h,alpha})=>{
        if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=1024||y<0||y>=1024)
            return [color,x,y,w,h,alpha];
        const style=[color,w,h,alpha], key=JSON.stringify(style);
        if(!styleIds.has(key)){styleIds.set(key,styles.length);styles.push(style)}
        return styleIds.get(key)*1048576+y*1024+x;
    });
    return intern(data);
}
function sound(key){
    if(!sounds[key]){
        const fallback=assets.battle.sounds[key];
        const file=vehicleClips[key]?'../../fc_combat/audio/'+vehicleClips[key].file+'.mp3':key==='impact'||key==='shot'?'sound-fc-'+key+'.ogg':fallback?fallback+'.wav':'interface-'+key+'.wav';
        assert.ok(fs.existsSync(path.join(assetsDir,file)),key);
        sounds[key]=file;
    }
}
function shoot(item){
    const foot=category(item)==='personal';
    const role=foot&&!item.roles.includes('驾驶员')?(item.roles.includes('机械师')?'mechanic':'fighter'):undefined;
    const shooter=role?'actor.range.'+role:HERO;
    for(let seed=2000;seed<2080;seed++){
        const saved=structuredClone(initial);saved.random.battle=seed;
        if(foot)saved.ecs.entities.find(e=>e.components.driver).components.driver.mode='walk';
        const w=GameWorld.restore(maps,saved),ecs=w.ecs;
        if(foot){
            const hero=ecs.query('actor','driver')[0],home=ecs.get(hero,'position');
            if(role){
                const {maxHp,footTalent,drivingTalent}=chapterProgress.partyMembers[role];
                ecs.create({
                    identity:{persistentId:shooter,kind:'actor',templateId:shooter},position:home,
                    partyMember:{role,name:item.roles[0],home},
                    actor:{hp:maxHp,maxHp,level:1,footTalent,drivingTalent,weapon:item.id},
                    driver:{actorId:shooter,vehicleId:'',mode:'walk'}
                });
            }else if(!item.defaultEquipment)ecs.set(hero,'actor',{...ecs.get(hero,'actor'),weapon:item.id});
        }else{
            const tank=ecs.query('vehicle')[0];
            ecs.set(tank,'vehicle',{...ecs.get(tank,'vehicle'),mainGun:'item.first_main_gun',engine:'item.fc.90',
                secondaryGun:'item.r01.20mm',special:'item.missile',ammo:8,specialAmmo:2,
                mountSlots:Object.keys(slots),[item.slot]:item.id});
        }
        ecs.flush();
        const start=w.dispatch(1,{type:'Move',direction:'east'});
        const enemies=ecs.query('battleEnemy');
        assert.equal(enemies.length,3,'Expected the two scouts and one mortar');
        for (const entity of enemies){
            const unit=ecs.get(entity,'battleUnit');
            ecs.set(entity,'battleUnit',{...unit,hp:5000,maxHp:5000});
        }
        ecs.flush();
        // Aim single shots at the central mortar. Group shots use both matching scouts.
        const before=w.snapshot(),target=ecs.get(enemies[item.target==='group'?0:1],'battleUnit').unitId;
        const order=(seq,action)=>w.dispatch(seq,{type:'BattleAction',battleId:before.battle.id,action});
        if(role)assert.ok(order(2,{type:'Defend',actorId:HERO}).ok);
        const turn=order(role?3:2,{type:'Attack',actorId:shooter,weapon:category(item),targetId:target});
        assert.ok(turn.ok,item.name+': '+turn.error);
        const events=turn.events.filter(e=>e.type==='BattleActionResolved'&&e.data.actorId===shooter&&e.data.weapon===category(item));
        assert.equal(events.length,({single:1,group:2,all:3})[item.target||'single'],item.name);
        if(events.some(e=>e.data.miss))continue;
        for(const {data} of events){
            assert.equal(data.personalWeaponId ?? data.mainGunId ?? data.auxiliaryId,item.id);
            assert.equal(data.actionName,item.name);
            assert.ok(data.text.includes(item.name));
        }
        return {before,start,events,after:structuredClone(turn.snapshot),target};
    }
    throw Error('No hit for '+item.name);
}
function sample(item){
    const {before,start,events,after,target}=shoot(item);
    const style=personalShot(item.id);
    const weapon=category(item),family=item.cannonEffectId??0;
    const player=new BattlePlayback();
    player.observe(before,start.events);player.skip();player.takeSounds();
    player.observe(after,events);player.advance(0);
    const impact=cueImpact(player.current),duration=events.reduce((t,e)=>t+cueDuration(e.data),0);
    const times=new Set([0,impact,weapon==='special'?120:weapon==='secondary'?100:0]);
    for(const cue of player.current.scheduledSounds??[]) times.add(cue.at);
    for(let t=dt;t<duration-.01;t+=dt)times.add(Math.round(t*1e4)/1e4);
    let offset=0;
    const contacts=[];
    for(const e of events){
        times.add(offset);
        contacts.push(Math.round((offset+cueImpact(e.data))*1000)/1000);
        offset+=cueDuration(e.data);
    }
    const timeline=[],cues=[],tank=after.ecs.entities.find(e=>e.components.vehicle).components;
    let previous=0;
    for(const ms of [...times].sort((a,b)=>a-b)){
        if(timeline.length && ms-previous<.005)continue;
        const t=ms+.001;
        player.advance(t-previous);previous=t;
        for(const key of player.takeSounds()){sound(key);cues.push([ms,key])}
        const shots=(style?models.slice(0,1):models).map(([model])=>{
            tank.identity.templateId=model;
            const draw=composeBattleScene(assets,after,player,t,target);
            const sprites=draw.sprites.filter(s=>s.texture!=='battle-backgrounds').map(s=>{
                textures.add(s.texture);
                return intern([s.texture,s.frame.x,s.frame.y,s.frame.w,s.frame.h,s.x,s.y,s.w,s.h,s.alpha]);
            });
            return intern([shapes(draw.under),intern(sprites),shapes(draw.over),draw.shakeY??0]);
        });
        timeline.push([Math.round(ms*1000)/1000,intern(shots)]);
    }
    const first=events[0].data;
    if(weapon==='personal'){
        assert.ok(style,item.name);
        const role=item.roles[0];
        return {id:item.id,name:item.name,weapon,clip:style.flight,impact,contacts,duration:Math.round(duration*1000)/1000,
            cues,timeline,damage:first.damage,role,attack:item.attack,scope:item.target||'single',
            note:style.label+'。由'+role+'步行演示。可装备职业为'+item.roles.join('、')+'。'};
    }
    const clip=weapon==='main'?cannonClipForWeapon(item.id):contactArt(vehicleShot(item.id))??cannonClipForWeapon(undefined,weapon==='special');
    const effectName=({fire:'火柱',arc:'放电','cannon-hit-01':'普通爆炸 01','cannon-hit-27':'大型爆炸 27'})[clip];
    const flight=Math.round(impact/dt);
    const note=clip===ground.clip?`地爆 05 · 开火后第 ${flight} 帧命中。原图 5 格起爆、4 格余波。命中声 ${ground.replay.impactSound} 对应项目音效 19。该炮最多按四倍显示，靠近画面上沿时按整数倍调整。`
        : weapon==='main' ? (item.sourceId?'':'项目新增，无原版编号，使用')+effectName+`。开火与命中相隔 ${flight} 帧，使用通用主炮声。`
        : vehicleShot(item.id).label+'。'+(weapon==='secondary'?'副炮不消耗主炮弹药。':'一次攻击消耗一发 S-E。')+'命中使用原图'+effectName+'。';
    const code=weaponSelector(item.sourceId,item.id);
    const audioNote=code?'　'+(item.sourceId?'动作 '+code:'地区装备')+' · '+soundPattern(code).label+'。':'';
    return {id:item.id,name:item.name,code,note:note+audioNote,weapon,attack:item.attack,scope:item.target||'single',capacity:item.ammoCapacity||0,
        family,clip,impact,contacts,duration:Math.round(duration*1000)/1000,cues,timeline,damage:first.damage};
}
const guns=items.map(sample),personal=handheld.map(sample);
sound('cannon');sound('cannonImpact');
for(const name of textures)assert.ok(fs.existsSync(path.join(assetsDir,name+'.png')),name);
const drivers=Object.fromEntries(Object.entries(vehicleClips).map(([key,v])=>[key,v.driver]));
Object.assign(drivers,{cannon:'1B',cannonImpact:'1C',impact:'1E',shot:'27',guidance:'2E'});
const game={guns,personal,ground,drivers,styles,models:models.map(([,m])=>m.number+'　'+m.name),bank,sounds,textures:[...textures],
    backgrounds:assets.battle.backgrounds,effects:assets.battle.effects,dt};
const output='// Generated by client/tools/preview-vehicle-weapons.cjs\nconst rangeData='+JSON.stringify(game)+';\n';
const file=path.join(folder,'range.generated.js');
if(process.argv.includes('--check'))assert.ok(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')===output,'Refresh range.generated.js');
else fs.writeFileSync(file,output);
console.log(guns.length+personal.length,'weapons',models.length,'vehicles',bank.length,'records',output.length,'bytes',game.textures);
