# 世界 ECS 与事件驱动实现

第一章《归途》的浏览器试玩和 Cocos 客户端共用同一个 TypeScript 模拟入口。`GameWorld` 负责命令顺序和会话资源，各玩法系统按组件能力读取并更新实体。两端把输入转成玩家命令，用同一份只读更新驱动地图、HUD、对话和战斗演出。

```mermaid
flowchart LR
    Input["键盘 / 触控 / 菜单"] -->|PlayerCommand| App["GameApplication"]
    App --> World["GameWorld 命令与会话"]
    World --> Systems["移动 / 探索 / 整备 / 战斗系统"]
    Systems <--> Dynamic["动态实体与组件"]
    Systems --> Objects["地图对象 ECS 与区块索引"]
    World -->|CommandResult| App
    App -->|GameUpdate| View["地图 / 对话 / 战斗投影"]
    View --> Canvas["浏览器 Canvas / DOM"]
    View --> Cocos["Cocos 节点 / 音效"]
    App --> Scene["SceneCoordinator"]
    Scene -->|ScenePort| Host["宿主场景加载"]
    Scene -->|场景状态与提交结果| App
```

## 状态和资源归属

| 数据 | 所属模块 | 生命周期 |
| --- | --- | --- |
| 大世界瓦片、通行掩码、区块对象 | `world-chunks/chunk_<x>_<y>.json` 与 `WorldGrid.ts` | 由清单定位，每块独立读取，离开窗口后释放 |
| 门、传送、刷怪区规则、寻路与地区总览 | `content/definitions/MapDefinition.ts` 与 `region01.json` | 地图级元数据、紧凑通行位图和总览色码 |
| 角色、战车、队伍库存 | `simulation/ecs/World.ts` 中的动态 ECS | 由玩法系统更新，实体 ID 与组件进入稳定存档 |
| 参战单位、参战队伍关系、H-07 战前检查点 | `BattleSystem.ts` 中的瞬态组件 | 进入战斗时附加，回到探索时清理 |
| NPC、互动对象、显敌和暗雷野怪组 | `simulation/ecs/MapEntities.ts` | 加载时创建组件，卸载时销毁 ECS 实例 |
| 互动历史、战斗结果、野怪剩余阵容和血量 | `Snapshot.fieldEntityStates` | 通过地图 ID 和稳定实体 ID 持久化 |
| 剧情标记、已解决对象、地图切换、随机数状态 | `simulation/GameWorld.ts` 与 `simulation/contracts/Contracts.ts` | 由模拟提交，使用现有的存档结构 |
| 场景实例、遮罩、镜头、动画、声音、面板焦点 | 场景端口和 `presentation/` | 随宿主场景和界面使用，由更新和本地时钟驱动 |

## 组件组合与地图查询

- `World<C>` 按组件键存储数据。`query(...keys)` 从最小的候选组件列开始求交集，按实体 ID 排序。结构变动通过 `create`、`set`、`removeComponent` 或 `remove` 提交到队列，系统调用 `flush` 后，后续查询才能读到变化。动态实体导出为原有的 `{ nextEntity, entities }`。
- 地图对象具有稳定 ID、位置、范围和状态，可组合 `npc`、`interaction`、`storyTrigger`、`visibleEncounter` 和 `pickup`。NPC 身份从章节摆放表或居民位置取得。野怪区在各相交区块生成 `wildEncounter` 组，遇敌系统按活跃实体和当前位置查询，沿用既有暗雷规则。
- 跨区块对象可来自多个区块，运行时保留一个实例并按源表顺序参与判定。调查和高亮使用同一份附近对象投影。地区总览使用整个区域的导航定义。

## 大世界区块生命周期

1. 导出器写出 90 个独立的 `world-chunks/chunk_<x>_<y>.json` 和 Cocos 元数据。`world-chunks.json` 只登记世界规格与资源路径，每块的瓦片、通行掩码和对象留在对应文件。`region01.json` 用每四格一个十六进制字符供全局寻路，用每格一个地形色码供地区总览。
2. 网页用 HTTP 按清单读取单块，Cocos 用 `resources.load` 取得对应的 `JsonAsset` 引用。`WorldChunkResidency` 复用仍在窗口内的资源。首次进大世界或读入世界存档时，先准备出生位置周围最多 3×3 个区块。玩家距离区块边界不超过 8 格时，预读下一窗口所需的一侧或相邻两侧，角部最多驻留 16 块。
3. `GameWorld` 只从就绪缓存安装 `WorldGrid`。窗口完整后才提交跨界移动、换图或战败返回。读取较慢时保留当前画面和玩法状态，长按在文件就绪后继续。脚本路线使用 `sendWhenReady`，输入取消或应用切换时终止等待中的命令。读取失败或超时可重试，失败的命令不消耗序号。
4. 离开活动及预载范围后，释放区块引用并移除对应 ECS 实例。过期读取结果释放其宿主引用；离开大世界或应用销毁后清空驻留。浏览器丢弃缓存数据，Cocos 通过区块租约归还 `JsonAsset` 引用。两端继续从同一 `GameUpdate` 绘制活跃区块和实体。

## 实体状态与存档

- `fieldEntityStates` 按地图 ID 和实体 ID 写入稀疏记录，保存 NPC 和互动对象的调查次数、野怪遭遇与结算状态。已有剧情标记、已拾取物件和已击败显敌继续从原有标记及 `mapChanges.resolvedIds` 读取。
- 暗雷野怪组的稳定 ID 由区域 ID 和区块键组成。撤退或战败时，存活单位和血量随该组记录保存。重新加载后，下次触发同一组遭遇会使用原阵容及血量。胜利后清除剩余阵容，后续暗雷可以生成新一组野怪。
- 读档从玩家实际位置建立活跃窗口并恢复组件状态。原有稳定存档可直接读取，新字段按首次变更写入。区块数据、ECS 运行编号和表现节点按本次会话重建。

## ECS 在玩法入口中的执行路径

| 玩法 | 系统调用和状态变化 |
| --- | --- |
| 移动、转向、乘降 | `GameWorld.dispatch` 调用 `TravelSystem.prepareTravel` 与 `applyTravel`。按稳定 ID 查找同时拥有 `identity`、`position`、`driver` 的驾驶员，再用 `driver.vehicleId` 定位拥有 `position`、`vehicle` 的关联车辆。系统校验发动机、通行和占地，按行走或驾驶模式提交位置与朝向。 |
| 地图触发与传送 | `TravelSystem` 提交位移后，把 `TravelAdvance` 交给 `ExplorationSystem`。系统按剧情、传送、遇敌的优先级处理。对话、调查、升降台和换图继续使用同一套驾驶员位置与关联车查询。 |
| 整备、商店和补给 | `PartyServiceSystem` 查询人物、驾驶员、车辆和队伍库存组件，先校验事务，再更新装备、弹药、金额和车辆位置。休息、拾取和剧情奖励通过稳定 ID 选择目标实体。 |
| 回合战斗与结算 | 战斗开始时附加 `battleUnit` 和 `battleCrew`，关联实际车辆、库存和参战名单；敌人持有 `battleEnemy`。只有同时匹配名单和所需组件的单位才参与目标选择、行动、计奖和清理。H-07 的战前数据随队伍组件保存，战败恢复后清理临时组件。 |

系统准备阶段可以在消耗命令序号前拒绝输入。实体写入按系统提交，后续系统读取已经提交的组件。地图进度、剧情标记和随机数流保存在会话资源中。第一章稳定存档继续使用原有人物、车辆、队伍库存结构，加载时拒绝战斗临时组件。

## 命令、事件和场景切换

1. 表现适配器发出 `app.send(PlayerCommand)`。应用层为命令分配序号，模拟层校验条件、执行系统并返回冻结的快照与领域事件。通行、奖励、剧情和战斗结算均在模拟层决定。
2. `app.subscribeUpdates(listener)` 同步提供首帧状态，后续发布 `command` 或 `scene` 更新。每份 `GameUpdate` 包含快照、事件、场景状态、附近对象和活跃区块投影。新订阅首帧的事件列表为空。观察者在通知中发起的新命令仍同步返回结果，其通知排在当前批次之后。订阅返回解除回调，场景销毁和应用替换时调用。
3. 地图切换先由模拟层产生待处理请求。协调器用 `ScenePort` 准备及激活目标，成功后发送内部提交命令，并把新地图与场景实例放在同一份更新中；失败则撤销请求，必要时恢复原场景。场景待处理、加载、恢复和战斗状态由应用约束输入及存档。
4. Cocos 的地图和战斗组件缓存最近的更新。`presentation/shared/` 根据只读数据计算双方共用的地形、标牌和战斗画面，宿主负责画图与播放。帧循环推进镜头、履带、水面和战斗动画，调查列表及地图高亮从同一份 `nearby` 读取。输入辅助中的贴墙择向位于 `application/Navigation.ts`，最终移动仍提交给模拟层。

## 扩展与验证

新增地图能力时，在 `MapEntities.ts` 定义组件及其源数据映射，让相关系统查询所需组合。新增动态能力时，在 `Components` 定义数据，让系统声明需要的组件，实体关联使用稳定 ID 或战斗期间的实体编号。业务状态和存档标记维护在模拟层，复用稳定的地图、对象和实体 ID。表现端需要新反馈时，通过命令结果或领域事件扩展读接口，用共享投影计算两端可复用的图形信息。

在 `client/` 运行以下检查。Creator 类型检查的参数为安装的 3.8.8 引擎目录，Windows 原生验收使用从该版本代码生成的程序。

```powershell
npm run typecheck:logic
npm run check:logic-boundaries
npm test
npm run verify:preview
npm run verify:preview:v1
npm run typecheck:creator -- "<Creator 3.8.8 的 engine 目录>"
npm run build:creator:windows
npm run verify:creator:native
```

`map-entities.test.cjs` 覆盖组件组合、结构变动屏障、负坐标、跨块去重和历史存档。`travel-system.test.cjs`、`battle-ecs.test.cjs` 使用多个候选实体，验证关联车辆、参战范围和临时组件清理。`game-application-events.test.cjs` 覆盖订阅首帧、通知顺序、场景提交、冻结和订阅销毁。第一章走查继续覆盖调查和拾取、显敌、地图切换、战斗及存读档。资源和规则入口见 [项目资源与规则](项目资源与规则.md)。

2026 年 12 月 4 日，玩法 ECS 版本通过 186 项自动测试、第一章网页走查、Creator 3.8.8 类型检查和场景绑定检查。使用相同地图和种子运行第一章路线，与提交 `d9ef70d` 对照，457 条领域事件、6 份稳定检查点快照和最终存档完全一致。

区块回归覆盖全部发布块的通行与图层、首次零区块请求、边界预读、迟到文件释放、跨界去重、存档恢复和损坏区块拒绝移动。浏览器走查覆盖延迟或失败读档，以及靠近远处区块才读取文件。

### Windows 原生驾车抽测

2026 年 12 月 4 日，用 Creator 3.8.8 Windows Debug 构建和隔离存档，以原生按键沿 `y=-6` 从 `x=50` 开到 `x=208`，依次跨过五个区块边界。预热后在 `x=191↔192` 连做十二轮折返。连续驾车路径临时延长了遇敌保护距离，实体状态另走正常调查和遇敌流程。

| 路段 | 帧间隔 P95 / 最大值 | 超过 50 ms | 区块 JSON 读取 | 等待区块的移动命令 |
| --- | ---: | ---: | ---: | ---: |
| 镇内静止 | 18.63 / 24.61 ms | 0 | 0 | 0 |
| 连续跨界 | 60.44 / 295.10 ms | 109 | 16 | 0 |
| 快速折返 | 49.84 / 53.73 ms | 6 | 0 | 0 |

读取计数取自原生 JSB 的 JSON 文件读取入口。109 个长帧有 107 个未与区块文件读取重叠。整次测试读取过 39 个不同文件，未观察到同一区块在已有读取或资源租约有效时重新读文件。

同一原生构建在 `x=99→150` 短路段做了三次对照。两次正常绘制的帧间隔 P95 分别为 58.24 和 45.39 ms，中间一轮临时跳过逐格瓦片精灵重绑，P95 降至 22.71 ms，超过 50 ms 的帧由正常绘制时的 40 和 18 次降为 0。该对照临时改变了画面，只用于定位。当前 Cocos 地图表现每跨一格会遍历五层共 3,135 个瓦片槽位。原始对照保存在本地 `client/.validation/creator/native-world-drive-profile.json`。

在世界边界停车时驻留 12 块，两次驶回铁锈镇后，活跃区块、驻留区块和 Cocos 区块缓存均为零。Windows 工作集和私有内存取各阶段末尾 2.5 秒的样本中位数，未主动触发垃圾回收。

| 原生进程阶段 | 工作集 | 私有内存 |
| --- | ---: | ---: |
| 出发前镇内 | 392.21 MiB | 369.36 MiB |
| 世界边界停车 | 411.17 MiB | 391.30 MiB |
| 首次回镇 16 秒 | 429.76 MiB | 409.58 MiB |
| 第二次回镇 12 秒 | 417.10 MiB | 395.20 MiB |

区块资源已卸载。进程内存在第二次回镇时比第一次降低，仍高于出发前的镇内基线。同一会话回到原区块后，NPC 互动次数、已搜刮物资箱和已击败显敌都保留。野生蜗牛从 34 HP 打到 10 HP 后撤退，进镇卸载再返回，同一野怪组以 10 HP 开战。原始记录保存在本地 `client/.validation/creator/native-world-drive-stress.json`。
