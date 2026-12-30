import { dispatcherCarCount, enemyMove, keeperShotName } from '../../content/definitions/BattleDefinition';
import { shortwaveTuner } from '../../content/definitions/ChapterItems';
import { INVENTORY } from '../../simulation/contracts/Contracts';
import { inventoryOwner } from '../../simulation/InventoryOwnership';
import { vehicleName } from '../../simulation/systems/VehicleSystem';
import { driverAfterSwap } from '../../simulation/contracts/BattleContracts';
import type { BattleUnit } from '../../simulation/contracts/BattleContracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';

export interface EnemyGroup { definitionId: string; name: string; unitIds: string[]; }
export function enemyGroups(snapshot: ReadonlyData<Snapshot>): EnemyGroup[] {
    const groups: EnemyGroup[] = [];
    for (const entity of snapshot.ecs.entities) {
        const unit = entity.components.battleUnit;
        if (!unit || unit.battleId !== snapshot.battle?.id || unit.side !== 'enemy' || unit.hp <= 0) continue;
        let group = groups.find(g => g.definitionId === unit.definitionId);
        if (!group) { group = { definitionId: unit.definitionId, name: unit.name, unitIds: [] }; groups.push(group); }
        group.unitIds.push(unit.unitId);
    }
    return groups;
}

export function enemyLabel(group: EnemyGroup, id: string, all = false): string {
    const count = group.unitIds.length;
    if (count < 2) return group.name;
    return group.name + (all ? '×' + count : ' ' + (group.unitIds.indexOf(id) + 1) + '/' + count);
}

/** Only disclose the follow-up to a visible tell. Neither the log nor animation progress
 * is authoritative, and a different unit of the same species may have missed its turn. */
export function announcedAttack(unit: Readonly<BattleUnit>, round: number, snapshot?: ReadonlyData<Snapshot>): string | undefined {
    if (unit.side !== 'enemy' || unit.hp <= 0 || unit.disrupted || unit.sleepActions) return;
    if (unit.definitionId==='keeper') return unit.keeperCharging ? keeperShotName(unit.keeperCoreOpen) : undefined;
    if (!unit.telegraphed) return;
    const next = enemyMove(unit.definitionId,round+1,{bridgeDrained:snapshot?.flags.BRIDGE_DRAINED,
        fallsLured:snapshot?.flags.FALLS_LURE,towerSilent:snapshot?.flags.TOWER_SILENT,
        coalVented:snapshot?.flags.COAL_VALVE,coalShaded:snapshot?.flags.COAL_SHADE,
        gravelPowerCut:snapshot?.flags.GRAVEL_POWER,hubRelayCut:snapshot?.flags.HUB_RELAY,
        chainAvailable:unit.definitionId !== 'dispatcher' || !!unit.anchorTargetId});
    if (next.effect === 'summon') {
        if (unit.definitionId==='dispatcher') return `${next.name}（${dispatcherCarCount(snapshot?.flags.HUB_RELAY)} 辆）`;
        return next.name + '（' + (snapshot?.flags.WIND_STATION ? '一' : '两') + '只）';
    }
    if (next.effect === 'snare' && unit.anchorTargetId) {
        const driver = snapshot?.ecs.entities.find(({components}) => components.battleUnit?.unitId === unit.anchorTargetId);
        if (driver) {
            const name = driver.components.partyMember?.name ?? snapshot?.battle?.heroName ?? '主角';
            return `${next.name}（${name}的战车，可防御）`;
        }
    }
    if (next.effect !== 'guard' && next.effect !== 'aim') return next.name;
}

/** A receiver in any manned vehicle shares an existing lock with the convoy.
 * Never guess the target of a random shot or advance the battle RNG. */
export function shortwaveLock(s: ReadonlyData<Snapshot>) {
    const battle=s.battle;
    if (battle?.phase!=='command' || !battle.round) return;
    const signal=s.ecs.entities.find(({components:{battleUnit:u}})=>u?.battleId===battle.id &&
        u.anchorTargetId && (u.definitionId==='anchor' && !s.flags.SALT_CHAIN ||
            u.definitionId==='dispatcher' && !s.flags.HUB_RELAY) && announcedAttack(u,battle.round,s))?.components.battleUnit;
    if (!signal?.anchorTargetId) return;
    const crew=s.ecs.entities.map(e=>e.components).filter(u=>u.battleUnit?.battleId===battle.id &&
        u.battleUnit.side==='party' && u.actor && u.actor.hp>0 && u.driver?.mode==='drive');
    const cargo=s.ecs.entities.find(e=>e.components.identity?.persistentId===INVENTORY)?.components.inventory;
    if (!cargo?.items.some(i=>i.templateId===shortwaveTuner && crew.some(u=>u.driver!.vehicleId===inventoryOwner(i)))) return;
    const id=signal.anchorTargetId;
    const driver=crew.find(u=>u.battleUnit!.unitId===id);
    if (!driver) return;
    // Exchange orders resolve before the lock. The lock follows the named driver.
    const orders=battle.queuedActions;
    const swap=Object.values(orders??{}).find(o=>o.type==='SwapDrivers');
    const partner=driverAfterSwap(id,swap?.type==='SwapDrivers'?swap:undefined);
    const carId=crew.find(u=>u.battleUnit!.unitId===partner)?.driver?.vehicleId;
    const car=carId && s.ecs.entities.find(e=>e.components.identity?.persistentId===carId)?.components.vehicle;
    if (!car) return;
    const name=driver.partyMember?.name ?? battle.heroName ?? '主角';
    const effect=signal.definitionId==='anchor'?'锚链':'车道锁';
    const action=orders?.[id];
    const tip=partner!==id?'换驾后锁车':action?.type==='Defend'?'已选防御':action?.type==='Attack'?'开火会被拦'
        :action ? '未选防御' : driver.battleUnit?.paralysisTurns?'麻痹中':'辅助→防御';
    return {id,source:signal.unitId,effect,text:'短波　'+effect+' → '+name+'·'+vehicleName(car)+'　'+tip};
}

export function battleWarnings(s: ReadonlyData<Snapshot>): string[] {
    const battle = s.battle;
    if (battle?.phase !== 'command') return [];
    const lines:string[] = [];
    const lock=shortwaveLock(s);
    for (const group of enemyGroups(s)) {
        const attacks = new Map<string,string[]>();
        for (const {components:{battleUnit:unit}} of s.ecs.entities) {
            if (!unit || unit.battleId !== battle.id || !group.unitIds.includes(unit.unitId)) continue;
            if (lock?.source===unit.unitId) {
                lines.push(lock.text);
                continue;
            }
            const name = announcedAttack(unit,battle.round,s);
            if (name) {
                const ids = attacks.get(name) ?? [];
                ids.push(unit.unitId);
                attacks.set(name,ids);
            }
        }
        for (const [attack,ids] of attacks) {
            const source = ids.length===group.unitIds.length ? enemyLabel(group,ids[0],true)
                : ids.map(id=>enemyLabel(group,id)).join('、');
            lines.push(source+'将使出'+attack);
        }
    }
    return lines;
}
