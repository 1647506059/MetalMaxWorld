# 岬盾 165 主炮样稿

两款为同一口径、不同结构的独立静态候选。165T 型保留直管，165 钢炮使用斜面护罩。两张源图分别由内置 ImageGen 生成，后者参照前者炮口控制视觉尺寸，未通过拉伸、缩放或换色由一款派生另一款。

[满装对照 4×](165-final-comparison-4x.png) · [战斗视口比例对照 4×](165-final-battle-size-4x.png)

| 装备 | 透明源稿 | 透明候选 | 满装试挂 |
| --- | --- | --- | --- |
| 165T 型炮 `4E` / `item.fc.4e` | [源稿](165t-balanced-source.png) | [72×13](165t-balanced-candidate.png) | [试挂](165t-balanced-full-load-preview.png) |
| 165 钢炮 `51` / `item.fc.51` | [源稿](165steel-balanced-source.png) | [68×22](165steel-balanced-candidate.png) | [试挂](165steel-balanced-full-load-preview.png) |

试挂使用现有 04 岬盾的 320×180 透明车体。主炮挂点取 `(159,107)`，两款的候选相对挂点分别为 `(62,6)` 与 `(58,11)`，试挂左上角分别为 `(97,101)` 与 `(101,96)`。整车同时叠加已有炮塔座、副炮与尾部 S-E，主炮不与副炮或 S-E 的像素占位相交。生成后的炮口外缘大小接近，像素图不足以精确量出同口径的真实内径。

从两张 2172×724 透明源图分别裁取 alpha 至少 16 的主体范围，各自等比例最近邻缩至 70 像素和 66 像素宽，再四周补一像素透明边。候选保持采样得到的原始 alpha，不用拉宽或压扁来制造型号差异。4× 图为最近邻显示放大，192×108 图为把整车按项目现有战斗视口比例缩小后的对照，并以 4× 显示。

已检查文件可解码、透明外边、朝左、固定挂点、整车比例及副炮、S-E 同屏。护罩仍压在前炮塔表面，需要在不同车体动作帧和开火帧中实测接缝、炮口火、光照和浅色背景下的半透明边缘。本样稿尚未入图集或导入 Cocos，未验证动态画面或其他车型。

## 生成提示词

165T 平衡版的参考为项目已确认的 [岬盾满装](../../../../../Guitu-vehicle-asset-pack-20261202/fully-equipped/04-capeshell.png) 与同一任务生成的宽护罩样稿，生成工具为内置 ImageGen。

> Design one new interchangeable part for a fictional pixel-art blue six-wheeled game vehicle. Image one is the vehicle for placement, color and lighting reference. Image two is a companion part that uses the same diameter front opening, and is a size reference, not an edit target. Output exactly one isolated left-facing straight tubular 165T attachment on a clean transparent background. The left end is a small visible dark opening with the SAME rim height as the reference part's opening, held in a simple compact short ring. Immediately to the right, a straight parallel blue-gray tube continues almost the whole length, with no bulky wedge body or armor fairing. A short, low right-side connector is inset against the front roof mount. Outer silhouette is approximately 6–7 times wider than its maximum height and compact enough for the small roof. No projecting prongs. Crisp dark navy and muted blue-gray pixel clusters, dark outline, restrained ochre highlights on top, matching first reference. One single fully visible part, transparent outside the part. No vehicle, letters, symbols, background, checkerboard, blur, smoke or glow.

165 钢炮平衡版的参考为同一岬盾满装和本目录的 [165T 源稿](165t-balanced-source.png)，生成工具为内置 ImageGen。

> Create one original detached accessory for the blue six-wheel vehicle in the first reference, in a friendly fictional 2D pixel-art vehicle game. Output one left-facing horizontal piece on genuine transparent background, without vehicle or any other content. This piece and the second reference are interchangeable members of one 165-size family: preserve the approximate visible diameter of the dark front opening and thin rim from the second reference, at the SAME apparent scale, but create a clearly different shape behind that front rim. Directly behind the rim, show a short cylindrical exposed section. The remaining right half has a compact broad asymmetrical armored fairing with a long upper diagonal rising to the rear mounting face, a subtle lower chamfer and flat dark blue side. The fairing's height is roughly twice the rim's height, and its length is roughly three times its height. The part's extreme right is a clean seating face for the first reference's low roof turret. Match the vehicle's muted navy, blue-gray, black outline and restrained warm upper-left edge light. Keep main face readable as solid pixel clusters at about 66 pixels long. Avoid a square muzzle cap, twin prongs, long thin exposed tube, letters, background, gray haze or glow. A single connected part with ample transparent margin.
