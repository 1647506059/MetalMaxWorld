export const enum ViewType {
    /**
     * view界面
     */
    VIEW = 1,
    /**
     * 弹窗界面无黑色蒙层
     */
    WINDOW = 2,
    /**
     * 弹窗且有蒙层界面
     */
    X_WINDOW = 3,
}

export enum ViewLayerType {
    /**
     * view底层类型
     */
    BOTTOM_LAYER = 'bottom_layer',
    /**
     * view中层类型
     */
    MIDDLE_LAYER = 'middle_layer',
    /**
     * 弹窗层类型
     */
    WINDOW_LAYER = 'window_layer',
    /**
     * 引导层类型
     */
    GUIDE_LAYER = 'guide_layer',
    /**
     * 最外层类型
     */
    MAX_LAYER = 'max_layer',
    /**
     * gm层
     */
    GM_LAYER = 'gm_layer',
}

export const LayerZIndex = {
    EFFECT: 1000,
}

/**节点层级 下标越小，越最底层 */
export const LAYER_LIST = [
    ViewLayerType.BOTTOM_LAYER,
    ViewLayerType.MIDDLE_LAYER,
    ViewLayerType.WINDOW_LAYER,
    ViewLayerType.GUIDE_LAYER,
    ViewLayerType.MAX_LAYER,
    ViewLayerType.GM_LAYER
]