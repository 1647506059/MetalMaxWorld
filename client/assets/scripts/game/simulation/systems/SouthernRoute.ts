import { hubEnding, hubObjective } from './NorthernHub';
import { cutterContract, trainContract, furnaceContract, pupaContract, anchorContract, broodContract, drillContract, portContract, rivetsContract, scytheContract, echoContract, southernContract, wardContract } from '../../content/definitions/BattleDefinition';
import { lensRecipes } from '../../content/definitions/ChapterItems';
import { contains } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject, Point, TravelMode } from '../../content/definitions/MapDefinition';
import { chapterGreeting, chapterLine, chapterSpeech, inspectObject } from '../ChapterDialogue';
import { goldAfter, validGold } from '../ChapterServices';
import { collectInventoryItems, inventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { Components, InteractionLine } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { World } from '../ecs/World';
import { probeSignalFlag } from './ExpeditionSystem';
import type { Emit, GameState } from './BattleSystem';

type Flags = Readonly<Record<string,boolean>>;
/** Both branches are optional. The roster is a separate decision at Salt Ferry. */
export function northRoadStatus(f:Flags): 'empty'|'bridge'|'wind'|'ready'|'joined' {
    if (f.NORTH_RELAY) return 'joined';
    if (f.BRIDGE_DRAINED) return f.WIND_STATION ? 'ready' : 'bridge';
    return f.WIND_STATION ? 'wind' : 'empty';
}

export function northMarkerText(f:Flags): string {
    const stage=northRoadStatus(f);
    const travel = chapterLine(stage==='empty'?'north.objective.roads':'north.marker.'+stage);
    return stage==='joined' ? travel+'\n'+chapterLine('north.objective.upper') : travel;
}

const coalMaps = new Set(['r12_coal','r12_canal','r12_town','r12_lab','r12_greenhouse']);
const optics = new Set(lensRecipes.flatMap(recipe=>[recipe.left,recipe.right,recipe.weapon]));

function coalObjective(mapId:string,f:Flags):string {
    if (mapId==='r12_coal') return f.COAL_CLEARED?'road':f.COAL_HYDRANT?'fire':'south';
    if (mapId==='r12_canal') return f.COAL_VALVE?'canal':'valve';
    if (mapId==='r12_town') {
        if (f.COAL_FURNACE_DEFEATED && !f.COAL_FURNACE_REWARDED) return 'claim';
        if (f.COAL_PUPA_DEFEATED && !f.COAL_PUPA_REWARDED) return 'reward';
        if (!f.COAL_FURNACE_DEFEATED) return 'hunt';
        if (!f.COAL_PAGE || !f.COAL_COOLANT) return 'lab';
        return f.COAL_PUPA_DEFEATED?'done':'glass';
    }
    if (f.COAL_PUPA_DEFEATED && !f.COAL_PUPA_REWARDED) return 'reward';
    if (mapId==='r12_lab') {
        if (!f.COAL_PAGE) return 'scholar';
        if (!f.COAL_COOLANT) return 'clue';
    }
    if (f.COAL_PUPA_DEFEATED) return 'exit';
    return f.COAL_SHADE?'pupa':'glass';
}

function gravelObjective(mapId:string, f:Flags):string | undefined {
    const reunion=f.GRAVEL_PAGE_RETURNED && f.FALLS_KEY && !f.GRAVEL_REUNITED;
    switch (mapId) {
        case 'r13_pass':
            if (f.GRAVEL_CUTTER_DEFEATED && !f.GRAVEL_CUTTER_REWARDED) return 'cutter';
            return f.GRAVEL_POWER?'front':f.GRAVEL_FREIGHT?'freight':'pass';
        case 'r13_ramp': return f.GRAVEL_POWER?'main':f.GRAVEL_FREIGHT?'side':'ramp';
        case 'r13_yard':
            if (f.GRAVEL_TRAIN_DEFEATED && !f.GRAVEL_TRAIN_REWARDED) return 'train';
            if (reunion) return 'meet';
            if (!f.GRAVEL_AWAKE) return 'yard';
            if (!f.GRAVEL_FREED) return 'stairs';
            return f.GRAVEL_TRAIN_DEFEATED?'ready':'hub';
        case 'r13_transfer':
            if (!f.GRAVEL_AWAKE) return 'wake';
            if (!f.GRAVEL_FREED) return 'release';
            if (!f.GRAVEL_PAGE_RETURNED) return f.COAL_PAGE?'paper':'fetch';
            return reunion?'meet':'return';
    }
}

function upperRoadObjective(mapId:string,f:Flags):string | undefined {
    const gravel=gravelObjective(mapId,f);
    if (gravel) return 'gravel.objective.'+gravel;
    if (coalMaps.has(mapId)) return 'coal.objective.'+coalObjective(mapId,f);
    if (mapId==='r11_falls') {
        if (f.FALLS_SCYTHE_CLEAR && !f.FALLS_SCYTHE_REWARDED) return 'falls.objective.claim';
        if (!f.FALLS_SAVED) {
            if (f.FALLS_HOOK || f.FALLS_ROPE) return 'falls.objective.back';
            return f.FALLS_PEOPLE ? 'falls.objective.truck' : f.FALLS_MEDICINE ? 'falls.objective.rope' : 'falls.objective.crane';
        }
        if (!f.FALLS_KEY) return 'falls.objective.driver';
        if (!f.FALLS_RECORD) return 'falls.objective.record';
        return f.FALLS_SCYTHE_CLEAR ? 'falls.objective.done' : f.FALLS_LURE ? 'falls.objective.lured' : 'falls.objective.hunt';
    }
    if (mapId==='r11_tower') {
        if (f.TOWER_ECHO_CLEAR && !f.TOWER_ECHO_REWARDED) return 'tower.objective.claim';
        if (!f.TOWER_PROOF) return 'tower.objective.paper';
        if (!f.TOWER_CONTACT && !f.TOWER_TRANSCRIPT && !f.GRAVEL_AWAKE) return f.TOWER_SILENT?'tower.objective.voice':'tower.objective.climb';
        return f.TOWER_ECHO_CLEAR ? 'tower.objective.done' : 'tower.objective.hunt';
    }
    if (mapId==='r11_radio1' || mapId==='r11_radio2' || mapId==='r11_radio3') {
        if (mapId==='r11_radio1' && !f.TOWER_LIST) return 'tower.objective.list';
        if (!f.TOWER_CONTACT && !f.TOWER_TRANSCRIPT && !f.GRAVEL_AWAKE) return 'tower.objective.voice';
        if (!f.TOWER_SILENT && !f.TOWER_ECHO_CLEAR) return 'tower.objective.beacon';
        return 'tower.objective.leave';
    }
}

export function southernObjective(mapId:string, f:Flags): string | undefined {
    const hub=hubObjective(mapId,f);
    if (hub) return hub;
    const upper=upperRoadObjective(mapId,f);
    if (upper) return chapterLine(upper);
    const next=()=>{
        const stage=northRoadStatus(f);
        return chapterLine('north.objective.'+(stage==='empty'?'roads':stage==='joined'?'upper':stage));
    };
    if (mapId==='r10_bridge') {
        if (f.BRIDGE_RIVETS_CLEAR && !f.BRIDGE_RIVETS_REWARDED) return chapterLine('bridge.objective.claim');
        if (!f.BRIDGE_DRAINED) return chapterLine('bridge.objective.wheel');
        if (!f.BRIDGE_RIVETS_CLEAR) return chapterLine('bridge.objective.hunt');
        if (!f['chest.r10.screen']) return chapterLine('bridge.objective.vault');
        return next();
    }
    if (mapId==='r10_vault') return chapterLine(f['chest.r10.screen']?'bridge.objective.exit':'bridge.objective.vault');
    if (mapId==='r10_wind') {
        if (f.WIND_BROOD_CLEAR && !f.WIND_BROOD_REWARDED) return chapterLine('wind.objective.claim');
        if (!f.WIND_STATION) return chapterLine(f.WIND_TRACKS?'wind.objective.platform':'wind.objective.tracks');
        return f.WIND_BROOD_CLEAR ? next() : chapterLine('wind.objective.hunt');
    }
    if (mapId==='r09_lock') {
        if (f.LOCK_DRILL_CLEAR && !f.LOCK_DRILL_REWARDED) return chapterLine('lock.objective.claim');
        if (f.LOCK_DRAINED) return chapterLine('lock.objective.open');
        if (f.LOCK_DRILL_CLEAR && f.LOCK_VALVE) return chapterLine('lock.objective.pump');
        if (f.SALT_WINCH) return chapterLine('lock.objective.ferry');
        return chapterLine(f.LOCK_VALVE?'lock.objective.drill':'lock.objective.choose');
    }
    if (mapId==='r09_hold') return chapterLine(f['chest.r09.hold']?'lock.objective.exit':'lock.objective.hold');
    if (mapId==='r09_salt') {
        if (f.SALT_ANCHOR_CLEAR && !f.SALT_ANCHOR_REWARDED) return chapterLine('salt.objective.claim');
        if (f.BRIDGE_DRAINED && f.WIND_STATION && !f.NORTH_RELAY) return next();
        if (!f.SALT_LEDGER) return chapterLine('salt.objective.ledger');
        if (!f.SALT_ANCHOR_CLEAR) return chapterLine(f.SALT_CHAIN?'salt.objective.hunt':'salt.objective.chain');
        return next();
    }
    if (mapId==='r07_port') {
        if (f.PORT_TUG_CLEAR && !f.PORT_TUG_REWARDED) return '找码头工老梁领钩尾拖轮的赏金。';
        if (!f.PORT_MANIFEST) return f.PORT_KEY_RECEIVED || f.PORT_WRENCH_OPEN
            ? '去东岸旧仓找验货员。西岸缆桩可步行放缆。' : '找西岸码头工领钥匙，或带扳手进东岸旧仓。';
        return '沿北路去白垒镇，找护士核对「湾七三」。';
    }
    if (mapId==='r07_warehouse') return f.PORT_MANIFEST ? '两份签收单已核对。沿南门返回锚湾。'
        : f.PORT_KEY_OPEN || f.PORT_WRENCH_OPEN ? '走到仓库北侧，找验货员。' : '调查左门用钥匙，右门用扳手。';
    if (mapId==='r08_clinic') return f.WARD_REWARDED ? chapterLine('lock.objective.east')
        : f.WARD_RESCUED ? '回到护士身边，结清担架螳赏金。' : '向护士打听病区，步行进入北侧病院。';
    if (mapId==='r08_ward') return f.WARD_REWARDED ? '老周已获救，病区可以安全撤离。'
        : f.WARD_ESCORT ? '从南门回白垒镇找林护士。'
        : f.WARD_CLEAR ? '去最北侧病床找老周。' : f.WARD_VENT_OFF ? '喷口已停，去北侧打倒担架螳。' : '沿左墙找总阀，避开喷气区。';
}

export function settleSouthernContract(state:GameState): string | undefined {
    const b=state.battle;
    if (b?.outcome!=='victory') return;
    const contract=southernContract(b.sourceObjectId);
    if (!contract || state.rewards[contract.id]) return;
    state.rewards[contract.id]='pending';
    if (contract===cutterContract || contract===trainContract) {
        const cutter=contract===cutterContract;
        state.flags[cutter?'GRAVEL_CUTTER_DEFEATED':'GRAVEL_TRAIN_DEFEATED']=true;
        return chapterLine(cutter?'gravel.cutter.victory':'gravel.train.victory');
    }
    if (contract===furnaceContract || contract===pupaContract) {
        const furnace=contract===furnaceContract;
        state.flags[furnace?'COAL_FURNACE_DEFEATED':'COAL_PUPA_DEFEATED']=true;
        return chapterLine(furnace?'coal.furnace.victory':'coal.pupa.victory');
    }
    if (contract===scytheContract || contract===echoContract) {
        const falls=contract===scytheContract;
        state.flags[falls?'FALLS_SCYTHE_CLEAR':'TOWER_ECHO_CLEAR']=true;
        return chapterLine(falls?'falls.scythe.victory':'tower.echo.victory');
    }
    if (contract===rivetsContract || contract===broodContract) {
        const bridge=contract===rivetsContract;
        state.flags[bridge?'BRIDGE_RIVETS_CLEAR':'WIND_BROOD_CLEAR']=true;
        return chapterLine(bridge?'bridge.rivets.victory':'wind.brood.victory');
    }
    if (contract===drillContract || contract===anchorContract) {
        state.flags[contract===drillContract?'LOCK_DRILL_CLEAR':'SALT_ANCHOR_CLEAR']=true;
        return chapterLine(contract===drillContract?'lock.drill.victory':'salt.anchor.victory');
    }
    const tug=contract===portContract;
    state.flags[tug?'PORT_TUG_CLEAR':'WARD_CLEAR']=true;
    return chapterLine(tug?'port.tug.victory':'ward.stretcher.victory');
}

// The ward corridor never knocks out the last survivor. A closed valve stops all subsequent ticks.
export function wardExposure(ecs:World<Components>,state:GameState,map:MapDefinition,to:Point,emit:Emit): void {
    const zone=map.gasZone;
    if (!zone || state.flags[zone.disabledFlag] || !contains(zone,to)) return;
    const inventory=ecs.get(requireEntity(ecs,INVENTORY,'inventory'),'inventory');
    const protection:Record<string,number>={'item.fc.99':6,'item.fc.9b':4,'item.fc.9a':1};
    let loss=0, affected=0;
    for (const entity of ecs.query('actor','driver','identity','position')) {
        const actor=ecs.get(entity,'actor'), id=ecs.get(entity,'identity').persistentId;
        if (actor.hp<=1 || ecs.get(entity,'position').mapId!==map.id || ecs.get(entity,'driver').mode!=='walk') continue;
        const damage=inventory.items.reduce((n,item)=>inventoryOwner(item)===id
            ? Math.min(n,protection[item.templateId] ?? n) : n,8);
        const amount=Math.min(damage,actor.hp-1);
        ecs.set(entity,'actor',{...actor,hp:actor.hp-amount});
        if (id===HERO) loss=amount;
        affected++;
    }
    ecs.flush();
    const text=affected ? '消毒喷口　'+affected+' 人受影响，主角损失 '+loss+' HP。向左找总阀。' : chapterLine('ward.vent.active');
    emit('Interaction',{id:'ward.gas',mapId:map.id,x:to.x,y:to.y,fieldImpact:'gas',damage:loss,text});
}

export function southernInteraction(ecs:World<Components>,state:GameState,map:MapDefinition,object:MapObject,
    mode:TravelMode,emit:Emit): boolean {
    if (!map.id.startsWith('r13_') && !coalMaps.has(map.id) && !['r07_port','r07_warehouse','r08_clinic','r08_ward','r09_lock','r09_salt','r10_bridge','r10_wind',
        'r11_falls','r11_tower','r11_radio1','r11_radio2','r11_radio3'].includes(map.id)) return false;
    const id=object.id, f=state.flags;
    const inv=requireEntity(ecs,INVENTORY,'inventory'), bag=ecs.get(inv,'inventory');
    const lines: InteractionLine[]=[];
    const say=(text:string)=>lines.push({kind:'narration',text});
    const line=(key:string)=>say(chapterLine(key));
    let received=false, operated=false;
    let waitingItem:string|undefined;
    const give=(template:string,flag:string,key:string)=>{
        if (f[flag]) return;
        const items=collectInventoryItems(bag.items,id,[template],ecs.get(requireEntity(ecs,HERO,'driver'),'driver').vehicleId);
        if (!items) {
            waitingItem=template;
            if (template==='item.fc.b6') line('port.key.full');
            else if (template==='item.fc.9b') line('ward.mask.full');
            else say('领队的道具包已满。腾出一格再来领。');
            return;
        }
        bag.items=items;
        received=true;
        f[flag]=true;
        line(key);
    };
    let claimPaid=false;
    const claim=(contract:typeof portContract,flag:string,key:string)=>{
        if (state.rewards[contract.id]!=='pending') return;
        const balance=goldAfter(bag.money,contract.payout);
        if (!validGold(balance)) { line('guild.full'); return; }
        bag.money=balance;
        claimPaid=true;
        state.rewards[contract.id]='claimed';
        f[flag]=true;
        line(key);
    };
    const openRoad=(flag:'BRIDGE_DRAINED'|'WIND_STATION',text:string)=>{
        f[flag]=true;
        line(text);
        if (!f.NORTH_MARKER) give('item.north.marker','NORTH_MARKER','north.marker.give');
        if (northRoadStatus(f)==='ready') line('north.marker.both');
    };
    const onFoot=['npc.r11.wheel','npc.r11.medic','npc.r11.crane','npc.r11.driver','npc.r11.radio','site.r10.sluice','site.r10.tracks','site.r10.platform','npc.r10.keeper','npc.r10.porter',
        'site.r07.cable','npc.r07.docker','npc.r08.nurse','npc.r09.master','npc.r09.ferryman',
        'npc.r09.lockman','site.r09.valve','site.r09.pump','site.r09.winch','site.r09.chain'];
    const holds=(template:string)=>bag.items.some(item=>item.templateId===template && inventoryOwner(item)===HERO);
    const npcLine=(key:string)=>lines.push(chapterSpeech(id,chapterLine(key)));
    let gravelGreeting:string | undefined;
    if (mode==='drive' && (onFoot.includes(id) || id.startsWith('npc.r12.') || id.startsWith('npc.r13.'))) {
        say('请先下车，步行靠近。');
    } else if (id==='site.r13.power') {
        operated=!f.GRAVEL_POWER;
        line(!operated?'gravel.power.done':f.GRAVEL_CUTTER_DEFEATED?'gravel.power.late':'gravel.power');
        f.GRAVEL_POWER=true;
    } else if (id==='site.r13.freight') {
        if (f.GRAVEL_FREIGHT) line('gravel.freight.done');
        else if (!holds('item.fc.b7') && !f.GRAVEL_POWER) line('gravel.freight.missing');
        else {
            line(holds('item.fc.b7')?'gravel.freight':'gravel.freight.handle');
            f.GRAVEL_FREIGHT=true;
            operated=true;
        }
    } else if (id==='site.r13.support') {
        operated=!f.GRAVEL_SUPPORT;
        line(!operated?'gravel.support.done':f.GRAVEL_TRAIN_DEFEATED?'gravel.support.late':'gravel.support');
        f.GRAVEL_SUPPORT=true;
    } else if (id==='npc.r13.marshal') {
        claim(cutterContract,'GRAVEL_CUTTER_REWARDED','gravel.cutter.reward');
        if (f.GRAVEL_CUTTER_REWARDED) gravelGreeting='gravel.cutter.paid';
    } else if (id==='npc.r13.dispatch') {
        claim(trainContract,'GRAVEL_TRAIN_REWARDED','gravel.train.reward');
        if (f.GRAVEL_TRAIN_REWARDED) gravelGreeting='gravel.train.paid';
    } else if (id==='site.r13.wake') {
        line(f.GRAVEL_AWAKE?'gravel.wake.done':f.GRAVEL_RECORD?'gravel.wake.late':f.TOWER_CONTACT?'gravel.wake.heard':
            f.TOWER_TRANSCRIPT?'gravel.wake.dark':'gravel.wake');
    } else if (id==='site.r13.release') {
        line(f.GRAVEL_FREED?'gravel.release.done':f.GRAVEL_AWAKE?'gravel.release.ready':'gravel.release');
    } else if (id==='npc.r13.wei' && f.GRAVEL_AWAKE) {
        if (!f.GRAVEL_SPOKEN) {
            gravelGreeting=f.GRAVEL_HUB_FIRST?'gravel.wei.late':f.TOWER_CONTACT?'gravel.wei.heard':f.TOWER_TRANSCRIPT?'gravel.wei.dark':undefined;
            f.GRAVEL_SPOKEN=true;
        } else if (f.GRAVEL_REUNITED) gravelGreeting='gravel.wei.reunited';
        else if (f.GRAVEL_PAGE_RETURNED) gravelGreeting='gravel.wei.kept';
        else if (f.GRAVEL_FREED) gravelGreeting='gravel.wei.safe';
        if (f.GRAVEL_PAGE_RETURNED && f.FALLS_KEY && !f.GRAVEL_REUNITED) {
            line('gravel.siblings');
            lines.push(chapterSpeech('npc.r11.driver',chapterLine('gravel.brother')));
            npcLine('gravel.sister');
            f.GRAVEL_REUNITED=true;
        } else if (!f.GRAVEL_REUNITED) npcLine(f.FALLS_KEY?'gravel.wei.wait':'gravel.wei.ask');
    } else if (id==='site.r13.record') {
        line('gravel.record');
        if (f.TOWER_PROOF) line('gravel.record.cross');
        if (f.GRAVEL_AWAKE) line('gravel.record.wei');
        if (f.COAL_COOLANT) line('gravel.record.path');
        f.GRAVEL_RECORD=true;
    } else if (id==='npc.r12.fireman') {
        if (!f.COAL_HYDRANT) give('item.fc.a0','COAL_HYDRANT','coal.hydrant.give');
        else if (!f.COAL_CLEARED && !holds('item.fc.a0')) line('coal.hydrant.other');
    } else if (id==='site.r12.fire') {
        if (f.COAL_CLEARED) line('coal.fire.done');
        else if (!holds('item.fc.a0')) line(f.COAL_HYDRANT?'coal.hydrant.other':'coal.fire.missing');
        else {
            f.COAL_CLEARED=true;
            operated=true;
            line('coal.fire.open');
        }
    } else if (id==='site.r12.valve') {
        operated=!f.COAL_VALVE;
        line(operated?'coal.valve.open':'coal.valve.done');
        f.COAL_VALVE=true;
    } else if (id==='npc.r12.forester') {
        claim(furnaceContract,'COAL_FURNACE_REWARDED','coal.furnace.reward');
    } else if (id==='npc.r12.scholar') {
        if (!f.COAL_PAGE) {
            npcLine(f.TOWER_CONTACT?'coal.scholar.heard':f.TOWER_TRANSCRIPT?'coal.scholar.dark':'coal.scholar.new');
            give('item.coal.page','COAL_PAGE','coal.page.give');
            if (f.COAL_PAGE) {
                line('coal.page.read');
                if (f.TOWER_PROOF) line('coal.page.match');
            }
        }
        claim(pupaContract,'COAL_PUPA_REWARDED','coal.pupa.reward');
    } else if (id==='site.r12.lens') {
        const equipped=ecs.query('actor').some(entity=>optics.has(ecs.get(entity,'actor').weapon ?? ''));
        if (!equipped && !bag.items.some(item=>optics.has(item.templateId))) line('coal.lens.missing');
        else {
            line('coal.lens.found');
            f.COAL_LENS=true;
            f.COAL_COOLANT=true;
        }
    } else if (id==='site.r12.manual') {
        line('coal.manual');
        f.COAL_MANUAL=true;
        f.COAL_COOLANT=true;
    } else if (id==='site.r12.shade') {
        operated=!f.COAL_SHADE;
        line(!operated?'coal.shade.done':f.COAL_PUPA_DEFEATED?'coal.shade.late':'coal.shade.open');
        f.COAL_SHADE=true;
    } else if (id==='npc.r11.crane') {
        claim(scytheContract,'FALLS_SCYTHE_REWARDED','falls.scythe.reward');
    } else if (id==='npc.r11.wheel' || id==='npc.r11.medic') {
        const saved=id==='npc.r11.wheel' && !f.FALLS_PEOPLE_FIRST?'late':'saved';
        const reply=f.FALLS_SAVED?saved:f.FALLS_HOOK?'hook':'greeting';
        const greeting=chapterSpeech(id,chapterLine(id+'.'+reply));
        emit('Interaction',{id,text:greeting.text},{mapId:map.id,objectId:id,lines:[greeting]});
        return true;
    } else if (id==='npc.r11.driver') {
        const reply=f.TOWER_CONTACT?'heard':f.TOWER_SILENT?'lost':'first';
        lines.push(chapterSpeech(id,chapterLine(f.GRAVEL_AWAKE?'gravel.driver':'falls.driver.'+reply)));
        give('item.falls.key','FALLS_KEY','falls.key.give');
        if (f.FALLS_KEY) (state.mapChanges[map.id] ??= {resolvedIds:[]}).resolvedIds.push(id);
    } else if (id==='site.r11.truck') {
        if (f.FALLS_PEOPLE && !f.FALLS_MEDICINE) {
            line(f.FALLS_HOOK?'falls.objective.back':'falls.hook');
            f.FALLS_HOOK=true;
        }
        if (bag.items.some(item=>item.templateId==='item.falls.key' && inventoryOwner(item)===HERO)) {
            line('falls.truck.read');
            if (f.TOWER_PROOF) line('falls.truck.cross');
            f.FALLS_RECORD=true;
        } else line('falls.truck.locked');
    } else if (id==='site.r11.lure') {
        if (f.FALLS_MEDICINE && !f.FALLS_PEOPLE) {
            line(f.FALLS_ROPE?'falls.objective.back':'falls.rope');
            f.FALLS_ROPE=true;
        }
        line(f.FALLS_SCYTHE_CLEAR?'falls.lure.clear':f.FALLS_LURE?'falls.lure.repeat':'falls.lure');
        f.FALLS_LURE=true;
    } else if (id==='npc.r11.radio') {
        claim(echoContract,'TOWER_ECHO_REWARDED','tower.echo.reward');
    } else if (id==='site.r11.paper' || id==='site.r11.list') {
        const paper=id==='site.r11.paper';
        f[paper?'TOWER_PROOF':'TOWER_LIST']=true;
        line(paper?'tower.paper':'tower.list');
        if (f.TOWER_PROOF && f.TOWER_LIST) line('tower.paper.match');
        if (!paper && f.TOWER_SILENT) line('tower.list.manual');
        if (paper && f.FALLS_RECORD) line('falls.truck.cross');
        if (paper && f.COAL_PAGE) line('coal.page.match');
    } else if (id==='site.r11.voice') {
        if (f.GRAVEL_AWAKE && !f.TOWER_SILENT) {
            const text=chapterLine('gravel.radio');
            emit('Interaction',{id,text},inspectObject(map.id,object,text));
            return true;
        }
        if (!f.TOWER_CONTACT && !f.TOWER_SILENT) {
            f.TOWER_CONTACT=true;
            const first=f.FALLS_KEY?'tower.voice.brother':'tower.voice.first';
            const speech=(key:string)=>chapterSpeech('npc.r11.wei',chapterLine(key));
            const contact=[speech('npc.r11.wei.greeting'),speech(first),speech('tower.voice.wish')];
            emit('Interaction',{id,text:contact.map(row=>row.text).join('\n')},{mapId:map.id,objectId:id,lines:contact});
            return true;
        }
        if (!f.TOWER_CONTACT) f.TOWER_TRANSCRIPT=true;
        const text=chapterLine(!f.TOWER_CONTACT?'tower.voice.dark':f.TOWER_SILENT?'tower.voice.offline':'tower.voice.repeat');
        emit('Interaction',{id,text},inspectObject(map.id,object,text));
        return true;
    } else if (id==='site.r11.beacon') {
        line(f.TOWER_SILENT?'tower.beacon.off':f.TOWER_CONTACT?'tower.beacon.heard':'tower.beacon');
    } else if (id==='site.r09.roster') {
        line('north.roster.'+northRoadStatus(f));
        if (f.FALLS_SAVED) line(f.FALLS_PEOPLE_FIRST?'north.roster.saved-people':'north.roster.saved-medicine');
        else if (f.FALLS_PEOPLE || f.FALLS_MEDICINE) line(f.FALLS_PEOPLE?'north.roster.people':'north.roster.medicine');
        if (f.TOWER_SILENT) line('north.roster.manual');
        if (f.COAL_PAGE && f.NORTH_RELAY) line('coal.roster');
        if (f.GRAVEL_FREED) line('gravel.roster');
        if (f.GRAVEL_REUNITED) line('gravel.roster.ready');
        const ending=hubEnding(f);
        if (ending) line('hub.roster.'+ending);
        if (f.HUB_WEI_SHIFT) line('hub.roster.wei');
    } else if (id==='site.r10.sluice') {
        if (f.BRIDGE_DRAINED) line('bridge.sluice.repeat');
        else openRoad('BRIDGE_DRAINED','bridge.sluice.open');
    } else if (id==='site.r10.tracks') {
        if (f.WIND_STATION) line('wind.tracks.done');
        else {
            f.WIND_TRACKS=true;
            f[probeSignalFlag('site.r10.platform')]=true;
            line('wind.tracks.found');
        }
    } else if (id==='site.r10.platform') {
        f[id]=true;
        delete f[probeSignalFlag(id)];
        openRoad('WIND_STATION','wind.platform.open');
    } else if (id==='npc.r10.keeper') {
        claim(rivetsContract,'BRIDGE_RIVETS_REWARDED','bridge.rivets.reward');
        if (!lines.length) line(f.BRIDGE_RIVETS_REWARDED?'bridge.rivets.paid':f.BRIDGE_DRAINED?'bridge.rivets.open':'bridge.rivets.before');
    } else if (id==='npc.r10.porter') {
        claim(broodContract,'WIND_BROOD_REWARDED','wind.brood.reward');
        if (!lines.length) line(f.WIND_BROOD_REWARDED?'wind.brood.paid':f.WIND_STATION?'wind.brood.open':'wind.brood.before');
    } else if (id==='site.r09.valve') {
        line(f.LOCK_VALVE?'lock.valve.repeat':'lock.valve.turn');
        f.LOCK_VALVE=true;
    } else if (id==='site.r09.pump') {
        if (f.LOCK_DRAINED) line('lock.pump.repeat');
        else if (!f.LOCK_VALVE) line('lock.pump.pressure');
        else if (!f.LOCK_DRILL_CLEAR) line('lock.pump.blocked');
        else {
            f.LOCK_DRAINED=true;
            line('lock.pump.open');
        }
    } else if (id==='site.r09.winch') {
        line(f.SALT_WINCH?'lock.winch.repeat':'lock.winch.repair');
        f.SALT_WINCH=true;
    } else if (id==='site.r09.chain') {
        line(f.SALT_ANCHOR_CLEAR?'salt.chain.clear':f.SALT_CHAIN?'salt.chain.repeat':'salt.chain.cut');
        if (!f.SALT_ANCHOR_CLEAR) f.SALT_CHAIN=true;
    } else if (id==='npc.r09.lockman') {
        claim(drillContract,'LOCK_DRILL_REWARDED','lock.drill.reward');
        if (!lines.length) line(f.LOCK_DRAINED?'lock.pump.repeat':f.LOCK_DRILL_CLEAR?'lock.drill.after':'lock.drill.hint');
    } else if (id==='npc.r09.ferryman') {
        claim(anchorContract,'SALT_ANCHOR_REWARDED','salt.anchor.reward');
        if (!lines.length) line(f.SALT_ANCHOR_REWARDED?'salt.anchor.paid':f.SALT_CHAIN?'salt.chain.repeat':'salt.anchor.hint');
    } else if (id==='npc.r09.master') {
        if (!f.SALT_LEDGER) {
            f.SALT_LEDGER=true;
            line('salt.ledger.reveal');
        }
        if (!bag.items.some(item=>item.templateId==='item.salt.pass')) {
            delete f.SALT_PASS;
            give('item.salt.pass','SALT_PASS','salt.pass.give');
        }
        if (!lines.length) line(f.BRIDGE_DRAINED && f.WIND_STATION
            ? (f.NORTH_RELAY?'north.roster.joined':'north.objective.ready') : 'salt.pass.read');
    } else if (id===portContract.objectId) {
        if (!f.PORT_CABLE) line('port.tug.bound');
        else if (mode!=='drive') say('缆绳已经松开。回战车上迎击拖轮。');
        else return false;
    } else if (id==='site.r07.cable') {
        line(f.PORT_TUG_CLEAR?'port.cable.clear':f.PORT_CABLE?'port.cable.repeat':'port.cable.release');
        f.PORT_CABLE=true;
    } else if (id==='npc.r07.docker') {
        if (!f.PORT_KEY_OPEN && !f.PORT_WRENCH_OPEN && f.PORT_KEY_RECEIVED &&
            !bag.items.some(item=>item.templateId==='item.fc.b6')) delete f.PORT_KEY_RECEIVED;
        if (!f.PORT_KEY_RECEIVED && !f.PORT_KEY_OPEN && !f.PORT_WRENCH_OPEN)
            give('item.fc.b6','PORT_KEY_RECEIVED','port.key.received');
        claim(portContract,'PORT_TUG_REWARDED','port.tug.reward');
        if (!lines.length) line(f.PORT_TUG_REWARDED?'port.tug.reward-repeat':f.PORT_MANIFEST?'port.manifest.repeat':f.PORT_WRENCH_OPEN || f.PORT_KEY_OPEN?'port.gate.open':'port.key.repeat');
    } else if (id==='site.r07.key_gate' || id==='site.r07.wrench_gate') {
        const key=id==='site.r07.key_gate', flag=key?'PORT_KEY_OPEN':'PORT_WRENCH_OPEN';
        const tool=bag.items.find(item=>item.templateId===(key?'item.fc.b6':'item.fc.b7') && inventoryOwner(item)===HERO);
        if (f[flag]) line('port.gate.open');
        else if (!tool) line('port.gate.locked');
        else {
            if (key) bag.items=bag.items.filter(item=>item!==tool);
            f[flag]=true;
            line(key?'port.gate.key-open':'port.gate.wrench-open');
        }
    } else if (id==='npc.r07.inspector') {
        if (!f.PORT_KEY_OPEN && !f.PORT_WRENCH_OPEN) line('port.gate.locked');
        else {
            line(f.PORT_MANIFEST?'port.manifest.repeat':'port.manifest.received');
            f.PORT_MANIFEST=true;
        }
    } else if (id==='npc.r08.nurse') {
        if (f.WARD_RESCUED) {
            if (f.WARD_REWARDED) line('ward.reward-repeat');
            else claim(wardContract,'WARD_REWARDED','ward.reward');
        } else if (f.WARD_MASK) line('ward.mask.repeat');
        else give('item.fc.9b','WARD_MASK','ward.mask.received');
    } else if (id==='site.r08.valve') {
        line(f.WARD_VENT_OFF?'ward.vent.repeat':'ward.vent.off');
        f.WARD_VENT_OFF=true;
    } else if (id==='npc.r08.patient') {
        if (map.id==='r08_clinic' && f.WARD_RESCUED) line('ward.patient.repeat');
        else if (!f.WARD_CLEAR) line('ward.patient.blocked');
        else if (!f.WARD_ESCORT) {
            f.WARD_ESCORT=true;
            state.map.wardEscort={...object.resident!};
            (state.mapChanges[map.id] ??= {resolvedIds:[]}).resolvedIds.push(id);
            line('ward.patient.escort');
        } else return false;
    } else return false;
    ecs.set(inv,'inventory',bag);
    const greeting=mode==='walk' ? chapterGreeting(state,id,map.parentTownId) : undefined;
    if (greeting) {
        const crane=f.FALLS_SAVED?'falls.crane.done':f.FALLS_HOOK?'falls.crane.hook':f.FALLS_ROPE?'falls.crane.rope':
            f.FALLS_PEOPLE?'falls.crane.people':f.FALLS_MEDICINE?'falls.crane.medicine':undefined;
        const radio=f.GRAVEL_AWAKE?'gravel.radio.greeting':f.TOWER_SILENT?'tower.radio.silent':f.TOWER_CONTACT?'tower.radio.contact':f.TOWER_PROOF?'tower.radio.proof':undefined;
        const update=id==='npc.r12.fireman' ? f.COAL_CLEARED?'coal.fireman.done':received || !f.COAL_HYDRANT?undefined:'coal.fireman.ready'
            : id==='npc.r12.forester' ? claimPaid?'coal.forester.ready':f.COAL_FURNACE_REWARDED?'coal.forester.done':undefined
            : id==='npc.r12.scholar' ? received?undefined:claimPaid?'coal.scholar.reward':'coal.scholar.repeat'
            : id==='npc.r11.crane'?crane:id==='npc.r11.radio'?radio:id==='npc.r08.patient' && f.WARD_RESCUED ? 'ward.patient.safe'
            : id==='npc.r08.nurse' && f.WARD_RESCUED ? 'ward.nurse.safe'
            : id==='npc.r07.docker' && f.PORT_MANIFEST ? 'port.docker.return' : undefined;
        const ending=hubEnding(f);
        const after=ending && (id==='npc.r08.nurse' ? 'hub.nurse.'+ending :
            id==='npc.r09.master' ? 'hub.master.'+ending : id==='npc.r13.wei' && f.GRAVEL_SPOKEN && !lines.length && f.GRAVEL_REUNITED ? 'hub.wei.'+ending : undefined);
        const current=after ?? gravelGreeting ?? (id==='npc.r12.scholar' && f.GRAVEL_PAGE_RETURNED?'gravel.scholar':update);
        if (current) greeting.text=chapterLine(current);
    }
    if (!greeting && !lines.length) return false;
    const text=lines.length ? lines.map(row=>row.text).join('\n') : greeting!.text;
    emit('Interaction',{id,text,...(waitingItem?{waitingItem}:{}),
        ...(claimPaid?{claimPaid:true}:received?{received:true}:operated?{operated:true}:{})},greeting ? {mapId:map.id,objectId:id,lines:[greeting,...lines]}
        : lines.length>1 && (id.startsWith('site.r11.') || id.startsWith('site.r13.') || id==='site.r09.roster') ? {mapId:map.id,objectId:id,lines:lines.map(row=>inspectObject(map.id,object,row.text).lines[0])}
        : inspectObject(map.id,object,text));
    return true;
}
