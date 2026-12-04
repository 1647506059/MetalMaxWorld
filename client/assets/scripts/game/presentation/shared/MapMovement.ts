import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { HERO } from '../../simulation/contracts/Contracts';
import type { DomainEvent, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { MAP_MOVE_REPEAT_SECONDS, MAP_TILE_SIZE } from './MapScale';
import type { Facing } from '../../content/definitions/MapDefinition';
import { continuousPoint } from '../../simulation/Movement';

interface Point { x: number; y: number; mapId: string }

/** Display-only travel along the committed grid path, at a constant speed.
 * A queued turn passes through the corner rather than cutting across a wall.
 */
export class MapMotion {
    private current: Point | null = null;
    private target: Point | null = null;
    private path: Point[] = [];
    private time = 0;
    get moving(): boolean { return this.path.length > 0; }
    facing(fallback: Facing): Facing {
        if (!this.current || !this.path.length) return fallback;
        const next = this.path[0], dx = next.x-this.current.x, dy = next.y-this.current.y;
        return dx > 0 ? 'east' : dx < 0 ? 'west' : dy > 0 ? 'south' : 'north';
    }
    reset(point: Readonly<Point>, now: number): void {
        this.current = { ...point }; this.target = { ...point }; this.path = []; this.time = now;
    }
    observe(point: Readonly<Point>, now: number, animate: boolean): void {
        this.advance(now);
        const last = this.target;
        if (!last) { this.reset(point, now); return; }
        if (point.mapId === last.mapId && point.x === last.x && point.y === last.y) return;
        const distance = Math.abs(point.x - last.x) + Math.abs(point.y - last.y);
        if (!animate || point.mapId !== last.mapId || distance !== 1 || this.path.length >= 3) {
            this.reset(point, now); return;
        }
        this.target = { ...point }; this.path.push({ ...point });
    }
    sample(now: number): Point {
        this.advance(now);
        return { ...this.current! };
    }
    private advance(now: number): void {
        let distance = Math.max(0, now - this.time) / (MAP_MOVE_REPEAT_SECONDS * 1000);
        this.time = now;
        while (this.current && this.path.length && distance > 0) {
            const next = this.path[0], dx = next.x - this.current.x, dy = next.y - this.current.y;
            const remaining = Math.abs(dx) + Math.abs(dy);
            if (distance + 1e-9 >= remaining) {
                this.current = { ...next }; this.path.shift(); distance -= remaining;
            } else {
                this.current.x += dx / remaining * distance;
                this.current.y += dy / remaining * distance;
                break;
            }
        }
    }
}

/** Both hosts observe the same domain events; no render position is saved. */
export class MapMovement {
    readonly hero = new MapMotion();
    readonly tank = new MapMotion();
    observe(snapshot: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]>, now: number): void {
        const hero = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = activeVehicle(snapshot);
        const heroPoint = {mapId:hero.position!.mapId,...continuousPoint(hero.position!)};
        const tankPoint = {mapId:tank.position!.mapId,...continuousPoint(tank.position!)};
        const snap = !!snapshot.battle || events.some(e => ['PositionAdvanced', 'TravelModeChanged', 'BattleFinished', 'TransitionCommitted'].includes(e.type));
        if (snap) { this.hero.reset(heroPoint, now); this.tank.reset(tankPoint, now); return; }
        const moved = events.some(e => e.type === 'Moved');
        this.hero.observe(heroPoint, now, moved);
        this.tank.observe(tankPoint, now, moved && hero.driver!.mode === 'drive');
    }
}

/** Pixel-aligned camera coordinates keep source pixels sharp during scrolling. */
export function mapCamera(point: Readonly<{x:number;y:number}>, view: {originX:number;originY:number;width:number;height:number},
    cols: number, rows: number, pixelsPerTile = MAP_TILE_SIZE, focusInterior = false): {x:number;y:number} {
    const align = (position: number, origin: number, cells: number, visible: number): number => {
        if (focusInterior) return Math.round((position + .5 - visible / 2) * pixelsPerTile) / pixelsPerTile;
        if (visible > cells) return Math.round((origin + (cells - visible) / 2) * pixelsPerTile) / pixelsPerTile;
        const anchor = Math.round(position * pixelsPerTile) - Math.round(visible * pixelsPerTile / 2);
        const last = Math.floor((origin + cells - visible) * pixelsPerTile);
        return Math.max(origin * pixelsPerTile, Math.min(last, anchor)) / pixelsPerTile;
    };
    return { x: align(point.x, view.originX, view.width, cols), y: align(point.y, view.originY, view.height, rows) };
}
