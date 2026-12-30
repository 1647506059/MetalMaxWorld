import { hunterRoadSafe } from '../simulation/HunterStart';
import { isEncounterSafe, movementBarrier, portalAt } from '../content/definitions/MapDefinition';
import type { Facing, MapDefinition, Point, TravelMode } from '../content/definitions/MapDefinition';
import { DIRECTIONS } from '../simulation/contracts/Contracts';

/** Optional input assistance. Its output still goes through normal Move commands. */
export function findRoute(map: MapDefinition, from: Point, goal: (point: Point) => boolean, mode: TravelMode,
    flags: Readonly<Record<string,boolean>> = {}): Facing[] {
    const safe = (point: Point): boolean => isEncounterSafe(map, point) || hunterRoadSafe(map,point,flags);
    // A reachable safe route wins over a shorter route through random encounters.
    if (safe(from)) { const path = search(true); if (path) return path; }
    const path = search(false); if (path) return path;
    throw new Error('目的地不可达');

    function search(safeOnly: boolean): Facing[] | null {
        const ox = map.originX || 0, oy = map.originY || 0, n = map.width * map.height;
        const index = (p: Point): number => (p.y - oy) * map.width + p.x - ox;
        const start = index(from), previous = new Int32Array(n).fill(-1), via = new Int8Array(n);
        const queue = [start]; previous[start] = start;
        const directions: Array<{ direction: Facing; dx: number; dy: number }> = [
            { direction: 'north', dx: 0, dy: -1 }, { direction: 'east', dx: 1, dy: 0 },
            { direction: 'south', dx: 0, dy: 1 }, { direction: 'west', dx: -1, dy: 0 },
        ];
        for (let head = 0; head < queue.length; head++) {
            const at = queue[head], p = { x: at % map.width + ox, y: Math.floor(at / map.width) + oy };
            if (goal(p)) {
                const path: Facing[] = [];
                for (let k = at; k !== start; k = previous[k]) path.push(directions[via[k]].direction);
                return path.reverse();
            }
            // A doorway may finish a route, but stepping through one cannot continue on this map.
            if (at !== start && portalAt(map,p,flags)) continue;
            directions.forEach((d, i) => {
                const next = { x: p.x + d.dx, y: p.y + d.dy };
                // An interaction may aim at the doorway itself, even if it still needs a permit.
                if ((safeOnly && !safe(next)) || movementBarrier(map, next, mode, flags, null)) return;
                const k = index(next); if (previous[k] !== -1) return;
                previous[k] = at; via[k] = i; queue.push(k);
            });
        }
        return null;
    }
}

/** Return every tile, including the start. Road preference changes cost, never passability. */
export function surveyPath(map: MapDefinition, from: Point, goals: readonly Point[], mode: TravelMode,
    flags: Readonly<Record<string, boolean>>, preferRoads=false): Point[] | undefined {
    const {width, height} = map;
    const roads=preferRoads ? map.encounterRoads?.cells : undefined;
    const originX = map.originX || 0, originY = map.originY || 0;
    const inBounds = ({x,y}: Point) => Number.isInteger(x) && Number.isInteger(y)
        && x >= originX && x < originX + width && y >= originY && y < originY + height;
    if (!inBounds(from)) return;
    const indexOf = ({x,y}: Point) => (y - originY) * width + x - originX;
    const pointAt = (index: number) => ({ x: index % width + originX, y: Math.floor(index / width) + originY });
    const concealed = map.concealedAreas?.filter(area => !flags[area.requiresFlag]) ?? [];
    const footprint = mode === 'drive' ? map.vehicleFootprint || 1 : 1;
    const hidden = ({x,y}: Point) => concealed.some(area => x < area.x + area.width && x + footprint > area.x
        && y < area.y + area.height && y + footprint > area.y);
    const start = indexOf(from);
    const targetTiles = goals.filter(point => inBounds(point) && !hidden(point)
        && (indexOf(point) === start || !movementBarrier(map,point,mode,flags)));
    if (!targetTiles.length) return;
    const targets = new Set(targetTiles.map(indexOf));
    if (targets.has(start)) return [pointAt(start)];

    const previous = new Int32Array(width * height);
    // Zero means unvisited, -1 means blocked, and positive values include the starting tile.
    const lengths = new Int32Array(previous.length);
    const directions = Object.values(DIRECTIONS);
    // An entire hunting ground can have hundreds of goals. Its bounding box is a
    // consistent lower bound and avoids scanning the whole area at each step.
    const area = targetTiles.length > 12;
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    if (area) for (const {x,y} of targetTiles) {
        left=Math.min(left,x); right=Math.max(right,x);
        top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
    const distance = ({x,y}: Point) => {
        if (area) return Math.max(0,left-x,x-right)+Math.max(0,top-y,y-bottom);
        let best = Infinity;
        for (const goal of targetTiles) best = Math.min(best, Math.abs(goal.x-x) + Math.abs(goal.y-y));
        return best;
    };
    // With cardinal steps the Manhattan estimate is consistent, so the smallest
    // estimated length never decreases. Integer buckets avoid sorting the open set.
    let estimate = 1 + distance(from), pending = 1;
    const frontier: Array<Array<{index: number; length: number}>> = [];
    frontier[estimate] = [{index:start,length:1}];
    lengths[start] = 1;
    while (pending) {
        while (!frontier[estimate]?.length) estimate++;
        const {index,length} = frontier[estimate].pop()!;
        pending--;
        if (lengths[index] !== length) continue;
        if (targets.has(index)) {
            const path: Point[] = [];
            for (let tile = index; tile !== start; tile = previous[tile]) path.push(pointAt(tile));
            path.push(pointAt(start));
            return path.reverse();
        }
        const at = pointAt(index);
        for (const direction of directions) {
            const next = {x: at.x + direction.x, y: at.y + direction.y};
            if (!inBounds(next)) continue;
            const nextIndex = indexOf(next), oldLength = lengths[nextIndex];
            // The recorded main road has the lowest encounter rate. An approach across
            // grass remains legal if the party left the road or the gate sits off it.
            const nextLength = length + (!roads || roads[nextIndex]==='2' ? 1 : roads[nextIndex]==='1' ? 2 : 4);
            if (oldLength < 0 || (oldLength && oldLength <= nextLength)) continue;
            if (oldLength === 0) {
                const portal = portalAt(map,next,flags);
                if ((portal && !targets.has(nextIndex)) || hidden(next) || movementBarrier(map,next,mode,flags,portal ?? null)) {
                    lengths[nextIndex] = -1;
                    continue;
                }
            }
            lengths[nextIndex] = nextLength;
            previous[nextIndex] = index;
            const priority = nextLength + distance(next);
            (frontier[priority] ??= []).push({index:nextIndex,length:nextLength});
            pending++;
        }
    }
}

/** Repeat a cardinal step along the other held axis when the preferred one hits terrain. */
export function heldTravelDirection(map: MapDefinition, position: Point, mode: TravelMode,
    flags: Readonly<Record<string, boolean>>, held: readonly Facing[]): Facing | undefined {
    const latest = held[held.length-1];
    if (held.length < 2) return latest;
    const barrier = (dir:Facing) => {
        const d = DIRECTIONS[dir];
        return movementBarrier(map, { x: position.x + d.x, y: position.y + d.y }, mode, flags);
    };
    if (barrier(latest)?.kind !== 'terrain') return latest;
    const other = [...held].reverse().find(dir => !!DIRECTIONS[dir].x !== !!DIRECTIONS[latest].x);
    return other && !barrier(other) ? other : latest;
}
