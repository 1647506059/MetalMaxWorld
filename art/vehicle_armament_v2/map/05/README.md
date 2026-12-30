# 弧阶地图四向候选

[原稿](source.png)由内置 ImageGen 生成，[四帧图](directions.png)为 64×16，[放大预览](preview-12x.png)为最近邻 12 倍。列序为南、西、东、北，各帧限制在 14×14 范围内，水平居中、底部留一像素。透明度低于 16 的噪点已清除，边缘可能仍含半透明像素。各方向分别等比例最近邻缩样，有取整误差。

提示词：Create a transparent pixel-art game sprite sheet showing exactly FOUR isolated views of the same teal and sand tracked tank in reference image 1. Reference 2 shows sprite sheet layout only. Views in one horizontal row, equally spaced: facing viewer SOUTH, facing LEFT west, facing RIGHT east, facing AWAY north. Elevated near-top-down game map view, compact chunky shape, teal long tracked body, cream rear vents, squat teal turret. Do not add a cannon barrel. Retro pixel art clear chunky forms, distinct front/back and left/right; same scale, 4 separated complete vehicles, alpha transparency, no text, no shadow, no grid.

参考为旧包 `sprites/05-arcstep.png` 与 `map/02/source.png`。前后有不同车体细节，左右的奶油色后舱分别位于右、左。侧向仍偏侧视，图像尚未接入地图或检验行驶动画。
