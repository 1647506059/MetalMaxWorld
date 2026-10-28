import { Layers, Node, Prefab, UITransform, instantiate, isValid, size, view } from "cc";
import { BaseView } from "../base/BaseView";
import { RELEASE_NOT_BUNDLE } from "../const/Const";
import { UI, UI_TO_NAME, UIKey } from "../const/UIDefine";
import { ViewLayerType, ViewType } from "../const/ViewDefine";
import Singleton from "../base/Singleton";
import CompUtils from "../utils/CompUtils";
import Log from "../utils/Log";
import LayerMgr from "./LayerMgr";
import LoadMgr from "./LoadMgr";

export default class ViewMgr extends Singleton {
    private _views: HashMap<Node> = {};
    private _showRecords: UI[] = [];
    public UIConfig: HashMap<[typeof BaseView, ViewType?, ViewLayerType?]> = {}
    public static get inst(): ViewMgr { return this.getInstance(); }

    public constructor() {
        super();
    }

    public init(): void {
        this._views = {};
        this._showRecords = [];
        this._lastViewKey = undefined;
    }

    getUIName(key: UI): string {
        return UI_TO_NAME[key] || "";
    }

    /**
     * 显示UI界面
     * @param key UIkey
     * @param back 返回页面参数 可选 [[uikey, ...参数],[uikey, ...参数]]
     * @param params 当前页面参数
     * @returns 
     */
    public show(key: UI, back?: string[][], ...params): void {
        Log.info("[show]:", key);
        var cfg: any = this.UIConfig[key];
        if (!cfg) {
            Log.error("[ViewMgr]show:找不到配置 key:", key);
            return;
        }

        if (this._showRecords.indexOf(key) > -1) {
            Log.warn("[ViewMgr]show重复调用 key:", key);
            const viewClass = cfg[UIKey.CLASS];
            let view = this._views[key];
            if (isValid(view)) {
                let ui = view.getComponent(viewClass) as BaseView;
                ui.backParams = back;
                ui.params = params;

                ui.show();

            }
            if (params[0] && params[0] instanceof Function) {
                params[0] && params[0]();
            }
            return;
        }

        const viewClass = cfg[UIKey.CLASS];
        let viewType = cfg[UIKey.TYPE];
        viewType = viewType ? viewType : ViewType.X_WINDOW;
        let layer = cfg[UIKey.LAYER];
        if (viewType == ViewType.VIEW) {
            layer = ViewLayerType.BOTTOM_LAYER;
        } else {
            layer = layer ? layer : ViewLayerType.WINDOW_LAYER;
        }

        let bundleName = viewClass.bundleName;
        let viewName = viewClass.viewName;

        this._showRecords.push(key);

        let viewCls = this._views[key];
        if (viewCls && !viewCls.active) {
            viewCls.active = true;
            let ui = viewCls.getComponent(viewClass) as BaseView;
            ui.backParams = back;
            ui.params = params;

            ui.show();
            if (viewType == ViewType.VIEW) { //view加载出来关闭上个view
                this.closeLastView(key);
            }

        } else {
            LoadMgr.inst.loadView(bundleName, viewName, (err, prefab: Prefab) => {
                // A view closed during loading must not appear when loading completes.
                if (!this._showRecords.includes(key)) return;
                if (!err) {
                    let node = instantiate(prefab);
                    if (!node.getComponent(viewClass)) node.addComponent(viewClass);
                    let ui = node.getComponent(viewClass) as BaseView;
                    ui._viewName = viewName;
                    ui.backParams = back;
                    ui.params = params;

                    let sz = size(view.getVisibleSize().width, view.getVisibleSize().height);
                    let uiTransform = node.getComponent(UITransform) || node.addComponent(UITransform);
                    uiTransform.setContentSize(sz);
                    const nodeLayer: Node = LayerMgr.inst.getLayer(layer);
                    nodeLayer.addChild(node);
                    CompUtils.setNodeLayer(node, Layers.Enum.UI_2D);
                    node.setPosition(0, 0, 0);
                    this._views[key] = node;
                    if (viewType == ViewType.VIEW) {  //view加载出来关闭上个view
                        this.closeLastView(key);
                    }
                    ui.layerType = layer;
                    ui.viewType = viewType;
                    ui.uiKey = key;
                    ui.show();

                } else {
                    for (let i = 0; i < this._showRecords.length; i++) {
                        if (key == this._showRecords[i]) {
                            this._showRecords.splice(i, 1);
                            break;
                        }
                    }
                }
            }, viewClass.prefabUrl);
        }
    }

    /**
     * 关闭view
     * @param viewClass view类
     * @param isDestroy 是否销毁，传false表示隐藏并放入隐藏栈中
     */
    public close(key: UI, isDestroy = true): void {
        Log.info("[close]:", key);
        let view: Node = this._views[key];
        if (!view) {
            this._showRecords = this._showRecords.filter(item => item !== key);
            return;
        }
        if (view) {
            var cfg: any = this.UIConfig[key];
            if (!cfg) {
                Log.error("have not config view:", key);
                return;
            }
            let onClose = () => {
                baseView["_close"]();
                if (isValid(view)) {
                    if (isDestroy) {
                        view.destroy();
                        view = null;
                        delete this._views[key];
                    } else {
                        view.active = false;
                    }
                }

                for (let i = this._showRecords.length - 1; i >= 0; i--) {
                    if (key == this._showRecords[i]) {
                        this._showRecords.splice(i, 1);
                        break;
                    }
                }

            }

            let baseView = view.getComponent(BaseView);
            let viewType = cfg[UIKey.TYPE];
            viewType = viewType ? viewType : ViewType.X_WINDOW;
            if (viewType == ViewType.X_WINDOW) {
                baseView.runHide(onClose);
            } else {
                onClose();
            }
        } else {
        }
    }

    /**
     * 关闭全部UI
     * @param filter 过滤界面
     */
    public closeAll(filter?: UI[]) {
        for (let idx = this._showRecords.length - 1; idx >= 0; --idx) {
            let uiKey = this._showRecords[idx];
            if (filter && filter.length && filter.includes(uiKey)) {
                continue;
            }
            this.close(uiKey);
        }
    }

    isOnlyUI(uikey: UI) {
        for (let ui of this._showRecords) {
            let view = this.getView(ui);
            if (view && ui != uikey && !view.isClosed()) {
                return false;
            }
        }
        return true
    }

    /**跳转页面 */
    skip(skip: string[][]) {
        let uikeys = skip.map(item => item[0]) as UI[];
        ViewMgr.inst.closeAll(uikeys);
        for (let i = 0; i < skip.length; i++) {
            let [uikey, ...param] = skip[i];
            ViewMgr.inst.show(uikey as any, undefined, ...param);
        }
    }

    /**
     * 获取堆栈记录
     * @returns 
     */
    public getShowRecords() {
        return this._showRecords;
    }

    /**
     * 是否存在该view
     * @param viewClass view类
     */
    public existsUI(key: UI): boolean {
        if (this._views && this._views[key]) {
            return true;
        }
        return false;
    }

    /**
     * 获取最顶层页面
     * @returns key UI
     */
    public getTopUI(): UI {
        let key = this._showRecords[this._showRecords.length - 1];
        return key;
    }
    /**
     * 获取上一个拥有topNode的页面
     */

    /**
     * 获取某个页面
     * @param key 
     * @returns 
     */
    public getUI(key: UI): Node {
        let view = this._views[key];
        return view;
    }

    /**
    * 获取view
    * @param viewClass view类
    */
    public getView<T extends BaseView>(key: UI): T {
        if (!this._views || !this._views[key]) {
            return null;
        }
        return this._views[key]?.getComponent(BaseView) as T;
    }

    private _lastViewKey: UI;
    closeLastView(key: UI) {
        if (this._lastViewKey && this._lastViewKey !== key) {
            this.close(this._lastViewKey);
        }
        this._lastViewKey = key;
    }

    get views() {
        return this._views;
    }

    releaseAll() {
        let bundleNames: string[] = [];
        for (const key in this._views) {
            if (key == "wait") continue;
            let view = this._views[key];
            if (!view) continue;
            let cfg = this.UIConfig[key];
            if (!cfg) continue;
            const viewClass = cfg[UIKey.CLASS];
            let bundleName = viewClass.bundleName;
            if (!RELEASE_NOT_BUNDLE.includes(bundleName)) {
                let baseview = this.getView(key as UI);
                baseview?.["_internalClose"]();
                view?.destroy()
                delete this._views[key];
                bundleNames.push(bundleName);
            }
        }
        for (let i = this._showRecords.length - 1; i >= 0; i--) {
            let ui = this._showRecords[i];
            let cfg = this.UIConfig[ui];
            const viewClass = cfg[UIKey.CLASS];
            let bundleName = viewClass.bundleName;
            if (!RELEASE_NOT_BUNDLE.includes(bundleName)) {
                this._showRecords.splice(i, 1);
                if (this._lastViewKey === ui) {
                    this._lastViewKey = null;
                }
            }
        }
    }

    getListPath(list: UI[]) {
        let map: Map<string, { bundle: string, paths: string[] }> = new Map();
        list.forEach(item => {
            let cfg = ViewMgr.inst.UIConfig[item];
            if (!cfg) return;
            let cls = cfg[0];
            if (!cls) return;
            let bundle = cls.bundleName;
            let path = cls.viewName;
            let data = map.get(bundle) || { bundle, paths: [] };
            data.paths.push(path);
            map.set(bundle, data);
        });
        let datas = Array.from(map.values());
        return datas;
    }

    getPrefabInfo(list: UI[]) {
        return list.map(item => {
            let cfg = ViewMgr.inst.UIConfig[item];
            if (!cfg) return
            let cls = cfg[0];
            let bundle: string = cls.bundleName;
            let path: string = cls.viewName;
            if ((!bundle && path)) {
                return
            }
            return {
                bundle,
                path
            }
        }).filter(item => item);
    }
}
