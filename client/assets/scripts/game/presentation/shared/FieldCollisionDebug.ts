import { contains, movementBarrier } from '../../content/definitions/MapDefinition';
import type { Bounds, MapDefinition, Point } from '../../content/definitions/MapDefinition';
import { MAP_TILE_SIZE as TILE } from './MapScale';

export type FieldCollisionKind = 'both' | 'walk' | 'drive' | 'blocked';
export const fieldCollisionKinds = ['both','walk','drive','blocked'] as const;

export const fieldCollisionColors: Record<FieldCollisionKind, string> = {
    both: '#6ecf8e', walk: '#f0cb61', drive: '#6caff4', blocked: '#f26f76',
};
export const fieldCollisionLabels: Record<FieldCollisionKind, string> = {
    both: '人车可走', walk: '仅步行', drive: '仅战车', blocked: '阻挡',
};
export const FIELD_COLLISION_TINT = .3, FIELD_COLLISION_MARK = .9;

export interface FieldCollisionCell extends Bounds {
    tileX: number;
    tileY: number;
    kind: FieldCollisionKind;
}

/** Classify visible destination anchors, using the same footprint and gates as movement. */
export function projectFieldCollision(map: MapDefinition, flags: Readonly<Record<string, boolean>>,
    camera: Point, width: number, height: number): FieldCollisionCell[] {
    const cells: FieldCollisionCell[] = [];
    const originX = map.originX ?? 0, originY = map.originY ?? 0;
    const left = Math.round(camera.x*TILE), top = Math.round(camera.y*TILE);
    const firstX = Math.max(originX,Math.floor(left/TILE));
    const firstY = Math.max(originY,Math.floor(top/TILE));
    const endX = Math.min(originX+map.width,Math.ceil((left+width)/TILE));
    const endY = Math.min(originY+map.height,Math.ceil((top+height)/TILE));
    const hidden = map.concealedAreas?.filter(area=>!flags[area.requiresFlag]) || [];
    const size = map.vehicleFootprint || 1;
    for (let tileY = firstY; tileY < endY; tileY++) for (let tileX = firstX; tileX < endX; tileX++) {
        const point = {x:tileX,y:tileY};
        if (hidden.some(area=>contains(area,point))) continue;
        // A footprint touching an undiscovered area cannot reveal its collision data.
        const hiddenFootprint = hidden.some(area=>tileX < area.x+area.width && tileX+size > area.x &&
            tileY < area.y+area.height && tileY+size > area.y);
        const walk = !movementBarrier(map,point,'walk',flags);
        const drive = !hiddenFootprint && !movementBarrier(map,point,'drive',flags);
        const pixelX = tileX*TILE-left, pixelY = tileY*TILE-top;
        const x = Math.max(0,pixelX), y = Math.max(0,pixelY);
        const clippedWidth = Math.min(width,pixelX+TILE)-x;
        const clippedHeight = Math.min(height,pixelY+TILE)-y;
        if (clippedWidth <= 0 || clippedHeight <= 0) continue;
        cells.push({tileX,tileY,kind:walk ? (drive ? 'both' : 'walk') : (drive ? 'drive' : 'blocked'),
            x,y,width:clippedWidth,height:clippedHeight});
    }
    return cells;
}

/** Cache full cells through fractional scrolling. Hosts offset and clip the extra edge cells. */
export class FieldCollisionWindow {
    private map?: MapDefinition;
    private key = '';
    private cells: FieldCollisionCell[] = [];

    sample(map: MapDefinition, flags: Readonly<Record<string, boolean>>, camera: Point,
        width: number, height: number): readonly FieldCollisionCell[] {
        const x = Math.floor(camera.x), y = Math.floor(camera.y);
        const key = `${x},${y},${width},${height},${JSON.stringify(flags)}`;
        if (map !== this.map || key !== this.key) {
            this.map = map;
            this.key = key;
            this.cells = projectFieldCollision(map,flags,{x,y},width+TILE,height+TILE);
        }
        return this.cells;
    }
}
