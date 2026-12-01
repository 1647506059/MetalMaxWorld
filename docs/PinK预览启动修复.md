# PinK 预览启动修复（2026-10-28）

PinK 内置 Cocos 4.0 beta 与 Creator 3.8.8 在同一个工程中共用 `temp/programming`。此前在原工程直接执行 Creator 构建后，PinK 的编译记录仍然引用 6 个已缺失的引擎模块，预览加载返回 HTTP 500，随后出现 SystemJS 加载失败和入口组件缺失。

已调用当前 PinK 后端自己的 `clearCacheAndRebuild()` 重编译编辑器和预览脚本，并刷新后端的预览加载记录。65 个生成模块已恢复。当前已打开的场景 Webview 仍可能保留旧模块，需要关闭预览与 `main.scene` 标签，再重新打开 `assets/scene/main.scene` 并点击 Play。

`tools/creator.cjs` 现在会在发现本工程有存活的 PinK 后端时拒绝启动另一个 Creator 导入器或编译器。`npm run build:creator:windows` 使用独立工程目录，不与 PinK 争用编译缓存。原生程序的启动不受此保护影响。

可在 PinK 已启动时执行 `npm run verify:preview:pink`（默认服务地址 `http://localhost:9527`）。此检查读取实际预览服务，校验全部脚本可加载、模块依赖可解析、入口类存在，以及三个导入场景保留脚本绑定。报告保存到 `client/.validation/creator/pink-preview-cache.json`。

本次缓存检查通过：65 个 HTTP 模块、254 个导入依赖。原生 JSB 复测也通过 7 个场景检查点。当前窗口自动化返回 `coordinate input geometry is unavailable`，未能执行预览刷新，因此这两项检查不代表 PinK 画面已人工验收。
