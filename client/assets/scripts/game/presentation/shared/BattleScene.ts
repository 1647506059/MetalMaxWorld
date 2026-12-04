import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { enemies } from '../../content/definitions/BattleDefinition';
import { HERO } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { recovered20mm } from '../../simulation/systems/VehicleSystem';
import { BattlePlayback, BATTLE_ENTRY_MS, cueImpact, cueDuration } from './BattlePlayback';
import type { BattleCue } from './BattlePlayback';

export interface BattleRect { x: number; y: number; w: number; h: number }
export interface BattleContact { x: number; y: number; w: number; nativeWidth: number; nativeHeight: number }
export interface BattleMuzzle { x: number; y: number }
interface BattleTankPart extends BattleRect { frame: BattleRect; muzzle?: BattleMuzzle }
interface BattleTankAssembly {
    viewport: BattleRect;
    chassis: BattleTankPart;
    drawOrder: readonly ('special' | 'main' | 'secondary')[];
    parts: Readonly<Record<string, BattleTankPart>>;
    impact: BattleMuzzle;
}
export interface BattleTankArt {
    battleContact?: BattleContact;
    battleMuzzle?: BattleMuzzle;
    sourcePoses?: Record<string, {translation?: readonly [number, number]}>;
    battleSecondary?: {frames: Record<string, BattleRect>; muzzle: BattleMuzzle};
    battleAssembly?: BattleTankAssembly;
}
interface Animation {
    frames: Record<string, { frame: BattleRect }>;
    animations: Record<string, { frames: readonly string[]; durationsMs: readonly number[]; loop: boolean }>;
    meta?: BattleTankArt;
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
const roofBurst = [{ fire:100, land:252 }, { fire:155, land:275 }, { fire:210, land:300 }];
function shape(list: BattleShape[], x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
    list.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), color, alpha });
}
/** Enemy formations stay in the left half; reserve the right column for the party. */
export function battleEnemySlot(count: number, index: number): { x: number; y: number } {
    const slots = count === 1 ? [{ x: 280, y: 270 }] : count === 2
        ? [{ x: 210, y: 260 }, { x: 430, y: 285 }]
        : [{ x: 200, y: 185 }, { x: 430, y: 260 }, { x: 200, y: 335 }];
    return slots[index] || slots[slots.length - 1];
}

function pose(data: Animation, clipName: string, elapsed: number): { frame: BattleRect; key?: string } {
    const clip = data.animations?.[clipName];
    if (!clip) return {frame:{ x: 0, y: 0, w: 32, h: 32 }};
    const total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? elapsed % total : Math.min(elapsed, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    const key = clip.frames[i];
    return {key,frame:data.frames[key].frame};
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
    const partyIds = battle.partyIds ?? [HERO];
    const vehicleTarget = driving && cue?.kind === 'attack' && cue.targetId === HERO;
    const vehicleImpact = vehicleTarget && elapsed >= impact ? cue.vehicleImpact : undefined;
    const impactAge = elapsed - impact;
    const centers: Record<string, { x: number; y: number; w: number; h: number }> = {};
    const visual = (id: string, hp: number): { dx: number; alpha: number } => {
        const dying = cue?.targetId === id && cue.defeated && elapsed >= impact;
        let alpha = hp <= 0 ? dying ? Math.max(0, 1 - (elapsed - impact) / 430) : 0 : 1;
        const hit = (cue?.kind === 'attack' || cue?.kind === 'splash') && cue.targetId === id && !cue.miss && cue.damage > 0 &&
            !cue.vehicleImpact && elapsed >= impact && elapsed < impact + 240;
        if (hit && !playback.reducedMotion && Math.floor((elapsed - impact) / 45) % 2) alpha *= .32;
        let dx = 0;
        if (!playback.reducedMotion) {
            if (cue?.kind === 'attack' && cue.actorId === id && (!partyIds.includes(id) || cue.weapon === 'personal'))
                dx = (partyIds.includes(id) ? -1 : 1) * Math.round(Math.sin(Math.min(1, elapsed / 550) * Math.PI) * 18);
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
        if (!playback.busy && unit.sleepActions) frame.texts.push({ text:'沉睡',x,y:y-h-14,size:16,color:'#d2c9ee' });
    });
    const main = cue?.kind === 'attack' && cue.actorId === HERO && (cue.weapon === 'main' || cue.weapon === 'special');
    const assembly = driving ? assets.tank.meta?.battleAssembly : undefined;
    const viewport = assembly?.viewport;
    const partyPose = driving ? pose(assets.tank, main && elapsed < 440 ? 'battle.left.fire' : 'battle.left.idle', main ? elapsed : time)
        : pose(assets.hero, cue?.actorId === HERO && cue.kind === 'attack' ? 'escape.left.walk' : 'escape.left.idle', time);
    const entry = Math.max(0, Math.min(1, 1 - playback.intro / BATTLE_ENTRY_MS));
    const entering = playback.intro > 0 && driving;
    const pw = viewport?.w ?? (driving ? 192 : 80), ph = viewport?.h ?? (driving ? 128 : 80);
    const recoil = vehicleImpact && !playback.reducedMotion ? ([1, .65, -.28, .22, -.12][Math.floor(impactAge / 52)] || 0) : 0;
    const thrust = vehicleImpact === 'hull' ? 16 : vehicleImpact === 'armor' ? 10 : 4;
    const anchorX = viewport ? viewport.x + pw / 2 : 805;
    const anchorY = viewport ? viewport.y + ph : 265;
    const px = anchorX + Math.round(recoil * thrust) + (entering && !playback.reducedMotion ? Math.round(251 * (1 - entry) ** 2) : 0);
    const py = anchorY - Math.round(recoil * (vehicleImpact === 'hull' ? 3 : 1))
        + (entering && !playback.reducedMotion ? Math.round(Math.sin(entry * Math.PI * 8) * 2 * (1 - entry)) : 0);
    const contact = assets.tank.meta?.battleContact;
    const sx = pw / (contact?.nativeWidth ?? 96), sy = ph / (contact?.nativeHeight ?? 64);
    const pv = visual(HERO, playback.hp);
    if (entering && playback.reducedMotion) pv.alpha *= entry;
    const spriteX = px - pw / 2 + pv.dx, spriteY = py - ph;
    const poses = assets.tank.meta?.sourcePoses;
    const idleKey = assets.tank.animations?.['battle.left.idle']?.frames[0];
    const resting = idleKey ? poses?.[idleKey]?.translation : undefined;
    const placed = partyPose.key ? poses?.[partyPose.key]?.translation : undefined;
    const shifted = resting && placed && (!assembly || !playback.reducedMotion);
    const originX = spriteX + (shifted ? (placed[0]-resting[0])*sx : 0);
    const originY = spriteY + (shifted ? (placed[1]-resting[1])*sy : 0);
    // Tank sprites have transparent margins. Aim at the plate just above
    // the leading tread, keeping impact and contact tied to the actual hull.
    const plate = assembly
        ? { x: originX + assembly.impact.x * sx, y: originY + assembly.impact.y * sy }
        : { x: px - pw / 2 + ((contact?.x ?? 31) + 7) * sx, y: py - ph + 42 * sy };
    centers[HERO] = assembly && contact
        ? { x: originX + (contact.x + contact.w / 2) * sx, y: plate.y, w: assembly.chassis.w * sx, h: assembly.chassis.h * sy }
        : { x: px, y: py - ph * .55, w: pw, h: ph };
    if (driving) {
        const x = (assembly ? originX : spriteX) + (contact?.x ?? 31) * sx;
        const y = (assembly ? originY : spriteY) + (contact?.y ?? 60) * sy;
        const width = (contact?.w ?? 59) * sx;
        shape(frame.under, x + 4, y, width - 8, 4, '#18211b', pv.alpha * .22);
        shape(frame.under, x + 10, y + 4, width - 20, 2, '#18211b', pv.alpha * .12);
    } else shape(frame.under, px - 16 + pv.dx, py - 4, 32, 4, '#15231e', pv.alpha * .25);

    const tank = activeVehicle(snapshot).vehicle!;
    const equipped: Readonly<Record<string, BattleTankPart | undefined>> = {
        main: assembly?.parts[tank.mainGun],
        secondary: assembly?.parts[tank.secondaryGun ?? ''],
        special: assembly?.parts[tank.special ?? ''],
    };
    const secondary = assets.tank.meta?.battleSecondary;
    const roofFrame = driving && tank.secondaryGun === recovered20mm && partyPose.key ? secondary?.frames[partyPose.key] : undefined;
    const roofMuzzle = equipped.secondary?.muzzle ?? (roofFrame ? secondary?.muzzle : undefined);
    const roofShot = !!roofMuzzle && cue?.kind === 'attack' && cue.actorId === HERO && cue.weapon === 'secondary';
    const kick = roofShot && !playback.reducedMotion && roofBurst.some(shot => elapsed >= shot.fire && elapsed < shot.fire+24) ? sx : 0;
    if (assembly) {
        const drawPart = (part: BattleTankPart, offset = 0): void => {
            frame.sprites.push({
                texture: 'tank-battle-atlas', frame: part.frame,
                x: Math.round(originX + part.x * sx + offset), y: Math.round(originY + part.y * sy),
                w: Math.round(part.w * sx), h: Math.round(part.h * sy), alpha: pv.alpha,
            });
        };
        drawPart(assembly.chassis);
        for (const slot of assembly.drawOrder) {
            const part = equipped[slot];
            if (part) drawPart(part, slot === 'secondary' ? kick : 0);
        }
    } else {
        frame.sprites.push({ texture: driving ? 'tank-battle-atlas' : 'hero-atlas', frame: partyPose.frame, x: spriteX, y: spriteY, w: pw, h: ph, alpha: pv.alpha });
        if (roofFrame) frame.sprites.push({ texture:'tank-battle-atlas', frame:roofFrame, x:spriteX+kick, y:spriteY, w:pw, h:ph, alpha:pv.alpha });
    }
    partyIds.filter(id => id !== HERO).forEach((id, index) => {
        const actor = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
        if (!actor?.actor || !actor.partyMember || !actor.driver) return;
        const mounted = (playback.partyMode[id] ?? actor.driver.mode) === 'drive';
        const attacking = cue?.actorId === id && cue.kind === 'attack' && elapsed < 440;
        const clip = mounted ? attacking ? 'battle.left.fire' : 'battle.left.idle'
            : attacking ? 'escape.left.walk' : 'escape.left.idle';
        const sprite = pose(mounted ? assets.tank : assets.hero, clip, attacking ? elapsed : time);
        const x = 802, y = index === 0 ? 153 : 365, w = mounted ? 135 : 62, h = mounted ? 86 : 65;
        const hp = playback.partyHp[id] ?? actor.actor.hp;
        const v = visual(id, hp);
        centers[id] = { x, y: y - h * .55, w, h };
        if (v.alpha > 0) {
            shape(frame.under, x - w / 3, y - 5, 2 * w / 3, 4, '#18211b', v.alpha * .3);
            frame.sprites.push({ texture: mounted ? 'tank-battle-atlas' : 'hero-atlas', frame: sprite.frame,
                x: x - w / 2 + v.dx, y: y - h, w, h, alpha: v.alpha });
        }
        const current = id === battle.activeMemberId && !playback.busy;
        frame.texts.push({ x: x - 39, y: y + 5, text: (current ? '▸ ' : '') + actor.partyMember.name + (hp ? '' : ' 倒地'),
            size: 15, color: current ? '#F4D193' : '#D1D8C4' });
    });
    if (cue) {
        const a = centers[cue.actorId], b = centers[cue.targetId];
        if (cue.kind === 'attack' && a && b) {
            const blast = vehicleTarget ? cue.miss ? { x: plate.x + 70, y: plate.y - 92 } : plate
                : main && cue.miss ? { x: Math.max(144, b.x - 72), y: Math.min(340, b.y + 40) } : b;
            if (roofShot) {
                const muzzle = {x:originX+kick+roofMuzzle.x*sx,y:originY+roofMuzzle.y*sy};
                const target = cue.miss ? {x:Math.max(100,b.x-48),y:Math.max(60,b.y-54)} : b;
                drawRoofBurst(frame.over,muzzle,target,elapsed,impact,cue.miss,playback.reducedMotion);
            } else if (elapsed > 120 && elapsed < impact && cue.effect !== 'melee') {
                const t = (elapsed - 120) / (impact - 120);
                const muzzle = cue.actorId === HERO && driving
                    ? equipped[cue.weapon]?.muzzle ?? assets.tank.meta?.battleMuzzle : undefined;
                const start = muzzle ? { x: originX + muzzle.x * sx, y: originY + muzzle.y * sy }
                    : { x: a.x + (partyIds.includes(cue.actorId) ? -a.w * .43 : a.w * .35), y: a.y - 4 };
                const x = start.x + (blast.x - start.x) * t;
                const y = start.y + (blast.y - start.y + (cue.miss && !main && !vehicleTarget ? -60 : 0)) * t;
                const color = cue.effect === 'acid' ? '#a3d768' : '#ffe4a0';
                shape(frame.over, x - 5, y - 2, main ? 12 : 6, main ? 5 : 3, color);
                if (!playback.reducedMotion && elapsed < 210) { shape(frame.over, start.x - 4, start.y - 9, 8, 18, '#f8c866'); shape(frame.over, start.x - 10, start.y - 3, 20, 6, '#fff1b5'); }
            }
            if (!roofShot && elapsed >= impact && (main || !cue.miss)) {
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
                } else if (!main && !vehicleTarget && impactAge < 180 && !playback.reducedMotion) {
                    const spread = 4 + Math.floor((elapsed - impact) / 15);
                    for (const side of [-1, 1]) { shape(frame.over, b.x + side * spread - 3, b.y - 2, 6, 3, '#f5d794'); shape(frame.over, b.x - 2, b.y + side * spread - 3, 3, 6, '#f5d794'); }
                }
            }
        }
        if (cue.kind === 'splash' && !cue.miss && b && impactAge < 180) {
            const radius = playback.reducedMotion ? 9 : 5 + Math.floor(impactAge / 12);
            for (const side of [-1, 1]) {
                shape(frame.over, b.x + side * radius - 3, b.y - 2, 6, 3, '#f5d794');
                shape(frame.over, b.x - 2, b.y + side * radius - 3, 3, 6, '#f5d794');
            }
        }
        if (vehicleTarget && elapsed >= impact) {
            if (vehicleImpact) drawVehicleImpact(frame, cue, plate, impactAge, playback.reducedMotion);
            else if (cue.miss) frame.texts.push({ x: 825, y: 144, text: '未命中', size: 18, color: '#dfdac9' });
        }
        if (cue.targetId !== HERO && partyIds.includes(cue.targetId) && cue.vehicleImpact && b && impactAge >= 0 && impactAge < 260) {
            const label = cue.spDamage ? `−${cue.spDamage} SP` : cue.hpDamage ? `−${cue.hpDamage} HP`
                : cue.vehicleImpact === 'deflected' ? '装甲挡住' : '装甲击穿';
            frame.texts.push({ x: b.x + 20, y: b.y - 28, text: label, size: 17, color: '#F3CC7A' });
        }
        if (elapsed >= impact && elapsed < cueDuration(cue)) {
            const b = centers[cue.targetId] || centers[HERO];
            if ((cue.kind === 'heal' || cue.kind === 'repair' || cue.kind === 'cleanse') && !playback.reducedMotion) {
                for (let i = 0; i < 6; i++) { const x = b.x + (i - 3) * 14, y = b.y + 30 - (elapsed - impact + i * 35) % 100; shape(frame.over, x, y, 3, 8, '#c6edab'); shape(frame.over, x - 2, y + 3, 7, 2, '#c6edab'); }
            }
            if (cue.kind === 'corrode') {
                const y = b.y + (playback.reducedMotion ? 0 : Math.floor((elapsed - impact) / 28));
                for (let i = 0; i < 3; i++) shape(frame.over, b.x + (i - 1) * 13, y + i * 3, 4, 5, '#a3d768');
                const loss = cue.hpDamage ? ` −${cue.hpDamage} HP` : cue.spDamage ? ` −${cue.spDamage} SP` : '';
                frame.texts.push({ x: b.x + 20, y: b.y - 32, text: '酸蚀' + loss, size: 18, color: '#c6edab' });
            }
        }
    }
    // Fade the scene in at the beginning; most of the slower entry remains visible.
    const fade = 300, fadeEnd = BATTLE_ENTRY_MS - fade;
    if (playback.intro > fadeEnd) shape(frame.over, 0, 0, 960, 400, '#101e19', Math.min(1, (playback.intro - fadeEnd) / fade));
    // Rewards use the information window as well; no third settlement window.
    return frame;
}

function drawRoofBurst(shapes: BattleShape[], muzzle: BattleMuzzle, target: BattleMuzzle,
    elapsed: number, impact: number, miss: boolean, reducedMotion: boolean): void {
    const shots = reducedMotion ? roofBurst.slice(-1) : roofBurst;
    for (const {fire,land} of shots) {
        const age = elapsed-fire;
        if (age < 0 || elapsed >= land) continue;
        const t = age/(land-fire), x = muzzle.x+(target.x-muzzle.x)*t, y = muzzle.y+(target.y-muzzle.y)*t;
        shape(shapes,x,y-2,12,4,'#ad672f',.72);
        shape(shapes,x-2,y-1,9,2,'#ffe4a0',reducedMotion ? .72 : 1);
        if (reducedMotion) continue;
        if (age < 28) {
            shape(shapes,muzzle.x-10,muzzle.y-4,12,8,'#de9b48');
            shape(shapes,muzzle.x-6,muzzle.y-2,8,4,'#fff2bf');
            shape(shapes,muzzle.x-6,muzzle.y-6,4,12,'#f8c866');
        } else if (age < 84) shape(shapes,muzzle.x+2,muzzle.y-5-age/12,5,3,'#8c8061',Math.max(0,1-age/85)*.6);
    }
    const age = elapsed-impact;
    if (miss || age < 0 || age >= 165) return;
    const spread = reducedMotion ? 8 : 5+age/10, fade = reducedMotion ? .65 : 1-age/165;
    shape(shapes,target.x-spread,target.y-2,6,3,'#f5d794',fade);
    shape(shapes,target.x+spread-3,target.y+1,5,2,'#e6a955',fade);
    shape(shapes,target.x-1,target.y-spread-3,3,5,'#fff2bf',fade);
}

function drawVehicleImpact(frame: BattleFrame, cue: BattleCue, plate: { x: number; y: number }, age: number, reducedMotion: boolean): void {
    const blocked = cue.vehicleImpact === 'deflected', hull = cue.vehicleImpact === 'hull';
    const color = blocked ? '#cbe4e8' : hull ? '#ff9a64' : '#ffe499';
    const text = blocked ? '装甲挡住' : hull ? '装甲击穿' : '装甲受损';
    const losses = [cue.spDamage > 0 ? `−${cue.spDamage} SP` : '', cue.hpDamage > 0 ? `乘员 −${cue.hpDamage} HP` : ''].filter(Boolean);
    frame.texts.push({ x: 812, y: 132, text: [text, ...losses].join('  '), size: 20, color });
    const faults = [cue.mainGunBroken ? '主炮损坏' : '', cue.engineStopped ? '发动机停转' : ''].filter(Boolean);
    if (faults.length) frame.texts.push({ x: 812, y: 155, text: faults.join('  '), size: 18, color: '#ffb09a' });

    // One local contact flash, with a stable dimmer pattern in reduced motion.
    const x = plate.x, y = plate.y, size = blocked ? 10 : hull ? 24 : 18;
    const flash = reducedMotion ? .65 : age < 120 ? 1 - age / 240 : 0;
    if (flash > 0) {
        shape(frame.over, x - size / 2, y - 2, size, 4, color, flash);
        shape(frame.over, x - 2, y - size / 2, 4, size, color, flash);
        shape(frame.over, x - 3, y - 3, 6, 6, '#fff5cf', flash);
    }
    const distance = reducedMotion ? 12 : 5 + age / 15;
    const alpha = reducedMotion ? .72 : 1 - age / 650;
    for (const [dx, dy] of [[-1, -.26], [-.75, -.8], [-.22, -1], [.45, -.66], [-.78, .58]].slice(0, blocked ? 3 : 5)) {
        shape(frame.over, x + dx * distance - 1, y + dy * distance - 1, blocked ? 4 : 6, 3, color, alpha);
    }
    if (hull) {
        const rise = reducedMotion ? 8 : age / 14;
        shape(frame.over, x + 6, y - 14 - rise, 7, 6, '#70615e', alpha);
        shape(frame.over, x + 12, y - 21 - rise, 6, 5, '#ac846a', alpha * .76);
    }
}
