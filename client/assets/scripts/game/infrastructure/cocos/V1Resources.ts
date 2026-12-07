import { AudioClip, JsonAsset, resources, Texture2D } from 'cc';
import type { WorldChunkFiles } from '../../application/WorldChunkResidency';
import type { PlayableWorldChunk, WorldChunkManifest } from '../../content/world/WorldGrid';
import type { V1Content } from '../../content/definitions/V1Content';
import type { TankMapAnimationMeta } from '../../presentation/shared/TankMapPose';
import type { BattleVisualData, BattleTankArt } from '../../presentation/shared/BattleScene';
import { fieldSign } from '../../presentation/shared/FieldArt';
export interface FrameRect { x: number; y: number; w: number; h: number }
export interface AnimationData {
    meta?: BattleTankArt & TankMapAnimationMeta;
    frames: Record<string, { frame: FrameRect; atlas?: string }>;
    animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }>;
}
export interface MonsterData { monsters: Array<{ id: string; frames: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } }> }> }
export interface V1Resources {
    content: V1Content;
    worldChunks: WorldChunkFiles;
    hero: AnimationData;
    tank: AnimationData;
    monsters: MonsterData;
    battle: BattleVisualData;
    sounds: Record<string, AudioClip>;
    music: Record<'field' | 'battle', AudioClip>;
    textures: Record<string, Texture2D>;
    dispose(): void;
}
/** Host-only loading and leases. Pure gameplay never imports this module. */
export async function loadV1Resources(): Promise<V1Resources> {
    const leases: Array<JsonAsset | Texture2D | AudioClip> = [];
    try {
        const json = async <T>(name: string): Promise<T> => {
            const asset = await new Promise<JsonAsset>((resolve, reject) => resources.load(`gameplay/v1/${name}`, JsonAsset,
                (error, value) => error ? reject(error) : resolve(value)));
            asset.addRef(); leases.push(asset); return asset.json as unknown as T;
        };
        const content = await json<V1Content>('region01'), worldChunkManifest = await json<WorldChunkManifest>('world-chunks'), hero = await json<AnimationData>('hero-animations'),
            tank = await json<AnimationData>('tank-animations'), monsters = await json<MonsterData>('monsters-animations'),
            battle = await json<BattleVisualData>('battle-data');
        const textures: Record<string, Texture2D> = {};
        const texturePaths = ['world-atlas', 'town-atlas', 'interior-atlas', 'hero-atlas', 'tank-map-atlas', 'tank-battle-atlas', 'monsters-atlas', 'battle-backgrounds', 'battle-effects']
            .map(name => ({name,path:'gameplay/v1/'+name}));
        for (const role of ['merchant','guard','assistant']) for (const frame of [0,1])
            texturePaths.push({name:role+frame,path:'characters/animation_delivery_v02/'+role+'/frames/native/down.idle.'+frame});
        const signImages = new Set<string>();
        for (const map of Object.values(content.maps)) for (const object of map.objects) {
            const { imageKey } = fieldSign(map, object);
            if (imageKey) signImages.add(imageKey);
        }
        for (const name of signImages) texturePaths.push({name,path:'gameplay/interaction/'+name});
        for (const {name,path} of texturePaths) {
            const texture = await new Promise<Texture2D>((resolve, reject) => resources.load(path+'/texture', Texture2D,
                (error, value) => error ? reject(error) : resolve(value)));
            texture.addRef(); leases.push(texture); texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
            textures[name] = texture;
        }
        const sounds: Record<string, AudioClip> = {};
        const audio = async (resource: string): Promise<AudioClip> => {
            const clip = await new Promise<AudioClip>((resolve, reject) => resources.load(`gameplay/v1/${resource.replace(/\.(wav|mp3|ogg)$/i, '')}`, AudioClip,
                (error, value) => error ? reject(error) : resolve(value)));
            clip.addRef(); leases.push(clip); return clip;
        };
        for (const [name, resource] of Object.entries(battle.sounds || {})) sounds[name] = await audio(resource);
        const music = { field: await audio('music-field'), battle: await audio('music-battle') };
        let disposed = false;
        const worldChunks: WorldChunkFiles = {
            manifest: worldChunkManifest,
            async load(key) {
                const entries = worldChunkManifest.chunks;
                const path = Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : undefined;
                if (!path || disposed) throw new Error('区块资源无法读取：' + key);
                const asset = await new Promise<JsonAsset>((resolve, reject) => resources.load('gameplay/v1/' + path, JsonAsset,
                    (error, value) => error ? reject(error) : resolve(value)));
                asset.addRef();
                let released = false;
                const release = (): void => {
                    if (!released) { released = true; asset.decRef(); }
                };
                if (disposed) {
                    release();
                    throw new Error('区块资源已关闭：' + key);
                }
                return { chunk: asset.json as unknown as PlayableWorldChunk, release };
            },
        };
        return { content, worldChunks, hero, tank, monsters, battle, sounds, music, textures,
            dispose(): void { if (!disposed) { disposed = true; leases.forEach(asset => asset.decRef()); } } };
    } catch (error) { leases.forEach(asset => asset.decRef()); throw error; }
}
export function animationFrame(data: AnimationData, name: string, clockMs: number): FrameRect {
    const clip = data.animations[name], total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? clockMs % total : Math.min(clockMs, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return data.frames[clip.frames[i]].frame;
}
