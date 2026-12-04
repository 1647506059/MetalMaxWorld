# 第一章在用美术资源

本目录汇总当前工作区的 Cocos 与网页试玩美术。原图集和动画数据沿用运行版本，同时提供可单独查看的瓦片、动画帧和部件。工程继续从原有资源路径加载。

| 用途 | 资源 |
| --- | --- |
| 大地图、城镇和设施 | [大地图瓦片](maps/world/tile-review.png)、[城镇瓦片](maps/town/tile-review.png)、[研究所与装配层瓦片](maps/interior/tile-review.png) |
| 主角与 NPC | [主角四向动作](characters/hero/hero-animations.json)、[主角设计参考](characters/hero-r01-design-v01.png)、`characters/npc/` 中商人、守卫、助理的地图待机帧 |
| 归途战车 | [动作与装配数据](vehicles/guitu/tank-animations.json)、`vehicles/guitu/map-frames/` 中的四向行驶帧、`vehicles/guitu/battle-parts/` 中的车体和炮管。战斗后坐沿用车体并由动画数据指定偏移 |
| 敌人 | [怪物图集与动作索引](monsters/monsters-animations.json)，各怪物目录分别收录待机帧与攻击帧 |
| 战斗 | `battle/backgrounds/` 中的场景背景、`battle/effects/` 中的主炮命中特效帧及[战斗美术数据](battle/battle-data.json) |
| 互动与地图提示 | `interactions/portraits/` 对话头像，`interactions/objects/` 调查物件和图片标牌 |
| ECS 原型 | `legacy-ecs/` 中的原型地图和角色占位图 |

状态栏、交互标牌、动态门和碰撞调试提示由代码绘制。战斗数据引用的音效在客户端 `client/assets/resources/gameplay/v1/`。

## 地图瓦片与通行网格

三张地图图集均按 32×32 工程像素拆分。单格保留原图集的透明边与像素位置。每个瓦片索引记录图集坐标、局部 ID、地图 GID、来源属性和各地图图层的使用次数。`tiles/` 按 `ground`、`roads`、`structures`、`decor`、`occlusion` 归组，跨图层复用的瓦片放在 `multiple-layers/`。水面动画专用帧放在 `water-animation/`，当前地图及水面动画均未引用的图块放在 `unused/`。

| 图集 | 当前地图 | 瓦片索引 | 地图直接引用 | 含水面动画 | 全部槽位 |
| --- | ---: | --- | ---: | ---: | ---: |
| 大地图 | 1 | [瓦片索引](maps/world/tiles.json) | 131 | 170 | 206 |
| 城镇与房间 | 23 | [瓦片索引](maps/town/tiles.json) | 180 | 180 | 873 |
| 研究所与装配层 | 2 | [瓦片索引](maps/interior/tiles.json) | 162 | 162 | 175 |

`tiles.json` 中 `walkMask1` / `driveMask1` 统计瓦片所处格子的基础步行／行车掩码。通行检查还会读取门、剧情状态和车辆占格。设施的步行／行车掩码可和地面、结构、装饰及遮挡层逐格对照。[研究所网格](maps/interior/laboratory-grid.csv) · [装配层网格](maps/interior/assembly-floor-grid.csv) · [研究所 Tiled 源图](maps/interior/tiled/Laboratory.tmj) · [装配层 Tiled 源图](maps/interior/tiled/AssemblyFloor.tmj)

本次截图中的墙沿位于研究所 `(11,7)`。核对时该瓦片使用 GID 18，对应局部 ID 17。墙沿格的 `Walk=0`、`Drive=0`，北侧 `(11,6)` 的 `Walk=1`、`Drive=0`。截图中主角的可见脚部延伸到墙沿画面。

## 来源与重新导出

[资源清单](manifest.json)记录复制文件的仓库路径与 SHA-256、拆帧的裁切矩形以及运行内容版本。[运行来源清单](sources/runtime-source-manifest.json) · [地图像素来源](sources/original-art-provenance.json) · [地图上游数据许可](sources/metalmax-source-LICENSE.txt) · [战斗素材的 MetalMaxRemake 许可](sources/battle/MetalMaxRemake-LICENSE.txt) · [战斗素材的 MetalMaxRe 许可](sources/battle/MetalMaxRe-LICENSE.txt)

在项目根目录运行 `python tools/export_current_game_art.py --output <新目录>` 可从当前客户端生成另一份，依赖 Pillow。目录中的地图统计以客户端 `region01.json` 为准。
