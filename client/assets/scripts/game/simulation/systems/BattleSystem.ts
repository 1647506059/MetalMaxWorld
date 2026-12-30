import { enemies, encounterTables, enemyMove, keeperShotName, earlySmallEnemies, h07Checkpoint, H07_EVENT,
    scytheContract, echoContract, furnaceContract, pupaContract, cutterContract, trainContract, flareGun, southernContract,
    HUB_DISPATCHER, battleMayFlee, dispatcherCarCount,
    RIVETJAW_BOUNTY, RIVETJAW_OBJECT, RIVETJAW_PAYOUT } from '../../content/definitions/BattleDefinition';
import type { VehicleClimateDamage } from '../../content/definitions/BattleDefinition';
import { chapterItems, chapterSupply, defaultPersonalEquipment, personalWeaponTarget, portGloves, protectorScrap, radarBonus, radarId, specialShell, supplyEffectText, supplyTargetsVehicle } from '../../content/definitions/ChapterItems';
import type { SpecialShellRow } from '../../content/definitions/ChapterItems';
import { offensiveItem, offensiveItemPower } from '../../content/definitions/OffensiveItems';
import type { OffensiveItem, OffensiveItemScope } from '../../content/definitions/OffensiveItems';
import { chapterProgress, victoryLoot } from '../../content/definitions/ChapterProgress';
import { goldAfter, prepareBattleEquipment, validGold } from '../ChapterServices';
import { actorAttributes, advanceExperience, primarySkill, professionSkills, skillNames, skillRank, trainSkill } from '../ActorProgression';
import type { ProfessionSkill } from '../contracts/Contracts';
import { canUseInventoryItem, inventoryHasSpace, markInventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY, TANK } from '../contracts/Contracts';
import type { Components, DomainEvent, InteractionPresentation, Snapshot } from '../contracts/Contracts';
import { CORROSION_TURNS, PARALYSIS_TURNS } from '../contracts/BattleContracts';
import { driverAfterSwap, lastQueuedMember } from '../contracts/BattleContracts';
import type { BattleAction, BattleDriverSwap, BattleEquipmentAction, BattleState, BattleUnit } from '../contracts/BattleContracts';
import { battleDriverSwaps, battleRepairPlan, canProtect } from './BattleProfession';
import { activateVehicleEquipment } from './TravelSystem';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, World } from '../ecs/World';
import { updateFieldEntity } from '../FieldEntityState';
import { Random } from '../random/Random';
import { bountyLine, chapterSpeech, rivetjawStatus } from '../ChapterDialogue';
import { hunterVehiclePending } from '../HunterStart';
import { applyChassisDamage, applySupply, damageVehiclePart, driverDefense, mainGunReady, personalAttack, personalDefense, planSupply,
    initiative, recovered20mm, recovered20mmInstance, tankDriveReady, mountedAttack, vehicleName, vehiclePartCondition, vehiclePartLabels,
    planVehicleShot, vehiclePartSlots, vehicleWeaponTarget } from './VehicleSystem';

export type GameState = Omit<Snapshot, 'ecs'>;
export type Emit = (type: DomainEvent['type'], data: DomainEvent['data'], presentation?: InteractionPresentation) => void;
interface Crew {
    hero: Entity;
    inventory: Entity;
    enemiesByUnitId: Components['battleCrew']['enemiesByUnitId'];
    members: Combatant[];
}
interface Combatant { entity: Entity; unitId: string; name: string; role?: Components['partyMember']['role']; tank?: Entity; }

function combatant(ecs: World<Components>, entity: Entity, tank?: Entity, heroName?: string): Combatant {
    const unitId = ecs.get(entity, 'identity').persistentId;
    const companion = ecs.has(entity, 'partyMember') ? ecs.get(entity, 'partyMember') : undefined;
    const name = companion?.name ?? heroName ?? '主角';
    const vehicleId = ecs.get(entity, 'driver').vehicleId;
    const vehicle = tank ?? (vehicleId ? ecs.query('identity', 'vehicle').find(id => ecs.get(id, 'identity').persistentId === vehicleId) : undefined);
    return { entity, unitId, name, role:companion?.role, tank: vehicle };
}

function armorOf(ecs: World<Components>, member: Combatant): Components['vehicle'] | undefined {
    return member.tank === undefined ? undefined : ecs.get(member.tank, 'vehicle');
}
const living = (ecs: World<Components>, member: Combatant): boolean => ecs.get(member.entity, 'actor').hp > 0;
const vehicleClimate = {
    fire: {templateId:'item.fc.d5', name:'冷风机', damageName:'喷火'},
    ice: {templateId:'item.fc.d4', name:'暖风机', damageName:'冷冻'},
    gas: {templateId:'item.fc.d6', name:'气扇', damageName:'毒气'},
} as const satisfies Record<VehicleClimateDamage,{templateId:string;name:string;damageName:string}>;

const canAct = (ecs: World<Components>, member: Combatant): boolean =>
    living(ecs, member) && !ecs.get(member.entity, 'battleUnit').paralysisTurns;

function battleCrew(ecs: World<Components>, battle: BattleState): Crew {
    const hero = ecs.query('battleCrew', 'battleUnit', 'actor', 'driver')
        .find(entity => ecs.get(entity, 'battleUnit').battleId === battle.id);
    if (hero === undefined) throw new Error(`Missing crew for ${battle.id}`);
    const { vehicleEntity, inventoryEntity, enemiesByUnitId } = ecs.get(hero, 'battleCrew');
    const members = [combatant(ecs, hero, vehicleEntity, battle.heroName), ...ecs.query('battleUnit', 'partyMember', 'actor', 'driver', 'identity')
        .filter(id => id !== hero && ecs.get(id, 'battleUnit').battleId === battle.id).map(id => combatant(ecs, id))];
    return { hero, inventory: inventoryEntity, enemiesByUnitId, members };
}

function markDown(ecs: World<Components>, member: Combatant): void {
    if (ecs.has(member.entity, 'partyMember') && !living(ecs, member)) {
        ecs.set(member.entity, 'partyMember', { ...ecs.get(member.entity, 'partyMember')!, recovery: 'down' });
        ecs.flush();
    }
}

function battleEnemy(ecs: World<Components>, battle: BattleState, entity: Entity | undefined): BattleUnit | undefined {
    if (entity === undefined || !ecs.has(entity, 'battleEnemy', 'battleUnit')) return undefined;
    const unit = ecs.get(entity, 'battleUnit');
    return unit.battleId === battle.id ? unit : undefined;
}
function draw(state: GameState, stream: 'battle' | 'loot' | 'encounter'): number {
    const random = new Random(state.random[stream]);
    const value = random.next(); state.random[stream] = random.save(); return value;
}
function note(battle: BattleState, text: string): void { battle.log.push(text); battle.log = battle.log.slice(-40); }

function addEnemy(ecs: World<Components>, state: GameState, battleId: string, enemiesByUnitId: Crew['enemiesByUnitId'],
    definitionId: string, hp = enemies[definitionId].hp): void {
    const definition = enemies[definitionId];
    const unitId = `${battleId}.enemy.${Object.keys(enemiesByUnitId).length}`;
    const drained = definitionId === 'rivets' && state.flags.BRIDGE_DRAINED;
    const grounded = definitionId === 'scythe' && state.flags.FALLS_LURE;
    enemiesByUnitId[unitId] = ecs.create({
        identity: { persistentId: unitId, kind: 'enemy', templateId: definitionId },
        battleEnemy: true,
        battleUnit: { battleId, unitId, side: 'enemy', definitionId, name: definition.name,
            hp, maxHp: definition.hp, attack: definition.attack, defense: definition.defense - (drained || grounded ? 18 : 0),
            speed: definition.speed, guarding: definitionId === 'keeper' && !state.flags.R03_SCREEN_BREACHED },
    });
}

/** Transient combatants live in the same ECS; no engine, timers or view callbacks. */
export function startBattle(ecs: World<Components>, state: GameState, tableId: string,
    source: 'random' | 'visible', sourceObjectId: string | null, backgroundKey: string, emit: Emit, fieldEntityId?: string, survivors?: ReadonlyArray<Readonly<Pick<BattleUnit, 'definitionId' | 'hp'>>>): void {
    const table = encounterTables[tableId];
    if (!table?.length || state.battle) throw new Error('Invalid encounter table or overlapping battle');
    let group = survivors;
    if (!group) {
        let roll = draw(state, 'encounter') * table.reduce((sum, e) => sum + e.weight, 0);
        const encounter = table.find(e => (roll -= e.weight) < 0) || table[table.length - 1];
        group = encounter.enemies.map(definitionId => ({ definitionId, hp: enemies[definitionId].hp }));
    }
    if (tableId === echoContract.tableId && state.flags.TOWER_SILENT) {
        group = group.filter(unit => unit.definitionId !== 'echo_decoy');
    }
    if (tableId === trainContract.tableId && state.flags.GRAVEL_SUPPORT) {
        group = group.filter(unit => unit.definitionId !== 'train_switcher');
    }
    const heroEntity = requireEntity(ecs, HERO, 'actor', 'driver');
    const driver = ecs.get(heroEntity, 'driver');
    const tankEntity = requireEntity(ecs, driver.vehicleId, 'vehicle');
    const inventoryEntity = requireEntity(ecs, INVENTORY, 'inventory');
    const actor = ecs.get(heroEntity, 'actor'), vehicle = ecs.get(tankEntity, 'vehicle');
    const id = `battle.${++state.battleSequence}`;
    const companions = sourceObjectId === H07_EVENT ? [] : ecs.query('partyMember', 'actor', 'driver', 'position', 'identity')
        .filter(entity => entity !== heroEntity && !ecs.get(entity, 'partyMember')!.recovery && ecs.get(entity, 'actor').hp > 0
            && ecs.get(entity, 'position').mapId === state.map.mapId).slice(0, 2);
    const party = [combatant(ecs, heroEntity, tankEntity, state.heroName), ...companions.map(entity => combatant(ecs, entity))];
    state.battle = { id, mapId: state.map.mapId, source, sourceObjectId, backgroundKey,
        ...(fieldEntityId ? { fieldEntityId } : {}),
        ...(state.heroName ? { heroName:state.heroName } : {}),
        ...(party.length > 1 ? { partyIds: party.map(member => member.unitId), activeMemberId: party.find(member => living(ecs, member))?.unitId } : {}),
        round: 0, phase: 'command', outcome: null, gold: 0, experience: 0, loot: [], log: [] };
    for (const member of party) syncMember(ecs, member, id);
    const enemiesByUnitId: Record<string, Entity> = {};
    for (const { definitionId, hp } of group) addEnemy(ecs, state, id, enemiesByUnitId, definitionId, hp);
    const checkpoint = sourceObjectId === H07_EVENT ? { actor, vehicle, inventory: ecs.get(inventoryEntity, 'inventory') } : undefined;
    ecs.set(heroEntity, 'battleCrew', { vehicleEntity: tankEntity, inventoryEntity, enemiesByUnitId, checkpoint });
    ecs.flush(); state.map.encounterDistance = 0;
    if (fieldEntityId) updateFieldEntity(state, state.map.mapId, fieldEntityId, previous =>
        ({ ...previous, encounters: (previous.encounters ?? 0) + 1 }));
    note(state.battle, '遭遇 ' + group.map(({ definitionId }) => enemies[definitionId].name).join('、'));
    if (group.some(unit => unit.definitionId === 'keeper')) {
        note(state.battle, state.flags.R03_SCREEN_BREACHED ? '导轨路障已被击开，守门机的护板来不及合拢。' : '守门机闭合护板，普通攻击受到抵挡。');
        if (state.flags.R03_SENTRY_DISABLED) note(state.battle, '炮带电源已切断，守门机失去辅助供能。');
    }
    if (state.flags.LOCK_VALVE && group.some(unit => unit.definitionId === 'drill')) {
        note(state.battle, '侧阀已经泄流，逆流钻无法潜水。');
    }
    if (state.flags.SALT_CHAIN && group.some(unit => unit.definitionId === 'anchor')) {
        note(state.battle, '锚链已斩断，拖锚兽无法拖住战车。');
    }
    if (group.some(unit => unit.definitionId === 'rivets')) {
        note(state.battle, state.flags.BRIDGE_DRAINED ? '水已退去。钉群露出接头，放电减弱。' : '积水连着导电轨，钉群能沿水放电。');
    }
    if (sourceObjectId === scytheContract.objectId) {
        note(state.battle, state.flags.FALLS_LURE ? '悬索镰已上平台，吊索松垂，护甲接缝露出。' : '悬索镰贴着桥外游走，会借吊索躲开炮火。');
    } else if (sourceObjectId === echoContract.objectId) {
        note(state.battle, state.flags.TOWER_SILENT ? '假信标已停，两台分身无法启动。' : '两台分身用假信号掩护真身，可以先清掉分身。');
    } else if (sourceObjectId === furnaceContract.objectId && state.flags.COAL_VALVE) {
        note(state.battle, '废水渠已泄压，喷炉车的火流变弱了。');
    } else if (sourceObjectId === pupaContract.objectId && state.flags.COAL_SHADE) {
        note(state.battle, '温室遮光板已转开直射光，玻璃蛹的外壳无法聚光。');
    } else if (sourceObjectId === cutterContract.objectId && state.flags.GRAVEL_POWER) {
        note(state.battle, '一侧供电已经切断，履带闸刀合不上护板。');
    } else if (sourceObjectId === trainContract.objectId && state.flags.GRAVEL_SUPPORT) {
        note(state.battle, '分线闸已切断支援，侧线调车机无法上轨。');
    } else if (sourceObjectId === HUB_DISPATCHER && state.flags.HUB_RELAY) {
        note(state.battle, '检修道继电器已断。车道锁失灵，备用车和护板失去一侧供电。');
    }
    emit('BattleStarted', { battleId: id, source, text: state.battle.log[0] });
}

/** Recheck supplies at initiative time because an earlier action can change the target's condition. */
function battleSupplyPlan(ecs: World<Components>, crew: Crew, user: Combatant, action: Extract<BattleAction,{type:'Item'}>, swap?: BattleDriverSwap) {
    const supply = chapterSupply(action.itemId);
    if (!supply?.battle) return 'Unknown battle item';
    const selected = action.targetId ?? user.unitId;
    const targetId = supplyTargetsVehicle(supply) ? driverAfterSwap(selected,swap) : selected;
    const target = crew.members.find(m => m.unitId === targetId);
    if (!target) return '请指定本场战斗中的队员。';
    if (supply.effect !== 'revivePerson' && !living(ecs,target)) return '请指定仍在场且未倒下的队员。';
    const driver = ecs.get(user.entity,'driver');
    if (supply.effect === 'extinguishVehicle' && (target !== user || driver.mode !== 'drive')) {
        return '驾驶时只能扑灭本车的火。';
    }
    const vehicleId = driver.mode === 'drive' ? driver.vehicleId : undefined;
    const inventory = ecs.get(crew.inventory,'inventory');
    const index = inventory.items.findIndex(item => item.templateId === supply.id && canUseInventoryItem(item,user.unitId,vehicleId));
    if (index < 0) return 'No such item in inventory';
    const actor = ecs.get(target.entity,'actor'), vehicle = armorOf(ecs,target);
    const driving = supplyTargetsVehicle(supply) ? !!vehicle && ecs.get(target.entity,'driver').mode === 'drive'
        : driver.mode === 'drive';
    const unit = ecs.get(target.entity,'battleUnit');
    const plan = planSupply(supply,'battle',actor,vehicle,{driving,atVehicle:driving,paralysisTurns:unit.paralysisTurns,burnTurns:unit.burn?.turns,
        vehicleBurnTurns:unit.vehicleBurn?.turns,rally:unit.rally,stimulant:unit.stimulant,smoke:unit.smoke});
    if (plan.error === 'active') return supply.effect === 'rally' || supply.effect === 'stimulant'
        ? '同等或更强的攻击提升仍在生效。' : supply.name+'仍在生效。';
    if (plan.error === 'vehicle') return 'Repair requires boarding';
    if (plan.error === 'clean') return '当前没有酸蚀。';
    if (plan.error === 'alive') return '再生丸只能救起倒地的队员。';
    if (plan.error === 'unburned') return supply.effect === 'extinguishVehicle' ? '本车没有着火。' : '这位队员没有着火。';
    if (plan.error === 'mobile') return '这位队员没有麻痹。';
    if (plan.error === 'full') return 'Already at maximum';
    if (plan.error) return 'Unknown battle item';
    return {supply, target, actor, vehicle, unit, inventory, index, amount:plan.amount};
}

function battleOffensivePlan(ecs: World<Components>, crew: Crew, user: Combatant, itemId: string) {
    const item = offensiveItem(itemId);
    if (!item) return '这件道具不能在战斗中攻击敌人。';
    const driver = ecs.get(user.entity,'driver');
    const car = driver.mode === 'drive' ? armorOf(ecs,user) : undefined;
    if (item.effect === 'ram' && !car) return '驾驶战车时才能用撞击板。';
    const inventory = ecs.get(crew.inventory,'inventory');
    const index = inventory.items.findIndex(entry=>entry.templateId===item.id && canUseInventoryItem(entry,user.unitId,car ? driver.vehicleId : undefined));
    if (index < 0) return '当前队员没有携带这件道具。';
    return {item, inventory, index, power:offensiveItemPower(item,car ? driverDefense(car) : 0)};
}

export function validateAction(ecs: World<Components>, state: GameState, action: BattleAction): string | undefined {
    if (!action || !['Attack', 'ChangeTravelMode', 'SwapDrivers', 'Defend', 'Skill', 'Item', 'UseOffensiveItem', 'Flee', 'Equip', 'UndoOrder'].includes(action.type)) return 'Unknown battle action';
    const battle = state.battle;
    if (!battle || battle.phase !== 'command') return 'Battle is not awaiting a command';
    const crew = battleCrew(ecs, battle);
    const { members, inventory, enemiesByUnitId } = crew;
    const current = members.find(member => member.unitId === (battle.activeMemberId ?? HERO) && canAct(ecs, member));
    if (!current || (action.actorId !== undefined && action.actorId !== current.unitId)) return '当前不是这名队员的指令。';
    if (action.type === 'UndoOrder') {
        return current.unitId === action.actorId && action.round === battle.round && !!action.previousId
            && lastQueuedMember(battle) === action.previousId ? undefined : '无法撤回这条指令。';
    }
    const vehicle = armorOf(ecs, current);
    const driving = !!vehicle && ecs.get(current.entity, 'driver').mode === 'drive';
    if (action.type === 'Skill') {
        const snapshot = { battle, ecs: ecs.snapshot() };
        if (action.skill === 'repair') return battleRepairPlan(snapshot, current.unitId, action.targetId) ? undefined
            : '需要步战机械师、回收废料及装甲受损的在场战车。';
        if (action.skill === 'protect') return canProtect(snapshot, current.unitId) ? undefined : '需要徒步的格斗家和可护卫的队员。';
        return '未知职业技能。';
    }
    if (action.type === 'SwapDrivers') {
        const choices = battleDriverSwaps({ battle, ecs:ecs.snapshot(), flags:state.flags });
        return choices.some(row => row.actorId === action.actorId && row.otherId === action.otherId &&
            row.vehicleId === action.vehicleId && row.otherVehicleId === action.otherVehicleId && row.round === action.round)
            ? undefined : '换驾条件已变化，请重新选择同行的驾驶员。';
    }
    if (action.type === 'ChangeTravelMode') {
        if (!['walk', 'drive'].includes(action.mode)) return 'Invalid travel mode';
        if ((action.mode === 'drive') === driving) return 'Already in this travel mode';
        if (action.mode === 'drive') {
            if (battle.sourceObjectId === pupaContract.objectId) return '温室内只能步战。';
            if (ecs.get(current.entity, 'driver').vehicleId === TANK && hunterVehiclePending(state.flags)) {
                return '归途还在验收，战后请找路边的回收工。';
            }
            const position = ecs.get(current.entity, 'position');
            const parked = current.tank === undefined ? undefined : ecs.get(current.tank, 'position');
            if (!parked || position.mapId !== parked.mapId || position.x !== parked.x || position.y !== parked.y)
                return 'Return to the parked vehicle to board';
        }
    }
    if (action.type === 'Attack') {
        if (!['main', 'secondary', 'special', 'personal'].includes(action.weapon)) return 'Unknown weapon';
        const shell = action.shellId === undefined ? undefined : specialShell(action.shellId);
        if (action.shellId !== undefined && (!shell || action.weapon !== 'main')) return '特种弹必须由主炮发射。';
        const target = battleEnemy(ecs, battle, enemiesByUnitId[action.targetId]);
        if (!target || target.hp <= 0) return 'Invalid or defeated target';
        if (action.weapon === 'personal' && driving) return 'Personal weapon requires disembarking';
        if (action.weapon !== 'personal') {
            if (!driving || !vehicle) return 'Vehicle weapons require boarding';
            return planVehicleShot(vehicle,action.weapon,shell).error;
        }
    }
    if (action.type === 'Item') {
        const plan = battleSupplyPlan(ecs,crew,current,action);
        if (typeof plan === 'string') return plan;
    }
    if (action.type === 'UseOffensiveItem') {
        const target = battleEnemy(ecs,battle,enemiesByUnitId[action.targetId]);
        if (!target || target.hp <= 0) return '请选择仍在场的敌人。';
        const plan = battleOffensivePlan(ecs,crew,current,action.itemId);
        if (typeof plan === 'string') return plan;
    }
    return undefined;
}

interface BattleLoadout {
    actorEntity: Entity;
    inventoryEntity: Entity;
    actor: Components['actor'];
    bag: Components['inventory'];
    partyMember?: Components['partyMember'];
    text: string;
}

export function prepareBattleLoadout(ecs: World<Components>, state: GameState, action: BattleEquipmentAction): BattleLoadout | { error: string } {
    const battle = state.battle!;
    const crew = battleCrew(ecs, battle);
    const member = crew.members.find(candidate => candidate.unitId === (battle.activeMemberId ?? HERO))!;
    const driver = ecs.get(member.entity, 'driver');
    const bag = ecs.get(crew.inventory, 'inventory');
    const companion = ecs.has(member.entity, 'partyMember') ? ecs.get(member.entity, 'partyMember') : undefined;
    const tank = member.tank ?? ecs.get(crew.hero, 'battleCrew').vehicleEntity;
    const plan = prepareBattleEquipment({
        actor: ecs.get(member.entity, 'actor'), role:companion?.role, hero: ecs.get(member.entity, 'position'), driver,
        vehicle: ecs.get(tank, 'vehicle'), tank: ecs.get(tank, 'position'), flags: state.flags,
        sequence: state.commandSequence+1, inventory: companion ? { ...bag, equippedIds: companion.mounts } : bag,
    }, action, member.unitId);
    if ('error' in plan) return plan;
    const { equippedIds, ...inventory } = plan.party.inventory;
    if (companion) return {
        actorEntity: member.entity, inventoryEntity: crew.inventory, actor: plan.party.actor,
        bag: { ...inventory, equippedIds: bag.equippedIds }, partyMember: { ...companion, mounts: equippedIds },
        text: companion.name+'：'+plan.text,
    };
    return {
        actorEntity: member.entity, inventoryEntity: crew.inventory, actor: plan.party.actor,
        bag: plan.party.inventory, text: plan.text,
    };
}

export function applyBattleLoadout(ecs: World<Components>, state: GameState, plan: BattleLoadout, emit: Emit): void {
    ecs.set(plan.actorEntity, 'actor', plan.actor);
    if (plan.partyMember) ecs.set(plan.actorEntity, 'partyMember', plan.partyMember);
    ecs.set(plan.inventoryEntity, 'inventory', plan.bag);
    refreshBattleParty(ecs, state.battle!);
    emit('BattleEquipmentChanged', { battleId: state.battle!.id, actorId: ecs.get(plan.actorEntity, 'identity').persistentId, text: plan.text });
}

function syncMember(ecs: World<Components>, member: Combatant, battleId?: string): void {
    const actor = ecs.get(member.entity, 'actor'), vehicle = armorOf(ecs, member);
    const unit: BattleUnit = battleId ? { battleId, unitId: member.unitId, side: 'party',
        definitionId: member.role ?? 'hero',
        name: member.name, hp: 0, maxHp: 0, attack: 0, defense: 0, speed: 0, guarding: false } : ecs.get(member.entity, 'battleUnit');
    const driving = !!vehicle && ecs.get(member.entity, 'driver').mode === 'drive';
    unit.name = driving && vehicle ? `${vehicleName(vehicle)}与${member.name}` : member.name;
    unit.hp = actor.hp > 0 ? actor.hp + (driving ? vehicle!.sp : 0) : 0;
    unit.maxHp = actor.maxHp + (driving ? vehicle!.maxSp : 0);
    unit.attack = personalAttack(actor,member.role);
    unit.defense = driving ? driverDefense(vehicle!) : personalDefense(actor);
    unit.speed = initiative(actor, driving);
    ecs.set(member.entity, 'battleUnit', unit);
}

export function refreshBattleParty(ecs: World<Components>, battle: BattleState): void {
    ecs.flush();
    for (const member of battleCrew(ecs, battle).members) syncMember(ecs, member);
    ecs.flush();
}

/** A legacy save may already have cleared the visible machine before the guild existed. */
export function claimRivetjawBounty(ecs: World<Components>, state: GameState, emit: Emit): void {
    const status = rivetjawStatus(state);
    let text = bountyLine(status === 'wanted' ? 'guild.report.wanted'
        : status === 'claimed' && state.flags.PARTY_MECHANIC ? 'guild.claimed-crew' : `guild.${status}`);
    if (status === 'pending') {
        const inv = requireEntity(ecs, INVENTORY, 'inventory'), inventory = ecs.get(inv, 'inventory');
        const balance = goldAfter(inventory.money,RIVETJAW_PAYOUT);
        if (!validGold(balance)) text = bountyLine('guild.full');
        else {
            inventory.money = balance;
            ecs.set(inv, 'inventory', inventory); ecs.flush();
            state.rewards[RIVETJAW_BOUNTY] = 'claimed';
        }
    }
    emit('Interaction', { id: RIVETJAW_BOUNTY, text }, {
        mapId: state.map.mapId, objectId: 'facility.r01.guild', lines: [chapterSpeech('npc.r01.town.guild', text)],
    });
}

function settle(ecs: World<Components>, state: GameState, crew: Crew, outcome: 'victory' | 'defeat' | 'fled', emit: Emit): void {
    const battle = state.battle!;
    if (state.committedBattleIds.includes(battle.id)) return;
    battle.outcome = outcome; battle.phase = 'result';
    delete battle.activeMemberId;
    delete battle.queuedActions;
    const { hero, inventory: inv, enemiesByUnitId } = crew;
    const inventory = ecs.get(inv, 'inventory');
    if (outcome !== 'victory') delete battle.practice;
    if (outcome === 'victory') {
        const salvage: string[] = [];
        for (const entity of Object.values(enemiesByUnitId)) {
            const unit = battleEnemy(ecs, battle, entity);
            if (!unit) continue;
            const part = chapterProgress.enemySalvage[unit.definitionId];
            if (part && battle.source === 'random' && !battle.bountyId) salvage.push(part);
            battle.gold += enemies[unit.definitionId].gold;
            battle.experience += enemies[unit.definitionId].experience;
        }
        const rental = ecs.query('vehicle').some(entity => ecs.get(entity, 'vehicle').rental === true);
        if (rental) battle.gold = Math.floor(battle.gold * 0.75);
        const balance = goldAfter(inventory.money,battle.gold);
        if (validGold(balance)) inventory.money = balance;
        else { battle.gold = 0; note(battle,'金钱已达上限。'); }
        const levels: string[] = [];
        for (const member of crew.members) {
            if (!living(ecs,member)) {
                if (battle.practice) delete battle.practice[member.unitId];
                continue;
            }
            const actor = ecs.get(member.entity, 'actor');
            const growth = advanceExperience(actor,battle.experience);
            const promoted: string[] = [];
            if (growth) {
                (battle.levelsBeforeGain ??= {})[member.unitId]=actor.level-growth;
                promoted.push('角色升至'+actor.level+'级');
            }
            const gains = battle.practice?.[member.unitId];
            if (gains) for (const skill of professionSkills) {
                if (!gains[skill]) continue;
                const earned = trainSkill(actor,member.role,skill,gains[skill]);
                gains[skill] = earned;
                const xp = actor.proficiency![skill];
                if (skillRank(xp)>skillRank(xp-earned)) promoted.push(skillNames[skill]+'升至'+skillRank(xp)+'级');
            }
            if (promoted.length) levels.push(member.name+'　'+promoted.join('、')+'。');
            ecs.set(member.entity, 'actor', actor);
        }
        let lootNotice = '', carriedBy = '';
        if (battle.sourceObjectId === H07_EVENT) {
            state.flags.R01_H07_BATTLE = true;
            if (!state.flags.R01_20MM_REWARD) {
                state.flags.R01_20MM_REWARD = true;
                inventory.items.push(markInventoryOwner({ instanceId: recovered20mmInstance, templateId: recovered20mm }, ecs.get(hero, 'driver').vehicleId));
                battle.loot.push(recovered20mm);
            }
        } else {
            const templateId = victoryLoot(draw(state, 'loot'),salvage);
            if (templateId) {
                const item = { instanceId: `${battle.id}.loot.0`, templateId };
                const cargo = chapterItems[templateId].kind.startsWith('vehicle');
                const carrier = cargo ? undefined : crew.members.find(member =>
                    living(ecs,member) && inventoryHasSpace(inventory.items,member.unitId,templateId));
                const owner = cargo ? ecs.get(hero,'driver').vehicleId : carrier?.unitId;
                if (owner && (carrier || inventoryHasSpace(inventory.items,owner,templateId))) {
                    if (carrier && owner !== HERO) carriedBy = '（'+carrier.name+'携带）';
                    inventory.items.push(markInventoryOwner(item,owner));
                    battle.loot.push(templateId);
                } else lootNotice = '库存已满，未带走'+chapterItems[templateId].name+'。';
            }
        }
        if (battle.sourceObjectId) {
            const changes = state.mapChanges[battle.mapId] || { resolvedIds: [] };
            if (!changes.resolvedIds.includes(battle.sourceObjectId)) changes.resolvedIds.push(battle.sourceObjectId);
            state.mapChanges[battle.mapId] = changes;
        }
        let bounty = '';
        if (battle.sourceObjectId === RIVETJAW_OBJECT && state.rewards[RIVETJAW_BOUNTY] !== 'claimed') {
            state.rewards[RIVETJAW_BOUNTY] = 'pending';
            bounty = '可回公会领奖。';
        }
        const local = southernContract(battle.sourceObjectId);
        if (local && (local === scytheContract || local === echoContract || local === furnaceContract ||
            local === pupaContract || local === cutterContract || local === trainContract)) {
            note(battle, `讨伐赏金 ${local.payout}G，${local.collection}。`);
        }
        if (battle.loot.length) lootNotice = '战利品　' + battle.loot.map(id=>chapterItems[id].name).join('、') + carriedBy + '。';
        const receipt = `获得 ${battle.gold}G、${battle.experience}经验。${rental ? '已扣租车分成。' : ''}${lootNotice}`;
        if (levels.length && (battle.partyIds?.length ?? 0)>1) battle.rewardSummary = receipt+bounty;
        note(battle, receipt+levels.join('')+bounty);
    } else if (outcome === 'defeat') {
        // The factory checkpoint restores the entire pre-battle inventory. Never
        // charge a temporary fee that would survive only in the player's report.
        if (battle.sourceObjectId === H07_EVENT) {
            note(battle, `战败，退回${h07Checkpoint(state.flags).name}。保留金钱，恢复出战前的车况和物资。`);
        } else {
            const loss = Math.floor(inventory.money * 0.1); inventory.money = goldAfter(inventory.money,-loss);
            note(battle, `战败，损失 ${loss}G。返回安全点并恢复基础状态。`);
        }
    } else note(battle, '脱离战斗，返回原位置。');
    ecs.set(inv, 'inventory', inventory); ecs.flush();
    refreshBattleParty(ecs, battle);
    state.committedBattleIds.push(battle.id);
    if (battle.fieldEntityId) {
        const survivors = battle.source === 'random' && outcome !== 'victory'
            ? Object.values(enemiesByUnitId).flatMap(entity => {
                const unit = battleEnemy(ecs, battle, entity);
                return unit && unit.hp > 0 ? [{ definitionId: unit.definitionId, hp: unit.hp }] : [];
            }) : [];
        updateFieldEntity(state, battle.mapId, battle.fieldEntityId, previous => {
            const { survivors: _priorSurvivors, ...saved } = previous;
            return { ...saved, lastOutcome: outcome,
                ...(outcome === 'victory' ? { victories: (previous.victories ?? 0) + 1 } : {}),
                ...(survivors.length ? { survivors } : {}) };
        });
    }
    emit('BattleSettled', { battleId: battle.id, outcome, gold: battle.gold, experience: battle.experience,
        text: battle.log[battle.log.length - 1] });
}

function tickPartyBurn(ecs: World<Components>, battle: BattleState, member: Combatant, fresh: ReadonlySet<Entity>, emit: Emit): void {
    const unit = ecs.get(member.entity, 'battleUnit');
    if (!unit.burn || fresh.has(member.entity) || !living(ecs, member)) return;
    const actor = ecs.get(member.entity, 'actor');
    const damage = Math.min(actor.hp, unit.burn.damage);
    actor.hp -= damage;
    if (--unit.burn.turns === 0 || !actor.hp) delete unit.burn;
    const text = member.name + '受到灼伤，损失 ' + damage + ' HP。' + (!unit.burn && actor.hp ? '火熄灭了。' : '');
    note(battle, text);
    emit('BattleActionResolved', { battleId: battle.id, kind: 'burn', actorId: member.unitId, targetId: member.unitId,
        targetName: member.name, actionName: '灼伤', hp: actor.hp, hpDamage: damage, damage, text });
    ecs.set(member.entity, 'actor', actor);
    ecs.set(member.entity, 'battleUnit', unit);
    ecs.flush();
    syncMember(ecs, member);
    ecs.flush();
    markDown(ecs, member);
}

function tickVehicleBurn(ecs: World<Components>, battle: BattleState, member: Combatant, fresh: ReadonlySet<Entity>, emit: Emit): void {
    const unit = ecs.get(member.entity, 'battleUnit'), vehicle = armorOf(ecs, member);
    if (!unit.vehicleBurn || !vehicle || member.tank === undefined || fresh.has(member.entity)) return;
    const damage = Math.min(vehicle.sp,unit.vehicleBurn.damage);
    vehicle.sp -= damage;
    if (--unit.vehicleBurn.turns === 0 || vehicle.sp === 0) delete unit.vehicleBurn;
    const text = vehicleName(vehicle) + (damage > 0 ? `的装甲被烧掉 ${damage} SP。` : '的装甲已经耗尽。')
        + (!unit.vehicleBurn ? '车体火焰熄灭了。' : '');
    note(battle,text);
    emit('BattleActionResolved', {battleId:battle.id,kind:'burn',actorId:member.unitId,targetId:member.unitId,
        targetName:vehicleName(vehicle),actionName:'车体燃烧',effect:'vehicleBurn',sp:vehicle.sp,spDamage:damage,damage,text});
    ecs.set(member.entity,'battleUnit',unit);
    ecs.set(member.tank,'vehicle',vehicle);
    ecs.flush();
    syncMember(ecs,member);
    ecs.flush();
}

function tickCorrosion(ecs: World<Components>, battle: BattleState, member: Combatant, fresh: ReadonlySet<string>, emit: Emit): void {
    const actor = ecs.get(member.entity, 'actor'), vehicle = armorOf(ecs, member);
    const driving = ecs.get(member.entity, 'driver').mode === 'drive';
    const tickPerson = actor.corrosion && !fresh.has(member.unitId + ':person');
    const tickVehicle = driving && vehicle?.corrosion && !fresh.has(member.unitId + ':vehicle');
    if (!tickPerson && !tickVehicle) return;
    const age = (target: { corrosion?: number }): void => {
        const turns = target.corrosion ?? 0;
        if (turns <= 1) delete target.corrosion;
        else target.corrosion = turns - 1;
    };
    const announce = (text: string, hpDamage: number, spDamage: number): void => {
        note(battle, text);
        emit('BattleActionResolved', { battleId: battle.id, kind: 'corrode', targetId: member.unitId, hp: actor.hp,
            sp: vehicle?.sp ?? 0, hpDamage, spDamage, text });
    };
    if (tickPerson) {
        const damage = Math.min(actor.hp, 2);
        actor.hp -= damage;
        age(actor);
        announce(`${member.name}受到酸蚀，损失 ${damage} HP。${actor.corrosion ? '' : '酸蚀已结束。'}`, damage, 0);
    }
    if (tickVehicle && vehicle) {
        const damage = Math.min(vehicle.sp, 3);
        vehicle.sp -= damage;
        age(vehicle);
        announce(`${vehicleName(vehicle)}受到酸蚀，损失 ${damage} SP。${vehicle.corrosion ? '' : '酸蚀已结束。'}`, 0, damage);
    }
    ecs.set(member.entity, 'actor', actor);
    if (vehicle && member.tank !== undefined) ecs.set(member.tank, 'vehicle', vehicle);
    ecs.flush(); syncMember(ecs, member); ecs.flush();
    markDown(ecs, member);
}

function openKeeperCore(unit: BattleUnit): string {
    if (unit.definitionId !== 'keeper' || unit.keeperCoreOpen || unit.hp === 0 || unit.hp > unit.maxHp/2) return '';
    unit.keeperCoreOpen = true;
    unit.guarding = false;
    return '守门机护板断裂，露出核心炮管。进入第二阶段！';
}

function attackTargets(ecs: World<Components>, battle: BattleState, enemiesByUnitId: Crew['enemiesByUnitId'],
    targetId: string, scope: OffensiveItemScope, allowOtherTarget = true): Entity[] {
    const selected = battleEnemy(ecs,battle,enemiesByUnitId[targetId]);
    const alive = Object.values(enemiesByUnitId).flatMap(entity => {
        const unit = battleEnemy(ecs,battle,entity);
        return unit && unit.hp > 0 ? [{entity,unit}] : [];
    });
    const primary = alive.find(({unit})=>unit.unitId===targetId)
        ?? (scope === 'group' && selected ? alive.find(({unit})=>unit.definitionId===selected.definitionId) : undefined)
        ?? (scope === 'all' || allowOtherTarget ? alive[0] : undefined);
    if (!primary) return [];
    const others = scope === 'single' ? [] : alive.filter(({entity,unit})=>entity!==primary.entity
        && (scope === 'all' || unit.definitionId===primary.unit.definitionId));
    return [primary,...others].map(({entity})=>entity);
}

/** Commit both seats together before initiative. Damage, mounts and targeting stay with the chassis. */
function exchangeBattleDrivers(ecs: World<Components>, battle: BattleState, crew: Crew, from: Combatant, to: Combatant, emit: Emit): void {
    const first = from.tank!, second = to.tank!;
    const lead = from.entity === crew.hero || to.entity === crew.hero;
    if (lead) {
        const previous = from.entity === crew.hero ? first : second;
        const next = from.entity === crew.hero ? second : first;
        activateVehicleEquipment(ecs,crew.inventory,next,previous);
        ecs.set(crew.hero,'battleCrew',{...ecs.get(crew.hero,'battleCrew'),vehicleEntity:next});
    }
    const firstBurn = ecs.get(from.entity,'battleUnit').vehicleBurn;
    const secondBurn = ecs.get(to.entity,'battleUnit').vehicleBurn;
    const board = (member: Combatant, tank: Entity, burn: BattleUnit['vehicleBurn']) => {
        const vehicleId = ecs.get(tank,'identity').persistentId;
        member.tank = tank;
        ecs.set(member.entity,'position',ecs.get(tank,'position'));
        ecs.set(member.entity,'driver',{...ecs.get(member.entity,'driver'),vehicleId});
        if (member.entity !== crew.hero)
            ecs.set(member.entity,'partyMember',{...ecs.get(member.entity,'partyMember'),lastVehicleId:vehicleId});
        const unit = ecs.get(member.entity,'battleUnit');
        if (burn) unit.vehicleBurn = burn;
        else delete unit.vehicleBurn;
        ecs.set(member.entity,'battleUnit',unit);
    };
    board(from,second,secondBurn);
    board(to,first,firstBurn);
    for (const enemy of Object.values(crew.enemiesByUnitId)) {
        const unit = battleEnemy(ecs,battle,enemy);
        if (unit?.anchorTargetId !== from.unitId && unit?.anchorTargetId !== to.unitId) continue;
        unit.anchorTargetId = unit.anchorTargetId === from.unitId ? to.unitId : from.unitId;
        ecs.set(enemy,'battleUnit',unit);
    }
    ecs.flush();
    syncMember(ecs,from); syncMember(ecs,to); ecs.flush();
    const text = from.name+'接手'+vehicleName(ecs.get(second,'vehicle'))+'，'+to.name+'接手'+vehicleName(ecs.get(first,'vehicle'))+'。';
    note(battle,text);
    emit('BattleActionResolved',{battleId:battle.id,kind:'swapDrivers',actorId:from.unitId,targetId:to.unitId,
        actorName:from.name,targetName:to.name,actionName:'换驾',text});
}

export function resolveTurn(ecs: World<Components>, state: GameState, action: Exclude<BattleAction, { type: 'Equip' }>, emit: Emit): void {
    const battle = state.battle!;
    if (action.type === 'UndoOrder') {
        const orders = { ...battle.queuedActions };
        delete orders[action.previousId];
        if (Object.keys(orders).length) battle.queuedActions = orders;
        else delete battle.queuedActions;
        battle.activeMemberId = action.previousId;
        return;
    }
    const crew = battleCrew(ecs, battle);
    const { hero, members, inventory: inv, enemiesByUnitId } = crew;
    const active = members.filter(member => living(ecs, member));
    const eligible = active.filter(member => canAct(ecs, member));
    const actions = { ...battle.queuedActions, [battle.activeMemberId ?? HERO]: action };
    const swap = Object.values(actions).find((order): order is BattleDriverSwap => order.type === 'SwapDrivers');
    const waiting = eligible.find(member => !actions[member.unitId] && member.unitId !== swap?.otherId);
    if (waiting) {
        battle.queuedActions = actions;
        battle.activeMemberId = waiting.unitId;
        return;
    }
    delete battle.queuedActions;
    const freshCorrosion = new Set<string>();
    const freshParalysis = new Set<string>();
    const freshBurns = new Set<Entity>(), freshVehicleBurns = new Set<Entity>();
    const revived = new Set<Entity>();
    let mainFired = false;
    battle.round++;
    note(battle, `第 ${battle.round} 回合`);
    const fleeing = eligible.find(member => actions[member.unitId]?.type === 'Flee');
    if (fleeing) {
        if (battleMayFlee(battle) && (battle.sourceObjectId === HUB_DISPATCHER || draw(state, 'battle') < 0.65)) {
            emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: fleeing.unitId, success: true, text: '成功脱离战斗。' });
            settle(ecs, state, crew, 'fled', emit); return;
        }
        note(battle, battle.source === 'visible' ? '特殊敌人无法逃跑。' : '逃跑失败！');
        emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: fleeing.unitId, success: false, text: battle.log[battle.log.length - 1] });
    }
    if (swap) exchangeBattleDrivers(ecs,battle,crew,eligible.find(m => m.unitId === swap.actorId)!,
        eligible.find(m => m.unitId === swap.otherId)!,emit);
    const order = Object.values(enemiesByUnitId).flatMap(entity => {
        const unit = battleEnemy(ecs, battle, entity);
        const canPull = unit?.definitionId === 'dispatcher' ? !state.flags.HUB_RELAY : !state.flags.SALT_CHAIN;
        const pulling = !!unit?.anchorTargetId && canPull && !unit.disrupted && !unit.sleepActions;
        return unit && unit.hp > 0 ? [{ entity, speed: unit.speed, pulling }] : [];
    });
    let enemiesAlive = order.length;
    const byEntity = new Map(members.map(member => [member.entity, member]));
    const byUnitId = new Map(members.map(member => [member.unitId, member]));
    let protector = active.find(member => {
        const action = actions[member.unitId];
        return action?.type === 'Skill' && action.skill === 'protect';
    });
    for (const member of active) {
        const party = ecs.get(member.entity, 'battleUnit');
        party.guarding = actions[member.unitId]?.type === 'Defend' || protector === member;
        ecs.set(member.entity, 'battleUnit', party);
        if (party.guarding) emit('BattleActionResolved', { battleId: battle.id, kind: 'guard', actorId: member.unitId,
            text: (member.entity === hero ? '' : member.name) + '采取防御姿态，本回合受到的伤害减半。' });
        if (actions[member.unitId] && actions[member.unitId].type !== 'SwapDrivers') order.push({ entity: member.entity, speed: party.speed, pulling: false });
    }
    ecs.flush();
    // A taut chain pulls before vehicle fire. Defend has already braced the vehicle above.
    order.sort((a, b) => Number(b.pulling) - Number(a.pulling) || b.speed - a.speed || a.entity - b.entity);
    const snaredDrivers = new Set<string>();
    // Each member resolves at most one order per round. Marks belong to the
    // actual target, so a retargeted or splash hit uses that target's mark.
    const litTargets = new Set<Entity>();
    const driving = (candidate: Combatant) => living(ecs, candidate) && candidate.tank !== undefined
        && ecs.get(candidate.entity, 'driver').mode === 'drive';
    // One successful order can have several targets or projectiles, but trains only once.
    const trained = new Set<string>();
    const practice = (member: Combatant, skill: ProfessionSkill) => {
        if (trained.has(member.unitId)) return;
        trained.add(member.unitId);
        const gains = (battle.practice ??= {})[member.unitId] ??= {driving:0,repair:0,combat:0};
        gains[skill] += skill==='repair' ? 8 : primarySkill(member.role)===skill ? 4 : 2;
    };
    const attack = (attacker: BattleUnit, targetEntity: Entity, power: number, weapon: string,
        {move,shell,item,flare = false,splash = false}: {move?: ReturnType<typeof enemyMove>; shell?: Readonly<SpecialShellRow>;
            item?: Readonly<OffensiveItem>; flare?: boolean; splash?: boolean} = {}): void => {
        const target = ecs.get(targetEntity, 'battleUnit');
        const defender = byEntity.get(targetEntity);
        const partyActor = defender ?? byUnitId.get(attacker.unitId);
        const beforeHp = partyActor ? ecs.get(partyActor.entity, 'actor').hp : 0;
        const beforeSp = partyActor ? armorOf(ecs, partyActor)?.sp ?? 0 : 0;
        const armored = !!defender && defender.tank !== undefined && ecs.get(targetEntity, 'driver').mode === 'drive';
        let damageNotice = attacker.definitionId === 'pupa' && move?.effect === 'shot' && !state.flags.COAL_SHADE
            ? '壳缝已张开，趁机攻击。' : '';
        let mainGunBroken = false, engineStopped = false;
        const climate = move?.effect === 'fire' ? 'fire' : move?.element;
        // Capture the actual shooter's equipment before the round can advance or a save can be restored.
        const personal = weapon==='personal' && !defender && partyActor
            ? chapterItems[ecs.get(partyActor.entity,'actor').weapon || ''] ?? defaultPersonalEquipment.weapon : undefined;
        const mounted = !defender && partyActor && weapon !== 'personal' && !item ? armorOf(ecs, partyActor) : undefined;
        const auxiliary = weapon === 'special' ? mounted?.special : weapon === 'secondary' ? mounted?.secondaryGun : undefined;
        const mountId = weapon === 'main' ? mounted?.mainGun : auxiliary;
        const model = mountId ? chapterItems[mountId]?.name : undefined;
        const description = (miss: boolean, damage: number): string => {
            const label = move?.name ?? shell?.name ?? item?.name ?? personal?.name ?? model;
            const element = move?.element;
            const method = label ? `（${label}${element ? ' · '+vehicleClimate[element].damageName : ''}）` : '';
            const result = miss ? '未命中。' : armored && damage === 0 ? '未能击穿装甲。' : `造成 ${damage} 伤害。`;
            return `${attacker.name}攻击${target.name}${method}，${result}${move?.warning || ''}${damageNotice}`;
        };
        const resolved = (miss: boolean, damage: number): void => {
            if (attacker.side==='party' && partyActor && !miss && damage>0) {
                if (weapon==='personal') practice(partyActor,'combat');
                else if (weapon==='main' || weapon==='secondary' || weapon==='special') practice(partyActor,'driving');
            }
            const vehicleImpact = damage === 0 ? 'deflected' : damage <= beforeSp ? 'armor' : 'hull';
            const hp = partyActor ? ecs.get(partyActor.entity, 'actor').hp : 0;
            const sp = partyActor ? armorOf(ecs, partyActor)?.sp ?? 0 : 0;
            const targetHp = ecs.get(targetEntity, 'battleUnit').hp;
            const firing = !splash ? mounted : undefined;
            emit('BattleActionResolved', { battleId: battle.id, kind: splash ? 'splash' : 'attack', actorId: attacker.unitId,
                targetId: target.unitId, actorName: attacker.name, targetName: target.name, weapon, effect: move?.effect ?? item?.effect ?? weapon, miss, damage,
                ...(shell ? { shellId: shell.id, actionName: shell.name } : move ? { actionName: move.name }
                    : item ? { itemId:item.id, actionName:item.name } : model ? { actionName:model } : {}),
                ...(firing ? { ammoAfter: firing.ammo, specialAmmoAfter: firing.specialAmmo ?? 0 } : {}),
                ...(weapon === 'main' && mounted?.mainGun ? { mainGunId: mounted.mainGun } : {}),
                ...(auxiliary ? { auxiliaryId:auxiliary } : {}),
                ...(personal ? { personalWeaponId:personal.id, actionName:personal.name } : {}),
                ...(armored && !miss ? { vehicleImpact, mainGunBroken, engineStopped } : {}),
                hp, sp, hpDamage: beforeHp - hp, spDamage: beforeSp - sp, targetHp,
                defeated: targetHp <= 0, text: description(miss, damage) });
        };
        const overpoweringCannon = weapon === 'main' && !shell && earlySmallEnemies.includes(target.definitionId);
        const onCable = target.definitionId === 'scythe' && target.guarding && !state.flags.FALLS_LURE;
        const echoCovered = target.definitionId === 'echo' && !state.flags.TOWER_SILENT && Object.values(enemiesByUnitId).some(entity => {
            const decoy = battleEnemy(ecs, battle, entity);
            return decoy?.definitionId === 'echo_decoy' && decoy.hp > 0;
        });
        let missPercent = 8;
        if (onCable && !defender && !item && weapon !== 'personal') {
            missPercent += 30;
            damageNotice += '悬索镰借吊索躲避炮火。';
        }
        if (echoCovered) {
            missPercent += 26;
            damageNotice += '分身的假信号干扰了瞄准。';
        }
        if (!defender && litTargets.has(targetEntity)) {
            missPercent -= flareGun.accuracy;
            damageNotice += '标灯指示了目标位置。';
        }
        if (defender && target.smoke) {
            missPercent += target.smoke;
            delete target.smoke;
            ecs.set(targetEntity,'battleUnit',target);
            ecs.flush();
            damageNotice += '烟雾散去。';
        }
        if (partyActor && !defender && !item && weapon !== 'personal') {
            const driver = ecs.get(partyActor.entity, 'driver');
            if (driver.mode === 'drive' && ecs.get(inv,'inventory').items.some(entry=>
                entry.templateId===radarId && canUseInventoryItem(entry,partyActor.unitId,driver.vehicleId))) missPercent -= radarBonus;
        }
        if (draw(state, 'battle') < missPercent/100 && !overpoweringCannon) { note(battle, description(true, 0)); resolved(true, 0); return; }
        // A hit is not necessarily armor penetration. Weak local wildlife
        // cannot chip SP just because the attack connected.
        const minimum = armored ? 0 : 1;
        const body = defender ? undefined : enemies[target.definitionId].bodyKind ?? 'organic';
        const role = attacker.side === 'party' ? attacker.definitionId : '';
        const armorBreak = role === 'fighter' && weapon === 'personal' && target.guarding && !defender;
        const mechanicalStrike = role === 'mechanic' && weapon === 'personal' && body === 'mechanical';
        const specializedHit = !!shell?.effectiveAgainst && body === shell.effectiveAgainst;
        const piercing = item?.pierce ?? (specializedHit && shell?.effect === 'pierce' ? shell.effectValue : undefined);
        const piercedCutter = target.definitionId === 'cutter' && !!piercing;
        const ordinaryDefense = armorBreak ? Math.max(0,target.defense - 4) : target.defense;
        const defense = piercing ? Math.floor(ordinaryDefense * (100-piercing) / 100) : ordinaryDefense;
        if (mechanicalStrike && partyActor) power += 2 + Math.floor(actorAttributes(ecs.get(partyActor.entity,'actor'),'mechanic').repairLevel / 2);
        let damage = Math.max(minimum, power - defense + Math.floor(draw(state, 'battle') * 5) - 2);
        if (target.guarding && !overpoweringCannon && !armorBreak && !piercedCutter) {
            damage = Math.max(minimum, Math.floor(damage / 2));
            if (target.definitionId === 'pupa') damageNotice += '反射外壳挡去了一半伤害。';
            if (target.definitionId === 'cutter') damageNotice += '拦车护板挡去了一半伤害。';
            if (target.definitionId === 'dispatcher') damageNotice += '回路护板挡去了一半伤害。';
        }
        if (target.definitionId === 'brood' && Object.values(enemiesByUnitId).some(entity => {
            const enemy = battleEnemy(ecs, battle, entity);
            return enemy?.definitionId === 'broodling' && enemy.hp > 0;
        })) {
            damage = Math.max(minimum, Math.floor(damage / 2));
            damageNotice += '幼虫挡在母虫前面，伤害减半。';
        }
        let totalDamage = damage;
        if (defender) {
            const actor = ecs.get(defender.entity, 'actor'), vehicle = armorOf(ecs, defender);
            if (armored && climate && damage > 0) {
                const driver = ecs.get(defender.entity, 'driver');
                const cargo = ecs.get(inv, 'inventory').items;
                const carries = (templateId:string) => cargo.some(entry =>
                    entry.templateId === templateId && canUseInventoryItem(entry, defender.unitId, driver.vehicleId));
                const {templateId,name,damageName} = vehicleClimate[climate];
                // The dedicated unit takes priority over the cabin air conditioner.
                const resistance = carries(templateId) ? {name,percent:45}
                    : carries('item.fc.d3') ? {name:'空调',percent:25} : undefined;
                if (resistance) {
                    damage = Math.floor(damage * (100-resistance.percent) / 100);
                    damageNotice += resistance.name+`减轻了${damageName}伤害。`;
                }
            } else if (!armored && climate === 'fire' && actor.armor === 'item.coal.cloak') {
                damage = Math.max(minimum, Math.floor(damage * 65 / 100));
                damageNotice += '耐热斗篷减轻了喷火伤害。';
            }
            if (move?.effect === 'shock') {
                const driver = ecs.get(defender.entity, 'driver');
                const hasShield = armored && ecs.get(inv, 'inventory').items.some(entry =>
                    entry.templateId === 'item.fc.d8' && canUseInventoryItem(entry, defender.unitId, driver.vehicleId));
                if (hasShield || (!armored && actor.legs === 'item.bridge.boots')) {
                    damage = Math.max(minimum, Math.floor(damage * (hasShield ? 0.6 : 0.7)));
                    damageNotice += (hasShield ? '护屏' : '绝缘靴') + '减轻了电击。';
                }
            }
            if (move?.effect === 'sand' && !armored && actor.head === 'item.wind.goggles') {
                damage = Math.max(minimum, Math.floor(damage / 2));
                damageNotice += '风镜挡住了飞沙。';
            }
            totalDamage = damage;
            if (armored && vehicle) {
                const absorbed = Math.min(damage, vehicle.sp);
                vehicle.sp -= absorbed; damage -= absorbed;
                const gunReady = mainGunReady(vehicle), engineReady = tankDriveReady(vehicle);
                const independentParts = vehicle.partDamage !== undefined && !vehicle.wear && battle.sourceObjectId !== H07_EVENT;
                if (!independentParts) applyChassisDamage(vehicle, damage);
                else if (damage > 0 && vehiclePartCondition(vehicle, 'chassis') !== 'broken') {
                    const parts = vehiclePartSlots.filter(slot => vehicle[slot] && vehiclePartCondition(vehicle, slot) !== 'broken');
                    if (parts.length) {
                        const hit = parts[Math.floor(draw(state, 'battle') * parts.length)];
                        const condition = damageVehiclePart(vehicle, hit);
                        damageNotice += `${vehiclePartLabels[hit]}${condition === 'broken' ? '大破' : '破损'}。`;
                        damage = 0;
                    }
                }
                mainGunBroken = gunReady && !mainGunReady(vehicle);
                engineStopped = engineReady && !tankDriveReady(vehicle);
                if (mainGunBroken && !independentParts) damageNotice += '主炮损坏了。';
                if (engineStopped) damageNotice += independentParts ? '车辆失去自走能力。' : '发动机停转了。';
            }
            const exposed = armored && vehicle ? vehicle : actor;
            // Guarding closes the armored vents against new splashes. Existing acid continues to tick.
            if (move?.effect === 'acid' && !exposed.corrosion && (!armored || !target.guarding)) {
                const protectedHands = !armored && actor.arms === portGloves.id;
                exposed.corrosion = protectedHands ? Math.max(1,CORROSION_TURNS-portGloves.shorterBy) : CORROSION_TURNS;
                freshCorrosion.add(defender.unitId + (armored ? ':vehicle' : ':person'));
                damageNotice += armored ? '车体附着酸液。' : `${defender.name}遭到酸蚀。`;
                if (protectedHands) damageNotice += `防潮手套使酸蚀缩短至 ${exposed.corrosion} 回合。`;
            }
            if (!armored && damage > 0 && actor.protector) {
                actor.protectorWear = (actor.protectorWear ?? 0) + 1;
                if (actor.protectorWear >= 3) {
                    const broken = actor.protector;
                    damageNotice += (chapterItems[broken]?.name ?? '护具') + '损坏报废。';
                    actor.protector = null;
                    delete actor.protectorWear;
                    const bag = ecs.get(inv, 'inventory');
                    const member = defender.entity === hero ? undefined : ecs.get(defender.entity, 'partyMember');
                    const mounts = member ? member.mounts : bag.equippedIds;
                    const instanceId = mounts?.protector ?? 'scrap.' + battle.id + '.' + battle.round + '.' + defender.unitId;
                    if (mounts) delete mounts.protector;
                    if (member) ecs.set(defender.entity, 'partyMember', member);
                    if (broken !== protectorScrap && chapterItems[broken]?.slot === 'protector') {
                        if (inventoryHasSpace(bag.items, defender.unitId, protectorScrap)) {
                            bag.items.push(markInventoryOwner({instanceId, templateId:protectorScrap}, defender.unitId));
                            damageNotice += '回收护甲残骸。';
                        } else damageNotice += '装备已满，未带走残骸。';
                    }
                    ecs.set(inv, 'inventory', bag);
                }
            }
            actor.hp = Math.max(0, actor.hp - damage);
            if (move?.effect === 'fire' && !armored && !target.guarding && damage>0 && actor.hp>0) {
                target.burn={damage:actor.armor==='item.coal.cloak'?3:6,turns:2};
                freshBurns.add(defender.entity);
                ecs.set(defender.entity,'battleUnit',target);
                damageNotice += defender.name+'着火了！可用灭火器。';
            }
            if (move?.ignitesVehicle && armored && vehicle && vehicle.sp>0 && totalDamage>0
                && !target.guarding && !target.vehicleBurn) {
                target.vehicleBurn = {damage:8,turns:2};
                freshVehicleBurns.add(defender.entity);
                ecs.set(defender.entity,'battleUnit',target);
                damageNotice += vehicleName(vehicle)+'的车体着火了！灭火栓可扑灭，也会在两回合后熄灭。';
            }
            if (move?.effect === 'paralyze' && actor.hp > 0 && !target.paralysisTurns && !target.guarding && (!armored || damage > 0)) {
                target.paralysisTurns = PARALYSIS_TURNS;
                target.guarding = false;
                ecs.set(targetEntity, 'battleUnit', target);
                freshParalysis.add(defender.unitId);
                damageNotice += `${defender.name}遭到麻痹。`;
            }
            ecs.set(defender.entity, 'actor', actor);
            if (vehicle && defender.tank !== undefined) ecs.set(defender.tank, 'vehicle', vehicle);
            ecs.flush(); syncMember(ecs, defender); ecs.flush();
            markDown(ecs, defender);
        } else {
            target.hp = Math.max(0, target.hp - damage);
            if (armorBreak) {
                target.guarding = false;
                damageNotice += '格斗家击开了护甲。';
            }
            if (piercedCutter) {
                if (target.guarding) {
                    target.guarding = false;
                    damageNotice += '拦车护板被贯穿。';
                }
                if (target.hp > 0 && target.telegraphed) {
                    delete target.telegraphed;
                    damageNotice += '拦车臂失去动力，夹击中断。';
                }
            }
            if (mechanicalStrike) damageNotice += '机械师击中了机械关节。';
            damageNotice += openKeeperCore(target);
            if (target.hp === 0) enemiesAlive--;
            else if (shell?.effect === 'disrupt') {
                target.disrupted = true;
                if (target.keeperCharging) {
                    delete target.keeperCharging;
                    damageNotice += '蓄力中断。';
                }
                damageNotice += '目标失去下一次行动。';
            } else if (specializedHit && shell?.effect === 'sedate') {
                target.sleepActions = Math.max(target.sleepActions ?? 0,shell.effectValue!);
                target.guarding = false;
                damageNotice += '目标陷入沉睡。';
            } else if (piercing) {
                damageNotice += (item?.name ?? shell!.name) + '穿透了部分防护。';
            } else if (shell?.effectiveAgainst && !specializedHit) {
                damageNotice += '该目标不受特种弹的附加效果影响。';
            }
            if (target.hp > 0 && item?.burn) {
                target.burn = { damage: Math.max(target.burn?.damage ?? 0,item.burn.damage), turns:item.burn.turns };
                freshBurns.add(targetEntity);
                damageNotice += '目标受到灼伤。';
            }
            if (target.hp > 0 && flare && !litTargets.has(targetEntity)) {
                litTargets.add(targetEntity);
                damageNotice += `目标已标亮，本回合后手队友对它的命中率提高 ${flareGun.accuracy} 个百分点。`;
            }
            ecs.set(targetEntity, 'battleUnit', target);
            ecs.flush();
        }
        note(battle, description(false, totalDamage));
        resolved(false, totalDamage);
        if (ecs.get(targetEntity, 'battleUnit').hp <= 0) note(battle, `${target.name}倒下了。`);
    };
    for (const { entity } of order) {
        const unit = ecs.get(entity, 'battleUnit');
        if (unit.hp <= 0 || revived.has(entity)) continue;
        const member = byEntity.get(entity);
        const turn = member ? actions[member.unitId] : undefined;
        if (!member || !turn) {
            const prepared = !!unit.telegraphed;
            const markedDriver = unit.anchorTargetId ? byUnitId.get(unit.anchorTargetId) : undefined;
            delete unit.telegraphed;
            delete unit.anchorTargetId;
            if (unit.disrupted || unit.sleepActions) {
                const sleeping = !!unit.sleepActions;
                delete unit.disrupted;
                if ((unit.sleepActions ?? 0) > 1) unit.sleepActions = unit.sleepActions! - 1;
                else delete unit.sleepActions;
                unit.guarding = false;
                ecs.set(entity, 'battleUnit', unit); ecs.flush();
                const text = `${unit.name}${sleeping ? '仍在沉睡' : '受到干扰'}，无法行动。`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: unit.unitId, targetId: unit.unitId, text });
                continue;
            }
            const dispatcher = unit.definitionId === 'dispatcher';
            const canMarkDriver = unit.definitionId === 'anchor' && !state.flags.SALT_CHAIN
                || dispatcher && battle.round === 1 && !state.flags.HUB_RELAY;
            const chainDriver = canMarkDriver ? active.find(driving) : undefined;
            let move = enemyMove(unit.definitionId, battle.round, {
                valveOpen: state.flags.LOCK_VALVE,
                chainAvailable: dispatcher ? !!markedDriver : !state.flags.SALT_CHAIN && !!(chainDriver || markedDriver),
                prepared: unit.definitionId === 'anchor' ? !!markedDriver : prepared,
                bridgeDrained: state.flags.BRIDGE_DRAINED,
                stationFound: state.flags.WIND_STATION,
                fallsLured: state.flags.FALLS_LURE,
                towerSilent: state.flags.TOWER_SILENT,
                coalVented: state.flags.COAL_VALVE,
                coalShaded: state.flags.COAL_SHADE,
                gravelPowerCut: state.flags.GRAVEL_POWER,
                hubRelayCut: state.flags.HUB_RELAY,
            });
            if (unit.definitionId === 'train' && move.effect === 'melee') {
                const switchers = Object.values(enemiesByUnitId).filter(entity => {
                    const other = battleEnemy(ecs,battle,entity);
                    return other?.definitionId === 'train_switcher' && other.hp > 0;
                }).length;
                if (switchers) {
                    move.powerBonus = (move.powerBonus ?? 0) + switchers * 18;
                    move.warning = '调车机拉紧牵引链，增强了撞击。';
                }
            }
            if (chainDriver && move.effect === 'aim') {
                unit.anchorTargetId = chainDriver.unitId;
                move.warning = dispatcher ? `下回合锁住${chainDriver.name}的车道。该车防御可挡住锁扣，其余队员仍可攻击。`
                    : `下回合拖住${chainDriver.name}的战车，防御可挡住锚链。`;
            }
            if (unit.definitionId === 'keeper') {
                const coreOpen = !!unit.keeperCoreOpen;
                if (unit.keeperCharging) {
                    delete unit.keeperCharging;
                    move = { name: keeperShotName(coreOpen), effect: 'shell',
                        powerBonus: (coreOpen ? 10 : 6) - (state.flags.R03_SENTRY_DISABLED ? 4 : 0) };
                } else if (!coreOpen && battle.round % 3 === 0) {
                    move = { name: '重新落下检修护板', effect: 'guard' };
                } else {
                    unit.keeperCharging = true;
                    move = { name: coreOpen ? '核心炮管泛红' : '抬起护板，稳定炮架', effect: 'aim',
                        warning: '下一次行动将发射重炮，及时防御或用扰频弹中断蓄力。' };
                }
            }
            // A skipped wind-up must not advertise an attack. The keeper uses its own
            // charge state, which can be interrupted or survive a turn of sleep.
            if (unit.definitionId !== 'keeper' && (move.effect === 'aim' || move.effect === 'guard' && move.warning)) unit.telegraphed = true;
            unit.guarding = move.effect === 'guard';
            ecs.set(entity, 'battleUnit', unit); ecs.flush();
            if (move.effect === 'guard' || move.effect === 'aim') {
                const text = `${unit.name}${move.name}。${move.warning || ''}`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: move.effect, actorId: unit.unitId, targetId: unit.unitId, actionName: move.name, text });
            } else if (move.effect === 'snare') {
                const target = markedDriver && driving(markedDriver) ? markedDriver : undefined;
                const braced = target && ecs.get(target.entity, 'battleUnit').guarding;
                if (target && !braced) snaredDrivers.add(target.unitId);
                const obstacle = dispatcher ? '车道锁扣' : '锚链';
                const text = !target ? `${obstacle}落空了。`
                    : braced ? `${target.name}架稳战车，挡住了${obstacle}。`
                    : `${unit.name}${dispatcher ? '锁住' : '拖住'}${target.name}的战车，本回合无法使用车载武器。`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: 'snare', actorId: unit.unitId,
                    snareResult: !target ? 'missed' : braced ? 'blocked' : 'latched',
                    ...(target ? { targetId: target.unitId, targetName: target.name } : {}), actionName: move.name, text });
            } else if (move.effect === 'summon') {
                const count = dispatcher ? dispatcherCarCount(state.flags.HUB_RELAY) : state.flags.WIND_STATION ? 1 : 2;
                const summoned = dispatcher ? 'dispatcher_car' : 'broodling';
                for (let index = 0; index < count; index++) addEnemy(ecs, state, battle.id, enemiesByUnitId, summoned);
                enemiesAlive += count;
                ecs.set(hero, 'battleCrew', { ...ecs.get(hero, 'battleCrew'), enemiesByUnitId });
                ecs.flush();
                const text = dispatcher ? `${count} 辆无人空车沿侧线驶入，可用组攻清理。`
                    : `${count} 只沙钟幼虫从沙下钻出，挡在母虫前面。`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: 'summon', actorId: unit.unitId,
                    actionName: move.name, effect: summoned, value: count, text });
            } else {
                const defenders = members.filter(candidate => living(ecs, candidate));
                let defender = defenders.length <= 1 ? defenders[0] : defenders[Math.floor(draw(state, 'battle') * defenders.length)];
                if (defender && protector && protector !== defender && canAct(ecs, protector)) {
                    const text = `${protector.name}为${defender.name}挡下这一击！`;
                    note(battle,text);
                    emit('BattleActionResolved', { battleId: battle.id, kind: 'guard', actorId: protector.unitId, text });
                    practice(protector,'combat');
                    defender = protector;
                    protector = undefined;
                }
                if (defender) attack(unit, defender.entity, unit.attack + (move.powerBonus || 0), 'enemy', {move});
            }
        }
        else if (unit.paralysisTurns) {
            const text = `${member.name}处于麻痹，无法行动。`;
            note(battle, text);
            emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: unit.unitId, targetId: unit.unitId, text });
        } else if (turn.type === 'Attack') {
            if (turn.weapon !== 'personal' && snaredDrivers.has(member.unitId)) {
                const lockedLane = battle.sourceObjectId === HUB_DISPATCHER;
                const text = `${member.name}的战车${lockedLane ? '被锁在车道上' : '被锚链拖住了'}，弹药已保留。`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: member.unitId,
                    actionName: lockedLane ? '车道封锁' : '锚链拖缠', text });
                continue;
            }
            const actor = ecs.get(entity, 'actor');
            const shell = turn.shellId ? specialShell(turn.shellId) : undefined;
            const vehicle = armorOf(ecs, member);
            const scope = shell?.target ?? (turn.weapon === 'personal' ? personalWeaponTarget(actor.weapon)
                : vehicle ? vehicleWeaponTarget(vehicle,turn.weapon) : 'single');
            const targets = attackTargets(ecs,battle,enemiesByUnitId,turn.targetId,scope);
            if (targets.length) {
                if (turn.weapon !== 'personal') {
                    if (!vehicle || member.tank === undefined) continue;
                    const shot = planVehicleShot(vehicle,turn.weapon,shell);
                    if (shot.error) {
                        const text = shot.reason === '大破' ? `${shot.label}在开火前损坏，本回合无法发射。` : shot.error;
                        note(battle, text);
                        emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: member.unitId, text });
                        continue;
                    }
                    mainFired ||= turn.weapon === 'main';
                    const ammo = shot.ammo;
                    if (shell) {
                        const loaded = { ...vehicle.loadedShells };
                        if (loaded[shell.id] === 1) delete loaded[shell.id];
                        else loaded[shell.id]--;
                        vehicle.loadedShells = loaded;
                    } else if (ammo === 'main') vehicle.ammo--;
                    else if (ammo === 'special') vehicle.specialAmmo = (vehicle.specialAmmo || 0) - 1;
                    if (ammo !== 'none') { ecs.set(member.tank, 'vehicle', vehicle); ecs.flush(); }
                }
                const profession = member.role;
                const base = turn.weapon === 'personal' ? personalAttack(actor,profession)
                    : mountedAttack(vehicle!,turn.weapon,actor,profession);
                let power = shell ? Math.floor(base * shell.powerPercent / 100) : base;
                const attackBonus = Math.max(unit.rally ?? 0,unit.stimulant ?? 0);
                if (attackBonus) power = Math.floor(power * (100+attackBonus)/100);
                if (unit.rally) {
                    delete unit.rally;
                    ecs.set(entity,'battleUnit',unit);
                    ecs.flush();
                }
                const flare = turn.weapon === 'personal' && actor.weapon === flareGun.id;
                targets.forEach((target,index)=>attack(unit,target,power,turn.weapon,{shell,flare,splash:index>0}));
            }
        } else if (turn.type === 'UseOffensiveItem') {
            const plan = battleOffensivePlan(ecs,crew,member,turn.itemId);
            if (typeof plan === 'string') {
                const text = member.name+'未能使用'+(offensiveItem(turn.itemId)?.name ?? '道具')+'。'+plan;
                note(battle,text);
                emit('BattleActionResolved',{battleId:battle.id,kind:'disabled',actorId:member.unitId,actionName:'道具已保留',text});
                continue;
            }
            const {item,inventory,index,power} = plan;
            const targets = attackTargets(ecs,battle,enemiesByUnitId,turn.targetId,item.scope,false);
            if (!targets.length) {
                const text = `${member.name}选定的敌人已经倒下，${item.name}已保留。`;
                note(battle,text);
                emit('BattleActionResolved',{battleId:battle.id,kind:'disabled',actorId:member.unitId,actionName:'道具已保留',text});
                continue;
            }
            if (!item.reusable) {
                inventory.items.splice(index,1);
                ecs.set(inv,'inventory',inventory);
                ecs.flush();
            }
            targets.forEach((target,index)=>attack(unit,target,power,'item',{item,splash:index>0}));
        } else if (turn.type === 'ChangeTravelMode') {
            ecs.set(entity, 'driver', { ...ecs.get(entity, 'driver'), mode: turn.mode });
            if (turn.mode === 'drive' && member.tank !== undefined) {
                const parked = { ...ecs.get(member.tank, 'position'), facing:ecs.get(entity, 'position').facing };
                ecs.set(entity, 'position', parked);
                ecs.set(member.tank, 'position', parked);
            }
            ecs.flush(); syncMember(ecs, member); ecs.flush();
            const vehicle = armorOf(ecs, member);
            note(battle, turn.mode === 'drive' && vehicle ? `${member.name}登上${vehicleName(vehicle)}，可以使用战车武器和人物道具。` : `${member.name}下车，可以使用个人武器和人物道具。`);
            emit('BattleActionResolved', { battleId: battle.id, kind: turn.mode === 'drive' ? 'board' : 'disembark',
                actorId: member.unitId, mode: turn.mode, hp: ecs.get(entity, 'actor').hp, sp: vehicle?.sp ?? 0,
                text: battle.log[battle.log.length - 1] });
        } else if (turn.type === 'Skill' && turn.skill === 'repair') {
            const driverId = turn.targetId === undefined ? undefined : driverAfterSwap(turn.targetId,swap);
            const plan = battleRepairPlan({ battle, ecs: ecs.snapshot() }, member.unitId, driverId);
            if (!plan) {
                const text = member.name + '未能抢修，未消耗回收废料。';
                note(battle,text);
                emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: unit.unitId, text });
                continue;
            }
            const target = members.find(candidate => candidate.unitId === plan.targetId)!;
            const vehicle = armorOf(ecs,target)!;
            const inventory = ecs.get(inv,'inventory');
            inventory.items.splice(inventory.items.findIndex(item => item.instanceId === plan.instanceId),1);
            vehicle.sp += plan.amount;
            practice(member,'repair');
            ecs.set(inv,'inventory',inventory);
            ecs.set(target.tank!,'vehicle',vehicle);
            ecs.flush(); syncMember(ecs,target); ecs.flush();
            const text = member.name+'紧急抢修'+vehicleName(vehicle)+'，消耗回收废料，恢复 '+plan.amount+' SP。';
            note(battle,text);
            emit('BattleActionResolved', { battleId: battle.id, kind: 'repair', actorId: member.unitId, targetId: target.unitId,
                hp:ecs.get(target.entity,'actor').hp, sp:vehicle.sp, value:plan.amount, text });
        } else if (turn.type === 'Item') {
            const plan = battleSupplyPlan(ecs,crew,member,turn,swap);
            if (typeof plan === 'string') {
                const text = member.name+'未能使用'+chapterSupply(turn.itemId)!.name+'，道具已保留。';
                note(battle,text);
                emit('BattleActionResolved',{battleId:battle.id,kind:'disabled',actorId:member.unitId,actionName:'道具已保留',text});
                continue;
            }
            const {supply, target, actor, vehicle, unit: targetUnit, inventory, index, amount} = plan;
            if (!supply.reusable) {
                inventory.items.splice(index, 1);
                ecs.set(inv, 'inventory', inventory);
            }
            applySupply(supply, amount, actor, vehicle);
            ecs.set(target.entity, 'actor', actor);
            if (vehicle && target.tank !== undefined) ecs.set(target.tank, 'vehicle', vehicle);
            if (supply.effect === 'revivePerson') {
                revived.add(target.entity);
                if (protector === target) protector = undefined;
                targetUnit.guarding = false;
                if (ecs.has(target.entity, 'partyMember')) {
                    const info = ecs.get(target.entity, 'partyMember');
                    delete info.recovery;
                    ecs.set(target.entity, 'partyMember', info);
                }
            }
            if (supply.effect === 'revivePerson' || supply.effect === 'cureParalysis' || supply.effect === 'extinguish') {
                if (supply.effect!=='extinguish') delete targetUnit.paralysisTurns;
                if (supply.effect!=='cureParalysis') delete targetUnit.burn;
            }
            if (supply.effect === 'extinguishVehicle') delete targetUnit.vehicleBurn;
            const support = supply.effect === 'rally' || supply.effect === 'stimulant' || supply.effect === 'smoke';
            if (support) {
                targetUnit[supply.effect] = amount;
                if (supply.effect === 'stimulant' && (targetUnit.rally ?? 0) <= amount) delete targetUnit.rally;
            }
            ecs.set(target.entity, 'battleUnit', targetUnit);
            const kind = support ? 'support' : supply.effect === 'restoreHp' || supply.effect === 'revivePerson' ? 'heal' : supply.effect === 'restoreSp' ? 'repair'
                : supply.effect === 'restoreMainAmmo' ? 'shells' : 'cleanse';
            ecs.flush(); syncMember(ecs, target); ecs.flush();
            const recipient = supplyTargetsVehicle(supply) && vehicle ? vehicleName(vehicle) : target.name;
            const subject = target === member ? member.entity === hero ? '' : member.name : member.name+'为'+recipient;
            const text = subject+'使用'+supply.name+'，'+supplyEffectText(supply,amount)+'。';
            note(battle,text);
            emit('BattleActionResolved', { battleId:battle.id, kind, actorId:member.unitId, targetId:target.unitId,
                hp:actor.hp, sp:vehicle?.sp ?? 0, value:amount, effect:supply.effect, actionName:supply.name,
                ...(target !== member ? { targetName:recipient } : {}), text });
        } else if (turn.type === 'Defend') note(battle, (member.entity === hero ? '' : member.name) + '本回合防御，受到的伤害减半。');
        if (!members.some(candidate => canAct(ecs, candidate))) {
            if (members.some(candidate => living(ecs, candidate))) note(battle,'队伍已无可行动成员。');
            settle(ecs, state, crew, 'defeat', emit); break;
        }
        if (enemiesAlive === 0) {
            settle(ecs, state, crew, 'victory', emit); break;
        }
    }
    if (battle.phase === 'command') {
        for (const entity of Object.values(enemiesByUnitId)) {
            const unit = battleEnemy(ecs,battle,entity);
            if (!unit?.hp || !unit.burn || freshBurns.has(entity)) continue;
            const damage = Math.min(unit.hp,unit.burn.damage);
            unit.hp -= damage;
            if (--unit.burn.turns === 0 || unit.hp === 0) delete unit.burn;
            const text = `${unit.name}受到灼伤，损失 ${damage} HP。` + openKeeperCore(unit);
            ecs.set(entity,'battleUnit',unit);
            note(battle,text);
            emit('BattleActionResolved',{battleId:battle.id,kind:'burn',actorId:unit.unitId,targetId:unit.unitId,
                targetName:unit.name,actionName:'灼伤',damage,targetHp:unit.hp,defeated:unit.hp===0,text});
            if (unit.hp === 0) { enemiesAlive--; note(battle,`${unit.name}倒下了。`); }
        }
        ecs.flush();
        if (!enemiesAlive) settle(ecs,state,crew,'victory',emit);
    }
    if (battle.phase === 'command') {
        for (const member of members) {
            tickVehicleBurn(ecs, battle, member, freshVehicleBurns, emit);
            if (!living(ecs, member)) continue;
            tickCorrosion(ecs, battle, member, freshCorrosion, emit);
            tickPartyBurn(ecs, battle, member, freshBurns, emit);
            if (!living(ecs, member)) continue;
            const unit = ecs.get(member.entity, 'battleUnit');
            if (!unit.paralysisTurns || freshParalysis.has(member.unitId)) continue;
            if (unit.paralysisTurns > 1) unit.paralysisTurns--;
            else {
                delete unit.paralysisTurns;
                note(battle,`${member.name}恢复行动能力。`);
            }
            ecs.set(member.entity, 'battleUnit', unit);
        }
        ecs.flush();
        const next = members.find(candidate => canAct(ecs, candidate));
        if (!next) settle(ecs, state, crew, 'defeat', emit);
        else if (battle.partyIds) battle.activeMemberId = next.unitId;
    }
    emit('BattleTurn', { battleId: battle.id, round: battle.round, action: action.type, mainFired, text: battle.log.slice(-5).join('\n') });
}

export function finishBattle(ecs: World<Components>, state: GameState): void {
    const battle = state.battle!;
    const { hero, members, enemiesByUnitId } = battleCrew(ecs, battle);
    for (const entity of Object.values(enemiesByUnitId)) {
        if (battleEnemy(ecs, battle, entity)) ecs.remove(entity);
    }
    for (const member of members) ecs.removeComponent(member.entity, 'battleUnit');
    ecs.removeComponent(hero, 'battleCrew');
    ecs.flush(); state.battle = null; state.map.encounterDistance = 0;
}
