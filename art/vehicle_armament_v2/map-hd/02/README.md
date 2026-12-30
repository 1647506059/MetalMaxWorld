# 02 沙脊 · 一体车厢与车顶炮塔

[双视角对照](turret/review.png) · [20 款主炮](turret/loadouts.png) · [出厂四向](turret/preview-4x.png) · [交互试装](../preview.html) · [Creator 记录](../../../../docs/previews/chapter01-hunter/README.md#沙脊换装与队伍试装)

新车初装 45 炮、6 发主炮弹和 2 发 ATM。驾驶室与后厢共用橙色硬顶，炮塔位于车顶，S-E 从车尾斜向前上方。副炮朝向与主炮一致。车轮与地面位置固定。主炮战斗接口在 320×180 画布的 (189, 85)，ATM 支脚在 (244, 97)。发射特效按各层炮轴定位。

## 当前素材

- ImageGen 依据项目沙脊和用户提供的截图制作[车体、炮塔与后挂 ATM](turret/closed-source.png)、[四向车体](turret/map-source.png)及[前后端部](turret/ends-source.png)。提示词分别见[战斗](turret/closed-prompt.txt)、[地图](turret/map-prompt.txt)和[端部](turret/ends-prompt.txt)。
- [装配脚本](../../../../tools/combat/sandcrest.py)使用 [45 炮原稿](bed/source.png)、[三款升级件](bed/modules.png)、[轻中口径](bed/light-source.png)和[重口径](bed/heavy-source.png)的独立炮管，按比例切分后装上[四款制退器](../../brakes/README.md)。朝下只显示单孔，朝上用无开孔的顶面。[折管炮](../../local-parts/README.md)使用独立的分段管身和标准双室制退器。
- 在九车共用的[主炮图集](../guns.png)和[辅助武器图集](../accessories.png)中分别装配 21 款主炮、17 款副炮和 16 款 S-E。车顶 07 与 09 的侧面保留原有机枪切片，车尾 ATM 沿用斜置发射箱。拆装后保留车顶炮塔和车轮位置。
- 发布和复核步骤见[图鉴说明](../README.md)。早期敞斗车方向图仅保留设计来源，原有炮管切片仍供战斗和地图使用。
