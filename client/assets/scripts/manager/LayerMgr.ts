import { find, Layers, Node, UITransform } from "cc";
import Singleton from "../base/Singleton";
import { LAYER_LIST, ViewLayerType } from "../const/ViewDefine";
import CompUtils from "../utils/CompUtils";
import Log from "../utils/Log";

export default class LayerMgr extends Singleton {
    public static get inst(): LayerMgr { return this.getInstance(); }

    /**
     * 根节点
     */
    public NODE_ROOT: Node;
    /**节点缓存 */
    private NODE_CACHE = new Map<ViewLayerType, Node>();

    /**
     * 初始化(节点创建)
     */
    public init(): void {
        if (this.NODE_ROOT?.isValid) this.NODE_ROOT.destroy();
        this.NODE_CACHE.clear();
        this.NODE_ROOT = new Node("NodeRoot");
        this.NODE_ROOT.addComponent(UITransform);
        const canvas = find("Canvas");
        if (!canvas) throw new Error("UI initialization requires a Canvas node");
        this.NODE_ROOT.parent = canvas;
        this.NODE_ROOT.setSiblingIndex(999);
        CompUtils.setWidgetAll(this.NODE_ROOT);
        LAYER_LIST.forEach(item => {
            let node = new Node(item);
            node.addComponent(UITransform);
            this.NODE_ROOT.addChild(node);
            CompUtils.setWidgetAll(node);
            this.NODE_CACHE.set(item, node);
        });
        //设置层级的layer分组（第三参数默认是true，会递归所有子节点）
        CompUtils.setNodeGroup(this.NODE_ROOT, Layers.Enum.UI_2D);
    }


    /**
     * 获取层级节点
     * @param layerType
     */
    public getLayer(layerType: ViewLayerType): Node {
        let node = this.NODE_CACHE.get(layerType);
        if (!node) {
            Log.error(`${layerType} 是未定义层级！`);
        }
        return node;
    }
}
