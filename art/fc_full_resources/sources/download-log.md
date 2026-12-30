# 下载记录

日期：2026-12-29（Asia/Shanghai）。整理根目录：`art/fc_full_resources/`。

## 本次从网络新取得

| 时间（UTC，记录在元数据里） | 来源 | 取得内容 | 结果 |
| --- | --- | --- | --- |
| 07:26–07:29 | <https://www.spriters-resource.com/nes/metalmax/> | 列表中全部 12 个图集详情页及其原始 PNG 下载链接 | 12/12 张 PNG 落盘，未经重绘/裁剪/重编码；逐文件哈希见顶层 `manifest.json` 的 `sheets` 与 `files` |
| 07:33 | <https://sounds.spriters-resource.com/nes/metalmax/asset/398397/> | Sound Effects（J-Sinn，65 files，ZIP） | 原 ZIP `05_sound_effects/wav65_original.zip`，9,092,726 字节，SHA-256 `0cc61ce48cd9196b847e7f3038cee383f612dd2416596529f0992b57d49f08a9`；`zipfile` CRC 测试通过；65 个 WAV 解包并补零改名 |

方法：在本机独立的 Chrome 浏览器配置中完成来源站的安全验证后，在已加载来源页面的上下文中读取下载响应的原始字节并写入工作目录。没有使用第三方镜像，没有改写响应内容；图集只做过落盘与本地文件名重命名。所有 `sourcePage` / `sourceMedia` 原值保存在 [spriters-resource.json](spriters-resource.json)（12 张）和 [sounds-resource.json](sounds-resource.json) 中。

原始站点的列表在下载当天为：

- The Spriters Resource，NES → Metal Max (JPN)：12 个资产（Enemies、Map Characters、Character、Vehicles、Attack Animation、Active Tiles、Caterpillars、Escalator、Quicksand、Space Tunnels、Tileset、Wanted Posters）。
- The Sounds Resource，NES → Metal Max (JPN)：1 个资产 Sound Effects（asset 398397），内部 65 个 WAV。

## 从项目已有整理复制（不是本次重新下载）

来源：[art/fc_combat](../../../art/fc_combat/) v3（2026-10-28 整理；其 README 与 `verification.json` 记录逐帧核对结果）。

- `04_attack_effects/verified_main_cannon_fc_combat_v3/`：整份目录原样复制，保留原内部相对路径（`preview.html` 等可离线使用）。含 33 个主炮命中 PNG 帧、4 倍预览 GIF、引擎像素对照、时间轴、NSF、53 个编号 MP3、2 个主炮原声等；内部另有独立 `manifest.json` 与 `verification.json`。
- `04_attack_effects/attack_animation_all_252912.png`：Attack Animation 原图（与 v3 包 `downloads/metal-max-attack-animation.png` 及本次 Spriters Resource 下载件三者字节一致，SHA-256 `44b8d84c85a9df7a16fe9c6c455177ccf22f4959268a2f0f0da4ca76520054ee`）。
- `05_sound_effects/mp3_53_zophar/`：从 v3 包 `audio/sfx-01..53.mp3` 复制的分类副本，来源为 Zophar’s Domain 的 `SFX 1..53`（前序下载，本次未向 Zophar 重新请求）。
- `05_sound_effects/verified_cannon/`：v3 包的 `cannon-fire-original.wav`、`cannon-impact-original.wav` 副本（JSNES 2.1.0 解码原版 NSF 入口 24/25）。
- `06_music_nsf/metal-max-with-sfx.nsf`：v3 包内 `source/metal-max-with-sfx.nsf` 副本（36,992 字节，96 个入口）。

## 本次没有做的事

- 没有下载 ROM、补丁、可执行程序或盗版安装包。
- 没有用模型生成、重绘或合成任何“原版”素材；没有裁剪 Attack Animation 图集的其他分组。
- 没有把 65 个 WAV 或 53 个 MP3 的编号猜成某个武器/动作的用途。
- 没有改动 `client/` 的游戏代码或运行时资源。

## 校验方式

顶层 `manifest.json` 的 `files` 列出全部 320 个载荷文件的字节数/SHA-256。可运行 `python sources/verify_archive.py` 重算并检查 12 张 PNG 的 IHDR 尺寸、65 个 WAV 的 PCM 头、ZIP CRC/条目字节、NSF 头和主炮帧清单。
