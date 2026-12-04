import { movementBarrier } from '../content/definitions/MapDefinition';
import type { Facing, LoadedCollision, MapDefinition, Point, TravelMode } from '../content/definitions/MapDefinition';
import { DIRECTIONS } from './contracts/Contracts';
import type { Position } from './contracts/Contracts';

export function continuousPoint(p: Readonly<Position>): Point {
    return {x:p.x + (p.offsetX ?? 0), y:p.y + (p.offsetY ?? 0)};
}

/** Bound each movement sample so it cannot skip an adjacent cell or its triggers. */
export const MAX_TRAVEL_STEP = 0.5;

export function travelStep(map: MapDefinition, from: Position, direction: Facing, distance: number, mode: TravelMode,
    flags: Readonly<Record<string, boolean>>, collision?: LoadedCollision) {
    const delta = DIRECTIONS[direction];
    const neighbour = {x:from.x + delta.x, y:from.y + delta.y};
    const barrier = movementBarrier(map,neighbour,mode,flags,undefined,collision);
    const start = continuousPoint(from);
    // Stop at the current cell centre before a blocked footprint. Reversal is
    // still possible when a previous turn left an offset toward that obstacle.
    const currentOffset = (start.x-from.x)*delta.x + (start.y-from.y)*delta.y;
    const travelled = barrier ? Math.min(distance, Math.max(0,-currentOffset)) : distance;
    const raw = {x:start.x + delta.x*travelled, y:start.y + delta.y*travelled};
    const x = Math.floor(raw.x + 0.5), y = Math.floor(raw.y + 0.5);
    const offsetX = raw.x-x, offsetY = raw.y-y;
    const position: Position = {x,y,mapId:from.mapId,facing:direction,
        ...(offsetX ? {offsetX} : {}), ...(offsetY ? {offsetY} : {})};
    return {position, travelled, neighbour, stopped:travelled < distance ? barrier : undefined};
}
