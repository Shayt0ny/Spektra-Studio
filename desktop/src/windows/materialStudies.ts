import type { Stock, StockCatalog } from '@shared/stocks';
import { instantKind, INSTANT_PAPERS } from '@shared/instantPaper';
import type { Text } from './tutorialContent';

// Viewing exercises for related catalogue entries. Avoid inferring film speed,
// colour response or grain from the filenames of historical profiles.
type Study = [first: string, second: string, english: string, chinese: string];
const studies: Study[] = [
  ['fujifilm_200','fujifilm_400','Try a sunny street with both white walls and open shade. Check the wall in each light.','用晴天街边的白墙做参照，分别观察阳光和背阴两侧的颜色。'],
  ['fujifilm_64t_type_ii','kodak_ektachrome_64t','Keep white balance fixed on a warm interior. Compare wood, lampshades and the window light.','固定室内白平衡，比较木饰、灯罩和窗外日光的冷暖关系。'],
  ['fujifilm_astia_100f','fujifilm_sensia_100','Use a backlit portrait. Look for separation between flushed cheeks, lips and the neutral background.','用逆光人像观察脸颊红晕、唇色与中性背景的区分。'],
  ['fujifilm_eterna_250','fujifilm_eterna_250d','Use one film print and one white balance. Watch skin near a window and the colour of interior shadows.','固定印片和白平衡，比较近窗肤色与室内阴影的颜色。'],
  ['fujifilm_eterna_400','fujifilm_eterna_500','Choose a night exterior with street lamps. Check how the lit face separates from a dark coat.','选有路灯的夜景人像，观察亮侧脸颊和深色外套的分离。'],
  ['fujifilm_eterna_vivid_160','fujifilm_f_64d','Use a daylight exterior with red fabric and leaves. Inspect texture inside the brightest colours.','选有红衣和树叶的日光外景，检查鲜艳区域里的布纹和叶脉。'],
  ['fujifilm_neopan_1600','fujifilm_neopan_400','Inspect a dim interior at 100%. Compare shadow tones first with grain off, then restore grain.','在 100% 下看昏暗室内，先关闭颗粒比较阴影层次，再打开看纹理。'],
  ['fujifilm_nexia_400','fujifilm_nexia_800','Try evening street lights. Check the distance between dark pavement and reflected shop signs.','观察傍晚街头的暗路面，比较招牌倒影和周围地面的明暗差。'],
  ['fujifilm_nexia_a200','fujifilm_superia_200','Compare a clear sky against white buildings. Inspect the blue gradient close to the horizon.','用蓝天白楼的旅行照，检查地平线附近浅蓝渐变是否连续。'],
  ['fujifilm_npl_160','kodak_portra_100t','Compare a warm-lit face with a neutral prop. Leave the RAW temperature unchanged.','在暖灯人像里放一件中性道具，固定 RAW 色温，观察肤色与道具的偏色。'],
  ['fujifilm_pro_160c','fujifilm_pro_160s','Start with a white shirt and a shaded face. Compare the cheek highlight and collar folds.','用白衬衣人像比较面颊亮部的过渡和衣领褶皱的层次。'],
  ['fujifilm_pro_800z','kodak_portra_800','Use a dusk portrait with practical lights. Hold the paper constant and check skin in the shadows.','选有环境灯的黄昏人像，固定相纸，观察脸部背光一侧的肤色。'],
  ['fujifilm_provia_400f','fujifilm_sensia_400','Compare blue water and sunlit clouds. Watch the transition to white along cloud edges.','用蓝色水面和日照云层，观察云边从浅蓝到白色的过渡。'],
  ['fujifilm_reala_500d','kodak_vision2_250d','Use the same print for a daylight wide shot. Compare brick reds with distant haze.','日光远景用同一印片，比较近处砖红和远处薄雾的色彩层次。'],
  ['fujifilm_sensia_200','kodak_elite_chrome_200','Choose overcast light. Compare a grey road, grass and white highlights without extra grading.','选阴天的灰路、草地和白色亮部，先停用显影后调色再比较。'],
  ['fujifilm_superia_100','fujifilm_superia_reala','Look at a garden portrait. Compare yellow-green foliage against the skin and white clothing.','观察花园人像里黄绿树叶与肤色、白衣之间的关系。'],
  ['fujifilm_superia_1600','fujifilm_superia_xtra_800','Check a dim café at 100%. Compare the dark wall, warm light pool and nearby fine texture.','在 100% 下查看暗咖啡馆的墙面、暖色光斑与旁边的细纹。'],
  ['fujifilm_true_definition_400','kodak_high_definition_400','Hold sharpening constant and compare hair against a bright sky with fabric in softer light.','固定锐化，比较亮天空前的发丝与柔光下的衣料纹理。'],
  ['fujifilm_velvia_100f','fujifilm_velvia_50','Look at sunset reds and dense foliage. Check for clipped channels before increasing saturation.','先看夕阳红色和浓密树叶，打开溢出提示，再决定是否增加饱和度。'],
  ['ilford_delta_100','ilford_delta_400','Compare the greys of a stone façade, then look at window frames at 100%. Keep the same silver paper.','固定黑白相纸，先看石墙的中灰过渡，再放到 100% 看窗框边缘。'],
  ['ilford_delta_3200','kodak_tmax_p3200','Use a night portrait. Check the darkest hair against the background with identical grain settings.','夜景人像固定颗粒设置，观察发梢能否从背景里分离。'],
  ['ilford_fp4_plus_125','kodak_plus_x_125','Look for intermediate greys on a face lit from the side. Compare cheek and eye socket together.','侧光人像重点看面颊到眼窝之间连续的灰阶。'],
  ['ilford_ortho_plus_80','ilford_sfx_200','Use a colour input containing red fabric and foliage. Compare how both become grey before adding filters.','用有红布和绿叶的彩色原图，关闭附加滤镜，比较两种颜色各自转换后的灰度。'],
  ['ilford_pan_f_plus_50','kodak_tmax_100','Try hard daylight on white plaster. Check surface relief alongside the darkest shadows.','强日光下比较白色石膏表面的起伏和最暗阴影。'],
  ['ilford_xp2_super_400','kodak_tmax_400','Use the same monochrome paper. Compare silver highlights and middle greys on a rainy street.','固定黑白相纸，比较雨天街道的银亮反光和路面中灰。'],
  ['kodak_double_x_5222','kodak_tri_x_400','Use a side-lit portrait and the same silver paper. Check the shadow cheek and bright catchlight together.','侧光肖像配同一张黑白相纸，兼看脸颊暗面和明亮眼神光。'],
  ['kodak_ektachrome_100_plus','kodak_ektachrome_e100g','Compare a neutral building beside a red sign. Check the colour of the whites and separation in the sign.','用红招牌旁的中性建筑，观察白墙色偏和招牌内的红色层次。'],
  ['kodak_ektachrome_100d_7294','kodak_ektachrome_100','Compare the two positive profiles on sunlit skin and sky. Inspect white clothing before grading.','用日光下的人像和天空比较两款反转配置，调色前先检查白衣细节。'],
  ['kodak_ektachrome_160t','kodak_ektachrome_320t','Use a stage scene. Keep white balance fixed and compare lit faces with the curtain behind.','舞台照片固定白平衡，比较追光下的肤色和背后幕布。'],
  ['kodak_ektachrome_400x','kodak_elite_chrome_400','Use a shaded street. Compare cool shadows with the colour of sunlit storefronts.','背阴街道里，对照冷色暗面和被阳光照亮的店面。'],
  ['kodak_ektachrome_64','kodak_kodachrome_25','Look at clouds against a deep sky. Check texture in white clouds and the hue of distant hills.','选深蓝天空里的云层，观察白云纹理和远山色相。'],
  ['kodak_ektachrome_e100_2','kodak_ektachrome_e100vs','Use saturated flowers next to a grey path. Compare petal detail at the same exposure.','选灰色小径旁的鲜花，固定曝光，观察高饱和花瓣的纹理。'],
  ['kodak_ektachrome_e200','kodak_kodachrome_200','Compare a street portrait with red brick and blue shade. Match the input exposure first.','先固定输入曝光，再比较红砖和蓝色阴影中的街头人像。'],
  ['kodak_ektachrome_p1600','kodak_ektachrome_400x','Try a lit performer against a black stage. Watch the first visible tones above black.','用黑色舞台和受光人物，观察黑位以上刚刚显现的层次。'],
  ['kodak_ektapress_pj100','kodak_ektapress_pj800','Compare lettering and faces in a street scene. Check flat areas at 100% with the same sharpening.','街拍同时看文字与人脸，固定锐化后在 100% 下查看平坦区域。'],
  ['kodak_elite_chrome_extra_color_100','kodak_ektachrome_e100vs','Compare reds and blues in painted signs. Check for channel clipping before adding contrast.','比较彩绘招牌里的红蓝色，增加反差前检查单通道溢出。'],
  ['kodak_high_definition_200','kodak_royal_gold_200','Compare a landscape with fine branches and still water. Leave scan sharpening fixed.','风景里同时观察细枝和静水，固定扫描锐化再对照。'],
  ['kodak_portra_160nc','kodak_portra_160vc','Compare a soft studio portrait. Check blush, lipstick and the neutral backdrop at equal exposure.','柔光棚拍固定曝光，对照腮红、唇色和中性背景。'],
  ['kodak_portra_400nc','kodak_portra_400vc','Use the same paper for a backlit portrait. Compare shadow skin and the colour of sunlit hair.','逆光人像固定相纸，比较暗面肤色和被阳光照亮的发丝。'],
  ['kodak_pro_100','kodak_pro_400mc','Try a daylight group photo. Compare several skin tones and the brightest white fabric.','用日光合影比较不同肤色和最亮的白色布料。'],
  ['kodak_pro_image_100','kodak_profoto_100','Compare a face in open shade with greenery behind it. Inspect skin near the green reflection.','树荫人像重点看绿叶反光附近的肤色和背景的分离。'],
  ['kodak_royal_gold_100','kodak_royal_gold_400','Look at low sunlight on a building and the blue sky. Keep the print material unchanged.','固定印相材料，比较低角度阳光下的建筑和蓝天。'],
  ['kodak_royal_supra_200','kodak_royal_supra_400','Compare a cloudy exterior. Inspect colour in concrete shadows and texture in bright roofs.','阴天外景兼看水泥墙阴影的颜色和明亮屋顶的纹理。'],
  ['kodak_supra_200','kodak_supra_400','Check a colourful market under mixed light. Compare greens against the red fruit beside them.','混合光市集里，观察蔬菜的绿色与旁边果物红色的区分。'],
  ['kodak_ultra_color_100uc','kodak_ultra_color_400uc','Try painted walls and a face in the same frame. Compare vivid colour and skin together.','让彩色墙面与人物同框，比较鲜艳色块和肤色能否同时保留层次。'],
  ['kodak_vericolor_iii','kodak_portra_160','Compare a formal portrait. Look for separation between a white collar, skin and a dark jacket.','正式肖像里比较白领口、脸部和深色外套之间的层次。'],
  ['kodak_vision2_100t','kodak_vision2_200t','Keep the same print film for a warm interior. Check the brightest lamps and wood tones.','暖光内景固定电影印片，比较最亮的灯具和木饰色调。'],
  ['kodak_vision2_500t','kodak_vision2_expression_500t','Compare a night close-up. Check face contrast, then the darkest texture behind the subject.','夜景特写先看面部反差，再看人物身后最暗处的纹理。'],
  ['kodak_vision2_50d','kodak_vision3_50d','Match print stock and exposure. Compare bright pavement and open shade on a clear day.','固定印片和曝光，在晴天比较明亮路面与背阴处。'],
  ['kodak_vision_200t','kodak_vision_320t','Try a warm interior with daylight at the door. Hold the RAW white balance and print film fixed.','用门外透入日光的暖灯内景，固定 RAW 白平衡与印片，对照室内外色彩。'],
  ['kodak_vision_250d','kodak_vision2_250d','Use the same print and daylight scene. Compare bright façades with detail beneath awnings.','同一日光场景固定印片，对照受光立面与遮阳篷下的细节。'],
  ['kodak_vision_500t','kodak_vision_500t_5263','Compare these named variants under one practical light. Check lit skin and the shadow transition.','这两个同名变体可用单盏灯对照，观察受光皮肤向暗部的过渡。'],
  ['kodak_vision_800t','kodak_vision_500t','Compare a night street with small bright lights. Inspect the darkest pavement and nearby reflections.','选择有零星灯光的夜街，查看最暗路面和附近倒影。'],
];

const byId = new Map<string, [string, string, string]>();
for (const [a, b, en, zh] of studies) byId.set(a, [b, en, zh]);
for (const [a, b, en, zh] of studies) if (!byId.has(b)) byId.set(b, [a, en, zh]);

export function studyFor(stock: Stock, catalog: StockCatalog): Text {
  const study = byId.get(stock.id);
  const peer = study && catalog.stock(study[0]);
  if (!study || !peer) return [`Compare ${stock.name} at a fixed exposure.`, `固定曝光后对照 ${stock.name}。`];
  return [`Compare with ${peer.name}. ${study[1]}`, `可与 ${peer.name} 对照。${study[2]}`];
}

export function materialInfo(s: Stock, catalog: StockCatalog): Text {
  const kind = instantKind(s.id);
  const p = kind && INSTANT_PAPERS[kind];
  const print = s.stage === 'printing';
  const positive = s.type === 'positive';
  const label: Text = p ? ['Instant paper', '拍立得相纸'] : print
    ? s.use === 'cine' ? ['Print film', '电影印片'] : s.monochrome ? ['Silver paper', '黑白相纸'] : ['Colour paper', '彩色相纸']
    : s.monochrome ? ['Black & white', '黑白胶片'] : positive ? ['Reversal', '反转片']
      : s.use === 'cine' || /^(kodak_vision|fujifilm_(eterna|reala_500d|f_64d))/.test(s.id)
        ? ['Motion-picture negative', '电影负片'] : ['Colour negative', '彩色负片'];
  const paper = !print && !positive && !p && s.targetPrint && catalog.canPrint(s.id, s.targetPrint) && catalog.stock(s.targetPrint);
  const extra = p ? `${p.imageWidth} × ${p.imageHeight} mm` : s.formats?.join(' / ');
  return [
    [s.research && 'Research', label[0], extra, paper && paper.name].filter(Boolean).join(' · '),
    [s.research && '研究配置', label[1], extra, paper && paper.name].filter(Boolean).join(' · '),
  ];
}
