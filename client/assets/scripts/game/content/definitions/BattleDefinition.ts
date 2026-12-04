import { chapterNpcsData } from '../registries/chapter-npcs.generated';

/** First playable tuning, separate from presentation and original-game statistics. */
export const earlySmallEnemies = ['ant', 'bug', 'snail', 'cannon'];
export const H07_EVENT = 'event.r01.h07';
export const WINDLOCK_PATROL = 'enemy.r03.patrol';
export const WINDLOCK_KEEPER = 'enemy.r03.keeper';
export const RIVETJAW_OBJECT = chapterNpcsData.bounty.objectId;
export const RIVETJAW_BOUNTY = chapterNpcsData.bounty.id;
export const RIVETJAW_PAYOUT = chapterNpcsData.bounty.payout;
export type EnemyBodyKind = 'organic' | 'mechanical';
export interface EnemyDefinition {
    id: string; name: string; hp: number; attack: number; defense: number; speed: number;
    gold: number; experience: number; spriteId: string; bodyKind?: EnemyBodyKind;
}
export const enemies: Record<string, EnemyDefinition> = {
    road_spike: { id: 'road_spike', name: '路钉群主', hp: 59, attack: 13, defense: 5, speed: 8, gold: 24, experience: 30, spriteId: 'r01_scrap_ant' },
    signal_runner: { id: 'signal_runner', name: '三足信号车', hp: 70, attack: 16, defense: 5, speed: 9, gold: 30, experience: 38, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    press_claw: { id: 'press_claw', name: '回收场压板机', hp: 110, attack: 19, defense: 12, speed: 4, gold: 42, experience: 58, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
    ash_moth: { id: 'ash_moth', name: '灰翅蚀蛾', hp: 82, attack: 17, defense: 6, speed: 11, gold: 37, experience: 51, spriteId: 'r01_acid_killer_bug' },
    branch_ant: { id: 'branch_ant', name: '倒枝猎蚁', hp: 102, attack: 19, defense: 9, speed: 8, gold: 45, experience: 64, spriteId: 'r01_scrap_ant' },
    dry_pump: { id: 'dry_pump', name: '拒水旧泵', hp: 112, attack: 20, defense: 10, speed: 5, gold: 47, experience: 69, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    reed_snail: { id: 'reed_snail', name: '芦潮响螺', hp: 113, attack: 17, defense: 10, speed: 4, gold: 49, experience: 73, spriteId: 'r01_boiler_snail' },
    rail_validator: { id: 'rail_validator', name: '裂轨校验车', hp: 132, attack: 21, defense: 12, speed: 7, gold: 56, experience: 82, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
    cellar_bug: { id: 'cellar_bug', name: '盐背穴虫', hp: 116, attack: 18, defense: 9, speed: 10, gold: 54, experience: 79, spriteId: 'r01_acid_killer_bug' },
    keeper: { id: 'keeper', name: '风阀守门机', hp: 148, attack: 21, defense: 12, speed: 4, gold: 175, experience: 120, spriteId: 'r01_pipe_cannon', bodyKind: 'mechanical' },
    ant: { id: 'ant', name: '拾铁巨蚁', hp: 22, attack: 10, defense: 2, speed: 8, gold: 12, experience: 10, spriteId: 'r01_scrap_ant' },
    bug: { id: 'bug', name: '酸囊杀人虫', hp: 27, attack: 12, defense: 3, speed: 12, gold: 16, experience: 14, spriteId: 'r01_acid_killer_bug' },
    snail: { id: 'snail', name: '锅壳蜗牛', hp: 34, attack: 10, defense: 8, speed: 3, gold: 20, experience: 18, spriteId: 'r01_boiler_snail' },
    cannon: { id: 'cannon', name: '断管生物炮', hp: 38, attack: 16, defense: 4, speed: 5, gold: 24, experience: 22, spriteId: 'r01_pipe_cannon' },
    h07: { id: 'h07', name: '失控试验体 H-07', hp: 76, attack: 17, defense: 7, speed: 9, gold: 80, experience: 65, spriteId: 'r01_h07', bodyKind: 'mechanical' },
    ironback: { id: 'ironback', name: '铁背蜗', hp: 98, attack: 22, defense: 13, speed: 5, gold: 65, experience: 88, spriteId: 'r01_boiler_snail' },
    jaw: { id: 'jaw', name: '铆牙', hp: 105, attack: 18, defense: 8, speed: 6, gold: 150, experience: 100, spriteId: 'r01_rivet_jaw', bodyKind: 'mechanical' },
};
export const encounterTables: Record<string, Array<{ weight: number; enemies: string[] }>> = {
    'encounter.bounty.road_spike': [{ weight: 1, enemies: ['road_spike', 'ant'] }],
    'encounter.bounty.signal_runner': [{ weight: 1, enemies: ['signal_runner'] }],
    'encounter.bounty.press_claw': [{ weight: 1, enemies: ['press_claw'] }],
    'encounter.bounty.ash_moth': [{ weight: 1, enemies: ['ash_moth'] }],
    'encounter.bounty.branch_ant': [{ weight: 1, enemies: ['branch_ant', 'ant'] }],
    'encounter.bounty.dry_pump': [{ weight: 1, enemies: ['dry_pump', 'cannon'] }],
    'encounter.bounty.reed_snail': [{ weight: 1, enemies: ['reed_snail'] }],
    'encounter.bounty.rail_validator': [{ weight: 1, enemies: ['rail_validator'] }],
    'encounter.bounty.cellar_bug': [{ weight: 1, enemies: ['cellar_bug', 'bug'] }],
    'encounter.r03.keeper': [{ weight: 1, enemies: ['keeper'] }],
    'encounter.r01.wilderness': [{ weight: 5, enemies: ['ant'] }, { weight: 3, enemies: ['ant', 'bug'] }, { weight: 2, enemies: ['snail'] }],
    'encounter.r01.scrap': [{ weight: 3, enemies: ['cannon'] }, { weight: 2, enemies: ['ant', 'snail'] }],
    'encounter.r01.forest': [{ weight: 3, enemies: ['bug', 'ant'] }, { weight: 2, enemies: ['bug', 'bug'] }],
    'encounter.r01.h07': [{ weight: 1, enemies: ['h07'] }],
    'encounter.r01.bounty': [{ weight: 1, enemies: ['jaw'] }],
    'encounter.r01.ironback': [{ weight: 1, enemies: ['ironback'] }],
};

interface EnemyMove {
    name: string;
    effect: 'melee' | 'acid' | 'paralyze' | 'shot' | 'shell' | 'aim' | 'guard';
    powerBonus?: number;
    warning?: string;
}

/** Turns are one-based. Warnings and defensive stances spend an enemy action. */
export function enemyMove(enemyId: string, round: number): EnemyMove {
    const odd = round % 2 === 1;
    switch (enemyId) {
        case 'keeper':
            if (round % 3 === 1) return { name: '收起风罩，稳定炮架', effect: 'aim', warning: '守门机下一回合将沿试跑道开火。' };
            if (round % 3 === 2) return { name: '沿轨压射', effect: 'shell', powerBonus: 6 };
            return { name: '落下检修护板', effect: 'guard' };
        case 'ant': return { name: '啃咬', effect: 'melee' };
        case 'bug': return round % 4 === 0 ? { name: '麻痹毒针', effect: 'paralyze', powerBonus: -2 }
            : odd ? { name: '酸液喷吐', effect: 'acid' } : { name: '啃咬', effect: 'melee' };
        case 'ironback': return odd ? { name: '壳甲闭合', effect: 'guard' } : { name: '压壳冲撞', effect: 'melee', powerBonus: 3 };
        case 'snail': return odd ? { name: '缩入锅壳，减少受到的伤害', effect: 'guard' } : { name: '探头顶撞', effect: 'melee' };
        case 'cannon': return odd ? { name: '抬起炮管瞄准，下回合开火', effect: 'aim' } : { name: '断管炮击', effect: 'shell', powerBonus: 2 };
        case 'h07': return odd ? { name: '前臂机关炮', effect: 'shot' } : { name: '近身重击', effect: 'melee', powerBonus: 1 };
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
            : round % 3 === 2 ? { name: '沿轨投射', effect: 'shell', powerBonus: 5 }
                : { name: '闭合轨检护罩', effect: 'guard' };
        case 'cellar_bug': return round % 3 === 0 ? { name: '盐壳毒针', effect: 'paralyze', powerBonus: -2 }
            : { name: '贴壁扑咬', effect: 'melee' };
        default: throw new Error(`Missing enemy moves for ${enemyId}`);
    }
}
