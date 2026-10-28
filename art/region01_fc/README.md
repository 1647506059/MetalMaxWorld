# FC 初代风格瓦片资源

本版按用户要求参考初代《重装机兵》的 FC 像素表现：16 × 16 原生像素、有限色板、明亮蓝色水面、绿色草地、赭黄荒地、黑色轮廓与红蓝屋顶。素材为本项目原创设计，提供可拼接工程图块及首区应用预览。

## 可用资源

| 内容 | 位置与规格 |
| --- | --- |
| 16 px 原生单块 | `tiles16/`，411 张透明或不透明 PNG |
| 32 px 工程单块 | `tiles32/`，411 张 PNG，精确整数倍像素显示 |
| Cocos 与 Tiled 图集 | 仓库 `client/assets/maps/r01_fc/wasteland_r01.png`，544 × 884 px，411 格，16 列 |
| 瓦片定义 | 同目录 `wasteland_r01.tsj` 与 `.tsx`，32 px，margin 1，spacing 2，四边各外扩 1 px |
| 首区地图 | 同目录 `World_R01.tmj/.tmx`、`Town_RustRiver.tmj/.tmx`，含逻辑、表现与事件 JSON |
| 美术索引 | [地形目录](terrain-catalog.png)、[建筑道具目录](objects-catalog.png) |
| 应用预览 | [大地图](World_R01.review.png)、[城镇](Town_RustRiver.review.png) |

411 格包含建筑分块、连续拼接部件与地形变体，不等同于 411 种独立建筑或道具。图块覆盖荒地、草地、土路、混凝土、水面、岸线、草地过渡、山岩、桥梁、围栏、油桶、箱子、路牌、废车、废料堆、烟囱、商店、修理铺、工厂和城镇地标。

![FC 工程地形目录](terrain-catalog.png)

![FC 工程建筑与道具](objects-catalog.png)

## 风格稿与工程版

内置 `image_gen` 制作的两张美术方向稿保存在 `ai-direction/`，原始像素与透明通道保持不变：

- [地形方向稿](ai-direction/fc-terrain-sheet-v02.png)
- [建筑道具方向稿](ai-direction/fc-props-sheet-v02.png)

生成图适合看整体画风，但没有严格遵守等宽格和原生像素约束，因此工程图集由独立的原生像素配方制作。`tiles16/`、`tiles32/` 和实际地图使用的是工程版，不能用 AI 方向稿直接替换图集。生成提示词、两轮调整和所选输出见 [generation-prompts.json](generation-prompts.json)；本次使用内置工具，未使用 API 备用流程。

## 接入与编辑

使用 `client/assets/maps/r01_fc/` 中的完整 TMX、TSX 和 PNG 依赖。Cocos 贴图采用 nearest 过滤，关闭 mipmap、自动裁边与自动图集打包。自定义 Sprite 切图公式为 `x = 1 + column * 34`、`y = 1 + row * 34`，每格取 32 × 32。

地图的权威源为 TMJ 和 TSJ，使用 Tiled 编辑后，在仓库根目录执行：

```powershell
python tools/maps/build_fc_tiles.py --export
python tools/maps/verify_fc_tiles.py
python tools/maps/verify_region01.py --asset-dir client/assets/maps/r01_fc --preview-dir art/region01_fc
```

像素配方位于 `tools/maps/build_fc_tiles.py`。`--init` 仅用于新建，会拒绝覆盖已有 FC 资源目录；地图编辑后只使用 `--export`。单独修改工程图集或独立 PNG 后，应同时维护对应原生资源与配方，重新检查图集一致性。

首区地图沿用上一版的地图身份、尺寸、通行数组、入口、出生点与剧情事件；仅增加视觉草地过渡并切换本版图集，contentVersion 为 `r01.fc.1`。现有运行原型和上一版地图资源保留，**尚未替换 PinK 正在运行的地图，也未完成 PinK 场景内验证**。

## 验证记录

- 411 张原生 PNG 均为 16 × 16；工程 PNG 均为 32 × 32，每个原生像素对应一致的 2 × 2 像素块。
- 工程资源仅使用 16 色及透明色，alpha 只有 0 和 255。
- 图集中的每个像素与对应独立 PNG 一致；外扩边检查通过。
- 荒地、草地、水面和废料地表的同类变体使用一致的边缘底色。
- 首区通行、设施可达、2 × 2 格车辆通路、镇民必经区和入口安全落点检查通过。
- 本机 Tiled 原生读取 TMJ、TMX 并渲染，结果与工程预览逐像素一致。

详细结果见 [像素与导出检查](export-validation.json)、[地图检查](validation.json)与 [Tiled 读取检查](tiled-check/results.json)。
