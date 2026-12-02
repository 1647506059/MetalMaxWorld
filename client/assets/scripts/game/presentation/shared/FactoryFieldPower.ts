import type { Bounds, MapDefinition, Point } from '../../content/definitions/MapDefinition';
import { MAP_TILE_SIZE as TILE } from './MapScale';

type Flags = Readonly<Record<string, boolean>>;
export interface FactoryPowerMark extends Bounds { color: string; opacity: number }

const empty: readonly FactoryPowerMark[] = [];
const ink = '#262a22';
const red = '#d88b62';
const green = '#b2d28e';
const blue = '#8ccfdb';
const amber = '#e5bf75';
const stages = 8;

function penAt(marks: FactoryPowerMark[], point: Point) {
    return (dx: number, dy: number, width: number, height: number, color: string, opacity = 1): void => {
        if (width > 0 && height > 0 && opacity > 0) {
            marks.push({x:point.x*TILE+dx, y:point.y*TILE+dy, width, height, color, opacity});
        }
    };
}

function fixtureLamp(marks: FactoryPowerMark[], point: Point, color: string, reflectionOpacity: number, active: boolean): void {
    const pen = penAt(marks,point);
    pen(2,6,24,10,ink);
    pen(4,6,20,2,'#777760');
    pen(6,10,16,4,active ? color : '#555745');
    if (active) {
        pen(8,10,12,2,'#ffe4a3');
        // A stepped patch of reflected light keeps the fixtures in the 2 px map grid.
        pen(-2,16,32,12,color,reflectionOpacity);
        pen(-8,28,44,16,color,reflectionOpacity/2);
        pen(-14,44,56,22,color,reflectionOpacity/3);
    }
}

function breaker(marks: FactoryPowerMark[], point: Point, closed: boolean): void {
    const pen = penAt(marks,point);
    pen(6,10,16,14,ink);
    pen(8,12,12,10,'#525441');
    pen(8,12,4,2,closed ? green : red);
    pen(12,14,2,6,'#c2b590');
    pen(closed ? 10 : 14,16,6,4,amber);
    pen(closed ? 10 : 14,16,4,2,'#f6d18a');
}

function laboratoryPower(map: MapDefinition, flags: Flags, stage: number, scan: boolean, alarm: boolean): FactoryPowerMark[] {
    const marks: FactoryPowerMark[] = [];
    if (flags.R01_ALARM) {
        const lever = map.objects.find(object => object.id === 'chapter.r01.bulkhead');
        if (lever) for (const offset of [-1,3]) {
            const pen = penAt(marks,{x:lever.x+offset,y:lever.y-1});
            pen(-2,-14,14,12,ink);
            pen(0,-12,10,8,alarm ? '#f28062' : '#763e36');
            if (alarm) {
                pen(2,-12,6,2,'#ffbc85');
                pen(-6,-2,22,14,'#df6e4f',.16);
            }
        }
    }
    if (!flags.R01_FALL) return marks;
    const room = map.concealedAreas?.find(area => area.requiresFlag === 'R01_FALL');
    if (room && stage < stages) {
        penAt(marks,room)(0,0,room.width*TILE,room.height*TILE,'#121916',.54*(1-stage/stages));
    }
    const supply = map.objects.find(object => object.id === 'chapter.r01.power');
    if (supply) {
        breaker(marks,supply,!!flags.R01_POWER);
        [[-3,-2],[-1,-2],[5,0],[7,-2]].forEach(([dx,dy],index) => {
            fixtureLamp(marks,{x:supply.x+dx,y:supply.y+dy},amber,.18,stage>=index+2);
        });
    }
    const terminal = map.objects.find(object => object.id === 'chapter.r01.tank_terminal');
    if (terminal) {
        const pen = penAt(marks,terminal);
        const ready = !!flags.R01_FIRST_TANK;
        const awake = stage >= 5;
        const screen = ready ? green : awake && scan ? amber : '#59604a';
        pen(8,2,16,8,ink);
        pen(10,4,12,4,screen);
        pen(8,20,4,2,ready ? green : awake && scan ? amber : '#87564a');
        pen(16,20,6,2,ready ? blue : awake ? '#9c8453' : '#5b5644');
        if (ready || awake && scan) {
            pen(6,8,20,8,screen,.20);
            pen(2,16,28,10,screen,.10);
            pen(12,4,8,2,'#fcf0ba');
        }
    }
    if (flags.R01_FIRST_TANK) {
        const transfer = map.portals.find(portal => portal.id === 'portal.r01.lab_transfer');
        if (transfer) for (let i = 3; i >= 0; i--) {
            const pen = penAt(marks,{x:transfer.x-i,y:transfer.y});
            pen(4,2,24,26,blue,.12);
            for (let step = 0; step < 6; step++) {
                pen(8+step*2,4+step*2,4,4,blue);
                pen(8+step*2,22-step*2,4,4,blue);
            }
        }
    }
    return marks;
}

function assemblyPower(map: MapDefinition, open: boolean, stage: number): FactoryPowerMark[] {
    const marks: FactoryPowerMark[] = [];
    const control = map.objects.find(object => object.id === 'chapter.r01.factory_switch');
    if (control) breaker(marks,control,open);
    const exit = map.portals.find(portal => portal.id === 'portal.r01.surface');
    if (!exit) return marks;
    const pen = penAt(marks,exit);
    // The upper landing is visible once the shutter retracts into its housing.
    const slatHeight = 10;
    const top = -44;
    const shutter = (stages-stage)*slatHeight;
    if (shutter > 0) {
        pen(6,top,20,shutter,'#555346');
        for (let y = 0; y < shutter; y += slatHeight) {
            pen(8,top+y,16,2,'#96907a');
            pen(8,top+y+8,18,2,'#36362d');
        }
        pen(6,top+shutter-4,20,4,'#77705a');
        pen(6,top,2,shutter,ink);
    }
    pen(4,top-8,22,8,ink);
    pen(6,top-8,20,2,'#8f8267');
    pen(10,top-4,4,2,stage === stages ? green : open ? amber : red);
    return marks;
}

/** Presentation follows story flags. A loaded or revisited location starts in its settled state. */
export class FactoryFieldPower {
    private map?: MapDefinition;
    private flags: Flags = {};
    private powerOnAt = -Infinity;
    private gateOpenAt = -Infinity;
    private stamp = '';
    private marks: readonly FactoryPowerMark[] = empty;

    observe(map: MapDefinition, flags: Flags, now: number): void {
        if (map !== this.map) {
            this.map = map;
            this.powerOnAt = this.gateOpenAt = -Infinity;
            this.stamp = '';
        } else {
            if (!this.flags.R01_POWER && flags.R01_POWER) this.powerOnAt = now;
            if (!this.flags.R01_FACTORY_OPEN && flags.R01_FACTORY_OPEN) this.gateOpenAt = now;
        }
        this.flags = flags;
    }

    sample(now: number): readonly FactoryPowerMark[] {
        const {map,flags} = this;
        if (map?.id === 'r01_lab') {
            const stage = flags.R01_POWER ? Math.min(stages,Math.max(0,Math.floor((now-this.powerOnAt)/100))) : 0;
            const scan = stage >= 5 && !flags.R01_FIRST_TANK && Math.floor(now/550)%2 === 0;
            const alarm = !!flags.R01_ALARM && !flags.R01_BULKHEAD && Math.floor(now/620)%2 === 0;
            const next = `lab:${stage}:${scan}:${alarm}:${!!flags.R01_ALARM}:${!!flags.R01_FALL}:${!!flags.R01_FIRST_TANK}:${!!flags.R01_POWER}`;
            if (next !== this.stamp) {
                this.stamp = next;
                this.marks = laboratoryPower(map,flags,stage,scan,alarm);
            }
        } else if (map?.id === 'r01_factory') {
            const open = !!flags.R01_FACTORY_OPEN;
            const stage = open ? Math.min(stages,Math.max(0,Math.floor((now-this.gateOpenAt)/100))) : 0;
            const next = `factory:${stage}:${open}`;
            if (next !== this.stamp) {
                this.stamp = next;
                this.marks = assemblyPower(map,open,stage);
            }
        } else return empty;
        return this.marks;
    }
}
