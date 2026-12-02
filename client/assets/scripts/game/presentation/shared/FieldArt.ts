import type { Bounds, MapDefinition, MapObject, Point } from '../../content/definitions/MapDefinition';
import type { FieldDressing, FieldTheme } from './FieldArtTypes';
import { factoryFieldDressing, factoryFieldTheme } from './FactoryFieldArt';
import { outpostFieldDressing, outpostFieldTheme } from './OutpostFieldArt';
import { townFieldDressing, townFieldTheme } from './TownFieldArt';

export const worldFieldTheme: FieldTheme = {
    kind: 'world', area: '锈河地区', panel: '#202b22', line: '#53634a', accent: '#c7d59d',
};
export const fieldInk = '#101917';
export const fieldText = '#f2e9cd';

export function fieldTheme(map: MapDefinition, point: Point): FieldTheme {
    return townFieldTheme(map.id) || factoryFieldTheme(map.id) || outpostFieldTheme(map,point) || worldFieldTheme;
}

export function fieldDressing(map: MapDefinition): readonly FieldDressing[] {
    return [...townFieldDressing(map), ...factoryFieldDressing(map), ...outpostFieldDressing(map)];
}

/** The sign glyphs share a 5×5 grid of two-pixel squares. */
const glyphs = {
    exit: ['00100','00010','11111','00010','00100'],
    trade: ['01110','10001','11111','10001','11111'],
    service: ['00100','00100','11111','00100','00100'],
    warning: ['00100','01110','00100','00000','00100'],
    talk: ['11111','10001','11111','01000','10000'],
    site: ['00100','01110','11011','01110','00100'],
};

export const fieldSignWidth = (text: string): number => 30 + Array.from(text).reduce((width, glyph) =>
    width + (glyph.charCodeAt(0) < 128 ? 8 : 14), 0);
export const fieldSignHeight = 20;

export function paintFieldSign(object: MapObject, theme: FieldTheme, box: Bounds, selected: boolean,
    paint: (color: string, x: number, y: number, w: number, h: number) => void): void {
    const {x,y,width:w,height:h} = box;
    const glyph = object.kind === 'visible-enemy' ? 'warning' : object.kind === 'direction' ? 'exit'
        : object.id === 'npc.r01.merchant.shazhou' || /\.(tools|equipment|vehicle)$/.test(object.id) ? 'trade'
        : object.fieldAction === 'rest' || object.fieldAction === 'foot-cache' ? 'service'
        : object.kind === 'facility' || object.fieldAction === 'camp-talk' ? 'talk' : 'site';
    const accent = glyph === 'warning' ? '#f2a080' : glyph === 'exit' ? '#b7d8b4' : theme.accent;
    paint(fieldInk,x+2,y+2,w,h);
    paint(selected ? accent : theme.line,x,y,w,h);
    paint(theme.panel,x+2,y+2,w-4,h-4);
    paint(accent,x+2,y+2,2,h-4);
    glyphs[glyph].forEach((row,dy) => {
        for (let dx=0; dx<row.length; dx++) if (row[dx] === '1') paint(accent,x+8+dx*2,y+5+dy*2,2,2);
    });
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
