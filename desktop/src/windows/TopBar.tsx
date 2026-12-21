// TopBar.tsx — the canvas's own bar (`Windows/TopBar.swift`, v4):
// ◧ · import · export · select · crop · [Process] [Original] … status …
// before/after · [zoom %] · zoom out · zoom in · ◨
// Selection is orange, not grey (Capture One's convention).

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { BeforeAfter, Crop, Cursor, SidebarLeft, SidebarRight, ZoomIn, ZoomOut, Presets, PairFrames, FocusFrame } from '../controls/icons';
import { t, tz } from '../i18n';
import { canMakePair, makePair, currentFitZoom, reloadExternalEdits, importRecipe, exportRecipe, setOriginal, setPages, setTool, solveNow, toggleCompare, useSession, zoomStep, zoomTo, zoomToFit } from '../state/session';
import { settingsStore, useSettings } from '../state/settings';
import { baseName,platform } from '../platform';
import { exportCube } from '../export/exporter';
import type { PreviewGamut } from '../canvas/colorSpace';
import { sourceGeometryFor } from '@shared/filmEdge';
import { RawDevelopmentControl } from './RawDevelopmentControl';
import { openStyleLibrary } from '../state/styleLibrary';

export function TopBar() {
  const leftCollapsed = useSettings((s) => s.leftCollapsed);
  const rightCollapsed = useSettings((s) => s.rightCollapsed);
  const previewGamut = useSettings((s) => s.previewGamut);
  const displaySpace = useSession((s) => s.displaySpace);
  const tool = useSession((s) => s.tool);
  const selection = useSession((s) => s.selection);
  const pair = useSession((s) => s.pair);
  const batch = useSession((s) => s.batchExporting);
  const engine = useSession((s) => s.engineSession);
  const developing = useSession((s) => s.developing);
  const original = useSession((s) => s.showingOriginal);
  const comparing = useSession((s) => s.comparing);
  const filmCanvas = useSession((s) => !!sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm));
  const pairPlacing = useSession((s) => s.pairPlacing);
  const pairReady = useSession(() => canMakePair());
  const status = useSession((s) => s.status);
  const externalConflict = useSession((s) => s.externalEditConflict);
  const view = useSession((s) => s.view);
  const native = useSession((s) => s.nativeSize);
  const hello = useSession((s) => s.hello);
  const paper=useSession(s=>s.sidecar.params.printStock),hasPaperLut=useSession(s=>!!s.catalog.stock(s.sidecar.params.printStock)?.hasPreviewLUT);
  const zoomLocked = tool === 'crop';
  const fitZoom = useSession((s) => s.fitZoom);
  const pct = Math.round((view.fit ? fitZoom : view.zoom) * 100);
  const displayLabel = displaySpace === 'display-p3' ? 'Display P3' : 'sRGB';
  const previewLabel = previewGamut === 'auto' ? `${tz('Auto', '自动')} · ${displayLabel}`
    : previewGamut === 'display-p3' && displaySpace !== 'display-p3' ? 'P3 → sRGB' : displayLabel;
  const previewHelp = tz(
    'Preview gamut only. Internal working space: ProPhoto RGB. Export uses its own recipe. Display P3 requires browser support; visible colours depend on the display. Unsupported previews use sRGB.',
    '仅切换窗口预览色域。内部工作空间：ProPhoto RGB。导出色域由导出预设决定。Display P3 需要浏览器支持，可见色域取决于显示器；不支持时回退为 sRGB。',
  );
  const info = selection
    ? [baseName(selection), native ? `${native.width}×${native.height}` : '', hello?.mock ? 'mock host' : displayLabel].filter(Boolean).join(' · ')
    : '';
  return (
    <div className="topbar editor-topbar" data-testid="topbar">
      <div className="topbar-controls">
        <div className="topbar-group">
          <button className="icon-btn" title={leftCollapsed ? t('helpDevelopRailShow') : t('helpDevelopRailHide')} onClick={() => settingsStore.getState().set('leftCollapsed', !leftCollapsed)}>
            <SidebarLeft />
          </button>
          <button className={'icon-btn' + (leftCollapsed && rightCollapsed ? ' active' : '')}
            data-testid="photo-focus" aria-pressed={leftCollapsed && rightCollapsed}
            aria-label={tz('Focus photo', '专注照片')}
            title={leftCollapsed && rightCollapsed ? tz('Show side panels (Ctrl+B)', '显示两侧面板（Ctrl+B）') : tz('Focus photo · hide side panels (Ctrl+B)', '专注照片 · 隐藏两侧面板（Ctrl+B）')}
            onClick={() => { const s = settingsStore.getState(), collapsed = !(s.leftCollapsed && s.rightCollapsed); s.set('leftCollapsed', collapsed); s.set('rightCollapsed', collapsed); }}>
            <FocusFrame />
          </button>
        </div>
        <div className="topbar-group topbar-photo-tools">
          <DropdownMenu.Root><DropdownMenu.Trigger asChild><button className="icon-btn" disabled={!selection || batch || !!pair} data-testid="recipe-menu" title={tz('Presets / LUT', '预设／LUT')} aria-label={tz('Presets / LUT', '预设／LUT')}><Presets /></button></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="menu" sideOffset={4}>
              <DropdownMenu.Item className="menu-item" onSelect={openStyleLibrary}>{tz('Browse styles & presets…', '浏览风格与预设…')}</DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" disabled={!hello?.methods?.includes('read_recipe')} onSelect={() => void importRecipe()}>{tz('Import preset / recipe…', '导入预设／配方…')}</DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" disabled={!hello?.methods?.includes('write_recipe')} onSelect={() => void exportRecipe()}>{tz('Save preset / recipe to share…', '保存预设／配方并分享…')}</DropdownMenu.Item>
              <DropdownMenu.Separator className="hairline" />
              <DropdownMenu.Item className="menu-item" disabled={!hello?.methods?.includes('export_cube')||!hasPaperLut}
                onSelect={()=>void exportCube(paper,`${paper}.cube`).catch(e=>platform().message('Spektra Studio',String(e),'error'))}>{tz('Save paper LUT (.cube)…','保存相纸 LUT（.cube）…')}</DropdownMenu.Item>
              <DropdownMenu.Label className="caption" style={{maxWidth:290,padding:8,whiteSpace:'normal'}}>{tz('Preset JSON restores Spektra edits. Paper LUT contains the paper conversion only; other software must supply the matching normalized negative-density input. It is not the complete final look.','预设 JSON 可在 Spektra 恢复编辑。相纸 LUT 仅包含相纸转换，其他软件需要匹配归一化负片密度输入；并非完整最终调色效果。')}</DropdownMenu.Label>
            </DropdownMenu.Content></DropdownMenu.Portal>
          </DropdownMenu.Root>
          <button className="icon-btn" disabled={!pairReady} onClick={() => void makePair()} aria-label={tz('Pair photos', '双图拼接')} title={tz(
            'Combine photos into a half-frame pair (Ctrl+J). Uses the first two selected photos in strip order; with one photo, add the second later. Source files stay unchanged.',
            '将照片拼成双图半格画面（Ctrl+J）。按胶片条顺序使用前两张已选照片；仅选一张时，可稍后添加第二张。原始文件不会修改。',
          )} data-testid="make-pair"><PairFrames /></button>
          <button className={'icon-btn ' + (tool === 'select' ? 'active' : 'dim')} title={t('helpSelect') + ' (V)'} onClick={() => setTool('select')}>
            <Cursor />
          </button>
          <button className={'icon-btn ' + (tool === 'crop' || pairPlacing ? 'active' : 'dim')} title={tz('Crop (C)', '裁剪（C）')} onClick={() => setTool(tool === 'crop' ? 'select' : 'crop')} data-testid="crop-tool">
            <Crop />
          </button>
        </div>
        <div className="topbar-group topbar-process-group">
          <button
            className={'action-pill' + (engine && !developing ? ' active' : '')}
            disabled={!engine || developing}
            onClick={() => void solveNow()}
            title={tz('Auto-exposure and the enlarger filter pack for this paper — print this frame.', '自动曝光并为这张相纸求解放大机滤色——印放这张照片。')}
            data-testid="process"
          >
            {t('actionSolve')}
          </button>
          <button className={'action-pill' + (original ? ' active' : '')} disabled={!selection || filmCanvas} onClick={() => setOriginal(!original)} title={filmCanvas ? tz('Use Framing to view the source with Film Edge or Date Back.', '使用取景功能查看带片边或日期后背的原始画面。') : tz('Show the current decode, before film simulation (hold Space).', '显示当前解码、未经胶片模拟的画面（按住空格键）。')}>
            {t('actionOriginal')}
          </button>
        </div>
        <div className="topbar-group topbar-display-group">
          <button className="zoom-pill" data-testid="ai-assistant-button" aria-label={tz('AI assistant','AI 助手')}
            title={tz('AI grading assistant · connect OpenAI or DeepSeek','AI 调色助手 · 连接 OpenAI 或 DeepSeek')}
            onClick={()=>{settingsStore.getState().set('settingsPage','agents');setPages({settingsOpen:true});}}>AI</button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button className="zoom-pill" title={previewHelp}
                aria-label={tz('Preview gamut', '预览色域')} data-testid="preview-gamut">{previewLabel}</button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu" sideOffset={4}>
                {(['auto', 'srgb', 'display-p3'] as PreviewGamut[]).map((gamut) => (
                  <DropdownMenu.Item key={gamut} className="menu-item" onSelect={() => settingsStore.getState().set('previewGamut', gamut)}>
                    <span className="check">{previewGamut === gamut ? '✓' : ''}</span>
                    {gamut === 'auto' ? tz('Automatic', '自动') : gamut === 'srgb' ? 'sRGB' : 'Display P3'}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <button className={'icon-btn' + (comparing ? ' active' : '')} style={{ width: 34 }} disabled={!selection || filmCanvas} onClick={toggleCompare} title={filmCanvas ? tz('Before/after is unavailable on the film canvas.', '胶片画布暂不支持前后对照。') : t('helpBeforeAfter') + ' (Y)'}>
            <BeforeAfter />
          </button>
        </div>
        <div className="topbar-group">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild disabled={zoomLocked}>
              <button className="zoom-pill" title={view.fit ? tz('Fitted to the window (,)', '适合窗口（,）') : tz('Zoom', '缩放')} data-testid="zoom-pill">
                {selection ? `${pct}\u00a0%` : '—'}
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu" sideOffset={4}>
                <DropdownMenu.Item className="menu-item" onSelect={zoomToFit}>
                  <span className="check">{view.fit ? '✓' : ''}</span>
                  {t('helpFit')}
                </DropdownMenu.Item>
                {[0.25, 0.5, 1, 2, 4].map((f) => (
                  <DropdownMenu.Item key={f} className="menu-item" onSelect={() => zoomTo(f)}>
                    <span className="check">{!view.fit && view.zoom === f ? '✓' : ''}</span>
                    {f * 100} %
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <button className="icon-btn" disabled={zoomLocked || !selection} title={t('helpZoomOut') + ' (Ctrl+−)'} onClick={() => zoomStep(-1, currentFitZoom)}>
            <ZoomOut />
          </button>
          <button className="icon-btn" disabled={zoomLocked || !selection} title={t('helpZoomIn') + ' (Ctrl++)'} onClick={() => zoomStep(1, currentFitZoom)}>
            <ZoomIn />
          </button>
          <button className="icon-btn" title={rightCollapsed ? t('helpEditRailShow') : t('helpEditRailHide')} onClick={() => settingsStore.getState().set('rightCollapsed', !rightCollapsed)}>
            <SidebarRight />
          </button>
        </div>
      </div>
      <div className="topbar-info">
        <span className="bar-status" data-testid="status" title={status || info}>
          {developing ? '⏳ ' : ''}
          {status || info}
        </span>
        {externalConflict && <button className="pill-menu" data-testid="reload-external" onClick={() => void reloadExternalEdits()}>
          {tz('Reload external edits…', '重新加载外部编辑…')}
        </button>}
        <div className="context-input-options"><RawDevelopmentControl key={engine ?? 'no-engine'} /></div>
      </div>
    </div>
  );
}
