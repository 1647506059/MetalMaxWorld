# MetalMaxWorld
重装机兵世界

## 第一版可玩闭环

[第一版开发文档 ECS 与探索战斗](docs/第一版开发文档ECS与探索战斗.md)：已实现纯 TypeScript ECS 驱动的首区行走、2×2 战车碰撞、乘降、回家补给、步数遇敌、回合战斗和奖励结算。逻辑与 Cocos / 浏览器表现分离，使用最新首区地图、主角 v02、重绘战车 v02 和怪物 v02。

在 `client/` 执行 `npm run preview:v1`，打开 [第一版预览](http://127.0.0.1:4210/)。可用“沿路回家补给 → 出镇探索遇怪 → 战斗指令 → 返回地图”体验完整闭环。Cocos 入口仍为 `assets/scene/main.scene`，已接入同一套应用和最新资源适配器；Creator 3.8.8 类型检查通过，编辑器实际运行尚待验收。

## 美术初稿

[FC 战斗特效与音效素材 v3](art/fc_combat/README.md)：已下载[网上完整攻击图集](art/fc_combat/downloads/metal-max-attack-animation.png)（1600 × 2432 PNG），预览页可查看全部原图分组。已修正图块库读取和错序问题，普通爆炸与大型爆炸两组主炮命中效果共 33 帧，保留 66 个引擎帧的时序和固定锚点，附 53 个编号音效、[交互预览与试听](art/fc_combat/preview.html)、Cocos 使用说明及客户端副本。旧版错误组合已撤下归档；第三类主炮动画、完整炮口与弹道、65 个 WAV 原包及人物和怪物音效对应表仍待补齐。

[最新地图瓦片与归途战车重绘版](exports/latest-game-resources/资源说明.md)：当前地图唯一活动图集 `overworld_fc` 的 181 格瓦片，以及按确认设计图、贴近最新主角重绘的战车 v02。[本次完整 ZIP](exports/latest-game-resources.zip) · [仅最新版地图瓦片](exports/latest-map-tiles.zip) · [战车交互预览](art/region01_design/animations/tank_r01_v02/preview.html)。此前 10 月 27 日包含备选版本的汇总包保留为历史导出。

[首区无缝世界地图](art/world_r01_streamed/README.md)：最新十倍面积扩展版本，320 × 288 格、90 个固定坐标分块，复用 FC 村庄森林资源，含动态加载走查、相邻地区接口和 Tiled 世界源。

[FC 村庄房屋与森林扩展](art/fc_village_forest/README.md)：新增 17 个物件模板与 211 格工程图块，包含村庄地标、多种民居、树木、森林边缘及拼接示例。

[FC 初代风格瓦片资源](art/region01_fc/README.md)：最新原创资源，16 px 原生像素与 32 px 工程版，411 格图集及独立 PNG，附首区应用预览和验证。

[第一区域瓦片地图初版](art/region01/README.md)：已拼接的锈河地区与独立城镇，含 Tiled 源、Cocos TMX 资源、391 块原创占位瓦片、纯逻辑数据及通路验证。

[首区美术与横版战斗布局](art/v0.1/README.md)：现有实验室布局效果图、现代坦克外形参照、区域背景与帧动画及粒子方案，注明已生成和待制作内容。

## 玩法与剧情文档

[程序方案 ECS 与 PinK](docs/程序方案ECS与PinK.md)：大地图、独立城镇、暗雷与可见特殊怪、战斗及存档，纯逻辑 ECS 与渲染分离。

[PinK 分阶段实施清单](docs/PinK分阶段实施清单.md)：开发执行入口，包含首批 ECS 与瓦片地图城镇闭环的实施顺序、验收清单，以及后续遇敌战斗、首车升级、城镇与首区剧情任务。

[瓦片大地图制作约定](docs/瓦片大地图制作约定.md)：由 Codex 完成地形与道路拼接、入口、通行、遇敌区域及可编辑地图交付。

[原创版设计基线](docs/原创版设计基线.md)：已确认的人物、战车、赏金、2D 探索及独立战斗场景方向。

[世界观与主角设定](docs/世界观与主角设定.md)：初代事件六十年后，魂穿维修师之子、驾驶天赋及伙伴登场顺序。

[首区主角美术设计 01](art/characters/hero_r01/README.md)：参考 FC 原版蓝衣小人，结合维修师家庭、实验室苏醒与回家流程的角色设定稿。

[首区主角帧动画](art/characters/hero_r01/animation/README.md)：16×16 原生四向行走与待机动画，含实验室苏醒、出厂逃生、回家整备三种外观及离线预览。

[首区初车与怪物设计](docs/首区初车与怪物设计.md)：用户确认“归途”轻型战车与六种首区敌人造型，附原设计板、玩法定位和 FC 拉多周边怪物参照。

[首区车辆与怪物帧动画](art/region01_design/animations/README.md)：归档第一版首车与六种怪物动画、透明图集、帧元数据、预览和客户端资源副本。

[怪物设计与动画制作规则](docs/怪物设计与动画制作规则.md)：固定参考风格、六只怪物识别点、待机与攻击要求、透明边和版本交付规则。

[像素动画交互预览规则](docs/像素动画交互预览规则.md)：固定类似人物预览的播放、单步、调速、背景切换、元数据和动作评审要求。

[第一区域剧情与玩法流程](docs/第一区域剧情与玩法流程.md)：实验室苏醒、事故逃生、隐藏战车、首战、工厂探索与回家报平安的完整设计。

[FC 重装机兵玩法剧情与人物关系](docs/FC重装机兵玩法剧情与人物关系.md)：按常见旅行路线整理 18 个阶段，区分剧情、玩家行动、人物关系、可选分支与开发建议，并附流程图、人物关系图和事件状态表。

客户端工程位于 `client/`，项目声明 Creator **3.8.8**，项目 UUID 保持新建工程的值。当前 PinK 生成的类型声明指向 Cocos 4.0 beta，实施前需按程序方案统一实际引擎版本。

## 已迁入内容

来源：`E:\MmSpace\ds\git\client`（倒水，Creator 3.8.6）。

- UI：`BaseView`、抽屉动画基类、`ViewMgr`、`LayerMgr`、UI 资源加载。
- 工具：单例、回调句柄、事件管理、计时器、链表、组件工具、列表与虚拟列表、按钮绑定、日志。
- 全部 9 个插件：`export-ui`、`export-text`、`export-level`、`buildversion`、`gench`、`astc`、`plugin-import-2x`、`ssr-shaderfx-editor`、`骨骼查看器(creator3.x)`。

运行代码中不包含多渠道、平台登录、广告、支付、埋点和倒水玩法。原工程缓存、场景、构建结果和平台配置未迁入。

## 接入 UI

1. 打开 `client/`，按程序方案核对 PinK 与实际引擎版本后，等资源导入完成。
2. 将 `assets/scripts/load.ts` 的 **UILoad** 组件挂到主场景的 Canvas 上；它会初始化 UI 层级并驱动计时器。
3. UI 预制体可放在 Asset Bundle 的根目录，例如 `assets/mainui/VMainView.prefab`，将 `mainui` 目录设为 Bundle。
4. 选中预制体，按 **F4** 或右键 **export-ui**。界面脚本生成到 `assets/scripts/module/mainui/`，节点类型生成到 `ui.d.ts/`，自动更新 `UIDefine.ts`、`load.ts` 和 Bundle 常量。
5. 节点使用唯一的合法 TypeScript 标识符命名；`btn` 前缀自动生成按钮绑定，`_` 前缀跳过。`V` 前缀注册为整屏界面，`D` 前缀注册为带蒙层弹窗。
6. 使用 `ViewMgr.inst.show(UI.V_MAIN_VIEW)` 显示界面；使用 `this.close()` 关闭，`ViewMgr.inst.close(key, false)` 隐藏并缓存。

资源路径取界面类的 `prefabUrl`，相对于其 Bundle 根目录。预制体位于 Bundle 内的子目录时，应手动调整该静态属性。新游戏的音效可接入 `GameUtils.playClickSound`。

## 迁移调整与验证

- 保留原脚本 `.meta`；新文件生成独立 UUID。保留当前工程配置、项目 UUID 和主场景。
- UI 核心移除广告 SDK、旧道具和顶部资源栏依赖，弹窗蒙层改为 Graphics 绘制，无需倒水贴图。
- 修复 UI 导出模板路径、创建文件的异步顺序、类型导出及重复生成判断。
- `buildversion` 删除渠道 AppId 注入。资源加密功能仍沿用原插件设计，需要匹配的运行时解密代码；本工程没有迁入解密模块，请保持该选项关闭。
- `export-level` 保留倒水原有导出格式，尚未适配 RPG 地图或事件格式。
- `migration-reference/ds-ui-original.zip` 保存 UI 原始代码用于对照；`plugins-source-manifest.json` 记录所有插件来源文件的 SHA-256。插件副本仅修改 UI 导出链及上述 AppId 逻辑。

在工程目录运行：

```powershell
npm ci
npm run typecheck
npm run verify:ui-export
npm run verify:ui-core
```

已验证项目类型检查，以及 UI 导出、按钮绑定、节点类型、界面注册、Bundle 生成、重复导出保留手写代码和生成代码类型检查。导出验证使用隔离的资源数据库模拟；未在 Creator 编辑器中逐个操作插件或完成全平台构建。
