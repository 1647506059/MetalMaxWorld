# 第一章城镇瓦片与源地图

锈河镇、松原镇和鸣沙镇使用仓库内已有的 FC 初代《重装机兵》像素素材拼装。三镇地图各有独立布局。锈河镇由修车场、公会广场和东侧河渠串联，松原镇由林缘、木料场和旅人之家组成，鸣沙镇围绕绿洲、蓄水点、遮阳棚和深色车道铺设。

## 可用资源

| 内容 | 位置与规格 |
| --- | --- |
| FC 初代像素来源与拼装配方 | [原版图块索引](../world_r01_streamed/references/original-tile-contact.png)、[来源说明](../world_r01_streamed/references/README.md)、[城镇选块配置](../../tools/maps/town_field_source.py) |
| 现行 Cocos 与 Tiled 图集 | `client/assets/maps/r01_fc/wasteland_r01_field.png`，544 × 1870 px，874 格，16 列 |
| 瓦片定义 | 同目录 `wasteland_r01_field.tsj` 与 `.tsx`，32 px，margin 1，spacing 2，四边各外扩 1 px |
| 锈河镇地图 | 同目录 `Town_RustRiver.tmj/.tmx`、`r01_town.logic/view/events.json` 与 `r01_town.rooms.json` |
| 松原镇与鸣沙镇布局 | [首章野外与贸易镇配置](../../client/tools/first-chapter-field.cjs) |
| 锈河镇预览 | [布局](Town_RustRiver.review.png)、[碰撞](Town_RustRiver.collision.png) |

## 现行图集与旧资源

三镇街面和室内使用图集的 GID 414–874。立面与房间分别布置，并用同一套 TSJ 属性导出步行和车辆通行。`tiles16/`、`tiles32/`、[历史地形目录](terrain-catalog.png)、[历史建筑目录](objects-catalog.png)和 `wasteland_r01.png` 保留旧版 411 格工程瓦片，用于编号兼容和既有像素校验。

运行时依照存档中的箱子 ID，将已取空箱子的 571、773 或 783 在原绘制层替换为开盖图块 874。开盖图块取自仓库原版数据索引 551，原地图保留关闭图块和原通行属性。

[工厂与南路的五处箱柜](../../docs/previews/chapter01-hunter/README.md#工厂工具柜与南路补给箱)在运行时的 Decor 层借用同一套城镇图块。装配层（23,17）和断桥货场（12,11）用 773，风阀试车场（6,15）、废油分离场（19,14）和沉井水道（17,5）用 783。领取后五处均显示 874。坐标取自地图物件，原有碰撞与通行方式不变。调查窗图标与地图共用帧。

街面的房门通往独立室内场景。室内使用各自的通道、柜台、床位和隔墙，NPC 站位与顾客交互点分别标记。车库用双格门接到同一地坪上的车道，设备在两侧。 [房屋实拍与验收](../../docs/previews/chapter01-houses/README.md)

## 挡车桩与栅栏

城镇普通草地、小路和地板都是步行与战车共用的地面。锈河镇、松原镇和鸣沙镇的工具店可以开车进门，店内挡车桩拦住通往内侧的车道，人物下车后可以步行通过。住宅、旅店等独立室内的通行限制由门口规则决定。

| 工程 GID | 本地 ID | 仓库原版数据索引 | 步行 | 战车 |
| --- | --- | --- | --- | --- |
| 567，横向栅栏 | 566 | 799 | 阻挡 | 阻挡 |
| 568，纵向栅栏 | 567 | 46 | 阻挡 | 阻挡 |
| 569，三桩挡车格 | 568 | 148 | 可过 | 阻挡 |

FC 原版说明书将挡车桩列为需要下车通行的障碍。索鲁的 FC 实机记录展示了建筑入口的挡车桩，以及可以从侧面开车进入的修理屋。第一章三间工具店的挡车位置依照本项目平面图布置。[任天堂版说明书](https://www.nintendo.co.jp/data/software/manual/man_tbtj.pdf#page=16) · [索鲁实机截图与记录](https://studiopoppo.jp/poppoblog/game-play/18034/) · [仓库原版图块索引](../world_r01_streamed/references/original-tile-contact.png)

## 接入与编辑

使用 `client/assets/maps/r01_fc/` 中的完整 TMX、TSX 和 PNG 依赖。Cocos 贴图采用 nearest 过滤，关闭 mipmap、自动裁边与自动图集打包。自定义 Sprite 切图公式为 `x = 1 + column * 34`、`y = 1 + row * 34`，每格取 32 × 32。

锈河镇街面可在 Tiled 编辑，独立室内在 `r01_town.rooms.json` 中维护。松原镇和鸣沙镇的立面、室内、道具和路网由各镇配置拼装。修改原版选块后先重建图集，再从仓库根目录执行验证和导出。

```powershell
python -B tools/maps/build_town_field_art.py
python -B tools/maps/build_fc_tiles.py --export
python -B tools/maps/build_town_field_art.py --check
python -B tools/maps/verify_fc_tiles.py
python -B tools/maps/verify_region01.py
npm --prefix client run export:v1
```

`build_fc_tiles.py --export` 更新锈河镇街面逻辑、表现、事件、TMX、预览与源哈希。`export:v1` 从街面、各间房屋及其入口生成完整的运行图集和地图数据，输出到 `client/assets/resources/gameplay/v1/`。

## 验证记录

- 现行图集通过 874 格图块与外扩边检查。旧版 411 格单块保留 16 色和精确 2 倍像素发布校验。
- 新增墙体取自仓库保留的 FC 墙面像素。图集从同一截面拼出四角、墙边、门柱和隔断。父亲修理铺的木墙和钢墙在交界处使用配套接件。 [墙体拼装代码](../../tools/maps/town_wall_profiles.py)
- 锈河镇 TMJ/TSJ 重算结果与导出的逻辑、表现和事件一致。Tiled 对 TMJ、TMX 的原生渲染与工程预览逐像素一致。
- 三镇的步行格和 2 × 2 战车落脚点均连到各自南门。出入口每条车道、步行店铺、停车点、公会赏金流程及鸣沙池岸拼接通过 [城镇通行测试](../../client/tests/v1-town-navigation.test.cjs)和[野外与城镇流程测试](../../client/tests/v1-field-sites.test.cjs)。

详细结果见 [像素与导出检查](export-validation.json)、[地图检查](validation.json)与 [Tiled 读取检查](tiled-check/results.json)。
