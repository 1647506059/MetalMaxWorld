import { isValid } from "cc";

export default class Handler {
    public _cb: Function;
    private _host: any;
    private _args: any[];
    private _once: boolean;

    constructor() {
    }

    static create(handler: Function, host?: any, ...args: any[]): Handler {
        let inst: Handler = new Handler();
        inst.init(handler, host, ...args);
        return inst;
    }

    public init(handler: Function, host?: any, ...args) {
        this._cb = handler;
        this._host = host;
        this._args = args;
    }

    set once(b: boolean) {
        this._once = b;
    }

    get once() {
        return this._once;
    }

    set host(h: any) {
        this._host = h;
    }

    get host() {
        return this._host;
    }

    get cb() {
        return this._cb;
    }

    set cb(cb: Function) {
        this._cb = cb;
    }

    /**
     * 合法性判定
     */
    public isValid() {
        if (!this._cb) {
            return false;
        }

        if (!this.host) {
            return true;
        }

        const comp = this._host.asCom;
        if (comp) {
            if (comp.node && isValid(comp.node)) {
                return true;
            } else {
                return false;
            }
        }

        if (isValid(this._host)) {
            return true;
        }

        return false;
    }

    /**
     * 执行句柄
     * @param extras 额外参数，会和原始参数拼接在一起
     * @returns success=false -> reason=0 不合法 reason=1 节点未激活
     */
    public exec(...extras): { success: boolean, reason: number } {
        if (!this.isValid()) {
            return {
                success: false,
                reason: 0
            };
        }

        this._cb.apply(this._host, this._args.concat(extras));
        return {
            success: true,
            reason: 0,
        }
    }
}