class ListNode<T> {
    data: T
    next: ListNode<T>
    prev: ListNode<T>
    id: number
    constructor(id: number, data: T) {
        this.data = data;
        this.next = null;
        this.prev = null;
        this.id = id;
    }
}

export interface ILinkedListData {
    uuid: number;
}

const DefaultLength = 16
export class GameLinkedList<T extends ILinkedListData> {
    length: number
    head: ListNode<T>
    tail: ListNode<T>
    static _gid: number = 0
    private _mapNodes = {}
    private _caches: Array<ListNode<T>> = new Array<ListNode<T>>(DefaultLength)
    constructor(len?: number) {
        this.head = null;
        this.tail = null;
        this.length = 0;
        for (let i = 0; i < DefaultLength; i++) {
            this._caches[i] = new ListNode<T>(0, null)
        }
    }

    private _getListNode(id: number, data: T) {
        let node = this._caches.pop()
        if (node) {
            node.id = id
            node.data = data
        } else {
            node = new ListNode<T>(id, data)
        }
        return node
    }

    private _putListNode(node: ListNode<T>) {
        node.id = 0
        node.data = null
        node.next = null
        node.prev = null
        this._caches.push(node)
    }

    forEach(func: (data: T) => void) {
        let cur = this.head
        while (cur) {
            let data = cur.data
            cur = cur.next
            func(data)
        }
    }

    filter(func: (data: T) => boolean) {
        let arr = []
        this.forEach((cur) => {
            if (func(cur)) {
                arr.push(cur)
            }
        })
        return arr
    }

    find(func: (data: T) => boolean) {
        let cur = this.head
        while (cur) {
            if (func(cur.data)) {
                return cur.data
            }
            cur = cur.next
        }
        return null
    }

    toArray(): Array<T> {
        let arr = []
        let cur = this.head
        while (cur) {
            arr.push(cur.data)
            cur = cur.next
        }
        return arr
    }

    map(func: Function) {
        let arr = []
        this.forEach((cur) => {
            arr.push(func(cur))
        })
        return arr
    }

    // 在链表尾部添加节点  
    append(data: T): number {
        let id = (data as ILinkedListData).uuid
        if (!id) {
            id = ++GameLinkedList._gid;
        }

        const newNode = this._getListNode(id, data);
        if (!this.head) {
            this.head = newNode;
            this.tail = newNode;
        } else {
            newNode.prev = this.tail;
            this.tail.next = newNode;
            this.tail = newNode;
        }
        this._mapNodes[id] = newNode
        this.length++;
        if (!(data as ILinkedListData).uuid) {
            (data as ILinkedListData).uuid = id;
        }
        return id;
    }

    // 在链表头部添加节点  
    prepend(data: T) {
        let id = (data as ILinkedListData).uuid
        if (!id) {
            id = GameLinkedList._gid++
        }
        const newNode = this._getListNode(id, data);
        if (!this.head) {
            this.head = newNode;
            this.tail = newNode;
        } else {
            newNode.next = this.head;
            this.head.prev = newNode;
            this.head = newNode;
        }
        this._mapNodes[id] = newNode
        this.length++;
        if (!(data as ILinkedListData).uuid) {
            (data as ILinkedListData).uuid = id;
        }
    }

    // 删除指定节点  
    deleteNode(node: ListNode<T>) {
        if (!node) {
            throw new Error('Node not found in the list');
        }
        if (node.prev) {
            node.prev.next = node.next;
        } else {
            this.head = node.next;
        }
        if (node.next) {
            node.next.prev = node.prev;
        } else {
            this.tail = node.prev;
        }
        delete this._mapNodes[node.id]
        this._putListNode(node)
        this.length--;
    }

    // 通过id 获取节点
    get(id: number): ListNode<T> {
        return this._mapNodes[id]
    }

    // 删除指定节点  
    remove(id: number) {
        let node = this.get(id);
        if (node) {
            this.deleteNode(node);
        }
    }

    exsit(func: (data: T) => boolean): boolean {
        let cur = this.head
        while (cur) {
            if (func(cur.data)) {
                return true
            }
            cur = cur.next
        }
        return false
    }

    clear() {
        let cur = this.head
        while (cur) {
            this._caches.push(cur)
            cur = cur.next
        }
        this.length = 0
        this.head = null;
        this.tail = null;
    }

    // 打印链表  
    printList() {
        let current = this.head;
        while (current) {
            console.log(current.data);
            current = current.next;
        }
    }
}
