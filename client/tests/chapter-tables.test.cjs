const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { build } = require('../tools/export-v1-content.cjs');
const { buildChapterTables } = require('../tools/export-chapter-tables.cjs');
const { chapterTableReader } = require('../tools/read-chapter-table.cjs');
const { compileChapterItemTables } = require('../tools/chapter-item-tables.cjs');
const { discardObsoleteChapterSaves } = require('../.logic-build/application/FirstChapterSave');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { SAVE_SCHEMA_VERSION } = require('../.logic-build/simulation/contracts/Contracts');

test('chapter table output matches the content consumed by the simulation', () => {
    const { maps } = build();
    const { items, npcs, progress } = buildChapterTables(maps);
    assert.deepEqual(require('../.logic-build/content/registries/chapter-items.generated').chapterItemsData, JSON.parse(JSON.stringify(items)));
    assert.deepEqual(require('../.logic-build/content/registries/chapter-npcs.generated').chapterNpcsData, JSON.parse(JSON.stringify(npcs)));
    assert.deepEqual(require('../.logic-build/content/registries/chapter-progress.generated').chapterProgressData, progress);
    const snapshot = new GameWorld(maps).snapshot();
    assert.equal(snapshot.map.mapId, 'r01_lab');
    const tank = snapshot.ecs.entities.find(entity => entity.components.vehicle).components.vehicle;
    assert.deepEqual(tank, progress.startingLoadout.vehicle);
});

test('invalid cross-table item references report the source row', () => {
    const reader = chapterTableReader(path.resolve(__dirname, '../config/chapter01'));
    function readTable(filename, columns) {
        const rows = reader(filename, columns);
        if (filename === 'shops.tsv') rows.find(row => row.operation === 'buy').itemId = 'item.missing';
        return rows;
    }
    readTable.lineNumber = reader.lineNumber;
    assert.throws(() => compileChapterItemTables({ readTable }), /shops\.tsv:\d+: unknown or untradeable item item\.missing/);
});

test('a new chapter clears obsolete save slots, and current saves can still be restored', () => {
    const { maps } = build();
    const snapshot = new GameWorld(maps).snapshot();
    const obsolete = { ...snapshot, schemaVersion: SAVE_SCHEMA_VERSION - 1 };
    const contents = new Map([
        ['mmw.v1', JSON.stringify(obsolete)],
        ['mmw.v1.backup', JSON.stringify(obsolete)],
        ['mmw.cocos.v1', JSON.stringify(snapshot)],
        ['mmw.cocos.v1.backup', JSON.stringify(obsolete)],
        ['other-game', JSON.stringify(obsolete)],
    ]);
    const storage = { getItem: key => contents.get(key) ?? null, removeItem: key => contents.delete(key) };
    discardObsoleteChapterSaves(storage, 'mmw.v1');
    discardObsoleteChapterSaves(storage, 'mmw.cocos.v1');
    assert.deepEqual([...contents.keys()], ['mmw.cocos.v1', 'other-game']);
    assert.throws(() => GameWorld.restore(maps, obsolete), /Unsupported save schema/);
    assert.deepEqual(GameWorld.restore(maps, JSON.parse(contents.get('mmw.cocos.v1'))).snapshot(), snapshot);
});
