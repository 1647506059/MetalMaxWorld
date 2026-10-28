# 首区车辆与怪物动画留档

本目录留存用户确认的首车与首区敌人视觉稿所对应的第一版动画资产。外观权威来源为 `../tank-r01-approved-v01.png` 与 `../enemies-r01-approved-v01.png`，规格参照 `../../../docs/首区初车与怪物设计.md` 及 `../../../docs/首区像素美术样式规范.md`。

## 目录

制作规则：[怪物设计与动画制作规则](../../../docs/怪物设计与动画制作规则.md) · [像素动画交互预览规则](../../../docs/像素动画交互预览规则.md)。

| 资产 | 项目留档 | 客户端副本 |
| --- | --- | --- |
| 归途首车 | [tank_r01](tank_r01/README.md) | `client/assets/resources/vehicles/tank_r01/` |
| 首区六种怪物 | [monsters_r01](monsters_r01/README.md) | `client/assets/resources/monsters/region01/` |

这里保存逐帧原图、图集、帧时元数据、预览、生成／绘制源脚本和验证摘要。客户端目录只放游戏可导入的透明图集、元数据和实际需要的帧文件；不接入战斗或场景逻辑。

## 尺寸与风格

- 全部帧使用透明背景与硬边像素，运行时以整数倍最近邻缩放。
- 首车地图图以 32×32 原生画布为基准；保留用户图中的履带、轮组、米白补板、主炮及初始空副炮座。
- 怪物采用战斗图画布并保持大小级差；敌人整体朝向右侧，动画稳定脚底和车体接地。
- 六种怪物和首车造型不得从已确认设计偏离。动画动作不能改变模型身份或装备状态。

具体帧尺寸、动作名称、时长、锚点和本轮未包含的动作以各分目录 README 与 JSON 为准。本版动画完成后在下方更新汇总状态。

## 第一版状态

- 归途首车：已完成四向地图待机／行驶循环、朝左战斗侧视待机／主炮开火后坐和独立炮口火光层；验证记录见 [tank_r01/validation.json](tank_r01/validation.json)。打包档为 [tank-r01-animation-v01.zip](tank_r01/tank-r01-animation-v01.zip)。
- 首区六种怪物：母版逐像素取自用户确认的设计板，已完成透明底 idle／attack 帧、图集、GIF 预览和客户端副本；验证记录见 [monsters_r01/validation.json](monsters_r01/validation.json)，正式包为 [monsters-r01-animation-v01.zip](monsters_r01/monsters_r01-animation-v01.zip)。早期几何简化草稿保存在子目录中，未采用、未进入客户端或正式包。动作受单张参考立绘限制，尚无受击／死亡动画。
- 首区六种怪物重绘 v02：[重绘动画档案](monsters_r01_v02/README.md)；每只含待机 A/B、攻击起势/动作四帧，不含任何飞行物或射出物。可直接打开[交互预览页](monsters_r01_v02/preview.html)。原稿、透明帧、GIF、图集及版本说明均单独留档，客户端候选资源位于 `client/assets/resources/monsters/region01_v02/`；[v02 打包档](monsters_r01_v02/monsters-r01-v02-redesign.zip)，v01 仍保留。
