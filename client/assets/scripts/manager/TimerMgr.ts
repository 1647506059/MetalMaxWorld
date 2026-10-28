import { isValid } from "cc";
import { GameLinkedList } from '../utils/GameLinkedList';

class TimerTask {
    uuid: number
    interval: number
    callback: Function
    host: any
    loop: boolean
    // 任务信息
    round: number
    index: number
    frameUpdate: boolean
    stop: boolean
    constructor(interval, callback, host, loop: boolean = false, frameUpdate: boolean = false) {
        this.interval = interval
        this.callback = callback
        this.host = host
        this.loop = loop
        this.index = 0;
        this.frameUpdate = frameUpdate;
    }
}

const frameInterval = 1 / 60;

export default class TimerMgr {
    id?: any = Date.now();
    uuid?: any = Date.now();
    public static inst: TimerMgr = new TimerMgr(frameInterval, 64);

    /**初始化时间轮数组*/
    private wheels: Array<GameLinkedList<TimerTask>>
    /**每个槽位的持续时间*/
    private tickDur: number
    /**时间轮的数量*/
    private wheelCount: number
    /**当前活跃的时间轮索引*/
    private wheelIndex: number
    /**每帧间隔*/
    private frameInterval: number
    /**每帧回调*/
    private frameTimers: GameLinkedList<TimerTask>
    /**所有计时器*/
    private listTimers: HashMap<TimerTask> = {}

    constructor(tickDur: number, wheelCount: number = 128) {
        this.frameInterval = tickDur;
        this.tickDur = Math.ceil(tickDur * 1000);           // 每个槽位的持续时间  
        this.wheelCount = wheelCount;                       // 时间轮的数量
        this.wheelIndex = 0;                                // 当前活跃的时间轮索引
        this.wheels = Array.from({ length: wheelCount }, () => new GameLinkedList<TimerTask>); // 初始化时间轮数组  
        this.frameTimers = new GameLinkedList<TimerTask>
    }

    public init() {
    }

    public removeByHost(host: any) {
        if (host.__timerlists_) {
            for (let i = 0; i < host.__timerlists_.length; i++) {
                this._remove(host.__timerlists_[i]);
            }
            host.__timerlists_.length = 0
        }
    }

    /**
     * 同一个类Function为引用
     * 使用时添加包含了host  删除时传同一个host
     * 不传host时 会删除callback上所有注册计时器
    */
    public removeByCb(callback: any, host?: any) {
        if (callback.__timers__) {
            if (host) {
                for (let i = 0; i < callback.__timers__.length; i++) {
                    let _timer = callback.__timers__[i];
                    if (_timer.host == host) {
                        this._remove(_timer);
                    }
                }
            } else {
                for (let i = 0; i < callback.__timers__.length; i++) {
                    let _timer = callback.__timers__[i];
                    this._remove(_timer);
                }
            }
            callback.__timers__.length = 0;
        }
    }
    /**
     * 定时执行一次
     * @param delay 
     * @param callback 
     * @param target 
     */
    public once(delay: number, callback: Function, target: any = null): number {
        return this._initTask(delay, callback, target, false).uuid;
    }

    public frameUpdate(callback: Function, host: any = null): number {
        let timer = new TimerTask(this.frameInterval, callback, host, true, true)
        this.frameTimers.append(timer);
        this._cacheTimer(host, callback, timer);
        return timer.uuid;
    }

    private _refresh(task: TimerTask) {
        const fireTime = Math.ceil(task.interval * 1000);
        const round = Math.floor(fireTime / (this.tickDur * this.wheelCount));                              // 计算需要转动的圈数
        const index = Math.floor(fireTime / this.tickDur + this.wheelIndex) % this.wheelCount;
        task.round = round;
        task.index = index;
        this.wheels[index].append(task);
    }

    private _cacheTimer(host, callback, timer: TimerTask) {
        if (this.listTimers[timer.uuid]) {
            console.error("重复添加计时器:", timer.uuid);
            return;
        }
        if (host) {
            if (!host.__timerlists_) {
                host.__timerlists_ = [];
            }
            host.__timerlists_.push(timer)
        }
        if (callback) {
            if (!callback.__timers__) {
                callback.__timers__ = []
            }
            this.removeByCb(callback, host);
            callback.__timers__.push(timer);
        }

        this.listTimers[timer.uuid] = timer;
    }

    private _initTask(time: number, callback: Function, host?, loop: boolean = false, cache: boolean = true): TimerTask {
        let timer = new TimerTask(time, callback, host, loop)
        const fireTime = Math.ceil(time * 1000);
        const round = Math.floor(fireTime / (this.tickDur * this.wheelCount));                              // 计算需要转动的圈数
        const index = Math.floor(fireTime / this.tickDur + this.wheelIndex) % this.wheelCount;
        timer.interval = time;
        timer.round = round;
        timer.index = index;
        if (!this.wheels[index]) {
            console.error(index, fireTime, this.tickDur, this.wheelIndex, this.wheelCount);
            return;
        }
        this.wheels[index]?.append(timer);
        if (cache) {
            this._cacheTimer(host, callback, timer);
        }
        return timer;
    }

    /**
     * 定时执行一次
     * @param delay 
     * @param callback 
     * @param target 
     */
    delay(delay: number, callback: Function, target: any = null): number {
        return this._initTask(delay, callback, target, false).uuid;
    }

    loop(time, callback, host?): number {
        return this._initTask(time, callback, host, true).uuid;
    }

    loopTimes(interval: number, count: number, callback: Function, finish: Function, host?) {
        let timer = this._initTask(interval, () => {
            callback.apply(host);
            count--
            if (count <= 0) {
                this._remove(timer);
                timer.loop = false;
                finish.apply(host);
            }
        }, host, true, false);
        this._cacheTimer(host, callback, timer);
        return timer.uuid;
    }

    private _remove(timer: TimerTask) {
        timer.loop = false;
        this.frameTimers.remove(timer.uuid);
        const timers = this.wheels[timer.index]; // 获取当前活跃的时间轮  
        if (!timers) {
            delete this.listTimers[timer.uuid];
            return;
        }
        timers.remove(timer.uuid);
        delete this.listTimers[timer.uuid];

        if (this.frameTimers.get(timer.uuid)) {
            this.frameTimers.remove(timer.uuid)
        }
    }

    remove(key: number) {
        let timer = this.listTimers[key];
        if (timer) {
            this._remove(timer);
        }
    }

    private _lastUpdateTime = 0;
    private _curTime = 0;
    update(dt) {
        this._curTime += dt;
        let cost = this._curTime - this._lastUpdateTime;
        let frames = Math.floor(cost / this.frameInterval);
        for (let i = 0; i < frames; i++) {
            this._lastUpdateTime += this.frameInterval;
            this._updateTimer();
        }
    }

    private _updateTimer() {
        this.frameTimers.forEach((timer) => {
            if (!timer) {
                console.error("计时器为空");
                return;
            }
            timer.callback.apply(timer.host);
        })
        const timers = this.wheels[this.wheelIndex]; // 获取当前活跃的时间轮  
        this.wheelIndex = (this.wheelIndex + 1) % this.wheelCount;
        timers.forEach((timer) => {
            if (!timer) {
                console.error("计时器为空");
                return;
            }
            if (timer.round <= 0) {
                timers.remove(timer.uuid);
                if (this._isValid(timer.host)) {
                    timer.callback.apply(timer.host);
                    if (timer.loop) {
                        this._refresh(timer);
                    }
                }
            } else {
                timer.round--;
            }
        })
    }

    private _isValid(host) {
        if (host) {
            if (!isValid(host)) {
                return false;
            }
            const cmp = host.asCom;
            if (cmp && cmp.node) {
                if (!isValid(cmp.node)) {
                    return false;
                }
                if (!cmp.node.active) {
                    return false;
                }
            }
        }
        return true
    }

    clear() {
        for (const timer of Object.values(this.listTimers)) {
            if (timer.host?.__timerlists_) timer.host.__timerlists_.length = 0;
            if (timer.callback['__timers__']) timer.callback['__timers__'].length = 0;
        }
        for (let i = 0; i < this.wheels.length; i++) {
            this.wheels[i].clear();
        }
        this.frameTimers.clear();
        this.listTimers = {};
        this._curTime = 0;
        this._lastUpdateTime = 0;
        this.wheelIndex = 0;
    }
}
