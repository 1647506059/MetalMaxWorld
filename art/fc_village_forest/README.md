# FC 风格村庄房屋与森林扩展

本扩展沿用现有 FC 资源的原生像素配方与同一套 16 色，补齐村庄、不同房屋和森林资源。提供 16 × 16 原生图块、32 × 32 工程图块、完整物件 PNG、拼接模板及村庄与森林示例地图。

## 新增资源

| 类别 | 内容 |
| --- | --- |
| 村庄地标 | 小村庄、围墙村庄，可用于大地图表示地点 |
| 房屋 | 红顶民居、蓝顶民居、木屋、石屋、废弃房屋 |
| 树木 | 阔叶树、松树、白桦树、枯树 |
| 森林地形 | 连续树冠、16 种边缘组合、4 个内角、4 种徒步林地 |
| 村庄与林地道具 | 村井、菜地、灌木丛、倒木、树桩、村口木门、围栏 |

工程图集共 **211 格**，包含上述对象分块及示例复用的地面、道路和水面；共有 **17 个完整物件模板**。图块数不等于独立物件种类数。

![物件目录](objects-catalog.png)

![森林拼接目录](forest-catalog.png)

## 文件位置

- `tiles16/`：211 张原生图块 PNG。
- `tiles32/`：211 张工程图块 PNG。
- `objects16/` 与 `objects32/`：17 种完整物件的原生与整数倍工程 PNG，可作为独立 Sprite 使用。
- 仓库 `client/assets/maps/fc_village_forest/`：`village_forest.png`、TSJ、TSX、TMJ、TMX、逻辑数据及 `object-templates.json`。
- [示例地图预览](Village_Forest_Showcase.review.png)：48 × 32 格，展示民居、村井、村道、森林、水塘和徒步小径。

图集每格 32 × 32，16 列，margin 1，spacing 2，四边各有 1 px 外扩。Cocos 采用 nearest 过滤，关闭 mipmap、裁边和自动图集打包。可与上一套 FC 图集作为不同 tileset 共用，不需要替换已有资源。

`object-templates.json` 记录每个物件的格数、瓦片 GID、图层和阻挡格。树冠使用 Occlusion，树干使用 Structures；村口木门的中心格可通行。森林边缘编号按北 1、东 2、南 4、西 8 的位组合表示暴露边；内角另外提供四个图块。

完整树木 Sprite 使用时，应按模板中的树干阻挡格计算碰撞，而不是让透明背景和树冠包围盒全部挡路。建筑入口对象位于门前可通行格，实际进屋和剧情交互仍由玩法系统接入。

## 编辑与验证

权威地图源为 `Village_Forest_Showcase.tmj`，瓦片源为 TSJ。示例是资源拼接与通路演示，不是新增的剧情地区，未改变首区地图或已有事件。

在仓库根目录执行：

```powershell
python tools/maps/build_fc_village_forest.py --export
python tools/maps/build_fc_village_forest.py --verify
```

首次新建使用 `--init`，已有资源时会拒绝覆盖。原生像素配方在同名 Python 文件中，复用 `build_fc_tiles.py` 的色板和像素发布方式。

已验证：211 张图块的 16 px 原生网格、精确 2 倍像素、16 色及二值 alpha；图集打包和外扩；房屋门前可达；人物可沿小径进入林间空地，车辆不能进入徒步林地；本机 Tiled 对 TMJ 和 TMX 的渲染与示例 PNG 逐像素一致。结果见 [export-validation.json](export-validation.json) 和 [validation.json](validation.json)。尚未进行 Cocos 场景内验证。

本次内置 imagegen 的新增风格稿请求遇到 HTTP 429，未生成新图片，也未调用 API 备用流程；交付的工程资源来自现有原生像素配方的原创扩展。请求与制作记录见 [generation-prompts.json](generation-prompts.json)。
