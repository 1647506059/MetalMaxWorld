import { assetManager, AudioClip, ImageAsset, JsonAsset, resources, Texture2D } from 'cc';
import type { WorldChunkFiles } from '../../application/WorldChunkResidency';
import type { PlayableWorldChunk, WorldChunkManifest } from '../../content/world/WorldGrid';
import type { V1Content } from '../../content/definitions/V1Content';
import { vehicleClips } from '../../presentation/shared/VehicleSound';
import type { TankMapAnimationMeta } from '../../presentation/shared/TankMapPose';
import type { BattleVisualData, BattleTankArt, BattleSceneAssets } from '../../presentation/shared/BattleScene';
import { OPENING_PLATES } from '../../presentation/shared/OpeningSequence';
import { fieldSign } from '../../presentation/shared/FieldArt';

// Scoped to this module by the opt-in browser preview while Creator is still importing map edits.
declare const __MMW_LOCAL_MAPS__: Readonly<Record<string, unknown>> | undefined;
declare const __MMW_LOCAL_CUES__: Readonly<Record<string, string>> | undefined;

declare const __MMW_LOCAL_PLATES__: Readonly<Record<string,string>> | undefined;

export interface FrameRect { x: number; y: number; w: number; h: number }
export interface AnimationData {
    meta?: BattleTankArt & TankMapAnimationMeta;
    frames: Record<string, { frame: FrameRect; atlas?: string }>;
    animations: Record<string, { frames: string[]; durationsMs: number[]; loop: boolean }>;
}
export type MonsterData = BattleSceneAssets['monsters'];
export type V1Music = Record<'field' | 'battle', AudioClip> &
    Partial<Record<'title' | 'town' | 'home' | 'encounter' | 'drive' | 'opening', AudioClip>>;
export interface V1Resources {
    content: V1Content;
    worldChunks: WorldChunkFiles;
    hero: AnimationData;
    tank: AnimationData;
    monsters: MonsterData;
    battle: BattleVisualData;
    sounds: Record<string, AudioClip>;
    narration?: AudioClip;
    music: V1Music;
    textures: Record<string, Texture2D>;
    dispose(): void;
}
/** Host-only loading and leases. Pure gameplay never imports this module. */
export async function loadV1Resources(): Promise<V1Resources> {
    const maps = typeof __MMW_LOCAL_MAPS__ === 'undefined' ? undefined : __MMW_LOCAL_MAPS__;
    const data = (name: string, asset: JsonAsset): unknown => maps?.[name] ?? asset.json;
    const leases: Array<JsonAsset | Texture2D | AudioClip> = [];
    const localUrls: string[] = [];
    const releaseAll = () => {
        leases.forEach(asset => asset.decRef());
        localUrls.forEach(url=>URL.revokeObjectURL(url));
    };
    try {
        const json = async <T>(name: string): Promise<T> => {
            const asset = await new Promise<JsonAsset>((resolve, reject) => resources.load(`gameplay/v1/${name}`, JsonAsset,
                (error, value) => error ? reject(error) : resolve(value)));
            asset.addRef(); leases.push(asset); return data(name, asset) as T;
        };
        const content = await json<V1Content>('region01'), worldChunkManifest = await json<WorldChunkManifest>('world-chunks'), hero = await json<AnimationData>('hero-animations'),
            tank = await json<AnimationData>('tank-animations'), atlas = await json<MonsterData>('monsters-animations'),
            battle = await json<BattleVisualData>('battle-data');
        const textures: Record<string, Texture2D> = {};
        const plates = typeof __MMW_LOCAL_PLATES__ === 'undefined' ? undefined : __MMW_LOCAL_PLATES__;
        const texturePaths = ['world-atlas', 'town-atlas', 'interior-atlas', 'hero-atlas', 'tank-map-atlas', 'tank-battle-atlas', 'monsters-atlas', 'battle-backgrounds', 'battle-effects']
            .map(name => ({name,path:'gameplay/v1/'+name}));
        for (const role of ['merchant','guard','assistant']) {
            for (const direction of ['down','up','left','right']) for (const frame of [0,1]) {
                const clip = direction+'.idle.'+frame;
                texturePaths.push({name:role+'.'+clip,path:'characters/animation_delivery_v02/'+role+'/frames/native/'+clip});
            }
        }
        const signImages = new Set<string>();
        for (const map of Object.values(content.maps)) for (const object of map.objects) {
            const { imageKey } = fieldSign(map, object);
            if (imageKey) signImages.add(imageKey);
        }
        for (const name of signImages) texturePaths.push({name,path:'gameplay/interaction/'+name});
        for (const {name,path} of texturePaths) {
            if (plates?.[name]) continue;
            const texture = await new Promise<Texture2D>((resolve, reject) => resources.load(path+'/texture', Texture2D,
                (error, value) => error ? reject(error) : resolve(value)));
            texture.addRef(); leases.push(texture); texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
            textures[name] = texture;
        }
        for (const name of ['keeper','companions']) {
            const texture = await new Promise<Texture2D | null>(resolve => resources.load('gameplay/v1/'+name+'/texture',Texture2D,
                (error,value) => resolve(error ? null : value)));
            if (!texture) continue;
            texture.addRef(); leases.push(texture);
            texture.setFilters(Texture2D.Filter.NEAREST,Texture2D.Filter.NEAREST);
            textures[name] = texture;
        }
        // Only request sheets currently imported in this Creator bundle.
        const vehicleSheets = resources.getDirWithPath?.('gameplay/v1/vehicle-map', Texture2D) ?? [];
        await Promise.all(vehicleSheets.map(async ({path}) => {
            const model = /^gameplay\/v1\/vehicle-map\/([\w-]+)\/texture$/.exec(path)?.[1];
            if (!model || plates?.['vehicle-map.'+model]) return;
            const texture = await new Promise<Texture2D | null>(resolve => resources.load(path, Texture2D,
                (error, value) => resolve(error ? null : value)));
            if (!texture) return;
            texture.addRef(); leases.push(texture);
            texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
            textures['vehicle-map.' + model] = texture;
        }));
        const images=new Set(Array.from({length:OPENING_PLATES},(_,index)=>'opening-'+(index+1)));
        for (const key of Object.keys(plates ?? {})) images.add(key);
        await Promise.all([...images].map(async key=>{
            const encoded = plates?.[key];
            const texture = await new Promise<Texture2D | null>(resolve=>{
                if (!encoded) {
                    resources.load('gameplay/v1/'+key+'/texture',Texture2D,(error,value)=>resolve(error ? null : value));
                    return;
                }
                const bytes = Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
                const url = URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
                localUrls.push(url);
                assetManager.loadRemote<ImageAsset>(url,{ext:'.png'},(error,image)=>{
                    if (error) { resolve(null); return; }
                    const plate = new Texture2D();
                    plate.image = image;
                    resolve(plate);
                });
            });
            if (!texture && key==='town-atlas') throw Error('未能载入城镇图集');
            if (!texture && key==='monsters-atlas') throw Error('未能载入怪物战斗图集');
            if (!texture && key==='tank-battle-atlas') throw Error('未能载入战车战斗图集');
            if (!texture) return;
            texture.addRef(); leases.push(texture);
            texture.setFilters(Texture2D.Filter.NEAREST,Texture2D.Filter.NEAREST);
            textures[key] = texture;
        }));
        // JsonAsset is shared across scene reloads. Only extend the local view of the atlas.
        const monsters: MonsterData = {monsters:atlas.monsters.slice()};
        const fallback = atlas.monsters.find(monster => monster.id === 'r01_pipe_cannon');
        if (textures.keeper) monsters.monsters.push({id:'r03_windlock_keeper',texture:'keeper',
            frames:[{id:'keeper',rect:{x:0,y:0,width:192,height:128}}]});
        else if (fallback) monsters.monsters.push({...fallback,id:'r03_windlock_keeper'});
        const sounds: Record<string, AudioClip> = {};
        const audio = async (resource: string): Promise<AudioClip> => {
            const extension = resource.match(/\.(wav|mp3|ogg)$/i)?.[0] || '.wav';
            const key = resource.replace(/\.(wav|mp3|ogg)$/i, '');
            const samples = typeof __MMW_LOCAL_CUES__ === 'undefined' ? undefined : __MMW_LOCAL_CUES__?.[key];
            const clip = await new Promise<AudioClip>((resolve,reject)=>{
                if (samples) {
                    const data = Uint8Array.from(atob(samples),c=>c.charCodeAt(0));
                    const url = URL.createObjectURL(new Blob([data],{type:'audio/'+extension.slice(1)}));
                    localUrls.push(url);
                    assetManager.loadRemote<AudioClip>(url,{ext:extension},(error,value)=>error ? reject(error) : resolve(value));
                } else {
                    resources.load(key.startsWith('fc_combat/audio/') ? key : `gameplay/v1/${key}`, AudioClip,
                        (error,value)=>error ? reject(error) : resolve(value));
                }
            });
            clip.addRef(); leases.push(clip); return clip;
        };
        for (const [name, resource] of Object.entries(battle.sounds || {})) sounds[name] = await audio(resource);
        for (const name of ['cursor','confirm','cancel','deny','board','leave','door','record','text',
            'bootA','bootB','treadA','treadB','deflect','armor','hull','aim','spray','payout',
            'grit','beak','steam','oilJet','rocket','mortar','arc','guidance'])
            sounds[name] = await audio('interface-'+name);
        const optionalAudio = (resource: string) => audio(resource).catch(() => undefined);
        const effects = ['cursor','confirm','text','door','item','shot','impact','enemy','victory'] as const;
        await Promise.all(effects.map(async name => {
            const clip = await optionalAudio('sound-fc-'+name+'.ogg');
            if (clip) sounds[name] = clip;
        }));
        await Promise.all(Object.entries(vehicleClips).map(async ([key,entry])=>{
            sounds[key] = await optionalAudio('fc_combat/audio/'+entry.file+'.mp3') ?? sounds[entry.fallback];
        }));
        const [title,town,home,encounter,field,battleMusic,drive] = await Promise.all(
            ['title','town','home','encounter','field','battle','drive'].map(name=>optionalAudio('music-fc-'+name+'.ogg')));
        const [opening,narration,chest] = await Promise.all([
            optionalAudio('music-opening.ogg'),optionalAudio('voice-opening.ogg'),optionalAudio('interface-chest.ogg')]);
        if (chest) sounds.chest = chest;
        const music: V1Music = { title,town,home,encounter,drive,opening,
            field: field ?? await audio('music-field'), battle: battleMusic ?? await audio('music-battle') };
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
                return { chunk: data(path, asset) as PlayableWorldChunk, release };
            },
        };
        return { content, worldChunks, hero, tank, monsters, battle, sounds, music, textures, narration,
            dispose(): void { if (!disposed) { disposed = true; releaseAll(); } } };
    } catch (error) { releaseAll(); throw error; }
}
export function animationFrame(data: AnimationData, name: string, clockMs: number): FrameRect {
    const clip = data.animations[name], total = clip.durationsMs.reduce((a, b) => a + b, 0);
    let t = clip.loop ? clockMs % total : Math.min(clockMs, total - 1), i = 0;
    while (i < clip.frames.length - 1 && t >= clip.durationsMs[i]) t -= clip.durationsMs[i++];
    return data.frames[clip.frames[i]].frame;
}
