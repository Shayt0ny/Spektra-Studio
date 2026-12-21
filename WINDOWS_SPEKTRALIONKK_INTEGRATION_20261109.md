# spektralionkk 借鉴方案实施记录

2026-11-09。对应 `SPEKTRALIONKK_REVIEW_20261108.md`；本次修改本地源码并编译验证，
没有生成安装包／发布压缩包，没有提交、推送、改版本或改写测量材料数据。

最新未打包验证程序位于 `build/integration-final-20261109/spektralab.exe`。
这是独立验证目录；没有替换正在运行的旧验证窗口或正式安装目录。

## 已完成的部分

| 原方案 | 本次结果 |
|---|---|
| A 风格库 | 搜索、材料／内置／我的／收藏分组；可见卡片才请求原生小图；保存、重命名、删除、收藏、分享；材料组合与成片风格分开；应用一步撤销 |
| B 编辑流程 | 带名称的历史、跳转、最多十二个命名快照；读取旧历史；RAW／显影后分阶段直方图拖动；显示截断警告；P/X/U 选用／拒绝／清除与图库同步 |
| C 外部预设 | 嵌入式 1D/3D `.cube`、强度控制、CPU/GPU 与画面／proof／文件共用实现；XMP、lrtemplate 常用影调／曲线／HSL／分区调色子集，应用前列出近似与不支持项 |
| D CPU 草稿 | 完成一个独立原生实验，当前误差不适合启用；保持产品路径关闭，见评估记录 |
| E 第一阶段 | 导出任务可收起，窗口保留进度／停止／结果；图库和观片台只读浏览已有缓存，禁用配方和相片元数据写入 |
| 自检 | 诊断页可运行自有生成色卡的 CPU／当前 GPU、小图显影和 PNG/TIFF 写入读回，保存报告 |

风格不会携带拍摄白平衡、裁剪、局部蒙版或手写。曝光默认不捕获；导入 Adobe 曝光明确
映射到显影后。导入不是 Adobe 渲染器，不保证复现 Lightroom 观感。Log／DI／相纸密度
LUT 不属于创意显示 sRGB 表，导入前需要核对输入类型。

直方图现在跟随 RAW／显影后页；五个分区分别修改该阶段的黑场、阴影、曝光、高光、白场。
截断检测取样当前显示输出，包含片边，不冒充 RAW 传感器检测，也不会污染保存的像素。

导出仍冻结配方并逐张执行，保留工作区租约和编辑保护。收起后浏览只取已有图像 blob，
缺失缓存直接提示，不启动 host 渲染／探测或 sidecar 读写；观片台保持只读直到关闭重开。
导出完成前关闭窗口仍受保护。尚未开放边导出边编辑，也未增加第二个全尺寸并行任务。

## 大图完整分块：完成源代码依赖核对，尚未重写

现有管线已有 striped/swept 执行，不能把它误写成已经常量内存处理整幅照片。
当前阶段表在 `engine/src/pipeline/pipeline.cpp`：

| 阶段 | 当前类别 | 后续设计重点 |
|---|---|---|
| film_scale_and_expose、film_log_and_curves、print_linear、print_output | Pointwise | 可独立处理条带，检查输入／输出驻留与精度边界 |
| film_blurs、film_couplers、print_spectral、print_scan_finish | Neighbourhood | 尊重 demand 描述的邻域和 IIR 递推；不能统一固定 halo |
| film_boost | Whole | 全局依赖需先审计并设计预扫描／归约 |
| film_overscan | Whole | 外扩片边、原生尺寸、日期和几何映射须保持 |
| film_grain、print_glare | Whole | 随机流、内部模糊、尺度与统计需要分解，保持绝对坐标与跨块连续性 |

完整解码、驻留负片、输出和编码器仍各有全帧内存成本。下一专题需测量生命周期与峰值，
再设计输入、负片、扫描与分块文件编码；当前未宣称已解决全部超大 RAW 内存。

## 验证结果与边界

- 前端完整单元检查：738 通过、1 跳过。跳过项是需要另行配置真实 host 的旧出口测试；
  本次新增原生 host 文件检查另行实际执行，不能把该跳过写成通过。
- Rust：38 通过、1 ignored；原生 CTest：62/62 通过。
- 浏览器集成：10/10 通过，覆盖风格缩略图与持久化、导入报告、快照恢复、RAW／显影后拖动
  与撤销、截断不进入输出、选片标记、缓存只读浏览、导出收起／详情／取消、自检报告。
- 真实原生 host：`host_creative_lut.py`、`host_style_preview.py`、`host_selftest.py`
  分别在 CPU 与当前 GPU 通过。包括 proof／TIFF 像素、恒等／零强度旁路、非法输入、
  父会话缓存不变、取消、资源释放和文件读回。
- 三组 TypeScript 检查与涉及文件的 ESLint 通过；Web 及 Windows 原生可执行文件编译通过。
- 实际 Windows 窗口已显示照片、画布、图表与新增入口；RAW 新拖动的自动化证据来自浏览器
  集成及既有原生 RAW-tone 路径，尚未在真实窗口逐项人工操作新增功能。不能据此声称所有
  相机／显卡／超大图或所有外部预设均完成验收。

详细日志在忽略目录 `build/integration-*.log`、`build/style-rust-tests.log`。
协议同步到 `desktop/HOST-PROTOCOL.md`、`API-SPEC-callable-render-service.md`，
架构同步到 `ARCHITECTURE.md` §7.8。后续功能建议见
`SPEKTRALIONKK_FOLLOWUP_20261109.md`。
