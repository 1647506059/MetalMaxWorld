# 第一地区占位瓦片源

本目录是本批运行原型使用的地图源；布局已完成，无需逐格拼接。所有瓦片、人物和车辆均明确作为占位资源，未使用概念效果图冒充正式素材。

- `World_R01.tmj`：40 × 24、32 像素正交地图，工厂出口 → 旧路 → 镇民相遇点 → 桥 → 锈河镇；回收场和下一地区为支路。
- `Town_RustRiver.tmj`：24 × 20 独立城镇；四类设施、父亲修理铺和南门。
- `prototype.tsj`、`prototype.png`：Tiled 外部瓦片集，属性包含 `walk`、`drive`、`collision`；17–32 为道路连接变体。
- `*.preview.svg`、`World_R01.gate.svg`、`World_R01.townsperson.svg`：同源导出的全图和局部预览。

可用 Tiled 打开 TMJ 文件修改图层和对象。`Ground`、`Roads`、`Decor`、`Occlusion` 是视觉层；`Spawns`、`Portals`、`EncounterZones`、`Objects` 保存逻辑对象。对象坐标及尺寸必须与 32 像素网格对齐。道路和瓦片通行属性一起导出，不能另行手写一份冲突的碰撞图。

在客户端根目录执行：

```powershell
npm run export:maps
npm run verify:maps
npm run preview:ecs
```

导出更新 `assets/content/maps/*.json`、`maps.generated.ts`、运行时图集副本和 SVG。验证包括来源哈希、重复 ID、入口安全点、步行与车辆可达、双格宽车辆路段、设施可达，以及驾驶回家路线不能绕过镇民点。逻辑车辆占一格，首版主路预留两格宽。

`create-prototype-map-sources.cjs` 仅用于首次建立布局，源存在时拒绝覆盖；日常导出不重新随机铺图。`assets/maps/r01_authored` 是工作区中另有的资源，本批没有修改，也没有接入运行注册表；避免把两套导出数据混用。

可选执行 `python tools/render-map-previews.py`，输出到仓库 `docs/previews/r01/`；本机已安装 Pillow 10.0.0。PNG 是地图数据渲染预览，不是游戏或编辑器截图。

暗雷区数据当前为 `enabled: false`，特殊怪与设施标注了“战斗/服务未开放”。首批不实现战斗、奖励、交易或完整返家剧情。
