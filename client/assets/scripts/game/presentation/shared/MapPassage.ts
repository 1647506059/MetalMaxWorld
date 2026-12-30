import type { GameSceneState } from '../../application/GameApplication';

/** Project one side of a doorway using the same motion and fade in both hosts. */
export function mapPassage(passage: GameSceneState['passage'], mapId: string, now = Date.now(),
    departureFrom?: Readonly<{x:number;y:number}>) {
    if (!passage || mapId !== passage.mapId) return null;
    const t = passage.durationMs ? Math.max(0, Math.min(1, (now-passage.startedAt)/passage.durationMs)) : 1;
    const { to, facing, mode, phase } = passage;
    const departureOrigin = phase === 'departure' ? departureFrom : undefined;
    const from = departureOrigin ?? passage.from;
    const interpolate = (start: typeof from, end: typeof to, fraction: number) => ({
        x: start.x + (end.x-start.x)*fraction,
        y: start.y + (end.y-start.y)*fraction,
    });
    let position = interpolate(from, to, t);
    if (departureOrigin && from.x !== to.x && from.y !== to.y) {
        // A recently queued turn still goes through the last corner before crossing the threshold.
        const horizontal = facing === 'east' || facing === 'west';
        const corner = horizontal ? {x:from.x,y:to.y} : {x:to.x,y:from.y};
        const approach = Math.abs(corner.x-from.x) + Math.abs(corner.y-from.y);
        const departure = Math.abs(to.x-corner.x) + Math.abs(to.y-corner.y);
        const distance = t * (approach + departure);
        position = distance <= approach ? interpolate(from, corner, distance / approach)
            : interpolate(corner, to, (distance - approach) / departure);
    }
    const opacity = phase === 'departure' ? Math.max(0, (t-.3)/.7)
        : phase === 'arrival' ? Math.max(0, 1-t/.65) : 1;
    return { position, facing, mode, opacity, moving: phase !== 'loading' && t < 1 };
}
