import {RendererRecoveryStatus} from '../windows/GpuAccelerationSettings';
import {HelpNote} from '../controls/HelpBubble';
// ExportPage.tsx — the export page (`Export/ExportPage.swift`, drawn to
// `reference_layout/Export_Page`): recipes on the left, the frame in the
// middle, the batch (the picked frames) on the right.
//
// The batch freezes settings before its first export and leaves the editor
// on the same photograph. The host opens private frames one at a time.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Checkbox, NumberField, PillMenu, ScrubSlider, Section } from '../controls/controls';
import { t, tz } from '../i18n';
import { platform, baseName } from '../platform';
import { sessionStore, setPages, useSession, exportEditSources } from '../state/session';
import { settingsStore } from '../state/settings';
import { host, type ProofReply } from '../host/client';
import { Thumb } from '../windows/Filmstrip';
import {OperationProgress} from '../windows/OperationProgress';
import {advanceProgress,type JobProgress} from '../shared/jobProgress';
import { beginExportTask, updateExportTask, appendExportOutcome, finishExportTask } from '../state/exportTask';
import { GEOMETRY_DEFAULT } from '@shared/geometry';
import { isPairPath } from '@shared/pair';
import { isRawPath } from '@shared/whiteBalance';
import { paintOutput } from '../canvas/colorSpace';
import { type ExportRecipe, editRecipe, recipeSummary, DEFAULT_RECIPES, NAME_TOKENS, EXPORT_SPACES, type NameToken, decodeRecipes, extensionOf } from './recipes';
import { captureExportFrames, exportCube, exportFrame, renderProof, hostWrites, outputFor, targetFor, type ExportJob, type ExportOutcome } from './exporter';

const TOKEN_LABEL: Record<NameToken, () => string> = {
  originalName: () => tz('Org. Name', '原文件名'),
  filmStock: () => tz('Film', '胶片'),
  printStock: () => tz('Print', '相纸'),
  date: () => tz('Date', '日期'),
};

async function loadRecipes(): Promise<ExportRecipe[]> {
  try {
    return decodeRecipes(await platform().storeRead('Export', 'recipes.json'));
  } catch {
    return DEFAULT_RECIPES;
  }
}

export function ExportPage() {
  const open = useSession((s) => s.exportOpen);
  const picked = useSession((s) => s.picked);
  const selection = useSession((s) => s.selection);
  const batch = useSession((s) => s.batchExporting);
  const catalog = useSession((s) => s.catalog);
  const hello = useSession((s) => s.hello);
  const sidecar = useSession((s) => s.sidecar);
  const { params, geometry } = sidecar;
  const engineSession = useSession((s) => s.engineSession);
  const developing = useSession((s) => s.developing || s.redecoding || s.rawDraftPending);
  const display = useSession((s) => s.displaySpace);
  const metadata = useSession((s) => s.metadata);
  const pair = useSession((s) => s.pair);
  const pairInfo = useSession((s) => s.pairInfo);
  const gate = useSession((s) => s.gate);
  const native = useSession((s) => s.nativeSize);
  const saved = useSession((s) => s.savedGeometry);
  const [proofResult, setProofResult] = useState<{ path: string; format: ExportRecipe['format']; noFilm: boolean; image: ProofReply; sizeKey:string } | null>(null);
  const [proofStatus, setProofStatus] = useState('');
  const [proofBusy, setProofBusy] = useState(false);
  const [proofEdge, setProofEdge] = useState(2048);
  const proofGeneration = useRef(0);
  const [recipes, setRecipes] = useState<ExportRecipe[]>(DEFAULT_RECIPES);
  const [current, setCurrent] = useState(0);
  const [log, setLog] = useState<{ name: string; outcome: ExportOutcome }[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [sample, setSample] = useState('');
  const [destination,setDestination]=useState('');
  const stop = useRef(false);
  const active = useRef<ExportJob | null>(null);
  const taskId = useRef(0);
  const [jobProgress,setJobProgress]=useState<JobProgress>({fraction:0,stage:'prepare'});
  useEffect(()=>host().onEvent?.(event=>{const id=active.current?.progressId;if(id)setJobProgress(previous=>advanceProgress(previous,event,id));}),[]);
  useEffect(() => {
    if (batch && progress) updateExportTask(taskId.current, { done: progress.done, fraction: (progress.done + jobProgress.fraction) / Math.max(1, progress.total), stage: jobProgress.stage });
  }, [batch, progress, jobProgress]);
  const proof = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (open) void loadRecipes().then(setRecipes);
  }, [open]);

  const r = recipes[Math.min(current, recipes.length - 1)] ?? DEFAULT_RECIPES[0]!;
  // These are the recipe fields consumed by renderProof. Names, destination,
  // collision policy and lossless packing cannot change its pixels; JPEG
  // compression is deliberately not simulated by the proof service.
  const proofRecipe = useMemo<ExportRecipe>(() => ({ ...DEFAULT_RECIPES[0]!,
    format: r.format, bitDepth: r.bitDepth, colorSpace: r.colorSpace, longEdge: r.longEdge,
  }), [r.format, r.bitDepth, r.colorSpace, r.longEdge]);
  const proofNoFilm = proofRecipe.format === 'raw-master' || proofRecipe.format === 'original' || proofRecipe.format !== 'di' && sidecar.noFilm === true;
  const sizeKey=JSON.stringify([selection,proofRecipe,geometry,params,native,pair]);
  const bypassRefusal = proofRecipe.format === 'original' ? null : sidecar.noFilm && proofRecipe.format === 'di' ? tz('Enable film simulation before exporting a Digital Intermediate.', '请启用胶片模拟后再导出数字中间片。') : !proofNoFilm ? null
    : pair || (selection && isPairPath(selection)) || params.filmEdge.pair
      ? tz('Export without film simulation is unavailable for half-frame pairs. Enable film simulation.', '半格拼接不能关闭胶片模拟，请启用胶片模拟后导出。')
      : !gate.noFilm
        ? tz('This engine cannot export without film simulation. Update the engine or enable film simulation.', '此引擎不支持不应用胶片模拟的导出。请更新引擎或启用胶片模拟。')
        : null;
  // A pending recipe may keep the same photograph and film mode's last
  // proof. Neither a new photograph nor a bypass toggle inherits old pixels.
  const proofImage = proofResult?.path === selection && proofResult.noFilm === proofNoFilm ? proofResult.image : null;
  const save = (next: ExportRecipe[]) => {
    setRecipes(next);
    void platform().storeWrite('Export', 'recipes.json', next).catch(() => {});
  };
  const edit = (patch: Partial<ExportRecipe>) => {
    const next = editRecipe(recipes, current, patch);
    save(next.recipes);
    setCurrent(next.current);
  };

  useEffect(() => {
    if (!selection) return;
    let cancelled=false;
    void targetFor(r, { path: selection, params }, catalog).then((x) => {if(!cancelled){setSample(`${x.base}.${r.format === 'original' ? selection.split(/[\\/]/).at(-1)?.split('.').at(-1) ?? 'raw' : extensionOf(r)}`);setDestination(x.dir);}}).catch(()=>{if(!cancelled){setSample('');setDestination('');}});
    return()=>{cancelled=true;};
  }, [r, selection, params, catalog]);

  useLayoutEffect(() => {
    const c = proof.current;
    if (c && proofImage) paintOutput(c, proofImage);
  }, [proofImage, open]);

  useEffect(() => {
    const pane = proof.current?.parentElement;
    if (!open || !pane || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const edge = Math.max(entry.contentRect.width, entry.contentRect.height) * (window.devicePixelRatio || 1);
      if (edge > 0) setProofEdge(Math.max(1, Math.min(4096, Math.ceil(edge))));
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    const generation = ++proofGeneration.current;
    setProofResult((previous) => open && previous?.path === selection && previous.noFilm === proofNoFilm ? previous : null);
    setProofBusy(false);
    if (bypassRefusal) {
      setProofResult(null); setProofStatus(bypassRefusal); return;
    }
    if (!open || !selection || batch || developing || !engineSession) {
      setProofStatus(open && selection ? tz('Waiting for the image…', '正在等待照片…') : '');
      return;
    }
    if (!hello?.methods?.includes('render_proof') || (proofRecipe.format === 'di' && !hello.methods.includes('export_cineon'))) {
      setProofResult(null);
      setProofStatus(proofRecipe.format === 'di'
        ? tz('Digital Intermediate proofing is unavailable.', '数字中间片软打样尚不可用。')
        : tz('Update the engine to use export soft proofing.', '请更新引擎以使用导出软打样。'));
      return;
    }
    let obsolete = false;
    let job: ExportJob | null = null;
    const selected = { path: selection, session: engineSession, sidecar: structuredClone(sidecar), native: native ?? undefined, metadata, pair, pairInfo };
    const recipe = structuredClone(proofRecipe);
    setProofBusy(true);
    setProofStatus('');
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const [item] = await captureExportFrames([selection], selected, catalog, gate,
            settingsStore.getState().recalculateEffectsAfterCrop, () => obsolete);
          if (obsolete || !item) return;
          if ('error' in item) throw new Error(item.error);
          const result = await renderProof(recipe, item.frame, catalog, hello.methods, display ?? 'srgb', proofEdge, generation,
            { frameOptions: hello.frame_options, cancelled: () => obsolete, active: (value) => { job = value; } });
          if (!obsolete && generation === proofGeneration.current && result) {
            setProofResult({ path: selection, format: recipe.format, noFilm: proofNoFilm, image: result,sizeKey });
            setProofBusy(false); setProofStatus('');
          }
        } catch (e) {
          if (!obsolete) { setProofBusy(false); setProofStatus(e instanceof Error ? e.message : String(e)); }
        }
      })();
    }, 200);
    return () => {
      obsolete = true; clearTimeout(timer);
      if (job) void host().cancel(job.session, job.progressId).catch(() => {});
    };
  }, [open, selection, batch, developing, engineSession, sidecar, native, metadata, pair, pairInfo, proofRecipe, proofNoFilm, bypassRefusal, hello, catalog, gate, display, proofEdge,sizeKey]);

  if (!open) return null;
  const frames = picked.length ? picked : selection ? [selection] : [];
  const writesEdits = hostWrites(hello?.methods as string[] | undefined);
  const spaceSupported = ['sRGB', 'display-p3', 'prophoto'].includes(r.colorSpace) || !!hello?.export_spaces?.includes(r.colorSpace);
  const codecSupported = !(r.format === 'webp' || r.format === 'png' && r.bitDepth === 16) || !!hello?.export_formats?.includes(r.format === 'webp' ? 'webp-lossless' : 'png16');
  const supported = !bypassRefusal && codecSupported && (r.format === 'original' ? !!hello?.methods?.includes('copy_original') : r.format === 'raw-master' ? !!selection && isRawPath(selection) && gate.noFilm : r.format === 'di' ? gate.digitalIntermediate && !!hello?.methods?.includes('export_cineon') : writesEdits && spaceSupported);
  const verifiedSize=proofImage&&proofResult?.sizeKey===sizeKey?{width:proofImage.proof.file_width,height:proofImage.proof.file_height}:null;
  const size = verifiedSize??(native ? outputFor(r, geometry, native) : null);
  const quickPreset=(id:string)=>{
    const index=recipes.findIndex(r=>r.id===id);if(index>=0){setCurrent(index);return;}
    const preset=DEFAULT_RECIPES.find(r=>r.id===id);if(preset){save([...recipes,structuredClone(preset)]);setCurrent(recipes.length);}
  };
  const proofMessage = proofBusy
    ? proofImage ? tz('Updating export proof…', '正在更新导出软打样…') : tz('Preparing export proof…', '正在生成导出软打样…')
    : proofStatus;

  const run = async () => {
    if (sessionStore.getState().batchExporting) return;
    // This snapshot includes unsaved edits to the selected photo. No later
    // state read supplies parameters to an already-started batch.
    const state = sessionStore.getState();
    const recipe = structuredClone(r);
    const paths = [...frames];
    const inputs = exportEditSources();
    const recalculate = settingsStore.getState().recalculateEffectsAfterCrop;
    const methods = state.hello?.methods ? [...state.hello.methods] : undefined;
    const selected = state.selection ? {
      path: state.selection, sidecar: structuredClone(state.sidecar),
      session: !state.developing && !state.redecoding && !state.rawDraftPending ? state.engineSession ?? undefined : undefined,
      native: state.nativeSize ?? undefined, dateTaken: state.metadata?.datetime_original, metadata: state.metadata,
      pair: state.pair, pairInfo: state.pairInfo,
    } : null;
    stop.current = false;
    taskId.current = beginExportTask(paths.length, () => {
      stop.current = true;
      const job = active.current;
      if (job) void host().cancel(job.session, job.progressId).catch(e => platform().log('error', `export cancel: ${String(e)}`));
    });
    setLog([]);
    setProgress({ done: 0, total: paths.length });
    setJobProgress({fraction:0,stage:'prepare'});
    sessionStore.setState({ batchExporting: true });
    let done = 0;
    let lease: number | null = null;
    try {
      // Keep the native workspace lease between frames as well as during
      // each host call, so an external editor cannot change this batch's inputs.
      lease = await platform().workspaceBegin();
      const prepared = await captureExportFrames(paths, selected, state.catalog, state.gate,
        recalculate, () => stop.current, inputs);
      for (const item of prepared) {
        if (stop.current) break;
        const outcome: ExportOutcome = 'error' in item ? { kind: 'failed', message: item.error }
          : await exportFrame(recipe, item.frame, state.catalog, methods, {
            tiffOptions: state.hello?.tiff_options,
            exportFormats: state.hello?.export_formats,
            frameOptions: state.hello?.frame_options,
            cancelled: () => stop.current, active: (job) => { active.current = job;if(job)setJobProgress({fraction:0,stage:'queued'}); },
          });
        platform().log(outcome.kind === 'failed' ? 'error' : 'info', `export ${baseName(item.path)}: ${JSON.stringify(outcome)}`);
        setLog((l) => [...l, { name: baseName(item.path), outcome }]);
        appendExportOutcome(taskId.current, baseName(item.path), outcome);
        if (outcome.kind === 'cancelled') break;
        setProgress({ done: ++done, total: paths.length });
        updateExportTask(taskId.current, { done, fraction: done / Math.max(1, paths.length) });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      platform().log('error', `export batch: ${message}`);
      setLog((l) => [...l, { name: tz('Batch', '批量导出'), outcome: { kind: 'failed', message } }]);
      appendExportOutcome(taskId.current, tz('Batch', '批量导出'), { kind: 'failed', message });
    } finally {
      active.current = null;
      if (lease !== null) await platform().workspaceEnd(lease).catch((e) => platform().log('error', `export lease: ${String(e)}`));
      sessionStore.setState({ batchExporting: false });
      finishExportTask(taskId.current, stop.current);
    }
  };

  const cancel = () => {
    stop.current = true;
    const job = active.current;
    if (job) void host().cancel(job.session, job.progressId).catch((e) => platform().log('error', `export cancel: ${String(e)}`));
  };

  return (
    <div className="export-page studio-export" data-testid="export-page">
      <div className="topbar"><RendererRecoveryStatus/>
        <span style={{ fontWeight: 700, fontSize: 'var(--fs-rail-title)' }}>{t('helpExport')}</span>
        <span className="bar-status">
          {progress ? tz(`${progress.done} of ${progress.total} processed`, `已处理 ${progress.done} / ${progress.total}`) : ''}
        </span>
        {batch&&progress&&<OperationProgress fraction={Math.min(.99,(progress.done+jobProgress.fraction)/Math.max(1,progress.total))} label={tz('Export progress','导出进度')} stage={jobProgress.stage}/>}
        <span className="pill-menu" style={{ marginRight: 12 }}>
          {tz(`${frames.length} image${frames.length === 1 ? '' : 's'}`, `${frames.length} 张`)}
        </span>
        {batch ? (
          <>
          <button className="btn" onClick={() => setPages({ exportOpen: false })} data-testid="hide-export">{tz('Continue browsing', '收起并浏览')}</button>
          <button className="btn" onClick={cancel}>
            {tz('Stop', '停止')}
          </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => setPages({ exportOpen: false })} style={{ marginRight: 8 }}>
              {tz('Close', '关闭')}
            </button>
            <button className="btn primary" disabled={!frames.length || !supported} onClick={() => void run()} data-testid="export-run">
              {tz('Export', '导出')}
            </button>
          </>
        )}
      </div>
      <div className="export-body">
        <aside className="rail left" style={{ pointerEvents: batch ? 'none' : undefined }}>
          <div className="rail-scroll">
              <div className="export-quick-presets">
                <button className="btn" data-testid="preset-share" onClick={()=>quickPreset('share-srgb')}>{tz('Social sharing','社交分享')}</button>
                <button className="btn" data-testid="preset-original" onClick={()=>quickPreset('jpeg-original')}>{tz('Full-size JPEG','原尺寸 JPG')}</button>
                <button className="btn" data-testid="preset-editing" onClick={()=>quickPreset('tiff-prophoto')}>{tz('Further editing','继续修图')}</button>
                <button className="btn" data-testid="export-print-lut" disabled={!hello?.methods?.includes('export_cube')||!catalog.stock(params.printStock)?.hasPreviewLUT}
                  title={tz('Paper conversion for matched normalized negative-density input; not for ordinary photographs or Cineon DI. Excludes film and Post-Dev adjustments.','用于匹配的归一化负片密度输入，不能直接用于普通照片或 Cineon DI；不包含胶片和显影后调色。')}
                  onClick={()=>void exportCube(params.printStock,`${params.printStock}.cube`).catch(e=>platform().message('Spektra Studio',String(e),'error'))}>{tz('Paper LUT .cube…','相纸 LUT .cube…')}</button>
              </div>

              <div className="export-output-summary" data-testid="export-output-summary">
                <strong>{recipeSummary(r)}{r.format==='jpeg'?` · ${r.quality}%`:''}</strong>
                <div>{tz('Current photo: ','当前照片：')}{size?`${size.width} × ${size.height} px`:'—'}{verifiedSize?'':tz(' (estimated)','（预估）')} · {r.longEdge===0?tz('Original size','原始尺寸'):tz(`Long edge ${r.longEdge} px`,`长边 ${r.longEdge} 像素`)}</div>
                {destination&&<div className="export-destination" title={destination}>{tz('Save to: ','保存至：')}{destination}</div>}
                {sample&&<div className="export-destination" title={sample}>{sample}</div>}
              </div>
            <Section
              id="exp-recipes"
              title={tz('Export Formula', '导出配方')}
              menu={[
                { label: tz('Restore the built-in recipes', '恢复内置配方'), onSelect: () => { save(DEFAULT_RECIPES); setCurrent(0); } },
                {
                  label: tz('Export the print as a .cube LUT…', '将相纸导出为 .cube LUT…'),
                  onSelect: () => void exportCube(params.printStock, `${params.printStock}.cube`).catch((e) => platform().message('Spektra Studio', String(e), 'error')),
                },
              ]}
            >
              <div className="recipe-list">
                {recipes.map((x, i) => (
                  <div key={x.id} className={'stock-row' + (i === current ? ' selected' : '')} onClick={() => setCurrent(i)}>
                    <span className="name" title={recipeSummary(x)}>{x.name}</span>
                  </div>
                ))}
              </div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                <button className="icon-btn" title={tz('Add a recipe', '新建配方')} onClick={() => save([...recipes, { ...r, id: 'r' + Date.now(), name: r.name + ' ' + tz('copy', '副本') }])}>
                  +
                </button>
                <button className="icon-btn" title={tz('Remove this recipe', '删除此配方')} disabled={recipes.length <= 1} onClick={() => { save(recipes.filter((_, i) => i !== current)); setCurrent(0); }}>
                  −
                </button>
              </div>
              <div className="row">
                <span className="row-label">{tz('Name', '名称')}</span>
                <input className="unit-field" style={{ flex: 1, textAlign: 'left', padding: '0 6px' }} value={r.name} onChange={(e) => edit({ name: e.target.value })} />
              </div>
            </Section>
            <Section id="exp-location" title={tz('Location', '位置')}>
              <div className="row">
                <span className="row-label">{tz('Folder', '文件夹')}</span>
                <button
                  className="pill-menu fill"
                  title={r.folder.kind === 'fixed' ? r.folder.path : undefined}
                  onClick={async () => {
                    const p = await platform().pickFolder(tz('Export to…', '导出到…'));
                    if (p) edit({ folder: { kind: 'fixed', path: p } });
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.folder.kind === 'fixed' ? r.folder.path : tz('Beside the original', '原图旁')}</span>
                </button>
                {r.folder.kind === 'fixed' && (
                  <button className="icon-btn" title={tz('Beside the original', '原图旁')} onClick={() => edit({ folder: { kind: 'besideOriginal' } })}>
                    ×
                  </button>
                )}
              </div>
              <div className="row">
                <span className="row-label">{tz('Subfolder', '子文件夹')}</span>
                <input className="unit-field" style={{ flex: 1, textAlign: 'left', padding: '0 6px' }} value={r.subfolder} onChange={(e) => edit({ subfolder: e.target.value.replace(/[\\/:]/g, '-') })} />
              </div>
              <PillMenu
                label={tz('Existing File', '已有文件')}
                value={r.existing}
                fill
                options={[
                  { value: 'addSuffix', label: tz('Add a number', '添加后缀') },
                  { value: 'overwrite', label: tz('Overwrite', '覆盖') },
                  { value: 'skip', label: tz('Keep (skip)', '跳过') },
                ]}
                onChange={(v) => edit({ existing: v })}
              />
            </Section>
            <Section id="exp-naming" title={tz('Naming', '命名')}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
                <span className="row-label">{tz('Format', '格式')}</span>
                {r.naming.order.map((tok, i) => (
                  <button
                    key={tok}
                    className={'chip' + (r.naming.tokens.includes(tok) ? ' on' : '')}
                    title={tz('Click to include; Alt-click to move left', '点击加入；按住 Alt 点击左移')}
                    onClick={(e) => {
                      if (e.altKey && i > 0) {
                        const order = [...r.naming.order];
                        [order[i - 1], order[i]] = [order[i]!, order[i - 1]!];
                        edit({ naming: { ...r.naming, order } });
                        return;
                      }
                      const on = r.naming.tokens.includes(tok) ? r.naming.tokens.filter((x) => x !== tok) : [...r.naming.tokens, tok];
                      if (on.length) edit({ naming: { ...r.naming, tokens: NAME_TOKENS.filter((x) => on.includes(x)) } });
                    }}
                  >
                    {TOKEN_LABEL[tok]()}
                  </button>
                ))}
              </div>
              <div className="row">
                <span className="row-label">{tz('Sample', '示例')}</span>
                <span className="caption" style={{ userSelect: 'text' }} data-testid="export-sample">
                  {sample}
                </span>
              </div>
            </Section>
            <Section id="exp-format" title={tz('Format and Size', '格式与尺寸')}>
              <HelpNote>{tz('Paper LUT is an advanced density conversion table, not the final color look of this photo.','相纸 LUT 是高级密度转换表，不是当前照片的最终调色 LUT。')}</HelpNote>
              <HelpNote>{tz('Long edge is limited; smaller images are not enlarged. Choose Full-size JPEG to retain resolution.','此配方限制长边，较小图片不会放大；需要完整分辨率可选「原尺寸 JPG」。')}</HelpNote>
              <HelpNote>{tz('16-bit TIFF retains tonal precision for further editing in color-managed software.','16 位 TIFF 保留更多色阶，适合在支持色彩管理的软件中继续修图。')}</HelpNote>
              <div className="caption" data-testid="recipe-summary">{recipeSummary(r)}</div>
              <div className="row">
                <span className="row-label">{tz('Format', '格式')}</span>
                <PillMenu
                  value={r.format}
                  options={[
                    { value: 'jpeg', label: 'JPEG' },
                    { value: 'png', label: 'PNG' },
                    { value: 'tiff', label: 'TIFF' },
                    { value: 'webp', label: tz('WebP lossless', 'WebP 无损'), disabled: !hello?.export_formats?.includes('webp-lossless') },
                    { value: 'raw-master', label: tz('RAW development master', 'RAW 显影母版'), disabled: !gate.noFilm },
                    { value: 'original', label: tz('Original copy + recipe', '原片复制＋配方'), disabled: !hello?.methods?.includes('copy_original') },
                    { value: 'di', label: tz('Digital Intermediate', '数字中间片'), disabled: !sessionStore.getState().gate.digitalIntermediate },
                  ]}
                  onChange={(v) => edit({ format: v, bitDepth: v === 'jpeg' || v === 'webp' ? 8 : v === 'raw-master' || v === 'original' ? 16 : r.bitDepth })}
                />
                <PillMenu
                  value={r.bitDepth}
                  disabled={r.format !== 'tiff' && r.format !== 'png'}
                  reason={tz('JPEG and WebP are 8-bit. RAW masters are 16-bit TIFF.', 'JPEG 与 WebP 为 8 位，RAW 母版为 16 位 TIFF。')}
                  options={[
                    { value: 8, label: tz('8 bit', '8 位') },
                    { value: 16, label: tz('16 bit', '16 位'), disabled: r.format === 'png' && !hello?.export_formats?.includes('png16') },
                  ]}
                  onChange={(v) => edit({ bitDepth: v })}
                />
              </div>
              {(r.format === 'raw-master' || r.format === 'original' || r.format === 'webp') && <HelpNote>{r.format === 'raw-master' ? tz('RAW decode only, including its white balance, RAW tone/colour, lens correction and optional camera curve; no film, print grade, masks or crop. Full original dimensions, TIFF 16-bit.', '仅 RAW 显影，包含白平衡、RAW 影调／色彩、镜头校正与可选机内曲线；不含胶片、显影后调色、蒙版和裁剪。原尺寸 16 位 TIFF。') : r.format === 'original' ? tz('Copies original bytes and a separate Spektra recipe. Preview is a decode reference; edits are not applied to the copied file. Existing files are never overwritten.', '逐字节复制原片，另附 Spektra 配方。预览仅为显影参考，复制文件不应用编辑，不覆盖已有文件。') : tz('8-bit lossless RGB encoding with ICC/EXIF. It does not recover information absent from an 8-bit source. Maximum edge: 16383 px.', '8 位无损 RGB 编码，保留 ICC／EXIF；不能恢复原片缺失的信息，最长边上限 16383 像素。')}</HelpNote>}
              <PillMenu
                label={tz('Color Space', '色彩空间')}
                value={r.colorSpace}
                fill
                disabled={r.format === 'di' || r.format === 'original'}
                options={EXPORT_SPACES}
                onChange={(v) => edit({ colorSpace: v })}
              />
              <ScrubSlider label={tz('JPEG quality', 'JPEG 质量')} value={r.quality} range={[10, 100]} zero={92} snap={5} format={(v) => `${v.toFixed(0)} %`} disabled={r.format !== 'jpeg'} onChange={(v) => edit({ quality: Math.round(v) })} testId="jpeg-quality" />
              {r.format==='jpeg'&&<HelpNote>{tz('100% retains more fine detail and grain, with larger files. For full resolution, also keep Original size enabled below. JPEG remains lossy.', '100% 可保留更多细节和颗粒，文件也更大。要保留完整分辨率，请同时勾选下方「原始尺寸」。JPEG 仍为有损格式。')}</HelpNote>}
              {(r.format === 'tiff' || r.format === 'di') && <>
                <PillMenu label={tz('Compression', '压缩')} value={r.tiffCompression ?? 'none'}
                  options={[{ value: 'none', label: tz('None', '无压缩') }, { value: 'lzw', label: tz('LZW (lossless)', 'LZW（无损）'), disabled: !hello?.tiff_options?.includes('lzw') }]}
                  onChange={(v) => edit({ tiffCompression: v })} />
                <Checkbox label={tz('Embed preview page', '嵌入预览页')} on={r.format === 'di' || !!r.embedsPreview}
                  disabled={r.format === 'di' || !hello?.tiff_options?.includes('preview-page')}
                  onChange={(v) => edit({ embedsPreview: v })} />
              </>}
              <div className="row">
                <span className="row-label">{tz('Long Edge', '长边')}</span>
                <Checkbox on={r.format === 'raw-master' || r.format === 'original' || r.longEdge === 0} disabled={r.format === 'raw-master' || r.format === 'original'} label={tz('Original size', '原始尺寸')} onChange={(v) => edit({ longEdge: v ? 0 : 3000 })} />
                <span className="caption">{tz('Original', '原始')}</span>
                {r.longEdge > 0 && r.format !== 'raw-master' && r.format !== 'original' && <NumberField value={r.longEdge} decimals={0} onCommit={(v) => edit({ longEdge: Math.max(16, Math.round(v)) })} />}
                <span className="caption num">{size ? `${size.width} × ${size.height}` : ''}</span>
              </div>
            </Section>
            <Section id="exp-summary" title={tz('Summary', '摘要')}>
              {!writesEdits && r.format!=='raw-master' && r.format!=='original' && <div className="caption" role="alert">{tz('Update the engine to export the complete frame.', '请更新引擎以导出完整画面。')}</div>}
              {!spaceSupported && <div className="caption">{tz('Update the engine to export this colour space.', '请更新引擎以导出此色彩空间。')}</div>}
              {bypassRefusal && <div className="caption">{bypassRefusal}</div>}
              <HelpNote>
                {r.format === 'raw-master' || r.format === 'original' ? recipeSummary(r) : r.format === 'di'
                  ? tz('Cineon log, 16-bit, untagged. Includes crop and rotation; Post-Dev is excluded. A view preview and both view LUTs accompany the file.', 'Cineon 对数、16 位、不嵌入 ICC。保留裁剪和旋转，不包含显影后调整；文件附带视图预览和两个显示 LUT。')
                  : sidecar.noFilm
                  ? tz('The decoded photograph is exported with Post-Dev, crop and output colour conversion. Film simulation, Film Edge and Date Back do not apply.', '导出解码后的照片，保留显影后调整、裁剪和输出色彩转换，不应用胶片模拟、片边和日期后背。')
                  : writesEdits
                  ? tz('The file is the canvas’s frame: crop, rotation and Post-Dev included.', '文件即画布上的画面：包含裁剪、旋转与显影后调整。')
                  : tz('This engine cannot export the complete frame. Update the engine to export.', '此引擎不支持完整画面导出，请更新引擎后再导出。')}
              </HelpNote>
              {log.map((l, i) => (
                <div key={i} className="caption mono" style={{ color: l.outcome.kind === 'failed' ? 'var(--hist-r)' : undefined }}>
                  {l.name}: {l.outcome.kind === 'written' ? `→ ${l.outcome.path}` : l.outcome.kind === 'skipped' ? tz(`skipped (${l.outcome.path} exists)`, `已跳过（${l.outcome.path} 已存在）`) : l.outcome.kind === 'cancelled' ? tz('cancelled', '已取消') : l.outcome.message}
                </div>
              ))}
              {log.some((l) => l.outcome.kind === 'written') && (
                <button
                  className="btn"
                  onClick={() => {
                    const w = log.find((l) => l.outcome.kind === 'written');
                    if (w && w.outcome.kind === 'written') void platform().reveal(w.outcome.path);
                  }}
                >
                  {tz('Show in folder', '在文件夹中显示')}
                </button>
              )}
            </Section>
          </div>
        </aside>
        <main className="export-proof" style={{ flexDirection: 'column' }}>
          <canvas ref={proof} data-testid="export-proof" style={{ display: proofImage ? undefined : 'none' }} />
          {proofMessage && <div className="caption" role="status">{proofMessage}</div>}
          {proofImage && <div className="caption" data-testid="proof-stats">
            {tz('Export proof', '导出软打样')} · {proofImage.proof.file_width} × {proofImage.proof.file_height} · {proofImage.proof.color_space} · {proofImage.proof.bit_depth} bit<br />
            {proofImage.proof.encoding === 'cineon'
              ? tz('Cineon shown through the supplied DI view LUT; the file retains its untagged log codes.', '使用配套 DI 视图 LUT 显示；文件保留未标记色彩空间的对数码值。')
              : <>{tz('Outside target gamut', '超出目标色域')} {(100 * proofImage.proof.stats.outside_fraction).toFixed(2)}% · {tz('Gamut mapping applied', '色域映射作用')} {(100 * proofImage.proof.stats.moved_fraction).toFixed(2)}% · {tz('Clipped', '夹限')} {(100 * proofImage.proof.stats.clipped_fraction).toFixed(2)}%</>}
            {proofResult?.format === 'jpeg' && <><br />{tz('Before JPEG compression; compression artifacts are not simulated.', '显示 JPEG 压缩前的结果，不模拟压缩伪影。')}</>}
          </div>}
        </main>
        <aside className="export-strip">
          {frames.map((p) => (
            <div key={p} className={'export-cell' + (p === selection ? ' open' : '')}>
              {/* The whole photograph, turned, the crop under a mask — as the filmstrip (§7.7). */}
              <Thumb path={p} geometry={p === selection ? geometry : (saved[p] ?? GEOMETRY_DEFAULT)} height={120} />
              <span>{baseName(p)}</span>
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}
