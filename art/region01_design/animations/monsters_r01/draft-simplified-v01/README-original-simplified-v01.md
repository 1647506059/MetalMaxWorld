# 首区怪物动画 v01

按用户确认的[六种怪物设计板](../../enemies-r01-approved-v01.png)绘制首轮战斗动画。保持敌人朝右，敌方在战场左侧；不裁概念图充作动画，不改变怪物身份和主要色块。所有动作使用手绘硬边像素簇、原生透明 PNG 和整数像素图集。

## 已交付

| 敌人 | 原生帧画布 | Idle | Attack |
| --- | ---: | ---: | ---: |
| 拾铁巨蚁 | 64 × 48 | 2 帧，循环，420 ms/帧 | 4 帧，单次，120 ms/帧 |
| 酸囊杀人虫 | 64 × 48 | 2 帧，循环，420 ms/帧 | 4 帧，单次，120 ms/帧 |
| 锅壳蜗牛 | 64 × 48 | 2 帧，循环，420 ms/帧 | 3 帧，单次，120 ms/帧 |
| 断管生物炮 | 64 × 48 | 2 帧，循环，420 ms/帧 | 4 帧，单次，120 ms/帧 |
| 失控试验体 H-07 | 64 × 80 | 2 帧，循环，420 ms/帧 | 4 帧，单次，120 ms/帧 |
| 铆牙 | 96 × 64 | 2 帧，循环，420 ms/帧 | 4 帧，单次，120 ms/帧 |

每种敌人有独立水平图集与 JSON 帧矩形。动画数据统一汇总在 `monsters-r01.animations.json`。底部中央为接地锚点 `(0.5, 1.0)`；各生物在其自身原生画布内保持相对体型差异。动画 GIF 仅作快速预览；运行时以 PNG 图集及 JSON 时序为准。

![六种怪物 Idle / Attack 动画首帧对照](monster-r01-contact-sheet.png)

## 文件

- `*-atlas.png`：每个怪物一张原生尺寸透明帧图集，排列顺序为 idle 0–1、attack 0–N。
- `frames/<enemy-id>/`：独立透明 PNG 帧与每种敌人的 JSON。
- `*-preview.gif`：idle 与 attack 连播的快速演示。
- `effects/muzzle-pixel.png`、`effects/acid-droplet-pixel.png`：可选、独立叠加的攻击提示小图。
- `monster-r01-contact-sheet.png`：预览对照图，不用于游戏导入。
- `build_monsters.py`：本目录图像和元数据生成源。
- `validation.json`：尺寸、帧数量和 alpha 通道结构检查结果。

客户端透明图集、汇总 JSON 与效果小图副本位于 `client/assets/resources/monsters/region01/`。本轮没有更改场景代码、战斗逻辑、敌人属性或掉落。

## 动作说明及未覆盖项

- 巨蚁通过前足探出和口钳动作攻击；酸囊虫前冲，酸滴效果单独叠加；蜗牛伸头短顶；生物炮以主体后坐和独立枪口提示完成射击；H-07 举起右臂 20mm 单管模块射击；铆牙张合不对称铆钉夹钳。
- 固定的外壳、炮管、臂挂机关炮与夹钳在循环中保持数量和安装位置。仅移动攻击肢体、身体小幅承重变化及发射后坐。
- `hit`、`death`、倒地／解体、受击闪白等动画尚未交付；Cocos 动画组件和战斗场景接入也未包含在本轮。

## 重建

从仓库根目录运行：

```powershell
python art/region01_design/animations/monsters_r01/build_monsters.py
```

脚本会更新本目录图集、预览及 JSON，并覆盖复制到客户端资源目录中的对应导出文件。图像保持真透明 alpha；导入应关闭平滑、mipmap、自动裁边和旋转打包，过滤模式设为 Nearest。
