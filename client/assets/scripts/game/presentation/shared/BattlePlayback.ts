import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import type { DomainEvent, Snapshot } from '../../simulation/contracts/Contracts';
import { HERO } from '../../simulation/contracts/Contracts';
import { chapterItems, specialShellCount } from '../../content/definitions/ChapterItems';
import type { Vehicle } from '../../simulation/systems/VehicleSystem';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { CANNON_FRAME_MS, soundPattern, weaponSelector, weaponSounds, type WeaponSound } from './VehicleSound';
import { personalDuration, personalShot, personalSounds } from './PersonalShot';
import { firingSequence, vehicleShot } from './VehicleShot';
import { cannonClip } from './CannonImpact';
import { regionalAttack, type RegionalAttack } from './RegionalAttack';
import { enemyGroups, enemyLabel } from './BattleTargets';

export interface BattleCue {
    kind: string; actorId: string; targetId: string; weapon: string; effect: string; text: string;
    miss: boolean; damage: number; hpDamage: number; spDamage: number;
    hp?: number; sp?: number; targetHp?: number; value: number; defeated: boolean; success: boolean;
    mode?: 'walk' | 'drive';
    actorName?: string; targetName?: string; actionName?: string;
    ammoAfter?: number; specialAmmoAfter?: number; shellId?: string;
    mainGunId?: string;
    auxiliaryId?: string;
    personalWeaponId?: string;
    scheduledSounds?: WeaponSound[];
    repeatContact?: boolean;
    round?: number;
    vehicleImpact?: 'deflected' | 'armor' | 'hull';
    snareResult?: 'latched' | 'blocked' | 'missed';
    forearmGun?: boolean;
    regional?: RegionalAttack;
    mainGunBroken?: boolean;
    engineStopped?: boolean;
}
// Regular cannon timing comes from the 01 trace. The 05 replay has a longer flight and tail.
export { CANNON_FRAME_MS };
export const CANNON_FLIGHT_MS = 32 * CANNON_FRAME_MS;
export function cannonClipForWeapon(id: string | undefined, special = false) {
    // Preserve the generic 01 for a missing weapon and 27 for an unknown/custom gun.
    return cannonClip(id ? chapterItems[id] ?? {} : undefined, special);
}
const groundBurst = (cue: BattleCue) => cannonClipForWeapon(cue.mainGunId) === 'cannon-hit-ground';
const contactDuration = (cue: BattleCue) => (groundBurst(cue) ? 37 : 33) * CANNON_FRAME_MS;
const cannonSound = (cue: BattleCue) => groundBurst(cue) ? 'groundImpact' : 'cannonImpact';

export function auxiliaryLaunch(cue: BattleCue): number {
    return cue.kind==='attack' && cue.auxiliaryId ? (cue.weapon==='secondary' ? 100 : 120) : 0;
}
const auxiliaryCode = (cue:BattleCue) => cue.auxiliaryId ?
    weaponSelector(chapterItems[cue.auxiliaryId]?.sourceId,cue.auxiliaryId) : undefined;
export function cueDuration(cue: BattleCue): number {
    const personal=personalShot(cue.personalWeaponId);
    if (personal && (cue.kind==='attack'||cue.kind==='splash')) return personalDuration(personal,cue.kind==='attack');
    if (cue.kind==='splash' && (cue.auxiliaryId || cue.mainGunId)) return contactDuration(cue);
    if (cue.kind === 'attack') {
        if (cue.weapon==='main') return cueImpact(cue) + contactDuration(cue);
        const minimum=cue.weapon==='special' ? 1050 : 850;
        return cue.auxiliaryId ? Math.max(minimum,cueImpact(cue)+contactDuration(cue)) : minimum;
    }
    return cue.kind === 'splash' ? 320 : 600;
}
export function cueImpact(cue: BattleCue): number {
    const personal=personalShot(cue.personalWeaponId);
    if (personal && cue.kind==='attack') return personal.impact;
    if (cue.kind === 'attack' && cue.weapon === 'main') return groundBurst(cue) ? 34*CANNON_FRAME_MS : CANNON_FLIGHT_MS;
    if (cue.kind === 'attack') {
        const code=auxiliaryCode(cue);
        const ticks=code && soundPattern(code).flight;
        return ticks ? auxiliaryLaunch(cue)+ticks*CANNON_FRAME_MS : 300;
    }
    return cue.kind === 'guard' || cue.kind === 'flee' || cue.kind === 'splash' ? 0 : 260;
}
export const ENCOUNTER_FLASH_MS = 500;
export const BATTLE_ENTRY_MS = 1800;
export const BATTLE_INTRO_MS = ENCOUNTER_FLASH_MS + BATTLE_ENTRY_MS;
export const VICTORY_HOLD_MS = 1200;

function actionSound(cue: BattleCue, party: boolean): string | undefined {
    switch (cue.kind) {
        case 'attack':
            if (cue.weapon === 'main' || cue.weapon === 'special') return 'cannon';
            if (cue.weapon === 'item') return cue.effect === 'satellite' ? 'aim' : 'shot';
            if (cue.effect==='acid' || cue.effect==='sand') return 'spray';
            return cue.forearmGun || cue.weapon === 'personal' || cue.weapon === 'secondary' ? 'shot' : 'enemy';
        case 'aim': return 'aim';
        case 'snare': case 'summon': return 'enemy';
        case 'guard': return 'guard';
        case 'flee': return cue.success ? 'escape' : 'deny';
        case 'disabled': return party ? 'deny' : undefined;
        case 'swapDrivers': case 'board': return 'board';
        case 'disembark': return 'leave';
        case 'support': return cue.effect==='smoke' ? 'spray' : 'aim';
        case 'heal': case 'repair': case 'cleanse': return 'heal';
        default: return undefined;
    }
}

function contactSound(cue:BattleCue):string|undefined {
    if (cue.kind==='snare') return cue.snareResult==='latched' ? 'impact' : cue.snareResult==='blocked' ? 'deflect' : undefined;
    if (cue.scheduledSounds || cue.repeatContact) return;
    if (cue.kind==='splash' && (cue.mainGunId || cue.auxiliaryId))
        return cue.miss ? undefined : cue.weapon==='secondary' ? 'impact' : cannonSound(cue);
    if (cue.kind==='splash' || cue.kind==='burn') return cue.miss ? undefined : 'impact';
    if (cue.kind!=='attack') return;
    if (cue.weapon==='main' || cue.weapon==='special') return cue.miss ? undefined : cannonSound(cue);
    if (cue.miss) return;
    if (cue.vehicleImpact==='deflected') return 'deflect';
    return cue.vehicleImpact ?? (cue.damage===0 ? 'guard' : 'impact');
}

/** Presentation-only timeline. It never sends commands or mutates the world.
 * Domain outcomes are already committed; skip/tempo only change this projection.
 */
export class BattlePlayback {
    battleId = '';
    hp = 0;
    sp = 0;
    mode: 'walk' | 'drive' = 'drive';
    enemyHp: Record<string, number> = {};
    partyHp: Record<string, number> = {};
    partySp: Record<string, number> = {};
    partyAmmo: Record<string, { main: number; special: number; shells: number }> = {};
    // A dismounted crew still needs the wear and ammunition figures for its last vehicle.
    readonly deployed = new Map<string, {sp: number; main: number; special: number; shells: Record<string,number>}>();
    partyMode: Record<string, 'walk' | 'drive'> = {};
    current: BattleCue | null = null;
    elapsed = 0;
    speed = 1;
    sound = true;
    encounterMusic?: boolean;
    reducedMotion = false;
    intro = 0;
    resultElapsed = 0;
    caption = '';
    records: string[] = [];
    readonly roundStarts = new Map<number, number>();
    /** Only actions already revealed on screen, keyed by combatant, not by species or name. */
    readonly enemyActions = new Map<string, BattleCue[]>();
    // Keep the command window's numbering until every action in this round has played.
    private readonly numberedEnemies = new Map<string, { name: string; label: string }>();
    private queue: BattleCue[] = [];
    private applied = false;
    private sounds: string[] = [];
    private latest: ReadonlyData<Snapshot> | null = null;
    private animations = true;
    get encounterActive(): boolean { return this.intro > BATTLE_ENTRY_MS; }
    get encounterFlashAlpha(): number {
        if (!this.encounterActive) return 0;
        const elapsed = BATTLE_INTRO_MS - this.intro;
        return this.reducedMotion ? elapsed / ENCOUNTER_FLASH_MS : Math.floor(elapsed / 50) % 2 === 0 ? 1 : 0;
    }
    get encounterFlashColor(): string { return this.reducedMotion ? '#101e19' : '#e4e4e4'; }
    /** A frame may cross launch and impact together when skipping or fast-forwarding. */
    get guidedFlight(): BattleCue | undefined {
        const cue = this.current;
        if (this.applied || !cue || !this.sound) return;
        if (cue.scheduledSounds?.some(s=>s.key==='guidance' && s.at<=this.elapsed)) return cue;
    }
    get impacted(): boolean { return !!this.current && this.applied; }
    get busy(): boolean { return this.intro > 0 || !!this.current || this.queue.length > 0; }
    get pending(): number { return this.queue.length + (this.current ? 1 : 0); }
    get victoryReady(): boolean { return !this.busy && this.latest?.battle?.outcome === 'victory'
        && this.latest.battle.phase === 'result' && this.resultElapsed >= VICTORY_HOLD_MS; }
    setAnimations(enabled: boolean): void {
        this.animations = enabled;
        if (!enabled && this.busy) this.resolveWithoutAnimations();
    }
    observe(snapshot: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]> = []): void {
        this.latest = snapshot;
        if (!snapshot.battle) { this.reset(); return; }
        if (snapshot.battle.id !== this.battleId) {
            this.reset(); this.battleId = snapshot.battle.id; this.intro = BATTLE_INTRO_MS;
            this.caption = snapshot.battle.log[0] || '遭遇敌人'; this.sync(snapshot);
            this.sounds.push('encounter');
        }
        // A weapon attack and its follow-up targets arrive in one command batch.
        // A missed first target must not silence the first real hit.
        let contactPlayed = false;
        for (const event of events) if (event.type === 'BattleActionResolved' && event.data.battleId === this.battleId) {
            const d = event.data;
            const actorId = String(d.actorId || HERO), targetId = String(d.targetId || actorId);
            // Driver exchange precedes initiative. The scene already shows the new tanks,
            // but the meters still hold pre-round values until each hit is played.
            if (d.kind === 'swapDrivers' && actorId in this.partySp && targetId in this.partySp) {
                [this.partySp[actorId],this.partySp[targetId]] = [this.partySp[targetId],this.partySp[actorId]];
                [this.partyAmmo[actorId],this.partyAmmo[targetId]] = [this.partyAmmo[targetId],this.partyAmmo[actorId]];
                this.sp = this.partySp[HERO];
            }
            const actor = this.numberedEnemies.get(actorId), target = this.numberedEnemies.get(targetId);
            const actorName = typeof d.actorName === 'string' ? d.actorName : undefined;
            const targetName = typeof d.targetName === 'string' ? d.targetName : undefined;
            let text = String(d.text || '');
            // Match only the subject or direct object. A hero or tank may share the enemy's name.
            if (actor && text.startsWith(actor.name)) text = actor.label + ' ' + text.slice(actor.name.length);
            else if (target && actorName && text.startsWith(actorName + '攻击' + target.name)) {
                const prefix = actorName + '攻击';
                text = prefix + target.label + text.slice(prefix.length + target.name.length);
            }
            const attacker = d.kind === 'attack' ? snapshot.ecs.entities.find(e =>
                e.components.battleUnit?.unitId === actorId)?.components.battleUnit : undefined;
            const forearmGun = d.effect === 'shot' && attacker?.definitionId === 'h07';
            const regional = attacker?.side === 'enemy' ? regionalAttack(attacker.definitionId,String(d.effect)) : undefined;
            const armed = !!(d.auxiliaryId || d.mainGunId || d.personalWeaponId);
            if (d.kind !== 'splash') contactPlayed = false;
            const repeatContact = armed && contactPlayed;
            if (armed && !d.miss) contactPlayed = true;
            const cue:BattleCue={ forearmGun, regional, repeatContact, round: snapshot.battle.round, kind: String(d.kind), actorId, targetId,
                actorName: actor?.label ?? actorName, targetName: target?.label ?? targetName,
                actionName: typeof d.actionName === 'string' ? d.actionName : undefined,
                shellId: typeof d.shellId === 'string' ? d.shellId : undefined,
                mainGunId: typeof d.mainGunId === 'string' ? d.mainGunId : undefined,
                personalWeaponId: typeof d.personalWeaponId === 'string' ? d.personalWeaponId : undefined,
                auxiliaryId: typeof d.auxiliaryId === 'string' ? d.auxiliaryId : undefined,
                ammoAfter: typeof d.ammoAfter === 'number' ? d.ammoAfter : undefined,
                specialAmmoAfter: typeof d.specialAmmoAfter === 'number' ? d.specialAmmoAfter : undefined,
                weapon: String(d.weapon || ''), effect: String(d.effect || ''), text, miss: !!d.miss, damage: Number(d.damage || 0),
                hpDamage: Number(d.hpDamage || 0), spDamage: Number(d.spDamage || 0),
                hp: typeof d.hp === 'number' ? d.hp : undefined, sp: typeof d.sp === 'number' ? d.sp : undefined,
                targetHp: typeof d.targetHp === 'number' ? d.targetHp : undefined,
                mode: d.mode === 'walk' || d.mode === 'drive' ? d.mode : undefined,
                vehicleImpact: d.vehicleImpact === 'deflected' || d.vehicleImpact === 'armor' || d.vehicleImpact === 'hull' ? d.vehicleImpact : undefined,
                snareResult: d.snareResult==='latched' || d.snareResult==='blocked' || d.snareResult==='missed' ? d.snareResult : undefined,
                mainGunBroken: d.mainGunBroken === true, engineStopped: d.engineStopped === true,
                value: Number(d.value || 0), defeated: !!d.defeated, success: !!d.success };
            const code=auxiliaryCode(cue);
            if (code && (cue.kind==='attack' || cue.kind==='splash')) {
                cue.scheduledSounds=weaponSounds(code,auxiliaryLaunch(cue),cueImpact(cue),
                    !cue.miss && !repeatContact,firingSequence(vehicleShot(cue.auxiliaryId)));
            }
            const personal=personalShot(cue.personalWeaponId);
            if (personal && (cue.kind==='attack' || cue.kind==='splash')) {
                cue.scheduledSounds=personalSounds(personal,cue.kind==='attack',!cue.miss && !repeatContact);
            }
            this.queue.push(cue);
        }
        if (!this.animations && this.busy) this.resolveWithoutAnimations();
        if (!this.busy) this.sync(snapshot);
    }
    advance(ms: number): void {
        // Reading the settlement takes real time, independent of action tempo.
        if (!this.busy && this.latest?.battle?.phase === 'result') this.resultElapsed += Math.max(0, ms);
        let remaining = Math.max(0, ms);
        // Encounter flashes keep their own rhythm when action tempo changes.
        if (this.encounterActive) { const spent = Math.min(this.intro - BATTLE_ENTRY_MS, remaining); this.intro -= spent; remaining -= spent; }
        remaining *= this.speed;
        if (this.intro > 0) { const spent = Math.min(this.intro, remaining); this.intro -= spent; remaining -= spent; }
        for (let guard = 0; !this.intro && guard < 1000; guard++) {
            if (!this.current) {
                this.current = this.queue.shift() || null;
                if (!this.current) break;
                this.elapsed = 0; this.applied = false; this.caption = '';
                if (!auxiliaryLaunch(this.current)) this.startAction(this.current);
            }
            const cue = this.current, duration = cueDuration(cue), spent = Math.min(remaining, duration - this.elapsed);
            const before = this.elapsed;
            this.elapsed += spent; remaining -= spent;
            const launch = auxiliaryLaunch(cue);
            if (before < launch && this.elapsed >= launch) this.startAction(cue);
            if (cue.scheduledSounds) {
                for (const {at,key} of cue.scheduledSounds) {
                    if (at===0 ? !this.applied : before<at && this.elapsed>=at) this.sounds.push(key);
                }
            }
            if (cue.regional && before < cue.regional.launch && this.elapsed >= cue.regional.launch)
                this.sounds.push(cue.regional.sound);
            if (!this.applied && this.elapsed >= cueImpact(cue)) {
                this.applied = true;
                this.caption = cue.text;
                if (cue.actorId in this.enemyHp && ['attack','guard','aim','disabled','snare','summon'].includes(cue.kind)) {
                    const history = this.enemyActions.get(cue.actorId) ?? [];
                    history.push(cue);
                    if (history.length > 3) history.shift();
                    this.enemyActions.set(cue.actorId,history);
                }
                if (cue.text) {
                    if (cue.round && !this.roundStarts.has(cue.round)) this.roundStarts.set(cue.round, this.records.length);
                    this.records.push(cue.text);
                }
                const memberId = cue.targetId in this.partyHp ? cue.targetId : cue.actorId in this.partyHp ? cue.actorId : HERO;
                if (cue.hp !== undefined) this.partyHp[memberId] = cue.hp;
                if (cue.sp !== undefined) this.partySp[memberId] = cue.sp;
                if (cue.mode !== undefined) this.partyMode[memberId] = cue.mode;
                this.hp = this.partyHp[HERO]; this.sp = this.partySp[HERO]; this.mode = this.partyMode[HERO];
                if (cue.targetHp !== undefined && !(cue.targetId in this.partyHp)) this.enemyHp[cue.targetId] = cue.targetHp;
                if (cue.kind === 'summon') {
                    for (const {components:{battleUnit}} of this.latest?.ecs.entities ?? []) {
                        if (battleUnit?.side === 'enemy' && battleUnit.battleId === this.battleId && !(battleUnit.unitId in this.enemyHp))
                            this.enemyHp[battleUnit.unitId] = battleUnit.maxHp;
                    }
                }
                const impact=contactSound(cue);
                if (impact) this.sounds.push(impact);
            }
            if (this.elapsed < duration) break;
            this.current = null;
            if (!this.queue.length && this.latest) {
                this.sync(this.latest);
                // A successful retreat already sounded on the flee action.
                const result = this.latest.battle;
                if (result?.phase === 'result' && (result.outcome === 'victory' || result.outcome === 'defeat'))
                    this.sounds.push(result.outcome);
            }
            if (!remaining) break;
        }
    }
    private startAction(cue: BattleCue): void {
        if (cue.kind === 'attack') this.showAmmunition(cue);
        const sound = cue.regional || cue.scheduledSounds ? undefined : actionSound(cue,cue.actorId in this.partyHp);
        if (sound) this.sounds.push(sound);
    }
    private showAmmunition(cue: BattleCue): void {
        if (cue.ammoAfter === undefined || cue.specialAmmoAfter === undefined) return;
        const shells = this.partyAmmo[cue.actorId]?.shells ?? 0;
        this.partyAmmo[cue.actorId] = { main: cue.ammoAfter, special: cue.specialAmmoAfter,
            shells: cue.shellId ? Math.max(0,shells-1) : shells };
    }
    /** One confirm advances only as far as this action's impact or its end. */
    advanceAction(): void {
        if (this.intro > 0) { this.intro = 0; return; }
        if (!this.current && this.queue.length) this.advance(0);
        const cue = this.current;
        if (!cue) return;
        const until = this.applied ? cueDuration(cue) : cueImpact(cue);
        this.advance(Math.max(0, until - this.elapsed) / this.speed);
    }
    skip(): void {
        this.resolveTimeline();
        // Keep only an unplayed result cue. Repeated skips cannot recreate one already consumed.
        this.sounds = this.sounds.filter(name=>name==='victory' || name==='defeat' || name==='escape').slice(-1);
    }
    takeSounds(): string[] {
        const values = this.sounds; this.sounds = [];
        return values.filter(name => name === 'encounter' ? this.encounterMusic ?? this.sound : this.sound);
    }
    private resolveWithoutAnimations(): void {
        this.resolveTimeline();
        // A simultaneous batch keeps a single audible cue instead of playing every action at once.
        const feedback = this.latest?.battle?.phase === 'result'
            ? this.sounds[this.sounds.length - 1] : this.sounds.find(sound => sound !== 'encounter' && sound !== 'guidance');
        this.sounds = feedback ? [feedback] : [];
    }
    private resolveTimeline(): void {
        const held = this.resultElapsed;
        this.advance(60000);
        this.resultElapsed = held;
    }
    private syncAmmo(id: string, vehicleId: string, car: ReadonlyData<Vehicle>): void {
        const main = car.ammo, special = car.specialAmmo ?? 0;
        this.partyAmmo[id] = { main, special, shells:specialShellCount(car) };
        if (this.partyMode[id] === 'drive' && !this.deployed.has(vehicleId))
            this.deployed.set(vehicleId,{sp:car.sp,main,special,shells:{...car.loadedShells}});
    }
    private sync(snapshot: ReadonlyData<Snapshot>): void {
        this.mode = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.driver!.mode;
        this.hp = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.actor!.hp;
        const transport = activeVehicle(snapshot), main = transport.vehicle!;
        this.sp = main.sp;
        this.partyHp[HERO] = this.hp;
        this.partySp[HERO] = this.sp;
        this.partyMode[HERO] = this.mode;
        this.syncAmmo(HERO,transport.identity!.persistentId,main);
        for (const id of snapshot.battle?.partyIds ?? []) {
            if (id === HERO) continue;
            const person = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
            if (!person?.actor || !person.driver) continue;
            const vehicle = person.driver.vehicleId
                ? snapshot.ecs.entities.find(e => e.components.identity?.persistentId === person.driver?.vehicleId)?.components.vehicle : undefined;
            this.partyHp[id] = person.actor.hp;
            this.partySp[id] = vehicle?.sp ?? 0;
            this.partyMode[id] = vehicle ? person.driver.mode : 'walk';
            if (vehicle) this.syncAmmo(id,person.driver.vehicleId,vehicle);
        }
        this.numberedEnemies.clear();
        for (const group of enemyGroups(snapshot)) {
            if (group.unitIds.length < 2) continue;
            for (const id of group.unitIds) this.numberedEnemies.set(id, {name: group.name, label: enemyLabel(group,id)});
        }
        for (const e of snapshot.ecs.entities) if (e.components.battleUnit?.side === 'enemy') this.enemyHp[e.components.battleUnit.unitId] = e.components.battleUnit.hp;
    }
    private reset(): void {
        this.deployed.clear(); this.enemyActions.clear();
        this.battleId = ''; this.current = null; this.queue = []; this.sounds = []; this.intro = 0; this.resultElapsed = 0; this.elapsed = 0;
        this.enemyHp = {}; this.partyHp = {}; this.partySp = {}; this.partyAmmo = {}; this.partyMode = {}; this.applied = false; this.caption = ''; this.records = []; this.roundStarts.clear(); this.numberedEnemies.clear();
    }
}
