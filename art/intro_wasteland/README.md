# 《荒野二十年》开场插图与声音

[观看 64 秒字幕成片](years-of-dust.mp4) · [单听男声 WAV](years-of-dust-voice.wav) · [MP3](years-of-dust-voice.mp3) · [中文字幕 SRT](years-of-dust-zh.srt) · [旁白与配乐 WAV](years-of-dust-narrated.wav) · [MP3](years-of-dust-narrated.mp3) · [纯配乐 WAV](years-of-dust.wav) · [MP3](years-of-dust.mp3)

二十年从猎人炸毁计算机算起。荒野上的兵器仍然在作战，幸存者只能守着水源建镇，凑钱请人打通道路。人们为了给病区送药，把开车的本领教给了机器。最后，失踪司机的名字重新出现在工钱簿上。

## 游戏内的时间表

游戏用九张静帧和两条音轨播放，字幕由章节表提供。独立字幕按游戏的 12 个换句时间导出，适合配合纯旁白核对停顿。视频已内嵌中文字幕，是单独导出的看片版，1280 × 720，20 帧每秒。各图源文件即游戏使用的 1672 × 941 PNG。

Creator 预览按男声的实际播放位置换图和换句。关闭男声时跟随配乐。两条音轨都关闭或播放器不再报告进度时，画面仍按下表播到结束。按 X 暂停，再按 X 继续，按 Z 跳过。

| 起止秒数 | 插图 | 字幕与旁白 |
| --- | --- | --- |
| 0–6.5 | [1　熄灯的旧城](../../client/assets/resources/gameplay/v1/opening-1.png) | 一场大破坏，熄灭了旧世界的万家灯火。 |
| 6.5–15 | [2　被炸毁的计算机](../../client/assets/resources/gameplay/v1/opening-2.png) | 二十年前，猎人们炸毁了那台下令灭绝人类的计算机。 |
| 15–21.6 | [3　仍在巡弋的战车和变异兽](../../client/assets/resources/gameplay/v1/opening-3.png) | 可荒野上的战车，再也没等到停火的命令。 |
| 21.6–25.8 | [3　仍在巡弋的战车和变异兽](../../client/assets/resources/gameplay/v1/opening-3.png) | 变异的野兽，霸占了水源。 |
| 25.8–31.7 | [4　守井建镇](../../client/assets/resources/gameplay/v1/opening-4.png) | 幸存的人，守着仅剩的几口井，建起了镇子。 |
| 31.7–35.4 | [5　悬赏与猎人](../../client/assets/resources/gameplay/v1/opening-5.png) | 各镇凑钱，挂出了悬赏。 |
| 35.4–41 | [5　悬赏与猎人](../../client/assets/resources/gameplay/v1/opening-5.png) | 赏金猎人开着战车，一条路，一条路地往外打。 |
| 41–45.2 | [6　过锈河](../../client/assets/resources/gameplay/v1/opening-6.png) | 第四年，车队终于过了锈河。 |
| 45.2–49 | [7　北方的药车](../../client/assets/resources/gameplay/v1/opening-7.png) | 第十二年，北方的病区断了药。 |
| 49–54.9 | [7　北方的药车](../../client/assets/resources/gameplay/v1/opening-7.png) | 修车匠教会了机器开车。药车，日夜不停地往北走。 |
| 54.9–59.6 | [8　空驾驶室](../../client/assets/resources/gameplay/v1/opening-8.png) | 可这两年，锈河镇的司机，接连失踪。 |
| 59.6–64 | [9　工钱簿](../../client/assets/resources/gameplay/v1/opening-9.png) | 工钱簿上，却还有他们新签的名字。 |

[播放时序](../../client/assets/scripts/game/presentation/shared/OpeningSequence.ts) · [Cocos 绘制和声音控制](../../client/assets/scripts/game/presentation/cocos/OpeningFilm.ts) · [游戏配乐](../../client/assets/resources/gameplay/v1/music-opening.ogg) · [游戏旁白](../../client/assets/resources/gameplay/v1/voice-opening.ogg)

## 声音制作

用 Sound 创作器乐配乐。低音吉他带出两声远响，方波短句应答，三角波低音与稀疏的鼓声托住车队。原始 48 秒乐段以四分之三速重采样到 64 秒，降低音高，给叙述留出停顿。游戏中配乐与旁白独立控制。有人声时伴奏音量为 0.32，关闭人声时为 0.72。

本次用 Sound 已保存的同一条普通话男声重新录制了两遍完整独白。采用第二遍的低声叙述，让一个经历过荒野变迁的人回望这二十年。第二句的“灭”借用开头“熄灭”的发音。“往外打”“修车匠”和“失踪”各取第一遍录音中的一小段修正咬字。保留换气和停顿，平衡前后半段音量，十二句都沿用原来的时间位置。

游戏版配乐在第 5.8 至 26.4 秒平滑降低并恢复音量，最深处降低 6.5 dB。第 15 至 21.6 秒，旁白讲“停火的命令”时保留气声和原来的节奏。按游戏伴奏音量 0.32 折算，最终两条 Ogg 解码到 16 kHz 单声道后，该句整段旁白的均方根电平比伴奏高约 12 dB。游戏、带旁白的音频和成片均采用这次调整。单独欣赏的纯配乐 WAV 和 MP3 保留未压低的段落。

## 插图制作

九张原画用内置 ImageGen 生成。先确定第六幅桥上车队的色彩和线条，以同组原创图保持不同年代的场景一致。以下按播放次序列出生成提示词与所用参考。

### 1　熄灯的旧城

参考第 6 幅「过锈河」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. A mournful extreme wide establishing shot of the END OF THE OLD WORLD. From a hilltop, the vast shattered remains of a megacity stretch into a cold dim beige eclipse sky. A gigantic mass of once brilliant glass towers, now gaping charcoal ruins with whole sides missing. In foreground a single rusted broken traffic light hangs forever dark over a freeway falling away into nothing, wrecked abandoned buses, wind-blown sand, a road curling through the valley. The final tiny amber glow of dusk reflected in just a few glass shards. A suffocating cold dust storm on the horizon. An elegy for a lost civilization. No people, no foreground hero, no vehicles in motion, no active lights. Wide depth, strong graphic silhouettes, muted cold blue grey with distant dusty bronze light.
```

### 2　被炸毁的计算机

参考第 6 幅「过锈河」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. Inside the ruins of a vast underground military mainframe chamber. A ruined cathedral of computing, seen from a low angle, the focal point is an utterly lifeless enormous supercomputer with analog relay cabinets and a huge round central assembly cracked open by a precise tank shell hole, thick cut cables pouring out. Abandoned low olive drab tracked tank seen in three-quarter rear view amid debris on the far left, dwarfed by the scale of the devastated room. A faded red rag tied to the short radio aerial, dust motes swirling in one shaft of pale ochre sunlight from a collapsed ceiling far overhead. Cold blues, solemn silence and deep shadows. The battle was twenty years ago. No people anywhere. No face or eyes on the computer, no active effects, no inscriptions, no numbers.
```

### 3　仍在巡弋的战车和变异兽

参考第 6 幅「过锈河」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. A derelict sulfurous desert watering hole in a desolate landscape. Wide menacing side view. Foreground left at the water, two large feral mutant jackals with dark rough fur, scaly spines along their backs, overgrown tusks, bright amber eyes, one bending to drink and the other watchful in profile. An ancient fully automated heavy tank, battered and rusted, creeps along the crumbling highway in the upper right midground. Its prominent long barrel and angular turret pointing left, glowing narrow red targeting sensor, dark tracks, no crew, a plume of dust behind it. Broken power pylons lean across the barren skyline, fragments of rusty pipes emerge from the shore. Backlit by a cruel pale sun in a bleached dusty sky. Heat, danger, deep shadows. Distinct hard pixel edges. No humans, no truck, no shooting.
```

### 4　守井建镇

参考第 6 幅「过锈河」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. On a ridge overlooking an improvised small frontier town in the middle of a vast valley of ash dunes. A single functioning old cast iron hand-pump well in the foreground. The most important visual: adult survivors queuing with dented pails and yellow jerrycans. An older woman works the hand pump, a thin clear stream of water splashes into a battered pail. Beyond them a small community has taken root around this well: shacks made of corrugated metal, reused bus cabins, salvaged car doors and patched rust-red cloth, lit stove pipes, a tilted wind turbine and a wooden watch tower. The first few windows have turned warm yellow as night begins to fall, paper lanterns. The distant dead city on the skyline, faded golden sky. Wide cinematic composition, strong depth, melancholic but a little human warmth.
```

### 5　悬赏与猎人

参考第 6 幅「过锈河」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. A bounty hunters' crew in a dusty post-apocalyptic outpost getting ready to clear a road. Widescreen dynamic low-angle composition. In the LEFT foreground a makeshift bounty board with two tattered sepia paper posters showing just a crude ink portrait drawing of a tusked spiny mutant jackal, no words, no numbers, pinned to a rusty metal pillar. In the center, a hardy middle-aged hunter seen from behind, battered desert poncho, worn leather gloves, heavy boots and tan helmet, carrying a shell, walking toward a large imposing olive green salvage tank in three-quarter view on the right. A second sun-browned mechanic in goggles beneath the open hatch. The tracked tank is worn and patched and has a huge cannon barrel pointing out toward the lonely highway, a red banner on its antenna. Distant twisted high tension towers, dust, dark rolling storm clouds, slanted warm backlight. Strong silhouettes. No labels, writing or logos.
```

### 6　过锈河

该幅为系列基准图。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Chapter one. Late afternoon, twenty years after the final battle. A long view down a rusted iron truss bridge over a nearly dry copper river in a sun-scorched industrial desert. On the right foreground hanging from a patched telegraph post is a weathered metal warning bell, a red rag fluttering beside it. In the left midground a big dusty olive drab cab-over salvage cargo truck, with round headlights lit, weathered split windshield and a tan tarp roped over its bed leads a small convoy toward the viewer across the patched bridge, kicking up amber dust. Behind it a small tracked escort vehicle, far beyond them a tiny scrap-built settlement, ruined high rise silhouettes and huge snapped electricity pylons receding through ochre haze. Low pale sun on the left. Big dark foreground silhouettes, clear sense of depth and scale. Human resilience, the last supply run before dusk. No explosions.
```

### 7　北方的药车

参考第 6 幅「过锈河」、第 8 幅「空驾驶室」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. The northern medicine run. Inside a cold makeshift clinic's garage at blue hour, the same model of olive delivery truck has its driver's door open. On the right a middle-aged mechanic with a wool cap and a thin streak of gray hair leans into the cab toward a jury-rigged electromechanical auto-pilot bolted under the steering wheel. His hand adjusts exposed copper gears, a metal actuator and wiring, small glowing amber and green bulbs. On the left a nurse in a worn cream smock and a gauze mask, bundled in a scarf, holds an open crate containing neat rows of medicine vials in pale paper, more supply boxes stacked behind. Through a rectangular window a chilly northern settlement with a line of waiting people and a snow-rutted road. A distant smokestack in the numb blue light. Original gritty technical design, hard choices, fragile hope. No lettering, no medical cross, no markings or numbers.
```

### 8　空驾驶室

参考第 6 幅「过锈河」。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. An eerie view INTO THE EMPTY DRIVER CAB of the very same dusty olive drab salvage truck from the bridge illustration, parked outside a small industrial settlement at dawn. We look from just outside the open driver's door, an intimate close-up. The large weathered steering wheel angled in the foreground left, chunky circular analog gauges glow a faint warm yellow on the dashboard. In the center-right a clearly EMPTY torn brown leather driver's seat catches a low sharp beam of pale orange morning light. A single long curled cream delivery receipt with a small dark barcode, no legible words, lies diagonally in the middle of the seat with the end over the edge. A cracked split windshield reveals the amber bridge, dust and rust-red pylons. The shadowy cab is midnight blue and teal metal with rust orange edges. NO PEOPLE or silhouettes anywhere. Restrained visual mystery, strong deliberate contrast isolating the small paper on the seat.
```

### 9　工钱簿

参考第 8 幅「空驾驶室」、同组未采用的修理铺等候草图。

```text
An original, finished 16:9 widescreen narrative illustration, full bleed, for a gritty post-apocalyptic retro console RPG called The Road Home. Create a striking hand-composed high-detail PIXEL ART illustration, in the tradition of illustrated 1990s Japanese 16-bit PC adventure game cutscenes. Clearly visible clean square pixels and intentional stepped ink contours, bold readable shapes, clusters of hand-placed highlights, limited filmic palette of iron blue shadows, oxidized russet, ochre dust, faded olive and buttery yellow pinpoint lights, subtle selective dithering. Atmospheric, poignant, deeply lived-in wasteland. One landscape painting filling the entire image. Not a game screenshot, no frames, no borders, no insets, no writing, no lettering, no UI, no logos, no watermark. Compose as a wide cinematic still with the story focused in the central 70 percent height. No supplied or recognizable franchise characters. Use the supplied illustration(s) as a visual continuity guide only, match the highly detailed pixel art, palette, dark linework and wide 16:9 aspect ratio. This is a NEW single illustration from the same story at another moment. Final shot. An intimate oblique close-up from a weathered clerk's point of view. In a dilapidated wasteland truck station weigh office at midnight he has just opened a very old canvas-bound wages ledger on a battered wooden counter. The left foreground shows one older male hand in a stained ochre work sleeve holding down the curled page. Near center an ink-black row of freshly hand-scrawled signature marks in old ruled columns, absolutely illegible pen squiggles, no legible letters or digits. A stubby pen with wet ink nearby, a dirty cracked mug and a low amber kerosene lantern. Through a grimy window in the background on the right, the same olive truck with round glowing headlights parked unattended in the cold predawn blue yard beneath crooked power lines. Empty darkness. The book catches the only amber light, an ominous unsolved mystery. No people outside, no extra text or graphic overlays.
```
