// EditorWindow.tsx — three regions and a filmstrip (ARCHITECTURE §7.1):
// Film and Print (left) | top bar + canvas + filmstrip | Parameters (right).

import { Canvas } from '../canvas/Canvas';
import { LeftRail } from '../panels/LeftRail';
import { RightRail } from '../panels/RightRail';
import { useSettings } from '../state/settings';
import { importPreviews, useSession, copySettings, pasteSettings, zoomToFit, zoomTo } from '../state/session';
import { PreviewBuildStatus } from './PreviewBuildStatus';
import {ImportProgress} from './OperationProgress';
import{UpdateNotice}from'./UpdateNotice';
import { Filmstrip } from './Filmstrip';
import { TopBar } from './TopBar';
import { AboutDialog, HostFailure, SettingsDialog } from './Dialogs';
import { DropImportDialog } from './DropImportDialog';
import { ExportPage } from '../export/ExportPage';
import { PanelResize } from '../controls/PanelResize';
import { lazy, Suspense, useEffect } from 'react';
import { PhotoContextMenu } from './PhotoContextMenu';
import { libraryStore } from '../lighttable/library';
import { useLighttable } from '../lighttable/review';
import { tz } from '../i18n';
import { FilmShelf } from './FilmShelf';
import { CaptureBar, StudioTools } from './StudioTools';
import { useStudioLayout } from '../state/studioLayout';
import { WorkspaceHeader } from './WorkspaceHeader';
import { useTutorial } from '../state/tutorial';
import { StyleLibraryDialog } from '../panels/StylesSection';
import { ExportTaskStatus } from './ExportTaskStatus';
import { RendererChoice } from './RendererChoice';

// Loading the editor does not initialize the review image pool or viewer UI.
const Lighttable = lazy(() => import('../lighttable/Lighttable').then((module) => ({ default: module.Lighttable })));
const TutorialDialog = lazy(() => import('./TutorialDialog').then(module => ({ default: module.TutorialDialog })));

export function EditorWindow() {
  const left = useSettings((s) => s.leftCollapsed);
  const right = useSettings((s) => s.rightCollapsed);
  const strip = useSettings((s) => s.filmstripCollapsed);
  const paired = useSession(s => !!s.pair);
  const immersive = useStudioLayout(s => s.immersive);
  const drawer = useStudioLayout(s => s.drawer);
  const cropping = useSession(s => s.tool === 'crop');
  const instant = useSession(s => s.catalog.isInstant(s.sidecar.params.filmStock));
  const activeDrawer = immersive ? cropping ? 'crop' : drawer : null;
  const batch = useSession((s) => s.batchExporting);
  const choosing = useSession(s => s.hostState.phase === 'choosing');
  const reviewing = useLighttable((s) => s.open);
  const tutorial = useTutorial(s => s.open);
  const frames=useSession(s=>s.frames),selection=useSession(s=>s.selection),clipboard=useSession(s=>s.clipboard);
  useEffect(()=>{if(frames.length)void libraryStore.getState().init(frames);},[frames]);
  useEffect(() => {
    if (immersive && (paired || !selection)) useStudioLayout.setState({ immersive: false, drawer: null });
    else if (drawer === 'instant' && !instant) useStudioLayout.setState({ drawer: null });
  }, [immersive, paired, selection, drawer, instant]);
  const file=frames.find(f=>f.path===selection)??null;
  return (
    <>
      <div
        className="editor studio-workspace"
        data-view={immersive ? 'immersive' : 'edit'}
        data-drawer={immersive ? activeDrawer ?? 'none' : undefined}
        inert={reviewing || choosing}
        style={{ ['--left-col' as string]: left ? '0px' : 'var(--left-width)', ['--right-col' as string]: right ? '0px' : 'var(--right-width)', pointerEvents: batch ? 'none' : undefined }}
        data-testid="editor"
      >
        <WorkspaceHeader />
        {left && activeDrawer !== 'crop' && activeDrawer !== 'history' && activeDrawer !== 'instant' ? <div className="rail-space" /> : <LeftRail />}
        <main className="centre" style={{ position: 'relative' }}>
          {!left && !immersive && <PanelResize side="left" />}
          {!right && !immersive && <PanelResize side="right" />}
          <TopBar />
          <ImportProgress/>
          <PhotoContextMenu file={batch?null:file} actions={[
            {label:tz('Copy settings','复制设置'),run:copySettings},
            {label:tz('Paste settings','粘贴设置'),disabled:!clipboard,run:()=>void pasteSettings()},
            {label:tz('Fit photo','适合窗口'),run:zoomToFit},
            {label:tz('View at 100%','以 100% 查看'),run:()=>zoomTo(1)},
          ]}><div className="canvas-menu-surface"><Canvas /></div></PhotoContextMenu>
          <PreviewBuildStatus queue={importPreviews} />
          {file && !paired && !immersive && <CaptureBar file={file} />}
          {!strip && !immersive && <Filmstrip />}
          <HostFailure />
        </main>
        {right && activeDrawer !== 'inspector' ? <div className="rail-space" /> : <RightRail />}
        {immersive && <StudioTools />}
        {immersive && !reviewing && <FilmShelf />}
      </div>
      <SettingsDialog />
      <RendererChoice />
      <StyleLibraryDialog />
      <ExportTaskStatus />
      <AboutDialog />
      <ExportPage />
      <DropImportDialog />
      <UpdateNotice/>
      {tutorial && <Suspense fallback={null}><TutorialDialog /></Suspense>}
      {reviewing && <Suspense fallback={<div className="dialog-overlay" role="status">{tz('Opening lighttable…', '正在打开观片台…')}</div>}><Lighttable /></Suspense>}
    </>
  );
}
