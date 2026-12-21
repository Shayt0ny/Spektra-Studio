# CPU 查表草稿初步评估

2026-11-09。结论：**保留为独立实验，不接入正式预览、proof 或导出。**
查表能减少点运算反馈成本，但当前 33³ 方案误差明显，还不足以通过产品验收。

后续用户明确要求 CPU 版本保持 andreavolpato/spektrafilm 原管线。本原型不作为 CPU
版本的实现；实际采用不改变公式的线程调度优化，见 `WINDOWS_CPU_PIPELINE_20261109.md`。

## 本次做了什么

新增仅供手动运行的 `engine/tests/cpu_style_preview_experiment.cpp`，未注册进应用或 CMake
默认目标。用现有原生 CPU FP64 引擎烘焙 33³ 对数输入表，输入范围每通道 2^-14..2^4。
测试 Portra 400 / Portra Endura，线性 ProPhoto 输入、ProPhoto 输出；关闭自动测光、颗粒、
眩光、光晕、DIR、扫描模糊和 USM。800×533 程序生成 HDR 彩色渐变，按 -1/0/+1 EV
交替运行完整原生渲染和独立三线性查表循环，两轮调换执行次序。

本次为单一材料组合和合成输入的微型实验，不是完整拖动 UI、肤色／紫色、宽色域负值、
空间效果或多 CPU 机器的验收。误差以最终 16 位编码数值衡量，没有测量 ΔE00。
烘焙表自身经过现有 RGBA16 输出边界，也会引入量化误差。

## 本机一次记录

进程报告 24 个硬件线程。本地受限环境的进程列表只能看到自身，无法证明其他程序／GPU
空闲；因此下面耗时只能说明这次实验观察，不能作为硬件性能承诺或与对方软件的比较。

| 曝光 | 原生完整渲染，两轮 ms | 查表，两轮 ms | 平均误差／65535 | P99 误差／65535 | 最大误差／65535 |
|---|---:|---:|---:|---:|---:|
| -1 EV | 580 / 731 | 33 / 35 | 82.8 | 518.4 | 1557.3 |
| 0 EV | 613 / 736 | 33 / 36 | 88.0 | 591.3 | 1496.7 |
| +1 EV | 710 / 751 | 52 / 34 | 85.8 | 607.7 | 1361.6 |

首次烘焙含开会话约 687 ms，六次测试无样本越出设定输入范围，误差在重复执行时一致。
平均误差约为编码全幅的 0.13%，P99 约 0.8–0.9%，最大约 2.1–2.4%。不能只看平均值就
宣称不可见：高反差／饱和区域误差以及正式计算回落时的跳变都还没有实窗验收。

记录位于忽略目录 `build/cpu-style-preview-results.json` 与
`build/cpu-style-preview-load.json`。构建依赖已有 MinGW 和原生静态库：

```powershell
# 从 build/beta/engine 运行
& '../../deps/w64devkit/bin/c++.exe' -std=c++20 -O2 -ffp-contract=off `
  -I../../../engine/include -I../../../engine/src -I../../../engine/src/core `
  ../../../engine/tests/cpu_style_preview_experiment.cpp `
  '@CMakeFiles/spk_vulkan_view.dir/linkLibs.rsp' -static `
  -o ../../cpu-style-preview-experiment.exe
# 从项目根目录运行
& './build/cpu-style-preview-experiment.exe' './engine/resources'
```

## 继续研究前必须解决

需要更好的采样域／分段与插值误差研究、负值和宽色域策略、材料与曝光／白平衡缓存键，
以及 UI 首个结果／冷烘焙／松手收敛和峰值内存的真实窗口测量。肤色、紫色、灰阶、极端
曝光与实际照片必须分开报告；空间和随机效果仍由原有算法处理。任何后续草稿都要显式
标注，并在手势结束回到当前完整算法。当前证据只支持保留原型继续研究，不支持默认启用。
