# 上游增量与界面更新 · 2026-11-14

按北京时间记录。先完成显影前曝光回归修复，再检查用户指定的两个 Releases。
与 11-11 的审查及当前工作目录比较；现有未提交工作均保留。

## 固定来源

| 来源 | 本轮核实版本 | 源码基线 |
|---|---|---|
| [SpektraLab Mac](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.4.0) | 2.4.0，11-14 正式发布 | `1952c635` → `87de3b6c837f9e21ad67924c50b169b3bacbfc5e` |
| [SpektraLab Windows](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-windows-v1.3.4-beta.3) | beta.3，11-13 预发布 | 发布固定 `9ceca338bac8aa0bcd8f17aeeb324df9174bb15c` |
| [Photo-All](https://github.com/YZH2006517/Photo-All/releases/tag/v0.10.8) | 0.10.8，11-12 预发布 | `bc65a4fc` → `d3972c6398f67f960b00e71a15c430dd99effaf0` |

发布 API 的原始记录与比较结果保存在 `build/upstream-20261114/`，不进入发行资源。
SpektraLab 的 API compare 只返回前 300 个文件，随后用固定标签的只读 Git 引用核实完整
变更清单（522 个文件，其中引擎 51 个）。本轮重点检查界面布局、场景图层、负片色相、
RAW、Windows 能力拒绝和 Photo-All 缓存／计算改动，并非对 522 个文件逐行审计。
Windows 新版按发布记录和 11-11 已落地清单核对，没有声称完成其整条分支的新一轮审计。

## 已补入当前代码

1. **胶片曝光接线修复**：滑块编辑胶片补偿；测光基准保持独立。原因、像素测量和旧配方
   行为见 `WINDOWS_FILM_EXPOSURE_FIX_20261114.md`。
2. **参数面板排序**：拖动标题调整顺序；标题菜单也有上移／下移，支持键盘菜单操作。
   RAW、显影前、显影后各记住自己的顺序，重启保留。未知、重复或旧版面板编号被过滤，
   新面板自动补入，避免升级后工具消失。
3. **单面板展开**：布局菜单提供“仅展开一个面板”、展开全部、折叠全部和恢复默认顺序。
   切换处理页后仍保持单面板行为；恢复顺序不重置照片。

界面布局只写应用偏好，不写照片配方或历史，也不重排引擎节点。
实现采用本项目的 React／Zustand 控件；没有直接复制 SwiftUI 工作区。
新增 `screenshots/windows-panel-layout-browser-20261114.png`：运行中的浏览器前端、生成素材、
mock host，供布局对照；它不证明原生画布渲染。原有截图和用户主截图均保留。

## 上游更新如何取舍

### SpektraLab 2.4.0

本轮采用其可折叠工具列表、顺序持久化这一交互方向。导出命名 token、质量滑块、
预览尺寸档位、中性灰取样及照片历史，本地已有对应实现，不重复增加另一套入口。
既有单张曝光的本轮修复也不需要更换胶片模型。

以下是仍有价值的差异，尚未宣称完成：

| 候选 | 本地现状与迁移边界 |
|---|---|
| 显影前场景蒙版 | 本地已有显影后画笔／线性／径向蒙版。上游新增作用在胶片前的节点；需要新增持久化、缓存、CPU／Vulkan、输出一致性检查。 |
| 蒙版组合、主体／人物选择 | 本地尚无 Add／Subtract／Intersect 组合与自动主体模型。上游自动选择依赖 macOS；Windows 需要独立模型及运行时方案。 |
| 多重曝光 | 需在线性场景光合成两源再显影，涵盖两源白平衡、曝光、变换、缓存和导出；现有半格并排不能直接充当它。 |
| 独立变体 | 本地已有命名快照；独立缩略格、评级、历史与文件命名仍需图库身份／旁车设计。 |
| 负片色相重建 | 上游 `negative_hue` 在印相阶段取回负片色相；本地尚无这条新路径。需先做高饱和色卡、灰轴、肤色、不同材料及 CPU／GPU 比较，再决定默认行为。 |
| 命名柔光镜、漏光、新片边／孔间数据 | 本地已有独立光学柔光、物理片边及日期。上游新 PSF、漏光与片边样式需要对应内核和输出检查。 |
| 厂商颗粒标定 | 上游新增按厂商粒度或片速缩放。需核对测量口径、胶片格式与当前颗粒策略，不能用不同单位的数字直接替换模型。 |

这些不是简单加一个可点选的控件。固定源码
[scene_layers.cpp](https://github.com/JamesQiu2005/SpektraLab/blob/87de3b6c837f9e21ad67924c50b169b3bacbfc5e/engine/src/pipeline/scene_layers.cpp)
与 [Windows 边界](https://github.com/JamesQiu2005/SpektraLab/blob/87de3b6c837f9e21ad67924c50b169b3bacbfc5e/engine/src/pipeline/windows_unported.cpp)
明确：场景图层、镜头新 pass 和漏光仍有 Metal 专用路径／Windows 拒绝分支。
[负片色相源码](https://github.com/JamesQiu2005/SpektraLab/blob/87de3b6c837f9e21ad67924c50b169b3bacbfc5e/engine/src/core/negative_hue.hpp)
说明其作用阶段；其中的测量是上游结果，不作为本地画质结论。

2.4.0 的深阴影修复针对 Core Image 的负值解码基座；本地是 LibRaw／自有解码链，
不能通过照搬其黑位修复假定所有相机获益。退出静态对象生命周期修复也需按本地宿主
线程退出顺序核验，不把 Mac 渲染线程的退出问题直接当成 Windows 已复现缺陷。

### Windows beta.3

X-E5、R6 III 校准、缓存目录、默认材料、移除照片、进度及 device-lost 防护已在
11-11 的本地集成中有对应实现。本地更新检查面向自己的 Spektra Studio Releases，
需要保持自己的版本／标签政策。beta.3 说明对相机样本和硬件的限制，不据此扩张本地
“所有 RAW 已验证”的范围。此次没有替换本地解码库或二进制包。

### Photo-All 0.10.8

核对其 [固定比较](https://github.com/YZH2006517/Photo-All/compare/bc65a4fc9deaa47b5ad64467b4ac8ece204b61e7...d3972c6398f67f960b00e71a15c430dd99effaf0)
及 `docs/spectral-followup-2026-11-12.md`：主要新增原生 Vulkan、空间滤波、已显影底片／
完整结果复用、取消时保留进程、共享内存和原生 PNG16。

本地已经是原生宿主、复用会话／负片／输出、取消过期细化并保留宿主，且已有原生高位深
编码。其两个 Python 进程间共享内存、减少 JIT 和精简 Python 发行包解决的是另一种架构的
成本，本轮不引入其运行时或默认 LUT 近似。持续优化方向是核对后续编辑的缓存失效范围，
但需要本机测量才能宣称性能改善。
亚克力展廊与灯光动画属于观片产品方向，本地已有独立观片台；本轮未增加持续三维场景。

## LR、Photoshop、Capture One 界面参考

| 官方参考 | 本轮取用／判断 |
|---|---|
| [Lightroom Classic 快捷键与 Solo](https://helpx.adobe.com/lightroom-classic/desktop/introduction-to-lightroom-classic/keyboard-shortcuts.html) | 取单面板展开，减少滚动。显式菜单让该行为容易发现；没有强改用户现有折叠偏好。 |
| [Lightroom 工作区](https://helpx.adobe.com/lightroom/desktop/introduction/customize-lightroom-workspace.html) | 按工作页保存布局，保持当前 RAW／胶片／成片处理阶段清楚可见。 |
| [Capture One 自定义界面](https://support.captureone.com/hc/en-us/articles/360002491618-Customizing-user-interface) | 取面板顺序持久化和常用工具靠前；没有增加第二套调色参数。自定义收藏工具页可作为后续增强。 |
| [Photoshop 工作区与上下文工具](https://helpx.adobe.com/photoshop/desktop/get-started/learn-the-basics/workspace-overview.html) | 现有蒙版区已经跟随选中蒙版显示操作。后续可改善画布边的上下文操作，但不把所有参数挤到照片上。 |

## 本轮验证与交付状态

- 曝光 UI 的两个回归先红后绿。
- `npm run check`：TypeScript（node/web/agent）、ESLint 通过；前端 826 项通过，1 项既有
  可选 realhost 夹具跳过；两个打包脚本检查通过。
- 浏览器 9 项通过：曝光、布局拖动／菜单／重载／损坏偏好、手势连续预览、RAW 松手处理、
  RAW 页面／中文紧凑布局。使用已安装 Edge，不下载浏览器。
- `npm run build:web` 通过；现有动态／静态导入共存提示不影响构建。
- CPU FP64 与 GPU 的原生曝光检查、四种测光切换一致性检查均通过。素材自行生成。
- 本轮没有修改物理内核、材料或原生 ABI，未重新跑上游 Python parity、macOS Xcode，
  未把浏览器 mock 帧作为真实相机或完整发行包的验收。

当前是本地源码和网页构建产物；版本保持 1.1.1，未提交、打包或发布。
