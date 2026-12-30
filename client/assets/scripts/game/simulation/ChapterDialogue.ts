import { fieldContainer } from '../content/definitions/MapDefinition';
import type { MapObject, TravelMode } from '../content/definitions/MapDefinition';
import { chapterNpcsData } from '../content/registries/chapter-npcs.generated';
import type { InteractionLine, InteractionPresentation, InteractionTopic, Snapshot } from './contracts/Contracts';
import { HERO } from './contracts/Contracts';
import type { ReadonlyData } from './ecs/World';
import { freeze } from './ecs/World';

type DialogueState = ReadonlyData<Pick<Snapshot, 'flags' | 'map' | 'mapChanges' | 'rewards'>>;
type BountyStatus = 'before-home' | 'wanted' | 'pending' | 'claimed';
type SpeechLine = Extract<InteractionLine, { kind: 'speech' }>;
type AuthoredTurn = Omit<SpeechLine, 'speakerName' | 'portraitKey'> | Extract<InteractionLine, { kind: 'narration' }>;

interface NpcProfile {
    name: string;
    role: string;
    personalityId: string;
    portraitKey: string;
    requiresWalk?: boolean;
}

interface NpcTopic {
    id: string;
    label: string;
    lineId: string;
    alternateLineId?: string;
    requiresFlag?: string;
}

interface NpcDialogue {
    greeting?: string;
    clue?: string;
    aftermath?: string;
    topics?: readonly NpcTopic[];
}

interface ChapterClue {
    title: string;
    summary: string;
    targetId?: string;
    visibility: 'father-news' | 'bounty-notice' | 'heard';
    sources: ReadonlyArray<{ npcId: string; lineId: string; trigger: 'encounter' | 'notice' | 'ask-bounty' }>;
}

type BountyPhase = 'rumor' | 'tracking' | 'pending' | 'aftermath';

export interface FieldBounty {
    id: string; mapId: string; zoneId: string; tableId: string; payout: number;
    label: string; areaName: string; hint: string;
    report: { npcId: string; questions: Record<BountyPhase,string> } & Record<BountyPhase,string>;
    radio?: { objectId:string; calls:Record<BountyPhase,{observation:string; question:string; answer:string}> };
}

export interface ChapterNpcContent {
    profiles: Readonly<Record<string, NpcProfile>>;
    personalities: Readonly<Record<string, { traits: readonly string[]; voice: string }>>;
    placements: Readonly<Record<string, string>>;
    lines: Readonly<Record<string, string>>;
    dialogue: Readonly<Record<string, NpcDialogue>>;
    clues: Readonly<Record<string, ChapterClue>>;
    interactionLines: Readonly<Record<string, readonly AuthoredTurn[]>>;
    inspectionVisuals: Readonly<Record<string, string>>;
    bounty: { id: string; objectId: string; payout: number; route: string; collection: string; landmarkId: string };
    fieldBounties: readonly FieldBounty[];
}

const { profiles, placements, lines, dialogue, clues, bounty, interactionLines, inspectionVisuals } = freeze(chapterNpcsData);

export const SCRAPYARD_LANDMARK = bounty.landmarkId;
export const RIVETJAW_ROUTE = bounty.route;
export const RIVETJAW_COLLECTION = bounty.collection;
export const RIVETJAW_NOTICE = 'notice.r01.rivetjaw';
export const HUNTER_OFFICE = 'facility.r01.guild';

export function chapterLine(id: string, values: Record<string, string | number> = {}): string {
    const text = lines[id];
    if (typeof text !== 'string') throw new Error(`Unknown chapter dialogue line ${id}`);
    return text.replace(/\{([a-z][a-zA-Z]*)\}/g, (_match, key: string) => {
        const value = values[key];
        if (value === undefined) throw new Error(`Missing ${key} for chapter dialogue line ${id}`);
        return String(value);
    });
}

export function chapterObjectLabel(flags: DialogueState['flags'], object: Pick<MapObject,'id' | 'label' | 'fieldAction' | 'buried' | 'flag'>): string {
    if (flags[object.flag ?? object.id]) {
        const kind = fieldContainer(object);
        if (kind) return kind === 'cabinet' ? '空柜' : '空箱';
    }
    if (flags.R01_HUNTER_START) {
        if (object.id === 'story.r01.townsperson') return chapterLine('hunter.field.recycler');
        if (object.id === 'chapter.r01.notebook') return chapterLine('hunter.field.notebook-title');
    }
    return object.label;
}

const hunterInspections: Record<string,string> = {
    'site.r01.photo': 'hunter.field.photo',
    'direction.r01.south': 'hunter.field.south',
    'chapter.r01.notebook': 'hunter.field.notebook',
    'chapter.r01.power': 'hunter.field.power',
    'chapter.r01.lift_return': 'hunter.field.descent',
    'chapter.r01.accident': 'hunter.field.window',
    'chapter.r01.toolbag': 'hunter.field.toolbag',
    'chapter.r01.record': 'hunter.field.record',
};

/** Use the same authored variant for stepping on a trigger and investigating it by hand. */
export function chapterFieldObject(flags: DialogueState['flags'], object: MapObject): MapObject {
    if (object.id === 'chapter.r01.plans') {
        const clue = chapterLine('factory.plans.bay');
        return { ...object, text: (object.text ?? '') + clue, repeatText: clue };
    }
    if (!flags.R01_HUNTER_START && flags.R01_TRANSFER_OPEN && object.id === 'chapter.r01.tank_terminal')
        return { ...object, repeatText: chapterLine('lab.terminal.open') };
    if (!flags.R01_HUNTER_START) return object;
    if (object.id === 'chapter.r01.tank_terminal') return { ...object, repeatText: chapterLine('hunter.field.terminal') };
    const line = hunterInspections[object.id];
    if (!line) return object;
    return { ...object, label: chapterObjectLabel(flags, object), text: chapterLine(line),
        ...(object.id === 'chapter.r01.accident' && { requiresFlag: 'R01_POWER' }) };
}

export function bountyLine(id: string): string {
    return chapterLine(id, { payout: bounty.payout, route: bounty.route, collection: bounty.collection });
}

export function chapterSpeech(speakerId: string, text: string, heroName?: string): SpeechLine {
    const { name: speakerName, portraitKey } = speakerId === HERO ? { name: '主角', portraitKey: 'speaker-hero' } : profiles[speakerId];
    const prefix = `${speakerName}：`;
    // Legacy text may already contain its label. The caller provides the speaker identity.
    return { kind: 'speech', speakerId, speakerName: speakerId === HERO && heroName ? heroName : speakerName,
        portraitKey, text: text.startsWith(prefix) ? text.slice(prefix.length) : text };
}

export function chapterInteractionLines(id: string, heroName: string | undefined): readonly InteractionLine[] {
    return interactionLines[id].map(line => line.kind === 'speech' ? chapterSpeech(line.speakerId, line.text, heroName) : line);
}

export function inspectionImageKey(mapId: string, object: Pick<MapObject, 'id' | 'fieldAction'>): string {
    return inspectionVisuals[`${mapId}/${object.id}`]
        || (object.fieldAction === 'chest' || object.fieldAction === 'salvage' || object.fieldAction === 'foot-cache' ? 'object-supplies' : 'object-survey');
}

export function inspectObject(mapId: string, object: MapObject, text: string): InteractionPresentation {
    return { mapId, objectId: object.id, lines: [{ kind: 'inspect', imageKey: inspectionImageKey(mapId, object), objectName: object.label, text }] };
}

function npcId(mapId: string, objectId: string, area?: string): string | undefined {
    return placements[`${mapId}/${objectId}`] || (area ? placements[`${area}/${objectId}`] : undefined);
}

/** Look up the authored location, including rooms where the same counter ID serves several towns. */
export function chapterNpcPlace(speaker: string) {
    const location = Object.keys(placements).find(key=>placements[key]===speaker);
    if (!location) return;
    const [mapId,objectId] = location.split('/');
    return {mapId,objectId};
}

export function chapterNpcProfile(mapId: string, objectId: string, area?: string): NpcProfile | undefined {
    const id = npcId(mapId, objectId, area);
    return id ? profiles[id] : undefined;
}

export function rivetjawStatus(s: DialogueState): BountyStatus {
    if (!s.flags.R01_HOME) return 'before-home';
    const status = s.rewards[bounty.id];
    if (status === 'claimed' || status === 'pending') return status;
    // Older saves can record the defeated object without the pending reward.
    return s.mapChanges.r01_world?.resolvedIds.includes(bounty.objectId) ? 'pending' : 'wanted';
}

export function chapterGreeting(s: DialogueState, objectId: string, area?: string): SpeechLine | undefined {
    const speaker = npcId(s.map.mapId, objectId, area);
    const greeting = speaker && dialogue[speaker]?.greeting;
    return speaker && greeting ? chapterSpeech(speaker, chapterLine(greeting)) : undefined;
}

export function chapterBountyTopic(s: DialogueState, objectId: string, area?: string): InteractionTopic | undefined {
    const speaker = npcId(s.map.mapId, objectId, area);
    if (!speaker) return undefined;
    const authored = dialogue[speaker];
    const status = rivetjawStatus(s);
    // The exporter derives the speaker's clue line from npc-clue-sources.tsv.
    if (!authored?.clue || status === 'before-home') return undefined;
    const label = chapterLine(`bounty.label.${status}`);
    const lineId = status === 'wanted' ? authored.clue : status === 'pending' ? 'bounty.pending' : authored.aftermath ?? 'bounty.aftermath';
    const line = chapterSpeech(speaker, bountyLine(lineId));
    return { label, text: `${line.speakerName}：${line.text}`,
        presentation: { mapId: s.map.mapId, objectId, lines: [line] } };
}

export function fieldBountySeen(flags: Readonly<Record<string,boolean>>, id: string): boolean {
    return !!flags[id+'.seen'];
}

function fieldBountyPhase(s: Pick<DialogueState,'flags'|'rewards'>, target: FieldBounty): BountyPhase {
    const status = s.rewards[target.id];
    return status === 'claimed' ? 'aftermath' : status === 'pending' ? 'pending'
        : fieldBountySeen(s.flags,target.id) ? 'tracking' : 'rumor';
}

/** Ask the same witness before and after a hunt without accepting or settling the notice. */
export function fieldBountyReport(s: Pick<DialogueState,'flags'|'rewards'>, target: FieldBounty) {
    const phase = fieldBountyPhase(s,target);
    const label = {rumor:'打听',tracking:'追查',pending:'报捷',aftermath:'近况'}[phase] + ' · ' + target.label;
    const line = {...chapterSpeech(target.report.npcId,target.report[phase]),bountyId:target.id};
    return {label,question:target.report.questions[phase],line};
}

export function fieldRadioFlag(bountyId: string): string {
    return bountyId+'.radio';
}

/** The entrance posts both reports. Each radio connects only to that area's witness. */
export function huntingGroundBoard(s: DialogueState & Pick<Snapshot,'heroName'>, object: MapObject):
    { presentation: InteractionPresentation; recordCall?: string } | undefined {
    if (!s.flags.R01_HOME || object.kind !== 'direction') return;
    const targets = chapterNpcsData.fieldBounties.filter(b=>b.mapId===s.map.mapId);
    if (!targets.length) return;
    const description = object.text || object.label;
    const local = targets.find(b=>b.radio?.objectId===object.id);
    if (local?.radio) {
        const phase = fieldBountyPhase(s,local);
        const call = local.radio.calls[phase];
        const answer = {...chapterSpeech(local.report.npcId,call.answer),bountyId:local.id};
        const link = chapterLine('field.radio.link',{speaker:answer.speakerName});
        const intro = inspectObject(s.map.mapId,object,call.observation+'\n'+link);
        return {
            presentation: {...intro,lines:[...intro.lines,chapterSpeech(HERO,call.question,s.heroName),answer]},
            recordCall: phase==='tracking' ? fieldRadioFlag(local.id) : undefined,
        };
    }
    if (!object.id.endsWith('.guide')) return;
    const hint = targets.some(target=>target.radio) ? '\n'+chapterLine('field.radio.hint') : '';
    const intro = inspectObject(s.map.mapId,object,description+hint);
    const lines: InteractionLine[] = [...intro.lines];
    for (const target of targets) {
        const {line} = fieldBountyReport(s,target);
        const status = {rumor:'未看榜',tracking:'追查中',pending:'待领赏',aftermath:'已结案'}[fieldBountyPhase(s,target)];
        lines.push({kind:'narration',text:target.label+'　'+target.payout+'G　'+status+'\n'+line.speakerName+'留下的口信'});
        lines.push(line);
    }
    return {presentation:{...intro,lines}};
}

export function chapterTalkRequiresWalk(s: Pick<DialogueState,'map'|'flags'>, objectId: string, area?: string): boolean {
    if (objectId==='facility.r01.father' && (s.flags.R01_WAKE || s.flags.R01_HUNTER_START)) return true;
    return !!chapterNpcProfile(s.map.mapId,objectId,area)?.requiresWalk;
}

export function chapterConversationTopics(s: DialogueState & Pick<Snapshot,'heroName'>, objectId: string,
    area: string | undefined, mode: TravelMode): InteractionTopic[] {
    const speaker = npcId(s.map.mapId, objectId, area);
    if (!speaker) return [];
    if (mode !== 'walk' && chapterTalkRequiresWalk(s,objectId,area)) return [];
    const topics: InteractionTopic[] = (dialogue[speaker]?.topics || []).map(topic => {
        const rescueLine = s.flags.GRAVEL_AWAKE && (
            topic.lineId === 'npc.r11.radio.voice' ? 'gravel.radio.awake' :
            topic.lineId === 'npc.r12.scholar.wei' ? 'gravel.scholar.awake' : undefined);
        const text = chapterLine(rescueLine || (topic.alternateLineId && topic.requiresFlag && s.flags[topic.requiresFlag]
            ? topic.alternateLineId : topic.lineId));
        return { label: topic.label, text, presentation: { mapId: s.map.mapId, objectId, lines: [chapterSpeech(speaker, text)] } };
    });
    const topic = chapterBountyTopic(s, objectId, area);
    if (topic) topics.unshift(topic);
    if (s.flags.R01_HOME) for (const target of chapterNpcsData.fieldBounties) {
        if (target.report.npcId!==speaker) continue;
        // At the counter the hunter speaks first. Posted reports remain a single witness quotation.
        const {label,question,line} = fieldBountyReport(s,target);
        const hunter = chapterSpeech(HERO,question,s.heroName);
        topics.push({label,text:hunter.speakerName+'：'+hunter.text+'\n'+line.speakerName+'：'+line.text,
            presentation:{mapId:s.map.mapId,objectId,lines:[hunter,line]}});
    }
    return topics;
}

export function chapterJournalClue(s: DialogueState, id: string): ChapterClue | undefined {
    const clue = clues[id];
    if (!clue) return undefined;
    const visible = (clue.visibility === 'father-news' && s.flags.R01_FATHER_NEWS && !s.flags.R01_HUNTER_START) ||
        (clue.visibility === 'bounty-notice' && s.flags.R01_BOUNTY_NOTICE);
    return visible ? clue : undefined;
}

export function scrapyardReport(s: DialogueState): string {
    return bountyLine(`scrapyard.${rivetjawStatus(s)}`);
}
