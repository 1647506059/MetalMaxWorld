
import { BlockInputEvents, Button, Component, Graphics, Layers, Node, Tween, UIOpacity, UITransform, _decorator, color, isValid, size, tween, v3, view } from 'cc';
import { Evt } from "../const/EventDefine";
import { UI } from "../const/UIDefine";
import { ViewLayerType, ViewType } from "../const/ViewDefine";
import { EventMgr } from "../manager/EventMgr";
import TimerMgr from "../manager/TimerMgr";
import CompUtils from "../utils/CompUtils";
import GameUtils from '../utils/GameUtils';
import Log from "../utils/Log";
import { easing } from 'cc';
import ViewMgr from '../manager/ViewMgr';

const { ccclass } = _decorator;

@ccclass('BaseView')
export class BaseView extends Component {
    ui: any = null;

    public static prefabUrl;
    public static viewName;
    public static bundleName;

    private _uiKey;
    private _isClosed: boolean;

    // viewType类型
    protected _viewType: ViewType;
    // view所属层级
    protected _layerType: ViewLayerType;
    // // 单个界面资源
    public _viewName: string;

    // 是否初始化
    private _isInit: boolean;
    // 是否销毁
    private _isDestroy: boolean;
    /**返回页面参数 可选 [[uikey, ...参数],[uikey, ...参数]] */
    private _backParams?: string[][];
    // view透传数据
    private _params: any[] = [];

    // 蒙层背景节点
    _nodeGrayBg: Node;

    /**
    * 获取key
    */
    public get uiKey(): UI {
        return this._uiKey;
    }

    /**
     * 设置key
     */
    public set uiKey(uikey) {
        this._uiKey = uikey;
    }

    /**
    * view界面类型
    */
    public get viewType(): number {
        return this._viewType;
    }

    public set viewType(viewtype) {
        this._viewType = viewtype;
    }

    /**
    * 销毁状态
    */
    public get isDestroy(): boolean {
        return this._isDestroy;
    }

    /**
    * 返回页面参数 可选 [[uikey, ...参数],[uikey, ...参数]] 
    */
    public set backParams(args) {
        this._backParams = args;
    }

    public get backParams() {
        return this._backParams;
    }

    /**
     * view透传数据
     */
    public set params(args) {
        this._params = args || [];
    }

    public get params(): any {
        return this._params;
    }

    /**获取页面参数 可继承自定义  */
    getParams() {
        return this.params;
    }
    /**
    * 层级控制
    */
    public set layerType(_layer: ViewLayerType) {
        this._layerType = _layer;
    }
    public get layerType(): ViewLayerType {
        return this._layerType;
    }

    // view透传数据
    private _closeParams: any;
    private _closeCallback: Function;
    set closeCallback(v: Function) {
        this._closeCallback = v;
    };

    setCloseParams(...params) {
        this._closeParams = params;
    }

    seriliseChildren(node) {
        for (let i = 0; i < node.children.length; i++) {
            const child = node.children[i];
            if (child.name[0] == "_") {
                continue;
            }
            this.ui[child.name] = child;
            this.seriliseChildren(child);
        }
    }

    protected onLoad(): void {
        this.ui = {};
        this.seriliseChildren(this.node);
    }

    /**
     * 界面显示接口
     */
    public show(): void {
        EventMgr.inst.fire(Evt.UI_SHOW);
        this._isClosed = false;
        this.initStart();

    }

    public close(isDestroy: boolean = true) {
        ViewMgr.inst.close(this._uiKey, isDestroy);
    }

    /**
     * 返回
     * @param close 是否关闭当前页面
     * @returns true--成功 false--失败（自己做判断正常跳转）
     */
    public back(close = false) {
        let back = this.backParams;
        if (close) {
            this.close();
        }
        if (back && back.length > 0) {
            ViewMgr.inst.skip(this.backParams);
            return true;
        }
        return false;
    }

    private _close() {
        if (this._isClosed) {
            return;
        }
        this._isClosed = true;
        this._internalClose();
        EventMgr.inst.fire(Evt.VIEW_CLOSE, this.uiKey, false);
        EventMgr.inst.fire(Evt.UI_HIDE);
        EventMgr.inst.removeByHost(this);
    }

    /**
    * 继承重写window中的onInit方法
    */
    private initStart(): void {
        this.showModalWait();
        this.toInitUI();
    }

    /**
     * 初始化ui
     */
    public async toInitUI() {
        if (!this._isInit) {
            this._isInit = true;
            this.onCreate();
            
            this.initButton();
            if (!isValid(this)) {
                return
            }
            if (this.isClosed()) {
                return
            }
            this.onCompleteUI();
        } else {
            this.onCompleteUI();
        }
        return true
    }

    /**
    * 第一次创建
    */
    protected onCreate(): void {

    }

    /**
     * 加载旋转提示
     */
    public showModalWait(): void {
        // if (!this._modalWaitPanel) {
        // }
    }

    public closeModalWait(): void {
        // if (this._modalWaitPanel && this._modalWaitPanel.parent != null) {
        //     this._modalWaitPanel.removeFromParent();
        // }
    }

    public isClosed() {
        return this._isClosed;
    }

    /**
    * ui初始化完成后
    */
    private onCompleteUI(): void {
        this._closeCallback = null;
        this._closeParams = null;
        this.initEventOnReopen();
        this.onInit(...this._params);
        this.loadViewGrayBg();

        this.onShowAnimation();

    }

    /**
     * 如果界面显示展开动画不一样可继承重写改方法
     */
    protected onShowAnimation(): void {
        if (this._viewType == ViewType.X_WINDOW) {
            this.showUIAnimation(this.node.getChildByName('root') || this.node, () => {
                this.onCompleteAnimation();
            });
        } else {
            this.onCompleteAnimation();
        }
    }

    public showUIAnimation(bg: Node, func: Function) {
        if (bg) {
            Tween.stopAllByTarget(bg);
            this._nodeGrayBg?.setScale(2, 2);
            if (this._nodeGrayBg) {
                Tween.stopAllByTarget(this._nodeGrayBg);
                let op = this._nodeGrayBg.getComponent(UIOpacity) || this._nodeGrayBg.addComponent(UIOpacity)
                op.opacity = 0;
                tween(op).to(0.3, { opacity: 255 }).start();
            }
            bg.scale = v3(0.5, 0.5, 1);
            tween(bg)
                .to(0.3, { scale: v3(1, 1, 1) }, { easing: easing.backOut })
                .call(() => {
                    func();
                    if (isValid(this._nodeGrayBg)) {
                        this._nodeGrayBg.setScale(1, 1);
                    }
                })
                .start();
        } else {
            func();
        }
    }

    hideTween1: Tween;
    hideTween2: Tween;
    public runHide(onClose: Function) {
        if (this.hideTween1) {
            this.hideTween1.stop();
        }
        if (this.hideTween2) {
            this.hideTween2.stop();
        }
        if (this._nodeGrayBg) {
            this._nodeGrayBg.scale = v3(2, 2, 1);
        }
        this.node.scale = v3(1, 1, 1);
        this.hideTween1 = tween(this.node)
            .delay(0.15)
            .call(() => {
                this.node.scale = v3(1, 1, 1);
            })
            .start();

        let op = this.node.getComponent(UIOpacity);
        if (!op) {
            op = this.node.addComponent(UIOpacity);
        }
        op.opacity = 255;
        this.hideTween2 = tween(op)
            .to(0.15, { opacity: 100 })
            .call(() => {
                op.opacity = 255;
                onClose && onClose();
            }).start();
    }

    /**页面最后调用的接口*/
    protected onClosed() {

    }

    public onClose() {

    }

    /**
    * 全面/规整的关闭，只有ViewMgr才可调用
    * @param callback 
    */
    private closeRegularly(callback?: Function) {
        //关闭动画
        this._internalClose();
        callback && callback();
    }

    private _internalClose() {
        TimerMgr.inst.removeByHost(this);
        this.onClosed();

        this._isClosed = true;
        this.closeModalWait();
        this.removeViewGrayBg();
        if (this._closeParams) {
            this._closeCallback && this._closeCallback(...this._closeParams);
        } else {
            this._closeCallback && this._closeCallback();
        }

    }

    /**
    * 完成动画全部界面完全显示
    */
    protected onCompleteAnimation(): void {
        // 完全显示方法，给继承子类用
        this.onShown();
        EventMgr.inst.fire(Evt.VIEW_SHOW, this._viewType);
    }

    /**
     * 显示类型ViewType背景控制
     */
    protected loadViewGrayBg(): void {
        if (this._viewType === ViewType.X_WINDOW) {
            if (!this._nodeGrayBg) {
                this._nodeGrayBg = new Node("nodeGrayBg");
                let nodeUISize = size(view.getVisibleSize().width, view.getVisibleSize().height);
                let sz = size(nodeUISize.width * 3, nodeUISize.height * 3);
                let trans = this._nodeGrayBg.getComponent(UITransform);
                if (!trans) {
                    trans = this._nodeGrayBg.addComponent(UITransform);
                }
                trans.setContentSize(nodeUISize);
                this._nodeGrayBg.setPosition(0, 0);
                this.node.addChild(this._nodeGrayBg);
                this._nodeGrayBg.setSiblingIndex(0);
                this._nodeGrayBg.layer = Layers.Enum.UI_2D;

                let compBlock = this._nodeGrayBg.getComponent(BlockInputEvents);
                if (!compBlock) {
                    this._nodeGrayBg.addComponent(BlockInputEvents);
                }
                const graphics = this._nodeGrayBg.addComponent(Graphics);
                graphics.fillColor = color(0, 0, 0, 200);
                graphics.rect(-sz.width / 2, -sz.height / 2, sz.width, sz.height);
                graphics.fill();
            }
        }
    }

    protected removeViewGrayBg() {
        if (this._nodeGrayBg) {
            this._nodeGrayBg.targetOff(this);
            let blockInputEvents = this._nodeGrayBg.getComponent(BlockInputEvents);
            if (blockInputEvents) {
                blockInputEvents.destroy();
            }
            let graphics = this._nodeGrayBg.getComponent(Graphics);
            if (graphics) {
                graphics.clear();
                graphics.destroy();
            }
            this._nodeGrayBg.destroy();
        }
        this._nodeGrayBg = null;
    }

    protected initButton() {

    }

    private initEventOnReopen() {
        EventMgr.inst.removeByHost(this);
        this.initEvent();
    }

    protected initEvent() {

    }

    /**
     * 初始化ui结束，初始化view信息从这里开始
     */
    protected onInit(...params): void { }
    /**
     * 完全显示界面
     */
    protected onShown(): void { }

    /**
    * 帧刷新事件
    */
    protected onUpdate(dt?: number): void { }

    public addClick(node: Node, callback: Function, target?: any, forbidScale = false, mp3Key?: string) {
        GameUtils.addClick(node, callback, target, forbidScale, mp3Key);
    }

    public addButtonTouch(button: Node, func: Function, target?) {
        button.targetOff(target);
        Tween.stopAllByTarget(button);
        let isTouch = false;
        button.on(Node.EventType.TOUCH_START, function (event) {
            tween(button)
                .delay(0.5)
                .call(function () {
                    isTouch = true;
                    tween(button)
                        .delay(0.02)
                        .call(function () {
                            let suc = func.apply(target, [true]);
                            if (!suc) {
                                Tween.stopAllByTarget(button);
                            }
                        })
                        .union()
                        .repeatForever()
                        .start()
                })
                .start()
        }, this);
        button.on(Node.EventType.TOUCH_END, function (event) {
            Tween.stopAllByTarget(button);
            if (!isTouch) {
                func.apply(target, [false]);
                GameUtils.playClickSound?.();
            }
            isTouch = false;
        }, this);
        button.on(Node.EventType.TOUCH_CANCEL, function (event) {
            Tween.stopAllByTarget(button);
            isTouch = false;
        }, this);
    }

    public addButtonClick(button: Node, func: string, data?: string, isClean: boolean = true) {
        var eventHandler = new Component.EventHandler();
        eventHandler.target = this.node;
        eventHandler.component = this._viewName;
        eventHandler.handler = func;
        eventHandler.customEventData = data;
        let btn = button.getComponent(Button);
        if (!btn) {
            btn = button.addComponent(Button);
            btn.zoomScale = 0.9;
        }
        btn.interactable = true;
        if (isClean) {
            btn.clickEvents.length = 0;
        }
        btn.clickEvents.push(eventHandler);
    }

    public onDestroy() {
        this._isDestroy = true;
        TimerMgr.inst.removeByHost(this);
        EventMgr.inst.removeByHost(this);
        Tween.stopAllByTarget(this.node);
        Tween.stopAllByTarget(this)
    }

}
