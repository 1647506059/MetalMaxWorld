import type { MapDefinition, Point } from '../../content/definitions/MapDefinition';
import type { FieldTheme } from './FieldArtTypes';
import { FC_MAP_CELL_PIXELS, MAP_PIXEL_SCALE } from './MapScale';

const laboratory: FieldTheme = {kind:'factory', area:'设施', panel:'#252b24', line:'#697259', accent:'#d9bb7c'};
const assemblyFloor: FieldTheme = {kind:'factory', area:'工厂', panel:'#2b2b21', line:'#756a4d', accent:'#e2bc73'};
export const factoryLandingRise = 11 * MAP_PIXEL_SCALE;

export function factoryFieldTheme(mapId: string): FieldTheme | undefined {
    if (mapId === 'r01_lab') return laboratory;
    if (mapId === 'r01_factory' || mapId === 'r01_hidden_garage') return assemblyFloor;
    return undefined;
}

/** Follow the deck assembled in build_chapter_interiors.py without moving the collision anchor. */
export function factoryRampOffset(map: MapDefinition, point: Point): number {
    if (map.id !== 'r01_factory') return 0;
    const exit = map.portals.find(portal => portal.id === 'portal.r01.surface');
    if (!exit) return 0;
    const across = Math.max(0, Math.min(1, 2 - Math.abs(point.y - exit.y)));
    const along = (point.x - exit.x + .5) * FC_MAP_CELL_PIXELS;
    const rise = Math.max(0, Math.min(1, (along + 28) / 38));
    return -Math.round(factoryLandingRise * rise * across) || 0;
}
