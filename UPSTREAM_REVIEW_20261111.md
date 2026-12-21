# 四个上游仓库增量检查

检查日期：2026-11-11，北京时间。通过 GitHub 在线发布、标签、分支、提交与源码，
对照当前 Windows 工作目录（包括已有未提交修改）。本次仅新增检查记录，未修改应用、
引擎或材料数据，未合并、打包、提交或发布，也未运行对方软件做性能／画质横比。

## 本次固定基线

| 仓库 | 上次可核实基线 | 本次在线结果 | 判断 |
|---|---|---|---|
| JamesQiu2005/SpektraLab | 11-02 发布审查：1.3.5，`02d82b56cf65f0f8e802a708612edc4e9a4790af` | 最新正式版 2.3.2，11-10 19:50；main `1952c63537ec576d24422f1065b12495631346a5` | 有大量更新；最新包为 macOS |
| YZH2006517/Photo-All | 11-02 审查、11-03 采用记录：0.10.6，`276cc50e0a2128141fc9ea91654fd022a8654ac0` | 0.10.7 预发布；当前标签／main `bc65a4fc9deaa47b5ad64467b4ac8ece204b61e7`，代码最后更新 11-06 11:19 | 新增 4 个提交，74 个文件变化 |
| andreavolpato/spektrafilm | 10-30 审查及 11-09 CPU 对照：`3bb2c2d2801ff68b92019cf1dbcbb133d60832bc` | main 相同；最新发布仍为 v0.3.3 | 没有新增主分支提交／发布 |
| Donji-zzZ/spektralionkk | 11-08 审查、11-09 复查：`bbc71529bc3d2b060b413a955cd4f491561d1e6c` | main 相同；最新发布仍为 v1.4.0 | 没有新增代码、发布或发布附件 |

在线依据：[SpektraLab 2.3.2](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.3.2)、
[Photo-All 0.10.7](https://github.com/YZH2006517/Photo-All/releases/tag/v0.10.7)、
[spektrafilm v0.3.3](https://github.com/andreavolpato/spektrafilm/releases/tag/v0.3.3)、
[spektralionkk v1.4.0](https://github.com/Donji-zzZ/spektralionkk/releases/tag/v1.4.0)。

上次记录分别见 `UPSTREAM_RELEASE_REVIEW_20261102.md`、
`WINDOWS_SPEKTRAFILM_PIPELINE_AUDIT.md`、`WINDOWS_CPU_PIPELINE_20261109.md`、
`SPEKTRALIONKK_REVIEW_20261108.md` 和 `SPEKTRALIONKK_FOLLOWUP_20261109.md`。

## SpektraLab：发布之外也检查 Windows 分支

- 1.3.6／1.3.7 新增画布目标色域预览、修正末端色度压缩、剪贴板预设、
  Post-Dev 复制、无压缩 TIFF／体积预估、RAW 白平衡复用和界面宽度修复。
  [1.3.5 → 1.3.7 差异](https://github.com/JamesQiu2005/SpektraLab/compare/spektralab-v1.3.5...spektralab-v1.3.7)
- 2.x 是新的 Mac 应用结构：图库／显影／编辑一窗、通过独立 spklib 读取 Capture One
  图库、DI、目标色域校样、CLI／MCP、检查更新。2.3.0 增加 HDR、放大机控制、曲线后
  场景图和紧裁剪预览；2.3.1 修拖入；2.3.2 修 Intel Mac 数学启动检查。
  [2.2.0](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.2.0)、
  [2.3.0](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.3.0)
- **main 的 2.x 历史与旧 1.x 无共同祖先**，GitHub compare 返回 no common ancestor。
  因此分开检查旧版本差异、2.x 源码和发布说明，不把版本跨度解释为可直接合并的补丁。
  旧历史当前在 `main_v1`，头为 `ee8f20b93eb60dcf4d7fcd800a087c8094aff8b6`。
- **Windows_Linux 仍有更新**，最新为 `223205fddbbc01c583977497d9f27c79a49ca8d0`，
  11-10 08:47。相对 beta.2 标签共 42 个提交，其中有合并提交及早于上次审查的工作；
  这个数字不等于“11-02 之后新增 42 项功能”。最新 Windows 发布包仍是 beta.2。
  [Windows 分支差异](https://github.com/JamesQiu2005/SpektraLab/compare/spektralab-windows-v1.3.4-beta.2...223205fddbbc01c583977497d9f27c79a49ca8d0)
- Windows 新变化包括 R6 III／X-E5 校准、显示缓存目录选择、Vulkan device-lost 防护、
  DI／高光余量独立数值检查、MSVC CI、最近文件夹等。不能只看 Mac 最新发布而遗漏。

## 最值得采用或验证的部分

### P1：补齐 R6 III 专用校准，核验 X-E5 稳定解码路径

[PR #99](https://github.com/JamesQiu2005/SpektraLab/pull/99) 除 ColorData66 黑白电平外，
还补 R6 III 专用色彩矩阵和新版预设白平衡／WBCT 表布局。
本地 `engine/cmake/CanonColorData.cmake` 已修黑白电平，不能据此认定全部覆盖。
当前稳定与暂存 candidate 的 colordata 缺 R6 III 专项，可能被 R6 Mark II 前缀命中；
错误但能成功解码的矩阵不会触发“失败后再用 candidate”。
应核验专用矩阵、型号匹配边界和新版白平衡表，保留已有 As Shot 及高光电平修复。
专用矩阵为 `{8309,-1786,-1095; -4851,12736,2353; -956,1911,5534}`。
这是相机输入校准，不能通过改变胶片材料去补色。

[PR #98](https://github.com/JamesQiu2005/SpektraLab/pull/98) 为 X-E5 复用经过核对的 X-H2
校准。本地 `engine/src/io/raw_camera.hpp` 尚无这一稳定路径别名；暂存 candidate 已有
X-E5 条目，因此不能说完全不支持。优先验证稳定／自动／candidate 的实际选择、
机型专用校准与来源优先级，避免不同路径出现不一致。
两项仍需真实样片回归；本轮没有将源码判断当作样片验收。

### P1：GPU 重置后停止新工作，保留清理和明确诊断

[上游修复](https://github.com/JamesQiu2005/SpektraLab/commit/53299f734aa6aa7ee13f55c19b28494f1beb6dcb)
记录第一次 `VK_ERROR_DEVICE_LOST`，其后在分配／上传／读回／提交之前拒绝工作，
但允许释放资源。附测试通过注入状态验证，不故意触发真实 GPU 重置。

本地 `engine/src/gpu/vulkan_gpu.cpp` 尚无这一锁存机制，`flush` 仍直接成功。
这适合选择性适配到现有 Vulkan 后端；需要覆盖并发锁、缓冲池、宿主错误传播和会话
重建策略。它解决运行中 GPU 失效后的行为，不代表保证避免 TDR，也不等于现有启动
失败的 CPU 路由。适配应保留本地数学检查、低内存和 CPU FP64 路径。

### P1：新编辑主动取消旧全尺寸细化

Photo-All 新增“旧精算失效就停止”的调度。
[固定源码](https://github.com/YZH2006517/Photo-All/blob/bc65a4fc9deaa47b5ad64467b4ac8ece204b61e7/product/film_spectral.py)
和 [界面调度](https://github.com/YZH2006517/Photo-All/blob/bc65a4fc9deaa47b5ad64467b4ac8ece204b61e7/product/ui/Preview.tsx)。

本地 `desktop/src/state/session.ts` 的 `beginParameterInteraction` 主要清理定时器；
`renderFull` 占用 `inFlight` 时，新请求等待它结束。generation 能防旧结果覆盖新图，
但不自动省掉旧计算。`renderForView`／`HostClient.renderView` 尚未传独立取消 ID。
可复用现有 `HostClient.cancel` 和原生节点间取消机制，给细化任务独立 ID，
新手势／切图／裁剪状态变化时取消，保持单任务和会话／负片缓存有效。
对方 Python worker 的终止方法不直接移植。此处是源码确认的调度缺口，尚无本机等待
时长或提速倍数测量。

### P1 评估：改善末端色域映射的饱和度保持

[SpektraLab 1.3.6 修复](https://github.com/JamesQiu2005/SpektraLab/commit/d661b3b957adfd0fa90259d7c3b67cfe0d996165)
把输出 chroma knee 从 `[0,1,6]` 调整到 `[0.7,0.995,6]`，减轻目标色域本可容纳的
颜色仍被过度压缩的问题。

本地 `engine/host/output.cpp` 与 `engine/src/pipeline/engine.cpp` 只明确关闭二次亮度
压缩，尚未覆盖 knee；默认仍是 `[0,1,6]`。值得在目标输出边界比较新策略，统一原图、
胶片画布、软打样与文件，测试肤色、极饱和渐变、中性轴及 sRGB／P3。
不能直接改全局材料／物理参照默认值，也不能把上游的饱和度数字算成本机改善。
当前 CAM16 转换仍执行；只改 knee 不足以宣称显著提速。

### P2：紧裁剪预览、阶段图表与校样体验

2.3.0 按裁剪后实际显示尺寸选择较大的解码源，并将倍数量化为 1／2／4，避免细微裁剪
反复重开解码。
[固定 Geometry 源码](https://github.com/JamesQiu2005/SpektraLab/blob/1952c63537ec576d24422f1065b12495631346a5/app/SpektraLab/Sources/Model/Geometry.swift)
提供设计参考。咱们已有按画布／缩放选择读回尺寸和原生全尺寸细化；应先验证紧裁剪、
交互低清源和暂停细化的清晰度，不能把两边架构当成同一缺陷。

上游还在 Decode 曲线后显示场景图，并提供独立的目标色域校样选择。本地 RAW 曲线
`CurveEditor.tsx` 当前没有阶段直方图背景，窗口预览选择只有 sRGB／P3／自动，导出
已有自己的目标色域校样。可扩展曲线后阶段图和 Adobe RGB 校样，但不可将成片直方图
冒充传感器 RAW 数据，也不必重做现有导出 proof。

### 可选：胶卷归档和工程验证

Photo-All 的三维收藏室是本轮新交互，可先借鉴按卷分组、卷封面／命名、归档和快速
进入观片；三维展架与持续动画属于产品选择。
其新增光谱运行时不构成本地引入 Python 的理由。

SpektraLab Windows 的 DI／headroom 数值测试和原生 MSVC CI 值得适配到本地已有
回归体系；需要区分有真实 GPU、软件 Vulkan、无 Vulkan loader 的检查，避免跳过被
计为通过。[DI／headroom 检查](https://github.com/JamesQiu2005/SpektraLab/commit/0cc25987f2da8b9516229b3dfeba32a73f385b6d)

## 不重复借鉴、不能直接照搬的部分

- 本地已有风格库、外部预设子集、历史快照、直方图拖动、P/X/U、自检、只读后台浏览。
  11-09 旧建议中的黑白纸级、新照片默认风格、拍摄信息、独立光学柔光也已实现；以
  `WINDOWS_UNIFIED_RENDERING_20261110.md` 及当前源码为准。
- 缓存目录选择早已在本地 SettingsPages／frame_cache 中实现，无须再搬 PR #100。
  无压缩 TIFF、Post-Dev 复制、CLI／MCP、检查更新同样已有对应能力。
- Photo-All 的按 viewport 绘制、有限共享浏览缓存及低清交互，本地已有相应机制。
  对方装饰片边可从调色缓存分离，不能因此删除本地物理片边／fog／日期的缓存依赖。
- SpektraLab 2.3.0 的放大机修复针对新增 minilab LUT 路径；本地没有该路径，不能据此
  判定现有物理放大机失效。预曝光新范围是产品取舍，需校验旧配方迁移。
- 2.3.2 的 Intel Mac 数学探针属 Metal 修复；本地 Vulkan 探针已有设备差异处理，
  不能直接复制。HDR 目前只导出 Apple gain-map，发布说明明确 Lightroom／Camera Raw
  不能读取其 gain map；Windows HDR 需要独立显示／编码契约。
- spektrafilm 公开 dev／experimental／couplers 分支也检查了，最新分别在 6 月、
  7 月、5 月，早于上次检查。single LUT 是旧实验参考，不算新模型更新。
- spektralionkk 发布附件最后更新仍在 11-06，早于上次检查。大图全链路流式化、
  导出／编辑会话隔离仍是旧研究方向，其 65³ 印相近似不能替代默认精确管线。

## 同版本附件变化与验证边界

Photo-All 0.10.7 首次发布于 11-05 11:21，但 11-06 重设标签并更新同名资源。
当前 annotated tag `e4affb58cc3fd406f4ee5b024dcefe3e6595adb8` 指向 `bc65a4fc…`。
本次 API 中安装器／便携包／源码附件更新时间已到 **11-11 10:46–10:48**；
这不能推定当天又有新代码。未来复查同时记录标签提交与附件摘要，不只记版本号。
其发布说明明确最终重打包未追加测试，不能将较早测试视为当前附件的完整验收。

本轮结论来自在线信息与当前源码，不包含对方程序运行、本地新功能实现、真实相机
样片回归或双方性能实测。实施时按改动范围运行 Windows 原生和实际窗口验证。
