import { FC_MAP_CELL_PIXELS, MAP_PIXEL_SCALE } from '../shared/MapScale';

interface Size { width: number; height: number }

/** Backing-store dimensions follow the stage. A single scale keeps source pixels square. */
export function mapViewport(width: number, height: number, pixelRatio = 1, room?: Size, interior = false, streamed = false) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined;
    const dpr = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr)), pixelHeight = Math.max(1, Math.round(height * dpr));
    const regularCell = Math.max(24, Math.min(48, width / 30, height / 18));
    const interiorCell = interior ? Math.min(64, width / 14, height / 18) : 0;
    const cell = room ? Math.min(80, width / (room.width + 1), height / (room.height + 1)) : Math.max(regularCell, interiorCell);
    const nativePixels = cell * dpr / FC_MAP_CELL_PIXELS;
    // Leave two cells at either edge of the one-chunk margin for interpolation.
    const minScale = streamed ? Math.ceil(Math.max(pixelWidth, pixelHeight) / (60 * FC_MAP_CELL_PIXELS)) : 1;
    const sourceScale = Math.max(minScale, room ? Math.floor(nativePixels) : Math.round(nativePixels));
    return { width: pixelWidth, height: pixelHeight, scale: sourceScale / MAP_PIXEL_SCALE };
}
