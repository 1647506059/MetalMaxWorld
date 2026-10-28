import { _decorator, Component, Node, Tween, tween, v3 } from 'cc';
import { BaseView } from './BaseView';
import { view } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('DeawerAnimBaseView')
export class DeawerAnimBaseView extends BaseView {

    public showUIAnimation(bg: Node, func: Function): void {
        this.node.active = true;
        this.node.setPosition(view.getVisibleSize().width, 0, 0);
        Tween.stopAllByTarget(this.node);
        tween(this.node).to(0.2, { position: v3(0, 0, 0) }).call(() => {
            func && func();
        }).start();
    }

    public runHide(onClose: Function): void {
        this.node.active = true;
        this.node.setPosition(0, 0, 0);
        Tween.stopAllByTarget(this.node);
        tween(this.node).to(0.2, { position: v3(view.getVisibleSize().width, 0, 0) }).call(() => {
            onClose && onClose();
        }).start();
    }
}


