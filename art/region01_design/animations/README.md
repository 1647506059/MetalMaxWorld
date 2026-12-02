# 首区车辆与怪物动画

游戏运行时使用 [FC 原版初始坦克像素](tank_fc_original/README.md)。后续生成“归途”高清战斗车体使用[确认定稿](tank_guitu_hd_v03/README.md)。首区六种怪物使用 v02，造型依据为 `../enemies-r01-approved-v01.png`。资源规格见[首区像素美术样式规范](../../../docs/首区像素美术样式规范.md)。

## 目录

制作规则：[怪物设计与动画制作规则](../../../docs/怪物设计与动画制作规则.md) · [像素动画交互预览规则](../../../docs/像素动画交互预览规则.md)。

| 资产 | 项目留档 | 客户端副本 |
| --- | --- | --- |
| 归途高清战斗车体定稿 | [生成模板与换装预览](tank_guitu_hd_v03/README.md) | 独立美术预览 |
| FC 原版初始坦克 | [tank_fc_original](tank_fc_original/README.md) | `client/assets/resources/vehicles/tank_fc_original/` |
| 首区六种怪物 v02 | [monsters_r01_v02](monsters_r01_v02/README.md) | `client/assets/resources/monsters/region01_v02/` |

这里保存 `source-sheets/` 生成源图、逐帧原图、图集、帧时元数据、预览、构建脚本和验证摘要。客户端第一版由 `assets/resources/gameplay/v1/` 加载导出后的资源；本目录不持有战斗或场景逻辑。

## 尺寸与风格

- 全部帧使用透明背景与硬边像素，运行时以整数倍最近邻缩放。
- 当前首车直接解码原版16×16地图图与24×24战斗图，整数倍放进既有工程画布；地图使用原版两帧切换，不叠加生成版履带纹理算法。当前初始武器配置继续保留。
- 怪物采用战斗图画布并保持大小级差；敌人整体朝向右侧，动画稳定脚底和车体接地。
- 六种怪物不得从已确认设计偏离；首车以原版像素为当前外观基准。动画动作不能改变模型身份或装备状态。

具体帧尺寸、动作名称、时长、锚点和未包含的动作以各分目录 README 与 JSON 为准。

## 第一版状态

- 当前首车：FC 原版地图四向各2帧，原版战斗侧视加整体位移后坐，共12张工程帧、10段动作。源像素身份检查通过，已切换游戏导出入口。[预览](tank_fc_original/preview.html) · [资源包](../../../exports/tank-fc-original.zip)。
- 首区六种怪物 v02：每只含待机 A/B、攻击起势/动作四帧，不含飞行物或射出物。查看[交互预览](monsters_r01_v02/preview.html)与[v02 打包档](monsters_r01_v02/monsters-r01-v02-redesign.zip)。首版使用待机动画显示回合结果，完整攻击演出、受击和死亡表现待接入。
