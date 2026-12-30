# 归途 · 九车双视角

[九车总览](compare.png) · [三套四向配装](loadouts.png) · [沙脊车顶主炮与磐炉侧面](pickup-heavy.png) · [离线交互预览](preview.html) · [Creator 走查](../../../docs/previews/chapter01-hunter/README.md#九车地图与战斗)

[工坊车与归途](preview.html#workshop)单列三辆使用同一轻型底盘的车。车型下拉框可在「编号战车 9 辆」和「工坊车与归途」之间切换。归途保留原色，巡路车用铜色，工坊备车用蓝色。车身与主炮按原图明度着色，副炮和 S-E 沿用武器图层的原色。出租车初装另有一门 09 机关炮。工坊两车不占编号。[游戏内实测](../../../docs/previews/chapter01-hunter/README.md#工坊车辆辨识)

用桌面浏览器打开同目录的 `preview.html`。保留 `review-data.js` 和 01 至 09 各目录的 `drive.png`、`battle.png`。试装另读取[正式战斗图集](../../../client/assets/resources/gameplay/v1/tank-battle-atlas.png)、[底盘和主炮](guns.png)及[副炮与 S-E](accessories.png)。三个下拉框都可以选择各车初装、空槽或具体型号。切换时同时更新战斗图和四向地图。可以只看沙脊和磐炉，切换待机、行驶、暂停、单步、从头播放和速度。地图缩放提供 32px、原格 64px、2 倍和 3 倍，背景提供深色、棋盘、草地和沙地。

地图按下、左、右、上排四列，每格 64×64。停车显示首帧，行驶使用两帧各 100 ms，按游戏 0.5 倍速推进。预览只检查图集，未模拟相机、队伍或地形颠簸。战斗按实际装备分层，九车共用[四款常规制退器](../brakes/README.md)。地图上九车分开装卸整根主炮、车顶副炮和后挂。图鉴可以跨车型试装，游戏仍按底盘槽位、载重和装甲限制。[折管炮与轻型铆钉炮](../local-parts/README.md)各有独立外观。点「试装折管炮与铆钉炮」会清空 S-E，便于对照车顶和炮座。点「恢复初装」还原各车的出厂配置。

[配装切片脚本](../../../tools/combat/vehicle_map_layers.py)按各车型的挂点裁切战斗部件，并复用原有方向图中的炮口、喷火舱和发射箱。九车的 21 款主炮、17 款副炮和 16 款 S-E 共输出 1,944 个方向切片。每款主炮另在 32 和 48 像素显示尺寸下检查连通性。

- `00-guns.png` 为 2048×1664，每行放 8 组，每组 256×64。各车连续占 23 组，前两组是底盘两帧，接着是十六进制 41 至 54 号主炮，最后一组是折管炮。
- `00-aux.png` 为 2048×1216，每行放 8 组，每组 256×32。各车连续占 33 组，前 16 组为 55 至 64 号 S-E，接着是 65 至 74 号副炮，最后一组是轻型铆钉炮。按下、左、右、上分别从格顶偏移 0、10、10、28 和 12、0、0、8 像素。合成顺序为底盘、S-E、主炮、副炮。

| 编号 | 使用的方向图 | 识别点 |
| --- | --- | --- |
| 01 归途 | [运行帧重排](01/drive.png) | 保留原始机位和两帧履带动作 |
| 02 沙脊 | [一体车厢](02/turret/review.png) | 车顶低炮塔、后置斜挂六管发射箱 |
| 03 白栈 | [白绿厢车](03/preview-4x.png) | 通风口和两件并排武器 |
| 04 岬盾 | [六轮车](04/preview-4x.png) | 楔形车头和前置主炮 |
| 05 弧阶 | [喷火舱修订](05/astra/preview-4x.png) | 青绿分面炮塔、尾端铜喷嘴 |
| 06 盐垒 | [低塔](06/preview-4x.png) | 浅色车顶和维修板 |
| 07 暮铜 | [机枪修订](07/astra/preview-4x.png) | 低塔靠后，机枪朝前 |
| 08 磐炉 | [长炮新侧面](08/long/preview-4x.png) | 六轮、紫灰裙板、斜置尾舱和低塔 |
| 09 赤牙 | [四向图](09/preview-4x.png) | 单孔主炮、侧向制退器、塔顶机枪和六管背架 |

## 重建顺序

从仓库根目录执行。前三步重建制退器、沙脊炮管和磐炉左右格。03、05、07、08、09 的卸装底图由对应车型的 `mounts` 目录重建。[沙脊装配](../../../tools/combat/sandcrest.py)由战斗与地图发布脚本共同调用。战斗打包后再发布到客户端。方向图发布时保留已有资源 UUID。最后从运行文件生成预览，保持浏览图和游戏帧一致。

```powershell
python -B art/vehicle_armament_v2/brakes/cut.py
python -B art/vehicle_armament_v2/map-hd/02/bed/fit-cels.py
python -B art/vehicle_armament_v2/map-hd/08/long/fit-cels.py
foreach ($number in '03','05','07') { python -B "art/vehicle_armament_v2/map-hd/$number/mounts/fit.py" }
foreach ($number in '08','09') { python -B "art/vehicle_armament_v2/map-hd/$number/mounts/cut.py" }
python -B tools/combat/build_guitu_runtime.py
npm --prefix client run export:v1
python -B tools/combat/publish_vehicle_map_sheets.py
python -B tools/combat/vehicle_map_review.py
python -B art/vehicle_armament_v2/brakes/preview.py
python -B tools/combat/build_guitu_runtime.py --check
python -B tools/combat/publish_vehicle_map_sheets.py --check
```

[前四车审查](01-04-review.md) · [后四车审查](05-08-review.md) · [隐藏车视觉记录](09/README.md)。在地图比例下，磐炉的塔顶机枪和尾舱细节较小，赤牙上下视角的背架两端较相似。
