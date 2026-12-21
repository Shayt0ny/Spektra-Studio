# Windows 上游功能迁移 · 2026-11-22

已完成用户本轮清单，Windows 源码和独立试用构建已生成。未提交、推送或发布。

固定上游：JamesQiu2005/SpektraLab `360db89347852d8db9feca62cd8206978b24b995`。
原有未提交工作保留；开始前的源码备份在 `build/full-upstream-20261122/before/`。
初始迁移脚本 integrate-native.cjs 之后已有人工修正，不可再次直接运行覆盖现有源码。

## 已实现

| 项目 | 结果 |
|---|---|
| 材料档案 | 新增 96 个产品胶片档案，生成目录 130 项；叠加本项目研究材料后 138 项（128 胶片、10 相纸）。原有实测数组保留。 |
| Vulkan / CPU | 新增上游内核和管线接线，CPU64 保持 double residency、binary64 setup 和精确颗粒路径。新功能没有走 Python。 |
| 水印 | 透明 PNG、原色／单色、不透明度、位置、大小、旋转；画布拖动和 15° 步进；常用签名；独立成片／负片阶段；嵌入配方、拷贝和批量快照。 |
| 收藏 | 胶片和相纸收藏置顶、持久化、搜索保留，点星标不选择材料。 |
| 设置复制 | RAW 与成片的曝光、色温、色调、曲线各自独立；可分别复制其他影调、光学扩展和水印。As Shot 分量按目标 RAW 解析。 |
| 片边 | Super 8 / Super 16 / 35mm 4-perf / 70mm 5-perf / 70mm 15-perf，以及 Sprocket Rocket；片孔、帧线、邻帧和原有 crop-follow / 半格路径。 |
| 光学与印相 | 四类命名柔光、镜头特性、负片色相重建、可选校准迷你冲印；漏光类型、固定种子重抽、独立边缘漏光；印相对比度蒙版。 |
| 显影前编辑 | 源坐标画笔／线性／圆形蒙版，曝光／色温／色调；场景曲线；按住对比；缓存失效和源裁剪几何映射。 |

## 验证证据

日志与构建均在 `build/full-upstream-20261122/`。

- 原生完整 CTest：87/87，ctest-final.log。最后的蒙版分辨率接线另跑聚焦检查；staged-host-final.log 使用交付目录里的实际引擎和资源。
- 前端：884/884（包含真实 6656×9984 Sony RAW 的裁剪、旋转、调色、写文件），frontend-final-verified.log；打包脚本检查 2/2。
- Rust：40 通过、1 个供子进程测试调用的 sleeping_child_fixture 保留 ignored；rust-test-final.log。实际交付应用 CLI / MCP 冒烟另行通过，agent-smoke-final.log。
- 浏览器：真实 Vulkan 引擎桥接，材料收藏、柔光开关、PNG 导入／移动／旋转、场景蒙版和按住对比；6 项硬件 ANGLE 检查通过，browser-nativegpu.log；最后的蒙版对比回归 browser-delivery.log。已人工检查截图。SwiftShader 的 FP16 截图出现白屏，因此该软件截图路径不作为界面验收证据。
- 新胶片：两条后端逐一加载并渲染全部 100 个产品胶片；原有资源和研究材料由现有 CTest 覆盖。
- CPU64 / RTX 5070 Vulkan：23 组配置在 96×64 和 256×192 下对照（含大范围柔光金字塔、镜头像差、各种漏光、电影片框），p99 不超过 1 个 RGB16 码值、最大不超过 9；cpu-vulkan-parity.json / cpu-vulkan-stress.json。这不是 Metal 逐像素 oracle 验证。
- 透明水印不改像素；带裁剪／旋转的校样与保存 TIFF 像素一致；Cineon 明确要求负片阶段签名；无效资产／蒙版请求不污染会话。
- 2.8 MB 双阶段水印配方经真实 CLI 编辑、原生侧车保存／重读和 Vulkan 预览通过，large-logo-check.log。
- RAW 独立 As Shot 轴忽略来源配方残留数字，raw-wb-check-3.log。报告给 UI 的 As Shot 已取整，因此与显式输入取整数值的对比允许量化差；分量跟随本身逐像素复现。
- 复制和光学预设回归有先红后绿记录：clipboard-red.log、style-optics-red.log / style-optics-green.log；光学枚举为 optics-enum-red.log / optics-enum-green.log。

## 边界和出处

旧配方继续使用原光学印相；negative_hue 与 minilab 显式开启。迷你冲印目前只校准 Portra 400 → Portra Endura，其他配对保持光学路径。Cineon 输出负片代码，成片水印会拒绝并引导改用负片签名。显影前蒙版编辑限单张照片；成片水印可用于完整半格成片。

新增档案包含资料拟合、假设和派生别名，加载成功不等于独立实验室实测。逐档案出处在 `engine/resources_product/Upstream-profiles-20261122-NOTICE.md`，标记保留在各 JSON metadata；新增清单与哈希在 profile-manifest.json。未修改原有材料来修显示。

API-SPEC §21、HOST-PROTOCOL 和 ARCHITECTURE 已同步。新字段由 upstream_20261122 协商；署名资产嵌入配方、CPU/GPU 线性预乘 alpha 合成，所有成片表面共用处理路径。Windows 换行只在材料文本校验时归一为 LF；二进制 LUT 哈希仍精确校验。

## 本地构建

`build/full-upstream-20261122/app/Spektra Studio.exe`，同目录含引擎、资源、CLI 和锁定 Node 24.19.0。保持文件夹结构整体运行；SHA256SUMS.txt 和 validation.json 记录交付文件。应用标识与当前维护版一致，会使用相同的用户配方存储；没有安装、自动迁移或覆盖旧发行版。

## 新增档案清单

- `fujifilm_200`
- `fujifilm_400`
- `fujifilm_64t_type_ii`
- `fujifilm_astia_100f`
- `fujifilm_eterna_250`
- `fujifilm_eterna_250d`
- `fujifilm_eterna_400`
- `fujifilm_eterna_500`
- `fujifilm_eterna_vivid_160`
- `fujifilm_f_64d`
- `fujifilm_neopan_1600`
- `fujifilm_neopan_400`
- `fujifilm_nexia_400`
- `fujifilm_nexia_800`
- `fujifilm_nexia_a200`
- `fujifilm_npl_160`
- `fujifilm_pro_160c`
- `fujifilm_pro_160s`
- `fujifilm_pro_800z`
- `fujifilm_provia_400f`
- `fujifilm_reala_500d`
- `fujifilm_sensia_100`
- `fujifilm_sensia_200`
- `fujifilm_sensia_400`
- `fujifilm_superia_100`
- `fujifilm_superia_1600`
- `fujifilm_superia_200`
- `fujifilm_superia_reala`
- `fujifilm_superia_xtra_800`
- `fujifilm_true_definition_400`
- `fujifilm_velvia_100f`
- `fujifilm_velvia_50`
- `ilford_delta_100`
- `ilford_delta_3200`
- `ilford_delta_400`
- `ilford_fp4_plus_125`
- `ilford_ortho_plus_80`
- `ilford_pan_f_plus_50`
- `ilford_sfx_200`
- `ilford_xp2_super_400`
- `kodak_double_x_5222`
- `kodak_ektachrome_100_plus`
- `kodak_ektachrome_100d_7294`
- `kodak_ektachrome_160t`
- `kodak_ektachrome_320t`
- `kodak_ektachrome_400x`
- `kodak_ektachrome_64`
- `kodak_ektachrome_64t`
- `kodak_ektachrome_e100_2`
- `kodak_ektachrome_e100g`
- `kodak_ektachrome_e100vs`
- `kodak_ektachrome_e200`
- `kodak_ektachrome_p1600`
- `kodak_ektapress_pj100`
- `kodak_ektapress_pj800`
- `kodak_elite_chrome_200` ← `kodak_ektachrome_e200`
- `kodak_elite_chrome_400`
- `kodak_elite_chrome_extra_color_100` ← `kodak_ektachrome_e100vs`
- `kodak_high_definition_200` ← `kodak_supra_200`
- `kodak_high_definition_400`
- `kodak_kodachrome_200`
- `kodak_kodachrome_25`
- `kodak_plus_x_125`
- `kodak_portra_100t`
- `kodak_portra_160nc`
- `kodak_portra_160vc`
- `kodak_portra_400nc`
- `kodak_portra_400vc`
- `kodak_pro_100`
- `kodak_pro_400mc`
- `kodak_pro_image_100`
- `kodak_profoto_100`
- `kodak_royal_gold_100`
- `kodak_royal_gold_200`
- `kodak_royal_gold_400`
- `kodak_royal_supra_200` ← `kodak_supra_200`
- `kodak_royal_supra_400`
- `kodak_supra_200`
- `kodak_supra_400`
- `kodak_tmax_400`
- `kodak_tmax_p3200`
- `kodak_ultra_color_100uc`
- `kodak_ultra_color_400uc`
- `kodak_vericolor_iii`
- `kodak_vision2_100t`
- `kodak_vision2_200t`
- `kodak_vision2_250d`
- `kodak_vision2_500t`
- `kodak_vision2_50d`
- `kodak_vision2_expression_500t`
- `kodak_vision_200t`
- `kodak_vision_250d`
- `kodak_vision_320t`
- `kodak_vision_500t`
- `kodak_vision_500t_5263`
- `kodak_vision_800t`
