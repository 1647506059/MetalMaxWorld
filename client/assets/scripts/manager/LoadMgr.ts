import { AssetManager, assetManager, Prefab, resources } from 'cc';
import Singleton from '../base/Singleton';

/** UI resource loading extracted from the source game's loader. */
export default class LoadMgr extends Singleton {
    static get inst(): LoadMgr { return this.getInstance(); }

    loadView(bundleName: string, viewName: string, callback: (err: Error | null, prefab?: Prefab) => void, prefabUrl?: string) {
        const path = prefabUrl || viewName;
        const load = (bundle: AssetManager.Bundle) => bundle.load(path, Prefab, callback);
        if (!bundleName || bundleName === 'resources') {
            load(resources);
            return;
        }
        const cached = assetManager.getBundle(bundleName);
        if (cached) load(cached);
        else assetManager.loadBundle(bundleName, (err, bundle) => {
            if (err) callback(err);
            else load(bundle);
        });
    }
}
