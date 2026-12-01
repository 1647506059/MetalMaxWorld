# 商人营地人物动画 v02

当前交付为砂舟、老栓、阿禾三人，共84帧、27段动画；32×32原生，64×64工程显示。左右行走与待机采用 `../side-animation-review/accepted-sources.json` 列出的修正版来源，其余48帧沿用当前交付。

`sources/` 保存仍用于当前非侧面帧及砂舟背向工具包的原始图稿和提示词。它们已从旧版目录迁入；原始来源与哈希在各人物 `animations.json` 中记录。被替代的旧版成品、旧ZIP及明确淘汰的侧面候选图已清理。

从仓库根目录执行 `python tools/characters/rebuild_npc_side_animations.py` 可重新提取已确认的36个侧面姿态并打包当前图集，原有非侧面PNG逐文件保持一致。统一预览与下载位于 `art/animation_delivery/`；使用 `python tools/characters/package_animation_delivery.py --art-only` 更新预览和ZIP，可跳过客户端资源复制。

格式检查报告为 `format-audit.json`。此报告不代表 Creator 编辑器播放或人体动作目视验收通过。
