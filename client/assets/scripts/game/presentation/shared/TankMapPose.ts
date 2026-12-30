import type { TrackRect, TankHeading, TrackMotion } from './TankTrackMotion';
import { vehicleArtTemplate, vehicleModel, vehiclePaint } from '../../content/definitions/VehicleModels';
import { chapterItems } from '../../content/definitions/ChapterItems';
import type { Components } from '../../simulation/contracts/Contracts';
import { mapMotionLift, MAP_UNIT_SIZE, MAP_MOVEMENT_FRAME_RATE } from './MapScale';
export { vehiclePaint };
export { tankMapGun } from './TankSecondaryGun';
/** One 32px world tile, sampled from the active tank atlas. */
export const TANK_MAP_SIZE = MAP_UNIT_SIZE;
export const TANK_MAP_SCALE = TANK_MAP_SIZE / 64;
export interface TankMapAnimationMeta {
    mapAnimationMode?: string;
    mapGroundedFrames?: boolean;
    trackMotion?: TrackMotion;
}
interface TankAnimation {
    meta?: TankMapAnimationMeta;
    frames: Record<string, { frame: TrackRect }>;
    animations: Record<string, { frames: readonly string[]; durationsMs: readonly number[]; loop: boolean }>;
}

/** The suspension follows the drive phase independently of the atlas frame. */
export function tankMapPose(data: TankAnimation, heading: TankHeading, drivingTime: number,
    moving: boolean, strength = Number(moving)): { frame: TrackRect; yOffset: number } {
    const sourceFrames = data.meta?.mapAnimationMode === 'source-frames';
    const clip = data.animations[`${heading}.${sourceFrames || moving && !data.meta?.trackMotion ? 'drive' : 'idle'}`];
    const total = clip.durationsMs.reduce((sum, ms) => sum + ms, 0);
    const clipTime = Math.max(0, drivingTime) * MAP_MOVEMENT_FRAME_RATE;
    let t = clipTime % total, index = 0;
    while (index < clip.frames.length - 1 && t >= clip.durationsMs[index]) t -= clip.durationsMs[index++];
    const lift = sourceFrames && !data.meta?.mapGroundedFrames ? mapMotionLift(clipTime,total,2 * strength) : 0;
    return { frame: data.frames[clip.frames[index]].frame, yOffset: 0 - lift };
}

export function modelMapTexture(templateId: string | undefined): string | undefined {
    const model = vehicleModel(templateId);
    return model && model.number !== '01' ? 'vehicle-map.' + model.key : undefined;
}

const headingColumn: Record<TankHeading, number> = {down:0,left:1,right:2,up:3};

/** All cars occupy one tile. HD sheets use the same two-frame tread cycle as the lead car.
 * The editor can still be serving the former 16px sheet during a live resource refresh. */
export function modelMapFrame(width: number, height: number, heading: TankHeading, moving: boolean,
    drivingTime: number): TrackRect | undefined {
    const cell = width / 4;
    if ((cell !== 64 && cell !== 16) || (height !== cell && height !== cell * 2)) return;
    const frameMs = cell === 64 ? 100 : 130;
    const row = height === cell * 2 && moving
        ? Math.floor(Math.max(0,drivingTime) * MAP_MOVEMENT_FRAME_RATE / frameMs) % 2 : 0;
    return {x:headingColumn[heading] * cell,y:row * cell,w:cell,h:cell};
}

export type MapLoadout = Readonly<Pick<Components['vehicle'], 'mainGun' | 'secondaryGun' | 'special'>>;
export interface MapVehicleSprite<T> { key: string; texture: T; frame: TrackRect; paint?: string }
export interface MapVehicleLayer<T> extends MapVehicleSprite<T> {
    /** Top of the source slice in the destination's 64px vehicle cell. */
    top: number;
}
interface MapVehiclePose<T> extends MapVehicleSprite<T> {
    yOffset: number;
    layers?: readonly MapVehicleLayer<T>[];
}

const HULL_AND_GUNS = 'vehicle-map.00-guns';
const AUXILIARIES = 'vehicle-map.00-aux';
const specialTop = {down:0,left:10,right:10,up:28};
const secondaryTop = {down:12,left:0,right:0,up:8};

function sourceIndex(itemId: string, first: number, last: number): number | undefined {
    const source = chapterItems[itemId]?.sourceId;
    const value = parseInt(source ?? '',16);
    return value>=first && value<=last ? value-first : undefined;
}

/** Each block holds four consecutive directions, in rows of eight blocks. */
function partFrame(block: number, heading: TankHeading, height: number): TrackRect {
    return {x:block%8*256+headingColumn[heading]*64,y:Math.floor(block/8)*height,w:64,h:height};
}

function layeredMapPose<T extends {width:number; height:number}>(
    textures: Readonly<Record<string,T>>, row: number, loadout: MapLoadout,
    heading: TankHeading, drivingTime: number, moving: boolean, strength: number
): MapVehiclePose<T> | undefined {
    const hulls = textures[HULL_AND_GUNS], accessories = textures[AUXILIARIES];
    if (hulls?.width!==2048 || accessories?.width!==2048)
        return;
    const localParts = hulls.height===1664 && accessories.height===1216;
    // Creator can serve the previous sheets until both replacements finish importing.
    if (!localParts && (hulls.height!==1600 || accessories.height!==1152)) return;

    const main = loadout.mainGun==='item.gravel.fold'
        ? (localParts ? 20 : 1)
        : sourceIndex(loadout.mainGun,0x41,0x54);
    const special = loadout.special ? sourceIndex(loadout.special,0x55,0x64) : undefined;
    const secondary = loadout.secondaryGun==='item.bridge.riveter'
        ? (localParts ? 16 : 0)
        : (loadout.secondaryGun ? sourceIndex(loadout.secondaryGun,0x65,0x74) : undefined);
    if ((loadout.mainGun && main===undefined) || (loadout.special && special===undefined) ||
        (loadout.secondaryGun && secondary===undefined)) return;

    const base = row*(localParts ? 23 : 22);
    const auxiliaryBase = row*(localParts ? 33 : 32);
    const drivePhase = modelMapFrame(256,128,heading,moving || row===0,drivingTime)!.y / 64;
    const layers: MapVehicleLayer<T>[] = [];
    if (special!==undefined) layers.push({key:AUXILIARIES,texture:accessories,
        frame:partFrame(auxiliaryBase+special,heading,32),top:specialTop[heading]});
    if (main!==undefined) layers.push({key:HULL_AND_GUNS,texture:hulls,
        frame:partFrame(base+2+main,heading,64),top:0});
    if (secondary!==undefined) layers.push({key:AUXILIARIES,texture:accessories,
        frame:partFrame(auxiliaryBase+16+secondary,heading,32),top:secondaryTop[heading]});
    const lift = row===0 ? mapMotionLift(Math.max(0,drivingTime)*MAP_MOVEMENT_FRAME_RATE,200,2*strength) : 0;
    return {key:HULL_AND_GUNS,texture:hulls,frame:partFrame(base+drivePhase,heading,64),yOffset:0-lift,layers};
}

/** One selection for the player, parked and following cars, and the party icons.
 * A vehicle awaiting discovery has no installed inventory and uses its stock sheet. */
export function vehicleMapPose<T extends {width:number; height:number}>(
    textures: Readonly<Record<string,T>>, templateId: string | undefined, loadout: MapLoadout | undefined,
    heading: TankHeading, drivingTime: number, moving: boolean, strength = Number(moving)): MapVehiclePose<T> | undefined {
    const number=vehicleModel(vehicleArtTemplate(templateId))?.number;
    if (number && loadout) {
        const pose = layeredMapPose(textures,Number(number)-1,loadout,heading,drivingTime,moving,strength);
        if (pose) {
            const paint = vehiclePaint(templateId);
            if (paint) {
                pose.paint = paint;
                // The hull and its main barrel carry the same enamel. Roof weapons keep their metal finish.
                for (const layer of pose.layers ?? []) if (layer.key===HULL_AND_GUNS) layer.paint = paint;
            }
            return pose;
        }
    }
    const key=modelMapTexture(templateId);
    if (!key) return;
    const texture=textures[key];
    const frame=texture && modelMapFrame(texture.width,texture.height,heading,moving,drivingTime);
    if (frame) return {key,texture,frame,yOffset:0};
}
