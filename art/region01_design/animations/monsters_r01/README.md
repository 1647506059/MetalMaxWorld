# 首区怪物动画 v01（批准稿母版）

## 采用基准

六只怪物的 idle_00 均从 `art/region01_design/enemies-r01-approved-v01.png` 对应卡片逐像素抽离；可见主体 RGB 保持原样。卡纸、卡框及文字透明化；巨蚁与管炮虫脚下/腿间的暖灰底色、H-07两腿间和左脚内侧的近纸色块、酸囊虫最低行的底纸投影也做了局部透明遮罩。酸囊虫浅色腹节、蜗牛肉身、H-07衣甲和铆牙结构保留。独立母版见 `masters/`，来源裁切与 SHA-256 记录见 `approved-idle-masters.json`。

母版接触表已按用户“还原参考图”的要求复核并修正透明区域；怪物轮廓、颜色与装备来自用户确认的设计板。后续帧以母版作锚点，不缩放、不平滑。idle 有 2 帧（原稿母版 + 局部像素呼吸/闪烁）；attack 有 4 帧（基准、攻击起势、主动作、收势）。动作均使用整数像素变换；攻击内容依次为蚁颚/前足探击、酸囊虫头部回缩与前探、蜗牛眼柄伸缩、炮管蓄力后坐、H-07抬枪后坐、铆牙夹钳张合。朝向均向右，画布预留透明动作空间，锚点记录角色原始底边中点。

## 敌人清单

- 拾铁巨蚁：前冲咬击
- 酸囊杀人虫：前冲喷酸
- 锅壳蜗牛：前冲喷酸
- 断管生物炮：炮口闪光
- 失控试验体 H-07：手持机关炮闪光
- 铆牙：前冲夹击火花

## 输出

- `masters/`：六只透明底逐像素 idle 母版
- `frames/<id>/`：逐帧 PNG；idle 两帧、attack 四帧
- `monsters-r01-atlas.png` + `monsters-r01-metadata.json`：正式图集与帧、尺寸、坐标、锚点、时长和循环数据
- `*-idle.gif`、`*-attack.gif`：动作预览
- `animation-contact-sheet.png`：六只的母版与首个攻击帧对照
- `client/assets/resources/monsters/region01/region01-monsters-atlas.png` 和 `region01-monsters-metadata.json`：客户端正式副本

GIF 为人工预览用途；游戏运行时按 metadata 的 PNG 图集坐标和时长播放。`attack.loop=false` 为单次动作；GIF 预览会重复展示，便于观察。

## 验收/限制

本版完成六只 idle/attack；hit、death 尚未制作。动作来自单张批准设计板，幅度受限于该静态参考，不补画缺失视角或转身细节。图集按 4 列原尺寸打包，无插值缩放。`draft-simplified-v01/` 是之前几何化简版，明确未采用，亦不包含在客户端正式副本或交付 ZIP 中。

## 重建

安装 Pillow 后，在项目根目录运行：

```powershell
python art/region01_design/animations/monsters_r01/extract_approved_masters.py
python art/region01_design/animations/monsters_r01/build_animations.py
```
