人物动画 v02 · 营地侧走修正

本轮替换营地三人左右走路与待机36帧，保留其余48个NPC帧与主角全部帧。被替代的旧版动画与ZIP已清理。修正来源、提示词、逐格检查与播放预览随交付保留。

主角及商人营地动画交付

四人合计108动作帧、35段动画。主角为出厂状态的四向走路与待机；三NPC另有称货、检查工具及整理货物。每帧原生32×32，工程64×64，PNG真透明。逻辑占地仍一格。

打开 preview.html 可离线播放、切换动作；characters-animation-preview.gif 是可分享的动态总览。每人目录包含PNG图集、逐帧PNG、动画JSON、色板及GIF。设计参考、生成提示词和独立验收报告随包提供。

当前没有Cocos .anim文件，未验证编辑器导入。工程已复制资源到client/assets/resources/characters/animation_delivery_v02，CharacterAnimationLoader通过Creator 3.8.8官方API创建运行时clip，已通过该版本类型检查。正式场景替换与战斗/上下车动作尚未完成。

商人营地/人物概念用内置imagegen生成。图稿是原创设计参考，不冒充FC原版截图。动画参照已确认设定，用imagegen生成独立步态并提取帧，未用整图平移冒充行走。
