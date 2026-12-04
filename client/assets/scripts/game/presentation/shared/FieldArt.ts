import type { Bounds, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import { chapterNpcProfile, inspectionImageKey } from '../../simulation/ChapterDialogue';
import type { FieldDressing, FieldTheme } from './FieldArtTypes';
import { factoryFieldTheme } from './FactoryFieldArt';
import { outpostFieldDressing, outpostFieldTheme } from './OutpostFieldArt';
import { townFieldTheme } from './TownFieldArt';

export const worldFieldTheme: FieldTheme = {
    kind: 'world', area: '锈河地区', panel: '#202b22', line: '#53634a', accent: '#c7d59d',
};
export const fieldInk = '#101917';
export const fieldText = '#f2e9cd';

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

export function fieldSign(map: MapDefinition, object: Pick<MapObject, 'id' | 'pickup' | 'fieldAction' | 'label'>): FieldSign {
    const npc = chapterNpcProfile(map.id, object.id, map.parentTownId);
    if (npc) return { title: npc.name, imageKey: npc.portraitKey };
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
    paint(fieldInk,x,y,w,h);
    paint(theme.line,x+2,y+2,w-4,h-4);
    paint(theme.panel,x+4,y+4,w-8,h-8);
    paint(theme.accent,x+4,y+4,12,2);
    paint(theme.accent,x+4,y+4,2,8);
}
