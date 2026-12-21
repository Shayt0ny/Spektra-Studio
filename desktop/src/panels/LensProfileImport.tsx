import { useEffect, useRef, useState } from 'react';
import { tz } from '../i18n';
import { platform } from '../platform';
import { LCP_MAX_BYTES, parseLcp, type ImportedLensProfile } from '@shared/lensProfile';
import { hostRedecodes, pairFocus, sessionStore, setDecode, shownDecode, useSession } from '../state/session';
import { isRawPath } from '@shared/whiteBalance';
import { ToggleRow } from '../controls/controls';

const area = 'LensProfiles', key = 'imported';

function errorText(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'extension') return tz('Choose an Adobe .lcp file.', '请选择 Adobe .lcp 文件。');
  if (code === 'size') return tz('The file is empty or larger than 8 MB.', '文件为空或超过 8 MB。');
  if (code === 'number') return tz('The profile contains an invalid calibration number.', '文件包含无效的矫正数值。');
  if (code === 'raw') return tz('Choose an LCP for RAW files, not a JPEG lens profile.', '请选择用于 RAW 的 LCP，不能使用 JPEG 镜头配置。');
  if (code === 'xml' || code === 'profile') return tz('This is not a readable Adobe LCP calibration profile.', '这不是可读取的 Adobe LCP 矫正文件，或文件内容已损坏。');
  return tz('The profile could not be read or saved. Please try again.', '无法读取或保存矫正文件，请重试。');
}

export function LensProfileImport() {
  const current = useSession(shownDecode);
  const selection = useSession((s) => s.selection);
  const kind = useSession((s) => s.frameKind);
  const pair = useSession((s) => !!s.pair);
  const batch = useSession((s) => s.batchExporting);
  const applying = useSession((s) => s.redecoding);
  const methods = useSession((s) => s.hello?.methods);
  const applied = useSession((s) => s.metadata?.lens_correction?.applied === true && s.metadata.lens_correction.profile === s.sidecar.decode.lensProfile?.name);
  const decodeError = useSession((s) => s.decodeError);
  const ready = !!selection && !pair && !batch && hostRedecodes(methods) && (kind === 'raw' || (!kind && isRawPath(selection)));
  const input = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<ImportedLensProfile | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const saved = await platform().storeRead(area, key);
        if (saved && typeof saved === 'object') {
          const p = saved as Partial<ImportedLensProfile>;
          if (p.version !== 1 || typeof p.name !== 'string' || typeof p.xml !== 'string') throw new Error('profile');
          const parsed = parseLcp(p.name, p.xml);
          if (alive) setProfile(parsed);
        }
      } catch (e) { if (alive) setError(errorText(e)); }
      finally { if (alive) setBusy(false); }
    })();
    return () => { alive = false; };
  }, []);

  async function importFile(file: File | undefined) {
    if (!file) return; // Cancel leaves the existing saved copy alone.
    setBusy(true);
    setError(null);
    const target = selection;
    const targetSession = sessionStore.getState().engineSession;
    try {
      if (file.size === 0 || file.size > LCP_MAX_BYTES) throw new Error('size');
      const parsed = parseLcp(file.name, await file.text());
      if (!parsed.calibration.raw) throw new Error('raw');
      await platform().storeWrite(area, key, parsed);
      setProfile(parsed);
      const now = sessionStore.getState();
      if (ready && now.selection === target && now.engineSession === targetSession && !now.pair && !now.batchExporting)
        setDecode((d) => ({ ...d, lensCorrection: true, lensProfile: parsed.calibration }));
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await platform().storeWrite(area, key, null);
      setProfile(null);
      // A photograph owns a frozen calibration. Removing the library copy
      // must not silently change that photograph or a later private export.
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ display: 'grid', gap: 6, padding: '4px 12px 8px', overflowWrap: 'anywhere' }}>
      <label style={{ display: 'grid', gap: 4 }}>
        <span className="caption">{tz('Correction source', '矫正来源')}</span>
        <select className="lens-correction-source" aria-label={tz('Correction source', '矫正来源')} data-testid="lens-correction-source"
          disabled={busy || !ready} value={current.lensProfile ? 'custom' : 'automatic'}
          onChange={(e) => {
            if (e.currentTarget.value === 'automatic') setDecode((d) => { const next = { ...d, lensCorrection: true }; delete next.lensProfile; return next; });
            else if (profile || current.lensProfile) setDecode((d) => ({ ...d, lensCorrection: true, lensProfile: profile?.calibration ?? current.lensProfile }));
          }}>
          <option value="automatic">{tz('Automatic lens matching', '自动匹配镜头')}</option>
          {(profile || current.lensProfile) && <option value="custom">{tz('Imported LCP', '导入的 LCP')} · {current.lensProfile?.name ?? profile?.name}</option>}
        </select>
      </label>
      <input ref={input} type="file" accept=".lcp" hidden data-testid="lens-profile-input"
        onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void importFile(file); }} />
      <button type="button" disabled={busy || !ready} data-testid="import-lens-profile" onClick={() => input.current?.click()}>
        {tz('Import correction file (.lcp)…', '导入矫正文件（.lcp）…')}
      </button>
      {profile && <>
        <span className="caption" data-testid="lens-profile-name">{profile.name}{profile.lens ? ` · ${profile.lens}` : ''}</span>
        <button type="button" disabled={busy || !ready} onClick={() => setDecode((d) => ({ ...d, lensCorrection: true, lensProfile: profile.calibration }))}>{tz('Apply to this photograph', '应用到当前照片')}</button>
        <button type="button" disabled={busy || !ready} data-testid="remove-lens-profile" onClick={() => void remove()}>{tz('Remove from profile library', '从配置资料库移除')}</button>
      </>}
      <span className="caption" data-testid="lens-profile-status">
        {!ready ? tz('Select a single RAW photograph and a host with re-decode support.', '请选择一张 RAW 照片，并使用支持重新解码的引擎。')
          : applying ? tz('Applying lens correction…', '正在应用镜头矫正…')
          : decodeError ? tz('Not applied. See the decode error below.', '未能应用，请查看下方错误。')
          : current.lensProfile && current.lensCorrection && applied ? `${current.lensProfile.name} · ${tz('Applied · automatic crop · preview and export', '已应用 · 自动裁边 · 预览与导出')}`
          : current.lensProfile && !current.lensCorrection ? `${current.lensProfile.name} · ${tz('Correction off · calibration kept with this photograph', '矫正已关闭 · 当前照片保留配置')}`
          : tz('Adobe RAW LCP, up to 8 MB. Import applies to this photograph.', '支持 Adobe RAW LCP，最大 8 MB。导入后应用到当前照片。')}
      </span>
      {error && <span className="caption" role="alert" data-testid="lens-profile-error">{error}</span>}
    </div>
  );
}

/** The same decode controls appear beside both the RAW and film preview. */
export function LensCorrectionControls() {
  const decode = useSession(shownDecode);
  const state = useSession((s) => s);
  const focus = pairFocus(state);
  const lens = (state.pair && focus ? state.pairInfo?.[focus]?.metadata : state.metadata)?.lens_correction;
  const raw = state.pair ? !!focus && state.pairInfo?.[focus]?.kind === 'raw'
    : state.frameKind === 'raw' || (!state.frameKind && !!state.selection && isRawPath(state.selection));
  const supported = !!state.hello?.methods?.includes(state.pair ? 'update_pair' : 'redecode');
  // An unmatched or failed request must always be possible to turn off.
  const ready = raw && supported && !state.batchExporting && (decode.lensCorrection || !!decode.lensProfile || lens?.available === true);
  const reason = lens?.reason || tz('No matching automatic lens profile. Import an Adobe RAW LCP to use custom correction.', '未找到自动匹配的镜头配置，可导入 Adobe RAW LCP 使用自定义矫正。');
  const parts = lens ? [lens.distortion && tz('distortion', '畸变'), lens.tca && tz('colour fringing', '横向色差'), lens.vignetting && tz('vignetting', '暗角')].filter(Boolean).join(' · ') : '';
  return <>
    <ToggleRow label={tz('Lens correction', '镜头矫正')} on={decode.lensCorrection}
      onChange={(lensCorrection) => setDecode((d) => ({ ...d, lensCorrection }))}
      disabled={!ready} reason={!ready ? reason : undefined} testId="lens-correction" />
    <LensProfileImport />
    {state.decodeError && <p className="caption" role="alert">{tz('Decode settings were not applied: ', '解码设置未能应用：') + state.decodeError}</p>}
    <p className="caption" data-testid="lens-profile">{state.redecoding ? tz('Updating preview…', '正在更新预览…')
      : state.decodeError ? tz('Correction failed; the previous preview is kept.', '矫正失败，保留之前的预览。')
      : lens?.applied && decode.lensCorrection ? `${lens.profile ?? ''}${parts ? ` · ${parts}` : ''}`
      : !decode.lensCorrection ? `${lens?.profile ? `${lens.profile} · ` : ''}${tz('Correction off', '矫正已关闭')}` : reason}</p>
  </>;
}
