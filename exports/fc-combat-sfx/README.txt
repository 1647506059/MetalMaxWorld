FC《重装机兵》　主炮与战斗音效
================================

先解压整个文件夹，再打开 preview.html。音效需手动点播。
打开 wav/nsf-24-cannon-fire.wav 听完整开火，打开 wav/nsf-25-cannon-impact.wav 听爆炸。
cannon/ 中的两张 GIF 可快速看效果。图块时长以 catalog.json 为准。

一、可核对的原声和动画

本包基于项目已有的 art/fc_combat 素材整理。没有从第三方重新下载游戏音画，也没有打包音乐、ROM 或整份 NSF。
53 个 MP3 已逐项与本机原始清单比对 SHA-256。在线核对了 SFX 1–53 的网页编号和 HTTP HEAD 响应，53 个远端文件大小均与本机一致。远端未做逐字节比对。
wav 为项目内原始 NSF 经 JSNES 2.1.0 解码的单声道 PCM，44.1 kHz、16 位。编号从 0 起。收录范围为 24 至 79 中与短音效对应的 53 个入口，排除了 43、60、65。导出时保留约 50 毫秒尾静音，47 号的恒定直流尾部淡出 10 毫秒。
mp3 保留项目提供的 53 个档案编号。sounds.csv 的 MP3 对照按档案次序、时长和分频能量包络推定，不能据此推断游戏事件。WAV 索引 25 和 73 完全相同，MP3 的 02 和 47 也完全相同。两套文件各有 52 个不同的内容。
原始音源和 MP3 的编号并不通用。例如 NSF 24、25 的驱动编号是 0x1B、0x1C。已知用途取自项目的炮击记录和 project-audio.json。音色比对筛选只列出便于比较的长响与爆发声，不代表已核对 S-E 用途。

cannon/frames 中的普通爆炸 01 有 12 帧，大型爆炸 27 有 21 帧，均含末尾清空帧。每组 33 个 FC 引擎帧，约 549 毫秒，原生画布 96×96，锚点 (48,48)。回放对照覆盖 64 个非空画面、19,642 个可见像素。只含命中效果，没有补画炮口或飞行弹道。
普通爆炸 01 的回放在第 265、297 帧调用开火和命中音。cannon/01-demo.wav 是按 32 帧间隔制作的联播示意，使用项目的 300 毫秒开火片段。完整独立开火音约 887 毫秒，命中音约 1219 毫秒。sources/cannon-audio-extraction.json 记录的是项目短版。
weapons.csv 中 20 门主炮沿用项目的原版动画表。01 对应 5 门，27 对应 12 门，另有 3 门的 05 尚缺正确绘制记录。27 的配音未验证。

二、S-E 参考区

study/ 中 35 张透明图块按落地爆发、火柱受击、光束落点、爆心与环形碎片分组。取自项目已有的同一张攻击图，去掉图纸黑色及近黑色底，保留原有彩色像素。每个矩形和画布上的位置见 catalog.json。火柱取自标为 Original 的行。
这些图块可能被多种攻击共用。原图未给出 S-E 装备绑定表，16 件 S-E 的武器对应、音效编号和实机时序尚未确认。页面按图纸排列作示意播放，预览锚点和时间只为浏览设计。没有将这些组标为原版完整动作或接入游戏。音画均未用《归途》自制特效替代。

三、来源与核对

原游戏　Crea-Tech / Data East，FC Metal Max，1991。
原图整理　sveoxhy，Attack Animation，保留完整带署名原图 sources/attack-animation.png。
https://www.spriters-resource.com/nes/metalmax/asset/252912/
编号档案　Zophar’s Domain，项目已保存的 MP3。
https://www.zophar.net/music/nintendo-nes-nsf/metal-max
音源参考　MetalMaxRemake/metalmax，21ecbe0f2d5bb79b1ce31ae3738f6fdfdb13d359。项目中 NSF 的 SHA-256 记录于 catalog.json。
原始回放与武器表　项目 art/fc_combat/source，参考 AFoolLove/MetalMaxRe，JSNES 2.1.0。
代码许可文本存于 sources/，其适用范围为相应代码。本包未取得额外游戏素材授权。
另核对过 J-Sinn 的 65 个 WAV 网页清单，页面仅按顺序编号，该 ZIP 未收录。本包中的 WAV 来自本地音源。
https://sounds.spriters-resource.com/nes/metalmax/asset/398397/
