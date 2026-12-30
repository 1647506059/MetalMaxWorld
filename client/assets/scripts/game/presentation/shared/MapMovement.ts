import { activeVehicle } from '../../simulation/ecs/EntityQueries';
import { HERO } from '../../simulation/contracts/Contracts';
import type { DomainEvent, Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { gridStepSeconds, MAP_MOVE_REPEAT_SECONDS, MAP_TILE_SIZE, MAP_PIXEL_SCALE } from './MapScale';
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
    private stepMs = MAP_MOVE_REPEAT_SECONDS * 1000;
    get moving(): boolean { return this.path.length > 0; }
    get phase(): number {
        if (!this.current || !this.path.length) return 0;
        const next = this.path[0];
        return 1 - Math.abs(next.x-this.current.x) - Math.abs(next.y-this.current.y);
    }
    facing(fallback: Facing): Facing {
        if (!this.current || !this.path.length) return fallback;
        const next = this.path[0], dx = next.x-this.current.x, dy = next.y-this.current.y;
        return dx > 0 ? 'east' : dx < 0 ? 'west' : dy > 0 ? 'south' : 'north';
    }
    reset(point: Readonly<Point>, now: number): void {
        this.current = { ...point }; this.target = { ...point }; this.path = []; this.time = now;
    }
    observe(point: Readonly<Point>, now: number, animate: boolean, stepSeconds = MAP_MOVE_REPEAT_SECONDS): void {
        this.advance(now);
        const last = this.target;
        if (!last) { this.reset(point, now); return; }
        if (point.mapId === last.mapId && point.x === last.x && point.y === last.y) return;
        const distance = Math.abs(point.x - last.x) + Math.abs(point.y - last.y);
        if (!animate || point.mapId !== last.mapId || distance !== 1 || this.path.length >= 3) {
            this.reset(point, now); return;
        }
        this.stepMs = stepSeconds * 1000;
        this.target = { ...point }; this.path.push({ ...point });
    }
    sample(now: number): Point {
        this.advance(now);
        return { ...this.current! };
    }
    private advance(now: number): void {
        let distance = Math.max(0, now - this.time) / this.stepMs;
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

interface MountChange {
    start: number;
    from: Point;
    to: Point;
    boarding: boolean;
    rolling: boolean;
    facing: Facing;
}

/** Stand just off the hatch when sharing a tile. Fade out only the offset on the first step. */
export function riderOffset(actor: Pick<Point,'x'|'y'>, tank: Pick<Point,'x'|'y'>, hatch = 0) {
    const overlap = Math.max(0, 1 - Math.abs(actor.x-tank.x) - Math.abs(actor.y-tank.y));
    const stand = overlap * (1-hatch);
    return { x:Math.round(5*stand)*MAP_PIXEL_SCALE, y:Math.round(3*stand - 5*hatch)*MAP_PIXEL_SCALE };
}

/** Both hosts observe the same domain events; no render position is saved. */
export class MapMovement {
    readonly hero = new MapMotion();
    readonly tank = new MapMotion();
    private followers = new Map<string, {motion: MapMotion; facing: Facing}>();

    private lastDriver?: {position: Point; driving: boolean};
    private mount?: MountChange;

    /** The command has already committed. Only the field camera and rider take eight frames. */
    sampleMount(now: number) {
        const change = this.mount;
        if (!change) return;
        const progress = Math.max(0,now-change.start)/(1000*gridStepSeconds(true));
        if (progress>=1) { this.mount=undefined; return; }
        const {from,to,boarding,facing} = change;
        const position = {mapId:to.mapId,x:from.x+(to.x-from.x)*progress,y:from.y+(to.y-from.y)*progress};
        const hatch = boarding ? progress : 1-progress;
        return {position, facing, hatch, progress, boarding, rolling:change.rolling};
    }

    sampleFollowers(now: number) {
        const poses = new Map<string, Point & {facing: Facing; moving: boolean; phase: number}>();
        for (const [id,{motion,facing}] of this.followers) {
            const point = motion.sample(now);
            poses.set(id,{...point,facing:motion.facing(facing),moving:motion.moving,phase:motion.phase});
        }
        return poses;
    }
    observe(snapshot: ReadonlyData<Snapshot>, events: ReadonlyData<DomainEvent[]>, now: number): void {
        const hero = snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const tank = activeVehicle(snapshot);
        const heroPoint = {mapId:hero.position!.mapId,...continuousPoint(hero.position!)};
        const tankPoint = {mapId:tank.position!.mapId,...continuousPoint(tank.position!)};
        // A random encounter commits on the same tick as the last tile. Finish that stride
        // under the encounter overlay, including any followers and the camera.
        const snap = (!!snapshot.battle && !snapshot.flags.R01_HUNTER_START) || events.some(e => ['PositionAdvanced', 'TravelModeChanged', 'BattleFinished',
            'TransitionCommitted', 'TransitionAborted'].includes(e.type));
        const moved = events.some(e => e.type === 'Moved');
        const driving = hero.driver!.mode === 'drive';
        const seconds = snapshot.flags.R01_HUNTER_START ? gridStepSeconds(driving) : MAP_MOVE_REPEAT_SECONDS;
        const last = this.lastDriver;
        this.lastDriver = snapshot.flags.R01_HUNTER_START && !snapshot.battle && !snapshot.pending
            ? {position:heroPoint,driving} : undefined;
        if (!this.lastDriver || moved || events.some(e=>['LiftTravel','TransitionAborted','TransitionCommitted',
            'BattleFinished','PositionAdvanced'].includes(e.type))) {
            this.mount=undefined;
        } else if (last && last.driving!==driving && events.some(e=>e.type==='TravelModeChanged')) {
            const from = this.sampleMount(now)?.position ?? this.hero.sample(now);
            const dx = heroPoint.x-from.x, dy = heroPoint.y-from.y;
            // No flight across a map on restore, towing or teleport. For boarding face the hatch
            // only during the step, leaving the chosen driving direction untouched.
            const facing = driving && (dx || dy) ? Math.abs(dx)>Math.abs(dy) ? dx>0 ? 'east' : 'west'
                : dy>0 ? 'south' : 'north' : hero.position!.facing;
            const rolling = !driving && this.tank.moving && heroPoint.x===tankPoint.x && heroPoint.y===tankPoint.y;
            this.mount = from.mapId===heroPoint.mapId && Math.abs(dx)+Math.abs(dy)<=2
                ? {start:now,from,to:heroPoint,boarding:driving,rolling,facing} : undefined;
        } else if (last && (last.driving!==driving || last.position.mapId!==heroPoint.mapId ||
            last.position.x!==heroPoint.x || last.position.y!==heroPoint.y)) this.mount=undefined;
        // Key poses by what is visible, so boarding never blends an actor into a tank.
        const next: typeof this.followers = new Map();
        if (snapshot.flags.R01_HUNTER_START) for (const {components: c} of snapshot.ecs.entities) {
            const id = c.identity?.persistentId, pos = c.position;
            if (!id || !pos || pos.mapId !== heroPoint.mapId) continue;
            const towing = driving && id === hero.driver?.towedVehicleId;
            if (!towing && (!c.partyMember || c.partyMember.recovery === 'down')) continue;
            const key = c.driver?.mode === 'drive' ? c.driver.vehicleId : id;
            const motion = this.followers.get(key)?.motion ?? new MapMotion();
            const point = {mapId:pos.mapId,...continuousPoint(pos)};
            if (snap) motion.reset(point,now);
            else motion.observe(point,now,moved,seconds);
            next.set(key,{motion,facing:pos.facing});
        }
        this.followers = next;
        if (snap) { this.hero.reset(heroPoint, now); this.tank.reset(tankPoint, now); return; }
        this.hero.observe(heroPoint, now, moved, seconds);
        this.tank.observe(tankPoint, now, moved && driving, seconds);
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
