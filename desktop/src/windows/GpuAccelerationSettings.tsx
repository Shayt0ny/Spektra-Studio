import {HelpBubble,HelpNote} from '../controls/HelpBubble';
import { useState } from 'react';
import { PillMenu } from '../controls/controls';
import { useSettings } from '../state/settings';
import { useSession } from '../state/session';
import { inTauri } from '../host/transport';
import { tz } from '../i18n';
import { selectRenderer, type RenderMode } from './renderMode';

export function GpuAccelerationSettings() {
  const hello = useSession(s => s.hello), batch = useSession(s => s.batchExporting), phase = useSession(s => s.hostState.phase);
  const saved = useSettings(s => s.gpuAcceleration), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const native = inTauri(), support = !native || !!hello?.acceleration;
  const mode = phase === 'ready' ? hello?.acceleration?.mode ?? saved : saved;
  const actual = hello?.acceleration?.processing_device;
  const change = async (value: RenderMode) => {
    if (busy || batch) return;
    setBusy(true); setError('');
    try { await selectRenderer(value); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };
  return <div className="settings-group">
    <h3>{tz('Rendering', '渲染方式')}</h3>
    <PillMenu label={tz('Renderer', '渲染方式')} value={mode} testId="gpu-acceleration" disabled={busy || batch || phase !== 'ready' || !support}
      options={[{ value: 'on', label: 'GPU' }, { value: 'off', label: 'CPU' }]} onChange={value => void change(value)} />
    <HelpNote>{tz('GPU renders faster, with slight colour differences from the original pipeline. CPU uses the original film, print and scan pipeline at double precision and renders slowly.',
      'GPU 渲染速度快，与原版色彩有细微变化。CPU 使用原版胶片、印相和扫描管线，以双精度计算，渲染较慢。')}</HelpNote>
    <HelpNote>{tz('Previews and exports use the selected renderer. Switching stops the previous renderer before starting the new one.',
      '预览和导出都使用所选渲染方式。切换时先停止上一种方式，再启动另一种。')}</HelpNote>
    {native && actual && <p className="caption" data-testid="actual-preview-device">{tz('Current renderer: ', '当前渲染：')}{actual.toUpperCase()} · {String(hello?.capabilities?.backend?.gpu ?? '')}</p>}
    <RendererRecoveryStatus/>
    {!support && <p className="caption">{tz('Update the complete application to choose a renderer.', '请更新完整程序包以选择渲染方式。')}</p>}
    {busy && <p className="caption" role="status">{tz('Switching renderer; edits retained…', '正在切换渲染方式，编辑已保留…')}</p>}
    {error && <p className="caption" role="alert">{error}</p>}
  </div>;
}

export function RendererRecoveryStatus(){
  const acceleration=useSession(s=>s.hello?.acceleration);
  if(acceleration?.processing_device!=='cpu'||!acceleration.reason)return null;
  return <span className="renderer-recovery" role="status" data-testid="renderer-recovery">{tz('CPU recovery','已转 CPU')}
    <HelpBubble label={tz('CPU recovery details','CPU 恢复详情')}>{tz('GPU memory or availability was insufficient. The native CPU renderer preserves the original resolution and recipe; rendering takes longer. Select GPU in settings to try it again.','GPU 显存不足或不可用，已使用原生 CPU 渲染，保留原尺寸和配方，处理时间会增加。可在设置中重新选择 GPU。')}<p>{acceleration.reason}</p></HelpBubble>
  </span>;
}
