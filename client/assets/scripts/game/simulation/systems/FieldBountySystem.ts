import { chapterNpcsData } from '../../content/registries/chapter-npcs.generated';
import { interactionInReach } from '../../content/definitions/MapDefinition';
import type { MapDefinition, MapObject } from '../../content/definitions/MapDefinition';
import { bountyLine, chapterSpeech, fieldBountyReport, fieldBountySeen, HUNTER_OFFICE } from '../ChapterDialogue';
import { goldAfter, validGold } from '../ChapterServices';
import { INVENTORY } from '../contracts/Contracts';
import type { Components, Position } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';

export type FieldBountyCommand = { type: 'FieldBounty'; objectId: string; bountyId: string; action: 'notice' | 'report' };
export const fieldBounties = chapterNpcsData.fieldBounties;
type Bounty = typeof fieldBounties[number];
const seen = (id: string) => id + '.seen';
const bountyChance = 0.30;

export { fieldBountySeen };

export function encounterBounty(state: GameState, zoneId: string, draw: () => number): Bounty | undefined {
    if (!state.flags.R01_HOME) return;
    const available = fieldBounties.filter(bounty => bounty.mapId === state.map.mapId
        && bounty.zoneId === zoneId && fieldBountySeen(state.flags,bounty.id) && !state.rewards[bounty.id]);
    if (!available.length) return;

    // Give each active notice in this zone an equal share of one independent encounter roll.
    const roll = draw();
    if (roll >= bountyChance) return;
    return available[Math.min(available.length-1,Math.floor(roll/bountyChance*available.length))];
}

export function settleFieldBounty(state: GameState): string | undefined {
    const battle = state.battle;
    if (battle?.outcome !== 'victory' || !battle.bountyId || state.rewards[battle.bountyId]) return;
    const bounty = fieldBounties.find(candidate => candidate.id === battle.bountyId);
    if (!bounty) return;
    state.rewards[bounty.id] = 'pending';
    return bounty.label + '已讨伐。可到锈河公会领取赏金。';
}

export function prepareFieldBounty(state: GameState, map: MapDefinition, position: Position, driving: boolean,
    counter: MapObject | undefined, command: FieldBountyCommand): Bounty | string {
    if (!state.flags.R01_HOME || driving || map.parentTownId !== 'r01_town'
        || command.objectId !== HUNTER_OFFICE || counter?.id !== HUNTER_OFFICE || !interactionInReach(counter, position))
        return '请下车后到锈河公会柜台查看委托。';
    if (command.action !== 'notice' && command.action !== 'report') return '未知赏金业务。';
    const bounty = fieldBounties.find(candidate => candidate.id === command.bountyId);
    return bounty || '这项委托不存在。';
}

export function applyFieldBounty(ecs: World<Components>, state: GameState, bounty: Bounty,
    action: FieldBountyCommand['action'], emit: Emit): void {
    const status = state.rewards[bounty.id];
    let text: string;
    if (action === 'notice') {
        state.flags[seen(bounty.id)] = true;
        text = bounty.label + '　赏金 ' + bounty.payout + 'G。' + '出没地：' + bounty.areaName + '。' + bounty.hint;
    } else if (status === 'pending') {
        const id = requireEntity(ecs, INVENTORY, 'inventory'), bag = ecs.get(id, 'inventory');
        const balance = goldAfter(bag.money,bounty.payout);
        if (!validGold(balance)) {
            text = bountyLine('guild.full');
        } else {
            bag.money = balance;
            ecs.set(id, 'inventory', bag);
            state.rewards[bounty.id] = 'claimed';
            text = bounty.label + '已结案，支付 ' + bounty.payout + 'G。';
        }
    } else text = bounty.label + (status === 'claimed' ? '的赏金已领取。' : '目前没有可提交的战果。');
    const lines = [chapterSpeech('npc.r01.town.guild',text)];
    if (action==='notice') {
        const {line} = fieldBountyReport(state,bounty);
        lines.push(chapterSpeech('npc.r01.town.guild','这是'+line.speakerName+'捎来的口信。'),line);
    }
    emit('Interaction', { id: bounty.id, text }, {
        mapId: state.map.mapId, objectId: HUNTER_OFFICE, lines,
    });
}
