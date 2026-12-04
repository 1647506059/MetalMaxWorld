# 第一章《归途》配置表

这些表使用 UTF-8 和制表符。第一行是列名，空白可选字段留空，带制表符或换行的文本用双引号包裹，内部双引号写成两个双引号。

在 `client` 目录运行 `npm run export:chapter`，校验各表引用并重新生成 `assets/scripts/game/content/registries/chapter-*.generated.ts`。Cocos、浏览器试玩和无界面测试共享这些生成模块。地图和资源一起重新导出时使用 `npm run export:v1`。`npm run verify:chapter-tables` 用来检查生成文件与源表是否一致。

| 文件 | 内容 |
| --- | --- |
| `vehicle-equipment.tsv`、`vehicle-supplies.tsv` | 战车零部件和车用补给。重量为 kg，主炮和底盘特种弹仓容量以发计 |
| `special-shells.tsv` | 主炮特种弹的攻击范围、威力比例与命中效果。通过 `shops.tsv` 的 `specialShell` 服务装填 |
| `personal-equipment.tsv`、`personal-items.tsv` | 人物装备、应急包、废料和剧情物品。空槽基础装备标记为 `defaultEquipment` |
| `shops.tsv` | 货架、服务、价格、限购和解锁条件。调整单个店铺售价时编辑这里 |
| `starting-loadout.tsv`、`rewards.tsv` | 新游戏初始配装、一次性调查奖励、H-07 固定掉落和普通战斗掉落权重 |
| `party-members.tsv` | 温缆和乔临的入队 HP、驾驶与步战天赋，以及比主角低几级 |
| `recruitment-routes.tsv` | 南路地图和招募对象的标记、提示与开放条件。修改后运行 `npm run export:v1` |
| `garage-stock.tsv` | 车库追加车型、解锁条件、价格、部件和初始装甲弹药 |
| `workshop-services.tsv`、`garage-vehicles.tsv` | 车库交易与改造价格、出售及出租战车的配装与初始装甲、弹药 |
| `town-services.tsv` | 寄存、酒吧、家具、捐助、售货和隐退的柜台与开放条件，以及价格、寄存容量、捐助目标和售货奖品 |
| `npc-profiles.tsv`、`npc-personalities.tsv`、`npc-placements.tsv` | NPC 身份、专属头像、性格和口吻，以及地图对象到全局 NPC ID 的绑定 |
| `npc-dialogue.tsv`、`npc-topics.tsv` | 问候、剧情台词、话题和剧情条件 |
| `npc-interactions.tsv`、`interaction-objects.tsv` | 网页信息栏的逐句顺序、发言人和交互对象图像 |
| `npc-clues.tsv`、`npc-clue-sources.tsv`、`npc-bounty.tsv` | 线索事实、提供线索的 NPC 与台词、铆牙通缉和赏金 |
| `npc-field-bounties.tsv` | 其余野外通缉的目标、赏金、地图、遇敌区和线索。不同委托可以共享遇敌区，各自独立记录领取和战果 |

物品模板 ID、货架限购键和一次性奖励来源引用会进入存档或被存档引用，改名时优先编辑显示字段。探索和战斗从道具的 `exploration` 和 `battle` 字段读取可用条件，留空表示该场景不可用。`rewards.tsv` 中普通战斗的空物品行表示无掉落，H-07 固定奖励前的既有剧情门槛由游戏逻辑处理。

车库车型的底盘、C 装置和主炮取自 `starting-loadout.tsv`。各车型的名称、发动机、副炮、初始装甲和主炮弹药在 `garage-vehicles.tsv` 单独填写。

已入队的成员与已登记的战车保留存档里的状态。新入队或登记时读取表中的初始值。柜台价格按当前表执行，捐助按实际剩余金额补齐，寄存容量调低后仍可取回已寄存的物品。

配置表版本使用第二版探索存档。新版首次启动清理第一章的旧格式存档及备份，从回收准备室开始。

## 探索地图提示与互动信息栏

网页试玩和 Cocos 共用这三类探索地图提示。

| 对象 | 地图提示 | 配置 |
| --- | --- | --- |
| NPC | 姓名和专属头像 | `npc-placements.tsv` 将地图对象绑定到 `npc-profiles.tsv` 的人物条目，读取姓名和 `portraitKey` |
| 可拾取道具 | 仅显示该道具的图标 | 在 Tiled 事件对象上设置 `pickup=true`，图标取自 `interaction-objects.tsv` 中该对象的 `imageKey` |
| 场景调查和设施 | 仅显示对象名称 | 使用 Tiled 对象的 `label`，例如隔离观察窗、样本终端、可发放物资的维修间手摇开关 |

拾取父亲的工具包或维修间的「被没收的笔记」后，地图标记、地面图块和拾取交互一起消失。新增可拾取道具时，在 Tiled 事件对象上填写一次性 `flag`，在 `Decor` 图层放置独立道具图块，在 `rewards.tsv` 配置奖励，并在 `interaction-objects.tsv` 指定图像。

网页互动信息栏按当前内容显示图像。对白每句使用当前发言人的姓名和头像，主角用 `speaker-hero.png`。调查时显示物件说明和 `imageKey` 对应的调查图，可拾取道具的地图图标也使用该键。

`portraitKey` 和 `imageKey` 对应 `client/assets/resources/gameplay/interaction/` 下的同名 PNG。导出时检查 NPC 的头像键和头像文件内容各自唯一。
