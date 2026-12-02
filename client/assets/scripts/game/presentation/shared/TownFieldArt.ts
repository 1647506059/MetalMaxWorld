import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { FieldDressing, FieldTheme } from './FieldArtTypes';
import { MAP_TILE_SIZE as TILE } from './MapScale';

type TownId = 'r01_town' | 'r01_pine' | 'r01_dune';
type Patch = readonly [x: number, y: number];
type Tone = 0 | 1 | 2;
type Paint = readonly [x: number, y: number, width: number, height: number, tone: Tone];

const themes: Record<TownId, FieldTheme> = {
    r01_town: {kind:'town', area:'城镇', panel:'#252a20', line:'#74684b', accent:'#e4bd80'},
    r01_pine: {kind:'town', area:'城镇', panel:'#232e22', line:'#5c704b', accent:'#bed189'},
    r01_dune: {kind:'town', area:'城镇', panel:'#30291e', line:'#896a42', accent:'#efca8b'},
};

const ground: Record<TownId, {colors: readonly [string, string, string]; tiles: readonly Patch[]}> = {
    r01_town: {
        colors:['#827851','#99915e','#b5a371'],
        tiles:[[3,3],[10,4],[19,6],[34,8],[10,14],[14,15],[24,14],[35,17],
            [2,22],[7,23],[10,26],[13,27],[16,26],[16,27],[23,27],[24,26],[25,26],[32,27],[36,25]],
    },
    r01_pine: {
        colors:['#6b7846','#7e8951','#a4a66b'],
        tiles:[[1,2],[2,2],[4,2],[6,3],[7,3],[9,4],[20,4],[21,4],[24,4],[30,5],
            [1,13],[2,13],[11,14],[12,14],[15,16],[16,16],[17,17],[22,16],[24,14],[25,14],
            [4,20],[5,20],[6,21],[8,21],[11,21],[12,22],[13,22],[15,22],[16,21],
            [22,21],[23,22],[24,22],[27,21],[28,21],[30,22],[31,22]],
    },
    r01_dune: {
        colors:['#b18454','#d2a366','#f3d49a'],
        tiles:[[3,3],[8,5],[14,5],[25,5],[27,8],[34,8],[35,7],
            [9,14],[8,15],[8,16],[16,14],[20,13],[24,14],[27,15],[27,16],
            [24,19],[25,19],[28,19],[27,20],[16,21],[17,21],[19,22],[28,22],[32,22],[35,21]],
    },
};

// Low, irregular silhouettes read as surface wear at the map's two-pixel scale.
const moss: readonly Paint[] = [
    [4,20,10,2,0],[8,18,4,2,1],[10,16,2,2,1],[12,22,6,2,1],
    [16,14,6,2,0],[20,12,2,2,1],[20,16,6,2,1],[24,18,4,2,0],
    [6,24,4,2,2],[16,24,2,2,2],[24,12,4,2,2],[22,26,4,2,0],
];
const grit: readonly Paint[] = [
    [4,18,4,2,0],[8,20,6,2,1],[6,16,4,2,2],[20,16,6,2,0],
    [22,14,2,2,2],[20,22,8,2,1],[24,24,4,2,2],[14,26,2,2,0],
];

export function townFieldTheme(mapId: string): FieldTheme | undefined {
    return Object.prototype.hasOwnProperty.call(themes, mapId) ? themes[mapId as TownId] : undefined;
}

export function townFieldDressing(map: MapDefinition): readonly FieldDressing[] {
    const theme = townFieldTheme(map.id);
    if (!theme) return [];
    const dressing: FieldDressing[] = [];
    const surface = ground[map.id as TownId];
    const pattern = map.id === 'r01_dune' ? grit : moss;
    const put = (x: number, y: number, width: number, height: number, color: string, objectId?: string) => {
        dressing.push({x, y, width, height, color, objectId});
    };
    for (const [x,y] of surface.tiles) {
        if (!map.walk[y*map.width+x]) continue;
        const flip = (x+y)%2 === 0;
        for (const [dx,dy,width,height,tone] of pattern) {
            put(x*TILE+(flip ? TILE-dx-width : dx),y*TILE+dy,width,height,surface.colors[tone]);
        }
    }

    // The same stencilled approach markers greet players on each town's south road.
    const exit = map.portals.find(portal => portal.targetMapId === 'r01_world');
    if (exit?.trigger) {
        const left = exit.trigger.x*TILE+8;
        const right = (exit.trigger.x+exit.trigger.width)*TILE-14;
        const approach = (exit.y-2)*TILE;
        for (const x of [left,right]) {
            for (const y of [approach+8,approach+32,approach+56]) {
                put(x,y,6,12,theme.accent);
                put(x+4,y+8,2,4,theme.line);
            }
        }
    }

    // Small marks at the near edge of a service tile stay visible beside a standing NPC.
    for (const object of map.objects) {
        if (object.kind !== 'facility') continue;
        const x = object.x*TILE, y = object.y*TILE;
        for (const dx of [4,22]) {
            put(x+dx,y+26,6,2,theme.line,object.id);
            put(x+dx,y+24,6,2,theme.accent,object.id);
        }
    }
    return dressing;
}
