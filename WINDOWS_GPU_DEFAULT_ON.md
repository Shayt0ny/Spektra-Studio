# 默认开启 GPU 与兼容／容量复核 · 2026-11-06

本修订把前端和原生宿主的缺省值统一为 `on`。新安装、缺字段或损坏设置会启用 GPU；
用户明确保存的 `off`／`auto` 继续保留。On 与 Auto 都执行同一套硬件校验，
GPU 初始化／精度校验失败仍可回到 CPU FP64。开启不绕过数值或容量保护。
CPU 双精度准备材料与色彩常数，GPU FP32 处理大图的政策沿用 `WINDOWS_GPU_EXPORT.md`。

## 保留并复核的修复

- AMD／Radeon 按实际选用设备名称使用 RGBA8 预览和匹配缓存键；16 位文件导出不变。
- 数学验收先检查 FMA 残差，不通过时检验 Dekker split 替代路径，不把不合格设备标成通过。
- 计算内存优先本地堆，回收空闲缓冲后可使用其他 Vulkan 兼容堆；不把独立堆余量相加，
  不绕过 memoryTypeBits，也不启用不支持的 AMD device-coherent 内存类型。
- 每次新分配重新读取驱动预算；保留逐堆余量和 Windows 3 GiB 提交余量检查。
  同步传输保留分块上限，空闲后归还 staging 和无引用缓冲。最终分配不足返回错误。

本轮 NVIDIA 内存／数学保护 8 项通过，包括预算耗尽、回收、拒绝和恢复。
强制本地预算 1 MiB 的兼容共享堆检查通过。AMD／NVIDIA／Intel 三个浏览器预览传输
回归通过。它们模拟实际设备报告，不代替 AMD 驱动实机测试；本机没有 AMD GPU。

本机 Intel(R) Graphics 的真实 Vulkan 内存拒绝／恢复、完整导出／校样和光谱检查通过。
实际选择了 Dekker split 数学路径；42 个材料、74 个阶段、590,964 个响应值的
最大 GPU／FP64 log10 响应差异约 `7.72e-7`。这不是全管线 Delta E。

## 大图内存测试与限制

以下为本轮缓存回收前的测量。后续修订已让同图在 4 GiB 进程限制下完成原尺寸导出，
并补充 Intel 全图及 4 GiB Vulkan 计算预算验证，见 `WINDOWS_GPU_EXPORT_LOW_MEMORY.md`。

使用用户指定的 DSC09568.ARW，9984×6656，Portra 400／Portra Endura、标准颗粒、
光晕、关闭 AE 与眩光，加少量后期，原尺寸 TIFF16。原始文件只读，结果不随包分发。
Windows job 只限制单个测试宿主，不更改系统页面文件或其他进程的配额。

- 8 GiB 进程提交限制下导出成功。两次记录的峰值分别为 5014.05／4974.05 MiB，
  约 4.9 GiB。这是包含驱动相关提交的进程 commit，不是物理 RAM 或纯显存占用。
- 引擎临时计算缓冲的帧峰值为 3,189,768,516 字节，约 2.97 GiB，
  不包括源图／负片持久缓存、staging、显示器、其他程序或驱动内部占用。
- 4 GiB 进程提交限制下大图被拒绝，宿主仍活着；没有写出半成品 TIFF。
  回收空闲资源后，同一宿主成功导出 640×480 色卡，并正常关闭，未泄漏私有导出会话。

不能据此保证所有显卡、集显、图像尺寸和效果组合都容得下，也不能保证第三方驱动永不崩溃。
共享堆会消耗系统内存，并可能变慢。当前保证范围是受测的拒绝／恢复行为，
不是自动降低导出分辨率或在容量不足时无限重试。

## 复现

`engine/tests/gpu_export_memory.mjs` 接收 job 包装器、资源目录、只读输入、输出目录；
拒绝测试再加一个已有的生成色卡路径。示例在仓库根目录 PowerShell：

```powershell
$env:CPU_TEST_HOST = (Resolve-Path build/beta/engine/host/spektralab-host.exe).Path
$env:CPU_TEST_LIMIT_MIB = '8192'
$env:GPU_TEST_WIDTH = '9984'
$env:GPU_TEST_HEIGHT = '6656'
node engine/tests/gpu_export_memory.mjs build/beta/engine/spk_cpu64_memory_limit.exe `
  build/beta/engine/resources C:/path/to/test.ARW output/gpu-memory-success
# 只限制当前测试子进程；拒绝后检查同一宿主恢复：
$env:CPU_TEST_LIMIT_MIB = '4096'
$env:GPU_TEST_REFUSAL = '1'
node engine/tests/gpu_export_memory.mjs build/beta/engine/spk_cpu64_memory_limit.exe `
  build/beta/engine/resources C:/path/to/test.ARW output/gpu-memory-refusal `
  C:/path/to/generated-640x480.png
```

默认值回归在旧行为上先出现两个失败；修改后前端相关 35 项、原生设备策略 4 项通过。
Web 类型检查、修改文件 lint 和生产构建通过。本轮没有改动渲染内核、材料或分辨率；
未重复上一修订的完整 62 项原生／697 项前端检查。原始记录位于 `build/gpu-default-on/`。
