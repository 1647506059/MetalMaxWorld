import { enemies, encounterTables, firstTankDefense, firstWeaponPower, earlySmallEnemies } from '../../content/definitions/BattleDefinition';
import { HERO, INVENTORY, TANK } from '../contracts/Contracts';
import type { Components, DomainEvent, Snapshot } from '../contracts/Contracts';
import type { BattleAction, BattleState, BattleUnit } from '../contracts/BattleContracts';
import { World } from '../ecs/World';
import { Random } from '../random/Random';

export type GameState = Omit<Snapshot, 'ecs'>;
export type Emit = (type: DomainEvent['type'], data: DomainEvent['data']) => void;
function entity(ecs: World<Components>, id: string): number {
    const found = ecs.query('identity').find(e => ecs.get(e, 'identity').persistentId === id);
    if (found === undefined) throw new Error(`Missing ${id}`);
    return found;
}
function units(ecs: World<Components>, battle: BattleState): number[] {
    return ecs.query('battleUnit').filter(e => ecs.get(e, 'battleUnit').battleId === battle.id);
}
function draw(state: GameState, stream: 'battle' | 'loot' | 'encounter'): number {
    const random = new Random(state.random[stream]);
    const value = random.next(); state.random[stream] = random.save(); return value;
}
function note(battle: BattleState, text: string): void { battle.log.push(text); battle.log = battle.log.slice(-40); }

/** Transient combatants live in the same ECS; no engine, timers or view callbacks. */
export function startBattle(ecs: World<Components>, state: GameState, tableId: string,
    source: 'random' | 'visible', sourceObjectId: string | null, backgroundKey: string, emit: Emit): void {
    const table = encounterTables[tableId];
    if (!table?.length || state.battle) throw new Error('Invalid encounter table or overlapping battle');
    let roll = draw(state, 'encounter') * table.reduce((sum, e) => sum + e.weight, 0);
    const group = table.find(e => (roll -= e.weight) < 0) || table[table.length - 1];
    const heroEntity = entity(ecs, HERO), tankEntity = entity(ecs, TANK);
    const actor = ecs.get(heroEntity, 'actor'), vehicle = ecs.get(tankEntity, 'vehicle');
    const driving = ecs.get(heroEntity, 'driver').mode === 'drive';
    const id = `battle.${++state.battleSequence}`;
    state.battle = { id, mapId: state.map.mapId, source, sourceObjectId, backgroundKey,
        round: 0, phase: 'command', outcome: null, gold: 0, experience: 0, loot: [], log: [] };
    ecs.set(heroEntity, 'battleUnit', { battleId: id, unitId: HERO, side: 'party', definitionId: 'hero',
        name: driving ? '归途与主角' : '主角', hp: actor.hp + (driving ? vehicle.sp : 0),
        maxHp: actor.maxHp + (driving ? vehicle.maxSp : 0), attack: 16,
        defense: driving ? firstTankDefense : 4, speed: driving ? 10 : 12, guarding: false });
    group.enemies.forEach((key, index) => {
        const definition = enemies[key];
        ecs.create({ identity: { persistentId: `${id}.enemy.${index}`, kind: 'enemy', templateId: key },
            battleUnit: { battleId: id, unitId: `${id}.enemy.${index}`, side: 'enemy', definitionId: key,
                name: definition.name, hp: definition.hp, maxHp: definition.hp,
                attack: definition.attack, defense: definition.defense, speed: definition.speed, guarding: false } });
    });
    ecs.flush(); state.map.encounterDistance = 0;
    note(state.battle, `遭遇 ${group.enemies.map(key => enemies[key].name).join('、')}`);
    emit('BattleStarted', { battleId: id, source, text: state.battle.log[0] });
}

export function validateAction(ecs: World<Components>, state: GameState, action: BattleAction): string | undefined {
    if (!action || !['Attack', 'ChangeTravelMode', 'Defend', 'Item', 'Flee'].includes(action.type)) return 'Unknown battle action';
    const battle = state.battle;
    if (!battle || battle.phase !== 'command') return 'Battle is not awaiting a command';
    const hero = entity(ecs, HERO), tank = entity(ecs, TANK);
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
        const target = units(ecs, battle).map(e => ecs.get(e, 'battleUnit')).find(u => u.unitId === action.targetId);
        if (!target || target.side !== 'enemy' || target.hp <= 0) return 'Invalid or defeated target';
        if (action.weapon === 'personal' && driving) return 'Personal weapon requires disembarking';
        if (action.weapon !== 'personal') {
            if (!driving) return 'Vehicle weapons require boarding';
            const vehicle = ecs.get(tank, 'vehicle');
            if (!vehicle[action.weapon === 'main' ? 'mainGun' : action.weapon === 'secondary' ? 'secondaryGun' : 'special']) return 'Weapon is not equipped';
            if (action.weapon === 'main' && vehicle.ammo <= 0) return 'Main cannon is out of ammunition';
            if (action.weapon === 'special' && (vehicle.specialAmmo || 0) <= 0) return 'S-E is out of ammunition';
        }
    }
    if (action.type === 'Item') {
        if (!['heal', 'repair'].includes(action.itemId)) return 'Unknown battle item';
        if (!ecs.get(entity(ecs, INVENTORY), 'inventory').items.some(i => i.templateId === `item.${action.itemId}`)) return 'No such item in inventory';
        const actor = ecs.get(entity(ecs, HERO), 'actor'), vehicle = ecs.get(entity(ecs, TANK), 'vehicle');
        if (action.itemId === 'repair' && ecs.get(entity(ecs, HERO), 'driver').mode !== 'drive') return 'Repair requires boarding';
        if (action.itemId === 'repair' ? vehicle.sp >= vehicle.maxSp : actor.hp >= actor.maxHp) return 'Already at maximum';
    }
    return undefined;
}

function syncParty(ecs: World<Components>): void {
    const hero = entity(ecs, HERO), actor = ecs.get(hero, 'actor'), vehicle = ecs.get(entity(ecs, TANK), 'vehicle');
    const unit = ecs.get(hero, 'battleUnit');
    const driving = ecs.get(hero, 'driver').mode === 'drive';
    unit.name = driving ? '归途与主角' : '主角';
    unit.hp = actor.hp + (driving ? vehicle.sp : 0);
    unit.maxHp = actor.maxHp + (driving ? vehicle.maxSp : 0);
    unit.defense = driving ? firstTankDefense : 4;
    unit.speed = driving ? 10 : 12;
    ecs.set(hero, 'battleUnit', unit); ecs.flush();
}

function settle(ecs: World<Components>, state: GameState, outcome: 'victory' | 'defeat' | 'fled', emit: Emit): void {
    const battle = state.battle!;
    if (state.committedBattleIds.includes(battle.id)) return;
    battle.outcome = outcome; battle.phase = 'result';
    const hero = entity(ecs, HERO), inv = entity(ecs, INVENTORY), inventory = ecs.get(inv, 'inventory');
    if (outcome === 'victory') {
        for (const e of units(ecs, battle)) {
            const unit = ecs.get(e, 'battleUnit');
            if (unit.side !== 'enemy') continue;
            battle.gold += enemies[unit.definitionId].gold;
            battle.experience += enemies[unit.definitionId].experience;
        }
        inventory.money += battle.gold;
        const actor = ecs.get(hero, 'actor'); actor.experience = (actor.experience || 0) + battle.experience;
        ecs.set(hero, 'actor', actor);
        if (draw(state, 'loot') < 0.4) {
            const templateId = 'item.heal'; battle.loot.push(templateId);
            inventory.items.push({ instanceId: `${battle.id}.loot.0`, templateId });
        }
        if (battle.sourceObjectId) {
            const changes = state.mapChanges[battle.mapId] || { resolvedIds: [] };
            if (!changes.resolvedIds.includes(battle.sourceObjectId)) changes.resolvedIds.push(battle.sourceObjectId);
            state.mapChanges[battle.mapId] = changes;
        }
        note(battle, `胜利！获得 ${battle.gold}G、${battle.experience}经验${battle.loot.length ? '和应急包' : ''}。`);
    } else if (outcome === 'defeat') {
        const loss = Math.floor(inventory.money * 0.1); inventory.money -= loss;
        note(battle, `战败，损失 ${loss}G；返回安全点并恢复基础状态。`);
    } else note(battle, '脱离战斗，返回原位置。');
    ecs.set(inv, 'inventory', inventory); ecs.flush();
    state.committedBattleIds.push(battle.id);
    emit('BattleSettled', { battleId: battle.id, outcome, gold: battle.gold, experience: battle.experience,
        text: battle.log[battle.log.length - 1] });
}

export function resolveTurn(ecs: World<Components>, state: GameState, action: BattleAction, emit: Emit): void {
    const battle = state.battle!;
    const hero = entity(ecs, HERO), tank = entity(ecs, TANK), inv = entity(ecs, INVENTORY);
    let mainFired = false;
    battle.round++;
    note(battle, `第 ${battle.round} 回合`);
    if (action.type === 'Flee') {
        if (battle.source === 'random' && draw(state, 'battle') < 0.65) {
            emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: HERO, success: true, text: '成功脱离战斗。' });
            settle(ecs, state, 'fled', emit); return;
        }
        note(battle, battle.source === 'visible' ? '特殊敌人无法逃跑。' : '逃跑失败！');
        emit('BattleActionResolved', { battleId: battle.id, kind: 'flee', actorId: HERO, success: false, text: battle.log[battle.log.length - 1] });
    }
    const party = ecs.get(hero, 'battleUnit'); party.guarding = action.type === 'Defend';
    ecs.set(hero, 'battleUnit', party); ecs.flush();
    if (party.guarding) emit('BattleActionResolved', { battleId: battle.id, kind: 'guard', actorId: HERO,
        text: '采取防御姿态，本回合受到的伤害减半。' });
    const order = units(ecs, battle).filter(e => ecs.get(e, 'battleUnit').hp > 0).sort((a, b) =>
        ecs.get(b, 'battleUnit').speed - ecs.get(a, 'battleUnit').speed || a - b);
    const attack = (attacker: BattleUnit, targetEntity: number, power: number, weapon: string): void => {
        const target = ecs.get(targetEntity, 'battleUnit');
        const beforeHp = ecs.get(hero, 'actor').hp, beforeSp = ecs.get(tank, 'vehicle').sp;
        const armored = target.side === 'party' && ecs.get(hero, 'driver').mode === 'drive';
        const description = (miss: boolean, damage: number): string => miss
            ? `${attacker.name}的攻击未命中。`
            : armored && damage === 0 ? `${attacker.name}攻击${target.name}，未能击穿装甲。`
            : `${attacker.name}攻击${target.name}，造成 ${damage} 伤害。`;
        const resolved = (miss: boolean, damage: number): void => {
            emit('BattleActionResolved', { battleId: battle.id, kind: 'attack', actorId: attacker.unitId,
                targetId: target.unitId, actorName: attacker.name, targetName: target.name, weapon, miss, damage,
                hp: ecs.get(hero, 'actor').hp, sp: ecs.get(tank, 'vehicle').sp,
                hpDamage: beforeHp - ecs.get(hero, 'actor').hp, spDamage: beforeSp - ecs.get(tank, 'vehicle').sp,
                targetHp: ecs.get(targetEntity, 'battleUnit').hp,
                defeated: ecs.get(targetEntity, 'battleUnit').hp <= 0,
                text: description(miss, damage) });
        };
        const overpoweringCannon = attacker.side === 'party' && weapon === 'main' && earlySmallEnemies.includes(target.definitionId);
        if (draw(state, 'battle') < 0.08 && !overpoweringCannon) { note(battle, `${attacker.name}的攻击未命中。`); resolved(true, 0); return; }
        // A hit is not necessarily armor penetration. Weak local wildlife
        // cannot chip SP just because the attack connected.
        const minimum = armored ? 0 : 1;
        let damage = Math.max(minimum, power - target.defense + Math.floor(draw(state, 'battle') * 5) - 2);
        if (target.guarding) damage = Math.max(minimum, Math.floor(damage / 2));
        const totalDamage = damage;
        if (target.side === 'party') {
            const actor = ecs.get(hero, 'actor'), vehicle = ecs.get(tank, 'vehicle');
            if (ecs.get(hero, 'driver').mode === 'drive') { const absorbed = Math.min(damage, vehicle.sp); vehicle.sp -= absorbed; damage -= absorbed; }
            actor.hp = Math.max(0, actor.hp - damage);
            ecs.set(hero, 'actor', actor); ecs.set(tank, 'vehicle', vehicle); ecs.flush(); syncParty(ecs);
        } else { target.hp = Math.max(0, target.hp - damage); ecs.set(targetEntity, 'battleUnit', target); ecs.flush(); }
        note(battle, description(false, totalDamage));
        resolved(false, totalDamage);
        if (ecs.get(targetEntity, 'battleUnit').hp <= 0) note(battle, `${target.name}倒下了。`);
    };
    for (const e of order) {
        const unit = ecs.get(e, 'battleUnit');
        if (unit.hp <= 0) continue;
        if (unit.side === 'enemy') attack(unit, hero, unit.attack, 'enemy');
        else if (action.type === 'Attack') {
            const target = units(ecs, battle).find(id => ecs.get(id, 'battleUnit').unitId === action.targetId)!;
            if (ecs.get(target, 'battleUnit').hp > 0) {
                if (action.weapon === 'main') { const vehicle = ecs.get(tank, 'vehicle'); vehicle.ammo--; ecs.set(tank, 'vehicle', vehicle); ecs.flush(); mainFired = true; }
                if (action.weapon === 'special') { const vehicle = ecs.get(tank, 'vehicle'); vehicle.specialAmmo = (vehicle.specialAmmo || 0) - 1; ecs.set(tank, 'vehicle', vehicle); ecs.flush(); }
                attack(unit, target, firstWeaponPower[action.weapon], action.weapon);
            }
        } else if (action.type === 'ChangeTravelMode') {
            ecs.set(hero, 'driver', { ...ecs.get(hero, 'driver'), mode: action.mode });
            if (action.mode === 'drive') ecs.set(tank, 'position', ecs.get(hero, 'position'));
            ecs.flush(); syncParty(ecs);
            note(battle, action.mode === 'drive' ? '主角登上归途，可以使用战车武器和人物道具。' : '主角下车，可以使用个人武器和人物道具。');
            emit('BattleActionResolved', { battleId: battle.id, kind: action.mode === 'drive' ? 'board' : 'disembark',
                actorId: HERO, mode: action.mode, hp: ecs.get(hero, 'actor').hp, sp: ecs.get(tank, 'vehicle').sp,
                text: battle.log[battle.log.length - 1] });
        } else if (action.type === 'Item') {
            const beforeHp = ecs.get(hero, 'actor').hp, beforeSp = ecs.get(tank, 'vehicle').sp;
            const inventory = ecs.get(inv, 'inventory');
            const index = inventory.items.findIndex(i => i.templateId === `item.${action.itemId}`);
            inventory.items.splice(index, 1); ecs.set(inv, 'inventory', inventory);
            if (action.itemId === 'heal') {
                const actor = ecs.get(hero, 'actor'); actor.hp = Math.min(actor.maxHp, actor.hp + 40); ecs.set(hero, 'actor', actor);
            } else {
                const vehicle = ecs.get(tank, 'vehicle'); vehicle.sp = Math.min(vehicle.maxSp, vehicle.sp + 35); ecs.set(tank, 'vehicle', vehicle);
            }
            ecs.flush(); syncParty(ecs); note(battle, action.itemId === 'heal' ? '使用应急包，恢复至多40HP。' : '使用维修包，恢复至多35SP。');
            emit('BattleActionResolved', { battleId: battle.id, kind: action.itemId, actorId: HERO, targetId: HERO,
                hp: ecs.get(hero, 'actor').hp, sp: ecs.get(tank, 'vehicle').sp,
                value: action.itemId === 'heal' ? ecs.get(hero, 'actor').hp - beforeHp : ecs.get(tank, 'vehicle').sp - beforeSp,
                text: battle.log[battle.log.length - 1] });
        } else if (action.type === 'Defend') note(battle, '本回合防御，受到的伤害减半。');
        if (ecs.get(hero, 'actor').hp <= 0) { settle(ecs, state, 'defeat', emit); break; }
        if (!units(ecs, battle).some(id => { const u = ecs.get(id, 'battleUnit'); return u.side === 'enemy' && u.hp > 0; })) {
            settle(ecs, state, 'victory', emit); break;
        }
    }
    emit('BattleTurn', { battleId: battle.id, round: battle.round, action: action.type, mainFired, text: battle.log.slice(-5).join('\n') });
}

export function finishBattle(ecs: World<Components>, state: GameState): void {
    for (const e of units(ecs, state.battle!)) {
        if (ecs.get(e, 'battleUnit').side === 'enemy') ecs.remove(e);
        else ecs.removeComponent(e, 'battleUnit');
    }
    ecs.flush(); state.battle = null; state.map.encounterDistance = 0;
}
