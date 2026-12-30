# 常规主炮制退器

[全套主炮近景](main-guns.png) · [九辆车试装对照](nine-vehicle-preview.png) · [透明原稿](source.png)

使用 ImageGen 根据项目车体与武器的像素样式制作。四种类型分别为紧凑单室、双室、较粗的双室以及三室侧窗制退器，材质统一为灰黑钢。它们都是朝左的侧面图，黑色侧窗表示排气口。正面仍应使用单个炮口。九车战斗和地图左右向均使用这四种样式。地图上下向不画侧窗。

原稿提示词要求透明背景、四个独立部件、真实战车常见的短直筒结构、右侧短连接颈、上方光照和像素轮廓，并排除喇叭口、异形、悬空框架以及正面多孔。原稿经 [cut.py](cut.py) 阈值清理透明边并依行切成四张 PNG。没有修改项目已有原始炮层。9 辆车各选取 45、95、155、165T、165 钢和 220 六种炮，在同一相机、尺寸和原有车体位置下合成 [对照图](nine-vehicle-preview.png)。对照直接读客户端运行图集，换装时其余武器留空，便于比较主炮。

`python -B art/vehicle_armament_v2/brakes/cut.py` 重建切片。`python -B art/vehicle_armament_v2/brakes/preview.py` 读取当前客户端战斗图集制作对照。生产打包使用 `tools/combat/muzzle_brakes.py` 中的 `standard_gun(image, number, axis)`。调用者提供原炮管透明图、十六进制主炮编号或 `item.gravel.fold` 及局部炮轴 y，函数返回相同尺寸的图层和炮口局部坐标。保留等比例缩放与原炮尾位置，不对整支炮管拉伸。预览脚本读取装备表和运行图集，逐一检查 9 辆车的 21 款主炮，共 189 个开火点均落在各自图层的可见像素上。

[Creator 走查](../../../docs/previews/chapter01-hunter/README.md#沙脊换装与队伍试装)覆盖沙脊四向、试装与开火，以及赤牙试装。[九车地图与赤牙拆装](../../../docs/previews/chapter01-hunter/README.md#九车四向换装)另查四个方向、轻重炮切换及探索菜单。近景图上半展示四款切片，下半取自沙脊战斗图集，按原始像素等比放大 3 倍。最下方展示[折管炮](../local-parts/comparison.png)的标准双室制退器和地图四向。
