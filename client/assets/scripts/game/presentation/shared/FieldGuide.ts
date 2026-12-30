import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { vehicleModels } from '../../content/definitions/VehicleModels';
import type { MapLoadout } from './TankMapPose';
import { northMarkerText } from '../../simulation/systems/SouthernRoute';
import { hubRoutes, type HubRouteId } from '../../simulation/systems/NorthernHub';
import { lensSource } from '../../simulation/LensWorkshop';
import type { GameUpdate } from '../../application/GameApplication';
import type { Facing, MapDefinition, MapObject, MapRegistry, Point, Portal, TravelMode } from '../../content/definitions/MapDefinition';
import { contains, fieldContainer, facesCampDoor, encounterZoneActive, isEncounterSafe, movementBarrier, passable, portalAllowsMode, portalAt, residentPosition } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, HERO, INVENTORY, personalEquipmentSlots, TANK } from '../../simulation/contracts/Contracts';
import type { Components, InteractionTopic, PartyRole, Position, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { actorAttributes, actorExperience, experienceToNextLevel, fieldBreakRepairLevel, primarySkill, professions, professionSkills, skillNames, skillProgress, startingProficiency } from '../../simulation/ActorProgression';
import { chapterItems, initiative, personalAttack, personalDefense, nearVehicle, mountedAttack, planSupply, planVehicleShot, tankDriveReady, vehicleAmmoCapacity, vehicleSpecialAmmoCapacity, vehicleWeaponSlots, vehicleName, vehicleOverload, vehiclePartCondition, vehiclePartLabels, vehiclePartSlots } from '../../simulation/systems/VehicleSystem';
import type { ChapterSupply, SupplyContext, SupplyEffect } from '../../content/definitions/ChapterItems';
import { freightItems, protectorScrap, chapterShopRows, chapterSpecialShells, chapterSupplies, defaultPersonalEquipment, personalWeaponTarget, supplyEffectText } from '../../content/definitions/ChapterItems';
import { battleEquipmentOptions, describeItem } from '../../simulation/ChapterServices';
import { inventoryBinCapacity, inventoryItemName, inventoryWeaponAmmo, inventoryWeaponAmmoText, inventoryOwner, inventoryStackKey,
    isQuestItem, isVehicleCargo, pickupContents, planSitePickup } from '../../simulation/InventoryOwnership';
import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import type { PartyCommand, PartyTravelChoice } from '../../simulation/systems/PartySystem';
import { canReviveOnField, fieldRepairKit, fieldRepairOptions, fieldRepairReport, inventoryHolders } from '../../simulation/systems/PartySystem';
import { detectorItem, probeBearing, probeSignalFlag, routeBeacon } from '../../simulation/systems/ExpeditionSystem';
import { adventureBounties } from '../../simulation/systems/TownLifeSystem';
import { enemies, enemyMove, encounterTables, RIVETJAW_BOUNTY, RIVETJAW_OBJECT, RIVETJAW_PAYOUT } from '../../content/definitions/BattleDefinition';
import { bountyLine, fieldBountyReport, fieldRadioFlag, HUNTER_OFFICE, chapterConversationTopics, chapterJournalClue, chapterLine, chapterNpcPlace, chapterNpcProfile, chapterObjectLabel, rivetjawStatus } from '../../simulation/ChapterDialogue';
import { fieldBounties, fieldBountySeen } from '../../simulation/systems/FieldBountySystem';
import type { FieldBounty } from '../../simulation/ChapterDialogue';
import { firstTankName, firstVehicleAvailable, HUNTER_RECYCLER, hunterRoadSafe } from '../../simulation/HunterStart';

type Save = ReadonlyData<Snapshot>;
export interface FieldPartyRow {
    name: string;
    templateId?: string;
    loadout?: MapLoadout;
    icon: 'hero' | 'fighter' | 'mechanic' | 'vehicle';
    state: string;
    current: number;
    maximum: number;
    extra: string;
    warning?: string;
    corrosion?: number;
}

/** Report the actual waiting room, including on a save loaded far from the fallen member. */
export function fieldRescueOrders(snapshot: Save, maps?: MapRegistry) {
    const units=snapshot.ecs.entities.map(row=>row.components);
    const lead=units.find(u=>u.identity?.persistentId===HERO);
    if (!lead?.position || !lead.driver) return [];
    const {position,driver}=lead;
    return units.flatMap(unit=>{
        const info=unit.partyMember;
        if (!info?.recovery || !unit.driver || !unit.position) return [];
        const room=maps?.[unit.position.mapId];
        const place=room ? fieldMapTitle(room) : '初次见面处';
        const carried=info.recovery==='carried';
        const ready=!carried && canReviveOnField(position,driver.mode,unit);
        const name=info.name;
        const hint=carried ? '去旅店选「救治队员」' : ready ? '到「整备」里接回' : '在'+place+'等候';
        const detail=carried ? '旅店可免费救治，也可用再生丸。' : ready ? '接回后可在旅店免费救治。'
            : place+'\n步行到身旁，在整备中接回。';
        const command={type:'Party',action:'carry',memberId:unit.driver.actorId} as const;
        return [{name,ready,hint,detail,command}];
    });
}

function fieldMembers(snapshot: Save, maps?: MapRegistry) {
    const rescues=fieldRescueOrders(snapshot,maps);
    const units = snapshot.ecs.entities.map(entry=>entry.components);
    return units.filter(unit=>unit.identity?.persistentId===HERO || unit.partyMember)
        .sort((a,b)=>Number(!!a.partyMember)-Number(!!b.partyMember))
        .flatMap(({actor,driver,partyMember})=>{
            if (!actor || !driver) return [];
            const state = partyMember?.recovery === 'carried' ? '待救治' : partyMember?.recovery === 'down' ? '待接回'
                : driver.mode === 'drive' ? '驾驶' : '步行';
            const rescue=rescues.find(row=>row.command.memberId===driver.actorId);
            const role = partyMember?.role;
            const car = driver.vehicleId && (driver.vehicleId!==TANK || firstVehicleAvailable(snapshot.flags))
                ? units.find(unit=>unit.identity?.persistentId===driver.vehicleId) : undefined;
            return [{actor,driver,car,role,state,name:partyMember?.name || snapshot.heroName || '主角',
                profession:professions[role ?? 'driver'],
                rescue,warning:rescue?.hint ?? (actor.corrosion ? '酸蚀 '+actor.corrosion+' 回合　用解药' : undefined)}];
        });
}

/** One page per crew member, using the same effective stats and fallback gear as combat. */
export function fieldMemberStatus(snapshot: Save, maps?: MapRegistry) {
    return fieldMembers(snapshot,maps).map(({actor,role,name,state,profession,car,warning})=>{
        const equipment = personalEquipmentSlots.map(slot=>{
            const item = chapterItems[actor[slot] || ''] ?? (slot==='weapon' || slot==='armor' ? defaultPersonalEquipment[slot] : undefined);
            const detail = slot==='weapon' ? ({single:'单体',group:'整组',all:'全体'}[personalWeaponTarget(actor.weapon)])
                : slot==='protector' && item && actor.protectorWear ? '磨损 '+actor.protectorWear : '';
            return {slot,name:item?.name || '空',detail};
        });
        const stats=actorAttributes(actor,role);
        const specialty=role==='mechanic' ? '修车练维修　战斗抢修 +'+stats.fieldRepair+' SP　'+(stats.repairLevel>=fieldBreakRepairLevel
            ? '可抢修大破部件' : '维修 '+fieldBreakRepairLevel+' 级可抢修大破部件')
            : role==='fighter' ? '步战攻击 +'+stats.footBonus+'%　徒步命中或护卫成功练战斗'
            : '车载武器攻击 +'+stats.drivingBonus+'%　主炮、副炮、S-E 命中练驾驶';
        const xp = actor.proficiency ?? startingProficiency(role);
        const skills = professionSkills.map(key=>({name:skillNames[key]+'等级',primary:key===primarySkill(role),...skillProgress(xp[key])}));
        return {name,role,profession,warning,specialty,skills, state:state==='驾驶' && car?.vehicle ? '驾驶　'+vehicleName(car.vehicle) : state,
            level:actor.level, hp:actor.hp,maxHp:actor.maxHp,experience:actorExperience(actor),next:experienceToNextLevel(actor),
            ...stats, attack:personalAttack(actor,role),defense:personalDefense(actor),
            onFoot:initiative(actor,false),inVehicle:initiative(actor,true),equipment};
    });
}
export type FieldMemberStatus = ReturnType<typeof fieldMemberStatus>[number];

/** A mounted weapon's attack before shell modifiers or enemy defense, with the prospective driver. */
export function fieldMountedFirepower(car: ReadonlyData<Components['vehicle']>, actor: ReadonlyData<Components['actor']>, role?: PartyRole, separator = '　', label = '驾驶') {
    const weapons = (['main','secondary','special'] as const).flatMap(weapon => {
        const shot = planVehicleShot(car,weapon);
        if (shot.reason === '未装') return [];
        return [shot.label+' '+(shot.reason ?? mountedAttack(car,weapon,actor,role))];
    });
    return label+' +'+actorAttributes(actor,role).drivingBonus+'%'+separator+(weapons.join('　') || '未装武器');
}

interface CrewOrder {
    label: string; detail: string; enabled?: boolean; command?: PartyCommand; memberId?: string;
}

export function fieldCrewOrders(snapshot: Save, map: MapDefinition, choices: PartyTravelChoice[], memberId?: string, maps?: MapRegistry) {
    const members=fieldMembers(snapshot,maps), rows: CrewOrder[]=[];
    const byId=(id:string)=>snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===id)!.components;
    const weapon=(actor:ReadonlyData<Components['actor']>)=>chapterItems[actor.weapon || ''] ?? defaultPersonalEquipment.weapon;
    const armament=(id:string,actor:ReadonlyData<Components['actor']>,role?:PartyRole)=>{
        const car=byId(id).vehicle!;
        const main=chapterItems[car.mainGun || ''];
        return 'SP '+car.sp+'/'+car.maxSp+'　'+(main ? main.name+' '+car.ammo+'/'+vehicleAmmoCapacity(car)+'发' : '无主炮')
            +'\n'+fieldMountedFirepower(car,actor,role)
            +(car.camouflageSteps ? '\n迷彩　剩余 '+car.camouflageSteps+' 步' : '')
            +(car.rental ? '\n租赁中　战斗收入扣除四分之一' : '');
    };
    const selected=memberId && members.find(m=>m.driver.actorId===memberId);
    if (selected) {
        const {actor,name,profession,state,role}=selected;
        for (const {command,changes} of choices) {
            if (command.action==='swapDrivers' && command.memberId===memberId) {
                const other=members.find(m=>m.driver.actorId===command.otherId)!;
                const lines=changes.map(({actorId,vehicleId})=>{
                    const rider=actorId===memberId ? selected : other;
                    const car=byId(vehicleId).vehicle!;
                    const previous=rider===selected ? other : selected;
                    const power=planVehicleShot(car,'main').reason ??
                        mountedAttack(car,'main',previous.actor,previous.role)+' → '+mountedAttack(car,'main',rider.actor,rider.role);
                    return rider.name+' → '+vehicleName(car)+(car.rental ? '（租）' : '')+'　主炮 '+power;
                });
                rows.push({label:'与'+other.name+'换车',detail:lines.join('\n'),command});
                continue;
            }
            if (command.action!=='assign' || command.memberId!==memberId) continue;
            const id=changes[0].vehicleId, car=byId(id).vehicle!;
            rows.push({label:(command.vehicleId ? '驾驶　' : '离开　')+vehicleName(car),detail:armament(id,actor,role),command});
        }
        if (selected.driver.mode==='walk') for (const item of battleEquipmentOptions(snapshot,memberId)) {
            rows.push({label:item.label.split(' · ')[0],enabled:item.enabled,detail:item.preview || item.unavailable || '',
                command:{type:'Party',action:'loadout',memberId,gear:item.command}});
        }
        const stats=actorAttributes(actor,role);
        const current=selected.driver.mode==='drive' && selected.car && selected.car.vehicle;
        const info=current ? profession+'　驾驶等级 '+stats.drivingLevel+'　攻击 +'+stats.drivingBonus+'%\n'
            +vehicleName(current)+'　SP '+current.sp+'/'+current.maxSp+(current.mainGun ? '　'+chapterItems[current.mainGun].name+' '+current.ammo+'发' : '　无主炮')
            : profession+'　HP '+actor.hp+'/'+actor.maxHp+'\n'+weapon(actor).name+'　攻 '+personalAttack(actor,role)+'　防 '+personalDefense(actor);
        return {title:name+'　'+state,body:info+(rows.length ? '' : '\n'+(selected.driver.mode==='drive' ? '附近不能下车。' : '附近无空车，背包里没有可换的装备。')),rows};
    }
    const available=members.filter(m=>m.actor.hp>0);
    for (const {command,changes} of choices) {
        if (command.action!=='formation') continue;
        const board=command.mode==='drive';
        const turns=available.filter(m=>m.driver.mode!==command.mode);
        const label=(turns.length===changes.length ? '全员' : '就近')+(board ? '登车' : '下车');
        const detail=available.map(({name,driver,actor,role})=>{
            const change=changes.find(c=>c.actorId===driver.actorId);
            const id=change ? board ? change.vehicleId : '' : driver.mode==='drive' ? driver.vehicleId : '';
            const v=id && byId(id).vehicle;
            return name+(change ? ' → ' : '　')+(v ? vehicleName(v)+(v.rental ? '（租）' : '')+'　SP '+v.sp+'　驾驶 +'+actorAttributes(actor,role).drivingBonus+'%' : '步行');
        }).join('\n');
        rows.push({label,detail,command});
    }
    for (const {name,driver,actor,role,profession,state,rescue} of members) {
        if (!role) continue;
        const id=driver.actorId;
        if (rescue) {
            rows.push({label:rescue.ready ? '接回'+name : name+'　'+state,detail:rescue.detail,
                enabled:rescue.ready,command:rescue.command});
            continue;
        }
        const drive=driver.mode==='drive';
        const detail=drive ? armament(driver.vehicleId,actor,role) : profession+'　HP '+actor.hp+'/'+actor.maxHp+'\n'+weapon(actor).name+'　攻 '+personalAttack(actor,role)+'　防 '+personalDefense(actor);
        rows.push({label:name+'　'+(drive ? vehicleName(byId(driver.vehicleId).vehicle!) : '步行'),detail,memberId:id});
    }
    rows.push(...fieldRepairOptions(snapshot,map));
    return {title:'小队编成',body:'选择队员，安排驾驶或换装。',rows};
}

/** Project just one repair step. SP, ammunition and other faults are untouched. */
export function fieldWorkshop(snapshot: Save, map: MapDefinition) {
    const {mechanic,tool,rows}=fieldRepairReport(snapshot,map);
    const staff=mechanic ? mechanic.name+'　维修等级 '+mechanic.level : '机械师不在队中或无法行动';
    const tools=tool ? tool.owner+'　'+tool.name+(tool.reusable ? '（可重复使用）' : ' ×'+tool.count) : '缺少花板或修理箱';
    const options=rows.map(({vehicle,command,part,condition,change,enabled,reason})=>{
        const {slot}=command;
        const broken=condition==='broken';
        const label=vehicleName(vehicle)+'　'+vehiclePartLabels[slot];
        const model=chapterItems[part]?.name ?? vehiclePartLabels[slot];
        const state=broken ? '大破' : '破损';
        const fault=model+'　'+state;
        const partDamage={...vehicle.partDamage};
        if (broken) partDamage[slot]='damaged';
        else delete partDamage[slot];
        const next={...vehicle,partDamage};
        const weapon=slot==='mainGun' ? 'main' : slot==='secondaryGun' ? 'secondary' : slot==='special' ? 'special' : undefined;
        let effect:string;
        if (weapon) {
            const shot=planVehicleShot(next,weapon);
            effect=shot.error ? '修后仍需补弹' : '修后可开火　'+(shot.remaining===undefined ? '不耗弹' : '余弹 '+shot.remaining+' 发');
        } else {
            effect=tankDriveReady(next) ? '修后可行驶' : vehicleOverload(next) ? '修后仍超载，需减重' : '另有行驶部件大破';
        }
        const cost=tool && !tool.reusable ? '花板 '+tool.count+' → '+(tool.count-1) : '';
        const training=mechanic && mechanic.after>mechanic.level ? '维修等级 '+mechanic.level+' → '+mechanic.after
            : mechanic?.gain ? '维修熟练度 +'+mechanic.gain : '维修等级已满';
        const detail=reason ? fault+'\n'+reason : model+'　'+change+'\n'+effect+'\n'+[cost,training].filter(Boolean).join('　');
        return {label,enabled,command,detail};
    });
    const urgent=rows.filter(r=>r.condition==='broken').length;
    const summary='附近 '+rows.length+' 处战损'+(urgent ? '　大破 '+urgent+' 处' : '');
    return {body:staff+'\n'+tools,summary,options};
}

/** Pair each person with their own vehicle. A parked car appears only for its assigned driver. */
export function fieldPartyRows(snapshot: Save, maps?: MapRegistry): FieldPartyRow[] {
    const rows: FieldPartyRow[] = [];
    const shown = new Set<string>();
    for (const {actor,driver,role,name,state,profession,car,warning:condition} of fieldMembers(snapshot,maps)) {
        const driving = driver.mode === 'drive';
        rows.push({
            name, icon:role || 'hero',
            ...(actor.corrosion && {corrosion:actor.corrosion}),
            ...(condition && {warning:condition}),
            state:'Lv.'+actor.level+'　'+state, current:actor.hp, maximum:actor.maxHp, extra:profession,
        });
        const id = driver.vehicleId;
        if (!id || shown.has(id) || !car?.vehicle) continue;
        const v = car.vehicle;
        shown.add(id);
        const parked = car.position?.mapId===snapshot.map.mapId ? '停放' : '异地停放';
        const faults = vehiclePartSlots.filter(slot => v[slot] && vehiclePartCondition(v,slot) === 'broken');
        const over = vehicleOverload(v);
        const warning = [over ? '超载 '+over.kg+' kg' : '',v.corrosion ? '酸蚀 '+v.corrosion+' 回合　用石蜡' : '',
            faults.length ? vehiclePartLabels[faults[0]]+'大破'+(faults.length>1 ? '等 '+faults.length+' 处' : '') : '',
            v.mainGun && !v.ammo && !faults.includes('mainGun') ? '主炮无弹' : ''].filter(Boolean).join('　');
        rows.push({name:vehicleName(v),templateId:car.identity?.templateId,loadout:{mainGun:v.mainGun,secondaryGun:v.secondaryGun,special:v.special},
            ...(warning && {warning}),...(v.corrosion && {corrosion:v.corrosion}),icon:'vehicle',state:driving ? v.rental ? '租赁中' : '行驶中' : parked,
            current:v.sp,maximum:v.maxSp,extra:(v.mainGun ? '主炮 '+v.ammo+'/'+vehicleAmmoCapacity(v) : '无主炮')+(v.camouflageSteps ? '　迷彩 '+v.camouflageSteps+' 步' : '')});
    }
    return rows;
}

/** Use the same reach test as supplies. Keep remote magazines available for inspection only. */
export function fieldAmmoFleet(snapshot: Save, map: MapDefinition) {
    const active = activeVehicle(snapshot).identity!.persistentId;
    const nearby = new Set(inventoryHolders(snapshot,map).filter(h=>h.vehicle).map(h=>h.id));
    const fleet = snapshot.ecs.entities.flatMap(({components:{identity,vehicle}})=>{
        if (!identity || !vehicle || (identity.persistentId === TANK && !firstVehicleAvailable(snapshot.flags))) return [];
        const id = identity.persistentId;
        const local = nearby.has(id);
        return [{id, car:vehicle, name:vehicleName(vehicle), local, active:id===active,
            status:[id===active ? '当前' : '', vehicle.rental ? '租赁' : '', local ? '身边' : '远处'].filter(Boolean).join('·')}];
    });
    return fleet.sort((a,b)=>Number(b.local)-Number(a.local) || Number(b.active)-Number(a.active));
}

export type FieldAmmoCar = ReturnType<typeof fieldAmmoFleet>[number];

type InventoryItems = ReadonlyData<Components['inventory']['items']>;
/** Recheck the whole bundle after each use, transfer or discard, without committing the pickup. */
export function pendingSupply(s: Save, site: ReadonlyData<MapObject>) {
    if (s.flags[site.flag ?? site.id] || (site.buried && site.fieldAction!=='salvage')) return;
    const grant = site.fieldAction==='foot-cache' || site.fieldAction==='salvage' ? 'field.' + site.fieldAction : site.id;
    const contents = site.grantItems ?? chapterProgress.grants[grant];
    if (!contents?.length) return;
    const stock = s.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!.items;
    const vehicle = s.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)!.components.driver!.vehicleId;
    const result = planSitePickup(stock,site.id,contents,vehicle,site.lockItemId);
    return {name:pickupContents(contents), blocked:'missing' in result ? result : undefined,
        locked:'locked' in result ? result.locked : undefined};
}

export interface FieldInventoryRow {
    instanceId: string; templateId: string; upgrade: number; mainAmmo?: number; specialAmmo?: number; name: string; count: number; detail: string;
}

/** Collapse labels only. The first actual instance in each group is the one used by a command. */
export function fieldInventoryRows(items: InventoryItems, ownerId: string): FieldInventoryRow[] {
    const groups = new Map<string, FieldInventoryRow>();
    const stock = items.filter(item=>inventoryOwner(item)===ownerId);
    for (const item of stock) {
        const {templateId,instanceId} = item;
        const upgrade = item.engineUpgrade ?? 0;
        const key = inventoryStackKey(item);
        const current = groups.get(key);
        if (current) { current.count++; continue; }
        const name = inventoryItemName(item,stock);
        const detail = templateId===fieldRepairKit ? '机械师修理部件，消耗一块'
            : templateId===detectorItem ? '主角探测附近埋藏物'
            : templateId===routeBeacon ? '驾驶时选择目的地'
            : isQuestItem(templateId) ? '剧情物品' : describeItem(templateId,upgrade,inventoryWeaponAmmoText(item));
        const rounds = inventoryWeaponAmmo(item);
        groups.set(key,{templateId,instanceId,upgrade,count:1,name,
            ...(rounds === undefined ? {} : chapterItems[templateId].slot === 'mainGun' ? {mainAmmo:rounds} : {specialAmmo:rounds}),
            detail:detail===name ? '材料' : detail});
    }
    return [...groups.values()];
}

// Preferred locations first, so the equipment book names one example from the same list.
const huntingGrounds: Record<string,string> = {
    'encounter.r01.scrub':'锈河南坡', 'encounter.r01.dune':'鸣沙外缘', 'encounter.r01.pine':'松原林区',
    'encounter.r01.bank':'锈河南岸', 'encounter.r04.west':'废油分离场西区', 'encounter.r04.east':'废油分离场东区',
    'encounter.r05.south':'沉井水道南段', 'encounter.r06.west':'断桥货场西区',
    'encounter.r01.wilderness':'旧路荒地', 'encounter.r01.scrap':'北岸回收场', 'encounter.r01.forest':'东线林带',
    'encounter.r01.east':'锈河东部厂区', 'encounter.r02.east':'回潮堤站东设备堆', 'encounter.r02.reeds':'回潮南芦滩',
    'encounter.r03.track':'风阀试车场东跑道', 'encounter.r03.service':'风阀试车场西维护区',
    'encounter.r05.north':'沉井水道北段', 'encounter.r06.east':'断桥货场东区', 'encounter.r09.shore':'旧船闸南岸',
    'encounter.r12.firebreak':'炭林火线后', 'encounter.r13.siding':'北线货场废侧线',
};

export interface MonsterRecord {
    id:string; name:string; count:number; body:string; hp:number; attack:number; defense:number; speed:number;
    gold:number; experience:number; area:string; reward:string; notes:string;
}

/** Build the book from settled kills. Locations describe possible encounters, never live spawns. */
export function monsterRecords(s:Save,maps:MapRegistry): MonsterRecord[] {
    const kills=Object.entries(s.townLife?.defeated ?? {}).filter(([id,count])=>count>0 && enemies[id]);
    if (!kills.length) return [];
    const locations=new Map<string,Set<string>>();
    const mark=(id:string,area:string)=>{
        const places=locations.get(id) ?? new Set<string>();
        places.add(area);
        locations.set(id,places);
    };
    const addTable=(tableId:string,area:string)=>{
        for (const row of encounterTables[tableId] ?? []) for (const id of row.enemies) mark(id,area);
    };
    for (const map of Object.values(maps)) {
        for (const zone of map.encounterZones) {
            for (const {tableId} of [zone,...(zone.regions ?? [])]) addTable(tableId,huntingGrounds[tableId] ?? map.title);
        }
        for (const obj of map.objects) if (obj.encounterTableId) {
            const table=obj.encounterTableId;
            if (table==='encounter.r01.bounty') mark('jaw','北岸回收场');
            else addTable(table,map.title);
        }
    }
    for (const notice of fieldBounties) mark(encounterTables[notice.tableId][0].enemies[0],notice.areaName);
    // Reinforcements never occur in the starting formations.
    for (const [unit,caller] of [['broodling','brood'],['dispatcher_car','dispatcher']])
        for (const place of locations.get(caller) ?? []) mark(unit,place);
    const awards=new Map(adventureBounties(s).map(n=>[encounterTables[n.tableId][0].enemies[0],n]));
    return kills.reverse().map(([id,count])=>{
        const def=enemies[id],kind=def.bodyKind ?? 'organic';
        const shell=chapterSpecialShells.find(row=>row.effectiveAgainst===kind);
        const places=Array.from(locations.get(id) ?? []);
        const moves=Array.from(new Set([1,2,3,4].map(round=>enemyMove(id,round).name)));
        const award=awards.get(id),item=chapterItems[chapterProgress.enemySalvage[id]];
        const reward=award ? (award.status==='pending'?'待领赏金':'已领赏金')+'　'+award.payout+'G'
            : item ? '可回收　'+item.name+'　卖价 '+item.sell+'G' : '';
        const notes=[
            '出没地　'+(places.join('、') || '暂无地点记录'),
            '招式　'+moves.join('、'),def.tactic,
            shell && shell.name+'　'+shell.detail,
            award && reward,award?.status==='pending' && award.collection,
            item && '普通遭遇战获胜后有机会捡到'+item.name+'。'+describeItem(item.id),
        ].filter(Boolean).join('\n');
        return {id,count,name:def.name,body:kind==='mechanical'?'机械':'生物',hp:def.hp,attack:def.attack,
            defense:def.defense,speed:def.speed,gold:def.gold,experience:def.experience,
            area:places[0] ?? '暂无地点记录',reward,notes};
    });
}

/** The book is a reference, not an inventory grant. Keep chapter-only story props out of the index. */
export function equipmentBook() {
    const categories = [
        ['人物武器','weapon'], ['人物防具','armor'], ['人物道具','personalItem'],
        ['战车主炮','mainGun'], ['战车副炮','secondaryGun'], ['战车 S-E','special'],
        ['发动机','engine'], ['C装置','control'], ['战车道具','vehicleSupply'],
    ];
    const mapped = Object.values(chapterItems).filter(item=>item.sourceId);
    const { startingLoadout, garageStock, garageVehicles, h07Reward, enemySalvage } = chapterProgress;
    // Show one reachable hunting ground per item, alongside the full list of shops.
    const salvage = new Map<string,string>();
    for (const [tableId,place] of Object.entries(huntingGrounds)) {
        for (const group of encounterTables[tableId]) for (const enemyId of group.enemies) {
            const itemId=enemySalvage[enemyId];
            if (itemId && !salvage.has(itemId)) salvage.set(itemId,place+'的'+enemies[enemyId].name);
        }
    }
    const installedOn = (id: string) => {
        const matches = (parts: object) => Object.values(parts).includes(id);
        if (matches(startingLoadout.vehicle)) return '初始战车「'+startingLoadout.vehicleName+'」预装';
        const cars = garageStock.filter(row=>!hiddenVehicle(row.id) && matches(row.vehicle)).map(row=>row.name);
        if (matches(garageVehicles.rent)) cars.push(garageVehicles.rent.name);
        return cars.length ? '随车预装　'+cars.join('、') : undefined;
    };
    const towns = ['锈河','松原','鸣沙'];
    const camps:Record<string,string> = {south:'南岸',lake:'北岸湖畔',west:'西河',ferry:'南河渡口',oasis:'东南绿洲'};
    const localFinds:Record<string,string> = {
        'item.fc.9d':'炭林研究所读完手册后，取出封存样品',
        'item.fc.d9':'扑灭林火后，在炭林南口岑灰身旁停车，下车领取',
        'item.fc.dc':'松原旅馆住宿，自有车停在镇内露天处，车载道具留一格',
        'item.fc.dd':'鸣沙旅馆住宿，自有车停在镇内露天处，车载道具留一格',
        'item.fc.c1':'中枢返乡见过父亲后，调查修理铺旧床铺，收好蓝布包',
        'item.fc.c2':'中枢返乡见过父亲后，调查修理铺旧床铺，收好灰布包',
        'item.fc.a0':'炭林南口下车找消防员岑灰领取','item.fc.d8':'桥腹镇排水后，步行进入北侧桥下机房开箱','item.fc.99':'白垒镇洗衣房木箱','item.fc.9a':'白垒病院防护器材箱','item.fc.9b':'白垒镇找林护士领取'};
    const markets = {port:['锚湾'],clinic:['白垒'],salt:['盐渡'],bridge:['桥腹'],wind:['风井'],falls:['鸣瀑'],tower:['塔集'],coal:['炭林'],gravel:['砾关'],yard:['北线货场'],pine:['松原'],dune:['鸣沙'],'rust-river':['锈河'],other:['松原','鸣沙']};
    return categories.map(([name,slot])=>{
        const list=mapped.filter(item=>slot==='armor' ? item.kind==='personalEquipment' && item.slot!=='weapon'
            : item.slot===slot || item.kind===slot);
        list.sort((a,b)=>slot==='armor' ? a.sourceId!.localeCompare(b.sourceId!)
            : (a.attack ?? a.capacity ?? 0)-(b.attack ?? b.capacity ?? 0) || a.sourceId!.localeCompare(b.sourceId!));
        return {name, rows:list.map(item=>{
            const offers = chapterShopRows.filter(row=>row.operation==='buy' && row.itemId===item.id);
            const prices = new Map<string,Set<string>>();
            for (const offer of offers) {
                const camp = offer.shopId.startsWith('camp.') && camps[offer.shopId.split('.')[1]];
                const places = camp ? [camp+'营地（随机）'] : offer.shopId==='npc.r01.merchant.shazhou' ? ['砂舟'] : offer.scope ? markets[offer.scope]
                    : offer.shopId==='facility.r01.vehicle-equipment' ? ['锈河'] : towns;
                const order = offer.ordersAfter===undefined ? '' : '订货'+(offer.ordersAfter?'（领赏 '+offer.ordersAfter+' 单）':'')+' ';
                const price = order+offer.price+'G'+((offer.shopId==='facility.r01.tools' || offer.scope==='gravel') && offer.stock ? '（限'+offer.stock+'件）' : '')
                    +(offer.unlockFlag==='WINDLOCK_KEEPER_CLEAR'?'（击败风阀守门机后）':offer.unlockFlag==='WIND_STATION'?'（挖出旧站台后，限一件）':'');
                const group = prices.get(price) ?? new Set<string>();
                places.forEach(place=>group.add(place));
                prices.set(price,group);
            }
            const stores = Array.from(prices,([price,group])=>{
                const locations = towns.every(town=>group.has(town)) ? ['三镇',...Array.from(group).filter(p=>!towns.includes(p))]
                    : Array.from(group);
                return locations.join('、')+' '+price;
            });
            const found = salvage.get(item.id);
            const location = localFinds[item.id] ?? (freightItems.includes(item.id) ? chapterLine('freight.'+item.id.slice(-2)+'.place')+' 步行调查脚下。'
                : item.id===protectorScrap ? '护具损坏时回收，人物装备栏需有空位' : lensSource(item.id) ?? (item.defaultEquipment ? '初始装备' : item.id===h07Reward.templateId ? '击败 H-07 后取得'
                : stores.length ? stores.join(found ? '\n' : '　') : installedOn(item.id)));
            const bonusSource = item.id==='item.fc.b1' ? '旧船闸废船舱救援箱、地下转运所随车急救箱'
                : item.id==='item.fc.b7' ? '砾关检修坡工具箱' : item.id==='item.fc.d0' ? '中枢外站留站补给' : undefined;
            const sources = [location,bonusSource,...(lensSource(item.id) ? stores : [])].filter(Boolean);
            const source = [found && '击败'+found+'有机会取得',sources.join('　')].filter(Boolean).join('\n')
                || '仅供查阅　本章暂无获取途径';
            const info = describeItem(item.id);
            return {name:item.name,id:item.id,source,available:!!found || sources.length>0,detail:info===item.name ? source : info};
        })};
    });
}

export function fieldInventorySummary(items: InventoryItems, ownerId: string, vehicle: boolean): string {
    let equipment = 0, supplies = 0, quest = 0;
    for (const item of items) {
        if (inventoryOwner(item) !== ownerId) continue;
        const kind = chapterItems[item.templateId].kind;
        if (isQuestItem(item.templateId)) quest++;
        else if (kind === 'personalEquipment' || kind === 'vehicleEquipment') equipment++;
        else supplies++;
    }
    return [(vehicle ? '车载' : '道具')+' '+supplies+'/'+inventoryBinCapacity,
        (vehicle ? '零件' : '装备')+' '+equipment+'/'+inventoryBinCapacity,quest ? '剧情 '+quest : ''].filter(Boolean).join('　');
}

/** A vehicle's cargo is still owned while parked or waiting for collection. */
export function fieldStockSummary(snapshot: Save, map: MapDefinition): string {
    const holders = new Set(inventoryHolders(snapshot,map).map(holder=>holder.id));
    const bag = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)!.components.inventory!;
    let people = 0, cars = 0, remote = 0, pending = 0;
    for (const item of bag.items) {
        const owner = inventoryOwner(item);
        if (owner===TANK && !firstVehicleAvailable(snapshot.flags)) pending++;
        else if (!holders.has(owner)) remote++;
        else if (isVehicleCargo(item.templateId)) cars++;
        else people++;
    }
    return ['随身 '+people+' 件', cars ? '车载 '+cars+' 件' : '', pending ? '车载 '+pending+' 件（领车后取用）' : '',
        remote ? '不在身边 '+remote+' 件' : ''].filter(Boolean).join('　');
}

/** Both menus show exactly what the simulation would apply, including load and ammo caps. */
export function supplyPreview(supply: ChapterSupply, context: SupplyContext, actor: ReadonlyData<Components['actor']>,
    car: ReadonlyData<Components['vehicle']> | undefined, driving: boolean, paralysisTurns?: number,
    support?: ReadonlyData<Pick<Components['battleUnit'],'smoke'|'rally'|'stimulant'|'burn'|'vehicleBurn'>>) {
    const plan = planSupply(supply,context,actor,car,{driving,atVehicle:!!car && (context==='exploration' || driving),
        paralysisTurns,burnTurns:support?.burn?.turns,vehicleBurnTurns:support?.vehicleBurn?.turns,
        smoke:support?.smoke,rally:support?.rally,stimulant:support?.stimulant});
    const meter = (label: string, value: number, unit = '') => label+' '+value+
        (plan.amount === undefined ? unit+'　已满' : ' → '+(value+plan.amount)+unit);
    const detail = plan.error==='vehicle' ? '请先上车' : plan.error==='clean' ? '未受酸蚀'
        : plan.error==='scope' ? '此处无法使用'
        : plan.error==='alive' ? '未倒地'
        : plan.error==='mobile' ? '没有麻痹'
        : plan.error==='unburned' ? (supply.effect==='extinguishVehicle' ? '本车没有着火' : '没有着火')
        : plan.error==='active' ? (supply.effect==='rally' || supply.effect==='stimulant' ? '已有同等或更强的攻击提升' : supply.name+'仍在生效')
        : supply.effect==='smoke' || supply.effect==='rally' || supply.effect==='stimulant' ? supplyEffectText(supply)
        : supply.effect==='revivePerson' ? '倒地　'+meter('HP',actor.hp)
        : supply.effect==='extinguish' ? '着火 '+support?.burn?.turns+' 回合 → 扑灭'
        : supply.effect==='extinguishVehicle' ? '本车着火 '+support?.vehicleBurn?.turns+' 回合 → 扑灭'
        : supply.effect==='cureParalysis' ? '麻痹 '+paralysisTurns+' 回合 → 解除'
        : supply.effect==='restoreHp' ? meter('HP',actor.hp)
        : supply.effect==='restoreSp' ? meter('SP',car!.sp)
        : supply.effect==='restoreMainAmmo' ? meter('主炮',car!.ammo,' 发')
        : '酸蚀 '+(supply.effect==='cleanseVehicle' ? car?.corrosion : actor.corrosion)+' 回合 → 解除';
    return {enabled:!plan.error,detail};
}

export interface FieldSupplyTarget { id: string; name: string; detail: string; enabled: boolean }
export interface FieldSupplyRow {
    instanceId: string; templateId: string; ownerId: string; ownerName: string; name: string; count: number; effect: string;
    usage: SupplyEffect; targets: FieldSupplyTarget[];
}

/** Keep each holder's stock separate, and compute previews with the same caps as the command. */
export function fieldSupplyRows(snapshot: Save, map: MapDefinition, maps?: MapRegistry): FieldSupplyRow[] {
    const units = snapshot.ecs.entities.map(e=>e.components);
    const find = (id: string) => units.find(e=>e.identity?.persistentId===id)!;
    const holders = inventoryHolders(snapshot,map);
    const bag = find(INVENTORY).inventory!;
    const rows: FieldSupplyRow[] = [];
    for (const supply of chapterSupplies('exploration')) {
        const items = bag.items.filter(item=>item.templateId===supply.id);
        if (!items.length) continue;
        const vehicle = isVehicleCargo(supply.id);
        const eligible = holders.filter(holder=>holder.vehicle===vehicle);
        if (!eligible.length) continue;
        const onBoardKit = vehicle && supply.effect==='restoreHp';
        // Downed members cannot provide stock, but do remain selectable for a rescue.
        const revive = supply.effect==='revivePerson';
        const leader = find(HERO);
        const recipients = revive ? units.flatMap(person=>person.actor && person.driver && (person.partyMember || person.driver.actorId===HERO)
            ? [{id:person.driver.actorId,name:person.partyMember?.name || snapshot.heroName || '主角'}] : [])
            : onBoardKit ? holders.filter(holder=>!holder.vehicle) : eligible;
        const targets = recipients.map(({id,name}): FieldSupplyTarget => {
            const unit = find(id), actor = unit.actor ?? find(HERO).actor!, car = onBoardKit ? find(eligible[0].id).vehicle : unit.vehicle;
            if (revive && !canReviveOnField(leader.position!,leader.driver!.mode,unit)) {
                const room=unit.position && maps?.[unit.position.mapId];
                const detail = actor.hp>0 ? '未倒地' : unit.position?.mapId!==leader.position!.mapId
                    ? room ? '请到'+fieldMapTitle(room)+'接回'+name : '请先接回这名队员'
                    : leader.driver!.mode==='drive' ? '请下车靠近队员' : '请靠近倒地队员';
                return {id,name,enabled:false,detail};
            }
            const driving = vehicle && units.some(u=>u.driver?.mode==='drive' && u.driver.vehicleId===id);
            return {id,name,...supplyPreview(supply,'exploration',actor,car,driving)};
        });
        for (const holder of eligible) {
            const stock = items.filter(item=>inventoryOwner(item)===holder.id);
            if (stock.length) rows.push({instanceId:stock[0].instanceId,templateId:supply.id,ownerId:holder.id,ownerName:holder.name,name:supply.name,
                count:stock.length,effect:supplyEffectText(supply),usage:supply.effect,targets});
        }
    }
    return rows;
}

export function preferredRemedy(rows: FieldSupplyRow[]): FieldSupplyRow | undefined {
    return rows.find(row=>row.usage==='revivePerson' && row.targets.some(t=>t.enabled))
        ?? rows.find(row=>(row.usage==='cleansePerson' || row.usage==='cleanseVehicle') && row.targets.some(t=>t.enabled));
}

export function isFieldPerson(map: MapDefinition, object: Pick<MapObject, 'id' | 'resident' | 'fieldAction' | 'x' | 'y'>): boolean {
    if (object.fieldAction === 'camp-entry' || object.id==='site.r11.voice') return false;
    return !!residentPosition(object) || !!chapterNpcProfile(map.id,object.id,map.parentTownId);
}

export function facedInteraction(map: MapDefinition, position: Position, nearbyIds: readonly string[],
    objects: readonly ReadonlyData<MapObject>[], action?: 'talk' | 'inspect', footprint = 1): ReadonlyData<MapObject> | undefined {
    return facedInteractions(map,position,nearbyIds,objects,footprint)
        .find(object=>!action || isFieldPerson(map,object)===(action==='talk'));
}

function facedInteractions(map: MapDefinition, position: Position, nearbyIds: readonly string[],
    objects: readonly ReadonlyData<MapObject>[], footprint: number): ReadonlyData<MapObject>[] {
    const direction = DIRECTIONS[position.facing];
    const front = {x:position.x+direction.x,y:position.y+direction.y};
    const frontEdge = {
        x:position.x+(direction.x > 0 ? footprint : direction.x),
        y:position.y+(direction.y > 0 ? footprint : direction.y),
        width:direction.x ? 1 : footprint,
        height:direction.y ? 1 : footprint,
    };
    // A visitor tile on open floor is not an NPC. A solid counter can separate
    // the visitor from a clerk who stands one tile beyond it, sometimes to one side.
    const acrossCounter = (object: ReadonlyData<MapObject>) => {
        if (!object.resident || (!map.parentTownId && !map.campCode) || object.kind !== 'facility') return false;
        const clerk = object.resident;
        const depth = (clerk.x-object.x)*direction.x+(clerk.y-object.y)*direction.y;
        if (depth !== 2 || passable(map,front,'walk')) return false;
        const dx = clerk.x-front.x-direction.x, dy = clerk.y-front.y-direction.y;
        return dx === 0 && dy === 0 || (contains(object,position) && Math.abs(dx)+Math.abs(dy) === 1);
    };
    const buried: ReadonlyData<MapObject>[]=[],people: ReadonlyData<MapObject>[]=[],clerks: ReadonlyData<MapObject>[]=[];
    const ahead: ReadonlyData<MapObject>[]=[],underfoot: ReadonlyData<MapObject>[]=[];
    for (const id of new Set(nearbyIds)) {
        const object=objects.find(o=>o.id===id);
        if (!object || (object.campMapId && !facesCampDoor(object,position))) continue;
        const resident = residentPosition(object);
        if (object.buried && contains(object,position)) buried.push(object);
        else if (resident && contains(frontEdge,resident)) people.push(object);
        else if (acrossCounter(object)) clerks.push(object);
        else if (!object.buried && !object.resident && contains(object,front)) ahead.push(object);
        else if (!object.resident && contains(object,position)) underfoot.push(object);
    }
    // A wreck in front of the player takes precedence over a forest covering both tiles.
    if (ahead.length>1) ahead.sort((a,b)=>Number(contains(a,position))-Number(contains(b,position)));
    return [...buried,...people,...clerks,...ahead,...underfoot];
}

/** The map, shortcut and command cursor must agree even when two interaction zones overlap. */
export function fieldTargets(map: MapDefinition, {snapshot, nearby, fieldObjects}: Pick<GameUpdate,'snapshot'|'nearby'|'fieldObjects'>) {
    const hero = snapshot.ecs.entities.find(e=>e.components.identity?.persistentId === HERO)!.components;
    const footprint = hero.driver!.mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    const matches=facedInteractions(map,hero.position!,nearby.map(o=>o.id),fieldObjects,footprint);
    const sites: ReadonlyData<MapObject>[]=[];
    let talk: ReadonlyData<MapObject> | undefined;
    for (const object of matches) {
        if (isFieldPerson(map,object)) talk ??= object;
        else sites.push(object);
    }
    // A broad area may contain both tiles. List it once and keep a buried find anonymous.
    const inspections=sites.map(site=>{
        const where=contains(site,hero.position!) ? '脚下' : '前方';
        const label=where+'　'+(site.buried ? '埋藏物' : chapterObjectLabel(snapshot.flags,site));
        const detail=site.buried ? (hero.driver!.mode==='drive' ? '请下车后调查' : '查看土里的东西')
            : site.kind==='visible-enemy' ? '接近敌人，可能开战' : site.fieldAction==='rest' ? '在这里休息'
            : fieldContainer(site) && snapshot.flags[site.flag ?? site.id] ? '已经取空'
            : site.fieldAction==='foot-cache' || site.fieldAction==='salvage' ? snapshot.flags[site.id] ? '已经搜过' : '搜寻物资'
            : site.kind==='direction' ? '读路标' : site.id.startsWith('grove.') ? '查看林间道路' : '仔细查看';
        return {site,label,detail};
    });
    return {primary:matches[0],talk,inspect:sites[0],inspections};
}

export function conversationTopics(id: string, s: Save, parentTownId?: string): InteractionTopic[] {
    const mode = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.driver!.mode;
    return chapterConversationTopics(s,id,parentTownId,mode);
}
export function journeyRecord(s: Save): string {
    const hunter = s.flags.R01_HUNTER_START;
    const tank: [string,string] = ['R01_FIRST_TANK','取得第一辆战车'];
    const boss: [string,string] = ['R01_H07_BATTLE','击败 H-07，回收 07机关炮'];
    const tools: [string,string] = ['R01_TOOLBAG','找回印着修理铺标记的工具包'];
    const records: Array<[string,string]> = hunter ? [
        ['R01_HUNTER_START',chapterLine('hunter.journey.start')],
        ['R01_HUNTER_BRIEFED',chapterLine('hunter.journey.briefed')], tank,
        ['R01_HUNTER_BOARDED',chapterLine('hunter.journey.boarded',{vehicle:firstTankName(s)})], boss,
        ['R01_FALL',chapterLine('hunter.journey.depot')], ['R01_POWER',chapterLine('hunter.journey.power')],
        ['R01_ALARM',chapterLine('hunter.journey.window')], tools,
    ] : [
        ['R01_WAKE','从废弃的回收准备室醒来'], tools,
        ['R01_ALARM','目睹实验失控'],['R01_BULKHEAD','修好破裂电缆，打开隔离门'],
        ['R01_FALL','搭乘升降台进入上层维护库'], tank, boss, ['R01_FACTORY_OPEN','打通地表转运坡道'],
    ];
    const log = records.filter(([flag]) => s.flags[flag]).map(([,text]) => text);
    const fatherNews = chapterJournalClue(s,'clue.r01.father_search');
    if (fatherNews) log.push(fatherNews.title);
    if (s.flags.R01_HOME && !hunter) log.push('回到修理铺，与父亲团聚');
    if (s.flags.PORT_KEY_RECEIVED) log.push(s.flags.PORT_KEY_OPEN ? '锚湾仓库正门已开' : '码头工交付仓库钥匙');
    if (s.flags.PORT_WRENCH_OPEN) log.push('用扳手打开仓库检修口');
    if (s.flags.PORT_MANIFEST) log.push('验货员确认同车有两份签收单，去白垒找护士');
    if (s.flags.PORT_CABLE || s.flags.PORT_TUG_CLEAR)
        log.push('钩尾拖轮　18000G　'+(s.flags.PORT_TUG_REWARDED?'已领取':s.flags.PORT_TUG_CLEAR?'向码头工领赏':'已放缆，可驾车迎战'));
    if (s.flags.WARD_MASK || s.flags.WARD_CLEAR)
        log.push('担架螳　24000G　'+(s.flags.WARD_REWARDED?'已领取':s.flags.WARD_RESCUED?'向护士领赏':s.flags.WARD_ESCORT?'送老周出南门':s.flags.WARD_CLEAR?'去病床救人':'在白垒病房'));
    if (s.flags.LOCK_VISITED || s.flags.LOCK_DRILL_CLEAR) {
        log.push('逆流钻　28000G　'+(s.flags.LOCK_DRILL_REWARDED?'已领取':s.flags.LOCK_DRILL_CLEAR?'向闸工领赏':s.flags.LOCK_VALVE?'侧阀已开，逆流钻无法潜水':'下车开侧阀，或直接挑战'));
        log.push(s.flags.LOCK_DRAINED?'闸顶通车，旧船舱露出了舱门':'排水泵需要侧阀泄压，清除逆流钻后再启动');
    }
    if (s.flags.SALT_VISITED || s.flags.SALT_ANCHOR_CLEAR)
        log.push('盐渡拖锚兽　36000G　'+(s.flags.SALT_ANCHOR_REWARDED?'已领取':s.flags.SALT_ANCHOR_CLEAR?'向船工领赏':s.flags.SALT_CHAIN?'锚链已断，去南岸迎战':'西南码头下车斩链，或防御缠车'));
    if (s.flags.SALT_WINCH || s.flags.SALT_VISITED)
        log.push((s.flags.SALT_WINCH?'轮渡通航，人票8G，车票'+(s.flags.LOCK_DRAINED?40:120)+'G':'旧闸绞盘待修')+'。返程免费，东侧盐滩可绕行');
    if (s.flags.SALT_LEDGER) log.push(chapterLine('salt.ledger.journal'));
    if (s.flags.SALT_VISITED || s.flags.NORTH_MARKER) log.push(northMarkerText(s.flags));
    if (s.flags.BRIDGE_VISITED || s.flags.BRIDGE_RIVETS_CLEAR)
        log.push('桥墩钉群　42000G　'+(s.flags.BRIDGE_RIVETS_REWARDED?'已领取':s.flags.BRIDGE_RIVETS_CLEAR?'向江尺领赏':
            s.flags.BRIDGE_DRAINED?'水已退，组攻副炮打东侧钉群':'桥边拧闸轮，再打钉群'));
    if (s.flags.WIND_VISITED || s.flags.WIND_BROOD_CLEAR)
        log.push('沙钟母虫　48000G　'+(s.flags.WIND_BROOD_REWARDED?'已领取':s.flags.WIND_BROOD_CLEAR?'向沙禾领赏':
            s.flags.WIND_STATION?'井西北先清幼虫，再打母虫':'老井正北三格，下车调查脚下'));
    if (s.flags.FALLS_VISITED || s.flags.FALLS_SCYTHE_CLEAR)
        log.push('悬索镰　60000G　'+(s.flags.FALLS_SCYTHE_REWARDED?'已领取':s.flags.FALLS_SCYTHE_CLEAR?'向邹钩领赏':
            s.flags.FALLS_LURE?'已在上平台露出破绽':'过桥去北岸摇铃'));
    if (s.flags.TOWER_VISITED || s.flags.TOWER_ECHO_CLEAR)
        log.push('伪报机　78000G　'+(s.flags.TOWER_ECHO_REWARDED?'已领取':s.flags.TOWER_ECHO_CLEAR?'向程笛领赏':
            s.flags.TOWER_SILENT?'分身已断电':'先听二楼应答机，再上三楼断电'));
    if (s.flags.GRAVEL_VISITED || s.flags.GRAVEL_CUTTER_DEFEATED)
        log.push('履带闸刀　138000G　'+(s.flags.GRAVEL_CUTTER_REWARDED?'已领取':s.flags.GRAVEL_CUTTER_DEFEATED?'向梁钳领赏':
            s.flags.GRAVEL_POWER?'左臂已断电，预警后防御':'检修坡左闸能断电，穿甲弹可打断重夹'));
    if (s.flags.GRAVEL_YARD_VISITED || s.flags.GRAVEL_TRAIN_DEFEATED)
        log.push('末班货列　180000G　'+(s.flags.GRAVEL_TRAIN_REWARDED?'已领取':s.flags.GRAVEL_TRAIN_DEFEATED?'向许哨领赏':
            s.flags.GRAVEL_SUPPORT?'支援已断，鸣笛后防御':'货场西北分线闸能截断支援'));
    if (s.flags.COAL_TOWN_VISITED || s.flags.COAL_FURNACE_DEFEATED)
        log.push('喷炉车　92000G　'+(s.flags.COAL_FURNACE_REWARDED?'已领取':s.flags.COAL_FURNACE_DEFEATED?'向石杉领赏':
            s.flags.COAL_VALVE?'已经泄压，红光后防御':'镇西废水渠可以泄压'));
    if (s.flags.COAL_LAB_VISITED || s.flags.COAL_PUPA_DEFEATED)
        log.push('玻璃蛹　110000G　'+(s.flags.COAL_PUPA_REWARDED?'已领取':s.flags.COAL_PUPA_DEFEATED?'向顾苓领赏':
            s.flags.COAL_SHADE?'遮光板已转好':'温室西侧有遮光板'));
    if (s.flags.COAL_PAGE && s.flags.TOWER_PROOF) log.push(chapterLine('coal.page.match'));
    if (s.flags.TOWER_CONTACT) log.push(chapterLine(s.flags.TOWER_SILENT?'tower.voice.offline':'tower.voice.repeat'));
    if (s.flags.TOWER_TRANSCRIPT && !s.flags.TOWER_CONTACT) log.push(chapterLine('tower.voice.dark'));
    if (s.flags.FALLS_RECORD) log.push(chapterLine('falls.truck.read'));
    if (s.flags.GRAVEL_AWAKE) log.push(chapterLine('side.wake-wei'));
    if (s.flags.GRAVEL_FREED) log.push(chapterLine('side.free-crew'));
    if (s.flags.GRAVEL_PAGE_RETURNED) log.push(chapterLine('side.return-page'));
    if (s.flags.HUB_CLEAR) log.push('北线中枢　击破总调度机，交接室的门禁已解除。');
    if (s.flags.HUB_HALTED) log.push(chapterLine('side.halt-line'));
    if (s.flags.HUB_HANDOVER) log.push(chapterLine('side.start-relay'));
    if (s.flags.HUB_RESUPPLIED) log.push(chapterLine('side.resume-relay'));
    if (s.flags.HUB_WARD_OPEN) log.push(chapterLine(s.flags.HUB_WARD_HOME?'hub.ward.home':'side.open-ward'));
    const milestones = [
        ['R01_FATHER_GUN_CHECK',chapterLine('father.gun-journal')],
        ['R01_NOTEBOOK','翻开旧记事本，读到儿时的心愿'],['R01_FAMILY_TEST_DONE','和父亲一起试车，开到锈河南门'],
        ['R01_SEARCH_REVIEWED','收起父亲四处张贴的寻人启事'],['TIDEWORKS_PUMP_CLEAR','清除了回潮堤站的游荡群'],
        ['R02_PUMP_REPAIRED','让回潮堤站的旧水泵重新出水'],['PARTY_MECHANIC','机械师温缆加入了车队'],
        ['PARTY_FIGHTER','格斗家乔临加入了车队'],['WINDLOCK_PATROL_CLEAR','打通了试车场的巡逻区'],
        ['WINDLOCK_KEEPER_CLEAR','击败守门机，南路恢复通行'],['R03_RESCUE_COMPLETE','将试车场伤员送回堤站'],
        ['R03_BELL_HUNG','把车队的铜钟挂在了修理铺门旁'],['R01_EXPERIMENT_REVIEWED','和父亲核对了实验记录'],
    ];
    for (const [flag,text] of milestones) if (s.flags[flag]) log.push(text);
    const bounty = rivetjawStatus(s);
    if (bounty === 'claimed' || bounty === 'pending') log.push(bountyLine(`bounty.journal.${bounty}`));
    else if (bounty === 'wanted') log.push(bountyLine(chapterJournalClue(s,'clue.r01.rivetjaw.route')
        ? 'bounty.journal.wanted' : 'bounty.journal.unseen'));
    return log.join('\n');
}
export function fieldConcealed(map: MapDefinition, flags: Readonly<Record<string, boolean>>, x: number, y: number): boolean {
    return !!map.concealedAreas?.some(a => !flags[a.requiresFlag] && x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
}
export function bagSummary(s: Save): string {
    const bag = s.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!;
    const counts = new Map<string, number>();
    bag.items.forEach(i => {
        const name = chapterItems[i.templateId]?.name || '调查物品';
        counts.set(name,(counts.get(name) || 0)+1);
    });
    return Array.from(counts,([name,n]) => name + ' ×' + n).join('　') || '背包是空的';
}
export function fieldPortrait(object: Pick<MapObject, 'id' | 'kind' | 'fieldAction' | 'resident'>): string | undefined {
    if (object.id.startsWith('camp.')) {
        if (object.id.endsWith('.keeper')) return 'guard';
        if (object.id.endsWith('.trader')) return 'merchant';
        if (object.id.endsWith('.inn')) return 'assistant';
    }
    if (object.id === 'enemy.r13.cutter') return 'r01_rivet_jaw';
    if (object.id === 'enemy.r13.train') return 'r03_windlock_keeper';
    if (object.id === 'npc.r13.marshal') return 'guard';
    if (object.id === 'npc.r13.dispatch' || object.id === 'npc.r13.wei') return 'assistant';
    if (object.id === 'enemy.r12.furnace') return 'r03_windlock_keeper';
    if (object.id === 'enemy.r12.pupa') return 'r01_boiler_snail';
    if (object.id === 'npc.r12.forester' || object.id === 'npc.r12.fireman') return 'guard';
    if (object.id === 'npc.r12.scholar') return 'assistant';
    if (object.id === 'enemy.r11.scythe') return 'r01_rivet_jaw';
    if (object.id === 'enemy.r11.echo') return 'r01_pipe_cannon';
    if (object.id === 'npc.r11.driver' || object.id==='npc.r11.wheel') return 'guard';
    if (object.id === 'npc.r11.crane') return 'merchant';
    if (object.id === 'npc.r11.radio') return 'assistant';
    if (object.id === 'enemy.r10.rivets') return 'r01_scrap_ant';
    if (object.id === 'enemy.r10.brood') return 'r01_acid_killer_bug';
    if (object.id === 'npc.r10.keeper' || object.id === 'npc.r10.porter') return 'guard';
    if (object.id === 'enemy.r09.drill') return 'r01_pipe_cannon';
    if (object.id === 'enemy.r09.anchor') return 'r01_rivet_jaw';
    if (object.id === 'npc.r09.lockman' || object.id === 'npc.r09.ferryman') return 'guard';
    if (object.id === 'npc.r09.master') return 'merchant';
    if (object.id === 'enemy.r07.tug') return 'r01_rivet_jaw';
    if (object.id === 'enemy.r08.stretcher') return 'r01_acid_killer_bug';
    if (object.id === 'npc.r07.docker') return 'guard';
    if (object.id === 'npc.r07.inspector') return 'merchant';
    if (object.id === 'enemy.r02.scrap') return 'r01_pipe_cannon';
    if (object.id === 'enemy.r03.patrol') return 'r01_scrap_ant';
    if (object.id === 'enemy.r03.keeper') return 'r03_windlock_keeper';
    if (object.id === 'npc.r02.mechanic.wen_lan') return 'wenlan';
    if (object.id === 'npc.r03.fighter.qiao_lin') return 'qiaolin';
    if (object.kind === 'visible-enemy') return object.id === 'event.r01.h07' ? 'r01_h07' : 'r01_rivet_jaw';
    if ((object.fieldAction === 'rest' && object.resident) || object.id === 'npc.r01.merchant.shazhou' || object.id === 'facility.r01.tools') return 'merchant';
    if (object.id === 'npc.r01.merchant.guard' || ['facility.r01.father','facility.r01.vehicle','story.r01.townsperson'].includes(object.id)) return 'guard';
    if (object.resident || object.id === 'npc.r01.merchant.assistant' || ['facility.r01.guild','facility.r01.equipment'].includes(object.id)) return 'assistant';
    return undefined;
}
/** A resident without a painted portrait keeps the appearance seen on the map, even over the radio. */
export function residentSpeakerTexture(maps: MapRegistry, speakerId: string): string | undefined {
    const place = chapterNpcPlace(speakerId);
    if (!place) return;
    const resident = maps[place.mapId]?.objects.find(o => o.id === place.objectId);
    const role = resident && fieldPortrait(resident);
    if (role === 'guard' || role === 'merchant' || role === 'assistant') return role+'.down.idle.0';
}
export type SurveyRole = 'site' | 'exit' | 'threat' | 'vehicle' | 'player';
export interface FieldMarker { id: string; x: number; y: number; name: string; color: string; role: SurveyRole; searchZone?: string; }
const markerColors: Record<SurveyRole,string> = {
    site:'#ffcf79', exit:'#90ead0', threat:'#ff826e', vehicle:'#75ccff', player:'#ffffff',
};
// The street badge, survey and town gates use the same short name. Interiors keep their own title.
const towns: Record<string,string> = {r01_town:'锈河镇', r01_pine:'松原镇', r01_dune:'鸣沙镇'};
const destinations: Record<string,string> = {...towns, r01_world:'锈河地区',r01_lab:'研究所',r01_factory:'回收厂',r01_hidden_garage:'地下车库',
    r02_tideworks:'回潮堤站',r03_windlock:'风阀试车场',r04_oilworks:'废油分离场',r05_spillway:'沉井水道',r06_freight:'断桥货场',
    r07_port:'锚湾港',r07_warehouse:'锚湾旧仓',r08_clinic:'白垒镇',r08_ward:'白垒病院',
    r09_lock:'旧船闸',r09_hold:'废船舱',r09_salt:'盐渡镇',r10_bridge:'桥腹镇',r10_wind:'风井镇',r10_vault:'桥下机房',
    r11_falls:'鸣瀑镇',r11_tower:'塔集',r11_radio1:'旧塔一楼',r11_radio2:'旧塔二楼',r11_radio3:'旧塔三楼',r12_coal:'炭林南口',
    r12_canal:'废水渠',r12_town:'炭林镇',r12_lab:'炭林研究所',r12_greenhouse:'玻璃温室',
    r13_pass:'砾关',r13_ramp:'砾关检修坡',r13_yard:'北线货场',r13_transfer:'地下转运所',r13_hub:'中枢外站',
    r14_core:'北线中枢',r14_coolant:'冷却检修道',r14_tunnel:'运输隧道'};
export function fieldMapTitle(map: MapDefinition): string {
    return towns[map.id] || map.title;
}

function hiddenVehicle(id:string):boolean {
    const model=vehicleModels[id as keyof typeof vehicleModels];
    return !!model && 'hidden' in model && model.hidden;
}

export const SANDLARK_SKETCH_CHEST = 'chest.r01.father.crate';

/** The sketch is a copy of the chest's second page. A scan adds a bearing, never a free map reveal. */
function sandlarkSketch(maps: MapRegistry, s: Save, mapId: string, siteId: string) {
    if (!s.flags[SANDLARK_SKETCH_CHEST] || s.flags[siteId]) return;
    const note = maps.r01_town_room_father?.objects.find(o=>o.id===SANDLARK_SKETCH_CHEST)?.repeatText;
    if (!note) return;
    const site = buriedSignalVisible(s,siteId) && maps[mapId]?.objects.find(o=>o.id===siteId && o.buried);
    if (!site) return {detail:'手绘图已收录', text:note};
    const hero = s.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components;
    const from = hero?.position;
    let bearing = '信号已标在镇外地图上。';
    if (from?.mapId===mapId) {
        const dx=site.x-from.x, dy=site.y-from.y;
        bearing = dx || dy ? '信号方位　'+probeBearing(dx,dy)
            : hero?.driver?.mode==='drive' ? '就在脚下，先下车再调查。' : '就在脚下，原地调查。';
    }
    return {detail:'已探到信号', text:note+'\n'+bearing};
}

/** A model keeps its number even after renaming, swapping weapons or leaving it in another town. */
export function vehicleRegister(maps: MapRegistry, s: Save) {
    return Object.entries(vehicleModels).filter(([template])=>!hiddenVehicle(template)
        || s.ecs.entities.some(({components})=>components.vehicle && components.identity?.persistentId===template))
    .map(([template,model])=>{
        const stock=chapterProgress.garageStock.find(row=>row.id===template);
        const id=stock?.id ?? TANK;
        const owned=id!==TANK || firstVehicleAvailable(s.flags)
            ? s.ecs.entities.find(e=>e.components.identity?.persistentId===id)?.components : undefined;
        const car=owned?.vehicle, pos=owned?.position;
        const place=pos && maps[pos.mapId] ? fieldMapTitle(maps[pos.mapId]) : '';
        const label=model.number+'　'+model.name;
        const ready=stock && s.flags[stock.unlockFlag];
        const sketch=!car && stock?.id==='vehicle.workshop.sandlark'
            ? sandlarkSketch(maps,s,stock.mapId,stock.objectId) : undefined;
        const detail=car ? '已登记　'+vehicleName(car) : sketch ? sketch.detail : ready ? stock.price ? '可收购　'+stock.price+' G'
            : stock.source==='handover' ? '可接收' : '可调查' : '寻找线索';
        const clue=sketch?.text ?? stock?.clue ?? (s.flags.R01_HUNTER_START ? '听父亲交代后，沿旧路去北岸回收厂找回收工。' : '从研究所醒来，寻找战车终端。');
        const weapons=car && vehicleWeaponSlots.map(slot=>{
            const id=car[slot], label=vehiclePartLabels[slot]+'　';
            if (!id) return label+(car.mountSlots && !car.mountSlots.includes(slot) ? '未开设安装位' : '未装备');
            const ammo=slot==='mainGun' ? car.ammo+'/'+vehicleAmmoCapacity(car)
                : slot==='special' ? (car.specialAmmo ?? 0)+'/'+vehicleSpecialAmmoCapacity(car) : '';
            return label+chapterItems[id].name+(ammo ? '　'+ammo+' 发' : '');
        }).join('\n');
        const body=car && pos ? [detail,place+'　('+pos.x+', '+pos.y+')','装甲　'+car.sp+' / '+car.maxSp+' SP',weapons].join('\n')
            : [clue,stock?.detail,stock?.price ? '收购价　'+stock.price+' G' : '无需付款'].filter(Boolean).join('\n');
        return {label,detail,body,owned:!!car,template,vehicle:car ?? stock?.vehicle ?? chapterProgress.startingLoadout.vehicle};
    });
}
export function buriedSignalVisible(s: Save, id: string): boolean {
    return !!s.flags[probeSignalFlag(id)] && !s.flags[id];
}
export interface BountyPoster {
    name: string; enemy: string; payout: number; area: string; escort: string;
    witness: string; status: '未读' | '追查' | '待领' | '结案'; prompt: string;
}

/** Use the encounter roster, including repeated escorts, without advancing its random stream. */
export function bountyPoster(s: Save, target?: FieldBounty): BountyPoster {
    const reward = target ? s.rewards[target.id] : rivetjawStatus(s);
    const seen = target ? fieldBountySeen(s.flags,target.id) : !!s.flags.R01_BOUNTY_NOTICE;
    const status = reward==='claimed' ? '结案' : reward==='pending' ? '待领' : seen ? '追查' : '未读';
    const [enemy,...others] = encounterTables[target?.tableId ?? 'encounter.r01.bounty'][0].enemies;
    const groups = new Map<string,number>();
    for (const id of others) groups.set(id,(groups.get(id) ?? 0)+1);
    return {
        name:target?.label ?? enemies[enemy].name,enemy,payout:target?.payout ?? RIVETJAW_PAYOUT,
        area:target?.areaName ?? '北岸回收场',
        escort:Array.from(groups,([id,count])=>enemies[id].name+'×'+count).join('、') || '单独出没',
        witness:target ? fieldBountyReport(s,target).line.speakerName : '锈河猎人公会',status,
        prompt:{未读:'查看通缉',追查:'查阅线索',待领:'领取赏金',结案:'查看近况'}[status],
    };
}

/** Point to a posted hunting area, never a guaranteed monster tile. */
export function bountyLandmark(map: MapDefinition, bounty: FieldBounty) {
    if (map.id===bounty.mapId) {
        const zone = map.encounterZones.find(z=>z.id===bounty.zoneId && z.enabled);
        return zone && map.objects.find(o=>o.kind==='direction' && contains(zone,o) &&
            (bounty.radio ? o.id===bounty.radio.objectId : !!o.label && bounty.areaName.endsWith(o.label)));
    }
    const portal = map.portals.find(p=>p.targetMapId===bounty.mapId);
    if (portal) return map.objects.find(o=>o.kind==='direction' && o.x===portal.x && o.y===portal.y);
}
/** Only land that can roll this notice counts. Temporary grace steps do not move a hunting ground. */
export function huntingTiles(map:MapDefinition, s:Save, zoneId:string, mode:TravelMode):Point[] {
    const zone=map.encounterZones.find(z=>z.id===zoneId);
    if (!map.encounterRules || !zone?.enabled || zone.unlockFlag && !s.flags[zone.unlockFlag]) return [];
    const resolved=s.mapChanges[map.id]?.resolvedIds ?? [];
    const visible=map.objects.filter(o=>o.kind==='visible-enemy' && (!o.unlockFlag || s.flags[o.unlockFlag]) && !resolved.includes(o.id));
    const cells:Point[]=[];
    for (let y=zone.y;y<zone.y+zone.height;y++) for (let x=zone.x;x<zone.x+zone.width;x++) {
        const p={x,y};
        if (portalAt(map,p) || movementBarrier(map,p,mode,s.flags,null) || fieldConcealed(map,s.flags,x,y)
            || isEncounterSafe(map,p) || hunterRoadSafe(map,p,s.flags) || visible.some(o=>contains(o,p))) continue;
        if (map.encounterZones.find(z=>encounterZoneActive(z,p,s.flags))===zone) cells.push(p);
    }
    return cells;
}

/** Older hunting grounds have no dedicated sign. Mark a usable part of the zone, not its bounding-box centre in deep water. */
function huntingArea(map:MapDefinition, s:Save, target:FieldBounty): Point | undefined {
    const zone=map.encounterZones.find(z=>z.id===target.zoneId);
    if (!zone?.enabled || zone.unlockFlag && !s.flags[zone.unlockFlag]) return;
    const cx=zone.x+(zone.width-1)/2, cy=zone.y+(zone.height-1)/2;
    let best:Point|undefined, score=Infinity;
    for (let y=zone.y;y<zone.y+zone.height;y++) for (let x=zone.x;x<zone.x+zone.width;x++) {
        const distance=(x-cx)**2+(y-cy)**2, p={x,y};
        if (distance>=score || !passable(map,p,'walk') || isEncounterSafe(map,p) || portalAt(map,p)
            || fieldConcealed(map,s.flags,x,y) || hunterRoadSafe(map,p,s.flags)
            || map.objects.some(o=>contains(o,p))) continue;
        const next=distance+(passable(map,p,'drive') ? 0 : zone.width**2+zone.height**2);
        if (next<score) { best=p;score=next; }
    }
    return best;
}
function huntingMarkerId(map:MapDefinition, target:FieldBounty):string {
    return bountyLandmark(map,target)?.id ?? 'hunt.'+target.zoneId;
}
function entranceVisible(map:MapDefinition, s:Save, portal:Portal):boolean {
    if (portal.unlockFlag && !s.flags[portal.unlockFlag]) return false;
    if (portal.id.endsWith('.causeway') && !s.flags.LOCK_DRAINED) return false;
    if (portal.targetMapId==='r10_vault' && !s.flags.BRIDGE_DRAINED) return false;
    if (portal.targetMapId==='r09_hold' && !s.flags.LOCK_DRAINED) return false;
    return (!portal.requiresFlag || s.flags[portal.requiresFlag]) && !fieldConcealed(map,s.flags,portal.x,portal.y);
}
/** Give directions to the next available gate. The map never drives, boards or warps the party. */
function firstGate(maps:MapRegistry, s:Save, destination:string, onFoot=false):Portal|undefined {
    const from=maps[s.map.mapId], visited=new Set([from.id]);
    const queue:Array<{map:MapDefinition;first?:Portal}>=[{map:from}];
    for (const {map,first} of queue) for (const portal of map.portals) {
        const id=portal.targetMapId;
        // The free salt flats are always available. Route hints must not send a driver onto the passenger deck.
        if (portal.fareKind==='ferry' || visited.has(id) || (onFoot && !portalAllowsMode(portal,'walk',s.flags)) || !entranceVisible(map,s,portal)) continue;
        if (id===destination) return first ?? portal;
        visited.add(id);
        if (maps[id]) queue.push({map:maps[id],first:first ?? portal});
    }
}
function nextExit(maps:MapRegistry, s:Save, destination:string, onFoot=false) {
    const gate=firstGate(maps,s,destination,onFoot);
    if (!gate) return;
    const exit=fieldMarkers(maps[s.map.mapId],s).find(m=>m.role==='exit' && m.x===gate.x && m.y===gate.y);
    if (exit) return {id:exit.id,final:gate.targetMapId===destination,detail:exit.name+(gate.requiresMode==='walk' ? ' · 步行' : '')};
}

/** Resolve a parked vehicle from the current save, independently of any tracked hunt. */
export function parkingWaypoint(maps:MapRegistry, s:Save) {
    const hero=s.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components;
    if (hero?.driver?.mode!=='walk') return;
    const car = hero.driver.vehicleId === TANK && !firstVehicleAvailable(s.flags)
        ? s.ecs.entities.find(e=>e.components.vehicle && e.components.identity?.persistentId!==TANK)?.components
        : activeVehicle(s);
    const id=car?.identity?.persistentId, p=car?.position;
    if (!id) return;
    if (!p || !maps[p.mapId] || fieldConcealed(maps[p.mapId],s.flags,p.x,p.y)
        || s.ecs.entities.some(e=>e.components.partyMember && e.components.driver?.mode==='drive'
            && e.components.driver.vehicleId===id)) return;
    const pin = p.mapId===s.map.mapId ? id : nextExit(maps,s,p.mapId,true)?.id;
    if (pin) return {id:pin,detail:'找车　'+fieldMapTitle(maps[p.mapId])};
}

/** The route recorder follows the first trip home. Never persist this as a tracked bounty. */
export function homecomingWaypoint(maps:MapRegistry, s:Save):string | undefined {
    const f=s.flags, here=s.map.mapId;
    if (!f.R01_WAKE || f.R01_HUNTER_START || !f.R01_H07_BATTLE || f.R01_HOME) return;
    if (here==='r01_factory') {
        if (!f.R01_FACTORY_OPEN) return 'chapter.r01.factory_switch';
        return parkingWaypoint(maps,s)?.id ?? nextExit(maps,s,'r01_world')?.id;
    }
    if (here==='r01_lab' || here==='r01_hidden_garage') {
        const hero=s.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components.position;
        const depot=maps[here].concealedAreas?.find(area=>area.requiresFlag==='R01_FALL');
        if (here==='r01_lab' && depot && hero && !contains(depot,hero)) return 'chapter.r01.collapse';
        const car=activeVehicle(s);
        if (f.R01_FACTORY_OPEN && car.position?.mapId===here) {
            const spot=parkingWaypoint(maps,s);
            if (spot) return spot.id;
        }
        return nextExit(maps,s,'r01_factory')?.id;
    }
    if (!f.R01_SURFACE) return;
    if (here==='r01_world' && !f.R01_FATHER_NEWS) return HUNTER_RECYCLER;
    if (here==='r01_town_room_father') return 'facility.r01.father';
    return nextExit(maps,s,'r01_town_room_father')?.id;
}

/** A witness is still available after the reward is collected, even when the hunt marker is gone. */
export function witnessWaypoint(maps:MapRegistry, s:Save, target:FieldBounty) {
    if (!s.flags.R01_HOME || !s.rewards[target.id] && !fieldBountySeen(s.flags,target.id)) return;
    const place=chapterNpcPlace(target.report.npcId);
    const room=place && maps[place.mapId];
    if (!room || !place || !room.objects.some(o=>o.id===place.objectId)) return;
    const camp = room.objects.find(o=>o.id===place.objectId)?.campMapId;
    if (camp && camp===s.map.mapId) {
        const local = fieldMarkers(maps[camp],s).find(m=>m.id.endsWith('.local'));
        if (local) return {id:local.id,label:'找报信人',detail:local.name};
    }
    const site=room.id===s.map.mapId
        ? fieldMarkers(room,s).find(m=>m.id===place.objectId)
        : nextExit(maps,s,room.id);
    if (site) return {id:site.id,label:'找报信人',detail:'name' in site ? site.name : site.detail};
}

export function bountyWaypoint(maps:MapRegistry, s:Save, target?:FieldBounty) {
    const map=maps[s.map.mapId];
    const reward=target ? s.rewards[target.id] : rivetjawStatus(s);
    if (!s.flags.R01_HOME || reward==='claimed') return;
    const collecting=reward==='pending';
    if (!collecting && !(target ? fieldBountySeen(s.flags,target.id) : s.flags.R01_BOUNTY_NOTICE)) return;
    const destination=collecting ? 'r01_town_room_guild' : target?.mapId ?? 'r01_world';
    if (map.id===destination) {
        const id=collecting ? 'claim.'+HUNTER_OFFICE : target ? huntingMarkerId(map,target) : RIVETJAW_OBJECT;
        const site=fieldMarkers(map,s).find(m=>m.id===id);
        if (site) return {id,label:collecting ? '定位柜台' : '定位猎区',detail:site.name};
        return;
    }
    const exit=nextExit(maps,s,destination);
    if (!exit) return;
    const label=collecting ? exit.final ? '定位公会' : '定位返程' : exit.final ? '定位入口' : '定位出口';
    return {id:exit.id,label,detail:exit.detail};
}
type BountyTrail = { target?:FieldBounty; witness?:false; notice?:false }
    | { target:FieldBounty; witness:true; notice?:false } | { target:FieldBounty; notice:true; witness?:false };
export type MapTrail = (BountyTrail & {hub?:undefined})
    | {hub:HubRouteId; target?:undefined; witness?:false; notice?:false};

/** Store intent only. Never accept a saved coordinate, reward or NPC as a route. */
export function savedMapTrail(trail?:MapTrail) {
    if (trail?.hub) return {kind:'hub',route:trail.hub};
    if (trail) return {bountyId:trail.target?.id ?? RIVETJAW_BOUNTY,kind:trail.witness ? 'witness' : trail.notice ? 'notice' : 'hunt'};
}

export function restoreMapTrail(s:Save, raw:unknown):MapTrail | undefined {
    if (!raw || typeof raw!=='object') return;
    const {bountyId,kind,route}=raw as {bountyId?:unknown;kind?:unknown;route?:unknown};
    if (kind==='hub') {
        const active=hubRoutes(s.flags).find(stop=>stop.id===route);
        return active && {hub:active.id};
    }
    if (!s.flags.R01_HOME) return;
    if (kind!=='hunt' && kind!=='witness' && kind!=='notice') return;
    if (bountyId===RIVETJAW_BOUNTY) {
        const status=rivetjawStatus(s);
        if (kind==='hunt' && (status==='pending' || (status==='wanted' && s.flags.R01_BOUNTY_NOTICE))) return {};
        return;
    }
    const target=fieldBounties.find(b=>b.id===bountyId);
    if (!target) return;
    if (!s.rewards[target.id] && !fieldBountySeen(s.flags,target.id))
        return kind==='notice' ? {target,notice:true} : undefined;
    if (kind==='witness') return {target,witness:true};
    if (s.rewards[target.id]!=='claimed') return {target};
}

export function trailWaypoint(maps:MapRegistry,s:Save,trail:MapTrail) {
    if (trail.hub) {
        const stop=hubRoutes(s.flags).find(row=>row.id===trail.hub);
        if (!stop) return;
        if (s.map.mapId!==stop.mapId) return nextExit(maps,s,stop.mapId);
        return fieldMarkers(maps[stop.mapId],s).find(m=>m.id===stop.objectId);
    }
    // A rumor may guide the player to the public counter, but never marks the hunt as accepted.
    if (trail.notice && !s.rewards[trail.target.id] && !fieldBountySeen(s.flags,trail.target.id)) {
        if (!s.flags.R01_HOME) return;
        const guild='r01_town_room_guild';
        if (s.map.mapId!==guild) return nextExit(maps,s,guild);
        return fieldMarkers(maps[guild],s).find(m=>m.id===HUNTER_OFFICE);
    }
    return trail.witness ? witnessWaypoint(maps,s,trail.target) : bountyWaypoint(maps,s,trail.target);
}

export function fieldMarkers(map: MapDefinition, s: Save): FieldMarker[] {
    const resolved = s.mapChanges[map.id]?.resolvedIds || [];
    const marks: FieldMarker[] = [];
    for (const object of map.objects) {
        const point = object.resident ?? object;
        if (object.buried && !buriedSignalVisible(s,object.id) || fieldConcealed(map,s.flags,point.x,point.y)
            || object.unlockFlag && !s.flags[object.unlockFlag] || resolved.includes(object.id)) continue;
        const role = object.kind === 'visible-enemy' ? 'threat' : 'site';
        const residentName = (map.parentTownId || map.campCode) && object.resident ? chapterNpcProfile(map.id,object.id,map.parentTownId)?.name : undefined;
        const searched = !object.buried && !fieldContainer(object) && s.flags[object.id]
            && (object.fieldAction==='foot-cache' || object.fieldAction==='salvage');
        const name = residentName ?? chapterObjectLabel(s.flags,object);
        marks.push({ id:object.id, x:point.x, y:point.y, name:searched ? name+'（已搜）' : name, role, color:markerColors[role] });
        // The clerk stands behind an impassable desk. Keep the regular NPC marker and guide hunters to its customer side.
        if (object.id===HUNTER_OFFICE && (rivetjawStatus(s)==='pending' || fieldBounties.some(b=>s.rewards[b.id]==='pending'))) {
            marks.push({id:'claim.'+object.id,x:object.x,y:object.y,name:'领赏柜台',role:'site',color:markerColors.site});
        }
    }
    for (const bounty of fieldBounties) {
        if (map.id!==bounty.mapId || s.rewards[bounty.id] || !fieldBountySeen(s.flags,bounty.id)) continue;
        const id=huntingMarkerId(map,bounty);
        let marker=marks.find(m=>m.id===id);
        if (!marker && id.startsWith('hunt.')) {
            const point=huntingArea(map,s,bounty);
            if (point) {
                marker={id,...point,name:bounty.areaName,role:'site',color:markerColors.site};
                marks.push(marker);
            }
        }
        if (marker) {
            marker.name+=(marker.role==='threat' ? '、' : ' · ')+bounty.label;
            marker.role='threat'; marker.color=markerColors.threat;
            // A first call still needs the exact sign. Afterwards search the whole zone.
            if (!bounty.radio || s.flags[fieldRadioFlag(bounty.id)]) marker.searchZone=bounty.zoneId;
        }
    }
    for (const portal of map.portals) {
        if (!entranceVisible(map,s,portal)) continue;
        const sign = marks.find(m => m.role === 'site' && m.x === portal.x && m.y === portal.y)
            ?? marks.find(m => m.role === 'site' && m.id.startsWith('landmark.') && Math.abs(m.x-portal.x) + Math.abs(m.y-portal.y) <= 2);
        if (sign) {
            sign.role = 'exit'; sign.color = markerColors.exit; sign.x = portal.x; sign.y = portal.y;
        } else {
            const route = portal.fareKind==='ferry' ? (portal.requiresMode==='walk'?'步行船':'载车船')
                : portal.id.endsWith('.causeway')?'闸顶' : portal.id.endsWith('.saltflats')?'盐滩':'';
            const name=(route ? route+'往' : '通往')+(destinations[portal.targetMapId] || '邻区');
            marks.push({id:portal.id,x:portal.x,y:portal.y,name,role:'exit',color:markerColors.exit});
        }
    }
    const p = s.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components.position!;
    for (const { components } of s.ecs.entities) {
        const { identity, position: tank, vehicle } = components;
        if (identity?.persistentId === TANK && !firstVehicleAvailable(s.flags)) continue;
        if (vehicle && tank?.mapId === map.id && !fieldConcealed(map,s.flags,tank.x,tank.y)) {
            marks.push({id:identity!.persistentId,x:tank.x,y:tank.y,name:identity!.persistentId === TANK ? '停车处' : vehicle.name || '战车',
                role:'vehicle',color:markerColors.vehicle});
        }
    }
    if (p.mapId === map.id) marks.push({id:HERO,x:p.x,y:p.y,name:'当前位置',role:'player',color:markerColors.player});
    return marks;
}
