# SpektraLab Windows 上游审查与小米 DNG 白平衡修复 · 2026-12-20

以 [11 月 22 日审查](UPSTREAM_REVIEW_20261122.md) 固定的六个提交为起点，按北京时间核对到 12 月 20 日。判断本地是否已有功能时，包含工作区里尚未提交的代码，并参考[同日移植记录](WINDOWS_UPSTREAM_PARITY_20261122.md)和[显存与内存方案](WINDOWS_MEMORY_LAYOUT_20261122.md)。

**结论**　小米 DNG 白平衡已在本地修复并通过回归测试。打包前建议优先保护编辑记录、统一配方读写上限，再修正可选迷你冲印的深阴影反转。未合并上游分支、替换 LibRaw、改动材料、打包、提交或推送。

**后续进展**　本文第三节记录了审查时的待办。当天已实现的五项改进及回归结果见 [Windows 升级记录](WINDOWS_UPGRADE_20261220.md)。

## 1. 哪些参考库有变化

| 仓库及分支 | 上次 | 当前固定提交或对比 | 新增提交 | 发布状态 |
|---|---|---|---:|---|
| JamesQiu2005/SpektraLab `main` | 360db893 | [8c8a8802](https://github.com/JamesQiu2005/SpektraLab/compare/360db89347852d8db9feca62cd8206978b24b995...8c8a8802ad4a09e55e679a3f1262ceec449f8ba2) | 9 | macOS 2.4.3，12 月 10 日发布 |
| 同仓 `Windows_Linux_v2` | f87c5212 | [1546f5fb](https://github.com/JamesQiu2005/SpektraLab/compare/f87c5212773c7a3b899bde26b3c56cf83b2dcc91...1546f5fb982694cbd10a246c31a91173bdfdef17) | 27 | Windows v2 最新预发布为 alpha.3，后续修复已进分支 |
| 同仓 `Windows_Linux` | 1aa6f4d8 | [1aa6f4d8](https://github.com/JamesQiu2005/SpektraLab/commit/1aa6f4d8a8b01fc7e1347234d5ca7649bd944e94) | 0 | 旧线 beta.3 |
| YZH2006517/Photo-All `main` | d3972c63 | [d3972c63](https://github.com/YZH2006517/Photo-All/commit/d3972c6398f67f960b00e71a15c430dd99effaf0) | 0 | 0.10.8 预发布 |
| andreavolpato/spektrafilm `main` | 3bb2c2d2 | [3bb2c2d2](https://github.com/andreavolpato/spektrafilm/commit/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc) | 0 | 0.3.3 |
| Donji-zzZ/spektralionkk `main` | bc3e883c | [bc3e883c](https://github.com/Donji-zzZ/spektralionkk/commit/bc3e883cc2132e87dcf51842a8c60bd82f755b1d) | 0 | 1.4.0 |

计数来自 GitHub 对固定提交的比较，包含合并提交。部分 Windows v2 工作在 11 月 22 日前就已编写，当时尚未进入基线。Windows 对比的文件列表达到 300 项上限，另核对了提交历史、发布说明和相关 PR。也查了 `main_v1`、Photo-All 签名分支、spektrafilm 的开发和实验分支，未发现这段期间的新提交。

### 已发布的变化

- [macOS 2.4.3](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-v2.4.3) 让导出预览跟随编辑参数和 RAW 解码选择，隔离已取消导出批次的迟到结果，改进联系表、JPEG 估算和部分导入失败提示。新增 3FR 用机内裁切，避免 Sony 生成等价的重复代理，改进图库搬迁和新版字段保留，并处理 Portra 400 配 Endura 的极暗部。Windows 可以借鉴出错提示和测试用例，Apple 解码器回退仅适用于 Mac。
- Windows v2 [alpha.1](https://github.com/JamesQiu2005/SpektraLab/pull/153) 带来当前照片的胶片与相纸联动缩略图、按 Vulkan 设备选择预览尺寸、AMD 模糊批处理、过期预览取消和只读 Capture One 图库链接。[alpha.2](https://github.com/JamesQiu2005/SpektraLab/pull/156) 迁移缓存偏好并区分离线盘。[alpha.3](https://github.com/JamesQiu2005/SpektraLab/releases/tag/spektralab-windows-v2.0.0-alpha.3) 可选新图库与会话位置、控制和清理预览缓存、标识当前导出配方。

### 分支里还有什么

- [Windows #172](https://github.com/JamesQiu2005/SpektraLab/pull/172) 让 EDR 计算只覆盖有效画面。[#179](https://github.com/JamesQiu2005/SpektraLab/pull/179) 涉及 Nikon Z 的 Lensfun 匹配、Windows 启动时系统提交内存不足的诊断，以及保存未知字段。[#180](https://github.com/JamesQiu2005/SpektraLab/pull/180) 涉及损坏的编辑记录保护、可选复制成片调整和跳过失败目标。三项均晚于 alpha.3 的固定提交。
- [2.5.0 开发提交](https://github.com/JamesQiu2005/SpektraLab/commit/7c3196a7210d404bb17e4563a4edc4b8acbe1578) 包含输出尺寸与 DPI、打印排版、3D LUT 管理、单层颗粒柔度、修复时延后显影、独立编辑预设和按文件夹重定位原片等。该提交标明开发中。另有 [#183](https://github.com/JamesQiu2005/SpektraLab/pull/183) 处理同路径替换 RAW 后旧尺寸与基准曝光残留。
- [LibRaw 0.22.3](https://github.com/LibRaw/LibRaw/releases/tag/0.22.3) 于 10 月 26 日发布，早于本次基线。本地稳定版仍为 0.22.2，另有候选版 `f4956c4`。建议单独验证 X-Trans、CRX、DNG 以及峰值内存，再决定是否升级。

## 2. 小米 DNG 白平衡

两份公开原片均在旧程序的稳定版及候选版解码路径复现 `no three-colour XYZ matrix in LibRaw`，拍摄时色温和色调也缺失。检查发现 `cam_xyz` 为空，两个文件自身都有可用的颜色矩阵。[LibRaw 的说明](https://www.libraw.org/comment/6288)区分了内置相机数据与 DNG 标签。

| [公开样本库](https://raw.pixls.us/) | 文件里的光源及关键差异 | 修复后显示的拍摄白平衡 |
|---|---|---|
| [MI 8，#3662](https://raw.pixls.us/data/Xiaomi/MI%208/IMG_20200101_174326.dng)，4032 × 2268 | Google HDR+，D55 与 A。直接迭代时在约 3400 K 和 5000 K 之间振荡 | 4144 K，色调 −24.8 |
| [Xiaomi M2010J19CG，#4233](https://raw.pixls.us/data/Xiaomi/M2010J19CG/IMG_20201224_141323.dng)，4000 × 3000 | D65 与 A。第一组机身校准并非单位矩阵。测试只用第一组时色调约为 −201，超过界面范围 | 4568 K，色调 −100.9 |
| Sony ILCE-7RM6，现有本地 ARW 对照 | 继续使用有效的 LibRaw 相机矩阵 | 4049 K，色调 +10.5，与旧版相同 |

以上数值来自各自文件，只用于复测。不会当成机型默认值，也未证明与 Lightroom 显示值完全相同。未取得小米 14 Ultra 原厂 UltraRAW，尚不能覆盖其专有模式。

### 本轮代码改动

- [raw_calibration.hpp](engine/src/io/raw_calibration.hpp) 优先用有效的内置矩阵。仅三通道 DNG 缺少有效映射时，按每组光源组合 `AnalogBalance × CameraCalibration × ColorMatrix`。参考 [DNG SDK 的矩阵处理](https://android.googlesource.com/platform/external/dng_sdk/+/refs/heads/android14-prebuilt-test/source/dng_color_spec.cpp)。已知两个不同色温时按倒数色温插值，只有一组有效或光源未知时使用首个有效矩阵。缺少有效映射时拒绝手动白平衡，保留拍摄时解码路径。
- [white_balance.cpp](engine/host/white_balance.cpp) 让拍摄信息、手动调节和中性取样使用同一映射。反算色温时二分求解双光源权重，处理 MI 8 的振荡。检查矩阵奇异性、非有限值与无效增益。未扩展到三光源配置或额外配置文件签名匹配。
- [image_io.cpp](engine/host/image_io.cpp) 复用同一次文件探测得到的校准和未取整的拍摄白平衡。每次实际进行自定义白平衡解码时，省去一次专门为白平衡重开文件的操作。计算在元数据阶段完成，未增加逐像素步骤，未测整图提速比例。
- [raw_decoder.cpp](engine/src/io/raw_decoder.cpp) 为中性取样保留相同的校准信息。[Host 协议说明](desktop/HOST-PROTOCOL.md)已同步，公共字段保持不变。内部 RAW 元数据布局有变化，日后发布应同时重建并使用同版主程序和候选解码 DLL。

### 做过的验证

- 新增的合成 DNG 用例在旧版因缺少 `as_shot` 失败，修复后通过。Windows 原生 CTest 全部 **87/87 通过**，包含 CPU、Vulkan、两套 RAW 解码器、校样和导出。另将 MI 8 的两组数值加入 [host_neutral.cpp](engine/tests/host_neutral.cpp)，重新编译并单独通过。无需下载原片即可检查该例的收敛性。
- 两张手机原片分别用稳定版 `compatible16`、候选版 `headroom` 做新旧对照。384 像素长边的 RGBA16 源预览在拍摄时设置下逐字节相同。色温和色调可独立修改，重置后恢复原像素。Sony 的拍摄时和手动 4600 K、+8 对照也与旧版相同。
- [host_source.py](engine/tests/host_source.py) 对 MI 8 走稳定版和 Vulkan，对 M2010J19CG 走候选版和 CPU，各测两种 RAW 模式。中性取样、修改白平衡和 RAW 影调后的复取样、8 位和 16 位复位通过。[host_white_balance.py](engine/tests/host_white_balance.py) 在三份实拍输入上都通过，关闭了颗粒和眩光，缺少原片参数时会直接报错。
- 两张 DNG 在自定义白平衡、裁切、旋转 90°、关闭胶片的条件下，256 像素长边的 sRGB TIFF16 导出转到 8 位后与校样相同。这里验证的是显示精度。要精确恢复拍摄效果请选“拍摄时”，手动填回已取整的界面数值仍可能有小差异。
- 未跑桌面 GUI 全流程、macOS Metal 或依赖外部 Python 参考库的跨平台画质对照。本轮没有改动胶片、相纸、渲染内核或安装包。原片保留在本机下载目录，未加入仓库。

## 3. 最后一次代码复查与建议顺序

以下是待办，均未随本次白平衡修复改变行为。优先级依据丢失编辑的风险、已复现的画质偏差和操作频率排序。

| 顺序 | 证据与影响 | 建议修改和验收 |
|---|---|---|
| P0　保护编辑记录 | [files.rs](desktop/src-tauri/src/files.rs) 的 `read_json` 将文件不存在、无权读取和 JSON 损坏都返回为空。[workspace.rs](desktop/src-tauri/src/workspace.rs) 在没有其他匹配时又把空值当作 `missing`。存在损坏记录被后续保存覆盖的风险，尚未在用户图库中验证 | 仅文件不存在才走新建或迁移。读失败时阻止覆盖，批量操作跳过该张并列出文件名和原因。对损坏、权限失败、搬迁、并发编辑逐项核对原文件字节不变 |
| P0　统一配方读写上限 | [main.cpp](engine/host/main.cpp) 的 `m_read_recipe` 限制 8 MiB，`m_write_recipe` 未对最终 JSON 做同样检查。在临时目录实测，186 字节可读写，8,388,666 字节写入成功但原程序无法读回 | 共用一个上限，在写文件前检查含封装的 UTF-8 长度，明确提示过大。测试 8 MiB 上下各 1 字节及边界本身，失败时原文件不变 |
| P1　跨版本保存 | [sidecar.ts](desktop/src/shared/sidecar.ts) 递归保留 `params` 的未来字段，但 `decode`、`adjustments` 和 `geometry` 从当前状态重新写入，未知子字段可能丢失 | 逐对象保留未知键，已清除的裁切或已停用的已知设置不能重新出现。用新版写入、旧版改一个参数、再用新版读取做回归 |
| P1　迷你冲印深阴影 | 两套 Windows 后端均实测到暗部灰阶反向，详见下表 | 只改印相阶段，CPU 和 Vulkan 同步，保留默认光学结果。用中性、暖色和偏绿阶梯及单独的开颗粒组验证 |
| P1　替换原片与批量导出 | [raw_decode_cache.hpp](engine/host/raw_decode_cache.hpp) 已记录规范路径、文件标识、大小、时间、解码器和白平衡。单次校样测试尚不能覆盖取消及同名替换 | 替换同路径不同尺寸的 RAW 后核对图库卡、编辑器、校样和导出。取消 A 批立即启动 B 批，确保 A 的迟到结果不覆盖 B，失败项给出明细 |
| P2　预览响应、诊断及匹配 | 现有 [stylePreviews.ts](desktop/src/state/stylePreviews.ts) 有受限的风格预览队列。现有低显存恢复处理运行中失败。[lens_correction.cpp](engine/host/lens_correction.cpp) 按当前型号查 Lensfun | 先做可见项的胶片／相纸联动预览，导出优先。区分系统提交内存与显存不足。Nikon Z 先收集未命中样本，首查失败再试 EXIF 全名，仅接受唯一匹配 |

### 本地复现的 Portra 400 深阴影

用一张由数值生成的 16 位线性 ProPhoto 灰阶测试图，以 18% 灰为 0 EV，每半档从 −9 到 0 EV。固定 Portra 400 与 Portra Endura，关闭自动曝光、颗粒、眩光和光晕。对每个色块取中心 8 × 16 区域，将 sRGB 16 位输出换算到 0–255。两次重复渲染一致，切回光学后恢复原结果。CPU FP64 和 RTX 5070 Vulkan 在下列精度下相同。

| 输入 | 光学印相 R / G / B | 迷你冲印 R / G / B |
|---|---|---|
| −6.0 EV | 12.75 / 13.74 / 16.82 | 16.58 / 16.66 / 17.60 |
| −5.5 EV | 12.88 / 13.93 / 16.90 | 14.72 / 15.19 / 17.13 |
| −5.0 EV | 13.10 / 14.31 / 17.09 | 15.47 / 15.86 / 17.53 |
| −4.5 EV | 13.56 / 14.96 / 17.43 | 13.65 / 15.08 / 17.46 |
| −2.0 EV | 34.92 / 37.15 / 36.31 | 34.93 / 37.15 / 36.31 |

从 −6 到 −5.5 EV，输入增亮半档，迷你冲印的三个通道却全部变暗。−5 到 −4.5 EV 也出现同方向变化。光学印相在这两段正常递增。该结果仅适用于本组条件。

[上游实现说明](https://github.com/JamesQiu2005/SpektraLab/blob/8c8a8802ad4a09e55e679a3f1262ceec449f8ba2/engine/resources/minilab/README.md)给出的做法是按相对片基的三通道平均密度混合。低于 0.09 使用光学结果，0.09 到 0.24 平滑过渡，从 0.24 起保留原查找表输出。这两个阈值的单位是密度，不能直接当作曝光档数。上游标注此保护仅在 Mac 生效，本地 [Vulkan 内核](engine/src/shaders/vulkan/spk_minilab.comp)也尚未实现。下一轮应检查灰阶单调性、过渡接缝、开启颗粒后的黑场噪声及已有预览缓存失效，保持实测材料与查找表不变。

### 可直接沿用的本地工作

上次已移入 96 份材料档案，当时合并目录共 138 项。水印、收藏、分项复制、电影片框、漏光、负片色相、命名柔光、场景蒙版和可选迷你冲印均已有实现。本地 [pipeline.cpp](engine/src/pipeline/pipeline.cpp) 也已有画面权重与 EDR 分派。当前主线增量未见新胶片档案，以上无需重复移植。

增加 MI 8 数值回归后，又跑了 RAW 元数据、候选解码器、原图、校样和中性取样 5 项测试，全部通过。本次日志和对照脚本保存在忽略目录 `build/review-20261220/`。重点记录为 `red-owned.log`、`ctest-all.log`、`ctest-last.log`、`white-balance-final.log`、`photo-check.log`、`mi8-source-final.log`、`mi2-source-final.log`、`recipe-check.log` 和 `toe-probe.log`。
