import type { TrackRect, TankHeading, TrackMotion } from './TankTrackMotion';
import { MAP_UNIT_SIZE, MAP_MOVEMENT_FRAME_RATE } from './MapScale';
export { tankMapGun } from './TankSecondaryGun';
/** One 32px world tile, sampled from the active tank atlas. */
export const TANK_MAP_SIZE = MAP_UNIT_SIZE;
export const TANK_MAP_SCALE = TANK_MAP_SIZE / 64;
interface TankAnimation {
    meta?: { mapAnimationMode?: string; trackMotion?: TrackMotion };
    frames: Record<string, { frame: TrackRect }>;
    animations: Record<string, { frames: readonly string[]; durationsMs: readonly number[]; loop: boolean }>;
}

/** Driving time advances only after successful vehicle movement. A parked
 * source sprite keeps its last tread phase while its suspension settles.
 * yOffset uses gameplay display pixels and canvas coordinates (negative is up).
 */
export function tankMapPose(data: TankAnimation, heading: TankHeading, drivingTime: number,
    moving: boolean): { frame: TrackRect; yOffset: number } {
    const sourceFrames = data.meta?.mapAnimationMode === 'source-frames';
    const clip = data.animations[`${heading}.${sourceFrames || moving && !data.meta?.trackMotion ? 'drive' : 'idle'}`];
    const total = clip.durationsMs.reduce((sum, ms) => sum + ms, 0);
    let t = Math.max(0, drivingTime) * MAP_MOVEMENT_FRAME_RATE % total, index = 0;
    while (index < clip.frames.length - 1 && t >= clip.durationsMs[index]) t -= clip.durationsMs[index++];
    return { frame: data.frames[clip.frames[index]].frame,
        yOffset: sourceFrames && moving && index % 2 ? -2 : 0 };
}
