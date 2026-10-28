import { JsonAsset, resources, Texture2D } from 'cc';
import type { V1Content } from '../../content/definitions/V1Content';
export interface FrameRect { x: number; y: number; w: number; h: number }
export interface AnimationData {
    frames: Record<string, { frame: FrameRect; atlas?: string }>;
    animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }>;
}
export interface MonsterData { monsters: Array<{ id: string; frames: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } }> }> }
export interface V1Resources {
    content: V1Content;
    hero: AnimationData;
    tank: AnimationData;
    monsters: MonsterData;
    textures: Record<string, Texture2D>;
    dispose(): void;
}
/** Host-only loading and leases. Pure gameplay never imports this module. */
export async function loadV1Resources(): Promise<V1Resources> {
    const leases: Array<JsonAsset | Texture2D> = [];
    try {
        const json = async <T>(name: string): Promise<T> => {
            const asset = await new Promise<JsonAsset>((resolve, reject) => resources.load(`gameplay/v1/${name}`, JsonAsset,
                (error, value) => error ? reject(error) : resolve(value)));
            asset.addRef(); leases.push(asset); return asset.json as unknown as T;
        };
        const content = await json<V1Content>('region01'), hero = await json<AnimationData>('hero-animations'),
            tank = await json<AnimationData>('tank-animations'), monsters = await json<MonsterData>('monsters-animations');
        const textures: Record<string, Texture2D> = {};
        for (const name of ['world-atlas', 'town-atlas', 'hero-atlas', 'tank-map-atlas', 'tank-battle-atlas', 'monsters-atlas']) {
            const texture = await new Promise<Texture2D>((resolve, reject) => resources.load(`gameplay/v1/${name}/texture`, Texture2D,
                (error, value) => error ? reject(error) : resolve(value)));
            texture.addRef(); leases.push(texture); texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
            textures[name] = texture;
        }
        let disposed = false;
        return { content, hero, tank, monsters, textures,
            dispose(): void { if (!disposed) { disposed = true; leases.forEach(asset => asset.decRef()); } } };
    } catch (error) { leases.forEach(asset => asset.decRef()); throw error; }
}
export function animationFrame(data: AnimationData, name: string, clockMs: number): FrameRect {
    const clip = data.animations[name], total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? clockMs % total : Math.min(clockMs, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return data.frames[clip.frames[i]].frame;
}
