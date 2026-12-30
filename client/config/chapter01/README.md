# 第一章《归途》配置表

这些表使用 UTF-8 和制表符。第一行是列名，空白可选字段留空，带制表符或换行的文本用双引号包裹，内部双引号写成两个双引号。

在 `client` 目录运行 `npm run export:chapter`，校验各表引用并重新生成 `assets/scripts/game/content/registries/chapter-*.generated.ts`。Cocos、浏览器试玩和无界面测试共享这些生成模块。地图和资源一起重新导出时使用 `npm run export:v1`。`npm run verify:chapter-tables` 用来检查生成文件与源表是否一致。

## 装备与道具来源

当前 212 个清单编号均已登记来源。[逐项对照](../../../docs/归途装备道具逐项对照.md)与游戏手记同源。导入保留 A0 消炎栓的任务属性与 9E 灭火器的战斗消耗规则。D3 至 D6 只减免携带车辆的对应伤害，采用最高比例。

- 研究所手册、岑灰和返乡后的旧床铺分别使用 `COAL_SAMPLE`、`COAL_CYLINDER`、`HOME_BLUE_LINEN`、`HOME_GREY_LINEN`。领到实物才记标记，拒绝或空间不足允许重试。
- 松原、鸣沙住宿事件使用 `PINE_DEPOSIT` 和 `DUNE_DEPOSIT`。DC、DD 记录在 `vehicle.deposit`。洗车移除车体附着物，保留地点标记。不要把附着物随常规货物卖出或转移。

在 `client` 目录运行 `python -X utf8 tools/import-equipment-book.py`，从[项目装备清单](../../../outputs/mm_fc/FC重装机兵装备与道具清单.xlsx)的九张分类表读取 212 项，再执行上述章节导出与校验。脚本更新下面四张装备和道具表，保留剧情物品、项目底盘与现有存档的模板 ID。新增模板使用 `item.fc.` 加小写十六进制编号。原清单的编号保存在 `sourceId`，作为手记收录依据。

- 人物装备的 `roles` 限制职业。武器的 `target` 区分单体、同组和全体。重量和承载从吨换算为千克。战车部件的防御不直接叠加到车体上，C 装置按每 20 点折算，扣除基础的 1 点后最低为 0。
- 主炮弹仓容量由型号决定，当前弹量随实例保存。装备时读战车的 `ammo`，拆下时写回库存的 `mainAmmo`。新购主炮和旧存档中缺少该字段的备用炮按满仓处理，明确的零弹保留。底盘的特种弹仓另算。
- S-E 也随实例保存余弹。安装时从该件库存读 `specialAmmo`，卸下时写回该件并清除车辆读数。新购 S-E 和没有弹数记录的备用件按空仓处理。整车补给只给已安装的武器装弹。锈河、松原、鸣沙和锚湾至北线货场沿途 10 个战车补给点均按 `specialAmmo` 单价收费，每发 12G。
- 道具效果与适用场景按脚本的 `SUPPLIES` 和各系统的专用命令配置。探雷器查 3×3 格，探测仪查 7×7 格。无效果配置的资料条目不会因导入而自动上架。出售价格、城镇库存与解锁条件由项目另配，见脚本的 `SELL` 和 `shops.tsv`。
- 在导入脚本维护来自清单的字段。手填的 `item.fc.*` 行会在下次导入时重建。新增剧情道具使用项目自己的标识。

## 队员救援

B1 再生丸的效果为 `revivePerson`，数值 50 表示恢复最大 HP 的 50%，向上取整。B5 酸药的效果为 `cureParalysis`，仅用于战斗。物品定义随装备表导入，价格和限购在 `shops.tsv` 配置。松原与鸣沙各用独立的 `stockKey`，沿用存档中的 `campPurchases` 记录全队累计购买件数。调整库存时要验证已有购买记录仍能载入。限购、回复量和药价为本章设定。

## 镜片工房和道具效果

装备名称、激光炮攻击力和范围来自项目清单。镜片藏点、配对、工费、攻击道具伤害和迷彩步数按《归途》第一章设计。战斗道具的范围、威力、灼伤和穿甲见 [OffensiveItems.ts](../../assets/scripts/game/content/definitions/OffensiveItems.ts)。迷彩条消耗和剩余步数记在使用它的战车上。

在 `system-sites.tsv` 给步行调查的埋藏点填 `itemId`，导出到 `grantItems`。修改位置时同步检查 `npc-dialogue.tsv` 的 `optics.*.place` 和地图可达性。新增地点后执行 `npm run export:v1`。手记与鸣沙柜台共用线索，取物标记沿用地点 ID。

## 源表

| 文件 | 内容 |
| --- | --- |
| `vehicle-equipment.tsv`、`vehicle-supplies.tsv` | 战车零部件和车用补给。重量为 kg，主炮、S-E 和底盘特种弹仓容量以发计 |
| `special-shells.tsv` | 主炮特种弹的攻击范围、威力比例与命中效果。通过 `shops.tsv` 的 `specialShell` 服务装填 |
| `personal-equipment.tsv`、`personal-items.tsv` | 人物装备、药品、废料和剧情物品。空槽基础装备标记为 `defaultEquipment` |
| `shops.tsv` | 货架、服务、价格、限购和解锁条件。`scope` 留空适用所有同名店，`rust-river`、`pine`、`dune` 分别限定锈河、松原、鸣沙，`other` 适用锈河以外的同名店。室内按所属城镇判断，同一店同一地区不可重复配置 `offerId` |
| `shops.tsv` 补给 | `refill` 由本店已开放的装甲、主炮和 S-E 补给单价合计，价格与数量留空。特种弹独立选购。分项补给的 `limit` 是默认数量，确认页最多可选到钱包和弹仓或载重允许的上限。装甲补满项的 `limit` 留空 |
| `starting-loadout.tsv`、`rewards.tsv` | 新游戏初始配装、一次性调查奖励、H-07 固定掉落、普通战斗掉落权重与地区怪物的回收品 |
| `party-members.tsv` | 温缆和乔临的入队 HP、驾驶与步战天赋，以及比主角低几级 |
| `recruitment-routes.tsv` | 南路地图、招募对象和三处赏金猎区的路牌、物资提示与开放条件。修改后运行 `npm run export:v1` |
| `room-chests.tsv` | 城镇和室内共 61 只可调查箱子，含盐渡西南栈桥的船工木箱。坐标须匹配 Structures 或 Decor 层的木箱 571、783 或工具箱 773，物品可引用 personal-items 中非剧情道具和 vehicle-supplies。note 可留空。开箱状态按 id 存档，满包时保留物品，取物后仍可重读 note。改动后运行 `npm run export:v1` |
| `lens-workshop.tsv` | 四种镜片两两组合成六种人物武器。每行填两片不同的镜片、唯一的成品和工费。配对不区分左右，拆解按同一行返还镜片。戒指在鸣沙另行换成宝石镜。 |
| `system-sites.tsv` | 转送装置、记忆中心、埋藏物、可回收车辆、步行调查点和补给点。埋车用 buried-car，地点 id 对应 garage-stock 的 objectId，需在原格步行调查。世界坐标可为负数，导出时按地图原点校验。增改地点后运行 `npm run export:v1` |
| `garage-stock.tsv` | 车库追加车型、解锁条件、价格、部件和初始装甲弹药 |
| `workshop-services.tsv`、`garage-vehicles.tsv` | 车库交易与改造价格、出售及出租战车的配装与初始装甲、弹药 |
| `town-services.tsv` | 寄存、酒吧、家具、捐助、售货和隐退的柜台与开放条件，以及价格、寄存容量、捐助目标和售货奖品 |
| `npc-profiles.tsv`、`npc-personalities.tsv`、`npc-placements.tsv` | NPC 身份、专属头像、性格和口吻，以及地图对象到全局 NPC ID 的绑定 |
| `npc-dialogue.tsv`、`npc-topics.tsv` | 问候、剧情台词、话题和剧情条件 |
| `npc-interactions.tsv`、`interaction-objects.tsv` | 网页信息栏的逐句顺序、发言人和交互对象图像 |
| `npc-clues.tsv`、`npc-clue-sources.tsv`、`npc-bounty.tsv` | 线索事实、提供线索的 NPC 与台词、铆牙通缉和赏金 |
| `npc-field-bounties.tsv` | 其余野外通缉的目标、赏金、地图、遇敌区和线索。不同委托可以共享遇敌区，各自独立记录领取和战果 |
| `npc-field-reports.tsv` | 每条野外通缉对应一名已在地图上放置的报信人。按 `bountyId` 对应通缉，用 `npcId` 读取姓名及头像。`rumor`、`tracking`、`pending`、`aftermath` 分别用于未看榜、追查中、待领赏、已领赏。后四列按相同顺序在列名后加 `Question`，填写当面交谈时主角的开场白。姓名、头像随玩家存档和 NPC 配置显示。手记、公会转述和入口路牌只引用报信人的回答，回答要能单独读懂。 |
| `npc-field-radio.tsv` | 三张新地图的六个猎区路牌。每个 `bountyId` 只绑定一个本猎区的 `objectId`，按 `phase` 填写四种进度下的现场观察 `observation`、主角的 `question` 和报信人给出的 `answer`。调查路牌时先显示现场，再接通报信人。追查期接通会记下该目标的通话，供战斗中查阅。发话人及头像来自玩家存档与同一赏金的报信人，台词不加人名前缀。缺行、阶段重复、路牌越区会导致导出失败。 |

公会、手记、现场导向牌和 NPC 话题共用口信。三张猎区地图使用 `assets/maps/world_r01_streamed/overworld_fc.tsj` 中的图块。分区路牌的显示名应与通缉表的 `areaName` 后缀一致，且路牌要在对应遇敌区内。运行 `node tools/author-bounty-maps.cjs` 可核对三个 TMJ 与拼图脚本是否一致，带 `--write` 会按脚本重写这三个源文件。

物品模板 ID、货架限购键和一次性奖励来源引用会进入存档或被存档引用，改名时优先编辑显示字段。探索和战斗从道具的 `exploration` 和 `battle` 字段读取可用条件，留空表示该场景不可用。`rewards.tsv` 中普通战斗的空物品行表示无掉落，H-07 固定奖励前的既有剧情门槛由游戏逻辑处理。

`salvage.<敌人 ID>` 指定该种普通怪可回收的一件人物消耗品。每行数量为 1，物品须能出售。战斗敌情与结算共用这张表。唯一的 `battle.salvage` 行和 `battle.normal` 各行一起计权。胜利时只取一次随机数。落在回收区间内时，按参战且有配置的普通怪数量平分区间，同种的两个个体各占一份。没有匹配的普通怪、非随机战或通缉战沿用该行的默认物品参丸。固定奖励继续单独处理。修改后运行 `npm run export:chapter`、`npm run verify:chapter-tables` 和构建逻辑后的 `node --test tests/regional-wildlife.test.cjs`。

车库车型的底盘、C 装置和主炮取自 `starting-loadout.tsv`。各车型的名称、发动机、副炮、初始装甲和主炮弹药在 `garage-vehicles.tsv` 单独填写。

已入队的成员与已登记的战车保留存档里的状态。新入队或登记时读取表中的初始值。柜台价格按当前表执行，捐助按实际剩余金额补齐，寄存容量调低后仍可取回已寄存的物品。

配置表沿用第二版探索存档。现有存档继续按保存的位置和剧情标记恢复。新版默认开局使用「锈河出发」，实验室序章继续保留独立入口。切换新游戏流程不清除已有档案和备份。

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

在 Creator 中，`portraitKey` 留空的居民优先使用本人在地图上的站立帧。柜台与对白共用同一张图。只有无线电联络、地图上没有对应人物时，仍用通用头像。专属半身像保持优先。

锈河战车店的两名店员分别绑定在 `r01_town_room_vehicle`。左边的 `facility.r01.vehicle` 由整备员负责，右边的 `facility.r01.vehicle-equipment` 由炮匠阿桐负责。两人的补给和 S-E 答复随 `R01_HOME` 切换。松原、鸣沙沿用单柜，南路同名设施按各镇的 NPC 绑定读取。车况来自本次交谈可办理业务的战车，余弹和余重不写入台词表。

## 锈河出发与主线对白

「锈河出发」使用既有人物、地点和战车，讲述父亲将修好的旧车交给主角，主角从修理铺步行到北岸回收厂外找回收工验车，再自行选择补给、猎赏和南路。此路线的出发对白使用新增的 `hunter.*` 键，旧实验室序章继续使用 `opening.*`、`father.home` 和寻人相关台词。

| 标记或对白 | 使用条件与内容 |
| --- | --- |
| `R01_HUNTER_START` | 本次新开局属于锈河出发路线。旧档未带此标记时沿用原有流程 |
| `hunter.opening`、`hunter.journey.start` | 初次进入修理铺时的开场文字和旅程记录 |
| `hunter.father`、`R01_HUNTER_BRIEFED` | 与父亲交谈，得知厂外回收工的验车地点 |
| `hunter.recycler`、`R01_FIRST_TANK` | 在厂外与回收工交谈后领取归途，车辆位于回收工北侧 |
| `hunter.father-wait` | 听完父亲的嘱咐、尚未领车时，休息并再次告知北岸厂外的地点 |
| `hunter.recycler-repeat` | 已领车但尚未登车时提示车辆位置，不重复登记或补给 |
| `hunter.recycler-road`、`hunter.recycler-hunt`、`hunter.recycler-report`、`hunter.recycler-clear`、`hunter.recycler-bell` | 首次登车后按当前进度谈车名、追查铆牙、待领赏金、北线运料或修理铺铜钟。待领赏金优先提醒，步行回访也不重置车辆 |
| `hunter.objective.father`、`hunter.objective.recycler`、`hunter.objective.board` | 分别提示父亲交谈、厂外验车、靠近首车登车 |
| `R01_HUNTER_BOARDED`、`hunter.journey.boarded` | 首次登车后记录，转入自由整备、猎赏与南路 |

`hunter.objective.board`、`hunter.journey.boarded` 和 `hunter.recycler-road` 中的 `{vehicle}` 读取第一辆战车的当前名称。换车或分配驾驶员后仍指最初领到的车。

`hunter.father`、`hunter.recycler` 和 `hunter.recycler-repeat` 在 `npc-interactions.tsv` 配有逐句发言。父亲、回收工和主角分别使用现有的 `speaker-father`、`speaker-recycler`、`speaker-hero` 头像。NPC ID、头像键、地图绑定和旧剧情标记均沿用。

主线对白围绕道路通行展开。铆牙阻断北线运料，温缆等待堤站检修通道开放，乔临的补给车困在试车场。清除威胁后继续修泵、救援、送回铜钟，让沿途人的生活变化与玩家行动对应。实验运输线索保留为需主动调查的支线，伙伴只讲亲历的装卸和货单，不凭标记推断研究组织。

### 分镇订货

`shops.tsv` 中 `ordersAfter` 留空走日常货架，填 0 表示立即可订，填正整数指已兑付的不同登记赏金数。订货行使用 `order:<itemId>`，限定具体城镇及对应柜台。附加条件支持 `WINDLOCK_KEEPER_CLEAR`。改动订货价格后先运行装备清单导入脚本同步半价回收额，再导出和校验章节表。

### 营地和南线地图

- `camps.tsv` 每行一处双帐篷，坐标为世界上排左帐篷。左右两个入口用既有原野 GID 2136、2138。地图源 `assets/maps/r01_fc/Camp.tmj` 和 `tools/camp-maps.cjs` 共用现有 `wasteland_r01_field.tsj`。地板 759–762，床 766/795，柜台 774、780，地毯 785，木墙 828–839，土墙 840–851。床铺和柜台在北侧，两处出口在（3，9）与（9，9）。地板与墙组由每行配置，室内布置按 TMJ 层逐格读取。
- 商人分配随新档保存为 CAMP_WEAPONS_ 加大写 code，true 选择 weapons 货单，false 选择 items 货单。旅店收费只读 town-services.tsv。旧地标 ID 保留在原野用作门和手记目的地，进入后 local 沿用对应报信人的身份。
- 南线 `SouthPort.tmj`、`SouthWarehouse.tmj`、`SouthClinic.tmj`、`SouthWard.tmj` 由 `tools/southern-route.cjs` 读取。各图层拼接位置见 TMJ，现有图块编号和来源见导出脚本文件头。门锁、喷口、护送、领赏逻辑在 `SouthernRoute.ts`。两镇使用独立 port 与 clinic 货单，两个柜台沿用设备和人物商店服务。

### 旧船闸与盐渡

`r09_lock` 的罗闸工与 `r09_salt` 的桂嫂分别结算逆流钻和拖锚兽。侧阀、泵、绞盘、锚链分别读取 `LOCK_VALVE`、`LOCK_DRAINED`、`SALT_WINCH`、`SALT_CHAIN`。票价由地图定义计算，路签、路牌、NPC 与实际购票需一致。地图来源和通行格见[盐渡地图用块](../../../docs/盐渡地图用块.md)。

`SALT_LEDGER` 表示看过七号车位底账，控制桂嫂和锈河父亲的回访答复。盐渡站长的「查空车位」则按 `PORT_MANIFEST` 区分是否知道货号。旧站路签 `item.salt.pass` 列在 `personal-items.tsv` 的剧情物品中。盐渡货架、旅店分别查 `shops.tsv` 和 `town-services.tsv`，领取地方赏金后才计入订货进度。

### 桥腹与风井

`r10_bridge` 西路的江尺结算桥墩钉群，`r10_wind` 东路的沙禾结算沙钟母虫。机关和路线写在 [SouthernRoute](../../assets/scripts/game/simulation/systems/SouthernRoute.ts)。`BRIDGE_DRAINED` 开检修桥和机房，`WIND_STATION` 开中坡及商店两件限量镜片。车辙只提示挖掘位置。两边先完成任一处都能取得唯一的 `item.north.marker`。盐渡站长的 `northRelay` 对话检查两地通路，完成写入 `NORTH_RELAY`，不依赖领赏。

[地图和图块](../../../docs/河谷高地地图用块.md) · [联程记录](../../../docs/归途下一阶段实施细则.md#北方两路验收) · [逐箱验证](../../tests/field-crates.test.cjs)

### 鸣瀑与塔集

鸣瀑 `r11_falls` 的 `npc.r11.crane` 管理 `liftPeople` 和 `liftMedicine`。两次救援分别写入 `FALLS_PEOPLE` 和 `FALLS_MEDICINE`，完成后有 `FALLS_SAVED`。先救人写入 `FALLS_PEOPLE_FIRST`，事故车挂钩用 `FALLS_HOOK`。先保药则到铃架取得 `FALLS_ROPE`。陆响和秦芦随人上岸。闻岬交出剧情物品 `item.falls.key` 后离开，用钥匙调查事故药车会记录 `FALLS_RECORD`。

两趟完成后可找邹钩选 `takeLine`，把 `item.falls.line` 放入当前自有车的道具栏。只在放入成功时写 `FALLS_LINE`。未领时手记保留提示，领取不依赖钥匙、敲铃或领赏。`Expedition.winch` 在挂接时重新检查载具、车载道具归属和 12 格内的行车路线。

塔集 `r11_tower` 的签收单与旧塔一层发车牌分别对应 `TOWER_PROOF`、`TOWER_LIST`。二层应答机在通电时记录 `TOWER_CONTACT`，错过通话可看 `TOWER_TRANSCRIPT`。三层确认 `cutSignal` 写入 `TOWER_SILENT`，影响伪报机的分身和盐渡回访。战斗与救援分别记账，路口不要求先领取赏金。

停假信标后可找 `npc.r11.radio` 选 `takeTuner`。把 `item.tower.tuner` 放入自有车后才写 `TOWER_TUNER`。满载、租车或停车过远可再来，不与 `callDrivers` 互斥。战斗按实际参战车辆的道具归属读取预警。

[出入口和图块](../../../docs/鸣瀑塔集地图用块.md) · [联程与回访](../../tests/southern-journey.test.cjs) · [悬索镰、伪报机与标灯枪](../../tests/falls-battles.test.cjs)

### 炭林和研究所

在 `r12_coal` 向 `npc.r12.fireman` 领取消炎栓 `item.fc.a0` 写入 `COAL_HYDRANT`。领队步行面对 `site.r12.fire` 调查或使用消炎栓，写入 `COAL_CLEARED`。水渠 `r12_canal` 独立开放。转水闸写入 `COAL_VALVE`，影响下一场喷炉车战斗。

在 `r12_lab` 找 `npc.r12.scholar` 取得 `item.coal.page`，写入 `COAL_PAGE`。查塔门签收单的 `TOWER_PROOF` 和拿签名页可以互换顺序。观测镜和手册分别写入 `COAL_LENS`、`COAL_MANUAL`，两者都写入 `COAL_COOLANT`。温室 `r12_greenhouse` 的遮光板写入 `COAL_SHADE`。

喷炉车、玻璃蛹分别使用 `COAL_FURNACE_DEFEATED`、`COAL_PUPA_DEFEATED`。步行回访 `npc.r12.forester`、`npc.r12.scholar` 领取赏金，另写 `COAL_FURNACE_REWARDED` 和 `COAL_PUPA_REWARDED`。领取签名页和领取赏金互不消耗。人物灭火器为 `item.fc.9e`，仅在战斗中消耗。车载冷风机 `item.fc.d5` 只保护实际携带车辆。

[出入口和图块](../../../docs/炭林地图用块.md) · [联程与回访](../../tests/southern-journey.test.cjs) · [战前机关和灭火](../../tests/coal-battles.test.cjs)

### 砾关和地下转运所

- `r13_pass` 从炭林东北出口进入。`r13_ramp` 仅步行。分区电闸置 `GRAVEL_POWER`，打开北门并削弱履带闸刀。货道绞盘置 `GRAVEL_FREIGHT`，打开东线并解锁 `item.gravel.fold`。领队带扳手或取下断电后的活动把手均可开东线。
- `r13_yard` 分线闸置 `GRAVEL_SUPPORT` 表示已切断支援。梁钳和许哨分别结算两张地方通缉。车店货架使用 `gravel`，货场只补给和维修，使用 `yard`。
- `r13_transfer` 先调查唤醒台再选 `wakeWei`。闻苇只在 `GRAVEL_AWAKE` 后出现。`freeCrew` 与 `returnPage` 可任选先后。还原件时移除领队的 `item.coal.page`，保留取得记录 `COAL_PAGE`，以 `GRAVEL_PAGE_RETURNED` 防止再领。已有鸣瀑钥匙时再次交谈触发 `GRAVEL_REUNITED`。
- `r13_hub` 可以先去。`GRAVEL_HUB_FIRST` 记录先后，`GRAVEL_RECORD` 单独记录是否听过录音。北门直通中枢。

[地图站位](../../../docs/砾关地图用块.md) · [连续行程](../../tests/southern-journey.test.cjs) · [两场通缉](../../tests/gravel-battles.test.cjs)

## 北线中枢与返乡

- `NorthernHub.ts` 读取 `npc-dialogue.tsv` 的 `hub.*` 文本。调查点在 `npc-interactions.tsv`。从 `r13_hub` 直入 `r14_core`，或凭 `COAL_COOLANT` 调查西墙取得 `HUB_COOLANT`，步行进 `r14_coolant` 切掉继电器。只有战前操作才置 `HUB_RELAY`。
- `site.r14.log` 按开局、证人、录音和签名页分支。`enemy.r14.dispatcher` 胜利置 `HUB_CLEAR`，没有赏金。漏读的档案在 `site.r14.console` 补读，置 `HUB_LOG`。
- `supplyPlan` 检查三组条件。路为 `BRIDGE_DRAINED` 或 `WIND_STATION`，药为 `FALLS_MEDICINE` 或 `HUB_MEDICINE`，人为 `NORTH_RELAY` 或 `HUB_DRIVERS`。白垒和塔集两个补救选项要求曾到外站，并分别救出老周或关掉假信标。
- `HUB_HALTED` 与 `HUB_HANDOVER` 只记第一次决定，共同置 `HUB_CLOSED`。急停后可追加 `HUB_RESUPPLIED`。闻苇已醒、兄妹团聚且同车人员获救才记 `HUB_WEI_SHIFT`。
- `r14_tunnel` 的 `site.r14.ward` 和锈河修理铺的 `facility.r01.father` 分别设置 `HUB_WARD_OPEN` 与 `HUB_WARD_HOME`。两名伤员按任务状态随行。门口、分块显示和停车点见[北线中枢地图用块](../../../docs/北线中枢地图用块.md)。
