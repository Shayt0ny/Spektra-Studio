import {HelpNote} from '../controls/HelpBubble';
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Section } from '../controls/controls';
import { tz } from '../i18n';
import { BUILTIN_STYLES, captureStyle, STYLE_GROUPS, DEFAULT_STYLE_GROUPS, type StyleGroup, type StylePreset } from '@shared/styles';
import { styleLibrary, useStyleLibrary, openStyleLibrary, closeStyleLibrary } from '../state/styleLibrary';
import { applyLibraryStyle, importStyleFiles, keepImportedStyles, shareStyle } from '../state/styleActions';
import { requestStylePreview } from '../state/stylePreviews';
import { useSession } from '../state/session';
import { paintOutput } from '../canvas/colorSpace';
import type { ImportedStyle } from '@shared/externalPresets';
import './stylesLibrary.css';
const groupLabel = (g: StyleGroup) => ({ materials: tz('Materials', '材料'), tone: tz('Tone', '影调'), colour: tz('Colour & curves', '色彩与曲线'), detail: tz('Detail & vignette', '细节与暗角'), effects: tz('Physical effects', '物理效果'), exposure: tz('Post-Dev exposure', '显影后曝光'), lut: tz('Creative LUT', '创意 LUT') })[g];

export function StylesSection() {
  const selection = useSession(s => s.selection), disabled = useSession(s => s.batchExporting || !!s.pair);
  const newPhotoDefault=useStyleLibrary(s=>s.newPhotoDefault);
  useEffect(()=>{void styleLibrary.getState().init();},[]);
  return <Section id="styles" title={tz('Styles & presets', '风格与预设')}>
    <button className="btn" disabled={!selection || disabled} onClick={openStyleLibrary} data-testid="open-style-library">{tz('Browse styles…', '浏览风格…')}</button>
    <HelpNote>{tz('Compare material combinations and save your finished looks.', '比较材料组合，保存和分享你的成片风格。')}</HelpNote>
    {newPhotoDefault&&<p className="caption" data-testid="new-photo-default-name">{tz('New photos: ','新照片默认：')}{newPhotoDefault.name}</p>}
  </Section>;
}
export function StyleThumbnail({ style, enabled }: { style: StylePreset; enabled: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), [visible, setVisible] = useState(false), [status, setStatus] = useState('');
  const selection = useSession(s => s.selection), sidecar = useSession(s => s.sidecar), display = useSession(s => s.displaySpace), sid = useSession(s => s.engineSession);
  useEffect(() => {
    const node = ref.current; if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)), { rootMargin: '0px' });
    observer.observe(node); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    canvas.width = 1; canvas.height = 1;
    if (!visible || !enabled) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void requestStylePreview(style, abort.signal).then(image => {
        if (abort.signal.aborted) return; paintOutput(canvas, image); setStatus('');
      }).catch(error => { if (!abort.signal.aborted) setStatus(String(error)); });
    }, 150);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [style, visible, enabled, selection, sidecar, display, sid]);
  return <div className="style-thumb" title={status}><canvas ref={ref} /><span>{!enabled ? tz('Preview unavailable', '预览暂不可用') : status ? tz('Preview failed', '预览失败') : ''}</span></div>;
}
export function StyleLibraryDialog() {
  const open = useStyleLibrary(s => s.open), saved = useStyleLibrary(s => s.styles), favourites = useStyleLibrary(s => s.favourites);
  const ready = useStyleLibrary(s => s.ready), busy = useStyleLibrary(s => s.busy), libraryError = useStyleLibrary(s => s.error);
  const newPhotoDefault=useStyleLibrary(s=>s.newPhotoDefault);
  const sidecar = useSession(s => s.sidecar), selection = useSession(s => s.selection), catalog = useSession(s => s.catalog);
  const disabled = useSession(s => !s.selection || s.batchExporting || s.developing || s.redecoding || !!s.pair);
  const canPreview = useSession(s => !!s.engineSession && !s.batchExporting && !s.redecoding && !s.developing && !s.pair && !!s.hello?.methods?.includes('render_style_preview'));
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all'), [name, setName] = useState('');
  const [groups, setGroups] = useState<StyleGroup[]>(DEFAULT_STYLE_GROUPS), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [chosen, setChosen] = useState<string | null>(null), [renaming, setRenaming] = useState('');
  const [pending, setPending] = useState<ImportedStyle[]>([]), [digital, setDigital] = useState(false), [srgbConfirmed, setSrgbConfirmed] = useState(false);
  const styles = [...BUILTIN_STYLES, ...saved];
  const title = (s: StylePreset) => s.kind === 'materials' ? `${catalog.stock(s.settings.params?.filmStock ?? '')?.name ?? s.settings.params?.filmStock} + ${catalog.stock(s.settings.params?.printStock ?? '')?.name ?? s.settings.params?.printStock}` : s.name;
  const matches = styles.filter(s => (filter !== 'mine' || s.id.startsWith('user:')) && (filter !== 'builtins' || s.id.startsWith('builtin:')) &&
    (filter !== 'favourites' || favourites.includes(s.id)) && (filter !== 'materials' || s.kind === 'materials') && `${s.name} ${title(s)}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const selected = saved.find(s => s.id === chosen);
  const chosenStyle=styles.find(s=>s.id===chosen);
  const act = async (work: () => void | Promise<unknown>) => { setError(''); setNotice(''); try { await work(); } catch (e) { setError(String(e)); } };
  return <Dialog.Root open={open} onOpenChange={value => { if (!value) { closeStyleLibrary(); setPending([]); } }}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="dialog style-library" data-photo-dialog data-testid="style-library" aria-describedby={undefined}>
      <div className="style-heading"><Dialog.Title>{tz('Styles & presets', '风格与预设')}</Dialog.Title><Dialog.Close className="btn">{tz('Close', '关闭')}</Dialog.Close></div>
      <HelpNote>{tz('Material combinations preserve your other edits. Looks change only their saved groups; RAW, crop, masks and writing stay with each photo.', '材料组合保留其他调整。成片风格只应用已保存的组；RAW、裁剪、蒙版和手写内容仍属于每张照片。')}</HelpNote>
      <div className="style-tools"><input aria-label={tz('Search styles', '搜索风格')} placeholder={tz('Search styles…', '搜索风格…')} value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label={tz('Style group', '风格分组')} value={filter} onChange={e => setFilter(e.target.value)}>
          {[['all', tz('All', '全部')], ['builtins', tz('Built-in', '内置')], ['mine', tz('My styles', '我的')], ['favourites', tz('Favourites', '收藏')], ['materials', tz('Materials only', '材料组合')]].map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select><button className="btn" disabled={!ready || busy} data-testid="import-style" onClick={() => void act(async () => { const imported = await importStyleFiles(); setPending(imported); setSrgbConfirmed(false); })}>{tz('Import…', '导入…')}</button>
      </div>
      {pending.length > 0 ? <div className="style-import-review" data-testid="style-import-review">
        <h3>{tz('Review imported settings', '核对导入设置')}</h3>
        {pending.map((p, i) => <div key={i}><strong>{p.style.name}</strong><p className="caption">{p.style.source}</p>
          {!!p.mapped.length && <p>{tz('Mapped: ', '已映射：')}{p.mapped.join(', ')}</p>}
          {!!p.approximate.length && <p>{tz('Approximate: ', '近似映射：')}{p.approximate.join(', ')}</p>}
          {!!p.unsupported.length && <p role="note">{tz('Not applied: ', '未应用：')}{p.unsupported.join(', ')}</p>}
        </div>)}
        <HelpNote>{tz('Adobe algorithms are not reproduced. Exposure maps to Post-Dev; capture white balance and material grain remain unchanged.', '不复刻 Adobe 算法。曝光映射到显影后；拍摄白平衡和材料颗粒保留。')}</HelpNote>
        {pending.some(p => p.style.settings.adjustments?.creativeLut) && <label><input type="checkbox" checked={srgbConfirmed} onChange={e => setSrgbConfirmed(e.target.checked)} />{tz('These are display-encoded sRGB creative LUTs. Log, DI and paper-density tables need matching transforms.', '这些是显示编码 sRGB 创意 LUT。Log、DI 与相纸密度表需要各自的匹配变换。')}</label>}
        <div className="row"><button className="btn primary" disabled={busy || pending.some(p => p.style.settings.adjustments?.creativeLut) && !srgbConfirmed} onClick={() => void act(async () => { await keepImportedStyles(pending); setPending([]); setFilter('mine'); setNotice(tz('Imported into My styles. Select one to apply.', '已导入我的风格，点击风格即可应用。')); })}>{tz('Add to My styles', '加入我的风格')}</button><button className="btn" onClick={() => setPending([])}>{tz('Cancel import', '取消导入')}</button></div>
      </div> : <div className="style-grid" data-testid="style-grid">
        {matches.map(style => <article key={style.id} className={chosen === style.id ? 'style-card selected' : 'style-card'}>
          <button className="style-apply" data-testid="style-apply" disabled={disabled} onClick={() => void act(() => { if (applyLibraryStyle(style, digital && !style.groups.includes('materials'))) { setChosen(style.id); setRenaming(style.name); setNotice(tz('Applied as one undoable edit.', '已应用，可一步撤销。')); } })}>
            <StyleThumbnail style={style} enabled={canPreview} /><span>{title(style)}</span><small>{style.kind === 'materials' ? tz('Materials', '材料组合') : style.groups.map(groupLabel).join(' · ')}</small>
          </button>
          <div className="style-card-actions"><button className="btn" aria-label={tz('Favourite ', '收藏 ') + title(style)} aria-pressed={favourites.includes(style.id)} disabled={!ready || busy} onClick={() => void act(() => styleLibrary.getState().favourite(style.id))}>{favourites.includes(style.id) ? '★' : '☆'}</button>
            <button className="btn" disabled={busy} onClick={() => void act(() => shareStyle(style))}>{tz('Share', '分享')}</button>
            {style.id.startsWith('user:') && <button className="btn" onClick={() => { setChosen(style.id); setRenaming(style.name); }}>{tz('Manage', '管理')}</button>}
          </div>
        </article>)}
        {!matches.length && <p>{tz('No matching styles.', '没有匹配的风格。')}</p>}
      </div>}
      <div className="style-footer">
        <div className="style-defaults" data-testid="new-photo-defaults">
          <p className="caption">{tz('New photos: ','新照片默认：')}{newPhotoDefault?.name??tz('Factory settings','出厂设置')}</p>
          <div className="style-tools"><button className="btn" disabled={!ready||busy||!chosenStyle} data-testid="set-new-photo-default" onClick={()=>void act(async()=>{if(chosenStyle){await styleLibrary.getState().setNewPhotoDefault(chosenStyle);setNotice(tz('Default saved for new photos. Existing edits are retained.','已保存新照片默认风格，已有照片编辑保持原样。'));}})}>{tz('Use selected style for new photos','将所选风格设为新照片默认')}</button>
            <button className="btn" disabled={!ready||busy||!newPhotoDefault} data-testid="restore-new-photo-default" onClick={()=>void act(async()=>{await styleLibrary.getState().setNewPhotoDefault(null);setNotice(tz('New photos will use factory settings.','新照片将使用出厂设置。'));})}>{tz('Restore factory default','恢复新照片出厂默认')}</button></div>
          <HelpNote>{tz('Applied once to photos without saved edits. Exposure, capture white balance, crop, local masks and writing are excluded.','仅对没有已存编辑的新照片应用一次，不携带曝光、拍摄白平衡、裁剪、局部蒙版和手写内容。')}</HelpNote>
        </div>
        <label><input type="checkbox" checked={digital} disabled={disabled} onChange={e => setDigital(e.target.checked)} />{tz('Apply imported/colour looks on a digital base (no film)', '将导入／调色风格应用在数码基础上（无胶片）')}</label>
        {selected && <div className="style-tools"><input aria-label={tz('Rename style', '重命名风格')} value={renaming} onChange={e => setRenaming(e.target.value)} maxLength={80} /><button className="btn" disabled={busy || !renaming.trim()} onClick={() => void act(() => styleLibrary.getState().rename(selected.id, renaming))}>{tz('Rename', '重命名')}</button><button className="btn" disabled={busy} onClick={() => void act(async () => { await styleLibrary.getState().remove(selected.id); setChosen(null); })}>{tz('Remove style', '移除风格')}</button></div>}
        <details><summary>{tz('Save current look…', '保存当前风格…')}</summary>
          <div className="style-groups">{STYLE_GROUPS.map(g => <label key={g}><input type="checkbox" checked={groups.includes(g)} onChange={e => setGroups(e.target.checked ? [...groups, g] : groups.filter(x => x !== g))} />{groupLabel(g)}</label>)}</div>
          <div className="style-tools"><input aria-label={tz('New style name', '新风格名称')} data-testid="style-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} /><button className="btn" disabled={disabled || !ready || busy || !name.trim() || !groups.length} data-testid="save-style" onClick={() => void act(async () => { await styleLibrary.getState().add(captureStyle(sidecar, name, groups)); setName(''); setFilter('mine'); setNotice(tz('Style saved.', '风格已保存。')); })}>{tz('Save style', '保存风格')}</button></div>
        </details>
        {(error || libraryError) && <p role="alert">{error || libraryError}</p>}{notice && <p role="status">{notice}</p>}
        {!selection && <p className="caption">{tz('Open a photo to apply or preview styles.', '打开照片后可应用和预览风格。')}</p>}
      </div>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
