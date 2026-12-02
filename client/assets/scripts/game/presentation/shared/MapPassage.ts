import type { ScenePassage } from '../../application/SceneCoordinator';

/** Project one side of a doorway using the same motion and fade in both hosts. */
export function mapPassage(passage: Readonly<ScenePassage> | null, mapId: string, now = Date.now()) {
    if (!passage || mapId !== passage.mapId) return null;
    const t = passage.durationMs ? Math.max(0, Math.min(1, (now-passage.startedAt)/passage.durationMs)) : 1;
    const { from, to, facing, mode, phase } = passage;
    const position = {
        x: from.x + (to.x-from.x)*t,
        y: from.y + (to.y-from.y)*t,
    };
    const opacity = phase === 'departure' ? Math.max(0, (t-.3)/.7)
        : phase === 'arrival' ? Math.max(0, 1-t/.65) : 1;
    return { position, facing, mode, opacity, moving: phase !== 'loading' && t < 1 };
}
