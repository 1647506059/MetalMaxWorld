import type { Facing, Point } from '../../content/definitions/MapDefinition';
import { DIRECTIONS } from '../../simulation/contracts/Contracts';

const ENTER_MS = 540;
const TRAVEL_MS = 460;
const EXIT_MS = 620;
export const LIFT_TRAVEL_MS = ENTER_MS + TRAVEL_MS + EXIT_MS;

interface LiftTravel {
    mapId: string;
    startedAt: number;
    start: Point;
    from: Point;
    entry: Point;
    exit: Point;
    to: Point;
    fromFacing: Facing;
    toFacing: Facing;
    revealsUpper: boolean;
}

interface LiftFrame {
    phase: 'enter' | 'travel' | 'exit';
    position: Point;
    facing: Facing;
    moving: boolean;
    actorOpacity: number;
    opacity: number;
    hideUpper: boolean;
}

function facingToward(from: Point, to: Point, fallback: Facing): Facing {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (dx === 0 && dy === 0) return fallback;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'east' : 'west';
    return dy > 0 ? 'south' : 'north';
}

function interpolate(from: Point, to: Point, progress: number): Point {
    return { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
}

export function createLiftTravel(data: Readonly<Record<string, boolean | number | string>>, rendered: Point, now: number): LiftTravel | undefined {
    const { mapId, fromX, fromY, entryX, entryY, exitX, exitY, toX, toY, fromFacing, toFacing } = data;
    if (typeof mapId !== 'string' || typeof fromX !== 'number' || typeof fromY !== 'number' ||
        typeof entryX !== 'number' || typeof entryY !== 'number' || typeof exitX !== 'number' || typeof exitY !== 'number' ||
        typeof toX !== 'number' || typeof toY !== 'number' ||
        typeof fromFacing !== 'string' || !Object.prototype.hasOwnProperty.call(DIRECTIONS, fromFacing) ||
        typeof toFacing !== 'string' || !Object.prototype.hasOwnProperty.call(DIRECTIONS, toFacing)) return undefined;
    const from = { x: fromX, y: fromY };
    const start = Math.abs(rendered.x - fromX) + Math.abs(rendered.y - fromY) < 2 ? rendered : from;
    return {
        mapId, startedAt: now, start, from, entry: { x: entryX, y: entryY }, exit: { x: exitX, y: exitY }, to: { x: toX, y: toY },
        fromFacing: fromFacing as Facing, toFacing: toFacing as Facing,
        revealsUpper: data.revealsUpper === true,
    };
}

/** Follow the actor into the cabin and cut the camera while the lift is fully screened. */
export function sampleLift(lift: LiftTravel | undefined, mapId: string, now: number): LiftFrame | undefined {
    if (!lift || mapId !== lift.mapId || now - lift.startedAt >= LIFT_TRAVEL_MS) return undefined;
    const elapsed = Math.max(0, now - lift.startedAt);
    if (elapsed < ENTER_MS) {
        const t = elapsed / ENTER_MS;
        const entryFacing = facingToward(lift.from, lift.entry, lift.fromFacing);
        const step = DIRECTIONS[entryFacing];
        const door = lift.from.x === lift.entry.x && lift.from.y === lift.entry.y
            ? lift.entry : { x: lift.entry.x - step.x, y: lift.entry.y - step.y };
        const approach = t < .52;
        return {
            phase: 'enter',
            position: approach ? interpolate(lift.start, door, t / .52) : interpolate(door, lift.entry, (t - .52) / .48),
            facing: approach ? facingToward(lift.start, door, entryFacing) : entryFacing, moving: true,
            actorOpacity: Math.min(1, (1 - t) / .28), opacity: Math.max(0, (t - .53) / .47),
            hideUpper: lift.revealsUpper,
        };
    }
    if (elapsed < ENTER_MS + TRAVEL_MS) {
        const entering = elapsed < ENTER_MS + TRAVEL_MS / 2;
        return { phase: 'travel', position: entering ? lift.entry : lift.exit, facing: lift.toFacing, moving: false, actorOpacity: 0, opacity: 1, hideUpper: false };
    }
    const t = (elapsed - ENTER_MS - TRAVEL_MS) / EXIT_MS;
    const walking = Math.max(0, (t - .14) / .86);
    return {
        phase: 'exit', position: interpolate(lift.exit, lift.to, walking), facing: lift.toFacing, moving: walking > 0,
        actorOpacity: Math.min(1, t / .38), opacity: Math.max(0, 1 - t / .40),
        hideUpper: false,
    };
}
