/** First playable tuning, separate from presentation and original-game statistics. */
export const firstTankDefense = 14;
export const firstWeaponPower = { main: 60, secondary: 16, special: 40, personal: 16 };
export const earlySmallEnemies = ['ant', 'bug', 'snail', 'cannon'];
export interface EnemyDefinition {
    id: string; name: string; hp: number; attack: number; defense: number; speed: number;
    gold: number; experience: number; spriteId: string;
}
export const enemies: Record<string, EnemyDefinition> = {
    ant: { id: 'ant', name: '拾铁巨蚁', hp: 22, attack: 10, defense: 2, speed: 8, gold: 12, experience: 10, spriteId: 'r01_scrap_ant' },
    bug: { id: 'bug', name: '酸囊杀人虫', hp: 27, attack: 12, defense: 3, speed: 12, gold: 16, experience: 14, spriteId: 'r01_acid_killer_bug' },
    snail: { id: 'snail', name: '锅壳蜗牛', hp: 34, attack: 10, defense: 8, speed: 3, gold: 20, experience: 18, spriteId: 'r01_boiler_snail' },
    cannon: { id: 'cannon', name: '断管生物炮', hp: 38, attack: 16, defense: 4, speed: 5, gold: 24, experience: 22, spriteId: 'r01_pipe_cannon' },
    h07: { id: 'h07', name: '失控试验体 H-07', hp: 76, attack: 17, defense: 7, speed: 9, gold: 80, experience: 65, spriteId: 'r01_h07' },
    jaw: { id: 'jaw', name: '铆牙', hp: 105, attack: 18, defense: 8, speed: 6, gold: 150, experience: 100, spriteId: 'r01_rivet_jaw' },
};
export const encounterTables: Record<string, Array<{ weight: number; enemies: string[] }>> = {
    'encounter.r01.wilderness': [{ weight: 5, enemies: ['ant'] }, { weight: 3, enemies: ['ant', 'bug'] }, { weight: 2, enemies: ['snail'] }],
    'encounter.r01.scrap': [{ weight: 3, enemies: ['cannon'] }, { weight: 2, enemies: ['ant', 'snail'] }],
    'encounter.r01.forest': [{ weight: 3, enemies: ['bug', 'ant'] }, { weight: 2, enemies: ['bug', 'bug'] }],
    'encounter.r01.h07': [{ weight: 1, enemies: ['h07'] }],
    'encounter.r01.bounty': [{ weight: 1, enemies: ['jaw'] }],
};
