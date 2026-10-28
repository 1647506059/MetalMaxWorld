import { Button, isValid, Node } from 'cc';

/** Extracted click binding. Assign playClickSound when the new game has audio. */
export default class GameUtils {
    static playClickSound?: (key?: string) => void;

    static addClick(node: Node, cb: Function, target?: any, forbidScale = false, mp3Key?: string) {
        if (!isValid(node)) return;
        const previous = node['orztClick'];
        if (previous) node.off(Button.EventType.CLICK, previous.callback, previous.target);
        const callback = (...params: any[]) => {
            this.playClickSound?.(mp3Key);
            cb.apply(target, params);
        };
        node['orztClick'] = { callback, target };
        const button = node.getComponent(Button) || node.addComponent(Button);
        button.transition = forbidScale ? Button.Transition.NONE : Button.Transition.SCALE;
        button.zoomScale = 0.9;
        node.on(Button.EventType.CLICK, callback, target);
    }
}
