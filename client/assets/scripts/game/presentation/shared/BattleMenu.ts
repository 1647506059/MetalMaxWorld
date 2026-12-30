import { HERO, INVENTORY, TANK } from '../../simulation/contracts/Contracts';
import type { DomainEvent, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { driverAfterSwap, lastQueuedMember } from '../../simulation/contracts/BattleContracts';
import type { BattleAction, BattleTurnAction, BattleWeapon } from '../../simulation/contracts/BattleContracts';
import { battleEquipmentOptions } from '../../simulation/ChapterServices';
import { actorAttributes } from '../../simulation/ActorProgression';
import { battleDriverSwaps, battleRepairChoices, canProtect } from '../../simulation/systems/BattleProfession';
import { canUseInventoryItem } from '../../simulation/InventoryOwnership';
import { hunterVehiclePending } from '../../simulation/HunterStart';
import { enemies, H07_EVENT, battleBounty, battleMayFlee, dispatcherStage, encounterTables, flareGun, pupaContract } from '../../content/definitions/BattleDefinition';
import { chapterItems, chapterSpecialShells, chapterSupplies, chapterSupply, defaultPersonalEquipment, specialShell,
    specialShellCount, personalWeaponTarget, supplyTargetsVehicle } from '../../content/definitions/ChapterItems';
import type { ChapterSupply } from '../../content/definitions/ChapterItems';
import { offensiveItem, offensiveItemDetail } from '../../content/definitions/OffensiveItems';
import type { OffensiveItemScope } from '../../content/definitions/OffensiveItems';
import { driverDefense, mainGunReady, mountedAttack, personalAttack, personalDefense, planVehicleShot, vehicleName, vehicleWeaponTarget } from '../../simulation/systems/VehicleSystem';
import type { Vehicle } from '../../simulation/systems/VehicleSystem';
import { fieldMountedFirepower, supplyPreview } from './FieldGuide';
import { enemyGroups, enemyLabel, shortwaveLock } from './BattleTargets';
import type { EnemyGroup } from './BattleTargets';
export { enemyGroups } from './BattleTargets';

const vehicleWeapons = ['main','secondary','special'] as const;
export interface BattleMenuEntry {
    id: string; label: string; enabled: boolean; command?: BattleAction;
    count?: number; detail?: string; preferred?: boolean;
    unavailable?: string; status?: string; hint?: string;
}
export function battleMember(snapshot: ReadonlyData<Snapshot>, id = snapshot.battle?.activeMemberId ?? HERO) {
    const person = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)!.components;
    const vehicleId = person.driver?.vehicleId;
    const vehiclePending = vehicleId === TANK && hunterVehiclePending(snapshot.flags);
    const transport = vehicleId && !vehiclePending
        ? snapshot.ecs.entities.find(e => e.components.identity?.persistentId === vehicleId)?.components : undefined;
    return { id, person, transport, vehiclePending, name: person.partyMember?.name ?? snapshot.heroName ?? '主角' };
}
export function battleMemberInventory(snapshot: ReadonlyData<Snapshot>, id = snapshot.battle?.activeMemberId ?? HERO) {
    const {person, transport} = battleMember(snapshot,id);
    const driver = person.driver;
    const items = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!.items;
    return items.filter(item => canUseInventoryItem(item,id,driver?.mode==='drive' ? transport?.identity?.persistentId : undefined));
}
function itemRecipientName(snapshot: ReadonlyData<Snapshot>, id: string, itemId: string): string {
    const {name,transport} = battleMember(snapshot,id);
    return supplyTargetsVehicle(chapterSupply(itemId)) && transport?.vehicle ? vehicleName(transport.vehicle) : name;
}

function handoverHint(snapshot: ReadonlyData<Snapshot>, id: string): string {
    const swap = Object.values(snapshot.battle?.queuedActions ?? {}).find(order=>order.type==='SwapDrivers');
    if (swap?.type !== 'SwapDrivers') return '';
    const next = driverAfterSwap(id,swap);
    return next === id ? '' : '\n换驾后由'+battleMember(snapshot,next).name+'驾驶';
}

function supplyRecipients(snapshot: ReadonlyData<Snapshot>, supply: ChapterSupply) {
    const ids = supply.effect === 'extinguishVehicle'
        ? [snapshot.battle?.activeMemberId ?? HERO] : snapshot.battle?.partyIds ?? [HERO];
    const vehicleAid = supplyTargetsVehicle(supply);
    const senderDriving = battleMember(snapshot).person.driver?.mode === 'drive';
    return ids.map(id => {
        const {person,name,transport} = battleMember(snapshot,id);
        const actor = person.actor!, car = transport?.vehicle;
        const driving = vehicleAid ? !!car && person.driver?.mode === 'drive' : senderDriving;
        const preview = supplyPreview(supply,'battle',actor,car,driving,person.battleUnit?.paralysisTurns,person.battleUnit);
        const reason = actor.hp <= 0 && supply.effect!=='revivePerson' ? '已倒地' : supply.battle === 'driving' && !driving ? '未驾驶战车' : '';
        const byCar = vehicleAid && driving;
        const label = byCar ? vehicleName(car!)+'　'+name : name;
        const detail = reason || preview.detail + (byCar ? handoverHint(snapshot,id) : '');
        return {id,label, enabled:!reason && preview.enabled, detail};
    });
}

/** With no ordinary shot left, prefer a group hit or a matching secondary effect.
 * All choices still go through the same damage and magazine checks as the ammo menu. */
function reserveShot(vehicle: ReadonlyData<Vehicle>, groups: EnemyGroup[]) {
    const loaded=chapterSpecialShells.filter(shell=>!planVehicleShot(vehicle,'main',shell).error);
    if (!loaded.length || !groups.length) return;
    const group=groups.find(g=>g.unitIds.length>1);
    const fragment=loaded.find(shell=>shell.target==='group');
    if (group && fragment) return {shell:fragment,targetId:group.unitIds[0]};
    for (const g of groups) {
        const kind=enemies[g.definitionId]?.bodyKind ?? 'organic';
        const match=loaded.find(shell=>shell.effectiveAgainst===kind);
        if (match) return {shell:match,targetId:g.unitIds[0]};
    }
    return {shell:loaded.find(shell=>!shell.effectiveAgainst) ?? loaded[0],targetId:groups[0].unitIds[0]};
}

export const automaticStrategies = [
    {id:'conserve',label:'副炮优先',help:'车上先用副炮，再用普通弹。徒步用人物武器。\n保留 S-E、特种弹和道具。打不了就停。'},
    {id:'free',label:'不耗弹',help:'车上只用副炮，徒步用人物武器。\n不用道具，不自动下车。无法攻击时停下。'},
    {id:'standard',label:'火力优先',help:'主炮 → 副炮 → S-E → 特种弹，打空后下车。\n徒步用人物武器。体力低时会用参丸。'},
] as const;
export type AutomaticStrategy = typeof automaticStrategies[number]['id'];

/** A pause leaves this member's order unissued, including in the middle of a party turn. */
function automaticDecision(snapshot: ReadonlyData<Snapshot>, strategy: AutomaticStrategy): BattleTurnAction | string | undefined {
    const battle = snapshot.battle;
    if (battle?.phase !== 'command') return;
    const groups = enemyGroups(snapshot);
    const targetId = groups[0]?.unitIds[0];
    if (!targetId) return;
    const {id,name,person,transport} = battleMember(snapshot);
    const vehicle = transport?.vehicle;
    // Inventory is already filtered by owner. Another member's order never reserves this actor's medicine.
    const treat = person.actor!.hp < Math.min(35,person.actor!.maxHp)
        && battleMemberInventory(snapshot).some(item=>item.templateId==='item.heal');
    // A snare resolves before any mounted shot. Keep low-HP treatment and manual orders intact.
    if (!treat && shortwaveLock(snapshot)?.id===id) return battle.activeMemberId
        ? {type:'Defend',actorId:id} : {type:'Defend'};
    if (strategy!=='standard') {
        if (treat) return name+' 体力低，请手动决定是否使用参丸。';
        let weapon:BattleWeapon='personal';
        if (person.driver?.mode==='drive') {
            if (!vehicle) return name+' 无法使用战车。';
            const secondary=planVehicleShot(vehicle,'secondary');
            if (!secondary.error && secondary.remaining===undefined) weapon='secondary';
            else {
                const blocked=name+'　副炮'+(secondary.reason ?? '不可用');
                if (strategy==='free') return blocked+'。';
                const main=planVehicleShot(vehicle,'main');
                if (main.error) return blocked+'，主炮'+(main.reason ?? '不可用')+'。';
                weapon='main';
            }
        }
        // A free group shot should cover the largest living group, with stable encounter order on ties.
        const scope=attackScope(weapon,'',person.actor?.weapon,vehicle);
        const group=scope==='group' ? groups.reduce((a,b)=>b.unitIds.length>a.unitIds.length ? b : a) : groups[0];
        const attack:BattleTurnAction={type:'Attack',weapon,targetId:group.unitIds[0]};
        return battle.activeMemberId ? {...attack,actorId:battle.activeMemberId} : attack;
    }
    const weapon = person.driver?.mode !== 'drive' || !vehicle ? 'personal'
        : vehicleWeapons.find(slot=>!planVehicleShot(vehicle,slot).error);
    const reserve = !treat && !weapon && vehicle ? reserveShot(vehicle,groups) : undefined;
    const action: BattleTurnAction = treat ? {type:'Item',itemId:'heal'}
        : weapon ? {type:'Attack',targetId,weapon}
        : reserve ? {type:'Attack',targetId:reserve.targetId,weapon:'main',shellId:reserve.shell.id}
        : {type:'ChangeTravelMode',mode:'walk'};
    return battle.activeMemberId ? {...action,actorId:battle.activeMemberId} : action;
}

export function automaticBattleOrder(snapshot: ReadonlyData<Snapshot>, strategy: AutomaticStrategy = 'standard') {
    const decision=automaticDecision(snapshot,strategy);
    return typeof decision==='string' ? undefined : decision;
}

/** Short enough to fit beside the party's HP/SP, with the root cursor to restore on cancellation. */
export function battleOrderInfo(order: BattleTurnAction): { label: string; entry: string } {
    switch (order.type) {
        case 'Attack': return order.shellId ? { label: specialShell(order.shellId)?.name ?? '炮弹', entry: 'ammo' }
            : { label: ({main:'主炮',secondary:'副炮',special:'S-E',personal:'攻击'})[order.weapon],
                entry: order.weapon === 'personal' ? 'attack' : order.weapon };
        case 'Item': return { label: chapterSupply(order.itemId)?.name ?? '道具', entry: 'items' };
        case 'UseOffensiveItem': return { label: offensiveItem(order.itemId)?.name ?? '道具', entry: 'items' };
        case 'SwapDrivers': return { label: '换驾', entry:'auxiliary' };
        case 'ChangeTravelMode': return { label: order.mode === 'drive' ? '上车' : '下车', entry: 'auxiliary' };
        case 'Defend': return { label: '防御', entry: 'auxiliary' };
        case 'Skill': return { label: order.skill === 'repair' ? '抢修' : '护卫', entry: 'auxiliary' };
        case 'Flee': return { label: '逃跑', entry: 'auxiliary' };
    }
}

/** Name the weapon on the issuing member, even after the cursor has moved to another driver. */
export function queuedOrderLabel(snapshot: ReadonlyData<Snapshot>, actorId: string, order: BattleTurnAction): string {
    if (order.type === 'SwapDrivers') {
        const other = actorId === order.actorId ? order.otherId : order.actorId;
        const car = battleMember(snapshot,other).transport?.vehicle;
        return car ? '换驾→'+vehicleName(car) : '换驾';
    }
    if (order.type === 'Skill' && order.skill === 'repair' && order.targetId) {
        const car = battleMember(snapshot,order.targetId).transport?.vehicle;
        if (car) return '抢修→'+vehicleName(car);
    }
    if (order.type === 'Item' && order.targetId && order.targetId !== actorId)
        return battleOrderInfo(order).label+'→'+itemRecipientName(snapshot,order.targetId,order.itemId);
    if (order.type !== 'Attack' || order.shellId) return battleOrderInfo(order).label;
    const {person,transport}=battleMember(snapshot,actorId);
    if (order.weapon==='personal') return (chapterItems[person.actor?.weapon || ''] ?? defaultPersonalEquipment.weapon).name;
    return transport?.vehicle ? planVehicleShot(transport.vehicle,order.weapon).name : battleOrderInfo(order).label;
}

type AttackScope = OffensiveItemScope;
const scopeLabel: Record<AttackScope, string> = {single:'单体', group:'同组全体', all:'敌方全体'};
function attackScope(weapon: BattleWeapon, shellId = '', personalWeapon?: string, vehicle?: ReadonlyData<Vehicle>): AttackScope {
    return specialShell(shellId)?.target ?? (weapon === 'personal' ? personalWeaponTarget(personalWeapon)
        : vehicle ? vehicleWeaponTarget(vehicle,weapon) : 'single');
}

function attackAim(groups: EnemyGroup[], targetId: string, scope: AttackScope) {
    if (scope === 'all') return {ids:groups.flatMap(g=>g.unitIds),label:'敌方全体'};
    const group = groups.find(g=>g.unitIds.includes(targetId));
    if (!group) return;
    return {ids:scope === 'group' ? group.unitIds : [targetId],label:enemyLabel(group,targetId,scope === 'group')};
}

/** Show the actual pending order, without reserving an item or changing the manual target. */
export function automaticOrderPreview(snapshot: ReadonlyData<Snapshot>, strategy: AutomaticStrategy = 'standard') {
    const order = automaticBattleOrder(snapshot,strategy);
    if (!order) return;
    return orderPreview(snapshot,order);
}

export function automaticPlan(snapshot: ReadonlyData<Snapshot>, strategy: AutomaticStrategy) {
    const decision=automaticDecision(snapshot,strategy);
    if (typeof decision==='string') return {reason:decision};
    if (!decision) return {reason:'当前无法行动。'};
    return {preview:orderPreview(snapshot,decision)};
}

export function automaticChoices(snapshot: ReadonlyData<Snapshot>) {
    return automaticStrategies.map(option=>({...option,...automaticPlan(snapshot,option.id)}));
}

function orderPreview(snapshot: ReadonlyData<Snapshot>,order:BattleTurnAction) {
    const {id,name,person,transport} = battleMember(snapshot);
    const {label,entry} = battleOrderInfo(order);
    let ids: readonly string[] = [], target = '', detail = '';
    if (order.type === 'Attack') {
        const aim = attackAim(enemyGroups(snapshot),order.targetId,
            attackScope(order.weapon,order.shellId,person.actor?.weapon,transport?.vehicle));
        if (!aim) return;
        ids = aim.ids;
        target = aim.label;
        if (order.weapon !== 'personal' && transport?.vehicle) {
            const {remaining} = planVehicleShot(transport.vehicle,order.weapon, specialShell(order.shellId ?? ''));
            detail = remaining === undefined ? '不耗弹' : `余弹 ${remaining} → ${remaining-1} 发`;
        }
    } else if (order.type === 'Item') {
        const supply = chapterSupply(order.itemId);
        ids = [order.targetId ?? id];
        target = itemRecipientName(snapshot,ids[0],order.itemId);
        if (supply) detail = supplyRecipients(snapshot,supply).find(row=>row.id===ids[0])?.detail ?? '';
    } else if (order.type === 'Defend') {
        const lock=shortwaveLock(snapshot);
        if (lock?.id===id) detail='短波预警，挡住'+lock.effect;
    } else if (order.type === 'ChangeTravelMode') {
        detail = '车载武器无法开火';
    }
    const next=name+'　'+queuedOrderLabel(snapshot,id,order)+(target ? ' → '+target : '')+(detail ? '　'+detail : '');
    return {order,entry,ids,next,text:'自动　'+name+'　'+label+(target ? ' → '+target : '')+(detail ? '　'+detail : '')};
}

/** Keep queued shots separate from the previous round's executed shots and live cursor. */
export function queuedAttackAims(snapshot: ReadonlyData<Snapshot>) {
    const battle = snapshot.battle;
    const aims: {actorId:string; name:string; ids:readonly string[]; label:string}[] = [];
    if (battle?.phase !== 'command' || !battle.queuedActions) return aims;
    const groups = enemyGroups(snapshot);
    for (const actorId of battle.partyIds ?? []) {
        const order = battle.queuedActions[actorId];
        if (order?.type !== 'Attack' && order?.type !== 'UseOffensiveItem') continue;
        const {name,person,transport} = battleMember(snapshot,actorId);
        const scope = order.type === 'UseOffensiveItem' ? offensiveItem(order.itemId)?.scope
            : attackScope(order.weapon,order.shellId,person.actor?.weapon,transport?.vehicle);
        const aim = scope && attackAim(groups,order.targetId,scope);
        if (aim) aims.push({actorId,name,...aim});
    }
    return aims;
}

/** The undo row is a preview only. It never makes a battlefield target clickable. */
export function queuedOrderPreview(snapshot: ReadonlyData<Snapshot>, actorId: string, aims: ReturnType<typeof queuedAttackAims>) {
    const order = snapshot.battle?.queuedActions?.[actorId];
    if (!order || snapshot.battle?.phase !== 'command') return;
    const { name } = battleMember(snapshot,actorId);
    const label=order.type === 'Item' ? battleOrderInfo(order).label : queuedOrderLabel(snapshot,actorId,order);
    let ids: readonly string[] = [], target = '';
    if (order.type === 'Attack' || order.type === 'UseOffensiveItem') {
        const aim = aims.find(a=>a.actorId===actorId);
        if (aim) { ids=aim.ids; target=aim.label; }
    } else if (order.type === 'SwapDrivers') {
        ids = [actorId,order.otherId];
        target = battleMember(snapshot,order.otherId).name;
        return { ids, text:'撤回换驾　'+name+' 与 '+target };
    } else if (order.type === 'Item') {
        const recipient = order.targetId ?? actorId;
        ids = [recipient];
        target = itemRecipientName(snapshot,recipient,order.itemId);
    } else if (order.type === 'Skill' && order.skill === 'repair' && order.targetId) {
        ids = [order.targetId];
    }
    return { ids, text:'撤回预览　'+name+'　'+label+(target ? ' → '+target : '') };
}

interface AimWeapon {
    weapon: typeof vehicleWeapons[number];
    shellId: string;
    label: string;
    commandCursor: number;
    ammoCursor?: number;
}

/** Presentation state only. Opening or cancelling a menu never spends a turn. */
export class BattleMenu {
    page: 'commands' | 'items' | 'recipients' | 'auxiliary' | 'boarding' | 'targets' | 'confirm' | 'ammo' | 'loadout' = 'commands';
    target = '';
    private battleId = '';
    private commandKey = '';
    private lastAttacks = new Map<string,{entry: string; target: string; shell?: string}>();
    private round = -1;
    private roundChoices = new Map<string, BattleTurnAction>();
    private weapon: BattleWeapon = 'main';
    private shellId = '';
    private itemId = '';
    // Repairs share the party hit boxes and cursor with supplies, but return to Auxiliary.
    private get selectingRepair() { return this.page === 'recipients' && !this.itemId; }
    private confirmation: 'Defend' | 'Flee' = 'Defend';
    private focusedEnemies = new Map<string, string>();
    private cursorBeforeAll = 0;
    constructor(private readonly allowEquipmentChanges = false) {}
    observe(snapshot: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]> = []): boolean {
        const battle = snapshot.battle;
        const key = battle ? [battle.id,battle.round,battle.activeMemberId ?? HERO].join(':') : '';
        if (key === this.commandKey) return false;
        this.commandKey = key;
        const changedBattle = this.battleId !== battle?.id;
        if (changedBattle) {
            this.battleId = battle?.id ?? '';
            this.lastAttacks.clear();
        }
        if (changedBattle || this.round !== battle?.round) {
            this.round = battle?.round ?? -1;
            this.roundChoices.clear();
        }
        // Only accepted orders reach this queue. Keep their cursors through consecutive
        // undo operations without turning a withdrawn command into next-round memory.
        for (const [id,order] of Object.entries(battle?.queuedActions ?? {})) this.roundChoices.set(id,order);
        // Remember actual shots only. A cancelled, unexecuted or withdrawn order has no effect.
        for (const {type,data} of events) {
            if (type !== 'BattleActionResolved' || data.battleId !== this.battleId || data.kind !== 'attack'
                || data.weapon === 'item'
                || typeof data.actorId !== 'string' || typeof data.targetId !== 'string'
                || !(battle?.partyIds ?? [HERO]).includes(data.actorId)) continue;
            const shell = typeof data.shellId === 'string' ? data.shellId : undefined;
            const entry = shell ? 'ammo' : data.weapon === 'personal' ? 'attack' : String(data.weapon);
            this.lastAttacks.set(data.actorId,{entry,target:data.targetId,shell});
        }
        this.page = 'commands'; this.target = ''; this.shellId = ''; this.itemId = '';
        this.focusedEnemies.clear();
        this.cursorBeforeAll = 0;
        return true;
    }
    private revisionEntry(order: BattleTurnAction, actorId: string): string | undefined {
        if (this.page === 'commands') return battleOrderInfo(order).entry;
        if (this.page === 'ammo' && order.type === 'Attack') return order.shellId;
        if (this.page === 'items' && (order.type === 'Item' || order.type === 'UseOffensiveItem')) return order.itemId;
        if (this.selectingRepair && order.type === 'Skill' && order.skill === 'repair' && order.targetId)
            return 'ally:'+order.targetId;
        if (this.page === 'recipients' && order.type === 'Item' && this.itemId === order.itemId)
            return 'ally:'+(order.targetId ?? actorId);
        if (this.page === 'boarding' && order.type === 'SwapDrivers') return 'swap:'+order.otherId;
        if (this.page === 'auxiliary') {
            if (order.type === 'ChangeTravelMode' || order.type === 'SwapDrivers') return 'boarding';
            if (order.type === 'Skill') return order.skill+'-skill';
            if (order.type === 'Defend') return 'defend';
            if (order.type === 'Flee') return 'flee';
        }
    }
    /** Reopen the exact branch being edited. Other branches use normal combat preferences. */
    cursorForPage(snapshot: ReadonlyData<Snapshot>): number {
        const actorId = snapshot.battle?.activeMemberId ?? HERO;
        const order = this.roundChoices.get(actorId);
        if (order?.type === 'Attack' && this.page === 'targets' && order.weapon === this.weapon
            && (order.shellId ?? '') === this.shellId) return this.targetCursor(snapshot,order.targetId);
        if (order?.type === 'UseOffensiveItem' && this.page === 'targets' && order.itemId === this.itemId)
            return this.targetCursor(snapshot,order.targetId);
        const entry = order && this.revisionEntry(order,actorId);
        if (entry) {
            const index = this.view(snapshot,true).entries.findIndex(e=>e.id===entry && e.enabled);
            if (index >= 0) return index;
        }
        return this.initialCursor(snapshot);
    }
    private targetCursor(snapshot: ReadonlyData<Snapshot>, targetId: string): number {
        const target = snapshot.ecs.entities.find(e=>e.components.battleUnit?.unitId===targetId)?.components.battleUnit;
        const groups = enemyGroups(snapshot);
        const index = groups.findIndex(group=>group.definitionId===target?.definitionId);
        if (index < 0) return 0;
        const group = groups[index];
        if (group.unitIds.includes(targetId)) this.focusedEnemies.set(group.definitionId,targetId);
        if (this.currentScope(snapshot) === 'all') {
            this.cursorBeforeAll = index;
            return 0;
        }
        return index;
    }
    initialCursor(snapshot: ReadonlyData<Snapshot>): number {
        const last = this.lastAttacks.get(snapshot.battle?.activeMemberId ?? HERO);
        if (this.page === 'targets') {
            if (last) return this.targetCursor(snapshot,last.target);
            const shell = specialShell(this.shellId);
            if (!shell) return 0;
            const groups = enemyGroups(snapshot);
            const match = shell.target === 'group' ? groups.find(g=>g.unitIds.length>1)
                : groups.find(g=>(enemies[g.definitionId]?.bodyKind ?? 'organic') === shell.effectiveAgainst);
            return match ? this.targetCursor(snapshot,match.unitIds[0]) : 0;
        }
        if (this.page === 'recipients') return this.view(snapshot,true).entries.findIndex(e=>e.enabled);
        if (this.page === 'items') {
            const options = this.view(snapshot,true).entries;
            for (const effect of ['revivePerson','cureParalysis','extinguish','extinguishVehicle']) {
                const rescue = options.findIndex(e=>e.enabled && chapterSupply(e.id)?.effect===effect);
                if (rescue>=0) return rescue;
            }
            const remedy = options.findIndex(e=>e.preferred);
            return remedy>=0 ? remedy : Math.max(0,options.findIndex(e=>e.enabled && e.id!=='back'));
        }
        if (this.page !== 'commands' && this.page !== 'ammo') return 0;
        const {person,transport} = battleMember(snapshot);
        const tank = transport?.vehicle;
        if (!tank || person.driver?.mode!=='drive') return 0;
        const options = this.view(snapshot,true).entries;
        const previousShell = last?.shell && specialShell(last.shell);
        let remembered: string | undefined;
        if (previousShell) {
            if (!planVehicleShot(tank,'main',previousShell).error) remembered = this.page==='ammo' ? previousShell.id : 'ammo';
        } else if (this.page==='commands') remembered = last?.entry;
        const index = options.findIndex(e=>e.id===remembered && e.enabled);
        if (index>=0) return index;
        if (this.page==='commands') {
            const armed = options.findIndex(e=>e.enabled && vehicleWeapons.some(weapon=>weapon===e.id));
            if (armed>=0) return armed;
        }
        const reserve=reserveShot(tank,enemyGroups(snapshot));
        const fallback = this.page==='ammo' ? reserve?.shell.id ?? 'back' : reserve ? 'ammo' : 'auxiliary';
        return Math.max(0,options.findIndex(e=>e.id===fallback && e.enabled));
    }
    /** Replace an inspection with a target preview only. The next confirm issues the order. */
    aimFromIntel(snapshot: ReadonlyData<Snapshot>, targetId: string, shellId: string) {
        if (snapshot.battle?.phase!=='command') return;
        const {person,transport}=battleMember(snapshot);
        const car=transport?.vehicle;
        const group=enemyGroups(snapshot).find(g=>g.unitIds.includes(targetId));
        const shell=specialShell(shellId);
        if (!group || !car || person.driver?.mode!=='drive' || !shell ||
            shell.effectiveAgainst!==(enemies[group.definitionId]?.bodyKind ?? 'organic') ||
            planVehicleShot(car,'main',shell).error) return;
        this.itemId=this.target='';
        this.weapon='main';
        this.shellId=shell.id;
        this.page='targets';
        this.focusedEnemies.clear();
        this.cursorBeforeAll=0;
        return {commandCursor:vehicleWeapons.length,ammoCursor:chapterSpecialShells.indexOf(shell),
            targetCursor:this.targetCursor(snapshot,targetId)};
    }
    /** Use the same shot checks and ordering as the two parent menus. Cycling does
     * not visit either menu, so a numbered target survives a switch to group fire. */
    weaponChoices(snapshot: ReadonlyData<Snapshot>) {
        if (this.page!=='targets' || snapshot.battle?.phase!=='command' || this.weapon==='personal' || this.itemId) return;
        const {person,transport}=battleMember(snapshot);
        const car=transport?.vehicle;
        if (!car || person.driver?.mode!=='drive') return;
        const choices:AimWeapon[]=[];
        vehicleWeapons.forEach((weapon,commandCursor)=>{
            const shot=planVehicleShot(car,weapon);
            if (!shot.error) choices.push({weapon,commandCursor,label:shot.label,shellId:''});
        });
        chapterSpecialShells.forEach((shell,ammoCursor)=>{
            if (!planVehicleShot(car,'main',shell).error)
                choices.push({weapon:'main',commandCursor:vehicleWeapons.length,ammoCursor,label:shell.name,shellId:shell.id});
        });
        const index=choices.findIndex(item=>item.weapon===this.weapon && item.shellId===this.shellId);
        if (index<0 || choices.length<2) return;
        return {previous:choices[(index+choices.length-1)%choices.length],next:choices[(index+1)%choices.length]};
    }
    cycleWeapon(snapshot: ReadonlyData<Snapshot>, by: -1 | 1, cursor = 0): (AimWeapon & {targetCursor:number}) | undefined {
        const pair=this.weaponChoices(snapshot);
        if (!pair) return;
        if (this.currentScope(snapshot) !== 'all') this.cursorBeforeAll = cursor;
        const choice=by===-1 ? pair.previous : pair.next;
        this.weapon=choice.weapon;
        this.shellId=choice.shellId;
        return {...choice,targetCursor:this.currentScope(snapshot) === 'all' ? 0 : this.cursorBeforeAll};
    }
    private currentScope(snapshot: ReadonlyData<Snapshot>): AttackScope {
        const {person,transport} = battleMember(snapshot);
        return offensiveItem(this.itemId)?.scope ?? attackScope(this.weapon,this.shellId,person.actor?.weapon,transport?.vehicle);
    }
    private targetGroup(id: string, snapshot: ReadonlyData<Snapshot>): EnemyGroup | undefined {
        if (!id.startsWith('enemy:') || this.page !== 'targets') return;
        return enemyGroups(snapshot).find(entry => entry.unitIds[0] === id.slice(6));
    }
    private focusedIndex(group: EnemyGroup): number {
        return Math.max(0, group.unitIds.indexOf(this.focusedEnemies.get(group.definitionId) ?? ''));
    }
    cycleTarget(id: string, delta: -1 | 1, snapshot: ReadonlyData<Snapshot>): boolean {
        const group = this.targetGroup(id, snapshot);
        if (!group || group.unitIds.length < 2 || this.currentScope(snapshot) !== 'single') return false;
        const count = group.unitIds.length;
        this.focusedEnemies.set(group.definitionId, group.unitIds[(this.focusedIndex(group) + delta + count) % count]);
        return true;
    }
    targetForEntry(id: string, snapshot: ReadonlyData<Snapshot>): string {
        const group = this.targetGroup(id, snapshot);
        return group ? `enemy:${group.unitIds[this.focusedIndex(group)]}` : id;
    }
    targetPreview(id: string, snapshot: ReadonlyData<Snapshot>): { ids: readonly string[]; detail: string; canCycle: boolean; all?: true } | undefined {
        if (this.page === 'recipients' && id.startsWith('ally:'))
            return {ids:[id.slice(5)],detail:'',canCycle:false};
        const group = this.targetGroup(id, snapshot);
        if (!group) return;
        const scope = this.currentScope(snapshot);
        if (scope === 'all') return {ids:enemyGroups(snapshot).flatMap(g=>g.unitIds),detail:'',canCycle:false,all:true};
        const shell = specialShell(this.shellId);
        const body = enemies[group.definitionId]?.bodyKind ?? 'organic';
        const effect = shell?.effectiveAgainst
            ? (body==='organic' ? '生物' : '机械')+'　'+(body===shell.effectiveAgainst ? '适用附加效果' : '只承受基础伤害') : '';
        const index = this.focusedIndex(group);
        const canCycle = scope === 'single' && group.unitIds.length > 1;
        const selection = canCycle ? `目标 ${index + 1}/${group.unitIds.length}` : '';
        return { ids: scope === 'group' ? group.unitIds : [group.unitIds[index]], detail: [selection, effect].filter(Boolean).join('　'), canCycle };
    }
    view(snapshot: ReadonlyData<Snapshot>, ready: boolean): { heading: string; context: string; entries: BattleMenuEntry[] } {
        const { id, person: hero, transport, vehiclePending, name } = battleMember(snapshot);
        const tank = transport?.vehicle, position = hero.position!, parked = transport?.position;
        const driving = !!tank && hero.driver!.mode === 'drive';
        const inGreenhouseBattle = snapshot.battle?.sourceObjectId === pupaContract.objectId;
        const canBoard = !inGreenhouseBattle && !!parked && position.mapId === parked.mapId && position.x === parked.x && position.y === parked.y;
        const items = battleMemberInventory(snapshot,id);
        const groups = enemyGroups(snapshot);
        const shell = specialShell(this.shellId);
        const personalScope = personalWeaponTarget(hero.actor?.weapon);
        const entry = (id: string, label: string, enabled = true): BattleMenuEntry => ({ id, label, enabled: ready && enabled });
        const back = entry('back', '返回');
        const ammoHint = () => !tank ? '此队员未分配战车。' : !driving ? '请先上车。'
            : !tank.mainGun ? '未装主炮，无法发射特种弹。'
            : !mainGunReady(tank) ? '主炮已损坏，无法发射特种弹。'
            : !specialShellCount(tank) ? '特种弹仓已空，可在战车店补充。'
            : !tank.ammo ? '普通炮弹已用完，仍可发射特种弹。'
            : '每次消耗 1 发特种弹，不扣普通炮弹。';
        switch (this.page) {
            case 'ammo': {
                if (!tank) return { heading: '炮弹', context: ammoHint(), entries: [back] };
                return { heading: '炮弹', context: ammoHint(),
                entries: [...chapterSpecialShells.map(type => {
                    const shot = planVehicleShot(tank,'main',type);
                    return { ...entry(type.id, type.name+' ×'+shot.remaining, driving && !shot.error),
                        detail:type.detail, unavailable:driving ? shot.error : '请先上车。' };
                }), back] };
            }
            case 'loadout': {
                const actor = hero.actor!;
                const gear = `武器 ${chapterItems[actor.weapon || '']?.name || defaultPersonalEquipment.weapon.name}　防具 ${chapterItems[actor.armor || '']?.name || defaultPersonalEquipment.armor.name}。`;
                if (!this.allowEquipmentChanges)
                    return { heading: '个人装备', context: gear + '可在探索时更换装备。', entries: [back] };
                const options = battleEquipmentOptions(snapshot,id);
                const hint = options.length ? '换装后可继续选择本回合行动。' : '背包中没有可替换的个人装备。';
                return { heading: '个人装备', context: `${gear} 攻击 ${personalAttack(actor,hero.partyMember?.role)}　防御 ${personalDefense(actor)}。${hint}`,
                    entries: [...options.map(({preview,...option}) => ({ ...option, enabled: ready && option.enabled,
                        detail:preview ? gear+'\n'+preview : undefined })), back] };
            }
            case 'auxiliary': {
                const profession = hero.partyMember?.role;
                const repair = profession === 'mechanic' ? battleRepairChoices(snapshot,id) : undefined;
                const single = repair?.plans.length === 1 ? repair.plans[0] : undefined;
                const skills: BattleMenuEntry[] = repair ? [{
                    ...entry('repair-skill','紧急抢修',!!repair.plans.length), unavailable:repair.reason,
                    command:single ? { type:'Skill', skill:'repair', targetId:single.targetId } : undefined,
                }] : profession === 'fighter' ? [{
                    ...entry('protect-skill', '护卫', canProtect(snapshot,id)), unavailable:'需步战和可以护卫的队员。', command: { type:'Skill', skill:'protect' },
                }] : [];
                const context = repair
                    ? repair.reason ?? (single ? '回收废料 ×1　'+vehicleName(battleMember(snapshot,single.targetId).transport!.vehicle!)
                        +'　SP '+single.sp+' → '+(single.sp+single.amount) : '消耗回收废料 ×1，选择一辆战车抢修。')
                    : profession === 'fighter' ? '步战护卫可代替队友承受一次攻击，同时防御减伤。' : '';
                return { heading:'辅助指令', context,
                    entries: [entry('boarding','乘降'),entry('defend','防御'), ...skills,
                        {...entry('flee','逃跑',battleMayFlee(snapshot.battle)),unavailable:'特殊敌人，无法逃跑。'},back] };
            }
            case 'boarding': {
                const heading = name+' · 乘降';
                if (!tank || !driving && !canBoard) {
                    const reason = inGreenhouseBattle ? '温室内只能步战。'
                        : vehiclePending ? '归途还在验收，战后请找路边的回收工。'
                        : !transport ? '此队员未分配战车。' : '战车不在身边，无法上车。';
                    return { heading, context:reason, entries:[{...entry('board','上车',false),unavailable:reason},back] };
                }
                const actor=hero.actor!, role=hero.partyMember?.role, stats=actorAttributes(actor,role);
                const weapon=chapterItems[actor.weapon || '']?.name ?? defaultPersonalEquipment.weapon.name;
                const change=driving ? entry('disembark','下车') : entry('board','上车');
                const destination = driving ? '步战　HP '+actor.hp+'/'+actor.maxHp+'　战斗 Lv.'+stats.combatLevel
                    : vehicleName(tank)+'　SP '+tank.sp+'/'+tank.maxSp+(tank.mainGun ? '　普通弹 ×'+tank.ammo : '');
                change.detail = destination+'　耗 1 回合'+(!driving && !tank.sp ? '　装甲已耗尽' : '');
                const context=driving ? weapon+'　攻击 '+personalAttack(actor,role)+'　防御 '+personalDefense(actor)
                    + (stats.footBonus ? '　步战 +'+stats.footBonus+'%' : '')
                    : fieldMountedFirepower(tank,actor,role,'　','驾驶 Lv.'+stats.drivingLevel);
                const swaps = driving ? battleDriverSwaps(snapshot).map(command => {
                    const peer = battleMember(snapshot,command.otherId), other = peer.transport!.vehicle!;
                    const power = (car:typeof tank, person:typeof hero) => {
                        const shot = planVehicleShot(car,'main');
                        return shot.reason ?? mountedAttack(car,'main',person.actor!,person.partyMember?.role);
                    };
                    const detail = (driver:string,person:typeof hero,was:typeof tank,next:typeof tank) =>
                        driver+'→'+vehicleName(next)+'　SP '+next.sp+'　主炮 '+power(was,person)+'→'+power(next,person);
                    return {...entry('swap:'+peer.id,'换驾·'+peer.name),command,
                        detail:[detail(name,hero,tank,other),detail(peer.name,peer.person,other,tank),'双方各耗 1 回合，车上装备不变。'].join('\n')};
                }) : [];
                return {heading,context,entries:[change,...swaps,back]};
            }
            case 'items': {
                const stock = new Map<string,number>();
                for (const item of items) stock.set(item.templateId,(stock.get(item.templateId) ?? 0)+1);
                const supplies = chapterSupplies('battle').filter(supply=>stock.has(supply.id));
                const entries = supplies.map(supply=>{
                    const recipients = supplyRecipients(snapshot,supply);
                    const eligible = recipients.filter(target=>target.enabled);
                    const option = entry(supply.useId,supply.name,eligible.length>0);
                    option.count = stock.get(supply.id);
                    const target = eligible[0] ?? recipients[0];
                    option.detail = supply.name+'　'+(recipients.length === 1 ? target.detail
                        : eligible.length > 1 ? '可用于 '+eligible.length+(supplyTargetsVehicle(supply) ? ' 辆战车' : ' 名队员')
                        : eligible.length === 1 ? target.label+'　'+target.detail
                        : supplyTargetsVehicle(supply) ? '没有适用的战车'
                        : supply.effect==='revivePerson' ? '无人倒地'
                        : supply.effect==='extinguish' ? '无人着火'
                        : supply.effect==='cureParalysis' ? '无人麻痹' : '没有适用的队员');
                    if (!option.enabled) option.unavailable = option.detail;
                    if (option.enabled && (supply.effect==='cleansePerson' || supply.effect==='cleanseVehicle')) option.preferred = true;
                    return option;
                });
                for (const [templateId,count] of stock) {
                    const offensive = offensiveItem(templateId);
                    if (!offensive) continue;
                    const option = entry(templateId,offensive.name,groups.length>0);
                    option.count = count;
                    option.detail = offensiveItemDetail(templateId,driving && tank ? driverDefense(tank) : undefined);
                    entries.push(option);
                }
                const context = [
                    hero.battleUnit?.burn ? '灼伤每回合损失 '+hero.battleUnit.burn.damage+' HP。' : '',
                    hero.battleUnit?.vehicleBurn ? '车体着火，每回合损失 '+hero.battleUnit.vehicleBurn.damage+' SP。' : '',
                    hero.actor?.corrosion ? '人物酸蚀 '+hero.actor.corrosion+' 回合' : '',
                    driving && tank?.corrosion ? '战车酸蚀 '+tank.corrosion+' 回合' : '',
                    entries.some(option=>option.enabled) ? '' : '没有可用的战斗道具。'].filter(Boolean).join('\n');
                return { heading:'道具',context,entries:[...entries,back] };
            }
            case 'recipients': {
                if (this.selectingRepair) {
                    const {plans} = battleRepairChoices(snapshot,id);
                    const rows: BattleMenuEntry[] = plans.map(({targetId,sp,amount}) => {
                        const member = battleMember(snapshot,targetId);
                        const car = member.transport!.vehicle!;
                        return { ...entry('ally:'+targetId,vehicleName(car)+'　'+member.name),
                            detail:'SP '+sp+' → '+(sp+amount)+' / '+car.maxSp+'　恢复 '+amount+' SP'+handoverHint(snapshot,targetId),
                            command:{type:'Skill',skill:'repair',targetId} };
                    });
                    return { heading:'紧急抢修 · 选择战车', context:'消耗回收废料 ×1', entries:[...rows,back] };
                }
                const supply = chapterSupply(this.itemId)!;
                const rows = supplyRecipients(snapshot,supply).map(target => {
                    const detail = supply.name+'　'+target.detail;
                    return {...entry('ally:'+target.id,target.label,target.enabled),detail,unavailable:target.label+'　'+target.detail};
                });
                return {heading:supply.name+(supplyTargetsVehicle(supply) ? ' · 选择战车' : ' · 给谁用'),context:'',entries:[...rows,back]};
            }
            case 'targets': {
                const item = offensiveItem(this.itemId);
                const scope = item?.scope ?? attackScope(this.weapon,this.shellId,hero.actor?.weapon,tank);
                const weapon = item?.name ?? shell?.name ?? ({ main: '主炮', secondary: '副炮', special: 'S-E',
                    personal: chapterItems[hero.actor?.weapon || '']?.name ?? '个人武器' })[this.weapon];
                const shot = !item && tank && this.weapon !== 'personal' ? planVehicleShot(tank,this.weapon,shell) : undefined;
                const name = item?.name ?? shot?.name ?? chapterItems[hero.actor?.weapon || '']?.name ?? defaultPersonalEquipment.weapon.name;
                const cost = !shot ? '' : shot.remaining === undefined ? '不耗弹'
                    : shot.error ?? `${shot.remaining} → ${shot.remaining-1} 发`;
                const context = item ? offensiveItemDetail(item.id,driving && tank ? driverDefense(tank) : undefined) ?? '' : shell?.detail ?? '';
                const unavailable = item && !items.some(entry=>entry.templateId===item.id) ? '当前队员没有携带这件道具。' : shot?.error;
                const bounty = battleBounty(snapshot.battle?.bountyId,snapshot.battle?.sourceObjectId);
                const wanted = bounty && encounterTables[bounty.tableId][0].enemies[0];
                if (scope === 'all') {
                    const count = groups.reduce((total,g)=>total+g.unitIds.length,0);
                    const entries = count ? [{
                        ...entry(`enemy:${groups[0].unitIds[0]}`, `敌方全体 ×${count}`, !unavailable),
                        detail:[name,scopeLabel.all,cost].filter(Boolean).join('　'), unavailable,
                    },back] : [back];
                    return {heading:`${weapon} · 确认目标`,context,entries};
                }
                return { heading: `${weapon} · 选择${scope === 'group' ? '敌群' : '目标'}`,
                    context, entries: [...groups.map(g => ({
                        ...entry(`enemy:${g.unitIds[0]}`, `${g.name}×${g.unitIds.length}`, !unavailable),
                        ...(g.definitionId===wanted ? {status:'通缉'} : {}),
                        detail:[name,scope === 'group' ? '同组 '+g.unitIds.length+' 只' : scopeLabel.single,cost].filter(Boolean).join('　'),
                        unavailable,
                    })), back] };
            }
            case 'confirm': return { heading: this.confirmation === 'Defend' ? '防御 · 确认' : '逃跑 · 确认',
                context: this.confirmation === 'Defend' ? '本回合防御，减少受到的伤害。' : '尝试脱离战斗；失败时敌人仍会行动。',
                entries: [entry('confirm', this.confirmation === 'Defend' ? '确认防御' : '确认逃跑'), back] };
            default: {
                const battle = snapshot.battle;
                const previousId = battle && lastQueuedMember(battle);
                const undo: BattleMenuEntry[] = battle && previousId ? [{
                    ...entry('back', '重选 ' + battleMember(snapshot, previousId).name + '　X'),
                    command: { type: 'UndoOrder', actorId: id, previousId, round: battle.round },
                }] : [];
                const keeper = snapshot.ecs.entities.find(e => e.components.battleUnit?.definitionId === 'keeper' &&
                    e.components.battleUnit.hp > 0)?.components.battleUnit;
                const keeperHint = keeper?.keeperCharging ? '守门机已蓄力！可防御或用扰频弹中断。'
                    : keeper?.keeperCoreOpen ? '守门机进入第二阶段，重炮威力提高。'
                    : keeper?.guarding ? '守门机护板闭合，可用格斗家的步战攻击击开。' : '';
                const coalHint = groups.some(g => g.definitionId === 'furnace')
                    ? (snapshot.flags.COAL_VALVE ? '废水渠已泄压，喷火减弱。' : '进气孔亮起后的下一回合会喷火，可防御。')
                    : groups.some(g => g.definitionId === 'pupa') ? (snapshot.flags.COAL_SHADE
                        ? '遮光板挡住了直射光，反射外壳失效。' : '反射外壳闭合时伤害减半。可防御强光，趁开壳攻击。') : '';
                const gravelHint = groups.some(g => g.definitionId === 'cutter')
                    ? snapshot.flags.GRAVEL_POWER ? '分区已断电。拦车护板无法闭合，只剩单臂夹击。'
                        : '拦车护板会减半伤害。穿甲弹、钻壳弹可穿板，并在夹击前打断蓄力。'
                    : groups.some(g => g.definitionId === 'train')
                        ? snapshot.flags.GRAVEL_SUPPORT ? '分线闸已断开，调车机无法上轨。听到鸣笛先防御。'
                            : groups.some(g => g.definitionId === 'train_switcher')
                                ? '调车机增强车头冲撞。用副炮组攻清掉调车机，听到鸣笛可防御。'
                                : '调车机已被击破。车头鸣笛后会冲撞，可防御。'
                        : '';
                let dispatcherHint = '';
                if (battle && groups.some(g=>g.definitionId==='dispatcher')) {
                    const stage = dispatcherStage(battle.round+1);
                    dispatcherHint = stage===1
                        ? snapshot.flags.HUB_RELAY ? '继电器已断，车道锁失灵。注意较弱的轨道冲击。'
                            : '锁车道 · 被点名的驾驶员可防御，其余队员可以攻击。'
                        : stage===2 ? '调来空车 · 副炮或其他组攻可清理侧线。'
                            : snapshot.flags.HUB_RELAY ? '封回路 · 护板已失效，残余电流减弱。'
                                : '封回路 · 护板闭合时伤害减半，放电前可防御。';
                }
                const encounterHint = dispatcherHint || gravelHint || coalHint || (groups.some(g => g.definitionId === 'broodling') ? '幼虫拦在前面，母虫所受伤害减半。'
                    : groups.some(g => g.definitionId === 'rivets' && g.unitIds.length > 1)
                        ? '钉群列在一起，优先选能打同组的武器。'
                        : groups.some(g => g.definitionId === 'scythe') ? (snapshot.flags.FALLS_LURE
                            ? '吊索松垂，悬索镰的护甲接缝露出。' : '悬索镰借吊索摆向桥外时，炮击更容易落空。')
                        : groups.some(g => g.definitionId === 'echo') && snapshot.flags.TOWER_SILENT
                            ? '假信标已停，两台分身无法启动。'
                            : groups.some(g => g.definitionId === 'echo_decoy') && groups.some(g => g.definitionId === 'echo')
                                ? '分身的假信号干扰对真身的瞄准，组攻可以清理两台分身。' : '');
                const roleHint = !driving && hero.partyMember?.role === 'mechanic' ? '步战攻击机械关节可增加伤害。辅助中可紧急抢修。'
                    : !driving && hero.partyMember?.role === 'fighter' ? '步战攻击可击开敌人防护。辅助中可护卫队友。' : '';
                const stats=actorAttributes(hero.actor!,hero.partyMember?.role);
                const locked=driving && shortwaveLock(snapshot)?.id===id;
                const cannon = (weapon: Exclude<BattleWeapon,'personal'>): BattleMenuEntry => {
                    const shot = planVehicleShot(tank!,weapon);
                    const alternative = weapon==='main' && shot.reason==='无弹' && specialShellCount(tank!)
                        ? '可在「炮弹」中选特种弹。' : '';
                    const cost = shot.remaining === undefined ? '不耗弹' : `余弹 ${shot.remaining} 发`;
                    return { ...entry(weapon,shot.label,!shot.error), status:shot.reason ?? (locked?'被锁':undefined),
                        hint: shot.error ? undefined : locked ? '短波预警　开炮会被拦截，弹药保留。选「辅助 → 防御」。' : `${shot.name}　${scopeLabel[vehicleWeaponTarget(tank!,weapon)]}　${cost}　驾驶 +${stats.drivingBonus}%　攻击 ${mountedAttack(tank!,weapon,hero.actor!,hero.partyMember?.role)}`,
                        unavailable:shot.error && shot.error+alternative };
                };
                const stranded = driving && tank && !vehicleWeapons.some(w=>!planVehicleShot(tank,w).error)
                    && !(mainGunReady(tank) && specialShellCount(tank));
                const escapeHint = stranded ? '车载武器无法开火。选「乘降」下车作战。' : undefined;
                const encounter = !battle?.round && groups.length ? '敌方　' + groups.map(g => g.name + '×' + g.unitIds.length).join('　') : '';
                const firstFight = battle?.sourceObjectId === H07_EVENT && battle.round===0 && driving && tank
                    && !tank.secondaryGun && !planVehicleShot(tank,'main').error
                    ? items.some(item=>item.templateId==='item.repair') ? '主炮迎击。用「道具」补充装甲 SP。' : '主炮迎击。装甲 SP 会先抵挡伤害。'
                    : '';
                const issuer=battle?.partyIds ? name+(driving && tank ? ' · '+vehicleName(tank) : '')+' · ' : '';
                return { heading: issuer + (driving ? '战车指令' : '步战指令'), context: [encounter,firstFight,keeperHint,encounterHint,roleHint].filter(Boolean).join('\n'), entries: [
                    ...(driving && tank ? [...vehicleWeapons.map(cannon),{...entry('ammo','炮弹'),hint:locked?'锁车也会拦住特种弹。选「辅助 → 防御」。':ammoHint()}]
                        : [{...entry('attack',personalScope === 'group' ? '组攻' : personalScope === 'all' ? '全攻' : '攻击'),
                            hint:(chapterItems[hero.actor?.weapon || '']?.name ?? defaultPersonalEquipment.weapon.name)
                                + '　' + scopeLabel[personalScope] + (stats.footBonus ? '　步战 +'+stats.footBonus+'%' : '')
                                + '　攻击 '+personalAttack(hero.actor!,hero.partyMember?.role) + (hero.actor?.weapon === flareGun.id ? '　' + flareGun.detail : '')},
                            entry('loadout','装备')]),
                    entry('items','道具'), {...entry('auxiliary','辅助'),hint:escapeHint}, ...undo] };
            }
        }
    }
    choose(id: string, snapshot: ReadonlyData<Snapshot>, ready: boolean): BattleAction | null {
        let entryId = id;
        if (this.page === 'targets' && id.startsWith('enemy:')) {
            const groups = enemyGroups(snapshot);
            const group = groups.find(g => g.unitIds.includes(id.slice(6)));
            if (!group) return null;
            entryId = `enemy:${(this.currentScope(snapshot) === 'all' ? groups[0] : group).unitIds[0]}`;
        }
        const selected = this.view(snapshot, ready).entries.find(e => e.id === entryId && e.enabled);
        if (!selected) return null;
        const targetActor = (action: BattleAction): BattleAction =>
            snapshot.battle?.activeMemberId ? { ...action, actorId: snapshot.battle.activeMemberId } : action;
        if (selected.command) {
            if (selected.command.type === 'Skill' || selected.command.type === 'SwapDrivers') this.page = 'commands';
            return targetActor(selected.command);
        }
        if (id === 'back') {
            this.page = this.selectingRepair ? 'auxiliary'
                : this.page === 'recipients' || this.page === 'targets' && this.itemId ? 'items'
                : this.page === 'targets' && this.shellId ? 'ammo'
                : this.page === 'boarding' || this.page === 'confirm' ? 'auxiliary' : 'commands';
            this.shellId = ''; this.itemId = '';
            this.focusedEnemies.clear();
            this.cursorBeforeAll = 0;
            return null;
        }
        if (this.page === 'auxiliary' && id === 'repair-skill') {
            this.itemId = '';
            this.page = 'recipients';
            return null;
        }
        if (this.page === 'items') {
            if (offensiveItem(id)) {
                this.itemId = id; this.page = 'targets'; return null;
            }
            if ((snapshot.battle?.partyIds?.length ?? 1) > 1) {
                this.itemId = id; this.page = 'recipients'; return null;
            }
            this.page = 'commands'; return targetActor({type:'Item',itemId:id});
        }
        if (this.page === 'recipients') {
            const itemId = this.itemId;
            this.page = 'commands'; this.itemId = '';
            return targetActor({type:'Item',itemId,targetId:id.slice(5)});
        }
        if (this.page === 'ammo') { this.shellId = id; this.weapon = 'main'; this.page = 'targets'; return null; }
        if (id === 'items' || id === 'boarding' || id === 'auxiliary' || id === 'ammo' || id === 'loadout') this.page = id;
        else if (id === 'main' || id === 'secondary' || id === 'special' || id === 'attack') { this.weapon = id === 'attack' ? 'personal' : id; this.page = 'targets'; }
        else if (id === 'defend' || id === 'flee') { this.confirmation = id === 'defend' ? 'Defend' : 'Flee'; this.page = 'confirm'; }
        else {
            let action: BattleAction;
            if (id.startsWith('enemy:')) {
                this.target = id.slice(6);
                action = offensiveItem(this.itemId) ? { type:'UseOffensiveItem', itemId:this.itemId, targetId:this.target }
                    : { type: 'Attack', targetId: this.target, weapon: this.weapon, ...(this.shellId ? { shellId: this.shellId } : {}) };
                this.itemId = '';
                this.shellId = '';
                this.focusedEnemies.clear();
                this.cursorBeforeAll = 0;
            }
            else if (id === 'board' || id === 'disembark') action = { type: 'ChangeTravelMode', mode: id === 'board' ? 'drive' : 'walk' };
            else if (id === 'confirm') action = { type: this.confirmation };
            else return null;
            this.page = 'commands'; return targetActor(action);
        }
        return null;
    }
}
