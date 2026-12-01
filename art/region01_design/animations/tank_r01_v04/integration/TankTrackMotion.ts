export interface TrackRect { x: number; y: number; w: number; h: number }
export type TankHeading = 'down' | 'left' | 'right' | 'up';
export interface TrackMotion {
    nativeSize: number;
    stepMs: number;
    bands: Record<TankHeading, TrackRect[]>;
}
export interface TrackPatch { source: TrackRect; target: TrackRect }

/** Scroll only the exposed tread texture. Armor and track end caps stay still.
 * Rectangles are authored on the native canvas; sources remain in the atlas.
 * Both hosts and the offline preview use this same compositor.
 */
export function tankTrackPatches(base: TrackRect, motion: TrackMotion | undefined,
    heading: TankHeading, elapsedMs: number): TrackPatch[] {
    if (!motion) return [];
    const scale = base.w / motion.nativeSize;
    const vertical = heading === 'up' || heading === 'down';
    const sign = heading === 'up' || heading === 'left' ? -1 : 1;
    const step = Math.floor(Math.max(0, elapsedMs) / motion.stepMs);
    const patches: TrackPatch[] = [];
    for (const band of motion.bands[heading]) {
        const length = vertical ? band.h : band.w;
        const shift = ((sign * step) % length + length) % length;
        if (!shift) continue; // The unshifted belt is already in the base frame.
        for (const [sourceStart, targetStart, count] of [[length - shift, 0, shift], [0, shift, length - shift]]) {
            const source = { x: base.x + (band.x + (vertical ? 0 : sourceStart)) * scale,
                y: base.y + (band.y + (vertical ? sourceStart : 0)) * scale,
                w: (vertical ? band.w : count) * scale, h: (vertical ? count : band.h) * scale };
            const target = { x: (band.x + (vertical ? 0 : targetStart)) * scale,
                y: (band.y + (vertical ? targetStart : 0)) * scale, w: source.w, h: source.h };
            patches.push({ source, target });
        }
    }
    return patches;
}
