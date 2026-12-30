import { chapterItems, chapterSupply, supplyEffectText } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { actorAttributes, fieldBreakRepairLevel, hpPerLevel, levelExperience, professions, skillRank, startingProficiency, trainSkill } from '../ActorProgression';
import { prepareBattleEquipment } from '../ChapterServices';
import { chapterLine, chapterNpcProfile, chapterSpeech } from '../ChapterDialogue';
import { inventoryHasSpace, inventoryItemName, inventoryOwner, canDiscardItem, isVehicleCargo, markInventoryOwner } from '../InventoryOwnership';
import { activateVehicleEquipment, applyTravel, prepareTravel } from './TravelSystem';
import type { TravelPlan } from './TravelSystem';
import type { BattleEquipmentAction } from '../contracts/BattleContracts';
import { interactionInReach, movementBarrier, passable, portalAt } from '../../content/definitions/MapDefinition';
import type { LoadedCollision, MapDefinition, MapObject, MapRegistry } from '../../content/definitions/MapDefinition';
import { DIRECTIONS, HERO, INVENTORY, isPersonalSlot, personalEquipmentSlots, TANK, vehicleCamouflageDuration } from '../contracts/Contracts';
import type { Components, PartyRole, Position, Snapshot, VehiclePartSlot } from '../contracts/Contracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, ReadonlyData, World } from '../ecs/World';
import type { Emit, GameState } from './BattleSystem';
import { applySupply, nearVehicle, partDisabledByWear, planSupply, tankDriveReady, transferAmmo, travelDestination, vehicleName, vehiclePartCondition, vehiclePartLabels, vehiclePartSlots } from './VehicleSystem';
import { firstVehicleAvailable, hunterVehiclePending } from '../HunterStart';

export type PartyCommand =
    | { type: 'Party'; action: 'recruit'; objectId: string }
    | { type: 'Party'; action: 'revive'; objectId: string }
    | { type:'Party'; action:'swapDrivers'; memberId:string; vehicleId:string; otherId:string; otherVehicleId:string }
    | { type: 'Party'; action: 'assign'; memberId: string; vehicleId: string }
    | { type: 'Party'; action: 'carry'; memberId: string }
    | { type: 'Party'; action: 'loadout'; memberId: string; gear: BattleEquipmentAction }
    | { type: 'Party'; action: 'service'; vehicleId: string; slot: VehiclePartSlot; toolId?: string }
    | { type: 'Party'; action: 'formation'; mode: 'walk' | 'drive' }
    | { type: 'Party'; action: 'transferAmmo'; fromId: string; toId: string; ammoId: string; amount: number }
    | { type: 'Party'; action: 'moveItem'; instanceId: string; ownerId: string }
    | { type: 'Party'; action: 'discardItem'; instanceId: string }
    | { type: 'Party'; action: 'useItem'; instanceId: string; targetId?: string };

const memberDefaults = chapterProgress.partyMembers;
export const companionIds: readonly string[] = Object.values(memberDefaults).map(role => role.id);
export const roleNames: Record<PartyRole, string> = professions;
export const fieldRepairKit = 'item.r01.repair_kit';
export const isRepairTool = (id: string) => id===fieldRepairKit || id==='item.fc.b0';

type MemberUnit = { member: Entity; actor: Components['actor']; info: Components['partyMember']; driver: Components['driver']; position: Position };
type PartyPlan =
    | { action:'recruit'; data: Required<Pick<Components,'identity'|'position'|'actor'|'driver'|'partyMember'>>; flag:string; objectId:string }
    | { action:'assign'; move:ModePlan; text:string }
    | SwapPlan
    | { action:'carry'; member:Entity; info:Components['partyMember']; text:string }
    | { action:'loadout'; member:Entity; actor:Components['actor']; info:Components['partyMember']; inventory:Entity; bag:Components['inventory']; text:string }
    | { action:'revive'; members:MemberUnit[] }
    | { action:'service'; mechanic:Entity; entity:Entity; vehicle:Components['vehicle']; inventory:Entity; bag:Components['inventory']; text:string }
    | { action:'transferAmmo'; source:Entity; target:Entity; from:Components['vehicle']; to:Components['vehicle']; text:string }
    | { action:'inventory'; inventory:Entity; bag:Components['inventory']; text:string;
        treatment?: { entity:Entity; actor?:Components['actor']; vehicle?:Components['vehicle'];
            revival?: Pick<Components,'partyMember'|'driver'|'position'> } }
    | { action:'formation'; lead?: ModePlan; companions: ModePlan[]; text:string };

type ModePlan = Extract<TravelPlan,{kind:'mode'}>;
type Holder = { id: string; name: string; vehicle: boolean };
type HolderData = Partial<Pick<Components,'identity'|'position'|'actor'|'partyMember'|'vehicle'>>;

export function canReviveOnField(leader: ReadonlyData<Position>, mode: 'walk'|'drive',
    target: ReadonlyData<Partial<Components>>): boolean {
    if (target.actor?.hp !== 0) return false;
    if (target.partyMember?.recovery === 'carried') return true;
    return target.partyMember?.recovery === 'down' && mode === 'walk' && !!target.position
        && nearVehicle(leader,target.position,1);
}

function inventoryHolder(data: ReadonlyData<HolderData>, leader: ReadonlyData<Position>, footprint: number, heroName?: string): Holder | undefined {
    if (!data.identity || !data.position) return;
    const id = data.identity.persistentId;
    if (id === HERO) return { id, name:heroName || '主角', vehicle:false };
    if (data.partyMember && data.actor && data.actor.hp > 0 && !data.partyMember.recovery && data.position.mapId === leader.mapId)
        return { id, name:data.partyMember.name, vehicle:false };
    if (data.vehicle && nearVehicle(leader,data.position,footprint))
        return { id, name:vehicleName(data.vehicle), vehicle:true };
}

export function inventoryHolders(snapshot: ReadonlyData<Snapshot>, map: MapDefinition): Holder[] {
    const leader = snapshot.ecs.entities.find(entry => entry.components.identity?.persistentId === HERO)!.components.position!;
    return snapshot.ecs.entities.flatMap(({components}) => {
        if (components.identity?.persistentId === TANK && !firstVehicleAvailable(snapshot.flags)) return [];
        const holder = inventoryHolder(components,leader,map.vehicleFootprint || 1,snapshot.heroName);
        return holder ? [holder] : [];
    });
}

/** A companion can take a free car alongside either them or the leader giving the order. */
function companionMoves(ecs: World<Components>, state: GameState, map: MapDefinition, hero: Entity, members: MemberUnit[],
    collision?: LoadedCollision): ModePlan[] {
    const leader=ecs.get(hero,'driver'), here=ecs.get(hero,'position');
    const reserved=new Set([leader.vehicleId,leader.towedVehicleId,...members.map(m=>m.driver.vehicleId)]);
    const parked=ecs.query('vehicle','identity','position').flatMap(entity=>{
        const id=ecs.get(entity,'identity').persistentId, car=ecs.get(entity,'vehicle');
        if (reserved.has(id) || (id===TANK && !firstVehicleAvailable(state.flags)) || !tankDriveReady(car)) return [];
        return [{entity,id,position:ecs.get(entity,'position'),rental:!!car.rental}];
    }).sort((a,b)=>Number(a.rental)-Number(b.rental));
    const moves: ModePlan[]=[];
    for (const {member,driver,position,actor,info} of members) {
        if (actor.hp<=0 || info.recovery || position.mapId!==here.mapId) continue;
        if (driver.mode==='drive') {
            const leave=prepareTravel(ecs,driver.actorId,map,state.flags,{type:'ChangeTravelMode',mode:'walk'},collision);
            if ('kind' in leave && leave.kind==='mode') moves.push(leave);
            continue;
        }
        for (const car of parked) {
            const origin=nearVehicle(position,car.position,map.vehicleFootprint) ? position : here;
            const place=travelDestination(map,origin,car.position,'walk','drive',state.flags,collision);
            if (typeof place==='string') continue;
            moves.push({kind:'mode',actor:member,vehicle:car.entity,position:place,driver:{...driver,mode:'drive',vehicleId:car.id}});
        }
    }
    return moves;
}

/** At most two companions. Try each pairing so a flexible driver leaves the only reachable car for the other one. */
function pairCars(ecs: World<Components>, moves: ModePlan[]): ModePlan[] {
    const actors=Array.from(new Set(moves.map(move=>move.actor)));
    const chosen: ModePlan[]=[];
    let best: ModePlan[]=[], rentals=Infinity, returning=-1;
    const pick=(index:number,borrowed:number)=>{
        if (index===actors.length) {
            const matches=chosen.filter(move=>ecs.get(move.actor,'partyMember').lastVehicleId===move.driver.vehicleId).length;
            if (chosen.length>best.length || (chosen.length===best.length &&
                (matches>returning || (matches===returning && borrowed<rentals)))) {
                best=chosen.slice(); rentals=borrowed; returning=matches;
            }
            return;
        }
        for (const move of moves) {
            if (move.actor!==actors[index] || chosen.some(other=>other.vehicle===move.vehicle)) continue;
            chosen.push(move);
            pick(index+1,borrowed+Number(!!ecs.get(move.vehicle!,'vehicle').rental));
            chosen.pop();
        }
        pick(index+1,borrowed);
    };
    pick(0,0);
    return best;
}

// A three-vehicle convoy can park in a line or around a corner. Once the leader
// boards, the other drivers may walk along that line to their own adjacent cars.
// Individual assignment still requires normal reach; never bridge a gap or a tow.
function rejoinConvoy(ecs: World<Components>, state: GameState, map: MapDefinition, hero: Entity, lead: ModePlan | undefined,
    candidates: ModePlan[], collision?: LoadedCollision): void {
    const driver=ecs.get(hero,'driver'), here=ecs.get(hero,'position');
    if (!lead && driver.mode!=='drive') return;
    const anchors: Position[]=[lead?.position ?? here];
    const linked=new Set([driver.vehicleId,driver.towedVehicleId]);
    const waiting=memberUnits(ecs).filter(m=>m.actor.hp>0 && !m.info.recovery && m.driver.mode==='walk'
        && m.position.mapId===here.mapId && !!m.info.lastVehicleId);
    for (let i=0;i<anchors.length;i++) {
        for (const member of waiting) {
            const id=member.info.lastVehicleId!;
            if (linked.has(id) || vehicleControlledByMember(ecs,id)
                || (id===TANK && !firstVehicleAvailable(state.flags))) continue;
            const car=vehicleEntity(ecs,id);
            if (car===undefined || !tankDriveReady(ecs.get(car,'vehicle'))) continue;
            const parked=ecs.get(car,'position');
            const place=travelDestination(map,anchors[i],parked,'walk','drive',state.flags,collision);
            if (typeof place==='string') continue;
            linked.add(id);
            anchors.push(parked);
            if (!candidates.some(m=>m.actor===member.member && m.vehicle===car)) {
                candidates.push({kind:'mode',actor:member.member,vehicle:car,position:place,
                    driver:{...member.driver,mode:'drive',vehicleId:id}});
            }
        }
    }
}

function formationPlan(ecs: World<Components>, state: GameState, map: MapDefinition, hero: Entity, moves: ModePlan[],
    mode: 'walk' | 'drive', collision?: LoadedCollision): Extract<PartyPlan,{action:'formation'}> | { error: string } {
    if (!['walk','drive'].includes(mode)) return fail('无效的乘降指令。');
    const driver=ecs.get(hero,'driver');
    const current=vehicleEntity(ecs,driver.vehicleId);
    let lead: ModePlan | undefined;
    if (driver.mode!==mode && current!==undefined && (mode==='walk' || tankDriveReady(ecs.get(current,'vehicle')))) {
        const plan=prepareTravel(ecs,HERO,map,state.flags,{type:'ChangeTravelMode',mode},collision);
        if ('kind' in plan && plan.kind==='mode') lead=plan;
    }
    const candidates=moves.filter(move=>move.driver.mode===mode);
    if (mode==='drive') rejoinConvoy(ecs,state,map,hero,lead,candidates,collision);
    const companions=mode==='walk' ? candidates : pairCars(ecs,candidates);
    const count=Number(!!lead)+companions.length;
    if (!count) return fail(mode==='drive' ? '附近没有队员可登上的战车。' : '没有可在这里下车的队员。');
    return {action:'formation',lead,companions,text:count+' 名队员已'+(mode==='drive' ? '登车。' : '下车。')};
}

type SwapCommand = Extract<PartyCommand,{action:'swapDrivers'}>;
type SwapPlan = {action:'swapDrivers'; command:SwapCommand; lead?:ModePlan; companions:ModePlan[]; text:string};

/** Exchange drivers only along an unbroken line of occupied, driveable vehicles.
 * The order carries both old vehicle IDs so an out-of-date selection cannot reverse a swap. */
function driverExchanges(ecs: World<Components>, state: GameState, map: MapDefinition, hero: Entity, members: MemberUnit[]): SwapPlan[] {
    const leader=ecs.get(hero,'driver'), here=ecs.get(hero,'position');
    if (leader.towedVehicleId) return [];
    const seats=[{member:hero,driver:leader,position:here,name:state.heroName || '主角'},
        ...members.filter(m=>m.actor.hp>0 && !m.info.recovery).map(m=>({...m,name:m.info.name}))].flatMap(seat=>{
        if (seat.driver.mode!=='drive' || seat.position.mapId!==map.id) return [];
        const id=seat.driver.vehicleId;
        if (id===TANK && !firstVehicleAvailable(state.flags)) return [];
        const vehicle=vehicleEntity(ecs,id);
        if (vehicle===undefined) return [];
        const car=ecs.get(vehicle,'vehicle');
        return tankDriveReady(car) ? [{...seat,id,vehicle,car:vehicleName(car)}] : [];
    });
    const reachable=[here], nearby=new Set<Entity>();
    for (const point of reachable) {
        for (const seat of seats) {
            if (nearby.has(seat.member) || !nearVehicle(point,seat.position,map.vehicleFootprint || 1)) continue;
            nearby.add(seat.member);
            reachable.push(seat.position);
        }
    }
    const move=(from:typeof seats[number],to:typeof seats[number]):ModePlan=>({
        kind:'mode',actor:from.member,vehicle:to.vehicle,position:to.position,driver:{...from.driver,vehicleId:to.id},
    });
    const plans:SwapPlan[]=[];
    for (const from of seats) {
        if (from.member===hero || !nearby.has(from.member)) continue;
        for (const to of seats) {
            if (from===to || !nearby.has(to.member)) continue;
            const command:SwapCommand={type:'Party',action:'swapDrivers',memberId:from.driver.actorId,vehicleId:from.id,
                otherId:to.driver.actorId,otherVehicleId:to.id};
            const companions=[move(from,to)], reverse=move(to,from);
            if (to.member!==hero) companions.push(reverse);
            plans.push({action:'swapDrivers',command,companions,lead:to.member===hero ? reverse : undefined,
                text:from.name+'驾驶'+to.car+'，'+to.name+'驾驶'+from.car+'。'});
        }
    }
    return plans;
}

export interface PartyTravelChoice {
    command: Extract<PartyCommand,{action:'formation'|'assign'|'swapDrivers'}>;
    changes: {actorId:string;vehicleId:string}[];
}
/** Query the same loaded terrain and free seats that dispatch will validate. */
export function partyTravelChoices(ecs: World<Components>,state:GameState,map:MapDefinition,collision?:LoadedCollision): PartyTravelChoice[] {
    const members=memberUnits(ecs);
    if (!members.length || !state.flags.R01_HOME || state.battle || state.pending) return [];
    const hero=requireEntity(ecs,HERO,'driver','position');
    const moves=companionMoves(ecs,state,map,hero,members,collision);
    const change=({driver}:ModePlan)=>({actorId:driver.actorId,vehicleId:driver.vehicleId});
    const options: PartyTravelChoice[]=[];
    for (const mode of ['drive','walk'] as const) {
        const plan=formationPlan(ecs,state,map,hero,moves,mode,collision);
        if ('error' in plan || !plan.companions.length) continue;
        options.push({command:{type:'Party',action:'formation',mode},
            changes:[...plan.lead ? [change(plan.lead)] : [],...plan.companions.map(change)]});
    }
    for (const move of moves) options.push({command:{type:'Party',action:'assign',memberId:move.driver.actorId,
        vehicleId:move.driver.mode==='drive' ? move.driver.vehicleId : ''},changes:[change(move)]});
    for (const swap of driverExchanges(ecs,state,map,hero,members)) {
        options.push({command:swap.command,changes:[...swap.companions.map(change),...swap.lead ? [change(swap.lead)] : []]});
    }
    return options;
}

function fail(error: string): { error: string } { return { error }; }
function inventoryHoldersForMembers(lead: string, members: MemberUnit[]): Set<string> {
    return new Set([lead, ...members.filter(member => !member.info.recovery && member.actor.hp>0).map(member => member.driver.actorId)]);
}
// An explicit inventory selection is binding. Otherwise save consumable boards for later.
function repairTool(items: ReadonlyData<Components['inventory']['items']>, holders: ReadonlySet<string>, toolId?: string) {
    let board: typeof items[number] | undefined;
    for (const item of items) {
        if (!isRepairTool(item.templateId) || !holders.has(inventoryOwner(item))) continue;
        if (toolId !== undefined) {
            if (item.instanceId === toolId) return item;
        } else if (chapterItems[item.templateId].reusable) return item;
        else board ??= item;
    }
    return board;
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
    if (command.action === 'transferAmmo') {
        const {fromId, toId, ammoId, amount} = command;
        if (fromId === toId) return fail('请选另一辆战车。');
        const nearby = (id: string) => {
            if (id === TANK && !firstVehicleAvailable(state.flags)) return;
            const entity = vehicleEntity(ecs,id);
            return entity !== undefined && nearVehicle(position,ecs.get(entity,'position'),size) ? entity : undefined;
        };
        const source = nearby(fromId), target = nearby(toId);
        if (source === undefined || target === undefined) return fail('请靠近交接弹药的两辆战车。');
        const result = transferAmmo(ecs.get(source,'vehicle'),ecs.get(target,'vehicle'),ammoId,amount);
        if ('error' in result) return fail(result.error);
        return {action:'transferAmmo',source,target,...result};
    }
    if (command.action === 'moveItem' || command.action === 'discardItem' || command.action === 'useItem') {
        const inventory = requireEntity(ecs,INVENTORY,'inventory'), bag = ecs.get(inventory,'inventory');
        const index = bag.items.findIndex(item => item.instanceId === command.instanceId);
        if (index < 0) return fail('可用库存中没有这件物品。');
        const item = bag.items[index], owner = inventoryOwner(item);
        const findHolder = (id: string) => {
            if (id === TANK && !firstVehicleAvailable(state.flags)) return;
            const entity = ecs.query('identity','position').find(candidate => ecs.get(candidate,'identity').persistentId === id);
            if (entity === undefined) return;
            return inventoryHolder({identity:ecs.get(entity,'identity'),position:ecs.get(entity,'position'),
                ...(ecs.has(entity,'actor','partyMember') ? {actor:ecs.get(entity,'actor'),partyMember:ecs.get(entity,'partyMember')} : {}),
                ...(ecs.has(entity,'vehicle') ? {vehicle:ecs.get(entity,'vehicle')} : {})},position,size,state.heroName);
        };
        const holder=findHolder(owner);
        if (!holder) return fail('请靠近持有这件物品的队员或战车。');
        const title = inventoryItemName(item);
        if (command.action === 'useItem') {
            if (item.templateId === 'item.fc.cc') {
                if (heroDriver.mode !== 'drive' || (command.targetId ?? owner) !== heroDriver.vehicleId)
                    return fail('请驾驶要贴迷彩条的战车。');
                if (owner !== heroDriver.vehicleId) return fail('请把迷彩条转入当前战车的库存。');
                const entity = requireEntity(ecs, owner, 'vehicle');
                const vehicle = ecs.get(entity, 'vehicle');
                if (vehicle.camouflageSteps) return fail('这辆战车的迷彩条仍在生效。');
                vehicle.camouflageSteps = vehicleCamouflageDuration;
                bag.items.splice(index, 1);
                return {action:'inventory',inventory,bag,treatment:{entity,vehicle},
                    text:vehicleName(vehicle)+'已贴上'+title+'，可在接下来 '+vehicleCamouflageDuration+' 步野外遭遇区内减少随机遭遇。'};
            }
            const supply = chapterSupply(item.templateId);
            if (!supply?.exploration) return fail('这件物品无法在探索中使用。');
            if (supply.effect === 'revivePerson') {
                if (isVehicleCargo(item.templateId) || (owner === HERO && ecs.get(hero,'actor').hp <= 0))
                    return fail('请由能行动的队员使用再生丸。');
                const member = members.find(candidate=>candidate.driver.actorId === command.targetId);
                if (!member || !canReviveOnField(position,heroDriver.mode,{actor:member.actor,partyMember:member.info,position:member.position}))
                    return fail('请选择已接回的队员，或下车靠近倒地队员。');
                const facing = position.facing;
                const behind = DIRECTIONS[facing];
                const adjacent = [{x:-behind.x,y:-behind.y},{x:behind.y,y:-behind.x},
                    {x:-behind.y,y:behind.x},behind];
                const candidates = adjacent.map(offset => ({
                    x:position.x+offset.x, y:position.y+offset.y, facing, mapId:map.id,
                }));
                candidates.push({x:position.x,y:position.y,facing,mapId:map.id});
                if (nearVehicle(position,member.position,1)) candidates.unshift(member.position);
                const place = candidates.find(point => !portalAt(map,point)
                    && !movementBarrier(map,point,'walk',state.flags,null,collision));
                if (!place) return fail('附近没有可以落脚的地点。');

                const plan = planSupply(supply,'exploration',member.actor,undefined,{driving:false,atVehicle:false});
                if (plan.error) return fail('这位队员当前无需再生丸。');
                applySupply(supply,plan.amount,member.actor);
                if (!supply.reusable) bag.items.splice(index,1);
                delete member.info.recovery;
                return {
                    action:'inventory', inventory, bag,
                    treatment:{entity:member.member,actor:member.actor,revival:{
                        partyMember:member.info, driver:{actorId:member.driver.actorId,mode:'walk',vehicleId:''}, position:place,
                    }},
                    text:holder.name+'用'+title+'救起'+member.info.name+'，恢复 '+plan.amount+' HP。',
                };
            }
            // Apply directly from the holder's stock. Both participants must still be in reach.
            const recipient = findHolder(command.targetId ?? owner);
            const onBoardKit = isVehicleCargo(item.templateId) && supply.effect==='restoreHp';
            if (!recipient || recipient.vehicle !== (isVehicleCargo(item.templateId) && !onBoardKit))
                return fail('请选择同行的队员或身边的战车。');
            const target = requireEntity(ecs,recipient.id,recipient.vehicle ? 'vehicle' : 'actor');
            const actor = ecs.get(recipient.vehicle ? hero : target,'actor');
            const driving = recipient.vehicle && ecs.query('driver')
                .some(entity=>{const driver=ecs.get(entity,'driver'); return driver.mode==='drive' && driver.vehicleId===recipient.id;});
            const vehicle = recipient.vehicle ? ecs.get(target,'vehicle') : onBoardKit ? ecs.get(requireEntity(ecs,owner,'vehicle'),'vehicle') : undefined;
            const plan = planSupply(supply,'exploration',actor,vehicle,{driving,atVehicle:!!vehicle});
            if (plan.error === 'vehicle') return fail('请在车辆旁或乘车后使用。');
            if (plan.error === 'clean') return fail('当前没有酸蚀。');
            if (plan.error) return fail('已经补满。');
            applySupply(supply,plan.amount,actor,vehicle);
            if (!supply.reusable) bag.items.splice(index,1);
            return {action:'inventory',inventory,bag,treatment:recipient.vehicle ? {entity:target,vehicle} : {entity:target,actor},
                text:recipient.name+'　'+title+'　'+supplyEffectText(supply,plan.amount)};
        }
        if (command.action === 'discardItem') {
            if (!canDiscardItem(item.templateId))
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
    if (command.action === 'swapDrivers') {
        if (heroDriver.towedVehicleId) return fail('请先解除拖行，再交换驾驶。');
        return driverExchanges(ecs,state,map,hero,members).find(({command:order})=>
            order.memberId===command.memberId && order.vehicleId===command.vehicleId &&
            order.otherId===command.otherId && order.otherVehicleId===command.otherVehicleId)
            ?? fail('请让两人开着可行驶的战车靠拢，再交换驾驶。');
    }
    if (command.action === 'formation') return formationPlan(ecs,state,map,hero,
        companionMoves(ecs,state,map,hero,members,collision),command.mode,collision);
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
        const level = Math.max(1, ecs.get(requireEntity(ecs,HERO,'actor'),'actor').level - definition.levelBehind);
        const maxHp = definition.maxHp + (level - 1) * hpPerLevel;
        return { action:'recruit', flag:definition.flag, objectId:object.id, data:{
            identity:{persistentId:definition.id,kind:'actor',templateId:definition.id},
            actor:{ hp:maxHp,maxHp,level,experience:levelExperience(level),proficiency:startingProficiency(role),
                drivingTalent:definition.drivingTalent,footTalent:definition.footTalent },
            position:home, driver:{actorId:definition.id,vehicleId:'',mode:'walk'},
            partyMember:{ role,name:object.label,home },
        }};
    }
    if (command.action === 'service') {
        if (command.vehicleId === TANK && hunterVehiclePending(state.flags)) return fail('归途尚未验收。');
        const mechanic=members.find(member=>member.info.role==='mechanic' && !member.info.recovery && member.actor.hp>0
            && member.position.mapId===position.mapId);
        if (!mechanic) return fail('需要能行动的机械师。');
        const entity = vehicleEntity(ecs, command.vehicleId);
        if (entity === undefined || !vehiclePartSlots.includes(command.slot)
            || !nearVehicle(position,ecs.get(entity,'position'),size)) return fail('请靠近待维修的战车。');
        const vehicle = ecs.get(entity,'vehicle');
        if (vehicle.rental) return fail('租用车辆交由工坊维修。');
        const repair=fieldPartRepair(vehicle,command.slot,actorAttributes(mechanic.actor,'mechanic').repairLevel);
        if ('error' in repair) return fail(repair.error);
        const inventory = requireEntity(ecs,INVENTORY,'inventory'), bag = ecs.get(inventory,'inventory');
        const localHolders = inventoryHoldersForMembers(heroDriver.actorId,members.filter(member=>member.position.mapId===position.mapId));
        const kit = repairTool(bag.items,localHolders,command.toolId);
        if (!kit) return fail('需要一件修理工具。');
        const reusable=chapterItems[kit.templateId].reusable;
        if (!reusable) bag.items.splice(bag.items.indexOf(kit),1);
        if (repair.broken) vehicle.partDamage![command.slot]='damaged';
        else if (vehicle.partDamage) delete vehicle.partDamage[command.slot];
        const text=mechanic.info.name+'修理'+vehicleName(vehicle)+'的'+vehiclePartLabels[command.slot]+'，'
            +(repair.broken ? '大破降为破损。' : '恢复正常。')+(reusable ? '修理箱保留。' : '消耗一块花板。');
        return {action:'service',mechanic:mechanic.member,entity,vehicle,inventory,bag,text};
    }

    const member = members.find(candidate=>candidate.driver.actorId===command.memberId);
    if (!member) return fail('没有找到这位队员。');
    if (command.action === 'carry') {
        if (member.info.recovery !== 'down' || heroDriver.mode !== 'walk' || !nearVehicle(position,member.position,1))
            return fail('请步行靠近失去战斗能力的队员，再带回救治。');
        return {action:'carry',member:member.member,info:{...member.info,recovery:'carried'},text:'已接回' + member.info.name + '。去旅店选「救治队员」。'};
    }
    if (member.info.recovery || member.actor.hp<=0) return fail('请先救治队员。');
    if (command.action==='loadout') {
        const inventory=requireEntity(ecs,INVENTORY,'inventory'), bag=ecs.get(inventory,'inventory');
        const tank=vehicleEntity(ecs,heroDriver.vehicleId)!;
        const gear=command.gear;
        if (!gear || gear.type!=='Equip' || !['equip','unequip'].includes(gear.action)) return fail('请选择要更换的人物装备。');
        const plan=prepareBattleEquipment({ actor:member.actor, role:member.info.role, hero:member.position, driver:member.driver,
            tank:ecs.get(tank,'position'), vehicle:ecs.get(tank,'vehicle'), flags:state.flags, sequence:state.commandSequence+1,
            inventory:{...bag,equippedIds:member.info.mounts} },gear);
        if ('error' in plan) return plan;
        const {equippedIds,...rest}=plan.party.inventory;
        return {action:'loadout',member:member.member,actor:plan.party.actor,info:{...member.info,mounts:equippedIds},inventory,
            bag:{...rest,equippedIds:bag.equippedIds},text:member.info.name+'：'+plan.text};
    }
    if (!command.vehicleId) {
        if (member.driver.mode === 'walk') return fail('这位队员正在步行。');
        const move=companionMoves(ecs,state,map,hero,members,collision).find(option=>option.actor===member.member);
        if (!move) return fail('周围没有可以落脚的位置。');
        return { action:'assign', move,
            text:member.info.name + '已下车。' };
    }
    if (member.driver.mode === 'drive') return fail('请先让这位队员下车。');
    const id=command.vehicleId, entity=vehicleEntity(ecs,id);
    if (id === TANK && hunterVehiclePending(state.flags)) return fail('归途尚未验收。');
    if (entity===undefined || heroDriver.vehicleId===id || heroDriver.towedVehicleId===id || vehicleControlledByMember(ecs,id))
        return fail('这辆车已分配，或正在被拖行。');
    const vehicle=ecs.get(entity,'vehicle');
    const move=companionMoves(ecs,state,map,hero,members,collision).find(option=>option.actor===member.member && option.vehicle===entity);
    if (!move) return fail('请靠近空闲且可行驶的战车。');
    return { action:'assign', move,
        text:member.info.name + '接手了' + vehicleName(vehicle) + '。' };
}

function setCrewDriver(ecs: World<Components>, actor: Entity, driver: Components['driver']): void {
    const previous=ecs.get(actor,'driver');
    const lastVehicleId=driver.mode==='drive' ? driver.vehicleId : previous.vehicleId;
    const info=ecs.get(actor,'partyMember');
    if (lastVehicleId && info.lastVehicleId!==lastVehicleId) ecs.set(actor,'partyMember',{...info,lastVehicleId});
    ecs.set(actor,'driver',driver);
}

export function applyParty(ecs: World<Components>, state: GameState, plan: PartyPlan, emit: Emit): void {
    let text: string;
    if (plan.action === 'recruit') {
        ecs.create(plan.data); state.flags[plan.flag]=true;
        const changes=state.mapChanges[plan.data.position.mapId] ??= {resolvedIds:[]};
        if (!changes.resolvedIds.includes(plan.objectId)) changes.resolvedIds.push(plan.objectId);
        const {name, role}=plan.data.partyMember;
        if (state.flags.R01_EVIDENCE) state.flags[role === 'mechanic' ? 'R01_EXPERIMENT_WEN' : 'R01_EXPERIMENT_QIAO'] = true;
        text=name+'以'+roleNames[role]+'的身份加入。';
        ecs.flush();
        const joined = chapterLine('companion.'+role+'.joined',{repairLevel:fieldBreakRepairLevel});
        const greeting = chapterNpcProfile(state.map.mapId,plan.objectId)
            ? chapterSpeech(plan.objectId,joined)
            : {kind:'speech' as const,speakerId:plan.objectId,speakerName:name,portraitKey:'speaker-npc',text:joined};
        emit('Interaction',{id:'Party',partyAction:plan.action,text},{
            mapId:state.map.mapId,objectId:plan.objectId,lines:[
                greeting,
                {kind:'narration',text},
            ],
        });
        return;
    } else if (plan.action==='transferAmmo') {
        ecs.set(plan.source,'vehicle',plan.from);
        ecs.set(plan.target,'vehicle',plan.to);
        text=plan.text;
    } else if (plan.action==='inventory') {
        ecs.set(plan.inventory,'inventory',plan.bag);
        const effect = plan.treatment;
        if (effect?.actor) ecs.set(effect.entity,'actor',effect.actor);
        if (effect?.vehicle) ecs.set(effect.entity,'vehicle',effect.vehicle);
        if (effect?.revival) {
            ecs.set(effect.entity,'partyMember',effect.revival.partyMember);
            ecs.set(effect.entity,'driver',effect.revival.driver);
            ecs.set(effect.entity,'position',effect.revival.position);
        }
        text=plan.text;
    } else if (plan.action==='formation' || plan.action==='assign' || plan.action==='swapDrivers') {
        if (plan.action==='formation' && plan.lead) applyTravel(ecs,state.map,plan.lead,emit);
        if (plan.action==='swapDrivers' && plan.lead) {
            const lead=plan.lead;
            const previous=requireEntity(ecs,ecs.get(lead.actor,'driver').vehicleId,'vehicle');
            activateVehicleEquipment(ecs,requireEntity(ecs,INVENTORY,'inventory'),lead.vehicle!,previous);
            ecs.set(lead.actor,'driver',lead.driver);
            ecs.set(lead.actor,'position',lead.position);
        }
        for (const member of plan.action==='assign' ? [plan.move] : plan.companions) {
            setCrewDriver(ecs,member.actor,{...member.driver,vehicleId:member.driver.mode==='walk' ? '' : member.driver.vehicleId});
            ecs.set(member.actor,'position',member.position);
            if (member.vehicle!==undefined) ecs.set(member.vehicle,'position',member.position);
        }
        text=plan.text;
    } else if (plan.action==='carry') {
        ecs.set(plan.member,'partyMember',plan.info); text=plan.text;
    } else if (plan.action==='loadout') {
        ecs.set(plan.member,'actor',plan.actor);
        ecs.set(plan.member,'partyMember',plan.info);
        ecs.set(plan.inventory,'inventory',plan.bag);
        text=plan.text;
    } else if (plan.action==='service') {
        ecs.set(plan.entity,'vehicle',plan.vehicle); ecs.set(plan.inventory,'inventory',plan.bag);
        const actor = ecs.get(plan.mechanic,'actor');
        const {level:before,gain,after}=trainFieldRepair(actor);
        ecs.set(plan.mechanic,'actor',actor);
        text = plan.text + (after>before ? '维修等级 '+before+'→'+after+'。' : gain ? '维修熟练度 +'+gain+'。' : '');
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

// A battle keeps the assigned vehicle while its driver fights on foot, so the
// driver can get back in next turn. In the field only lastVehicleId remembers it.
function releaseBattleSeat(ecs: World<Components>, member: Entity, driver: Components['driver']): void {
    if (driver.mode==='walk' && driver.vehicleId) setCrewDriver(ecs,member,{...driver,vehicleId:''});
}

export function restoreDismountedCrew(ecs: World<Components>): void {
    for (const {member,actor,info,driver} of memberUnits(ecs)) {
        if (driver.mode!=='walk' || !driver.vehicleId || info.recovery || actor.hp<=0
            || (info.lastVehicleId!==undefined && info.lastVehicleId!==driver.vehicleId)
            || vehicleEntity(ecs,driver.vehicleId)===undefined) continue;
        releaseBattleSeat(ecs,member,driver);
    }
    ecs.flush();
}

export function finishPartyBattle(ecs: World<Components>, state: GameState, rescue = false): void {
    for (const {member,actor,info,driver} of memberUnits(ecs)) {
        const incapacitated = state.battle?.outcome === 'defeat' && ecs.has(member,'battleUnit')
            && !!ecs.get(member,'battleUnit').paralysisTurns;
        if (actor.hp > 0 && !incapacitated) {
            releaseBattleSeat(ecs,member,driver);
            continue;
        }
        if (!rescue && info.recovery === 'carried') continue;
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

interface PartyTrail { lead: Position; tow?: Position }

export function capturePartyTrail(ecs: World<Components>): PartyTrail | undefined {
    if (!ecs.query('partyMember').length) return;
    const hero = requireEntity(ecs,HERO,'driver','position');
    const driver = ecs.get(hero,'driver');
    const tow = driver.mode === 'drive' && driver.towedVehicleId ? vehicleEntity(ecs,driver.towedVehicleId) : undefined;
    return { lead:ecs.get(hero,'position'), tow:tow === undefined ? undefined : ecs.get(tow,'position') };
}

export function followParty(ecs: World<Components>, map: MapDefinition, flags: Record<string, boolean>,
    collision?: LoadedCollision, atFootEntrance = false, origin?: PartyTrail): void {
    if (!ecs.query('partyMember').length) return;
    const hero = requireEntity(ecs,HERO,'driver','position');
    const lead=ecs.get(hero,'position'), forward=DIRECTIONS[lead.facing];
    const used: Position[]=[lead];
    const actors=memberUnits(ecs);
    const step = origin?.lead.mapId === lead.mapId
        ? Math.abs(lead.x-origin.lead.x) + Math.abs(lead.y-origin.lead.y) : undefined;
    let preceding = origin?.tow ?? origin?.lead;
    const distanceTo=(a: Position, b: Position)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
    // After a seat exchange the vehicle nearest the lead may now carry the second
    // recruit. Keep the physical line in order without changing party or turn order.
    if (step===1 && preceding && actors.length===2 && actors.every(m=>!m.info.recovery && m.position.mapId===map.id)
        && distanceTo(actors[0].position,preceding)>1 && distanceTo(actors[1].position,preceding)===1) {
        actors.reverse();
    }
    actors.forEach(({member,driver,info,position}) => {
        if (info.recovery==='down') return;
        const entity=driver.mode==='drive' ? vehicleEntity(ecs,driver.vehicleId) : undefined;
        const distance = used.length;
        const driving = entity !== undefined && !atFootEntrance && tankDriveReady(ecs.get(entity,'vehicle'));
        // At a doorway the first follower may have stepped aside to avoid a wall or portal.
        // Only extend the line behind the leader if the preceding tile is part of the party.
        const behind = {x:lead.x-forward.x*distance,y:lead.y-forward.y*distance};
        const follow = [{x:lead.x+forward.y,y:lead.y-forward.x},{x:lead.x-forward.y,y:lead.y+forward.x},lead];
        if (used.some(p=>p.x===behind.x+forward.x && p.y===behind.y+forward.y))
            follow.unshift(behind);
        // Read each predecessor's old tile before moving the next traveller. Reversing
        // in a corridor can briefly put the tail on the leader's tile.
        let trail = step === 1 ? preceding : step === 0 ? position : undefined;
        // Cars leaving a parking bay can start abreast. Close the gap by one legal
        // cell, or wait if already beside the preceding car's new position.
        if (step===1 && trail?.mapId===map.id && position.mapId===map.id && distanceTo(position,trail)>1) {
            const ahead=used[used.length-1], gap=distanceTo(position,ahead);
            const mode=driving ? 'drive' : 'walk';
            const next=gap>1 && Object.values(DIRECTIONS)
                .map(delta=>({...position,x:position.x+delta.x,y:position.y+delta.y}))
                .find(p=>distanceTo(p,ahead)<gap && !used.some(q=>distanceTo(p,q)===0)
                    && !portalAt(map,p) && !movementBarrier(map,p,mode,flags,null,collision));
            trail=next || position;
        }
        preceding = position;
        const choose = (mode:'walk'|'drive') => {
            if (trail?.mapId === map.id && !portalAt(map,trail)
                && !movementBarrier(map,trail,mode,flags,null,collision)) return trail;
            return follow.find(point=>!portalAt(map,point)
                && (point===lead || !used.some(p=>p.x===point.x&&p.y===point.y))
                && !movementBarrier(map,point,mode,flags,null,collision));
        };
        const drivePoint=driving && choose('drive');
        const point=drivePoint || choose('walk') || lead;
        const dx = point.x-position.x, dy = point.y-position.y;
        const facing = point !== trail ? lead.facing : dx > 0 ? 'east' : dx < 0 ? 'west'
            : dy > 0 ? 'south' : dy < 0 ? 'north' : position.facing;
        const next: Position = {x:point.x,y:point.y,mapId:lead.mapId,facing};
        ecs.set(member,'position',next); used.push(next);
        if (entity !== undefined) {
            if (drivePoint) ecs.set(entity,'position',next);
            else setCrewDriver(ecs,member,{...driver,mode:'walk',vehicleId:''});
        }
    });
    ecs.flush();
}

function trainFieldRepair(actor: Components['actor']) {
    const level=actorAttributes(actor,'mechanic').repairLevel;
    const gain=trainSkill(actor,'mechanic','repair',12);
    return {level,gain,after:skillRank(actor.proficiency!.repair)};
}

// Wear-induced failures require the workshop. A tool can work on one actual part at a time.
function fieldPartRepair(car:ReadonlyData<Components['vehicle']>,slot:VehiclePartSlot,level:number):
    {error:string} | {broken:boolean} {
    if (!car[slot]) return {error:'这里没有安装部件。'};
    if (partDisabledByWear(car,slot))
        return {error:'整车磨损导致停用，请到工坊检修。'};
    const fault=vehiclePartCondition(car,slot);
    if (!fault) return {error:'这个部件不需要维修。'};
    if (fault==='broken' && level<fieldBreakRepairLevel)
        return {error:'抢修大破部件需要维修等级 '+fieldBreakRepairLevel+'，当前 '+level+'。'};
    return {broken:fault==='broken'};
}

/** Diagnose even without a mechanic or tools, so a stopped vehicle can explain how to recover. */
export function fieldRepairReport(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, toolId?: string) {
    const entries=snapshot.ecs.entities.map(entry=>entry.components);
    const items=entries.find(entry=>entry.identity?.persistentId===INVENTORY)!.inventory!.items;
    const nearby=inventoryHolders(snapshot,map);
    const holders=new Set(nearby.filter(holder=>!holder.vehicle).map(holder=>holder.id));
    const cars=new Set(nearby.filter(holder=>holder.vehicle).map(holder=>holder.id));
    const kit=repairTool(items,holders,toolId);
    const owner=kit && inventoryOwner(kit);
    const tool=kit && {
        name:chapterItems[kit.templateId].name, reusable:!!chapterItems[kit.templateId].reusable,
        owner:nearby.find(h=>h.id===owner)!.name,
        count:items.filter(i=>i.templateId===kit.templateId && inventoryOwner(i)===owner).length,
    };
    const tech=entries.find(e=>e.partyMember?.role==='mechanic');
    const mechanic=tech && holders.has(tech.identity!.persistentId) ? {
        name:tech.partyMember!.name, ...trainFieldRepair({...tech.actor!}),
    } : undefined;
    const help = !tech ? '去松原镇找机械师温缆。' : !mechanic ? '请先救治机械师，等温缆归队。'
        : !kit ? '去工具店买花板或修理箱，交给队员随身带。' : undefined;
    const rows=entries.flatMap(entry=>{
        const vehicle=entry.vehicle, vehicleId=entry.identity?.persistentId;
        if (!vehicle || !vehicleId || !cars.has(vehicleId)) return [];
        return vehiclePartSlots.flatMap(slot=>{
            const condition=vehiclePartCondition(vehicle,slot), part=vehicle[slot];
            if (!condition || !part) return [];
            const repair=fieldPartRepair(vehicle,slot,mechanic?.level ?? 0);
            const issue='error' in repair ? repair.error : undefined;
            const reason=vehicle.rental ? '租用车辆交由工坊维修。'
                : partDisabledByWear(vehicle,slot) ? issue : help ?? issue;
            const change=condition==='broken' ? '大破 → 破损' : '破损 → 正常';
            const cost=tool?.reusable ? '修理箱可重复使用' : '消耗一块花板';
            const command: Extract<PartyCommand,{action:'service'}> = {
                type:'Party',action:'service',vehicleId,slot,toolId:kit?.instanceId,
            };
            return [{vehicle,condition,part,reason,change,command,
                label:(condition==='broken'?'抢修':'修复')+vehicleName(vehicle)+'的'+vehiclePartLabels[slot],
                detail:reason ?? '维修等级 '+mechanic?.level+'　'+change+'\n'+cost,
                enabled:!reason}];
        });
    });
    return {mechanic,tool,help,rows};
}

export function fieldRepairOptions(snapshot: ReadonlyData<Snapshot>, map: MapDefinition, toolId?: string) {
    const {mechanic,tool,rows}=fieldRepairReport(snapshot,map,toolId);
    if (!mechanic || !tool) return [];
    return rows.filter(row=>!row.vehicle.rental).map(({label,detail,enabled,command})=>({label,detail,enabled,command}));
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
            || (info.lastVehicleId!==undefined && (typeof info.lastVehicleId!=='string' || !info.lastVehicleId))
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
