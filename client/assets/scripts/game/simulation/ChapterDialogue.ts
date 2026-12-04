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
    fieldBounties: readonly { id: string; mapId: string; zoneId: string; tableId: string; payout: number; label: string; areaName: string; hint: string }[];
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

export function bountyLine(id: string): string {
    return chapterLine(id, { payout: bounty.payout, route: bounty.route, collection: bounty.collection });
}

export function chapterSpeech(speakerId: string, text: string): SpeechLine {
    const { name: speakerName, portraitKey } = speakerId === HERO ? { name: '主角', portraitKey: 'speaker-hero' } : profiles[speakerId];
    const prefix = `${speakerName}：`;
    // Legacy text may already contain its label. The caller provides the speaker identity.
    return { kind: 'speech', speakerId, speakerName, portraitKey, text: text.startsWith(prefix) ? text.slice(prefix.length) : text };
}

export function chapterInteractionLines(id: string): readonly InteractionLine[] {
    return interactionLines[id].map(line => line.kind === 'speech' ? chapterSpeech(line.speakerId, line.text) : line);
}

export function inspectionImageKey(mapId: string, object: Pick<MapObject, 'id' | 'fieldAction'>): string {
    return inspectionVisuals[`${mapId}/${object.id}`]
        || (object.fieldAction === 'salvage' || object.fieldAction === 'foot-cache' ? 'object-supplies' : 'object-survey');
}

export function inspectObject(mapId: string, object: MapObject, text: string): InteractionPresentation {
    return { mapId, objectId: object.id, lines: [{ kind: 'inspect', imageKey: inspectionImageKey(mapId, object), objectName: object.label, text }] };
}

function npcId(mapId: string, objectId: string, area?: string): string | undefined {
    return placements[`${mapId}/${objectId}`] || (area ? placements[`${area}/${objectId}`] : undefined);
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

export function chapterConversationTopics(s: DialogueState, objectId: string, area: string | undefined,
    mode: TravelMode): InteractionTopic[] {
    const speaker = npcId(s.map.mapId, objectId, area);
    if (!speaker) return [];
    const requiresWalk = profiles[speaker].requiresWalk || (objectId === 'facility.r01.father' && s.flags.R01_WAKE);
    if (mode !== 'walk' && requiresWalk) return [];
    const topics: InteractionTopic[] = (dialogue[speaker]?.topics || []).map(topic => {
        const text = chapterLine(topic.alternateLineId && topic.requiresFlag && s.flags[topic.requiresFlag]
            ? topic.alternateLineId : topic.lineId);
        return { label: topic.label, text, presentation: { mapId: s.map.mapId, objectId, lines: [chapterSpeech(speaker, text)] } };
    });
    const topic = chapterBountyTopic(s, objectId, area);
    if (topic) topics.unshift(topic);
    return topics;
}

export function chapterJournalClue(s: DialogueState, id: string): ChapterClue | undefined {
    const clue = clues[id];
    if (!clue) return undefined;
    const visible = (clue.visibility === 'father-news' && s.flags.R01_FATHER_NEWS) ||
        (clue.visibility === 'bounty-notice' && s.flags.R01_BOUNTY_NOTICE);
    return visible ? clue : undefined;
}

export function scrapyardReport(s: DialogueState): string {
    return bountyLine(`scrapyard.${rivetjawStatus(s)}`);
}
