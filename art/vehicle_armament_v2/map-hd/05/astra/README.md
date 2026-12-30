# 05 弧阶喷火舱朝向修订

[四向图](directions.png) · [四倍预览](preview-4x.png) · [修订前四向图](hull-base.png) · [独立喷火舱原稿](flame-module.png)

由内置 ImageGen 参照弧阶[侧向稿](../side-source.png)和[四向稿](../imagegen-source.png)生成独立钢蓝色喷火舱。喷嘴朝向与 45 炮一致，初始配装没有副炮。车体、炮塔和轮系沿用原图。

用 `python fit-modules.py` 将四个喷火舱等比最近邻缩小到原图的后舱位置。以各 64×64 格左上为原点，南、西、东、北的放置点依次为 (35, 2)、(37, 19)、(8, 19)、(17, 30)，尺寸依次为 12×18、19×14、19×14、12×18。逐像素对照原图，四个矩形之外的 RGBA 完全一致。

## 内置 ImageGen 提示词

> Use case: precise-object-edit. Create a SPARE PARTS sprite sheet on transparent background. Extract ONLY the small blue-grey metal flame projector box sitting on a short mount behind the teal turret from reference images 1 and 2. Show only this tiny auxiliary equipment. Give it a VERY DISTINCT short forward horizontal copper-orange nozzle with a widened brass tip on its front end. Match the cool bluish-steel box, golden edges, tiny dark cooling slots, dark outline, small base and visual language of the source pixel art. Aim for a simple icon with bold details that reduce clearly to 15 pixels. The box itself is stout, nearly square in plan. The nozzle projects a half box length. No flames. No vehicle, no hull, no wheels, no turret, no main gun, no platform.
> Exactly FOUR isolated views of that ONE SAME small box-shaped weapon. Square canvas organized in 2x2 equal cells. TOP LEFT: looking from ABOVE with nozzle emerging from the lower edge and pointing perfectly DOWN at 6 o'clock. TOP RIGHT: side view from a moderately elevated camera with the nozzle extending horizontally straight out of the LEFT edge toward 9 o'clock. BOTTOM LEFT: side view from a moderately elevated camera, nozzle extending horizontally straight out of the RIGHT edge toward 3 o'clock. BOTTOM RIGHT: looking from ABOVE with nozzle emerging vertically UP toward 12 o'clock from the upper edge of the box. First and last views show the roof, with the copper nozzle projecting STRAIGHT down / up. No oblique or diagonal directions anywhere. Make the nozzle boldly visible and bright on all four icons.
> Crisp, solid chunky pixel art. Generous empty margins, true transparent background, no shadow, no caption, no lines, no grid, no text.
