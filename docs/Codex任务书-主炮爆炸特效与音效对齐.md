# Codex 任务书：对齐主炮爆炸特效与音效

编写日期：2026-12-29<br>
执行者：Codex<br>
状态：待执行（本文件只定义任务，不代表代码已经修改）<br>
仓库根目录：`E:\MmSpace\metal-max-world`

> **直接给 Codex 的指令：** 请在当前仓库实现下方「必须做的修改」并自己完成验证。核心目标是：**全部主炮的命中爆炸动画和命中音效，按 FC 原版主炮动画表（`sourceId` → effectId）选择，不能在代码、工具、测试里继续维护互相矛盾的手写名单。** 先读「已核实的事实」，再动代码；不要重新下载素材，不要改原图/原声/已验证帧时间轴，不要把未核实的映射写成已核实。

## 1. 结论先行

原版表 `art/fc_combat/source/effect-catalog.json` 的 `mainCannonAnimationTable` 覆盖 `0x41`–`0x54` 共 20 个原版主炮，只有 3 类命中动画：`01`、`27`、`05`。当前项目已经正确实现其中的：

- `0x41–0x45` 共 5 门 → `01`；
- `0x46–0x4F、0x51、0x52` 共 12 门 → `27`；
- `0x53、0x54` 共 2 门 → `05` 地爆。

**已发现的 P0 不一致只有一处：`0x50`（`item.fc.50`，195加农炮）在原表中是 effectId `5`（05 类地爆），当前却被归入 `27`。**

因此 195 目前同时错在：

| 项目 | 当前（错） | 原表对应（目标） |
| --- | --- | --- |
| 命中动画 | `cannon-hit-27` 大型爆炸 | `cannon-hit-ground`（05 地爆） |
| 命中音效 | `cannonImpact`（driver `1C`） | `groundImpact`（driver `2D`，项目文件 `fc_combat/audio/sfx-19.mp3`） |
| 开火后命中时点 | 32 帧 | 34 帧 |
| 命中演出长度 | 33 帧（含清空） | 37 帧（含清空） |
| 命中位置/倍率/镜头震动 | 走 27 的大型爆炸分支 | 走 05 地爆分支（与 205 相同的分支；`item.fc.54` 的专属震动幅度保留现状） |

`item.gravel.fold`（折管炮）是本章新增装备，**没有原版 `sourceId`**，不在这张 20 条原表的范围内。它现在使用 `27` 是项目自定义回退，**保留为 27**，但必须在代码/注释/文档里明确写成“项目新增，无原版编号”，不要伪装成原表结果。

## 2. 已核实的事实与权威来源

### 2.1 原版主炮动画表

- 文件：[art/fc_combat/source/effect-catalog.json](../art/fc_combat/source/effect-catalog.json)
- 字段：`mainCannonAnimationTable.address = 0x22318`、`weaponIdRange = ["41","54"]`
- `values`（20 项，按 `0x41` → `0x54` 对应）：

  ```text
  [1, 1, 1, 1, 1, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39, 5, 39, 39, 5, 5]
  ```

- 这些值是 **effectId（十进制）**：`1 → 01`；`39`（即 `0x27`）→ `27`；`5 → 05`。
- 同一数据也记录在 [cannon-hit-27-engine-trace.json](../art/fc_combat/source/cannon-hit-27-engine-trace.json) 的 `sourceWeaponAnimationTable.values`；`cannon-hit-engine-trace.json` 也写有前 5 门共用 `01`。
- 映射下的原版 20 门应是：**01 类 5 门；27 类 12 门；05 类 3 门（195、205、220）**。当前代码/测试实际是 01 类 5 门、27 类 14 个装备（12 门原版 + 错放的 195 + 新增折管炮）、地爆 2 门。

### 2.2 全部主炮的装备 ID、名称与目标映射

装备源表：[client/config/chapter01/vehicle-equipment.tsv](../client/config/chapter01/vehicle-equipment.tsv)（`slot=mainGun`，共 21 行）。`sourceId` 为空的折管炮单列为项目例外。

| sourceId | 装备 ID | 名称 | 原表 effectId | 目标 clip | 命中 driver | 现状 |
| --- | --- | --- | ---: | --- | --- | --- |
| 41 | `item.first_main_gun` | 45炮 | 1 | `cannon-hit-01` | 1C | 对 |
| 42 | `item.r01.long_cannon` | 55炮 | 1 | `cannon-hit-01` | 1C | 对 |
| 43 | `item.pine.field_cannon` | 75炮 | 1 | `cannon-hit-01` | 1C | 对 |
| 44 | `item.dune.heavy_cannon` | 80炮 | 1 | `cannon-hit-01` | 1C | 对 |
| 45 | `item.fc.45` | 95炮 | 1 | `cannon-hit-01` | 1C | 对 |
| 46 | `item.dune.rail_cannon` | 105加农炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 47 | `item.fc.47` | 115T型炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 48 | `item.fc.48` | 125加农炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 49 | `item.fc.49` | 125T型炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 4A | `item.fc.4a` | 135加农炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 4B | `item.fc.4b` | 140高炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 4C | `item.fc.4c` | 155加农炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 4D | `item.fc.4d` | 160滑膛炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 4E | `item.fc.4e` | 165T型炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 4F | `item.fc.4f` | 175加农炮 | 39 | `cannon-hit-27` | 1C | 对 |
| **50** | **`item.fc.50`** | **195加农炮** | **5** | **`cannon-hit-ground`** | **2D** | **错：现在走 27/1C/32帧** |
| 51 | `item.fc.51` | 165钢炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 52 | `item.fc.52` | 180高炮 | 39 | `cannon-hit-27` | 1C | 对 |
| 53 | `item.fc.53` | 205加农炮 | 5 | `cannon-hit-ground` | 2D | 对 |
| 54 | `item.fc.54` | 220加农炮 | 5 | `cannon-hit-ground` | 2D | 对 |
| —（无） | `item.gravel.fold` | 折管炮 | 项目新增 | 保持 `cannon-hit-27` | 1C | 项目自定义回退，保留并注明 |

### 2.3 三个 clip 的规格与证据等级（不要混写）

| clip | 帧数/时长 | 证据 |
| --- | --- | --- |
| `cannon-hit-01` | 12 个 PNG 帧（含末尾清空帧）；33 个引擎帧，约 549 ms | 原生动画执行器重放，逐帧像素与时长核对 |
| `cannon-hit-27` | 21 个 PNG 帧（含末尾清空帧）；33 个引擎帧，约 549 ms | 原生动画执行器重放，逐帧像素与时长核对；数据内 effectId 是 `39`（即 `0x27`） |
| `cannon-hit-ground` | 9 个来自用户指定原图的切片 + 1 个清空帧；按 05 重放配置的 tick 共 **37 帧**（含清空） | **项目派生实现**：像素取自攻击图集指定切片，节奏/位置参考 05 重放。它不像前两组那样是逐像素原生追帧，不能升格描述为“原机 05 逐帧核实通过” |

- `01/27` 资料：[art/fc_combat/README.md](../art/fc_combat/README.md)、`art/fc_combat/manifest.json`、`art/fc_combat/verification.json`。**不要修改其中任何 PNG、帧时长、锚点、trace 或哈希。**
- 05 地爆资料：[art/fc_combat/source/ground-burst.json](../art/fc_combat/source/ground-burst.json)。它的 `frames` 有 9 个切片，tick 为 `2,3,4,5,10,3,4,3,2`，另有 `clearTicks:1`，合计 37 帧；`impact:[48,48]`。
- 画布/锚点/清空帧约定在 [CannonImpact.ts](../client/assets/scripts/game/presentation/shared/CannonImpact.ts) 中已实现；不要把固定 96×96 画布按内容裁边，不要把帧时长改成统一 100 ms，也不要丢掉末帧透明清空。
- 2026-12-29 下载的 [art/fc_full_resources](../art/fc_full_resources/README.md) 是原版素材归档（12 张图集、65 个 Sounds Resource WAV、53 个 Zophar MP3、NSF 等）。**本任务不需要重新下载它，也不要拿它替换现有运行时已验证资源。**

### 2.4 原声与编号

| 时机 | driver 编号 | 运行时声音 key / 文件 | 依据 |
| --- | --- | --- | --- |
| 主炮发射（所有主炮共用；05 重放也记录为 1B） | `1B` | `cannon` → `battle-cannon-original.wav`（源 `art/fc_combat/audio/cannon-fire-original.wav`，SHA-256 `f399432e890da34788238d067f7a740ed108b00d2c96e40a89668b7f504bd5a3`，300 ms） | `source/cannon-audio-extraction.json`：01 重放在 projectile frame 265 调 1B；`ground-burst.json.replay.launchSound = "1B"` |
| 01 / 27 类命中 | `1C` | `cannonImpact` → `battle-cannon-impact-original.wav`（源 `art/fc_combat/audio/cannon-impact-original.wav`，SHA-256 `fea0f03003260dc5292e71e31fb6f696d65510b99ec6424f80d19b919114c37d`，约 1.219 s 含静音尾） | 01 重放 impact 调 1C（`cannon-audio-extraction.json`）；当前项目对 27 共用 1C，见下条证据说明 |
| 05 类命中（195/205/220） | `2D` | `groundImpact` → `fc_combat/audio/sfx-19.mp3`（Zophar 编号；SHA-256 `d1fb4cd807dc97aa9022fa607f9932d8281d2430f497a1969b09df2bce083cc5`，约 2.8 s，实际发声约 1.8 s） | `ground-burst.json.replay.impactSound = "2D"`、`ground-burst.json.sound`；测试要求该哈希 |

**证据边界，请照实保留：**

1. 仓库里明确记录的原生重放声音编号：01 的 `1B`/`1C`；05 的 `1B`/`2D`。**27 类命中沿用 `1C` 是当前项目的共用约定**，不是本文件新提供的原机证据；不要把它写成“27 已逐项 native 验证声音”。有余力且能用原执行器复放时才补证；没有证据就不要改 27 的现有 1C。
2. `art/fc_combat/source/effect-catalog.json` 的 `pending` 仍把 effectId 5 记为未发布/未完成原生追帧；`art/fc_combat/verification.json` 是 v3 的原始记录（`partial-main-cannon-coverage-2-of-3`）。**不要把 v3 的 `verification.json` / manifest 改成“全部通过”；不要把 05 地爆写成原机逐像素验证。** 本次只是让游戏逻辑按原表承认 05 并选择项目已有的 ground clip。
3. `art/fc_full_resources` 里有两套数字易混：
   - `05_sound_effects/wav65_sfx/sfx-19.wav` 是 **The Sounds Resource 的 65-WAV 包第 19 条**；
   - `05_sound_effects/mp3_53_zophar/sfx-19.mp3` / `art/fc_combat/audio/sfx-19.mp3` 是 **Zophar 的 53-MP3 包第 19 条**，也是当前 `groundImpact` 使用的文件。
   两套编号不同、不是同一个声音，不能按同名互换；更不能用 65-WAV 的序号当 driver ID。

## 3. 当前代码哪里在重复维护错误映射

以下是 2026-12-29 下文的实际状态，行号可能随其它改动移动，**以符号/字符串为准**：

1. **`client/assets/scripts/game/presentation/shared/CannonImpact.ts`（根因）**
   - 顶部有手写 `small = new Set([...5 个 ID...])`。
   - `cannonClip(id, special=false)`：`item.fc.53`/`item.fc.54` → `cannon-hit-ground`；`small` 里的 5 门 → `cannon-hit-01`；其余 → `cannon-hit-27`。
   - 因此 `item.fc.50` 195 落入 27。注释里的 “195 and the chapter's folding gun retain 27” 要改。
   - `special` 参数是 S-E 等非主炮的既有回退，**不在本任务范围**；不要顺手重构 S-E。
2. **`client/assets/scripts/game/presentation/shared/BattlePlayback.ts`**
   - `groundBurst(cue) = cannonClip(cue.mainGunId) === 'cannon-hit-ground'`；
   - `cueImpact()`：地爆 34 帧，否则 32 帧；
   - `contactDuration()`：地爆 37 帧，否则 33 帧；
   - `cannonSound()`：地爆 `groundImpact`，否则 `cannonImpact`；
   - 群攻 `splash` 和 `attack` 共用这些判定。只要 `cannonClip` 分类正确，195 的时点/音效应自动跟随；**必须有测试覆盖 195 的 attack 与 splash**。
3. **`client/assets/scripts/game/presentation/shared/BattleScene.ts`**
   - 在 attack/splash 中都用 `cannonClip(...)` 取 clip；`cannon-hit-ground` 会改用地爆定位 `groundPlacement`、倍率、清空时序与震动。应验证 195 切过去后画面位置/倍率正确。
   - 现在 `frame.shakeY` 的偏移表用 `cue.mainGunId === 'item.fc.54'` 区分 220 的专属震动，其余地爆（改后会包含 195、205）走短震动。**保留 220 专属幅度；195 与 205 共用现行地爆震动**（除非有新的原机依据，别自行新增特例）。
   - `drawCannonFlight` 也按 clip 选 shell 尺寸/炮口效果；195 切到 ground 后飞行阶段也会用 ground 的视觉。这属于同一次 05 分类的预期结果，要实际检查而不是只改命中一帧。
4. **`client/tools/preview-vehicle-weapons.cjs`**
   - `cannonClip(item.id)` 决定试射场 clip（这部分会自动跟随修复），但 `note` 文本仍是旧逻辑：对 `family===5` 写“原表为 05，本作从 205 炮开始使用地爆，195 保留大型爆炸 27”。必须改为由结果生成的事实描述，删掉这句错误解释。
   - 同文件把 `['53','54']` 作为“该炮最多按四倍显示”的提示名单；195 改用 05 后应将它纳入（或改成按 clip 判断，别再重复名单）。
   - 生成物 `art/vehicle_armament_v2/range/range.generated.js` 由该脚本写出，不要手改。
5. **`client/tools/preview-cannon-impacts.cjs`**
   - 它用 `cannonClip(id)` 得到地爆布尔、生成 `art/fc_combat/impacts/runtime.generated.js`。
   - **重要约束：** 该脚本第 12–15 行会单独 `ts.transpileModule` `CannonImpact.ts` 并断言转译结果里没有 `require(`。所以不要在 `CannonImpact.ts` 里引入 `chapterItems` 或 JSON 的运行时 import；否则双炮对照页生成会坏。优先把映射做成该文件内无依赖的纯函数（例如按 `sourceId` 或纯表查询），由已经有 `chapterItems` 的调用方传 `sourceId`，并同步改这个工具。
6. **`client/tools/pack-ground-burst.cjs`**
   - 第 130 行左右把 `battle-data.json` 的 provenance 写成 `ground-burst.json — 205 / 220, ...`；`ground-burst.json.weapons` 也仍是 `["item.fc.53","item.fc.54"]`。应加入 `item.fc.50`（顺序保持弹药表/攻击力顺序 `[50,53,54]` 或并注明排序要求），并重跑工具刷新 `battle-data.json` 的派生内容。`battle-effects.png` 的 01/27 区域不能变。
7. **测试（现在把错误写成了预期）**
   - `client/tests/battle-presentation.test.cjs` 的 `main guns follow the source table ...` 用例：当前 `const ground=['53','54'].includes(sourceId)`，并把 `family===1 ? 01 : 27`，即把 `family===5` 的 195 当 27。必须改成完全由原表推导：
     - `effectId 1 → cannon-hit-01`
     - `effectId 39 → cannon-hit-27`
     - `effectId 5 → cannon-hit-ground`
     - `sourceId` 缺失（折管炮）→ 显式预期 27，并注释“项目新增”。
   - 同一用例的震动断言 `seen` 现在期望只有 `[['item.fc.53',-4],['item.fc.54',-6]]`；195 变地爆后若走统一短震动，应把 195 的期望补上，确保是有意验收，不是测试意外。
   - `client/tests/cannon-impact-audio.test.cjs` 会断言 `d.guns.filter(g=>g.clip===spec.clip).map(g=>g.id)` 等于 `ground-burst.json.weapons`。更新 spec 后要保持 `preview-vehicle-weapons.cjs` 的输出顺序与它一致，并新增/保留 195 的 `groundImpact`、34/37 帧、2D 记录断言。
   - 其它测试若写死了 `53/54`、地爆两门或 195→27，一并更新；改完用第 4 节的检查兜底。
8. **文档/生成文本（旧结论，需同步）**
   - `art/vehicle_armament_v2/range/README.md`：“195 加农炮保留 27。” → 改；并按实际说明 195/205/220 三门共用 05 地爆。
   - `docs/战斗界面UI与菜单设计.md`：“205、220 命中用 2D，其他主炮用 1C”“205 和 220 飞行 34 帧…”等 → 改为 195、205、220 共三门。
   - `docs/归途开发与验收大纲.md`、`docs/previews/chapter01-hunter/README.md` 有之前“195 保留 27”的验收记录 → 在对应条目旁明确标注“已于本次对齐修正：195→05 地爆/2D”，或追加新的验收段；不要留下与当前代码矛盾的“现状”描述。
   - 固定历史 v3 包副本（`art/fc_full_resources/04_attack_effects/verified_main_cannon_fc_combat_v3/**`）不要改；它是归档。

## 4. 必须做的修改（建议顺序）

1. **建立单一、可测试的原表映射**：至少覆盖 `0x41–0x54` 这 20 个 `sourceId`；不要按装备显示名、攻击力区间或 `small` 名单猜。可写成纯函数 `mainCannonEffectForSource(sourceId)` / `cannonClipForSource(sourceId)`；保持 `CannonImpact.ts` 无运行时依赖，或同步调整会单独转译它的工具。找不到 `sourceId` 时走明确回退，不要下标越界。
2. 把 `CannonImpact.ts` 的 `cannonClip` 改为依据原表/纯函数（主炮路径），并让 `0x50` 得到 `cannon-hit-ground`。保留 `special` 原有回退，别改副炮/人物/S-E。
3. 让所有主炮路径跟随分类：`BattlePlayback` 的 34/37 帧和 `groundImpact`、`BattleScene` 的地爆定位/倍率/震动/清空，以及群攻 `splash`。验证没有额外按旧 ID 名单拦截 195 的地方。
4. 更新 `art/fc_combat/source/ground-burst.json` 的 `weapons`（加 `item.fc.50`），重跑 `pack-ground-burst.cjs` 与 `export:v1` 等派生链；保留原图像素、帧 tick、锚点、声音 hash 的断言。`battle-effects.png` 的已验证区域与前缀字节不得变化。
5. 更新 `preview-vehicle-weapons.cjs` 的说明文本/地爆提示名单，重新生成 `range.generated.js`；重新生成 `art/fc_combat/impacts/runtime.generated.js`；更新 `pack-ground-burst.cjs` 的 provenance 字符串。
6. 把上述测试从“编码旧错误”改为“从 `effect-catalog.json` 推导并验证”，加入 195 的正向断言（视觉、时点、声音、清空、群攻、关闭闪烁/减动效模式）。
7. 更新第 3 节列出的现状文档；不要改历史原文时应加清晰的“修正补记”。最终答复列出修改文件、验证命令/真实输出、未验证项。

### 不能做/不要跑偏

- 不要修改或重生成 01/27 的已验证 PNG、时间轴、锚点、manifest/verification 的原始结论；不要改 `cannon-fire-original.wav`、`cannon-impact-original.wav` 或 `sfx-19.mp3` 的字节/哈希。
- 不要把 05 地爆说成原机逐帧验证；不要删掉 `effect-catalog.json` 的 pending 记录来伪造“全部通过”。如要新增证据，单独记录来源。
- 不要重下素材、替换为 65 WAV、重命名声音文件、用 `wav65_sfx/sfx-19.wav` 替换 `mp3_53_zophar/sfx-19.mp3`。
- 不要重画/新增爆炸帧、不要按目标重新居中裁边、不要将地爆时长改为 33 或把清空帧去掉。
- 不要顺手修改副炮、S-E、人物武器、普通主炮物理伤害结算、弹药扣除规则或战斗 UI；本任务只改主炮命中爆炸的表现分类与对应命中音效/时点及其派生产物。
- 工作区已有大量与本任务无关的未提交改动。开始前先看 `git status --short` / `git diff`，只保留/交付本任务相关差异，不要回滚他人的改动；不要提交或推送（除非用户另行要求）。

## 5. 验收标准

完成后应能证明下面全部成立：

- **穷举 20 个原版主炮**（按 `sourceId`）：01 类 5 门、27 类 12 门、05 地爆 3 门（195/205/220）；`item.gravel.fold` 单独为项目回退 27。当前代码的“27 类 14 个装备”不再出现。
- **195加农炮**：开火后第 34 帧进入命中，命中帧为 `cannon-hit-ground-00` 对应的地爆帧集合，命中声音 key 为 `groundImpact`（2D / `sfx-19.mp3`），命中段共 37 帧含最后清空；在第 32 帧仍在地爆尾段，约 37 帧后 sprites 为空；不走 `cannon-hit-27`，不出 `cannonImpact`。群攻 `splash` 同样正确，随后目标不重复触发错误声音。
- **205/220** 仍使用地爆（220 的专属震动幅度保留），**01 类 5 门与 27 类 12 门**的视觉/时长/声音没有回归；关闭闪烁（`reducedMotion`）仍有静态帧且最终清空；落空（miss）不播放命中爆炸/命中声。
- 原表是唯一主炮分类依据：代码和生成工具里不再残留 `small` 集合、`['53','54']` 地爆名单或 `family===1?...:27` 这类把 05 静默折叠成 27 的逻辑（历史文档/归档除外）。
- 原版资源与证据文件未变：`art/fc_combat` 的 01/27 PNG、manifest 哈希、`cannon-fire-original.wav` / `cannon-impact-original.wav` / `sfx-19.mp3` 哈希保持；`ground-burst` 的像素与 tick 未变（只扩展 `weapons`/派生 provenance 等元数据）。
- 在 `client` 下通过（真实运行，不要只声称）：

  ```powershell
  npm run build:logic
  node --test tests/battle-presentation.test.cjs tests/cannon-impact-audio.test.cjs
  npm run typecheck:logic
  npm test
  ```

  若改了生成链，再按 [art/vehicle_armament_v2/range/README.md](../art/vehicle_armament_v2/range/README.md) 的「数据刷新」顺序运行 `pack-ground-burst.cjs` → `build-interface-sounds.cjs` → `npm run export:v1` → `npm run build:logic` → `preview-vehicle-weapons.cjs` → `preview-cannon-impacts.cjs`，并用各工具的 `--check` 复查生成物一致。

### Codex 最终回复格式（请照填）

1. **结论**：是否按原表完成；195 从 27/1C 改为 05地爆/2D；是否还有未解决差异。
2. **修改文件**：逐个列路径和改了什么（含派生成物/文档）。
3. **21 门主炮对齐结果**：至少给出 `01=5、27=12、05=3、折管炮=项目回退27`，并说明没有其它原版主炮偏差。
4. **真实验证输出**：列出运行命令、通过/失败数量；未验证或证据不足项单独列出（尤其是“27 命中用 1C 仍是共用约定”与“05 地爆是项目派生”）。
5. **未改动的保护项**：01/27 帧、原声哈希、ground-burst 像素/tick 等。

## 6. 快速查阅的文件

- [原版主炮动画表](../art/fc_combat/source/effect-catalog.json) · [05 地爆切片与重放记录](../art/fc_combat/source/ground-burst.json) · [主炮原声提取记录](../art/fc_combat/source/cannon-audio-extraction.json) · [已验证 v3 说明](../art/fc_combat/README.md)
- [CannonImpact.ts](../client/assets/scripts/game/presentation/shared/CannonImpact.ts) · [BattlePlayback.ts](../client/assets/scripts/game/presentation/shared/BattlePlayback.ts) · [BattleScene.ts](../client/assets/scripts/game/presentation/shared/BattleScene.ts) · [VehicleSound.ts](../client/assets/scripts/game/presentation/shared/VehicleSound.ts)
- [主炮/地爆战斗测试](../client/tests/battle-presentation.test.cjs) · [主炮音效/地爆测试](../client/tests/cannon-impact-audio.test.cjs) · [试射场生成器](../client/tools/preview-vehicle-weapons.cjs) · [双炮对照生成器](../client/tools/preview-cannon-impacts.cjs)
- [21 门主炮源表](../client/config/chapter01/vehicle-equipment.tsv) · [试射场说明](../art/vehicle_armament_v2/range/README.md) · [本次下载的原版资源合集](../art/fc_full_resources/README.md)（仅作参考归档，不是本任务替换源）
