# 归途副炮与 S-E 独立样稿

本目录包含两个分别由内置 ImageGen 生成的透明源稿。均为静态候选，尚未接入游戏。车体与 55 主炮使用同目录上一级已有的 [55 炮试装](../55-mount-preview.png)。

| 装备表编号 | 游戏装备 | 源稿 | 等比例候选 | 左上位置 | 参考挂点 |
| --- | --- | --- | --- | --- | --- |
| `65` | `item.r01.20mm`，07 机关炮 | [源稿](07-imagegen-source.png) | [41×11](07-candidate.png) | `(180,65)` | `(213,77)` |
| `55` | `item.missile`，ATM 导弹 S-E | [源稿](atm-imagegen-source.png) | [47×15](atm-candidate.png) | `(220,84)` | `(245,99)` |

三槽同装见 [320×180 原图](01-full-loadout.png)、[4 倍检查图](01-full-loadout-4x.png)及[192×108 战斗视口比例图](01-battle-scale-4x.png)。所有位置均以 320×180 画布左上角为原点。副炮与 S-E 使用设计表中对应的塔顶和后甲板挂点，主炮位置沿用上一级的 55 炮试装。

## 已做检查

- 两件由独立的生成调用得到。07 为单管、低机匣与半月座，ATM 为单舱、前部凹口与窄导轨。
- 用源图 alpha 达到 16 的范围定位边界，四周各保留约 22 个源像素，随后使用相同的约 1/22 倍率等比例最近邻缩样，保留原有 alpha。像素取整带来的比例误差小于一个目标像素。
- 静态试装中三槽互不相交，ATM 尾舱位于车体右后。两张候选仍含少量半透明边缘，实际图集前需要在深色、浅色与沙地背景检查。
- 07 的枪管在舱盖右缘附近，缩至战斗尺寸后细节较难辨认。当前只验证了静态尺寸，没有将这一点视为通过。需要在 Cocos 中检查舱盖遮挡、对比度、炮口与开火时序。
- ATM 生成图基本呈水平，略向左上的角度不明显。应结合真实战斗画面决定是否重新生成后再接入。

重建预览在项目根目录运行 `python art/vehicle_armament_v2/samples/01-aux/build-preview.py`。脚本只裁切、等比例缩放和叠合现有素材，不绘制零件。没有制作动画帧或运行图集。

## 出图提示词

两次使用内置 ImageGen 的透明背景模式。共同参考为项目车体 `Guitu-vehicle-asset-pack-20261202/sprites/01-guitu.png` 和 `art/region01_design/animations/tank_guitu_hd_v03/source-weapons.png`，分别用于车型、配色及武器风格参考。

### 07 机关炮

> Use case: stylized-concept. Asset type: isolated game equipment layer for a wasteland pixel RPG. Image 1 is the approved vehicle, use as style, perspective, lighting and palette reference only. Image 2 is reference for the small auxiliary gun’s material style. Generate ONE entirely new 07 machine gun attachment only, no vehicle, no other object. A SINGLE very thin short straight gun barrel pointing exactly left with one dark bore, attached to a small low flat olive rectangular receiver. The right-rear underside has a narrow crescent saddle foot for mounting atop the turret. Keep receiver low and compact, and barrel thin enough to clearly read as a light machine gun rather than a tank cannon. Left-facing side view, olive green and charcoal metal, subtle warm ochre wear, top-left light. Crisp intentional retro pixel art hard edges. True transparent background. Fully visible with comfortable transparent margin. No text, labels, frames, checkerboard, muzzle flash, bullet, smoke, or shadows outside the part.

### ATM 导弹

> Use case: stylized-concept. Asset type: isolated equipment sprite for a wasteland RPG. Image 1 is an approved light tank, for scale, olive material and lighting reference. Image 2 is an equipment style reference only. Create ONE original ATM single missile launcher as one distinct tank S-E module. Its silhouette is one long low rectangular armored launch canister, angled very slightly toward upper left, with one recessed closed front hatch facing LEFT, a separate short reinforcing strip along its rear half, a cut-off rear lower corner, and a narrow mounting foot attached underneath. Low practical profile to fit on a small rear deck without covering the turret. One canister only, no exposed missile, no vehicle, no second weapon, no text or labels, no frame, no fire, no smoke or external shadow. Left-facing side view. Muted olive green, dark steel and sparse ochre wear under upper-left light. Deliberate hard-edged retro pixel art, no gradients or blur. Entire object visible, generous margin, truly transparent background.
