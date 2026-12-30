import { contains, encounterRulesAt, isEncounterSafe } from '../../content/definitions/MapDefinition';
import type { MapDefinition, Point } from '../../content/definitions/MapDefinition';
import { hunterRoadSafe } from '../../simulation/HunterStart';

/** Read-only feedback for the same location/flags used by the encounter system. */
export function encounterStatus(map: MapDefinition, point: Point, flags: Readonly<Record<string, boolean>>,
    distance: number, grace: number): string {
    if (!map.encounterRules || !map.encounterZones.some(zone => zone.enabled)) return '安全区域 · 不会遇敌';
    if (hunterRoadSafe(map, point, flags)) return '巡逻主路 · 暂无随机遇敌';
    if (isEncounterSafe(map, point)) return '特殊安全区 · 不会遇敌';
    const zone = map.encounterZones.find(zone => zone.enabled && (!zone.unlockFlag || flags[zone.unlockFlag]) && contains(zone, point));
    if (!zone) return '当前区域尚未开放随机遇敌';
    if (grace > 0) return `战后保护 · 剩余 ${grace} 步`;
    const rules = encounterRulesAt(map, point, zone)!;
    return distance < rules.minSteps ? `随机遇怪 · ${distance}/${rules.minSteps} 步后开始判定`
        : `随机遇怪 · 已行走 ${distance} 步${rules.maxSteps ? `，最迟 ${rules.maxSteps} 步遇敌` : ''}`;
}
