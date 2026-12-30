# 磐炉地图四向候选

[原稿](source.png)由内置 ImageGen 生成，[四帧图](directions.png)为 64×16，[放大预览](preview-12x.png)为最近邻 12 倍。列序为南、西、东、北，各帧限制在 14×14 范围内，水平居中、底部留一像素。透明度低于 16 的噪点已清除，边缘可能仍含半透明像素。各方向分别等比例最近邻缩样，有取整误差。

提示词：Create a transparent pixel-art sprite sheet showing exactly FOUR isolated views of the same broad heavy tracked tank in reference image 1. Reference 2 shows the four-view layout. Views in a horizontal row spaced far apart: south facing viewer, west facing LEFT, east facing RIGHT, north facing away. Elevated near-top-down game map perspective. Preserve the broad long hull, low flat wide turret, sand metal upper edges and muted dark purple armor, dark caterpillar tracks. Distinguish front and rear. Avoid cannon barrel. Chunky pixel art readable at 16 pixels, same scale throughout, transparent background, no labels, no other objects, no shadow, no grid.

参考为旧包 `sprites/08-stoneforge.png` 与 `map/02/source.png`。前后通过通风口与尾灯区分，左右车头朝向分别为左、右。侧向仍偏侧视，图像尚未接入地图或检验行驶动画。
