# 盐垒地图四向候选

[原稿](source.png) · [16 像素四向图](directions.png) · [12 倍预览](preview-12x.png)

内置 ImageGen，参考现有 06 车体及归途地图图集。四格从左到右依次为南、西、东、北，每格 16×16。每帧从生成图独立截取，同车四向采用同一个等比例最近邻采样倍率，横向居中，底部基线 y=14，alpha 小于 16 视为背景。该图只有静止方向，没有运动帧。

已检查文件尺寸、透明外边、四帧非空及朝向。侧面为偏侧视的简化稿，实际地图比例、遮挡及移动尚待 Cocos 验证。各车均独立生成。

## 提示词

> Create one original 2D RPG overworld sprite sheet of the pale sand-beige and muted gray-green low tracked tank in reference one. Match second image's top-down pixel style. One transparent image containing exactly four complete distinct views in one horizontal row, ordered SOUTH, WEST, EAST, NORTH. Consistent overhead three-quarter perspective. Low sand-beige rounded roof turret, long pale green armored hull and dark continuous tracks, small rusty rectangular hatch on side. Make front and rear distinguishable and western/eastern hull nose directions correct. No added attachments, no additional objects, no letters, no shadows, no background, no checkerboard. Native target 16x16 per view, strong clustered pixel shapes with clear palette, even spacing and clean gaps.
