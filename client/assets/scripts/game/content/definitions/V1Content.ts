import type { MapRegistry } from './MapDefinition';
export interface MapView {
    width: number; height: number; originX: number; originY: number;
    atlas: 'world' | 'town' | 'interior'; firstGid: number;
    layers: Array<{ name: string; data: number[] }>;
    pickupDecorFlags?: Record<number, string>;
    decorUnlockFlags?: Record<number, string>;
    worldSurvey?: string;
}
/** Loaded by the host; simulation receives only maps, never textures or views. */
export interface V1Content {
    version: string;
    maps: MapRegistry;
    views: Record<string, MapView>;
    waterAnimations: Array<{ localId: number; frames: Array<{ localId: number; durationMs: number }> }>;
}
