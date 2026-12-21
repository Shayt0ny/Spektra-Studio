import {HelpNote} from '../controls/HelpBubble';
// LeftRail.tsx — "Film and Print" (`Panels/LeftPanel.swift`):
// The navigator stays in view; Materials, Looks and History are independent
// resource pages. Their order is a workspace choice, not processing order.
// Everything in Materials runs in the engine except Crop (geometry, one draw).

import { useEffect, useRef } from 'react';
import { ScrubSlider, Section, ToggleRow, PillMenu, Checkbox, signed } from '../controls/controls';
import { FlipH, FlipV, RotateLeft, RotateRight } from '../controls/icons';
import { t, tz } from '../i18n';
import {
  copySettings,
  pasteSettings,
  setGeometry,
  setPages,
  setParams,
  selectFilmStock,
  selectResearchMaterial,
  resetFilmStock,
  toggleNoFilm,
  selectPrintStock,
  syncSettings,
  useSession,
  zoomToFit,
  sessionStore,
  setView,
  setTool,
  changeFilmBody,
  advanceFilm,
  flipFilmGate,
  enlargerParams,
  setEnlarger,
  resetEnlarger,
  updatePair,
  canMakePair,
  makePair,
} from '../state/session';
import { EDGE_FORMATS, dateCamera, dateEffective, datePrints, edgeEffective, stockSupportsEdge } from '@shared/filmEdge';
import {UpstreamControls,ContrastMaskSection} from './UpstreamControls';
import { CLIPBOARD_GROUPS, type ClipboardGroup } from '@shared/clipboard';
import {
  CROP_ASPECT_PICKER,
  type CropAspect,
  aspectCanonical,
  aspectHasOrientation,
  aspectIsPortrait,
  aspectLabel,
  aspectTransposed,
  outputSize,
  straightened,
  turned,
  withAspect,
} from '@shared/geometry';
import { clamp, paperDevelopmentAvailable } from '@shared/params';
import { useOutput } from '../canvas/output';
import { paintOutput } from '../canvas/colorSpace';
import { StockList } from './StockList';
import { unsupportedReason } from './gate';
import { PairSection } from './PairSection';
import { StockCombinations } from './StockCombinations';
import { StylesSection } from './StylesSection';
import { HistorySection } from './HistorySection';
import { ResearchMaterials, ResearchNotice } from './ResearchMaterials';
import { InstantPaperSection } from './InstantPaperSection';
import { MaterialDetailSection } from './MaterialDetailSection';
import { isRetiredResearchPaper } from '@shared/retiredMaterials';
import {PaperGradeControl} from './PaperGradeControl';
import { useStudioLayout } from '../state/studioLayout';
import { settingsStore, useSettings } from '../state/settings';

type ResourceTab = 'materials' | 'looks' | 'history';

export function LeftRail() {
  const instant=useSession(s => s.catalog.isInstant(s.sidecar.params.filmStock));
  const storedTab = useSettings(s => s.resourceTab ?? 'materials');
  const tool = useSession(s => s.tool);
  const immersive = useStudioLayout(s => s.immersive);
  const drawer = useStudioLayout(s => s.drawer);
  const resourceTab = immersive ? (tool === 'crop' || drawer === 'instant' ? 'materials' : drawer === 'history' ? 'history' : storedTab) : storedTab;
  const tabs: { id: ResourceTab; label: string }[] = [
    { id: 'materials', label: tz('Materials', '材料') },
    { id: 'looks', label: tz('Looks', '风格') },
    { id: 'history', label: tz('History', '历史') },
  ];
  useEffect(() => {
    // C and the canvas crop tool must reveal their inspector even if the
    // photographer was browsing history. Switching pages never resets crop.
    if (!immersive && tool === 'crop' && settingsStore.getState().resourceTab !== 'materials')
      settingsStore.getState().set('resourceTab', 'materials');
  }, [tool, immersive]);
  return (
    <aside className="rail left studio-resources" data-testid="left-rail">
      <div className="resource-navigator"><NavigatorSection /></div>
      <nav className="resource-tabs" role="tablist" aria-label={tz('Photo resources', '照片资源')}>
        {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab"
          id={`resource-tab-${tab.id}`} data-testid={`resource-tab-${tab.id}`}
          aria-selected={resourceTab === tab.id} aria-controls={`resource-page-${tab.id}`}
          tabIndex={resourceTab === tab.id ? 0 : -1}
          onClick={() => settingsStore.getState().set('resourceTab', tab.id)}
          onKeyDown={event => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            let next: ResourceTab | undefined;
            if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length]!.id;
            else if (event.key === 'ArrowLeft') next = tabs[(index + tabs.length - 1) % tabs.length]!.id;
            else if (event.key === 'Home') next = tabs[0]!.id;
            else if (event.key === 'End') next = tabs[tabs.length - 1]!.id;
            else if (event.key === ' ' || event.key === 'Enter') next = tab.id;
            if (!next) return;
            event.preventDefault(); event.stopPropagation();
            settingsStore.getState().set('resourceTab', next);
            event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-testid=resource-tab-${next}]`)?.focus();
          }}>{tab.label}</button>)}
      </nav>
      <div className="rail-scroll">
        <div className="resource-page" id="resource-page-materials" data-resource-page="materials" role="tabpanel"
          aria-labelledby="resource-tab-materials" hidden={resourceTab !== 'materials'} tabIndex={0}>
          <PairSection />
          <FilmSection />
          {instant && <InstantPaperSection />}
          <MaterialDetailSection />
          <PrintSection /><ContrastMaskSection/><UpstreamControls group="print"/><UpstreamControls group="edge"/>
          <div className="resource-heading">{tz('Print & framing', '印放与构图')}</div>
          <EnlargerSection />
          <CropSection />
          {!instant && <><FilmEdgeSection /><DateBackSection /></>}
          <ResearchMaterials />
        </div>
        <div className="resource-page" id="resource-page-looks" data-resource-page="looks" role="tabpanel"
          aria-labelledby="resource-tab-looks" hidden={resourceTab !== 'looks'} tabIndex={0}>
          <div className="resource-heading">{tz('Your starting points', '风格与起点')}</div>
          <StylesSection />
          <StockCombinations />
          <ClipboardSection />
        </div>
        <div className="resource-page" id="resource-page-history" data-resource-page="history" role="tabpanel"
          aria-labelledby="resource-tab-history" hidden={resourceTab !== 'history'} tabIndex={0}>
          <HistorySection />
        </div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- Navigator

function NavigatorSection() {
  const out = useOutput();
  const view = useSession((s) => s.view);
  const canvasPx = useSession((s) => s.canvasPx);
  const native = useSession((s) => s.nativeSize);
  const geometry = useSession((s) => s.sidecar.geometry);
  const rawEditing=useSession(s=>s.rawEditing);
  const o = native ? rawEditing?native:outputSize(geometry, native) : null;
  // The part of the output the canvas shows, in output uv.
  const vis =
    o && !view.fit
      ? (() => {
          const w = Math.min(1, canvasPx.width / (o.width * view.zoom));
          const h = Math.min(1, canvasPx.height / (o.height * view.zoom));
          return { x: clamp(view.cx - w / 2, 0, 1 - w), y: clamp(view.cy - h / 2, 0, 1 - h), w, h };
        })()
      : null;
  const pan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!o || !out) return;
    const r = e.currentTarget.getBoundingClientRect();
    // The output is letterboxed inside the well (object-fit: contain).
    const k = Math.min(r.width / out.width, r.height / out.height);
    const ox = (r.width - out.width * k) / 2;
    const oy = (r.height - out.height * k) / 2;
    const u = clamp((e.clientX - r.left - ox) / (out.width * k), 0, 1);
    const v = clamp((e.clientY - r.top - oy) / (out.height * k), 0, 1);
    const s = sessionStore.getState().view;
    setView({ fit: false, zoom: s.fit ? Math.max(1, sessionStore.getState().fitZoom * 2) : s.zoom, cx: u, cy: v });
  };
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    if (!out) {
      c.width = 1;
      c.height = 1;
      return;
    }
    paintOutput(c, out);
  }, [out]);
  return (
    <Section id="navigator" title={t('sectionNavigator')}>
      <div className="navigator" data-testid="navigator" onPointerDown={pan} onPointerMove={(e) => e.buttons === 1 && pan(e)}>
        <canvas ref={ref} key={out?.colorSpace ?? 'srgb'} />
        {vis && out && <NavigatorBox vis={vis} aspect={out.width / out.height} />}
        <button className="navigator-fit" onClick={zoomToFit} title={tz('Fit (,)', '适合窗口（,）')}>
          {view.fit ? t('helpFit') : `${Math.round(view.zoom * 100)} %`}
        </button>
      </div>
    </Section>
  );
}

function NavigatorBox({ vis, aspect }: { vis: { x: number; y: number; w: number; h: number }; aspect: number }) {
  // Drawn in the well's own box: the picture's letterbox is computed by CSS
  // with a percentage-based inner frame of the same aspect.
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
      <div style={{ position: 'relative', aspectRatio: String(aspect), maxWidth: '100%', maxHeight: '100%', width: aspect >= 203 / 183 ? '100%' : 'auto', height: aspect >= 203 / 183 ? 'auto' : '100%' }}>
        <div
          style={{
            position: 'absolute',
            left: `${vis.x * 100}%`,
            top: `${vis.y * 100}%`,
            width: `${vis.w * 100}%`,
            height: `${vis.h * 100}%`,
            border: '1px solid var(--accent)',
          }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Clipboard

const GROUP_LABEL: Record<ClipboardGroup, () => string> = {
  filmAndPaper: () => t('clipFilmAndPaper'),
  exposure: () => t('clipExposure'),
  whiteBalance: () => t('clipWhiteBalance'),
  rawExposure:()=>tz('RAW exposure','RAW 曝光'),
  rawTemperature:()=>tz('RAW temperature','RAW 色温'),
  rawTint:()=>tz('RAW tint','RAW 色调'),
  rawCurve:()=>tz('RAW curve / camera curve','RAW 曲线／相机曲线'),
  rawTone:()=>tz('Other RAW tone and colour','RAW 其他影调与色彩'),
  enlargerFilters:()=>tz('Enlarger colour filters','放大机滤色'),
  filmEffects: () => t('clipFilmEffects'),
  printEffects: () => t('clipPrintEffects'),
  scenePlacement: () => t('clipScenePlacement'),
  postOther:()=>tz('Other finish tone and colour','成片其他影调与色彩'),
  postExposure:()=>tz('Finish exposure','成片曝光'),postTemperature:()=>tz('Finish temperature','成片色温'),postTint:()=>tz('Finish tint','成片色调'),postCurve:()=>tz('Finish curves','成片曲线'),
  watermarks:()=>tz('Signature / logo','签名／Logo'), optics:()=>tz('Optics / print renderer','光学／印相方式'),
  postDevelopment: () => tz('Post-Dev grade','显影后调色'),
};

function ClipboardSection() {
  const groups = useSession((s) => s.clipboardGroups);
  const clip = useSession((s) => s.clipboard);
  const picked = useSession((s) => s.picked);
  const selection = useSession((s) => s.selection);
  const others = picked.filter((p) => p !== selection).length;
  const toggle = (g: ClipboardGroup) =>
    setPages({ clipboardGroups: groups.includes(g) ? groups.filter((x) => x !== g) : CLIPBOARD_GROUPS.filter((x) => x === g || groups.includes(x)) });
  return (
    <Section id="clipboard" title={t('sectionClipboard')} defaultCollapsed>
      {CLIPBOARD_GROUPS.map((g) => (
        <div className="row toggle-row" key={g}>
          <span className="row-label">{GROUP_LABEL[g]()}</span>
          <Checkbox on={groups.includes(g)} onChange={() => toggle(g)} label={GROUP_LABEL[g]()} />
        </div>
      ))}
      <div className="row clipboard-actions">
        <button className="btn" disabled={!selection || !groups.length} onClick={copySettings} title={t('clipCopyHelp')}>
          {t('clipCopy')}
        </button>
        <button className="btn" disabled={!clip || !selection} onClick={() => void pasteSettings()}>
          {others > 0 ? t('clipPasteTo').replace('%d', String(others + 1)) : t('clipPaste')}
        </button>
        <button className="btn" disabled={!selection || others === 0 || !groups.length} onClick={() => void syncSettings()}>
          {others > 0 ? t('clipSyncTo').replace('%d', String(others)) : t('clipSync')}
        </button>
      </div>
      <div className="caption">{clip ? tz(`Holds: ${clip.sourceName} · ${clip.groups.length} groups`, `内容：${clip.sourceName} · ${clip.groups.length} 组`) : t('clipEmpty')}</div>
    </Section>
  );
}

// --------------------------------------------------------------------- Film

function FilmSection() {
  const catalog = useSession((s) => s.catalog);
  const film = useSession((s) => s.sidecar.params.filmStock);
  const noFilm = useSession((s) => s.sidecar.noFilm);
  const canBypass = useSession((s) => s.gate.noFilm && !s.pair && !!s.selection && !s.batchExporting);
  const supportsBypass = useSession((s) => s.gate.noFilm);
  const pair = useSession(s => !!s.pair);
  const rows = catalog.filmGroups().flatMap((g) => [
    { id: '__g' + g.title, name: g.title === 'Research' ? tz('Test materials', '测试版材料') : g.title === 'Positive' ? t('filmGroupPositive') : g.title === 'Black & White' ? tz('Black & White', '黑白') : t('filmGroupNegative'), header: true },
    ...g.films.map((f) => ({ id: f.id, name: f.name, cine: f.use === 'cine', research: f.research, cover: catalog.coverURL(f.id),
      disabled: !!f.research && pair, reason: tz('Single-photo studies only.', '研究版本暂仅支持单张照片。') })),
  ]);
  // The header's arrow and the menu item say the same thing in words (FilmSection.swift, §8.3).
  const resetHelp = tz('Reset the film stock to Portra 400', '将胶片重置为 Portra 400');
  return (
    <Section
      id="film"
      title={t('sectionFilm')}
      onReset={resetFilmStock}
      resetHelp={resetHelp}
      menu={[
        { label: tz("Don't Apply Film Simulation", '不应用胶片模拟'), checked: noFilm,
          disabled: !canBypass, onSelect: toggleNoFilm, testId: 'no-film-toggle' },
        { label: resetHelp, onSelect: resetFilmStock, divider: true },
        {
          label: t('helpUseFilmPaper'),
          disabled: !catalog.stock(film)?.targetPrint,
          onSelect: () => {
            const tp = catalog.stock(film)?.targetPrint;
            if (tp) selectPrintStock(tp);
          },
        },
      ]}
    >
      <StockList rows={rows} selected={film} onSelect={selectFilmStock} testId="film-list" />
      <ResearchNotice stock={catalog.stock(film)} />
      {noFilm && <p className="caption compact-panel-status" data-testid="no-film-state">{supportsBypass ? tz('Film simulation off', '胶片模拟已关闭') : tz('This engine cannot show the saved source view.', '当前引擎无法显示已存无胶片视图。')}</p>}
      {noFilm && <HelpNote data-testid="no-film-help">{supportsBypass
        ? tz('Film simulation is off. Post-processing and crop still apply.', '已关闭胶片模拟，后期调整与裁剪仍然生效。')
        : tz('This engine cannot show this saved source view. Choose a film to restore simulation.', '当前引擎无法显示保存的无胶片视图，请选择胶片以恢复模拟。')}</HelpNote>}
    </Section>
  );
}

// ----------------------------------------------------- Film Edge, Date Back

function FilmEdgeSection() {
  const availableGate = useSession((s) => s.gate);
  const instant = useSession(s => s.catalog.isInstant(s.sidecar.params.filmStock));
  const gate = instant ? { ...availableGate, overscan: false } : availableGate;
  const fe = useSession((s) => s.sidecar.params.filmEdge);
  const stock = useSession((s) => s.catalog.stock(s.sidecar.params.filmStock));
  const tool = useSession((s) => s.tool);
  const selection = useSession((s) => s.selection);
  const pair = useSession((s) => s.pair);
  const reason = unsupportedReason('overscan', gate.overscan);
  const set = (patch: Partial<typeof fe>) => { if (gate.overscan) setParams((p) => ({ ...p, filmEdge: { ...p.filmEdge, ...patch } })); };
  const off = !gate.overscan || !fe.active;
  return (
    <Section id="filmEdge" title={t('sectionFilmEdge')} unsupported={reason}>
      <ToggleRow label={t('sectionFilmEdge')} on={fe.active} disabled={!gate.overscan} reason={reason ?? undefined} onChange={(v) => set({ active: v })} testId="film-edge-enable" />
      {!pair&&<ToggleRow label={tz('Frame follows crop','片边跟随裁剪')} on={fe.followCrop} disabled={off} onChange={followCrop=>set({followCrop})} testId="film-edge-follow-crop"/>}
      {!pair&&fe.followCrop&&<HelpNote>{tz('The chosen crop keeps its framing; the film border surrounds it. Turn off to lock the physical camera-gate ratio.','保留已选裁剪构图，在外侧生成片边；关闭后才锁定真实相机片窗比例。')}</HelpNote>}
      <PillMenu
        label={t('edgeFormat')}
        value={fe.format}
        disabled={off || !!pair}
        options={EDGE_FORMATS.map((v) => ({ value: v.id, label: v.id === '135_half' ? tz('Half frame', '半格') : v.label, group: v.gauge, disabled: !stockSupportsEdge(stock, v.id) }))}
        onChange={(v) => set({ format: v })}
        testId="film-edge-format"
      />
      <PillMenu
        label={t('edgeView')}
        value={fe.view}
        disabled={off}
        options={[
          { value: 'strip', label: t('edgeViewStrip') },
          { value: 'filed', label: t('edgeViewFiled') },
        ]}
        onChange={(v) => set({ view: v })}
      />
      {!pair && <div className="row"><span className="row-label">{tz('Framing', '取景')}</span>
        <button className="pill-menu" disabled={off || !selection} onClick={() => setTool(tool === 'crop' ? 'select' : 'crop')}>{tool === 'crop' ? tz('Done', '完成') : tz('Frame', '取景')}</button>
        <button className="icon-btn" disabled={off || !selection || fe.followCrop} onClick={flipFilmGate} title={fe.followCrop?tz('Use the crop Portrait control.','跟随裁剪时请使用裁剪的竖向开关。'):tz('Swap gate orientation', '切换片窗横竖方向')}>↔</button></div>}
      {!pair && fe.format === '135_half' && <button className="pill-menu" disabled={off || !canMakePair()} onClick={() => void makePair(true)}>{tz('Add a second half frame…', '添加第二张半格照片…')}</button>}
      <PillMenu label={tz('Gate', '片窗')} value={fe.gate} disabled={off} options={[
        ['auto', tz('Camera', '跟随机身')], ['square', tz('Square', '直角')], ['rounded', tz('Rounded', '圆角')], ['eared', tz('Eared', '耳形')], ['shouldered', tz('Shouldered', '肩形')], ['kicked', tz('Kicked', '偏斜')],
      ].map(([value, label]) => ({ value: value!, label: label! }))} onChange={(v) => set({ gate: v })} />
      <PillMenu label={tz('Perforations', '齿孔')} value={fe.holes} disabled={off} options={[{ value: 'white', label: tz('White', '白色') }, { value: 'black', label: tz('Black', '黑色') }]} onChange={(v) => set({ holes: v })} />
      <div className="row"><span className="row-label">{tz('Camera body', '机身')} <span className="num">{fe.cameraSeed}</span></span><button className="pill-menu" disabled={off} onClick={changeFilmBody}>{tz('Another', '换一台')}</button></div>
      <div className="row"><span className="row-label">{tz('Film advance', '过片')}</span><button className="pill-menu" disabled={off} onClick={advanceFilm}>{tz('Another', '再过一格')}</button></div>
      <ScrubSlider label={tz('Frame number', '帧号')} sublabel={tz('0 = automatic', '0 = 自动')} value={fe.frameNumber} disabled={off} range={[0, 99]} snap={1} format={(v) => String(Math.round(v))} onChange={(v) => set({ frameNumber: Math.round(v) })} />
      <ScrubSlider label={t('edgeFog')} value={fe.fog} disabled={off} range={[0, 4]} zero={1} onChange={(v) => set({ fog: v })} />
      <ScrubSlider label={t('edgeLeaks')} value={fe.leaks} disabled={off} range={[0, 4]} onChange={(v) => set({ leaks: v })} />
      {fe.active && <p className="caption">{fe.edgeText}{fe.fNumber > 0 ? ` · f/${fe.fNumber}` : ''}</p>}
    </Section>
  );
}

function DateBackSection() {
  const availableGate = useSession((s) => s.gate);
  const instant = useSession(s => s.catalog.isInstant(s.sidecar.params.filmStock));
  const gate = instant ? { ...availableGate, dateImprint: false } : availableGate;
  const d = useSession((s) => s.sidecar.params.dateBack);
  const edge = useSession((s) => s.sidecar.params.filmEdge);
  const reason = unsupportedReason('date_imprint', gate.dateImprint);
  const set = (patch: Partial<typeof d>) => { if (gate.dateImprint) setParams((p) => ({ ...p, dateBack: { ...p.dateBack, ...patch } })); };
  const camera = dateCamera(d, edge, gate), off = !gate.dateImprint || !d.active;
  const medium = camera?.gauge === '120';
  const effective = dateEffective(d, edge, gate);
  const custom = d.customDateTime != null;
  const initialClock = () => {
    const now = new Date(), pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  };
  return (
    <Section id="dateBack" title={t('sectionDateBack')} unsupported={reason}>
      <ToggleRow label={t('dateImprint')} on={d.active} disabled={!gate.dateImprint} reason={reason ?? undefined} onChange={(v) => set({ active: v })} testId="date-back-enable" />
      <PillMenu
        label={t('dateFace')}
        value={d.face}
        disabled={off}
        options={[
          { value: 'lcd', label: 'LCD' },
          { value: 'dots', label: t('dateFaceDots') },
          { value: 'data', label: t('dateFaceData') },
        ].map((v) => ({ ...v, disabled: !datePrints(v.value, d, edge, gate) }))}
        onChange={(v) => set({ face: v })}
      />
      <PillMenu label={tz('Date order', '日期顺序')} value={d.order} disabled={off || d.face === 'data'} options={[{ value: 'japan', label: tz('Year month day', '年 月 日') }, { value: 'us', label: tz('Month day year', '月 日 年') }]} onChange={(v) => set({ order: v })} />
      <PillMenu label={tz('Imprint content', '显示内容')} value={d.content ?? 'date'} disabled={off || d.face === 'data'}
        options={[{ value: 'date', label: tz('Date', '日期') }, { value: 'time', label: tz('Time', '时间') }, { value: 'date_time', label: tz('Date and time', '日期和时间') }]}
        onChange={content => set({ content, customText: null })} testId="date-back-content" />
      <ToggleRow label={tz('Custom date and time', '自定义日期时间')} on={custom} disabled={off || d.face === 'data'}
        onChange={on => set({ customDateTime: on ? initialClock() : null, customText: null })} testId="date-back-custom" />
      {custom && <label className="row"><span className="row-label">{tz('Date / time', '日期／时间')}</span>
        <input type="datetime-local" className="date-time-input" aria-label={tz('Custom date and time', '自定义日期时间')}
          value={d.customDateTime ?? ''} disabled={off || d.face === 'data'} data-testid="date-back-datetime"
          onChange={e => set({ customDateTime: e.target.value, customText: null })} /></label>}
      <ToggleRow label={tz('Shooting data', '拍摄数据')} on={d.withData} disabled={off || d.face === 'data' || !datePrints('data', d, edge, gate)} onChange={(v) => set({ withData: v })} />
      <PillMenu label={tz('Placement', '位置')} value={d.placement} disabled={off || medium || d.face === 'data'} options={[{ value: 'frame', label: tz('In picture', '画面内') }, { value: 'rebate', label: tz('Film margin', '片边'), disabled: !edgeEffective(edge, gate) }]} onChange={(v) => set({ placement: v })} />
      {!medium && d.face !== 'data' && <PillMenu
        label={t('dateCorner')}
        value={d.corner}
        disabled={off}
        options={['br', 'bl', 'tr', 'tl'].map((v) => ({ value: v, label: v.toUpperCase() }))}
        onChange={(v) => set({ corner: v })}
      />}
      <ScrubSlider label={t('dateSize')} value={d.size} disabled={off} range={[0.4, camera?.id === '135_half' && d.face === 'data' ? 1 : 3]} zero={1} snap={.1}
        format={v => `${Math.round(v * 100)} %`} parse={v => Number.parseFloat(v) / 100} onChange={(v) => set({ size: v })} testId="date-back-size" />
      <ScrubSlider label={t('dateBrightness')} sublabel={t('dateStops')} value={d.brightnessEV} disabled={off} range={[-2, 8]} zero={3.5} onChange={(v) => set({ brightnessEV: v })} />
      {d.active && effective && <p className="caption" data-testid="date-back-readout">{d.customText ?? (d.text || tz('No capture date or shooting data in this file.', '文件没有拍摄日期或拍摄数据。'))}{medium ? tz(' · Prints on the film margin', ' · 印在片边') : ''}</p>}
      {d.active && !effective && <HelpNote>{tz('This camera/placement needs a compatible Film Edge. Panoramic formats have no date back.', '此机型或位置需要兼容的片边；全景画幅没有日期后背。')}</HelpNote>}
    </Section>
  );
}

// -------------------------------------------------------------------- Print

const POSITIVE_ID = '__positive';
const DIGITAL_ID = '__digital';
const DIVERE_ID = '__divere5219';

function PrintSection() {
  const retiredPaper = useSession(s => {
    const previous = s.sidecar.raw.params;
    return previous && typeof previous === 'object' && isRetiredResearchPaper((previous as Record<string,unknown>).printStock);
  });
  const catalog = useSession((s) => s.catalog);
  const p = useSession((s) => s.sidecar.params);
  const gate = useSession((s) => s.gate);
  const positive = catalog.isPositive(p.filmStock);
  const instant = catalog.isInstant(p.filmStock);
  const positiveReason = t('reasonPositiveFilmDisablesPaper');
  const silverPaper = catalog.isMonochrome(p.printStock);
  const noFilm = useSession((s) => s.sidecar.noFilm);
  const pair = useSession(s => !!s.pair);
  const diReason = unsupportedReason('digital_intermediate', gate.digitalIntermediate);
  const rows = [
    ...catalog.paperGroups().flatMap((g) =>
      g.papers.length
        ? [
            { id: '__g' + g.title, name: g.title === 'Research' ? tz('Test materials', '测试版材料') : g.title === 'Still' ? t('printGroupStill') : t('printGroupCine'), header: true },
            ...g.papers.map((s) => ({ id: s.id, name: s.name, cine: s.use === 'cine', research: s.research,
              disabled: positive || !catalog.canPrint(p.filmStock, s.id) || !!s.research && pair,
              reason: positive ? positiveReason : s.monochrome
                ? tz('A black-and-white paper. Choose a black-and-white film to print on it.', '黑白相纸，需要选择黑白胶片。')
                : tz('A colour paper. A black-and-white film prints on a black-and-white paper.', '彩色相纸；黑白胶片需印放在黑白相纸上。'),
            })),
          ]
        : [],
    ),
    { id: '__gDigital', name: t('printGroupDigital'), header: true },
    { id: DIGITAL_ID, name: t('printDigitalIntermediate'), disabled: positive || !!diReason, reason: diReason ?? positiveReason },
    { id: '__gPositive', name: tz('Positive', '正片'), header: true },
    { id: POSITIVE_ID, name: t('printNone') },
  ];
  const selected = p.scanFilm || positive ? POSITIVE_ID : p.digitalIntermediate && gate.digitalIntermediate ? DIGITAL_ID : p.printStock;
  return (
    <><Section id="print" title={t('sectionPrint')}>
      {instant ? <p className="caption" data-stock={POSITIVE_ID}>{tz('Integrated receiving layer · no additional paper required', '自带一体式收像层，无需搭配其他相纸。')}</p> : <StockList
        rows={rows}
        selected={selected}
        testId="paper-list"
        onSelect={(id) => {
          if (id === POSITIVE_ID) setParams((q) => ({ ...q, scanFilm: true, digitalIntermediate: false, divereInversion: false }));
          else if (id === DIGITAL_ID) setParams((q) => ({ ...q, scanFilm: false, digitalIntermediate: true, divereInversion: false }));
          else if (id === DIVERE_ID) setParams((q) => ({ ...q, scanFilm: false, digitalIntermediate: false, divereInversion: true }));
          else if (catalog.stock(id)?.research) selectResearchMaterial(id);
          else selectPrintStock(id);
        }}
      />}
      {!p.scanFilm && <ResearchNotice stock={catalog.stock(p.printStock)} />}
      <PaperGradeControl/>
      {!!retiredPaper && <><p className="caption compact-panel-status" data-testid="retired-paper-notice" role="alert">{tz('Photo uses a removed test paper', '此照片使用了已移除的测试相纸')}</p><HelpNote>{tz('This photo used a removed test paper. Review the current paper and tone before export.', '此照片曾使用已移除的测试相纸，请复查当前相纸与影调。')}</HelpNote></>}
    </Section>
    <Section id="printProcess" title={tz('Print & scanner settings', '冲印与扫描设置')} defaultCollapsed>
      <ToggleRow label={t('printEffects')} on={p.printEffects} onChange={(v) => setParams((q) => ({ ...q, printEffects: v }))} />
      <ToggleRow label={tz('Scanner white-point correction', '扫描白点校正')} on={p.scannerWhiteCorrection} disabled={p.scanFilm || positive || p.digitalIntermediate} reason={tz('Available for paper prints.', '仅适用于相纸扫描。')} onChange={(v) => setParams((q) => ({ ...q, scannerWhiteCorrection: v }))} testId="scanner-white" />
      <ToggleRow label={tz('Scanner black-point correction', '扫描黑点校正')} on={p.scannerBlackCorrection} disabled={p.scanFilm || positive || p.digitalIntermediate} reason={tz('Available for paper prints.', '仅适用于相纸扫描。')} onChange={(v) => setParams((q) => ({ ...q, scannerBlackCorrection: v }))} testId="scanner-black" />
      <ScrubSlider label={tz('Scanner lens blur (px)', '扫描镜头模糊（像素）')} value={p.scannerLensBlur} range={[0, 20]} zero={0} snap={.1} format={(v) => v.toFixed(1)} disabled={!p.printEffects} onChange={(v) => setParams((q) => ({ ...q, scannerLensBlur: v }))} testId="scanner-blur" />
      <ScrubSlider label={tz('Enlarger lens blur (px)', '放大机镜头模糊（像素）')} value={p.enlargerLensBlur} range={[0, 20]} zero={0} snap={0.05} format={(v) => v.toFixed(2)}
        disabled={!p.printEffects || p.scanFilm || positive || p.digitalIntermediate || noFilm} reason={tz('Requires a paper print and Print Effects.', '需使用相纸并开启相纸效果。')}
        onChange={(v) => setParams((q) => ({ ...q, enlargerLensBlur: v }))} testId="enlarger-lens-blur" />
      <ScrubSlider label={tz('Scanner sharpening radius (px)', '扫描锐化半径（像素）')} value={p.scannerUnsharpRadius} range={[0, 20]} zero={0.7} snap={0.05} format={(v) => v.toFixed(2)}
        disabled={p.digitalIntermediate || noFilm} reason={tz('Unavailable for source or digital intermediate.', '原图及数字中间片模式不适用。')}
        onChange={(v) => setParams((q) => ({ ...q, scannerUnsharpRadius: v }))} testId="scanner-unsharp-radius" />
      <ScrubSlider label={tz('Scanner sharpening amount', '扫描锐化强度')} value={p.scannerUnsharpAmount} range={[0, 4]} zero={0.7} snap={0.05} format={(v) => `${Math.round(v * 100)} %`} parse={(v) => Number.parseFloat(v) / 100}
        disabled={p.digitalIntermediate || noFilm} reason={tz('Unavailable for source or digital intermediate.', '原图及数字中间片模式不适用。')}
        onChange={(v) => setParams((q) => ({ ...q, scannerUnsharpAmount: v }))} testId="scanner-unsharp-amount" />
      <HelpNote>{tz('Blur softens detail. Sharpening radius or amount at 0 disables USM. Enlarger blur and sharpening radius use full-resolution pixels; density diffusion follows the original grain model.', '模糊使细节柔化；锐化半径或强度设为 0 可关闭 USM。放大机模糊、锐化半径按原尺寸像素计算，密度扩散沿用原颗粒模型。')}</HelpNote>
      <ToggleRow
        label={t('printEDR')}
        sublabel={t('statusEDRScope')}
        on={p.extendedDynamicRange}
        disabled={p.scanFilm || positive || p.digitalIntermediate || silverPaper || !!catalog.stock(p.printStock)?.research}
        reason={catalog.stock(p.printStock)?.research ? tz('This study has no EDR calibration.', '此研究版本尚无 EDR 标定。') : silverPaper ? tz('EDR is not calibrated for silver paper.', '银盐相纸尚无 EDR 标定。') : t('reasonEDRDisabledInScanFilm')}
        onChange={(v) => setParams((q) => ({ ...q, extendedDynamicRange: v }))}
      />
    </Section></>
  );
}

// --------------------------------------------------------------------- Crop

function CropSection() {
  const g = useSession((s) => s.sidecar.geometry);
  const gateHeld = useSession((s) => edgeEffective(s.sidecar.params.filmEdge, s.gate)&&!s.sidecar.params.filmEdge.followCrop);
  const pair = useSession((s) => s.pair);
  const native = useSession((s) => s.nativeSize);
  const size = native ?? { width: 3000, height: 2000 };
  const out = native ? outputSize(g, native) : null;
  const portrait = aspectIsPortrait(g.aspect);
  if (pair) return null;
  return (
    <Section
      id="crop"
      title={t('sectionCrop')}
      onReset={() => setGeometry(() => ({ ...g, crop: { x: 0, y: 0, width: 1, height: 1 }, angle: 0, aspect: 'free', intendedSize: null, lockedRatio: null }))}
      resetHelp={t('helpResetCrop')}
      menu={[
        { label: t('helpCropWholeFrame'), onSelect: () => setGeometry((q) => ({ ...q, crop: { x: 0, y: 0, width: 1, height: 1 }, intendedSize: null })) },
        { label: t('helpStraightenZero'), onSelect: () => setGeometry((q) => straightened(q, 0, size)) },
      ]}
    >
      <div className="row">
        <span className="row-label">{t('cropAspect')}</span>
        <PillMenu<CropAspect>
          fill
          disabled={gateHeld}
          reason={tz('The film format holds the framing ratio. Change it in Film Edge.', '片边画幅限定取景比例，请在片边中调整。')}
          value={aspectCanonical(g.aspect)}
          options={CROP_ASPECT_PICKER.map((a) => ({ value: a, label: a === 'free' ? t('cropAspectFree') : a === 'original' ? t('cropAspectOriginal') : aspectLabel(a) }))}
          onChange={(a) => setGeometry((q) => withAspect(q, portrait && aspectHasOrientation(a) ? aspectTransposed(a) : a, size))}
          testId="crop-aspect"
        />
        <Checkbox
          on={portrait}
          disabled={gateHeld || !aspectHasOrientation(g.aspect)}
          label={tz('Portrait', '竖向')}
          onChange={() => setGeometry((q) => withAspect(q, aspectTransposed(q.aspect), size))}
        />
      </div>
      <ScrubSlider
        label={t('cropStraighten')}
        sublabel={tz('Ctrl-drag a horizon or vertical on the canvas', '按住 Ctrl 拖动画布上的水平线或垂直线')}
        value={g.angle}
        range={[-45, 45]}
        snap={0.5}
        format={(v) => signed(1)(v) + '°'}
        onChange={(v) => setGeometry((q) => straightened(q, v, size), { coalesce: true })}
        testId="straighten"
      />
      <div className="row">
        <span className="row-label">{t('cropRotate')}</span>
        <button className="icon-btn" title={tz('Rotate Left (Ctrl+Alt+[)', '向左旋转（Ctrl+Alt+[）')} onClick={() => setGeometry((q) => turned(q, -1))}>
          <RotateLeft />
        </button>
        <button className="icon-btn" title={tz('Rotate Right (Ctrl+Alt+])', '向右旋转（Ctrl+Alt+]）')} onClick={() => setGeometry((q) => turned(q, 1))} data-testid="rotate-right">
          <RotateRight />
        </button>
        <button className="icon-btn" title={tz('Flip Horizontally', '水平翻转')} onClick={() => setGeometry((q) => ({ ...q, flipH: !q.flipH }))}>
          <FlipH />
        </button>
        <button className="icon-btn" title={tz('Flip Vertically', '垂直翻转')} onClick={() => setGeometry((q) => ({ ...q, flipV: !q.flipV }))}>
          <FlipV />
        </button>
      </div>
      {out && (
        <div className="caption num" data-testid="crop-size">
          {out.width} × {out.height} · {((out.width * out.height) / 1e6).toFixed(1)} MP
        </div>
      )}
    </Section>
  );
}

// ----------------------------------------------------------------- Enlarger

function EnlargerSection() {
  const state = useSession((s) => s), p = enlargerParams(state);
  const side = state.pair && state.pairLayer !== 'film' ? state.pairLayer : null;
  const hole = side ? state.pair?.[side] : null;
  const paperReason = !state.gate.paperDevelopment ? tz('Paper development is not supported by this engine version.', '此引擎版本暂不支持相纸显影设置。')
    : state.batchExporting ? tz('Finish the export before editing.', '请等待导出完成后再调整。')
    : side ? tz('Paper development is shared by both frames. Select the Film layer to adjust it.', '相纸显影设置由两格共享，请选胶片层调整。')
    : state.sidecar.noFilm || !paperDevelopmentAvailable(p, state.catalog)
      ? tz('Paper development requires printing a negative onto supported paper.', '相纸显影设置仅适用于负片印放到支持的相纸。')
      : !p.printEffects ? t('reasonPrintEffectsOff') : undefined;
  return (
    <Section
      id="enlarger"
      title={t('sectionEnlarger')}
      onReset={resetEnlarger}
      resetHelp={t('helpResetEnlarger')}
    >
      {side && hole && <PillMenu label={tz('Print scope', '印放范围')} value={hole.printScope}
        options={[{ value: 'frame', label: tz('Frame', '这一格') }, { value: 'film', label: tz('+ Film', '+ 胶片') }]}
        onChange={(v) => updatePair((p) => ({ ...p, [side]: { ...p[side]!, printScope: v } }))} />}
      <ScrubSlider
        label={tz('Brightness', '亮度')}
        sublabel={tz('stops', '档')}
        value={p.printBrightnessStops}
        range={[-3, 3]}
        snap={0.25}
        format={signed(2)}
        onChange={(v) => setEnlarger((q) => ({ ...q, printBrightnessStops: v }))}
        testId="enlarger-brightness"
      />
      <ScrubSlider
        label={tz('Paper contrast', '纸面反差')}
        value={state.sidecar.params.printContrast}
        range={[0.6, 1.6]}
        zero={1}
        snap={0.05}
        disabled={!!paperReason}
        reason={paperReason}
        onChange={(v) => setParams((q) => ({ ...q, printContrast: v }))}
        testId="paper-contrast"
      />
      <ScrubSlider
        label={tz('Developer exhaustion', '显影耗竭')}
        value={state.sidecar.params.developerExhaustion}
        range={[0, 1]}
        snap={0.05}
        disabled={!!paperReason}
        reason={paperReason}
        onChange={(v) => setParams((q) => ({ ...q, developerExhaustion: v }))}
        testId="developer-exhaustion"
      />
      <HelpNote data-testid="paper-development-help">{paperReason ?? tz(
        'Paper contrast: 1 is neutral; higher values steepen the print response. Developer exhaustion changes the curve transition while preserving the model midgray and maximum density; 0 is off.',
        '纸面反差：1 为中性，增大使印放响应更陡。显影耗竭改变曲线过渡形状，并保持模型中灰与最大密度；0 为关闭。',
      )}</HelpNote>
      <ScrubSlider
        label={tz('Yellow', '黄')}
        sublabel={tz('→ blue', '→ 蓝')}
        value={p.yFilterShift}
        range={[-1, 1]}
        snap={0.05}
        format={signed(2)}
        gradient="linear-gradient(90deg,#b8a860,#8a8a8a,#6f7fb0)"
        onChange={(v) => setEnlarger((q) => ({ ...q, yFilterShift: v }))}
      />
      <ScrubSlider
        label={tz('Magenta', '品红')}
        sublabel={tz('→ green', '→ 绿')}
        value={p.mFilterShift}
        range={[-1, 1]}
        snap={0.05}
        format={signed(2)}
        gradient="linear-gradient(90deg,#b07cae,#8a8a8a,#7ca87c)"
        onChange={(v) => setEnlarger((q) => ({ ...q, mFilterShift: v }))}
      />
      <ScrubSlider
        label={t('enlargerPreflash')}
        sublabel="×100"
        value={p.preflashExposure * 100}
        range={[0, 10]}
        snap={0.25}
        disabled={!p.printEffects}
        reason={t('reasonPrintEffectsOff')}
        onChange={(v) => setEnlarger((q) => ({ ...q, preflashExposure: clamp(v / 100, 0, 0.1) }))}
      />
    </Section>
  );
}

void sessionStore;
