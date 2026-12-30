import { finishDispatch, hubEnding, supplyNotes, supplyPlan } from './NorthernHub';
import { rescueLine, shortwaveTuner } from '../../content/definitions/ChapterItems';
import { lensLocations } from '../LensWorkshop';
import type { MapDefinition, MapObject, TravelMode } from '../../content/definitions/MapDefinition';
import { chapterInteractionLines, chapterLine, inspectObject } from '../ChapterDialogue';
import { collectInventoryItems, inventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY, TANK } from '../contracts/Contracts';
import type { ChapterStoryAction, Components, Position, Snapshot } from '../contracts/Contracts';
import type { ReadonlyData, World } from '../ecs/World';
import { requireEntity } from '../ecs/EntityQueries';
import type { Emit, GameState } from './BattleSystem';

type Progress = ReadonlyData<Pick<Snapshot, 'flags'>>;
const hasPumpSeal = (flags: Progress['flags']) => !!(flags.R02_PUMP_SEAL || flags['cache.r02.reeds']);
interface StoryOption { action: ChapterStoryAction; label: string; enabled: boolean; detail?: string }
const storyLine = (action: ChapterStoryAction): string => 'side.' + action.replace(/[A-Z]/g, char => '-' + char.toLowerCase());

/** Optional stories are anchored to existing, reachable field interactions. */
export function chapterStoryOptions(s: Progress, mapId: string, objectId: string, mode: TravelMode): StoryOption[] {
    const f = s.flags;
    if (mapId==='r09_salt' && objectId==='npc.r09.master' && f.BRIDGE_DRAINED && f.WIND_STATION && !f.NORTH_RELAY)
        return [{action:'northRelay',label:chapterLine('side.north-relay.label'),enabled:mode==='walk',
            detail:mode==='walk'?'江尺送到盐渡，沙禾接班':'下车后交谈'}];
    const walk = mode === 'walk', options: StoryOption[] = [];
    const add = (action: ChapterStoryAction, enabled = true, detail?: string) => {
        options.push({ action, label: chapterLine(storyLine(action) + '.label'), enabled: enabled && walk,
            detail: !walk ? '下车后交谈' : detail });
    };
    if (mapId==='r01_town_room_father' && objectId==='site.r01.bed' && f.HUB_HOME) {
        if (!f.HOME_BLUE_LINEN) add('packBlue',true,chapterLine('supplies.blue'));
        if (!f.HOME_GREY_LINEN) add('packGrey',true,chapterLine('supplies.grey'));
        return options;
    }
    if (mapId==='r12_coal' && objectId==='npc.r12.fireman' && f.COAL_CLEARED && !f.COAL_CYLINDER) {
        add('takeCylinder',true,chapterLine('supplies.cylinder'));
        return options;
    }
    if (mapId==='r12_lab' && objectId==='site.r12.manual' && f.COAL_MANUAL && !f.COAL_SAMPLE) {
        add('takeSample',true,chapterLine('supplies.sample'));
        return options;
    }
    if (mapId==='r14_tunnel' && objectId==='site.r14.ward' && f.HUB_CLOSED && !f.HUB_WARD_OPEN) {
        add('openWard',true,chapterLine('hub.ward.detail'));
        return options;
    }
    if (mapId==='r14_core' && objectId==='site.r14.console') {
        if (!f.HUB_CLEAR) return [];
        const outcome=hubEnding(f), plan=supplyPlan(f);
        if (!outcome) add('haltLine',true,chapterLine('hub.halt.detail'));
        if (!outcome || outcome==='halt') add(outcome?'resumeRelay':'startRelay',plan.ready,
            plan.ready?chapterLine('hub.relay.detail'):supplyNotes(f).filter(note=>!note.complete).map(note=>note.text).join('\n'));
        return options;
    }
    if ((f.GRAVEL_HUB_VISITED || f.HUB_VISITED) && !supplyPlan(f).medicine && f.WARD_RESCUED &&
        mapId==='r08_clinic' && objectId==='npc.r08.nurse') add('reserveMedicine',true,chapterLine('hub.medicine.detail'));
    if ((f.GRAVEL_HUB_VISITED || f.HUB_VISITED) && !supplyPlan(f).drivers && f.TOWER_SILENT &&
        mapId==='r11_tower' && objectId==='npc.r11.radio') add('callDrivers',true,chapterLine('hub.drivers.detail'));
    if (mapId==='r11_tower' && objectId==='npc.r11.radio' && f.TOWER_SILENT && !f.TOWER_TUNER)
        add('takeTuner',true,chapterLine('tower.tuner.detail'));
    if (mapId==='r13_transfer') {
        if (objectId==='site.r13.wake' && !f.GRAVEL_AWAKE) add('wakeWei',true,chapterLine('gravel.wake.detail'));
        if (objectId==='site.r13.release' && !f.GRAVEL_FREED)
            add('freeCrew',!!f.GRAVEL_AWAKE,chapterLine(f.GRAVEL_AWAKE?'gravel.release.detail':'gravel.objective.wake'));
        if (objectId==='npc.r13.wei' && f.GRAVEL_AWAKE && f.COAL_PAGE && !f.GRAVEL_PAGE_RETURNED)
            add('returnPage',true,chapterLine('gravel.return.detail'));
        return options;
    }
    if (mapId==='r11_falls' && objectId==='npc.r11.crane') {
        if (f.FALLS_SAVED && !f.FALLS_LINE) add('takeLine',true,chapterLine('falls.line.detail'));
        if (!f.FALLS_PEOPLE && !f.FALLS_MEDICINE) {
            add('liftPeople',true,chapterLine('falls.crane.people-detail'));
            add('liftMedicine',true,chapterLine('falls.crane.medicine-detail'));
        } else if (!f.FALLS_PEOPLE || !f.FALLS_MEDICINE) {
            const medicine = !!f.FALLS_PEOPLE;
            const ready = medicine ? !!f.FALLS_HOOK : !!f.FALLS_ROPE;
            const action = medicine ? 'liftMedicine' : 'liftPeople';
            const detail = chapterLine(ready ? 'falls.objective.back' : medicine ? 'falls.objective.truck' : 'falls.objective.rope');
            options.push({action,label:chapterLine(storyLine(action)+'.return.label'),
                enabled:walk && ready,detail:walk ? detail : '下车后交谈'});
        }
        return options;
    }
    if (mapId==='r11_radio3' && objectId==='site.r11.beacon' && !f.TOWER_SILENT) {
        add('cutSignal',true,chapterLine('tower.beacon.after'));
        return options;
    }
    if (!f.R01_HOME) return [];
    if (mapId === 'r01_town_room_father' && objectId === 'facility.r01.father') {
        if (!f.R01_FAMILY_TEST_DONE && f.R01_NOTEBOOK) {
            if (!f.R01_FAMILY_TEST_STARTED) add('familyTest');
            else add('familyReport', !!f.R01_FAMILY_TEST_DRIVEN, f.R01_FAMILY_TEST_DRIVEN ? undefined : chapterLine('side.family.drive'));
        }
        if (!f.R01_HUNTER_START && !f.R01_SEARCH_REVIEWED && f.R01_SEARCH_RECYCLER && f.R01_SEARCH_BAR) add('searchReview');
        if (f.R01_EVIDENCE && !f.R01_EXPERIMENT_REVIEWED && f.R01_EXPERIMENT_GUILD && f.PARTY_MECHANIC && f.PARTY_FIGHTER && (f.R01_RECORD || f.R01_PLANS))
            add('experimentReview');
        if (f.R03_RESCUE_COMPLETE && !f.R03_BELL_HUNG) add('hangBell');
    } else if (mapId === 'r01_world' && objectId === 'story.r01.townsperson' && !f.R01_HUNTER_START && !f.R01_SEARCH_RECYCLER) {
        add('searchRecycler');
    } else if (mapId === 'r01_town_room_home-2' && objectId === 'facility.r01.bar' && !f.R01_HUNTER_START && !f.R01_SEARCH_BAR) {
        add('searchBar');
    } else if (mapId === 'r01_town_room_guild' && objectId === 'facility.r01.guild' && f.R01_EVIDENCE && !f.R01_EXPERIMENT_GUILD) {
        add('experimentGuild');
    } else if (mapId === 'r02_tideworks' && objectId === 'site.r02.pump' && !f.R02_PUMP_REPAIRED) {
        const cleared = !!f.TIDEWORKS_PUMP_CLEAR, gotSpare = hasPumpSeal(f);
        add('repairPump', cleared && gotSpare, !cleared ? chapterLine('side.pump.clear') : !gotSpare ? chapterLine('side.pump.spare') : undefined);
    } else if (mapId === 'r03_windlock' && objectId === 'site.r03.rescue' && !f.R03_RESCUE_STARTED) {
        const safe = !!f.WINDLOCK_KEEPER_CLEAR && !!f.R03_SENTRY_DISABLED;
        add('startRescue', safe && !!f.PARTY_FIGHTER, !safe ? chapterLine('side.rescue.safe') : undefined);
    } else if (mapId === 'r02_tideworks' && objectId === 'aid.r02.pump' && f.R03_RESCUE_STARTED && !f.R03_RESCUE_COMPLETE) {
        add('finishRescue');
    }
    return options;
}

const flagsForAction: Record<ChapterStoryAction, string> = {
    takeLine:'FALLS_LINE', takeTuner:'TOWER_TUNER', takeCylinder:'COAL_CYLINDER', takeSample:'COAL_SAMPLE', packBlue:'HOME_BLUE_LINEN', packGrey:'HOME_GREY_LINEN',
    openWard:'HUB_WARD_OPEN', reserveMedicine:'HUB_MEDICINE', callDrivers:'HUB_DRIVERS',
    haltLine:'HUB_HALTED', startRelay:'HUB_HANDOVER', resumeRelay:'HUB_RESUPPLIED',
    wakeWei:'GRAVEL_AWAKE', returnPage:'GRAVEL_PAGE_RETURNED', freeCrew:'GRAVEL_FREED',
    northRelay: 'NORTH_RELAY', liftPeople: 'FALLS_PEOPLE', liftMedicine: 'FALLS_MEDICINE', cutSignal: 'TOWER_SILENT',
    familyTest: 'R01_FAMILY_TEST_STARTED', familyReport: 'R01_FAMILY_TEST_DONE',
    searchRecycler: 'R01_SEARCH_RECYCLER', searchBar: 'R01_SEARCH_BAR', searchReview: 'R01_SEARCH_REVIEWED',
    experimentGuild: 'R01_EXPERIMENT_GUILD', experimentReview: 'R01_EXPERIMENT_REVIEWED',
    repairPump: 'R02_PUMP_REPAIRED', startRescue: 'R03_RESCUE_STARTED', finishRescue: 'R03_RESCUE_COMPLETE', hangBell: 'R03_BELL_HUNG',
};

export function isChapterStoryAction(action: string): action is ChapterStoryAction {
    return Object.prototype.hasOwnProperty.call(flagsForAction, action);
}

function pageHeldByLeader(ecs: World<Components>) {
    const entity=requireEntity(ecs,INVENTORY,'inventory');
    const bag=ecs.get(entity,'inventory');
    const index=bag.items.findIndex(item=>item.templateId==='item.coal.page' && inventoryOwner(item)===HERO);
    return {entity,bag,index};
}

const storyGifts: Partial<Record<ChapterStoryAction,string>> = {
    takeLine:rescueLine.id, takeTuner:shortwaveTuner, takeCylinder:'item.fc.d9', takeSample:'item.fc.9d', packBlue:'item.fc.c1', packGrey:'item.fc.c2',
};

function giftPlan(ecs: World<Components>, action: ChapterStoryAction) {
    const template=storyGifts[action];
    if (!template) return;
    const leader=requireEntity(ecs,HERO,'driver');
    const vehicleId=ecs.get(leader,'driver').vehicleId;
    const install = action==='takeLine' ? 'falls.line.park' : action==='takeTuner' ? 'tower.tuner.park' : undefined;
    const vehicleGift = action==='takeCylinder' || !!install;
    if (vehicleGift) {
        const entity=requireEntity(ecs,vehicleId,'vehicle');
        const p=ecs.get(leader,'position'), car=ecs.get(entity,'position');
        if (!car || p.mapId!==car.mapId || Math.abs(p.x-car.x)+Math.abs(p.y-car.y)>1 ||
            install && ecs.get(entity,'vehicle').rental)
            return {error:chapterLine(install ?? 'supplies.park')};
    }
    const entity=requireEntity(ecs,INVENTORY,'inventory'), bag=ecs.get(entity,'inventory');
    const items=collectInventoryItems(bag.items,storyLine(action),[template],vehicleId);
    if (!items) return {error:chapterLine(vehicleGift?'supplies.tank-full':'supplies.full')};
    return {entity,bag:{...bag,items}};
}

export function prepareChapterStory(ecs: World<Components>, state: GameState, map: MapDefinition,
    object: MapObject, action: ChapterStoryAction, mode: TravelMode): string | undefined {
    const option = chapterStoryOptions(state, map.id, object.id, mode).find(row => row.action === action);
    if (!option?.enabled) return option?.detail || '这个故事暂时还不能继续。';
    if (storyGifts[action]) return giftPlan(ecs,action)?.error;
    if (action==='returnPage' && pageHeldByLeader(ecs).index<0) return chapterLine('gravel.return.other');
    if (action === 'familyTest') {
        const car = ecs.get(requireEntity(ecs,TANK,'position'), 'position');
        if (car.mapId !== map.id && car.mapId !== 'r01_town') return chapterLine('side.family.bring');
    }
    if (action === 'startRescue' || action === 'finishRescue') {
        const fighter = ecs.query('partyMember','actor','position','driver').find(entity => ecs.get(entity,'partyMember').role === 'fighter');
        if (fighter === undefined || ecs.get(fighter,'position').mapId !== map.id || ecs.get(fighter,'partyMember').recovery ||
            ecs.get(fighter,'actor').hp <= 0 || ecs.get(fighter,'driver').mode !== 'walk')
            return chapterLine('side.rescue.fighter');
    }
}

export function applyChapterStory(ecs: World<Components>, state: GameState, map: MapDefinition, object: MapObject, action: ChapterStoryAction, emit: Emit): void {
    const f=state.flags;
    const gift=giftPlan(ecs,action);
    if (gift) {
        if (!gift.bag) return;
        ecs.set(gift.entity,'inventory',gift.bag);
    }
    if (action==='returnPage') {
        const {entity,bag,index}=pageHeldByLeader(ecs);
        if (index<0) return;
        bag.items.splice(index,1);
        ecs.set(entity,'inventory',bag);
    }
    const lift=action==='liftPeople' || action==='liftMedicine';
    const second=lift && (f.FALLS_PEOPLE || f.FALLS_MEDICINE);
    if (second) f.FALLS_SAVED=true;
    else if (action==='liftPeople') f.FALLS_PEOPLE_FIRST=true;
    f[flagsForAction[action]] = true;
    const id = storyLine(action)+(second?'.return':'');
    const text = chapterLine(id);
    const lines=[...chapterInteractionLines(id,state.heroName)];
    const final=action==='haltLine' || action==='startRelay' || action==='resumeRelay';
    if (final) finishDispatch(state,action,lines);
    emit('Interaction', { id: object.id, text }, { mapId: map.id, objectId: object.id, lines });
}

/** A real trip through the home town completes the notebook test-drive. */
export function recordFamilyDrive(ecs: World<Components>, state: GameState, map: MapDefinition, to: Position, emit: Emit): void {
    if (map.id !== 'r01_town' || !state.flags.R01_FAMILY_TEST_STARTED || state.flags.R01_FAMILY_TEST_DRIVEN) return;
    const driver = ecs.get(requireEntity(ecs,HERO,'driver'),'driver');
    if (driver.mode !== 'drive' || driver.vehicleId !== TANK || to.y < 24 || to.y > 26 || to.x < 18 || to.x > 22) return;
    state.flags.R01_FAMILY_TEST_DRIVEN = true;
    emit('Interaction', { id:'side.family.drive', text:chapterLine('side.family.arrived') });
}

export function chapterStoryLandmark(state: GameState, map: MapDefinition, object: MapObject, mode: TravelMode, emit: Emit): boolean {
    const f = state.flags;
    let text: string;
    if (map.id==='r01_town_room_father' && object.id==='site.r01.bed' && f.HUB_HOME) {
        text=chapterLine(f.HOME_BLUE_LINEN && f.HOME_GREY_LINEN?'supplies.linen.empty':
            f.HOME_BLUE_LINEN || f.HOME_GREY_LINEN?'supplies.linen.last':'supplies.linen');
    } else if (map.id === 'r02_tideworks' && object.id === 'site.r02.pump') {
        text = chapterLine(f.R02_PUMP_REPAIRED ? 'side.pump.done' : !f.TIDEWORKS_PUMP_CLEAR ? 'side.pump.clear' :
            !hasPumpSeal(f) ? 'side.pump.spare' : 'side.pump.ready');
    } else if (map.id === 'r03_windlock' && object.id === 'site.r03.rescue') {
        text = chapterLine(f.R03_RESCUE_COMPLETE ? 'side.rescue.done' : f.R03_RESCUE_STARTED ? 'side.rescue.escort' :
            f.WINDLOCK_KEEPER_CLEAR && f.R03_SENTRY_DISABLED ? 'side.rescue.ready' : 'side.rescue.safe');
    } else return false;
    if (mode === 'drive') text = '停车后步行靠近调查。';
    emit('Interaction', { id:object.id, text }, inspectObject(map.id,object,text));
    return true;
}

export interface ChapterSideStory { title: string; text: string; complete: boolean }
export function chapterSideStories(s: Progress): ChapterSideStory[] {
    const f = s.flags;
    const story = (title: string, id: string, complete: boolean): ChapterSideStory => ({ title, text:chapterLine(id), complete });
    const stories: ChapterSideStory[] = [];
    if (f.GRAVEL_HUB_VISITED || f.HUB_VISITED || f.HUB_CLEAR) {
        const ending=hubEnding(f);
        if (ending) stories.push(story(ending==='relay'?'人工接力':'车站熄灯','hub.result.'+ending,true));
        if (ending==='restored') stories.push(story('重新通车','side.resume-relay',true));
        if (f.HUB_CLOSED) stories.push(story('留观室的两张床',f.HUB_WARD_HOME?'hub.ward.home':
            f.HUB_WARD_OPEN?'side.open-ward':'hub.ward.find',!!f.HUB_WARD_HOME));
        stories.push(...supplyNotes(f));
        stories.push(story('北线总调度机',f.HUB_CLEAR?'hub.victory':f.HUB_RELAY?'hub.objective.weakened':'hub.objective.fight',!!f.HUB_CLEAR));
        stories.push(story('代驾档案',f.HUB_LOG?'hub.log.order':'hub.objective.log',!!f.HUB_LOG));
        if (!f.HUB_CLEAR) stories.push(story('空车继电器',f.HUB_RELAY?'hub.relay.repeat':f.HUB_COOLANT?'hub.objective.relay':
            f.COAL_COOLANT?'hub.objective.coolant':'hub.coolant.hint',!!f.HUB_RELAY));
    }
    if (f.GRAVEL_VISITED) {
        stories.push(story('拦车臂的电源',f.GRAVEL_POWER?'gravel.power.done':'gravel.objective.ramp',!!f.GRAVEL_POWER));
        stories.push(story('绞盘缺把手',f.GRAVEL_FREIGHT?'gravel.freight.done':'gravel.freight.missing',!!f.GRAVEL_FREIGHT));
    }
    if (f.GRAVEL_YARD_VISITED || f.GRAVEL_TRANSFER_VISITED) {
        stories.push(story('七号舱里的司机',f.GRAVEL_AWAKE?'side.wake-wei':'gravel.objective.yard',!!f.GRAVEL_AWAKE));
        stories.push(story('三声短哨',f.GRAVEL_FREED?'side.free-crew':f.GRAVEL_AWAKE?'gravel.objective.release':'gravel.objective.wake',!!f.GRAVEL_FREED));
        if (f.GRAVEL_AWAKE) {
            stories.push(story('谁来签字',f.GRAVEL_PAGE_RETURNED?'side.return-page':f.COAL_PAGE?'gravel.objective.paper':'gravel.objective.fetch',!!f.GRAVEL_PAGE_RETURNED));
            if (f.GRAVEL_PAGE_RETURNED) stories.push(story('桥头交车',f.GRAVEL_REUNITED?'gravel.reunion':f.FALLS_KEY?'gravel.objective.meet':'gravel.wei.ask',!!f.GRAVEL_REUNITED));
        }
    }
    if (f.GRAVEL_HUB_VISITED) stories.push(story('代签的命令',f.GRAVEL_RECORD?'gravel.record':'gravel.objective.record',!!f.GRAVEL_RECORD));
    if (f.FALLS_VISITED || f.FALLS_PEOPLE || f.FALLS_MEDICINE) {
        const rescue = f.FALLS_SAVED ? (f.FALLS_PEOPLE_FIRST?'north.roster.saved-people':'north.roster.saved-medicine')
            : f.FALLS_ROPE || f.FALLS_HOOK ? 'falls.objective.back' : f.FALLS_PEOPLE ? 'falls.objective.truck'
            : f.FALLS_MEDICINE ? 'falls.objective.rope' : 'falls.objective.crane';
        stories.push(story('瀑下两趟绞盘',rescue,!!f.FALLS_SAVED));
        if (f.FALLS_SAVED && !f.FALLS_LINE) stories.push(story('吊机旁的绳盘','falls.line.waiting',false));
        stories.push(story('空车的刹车声',f.FALLS_RECORD?'falls.truck.read':f.FALLS_KEY?'falls.key.read':'falls.objective.driver',!!f.FALLS_RECORD));
    }
    if (f.TOWER_SILENT && !f.TOWER_TUNER) stories.push(story('报务台的短波','tower.tuner.waiting',false));
    if (f.TOWER_VISITED || f.TOWER_PROOF || f.TOWER_CONTACT) {
        stories.push(story('同一刻的签收',f.TOWER_PROOF?'tower.paper':'tower.objective.paper',!!f.TOWER_PROOF));
        stories.push(story('话筒里的水声',f.GRAVEL_AWAKE?'gravel.voice.closed':f.TOWER_CONTACT?'tower.voice.repeat':f.TOWER_TRANSCRIPT?'tower.voice.dark':'tower.objective.voice',
            !!(f.GRAVEL_AWAKE || f.TOWER_CONTACT || f.TOWER_TRANSCRIPT)));
    }
    if (f.COAL_SOUTH_VISITED || f.COAL_TOWN_VISITED || f.COAL_HYDRANT) {
        stories.push(story('山火下的林道',f.COAL_CLEARED?'coal.objective.road':f.COAL_HYDRANT?'coal.objective.fire':'coal.objective.south',!!f.COAL_CLEARED));
        stories.push(story('渠底的蒸汽',f.COAL_VALVE?'coal.valve.done':'coal.objective.valve',!!f.COAL_VALVE));
    }
    if (f.COAL_LAB_VISITED || f.COAL_PAGE || f.COAL_COOLANT) {
        stories.push(story('铅笔写的八个字',f.COAL_PAGE?'coal.page.read':'coal.objective.scholar',!!f.COAL_PAGE));
        stories.push(story('白汽下的铁梯',f.COAL_COOLANT?'coal.coolant':'coal.objective.clue',!!f.COAL_COOLANT));
    }
    if (!f.R01_HOME) return stories;
    if (!f.R01_HUNTER_START || f.R01_HUNTER_BOARDED) stories.push(
        story('让爹也试试', f.R01_FAMILY_TEST_DONE ? 'side.family.done' : !f.R01_NOTEBOOK ? 'side.family.notebook'
            : !f.R01_FAMILY_TEST_STARTED ? 'side.family.start' : !f.R01_FAMILY_TEST_DRIVEN ? 'side.family.drive' : 'side.family.arrived', !!f.R01_FAMILY_TEST_DONE));
    if (!f.R01_HUNTER_START) stories.push(story('失踪的那几天', f.R01_SEARCH_REVIEWED ? 'side.search.done' : !f.R01_SEARCH_RECYCLER ? 'side.search.recycler'
        : !f.R01_SEARCH_BAR ? 'side.search.bar' : 'side.search.review', !!f.R01_SEARCH_REVIEWED));
    if (f.R01_EVIDENCE) stories.push(story('没有名字的实验体', f.R01_EXPERIMENT_REVIEWED ? 'side.experiment.done' :
        !f.R01_EXPERIMENT_GUILD ? 'side.experiment.guild' : !f.PARTY_MECHANIC ? 'side.experiment.party' :
        !f.PARTY_FIGHTER ? 'side.experiment.fighter' :
        !f.R01_RECORD && !f.R01_PLANS ? 'side.experiment.terminal' : 'side.experiment.review', !!f.R01_EXPERIMENT_REVIEWED));
    if (f.TIDEWORKS_MECHANIC_MET || f.TIDEWORKS_PUMP_CLEAR || f.PARTY_MECHANIC) stories.push(story('温缆的旧水泵',
        f.R02_PUMP_REPAIRED ? 'side.pump.done' : !f.TIDEWORKS_PUMP_CLEAR ? 'side.pump.clear' :
            !hasPumpSeal(f) ? 'side.pump.spare' : 'side.pump.ready', !!f.R02_PUMP_REPAIRED));
    if (f.PARTY_FIGHTER) stories.push(story('乔临的救援行动', f.R03_RESCUE_COMPLETE ? 'side.rescue.done' : f.R03_RESCUE_STARTED ?
        'side.rescue.escort' : f.WINDLOCK_KEEPER_CLEAR && f.R03_SENTRY_DISABLED ? 'side.rescue.ready' : 'side.rescue.safe', !!f.R03_RESCUE_COMPLETE));
    if (f.R03_RESCUE_COMPLETE) stories.push(story('最后一声铜钟', f.R03_BELL_HUNG ? 'side.bell.done' : 'side.bell.deliver', !!f.R03_BELL_HUNG));
    const sites = lensLocations(f);
    if (f.WINDLOCK_PATROL_CLEAR || f.OPTICS_BUILT || sites.some(s=>s.found)) {
        const parts = sites.map(site=>(site.found ? '已取 ' : '')+site.label+'　'+site.text);
        const summary = chapterLine(f.OPTICS_BUILT ? 'optics.finish.journal' : 'optics.start.journal');
        if (f['cache.optics.ring'] && !f.OPTICS_GEM) parts.push('带戒指到鸣沙装备店换宝石镜。');
        stories.push({title:'沙里的镜片', text:[summary,...parts].join('\n'),complete:!!f.OPTICS_BUILT});
    }
    return stories;
}
