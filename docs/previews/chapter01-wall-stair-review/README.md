# 第一章墙体、门洞与楼梯验收

本轮用仓库已有的 FC《重装机兵》像素重拼《归途》三座城镇的临街房间，以及北岸地下研究所和北岸回收厂装配层。原作城镇的墙板和柜台各成一组，海湾工厂的传送设备贴平台布置，幽灵基地的步行楼梯和战车通道有清楚的宽度区别。本项目沿用自己的房间布局和关卡路线。 [原作城镇设施](https://www.nintendo.co.jp/wii/vc/vc_mmx/vc_mmx_06.html) · [拉多镇实机](https://studiopoppo.jp/poppoblog/game-play/17375/) · [海湾工厂实机](https://studiopoppo.jp/poppoblog/game-play/17725/) · [幽灵基地实机](https://studiopoppo.jp/poppoblog/game-play/18194/) · [本地像素来源](../../../art/world_r01_streamed/references/README.md)

## 改了哪些拼接

| 场景 | 上一版问题 | 本轮修正 |
| --- | --- | --- |
| 锈河镇 | 店铺侧墙、门柱和柜台轮廓连在一起，修理铺的设备图块堆到墙线上。 | 统一后墙、左右转角和门柱，公会柜台退进室内，父亲的修理铺和镇内车库使用连贯的双格入口。 |
| 松原镇 | 截图中的橙色家具像侧墙，铺面外侧的灰板像台阶，车库口与停车板错开。 | 三间店铺的门洞平接街面。车库入口通过连续车坪接到偏一格的停车位，外侧座椅的支脚清晰可见。 |
| 鸣沙镇 | 沙地上的店门缺少统一的墙角收边，停车板像独立平台。 | 旅店和商铺各有完整的侧墙和门口，灰色车坪围住双格车库口，连接停车位。 |
| 北岸地下研究所 | 门洞周边出现断开的墙边和零碎踏面，升降台入口与散落的地板片相近。 | 用同一套墙顶、侧面和回角围合房间，观察窗和设备嵌入后墙，升降平台有连续落脚面和警戒边。 |
| 北岸回收厂装配层 | 道具、横纹踏面和轨道跨接到墙线上，东侧坡道的抬升方向和卷帘门位置难辨。 | 轨道沿主车道两侧贯通。维修间的单格楼梯接到上下平台，东侧双格斜坡接到门柱和上平台，卷帘门沿抬升后的门洞关闭。 |

[五张地图全景](maps.png) · [松原镇同机位对比](r01_pine-gate-comparison.png) · [装配层坡道同机位对比](factory-ramp-open-comparison.png)

## Windows 游戏实拍

![五个场景及楼梯、坡道细节](windows.png)

| 场景 | 原尺寸截图 |
| --- | --- |
| 锈河镇 | [店铺与公会](scenes/rust-river.png) · [南门与修理铺](scenes/rust-river-gate.png) |
| 松原镇 | [从南门驾车进镇](scenes/pine-town.png) · [停车位与车库](scenes/pine-town-bay.png) |
| 鸣沙镇 | [从南门驾车进镇](scenes/dune-town.png) · [车库入口](scenes/dune-town-bay.png) |
| 北岸地下研究所 | [回收准备室、观察廊和升降台](scenes/laboratory.png) · [升降台近景](scenes/ghost-lift.png) · [维护库上电](scenes/laboratory-powered.png) |
| 北岸回收厂装配层 | [转运隔离间](scenes/assembly-floor.png) · [维修间楼梯](scenes/factory-switch.png) · [地表坡道开门](scenes/factory-ramp-open.png) · [地表坡道关门](scenes/factory-ramp-closed.png) |
| 第一章大地图 | [北岸回收厂外侧](scenes/factory-exterior.png) |

部分读档取景仍会缺少界面底板的填色，画面保留了当时的界面状态。

## 通行与素材

- 逐格核对五图的步行、车辆碰撞以及入口、设施、剧情触发位置。锈河镇 TMJ、TMX 经 Tiled 渲染后逐像素一致。已有地图存档仍可以读取。
- 实际 Chromium 键盘走查验证了三镇驾车往返、松原镇店门可进且侧墙和后墙挡路、装配层维修梯可步行登上且会挡住战车、地表坡道开闸可驶出且关闸挡车。浏览器首章回归走完了撤离研究所、H-07、手摇开门、回家、整备和读档。
- 本地 Windows 新构建使用 Cocos Creator 3.8.8，完成 13 个剧情检查点、22 个地图取景、11 次入口切换和旧档读取。运行期间未出现未捕获异常。
- 158 项自动测试通过。城镇图集和工业区图集按本地像素源逐格核对。工厂的墙角与坡道复合片记录了来源编号、裁切区、旋转与像素哈希。 [验收记录](verification.json) · [城镇图块配置](../../../tools/maps/town_field_source.py) · [工业区拼接脚本](../../../tools/maps/build_chapter_interiors.py)
