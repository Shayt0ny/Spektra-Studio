import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useSession } from '../state/session';
import { tz } from '../i18n';
import { selectRenderer, type RenderMode } from './renderMode';

/** Every Windows launch waits here; neither engine is initialized beforehand. */
export function RendererChoice() {
  const state = useSession(s => s.hostState);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (state.phase !== 'choosing') return null;
  const choose = async (mode: RenderMode) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await selectRenderer(mode); }
    catch (e) { setError(String(e)); setBusy(false); }
  };
  return <Dialog.Root open>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="dialog" data-testid="renderer-choice" aria-describedby="renderer-choice-description"
        onEscapeKeyDown={e => e.preventDefault()} onPointerDownOutside={e => e.preventDefault()}>
        <Dialog.Title asChild><h2>{tz('Choose a renderer', '选择渲染方式')}</h2></Dialog.Title>
        <Dialog.Description id="renderer-choice-description" className="caption">
          {tz('Only your selected renderer runs. You can switch in Settings later.', '只运行你选择的渲染方式，之后可在设置中切换。')}
        </Dialog.Description>
        <div className="dialog-body" style={{ display: 'grid', gap: 12 }}>
          {(['on', 'off'] as const).map(mode => <button key={mode} type="button" className="btn" disabled={busy}
            data-testid={`choose-${mode === 'on' ? 'gpu' : 'cpu'}`} style={{ padding: 16, textAlign: 'left', whiteSpace: 'normal' }} onClick={() => void choose(mode)}>
            <strong>{mode === 'on' ? 'GPU' : 'CPU'}{state.preferred === mode ? tz(' · last used', ' · 上次使用') : ''}</strong>
            <span className="caption" style={{ display: 'block', marginTop: 6 }}>{mode === 'on'
              ? tz('Fast rendering. Slight colour differences from the original version.', '速度快，但与原版色彩有细微变化。')
              : tz('Slow rendering. Uses the original film, print and scan pipeline at double precision.', '渲染较慢，使用原版胶片、印相和扫描管线，双精度计算。')}</span>
          </button>)}
          {busy && <p className="caption" role="status">{tz('Starting renderer…', '正在启动渲染器…')}</p>}
          {error && <p className="caption" role="alert">{error}</p>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
