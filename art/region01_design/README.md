# 首区战车与敌人视觉设计

本目录为首区人物之外的战车、怪物与统一美术样式设计。设计依据是已确认的首区剧情与像素美术规范。用户要的是参考 FC 初代《重装机兵》的原版美术方向；因此造型强调低分辨率、大色块、短轮廓、奇怪但可读的废土生物和机械。具体敌人外形均为新提案，不复制 FC 怪物原画。

## 设计稿

| 资产 | 文件 | 状态 |
| --- | --- | --- |
| 归途高清战斗车体 | [定稿与换装预览](animations/tank_guitu_hd_v03/README.md) | 2026-12-02 确认。后续高清战斗车体按[定稿图与生成规则](animations/tank_guitu_hd_v03/chassis-generation-prompt.txt)制作 |
| 当前游戏首车 | [FC原版初始坦克](animations/tank_fc_original/README.md) | 2026-10-29按用户要求恢复原版像素；保留原版轮廓、色板、四向与两帧履带 |
| 首区敌人 | [enemies-r01-approved-v01.png](enemies-r01-approved-v01.png) | 用户确认的六种敌人：4 种普通怪、H-07 和铆牙 |
| 敌人设计来源 | [用户提供的原截图](approved-design-v01-source.png) | 六种首区敌人设计板的来源记录 |
| 主角参照 | [主角设计 01](../characters/hero_r01/hero-r01-design-v01.png) | 用户已确认；当前角色图和动画样式基准 |

详细设定见[首区初车与怪物设计](../../docs/首区初车与怪物设计.md)，色板、尺度、像素和导出要求见[首区像素美术样式规范](../../docs/首区像素美术样式规范.md)。

动画留档入口：[首区车辆与怪物帧动画](animations/README.md)。

## FC 美术参照

- `references/fc-enemies-original-reference.png`：原版 FC 敌人像素索引，用于研究轮廓和有限色簇。
- `references/fc-tank-forms-reference.png`：原版 FC 车辆索引，用于研究短履带、炮塔和地图车辆比例。
- 原作素材来源、数据快照和许可记录参见 `../world_r01_streamed/references/README.md`。

## 生成提示词

- 归途高清战斗图以[定稿车体 PNG](animations/tank_guitu_hd_v03/parts/chassis.png)为形体参考，使用[车体生成规则](animations/tank_guitu_hd_v03/chassis-generation-prompt.txt)。
- `enemies-generation-prompt.txt`：首区六种敌人的逐项设计要求。
- 六种首区敌人的设计板裁自用户提供的原截图。制作敌人精灵时依照设计板的轮廓、装备和配色。
