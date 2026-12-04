# 第一章城镇房屋

锈河镇、松原镇和鸣沙镇的街面展示屋顶、外墙、招牌与房门。走到门口会加载该房子的室内地图，从室内门口返回原来的门外。户型参考了 FC《重装机兵》住宅的起居陈设、商店的柜台动线、旅店的接待和床位分区，以及车坞的战车通道。本作的房间按各自用途重新排布，使用仓库已有的 FC 图块。 [原作拉多镇实机](https://studiopoppo.jp/poppoblog/game-play/17375/) · [原作城镇设施](https://www.nintendo.co.jp/wii/vc/vc_mmx/vc_mmx_06.html) · [本地图块来源](../../../art/world_r01_streamed/references/README.md)

## 街面和户型

| 城镇 | 室内布局 |
| --- | --- |
| 锈河镇 | 7 个室内场景。父亲修理铺的生活区与维修区由侧门连通。公会有候客区、通缉墙和办事柜台。装备店、工具店、战车店与两户住家各有入口。 |
| 松原镇 | 7 个室内场景。装备店有陈列和顾客通道，工具店有折角库房，旅店把接待、休息和床位分开。另有战车工棚和三户住家。 |
| 鸣沙镇 | 6 个室内场景。旅店有水罐、接待区与隔开的床位，装备店安排了等候区，工具店带备货间。另有战车车库和两户住家。 |

[三镇街面全景](town-maps.png) · [松原镇同机位改造前后](pine-comparison.png) · [浏览器室内实拍](browser-notable-rooms.png)

## 墙角和门柱

20 间室内的后墙、侧墙、南墙和门柱按木墙、土墙、钢墙三套轮廓重新拼接。父亲修理铺在木墙和钢墙交界处接入转角件，隔墙的端头在通道边收齐。公会与旅店的门柱贴着地坪开口，房间四角用对应方向的图块闭合。 [四间房的实拍对比](wall-comparison.png)

## Windows 实拍

![三镇门外的运行画面](windows.png)

![六间代表性室内的运行画面](windows-notable-rooms.png)

| 城镇 | 原尺寸截图 |
| --- | --- |
| 锈河镇 | [街面](scenes/r01_town-street.png) · [父亲修理铺](scenes/r01_town_room_father.png) · [公会](scenes/r01_town_room_guild.png) · [装备店](scenes/r01_town_room_equipment.png) · [工具店](scenes/r01_town_room_tools.png) · [战车店](scenes/r01_town_room_vehicle.png) · [南街住家](scenes/r01_town_room_home-1.png) · [东岸住家](scenes/r01_town_room_home-2.png) |
| 松原镇 | [街面](scenes/r01_pine-street.png) · [装备店](scenes/r01_pine_room_equipment.png) · [工具店](scenes/r01_pine_room_tools.png) · [旅店](scenes/r01_pine_room_inn.png) · [战车工棚](scenes/r01_pine_room_vehicle.png) · [林边人家](scenes/r01_pine_room_home-1.png) · [伐木工住处](scenes/r01_pine_room_home-2.png) · [松原居民家](scenes/r01_pine_room_home-3.png) |
| 鸣沙镇 | [街面](scenes/r01_dune-street.png) · [工具商铺](scenes/r01_dune_room_tools.png) · [战车车库](scenes/r01_dune_room_vehicle.png) · [装备店](scenes/r01_dune_room_equipment.png) · [旅店](scenes/r01_dune_room_inn.png) · [北街民居](scenes/r01_dune_room_home-1.png) · [南街民居](scenes/r01_dune_room_home-2.png) |

部分原尺寸 Windows 读档画面仍会缺少界面底板的填色。

## 进出、对话和存档

- 逐门验证了 20 个室内场景的进出和屋内读档。父亲修理铺和三座整备车库可容纳 2×2 战车。其余入口可步行进入。
- 浏览器取景走过三镇城门、全部房门与 13 个室内交互点。柜台后的角色与顾客站位分别布置，原有赏金话题可以在屋内继续触发。两版历史存档均实测读取，若原有坐标进入新建筑的实体范围，角色或战车会落在同镇最近的合法位置。
- 整章 160 项自动测试和浏览器首章走查通过。城镇图集的旧格保留像素一致，新增房门、立面与家具均可追溯到仓库的原始图块。锈河镇街面通过 Tiled 源图和兼容图逐像素比对。 [验收数据](verification.json)
- 更新房屋场景后，Windows 首章走查通过 13 个剧情检查点。墙体修正后的 Windows 版通过 27 个取景和实机进出检查，覆盖父亲修理铺的战车门、松原旅店和鸣沙民居。23 张原尺寸截图来自更新后的程序。
