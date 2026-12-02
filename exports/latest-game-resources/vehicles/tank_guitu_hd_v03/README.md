# 归途 · 高清战斗车体定稿

2026-12-02 确认。后续生成「归途」高清战斗车体时，附上[定稿车体](parts/chassis.png)，使用[车体生成模板](chassis-generation-prompt.txt)。模板中的可替换项用于填写本次要画的变化。

[战斗换装预览](preview.html) · [原像素与高清定稿对比](comparison.png) · [换装示意图](preview.png) · [大世界行驶预览](map-preview.html)

## 车体与透视

车头朝左。左端挡泥板的上表面经一条短斜边折入前端面，侧甲长边水平向右延伸。下方履带沿同一个车头转折向后绕回，三只小轮半藏在侧裙下。这个转角、接地线、炮塔比例和上色都以定稿 PNG 为准。

定稿图为 134×140 的透明车体层，包含锅盖炮塔。车体在 320×180 画布上的位置是 (122, 27)。装配位置、图层顺序与各部件的挂点统一见 [layers.js](layers.js)。

## 换装与参考图

预览默认空挂，可独立更换主炮、副炮与 S-E。主炮装在炮塔左侧，副炮装在炮塔顶部。装甲发射箱与外露火箭弹架共用车尾近侧的导轨，底座贴住甲板，前端向画面左上方抬起。两款 S-E 的成品图层已包含这个倾角，按 layers.js 的坐标直接叠图。静态战场对比展示开局轻型主炮。

- 配件绘制使用[武器源图](source-weapons.png)和[配件提示词](generation-prompt.txt)，装配时使用 parts/ 内对应的独立 PNG。
- 锅盖炮塔的细节可参照[独立炮塔源图](source-turret.png)和[炮塔提示词](turret-generation-prompt.txt)。

## 大世界四向资源

[大世界行驶预览](map-preview.html)中可以比较[高清四向图集](map/hd-atlas.png)与[原像素图集](map/classic-atlas.png)。每方向两帧，以 32×32 像素呈现。行驶时每 200 毫秒切帧，第二帧上抬 2 像素。[四向生成提示词](map/generation-prompt.txt)配合[四向原稿](map/source-perspective.png)使用。[行驶对比动图](map/drive-comparison.gif)
