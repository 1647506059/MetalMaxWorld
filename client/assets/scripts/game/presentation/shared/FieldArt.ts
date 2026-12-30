import type { Bounds, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import { fieldContainer } from '../../content/definitions/MapDefinition';
import { inspectionImageKey } from '../../simulation/ChapterDialogue';
import { isFieldPerson } from './FieldGuide';
import type { FieldDressing, FieldTheme } from './FieldArtTypes';
import { factoryFieldTheme } from './FactoryFieldArt';
import { outpostFieldDressing, outpostFieldTheme } from './OutpostFieldArt';
import { townFieldTheme } from './TownFieldArt';

export const OPEN_CHEST_GID = 874;
/** Already loaded town-atlas cells for containers on the factory and road maps. */
export function supplyChestGid(site: Pick<MapObject,'id' | 'fieldAction' | 'flag' | 'buried'>,
    flags: Readonly<Record<string, boolean>>): number | undefined {
    if (site.fieldAction === 'chest') return;
    const kind = fieldContainer(site);
    if (kind) return flags[site.flag ?? site.id] ? OPEN_CHEST_GID : kind === 'cabinet' ? 773 : 783;
}
const CLOSED_CHEST_GIDS = new Set([571, 773, 783]);

export function isChestTile(layer: string, gid: number): boolean {
    return (layer === 'Structures' || layer === 'Decor') && CLOSED_CHEST_GIDS.has(gid);
}

/** The field atlases use 16 columns and a one-pixel gutter on each edge. */
export function fieldAtlasRect(id: number) {
    return { x: 1 + id % 16 * 34, y: 1 + Math.floor(id / 16) * 34, w: 32, h: 32 };
}

export const worldFieldTheme: FieldTheme = {
    kind: 'world', area: '锈河地区', panel: '#202b22', line: '#53634a', accent: '#c7d59d',
};
export const fieldInk = '#080c16';
export const fieldText = '#f6f6ed';
export const commandColors = { panel: fieldInk, line: '#c7d5e6', accent: '#ffcf69' };

export function fieldTheme(map: MapDefinition, point: Point): FieldTheme {
    const inside = map.parentTownId && townFieldTheme(map.parentTownId);
    if (inside) return {...inside,area:'室内'};
    return townFieldTheme(map.id) || factoryFieldTheme(map.id) || outpostFieldTheme(map,point) || worldFieldTheme;
}

export function fieldDressing(map: MapDefinition): readonly FieldDressing[] {
    return outpostFieldDressing(map);
}

export interface FieldSign {
    title?: string;
    imageKey?: string;
}

export function fieldSign(map: MapDefinition, object: Pick<MapObject, 'id' | 'pickup' | 'fieldAction' | 'label' | 'resident' | 'x' | 'y'>): FieldSign {
    if (isFieldPerson(map, object)) return {};
    if (object.pickup) return { imageKey: inspectionImageKey(map.id, object) };
    return { title: object.label };
}

export function fieldSignLayout(sign: FieldSign) {
    const imageSize = sign.imageKey ? sign.title ? 28 : 32 : 0;
    const titleWidth = sign.title ? 16 + Array.from(sign.title).reduce((width, glyph) =>
        width + (glyph.charCodeAt(0) < 128 ? 8 : 14), 0) : 0;
    return { width: titleWidth + (imageSize ? imageSize + 4 : 0), height: imageSize ? imageSize + 4 : 20,
        imageSize, textOffset: imageSize ? (imageSize + 4) / 2 : 0 };
}

export function paintFieldSign(sign: FieldSign, theme: FieldTheme, box: Bounds, selected: boolean,
    paint: (color: string, x: number, y: number, w: number, h: number) => void): void {
    const {x,y,width:w,height:h} = box;
    paint(fieldInk,x+2,y+2,w,h);
    paint(selected ? theme.accent : theme.line,x,y,w,h);
    const border = selected ? 2 : 1;
    paint(sign.title ? theme.panel : fieldInk,x+border,y+border,w-2*border,h-2*border);
}

export function paintFieldFrame(theme: FieldTheme, box: Bounds,
    paint: (color: string, x: number, y: number, w: number, h: number) => void): void {
    const {x,y,width:w,height:h} = box;
    // Four nested, pixel-aligned edges. Thin plates use only the outer keyline.
    paint('#010308',x,y,w,h);
    paint(fieldText,x+1,y+1,w-2,h-2);
    paint(fieldInk,x+3,y+3,w-6,h-6);
    if (Math.min(w,h) > 48) {
        paint(theme.line,x+5,y+5,w-10,h-10);
        paint(fieldInk,x+6,y+6,w-12,h-12);
    }
}
