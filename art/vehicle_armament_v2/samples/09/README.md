# 赤牙战斗空车候选

[查看空车](chassis.png) · [放大预览](chassis-4x.png) · [ImageGen 源图](source.png)

采用用户最后确认的方向，朱红低矮车身、平直暗红裙板、黑色履带、六个负重轮和靠前的厚实方炮塔。颜色、像素密度和高光参考项目既有车辆。空炮座留给可替换的长炮。

画布 320×180，透明内容边界为左上 `(100,76)`、右下 `(279,166)`，接地中心 `(190,166)`。初步挂点为主炮 `(136,101)`、副炮 `(204,82)`、S-E `(251,119)`。这些位置需要试装后确认，特别是炮口火、炮塔遮挡及后舱装备。

生成源图围绕 alpha 至少 16 的内容裁切，保持宽高比例以最近邻缩为 180×91，再放到透明画布，清除 alpha 小于 16 的背景噪点。检查了透明背景、左向轮廓、六轮和接地位置。当前为静态候选，尚未完成装备、动画或 Cocos 验证。

## 生成提示词

使用内置 ImageGen，参考现有 01 归途与 08 磐炉的空车体。

> Create one ORIGINAL red heavy tracked tank battle sprite for the SAME game as the two reference vehicle sprites. Match their pixel density, rich clustered highlights and shadows, dark outlines, restrained wear, warm overhead lighting, and hand-pixelled detail. Strictly LEFT-facing side profile, parallel projection. Compact low-slung vermilion-red armored hull, long straight dark-red side skirt and black continuous track with six exposed dark iron wheels. Distinct squat boxy thick turret shifted slightly forward, small left-facing dark mounting socket. No attached cannon: this is an unarmed chassis with an empty socket for a separately equipped long cannon. Empty compact roof mount and rear deck space for future gear. Strong recognizable red classic-tank silhouette, clean proportions, full vehicle visible with generous transparency. No white stripes, no markings, no insignia, no text, no background, no smoke, no flames, no effects, no other components. Original work with no recognizable franchise vehicle or logo.
