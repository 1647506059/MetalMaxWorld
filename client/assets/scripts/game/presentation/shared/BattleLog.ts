import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { BattlePlayback } from './BattlePlayback';

/** Completed presentation cues only; a newly opened battle has no action records. */
export function battleLog(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback, _targetId = ''): string {
    const battle = snapshot.battle; if (!battle) return '';
    const result = !playback.busy && battle.phase === 'result' ? battle.outcome === 'victory'
        ? `获得 ${battle.gold}G、${battle.experience}经验${battle.loot.length ? '，掉落应急包' : ''}。`
        : battle.outcome === 'defeat' ? '战败损失10%金币，返回安全点。弹药与道具消耗保留。' : '已脱离，无奖励；返回原位置。' : '';
    return [result, ...playback.records.slice(result ? -2 : -3)].filter(Boolean).join('\n');
}
