# EOS R6 Mark III CR3 紫雾修复 · 2026-10-31

用户原片 `0F8A1158.CR3` 的内嵌相机预览颜色正常，RAW 解码画面呈整片紫雾。
切换到“原图”仍然偏紫，因此故障发生在胶片模拟之前。

LibRaw 0.22.2 和当前候选模块把 3778-word、ColorDataSubVer 66 的记录按
旧 ColorData11 布局读取。原片通道黑电平误读为 `0,32,101,67`，
`linear_max` 误读为 `149`。按 ColorData12 的字段位置读取后，原片黑电平
为 `2048`，`linear_max` 为 `14351`，解码颜色恢复正常。
上游同类诊断：<https://github.com/LibRaw/LibRaw/issues/821>。

`engine/cmake/CanonColorData.cmake` 在构建目录生成一份带窄范围修正的
`canon.cpp`，同时用于稳定解码器及候选模块；固定版本的第三方源码目录不改动。
只对记录长度 3778、版本 66 修正黑／白电平字段位置，保留文件自身的数值、
白平衡和相机矩阵，不猜测固定黑电平，也不改变胶片、相纸或调色参数。

`engine/tests/raw_canon_colordata.cpp` 使用合成 MakerNote 记录，覆盖版本 66
的非相同通道黑电平、白电平和原片白平衡，并验证旧版 48 布局不变。
旧库测试退出 1；修复后稳定库与候选库两个测试通过。

真实原片额外验证：两个解码器的源图恢复正常；compatible16 / headroom 的
源图、16 位源图、中性白平衡采样、白平衡切换和精确恢复通过。

修复程序在 `output/SpektraLab-1.3.4-win.8-Canon-fix/`。
先退出当前正在运行的 SpektraLab，再打开修复目录里的 `spektralab.exe`。
显示缓存按实际 host 程序和资源内容计算身份，修复后的程序自动使用新缓存键。
照片原文件及用户编辑不需要删除。

## 2026-11-11：补齐机身矩阵和白平衡表

参照 [SpektraLab Windows/Linux #99](https://github.com/JamesQiu2005/SpektraLab/pull/99)
及固定的 [LibRaw 202611 提交 a9a14b1](https://github.com/LibRaw/LibRaw/commit/a9a14b1970d188c25dade81f8326ff00a6e33649)，
在两个解码器的构建目录生成 `canon.cpp` 和 `colordata.cpp`，继续保持固定的第三方源码目录不变。

- 在 R6 Mark II 前加入 R6 Mark III 的专用矩阵，避免 LibRaw 前缀匹配把 `III` 当作 `II`。
  **上游将该矩阵标为 preliminary、与 Canon C50 共用；这是上游初步标定，不宣称本地完成独立机身测量。**
- ColorData66 现在在读取旧版预设表之前分支，读取新版六组白平衡预设及十五行色温表，
  保留原有正确的拍摄白平衡和黑／白电平。ColorData48 和候选解码器的既有 65 分支保持原逻辑。
- 同一输入边界补充 [#98](https://github.com/JamesQiu2005/SpektraLab/pull/98) 的精确 X-E5 机型支持：
  LibRaw 的 X-E5 与 X-H2 条目具有相同矩阵及电平覆盖值，仅在原生条目缺失的非 DNG、三通道
  X-E5 上复用 X-H2 查找。候选解码器已有的 X-E5 条目优先；不改机型、传感器几何或文件电平。

来源数据及偏移保留 LibRaw 的 LGPL-2.1／CDDL-1.0 许可来源，生成代码使用本项目原有
LibRaw 许可材料分发。这些是 RAW 输入兼容修正，不涉及胶片／相纸材料、光谱管线或协议。

验证使用稳定库和候选库各自编译的机型测试、合成 MakerNote 测试。新矩阵及 ColorData66
预设／色温表测试在旧行为下四项全部失败，修复后四项通过；控制覆盖完整 R6 II 矩阵、
ColorData48、候选 ColorData65、既有拍摄白平衡／电平，以及 X-E5 的精确机型、厂商、通道数与 DNG 边界。
本次没有重新运行真实 R6 III／X-E5 的完整预览与文件导出，压缩模式、更多机身、用户自带相机
配置的实际文件及 Linux 运行仍需相应样片验证；合成检查不冒充这些实机验收。

窄门日志：`build/upstream-20261111/raw-red-ctest.log`、`raw-green-ctest.log`、
`raw-controls-ctest.log`。未提交、推送或打包。
