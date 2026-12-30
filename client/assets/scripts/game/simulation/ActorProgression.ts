import type { Components, PartyRole, ProfessionSkill, ProfessionXP } from './contracts/Contracts';

type Actor = Readonly<Components['actor']>;

export interface ActorAttributes {
    strength: number;
    vitality: number;
    speed: number;
    combatLevel: number;
    drivingLevel: number;
    repairLevel: number;
    drivingBonus: number;
    footBonus: number;
    fieldRepair: number;
}

const speedGrowth = (level: number): number => Math.floor((level - 1) / 6);
const experienceScale = 25;
export const hpPerLevel = 6;

export const fieldBreakRepairLevel = 8;
export const levelExperience = (level: number): number => experienceScale * (level - 1) * level;
// Some older recruits only have a starting level. Keep their level and give them
// the corresponding XP floor, without applying a second HP increase on load.
export const actorExperience = (actor: Actor): number =>
    Math.max(levelExperience(actor.level), actor.experience ?? 0);

export function experienceToNextLevel(actor: Actor): number {
    return Math.max(0,levelExperience(actor.level+1) - actorExperience(actor));
}

export const professions = { driver:'驾驶员', mechanic:'机械师', fighter:'格斗家' } as const;
export const skillNames = { driving:'驾驶', repair:'维修', combat:'战斗' } as const;
export const professionSkills = ['driving','repair','combat'] as const;
export const primarySkill = (role?:PartyRole): ProfessionSkill =>
    role === 'mechanic' ? 'repair' : role === 'fighter' ? 'combat' : 'driving';
export const maxSkillLevel = 99;
export const skillThreshold = (rank:number):number => 2*(rank-1)*rank;
const maxSkillXP = skillThreshold(maxSkillLevel);
export const skillRank = (xp:number):number => Math.min(maxSkillLevel,Math.floor((1+Math.sqrt(1+2*xp))/2));

export function startingProficiency(role?:PartyRole): ProfessionXP {
    return role==='mechanic' ? {driving:skillThreshold(3),repair:skillThreshold(3),combat:0}
        : role==='fighter' ? {driving:0,repair:0,combat:skillThreshold(6)}
        : {driving:skillThreshold(4),repair:0,combat:skillThreshold(2)};
}

/** Preserve the displayed ranks of pre-proficiency saves exactly once at import. */
export function restoredProficiency(actor:Actor, role?:PartyRole): ProfessionXP {
    const xp=actor.proficiency;
    if (xp!==undefined) {
        if (!xp || typeof xp!=='object' || Array.isArray(xp) || Object.keys(xp).length!==professionSkills.length
            || professionSkills.some(key=>!Number.isSafeInteger(xp[key]) || xp[key]<0 || xp[key]>maxSkillXP))
            throw new Error('Invalid profession experience');
        return xp;
    }
    const previousRank=(level:number)=>skillThreshold(Math.min(maxSkillLevel,level));
    return {
        driving:previousRank(actor.level+actor.drivingTalent+(role ? 0 : Math.ceil(actor.level/2))),
        repair:previousRank(role==='mechanic'?actor.level+2:1+Math.floor((actor.level-1)/3)),
        combat:previousRank(actor.level+actor.footTalent+(role==='fighter'?Math.ceil(actor.level/2):0)),
    };
}

export function skillProgress(xp:number) {
    const rank=skillRank(xp), floor=skillThreshold(rank);
    return { rank, current:xp-floor, needed:rank===maxSkillLevel ? 0 : skillThreshold(rank+1)-floor };
}

/** Proficiency never grants character experience or HP. Returns the actual gain after the cap. */
export function trainSkill(actor:Components['actor'],role:PartyRole|undefined,skill:ProfessionSkill,points:number):number {
    const xp=actor.proficiency ?? startingProficiency(role);
    const gain=Math.min(maxSkillXP-xp[skill],points);
    actor.proficiency={...xp,[skill]:xp[skill]+gain};
    return gain;
}

export function actorAttributes(actor: Actor, role?: PartyRole): ActorAttributes {
    const xp=actor.proficiency ?? startingProficiency(role);
    const drivingLevel=skillRank(xp.driving), repairLevel=skillRank(xp.repair), combatLevel=skillRank(xp.combat);
    return {
        strength: actor.level + combatLevel - 1,
        vitality: actor.level,
        speed: 11 + actor.footTalent + speedGrowth(actor.level),
        combatLevel, drivingLevel, repairLevel,
        drivingBonus: role ? Math.min(role==='mechanic' ? 25 : 18,drivingLevel) : Math.min(50,drivingLevel+6),
        footBonus: role==='fighter' ? Math.min(50,6+2*combatLevel) : 0,
        fieldRepair: role==='mechanic' ? 8+2*repairLevel : 0,
    };
}

export function actorInitiative(actor: Actor, driving: boolean): number {
    return driving ? 8 + actor.drivingTalent + speedGrowth(actor.level) : actorAttributes(actor).speed;
}

export function advanceExperience(actor: Components['actor'], experience: number): number {
    const previous = actor.level;
    actor.experience = actorExperience(actor) + experience;
    // Total experience to reach level n is 25 * (n - 1) * n.
    actor.level = Math.max(previous, Math.floor((1 + Math.sqrt(1 + 4 * actor.experience / experienceScale)) / 2));
    const growth = hpPerLevel * (actor.level - previous);
    actor.maxHp += growth;
    actor.hp += growth;
    return actor.level - previous;
}
