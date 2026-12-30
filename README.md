# MetalMaxWorld
重装机兵世界

[阶段交接 · 已暂停在第 87 项](docs/归途阶段交接-2026-12-30.md) · [《归途》开发与验收大纲](docs/归途开发与验收大纲.md) · [第一章游玩说明](docs/第一章游玩说明.md)

## 开发入口

- [项目资源与规则](docs/项目资源与规则.md)汇集地图、剧情源表、美术、运行资源和代理分工。
- [世界 ECS 与事件驱动实现](docs/世界ECS与事件驱动实现.md)说明组件组合、空间索引、命令与事件，以及浏览器和 Cocos 接入。

## 第一章 · 归途

**Creator 预览更新**　[工坊车辆辨识](docs/previews/chapter01-hunter/README.md#工坊车辆辨识)已加入[本机试玩](http://127.0.0.1:7457/?mmw=local)。归途保留绿色，巡路车为铜色，工坊备车为蓝色。多车停放时，靠近可登车的车辆会显示车名。[锈河战车店](docs/previews/chapter01-hunter/README.md#锈河战车店分柜与答疑)左柜补给维修，右柜找阿桐换炮，选「打听消息」能查看本镇车辆的弹仓和余重。战斗中可在「辅助 → 乘降」[和队友换驾](docs/previews/chapter01-hunter/README.md#战斗换驾)，先看双方主炮攻击，再决定是否各用一回合。同回合的[补甲与除酸](docs/previews/chapter01-hunter/README.md#换驾当回合的战斗补给)会留在选中的车上。锚湾和白垒的人物装备店新增[防潮手套与急救背带](docs/previews/chapter01-hunter/README.md#南线两件人物装备)。鸣瀑完成两趟救援后，可以向邹钩领[双程救援索](docs/previews/chapter01-hunter/README.md#鸣瀑双程救援索)，沿野外车道拖回故障车。塔集停掉假信标后找程笛装[短波校准盒](docs/previews/chapter01-hunter/README.md#塔集短波校准盒)，锁车前会提示车名和防御方法。以上改动尚未收入下方的 Windows 版。

**车队版 · Windows x64**　[发行目录](exports/MetalMaxWorld-Convoy-Windows-x64-20261229/) · [完整压缩包](exports/MetalMaxWorld-Convoy-Windows-x64-20261229.zip) · [文件校验和版本说明](docs/previews/chapter01-hunter/README.md#车队版-windows-x64) · [历史版本](exports/)

完整解压车队版 ZIP 后运行 `MetalMaxWorld.exe`，保留同目录的 DLL 和 Resources。以下十项更新已收入车队版，也可在 [Creator 本机预览](http://127.0.0.1:7457/?mmw=local)中试玩。

- **战车与战斗**　[父亲修理铺选车拖回](docs/previews/chapter01-hunter/README.md#父亲修理铺选车拖回)、[机械师野外维修](docs/previews/chapter01-hunter/README.md#机械师野外维修)、[自动作战与弹药选择](docs/previews/chapter01-hunter/README.md#自动作战与弹药选择)、[买前试装和换炮回执](docs/previews/chapter01-hunter/README.md#买前试装和换炮回执)、[等级与熟练度分栏](docs/previews/chapter01-hunter/README.md#等级与熟练度分栏)。
- **探索与返乡**　[实验室轻点走格](docs/previews/chapter01-hunter/README.md#实验室轻点走格)、[实验室返乡路线](docs/previews/chapter01-hunter/README.md#路签记录仪带路回家)、[开闸与补给](docs/previews/chapter01-hunter/README.md#开闸与补给)、[工厂工具柜与南路补给箱](docs/previews/chapter01-hunter/README.md#工厂工具柜与南路补给箱)、[脚下埋藏物和锁具](docs/previews/chapter01-hunter/README.md#脚下埋藏物和锁具)。

**战后成长**　胜利后按 M 查看[角色升级和三项职业熟练度](docs/previews/chapter01-hunter/README.md#战后成长)，左右切换队员。升级时结算会等你按 Z。

**战斗乘降**　选「辅助 → 乘降」可预览[下车后的步战攻防和登车后的火力](docs/previews/chapter01-hunter/README.md#战斗乘降与战后存档)。队友步行打完战斗后，按 Z → 3 就能在原车旁重新登车。

**交换驾驶**　按 Z → 3 选择开车的队友，预览[换人前后的主炮攻击](docs/previews/chapter01-hunter/README.md#车队原地登车与换车)。队员在原车位置登车，出发后再按车位跟随。已接入 Creator 预览。

**车队换炮**　在「道具 → 查看背包」里选身边的自有战车，装上库存武器。按 T 查看[实装图、驾驶后攻击和开火实测](docs/previews/chapter01-hunter/README.md#车队换炮与驾驶攻击)。此项可在 Creator 预览中体验。

**职业成长**　按 T 查看[角色等级和独立的驾驶、维修、战斗进度](docs/previews/chapter01-hunter/README.md#角色与职业独立成长)，按 J 查看上场战报。主角是驾驶员，温缆是机械师，乔临是格斗家。详见[成长规则](docs/归途系统与装备规划.md#人物成长和职业)。

**探索和车队**　拿到探测仪后，按 J 进入「战车名册 → 02 沙脊」可重看[手绘图和找车路线](docs/previews/chapter01-hunter/README.md#手绘图与探测仪)。[同一格有多处可查](docs/previews/chapter01-hunter/README.md#前方和脚下)时可选前方或脚下，窄屏下的选项更容易点中。[同伴倒地](docs/previews/chapter01-hunter/README.md#鸣沙救援)后可按提示找人，旅店可免费救治。[三人车队实测](docs/previews/chapter01-hunter/README.md#三人车队实测)覆盖原车登乘、队尾补给和中枢战退选。两种开局的[三人车队行程](docs/归途下一阶段实施细则.md#三人车队返乡验收)均已跑到返乡。

**上一版 · 返乡版更新 Windows x64**　[启动游戏](exports/MetalMaxWorld-Homecoming-Windows-x64-20261229/MetalMaxWorld.exe) · [完整压缩包](exports/MetalMaxWorld-Homecoming-Windows-x64-20261229.zip) · [文件校验和版本说明](docs/previews/chapter01-hunter/README.md#返乡版更新-windows-x64)

从锈河或实验室开局，追查工钱簿上失踪者的新签名。两条路线都能走到北线中枢、送人回家。含 65 张地图、12 座主镇、5 处双帐篷营地、29 笔悬赏和[212 项物品的来源](docs/归途装备道具逐项对照.md)。[两条新档行程](docs/归途下一阶段实施细则.md#两种新档到返乡)

[《荒野二十年》开场成片](art/intro_wasteland/years-of-dust.mp4) · [重录男声](art/intro_wasteland/years-of-dust-voice.mp3) · [开箱实机画面](docs/previews/chapter01-hunter/shot-chest-taken82.jpg) · [插图、字幕与配乐](art/intro_wasteland/README.md) · [Creator 本地试玩](http://127.0.0.1:7457/?mmw=local)。在标题页选「回看开场」即可观看，两个新档在命名后播放，读档直接回到原处。

新游戏选择「锈河出发」，在修理铺听父亲交代验车地点。沿锈河镇南门外的旧路去北岸回收厂找回收工，领车后可以接赏金、整备车辆或招募同伴，沿南路前往风阀试车场救援。选择「实验室序章」仍可从地下研究所苏醒并经历 H-07 首战。已有记录从「冒险档案」继续。

**砾关与北线货场已开放**　从炭林镇东北出口出发，去砾关西边的检修坡。断电走北门，或用扳手摇开重车道。两路都能去地下转运所救人，外站可以先去。新增履带闸刀 138000G、末班货列 180000G。[路线与装备](docs/第一章游玩说明.md#砾关与地下转运所creator-预览) · [两趟行程收支](docs/归途下一阶段实施细则.md#砾关与地下转运所验收) · [副炮选中两台调车机](docs/previews/chapter01-hunter/route-gravel-target.jpg)。

**北线中枢与返乡已开放**　从外站北门直闯，或步行进检修道先切断继电器。击败总调度机以后，可以让真人接班，也可以先停机救人。沿运输隧道回锈河，东侧的留观室里还有两个人。[返乡玩法](docs/第一章游玩说明.md#北线中枢与返乡creator-预览) · [两种结局与存读档](docs/归途下一阶段实施细则.md#北线中枢与返乡验收) · [Creator 实机截图](docs/previews/chapter01-hunter/README.md)。

**炭林和研究所已开放**　从鸣瀑或塔集到炭林南口，步行走西边废水渠，或找消防员接水开林道。喷炉车 92000G，玻璃蛹 110000G。镇上可换穿甲炮、耐热斗篷、155加农炮和 SIL1。找顾苓拿志愿签名页，查明第一批司机答应过什么。[进入炭林](docs/第一章游玩说明.md#炭林和研究所creator-预览) · [两路领赏与换装](docs/归途下一阶段实施细则.md#炭林与研究所验收) · [喷火预警](docs/previews/chapter01-hunter/route-coal-warning.jpg)。

**鸣瀑和塔集已开放**　桥腹镇往西去鸣瀑救人和找药，风井镇往东到塔集查假签名。两条路可经炭林南口换道。新悬赏为悬索镰 60000G、伪报机 78000G。[两镇玩法](docs/第一章游玩说明.md#鸣瀑和塔集creator-预览) · [实机画面](docs/previews/chapter01-hunter/README.md) · [领赏与换装收支](docs/归途下一阶段实施细则.md#鸣瀑与塔集验收)。

**北方两条路已可试玩**　盐渡西口通桥腹镇，东口通风井镇。先走哪边都可以。新悬赏为桥墩钉群 42000G、沙钟母虫 48000G。步行面对室内外木箱选「调查」可取物。见[北线玩法](docs/第一章游玩说明.md#盐渡到桥腹和风井creator-预览)和[两种走法的收支](docs/归途下一阶段实施细则.md#北方两路验收)。

**船闸与盐渡**　从白垒东口进旧船闸，排水后搜废船舱，过河到盐渡镇查工钱簿。新增两笔地方赏金 28000G 和 36000G。见[过河、领赏和换装](docs/第一章游玩说明.md#旧船闸与盐渡creator-预览)。

**开始游玩**　[返乡版 Windows x64 游戏包](exports/MetalMaxWorld-Homecoming-Windows-x64-20261229.zip) · [操作和路线](docs/第一章游玩说明.md) · [实机画面与验收](docs/previews/chapter01-hunter/README.md)

解压后运行 `MetalMaxWorld.exe`。方向键移动，Z 打开指令和确认，X 返回。命名时可用左右键挑选名字。E 直接交互，V 乘降，I 整备，M 地图，J 手记。手柄可用十字键、左摇杆和主按钮。第一辆车的位置与步行引导在手记中查看。多人战斗中，最后一人确认以前，可在指令主菜单按 X 或点「重选」回到上一名队员。

游戏开发与预览使用 Cocos Creator 3.8.8。打开 `client` 工程的 `assets/scene/main.scene`，点击 Creator 顶栏的预览按钮。可在编辑器内预览，也可用 Creator 生成的浏览器预览切换桌面或手机尺寸。在 Creator 的浏览器预览地址加上 `?town` 可直接进入锈河镇柜台。

旧包验收记录。2026 年 12 月 2 日已从交付 ZIP 解压出的 Windows 程序完成第一章走查。13 个原生检查点覆盖苏醒、H-07、首车改装、回家、铆牙领奖、镇内买卖和存读档。实机也验证了贴墙移动、按住方向键关闭菜单，以及从背包返回整备时恢复原选项。131 项自动测试全部通过。[验收记录](docs/previews/chapter01/windows-verification.json) · [实机战斗](docs/previews/chapter01/windows-h07-cannon-hit.png) · [地区地图](docs/previews/chapter01/windows-rust-river-survey.png) · [车店](docs/previews/chapter01/windows-vehicle-shop.png) · [人物整备](docs/previews/chapter01/windows-equipped-protagonist.png)

## 第一版可玩闭环（历史版本）

[第一版开发文档 ECS 与探索战斗](docs/第一版开发文档ECS与探索战斗.md)：已实现纯 TypeScript ECS 驱动的首区行走、逐格战车通行、乘降、回家补给、步数遇敌、回合战斗和奖励结算。逻辑与 Cocos / 浏览器表现分离，使用最新首区地图、主角 v02、高清归途战车和怪物 v02。

[战斗场景实现与验收](docs/战斗场景实现与验收.md)：四区域背景、按出手顺序的攻击／命中／退场演出、HP/SP反馈、音效、加速与跳过、胜败返回。59项测试及Creator 3.8.8原生走查通过，附[原生实机画面](docs/previews/battle-v1/battle-command.png)。

首区破防规则已调整：普通巨蚁、杀人虫和蜗牛无法以普通攻击损伤初车，未破防不扣SP或HP；生物炮、H-07与铆牙仍能伤车，主角下车后仍会受伤。命中但未破防时显示独立提示，不再强制磨掉1点装甲。当前93项自动化测试通过，规则详见[数值与消耗](docs/第一版开发文档ECS与探索战斗.md#数值与消耗)。

在 `client/` 执行 `npm run creator`，用 **Cocos Creator 3.8.8** 打开工程并运行 `assets/scene/main.scene`。方向键 / WASD 移动，E 交互，V 乘降；触控方向支持长按。右上角提供保存、读取、备份与加载重试，战斗中可选择目标、行动和确认结果。

`npm run build:creator:windows` 调用本机 Creator 导入资源、构建并编译 Windows 原生程序，`npm run run:creator:windows` 启动生成的客户端。引擎路径可用环境变量 `MMW_CREATOR_EXE` 指定。

日常改动可在已打开的 Creator 浏览器预览里[刷新本地试玩](docs/previews/chapter01-hunter/README.md#可刷新的本地试玩)。如需清理旧构建，在 `client/` 下运行 `npm run clean:validation`。它先按类别统计 `.validation` 内的旧 Windows 构建备份、隔离工程、测试运行目录、试打包副本和日志。确认范围后，执行终端给出的带清单摘要的命令。请避开构建和测试正在写文件的时间。内容有变化时先重新预览。要保留验收日志，可用 `npm run clean:validation -- --keep-logs`，再使用这一份预览打印出的命令。开场混音暂存目录需先核实音轨和成片都已发布、交付 ZIP 与验收记录一致，才能列入清理。

[清理工具](client/tools/clean-validation.cjs)只处理指定的生成物，跳过目录链接指向的内容，保留现用的 `build/windows`、素材、源表、项目依赖、原声来源和存档。不会触碰 Creator 正在使用的 `library/` 与 `temp/`。

## 美术资源

[FC 原版初始坦克](art/region01_design/animations/tank_fc_original/README.md)作为首车的像素造型参考，含地图四向、两帧履带与战斗侧视。[造型预览](art/region01_design/animations/tank_fc_original/tank-fc-original-review.png) · [资源包](exports/tank-fc-original.zip)

[FC 战斗特效与音效素材 v3](art/fc_combat/README.md)：已下载[网上完整攻击图集](art/fc_combat/downloads/metal-max-attack-animation.png)（1600 × 2432 PNG），预览页可查看全部原图分组。已修正图块库读取和错序问题，普通爆炸与大型爆炸两组主炮命中效果共 33 帧，保留 66 个引擎帧的时序和固定锚点，附 53 个编号音效、[交互预览与试听](art/fc_combat/preview.html)、Cocos 使用说明及客户端副本。旧版错误组合及归档包已删除；第三类主炮动画、完整炮口与弹道、65 个 WAV 原包及人物和怪物音效对应表仍待补齐。

[FC 重装机兵原版资源合集](art/fc_full_resources/README.md)：2026-12-29 已从 The Spriters Resource 收齐站内 12 张图集（怪物、NPC/地图角色、主角队战斗、战车、完整攻击动画及 7 张场景/其他图集），并从 The Sounds Resource 补齐 J-Sinn 的 65 个 WAV 原包；另有 53 个编号 MP3、96 入口 NSF 及已核对的两组主炮命中帧/原声。双击[离线预览与试听](art/fc_full_resources/index.html)查看。副炮、SE 的逐武器拆帧与音效编号对应仍未核实。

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

[全篇设计大纲](docs/归途全篇设计大纲.md) · [下一阶段实施细则](docs/归途下一阶段实施细则.md) · [系统与装备](docs/归途系统与装备规划.md) · [212 项对照](docs/归途装备道具逐项对照.md)

[原创版设计基线](docs/原创版设计基线.md)：已确认的人物、战车、赏金、2D 探索及独立战斗场景方向。

[世界观与主角设定](docs/世界观与主角设定.md)：初代事件二十年后，魂穿维修师之子、驾驶天赋及伙伴登场顺序。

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
- UI 导出扩展 `export-ui`。

运行代码中不包含多渠道、平台登录、广告、支付、埋点和倒水玩法。原工程缓存、场景、构建结果和平台配置未迁入。

## FunPlay Cocos MCP

工程内置 FunPlay Cocos MCP 0.7.7。Creator 3.8.8 打开 `client/` 后自动启动本机 MCP 服务，项目连接地址可在 **Funplay → MCP 服务** 查看。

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
- `migration-reference/ds-ui-original.zip` 保存 UI 原始代码用于对照，`plugins-source-manifest.json` 记录最初从倒水迁入的扩展来源和 SHA-256。

在工程目录运行：

```powershell
npm ci
npm run typecheck
npm run verify:ui-export
npm run verify:ui-core
```

已验证项目类型检查，以及 UI 导出、按钮绑定、节点类型、界面注册、Bundle 生成、重复导出保留手写代码和生成代码类型检查。导出验证使用隔离的资源数据库模拟；未在 Creator 编辑器中逐个操作插件或完成全平台构建。
