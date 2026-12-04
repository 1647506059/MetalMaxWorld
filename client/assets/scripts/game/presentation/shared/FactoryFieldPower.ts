import type { Bounds, MapDefinition, Point } from '../../content/definitions/MapDefinition';
import { MAP_TILE_SIZE as TILE } from './MapScale';
import { factoryLandingRise } from './FactoryFieldArt';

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

function repairCable(marks: FactoryPowerMark[], point: Point, repaired: boolean, sparkPhase: number): void {
    const pen = penAt(marks, point);
    pen(3, 2, 10, 7, '#303739');
    pen(5, 3, 6, 2, '#8d9290');
    pen(6, 8, 5, 8, '#272a28');
    pen(8, 13, 8, 5, '#272a28');
    pen(13, 16, 5, 5, '#272a28');
    pen(8, 9, 2, 7, '#b89666');
    pen(10, 15, 5, 2, '#d7ab6d');
    pen(15, 17, 3, 2, '#efe2ab');
    pen(21, 23, 5, 6, '#272a28');
    pen(23, 27, 8, 4, '#272a28');
    pen(22, 24, 3, 2, '#d7ab6d');
    pen(25, 28, 5, 2, '#b89666');
    if (repaired) {
        pen(16, 17, 10, 10, '#293638');
        pen(18, 19, 6, 6, '#588577');
        pen(19, 20, 4, 2, '#abd799');
    } else if (sparkPhase === 0 || sparkPhase === 3) {
        const shift = sparkPhase === 0 ? 0 : 2;
        pen(10, 13, 20, 18, '#89dbff', .20);
        pen(17, 16+shift, 5, 2, '#a6eaff');
        pen(20, 18+shift, 2, 4, '#f4feff');
        pen(20, 21+shift, 6, 2, '#aedbfa');
        pen(25, 13+shift, 2, 2, '#d0f4ff');
        pen(12, 25-shift, 3, 2, '#d0f4ff');
    }
}

function isolationGate(marks: FactoryPowerMark[], gate: Bounds, stage: number): void {
    const pen = penAt(marks, gate);
    const length = gate.height * TILE;
    const edge = Math.round((gate.width * TILE - 16) / 2);
    const open = stage === stages;
    const remaining = Math.ceil((length - 8) * (stages - stage) / stages);
    pen(edge-2, 0, 20, 5, '#293437');
    pen(edge-1, 1, 18, 2, '#93988a');
    pen(edge-2, length-4, 20, 4, '#293437');
    pen(edge, length-4, 16, 2, '#717d73');
    if (remaining > 0) {
        pen(edge, 4, 16, remaining, '#485052');
        pen(edge+2, 4, 4, remaining, '#829087');
        for (let dy = 5; dy < remaining; dy += 8) {
            pen(edge+2, 4+dy, 12, 1, '#2c3738');
        }
        pen(edge, 4+remaining-2, 16, 2, '#dfac61');
    }
    pen(edge+6, 1, 4, 3, open ? green : stage ? amber : red);
}

function laboratoryPower(map: MapDefinition, flags: Flags, stage: number, scan: boolean, doorStage: number, sparks: number): FactoryPowerMark[] {
    const marks: FactoryPowerMark[] = [];
    const gate = map.gates?.find(entry => entry.requiresFlag === 'R01_BULKHEAD');
    if (gate) isolationGate(marks, gate, doorStage);
    const cable = map.objects.find(object => object.id === 'chapter.r01.hazard');
    if (cable) repairCable(marks, cable, !!flags.R01_BULKHEAD, sparks);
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
        if (transfer) {
            const pen = penAt(marks,transfer);
            pen(4,2,24,26,blue,.15);
            pen(2,2,4,4,blue);
            pen(2,24,4,4,blue);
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
    // Stay inside the true two-cell opening, flush with the raised landing.
    const slatHeight = 2*TILE/stages;
    const top = -factoryLandingRise, edge = 2*TILE-12;
    const shutter = (stages-stage)*slatHeight;
    if (shutter > 0) {
        pen(edge,top,12,shutter,'#585858');
        for (let y = 0; y < shutter; y += slatHeight) {
            pen(edge+2,top+y,10,2,'#a1a1a1');
            pen(edge+2,top+y+slatHeight-2,10,2,'#000000');
        }
        pen(edge,top,2,shutter,'#000000');
    }
    pen(edge,top-6,12,6,'#000000');
    pen(edge+2,top-6,8,2,'#a1a1a1');
    pen(edge+4,top-2,4,2,stage === stages ? green : open ? amber : red);
    return marks;
}

/** Presentation follows story flags. A loaded or revisited location starts in its settled state. */
export class FactoryFieldPower {
    private map?: MapDefinition;
    private flags: Flags = {};
    private powerOnAt = -Infinity;
    private gateOpenAt = -Infinity;
    private isolationOpenedAt = -Infinity;
    private stamp = '';
    private marks: readonly FactoryPowerMark[] = empty;

    observe(map: MapDefinition, flags: Flags, now: number): void {
        if (map !== this.map) {
            this.map = map;
            this.powerOnAt = this.gateOpenAt = this.isolationOpenedAt = -Infinity;
            this.stamp = '';
        } else {
            if (!this.flags.R01_POWER && flags.R01_POWER) this.powerOnAt = now;
            if (!this.flags.R01_FACTORY_OPEN && flags.R01_FACTORY_OPEN) this.gateOpenAt = now;
            if (!this.flags.R01_BULKHEAD && flags.R01_BULKHEAD) this.isolationOpenedAt = now;
        }
        this.flags = flags;
    }

    sample(now: number, showUpper = true): readonly FactoryPowerMark[] {
        const {map} = this;
        if (map?.id === 'r01_lab') {
            const flags = showUpper ? this.flags : { ...this.flags, R01_FALL: false };
            const stage = flags.R01_POWER ? Math.min(stages,Math.max(0,Math.floor((now-this.powerOnAt)/100))) : 0;
            const scan = stage >= 5 && !flags.R01_FIRST_TANK && Math.floor(now/550)%2 === 0;
            const doorStage = flags.R01_BULKHEAD ? Math.min(stages, Math.max(0, Math.floor((now-this.isolationOpenedAt)/45))) : 0;
            const sparks = flags.R01_BULKHEAD ? -1 : Math.floor(now/140)%6;
            const next = `lab:${stage}:${scan}:${doorStage}:${sparks}:${!!flags.R01_BULKHEAD}:${!!flags.R01_FALL}:${!!flags.R01_FIRST_TANK}:${!!flags.R01_POWER}`;
            if (next !== this.stamp) {
                this.stamp = next;
                this.marks = laboratoryPower(map,flags,stage,scan,doorStage,sparks);
            }
        } else if (map?.id === 'r01_factory') {
            const open = !!this.flags.R01_FACTORY_OPEN;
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
