import { _decorator, Component } from 'cc';
import { UI } from './const/UIDefine';
import { ViewType } from './const/ViewDefine';
import LayerMgr from './manager/LayerMgr';
import TimerMgr from './manager/TimerMgr';
import ViewMgr from "./manager/ViewMgr";

const { ccclass } = _decorator;

/** Attach to the main scene's Canvas. export-ui writes registrations below. */
@ccclass('UILoad')
export default class UILoad extends Component {
    onLoad() {
        LayerMgr.inst.init();
        ViewMgr.inst.init();
        ViewMgr.inst.UIConfig = {
        };
    }

    update(dt: number) {
        TimerMgr.inst.update(dt);
    }

    onDestroy() {
        ViewMgr.inst.closeAll();
        TimerMgr.inst.clear();
    }
}
