# FC 重装机兵战斗特效与音效

2026 年 10 月 28 日，修正版 v3。已从网上下载 **完整 Attack Animation 原始攻击图集（1600 × 2432 PNG）**，并提供普通爆炸和大型爆炸两组已核对的主炮命中动画、53 个编号 MP3 音效和使用说明。特效已从实际绘制过程提取，不再按模型编号拼接动画。

上一版把绘制中动态切换的图块库固定为另一组图块，并将相邻模型编号当作连续动作，导致碎块和错序。**旧版 188 个模型图片及四组候选动作已退出活动资源和客户端目录**；`history/fc-combat-v1-invalid.zip` 仅供追溯，不应继续使用。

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
| 05 | 3 | 测试上下文中仍出现错误图块，未发布 |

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

声音和画面由表现层根据攻击、命中事件触发一次，不在渲染或界面刷新时重复播放。当前所有声音的 `originalAttackUsage=null`、`mappingStatus="unverified"`，未向现有战斗逻辑添加猜测的默认绑定。

## 仍未补齐

| 缺项 | 状态 |
| --- | --- |
| 65 个 WAV 原包 | 原站下载仍未完成；53 个 MP3 不是该原包的逐项替代 |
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
- 待补原包：[J-Sinn 音效](https://sounds.spriters-resource.com/nes/metalmax/asset/398397/)。

原游戏素材不标记为本项目原创；代码许可证与原游戏素材授权分别记录。

## 重建与校验

Python 需安装 Pillow。在项目根目录运行：

```powershell
python tools/combat/build_fc_combat.py
python tools/combat/verify_fc_combat.py
```

构建只读取落盘的绘制记录和音效，不需要联网或完整 ROM。校验包括 64 张游戏画面对照、19,642 个可见像素、逐帧时长、固定锚点、末尾清空、图集裁切、53 个 MP3 及客户端副本一致性。Creator 场景运行不包含在这些检查中。
