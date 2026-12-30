import { chapterNpcsData } from '../registries/chapter-npcs.generated';

/** First playable tuning, separate from presentation and original-game statistics. */
export const earlySmallEnemies = ['ant', 'bug', 'snail', 'cannon'];
export const H07_EVENT = 'event.r01.h07';
export const HUB_DISPATCHER = 'enemy.r14.dispatcher';
const HUB_DISPATCHER_TABLE = 'encounter.r14.dispatcher';

export function battleMayFlee(battle: {source:string;sourceObjectId?:string|null} | null | undefined): boolean {
    return battle?.source === 'random' || battle?.sourceObjectId === HUB_DISPATCHER;
}

export function dispatcherCarCount(relayCut?: boolean): number {
    return relayCut ? 1 : 2;
}

export function dispatcherStage(round: number): 1|2|3 {
    if (round <= 2) return 1;
    return round <= 4 ? 2 : 3;
}
/** The locked gate separates the two approaches until the crew defeats H-07. */
export function h07Checkpoint(flags: Readonly<Record<string,boolean>>) {
    return flags.R01_SURFACE ? {spawn:'from_surface', name:'地表坡道'} : {spawn:'from_lab', name:'转运间'};
}
export const WINDLOCK_PATROL = 'enemy.r03.patrol';
export const WINDLOCK_KEEPER = 'enemy.r03.keeper';
export const RIVETJAW_OBJECT = chapterNpcsData.bounty.objectId;
export const RIVETJAW_BOUNTY = chapterNpcsData.bounty.id;
export const RIVETJAW_PAYOUT = chapterNpcsData.bounty.payout;
export const portContract = {id:'bounty.r07.tug',objectId:'enemy.r07.tug',label:'钩尾拖轮',
    tableId:'encounter.bounty.tug',payout:18000,collection:'找锚湾码头工领赏'};
export const wardContract = {id:'bounty.r08.stretcher',objectId:'enemy.r08.stretcher',label:'担架螳',
    tableId:'encounter.bounty.stretcher',payout:24000,collection:'救出病人后找白垒护士领赏'};
export const drillContract = {id:'bounty.r09.drill',objectId:'enemy.r09.drill',label:'逆流钻',
    tableId:'encounter.bounty.drill',payout:28000,collection:'找旧船闸闸工领赏'};
export const anchorContract = {id:'bounty.r09.anchor',objectId:'enemy.r09.anchor',label:'盐渡拖锚兽',
    tableId:'encounter.bounty.anchor',payout:36000,collection:'找盐渡船工领赏'};
export const rivetsContract = {id:'bounty.r10.rivets',objectId:'enemy.r10.rivets',label:'桥墩钉群',
    tableId:'encounter.bounty.rivets',payout:42000,collection:'找桥腹镇水尺看守领赏'};
export const broodContract = {id:'bounty.r10.brood',objectId:'enemy.r10.brood',label:'沙钟母虫',
    tableId:'encounter.bounty.brood',payout:48000,collection:'找风井镇脚夫领赏'};
export const scytheContract = {id:'bounty.r11.scythe',objectId:'enemy.r11.scythe',label:'悬索镰',
    tableId:'encounter.bounty.scythe',payout:60000,collection:'找鸣瀑吊车工领赏'};
export const echoContract = {id:'bounty.r11.echo',objectId:'enemy.r11.echo',label:'伪报机',
    tableId:'encounter.bounty.echo',payout:78000,collection:'找塔集报务员领赏'};
export const furnaceContract = {id:'bounty.r12.furnace',objectId:'enemy.r12.furnace',label:'喷炉车',
    tableId:'encounter.bounty.furnace',payout:92000,collection:'找炭林巡护员石杉领赏'};
export const pupaContract = {id:'bounty.r12.pupa',objectId:'enemy.r12.pupa',label:'玻璃蛹',
    tableId:'encounter.bounty.pupa',payout:110000,collection:'找研究员顾苓领赏'};
export const cutterContract = {id:'bounty.r13.cutter',objectId:'enemy.r13.cutter',label:'履带闸刀',
    tableId:'encounter.bounty.cutter',payout:138000,collection:'找砾关整备员梁钳领赏'};
export const trainContract = {id:'bounty.r13.train',objectId:'enemy.r13.train',label:'末班货列',
    tableId:'encounter.bounty.train',payout:180000,collection:'找货场调度员许哨领赏'};
export const southernContracts = [portContract, wardContract, drillContract, anchorContract, rivetsContract, broodContract,
    scytheContract, echoContract, furnaceContract, pupaContract, cutterContract, trainContract] as const;
export const flareGun = { id:'item.tower.flare', accuracy:20,
    detail:'命中后，本回合内后手队友攻击同一目标时，命中率提高 20 个百分点' } as const;
export function southernContract(objectId?: string | null) {
    return southernContracts.find(contract => contract.objectId === objectId);
}
/** Field contracts use a bounty ID. The visible scrapyard boss predates that field. */
export function battleBounty(id?: string, sourceObjectId?: string | null) {
    if (sourceObjectId === RIVETJAW_OBJECT) return {id:RIVETJAW_BOUNTY,label:enemies.jaw.name,payout:RIVETJAW_PAYOUT,tableId:'encounter.r01.bounty'};
    return southernContract(sourceObjectId) ?? (id ? chapterNpcsData.fieldBounties.find(b=>b.id===id) : undefined);
}
export type EnemyBodyKind = 'organic' | 'mechanical';
export interface EnemyDefinition {
    id: string; name: string; hp: number; attack: number; defense: number; speed: number;
    gold: number; experience: number; spriteId: string; bodyKind?: EnemyBodyKind; tactic?: string;
}
export const enemies: Record<string, EnemyDefinition> = {
    tug: { id:'tug', name:portContract.label, hp:510, attack:48, defense:32, speed:3, gold:110, experience:136, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    stretcher: { id:'stretcher', name:wardContract.label, hp:315, attack:33, defense:18, speed:13, gold:95, experience:148, spriteId:'r01_acid_killer_bug' },
    drill: { id:'drill', name:drillContract.label, hp:430, attack:37, defense:26, speed:11, gold:120, experience:158, spriteId:'r01_pipe_cannon', bodyKind:'mechanical' },
    anchor: { id:'anchor', name:anchorContract.label, hp:535, attack:42, defense:29, speed:7, gold:145, experience:182, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    rivets: { id:'rivets', name:rivetsContract.label, hp:150, attack:34, defense:36, speed:8, gold:60, experience:72, spriteId:'r01_scrap_ant', bodyKind:'mechanical' },
    brood: { id:'brood', name:broodContract.label, hp:655, attack:48, defense:33, speed:8, gold:175, experience:203, spriteId:'r01_acid_killer_bug', bodyKind:'organic' },
    broodling: { id:'broodling', name:'沙钟幼虫', hp:70, attack:23, defense:9, speed:12, gold:0, experience:0, spriteId:'r01_scrap_ant', bodyKind:'organic' },
    scythe: { id:'scythe', name:scytheContract.label, hp:1050, attack:75, defense:52, speed:14, gold:230, experience:242, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    echo: { id:'echo', name:echoContract.label + '真身', hp:880, attack:70, defense:42, speed:9, gold:280, experience:272, spriteId:'r01_pipe_cannon', bodyKind:'mechanical' },
    echo_decoy: { id:'echo_decoy', name:echoContract.label + '分身', hp:92, attack:42, defense:18, speed:11, gold:0, experience:0, spriteId:'r01_boiler_snail', bodyKind:'mechanical' },
    furnace: { id:'furnace', name:furnaceContract.label, hp:1280, attack:85, defense:62, speed:8, gold:340, experience:316, spriteId:'r03_windlock_keeper', bodyKind:'mechanical' },
    pupa: { id:'pupa', name:pupaContract.label, hp:450, attack:61, defense:44, speed:16, gold:420, experience:352, spriteId:'r01_boiler_snail', bodyKind:'organic' },
    cutter: { id:'cutter', name:cutterContract.label, hp:1640, attack:86, defense:96, speed:6, gold:510, experience:460, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    train: { id:'train', name:trainContract.label, hp:2020, attack:98, defense:90, speed:5, gold:650, experience:510, spriteId:'r03_windlock_keeper', bodyKind:'mechanical' },
    train_switcher: { id:'train_switcher', name:'调车机', hp:82, attack:42, defense:24, speed:10, gold:0, experience:0, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    dispatcher: { id:'dispatcher', name:'总调度机', hp:3180, attack:101, defense:110, speed:7, gold:0, experience:900, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    dispatcher_car: { id:'dispatcher_car', name:'无人空车', hp:82, attack:45, defense:24, speed:10, gold:0, experience:0, spriteId:'r03_windlock_keeper', bodyKind:'mechanical' },
    road_spike: { id: 'road_spike', name: '路钉群主', hp: 84, attack: 16, defense: 6, speed: 8, gold: 24, experience: 30, spriteId: 'r01_scrap_ant' },
    signal_runner: { id: 'signal_runner', name: '三足信号车', hp: 112, attack: 21, defense: 8, speed: 9, gold: 30, experience: 38, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    press_claw: { id: 'press_claw', name: '回收场压板机', hp: 190, attack: 25, defense: 15, speed: 4, gold: 42, experience: 58, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
    ash_moth: { id: 'ash_moth', name: '灰翅蚀蛾', hp: 150, attack: 23, defense: 11, speed: 11, gold: 37, experience: 51, spriteId: 'r01_acid_killer_bug' },
    branch_ant: { id: 'branch_ant', name: '倒枝猎蚁', hp: 172, attack: 24, defense: 12, speed: 8, gold: 45, experience: 64, spriteId: 'r01_scrap_ant' },
    dry_pump: { id: 'dry_pump', name: '拒水旧泵', hp: 235, attack: 28, defense: 17, speed: 5, gold: 47, experience: 69, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    reed_snail: { id: 'reed_snail', name: '芦潮响螺', hp: 152, attack: 23, defense: 14, speed: 4, gold: 49, experience: 73, spriteId: 'r01_boiler_snail' },
    rail_validator: { id: 'rail_validator', name: '裂轨校验车', hp: 435, attack: 53, defense: 36, speed: 7, gold: 56, experience: 82, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
    cellar_bug: { id: 'cellar_bug', name: '盐背穴虫', hp: 290, attack: 38, defense: 25, speed: 10, gold: 54, experience: 79, spriteId: 'r01_acid_killer_bug' },
    tar_shell: { id:'tar_shell', name:'油皮甲螺', hp:172, attack:24, defense:16, speed:4, gold:39, experience:60, spriteId:'r01_boiler_snail' },
    hose_reel: { id:'hose_reel', name:'绞管炮车', hp:212, attack:26, defense:17, speed:6, gold:53, experience:75, spriteId:'r01_pipe_cannon', bodyKind:'mechanical' },
    bell_midge: { id:'bell_midge', name:'钟腹毒蝇', hp:252, attack:29, defense:16, speed:13, gold:55, experience:82, spriteId:'r01_acid_killer_bug' },
    silt_jaw: { id:'silt_jaw', name:'咬闸钳', hp:330, attack:34, defense:21, speed:6, gold:68, experience:89, spriteId:'r01_rivet_jaw', bodyKind:'mechanical' },
    toll_gun: { id:'toll_gun', name:'拦路税炮', hp:485, attack:53, defense:37, speed:7, gold:78, experience:97, spriteId:'r01_pipe_cannon', bodyKind:'mechanical' },
    span_walker: { id:'span_walker', name:'拆桥行者', hp:610, attack:59, defense:41, speed:4, gold:99, experience:115, spriteId:'r03_windlock_keeper', bodyKind:'mechanical' },
    keeper: { id: 'keeper', name: '风阀守门机', hp: 172, attack: 21, defense: 12, speed: 4, gold: 175, experience: 120, spriteId: 'r03_windlock_keeper', bodyKind: 'mechanical' },
    bell_bloom: { id:'bell_bloom', name:'烟囱花', hp:30, attack:11, defense:3, speed:5, gold:17, experience:16,
        spriteId:'wild_bell_bloom', tactic:'开花前先蓄气。安眠雾弹能打断喷酸。' },
    auger_grub: { id:'auger_grub', name:'钻砂蠕虫', hp:46, attack:15, defense:6, speed:7, gold:25, experience:24,
        spriteId:'wild_auger_grub', tactic:'伏进沙里会减伤。钻尖露出来后，下一击最好防御。' },
    barrel_jay: { id:'barrel_jay', name:'铳嘴翠鸟', hp:39, attack:15, defense:4, speed:16, gold:24, experience:22,
        spriteId:'wild_barrel_jay', bodyKind:'mechanical', tactic:'动作快，装甲薄。成群时可用破片弹。' },
    valve_turtle: { id:'valve_turtle', name:'汽阀甲龟', hp:68, attack:16, defense:13, speed:3, gold:37, experience:36,
        spriteId:'wild_valve_turtle', tactic:'闭阀缩壳时减伤，开口喷汽后再集火。' },
    oil_walker: { id:'oil_walker', name:'跑腿油罐', hp:51, attack:18, defense:6, speed:11, gold:33, experience:30,
        spriteId:'wild_oil_walker', bodyKind:'mechanical', tactic:'喷嘴朝上时准备喷火。冷风机能减轻火伤。' },
    reed_frog: { id:'reed_frog', name:'背筒泽蛙', hp:72, attack:21, defense:7, speed:9, gold:42, experience:42,
        spriteId:'wild_reed_frog', tactic:'背筒抬高后要发射火箭。先打断或防御。' },
    one_mortar: { id:'one_mortar', name:'独响臼炮', hp:84, attack:23, defense:12, speed:4, gold:55, experience:48,
        spriteId:'wild_one_mortar', bodyKind:'mechanical', tactic:'只带一发重弹。打断装填后，它就只剩轮轴撞击。' },
    magnet_crane: { id:'magnet_crane', name:'吸铁吊机', hp:112, attack:26, defense:17, speed:5, gold:65, experience:62,
        spriteId:'wild_magnet_crane', bodyKind:'mechanical', tactic:'磁铁升高后会放电。护屏或绝缘靴能减轻电击。' },
    pine_runner: { id: 'pine_runner', name: '松针猎虫', hp: 35, attack: 12, defense: 4, speed: 13, gold: 16, experience: 15, spriteId: 'r01_acid_killer_bug' },
    sand_snail: { id: 'sand_snail', name: '沙响甲螺', hp: 48, attack: 13, defense: 9, speed: 4, gold: 23, experience: 20, spriteId: 'r01_boiler_snail' },
    reed_crawler: { id: 'reed_crawler', name: '卷芦钳虫', hp: 42, attack: 14, defense: 4, speed: 9, gold: 21, experience: 21, spriteId: 'r01_scrap_ant' },
    silt_pump: { id: 'silt_pump', name: '淤泥排水机', hp: 64, attack: 18, defense: 8, speed: 4, gold: 39, experience: 40, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    rail_scout: { id: 'rail_scout', name: '轨道巡查机', hp: 52, attack: 16, defense: 7, speed: 10, gold: 30, experience: 31, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    rail_guard: { id: 'rail_guard', name: '轨道拦截机', hp: 76, attack: 18, defense: 10, speed: 5, gold: 40, experience: 40, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
    ant: { id: 'ant', name: '拾铁巨蚁', hp: 22, attack: 10, defense: 2, speed: 8, gold: 12, experience: 10, spriteId: 'r01_scrap_ant' },
    bug: { id: 'bug', name: '酸囊杀人虫', hp: 27, attack: 12, defense: 3, speed: 12, gold: 16, experience: 14, spriteId: 'r01_acid_killer_bug' },
    snail: { id: 'snail', name: '锅壳蜗牛', hp: 34, attack: 10, defense: 8, speed: 3, gold: 20, experience: 18, spriteId: 'r01_boiler_snail' },
    cannon: { id: 'cannon', name: '断管生物炮', hp: 42, attack: 16, defense: 4, speed: 5, gold: 24, experience: 22, spriteId: 'r01_pipe_cannon' },
    h07: { id: 'h07', name: '失控试验体 H-07', hp: 86, attack: 17, defense: 7, speed: 9, gold: 80, experience: 65, spriteId: 'r01_h07', bodyKind: 'mechanical' },
    ironback: { id: 'ironback', name: '铁背蜗', hp: 142, attack: 23, defense: 13, speed: 5, gold: 65, experience: 88, spriteId: 'r01_boiler_snail' },
    jaw: { id: 'jaw', name: '铆牙', hp: 105, attack: 18, defense: 8, speed: 6, gold: 150, experience: 100, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
};
export const encounterTables: Record<string, Array<{ weight: number; enemies: string[] }>> = {
    [portContract.tableId]: [{weight:1,enemies:['tug']}],
    [wardContract.tableId]: [{weight:1,enemies:['stretcher']}],
    [drillContract.tableId]: [{weight:1,enemies:['drill']}],
    [anchorContract.tableId]: [{weight:1,enemies:['anchor']}],
    [rivetsContract.tableId]: [{weight:1,enemies:['rivets','rivets','rivets']}],
    [broodContract.tableId]: [{weight:1,enemies:['brood']}],
    [scytheContract.tableId]: [{weight:1,enemies:['scythe']}],
    [echoContract.tableId]: [{weight:1,enemies:['echo','echo_decoy','echo_decoy']}],
    [furnaceContract.tableId]: [{weight:1,enemies:['furnace']}],
    [pupaContract.tableId]: [{weight:1,enemies:['pupa']}],
    [cutterContract.tableId]: [{weight:1,enemies:['cutter']}],
    [trainContract.tableId]: [{weight:1,enemies:['train','train_switcher','train_switcher']}],
    [HUB_DISPATCHER_TABLE]: [{weight:1,enemies:['dispatcher']}],
    'encounter.bounty.road_spike': [{ weight: 1, enemies: ['road_spike', 'ant'] }],
    'encounter.bounty.signal_runner': [{ weight: 1, enemies: ['signal_runner'] }],
    'encounter.bounty.press_claw': [{ weight: 1, enemies: ['press_claw'] }],
    'encounter.bounty.ash_moth': [{ weight: 1, enemies: ['ash_moth'] }],
    'encounter.bounty.branch_ant': [{ weight: 1, enemies: ['branch_ant', 'ant'] }],
    'encounter.bounty.dry_pump': [{ weight: 1, enemies: ['dry_pump', 'cannon'] }],
    'encounter.bounty.reed_snail': [{ weight: 1, enemies: ['reed_snail'] }],
    'encounter.bounty.rail_validator': [{ weight: 1, enemies: ['rail_validator'] }],
    'encounter.bounty.cellar_bug': [{ weight: 1, enemies: ['cellar_bug', 'bug'] }],
    'encounter.bounty.tar_shell': [{ weight:1, enemies:['tar_shell'] }],
    'encounter.bounty.hose_reel': [{ weight:1, enemies:['hose_reel','ant'] }],
    'encounter.bounty.bell_midge': [{ weight:1, enemies:['bell_midge'] }],
    'encounter.bounty.silt_jaw': [{ weight:1, enemies:['silt_jaw'] }],
    'encounter.bounty.toll_gun': [{ weight:1, enemies:['toll_gun'] }],
    'encounter.bounty.span_walker': [{ weight:1, enemies:['span_walker','ant','ant'] }],
    'encounter.r03.keeper': [{ weight: 1, enemies: ['keeper'] }],
    'encounter.r01.pine': [
        {weight:3,enemies:['pine_runner']}, {weight:3,enemies:['barrel_jay']},
        {weight:2,enemies:['pine_runner','bell_bloom']}, {weight:2,enemies:['barrel_jay','barrel_jay']},
    ],
    'encounter.r01.dune': [
        {weight:3,enemies:['sand_snail']}, {weight:3,enemies:['auger_grub']},
        {weight:2,enemies:['auger_grub','sand_snail']}, {weight:2,enemies:['auger_grub','auger_grub']},
    ],
    'encounter.r01.scrub': [
        {weight:3,enemies:['ant','bug']}, {weight:3,enemies:['bell_bloom']},
        {weight:2,enemies:['bell_bloom','ant']}, {weight:2,enemies:['bug']},
    ],
    'encounter.r01.bank': [
        {weight:3,enemies:['reed_crawler']}, {weight:3,enemies:['valve_turtle']},
        {weight:2,enemies:['bell_bloom','reed_crawler']}, {weight:2,enemies:['reed_crawler','reed_crawler']},
    ],
    'encounter.r01.east': [
        {weight:3,enemies:['cannon']}, {weight:3,enemies:['oil_walker']},
        {weight:2,enemies:['barrel_jay']}, {weight:2,enemies:['oil_walker','ant']},
    ],
    'encounter.r02.east': [
        {weight:3,enemies:['reed_crawler']}, {weight:3,enemies:['silt_pump']},
        {weight:2,enemies:['valve_turtle']}, {weight:2,enemies:['silt_pump','reed_crawler']},
    ],
    'encounter.r02.reeds': [
        {weight:3,enemies:['reed_crawler','reed_crawler']}, {weight:3,enemies:['bell_bloom']},
        {weight:2,enemies:['reed_crawler','bell_bloom']}, {weight:2,enemies:['sand_snail']},
    ],
    'encounter.r03.track': [
        {weight:3,enemies:['rail_scout']}, {weight:3,enemies:['barrel_jay','barrel_jay']},
        {weight:2,enemies:['rail_scout','barrel_jay']}, {weight:2,enemies:['rail_guard']},
    ],
    'encounter.r03.service': [
        {weight:3,enemies:['sand_snail']}, {weight:3,enemies:['rail_guard']},
        {weight:2,enemies:['auger_grub']}, {weight:2,enemies:['rail_guard','auger_grub']},
    ],
    'encounter.r04.west': [
        {weight:4,enemies:['oil_walker']}, {weight:2,enemies:['oil_walker','oil_walker']},
        {weight:2,enemies:['bell_bloom','oil_walker']}, {weight:2,enemies:['cannon','oil_walker']},
    ],
    'encounter.r04.east': [
        {weight:3,enemies:['rail_guard']}, {weight:3,enemies:['one_mortar']},
        {weight:2,enemies:['oil_walker','rail_guard']}, {weight:2,enemies:['one_mortar','oil_walker']},
    ],
    'encounter.r05.north': [
        {weight:3,enemies:['silt_pump']}, {weight:3,enemies:['reed_frog']},
        {weight:2,enemies:['reed_frog','silt_pump']}, {weight:2,enemies:['valve_turtle','reed_crawler']},
    ],
    'encounter.r05.south': [
        {weight:3,enemies:['reed_frog']}, {weight:3,enemies:['valve_turtle']},
        {weight:2,enemies:['bell_bloom','reed_frog']}, {weight:2,enemies:['reed_frog','reed_frog']},
    ],
    'encounter.r06.west': [
        {weight:3,enemies:['magnet_crane']}, {weight:3,enemies:['one_mortar']},
        {weight:2,enemies:['oil_walker','magnet_crane']}, {weight:2,enemies:['rail_guard','one_mortar']},
    ],
    'encounter.r06.east': [
        {weight:3,enemies:['barrel_jay','rail_scout']}, {weight:3,enemies:['magnet_crane']},
        {weight:2,enemies:['one_mortar','barrel_jay']}, {weight:2,enemies:['magnet_crane','rail_scout']},
    ],
    'encounter.r09.shore': [
        {weight:3,enemies:['valve_turtle','reed_frog']}, {weight:3,enemies:['reed_frog','reed_frog']},
        {weight:2,enemies:['reed_frog','reed_crawler','valve_turtle']}, {weight:2,enemies:['silt_pump','valve_turtle']},
    ],
    'encounter.r12.firebreak': [
        {weight:3,enemies:['bell_bloom','bell_bloom','oil_walker']}, {weight:3,enemies:['oil_walker','oil_walker']},
        {weight:2,enemies:['barrel_jay','barrel_jay','bell_bloom']}, {weight:2,enemies:['barrel_jay','oil_walker']},
    ],
    'encounter.r13.siding': [
        {weight:3,enemies:['magnet_crane','rail_guard']}, {weight:3,enemies:['one_mortar','magnet_crane']},
        {weight:2,enemies:['rail_scout','one_mortar','rail_scout']}, {weight:2,enemies:['magnet_crane','magnet_crane']},
    ],
    'encounter.r02.pump_guard': [{ weight: 1, enemies: ['silt_pump', 'reed_crawler'] }],
    'encounter.r03.trial_patrol': [{ weight: 1, enemies: ['rail_scout', 'rail_guard'] }],
    'encounter.r01.wilderness': [{ weight: 5, enemies: ['ant'] }, { weight: 3, enemies: ['ant', 'bug'] }, { weight: 2, enemies: ['snail'] }],
    'encounter.r01.scrap': [{ weight: 3, enemies: ['cannon'] }, { weight: 2, enemies: ['ant', 'snail'] }],
    'encounter.r01.forest': [{ weight: 3, enemies: ['bug', 'ant'] }, { weight: 2, enemies: ['bug', 'bug'] }],
    'encounter.r01.h07': [{ weight: 1, enemies: ['h07'] }],
    'encounter.r01.bounty': [{ weight: 1, enemies: ['jaw'] }],
    'encounter.r01.ironback': [{ weight: 1, enemies: ['ironback'] }],
};

export type VehicleClimateDamage = 'fire' | 'ice' | 'gas';

interface EnemyMove {
    name: string;
    effect: 'melee' | 'acid' | 'paralyze' | 'shot' | 'shell' | 'aim' | 'guard' | 'snare' | 'shock' | 'sand' | 'summon' | 'fire';
    /** Extra damage classification independent of the projectile or the enemy's pose. */
    element?: Exclude<VehicleClimateDamage,'fire'>;
    ignitesVehicle?: boolean;
    powerBonus?: number;
    warning?: string;
}

export function keeperShotName(coreOpen?: boolean): string {
    return coreOpen ? '核心炮管 · 全力压射' : '沿轨压射';
}

/** Turns are one-based. Warnings and defensive stances spend an enemy action. */
export function enemyMove(enemyId: string, round: number,
    { valveOpen = false, chainAvailable = true, prepared = true, bridgeDrained = false, stationFound = false,
        fallsLured = false, towerSilent = false, coalVented = false, coalShaded = false, gravelPowerCut = false,
        hubRelayCut = false } = {}): EnemyMove {
    const odd = round % 2 === 1;
    switch (enemyId) {
        case 'tug':
            if (round%3===1) return {name:'收紧锚链',effect:'aim',warning:'船头抬高，下回合甩出重锚。'};
            return round%3===2 ? {name:'甩锚',effect:'shell',powerBonus:10} : {name:'船舷刮撞',effect:'melee'};
        case 'stretcher':
            if (round%3===1) return {name:'举起双镰',effect:'aim',warning:'双镰交叉，下一击将猛扑。'};
            return round%3===2 ? {name:'扑剪',effect:'melee',powerBonus:7} : {name:'腕刺',effect:'melee',powerBonus:-4};
        case 'drill':
            if (!valveOpen && round % 3 === 1) return {name:'潜入回水',effect:'guard',warning:'钻头沉入回水，攻击伤害减半。下回合将破水钻撞。'};
            if (!valveOpen && prepared && round % 3 === 2) return {name:'破水钻撞',effect:'melee',powerBonus:9};
            return {name:'浅水横钻',effect:'melee',powerBonus:-4};
        case 'anchor':
            if (chainAvailable && round % 3 === 1) return {name:'绷紧锚链',effect:'aim'};
            if (chainAvailable && prepared && round % 3 === 2) return {name:'拖锚锁车',effect:'snare'};
            return {name:'撞翻盐架',effect:'melee',powerBonus:-3};
        case 'rivets':
            if (round % 3 === 1) return {name:'贴上水尺的导电轨',effect:'aim',
                warning:'下回合将放电，可以先打散钉群或选择防御。'};
            if (prepared && round % 3 === 2) return {name:bridgeDrained ? '残轨放电' : '沿水放电',effect:'shock',
                powerBonus:bridgeDrained ? 5 : 20};
            return {name:'铁钉突刺',effect:'melee',powerBonus:-8};
        case 'brood':
            if (round === 1) return {name:'摇响腹下的沙钟',effect:'aim',
                warning:stationFound ? '旧站台堵住了两侧沙道，下一回合至多来一只幼虫。'
                    : '下一回合将叫来两只幼虫。幼虫拦在前面时，先清小群。'};
            if (round === 2 && prepared) return {name:'召唤沙钟幼虫',effect:'summon'};
            return odd ? {name:'贴地扬沙',effect:'sand',powerBonus:0} : {name:'砂甲撞击',effect:'melee',powerBonus:-10};
        case 'broodling': return {name:'啃咬',effect:'melee'};
        case 'scythe':
            if (round % 3 === 1) return fallsLured
                ? {name:'在平台上举镰',effect:'aim',warning:'吊索使不上力。下回合将从平台正面劈击。'}
                : {name:'借吊索跃至桥梁外侧',effect:'guard',warning:'吊索能躲避车载炮火，命中的攻击伤害减半。下回合将从桥外荡回重劈，可防御。'};
            if (prepared && round % 3 === 2) return fallsLured
                ? {name:'台沿劈击',effect:'melee',powerBonus:12}
                : {name:'吊索摆镰',effect:'melee',powerBonus:55};
            return {name:'横镰扫击',effect:'melee',powerBonus:-8};
        case 'echo':
            if (round % 3 === 1) return {name:'连发到站号，抬起发射管',effect:'aim',
                warning:towerSilent ? '信标停了，下回合只剩近距射击。' : '下回合将沿广播天线压射，可提前防御。'};
            if (prepared && round % 3 === 2) return towerSilent
                ? {name:'近距点射',effect:'shot',powerBonus:8}
                : {name:'假信标压射',effect:'shell',powerBonus:44};
            return {name:'讯号扫射',effect:'shot',powerBonus:-6};
        case 'echo_decoy': return {name:'串频点射',effect:'shot'};
        case 'furnace':
            if (round % 3 === 1) return {name:'进气孔亮起',effect:'aim',
                warning:coalVented ? '水渠已泄压，下回合将喷出较弱的火流。' : '炉压正在上升，下回合将喷出高压烈焰，可防御并避免车体着火。'};
            if (prepared && round % 3 === 2) return coalVented
                ? {name:'泄压喷火',effect:'fire',powerBonus:25}
                : {name:'高压喷火',effect:'fire',powerBonus:78,ignitesVehicle:true};
            return {name:'履带推撞',effect:'melee',powerBonus:-13,element:'gas'};
        case 'pupa':
            if (round % 3 === 1) return coalShaded
                ? {name:'抬壳寻找光线',effect:'aim',warning:'遮光板挡住了直射光，外壳无法聚光。'}
                : {name:'闭合反射外壳',effect:'guard',warning:'外壳反射攻击，所受伤害减半。下回合开壳射出强光，可防御。'};
            if (prepared && round % 3 === 2) return coalShaded
                ? {name:'散光照射',effect:'shot',powerBonus:1}
                : {name:'聚光反射',effect:'shot',powerBonus:30};
            return {name:'蛹壳刮击',effect:'melee',powerBonus:-10};
        case 'cutter':
            if (round % 3 === 1) return gravelPowerCut
                ? {name:'抬起剩下的拦车臂',effect:'aim',warning:'检修坡已经断开一侧供电。下回合只剩单臂夹击。'}
                : {name:'扣上拦车护板',effect:'guard',warning:'护板闭合，下回合双臂重夹。可防御，或用穿甲弹、钻壳弹打断。'};
            if (prepared && round % 3 === 2) return gravelPowerCut
                ? {name:'单臂夹击',effect:'melee',powerBonus:18}
                : {name:'双臂重夹',effect:'melee',powerBonus:76};
            return {name:'履带低速推撞',effect:'melee',powerBonus:-16};
        case 'train':
            if (round % 3 === 1) return {name:'鸣笛，压紧车头缓冲器',effect:'aim',
                warning:'下回合沿轨冲撞，可防御。仍有调车机时，撞击威力会提高。'};
            if (prepared && round % 3 === 2) return {name:'沿轨冲撞',effect:'melee',powerBonus:53};
            return {name:'护轨装置扫击',effect:'shot',powerBonus:-18,element:'ice'};
        case 'dispatcher':
            if (round === 1) return {name:'扫描车道',effect:'aim',
                warning:hubRelayCut ? '继电器已断开，车道锁失灵。下回合只会发出较弱的轨道冲击。'
                    : '下一回合将沿车道送出电流，可防御。'};
            if (round === 2 && prepared) {
                if (!hubRelayCut && chainAvailable) return {name:'封锁车道',effect:'snare'};
                return {name:'轨道冲击',effect:'shock',powerBonus:hubRelayCut ? -10 : 30};
            }
            if (round === 3) return {name:'拨动空车道岔',effect:'aim',
                warning:`下回合调来${hubRelayCut ? '一辆' : '两辆'}空车，可以用组攻清理。`};
            if (round === 4 && prepared) return {name:'调来空车',effect:'summon'};
            if (round >= 5 && odd) return hubRelayCut
                ? {name:'尝试封闭回路',effect:'aim',warning:'旧继电器已断，护板合不上。下回合将放出较弱的残余电流。'}
                : {name:'落下回路护板',effect:'guard',warning:'护板使受到的伤害减半。下回合沿回路放电，注意防御。'};
            if (round >= 6 && prepared) return hubRelayCut
                ? {name:'残余放电',effect:'shock',powerBonus:5}
                : {name:'回路放电',effect:'shock',powerBonus:68};
            return {name:'轨旁点射',effect:'shot',powerBonus:-17};
        case 'dispatcher_car': return {name:'低速横撞',effect:'melee',powerBonus:-5};
        case 'train_switcher': return {name:'侧线点射',effect:'shot',powerBonus:-6};
        case 'tar_shell':
            if (round % 3 === 1) return { name:'缩进油壳', effect:'guard', warning:'壳缝正在冒泡，下回合会喷酸。' };
            return round % 3 === 2 ? { name:'废酸喷雾', effect:'acid', powerBonus:-2 } : { name:'滚壳猛撞', effect:'melee', powerBonus:3 };
        case 'hose_reel': return odd ? { name:'绞盘收管，架稳炮身', effect:'aim', warning:'软管已经绷紧，下回合将开炮。' }
            : { name:'油渣炮', effect:'shell', powerBonus:5, element:'gas' };
        case 'bell_midge':
            if (round % 3 === 1) return { name:'振翅敲响腹壳', effect:'aim', warning:'听见钟声了！下一击带有麻痹毒素。' };
            return round % 3 === 2 ? { name:'麻针急刺', effect:'paralyze', powerBonus:-3 } : { name:'酸雨', effect:'acid', powerBonus:-1 };
        case 'silt_jaw':
            if (round % 3 === 1) return { name:'探钳夹击', effect:'melee' };
            return round % 3 === 2 ? { name:'闭合闸甲', effect:'guard', warning:'大钳已张开，下回合将发动重夹。' }
                : { name:'断闸重夹', effect:'melee', powerBonus:6 };
        case 'toll_gun':
            if (round % 3 === 1) return { name:'升起栏杆，锁定目标', effect:'aim', warning:'红灯亮了！下一发是重炮。' };
            return round % 3 === 2 ? { name:'过路炮', effect:'shell', powerBonus:5 } : { name:'找零扫射', effect:'shot' };
        case 'span_walker':
            if (round % 3 === 1) return { name:'扣紧桥板护甲', effect:'guard' };
            return round % 3 === 2 ? { name:'打下支腿，炮口上抬', effect:'aim', warning:'支腿钉进桥面了！下回合将发射拆桥炮。' }
                : { name:'拆桥重炮', effect:'shell', powerBonus:9 };
        case 'keeper':
            if (round % 3 === 1) return { name: '收起风罩，稳定炮架', effect: 'aim', warning: '守门机下一回合将沿试跑道开火。' };
            if (round % 3 === 2) return { name: '沿轨压射', effect: 'shell', powerBonus: 6 };
            return { name: '落下检修护板', effect: 'guard' };
        case 'bell_bloom':
            if (round%3===1) return {name:'鼓起花腔',effect:'aim',warning:'花心开始冒泡，下回合喷出酸雾。'};
            if (round%3===2 && prepared) return {name:'锈红酸雾',effect:'acid',element:'gas',powerBonus:-3};
            return {name:'根须抽打',effect:'melee',powerBonus:-2};
        case 'auger_grub':
            if (round%3===1) return {name:'钻入流沙',effect:'guard',warning:'钻尖露出沙面，下回合将破沙突刺。'};
            if (round%3===2 && prepared) return {name:'破沙突刺',effect:'melee',powerBonus:5};
            return {name:'扬起砂砾',effect:'sand',powerBonus:-3};
        case 'barrel_jay':
            return odd ? {name:'喙管点射',effect:'shot'} : {name:'掠地啄击',effect:'melee',powerBonus:-3};
        case 'valve_turtle':
            if (round%3===1) return {name:'闭阀缩壳',effect:'guard',warning:'壳内压力上升，下回合将喷出灼热蒸汽。'};
            if (round%3===2 && prepared) return {name:'开阀喷汽',effect:'fire',powerBonus:4};
            return {name:'探头钳咬',effect:'melee',powerBonus:-2};
        case 'oil_walker':
            if (round%3===2) return {name:'扬起油嘴',effect:'aim',warning:'点火针发红，下回合喷火。'};
            if (round%3===0 && prepared) return {name:'油雾喷火',effect:'fire',powerBonus:5};
            return {name:'铁皮飞踢',effect:'melee',powerBonus:-3};
        case 'reed_frog':
            if (round%3===1) return {name:'压腿抬筒',effect:'aim',warning:'背上的弹筒对准了队伍，下回合发射火箭。'};
            if (round%3===2 && prepared) return {name:'跳射火箭',effect:'shell',powerBonus:7};
            return {name:'后蹼猛蹬',effect:'melee',powerBonus:-4};
        case 'one_mortar':
            if (round===1) return {name:'装入最后一发',effect:'aim',warning:'下回合发射唯一的重弹。可防御或用扰频弹打断。'};
            if (round===2 && prepared) return {name:'独响重弹',effect:'shell',powerBonus:14};
            return {name:'轮轴撞击',effect:'melee',powerBonus:-12};
        case 'magnet_crane':
            if (round%3===1) return {name:'升起电磁铁',effect:'aim',warning:'吊索开始冒火星，下回合磁头放电。'};
            if (round%3===2 && prepared) return {name:'磁头放电',effect:'shock',powerBonus:9};
            return {name:'吊臂横扫',effect:'melee',powerBonus:-6};
        case 'ant': return { name: '啃咬', effect: 'melee' };
        case 'bug': return round % 4 === 0 ? { name: '麻痹毒针', effect: 'paralyze', powerBonus: -2 }
            : odd ? { name: '酸液喷吐', effect: 'acid' } : { name: '啃咬', effect: 'melee' };
        case 'ironback': return odd ? { name: '壳甲闭合', effect: 'guard' } : { name: '压壳冲撞', effect: 'melee', powerBonus: 3 };
        case 'snail': return odd ? { name: '缩入锅壳，减少受到的伤害', effect: 'guard' } : { name: '探头顶撞', effect: 'melee' };
        case 'cannon': return odd ? { name: '抬起炮管瞄准，下回合开火', effect: 'aim' } : { name: '断管炮击', effect: 'shell', powerBonus: 2 };
        case 'h07': return odd ? { name: '20mm 前臂机关炮', effect: 'shot' } : { name: '近身重击', effect: 'melee', powerBonus: 1 };
        case 'jaw': return odd ? { name: '辅助臂扫击', effect: 'melee', warning: '夹爪张开，下回合将发动重夹击。' }
            : { name: '重夹击', effect: 'melee', powerBonus: 5 };
        case 'road_spike': return { name: '衔钉咬击', effect: 'melee' };
        case 'signal_runner': return odd ? { name: '固定发报桅杆，红灯闪烁', effect: 'aim' }
            : { name: '桅杆底座点射', effect: 'shot', powerBonus: 2 };
        case 'press_claw': return odd ? { name: '转动作业灯，撑起底座', effect: 'aim' }
            : { name: '压板管炮', effect: 'shell', powerBonus: 4 };
        case 'ash_moth': return odd ? { name: '挥落腐蚀翅粉', effect: 'acid', powerBonus: -1 }
            : { name: '低飞扑咬', effect: 'melee' };
        case 'branch_ant': return odd ? { name: '缩进树根，护住背部', effect: 'guard' }
            : { name: '倒枝突刺', effect: 'melee', powerBonus: 3 };
        case 'dry_pump': return odd ? { name: '转动排水喷口', effect: 'aim' }
            : { name: '碎渣压喷', effect: 'shot', powerBonus: 4 };
        case 'reed_snail': return odd ? { name: '壳片相击，收紧腹足', effect: 'guard' }
            : { name: '开壳吐酸', effect: 'acid' };
        case 'rail_validator': return round % 3 === 1 ? { name: '夹住导轨，鸣笛校准', effect: 'aim' }
            : round % 3 === 2 ? { name: '沿轨投射', effect: 'shell', powerBonus: 5, element:'ice' }
                : { name: '闭合轨检护罩', effect: 'guard' };
        case 'cellar_bug': return round % 3 === 0 ? { name: '盐壳毒针', effect: 'paralyze', powerBonus: -2 }
            : { name: '贴壁扑咬', effect: 'melee' };
        case 'pine_runner': return odd ? { name: '松针刺击', effect: 'melee' } : { name: '酸露喷吐', effect: 'acid', powerBonus: -2 };
        case 'sand_snail': return odd ? { name: '收拢砂壳', effect: 'guard' } : { name: '滚壳冲撞', effect: 'melee', powerBonus: 3 };
        case 'reed_crawler': return { name: '双钳突袭', effect: 'melee' };
        case 'silt_pump': return odd ? { name: '泵杆回缩', effect: 'aim', warning: '下回合将喷射碎石。' }
            : { name: '碎石喷射', effect: 'shot', powerBonus: 4 };
        case 'rail_scout': return { name: '巡轨点射', effect: 'shot' };
        case 'rail_guard': return odd ? { name: '竖起拦截护板', effect: 'guard' }
            : { name: '拦截重击', effect: 'melee', powerBonus: 4 };
        default: throw new Error(`Missing enemy moves for ${enemyId}`);
    }
}
