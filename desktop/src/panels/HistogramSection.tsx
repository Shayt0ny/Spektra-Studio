import {HelpNote} from '../controls/HelpBubble';
import { useEffect, useRef, useState } from 'react';
import { Section } from '../controls/controls';
import { HistogramOverlay } from '../canvas/histogram';
import { HISTOGRAM_FIELDS, histogramRegion, histogramValue, toggleClipping, useHistogramTools, type HistogramField } from '../canvas/histogramTools';
import { beginGesture, beginParameterInteraction, sessionStore, setAdjustments, setDecode, useSession } from '../state/session';
import { useSettings } from '../state/settings';
import { RAW_TONE_DEFAULT, type RawTone } from '@shared/rawTone';
import { tz } from '../i18n';
import './histogramTools.css';
import {CaptureInfo} from './CaptureInfo';
const fieldLabel = (field: HistogramField) => ({ blackPoint: tz('Blacks', '黑场'), shadows: tz('Shadows', '阴影'), exposure: tz('Exposure', '曝光'), highlights: tz('Highlights', '高光'), whitePoint: tz('Whites', '白场') })[field];
const rawField = (field: HistogramField): keyof Pick<RawTone, 'blacks' | 'shadows' | 'exposure' | 'highlights' | 'whites'> => field === 'blackPoint' ? 'blacks' : field === 'whitePoint' ? 'whites' : field;
export function HistogramSection() {
  const histogram = useHistogramTools(s => s.histogram), counts = useHistogramTools(s => s.counts), space = useHistogramTools(s => s.colorSpace), clipping = useHistogramTools(s => s.clipping);
  const rawStage = useSettings(s => s.parametersTab === 'raw');
  const metadata=useSession(s=>s.selection?s.metadata:null),nativeSize=useSession(s=>s.selection?s.nativeSize:null);
  const disabled = useSession(s => !s.selection || !s.engineSession || s.batchExporting || s.developing || (rawStage
    ? !s.rawEditing || s.frameKind !== 'raw' || !!s.pair || !s.hello?.view_options?.includes('raw_tone') || s.rawAuto.busy
    : s.rawEditing || s.showingOriginal || !!s.pair && s.pairLayer !== 'film' || !s.sidecar.adjustments.enabled));
  const [hovered, setHovered] = useState<HistogramField>('exposure');
  const drag = useRef<{ field: HistogramField; raw: boolean; start: number; x: number; width: number; keep: () => void; end: ReturnType<typeof beginParameterInteraction>; path: string | null; session: string | null } | null>(null);
  const pending = useRef<number | null>(null), raf = useRef(0);
  const flush = () => {
    cancelAnimationFrame(raf.current); raf.current = 0;
    const value = pending.current, active = drag.current; pending.current = null;
    const s = sessionStore.getState();
    if (value === null || !active || active.end.isCurrent?.()===false || s.selection !== active.path || s.engineSession !== active.session || s.batchExporting || s.rawEditing !== active.raw) return;
    active.keep();
    if (active.raw) setDecode(d => ({ ...d, rawTone: { ...(d.rawTone ?? RAW_TONE_DEFAULT), [rawField(active.field)]: value } }));
    else setAdjustments(a => ({ ...a, [active.field]: value }));
  };
  const finish = () => { flush(); drag.current?.end(); drag.current = null; };
  useEffect(() => () => { cancelAnimationFrame(raf.current); drag.current?.end(); }, []);
  useEffect(() => { if (disabled) { pending.current = null; finish(); } }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { pending.current = null; finish(); }, [rawStage]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Section id="histogramTools" title={rawStage ? tz('Histogram · RAW', '直方图 · RAW 影调') : tz('Histogram · Post-Dev', '直方图 · 显影后')}>
    <div className="histogram-tools" data-testid="histogram-tools">
      <div className="histogram-clipping-buttons">
        <button className="btn" aria-pressed={!!(clipping & 1)} data-testid="clipping-shadows" onClick={() => toggleClipping(1)}>{tz('Shadows', '阴影截断')} ▲</button>
        <span>{space === 'display-p3' ? 'Display P3' : 'sRGB'}</span>
        <button className="btn" aria-pressed={!!(clipping & 2)} data-testid="clipping-highlights" onClick={() => toggleClipping(2)}>▲ {tz('Highlights', '高光截断')}</button>
      </div>
      <div className={`histogram-drag ${disabled ? 'disabled' : ''}`} data-testid="histogram-drag" data-stage={rawStage ? 'raw' : 'post'} aria-label={rawStage ? tz('Drag a tone region to adjust RAW tone', '拖动影调分区调整 RAW 影调') : tz('Drag a tone region to adjust Post-Dev', '拖动影调分区调整显影后参数')} aria-disabled={disabled}
        onPointerDown={e => {
          if (disabled || e.button !== 0 || drag.current) return;
          const rect = e.currentTarget.getBoundingClientRect(), field = histogramRegion((e.clientX - rect.left) / rect.width);
          e.currentTarget.setPointerCapture(e.pointerId); setHovered(field);
          const s = sessionStore.getState();
          drag.current = { field, raw: rawStage, start: rawStage ? (s.sidecar.decode.rawTone ?? RAW_TONE_DEFAULT)[rawField(field)] : s.sidecar.adjustments[field], x: e.clientX, width: rect.width, keep: beginGesture(), end: beginParameterInteraction(), path: s.selection, session: s.engineSession };
        }}
        onPointerMove={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (!drag.current) { setHovered(histogramRegion((e.clientX - rect.left) / rect.width)); return; }
          const active = drag.current;
          pending.current = histogramValue(active.field, active.start, (e.clientX - active.x) / active.width * (e.altKey ? .25 : 1));
          if (!raf.current) raf.current = requestAnimationFrame(flush);
        }}
        onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        {histogram ? <HistogramOverlay h={histogram} width={280} height={85} testId="panel-histogram" /> : <span className="caption">{tz('Waiting for output…', '等待输出画面…')}</span>}
        <div className="histogram-zones">{HISTOGRAM_FIELDS.map(field => <span key={field} className={hovered === field ? 'active' : ''} title={fieldLabel(field)} />)}</div>
      </div>
      <div className="histogram-readout">
        <span className="caption histogram-region-label" title={tz('Drag left / right to adjust this tone range', '左右拖动可调整此影调分区')}>{fieldLabel(hovered)}</span>
        {!!counts.total && <span className="caption" data-testid="clipping-counts">{tz('Shadows', '阴影')} {(100 * counts.shadows / counts.total).toFixed(1)}% · {tz('Highlights', '高光')} {(100 * counts.highlights / counts.total).toFixed(1)}%</span>}
      </div>
      <HelpNote><p className="caption">{rawStage
        ? tz('Adjusts the developed RAW base before film. The graph and warnings sample its display preview, not the sensor mosaic. Film metering may rebalance RAW exposure.', '调整进入胶片前的 RAW 显影基底。图表和警告取样该基底的显示预览，不是传感器原始阵列；胶片测光可能重新平衡 RAW 曝光。')
        : tz('Sampled current display output, including film edges. Blue: black in all channels; red: a channel reaches white. Not a RAW sensor clipping test.', '取样当前显示输出，包含片边。蓝色：全部通道为黑；红色：任一通道达到白。不是 RAW 传感器截断检测。')}</p></HelpNote>
      <CaptureInfo metadata={metadata} size={nativeSize}/>
    </div>
  </Section>;
}
