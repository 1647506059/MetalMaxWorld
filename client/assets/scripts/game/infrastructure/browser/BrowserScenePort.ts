import type { SceneHandle, ScenePort } from '../../application/ports/ScenePort';
import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { ReadonlyData } from '../../simulation/ecs/World';

/** Independent preview adapter. No Cocos compatibility is implied by this preview. */
export class BrowserScenePort implements ScenePort {
    readonly animatePassages = true;
    private serial = 0;
    failNext = false;
    constructor(private readonly mount: (mapId: string, instanceId: string) => void) {}
    async prepare(map: ReadonlyData<MapDefinition>): Promise<SceneHandle> {
        if (this.failNext) { this.failNext = false; throw new Error('演示：场景资源加载失败，已返回门外，可重新入镇'); }
        const instanceId = `${map.sceneKey}.${++this.serial}`;
        let disposed = false;
        return {
            instanceId,
            activate: async () => { if (disposed) throw new Error('Disposed scene'); this.mount(map.id, instanceId); },
            dispose: () => { disposed = true; },
        };
    }
}
