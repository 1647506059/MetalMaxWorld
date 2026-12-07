import { HERO, INVENTORY } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { BattleAction, BattleEquipmentAction, BattleWeapon } from '../../simulation/contracts/BattleContracts';
import { battleEquipmentOptions } from '../../simulation/ChapterServices';
import { canUseInventoryItem } from '../../simulation/InventoryOwnership';
import { enemies } from '../../content/definitions/BattleDefinition';
import { chapterItems, chapterSpecialShells, chapterSupplies, defaultPersonalEquipment, specialShell, specialShellCapacity,
    specialShellCount, supplyEffectText, personalWeaponTarget } from '../../content/definitions/ChapterItems';
import { mainGunReady, personalAttack, personalDefense, planSupply, vehicleAmmoCapacity, vehiclePartReady,
    vehicleSpecialAmmoCapacity } from '../../simulation/systems/VehicleSystem';

export interface BattleMenuEntry { id: string; label: string; enabled: boolean; command?: BattleEquipmentAction; }
export function battleMember(snapshot: ReadonlyData<Snapshot>, id = snapshot.battle?.activeMemberId ?? HERO) {
    const person = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === id)!.components;
    const transport = person.driver?.vehicleId ? snapshot.ecs.entities.find(e => e.components.identity?.persistentId === person.driver?.vehicleId)?.components : undefined;
    return { id, person, transport, name: person.partyMember?.name ?? snapshot.heroName ?? '主角' };
}
export function battleMemberInventory(snapshot: ReadonlyData<Snapshot>, id = snapshot.battle?.activeMemberId ?? HERO) {
    const {person} = battleMember(snapshot,id);
    const driver = person.driver;
    const items = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === INVENTORY)!.components.inventory!.items;
    return items.filter(item => canUseInventoryItem(item,id,driver?.mode==='drive' ? driver.vehicleId : undefined));
}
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
    page: 'commands' | 'items' | 'auxiliary' | 'boarding' | 'targets' | 'confirm' | 'ammo' | 'loadout' = 'commands';
    target = '';
    private battleId = '';
    private weapon: BattleWeapon = 'main';
    private shellId = '';
    private confirmation: 'Defend' | 'Flee' = 'Defend';
    constructor(private readonly allowEquipmentChanges = false) {}
    observe(snapshot: ReadonlyData<Snapshot>): boolean {
        const id = snapshot.battle ? snapshot.battle.id + ':' + (snapshot.battle.activeMemberId ?? HERO) : '';
        if (id === this.battleId) return false;
        this.battleId = id; this.page = 'commands'; this.target = ''; this.shellId = '';
        return true;
    }
    view(snapshot: ReadonlyData<Snapshot>, ready: boolean): { heading: string; context: string; entries: BattleMenuEntry[] } {
        const { id, person: hero, transport, name } = battleMember(snapshot);
        const tank = transport?.vehicle, position = hero.position!, parked = transport?.position;
        const driving = !!tank && hero.driver!.mode === 'drive';
        const canBoard = !!parked && position.mapId === parked.mapId && position.x === parked.x && position.y === parked.y;
        const items = battleMemberInventory(snapshot,id);
        const groups = enemyGroups(snapshot);
        const shell = specialShell(this.shellId);
        const personalGroup = personalWeaponTarget(hero.actor?.weapon) === 'group';
        const entry = (id: string, label: string, enabled = true): BattleMenuEntry => ({ id, label, enabled: ready && enabled });
        const back = entry('back', '返回');
        switch (this.page) {
            case 'ammo': {
                if (!tank) return { heading: '炮弹', context: '此队员未分配战车。', entries: [back] };
                const count = specialShellCount(tank);
                const readyToFire = driving && !!tank.mainGun && mainGunReady(tank);
                return { heading: '炮弹', context:
                    `主炮 ${tank.ammo}/${vehicleAmmoCapacity(tank)}发${mainGunReady(tank) ? '' : '（已损坏）'}　S-E ${tank.special ? `${tank.specialAmmo ?? 0}/${vehicleSpecialAmmoCapacity(tank)}发` : '未装备'}　特种弹仓 ${count}/${specialShellCapacity(tank)}发。${count ? '用主炮发射特种弹。' : '暂无可用的特殊炮弹。'}`,
                entries: [...chapterSpecialShells.map(type => entry(type.id, `${type.name} ×${tank.loadedShells?.[type.id] ?? 0}`,
                    readyToFire && (tank.loadedShells?.[type.id] ?? 0) > 0)), back] };
            }
            case 'loadout': {
                const actor = hero.actor!;
                const gear = `武器 ${chapterItems[actor.weapon || '']?.name || defaultPersonalEquipment.weapon.name}　防具 ${chapterItems[actor.armor || '']?.name || defaultPersonalEquipment.armor.name}。`;
                if (!this.allowEquipmentChanges)
                    return { heading: '个人装备', context: gear + '可在探索时更换装备。', entries: [back] };
                const options = battleEquipmentOptions(snapshot,id);
                const hint = options.length ? '换装后可继续选择本回合行动。' : '背包中没有可替换的个人装备。';
                return { heading: '个人装备', context: `${gear} 攻击 ${personalAttack(actor)}　防御 ${personalDefense(actor)}。${hint}`,
                    entries: [...options.map(option => ({ ...option, enabled: ready && option.enabled })), back] };
            }
            case 'auxiliary': return { heading: '辅助指令', context: '演出速度、音效和闪烁可在战场上方设置。',
                entries: [entry('boarding', '乘降'), entry('defend', '防御'), entry('flee', '逃跑'), back] };
            case 'boarding': return { heading: '乘降 · 选择行动',
                context: driving ? '下车占用一回合，之后由人物承受攻击。' : canBoard ? '上车占用一回合，之后由战车装甲抵挡攻击。' : '战车不在身边，无法上车。',
                entries: [driving ? entry('disembark', '下车') : entry('board', '上车', canBoard), back] };
            case 'items': {
                const supplies = chapterSupplies('battle');
                const acid = [hero.actor?.corrosion ? '人物酸蚀 ' + hero.actor.corrosion + '回合' : '',
                    tank?.corrosion ? '战车酸蚀 ' + tank.corrosion + '回合' : ''].filter(Boolean).join('　');
                return { heading: '道具 · 选择物品',
                    context: acid || supplies.map(supply => supply.name + supplyEffectText(supply)).join('，'),
                    entries: [...supplies.map(supply => entry(supply.useId, supply.name,
                        items.some(i => i.templateId === supply.id) &&
                        !planSupply(supply, 'battle', hero.actor!, tank, { driving, atVehicle: driving }).error)), back] };
            }
            case 'targets': {
                const group = shell?.target === 'group' || this.weapon === 'personal' && personalGroup;
                const weapon = shell?.name ?? ({ main: '主炮', secondary: '副炮', special: 'S-E',
                    personal: chapterItems[hero.actor?.weapon || '']?.name ?? '个人武器' })[this.weapon];
                return { heading: `${weapon} · 选择${group ? '敌群' : '目标'}`,
                context: shell?.detail ?? (group ? '攻击所选敌种的所有存活目标。' : groups.map(g => `${g.name}×${g.unitIds.length}`).join('　　')), entries: [
                    ...groups.map(g => {
                        const body = enemies[g.definitionId]?.bodyKind ?? 'organic';
                        const status = shell?.effectiveAgainst ? (body === shell.effectiveAgainst ? ' · 附加效果适用' : ' · 基础伤害') : '';
                        return entry(`enemy:${g.unitIds[0]}`, `${g.name}×${g.unitIds.length}${status}`);
                    }), back] };
            }
            case 'confirm': return { heading: this.confirmation === 'Defend' ? '防御 · 确认' : '逃跑 · 确认',
                context: this.confirmation === 'Defend' ? '本回合防御，减少受到的伤害。' : '尝试脱离战斗；失败时敌人仍会行动。',
                entries: [entry('confirm', this.confirmation === 'Defend' ? '确认防御' : '确认逃跑'), back] };
            default: return { heading: (snapshot.battle?.partyIds ? name + ' · ' : '') + (driving ? '战车指令' : '步战指令'), context: '', entries: [
                ...(driving && tank ? [entry('main', '主炮', !!tank.mainGun && mainGunReady(tank) && tank.ammo > 0),
                    entry('secondary', '副炮', !!tank.secondaryGun && vehiclePartReady(tank, 'secondaryGun')),
                    entry('special', 'S-E', !!tank.special && vehiclePartReady(tank, 'special') && (tank.specialAmmo || 0) > 0), entry('ammo', '炮弹')]
                    : [entry('attack', personalGroup ? '组攻' : '攻击'), entry('loadout', '装备')]), entry('items', '道具'), entry('auxiliary', '辅助')] };
        }
    }
    choose(id: string, snapshot: ReadonlyData<Snapshot>, ready: boolean): BattleAction | null {
        const group = this.page === 'targets' && id.startsWith('enemy:')
            ? enemyGroups(snapshot).find(g => g.unitIds.includes(id.slice(6))) : undefined;
        const entryId = group ? `enemy:${group.unitIds[0]}` : id;
        const selected = this.view(snapshot, ready).entries.find(e => e.id === entryId && e.enabled);
        if (!selected) return null;
        const targetActor = (action: BattleAction): BattleAction =>
            snapshot.battle?.activeMemberId ? { ...action, actorId: snapshot.battle.activeMemberId } : action;
        if (selected.command) return targetActor(selected.command);
        if (id === 'back') {
            this.page = this.page === 'targets' && this.shellId ? 'ammo'
                : this.page === 'boarding' || this.page === 'confirm' ? 'auxiliary' : 'commands';
            this.shellId = '';
            return null;
        }
        if (this.page === 'items') { this.page = 'commands'; return targetActor({ type: 'Item', itemId: id }); }
        if (this.page === 'ammo') { this.shellId = id; this.weapon = 'main'; this.page = 'targets'; return null; }
        if (id === 'items' || id === 'boarding' || id === 'auxiliary' || id === 'ammo' || id === 'loadout') this.page = id;
        else if (id === 'main' || id === 'secondary' || id === 'special' || id === 'attack') { this.weapon = id === 'attack' ? 'personal' : id; this.page = 'targets'; }
        else if (id === 'defend' || id === 'flee') { this.confirmation = id === 'defend' ? 'Defend' : 'Flee'; this.page = 'confirm'; }
        else {
            let action: BattleAction;
            if (id.startsWith('enemy:')) {
                this.target = id.slice(6);
                action = { type: 'Attack', targetId: this.target, weapon: this.weapon, ...(this.shellId ? { shellId: this.shellId } : {}) };
                this.shellId = '';
            }
            else if (id === 'board' || id === 'disembark') action = { type: 'ChangeTravelMode', mode: id === 'board' ? 'drive' : 'walk' };
            else if (id === 'confirm') action = { type: this.confirmation };
            else return null;
            this.page = 'commands'; return targetActor(action);
        }
        return null;
    }
}
