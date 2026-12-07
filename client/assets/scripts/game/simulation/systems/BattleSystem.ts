import { enemies, encounterTables, enemyMove, earlySmallEnemies, H07_EVENT, RIVETJAW_BOUNTY, RIVETJAW_OBJECT, RIVETJAW_PAYOUT } from '../../content/definitions/BattleDefinition';
import { chapterItems, chapterSupply, personalWeaponTarget, specialShell, supplyEffectText } from '../../content/definitions/ChapterItems';
import type { SpecialShellRow } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { prepareBattleEquipment } from '../ChapterServices';
import { advanceExperience } from '../ActorProgression';
import { canUseInventoryItem, inventoryHasSpace, markInventoryOwner } from '../InventoryOwnership';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { Components, DomainEvent, InteractionPresentation, Snapshot } from '../contracts/Contracts';
import { CORROSION_TURNS, PARALYSIS_TURNS } from '../contracts/BattleContracts';
import type { BattleAction, BattleEquipmentAction, BattleState, BattleTurnAction, BattleUnit } from '../contracts/BattleContracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, World } from '../ecs/World';
import { updateFieldEntity } from '../FieldEntityState';
import { Random } from '../random/Random';
import { bountyLine, chapterSpeech, rivetjawStatus } from '../ChapterDialogue';
import { applyChassisDamage, applySupply, damageVehiclePart, driverDefense, mainGunReady, personalAttack, personalDefense, planSupply,
    initiative, recovered20mm, recovered20mmInstance, tankDriveReady, vehicleAttack, vehicleName, vehiclePartCondition, vehiclePartLabels,
    vehiclePartReady, vehiclePartSlots, vehicleWeaponAmmo } from './VehicleSystem';

export type GameState = Omit<Snapshot, 'ecs'>;
export type Emit = (type: DomainEvent['type'], data: DomainEvent['data'], presentation?: InteractionPresentation) => void;
interface Crew {
    hero: Entity;
    inventory: Entity;
    enemiesByUnitId: Components['battleCrew']['enemiesByUnitId'];
    members: Combatant[];
}
interface Combatant { entity: Entity; unitId: string; name: string; tank?: Entity; }

function combatant(ecs: World<Components>, entity: Entity, tank?: Entity, heroName?: string): Combatant {
    const unitId = ecs.get(entity, 'identity').persistentId;
    const name = ecs.has(entity, 'partyMember') ? ecs.get(entity, 'partyMember')!.name : heroName ?? '主角';
    const vehicleId = ecs.get(entity, 'driver').vehicleId;
    const vehicle = tank ?? (vehicleId ? ecs.query('identity', 'vehicle').find(id => ecs.get(id, 'identity').persistentId === vehicleId) : undefined);
    return { entity, unitId, name, tank: vehicle };
}

function armorOf(ecs: World<Components>, member: Combatant): Components['vehicle'] | undefined {
    return member.tank === undefined ? undefined : ecs.get(member.tank, 'vehicle');
}
const living = (ecs: World<Components>, member: Combatant): boolean => ecs.get(member.entity, 'actor').hp > 0;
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

const weaponSlots = { main: 'mainGun', secondary: 'secondaryGun', special: 'special' } as const;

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
    group.forEach(({ definitionId: key, hp }, index) => {
        const definition = enemies[key];
        const unitId = `${id}.enemy.${index}`;
        enemiesByUnitId[unitId] = ecs.create({ identity: { persistentId: unitId, kind: 'enemy', templateId: key },
            battleEnemy: true,
            battleUnit: { battleId: id, unitId, side: 'enemy', definitionId: key,
                name: definition.name, hp, maxHp: definition.hp,
                attack: definition.attack, defense: definition.defense, speed: definition.speed, guarding: false } });
    });
    const checkpoint = sourceObjectId === H07_EVENT ? { actor, vehicle, inventory: ecs.get(inventoryEntity, 'inventory') } : undefined;
    ecs.set(heroEntity, 'battleCrew', { vehicleEntity: tankEntity, inventoryEntity, enemiesByUnitId, checkpoint });
    ecs.flush(); state.map.encounterDistance = 0;
    if (fieldEntityId) updateFieldEntity(state, state.map.mapId, fieldEntityId, previous =>
        ({ ...previous, encounters: (previous.encounters ?? 0) + 1 }));
    note(state.battle, '遭遇 ' + group.map(({ definitionId }) => enemies[definitionId].name).join('、'));
    emit('BattleStarted', { battleId: id, source, text: state.battle.log[0] });
}

export function validateAction(ecs: World<Components>, state: GameState, action: BattleAction): string | undefined {
    if (!action || !['Attack', 'ChangeTravelMode', 'Defend', 'Item', 'Flee', 'Equip'].includes(action.type)) return 'Unknown battle action';
    const battle = state.battle;
    if (!battle || battle.phase !== 'command') return 'Battle is not awaiting a command';
    const { members, inventory, enemiesByUnitId } = battleCrew(ecs, battle);
    const current = members.find(member => member.unitId === (battle.activeMemberId ?? HERO) && canAct(ecs, member));
    if (!current || (action.actorId !== undefined && action.actorId !== current.unitId)) return '当前不是这名队员的指令。';
    const vehicle = armorOf(ecs, current);
    const driving = !!vehicle && ecs.get(current.entity, 'driver').mode === 'drive';
    if (action.type === 'ChangeTravelMode') {
        if (!['walk', 'drive'].includes(action.mode)) return 'Invalid travel mode';
        if ((action.mode === 'drive') === driving) return 'Already in this travel mode';
        if (action.mode === 'drive') {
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
            const slot = weaponSlots[action.weapon];
            if (!vehicle[slot]) return 'Weapon is not equipped';
            if (!vehiclePartReady(vehicle, slot)) return `${vehiclePartLabels[slot]}已损坏，请更换可用武器。`;
            if (shell) return (vehicle.loadedShells?.[shell.id] ?? 0) > 0 ? undefined : '这种特种弹已用完。';
            const ammo = vehicleWeaponAmmo(vehicle, action.weapon);
            if (ammo === 'main' && vehicle.ammo <= 0) return 'Main cannon is out of ammunition';
            if (ammo === 'special' && (vehicle.specialAmmo || 0) <= 0) return 'S-E is out of ammunition';
        }
    }
    if (action.type === 'Item') {
        const supply = chapterSupply(action.itemId);
        if (!supply?.battle) return 'Unknown battle item';
        const vehicleId = driving ? ecs.get(current.entity, 'driver').vehicleId : undefined;
        if (!ecs.get(inventory, 'inventory').items.some(i =>
            i.templateId === supply.id && canUseInventoryItem(i, current.unitId, vehicleId))) return 'No such item in inventory';
        const actor = ecs.get(current.entity, 'actor');
        const plan = planSupply(supply, 'battle', actor, vehicle, { driving, atVehicle: driving });
        if (plan.error === 'vehicle') return 'Repair requires boarding';
        if (plan.error === 'clean') return '当前没有酸蚀。';
        if (plan.error === 'full') return 'Already at maximum';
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
        actor: ecs.get(member.entity, 'actor'), hero: ecs.get(member.entity, 'position'), driver,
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
        definitionId: member.unitId === HERO ? 'hero' : ecs.get(member.entity, 'partyMember')!.role,
        name: member.name, hp: 0, maxHp: 0, attack: 0, defense: 0, speed: 0, guarding: false } : ecs.get(member.entity, 'battleUnit');
    const driving = !!vehicle && ecs.get(member.entity, 'driver').mode === 'drive';
    unit.name = driving && vehicle ? `${vehicleName(vehicle)}与${member.name}` : member.name;
    unit.hp = actor.hp > 0 ? actor.hp + (driving ? vehicle!.sp : 0) : 0;
    unit.maxHp = actor.maxHp + (driving ? vehicle!.maxSp : 0);
    unit.attack = personalAttack(actor);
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
    const text = bountyLine(status === 'wanted' ? 'guild.report.wanted' : `guild.${status}`);
    if (status === 'pending') {
        const inv = requireEntity(ecs, INVENTORY, 'inventory'), inventory = ecs.get(inv, 'inventory');
        inventory.money += RIVETJAW_PAYOUT;
        ecs.set(inv, 'inventory', inventory); ecs.flush();
        state.rewards[RIVETJAW_BOUNTY] = 'claimed';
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
    if (outcome === 'victory') {
        for (const entity of Object.values(enemiesByUnitId)) {
            const unit = battleEnemy(ecs, battle, entity);
            if (!unit) continue;
            battle.gold += enemies[unit.definitionId].gold;
            battle.experience += enemies[unit.definitionId].experience;
        }
        const rental = ecs.query('vehicle').some(entity => ecs.get(entity, 'vehicle').rental === true);
        if (rental) battle.gold = Math.floor(battle.gold * 0.75);
        inventory.money += battle.gold;
        const levels: string[] = [];
        for (const member of crew.members.filter(candidate => living(ecs, candidate))) {
            const actor = ecs.get(member.entity, 'actor');
            const growth = advanceExperience(actor,battle.experience);
            ecs.set(member.entity, 'actor', actor);
            if (growth) levels.push(`${member.name}升至${actor.level}级。`);
        }
        const drops: string[] = [];
        if (battle.sourceObjectId === H07_EVENT) {
            state.flags.R01_H07_BATTLE = true;
            if (!state.flags.R01_20MM_REWARD) {
                state.flags.R01_20MM_REWARD = true;
                inventory.items.push(markInventoryOwner({ instanceId: recovered20mmInstance, templateId: recovered20mm }, ecs.get(hero, 'driver').vehicleId));
                battle.loot.push(recovered20mm); drops.push(chapterItems[recovered20mm].name);
            }
        } else {
            const roll = draw(state, 'loot');
            const templateId = chapterProgress.battleLoot.find(drop => roll < drop.until)?.templateId;
            if (templateId) {
                const item = { instanceId: `${battle.id}.loot.0`, templateId };
                const owner = chapterItems[templateId].kind.startsWith('vehicle') ? ecs.get(hero, 'driver').vehicleId : HERO;
                if (inventoryHasSpace(inventory.items,owner,templateId)) {
                    inventory.items.push(markInventoryOwner(item,owner));
                    battle.loot.push(templateId); drops.push(chapterItems[templateId].name);
                } else note(battle,'对应库存已满，未带走'+chapterItems[templateId].name+'。');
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
        note(battle, `获得 ${battle.gold}G、${battle.experience}经验。${rental ? '已扣租车分成。' : ''}${drops.length ? '回收' + drops.join('、') + '。' : ''}${levels.join('')}${bounty}`);
    } else if (outcome === 'defeat') {
        const loss = Math.floor(inventory.money * 0.1); inventory.money -= loss;
        note(battle, `战败，损失 ${loss}G；返回安全点并恢复基础状态。`);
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

export function resolveTurn(ecs: World<Components>, state: GameState, action: BattleTurnAction, emit: Emit): void {
    const battle = state.battle!;
    const crew = battleCrew(ecs, battle);
    const { hero, members, inventory: inv, enemiesByUnitId } = crew;
    const active = members.filter(member => living(ecs, member));
    const eligible = active.filter(member => canAct(ecs, member));
    const actions = { ...battle.queuedActions, [battle.activeMemberId ?? HERO]: action };
    const waiting = eligible.find(member => !actions[member.unitId]);
    if (waiting) {
        battle.queuedActions = actions;
        battle.activeMemberId = waiting.unitId;
        return;
    }
    delete battle.queuedActions;
    const freshCorrosion = new Set<string>();
    const freshParalysis = new Set<string>();
    let mainFired = false;
    battle.round++;
    note(battle, `第 ${battle.round} 回合`);
    const fleeing = eligible.find(member => actions[member.unitId].type === 'Flee');
    if (fleeing) {
        if (battle.source === 'random' && draw(state, 'battle') < 0.65) {
            emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: fleeing.unitId, success: true, text: '成功脱离战斗。' });
            settle(ecs, state, crew, 'fled', emit); return;
        }
        note(battle, battle.source === 'visible' ? '特殊敌人无法逃跑。' : '逃跑失败！');
        emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: fleeing.unitId, success: false, text: battle.log[battle.log.length - 1] });
    }
    const order = Object.values(enemiesByUnitId).flatMap(entity => {
        const unit = battleEnemy(ecs, battle, entity);
        return unit && unit.hp > 0 ? [{ entity, speed: unit.speed }] : [];
    });
    let enemiesAlive = order.length;
    const byEntity = new Map(active.map(member => [member.entity, member]));
    const byUnitId = new Map(active.map(member => [member.unitId, member]));
    for (const member of active) {
        const party = ecs.get(member.entity, 'battleUnit');
        party.guarding = actions[member.unitId]?.type === 'Defend';
        ecs.set(member.entity, 'battleUnit', party);
        if (party.guarding) emit('BattleActionResolved', { battleId: battle.id, kind: 'guard', actorId: member.unitId,
            text: (member.entity === hero ? '' : member.name) + '采取防御姿态，本回合受到的伤害减半。' });
        if (actions[member.unitId]) order.push({ entity: member.entity, speed: party.speed });
    }
    ecs.flush();
    order.sort((a, b) => b.speed - a.speed || a.entity - b.entity);
    const attack = (attacker: BattleUnit, targetEntity: Entity, power: number, weapon: string,
        move?: ReturnType<typeof enemyMove>, shell?: Readonly<SpecialShellRow>, splash = false): void => {
        const target = ecs.get(targetEntity, 'battleUnit');
        const defender = byEntity.get(targetEntity);
        const partyActor = defender ?? byUnitId.get(attacker.unitId);
        const beforeHp = partyActor ? ecs.get(partyActor.entity, 'actor').hp : 0;
        const beforeSp = partyActor ? armorOf(ecs, partyActor)?.sp ?? 0 : 0;
        const armored = !!defender && defender.tank !== undefined && ecs.get(targetEntity, 'driver').mode === 'drive';
        let damageNotice = '';
        let mainGunBroken = false, engineStopped = false;
        const description = (miss: boolean, damage: number): string => {
            const label = move?.name ?? shell?.name;
            const method = label ? `（${label}）` : '';
            const result = miss ? '未命中。' : armored && damage === 0 ? '未能击穿装甲。' : `造成 ${damage} 伤害。`;
            return `${attacker.name}攻击${target.name}${method}，${result}${move?.warning || ''}${damageNotice}`;
        };
        const resolved = (miss: boolean, damage: number): void => {
            const vehicleImpact = damage === 0 ? 'deflected' : damage <= beforeSp ? 'armor' : 'hull';
            const hp = partyActor ? ecs.get(partyActor.entity, 'actor').hp : 0;
            const sp = partyActor ? armorOf(ecs, partyActor)?.sp ?? 0 : 0;
            const targetHp = ecs.get(targetEntity, 'battleUnit').hp;
            emit('BattleActionResolved', { battleId: battle.id, kind: splash ? 'splash' : 'attack', actorId: attacker.unitId,
                targetId: target.unitId, actorName: attacker.name, targetName: target.name, weapon, effect: move?.effect || weapon, miss, damage,
                ...(shell ? { shellId: shell.id } : {}),
                ...(armored && !miss ? { vehicleImpact, mainGunBroken, engineStopped } : {}),
                hp, sp, hpDamage: beforeHp - hp, spDamage: beforeSp - sp, targetHp,
                defeated: targetHp <= 0, text: description(miss, damage) });
        };
        const overpoweringCannon = weapon === 'main' && !shell && earlySmallEnemies.includes(target.definitionId);
        if (draw(state, 'battle') < 0.08 && !overpoweringCannon) { note(battle, description(true, 0)); resolved(true, 0); return; }
        // A hit is not necessarily armor penetration. Weak local wildlife
        // cannot chip SP just because the attack connected.
        const minimum = armored ? 0 : 1;
        const body = defender ? undefined : enemies[target.definitionId].bodyKind ?? 'organic';
        const specializedHit = !!shell?.effectiveAgainst && body === shell.effectiveAgainst;
        const piercing = specializedHit && shell?.effect === 'pierce';
        const defense = piercing ? Math.floor(target.defense * (100-shell.effectValue!) / 100) : target.defense;
        let damage = Math.max(minimum, power - defense + Math.floor(draw(state, 'battle') * 5) - 2);
        if (target.guarding && !overpoweringCannon) damage = Math.max(minimum, Math.floor(damage / 2));
        const totalDamage = damage;
        if (defender) {
            const actor = ecs.get(defender.entity, 'actor'), vehicle = armorOf(ecs, defender);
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
                        damageNotice = `${vehiclePartLabels[hit]}${condition === 'broken' ? '大破' : '破损'}。`;
                        damage = 0;
                    }
                }
                mainGunBroken = gunReady && !mainGunReady(vehicle);
                engineStopped = engineReady && !tankDriveReady(vehicle);
                if (mainGunBroken && !independentParts) damageNotice = '主炮损坏了。';
                if (engineStopped) damageNotice += independentParts ? '车辆失去自走能力。' : '发动机停转了。';
            }
            const exposed = armored && vehicle ? vehicle : actor;
            // Guarding closes the armored vents against new splashes. Existing acid continues to tick.
            if (move?.effect === 'acid' && !exposed.corrosion && (!armored || !target.guarding)) {
                exposed.corrosion = CORROSION_TURNS;
                freshCorrosion.add(defender.unitId + (armored ? ':vehicle' : ':person'));
                damageNotice += armored ? '车体附着酸液。' : `${defender.name}遭到酸蚀。`;
            }
            if (!armored && damage > 0 && actor.protector) {
                actor.protectorWear = (actor.protectorWear ?? 0) + 1;
                if (actor.protectorWear >= 3) {
                    damageNotice += (chapterItems[actor.protector]?.name ?? '护具') + '损坏报废。';
                    actor.protector = null;
                    delete actor.protectorWear;
                    if (defender.entity === hero) {
                        const bag = ecs.get(inv, 'inventory');
                        if (bag.equippedIds?.protector) {
                            delete bag.equippedIds.protector;
                            ecs.set(inv, 'inventory', bag);
                        }
                    } else {
                        const member = ecs.get(defender.entity, 'partyMember');
                        if (member?.mounts?.protector) {
                            delete member.mounts.protector;
                            ecs.set(defender.entity, 'partyMember', member);
                        }
                    }
                }
            }
            actor.hp = Math.max(0, actor.hp - damage);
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
            if (target.hp === 0) enemiesAlive--;
            else if (shell?.effect === 'disrupt') {
                target.disrupted = true;
                damageNotice = '目标失去下一次行动。';
            } else if (specializedHit && shell?.effect === 'sedate') {
                target.sleepActions = Math.max(target.sleepActions ?? 0,shell.effectValue!);
                target.guarding = false;
                damageNotice = '目标陷入沉睡。';
            } else if (piercing) {
                damageNotice = shell!.name + '穿透了部分防护。';
            } else if (shell?.effectiveAgainst && !specializedHit) {
                damageNotice = '该目标不受特种弹的附加效果影响。';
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
        if (unit.hp <= 0) continue;
        const member = byEntity.get(entity);
        const turn = member ? actions[member.unitId] : undefined;
        if (!member || !turn) {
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
            const move = enemyMove(unit.definitionId, battle.round);
            unit.guarding = move.effect === 'guard';
            ecs.set(entity, 'battleUnit', unit); ecs.flush();
            if (move.effect === 'guard' || move.effect === 'aim') {
                const text = `${unit.name}${move.name}。`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: move.effect, actorId: unit.unitId, targetId: unit.unitId, text });
            } else {
                const defenders = active.filter(candidate => living(ecs, candidate));
                const defender = defenders.length <= 1 ? defenders[0] : defenders[Math.floor(draw(state, 'battle') * defenders.length)];
                if (defender) attack(unit, defender.entity, unit.attack + (move.powerBonus || 0), 'enemy', move);
            }
        }
        else if (unit.paralysisTurns) {
            const text = `${member.name}处于麻痹，无法行动。`;
            note(battle, text);
            emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: unit.unitId, targetId: unit.unitId, text });
        } else if (turn.type === 'Attack') {
            const actor = ecs.get(entity, 'actor');
            const shell = turn.shellId ? specialShell(turn.shellId) : undefined;
            const groupAttack = shell?.target === 'group' || turn.weapon === 'personal' && personalWeaponTarget(actor.weapon) === 'group';
            const selected = enemiesByUnitId[turn.targetId];
            const selectedUnit = battleEnemy(ecs, battle, selected);
            const aliveEnemies = Object.values(enemiesByUnitId)
                .filter(candidate => (battleEnemy(ecs, battle, candidate)?.hp ?? 0) > 0);
            const sameGroup = groupAttack && selectedUnit
                ? aliveEnemies.find(candidate => battleEnemy(ecs, battle, candidate)?.definitionId === selectedUnit.definitionId)
                : undefined;
            const target = selectedUnit?.hp ? selected : sameGroup ?? aliveEnemies[0];
            const targetUnit = battleEnemy(ecs, battle, target);
            if (targetUnit && target !== undefined) {
                const vehicle = armorOf(ecs, member);
                if (turn.weapon !== 'personal') {
                    if (!vehicle || member.tank === undefined) continue;
                    const slot = weaponSlots[turn.weapon];
                    if (!vehiclePartReady(vehicle, slot)) {
                        const text = `${vehiclePartLabels[slot]}在开火前损坏，本回合无法发射。`;
                        note(battle, text);
                        emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: member.unitId, text });
                        continue;
                    }
                    mainFired ||= turn.weapon === 'main';
                    const ammo = shell ? 'loadedShells' : vehicleWeaponAmmo(vehicle, turn.weapon);
                    if (shell) {
                        const loaded = { ...vehicle.loadedShells };
                        if (loaded[shell.id] === 1) delete loaded[shell.id];
                        else loaded[shell.id]--;
                        vehicle.loadedShells = loaded;
                    } else if (ammo === 'main') vehicle.ammo--;
                    else if (ammo === 'special') vehicle.specialAmmo = (vehicle.specialAmmo || 0) - 1;
                    if (ammo !== 'none') { ecs.set(member.tank, 'vehicle', vehicle); ecs.flush(); }
                }
                const base = turn.weapon === 'personal' ? personalAttack(actor) : vehicleAttack(vehicle!, turn.weapon);
                const power = shell ? Math.floor(base * shell.powerPercent / 100) : base;
                attack(unit, target, power, turn.weapon, undefined, shell);
                if (groupAttack) {
                    for (const candidate of aliveEnemies) {
                        if (candidate === target) continue;
                        const other = battleEnemy(ecs, battle, candidate);
                        if (other && other.hp > 0 && other.definitionId === targetUnit.definitionId)
                            attack(unit, candidate, power, turn.weapon, undefined, shell, true);
                    }
                }
            }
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
        } else if (turn.type === 'Item') {
            const supply = chapterSupply(turn.itemId)!;
            const actor = ecs.get(entity, 'actor'), vehicle = armorOf(ecs, member);
            const driving = !!vehicle && ecs.get(entity, 'driver').mode === 'drive';
            const plan = planSupply(supply, 'battle', actor, vehicle, { driving, atVehicle: driving });
            if (plan.error) continue;
            const inventory = ecs.get(inv, 'inventory');
            const vehicleId = driving ? ecs.get(entity, 'driver').vehicleId : undefined;
            const index = inventory.items.findIndex(i => i.templateId === supply.id && canUseInventoryItem(i, member.unitId, vehicleId));
            if (index < 0) continue;
            inventory.items.splice(index, 1); ecs.set(inv, 'inventory', inventory);
            applySupply(supply, plan.amount, actor, vehicle);
            ecs.set(entity, 'actor', actor);
            if (vehicle && member.tank !== undefined) ecs.set(member.tank, 'vehicle', vehicle);
            const kind = supply.effect === 'restoreHp' ? 'heal' : supply.effect === 'restoreSp' ? 'repair'
                : supply.effect === 'restoreMainAmmo' ? 'shells' : 'cleanse';
            ecs.flush(); syncMember(ecs, member); ecs.flush();
            note(battle, (member.entity === hero ? '' : member.name) + '使用' + supply.name + '，' + supplyEffectText(supply, plan.amount) + '。');
            emit('BattleActionResolved', { battleId: battle.id, kind, actorId: member.unitId, targetId: member.unitId,
                hp: actor.hp, sp: vehicle?.sp ?? 0, value: plan.amount,
                text: battle.log[battle.log.length - 1] });
        } else if (turn.type === 'Defend') note(battle, (member.entity === hero ? '' : member.name) + '本回合防御，受到的伤害减半。');
        if (!active.some(candidate => canAct(ecs, candidate))) {
            if (active.some(candidate => living(ecs, candidate))) note(battle,'队伍已无可行动成员。');
            settle(ecs, state, crew, 'defeat', emit); break;
        }
        if (enemiesAlive === 0) {
            settle(ecs, state, crew, 'victory', emit); break;
        }
    }
    if (battle.phase === 'command') {
        for (const member of active.filter(candidate => living(ecs, candidate))) {
            tickCorrosion(ecs, battle, member, freshCorrosion, emit);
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
        const next = active.find(candidate => canAct(ecs, candidate));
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
