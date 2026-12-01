# FC 风格锈河镇瓦片资源

本目录保留第一版锈河镇使用的 411 格原创工程瓦片和独立城镇源图。像素表现参考初代《重装机兵》：16 × 16 原生像素、有限色板、明亮蓝色水面、绿色草地、赭黄荒地、黑色轮廓与红蓝屋顶。当前大地图使用 `world_r01_streamed/overworld_fc`，有限尺寸的旧首区大地图及方向草稿已清理。

## 可用资源

| 内容 | 位置与规格 |
| --- | --- |
| 16 px 原生单块 | `tiles16/`，411 张透明或不透明 PNG |
| 32 px 工程单块 | `tiles32/`，411 张 PNG，精确整数倍像素显示 |
| Cocos 与 Tiled 图集 | 仓库 `client/assets/maps/r01_fc/wasteland_r01.png`，544 × 884 px，411 格，16 列 |
| 瓦片定义 | 同目录 `wasteland_r01.tsj` 与 `.tsx`，32 px，margin 1，spacing 2，四边各外扩 1 px |
| 独立城镇 | 同目录 `Town_RustRiver.tmj/.tmx` 与 `r01_town.logic/view/events.json` |
| 美术索引 | [地形目录](terrain-catalog.png)、[建筑道具目录](objects-catalog.png) |
| 应用预览 | [城镇](Town_RustRiver.review.png)、[碰撞检查](Town_RustRiver.collision.png) |

411 格包含建筑分块、连续拼接部件与地形变体，不等同于 411 种独立建筑或道具。图块覆盖荒地、草地、土路、混凝土、水面、岸线、草地过渡、山岩、桥梁、围栏、油桶、箱子、路牌、废车、废料堆、烟囱、商店、修理铺、工厂和城镇地标。

![FC 工程地形目录](terrain-catalog.png)

![FC 工程建筑与道具](objects-catalog.png)

## 当前用途

`tiles16/`、`tiles32/` 和 `wasteland_r01.png` 是同一套工程资源的原生、工程与图集表示。保留全部 411 格以维持现有瓦片编号、可编辑城镇和像素校验，不重新绘制或重排图块。第一版由 `client/assets/resources/gameplay/v1/` 加载导出的镇地图和图集。

## 接入与编辑

使用 `client/assets/maps/r01_fc/` 中的完整 TMX、TSX 和 PNG 依赖。Cocos 贴图采用 nearest 过滤，关闭 mipmap、自动裁边与自动图集打包。自定义 Sprite 切图公式为 `x = 1 + column * 34`、`y = 1 + row * 34`，每格取 32 × 32。

地图的权威源为 TMJ 和 TSJ，使用 Tiled 编辑后，在仓库根目录执行：

```powershell
python tools/maps/build_fc_tiles.py --export
python tools/maps/verify_fc_tiles.py
python tools/maps/verify_region01.py
```

像素配方位于 `tools/maps/build_fc_tiles.py`，供共享制作工具复用。旧 `--init` 和 `build_region01.py` 的有限大地图命令行入口已停用；地图编辑后使用 `--export`，仅从现有 Town TMJ、TSJ 和图集重新导出镇逻辑、表现、事件、兼容 TMX/TSX、镇预览与源哈希。`verify_region01.py` 默认只验证当前锈河镇。

镇地图保持 `r01_town` 身份和 `r01.fc.1` 内容版本，设施、出生点和出镇入口直接以当前 TMJ 为准；出口与最新分块大地图的 `from_town` 返回点相接。Cocos 编辑器中的实际运行仍需单独验收。

## 验证记录

- 411 张原生 PNG 均为 16 × 16；工程 PNG 均为 32 × 32，每个原生像素对应一致的 2 × 2 像素块。
- 工程资源仅使用 16 色及透明色，alpha 只有 0 和 255。
- 图集中的每个像素与对应独立 PNG 一致；外扩边检查通过。
- 荒地、草地、水面和废料地表的同类变体使用一致的边缘底色。
- 当前 Town TMJ/TSJ 重算结果与导出的逻辑、表现及事件一致；五个设施可达，2 × 2 格车辆可经过出生点与出口，与最新大地图往返入口匹配。
- 本机 Tiled 原生读取 TMJ、TMX 并渲染，结果与工程预览逐像素一致。

详细结果见 [像素与导出检查](export-validation.json)、[地图检查](validation.json)与 [Tiled 读取检查](tiled-check/results.json)。
