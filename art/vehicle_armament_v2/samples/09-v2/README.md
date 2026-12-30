# 赤牙新参考空车候选

[车体](chassis.png) · [四倍预览](chassis-4x.png) · [透明源稿](source.png)

内置 ImageGen 以用户提供的参考图和项目 08 磐炉车体为输入。新稿突出宽低多面炮塔、斜前甲、分片侧裙和履带，采用红色金属层次。车体没有炮管，供后续独立试装。

源稿裁取 alpha 至少 16 的范围，等比例以最近邻缩为 190×62，放入 320×180 透明画布。低于 16 的 alpha 视为背景噪点。可见范围为 `(95,105)` 至 `(284,166)`，接地中心 `(190,166)`。炮座中心暂定 `(155,121)`，需按长炮及开火效果试装确认。

已检查透明背景、单条可见履带、左向、车顶和侧裙结构。图中灯具成对，是否需要进一步简化、贴合实际游戏尺寸以及其他方向和动画，仍需游戏内验收。

## 生成提示词

> One fictional crimson-red game tank chassis, directly referencing first image's wide low multi-angled turret, low sloped front and thick segmented vertical armored skirts. Render with second image's retro hand-clustered pixel style. Exact LEFT-facing pure SIDE elevation like second reference, ONE single continuous visible track facing viewer, NO visible front face and NO far-side track. The hull is one continuous object with one nose at far left and one tail at right. The turret is wide and low with an empty left-facing mount, NO cannon barrel, no weapons. Crimson and dark maroon weathered steel, rich warm pixel highlights and fine seams, realistic road wheel placement under segmented side skirts. Flat side profile, consistent horizontal ground contact. No letters, logos, flag, white stripe, vignette, border, background or shadows. Transparent. Single chassis fully visible, width more than twice its height.
