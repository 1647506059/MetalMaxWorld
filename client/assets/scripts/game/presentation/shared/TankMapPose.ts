import type { TrackRect, TankHeading, TrackMotion } from './TankTrackMotion';
import { mapMotionLift, MAP_UNIT_SIZE, MAP_MOVEMENT_FRAME_RATE } from './MapScale';
export { tankMapGun } from './TankSecondaryGun';
/** One 32px world tile, sampled from the active tank atlas. */
export const TANK_MAP_SIZE = MAP_UNIT_SIZE;
export const TANK_MAP_SCALE = TANK_MAP_SIZE / 64;
export interface TankMapAnimationMeta {
    mapAnimationMode?: string;
    mapGroundedFrames?: boolean;
    trackMotion?: TrackMotion;
}
interface TankAnimation {
    meta?: TankMapAnimationMeta;
    frames: Record<string, { frame: TrackRect }>;
    animations: Record<string, { frames: readonly string[]; durationsMs: readonly number[]; loop: boolean }>;
}

/** The suspension follows the drive phase independently of the atlas frame. */
export function tankMapPose(data: TankAnimation, heading: TankHeading, drivingTime: number,
    moving: boolean, strength = Number(moving)): { frame: TrackRect; yOffset: number } {
    const sourceFrames = data.meta?.mapAnimationMode === 'source-frames';
    const clip = data.animations[`${heading}.${sourceFrames || moving && !data.meta?.trackMotion ? 'drive' : 'idle'}`];
    const total = clip.durationsMs.reduce((sum, ms) => sum + ms, 0);
    const clipTime = Math.max(0, drivingTime) * MAP_MOVEMENT_FRAME_RATE;
    let t = clipTime % total, index = 0;
    while (index < clip.frames.length - 1 && t >= clip.durationsMs[index]) t -= clip.durationsMs[index++];
    const lift = sourceFrames && !data.meta?.mapGroundedFrames ? mapMotionLift(clipTime,total,2 * strength) : 0;
    return { frame: data.frames[clip.frames[index]].frame, yOffset: 0 - lift };
}
