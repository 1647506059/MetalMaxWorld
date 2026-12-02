import { isEncounterSafe, passable, portalAt } from '../content/definitions/MapDefinition';
import type { Facing, MapDefinition, Point, TravelMode } from '../content/definitions/MapDefinition';
/** Optional input assistance. Its output still goes through normal Move commands. */
export function findRoute(map: MapDefinition, from: Point, goal: (point: Point) => boolean, mode: TravelMode): Facing[] {
    const safe = (point: Point): boolean => isEncounterSafe(map, point);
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
            if (at !== start && portalAt(map,p)) continue;
            directions.forEach((d, i) => {
                const next = { x: p.x + d.dx, y: p.y + d.dy };
                if ((safeOnly && !safe(next)) || !passable(map, next, mode)) return;
                const k = index(next); if (previous[k] !== -1) return;
                previous[k] = at; via[k] = i; queue.push(k);
            });
        }
        return null;
    }
}
