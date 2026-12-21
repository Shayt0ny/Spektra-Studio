# Studio 标识更新 · 2026-11-14

用户要求替换临时格栅图标，改用更符合光谱胶片项目的标识。

新标识以胶片画格为轮廓，一束白光穿过片窗后展开为青、紫、暖金三道色带。
深石墨底适配工作区；有限的齿孔和实色色带保留小尺寸识别。
矢量母版为 `desktop/src/assets/spektra-mark.svg`，未引入新的图片或字体依赖。

已同步：编辑器标题栏、观片台、关于窗口、浏览器 favicon，以及 Tauri 使用的
桌面 PNG／ICO／ICNS 资源。关于窗口中原项目、作者和许可证署名保持完整。
图标生成脚本改用已安装的 Tauri CLI 直接读取同一 SVG，避免界面和桌面图标来自不同设计。

验证：

- 本地离线生成 17 个桌面资源；PNG 尺寸检查通过。
- Windows ICO 六帧 16／24／32／48／64／256 px 完整，长度与目录偏移检查通过。
- 在深、浅背景查看 16／23／32／48／64 px；检查 512 px 原图及实际 23 px 标题栏。
- TypeScript node/web/agent、相关 ESLint、生产网页构建通过。
- 既有 1600 px 英文工作区浏览器场景通过，并捕获新标识的运行界面。
- 本次是视觉资产更新，未新增镜像实现的单元测试或重复运行物理渲染 parity。

[品牌与尺寸预览](screenshots/windows-studio-brand-preview-20261114.png) ·
[运行中的工作区](screenshots/windows-studio-brand-workspace-browser-20261114.png)

截图使用生成素材和 mock host。当前是本地代码及图标资源，尚未重新打包；
已发布或正在运行的旧程序不会由此被自动替换。
