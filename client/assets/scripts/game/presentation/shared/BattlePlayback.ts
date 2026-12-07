import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import type { DomainEvent, Snapshot } from '../../simulation/contracts/Contracts';
import { HERO } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';

export interface BattleCue {
    kind: string; actorId: string; targetId: string; weapon: string; effect: string; text: string;
    miss: boolean; damage: number; hpDamage: number; spDamage: number;
    hp?: number; sp?: number; targetHp?: number; value: number; defeated: boolean; success: boolean;
    mode?: 'walk' | 'drive';
    vehicleImpact?: 'deflected' | 'armor' | 'hull';
    mainGunBroken?: boolean;
    engineStopped?: boolean;
}
export const cueDuration = (cue: BattleCue): number => cue.kind === 'attack' ? cue.weapon === 'main' || cue.weapon === 'special' ? 1050 : 850 : cue.kind === 'splash' ? 320 : 600;
export const cueImpact = (cue: BattleCue): number => cue.kind === 'attack' ? 300
    : cue.kind === 'guard' || cue.kind === 'flee' || cue.kind === 'splash' ? 0 : 260;
export const ENCOUNTER_FLASH_MS = 500;
export const BATTLE_ENTRY_MS = 1800;
export const BATTLE_INTRO_MS = ENCOUNTER_FLASH_MS + BATTLE_ENTRY_MS;
export const VICTORY_HOLD_MS = 1200;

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
        for (const event of events) if (event.type === 'BattleActionResolved' && event.data.battleId === this.battleId) {
            const d = event.data;
            this.queue.push({ kind: String(d.kind), actorId: String(d.actorId || HERO), targetId: String(d.targetId || HERO),
                weapon: String(d.weapon || ''), effect: String(d.effect || ''), text: String(d.text || ''), miss: !!d.miss, damage: Number(d.damage || 0),
                hpDamage: Number(d.hpDamage || 0), spDamage: Number(d.spDamage || 0),
                hp: typeof d.hp === 'number' ? d.hp : undefined, sp: typeof d.sp === 'number' ? d.sp : undefined,
                targetHp: typeof d.targetHp === 'number' ? d.targetHp : undefined,
                mode: d.mode === 'walk' || d.mode === 'drive' ? d.mode : undefined,
                vehicleImpact: d.vehicleImpact === 'deflected' || d.vehicleImpact === 'armor' || d.vehicleImpact === 'hull' ? d.vehicleImpact : undefined,
                mainGunBroken: d.mainGunBroken === true, engineStopped: d.engineStopped === true,
                value: Number(d.value || 0), defeated: !!d.defeated, success: !!d.success });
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
                this.elapsed = 0; this.applied = false; this.caption = this.current.text;
                const sound = this.current.kind === 'attack' ? this.current.weapon === 'main' || this.current.weapon === 'special' ? 'cannon' : this.current.weapon === 'personal' || this.current.weapon === 'secondary' ? 'shot' : 'enemy'
                    : this.current.kind === 'guard' ? 'guard' : this.current.kind === 'flee' ? 'escape'
                    : this.current.kind === 'heal' || this.current.kind === 'repair' || this.current.kind === 'cleanse' ? 'heal' : '';
                if (sound) this.sounds.push(sound);
            }
            const cue = this.current, duration = cueDuration(cue), spent = Math.min(remaining, duration - this.elapsed);
            this.elapsed += spent; remaining -= spent;
            if (!this.applied && this.elapsed >= cueImpact(cue)) {
                this.applied = true;
                if (cue.text) this.records.push(cue.text);
                const memberId = cue.targetId in this.partyHp ? cue.targetId : cue.actorId in this.partyHp ? cue.actorId : HERO;
                if (cue.hp !== undefined) this.partyHp[memberId] = cue.hp;
                if (cue.sp !== undefined) this.partySp[memberId] = cue.sp;
                if (cue.mode !== undefined) this.partyMode[memberId] = cue.mode;
                this.hp = this.partyHp[HERO]; this.sp = this.partySp[HERO]; this.mode = this.partyMode[HERO];
                if (cue.targetHp !== undefined && !(cue.targetId in this.partyHp)) this.enemyHp[cue.targetId] = cue.targetHp;
                if (cue.kind === 'attack' && (!cue.miss || cue.weapon === 'main' || cue.weapon === 'special'))
                    this.sounds.push(cue.weapon === 'main' ? 'cannonImpact' : cue.weapon === 'special' ? 'impact' : cue.damage === 0 ? 'guard' : 'impact');
                if (cue.kind === 'splash' && !cue.miss) this.sounds.push('impact');
            }
            if (this.elapsed < duration) break;
            this.current = null;
            if (!this.queue.length && this.latest) {
                this.sync(this.latest);
                if (this.latest.battle?.phase === 'result') this.sounds.push(this.latest.battle.outcome === 'victory' ? 'victory' : this.latest.battle.outcome === 'defeat' ? 'defeat' : 'escape');
            }
            if (!remaining) break;
        }
    }
    skip(): void { this.resolveTimeline(); this.sounds = []; }
    takeSounds(): string[] {
        const values = this.sounds; this.sounds = [];
        return values.filter(name => name === 'encounter' ? this.encounterMusic ?? this.sound : this.sound);
    }
    private resolveWithoutAnimations(): void {
        this.resolveTimeline();
        // A simultaneous batch keeps a single audible cue instead of playing every action at once.
        const feedback = this.latest?.battle?.phase === 'result'
            ? this.sounds[this.sounds.length - 1] : this.sounds.find(sound => sound !== 'encounter');
        this.sounds = feedback ? [feedback] : [];
    }
    private resolveTimeline(): void {
        const held = this.resultElapsed;
        this.advance(60000);
        this.resultElapsed = held;
    }
    private sync(snapshot: ReadonlyData<Snapshot>): void {
        this.mode = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.driver!.mode;
        this.hp = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.actor!.hp;
        this.sp = activeVehicle(snapshot).vehicle!.sp;
        this.partyHp[HERO] = this.hp;
        this.partySp[HERO] = this.sp;
        this.partyMode[HERO] = this.mode;
        for (const id of snapshot.battle?.partyIds ?? []) {
            if (id === HERO) continue;
            const person = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
            if (!person?.actor || !person.driver) continue;
            const vehicle = person.driver.vehicleId
                ? snapshot.ecs.entities.find(e => e.components.identity?.persistentId === person.driver?.vehicleId)?.components.vehicle : undefined;
            this.partyHp[id] = person.actor.hp;
            this.partySp[id] = vehicle?.sp ?? 0;
            this.partyMode[id] = vehicle ? person.driver.mode : 'walk';
        }
        for (const e of snapshot.ecs.entities) if (e.components.battleUnit?.side === 'enemy') this.enemyHp[e.components.battleUnit.unitId] = e.components.battleUnit.hp;
    }
    private reset(): void {
        this.battleId = ''; this.current = null; this.queue = []; this.sounds = []; this.intro = 0; this.resultElapsed = 0; this.elapsed = 0;
        this.enemyHp = {}; this.partyHp = {}; this.partySp = {}; this.partyMode = {}; this.applied = false; this.caption = ''; this.records = [];
    }
}
