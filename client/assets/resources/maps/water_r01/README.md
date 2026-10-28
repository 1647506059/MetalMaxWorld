# 首区水面动画资源

三帧水纹，按 A → B → C → B 循环。每帧 240ms，一轮 960ms。
此节奏是本项目的表现配置，并非实测 FC 原版帧时长。
水纹与四向岸边浪花均来自随包记录的参考工程数据；未重新绘制像素。

- 48 个独立组合：3 帧 × 16 岸线遮罩。
- 每个组合提供原生 16×16 与工程用 32×32 PNG，后者为整数近邻放大。
- 两张带 1px 外扩边距的图集；JSON 记录帧序列、遮罩、GID、来源和像素哈希。
- 水面、岸线使用同一时钟。桥梁、植被在水面之上正常绘制。
- overworld_fc.tsj / .tsx 已写入原生 Tiled animation 元数据。
- 旧 133 个图块、全部 90 个地图分块及通行数据保持不变。
- 浏览器地图走查已接入；Cocos 正式场景的实际播放尚未验证。

来源：https://github.com/MetalMaxRemake/metalmax/tree/21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359
原作美术：Crea-Tech / Data East《重装机兵》(FC, 1991)。数据整理：AFoolLove/MetalMaxRe。
