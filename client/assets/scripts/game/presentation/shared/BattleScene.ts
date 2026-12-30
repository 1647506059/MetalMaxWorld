import { vehicleArtTemplate, vehiclePaint } from '../../content/definitions/VehicleModels';
import { drawRegionalAttack } from './RegionalAttack';
import { announcedAttack } from './BattleTargets';
import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { anchorContract, dispatcherStage, enemies, portContract } from '../../content/definitions/BattleDefinition';
import { castAnchor, drawTug, harborView, lockCorners, TUG_HEIGHT, TUG_WIDTH } from './HarborBattle';
import { HERO } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { recovered20mm, type Vehicle } from '../../simulation/systems/VehicleSystem';
import { BattlePlayback, BATTLE_ENTRY_MS, CANNON_FRAME_MS, auxiliaryLaunch, cannonClipForWeapon, cueImpact, cueDuration } from './BattlePlayback';
import type { BattleCue } from './BattlePlayback';
import { personalPosition, personalShot, drawPersonalShot } from './PersonalShot';
import { vehicleShot, firingSequence, drawVehicleFlight, drawCannonFlight, drawMountedBurst, drawWeaponContact } from './VehicleShot';
import { drawAtlasCannonImpact } from './CannonImpact';

export interface BattleRect { x: number; y: number; w: number; h: number }
export interface BattleContact { x: number; y: number; w: number; nativeWidth: number; nativeHeight: number }
export interface BattleMuzzle { x: number; y: number }
interface BattleTankPart extends BattleRect { frame: BattleRect; muzzle?: BattleMuzzle }
interface BattleTankModel {
    chassis?: BattleTankPart;
    mainAdapter?: BattleTankPart;
    contact?: BattleContact;
    impact?: BattleMuzzle;
    parts: Readonly<Record<string, BattleTankPart>>;
}
interface BattleTankAssembly {
    viewport: BattleRect;
    chassis: BattleTankPart;
    drawOrder: readonly ('special' | 'main' | 'secondary')[];
    parts: Readonly<Record<string, BattleTankPart>>;
    vehicles?: Readonly<Record<string, BattleTankModel>>;
    impact: BattleMuzzle;
}
export interface BattleTankArt {
    battleContact?: BattleContact;
    battleMuzzle?: BattleMuzzle;
    sourcePoses?: Record<string, {translation?: readonly [number, number]}>;
    battleSecondary?: {frames: Record<string, BattleRect>; muzzle: BattleMuzzle};
    battleAssembly?: BattleTankAssembly;
}
type VehicleLoadout = ReadonlyData<Pick<Vehicle, 'mainGun' | 'secondaryGun' | 'special'>>;

/** Choose the exact layers once for battle and the static vehicle register. */
export function battleVehicleLayers(meta: BattleTankArt | undefined, modelId: string | undefined, tank: VehicleLoadout) {
    const assembly = meta?.battleAssembly;
    if (!assembly) return;
    const template = vehicleArtTemplate(modelId);
    const model = template ? assembly.vehicles?.[template] : undefined;
    const chassis = model?.chassis ?? assembly.chassis;
    const parts = model?.parts ?? assembly.parts;
    const equipped: Readonly<Record<string, BattleTankPart | undefined>> = {
        main: tank.mainGun ? parts[tank.mainGun] ?? parts['item.r01.long_cannon'] : undefined,
        secondary: tank.secondaryGun ? parts[tank.secondaryGun] ?? parts[recovered20mm] : undefined,
        special: tank.special ? parts[tank.special] : undefined,
    };
    const paint = vehiclePaint(modelId);
    const enamel = paint ? {paint} : {};
    const layers: Array<{part: BattleTankPart; slot?: 'main' | 'secondary' | 'special'; paint?: string}> = [{part:chassis,...enamel}];
    for (const slot of assembly.drawOrder) {
        const part = equipped[slot];
        if (!part) continue;
        if (slot==='main' && model?.mainAdapter) layers.push({part:model.mainAdapter,...enamel});
        layers.push({part,slot,...(slot==='main' && enamel)});
    }
    return {layers,equipped,chassis,viewport:assembly.viewport,impact:model?.impact ?? assembly.impact,
        contact:model?.contact ?? meta?.battleContact, hasModel:!!model};
}
interface FrameClip { frames: readonly string[]; durationsMs: readonly number[]; loop: boolean }
type MonsterPlayback = {clip: 'idle' | 'attack'; elapsed: number};
interface Animation {
    frames: Record<string, { frame: BattleRect }>;
    animations: Record<string, FrameClip>;
    meta?: BattleTankArt;
}
export interface BattleVisualData {
    backgrounds: Record<string, { name: string; frame: BattleRect }>;
    effects: {
        frames: Record<string, BattleRect>;
        animations: Record<string, Array<{ frame: string; durationMs: number }>>;
        shots?: Record<string, BattleRect>;
        contacts?: Record<string, Array<{ frame: string; durationMs: number }>>;
    };
    sounds: Record<string, string>;
}
export interface BattleSceneAssets {
    hero: Animation; tank: Animation; battle?: BattleVisualData;
    textures?: Record<string, unknown>;
    monsters: { monsters: Array<{
        id: string; texture?: string;
        clips?: Record<'idle' | 'attack', FrameClip>;
        frames: Array<{ id?: string; rect: { x: number; y: number; width: number; height: number } }>;
    }> };
}
export interface BattleSprite extends BattleRect {
    texture: string; enemyId?: string; tint?: string; paint?: string; frame: BattleRect; alpha: number;
    flipY?: boolean; targetSize?: {w: number; h: number};
}
export interface BattleShape { x: number; y: number; w: number; h: number; color: string; alpha: number; }
export interface BattleText { x: number; y: number; text: string; size: number; color: string; }
export interface BattleFrame { shakeY?: number; sprites: BattleSprite[]; scenery?: BattleSprite[]; under: BattleShape[]; over: BattleShape[]; texts: BattleText[]; caption: string; }
export const battleRegion = (key: string): string => /factory|h07/.test(key) ? 'factory' : /scrap/.test(key) ? 'scrapyard' : /forest/.test(key) ? 'forest' : 'wilderness';
// Reuse the atlas poses. Keep the palette and size tied to the species through
// every frame, including the final hit and retreat.
const huntingVariants: Record<string,{tint:string;scale:number}> = {
    // These two insects share an atlas and can appear in the same encounter.
    pine_runner:{tint:'#70ffb0',scale:1},
    ironback:{tint:'#b0d2ff',scale:1.20}, road_spike:{tint:'#ff8757',scale:1.22},
    signal_runner:{tint:'#fbc4ff',scale:1.12}, press_claw:{tint:'#ff9a78',scale:1.18},
    ash_moth:{tint:'#9bcfff',scale:1.14}, branch_ant:{tint:'#93f0a6',scale:1.16},
    dry_pump:{tint:'#68bcff',scale:1.24}, reed_snail:{tint:'#73efad',scale:1.13},
    rail_validator:{tint:'#99acff',scale:1.20}, cellar_bug:{tint:'#ffc476',scale:1.22},
    tar_shell:{tint:'#ffb66f',scale:1.22}, hose_reel:{tint:'#93ebff',scale:1.10},
    bell_midge:{tint:'#eaa2ff',scale:1.18}, silt_jaw:{tint:'#9cffbf',scale:1.15},
    toll_gun:{tint:'#ff9375',scale:1.16}, span_walker:{tint:'#ffcb87',scale:1},
    furnace:{tint:'#ffb37a',scale:1.06}, pupa:{tint:'#9ee2ff',scale:1.24},
    cutter:{tint:'#a6c9dd',scale:1.35}, train:{tint:'#92b3d2',scale:1.25}, train_switcher:{tint:'#ffad72',scale:.78},
    dispatcher:{tint:'#bcb2ea',scale:1.39}, dispatcher_car:{tint:'#d7cab5',scale:.61},
    rivets:{tint:'#9cc4ef',scale:.95}, brood:{tint:'#ffb66f',scale:1.25}, broodling:{tint:'#e2b67f',scale:.64},
};
/** The guild photograph uses the opening pose from the same atlas as the battlefield. */
export function monsterPose(assets: Pick<BattleSceneAssets,'monsters'>, definitionId: string, frame: number | MonsterPlayback = 0) {
    const species = enemies[definitionId];
    const monster = assets.monsters?.monsters.find(m=>m.id===species?.spriteId);
    if (!monster?.frames.length) return;
    let index = 0;
    if (typeof frame === 'number') index = frame;
    else if (monster.clips?.[frame.clip]) {
        const key = clipFrame(monster.clips[frame.clip],frame.elapsed);
        index = Math.max(0,monster.frames.findIndex(f=>f.id===key));
    }
    const rect = monster.frames[Math.min(index,monster.frames.length-1)].rect;
    const variant = huntingVariants[definitionId];
    return {texture:monster.texture || 'monsters-atlas',rect,tint:variant?.tint,
        scale:variant?.scale ?? (definitionId==='h07' || definitionId==='jaw' ? 1.25 : 1)};
}
const gunBurst = [{ fire:100, land:252 }, { fire:155, land:275 }, { fire:210, land:300 }];
function shape(list: BattleShape[], x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
    list.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), color, alpha });
}
/** Enemy formations stay in the left half; reserve the right column for the party. */
export function battleEnemySlot(count: number, index: number, portrait = false, leadDefinitionId?: string): { x: number; y: number } {
    if (count === 3 && (leadDefinitionId === 'train' || leadDefinitionId === 'dispatcher')) {
        // Leave room for each switcher's group arrow between it and the preceding hull.
        if (portrait) {
            const y = leadDefinitionId === 'dispatcher' ? [216,350,496][index] : 190+index*150;
            return {x:index===1 ? 374 : 304,y};
        }
        if (index===0) return {x:200,y:220};
        if (index===2) return {x:200,y:372};
    }
    if (portrait) {
        if (count===1) return {x:336,y:338};
        if (count===2) return index===0 ? {x:306,y:228} : {x:360,y:417};
        return {x:index===1 ? 374 : 304,y:149+Math.min(index,2)*165};
    }
    const slots = count === 1 ? [{ x: 280, y: 270 }] : count === 2
        ? [{ x: 210, y: 260 }, { x: 430, y: 285 }]
        : [{ x: 200, y: 185 }, { x: 430, y: 260 }, { x: 200, y: 335 }];
    return slots[index] || slots[slots.length - 1];
}

/** Each hit area covers a party member and their name. Indices follow command order. */
export function battlePartySlot(index: number, portrait = false, count = 3) {
    // In the narrow view names sit below their units. Keep the same order as the status pane.
    if (portrait) return {y:264+(index-(count-1)/2)*154, nameRight:686,left:550,right:796,height:150};
    const y = index === 0 ? 226 : index === 1 ? 120 : 332;
    // Leave space for the longest muzzle, including the brake on the 09's 165T.
    return {y, nameRight:708, left:526, right:874, height:96};
}

function clipFrame(clip: FrameClip, elapsed: number): string {
    const total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? elapsed % total : Math.min(elapsed, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return clip.frames[i];
}

function pose(data: Animation, clipName: string, elapsed: number): { frame: BattleRect; key?: string } {
    const clip = data.animations?.[clipName];
    if (!clip) return {frame:{ x: 0, y: 0, w: 32, h: 32 }};
    const key = clipFrame(clip,elapsed);
    return {key,frame:data.frames[key].frame};
}

/** One draw plan for Canvas and Cocos. Coordinates use a 960x400 battlefield. */
// The source sheet is anchored at ground level, including the narrow, off-centre tail.
function groundPlacement(b: {x:number; y:number; h:number}) {
    const foot=b.y+b.h*.55;
    // Leave headroom for the highest spark and the largest camera offset.
    const scale=Math.max(1,Math.min(4,Math.floor((foot-6)/58)));
    return {scale, point:{x:b.x,y:foot-16*scale}, entry:{x:b.x,y:foot-7*scale}};
}

export function composeBattleScene(assets: BattleSceneAssets, snapshot: ReadonlyData<Snapshot>,
    playback: BattlePlayback, time: number, _targetId: string, preview: readonly string[] = [], portrait = false,
    field?: {width:number; height:number}): BattleFrame {
    const frame: BattleFrame = { sprites: [], under: [], over: [], texts: [], caption: playback.caption };
    const battle = snapshot.battle; if (!battle) return frame;
    const units = snapshot.ecs.entities.flatMap(({components:{battleUnit:unit}}) =>
        unit?.side === 'enemy' && (!playback.busy || unit.unitId in playback.enemyHp) ? [unit] : []);
    const region = assets.battle?.backgrounds[battleRegion(battle.backgroundKey)];
    if (region) frame.sprites.push({ texture: 'battle-backgrounds', frame: region.frame, x: 0, y: 0, w: 960, h: 400, alpha: 1 });
    else frame.under.push({ x: 0, y: 0, w: 960, h: 400, color: '#48563d', alpha: 1 });
    const cue = playback.current, elapsed = playback.elapsed, impact = cue ? cueImpact(cue) : Infinity;
    const partyIds = battle.partyIds ?? [HERO];
    const impactAge = elapsed - impact;
    const harborTime = playback.reducedMotion ? 0 : time;
    const salt = battle.sourceObjectId===anchorContract.objectId;
    if ((battle.sourceObjectId===portContract.objectId || salt) && region)
        harborView(frame,field?.width ?? 960,field?.height ?? 400,harborTime,portrait,
            salt ? battleEnemySlot(1,0,portrait) : undefined);
    let winch: BattleMuzzle | undefined;
    const centers: Record<string, { x: number; y: number; w: number; h: number }> = {};
    const personal = personalShot(cue?.personalWeaponId);
    const closing = personal?.flight === 'axe' || personal?.flight === 'blade';
    const onFoot = (id:string, home:typeof centers[string], dx:number) => {
        if (personal && cue?.kind==='attack' && cue.actorId===id && centers[cue.targetId]) {
            return centers[id] = personalPosition(personal,home,centers[cue.targetId],elapsed,playback.reducedMotion);
        }
        centers[id] = home;
        return {...home,x:home.x+dx};
    };
    let forearmMuzzle: BattleMuzzle | undefined;
    let regionalMuzzle: BattleMuzzle | undefined;
    const visual = (id: string, hp: number): { dx: number; alpha: number } => {
        const dying = cue?.targetId === id && cue.defeated && elapsed >= impact;
        let alpha = hp <= 0 ? dying ? Math.max(0, 1 - (elapsed - impact) / 430) : 0 : 1;
        if (hp <= 0 && !playback.busy && battle.phase === 'command' && partyIds.includes(id) && preview.includes(id)) {
            alpha = .45;
        }
        const hit = (cue?.kind === 'attack' || cue?.kind === 'splash' || cue?.kind === 'burn') && cue.targetId === id && !cue.miss && cue.damage > 0 &&
            !cue.vehicleImpact && elapsed >= impact && elapsed < impact + 240;
        if (hit && !playback.reducedMotion && Math.floor((elapsed - impact) / 45) % 2) alpha *= .32;
        let dx = 0;
        if (!playback.reducedMotion) {
            if (cue?.kind === 'attack' && cue.actorId === id && !cue.regional && (!partyIds.includes(id) || cue.weapon === 'personal'
                || cue.weapon === 'item' && playback.partyMode[id] === 'walk' && cue.effect !== 'satellite'))
                dx = (partyIds.includes(id) ? -1 : 1) * Math.round(Math.sin(Math.min(1, elapsed / 550) * Math.PI) * 18);
            if (hit) dx += Math.floor((elapsed - impact) / 35) % 2 ? 3 : -3;
            if (cue?.kind === 'flee' && cue.success && partyIds.includes(id)) {
                dx += Math.round(elapsed / 2);
                alpha *= Math.max(0, 1 - elapsed / 550);
            }
        }
        return { dx, alpha };
    };
    units.forEach((unit, i) => {
        const attacking = cue?.kind === 'attack' && cue.actorId === unit.unitId;
        const stance = cue?.actorId === unit.unitId && (cue.kind === 'aim' || cue.kind === 'guard');
        // H-07 has an independent three-shot burst. Idle always uses the unscaled scene clock.
        const shooting = attacking && cue.forearmGun && elapsed < 500;
        const motion: number | MonsterPlayback = shooting ? (elapsed < gunBurst[0].fire || elapsed >= 370 ? 2 : 3)
            : stance ? 2 : attacking && !cue.forearmGun ? {clip:'attack',elapsed} : {clip:'idle',elapsed:time};
        const pose = monsterPose(assets,unit.definitionId,motion);
        if (!pose) return;
        const {rect:r,scale,texture,tint} = pose;
        const tug = unit.definitionId==='tug' && !!assets.textures?.keeper;
        const w = tug ? TUG_WIDTH : Math.round(r.width * scale), h = tug ? TUG_HEIGHT : Math.round(r.height * scale);
        const { x, y } = battleEnemySlot(units.length,i,portrait,units[0]?.definitionId);
        centers[unit.unitId] = { x, y: y - h * .55, w, h };
        const hp = playback.enemyHp[unit.unitId] ?? unit.hp, v = visual(unit.unitId, hp);
        if (v.alpha <= 0) return;
        if (attacking && cue.regional)
            regionalMuzzle = {x:x+v.dx+cue.regional.x*scale,y:y+cue.regional.y*scale};
        if (shooting) {
            // H-07's level gun points right at (133,40) in the 138×128 attack_01 frame.
            v.dx = !playback.reducedMotion && gunBurst.some(shot=>elapsed>=shot.fire && elapsed<shot.fire+24) ? -3 : 0;
            forearmMuzzle = {x:x-w/2+v.dx+133*w/138,y:y-h+40*h/128};
        }
        if (tug) {
            const ready = !playback.busy && battle.phase==='command' && !!announcedAttack(unit,battle.round,snapshot);
            const throwing = cue?.actorId===unit.unitId && cue.effect==='shell' && cue.kind==='attack';
            const raised = ready || stance || throwing;
            drawTug(frame,unit.unitId,x+v.dx,y,v.alpha,harborTime,!!raised,
                hp<=0 && !playback.reducedMotion ? Math.max(0,impactAge) : 0);
            if (throwing) winch = {x:x+v.dx+67,y:y-76};
        } else {
            frame.sprites.push({ texture, enemyId:unit.unitId, ...(tint ? {tint} : {}), frame: { x:r.x, y: r.y, w: r.width, h: r.height }, x: x - w / 2 + v.dx, y: y - h, w, h, alpha: v.alpha });
        }
        if (unit.definitionId==='dispatcher') {
            const stage = dispatcherStage(battle.round);
            const signal = ['#ef6363','#f3c46d','#82d7ff'][stage-1];
            const active = !playback.busy && battle.phase==='command' && !!announcedAttack(unit,battle.round,snapshot);
            const panelY = y-h*.57;
            const panelX = x+w*.06+v.dx;
            shape(frame.over,panelX-16,panelY-6,32,13,'#151a25',v.alpha*.94);
            for (const offset of [-10,-3,4]) {
                const brightness = active && !playback.reducedMotion ? .76+.24*Math.sin(time/160) : active ? .9 : .45;
                shape(frame.over,panelX+offset,panelY-3,4,7,signal,v.alpha*brightness);
            }
        }
        if (!playback.busy && battle.phase==='command' && unit.battleId===battle.id && announcedAttack(unit,battle.round,snapshot)) {
            // The same warning lights the intake on the tracked loader or the reflective shell.
            if (unit.definitionId==='furnace' && texture==='keeper') {
                const ventX=x-w/2+w*.36, ventY=y-h*.71;
                const glow=playback.reducedMotion? .62 : .52+.18*Math.sin(time/145);
                shape(frame.over,ventX-12,ventY-8,24,17,'#e53914',glow);
                for(const offset of [-4,0,4]) shape(frame.over,ventX-8,ventY+offset,16,2,'#ffdb65',.98);
            } else if (unit.definitionId==='pupa') {
                const glintX=x-w*.12, glintY=y-h*.63;
                const radius=playback.reducedMotion?7:7+Math.round(2*Math.sin(time/125));
                shape(frame.over,glintX-radius,glintY-1,radius*2,3,'#f3ffff');
                shape(frame.over,glintX-1,glintY-radius,3,radius*2,'#f3ffff');
            }
            if (unit.definitionId==='cutter' || unit.definitionId==='train') {
                const lampY = y-h*(unit.definitionId==='cutter' ? .55 : texture==='keeper' ? .91 : .63);
                const pulse = playback.reducedMotion ? .82 : .7+.2*Math.sin(time/126);
                for (const offset of unit.definitionId==='cutter' && !snapshot.flags.GRAVEL_POWER ? [.06,.29] : [texture==='keeper' ? .105 : .25]) {
                    const lampX = x+w*offset;
                    shape(frame.over,lampX-5,lampY-4,10,8,'#d9562c',pulse);
                    shape(frame.over,lampX-2,lampY-2,4,4,'#ffd775',pulse);
                }
            }
            // The aiming arrow points down. Keep the enemy's own warning off its left shoulder.
            const cx = Math.max(portrait ? 170 : 14,x-w/2-14), cy = y-Math.round(h*.65);
            for (const pad of [2,0]) {
                const ink = pad ? '#120d12' : '#ffad55';
                shape(frame.over,cx-4-pad,cy-12-pad,8+2*pad,9+2*pad,ink);
                shape(frame.over,cx-3-pad,cy-3-pad,6+2*pad,5+2*pad,ink);
                shape(frame.over,cx-3-pad,cy+6-pad,6+2*pad,6+2*pad,ink);
            }
        }
        const conditions = [unit.sleepActions ? '沉睡' : '',unit.burn ? '灼伤' : ''].filter(Boolean);
        if (!playback.busy && conditions.length)
            frame.texts.push({ text:conditions.join('　'),x,y:y-h-14,size:16,color:unit.burn ? '#f5bf7d' : '#d2c9ee' });
        if (!playback.busy && preview.includes(unit.unitId)) {
            const markerY = Math.max(portrait ? -70 : 34, y - h - (conditions.length ? 47 : 26));
            // Draw a complete stepped outline so the tip stays legible on sand and dark ruins.
            for (const outline of [true, false]) {
                const pad = outline ? 2 : 0;
                for (let row = 0; row < 5; row++) {
                    const half = 10 - row * 2 + pad;
                    shape(frame.over, x - half, markerY + 3 * row - pad, 2 * half, 3 + 2 * pad,
                        outline ? '#080c16' : '#fff0ac');
                }
            }
        }
    });
    const partySlot=(index:number)=>battlePartySlot(index,portrait,partyIds.length);
    const heroX=portrait ? 682 : 805, heroY=portrait ? partySlot(0).y+39 : 265;
    const impactX=portrait ? 501 : 636;
    const main = cue?.kind === 'attack' && partyIds.includes(cue.actorId) && (cue.weapon === 'main' || cue.weapon === 'special');
    const launch = cue?.weapon === 'main' ? 0 : (cue && auxiliaryLaunch(cue)) || 120;
    const style = vehicleShot(cue?.auxiliaryId);
    const vehicles: Record<string, { plate: BattleMuzzle; labelY?: number; muzzle?: BattleMuzzle; roof?: BattleMuzzle; barrel?: BattleMuzzle; roofOrigin?: BattleMuzzle; auxiliary?: string }> = {};
    const drawTank = (id: string, tank: ReadonlyData<Vehicle>, modelId: string | undefined, hp: number, baseY?: number): void => {
        const assembly = battleVehicleLayers(assets.tank.meta,modelId,tank);
        const chassis = assembly?.chassis;
        const viewport = assembly?.viewport;
        const firing = main && cue.actorId === id;
        const partyPose = pose(assets.tank, firing && elapsed < 440 ? 'battle.left.fire' : 'battle.left.idle', firing ? elapsed : time);
        const vehicleImpact = cue?.kind === 'attack' && cue.targetId === id && impactAge >= 0 ? cue.vehicleImpact : undefined;
        const entry = Math.max(0, Math.min(1, 1 - playback.intro / BATTLE_ENTRY_MS));
        const entering = playback.intro > 0;
        const pw = viewport?.w ?? (id === HERO ? 192 : 135), ph = viewport?.h ?? (id === HERO ? 128 : 90);
        const recoil = vehicleImpact && !playback.reducedMotion ? ([1, .65, -.28, .22, -.12][Math.floor(impactAge / 52)] || 0) : 0;
        const thrust = vehicleImpact === 'hull' ? 16 : vehicleImpact === 'armor' ? 10 : 4;
        const anchorX = portrait ? 668 : viewport ? viewport.x + pw / 2 : 805;
        const anchorY = baseY ?? (viewport ? viewport.y + ph : 265);
        const ram = cue?.kind === 'attack' && cue.actorId === id && cue.effect === 'ram' && !playback.reducedMotion
            ? Math.round(Math.sin(Math.min(1,elapsed/600)*Math.PI)*36) : 0;
        const px = anchorX - ram + Math.round(recoil * thrust) + (entering && !playback.reducedMotion ? Math.round(251 * (1 - entry) ** 2) : 0);
        const py = anchorY - Math.round(recoil * (vehicleImpact === 'hull' ? 3 : 1))
            + (entering && !playback.reducedMotion ? Math.round(Math.sin(entry * Math.PI * 8) * 2 * (1 - entry)) : 0);
        const contact = assembly?.contact ?? assets.tank.meta?.battleContact;
        const sx = pw / (contact?.nativeWidth ?? 96), sy = ph / (contact?.nativeHeight ?? 64);
        const pv = visual(id, hp);
        if (entering && playback.reducedMotion) pv.alpha *= entry;
        const spriteX = px - pw / 2 + pv.dx, spriteY = py - ph;
        const poses = assets.tank.meta?.sourcePoses;
        const idleKey = assets.tank.animations?.['battle.left.idle']?.frames[0];
        const resting = idleKey ? poses?.[idleKey]?.translation : undefined;
        const displacement = (key: string | undefined): BattleMuzzle => {
            const placed = key ? poses?.[key]?.translation : undefined;
            if (!resting || !placed || (assembly && playback.reducedMotion)) return { x:0, y:0 };
            const x = (placed[0]-resting[0])*sx, y = (placed[1]-resting[1])*sy;
            // Snap recoil once for the whole vehicle. Rounding it into each
            // layer separately can move the barrel a pixel off its carrier.
            return assembly ? { x:Math.round(x), y:Math.round(y) } : { x,y };
        };
        const motion = displacement(partyPose.key);
        const originX = spriteX + motion.x;
        const originY = spriteY + motion.y;
        // Tank sprites have transparent margins. Aim at the plate just above
        // the leading tread, keeping impact and contact tied to the actual hull.
        const plateContact = assembly?.impact;
        const plate = plateContact
            ? { x: originX + plateContact.x * sx, y: originY + plateContact.y * sy }
            : { x: px - pw / 2 + ((contact?.x ?? 31) + 7) * sx, y: py - ph + 42 * sy };
        centers[id] = chassis && contact
            ? { x: originX + (contact.x + contact.w / 2) * sx, y: plate.y, w: chassis.w * sx, h: chassis.h * sy }
            : { x: px, y: py - ph * .55, w: pw, h: ph };
        const x = (assembly ? originX : spriteX) + (contact?.x ?? 31) * sx;
        const y = (assembly ? originY : spriteY) + (contact?.y ?? 60) * sy;
        const width = (contact?.w ?? 59) * sx;
        shape(frame.under, x + 4, y, width - 8, 4, '#18211b', pv.alpha * .22);
        shape(frame.under, x + 10, y + 4, width - 20, 2, '#18211b', pv.alpha * .12);

        const secondary = assets.tank.meta?.battleSecondary;
        const roofFrame = tank.secondaryGun && partyPose.key ? secondary?.frames[partyPose.key] : undefined;
        const roofMuzzle = assembly?.equipped.secondary?.muzzle ?? (roofFrame ? secondary?.muzzle : undefined);
        const roofShot = !!roofMuzzle && cue?.kind === 'attack' && cue.actorId === id && cue.weapon === 'secondary';
        const kick = roofShot && !playback.reducedMotion && (!style || style.flight==='burst') && firingSequence(style).some(shot => elapsed >= shot.fire && elapsed < shot.fire+24) ? sx : 0;
        const position = (point: BattleMuzzle, offset = 0): BattleMuzzle =>
            ({ x: originX + offset + point.x * sx, y: originY + point.y * sy });
        const muzzle = cue?.kind === 'attack' && cue.actorId === id
            ? assembly?.equipped[cue.weapon]?.muzzle ?? assets.tank.meta?.battleMuzzle : undefined;
        const fireMotion = firing ? displacement(pose(assets.tank, 'battle.left.fire', launch).key) : motion;
        vehicles[id] = {
            plate, labelY: portrait || partyIds.length > 1 ? anchorY - 39 : undefined,
            // Keep the true launch position once the projectile is in flight.
            muzzle: muzzle && { x:spriteX+fireMotion.x+muzzle.x*sx, y:spriteY+fireMotion.y+muzzle.y*sy },
            barrel: muzzle && position(muzzle),
            roof: roofShot ? position(roofMuzzle, kick) : undefined,
            roofOrigin: roofShot ? position(roofMuzzle) : undefined,
            auxiliary: (cue?.weapon==='special' ? tank.special : cue?.weapon==='secondary' ? tank.secondaryGun : undefined) ?? undefined,
        };
        if (assembly) {
            for (const {part,slot,paint} of assembly.layers) {
                frame.sprites.push({
                    texture: 'tank-battle-atlas', frame: part.frame, ...(paint && {paint}),
                    x: Math.round(originX + part.x * sx + (slot==='secondary' ? kick : 0)), y: Math.round(originY + part.y * sy),
                    w: Math.round(part.w * sx), h: Math.round(part.h * sy), alpha: pv.alpha,
                });
            }
        } else {
            const paint = vehiclePaint(modelId);
            frame.sprites.push({ texture: 'tank-battle-atlas', frame: partyPose.frame, ...(paint && {paint}), x: spriteX, y: spriteY, w: pw, h: ph, alpha: pv.alpha });
            if (roofFrame) frame.sprites.push({ texture:'tank-battle-atlas', frame:roofFrame, x:spriteX+kick, y:spriteY, w:pw, h:ph, alpha:pv.alpha });
        }
    };
    // Narrow screens put each name underneath its unit, wide screens use the gap between formations.
    const nameplate = (id: string, name: string, hp: number, index: number) => {
        if (partyIds.length < 2 || battle.phase !== 'command' || playback.busy) return;
        const current = id === battle.activeMemberId;
        const recipient = preview.includes(id);
        const text = (recipient ? '→ ' : current ? '▸ ' : '') + name + (hp ? '' : ' 倒地');
        const size=portrait ? 22 : 18;
        const slot=partySlot(index);
        const width=Math.min(portrait ? 216 : slot.nameRight-slot.left,Array.from(name).length*size+18+(recipient || current ? 20 : 0)+(hp ? 0 : 46));
        const x=portrait ? slot.nameRight : slot.nameRight-width/2, y=slot.y+(portrait ? 55 : 0);
        shape(frame.over,x-width/2,y-size/2-4,width,size+8,'#080c16',current ? .97 : .84);
        frame.texts.push({ x, y:y+size/3, text, size,
            color: recipient ? '#90ead0' : current ? '#ffe5a3' : hp ? '#f3f3eb' : '#ffad94' });
    };
    if (playback.mode === 'drive') {
        const tank = activeVehicle(snapshot);
        drawTank(HERO, tank.vehicle!, tank.identity?.templateId, playback.hp, portrait ? heroY : undefined);
    } else {
        const walking = cue?.actorId === HERO && cue.kind === 'attack' && (!personal || (closing && !playback.reducedMotion));
        const sprite = pose(assets.hero, walking ? 'escape.left.walk' : 'escape.left.idle', time);
        const v = visual(HERO, playback.hp);
        const body = onFoot(HERO,{ x:heroX, y:heroY-44, w:80, h:80 },v.dx);
        shape(frame.under, body.x-16, body.y+40, 32, 4, '#15231e', v.alpha * .25);
        frame.sprites.push({ texture: 'hero-atlas', frame: sprite.frame, x:body.x-40, y:body.y-36, w:80, h:80, alpha:v.alpha });
    }
    nameplate(HERO, snapshot.heroName ?? '主角', playback.hp, 0);
    partyIds.filter(id => id !== HERO).forEach((id, index) => {
        const actor = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
        if (!actor?.actor || !actor.partyMember || !actor.driver) return;
        const mounted = (playback.partyMode[id] ?? actor.driver.mode) === 'drive';
        const tank = mounted && actor.driver.vehicleId
            ? snapshot.ecs.entities.find(e => e.components.identity?.persistentId === actor.driver?.vehicleId)?.components : undefined;
        const x = portrait ? 682 : 802, y = partySlot(index+1).y + 33, w = 62, h = 65;
        const hp = playback.partyHp[id] ?? actor.actor.hp;
        nameplate(id, actor.partyMember.name, hp, index+1);
        if (tank?.vehicle) {
            drawTank(id, tank.vehicle, tank.identity?.templateId, hp, y);
            return;
        }
        const attacking = cue?.actorId === id && cue.kind === 'attack' && elapsed < 440;
        const sprite = pose(assets.hero, attacking ? 'escape.left.walk' : 'escape.left.idle', attacking ? elapsed : time);
        const v = visual(id, hp);
        const body = onFoot(id,{ x, y: y - h * .55, w, h },v.dx);
        const feet = body.y+h*.55;
        if (v.alpha > 0) {
            shape(frame.under, body.x - w / 3, feet - 5, 2 * w / 3, 4, '#18211b', v.alpha * .3);
            const companion = !!assets.textures?.companions;
            frame.sprites.push({ texture: companion ? 'companions' : 'hero-atlas',
                frame: companion ? {x:32,y:actor.partyMember.role==='mechanic' ? 0 : 32,w:32,h:32} : sprite.frame,
                x: body.x - w / 2, y: feet - h, w, h, alpha: v.alpha });
        }
    });
    if (!playback.busy && battle.phase==='command') {
        for (const unit of units) {
            const plate = unit.anchorTargetId && vehicles[unit.anchorTargetId]?.plate;
            if (plate && announcedAttack(unit,battle.round,snapshot)) lockCorners(frame.over,plate,'warning');
        }
    }
    if (cue) {
        const a = centers[cue.actorId], b = centers[cue.targetId];
        const vehicleTarget = cue.kind === 'attack' ? vehicles[cue.targetId] : undefined;
        if (cue.kind==='snare' && a && cue.snareResult && cue.snareResult!=='missed') {
            const plate = vehicles[cue.targetId]?.plate;
            if (plate) {
                const clamp = units.some(u=>u.unitId===cue.actorId && u.definitionId==='dispatcher');
                castAnchor(frame.over,{x:a.x+a.w*.35,y:a.y},plate,elapsed,impact,playback.reducedMotion,
                    cue.snareResult==='latched',clamp);
                if (elapsed>=impact) lockCorners(frame.over,plate,cue.snareResult);
            }
        }
        if (personal && cue.kind==='attack' && a && b)
            drawPersonalShot(frame,assets.battle?.effects,personal,a,b,true,cue.miss,elapsed,playback.reducedMotion);
        else if (cue.kind === 'attack' && a && b && cue.weapon === 'item')
            drawOffensiveEffect(frame.over,cue,a,b,elapsed,impact,playback.reducedMotion);
        else if (cue.kind === 'attack' && regionalMuzzle && b && cue.regional) {
            const plate = vehicleTarget?.plate ?? b;
            const to = cue.miss ? {x:Math.min(930,plate.x+70),y:Math.max(24,plate.y-92)} : plate;
            drawRegionalAttack(frame.over,cue.regional,regionalMuzzle,to,elapsed,impact,cue.miss,playback.reducedMotion);
        } else if (cue.kind === 'attack' && a && b) {
            const { muzzle, roof, barrel, roofOrigin, auxiliary } = vehicles[cue.actorId] ?? {};
            const shotStyle=style ?? vehicleShot(auxiliary);
            const plate = vehicleTarget?.plate ?? b;
            const cannon = main && cue.weapon === 'main';
            const blast = vehicleTarget ? cue.miss ? { x: plate.x + 70, y: Math.max(18, plate.y - 92) } : plate
                : (main || roof) && cue.miss ? { x: Math.max(144, b.x - 72), y: Math.min(portrait ? 490 : 340, b.y + 40) } : b;
            const clip = cannonClipForWeapon(cannon ? cue.mainGunId : undefined, cue.weapon==='special');
            const ground = !cue.miss && clip==='cannon-hit-ground' ? groundPlacement(b) : undefined;
            if (winch) {
                const target = cue.miss && !vehicleTarget ? {x:b.x+35,y:b.y-b.h} : blast;
                castAnchor(frame.over,winch,target,elapsed,impact,playback.reducedMotion);
            } else if (cannon && muzzle) {
                drawCannonFlight(frame,assets.battle?.effects,muzzle,barrel ?? muzzle,ground?.entry ?? blast,elapsed-launch,
                    impact-launch,clip,playback.reducedMotion);
            } else if (shotStyle && (roof || muzzle) && shotStyle.flight !== 'burst') {
                drawVehicleFlight(frame,assets.battle?.effects,shotStyle,roof ?? muzzle!,blast,elapsed,launch,impact,playback.reducedMotion);
            } else if (roof) {
                const target = cue.miss ? {x:Math.max(100,b.x-48),y:Math.max(60,b.y-54)} : b;
                drawMountedBurst(frame,assets.battle?.effects,shotStyle,roof,roofOrigin ?? roof,target,elapsed,playback.reducedMotion);
            } else if (forearmMuzzle) {
                const target = cue.miss && !vehicleTarget ? {x:b.x+35,y:b.y-b.h} : blast;
                drawGunBurst(frame.over,forearmMuzzle,target,elapsed,impact,cue.miss,playback.reducedMotion);
            } else if (elapsed >= launch && elapsed < impact && cue.effect !== 'melee') {
                const t = (elapsed - launch) / (impact - launch);
                const start = muzzle ?? { x: a.x + (partyIds.includes(cue.actorId) ? -a.w * .43 : a.w * .35), y: a.y - 4 };
                const x = start.x + (blast.x - start.x) * t;
                const y = start.y + (blast.y - start.y + (cue.miss && !main && !vehicleTarget ? -60 : 0)) * t;
                const color = cue.effect === 'acid' ? '#a3d768' : cue.effect === 'shock' ? '#a4defe'
                    : cue.effect === 'sand' ? '#dab575' : '#ffe4a0';
                if (main) shape(frame.over, x - 6, y - 3, 14, 7, '#372620', .9);
                shape(frame.over, x - 5, y - 2, main ? 12 : 6, main ? 5 : 3, color);
                if (!playback.reducedMotion && elapsed < launch + 90) { shape(frame.over, start.x - 4, start.y - 9, 8, 18, '#f8c866'); shape(frame.over, start.x - 10, start.y - 3, 20, 6, '#fff1b5'); }
            }
            if (elapsed >= impact && !cue.miss && (main || roof)) {
                if (ground && !playback.reducedMotion) {
                    // A small kick at contact, then the main impulse as the fan opens on tick 14.
                    const i=Math.floor((impactAge+.000001)/(2*CANNON_FRAME_MS));
                    const offsets=cue.mainGunId==='item.fc.54' ? [-6,5,-4,3,-2,2,-1,1] : [-4,3,-2,2,-1,1];
                    frame.shakeY=i<7 ? ([-2,1][i] ?? 0) : (offsets[i-7] ?? 0);
                }
                if (!drawWeaponContact(frame,assets.battle?.effects,shotStyle,b,impactAge,playback.reducedMotion,!!roof)) {
                    drawAtlasCannonImpact(frame,assets.battle?.effects,ground?.point ?? blast,impactAge,
                        clip,playback.reducedMotion,ground?.scale ?? (roof ? 1 : 3));
                }
            } else if (!roof && !forearmMuzzle && elapsed >= impact && !cue.miss) {
                if (!vehicleTarget && impactAge < 180 && !playback.reducedMotion) {
                    const spread = 4 + Math.floor((elapsed - impact) / 15);
                    for (const side of [-1, 1]) { shape(frame.over, b.x + side * spread - 3, b.y - 2, 6, 3, '#f5d794'); shape(frame.over, b.x - 2, b.y + side * spread - 3, 3, 6, '#f5d794'); }
                }
            }
        }
        if (personal && cue.kind==='splash' && a && b)
            drawPersonalShot(frame,assets.battle?.effects,personal,a,b,false,cue.miss,elapsed,playback.reducedMotion);
        else if (cue.kind === 'splash' && cue.weapon === 'item' && a && b)
            drawOffensiveEffect(frame.over,cue,a,b,elapsed,impact,playback.reducedMotion);
        else if (cue.kind==='splash' && !cue.miss && b && (cue.mainGunId || cue.auxiliaryId)) {
            if (!drawWeaponContact(frame,assets.battle?.effects,style,b,impactAge,playback.reducedMotion,cue.weapon==='secondary')) {
                const clip=cannonClipForWeapon(cue.mainGunId,cue.weapon==='special');
                const ground=clip==='cannon-hit-ground'?groundPlacement(b):undefined;
                drawAtlasCannonImpact(frame,assets.battle?.effects,ground?.point ?? b,impactAge,clip,
                    playback.reducedMotion,ground?.scale ?? (cue.weapon==='secondary'?1:3));
            }
        }
        else if (cue.kind === 'splash' && !cue.miss && b && impactAge < 180) {
            const radius = playback.reducedMotion ? 9 : 5 + Math.floor(impactAge / 12);
            for (const side of [-1, 1]) {
                shape(frame.over, b.x + side * radius - 3, b.y - 2, 6, 3, '#f5d794');
                shape(frame.over, b.x - 2, b.y + side * radius - 3, 3, 6, '#f5d794');
            }
        }
        if (vehicleTarget && elapsed >= impact) {
            const { plate, labelY } = vehicleTarget;
            if (cue.vehicleImpact) drawVehicleImpact(frame, cue, plate, impactAge, playback.reducedMotion, labelY, impactX);
            else if (cue.miss) {
                if (labelY !== undefined) shape(frame.over, impactX-40, labelY - 18, 80, 26, '#080c16', .9);
                frame.texts.push({ x: labelY !== undefined ? impactX : 825, y: labelY ?? 144, text: '未命中', size: 18, color: '#dfdac9' });
            }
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
            if (cue.kind === 'burn') {
                const vehicleBurn = cue.effect === 'vehicleBurn';
                const point = vehicleBurn ? vehicles[cue.targetId]?.plate : b;
                // The parked vehicle is off-screen. Its damage still appears in the battle log.
                if (point) {
                    const y = point.y - (playback.reducedMotion ? 0 : Math.floor(impactAge / 24));
                    for (const dx of [-12,0,12]) shape(frame.over,point.x+dx,y+Math.abs(dx)/3,4,7,'#f5bf7d');
                    const text = vehicleBurn ? `车体燃烧 −${cue.spDamage} SP` : `灼伤 −${cue.damage} HP`;
                    frame.texts.push({ x:point.x+20,y:point.y-32,text,size:18,color:'#f5bf7d' });
                }
            }
        }
    }
    // Fade the scene in at the beginning; most of the slower entry remains visible.
    const fade = 300, fadeEnd = BATTLE_ENTRY_MS - fade;
    if (playback.intro > fadeEnd) shape(frame.over, 0, 0, 960, 400, '#101e19', Math.min(1, (playback.intro - fadeEnd) / fade));
    // Rewards use the information window as well; no third settlement window.
    return frame;
}

function drawOffensiveEffect(shapes: BattleShape[], cue: BattleCue, origin: BattleMuzzle, target: BattleMuzzle,
    elapsed: number, impact: number, reducedMotion: boolean): void {
    const satellite = cue.effect === 'satellite';
    const color = satellite ? '#a9e8f4' : cue.effect === 'fire' ? '#f5bf7d' : '#ffe499';
    const x = target.x + (cue.miss ? -28 : 0), y = target.y;
    const age = elapsed - impact;
    if (age < 0 && elapsed >= 100 && cue.effect !== 'ram') {
        const t = (elapsed-100)/(impact-100);
        const px = satellite ? x : origin.x+(x-origin.x)*t;
        const py = satellite ? y-64*(1-t) : origin.y+(y-origin.y)*t-Math.sin(Math.PI*t)*22;
        shape(shapes,px-4,py-4,8,satellite ? 18 : 8,color);
    }
    if (age < 0 || age >= 165 || cue.miss) return;
    if (satellite) shape(shapes,x-3,y-67,6,68,color,.85);
    const spread = reducedMotion ? 10 : 6+Math.floor(age/10);
    for (const dx of [-spread,spread]) {
        shape(shapes,x+dx-3,y-2,6,4,color);
        shape(shapes,x-2,y+dx-3,4,6,color);
    }
}

function drawGunBurst(shapes: BattleShape[], muzzle: BattleMuzzle, target: BattleMuzzle,
    elapsed: number, impact: number, miss: boolean, reducedMotion: boolean): void {
    const shots = reducedMotion ? gunBurst.slice(-1) : gunBurst;
    const right = target.x > muzzle.x;
    for (const {fire,land} of shots) {
        const age = elapsed-fire;
        if (age < 0 || elapsed >= land) continue;
        const t = age/(land-fire), x = muzzle.x+(target.x-muzzle.x)*t, y = muzzle.y+(target.y-muzzle.y)*t;
        shape(shapes,right ? x-13 : x-3,y-3,16,6,'#372620',reducedMotion ? .55 : .85);
        shape(shapes,right ? x-12 : x,y-2,12,4,'#ad672f',.72);
        shape(shapes,right ? x-7 : x-2,y-1,9,2,'#ffe4a0',reducedMotion ? .72 : 1);
        if (reducedMotion) continue;
        if (age < 28) {
            shape(shapes,muzzle.x+(right ? -2 : -10),muzzle.y-4,12,8,'#de9b48');
            shape(shapes,muzzle.x+(right ? -2 : -6),muzzle.y-2,8,4,'#fff2bf');
            shape(shapes,muzzle.x+(right ? 2 : -6),muzzle.y-6,4,12,'#f8c866');
        } else if (age < 84) shape(shapes,muzzle.x+(right ? -7 : 2),muzzle.y-5-age/12,5,3,'#8c8061',Math.max(0,1-age/85)*.6);
    }
    const age = elapsed-impact;
    if (miss || age < 0 || age >= 165) return;
    const spread = reducedMotion ? 8 : 5+age/10, fade = reducedMotion ? .65 : 1-age/165;
    shape(shapes,target.x-spread,target.y-2,6,3,'#f5d794',fade);
    shape(shapes,target.x+spread-3,target.y+1,5,2,'#e6a955',fade);
    shape(shapes,target.x-1,target.y-spread-3,3,5,'#fff2bf',fade);
}

function drawVehicleImpact(frame: BattleFrame, cue: BattleCue, plate: { x: number; y: number }, age: number, reducedMotion: boolean, labelY: number | undefined, labelX: number): void {
    const blocked = cue.vehicleImpact === 'deflected', hull = cue.vehicleImpact === 'hull';
    const color = blocked ? '#cbe4e8' : hull ? '#ff9a64' : '#ffe499';
    const text = blocked ? '装甲挡住' : hull ? '装甲击穿' : '装甲受损';
    const sp = cue.spDamage > 0 ? `−${cue.spDamage} SP` : '';
    const hp = cue.hpDamage > 0 ? `乘员 −${cue.hpDamage} HP` : '';
    const faults = [cue.mainGunBroken ? '主炮损坏' : '', cue.engineStopped ? '发动机停转' : ''].filter(Boolean);
    if (labelY !== undefined) {
        // Keep the readout in the target's nameplate space while its hull recoils.
        const lines = [[text, sp].filter(Boolean).join('  '), hp, ...faults].filter(Boolean);
        const height = lines.length * 22 + 6;
        shape(frame.over, labelX-86, labelY - 6 - height / 2, 172, height, '#080c16', .91);
        lines.forEach((line, i) => frame.texts.push({ x: labelX, y: labelY + (i - (lines.length - 1) / 2) * 22,
            text: line, size: 17, color: faults.includes(line) ? '#ffb09a' : color }));
    } else {
        frame.texts.push({ x: 812, y: 132, text: [text, sp, hp].filter(Boolean).join('  '), size: 20, color });
        if (faults.length) frame.texts.push({ x: 812, y: 155, text: faults.join('  '), size: 18, color: '#ffb09a' });
    }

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
