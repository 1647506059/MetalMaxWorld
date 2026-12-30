# 砾关折管炮和桥腹轻型铆钉炮

[车型对照](comparison.png) · [交互试装](../map-hd/preview.html) · [实机](../../../docs/previews/chapter01-hunter/README.md#战车店试装与两件地区装备)

对照图左边是 55 炮和 07 机关炮，中间是两件地区装备，右边按下、左、右、上排列。打开图鉴后点「试装折管炮与铆钉炮」可以清空 S-E 并查看同一套装备，点「恢复初装」返回出厂配置。图鉴允许跨车型看素材。正式游戏根据车辆开槽、载重和装甲决定能否安装。

## 来源与切片

沿用项目归档 `Guitu-vehicle-asset-pack-20261202/equipment-sources/dedicated/` 中的两幅原稿。下列文件随仓库保存，重建时无需查找外部目录。

| 装备 | 原稿与裁切框（左、上、右、下） | 炮轴在原稿中的纵坐标 |
| --- | --- | --- |
| 折管炮 `item.gravel.fold` | [05-arcstep.png](05-arcstep.png) 上排分段管身，(275, 0, 1254, 450) | 245 |
| 轻型铆钉炮 `item.bridge.riveter` | [03-fieldhaven.png](03-fieldhaven.png) 中排黄铜色短炮，(0, 500, 1024, 1024) | 766 |

- 05-arcstep.png 的 SHA-256 为 `299E44708F08D900161749086FDD787407CBB6543137DD000D30919139846B4E`。
- 03-fieldhaven.png 的 SHA-256 为 `090874185B92B855DA603FA40980A88A491A988E898C79FEDC2D513FA5EF8544`。

[挂点脚本](../../../tools/combat/local_vehicle_parts.py)按透明度阈值 205 清边。两件武器各使用一份原稿，每辆车单独指定挂点和等比缩放宽度。折管炮以后端贴合炮座，前端换装[标准双室制退器](../brakes/brake-2.png)。铆钉炮以底部导轨中心定位。打包时检查部件接触车体，开火点落在可见像素上。

## 运行资源

按[重建顺序](../map-hd/README.md#重建顺序)发布。两件装备继续使用各自的项目 ID，未占用编号装备的代码。九车各有 54 个战斗武器图层，地图四向合计 1,944 个武器切片。对照图由[预览脚本](../../../tools/combat/vehicle_map_review.py)读取客户端图集生成。
