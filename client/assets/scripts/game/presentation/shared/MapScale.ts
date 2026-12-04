/** FC map cells and map actors both use a 16x16 source-pixel box.
 * The project displays each original pixel as a 2x2 block. Atlas padding
 * and export upscaling must not change the actor-to-cell ratio.
 * Reference: MetalMaxRe TileSetHelper.parsePlayerMoveImage / generateMapImage.
 */
export const FC_MAP_CELL_PIXELS = 16;
export const MAP_PIXEL_SCALE = 2;
export const MAP_TILE_SIZE = FC_MAP_CELL_PIXELS * MAP_PIXEL_SCALE;
export const MAP_UNIT_SIZE = MAP_TILE_SIZE;
/** Animation playback rate, independent of the cell movement cadence. */
export const MAP_MOVEMENT_FRAME_RATE = 0.5;
export const MAP_MOVE_TAIL_MS = 320;
/** Time between repeated one-cell moves while a direction is held. */
export const MAP_MOVE_REPEAT_SECONDS = 0.28;
export const DIRECTION_TAP_SECONDS = 0.095;
export const WALK_TILES_PER_SECOND = 4.25;
export const DRIVE_TILES_PER_SECOND = 4.75;
export const MAP_CONTINUOUS_PULSE_MS = 55;

/** Travel only for the part of the frame beyond the stationary turn threshold. */
export function heldTravelDistance(heldBefore: number, dt: number, driving: boolean): number {
    const movingTime = Math.max(0,Math.min(dt,heldBefore+dt-DIRECTION_TAP_SECONDS));
    return movingTime * (driving ? DRIVE_TILES_PER_SECOND : WALK_TILES_PER_SECOND);
}

/** Top-left rectangle in viewport pixels, shared by Canvas and Cocos. */
export function mapUnitRect(x: number, y: number, cameraX: number, cameraY: number, yOffset = 0, pixelsPerTile = MAP_TILE_SIZE):
    { x: number; y: number; w: number; h: number } {
    const displayScale = MAP_TILE_SIZE / pixelsPerTile;
    return { x: Math.round((x - cameraX) * pixelsPerTile) * displayScale,
        y: Math.round((y - cameraY) * pixelsPerTile) * displayScale + Math.round(yOffset), w: MAP_UNIT_SIZE, h: MAP_UNIT_SIZE };
}
