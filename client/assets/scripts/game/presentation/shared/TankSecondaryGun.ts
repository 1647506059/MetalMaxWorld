import { recovered20mm } from '../../simulation/systems/VehicleSystem';
import { MAP_PIXEL_SCALE } from './MapScale';
import type { TankHeading, TrackRect } from './TankTrackMotion';

interface GunPatch extends TrackRect { color: string }

const paint = {
    o: '#000000', // hull outline
    g: '#6c5e00', // map hull olive
    s: '#48513c', // shaded steel
    d: '#6d7459', // lit steel
    l: '#a9ac85', // small steel glint
    c: '#98713d', // brass collar
};
type Ink = keyof typeof paint;

const roofPatterns: Record<TankHeading, { x: number; y: number; rows: readonly string[] }> = {
    up:    {x:8,y:1,rows:['..l.','..d.','..s.','..d.','.odo','.gco','.go.']},
    right: {x:3,y:1,rows:['.ooo....','oggodddl','ocgossso','.ooo....']},
    down:  {x:4,y:2,rows:['.oo','.go','ogd','.co','.s.','.d.','.l.']},
    left:  {x:5,y:1,rows:['....ooo.','ldddoggo','osssogco','....ooo.']},
};

const headings: readonly TankHeading[] = ['up','right','down','left'];
const mapPatches = {} as Record<TankHeading, GunPatch[]>;
for (const heading of headings) {
    const {x,y,rows} = roofPatterns[heading];
    mapPatches[heading] = rows.flatMap((row,dy) => Array.from(row).flatMap((ink,dx) => ink === '.' ? [] : [{
        x:(x+dx)*MAP_PIXEL_SCALE, y:(y+dy)*MAP_PIXEL_SCALE,
        w:MAP_PIXEL_SCALE, h:MAP_PIXEL_SCALE, color:paint[ink as Ink],
    }]));
}
const bareTank: readonly GunPatch[] = [];

export function tankMapGun(secondaryGun: string | null, heading: TankHeading): readonly GunPatch[] {
    return secondaryGun === recovered20mm ? mapPatches[heading] : bareTank;
}
