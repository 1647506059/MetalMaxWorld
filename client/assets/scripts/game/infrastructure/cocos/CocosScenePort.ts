import { director, instantiate, resources, Scene, SceneAsset, Texture2D } from 'cc';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { SceneHandle, ScenePort } from '../../application/ports/ScenePort';
import { MapPresenter } from '../../presentation/cocos/MapPresenter';

function loadTexture(key: string): Promise<Texture2D> {
    return new Promise((resolve, reject) => resources.load(key, Texture2D, (error, asset) => error ? reject(error) : resolve(asset)));
}
function loadScene(key: string): Promise<SceneAsset> {
    // Scenes are indexed by the bundle's scene table, not ordinary resource paths.
    return new Promise((resolve, reject) => resources.loadScene(key, (error, asset) => error ? reject(error) : resolve(asset)));
}
export class CocosScenePort implements ScenePort {
    private serial = 0;
    async prepare(map: ReadonlyData<MapDefinition>): Promise<SceneHandle> {
        // Acquire sequentially so a later load failure can release earlier leases.
        const acquired: Array<SceneAsset | Texture2D> = [];
        try {
            const asset = await loadScene(map.sceneKey); asset.addRef(); acquired.push(asset);
            const atlas = await loadTexture('maps/prototype/texture'); atlas.addRef(); acquired.push(atlas);
            const units = await loadTexture('maps/units-placeholder/texture'); units.addRef(); acquired.push(units);
            let scene: Scene | null = null;
            let disposed = false;
            const instanceId = `${map.sceneKey}.${++this.serial}`;
            return {
                instanceId,
                activate: async () => {
                    if (disposed) throw new Error('Scene lease was disposed');
                    scene = instantiate(asset.scene) as Scene;
                    await new Promise<void>((resolve, reject) => {
                        director.runScene(scene!, undefined, error => {
                            if (error) { reject(error); return; }
                            try {
                                const presenter = scene!.getComponentInChildren(MapPresenter);
                                if (!presenter) throw new Error(`Missing MapPresenter in ${map.sceneKey}`);
                                presenter.bind(map.id, atlas, units);
                                resolve();
                            } catch (bindError) { reject(bindError); }
                        });
                    });
                },
                dispose: () => {
                    if (disposed) return;
                    disposed = true;
                    if (scene?.isValid && director.getScene() !== scene) scene.destroy();
                    acquired.forEach(item => item.decRef());
                },
            };
        } catch (error) { acquired.forEach(item => item.decRef()); throw error; }
    }
}
