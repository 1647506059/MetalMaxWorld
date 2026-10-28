import { director, instantiate, resources, Scene, SceneAsset } from 'cc';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { SceneHandle, ScenePort } from '../../application/ports/ScenePort';
import type { GameApplication } from '../../application/GameApplication';
import type { V1Resources } from './V1Resources';
import { MapPresenter } from '../../presentation/cocos/MapPresenter';
import { V1MapPresenter } from '../../presentation/cocos/V1MapPresenter';

/** Reuses scene layout assets; each visit gets a new scene and latest viewport presenter. */
export class CocosV1ScenePort implements ScenePort {
    private serial = 0;
    constructor(private readonly application: () => GameApplication, private readonly assets: V1Resources) {}
    async prepare(map: ReadonlyData<MapDefinition>): Promise<SceneHandle> {
        const asset = await new Promise<SceneAsset>((resolve, reject) => resources.loadScene(map.sceneKey,
            (error, value) => error ? reject(error) : resolve(value)));
        asset.addRef(); let disposed = false, scene: Scene | null = null;
        return { instanceId: `${map.sceneKey}.v1.${++this.serial}`,
            activate: async () => {
                if (disposed) throw new Error('Disposed scene lease');
                scene = instantiate(asset.scene) as Scene;
                await new Promise<void>((resolve, reject) => director.runScene(scene!, undefined, error => {
                    if (error) { reject(error); return; }
                    try {
                        const old = scene!.getComponentInChildren(MapPresenter);
                        if (!old) throw new Error('Map scene has no projection root');
                        const root = old.node; old.enabled = false;
                        root.addComponent(V1MapPresenter).bind(map.id, this.application(), this.assets);
                        resolve();
                    } catch (e) { reject(e); }
                }));
            },
            dispose: () => {
                if (disposed) return; disposed = true;
                if (scene?.isValid && director.getScene() !== scene) scene.destroy();
                asset.decRef();
            } };
    }
}
