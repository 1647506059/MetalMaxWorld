# 武器试射场

直接打开[本地页面](preview.html)，默认试射 220 加农炮。页面读工程内的图集和音频，保留相对路径即可离线使用。点「开启音效」重播。画面可变速，音效保持原速。

- 21 门主炮、16 件 S-E、17 门副炮和 31 件人物武器来自装备表。按上下换武器，左右单步。9 辆战车分别使用自己的车体和挂点，换车操作只影响试射显示。
- 「单独试听」列出每次声音出现的毫秒数。点按钮会停在那一帧并播放选中的声音，鼠标悬停可查看调用编号和文件名。85 件武器共 213 个声音时点。开启音效后可从头播放整段，循环间隔会给地爆留出尾音。
- 选择「195 炮」「205 炮」或「220 炮」，下方 9 格显示[原图](../../fc_combat/downloads/metal-max-attack-animation.png)对应区域。点「主爆」可停在放射状爆炸开始的时刻。切到「原图地爆」可单看这组动作。
- 导出装备时按 `sourceId` 查[原版主炮动画表](../../fc_combat/source/effect-catalog.json)。5 门使用 01，12 门使用 27，3 门使用 05。折管炮为项目新增，无原版编号，回退到 27。01、27 保留原生画面时序，命中共用 1C，其中 27 的声音沿用项目约定。
- 05 为项目派生地爆。按[切片清单](../../fc_combat/source/ground-burst.json)取右侧上排 5 格和下排 4 格余波，按重放在开火后第 34 帧播放起爆画面与 2D 命中声。各格显示 2、3、4、5、10、3、4、3、2 帧，另有一帧清空。实际播放的是 Zophar 档案中的 `sfx-19.mp3`。
- 点击「下一次命中」按战报顺序切换同组或全体目标。单体武器默认瞄准中间的独响臼炮，同组武器选中两台轨道巡查机。车载武器共 77 个命中时刻，人物武器共 45 个。
- [射击切片清单](../../fc_combat/source/vehicle-shot-cuts.json)记录 17 格。主炮火焰跟随炮管后坐，弹丸从开火位置出发。切换「原图火柱」和「原图放电」单看两种命中动作。连续光束和电弧飞行路径保留项目的绘制逻辑。
- 试射从实际战斗取得命中事件，三名高耐久靶用于展示单体、同组、全体。保留发射、命中、受击图层和屏幕位移，不写入玩家存档。试射不模拟敌人反击。

[205、220 有声连播](../../../docs/previews/chapter01-hunter/ground-burst-205-220.mp4)按试射场的绘制帧和声音时点输出。前半为归途配 205 加农炮，后半为赤牙配 220 加农炮。录制背景为回收场，只播放开火与命中声。

## 人物武器

选择「人物」查看步行动作。战斧和刀类近身后回位，回旋镖飞回手边，机枪分五发，火箭炮独立点火和推进。按[职业表](../../../client/config/chapter01/personal-equipment.tsv)安排试射，回旋镖由机械师使用，机枪、飞龙火和迫击炮由格斗家使用，其余由驾驶员使用。动作与声音取自战斗使用的 [PersonalShot.ts](../../../client/assets/scripts/game/presentation/shared/PersonalShot.ts)。[30 个切片](../../fc_combat/source/personal-shot-cuts.json)保留原图像素，时序与动作分配见[资源说明](../../fc_combat/README.md#人物武器)。

## 副炮与 S-E

[武器声音配置](../../../client/assets/scripts/game/presentation/shared/VehicleSound.ts)与战斗使用同一份编号和时间。按[实机记录](../../../docs/previews/chapter01-hunter/README.md#副炮与特种武器声音)检查格林炮的五发、激光的三段命中、ATM 的点火与推进。福特和截击使用项目合成的引导脉冲，42 帧后切换到本地 20 号命中声。[实机记录](../../../docs/previews/chapter01-hunter/README.md#引导声与武器名)列出了原声匹配范围。轻型铆钉炮是地区装备，按三发点射播放。

## 数据刷新

在 `client` 下依次运行。只调整试射页样式时不需要重做数据。

```powershell
node tools/pack-ground-burst.cjs
node tools/build-interface-sounds.cjs
npm run export:v1
npm run build:logic
node tools/preview-vehicle-weapons.cjs
node tools/preview-cannon-impacts.cjs
node --test tests/cannon-impact-audio.test.cjs
```

四个 Node 工具各支持 `--check`。地爆使用旧图集的 7 个空格和新一行的前两格。新增射击切片单放在图集下沿的 48 像素高区域，01 和 27 的原始记录与归档图集保持不变。[双炮对照](../../fc_combat/impacts/preview.html)以统一倍率比较命中片段，实机截图见[战车武器试射场](../../../docs/previews/chapter01-hunter/README.md#战车武器试射场)。
