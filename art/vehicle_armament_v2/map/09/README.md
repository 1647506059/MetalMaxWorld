# 赤牙地图方向图候选

[四向预览](preview-12x.png) · [64×16 图](directions.png) · [按新参考生成的源稿](source-reference.png)。四格依次为南、西、东、北，各帧等比例最近邻缩至最多 14×14，水平居中且底部留一像素。侧向增加透明边以保留缩样后的主炮连续轮廓，低于 16 的透明度噪点清除。帧为静态候选，未接入地图或验证运动。

本稿由内置 ImageGen 按用户提供的坦克照片和项目车体风格制作。提示词如下。

> Create FOUR isolated pixel-art game sprites of ONE original vermilion red tracked heavy tank, horizontal row in south, west, east, north order. Image 1 supplies general silhouette: broad low wedge-shaped faceted turret, very long thick segmented main gun, wide segmented side skirts and compact road wheels. Reinterpret these features in vivid red and dark red, with black tracks and no white stripes. Image 2 supplies pixel-art style and lighting, image 3 layout only. Each view has exactly one gun, pointing along direction of travel (south down, west left, east right, north up). Slightly elevated game map perspective, each tank separated with generous alpha margins. No extra parts, no text, no flags, no logos, no ground, no shadows. Genuine transparent background.

参考包括用户提供的照片、`../../samples/09/source.png` 与 `../08/source.png`。`source.png` 是早期车体要求下生成的废案，未用于方向图。缩至地图尺寸后细节受到限制，侧向高度较低，仍需在实际地图中检查主炮与车体比例。
