# 沙脊地图四向候选

[原稿](source.png) · [16 像素四向图](directions.png) · [12 倍预览](preview-12x.png)

内置 ImageGen，参考现有 02 车体及归途地图图集。四格从左到右依次为南、西、东、北，每格 16×16。每帧从生成图独立截取，同车四向采用同一个等比例最近邻采样倍率，横向居中，底部基线 y=14，alpha 小于 16 视为背景。该图只有静止方向，没有运动帧。

已检查文件尺寸、透明外边、四帧非空及朝向。侧面为偏侧视的简化稿，实际地图比例、遮挡及移动尚待 Cocos 验证。各车均独立生成。

## 提示词

> Design an original retro RPG overworld sprite sheet for the small terracotta-orange enclosed cab, four-wheel offroad vehicle in reference one. Reference two gives pixel style and top-down scale. ONE transparent image containing EXACTLY FOUR separate equally sized vehicles arranged in one horizontal row with generous equal spacing. From left to right show SOUTH, WEST, EAST, NORTH. Camera orthographic overhead 3/4 top-down view, consistent game-map scale, visibly distinct front grille and rear cargo, wheels left/right, rounded orange enclosed cabin, same silhouette and palette in all four views. Distinct west and east front orientations. Native target is four 16x16 frames, so use boldly clustered hard-edge pixels and very simple shapes readable at tiny size. No frame, no background, no shadows outside vehicle, no text, no symbols, no extra vehicles, no weapons, no labels, no checkerboard. Entire vehicles centered in separate imaginary equal tiles, clear transparent gaps.
