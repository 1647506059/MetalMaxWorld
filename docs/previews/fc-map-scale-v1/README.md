# FC 地图显示比例

2026年10月29日。按现有FC初代参考，统一地图中人物、战车、地块的显示比例。

| 对象 | 原版动作框／地块 | 本工程显示框 | 相对地块 |
| --- | --- | --- | --- |
| 地块 | 16×16 | 32×32 | 1 |
| 地图战车 | 16×16 | 32×32 | 1 |
| 地图人物 | 16×16 | 32×32 | 1 |

比例依据为原版解码实现 [TileSetHelper](https://github.com/AFoolLove/MetalMaxRe/blob/762b68ed5392af7fc05918e8cc527380323cea9a/core/src/main/java/me/afoolslove/metalmaxre/helper/TileSetHelper.java)：`parsePlayerMoveImage` 说明每帧人物行走图为16×16，地图图块也是16×16。车辆16×16原始帧另见 `art/region01_design/animations/tank_fc_original/source-poses/`。可对照[官方说明书的地图画面](https://www.nintendo.co.jp/data/software/manual/man_tbtj.pdf)第16页。

本次统一显示框和格子中心，去掉旧的2×2显示偏移。64×64导出图集仍保留，显示比例由 `MapScale.ts` 统一控制；主角沿用项目美术，仅归一显示尺寸。地图布局、碰撞规则、战斗显示尺寸与存档格式保持现有规则。

![人物与战车同屏比例](world-original-proportions.png)

73项Node测试、浏览器完整闭环及直接战斗入口、60个Creator TypeScript文件检查通过。Windows构建与编译通过，原生7个场景检查点通过。实测人物／车辆／地块均32×32，同格乘降中心重合，步行一格恰好位移一个地块；原版履带两帧与起伏、坦克入场、连续爆炸、胜利自动返回继续通过，资源哈希匹配且无运行异常。见[验证摘要](validation.json)及[原生报告](native-smoke.json)。
