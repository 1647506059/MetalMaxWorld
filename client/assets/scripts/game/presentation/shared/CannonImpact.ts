import type { BattleFrame, BattleMuzzle, BattleVisualData } from './BattleScene';
import type { VehicleEquipmentRow } from '../../content/definitions/ChapterItems';

type CannonClip = 'cannon-hit-01' | 'cannon-hit-27' | 'cannon-hit-ground';

export function cannonClip(gun: Pick<VehicleEquipmentRow, 'cannonEffectId'> | undefined, special = false): CannonClip {
    if (gun?.cannonEffectId === 0x05) return 'cannon-hit-ground';
    if (special) return 'cannon-hit-27';
    if (!gun || gun.cannonEffectId === 0x01) return 'cannon-hit-01';
    // FC 0x27 and the chapter's folding gun (no original sourceId) share the large burst.
    return 'cannon-hit-27';
}

/** Preserve the trace's 96 × 96 canvas, center and durations, including the final clear frame. */
export function drawAtlasCannonImpact(frame: BattleFrame, atlas: BattleVisualData['effects'] | undefined,
    point: BattleMuzzle, age: number, clip: CannonClip, reduced: boolean, scale = clip === 'cannon-hit-ground' ? 4 : 3): void {
    const timeline = atlas?.animations[clip];
    if (!timeline?.length || age < 0) return;
    let elapsed = 0;
    const current = timeline.find(next => age + 1e-7 < (elapsed += next.durationMs));
    if (!current || current===timeline[timeline.length-1]) return;
    const sample = reduced ? timeline.reduce((a,b)=>b.durationMs >= a.durationMs ? b : a) : current;
    const rect = sample && atlas?.frames[sample.frame];
    if (!rect) return;
    const w=rect.w*scale,h=rect.h*scale;
    frame.sprites.push({texture:'battle-effects',frame:rect,x:Math.round(point.x-w/2),y:Math.round(point.y-h/2),w,h,alpha:1});
}
