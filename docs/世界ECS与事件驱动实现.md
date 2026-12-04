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
| 通行掩码、地形、门、传送、刷怪区定义 | `content/definitions/MapDefinition.ts` 与 `region01.json` | 源资源导出后随游戏内容加载 |
| 角色、战车、队伍库存 | `simulation/ecs/World.ts` 中的动态 ECS | 由玩法系统更新，实体 ID 与组件进入稳定存档 |
| 参战单位、参战队伍关系、H-07 战前检查点 | `BattleSystem.ts` 中的瞬态组件 | 进入战斗时附加，回到探索时清理 |
| 地图对象的定义、范围和能力列 | `simulation/ecs/MapEntities.ts` | 从地图定义构造，读档时重建 |
| 剧情标记、已解决对象、地图切换、随机数状态 | `simulation/GameWorld.ts` 与 `simulation/contracts/Contracts.ts` | 由模拟提交，使用现有的存档结构 |
| 场景实例、遮罩、镜头、动画、声音、面板焦点 | 场景端口和 `presentation/` | 随宿主场景和界面使用，由更新和本地时钟驱动 |

## 组件组合与地图查询

- `World<C>` 按组件键存储数据。`query(...keys)` 从最小的候选组件列开始求交集，按实体 ID 排序。结构变动通过 `create`、`set`、`removeComponent` 或 `remove` 提交到队列，系统调用 `flush` 后，后续查询才能读到变化。动态实体导出为原有的 `{ nextEntity, entities }`。
- 地图对象具有 `definition`、`bounds`，以及可组合的 `interaction`、`storyTrigger`、`visibleEncounter`、`pickup`。例如，可调查且会触发可见战斗的对象同时具有 `interaction` 和 `visibleEncounter`。系统查询对应的能力组合，再按剧情状态、位置和权限决定行为。
- `MapEntities` 按地图 ID 管理对象集合，给每张地图建立对象 ID 索引和稀疏的 16×16 格空间索引。跨块矩形进入覆盖的每个区块，位置查询对候选去重，并依据真实对象边界复检。对象索引保留当前地图注册表中的内容顺序，使重叠剧情点、显敌等沿用既有优先级。
- 调查和商店对象按 ID 索引，移动后的剧情触发和可见遇敌走局部位置查询，拾取存档恢复走能力查询。`nearbyObjects()` 过滤隐藏、未解锁和已解决对象，按面向格与脚下格距离排序，向两端提供同一份只读列表。
- 游戏当前加载第一章的地图注册表，并一次性构建其中的对象索引。对象索引的 16×16 格与 Tiled 大世界源图的 32×32 格分块分别服务于查询与地图制作。跨区域磁盘流式加载和卸载尚未接入。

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
2. `app.subscribeUpdates(listener)` 同步提供首帧状态，后续发布 `command` 或 `scene` 更新。每份 `GameUpdate` 包含 `snapshot`、`events`、`scene` 和 `nearby`。新订阅首帧的事件列表为空。观察者在通知中发起的新命令仍同步返回结果，其通知排在当前批次之后。订阅返回解除回调，场景销毁和应用替换时调用。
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
