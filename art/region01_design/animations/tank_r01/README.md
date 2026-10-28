# 首车「归途」动画 01

## 造型基准

唯一外观基准为用户确认的[首车设计板](../../tank-r01-approved-v01.png)。这组动画重新按像素网格绘制，并非从概念板裁切。保留低矮橄榄绿车体、短炮管、褐色履带轮、米白维修补板和偏置检修件；四方向分别绘制，没有对一张图左右翻转。初始套装有一门主炮，副炮座保持空置；`autocannon` 套装仅在同一副炮座添加 20mm 模块，车体与主炮不换图。

## 交付范围

- 32×32 原生透明地图帧；工程显示为最近邻 2 倍 64×64。
- 四个方向（上、下、左、右）各有 2 帧待机与 4 帧行驶。
- 两种配置（初始、20mm 副炮升级）共 16 个大地图循环、48 个命名帧。
- 行驶时履带链接和轮毂亮点有连续相位变化；车体位置、炮口、补板与挂架维持共同锚点。
- 另附战斗侧视朝左，原生 96×64／工程 192×128；初始与升级配置各含 2 帧待机和 4 帧主炮开火后坐循环。
- 炮口火光是单独透明特效层，含原生 16×12／工程 32×24 两帧，触发时间和偏移见 metadata。
- 暂不包含受击或死亡演出，也未绑定到 Cocos 场景代码。

## 文件

| 内容 | 文件 |
| --- | --- |
| 离线预览 | [preview.html](preview.html) |
| 全动画接触表 | [tank-r01-animation-contact-sheet.png](tank-r01-animation-contact-sheet.png) |
| 战斗侧视接触表 | [tank-r01-battle-contact-sheet.png](tank-r01-battle-contact-sheet.png) |
| 初始状态 GIF | [初始套装·下向行驶](initial-down-drive.gif)；其余方向／待机 GIF 均在本目录 |
| 20mm 升级 GIF | [升级套装·下向行驶](autocannon-down-drive.gif)；其余方向／待机 GIF 均在本目录 |
| 战斗主炮开火 GIF | [初始套装](battle-initial-fire.gif)、[20mm 升级套装](battle-autocannon-fire.gif) |
| Native / runtime 图集 | `tank-r01-{initial,autocannon}-atlas[-native].png`；战斗侧视与火光各有对应图集 |
| 透明逐帧 PNG | `frames/native/` 与 `frames/x2/` |
| 帧表与色板 | [tank-r01.animations.json](tank-r01.animations.json)、[palette.json](palette.json) |
| 构建脚本 | [build_tank_r01_animation.py](build_tank_r01_animation.py) |
| 检查记录 | [validation.json](validation.json) |

运行时副本在 `client/assets/resources/vehicles/tank_r01/`，包含 64×64 地图帧、192×128 战斗帧、分离火光特效、图集、逐帧 PNG、帧表和色板。该资源包尚未绑定 Cocos 场景或 SpriteFrame 配置。

## 坐标与播放

元数据 `animations` 中每个 clip 提供有序帧名、单帧时长与循环标记；`frameRects.runtime` 对应图集中的工程尺寸裁切矩形。地图共享锚点为 `[0.5, 0.85]`，用于 2×2 地图占地内的车体落点。待机帧间隔 440 ms，行驶帧间隔 120 ms。按 `initial.up.drive` 等 clip ID 读取帧表即可播放。战斗 clip 为 `battle.initial.idle`、`battle.initial.fire` 和对应的 `battle.autocannon.*`；战斗侧视锚点、火光触发帧及偏移也在同一帧表中。

## 重建

在项目根目录运行：

```powershell
python art/region01_design/animations/tank_r01/build_tank_r01_animation.py
```

脚本会重建原生帧、最近邻工程帧、地图与战斗图集、独立火光层、预览 GIF、帧表及客户端资源副本。`validation.json` 记录帧尺寸／色板、Nearest 2×、方向非镜像、履带动画差异、升级挂件差异和图集像素级提取检查。
