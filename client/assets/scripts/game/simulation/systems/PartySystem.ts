import { chapterItems, chapterSupply, supplyEffectText } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { prepareBattleEquipment } from '../ChapterServices';
import { chapterLine } from '../ChapterDialogue';
import { canUseInventoryItem, inventoryHasSpace, inventoryOwner, isQuestItem, isVehicleCargo, markInventoryOwner } from '../InventoryOwnership';
import { applyTravel, prepareTravel } from './TravelSystem';
import type { TravelPlan } from './TravelSystem';
import type { BattleEquipmentAction } from '../contracts/BattleContracts';
import { interactionInReach, passable, portalAt } from '../../content/definitions/MapDefinition';
import type { LoadedCollision, MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, HERO, INVENTORY, isPersonalSlot, personalEquipmentSlots } from '../contracts/Contracts';
import type { Components, PartyRole, Position, Snapshot, VehiclePartSlot } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, ReadonlyData, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { applySupply, nearVehicle, planSupply, tankDriveReady, vehicleName, vehiclePartCondition, vehiclePartLabels, vehiclePartSlots } from './VehicleSystem';

export type PartyCommand =
    | { type: 'Party'; action: 'recruit'; objectId: string }
    | { type: 'Party'; action: 'revive'; objectId: string }
    | { type: 'Party'; action: 'assign'; memberId: string; vehicleId: string }
    | { type: 'Party'; action: 'carry'; memberId: string }
    | { type: 'Party'; action: 'loadout'; memberId: string; gear: BattleEquipmentAction }
    | { type: 'Party'; action: 'service'; vehicleId: string; slot: VehiclePartSlot; toolId?: string }
    | { type: 'Party'; action: 'formation'; mode: 'walk' | 'drive' }
    | { type: 'Party'; action: 'moveItem'; instanceId: string; ownerId: string }
    | { type: 'Party'; action: 'discardItem'; instanceId: string }
    | { type: 'Party'; action: 'useItem'; instanceId: string };

const memberDefaults = chapterProgress.partyMembers;
export const companionIds: readonly string[] = Object.values(memberDefaults).map(role => role.id);
export const roleNames: Record<PartyRole, string> = { mechanic:'机械师', fighter:'格斗家' };
export const fieldRepairKit = 'item.r01.repair_kit';

type MemberUnit = { member: Entity; actor: Components['actor']; info: Components['partyMember']; driver: Components['driver']; position: Position };
type PartyPlan =
    | { action:'recruit'; data: Required<Pick<Components,'identity'|'position'|'actor'|'driver'|'partyMember'>>; flag:string; objectId:string }
    | { action:'assign'; member:Entity; driver:Components['driver']; text:string }
    | { action:'carry'; member:Entity; info:Components['partyMember']; text:string }
    | { action:'loadout'; member:Entity; actor:Components['actor']; info:Components['partyMember']; inventory:Entity; bag:Components['inventory']; text:string }
    | { action:'revive'; members:MemberUnit[] }
    | { action:'service'; entity:Entity; vehicle:Components['vehicle']; inventory:Entity; bag:Components['inventory']; text:string }
    | { action:'inventory'; inventory:Entity; bag:Components['inventory']; text:string;
        treatment?: { entity:Entity; actor?:Components['actor']; vehicle?:Components['vehicle'] } }
    | { action:'formation'; lead?: ModePlan; companions: ModePlan[]; text:string };

type ModePlan = Extract<TravelPlan,{kind:'mode'}>;
type Holder = { id: string; name: string; vehicle: boolean };
type HolderData = Partial<Pick<Components,'identity'|'position'|'actor'|'partyMember'|'vehicle'>>;

function inventoryHolder(data: ReadonlyData<HolderData>, leader: ReadonlyData<Position>, footprint: number): Holder | undefined {
    if (!data.identity || !data.position) return;
    const id = data.identity.persistentId;
    if (id === HERO) return { id, name:'主角', vehicle:false };
    if (data.partyMember && data.actor && data.actor.hp > 0 && !data.partyMember.recovery && data.position.mapId === leader.mapId)
        return { id, name:data.partyMember.name, vehicle:false };
    if (data.vehicle && nearVehicle(leader,data.position,footprint))
        return { id, name:vehicleName(data.vehicle), vehicle:true };
}

export function inventoryHolders(snapshot: ReadonlyData<Snapshot>, map: MapDefinition): Holder[] {
    const leader = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components.position!;
    return snapshot.ecs.entities.flatMap(({components}) => {
        const holder = inventoryHolder(components,leader,map.vehicleFootprint || 1);
        return holder ? [holder] : [];
    });
}

function formationPlan(ecs: World<Components>, state: GameState, map: MapDefinition, hero: Entity, members: MemberUnit[],
    mode: 'walk' | 'drive', collision?: LoadedCollision): PartyPlan | { error: string } {
    if (!['walk','drive'].includes(mode)) return fail('无效的乘降指令。');
    const heroDriver = ecs.get(hero,'driver');
    const tanks = ecs.query('vehicle','identity','position').filter(entity => tankDriveReady(ecs.get(entity,'vehicle')));
    const used = new Set([heroDriver.vehicleId, heroDriver.towedVehicleId, ...members.map(member => member.driver.vehicleId)]);
    const command = { type:'ChangeTravelMode' as const, mode };
    const tryMove = (actor: string, id: string): ModePlan | undefined => {
        const result = prepareTravel(ecs,actor,map,state.flags,command,collision,id);
        return 'kind' in result && result.kind === 'mode' ? result : undefined;
    };
    const current = vehicleEntity(ecs,heroDriver.vehicleId);
    const lead = heroDriver.mode !== mode && (mode === 'walk' || current !== undefined && tanks.includes(current))
        ? tryMove(HERO,heroDriver.vehicleId) : undefined;
    const companions: ModePlan[] = [];
    for (const { info, actor, driver } of members) {
        if (info.recovery || actor.hp <= 0 || driver.mode === mode) continue;
        if (mode === 'walk') {
            const plan = tryMove(driver.actorId,driver.vehicleId);
            if (plan) companions.push(plan);
            continue;
        }
        for (const tank of tanks) {
            const id = ecs.get(tank,'identity').persistentId;
            if (used.has(id)) continue;
            const plan = tryMove(driver.actorId,id);
            if (!plan) continue;
            used.add(id); companions.push(plan); break;
        }
    }
    const count = Number(!!lead) + companions.length;
    if (!count) return fail(mode === 'drive' ? '附近没有队员可登上的战车。' : '没有可在这里下车的队员。');
    return { action:'formation', lead, companions, text:count+' 名队员已'+(mode === 'drive' ? '登车。' : '下车。') };
}

function fail(error: string): { error: string } { return { error }; }
function inventoryHoldersForMembers(lead: string, members: MemberUnit[]): Set<string> {
    return new Set([lead, ...members.filter(member => !member.info.recovery).map(member => member.driver.actorId)]);
}
function memberUnits(ecs: World<Components>): MemberUnit[] {
    return ecs.query('partyMember','identity','actor','position','driver').map(member => ({
        member, actor: ecs.get(member,'actor'), info: ecs.get(member,'partyMember'),
        driver: ecs.get(member,'driver'), position: ecs.get(member,'position'),
    }));
}
function vehicleEntity(ecs: World<Components>, id: string): Entity | undefined {
    return ecs.query('identity','vehicle','position').find(entity => ecs.get(entity,'identity').persistentId === id);
}
export function vehicleControlledByMember(ecs: World<Components>, id: string): boolean {
    return ecs.query('partyMember','driver').some(entity => {
        const driver = ecs.get(entity,'driver');
        return driver.mode === 'drive' && driver.vehicleId === id;
    });
}
export function isAidPoint(object: Pick<MapObject,'id'|'fieldAction'|'recoveryPoint'>): boolean {
    return object.recoveryPoint === true || object.fieldAction === 'rest' || object.id === 'facility.r01.father';
}

export function prepareParty(ecs: World<Components>, state: GameState, map: MapDefinition, command: PartyCommand,
    object?: MapObject, collision?: LoadedCollision): PartyPlan | { error: string } {
    const hero = requireEntity(ecs,HERO,'driver','position'), heroDriver = ecs.get(hero,'driver');
    const position = ecs.get(hero,'position'), members = memberUnits(ecs), size = map.vehicleFootprint || 1;
    if (command.action === 'moveItem' || command.action === 'discardItem' || command.action === 'useItem') {
        const inventory = requireEntity(ecs,INVENTORY,'inventory'), bag = ecs.get(inventory,'inventory');
        const index = bag.items.findIndex(item => item.instanceId === command.instanceId);
        if (index < 0) return fail('可用库存中没有这件物品。');
        const item = bag.items[index], owner = inventoryOwner(item);
        const findHolder = (id: string) => {
            const entity = ecs.query('identity','position').find(candidate => ecs.get(candidate,'identity').persistentId === id);
            if (entity === undefined) return;
            return inventoryHolder({identity:ecs.get(entity,'identity'),position:ecs.get(entity,'position'),
                ...(ecs.has(entity,'actor','partyMember') ? {actor:ecs.get(entity,'actor'),partyMember:ecs.get(entity,'partyMember')} : {}),
                ...(ecs.has(entity,'vehicle') ? {vehicle:ecs.get(entity,'vehicle')} : {})},position,size);
        };
        if (!findHolder(owner)) return fail('请靠近持有这件物品的队员或战车。');
        const title = chapterItems[item.templateId].name;
        if (command.action === 'useItem') {
            const supply = chapterSupply(item.templateId);
            if (!supply?.exploration) return fail('这件物品无法在探索中使用。');
            const targetCar = isVehicleCargo(item.templateId) ? vehicleEntity(ecs,owner) : undefined;
            const target = targetCar ?? ecs.query('identity','actor').find(entity=>ecs.get(entity,'identity').persistentId===owner);
            if (target === undefined) return fail('无法找到使用目标。');
            const actor = ecs.get(targetCar === undefined ? target : hero,'actor');
            const driving = targetCar !== undefined && ecs.query('driver')
                .some(entity=>{const driver=ecs.get(entity,'driver'); return driver.mode==='drive' && driver.vehicleId===owner;});
            const vehicle = targetCar === undefined ? undefined : ecs.get(targetCar,'vehicle');
            const plan = planSupply(supply,'exploration',actor,vehicle,{driving,atVehicle:targetCar!==undefined});
            if (plan.error === 'vehicle') return fail('请在车辆旁或乘车后使用。');
            if (plan.error === 'clean') return fail('当前没有酸蚀。');
            if (plan.error) return fail('已经补满。');
            applySupply(supply,plan.amount,actor,vehicle);
            bag.items.splice(index,1);
            return {action:'inventory',inventory,bag,treatment:targetCar===undefined ? {entity:target,actor} : {entity:target,vehicle},
                text:'使用'+title+'，'+supplyEffectText(supply,plan.amount)+'。'};
        }
        if (command.action === 'discardItem') {
            if (isQuestItem(item.templateId) || item.templateId === chapterProgress.h07Reward.templateId)
                return fail('重要物品必须随身保留。');
            bag.items.splice(index,1);
            return {action:'inventory',inventory,bag,text:'已丢弃' + title + '。'};
        }
        const target = findHolder(command.ownerId);
        if (!target || target.id === owner || target.vehicle !== isVehicleCargo(item.templateId))
            return fail('请选择附近的对应库存。');
        if (!inventoryHasSpace(bag.items,target.id,item.templateId)) return fail('目标库存没有空位。');
        markInventoryOwner(item,target.id);
        return {action:'inventory',inventory,bag,text:'已将' + title + '交给' + target.name + '。'};
    }
    if (!state.flags.R01_HOME) return fail('先回锈河镇报平安。');
    if (command.action === 'formation') return formationPlan(ecs,state,map,hero,members,command.mode,collision);
    if (command.action === 'recruit' || command.action === 'revive') {
        if (!object || command.objectId !== object.id || heroDriver.mode !== 'walk' || !interactionInReach(object,position))
            return fail('请下车并走到对方面前。');
        if (command.action === 'revive') {
            const carried = members.filter(member => member.info.recovery === 'carried');
            return isAidPoint(object) && carried.length > 0 ? { action:'revive', members:carried } : fail('没有可以在这里接受救治的队员。');
        }
        const role = object.recruitment;
        if (!role || !Object.prototype.hasOwnProperty.call(memberDefaults,role)) return fail('对方没有请求加入。');
        const definition = memberDefaults[role];
        if (state.flags[definition.flag] || members.some(member => member.info.role === role)) return fail('这位队员已经登记。');
        if (role === 'fighter' && !state.flags[memberDefaults.mechanic.flag]) return fail('先在松原镇邀请温缆。');
        if (object.requiresFlag && !state.flags[object.requiresFlag]) return fail(role === 'mechanic'
            ? '先清除回潮堤站东堤的游荡群，疏通检修通道。' : '同行条件还没有满足。');
        const home = { x:position.x, y:position.y, facing:position.facing, mapId:map.id };
        return { action:'recruit', flag:definition.flag, objectId:object.id, data:{
            identity:{persistentId:definition.id,kind:'actor',templateId:definition.id},
            actor:{ hp:definition.maxHp,maxHp:definition.maxHp,level:Math.max(1, ecs.get(requireEntity(ecs,HERO,'actor'),'actor').level - definition.levelBehind),
                drivingTalent:definition.drivingTalent,footTalent:definition.footTalent },
            position:home, driver:{actorId:definition.id,vehicleId:'',mode:'walk'},
            partyMember:{ role,name:object.label,home },
        }};
    }
    if (command.action === 'service') {
        if (!members.some(member=>member.info.role==='mechanic' && !member.info.recovery && member.actor.hp>0
            && member.position.mapId===position.mapId))
            return fail('需要能行动的机械师。');
        const entity = vehicleEntity(ecs, command.vehicleId);
        if (entity === undefined || !vehiclePartSlots.includes(command.slot)
            || !nearVehicle(position,ecs.get(entity,'position'),size)) return fail('请靠近待维修的战车。');
        const vehicle = ecs.get(entity,'vehicle');
        if (vehicle.rental) return fail('租用车辆交由工坊维修。');
        if (vehiclePartCondition(vehicle,command.slot) !== 'damaged') return fail('野外维修只能修复破损部件。');
        const inventory = requireEntity(ecs,INVENTORY,'inventory'), bag = ecs.get(inventory,'inventory');
        const localHolders = inventoryHoldersForMembers(heroDriver.actorId,members.filter(member=>member.position.mapId===position.mapId));
        const part = bag.items.findIndex(item=>item.templateId===fieldRepairKit
            && (!command.toolId || item.instanceId===command.toolId) && localHolders.has(inventoryOwner(item)));
        if (part<0) return fail('需要一件修理工具。');
        bag.items.splice(part,1);
        if (vehicle.partDamage) delete vehicle.partDamage[command.slot];
        return {action:'service',entity,vehicle,inventory,bag,text:'机械师已修复' + vehiclePartLabels[command.slot] + '。'};
    }

    const member = members.find(candidate=>candidate.driver.actorId===command.memberId);
    if (!member) return fail('没有找到这位队员。');
    if (command.action === 'carry') {
        if (member.info.recovery !== 'down' || heroDriver.mode !== 'walk' || !nearVehicle(position,member.position,1))
            return fail('请步行靠近失去战斗能力的队员，再带回救治。');
        return {action:'carry',member:member.member,info:{...member.info,recovery:'carried'},text:'已接回' + member.info.name + '，请去休息点救治。'};
    }
    if (member.info.recovery || member.actor.hp<=0) return fail('请先救治队员。');
    if (command.action==='loadout') {
        const inventory=requireEntity(ecs,INVENTORY,'inventory'), bag=ecs.get(inventory,'inventory');
        const tank=vehicleEntity(ecs,heroDriver.vehicleId)!;
        const gear=command.gear;
        if (!gear || gear.type!=='Equip' || !['equip','unequip'].includes(gear.action)) return fail('请选择要更换的人物装备。');
        const plan=prepareBattleEquipment({ actor:member.actor, hero:member.position, driver:member.driver,
            tank:ecs.get(tank,'position'), vehicle:ecs.get(tank,'vehicle'), flags:state.flags, sequence:state.commandSequence+1,
            inventory:{...bag,equippedIds:member.info.mounts} },gear);
        if ('error' in plan) return plan;
        const {equippedIds,...rest}=plan.party.inventory;
        return {action:'loadout',member:member.member,actor:plan.party.actor,info:{...member.info,mounts:equippedIds},inventory,
            bag:{...rest,equippedIds:bag.equippedIds},text:member.info.name+'：'+plan.text};
    }
    if (!command.vehicleId) {
        if (member.driver.mode === 'walk') return fail('这位队员正在步行。');
        return { action:'assign', member:member.member, driver:{actorId:member.driver.actorId,vehicleId:'',mode:'walk'},
            text:member.info.name + '已下车。' };
    }
    if (member.driver.mode === 'drive') return fail('请先让这位队员下车。');
    const id=command.vehicleId, entity=vehicleEntity(ecs,id);
    if (entity===undefined || heroDriver.vehicleId===id || heroDriver.towedVehicleId===id || vehicleControlledByMember(ecs,id))
        return fail('这辆车已分配，或正在被拖行。');
    const vehicle=ecs.get(entity,'vehicle');
    if (!tankDriveReady(vehicle) || !nearVehicle(position,ecs.get(entity,'position'),size)) return fail('请靠近空闲且可行驶的战车。');
    return { action:'assign', member:member.member, driver:{actorId:member.driver.actorId,vehicleId:id,mode:'drive'},
        text:member.info.name + '接手了' + vehicleName(vehicle) + '。' };
}

export function applyParty(ecs: World<Components>, state: GameState, plan: PartyPlan, emit: Emit): void {
    let text: string;
    if (plan.action === 'recruit') {
        ecs.create(plan.data); state.flags[plan.flag]=true;
        const changes=state.mapChanges[plan.data.position.mapId] ??= {resolvedIds:[]};
        if (!changes.resolvedIds.includes(plan.objectId)) changes.resolvedIds.push(plan.objectId);
        const {name, role}=plan.data.partyMember;
        text=name+'以'+roleNames[role]+'的身份加入。';
        ecs.flush();
        emit('Interaction',{id:'Party',partyAction:plan.action,text},{
            mapId:state.map.mapId,objectId:plan.objectId,lines:[
                {kind:'speech',speakerId:plan.objectId,speakerName:name,portraitKey:'speaker-npc',text:chapterLine('companion.'+role+'.joined')},
                {kind:'narration',text},
            ],
        });
        return;
    } else if (plan.action==='inventory') {
        ecs.set(plan.inventory,'inventory',plan.bag);
        const effect = plan.treatment;
        if (effect?.actor) ecs.set(effect.entity,'actor',effect.actor);
        if (effect?.vehicle) ecs.set(effect.entity,'vehicle',effect.vehicle);
        text=plan.text;
    } else if (plan.action==='formation') {
        if (plan.lead) applyTravel(ecs,state.map,plan.lead,emit);
        for (const member of plan.companions) {
            ecs.set(member.actor,'driver',{...member.driver,vehicleId:member.driver.mode==='walk' ? '' : member.driver.vehicleId});
            ecs.set(member.actor,'position',member.position);
            if (member.vehicle!==undefined) ecs.set(member.vehicle,'position',member.position);
        }
        text=plan.text;
    } else if (plan.action==='assign') {
        ecs.set(plan.member,'driver',plan.driver); text=plan.text;
    } else if (plan.action==='carry') {
        ecs.set(plan.member,'partyMember',plan.info); text=plan.text;
    } else if (plan.action==='loadout') {
        ecs.set(plan.member,'actor',plan.actor);
        ecs.set(plan.member,'partyMember',plan.info);
        ecs.set(plan.inventory,'inventory',plan.bag);
        text=plan.text;
    } else if (plan.action==='service') {
        ecs.set(plan.entity,'vehicle',plan.vehicle); ecs.set(plan.inventory,'inventory',plan.bag); text=plan.text;
    } else {
        for (const {member,actor,info} of plan.members) {
            delete info.recovery;
            delete actor.corrosion;
            ecs.set(member,'actor',{...actor,hp:actor.maxHp});
            ecs.set(member,'partyMember',info);
        }
        text=plan.members.map(member=>member.info.name).join('、')+'已恢复，可以继续同行。';
    }
    ecs.flush();
    emit('Interaction',{id:'Party',partyAction:plan.action,text});
}

export function finishPartyBattle(ecs: World<Components>, state: GameState, rescue = false): void {
    for (const {member,actor,info,driver} of memberUnits(ecs)) {
        const incapacitated = state.battle?.outcome === 'defeat' && ecs.has(member,'battleUnit')
            && !!ecs.get(member,'battleUnit').paralysisTurns;
        if (actor.hp > 0 && !incapacitated || !rescue && info.recovery === 'carried') continue;
        if (incapacitated && actor.hp > 0) ecs.set(member,'actor',{...actor,hp:0});
        ecs.set(member,'partyMember',{...info,recovery:'down'});
        ecs.set(member,'position',info.home);
        ecs.set(member,'driver',{actorId:driver.actorId,mode:'walk',vehicleId:''});
    }
    const hero=requireEntity(ecs,HERO,'actor');
    const actor=ecs.get(hero,'actor');
    if (state.battle?.outcome !== 'defeat' && actor.hp===0) ecs.set(hero,'actor',{...actor,hp:1});
    ecs.flush();
}

export function followParty(ecs: World<Components>, map: MapDefinition, flags: Record<string, boolean>,
    collision?: LoadedCollision, atFootEntrance = false): void {
    if (!ecs.query('partyMember').length) return;
    const hero = requireEntity(ecs,HERO,'driver','position');
    const lead=ecs.get(hero,'position'), forward=DIRECTIONS[lead.facing];
    const used: Position[]=[lead];
    const actors=memberUnits(ecs);
    actors.forEach(({member,driver,info}, index) => {
        if (info.recovery==='down') return;
        const entity=driver.mode==='drive' ? vehicleEntity(ecs,driver.vehicleId) : undefined;
        const distance = index + 1;
        const driving = entity !== undefined && !atFootEntrance && tankDriveReady(ecs.get(entity,'vehicle'));
        const follow = [{x:lead.x-forward.x*distance,y:lead.y-forward.y*distance}, {x:lead.x+forward.y,y:lead.y-forward.x},
            {x:lead.x-forward.y,y:lead.y+forward.x}, lead];
        const choose = (mode:'walk'|'drive') => follow.find(point=>!portalAt(map,point)
            && (point===lead || !used.some(p=>p.x===point.x&&p.y===point.y)) && passable(map,point,mode,collision));
        const drivePoint=driving && choose('drive');
        const point=drivePoint || choose('walk') || lead;
        const next={x:point.x,y:point.y,mapId:lead.mapId,facing:lead.facing};
        ecs.set(member,'position',next); used.push(next);
        if (entity !== undefined) {
            if (drivePoint) ecs.set(entity,'position',next);
            else ecs.set(member,'driver',{...driver,mode:'walk',vehicleId:''});
        }
    });
    ecs.flush();
}

export function partyControls(snapshot: ReadonlyData<Snapshot>, map: MapDefinition): Array<{label:string;detail?:string;command:PartyCommand}> {
    const entities=snapshot.ecs.entities.map(entry=>entry.components);
    const hero=entities.find(entry=>entry.identity?.persistentId===HERO)!;
    const result: Array<{label:string;detail?:string;command:PartyCommand}> = [];
    const inUse = new Set(entities.flatMap(entry=>entry.driver?.mode==='drive' ? [entry.driver.vehicleId] : []));
    const size=map.vehicleFootprint || 1;
    const candidates = entities.filter(entry=>entry.vehicle && entry.identity?.persistentId!==hero.driver!.vehicleId
        && entry.identity?.persistentId!==hero.driver!.towedVehicleId && !inUse.has(entry.identity!.persistentId)
        && tankDriveReady(entry.vehicle) && nearVehicle(hero.position!,entry.position!,size));
    const members=entities.filter(entry=>entry.partyMember);
    const bag=entities.find(entry=>entry.inventory)?.inventory;
    if (snapshot.flags.R01_HOME) {
        const canBoard = hero.driver!.mode==='walk' || members.some(entry=>entry.driver?.mode==='walk' && !entry.partyMember!.recovery);
        const canLeave = entities.some(entry=>entry.driver?.mode==='drive');
        if (canBoard) result.push({label:'全员登车',detail:'有可用车辆的队员登车',command:{type:'Party',action:'formation',mode:'drive'}});
        if (canLeave) result.push({label:'全员下车',command:{type:'Party',action:'formation',mode:'walk'}});
    }
    for (const entry of members) {
        const id=entry.identity!.persistentId, name=entry.partyMember!.name;
        if (entry.partyMember!.recovery==='down' && hero.driver!.mode==='walk' && nearVehicle(hero.position!,entry.position!,1))
            result.push({label:'接回'+name, command:{type:'Party',action:'carry',memberId:id}});
        if (entry.partyMember!.recovery) continue;
        if (entry.driver!.mode==='drive') result.push({label:name+'下车', command:{type:'Party',action:'assign',memberId:id,vehicleId:''}});
        else {
            for (const car of candidates) result.push({label:name+'驾驶'+vehicleName(car.vehicle!),
                command:{type:'Party',action:'assign',memberId:id,vehicleId:car.identity!.persistentId}});
            const owned=bag?.items.filter(item=>canUseInventoryItem(item,id)) ?? [];
            for (const templateId of Array.from(new Set(owned.map(item=>item.templateId)))) {
                const def=chapterItems[templateId], slot=def?.slot;
                if (!slot || !isPersonalSlot(slot) || entry.actor![slot]===templateId) continue;
                const item=owned.find(piece=>piece.templateId===templateId)!;
                result.push({label:name+'装备'+def.name,command:{type:'Party',action:'loadout',memberId:id,
                    gear:{type:'Equip',action:'equip',instanceId:item.instanceId}}});
            }
            for (const slot of personalEquipmentSlots) {
                const def=chapterItems[entry.actor![slot] || ''];
                if (def) result.push({label:name+'卸下'+def.name, command:{type:'Party',action:'loadout',memberId:id,
                    gear:{type:'Equip',action:'unequip',slot}}});
            }
        }
    }
    result.push(...fieldRepairOptions(snapshot,map));
    return result;
}

export function fieldRepairOptions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, toolId?: string): Array<{
    label: string; detail: string; command: Extract<PartyCommand,{action:'service'}>
}> {
    const entries = snapshot.ecs.entities.map(entry=>entry.components);
    const hero = entries.find(entry=>entry.identity?.persistentId===HERO)!;
    const bag = entries.find(entry=>entry.identity?.persistentId===INVENTORY)?.inventory;
    const holders = new Set(inventoryHolders(snapshot,map).filter(holder=>!holder.vehicle).map(holder=>holder.id));
    if (!bag?.items.some(item=>item.templateId===fieldRepairKit && (!toolId || item.instanceId===toolId) && holders.has(inventoryOwner(item))) ||
        !entries.some(entry=>entry.partyMember?.role==='mechanic' && holders.has(entry.identity!.persistentId))) return [];
    return entries.flatMap(entry=>{
        if (!entry.vehicle || entry.vehicle.rental || !nearVehicle(hero.position!,entry.position!,map.vehicleFootprint || 1)) return [];
        return vehiclePartSlots.filter(slot=>vehiclePartCondition(entry.vehicle!,slot)==='damaged').map(slot=>({
            label:'修复'+vehicleName(entry.vehicle!)+'的'+vehiclePartLabels[slot],detail:'消耗一件修理工具',
            command:{type:'Party',action:'service',vehicleId:entry.identity!.persistentId,slot,...(toolId ? {toolId} : {})},
        }));
    });
}

export function partySummary(snapshot: ReadonlyData<Snapshot>): string {
    return snapshot.ecs.entities.flatMap(({components:entry})=>{
        const member=entry.partyMember;
        if (!member) return [];
        const drive=entry.driver!.mode==='drive';
        return [member.name + ' · ' + roleNames[member.role] + ' Lv.' + entry.actor!.level + '　HP ' + entry.actor!.hp + '/' + entry.actor!.maxHp
            + (member.recovery==='down' ? '　待接回' : member.recovery==='carried' ? '　待救治' : drive ? '　驾驶中' : '　步行')];
    }).join('\n');
}

export function validateParty(ecs: World<Components>, maps: MapRegistry, flags: Record<string, boolean>, instanceKeys: Set<string>): number {
    const members=memberUnits(ecs), used=new Set<string>();
    const hero=ecs.get(requireEntity(ecs,HERO,'driver'),'driver');
    used.add(hero.vehicleId);
    if (hero.towedVehicleId) used.add(hero.towedVehicleId);
    if (members.length > 2 || ecs.query('partyMember').length !== members.length) throw new Error('Invalid party roster');
    for (const {member,actor,info,driver,position} of members) {
        const definition=Object.prototype.hasOwnProperty.call(memberDefaults,info.role) && memberDefaults[info.role];
        const identity=ecs.get(member,'identity');
        if (!definition || identity.kind !== 'actor' || identity.persistentId !== definition.id || !flags[definition.flag]
            || driver.actorId !== identity.persistentId || !info.name || !['walk','drive'].includes(driver.mode)
            || (info.recovery!==undefined && !['down','carried'].includes(info.recovery))) throw new Error('Invalid party member');
        if (![actor.hp,actor.maxHp,actor.level,actor.drivingTalent,actor.footTalent,actor.experience ?? 0]
            .every(value=>Number.isSafeInteger(value) && value>=0) || actor.maxHp<1 || actor.hp>actor.maxHp || actor.level<1
            || (!!info.recovery !== (actor.hp===0))) throw new Error('Invalid party member condition');
        if (info.mounts!==undefined && (!info.mounts || typeof info.mounts!=='object' || Array.isArray(info.mounts))) throw new Error('Invalid member mounts');
        for (const slot of personalEquipmentSlots) {
            const template=actor[slot], id=info.mounts?.[slot];
            if (template && (chapterItems[template]?.slot!==slot || typeof id!=='string' || !id || instanceKeys.has(id)))
                throw new Error('Invalid companion equipment');
            if (!template && id!==undefined) throw new Error('Unowned companion equipment');
            if (id) instanceKeys.add(id);
        }
        if (Object.keys(info.mounts ?? {}).some(slot=>!isPersonalSlot(slot))) throw new Error('Invalid companion equipment slot');
        for (const [p,mode] of [[position,driver.mode],[info.home,'walk']] as const) {
            if (!p || !maps[p.mapId] || !Object.prototype.hasOwnProperty.call(DIRECTIONS,p.facing)
                || !passable(maps[p.mapId],p,mode)) throw new Error('Invalid party position');
        }
        if (driver.mode==='drive') {
            const vehicle=vehicleEntity(ecs,driver.vehicleId);
            if (vehicle===undefined || used.has(driver.vehicleId) || info.recovery
                || JSON.stringify(ecs.get(vehicle,'position'))!==JSON.stringify(position)) throw new Error('Invalid companion driver link');
            used.add(driver.vehicleId);
        } else if (driver.vehicleId) throw new Error('A companion on foot cannot reserve a vehicle');
    }
    for (const definition of Object.values(memberDefaults))
        if (flags[definition.flag] && !members.some(member=>member.driver.actorId===definition.id)) throw new Error('Missing registered party member');
    return members.length;
}
