# FC《重装机兵》美术参考

用户于 2026-10-27 明确要求直接参考原作美术。本轮地图使用原版像素数据重新拼接，保持色板和 16 × 16 像素；工程图集仅做最近邻 2 倍缩放及 padding。

山体接缝修正保留原版山体像素，并依据相邻山格选择中段、左右收边与孤立碎岩；沙地与草地背景仅在原版色板内替换。此项背景适配逐块记录在 `original-art-provenance.json` 中，验证时按记录核对，不把适配后的图块标记为完全未经处理的原图。

- 实机画面参考：[Metal Max (1991)](https://backloggd.com/games/metal-max/)，本地 `metal-max-overworld.webp`。
- 像素数据来源：[MetalMaxRemake/metalmax](https://github.com/MetalMaxRemake/metalmax/tree/21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359)。快照提交 `21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359`。
- 解码文件：`app/src/main/cpp/maps/tile_bmp.cpp` 的 `bitmaps[1904][256]` 与 `graphic/palette_data.cpp` 的 `palette_rgb`。仅解析数据，没有构建或运行上游代码。
- 数据上游致谢：AFoolLove / MetalMaxRe；参考项目作者 park671，项目的 Apache 2.0 声明保存在 `metalmax-source-LICENSE.txt`。原始游戏美术为 Crea-Tech / Data East 的 FC《Metal Max》（1991）美术，不标注为本项目原创。
- 自包含快照：`metal-max-pixels.json`；逐块来源与像素哈希：工程目录 `original-art-provenance.json`。
- `metal-max-original-world.png` 和带编号的图块索引仅供对照；本项目的最终地图是 `../World_R01.png`。

`tools/world/import_metal_max_art.py` 可离线读取快照生成图块索引。普通地图编辑使用 Tiled 的 TMJ 源，然后执行 `tools/world/build_world_r01.py --export` 与 `--verify`；不要把原作世界地图当成本项目布局源覆盖现有首区。
