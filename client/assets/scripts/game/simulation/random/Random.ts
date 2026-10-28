/** Serializable xorshift32 stream. Presentation randomness must use a different source. */
export class Random {
    private value: number;
    constructor(state: number) {
        if (!Number.isInteger(state) || state < 0 || state > 0xffffffff) throw new Error('Invalid random state');
        this.value = state || 0x6d2b79f5;
    }
    next(): number {
        let x = this.value;
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        this.value = x >>> 0;
        return this.value / 0x100000000;
    }
    save(): number { return this.value; }
}
