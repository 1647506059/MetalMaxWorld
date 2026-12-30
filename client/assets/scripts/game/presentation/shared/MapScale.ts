/** FC map cells and map actors both use a 16x16 source-pixel box.
 * The project displays each original pixel as a 2x2 block. Atlas padding
 * and export upscaling must not change the actor-to-cell ratio.
 * Reference: MetalMaxRe TileSetHelper.parsePlayerMoveImage / generateMapImage.
 */
export const FC_MAP_CELL_PIXELS = 16;
export const MAP_PIXEL_SCALE = 2;
export const MAP_TILE_SIZE = FC_MAP_CELL_PIXELS * MAP_PIXEL_SCALE;
export const MAP_UNIT_SIZE = MAP_TILE_SIZE;
/** Map tread playback rate relative to the authored clip. */
export const MAP_MOVEMENT_FRAME_RATE = 0.5;
/** The same interval controls input repeat and visible travel for a committed cell. */
export function gridStepSeconds(driving: boolean): number {
    return driving ? 8 / 60 : 12 / 60;
}
/** Keep the gait continuous across the frame that submits the next grid command. */
export const MAP_GRID_STEP_GRACE_MS = 40;
export const MAP_MOVE_REPEAT_SECONDS = 0.28;
/** Give a stationary tap time to release. A moving corner keeps the shorter buffer. */
export const GRID_FACE_SECONDS = 0.085;
export const GRID_TURN_SECONDS = 0.045;
export const DIRECTION_TAP_SECONDS = 0.095;
export const WALK_TILES_PER_SECOND = 4.25;
export const DRIVE_TILES_PER_SECOND = 4.75;
export const MAP_CONTINUOUS_PULSE_MS = 55;

/** Advance phase during travel and let the displayed rise settle after a stop. */
export class MapGait {
    private time = 0;
    private blendMs = 0;
    get elapsed(): number { return this.time; }
    get strength(): number {
        const blend = this.blendMs / 90;
        return blend * blend * (3 - 2 * blend);
    }

    reset(): void {
        this.time = 0;
        this.blendMs = 0;
    }

    advance(ms: number, moving: boolean, rate = 1): void {
        if (moving) this.time += ms * rate;
        this.blendMs = Math.max(0, Math.min(90, this.blendMs + (moving ? ms : -ms)));
    }
}

/** Keep one walking step or two-frame tread cycle aligned with one grid cell. */
export function gridGaitRate(driving: boolean, cycleMs: number): number {
    const clipRate = driving ? MAP_MOVEMENT_FRAME_RATE : 1;
    return cycleMs / (gridStepSeconds(driving) * 1000 * clipRate);
}

/** Continuous lift within one movement cycle, measured in display pixels. */
export function mapMotionLift(elapsed: number, period: number, height: number): number {
    const phase = elapsed % period / period;
    const rise = Math.sin(Math.PI * phase);
    return height * rise * rise;
}

/** Select a whole source-pixel scale and keep the camera within its resident chunks. */
export function mapPixelZoom(width: number, height: number, ratio: number, dpr: number,
    streamed: boolean, interior: boolean, room?: {width: number; height: number}): number {
    const displayWidth = width * ratio / dpr, displayHeight = height * ratio / dpr;
    // Keep a readable walking radius around the party, including on a wide desktop.
    const regularCell = Math.max(24, Math.min(48, displayWidth / 22, displayHeight / 14));
    const interiorCell = interior ? Math.min(64, displayWidth / 14, displayHeight / 18) : 0;
    const cell = room ? Math.min(80, displayWidth / (room.width + 1), displayHeight / (room.height + 1))
        : Math.max(regularCell, interiorCell);
    const minimum = streamed ? Math.ceil(Math.max(width, height) * ratio / (60 * FC_MAP_CELL_PIXELS)) : 1;
    const pixels = cell * dpr / FC_MAP_CELL_PIXELS;
    const sourceScale = Math.max(minimum, room ? Math.floor(pixels) : Math.round(pixels));
    return sourceScale * FC_MAP_CELL_PIXELS / (MAP_TILE_SIZE * ratio);
}

/** Travel only for the part of the frame beyond the stationary turn threshold. */
export function heldTravelDistance(heldBefore: number, dt: number, driving: boolean): number {
    const movingTime = Math.max(0,Math.min(dt,heldBefore+dt-DIRECTION_TAP_SECONDS));
    return movingTime * (driving ? DRIVE_TILES_PER_SECOND : WALK_TILES_PER_SECOND);
}

/** Top-left rectangle in viewport pixels. */
export function mapUnitRect(x: number, y: number, cameraX: number, cameraY: number, yOffset = 0, pixelsPerTile = MAP_TILE_SIZE):
    { x: number; y: number; w: number; h: number } {
    const displayScale = MAP_TILE_SIZE / pixelsPerTile;
    return { x: Math.round((x - cameraX) * pixelsPerTile) * displayScale,
        y: Math.round((y - cameraY) * pixelsPerTile) * displayScale + yOffset, w: MAP_UNIT_SIZE, h: MAP_UNIT_SIZE };
}
