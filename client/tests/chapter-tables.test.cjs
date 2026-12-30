const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { build } = require('../tools/export-v1-content.cjs');
const { buildChapterTables } = require('../tools/export-chapter-tables.cjs');
const { chapterTableReader } = require('../tools/read-chapter-table.cjs');
const { compileChapterItemTables } = require('../tools/chapter-item-tables.cjs');
const { compileTownServices } = require('../tools/chapter-town-tables.cjs');
const { compileGarageVehicles } = require('../tools/chapter-workshop-tables.cjs');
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

test('witness and radio tables reject incomplete, repeated or misplaced dialogue before export',()=>{
    const { compileChapterNpcTables } = require('../tools/chapter-npc-tables.cjs');
    const { maps }=build();
    const reader=chapterTableReader(path.resolve(__dirname,'../config/chapter01'));
    const validate=(change,file='npc-field-radio.tsv')=>{
        const readTable=(filename,columns)=>{
            const rows=reader(filename,columns);
            if(filename===file)change(rows);
            return rows;
        };
        readTable.lineNumber=reader.lineNumber;
        compileChapterNpcTables({maps,readTable});
    };
    assert.throws(()=>validate(rows=>rows[0].rumorQuestion='   ','npc-field-reports.tsv'),/rumorQuestion must contain text/);
    assert.throws(()=>validate(rows=>rows[0].pendingQuestion='{speaker}','npc-field-reports.tsv'),/unsupported dialogue placeholder/);
    assert.throws(()=>validate(rows=>rows[0].observation=' '),/observation must contain text/);
    assert.throws(()=>validate(rows=>rows[1].observation='{bounty}'),/unsupported dialogue placeholder/);
    assert.throws(()=>validate(rows=>rows.shift()),/missing radio phase rumor/);
    assert.throws(()=>validate(rows=>rows.push(rows[0])),/duplicate key rumor/);
    assert.throws(()=>validate(rows=>rows.splice(0,4)),/missing field radio station/);
    assert.throws(()=>validate(rows=>rows[0].phase='missing'),/invalid radio phase/);
    assert.throws(()=>validate(rows=>rows.slice(0,4).forEach(r=>r.objectId='sign.r04.guide')),/outside hunting area/);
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

test('the bundled refill takes its rates only from individual workshop supplies',()=>{
    for(const column of ['price','limit']){
        const reader=chapterTableReader(path.resolve(__dirname,'../config/chapter01'));
        function readTable(filename,columns){
            const rows=reader(filename,columns);
            if(filename==='shops.tsv') rows.find(row=>row.operation==='refill')[column]='9';
            return rows;
        }
        readTable.lineNumber=reader.lineNumber;
        assert.throws(()=>compileChapterItemTables({readTable}),/refill uses/);
    }
});

test('town-specific stock may not shadow a shared catalog entry at the same counter',()=>{
    const reader=chapterTableReader(path.resolve(__dirname,'../config/chapter01'));
    function readTable(filename,columns){
        const rows=reader(filename,columns);
        if(filename==='shops.tsv'){
            const local=rows.find(row=>row.scope==='pine' && row.shopId==='facility.r01.vehicle');
            local.offerId='buy:item.r01.long_cannon';
        }
        return rows;
    }
    readTable.lineNumber=reader.lineNumber;
    assert.throws(()=>compileChapterItemTables({readTable}),/duplicate shop offer.*pine/);
});

test('town service tables reject nonexistent counters and invalid prize items', () => {
    const reader = chapterTableReader(path.resolve(__dirname, '../config/chapter01'));
    const { maps } = build();
    const { items } = buildChapterTables(maps);
    function rowsWith(service, edits) {
        const readTable = (filename, columns) => {
            const rows = reader(filename, columns);
            Object.assign(rows.find(row => row.service === service), edits);
            return rows;
        };
        readTable.lineNumber = reader.lineNumber;
        return readTable;
    }
    assert.throws(() => compileTownServices({ readTable: rowsWith('storage', { objectId: 'facility.missing' }), maps, items }),
        /town-services\.tsv:\d+: unknown facility/);
    assert.throws(() => compileTownServices({ readTable: rowsWith('vending', { prizeItemId: 'item.scrap' }), maps, items }),
        /town-services\.tsv:\d+: prizeItemId must reference a personal consumable/);
});

test('garage vehicles must leave room for at least one armor plate', () => {
    const { maps } = build();
    const { items, progress } = buildChapterTables(maps);
    const reader = chapterTableReader(path.resolve(__dirname, '../config/chapter01'));
    const equipped = progress.startingLoadout.vehicle;
    const parts = items.vehicleEquipment;
    const part = id => parts.find(entry => entry.id === id);
    const exactCapacity = part(equipped.chassis).kg + part(equipped.control).kg +
        part(equipped.mainGun).kg + part(progress.garageVehicles.purchase.engine).kg;
    part(progress.garageVehicles.purchase.engine).capacity = exactCapacity;
    const readTable = (name, columns) => {
        const rows = reader(name, columns);
        rows.find(row => row.action === 'purchase').sp = '0';
        return rows;
    };
    readTable.lineNumber = reader.lineNumber;
    assert.throws(() => compileGarageVehicles({ readTable, items, startingLoadout: progress.startingLoadout }),
        /garage-vehicles\.tsv:\d+: garage vehicle exceeds armor, ammunition or engine capacity/);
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

test('equipment orders require a valid counter, price, claim count and known gate',()=>{
    for(const mutation of [{scope:'other'},{shopId:'facility.r01.tools'},{price:'50'},{ordersAfter:'18'},{unlockFlag:'UNLISTED_KEY'}]){
        const reader=chapterTableReader(path.resolve(__dirname,'../config/chapter01'));
        function readTable(filename, columns) {
            const rows=reader(filename,columns);
            if(filename==='shops.tsv') Object.assign(rows.find(r=>r.offerId==='order:item.fc.29'),mutation);
            return rows;
        }
        readTable.lineNumber=reader.lineNumber;
        assert.throws(()=>compileChapterItemTables({readTable}),/invalid equipment order/);
    }
});
