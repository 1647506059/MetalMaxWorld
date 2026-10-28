# 第一区域瓦片地图初版

本版交付锈河地区户外大地图和独立的锈河镇地图，用于确认地理布局、回家路线和程序接入。地图已经拼接完成，采用原创程序绘制的像素占位瓦片；这不锁定最终美术风格。地下实验室、隐藏车库和厂房内部地图不包含在本次交付中。

## 地图预览

![锈河地区地图评审](World_R01.review.png)

![锈河镇地图评审](Town_RustRiver.review.png)

| 地图 | 规格 | 已安排内容 |
| --- | --- | --- |
| World_R01 | 64 × 48 格，32 px 瓦片，2048 × 1536 px | 北岸回收厂、镇民相遇、旧桥、安全回家路、回收场赏金区、徒步调查支路、锈河镇入口、下一地区方向 |
| Town_RustRiver | 40 × 30 格，32 px 瓦片，1280 × 960 px | 南门、父亲修理铺、人物装备店、战车店、商品工具店、赏金猎人公会、停车区和居民建筑 |

青绿色路线与编号只出现在评审图中；干净地图 PNG 与瓦片层不包含这些标注。特殊怪通过独立事件对象预留，没有烘焙在背景上；角色、车辆、NPC 和怪物序列帧需在运行时另外放置。

## 文件与编辑

地图资源在仓库的 `client/assets/maps/r01_authored/`，与 PinK 现有 `client/assets/maps/r01/` 原型隔离，未替换当前运行地图。

| 文件 | 用途 |
| --- | --- |
| World_R01.tmj 和 Town_RustRiver.tmj | **权威地图源**；用 Tiled 打开和编辑 |
| wasteland_r01.tsj | 权威瓦片集定义；391 块原创瓦片，含 walk、drive、collision 属性 |
| wasteland_r01.png | 共用图集；每块 32 × 32，16 列，margin 1，spacing 2，四边各外扩 1 px |
| 两份 .tmx 和 wasteland_r01.tsx | 同源生成的 Cocos 兼容资源，不在这些副本中维护编辑 |
| r01_world.logic.json 和 r01_town.logic.json | 与当前 MapDefinition 对齐的纯逻辑数据；不含 Cocos 对象 |
| 两份 .view.json | 表现层瓦片 ID、图层、图集列数、边距与间隔 |
| 两份 .events.json | 安全区、事件扩展属性、特殊怪显示条件、赏金 ID 和车体占格约定 |
| source-manifest.json | 地图源、瓦片源与图集的 SHA-256，用于检查导出是否过期 |

地图包含 Ground、Roads、Decor、Structures、Occlusion 图层。Occlusion 预留给后续前景遮挡素材；当前建筑主体在 Structures。Spawns、Portals、Objects、EncounterZones、SafeZones 为隐藏对象层，可以在 Tiled 中显示和编辑。ReviewLabels 只用于评审图标注。

在仓库根目录执行，依赖 Python 3 与 Pillow：

```powershell
python tools/maps/build_region01.py --export
python tools/maps/verify_region01.py
```

第一次新建源文件才使用 `--init`。已有源文件时该选项会拒绝覆盖，防止丢失 Tiled 编辑。平时修改 TMJ 或 TSJ 后执行 `--export`，会同步导出 TMX、TSX、逻辑、预览和检查记录；不要直接修改生成副本。

## 玩法与坐标

逻辑原点在左上，x 向右，y 向下，数组按 `y * width + x` 排列。车辆通道以 2 × 2 格车体额外验证，现有 ECS 单格逻辑可先消费基础 drive 数组。接入实际大车占格时，要对车体覆盖的全部格子做通行判断。

| 位置 | 大地图格坐标 | 对应内容 |
| --- | --- | --- |
| 初次出厂出生点 | 14, 17 | from_factory，朝南 |
| 镇民必经触发区 | x 12–16，y 19–21 | story.r01.townsperson；R01_FATHER_NEWS |
| 镇口传送点 | 49, 35 | portal.r01.rust_river，目标 r01_town / south_gate |
| 出镇安全落点 | 46, 35 | from_town，朝西，不落在传送点上 |
| 可见赏金对象区域 | x 52–54，y 14–16 | 铆牙，保留 visible.r01.scrap_guard 身份，显示条件 R01_HOME |

大地图里 town_marker 是缩略城镇地标；镇内采用放大后的独立地图，不与大地图共用场景实例。城镇 south_gate 与 gate_safe 位于 20, 25，出城传送点在 20, 27；四类设施和父亲修理铺的交互点均在门前可通行格上。

安全区优先排除暗雷；回家必经路不穿过遇敌矩形。遇敌区当前 `enabled: false`，待战斗系统实现后，由玩法根据 `R01_HOME` 等条件启用。将来增加遇敌时必须消费 events 中的安全区，不能只对整个地图统一掷骰。

地图只声明触发位置，不代替剧情和交易系统：父亲处的 `storyEventId: R01_HOME`、赏金显示条件、店铺交互及一次性结算都需要由应用层和 ECS 执行。下一地区只有方向提示，不引用不存在的目标地图，也不提前加入机械师或格斗家。

## Cocos 与 PinK 接入

在 Cocos 中使用同目录的 TMX、TSX、PNG，通过 TiledMap 的 Tmx File 引用地图资源；资源组织与图集边距依据 [Cocos Creator 3.8 TiledMap 文档](https://docs.cocos.com/creator/3.8/manual/en/asset/tiledmap.html)。TMJ 和 TMX 采用有限正交地图及普通瓦片图层，不使用新版 Tiled 专有的类或世界编辑特性。格式说明见 [Tiled TMX 文档](https://doc.mapeditor.org/en/stable/reference/tmx-map-format/)。

当前工程已存在另一套小尺寸原型及其导出器。接入本版时，保留 `r01_world`、`r01_town`、sceneKey 和已有事件身份，整体替换对应配置，不能把两个版本混在同一个 MapRegistry。地图尺寸变更后，旧原型坐标存档需按 contentVersion 处理，测试时使用新存档。

如果继续用自定义 Sprite 渲染，不能沿用旧原型图集的固定 8 列、无间距切图公式。本版图集为 16 列：`left = 1 + column * 34`，`top = 1 + row * 34`，裁切 32 × 32。PNG 导入应关闭自动图集打包与裁边，使用 nearest 过滤、无 mipmap，保留 padding。

## 实际验证

- 图层长度、瓦片 GID、业务 ID、对象边界、出生点、双向入口引用检查通过。
- 人物和车辆均可由工厂到镇口；2 × 2 格车体通过连续主路与桥梁检查。
- 暂时阻断镇民触发区后，步行和车辆均不能从出厂点绕到镇口。
- 首次回家路完全被安全区覆盖，不经过暗雷矩形；赏金区不阻挡回家。
- 镇内五个设施可由南门步行到达，出镇安全点不与传送点重合。
- 图集全部 391 块瓦片的四边 1 px 外扩检查通过。
- 本机 Tiled 原生栅格器分别读取两张 TMJ 和两张 TMX；源格式与导出格式的原生渲染逐像素一致，与 Pillow 预览最多存在 1/255 的半透明阴影舍入差异。

逻辑与通路记录见 [validation.json](validation.json)，Tiled 读取与渲染记录见 [tiled-check/results.json](tiled-check/results.json)。预览 PNG 与 collision PNG 用于静态评审；红色为阻挡，黄色为只允许步行。

**尚未验证本版地图在 PinK 场景内的实际移动和场景切换，也未把它替换进正在开发的原型。** 当前 PinK 实际引擎与项目声明 3.8.8 的差异仍按程序方案单独处理。
