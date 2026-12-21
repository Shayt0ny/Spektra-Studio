// Original product guidance. Historical material names describe bundled profiles,
// not current availability or a claim that every physical lab gives this look.
import { materialInfo, studyFor } from './materialStudies';
import type { StockCatalog } from '@shared/stocks';
import { FILM_CODES } from '@shared/stockCombinations';
export type Text = readonly [english: string, chinese: string];
export interface GuideEntry { name: Text; text: Text; keys?: string[]; meta?: Text; stockId?: string }
export interface GuideChapter { id: string; title: Text; entries: GuideEntry[] }
const entry = (en: string, zh: string, english: string, chinese: string): GuideEntry => ({ name: [en, zh], text: [english, chinese] });

const FILMS: Record<string, Text> = {
  kodak_vision3_250d: ['Daylight-balanced motion-picture negative; 5207 in 35 mm, 7207 in 16 mm. Start with 2383, then compare 2393 with exposure held fixed.', '日光型电影负片；35mm 编号 5207，16mm 编号 7207。可先配 2383，再固定曝光比较 2393。'],
  kodak_vision3_50d: ['Low-speed daylight motion-picture negative, 5203/7203. Compare at the same film format; ISO is a material identity, not a brightness slider.', '低感日光型电影负片，5203／7203。比较时保持胶片画幅一致；ISO 是材料特性，不是亮度滑块。'],
  kodak_vision3_200t: ['Tungsten-balanced motion-picture negative, 5213/7213. RAW white balance still determines the light entering the simulated film.', '灯光型电影负片，5213／7213。RAW 白平衡仍决定进入模拟胶片的光色，T 不等于自动加青色。'],
  kodak_vision3_500t: ['Higher-speed tungsten motion-picture negative, 5219/7219. A 2383 print is one workflow, not a complete fixed movie grade.', '较高感光度的灯光型电影负片，5219／7219。配 2383 是一种流程，并不等于某部电影完整调色。'],
  kodak_verita_200d: ['The bundled 200D motion-picture profile. Use the supplied material response and compare prints; it is not another name for 5207.', '软件收录的 200D 电影胶片配置。按其自身材料响应比较印片，不把它当作 5207 的别名。'],
  cinestill_800t: ['Tungsten colour negative with no anti-halation layer in this profile. Its dedicated highlight-headroom control affects halation, not recovery of RAW detail.', '本配置为无防光晕层的灯光型彩色负片。专用高光余量影响光晕估计，不会恢复 RAW 已丢失的细节。'],
  kodak_portra_160: ['Colour negative in the Portra family. Start with Portra Endura for a portrait-print comparison, without changing your exposure or grain settings.', 'Portra 系列彩色负片。可以 Portra Endura 作为人像印相比较起点，保持曝光与颗粒设置不变。'],
  kodak_portra_400: ['ISO 400 colour negative, designed for natural skin-tone reproduction. Paper choice and scene placement still shape the final portrait.', 'ISO 400 彩色负片，原材料以自然肤色再现为设计方向。最终人像仍受相纸和场景置位影响。'],
  kodak_portra_800: ['Higher-speed Portra colour-negative profile. The material response differs from 400; increasing grain on 400 is not the same switch.', '较高感光度的 Portra 彩色负片配置。响应曲线与 400 不同，给 400 增加颗粒不能代替它。'],
  kodak_portra_800_push1: ['A separate pushed-processing profile. Push 1 is not simply Post-Dev +1 EV; compare shadow separation and contrast as well as brightness.', '独立的迫冲一档配置。Push 1 不等于显影后曝光＋1 EV，还要比较暗部分离和反差。'],
  kodak_portra_800_push2: ['A separate two-stop pushed-processing profile. It changes the response, rather than restoring information absent from the source.', '独立的迫冲两档配置。改变材料响应，不负责恢复源图中不存在的信息。'],
  kodak_ektar_100: ['ISO 100 colour-negative profile. Compare colourful subjects with a fixed paper before adding extra saturation.', 'ISO 100 彩色负片配置。先固定相纸比较彩色物体，再决定是否另加饱和度。'],
  kodak_gold_200: ['ISO 200 colour-negative profile. Try Portra Endura or Ektacolor Edge as alternative print materials, not as new film identities.', 'ISO 200 彩色负片配置。可比较 Portra Endura 与 Ektacolor Edge 印相，它们不会把 Gold 变成另一种胶卷。'],
  kodak_ultramax_400: ['ISO 400 colour-negative profile. Compare skin, greens and reds at the same exposure and print balance.', 'ISO 400 彩色负片配置。用相同曝光与印相配光，比较肤色、绿色和红色。'],
  fujifilm_c200: ['ISO 200 colour-negative profile. Crystal Archive Type II is its catalogue print starting point; other compatible colour papers remain available.', 'ISO 200 彩色负片配置。目录默认搭配 Crystal Archive Type II，也可以比较其他兼容的彩色相纸。'],
  fujifilm_pro_400h: ['Professional ISO 400 colour-negative profile. Compare with Crystal Archive Type II; the paper is a separate part of the result.', '专业 ISO 400 彩色负片配置。可配 Crystal Archive Type II；相纸是结果中独立的一环。'],
  fujifilm_xtra_400: ['ISO 400 colour-negative profile. Keep RAW white balance fixed when comparing it with C200 or Pro 400H.', 'ISO 400 彩色负片配置。与 C200、Pro 400H 比较时固定 RAW 白平衡，避免把输入偏移误认为胶片差异。'],
  fujifilm_provia_100f: ['Daylight reversal film. The normal viewing path is a direct film scan, without a negative-to-paper print.', '日光型反转片。正常观看路径为直接扫描胶片，不经过彩色负片的相纸印相。'],
  fujifilm_velvia_100: ['Daylight reversal profile. Compare saturated subjects and highlight transitions directly, without adding a paper stage.', '日光型反转片配置。直接比较高饱和物体及高光过渡，不另叠相纸阶段。'],
  kodak_ektachrome_100: ['ISO 100 reversal profile. A slide is a positive original; its print selector is therefore bypassed in normal use.', 'ISO 100 反转片配置。幻灯片本身为正像，正常使用时跳过相纸选择。'],
  kodak_kodachrome_64: ['Historical ISO 64 reversal profile. This is a bundled simulation, not a promise of currently available processing or exact aged-slide colour.', '历史 ISO 64 反转片配置。软件保留其模拟，不代表现时可冲洗，也不代表某张褪色老幻灯片的颜色。'],
  kodak_tri_x_400: ['ISO 400 silver black-and-white profile. Pair with Multigrade IV RC; monochrome uses its supported single-layer grain path.', 'ISO 400 银盐黑白配置。配 Multigrade IV RC，黑白使用受支持的单层颗粒路径。'],
  kodak_tmax_100: ['ISO 100 black-and-white profile. Compare tonal separation with Tri-X at the same format and silver paper, rather than only judging noise.', 'ISO 100 黑白配置。固定画幅和银盐相纸后与 Tri-X 比较层次，不只看噪点多少。'],
  fujifilm_neopan_acros_100_ii: ['ISO 100 black-and-white profile. Uses the silver-paper route; colour-paper pairing and colour EDR are not this workflow.', 'ISO 100 黑白配置，走银盐相纸路径，不使用彩色相纸搭配或彩色 EDR。'],
  ilford_hp5_plus_400: ['ISO 400 black-and-white profile. Start with Multigrade IV RC and adjust placement before final Post-Dev contrast.', 'ISO 400 黑白配置。先配 Multigrade IV RC 并检查置位，再调最终显影后反差。'],
};
const PAPERS: Record<string, Text> = {
  kodak_portra_endura: ['A colour photographic paper with a low-contrast design for portrait printing. It is a good reference when comparing a scene with soft diffusion.', '低反差取向的彩色摄影相纸，面向人像印相。比较柔光场景时可作为起点，但不保证自动保留所有高光。'],
  kodak_supra_endura: ['Colour paper designed with somewhat more contrast and saturation than Portra Endura. Hold the negative fixed to see what the paper changes.', '原材料比 Portra Endura 略高反差、略高饱和。固定胶卷比较，才能看出相纸本身改变了什么。'],
  kodak_ultra_endura: ['Another bundled colour-paper response. Compare the same negative and balance with Portra/Supra; it is not an HDR repair mode.', '另一种已收录的彩色相纸响应。用同一负片及配光与 Portra／Supra 比较，不把它当成 HDR 修复模式。'],
  kodak_endura_premier: ['A distinct Endura colour-paper profile. Its name does not mean the same material as Portra Endura; compare colour and highlight separation.', '独立的 Endura 彩色相纸配置，不能因名称相近就等同 Portra Endura；注意比较颜色与高光层次。'],
  kodak_ektacolor_edge: ['A distinct photographic colour-paper profile, separate from Endura. Use a fixed negative for comparisons rather than compensating with new RAW edits.', '独立的摄影彩色相纸配置，与 Endura 分开。对照时固定负片，不用重新改 RAW 来抵消相纸差异。'],
  fujifilm_crystal_archive_typeii: ['Silver-halide colour paper for colour prints, designed for vivid colour and clean whites. It is the catalogue starting point for the Fuji colour negatives.', '用于彩色印相的卤化银相纸，设计强调色彩和白色再现。目录中作为富士彩色负片的默认起点。'],
  kodak_2383: ['Motion-picture print film, not photographic paper. Rich blacks and neutral highlights are its design goals; 250D + 2383 is a negative-to-print workflow.', '电影印片，不是摄影相纸。设计强调黑位与中性高光；250D＋2383 表示负片到印片的流程。'],
  kodak_2393: ['Vision Premier motion-picture print film. Its design emphasizes stronger contrast, colour and blacks; compare with 2383 before adding more contrast.', 'Vision Premier 电影印片，设计强调更强反差、色彩与黑位。与 2383 比较后，再决定是否额外增加对比度。'],
  ilford_multigrade_iv_rc: ['Variable-contrast silver black-and-white RC paper. This app uses its current neutral grade setup; it does not expose the full physical darkroom filter system.', '可变反差的银盐黑白 RC 相纸。本应用沿用当前中性级别设置，尚未开放完整暗房滤色片／反差级别系统。'],
};

export const GUIDE_SOURCES = [
  { title: 'Kodak · VISION3 250D / 5207', url: 'https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-250D-5207-7207-technical-information.pdf' },
  { title: 'Kodak · VISION3 50D / 5203', url: 'https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf' },
  { title: 'Kodak · VISION3 200T / 5213', url: 'https://www.kodak.com/en/motion/product/camera-films/200t-5213-7213/' },
  { title: 'Kodak · VISION3 500T / 5219', url: 'https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf' },
  { title: 'Kodak · Portra 400', url: 'https://www.kodakprofessional.com/photographers/film/color/kodak-professional-portra-400-film/516' },
  { title: 'Kodak · Portra / Supra Endura E-4021 (manufacturer PDF, archived copy)', url: 'https://125px.com/docs/paper/kodak/e4021-200909.pdf' },
  { title: 'Kodak · Vision 2383', url: 'https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION-Color-Print-Film-2383-3383-technical-information.pdf' },
  { title: 'Kodak · Vision Premier 2393', url: 'https://www.kodak.com/en/motion/page/awards/' },
  { title: 'Fujifilm · Professional Film Data Guide', url: 'https://asset.fujifilm.com/www/us/files/2020-04/9cdee030ab7fc76bbcfddbcd38650038/ProfessionalFilmDataGuide.pdf' },
  { title: 'Fujifilm · Crystal Archive Type II (manufacturer PDF, archived copy)', url: 'https://www.freestylephoto.com/static/pdf/product_pdf/fujifilm/Fujicolor_Crystal_Archive_RA-_Color_Print_Paper_Type_II-Technical-Specs.pdf' },
  { title: 'Ilford · Multigrade RC papers (includes IV RC)', url: 'https://www.ilfordphoto.com/wp/wp-content/uploads/2021/01/MULTIGRADE-RC-Papers-J20.pdf' },
  { title: 'Tiffen · Diffusion Guide', url: 'https://tiffen.com/pages/diffusion-guide' },
];

export function materialChapters(catalog: StockCatalog): GuideChapter[] {
  const material = (stage: 'filming' | 'printing', descriptions: Record<string, Text>): GuideEntry[] => catalog.stocks.filter(s => s.stage === stage).map(s => ({
    stockId: s.id, meta: materialInfo(s, catalog),
    name: [`${s.name}${FILM_CODES[s.id] ? ` · ${FILM_CODES[s.id]}` : ''}`, `${s.name}${FILM_CODES[s.id] ? ` · ${FILM_CODES[s.id]}` : ''}`],
    text: s.research && s.researchNotes?.length === 2 ? [s.researchNotes[0]!, s.researchNotes[1]!] : descriptions[s.id] ?? studyFor(s, catalog),
  }));
  return [
    { id: 'workflow', title: ['Start with the process', '先理解整条流程'], entries: [
      entry('RAW → film → print → scan → grade', 'RAW → 胶卷 → 印相 → 扫描 → 调色', 'RAW development supplies the input. The film makes a negative; paper or print film makes the positive; scanning turns it into pixels. Post-Dev grades that result.', 'RAW 显影提供输入；胶卷形成负片；摄影相纸或电影印片形成正像；扫描转为像素，显影后再调整结果。'),
      entry('5207 + 2383', '5207 ＋ 2383 是什么', '5207 is the 35 mm code of VISION3 250D, not the name of a film/paper combination. 2383 and 2393 are print films. Shortcuts select these existing materials together.', '5207 是 VISION3 250D 的 35mm 编号，并非胶卷＋相纸组合的名字。2383 和 2393 是电影印片。快捷组合只负责把已有材料一起选好。'),
      entry('What a combination saves', '快捷组合保存什么', 'Film, print material and print/scan/DI stage only. It preserves RAW, exposure, grain, scanner settings, crop and Post-Dev. Save a full preset JSON when sharing all edits.', '只保存胶卷、印相材料及印相／直扫／DI 阶段；保留 RAW、曝光、颗粒、扫描设置、裁剪和显影后调色。需要分享全部编辑时，使用顶部预设 JSON。'),
      entry('Compare fairly', '怎样比较才公平', 'Use the same input, film format and exposure. Disable grain and glare temporarily for numerical comparisons; otherwise random differences can obscure the cause. Undo restores your edit.', '固定输入、画幅和曝光。做像素对照时可在临时配方中关掉颗粒和眩光，避免随机差异干扰；正常创作不必为此关闭效果。'),
    ] },
    { id: 'films', title: ['Film catalogue', '胶卷逐项介绍'], entries: material('filming', FILMS) },
    { id: 'papers', title: ['Paper and motion-picture print film', '相纸与电影印片逐项介绍'], entries: material('printing', PAPERS) },
    { id: 'scanning', title: ['What scanning means here', '这里的“扫描”是什么'], entries: [
      entry('A virtual scanner', '虚拟扫描器', 'This is a stage in the simulation, not a driver for a physical scanner. A softer capture already enters the pipeline with its optical diffusion.', '这是模拟管线中的阶段，不是实体扫描仪驱动。拍摄时柔光镜造成的散射，进入管线前已经存在。'),
      entry('Paper print / direct scan / DI', '相纸印相／直接扫描／数字中间片', 'Paper printing includes the chosen print response. Direct scan skips that print stage while retaining the film. DI exports normalized density codes for a matching workflow, not a normal finished photograph.', '相纸印相包含所选印相材料响应；直接扫描跳过印相，仍保留胶片模拟；数字中间片输出匹配工作流所用的归一化密度编码，不是普通成片。'),
      entry('White / black correction', '扫描白点／黑点校正', 'These switches affect the scan tonal range. Test separately with the same negative; they are not exposure recovery or a switch to remove a diffusion filter.', '这些开关影响扫描的明暗范围。用相同负片分别对照；它们不是曝光恢复，也不是移除柔光镜的开关。'),
      entry('Blur and USM', '模糊与 USM 锐化', 'Blur softens detail. USM emphasizes local edges; radius sets the spatial extent and amount sets strength. Set either USM value to zero to disable it. It cannot recreate clipped texture.', '模糊柔化细节；USM 强调局部边缘，半径决定作用范围，强度决定幅度。半径或强度任一为 0 即关闭锐化；不能重新生成截断的纹理。'),
    ] },
    { id: 'difficult-light', title: ['Diffusion and high-contrast light', '柔光镜与大光比为什么更难'], entries: [
      entry('The diffusion is already in the RAW', '柔光已经写进 RAW', 'An optical diffusion filter spreads bright light into surrounding areas. Film/print response, simulated halation and sharpening can alter its appearance further. This is an interaction to inspect, not proof that every case has one scanner defect.', '光学柔光镜把亮处的光扩散到周围。胶片／印相响应、模拟光晕与锐化会继续改变观感。这些相互作用值得排查，但不能据此断定每张图都存在同一个扫描故障。'),
      entry('Locate the first changed stage', '找到首次出现异常的阶段', 'Compare the embedded camera JPEG, decoded RAW, film output and export separately. A camera JPEG includes camera processing; a DCP can also change the input colour and curve. Neither is an unprocessed reference.', '分别比较机内 JPEG、RAW 源图、胶片输出与导出。机内 JPEG 带有相机处理，DCP 也可能改变输入颜色和曲线，都不能当成完全未处理的参考。'),
      entry('Large light ratios', '大光比', 'Check source clipping first, then scene placement, film exposure and print/output headroom. Lowering Post-Dev highlights cannot recover information already lost upstream.', '先查源数据是否截断，再查场景置位、胶片曝光及印相／输出余量。显影后降低高光，无法恢复上游已经丢失的信息。'),
      entry('A safe comparison order', '对照顺序', 'Keep an original recipe. Compare only RAW/DCP first; then only exposure/placement; then only paper; finally only glare, halation or USM. Do not change measured stock data to hide an input problem.', '保留原配方。先仅比较 RAW／DCP，再仅比较曝光／置位，然后仅换相纸，最后分别比较眩光、光晕和 USM。不要为遮盖输入问题去改材料实测数据。'),
    ] },
  ];
}

export const SETTINGS_CHAPTERS: GuideChapter[] = [
  { id: 'studio', title: ['Workspaces and instant prints', '工作区与拍立得'], entries: [
    entry('Editor and immersive view', '精修和沉浸', 'Click the workspace switch to give the photo more room. The shelf shows film, paper, styles and photos. Both views share the same edit history and canvas. Return to the editor for the full controls.', '点击工作区切换按钮，把更多空间留给照片。底部可浏览胶片、相纸、风格和照片，两种布局共用画布和编辑历史。回到精修可展开全部选项。'),
    entry('Live thumbnails', '实时胶片缩略图', 'Use the shelf to narrow your choice. Select a material and check the full preview at 100% for grain and dark texture. A small thumbnail cannot show those reliably.', '先用底部小样筛选，选定材料后等主画面完成渲染，再放到 100% 检查颗粒和暗处纹理。缩略图主要用于比较色调。'),
    entry('Compare in the lighttable', '在观片台比较', 'Filter your picks first. With at least two matches, pin a reference and browse the other photos. Double-click the detail to inspect a face. Turn on synchronized zoom to compare the same area.', '先筛选需要看的照片。至少保留两张，固定一张参照图后再切换另一张。双击面部放大，开启同步缩放可对照同一位置。'),
    entry('Instax mini and Polaroid T-600', '拍立得的两种图窗', 'Mini uses a portrait opening and T-600 a square one. Drag the image, zoom around the pointer and double-click to reset. Framing and ink are saved separately for each paper. Review final detail after applying.', 'mini 是竖幅图窗，T-600 是方形图窗。拖动移动照片，滚轮以指针为中心缩放，双击重置。两种相纸分别保存取景和笔迹。应用后再检查成片细节。'),
    entry('Border, ink and detail', '边框、手写与细节', 'Write on the border by default. Allow ink over the image only when intended. Hiding the border crops out notes on the margin. Resolution limits detail inside the opening without resizing the final file. The optional T-600 response approximates historical sharpness.', '手写默认落在纸边，需要覆盖照片时再允许写入图窗。关闭边框后，纸边的字会被裁掉。照片分辨率限制图窗内的细节，文件尺寸保持不变。T-600 可选用历史空间响应近似。'),
  ] },
  { id: 'order', title: ['A practical editing order', '先按这个顺序上手'], entries: [
    entry('1 · Input, 2 · materials, 3 · finish', '1 输入 → 2 材料 → 3 成片', 'Import, check the original and RAW white balance; choose a combination; set film exposure and placement; balance the print; refine Post-Dev and crop; inspect the export proof.', '导入后先看原图和 RAW 白平衡；选材料组合；调胶片曝光与置位；印相配光；最后调整显影后、裁剪并检查导出软打样。'),
    entry('Preview / full', '预览／full', 'Preview is the responsive intermediate image; full means the frame has landed at its own resolution. Judge grain and sharpening at 100% after full, not from a small fit-to-window image.', '预览是便于交互的中间图；full 表示已获得原尺寸结果。颗粒和锐化应在 full 后以 100% 检查，不能只凭缩小适屏图判断。'),
  ] },
  { id: 'raw', title: ['RAW input and lens correction', 'RAW 输入与镜头矫正'], entries: [
    entry('RAW temperature / tint / neutral picker', 'RAW 色温／色调／中性灰吸管', 'Temperature is the blue–yellow balance; tint is green–magenta. As Shot uses capture metadata. Pick a genuinely neutral, unclipped area for the neutral picker. Auto WB is a starting suggestion.', '色温控制蓝黄平衡，色调控制绿品红；拍摄时使用元数据。中性灰吸管应取真正中性且未截断的区域；自动白平衡只是建议起点。'),
    entry('RAW exposure / contrast / highlights / shadows / whites / blacks', 'RAW 曝光／对比度／高光／阴影／白色／黑色', 'These shape the source before film. Exposure changes overall level; highlights/shadows target bright/dark ranges; whites/blacks affect the ends. Film auto metering may rebalance an upstream exposure change.', '这些在进入胶片前调整源图。曝光改变整体亮度；高光／阴影针对亮暗区域；白色／黑色调整两端。后续胶片自动测光可能重新平衡上游曝光变化。'),
    entry('Camera curve and DCP', '机内曲线色彩与 DCP', 'Off retains the original input pipeline. On applies a matching DCP before film. DCP means camera colour/curve, not a lens correction or a guaranteed copy of the camera JPEG.', '关闭保留原输入管线；开启在胶片前应用匹配 DCP。DCP 负责相机颜色／曲线，不是镜头矫正，也不保证逐像素复刻机内 JPEG。'),
    entry('Automatic correction / imported LCP', '自动矫正／导入 LCP', 'Automatic matching uses camera/lens metadata. An imported RAW LCP supplies calibration. It can change distortion, colour fringing, falloff and framing, not remove optical diffusion. Confirm the applied status; no match is not successful correction.', '自动匹配依靠相机／镜头元数据；导入的 RAW LCP 提供标定。它可处理畸变、色边、暗角与取景，不能移除柔光镜散射。确认已应用状态；未匹配不等于矫正成功。'),
    entry('RAW decoder', 'RAW 解码器', 'Auto follows the supported decoder path. Explicit LibRaw/candidate selection is for supported cameras and comparison; different decoders may supply different input colours. It is not a film style.', '自动沿受支持的解码路径工作。显式 LibRaw／candidate 用于受支持机型与对照；不同解码器可能提供不同输入颜色，不属于胶片风格。'),
  ] },
  { id: 'camera', title: ['Film exposure and scene placement', '胶片曝光与场景置位'], entries: [
    entry('Adaptive scene fit', '自适应场景', 'Measures this scene and the selected film/print pair. Fit exposure and latitude moves exposure only as needed and fits overflow; Keep exposure retains intentional lighting and fits overflow only. It preserves RAW, material profiles and effects. It does not detect diffusion filters or recover clipped source detail. Repeating the same fit does not stack a fixed preset.', '逐张测量场景与当前胶卷／印相组合。「曝光与宽容度适配」按需要移动曝光并处理溢出；「保持曝光」保留有意的照明，只处理溢出。保留 RAW、材料与效果，不识别柔光镜，也不能恢复源文件已截断的细节。重复执行不会叠加固定数值配方。'),
    entry('Metering and film exposure', '测光方式与胶片曝光', 'Balanced/centre/highlight/shadow/centre-weighted metering choose different scene priorities. Manual disables auto metering. Film exposure changes light reaching the film, so it can change colour and response, unlike simply brightening the final scan.', '平衡、中心、保护高光、保护阴影、中央重点测光，选择不同场景优先级。手动关闭自动测光。胶片曝光改变入射光，会改变材料响应和颜色，不等同于把最终扫描图提亮。'),
    entry('As Shot exposure', '拍摄时曝光', 'The As Shot option restores the captured exposure reference where metadata supports it. It is distinct from the RAW white-balance As Shot option.', '在元数据支持时恢复拍摄曝光参考；与 RAW 白平衡的“拍摄时”是两个不同控制。'),
    entry('Latitude / highlight and shadow pull-back', '宽容度／高光与暗部回拉', 'The latitude display measures the current film/print capacity. Scene placement maps the scene into it before development; pull-back is measured in stops. Refusals or unavailable ranges describe constraints, not a reason to drag beyond them.', '宽容度显示测量当前胶片／印相容量。场景置位在显影前把场景安排进去，回拉单位是曝光档。不可用范围及拒绝原因表达约束，不应强拉越界。'),
    entry('Film format / side / length / response gamma', '胶片画幅／边／边长／响应 Gamma', 'Physical frame size scales grain and optical effects; it is not the file resolution. Optional recalculation after crop changes their scale. Response Gamma is a creative response control; 1 is the unmodified profile, so it is not a repair for a bad decode.', '物理画幅决定颗粒与光学效果尺度，不是文件像素数。裁剪后重算会改变这些尺度。响应 Gamma 是创作控制，1 为原配置响应，不应当作错误解码的修复。'),
    entry('Camera lens blur and vignetting', '相机镜头模糊与暗角', 'Lens blur in micrometres softens the simulated camera image. Vignetting changes edge brightness. Neither replaces a matched optical lens calibration.', '微米单位的镜头模糊柔化模拟相机图像，暗角改变边缘亮度；两者均不能代替匹配的镜头标定。'),
  ] },
  { id: 'effects', title: ['Film effects', '胶片效果'], entries: [
    entry('Overall film strength', '整体胶片强度', '100% keeps the complete film result; lower values blend with the decoded original before Post-Dev. It does not choose a different film or change the measured profile.', '100% 保留完整胶片效果；降低则在显影后调色前与原始显影基底混合，不会改写材料实测配置。'),
    entry('Grain / amount / sublayers', '颗粒／强度／子层颗粒', 'Grain is exposure-dependent film texture, not simply RGB noise. Amount changes its strength. Sublayers use the supported colour-grain structure; monochrome follows the silver-film path. The Standard model remains in use.', '颗粒是随曝光变化的胶片纹理，不只是 RGB 噪点。强度改变幅度；子层颗粒使用彩色层结构，黑白沿用银盐路径；继续使用 Standard 模型。'),
    entry('Density diffusion', '显影密度扩散', 'Controls spatial smoothing of the grain-density field. Zero disables this diffusion. It is not a global scanner blur or a new experimental grain model.', '控制颗粒密度场的空间平滑，0 关闭扩散。它不是全图扫描模糊，也不是新的实验颗粒模型。'),
    entry('Halation / anti-halation / scatter / boost / headroom', '光晕／防光晕层／散射／增强／余量', 'Halation models light spreading around bright areas. The layer and scatter controls change that contribution; boost/headroom affect bright-source assumptions. Headroom is offered for the supported no-layer film. These do not reverse a diffusion filter or recover clipped RAW detail.', '光晕模拟亮处周围的光扩散。防光晕层及散射改变这一贡献，增强／余量影响亮光源估计；余量仅在受支持的无防光晕层胶片上提供。不负责逆转柔光镜或恢复截断 RAW 细节。'),
    entry('DIR couplers', 'DIR 耦合剂', 'Changes the modelled interaction of dye layers, affecting colour and local response. Keep the default for a material comparison; it is not a generic saturation knob.', '改变模型中染料层的相互作用，影响颜色和局部响应。比较材料时先保留默认，不当作普通饱和度旋钮。'),
    entry('Glare and Print Effects', '眩光与相纸效果', 'Glare adds a veiling contribution in the print/scan process. It needs Print Effects and its own switch. With an optical diffusion capture, compare it separately from halation and sharpening.', '眩光在印相／扫描过程中添加遮蔽性光贡献，需要相纸效果及自身开关。柔光镜照片应把它与光晕、锐化分别对照。'),
  ] },
  { id: 'print', title: ['Print, scanner and enlarger', '印相、扫描与放大机'], entries: [
    entry('Print material / direct scan / DI', '印相材料／直接扫描／数字中间片', 'Paper determines the print response; direct film scan skips paper; DI is for density-based interchange. Reversal films normally scan directly. Silver films pair with silver paper.', '相纸决定印相响应；直扫跳过相纸；DI 用于密度编码交换。反转片通常直接扫描，银盐黑白胶片配银盐相纸。'),
    entry('Scanner white / black / blur / USM', '扫描白点／黑点／模糊／锐化', 'White/black corrections change the scan tonal range. Scanner blur softens; USM radius and amount emphasize edges. Radius or amount zero disables USM. Assess at full resolution, one control at a time.', '白黑点校正影响扫描明暗范围；扫描模糊柔化；USM 半径和强度强调边缘，任一为 0 关闭 USM。等待 full，在原尺寸逐项判断。'),
    entry('Enlarger lens blur / brightness / Y / M / preflash', '放大机模糊／亮度／黄／品红／预曝光', 'Enlarger blur is a separate optical stage. Brightness changes print exposure; yellow and magenta filters balance print colour, and Solve estimates that balance. Preflash adds a print-stage exposure contribution; it is not RAW shadow recovery.', '放大机模糊属于另一光学阶段。亮度改变印相曝光；黄、品红滤色片用于配光，配光按钮估计平衡。预曝光在印相阶段增加曝光贡献，不是 RAW 阴影恢复。'),
    entry('EDR', '扩展动态范围 EDR', 'Extends the supported print output headroom and changes the actual image, including exports. It is not the monitor HDR switch and does not restore missing source information. Some output paths, including silver paper, do not support it.', '扩展受支持的印相输出余量，会改变实际图像和导出；不是显示器 HDR 开关，也不能恢复缺失源信息。银盐相纸等路径不支持。'),
  ] },
  { id: 'post', title: ['Post-Dev tone and colour', '显影后的明暗与色彩'], entries: [
    entry('WB / exposure / contrast / brightness / saturation', '白平衡／曝光／对比度／亮度／饱和度', 'These grade the scan. WB shifts its colour; exposure/brightness alter level with their respective response; contrast changes separation and saturation changes colour intensity. They do not re-expose the negative.', '这些调整扫描结果。白平衡偏移颜色；曝光、亮度按各自响应改变明暗；对比度改变层次分离；饱和度改变色彩浓度。不会重新曝光负片。'),
    entry('Highlights / shadows / black / white points', '高光／阴影／黑场／白场', 'Target ranges or the ends of the finished scan. Use modest adjustments and check clipping in the export space; making a white area darker does not necessarily reveal recovered detail.', '针对成片的亮暗区域或两端。小幅调整并检查导出色域中的截断；白块变灰，不代表细节已恢复。'),
    entry('Curves / RGB / luminance / channels', '曲线／RGB／明度／单通道', 'Curve points map input tone to output tone. RGB changes composite response; luminance targets tone; single channels also change colour balance. Auto curve is a suggested starting point, not a measured film replacement.', '曲线把输入明暗映射到输出明暗。RGB 改变综合响应，明度针对明暗，单通道同时改变颜色平衡。自动曲线是建议起点，不是替换胶片实测曲线。'),
    entry('Colour balance / HSL', '色彩平衡／HSL', 'Colour balance tints master, shadow, midtone or highlight ranges. HSL targets overlapping colour bands: hue rotates colour, saturation changes intensity and luminance changes brightness. RAW HSL acts earlier than Post-Dev HSL.', '色彩平衡分别作用于整体、阴影、中间调和高光。HSL 针对平滑重叠色带：色相旋转颜色，饱和度改变浓度，明亮度改变亮度。RAW HSL 的作用位置早于显影后 HSL。'),
    entry('Texture / clarity', '纹理／清晰度', 'Texture changes finer detail contrast; clarity affects broader local contrast. Negative values soften, but do not reproduce all optical diffusion. Strong positive values can harden a soft-filter capture.', '纹理改变较细的细节反差，清晰度影响更大尺度的局部反差。负值可柔化，但不能完整模拟光学扩散；强正值可能让柔光镜照片显硬。'),
  ] },
  { id: 'composition', title: ['Masks, crop, film edge and date back', '蒙版、裁剪、片边与日期后背'], entries: [
    entry('Instant paper / To-sign / handwritten date', '拍立得相纸／To 签／手写日期', 'Instant studies use their own fixed paper and image window, without stretching the photograph. Open Image composition to drag, zoom, rotate or mirror the source inside the fixed paper window; optionally reframe from the whole source. Gestures use a local preview and Save is one undo step. Open the writing page for fine, paint or chisel tips in gold, silver and black. Write on the white margin by default, or explicitly allow image signing. Save creates one undo step; Cancel changes nothing. Ink is per photo and included in proof/export. Metallic ink is a fixed-light approximation, not angle-dependent real reflection.', '即时成像研究使用专用纸幅和图窗，不拉伸照片。“画面取景”可拖动、缩放、旋转或镜像图窗内的照片，也可从整张源图重新取景。拖动使用本地预览，保存为一个撤销步骤。打开手写页可选细字、油漆笔或斜头，以及金／银／黑三色。默认只写白边，也可主动允许画面签绘；保存为一个撤销步骤，取消不改照片。笔迹按照片保存，包含在软打样和导出内。金银墨水为固定光照近似，不能模拟随角度变化的实物反射。'),
    entry('Brush / linear / radial mask', '画笔／线性／圆形蒙版', 'Restrict supported Post-Dev changes to a selected area. Feather controls the transition; mask preview shows coverage. A local mask does not change the measured film or the optical lens profile.', '把受支持的显影后调整限定在选区内。羽化控制过渡，蒙版预览显示覆盖。局部蒙版不改材料实测数据或镜头标定。'),
    entry('Crop / ratio / straighten / rotate / flip', '裁剪／比例／拉直／旋转／翻转', 'These set composition. Reset Crop does not reset colour. Film-edge workflows may change the negative framing too, so check the final proof after enabling an edge.', '这些决定构图；重置裁剪不重置颜色。片边工作流还可能改变负片取景，开启片边后要复查最终软打样。'),
    entry('Edge format / follow crop / body / advance / fog / leaks', '片边画幅／跟随裁剪／机身／过片／灰雾／漏光', 'Format selects the physical gate layout. Follow Crop preserves the chosen composition and adds an edge outside it. Body/advance vary seeded markings; fog/leaks are visible output effects. They are not actual camera metadata.', '画幅选择物理片窗布局；跟随裁剪保留已选构图并向外生成片边。机身／过片改变固定种子的标记，灰雾／漏光是可见输出效果，不是原相机元数据。'),
    entry('Date back / text / position / size / brightness', '日期后背／文字／位置／大小／亮度', 'Prints a date or custom text into the image. Position and size control placement; brightness is the imprint exposure. Check text and date before export because these become pixels.', '把日期或自定义文字印到图像中；位置、大小决定布局，亮度决定印字曝光。导出前核对内容，因为这些会成为图像像素。'),
    entry('Half-frame pair', '双图拼接／半格', 'Places two sources in one film frame. Source-level edits and shared film edits are separate; choose the film layer to change a shared material combination. Fill both frames before export.', '把两张源图放入同一胶片画幅。源图编辑与共享胶片编辑分开；切到胶片层后更换共享材料组合。导出前填满两格。'),
  ] },
  { id: 'workspace', title: ['Library, presets and export', '图库、预设与导出'], entries: [
    entry('Instant paper on the lighttable', '观片台中的拍立得相纸', 'Instant photographs are opaque complete paper objects, including their handwritten margins. Their separate front light defaults to neutral 100%; turning the transmission lamp off does not darken them. The loupe follows the same light. Table lighting and placement do not change exports.', '拍立得以完整不透光相纸显示，包含白边手写。独立正面光默认中性 100%；关掉透射台灯不会让相纸变暗，放大镜遵循相同照明。台面光照与摆放不改导出。'),
    entry('Library / lighttable / marks / clipboard', '图库／观片台／标记／设置剪贴板', 'Library organizes photographs; lighttable helps compare them. Table lighting/layout changes the viewing environment, not file pixels. Clipboard groups control which settings are copied or synchronized.', '图库管理照片，观片台辅助对照。台灯与摆放改变观看环境，不改文件像素。剪贴板分组决定复制或同步哪些设置。'),
    entry('Recipe JSON / paper LUT', '配方 JSON／相纸 LUT', 'A full recipe restores edits in Spektra. A paper LUT contains the paper conversion, requiring matching normalized negative-density input elsewhere; it is not a general-purpose final-look LUT for arbitrary JPEGs.', '完整配方可在 Spektra 恢复编辑。相纸 LUT 只含相纸转换，其他软件需提供匹配的归一化负片密度输入；不是随意套 JPEG 的最终风格 LUT。'),
    entry('Format / depth / gamut / size / proof', '格式／位深／色域／尺寸／软打样', 'JPEG is a finished compressed image; 16-bit TIFF/PNG retain more precision for editing. Choose the destination gamut deliberately. Check the proof at the requested file size; preview gamut does not choose the export gamut.', 'JPEG 用于压缩成片；16 位 TIFF／PNG 为后续编辑保留更多精度。按用途选择导出色域，并在目标文件尺寸检查软打样。预览色域不会代替导出色域设置。'),
    entry('Original / compare / undo', '原图／前后对比／撤销', 'Original shows the decoded source; the film bypass mode can still include permitted Post-Dev edits. Compare inspects stages; Ctrl+Z restores a whole combination. Opening this tutorial never edits your photograph.', '原图显示解码源；不应用胶片模式仍可包含允许的显影后编辑。前后对比用于检查阶段，Ctrl+Z 可撤销整套组合。打开教程不会修改照片。'),
  ] },
  { id: 'preferences', title: ['Application settings', '应用设置'], entries: [
    entry('Language / scale / panels / preview edge', '语言／缩放／侧栏／预览长边', 'Language and scale change the interface. Panel widths change layout. Preview long edge balances interactive cost and detail; the final full-resolution render/export remains its own path.', '语言、缩放和侧栏宽度改变界面。预览长边平衡交互开销与细节，最终原尺寸渲染／导出另走对应路径。'),
    entry('Recalculate after crop / DI blue compensation', '裁剪后重算／DI 蓝色补偿', 'Recalculation changes the physical effect scale after cropping. DI blue compensation belongs to the DI workflow. Keep these fixed during a material comparison.', '裁剪后重算会改变物理效果尺度；DI 蓝色补偿用于数字中间片流程。材料比较时应固定这些设置。'),
    entry('Memory / cache / diagnostics / agents', '内存／缓存／诊断／AI 助手', 'Cache stores reusable previews; clearing it costs a re-render, not saved edits. Diagnostics record failures/timings. Agent access enables local tools under its own settings; viewing this tutorial enables no tools or uploads.', '缓存存储可复用预览，清理会增加重算，不删除已存编辑。诊断记录错误与计时；AI 助手设置管理本地工具访问。阅读教程不会启用工具或上传。'),
  ] },
];

const shortcut = (keys: string, en: string, zh: string): GuideEntry =>
  ({ keys: keys.split(' '), name: [en, zh], text: ['', ''] });

export const SHORTCUT_CHAPTERS: GuideChapter[] = [
  { id: 'editor-files', title: ['Editor · files and edits', '精修与沉浸 · 文件和编辑'], entries: [
    shortcut('Ctrl+O', 'Open photos', '打开照片'),
    shortcut('Ctrl+Shift+O', 'Open a folder', '打开文件夹'),
    shortcut('Ctrl+A', 'Select all frames in the strip', '全选胶片条中的照片'),
    shortcut('Ctrl+J', 'Make a half-frame pair from the first two selected photos', '按胶片条顺序用选中的前两张双图拼接，第二张可稍后添加'),
    shortcut('Ctrl+Shift+C', 'Copy settings', '复制调整设置'),
    shortcut('Ctrl+Shift+V', 'Paste settings', '粘贴调整设置'),
    shortcut('Ctrl+Z', 'Undo an edit', '撤销编辑'),
    shortcut('Ctrl+Shift+Z Ctrl+Y', 'Redo an edit', '重做编辑'),
    shortcut('Ctrl+E', 'Open export', '打开导出窗口'),
    shortcut('Ctrl+,', 'Open settings', '打开设置'),
    shortcut('Ctrl+Alt+R', 'Restart the render host', '重新启动渲染引擎'),
    shortcut('Ctrl+Q', 'Close the application window', '关闭应用窗口'),
  ] },
  { id: 'editor-view', title: ['Editor · workspace and tools', '精修与沉浸 · 工作区和工具'], entries: [
    shortcut('Tab', 'Switch workspaces with a photo open and focus on the canvas', '打开单张照片，在画布上切换精修与沉浸。控件内仍用 Tab 移动焦点'),
    shortcut('Ctrl+B', 'Toggle both rails or the immersive inspector', '精修时收放两侧面板，沉浸时开关调整面板'),
    shortcut('Ctrl+Shift+F', 'Toggle the strip or switch between photos and film', '精修时收放胶片条，沉浸时切换照片与胶片'),
    shortcut('Space', 'Hold to see the original, release to return', '按住空格看原图，松开返回'),
    shortcut('Y', 'Toggle the split comparison when available', '切换原图与成片分屏对比，部分构图模式不支持'),
    shortcut('Ctrl+Shift+B', 'Toggle post-development adjustments', '启用或停用显影后调整'),
    shortcut('V', 'Select tool', '切换到选择工具'),
    shortcut('H', 'Hand tool for panning', '使用抓手平移画布'),
    shortcut('C', 'Enter or leave crop', '进入或退出裁剪'),
    shortcut('Ctrl+Alt+[ Ctrl+Alt+]', 'Rotate left or right by a quarter turn', '向左或向右旋转 90°'),
    shortcut('J', 'Toggle clipping warnings', '开关高光与阴影溢出提示'),
    shortcut('Ctrl++ Ctrl+=', 'Zoom in', '放大画面'),
    shortcut('Ctrl+-', 'Zoom out', '缩小画面'),
    shortcut('Ctrl+0 ,', 'Fit to window', '适应窗口'),
    shortcut('.', 'View at 100%', '以 100% 查看细节'),
    shortcut('ArrowLeft ArrowRight', 'Previous or next photo', '上一张或下一张照片'),
    shortcut('P X U', 'Keep, reject or clear a mark, respectively', '依次为保留、淘汰、清除标记'),
    shortcut('F11', 'Toggle full screen', '切换全屏'),
    shortcut('Escape', 'Leave the current tool, drawer or immersive view', '依次退出当前工具、抽屉或沉浸视图'),
  ] },
  { id: 'shelf', title: ['Immersive · focused preview tiles', '沉浸 · 小样获得焦点时'], entries: [
    shortcut('ArrowLeft ArrowRight', 'Move focus across previews without changing the photo', '左右移动焦点，浏览小样，不切换照片'),
    shortcut('Home End', 'Jump to the first or last preview', '移到第一个或最后一个小样'),
    shortcut('Enter Space', 'Apply the focused preview', '应用当前小样'),
  ] },
  { id: 'review', title: ['Lighttable · review and compare', '观片台 · 浏览与比较'], entries: [
    shortcut('D', 'Open the film desk', '切到胶片桌面'),
    shortcut('G', 'Contact sheet', '切到网格浏览'),
    shortcut('E', 'Single photo', '切到单张浏览'),
    shortcut('C', 'Compare two visible photos', '双图比较，需要筛选后至少两张'),
    shortcut('R', 'Film roll', '切到胶卷浏览'),
    shortcut('ArrowLeft ArrowRight', 'Move through filtered photos, skipping the pinned reference', '在筛选结果中前后切换，跳过固定的对照图'),
    shortcut('P X U', 'Keep, reject or unmark the active photo', '保留、淘汰或清除当前照片的标记'),
    shortcut('Ctrl+Z', 'Undo a mark, or an album change in the library', '撤销标记，在图库页撤销相册操作'),
    shortcut('Ctrl+Shift+Z Ctrl+Y', 'Redo a mark or album change', '重做标记或相册操作'),
    shortcut('V', 'Toggle the desk loupe', '在胶片桌面开关放大镜'),
    shortcut('L', 'Toggle the desk lamp', '在胶片桌面开关灯箱'),
    shortcut('+ = -', 'Zoom on the desk, single photo or comparison', '在桌面、单张或比较中放大和缩小'),
    shortcut('0', 'Fit the desk or reset both views', '桌面自动适配，单张和双图恢复适应窗口'),
    shortcut('I', 'Hide or show review controls', '切换观片台沉浸显示'),
    shortcut('Space', 'Show review controls', '恢复观片台操作栏'),
    shortcut('F11', 'Toggle full screen', '切换全屏'),
    shortcut('Escape', 'Close the loupe, leave immersive view, then close the lighttable', '依次收起放大镜、退出沉浸、关闭观片台'),
    shortcut('Ctrl+Q', 'Close the application window', '关闭应用窗口'),
  ] },
  { id: 'instant', title: ['Instant paper · framing and ink', '拍立得 · 相纸取景和手写'], entries: [
    shortcut('ArrowLeft ArrowRight ArrowUp ArrowDown', 'Focus the image to nudge it by 1% of the opening', '聚焦取景画面后，按方向键移动成像窗宽或高的 1%'),
    shortcut('Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown', 'Nudge by 4% of the opening', '按住 Shift 再按方向键，每次移动 4%'),
    shortcut('Ctrl+Z', 'Undo a framing move or pen stroke in this dialog', '撤销本次取景操作或上一笔手写'),
    shortcut('Ctrl+Shift+Z Ctrl+Y', 'Redo that move or stroke', '重做取景或手写操作'),
    shortcut('Escape', 'Close without applying', '关闭窗口并放弃本次未应用的修改'),
  ] },
];

export function searchChapters(chapters: GuideChapter[], query: string): GuideChapter[] {
  const normal = (s: string) => s.toLowerCase().replace(/\s*\+\s*/g, '+');
  const needle = normal(query.trim());
  if (!needle) return chapters;
  const alias: Record<string, string> = { '↑': 'arrowup', '↓': 'arrowdown', '←': 'arrowleft', '→': 'arrowright', esc: 'escape', '空格': 'space' };
  const key = Object.hasOwn(alias, needle) ? alias[needle] : needle;
  const exactKey = chapters.some(c => c.entries.some(e => e.keys?.some(k => normal(k) === key)));
  return chapters.map(c => ({ ...c, entries: c.entries.filter(e => {
    if (exactKey) return e.keys?.some(k => normal(k) === key);
    return [...c.title, ...e.name, ...e.text, ...(e.meta ?? []), ...(e.keys ?? []), e.stockId ?? '']
      .some(v => normal(v).includes(needle));
  }) })).filter(c => c.entries.length);
}
