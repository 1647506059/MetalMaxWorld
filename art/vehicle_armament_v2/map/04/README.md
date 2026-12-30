# 岬盾地图四向候选

[原稿](source.png) · [16 像素四向图](directions.png) · [12 倍预览](preview-12x.png)

内置 ImageGen，参考现有 04 车体及归途地图图集。四格从左到右依次为南、西、东、北，每格 16×16。每帧从生成图独立截取，同车四向采用同一个等比例最近邻采样倍率，横向居中，底部基线 y=14，alpha 小于 16 视为背景。该图只有静止方向，没有运动帧。

已检查文件尺寸、透明外边、四帧非空及朝向。侧面为偏侧视的简化稿，实际地图比例、遮挡及移动尚待 Cocos 验证。各车均独立生成。

## 提示词

> Create an original retro RPG top-down overworld sprite sheet of the low navy-blue six-wheel armored car in the first reference. The second reference sets pixel-art density. One transparent image with EXACTLY FOUR separated equally spaced vehicles in one horizontal row. Left to right SOUTH, WEST, EAST, NORTH. 3/4 overhead orthographic camera. Keep same compact dark navy angular armored hull, low rectangular roof, three wheel pairs and short sloped driver's nose. Clear front and rear distinctions and correctly opposing west/east orientation. Target four 16x16 native pixel frames, using chunky readable hard-edged pixel clusters and limited color, minimal detail. No protruding weapon or turret, no text or digits, no logos, no background, no checkerboard, no ground shadow, no extra parts. Leave clear alpha gap around each view.
