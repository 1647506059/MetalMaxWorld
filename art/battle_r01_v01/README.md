# 首区战斗场景资源 v01

四种战斗背景：锈河荒野、疏林边缘、回收场、旧工厂。按战斗的 `backgroundKey` 选择，敌方在左、我方在右，地面基线统一。战车沿用确认稿造型的 v04；敌人沿用 v02。

- `backgrounds-source.png`：内置 imagegen 原始背景图，完整提示词见 [generation-prompt.json](generation-prompt.json)。
- `battle-backgrounds.png`：四背景图集，原生每格480×200，工程每格960×400，Nearest整数2倍。
- `battle-data.json`：背景矩形、命中特效的帧矩形/原生时长和音效资源名。
- 常规行动保留8个合成芯片音效，用于个人射击、敌方攻击、普通撞击、防御、补给、脱离、胜利和战败。
- 常规主炮使用 `battle-cannon-original.wav` 与 `battle-cannon-impact-original.wav`：从原版NSF驱动分别解码开火与爆炸音。依据原生攻击执行器重放，开火请求为0x1B、命中请求为0x1C；爆炸音在特效出现时播放。开火声持续 300 毫秒，弹道持续 32 帧约 532 毫秒，爆炸段保留完整声音，不混入战斗背景音乐。源文件位于 `../fc_combat/audio/`，解码记录与哈希见 `../fc_combat/source/cannon-audio-extraction.json`。重建时在 `client` 执行 `node tools/extract-fc-cannon-audio.cjs <jsnes-2.1.0目录>`，再构建战斗资源。
- 遇敌音直接使用 [FC原声音源 Track 24](https://fi.zophar.net/soundfiles/nintendo-nes-nsf/metal-max/24%20-%20Track%2024.mp3)，源文件保留在 `../fc_combat/audio/encounter.mp3`，运行副本为 `battle-encounter.mp3`；未重新合成或裁剪。用途参考原版数据重制工程的 `render_battle.cpp` 中 `changeAudio(23)`（NSF零起始编号），原文件哈希见 `battle-data.json` 的 `provenance.encounter`。
- [195、205 和 220 地爆](../fc_combat/source/ground-burst.json)采用指定原图右侧的 9 格，合并到 [battle-effects.png](battle-effects.png)。开火后第 34 帧触地，命中段含清空共 37 帧。音效使用客户端现有 `fc_combat/audio/sfx-19.mp3`，与 05 号动作的命中声 2D 对应。在 `client` 下运行 `node tools/pack-ground-burst.cjs` 后运行 `npm run export:v1`。见[试射场和刷新方法](../vehicle_armament_v2/range/README.md)。
- 主炮普通/大型爆炸来自已有 `art/fc_combat` 核验资源，保持原帧顺序和时长。主炮炮口焰、金属弹丸、连射副炮曳光、导弹、火柱与电击使用[攻击图切片](../fc_combat/source/vehicle-shot-cuts.json)。飞行路径、武器分配和新增动画时长为项目配置。

构建资源：在 `client` 执行 `python tools/build-battle-scene.py`，再执行 `npm run export:v1`。运行入口仍为 `assets/scene/main.scene`。

表现由共享的 `BattlePlayback.ts` 和 `BattleScene.ts` 驱动，Cocos与浏览器读取同一份事件和绘制计划。行动序列只影响显示；伤害、弹药、掉落和结算仍由ECS逻辑提交。支持1×/2×/4×、跳过演出、静音及关闭闪烁。

遇敌先在地图上播放500ms全屏明暗闪屏和原版遇敌音，再进行1.8秒战车入场。关闭闪烁时改为渐暗过渡，闪屏不随行动倍速加快。车上武器菜单仅列主炮、副炮、S-E，未装备或无弹药时置灰；徒步菜单仅列个人武器。副炮不消耗主炮弹药，S-E使用独立的 `specialAmmo`，旧存档缺省为0。

详见 [战斗场景实现与验收](../../docs/战斗场景实现与验收.md)。

## 徒步攻击

战斗图集下沿共 47 个射击切片，含 [17 个车载切片](../fc_combat/source/vehicle-shot-cuts.json)和 [30 个人物切片](../fc_combat/source/personal-shot-cuts.json)。图集尺寸保持 768 × 624。运行时按战斗事件里的 `personalWeaponId` 定位动作。新增或改动切片后按[刷新步骤](../vehicle_armament_v2/range/README.md#数据刷新)更新图集与试射场。
