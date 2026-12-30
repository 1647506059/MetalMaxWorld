# 暮铜地图四向候选

[原稿](source.png) · [16 像素四向图](directions.png) · [12 倍预览](preview-12x.png)

内置 ImageGen，参考现有 07 车体及归途地图图集。四格从左到右依次为南、西、东、北，每格 16×16。每帧从生成图独立截取，同车四向采用同一个等比例最近邻采样倍率，横向居中，底部基线 y=14，alpha 小于 16 视为背景。该图只有静止方向，没有运动帧。

已检查文件尺寸、透明外边、四帧非空及朝向。侧面为偏侧视的简化稿，实际地图比例、遮挡及移动尚待 Cocos 验证。各车均独立生成。

## 提示词

> Create one original 2D RPG overworld sprite sheet of the distinctive wine-red and dark bronze low armored tracked vehicle in reference one. Reference two shows map pixel style. One transparent image with exactly four complete distinct vehicle views in one horizontal row, left to right SOUTH, WEST, EAST, NORTH. Consistent 3/4 overhead camera. Preserve low burgundy-red hull, squat rear-position dark-red turret, ochre lower side panel, and continuous dark tracks. Show differences between front and rear and accurate west/east facing. Each view targets 16x16 native pixels with simple chunky pixel clusters and strong readable silhouette. No extra weapons, no scenery, no text, no numbers, no checkerboard, no shadows, and large clean transparency gaps between each view.
