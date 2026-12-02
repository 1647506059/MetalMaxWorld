import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { BattlePlayback } from './BattlePlayback';

/** Completed presentation cues only; a newly opened battle has no action records. */
export function battleLog(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback, _targetId = ''): string {
    const battle = snapshot.battle; if (!battle) return '';
    const result = !playback.busy && battle.phase === 'result' ? battle.log[battle.log.length - 1] : '';
    return [result, ...playback.records.slice(result ? -2 : -3)].filter(Boolean).join('\n');
}
