import type { TrackRect, TankHeading, TrackMotion } from './TankTrackMotion';
import { MAP_UNIT_SIZE, MAP_MOVEMENT_FRAME_RATE } from './MapScale';
import { recovered20mm } from '../../simulation/systems/VehicleSystem';
/** One 32px world tile, sampled from the active tank atlas. */
export const TANK_MAP_SIZE = MAP_UNIT_SIZE;
export const TANK_MAP_SCALE = TANK_MAP_SIZE / 64;
/** The same dark sleeve, pale receiver and brown clamp are visible on both scales. */
export const recoveredGunColors = {
    barrel: '#38413d', highlight: '#a1a492', vent: '#28322f', receiver: '#8d9185', clamp: '#806540',
} as const;
interface GunPatch extends TrackRect { color: string }
const gunPatches: Record<TankHeading, GunPatch[]> = { up: [], right: [], down: [], left: [] };
// 16x16 source-pixel canvas. The small mount sits on the turret's right shoulder.
const gunPixels = ['.vh', '.bh', '.vh', '.bv', 'vrr', 'cch', 'vrr', '.vv'];
const gunInk: Record<string, string> = { v: recoveredGunColors.vent, b: recoveredGunColors.barrel,
    h: recoveredGunColors.highlight, r: recoveredGunColors.receiver, c: recoveredGunColors.clamp };
for (const heading of Object.keys(gunPatches) as TankHeading[]) {
    gunPixels.forEach((row, iy) => Array.from(row).forEach((ink, ix) => {
        if (ink === '.') return;
        const x = 10 + ix, y = 1 + iy;
        const dx = heading === 'up' ? x : heading === 'right' ? 15 - y : heading === 'down' ? 15 - x : y;
        const dy = heading === 'up' ? y : heading === 'right' ? x : heading === 'down' ? 15 - y : 15 - x;
        gunPatches[heading].push({ x: dx * 2, y: dy * 2, w: 2, h: 2, color: gunInk[ink] });
    }));
}
const noGun: readonly GunPatch[] = [];
export function tankMapGun(secondaryGun: string | null, heading: TankHeading): readonly GunPatch[] {
    return secondaryGun === recovered20mm ? gunPatches[heading] : noGun;
}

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
