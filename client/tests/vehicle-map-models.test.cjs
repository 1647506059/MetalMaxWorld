const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { maps,views } = require('../assets/resources/gameplay/v1/region01.json');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { fieldVehicles,projectField } = loadPresentation('presentation/shared/FieldProjection.ts');
const { modelMapFrame, modelMapTexture, vehicleMapPose } = loadPresentation('presentation/shared/TankMapPose.ts');
const { vehicleModel, vehicleModels } = loadPresentation('content/definitions/VehicleModels.ts');

test('the eight public vehicles and hidden tank keep stable visual identifiers independently of equipment and names', () => {
    const models = Object.values(vehicleModels);
    assert.deepEqual(models.map(({ number }) => number), ['01','02','03','04','05','06','07','08','09']);
    assert.equal(new Set(models.map(({ key }) => key)).size, 9);
    assert.equal(modelMapTexture('vehicle.workshop.redfang'), 'vehicle-map.09-redfang');
    assert.equal(vehicleModel('vehicle.workshop.wayfarer').key, '06-saltbank');
    for (const key of [undefined, 'constructor', 'vehicle.rental', 'vehicle.first']) {
        assert.equal(vehicleModel(key), undefined);
        assert.equal(modelMapTexture(key), undefined);
    }
    assert.equal(modelMapTexture('vehicle.reclaimed_tank'), undefined);
    assert.equal(modelMapTexture('vehicle.workshop.sandlark'), 'vehicle-map.02-sandcrest');
});

test('vehicle pictures carry template identity through parking, convoy motion, and changing the leading tank', () => {
    const snapshot = structuredClone(new GameWorld(maps).snapshot());
    const hero = snapshot.ecs.entities.find(({ components }) => components.driver).components;
    const starter = snapshot.ecs.entities.find(({ components }) => components.vehicle).components;
    const map = maps.r01_town;
    snapshot.map.mapId = map.id;
    starter.position = {...starter.position,mapId:map.id,x:20,y:24};
    const chosenTank = 'vehicle.workshop.sandlark';
    const companion = 'vehicle.workshop.sandfin';
    for (const [id, xOffset] of [[chosenTank, 1], [companion, 2]]) {
        snapshot.ecs.entities.push({components:{
            ...starter,
            identity:{...starter.identity,persistentId:id,templateId:id},
            vehicle:{...starter.vehicle,name:'临时改名'},
            position:{...starter.position,mapId:map.id,x:starter.position.x+xOffset},
        }});
    }
    const driven = {x:starter.position.x+.25,y:starter.position.y};
    const following = {x:starter.position.x+1.5,y:starter.position.y};
    const followers = new Map([[companion,following]]);
    const surface = display => fieldVehicles(map,snapshot,display,followers);
    const find = (fleet,id) => fleet.find(({ id:current }) => current===id);
    const original = surface(driven);
    const parked = find(original,chosenTank);
    assert.equal(parked.active,false);
    assert.equal(modelMapTexture(parked.templateId),'vehicle-map.02-sandcrest');
    assert.deepEqual(find(original,companion).display,following);
    assert.equal(modelMapTexture(find(original,companion).templateId),'vehicle-map.07-duskbronze');
    hero.driver.vehicleId = chosenTank;
    const changed = find(surface(driven),chosenTank);
    assert.equal(changed.active,true);
    assert.equal(changed.templateId,parked.templateId);
    assert.deepEqual(changed.display,driven);
});

test('HD vehicle sheets use four 64px headings and hold the ground frame while stopped',()=>{
    for (const [col,heading] of ['down','left','right','up'].entries()) {
        const idle={x:64*col,y:0,w:64,h:64};
        for (const time of [0,199,200,399,400,800]) {
            assert.deepEqual(modelMapFrame(256,128,heading,false,time),idle);
            assert.deepEqual(modelMapFrame(256,128,heading,true,time),{...idle,y:time>=200 && time<400 ? 64 : 0});
        }
    }
    assert.equal(modelMapFrame(256,127,'up',true,0),undefined);
});


const hullKey='vehicle-map.00-guns', auxKey='vehicle-map.00-aux';
const hullTexture={width:2048,height:1664}, auxTexture={width:2048,height:1216};
const atlasTextures={[hullKey]:hullTexture,[auxKey]:auxTexture};
const headingOrder=['down','left','right','up'];

test('all nine vehicles select their own hull phases and equipment frames in all four directions',()=>{
    const {chapterItems}=require('../.logic-build/content/definitions/ChapterItems');
    const blocks={hull:new Set(),mainGun:new Set(),special:new Set(),secondaryGun:new Set()};
    const rect=(block,column,step)=>({x:block%8*256+column*64,y:Math.floor(block/8)*step,w:64,h:step});
    const check=(key,layer,block,column,step,top)=>{
        assert.deepEqual(layer.frame,rect(block,column,step));
        assert.equal(layer.texture, atlasTextures[layer.key]);
        assert.ok(layer.frame.x+layer.frame.w<=layer.texture.width && layer.frame.y+layer.frame.h<=layer.texture.height);
        assert.equal(layer.top,top);
        blocks[key].add(JSON.stringify(layer.frame));
    };
    const ids=(slot,first)=>Object.values(chapterItems).filter(item=>item.slot===slot && item.sourceId)
        .sort((a,b)=>parseInt(a.sourceId,16)-parseInt(b.sourceId,16))
        .map((item,i)=>{
            assert.equal(parseInt(item.sourceId,16),first+i);
            return item.id;
        });
    const main=ids('mainGun',0x41), special=ids('special',0x55), secondary=ids('secondaryGun',0x65);
    assert.deepEqual([main.length,special.length,secondary.length],[20,16,16]);
    main.push('item.gravel.fold');
    secondary.push('item.bridge.riveter');
    for (const [row,id] of Object.keys(vehicleModels).entries()) {
        for (const [column,heading] of headingOrder.entries()) {
            for (const phase of [0,1]) {
                const pose=vehicleMapPose(atlasTextures,id,{mainGun:'',special:null,secondaryGun:null},heading,phase*200,true);
                check('hull',pose,row*23+phase,column,64,undefined);
                assert.equal(pose.key,hullKey);
                assert.deepEqual(pose.layers,[]);
            }
            for (const [i,mainGun] of main.entries()) {
                const specialIndex=i%special.length, secondaryIndex=i%secondary.length;
                const pose=vehicleMapPose(atlasTextures,id,{
                    mainGun,special:special[specialIndex],secondaryGun:secondary[secondaryIndex],
                },heading,400,false);
                assert.deepEqual(pose.frame,rect(row*23,column,64));
                const [rear,barrel,roof]=pose.layers;
                assert.deepEqual(pose.layers.map(layer=>layer.key),[auxKey,hullKey,auxKey]);
                check('special',rear,row*33+specialIndex,column,32,[0,10,10,28][column]);
                check('mainGun',barrel,row*23+2+i,column,64,0);
                check('secondaryGun',roof,row*33+16+secondaryIndex,column,32,[12,0,0,8][column]);
                assert.equal(pose.yOffset,0);
            }
        }
    }
    assert.deepEqual(Object.values(blocks).map(frames=>frames.size),[9*4*2,9*4*21,9*4*16,9*4*17]);
});

test('local weapon layers use the old cuts only while the previous atlas pair is loaded',()=>{
    const id='vehicle.workshop.sandlark', stock='vehicle-map.02-sandcrest';
    const textures={...atlasTextures,[stock]:{width:64,height:32}};
    const at=(loadout)=>vehicleMapPose(textures,id,loadout,'left',0,false);
    const fit={mainGun:'item.r01.long_cannon',secondaryGun:'item.r01.20mm',special:null};
    const local={...fit,mainGun:'item.gravel.fold',secondaryGun:'item.bridge.riveter'};
    assert.notDeepEqual(at(local).layers[0].frame,at(fit).layers[0].frame);
    assert.notDeepEqual(at(local).layers[1].frame,at(fit).layers[1].frame);
    assert.equal(at(fit).layers.length,2);
    assert.equal(at({...fit,secondaryGun:null}).layers.length,1);
    assert.equal(at(undefined).key,stock);
    assert.equal(at({...fit,mainGun:'retired-id'}).key,stock);
    textures[auxKey]={width:2048,height:1152};
    assert.equal(at(local).key,stock,'sheets can finish importing at different times');
    textures[hullKey]={width:2048,height:1600};
    assert.deepEqual(at(local),at(fit));
    assert.equal(at(local).layers.length,2);
    textures[auxKey]={width:2048,height:1151};
    assert.equal(at(local).key,stock);
    delete textures[stock];
    assert.equal(at(fit),undefined);
});

test('Guitu keeps the source animation suspension on every directional loadout',()=>{
    const {tankMapPose}=loadPresentation('presentation/shared/TankMapPose.ts');
    const tank=require('../assets/resources/gameplay/v1/tank-animations.json');
    const loadout={mainGun:'item.first_main_gun',special:null,secondaryGun:null};
    for(const heading of headingOrder) {
        for(const elapsed of [0,46,130,200,280,399,420]) for(const moving of [false,true]) {
            const strength=moving ? .7 : 0;
            const expected=tankMapPose(tank,heading,elapsed,moving,strength);
            const actual=vehicleMapPose(atlasTextures,'vehicle.reclaimed_tank',loadout,heading,elapsed,moving,strength);
            assert.equal(actual.yOffset,expected.yOffset);
            assert.equal(actual.frame.y,0);
            assert.equal(actual.frame.x,headingOrder.indexOf(heading)*64+(elapsed%400>=200 ? 256 : 0));
        }
    }
});

test('each additional vehicle ships two HD rows under its own stable resource key',()=>{
    const dir=path.resolve(__dirname,'../assets/resources/gameplay/v1/vehicle-map');
    const unique=new Set();
    for(const {key} of Object.values(vehicleModels).slice(1)){
        const file=path.join(dir,key+'.png');
        const png=fs.readFileSync(file);
        assert.equal(png.readUInt32BE(16),256,key);
        assert.equal(png.readUInt32BE(20),128,key);
        const meta=JSON.parse(fs.readFileSync(file+'.meta','utf8'));
        const tex=meta.subMetas['6c48a'].userData;
        assert.equal(tex.minfilter,'nearest',key);
        assert.equal(tex.magfilter,'nearest',key);
        unique.add(png.toString('base64'));
    }
    assert.equal(unique.size,8);
});

test('the old 16px sheets can still display while the editor is importing HD maps', () => {
    for (const [column, heading] of ['down','left','right','up'].entries()) {
        const frame = {x:column*16,y:0,w:16,h:16};
        assert.deepEqual(modelMapFrame(64,16,heading,true,320),frame);
        assert.deepEqual(modelMapFrame(64,32,heading,false,320),frame);
        assert.deepEqual(modelMapFrame(64,32,heading,true,320),{...frame,y:16});
        assert.deepEqual(modelMapFrame(64,32,heading,true,520),frame);
    }
    assert.equal(modelMapFrame(63,16,'up',false,0),undefined);
    assert.equal(modelMapFrame(64,31,'up',false,0),undefined);
});

test('unclaimed discovery vehicles appear as scenery after unlocking without becoming boardable', () => {
    const entries = [
        ['r02_tideworks','salvage.r02.capeshell','R02_PUMP_REPAIRED','vehicle.workshop.reed','岬盾'],
        ['r03_windlock','salvage.r03.railskate','WINDLOCK_PATROL_CLEAR','vehicle.workshop.railskate','弧阶'],
        ['r12_town','salvage.r12.stoneforge','COAL_FURNACE_DEFEATED','vehicle.workshop.stonework','磐炉'],
        ['r01_hidden_garage','salvage.r01.redfang','R01_PLANS','vehicle.workshop.redfang','赤红战车'],
        ['r01_world','salvage.r01.sandlark','R01_HOME','vehicle.workshop.sandlark','沙脊'],
    ];
    for (const [mapId,site,flag,vehicleId,name] of entries) {
        const snapshot = structuredClone(new GameWorld(maps).snapshot());
        const map = maps[mapId];
        const object = map.objects.find(({id}) => id===site);
        const display = {x:object.x,y:object.y};
        const camera = {x:display.x-8,y:display.y-6};
        const hero = snapshot.ecs.entities.find(({components}) => components.driver).components;
        const car = snapshot.ecs.entities.find(({components}) => components.vehicle).components;
        hero.position = {mapId,x:display.x,y:display.y+1,facing:'north'};
        hero.driver.mode = 'walk';
        snapshot.map.mapId = mapId;
        const project = () => projectField(map,views[mapId],snapshot,camera,hero.position,car.position,512,384,{focusedId:site});
        assert.equal(project().salvageVehicles.length,0);
        snapshot.flags[flag] = true;
        const field = project();
        assert.equal(field.vehicles.some(({id}) => id===vehicleId),false);
        assert.equal(field.parking,undefined);
        if (object.buried) {
            assert.equal(field.salvageVehicles.length,0);
            continue;
        }
        const [silhouette] = field.salvageVehicles;
        assert.deepEqual(silhouette,{id:site,templateId:vehicleId,position:{...display,facing:'west'},display});
        const tag = field.objects.find(({id}) => id===site);
        assert.match(tag.sign.title,new RegExp(name));
        assert.ok(tag.label,site);
        snapshot.ecs.entities.push({components:{...car,
            identity:{...car.identity,persistentId:vehicleId,templateId:vehicleId},position:{...hero.position,...display},
        }});
        const registered = project();
        assert.equal(registered.salvageVehicles.length,0);
        assert.equal(registered.vehicles.find(({id}) => id===vehicleId).templateId,vehicleId);
    }
});

test('the Creator resource adapter requests only imported vehicle sheets and releases their texture leases', async () => {
    const bundlePath = 'gameplay/v1/vehicle-map';
    const goodSheet = bundlePath+'/02-sandcrest/texture';
    const pendingSheet = bundlePath+'/03-fieldhaven/texture';
    const requests = [];
    const leases = [];
    const sheetLoad = {
        getDirWithPath(index, type) {
            assert.equal(index,bundlePath);
            assert.equal(type,Texture2D);
            return [
                {path:goodSheet}, {path:pendingSheet}, {path:bundlePath+'/01-guitu/spriteFrame'},
                {path:'gameplay/v1/tank-map-atlas/texture'},
            ];
        },
        load(address, type, done) {
            if (address.startsWith(bundlePath+'/')) requests.push(address);
            if (address===pendingSheet) {done(new Error('import pending'));return;}
            const value = {
                references:0,width:64,height:16,
                json:address.endsWith('/region01') ? {maps:{}} : {monsters:[]},
                addRef(){this.references++;},
                decRef(){this.references--;},
                setFilters(min,mag){this.filters=[min,mag];},
            };
            leases.push(value);
            done(null,value);
        },
    };
    class Texture2D { static Filter={NEAREST:'nearest'}; }
    const cc = {Texture2D,resources:sheetLoad,AudioClip:class {},JsonAsset:class {}};
    const exposed = {exports:{}};
    const modulePath = path.join(__dirname,'../assets/scripts/game/infrastructure/cocos/V1Resources.ts');
    const source = ts.transpileModule(fs.readFileSync(modulePath,'utf8'),{
        compilerOptions:{target:ts.ScriptTarget.ES2019,module:ts.ModuleKind.CommonJS},
    }).outputText;
    new Function('require','module','exports',source)(name=>{
        if (name==='cc') return cc;
        if (name.endsWith('/VehicleSound')) return require('./helpers/presentation-loader.cjs').loadPresentation('presentation/shared/VehicleSound.ts');
        if (name.endsWith('/OpeningSequence')) return {OPENING_PLATES:0};
        if (name.endsWith('/FieldArt')) return {};
        throw new Error(name);
    },exposed,exposed.exports);
    const assets = await exposed.exports.loadV1Resources();
    assert.deepEqual(requests,[goodSheet,pendingSheet]);
    const sheet = assets.textures['vehicle-map.02-sandcrest'];
    assert.deepEqual(sheet.filters,['nearest','nearest']);
    assert.equal(sheet.references,1);
    assert.equal(assets.textures['vehicle-map.03-fieldhaven'],undefined);
    assets.dispose();
    assets.dispose();
    assert.ok(leases.every(({ references }) => references===0));
});

test('workshop stock vehicles render the fitted guns on the field and in battle without claiming a numbered vehicle',()=>{
    const {battleVehicleLayers}=loadPresentation('presentation/shared/BattleScene.ts');
    const art=require('../assets/resources/gameplay/v1/tank-animations.json').meta;
    const regular=art.battleAssembly.vehicles['vehicle.reclaimed_tank'];
    for(const id of ['vehicle.workshop.ranger','vehicle.workshop.loaner']){
        assert.equal(vehicleModel(id),undefined);
        const loadout={mainGun:'item.first_main_gun',secondaryGun:'item.machine_gun',special:null};
        for(const heading of ['up','left','right','down']){
            const pose=fit=>vehicleMapPose(atlasTextures,id,fit,heading,0,false);
            const initial=pose(loadout);
            assert.equal(initial.layers.length,2);
            assert.notDeepEqual(pose({...loadout,mainGun:'item.r01.long_cannon'}).layers[0].frame,initial.layers[0].frame);
        }
        for(const mainGun of [loadout.mainGun,'item.r01.long_cannon','item.fc.53']){
            const assembly=battleVehicleLayers(art,id,{...loadout,mainGun});
            assert.ok(assembly.hasModel);
            assert.deepEqual(assembly.equipped.main,regular.parts[mainGun]);
            assert.deepEqual(assembly.equipped.secondary,regular.parts[loadout.secondaryGun]);
        }
    }
});

test('workshop paint follows the light chassis and barrel in both views while the nine numbered models keep their own colours',()=>{
    const {battleVehicleLayers}=loadPresentation('presentation/shared/BattleScene.ts');
    const art=require('../assets/resources/gameplay/v1/tank-animations.json').meta;
    const gear={mainGun:'item.r01.long_cannon',secondaryGun:'item.machine_gun',special:'item.missile'};
    const paint={'vehicle.workshop.ranger':'#ffc76a','vehicle.workshop.loaner':'#8cdeff'};
    for(const template of [...Object.keys(vehicleModels),...Object.keys(paint)]){
        const color=paint[template];
        for(const heading of ['up','down','left','right'])for(const ms of [0,200]){
            const sprite=vehicleMapPose(atlasTextures,template,gear,heading,ms,true);
            assert.equal(sprite.paint,color);
            assert.deepEqual(sprite.layers.map(l=>l.paint),[undefined,color,undefined]);
        }
        const assembly=battleVehicleLayers(art,template,gear);
        for(const layer of assembly.layers)
            assert.equal(layer.paint,!layer.slot||layer.slot==='main'?color:undefined);
    }
});

test('walking beside a fleet names only the vehicle that V will select without covering its neighbours or rider',()=>{
    const s=structuredClone(new GameWorld(maps).snapshot()),map=maps.r01_town;
    s.map.mapId=map.id;
    Object.assign(s.flags,{R01_FIRST_TANK:true,R01_HOME:true});
    const hero=s.ecs.entities.find(e=>e.components.driver).components;
    hero.position={mapId:map.id,x:15,y:23,facing:'east'};hero.driver.mode='walk';
    const first=s.ecs.entities.find(e=>e.components.vehicle).components;
    first.position={...hero.position,x:14};first.vehicle.name='西风';
    const loan=structuredClone(first);
    loan.identity.persistentId=loan.identity.templateId='vehicle.workshop.loaner';
    loan.position.x=16;loan.vehicle.name='东风';loan.vehicle.rental=true;
    const camera={x:10,y:20};
    const visible=(display=hero.position,w=384)=>projectField(map,views[map.id],s,camera,display,first.position,w,224,{fieldObjects:[]}).boarding;
    assert.equal(visible(),undefined);
    s.ecs.entities.push({components:loan});
    const east=visible();
    assert.equal(east.sign.title,'东风 · 租');
    assert.deepEqual(east.center,{x:208,y:112});
    assert.ok(east.label.y+east.label.height<=96 || east.label.y>=128);
    hero.position.facing='west';assert.equal(visible().sign.title,'西风');
    assert.equal(visible({...hero.position,x:14.5}),undefined);
    assert.equal(visible(hero.position,100),undefined);
    hero.driver.mode='drive';assert.equal(visible(),undefined);
});

test('workshop comparison uses the game paints, stock guns and the existing light vehicle atlas',()=>{
    const base=path.resolve(__dirname,'../../art/vehicle_armament_v2/map-hd');
    const fleet=new Function(fs.readFileSync(path.join(base,'review-data.js'),'utf8')+';return fleet')();
    const script=fs.readFileSync(path.join(base,'preview.html'),'utf8').split('<script>')[1].split('</script>')[0];
    const {workshop,mapSample}=new Function('fleet','document',script.slice(0,script.indexOf('async function start'))+
        ';return {workshop,mapSample}')(fleet,{getElementById:()=>null});
    const {vehiclePaint}=loadPresentation('content/definitions/VehicleModels.ts');
    const {parts,base:origin}=fleet.fitting.profiles[0];
    const guns={},aux={};
    assert.deepEqual(workshop.map(row=>row.id),['ranger','loaner']);
    for(const car of workshop){
        assert.equal(car.paint,vehiclePaint('vehicle.workshop.'+car.id));
        assert.deepEqual(car.initial,['item.first_main_gun',car.id==='loaner'?'item.machine_gun':'','']);
        const gear=car.initial.map(id=>parts[id]);
        for(let dir=0;dir<4;dir++)for(const frame of [0,1]){
            const ops=[],ctx={filter:'none',drawImage(tex,x,y){ops.push([tex===guns?'hull':'aux',x,y,this.filter]);}};
            mapSample(ctx,dir,frame,origin,gear,guns,aux,car.paint);
            assert.equal(ctx.filter,'none');
            assert.deepEqual(ops[0],['hull',frame*256+dir*64,0,car.paint]);
            assert.equal(ops[1][3],car.paint);
            if(car.id==='loaner')assert.equal(ops[2][3],'none');
            assert.equal(ops.length,car.id==='loaner'?3:2);
        }
    }
});
