import type { MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { chapterLine, chapterSpeech, inspectObject } from '../ChapterDialogue';
import type { InteractionLine } from '../contracts/Contracts';
import type { Emit, GameState } from './BattleSystem';

type Flags = Readonly<Record<string,boolean>>;
export type HubChoice = 'haltLine' | 'startRelay' | 'resumeRelay';

export function supplyPlan(f: Flags) {
    // Each alternative must represent something the player has actually arranged.
    const road = !!(f.BRIDGE_DRAINED || f.WIND_STATION);
    const medicine = !!(f.FALLS_MEDICINE || f.HUB_MEDICINE);
    const drivers = !!(f.NORTH_RELAY || f.HUB_DRIVERS);
    return {road, medicine, drivers, ready: road && medicine && drivers};
}

export function hubEnding(f: Flags): 'halt' | 'relay' | 'restored' | undefined {
    if (f.HUB_HALTED) return f.HUB_RESUPPLIED ? 'restored' : 'halt';
    if (f.HUB_HANDOVER) return 'relay';
}

export function supplyNotes(f: Flags) {
    const {road, medicine, drivers} = supplyPlan(f);
    const stock = f.WARD_RESCUED ? 'available' : f.FALLS_HOOK ? 'return' : f.FALLS_PEOPLE ? 'hook' : 'missing';
    const both = f.BRIDGE_DRAINED && f.WIND_STATION;
    const shift = both ? f.TOWER_SILENT ? 'both' : 'master' : f.TOWER_SILENT ? 'radio'
        : f.BRIDGE_DRAINED ? 'wind' : f.WIND_STATION ? 'bridge' : 'missing';
    return [
        {title:'路 · 药车通道', complete:road, text:chapterLine(f.BRIDGE_DRAINED?'hub.road.bridge':road?'hub.road.wind':'hub.road.missing')},
        {title:'药 · 三天存量', complete:medicine, text:chapterLine('hub.medicine.'+(f.FALLS_MEDICINE?'falls':medicine?'ward':stock))},
        {title:'人 · 自愿交班', complete:drivers, text:chapterLine('hub.drivers.'+(f.NORTH_RELAY?'salt':drivers?'tower':shift))},
    ];
}

export type HubRouteId = 'bridge'|'wind'|'falls'|'clinic'|'salt'|'tower'|'dispatch'|'ward';
export interface HubRoute {
    id: HubRouteId;
    label: string;
    mapId: string;
    objectId: string;
    step: string;
}

/** Reevaluate the next stop for a chosen errand from the same flags as the console.
 * In particular, one open road is enough to travel, but not to staff both shifts. */
export function hubRoutes(f: Flags): HubRoute[] {
    if (!f.GRAVEL_HUB_VISITED && !f.HUB_VISITED && !f.HUB_CLEAR) return [];
    const routes: HubRoute[] = [];
    const add = (id:HubRouteId,label:string,mapId:string,objectId:string,step:string) =>
        routes.push({id,label,mapId,objectId,step});
    const plan=supplyPlan(f);
    const bridge=(id:'bridge'|'salt',label:string)=>add(id,label,'r10_bridge','site.r10.sluice','桥腹镇　转动闸轮');
    const wind=(id:'wind'|'salt',label:string)=>{
        if (f.WIND_TRACKS) add(id,label,'r10_wind','site.r10.platform','风井镇　调查车辙尽头的旧站台');
        else add(id,label,'r10_wind','site.r10.tracks','风井镇　调查相反车辙');
    };
    if (!plan.road) {
        bridge('bridge','路　桥腹开闸');
        wind('wind','路　风井清障');
    }
    if (!plan.medicine) {
        if (f.FALLS_PEOPLE && !f.FALLS_HOOK) add('falls','药　鸣瀑打捞','r11_falls','site.r11.truck','鸣瀑　到事故药车挂黄钩');
        else add('falls','药　鸣瀑打捞','r11_falls','npc.r11.crane','鸣瀑　找邹钩吊起药箱');
        const label='药　白垒备药';
        if (f.WARD_RESCUED || f.WARD_ESCORT) add('clinic',label,'r08_clinic','npc.r08.nurse','白垒　找林护士预留三天药');
        else if (f.WARD_CLEAR) add('clinic',label,'r08_ward','npc.r08.patient','旧病区　接老周出门');
        else if (f.WARD_VENT_OFF) add('clinic',label,'r08_ward','enemy.r08.stretcher','旧病区　打倒担架螳');
        else add('clinic',label,'r08_ward','site.r08.valve','旧病区　关掉消毒喷口');
    }
    if (!plan.drivers) {
        const label='人　盐渡排班';
        if (!f.BRIDGE_DRAINED) bridge('salt',label);
        else if (!f.WIND_STATION) wind('salt',label);
        else add('salt',label,'r09_salt','npc.r09.master','盐渡　找陶站长排班');
        if (f.TOWER_SILENT) add('tower','人　塔集招募','r11_tower','npc.r11.radio','塔集　请程笛广播招司机');
        else add('tower','人　塔集招募','r11_radio3','site.r11.beacon','旧塔三层　关闭假信标');
    }
    if (plan.ready && (!f.HUB_CLOSED || hubEnding(f)==='halt')) {
        if (f.HUB_CLEAR) add('dispatch','交接台','r14_core','site.r14.console',f.HUB_HALTED?'中枢　恢复供药':'中枢　交接药车');
        else add('dispatch','交接台','r14_core','enemy.r14.dispatcher','中枢　击破总调度机');
    }
    if (f.HUB_CLOSED && !f.HUB_WARD_HOME) {
        if (f.HUB_WARD_OPEN) add('ward','护送返乡','r01_town_room_father','facility.r01.father','锈河修理铺　找父亲安顿伤员');
        else add('ward','接回伤员','r14_tunnel','site.r14.ward','运输隧道　调查东侧留观室');
    }
    return routes;
}

export function hubObjective(mapId: string, f: Flags): string | undefined {
    if (mapId==='r14_tunnel') return chapterLine(f.HUB_WARD_HOME?'hub.tunnel.both':f.HUB_WARD_OPEN?'hub.tunnel.exit':'hub.tunnel.ward');
    if (f.HUB_WARD_OPEN && !f.HUB_WARD_HOME && ['r01_world','r01_town','r01_town_room_father'].includes(mapId))
        return chapterLine('hub.ward.detail');
    if (mapId==='r14_coolant') return chapterLine(f.HUB_RELAY || f.HUB_CLEAR?'hub.objective.bypass':'hub.objective.relay');
    if (mapId!=='r13_hub' && mapId!=='r14_core') return;
    const done = hubEnding(f);
    if (done==='halt') return chapterLine(supplyPlan(f).ready?'hub.objective.resume':'hub.objective.prepare');
    if (done) return chapterLine(f.HUB_WARD_HOME?'hub.objective.complete':f.HUB_WARD_OPEN?'hub.tunnel.exit':'hub.objective.home');
    if (mapId==='r13_hub') return chapterLine(f.HUB_CLEAR?'hub.objective.inside':f.HUB_COOLANT?'hub.objective.open':
        f.COAL_COOLANT?'hub.objective.coolant':!f.GRAVEL_RECORD?'hub.objective.record':'hub.objective.gate');
    if (f.HUB_CLEAR) return chapterLine('hub.objective.console');
    return chapterLine(!f.HUB_LOG?'hub.objective.log':f.HUB_RELAY?'hub.objective.weakened':'hub.objective.fight');
}

export function hubInteraction(state: GameState, map: MapDefinition, object: MapObject, emit: Emit): boolean {
    const f=state.flags, id=object.id;
    const lines: InteractionLine[]=[];
    const inspect=(key:string)=>lines.push(inspectObject(map.id,object,chapterLine(key)).lines[0]);
    let operated=false;
    // The archive can also be read at the console. Missing an optional witness cannot block shutdown.
    const archive=()=>{
        inspect('hub.log.order');
        inspect(f.R01_HUNTER_START?'hub.log.hunter':'hub.log.lab');
        if (f.GRAVEL_AWAKE) inspect('hub.log.wei');
        else if (f.GRAVEL_RECORD) inspect('hub.log.tape');
        if (f.GRAVEL_PAGE_RETURNED) inspect('hub.log.paper');
        inspect('hub.log.relay');
        f.HUB_LOG=true;
    };
    if (id==='site.r14.ward' && map.id==='r14_tunnel') {
        inspect(f.HUB_WARD_HOME?'hub.ward.empty':f.HUB_WARD_OPEN?'hub.tunnel.exit':
            f.R01_HUNTER_START?'hub.ward.hunter':'hub.ward.lab');
    } else if (id==='site.r14.coolant' && map.id==='r13_hub') {
        if (!f.COAL_COOLANT) inspect('hub.coolant.hint');
        else {
            operated=!f.HUB_COOLANT;
            inspect(operated?'hub.coolant.open':'hub.coolant.repeat');
            f.HUB_COOLANT=true;
        }
    } else if (id==='site.r14.relay' && map.id==='r14_coolant') {
        operated=!f.HUB_RELAY && !f.HUB_CLEAR;
        inspect(f.HUB_CLEAR?'hub.relay.late':operated?'hub.relay.cut':'hub.relay.repeat');
        if (operated) f.HUB_RELAY=true;
    } else if (id==='site.r14.log' && map.id==='r14_core') {
        archive();
    } else if (id==='site.r14.console' && map.id==='r14_core') {
        if (!f.HUB_CLEAR) inspect('hub.objective.fight');
        else {
            if (!f.HUB_LOG) archive();
            const done=hubEnding(f);
            if (done) inspect('hub.result.'+done);
            if (!done || done==='halt') {
                if (!done) inspect('hub.console');
                for (const note of supplyNotes(f)) lines.push({kind:'narration',text:note.title+'　'+(note.complete?'已备':'待办')+'\n'+note.text});
            }
        }
    } else return false;
    emit('Interaction',{id,text:lines.map(line=>line.text).join('\n'),...(operated?{operated:true}:{})},
        {mapId:map.id,objectId:id,lines});
    return true;
}

/** Only the first choice is recorded as the ending. Restoring service is a later event. */
export function finishDispatch(state: GameState, action: HubChoice, lines: InteractionLine[]): void {
    const f=state.flags;
    f.HUB_CLOSED=true;
    if (action==='haltLine') {
        if (f.GRAVEL_AWAKE) lines.push(chapterSpeech('npc.r13.wei',chapterLine('hub.wei.stop')));
        lines.push({kind:'narration',text:chapterLine('hub.ward.find')});
        return;
    }
    if (f.GRAVEL_AWAKE) {
        const joins=!!(f.GRAVEL_REUNITED && f.GRAVEL_FREED);
        if (joins) f.HUB_WEI_SHIFT=true;
        lines.push(chapterSpeech('npc.r13.wei',chapterLine(joins?'hub.wei.join':'hub.wei.rest')));
    }
    lines.push(chapterSpeech(f.NORTH_RELAY?'npc.r09.master':'npc.r11.radio',
        chapterLine(f.NORTH_RELAY?'hub.dispatch.salt':'hub.dispatch.tower')));
    lines.push(chapterSpeech('npc.r08.nurse',chapterLine('hub.dispatch.arrival')));
    if (!f.HUB_WARD_OPEN) lines.push({kind:'narration',text:chapterLine('hub.ward.find')});
}
