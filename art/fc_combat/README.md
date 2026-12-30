# FC 重装机兵战斗特效与音效

2026 年 10 月 28 日，修正版 v3。已从网上下载 **完整 Attack Animation 原始攻击图集（1600 × 2432 PNG）**，并提供普通爆炸和大型爆炸两组已核对的主炮命中动画、53 个编号 MP3 音效和使用说明。特效已从实际绘制过程提取，不再按模型编号拼接动画。

此前把绘制中动态切换的图块库固定为另一组图块，并将相邻模型编号当作连续动作，导致碎块和错序。当前仅交付下表核对通过的 v3 资源；无效的旧模型图片、候选动作和历史压缩包已清理。

## 当前资源

| 内容 | 数量与格式 | 位置 |
| --- | --- | --- |
| 网上完整攻击图集 | 原始 PNG，1600 × 2432，209,133 字节 | [原图](downloads/metal-max-attack-animation.png)、[下载记录](downloads/download-manifest.json) |
| 主炮普通爆炸 01 | 12 个透明 PNG，含清空帧 | `effects/frames/cannon-hit-01-00.png` 至 `cannon-hit-01-11.png` |
| 主炮大型爆炸 27 | 21 个透明 PNG，含清空帧 | `effects/frames/cannon-hit-27-00.png` 至 `cannon-hit-27-20.png` |
| 原生时间轴 | 每组 33 个引擎帧、约 549 ms；两组共 66 个引擎帧 | `manifest.json` 的 `animations` |
| 图集与帧总览 | 透明图集、帧序号和时长总览 | `effects/fc-effects-atlas.png`、`effects/effects-review.png` |
| 辅助动图 | 4 倍最近邻预览，GIF 间隔按格式精度取整；正式时间轴以清单为准 | `effects/cannon-hit-01-preview.gif`、`effects/cannon-hit-27-preview.gif` |
| 编号音效 | 53 个 MP3，保留原声档案 `SFX 1` 至 `SFX 53` 编号 | `audio/` |
| 原始音源数据 | NSF，96 个音乐与音效入口 | `source/metal-max-with-sfx.nsf` |
| 原生绘制记录 | 像素、扫描线裁切、翻转、颜色、优先级和时序 | `source/cannon-hit-engine-trace.json`、`source/cannon-hit-27-engine-trace.json` |
| 游戏画面对照 | 64 张引擎输出画面及像素比对记录 | `references/engine-frames/`、`references/engine-frames-27/` 及像素比对清单 |
| Cocos 运行资源副本 | 33 帧、图集、53 个音效及清单 | `../../client/assets/resources/fc_combat/` |

## 网上下载的原始图集

原图下载自 [The Spriters Resource 的 Attack Animation 页面](https://www.spriters-resource.com/nes/metalmax/asset/252912/)，上传者 sveoxhy。已通过浏览器下载原始文件，未重绘、裁切或修改。SHA-256：`44b8d84c85a9df7a16fe9c6c455177ccf22f4959268a2f0f0da4ca76520054ee`。

整张图包含多组爆炸及其他攻击素材，并保留原作者标注、署名和背景。预览页顶部可滚动查看全图、按原始大小或 2 倍显示，也可直接下载 PNG。播放器的两组动画是已核对时序的独立资源，并不是网上图集的全部分组。原图其他分组的拆帧、播放顺序和原游戏覆盖范围尚未逐项核实。

原图作为来源素材放在 `art/fc_combat/downloads/`，已收入交付压缩包。它含背景和标注，使用时需按具体分组裁切、处理透明底、核对锚点和时序；不能直接当作运行时动画图集。

## 归途的主炮对照

[战车武器试射场](../vehicle_armament_v2/range/preview.html)提供完整攻击、原图定位和逐帧查看。[双炮对照页](impacts/preview.html)统一按三倍显示落点，默认比较 205 和 220。两个页面都根据装备选择项目里的冲击声。

[地爆切片清单](source/ground-burst.json)取指定图集右侧上排五格和下排四格余波。装备导出按 `sourceId` 查[原表](source/effect-catalog.json)，195、205 和 220 均使用项目派生的 05 地爆与 2D 命中声。折管炮为项目新增，无原版编号，回退到 27。01 和 27 的原档不变，新增格子只进入[项目运行图集](../battle_r01_v01/battle-effects.png)。[数据刷新方法](../vehicle_armament_v2/range/README.md)及[实机记录](../../docs/previews/chapter01-hunter/README.md#05-地爆与命中声)列出验证范围。

### 05 号地爆的动作与声音

在本地输入重放中，首次攻击选择 05。执行器在第 12705 帧调用开火声 1B，在第 12734 帧选择命中动作 1F，第 12739 帧调用命中声 2D。记录精灵数量与位置变化，九组连续画面各持续 2、3、4、5、10、3、4、3、2 帧，第 12775 帧清空。重放用于核对动作编号、时序和位置。所有像素来自指定的攻击图集，未取用重放中显示异常的纹理。

余波最后三格的中心偏移不同。按主爆时各格对应的火星位置核对后，以同一地面落点定位，不重新居中。命中声从客户端现有的 53 个编号文件中核对。按约 10 毫秒分段比对 2D 的音量变化，19 号最接近，有效声长约 1.82 秒。试听页和 Creator 都读同一份 `sfx-19.mp3`。另以约 16.6 毫秒分窗，比较各段能量和相邻 1 至 9 个采样点的自相关，2D 仍与 19 号最接近。MP3 文件名采用十进制顺序，音效调用号采用十六进制。

下表记录同一输入下切换动作编号时的音效调用，供后续逐件核对。以选择攻击动作的帧为零点，编号使用十六进制，括号内是帧偏移。这是动作执行器的调用记录，不能单独作为各件装备的实战分配表。

| 动作 | 命中动作 | 本次重放中的音效及帧偏移 |
| --- | --- | --- |
| 01 | 00 | 1B (+5)、1C (+36) |
| 27 | 33 | 1B (+6)、1C (+39) |
| 05 | 1F | 1B (+5)、2D (+39) |
| 02 | 无单独切换 | 1D (+1)、1E (+3)、1D (+8)、1E (+10) |
| 03 | 00 | 1F (+3)、1C (+47) |
| 04 | 22 | 25 (+2)、25 (+46) |
| 07 | 25 | 21 (+2)、22 (+34、+46、+58) |
| 0C | 4A | 31 (+4、+6、+8、+10、+12) |
| 0D | 33 | 5D (+3)、1C (+38) |
| 0E | 1F | 1F (+3)、2D (+50) |
| 0F | 00 | 20 (+0)、1F (+6)、1C (+41) |
| 16 | 先切 2D，再到 22 | 1B (+7)、25 (+51) |
| 1B | 23 | 2E (+2)、2F (+44) |
| 3E | 1F | 21 (+4)、2D (+45) |

普通主炮在项目里沿用 32 帧弹道。两类常规炮在这次重放中的间隔分别为 31 和 33 帧，和旧记录相差一帧，未据此更改。27 与 01 共用 1C 是项目约定，尚未逐门核实 27 的原机声音。

### 归途副炮和 S-E 的声音分配

[装备表](../../client/config/chapter01/vehicle-equipment.tsv)的来源编号 55 至 74 按十六进制查武器动作表。[声音配置](../../client/assets/scripts/game/presentation/shared/VehicleSound.ts)记录动作与声音，客户端和[试射场](../vehicle_armament_v2/range/preview.html)直接共用已有音频，没有增加游戏音频文件。下表的声音调用号为十六进制，文件号为十进制。

| 动作 | 代表装备 | 发射与命中 |
| --- | --- | --- |
| 02 | 07 机关炮、格林炮 | 每次炮口闪光用 1D（03 号），实际命中用 1E |
| 03 | 弹炮、拉卡 | 1F（05 号）→ 1C |
| 04 | 喷火、火狼、火龙、火神 | 发射和首次命中均为 25（11 号） |
| 05 | 台风 | 1B → 2D（19 号） |
| 07 | 激光、雷神 | 21（07 号）→ 22（08 号），命中后每 12 帧一响，共三响 |
| 0C | 雷电、气旋、闪电、风暴 | 31（22 号）每两帧重触发，共五次，不另加爆炸声 |
| 0D | 巨炮 | 5D（47 号）→ 1C |
| 0E | 托卢 | 1F（05 号）→ 2D（19 号） |
| 0F | ATM 导弹、LI 旋炮 | 20（06 号）点火，六帧后 1F（05 号）推进，命中用 1C |
| 16 | 汽弹 | 1B → 25（11 号） |
| 1B | 福特、截击 | 2E 用项目合成引导脉冲，42 帧后截止。2F 用本地 20 号 |
| 3E | 电光 | 21（07 号）→ 2D（19 号） |

用项目中现有的非音乐音效做短时频谱和能量比较。1D、1F、20、21、22、25、2D、31 的最佳频谱候选分别为 03、05、06、07、08、11、19、22 号。5D 对应的 02 和 47 号音频特征相同，巨炮采用 47 号。复核持续时间与相邻调用后，2F 选用 20 号，包络相似度约 0.95，频谱约 0.90。2E 在现有 53 段录音中没有可靠匹配。项目用 `client/tools/build-interface-sounds.cjs` 合成约 0.70 秒的引导声，命中、落空或跳过时停声。匹配用于选择工程内已有的声音，不能证明所有录音逐样本相同。

02 按本项目 2、3、5 发各自的炮口时点播放。轻型铆钉炮没有来源编号，沿用三发点射。0C 从发射到切换动作间隔 36 帧，归途以这个时点显示伤害。其他有记录的非点射武器按首次发射与命中请求的间隔播放。首目标落空时命中声延到第一个击中的目标，全部落空时只播放发射段。

## 查看修正后的效果

打开 [preview.html](preview.html)，或在项目根目录启动：

```powershell
python -m http.server 4208 --bind 127.0.0.1 --directory art/fc_combat
```

然后访问 `http://127.0.0.1:4208/preview.html`。页面支持暂停、单步、从头播放、调速、循环预览、1 至 4 倍整数缩放，以及棋盘、深色、草地和沙地背景，并提供游戏画面对照。

动作菜单可切换普通爆炸与大型爆炸，均经过原生引擎重放核对。**炮口、完整弹道、其他武器效果和音效绑定仍未完成**，没有混入此组命中动画。循环仅用于预览；正式动作 `loop=false`，最后一帧透明，播完清除效果。

## 本次修正的依据

原 ROM 的战车武器动画表起始于文件地址 `0x22318`。当前读取的 20 条主炮定义共用 3 类动画：

| 原版动画编号 | 共用的主炮定义数 | 交付状态 |
| --- | --- | --- |
| 01 | 5 | 已交付普通爆炸 |
| 27 | 12 | 已交付大型爆炸 |
| 05 | 3 | 原始归档仍缺可靠纹理。归途用指定图集与重放时序，详见上方地爆记录 |

这些是原版定义中的共用关系，不代表 20 种炮都需要独立绘制 20 套爆炸。具体武器编号与对应值见 `source/effect-catalog.json`。测试时让一件已装备的人类武器调用该编号，以便在同一存档中触发原生动画执行器；未改图块、动画执行程序、帧顺序、间隔或位置。这是**原生动作执行器测试重放**，不是整场驾驶战车的实战录像。

提取发生在精灵实际绘制时，保留当时的动态 CHR 图块、调色板、水平和垂直翻转、扫描线裁切及精灵优先级。不能用每帧结束时恢复的图块状态代替绘制时状态。

普通爆炸对应记录帧 `12849–12880`，大型爆炸对应另一段重放中的 `12852–12883`，每组另加一帧清空。按 NTSC `60.0988138974405 Hz` 记时，共 33 个输出帧仅合并相邻相同画面。64 个非空引擎帧共 **19,642 个不透明像素，与当时游戏画面全部相符**。校验覆盖形状、位置和时间轴；各攻击音效对应尚未核实。

`source/combat-pixels.json` 保留旧次原始模型数据研究快照，不参与当前构建，也不代表所有模型可使用同一图块库解码。

## Cocos Creator 3.8 使用

打开 `client/`，等待 `assets/resources/fc_combat/` 导入。纹理过滤设为最近邻，按整数倍显示，避免有损纹理压缩。每帧固定 **96 × 96** 原生像素画布，命中锚点统一为 **(48,48)**。保持完整透明边，不按每帧内容重新裁切、居中或缩放，否则散开的粒子会跳动。

### 播放命中动画

1. 进入战斗时预加载清单中该动画的全部 SpriteFrame。
2. 在受击目标的命中位置创建效果节点，以画布中心 `(48,48)` 对齐该位置。
3. 按所选动画的 `frames` 顺序和 `durationMs` 切帧，不再统一设为 100 ms。
4. 最后一帧透明；一次播放结束后隐藏或回收节点。

显示爆发阶段一帧的路径示例：

```ts
import { resources, Sprite, SpriteFrame } from 'cc';

export function showCannonBurst(sprite: Sprite): void {
    resources.load(
        'fc_combat/effects/frames/cannon-hit-01-02/spriteFrame',
        SpriteFrame,
        (err, frame) => {
            if (err) { console.error('主炮命中特效加载失败', err); return; }
            sprite.spriteFrame = frame;
        },
    );
}
```

### 试听编号音效

在场景节点添加 `AudioSource`，通过无扩展名路径加载 `AudioClip`：

```ts
import { AudioClip, AudioSource, resources } from 'cc';

// 01 仅演示加载方式，不代表已确认的主炮命中音。
export function audition(audioSource: AudioSource): void {
    resources.load('fc_combat/audio/sfx-01', AudioClip, (err, clip) => {
        if (err) { console.error('FC 音效加载失败', err); return; }
        audioSource.playOneShot(clip, 0.6);
    });
}
```

短音效可用 `playOneShot`；需要中途暂停或停止时，使用独立 `AudioSource` 的 `clip`、`play()`、`stop()`。参考 [Creator 3.8 AudioSource 文档](https://docs.cocos.com/creator/3.8/manual/en/audio-system/audiosource.html)和[资源加载说明](https://docs.cocos.com/creator/3.8/manual/en/asset/bundle.html)。

### 游戏中已接入的原声

运行时的音乐与音效由项目内的 [NSF 音源](source/metal-max-with-sfx.nsf) 直接转码。归档中的其他编号音效仍可单独试听。使用本机保存的原版按键回放检查音频驱动的调用，并用 JSNES 2.1.0 解码与 FFmpeg 转为单声道 Ogg。采样片段、驱动编号和文件校验值见[映射记录](source/project-audio.json)。

| 游戏内使用时机 | NSF 索引（从零开始） |
| --- | --- |
| 标题、父亲修理铺、城镇、野外步行、野外驾驶 | 0、15、9、2、21 |
| 遇敌过场、普通战斗 | 23、4 |
| 光标移动、确定、对话出字、门 | 77、63、70、59 |
| 购买物品、开箱和埋藏战车登记 | 72，原版取得商品提示音 |
| 人物开火、击中、敌方攻击、胜利 | 36、27、38、85 |
| 主炮发射、主炮命中爆炸 | 沿用已核对的 24、25 |

标题和普通战斗使用各自原曲的循环段。遇敌过场播放时停止探索配乐，战斗界面接续战斗曲。城镇和店内共用城镇曲，父亲修理铺单独用原版家中主题。在本地出镇回放中分别检查步行与驾驶状态，对应音频驱动编号 5 和 24。野外上下车与战后返回按当前驾驶状态选曲。地下区域暂按步行或驾驶共用这两段曲目。胜利提示沿用音效开关，播放时暂占配乐通道，播完按队伍所在场景恢复配乐。返回探索不需要等提示音结束。模式菜单分别控制配乐和音效。现有短音效覆盖保留，新增原声接管上表列出的事件。FFmpeg 对 16 个资源逐一解码通过，Creator 类型和音频资源加载定向测试通过。

## 仍未补齐

| 缺项 | 状态 |
| --- | --- |
| 65 个 WAV 原包 | 2026-12-29 已补齐，见[原版资源合集](../fc_full_resources/README.md)的 `05_sound_effects/`；53 个 MP3 不是该原包的逐项替代，编号用途仍未核实 |
| 网上图集其他分组的独立动画 | 原始整图已下载；其余分组尚未逐一拆帧、核对时序及覆盖范围 |
| 主炮动画 05 | 需要正确的战车攻击图块上下文，尚未发布，不能用模型拼接替代 |
| 主炮炮口及完整弹道 | 尚未纳入本次命中资源和时间轴 |
| 人物及怪物全部攻击音效对应 | 编号音效已保存，逐武器、怪物和技能用途未核实 |
| Creator 实际战斗接入 | 已同步资源副本，尚未绑定或修改游戏战斗流程 |

## 来源

- 原游戏：Crea-Tech / Data East，《Metal Max》FC 初代。
- 原游戏数据及武器动画表参考：[AFoolLove/MetalMaxRe](https://github.com/AFoolLove/MetalMaxRe)。代码 GPL-3.0 文本保存在 `source/MetalMaxRe-LICENSE.txt`。
- 重放工具：[JSNES](https://github.com/bfirsh/jsnes)，版本 2.1.0；Apache-2.0 文本见 `source/JSNES-LICENSE.txt`。颜色来自该模拟器调色板。
- 音效 MP3：[Zophar’s Domain 原声档案](https://www.zophar.net/music/nintendo-nes-nsf/metal-max)。编号、逐文件地址和哈希见清单。
- NSF 数据：[MetalMaxRemake/metalmax](https://github.com/MetalMaxRemake/metalmax/tree/21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359) 的 `audio/mm_sound.c`。参考工程许可证见 `source/MetalMaxRemake-LICENSE.txt`。
- 网上攻击图集：[sveoxhy / Attack Animation](https://www.spriters-resource.com/nes/metalmax/asset/252912/)，完整原始 PNG 已下载；文件规格和哈希见 `downloads/download-manifest.json`。
- WAV 原包（2026-12-29 已下载）：[J-Sinn 音效](https://sounds.spriters-resource.com/nes/metalmax/asset/398397/)，归档在[原版资源合集](../fc_full_resources/README.md)的 `05_sound_effects/wav65_original.zip` 与 `wav65_sfx/`。

原游戏素材不标记为本项目原创；代码许可证与原游戏素材授权分别记录。

## 重建与校验

Python 需安装 Pillow。在项目根目录运行：

```powershell
python tools/combat/build_fc_combat.py
python tools/combat/verify_fc_combat.py
```

构建只读取落盘的绘制记录和音效，不需要联网或完整 ROM。校验包括 64 张游戏画面对照、19,642 个可见像素、逐帧时长、固定锚点、末尾清空、图集裁切、53 个 MP3 及客户端副本一致性。Creator 场景运行不包含在这些检查中。

## 人物武器

[30 个切片](source/personal-shot-cuts.json)来自用户提供的同一张攻击图集。弩分为装填、弩身和箭，战斧的落斧姿势与红色斩痕分开取样，避免在敌人身上多显示一把斧头。声波保留四个大小和两个命中颜色。按源图矩形逐像素检查透明边与前景色。

[装备表](../../client/config/chapter01/personal-equipment.tsv)中的 31 件人物武器由 [PersonalShot.ts](../../client/assets/scripts/game/presentation/shared/PersonalShot.ts)绑定。弩、弹弓、火枪、回旋镖、激光炮等参考可核对的动作间隔。若不同类别共用一个动作编号，例如战斧和机枪，则按本章的武器用途分别设计近身劈砍和连射。人物预备动作、往返位移和多发间隔按本作角色尺寸与节奏安排。

现有音效新增三处绑定。根据音量变化与分段自相关比对，调用 23、24、2A 分别对应项目 09、10、16 号，用于斩击、火药枪发射和弩箭命中。编号比对依据声音特征，尚未逐件核对全部武器的原机调用。见[试射场](../vehicle_armament_v2/range/preview.html)和[实机记录](../../docs/previews/chapter01-hunter/README.md#人物武器)。
