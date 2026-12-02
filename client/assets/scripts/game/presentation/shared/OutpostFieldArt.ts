import type { Bounds, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { FieldDressing, FieldTheme } from './FieldArtTypes';

const expansion = 'landmark.r01.expansion.';
const caravan = expansion + 'merchant_camp_172_49';
const scrapyard = 'landmark.r01.scrapyard';
const southVillage = 'landmark.r01.south_village';
const abandonedHamlet = 'landmark.r01.abandoned_hamlet';

const woodland = { panel:'#232a21', line:'#61704b', accent:'#d6cd8b' };
const dryland = { panel:'#2d291e', line:'#836d4b', accent:'#edc489' };
const salvage = { panel:'#2a2820', line:'#796b55', accent:'#e5b77c' };

interface Station {
    width: number;
    height: number;
    colors: typeof woodland;
}

const stations: Readonly<Record<string, Station>> = {
    'village_-25_-46': { width:5, height:4, colors:woodland },
    'ruin_16_-25': { width:4, height:3, colors:woodland },
    'ruin_199_41': { width:5, height:3, colors:dryland },
    'village_142_65': { width:5, height:3, colors:woodland },
    'ruin_-39_155': { width:5, height:3, colors:woodland },
    'ruin_82_154': { width:4, height:3, colors:dryland },
    'village_114_157': { width:5, height:4, colors:dryland },
};

function distance(point: Point, bounds: Bounds): number {
    return Math.max(bounds.x-point.x, point.x-(bounds.x+bounds.width-1), 0)
        + Math.max(bounds.y-point.y, point.y-(bounds.y+bounds.height-1), 0);
}

function themeAt(map: MapDefinition, site: MapObject, point: Point, cutoff: number) {
    const localId = site.id.startsWith(expansion) ? site.id.slice(expansion.length) : '';
    const station = stations[localId];
    let area: string;
    let title = site.label;
    let colors = woodland;
    let footprint: Bounds | undefined;
    let approach: Bounds | undefined;

    // Expanded sites export their west approach as the interaction point. The built site starts two tiles east and north.
    const compound = (width: number, height: number): Bounds => ({ x:site.x+2, y:site.y-2, width, height });
    if (site.id === caravan) {
        area = '营地';
        colors = dryland;
        footprint = compound(8,6);
        approach = { x:site.x-2, y:site.y-1, width:6, height:7 };
    } else if (site.id === scrapyard) {
        area = title = '回收场';
        colors = salvage;
        footprint = map.encounterZones.find(zone => zone.id === 'zone.r01.scrapyard');
    } else if (station) {
        area = '驿站';
        colors = station.colors;
        footprint = compound(station.width,station.height);
    } else if (site.fieldAction === 'rest') {
        area = '村落';
        if (site.id === southVillage) {
            title = '南岸村落';
            approach = { x:site.x+site.width, y:site.y-1, width:3, height:3 };
        } else if (localId) {
            footprint = compound(3,2);
            if (localId === 'village_198_150') colors = dryland;
        }
    } else if (site.fieldAction === 'foot-cache') {
        area = '补给点';
        colors = salvage;
    } else if (site.fieldAction === 'salvage') {
        colors = salvage;
        if (localId.startsWith('lumberyard_')) {
            area = '伐木场';
            colors = woodland;
            footprint = compound(6,4);
        } else if (localId.startsWith('factory_')) {
            area = site.id.endsWith('_157_99') ? '回收站' : '废厂';
            footprint = compound(4,2);
        } else {
            area = site.id === abandonedHamlet ? '废村' : '遗址';
            if (localId) footprint = compound(2,2);
            else if (site.id === abandonedHamlet) footprint = { x:site.x+1, y:site.y-1, width:2, height:2 };
        }
    } else {
        return undefined;
    }

    const range = Math.min(distance(point,site), footprint ? distance(point,footprint) : Infinity,
        approach ? distance(point,approach) : Infinity);
    if (range >= cutoff) return undefined;
    const theme: FieldTheme = { kind:'outpost', area, title, ...colors };
    return { range, theme };
}

export function outpostFieldTheme(map: MapDefinition, point: Point): FieldTheme | undefined {
    if (map.id !== 'r01_world') return undefined;
    let nearest = 3;
    let theme: FieldTheme | undefined;
    for (const site of map.objects) {
        const match = themeAt(map,site,point,nearest);
        if (!match) continue;
        nearest = match.range;
        theme = match.theme;
        if (nearest === 0) break;
    }
    return theme;
}

export function outpostFieldDressing(_map: MapDefinition): readonly FieldDressing[] {
    return [];
}
