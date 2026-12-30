const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { startBattle } = require('../.logic-build/simulation/systems/BattleSystem');
const { maps } = require('../.logic-build/content/registries/maps.generated');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { BattlePlayback } = loadPresentation('presentation/shared/BattlePlayback.ts');
const { composeBattleScene } = loadPresentation('presentation/shared/BattleScene.ts');

test('companion and keeper resources have expected dimensions and battle uses both distinct companions', () => {
    const checkPng = (file, width, height) => {
        const data = fs.readFileSync(path.join(__dirname, '../assets/resources/gameplay', file + '.png'));
        assert.equal(data.readUInt32BE(16), width);
        assert.equal(data.readUInt32BE(20), height);
        assert.ok(fs.existsSync(path.join(__dirname, '../assets/resources/gameplay', file + '.png.meta')));
    };
    checkPng('v1/companions',128,64);
    checkPng('v1/keeper',192,128);
    checkPng('interaction/speaker-wen-lan',128,128);
    checkPng('interaction/speaker-qiao-lin',128,128);

    const game = new GameWorld(maps);
    const ecs = game.ecs;
    const hero = ecs.query('actor','driver')[0];
    const home = ecs.get(hero,'position');
    for (const role of ['mechanic','fighter']) {
        const id = 'actor.companion.' + role;
        ecs.create({
            identity:{persistentId:id,kind:'actor',templateId:id},
            partyMember:{role,name:role,home}, position:home,
            actor:{hp:40,maxHp:40,level:1,footTalent:1,drivingTalent:1},
            driver:{actorId:id,vehicleId:'',mode:'walk'},
        });
    }
    ecs.flush();
    startBattle(ecs,game.state,'encounter.r01.bounty','visible',null,'fixture',()=>{},undefined,[{definitionId:'keeper',hp:148}]);
    const snapshot=game.snapshot(), playback=new BattlePlayback();
    playback.observe(snapshot);
    playback.skip();
    const art={frames:{},animations:{}};
    const assets={hero:art,tank:art,textures:{companions:{}},
        monsters:{monsters:[{id:'r03_windlock_keeper',texture:'keeper',frames:[{rect:{x:0,y:0,width:192,height:128}}]}]}};
    const sprites=composeBattleScene(assets,snapshot,playback,0,'').sprites;
    assert.deepEqual(sprites.filter(sprite=>sprite.texture==='companions').map(sprite=>sprite.frame),
        [{x:32,y:0,w:32,h:32},{x:32,y:32,w:32,h:32}]);
    assert.deepEqual(sprites.find(sprite=>sprite.texture==='keeper').frame,{x:0,y:0,w:192,h:128});
    delete assets.textures.companions;
    assert.equal(composeBattleScene(assets,snapshot,playback,0,'').sprites.filter(sprite=>sprite.texture==='hero-atlas').length,2);
});
