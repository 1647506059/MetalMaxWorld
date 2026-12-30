# 锈河出发 · 预览与实机走查

[游玩说明](../../第一章游玩说明.md) · [返乡版更新](#返乡版更新-windows-x64) · [早期 Windows x64 游戏包](../../../exports/MetalMaxWorld-Hunter-Windows-x64.zip) · [早期包启动检查与校验值](windows-local-start.json)

## 北线中枢和多人结算

从实验室开局的三车联程测试走到北线中枢正门，保留该路线上的装备、弹药和队员状态，在 Creator 内置浏览器临时载入战前进度。未切断继电器。三辆战车进场时分别有 24、10、32 发主炮弹。下面几次试打从同一处开始。

1. **锁车。** [首轮三车开火](core-scan.jpg)，第二轮[主角的车被锁](core-latched.jpg)。对比[第三轮余弹](core-spent.jpg)，数字从 23、9、31 变成 23、8、30。主角的炮弹保留。
2. **切换驾驶者。** 第一轮改让主角下车，接着被点名的是温缆。她在[横屏](core-switch-target.jpg)的上方，[竖屏](core-mixed.jpg)的中间。让温缆单独[防御](core-defend.jpg)，[乔临照常开火](core-guarded.jpg)。
3. **增援。** [第三轮预告调来两辆空车](core-switch.jpg)。第五轮用副炮选中[这组空车](core-cars.jpg)，旋转到[竖屏](core-cars-portrait.jpg)后点击下方那辆。两车同时被击破，主角仍有 21 发主炮弹。[放电预警出现](core-cleared.jpg)，全员防御后[温缆损失 75 SP](core-discharge.jpg)。按 M 进入[敌情](core-intel.jpg)可查上一轮行动。
4. **结算。** 另一趟由主角挡锁，打完十三回合。[横屏](core-receipt.jpg)和[竖屏](core-receipt-portrait.jpg)均能读完整段结算。900 经验，参丸因满包未带走，主角升至 14 级，温缆和乔临升至 13 级。战利品满包时按原来的战斗规则处理，和可稍后开箱的地图物品分开。
5. **最后一击。** 中枢战结算保持显示，按 X 打开[本场战报](core-report.jpg)。翻到[第 25 页](core-last.jpg)，仍能读到第十三回合主角打出的 501 伤害。按 X 回到结算，按 Z [返回地图](core-map.jpg)，门禁已经放行。

## 锚湾水面战斗

本轮使用已启动的 Creator 3.8.8 和内置浏览器。锚湾从三人新档行程中截取进度，盐渡另设战前位置，分别检查未剪链和已剪链两种情况。走查结束后已去掉临时入口，普通预览回到标题。下列画面来自分段操作，Windows 返乡版仍为此前发布的版本。

1. **进港。** [船尾靠近缆桩](harbor-moored.jpg)，下车[调查缆桩](harbor-cable.jpg)。开战后看[水面、远岸和钢码头](harbor-battle.jpg)。素材来自项目原有的战场、战车、怪物和装载机图集。船舱、吊臂、钢板和防撞轮在运行时组合。
2. **瞄准。** 打开[主炮瞄准](harbor-aim.jpg)，点[右边的船头](harbor-bow.jpg)只提交当前驾驶者的一条指令。[炮弹命中](harbor-cannon.jpg)时三辆战车和爆炸都可见。
3. **尾锚。** 看到[吊臂抬起](harbor-warning.jpg)后，锚链甩向[温缆的过隘](harbor-hit.jpg)，装甲从 420 降至 378。第三回合检查[竖屏排列](harbor-portrait.jpg)，再回横屏确认[最后一炮](harbor-sinking.jpg)。
4. **回港。** [胜利画面](harbor-victory.jpg)里水面清空，三车各余 29、30、30 发，18000 G 等待领取。回到地图后[泊位空出](harbor-clear.jpg)。

## 盐渡的锚链和船工木箱

| 操作 | 看到的结果 |
| --- | --- |
| 不剪链就开战 | [橙框预警](harbor-salt-warning.jpg)标出下一回合的目标。[红框](harbor-salt-snare.jpg)表示车载武器被锁住。另两辆车照常开火，[弹数为 31、30、30](harbor-salt-spent.jpg)。 |
| 换一条指令 | [防御成功](harbor-salt-guard.jpg)时显示蓝框。[下车](harbor-salt-dismount.jpg)的动作排在甩链之后，来不及躲开这次锁车。 |
| 战前处理锚链 | [短栈桥](harbor-pier.jpg)仍被拖锚兽占着。[第二回合](harbor-cut.jpg)不再锁车。[战后](harbor-salt-win.jpg)三车各余 30 发，36000 G 待领。 |
| 下车朝南走一格，按 E | [面前是船工的木箱](harbor-pier-open.jpg)。[背包满了](harbor-full.jpg)时可以[整理背包](harbor-organize.jpg)或稍后再取。 |
| 把一颗参丸交给温缆，按 X | 回到原箱后选[取出修理箱](harbor-take.jpg)，读到[箱底的渡船票](harbor-loot.jpg)和[船工留言](harbor-note.jpg)。再按 E 只见[空箱](harbor-empty.jpg)，仍可翻到第二页。 |

战斗使用三个独立的结算结果。命中和防御在以上走查中验证。目标在本轮开始前已离车的情况由[战斗测试](../../../client/tests/lock-battles.test.cjs)构造。车载栏满时的远近限制由[场景测试](../../../client/tests/v1-cocos-ui.test.cjs)检查。

## 多人战斗队伍窗

从同一份锚湾战前进度再打一遍。三辆车都装了 55 炮。以下截图取自 Creator 内置浏览器，横屏 1280 × 720。

1. [原队伍窗](route-turn-orders.jpg)把「酸蚀」插在装甲和主炮之间，导致第一行的余弹和另外两行错开。[新版](route-turn-columns.jpg)将姓名、HP、SP、主炮余弹和行动分列。路生的车中了酸蚀，三个数字仍和队友各自对齐。
2. [路生和温缆都选好目标](route-turn-queued.jpg)，乔临的名字变黄。按 M 打开[敌情](route-turn-columns-intel.jpg)，队伍数据让出位置。按 X 回到乔临，给他选主炮。
3. [第二轮开始](route-turn-columns-round.jpg)，每车剩 31 发。拖轮预告将甩出尾锚。[尾锚命中温缆](route-turn-columns-hit.jpg)，SP 从 420 降到 378。路生连受两轮酸蚀，SP 从 455 降到 449。
4. [战斗结算](route-turn-columns-result.jpg)时主炮分别剩 29、30、30 发。按 X 查看[本场战报](route-turn-columns-report.jpg)，再按 X 回结算，按 Z 返港。

[自动化检查](../../../client/tests/v1-cocos-ui.test.cjs)覆盖五种窗口大小，另测两人混合乘降、队员低血量、装甲归零、主炮空仓、三人队尾车着火、撤销命令和敌情返回。角色数值跟随战斗演出更新。港内仍使用项目现有的战场背景和机械爪形象。

## 锚湾战斗和满包补领

把三人三车行程中进港、解缆前和战后交谈前的进度分段载入 Creator，再用键盘操作。未写入玩家的存档栏。核对结束后已移除临时进度，恢复[普通标题页](http://127.0.0.1:7457/?mmw=local)。

1. 在[缆桩附近](route-turn-tug.jpg)下车，调查脚下的缆桩。[松开缆绳](route-turn-cable.jpg)后登车，朝钩尾拖轮按 E 开战。
2. [三车主炮均有 32 发](route-turn-orders.jpg)。第一轮[命中 90、86、90](route-turn-round.jpg)。第二轮乔临打空，温缆的车被尾锚打掉 42 SP。[第三轮开始时](route-turn-outcome.jpg)三车各余 30 发。路生先出手击破拖轮，[胜利结算](route-turn-victory.jpg)显示 110 G、136 经验，主炮各余 29、30、30 发。
3. [回到港内](route-turn-harbor.jpg)找[老梁](route-turn-docker.jpg)。领队背包已满，仍能先领[赏金 18000 G](route-turn-reward.jpg)。之前只有[一句提示](route-turn-key.jpg)，需要退出对话自己找背包。
4. 改动后读完[满包提示](route-turn-hold.jpg)，直接选[整理背包](route-turn-organize.jpg)。路生[持有 8 件道具](route-turn-bag.jpg)，把一颗参丸交给温缆，[剩 7 件](route-turn-space.jpg)。按 X 回来选[领取库门钥匙](route-turn-collect.jpg)，第一句就是[收妥钥匙的回执](route-turn-got.jpg)。[发赏金后](route-turn-balance.jpg)和[补领后](route-turn-recheck.jpg)余额都是 26920.4 G。

音频检查使用项目现有曲目。点击游戏画面后，分别在镇内、野外驾驶、遇敌、战斗、胜利和回到港内检查音源。每次切换约 0.45 秒后，音源都处于播放中且计时已推进。未操作过画面的浏览器可能暂停自动播放。此项只核对引擎状态，未通过扬声器试听。

## 订货翻页和港口入口

- 鸣沙车库使用临时解锁的完整订货单和 600000 G。光标停在第四项 [195 加农炮](route-turn-shelf.jpg)，翻到末页的 [220 加农炮](route-turn-short.jpg)，点上一页[回到原来那一行](route-turn-return.jpg)。没有付款。
- 三车在港外时，[地名原先被车挡住](route-turn-gate.jpg)，调整后[显示在入口上方](route-turn-gate-fixed.jpg)。[驶入锚湾港](route-turn-port.jpg)再出来，原先[第三辆车隔着门](route-turn-road.jpg)，现在[三辆都在南侧](route-turn-road-fixed.jpg)。只调整标牌文字位置和过门队列。
- [自动化测试](../../../client/tests/v1-cocos-ui.test.cjs)另测翻页与窗口变化、白垒护士发口罩、整理后取消、补领和重复确认。逻辑与 Creator 类型、分层、章节表及 752 项测试通过。未启动 Windows 原生测试，也未在实体手柄和触屏设备上验证。

## 南岸双门和三辆战车

在新档里招募温缆、乔临，买车后从鸣沙开到南岸，三人一起下车。将这段自动行程的终点临时载入 Creator，后续用键盘走查。检查完毕已恢复普通标题入口。

1. [三辆车停在营外](route-aid-camp-park.jpg)，走到左侧帐篷下方朝北。Z 打开[探索菜单](route-aid-camp-door.jpg)，「调查」提示进入南岸村落营地。再按 Z，[三人由左门进入](route-aid-camp-inside.jpg)。
2. [走到右侧门口](route-aid-camp-follow.jpg)，朝下出门。首次走查发现[乔临隔着帐篷](route-aid-camp-right.jpg)。原先只查他脚下能否站人，现在还检查前一格是否有同伴。
3. 修复后从营外横穿到右门，朝北按 E [进入右门](route-aid-camp-reentry.jpg)，立即回头。[三人都站在帐篷南侧](route-aid-camp-side.jpg)，三辆车原地停放。

[自动化回归](../../../client/tests/v1-cocos-ui.test.cjs)在同一行程上额外设置一个沙雀探测标记，检查左进右出及右进左出。营内存档、退回标题、读档后，三人数据、来源和随机数状态一致。逐次核对过门音效一次、按住确认或方向不重复执行、车辆和弹药不变、探测信号保留。出门后继续南行可以再次遇敌。

## 竖屏操作与开场回看

开场用年长男声讲荒野上的二十年。第四年，车队过了锈河。第十二年，北方病区断了药。[修车匠给药车装上自动驾驶装置](opening-northbound.jpg)。最后，灯下的工钱簿上出现了失踪司机的新签名。这条线索会在盐渡和北线中枢再次出现。

在东林打开调查窗，向下选中疏林。Creator 预览从[竖屏](route-aid-tall.jpg)转回[横屏](route-aid-wide.jpg)后，光标保留在第二行。检查结束后移除临时进度入口。普通预览从标题页选「回看开场」，核对[二十年前的计算机](route-aid-opening.jpg)和[守着水井建镇](route-aid-world.jpg)两处图文。完整的[旁白和配乐](../../../art/intro_wasteland/README.md)共 64 秒。

接入音轨计时后，再次从标题回看全片。在[旧城按 X 暂停](route-aid-sync-pause.jpg)，继续后依次看到[仍在作战的兵器](route-aid-sync-resume.jpg)、[第四年车队过河](route-aid-sync-years.jpg)、[空驾驶室](route-aid-sync-ending.jpg)和工钱簿。播完[回到标题的「回看开场」](route-aid-sync-title.jpg)。预览控制台没有警告或报错。掉帧、音轨停滞及语音和配乐切换由自动化测试模拟。

## 前方和脚下

在 Creator 内置浏览器分段载入回潮堤站与东林，用鼠标和键盘实际操作。临时进度只用于检查这几处交互。正式预览仍从标题页进入。

| 位置 | 可复核的操作 |
| --- | --- |
| 回潮堤站 | 面向急救铺时[有两处可查](route-aid-spots.jpg)。在[调查选择窗](route-aid-choose.jpg)选前方，先[恢复体力](route-aid-rest.jpg)。原地再次调查脚下，[油布包里取到笔记](route-aid-dig.jpg)。之后[只显示急救铺](route-aid-single.jpg)，HP 从 70 恢复到 80。 |
| 东林 | 面朝侧翻运输车时，[运输车排在脚下的疏林之前](route-aid-truck.jpg)。调查后[搜出物资和粉笔留言](route-aid-found.jpg)。 |
| 锚湾 | 在指定测试位置面朝缆桩，[选择窗](route-aid-port.jpg)把缆桩和钩尾拖轮分列。仅打开窗口不会进入战斗。 |

## 鸣沙救援

使用[鸣沙行程](../../归途下一阶段实施细则.md#同伴救援验收)的战后和进旅店两处进度，在 Creator 内置浏览器按键和点击操作。原有 Windows 返乡版早于此项改动。

1. [镇外位置提示](route-aid-where.jpg)显示乔临在鸣沙旅人之家。走到身边后，[探索菜单](route-aid-near.jpg)提示可以接回，温缆的再生丸也可用。
2. 选[整备首项](route-aid-pick.jpg)，[接回后直接回地图](route-aid-back.jpg)。向上走一步，找店主[免费救治](route-aid-counter.jpg)，再打开探索菜单确认[乔临 88/88 HP，余额 8515.3G](route-aid-full.jpg)。
3. 从进店时重试，走「道具 → 再生丸」。画面标出[药品持有人和预计 HP](route-aid-medicine.jpg)，确认后[恢复 44 HP](route-aid-dose.jpg)。

## 三人车队实测

在 [Creator 本机预览](http://127.0.0.1:7457/?mmw=local) 分段载入车队进度，用键盘和鼠标检查操作。以下改动晚于下方的返乡版 Windows 包。两种开局的[连续行程和收支](../../归途下一阶段实施细则.md#三人车队返乡验收)由测试程序另行验证。

| 场景 | 操作和结果 |
| --- | --- |
| 锚湾栈桥 | 步行回到车边，打开[车队乘降](route-crew-board.jpg)。路生开归途，温缆开过隘，乔临开沙鳍。按 Z 后[三人驾车](route-crew-aboard.jpg)，再核对[队伍状态](route-crew-roster.jpg)。 |
| 战车补给 | 选[队尾的沙鳍](route-crew-third.jpg)。[账单](route-crew-quote.jpg)列出补 320 SP 用 32G，补 23 发主炮弹用 92G。[付款后](route-crew-paid.jpg)余款从 9218.3G 降到 9094.3G。沙鳍有 375 SP 和 32 发炮弹，前两辆车不变。 |
| 北线中枢 | [第一回合](route-crew-battle.jpg)依次选 165 钢炮、55 炮，轮到[乔临](route-crew-third-order.jpg)时按 X，[退回温缆](route-crew-undo.jpg)，保留路生的指令。重选温缆的主炮，乔临用副炮，点击敌人确认。[第二回合](route-crew-round-two.jpg)主炮余弹依次为 15、10、32 发，右上角显示轨道冲击预告。 |

## 车队版 Windows x64

[完整 ZIP](../../../exports/MetalMaxWorld-Convoy-Windows-x64-20261229.zip) · [逐文件 SHA-256](../../../exports/MetalMaxWorld-Convoy-Windows-x64-20261229.sha256) · [导出与校验记录](windows-convoy-c96.json)

解压整个 ZIP 后打开目录内的 `MetalMaxWorld.exe`，保留同层的 20 个 DLL 和 `Resources` 目录。此前的返乡版仍可单独打开。

- **试玩内容**　收录[开发记录](../../归途开发与验收大纲.md#进度)第 70 至 79 项。可从父亲修理铺出发，领取探测仪，试装武器，查看三项职业成长。整车磨损无法野外排除时，回家选[维修与拖车](#父亲修理铺选车拖回)。
- **发行资源**　使用 Creator 3.8.8 隔离导出，调试、源码映射、自动运行和热更新均关闭。2,468 个源文件在导出前后没有变化。核对 4 个场景脚本绑定、109 份 JSON 内容、486 张 PNG 和 113 个音频，包含九幅开场插图、十二句旁白字幕、两条开场音轨和开箱声。
- **引擎和运行库**　复用返乡版的 Release x64 启动程序和 20 个 DLL。导出目录的 1,811 份文件中只有 `assets/main/index.js` 与返乡版不同。检查 21 个二进制文件的 74 项导入，Windows API 集由系统提供，其余均在发行目录或本机系统目录找到。
- **构建记录**　Creator 排除了 Windows 不支持的 WebGL 模块，报告了 BaseView 和 ViewMgr 循环依赖以及 core-js 入口数组为空。构建成功，退出码 36。玩法在 Creator 内置浏览器验证，905 项自动化测试通过。未启动原生程序，实体手柄和扬声器输出未在此包内测试。
- **压缩包**　60,788,356 字节，共 1,832 个文件，逐项检查 CRC 和 SHA-256。ZIP 的 SHA-256 为 `bed2dd492e9d8a8a14efc8453c8783f9a2ad778e286e22b944d5ea5978fbad89`。

## 返乡版更新 Windows x64

[本机 EXE](../../../exports/MetalMaxWorld-Homecoming-Windows-x64-20261229/MetalMaxWorld.exe) · [完整 ZIP](../../../exports/MetalMaxWorld-Homecoming-Windows-x64-20261229.zip) · [逐文件 SHA-256](../../../exports/MetalMaxWorld-Homecoming-Windows-x64-20261229.sha256) · [导出与校验记录](windows-homecoming-c85.json)

- 解压整个目录后打开 `MetalMaxWorld.exe`，保留同目录的 20 个 DLL 和 `Resources`。这版包含[职业成长](#角色与职业独立成长)、车队换炮、[开箱反馈](#修理铺开箱)、[手绘图和探测仪](#手绘图与探测仪)与[新录男声](#重录荒野二十年)。原有 64 张地图全部保留，新增[城北工厂地下车库](../../城北工厂隐藏车库.md)。
- Creator 3.8.8 单独导出 Windows 发行资源。检查导出前后的 2,468 个源文件，4 个场景的组件绑定、109 份 JSON 数据、486 张 PNG、113 个音频均与工程核对。核对全部九幅插图、十二句字幕、两条 64 秒音轨及开箱声。关闭调试、源码映射、自动运行。
- 复用上一版的 Release x64 启动程序和 20 个 DLL，10 个引擎与启动配置文件逐字节相同。静态检查 21 个 x64 程序和库，共 74 个不同的导入项。Windows API 集由系统提供，其余均在发行目录或本机系统目录找到。构建期间 Creator 排除了 Windows 不支持的 WebGL 模块，提示已有的 BaseView 和 ViewMgr 循环依赖。core-js 没有待补项，最终发行构建成功，退出码 36。
- ZIP 共 60,795,089 字节，1,832 个文件。逐项通过 CRC 和 SHA-256 校验。ZIP 的 SHA-256 为 `f3be6112e5d22583c9afeb4f13834aac9e24d05b85121cefc060082957861fb4`。
- 玩法检查来自 Creator 内置浏览器 `cfb336388f7e` 与 877 项自动化测试。未启动 Windows 原生程序，实体手柄、触屏和扬声器仍待实机验收。

## 返乡版 Windows x64

[本机 EXE](../../../exports/MetalMaxWorld-Homecoming-Windows-x64-20261228/MetalMaxWorld.exe) · [完整 ZIP](../../../exports/MetalMaxWorld-Homecoming-Windows-x64-20261228.zip) · [逐文件 SHA-256](../../../exports/MetalMaxWorld-Homecoming-Windows-x64-20261228.sha256) · [校验记录](windows-homecoming.json)

- 完整解压后打开文件夹里的 `MetalMaxWorld.exe`，保留 20 个 DLL 和 `Resources`。标题页可回看《荒野二十年》。两个新档均可走完中枢和返乡。
- 复用镜片工房版 Release x64 的 EXE 和 DLL。Creator 3.8.8 独立导出最新 Windows 发行资源，调试、源码映射、构建后运行均关闭。启动配置、JSB 适配和引擎等 10 个共用文件与上一版逐字节一致。
- 检查 4 个场景的脚本绑定、64 张地图的数据、580 个图像和音频文件，其中音频 104 个。核对 9 幅插图、2 条开场音轨、12 句字幕和返乡相关脚本。混音完成后用同一 UUID、时长与格式更新了两条 Ogg 文件，重新校验目录、ZIP 和清单。构建提示 Windows 会排除 WebGL 模块，以及既有的 BaseView 与 ViewMgr 循环依赖，构建成功。
- ZIP 为 58,289,741 字节，1,784 个文件，CRC 和逐文件 SHA-256 校验均通过。ZIP 的 SHA-256 为 `01dc4bb4bf185d1827ab5180464804eab1c016b08cfaad68a235bb793466a812`。
- 本次未启动原生程序。界面与声音的交互验证来自本机 Creator 浏览器预览。新档连续路线使用自动化测试。

## Creator 预览 · 车载用品和洗车

在内置浏览器定位各场景后用键盘操作。前四张来自 `37dc0c157f80`，后四张来自 `1dda9048e44b`。[保护效果与连续行程](../../归途下一阶段实施细则.md#道具和洗车验收)

- [砾关空调](route-service-climate.jpg) · [车载用品](route-service-box.jpg) · [返乡布包](route-service-bundles.jpg) · [岑灰送灭火栓](route-service-cylinder.jpg)
- [研究所样品](route-service-sample.jpg) · [鸣沙住宿](route-service-lodging.jpg) · [超载时优先洗车](route-service-wash.jpg) · [洗车后装甲与余弹](route-service-clean.jpg)

## Creator 预览 · 北线中枢与返乡

测试进度按场景定位后使用键盘。中枢和交接台为 `c3a34ce786ba`，留观室与锈河为 `5eeda4c9f505`，世界入口改为双拱门后在 `2a852b4a3aac` 验证双向通行。两条连续自动化路线的战斗和收支见[中枢与返乡验收](../../归途下一阶段实施细则.md#北线中枢与返乡验收)。

- [中枢外站](route-hub-entrance.jpg) · [西墙冷却口](route-hub-coolant.jpg) · [检修道](route-hub-tunnel.jpg) · [断电](route-hub-relay.jpg) · [中枢正门](route-hub-gate.jpg)
- [总调度机](route-hub-battle.jpg) · [红灯](route-hub-lock.jpg) · [锁定](route-hub-locked.jpg) · [叫车](route-hub-call.jpg) · [空车](route-hub-escort.jpg) · [副炮瞄准两台](route-hub-target.jpg) · [放电](route-hub-discharge.jpg)
- [交接室](route-hub-desk.jpg) · [交接台](route-hub-console.jpg) · [批文](route-hub-log.jpg) · [通路](route-hub-road.jpg) · [交班](route-hub-names.jpg) · [选择](route-hub-choice.jpg) · [再想想](route-hub-confirm.jpg) · [闻苇](route-hub-wei.jpg) · [人工接力](route-hub-handover.jpg)
- [急停确认](route-hub-haltprompt.jpg) · [熄灯](route-hub-halt.jpg) · [战绩](route-hub-records.jpg) · [恢复供药](route-hub-resume.jpg) · [复行](route-hub-restored.jpg)
- [北门](route-hub-north.jpg) · [运输隧道](route-hub-return.jpg) · [留观室](route-hub-ward.jpg) · [收拾病床](route-hub-beds.jpg) · [回收厂东南](route-hub-world.jpg) · [回家](route-hub-dad.jpg) · [安顿](route-hub-father.jpg) · [隐退](route-hub-retire.jpg) · [继续探索](route-hub-ending.jpg)

## Creator 预览 · 砾关至中枢外站

使用本机 Creator 浏览器预览和独立测试进度，定位后用键盘操作。正常行程、存读档和换装收支另见[两条行程](../../归途下一阶段实施细则.md#砾关与地下转运所验收)。初测 `3fd63fee4046`，末班货列造型与组攻箭头修订后在 `36299ecb0ff1` 重新核对。

- [砾关入口](route-gravel-entry.jpg) · [梁钳](route-gravel-marshal.jpg) · [问路](route-gravel-tip.jpg) · [坡口停车](route-gravel-park.jpg) · [绞盘缺把手](route-gravel-missing.jpg) · [断电](route-gravel-power.jpg) · [开货道](route-gravel-winch.jpg)
- [人物货架](route-gravel-equipment.jpg) · [镜片工房](route-gravel-optics.jpg) · [备件满](route-gravel-guns.jpg) · [折管炮预览](route-gravel-fold.jpg) · [闸刀预警](route-gravel-cutter.jpg) · [货场补给](route-gravel-service.jpg)
- [地下唤醒台](route-gravel-wake.jpg) · [选择唤醒](route-gravel-pod.jpg) · [第一趟车](route-gravel-consent.jpg) · [默认保留](route-gravel-page.jpg) · [归还原件](route-gravel-signed.jpg) · [兄妹重逢](route-gravel-brother.jpg) · [同车舱门](route-gravel-rescue.jpg) · [外站录音](route-gravel-record.jpg)
- [北线货场](route-gravel-yard.jpg) · [分线闸](route-gravel-support.jpg) · [货列开战](route-gravel-train.jpg) · [车顶警灯](route-gravel-whistle.jpg) · [副炮双目标](route-gravel-target.jpg) · [第三回合](route-gravel-sweep.jpg)

## Creator 预览 · 开场和炭林

最终混音在 `c0f8d680afe9` 上回看。键盘 X 唤起暂停，点「继续」返回建镇镜头。回听第二、三句和后 20 秒，旁白和字幕同段，结尾返回标题曲，光标仍在回看选项。控制台无报错或警告。

[第二十年的来历](opening-twenty-years.jpg) · [完整成片](../../../art/intro_wasteland/years-of-dust.mp4) · [炭林走法](../../第一章游玩说明.md#炭林和研究所creator-预览) · [两条路线收支](../../归途下一阶段实施细则.md#炭林与研究所验收)

下面是内置浏览器分段测试截图。为观察起火和灭火，步战测试角色单独设为 460 HP。

| 场景 | 截图 |
| --- | --- |
| 两条入口 | [火线](route-coal-south.jpg) · [岑灰](route-coal-fireman.jpg) · [借消炎栓](route-coal-hydrant.jpg) · [道具菜单](route-coal-item.jpg) · [林道开通](route-coal-opened.jpg) · [废水渠泄压](route-coal-valve.jpg) |
| 炭林镇 | [驾车入镇](route-coal-arrival.jpg) · [阿绒的货架](route-coal-cloak.jpg) · [大焊的货架](route-coal-fan.jpg) |
| 喷炉车 | [主炮](route-coal-furnace.jpg) · [高压喷火预告](route-coal-warning.jpg) · [着火](route-coal-burn.jpg) · [选择灭火器](route-coal-extinguisher.jpg) · [灭火后](route-coal-extinguished.jpg) |
| 研究所和温室 | [顾苓](route-coal-scholar.jpg) · [签名页](route-coal-page.jpg) · [缺镜片](route-coal-no-lens.jpg) · [手册](route-coal-manual.jpg) · [遮光板](route-coal-shade.jpg) · [玻璃蛹反光](route-coal-pupa.jpg) |

## Creator 预览 · 鸣瀑和塔集

[操作与返程](../../第一章游玩说明.md#鸣瀑和塔集creator-预览) · [路线和收支记录](../../归途下一阶段实施细则.md#鸣瀑与塔集验收)。以下为内置浏览器中不同进度的实机截图。

| 所在地 | 分段画面 |
| --- | --- |
| 鸣瀑南岸 | [入镇](route-upper-arrival.jpg) → [绞盘选择](route-upper-crane.jpg) → [救人](route-upper-people.jpg) → [上岸交谈](route-upper-drivers.jpg) |
| 事故药车 | [闻岬](route-upper-driver.jpg) → [挂钩](route-upper-hook.jpg) → [维修记录](route-upper-record.jpg) → [吊回药箱](route-upper-saved.jpg) |
| 鸣瀑北岸 | [诱饵铃](route-upper-lure.jpg) → [悬索镰](route-upper-scythe.jpg) |
| 旧塔 | [一层](route-upper-tower-one.jpg) → [查发车牌](route-upper-list.jpg) → [二层](route-upper-tower-two.jpg) → [联系闻苇](route-upper-contact.jpg) |
| 补给与线索 | [一层药箱](route-upper-dispatch.jpg) · [二层木箱](route-upper-operator.jpg) → [交班簿](route-upper-operator-note.jpg) → [查空箱](route-upper-empty.jpg) · [三层工具箱](route-upper-maintenance.jpg) → [接线图](route-upper-wiring.jpg) |
| 三层 | [假信标](route-upper-beacon.jpg) → [保留或停电](route-upper-cut.jpg) → [人工报站](route-upper-manual.jpg) |
| 塔集与北口 | [瞄准分身](route-upper-echo.jpg) · [战斗反馈](route-upper-echo-warning.jpg) · [断电后直接打真机](route-upper-silent.jpg) · [标灯枪](route-upper-flare.jpg) · [炭林南口](route-upper-coal.jpg) |

## Creator 预览 · 荒野二十年与北方两路

[看开场](../../../art/intro_wasteland/years-of-dust.mp4) · [纯旁白](../../../art/intro_wasteland/years-of-dust-voice.mp3) · [独立字幕](../../../art/intro_wasteland/years-of-dust-zh.srt) · [两条路的游玩说明](../../第一章游玩说明.md#盐渡到桥腹和风井creator-预览)

| 地点 | 相关截图 |
| --- | --- |
| 桥腹镇 | [抵达](route-fork-bridge.jpg) → [闸轮](route-fork-wheel.jpg) → [机房门](route-fork-vaultdoor.jpg) → [室内](route-fork-vault.jpg) → [取护屏](route-fork-screen.jpg) |
| 箱子 | [面对木箱选调查](route-fork-crate-menu.jpg) → [取得 PAG80](route-fork-crate.jpg) |
| 桥墩钉群 | [开战](route-fork-rivets.jpg) → [副炮选择同组](route-fork-group.jpg) → [放电预警](route-fork-pre-shock.jpg) |
| 风井镇 | [抵达](route-fork-wind.jpg) → [调查车辙](route-fork-tracks.jpg) → [停好车](route-fork-park.jpg) → [挖站台](route-fork-excavate.jpg) |
| 风井装备铺与战斗 | [未到货](route-fork-lens-locked.jpg) → [光镜到货](route-fork-lens.jpg) · [召唤预警](route-fork-bell.jpg) → [瞄准两只幼虫](route-fork-brood.jpg) |
| 盐渡 | [选择排班](route-fork-choose.jpg) → [站长的约定](route-fork-relay.jpg) |

以上使用临时测试进度分段操作。[双顺序联程](../../归途下一阶段实施细则.md#北方两路验收)通过逻辑测试验证。下方的 Windows 包是更早的版本。

## 2026 年 12 月 28 日 · 镜片工房 Windows x64 Release

[本机 EXE](../../../exports/MetalMaxWorld-Chapter1-LensWorkshop-Windows-x64-20261228/MetalMaxWorld.exe) · [完整 ZIP](../../../exports/MetalMaxWorld-Chapter1-LensWorkshop-Windows-x64-20261228.zip)

- ZIP 大小 30,055,058 字节，1,762 个文件。完整解压，保留 20 个 DLL 和 `Resources`。SHA-256 为 `ebeec06d2bf9fb7b164c5290b172bd3633c1f29115451c6d92a4e5ff9aeddb07`。
- 打包时已关闭调试监听，核对 4 个场景、31 张地图和 102 个音频文件，逐项比对 ZIP 和解压目录。发行版从最终目录隐藏启动一次，约 7 秒后进程仍在运行，采样时未见 TCP 或 UDP 端点。检查结束后主动终止该隐藏进程。交互走查使用 Creator 内置浏览器，没有在发行版窗口里测试游玩和正常退出。

## 可刷新的本地试玩

[打开《归途》本地试玩](http://127.0.0.1:7457/?mmw=local)。需要这台电脑上的 Creator 预览服务保持运行。普通入口与专用入口共用本机浏览器存储。刷新会回到标题页，未保存的游玩进度不会保留。

1. 在 Creator 3.8.8 中打开 `client/assets/scene/main.scene` 并启动浏览器预览。脚本、已有地区地图或短音效有待导入的修改时，在 `client` 下运行 `npm run preview:local`。安装目录与默认路径不同时，环境变量 `MMW_CREATOR_EXE` 可以指向本机的 `CocosCreator.exe`。
2. 在当前预览地址后加 `?mmw=local`。专用页标题会显示「归途 · 本地试玩」和版本号。正常地址继续使用编辑器版本。命令完成后不驻留，不监听端口，不启动原生游戏。脚本、地图或短音效再次变动时重新执行命令再刷新。本次未打开新服务，未修改 Creator 安装目录、临时缓存或防火墙。
3. [本地脚本工具](../../../client/tools/creator-browser-preview.cjs) 读取 Creator 记录的源文件时间和模块路径，使用工程中的 TypeScript，生成本地预览模板及脚本。脚本范围为 `assets/scripts/game`。对已导入过的 `region01`、`world-chunks` 和区块 JSON，工具比较源数据和编辑器导入结果，仅将有差异的内容提供给专用页的地图加载模块。工具检查音频元数据和文件头，将尚待导入的 `gameplay/v1/interface-*.wav` 短音效（单个不超过 64 KiB）与白名单内的 `music-fc-*.ogg`、`sound-fc-*.ogg`（单个不超过 1 MiB）交给同一模块。预览页直接从内存解码，退出时释放。编辑器完成导入后再次运行命令，这些副本就会移除。场景、美术、项目外依赖、新的地图资源和新增 Creator 组件需要先由编辑器导入。在场景开始前加载脚本，避免旧对白表驻留。模板只对指定本机地址启用，脚本使用内容校验和版本参数。
4. 需要撤下本地脚本时运行 `npm run preview:local -- --clean`，使用普通预览地址。命令核对生成文件的记录，已有自定义模板、手动修改过的文件和无关文件不会被覆盖或删除。检查用例见[浏览器预览测试](../../../client/tests/creator-browser-preview.test.cjs)。

### 2026 年 12 月 28 日 · 七项验收路线

[开发与验收大纲](../../归途开发与验收大纲.md)按顺序记录验证范围和结果。以下内容使用本机 Creator 预览和当前代码，Windows 镜片工房版仍保留原包。

**从新档到返乡**　[连续流程测试](../../../client/tests/v1-hunter-start.test.cjs)从「锈河出发」建立新档，加载实际地图与区块。每格发出移动指令，逐次完成切图和战斗。全程沿用同一份人物、战车、随机数与库存。流程用游戏逻辑自动运行，场景端口由测试替代，未用键鼠从头走到尾。

1. 找父亲、出镇、领车、返家、看榜和补给。击败铆牙后回公会领取 1,000G。
2. 出售参丸、买短枪，先装 MOT2 再换 55炮，旧 45炮保存余弹。补足装甲后前往回潮堤站，清除东堤游荡群。
3. 抵达松原，卖掉一颗参丸腾出随身道具格，再花 540G 买再生丸。到车库招募温缆。
4. 返程时两人防御，等敌人击倒温缆，再由主角用药救起。用正常指令打完战斗，开回锈河进修理铺，与父亲交谈并恢复存档副本。核对温缆存活、限购记录、库存、炮弹和赏金。

从首笔赏金到账起计，后半程共 613 步、18 场战斗，经过 10 张不同地图。此测试路线到家时温缆 62 HP，55炮剩 5 发，余额 651.3G。途中战利品和支出会随实际玩法变化。

**Creator 分段检查**　分别复核镇口横向通行、开箱与挖车、战斗中点击队员、[竖屏瞄准](route-outline-aim.jpg)、[预装主炮来源](route-outline-gun.jpg)和音乐切换。系统回放核听按键、脚步、履带、开箱、乘降和主炮命中。测试后恢复原有音频偏好，未改系统音量或写入玩家档案。手柄和触屏使用模拟输入，未连接实体手柄、手机。音频与完整战斗验证均在本机运行。

**最终回归**　预览 `9bc20374b0b3` 的[松原柜台](route-outline-inventory.jpg)显示「人物道具库存已满（8/8）」。主角无法购买时余额 2,200G、限购余量 1。改让温缆收货后，余额 1,660G，再生丸记在温缆名下，松原已售 1 颗。未见控制台错误。源表导出与校验、逻辑类型、50 个文件的逻辑依赖边界、113 个工程脚本的 Creator 类型检查通过，`npm test` 548 项全部通过，无跳过。实际 Windows 运行验证范围见本页顶部。

### 2026 年 12 月 28 日 · 队员救援

Creator 3.8.8 本机试玩，分别载入临时队伍，不写玩家存档。12 月 28 日的镜片工房 Windows 包尚未包含救援更新。

- [松原工具店](route-rescue-stock.jpg)给温缆买再生丸，实际扣款 540G，余额 2,200G → 1,660G，余量 1 → 0。鸣沙两颗与两店独立库存由[商店测试](../../../client/tests/chapter-rescue-shops.test.cjs)覆盖。
- 在锈河荒野[野外选人](route-rescue-field.jpg)，X 取消再确认。温缆恢复 31 HP，解除携带。重新载入 1 HP、受酸蚀的温缆，步行遭遇拾铁巨蚁。全员防御，温缆在第 1 回合末倒地。第 2 回合[直接点击人像](route-rescue-battle.jpg)，温缆恢复 31 HP，第 3 回合主角下令后轮到温缆。两次试玩控制台均无错误。
- [野外救援](../../../client/tests/field-rescue.test.cjs)、[战斗救援和麻痹](../../../client/tests/battle-rescue.test.cjs)与[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)涵盖无空地、驾驶员、主角倒地、同回合补救与重复点击。键鼠在浏览器实测，手柄、手机触摸与竖屏使用模拟事件和视口。装备表二次导入稳定，源表、逻辑边界和 Creator 类型检查通过，测试 547 项全部通过。

### 2026 年 12 月 28 日 · 镜片工房、战斗道具与迷彩条

在 Creator 3.8.8 的本地试玩页，用临时队伍分段定位到各处，按键操作。没有覆盖玩家存档。各段之间直接载入测试位置，未从开局连续走完所有道路。

- 从试车场外场路标向北走四格，选「调查」[挖到戒指](route-optics-ring.jpg)，[手记](route-optics-list.jpg)标为已取。再在沉井水道[拾取太阳镜](route-optics-sun.jpg)。在[鸣沙柜台](route-optics-counter.jpg)用戒指换宝石镜，两片[组装激光炮500](route-optics-assemble.jpg)。测试金钱从 45,000G 降到 5,000G。换下弩后[瞄准拾铁巨蚁](route-optics-target.jpg)，这一击造成 500 点伤害。
- 锈河荒野[遭遇拾铁巨蚁](route-optics-items.jpg)。人物满血且步战，第一页无可用补给，打开道具后[自动选中第二页的钱包](route-optics-inventory.jpg)。[地图呼叫卫星](route-optics-satellite.jpg)造成 24 点伤害，用后地图仍在。另一次试验[选中火瓶](route-optics-burn.jpg)，先退回再确认，消耗一瓶，造成 28 点伤害。持续灼伤另用自动化测试验证。
- 给当前战车[贴迷彩条](route-optics-camo.jpg)，在可遇敌路段连续开 15 格，[剩余 49 步](route-optics-camo-remaining.jpg)，随机遇敌累计 7 格。
- 自动化测试涵盖[埋藏点可达性、六种配方与拆解](../../../client/tests/chapter-lens-workshop.test.cjs)、[攻击道具](../../../client/tests/offensive-items.test.cjs)和[分车记录迷彩步数](../../../client/tests/chapter-camouflage.test.cjs)。另核对 40,000G 组装两门炮、把一门交给机械师、两人装备后存档重载的结果。加入[音源校验](../../../client/tests/v1-cocos-port.test.cjs)和[清理保护测试](../../../client/tests/clean-validation.test.cjs)后，535 项全部通过，113 个工程脚本通过 Creator 类型检查，50 个纯逻辑文件通过依赖边界检查。

### 2026 年 12 月 28 日 · 调查、主炮弹仓和原声

Creator 3.8.8 内置浏览器，使用临时测试进度，保留原试玩页和存档。

- [面向旧木箱选调查](route-dig-investigate.jpg)，读[手绘图](route-dig-clue.jpg)。[向左经过锈河镇南门](route-dig-left-pass.jpg)时留在野外。回到出镇落脚点，向东四格、再向南四格，[在林边调查脚下](route-dig-forest.jpg)，[挖出登记](route-dig-register.jpg)后可以[在车旁乘降](route-dig-beside.jpg)。
- 在锈河战车装备柜台用临时的 500G 买下 [55炮](route-gear-55-compare.jpg)。旧 45炮与新炮均为 32 发，买完剩 280G。[手记分类](route-gear-index.jpg)收录 212 项，[55炮详情](route-gear-55-page.jpg)显示单体攻击 120、弹仓 32 发、重量 1600 kg、三镇售价 220G。
- 镇外遭遇拾铁巨蚁，[选择主炮](route-gear-55-battle.jpg)，按 Z 确认。该局伤害 120，战后新炮剩 31 发，库存里的 45炮仍有 32 发，奖金 12G，持有 292G。
- [原声音源和使用时机](../../../art/fc_combat/README.md#游戏中已接入的原声)。在引擎中观察播放器的曲目、播放状态和时间。按 V 下车后播放步行曲，再上车播放驾驶曲，战斗切到遇敌过场、战斗曲，结束后恢复驾驶曲。九个短音效都能加载并读到时长。没有录制系统扬声器输出。
- 最终预览 `c79456534423` 中，遇敌过场开始 1,631 毫秒后收到结束事件，1 毫秒后战斗曲开始。胜利提示播放了 2,459 毫秒，在此期间已可继续移动。收到胜利提示结束事件的同一毫秒恢复驾驶曲。柜台选中「购买并装备」并成交只调用一次取得物品音效。临时验收页已关闭。

### 2026 年 12 月 28 日 · 车队乘降、混编作战和领赏

用 Creator 3.8.8 内置浏览器的临时进度测试。松原镇到林带连续行驶，断桥货场和锈河公会分段放置。没有覆盖玩家的存档。[通缉金额和三镇换装预算](../../第一章赏金与三镇装备.md)

1. 松原镇车库外，按 Z → 3 查看[三人分车](route-convoy-plan.jpg)和[竖屏清单](route-convoy-tall.jpg)。选[温缆](route-convoy-driver.jpg)，卸下再装回[猎林步枪](route-convoy-gear.jpg)，攻击从 33 降至 17 再恢复到 33。[全员登车](route-ride-cars.jpg)，从东南口出镇后[全员下车](route-ride-leave.jpg)。单独指定温缆驾驶巡路车，按 V 让阿岚上归途，乔临步行。
2. 从镇外 (119, −50) 向南走五格遇敌。[横屏](route-convoy-wide.jpg)和[竖屏](route-convoy-column.jpg)的两只虫沿用同一图集，松针猎虫是绿色，酸囊杀人虫是黄褐色。阿岚用 76 重炮瞄准前者，温缆用 57 速射炮[指向后者](route-convoy-select.jpg)。在乔临的指令里[重选温缆](route-convoy-review.jpg)，撤回仍有 32 发。重选后打完，扣除租车分成实得 24G、29 经验。打开[上场战报](route-ride-report.jpg)翻页，[两车主炮](route-convoy-ammo.jpg)分别由 17 发减至 16 发、32 发减至 31 发。
3. 在临时进度中将拆桥行者恢复为已读未讨伐，设置遇敌距离和随机种子。把队伍放在断桥货场 (25, 14)，向东开一格进入[三对三战斗](route-convoy-freight.jpg)。先点拆桥行者，再让温缆选第一只巨蚁。撤回并改点[第二只巨蚁](route-convoy-ant.jpg)，目标从 1/2 变成 2/2。乔临组攻消灭巨蚁后，温缆自动转攻仍在场的拆桥行者。
4. 第三回合出现[拆桥重炮预警](route-convoy-warning.jpg)，乔临受 61 点伤害。第四回合退回阿岚的指令，选应急包，直接点[乔临的姓名](route-convoy-heal.jpg)，HP 从 27 恢复至 67。第六回合巡路车被重炮击中，SP 从 146 降到 90。第七回合[战斗胜利](route-convoy-complete.jpg)，扣除租车分成后实得 92G、135 经验。按 Z 回地图才登记待领。
5. 保留战后进度，把三人放到锈河公会 (5, 6) 步行。按 E、4 看到[待领 200,000G](route-convoy-guild.jpg)，按 Z [领取](route-convoy-paid.jpg)，余额从 156,910.9G 增至 356,910.9G。翻到末页再点同一张告示，出现[鸣沙旅店店主的近况](route-convoy-revisit.jpg)，余额不变。

乘降在 `bf2cef445caf` 和 `b7a385c39dc0` 检查，竖屏瞄准在 `a68e38b13814` 和 `60a2b796b2af` 检查，横屏站位和公会支付在 `d72e67245e5d` 复核。逻辑与 Creator 类型检查、分层检查、章节表校验、496 项自动测试通过。

### 2026 年 12 月 28 日 · 队员换装和车库改装

Creator 3.8.8 内置浏览器预览，沿用拆桥行者战后的临时进度。为单独检查交易，设置回潮堤站通关标记，直接放置队伍和车辆，再与店员、温缆和乔临交谈。以下操作没有覆盖玩家存档，未从开局连续跑完全程。

1. 在 `5f255771878f` 的松原装备店[选择温缆](route-crew-people.jpg)。[猎林步枪报价](route-crew-preview.jpg)为 620G，攻击 17 → 33。再用 420G 买铆钉皮甲，[防御 5 → 12](route-crew-fitted.jpg)。按 X 回到同一人，改选乔临买 780G 的散钉喷铳。
2. 车队包括归途、巡路车和工坊备车。[选中巡路车](route-crew-vehicles.jpg)，支付 1,780G [把 45 炮换成 57 速射炮](route-crew-cannon.jpg)，攻击 60 → 88。补装甲 81 SP、主炮弹 24 发，[合计 104.1G](route-crew-reload.jpg)。[补满后](route-crew-ready.jpg)卖掉巡路车货舱里的 45 炮，收入 50G，余额 157,188.9G。重载后归途仍有 143 SP 和 17 发，工坊备车仍有 45 SP 和 5 发。
3. 在 `8371794a94a7` [选择改装巡路车](route-crew-garage.jpg)。装甲已满，[弹仓和 S-E 座都会超载](route-crew-overweight.jpg)。先取消强化发动机，选中行和余额不变。重新确认后[承载提高至 5,200 kg](route-crew-boosted.jpg)，可以继续改装。三项改装后[重载再进店](route-crew-restored.jpg)，已开启的武器座不再列出。收购苇铃，经确认和命名后回到工坊。
4. 在 `a0fa9a35518d` 把临时余额设为 370.1G。先[强化发动机](route-crew-power-quote.jpg)花 160G，再[扩充特种弹仓](route-crew-rack-quote.jpg)花 120G。切换到 [390×844 查看 S-E 座报价](route-crew-portrait.jpg)，切回横屏，点按确认，支付 90G。重载后[余款仍为 0.1G](route-crew-change.jpg)，装甲 146/236 SP，主炮弹 32 发，无法重复购买武器座或透支改装。控制台未见警告或错误。

逻辑与 Creator 类型检查、逻辑分层检查、章节表校验通过，自动化测试 491 项通过。覆盖异地车、租车、满级、同伴旧装备归属、换乘、找零及读档。详见[赏金与装备对照](../../第一章赏金与三镇装备.md)。

### 2026 年 12 月 28 日 · 战后回镇补给

沿用拆桥行者战后的临时进度，直接把人物放到鸣沙车店、战车停到本镇。未覆盖玩家存档，未走城际路线。Creator 3.8.8 内置浏览器预览，先在 `e07fd383b708` 核对调量与竖屏操作，再在 `d13218c10b6c` 复核账单、提示音和解锁文案。

1. 「战车补给」选「装填主炮」，默认 4 发。PgDn 增加 10 发，左键减 1 发，[13 发合计 52G](route-supply-quantity.jpg)。1280×720 切换到 [390×844](route-supply-tall.jpg)，数量保留。点「加」后报价 56G，点「取消」回到原清单第 4 行。余额 161,123G、弹仓 17 发、指令序号 214 均未改变。
2. [补装甲和弹药](route-supply-summary.jpg)列出装甲 143 → 344、主炮弹 17 → 32，共 80.1G。[竖屏账单](route-supply-bill.jpg)和操作框分开显示，人物和店员仍可见。按 Z 成交，[余额 161,042.9G](route-supply-done.jpg)。再按一次 Z，指令序号保持 215。最终版记录了音效播放接口调用，第一次为补给音，第二次为不可操作提示音，各一次。
3. 特种弹仓保持空置。翻到第二页，选择[最多 4 发破片弹](route-supply-shell.jpg)，按左减至 3 发再确认，支付 48G。特种弹仓还可装 1 发，普通弹仓保持 32 发。回到购买页，[105 贯穿炮的到货条件](route-supply-store.jpg)只显示一次。
4. 类型检查、章节导出校验、逻辑分层和全部 487 项自动测试通过。[车店测试](../../../client/tests/chapter-equipment.test.cjs)覆盖分项低余额、过期数量、异地停车、S-E、特殊弹种和读档。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)覆盖数量快捷键、手柄、触控、换方向和连续确认。

### 2026 年 12 月 28 日 · 赏金与三镇换装

[17 张通缉令、出处和换装预算](../../第一章赏金与三镇装备.md)。下文更早的走查保留了当时的金额和画面，当前价格以新表为准。Creator 3.8.8 运行在内置浏览器，横屏 1280×720，另用 390×844 检查触控。测试用临时进度切换到各处柜台与猎区，没有覆盖玩家存档，没有逐格跑完城际路线。

1. 版本 `6a22b764c276`。从零余额开始，在公会交付[路钉群主的战果](route-pay-board.jpg)，[领取 3,000G](route-pay-receipt.jpg)。到[松原装备店](route-pay-pine.jpg)买猎林步枪和铆钉皮甲后剩 1,960G。在[战车店](route-pay-cannon.jpg)买 57 速射炮，确认卸 23 SP 后[余款 180G](route-pay-fitted.jpg)，装甲 97/97，余弹 32 发。
2. 另用一份[待领进度](route-pay-max.jpg)核对大额入账。在[鸣沙车店](route-pay-dune.jpg)先买沙海涡轮机，再装 76 重炮、双联机炮和测距 C 装置。合计 39,000G，余额 161,000G，装甲上限 344。进度未解锁的 105 贯穿炮显示为灰色。
3. 用这套配装补满装甲，另设为尚未击破目标的临时战斗进度。在[断桥货场](route-pay-fight.jpg)对拆桥行者和两只拾铁巨蚁连续使用主炮。调整前[14 回合胜利](route-pay-victory.jpg)。最终版 `8795faf2019a` 在相同位置和随机数下[15 回合胜利](route-pay-tuned.jpg)，剩 143 SP 和 17 发，战斗所得 123G。保留战果返回公会，点[竖屏通缉令的领取赏金](route-pay-tall.jpg)，余额从 161,123G 增到 361,123G，办事员确认结案。
4. 最终版通过逻辑与 Creator 类型检查、逻辑分层检查、章节导出校验和 483 项自动测试。其中[连续消费测试](../../../client/tests/v1-field-bounties.test.cjs)用同一份零余额进度完成旧路两单，在松原升级，取绞管炮车赏金，去鸣沙升级，再讨伐拆桥行者。该测试把各猎区的起点设为满弹满装甲，未扣途中费用。

**单人配装对照**　用 16 张野外通缉、4 套配装、12 组战斗随机数共运行 768 场。每场从满额装甲、弹药或生命开始，按敌方顺序只打普通攻击，不防御、不用道具，32 回合内未取胜或主炮损坏无法继续都算未赢。战斗随机种子取 `(i * 2654435761) >>> 0`，i 为 1 至 12。以下是固定条件下的胜场数，不能用作正常游玩的胜率预测。

| 目标 | 初始 45 炮 | 松原 57 速射炮 | 鸣沙 76 重炮 | 105 贯穿炮 |
| --- | ---: | ---: | ---: | ---: |
| 铁背蜗 | 12 | 12 | 12 | 12 |
| 芦潮响螺，步战 | 0 | 10 | 12 | 12 |
| 盐背穴虫 | 0 | 12 | 12 | 12 |
| 裂轨校验车 | 0 | 12 | 12 | 12 |
| 拦路税炮 | 0 | 4 | 12 | 12 |
| 拆桥行者 | 0 | 5 | 12 | 12 |

车战沿用第一辆车的底盘，发动机依次为旧式、林场、沙海和双涡轮，C 装置依次为基础、林巡、测距、测距，均未装副炮。芦潮响螺使用各镇单体武器、衣甲和头盔，最后一档保留鸣沙的风砂面盔。

### 2026 年 12 月 28 日 · 从第一条口信找到通缉令

Creator 3.8.8 本地试玩 `15a9279bcb64`，内置浏览器 1280×720。用两份临时进度分别核对初次打听和到达公会后的操作。两地之间的路程没有逐格跑完。

1. 在断桥货场 (25,14) 朝东按 E。阿岚问护栏上的擦痕是谁留下的。[鸣沙旅店店主](route-rumor-reply.jpg)说起拆桥行者，提醒先去锈河公会看榜。按 M，[黄线经过北便桥](route-rumor-map.jpg)，显示驾车 43 格到西侧出口。
2. 点「记住看榜路线」，按 X 回到店主原话，按 Z 结束对话，再按 Z 查看[探索菜单](route-rumor-trail.jpg)。指令序号一直是 189，未把通缉令改成已读。
3. 在锈河公会以相同的看榜目标读入临时进度。(5,6) 朝北交谈，选「野外通缉」，直接看到[第 4 页的拆桥行者](route-rumor-poster.jpg)。赏金 460 G，随行两只拾铁巨蚁，状态「未读」。
4. 按 Z 看榜。到[店主的追查口信](route-rumor-hunt.jpg)时按钮改为「猎区路线」。按 M 显示向南步行 2 格回锈河镇。按 X、Z 回到同一张通缉令，选项改为「查阅线索」。控制台无警告或错误。

16 位报信人所在地点的第一段路线和公会柜台站位都通过了自动化检查。逻辑与 Creator 类型检查、逻辑分层、章节表校验和 479 项测试通过。

### 2026 年 12 月 28 日 · 满载换装和旧车超载

在内置浏览器用 Creator 3.8.8 本地试玩 `ff2649b59d43`。两份临时进度都从断桥货场 (25,14) 朝东出发，没有写入玩家存档。

- **从背包取出副炮**　开局战车有 120 SP、32 发主炮弹和 80 G。按 I 选择 20mm 机关炮，弹出[卸甲确认](armor-confirm.jpg)，默认停在「取消」。按 Z 回到刚才的装备，指令序号仍为 188，物品、金钱、装甲和炮弹都没变。再按 Z，切换到 [390×844](armor-portrait.jpg)，点第一行。指令序号变为 189，副炮就位，装甲 110/110，仍有 32 发和 80 G。关掉菜单向东，战车正常行至 (26,14)。
- **车上已有副炮**　用已有副炮和 120 SP 的旧进度按右，地图上出现[超载 100 kg 的提示](armor-blocked.jpg)。按 I、Z，选「卸下 10 SP」并确认。回到地图再按右，在 (26,14) [遇到拆桥行者](armor-battle.jpg)。有 110 SP、32 发主炮弹、4 发特殊弹，副炮可以使用。
- **验证**　控制台无警告和错误。逻辑与 Creator 类型检查、分层检查、章节表校验和 477 项测试通过。自动化用例另测了战利品、背包物品页、商店、重复按键、取消返回、较小弹仓和过期确认。

### 2026 年 12 月 28 日 · 瞄准换弹和长按快进

在 Creator 3.8.8 的内置浏览器里使用临时进度，从断桥货场 (25,14) 向东开一格，遇到拆桥行者和两只拾铁巨蚁。战车装 20mm 机关炮、32 发普通弹、1 发破片弹、1 发安眠雾弹和 2 发钻壳弹。加装副炮后满载 120 SP 超重，本次以 50 SP 出发。未改动玩家的存档。

- **瞄准和撤回**　版本 `65f12526606c`。选主炮，再按下和右，瞄准第 2 只巨蚁。按 PgDn 换[副炮](weapons-secondary.jpg)。点击破片弹后，[横屏](weapons-group.jpg)和[竖屏](weapons-group-tall.jpg)都出现两个箭头。点安眠雾弹后打开「敌情」，仍是 2/2。按 X 从敌情回到瞄准，再按两次 X，依次回到「安眠雾弹」和「炮弹」。期间指令序号停在 189。另行确认发射雾弹后，战报显示攻击第 2 只，未命中，只消耗了雾弹。
- **横竖屏文字**　首轮横屏检查发现安眠雾弹说明最后一行被截断。版本 `091b268161b9` 把编号、目标类型和附加效果放在同一行，[1280×720](weapons-drowse.jpg)和[390×844](weapons-drowse-tall.jpg)都能读到完整说明。
- **连续八回合**　修正后的预览中按住 Z 约 1.7 秒，[首回合用破片弹快进](weapons-accelerated.jpg)，两只巨蚁各结算一次，破片弹扣 1，普通弹仍为 32。第二回合按住约 0.43 秒再松开，提示和演出恢复原速。第三回合改用[钻壳弹](weapons-bore.jpg)，按住屏幕上的「继续」，打出 45 伤害，承受重炮 21 伤害。第四回合用完钻壳弹，下一回合光标回到主炮。第八回合[战斗结算](weapons-result.jpg)，战车剩 8 SP、27 发普通弹和 1 发安眠雾弹。指令序号 197，按 Z 后变为 198，回到货场，赏金待领。
- **检查**　浏览器控制台没有警告或错误。逻辑和 Creator 类型检查、分层检查、章节表校验及 474 项测试通过。手柄使用事件模拟，尚未用实体手柄验证。

### 2026 年 12 月 28 日 · 从报信人的回答找到猎区

在内置浏览器使用 Creator 3.8.8 预览 `9603c5a1b07b` 走查。修正目标名称后，用 `44feaa129976` 复测地图。各场景使用内存临时进度，不写入玩家档案。

- **东桥头**　在 (25,14) 朝东按 E，调查桥板上的窟窿。按 Z 听阿岚发问，再听[鸣沙旅店店主回答](hunt-call.jpg)。按 M 查看[拆桥行者的搜寻范围](hunt-call-map.jpg)，按空格后向右一格，光标移到 (27,14)，地形旁显示「猎区」。退出看图，再按 X 回到店主同一句回答。结束通话后打开[探索菜单](hunt-inside.jpg)，当前提示变成「已进猎区　走动搜寻」。
- **回潮堤站**　从 (13,1) 查拒水旧泵，[驾车 14 格](hunt-pump-drive.jpg)，按 V 下车后[步行 5 格](hunt-pump-walk.jpg)。连续向南走一格，转向东走到 (16,2)，菜单显示「步行1格　向东」。再走一格[进入猎区](hunt-pump-entry.jpg)。另从同一起点查芦潮响螺，[390×844 竖屏](route-hunt-reeds-tall.jpg)提示「下车步行21格　先向南8格」。
- **锈河大地图**　在镇外 (68,51) 查看[旧路荒地的路钉群主](hunt-old-road.jpg)。8 倍地图同时容纳出发点、过桥的黄线和橙点范围，路线止于能遇敌的边缘格。
- **回归**　16 项野外通缉分别检查步行和驾车，六处电台走实际调查指令。两项界面测试发现橙点说明遮掉了原有地名和目标名称，修正并加强断言后，全套 469 项通过。两次预览均未见控制台警告或错误。

### 2026 年 12 月 28 日 · 读档后从探索菜单接着追查

在内置浏览器使用 Creator 3.8.8 预览 `f9eae01030fa`。本次从游戏界面选择路线，用游戏的档案读写函数在内存中往返，不改动玩家的两栏记录。西口、东桥头和交战后回公会分别设临时起点。东桥头至讨伐结算、柜台至走出公会均为连续操作。

- **货场西口**　打开「手记 → 赏金追踪 → 拆桥行者 → 定位猎区」，点「记住赏金路线」。早期试跑时指路窗盖住了车。调整后在 (1,17) 打开[横屏菜单](trail-gate.jpg)，指路窗避到车身下方。[390×844](trail-gate-tall.jpg) 中，指路窗在左上，右下显示队伍。点指路窗打开地图，X 回到「地图」一格。指令序号保持 188。
- **读回位置**　向东开一格，从 43 格、先向东 18 格变为 42 格、先向东 17 格。用 M 对照全图，退出后重新读回这份进度，菜单仍显示 42 格，指令序号 189。存入的是通缉编号和去猎区或找人的选择，路程按当前地图重算。
- **击破和领赏**　在 (25,14) 看到[朝东调查](trail-at-radio.jpg)，东行遇到拆桥行者和两只拾铁巨蚁。8 回合打完，主炮 32→24 发，战车 99 SP。回图按 Z 提示[领赏，驾车 44 格，先向西 2 格](trail-victory.jpg)。把这份战后进度的主角放到[公会柜台前](trail-guild.jpg)，按 Z 交谈并领取 460G，持有 203G→663G，回到原菜单后[追踪消失](trail-paid.jpg)。
- **结案后找人**　选「找报信人 → 记住找人路线」，重新读取后[先向南走两格](trail-contact.jpg)。经公会出口进入锈河镇 (29,13)，再次开菜单，[横屏](trail-town.jpg)和[竖屏](trail-town-tall.jpg)均显示去找鸣沙旅店店主，步行 21 格，先向西 7 格。
- **验证范围**　内置浏览器控制台未见错误或警告。模拟存储验证两栏档案、备份、读档失败保留原路线、旧档和无效目标的兼容性。自动检查覆盖铆牙及 16 项野外通缉、五种尺寸下的人物和车辆避让，完整测试 467 项通过。逻辑和 Creator 类型检查、逻辑分层、章节表校验通过。没有重新构建 Windows 客户端。

### 2026 年 12 月 28 日 · 东桥头的四次调查和战斗通话

Creator 3.8.8 本地试玩 `5d80557739d2`。在内置浏览器里从调查到战斗结算，再到战后通话，用同一份临时进度连续操作。初访、回公会和结案后重访分别设置起点，未跑完整段大地图往返，未写入玩家档案。

1. [未看榜](intel-radio-rumor.jpg)时，东桥头护栏已磨到铁芯，通话不会开通追查。看榜后从 (25,14) 向东按 E，调查[木屑还在往下落的桥板](intel-radio-track.jpg)，听[鸣沙旅店店主](intel-radio-reply.jpg)说先扣甲、再钉腿。
2. 结束通话，东行一格遇敌，按 M 先显示[通话 3/4](intel-radio-fight.jpg)。[竖屏 390×844](intel-radio-tall.jpg)能同时读完问答。前两回合开炮，第三回合看到预警后防御，重炮打掉 8 SP。共 10 回合，开炮 9 次，剩 23 发。战斗[获得 123G 和 135 经验](intel-radio-win.jpg)，持有 203G。
3. 回到 (26,14) 按 E，看到[钉在桥板里的断腿](intel-radio-pending.jpg)。报捷后按 M，[返程路线](intel-radio-return.jpg)向西两格再绕北便桥，驾车 44 格到出口。
4. 将临时进度移到锈河公会 (5,6)，按 E、4、Z 提交[拆桥行者的战果](intel-radio-notice.jpg)，持有金钱从 203G 增至 663G。「查看近况」能读到[店主的回信](intel-radio-letter.jpg)，金钱不变。带这份结案进度步行重访东桥头，桥板上写着[北边过桥](intel-radio-after.jpg)。
5. 浏览器控制台未见错误或警告。章节表导出和校验、两套类型检查、逻辑分层检查及 464 项测试通过。测试覆盖六处路牌四个阶段、车上和步行调查、看榜和电台各自生效、读档保留已接通的提醒、相邻猎区不互相解锁。未接实体手柄。

### 2026 年 12 月 28 日 · 在战场上核对报信人的口信

Creator 3.8.8 本地试玩 `f0844be56aff`，从临时进度的断桥货场 (25,14) 往东走，遇到拆桥行者和两只拾铁巨蚁。没有写入玩家档案。

- 开场按 M 读[鸣沙旅店店主的口信](intel-witness.jpg)，按 Z 查[钻壳弹余量](intel-shell.jpg)。主炮普通弹 32 发、钻壳弹 0 发，分别显示。选中第二只巨蚁后打开敌情，点战场上的拆桥行者，再按 M 返回，仍瞄准巨蚁 2/2。
- 防御两回合，看到[打下支腿和重炮预警](intel-windup.jpg)。第三次防御后[拆桥重炮打掉 10 SP](intel-history.jpg)。切到 390×844 的[三次行动记录](intel-history-tall.jpg)，点「下页」可读完[同一句口信](intel-witness-tall.jpg)。
- 回到横屏，再瞄准第二只巨蚁。按 M、上、X 后，指令序号保持 192，仍有 32 发。确认开火才变为 193 和 31 发。第二只巨蚁倒下，[第一只巨蚁的记录](intel-survivor.jpg)保留第 2 到 4 回合的啃咬。开启自动行动后立即按 M，退出敌情后仍为手动，指令序号保持 193。
- 浏览器控制台无警告或错误。逻辑和 Creator 类型检查、逻辑分层、章节表校验及 463 项测试通过。测试覆盖十六项野外通缉的口信、特种弹、损坏主炮、同名敌人、队友已选指令及自动行动。键盘和点按在预览里操作，未接实体手柄。

### 2026 年 12 月 28 日 · 听完情报看路线、找回战车

使用已运行的 Creator 3.8.8 浏览器预览，在临时进度里分别检查追查和待领奖状态。没有写入玩家存档。角色、车辆和地图均使用项目现有素材。

- **锈河镇外乘降**　在 (68,51) 按 V [下车](ride-dismount.jpg)，人和车仍占同一个格子。向东走一格再按两次 Z 上车，角色朝西接近车身，驾驶朝向保留向东。60 帧预览下观察到镜头用 8 帧移过一格。下车后立刻按 Z，九格菜单立即响应。
- **步行找车**　在 (71,51) 选「乘降」，[地图提示向西两格](ride-locate.jpg)。按 X 回到乘降，退出菜单后照提示走到 (69,51)，确认可以上车。另从[断桥货场西口](ride-freight.jpg)步行返回大地图 (147,81)，再次找车显示到 (68,52) 的 108 格路线，先向北一格。[横屏](ride-return.jpg)和[竖屏](ride-return-tall.jpg)均能看到两端。长路线只核对了指示和出口，没有手走全部 108 格。
- **工具店打听消息**　在松原工具店 (3,4) 朝北交谈，选「打听消息 → 追查 · 油皮甲螺」。[听到回答](ride-witness.jpg)后按 M，[地图显示向南步行三格出店](ride-witness-route.jpg)。点「记住赏金路线」，X 回到同一句，Z 返回原话题，指令序号保持 189。
- **路牌通话**　在废油分离场 (6,10) 朝北调查。待领奖时，[西罐区通话](ride-radio.jpg)下方显示「领奖路线」。在 [390×844 的对话](ride-radio-tall.jpg)上点按该按钮，显示[驾车 21 格回到出口](ride-payout-tall.jpg)，先向南九格。返回后仍停在第三页，结束通话时没有自动领钱。
- **通话后遇敌**　最终预览 `056db3036d2c` 中，追查时读到[缩壳、喷酸和撞击的提醒](ride-warning.jpg)，M 打开猎区路线，再按 M 回到同一句。Z 结束，南行再折返，在 (6,13) [遇到拾铁巨蚁和锅壳蜗牛](ride-after-call.jpg)。两发主炮结束普通遭遇，回到同一格后[按 V 下车再按 Z 开菜单](ride-field-again.jpg)，车内余弹 30/32，人物 HP 80/80，战车 SP 120/120。该次预览控制台无警告或错误。
- **自动检查**　16 项通缉的四阶段口信和六部电台的四阶段回答逐一核对任务编号。验证键盘 M、模拟手柄 Start 和触摸开图，返回对话后保留页码和原话题。跨地图找车绕开限车出口，找车不替换已记住的任务。逻辑与 Creator 类型检查、逻辑分层、章节表和完整测试 459 项均通过。

### 2026 年 12 月 28 日 · 从通缉令找到报信人和猎区

只使用已运行的 Creator 3.8.8 浏览器预览。主角、车辆、地形、头像均沿用项目资源。用临时进度安排各段起点，实际操作和过门过程通过游戏输入完成，没有写入玩家档案。

- 预览 `026bf53f8bf8` 中，在大地图 (102,41) 打开油皮甲螺的入口地图，点击「记住赏金路线」。向北驶入废油分离场后按 M，黄线从场内 (16,21) 改画到[西罐区路牌前](route-oil-enter.jpg)，全程驾车 21 格，先向西 9 格。
- 在场内选「找报信人」，用方向键和 Z 记住找人路线。掉头开回大地图，再按 M 查看[前往松原镇的路线](route-pine-road.jpg)。路线从 (102,41) 到 (121,-51)，目标落在可驶入的城门触发格。点「取消追踪」后再次看图恢复普通全图。另用店内临时进度核对[松原工具店柜台前的站位](route-shop.jpg)。在 (3,6) 下车，向北走两格，朝北按 E 可进入「打听消息」。
- [断桥货场横屏](route-bridge.jpg)和[390×844 竖屏](route-bridge-tall.jpg)都能看到完整路线。西口到东桥头路牌前共 43 格，走北便桥。方向箭头停在 (25,14)，朝东调查。路线只显示当前一段，人物、战车和遇敌仍按正常规则行动。
- 预览 `2ee07136fc94` 中，在[西罐区近距离追踪](route-oil-short.jpg)后开车遇敌，五回合击败油皮甲螺，主炮 32→27 发。按 Z 结束结算，按 M 显示[返回锈河地区的 20 格路线](route-oil-return.jpg)，猎区不再标成强敌。用同一份战后进度把起点设到[公会柜台前](route-guild.jpg)，重新记住赏金路线，按 E 交谈领赏，金钱 119G→329G，追踪随之清除。
- 最终预览 `aec717da23e3` 中，回潮堤站 (13,8) 保留拒水旧泵的路线后使用物资探针。[探针结果](route-probe.jpg)单独显示埋藏物资 (13,9)。退出后再按 M，[拒水旧泵的猎区](route-after-probe.jpg)仍在 (20,6)，步行 9 格。打开地图和退出时指令序号都为 189，未再次扫描。浏览器没有控制台警告和错误。
- 路线按地图碰撞、角色占位、传送门触发范围、战车占地和封锁条件计算。自动化检查逐一走查 16 位报信人的终点交谈、找人和领奖的不同目的地、地图缩放和平移、取消、读档和物资探针独立定位。逻辑与 Creator 类型检查、逻辑分层、章节表校验通过。完整测试 454 项通过。

### 2026 年 12 月 28 日 · 当面打听赏金线索

内置浏览器中的 Creator 预览 `a394d33f0a46`。用四份临时进度在松原工具店 (3,4) 朝北交谈，选择「打听消息」。16 位报信人的位置见[游玩说明](../../第一章游玩说明.md)。手记、告示和公会保留简短口信，六处猎区路牌有各自的现场通话。

| 油皮甲螺的进度 | 实际对话 |
| --- | --- |
| 打听 | 阿岚询问进货是否顺利，[店员提到沾油的货单和锈河公会](witness-oil-rumor.jpg)。 |
| 追查 | [阿岚问方向和辨认方法](witness-oil-question.jpg)，[店员说起西罐区路牌和泡坏的扳手](witness-oil-answer.jpg)。在 [390×844 竖屏](witness-oil-tall.jpg)点「继续」也能看到完整回答。 |
| 报捷 | 主角说罐底清了，[店员提醒去公会交战果](witness-oil-pending.jpg)。 |
| 近况 | [店员讲起换过的货单和找回的旧油](witness-oil-claimed.jpg)。 |

所有阶段均显示存档中的主角名。追查时读完两句或在第一句按 X 都返回「追查 · 油皮甲螺」，光标保持在第二项，指令序号保持 189。退出后可继续走动。临时页没有控制台警告和错误，检查结束后已恢复设计分辨率并关闭。

章节表重新导出后一致性校验通过，逻辑和 Creator 类型检查、逻辑分层检查通过。完整测试 446 项通过。自动化测试逐一核对了 16 位报信人的 64 组问答、柜台话题入口、姓名和头像，检查阅读对话前后存档快照一致。

### 2026 年 12 月 28 日 · 战斗预警与通缉辨认

在 Creator 3.8.8 的内置浏览器预览中用临时进度测试。16 只野外通缉怪沿用项目图集，公会和战场共用同一套配色。战场按体型调整显示大小和点选范围。

- 预览 `2ab514ec91f0` 中，[公会的拒水旧泵通缉令](alert-pump-guild.jpg)写着赏金 250G、随行的断管生物炮和报信人。第二回合[两只敌人同时瞄准](alert-pump-pair.jpg)，选敌栏只在拒水旧泵一行标出「通缉」。点击蓝色炮口只提交一次攻击，主炮 32→31 发，战报显示攻击拒水旧泵未命中。两敌依次使出碎渣压喷和断管炮击，分别造成 9 点、3 点伤害，下一轮两条预警都已消失。[390×844 竖屏](alert-pump-tall.jpg)分两行显示招式。
- [拆桥行者与拾铁巨蚁](alert-walker.jpg)一战中，连续防御两回合，第三回合「拆桥重炮」预警亮起。按上下选敌群，再用左右指向巨蚁 2/2。橙色叹号仍跟随拆桥行者，切换目标不扣弹。
- 预览 `eb3789bc41e7` 中，[油皮甲螺收壳后](alert-oil.jpg)，在[选择目标](alert-target.jpg)和[竖屏确认防御](alert-defense-tall.jpg)时都能看到废酸喷雾预警。确认防御后只推进一回合，剩余主炮弹仍为 31 发。
- 逻辑与 Creator 类型检查通过，完整测试 445 项通过。自动化用例检查六只新通缉怪的预警与实际招式、同类敌人的编号、守门机蓄力和中断、跳过演出、战斗结束、通缉标记与触控范围。

### 2026 年 12 月 28 日 · 猎区通话与行进音效

在内置浏览器中打开 Creator 3.8.8 本机预览，用临时进度检查操作、对话和声音。测试过程中没有覆盖玩家的档案和偏好，没有打开原生测试程序。

- [模式菜单](travel-sound-settings.jpg) 的第六项为「脚步与履带声」，可在轻声、标准和关闭之间切换。预览 `aaab928fe41e` 在沉井水道从 (14,21) 走到 (14,18)，记录了三步，两次间隔都是 200 毫秒，原地朝右转未触发脚步。在废油分离场从 (16,21) 开到 (16,16)，记录了五次履带声，间隔 133 至 134 毫秒。
- [油皮甲螺的废酸喷雾](travel-acid-battle.jpg) 在第二回合喷出。Web Audio 记录到喷雾和弹开两段样本的起点相距 300 毫秒。回公会领赏只响一次，119G 变成 329G，再读[店员的结案口信](travel-guild-aftermath.jpg)仍为 329G。试玩关闭了背景音乐，系统音量保持不变。
- [短音效试听](travel-feedback.wav) 是用本项目 10 个短样本排成的 5.35 秒演示，非扬声器录音。依次是标准音量的徒步与驾驶、瞄准、喷雾、弹开、装甲受损、车体被击穿和领赏。用 `node tools/build-interface-sounds.cjs --check` 可核对全部 19 个界面与机械短音效。
- 三个猎场各有两处可通话的路牌。按 E 或进入「调查」，依次看到现场描述、[主角发问](radio-oil-question.jpg)和[报信人回应](radio-oil-answer.jpg)。同一目标只看自己的战果和登记记录。[北闸初访](radio-north-rumor.jpg)会提示去公会看榜。[东桥头待领赏](radio-bridge-pending.jpg)会提醒绕北便桥，[结案后](radio-bridge-claimed.jpg)能打听旅店客人的去向。

预览 `6bddcd509a4b` 中，每个猎区路牌都用步行与驾驶各检查一次，共 12 次。再用 390×844 预设点击[南浅滩的通话窗口](radio-shallows-tall.jpg)，检查头像、文字和触控翻页。横屏按 Creator 缩放后的实际字宽预留断行空间。恢复设计分辨率后重新加载并返回标题。逻辑与 Creator 类型检查、分层、章节表、TMJ 校验通过，完整测试 441 项通过。自动化用例覆盖六处通话的四个阶段、两种移动方式，以及金币已满时保留赏金。

### 2026 年 12 月 28 日 · 通缉令、战果与返程

使用 Creator 3.8.8 本地预览和内置浏览器。用临时进度安排不同的接榜和结案状态，固定随机数来复现遇敌。未写入玩家档案，未启动 Windows 原生程序。截图来自运行中的预览。

| 界面 | 实测结果 |
| --- | --- |
| [横屏通缉榜](guild-wanted-wide.jpg) | 选中拆桥行者，显示与战斗一致的怪物图片和色调，赏金 460G、拾铁巨蚁 ×2、断桥货场东桥头和鸣沙旅店店主。上下跨页会换图。 |
| [竖屏通缉榜](guild-wanted-tall.jpg) | 在 390×844 预设中，上方为画像和线索，下方为名单。点击绞管炮车的领取操作后，329G 变为 594G，查阅砂舟的近况后仍为 594G。 |
| [战斗结算](guild-wanted-result.jpg) | 油皮甲螺倒下后，右上显示 210G，战斗直接获得 39G。等待超过普通战斗的自动回图时长后画面仍停留。按 Z 回地图时战果转为待领。 |
| [柜台路线](guild-claim-map.jpg) | 手记在断桥货场标记向西的出口 (0,16)，在大地图标记锈河镇 (65,51)，在镇上标记赏金猎人中心 (29,12)。进屋后可以分别定位领赏柜台 (5,6) 和公会办事员 (5,4)。 |
| [结案后的口信](guild-after-claim.jpg) | 从 (5,7) 向北走一格，在柜台领取 210G 后，余额从 119G 变成 329G。再次翻到第四页用 Z 听松原工具店店员的近况，指令序号保持 198，余额保持 329G。 |

版本 `45dce3276872` 检查横竖屏、战斗结算和各段路线。旧路荒地同时追查路钉群主和三足信号车时，两项共用 (28,50) 的猎区标记。版本 `8648bf1c51aa` 修正领赏标记并走到柜台验证。逻辑和 Creator 类型检查、分层检查、章节表校验和 433 项测试通过。

### 2026 年 12 月 28 日 · 三处猎区、野外通缉与目击者口信

在 Creator 3.8.8 的本机预览中用内置浏览器验证。临时进度用于放置车队、设置追查状态和固定遇敌随机数，未写入玩家存档。三处地图的入口、目标与赏金见[赏金与车队](../../第一章游玩说明.md#赏金与车队)。

- 在锈河公会看过油皮甲螺的通缉，从手记定位大地图入口 (102,40)。驶入废油分离场后，手记改为定位西罐区路牌 (6,9)。入口导向牌分别显示油皮甲螺「追查中」和绞管炮车「未看榜」的口信。
- 版本 `10739277d7a4` 用六个猎区的临时进度逐一走动触发战斗，确认目标名称、通缉金额与护卫数量。绞管炮车带一只拾铁巨蚁，拆桥行者带两只。390×844 竖屏下三名敌人、通缉金额、队伍和指令分区可见。六只目标沿用已有怪物图像，调整配色、尺寸和出招顺序。
- 主炮打倒油皮甲螺后，战斗结算 39G，持有金钱 119G，战果待领取。带着该战果回公会领取 210G 后持有 329G。手记与松原工具店的「打听消息 → 近况 · 油皮甲螺」都显示店员更换黑油货单的后续。
- 版本 `f8390a37d7b0` 复查了公会的黄护栏指引和店员的扳手口信。驾驶战车从沉井水道 (6,14) 过西桥到 (6,7)。断桥货场的车停在南桥 (21,15)，不能跨入缺口 (22,15)，经北桥从 (20,6) 驶到东岸 (25,6)。同时保留待领、追查、已领的委托，待领排在前面。手记能定位「东桥头 · 拆桥行者」，返回后还能查看鸣沙旅店店主的绕路口信。
- 三个 TMJ 与拼图脚本一致。章节表导出与校验、地图导出、逻辑类型与依赖边界、Creator 类型检查均通过，完整测试 430 项通过。包含十六名报信人四种进度、六项新通缉战斗结算、存读档防重复领奖、步行与驾驶进出三图、手记往返等用例。

### 2026 年 12 月 28 日 · 战斗按住与松开

按住主炮后用键盘进入目标选择，再松开手指。版本 `f3ab894866da` 会额外开火，指令序号从 188 变为 189，余弹从 11 降到 10。修正后版本 `d33f353df461` 仍停在选择目标，序号 188、余弹 11。长竖屏的单人指令窗也改为与队伍窗上下排列。

### 2026 年 12 月 28 日 · 背包、转交、换装与小窗口试玩

使用 Creator 3.8.8 的本机预览和内置浏览器，从回收场首战后的临时进度开始。换装、满仓及双探针用例额外配置了物品和两名临时队员。未写入玩家存档，未构建或启动 Windows 原生程序。

- 版本 `003c125ccef1` 中，按 Z、6 进入「道具」，从「查看背包」进入阿岚的库存。三份应急包显示为一行。满血时默认选「返回」，选丢弃后默认选「取消」。退回后仍选中该物品，指令序号保持 186。两次分别使用一份装甲补充包，归途的 SP 从 20 到 55，再到 90。
- 版本 `793b2a112f10` 中，旧式发动机和「旧式发动机 +2 ×2」分列。装上一台 +2 后，承载从 3650 增至 5650 kg，余重从 1000 增至 3000 kg，装甲上限从 120 增至 320。原装发动机回到库存。切到第二页查看检修帽，按 X 仍停在检修帽上。
- 390×844 下，乔临已有 8 份应急包，不能再接收。交给温缆一份，阿岚还剩两份。再交给温缆旧式卡宾枪，打开温缆的库存进行装备和治疗。温缆 HP 从 20 到 60，阿岚仍为 80，个人武器未变。版本 `44eef97c3506` 中双方各持一支探针，只有阿岚可探测。下车后使用领航器会提示先驾驶归途。
- 原先 1110 像素宽的内置浏览器会裁去设计画面左右各 85 像素。版本 `f3ab894866da` 的本地试玩页在工具栏下等比缩至 1110×624，实点最右侧「指令」可打开探索菜单。960×540 窗口下实际画布为 871×490。在回收场从 (60, 30) 向右转身再走一格，遇到断管生物炮。点主炮选敌，切到竖屏，再把浏览器放大至能容纳 390×844。点左下「返回」，序号仍为 188，余弹 11 发。
- 恢复设计分辨率和小窗口后，点主炮再点敌人，序号增至 189，余弹 10 发。战后回到探索，打开阿岚的库存，原有三份应急包与一份掉落合并成「应急包 ×4」。已恢复浏览器原始大小。最终版本反复调整窗口、切换设备及局部截屏均未见控制台警告或错误。普通 Creator 入口沿用原有尺寸策略。
- [界面回归](../../../client/tests/v1-cocos-ui.test.cjs)与[预览模板测试](../../../client/tests/creator-browser-preview.test.cjs)均通过。全套 424 项测试通过，另通过 111 个 Creator 脚本的类型检查、逻辑类型检查、48 个逻辑文件的依赖边界检查及第一章源表核对。

### 2026 年 12 月 28 日 · 自动指令接管与战后按键

在 Creator 3.8.8 内置浏览器预览中，从回收场 (60, 30) 向右遇到断管生物炮。仅使用临时进度。没有写入玩家档案或更改玩家设置，没有构建或启动原生程序。

- 版本 `d77d3a917336` 中，打开「辅助 → 演出设置 → 自动指令」，随即手动选择主炮。停在目标页后按 X 取消，指令序号从 188 增至 189，主炮从 11 发减到 10 发，敌人被击倒。
- 版本 `753e1cfafa64` 会在开火前显示「自动　阿岚　主炮 → 断管生物炮　余弹 11 → 10 发」。重走相同操作，序号保持 188，主炮仍有 11 发。按住屏幕上的主炮约 934 毫秒再松开，同样能安全取消。
- 临时加入温缆和乔临。阿岚排好主炮后，温缆预告「应急包 → 温缆　HP 20 → 60」，战场上的绿色箭头指向温缆。此时按 X 或点「停止自动」，阿岚的指令保留。再次按 X 才撤回阿岚的指令，温缆的应急包仍在。390×844 竖屏下核对开火预告、目标指针和停止按钮后，恢复 1280×720。
- 版本 `6ea45ea3b6b8` 中，按住右键 2980 毫秒进入战斗，仍选中主炮。按住 Z 1080 毫秒只打开目标页。另一次战斗中，手动开火后按住 Z 1307 毫秒，战后停在 (61, 30)，没有打开探索菜单。松开后轻按右键 52 毫秒，恰好到 (62, 30)。控制台未见警告或错误。
- 在内置浏览器中新建临时页时，游戏页仍报告可见。前后台切换另用 Creator 的隐藏和恢复事件模拟。自动预告取消，数秒后仍有 11 发主炮，重新手动确认后只扣一发。未做系统切换窗口或真机后台测试。
- [战斗界面测试](../../../client/tests/v1-cocos-ui.test.cjs)覆盖键盘长按、手柄停止、触摸接管、队友撤回及跳过演出后的等待时间。[队伍测试](../../../client/tests/battle-party.test.cjs)检查个人补给、同组敌人、副炮和无弹下车的预告。共通过 419 项测试、111 个 Creator 脚本类型检查、逻辑类型与 48 个文件的依赖边界检查、第一章源表核对。

### 2026 年 12 月 28 日 · 遇敌过渡、战后回图与标题输入

在内置浏览器中复用 Creator 3.8.8 的本地预览。用回收场第一战结束后的临时进度行至 (60, 30)，向右一格遇到断管生物炮。没有启动原生测试程序，没有写入玩家档案或改动浏览器里的玩家设置。

- 版本 `9bcab64338f3` 在遇敌遮罩透明时已经隐藏地图，战车也直接跳到终点。修正后，`ee0bdf2bf2a0` 的透明帧能看到地图和仍在行驶的战车，车身横坐标从 60.25 逐步移动到 61。切入战场时隐藏地图。同一位置按 V 下车，`e31faa2baec2` 中的主角步行到 61，战车留在 60。
- 在内存中切换闪烁与动画。关闭闪烁后遇敌画面逐渐变暗。入场按空格可直接选指令，主炮没有提前扣弹。关闭动画也会直接进入指令选择。打完这一战，主炮从 11 发减为 10 发，持有 104 G。
- 战后自动回图曾在首帧显示上一步的镜头，下一帧才移动到位。`19ad91177b68` 修正后，回图前六帧的地图起始列都是 48、图层横向偏移都是 0、车身横坐标都是 61。最终版本 `d77d3a917336` 复测得到相同结果。
- 标题页上方的六个探索按钮全部停用。原先点击 (990, 80) 会误开读档，现已无响应。`61fdfd79911b` 在 390×844 下将「模式」与标题画的间距从约 148 像素缩到 32 像素。转为 844×390 后，两者分开显示，光标保留在「战斗闪烁」。已恢复 1280×720。
- `d77d3a917336` 空档案默认选中「开始新游戏」。从命名页按两次 X，依次回到「开始新游戏」与「冒险档案」。战后按 Z、9、8 打开档案，连按三次 X，依次回到「档案管理」「手记」和地图。指令序号保持 190，控制台未见警告或错误。
- [界面测试](../../../client/tests/v1-cocos-ui.test.cjs)用模拟存储核对闪烁设置重启后保留、备份恢复优先级、跨页返回与取消删除。[移动测试](../../../client/tests/v1-map-grid-travel.test.cjs)检查步行、驾驶与跟随队员的遇敌位置。413 项测试全部通过，另通过 111 个 Creator 项目脚本类型检查、逻辑类型检查、48 个逻辑文件的依赖边界检查和第一章源表核对。

### 2026 年 12 月 28 日 · 队员装备与战车数据

- Creator 3.8.8 内置浏览器预览 `8fa477da2050` 载入回收场第一战后的内存进度。阿岚为 80/80 HP，驾驶归途，随身短铳打单体，升级还需 32 经验。单人时隐藏切换队员的按钮。
- 临时加入两名队员。按 T、Z、右键查看温缆，显示 17/80 HP、簇弹喷铳（整组）、检修帽、快拆护具磨损 1 和酸蚀 2 回合。切换至 390×844 后仍在第 2 页。点「下一人」显示乔临的防护背心和单体武器，前一页的酸蚀提示消失。恢复 1280×720 设计分辨率。
- 版本 `cb9602be579c` 将十项读数放在同一页，单车状态显示主炮 11/32 发、特种弹仓 0/4 发。发现点左箭头也会向右切换，已在 `7b665a2a7be2` 分开两个按钮。主炮状态向左到防御，向右回到状态，继续向右显示重量 0.35 t，再按右键显示攻击 60。数字键 0 打开 S-E。退出时依次选中「S-E」「战车数据」「状态」。查看和返回期间指令序号始终为 171，控制台未见警告或错误。
- 版本 `9bcab64338f3` 在临时进度中为锈河战车店准备了 900 G，执行购车和租车后，将主角放在镇内 (20, 22)，巡路车在西，工坊备车在东。面朝东上车，主炮比较直接选中第三辆「工坊备车（租赁）」。下车后轻按左键转向，再按左键走回 (20, 22)，上车优先选中西侧巡路车。再次查看主炮时光标在第二辆「巡路车」，装甲 65/169，主炮 8/32 发。打开详情再返回，光标仍在巡路车的主炮重量上。
- [状态页自动测试](../../../client/tests/v1-cocos-ui.test.cjs)使用正式招募、购车和租车流程构造测试进度，检查切换队员、换车后的默认选择、切换读数、触屏重复点击和光标恢复。共通过 408 项测试、111 个 Creator 脚本类型检查、逻辑类型与依赖边界检查、第一章源表核对。未构建原生程序，未写入玩家档案。

### 2026 年 12 月 28 日 · 三人战撤回与竖屏

在 Creator 3.8.8 内置浏览器预览 `55dbf6d7a1e9` 中，从第一场胜利后的内存进度出发，临时加入温缆、乔临和三发特种弹，驶到回收场 (61, 30)。没有写入玩家档案或启动原生程序。

- 选择钻壳弹后，把光标移到「重选」，可见「撤回预览　阿岚　钻壳弹 → 断管生物炮」。按 X 撤回后重新打开「炮弹」，光标仍在第二种弹上。
- 改让阿岚给乔临用应急包，温缆防御。从乔临退回，重开「辅助」仍选中防御。再返回阿岚，重开道具和应急包，仍选中乔临。首回合结束，乔临 HP 从 46 升至 80，应急包从 3 份减至 2 份，钻壳弹 2 发、破片弹 1 发均保留。第二回合用主炮与两次步战攻击取胜，主炮从 11 发减至 10 发，获得 24 G、22 经验和应急包。
- 390×844 竖屏上队伍窗独占一行宽度，三人的 HP 和已选目标可同时读出。恢复 1280×720 设计分辨率后关闭临时页。控制台未见警告或错误。
- 检查 Cocos 播放事件。按住下方向键约 0.55 秒，立即响一次移动音，约 0.29 秒后开始每 0.10 秒响一次。长按确认、返回各响一次。回合演出中依次触发防御、治疗，以及下一回合的射击、命中、炮击和胜利音。此次核对触发次数和顺序，未录制系统音频。
- 共通过 406 项测试、111 个 Creator 脚本类型检查、逻辑类型与依赖边界检查、第一章源表核对。回归用例包括[逐人撤回与弹种记忆](../../../client/tests/battle-party.test.cjs)和[队伍预览与横竖屏布局](../../../client/tests/v1-cocos-ui.test.cjs)。

### 2026 年 12 月 28 日 · 修理铺、工具店和回收场两场战斗

在 Creator 3.8.8 内置浏览器预览中，使用「锈河出发」临时新游戏和当次游玩的内存进度。没有写入玩家档案或启动 Windows 原生实例。检查完成后恢复 1280×720 设计分辨率。

- 版本 `080835df9757` 从 (7, 5) 面朝北方的父亲 (7, 4)。按两次 Z 开始交谈，向左转身再打开指令，首选变为「状态」。回到门口 (5, 6) 向北按 E，不会再隔着空地叫到父亲。再次进屋和救援归来仍走原来的入口。
- 步行到锈河工具店。从 (4, 6) 前进一格，隔着柜台就能选中「交谈　工具店店员」。原窗口下沿约在屏幕第 377 像素，挡住店员头部。版本 `c1707c4fb751` 下沿约在第 337 像素，桌面窗口保留正常字号。切到 390×844，点「下页」选中家具柜台。旋转为 844×390 后仍在第二页，点上一页、购买，人物和价格都能看到。
- 版本 `3df5427a0053` 在领车前显示「维修与拖车」「尚未取得战车」。在工具店，60 G 时可买两种商品、可卖一种。连买三次应急包，余额依次为 40、20、0 G。返回首页可见「持有金钱不足」，再按确定可以查价，不会成交。
- 版本 `a85da0ab81e2` 用室内平面图显示店员 (4, 3)、主角 (4, 5) 和出口 (4, 7)。车行区止于挡车柱前。修理铺地图中，目录从父亲移向镇口时四角标记跟随，确认后放大到两倍。由修理铺出发，沿手记路线抵达北岸，领车后驶上回收场支路。在 (57, 41) 击破锅壳蜗牛，主炮从 12 发减到 11 发。
- 版本 `8aceeb4fdbdd` 在 (61, 30) 遇到断管生物炮。从「主炮」按右键跳过未装的副炮，看到特种弹仓补充提示。按左键回到「45炮　单体　余弹 11 发」，指令序号仍为 188。切到竖屏点主炮，取消选敌，检查空弹仓，再返回射击。回到地图查「上场战报」，确认主炮 11→10/32，造成 55 伤害，获得 24 G、22 经验和应急包。该版本预览控制台未见警告或错误。
- 共通过 404 项测试、111 个 Creator 脚本类型检查、逻辑类型与依赖边界检查、第一章源表核对。回归用例涵盖[室内交谈](../../../client/tests/v1-town-navigation.test.cjs)、[地图与可达车道](../../../client/tests/v1-region-survey.test.cjs)、[柜台与战斗输入](../../../client/tests/v1-cocos-ui.test.cjs)。

### 2026 年 12 月 28 日 · 北岸领车与返家补给

- 先前的领车路线停在 (31, 34) 朝南。角色面前是空地，仍然可以对着旧剧情区域选「交谈」。现将回收工站位定在 (30, 34)，保留旧剧情区域，自动步行结束时朝西。版本 `994674d9158a` 中，两人面对面，菜单选中「交谈　回收工」。向南转身再开菜单，「交谈」变灰，光标回到「手记」。转回西面即可交谈，领到的归途在 (31, 33)。
- 版本 `782f1a2ca930` 中，在镇口过门时按上键，步行中止，出镇后停在 (68, 51)。重新选择「沿旧路找回收工」，仍能走到指定位置。返家时发现角色在门口 (5, 6) 就会触发父亲的对白，父亲实际在 (7, 4)。
- 版本 `b3fb772be311` 使用「锈河出发」的正常初始进度，领车后到回收场支路 (57, 41)，以主炮造成 54 伤害，1 回合取胜。选择「沿路回家补给」，归途停在镇内 (8, 22)。主角步行进屋，到 (6, 4) 朝东，与父亲面对面才开始休息对白。原地转向西面再选补给，角色只转向东，没有多走。屋内查看归途还剩 11 发主炮弹，提示靠近后可补弹。
- 本轮共通过 400 项测试、111 个 Creator 脚本类型检查、逻辑类型与依赖边界检查、第一章源表核对。[领车与返家用例](../../../client/tests/v1-hunter-start.test.cjs)使用项目导出的实际地图。最后一次预览未见控制台警告或错误，页面资源仅来自本机 Creator。没有构建或启动原生测试实例，没有写入档案。

### 2026 年 12 月 28 日 · 车队转交与战报

在 Creator 3.8.8 的内置浏览器预览中，从「锈河出发」开临时新游戏。双车测试只在本页内存中加入巡路车和特种弹。单车流程使用正常开局的装备与库存。以下均未写入存档。

- 版本 `5d297899836b` 从归途转出主炮弹，预览 3 发后取消，指令计数保持 79。点一次「增加一发」后确认交出 2 发，两车从 12、27 变成 10、29，计数只加 1。再转交 1 发破片弹，巡路车特种弹仓达到 4/4，继续转交时说明对方已满。
- 版本 `1541015a092b` 反向转交 1 发钻壳弹。归途和巡路车的特种弹仓分别为 4/4、2/4，按 X 回到巡路车一行。归途开火时特种弹变为 3/4，主炮弹保持 12/32。巡路车停在厂外，保留 2 发钻壳弹。
- 第 1 回合击破锅壳蜗牛后，按 J 打开「上场战报」。首页列出 20 G、18 经验、可回收废料、队员和归途，钻壳弹显示 1→0。向右翻页看到钻壳弹造成 42 伤害，窗口和翻页键位置不变。按 X 回到「上场战报」。
- 版本 `782f1a2ca930` 只用初始配置。特种弹为空时，战斗中选「炮弹」显示去战车店补充的提示，光标停在「返回」。按 X 退出后以主炮取胜，手记记录主炮 12→11/32。
- [战斗演出测试](../../../client/tests/battle-presentation.test.cjs)核对群攻只扣一发、途中下车保留用车记录、徒步遇敌不列停放车辆。[车队测试](../../../client/tests/v1-party-field.test.cjs)和[指令窗口测试](../../../client/tests/v1-cocos-ui.test.cjs)覆盖库存、车距、租赁、取消和翻页。

### 2026 年 12 月 28 日 · 拐弯与调查停步

版本 `1761ae3d8ab4` 在 Creator 3.8.8 的内置浏览器预览中复测。用「锈河出发」临时新游戏，未保存。

- 从父亲修理铺 (5, 6) 轻按右键，角色只朝东转身。再连续按两次右键，进入 (6, 6)，有一步向东的移动在等待。立即按 E 调查空地，出现提示，等候的下一步被取消。提示消失后仍在 (6, 6)。
- 重新按右、上、Z，停在 (7, 6) 朝北，菜单选中「状态」。按 X、上、Z，走到 (7, 5)，光标移到「交谈」，说明写着「交谈　父亲」。按 Z 显示父亲的第一句对白，人物未继续走动。
- [输入测试](../../../client/tests/v1-cocos-ui.test.cjs)模拟步行和驾驶中途恰好遇到 100 毫秒长帧。修订前，轻点转向会多走一格，调查空地后按住方向还会继续走。修订后，轻点只转身，持续三帧的转向仍可预先输入一步。实验室序章保留连续移动时调查空地的行为。
- 393 项测试、111 个 Creator 脚本类型检查、逻辑类型、依赖边界和第一章源表核对通过。控制台无报错或警告，预览资源只来自本机 Creator。

### 2026 年 12 月 28 日 · 主炮时序与同组目标

在内置浏览器的 Creator 预览中，从「锈河出发」开始，用游戏的战斗系统建立临时三人队，对手为两只铆牙和一只酸囊杀人虫。测试未写入档案，未启动原生程序。

- 版本 `c57cb5c4b7c0` 以键盘分两轮瞄准不同铆牙。两发主炮从开火到爆炸的音频调用间隔分别为 533.2 和 533.3 毫秒。开火时显示余弹 11、10，爆炸时目标 HP 分别从 278 降至 227、从 253 降至 200。对照项目内[帧记录](../../../art/fc_combat/source/cannon-audio-extraction.json)，常速下预期约 532.46 毫秒。这里计量了播放调用，未测扬声器延迟。
- 实测发现，选择目标时有序号，行动和战报中却无法区分同组敌人。版本 `57f289bf5304` 复测时，温缆先击破「铆牙 1/2」，乔临和阿岚攻击「铆牙 2/2」，剩下的敌人反击时左窗和战报仍写「铆牙 2/2」。主炮两声相隔 532.5 毫秒，命中时目标 HP 从 300 降至 250。
- 下一轮显示「铆牙×1」。按空格跳过演出，此轮的 6 条记录已去掉编号，上一轮记录仍能分辨两只敌人。浏览器资源来源仅见 `http://127.0.0.1:7457`，没有控制台警告或错误。
- 390 项测试、111 个 Creator 脚本类型检查、纯逻辑类型与依赖检查、第一章源表核对均通过。[战斗表现用例](../../../client/tests/battle-presentation.test.cjs)覆盖常速、二倍速、四倍速、单步、后坐、击破与重名场景。

### 2026 年 12 月 28 日 · 探针定位与拾取

内置浏览器最终复测版本 `c5ca9bea3a22`。从「锈河出发」建立临时进度，把角色和物资探针放在回潮堤站 (13, 8)。进度只在本页内存里读取和恢复，未覆盖手动存档。

1. 探测前没有四角标记。选择「道具 → 物资探针」，报告南侧约 1 格有信号，底栏只显示 1–2 直选。按 Z 打开地区图，地图与目录同时定位「埋藏的物资」(13, 9)。按 X 回到报告，再按 2 继续探索。整个过程只发出一条探测指令。
2. 初次走查发现角色会挡住物资名称。修订后，角色站在目标格北边时，名称会移到下方，金色四角框住紧靠河岸的陆地格。恢复探测后的进度，标记仍在。
3. 向南一步，按 Z 默认选择「调查」。再按 Z 取得两件废料，标记立即消失。关闭说明后光标落在「状态」，没有继续指向空箱。恢复拾取后的进度再次扫描，报告附近没有信号，底栏显示「返回　Z / X」，库存仍是两件废料。
4. 满背包后保留标记、腾出位置后一次领取、取空后读档不重复发放，均由自动测试核对。共通过 387 项测试。章节表、逻辑边界、逻辑和 Creator 类型检查通过。最后一次走查无控制台错误或警告，页面资源只来自本机 Creator。

### 2026 年 12 月 28 日 · 快捷栏布局和开关音效

内置浏览器打开 Creator 本地试玩 `2c9334bd2250`。在横屏和 Creator 的 390 × 844 设备预览中检查快捷栏。未领车时上下两行各有三个按钮，临时设置领车进度后，第一行增加「上车 V」，第二行和方向键均未移位。此前开场提示的底边会压住向上键，修正后两者相距 7 个设计单位。竖屏点「整备」能进入「队伍整备」。检查结束时已还原设计分辨率和浏览器视口。

前一版 `c9aa0fbe4efe` 记录了游戏音效播放调用。I、M、J、T、Q、Z 和触屏上的整备、地图、手记、状态、菜单每次打开各触发一次确认音，退出各触发一次返回音，游戏指令序号保持不变。出门后第 13 毫秒按 Z，先触发过门音，落地时再触发确认音。确认和返回音长约 91 和 85 毫秒，未录制系统声音。

最终检查通过 385 项测试、9 个界面音效文件校验、章节表、逻辑边界及两套类型检查。最终预览页未出现控制台警告或错误，资源记录只有本机地址。本轮没有构建或运行 Windows 测试实例。

### 2026 年 12 月 28 日 · 多人战斗的射击目标

在内置浏览器的 Creator 本地试玩 `9b8f0587f781` 里，用临时队伍对战两只铆牙和一只酸囊杀人虫。没有写入手动存档。

- 阿岚的主炮瞄准第二只铆牙，右窗显示「主炮→铆牙 2/2」。温缆瞄准第一只时只显示换目标提示，按右切换到第二只后增加阿岚的名字。乔临的簇弹喷铳选中铆牙群时，提示里有阿岚和温缆两人，改选酸囊杀人虫后提示消失。
- 光标移到「重选」时，战场指向温缆瞄准的第二只铆牙。逐条撤回后改选破片弹，再次预览时两只铆牙头上都有箭头。撤回后还有 2 发，重新下令并提交三人行动后剩 1 发。进入演出时不再显示上轮选敌提示。
- 预览资源仅来自本机，控制台无警告或错误。离线测试通过 383 项，9 个界面音效文件校验通过。章节表、逻辑边界、逻辑与 Creator 类型检查均通过。

### 2026 年 12 月 28 日 · 进出房门的按键

旧版在 280 毫秒的入场动画内漏掉了两个按键。出门后第 18 毫秒按 Z，探索菜单没打开。进屋后第 11 毫秒按左，角色仍朝北。

用内置浏览器打开 Creator 本地试玩 `56aa3a3bd76b`，从「锈河出发」新建角色，沿相同路线复测。出门后第 23 毫秒按 Z，落地时九格菜单打开。关菜单回屋，第 11 毫秒按左，人物在 (5, 6) 原地朝西。再次出门后第 15 毫秒轻按下，人物从 (8, 22) 走到 (8, 23) 后停住。控制台无警告或错误，页面资源均来自本机预览地址。

离线测试通过 382 项。两项新增测试覆盖连续过门、取消、重复按键、切到后台和模拟手柄断开。章节表、逻辑边界、逻辑和 Creator 类型检查均通过。

### 2026 年 12 月 28 日 · 步战装备比较

内置浏览器最终检查版本 `020619243b8f` 加载了 31 个待更新模块。三人战中主角先防御，徒步的温缆打开「装备」，第一页面板显示随身短铳换成旧式卡宾枪，攻击从 25 升到 33。连续翻页后选中簇弹喷铳，攻击从 25 升到 31，范围为同组全体。确认换装后，卸下该武器的预览显示攻击从 31 降到 25，范围为单体。返回后选择攻击，立即进入「簇弹喷铳 · 选择敌群」，未提前结算本回合。

初次走查中 Creator 拒绝了含斜杠的节点名。修复后，控件文字仍显示「翻页 1/2」和「翻页 2/2」，内部节点名不含斜杠。重新进入战斗，翻页、换装和退出期间无控制台错误或警告。资源记录只有本机来源。最终离线测试通过 380 项，章节表、逻辑边界、逻辑与 Creator 类型检查均通过。

### 2026 年 12 月 28 日 · 三人战中的补给与选人

在内置浏览器用 Creator 主场景和临时三人战斗进度验证。阿岚和乔临驾驶战车，温缆徒步。没有读写游戏存档。

- 键盘走查版本 `ec3b3e93da92`。阿岚满血，选应急包后光标停在温缆，战场姓名和队伍栏同时出现受助箭头。向下切到乔临，预览从 37 → 77 变为 56 → 80。撤回后仍有 3 包应急包，重新确认并结算后剩 2 包，温缆升到 77 HP，战报记录阿岚为温缆恢复 40 HP。
- 点选走查版本 `96fbef77e064`。选装甲补充包后点温缆，提示「未驾驶战车」，指令序号不变。连点乔临驾驶的巡路车，只排入一次「道具→乔临」。其余两人防御，回合结束后巡路车从 40 SP 升到 75 SP，装甲补充包从 2 个减到 1 个。下一回合选主炮后点铆牙，目标区域已切回敌方。
- 检查到拒绝与恢复音效分别触发一次，未录制系统声音。没有新增控制台错误或警告。离线测试通过 379 项，章节表、逻辑边界、逻辑和 Creator 类型检查均通过。覆盖撤回、重复除酸、无效目标、库存归属、受助者的显示时点及重复点击。

### 2026 年 12 月 25 日 · 街道和多车乘降

内置浏览器实测版本 `ddc24b5458a7` 载入 30 个待更新模块。新开「锈河出发」，从父亲修理铺 (5, 6) 向南出门。到镇上 (8, 22) 后，街道名和城镇街区图均标为「锈河镇」，地标中的「父亲修理铺」仍指向 (8, 21)。

另在临时游戏进度里调用工坊购买和租借指令，安排巡路车、主角和工坊备车分别位于街道 (19, 22)、(20, 22)、(21, 22)。没有写入存档。按两次 Z 进入选车，面向东时先选工坊备车。按 X 返回「乘降」，位置及指令序号未变。关闭九格菜单，轻点左键后按 V，首选改为西侧巡路车。切到东侧备车，上车后位于 (21, 22)，再次按 V 下车，再按 V 直接上车。三次操作各触发一次对应的音效事件。

控制台无警告和错误，页面资源记录仅有本机预览地址。375 项离线测试通过，含多格占位、拖行、队员占用和未领车状态。章节表、逻辑边界、逻辑和 Creator 类型检查均通过。独立核对了地图源数据导出结果，未运行 Windows 构建或原生实例。

### 领车与首战

此前专用页 `73d1f7abfbb3` 在启动时载入 29 个待更新模块。完整刷新后从标题页开始，实测命名、交谈、出镇、跨地图走到回收工处、驾驶「铁豆」回访以及两回合荒野战斗。退场回到 (22, 45)，朝西，88 G、主炮 10/32 发，酸蚀 3 回合。首回合主炮和爆炸的触发间隔约 284 毫秒。第二回合跳过演出，胜利提示音触发一次。实际检查的是音效事件与资源时长，未录制系统声音。预览页资源记录里仅出现本机来源，控制台没有新增警告或错误。离线测试通过 373 项，章节表、逻辑依赖边界、逻辑与 Creator 类型检查均通过。

## 2026 年 12 月 25 日 · 从领车到回家

本轮使用已有地图、角色、战车和音效。Creator 预览服务的脚本记录仍为 16:56:25。在内置浏览器测试页内存中载入本地工程脚本，使用 Creator 3.8.8 的真实场景和输入。当时的标题页共载入 30 个模块，包括对白表和读取它的模块。没有更改编辑器缓存、手动档案或防火墙，没有打包或启动 Windows 测试实例。当时临时载入的脚本会在刷新时失效。上面的专用入口已解决本机试玩的刷新问题。

### 正常开局、驾车和战斗

- 选择「锈河出发」，给主角取名阿岚。开场拿到车钥匙，父亲提起两只木箱。再次问路时，他会提醒北岸过磅处的位置。短对白窗高 184 个设计单位，父亲和阿岚都露在窗外。
- 1280 × 720 预览中，镇外和大地图每格显示 48 像素。沿旧路过桥，走到 (31, 34)，和回收工交谈。给战车取名「铁豆」，任务指引和旅程回顾均采用新名字。首次驾驶到 (31, 33)，向南开一格后再次交谈，标题为「北岸过磅处 · 回收工」。回收工面朝战车，两者都在窗口下方可见。
- 在 (22, 45) 遇到拾铁巨蚁和酸囊杀人虫。用方向键和 Z 确认主炮目标，两发炮弹分别造成 56 点伤害。查看两页战报，退出时位置和朝向保持不变，探索指令显示 88 G、主炮 10/32 发、酸蚀 3 回合。随后连续四次短按不同方向，每次约 42 毫秒，车身随方向改变，坐标未变。

### 试车和隐退

「留在锈河」的未领车结局通过正常开局确认。试车与后段结局使用独立临时进度，借助游戏的招募指令登记温缆和乔临。没有在浏览器从头连续打通南路。

| 场景 | 观察到的结果 |
| --- | --- |
| 未领车就隐退 | 把车钥匙交回父亲，打开战绩再返回时仍选中「查看战绩」 |
| 已开过首车 | 试车指引使用「第一辆战车」。隐退时父亲让主角给新徒弟留着两只木箱 |
| 护送伤员 | 父亲提起药箱，嘱咐先去堤站 |
| 已拿到铜钟 | 结局里铜钟还搁在窗台，返回后仍可交钟 |
| 当面交钟 | 同一进度中交钟选项消失，尾声写到门边钟响。继续探索后仍保留挂钟标记 |

旧代码首次退出时出现两条重复销毁警告，调用栈指向标题与菜单。更新后再次重载标题两次并从修理铺对白切回主场景，均未产生新警告。临时队伍已卸载。自动检查通过 370 项，逻辑类型、48 个逻辑文件的依赖边界、章节源表、110 个工程脚本的 Creator 类型检查及 9 个操作音效文件均已核对。手柄使用模拟输入，未验证实体手柄和扬声器听感。

## 2026 年 12 月 25 日 · 工厂两侧战败退回

在同一个内置浏览器临时页中，分别把测试队伍放在 H-07 的地表侧 (17, 13) 和实验室侧 (11, 13)。两个测试都从 HP 1、装甲 0、主炮 0 发、183 G 开始。手动接战，在「辅助」里选择防御、确认并跳过演出。战败后按 Z 返回。

| 来路 | 结算按钮 | 实际返回 | 结算、退场、手记余额 |
| --- | --- | --- | --- |
| 地表侧 | 退回地表坡道 | (33, 13) | 183 G、183 G、183 G |
| 实验室侧 | 退回转运间 | (4, 13) | 183 G、183 G、183 G |

两次返回后都恢复到战前的 1 HP，地图上的短提示也与实际位置吻合。没有改写手动档案。另以自动化用例核对普通战败扣除一成金钱，模拟救治场景两次失败后重试，余额没有再次扣减。全部 366 项测试通过，逻辑和 Creator 类型检查、逻辑边界及章节表核对通过。临时载入的版本仍限测试页，未进行原生打包或运行。

## 2026 年 12 月 25 日 · 人物转向和柜台交易

使用现有的本机 Creator 预览，在内置浏览器的临时页载入 26 个有改动的模块。没有启动 Windows 原生测试、写入游戏存档或修改编辑器缓存。内存中的临时换装队伍已随测试页关闭。原先打开的页面没有刷新。主场景每次临时重载时，控制台仍有两条重复销毁提示，交谈、进店和交易期间未新增报错。

- 从锈河修理铺出发，沿街道步行到战车店。走到 (7, 3) 时，附近对象清单里装备柜台排在道具柜台之前。按左键约 45 毫秒，人物原地朝西，道具柜台的整备员转向右侧，另一位店员仍朝下。按两次 Z 和直接按 E 都能进入战车道具柜台。朝南时取消目标。实测已载入商人、守卫和助手各四个方向、每向两帧的原有素材。
- 修理铺的服务窗口在上，战车店两柜台之间交谈时窗口在下。两个位置均能看见交谈双方。用 60 G 选中 100 G 的车载领航器，看到钱不够的说明。按 Z 后指令序号、金钱与物品数保持在 43、60 G、6 件。改买 24 G 备用炮弹箱，三项分别变为 44、36 G、7 件，光标保留在炮弹箱。
- 为单独核对装备比较，在临时页面准备 500 G 和一辆归途。增载发动机预览承载从 3650 到 4200 kg。长管主炮预览攻击从 60 到 74，余重从 1000 到 830 kg，装甲上限从 120 到 103。选「购买并装备」前余额不变。确认后余额 280 G，主炮为长管主炮，SP 20/103，余弹 12 发。
- 364 项自动化测试、逻辑类型检查、48 个逻辑文件的边界检查、章节表核对和 110 个工程脚本的 Creator 类型检查通过。小屏布局在模拟节点下检查。实机预览为 1280×720，未测试实体手柄。

## 2026 年 12 月 25 日 · 战斗结算和手记

本轮只在内置浏览器里复用已运行的 Creator 3.8.8 预览。新标签页在内存中载入 24 个改动过的工程模块。上一页的游玩进度、手动档案、编辑器缓存和 Windows 防火墙均未改动。没有构建或启动 Windows 测试程序。编辑器仍提供 16:56:25 的预览脚本，刷新会丢失本页临时载入的版本。两次临时重载主场景时各出现两条重复销毁警告。正常游玩和翻页期间未新增警告或报错。

- 从「锈河出发」开始，阿岚离开修理铺时手记中还没有「上场战报」。沿旧路走到北岸厂外，给战车取名「归途」，登车后在荒野 (22, 45) 遭遇两只敌人。先击破酸囊杀人虫，再击破拾铁巨蚁。
- 胜利后按 X 停留。初次检查时，右窗重复显示了左窗的金额和升级经验，长列表底部还能看见一截字。改为按回合分页后重新开局实测，第一页完整显示第一回合的三次行动，第二页显示主炮对拾铁巨蚁造成 56 点伤害。左右方向键和点按上页、下页都能切换。返回结算后仍可停留，余额 88 G，距升级 26 经验，主炮剩 10 发。
- 按 Z 退场，指令序号从 109 变为 110，回到原坐标，保持驾驶朝西。按 J 打开「上场战报」可翻完三页。按 X 返回手记，光标仍在第六项「上场战报」。关闭手记后指令序号仍为 110。
- 离线回归通过 359 项。测试覆盖胜利自动退场、主动停留、战败与脱离的结算文本、长回合分页、背包满时的战利品说明及手记返回位置。逻辑类型检查、48 个文件的边界检查、章节源表核对及 110 个工程脚本的 Creator 类型检查均通过。此次实际操作使用键盘和鼠标，未连接实体手柄。

## 2026 年 12 月 25 日 · 内置浏览器走查

本次复用 Creator 3.8.8 的 `main` 场景和已有本机预览。在专用的内置浏览器标签页里载入 23 个新旧版本有差异的工程模块。下列结果适用于这个标签页。编辑器的预览脚本仍停在 16:56:25，刷新标签页会重新读取编辑器提供的版本。检查期间未改编辑器缓存、存档和防火墙，未构建或启动 Windows 原生程序。

### 正常开局和首战

- 在字盘选择阿岚，加字、翻页并退格。进入父亲修理铺，打开「道具」显示随身 4 件、车载 2 件。交谈后出门，在城镇地图切换看图、移动光标、缩放至 2 倍并分两次返回。用手记沿旧路走到北岸厂外，和回收工交谈，为战车命名「归途」并登车。
- 在荒野遭遇拾铁巨蚁和酸囊杀人虫。选未装副炮显示原因，改用主炮，首发打向酸囊杀人虫。第二回合道具页显示「SP 20 → 55」和「战车酸蚀 3 回合」，返回后完整恢复上轮三行战报。第二发主炮打向拾铁巨蚁。胜利后返回地图，金币从 60 G 变为 88 G，主炮从 12 发变为 10 发。
- 实测驾驶时连续五次换方向，按键各持续 36 至 62 毫秒，坐标始终保持在 (24, 44)。再按前进至 (24, 43)。下车后短按三个方向，仍保持原位，再按向东到 (25, 43)。重新上车，使用一个装甲补充包，SP 从 20 增至 55，车载物品从 2 件减至 1 件。
- 浏览器音频事件记录显示，首发的主炮声和爆炸声间隔 300 毫秒。原先经菜单乘降会在同一帧发出确认声和动作声。修改后，点按下车、键盘登车和补甲分别只触发一次对应动作音。检查范围包括音效事件、浏览器音频状态及触发时序，未验证扬声器听感或实体手柄。

### 独立多人场景

用游戏的世界类和战斗系统在该标签页中另建临时三车编队。鼠标选主角主炮、技师副炮与斗士主炮，点敌人下达指令。战斗中记录到 12 个活动精灵，主炮爆炸时增至 13 个。三车主炮余弹依次从 12、7、7 变化到 12、7、6 和 11、7、6。技师挡住伤害，斗士单独损失 2 SP。三人战报调整后实测行高 19，三行文字高度 61.94，可用区域高度 65.615。用九行测试内容检查上下翻页，偏移量依次为 114、57、0、0、57、114，指令序号不变。结束后已移除临时编队和音频计时。

本次 358 项自动化测试、逻辑类型检查、逻辑边界、章节源表核对和 110 个工程脚本的 Creator 类型检查均通过。临时重载常驻场景时出现两次重复销毁警告，调试读取布局时使用无效组件参数产生一次报错，改用组件名后已读取到实际尺寸。正常开局和战斗过程中没有观察到新的同类报错。

## 多人乘车和火力反馈

[三车编队](crew-orders-offline.png) · [车顶副炮点射](crew-roof-offline.png) · [装甲击穿](crew-hit-offline.png)

这三张图使用测试编队、项目图集和 `composeBattleScene` 生成的 960×400 战场绘制数据离线渲染，供核对炮口、车体间距和受击字的位置。文字使用系统字体。完整窗口和操作节奏的浏览器走查结果见上文。

- [多人战斗测试](../../../client/tests/battle-party.test.cjs) 分别检查主角乘车与步行时的队友射击、开火扣弹、命中音效触发、车体后坐、减少动态效果、下车和撤退。
- [Cocos 节点测试](../../../client/tests/v1-cocos-ui.test.cjs) 模拟三名敌人和三辆配备主副炮的战车，检查爆炸帧出现时有 13 个活动精灵，动作结束后恢复为 12 个。战场背景独立绘制。
- 此前 354 项自动化测试全部通过，逻辑边界、章节表和 110 个工程脚本的 Creator 类型检查均通过。内置浏览器实测从标题进入父亲修理铺，打开「道具」仍显示旧版「背包 6 件」。预览脚本时间为 16:56:25，当时尚未实测最新多人战场。

## 方向键输入与地图查看

- [Cocos 输入测试](../../../client/tests/v1-cocos-ui.test.cjs) 用模拟手柄从标题开始选字，再进入整备改车名。覆盖中英文切页、退格、八字上限、取消、输入框获得焦点、控制器同时按键、数字输入，以及在横屏和竖屏间切换。战斗装备清单用左右键和翻页键切到第二页，再回第一页核对装备和回合。
- 在地图目录按 Start，向左上移动，检查坐标、缩放和长按。按 X 回到原目录项，再次进入看图，检查光标还在原格。多车定位从当前驾驶员的车开始。看图操作不改变人物坐标或存档状态。[地区地图测试](../../../client/tests/v1-region-survey.test.cjs) 使用项目图层检查地形、负坐标、边界与实验室未开放区域。
- 本轮 `npm test` 通过 349 项，110 个工程脚本通过 Creator 类型检查。使用模拟输入和音频接口，未接入实体手柄。最新 Creator 预览脚本尚未刷新，待核对字盘排版、地图光标与听感。日常走查沿用内置浏览器。

## H-07 战斗、换装与回家

- [战斗演出测试](../../../client/tests/battle-presentation.test.cjs) 对照现有 H-07 的平射帧，在第 100、155、210 毫秒核对枪口与弹道起点。三发点射共用一次伤害结算，关闭闪烁后保留一条弹道。近身攻击单独检查。
- [战利品窗口测试](../../../client/tests/v1-cocos-ui.test.cjs) 在模拟 Cocos 节点中打完 H-07，依次验证当场安装、暂存后再装、按 X 取消后读档、缺少安装位。另有[换装测试](../../../client/tests/chapter-equipment.test.cjs)核对同型号改造发动机、余重、装甲和组攻范围。[战斗结算测试](../../../client/tests/v1-chapter-battle.test.cjs)检查战前受损的部件不会自动修复。
- [实验室序章](../../../client/tests/v1-chapter.test.cjs)验证先团聚、再验车。[锈河出发](../../../client/tests/v1-hunter-start.test.cjs)验证车在镇外时跳过验炮、带回后根据装炮情况交谈、读档不重复。使用项目源表导出并校验了对白。
- 该轮 `npm test` 通过 346 项。纯逻辑边界、逻辑与 Creator 类型检查通过。现有 Creator 网页预览脚本仍停在 16:56，最新界面排版、点射效果和实际听感待在内置浏览器中核对。未重新打包或运行 Windows 原生测试。

## 战斗指令与音效检查

- [战斗界面测试](../../../client/tests/v1-cocos-ui.test.cjs) 模拟按键和触屏。按数字键选未装备的副炮后，光标不动，右窗说明原因。选择 45 炮时显示「12 → 11 发」，取消不扣弹。关闭演出后，发射一枚扰频弹，下一回合再按确认会选中「扰频弹 ×1」。
- [队伍测试](../../../client/tests/battle-party.test.cjs) 和 [特种弹测试](../../../client/tests/special-shells.test.cjs) 检查分队员记忆武器和目标、重选指令、弹药耗尽和道具归属。[战斗演出测试](../../../client/tests/battle-presentation.test.cjs) 核对开火、命中、逃跑、结算和跳过时的音效调用。用 `node tools/build-interface-sounds.cjs --check` 校验了 9 个界面音效文件。
- 该轮 `npm test` 通过 341 项。[北岸领车测试](../../../client/tests/v1-hunter-start.test.cjs) 在每一步核对实际队伍位置，并用地图道路图层独立计算最短路径。单独连续运行 12 次均通过。
- 这些检查使用模拟的 Cocos 节点和音频接口。最近一次检查时，Creator 网页预览仍在使用 16:56 的脚本。待脚本刷新后，在内置浏览器中复查同一条路线、菜单排版和音效听感。未重新构建或启动 Windows 测试程序。

## 探索与队伍移动检查

- 在内置浏览器的锈河路线中，从战车道具柜台购入备用炮弹箱和装甲洗剂，前往北岸领车。战胜拾铁巨蚁和酸囊杀人虫后，检查战车酸蚀提示。使用装甲洗剂消除酸蚀，在「炮弹」里把主炮余弹从 10 发补到 14 发，再用装甲补充包把 SP 从 20 补到 55。未写入存档。
- 后续源码的 [输入测试](../../../client/tests/v1-cocos-ui.test.cjs) 覆盖转弯时松键、24 帧下的步行和驾驶节奏、摇杆抖动、道具选择与取消。[队伍测试](../../../client/tests/v1-party-field.test.cjs) 覆盖三人过弯、途中读档、拖车、锁门与转弯遇敌。[地图移动测试](../../../client/tests/v1-map-grid-travel.test.cjs) 和 [地图显示测试](../../../client/tests/v1-field-projection.test.cjs) 核对半程位置、转弯朝向和室内物件名称的显示时机。
- 上一轮 `npm test` 通过 335 项。最近一次内置浏览器预览仍显示旧的「背包 6 件」。待 Creator 更新预览脚本后，先核对开局「随身 4 件　车载 2 件（领车后取用）」，再走查战斗道具的恢复量、移动和室内提示。沿用现有网页预览，不启动原生测试程序。

## 前次预览与打包记录

- 在内置浏览器中打开 Creator 3.8.8 的 `main.scene` 预览。轻按下键从「交谈」移到「状态」。按住右键 345 毫秒，经「整备」移到「道具」。长按 Z 只打开一层道具菜单，长按 X 返回探索菜单，光标仍停在「道具」。
- Windows 包默认关闭脚本调试。以独立存档启动解压后的程序，初始化本地数据库后，三次抽查均未发现该进程的 TCP 监听或连接。游戏脚本通过了新开局和三人队伍走查。两次走查用的是更换调试配置前的程序，当前包未重跑完整原生流程。
- 日常检查使用内置浏览器打开已经运行的 Creator 预览。手柄使用模拟输入验证。

## 上一版 Windows 实机记录

2026 年 12 月 25 日，从[上一版游戏包](windows-verification.json)解压运行 `MetalMaxWorld.exe`，使用独立的存档目录。下列截图与 22 个检查点对应各报告中记录的旧包 SHA-256 值。画面由 Cocos Creator 3.8.8 原生程序以 1280 × 720 截取。

| 阶段 | 操作与结果 | 实机截图 |
| --- | --- | --- |
| 出发 | 选择「锈河出发」，选名后从父亲的修理铺开始。 | [标题](title.png) · [修理铺](hunter-home.png) |
| 交谈 | 按 Z 查看面对的角色。下移到「状态」，确认人物 HP 和当前目标，按 X 返回，光标保留在「状态」。上移后与父亲交谈。 | [探索指令](hunter-commands.png) · [队伍状态](hunter-status.png) · [父亲对白](hunter-briefing.png) |
| 找车 | 出门后按 J，选「沿旧路找回收工」。角色从南门走向北岸，停在回收工面前。 | [手记](hunter-journal.png) · [北岸厂外](hunter-recycler.png) |
| 验车 | 按 E 交谈，登记车名，按 V 上车。点右上角「指令」查看人车状态，再从「操作」展开存档快捷键。保存、下车再读取，位置、20 SP 和 12 发主炮弹均恢复。 | [登记车名](hunter-registration.png) · [首次上车](hunter-boarded.png) · [人车状态](hunter-party.png) |
| 首战 | 驾车遇敌后选择主炮，按 X 从目标选择退回。再次选择主炮并开火，弹数由 12 减为 11。 | [战车指令](hunter-battle.png) · [选择目标](hunter-target.png) · [开炮结果](hunter-cannon.png) |

## 风阀试车场 · 三人战斗

[四个检查点与弹药记录](windows-crew-verification.json) 使用独立存档。开战前的进度来自[南路招募测试](../../../client/tests/helpers/trial-track.cjs)，跨城段用测试检查点衔接。修泵战斗与招募经过游戏逻辑，从读入试车场存档开始在 Windows 原生程序里操作。

| 画面 | 检查结果 |
| --- | --- |
| [三人探索菜单](crew-field.png) | 主角驾驶「归途」，温缆和乔临步行。右窗分别显示三人的 HP、战车的 SP 和 8 发主炮弹。 |
| [乔临选择指令](crew-queued.png) | 主角选主炮，温缆选防御。指令窗、战场名牌和右侧队伍栏同时指向乔临。 |
| [撤回后回到主角](crew-revised.png) | 按 X 回到温缆的「辅助」，再点「重选」回到主角的「主炮」。回合、随机数状态、队伍和背包都与开战时一致。 |
| [全员行动后](crew-volley.png) | 开启自动指令后按 X 停止，再手动确定三人的攻击。共结算一回合，主炮弹从 8 发变成 7 发。 |

## 实验室序章

同一份解压包也跑过原有序章的 [13 个检查点](windows-lab-verification.json)。步行脱离研究所后，驾驶「归途」迎战 H-07，安装缴获的副炮，回家报平安。随后到公会领取铆牙赏金，余额由 280G 增至 580G。再次提交战果时余额保持不变。购买并更换装备后存档，读取恢复了装备、车辆和 101G 余额。还检查了备份恢复和损坏存档对当前进度的保护。

[主炮命中](h07-cannon-hit.png) · [装上副炮](first-upgrade.png) · [地区地图](rust-river-survey.png) · [公会结算](guild-payout-dialogue.png) · [人物整备](equipped-protagonist.png) · [车间报价](workshop-quote.png) · [锈河镇地图](town-map.png)

## 核验范围

- 「锈河出发」走查通过 5 个场景检查点。9 个新增音效均加载且时长有效。两个起点和三人战斗共通过 22 个 Windows 检查点，未捕获未处理异常。压缩包内 1,738 个文件与打包目录逐个比对一致。
- 正式工程的 `main.scene` 浏览器预览已重新编译。检查了标题、命名、修理铺、右上角指令入口、人物状态窗和北岸路线提示。面向父亲和旧合照时分别默认选中「交谈」和「调查」。试走至北岸，转身面对战车，按两次 Z 上车。长按方向键过桥后进入双敌战，选中第二种敌人，检查 390 × 844 竖屏并切回设计分辨率。取消不扣弹，点选酸囊杀人虫后剩 11 发，进入第 2 回合。
- `client` 下的 `npm test` 通过 314 项，包含逐人撤回指令、跳过麻痹同伴、拒绝上一回合的旧指令、同类敌人单体选择、五种视口下的菜单位置、转身与撞墙后的连续按键、触控取消、失焦和手柄断开的缓冲清理、档案二的快捷读取和备份恢复，以及从取车、回镇补给到击败铆牙、领取 300G 的逻辑测试。手柄使用模拟输入验证，未接实体设备。

## 两条路线的差异与回归

以下场景由 [游戏逻辑测试](../../../client/tests/v1-hunter-start.test.cjs) 覆盖。

- 分别从两个起点调查旧合照、旧记事本和南路路牌，核对对白、物品名及读档结果。记事本只领取一次，实验室序章保留原来的寻人线索。
- 从地表进厂，自东侧迎战 H-07。进入维护库后，先检查未通电的升降台，接通电源，下楼查看样本记录，再乘梯返回，驾车从东侧坡道离厂。读入尚未显示维护库的旧猎人档时，也能看到备用电闸。
- 主炮弹耗尽后战败，确认能从地表坡道退回大地图补给。[实验室序章测试](../../../client/tests/v1-chapter.test.cjs) 单独核对从另一侧进厂时的战败恢复和再次挑战。

## 声音核对

9 个新增操作音效由 [构建脚本](../../../client/tools/build-interface-sounds.cjs) 生成，可在 `client` 下运行 `node tools/build-interface-sounds.cjs --check` 核对。遭遇、主炮和命中继续使用项目里已接入的资源。[音效索引](../../../art/fc_combat/audio-index.csv) 中 53 个编号文件的 SHA-256 与项目资源一致，但每条的原版用途仍标为「待核实」。这些编号不能作为动作与声音逐项对应的证据。

## Windows 专项验收

以下命令会启动本机调试监听，即使只绑定回环地址也可能触发防火墙提示。日常预览无需执行。重新检查原生包时，在 `client` 下运行 `node tools/verify-creator-native.cjs --exe <解压目录>/MetalMaxWorld.exe --hunter --capture`。去掉 `--hunter` 可检查实验室序章。检查三人战斗时先运行 `npm run build:logic`，再将 `--hunter` 换成 `--crew`。需保留与游戏包匹配的 Creator Windows 构建数据。

## 三镇装备订货

Creator 3.8.8 本机预览 `4b48770e165c`，使用临时队伍和预置金币分段验证。查看[未到货条件](route-orders-locked.jpg)、[订货翻页](route-orders-page.jpg)、[主炮换装](route-orders-cannon.jpg)和[乔临试装](route-orders-fighter.jpg)。鸣沙先换 V100 再换 220加农炮，取消试装不扣款。600000 G 余额到 257000 G，旧炮留 12 发。在路上用新炮攻击拾铁巨蚁，62 发减到 61 发，伤害 800。另一组进度由猎人试装飞龙火被拒，乔临换装攻击 15 → 123，支付 11200 G。控制台错误 0。

## 护甲回收

本地预览 `d2b9e376653e`，测试档预置受损两次的背心。路生在锈河荒野步行遇敌，选择防御收到 1 点伤害，[背心报废，回收残骸](route-scrap-break.jpg)。下一回合受击未重复获得残骸，胜利后保留原实例。将战后快照移至鸣沙柜台读回，核对[单件报价](route-scrap-price.jpg)。售出后金额从 257012 G 增至 257017 G，控制台错误 0。

## 北线交接和返乡

使用临时进度，从[交接台](home-hunter-console.jpg)开始走完末段。检查[条件不足](home-missing.jpg)和[指路](home-routes.jpg)，再核对[交接结果](home-hunter-result.jpg)、[隧道](home-tunnel.jpg)、[开门](home-open.jpg)、[返程](home-road.jpg)、[途中战斗](home-road-fight.jpg)、[回镇](home-town.jpg)、[修理铺](home-shop.jpg)、[交付](home-delivered.jpg)、[退休](home-retire.jpg)、[记录](home-scores.jpg)和[继续探索](home-continue.jpg)。

## 车辆获取

以下使用不同进度分段检查。白栈从[名册线索](home-clinic-hint.jpg)到[护士菜单](home-nurse.jpg)、[交车确认](home-ambulance.jpg)和[乘车](home-drive.jpg)。检查[泵房](home-pump.jpg)与[炉区](home-coal.jpg)待回收车体，以及[修理铺乘车对话](home-father.jpg)。

## 工厂地下车库

[图纸](home-plans.jpg) · [升降台](home-platform.jpg) · [车库入口](home-garage.jpg) · [调查](home-red-found.jpg) · [确认登记](home-red-confirm.jpg) · [乘车](home-red-drive.jpg) · [返回工厂](home-red-exit.jpg)。门禁、车位和图块编号见[车库说明](../../城北工厂隐藏车库.md)。

## 九车地图与战斗

此节保留第 39 项的早期车厢侧挂实测，最新沙脊见[沙脊换装与队伍试装](#沙脊换装与队伍试装)。在 Creator 3.8.8 本地预览中用临时队伍将 01 至 09 按从左至右、从上至下排在工厂，便于比较朝向和游戏内大小。该排列仅供验收。实际游玩按各车的地点和条件获取。

- [朝下](home-fleet-south.jpg) · [朝左](home-fleet-west.jpg) · [朝右](home-fleet-east.jpg) · [朝上](home-fleet-north.jpg)
- [归途、沙脊、白栈](home-fleet-a.jpg) · [岬盾和弧阶](home-fleet-b.jpg) · [盐垒和暮铜](home-fleet-c.jpg) · [暮铜和磐炉](home-fleet-d.jpg) · [赤牙和磐炉](home-fleet-red.jpg)
- 沙脊和磐炉同队。对照 [45 炮](home-fleet-bed.jpg)、[55 炮](home-fleet-bed55.jpg)和 [165T 型炮](home-fleet-bed165.jpg)。主炮承座固定在车厢，车顶预留副武器。对应的[地图与战斗图鉴](../../../art/vehicle_armament_v2/map-hd/README.md)可放大观察。

已恢复普通试玩入口。该轮 779 项自动化测试通过，含三车开火时炮架与车体同步后坐。

## 沙脊换装与队伍试装

第 40 项在本机 Creator 3.8.8 预览中分段走查。沙脊采用[一体车厢、顶置炮塔和尾部斜架](../../../art/vehicle_armament_v2/map-hd/02/turret/review.png)。重炮、满甲与赤牙用各自临时进度，重炮车使用高载重发动机，武器和余弹仅用于复测。

- [初装与图标](pickup-stock.jpg) · [试装 55 炮](pickup-fit55.jpg) · [卸后架预览](pickup-pod-off.jpg) · [装上 55 炮](pickup-55.jpg) · [加装 07 机关炮](pickup-short.jpg) · [改换 165T](pickup-long.jpg) · [下车停放](pickup-parked.jpg)
- [试装 220 加农炮](pickup-fit220.jpg) · [取消](pickup-cancel.jpg) · [重炮和 09 机关炮](pickup-equipped.jpg) · [朝下](pickup-south.jpg) · [朝左](pickup-west.jpg) · [朝右](pickup-east.jpg) · [朝上](pickup-north.jpg)
- [换回 45 炮时能看到原来的 6 发](pickup-back-to-45.jpg) · [预览卸下副炮](pickup-remove.jpg) · [卸下副炮](pickup-removed.jpg) · [恢复 45 炮](pickup-restored.jpg) · [赤牙试装 ATM](pickup-red-se.jpg)
- [满甲试装](pickup-armor.jpg)时需要卸下 40 SP。[确认框](pickup-armor-confirm.jpg)默认取消，[返回](pickup-armor-cancel.jpg)后仍是 2605 SP。
- 锈河荒野遭遇锅壳蜗牛。对照 [45 炮](pickup-battle45.jpg)与 [220 加农炮](pickup-battle.jpg)。选 [S-E](pickup-se-ready.jpg)，[锁定目标](pickup-se-target.jpg)后，[导弹从后架上扬](pickup-se-flight.jpg)，主炮保持 12 发，ATM 从 2 发减至 1 发。[返回野外](pickup-se-hit.jpg)。

该轮 782 项自动化测试通过。逻辑类型、Creator 类型、逻辑依赖边界和章节表均通过。已移除临时进度并返回普通标题页。独立图鉴用脚本核对切图范围和文件引用，内置浏览器限制直接打开本地文件，未在该浏览器走查独立 HTML。

## 九车四向换装

第 41 项在 Creator 3.8.8 内置浏览器中使用临时进度。锈河镇的车辆从左至右、从上到下依次为归途、沙脊、白栈、岬盾、弧阶、盐垒、暮铜、磐炉、赤牙。主角驾驶沙脊，其余八辆停放。统一试装使用临时底盘、发动机与槽位，正式存档的开槽限制不变。

- 对比[交车初装](fleet-stock.jpg)、[只装 45 炮](fleet-light.jpg)和统一的 165T 型炮、09 机关炮与 ATM。后者分别[朝左](fleet-west.jpg)、[朝右](fleet-east.jpg)、[朝下](fleet-south.jpg)、[朝上](fleet-north.jpg)。
- 另用赤牙进队。[165T、09 与 ATM](fleet-red-before.jpg)的主炮弹量为 6/48。[卸下 ATM](fleet-red-off.jpg)后，地图和队伍图标同时移除后架。装回 ATM 并[换装 55 炮](fleet-red-55.jpg)后显示 32/32，再[卸下 09 机关炮](fleet-red-no-mg.jpg)并[向下行驶](fleet-red-road.jpg)。
- [制退器近景](../../../art/vehicle_armament_v2/brakes/main-guns.png)取自战斗图集。地图图层按车型、方向和装备切片，共 1,872 个切片。检查图层非空、挂点、连通性、同一车型同一方向同槽位的重复切片，另查 32 和 48 像素缩放后的主炮连通性。
- 独立图鉴用脚本遍历 7,128 组下拉选项，含初装与空槽，核对切图范围和恢复初装。内置浏览器未直接打开独立 HTML。784 项自动化测试、逻辑和 Creator 类型检查、逻辑依赖边界及章节表检查通过。临时进度已移除，浏览器已回到普通标题页。

## 战车店试装与两件地区装备

第 42 项在 Creator 3.8.8 内置浏览器中用临时进度分段试玩。车队展示临时开放槽位并提高载重，便于在同一画面比对车型。正式游戏沿用原有安装条件。

- 桥腹的轻型铆钉炮售价 7,600G。[选择车辆](parts-bridge-car.jpg)后，对照[本镇停放的归途](parts-bridge-parked.jpg)和[正在驾驶的沙脊](parts-bridge-active.jpg)，试装图随收货车改变。
- 砾关选[折管炮](parts-pass-shelf.jpg)。[确认购买](parts-pass-bag.jpg)只入库，[购买并装备](parts-pass-fit.jpg)预览从 55 炮的 12/32 换为折管炮的 24/24。沙脊原有 95,000G，[支付 67,400G 后剩 27,600G](parts-pass-receipt.jpg)。离柜检查[车队图标](parts-pass-loaded.jpg)。
- 切到 390×844 预设，检查[选购](parts-pass-tall.jpg)和[点击后确认](parts-confirm-tall.jpg)。这是浏览器模拟尺寸，尚未用实体触屏验收。
- [九车同屏](parts-fleet.jpg)检查停车与驾驶外观。另看[九车的四向与战斗对照](../../../art/vehicle_armament_v2/local-parts/comparison.png)和[全套主炮近景](../../../art/vehicle_armament_v2/brakes/main-guns.png)。
- 沙脊装上[两件装备入场](parts-battle.jpg)。[折管炮选单体](parts-fold-target.jpg)，[开火时](parts-fold-finish.jpg)主炮弹从 24 发减到 23 发。另一次从满仓开始，[轻型铆钉炮](parts-riveter.jpg)选择[一组目标](parts-target.jpg)，[胜利时](parts-riveter-finish.jpg)主炮弹仍为 24 发。

自动化测试 786 项全部通过。逻辑和 Creator 类型检查、逻辑依赖边界、章节表与图集校验通过。[独立图鉴](../../../art/vehicle_armament_v2/map-hd/preview.html)用离线脚本遍历 7,866 组选择，检查切片范围、试装按钮和恢复初装，未在内置浏览器中打开独立 HTML。临时进度已移除，预览已恢复到普通标题页。本轮未重建 Windows 包。

## S-E 换装与沿途补给

第 43 项在 Creator 3.8.8 内置浏览器使用临时进度分段检查。鸣沙换装和付款连续操作，荒野战斗使用同一笔购买与补给命令生成的进度，桥腹和北线货场另设余额及弹数。沙脊临时换装大功率发动机，正式游戏仍按实际载重、槽位和损坏状态判断能否换装。

- 鸣沙战车店用 21,000G [把 7/8 的 ATM 导弹换成 0/2 的 LI 旋炮](mag-fit.jpg)。在[出售列表核对旧武器](mag-spare.jpg)，保留 7 发。新武器[装填两发](mag-quantity.jpg)，[支付 24G 后](mag-paid.jpg)还剩 8,976G。
- 进入荒野，[瞄准时切换 S-E](mag-target.jpg)，开火前主炮 31/32，S-E 2/2。战后[试装旧 ATM](mag-return.jpg)时显示 1/2 → 7/8。[换回后](mag-restored.jpg)再查看 LI 旋炮，仍为 1/2。
- 桥腹对照[整备](mag-choose.jpg)和[出售](mag-sell.jpg)，同名武器在左栏按 7/8 和 0/8 区分。25G [不够整车补满](mag-bridge.jpg)，改为[单买两发](mag-bridge-pay.jpg)，[还剩 1G](mag-bridge-done.jpg)。
- 使用 390×844 预设将空仓的 ATM 装到沙脊，点击[最多两发](mag-quantity-tall.jpg)后[付款](mag-paid-tall.jpg)。换回 LI 旋炮后，柜台列出[余弹不同的两件 ATM](mag-sell-tall.jpg)。点选[2/8 的那件](mag-sale-tall.jpg)再取消，两件都保留。此项使用浏览器点击，未用实体触屏。
- 北线货场的[整车账单](mag-yard.jpg)列出装甲 238.1G、主炮 4G、S-E 24G。[结算后](mag-yard-paid.jpg)还剩 8,709.9G，钻壳弹仍需另购。

[专项用例](../../../client/tests/chapter-se-ammo.test.cjs)覆盖全部 16 款 S-E 的拆装、换同型与保存，另测跨车转交、维修限制、库存已满、寄存、出售、无效弹数与 10 处战车补给点。章节表导出和校验、逻辑及 Creator 类型检查、逻辑边界检查通过。完整测试 792 项通过，无跳过。预览已移除临时进度，恢复 1280×720 普通标题页。

## 敌情瞄准与缺弹指令

Creator 3.8.8 本地预览，断桥货场东桥头。测试进度把普通弹设为 0，车上保留 2 发钻壳弹、1 发安眠雾弹。

- [缺普通弹时](intel-aim-dry-main.jpg)检查「炮弹」指令。用 M 打开敌情，选中机械敌人的[钻壳弹](intel-aim-bore.jpg)，按 Z 先瞄准，第二次确认才开火。
- 上下切换到[第二只拾铁巨蚁](intel-aim-second.jpg)。按 X [返回弹种](intel-aim-cancel.jpg)，安眠雾弹还有 1 发。
- 切到 [390×844 的弹种页](intel-aim-tall.jpg)，点选[拾铁巨蚁 2/2 并瞄准](intel-aim-second-tall.jpg)。浏览器点击验证了返回和瞄准分列两侧。主炮大破、自动指令撤销和模拟手柄另有[输入测试](../../../client/tests/v1-cocos-ui.test.cjs)。

## 地区普通怪与动作节奏

使用 Creator 已打开的 1280×720 预览，临时进度固定站位、遇敌步数和随机种子。进入地图后实际向右走一格，按 M 看敌情。表中坐标是移动前的位置，随机种子只用于复测，正常游玩使用权重抽取。没有替换通缉委托。

| 地区 | 起点 | 种子 | 实机画面 |
| --- | --- | --- | --- |
| 锈河南坡 | 59,63 | 39 | [烟囱花和拾铁巨蚁](wild-flower.jpg) |
| 鸣沙外缘 | 146,128 | 39 | [钻砂蠕虫和沙响甲螺](wild-worm.jpg) |
| 风阀试车场 | 24,12 | 20 | [成对的铳嘴翠鸟](wild-bird.jpg) |
| 废油分离场东区 | 22,9 | 51 | [独响臼炮和跑腿油罐](wild-oil.jpg) |
| 沉井水道南段 | 14,16 | 51 | [背筒泽蛙两只](wild-frog.jpg) |
| 断桥货场西区 | 10,11 | 39 | [跑腿油罐和吸铁吊机](wild-crane.jpg) |
| 旧船闸南岸 | 23,16 | 1 | [汽阀甲龟和背筒泽蛙](wild-turtle.jpg) |
| 炭林南口 | 20,4 | 1 | [烟囱花两株和跑腿油罐](wild-fire.jpg) |
| 北线货场废侧线 | 8,6 | 20 | [独响臼炮和吸铁吊机](wild-north.jpg) |

连选防御，第二回合先看到[独响重弹预警](wild-tell.jpg)，再通过[实际行动记录](wild-spent.jpg)确认独响臼炮发射、跑腿油罐准备喷火。八怪各有独立待机与攻击图。对照[四姿势表](../../../art/region01_design/animations/field_monsters_v03/poses.png)与[动画预览](../../../art/region01_design/animations/field_monsters_v03/preview.html)，检查待机原地眨眼、灯光、花瓣和喉部变化。新旧怪物都从帧表读取时长，攻击循环只用于预览。

[分区回归](../../../client/tests/regional-wildlife.test.cjs)覆盖 18 张普通表的全部 72 条编队、跨地形保留残血敌人、初次行动提示和帧序。[支路回归](../../../client/tests/side-encounter-maps.test.cjs)覆盖三处新增可选区域，含从北线分线闸横穿到末班货列的安全路段。

## 地区普通怪的攻击与声音

Creator 3.8.8 内置浏览器使用临时测试档，向右走一步触发普通遭遇。每回合选择「辅助 → 防御」。为便于看清发射点，下表八张截图只在测试预览中暂停当前动作。点射、火箭和重弹停在第 228 毫秒，喷射和放电停在第 291 毫秒。战车尚未受本次攻击的伤害。

| 地点 | 敌人 | 回合 | 出招和画面 |
| --- | --- | --- | --- |
| 疏林边缘 | 烟囱花 | 2 | [花心喷出成串的酸液](wild-fx-flower.jpg) |
| 鸣沙外缘 | 钻砂蠕虫 | 3 | [砂砾从钻尖散开](wild-fx-worm.jpg) |
| 风阀试车场 | 铳嘴翠鸟 | 1 | [第一只翠鸟用喙管点射](wild-fx-bird.jpg) |
| 沉井水道南段 | 汽阀甲龟 | 2 | [开口喷出白汽](wild-fx-turtle.jpg) |
| 废油分离场西区 | 跑腿油罐 | 3 | [油嘴喷出火舌](wild-fx-fire.jpg) |
| 沉井水道南段 | 背筒泽蛙 | 2 | [背上的火箭低弧飞行](wild-fx-frog.jpg) |
| 废油分离场东区 | 独响臼炮 | 2 | [重弹从炮口高抛](wild-fx-oil.jpg) |
| 断桥货场西区 | 吸铁吊机 | 2 | [吊臂末端磁头放电](wild-fx-crane.jpg) |

[演出测试](../../../client/tests/battle-presentation.test.cjs)对照八种普通怪实际生成的战斗事件，检查 1、2、4 倍速的发射帧、声音次数、第 300 毫秒的伤害显示，以及静音、未命中、跳过和关闭闪烁。新加的七种短音和已有喷雾声通过样本检查，未实测实体扬声器。

撤掉定格后，从北线货场废侧线进战，查看[辅助菜单中的 1 倍速](wild-fx-speed.jpg)。第二回合选择防御。[放电途中](wild-fx-normal-crane.jpg)装甲仍为 405，[重弹途中](wild-fx-normal-mortar.jpg)为 395，[两次命中后](wild-fx-normal.jpg)为 385，战报各记 10 点。第三回合继续防御，独响臼炮只用轮轴撞击，第四回合可正常下令。验收后已恢复普通标题界面。

## 战斗速度与长按快进

使用 Creator 3.8.8 的内置浏览器预览。为避免覆盖正常设置，测试时给临时偏好使用独立的存储键。没有暂停动画或改动战斗时钟。

1. 在标题页[关闭长按快进](tempo-mode.jpg)，刷新后从北线货场废侧线进战。选择「辅助 → 演出设置」，[开关仍然关闭](tempo-battle.jpg)。切到[二倍速](tempo-double.jpg)，核对回合数旁的显示，再切回一倍速。
2. 第二回合选择防御，按住 Z 约 1.08 秒。[磁头放电时仍为一倍速](tempo-off.jpg)。战车装甲从 405 降至 395，随后重弹命中降至 385。
3. 在战斗中打开开关，第三回合防御时长按 Z，回合旁[变为 4×，下方显示松开恢复](tempo-on.jpg)。松手后同一回合恢复 1×。旋转预览，点选[竖屏下的长按快进](tempo-portrait.jpg)，切回横屏并刷新，标题页读到关闭状态。
4. [输入回归](../../../client/tests/v1-cocos-ui.test.cjs)覆盖键盘、模拟手柄和触控事件。关闭长按快进后按住 400 毫秒，主炮仍在飞行，松手不会多跳一段。开启后松手恢复原本的 1× 或 2×。实体手柄和触屏另测。

已移除临时偏好和测试进度，恢复常规预览。

## 地区普通怪的战利品

在 Creator 3.8.8 的内置浏览器用临时野外进度检查。固定首场遇敌、战斗和战利品随机种子，走一步进入战斗。背包、伤害、胜利结算和第二场遭遇由游戏正常处理。截图用来检查结果与操作，概率由[分段边界和混编测试](../../../client/tests/regional-wildlife.test.cjs)验证。

1. 按 J 打开旅行手记，在「装备与道具 → 人物道具」选[酸瓶](salvage-book.jpg)。松原和鸣沙卖 42G，西河营地的随机货架卖 44G。也可以去锈河南坡找烟囱花。[烟雾](salvage-shops.jpg)有四档售价，各地与价格在同一行。
2. 在锈河南坡遇到烟囱花，按 M 再按 ← 查看[回收页](salvage-flower.jpg)。用 45 炮击破后，[获得 17G、16 经验和一件酸瓶](salvage-result.jpg)。回到地图打开[主角库存](salvage-bag.jpg)，道具占用 1/8。
3. 原地往返行驶，遇到拾铁巨蚁和酸囊杀人虫。选择[道具](salvage-use.jpg)，直接看到酸瓶和返回。选中巨蚁使用，战报显示[造成 22 伤害，主炮还剩 25 发](salvage-spent.jpg)。再次选道具，[只剩返回](salvage-empty.jpg)，并保留战车酸蚀提示。
4. 北线货场废侧线，查看[独响臼炮的烟雾](salvage-mixed.jpg)，再按 ↓ 查看[吸铁吊机的花板](salvage-second.jpg)。两者的回收价分别为 25G、50G。该编队的两种回收品各占 10%，整场最多得到其中一件。

[八种对应关系](../../../art/region01_design/animations/field_monsters_v03/README.md)由战利品表配置。保存后读档、逃跑、满包、同伴代收和整场只抽一次用逻辑测试验证。已清除测试进度，普通预览版本为 `da1cefa0e025`。

## 动作途中按确认

Creator 3.8.8 内置浏览器，北线货场废侧线。用独立的偏好记录和临时野外进度，保留游戏时钟和实际按键事件。画面按两次进战分别记录。

1. 第一次进战，[选择 1× 并关闭长按快进](input-disabled.jpg)。主炮发射后约 40 毫秒重新按住 Z 约 330 毫秒。[松手后仍能看见飞行中的炮弹](input-hold.jpg)，左窗还没有伤害数值。等炮弹落下，[独响臼炮受到 68 点伤害](input-impact.jpg)，余弹 25 发。
2. 重新进战，第一回合防御，让两只机械蓄力。第二回合继续防御，在吸铁吊机出招时按住 Z 约 215 毫秒，期间越过命中时点。[磁头放电](input-crane.jpg)扣掉 10 SP。[独响重弹仍在飞行](input-mortar.jpg)时装甲为 395，命中后剩 385。[第三回合战报](input-total.jpg)列出两次攻击，主炮还有 26 发。
3. [重新开启长按快进](input-on.jpg)。第三回合开炮，发射后短按 Z，[只推进到这发炮弹的命中点](input-quick.jpg)。第四回合开启自动指令，在自动开炮期间按住 Z 约 335 毫秒，[速度仍为 1×](input-auto.jpg)。按 X 接管，[第五回合回到手动指令](input-stopped.jpg)，余弹 24 发。
4. [输入测试](../../../client/tests/v1-cocos-ui.test.cjs)中，主炮飞行 50 毫秒时按确认，修复前键盘按下当帧跳到约 532 毫秒，修复后仍为 50 毫秒。再按住 400 毫秒，关闭快进时为 450 毫秒，开启时为 750 毫秒。控制器断连、取消、切出游戏和动作切换均不补做短按。地区怪的发射音、受击和战报分别在各自的时点触发。

验收后移除临时进度和测试偏好，回到常规标题预览 `2b6902460239`。键盘在内置浏览器实测，触屏和手柄为模拟输入。

## 讨伐记录和击破图鉴

在北线货场使用一份临时进度，含九种已击倒怪物、四笔待领赏金。按 J 打开旅行手记，进[讨伐记录](guide-summary.jpg)，选择[击破图鉴](guide-book.jpg)。烟囱花的面板列出 HP、攻防、速度、报酬、经验、出没地和酸瓶卖价。按 Z 展开[作战笔记](guide-notes.jpg)，按 X 返回，左右键翻页。第二页核对了跑腿油罐和火瓶。原有金币目标仍可设置。

[赏金明细](guide-rewards.jpg)每页三笔，待领在前，显示具体领赏地点。自动化另外用实际战斗验证结算、存档和读回。全表用例覆盖 54 种敌人的地点、17 笔公会赏金和 12 笔地方委托。未击倒的怪物不提前收录。

## 各型主炮命中

> 这里保留早期错时爆心方案的验收过程。现行分类、画面与声效见 [05 地爆与命中声](#05-地爆与命中声)的修正补记。

本节保存第 51 项的旧版验收。旧的多爆心、附加碎屑和合成音效已撤下，文中的离线页已更新。当前画面见[战车武器试射场](#战车武器试射场)。

[离线双炮对照页](../../../art/fc_combat/impacts/preview.html)可同步换炮、切换命中或击破、单步和分别试听。保留工程相对路径。内置浏览器不允许直接访问本地文件，离线页已检查脚本语法、音效路径及命中绘制结果，未做页面点击实测。21 门炮 × 4 种结果 × 33 帧共 2,772 帧与游戏绘制指令一致。

[八秒音效对照](blast-comparison.wav)每秒一声。按顺序是 45 炮、55 炮、125 加农炮、125T 型炮、165T 型炮、165 钢炮、220 加农炮和落空。各声音按原速、原幅度播放。开火音保留项目现有素材。命中音按项目中原冲击声的起音、次重音和衰减重新合成。原资料未核实逐门音效绑定。

Creator 3.8.8 的同一处北线货场遭遇中，对独响臼炮逐次试射。使用临时配装进度，沿地图走一步进战，键盘下令，开炮时弹数由 8 减到 7。为记录短暂的爆炸，临时把战斗表现停在落点之后指定的帧位，未改伤害和行动顺序。下表以命中时刻为第 0 帧。通过本地预览的播放记录核对实际音效及解码长度，未用实体扬声器验听。

| 主炮 | 命中后帧位 | 伤害 | 冲击声 | 观察结果 |
| --- | ---: | ---: | ---: | --- |
| [45 炮](blast-45.jpg) | 8 | 68 | 198 毫秒 | 单次爆心，目标存活 |
| [55 炮](blast-55.jpg) | 8 | 108 | 226 毫秒 | 火光向弹道前方多冲一次 |
| [125 加农炮](blast-125.jpg) | 11 | 388 | 353 毫秒 | 主爆心前方有集中的二次闪点 |
| [125T 型炮](blast-125t.jpg) | 11 | 408 | 382 毫秒 | 两侧同时展开 |
| [220 加农炮](blast-220.jpg) | 12 | 788 | 536 毫秒 | 火团前后错开，未覆盖邻近吊机 |

[战斗用例](../../../client/tests/battle-presentation.test.cjs)逐项对照项目保存的编号表。45 至 95 炮使用 01，常规中重型和折管炮以 27 为基础。05 的参考帧有误，195、205、220 炮另用两、三、四个错时爆心。实际结算仍是单发单次。常速开火至接触 32 帧，之后留 33 帧演出。[声音用例](../../../client/tests/cannon-impact-audio.test.cjs)验证了波形、时长、同口径音色、静音收尾和资源标识。验收后已撤掉测试进度、定帧和音效日志，恢复普通预览 `507f073edb3e`。

## 战车武器试射场

[本地试射场](../../../art/vehicle_armament_v2/range/preview.html)可切换全部 54 件车载武器与 9 辆车。选 195、205 或 220 后，点原图切片检查相应时刻。也可用[双炮对照页](../../../art/fc_combat/impacts/preview.html)的「195 与 205」单看命中。

> 下表及其后的七格、33 帧、195 暂用 27 等描述是旧版验收记录，已由[九格地爆和主炮分类修正](#05-地爆与命中声)取代。

| Creator 3.8.8 北线货场 | 命中后帧位，从 0 起 | 弹数 | 目标及伤害 |
| --- | ---: | --- | --- |
| [205 加农炮](stock-205.jpg) | 11 | 8 → 7 | 独响臼炮，768 |
| [220 加农炮](stock-220.jpg) | 13 | 8 → 7 | 独响臼炮，788 |

两张定帧截图都在同一场景用键盘下令。另用 220 常速试射，第二回合只余吸铁吊机，火光已清空。试射进度、定帧和临时音效日志已撤下，普通标题为 `e2950565dcfa`。若 Creator 仍保留旧导入，`npm run preview:local` 同时带入更新后的战斗配置与图集。

[原图坐标](../../../art/fc_combat/source/ground-burst.json)记录 7 格、1,768 个前景像素。205 和 220 共同使用用户指定的地爆，峰值宽 64 高 40，战斗按四倍显示。最后清空。地爆共 33 帧，约 549 毫秒，由项目配置。195 暂用 27。原机 05 的计时和专用音效未独立核实。

[开火声](../../../art/fc_combat/audio/cannon-fire-original.wav)与[冲击声](../../../art/fc_combat/audio/cannon-impact-original.wav)在两次试射均触发，解码时长分别为 300 和 1,219 毫秒。[素材用例](../../../client/tests/cannon-impact-audio.test.cjs)逐像素核对地爆并比较原始音频哈希。未用实体扬声器验听。游戏在内置浏览器实测，离线页面在本地脚本内验证。

## 炮口与弹丸

[试射场](../../../art/vehicle_armament_v2/range/preview.html)按装备表展示 54 件武器、9 辆战车和 77 次命中。单体武器瞄准中间的独响臼炮，同组武器瞄准上下两台轨道巡查机。按「下一次命中」查看群攻的后续目标。选「原图火柱」或「原图放电」查看对应的独立命中动作。

[切片清单](../../../art/fc_combat/source/vehicle-shot-cuts.json)记录 17 格射击和受击画面。[逐像素校验](../../../client/tests/cannon-impact-audio.test.cjs)确认 2,879 个前景像素与工程内的整张攻击图一致。每种武器的弹道、挂点、显示倍率和新增动画时长使用项目配置。光束和电弧的飞行段保留项目的绘制逻辑。没有新增音频。

| Creator 3.8.8 实测 | 观察位置 |
| --- | --- |
| [220 炮口](shot-220-muzzle.jpg)、[205 弹丸](shot-205-flight.jpg) | 开火后约 23 和 198 毫秒，炮焰紧靠制退器，弹丸从发射点飞向左侧 |
| [220 常规落点](shot-220-ground.jpg)、[220 上排落点](shot-220-high.jpg) | 爆炸底边对齐目标脚底，常规位置按四倍显示，上排按三倍显示 |
| [07 机关炮](shot-07-burst.jpg)、[ATM 导弹](shot-atm.jpg) | 约 215 毫秒能看到三发曳光，ATM 在约 222 毫秒越过中间的吊机 |
| [电光](shot-arc.jpg)、[火神](shot-fire.jpg) | 蓝色放电覆盖目标，火柱从车轮下沿升起 |
| 火神命中[上排](shot-fire-first.jpg)、[中排](shot-fire-second.jpg)、[下排](shot-fire-third.jpg) | 三个目标依次受到 533、526、533 伤害，主炮保持 8 发，S-E 从 2 发减到 1 发，只记录一次发射和一次冲击 |

实机在北线货场用临时配装进度进入遭遇，短动作在指定时间暂停截图。三敌火神试射在第一次命中后按确认继续，核对第二、第三个目标和战斗结算。临时进度、定帧与日志已移除，普通标题为 `f0a5ef46adb4`。离线试射页的按钮、跳转与音频路径通过脚本模拟检查，没有在内置浏览器内直接打开本地 HTML。

## 05 地爆与命中声

### 2026-12-29 主炮分类修正补记

按[主炮动作表](../../../art/fc_combat/source/effect-catalog.json)的原版编号逐门核对。01 有 5 门，27 有 12 门，05 有 3 门。项目新增的折管炮无原版编号，单独回退到 27。01、27 均在飞行 32 帧后播放 33 帧命中，27 共用 1C 是项目约定，尚未逐门获原机证实。

195 加农炮从旧版 27 / 1C 修正为 05 地爆 / 2D，与 205、220 一样，开火声为 1B，第 34 帧触发 `groundImpact`（`sfx-19.mp3`）。命中段第 32 帧仍有余火，37 帧中最后一帧清空。195、205 的峰值纵向偏移为 −4，220 为 −6。05 画面采用指定原图九格，结合重放计时由项目派生，未作原机逐帧像素验证。

[195 加农炮主爆定帧](shot-195-peak05.jpg)取自 Creator 3.8.8 的 `main` 场景浏览器预览，画面为回收场，开火后第 48 帧。用试射场生成的战斗事件依次驱动 21 门主炮，核对炮口、弹丸、命中首格、余火、清空和 `AudioSource.playOneShot` 调用。三门地爆炮均为 `cannon → groundImpact`，其余为 `cannon → cannonImpact`。本次为自动定帧检查，未手动打完整场战斗，未用实体扬声器验听。

[战斗测试](../../../client/tests/battle-presentation.test.cjs)另查群攻后续目标、落空、关闭闪烁和上排定位。[音效测试](../../../client/tests/cannon-impact-audio.test.cjs)核对原声与资源绑定。两组定向测试共 79 项通过。可在[试射场](../../../art/vehicle_armament_v2/range/preview.html)选「195 炮」后点「主爆」，也可以在[双炮对照页](../../../art/fc_combat/impacts/preview.html)并排查看 195 和 205。

### 修正前的北线货场验收记录

下表保留当时的截图和调用记录。195 的旧图和 `cannonImpact` 仅用于对比。

Creator 3.8.8 北线货场，临时配装试射。05 号动作的图像取自[用户指定的攻击图集](../../../art/fc_combat/downloads/metal-max-attack-animation.png)。重放只用于核对时长、位置和音效编号。[九格清单](../../../art/fc_combat/source/ground-burst.json)中 1,803 个前景像素与上传的整张原图逐点一致，最后两格余火保留原有偏移。

| 装备 | 命中记录 | 播放日志 |
| --- | --- | --- |
| 195 加农炮 | [大型爆炸 27](shot-195-compare27.jpg) | cannon → cannonImpact |
| 205 加农炮 | [放射状主爆](shot-205-peak05.jpg) · [第一段余波](shot-205-after05.jpg) | cannon → groundImpact |
| 220 加农炮 | [放射状主爆](shot-220-peak05.jpg) · [将熄的火星](shot-220-tail05.jpg) | cannon → groundImpact |

[试射场](../../../art/vehicle_armament_v2/range/preview.html)选 205 或 220，点「主爆」跳到开火后第 48 帧。点击「余火」「消散」观察最后的几颗火星。上排敌人脚下的爆炸按三倍显示，最强震动落在主爆起始帧，关闭闪烁时画面固定。声音在触地时触发。核对了音频加载与调用，未通过实体扬声器试听。临时进度、定帧和声音日志已移除，普通标题为 `676dd8763d45`。

## 副炮与特种武器声音

Creator 3.8.8 北线货场，临时配装进度。下表毫秒数为内置浏览器更新画面时记录的触发时点。实际值会因渲染帧间隔与[试射场](../../../art/vehicle_armament_v2/range/preview.html)显示的计划时点略有差别。

| 武器 | 实际调用 |
| --- | --- |
| [格林炮](shot-gatling71.jpg) | 100、133、167、200、233 毫秒触发 03 号，317 毫秒命中 |
| [激光](shot-laser71.jpg) | 100 毫秒触发 07 号，633、833、1033 毫秒三次触发 08 号 |
| [雷电](shot-discharge71.jpg) | 133 至 267 毫秒五次触发 22 号 |
| [ATM 导弹](shot-atm71.jpg) | 134 毫秒点火，233 毫秒推进，817 毫秒爆炸 |
| [火神](shot-jet71.jpg) | 133、867 毫秒分别播放 11 号 |
| 巨炮、托卢 | 巨炮使用 47 号及常规爆炸声，托卢使用 05 号及地爆声 19 号 |

[声音分配](../../../art/fc_combat/README.md#归途副炮和-s-e-的声音分配)说明了来源和两件待核装备。实机检查覆盖触发顺序、文件名和已载入的时长，未通过实体扬声器试听。定帧、进度与日志已清除，普通预览标题为 `210352ac68b4`。

## 人物武器

Creator 3.8.8 北线货场。人物步行进入战斗，按攻击、选敌、确认检查。截图使用内置浏览器定帧。

| 武器 | 现场检查 |
| --- | --- |
| [弩](shot-bow72.jpg) | 默认武器从手边射出，战斗窗口显示弩和选中的轨道巡查机 |
| [战斧](shot-axe72.jpg) | 接近敌人，手持一把斧头，斩痕留在目标上，命中调用 09 号 |
| [声纳枪](shot-sonar72.jpg) | 三道波纹向同一目标展开，发射调用 07 号 |
| [火箭炮](shot-rocket72.jpg) | 依次播放点火 06 号、推进 05 号和普通爆炸声，落点显示命中动画 |

[试射场](../../../art/vehicle_armament_v2/range/preview.html)的「人物」页可逐帧检查回旋镖、格斗家专用装备和其余武器。自动测试另查关闭闪烁、战斧落空、首发落空后群攻命中和三种倍速。声音验证到调用和文件，未通过实体扬声器试听。临时进度、声音日志和定帧已移除，普通预览为 `28d14b9ac561`。

## 引导声与武器名

| Creator 本地预览 | 操作与结果 |
| --- | --- |
| [福特](shot-ford73.jpg) · [截击](shot-intercept73.jpg) · [截击追加](shot-intercept-follow73.jpg) | 引导脉冲在命中前截止。截击两个目标共享一次发射，特种弹 2→1，第二个目标标为追加 |
| [205 加农炮](shot-gun205-name73.jpg) · [格林炮](shot-gatling-name73.jpg) | 出手时记录实际装备名，特殊弹与主炮同时显示 |

动作 1B 的两个声音调用相隔 42 帧。2E 用项目合成的引导声，2F 选用本地 20 号录音。验证了调用顺序、间隔、落空、跳过和静音，未用实体扬声器试听。

## 人物等级与职业专长

本节和下一节保留 C74、C75 的实测画面。当前职业名称与成长规则见[角色与职业独立成长](#角色与职业独立成长)。

在北线货场用临时队伍进度检查三人。按 T 进入「人物与装备」，按左右键切人。三人均为 6 级，持弩，穿布衣。

| 实机页面 | 检查结果 |
| --- | --- |
| [猎人](shot-hunter74.jpg) · [机械师](shot-mechanic74.jpg) · [斗士](shot-fighter74.jpg) | 同一把弩的攻击依次为 22、21、36。战斗、驾驶和修理等级逐人显示 |
| [205 加农炮](shot-drive74.jpg) · [乔临的弩](shot-foot74.jpg) | 战车指令显示驾驶 +17%，换到乔临显示步战 +32% |
| [修理 7 级](shot-low74.jpg) · [修理 8 级](shot-repair74.jpg) | 目标是大破的发动机。7 级时禁用并提示所需等级，8 级可用修理箱 |
| [抢修后](shot-repaired74.jpg) · [再修一次](shot-fixed74.jpg) | 第一次从大破变为破损，第二次修好。C 装置仍需单独维修。[修好两处后](shot-ready74.jpg)车辆完好，仍有 405 SP 和 8 发主炮弹 |
| [队伍状态](shot-party74.jpg) · [上场战报](shot-report74.jpg) · [等级成长](shot-growth74.jpg) | 三回合获 110 经验，三人从 6 级升至 7 级。按 J 进入「上场战报」翻页，核对 HP 上限和三项等级 |

## 驾驶火力与选车抢修

Creator 3.8.8 内置浏览器，北线货场的临时队伍进度。三人均为 6 级。主角按 V 选择附近战车。温缆、乔临从「整备 → 小队编成」看同一辆巡路车。攻击数值计入驾驶加成，尚未计算特种弹、敌方防御和伤害浮动。

| 巡路车的驾驶员 | 驾驶加成 | 45 炮 | 09 机关炮 |
| --- | ---: | ---: | ---: |
| [主角](shot-board-ranger75.jpg) | 17% | 93 | 70 |
| [温缆](shot-board-mechanic75.jpg) | 8% | 86 | 64 |
| [乔临](shot-board-fighter75.jpg) | 6% | 84 | 63 |

[就近登车](shot-formation75.jpg)预览谁会上车、谁会步行。主角选择[归途](shot-board-hunter75.jpg)能看到主炮 912、副炮 70、S-E 725。按主炮进入[战斗指令](shot-attack75.jpg)时，205 加农炮同样显示攻击 912。

1. 让温缆徒步，主角开归途，乔临开巡路车。给主角下指令后，在温缆的「辅助」里选「紧急抢修」。默认指向 [38 SP 的归途](shot-repair-first75.jpg)，下移改选 [65 SP 的巡路车](shot-repair-second75.jpg)。
2. 按 X 返回后再次进入，直接点战场上的巡路车。温缆的[待执行指令](shot-repair-queued75.jpg)显示「抢修→巡路车」。按 X 撤回再选，优先指向上一次选中的车。
3. [抢修结算](shot-repair-impact75.jpg)把巡路车从 65 补至 89 SP，归途仍为 38 SP。随后敌人打掉巡路车 2 SP，[下一回合还剩 87 SP](shot-repair-result75.jpg)。队员随身的唯一一件废料用掉后，[抢修置灰](shot-repair-empty75.jpg)。

[战斗逻辑测试](../../../client/tests/battle-party.test.cjs)还覆盖单车直接选择、装甲余量仅 3 SP、租车、废料在车内、先下车和无效目标。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)在四种屏幕尺寸模拟触摸和手柄，检查取消触摸及重复点击。内置浏览器实操使用键盘和鼠标。

## 角色与职业独立成长

Creator 3.8.8 内置浏览器，北线货场。为验证两个升级条件，用临时进度设置接近门槛的经验与熟练度。测试后已移除该入口。正式新档的起始值见[人物成长和职业](../../归途系统与装备规划.md#人物成长和职业)。

**同级对照**　按 T 进入「人物与装备」，左右切换。三人的角色等级都是 6，经验都是 1045。金色项表示人物的职业专长。

| 人物 | 驾驶等级 | 维修等级 | 战斗等级 | 本次面板上的效果 |
| --- | ---: | ---: | ---: | --- |
| [驾驶员主角](shot-driver76.jpg) | 10 | 1 | 3 | 车载武器攻击 +16% |
| [机械师温缆](shot-mechanic76.jpg) | 3 | 8 | 1 | 战斗抢修最多 24 SP |
| [格斗家乔临](shot-fighter76.jpg) | 1 | 1 | 12 | 步战攻击 +30% |

**只提升维修**　换用另一份进度，温缆的[维修等级为 7](shot-low76.jpg)，进度 16 / 28。此时[大破发动机不能抢修](shot-blocked76.jpg)。用修理箱修好破损的 C 装置，维修[升到 8 级](shot-unlock76.jpg)。接着[把大破发动机抢修到破损](shot-engine76.jpg)，另获 12 点熟练度。重新打开[人物页](shot-rankup76.jpg)可见维修 8 级、进度 12 / 32，战斗抢修从 22 提高到 24 SP。角色仍为 6 级，经验 1045，HP 92 / 92，驾驶和战斗进度也未改变。

**三回合实战**　主角驾驶归途，温缆和乔临徒步。主角[第二炮未命中](shot-miss76.jpg)，本场两次命中合计获得 8 点驾驶熟练度。按 J 打开[上场战报](shot-victory76.jpg)，翻到[成长记录](shot-growth76.jpg)。三人各得 110 经验，角色都从 6 级升至 7 级。主角驾驶 10 → 11，温缆战斗 1 → 2，乔临战斗 12 → 13。只有角色升级增加 HP 上限。

## 车队换炮与驾驶攻击

Creator 3.8.8 内置浏览器。使用三份临时进度，三名角色都是 6 级。主角的驾驶等级为 10，温缆的驾驶等级为 3，乔临的战斗等级为 12。实测结束后移除了临时入口。

**北线货场，巡路车剩 65 SP**　主角开归途，温缆开巡路车。在「道具 → 查看背包 → 巡路车」中[试装 55 炮](shot-fit77.jpg)，攻击从 82 提高到 123。确认后[45 炮带 8 发余弹回到货舱](shot-old45-77.jpg)。按 T → 2 → 8，再按两次右键可以[比较两车主炮](shot-compare77.jpg)。主角的 205 加农炮为 780 → 904，温缆的 55 炮为 120 → 123。

- [温缆的战斗指令](shot-gun77.jpg)显示驾驶 +3%、攻击 123，余弹 11 发。[乔临换装](shot-fighter-fit77.jpg)时，列表和详情都显示攻击 35 → 48，含格斗家的步战加成。
- [第二回合](shot-round77.jpg)归途余弹从 8 减至 7，巡路车从 11 减至 10。战斗记录中两炮分别造成 895 和 111 点伤害，数值已计入目标防御。

**北线货场，巡路车满装甲**　[试装](shot-armor-fit77.jpg)会预告超出 400 kg。[卸甲确认](shot-armor77.jpg)默认选中取消。先取消，再选「卸下 40 SP 并安装」。[库存结果](shot-armor-done77.jpg)和[战车详情](shot-detail77.jpg)可核对实装图、455 / 455 SP、11 发余弹和温缆的驾驶加成。

**锈河战车店，队员均已下车**　[空车比较](shot-parked77.jpg)写明试驾人。[购买 55 炮](shot-counter77.jpg)时，巡路车仍按温缆的 +3% 试算。店内的新炮带满 32 发，库存中的备用炮按各自余弹计算。本次仅查看报价。

巡路车与工坊备车沿用 01 号轻型底盘的武器图层。车队登记仍为八辆常规车和一辆隐藏车。

## 车队原地登车与换车

Creator 3.8.8 内置浏览器，1280 × 720。用[锈河到锚湾的行程脚本](../../../client/tests/helpers/crew-journey.cjs)生成三人队伍的临时进度。脚本从锈河出发，去松原招募温缆，到鸣沙招募乔临，取得盐垒和暮铜后开到锚湾港。以下两次操作分别从港外步行和港外驾驶开始。临时入口已移除。

### 原地登车与起步

1. [港外停车](shot-foot78.jpg)。按 **Z → 3** 看[三人分车](shot-crew78.jpg)。按 **Z** 确认，[三辆车仍并排停在原格](shot-board78.jpg)。从左到右为暮铜、归途、盐垒。
2. 选择温缆，再选[与路生换车](shot-exchange78.jpg)。两车都装有 55 炮。归途由路生交给温缆，主炮攻击 138 → 123。盐垒由温缆交给路生，攻击 123 → 138。[确认后](shot-taken78.jpg)镜头移到盐垒，车辆相对位置保持原样。
3. 让[温缆和乔临交换驾驶](shot-crewtaken78.jpg)。盐垒起步向南，[第一格](shot-turn78.jpg)归途从中间跟上，暮铜从左侧跟到中间。[第二格](shot-line78.jpg)三车成列。按 T → 2 → 8 → 右 → 右，[同一款炮的实际攻击](shot-compare78.jpg)分别为乔临 121、路生 138、温缆 123。

### 进港与重新集合

从路生驾驶归途、温缆驾驶盐垒、乔临驾驶暮铜的进度出发。在温缆的菜单里[与乔临换车](shot-swap78.jpg)。从入口向北[开进锚湾港](shot-port78.jpg)。全员下车后再打开[全员登车](shot-again78.jpg)，温缆仍优先开暮铜，乔临仍优先开盐垒。

[车队行程测试](../../../client/tests/crew-journey.test.cjs)另测进出港、停车读档和拖行。[驾驶分配测试](../../../client/tests/v1-party-field.test.cjs)核对武器编号、余弹、人物经验、职业熟练度、拖车、故障、分离和重复提交。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)用模拟手柄返回、重复触摸及键盘确认核对两处入口。

## 战斗乘降与战后存档

Creator 3.8.8 内置浏览器，设计分辨率 1280 × 720。临时队伍在锈河荒野遭遇钻砂蠕虫，阿岚驾驶归途，温缆驾驶巡路车，乔临步行。

1. 第一回合让阿岚防御，温缆选[辅助 → 乘降 → 下车](shot-crew-dismount79.jpg)。步战 HP 92/92，战斗 Lv.1，使用弩，攻击 16，防御 11，耗 1 回合。
2. 第二回合查看[登车预览](shot-crew-reboard79.jpg)。温缆驾驶 Lv.3，驾驶加成 3%，主炮攻击 82。巡路车 SP 65/495，普通弹 8 发，登车也耗 1 回合。
3. 按 X 退回，撤回阿岚的防御，改用主炮。温缆在车外作战。[战斗结束](shot-crew-outcome79.jpg)时，阿岚升到角色 Lv.7、驾驶 Lv.11。温缆的 HP 上限升到 98，仍在步行。
4. 回到地图，按 Z → 3。[就近登车](shot-crew-return79.jpg)把空出的巡路车分给温缆。确认后[查看温缆](shot-crew-seated79.jpg)，45 炮还有 8/32 发，SP 65/495，攻击 82，乔临继续步行。

[队伍测试](../../../client/tests/v1-party-field.test.cjs)另测同一战斗重新登车、撤回不扣弹、下车换短枪后立即开火和存档恢复。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)通过档案读写入口载入模拟的旧存档，再选「全员登车」。两种测试都在独立数据上执行，未改玩家档位。

## 战后成长

在 Creator 3.8.8 内置浏览器中使用临时三人队伍，三人都离 7 级还差 5 点经验。击倒钻砂蠕虫后，[战斗结算](shot-results80.jpg)显示获得 25 G、24 经验和手雷。队伍栏列出每人升级的项目，升级时停留在结算。

| 操作 | 画面 | 实际数值 |
| --- | --- | --- |
| 按 M | [驾驶员阿岚](shot-driver-growth80.jpg) | 角色 6→7，HP 上限 110→116。驾驶 10→11，本战 +4，进度 2/44，车载攻击 +17% |
| 点「下页」 | [机械师温缆](shot-mechanic-growth80.jpg) | 角色 6→7。维修仍为 8，每次抢修最多 24 SP，可在野外处理大破部件 |
| 按右键 | [格斗家乔临](shot-fighter-growth80.jpg) | 角色 6→7。战斗仍为 12，进度 46/48，步战攻击 +30% |

按 X 返回，第二次按 X 翻开[第一回合战报](shot-history80.jpg)。退出战斗后按 J，查看[手记里的完整结算](shot-receipt80.jpg)和[成长记录](shot-growth-journal80.jpg)。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)另检查切换横竖屏、翻页和重复确认。[成长测试](../../../client/tests/battle-party.test.cjs)覆盖只升驾驶、熟练度封顶和倒地未获经验。

## 先走南路的招募与悬赏指引

Creator 内置浏览器使用两段临时进度。一段从松原镇战车店邀请温缆开始，另一段从三人车队在锈河遭遇钻砂蠕虫开始。

- [原先的手记](shot-journal-before80.jpg)里，温缆和乔临已经同行，第一行仍写着要去松原找温缆。
- [温缆接受邀请](shot-wen81.jpg)时说明野外修部件用花板或修理箱，战斗中下车用回收废料补装甲。大破部件的维修门槛取自游戏当前的维修等级设定。
- [刚招募温缆](shot-recruit-journal81.jpg)时，未读的锈河悬赏仍有指引，南路目标转到鸣沙镇旅店。等到[三人都已同行](shot-journal-after81.jpg)，手记指向风阀试车场。
- [支线回归](../../../client/tests/v1-chapter-side-stories.test.cjs)依次核对初见、修泵前后、入队、运输货单、未看通缉、已看通缉、待领和重复交单。核对重复交单时金币不变。

- [乔临升级](shot-fighter-promoted81.jpg)和[窄屏手记](shot-journal-narrow81.jpg)分别核对了职业成长与小屏幕下的任务指引。

## 重录荒野二十年

从标题页选择「回看开场」。[第二句](shot-opening-second82.jpg)讲到二十年前的计算机时，按 X [暂停](shot-opening-pause82.jpg)，再按 X 继续。之后核对了[各镇悬赏](shot-opening-hunter82.jpg)和[司机失踪](shot-opening-late82.jpg)。播完后返回标题，光标仍在「回看开场」。

纯旁白、混音和字幕视频见[开场音画目录](../../../art/intro_wasteland/README.md)。试听使用导出的音频文件，浏览器检查画面、字幕进度和输入响应，未做实体扬声器测试。

## 修理铺开箱

在父亲修理铺用临时进度步行调查。未覆盖玩家档案。

| 操作 | 预览中的箱子 |
| --- | --- |
| 面朝右上角[旧木箱](shot-chest-before82.jpg)，按 E | [取到探测仪的当页](shot-chest-taken82.jpg)，地图和调查框都切换为开盖。按 X 后[仍开着](shot-chest-open82.jpg) |
| [再次调查](shot-chest-repeat82.jpg) | 空箱不再给物品，继续可查看[沙脊埋藏位置的手绘图](shot-chest-map83.jpg) |
| 从[探索菜单](shot-chest-menu82.jpg)调查工具箱 | [领取参丸](shot-chest-tool82.jpg)，两个箱子[同时保持打开](shot-chest-both82.jpg) |
| 道具八格占满时调查旧木箱 | [物品还在箱里](shot-chest-full83.jpg)。使用一颗参丸，按 X [回到待领取页](shot-chest-slot83.jpg)，选取出后才[开盖](shot-chest-retry83.jpg) |
| 读回取过探测仪的进度 | [只打开已取过的木箱](shot-chest-restored83.jpg)，工具箱保持关闭 |

[图层回归](../../../client/tests/field-chest-visuals.test.cjs)覆盖全部 61 个实体箱。[声音和界面回归](../../../client/tests/v1-cocos-ui.test.cjs)计数首次开盖、满包、读档复查和静音时触发的音效。工具箱沿用了木箱的开盖图块。[试听开箱声](../../../art/field_audio/README.md)。

## 手绘图与探测仪

用内置浏览器从标题「锈河出发」命名，跳过开场，在[修理铺](shot-sketch-home84.jpg)与父亲谈话。全程使用普通新档和键鼠，未改坐标、物品、任务标记或已有档案。

1. 找到右上木箱，拿到探测仪并退出。画面提示[手绘图已抄入手记](shot-sketch-hint84.jpg)。在「手记 → 战车名册 → 02 沙脊」查到[从镇口出发的路线](shot-sketch-page84.jpg)。
2. 从[锈河南门](shot-sketch-town84.jpg)出去，落点是 (68, 51)。这里[没有探到信号](shot-sketch-clear84.jpg)，因为战车在探测仪 7 × 7 格的范围外。先向东一格，再向南两格，探测仪报[东三格、南两格](shot-sketch-scan84.jpg)。[地图定位](shot-sketch-location84.jpg)显示人物在 (69, 53)，信号在 (72, 55)。
3. 向东再走两格，名册改为[东一格、南两格](shot-sketch-progress84.jpg)。走到目标格再探测，直接选[调查脚下](shot-sketch-here84.jpg)，读到[舱盖上的铭牌](shot-sketch-dig84.jpg)。此时仍可[稍后再挖](shot-sketch-confirm84.jpg)。
4. 登记并保留默认车名，按 V [登车](shot-sketch-drive84.jpg)。[手记](shot-sketch-objective84.jpg)仍指向北岸回收工。[登记后的名册](shot-sketch-owned84.jpg)改为当前车况，45 炮余 6/32 发，副炮未装备，ATM 导弹余 2/8 发。

[调整前](shot-sketch-diagonal84.jpg)的探测窗遮住了人物和目标。新版沿用探索菜单的黑底双边框，宽屏时信号在东边，探测窗靠左下。绕到林边再试，[信号在西边](shot-sketch-west84.jpg)，探测窗就靠右下。窄屏时窗口靠下。切换布局不会多探测一次。

[新档连续测试](../../../client/tests/v1-hunter-start.test.cjs)从修理铺走到林边，途中读档并核对信号偏移。[输入回归](../../../client/tests/v1-cocos-ui.test.cjs)另测脚下埋藏物与急救铺重叠、触屏连点、驾驶时只提示下车及已有赏金追踪保留。

## 买前试装和换炮回执

**从新档走到第一次换炮。** [连续行程](../../../client/tests/v1-hunter-start.test.cjs)从修理铺出门，领取归途，进南岸营地后读档，打败首只赏金怪并回公会领赏。卖掉一件道具、买短枪和换发动机后，柜台余额为 1003.5 G。从商品列表选择「55炮 → 购买并装备」，花 220 G 后余 783.5 G。45 炮连同 7 发旧弹入库。出镇后首发来自新装的 55 炮，余弹 32 → 31。该路线走到松原招募机械师，返家后重新读取存档，全程使用正常游戏指令。

**Creator 柜台画面。** 以下是分段测试，单独准备了不同的资金和装甲量，未写入玩家档案。画面数值与上面的连续行程分开记录。

1. [战车柜台](shot-shop-welcome86.jpg)在钱不足时允许浏览。选中[55 炮](shot-shop-dry86.jpg)后查看试装图和还差的 160 G。45 炮换 55 炮，基础攻击从 80 到 120，林生试驾从 88 到 132。灰色条目按确认只发出拒绝音。
2. 持有 59.8 G 时，[满装甲的归途](shot-shop-full86.jpg)还差 160.2 G，需要卸下 40 SP。[喷火](shot-shop-slot86.jpg)还差 190.2 G，底盘也没有对应安装位。不会展示无法装到这辆车上的武器图。
3. [人物短枪](shot-shop-short86.jpg)还差 10 G，可先比较攻击和范围。移动到[皮衣](shot-shop-vest86.jpg)，可见防御 6 → 12、预计结余 10 G。返回不扣钱。
4. [确认购买并装备](shot-shop-confirm86.jpg)前显示付款前后余额。[成交回执](shot-shop-receipt86.jpg)单独交代旧炮和余弹去向。移到[下一件](shot-shop-next86.jpg)后，收据收起，改看发动机承载。
5. 满装甲且钱足够时，[二次确认](shot-shop-armor86.jpg)默认选中「取消」。[取消回到货架](shot-shop-cancel86.jpg)后仍有 1660 G 和 405 SP。重新选择并同意[卸甲换装](shot-shop-unload86.jpg)，再开[探索菜单](shot-shop-fitted86.jpg)，余额为 1440 G，装甲 365/365，主炮 32/32 发。

[交易规则](../../../client/tests/v1-town-navigation.test.cjs)与[柜台输入](../../../client/tests/v1-cocos-ui.test.cjs)另覆盖小数余额、零结余、强行提交时拒绝交易、手柄和触摸输入事件、竖屏重排及收据消失。

## 实验室轻点走格

**从标题开始的连续试玩**　Creator 预览 `26677584bf5d`，从「实验室序章」开始，跳过开场，未读入测试进度。

1. [出生时面朝东](shot-tap-lab87.jpg)，[轻点右键走一格](shot-tap-lab-east87.jpg)。再向右两格，[轻点上键原地转身](shot-tap-lab-turn87.jpg)，按 E 取走[父亲的工具包](shot-tap-lab-pack87.jpg)。
2. 到[隔离观察窗](shot-tap-alarm87.jpg)听见警报。向右走到[断电的门](shot-tap-block87.jpg)前，轻点左键再按 E，[电缆接好](shot-tap-repair87.jpg)。穿过门，乘升降台进[维护库](shot-tap-lift87.jpg)。
3. 在[开关前](shot-tap-console87.jpg)[启动备用供电](shot-tap-power87.jpg)，再查[车辆状态终端](shot-tap-terminal87.jpg)。向左一格，转身朝上，按 V [登车](shot-tap-garage87.jpg)。驶到[转运闸门](shot-tap-gate87.jpg)，向右进入[转运装配层](shot-tap-out87.jpg)。
4. [迎战 H-07](shot-tap-first87.jpg)，[选目标时显示 12 → 11 发](shot-tap-target87.jpg)，[第一发造成 83 伤害](shot-tap-round87.jpg)。[第二发击破](shot-tap-win87.jpg)，[角色升至 2 级，驾驶保持 4 级并获得 8 点熟练度](shot-tap-growth87.jpg)。
5. [07 机关炮装上副炮位](shot-tap-loot87.jpg)，主炮仍有 10 发，对比[刚装好](shot-tap-equip87.jpg)与[轻点右键之后](shot-tap-after87.jpg)，地面的白线只移动了一格。

**战车店分段试玩**　用临时队伍检查屏幕方向键与键盘。人物从[停车格](shot-tap-start87.jpg)向上[走一格](shot-tap-up87.jpg)，按 E [进入商店](shot-tap-shop87.jpg)。退出后轻点下键[只转身](shot-tap-turn87.jpg)，再点一次[回到车旁](shot-tap-return87.jpg)。[登车](shot-tap-aboard87.jpg)后可以向西[走一步](shot-tap-west87.jpg)再[走一步](shot-tap-west2-87.jpg)。临时队伍已移除。

[输入回归](../../../client/tests/v1-cocos-ui.test.cjs)覆盖松手保留连续移动的位置、再次轻点、切换方向、菜单与调查中断、触摸取消、失焦和模拟手柄断开。

## 等级与熟练度分栏

Creator 预览 `de6dded32da0`。从标题新建「实验室序章」档，沿用[上一段路线](#实验室轻点走格)再次击败 H-07。

- [胜利结算](shot-skill-win88.jpg)后按 M 看[本战成长](shot-skill-growth88.jpg)。林生获得 65 经验，角色 1 → 2 级，HP 上限 80 → 86。驾驶仍是 4 级，两次命中合计获得 8 点熟练度，当前进度 8/16，车载攻击仍加 10%。左列里只有角色等级变色。
- 返回地图，安装 07 机关炮。按 J 打开[旅行手记](shot-skill-journal88.jpg)里的[上场战报](shot-skill-report88.jpg)，按右键看[成长记录](shot-skill-book88.jpg)。驾驶这一行写「驾驶 Lv.4　熟练度 +8」。主炮从 12 发减到 10 发。
- 按 T 进入[人物与装备](shot-skill-status88.jpg)。林生是驾驶员，角色 2 级，驾驶 4 级，维修 1 级，战斗 2 级。三项职业熟练度分别是 8/16、0/4 和 0/8。

[成长测试](../../../client/tests/battle-party.test.cjs)还覆盖角色和驾驶同时升级、只升驾驶、只涨熟练度、倒地和满级。驾驶 98 级离封顶还差 1 点时，即使命中通常能获得 4 点，结算也只加 1 点。

## 路签记录仪带路回家

在 Creator 预览 `5d73c88e3d75` 从标题选「实验室序章」，从头走到父亲修理铺。下列返乡记录来自同一次新游戏。没有写入手动存档。

1. 击败 H-07 后查看[战利品](shot-home-reward89.jpg)。按 M 看[装配层路线](shot-home-mixed89.jpg)，沿黄线开 12 格，到[青框（20,9）](shot-home-park89.jpg)按 V。[下车后](shot-home-walk89.jpg)沿青线步行 5 格，按 T 核对[当前目标](shot-home-task89.jpg)，朝北按 E [拉下开关](shot-home-switch89.jpg)。
2. 绕路调查[废料工具柜](shot-home-cabinet89.jpg)，再按 M [找车](shot-home-supplies89.jpg)。回到车上查[道具](shot-home-pag89.jpg)，用一份 PAG40，[装甲从 20 恢复到 60 SP](shot-home-used89.jpg)。沿[东侧坡道](shot-home-ramp89.jpg)出厂。
3. 出厂后先到[回收工所在的路口](shot-home-recycler89.jpg)，听到[父亲在找人](shot-home-news89.jpg)。从（31,35）到[锈河镇](shot-home-town89.jpg)走大路 52 格，在[西桥头](shot-home-cross89.jpg)还剩 36 格，继续[过桥](shot-home-bridge89.jpg)。
4. 在[镇外](shot-home-edge89.jpg)遇到拾铁巨蚁和酸囊杀人虫。选[07 机关炮](shot-home-secondary89.jpg)，[先瞄准酸囊杀人虫](shot-home-aim89.jpg)。[第一轮](shot-home-miss89.jpg)结束后，[第二轮](shot-home-retry89.jpg)仍选中副炮。[第三轮](shot-home-round89.jpg)结束后[获得 28 G 和 24 经验](shot-home-win89.jpg)，主炮仍有 10 发。[成长页](shot-home-growth89.jpg)显示林生仍是 2 级，驾驶 4 → 5，车载攻击加成 10% → 11%。
5. 战后按 M，[离镇门还有 2 格](shot-home-resume89.jpg)。[横过门前](shot-home-under89.jpg)没有误入镇子，朝北进镇。按[镇内路线](shot-home-shop89.jpg)到修理铺，再按[室内路线](shot-home-father89.jpg)开到父亲身旁，[下车](shot-home-on-foot89.jpg)后[交谈](shot-home-talk89.jpg)。听到父亲说[「你坐着，汤我给你端。」](shot-home-soup89.jpg)，继续到[归途篇完成](shot-home-final89.jpg)。退出[修理铺菜单](shot-home-done89.jpg)，按 T 确认[自由出发](shot-home-result89.jpg)。
6. 转身向东调查工具箱，[拿到参丸和父亲的纸条](shot-home-chest89.jpg)。关掉对话后[箱盖保持打开](shot-home-open89.jpg)，再按 E [只提示空箱](shot-home-empty89.jpg)。按 M 恢复[普通地标目录](shot-home-untracked89.jpg)，空箱与停车点均可见。

**另测折返**　把战车留在装配层，人走回实验室。此前[闸门要求驾车](shot-home-locked89.jpg)，[地图也无法指路](shot-home-blocked-map89.jpg)。修正后可[步行向东一格](shot-home-transfer89.jpg)回到[装配层](shot-home-unlocked89.jpg)。从「乘降」查看[停车点与步行路线](shot-home-find89.jpg)，回到车旁[重新登车](shot-home-reboard89.jpg)。另一次新档在办公室看完记录后，[从（27,4）折返](shot-home-return89.jpg)，可以[走回车旁](shot-home-at-car89.jpg)。

[路线与旧档测试](../../../client/tests/v1-chapter.test.cjs)覆盖首次出库、首战前后折返、偏离主路、途经镇口和旧档恢复。[界面与音效测试](../../../client/tests/v1-cocos-ui.test.cjs)覆盖横竖屏、手动追踪、菜单返回、首次开盖只响一次和读档后调查空箱。

## 开闸与补给

在 Creator 内置浏览器用临时进度分段检查北岸回收厂。按 E 后仍可走动，提示框不需要额外确认。测试进度已移除。

- **手摇开关**　首次开闸时，[第一行显示「得到PAG40、参丸」](shot-gate-gate90.jpg)，第二行提示按 M 找车、V 登车。战车在装配层有磨损时，[一并显示修复结果](shot-gate-repair90.jpg)。
- **人物道具已满**　[开闸后两件补给都留在开关旁](shot-gate-full90.jpg)。按 Z → 道具，查看[参丸 ×8](shot-gate-pack90.jpg)。给林生用一颗，[HP 从 40 回到 80，参丸剩 7 颗](shot-gate-eat90.jpg)。再按 E [取回补给](shot-gate-take90.jpg)。继续调查[只显示闸门已开](shot-gate-repeat90.jpg)。道具页显示[随身 8 件、车上 1 件](shot-gate-result90.jpg)。
- **车载道具已满**　[显示车载道具已满，战车磨损已修复](shot-gate-car90.jpg)。回车旁腾出一格再回来领取，或者先驾车离厂。
- **折返**　首次驾驶通过转运闸后，[车辆状态终端](shot-gate-terminal90.jpg)会提示步行也能回装配层。锈河开局仍显示父亲签过字的出库记录。

[逻辑回放](../../../client/tests/v1-chapter.test.cjs)在人物和车辆分别满包时检查离厂、回领与存读档。已开闸且没有待领记录的旧档不会重复得物。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)检查横竖屏提示、首次领物声、满包开闸声和重复调查。

## 工厂工具柜与南路补给箱

Creator 内置浏览器分段试玩。使用临时进度检查五处箱柜、旧林遗址和回潮堤站，未写入玩家存档。工厂段分别设置了首战前和首战后的剧情标记，未重演战斗。

| 地点 | 实机画面 | 取物方式 |
| --- | --- | --- |
| 北岸回收厂（23,17） | [原灰色地块](shot-supply-cabinet-old91.jpg)、[关闭](shot-supply-cabinet-start91.jpg)、[调查结果](shot-supply-cabinet-get91.jpg)、[开盖](shot-supply-cabinet-after91.jpg) | [首战前保持关闭](shot-supply-locker-get91.jpg)。打完 H-07 后，步行或[驾车](shot-supply-car-get91.jpg)取 PAG40 和可回收废料。[再查](shot-supply-cabinet-again91.jpg)不重复发放，按 M 看[空柜位置](shot-supply-cabinet-map91.jpg)。 |
| 风阀试车场（6,15） | [原地标](shot-supply-wind-old91.jpg)、[关闭](shot-supply-wind-start91.jpg)、[开启](shot-supply-wind-get91.jpg)、[地图](shot-supply-wind-map91.jpg) | 徒步进窄道，取参丸和可回收废料。 |
| 废油分离场（19,14） | [卸油台工具匣](shot-supply-oil-get91.jpg) | 下车调查，窗口上移让出箱子。 |
| 沉井水道（17,5） | [北闸密封箱](shot-supply-water-get91.jpg) | 位于地图北部，窗口靠下，人物和箱子都可见。 |
| 断桥货场（12,11） | [西货栈值班柜](shot-supply-depot-get91.jpg) | 取完显示「空柜」。 |

**差一格时当场整理**　风阀试车场的维护箱里有两件物品。林生只剩一格，按 E 后[箱子保持关闭](shot-supply-low-get91.jpg)，按 Z 选[整理背包](shot-supply-low-sort91.jpg)。从[7/8 的库存](shot-supply-low-bag91.jpg)里[使用参丸](shot-supply-low-options91.jpg)，HP 从 22 恢复到 80，库存[变为 6/8](shot-supply-low-used91.jpg)。按 X [返回原箱](shot-supply-low-ready91.jpg)，确认[取出补给](shot-supply-low-receive91.jpg)。[再查只提示空箱](shot-supply-low-repeat91.jpg)，[库存为参丸 ×7 和一件可回收废料](shot-supply-low-final91.jpg)。

**暂时不取**　工厂工具柜遇到[满包](shot-supply-full-get91.jpg)时，选择[稍后再取](shot-supply-full-sort91.jpg)，[柜门仍关闭](shot-supply-full-after91.jpg)。如果满的是车载道具，回到战车旁才可整理。回潮堤站的旧筒里有任务用的密封圈。[没有空位](shot-supply-reeds-get91.jpg)或[只剩一格](shot-supply-seven-get91.jpg)时都先取出密封圈，补给留在原处。

**搜过的地点**　[旧林聚落遗址](shot-supply-world-get91.jpg)一次取得可回收废料 ×2，[区域地图](shot-supply-world-map91.jpg)保留地名并标记「已搜」。埋藏物仍需探测或调查，不会因这项标记提前显示。

[地图与存档检查](../../../client/tests/field-chest-visuals.test.cjs)覆盖原先 61 个实体箱和这 5 个箱柜。[Creator 界面检查](../../../client/tests/v1-cocos-ui.test.cjs)逐处验证场景图块与调查图标同步、关闭及开启状态、连续点击只领取一次、首次领取只响一次和横竖屏位置。[修泵流程](../../../client/tests/v1-chapter-side-stories.test.cjs)检查满包、拿密封圈、修泵、读档和回取。

## 脚下埋藏物和锁具

Creator 内置浏览器分段试玩，使用临时进度设置位置、持有物品和体力，没有覆盖玩家存档。地下物资只有步行站到对应格才能取出。埋藏战车保留独立的挖掘与登记步骤。

**回潮堤站河边（13,9）**　之前背包只剩一格，按 Z 确认[空位提示](shot-dig-mud-before92.jpg)后[直接回到地图](shot-dig-mud-dismiss92.jpg)。现在可以从九格菜单选「调查」，再选[整理背包](shot-dig-mud-sort92.jpg)。林生原本有[6 颗参丸和探测仪](shot-dig-mud-bag92.jpg)，用掉一颗后[背包剩两格](shot-dig-mud-heal92.jpg)。按 X 回到原处，选[挖出物资](shot-dig-mud-ready92.jpg)，[一次取走两件废料](shot-dig-mud-take92.jpg)。选「稍后再取」保留地里的物品。

**急救铺门前（11,3）**　面向西边的急救铺，探测仪报告[脚下有信号](shot-dig-rag-scan92.jpg)。选「调查脚下」只查[泵工的油布包](shot-dig-rag-check92.jpg)。[背包已满](shot-dig-rag-sort92.jpg)，整理后[取出笔记](shot-dig-rag-take92.jpg)。没有移动，再按 Z 时[默认调查前方的急救铺](shot-dig-rag-next92.jpg)。

**沉井水道（17,8）**　[没带扳手](shot-dig-locked92.jpg)时，货柜留在原地。领队带上扳手后[还差一格](shot-dig-wrench-sort92.jpg)，[背包中有七颗参丸和扳手](shot-dig-wrench-bag92.jpg)。用一颗参丸，按 X [回到货柜](shot-dig-wrench-ready92.jpg)，[得到象牙](shot-dig-wrench-take92.jpg)。[扳手仍在身上](shot-dig-wrench-final92.jpg)，下次还能用。

**断桥货场（26,16）**　领队的八格装着七颗参丸和一把钥匙，调查[地下金库](shot-dig-vault92.jpg)时钥匙折在锁里，腾出的那一格放进金棒。[领取后仍是八件](shot-dig-vault-final92.jpg)，无需丢弃任何物品。

[地点和库存检查](../../../client/tests/chapter-freight.test.cjs)逐处核对 13 处埋藏物、容量、读档、领队工具和二次调查。[界面检查](../../../client/tests/v1-cocos-ui.test.cjs)验证 E、九格菜单和探测仪三种入口，检查横竖屏下人物位置、取消后重试和连续点两次。首次取出埋藏物播放拾取声，地面实体箱柜用开箱声。音效由自动化记录触发次数，未用外接扬声器试听。

## 锈河新档开箱

从 Creator 普通试玩标题页选「锈河出发」，快捷取名阿岚，跳过开场。以下两次试玩都没有载入临时进度或手动保存。

1. 在[父亲修理铺](shot-dig-start92.jpg)先转向右边，按 Z 打开[九格菜单](shot-dig-home-menu92.jpg)，选「调查」[取一颗参丸](shot-dig-home-tool92.jpg)。从父亲左侧绕到[右上角旧木箱下方](shot-dig-home-before92.jpg)，朝上按 E，[取到探测仪](shot-dig-home-probe92.jpg)。按 X 后[两只箱子保持打开](shot-dig-home-open92.jpg)。
2. 再次打开[九格菜单](shot-dig-home-empty-menu92.jpg)，目标已变成「空箱」。[不再发放探测仪](shot-dig-home-empty92.jpg)，按 Z 还能[重读沙脊手绘图](shot-dig-home-map92.jpg)。与父亲交谈后[出门](shot-dig-home-out92.jpg)再[进屋](shot-dig-home-return92.jpg)，两只箱子都还开着。
3. 修理铺东边两只箱子紧挨着。首次走查时，南边[回收箱的名字](shot-dig-street-before92.jpg)和[取完后的空箱名牌](shot-dig-street-south92.jpg)都压在上方的药箱上。往北走一格后才能看清[药箱还没开](shot-dig-street-north92.jpg)。
4. 调整后重新从标题开局。从[西边](shot-dig-street-fixed92.jpg)面对回收箱，名牌移到下方。按 E [取出废料](shot-dig-street-fixed-lid92.jpg)，上方药箱仍然关着。分别从[南方](shot-dig-street-fixed-below92.jpg)和[东方](shot-dig-street-fixed-east92.jpg)面对空箱，名牌不挡人物和另一只箱子。向北一步再向西，用九格菜单[取出参丸](shot-dig-street-loot92.jpg)，转身查看[两个开着的箱盖](shot-dig-street-done92.jpg)。

[名牌位置测试](../../../client/tests/v1-field-projection.test.cjs)核对三个朝向、世界和视口两种定位方式、开启前后共 12 种组合。[试听开箱声](../../../art/field_audio/chest-open.wav)。

## 自动作战与弹药选择

**锈河新档**　从标题页开始，找父亲和回收工，[领到首车](shot-battle-start93.jpg)后向南走。[初遇拾铁巨蚁](shot-battle-before-start93.jpg)时主炮有 12 发，[特种弹未装填](shot-battle-before-shells93.jpg)，[弹种清单](shot-battle-before-ammo93.jpg)里的数量都是零。手动选主炮，[预告 12 → 11 发](shot-battle-before-target93.jpg)，按 X [仍有 12 发](shot-battle-before-cancel93.jpg)。第二次确认后，[45 炮打出 88 点伤害](shot-battle-before-fire93.jpg)，剩 11 发，[结算得 12G、10 经验和一件废料](shot-battle-before-result93.jpg)。

**普通试玩复验**　恢复本地试玩版 `3c103899c48c` 后从标题页重新领车。锈河第一场野战中，[副炮优先](shot-battle-fresh93.jpg)识别出初始车没装副炮，[按 Z 开始](shot-battle-fresh-preview93.jpg)后使用 45 炮，[击破巨蚁](shot-battle-fresh-fire93.jpg)，88 点伤害，剩 11 发，与上面的手动攻击一致。随后[返回地图](shot-battle-fresh-result93.jpg)。

**断桥货场**　下面各次从临时进度往东走一步，挑战[拆桥行者和两只拾铁巨蚁](shot-battle-freight93.jpg)。按数字 6 进[辅助](shot-battle-aux93.jpg)，5 打开自动作战。上下键只切换预告，X [退回原选项](shot-battle-back93.jpg)。原先的[演出设置 → 自动指令](shot-battle-legacy93.jpg)继续按火力优先行动。

| 测试条件 | 选择与结果 |
| --- | --- |
| 45 炮、格林炮、五发普通弹和一发破片弹 | [副炮优先](shot-battle-tactics93.jpg)和[不耗弹](shot-battle-no-ammo93.jpg)都标出两只巨蚁。切到[火力优先](shot-battle-normal93.jpg)，45 炮瞄准拆桥行者，预告 5 → 4 发 |
| 确认不耗弹，开火中按 X | [两支箭头](shot-battle-free-preview93.jpg)对应[两次命中判定](shot-battle-free-fire93.jpg)。第一只受伤 82 点，第二只未命中。[次回合恢复手动](shot-battle-free-after93.jpg)，五发普通弹和一发特种弹都保留 |
| 无副炮，只剩一发普通弹 | [不耗弹置灰](shot-battle-dry-menu93.jpg)，按 2 说明[副炮未装](shot-battle-dry-denied93.jpg)。按 1 让[45 炮发射最后一发](shot-battle-dry-preview93.jpg)，[第二回合停火](shot-battle-dry-after93.jpg)，驾驶员仍在车上 |
| 普通弹打空，另有两发钻壳弹 | [默认停在返回](shot-battle-empty-menu93.jpg)，主动选[火力优先](shot-battle-reserve93.jpg)才会考虑特种弹。确认后趁预告按 X，[两发都还在](shot-battle-empty-cancel93.jpg) |
| 副炮损坏、体力低、徒步 | [副炮大破](shot-battle-broken93.jpg)时不耗弹无法启动。带着参丸且只有 20 HP 时，[副炮优先暂停等候](shot-battle-med93.jpg)，[火力优先预告回复到 80 HP](shot-battle-med-standard93.jpg)。[徒步时用人物武器](shot-battle-foot93.jpg) |

[三人队伍逻辑测试](../../../client/tests/battle-party.test.cjs)核对格林炮群攻、机械师徒步攻击和格斗家缺弹时保留前两人的指令。[界面测试](../../../client/tests/v1-cocos-ui.test.cjs)模拟键盘、手柄、触控、敌情进退、预告接管和四种窗口尺寸。截图来自 Creator 内置浏览器试玩，未用实体手柄或手机。

## 机械师野外维修

在 Creator 内置浏览器用临时进度检查北岸回收厂附近的三人队伍。归途剩 7 SP、9 发普通弹，发动机大破，45 炮破损。阿岚有一块花板，乔临带着修理箱。温缆的维修熟练度从 100 点开始，距离 8 级还差 12 点。先在回收厂门前检查确认和取消，再将同样的车损放到南边旧路，验证当场修好后能继续行驶。

1. **抛锚。** 向南开车会[提示发动机损坏](shot-repair-stop94.jpg)。按 I，[整备显示两处战损](shot-repair-menu94.jpg)。选「野外维修」，[发动机置灰](shot-repair-low94.jpg)，右窗说明维修 7 级还不能处理大破。主炮仍可修理。
2. **修炮。** 移到[45 炮](shot-repair-gun94.jpg)，右窗会显示乔临的修理箱、余弹 9 发和维修等级 7 → 8。[确认后维修升到 8 级](shot-repair-rank94.jpg)，花板保留。角色经验和等级另算。
3. **抢修。** 选[发动机](shot-repair-confirm94.jpg)后按 X，[仍是大破](shot-repair-cancel94.jpg)。重新确认，[大破降为破损](shot-repair-step94.jpg)。南路实测在这一步就能[开车向南走三格](shot-repair-moved94.jpg)。[再看整备](shot-repair-ready94.jpg)只剩一处破损。
4. **修好。** 在路旁[再次选发动机](shot-repair-report94.jpg)，[确认一次维修](shot-repair-second94.jpg)后[恢复正常](shot-repair-done94.jpg)。退出查看[装甲和余弹](shot-repair-checked94.jpg)，数字没变，附近没有受损部件时入口收起。[继续向东行驶](shot-repair-drive94.jpg)。
5. **只带花板。** 另开一局，[修理前预告花板 1 → 0](shot-repair-board94.jpg)。[确认扣除一块](shot-repair-used94.jpg)，按 Z 查看剩下的发动机，[提示去工具店买工具](shot-repair-missing94.jpg)，不多练一次维修。
6. **整车磨损。** 车辆磨损达到 40 时，[行驶时提示拖车](shot-repair-tow94.jpg)。即使温缆已有 8 级且队里有修理箱，[仍须交给工坊](shot-repair-wear94.jpg)。

[逻辑测试](../../../client/tests/v1-party-field.test.cjs)覆盖默认优先修理箱、手动指定花板、工具丢失、不在车旁、租车、机械师倒地、缺弹、其他部件仍大破和熟练度封顶。[输入测试](../../../client/tests/v1-cocos-ui.test.cjs)检查四种窗口尺寸、模拟手柄取消、触屏连点、修到一半存读档、工具用尽以及独立的角色等级。[行驶测试](../../../client/tests/travel-system.test.cjs)核对整格与连续移动的底盘、发动机、C 装置和工坊提示。

## 父亲修理铺选车拖回

在 Creator 内置浏览器用临时进度检查三辆车。归途占了锈河镇停车区的左上格，工坊备车留在镇内。巡路车因磨损和部件损坏停在锈河地区 (31,37)，主角步行找父亲。车队持有 620 G。

1. **选车**　按 E 和父亲说话。选「维修与拖车」，移到[镇外的巡路车](shot-tow-select95.jpg)。右窗显示地图、位置、7 SP 和 9 发余弹。此时不能直接维修。
2. **拖回**　[确认窗](shot-tow-quote95.jpg)写明 0 G、目的地锈河镇 (15,23) 和维修另办。按 X 返回再确认，[光标回到维修](shot-tow-parked95.jpg)，发动机和主炮仍大破，磨损仍为 40。
3. **维修**　[查看车损](shot-tow-inspect95.jpg)，按 X 取消，重新确认。[维修回执](shot-tow-done95.jpg)和[返回后的车况](shot-tow-list95.jpg)分别核对车辆、钱、装甲和余弹。两项服务都已置灰。
4. **取车**　出门向东，两辆车[并排停在白线内](shot-tow-bay95.jpg)。走到右车的上方按 V，[登上巡路车](shot-tow-board95.jpg)。[向东开出车位](shot-tow-move95.jpg)再按 Z，[状态窗](shot-tow-status95.jpg)显示巡路车行驶中、7/495 SP、主炮 9/32 发和 620 G。

[自动化用例](../../../client/tests/v1-cocos-ui.test.cjs)核对手柄和键盘返回、触摸确认、音效触发、部件实例、租车和原车不变、存档读回、非本镇维修限制和四格车位满后的处理。[地图检查](../../../client/tests/v1-town-navigation.test.cjs)核对三镇停车区四格均使用图块 748。

## 工坊车辆辨识

在 Creator 内置浏览器按临时进度分段检查。归途、巡路车和工坊备车同用轻型底盘，分别是绿色、铜色和蓝色。车名跟随存档，车身与主炮颜色跟随车型。副炮和 S-E 保留武器原色。

1. **车旁认车**　先对比[三车并排](shot-paint-parking97.jpg)。加入名牌后，在中间的[巡路车](shot-paint-name97.jpg)旁往东走一格，名牌变成[工坊备车 · 租](shot-paint-rent97.jpg)。按 V 登车，按 Z 查看[备车图标与租赁状态](shot-paint-blue97.jpg)。名牌只显示当前候选，避开人、车和其他标牌。
2. **地图与状态**　驾驶[铜色巡路车](shot-paint-ranger97.jpg)后在状态里看[巡路车的 45 炮](shot-paint-profile97.jpg)，再看[蓝色工坊备车](shot-paint-loaner97.jpg)的 45 炮和 09 机关炮。
3. **换炮**　锈河战车店东侧柜台给巡路车[试装 55 炮](shot-paint-shop97.jpg)，选[购买并装备](shot-paint-confirm97.jpg)，[回执](shot-paint-receipt97.jpg)显示支付 220 G，旧炮余弹 8 发。退出柜台再查[实装状态](shot-paint-gun5597.jpg)，55 炮满仓 32 发，主炮攻击 132。
4. **换驾**　锈河镇[三车并排](shot-paint-crew97.jpg)，[阿岚驾驶归途，温缆驾驶巡路车，乔临驾驶工坊备车](shot-paint-party97.jpg)。选「乘降 → 温缆 → 与阿岚换车」核对[攻击变化](shot-paint-swap97.jpg)。[转弯后的车队](shot-paint-swapped97.jpg)由铜色巡路车领队，三车分别剩 8、12 和 5 发。
5. **战斗**　另在[断桥货场东桥头](shot-paint-road97.jpg)带三辆车向东走，遭遇[拆桥行者和拾铁巨蚁](shot-paint-battle97.jpg)。蓝色备车仍有副炮，三辆车的主炮和底盘配色与出战前一致。

[战车图鉴](../../../art/vehicle_armament_v2/map-hd/preview.html#workshop)选择「工坊车与归途」，可切换四向、行驶和主炮。内置浏览器不允许直接打开本地 HTML，离线页只测试了[配装数据、两帧四向和分层绘制指令](../../../client/tests/vehicle-map-models.test.cjs)。以上画面来自 Creator。[界面回归](../../../client/tests/v1-cocos-ui.test.cjs)另测换装预览和战斗节点从战车切到怪物、命中特效时的颜色重置。

## 锈河战车店分柜与答疑

Creator 3.8.8 内置浏览器分段试玩。使用临时车队进度，在右柜连续完成问话、换炮、核对付款和转身找左柜。其他城镇与回家前的剧情分别用临时进度检查。

1. [左柜整备员](shot-counter-left98.jpg)补甲、装弹、修车，[右柜炮匠阿桐](shot-counter-right98.jpg)卖炮和发动机。选「打听消息」查看[三辆车的主炮、余弹和余重](shot-counter-fleet98.jpg)。阿桐[解释换炮](shot-counter-gun98.jpg)后按 Z 回到原问题，按 X 回上层。
2. 选巡路车，购买并装备 55 炮。[收据](shot-counter-receipt98.jpg)显示 620 G 花去 220 G，旧 45 炮带 8 发入库。[换装后的读数](shot-counter-changed98.jpg)为 32/32 发，余重从 4300 kg 降至 3900 kg。归途和租车各自保留 12 发、5 发。
3. [报平安前](shot-counter-early98.jpg)先回父亲的修理铺。回家后阿桐会解释 [S-E 空仓和装弹地点](shot-counter-se98.jpg)。[左柜话题](shot-counter-leftNews98.jpg)保留铆牙线索，可另选[问怎么补给](shot-counter-supply98.jpg)。两边读到的巡路车数据一致。
4. [松原](shot-counter-pine98.jpg)、[鸣沙](shot-counter-dune98.jpg)各用原来的整备员和单柜。三辆车停在锈河，进入[松原消息页](shot-counter-remote98.jpg)只显示当地话题。[锚湾港洛师傅](shot-counter-port98.jpg)沿用港口装备商的对白。[南岸掌事](shot-counter-camp98.jpg)使用地图上的站立帧。
5. 全表查到 14 个战车柜台，均有 NPC 绑定。缺少专属头像的 64 个配置中，63 个能使用对应的地图角色，电台里的闻苇尚未露面，保留通用头像。见[柜台逻辑](../../../client/tests/v1-town-navigation.test.cjs)和[地图角色、头像缓存与资源释放测试](../../../client/tests/v1-cocos-ui.test.cjs)。

6. 回家后右柜第一条话题跟随铆牙的任务状态。[铆牙仍在料场](shot-counter-clue98.jpg)时，阿桐讲起一根被夹扁的炮管。[待领赏](shot-counter-pending98.jpg)时她指出猎人公会位置，金额从赏金表读取。[领赏后](shot-counter-claimed98.jpg)她提到回收队拖回的夹爪。三种状态分别用临时进度检查。[地表对话测试](../../../client/tests/v1-field-sites.test.cjs)核对 31 位消息来源的台词各不相同。

## 战斗换驾

Creator 3.8.8 内置浏览器用临时车队进度，从断桥货场东行触发拆桥行者与两只拾铁巨蚁。战车店已给巡路车买好 55 炮。以下截图来自两次同条件试玩，换驾与开炮均用实际按键操作。

1. [开战](shot-combat-swap-start99.jpg)时阿岚驾驶绿色归途，温缆驾驶铜色巡路车，乔临驾驶蓝色工坊备车。打开「辅助 → 乘降」，[选择温缆](shot-combat-swap-preview99.jpg)时阿岚主炮攻击从 88 升至 132，温缆从 123 降至 82。[选择乔临](shot-combat-swap-third99.jpg)时，两名驾驶员交换的都是 45 炮，攻击各自不变。
2. [已下令](shot-combat-swap-queued99.jpg)时，两人的车名出现在队伍栏，轮到乔临下令。按 X [撤回两人指令](shot-combat-swap-undo99.jpg)，重新打开乘降仍选中温缆。再次确认，由乔临独立发射一枚普通弹。
3. [换驾演出](shot-combat-swap-action99.jpg)显示双方姓名和接手的车辆。第二回合主炮分别剩 32、12、4 发。[之前的长战报提示](shot-combat-swap-after99.jpg)会遮住武器数据，现已保留[横屏炮型、弹数和攻击](shot-combat-swap-firepower99.jpg)以及[竖屏武器栏](shot-combat-swap-vertical99.jpg)。
4. 换成竖屏后[查看换回原车的火力](shot-combat-swap-reverse99.jpg)，取消，回到横屏并[瞄准拆桥行者](shot-combat-swap-aim99.jpg)。[三车各开一炮](shot-combat-swap-fired99.jpg)后依次剩 31、11、3 发。

自动回归另查[战后存档和车载装备编号](../../../client/tests/v1-party-field.test.cjs)、[锚链与车体着火](../../../client/tests/lock-battles.test.cjs)、[换驾资格与同回合抢修](../../../client/tests/battle-party.test.cjs)和[横竖屏、撤回和长战报](../../../client/tests/v1-cocos-ui.test.cjs)。两名驾驶员各消耗一回合，抢修、锚链和车体火焰仍作用于原车。

## 换驾当回合的战斗补给

Creator 内置浏览器在断桥货场使用三份临时车队进度。第一场让温缆和乔临换驾，第二场给巡路车预设三回合酸蚀，再让温缆和阿岚换驾。

1. **先补甲再换驾**　阿岚[选择巡路车](shot-convoy-aid-select100.jpg)，预告从 65 SP 补到 105 SP。[队伍栏](shot-convoy-aid-queued100.jpg)和[撤回提示](shot-convoy-aid-undo100.jpg)均指向巡路车。按 X 后再开道具，[仍选中巡路车](shot-convoy-aid-restored100.jpg)。再次下令，让[温缆和乔临换驾](shot-convoy-aid-other100.jpg)。[第二回合](shot-convoy-aid-result100.jpg)乔临驾驶的巡路车有 105 SP、32 发，温缆的工坊备车仍为 45 SP、5 发。
2. **先换驾再除酸**　阿岚与温缆已下令换驾。乔临的[石蜡](shot-convoy-aid-acid100.jpg)只有巡路车可以用，[PAG40](shot-convoy-aid-count100.jpg)可用于三辆战车。[补甲预览](shot-convoy-aid-handover100.jpg)提示将由阿岚接手。退回后选石蜡，核对[横屏](shot-convoy-aid-rinse100.jpg)与[竖屏](shot-convoy-aid-vertical100.jpg)的选车、驾驶员和除酸提示。[战报](shot-convoy-aid-applied100.jpg)写明乔临为巡路车使用石蜡。[下一回合](shot-convoy-aid-clear100.jpg)阿岚驾驶巡路车，已无车体酸蚀。

3. **人车混编**　第三场让温缆徒步参战。阿岚在车上打开药箱，[温缆的 HP 预告为 22 → 62](shot-convoy-aid-kit100.jpg)。[轮到温缆](shot-convoy-aid-walker100.jpg)时能看到阿岚选中了她，但[她无法自行取用车上的药箱](shot-convoy-aid-carried100.jpg)。[巨蚁咬掉 5 HP](shot-convoy-aid-bite100.jpg)后她还剩 57。第二回合阿岚的车上[仍有一个药箱](shot-convoy-aid-reused100.jpg)，再用一次[只补缺少的 5 HP](shot-convoy-aid-five100.jpg)。

[战斗回归](../../../client/tests/battle-party.test.cjs)交叉检查两种下令顺序下的 PAG40、石蜡、药箱和参丸。[Creator 界面测试](../../../client/tests/v1-cocos-ui.test.cjs)另测手指重复松开不重复确认、撤回不扣库存，只有下令者车上的 PAG40 被消耗。

## 南线两件人物装备

Creator 内置浏览器分段试玩。两家店各从 3200 G 开始。两场战斗分别使用已买下并装备其中一件的临时进度，从疏林边缘 (81,65) 向东遇到酸囊杀人虫和拾铁巨蚁。阿岚初始 31/224 HP，第一回合均防御，第二回合均剩 29 HP。

| 穿戴 | 本镇试装和购买 | 第二回合的参丸 | 身上酸蚀 |
| --- | --- | --- | --- |
| 防潮手套 | [锚湾港，防御 30 → 39](shot-coastal-gear-gloves101.jpg)，[付 750 G，余 2450 G](shot-coastal-gear-bought101.jpg) | [29 → 129 HP](shot-coastal-gear-ordinary101.jpg) | [手套缩短到 2 回合](shot-coastal-gear-acid101.jpg) |
| 急救背带 | [白垒，防御 30 → 49](shot-coastal-gear-harness101.jpg)，[付 1600 G，余 1600 G](shot-coastal-gear-wear101.jpg) | [29 → 149 HP](shot-coastal-gear-bonus101.jpg)，[战报恢复 120 HP](shot-coastal-gear-restore101.jpg) | 3 回合 |

白垒购买后立刻打开探索菜单，参丸从 [31 预览到 151 HP](shot-coastal-gear-field101.jpg)，[实际恢复 120 HP](shot-coastal-gear-fieldDone101.jpg)。[商店回归](../../../client/tests/southern-gear.test.cjs)另查少 1 G 时拒绝交易、异地货架、读档和卸装。[战斗回归](../../../client/tests/special-shells.test.cjs)区分新旧酸蚀、人物和车体，检查四种药的恢复上限、再生丸和车载药箱。

## 鸣瀑双程救援索

Creator 3.8.8 本机预览，分段临时进度。锈河购入的巡路车用作故障车，归途携带救援索。

- 鸣瀑南岸　[第二趟吊药箱](shot-falls-winch-second102.jpg)后听邹钩[交代停车位置](shot-falls-winch-offer102.jpg)，自有车停在身边，再交谈[领取](shot-falls-winch-claim102.jpg)。[绳盘装车](shot-falls-winch-received102.jpg)后再谈不重复领取。
- 断桥货场　[两车隔着铁轨](shot-falls-winch-before102.jpg)。打开[道具](shot-falls-winch-tool102.jpg)，巡路车在东侧约 7 格，[沿车道要走 9 格](shot-falls-winch-route102.jpg)。在[确认挂接](shot-falls-winch-confirm102.jpg)按 X 回到列表，再次确认才[拉回](shot-falls-winch-done102.jpg)。
- 向西开一格看[巡路车跟随](shot-falls-winch-follow102.jpg)。从整备进入[车队与旅途](shot-falls-winch-tow102.jpg)，[解除拖行](shot-falls-winch-released102.jpg)后可在附近重新挂接。换到[隔河的两辆车](shot-falls-winch-sealed102.jpg)，相隔 4 格但车道超出 12 格，巡路车置灰并显示原因。

## 塔集短波校准盒

Creator 3.8.8 内置浏览器分段试玩。三人小队在塔集领取，在北线中枢和盐渡分别检查自动和手动操作。

- **塔集**　停用旧塔假信标，把自己的车停在[程笛的报务台](shot-tower-tuner-desk103.jpg)旁，下车[装好校准盒](shot-tower-tuner-install103.jpg)。[程笛的提示](shot-tower-tuner-lesson103.jpg)可从[道具](shot-tower-tuner-tool103.jpg)中[重读](shot-tower-tuner-wiring103.jpg)。
- **北线中枢**　[阿岚徒步，温缆和乔临驾车](shot-tower-tuner-hub103.jpg)。总调度机[锁定温缆的巡路车](shot-tower-tuner-lock103.jpg)，[主炮提示](shot-tower-tuner-warning103.jpg)说明开炮会被拦截。[自动作战](shot-tower-tuner-auto103.jpg)替温缆选择防御，[轮到乔临](shot-tower-tuner-guarded103.jpg)仍能手动开炮。战报显示[车道锁扣被挡住](shot-tower-tuner-blocked103.jpg)，[第三回合](shot-tower-tuner-next103.jpg)温缆保留 32 发，乔临余 4 发。
- **盐渡**　[横屏](shot-tower-tuner-anchor103.jpg)预警位于回合与赏金之间，[竖屏](shot-tower-tuner-portrait103.jpg)另起一行。给阿岚选主炮后显示[开火会被拦](shot-tower-tuner-risk103.jpg)，按 X 撤回，改选[防御](shot-tower-tuner-corrected103.jpg)。[挡住锚链](shot-tower-tuner-braced103.jpg)后，[第三回合](shot-tower-tuner-salt-round103.jpg)三车余弹从 12、32、5 变为 12、31、4。
