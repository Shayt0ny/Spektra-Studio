# RAW 直方图与参考库补充建议

2026-11-09。重新通过 GitHub 核对，参考仓库 main 仍为
`bbc71529bc3d2b060b413a955cd4f491561d1e6c`，提交时间 2026-11-05 23:00:09 UTC。
下面是源码比较与建议，没有运行对方软件，也没有移植对方代码。

## 它的速度来自什么

当前预览和完整导出主要走 CPU：Python 调度，Numba 编译多核热点。
拖动时使用屏幕尺寸图像和分段查表：胶片 41³、印相拖动 25³／静止 41³、后期 33³；
空间和随机效果在松手后的精细渲染补上。曝光／白平衡主要移动输入，复用已有表。
[实时路径](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/live.py#L1)

完整导出先解码和显影负片，大图按带重叠的条带处理，按内存和 CPU 限制并行度；
印相／扫描的逐像素变换改用 65³ 表，眩光、模糊、锐化继续独立处理。后台导出线程
逐张运行 `render_full` 再写文件，JPEG 使用 Pillow，其他出口调用 OpenImageIO 包装器。
[完整渲染](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/engine.py#L1103)、
[导出任务](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/ui/export_dialog.py#L123)

源码声称 4200 万像素的 print+scan 从约 50 s 降到约 2 s，指的是印相／扫描阶段，
不能读成解码、胶片显影、烘焙、后期和文件编码的整条导出只需 2 s。这是作者记录，
尚未在本机复现。[速度说明与实现](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/fastprint.py#L1)

查表策略有算法依据，但仍有插值近似；对方有专门的色差测试。咱们这次单一 33³ 原型
与它的分段预览／65³ 密度印相表不同，不能用咱们的原型误差判断对方的画质。正式比较
应使用同一照片、尺寸、效果、材料、冷／热缓存，分别记录首帧与完整文件耗时。

## 直方图可以调整 RAW 前期影调

这次已经实现阶段切换：

| 当前页面 | 拖动直方图修改 | 所在阶段 |
|---|---|---|
| RAW | 黑场、阴影、曝光、高光、白场 | 已解码 RAW 的影调处理，进入胶片前 |
| 显影后 | 黑场、阴影、曝光、高光、白场 | 胶片／印相后的后期调整 |

左右拖动对应分区即可，Alt 可减小步长；一次拖动只形成一步撤销。
两组参数独立，RAW 操作不修改胶片／相纸参数、后期参数或拍摄白平衡。
非 RAW 文件、半格配对、设备不支持、自动调整或导出忙碌时，相应控制不可用。

RAW 页图表取样 RAW 显影基底的显示预览，显影后页取样当前显示成片，包含片边。
蓝／红截断警告是显示输出检查，不是传感器马赛克数据的曝光检测，警告不会写进导出。
胶片自动测光可能抵消一部分 RAW 整体曝光改变；这是两个处理阶段各自工作的结果。

代码入口：`desktop/src/panels/HistogramSection.tsx`、`rawTone.ts`、
`session.ts`；浏览器回归覆盖 RAW 与显影后参数隔离、拖动、撤销和输出读回。

## 下一批最值得做的四项

### 1. 黑白相纸 00–5 反差级别，优先

对方把级别映射到放大机的 M/Y 滤色和印相曝光，支持半级插值。
它不是简单改变材料曲线或叠加后期对比度。
[级别映射](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/profiles.py#L129)、
[印相接入](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/engine.py#L560)

咱们已有黑白胶片、Multigrade 相纸及级别数据，但 `params.ts` 目前仍使用固定中性滤色。
可以在匹配的黑白胶片／银盐相纸下增加「相纸反差级别」和半级刻度；曝光补偿与印相亮度
组合，默认维持当前中性结果。换彩色相纸时不生效，并保留每张照片设置、撤销与同步。
先审计数据来源与 grade 2 的现有输出，再接控制；不改已测量的密度响应。

### 2. 新照片默认风格

对方允许保存当前设置为新照片默认值；已有编辑会优先使用自己的记录。
[保存默认值](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/ui/main_window.py#L1391)、
[读取规则](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/library.py#L90)

咱们新照片仍从 `newSidecar()` 的固定初值开始。可复用本次风格库，增加「设为新照片默认」
和「恢复出厂默认」，只对没有旧配方的照片应用一次。建议允许材料和成片风格，默认排除
曝光、RAW 白平衡、裁剪、局部蒙版和手写；不要直接保存整张照片的 sidecar 作为全局默认。

### 3. 直方图下的拍摄信息栏

对方在图表旁显示拍摄参数、相机／镜头和尺寸。
[信息显示](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/ui/panels.py#L578)

咱们的 `FileMetadata` 已有 make/model/lens/ISO/快门/光圈/焦距，无需重新解码照片。
可增加默认折叠的一行拍摄参数和展开详情，缺失字段不猜测，优先使用已缓存元数据。
这项改动小，也方便排查某张照片的镜头矫正／RAW 解码问题。

### 4. 独立光学柔光镜，作为原生算法专题

对方公开柔光镜类别与强度，将它放在 camera 阶段。
[选项](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/settings.py#L45)、
[管线位置](https://github.com/Donji-zzZ/spektralionkk/blob/bbc71529bc3d2b060b413a955cd4f491561d1e6c/app/spektralionkk/engine.py#L542)

咱们虽保留 `DiffusionFilterParams` 数据结构，但原生管线明确拒绝开启该功能，尚无可用实现。
需要实现进入胶片前的光学散射，与胶片光晕、相纸眩光、显影密度扩散分别控制；支持 CPU/GPU、
预览／导出一致与物理尺度。先用通用「柔光／辉光」名称和明确的近似说明，未标定前不承诺
复刻某品牌滤镜。已有柔光镜拍摄的 RAW 也不能因此自动去柔光。

## 暂不重复加入或直接照搬

- 风格库、历史／命名快照、选片标记、截断警告、创意 LUT、常用 XMP/lrtemplate 导入、
  导出期间浏览与小图自检，已纳入这次实现。
- HSL、清晰度／纹理、镜头矫正、便携配方、同步、GPU/CPU 设备选择，本来就已有。
- CPU 查表草稿已有独立实验，但当前误差不够小，保持关闭；见
  `WINDOWS_CPU_STYLE_PREVIEW_EVALUATION.md`。不替换正式物理计算。
- 真正的大图完整分块和边导出边编辑仍需独立会话、内存和全局依赖设计；本次只开放
  缓存浏览，不能靠解除保护锁来冒充完成。

建议下一轮顺序：**黑白相纸级别 → 新照片默认风格／信息栏 → 光学柔光镜专题**。
