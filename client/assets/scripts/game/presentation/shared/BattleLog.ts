import { southernContract } from '../../content/definitions/BattleDefinition';
import { battleBounty, enemies, encounterTables, RIVETJAW_BOUNTY } from '../../content/definitions/BattleDefinition';
import { bountyLine, fieldBountyReport, fieldBountySeen, fieldRadioFlag } from '../../simulation/ChapterDialogue';
import { fieldBounties } from '../../simulation/systems/FieldBountySystem';
import { announcedAttack, enemyGroups, enemyLabel } from './BattleTargets';
import { battleMember } from './BattleMenu';
import { HERO } from '../../simulation/contracts/Contracts';
import { actorAttributes, experienceToNextLevel, fieldBreakRepairLevel, hpPerLevel, professions, professionSkills,
    skillNames, skillProgress, skillRank, startingProficiency } from '../../simulation/ActorProgression';
import { describeItem } from '../../simulation/ChapterServices';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { chapterItems, chapterSpecialShells } from '../../content/definitions/ChapterItems';
import { planVehicleShot, vehicleAmmoCapacity, vehicleName, vehicleSpecialAmmoCapacity } from '../../simulation/systems/VehicleSystem';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { BattleCue, BattlePlayback } from './BattlePlayback';

const actionTitles: Record<string, string> = {
    main: '主炮', secondary: '副炮', special: 'S-E', personal: '个人攻击', attack: '攻击',
    guard: '防御', aim: '蓄力', disabled: '无法行动', splash: '追加命中', corrode: '酸蚀', burn: '灼伤',
    flee: '逃跑', heal: '恢复', repair: '紧急抢修', board: '上车',
    swapDrivers: '换驾', disembark: '下车', cleanse: '解除酸蚀',
};

function actionOutcome(cue: BattleCue): string {
    if (cue.kind==='snare') return cue.snareResult==='blocked' ? '防御成功' : cue.snareResult==='latched'
        ? '本回合车载武器被锁' : cue.snareResult==='missed' ? '落空' : '';
    if (cue.miss) return '未命中';
    if (cue.vehicleImpact === 'deflected') return '装甲挡住了攻击';
    if (cue.kind === 'flee') return cue.success ? '成功脱离' : '逃跑失败';
    if (cue.kind === 'heal') return 'HP +' + cue.value;
    if (cue.kind === 'repair') return 'SP +' + cue.value;
    if (cue.kind === 'cleanse') return cue.effect==='extinguishVehicle' ? '本车火势已扑灭' : cue.effect==='extinguish' ? '火已扑灭'
        : cue.effect==='cureParalysis' ? '麻痹已解除' : '酸蚀已解除';
    if (cue.kind === 'support') return cue.effect==='smoke' ? '烟雾掩护'
        : (cue.effect==='stimulant' ? '本战威力 +' : '威力 +')+cue.value+'%';
    if (cue.kind === 'summon') {
        const name = enemies[cue.effect]?.name ?? '援军';
        const activity = cue.effect === 'broodling' ? '护住母虫'
            : cue.effect === 'dispatcher_car' ? '从侧线驶入' : '加入战斗';
        return `${name} ×${cue.value}　${activity}`;
    }
    const losses = [cue.spDamage > 0 ? 'SP −' + cue.spDamage : '', cue.hpDamage > 0 ? 'HP −' + cue.hpDamage : ''];
    if (losses.some(Boolean)) return losses.filter(Boolean).join('　');
    if (cue.kind === 'attack' || cue.kind === 'splash' || cue.kind === 'burn') return (cue.defeated ? '击破　' : '') + cue.damage + ' 伤害';
    return '';
}

/** Resolve names before the hit, but never use the committed turn to predict its outcome. */
export function battleActionReadout(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback) {
    const cue = playback.current;
    if (!cue) return;
    const unitName = (id: string) => snapshot.ecs.entities.find(e => e.components.battleUnit?.unitId === id)?.components.battleUnit?.name ?? '';
    const actor = cue.effect === 'vehicleBurn' ? cue.targetName || unitName(cue.targetId)
        : cue.kind === 'corrode' ? unitName(cue.targetId) : cue.actorName || unitName(cue.actorId);
    const targeted = cue.kind === 'swapDrivers' || cue.kind === 'attack' || cue.kind === 'splash' || (cue.kind === 'snare' && cue.targetId !== cue.actorId)
        || (['heal','repair','cleanse','support'].includes(cue.kind) && cue.targetId !== cue.actorId);
    const target = targeted ? cue.targetName || unitName(cue.targetId) : '';
    // The event identifies the firing vehicle's equipment, even after a swap or dismount.
    const id = cue.mainGunId || cue.auxiliaryId || cue.personalWeaponId;
    const weapon = id ? chapterItems[id]?.name : undefined;
    const name = cue.shellId && weapon && cue.actionName ? weapon + '·' + cue.actionName : cue.actionName || weapon;
    const action = cue.kind === 'splash'
        ? (id && name ? '追加·' + (cue.actionName || name) : actionTitles.splash)
        : name || actionTitles[cue.weapon] || actionTitles[cue.kind] || '行动';
    const prefix = cue.kind === 'swapDrivers' ? '↔ ' : '→ ';
    return { actor, action, target: target ? prefix + target : '', outcome: playback.impacted ? actionOutcome(cue) : '' };
}

export interface EnemyBriefing {
    id: string;
    name: string;
    wanted: boolean;
    body: string;
    pages: {tab:'行动'|'口信'|'通话'|'弹种'|'回收'; title:string; text:string; shellId?:string}[];
}

/** One entry for each living opponent. Never inspect the pending playback queue or roll a move. */
export function enemyBriefings(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback): EnemyBriefing[] {
    const battle=snapshot.battle;
    if (!battle || battle.phase!=='command' || playback.busy || playback.battleId!==battle.id) return [];
    const notice=battleBounty(battle.bountyId,battle.sourceObjectId);
    const wantedId=notice && encounterTables[notice.tableId][0].enemies[0];
    const contract=notice && fieldBounties.find(b=>b.id===notice.id);
    const groups=enemyGroups(snapshot);
    const member=battleMember(snapshot);
    const vehicle=member.person.driver?.mode==='drive' ? member.transport?.vehicle : undefined;
    return snapshot.ecs.entities.flatMap(({components:{battleUnit:unit}})=>{
        if (!unit || unit.side!=='enemy' || unit.hp<=0 || unit.battleId!==battle.id) return [];
        const group=groups.find(g=>g.unitIds.includes(unit.unitId))!;
        const name=enemyLabel(group,unit.unitId);
        const wanted=unit.definitionId===wantedId;
        const kind=enemies[unit.definitionId]?.bodyKind ?? 'organic';
        const body=kind==='mechanical' ? '机械' : '生物';
        const shell=chapterSpecialShells.find(s=>s.effectiveAgainst===kind);
        const windup=announcedAttack(unit,battle.round,snapshot);
        const condition=unit.sleepActions ? '沉睡' : unit.disrupted ? '受干扰' : unit.guarding ? '防御中' : '';
        const state=[condition,windup ? '预警　'+windup : ''].filter(Boolean).join('　');
        const actions=playback.enemyActions.get(unit.unitId) ?? [];
        const log=actions.map(cue=>{
            const action=cue.actionName || actionTitles[cue.kind];
            const target=(cue.kind==='attack' || cue.kind==='snare') && cue.targetName ? ' → '+cue.targetName : '';
            const outcome=cue.kind==='attack' || cue.kind==='snare' ? '　'+actionOutcome(cue) : '';
            return '第 '+cue.round+' 回合　'+action+target+outcome;
        }).join('\n') || enemies[unit.definitionId]?.tactic || '尚未行动。';
        const pages:EnemyBriefing['pages']=[{tab:'行动',title:state || (!actions.length && enemies[unit.definitionId]?.tactic ? '作战提示' : '最近行动'),text:log}];
        if (wanted && contract && fieldBountySeen(snapshot.flags,contract.id)) {
            const {line}=fieldBountyReport(snapshot,contract);
            pages.push({tab:'口信',title:line.speakerName,text:line.text});
            if (contract.radio && snapshot.flags[fieldRadioFlag(contract.id)]) {
                const call=contract.radio.calls.tracking;
                pages.push({tab:'通话',title:line.speakerName,text:'「'+call.question+'」\n'+call.answer});
            }
        } else if (wanted && notice?.id===RIVETJAW_BOUNTY && snapshot.flags.R01_BOUNTY_NOTICE) {
            pages.push({tab:'口信',title:'锈河猎人公会',text:bountyLine('npc.r01.town.guild.clue')});
        }
        if (shell) {
            const shot=vehicle && planVehicleShot(vehicle,'main',shell);
            const stock=shot ? '余弹 '+shot.remaining+' 发' : '步战中';
            const reason=!shot ? '上车后才能用主炮发射。' : shot.reason==='无弹'
                ? '当前战车未装填这种炮弹。' : shot.error ?? '瞄准后确认开火，也可在「炮弹」中选。';
            const source=vehicle ? vehicleName(vehicle) : member.name;
            pages.push({tab:'弹种',title:shell.name+'　'+stock,text:shell.detail+'\n'+source+'　'+reason,
                ...(shot && !shot.error && {shellId:shell.id})});
        }
        const salvage = chapterProgress.enemySalvage[unit.definitionId];
        if (salvage && battle.source === 'random' && !battle.bountyId) {
            const item = chapterItems[salvage];
            pages.push({tab:'回收',title:'人物道具　'+item.name+'　可卖 '+item.sell+'G',
                text:'胜利后有机会找到'+item.name+'，整场最多一件。\n'+describeItem(salvage)});
        }
        return [{id:unit.unitId,name,wanted,body,pages}];
    });
}

/** Completed presentation cues only; a newly opened battle has no action records. */
export function battleLog(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback, _targetId = ''): string {
    const battle = snapshot.battle; if (!battle) return '';
    // Keep the whole space for rewards, missed drops and level-ups. The action
    // history remains available in the paged report, including the final hit.
    if (!playback.busy && battle.phase === 'result') return battle.log[battle.log.length - 1] ?? '';
    return playback.records.slice(-3).filter(Boolean).join('\n');
}

export interface MemberGrowth {
    heading: string;
    level: string;
    promotions: string;
    rows: { values: string[]; improved: boolean; practiced?: boolean }[];
}

export interface BattleReport {
    title: string;
    money: string;
    growth: string;
    memberGrowth: MemberGrowth[];
    lines: string[];
    pages: string[];
    journalPages: string[];
}

function vehicleReport(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback): string[] {
    const change = (before: number, after: number) => before === after ? String(after) : before+'→'+after;
    return Array.from(playback.deployed, ([id,start]) => {
        const car = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components.vehicle;
        if (!car) return '';
        const state = [vehicleName(car), `SP ${change(start.sp,car.sp)}/${car.maxSp}`];
        if (car.mainGun) state.push(`主炮 ${change(start.main,car.ammo)}/${vehicleAmmoCapacity(car)}`);
        if (car.special) state.push(`S-E ${change(start.special,car.specialAmmo ?? 0)}/${vehicleSpecialAmmoCapacity(car)}`);
        const shells = chapterSpecialShells.flatMap(shell => {
            const before = start.shells[shell.id] ?? 0, after = car.loadedShells?.[shell.id] ?? 0;
            return before || after ? [shell.name+' '+change(before,after)] : [];
        });
        return [state.join('　'),shells.join('　')].filter(Boolean).join('\n');
    }).filter(Boolean);
}

/** Materialize a report from completed actions only. The field journal keeps the text, not the world. */
export function completedBattleReport(snapshot: ReadonlyData<Snapshot>, playback: BattlePlayback): BattleReport | undefined {
    const battle = snapshot.battle;
    if (!battle?.outcome || battle.id !== playback.battleId || battle.phase !== 'result' || playback.busy) return;
    const outcome = { victory: '胜利', defeat: '战败', fled: '脱离' }[battle.outcome];
    const title = `${outcome}　${battle.round} 回合`;
    const wallet = snapshot.ecs.entities.find(e => e.components.inventory)?.components.inventory;
    const money = `持有金钱　${wallet?.money ?? 0} G`;
    const promotions: string[] = [];
    const memberGrowth: MemberGrowth[] = [];
    const members = (battle.partyIds ?? [HERO]).flatMap(id => {
        const member = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)?.components;
        if (!member?.actor) return [];
        const name = member.partyMember?.name ?? snapshot.heroName ?? '主角';
        const { level, hp, maxHp } = member.actor;
        const next = hp ? `升级还需 ${experienceToNextLevel(member.actor)} 经验` : '倒地';
        if (battle.outcome==='victory') {
            const role=member.partyMember?.role;
            const xp=member.actor.proficiency ?? startingProficiency(role);
            const stats=actorAttributes(member.actor,role);
            const previous=battle.levelsBeforeGain?.[id] ?? level;
            const increased=previous<level;
            const change=(before:number,after:number)=>before===after ? String(after) : before+'→'+after;
            const rankChanges:string[] = increased ? ['角色 '+level] : [];
            const character=['角色 Lv.'+change(previous,level),'HP上限 '+change(maxHp-hpPerLevel*(level-previous),maxHp)];
            const skills:string[]=[];
            const details=professionSkills.map(key=>{
                const earned=battle.practice?.[id]?.[key] ?? 0;
                const before=skillRank(xp[key]-earned), {rank,current,needed}=skillProgress(xp[key]);
                const ranks=change(before,rank);
                if (rank>before) rankChanges.push(skillNames[key]+' '+rank);
                const label = skillNames[key]+' Lv.'+ranks;
                const gain = earned ? '熟练度 +'+earned : '';
                if (gain) skills.push(label+'　'+gain);
                const effect=key==='driving' ? '车载攻击 +'+stats.drivingBonus+'%'
                    : key==='repair' && role==='mechanic' ? '抢修 '+stats.fieldRepair+' SP'+(rank>=fieldBreakRepairLevel ? '　可修大破' : '')
                    : key==='combat' && stats.footBonus ? '步战攻击 +'+stats.footBonus+'%' : '';
                const progress=needed ? current+'/'+needed : '已满级';
                const training=gain ? gain+'　'+progress : needed ? '熟练度 '+progress : progress;
                return {values:[label,training,effect],improved:rank>before,practiced:earned>0};
            });
            if (increased || skills.length) promotions.push(name+'　'+[increased ? character.join('　') : '',skills.join('\n')].filter(Boolean).join('\n'));
            memberGrowth.push({
                heading:name+' · '+professions[role ?? 'driver'],
                level:name+' Lv.'+level+'　'+next,
                promotions:rankChanges.join('　'),
                rows:[{values:[...character,hp ? '经验 +'+battle.experience : '倒地，未获经验'],improved:increased},...details],
            });
        }
        return [{ name, level, next, detail: `${name} Lv.${level}　HP ${hp}/${maxHp}　${next}` }];
    });
    const leader = members[0];
    const growth = leader ? `${leader.name} Lv.${leader.level}　${leader.next}` : '';
    const summary = battle.log[battle.log.length - 1];
    const cars = vehicleReport(snapshot,playback);
    const bounty = battleBounty(battle.bountyId,battle.sourceObjectId);
    // A report records the takedown, not the player's current claim status.
    const receipt = bounty && battle.outcome==='victory' && !snapshot.rewards[bounty.id]
        ? '讨伐　'+bounty.label+'　赏金 '+bounty.payout+'G '+(southernContract(battle.sourceObjectId)?.collection ?? '由锈河公会另付') : '';
    const lines = [summary, receipt, money, ...members.map(row => row.detail)].filter(Boolean);
    const journalPages = [lines.join('\n')];
    if (cars.length === 1 && members.length === 1) journalPages[0] += '\n\n'+cars[0];
    else if (cars.length) journalPages.push(cars.join('\n\n'));
    if (promotions.length) journalPages.push('成长记录\n'+promotions.join('\n\n'));
    lines.push(...cars,...promotions);
    const starts = new Map(Array.from(playback.roundStarts, ([round, index]) => [index, round]));
    const pages: string[] = [];
    let currentRound = 0;
    let actions: string[] = [];
    // Keep an entire battle out of a single Cocos text texture. A long round can
    // span several pages, with the round number repeated only on the new page.
    playback.records.forEach((text, i) => {
        const round = starts.get(i);
        if (round || actions.length === 3) {
            if (actions.length) pages.push(actions.join('\n'));
            actions = [];
        }
        if (round) currentRound = round;
        lines.push(round ? `第 ${round} 回合　${text}` : text);
        actions.push(!actions.length && currentRound ? `第 ${currentRound} 回合　${text}` : text);
    });
    if (actions.length) pages.push(actions.join('\n'));
    journalPages.push(...pages);
    if (!pages.length) pages.push(summary || title);
    return { title, money, growth, memberGrowth, lines, pages, journalPages };
}

interface LogLine { text: string; glyphs: string[]; shown: number }

/** Pace newly displayed battle lines and keep progress as older lines scroll out. */
export class BattleLogPacing {
    private text = '';
    private lines: LogLine[] = [];
    private rate = 0;
    get pending(): boolean { return this.lines.some(line => line.shown < line.glyphs.length); }
    get visible(): string {
        return this.lines.map(line => line.glyphs.slice(0, Math.floor(line.shown)).join('')).filter(Boolean).join('\n');
    }
    setSpeed(rate: number): void {
        this.rate = rate;
        if (!rate) this.reveal();
    }
    observe(text: string): void {
        if (text === this.text) return;
        this.text = text;
        const previous = this.lines.slice();
        this.lines = text ? text.split('\n').map(text => {
            const existing = previous.findIndex(line => line.text === text);
            if (existing >= 0) return previous.splice(existing, 1)[0];
            const glyphs = Array.from(text);
            return { text, glyphs, shown: this.rate ? 0 : glyphs.length };
        }) : [];
    }
    advance(seconds: number): void {
        let budget = seconds * this.rate;
        for (const line of this.lines) {
            const count = Math.min(budget, line.glyphs.length - line.shown);
            line.shown += count;
            budget -= count;
            if (budget <= 0) break;
        }
    }
    reveal(): void { for (const line of this.lines) line.shown = line.glyphs.length; }
}
