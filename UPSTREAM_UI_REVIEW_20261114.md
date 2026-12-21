# 整体工作区改版与上游复核 · 2026-11-14

本记录补充 `UPSTREAM_REVIEW_20261114.md`，只列新确认的增量和整体工作区设计依据。
它不把原生引擎迁移、浏览器布局检查和真实相机验收混成同一项完成状态。

## 新核实的远端状态

GitHub API 本轮限流；网页检索的 Photo-All 发布页仍缓存 0.10.7，不能据此推断最新版本。
改用只读 `git ls-remote --heads --tags` 核对公开分支及完整标签清单：

| 仓库／分支 | 本轮远端头 | 相比前一轮 |
|---|---|---|
| SpektraLab `main` | `87de3b6c837f9e21ad67924c50b169b3bacbfc5e` | 仍是 [2.4.0](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.4.0)，未发现更高版本标签 |
| SpektraLab `Windows_Linux` | `268af5f0ac790ec1cfc3e680f8935413b8f08617` | 比 [beta.3](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-windows-v1.3.4-beta.3) 的 `9ceca338` 更新，发布标签仍为 beta.3 |
| Photo-All `main` | `d3972c6398f67f960b00e71a15c430dd99effaf0` | 与 [0.10.8](https://github.com/YZH2006517/Photo-All/releases/tag/v0.10.8) 标签一致，未发现更高版本标签 |

SpektraLab Windows 的独立参考副本位于
`build/upstream-ui-review-20261114/windows-reference`。比较 `9ceca338..268af5f` 确认以下新增代码；
不把未发布分支变化称作 beta.3 附件已更新。

## Windows 分支的新变化

### 相机曝光预设及仅 RAW 目录导入

[提交 61a2215](https://github.com/JamesQiu2005/SpektraLab/commit/61a2215)，经
[#122](https://github.com/JamesQiu2005/SpektraLab/pull/122) 合入。

曝光部分新增相机预览亮度参考：比较嵌入 JPEG 与解码结果的 sRGB 亮度分位数，估计一个
标量 EV，拒绝裁切、比例或有效样本不可靠的参考，随后写入 `exposure_baseline_ev`。
另外区分相机预览匹配、线性零基准和自定义预设，并保存参考及解码身份，防止晚到测量落到新照片。

这与本地已修复的“胶片曝光滑块应写 `exposure_compensation_ev`”是两件事。
不能直接合并后又把胶片补偿换成亮度增益。相机 JPEG 带有不可逆的曲线和色彩处理，
上游也只估计总体亮度，不声称恢复其色彩风格。若迁移，应保留线性零基准，另设明确命名的可选
“匹配相机预览亮度”，覆盖保存／撤销、切图竞态、解码变化、无嵌入预览和文件输出一致性。

目录部分让用户选择全部照片或仅 RAW，并记住选择。本地 `openFolder` 当前收集完整目录，
`openPaths` 展开明确给出的目录；已有 `DropImportDialog` 具备搜索、逐项勾选、目录浏览和
确认后再导入的流程，尚无仅 RAW 过滤。

**适合这轮采用的方向**：复用现有导入选择器，补“全部／仅 RAW”的明确筛选，不新建第二套
导入对话框；先列文件名，确认后再读取缩略图／解码。目录筛选与显式选择文件要分开，
用户明确点选的 JPEG 不能被之前保存的 RAW 目录偏好悄悄丢弃。

### PNG XMP 拍摄信息

[#101](https://github.com/JamesQiu2005/SpektraLab/pull/101) 已合入固定头
[`268af5f`](https://github.com/JamesQiu2005/SpektraLab/commit/268af5f0ac790ec1cfc3e680f8935413b8f08617)。
其 `image_io.cpp` 识别 PNG 的 Adobe XMP `iTXt` 标记，再用 Windows Property Store 补全
缺失的拍摄时间、快门、光圈、ISO、焦距、曝光程序与补偿；已有 eXIf 值保持优先。

本地 PNG 路径读取 ICC／eXIf，没有这条 XMP 补缺路径，因此确有功能缺口。
迁移会涉及 `ole32`／`propsys` 链接、COM 生命周期、Shell 处理器可用性和 UTC／本地时间处理，
需要包含 XMP-only、eXIf 与 XMP 冲突、无元数据、Unicode 路径的原生输入检查。
本次仅审查，没有修改引擎或声称已修复 PNG 信息读取。

## 整体 UI 的问题与改版方向

当前混乱来自多个层级并列：导航、工具、处理阶段、辅助说明都在争同一个屏幕层级。
左轨同时堆放导航图、材料、风格、历史、构图和剪贴板；右轨直方图及说明占去大量高度；
顶部又重复放置风格、合成、处理、原图、色域和缩放入口。只增加排序菜单不足以解决这种结构。

以下是依据官方资料和本地结构作出的设计判断，不是声称三款软件采用同一布局：

| 参考 | 取用的交互原则 | 本地落点 |
|---|---|---|
| [Lightroom Classic 工作区](https://helpx.adobe.com/lightroom-classic/desktop/workspace/workspace-basics.html) | 稳定的画布／胶片条位置，按任务组织面板，可收起辅助内容 | 顶部切工作区；左轨按材料、风格、历史分页，构图保留在材料页；底部保留当前胶片条。 |
| [Capture One 工具页](https://support.captureone.com/hc/en-us/articles/360002480678-Tool-Tabs-overview) | 相关工具归同页，常用监视区与滚动参数区分开 | 右侧保留紧凑直方图，RAW／显影前／显影后的阶段固定，主要参数先出现，低频项折叠。 |
| [Photoshop 工作区](https://helpx.adobe.com/photoshop/desktop/get-started/learn-the-basics/workspace-overview.html) | 应用导航、当前工具选项和文档窗口分层；上下文只呈现相关操作 | 画布工具栏优先选择／裁剪／比较／缩放；预设、合成及说明移到明确任务入口，避免占满画布上沿。 |

界面基调采用中性深灰、细分隔线和少量选中强调色。卡片边框、圆角、间距和字号要统一；
通过层级和位置区分功能，避免每一组控件都变成同等重量的大卡片。

## 不重复增加与仍有价值的后续

- Photo-All 的原生计算、底片／成片复用、取消过期计算及高位深编码，本地已有对应能力；
  其 Python 共享内存和 JIT 冷启动方案不对应本地原生宿主的成本。当前主分支未再新增代码。
- SpektraLab 的分层蒙版、独立变体、多重曝光、负片色相和厂商颗粒仍值得评估，迁移边界见前一轮记录。
  它们应进入明确的图层／变体工作流，不宜继续塞入现有主参数长列表。
- 当前 As Shot 操作是关闭测光并清除两项曝光；UI 说明应明确其线性零基准含义，
  不应表述为必然恢复相机 JPEG 的亮度。
- 整体改版应检查 1600×960 和较小窗口、中文和英文、折叠／展开、键盘操作、保存布局后的重启。
  控件搬位不能改变照片配方、撤销、RAW 手势提交和批量导出的门禁；预览仍取现有输出源。

本文件保留初次只读审查与设计依据；界面与 RAW 导入见 `WINDOWS_STUDIO_WORKSPACE_20261114.md`。
用户追加要求后，相机亮度参考与 PNG XMP 也已落地，最终行为、拒绝边界和构建检查见
`WINDOWS_CAMERA_XMP_UX_20261114.md`。
