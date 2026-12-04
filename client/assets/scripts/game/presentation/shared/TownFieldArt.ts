import type { FieldTheme } from './FieldArtTypes';

type TownId = 'r01_town' | 'r01_pine' | 'r01_dune';

const themes: Record<TownId, FieldTheme> = {
    r01_town: {kind:'town', area:'城镇', panel:'#252a20', line:'#74684b', accent:'#e4bd80'},
    r01_pine: {kind:'town', area:'城镇', panel:'#232e22', line:'#5c704b', accent:'#bed189'},
    r01_dune: {kind:'town', area:'城镇', panel:'#30291e', line:'#896a42', accent:'#efca8b'},
};

export function townFieldTheme(mapId: string): FieldTheme | undefined {
    return Object.prototype.hasOwnProperty.call(themes, mapId) ? themes[mapId as TownId] : undefined;
}
