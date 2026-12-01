# 首区战斗场景资源 v01

四种战斗背景：锈河荒野、疏林边缘、回收场、旧工厂。按战斗的 `backgroundKey` 选择，敌方在左、我方在右，地面基线统一。战车沿用确认稿造型的 v04；敌人沿用 v02。

- `backgrounds-source.png`：内置 imagegen 原始背景图，完整提示词见 [generation-prompt.json](generation-prompt.json)。
- `battle-backgrounds.png`：四背景图集，原生每格480×200，工程每格960×400，Nearest整数2倍。
- `battle-data.json`：背景矩形、命中特效的帧矩形/原生时长和音效资源名。
- 常规行动保留8个合成芯片音效，用于个人射击、敌方攻击、普通撞击、防御、补给、脱离、胜利和战败。
- 主炮使用 `battle-cannon-original.wav` 与 `battle-cannon-impact-original.wav`：从原版NSF驱动分别解码开火与爆炸音。依据原生攻击执行器重放，开火请求为0x1B、命中请求为0x1C；爆炸音在特效出现时播放。开火段匹配当前300ms弹道，爆炸段保留完整声音，不混入战斗背景音乐。源文件位于 `../fc_combat/audio/`，解码记录与哈希见 `../fc_combat/source/cannon-audio-extraction.json`。重建时在 `client` 执行 `node tools/extract-fc-cannon-audio.cjs <jsnes-2.1.0目录>`，再构建战斗资源。
- 遇敌音直接使用 [FC原声音源 Track 24](https://fi.zophar.net/soundfiles/nintendo-nes-nsf/metal-max/24%20-%20Track%2024.mp3)，源文件保留在 `../fc_combat/audio/encounter.mp3`，运行副本为 `battle-encounter.mp3`；未重新合成或裁剪。用途参考原版数据重制工程的 `render_battle.cpp` 中 `changeAudio(23)`（NSF零起始编号），原文件哈希见 `battle-data.json` 的 `provenance.encounter`。
- 主炮普通/大型爆炸来自已有 `art/fc_combat` 核验资源，保持原帧顺序和时长。炮口与弹丸为本项目运行时效果，不声称是原版整套开火复刻。

构建资源：在 `client` 执行 `python tools/build-battle-scene.py`，再执行 `npm run export:v1`。运行入口仍为 `assets/scene/main.scene`。

表现由共享的 `BattlePlayback.ts` 和 `BattleScene.ts` 驱动，Cocos与浏览器读取同一份事件和绘制计划。行动序列只影响显示；伤害、弹药、掉落和结算仍由ECS逻辑提交。支持1×/2×/4×、跳过演出、静音及关闭闪烁。

遇敌先在地图上播放500ms全屏明暗闪屏和原版遇敌音，再进行1.8秒战车入场。关闭闪烁时改为渐暗过渡，闪屏不随行动倍速加快。车上武器菜单仅列主炮、副炮、S-E，未装备或无弹药时置灰；徒步菜单仅列个人武器。副炮不消耗主炮弹药，S-E使用独立的 `specialAmmo`，旧存档缺省为0。

详见 [战斗场景实现与验收](../../docs/战斗场景实现与验收.md)。
