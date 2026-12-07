import type { Components, PartyRole } from './contracts/Contracts';

type Actor = Readonly<Components['actor']>;

export interface ActorAttributes {
    strength: number;
    vitality: number;
    speed: number;
    combatLevel: number;
    drivingLevel: number;
    repairLevel: number;
}

const speedGrowth = (level: number): number => Math.floor((level - 1) / 6);
const experienceScale = 25;

export function experienceToNextLevel(actor: Actor): number {
    return Math.max(0, experienceScale * actor.level * (actor.level + 1) - (actor.experience ?? 0));
}

/** Derived from saved experience level and profession talents so older characters grow identically. */
export function actorAttributes(actor: Actor, role?: PartyRole): ActorAttributes {
    const combatLevel = actor.level + actor.footTalent;
    return {
        strength: actor.level + combatLevel - 1,
        vitality: actor.level,
        speed: 11 + actor.footTalent + speedGrowth(actor.level),
        combatLevel,
        drivingLevel: actor.level + actor.drivingTalent,
        repairLevel: role === 'mechanic' ? actor.level + 2 : 1 + Math.floor((actor.level - 1) / 3),
    };
}

export function actorInitiative(actor: Actor, driving: boolean): number {
    const attributes = actorAttributes(actor);
    return driving ? 8 + attributes.drivingLevel - actor.level + speedGrowth(actor.level) : attributes.speed;
}

export function advanceExperience(actor: Components['actor'], experience: number): number {
    const previous = actor.level;
    actor.experience = (actor.experience || 0) + experience;
    // Total experience to reach level n is 25 * (n - 1) * n.
    actor.level = Math.max(previous, Math.floor((1 + Math.sqrt(1 + 4 * actor.experience / experienceScale)) / 2));
    const growth = 6 * (actor.level - previous);
    actor.maxHp += growth;
    actor.hp += growth;
    return actor.level - previous;
}
