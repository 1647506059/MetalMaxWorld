import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { BattlePlayback } from './BattlePlayback';

/** Completed presentation cues only; a newly opened battle has no action records. */
export function battleLog(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback, _targetId = ''): string {
    const battle = snapshot.battle; if (!battle) return '';
    const result = !playback.busy && battle.phase === 'result' ? battle.log[battle.log.length - 1] : '';
    return [result, ...playback.records.slice(result ? -2 : -3)].filter(Boolean).join('\n');
}

interface LogLine { text: string; glyphs: string[]; shown: number }

/** Pace newly displayed battle lines and keep progress as older lines scroll out. */
export class BattleLogPacing {
    private text = '';
    private lines: LogLine[] = [];
    private rate = 0;
    get pending(): boolean { return this.lines.some(line => line.shown < line.glyphs.length); }
    get visible(): string {
        return this.lines.map(line => line.glyphs.slice(0, Math.floor(line.shown)).join('')).filter(Boolean).join('\n');
    }
    setSpeed(rate: number): void {
        this.rate = rate;
        if (!rate) this.reveal();
    }
    observe(text: string): void {
        if (text === this.text) return;
        this.text = text;
        const previous = this.lines.slice();
        this.lines = text ? text.split('\n').map(text => {
            const existing = previous.findIndex(line => line.text === text);
            if (existing >= 0) return previous.splice(existing, 1)[0];
            const glyphs = Array.from(text);
            return { text, glyphs, shown: this.rate ? 0 : glyphs.length };
        }) : [];
    }
    advance(seconds: number): void {
        let budget = seconds * this.rate;
        for (const line of this.lines) {
            const count = Math.min(budget, line.glyphs.length - line.shown);
            line.shown += count;
            budget -= count;
            if (budget <= 0) break;
        }
    }
    reveal(): void { for (const line of this.lines) line.shown = line.glyphs.length; }
}
