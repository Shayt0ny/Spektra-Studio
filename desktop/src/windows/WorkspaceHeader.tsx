import { Export, FilmGate, FocusFrame, Import, Redo, Undo } from '../controls/icons';
import { sourceGeometryFor } from '@shared/filmEdge';
import { toggleImmersive, useStudioLayout } from '../state/studioLayout';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { tz } from '../i18n';
import { baseName } from '../platform';
import { pairComplete, redo, sessionStore, setOriginal, setPages, showDevelopedView,
  toggleCompare, undo, useSession, zoomTo, zoomToFit } from '../state/session';
import { openLibrary, openLighttable } from '../lighttable/launch';
import { openDialog, openFolderDialog } from './actions';
import { openTutorial } from '../state/tutorial';
import {RendererRecoveryStatus} from './GpuAccelerationSettings';

function ProofSwitch() {
  const mode = useSession(s => s.rawEditing ? 'raw' : s.showingOriginal ? 'original' : s.comparing ? 'compare' : 'print');
  const fixed = useSession(s => !!sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm));
  const choose = (next: string) => {
    showDevelopedView();
    if (sessionStore.getState().comparing !== (next === 'compare')) toggleCompare();
    if (next === 'original') setOriginal(true);
  };
  return <div className="proof-switch" role="group" aria-label={tz('Photo view', '画面预览')}>
    {([['original', mode === 'raw' ? 'RAW' : tz('Original', '原图')], ['compare', tz('Compare', '对比')], ['print', tz('Print', '成片')]] as const)
      .map(([id, label]) => <button key={id} type="button" aria-pressed={mode === id || (mode === 'raw' && id === 'original')}
        disabled={(fixed && id !== 'print') || (mode === 'raw' && id === 'original')} data-testid={'proof-' + id} onClick={() => choose(id)}>{label}</button>)}
  </div>;
}

function QuickZoom() {
  const fit = useSession(s => s.view.fit);
  const zoom = useSession(s => s.view.fit ? s.fitZoom : s.view.zoom);
  const locked = useSession(s => s.tool === 'crop');
  return <button type="button" className="quick-zoom" disabled={locked}
    title={fit ? tz('View at 100%', '以 100% 查看') : tz('Fit photo', '适合窗口')}
    onClick={() => fit ? zoomTo(1) : zoomToFit()}>{Math.round(zoom * 100)}%</button>;
}

/** App navigation stays separate from the tools that operate on the photograph. */
export function WorkspaceHeader() {
  const immersive = useStudioLayout(s => s.immersive);
  const paired = useSession(s => !!s.pair);
  const canUndo = useSession(s => !!s.undo.length);
  const canRedo = useSession(s => !!s.redo.length);
  const switchLabel = immersive ? tz('Back to editor', '返回精修') : tz('Immersive view', '沉浸选片');
  const folder = useSession((s) => s.folder);
  const count = useSession((s) => s.frames.length);
  const selection = useSession((s) => s.selection);
  const batch = useSession((s) => s.batchExporting);
  const exportReady = useSession(pairComplete);
  return <header className="workspace-header" data-testid="workspace-header" style={{ pointerEvents: 'auto' }}>
    <div className="workspace-identity">
      <div className="workspace-brand"><FilmGate className="workspace-mark" aria-hidden="true" /><span>Spektra <span className="workspace-brand-secondary">Studio</span></span></div>
      <span className="workspace-context" title={(immersive ? selection : folder) ?? undefined}>
        {immersive ? selection && baseName(selection) : folder && baseName(folder)}
        {!immersive && count > 0 && <span> · {count} {tz('photos', '张照片')}</span>}
      </span>
    </div>
    {immersive ? <ProofSwitch /> :
    <nav className="workspace-navigation" aria-label={tz('Workspace', '工作区')}>
      <button type="button" disabled={!count} onClick={openLibrary} data-testid="library-button">{tz('Library', '图库')}</button>
      <button type="button" aria-current="page">{tz('Edit', '编辑')}</button>
      <button type="button" disabled={!count} onClick={openLighttable} data-testid="lighttable-button">{tz('Lighttable', '观片台')}</button>
    </nav>}
    <div className="workspace-actions">
      <RendererRecoveryStatus/>
      <button type="button" className="icon-btn" title={tz('Undo (Ctrl+Z)', '撤销 (Ctrl+Z)')} disabled={!canUndo || batch} onClick={undo}><Undo /></button>
      <button type="button" className="icon-btn" title={tz('Redo (Ctrl+Y)', '重做 (Ctrl+Y)')} disabled={!canRedo || batch} onClick={redo}><Redo /></button>
      {immersive && <QuickZoom />}
      <button type="button" className="view-switch" onClick={toggleImmersive} data-testid="immersive-switch"
        disabled={!selection || paired || batch} aria-pressed={immersive} aria-keyshortcuts="Tab" title={switchLabel + ' (Tab)'}
        aria-label={switchLabel}><FocusFrame /><span>{switchLabel}</span></button>
      {!immersive && <><button type="button" className="workspace-tutorial" onClick={() => openTutorial()} data-testid="tutorial-button">{tz('Tutorial', '教程')}</button>
      <div className="workspace-import-group">
        <button type="button" className="workspace-import" disabled={batch} onClick={() => void openDialog()} data-testid="open-button"><Import aria-hidden="true" />{tz('Import', '导入')}</button>
        <DropdownMenu.Root><DropdownMenu.Trigger asChild><button type="button" className="workspace-import-options" disabled={batch} data-testid="import-options" aria-label={tz('Import options', '导入选项')}>▾</button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="menu" align="end" sideOffset={5}>
            <DropdownMenu.Item className="menu-item" disabled={batch} onSelect={() => void openDialog()}>{tz('Choose files…', '选择文件…')}</DropdownMenu.Item>
            <DropdownMenu.Item className="menu-item" disabled={batch} onSelect={() => void openFolderDialog()}>{tz('Choose folder…', '选择文件夹…')}</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div></>}
      <button type="button" className="workspace-export" disabled={!selection || !exportReady} onClick={() => setPages({ exportOpen: true })} data-testid="export-button"><Export aria-hidden="true" />{batch ? tz('Export task', '导出任务') : tz('Export', '导出')}</button>
    </div>
  </header>;
}
