const assert = require('node:assert/strict');
const test = require('node:test');
const {loadPresentation:load} = require('./helpers/presentation-loader.cjs');
const {GameWorld} = load('simulation/GameWorld.ts');
const {startBattle} = load('simulation/systems/BattleSystem.ts');
const {HERO} = load('simulation/contracts/Contracts.ts');
const {broodContract,HUB_DISPATCHER} = load('content/definitions/BattleDefinition.ts');
const {BattlePlayback} = load('presentation/shared/BattlePlayback.ts');
const {battleActionReadout} = load('presentation/shared/BattleLog.ts');

const map = {
    id:'r01_world',title:'战斗测试场',sceneKey:'World_R01',contentVersion:'summon-readout-fixture',
    width:8,height:8,tileSize:32,walk:Array(64).fill(1),drive:Array(64).fill(1),vehicleFootprint:1,
    spawns:{from_factory:{x:3,y:3,facing:'east'}},objects:[],portals:[],safeZones:[],encounterZones:[],
};
const cases=[
    {name:'沙钟母虫',table:broodContract.tableId,objectId:broodContract.objectId,round:2,
        flag:'WIND_STATION',summoned:'broodling',label:'沙钟幼虫',activity:'护住母虫'},
    {name:'总调度机',table:'encounter.r14.dispatcher',objectId:HUB_DISPATCHER,round:4,
        flag:'HUB_RELAY',summoned:'dispatcher_car',label:'无人空车',activity:'从侧线驶入'},
];
for (const spec of cases) {
    test(`${spec.name} playback describes its own summons and both reinforcement counts`,()=>{
        for (const weakened of [false,true]) {
            const world=new GameWorld({r01_world:map}), {ecs,state}=world;
            const hero=ecs.query('identity','actor').find(e=>ecs.get(e,'identity').persistentId===HERO);
            ecs.set(hero,'actor',{...ecs.get(hero,'actor'),hp:420,maxHp:420});
            ecs.flush();
            state.flags[spec.flag]=weakened;
            startBattle(ecs,state,spec.table,'visible',spec.objectId,'battle.bg.r01.factory',()=>{});
            const advance=()=>{
                state.random.battle=6400;
                const result=world.dispatch(world.snapshot().commandSequence+1,{
                    type:'BattleAction',battleId:state.battle.id,action:{type:'Defend'},
                });
                assert.ok(result.ok,result.error);
                return result;
            };
            for (let round=1;round<spec.round;round++) advance();
            const playback=new BattlePlayback();
            playback.observe(world.snapshot());
            playback.skip();
            const result=advance();
            const summon=result.events.find(e=>e.type==='BattleActionResolved' && e.data.kind==='summon').data;
            const count=weakened?1:2;
            assert.equal(summon.effect,spec.summoned);
            assert.equal(summon.value,count);
            playback.observe(result.snapshot,result.events);
            let readout;
            for (let i=0;i<12;i++) {
                playback.advanceAction();
                if (playback.current?.kind==='summon' && playback.impacted) {
                    readout=battleActionReadout(result.snapshot,playback);
                    break;
                }
            }
            assert.equal(readout?.actor,spec.name);
            assert.equal(readout?.outcome,`${spec.label} ×${count}　${spec.activity}`);
        }
    });
}
