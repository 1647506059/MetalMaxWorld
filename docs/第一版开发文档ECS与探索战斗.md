# 第一版开发文档 ECS 与探索战斗

更新日期：2026年10月28日。对应实现版本 `r01.playable.1`，地图内容版本 `world.r01.area10.5.playable.1`。

第一版实现单主角、单战车的可玩闭环：从工厂出口出发，沿安全路线回锈河镇，找父亲报平安并补给，出镇按移动步数遭遇敌人，选择回合指令，结算胜利、逃跑或战败后继续探索。核心状态由纯 TypeScript ECS 持有；Cocos 和浏览器负责输入、资源、动画与显示。

## 运行入口与操作

客户端工程：`E:\MmSpace\metal-max-world\client`。Cocos 入口仍为 `assets/scene/main.scene`，原有工程 UUID、启动脚本 UUID、UI 框架和插件保留。

在客户端目录运行：

```powershell
npm run export:v1
npm run preview:v1
```

浏览器访问 `http://127.0.0.1:4210/`。方向键或 WASD 每次移动一格；E 与附近对象交互；V 下车或在原停车点上车。界面的“沿路回家补给”和“出镇探索遇怪”仅规划路径并发送正常移动、交互指令，不修改坐标、剧情标记或随机结果。手动移动会中断自动寻路。

首次回家要经过镇民相遇点，获得 `R01_FATHER_NEWS`。进入锈河镇后，在父亲修理铺旁交互，设置 `R01_HOME`，恢复 HP、SP 并补足至12发主炮弹药。此后野外遇敌开放。战斗中选择目标，然后使用主炮、个人武器、防御、应急包、维修包或逃跑；结果页点击“结束战斗，返回地图”。

浏览器独立预览运行的是同一个 `GameApplication` 和 `GameWorld`，但采用 Canvas/DOM 显示。它的运行结果与 Cocos 编辑器运行验收分别记录。

## 第一版范围

| 模块 | 已实现的行为 |
| --- | --- |
| 首区地图 | 320×288格，90个分块的最新布局，负坐标、逐格碰撞、四向移动、镜头跟随 |
| 人车关系 | 步行、驾驶、原地停车、原停车点上车、2×2战车通行、疏林限制 |
| 地点切换 | 大地图与锈河镇独立视图，稳定逻辑世界、返回点、加载失败恢复 |
| 首次回家 | 镇民标记、进镇、父亲修理铺报平安、补给、开启野外遇敌 |
| 随机遇敌 | 成功移动计步、最小步数、区域表、安全区、剧情解锁、战后保护步数 |
| 可见怪 | 铆牙地标，交互或踏入触发；胜利后写入地图变化，读档后不复活 |
| 回合战斗 | 单人或单车对1至2个普通敌人；目标选择、主炮、个人武器、防御、补给、逃跑 |
| 结算 | 金币、经验累计、应急包掉落；战败损失10%现有金币；唯一战斗ID防重复结算 |
| 保存 | 稳定探索快照、独立随机流、剧情与可见怪变化；浏览器本地保存及读取 |
| 表现 | 最新主角v02、战车重绘v02、怪物v02、动态水面、浏览器与Cocos两个适配器 |

经验当前只累计，不自动升级。工厂内部、H-07剧情首战入口、20mm副炮装配、多成员队伍、完整商店与装备数值、受击死亡动画均属于后续范围；H-07的敌人数据与遭遇表已预置，可由后续工厂事件接入。父亲的补给是第一版免费整备服务，尚未接入收费经济。

## 分层与依赖方向

```mermaid
flowchart LR
    Input[键盘 触控 指令面板] --> App[GameApplication]
    App --> Logic[GameWorld 与 ECS Systems]
    Content[纯数据地图与敌人定义] --> Logic
    Logic --> State[只读 Snapshot 与 DomainEvent]
    State --> Cocos[Cocos 地图与战斗 Presenter]
    State --> Browser[浏览器 Canvas 与 DOM]
    App --> Port[ScenePort 接口]
    Port --> Host[Cocos 或浏览器场景适配器]
```

`simulation`、`application`、`content` 不导入 `cc`、节点、精灵、UI管理器、表现层或资源加载器。核心没有 `Math.random()`、墙钟、动画回调和浏览器存储。主逻辑通过显式玩家指令推进，动画只读取已提交状态。即使帧率下降、动画暂停或资源晚到，也不能改变伤害、遇敌和掉落结果。

`GameApplication` 是外部写入口。渲染器订阅读取深度冻结的快照，发送明确命令；不得通过修改节点位置回写逻辑坐标，也不得在开火动画结束时扣弹药或发奖励。场景加载由应用层协调，领域层只发起地点转换请求，不调用 `director`。

### 代码位置

| 路径（相对client） | 责任 |
| --- | --- |
| `assets/scripts/game/simulation/ecs/World.ts` | 实体、组件、排序查询、延迟结构变更、快照恢复 |
| `assets/scripts/game/simulation/contracts/Contracts.ts` | 人物、车辆、库存、命令、事件和全局快照 |
| `assets/scripts/game/simulation/contracts/BattleContracts.ts` | 战斗会话、战斗组件和行动指令 |
| `assets/scripts/game/simulation/GameWorld.ts` | 权威状态、命令校验、移动与事件优先级、地点转换 |
| `assets/scripts/game/simulation/systems/EncounterSystem.ts` | 有效移动后的可见怪与暗雷判定 |
| `assets/scripts/game/simulation/systems/BattleSystem.ts` | 战斗实体创建、回合推进、伤害、消耗与结算 |
| `assets/scripts/game/content/definitions/BattleDefinition.ts` | 敌人参数与加权遭遇表 |
| `assets/scripts/game/application/GameApplication.ts` | 玩家API、订阅、保存与场景协调 |
| `assets/scripts/game/application/SceneCoordinator.ts` | 串行加载、超时、失败回滚、过期准备释放 |
| `assets/scripts/game/application/Navigation.ts` | 可选寻路输入辅助；输出仍需经过Move命令 |
| `assets/scripts/game/presentation/browser/FirstPlayablePreview.ts` | 浏览器地图、战斗、操作与本地存储 |
| `assets/scripts/game/presentation/cocos/GameBootstrap.ts` | Cocos启动、输入、常驻UI与应用生命周期 |
| `assets/scripts/game/presentation/cocos/V1MapPresenter.ts` | 可见窗口瓦片池、人车和水面动画 |
| `assets/scripts/game/presentation/cocos/BattlePresenter.ts` | 战斗图、目标选择与行动按钮 |
| `assets/scripts/game/infrastructure/cocos/CocosV1ScenePort.ts` | 复用地点布局资源、创建独立场景实例 |
| `assets/scripts/game/infrastructure/cocos/V1Resources.ts` | Cocos资源加载、Nearest采样与引用释放 |

原阶段0至2探索原型仍可通过 `npm run preview:ecs` 在4173端口单独查看，供回归对照。第一版主入口使用4210端口与最新地图数据。

## ECS 数据模型

| 组件或状态 | 内容与约束 |
| --- | --- |
| `identity` | 持久ID、模板ID、actor/vehicle/inventory/enemy类型 |
| `position` | mapId、整数格坐标、四向朝向；核心不保存Node或像素坐标 |
| `actor` | HP、最大HP、等级、天赋与累计经验 |
| `vehicle` | SP、最大SP、主炮、副炮、特殊槽、底盘、发动机、C装置和弹药 |
| `driver` | 人物与车辆持久ID、walk/drive模式；下车后车辆坐标保留 |
| `inventory` | 唯一道具实例、模板ID、金币；消耗必须由逻辑删除实例 |
| `battleUnit` | 当前战斗ID、阵营、战斗单位ID、HP投影、攻防速度和防御状态 |
| `battle` | 来源、背景、回合、指令/结果阶段、胜负、奖励和有限长度日志 |
| `map` | 当前地图、累计成功距离、遇敌计步、战后保护距离 |
| `flags` | 一次性剧情标记；首版使用FATHER_NEWS与HOME |
| `mapChanges` | 每图已解决对象ID；可见怪只在胜利后消除 |
| `random` | encounter、battle、loot三条可保存的独立随机流 |

人物、战车和库存是三个常驻实体。战斗开始时，人物获得临时 `battleUnit`，每个敌人创建一个临时ECS实体。战斗结果确认后删除敌方实体、移除人物战斗组件，保留人物、车辆、库存、随机流和剧情。

战车与人物的HP/SP仍保存在常驻组件中，战斗单位的我方HP是当前HP加驾驶状态SP的显示投影。敌人的HP以其战斗组件为权威。受击时先修改常驻HP/SP，再同步我方战斗投影，避免出战斗后血量恢复成旧值。

组件读取和快照均返回副本，结构变化在 `flush()` 屏障后生效；查询结果按实体编号排序。同种子、相同输入与内容版本应得到相同的状态和事件。

## 指令与推进顺序

```typescript
type ExplorationCommand =
  | { type: 'Move'; direction: 'north' | 'east' | 'south' | 'west' }
  | { type: 'ChangeTravelMode'; mode: 'walk' | 'drive' }
  | { type: 'Interact'; objectId: string }
  | { type: 'Wait' };

type CombatCommand =
  | { type: 'BattleAction'; battleId: string; action: BattleAction }
  | { type: 'FinishBattle'; battleId: string };
```

`GameApplication.send()` 自动生成连续命令序号，并限制玩家可用命令。转换提交与中止只由 `SceneCoordinator` 使用内部指令完成。非法方向、无效目标、过期战斗ID、没有弹药或道具、战斗中移动等请求，在修改tick、随机流、资源与状态之前拒绝。

探索顺序是：命令校验 → 移动及碰撞 → 一次性剧情 → 地点入口 → 可见怪 → 战后保护 → 安全区 → 随机遇敌 → 结构提交。一次移动最多选择一个高优先级事件，不能在进镇同一步再触发随机战斗。

第一版采用按指令推进的格子逻辑tick，不用渲染帧的dt决定移动和遇怪。输入适配器按约140ms采样长按方向，核心仍逐条检查。动画和镜头可独立按dt更新，其时间不参与核心计算。

## 大地图与地点转换

当前世界坐标x向东、y向南；范围x=-96至223、y=-96至191。每块32×32格，每格32工程像素。逻辑通过 `originX/originY` 把全局格坐标映射到数组索引，负数不会重置为局部坐标。人物验证1×1格，战车验证2×2格全部可驾车通行，禁止从树缝或边界切角。

原始90个分块保持不变。`tools/export-v1-content.cjs` 核对各块SHA-256，合成第一版的纯碰撞、对象和表现数据，写入 `assets/resources/gameplay/v1/region01.json`。首版一次加载首区完整逻辑数据，渲染仅投影镜头范围：Cocos使用32×18格的复用节点池，浏览器绘制960×576窗口。此实现尚未接入资源按需流式加载；已有 `WorldGrid/ChunkWindow` 留作后续接入。

大地图使用最新 `overworld_fc` 图集，firstgid为2049；独立镇内场景沿用其原有 `wasteland_r01` 图集，firstgid为1。两者对应不同地点，表现层按地图选择图集，不把旧图集加入当前大地图。水面按Tiled animation的局部编号播放，共享表现时钟。

跨分块不重新创建GameWorld。只有进出锈河镇才调用ScenePort创建新的地点视图。转换期间锁输入；准备失败退回入口外安全格；过期加载结果释放，不得覆盖更新后的场景。上车时同时同步车辆位置与朝向，使驾驶状态快照可直接恢复。

## 遇敌规则

| 参数 | 第一版配置 |
| --- | --- |
| 开放条件 | 父亲交互设置 `R01_HOME` |
| 随机计步 | 成功移动到开放区域且不在安全区时累计；等待、撞墙不累计 |
| 最小步数 | 8格 |
| 每步概率 | 达到最小步数后，每个符合条件的成功移动有22%概率触发 |
| 战后保护 | 6个成功移动步数；可见怪优先于保护步数 |
| 区域表 | 荒野、回收场、森林及外围默认荒野表；具体区域优先 |
| 可见怪 | 铆牙，报平安后出现；交互或进入对象格触发 |

`encounterDistance` 在战斗开始和结束时重置；安全区不累计也不抽随机，保护步数在成功移动后递减。可见怪不依赖随机计步，战败或逃跑不清除对象。特殊敌人禁止逃跑，该命令仍会消耗一回合并受到反击。

抽遭遇与选择加权敌群使用encounter流，战斗命中和伤害扰动使用battle流，胜利掉落使用loot流。停留在战斗画面、播放水纹或暂停动画都不能抽取这些随机数。

## 第一版战斗规则

```mermaid
stateDiagram-v2
    探索 --> 选择指令: 有效遇敌
    选择指令 --> 回合计算: 合法BattleAction
    回合计算 --> 选择指令: 双方仍存活
    回合计算 --> 结果: 胜利 战败 逃脱
    结果 --> 探索: FinishBattle 清理临时实体
```

每次合法指令推进一整个回合。存活单位按速度从高到低行动，同速按实体编号稳定排序。死亡单位跳过，选定目标已被击败时不能继续扣弹或攻击。第一版敌方AI只对我方执行普通攻击。

### 数值与消耗

命中率92%，伤害为 `max(1, 攻击力 - 防御力 + randomInt(-2,2))`；防御状态把本回合伤害向下取整减半，最少1点。主炮攻击力29，个人武器16；驾驶防御8、速度10，徒步防御4、速度12。这些均为本项目首版调试值，不是FC原版数值。

| 行动 | 行为 |
| --- | --- |
| 主炮 | 仅驾驶时可用，实际执行攻击时扣1发，未命中也消耗；空弹药请求拒绝 |
| 个人武器 | 不耗主炮弹药，驾驶与步行均可用，避免弹尽无法继续战斗 |
| 防御 | 当回合全程生效，包括比我方更快的敌人的攻击；下次指令重新确定 |
| 应急包 | 从库存删除1个实例，恢复至多40HP；满HP或无库存时拒绝 |
| 维修包 | 驾驶时删除1个实例，恢复至多35SP；满SP或无库存时拒绝 |
| 逃跑 | 随机遭遇成功率65%；失败后敌方继续行动，成功不发奖励 |

驾驶时先扣SP，溢出伤害扣主角HP；徒步直接扣HP。本版SP为装甲缓冲，SP归零仍可行驶和使用现有主炮，尚未模拟车辆部件损坏。HP为零判负。开火动画仅根据 `BattleTurn.mainFired` 播放，防御或使用道具不会误播主炮后坐。

### 敌人参数

| 敌人 | HP | 攻击 | 防御 | 速度 | 金币 | 经验 |
| --- | --- | --- | --- | --- | --- | --- |
| 拾铁巨蚁 | 22 | 10 | 2 | 8 | 12 | 10 |
| 酸囊杀人虫 | 27 | 12 | 3 | 12 | 16 | 14 |
| 锅壳蜗牛 | 34 | 10 | 8 | 3 | 20 | 18 |
| 断管生物炮 | 38 | 16 | 4 | 5 | 24 | 22 |
| H-07 | 76 | 17 | 7 | 9 | 80 | 65 |
| 铆牙 | 105 | 18 | 8 | 6 | 150 | 100 |

敌群配置与参数集中于 `BattleDefinition.ts`。新增敌人先提供模板、图像ID和遭遇表，再由地图区域或对象引用，不能在渲染器里硬编码生成核心敌人。

### 结算与返回

胜利立即把所有敌人的金币和经验加入常驻组件，40%概率掉落一个应急包；道具实例ID由战斗ID派生。特殊怪胜利时把对象ID加入 `mapChanges[mapId].resolvedIds`。`committedBattleIds` 防止同一战斗重复结算。

逃跑不发奖励，返回战斗前原位置。战败扣除当前金币的10%并向下取整；确认结果后回本图安全出生点，恢复最大HP和20%最大SP，车辆一同回收，弹药与库存消耗保留。胜利不自动回血、不补弹、不复活特殊怪。

结果确认只清理临时战斗实体、回到探索并设置保护步数；不能再次调用奖励发放。浏览器“自动选择指令”也只按普通玩家API发送攻击或补给命令，不直接设置胜利。

## 保存与恢复

稳定探索快照包括ECS实体、人物与车辆位置、背包、金币、HP/SP/弹药、经验、剧情标记、各地图返回点与已解决对象、三条随机流、战斗序号、已结算战斗ID及命令/事件序号。

场景转换中、战斗指令中和结果尚未确认时禁止保存。浏览器写入 `mmw.v1` 槽，覆盖前保留 `mmw.v1.backup`。读档先校验，再替换当前应用；坏档不能销毁当前进度。Cocos已提供同一 `GameApplication.save()` 接口，原生持久化介质与存档菜单尚未接入。

恢复必须匹配地图内容版本，并核对实体ID、数值、通行、车辆绑定与临时战斗组件。旧占位地图内容版本与当前大地图不同，不能直接套坐标；需要后续显式迁移。新增战斗字段对同一地图版本的旧稳定快照有缺省补全。

## 资源和表现约定

`assets/resources/gameplay/v1/` 是第一版加载入口。地图、主角、战车和怪物的图集与元数据由导出脚本从当前项目资源复制，`source-manifest.json` 保存来源和哈希。工程版均保持Nearest过滤，关闭mipmap和裁边；不要让图集打包改动原始矩形。

主角与战车的每帧矩形、动作序列和毫秒时长来自资源JSON。战车使用本轮重绘的初始主炮版本，不混用旧战车或副炮升级版。怪物使用重绘v02，按各自尺寸和朝向显示。第一版有角色待机、行驶和主炮后坐表现，怪物目前以待机动画显示回合结果；完整攻击演出队列、弹丸、音效、受击和死亡表现待后续制作。

表现时间只用于视觉插帧、水纹和动画。逻辑先提交回合，UI读取快照更新HP与日志；完整的演出队列以后可消费带序号的领域事件，不能用动画事件二次计算伤害。

## 验证与验收

在客户端目录执行：

```powershell
npm run export:v1
npm run build:logic
node --test tests/*.test.cjs
npm run check:logic-boundaries
node tools/preview.cjs --v1 --build-only
npm run verify:preview
npm run verify:scenes
npm run typecheck:creator -- 'D:\Softwares\CocosDashboard\resources\editors\Creator\3.8.8\resources\resources\3d\engine'
```

新增逻辑验收覆盖：成功移动计步、安全区与撞墙不抽随机；2×2通行与实际90块地图回家路线；战斗锁定探索；目标、弹药、补给和过期指令；SP抵伤；胜利结算幂等；原地返回与战后保护；逃跑与战败恢复；特殊怪读档不复活；同种子重放。

浏览器人工走查使用正常页面按钮验证首次回家、父亲补给、出镇遇敌、目标选择、扣弹和SP变化、战斗结果及返回地图。Cocos使用本机真实3.8.8声明做类型检查。当前MCP未发现在线Creator工程实例，编辑器内运行与移动设备性能仍需在对应引擎中验收；不把浏览器预览与静态检查记录为Creator运行通过。

### 本轮验收结果

| 检查 | 结果 |
| --- | --- |
| 全部Node测试 | 46项通过，含新增10项第一版逻辑测试、3项新版Cocos资源/场景契约测试 |
| 纯逻辑依赖边界 | 18个文件及传递依赖通过，不依赖引擎或UI |
| Creator 3.8.8真实声明 | 54个项目TS文件通过；原temp缓存未改动 |
| 当前工程类型检查 | `npm run typecheck` 通过 |
| 原探索预览回归 | 实际编译包DOM模拟通过五次往返、加载重试与存读档 |
| 场景资源检查 | 场景序列化、脚本UUID、单启动入口、项目UUID与九个插件通过 |
| 地图与UI核心检查 | 地图源哈希、车辆通道、入口及原有UI生命周期通过 |
| 浏览器实际闭环 | 回家补给后在(70,42)遭遇巨蚁与杀人虫；使用防御、维修、主炮和个人武器后胜利 |
| 返回与恢复 | 胜利获得28G、24经验；原地返回，保留SP91、主炮10发与剩余库存；移动到(71,42)后读档恢复(70,42)及6步保护 |
| Creator实际运行 | 未验证：当前没有在线工程桥实例；此项与上面的类型/契约检查分开 |

机器可读结果保存于[validation.json](previews/v1/validation.json)。

![第一版战斗实际预览](previews/v1/battle.png)

![战后地图与存档恢复](previews/v1/exploration.png)

## 后续开发顺序

1. 在Creator 3.8.8打开main，验证资源导入、常驻UI、地图投影、战斗触控与场景返回，完成设备性能基线。
2. 把领域事件接入完整战斗演出队列，加入攻击、弹道、受击、音效和死亡表现；战斗算法与结算接口不变。
3. 接入工厂内部和H-07剧情首战、唯一掉落与20mm副炮安装，扩充装备状态而不是替换车辆身份。
4. 增加多成员意图收集、敌方目标选择、等级成长与付费整备，保持同种子重放和保存兼容。
5. 用已有ChunkWindow替换完整地图预加载，仅改变内容和资源获取方式，保持全局坐标、对象ID、逻辑世界和存档规则。
