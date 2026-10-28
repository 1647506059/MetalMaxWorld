import Singleton from "../base/Singleton";
import { Evt } from "../const/EventDefine";
import Log from "../utils/Log";
import Handler from "../base/Handler";


class EvtListener {
    public evt: Evt = null;
    public handlers: Handler[];
    public isInvoking: boolean;
    private containCanceled: boolean;

    constructor(evt: Evt) {
        this.evt = evt;
        this.handlers = [];
        this.isInvoking = false;
        this.containCanceled = false;
    }

    add(handler: Handler) {
        this.handlers.push(handler);
    }

    once(handler: Handler) {
        this.handlers.push(handler);
    }

    remove(index: number) {
        this.handlers.splice(index, 1);
    }

    removeByHost(host: any) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.host == host) {
                handlers.splice(i, 1);
            }
        }
    }

    removeByCb(handler: Function) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.cb == handler) {
                handlers.splice(i, 1);
            }
        }
    }

    removeByHostAndCb(host: any, cb: Function) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.cb == cb && h.host == host) {
                handlers.splice(i, 1);
            }
        }
    }

    removeAll() {
        this.evt = null;
        this.handlers.length = 0;
    }

    cancel(index: number) {
        this.handlers[index] = null;
        this.containCanceled = true;
    }

    cancelByHost(host) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.host == host) {
                handlers[i] = null;
            }
        }
        this.containCanceled = true;
    }

    cancelByCb(cb: Function) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.cb == cb) {
                handlers[i] = null;
            }
        }
        this.containCanceled = true;
    }

    cancelByHostAndCb(host: any, cb: Function) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.cb == cb && h.host == host) {
                handlers[i] = null;
            }
        }
        this.containCanceled = true;
    }

    cancelAll() {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            handlers[i] = null;
        }
        this.containCanceled = true;
        this.evt = null;
    }

    has(cb: Function, host?: any) {
        const handlers = this.handlers;
        for (let i = handlers.length - 1; i >= 0; i--) {
            const h = handlers[i];
            if (h && h.cb == cb) {
                if (!host) {
                    return true;
                } else {
                    if (h.host == host) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    purgeCanceled() {
        if (this.containCanceled) {
            const handlers = this.handlers;
            for (let i = handlers.length - 1; i >= 0; i--) {
                if (!handlers[i]) {
                    handlers.splice(i, 1);
                }
            }
            this.containCanceled = false;
        }
    }

    isEmpty() {
        return this.handlers.length == 0;
    }
}

export class EventMgr extends Singleton {
    public static get inst(): EventMgr { return this.getInstance(); }
    private eventMap: { [evt: number]: EvtListener };

    private constructor() {
        super();
        this.eventMap = {};
    }

    public init() {
        this.eventMap = {};
    }

    /**
     * 触发事件
     * @param event 事件名 
     * @param params 附带参数
     */
    fire(event: Evt | number, ...params) {
        const listener = this.eventMap[event];
        if (!listener || listener.isEmpty()) {
            return;
        }

        //事件处理函数中可能会删除事件，导致循环出错
        listener.isInvoking = true;
        const handlers = listener.handlers;

        for (let i = 0, len = handlers.length; i < len; i++) {
            const handler = handlers[i];
            if (!handler) {
                continue;
            }

            if (handler.once) {
                listener.cancelByCb(handler.cb);
            }

            let result = handler.exec(...params);
            if (!result.success && !result.reason) {
                listener.cancelByCb(handler.cb);
            }
        }
        //循环结束后再删除
        listener.isInvoking = false;
        listener.purgeCanceled();
    }

    /**
     * 触发事件，仅一次
     * @param event 
     * @param params 
     */
    fireOne(event: Evt, ...params) {
        const listener = this.eventMap[event];
        if (!listener || listener.isEmpty()) {
            return;
        }

        //事件处理函数中可能会删除事件，导致循环出错
        listener.isInvoking = true;
        const handlers = listener.handlers;

        for (let i = handlers.length - 1; i >= 0; i--) {
            const handler = handlers[i];
            if (!handler) {
                continue;
            }

            if (handler.once) {
                listener.cancelByCb(handler.cb);
            }

            let result = handler.exec(...params);
            if (!result.success) {
                if (!result.reason) {
                    listener.cancelByCb(handler.cb);
                }
                continue;
            }
            break;
        }
        //循环结束后再删除
        listener.isInvoking = false;
        listener.purgeCanceled();
    }

    has(event: Evt, cb: Function, host = null) {
        let listener = this.eventMap[event];
        if (!listener) {
            return false;
        }
        if (cb) {
            return listener.has(cb, host);
        }
        //检查event是否有监听者
        if (listener.isInvoking) {
            const handlers = listener.handlers;
            for (let i = 0, len = handlers.length; i < len; i++) {
                if (handlers[i]) {
                    return true;
                }
            }
            return false;
        } else {
            return !listener.isEmpty();
        }
    }

    /**
     * 注册事件
     * @param event 事件名
     * @param callback 事件响应函数
     * @param host 事件响应函数绑定的this
     */
    on(event: Evt | number, callback: Function, host = null) {
        let listener = this.eventMap[event];
        if (!listener) {
            listener = new EvtListener(event as Evt);
            this.eventMap[event] = listener;
        }
        const handler = Handler.create(callback, host);
        listener.add(handler);
    }

    /**
     * 注册一次性事件
     * @param event 事件名
     * @param callback 事件响应函数
     * @param host 事件响应函数绑定的this
     */
    once(event: Evt, callback: Function, host = null) {
        let listener = this.eventMap[event];
        if (!listener) {
            listener = new EvtListener(event);
            this.eventMap[event] = listener;
        }

        const handler = Handler.create(callback, host);
        handler.once = true;
        listener.add(handler);
    }

    /**
     * 移除指定事件
     * @param event 事件名
     * @param callback 事件响应函数
     * @param host 事件响应函数绑定的this
     */
    remove(event: Evt, cb: Function, host = null) {
        const listener = this.eventMap[event];
        if (!listener || listener.isEmpty()) {
            return;
        }
        if (host) {
            if (listener.isInvoking) {
                listener.cancelByHostAndCb(host, cb);
            } else {
                listener.removeByHostAndCb(host, cb);
            }
        } else {
            if (listener.isInvoking) {
                listener.cancelByCb(cb);
            } else {
                listener.removeByCb(cb);
            }
        }
    }

    removeByHost(host: any) {
        for (const k in this.eventMap) {
            const listener = this.eventMap[k];
            if (listener.isEmpty()) {
                continue;
            }
            if (listener.isInvoking) {
                listener.cancelByHost(host);
            } else {
                listener.removeByHost(host);
            }
        }
    }

    removeByEvent(event: Evt) {
        const listener = this.eventMap[event];
        if (!listener || listener.isEmpty()) {
            return;
        }
        if (listener.isInvoking) {
            listener.cancelAll();
        } else {
            listener.removeAll();
        }
    }

    clear() {
        this.eventMap = {};
    }

    print() {
        Log.info(this.eventMap);
    }
}

