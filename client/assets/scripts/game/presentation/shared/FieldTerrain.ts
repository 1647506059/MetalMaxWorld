import { movementBarrier } from '../../content/definitions/MapDefinition';
import type { Bounds, MapDefinition, Point, TravelMode } from '../../content/definitions/MapDefinition';
import { HERO } from '../../simulation/contracts/Contracts';
import type { DomainEvent, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { parkingCorners } from './FieldProjection';
import { fieldDressing } from './FieldArt';
import type { FieldDressing } from './FieldArtTypes';
import { MAP_TILE_SIZE as TILE } from './MapScale';

interface Mark extends Bounds { color: string }
type Flags = Readonly<Record<string, boolean>>;
interface Fixture { flag: string; whenOpen: boolean; marks: Mark[] }

function fixtures(map: MapDefinition): Fixture[] {
    const result: Fixture[] = [];
    for (const gate of map.gates || []) {
        const vertical = gate.height >= gate.width, length = (vertical ? gate.height : gate.width)*TILE;
        const marks: Mark[] = [];
        const bar = (across: number, along: number, width: number, height: number, color: string): void => {
            marks.push({x:gate.x*TILE+(vertical ? across : along), y:gate.y*TILE+(vertical ? along : across),
                width:vertical ? width : height, height:vertical ? height : width, color});
        };
        bar(9,0,12,length,'#293436');
        bar(11,1,8,length-2,'#8f8061');
        for (let d=3; d<length-4; d+=12) {
            bar(11,d,8,4,'#e1ab63'); bar(11,d+4,8,3,'#645247');
        }
        bar(7,1,16,5,'#3b494b'); bar(7,length-6,16,5,'#3b494b');
        bar(10,2,4,2,'#ed936b'); bar(10,length-5,4,2,'#ed936b');
        result.push({flag:gate.requiresFlag, whenOpen:false, marks});
    }
    const cable = map.objects.find(o => o.id === 'chapter.r01.hazard');
    if (cable?.requiresFlag) {
        const marks: Mark[] = [], length = cable.height*TILE;
        for (let dy=0; dy<length; dy+=4) {
            const offset = [4,8,12,16,12,8][(dy/4)%6];
            marks.push({x:cable.x*TILE+offset,y:cable.y*TILE+dy,width:10,height:4,color:'#332e29'});
            marks.push({x:cable.x*TILE+offset+2,y:cable.y*TILE+dy,width:6,height:2,
                color:dy%16 < 8 ? '#eec774' : '#af7450'});
        }
        result.push({flag:cable.requiresFlag, whenOpen:true, marks});
    }
    return result;
}

function blockedMarks(map: MapDefinition, target: Point, mode: TravelMode, flags: Flags): Mark[] {
    if (movementBarrier(map,target,mode,flags)?.kind !== 'terrain') return [];
    const size = mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    const ox = map.originX || 0, oy = map.originY || 0;
    const cells: Mark[] = [];
    const color = '#ff9c68';
    for (let dy=0; dy<size; dy++) for (let dx=0; dx<size; dx++) {
        const x = target.x+dx, y = target.y+dy, gx = x-ox, gy = y-oy;
        if (gx < 0 || gx >= map.width || gy < 0 || gy >= map.height) {
            // Keep the contact visible on the last tile when the obstacle is the map boundary.
            const edgeX = ox+Math.max(0,Math.min(map.width-1,gx)), edgeY = oy+Math.max(0,Math.min(map.height-1,gy));
            if (gx < 0 || gx >= map.width) cells.push({x:edgeX*TILE+(gx < 0 ? 1 : TILE-3),y:edgeY*TILE+3,width:2,height:TILE-6,color});
            if (gy < 0 || gy >= map.height) cells.push({x:edgeX*TILE+3,y:edgeY*TILE+(gy < 0 ? 1 : TILE-3),width:TILE-6,height:2,color});
        } else if (map[mode][gy*map.width+gx] !== 1) {
            cells.push(...parkingCorners({x:x*TILE,y:y*TILE,width:TILE,height:TILE}).map(r => ({...r,color})));
        }
    }
    if (!cells.length || size === 1) return cells;
    const outline = parkingCorners({x:target.x*TILE,y:target.y*TILE,width:size*TILE,height:size*TILE});
    return [...outline.map(r=>({...r,color:'#d5c59a'})), ...cells];
}

/** Map artwork follows the authored gates. Collision hints exist only until the next move or their timeout. */
export class FieldTerrain {
    private map: MapDefinition | null = null;
    private fixtures: Fixture[] = [];
    private dressing: readonly FieldDressing[] = [];
    private visibility: string | undefined;
    private fixed: Mark[] = [];
    private combined: Mark[] = [];
    private until = 0;

    observe(map: MapDefinition, s: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]>, now: number): void {
        if (this.map !== map) {
            this.map = map; this.fixtures = fixtures(map); this.dressing = fieldDressing(map);
            this.visibility = undefined; this.fixed = []; this.until = 0;
        }
        const fixturesVisible = this.fixtures.map(f => !!s.flags[f.flag] === f.whenOpen);
        const hiddenAreas = map.concealedAreas?.filter(a => !s.flags[a.requiresFlag]) || [];
        const hiddenObjects = new Set(s.mapChanges[map.id]?.resolvedIds || []);
        for (const o of map.objects) {
            if (o.unlockFlag && !s.flags[o.unlockFlag]) hiddenObjects.add(o.id);
        }
        const visibility = JSON.stringify([fixturesVisible,hiddenAreas.map(a => a.requiresFlag),[...hiddenObjects]]);
        if (visibility !== this.visibility) {
            this.visibility = visibility;
            this.fixed = this.dressing.filter(r => (!r.objectId || !hiddenObjects.has(r.objectId)) && !hiddenAreas.some(a =>
                r.x < (a.x+a.width)*TILE && r.x+r.width > a.x*TILE && r.y < (a.y+a.height)*TILE && r.y+r.height > a.y*TILE));
            for (const [i, fixture] of this.fixtures.entries()) if (fixturesVisible[i]) this.fixed.push(...fixture.marks);
            this.until = 0;
        }
        for (const e of events) {
            if (e.type === 'Blocked') {
                this.until = 0;
                if (e.data.mapId !== map.id || typeof e.data.x !== 'number' || typeof e.data.y !== 'number') continue;
                const mode = s.ecs.entities.find(v => v.components.identity?.persistentId === HERO)!.components.driver!.mode;
                const marks = blockedMarks(map,{x:e.data.x,y:e.data.y},mode,s.flags);
                if (marks.length) { this.combined = this.fixed.concat(marks); this.until = now+700; }
            } else if (e.type === 'Moved' || e.type === 'PositionAdvanced' || e.type === 'TravelModeChanged' || e.type === 'BattleStarted' ||
                e.type === 'TransitionRequested' || e.type === 'TransitionCommitted' || e.type === 'TransitionAborted') this.until = 0;
        }
    }
    sample(now: number): readonly Mark[] { return now < this.until ? this.combined : this.fixed; }
}
