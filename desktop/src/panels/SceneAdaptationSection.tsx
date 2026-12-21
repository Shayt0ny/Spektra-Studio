import {HelpNote} from '../controls/HelpBubble';
import { PillMenu, Section } from '../controls/controls';
import { tz } from '../i18n';
import { adaptScene, canAdaptScene, useSession } from '../state/session';
import type { SceneAdaptationMode } from '@shared/sceneAdaptation';
import { settingsStore, useSettings } from '../state/settings';
import { divereActive } from '@shared/params';

export function SceneAdaptationSection() {
  const mode = useSettings(s => s.sceneAdaptationPolicy);
  const ready = useSession(() => canAdaptScene()), result = useSession(s => s.sceneAdaptation);
  const scan = useSession(s => s.gate.divere5219 && divereActive(s.sidecar.params));
  if (scan) return <Section id="sceneAdaptation" title={tz('Adaptive scene fit', '自适应场景')}><HelpNote>{tz('Film/print latitude fitting is unavailable for this experimental scan output.', '此试验扫描输出尚不支持胶片／印片宽容度适配。')}</HelpNote></Section>;
  return <Section id="sceneAdaptation" title={tz('Adaptive scene fit', '自适应场景')}>
    <HelpNote>{tz('Fits the current scene to the selected film/print latitude. Each photo is measured separately; no fixed exposure recipe is copied.', '按当前胶卷／印相宽容度逐张测量适配，不复制固定曝光数值。')}</HelpNote>
    <PillMenu label={tz('Policy', '适配策略')} value={mode} disabled={result.busy} onChange={value => settingsStore.getState().set('sceneAdaptationPolicy', value as SceneAdaptationMode)} options={[
      { value: 'fit', label: tz('Fit exposure and latitude', '曝光与宽容度适配') },
      { value: 'keep_exposure', label: tz('Keep exposure, fit overflow', '保持曝光，仅适配溢出') },
    ]} testId="scene-adaptation-mode" />
    <button type="button" className="btn" style={{ width: '100%' }} data-testid="adapt-scene" disabled={!ready} onClick={() => void adaptScene(mode)}>
      {result.busy ? tz('Measuring…', '正在测量…') : tz('Adapt this scene', '一键适配当前场景')}
    </button>
    <HelpNote>{tz('Keeps RAW white balance/DCP, material profiles, grain, halation, glare and scanner settings. For intentional low-key or diffusion lighting, Keep exposure avoids global brightening. No diffusion-filter detection is claimed.', '保留 RAW 白平衡／DCP、材料、颗粒、光晕、眩光与扫描设置。有意的低调或柔光照明可选「保持曝光」避免全局提亮；不自动猜测是否使用了柔光镜。')}</HelpNote>
    <HelpNote>{tz('This fits retained information; it cannot reconstruct clipped source detail or guarantee the camera JPEG look.', '适配保留下来的信息，不能重建源文件已截断的细节，也不保证复刻机内 JPEG。')}</HelpNote>
    {result.message && <p className="caption" role="status" data-testid="scene-adaptation-status">{result.message}</p>}
  </Section>;
}
