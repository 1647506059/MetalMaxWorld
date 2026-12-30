# 归途 · 八车武器外形设计

下表保留早期设计记录。当前版本按[九车图鉴](../map-hd/README.md)核对运行图。主炮前端统一采用[四款制退器](../brakes/README.md)，沙脊改为[一体车厢和车顶炮塔](../map-hd/02/README.md)。

这套设计覆盖装备表中有 `sourceId` 的 20 款主炮、16 款副炮和 16 款 S-E。每款都配到八辆既有车体，共 416 个组合。武器通过 `itemId` 对应游戏数据。图稿沿用资源包的八个美术车体 ID。游戏里的同名车和相近职能车辆仍需在接入时核对车体映射。

## 读表和出稿

| 文件 | 用法 |
| --- | --- |
| [weapon-designs.tsv](weapon-designs.tsv) | 查 52 款武器的口径、用途、头部、中段、尾部与战斗轮廓。无口径字段的光束、特殊武器等按单口、多口、透镜或舱形设计。 |
| [vehicle-layouts.tsv](vehicle-layouts.tsv) | 查八辆车的车型、三槽安装结构、车窗舱盖与散热部位的留白，以及适合检查装配轮廓的战场。 |
| [vehicle-variations.tsv](vehicle-variations.tsv) | 先按左列装备编号找型号，再在目标车体列读取专属造型细节。 |
| [armament-design.json](armament-design.json) | 机器读取版。用 `assignments[].vehicleId` 加 `itemId` 检索。炮口、弹道与图集的最终像素位置要从通过试装的成品记录。 |
| [build-design.cjs](build-design.cjs) | 检查三份源表、旧包的车型挂点与装备表，或为指定组合输出独立出图提示。 |

旧包参考路径以同级的 `Guitu-vehicle-asset-pack-20261202` 为根。数据使用该包里的 `manifest.json`、`loadout-data.js` 和 `loadout-catalog.js`，读取资源编号、名字、画布、挂点和上下文。项目 `vehicle-equipment.tsv` 给出实际装备 ID、目标范围和弹仓类型。视觉上的火色、冷光、发光端头和舱体是绘画提示。项目现有目标范围与耗弹规则仍由装备表决定。

```powershell
node art/vehicle_armament_v2/design/build-design.cjs --check
node art/vehicle_armament_v2/design/build-design.cjs --prompt 01-guitu 41
node art/vehicle_armament_v2/design/build-design.cjs --prompt 04-capeshell 4E
node art/vehicle_armament_v2/design/build-design.cjs --prompt 08-stoneforge 59
```

调整设计源表后用 `--write` 重建 JSON。若资源包存放在其他位置，可在 `--check`、`--write` 或 `--prompt 车型ID 装备编号` 之后传入包目录。

## 为什么同一口径看起来不同

| 对照 | 统一的部分 | 在战斗中要看到的差异 |
| --- | --- | --- |
| 归途 45 炮与 55 炮 | 同一低炮塔挂点、左向和像素尺度 | 45 炮的细直裸管、窄环和短抱箍，55 炮的阶梯口、细颈和方形后罩。 |
| 125 加农炮和 125T 型炮 | 口径为 125 mm | 加农炮有鼓包、细腰和短方口，T 型有两道横耳和更长的裸管。 |
| 165T 型炮和 165 钢炮 | 口径为 165 mm | T 型用双横耳、长裸管和挑尾壳。钢炮用楔形口、一体斜盖和内收腹线。岬盾保留矮平塔肩，磐炉的宽炮盾与后折面增加根部体量。 |
| 09 机关炮和 09 火炮 | 口径为 9 mm | 单体是一根管，组攻是两道错位的短管口。11 机关炮和 11 火炮同样按单口和双口区分。 |
| 电光和台风 | S-E 尾挂朝左上 | 电光是低背五窗，台风是轮廓外露的三舱扇形。 |

## 像素装配要求

1. 使用 320×180 试装画布。原点在左上，车头朝左，车体接地基准为 (190,166)。车体图、原有炮塔和新武器独立成层。
2. 每件透明 PNG 按本车型以原生像素作画，给出裁切后图层原点、挂点和炮口局部坐标。渲染以整车画布坐标拼合。先在同一张画布检查全部三槽，比单看透明件更容易发现穿模与遮挡。
3. 同一口径的炮管内口用同一比例。外罩厚度、炮口外廓、侧挂后身和切角随车型重设计。禁止靠旧件拉宽、拉窄、拉长、翻转或仅替换颜色产生新型号。
4. 在首区实际横屏与竖屏战斗比例下检查。能看清车窗、舱盖、尾灯、轮拱和散热部位，炮口在开火帧可见，满装后三槽各自可辨。空槽不预绘武器。对于多口武器，至少核对开口数与剪影。

JSON 的 `artStatus` 固定为 `design`，`proposedSprite` 只用作交付目录的建议。此目录完成设计和数据验收。独立生成的 45／55 炮样稿与后续图集接入分别记录在美术交付和客户端实现中。
