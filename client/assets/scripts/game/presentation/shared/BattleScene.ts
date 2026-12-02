import { enemies } from '../../content/definitions/BattleDefinition';
import { recovered20mm } from '../../simulation/systems/VehicleSystem';
import { recoveredGunColors } from './TankMapPose';
import { HERO, TANK } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { BattlePlayback, BATTLE_ENTRY_MS, cueImpact, cueDuration } from './BattlePlayback';

export interface BattleRect { x: number; y: number; w: number; h: number }
export interface BattleContact { x: number; y: number; w: number; nativeWidth: number; nativeHeight: number }
export interface BattleMuzzle { x: number; y: number }
interface Animation {
    frames: Record<string, { frame: BattleRect }>;
    animations: Record<string, { frames: readonly string[]; durationsMs: readonly number[]; loop: boolean }>;
    meta?: { battleContact?: BattleContact; battleMuzzle?: BattleMuzzle };
}
export interface BattleVisualData {
    backgrounds: Record<string, { name: string; frame: BattleRect }>;
    effects: { frames: Record<string, BattleRect>; animations: Record<string, Array<{ frame: string; durationMs: number }>> };
    sounds: Record<string, string>;
}
export interface BattleSceneAssets {
    hero: Animation; tank: Animation; battle?: BattleVisualData;
    monsters: { monsters: Array<{ id: string; frames: Array<{ rect: { x: number; y: number; width: number; height: number } }> }> };
}
export interface BattleSprite { texture: string; frame: BattleRect; x: number; y: number; w: number; h: number; alpha: number; }
export interface BattleShape { x: number; y: number; w: number; h: number; color: string; alpha: number; }
export interface BattleText { x: number; y: number; text: string; size: number; color: string; }
export interface BattleFrame { sprites: BattleSprite[]; under: BattleShape[]; over: BattleShape[]; texts: BattleText[]; caption: string; }
export const battleRegion = (key: string): string => /factory|h07/.test(key) ? 'factory' : /scrap/.test(key) ? 'scrapyard' : /forest/.test(key) ? 'forest' : 'wilderness';
/** Enemy formations stay in the left half; reserve the right column for the party. */
export function battleEnemySlot(count: number, index: number): { x: number; y: number } {
    const slots = count === 1 ? [{ x: 280, y: 270 }] : count === 2
        ? [{ x: 210, y: 260 }, { x: 430, y: 285 }]
        : [{ x: 200, y: 185 }, { x: 430, y: 260 }, { x: 200, y: 335 }];
    return slots[index] || slots[slots.length - 1];
}

function pose(data: Animation, clipName: string, elapsed: number): BattleRect {
    const clip = data.animations?.[clipName];
    if (!clip) return { x: 0, y: 0, w: 32, h: 32 };
    const total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? elapsed % total : Math.min(elapsed, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return data.frames[clip.frames[i]].frame;
}

/** One draw plan for Canvas and Cocos. Coordinates use a 960x400 battlefield. */
export function composeBattleScene(assets: BattleSceneAssets, snapshot: ReadonlyData<Snapshot>,
    playback: BattlePlayback, time: number, _targetId: string): BattleFrame {
    const frame: BattleFrame = { sprites: [], under: [], over: [], texts: [], caption: playback.caption };
    const battle = snapshot.battle; if (!battle) return frame;
    const driving = playback.mode === 'drive';
    const units = snapshot.ecs.entities.filter(e => e.components.battleUnit?.side === 'enemy').map(e => e.components.battleUnit!);
    const region = assets.battle?.backgrounds[battleRegion(battle.backgroundKey)];
    if (region) frame.sprites.push({ texture: 'battle-backgrounds', frame: region.frame, x: 0, y: 0, w: 960, h: 400, alpha: 1 });
    else frame.under.push({ x: 0, y: 0, w: 960, h: 400, color: '#48563d', alpha: 1 });
    const cue = playback.current, elapsed = playback.elapsed, impact = cue ? cueImpact(cue) : Infinity;
    const centers: Record<string, { x: number; y: number; w: number; h: number }> = {};
    const shape = (list: BattleShape[], x: number, y: number, w: number, h: number, color: string, alpha = 1): void => { list.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), color, alpha }); };
    const visual = (id: string, hp: number): { dx: number; alpha: number } => {
        const dying = cue?.targetId === id && cue.defeated && elapsed >= impact;
        let alpha = hp <= 0 ? dying ? Math.max(0, 1 - (elapsed - impact) / 430) : 0 : 1;
        const hit = cue?.kind === 'attack' && cue.targetId === id && !cue.miss && cue.damage > 0 && elapsed >= impact && elapsed < impact + 240;
        if (hit && !playback.reducedMotion && Math.floor((elapsed - impact) / 45) % 2) alpha *= .32;
        let dx = 0;
        if (!playback.reducedMotion) {
            if (cue?.kind === 'attack' && cue.actorId === id && (id !== HERO || cue.weapon === 'personal')) dx = (id === HERO ? -1 : 1) * Math.round(Math.sin(Math.min(1, elapsed / 550) * Math.PI) * 18);
            if (hit) dx += Math.floor((elapsed - impact) / 35) % 2 ? 3 : -3;
            if (cue?.kind === 'flee' && cue.success && id === HERO) { dx += Math.round(elapsed / 2); alpha = Math.max(0, 1 - elapsed / 550); }
        }
        return { dx, alpha };
    };
    units.forEach((unit, i) => {
        const monster = assets.monsters.monsters.find(m => m.id === enemies[unit.definitionId].spriteId);
        if (!monster) return;
        const attacking = cue?.kind === 'attack' && cue.actorId === unit.unitId && elapsed < 500;
        const stance = cue?.actorId === unit.unitId && (cue.kind === 'aim' || cue.kind === 'guard');
        const index = attacking ? elapsed < 220 ? 2 : 3 : stance ? 2 : Math.floor(time / 340) % 2;
        const r = monster.frames[Math.min(index, monster.frames.length - 1)].rect;
        const scale = unit.definitionId === 'h07' || unit.definitionId === 'jaw' ? 1.25 : 1;
        const w = Math.round(r.width * scale), h = Math.round(r.height * scale);
        const { x, y } = battleEnemySlot(units.length, i);
        centers[unit.unitId] = { x, y: y - h * .55, w, h };
        const hp = playback.enemyHp[unit.unitId] ?? unit.hp, v = visual(unit.unitId, hp);
        if (v.alpha <= 0) return;
        frame.sprites.push({ texture: 'monsters-atlas', frame: { x: r.x, y: r.y, w: r.width, h: r.height }, x: x - w / 2 + v.dx, y: y - h, w, h, alpha: v.alpha });
    });
    const main = cue?.kind === 'attack' && cue.actorId === HERO && (cue.weapon === 'main' || cue.weapon === 'special');
    const r = driving ? pose(assets.tank, main && elapsed < 440 ? 'battle.left.fire' : 'battle.left.idle', main ? elapsed : time)
        : pose(assets.hero, cue?.actorId === HERO && cue.kind === 'attack' ? 'escape.left.walk' : 'escape.left.idle', time);
    const entry = Math.max(0, Math.min(1, 1 - playback.intro / BATTLE_ENTRY_MS));
    const entering = playback.intro > 0 && driving;
    const pw = driving ? 192 : 80, ph = driving ? 128 : 80;
    const px = 805 + (entering && !playback.reducedMotion ? Math.round(251 * (1 - entry) ** 2) : 0);
    const py = 265 + (entering && !playback.reducedMotion ? Math.round(Math.sin(entry * Math.PI * 8) * 2 * (1 - entry)) : 0);
    centers[HERO] = { x: px, y: py - ph * .55, w: pw, h: ph };
    const pv = visual(HERO, playback.hp);
    if (entering && playback.reducedMotion) pv.alpha *= entry;
    if (driving) {
        // Contact belongs under the hull's treads, not under the transparent
        // cannon margin. Keep it thin and move it with the actual vehicle.
        const contact = assets.tank.meta?.battleContact;
        const sx = pw / (contact?.nativeWidth ?? 96), sy = ph / (contact?.nativeHeight ?? 64);
        const x = px - pw / 2 + pv.dx + (contact?.x ?? 31) * sx;
        const y = py - ph + (contact?.y ?? 60) * sy;
        const width = (contact?.w ?? 59) * sx;
        shape(frame.under, x + 4, y, width - 8, 4, '#18211b', pv.alpha * .22);
        shape(frame.under, x + 10, y + 4, width - 20, 2, '#18211b', pv.alpha * .12);
    } else shape(frame.under, px - 16 + pv.dx, py - 4, 32, 4, '#15231e', pv.alpha * .25);
    frame.sprites.push({ texture: driving ? 'tank-battle-atlas' : 'hero-atlas', frame: r, x: px - pw / 2 + pv.dx, y: py - ph, w: pw, h: ph, alpha: pv.alpha });
    const tank = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components.vehicle!;
    const installedGun = driving && tank.secondaryGun === recovered20mm;
    const secondaryFiring = installedGun && cue?.actorId === HERO && cue.weapon === 'secondary';
    // Mount on the hull below the turret. Only the light barrel recoils in a burst.
    const gunX = px - pw / 2 + pv.dx + 61 + (secondaryFiring && !playback.reducedMotion && elapsed < impact && Math.floor(elapsed / 50) % 2 ? 2 : 0);
    const gunY = py - ph + 79;
    if (installedGun) {
        shape(frame.over, gunX, gunY, 26, 5, recoveredGunColors.barrel, pv.alpha);
        shape(frame.over, gunX + 2, gunY, 23, 2, recoveredGunColors.highlight, pv.alpha);
        for (const offset of [8, 13, 18]) shape(frame.over, gunX + offset, gunY + 1, 2, 2, recoveredGunColors.vent, pv.alpha);
        shape(frame.over, gunX + 24, gunY - 2, 13, 9, recoveredGunColors.receiver, pv.alpha);
        shape(frame.over, gunX + 28, gunY - 2, 4, 9, recoveredGunColors.clamp, pv.alpha);
    }
    if (cue) {
        const a = centers[cue.actorId], b = centers[cue.targetId];
        if (cue.kind === 'attack' && a && b) {
            const blast = main && cue.miss ? { x: Math.max(144, b.x - 72), y: Math.min(340, b.y + 40) } : b;
            if (elapsed > 120 && elapsed < impact && cue.effect !== 'melee') {
                const t = (elapsed - 120) / (impact - 120);
                const muzzle = cue.actorId === HERO && driving ? assets.tank.meta?.battleMuzzle : undefined;
                const contact = assets.tank.meta?.battleContact;
                const start = secondaryFiring ? { x: gunX, y: gunY + 2 } : muzzle ? { x: px - pw / 2 + pv.dx + muzzle.x * pw / (contact?.nativeWidth ?? 96),
                    y: py - ph + muzzle.y * ph / (contact?.nativeHeight ?? 64) }
                    : { x: a.x + (cue.actorId === HERO ? -a.w * .43 : a.w * .35), y: a.y - 4 };
                const x = start.x + (blast.x - start.x) * t, y = start.y + (blast.y - start.y + (cue.miss && !main ? -60 : 0)) * t;
                const color = cue.effect === 'acid' ? '#a3d768' : '#ffe4a0';
                shape(frame.over, x - 5, y - 2, main ? 12 : 6, main ? 5 : 3, color);
                if (secondaryFiring && !playback.reducedMotion) for (const delay of [.12, .24]) {
                    if (t > delay) shape(frame.over, start.x + (blast.x - start.x) * (t - delay), start.y + (blast.y - start.y) * (t - delay), 6, 2, color);
                }
                if (!playback.reducedMotion && elapsed < 210) { shape(frame.over, start.x - 4, start.y - 9, 8, 18, '#f8c866'); shape(frame.over, start.x - 10, start.y - 3, 20, 6, '#fff1b5'); }
            }
            if (elapsed >= impact && (main || !cue.miss)) {
                const fx = assets.battle?.effects, timeline = main ? fx?.animations[!cue.miss && cue.defeated ? 'cannon-hit-27' : 'cannon-hit-01'] : undefined;
                if (timeline && fx) {
                    let t = elapsed - impact;
                    const duration = timeline.reduce((sum, f) => sum + f.durationMs, 0);
                    // Disabling flashing keeps a stable blast, rather than
                    // hiding the result of a fired shell. The longest-held
                    // source frame supplies the main burst (later tie wins).
                    const still = timeline.reduce((a, f) => f.durationMs >= a.durationMs ? f : a);
                    const samples = playback.reducedMotion && t < duration ? [still] : timeline;
                    if (playback.reducedMotion) t = t < duration ? 0 : duration;
                    for (const f of samples) {
                        if (t < f.durationMs) {
                            const fr = fx.frames[f.frame];
                            // The verified 96px canvas has generous transparent
                            // margins. Integer 3x sampling makes the explosion
                            // readable without changing its anchor or timing.
                            const w = fr.w * 3, h = fr.h * 3;
                            frame.sprites.push({ texture: 'battle-effects', frame: fr, x: blast.x - w / 2, y: blast.y - h / 2, w, h, alpha: 1 });
                            break;
                        }
                        t -= f.durationMs;
                    }
                } else if (!main && elapsed < impact + 180 && !playback.reducedMotion) {
                    const spread = 4 + Math.floor((elapsed - impact) / 15);
                    for (const side of [-1, 1]) { shape(frame.over, b.x + side * spread - 3, b.y - 2, 6, 3, '#f5d794'); shape(frame.over, b.x - 2, b.y + side * spread - 3, 3, 6, '#f5d794'); }
                }
            }
        }
        if (elapsed >= impact && elapsed < cueDuration(cue)) {
            const b = centers[cue.targetId] || centers[HERO];
            if ((cue.kind === 'heal' || cue.kind === 'repair') && !playback.reducedMotion) {
                for (let i = 0; i < 6; i++) { const x = b.x + (i - 3) * 14, y = b.y + 30 - (elapsed - impact + i * 35) % 100; shape(frame.over, x, y, 3, 8, '#c6edab'); shape(frame.over, x - 2, y + 3, 7, 2, '#c6edab'); }
            }
        }
    }
    // Fade the scene in at the beginning; most of the slower entry remains visible.
    const fade = 300, fadeEnd = BATTLE_ENTRY_MS - fade;
    if (playback.intro > fadeEnd) shape(frame.over, 0, 0, 960, 400, '#101e19', Math.min(1, (playback.intro - fadeEnd) / fade));
    // Rewards use the information window as well; no third settlement window.
    return frame;
}
