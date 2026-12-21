import {HelpNote} from '../controls/HelpBubble';
import { ScrubSlider, Section } from '../controls/controls';
import { useSession, shownAdjustments, setAdjustments } from '../state/session';
import { openStyleLibrary } from '../state/styleLibrary';
import { tz } from '../i18n';
export function CreativeLutSection() {
  const lut = useSession(s => shownAdjustments(s).creativeLut);
  const disabled = useSession(s => !s.selection || s.batchExporting || s.developing || s.redecoding || !s.hello?.view_options?.includes('creative_lut'));
  return <Section id="creativeLut" title={tz('Creative LUT', '创意 LUT')} defaultCollapsed onReset={() => setAdjustments(a => ({ ...a, creativeLut: undefined }))} resetEnabled={!disabled && !!lut}>
    <button className="btn" disabled={disabled} onClick={openStyleLibrary}>{tz('Import / choose LUT…', '导入／选择 LUT…')}</button>
    <p className="caption">{lut?.name ?? tz('No creative LUT selected.', '尚未选择创意 LUT。')}</p>
    {lut && <ScrubSlider label={tz('Strength', '强度')} value={lut.amount} range={[0, 100]} zero={100} snap={10} disabled={disabled}
      onChange={amount => setAdjustments(a => a.creativeLut ? { ...a, creativeLut: { ...a.creativeLut, amount } } : a)} testId="creative-lut-strength" />}
    <HelpNote>{tz('Display-encoded sRGB creative tables, after your grade. Paper-density and Log LUTs require their own input transforms.', '用于调色后的显示编码 sRGB 创意表。相纸密度表和 Log LUT 需要各自的输入变换。')}</HelpNote>
  </Section>;
}
