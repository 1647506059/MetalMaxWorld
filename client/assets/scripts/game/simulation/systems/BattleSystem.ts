import { enemies, encounterTables, enemyMove, earlySmallEnemies, H07_EVENT, RIVETJAW_BOUNTY, RIVETJAW_OBJECT, RIVETJAW_PAYOUT } from '../../content/definitions/BattleDefinition';
import { chapterItems, chapterSupply, supplyEffectText } from '../../content/definitions/ChapterItems';
import { chapterProgress } from '../../content/definitions/ChapterProgress';
import { HERO, INVENTORY } from '../contracts/Contracts';
import type { Components, DomainEvent, InteractionPresentation, Snapshot } from '../contracts/Contracts';
import type { BattleAction, BattleState, BattleUnit } from '../contracts/BattleContracts';
import { requireEntity } from '../ecs/EntityQueries';
import type { Entity, World } from '../ecs/World';
import { updateFieldEntity } from '../FieldEntityState';
import { Random } from '../random/Random';
import { bountyLine, chapterSpeech, rivetjawStatus } from '../ChapterDialogue';
import { applyChassisDamage, applySupply, driverDefense, mainGunReady, personalAttack, personalDefense, planSupply,
    recovered20mm, recovered20mmInstance, tankDriveReady, vehicleAttack, vehicleName, vehicleWeaponAmmo } from './VehicleSystem';

export type GameState = Omit<Snapshot, 'ecs'>;
export type Emit = (type: DomainEvent['type'], data: DomainEvent['data'], presentation?: InteractionPresentation) => void;
interface Crew {
    hero: Entity;
    tank: Entity;
    inventory: Entity;
    enemiesByUnitId: Components['battleCrew']['enemiesByUnitId'];
}

function battleCrew(ecs: World<Components>, battle: BattleState): Crew {
    const hero = ecs.query('battleCrew', 'battleUnit', 'actor', 'driver')
        .find(entity => ecs.get(entity, 'battleUnit').battleId === battle.id);
    if (hero === undefined) throw new Error(`Missing crew for ${battle.id}`);
    const { vehicleEntity, inventoryEntity, enemiesByUnitId } = ecs.get(hero, 'battleCrew');
    return { hero, tank: vehicleEntity, inventory: inventoryEntity, enemiesByUnitId };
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
    const driving = driver.mode === 'drive';
    const id = `battle.${++state.battleSequence}`;
    state.battle = { id, mapId: state.map.mapId, source, sourceObjectId, backgroundKey,
        ...(fieldEntityId ? { fieldEntityId } : {}),
        round: 0, phase: 'command', outcome: null, gold: 0, experience: 0, loot: [], log: [] };
    ecs.set(heroEntity, 'battleUnit', { battleId: id, unitId: HERO, side: 'party', definitionId: 'hero',
        name: driving ? `${vehicleName(vehicle)}与主角` : '主角', hp: actor.hp + (driving ? vehicle.sp : 0),
        maxHp: actor.maxHp + (driving ? vehicle.maxSp : 0), attack: personalAttack(actor),
        defense: driving ? driverDefense(vehicle) : personalDefense(actor), speed: driving ? 10 : 12, guarding: false });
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
    if (!action || !['Attack', 'ChangeTravelMode', 'Defend', 'Item', 'Flee'].includes(action.type)) return 'Unknown battle action';
    const battle = state.battle;
    if (!battle || battle.phase !== 'command') return 'Battle is not awaiting a command';
    const { hero, tank, inventory, enemiesByUnitId } = battleCrew(ecs, battle);
    const driving = ecs.get(hero, 'driver').mode === 'drive';
    if (action.type === 'ChangeTravelMode') {
        if (!['walk', 'drive'].includes(action.mode)) return 'Invalid travel mode';
        if ((action.mode === 'drive') === driving) return 'Already in this travel mode';
        const position = ecs.get(hero, 'position'), parked = ecs.get(tank, 'position');
        if (action.mode === 'drive' && (position.mapId !== parked.mapId || position.x !== parked.x || position.y !== parked.y))
            return 'Return to the parked vehicle to board';
    }
    if (action.type === 'Attack') {
        if (!['main', 'secondary', 'special', 'personal'].includes(action.weapon)) return 'Unknown weapon';
        const target = battleEnemy(ecs, battle, enemiesByUnitId[action.targetId]);
        if (!target || target.hp <= 0) return 'Invalid or defeated target';
        if (action.weapon === 'personal' && driving) return 'Personal weapon requires disembarking';
        if (action.weapon !== 'personal') {
            if (!driving) return 'Vehicle weapons require boarding';
            const vehicle = ecs.get(tank, 'vehicle');
            if (!vehicle[action.weapon === 'main' ? 'mainGun' : action.weapon === 'secondary' ? 'secondaryGun' : 'special']) return 'Weapon is not equipped';
            if (action.weapon === 'main' && !mainGunReady(vehicle)) return '主炮已损坏，请选副炮或下车作战。';
            const ammo = vehicleWeaponAmmo(vehicle, action.weapon);
            if (ammo === 'main' && vehicle.ammo <= 0) return 'Main cannon is out of ammunition';
            if (ammo === 'special' && (vehicle.specialAmmo || 0) <= 0) return 'S-E is out of ammunition';
        }
    }
    if (action.type === 'Item') {
        const supply = chapterSupply(action.itemId);
        if (!supply?.battle) return 'Unknown battle item';
        if (!ecs.get(inventory, 'inventory').items.some(i => i.templateId === supply.id)) return 'No such item in inventory';
        const actor = ecs.get(hero, 'actor'), vehicle = ecs.get(tank, 'vehicle');
        const plan = planSupply(supply, 'battle', actor, vehicle, { driving, atVehicle: driving });
        if (plan.error === 'vehicle') return 'Repair requires boarding';
        if (plan.error === 'full') return 'Already at maximum';
    }
    return undefined;
}

function syncParty(ecs: World<Components>, { hero, tank }: Crew): void {
    const actor = ecs.get(hero, 'actor'), vehicle = ecs.get(tank, 'vehicle');
    const unit = ecs.get(hero, 'battleUnit');
    const driving = ecs.get(hero, 'driver').mode === 'drive';
    unit.name = driving ? `${vehicleName(vehicle)}与主角` : '主角';
    unit.hp = actor.hp + (driving ? vehicle.sp : 0);
    unit.maxHp = actor.maxHp + (driving ? vehicle.maxSp : 0);
    unit.attack = personalAttack(actor);
    unit.defense = driving ? driverDefense(vehicle) : personalDefense(actor);
    unit.speed = driving ? 10 : 12;
    ecs.set(hero, 'battleUnit', unit); ecs.flush();
}

/** A legacy save may already have cleared the visible machine before the guild existed. */
export function claimRivetjawBounty(ecs: World<Components>, state: GameState, emit: Emit): void {
    const status = rivetjawStatus(state);
    const text = bountyLine(`guild.${status}`);
    if (status === 'pending') {
        const inv = requireEntity(ecs, INVENTORY, 'inventory'), inventory = ecs.get(inv, 'inventory');
        inventory.money += RIVETJAW_PAYOUT;
        ecs.set(inv, 'inventory', inventory); ecs.flush();
        state.rewards[RIVETJAW_BOUNTY] = 'claimed';
    } else if (status === 'wanted') state.flags.R01_BOUNTY_NOTICE = true;
    emit('Interaction', { id: RIVETJAW_BOUNTY, text }, {
        mapId: state.map.mapId, objectId: 'facility.r01.guild', lines: [chapterSpeech('npc.r01.town.guild', text)],
    });
}

function settle(ecs: World<Components>, state: GameState, crew: Crew, outcome: 'victory' | 'defeat' | 'fled', emit: Emit): void {
    const battle = state.battle!;
    if (state.committedBattleIds.includes(battle.id)) return;
    battle.outcome = outcome; battle.phase = 'result';
    const { hero, inventory: inv, enemiesByUnitId } = crew;
    const inventory = ecs.get(inv, 'inventory');
    if (outcome === 'victory') {
        for (const entity of Object.values(enemiesByUnitId)) {
            const unit = battleEnemy(ecs, battle, entity);
            if (!unit) continue;
            battle.gold += enemies[unit.definitionId].gold;
            battle.experience += enemies[unit.definitionId].experience;
        }
        inventory.money += battle.gold;
        const actor = ecs.get(hero, 'actor'); actor.experience = (actor.experience || 0) + battle.experience;
        const oldLevel = actor.level;
        // Total experience to reach level n is 25 * (n - 1) * n.
        actor.level = Math.max(oldLevel, Math.floor((1 + Math.sqrt(1 + 4 * actor.experience / 25)) / 2));
        const growth = 6 * (actor.level - oldLevel);
        actor.maxHp += growth; actor.hp += growth;
        ecs.set(hero, 'actor', actor);
        const drops: string[] = [];
        if (battle.sourceObjectId === H07_EVENT) {
            state.flags.R01_H07_BATTLE = true;
            if (!state.flags.R01_20MM_REWARD) {
                state.flags.R01_20MM_REWARD = true;
                inventory.items.push({ instanceId: recovered20mmInstance, templateId: recovered20mm });
                battle.loot.push(recovered20mm); drops.push(chapterItems[recovered20mm].name);
            }
        } else {
            const roll = draw(state, 'loot');
            const templateId = chapterProgress.battleLoot.find(drop => roll < drop.until)?.templateId;
            if (templateId) {
                inventory.items.push({ instanceId: `${battle.id}.loot.0`, templateId });
                battle.loot.push(templateId); drops.push(chapterItems[templateId].name);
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
        const level = growth ? `升至${actor.level}级。` : '';
        note(battle, `获得 ${battle.gold}G、${battle.experience}经验。${drops.length ? '回收' + drops.join('、') + '。' : ''}${level}${bounty}`);
    } else if (outcome === 'defeat') {
        const loss = Math.floor(inventory.money * 0.1); inventory.money -= loss;
        note(battle, `战败，损失 ${loss}G；返回安全点并恢复基础状态。`);
    } else note(battle, '脱离战斗，返回原位置。');
    ecs.set(inv, 'inventory', inventory); ecs.flush();
    syncParty(ecs, crew);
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

export function resolveTurn(ecs: World<Components>, state: GameState, action: BattleAction, emit: Emit): void {
    const battle = state.battle!;
    const crew = battleCrew(ecs, battle);
    const { hero, tank, inventory: inv, enemiesByUnitId } = crew;
    let mainFired = false;
    battle.round++;
    note(battle, `第 ${battle.round} 回合`);
    if (action.type === 'Flee') {
        if (battle.source === 'random' && draw(state, 'battle') < 0.65) {
            emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: HERO, success: true, text: '成功脱离战斗。' });
            settle(ecs, state, crew, 'fled', emit); return;
        }
        note(battle, battle.source === 'visible' ? '特殊敌人无法逃跑。' : '逃跑失败！');
        emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: HERO, success: false, text: battle.log[battle.log.length - 1] });
    }
    const party = ecs.get(hero, 'battleUnit'); party.guarding = action.type === 'Defend';
    ecs.set(hero, 'battleUnit', party); ecs.flush();
    if (party.guarding) emit('BattleActionResolved', { battleId: battle.id, kind: 'guard', actorId: HERO,
        text: '采取防御姿态，本回合受到的伤害减半。' });
    const order = Object.values(enemiesByUnitId).flatMap(entity => {
        const unit = battleEnemy(ecs, battle, entity);
        return unit && unit.hp > 0 ? [{ entity, speed: unit.speed }] : [];
    });
    let enemiesAlive = order.length;
    if (party.hp > 0) order.push({ entity: hero, speed: party.speed });
    order.sort((a, b) => b.speed - a.speed || a.entity - b.entity);
    const attack = (attacker: BattleUnit, targetEntity: Entity, power: number, weapon: string,
        move?: ReturnType<typeof enemyMove>): void => {
        const target = ecs.get(targetEntity, 'battleUnit');
        const beforeHp = ecs.get(hero, 'actor').hp, beforeSp = ecs.get(tank, 'vehicle').sp;
        const armored = targetEntity === hero && ecs.get(hero, 'driver').mode === 'drive';
        let damageNotice = '';
        let mainGunBroken = false, engineStopped = false;
        const description = (miss: boolean, damage: number): string => {
            const method = move ? `（${move.name}）` : '';
            const result = miss ? '未命中。' : armored && damage === 0 ? '未能击穿装甲。' : `造成 ${damage} 伤害。`;
            return `${attacker.name}攻击${target.name}${method}，${result}${move?.warning || ''}${damageNotice}`;
        };
        const resolved = (miss: boolean, damage: number): void => {
            const vehicleImpact = damage === 0 ? 'deflected' : damage <= beforeSp ? 'armor' : 'hull';
            const hp = ecs.get(hero, 'actor').hp, sp = ecs.get(tank, 'vehicle').sp;
            const targetHp = ecs.get(targetEntity, 'battleUnit').hp;
            emit('BattleActionResolved', { battleId: battle.id, kind: 'attack', actorId: attacker.unitId,
                targetId: target.unitId, actorName: attacker.name, targetName: target.name, weapon, effect: move?.effect || weapon, miss, damage,
                ...(armored && !miss ? { vehicleImpact, mainGunBroken, engineStopped } : {}),
                hp, sp, hpDamage: beforeHp - hp, spDamage: beforeSp - sp, targetHp,
                defeated: targetHp <= 0, text: description(miss, damage) });
        };
        const overpoweringCannon = weapon === 'main' && earlySmallEnemies.includes(target.definitionId);
        if (draw(state, 'battle') < 0.08 && !overpoweringCannon) { note(battle, description(true, 0)); resolved(true, 0); return; }
        // A hit is not necessarily armor penetration. Weak local wildlife
        // cannot chip SP just because the attack connected.
        const minimum = armored ? 0 : 1;
        let damage = Math.max(minimum, power - target.defense + Math.floor(draw(state, 'battle') * 5) - 2);
        if (target.guarding && !overpoweringCannon) damage = Math.max(minimum, Math.floor(damage / 2));
        const totalDamage = damage;
        if (targetEntity === hero) {
            const actor = ecs.get(hero, 'actor'), vehicle = ecs.get(tank, 'vehicle');
            if (armored) {
                const absorbed = Math.min(damage, vehicle.sp);
                vehicle.sp -= absorbed; damage -= absorbed;
                const gunReady = mainGunReady(vehicle), engineReady = tankDriveReady(vehicle);
                applyChassisDamage(vehicle, damage);
                mainGunBroken = gunReady && !mainGunReady(vehicle);
                engineStopped = engineReady && !tankDriveReady(vehicle);
                if (mainGunBroken) damageNotice = '主炮损坏了。';
                if (engineStopped) damageNotice += '发动机停转了。';
            }
            actor.hp = Math.max(0, actor.hp - damage);
            ecs.set(hero, 'actor', actor); ecs.set(tank, 'vehicle', vehicle); ecs.flush(); syncParty(ecs, crew);
        } else {
            target.hp = Math.max(0, target.hp - damage);
            if (target.hp === 0) enemiesAlive--;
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
        if (entity !== hero) {
            const move = enemyMove(unit.definitionId, battle.round);
            unit.guarding = move.effect === 'guard';
            ecs.set(entity, 'battleUnit', unit); ecs.flush();
            if (move.effect === 'guard' || move.effect === 'aim') {
                const text = `${unit.name}${move.name}。`;
                note(battle, text);
                emit('BattleActionResolved', { battleId: battle.id, kind: move.effect, actorId: unit.unitId, targetId: unit.unitId, text });
            } else attack(unit, hero, unit.attack + (move.powerBonus || 0), 'enemy', move);
        }
        else if (action.type === 'Attack') {
            const target = enemiesByUnitId[action.targetId];
            const targetUnit = battleEnemy(ecs, battle, target);
            if (targetUnit && targetUnit.hp > 0) {
                const vehicle = ecs.get(tank, 'vehicle');
                if (action.weapon === 'main') {
                    if (!mainGunReady(vehicle)) {
                        const text = '主炮在开火前损坏，本回合无法发射。';
                        note(battle, text);
                        emit('BattleActionResolved', { battleId: battle.id, kind: 'disabled', actorId: HERO, text });
                        continue;
                    }
                    mainFired = true;
                }
                if (action.weapon !== 'personal') {
                    const ammo = vehicleWeaponAmmo(vehicle, action.weapon);
                    if (ammo === 'main') vehicle.ammo--;
                    else if (ammo === 'special') vehicle.specialAmmo = (vehicle.specialAmmo || 0) - 1;
                    if (ammo !== 'none') { ecs.set(tank, 'vehicle', vehicle); ecs.flush(); }
                }
                const power = action.weapon === 'personal' ? personalAttack(ecs.get(hero, 'actor')) : vehicleAttack(vehicle, action.weapon);
                attack(unit, target, power, action.weapon);
            }
        } else if (action.type === 'ChangeTravelMode') {
            ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode: action.mode });
            if (action.mode === 'drive') {
                const parked = { ...ecs.get(tank, 'position'), facing:ecs.get(hero, 'position').facing };
                ecs.set(hero, 'position', parked);
                ecs.set(tank, 'position', parked);
            }
            ecs.flush(); syncParty(ecs, crew);
            note(battle, action.mode === 'drive' ? `主角登上${vehicleName(ecs.get(tank, 'vehicle'))}，可以使用战车武器和人物道具。` : '主角下车，可以使用个人武器和人物道具。');
            emit('BattleActionResolved', { battleId: battle.id, kind: action.mode === 'drive' ? 'board' : 'disembark',
                actorId: HERO, mode: action.mode, hp: ecs.get(hero, 'actor').hp, sp: ecs.get(tank, 'vehicle').sp,
                text: battle.log[battle.log.length - 1] });
        } else if (action.type === 'Item') {
            const supply = chapterSupply(action.itemId)!;
            const actor = ecs.get(hero, 'actor'), vehicle = ecs.get(tank, 'vehicle');
            const driving = ecs.get(hero, 'driver').mode === 'drive';
            const plan = planSupply(supply, 'battle', actor, vehicle, { driving, atVehicle: driving });
            if (plan.error) continue;
            const inventory = ecs.get(inv, 'inventory');
            const index = inventory.items.findIndex(i => i.templateId === supply.id);
            inventory.items.splice(index, 1); ecs.set(inv, 'inventory', inventory);
            applySupply(supply, plan.amount, actor, vehicle);
            if (supply.effect === 'restoreHp') ecs.set(hero, 'actor', actor);
            else ecs.set(tank, 'vehicle', vehicle);
            const kind = supply.effect === 'restoreHp' ? 'heal' : supply.effect === 'restoreSp' ? 'repair' : 'shells';
            ecs.flush(); syncParty(ecs, crew); note(battle, '使用' + supply.name + '，' + supplyEffectText(supply, plan.amount) + '。');
            emit('BattleActionResolved', { battleId: battle.id, kind, actorId: HERO, targetId: HERO,
                hp: actor.hp, sp: vehicle.sp, value: plan.amount,
                text: battle.log[battle.log.length - 1] });
        } else if (action.type === 'Defend') note(battle, '本回合防御，受到的伤害减半。');
        if (ecs.get(hero, 'actor').hp <= 0) { settle(ecs, state, crew, 'defeat', emit); break; }
        if (enemiesAlive === 0) {
            settle(ecs, state, crew, 'victory', emit); break;
        }
    }
    emit('BattleTurn', { battleId: battle.id, round: battle.round, action: action.type, mainFired, text: battle.log.slice(-5).join('\n') });
}

export function finishBattle(ecs: World<Components>, state: GameState): void {
    const battle = state.battle!;
    const { hero, enemiesByUnitId } = battleCrew(ecs, battle);
    for (const entity of Object.values(enemiesByUnitId)) {
        if (battleEnemy(ecs, battle, entity)) ecs.remove(entity);
    }
    ecs.removeComponent(hero, 'battleUnit');
    ecs.removeComponent(hero, 'battleCrew');
    ecs.flush(); state.battle = null; state.map.encounterDistance = 0;
}
