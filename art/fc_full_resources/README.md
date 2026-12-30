# FC 重装机兵 原版资源合集

整理日期：2026-12-29。游戏：**Metal Max（メタルマックス，Metal Max (JPN)）**，FC / NES，1991，Crea-Tech / Data East。

这个文件夹把公开来源可下载到的原版图集、音效和项目里已经核对过的主炮成果放到了一起：

- **The Spriters Resource 的 Metal Max (JPN) 图集列表 12/12 全部下载**（怪物、地图角色/NPC、主角队战斗、战车、完整攻击动画，以及 7 张场景图块/其他图集）。
- **The Sounds Resource 的 Sound Effects 资源全部下载**：原 ZIP 里 65/65 个 WAV 全部解出，ZIP 完整性测试通过。
- 一并放入已有的 53 个 Zophar 编号 MP3、原版 NSF（96 个入口）、以及**经过原生引擎重放核对的两组主炮命中爆炸帧（33 个 PNG 帧）和两个主炮原声**。

原始下载文件不改字节。每个载荷文件的字节数、SHA-256、来源和尺寸/时长见 [manifest.json](manifest.json)；站点元数据见 [sources/](sources/)。

> **先看这里：** 双击打开 [index.html](index.html) 可离线预览全部图集、看主炮 GIF 并试听音效；直接看主炮动态效果请打开 [主炮交互对照页](04_attack_effects/verified_main_cannon_fc_combat_v3/preview.html)。

## 按需求找文件

| 需求 | 文件 / 目录 | 状态 |
| --- | --- | --- |
| 音效 | [05_sound_effects/wav65_sfx/](05_sound_effects/wav65_sfx/)（65 WAV）、[05_sound_effects/mp3_53_zophar/](05_sound_effects/mp3_53_zophar/)（53 MP3）、[05_sound_effects/verified_cannon/](05_sound_effects/verified_cannon/) | 两套编号音效已收齐；仅主炮发射/命中原声有明确用途 |
| 怪物 | [enemies_75848.png](01_enemies/enemies_75848.png)，464 × 2192 | 原版图集已下载，含有机体、机械、坦克、Boss 等 |
| NPC | [npc_map_characters_249305.png](02_characters_npcs/npc_map_characters_249305.png)，288 × 1216；[player_characters_combat_249496.png](02_characters_npcs/player_characters_combat_249496.png)，496 × 416 | NPC/地图角色图集是原站的 Map Characters 总表（并非独立 NPC 名单）；另一张是主角队人类战斗动作 |
| 主炮爆炸动画和音效 | [verified_main_cannon_fc_combat_v3/](04_attack_effects/verified_main_cannon_fc_combat_v3/)；`05_sound_effects/verified_cannon/` | **已核对可直接用**：普通爆炸 `cannon-hit-01` 12 帧、大型爆炸 `cannon-hit-27` 21 帧，33 帧含清空帧；发射/命中各 1 个 WAV |
| 副炮效果和音效 | 完整原始图集 [attack_animation_all_252912.png](04_attack_effects/attack_animation_all_252912.png) + 两套音效包 | 素材已收进本包；**未**按副炮逐种拆帧或确认音效编号 |
| SE 爆炸效果和音效 | 同上 | 素材已收进本包；**未**按 SE 逐种拆帧或确认音效编号 |
| 战车 | [vehicles_249695.png](03_vehicles/vehicles_249695.png)，544 × 1360 | 原版战车战斗图与调色板变体，含 NES 黑底显示版本 |
| 场景 / 其他 | [07_other_sheets/](07_other_sheets/) | Tileset、Active Tiles、Caterpillars、Escalator、Quicksand、Space Tunnels、Wanted Posters 共 7 张 |

## 目录结构

```text
art/fc_full_resources/
├─ index.html                        离线预览 + 试听页
├─ manifest.json                    全部载荷文件的哈希/来源/尺寸/时长
├─ README.md
├─ 01_enemies/                       怪物图集（1 张）
├─ 02_characters_npcs/               NPC/地图角色 + 主角队人类战斗（2 张）
├─ 03_vehicles/                     战车图集（1 张）
├─ 04_attack_effects/
│  ├─ attack_animation_all_252912.png      完整 Attack Animation 原图 1600 × 2432
│  └─ verified_main_cannon_fc_combat_v3/   既有的已验证主炮包（整份原样副本）
├─ 05_sound_effects/
│  ├─ wav65_sfx/sfx-01.wav … sfx-65.wav    65 个 WAV（来源原包解出后补零改名）
│  ├─ wav65_original.zip                   原始下载 ZIP（9,092,726 字节）
│  ├─ mp3_53_zophar/sfx-01.mp3 … sfx-53.mp3
│  └─ verified_cannon/                     主炮发射、命中两个原声 WAV
├─ 06_music_nsf/metal-max-with-sfx.nsf     原版 NSF，96 个音乐/音效入口
├─ 07_other_sheets/                         7 张场景图块与其他原版图集
└─ sources/                                站点元数据、WAV 索引、下载记录、校验脚本
```

## 本次从网上下载的内容

### The Spriters Resource — 12 张原版图集

来源列表页：<https://www.spriters-resource.com/nes/metalmax/>。下载当天站内列表就是下面 12 项，已全部取得原始 PNG（均为原下载字节，未重绘、未改动；图集里的作者标注、背景和辅助色块因此保留）。

| 文件 | 站点标题 / 编号 | 尺寸 | 站点区块 | 上传者 | 提交日期 |
| --- | --- | --- | --- | --- | --- |
| `01_enemies/enemies_75848.png` | [Enemies](https://www.spriters-resource.com/nes/metalmax/asset/75848/) · 75848 | 464 × 2192 | Enemies | sveoxhy | 2016-01-20 |
| `02_characters_npcs/npc_map_characters_249305.png` | [Map Characters](https://www.spriters-resource.com/nes/metalmax/asset/249305/) · 249305 | 288 × 1216 | Overworld | sveoxhy | 2025-01-13 |
| `02_characters_npcs/player_characters_combat_249496.png` | [Character](https://www.spriters-resource.com/nes/metalmax/asset/249496/) · 249496 | 496 × 416 | Battle | sveoxhy | 2025-01-15 |
| `03_vehicles/vehicles_249695.png` | [Vehicles](https://www.spriters-resource.com/nes/metalmax/asset/249695/) · 249695 | 544 × 1360 | Battle | sveoxhy | 2025-01-17 |
| `04_attack_effects/attack_animation_all_252912.png` | [Attack Animation](https://www.spriters-resource.com/nes/metalmax/asset/252912/) · 252912 | 1600 × 2432 | Battle | sveoxhy | 2025-02-08 |
| `07_other_sheets/wanted_posters_75778.png` | [Wanted Posters](https://www.spriters-resource.com/nes/metalmax/asset/75778/) · 75778 | 584 × 912 | Miscellaneous | sveoxhy | 2016-01-19 |
| `07_other_sheets/space_tunnels_247981.png` | [Space Tunnels](https://www.spriters-resource.com/nes/metalmax/asset/247981/) · 247981 | 185 × 184 | Miscellaneous | sveoxhy | 2025-01-04 |
| `07_other_sheets/tileset_616922.png` | [Tileset](https://www.spriters-resource.com/nes/metalmax/asset/616922/) · 616922 | 256 × 1920 | Miscellaneous | 04sama | 2026-10-08 |
| `07_other_sheets/escalator_616924.png` | [Escalator](https://www.spriters-resource.com/nes/metalmax/asset/616924/) · 616924 | 512 × 48 | Miscellaneous | 04sama | 2026-10-08 |
| `07_other_sheets/caterpillars_616925.png` | [Caterpillars](https://www.spriters-resource.com/nes/metalmax/asset/616925/) · 616925 | 512 × 192 | Miscellaneous | 04sama | 2026-10-08 |
| `07_other_sheets/active_tiles_616926.png` | [Active Tiles](https://www.spriters-resource.com/nes/metalmax/asset/616926/) · 616926 | 336 × 80 | Miscellaneous | 04sama | 2026-10-08 |
| `07_other_sheets/quicksand_616958.png` | [Quicksand](https://www.spriters-resource.com/nes/metalmax/asset/616958/) · 616958 | 274 × 36 | Miscellaneous | 04sama | 2026-10-08 |

每张图集的原始页面 URL、媒体 URL、上传者、站点原始大小文字和 SHA-256 都在 [manifest.json](manifest.json) 的 `sheets`，页面文本快照在 [sources/spriters-resource.json](sources/spriters-resource.json)。

### The Sounds Resource — 65 个 WAV 原包（补齐此前缺项的下载）

来源：<https://sounds.spriters-resource.com/nes/metalmax/asset/398397/>，标题 **Sound Effects**，上传者 **J-Sinn**，提交日期 2015-10-02，站点大小文字 8.67 MB（65 files），格式 ZIP → wav。

- 原始下载：[wav65_original.zip](05_sound_effects/wav65_original.zip)，**9,092,726 字节**，SHA-256 `0cc61ce48cd9196b847e7f3038cee383f612dd2416596529f0992b57d49f08a9`（值以 `manifest.json`/校验脚本为准）。
- 用 Python `zipfile` 校验 65 个条目 CRC 全部通过后原样解包。为方便排序，把原文件 `Sound Effect (N).wav` 复制为 `sfx-NN.wav`，**没有重编码、没有改内容**；原名与时长见 [sources/wav65-index.json](sources/wav65-index.json)。
- 格式：每个 WAV 为 44.1 kHz、16-bit、双声道 PCM，总时长约 152.5 秒（包含尾部静音；实际发声长度更短），单文件 1.091–10.006 秒。
- 这一包不是 53 个 MP3 的重复品：它是另一套 65 个独立录音 WAV。
- **重要限制：** 站点原包只给出 `Sound Effect (N)` 这类编号，没有写“主炮 / 副炮 / SE”等用途。编号按归档时长大致升序，并不是经过核实的游戏内部音效 ID。本包没有凭空改名或猜绑定。

## 已经核对可直接使用的主炮部分

位于 `04_attack_effects/verified_main_cannon_fc_combat_v3/`，是仓库原有 [art/fc_combat](../../art/fc_combat/README.md) v3 的整份原样副本（原生引擎重放已验证，不是这次重新推断）：

- **普通爆炸** `cannon-hit-01`：12 个透明 PNG 帧，其中最后一帧为清空帧；`effects/frames/cannon-hit-01-00.png` … `-11.png`。33 个原生引擎帧（相邻同画面合并后 12 个 PNG），约 549 ms。
- **大型爆炸** `cannon-hit-27`：21 个透明 PNG 帧（含清空帧）；`effects/frames/cannon-hit-27-00.png` … `-20.png`。33 个原生引擎帧，约 549 ms。
- 共同规格：**96 × 96 固定画布**，命中锚点 **(48, 48)**，按 `manifest.json` 的 `durationMs` 顺序播放一次，最后一帧透明。不要逐帧裁边、居中或拉伸，否则散开的粒子会跳。
- `effects/cannon-hit-01-preview.gif`、`effects/cannon-hit-27-preview.gif` 为 4 倍最近邻预览；正式时序以 `manifest.json` 为准。
- `preview.html` 可暂停、单步、调速、换背景，并对照 64 张引擎实机输出帧。`source/` 保存原始像素/时序记录；`references/` 保存对照截图。
- **主炮原声**在 [05_sound_effects/verified_cannon/](05_sound_effects/verified_cannon/)：
  - `cannon-fire-original.wav`：NSF 入口 24（从 0 开始），driver sound id 27；从原版音源经 JSNES 2.1.0 解码，只保留飞行窗口 300 ms。
  - `cannon-impact-original.wav`：NSF 入口 25，driver id 28；保留完整命中爆炸原声 + 静音尾，约 1.219 s。
  - 两者均由原生执行器调用核实过，非合成、非替代音效。与此对应的 53 MP3 编号音效没有确认逐一用途。

## 还没有核实的部分（不要当成已映射）

| 项目 | 状态 |
| --- | --- |
| 副炮逐种效果帧与时序 | `Attack Animation` 原图里有相关素材（例如可见的能量/弹道/命中/爆炸、多类元素效果等分组），但尚未逐组拆帧并验证引擎时序 |
| SE 逐种爆炸/弹道帧与音效 | SE 的类型很多（激光、火焰、音波、导弹等）；原始图集与音效已收，但未逐个绑定到武器 |
| 完整 Attack Animation 其余分组 | 原图整张已下载；除上述两组主炮命中之外，其它分组的裁切坐标、帧序、锚点与覆盖范围未逐项核对 |
| 主炮第三类动画 05 | 既有 v3 记录仍为待核对，未发布；本包没有用模型拼凑 |
| 主炮炮口、完整弹道 | 现有已验证包只有命中爆炸与发射/命中音；完整可视化炮口/弹道还没有现成可用的拆帧 |
| 65 WAV / 53 MP3 的逐项用途 | 均保留编号，未核对与人物、怪物、武器、技能的一一对应 |
| Creator 战斗接入 | 本次只整理素材文件夹，没有改游戏代码或绑定新的战斗流程 |

“全套”在这里指**公开素材站可下载列表的全量**：Spriters Resource 列表 12/12 张图集、Sounds Resource 唯一 Sound Effects 项内部 65/65 个 WAV。它**不是**游戏 ROM、不是完整程序/数据解包，也不等于所有设备动画都已整理成可播放帧。现有确切的“可直接播放”范围只有上节列出的主炮命中两组 + 两个主炮原声。

## 一并收录的既有素材

- **53 个 Zophar 编号 MP3**：`05_sound_effects/mp3_53_zophar/sfx-01.mp3` … `sfx-53.mp3`。来源 [Zophar’s Domain — Metal Max](https://www.zophar.net/music/nintendo-nes-nsf/metal-max)，文件名按 `SFX 1` … `SFX 53` 编号；前序整理已下载。属于另一套音频，并非 65 WAV 原包的替代。已验证主炮包内部也有一份同字节副本（`.../audio/sfx-NN.mp3`）。
- **原版 NSF**：`06_music_nsf/metal-max-with-sfx.nsf`（36,992 字节，SHA-256 `67a5f87f20cb8362d8c8ecd966bd7da7fbb9e8b6285b38ac870855d5687f11fb`）。NSF 头声明 **96 个入口**（音乐和音效都在其中），来自 [MetalMaxRemake/metalmax](https://github.com/MetalMaxRemake/metalmax/tree/21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359) 的 `audio/mm_sound.c` 内嵌数据，项目已有。它不是普通 WAV/MP3，需 NSF 播放器或模拟器解码；53 MP3、65 WAV 与它的入口不是同一套编号。
- 主炮包的 `.../source/project-audio.json` 记录了此前已从 NSF 转码到项目里的 16 个音乐/界面音效（ogg），本包不重复复制其运行时副本；只保留原版 NSF、主炮 WAV 及已核对的 v3 整包。

## 来源与版权

- 原游戏及所有原版美术/音频归 **Crea-Tech / Data East** 等原权利人所有；原游戏素材不标记为本项目原创。
- 图集来自 [The Spriters Resource — Metal Max (JPN)](https://www.spriters-resource.com/nes/metalmax/)；音效来自 [The Sounds Resource — Sound Effects](https://sounds.spriters-resource.com/nes/metalmax/asset/398397/)。下载页的上传者、日期与原始 URL 已逐项记录；来源站可能有自己的使用条款。
- 主炮执行器核对参考：[AFoolLove/MetalMaxRe](https://github.com/AFoolLove/MetalMaxRe)、[JSNES 2.1.0](https://github.com/bfirsh/jsnes)（版本文本在已验证包的 `source/` 中）。
- 仅用于个人研究、学习与素材比对；再次公开、分发或商业使用前请自行确认原权利人和来源站的授权。**不要直接把带标注的整张图集当运行时图集，也不要假定编号音效的用途。**

## 下载与校验

- 下载方式：2026-12-29 在本机 Chrome 中通过来源站安全验证后，在页面上下文内读取原始下载链接的响应字节并落盘；图集未经重绘、裁剪或重编码，ZIP 解包前校验 CRC。各文件哈希/大小见 [manifest.json](manifest.json) 的 `files`。
- 重算校验（只用 Python 标准库，在本文件夹运行即可）：

  ```powershell
  python sources/verify_archive.py
  ```

  它会核对 320 个载荷文件的字节数/SHA-256、12 张图集/65 WAV/53 MP3 的数量，以及 ZIP 与主炮帧是否一致。期望输出 `OK`。

- 细目：`manifest.json` · [sources/wav65-index.json](sources/wav65-index.json) · [sources/spriters-resource.json](sources/spriters-resource.json) · [sources/sounds-resource.json](sources/sounds-resource.json) · [sources/download-log.md](sources/download-log.md)。
- 已验证主炮副本保留了原来的 README：其中“65 个 WAV 原包仍缺”的文字只描述 v3 当时的状态；**本次已补齐**，以本 README 和顶层 manifest 为准。
