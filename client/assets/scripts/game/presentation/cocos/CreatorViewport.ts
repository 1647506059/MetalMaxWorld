import { director, ResolutionPolicy, screen, view } from 'cc';

/** All rectangles are centered in Creator's visible design coordinates. */
export interface ViewportRect { x: number; y: number; width: number; height: number; }
export interface CreatorViewport {
    width: number;
    height: number;
    compact: boolean;
    margin: number;
    scale: number;
    map: ViewportRect;
    rail: ViewportRect;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function creatorViewportFor(cssWidth: number, cssHeight: number, pixelRatio = 1): CreatorViewport {
    const aspect = cssWidth / cssHeight;
    const compact = aspect < 1.3;
    const height = compact ? clamp(620 / aspect, 630, 1620) : clamp(cssHeight, 520, 720);
    const width = height * aspect;
    const margin = compact ? 12 : 16;
    const top = height / 2 - 64, bottom = -height / 2 + margin;
    const contentWidth = width - margin * 2, contentHeight = top - bottom;
    const railWidth = Math.min(contentWidth, 840);
    const railHeight = Math.min(contentHeight, clamp(height * .53, 340, 440));
    return { width, height, compact, margin, scale: cssHeight * pixelRatio / height,
        map: { x: 0, y: (top + bottom) / 2, width: contentWidth, height: contentHeight },
        rail: { x: 0, y: bottom + railHeight / 2, width: railWidth, height: railHeight } };
}

let current = creatorViewportFor(1280, 720);
let previousWidth = 0, previousHeight = 0, previousRatio = 0;

/** One policy for the persistent HUD camera and every regional Canvas. */
export function syncCreatorViewport(): CreatorViewport {
    const frame = screen?.windowSize;
    if (!frame?.width || !frame.height || !view?.setDesignResolutionSize) return current;
    const ratio = screen.devicePixelRatio || 1;
    if (frame.width === previousWidth && frame.height === previousHeight && ratio === previousRatio) return current;
    previousWidth = frame.width; previousHeight = frame.height; previousRatio = ratio;
    current = creatorViewportFor(frame.width / ratio, frame.height / ratio, ratio);
    view.setDesignResolutionSize(current.width, current.height, ResolutionPolicy.SHOW_ALL);
    // Creator's preview can report its final canvas size after the fullscreen resize event.
    const root = director.root, renderWindow = root?.mainWindow;
    if (renderWindow && (renderWindow.width !== frame.width || renderWindow.height !== frame.height)) {
        root.resize(frame.width, frame.height, 1);
    }
    return current;
}
