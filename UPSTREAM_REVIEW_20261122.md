# 四个参考仓库近期更新与功能缺口 · 2026-11-22

北京时间。对照 11-11、11-14 的审查记录及当前工作目录，包括已有未提交源码。
检查公开发布、分支头、提交、固定源码与本地接线。本轮只新增审查记录，未改应用、
引擎或材料，未合并、打包、提交、推送；未运行对方软件或声称完成画质／性能对比。

## 1. 本轮固定状态

| 仓库／分支 | 本轮固定头 | 相比上次 |
|---|---|---|
| JamesQiu2005/SpektraLab `main` | `360db89347852d8db9feca62cd8206978b24b995`，11-20 | 2.4.0 后发布 2.4.1、2.4.2；随后合入新材料和 Linux/Vulkan 实现，后两项尚未进入最新正式标签 |
| 同仓库 `Windows_Linux` | `1aa6f4d8a8b01fc7e1347234d5ca7649bd944e94`，11-16 | 上次 `268af5f0` 后只改空画布导入 E2E 的确认步骤；最新 Windows 发布仍为 beta.3 |
| 同仓库 `Windows_Linux_v2` | `f87c5212773c7a3b899bde26b3c56cf83b2dcc91`，11-18 | 新的 v2 窗口、Rust 调度器和图库 helper；公开清单注明仅在 Mac 检查，Windows 安装器尚未实际运行 |
| YZH2006517/Photo-All `main` | `d3972c6398f67f960b00e71a15c430dd99effaf0`，11-12 | 仍为 0.10.8 预发布，与 11-14 审查一致 |
| andreavolpato/spektrafilm `main` | `3bb2c2d2801ff68b92019cf1dbcbb133d60832bc` | 与前次相同，最新发布仍为 v0.3.3；dev／experimental／couplers 分支最后提交分别在 6／7／5 月 |
| Donji-zzZ/spektralionkk `main` | `bc3e883cc2132e87dcf51842a8c60bd82f755b1d`，11-11 | 相对前次 `bbc71529` 仅增加 Android 下载说明和图标，共 4 个文档／图片；最新发布仍为 1.4.0 |

通过 GitHub API 保存发布与提交记录；SpektraLab 三条分支另用 `git ls-remote` 与固定 Git
引用交叉核对。原始记录、选读源码和清单放在忽略的 `build/upstream-20261122/`。
现有参考副本仅新增 `refs/review20261122/*`，未切换其工作目录或合并到本项目。

来源：[2.4.1](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.4.1)、
[2.4.2](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.4.2)、
[新材料提交](https://github.com/JamesQiu2005/SpektraLab/commit/5e31e3c820285a4d226598685ef70318756b4323)、
[Vulkan 提交](https://github.com/JamesQiu2005/SpektraLab/commit/819d6a51eff0cb1da06dd5c8e3accfde13386fea)、
[Photo-All 0.10.8](https://github.com/YZH2006517/Photo-All/releases/tag/v0.10.8)、
[spektrafilm v0.3.3](https://github.com/andreavolpato/spektrafilm/releases/tag/v0.3.3)、
[spektralionkk 文档提交](https://github.com/Donji-zzZ/spektralionkk/commit/bc3e883cc2132e87dcf51842a8c60bd82f755b1d)。

## 2. 建议优先加入的功能

以下优先级是根据本地实现和用户价值作出的判断，工量为相对估计，尚未实施。

| 优先级 | 功能 | 本地核实结果 | 迁移建议／工量 |
|---|---|---|---|
| 第一批 | 新胶片档案 | 缺 Portra 160NC／160VC／400NC／400VC、Pro 160S／160C／800Z、Superia Reala、Astia 100F、Eterna 等 | 先选少量差异明显的材料，完成默认印相配对、扫描、灰轴／肤色／高饱和及曝光序列检查；中等 |
| 第一批 | 成片水印 | 现有日期背印和即影即有手写不能代替任意透明 PNG 标志；无 watermark 配方或输出路径 | 先做成片层的签名／Logo、位置、缩放、旋转、颜色／透明度、保存和批量导出；中等。负片水印后续接场景层 |
| 第一批 | 材料收藏 | `StockList.tsx` 已有搜索／分组，未实现单独收藏胶片／相纸 | 加收藏置顶与最近使用；沿用当前资源栏，不必替换整个工作区；较小 |
| 第一批 | 细分设置复制 | `clipboard.ts` 的 whiteBalance 组同时包含 RAW 白平衡、色温、色调、整套 rawTone 和放大机滤色 | 将 RAW 曝光、色温、色调、曲线独立勾选；保留旧分组兼容及 As Shot 意图；较小至中等 |
| 第二批 | 完整电影片框 | 已有 Super 8／16mm 等物理格式尺寸，但 `EDGE_FORMATS` 只有 135／120／全景片框 | 加电影片孔、帧线、相邻帧和 70mm 15-perf；区别“颗粒按格式缩放”和“真实对应片框”；中等至较大 |
| 第二批 | 更完整漏光 | 已有片边 `overscan_leaks` 强度，缺新 leak kind、Shuffle 种子及独立 Edge Burn | 补 spot／band／wash、重抽与可复现种子、独立边缘漏光；作为显影前曝光，共用预览／导出；中等至较大 |
| 第二批 | 负片色相重建、命名柔光与镜头像差 | 当前无 `negative_hue`；只有自有通用中性柔光；命名 diffusion 仍明确不支持 | 上游现在有 Vulkan 参考，可降低重写成本。分别迁移，保留默认恒等与旧配方语义；较大 |
| 后续工作流 | 显影前局部调整和图层组合 | 本地蒙版为显影后的画笔／线性／径向；无胶片前 scene_layers 或加减交组合 | 新 Vulkan scene_layers 可参考，需同步 CPU FP64、协议、缓存、撤销、持久化和文件输出；较大 |
| 后续工作流 | 多重曝光、独立变体 | 已有半格并排及命名快照，尚无双源线性叠曝，也没有一张原片的多个独立图库身份 | 分别设计双源处理与变体身份；不能仅以新按钮接到半格或快照；较大 |

上游水印、电影片框、Portra NC/VC、漏光和细分复制见 2.4.1 发布记录。
收藏／最近使用中的“最近使用”是本轮产品建议，未将它表述为上游新增能力。
水印在上游有 Finished／Negative 两种阶段；这里建议先落地 Finished，范围更集中。

### 材料应怎样取用

- 2.4.1 增加 4 个旧版 Portra。随后 11-19 提交标题称“93 new film profiles”，但固定树
  比较 `b51e6723..5e31e3c8` 实际新增 **92 个 profile JSON**；相比 2.4.0 共新增 **96 个**。
  当前上游目录为 130 个目录项，其中 121 个 filming、9 个 printing。数量按文件／目录
  核对，不把提交标题直接当作新增实数。
- 新档案有厂商资料出处、数字化和拟合过程，优先于只有名称的风格预设。示例：Portra
  NC/VC 来自 Kodak E-190，Pro 160S／Astia 等来自 Fujifilm AF3-207U。
- 仍含明确的模型假设：Pro 160S 的富士第四感色层未建模；部分电影负片的 D-min／中灰
  染料来自推导；部分黑白曝光轴按额定速度锚定，曲线只对应特定显影条件。资料拟合
  残差和上游色卡结果不能直接证明本地完整观感或颗粒已准确。
- Double-X 5222、Velvia 50、Ortho Plus 80、Delta 3200 已有本地 research 版本。
  新档案应按数据、显影条件和模型逐一比较，保留原 ID 与旧配方；例如上游 Delta 3200
  元数据采用 DD-X 9.5 分钟插值，本地命名为 DD-X 9 min，不能仅因片名相同就覆盖。
- 建议首批评估 Portra NC/VC 四款、Pro 160S／800Z、Superia Reala、Astia 100F／
  Velvia 100F、Eterna 250D／500；黑白再补 FP4 Plus、Pan F Plus、Delta 100／400。
  这是评估顺序，没有据此宣称其画质已通过本地验证。
- 新增材料须同步 catalogue、资源分发、中性印相滤色、支持的片框及出处；不覆盖
  `engine/resources/` 的上游实测数组，也不改现有材料来补偿显示问题。

固定资料：[NOTICE](https://github.com/JamesQiu2005/SpektraLab/blob/360db89347852d8db9feca62cd8206978b24b995/engine/resources_product/NOTICE.md)、
[Pro 160S](https://github.com/JamesQiu2005/SpektraLab/blob/360db89347852d8db9feca62cd8206978b24b995/engine/resources_product/profiles/fujifilm_pro_160s.json)、
[Delta 3200](https://github.com/JamesQiu2005/SpektraLab/blob/360db89347852d8db9feca62cd8206978b24b995/engine/resources_product/profiles/ilford_delta_3200.json)。

## 3. 新 Vulkan 代码的价值与边界

11-19 的提交增加负片色相、minilab、场景曲线／纬度、反差蒙版、高光余量、镜头像差、
柔光／glow、漏光、片边／日期、场景图层和反转片 HDR 扫描等 Vulkan 参考实现。
其中 DI、纬度、片边／日期、高光等本地已实现，适合对照差异；本地仍明确拒绝
`contrast_mask`，可把它作为新的独立候选。反转片 HDR 扫描也需要完整输出合同。

上游说明这些改动在 Ubuntu／Intel UHD 620 上检查，未在 Windows 或 macOS 构建。
其 Windows 片边／日期仍因缺字体而拒绝；本地已有字体栅格化及资源路径，移植时
要保留当前可用能力。上游测试结果不计为本地验证。

### 上游偏红修复是否适用于本地

上游 2.4.0 的 `Blur::mixture` 引入累加模式 2，表示首项 `weight × blur`，不读取累加器。
旧 Vulkan 内核把任何非零模式都当模式 1，额外加入原输入，影响 DIR 耦合而偏红。
新提交分别修复 FIR／IIR 并增加模式 2 检查。

本地内核同样只区分 0／非零，但当前 `blur.cpp` 的首项显式分配清零平面，后续
dispatch 只发 0／1；不会发送该新模式。静态接线核对没有找到同一触发条件。
因此不把上游偏红描述为本地已复现问题，也不据此改颜色。将来迁移上游新版模糊
内存优化时，应将 C++ 调用方、FIR／IIR、CPU FP64 分支及模式 2 检查一起迁移。
本轮未做新的像素实测。

## 4. 另外三个仓库仍有的差异

### Photo-All

主分支没有新于上次审查的更新。0.10.8 的原生 Vulkan、结果复用、取消保留进程、
高位深输出等本地已有对应能力；Python 共享内存和 JIT 缓存针对另一种运行结构。
未发布的 `codex/signpath-build` 相对共同祖先增加 3 个提交，主题为签名构建、固定
解码器下载 MSYS2 源码和补 Tcl 所需 zlib；它与 main 分叉，不能把整个 compare 文件表
当成新调图功能。

既有功能差异仍有价值：**多层 LUT**（对方最多 16 层，可排序、开关和独立强度）、
内置 126 款开放 LUT 和更丰富的展示场景。本地 `adjustments.creativeLut` 为单个可导入
表，已有风格库与观片台。多层 LUT 属于可考虑的后续增强；内置 LUT 要保留输入色域
合同及来源材料。亚克力展廊优先级低于编辑和导出功能。

### spektrafilm

没有近期新提交／发布可同步。仍可参考多格式 LUT 工具（.cube／.3dl／HaldCLUT）和
已有实验分支，但这不是本轮新增。当前本地已有 print LUT／DI 及 .cube 创意 LUT，
多格式导出仅在需要对接其他软件时值得扩展。

### spektralionkk

新增提交仅为 Android 下载说明，应用源码不变。上一轮剩余缺口仍包括独立颗粒粒径、
更大预闪范围和色区平衡／混合。粒径必须验证强度、偏度、子层与尺寸统计；预闪要
统一单图和半格上限；色区平衡／混合需要新算法。相纸反差、显影耗竭、暗角范围和
平均／中位数测光已经在本地 1.1.1 集成，不重复列为缺口。Fotu 仍按用户先前意见不加入。

## 5. Windows v2 分支如何借鉴

值得选读的是图库 helper／Capture One 只读接入、优先级调度、内存预算，以及在同一
编辑会话上取得全尺寸画面。本地已有持续会话、过期细化取消和显示缓存，先比较具体
缺口，不整体替换现有工作区。其内存 RFC 自述为设计参考，RAM／VRAM 常数未经 Windows
测量；压力信号和缓存回收部分仍有未接线事项，不拿这些常数作为本地提速结论。

固定来源：[Windows 验证清单](https://github.com/JamesQiu2005/SpektraLab/blob/f87c5212773c7a3b899bde26b3c56cf83b2dcc91/desktop/docs/WINDOWS-V2-CHECKLIST.md)、
[内存与传输 RFC](https://github.com/JamesQiu2005/SpektraLab/blob/f87c5212773c7a3b899bde26b3c56cf83b2dcc91/desktop/docs/RFC-W01-memory-caches-and-vram-transfer-2026-11-17.md)。

## 6. 下一轮建议范围

先做材料收藏与细分复制设置，再选少量新胶片做独立材料验证，同时规划成片水印。
第二批迁移电影片框和漏光；负片色相／柔光／反差蒙版各自独立验证。
显影前图层、多重曝光、独立变体和 LUT 堆栈需要完整工作流设计，放在后续。

本轮验证为远端版本、固定 diff、材料元数据与本地实现的静态交叉核对。
只有文档改动，未运行应用测试或引擎 parity，未声称任何新功能已落地。
