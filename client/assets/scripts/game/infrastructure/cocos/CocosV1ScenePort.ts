import { director, resources, Scene, SceneAsset } from 'cc';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { SceneHandle, ScenePort } from '../../application/ports/ScenePort';
import type { GameApplication } from '../../application/GameApplication';
import type { V1Resources } from './V1Resources';
import { MapPresenter } from '../../presentation/cocos/MapPresenter';
import { V1MapPresenter } from '../../presentation/cocos/V1MapPresenter';
import type { CreatorViewport } from '../../presentation/cocos/CreatorViewport';

/** Reuses scene layout assets; each visit gets a new scene and latest viewport presenter. */
export class CocosV1ScenePort implements ScenePort {
    readonly animatePassages = true;
    private serial = 0;
    constructor(private readonly application: () => GameApplication, private readonly assets: V1Resources,
        private readonly viewport?: () => CreatorViewport, private readonly encounterVisible?: (id: string) => boolean) {}
    async prepare(map: ReadonlyData<MapDefinition>): Promise<SceneHandle> {
        const asset = await new Promise<SceneAsset>((resolve, reject) => resources.loadScene(map.sceneKey,
            (error, value) => error ? reject(error) : resolve(value)));
        if (!asset.scene) throw new Error(`Scene asset has no scene: ${map.sceneKey}`);
        asset.addRef(); let disposed = false, activated = false;
        // Creator 3.8 does not cache scene assets: every loadScene call already
        // deserializes a fresh Scene. Scene._instantiate() returns null, so a
        // scene must be launched directly rather than passed to instantiate().
        const scene: Scene = asset.scene;
        return { instanceId: `${map.sceneKey}.v1.${++this.serial}`,
            activate: async () => {
                if (disposed) throw new Error('Disposed scene lease');
                if (activated) throw new Error('Scene lease was already activated');
                activated = true;
                await new Promise<void>((resolve, reject) => director.runScene(scene, undefined, error => {
                    if (error) { reject(error); return; }
                    try {
                        const old = scene.getComponentInChildren(MapPresenter);
                        if (!old) throw new Error('Map scene has no projection root');
                        const root = old.node; old.enabled = false;
                        const presenter = root.addComponent(V1MapPresenter);
                        if (this.viewport || this.encounterVisible) presenter.bind(map.id, this.application(), this.assets, this.viewport, this.encounterVisible);
                        else presenter.bind(map.id, this.application(), this.assets);
                        resolve();
                    } catch (e) { reject(e); }
                }));
            },
            dispose: () => {
                if (disposed) return; disposed = true;
                if (scene.isValid && director.getScene() !== scene) scene.destroy();
                asset.decRef();
            } };
    }
}
