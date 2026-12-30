/** The input line doubles as a quick selector. Below it sit the character rows and the action row. */
export type EntryKind = 'hero' | 'vehicle' | 'gold';
type Page = { title: string; keys: string };
const people: Page = {title:'人名',keys:'阿岚小满铁生青禾安南星风沙石山海雨雪川云松林灰雀河岸枫秋叶雷鸣北光阳月响'};
const vehicles: Page = {title:'车名',keys:'归途铁豆锈河快车号疾风野狼猎犬黑猫虎红沙白烟蓝火炮轮甲追光天马流星战鹰龙'};
const letters: Page[] = [
    {title:'大写',keys:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'},
    {title:'小写',keys:'abcdefghijklmnopqrstuvwxyz0123456789'},
];
const presets: Record<EntryKind,string[]> = {
    hero: ['阿岚','小满','铁生','青禾','阿响','南星'],
    vehicle: ['归途','铁豆','野狼','疾风','红沙','追光'],
    gold: ['100','300','1000','3000','10000','100000'],
};
const wrap = (value: number, size: number) => (value+size)%size;

export class EntryGrid {
    readonly pages: Page[];
    readonly columns: number;
    readonly limit: number;
    readonly actions: string[];
    private readonly suggestions: string[];
    private column = 0;
    row = -1;
    page = 0;

    constructor(kind: EntryKind, current: string, confirm: string) {
        const gold = kind === 'gold';
        this.columns = gold ? 5 : 9;
        this.limit = gold ? 6 : 8;
        this.pages = gold ? [{title:'数字',keys:'1234567890'}]
            : [...(kind === 'hero' ? [people,vehicles] : [vehicles,people]),...letters];
        this.actions = gold ? ['退格','清空',confirm] : ['换页','退格','清空',confirm];
        this.suggestions = current && !presets[kind].includes(current) ? [current,...presets[kind]] : presets[kind];
    }
    get keys(): string { return this.pages[this.page].keys; }
    get rows(): number { return this.keys.length/this.columns; }
    get index(): number { return this.row < 0 ? -1 : this.row*this.columns+this.column; }

    suggest(text: string, by: number): string {
        this.row = -1;
        const i = this.suggestions.indexOf(text);
        return this.suggestions[wrap((i < 0 && by < 0 ? 0 : i)+by,this.suggestions.length)];
    }
    turn(by: number): void { this.page = wrap(this.page+by,this.pages.length); }
    select(index: number): void {
        this.row = index < 0 ? -1 : Math.floor(index/this.columns);
        this.column = index < 0 ? 0 : index%this.columns;
    }
    move(dx: number, dy: number): void {
        const width = (row: number) => row===this.rows ? this.actions.length : this.columns;
        if (dx) this.column = wrap(this.column+dx,width(this.row));
        if (!dy) return;
        const target = wrap(this.row+1+dy,this.rows+2)-1;
        // Entering from the text line, Down starts at the first glyph and Up goes to Done.
        this.column = this.row < 0 ? (dy > 0 ? 0 : this.actions.length-1)
            : Math.floor((this.column+.5)*width(target)/width(this.row));
        this.row = target;
    }
}
