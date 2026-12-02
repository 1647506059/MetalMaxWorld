import { RIVETJAW_BOUNTY, RIVETJAW_OBJECT, RIVETJAW_PAYOUT } from '../content/definitions/BattleDefinition';
import type { Snapshot } from './contracts/Contracts';
import type { ReadonlyData } from './ecs/World';

type DialogueState = ReadonlyData<Pick<Snapshot, 'flags' | 'map' | 'mapChanges' | 'rewards'>>;
interface Speaker { name: string; greeting?: string; clue: string; aftermath?: string; }

export const SCRAPYARD_LANDMARK = 'landmark.r01.scrapyard';
export const RIVETJAW_ROUTE = '出锈河镇沿大路向西，在拐角向北。接上通旧桥的横路后向东，走北岔进回收场支路。过了围栏缺口，往东北找。';
export const RIVETJAW_COLLECTION = '回锈河镇东北的猎人公会领赏';

const speakers: Record<string, Record<string, Speaker>> = {
    r01_town: {
        'facility.r01.father': { name: '父亲',
            clue: '我找你那几天，看见回收工绕开镇北的废料场。真要去追铆牙，先把归途的装甲和主炮弹补足。',
            aftermath: '回收工又从北边进货了。你把车开进院子，我听听发动机漏不漏气。' },
        'facility.r01.guild': { name: '公会办事员',
            clue: '通缉照上是台有大夹爪的履带拆解机。废料场里也有普通怪物。确认铆牙停机后回来找我，赏钱就记在这一单。',
            aftermath: '通缉单已摘下来了。我给回收工留了一份结案的抄件。' },
        'facility.r01.equipment': { name: '装备店掌柜', greeting: '护具试了再买。荒地上哪块铁皮会飞起来，谁也说不准。',
            clue: '上次一位回收工从废料围栏的缺口逃回来，护背给刮成了两片。要去找铆牙，最好驾车穿过缺口。' },
        'facility.r01.tools': { name: '工具店店员', greeting: '应急包治伤，维修包补装甲。你从路上捡来的废件也可以放秤上。',
            clue: '回收工说，通往废料堆的轮印在围栏缺口分开了。找那串最宽的履带印，顺着它往东北。车上留一包补装甲的耗材。' },
        'facility.r01.vehicle': { name: '战车店整备员', greeting: '把车开进镇，我给你看装甲厚度和弹仓。炮弹和装甲片各有价。',
            clue: '铆牙会先把夹爪张开，下一回合才下重手。看见它张爪就准备防御。留几发主炮弹给它。' },
    },
    r01_pine: {
        'facility.r01.equipment': { name: '松原装备店掌柜', greeting: '林边常挂破袖口。试试这件护衣，抬一抬胳膊。',
            clue: '有个收铁的来换护衣，说是从锈河镇北那道废料围栏钻出来的。你在松原的林场找不到铆牙。' },
        'facility.r01.tools': { name: '松原工具店店员', greeting: '有松脂粘住了箱扣。你要补给，我拿干净的这箱。',
            clue: '送货人把锈河镇北面的料场从货单上划掉了，就因为铆牙。到了镇上可以去公会问清岔路。' },
        'facility.r01.vehicle': { name: '松原战车店整备员', greeting: '木刺卷进履带得挑干净。弹仓也打开，我一道看。',
            clue: '我给北岸的拖车换过挡泥板，上头有被夹弯的折痕。追铆牙前算算装甲还剩多少，试炮留到车况查完。' },
        'r01_pine.inn': { name: '松原旅店老板娘', greeting: '松籽汤在炉上。把外套晾起来，床已经铺好了。',
            clue: '跑短途的客人说，锈河公会那张通缉挂的是铆牙。它原先替人拆废车，现在连回收工的车也抓。' },
    },
    r01_dune: {
        'facility.r01.equipment': { name: '鸣沙装备店掌柜', greeting: '先把领口扣严。这里一阵风就能把沙灌进背心。',
            clue: '我见过一张铆牙的通缉抄件。有人把拆解机画成了沙虫，你到了锈河找公会看原单，别追错了影子。' },
        'facility.r01.tools': { name: '鸣沙工具店店员', greeting: '开盖前先把沙拍掉。应急包和装甲补充包在不同的箱子里。',
            clue: '砂舟进过一批补装甲的货，说去锈河镇北料场的人总要多带些。你也可以直接在锈河补给。' },
        'facility.r01.vehicle': { name: '鸣沙战车店整备员', greeting: '先清进气口里的细沙。要补装甲还是要装填主炮？',
            clue: '北边的同行说，铆牙打起来会抬臂、张开大夹爪。夹爪张到头，就该防它下一击。' },
        'r01_dune.inn': { name: '鸣沙旅店店主', greeting: '床铺上的沙刚抖掉。先喝口水，壶搁在门边。',
            clue: '有客人拿了铆牙的抄件就往回赶。领钱得回锈河镇的猎人公会，这里只管留一张床。' },
    },
    r01_world: {
        'story.r01.townsperson': { name: '回收工',
            clue: '去镇北废料场找围栏南边的缺口。上回我就是从那儿倒车出来的。里头一响起铁爪拖地的声儿，我就知道它又来了。',
            aftermath: '今天我头一回敢靠近围栏里面。你爹该听听，回收工们都说这条路能走了。' },
        'npc.r01.merchant.shazhou': { name: '砂舟', greeting: '货箱盖上有标价。常用的补给在手边，东边来的货另放一箱。',
            clue: '回收工改在锈河镇南边交货，说铆牙守着镇北的废料场。要回去打听，直接找镇上的猎人公会。',
            aftermath: '这趟货单又能写上北边废料场了。下回装车，大概能少绕一段。' },
        'npc.r01.merchant.guard': { name: '老栓', greeting: '车停在帐篷外。里头几只箱子靠得紧，留给人走。',
            clue: '那种拆解机的重手在夹爪上。铆牙一张爪，下回合就压下来。出发前摸摸装甲片，底下的螺栓得结实。' },
        'npc.r01.merchant.assistant': { name: '阿禾', greeting: '我刚把货单和车位记好。你也记住车停在哪，东林的小路得步行。',
            clue: '我给送货人描过路线。出锈河镇先向西，向北的岔口进回收场支路。看到围栏缺口，就照料场里的旧路向东北走。' },
        'landmark.r01.expansion.village_-25_-46': { name: '松林守站人', greeting: '松枝添进炉里了。杯子捂一捂手，床铺给你留着。',
            clue: '锈河的车队最近只在镇南交货。北边的回收场有台铆牙，公会正找能开车进去的人。' },
        'landmark.r01.expansion.ruin_16_-25': { name: '北岭守站人', greeting: '把斗篷搭在那根横梁上。风从北窗进，我刚塞了条布。',
            clue: '我替锈河的回收工传过话。过旧桥后找往北的回收场支路。公会在镇里，去之前看看那张通缉。' },
        'landmark.r01.expansion.ruin_199_41': { name: '旱原守站人', greeting: '从缸里舀水，别碰旁边存油的桶。今晚还有空床。',
            clue: '往西送水的客人说，铆牙在锈河镇北。这里的旧机壳是捆在车上拉走的，见着了不用追。' },
        'landmark.r01.expansion.village_142_65': { name: '东林守站人', greeting: '进树林时把车留在宽地。从树缝回来，我给你备了热水。',
            clue: '去锈河料场的那伙人把车停得太远，回来时跑得够呛。听说铆牙还在镇北，真找它就把车开到围栏缺口。' },
        'landmark.r01.expansion.ruin_-39_155': { name: '西南守站人', greeting: '屋里的地板有几块松的。沿墙走，靠窗那张床能用。',
            clue: '锈河有人悬赏铆牙。消息从北边来，领赏也得进锈河镇，别在南边的村子挨家挨户问。' },
        'landmark.r01.expansion.ruin_82_154': { name: '沙海守站人', greeting: '把挂帘压住，沙一进来就扫不净了。你先坐下歇歇。',
            clue: '有人从锈河回来借过拖绳。他在北面废料场撞上了铆牙，装甲打没了才想起还有补充包。' },
        'landmark.r01.expansion.village_114_157': { name: '流沙守站人', greeting: '水壶放在阴处，趁没晒热喝一口。累了就在里边躺会儿。',
            clue: '商队带的通缉抄件印着锈河公会的章。说的是镇北废料场的铆牙，不在这片沙里。' },
        'landmark.r01.expansion.village_82_-53': { name: '湖畔村民', greeting: '把靴底的泥在门槛上蹭掉。炉边有位置，坐下暖暖手。',
            clue: '从锈河来的收铁人老提到一道废料围栏。铆牙在镇北那一处，湖边听见的响动是缆绳敲桩子。' },
        'landmark.r01.expansion.village_-55_95': { name: '西河村民', greeting: '桥上风大，进来缓一缓。刚烧好一壶水。',
            clue: '去锈河问铆牙，过旧桥后别急着南下。北岔口通围栏废料场，进镇也能在公会打听。' },
        'landmark.r01.south_village': { name: '南岸住户', greeting: '给你留了床。要看镇上的烟，站到河边那块石头上。',
            clue: '北边来的回收工借过一间空屋，说是躲铆牙。赏钱挂在锈河镇东北的猎人公会，那边清楚详情。' },
        'landmark.r01.expansion.village_29_155': { name: '南河船工', greeting: '绳子给我。你在岸边棚里歇一阵，我把船拴牢。',
            clue: '有一船本该从北岸废料场装的旧铁迟迟没来。货主说铆牙在锈河镇北，等公会结案才继续送。' },
        'landmark.r01.expansion.village_198_150': { name: '绿洲住户', greeting: '借你一块阴凉地，水也放在这儿。睡醒再赶路吧。',
            clue: '那份通缉是西边锈河发的。追铆牙得先回锈河，镇北看见围栏了才算找对地方。' },
    },
};

export function rivetjawStatus(s: DialogueState): 'before-home' | 'wanted' | 'pending' | 'claimed' {
    if (!s.flags.R01_HOME) return 'before-home';
    const status = s.rewards[RIVETJAW_BOUNTY];
    if (status === 'claimed' || status === 'pending') return status;
    // Older saves can record the defeated object without the pending reward.
    return s.mapChanges.r01_world?.resolvedIds.includes(RIVETJAW_OBJECT) ? 'pending' : 'wanted';
}

export function chapterGreeting(s: DialogueState, id: string): string | undefined {
    const speaker = speakers[s.map.mapId]?.[id];
    return speaker?.greeting ? `${speaker.name}：${speaker.greeting}` : undefined;
}

export function chapterBountyTopic(s: DialogueState, id: string): { label: string; text: string } | undefined {
    const speaker = speakers[s.map.mapId]?.[id];
    const status = rivetjawStatus(s);
    if (!speaker || status === 'before-home') return;
    const label = { wanted: '打听铆牙', pending: '问铆牙赏金去哪领', claimed: '问回收场近况' }[status];
    const line = status === 'wanted' ? speaker.clue : status === 'pending'
        ? `既然铆牙已经停机，${RIVETJAW_COLLECTION}。公告写的是 ${RIVETJAW_PAYOUT}G。`
        : speaker.aftermath ?? '锈河公会已经结案。北边回收场又有运料的车去了。';
    return { label, text: `${speaker.name}：${line}` };
}

export function scrapyardReport(s: DialogueState): string {
    switch (rivetjawStatus(s)) {
        case 'before-home': return '围栏南边有一道缺口，旧履带印向东北延伸。';
        case 'wanted': return '最宽的一串履带印穿过围栏缺口，顺着场内旧路往东北。废车堆里传来铁爪拖地的声音。';
        case 'pending': return `夹爪的拖痕断在废车堆旁。${RIVETJAW_COLLECTION}。`;
        case 'claimed': return '围栏旁多了几道运料车的轮印。回收工已经回来干活了。';
    }
}
