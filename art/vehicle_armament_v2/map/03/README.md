# 白栈地图四向候选

[原稿](source.png) · [16 像素四向图](directions.png) · [12 倍预览](preview-12x.png)

内置 ImageGen，参考现有 03 车体及归途地图图集。四格从左到右依次为南、西、东、北，每格 16×16。每帧从生成图独立截取，同车四向采用同一个等比例最近邻采样倍率，横向居中，底部基线 y=14，alpha 小于 16 视为背景。该图只有静止方向，没有运动帧。

已检查文件尺寸、透明外边、四帧非空及朝向。侧面为偏侧视的简化稿，实际地图比例、遮挡及移动尚待 Cocos 验证。各车均独立生成。

## 提示词

> Create an original RPG overworld sprite sheet matching the cream and olive-green enclosed four-wheeled box van with long side windows in reference one. Reference two shows top-down sprite style and map scale. ONE transparent image with EXACTLY FOUR separate evenly spaced views in a horizontal row. Left to right SOUTH, WEST, EAST, NORTH. Overhead 3/4 perspective consistent across all views, cabin front visibly different from rear box, rounded cream roof, dark rectangular windows and olive-green lower panels with four wheels. No turret or guns. Clear orientation for west and east and distinguish front and rear. Target four 16x16 sprites so use chunky clean pixel clusters with very simple readable shapes. No text, no numbers, no symbols, no checkerboard, no borders, no scenery, no extraneous objects, no shadow outside vehicle. Center each complete view in its own equal space with transparent gaps.
