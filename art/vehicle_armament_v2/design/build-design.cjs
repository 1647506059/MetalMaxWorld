#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const output = path.join(__dirname, 'armament-design.json');
const root = path.resolve(__dirname, '..', '..', '..');
const defaultPack = path.resolve(root, '..', 'Guitu-vehicle-asset-pack-20261202');
const slots = {main:'mainGun',secondary:'secondaryGun',special:'special'};
const expectedCounts = {main:20,secondary:16,special:16};
const bodyNumbers = Array.from({length:8},(_,i)=>String(i+1).padStart(2,'0'));

function readTSV(file, allowOmittedTail = false) {
    const lines = fs.readFileSync(file,'utf8').replace(/^\ufeff/,'').replace(/(?:\r?\n)+$/,'').split(/\r?\n/);
    const header = lines.shift().split('\t');
    assert.equal(new Set(header).size, header.length, file);
    return lines.map((line,index)=>{
        const values = line.split('\t');
        assert.ok(values.length===header.length || allowOmittedTail && values.length<header.length,`${file} L${index+2}`);
        return Object.fromEntries(header.map((name,i)=>[name, values[i]?.trim() ?? '']));
    });
}

function mapUnique(records, key) {
    const map = new Map(records.map(record=>[record[key],record]));
    assert.equal(map.size, records.length, 'Duplicate key: '+key);
    return map;
}

function loadAssignment(file, global) {
    const text = fs.readFileSync(file,'utf8').trim();
    const prefix = `window.${global} = `;
    assert.ok(text.startsWith(prefix), file);
    return JSON.parse(text.slice(prefix.length).replace(/;$/,''));
}

function validateText(row, fields) {
    for (const field of fields) assert.ok(row[field]?.length, `${row.sourceId ?? row.id} Missing ${field}`);
}

function build(pack) {
    const equipmentPath = path.join(root,'client/config/chapter01/vehicle-equipment.tsv');
    const playEquipment = mapUnique(
        readTSV(equipmentPath,true).filter(row=>row.sourceId && Object.values(slots).includes(row.slot)),'sourceId',
    );
    const designs = mapUnique(readTSV(path.join(__dirname,'weapon-designs.tsv')),'sourceId');
    const layouts = mapUnique(readTSV(path.join(__dirname,'vehicle-layouts.tsv')),'id');
    const variants = mapUnique(readTSV(path.join(__dirname,'vehicle-variations.tsv')),'sourceId');
    const manifest = JSON.parse(fs.readFileSync(path.join(pack,'manifest.json'),'utf8'));
    const loadout = loadAssignment(path.join(pack,'loadout-data.js'),'GUITU_LOADOUT');
    const catalog = loadAssignment(path.join(pack,'loadout-catalog.js'),'GUITU_CATALOG');
    const catalogWeapons = mapUnique(catalog.items.filter(row=>slots[row.slot]),'id');
    const catalogModels = mapUnique(catalog.designs.filter(row=>slots[row.slot]),'itemId');
    const oldParts = new Map(
        catalog.variants.filter(row=>slots[row.slot]).map(row=>[`${row.owner}/${row.itemId}`,row]),
    );
    assert.equal(oldParts.size, 416);
    const vehicleAssemblies = mapUnique(loadout.vehicles,'id');
    assert.deepEqual([...vehicleAssemblies.keys()].sort(), [...layouts.keys()].sort());
    assert.deepEqual(manifest.assets.map(asset=>asset.id.slice(0,2)),bodyNumbers);
    assert.equal(layouts.size, 8);
    assert.deepEqual(manifest.canvas.size,[320,180]);
    assert.deepEqual(loadout.drawOrder,['special','main','secondary']);
    for (const [slot,count] of Object.entries(expectedCounts)) {
        assert.equal([...catalogWeapons.values()].filter(row=>row.slot===slot).length,count,slot);
    }
    for (const group of [playEquipment, variants, catalogWeapons, catalogModels]) {
        assert.deepEqual([...group.keys()].sort(),[...designs.keys()].sort());
    }

    const vehicles = manifest.assets.map(ref=>{
        const assembly = vehicleAssemblies.get(ref.id);
        const layout = layouts.get(ref.id);
        assert.ok(layout && assembly,ref.id);
        assert.equal(assembly.name,ref.name,ref.id);
        assert.deepEqual(ref.anchor,[190,166]);
        assert.equal(assembly.sprite,ref.sprite);
        assert.ok(fs.existsSync(path.join(pack,ref.sprite)),ref.sprite);
        validateText(layout,[
            'vehicleType','style','mainMount','mainAvoid','secondaryMount','secondaryAvoid',
            'specialMount','specialAvoid','sceneReview',
        ]);
        const mounts = Object.fromEntries(Object.keys(slots).map(slot=>{
            const source = assembly.mounts[slot];
            assert.ok(source,ref.id+'/'+slot);
            const {x,y,adapter} = source;
            assert.ok(Number.isInteger(x) && Number.isInteger(y) && x>=0 && x<320 && y>=0 && y<180,ref.id+'/'+slot);
            if (adapter) assert.equal(loadout.adapters[adapter.id]?.owner,ref.id,adapter.id);
            return [slot,{
                canvasPivot:[x,y],
                appearance:layout[slot+'Mount'],
                keepVisible:layout[slot+'Avoid'],
                optionalAdapter:adapter && {...adapter,refLayer:loadout.adapters[adapter.id].src},
            }];
        }));
        return {
            id:ref.id,name:ref.name,vehicleType:layout.vehicleType,style:layout.style,
            reference:{image:ref.sprite,drawBounds:ref.drawBounds,visibleBounds:ref.visibleBounds,groundAnchor:ref.anchor},
            mounts,sceneReview:layout.sceneReview,
        };
    });

    const itemProfiles = [...designs.values()].map(design=>{
        const data = catalogWeapons.get(design.sourceId);
        const equipment = playEquipment.get(design.sourceId);
        const caliberMm = design.caliberMm ? Number(design.caliberMm) : null;
        assert.equal(caliberMm,catalogModels.get(design.sourceId).caliberMm,design.sourceId);
        assert.equal(equipment.slot,slots[data.slot],equipment.id);
        assert.equal(equipment.name,data.zh,equipment.id);
        assert.ok(['single','group','all'].includes(equipment.target),equipment.id);
        assert.ok(['main','special','none'].includes(equipment.ammo),equipment.id);
        validateText(design,['family','profile','front','body','rear','gameVisual']);
        const {sourceId,family,profile,front,body,rear,gameVisual} = design;
        return {
            sourceId,itemId:equipment.id,name:equipment.name,category:data.slot,equipSlot:equipment.slot,
            caliberMm,targets:equipment.target,
            ammunition:{storage:equipment.ammo,capacity:equipment.ammoCapacity ? Number(equipment.ammoCapacity) : null},
            art:{family,profile,front,body,rear,gameVisual},
        };
    });
    assert.equal(new Set(itemProfiles.map(x=>x.art.profile)).size,52,'Repeated weapon profile');

    const assignments = vehicles.flatMap(vehicle=>itemProfiles.map(profile=>{
        const {sourceId,itemId,category} = profile;
        const id = `${vehicle.id}/${sourceId}`;
        const old = oldParts.get(id);
        assert.equal(old?.slot,category,id);
        assert.ok(fs.existsSync(path.join(pack,old.src)),old.src);
        const finishBrief = variants.get(sourceId)?.[vehicle.id];
        assert.ok(finishBrief && finishBrief.length>=10,id);
        return {
            id, vehicleId:vehicle.id, sourceId, itemId, category,
            artStatus:'design',
            finishBrief,
            previousReference:old.src,
            proposedSprite:`${vehicle.id}/${category}/${sourceId}.png`,
        };
    }));
    assert.equal(assignments.length,416);
    assert.equal(oldParts.size,assignments.length);
    assert.equal(new Set(assignments.map(x=>x.finishBrief)).size,416,'Repeated vehicle brief');

    return {
        formatVersion:1,
        title:'归途 · 八车武器独立造型设计',
        packReference:path.basename(pack),
        equipmentSource:'client/config/chapter01/vehicle-equipment.tsv',
        canvas:{size:[320,180],axis:'top-left',groundAnchor:[190,166],drawOrder:loadout.drawOrder,partScale:1},
        vehicles, itemProfiles, assignments,
    };
}

function printPrompt(design, vehicleId, sourceId) {
    const row = design.assignments.find(part=>part.vehicleId===vehicleId && part.sourceId===sourceId);
    assert.ok(row,`Unknown pair: ${vehicleId}/${sourceId}`);
    const vehicle = design.vehicles.find(record=>record.id===vehicleId);
    const item = design.itemProfiles.find(profile=>profile.sourceId===sourceId);
    const mount = vehicle.mounts[item.category];
    const radius = item.caliberMm===null ? '画面不标口径数值。' : `口径 ${item.caliberMm} mm，同口径型号的内口在同一像素比例下保持等宽。`;
    process.stdout.write([
        `为原创的废土像素 RPG 绘制 ${vehicle.name} 的 ${item.name} 独立装备图层。`,
        `车体参考图为 ${design.packReference}/${vehicle.reference.image}，车型为${vehicle.vehicleType}。`,
        '左向侧视，和车体定稿保持同一像素尺度。背景透明，配件边缘为清楚的硬像素，画面仅含单件装备，无文字界面。',
        '以320×180整车画布做试装，原点在左上。产出图层按锚点平移叠图。大画布转游戏尺寸时，同批图统一倍率等比最近邻采样。不可将已有武器拉长、压扁、镜像或变色后当成新型号。',
        `安装挂点 (${mount.canvasPivot.join(', ')})。表现用${mount.appearance}。`,
        `安全留白要求。 ${mount.keepVisible}。`,
        `型号轮廓为${item.art.profile}。 ${radius}`,
        `头部画成${item.art.front}。中段突出${item.art.body}。末端采用${item.art.rear}。`,
        `本车的结构差异。 ${row.finishBrief}。`,
        `战斗读图。 ${item.art.gameVisual}。 ${vehicle.sceneReview}。`,
    ].join('\n')+'\n');
}

const [command='--check', ...args] = process.argv.slice(2);
const pack = path.resolve(command==='--prompt' ? args[2] ?? defaultPack : args[0] ?? defaultPack);
const design = build(pack);
const formatted = JSON.stringify(design,null,2)+'\n';
if (command==='--write') {
    fs.writeFileSync(output,formatted,'utf8');
} else if (command==='--prompt') {
    printPrompt(design,args[0],args[1]?.toUpperCase());
} else if (command==='--check') {
    assert.equal(fs.readFileSync(output,'utf8'),formatted,'Derived JSON out of date. Run --write.');
} else {
    throw new Error('Choose --check, --write or --prompt <vehicleId> <sourceId>.');
}
if (command!=='--prompt') {
    console.log(`Verified ${design.vehicles.length} vehicles, ${design.itemProfiles.length} model profiles, ${design.assignments.length} unique briefs.`);
}
