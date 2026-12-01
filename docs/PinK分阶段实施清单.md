# PinK 分阶段实施清单

本清单是 PinK 的开发执行入口，配合[程序方案 ECS 与 PinK](程序方案ECS与PinK.md)执行。先完成最小闭环，再加入全套规则与首区剧情；每个阶段应留下可运行结果和明确验证记录。

## 当前执行批次

2026 年 10 月 27 日，用户要求整理计划并让 PinK 开始实现。首批范围为阶段 0 至 2：版本核对、纯逻辑 ECS、大地图与独立城镇的往返闭环。先交付可运行的探索原型，再按阶段 3 至 6 加入战斗、成长、商店、赏金与首区剧情。

执行者由用户进一步指定为 **PinK 内的 Codex 扩展**，沿用其当前模型与权限。PinK 自带聊天的默认 Agent 不作为本任务执行者。完整首批任务见[PinK 首批实施任务](PinK首批实施任务.txt)。

| 阶段 | 本批优先级 | 当前状态 | 验收产物 |
| --- | --- | --- | --- |
| 0 版本与启动 | 首先核查 | 已核查版本；目标与 PinK 缓存不一致，真实编辑器运行未验证 | 版本证据、3.8.8 声明检查、main 启动入口已落地 |
| 1 ECS 逻辑 | 首批必须完成 | 已实现，15 项 Node 测试与依赖检查通过 | 纯 TS 内核、命令、快照、可恢复随机数、Node 测试 |
| 2 瓦片地图与城镇 | 首批必须完成 | 地图源、同源导出、独立场景和往返适配已实现；引擎预览待验 | Node 与浏览器包 DOM 测试通过五次往返；不等同于 Creator 验收 |
| 3 遇敌与横版战斗 | 首批验收后 | 待实现 | 暗雷、可见怪、独立 Battle 场景与一次性结算 |
| 4 人物战车规则 | 阶段 3 后 | 待实现 | 初车 20% SP、H-07、固定 20mm 奖励与装炮 |
| 5 商店与赏金 | 阶段 4 后 | 待实现 | 四类设施、修理铺、交易与赏金闭环 |
| 6 首区剧情与表现 | 阶段 5 后 | 待实现 | 实验室苏醒至回家报平安，帧动画与粒子接入 |

“待实现”表示尚未验收；任务送达和实际执行情况记录在文末，不以计划状态代替实现证据。

### 首批实现顺序

1. 确认工作目录 `E:\MmSpace\metal-max-world\client`，记录 PinK、项目声明、实际引擎及生成声明的版本；保留已有 UI、插件、项目 UUID 与用户文件。
2. 建立 `assets/scripts/game/simulation`、`application`、`presentation`、`infrastructure` 和 `content`。先让逻辑在 Node 中运行，再接入 Cocos；不要将 UI 管理器移入 simulation。
3. 实现最小实体组件存储、命令验证、固定顺序系统、只读快照、事件与种子随机数；建立主角、初车、库存及地图位置的稳定业务 ID。
4. 制作首区探索原型：工厂出口、旧路、镇民相遇点、回收支路、镇口及下一地区方向。采用可编辑瓦片源和同源逻辑导出；地图由开发侧拼接完成。
5. 接入 `main` 启动、常驻应用上下文、`World_R01` 与 `Town_RustRiver` 独立场景，支持移动、碰撞、入镇重建、出镇返回和重复往返。
6. 执行逻辑测试、类型检查、已有 UI 回归与编辑器预览，记录准确结果及实际启动方式。

如果引擎差异阻塞编辑器验证，先完成纯逻辑、地图源、导出和测试等独立工作，记录阻塞点；不修改 `temp` 缓存伪造兼容，不擅自将目标版本升级为 4.0。原型可以使用明确标记的占位瓦片和角色图形，不能把效果图当作完整序列帧资源。

### 首批验收清单

- [x] 相同种子与命令产生相同逻辑结果；快照恢复后继续执行一致（Node）。
- [x] 逻辑层依赖检查拒绝 `cc`、`cc/env` 和间接引擎依赖（含违规依赖反例测试）。
- [x] 站立和撞墙不改变实际移动距离；步行与车辆通行规则可分别配置（Node）。
- [x] 从工厂出口可沿道路抵达镇口；源地图同源生成视觉与碰撞，重新导出一致性检查通过，PNG 全图已检查；真实引擎画面未验证。
- [ ] 连续至少五次入镇出镇，场景实例重建，人物、车辆、库存和剧情状态保留：Node 假场景端口及实际浏览器包 DOM 测试通过，Creator 实例未验证。
- [x] 出镇返回门外安全点，不立即重入；重复请求、超时与过期回调检查通过（Node）。
- [ ] 加载失败不会提交半完成地图状态；Node 已通过准备失败、激活后失败及恢复再失败测试；常驻 UI 实际跨场景运行未验证。
- [x] 实际命令、预览状态、缺少素材及未验证项目已记录于文末。

### 设定优先级

最新用户确认的设定优先，其次依次参考[原创版设计基线](原创版设计基线.md)、[世界观与主角设定](世界观与主角设定.md)、[第一区域剧情与玩法流程](第一区域剧情与玩法流程.md)、程序方案和本执行清单。原版 FC 文档仅作玩法对照，`archive` 中旧世界观不再实施。美术按[首区像素规范](首区像素美术样式规范.md)及设计基线中的敌左我右横版战斗、分区背景方案接入。

## 一 开发约定

- 当前客户端根目录是 `client/`，不新建嵌套的第二个 client。
- ECS 的 Entity 与 Component 为纯 TS 运行时对象，不继承 Cocos Component。
- simulation 只能通过接口与外层通信；Node、Sprite、Animation、ParticleSystem 和 UI 代码放表现或引擎适配层。
- 一切修改 HP、SP、库存、装备、金钱、剧情与赏金的操作，都经过命令验证和规则系统。
- 配置里的地图、人物、车辆和物品用稳定业务 ID，资源 UUID 只出现在引擎资源映射与编辑器绑定中。
- 大地图采用瓦片地图，具体布局、铺图、地形过渡和逻辑标记由 Codex 制作，用户不需要手动逐格拼接。
- 迁入 UI 可以复用；倒水关卡导出格式不直接用于新地图。
- 用户已授权开始实现；是否完成以代码、资源与验证记录为准。

## 二 阶段 0 锁定 PinK 与引擎

**交付**：一份实际版本记录，一个可预览的空场景，以及场景切换、帧动画、粒子与 UI 的兼容性验证。

**任务文本**：

> 检查当前客户端 package.json、PinK 实际运行引擎、生成的类型声明与构建工具版本。项目声明为 Creator 3.8.8，但当前 temp 声明指向 Cocos 4.0 beta，请记录差异，不直接修改生成缓存掩盖问题。在确定的引擎中创建最小验证内容，验证场景切换、精灵序列帧、2D 粒子与现有 UI。逐项报告实际结果，未运行的检查不得写成通过。不要迁入多渠道或 SDK。

**完成条件**：编辑、类型检查、预览和构建目标版本一致；无法兼容的插件有明确处理记录。

## 三 阶段 1 纯逻辑 ECS

**交付**：最小 ECS、命令入口、快照与事件、可保存随机数、无 Cocos 依赖的测试。

**任务文本**：

> 按程序方案建立 game/simulation 和 game/application。实现实体与组件存储、查询、延迟增删、固定系统顺序、命令与事件序号。纯逻辑不得导入 cc、cc/env、现有 UI 或含 Cocos 的工具。加入人物、车辆、库存的最小数据，使用稳定 ID 区别运行期实体。相同初始数据、种子与命令应可在 Node 中复现相同结果。先实现最小可用能力，暂不加入网络、职业技能树或复杂通用编辑器。

**完成条件**：Node 测试能创建主角与初车、修改合法状态并导出可恢复快照；依赖检查能发现引擎代码误入逻辑层。

## 四 阶段 2 世界地图与城镇切换

用户现已要求野外世界可无缝扩展。首区资源改以 `client/assets/maps/world_r01_streamed/World_R01.world` 及其分块为权威源，详见 `art/world_r01_streamed/README.md`。后续接入在同一野外场景中加载分块，不为每块新建或切换场景；城镇继续独立加载。纯逻辑 `WorldGrid.ts` 和浏览器走查已完成，旧 GameApplication 与 Cocos 表现适配尚未替换。

**交付**：由 Codex 拼接的首区瓦片大地图、独立城镇场景、可编辑地图源文件、导出的逻辑数据和常驻应用上下文。

**任务文本**：

> 创建 World_R01 与 Town_RustRiver 两个独立场景，使用 ScenePort 和场景协调器管理进入与退出。逻辑位置、通行数据和 Portal 来自配置，Cocos 节点只渲染快照。进入城镇必须重新创建城镇场景实例，GameWorld 保留。保存大地图返回点，出城时出生在门外，不立即重入。处理重复请求、过期加载回调和加载失败恢复；不要把每个场景的 Canvas 都当成全局 UI 初始化入口。

> 大地图采用正交瓦片。由 Codex 规划并拼接工厂出口、通往镇子的旧路、镇民相遇点、回收场支路、城镇入口及后续地区方向。地表、道路、装饰、遮挡与逻辑区域分层，输出可编辑源文件、表现资源和逻辑 JSON，避免只交付一张不可编辑的大背景。检查步行与车辆通路、边缘接缝、暗雷区域及地图入口；具体规范见瓦片大地图制作约定。

**完成条件**：连续往返多次不丢位置、车辆、剧情标记；不重复初始化全局 UI 与监听。初车能从工厂出口连续驶到镇口，源地图重新导出后视觉与通行规则一致。

## 五 阶段 3 暗雷 明雷与独立战斗

**交付**：按移动量触发的随机遇敌，一名地图可见特殊怪，一个独立战斗场景。

**任务文本**：

> 实现移动成功距离累计的暗雷遇敌，站立、撞墙、菜单和剧情期间不累计。使用可保存的遇敌随机流。实现可见特殊怪的稳定 ID、出现条件与接触事件。一次移动只允许发起一个场景或战斗请求。战斗使用 BattleSession 工作副本，结束时按 battleId 一次性提交结果。Battle.scene 敌左我右，底部指令、日志与状态；背景由区域 backgroundKey 决定。胜利、逃跑与失败分别恢复地图状态。

**完成条件**：无帧率相关的遇敌次数变化；特殊怪击败后不因场景重载复活；逃跑不会被立即重复拉入同一战斗。

## 六 阶段 4 原版规则与首车升级

**交付**：人物、战车、伤害与资源规则，20mm 机关炮的固定奖励和安装。

**任务文本**：

> 建立原版规则对照与暂定数值的明确边界。初车只有主炮、必要行驶组件与初始上限 20% 的 SP，副炮和特殊装备位为空。H-07 以仅主炮配置可合理击败，胜利固定获得一门 20mm 机关炮。通过 EquipItemCommand 校验槽位、归属和载重，安装不恢复 SP，重进和跳过动画不重复发奖。人物与车辆保持独立数据，驾驶者和车辆只产生一个行动主体。表现播放、加速和跳过不得改变逻辑结果。

**完成条件**：无场景运行的测试能验证首战结算与装炮；实际预览正确显示装备前后差异和资源变化。

## 七 阶段 5 城镇交易与赏金

**交付**：装备店、战车店、商品工具店、赏金猎人公会和父亲修理铺。

**任务文本**：

> 复用现有 UI 框架制作四类设施与修理铺交互。商店只发送命令，价格、金钱、容量与效果由逻辑系统验证。公会分别保存目标击败和领奖状态，偶然先击败目标仍可领奖，重复领取失败且不改变余额。装甲、弹药、维修和人物恢复分别处理，服务不阻挡回家报平安。保存交易与赏金结果，重复场景加载不回滚经济状态。

**完成条件**：能完成整备、挑战本地赏金、领奖、再整备的完整循环，重复操作不能复制钱和物品。

## 八 阶段 6 首区剧情与正式表现

**交付**：苏醒至报平安的完整流程，区域背景、帧动画与粒子接入。

**任务文本**：

> 按首区剧情文档配置苏醒、实验事故、逃生、跌入隐藏库、取得初车、H-07 战斗、工厂出口、镇民告知失联数日以及回家报平安。首区只有主角，第二地区机械师、第三地区格斗家不提前入队。通过有限事件动作与独立标记保存各节点。背景按实验室、厂房、回收场和荒野切换，人物车辆主体用序列帧，战斗特效用帧与粒子。当前效果图不是完整可用素材，缺少的资源必须明确记录。

**完成条件**：正常游玩、读取检查点、退出重进、跳过已看演出都不会重复发车、发炮或破坏剧情；最后能回家并继续探索。

## 九 每阶段提交记录

每个阶段记录：新增模块、配置与场景；实际使用的引擎；纯逻辑测试结果；PinK 预览结果；尚缺资源；已知限制。不要将“文件已创建”“tsc 无错误”和“完整玩法可运行”混为同一种完成状态。

## 十 任务派发与执行记录

- 2026 年 10 月 27 日：首批实施计划与验收清单已整理；客户端现有代码为已迁入的 UI 和工具，游戏 ECS 与地图闭环尚未实现。
- 首次通过 PinK CLI 发出的请求进入了默认 Deepseek Agent 会话，未进入 Codex；未发现其创建游戏代码。用户随后指定使用 PinK 的 Codex，首批任务已增加执行者限制，默认助手收到时应停止。
- 已确认 PinK 内 Codex 扩展存在，显示 GPT-6.1 Sol 高、本地模式。尚未向该扩展提交首批实施请求，不能视为已启动编码。启动时让 Codex 读取 `E:\MmSpace\metal-max-world\docs\PinK首批实施任务.txt` 并执行；完成情况按本清单逐项更新。

### 2026-10-27 首批代码与验证执行记录（阶段 0、1、2）

本次已实际写入代码、地图源、占位图集及场景。没有提交或推送 Git，没有新建 `client/client`，没有恢复多渠道、广告或支付 SDK。既有 UI 验证脚本未改动；九个插件和项目 UUID 均保留。以下将实现、静态检查、自动测试与编辑器运行分别记录。

**版本核查与阶段 0 阻塞**

| 核查对象 | 实际证据与结论 |
| --- | --- |
| 工程目标 | `client/package.json` 仍为 Creator **3.8.8**；项目 UUID `d0555cef-1042-4336-956a-1b3b3f459abd`，PinK UUID `aadf444a-d8d7-4114-9e29-695a5d2cdfbd` 未变 |
| PinK | 进程路径 `D:\Users\Administrator\AppData\Local\Programs\PinK\PinK.exe`，其 `resources/app/package.json` 实测版本 **1.127.0** |
| PinK 生成声明与缓存引擎 | `temp/declarations/cc.d.ts` 和 `temp/tsconfig.cocos.json` 指向 `C:\Users\Administrator\AppData\Roaming\cocos-default\cocos-4.0.0-beta.0\packages\engine`；该目录 `package.json` 实测 **4.0.0-beta.0**。这是当前声明/缓存依据，不能据此声称本工程已在某个在线引擎运行 |
| 已安装目标引擎 | `D:\Softwares\CocosDashboard\resources\editors\Creator\3.8.8\resources\resources\3d\engine/package.json` 实测 **3.8.8**；已使用其真正的 `cc.d.ts` 单独检查全部 39 个项目 TS 文件，`cc/env` 由该引擎的 ConstantManager 在内存生成，未替换工程缓存 |
| 编辑器桥 | `get_active_instances(includeMcpDiagnostics:true)` 返回 `instances: []`；代理当前指向其他工程 `E:\MmSpace\pdz\client\client`，未向该工程执行写入或误绑定 |
| Windows 编辑器界面 | PinK 窗口可枚举，但首次截图及重新选择窗口后的重试均报 `window capture timed out: timed out waiting on channel`；没有继续用旧坐标操作 |
| 浏览器控制 | `iab` 不可用，浏览器连接器清单为空；没有得到真实浏览器渲染截图 |
| Creator 启动探测 | 以清除子进程 `ELECTRON_RUN_AS_NODE` 的方式运行已安装 3.8.8 的 `--help`；仅出现初始化及共享 Cookie 文件占用日志，未打开本工程、未得到有效预览/构建结果；仅结束了本次探测进程 |
| 工具版本 | Node **22.19.0**、npm **10.9.3**、本项目 TypeScript **5.4.5** |

没有手动修改 `temp`，没有将工程目标升级为 4.0。最后复查生成声明仍指向原 beta 路径。**阶段 0 的真实场景切换、帧动画、2D 粒子、UI 显示及构建均未验证**；版本一致性问题及编辑器访问问题尚未解除。

**新增代码与资源（均相对 `client/`，附属 `.meta` 一并保留）**

| 范围 | 文件 |
| --- | --- |
| 纯 ECS 与规则 | `assets/scripts/game/simulation/ecs/World.ts`、`simulation/random/Random.ts`、`simulation/contracts/Contracts.ts`、`simulation/GameWorld.ts` |
| 应用与场景端口 | `assets/scripts/game/application/GameApplication.ts`、`application/SceneCoordinator.ts`、`application/ports/ScenePort.ts` |
| 内容定义与同源注册表 | `assets/scripts/game/content/definitions/MapDefinition.ts`、`content/registries/maps.generated.ts` |
| Cocos 适配与表现 | `assets/scripts/game/infrastructure/cocos/AppContext.ts`、`CocosScenePort.ts`；`presentation/cocos/GameBootstrap.ts`、`MapPresenter.ts` |
| 独立预览适配 | `assets/scripts/game/infrastructure/browser/BrowserScenePort.ts`、`presentation/browser/BrowserPreview.ts`；浏览器入口显式启动，避免 Cocos 导入资产脚本时执行 DOM 代码 |
| 可编辑地图源 | `assets/maps/r01/World_R01.tmj`、`Town_RustRiver.tmj`、`prototype.tsj`、`prototype.png`、`README.md` |
| 同源输出 | `assets/content/maps/r01_world.json`、`r01_town.json`、`source-manifest.json`；`assets/maps/r01/*.preview.svg`、`World_R01.gate.svg`、`World_R01.townsperson.svg` |
| 引擎运行资源 | `assets/resources/scenes/World_R01.scene`、`Town_RustRiver.scene`；`assets/resources/maps/prototype.png`、`units-placeholder.png` |
| 测试和配置 | `tests/logic.test.cjs`、`tests/cocos-port.test.cjs`、`tsconfig.logic.json`、`tsconfig.preview.json` |
| 制作与验证工具 | `tools/create-prototype-map-sources.cjs`、`export-maps.cjs`、`make-placeholder-units.cjs`、`create-prototype-scenes.cjs`、`check-logic-boundaries.cjs`、`typecheck-creator.cjs`、`verify-scenes.cjs`、`verify-preview.cjs`、`render-map-previews.py` |
| 预览服务 | `tools/preview.cjs`、`tools/preview/index.html`、`tools/preview/entry.ts` |
| 地图 PNG 评审输出 | 仓库 `docs/previews/r01/World_R01.png`、`Town_RustRiver.png`、`World_R01.gate.png`、`World_R01.townsperson.png`；由同源瓦片渲染，**不是引擎截图** |

修改 `assets/scene/main.scene` 仅增加启动组件，原场景 UUID 保留；`package.json` 增加运行和验证脚本；`.gitignore` 忽略逻辑编译和预览编译目录。原有 `load.ts`、UI 管理器、插件与 UI 验证脚本未重写。本批历史记录使用 `assets/maps/r01` 回归原型；未接入的 `r01_authored` 后续已删除。当前首版使用 `assets/maps/world_r01_streamed` 与独立 `r01_fc` 城镇，详见第一版开发文档。

**实现行为**

- ECS 提供实体/组件、查询、延迟结构修改和顺序执行的命令、移动、剧情、入口及距离处理。运行期 Entity 与 `actor.protagonist`、`vehicle.first`、`inventory.party` 等业务 ID 分开；快照脱离内部引用并递归冻结，三个随机流可保存恢复。
- 状态变更通过命令验证和规则处理，外部 API 拒绝伪造场景提交命令。表现订阅快照及有序事件；simulation/application/content 的依赖闭包拒绝引擎、UI、层外依赖和动态代码加载。
- 初车与人物分开保存；SP 为 **20/100**，只有主炮、底盘、发动机和 C 装置，副炮及特殊槽为空；没有提前发放机关炮或加入伙伴。乘降、停车与重新上车均由规则检查。
- 世界地图 40×24、城镇 24×20，32 像素正交瓦片，主路两格宽。工厂、旧路、镇民点、回收支路、桥、镇口和下一地区方向已拼接；四类设施及父亲修理铺为可达地标。图层、通行属性、入口、遇敌区和业务对象来自 TMJ/TSJ 同一来源。
- `main` 常驻 Canvas/应用并初始化一次既有 UILoad；区域场景不含 UILoad。Cocos ScenePort 每次实例化新的 Scene，按场景租约释放资源；地图视图销毁时取消订阅。人物与车辆使用四向两帧占位图集，驾驶移动附带少量占位 2D 粒子；真实播放效果未验证。
- 场景协调器锁定单个转换，准备成功、激活及绑定完成后才提交地图；返回门外 `(30,11)` 朝南。重复请求共用同一加载；超时结果弃用并释放，过期回调不可激活；准备失败恢复安全点，激活后失败重载源场景，恢复再失败时阻止输入并允许显式重试。
- 只在稳定探索状态保存；恢复检查版本、地图、业务 ID、位置、人物/车辆数值、库存、随机流和返回点。已预留地图差量、已结算战斗 ID 和待领取奖励字段，**尚未实现战斗结算或发奖系统**。
- 遇敌只预留真实成功移动距离输入；站立、撞墙、剧情点、入口、加载和禁用区域不累计。当前遇敌区 `enabled:false`，特殊怪为可见占位地标。没有把尚未实现的暗雷、H-07、20mm 安装、商店交易或报平安写成完成。

**实际运行的检查**

| 命令/检查 | 结果及边界 |
| --- | --- |
| `node tools/create-prototype-map-sources.cjs` | 已生成固定地图源与占位瓦片；已有源时拒绝覆盖 |
| `npm run export:maps` / `npm run verify:maps` | 通过；同源输出一致、哈希、稳定 ID、出生点、门户、设施步行可达、双格宽车辆路段及正常驾驶路线镇民点检查 |
| `node tools/make-placeholder-units.cjs` / `node tools/create-prototype-scenes.cjs` | 已生成占位帧与场景资源；不代表编辑器执行通过 |
| `npm run test:logic` | **15/15 通过**；确定性、快照继续执行、RNG、结构延迟、移动与通行、遇敌距离输入、五次往返、重复/过期请求、准备/激活/恢复失败、事件序列、非法快照及依赖反例 |
| `npm run test:adapters` | **3/3 通过**；以模拟引擎验证 Cocos 端口使用 Bundle 场景表加载、缓存资产仍创建新场景、部分资源失败释放引用、绑定失败及已取消准备不可激活；不是实际引擎测试 |
| `npm run check:logic-boundaries` | 通过，检查 9 个纯逻辑/应用/内容 TS 文件及其递归依赖；含 `cc`、`cc/env`、间接 UI、动态加载和全局引擎访问反例 |
| `npm run typecheck:logic` | 通过；独立 tsconfig，`types:[]`，完全不引用 Cocos 声明 |
| `npm run typecheck` | 通过；**使用工程当前生成的 4.0 beta 声明，不等同于目标引擎验收** |
| `npm run typecheck:creator -- 'D:\Softwares\CocosDashboard\resources\editors\Creator\3.8.8\resources\resources\3d\engine'` | 通过，39 个项目 TS 文件，使用安装的 3.8.8 声明和该版本内存生成的 cc/env，不修改 temp；仍不是运行验证 |
| `npm run verify:scenes` | 通过；场景对象引用、脚本 UUID、仅 main 启动、项目/原场景 UUID 和九个插件存在性；不证明实际加载成功 |
| `npm run verify:preview` | 通过；启动实际 HTTP 服务并执行所提供的浏览器包，DOM/canvas 测试记录 122574 次瓦片/单位绘制调用，五次往返、11 个不同场景 DOM 实例、键盘、失败重试、存读档与损坏存档保留当前状态；**这是 VM 测试环境，不是真实浏览器渲染** |
| `npm run verify:ui-core` | 通过；事件一次性监听、宿主清理、失效监听与定时器清理 |
| `npm run verify:ui-export` | 通过；原插件导出、节点类型、按钮绑定、注册、Bundle、重复导出和生成代码类型检查 |
| `python tools/render-map-previews.py` | 通过；本机 Pillow 10.0.0，输出全图与入口/镇民局部 PNG；已打开两张全图检查道路、桥、地标和镇内设施布局 |
| PinK / Creator 实时预览、帧动画/粒子/UI 真实显示、构建及设备测试 | **未验证**，原因见版本及编辑器阻塞表 |

**启动与地图修改方式**

```powershell
Set-Location E:\MmSpace\metal-max-world\client
npm run preview:ecs
```

独立预览地址为 `http://127.0.0.1:4173`，本次已实际启动监听。方向键/WASD 移动，E 交互，V 乘降；有一次往返、连续五次往返、模拟加载失败、重试和稳定快照保存/读取按钮。该服务是同一套 ECS 的浏览器适配器，**不是 Cocos 预览**，当前自动工具未能完成真实浏览器画面验证。

地图已经完成拼接；需要继续制作时可用 Tiled 打开 `assets/maps/r01/*.tmj`，修改后执行 `npm run export:maps`、`npm run verify:maps`，不手工维护生成 JSON。地图制作说明见 `client/assets/maps/r01/README.md`。正常 Cocos 入口仍是 `assets/scene/main.scene`，需先让 PinK 确认并使用目标 3.8.8 工作流，再运行该入口；不要用当前 beta 类型检查结果代替这一步。

**剩余问题**

1. 阶段 0 未完成真实编辑器验收：需解除在线工程桥/窗口抓取阻塞，并确认 PinK 实际编辑、预览和构建均使用 3.8.8；不得将本记录的类型检查或 DOM 测试改写为游戏已在 Creator 可运行。
2. Cocos 场景、资源路径、持久 Canvas、粒子效果、占位帧播放、UI 实际连续切换和其他插件的运行兼容性尚未验证；只有现有 UI 核心与导出插件的自动测试有结果。
3. 正式人物/车辆动画、环境瓦片、粒子贴图和区域战斗背景仍缺少。当前资源为程序绘制占位；后续继续遵守人物/车辆用帧动画、特效用帧与粒子。
4. 阶段 3–6 仍待实现：成功移动距离暗雷、明雷行为、独立 Battle（敌左我右、底部指令/日志/状态及区域背景）、H-07 固定一次性 20mm 奖励、合法装配不回血、交易赏金和完整返家剧情。`archive` 旧设定未实施。
