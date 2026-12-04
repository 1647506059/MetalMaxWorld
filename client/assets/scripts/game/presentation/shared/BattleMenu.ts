import { HERO, TANK, INVENTORY } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { BattleAction, BattleWeapon } from '../../simulation/contracts/BattleContracts';
import { chapterItems, chapterSupplies, supplyEffectText } from '../../content/definitions/ChapterItems';
import { mainGunReady, planSupply, vehicleAmmoCapacity } from '../../simulation/systems/VehicleSystem';

export interface BattleMenuEntry { id: string; label: string; enabled: boolean; }
function enemyGroups(snapshot: ReadonlyData<Snapshot>): Array<{ definitionId: string; name: string; unitIds: string[] }> {
    const groups: Array<{ definitionId: string; name: string; unitIds: string[] }> = [];
    for (const entity of snapshot.ecs.entities) {
        const unit = entity.components.battleUnit;
        if (!unit || unit.battleId !== snapshot.battle?.id || unit.side !== 'enemy' || unit.hp <= 0) continue;
        let group = groups.find(g => g.definitionId === unit.definitionId);
        if (!group) { group = { definitionId: unit.definitionId, name: unit.name, unitIds: [] }; groups.push(group); }
        group.unitIds.push(unit.unitId);
    }
    return groups;
}
/** Presentation state only. Opening or cancelling a menu never spends a turn. */
export class BattleMenu {
    page: 'commands' | 'weapons' | 'items' | 'boarding' | 'targets' | 'confirm' = 'commands';
    target = '';
    private battleId = '';
    private weapon: BattleWeapon = 'main';
    private confirmation: 'Defend' | 'Flee' = 'Defend';
    observe(snapshot: ReadonlyData<Snapshot>): void {
        const id = snapshot.battle?.id || '';
        if (id !== this.battleId) { this.battleId = id; this.page = 'commands'; this.target = ''; }
    }
    view(snapshot: ReadonlyData<Snapshot>, ready: boolean): { heading: string; context: string; entries: BattleMenuEntry[] } {
        const hero = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const vehicle = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === TANK)!.components;
        const tank = vehicle.vehicle!, position = hero.position!, parked = vehicle.position!;
        const driving = hero.driver!.mode === 'drive';
        const canBoard = position.mapId === parked.mapId && position.x === parked.x && position.y === parked.y;
        const items = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!.items;
        const groups = enemyGroups(snapshot);
        const entry = (id: string, label: string, enabled = true): BattleMenuEntry => ({ id, label, enabled: ready && enabled });
        const back = entry('back', '返回');
        switch (this.page) {
            case 'weapons': return { heading: '攻击 · 选择武器', context: driving
                ? `${chapterItems[tank.mainGun || '']?.name || '主炮'}${mainGunReady(tank) ? ` ${tank.ammo}/${vehicleAmmoCapacity(tank)}发` : '已损坏'}　副炮${tank.secondaryGun ? '已装备' : '未装备'}　S-E${tank.special ? ` ${tank.specialAmmo || 0}发` : '未装备'}`
                : '选择个人武器，再指定攻击目标。', entries: driving ? [
                    entry('main', '主炮', !!tank.mainGun && mainGunReady(tank) && tank.ammo > 0), entry('secondary', chapterItems[tank.secondaryGun || '']?.name || '副炮', !!tank.secondaryGun),
                    entry('special', 'S-E', !!tank.special && (tank.specialAmmo || 0) > 0), back] : [entry('personal', '个人武器'), back] };
            case 'boarding': return { heading: '乘降 · 选择行动',
                context: driving ? '下车占用一回合，之后由人物承受攻击。' : canBoard ? '上车占用一回合，之后由战车装甲抵挡攻击。' : '战车不在身边，无法上车。',
                entries: [driving ? entry('disembark', '下车') : entry('board', '上车', canBoard), back] };
            case 'items': {
                const supplies = chapterSupplies('battle');
                return { heading: '道具 · 选择物品',
                    context: supplies.map(supply => supply.name + supplyEffectText(supply)).join('，'),
                    entries: [...supplies.map(supply => entry(supply.useId, supply.name, items.some(i => i.templateId === supply.id) &&
                        !planSupply(supply, 'battle', hero.actor!, tank, { driving, atVehicle: driving }).error)), back] };
            }
            case 'targets': return { heading: `${({ main: '主炮', secondary: '副炮', special: 'S-E', personal: '个人武器' })[this.weapon]} · 选择目标`,
                context: groups.map(g => `${g.name}×${g.unitIds.length}`).join('　　'), entries: [
                    ...groups.map(g => entry(`enemy:${g.unitIds[0]}`, `${g.name}×${g.unitIds.length}`)), back] };
            case 'confirm': return { heading: this.confirmation === 'Defend' ? '防御 · 确认' : '逃跑 · 确认',
                context: this.confirmation === 'Defend' ? '本回合防御，减少受到的伤害。' : '尝试脱离战斗；失败时敌人仍会行动。',
                entries: [entry('confirm', this.confirmation === 'Defend' ? '确认防御' : '确认逃跑'), back] };
            default: return { heading: '战斗指令', context: '', entries: [entry('attack', '攻击'), entry('items', '道具'), entry('defend', '防御'), entry('flee', '逃跑'), entry('boarding', '乘降')] };
        }
    }
    choose(id: string, snapshot: ReadonlyData<Snapshot>, ready: boolean): BattleAction | null {
        const group = this.page === 'targets' && id.startsWith('enemy:')
            ? enemyGroups(snapshot).find(g => g.unitIds.includes(id.slice(6))) : undefined;
        const entryId = group ? `enemy:${group.unitIds[0]}` : id;
        if (!this.view(snapshot, ready).entries.some(e => e.id === entryId && e.enabled)) return null;
        if (id === 'back') { this.page = this.page === 'targets' ? 'weapons' : 'commands'; return null; }
        if (this.page === 'items') { this.page = 'commands'; return { type: 'Item', itemId: id }; }
        if (id === 'attack') this.page = 'weapons';
        else if (id === 'items') this.page = 'items';
        else if (id === 'boarding') this.page = 'boarding';
        else if (id === 'main' || id === 'secondary' || id === 'special' || id === 'personal') { this.weapon = id; this.page = 'targets'; }
        else if (id === 'defend' || id === 'flee') { this.confirmation = id === 'defend' ? 'Defend' : 'Flee'; this.page = 'confirm'; }
        else {
            let action: BattleAction;
            if (id.startsWith('enemy:')) { this.target = id.slice(6); action = { type: 'Attack', targetId: this.target, weapon: this.weapon }; }
            else if (id === 'board' || id === 'disembark') action = { type: 'ChangeTravelMode', mode: id === 'board' ? 'drive' : 'walk' };
            else if (id === 'confirm') action = { type: this.confirmation };
            else return null;
            this.page = 'commands'; return action;
        }
        return null;
    }
}
