# 主角 01 · 首轮大地图帧动画

按已确认的 `hero-r01-design-v01.png` 制作：黑色短发、钴蓝工装、米白内衫、深蓝裤装、旧工靴与褐色工具包。工具包固定在人物解剖左髋。原生像素使用确定性逐像素配方编排，独立绘制方向与衣装层，没有裁切或缩小概念图冒充生产素材。

## 交付

| 内容 | 文件 |
| --- | --- |
| 离线交互预览 | [preview.html](preview.html)，可直接双击打开，无网络依赖 |
| 出厂版循环 GIF | [hero-r01-escape-walk.gif](hero-r01-escape-walk.gif) |
| 苏醒版循环 GIF | [hero-r01-lab-walk.gif](hero-r01-lab-walk.gif) |
| 整备版循环 GIF | [hero-r01-home-walk.gif](hero-r01-home-walk.gif) |
| 逐帧接触表 | [hero-r01-contact-sheet.png](hero-r01-contact-sheet.png) |
| 原生图集 | [hero-r01-atlas-native.png](hero-r01-atlas-native.png)，108×216 px |
| 工程图集 | [hero-r01-atlas.png](hero-r01-atlas.png)，216×432 px |
| 动画元数据 | [hero-r01.animations.json](hero-r01.animations.json) |
| 权威角色色板 | [palette.json](palette.json) |
| 核对结果 | [validation.json](validation.json) |
| 完整素材包 | [hero-r01-animation-v01.zip](hero-r01-animation-v01.zip) |

客户端副本位于 `client/assets/resources/characters/hero_r01/`。该目录含 32 px 工程图集、72 个独立工程帧、动画 JSON 和色板，未改动现有游戏场景或地图代码。

## 帧与循环

原生帧为 **16×16**，工程帧为精确最近邻 **2 倍的 32×32**。每套首区外观各有四向行走 4 帧、四向待机 2 帧，共 **72 个有名称的帧记录、24 段循环**。其中行走 48 帧、待机 24 帧。

方向顺序为 `down, left, right, up`。每个方向占图集一行，前 4 列为 walk 0–3，后 2 列为 idle 0–1。外观顺序为 `escape, lab, home`，依次占 4 行。图集共 6 列 × 12 行；原生图集每帧四周各留 1 px 透明边距，工程图集每侧对应 2 px，相邻帧间距为 4 px。

- `walk` 每帧 120 ms，一个循环 480 ms，约 8.33 FPS。
- `idle` 每帧 480 ms，一个循环 960 ms。
- 锚点统一为底部中央 `(0.5, 1.0)`；原生脚底基线 `y=16`，工程脚底基线 `y=32`。
- 头部像素位置在每段四帧行走内保持固定，脚部采用交替接触 / 经过姿态，手臂有对应摆动；没有平移整个人来代替步态。

读取示例：`animations["escape.down.walk"]` 提供帧名序列和各帧毫秒时长；以帧名索引 `frames`，读取工程图集的 `{x,y,w,h}`，从共同脚底锚点绘制即可。

## 三套首区外观

| 外观 Key | 对应剧情 | 工具包与腕带 |
| --- | --- | --- |
| `lab` | 实验室刚苏醒，尚未找回物品 | 无工具包，保留实验腕带 |
| `escape` | 找回物品、离厂回家 | 褐色工具包，保留实验腕带 |
| `home` | 回家后的整备外观 | 同一工具包，腕带移除，简化衣装修补 |

大地图 16 px 内只保留重要辨识色块；绷带、补丁与腕带不能达到头像级细节。出厂与整备的左侧视图因右腕变化处于远侧遮挡而共用相同像素，所以 72 个帧记录对应 66 张不同的像素图。这是有意复用；每段行走仍有 4 张不同的步态。

工具包方向没有通过整个人水平翻转解决：向下时包在画面右边，向上时包在画面左边，向左时左侧近镜头能看到包，向右时包在远侧被躯干遮住，只露后侧轮廓。`meta.leftHipBagProjection` 记录了投影规则。

## 色板与导入

`palette.json` 含 **15 个不透明角色色与透明色**，每色给出 RGBA、Hex 和用途。黑发与轮廓、蓝衣主色/阴影/亮部、肤色、米白内衫、裤装、土褐工具包、腕带与工靴使用固定色块；这不是对 NES PPU 色彩限制的合规声明。

贴图使用 **Nearest**，关闭 mipmap、裁边、旋转打包与自动缩放；不对逐帧文件做平滑插值。四向行走用相同帧矩形与脚底锚点，不随透明边界重新居中。PNG 带真实透明 alpha，仅允许 0/255。

## 复建与验证

在仓库根目录执行：

```powershell
python tools/characters/build_hero_r01_animation.py
node tools/characters/serve_hero_r01_animation.cjs
```

HTTP 预览为 `http://127.0.0.1:4197`，只绑定本机；`preview.html` 本身也可离线打开。预览可切换三套外观、行走/待机、单步、慢速、透明棋盘/草地/沙地背景。

检查覆盖尺寸、有限色板、二值 alpha、脚底基线、共同锚点、四帧步态差异、头部稳定、左髋包的位置、苏醒版无包、工程 2 倍缩放与 GIF 帧数/时长。元数据、GIF 和透明逐帧已完成；Cocos 动画组件接入、战斗动作、调查、受击与乘降动作不在本批交付中。
