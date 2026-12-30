# 野外互动音效

## 开箱

[开箱声 WAV](chest-open.wav) · [MP3](chest-open.mp3) · [游戏用 Ogg](../../client/assets/resources/gameplay/v1/interface-chest.ogg) · [修理铺实机](../../docs/previews/chapter01-hunter/README.md#修理铺开箱)

用 Sound 生成短促的锁扣声。对同一段声音做两次降调，保留开头的清脆卡扣，低频部分延后约 0.22 秒模拟箱盖落稳。成品约 0.45 秒，44.1 kHz 单声道。

仅在实体箱子成功发放物品时播放一次，跟随「操作与战斗音效」。调查空箱、背包已满、缺少钥匙均不重放。埋藏品继续用原拾取声。本地预览能在 Creator 导入期间直接读取项目内的音效。音频加载失败时用已有拾取声或确认声。
