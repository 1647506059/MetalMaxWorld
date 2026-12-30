const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const phases = ['rumor','tracking','pending','aftermath'];
const columns = {
    personalities: ['id', 'traits', 'voice'],
    profiles: ['id', 'name', 'role', 'personalityId', 'requiresWalk', 'portraitKey'],
    placements: ['mapId', 'objectId', 'npcId'],
    dialogue: ['id', 'npcId', 'kind', 'text'],
    interactions: ['sequence', 'order', 'kind', 'speakerId', 'text'],
    topics: ['npcId', 'id', 'label', 'lineId', 'alternateLineId', 'requiresFlag'],
    clues: ['id', 'title', 'summary', 'targetId', 'visibility'],
    'clue-sources': ['clueId', 'npcId', 'lineId', 'trigger'],
    bounty: ['id', 'objectId', 'payout', 'landmarkId', 'routeClueId', 'collectionClueId'],
    'field-bounties': ['id', 'mapId', 'zoneId', 'tableId', 'payout', 'label', 'areaName', 'hint'],
    'field-radio': ['bountyId', 'objectId', 'phase', 'observation', 'question', 'answer'],
    'field-reports': ['bountyId', 'npcId', ...phases, ...phases.map(phase=>phase+'Question')],
};

const fixedLines = [
    'field.radio.hint', 'field.radio.link', 'guild.full',
    'townsperson.first', 'townsperson.after-home', 'townsperson.revisit',
    'father.before-news', 'father.drive', 'father.rest', 'father.home', 'father.home-vehicle',
    'father.homeless-vehicle', 'father.home-end', 'father.gun-mounted', 'father.gun-packed', 'father.gun-journal',
    'camp.drive', 'camp.shazhou.before-home',
    'guild.before-home', 'guild.claimed', 'guild.claimed-crew', 'guild.pending', 'guild.wanted',
    'scrapyard.before-home', 'scrapyard.wanted', 'scrapyard.pending', 'scrapyard.claimed',
    'bounty.label.wanted', 'bounty.label.pending', 'bounty.label.claimed', 'bounty.pending', 'bounty.aftermath',
    'bounty.journal.claimed', 'bounty.journal.pending', 'bounty.journal.wanted', 'bounty.journal.unseen',
    'bounty.objective.claimed', 'bounty.objective.wanted', 'bounty.objective.unseen', 'bounty.objective.guild',
    'companion.mechanic.joined', 'side.experiment.fighter',
];

const bountyPlaceholders = ['payout', 'route', 'collection'];
const fatherSearchClue = 'clue.r01.father_search';
const bountyRouteClue = 'clue.r01.rivetjaw.route';
const interactionSequences = ['townsperson.first', 'father.home', 'father.home-end', 'father.rest', 'father.gun-origin', 'side.north-relay',
    'side.lift-people','side.lift-people.return','side.lift-medicine','side.lift-medicine.return','side.cut-signal'];
const interactionArt = path.join(__dirname, '../assets/resources/gameplay/interaction');
const heroPortrait = 'speaker-hero';

function requireId(id, where) {
    if (!/^[a-z][a-z0-9_]*(?:[.-][a-z0-9_]+)+$/.test(id)) throw Error(where + ': invalid ID ' + id);
}

function requireText(text, field, where) {
    if (!text.trim()) throw Error(where + ': ' + field + ' must contain text');
}

function insert(record, key, value, where) {
    if (Object.hasOwn(record, key)) throw Error(where + ': duplicate key ' + key);
    record[key] = value;
}

function interactionImage(key, files, where) {
    const filename = key + '.png';
    if (!files.has(filename)) throw Error(where + ': missing interaction PNG ' + filename);
    const bytes = fs.readFileSync(path.join(interactionArt, filename));
    if (bytes.length < 33 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
        || bytes.toString('ascii', 12, 16) !== 'IHDR' || !bytes.readUInt32BE(16) || !bytes.readUInt32BE(20)) {
        throw Error(where + ': invalid interaction PNG ' + filename);
    }
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

function validatePlaceholders(text, id, kind, isBountyTopic, where) {
    const allowed = ['hunter.objective.board', 'hunter.journey.boarded', 'hunter.recycler-road'].includes(id) ? ['vehicle'] :
        ['lab.switch.received','field.cabinet.take','field.supply.take'].includes(id) ? ['items'] :
        ['lab.switch.full','field.cabinet.full'].includes(id) ? ['bin'] :
        id === 'field.supply.full' ? ['bin','slots'] :
        ['side.pump.full','side.pump.space'].includes(id) ? ['slots'] :
        id === 'field.radio.link' ? ['speaker'] :
        id === 'companion.mechanic.joined' ? ['repairLevel'] :
        id === 'father.home-vehicle' ? ['vehicle', 'sp', 'maxSp', 'ammo'] :
        (isBountyTopic || kind === 'aftermath' || /^(?:guild\.|scrapyard\.|bounty\.(?:journal\.|pending$|aftermath$))/.test(id))
            ? bountyPlaceholders : [];
    const withoutPlaceholders = text.replace(/\{([a-z][a-zA-Z]*)\}/g, (_match, key) => {
        if (!allowed.includes(key)) throw Error(where + ': unsupported dialogue placeholder ' + key);
        return '';
    });
    if (/[{}]/.test(withoutPlaceholders)) throw Error(where + ': malformed dialogue placeholder');
}

function compileChapterNpcTables({ readTable, maps }) {
    function rows(table) {
        const filename = 'npc-' + table + '.tsv';
        return readTable(filename, columns[table]).map(row => [row, filename + ':' + readTable.lineNumber(row)]);
    }

    const profiles = {}, personalities = {}, placements = {}, lines = {}, dialogue = {}, clues = {};
    const interactionLines = {}, inspectionVisuals = {};
    const mapList = Object.values(maps);
    const objectIds = new Set(mapList.flatMap(map => map.objects.map(object => object.id)));
    const placed = new Set();
    const lineOwners = new Map();
    const imageFiles = new Set(fs.readdirSync(interactionArt, { withFileTypes: true })
        .filter(entry => entry.isFile()).map(entry => entry.name));
    const portraitKeys = new Set([heroPortrait, 'speaker-npc']);
    const usedPortraits = new Map([[interactionImage(heroPortrait, imageFiles, 'protagonist'), heroPortrait]]);
    const flags = new Set(['R01_WAKE', 'R01_FATHER_NEWS', 'R01_HOME', 'R01_BOUNTY_NOTICE', 'R01_H07_BATTLE', 'R01_EVIDENCE',
        'PORT_KEY_RECEIVED','PORT_KEY_OPEN','PORT_WRENCH_OPEN','PORT_MANIFEST','PORT_CABLE','PORT_TUG_CLEAR','PORT_TUG_REWARDED',
        'WARD_MASK','WARD_VENT_OFF','WARD_CLEAR','WARD_RESCUED','WARD_REWARDED',
        'LOCK_VALVE','LOCK_DRAINED','LOCK_DRILL_CLEAR','LOCK_DRILL_REWARDED','SALT_WINCH',
        'SALT_CHAIN','SALT_ANCHOR_CLEAR','SALT_ANCHOR_REWARDED','SALT_LEDGER',
        'BRIDGE_DRAINED','WIND_STATION','BRIDGE_RIVETS_CLEAR','WIND_BROOD_CLEAR','NORTH_RELAY',
        'FALLS_KEY','FALLS_RECORD','FALLS_SAVED','FALLS_SCYTHE_CLEAR','TOWER_ECHO_CLEAR','TOWER_SILENT',
        'COAL_CLEARED','COAL_VALVE','COAL_FURNACE_DEFEATED','COAL_PUPA_DEFEATED','COAL_SHADE','COAL_PAGE','COAL_COOLANT','TOWER_CONTACT',
        'GRAVEL_POWER','GRAVEL_FREIGHT','GRAVEL_SUPPORT','GRAVEL_CUTTER_DEFEATED','GRAVEL_TRAIN_DEFEATED',
        'GRAVEL_AWAKE','GRAVEL_FREED','GRAVEL_PAGE_RETURNED']);
    for (const map of mapList) {
        if (map.campCode) flags.add('CAMP_WEAPONS_'+map.campCode.toUpperCase());
        for (const object of map.objects) if (object.flag) flags.add(object.flag);
    }

    for (const [{ id, traits: rawTraits, voice }, where] of rows('personalities')) {
        requireId(id, where);
        requireText(voice, 'voice', where);
        const traits = rawTraits.split('|').map(value => value.trim());
        if (traits.some(value => !value) || new Set(traits).size !== traits.length) {
            throw Error(where + ': traits must be distinct, non-empty values separated by |');
        }
        insert(personalities, id, { traits, voice }, where);
    }
    for (const [{ id, name, role, personalityId, requiresWalk, portraitKey }, where] of rows('profiles')) {
        requireId(id, where);
        requireText(name, 'name', where);
        requireText(role, 'role', where);
        if (!Object.hasOwn(personalities, personalityId)) throw Error(where + ': unknown personality ' + personalityId);
        if (!['', 'true', 'false'].includes(requiresWalk)) throw Error(where + ': requiresWalk must be true, false or blank');
        if (portraitKey) {
            if (!/^speaker-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(portraitKey)) throw Error(where + ': invalid portraitKey ' + portraitKey);
            if (portraitKeys.has(portraitKey)) throw Error(where + ': duplicate or reserved portraitKey ' + portraitKey);
            const fingerprint = interactionImage(portraitKey, imageFiles, where);
            if (usedPortraits.has(fingerprint)) throw Error(where + ': portrait ' + portraitKey + ' duplicates ' + usedPortraits.get(fingerprint));
            portraitKeys.add(portraitKey);
            usedPortraits.set(fingerprint, portraitKey);
        }
        insert(profiles, id, { name, role, personalityId, portraitKey: portraitKey || 'speaker-npc',
            ...(requiresWalk ? { requiresWalk: requiresWalk === 'true' } : {}) }, where);
        dialogue[id] = {};
    }
    const bindingRows = rows('placements');
    for (const [{ mapId, objectId, npcId }, where] of bindingRows) {
        if (!Object.hasOwn(profiles, npcId)) throw Error(where + ': unknown NPC ' + npcId);
        if (!Object.hasOwn(maps, mapId) || !maps[mapId].objects.some(object => object.id === objectId)) {
            throw Error(where + ': no matching map object ' + mapId + '/' + objectId);
        }
        insert(placements, mapId + '/' + objectId, npcId, where);
        placed.add(npcId);
    }
    for (const [{ mapId, objectId, npcId }, where] of bindingRows) {
        const parent = maps[mapId].parentTownId;
        if (!parent) continue;
        const alias = parent + '/' + objectId;
        if (placements[alias] && placements[alias] !== npcId) throw Error(where + ': ambiguous town placement ' + alias);
        placements[alias] = npcId;
    }
    for (const npcId of Object.keys(profiles)) {
        if (!placed.has(npcId)) throw Error('npc-placements.tsv: no map placement for ' + npcId);
    }

    const dialogueRows = rows('dialogue');
    for (const [{ id, npcId, kind, text }, where] of dialogueRows) {
        requireId(id, where);
        requireText(text, 'text', where);
        if (npcId && !Object.hasOwn(profiles, npcId)) throw Error(where + ': unknown NPC ' + npcId);
        if (kind && (!npcId || !['greeting', 'aftermath'].includes(kind))) {
            throw Error(where + ': kind must be greeting, aftermath or blank');
        }
        insert(lines, id, text, where);
        lineOwners.set(id, npcId);
        if (kind) insert(dialogue[npcId], kind, id, where);
    }
    for (const id of fixedLines) {
        if (!Object.hasOwn(lines, id)) throw Error('npc-dialogue.tsv: missing line ' + id);
    }
    for (const [{ sequence, order, kind, speakerId, text }, where] of rows('interactions')) {
        if (!Object.hasOwn(lines, sequence)) throw Error(where + ': unknown dialogue sequence ' + sequence);
        requireText(text, 'text', where);
        validatePlaceholders(text, sequence, '', false, where);
        const turns = (interactionLines[sequence] ||= []);
        if (order !== String(turns.length + 1)) throw Error(where + ': order must increase from 1 within each sequence');
        if (kind === 'speech' && (speakerId === 'actor.protagonist' || Object.hasOwn(profiles, speakerId))) {
            turns.push({ kind, speakerId, text });
        } else if (kind === 'narration' && !speakerId) turns.push({ kind, text });
        else throw Error(where + ': expected a known speaker for speech or no speaker for narration');
    }
    for (const sequence of interactionSequences) {
        if (!Object.hasOwn(interactionLines, sequence)) throw Error('npc-interactions.tsv: missing sequence ' + sequence);
    }
    const visualTable = 'interaction-objects.tsv';
    for (const row of readTable(visualTable, ['mapId', 'objectId', 'imageKey'])) {
        const { mapId, objectId, imageKey } = row, where = visualTable + ':' + readTable.lineNumber(row);
        if (!Object.hasOwn(maps, mapId) || !maps[mapId].objects.some(object => object.id === objectId)) {
            throw Error(where + ': no matching map object ' + mapId + '/' + objectId);
        }
        if (!/^object-[a-z0-9-]+$/.test(imageKey)) throw Error(where + ': invalid object image key ' + imageKey);
        interactionImage(imageKey, imageFiles, where);
        insert(inspectionVisuals, mapId + '/' + objectId, imageKey, where);
    }
    for (const map of Object.values(maps)) for (const object of map.objects) {
        const placement = map.id + '/' + object.id;
        if (object.pickup && !Object.hasOwn(inspectionVisuals, placement)) {
            throw Error(visualTable + ': missing image for pickup ' + placement);
        }
    }
    for (const [{ npcId, id, label, lineId, alternateLineId, requiresFlag }, where] of rows('topics')) {
        if (!Object.hasOwn(profiles, npcId)) throw Error(where + ': unknown NPC ' + npcId);
        if (!/^[a-z][a-z0-9_]*$/.test(id)) throw Error(where + ': invalid topic ID ' + id);
        requireText(label, 'label', where);
        if (lineOwners.get(lineId) !== npcId || alternateLineId && lineOwners.get(alternateLineId) !== npcId) {
            throw Error(where + ': topic line must belong to ' + npcId);
        }
        if (Boolean(alternateLineId) !== Boolean(requiresFlag) || requiresFlag && !flags.has(requiresFlag)) {
            throw Error(where + ': alternate line requires a known flag');
        }
        const topics = (dialogue[npcId].topics ||= []);
        if (topics.some(topic => topic.id === id)) throw Error(where + ': duplicate topic ' + id + ' for ' + npcId);
        topics.push({ id, label, lineId, ...(alternateLineId ? { alternateLineId, requiresFlag } : {}) });
    }

    for (const [{ id, title, summary, targetId, visibility }, where] of rows('clues')) {
        requireId(id, where);
        requireText(title, 'title', where);
        requireText(summary, 'summary', where);
        if (targetId && !Object.hasOwn(maps, targetId) && !objectIds.has(targetId)) throw Error(where + ': unknown clue target ' + targetId);
        if (!['father-news', 'bounty-notice', 'heard'].includes(visibility)) throw Error(where + ': invalid visibility ' + visibility);
        insert(clues, id, { title, summary, ...(targetId ? { targetId } : {}), visibility, sources: [] }, where);
    }
    const bountyTopicLines = new Set();
    for (const [{ clueId, npcId, lineId, trigger }, where] of rows('clue-sources')) {
        if (!Object.hasOwn(clues, clueId)) throw Error(where + ': unknown clue ' + clueId);
        if (!Object.hasOwn(profiles, npcId)) throw Error(where + ': unknown NPC ' + npcId);
        if (lineOwners.get(lineId) !== npcId) throw Error(where + ': clue source line must belong to ' + npcId);
        const sources = clues[clueId].sources;
        if (sources.some(source => source.lineId === lineId)) throw Error(where + ': duplicate source for clue ' + clueId);
        if (!['encounter', 'notice', 'ask-bounty'].includes(trigger)) throw Error(where + ': invalid clue trigger ' + trigger);
        sources.push({ npcId, lineId, trigger });
        if (trigger === 'ask-bounty') {
            const current = dialogue[npcId].clue;
            if (current && current !== lineId) throw Error(where + ': ambiguous bounty topic for ' + npcId);
            dialogue[npcId].clue = lineId;
            bountyTopicLines.add(lineId);
        }
    }
    for (const [id, clue] of Object.entries(clues)) {
        if (!clue.sources.length) throw Error('npc-clue-sources.tsv: no source for clue ' + id);
    }
    for (const [{ id, kind, text }, where] of dialogueRows) {
        validatePlaceholders(text, id, kind, bountyTopicLines.has(id), where);
    }
    if (clues[fatherSearchClue]?.visibility !== 'father-news' || clues[bountyRouteClue]?.visibility !== 'bounty-notice') {
        throw Error('npc-clues.tsv: missing father or bounty journal clue');
    }

    const bountyRows = rows('bounty');
    if (bountyRows.length !== 1) throw Error('npc-bounty.tsv: expected one bounty');
    const [[{ id, objectId, payout: rawPayout, landmarkId, routeClueId, collectionClueId }, where]] = bountyRows;
    requireId(id, where);
    const payout = Number(rawPayout);
    if (!/^[1-9][0-9]*$/.test(rawPayout) || !Number.isSafeInteger(payout)) throw Error(where + ': payout must be a positive integer');
    const worldObjects = maps.r01_world?.objects || [];
    if (!worldObjects.some(object => object.id === objectId && object.kind === 'visible-enemy')) throw Error(where + ': unknown bounty enemy ' + objectId);
    if (!worldObjects.some(object => object.id === landmarkId && object.kind === 'landmark')) throw Error(where + ': unknown bounty landmark ' + landmarkId);
    const route = Object.hasOwn(clues, routeClueId) && clues[routeClueId];
    const collection = Object.hasOwn(clues, collectionClueId) && clues[collectionClueId];
    if (!route || route.visibility !== 'bounty-notice' || !collection || collection.visibility !== 'heard') {
        throw Error(where + ': invalid bounty route or collection clue');
    }

    const reports = new Map();
    for (const [{bountyId,npcId,...text},location] of rows('field-reports')) {
        requireId(bountyId,location);
        if (!placed.has(npcId)) throw Error(location + ': unplaced bounty witness ' + npcId);
        if (reports.has(bountyId)) throw Error(location + ': duplicate field report ' + bountyId);
        for (const [key,line] of Object.entries(text)) {
            requireText(line,key,location);
            validatePlaceholders(line,'','',false,location);
        }
        const report = {npcId,questions:{}};
        for (const phase of phases) {
            report[phase] = text[phase];
            report.questions[phase] = text[phase+'Question'];
        }
        reports.set(bountyId,report);
    }
    const radio = new Map(), stations = new Map();
    for (const [{bountyId,objectId,phase,observation,question,answer},location] of rows('field-radio')) {
        requireId(bountyId,location);
        requireId(objectId,location);
        if (!phases.includes(phase)) throw Error(location + ': invalid radio phase ' + phase);
        for (const [key,line] of Object.entries({observation,question,answer})) {
            requireText(line,key,location);
            validatePlaceholders(line,'','',false,location);
        }
        const station = radio.get(bountyId) || {objectId,calls:{}};
        if (station.objectId !== objectId || (stations.has(objectId) && stations.get(objectId) !== bountyId))
            throw Error(location + ': inconsistent radio station ' + objectId);
        insert(station.calls,phase,{observation,question,answer},location);
        stations.set(objectId,bountyId);
        radio.set(bountyId,station);
    }
    const fieldIds = new Set([id]);
    const fieldBounties = rows('field-bounties').map(([row, location]) => {
        for (const ident of [row.id, row.zoneId, row.tableId]) requireId(ident, location);
        if (fieldIds.has(row.id)) throw Error(location + ': duplicate bounty ' + row.id);
        fieldIds.add(row.id);
        const map = Object.hasOwn(maps, row.mapId) && maps[row.mapId];
        if (!map?.encounterRules || !map.encounterZones?.some(zone => zone.enabled && zone.id === row.zoneId))
            throw Error(location + ': unknown or inactive encounter zone ' + row.mapId + '/' + row.zoneId);
        requireText(row.label, 'label', location); requireText(row.areaName, 'areaName', location); requireText(row.hint, 'hint', location);
        const reward = Number(row.payout);
        if (!/^[1-9][0-9]*$/.test(row.payout) || !Number.isSafeInteger(reward)) throw Error(location + ': invalid bounty payout');
        const report = reports.get(row.id);
        if (!report) throw Error(location + ': missing field report ' + row.id);
        reports.delete(row.id);
        const station = radio.get(row.id);
        if (!station && map.objects.some(o=>o.kind==='direction' && o.id.endsWith('.guide')))
            throw Error(location + ': missing field radio station ' + row.id);
        if (station) {
            const sign = map.objects.find(o=>o.id===station.objectId && o.kind==='direction');
            const zone = map.encounterZones.find(z=>z.id===row.zoneId);
            if (!sign || sign.id.endsWith('.guide') || sign.x<zone.x || sign.y<zone.y
                || sign.x>=zone.x+zone.width || sign.y>=zone.y+zone.height)
                throw Error(location + ': radio sign outside hunting area ' + station.objectId);
            for (const phase of phases) if (!station.calls[phase])
                throw Error(location + ': missing radio phase ' + phase + ' for ' + row.id);
            radio.delete(row.id);
        }
        return { ...row, payout: reward, report, ...(station && {radio:station}) };
    });
    if (radio.size) throw Error('npc-field-radio.tsv: unknown bounty ' + [...radio.keys()].join(', '));
    if (reports.size) throw Error('npc-field-reports.tsv: unknown bounty ' + [...reports.keys()].join(', '));
    return { profiles, personalities, placements, lines, dialogue, clues, interactionLines, inspectionVisuals, fieldBounties,
        bounty: { id, objectId, payout, route: route.summary, collection: collection.summary, landmarkId } };
}

module.exports = { compileChapterNpcTables };

