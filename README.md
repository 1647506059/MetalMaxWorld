# MetalMaxWorld
重装机兵世界

## 开发入口

- [项目资源与规则](docs/项目资源与规则.md)汇集地图、剧情源表、美术、运行资源和代理分工。
- [世界 ECS 与事件驱动实现](docs/世界ECS与事件驱动实现.md)说明组件组合、空间索引、命令与事件，以及浏览器和 Cocos 接入。

## 第一章 · 归途

新游戏从北岸地下研究所开始。主角从回收准备室逃生，取回初车，与 H-07 交战，再穿过旧装配层驶入锈河地区。回到锈河镇与父亲团聚后，可以继续整备车辆、探索外围城镇和营地、挑战铆牙并到猎人公会领赏。

Windows x64 玩家可解压运行包并打开 `MetalMaxWorld.exe`。开发入口仍是 `client/assets/scene/main.scene`。方向键或 WASD 移动，E 对话或调查，V 乘降，I 整备，M 地区地图，J 旅行手记。战斗支持点击指令、数字键选项、回车确认和空格跳过演出。[Windows 游戏包](exports/MetalMaxWorld-Chapter1-Windows-x64.zip) · [第一章游玩说明](docs/第一章游玩说明.md)

本机网页试玩可在 `client` 目录运行 `npm run preview:v1` 启动。首页和 `/game` 都随浏览器视口适配，可使用浏览器的设备工具栏切换手机尺寸。也可从独立的设备分辨率预览页选择预设或自定义尺寸。游戏支持键盘、鼠标和触屏方向盘。[打开第一章网页试玩](http://127.0.0.1:4210/) · [设备分辨率预览](http://127.0.0.1:4210/preview) · [三镇城门实拍](docs/previews/chapter01/web-town-gates.png)

2026 年 12 月 2 日已从交付 ZIP 解压出的 Windows 程序完成第一章走查。13 个原生检查点覆盖苏醒、H-07、首车改装、回家、铆牙领奖、镇内买卖和存读档。实机也验证了贴墙移动、按住方向键关闭菜单，以及从背包返回整备时恢复原选项。131 项自动测试全部通过。[验收记录](docs/previews/chapter01/windows-verification.json) · [实机战斗](docs/previews/chapter01/windows-h07-cannon-hit.png) · [地区地图](docs/previews/chapter01/windows-rust-river-survey.png) · [车店](docs/previews/chapter01/windows-vehicle-shop.png) · [人物整备](docs/previews/chapter01/windows-equipped-protagonist.png)

## 第一版可玩闭环（历史版本）

[第一版开发文档 ECS 与探索战斗](docs/第一版开发文档ECS与探索战斗.md)：已实现纯 TypeScript ECS 驱动的首区行走、逐格战车通行、乘降、回家补给、步数遇敌、回合战斗和奖励结算。逻辑与 Cocos / 浏览器表现分离，使用最新首区地图、主角 v02、高清归途战车和怪物 v02。

[战斗场景实现与验收](docs/战斗场景实现与验收.md)：四区域背景、按出手顺序的攻击／命中／退场演出、HP/SP反馈、音效、加速与跳过、胜败返回。59项测试及Creator 3.8.8原生走查通过，附[原生实机画面](docs/previews/battle-v1/battle-command.png)。

首区破防规则已调整：普通巨蚁、杀人虫和蜗牛无法以普通攻击损伤初车，未破防不扣SP或HP；生物炮、H-07与铆牙仍能伤车，主角下车后仍会受伤。命中但未破防时显示独立提示，不再强制磨掉1点装甲。当前93项自动化测试通过，规则详见[数值与消耗](docs/第一版开发文档ECS与探索战斗.md#数值与消耗)。

在 `client/` 执行 `npm run creator`，用 **Cocos Creator 3.8.8** 打开工程并运行 `assets/scene/main.scene`。方向键 / WASD 移动，E 交互，V 乘降；触控方向支持长按。右上角提供保存、读取、备份与加载重试，战斗中可选择目标、行动和确认结果。

`npm run build:creator:windows` 调用本机 Creator 导入资源、构建并编译 Windows 原生程序，`npm run run:creator:windows` 启动生成的客户端；引擎路径可用环境变量 `MMW_CREATOR_EXE` 指定。独立 Canvas/DOM 预览只作为逻辑回归工具，正式交付以 Cocos 工程和原生构建为准。

## 美术资源

[FC 原版初始坦克](art/region01_design/animations/tank_fc_original/README.md)作为首车的像素造型参考，含地图四向、两帧履带与战斗侧视。[造型预览](art/region01_design/animations/tank_fc_original/tank-fc-original-review.png) · [资源包](exports/tank-fc-original.zip)

[FC 战斗特效与音效素材 v3](art/fc_combat/README.md)：已下载[网上完整攻击图集](art/fc_combat/downloads/metal-max-attack-animation.png)（1600 × 2432 PNG），预览页可查看全部原图分组。已修正图块库读取和错序问题，普通爆炸与大型爆炸两组主炮命中效果共 33 帧，保留 66 个引擎帧的时序和固定锚点，附 53 个编号音效、[交互预览与试听](art/fc_combat/preview.html)、Cocos 使用说明及客户端副本。旧版错误组合及归档包已删除；第三类主炮动画、完整炮口与弹道、65 个 WAV 原包及人物和怪物音效对应表仍待补齐。

游戏中的“归途”使用 2026-12-02 确认的高清车体与四向行驶图。战斗按当前配置装配炮管，开局使用 45炮。[定稿与生成规则](art/region01_design/animations/tank_guitu_hd_v03/README.md) · [战车换装预览](art/region01_design/animations/tank_guitu_hd_v03/preview.html) · [大世界行驶对照](art/region01_design/animations/tank_guitu_hd_v03/map-preview.html)

大地图使用 `overworld_fc` 的 181 格瓦片。[地图瓦片资源包](exports/latest-map-tiles.zip)

[首区无缝世界地图](art/world_r01_streamed/README.md)：最新十倍面积扩展版本，320 × 288 格、90 个固定坐标分块，复用 FC 村庄森林资源，含动态加载走查、相邻地区接口和 Tiled 世界源。

[FC 村庄房屋与森林扩展](art/fc_village_forest/README.md)：新增 17 个物件模板与 211 格工程图块，包含村庄地标、多种民居、树木、森林边缘及拼接示例。

第一章城镇与工厂使用仓库保存的 FC 初代图块拼装。三镇的房门通往独立的住宅、店铺、旅店和车库场景。北岸地下研究所和回收厂装配层使用配套的墙角、门洞、楼梯与坡道。 [城镇房屋实拍与验收](docs/previews/chapter01-houses/README.md) · [工厂拼接验收](docs/previews/chapter01-wall-stair-review/README.md) · [城镇源图与导出说明](art/region01_fc/README.md)

## 玩法与剧情文档

第一章的[探索地图提示与互动信息栏](client/config/chapter01/README.md#探索地图提示与互动信息栏)

[横版战斗界面设计](docs/横版战斗界面设计.md)：实验室战斗布局初稿、敌左我右阵型、底部指令／日志／队伍状态三栏，以及交互、美术交付与验收要求，附历史参考原图。

[程序方案 ECS 与 PinK](docs/程序方案ECS与PinK.md)：大地图、独立城镇、暗雷与可见特殊怪、战斗及存档，纯逻辑 ECS 与渲染分离。

[PinK 分阶段实施清单](docs/PinK分阶段实施清单.md)：开发执行入口，包含首批 ECS 与瓦片地图城镇闭环的实施顺序、验收清单，以及后续遇敌战斗、首车升级、城镇与首区剧情任务。

[瓦片大地图制作约定](docs/瓦片大地图制作约定.md)：由 Codex 完成地形与道路拼接、入口、通行、遇敌区域及可编辑地图交付。

[原创版设计基线](docs/原创版设计基线.md)：已确认的人物、战车、赏金、2D 探索及独立战斗场景方向。

[世界观与主角设定](docs/世界观与主角设定.md)：初代事件六十年后，魂穿维修师之子、驾驶天赋及伙伴登场顺序。

[首区主角美术设计 01](art/characters/hero_r01/README.md)：参考 FC 原版蓝衣小人，结合维修师家庭、实验室苏醒与回家流程的角色设定稿。

[首区主角帧动画 v02](art/characters/hero_r01/animation_v02/preview.html)：32×32 原生、64×64 工程四向行走与待机动画，24 帧、8 段动作。

[首区初车与怪物设计](docs/首区初车与怪物设计.md)包含“归途”高清车体定稿、六种首区敌人设计、玩法定位和 FC 拉多周边怪物参照。

[首区车辆与怪物帧动画](art/region01_design/animations/README.md)汇集 FC 首车运行素材、“归途”高清车体和六种首区怪物 v02 的帧、预览与资源入口。

[怪物设计与动画制作规则](docs/怪物设计与动画制作规则.md)：固定参考风格、六只怪物识别点、待机与攻击要求、透明边和版本交付规则。

[像素动画交互预览规则](docs/像素动画交互预览规则.md)：固定类似人物预览的播放、单步、调速、背景切换、元数据和动作评审要求。

[第一区域剧情与玩法流程](docs/第一区域剧情与玩法流程.md)：实验室苏醒、事故逃生、隐藏战车、首战、工厂探索与回家报平安的完整设计。

[FC 重装机兵玩法剧情与人物关系](docs/FC重装机兵玩法剧情与人物关系.md)：按常见旅行路线整理 18 个阶段，区分剧情、玩家行动、人物关系、可选分支与开发建议，并附流程图、人物关系图和事件状态表。

客户端工程位于 `client/`，使用 Creator **3.8.8**，项目 UUID 保持新建工程的值。已完成真实3.8.8资源构建、Windows原生编译及JSB闭环验证。本机PinK默认的4.0 beta后台曾与Creator共写编译缓存；本次已停止本工程的该后台并重建3.8.8缓存。同一工程的编译缓存由Creator 3.8.8独占维护，PinK可继续作为源码编辑器。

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
