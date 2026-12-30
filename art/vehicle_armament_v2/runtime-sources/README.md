# 九辆战车的战斗源素材

本轮打包优先使用沙脊的[一体式车厢和车顶炮塔](../map-hd/02/README.md)，21 款主炮按型号独立挂接，副炮装在炮塔上，ATM 斜挂在车尾。九车主炮统一装上[四款常规制退器](../brakes/README.md)，开火位置取各炮轴上的可见端点。原始压缩包保持原样。

本目录抽取已确认的 `Guitu-vehicle-asset-pack-20261202` 图层供战斗打包使用。ZIP 保存 8 张透明空车 PNG、2 张车顶炮塔座和 416 张对应车型的武器 PNG。车体和模块沿用原包像素及原始比例。布局 JSON 保存车辆模板 ID、原包素材路径和 SHA-256、可见边界、接地位置、挂点及零件轴心。

| 编号 | 车型 | 车辆模板 |
| --- | --- | --- |
| 01 | 归途 | `vehicle.reclaimed_tank` |
| 02 | 沙脊 | `vehicle.workshop.sandlark` |
| 03 | 白栈 | `vehicle.workshop.sluice` |
| 04 | 岬盾 | `vehicle.workshop.reed` |
| 05 | 弧阶 | `vehicle.workshop.railskate` |
| 06 | 盐垒 | `vehicle.workshop.wayfarer` |
| 07 | 暮铜 | `vehicle.workshop.sandfin` |
| 08 | 磐炉 | `vehicle.workshop.stonework` |
| 09 | 赤牙 | `vehicle.workshop.redfang` |

归途的 45 炮、55 炮、07 机关炮、ATM 导弹和岬盾的 165T 型炮、165 钢炮使用本批独立样稿。其他武器沿用原包的车型专用图层。[折管炮与轻型铆钉炮](../local-parts/README.md)按车型单独挂接，各有自己的图层与开火坐标。画面按已装备的槽位叠合，白栈和岬盾的炮塔座随主炮显示。

赤牙第二稿使用新绘的低矮红色重型车体、独立 165T 主炮和高座 09 机关炮，按 [专用挂点](redfang-battle-layout.json) 装配。07 机关炮和尾舱沿用原包 07、08 的原尺寸部件。空车、装 07 机关炮和装 09 机关炮的三种效果见 [试装对照](../samples/09-v2/loadouts.png)。[透明满装图](../samples/09-v2/redfang-equipped.png) 和 [车型对照](../samples/09-v2/lineup.png) 展示 165T 型炮、09 机关炮和 ATM 导弹。[第一稿](../samples/09/lineup.png) 保留供比较。

在项目根目录运行 `python tools/combat/build_guitu_runtime.py`，需要 Python 和 Pillow。脚本从目录中的 ZIP 和项目样稿离线生成战斗图集及布局，同时核对地图图集。追加 `--check` 仅比对输出。发布到 Cocos 时在 `client/` 运行 `npm run export:v1`。
