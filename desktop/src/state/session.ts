import { requestDropImport } from './dropImport';
// session.ts — the one session (the Mac's `Model/Session.swift`, reduced to
// what this port carries): the library, the open frame and its edits, the
// engine session behind it, undo, the clipboard and the view.
//
// Three kinds of edit, three costs (ARCHITECTURE.md §7.1):
//   params      → a `set_params` delta and a render (reprint if print-only)
//   adjustments → a cached GPU view; never re-develops the film
//   geometry    → cached GPU view after commit; crop gestures draw locally
//
// Pixels do not live in this store: `frames.ts` holds them, and the store
// carries a version number the canvas watches.

import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { HelloResult, HostState, FileMetadata, PairInfo, Tier, CameraExposureReferenceResult } from '@shared/protocol';
import { cameraDecodeKey, cameraExposureAfterParams, cameraReferenceStale, type CameraExposureSettings } from '@shared/cameraExposure';
import {
  type FeatureGate,
  type FilmParams,
  type AEMethod,
  applyAEMethod,
  type FilmSide,
  ALL_FEATURES,
  FILM_FRAME_CUSTOM,
  delta as paramsDelta,
  featureGate,
  filmFormatMM,
  filmFrameNamed,
  fullDelta,
  divereActive,
  normalizeStockPair,
  SCENE_LATITUDE_DEFAULT,
  jsonEqual,
  clamp,
} from '@shared/params';
import { type Adjustments, ADJUSTMENTS_DEFAULT } from '@shared/adjustments';
import { castFromNeutral, neutralPatch } from '@shared/castRemoval';
import { type Geometry, GEOMETRY_DEFAULT, outputSize, decodeGeometry } from '@shared/geometry';
import { canvasGeometryFor, edgeEffective, gateFramed, geometryInNegative, resolveFilmEdgeParams, sourceGeometryFor } from '@shared/filmEdge';
import { type HalfFramePair, type PairHole, type PairLayer, type PairPlacement, type PairSide, PAIR_SIDES,
  decodePair, encodePair, isPairPath, newHole, newPair, pairFilmFormat, pairRects, pairFitRegion, pairSnapshotFor, pairWithMeterReadings, printTrim, resolvePairParams } from '@shared/pair';
import { type DecodeSettings, type Sidecar, decodeSidecar, encodeSidecar, newSidecar } from '@shared/sidecar';
import { decodeWire, isRawPath, modeOf } from '@shared/whiteBalance';
import { addsClipping, autoToneBaseline, autoToneProposal, insetAutoRegion, saferAutoTone, toneStatistics, type AutoRegion } from '@shared/autoAdjust';
import { automaticLumaCurve } from '@shared/autoCurve';
import { RAW_TONE_DEFAULT,decodeRawTone } from '@shared/rawTone';
import { type ClipboardGroup, type SettingsClip, CLIPBOARD_GROUPS, applyClip, clipChanges } from '@shared/clipboard';
import { EMPTY_CATALOG, type StockCatalog, loadCatalog } from '@shared/stocks';
import { combinationParams, type StockCombination } from '@shared/stockCombinations';
import { adaptMeasuredScene, type SceneAdaptationMode } from '@shared/sceneAdaptation';
import { researchMaterialParams } from '@shared/researchMaterials';
import { instantKind, decodeInstantFraming, type InstantKind, type InstantPlacement } from '@shared/instantPaper';
import { type LatitudeReply, type PlacementIssue, type PlacementSide, type PlacementWindow,
  applyLatitudeFit, fitPlacement, latitudeRequest, measuredFromReply, placementIntent, placementLanding, placementWindow } from '@shared/latitude';
import { HostCallError, host } from '../host/client';
import { renderSeed } from '../host/renderSeed';
import { previewFormat } from '../host/previewFormat';
import { type FileEntry, baseName, dirName, platform } from '../platform';
import { settingsStore } from './settings';
import { createPhotoEdits } from './photoEdits';
import { frameImages, makeThumbFromPrint, THUMB_EDGE } from './frames';
import { thumbs } from './thumbs';
import { frameOrder } from './frameOrder';
import { displayCacheKey, forgetDisplayMemoryCache, peekDisplayCache, readDisplayCache, writeDisplayCache, setDisplayCacheForegroundBusy, type DisplayCacheDescriptor } from './displayCache';
import { PreviewQueue } from './previewQueue';
import { tz } from '../i18n';
import { clampZoom, steppedZoom } from '../canvas/zoom';
import { decodeHistoryDocument, encodeEditHistory, historyEntry, moveHistory, snapshotName, MAX_EDIT_SNAPSHOTS, type EditSnapshot, type UndoEntry } from '@shared/editHistory';
import { filmStrengthWire,portableRecipe } from '@shared/sidecar';
import { canonicalLibraryEntries, libraryStore } from '../lighttable/library';
import { styleLibrary } from './styleLibrary';
import { applyNewPhotoDefault } from './newPhotoDefaults';
export type { UndoEntry } from '@shared/editHistory';

export type Tool = 'select' | 'hand' | 'crop' | 'neutral' | 'castNeutral';

const stochasticWire=(s:Pick<SessionState,'hello'|'selection'>)=>s.selection&&s.hello?.view_options?.includes('stochastic_seed')?{stochastic_seed:renderSeed(s.selection)}:{};

export interface ViewState {
  /** Fit the output to the canvas; when false, `zoom` is native px → device px. */
  fit: boolean;
  zoom: number;
  /** Pan: the output point (0…1) at the canvas centre. */
  cx: number;
  cy: number;
}


export interface LatitudeState {
  reply: LatitudeReply | null;
  session: string | null;
  frame: string | null;
  stamp: string | null;
  failure: string | null;
  refusal: PlacementIssue | null;
}
const EMPTY_LATITUDE: LatitudeState = { reply: null, session: null, frame: null, stamp: null, failure: null, refusal: null };
interface CameraReferenceRuntime { busy: boolean; key: string | null; message: string; result: CameraExposureReferenceResult | null }
const EMPTY_CAMERA_REFERENCE: CameraReferenceRuntime = { busy: false, key: null, message: '', result: null };
let cameraReferenceSerial = 0;

export interface SessionState {
  // host
  hostState: HostState;
  hello: HelloResult | null;
  gate: FeatureGate;
  unsupported: string[];
  catalog: StockCatalog;
  // library
  folder: string | null;
  frames: FileEntry[];
  selection: string | null;
  picked: string[];
  savedGeometry: Record<string, Geometry>;
  thumbVersion: number;
  // the open frame
  sidecar: Sidecar;
  pair: HalfFramePair | null;
  pairInfo: PairInfo | null;
  pairLayer: PairLayer;
  pairPlacing: boolean;
  engineSession: string | null;
  nativeSize: { width: number; height: number } | null;
  metadata: FileMetadata | null;
  /** The open frame's kind as the host decoded it (`raw`, `tiff`, …); null until it lands. */
  frameKind: string | null;
  /** A decode-setting change (white balance) is being re-decoded. */
  redecoding: boolean;
  rawDraftPending: boolean;
  decodeError: string | null;
  imageVersion: number;
  badge: Tier | null;
  developing: boolean;
  autoAdjusting: boolean;
  autoAdjustMessage: string;
  autoCurveMessage: string;
  sceneAdaptation: { busy: boolean; message: string };
  status: string;
  lastError: string | null;
  /** Disk edits never silently replace unsaved edits in the current editor. */
  externalEditConflict: boolean;
  latitude: LatitudeState;
  exposureReadings: { key: string; ev: number }[];
  cameraExposureReference: CameraReferenceRuntime;
  // view
  tool: Tool;
  view: ViewState;
  fitZoom: number;
  /** The canvas in device px (the navigator draws the visible part from it). */
  canvasPx: { width: number; height: number };
  showingOriginal: boolean;
  rawEditing: boolean;
  rawAuto: {mode:RawAutoMode|null;busy:boolean;message:string};
  comparing: boolean;
  maskPreviewId: string|null;
  comparePosition: number;
  displaySpace: 'srgb' | 'display-p3';
  /** Actual WebGL limit; null until the canvas has created its context. */
  maxTextureSize: number | null;
  // edits
  undo: UndoEntry[];
  redo: UndoEntry[];
  historyLabel?: string;
  editSnapshots: EditSnapshot[];
  clipboard: SettingsClip | null;
  clipboardGroups: ClipboardGroup[];
  // pages
  exportOpen: boolean;
  settingsOpen: boolean;
  aboutOpen: boolean;
  batchExporting: boolean;
}

const INITIAL: SessionState = {
  hostState: { phase: 'starting' },
  hello: null,
  gate: ALL_FEATURES,
  unsupported: [],
  catalog: EMPTY_CATALOG,
  folder: null,
  frames: [],
  selection: null,
  picked: [],
  savedGeometry: {},
  thumbVersion: 0,
  sidecar: newSidecar(),
  pair: null,
  pairInfo: null,
  pairLayer: 'film',
  pairPlacing: false,
  engineSession: null,
  nativeSize: null,
  metadata: null,
  frameKind: null,
  redecoding: false,
  rawDraftPending: false,
  decodeError: null,
  imageVersion: 0,
  badge: null,
  developing: false,
  autoAdjusting: false,
  autoAdjustMessage: '',
  autoCurveMessage: '',
  sceneAdaptation: { busy: false, message: '' },
  status: '',
  lastError: null,
  externalEditConflict: false,
  latitude: EMPTY_LATITUDE,
  exposureReadings: [],
  cameraExposureReference: EMPTY_CAMERA_REFERENCE,
  tool: 'select',
  fitZoom: 1,
  canvasPx: { width: 1, height: 1 },
  view: { fit: true, zoom: 1, cx: 0.5, cy: 0.5 },
  showingOriginal: false,
  rawEditing: false,
  rawAuto: {mode:null,busy:false,message:''},
  comparing: false,
  maskPreviewId:null,
  comparePosition: 0.5,
  displaySpace: 'srgb',
  maxTextureSize: null,
  undo: [],
  redo: [],
  editSnapshots: [],
  clipboard: null,
  clipboardGroups: [...CLIPBOARD_GROUPS],
  exportOpen: false,
  settingsOpen: false,
  aboutOpen: false,
  batchExporting: false,
};

export const sessionStore = createStore<SessionState>(() => INITIAL);
export const useSession = <T>(sel: (s: SessionState) => T): T => useStore(sessionStore, sel);
const get = () => sessionStore.getState();
const set = (p: Partial<SessionState>) => sessionStore.setState(p);

// ------------------------------------------------------------ the scheduler
//
// "Sent vs wanted" (`RenderScheduler.swift`): one render in flight; edits
// made while it runs only move what is wanted, and the loop catches up with
// the newest state when it lands. The original-resolution render starts
// 400 ms after the last edit. A new gesture/edit cancels its own native task;
// its slot stays occupied until the reply and stale pixels are never adopted.

let sentParams: FilmParams | null = null;
let sentPair: string | null = null;
let savedPair: { path: string; value: string } | null = null;
const pairHoleGeneration = { left: 0, right: 0 };
let pairDecodeSave: Promise<void> = Promise.resolve();
let openingTask: Promise<void> = Promise.resolve();
let liveDisplayKey: { session: string; key: string } | null = null;
let autoAdjustToken = 0;
let previewIdleTimer: ReturnType<typeof setTimeout> | null = null;

const cameraDescriptor = (path: string): DisplayCacheDescriptor => ({ kind: 'original', sources: [path],
  configuration: { version: 1, embeddedCameraPreview: true, longEdge: 2048, display: 'srgb', format: 'rgba8' } });

/** Import previews never open an engine session or fall back to RAW decode. */
export const importPreviews = new PreviewQueue(async ({ path }, signal) => {
  if (!get().hello?.thumbnail_options?.includes('embedded-only')) return 'skipped';
  const key = await displayCacheKey(cameraDescriptor(path));
  if (signal.aborted) return;
  if (!key) return 'skipped'; // Persistent prebuilding requires the native file-identity key.
  const paths = get().frames.map((f) => f.path), index = paths.indexOf(get().selection ?? '');
  const near = Math.abs(paths.indexOf(path) - index) <= 1;
  // Neighbour film pictures are display-only too; prime at most two, never
  // decode a second RAW or create another GPU session for prefetching. Prefer
  // an existing full picture before letting its camera JPEG consume RAM too.
  let fullReady = false;
  if (near && !signal.aborted) {
    const raw = path === get().selection ? null : await photoEdits.load(path).catch(() => null);
    const sidecar = path === get().selection ? get().sidecar : raw ? filmStageSidecar(decodeSidecar(raw)) : null;
    if (sidecar?.params.filmEdge.seeded && !signal.aborted) {
      const snapshot = { ...get(), selection: path, pair: null, sidecar, tool: 'select' as const, view: { ...get().view, fit: true } };
      const desc = cachedDisplayDescriptor('print', snapshot);
      if (desc) {
        const printKey = await displayCacheKey(desc);
        if (!signal.aborted) {
          forgetDisplayMemoryCache(key);
          fullReady = !!await readDisplayCache(printKey);
        }
      }
    }
  }
  if (signal.aborted) return;
  const retain = near && !fullReady;
  const found = await readDisplayCache(key, { retain });
  if (signal.aborted) return;
  if (!found) {
    const image = await host().thumbnail(path, 2048, true);
    if (signal.aborted) return;
    if (!await writeDisplayCache(key, image, { retain })) return 'skipped';
  }
});
importPreviews.setForegroundBusy(true);

function foregroundWork() {
  if (previewIdleTimer) clearTimeout(previewIdleTimer);
  previewIdleTimer = null;
  importPreviews.setForegroundBusy(true);
  setDisplayCacheForegroundBusy(true);
}
function resumePreviewsWhenIdle() {
  if (previewIdleTimer) clearTimeout(previewIdleTimer);
  previewIdleTimer = setTimeout(() => {
    previewIdleTimer = null;
    const s = get();
    if (!s.developing && !s.redecoding && !decodeWorkPending() && !s.batchExporting && !s.exportOpen && !inFlight && !originalInFlight
      && !(s.cameraExposureReference?.busy && s.cameraExposureReference.key === cameraReferenceKey(s))
      && s.hostState.phase === 'ready') {
      importPreviews.setForegroundBusy(false);
      setDisplayCacheForegroundBusy(false);
    }
  }, 1200);
}
function queueImportPreviews() {
  const s = get();
  importPreviews.replace(s.hello?.thumbnail_options?.includes('embedded-only')
    ? s.frames.filter((f) => isRawPath(f.path)).map((f) => ({ path: f.path, key: JSON.stringify([f.path, f.size, f.mtime_ms]) })) : [], s.selection ?? undefined);
}
let wantedGen = 0;
// Session IDs can be reused by a restarted native process. An epoch also
// prevents an old worker's finally block from releasing a new worker's slot.
let engineEpoch = 0;
let inFlight = false;
interface FullRenderTask {
  connection: ReturnType<typeof host>;
  epoch: number;
  session: string;
  progressId: string;
  canCancel: boolean;
  cancelRequested: boolean;
}
let fullRenderSerial = 0;
let activeFullRender: FullRenderTask | null = null;
/** Keep the worker slot until its actual reply; cancellation only asks the
 * selected host to stop this obsolete request at a safe checkpoint. */
function cancelFullRefinement() {
  const task = activeFullRender;
  if (!task || task.epoch !== engineEpoch || task.cancelRequested) return;
  task.cancelRequested = true;
  if (task.canCancel) void task.connection.cancel(task.session, task.progressId).catch(() => {});
}
let parameterInteractions=0;
let rawParameterInteractions=0;
let parameterInteractionEpoch=0;
let sentPreviewEdge: {session:string;edge:number}|null=null;
/** A scrub may produce edits faster than any renderer. Present completed
 * intermediate previews during it, then converge to the exact final edit. */
export function beginParameterInteraction() {
  const owner={epoch:engineEpoch,session:get().engineSession,path:get().selection};
  const scope=parameterInteractionEpoch,raw=get().rawEditing;
  const isCurrent=()=>scope===parameterInteractionEpoch&&owner.epoch===engineEpoch
    &&owner.session===get().engineSession&&owner.path===get().selection;
  parameterInteractions++;
  if(raw){
    rawParameterInteractions++;
    cancelRawRefinement();
    if(decodeTimer||decodeInFlight||pendingDecodePreview){deferredDecode=owner;set({rawDraftPending:true});}
    if(decodeTimer)clearTimeout(decodeTimer);decodeTimer=null;
    originalGeneration++;originalCanonicalWanted=false;pendingDecodePreview=null;
  }
  if(fullTimer)clearTimeout(fullTimer);
  cancelFullRefinement();
  let ended=false;
  const end=()=>{if(ended)return;ended=true;if(scope!==parameterInteractionEpoch)return;
    parameterInteractions=Math.max(0,parameterInteractions-1);
    if(raw)rawParameterInteractions=Math.max(0,rawParameterInteractions-1);
    if(!isCurrent())return;
    if(parameterInteractions===0&&deferredDecode&&decodeOwnerCurrent(deferredDecode)){
      deferredDecode=null;scheduleRedecode(false,true);
    }else if(parameterInteractions===0&&get().engineSession&&!get().batchExporting)void requestPrint();};
  return Object.assign(end,{isCurrent});
}
function clearParameterInteractions(){parameterInteractionEpoch++;parameterInteractions=0;rawParameterInteractions=0;deferredDecode=null;decodeCanonicalWanted=false;set({rawDraftPending:false});}
let fullTimer: ReturnType<typeof setTimeout> | null = null;
let viewDetailTimer: ReturnType<typeof setTimeout> | null = null;
let latitudeTimer: ReturnType<typeof setTimeout> | null = null;
let latitudeGeneration = 0;
let placementTask: number | null = null;
let placementTaskGeneration = 0;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let savePending = false;
let saveRevision = 0;
let saveTask: Promise<void> | null = null;
let agentRevision: string | undefined;
let agentPolling = false;
let agentPollTimer: ReturnType<typeof setInterval> | null = null;
const pendingExternalPaths = new Set<string>();
let savedDocument: { path: string; content: string } | null = null;
const pairSourceSidecars = new Map<string, Sidecar>();
let pairTimer: ReturnType<typeof setTimeout> | null = null;
let lastUndoAt = 0;
let openGen = 0;
let readingSelection: number | null = null;
let originalGeneration = 0;
let originalInFlight = false;
let originalCanonicalWanted = false;
let activeOriginalRequest: { stamp: string; canonical: boolean; generation: number } | null = null;
let lastOriginalKey: string | null = null;
let neutralPickGeneration = 0;
let neutralPairSide: PairSide | null = null;
let neutralPreviousOriginal: boolean | null = null;
const FULL_DELAY_MS = 400;
interface OpenTrace {
  generation: number; path: string; origin: 'select' | 'develop'; started: number;
  developStarted?: number; openCallMs?: number; originalMs?: number;
  session?: string; committedAt?: number; drawn?: boolean;
  visibleAt?: number; visibleSource?: string; visibleDrawn?: boolean;
}
let openTrace: OpenTrace | null = null;
const elapsed = (start: number) => Math.round((performance.now() - start) * 10) / 10;

function noteVisible(source: string) {
  const trace = openTrace;
  if (!trace || trace.generation !== openGen || trace.visibleAt !== undefined) return;
  trace.visibleAt = performance.now(); trace.visibleSource = source;
  platform().log('info', `session: preview_visible ${JSON.stringify({ event: 'committed', source, total_ms: elapsed(trace.started) })}`);
}

function noteFirstViewCommitted(sid: string, width: number, height: number, renderMs: number) {
  noteVisible('engine');
  const trace = openTrace;
  if (!trace || trace.generation !== openGen || trace.session !== sid || trace.committedAt !== undefined) return;
  trace.committedAt = performance.now();
  platform().log('info', `session: first_view ${JSON.stringify({ event: 'committed', origin: trace.origin,
    total_ms: elapsed(trace.started), develop_ms: trace.developStarted === undefined ? null : elapsed(trace.developStarted),
    open_call_ms: trace.openCallMs, render_call_ms: Math.round(renderMs * 10) / 10,
    original_thumbnail_ms: trace.originalMs ?? null, original_thumbnail_pending: trace.originalMs === undefined,
    width, height, display: get().displaySpace })}`);
}

/** Called after WebGL accepts the first draw. This is submission, not a
 * monitor presentation timestamp; it includes host/transport and UI delays.
 */
export function notePreviewDrawn(drawn?: { imageVersion: number; print: typeof frameImages.print; original: typeof frameImages.original; compare: number }) {
  // A store commit is not a displayed change. Only the exact textures drawn
  // for the latest recipe and current page can finish a decode operation.
  if (drawn && pendingDecodePreview && decodePreviewCurrent()) {
    const s = get(), expected = decodeUsesOriginal(s) ? 2 : s.comparing ? 1 : 0;
    const ready = pendingDecodePreview.ready;
    if (drawn.imageVersion === s.imageVersion && drawn.compare === expected
      && (expected === 2 || ready.print?.image === drawn.print && ready.print.generation === wantedGen)
      && (expected === 0 || ready.original?.image === drawn.original && ready.original.generation === originalGeneration)) {
      pendingDecodePreview = null;
      set({ redecoding: false, status: '' });
      resumePreviewsWhenIdle();
    }
  }
  if (drawn && drawn.imageVersion === get().imageVersion && drawn.compare === 2 && drawn.original === frameImages.original
    && drawn.original?.temporaryPreview) scheduleRawRefinement();
  const trace = openTrace;
  if (trace && trace.generation === openGen && trace.visibleAt !== undefined && !trace.visibleDrawn) {
    trace.visibleDrawn = true;
    platform().log('info', `session: preview_visible ${JSON.stringify({ event: 'draw_submitted', source: trace.visibleSource,
      total_ms: elapsed(trace.started), commit_to_draw_ms: elapsed(trace.visibleAt) })}`);
  }
  if (!frameImages.print || !trace || trace.generation !== openGen || trace.session !== get().engineSession
    || trace.committedAt === undefined || trace.drawn) return;
  trace.drawn = true;
  platform().log('info', `session: first_view ${JSON.stringify({ event: 'draw_submitted', origin: trace.origin,
    total_ms: elapsed(trace.started), commit_to_draw_ms: elapsed(trace.committedAt) })}`);
}

function noteError(op: string, e: unknown) {
  const msg = e instanceof HostCallError ? `${e.message} (${e.code})` : e instanceof Error ? e.message : String(e);
  platform().log('error', `${op}: ${msg}`);
  set({ lastError: `${op}: ${msg}`, status: tz(`${op} failed: ${msg}`, `${op} 失败：${msg}`) });
}

function previewEdge() {
  return settingsStore.getState().previewLongEdge;
}

function wireParams(p: FilmParams) {
  const id=get().maskPreviewId;
  const viewed=id&&p.sceneMasks?.some(m=>m.id===id)?{...p,sceneMasks:p.sceneMasks.filter(m=>m.id!==id)}:p;
  return { ...fullDelta(viewed, get().gate, get().catalog), preview_long_edge: previewEdge() };
}

export function hostViews(): boolean { return !!get().hello?.methods?.includes('render_view'); }

/** Only bounded fit pictures go to disk. Their exact render snapshot is part
 * of the key; they can warm the display but can never satisfy engine work. */
function cachedDisplayDescriptor(kind: 'print' | 'original', s: SessionState, tier: 'full' | 'live' = 'full'): DisplayCacheDescriptor | null {
  // A failed decode leaves the host on its previous input. It may still
  // reprint that input, but must not cache it under the unaccepted recipe.
  if (s.decodeError) return null;
  if(s.maskPreviewId)return null;
  if (!s.selection || s.batchExporting || !s.view.fit || s.tool === 'crop' || s.pairPlacing || s.sidecar.placementNeedsFit) return null;
  if (kind === 'print' && s.sidecar.noFilm && !s.gate.noFilm) return null;
  const canonicalDecode = (d: DecodeSettings) => modeOf(d) === 'As Shot' ? { ...d, temperature: 0, tint: 0 } : d;
  const pair = s.pair ? { ...pairSnapshotFor(s.pair, s.sidecar.params),
    left: s.pair.left ? { ...s.pair.left, decode: canonicalDecode(s.pair.left.decode) } : null,
    right: s.pair.right ? { ...s.pair.right, decode: canonicalDecode(s.pair.right.decode) } : null } : null;
  const longEdge = Math.min(Math.max(previewEdge(), s.canvasPx.width, s.canvasPx.height), s.maxTextureSize ?? 16384);
  return { kind, sources: [s.selection, ...(s.pair ? PAIR_SIDES.flatMap((side) => s.pair![side] ? [s.pair![side]!.path] : []) : [])],
    configuration: { version: instantKind(s.sidecar.params.filmStock) ? 6 : 3, decode: canonicalDecode(s.sidecar.decode), pair, display: s.displaySpace,
      format: previewFormat(s.hello, kind === 'print' ? 'view' : 'source'), longEdge,
      ...(kind === 'print' || pair ? { params: wireParams(s.sidecar.params) } : {}),
      ...(kind === 'print' ? { tier, noFilm: s.sidecar.noFilm, filmStrength: s.sidecar.filmStrength, adjustments: s.sidecar.adjustments,
        geometry: canvasGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm),
        sourceGeometry: sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm) ?? GEOMETRY_DEFAULT } : {}),
    } };
}
function cacheDisplay(key: string | null, image: Parameters<typeof writeDisplayCache>[1], sourceSize: SessionState['nativeSize'], retain = true, disk = true, family?:string) {
  if (!key || image.temporaryPreview) return;
  // The film canvas may include an edge or an upstream source cut. Retain the
  // decoded source dimensions separately for editing before native open lands.
  const cachedImage = { ...image, cachedSourceSize: sourceSize };
  void writeDisplayCache(key, cachedImage, { retain, disk, family }).catch(() => {});
}
// File identity/resource hashing is optional display-cache work. It never
// delays a native request or its visible commit. Retain at most one image per
// surface while a key is pending, rather than a photo per obsolete key task.
let cacheWriteSerial = 0;
const pendingDisplayWrites: Partial<Record<'print' | 'original', { id: number; commit: (keys: (string | null)[]) => void }>> = {};
function commitDisplayKeys(kind: 'print' | 'original', id: number, keys: (string | null)[]) {
  const job = pendingDisplayWrites[kind];
  if (job?.id !== id) return;
  delete pendingDisplayWrites[kind];
  job.commit(keys);
}
function deferDisplayWrite(kind: 'print' | 'original', keys: Promise<(string | null)[]>, commit: (keys: (string | null)[]) => void) {
  const id = ++cacheWriteSerial;
  pendingDisplayWrites[kind] = { id, commit };
  void keys.then((resolved) => commitDisplayKeys(kind, id, resolved)).catch(() => {
    if (pendingDisplayWrites[kind]?.id === id) delete pendingDisplayWrites[kind];
  });
}
const displayKeys = (...descriptors: (DisplayCacheDescriptor | null)[]) => Promise.all(descriptors.map((d) => d ? displayCacheKey(d).catch(() => null) : null));
async function warmDisplayFromCache(path: string, generation: number) {
  const s = get();
  await Promise.all((['print', 'original'] as const).map(async (kind) => {
    const descriptor = cachedDisplayDescriptor(kind, s); if (!descriptor) return;
    const stamp = JSON.stringify(descriptor);
    let image = await readDisplayCache(await displayCacheKey(descriptor), { retain: kind === 'print', foreground: true });
    let tier: 'full' | 'live' = 'full';
    if (!image && kind === 'print') {
      const live = cachedDisplayDescriptor(kind, s, 'live');
      if (live) image = await readDisplayCache(await displayCacheKey(live), { foreground: true });
      tier = 'live';
    }
    if (!image && kind === 'original' && !s.pair)
      image = await readDisplayCache(await displayCacheKey(cameraDescriptor(path)), { retain: false, foreground: true });
    if (!image || generation !== openGen || get().selection !== path || JSON.stringify(cachedDisplayDescriptor(kind, get())) !== stamp) return;
    if (kind === 'print') {
      if (frameImages.print || get().rawEditing && lastOriginalKey !== null) return;
      frameImages.print = { ...image, tier, reprinted: false, ms: 0 };
      noteVisible('film-cache');
      const source = (image as typeof image & { cachedSourceSize?: SessionState['nativeSize'] }).cachedSourceSize;
      set({ imageVersion: get().imageVersion + 1, nativeSize: get().nativeSize ?? source ?? image.nativeSize ?? null,
        status: tz('Showing cached preview while the engine opens this photograph…', '正在显示缓存预览，引擎继续载入照片…') });
    } else if (lastOriginalKey === null) {
      if (!frameImages.print) noteVisible('source-cache');
      frameImages.original = image; set({ imageVersion: get().imageVersion + 1 });
    }
  }));
}

/** Read-only bridge for the independent lighttable. Exact keys include the
 * saved recipe, masks, geometry, source identity and actual engine resources.
 * A miss is never substituted with a camera preview labelled as developed. */
export async function cachedReviewDisplay(path: string, sidecar: Sidecar) {
  if (isPairPath(path)) return null;
  const snapshot = { ...get(), selection: path, sidecar, pair: null, maskPreviewId: null,
    pairPlacing: false, tool: 'select' as const, view: { ...get().view, fit: true } };
  for (const tier of ['full', 'live'] as const) {
    const descriptor = cachedDisplayDescriptor('print', snapshot, tier);
    if (descriptor) { const image = await readDisplayCache(await displayCacheKey(descriptor), { retain: false }); if (image) return image; }
  }
  return null;
}

/** Bound readback by the displayed detail, independently of the film tier.
 * Full-source film/grain still runs at native resolution after the idle delay.
 * 0 requests native output; nonzero is a GPU resize before CPU readback.
 */
export function viewLongEdge(s: Pick<SessionState, 'nativeSize' | 'sidecar' | 'tool' | 'view' | 'canvasPx' | 'maxTextureSize'>, preview = previewEdge()): number {
  const geometry = s.tool === 'crop' ? GEOMETRY_DEFAULT : s.sidecar.geometry;
  const out = s.nativeSize ? outputSize(geometry, s.nativeSize) : null;
  const nativeEdge = out ? Math.max(out.width, out.height) : Infinity;
  const fit = s.view.fit || s.tool === 'crop';
  const wanted = fit ? Math.max(preview, s.canvasPx.width, s.canvasPx.height)
    : Math.max(preview, Math.ceil(nativeEdge * Math.min(s.view.zoom, 1)));
  const edge = Math.max(1, Math.min(Math.ceil(wanted), s.maxTextureSize ?? 16384));
  return nativeEdge <= edge ? 0 : edge;
}

export function noteTextureLimit(maxTextureSize: number) {
  const before = viewLongEdge(get());
  if (get().maxTextureSize === maxTextureSize) return;
  set({ maxTextureSize });
  if (hostViews() && before !== viewLongEdge(get()) && !get().batchExporting) void requestPrint();
  void refreshOriginal();
}

export function noteDisplaySpace(displaySpace: 'srgb' | 'display-p3') {
  if (get().displaySpace === displaySpace) return;
  set({ displaySpace });
  if (hostViews() && !get().batchExporting) void requestPrint();
  void refreshOriginal();
}

async function renderForView(sid: string, tier: 'live' | 'full', gen: number, reprint = false, task?: FullRenderTask) {
  const s = get();
  const connection = task?.connection ?? host();
  const current = () => gen === wantedGen && get().engineSession === sid &&
    (!task || (!task.cancelRequested && task.epoch === engineEpoch));
  if (s.sidecar.noFilm && (s.pair || !s.gate.noFilm || !hostViews()))
    throw new Error(tz('This engine or half-frame pair cannot bypass film simulation.', '此引擎或半格拼接不支持不应用胶片模拟。'));
  if (!hostViews()) return connection.render(sid, tier, { reprint, ...(task ? { progressId: task.progressId } : {}) });
  if (tier === 'full' && s.pair) await flushSave();
  const descriptor = cachedDisplayDescriptor('print', s, tier);
  const fullDescriptor = tier === 'live' ? cachedDisplayDescriptor('print', s) : null;
  if (!current()) throw new Error('Superseded display request');
  const adjustments=s.maskPreviewId?{...s.sidecar.adjustments,localMasks:s.sidecar.adjustments.localMasks?.map(m=>m.id===s.maskPreviewId?{...m,enabled:false}:m)}:s.sidecar.adjustments;
  const image = await connection.renderView(sid, tier, { adjustments,
    ...(s.gate.upstream?{params:{scene_layers:s.sidecar.params.sceneMasks?.length?JSON.stringify(s.sidecar.params.sceneMasks.filter(m=>m.id!==s.maskPreviewId)):''}}:{}),
    ...(task ? { progress_id: task.progressId } : {}),
    ...stochasticWire(s),
    ...(instantKind(s.sidecar.params.filmStock) ? { instant_paper: s.tool !== 'crop' } : {}),
    ...filmStrengthWire(s.sidecar),
    ...(s.sidecar.noFilm ? { no_film: true } : {}),
    geometry: s.tool === 'crop' ? GEOMETRY_DEFAULT : canvasGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm),
    source_geometry: sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm) ?? GEOMETRY_DEFAULT,
    display: s.displaySpace, generation: gen, long_edge: viewLongEdge(s) });
  if (current() && image.pairInfo) set({ pairInfo: image.pairInfo });
  if (current() && !image.temporaryPreview && parameterInteractions===0) {
    const keys = displayKeys(descriptor, fullDescriptor ?? descriptor,
      tier === 'full' && !s.pair && s.selection ? cameraDescriptor(s.selection) : null);
    deferDisplayWrite('print', keys, ([cacheKey = null, fullKey = null, cameraKey = null]) => {
      if (!current()) return;
      if (tier === 'full' && liveDisplayKey?.session === sid) { forgetDisplayMemoryCache(liveDisplayKey.key); liveDisplayKey = null; }
      if (tier === 'full') forgetDisplayMemoryCache(cameraKey);
      if (tier === 'live' && cacheKey) liveDisplayKey = { session: sid, key: cacheKey };
      // A resident full image with this exact edit/source/display key already
      // covers a revisit. A different edited snapshot still needs its live view.
      cacheDisplay(cacheKey, image, s.nativeSize, tier === 'full' || !peekDisplayCache(fullKey), tier === 'full', descriptor?JSON.stringify([descriptor.kind,...descriptor.sources]):undefined);
    });
  }
  return image;
}

/**
 * As Shot keeps the camera's pair in the sidecar too, once a decode reported
 * it (the Mac does the same when the decode lands). Derived: no undo step.
 */
function noteAsShot() {
  const s = get();
  const shot = s.metadata?.as_shot;
  const d = s.sidecar.decode;
  if (!shot || modeOf(d) !== 'As Shot') return;
  if (d.temperature === shot.temperature_k && d.tint === shot.tint) return;
  set({ sidecar: { ...s.sidecar, decode: { ...d, temperature: shot.temperature_k, tint: shot.tint } } });
  scheduleSave();
}

export async function requestPrint(): Promise<void> {
  wantedGen++;
  cancelFullRefinement();
  if (fullTimer) clearTimeout(fullTimer);
  if (decodeWorkPending()) return;
  if(get().rawEditing&&!get().batchExporting){void refreshOriginal();return;}
  if (get().tool === 'crop' && geometryInNegative(get().sidecar.params, get().gate, get().sidecar.noFilm)) return;
  if (inFlight) return;
  const sid = get().engineSession;
  if (!sid) return;
  const epoch = engineEpoch;
  foregroundWork();
  inFlight = true;
  let attemptedGen = wantedGen;
  try {
    for (;;) {
      if (epoch !== engineEpoch) return;
      const gen = wantedGen;
      attemptedGen = gen;
      resolveCurrentFilmEdge();
      const s = get();
      if (s.engineSession !== sid) return;
      if (decodeWorkPending()) return;
      if(s.rawEditing&&!s.batchExporting)return;
      if (s.tool === 'crop' && geometryInNegative(s.sidecar.params, s.gate, s.sidecar.noFilm)) return;
      const want = s.sidecar.params;
      if (s.pair && JSON.stringify(pairSnapshotFor(s.pair, want)) !== sentPair) {
        const snapshot = pairSnapshotFor(s.pair, want);
        const result = await host().updatePair(sid, snapshot, wireParams(want));
        if (epoch !== engineEpoch || get().engineSession !== sid) return;
        sentPair = JSON.stringify(pairWithMeterReadings(snapshot, snapshot, result.pair_info, want.autoExposureMethod));
        adoptPairMeterReadings(snapshot, result.pair_info, want.autoExposureMethod);
        sentParams = want;
        if (gen !== wantedGen) continue;
        set({ nativeSize: { width: result.width, height: result.height }, pairInfo: result.pair_info ?? null, metadata: result.metadata });
        lastOriginalKey = null;
        void refreshOriginal();
      }
      const d = sentParams ? paramsDelta(want, sentParams, s.gate, s.catalog) : { delta: wireParams(want), layers: new Set(['shoot']) };
      // CPU interaction uses a smaller physical live tier, never a smaller
      // export source. Restore the user's preview size immediately on release.
      if(s.hello?.capabilities?.backend?.working_precision==='float64') {
        const edge=parameterInteractions?Math.min(previewEdge(),800):previewEdge();
        if((sentPreviewEdge?.session===sid?sentPreviewEdge.edge:previewEdge())!==edge) {
          d.delta.preview_long_edge=edge;
          // A tier-size change rebuilds this negative; it is not a reprint.
          d.layers.add('shoot');
        }
      }
      if (Object.keys(d.delta).length) {
        await host().setParams(sid, d.delta);
        if (epoch !== engineEpoch) return;
        sentParams = want;
        if(typeof d.delta.preview_long_edge==='number')sentPreviewEdge={session:sid,edge:d.delta.preview_long_edge};
      }
      const reprint = d.layers.size === 1 && d.layers.has('print');
      const r = await renderForView(sid, 'live', gen, reprint);
      if (epoch !== engineEpoch || get().engineSession !== sid) return;
      const intermediate=parameterInteractions>0&&!decodeWorkPending()&&!get().rawEditing
        &&s.sidecar.noFilm===get().sidecar.noFilm&&s.displaySpace===get().displaySpace;
      if (gen === wantedGen || intermediate) {
        frameImages.print = r;
        if(gen===wantedGen)noteDecodePreview('print', r, gen);
        set({ imageVersion: get().imageVersion + 1, badge: 'preview', ...(!get().redecoding ? { status: '' } : {}) });
        noteFirstViewCommitted(sid, r.width, r.height, r.ms);
        if(gen===wantedGen){if (s.pair) notePairExposure(get());
        else await refreshExposureReading(gen);}
      }
      if (gen === wantedGen) break;
    }
  } catch (e) {
    if (epoch === engineEpoch && get().engineSession === sid && attemptedGen === wantedGen) {
      failDecodePreview('print', e);
      noteError(tz('Render', '渲染'), e);
    }
    return;
  } finally {
    if (epoch === engineEpoch) {
      inFlight = false;
      resumePreviewsWhenIdle();
      // An obsolete failure must neither overwrite the new frame's status nor
      // lose an edit which arrived while that failed request was in flight.
      if ((attemptedGen !== wantedGen || get().engineSession !== sid) && get().engineSession && !get().batchExporting)
        void requestPrint();
    }
  }
  if (epoch !== engineEpoch || await resolvePendingPlacement()) return;
  if (epoch !== engineEpoch) return;
  scheduleFull();
}

function scheduleFull() {
  if (fullTimer) clearTimeout(fullTimer);
  // An export run renders the frame itself, at the file's own resolution.
  if (get().batchExporting || parameterInteractions>0) return;
  const gen = wantedGen;
  fullTimer = setTimeout(() => void renderFull(gen), FULL_DELAY_MS);
}

async function renderFull(gen: number) {
  const epoch = engineEpoch;
  const s = get();
  if(s.rawEditing||parameterInteractions>0)return;
  const sid = s.engineSession;
  if (!sid || inFlight || gen !== wantedGen || (s.tool === 'crop' && geometryInNegative(s.sidecar.params, s.gate, s.sidecar.noFilm))) return;
  const native = s.nativeSize;
  // A frame no larger than the preview edge is already at its own size.
  if (native && Math.max(native.width, native.height) <= previewEdge() && temporaryDecodeSession !== sid) {
    set({ badge: 'full' });
    const descriptor=cachedDisplayDescriptor('print',s,'live'),picture=frameImages.print;
    if(descriptor&&picture)deferDisplayWrite('print',displayKeys(descriptor),([key = null])=>{if(gen===wantedGen&&get().engineSession===sid)cacheDisplay(key,picture,native,true,true,JSON.stringify([descriptor.kind,...descriptor.sources]));});
    await refreshThumb();
    scheduleLatitudeRefresh();
    return;
  }
  inFlight = true;
  foregroundWork();
  const task: FullRenderTask = { connection: host(), epoch, session: sid,
    progressId: `editor-full-${epoch}-${++fullRenderSerial}`, canCancel: !!s.hello?.methods?.includes('cancel'), cancelRequested: false };
  activeFullRender = task;
  try {
    const t0 = performance.now();
    const r = await renderForView(sid, 'full', gen, false, task);
    if (activeFullRender === task) activeFullRender = null;
    // Dropped when the generation, selection or session moved (ARCHITECTURE §7.3).
    if (task.cancelRequested || epoch !== engineEpoch || gen !== wantedGen || get().engineSession !== sid) return;
    frameImages.print = r;
    noteDecodePreview('print', r, gen);
    if (!r.temporaryPreview && temporaryDecodeSession === sid) {
      temporaryDecodeSession = null; lastOriginalKey = null; void refreshOriginal();
    }
    platform().log('info', `session: full render ${r.width}x${r.height} landed in ${Math.round(performance.now() - t0)} ms`);
    set({ imageVersion: get().imageVersion + 1, badge: 'full' });
    await refreshThumb();
    scheduleLatitudeRefresh();
  } catch (e) {
    if (!task.cancelRequested && epoch === engineEpoch && gen === wantedGen && get().engineSession === sid) noteError(tz('Full render', '全尺寸渲染'), e);
  } finally {
    if (activeFullRender === task) activeFullRender = null;
    if (epoch === engineEpoch) {
      inFlight = false;
      resumePreviewsWhenIdle();
      if (gen !== wantedGen) void requestPrint();
    }
  }
}

async function refreshThumb() {
  const s = get();
  if (!s.selection || !frameImages.print) return;
  const gen = wantedGen;
  // The filmstrip expects the WHOLE photograph so it can apply orientation
  // and the crop mask once. A displayed render_view has already baked them.
  // Request a small uncropped view from the selected renderer's print cache instead of
  // copying/encoding a full-resolution image in the browser.
  const options={
    ...stochasticWire(s),
    ...filmStrengthWire(s.sidecar),
    ...(s.sidecar.noFilm ? { no_film: true } : {}),
    ...(instantKind(s.sidecar.params.filmStock)?{instant_paper:true}:{}),
    adjustments: s.sidecar.adjustments, geometry: !s.sidecar.noFilm&&instantKind(s.sidecar.params.filmStock)?s.sidecar.geometry:GEOMETRY_DEFAULT,
    source_geometry: sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm) ?? GEOMETRY_DEFAULT,
    display: 'srgb' as const, generation: gen, long_edge: THUMB_EDGE,
  };
  const img=hostViews()&&s.engineSession?await host().renderView(s.engineSession,frameImages.print.tier,options):frameImages.print;
  if (gen !== wantedGen || get().selection !== s.selection) return;
  const url = await makeThumbFromPrint(img);
  if (url && gen === wantedGen && get().selection === s.selection) {
    if (!s.sidecar.noFilm && instantKind(s.sidecar.params.filmStock)) thumbs.setPrint(s.selection, url, true, 'instant');
    else thumbs.setPrint(s.selection, url, !!sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm));
    set({ thumbVersion: get().thumbVersion + 1 });
  } else if (url) URL.revokeObjectURL(url);
}

// -------------------------------------------------------------- persistence

const photoEdits=createPhotoEdits({load:path=>platform().sidecarLoad(path),save:(path,value)=>platform().sidecarSave(path,value)},()=>settingsStore.getState().rememberPhotoEdits);
const pairEdits=createPhotoEdits({load:path=>platform().pairLoad(path),save:(path,value)=>platform().pairSave(path,value)},()=>settingsStore.getState().rememberPhotoEdits);
// Background exports see the same edits as reopening a frame, including
// the session-only changes kept when automatic persistence is off.
export function exportEditSources() {
  return { load: photoEdits.load, loadPair: pairEdits.load,
    rawDecoder: get().hello?.raw_decoders ? settingsStore.getState().rawDecoder : undefined };
}
settingsStore.subscribe((next,previous)=>{
  if(next.rememberPhotoEdits&&!previous.rememberPhotoEdits&&get().selection) scheduleSave();
});

function scheduleSave() {
  savePending = true;
  saveRevision++;
  if (saveTimer) clearTimeout(saveTimer);
  if (get().externalEditConflict) { saveTimer = null; return; }
  saveTimer = setTimeout(() => void flushSave(), 500);
}

export async function flushSave(): Promise<void> {
  await pairDecodeSave.catch(() => {});
  if (saveTask) await saveTask;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!savePending || get().externalEditConflict) return;
  const s = get();
  if (!s.selection) return;
  const path = s.selection;
  const revision = saveRevision;
  saveTask = (async () => { try {
    await photoEdits.save(path, { ...encodeSidecar(s.sidecar), spektraHistory: encodeEditHistory(historyEntry(s.sidecar, s.pair), s.undo, s.redo, { label: s.historyLabel, snapshots: s.editSnapshots }) });
    if (get().selection === path) savedDocument = { path, content: sidecarContent(encodeSidecar(s.sidecar)) };
    if (s.pair) {
      const pair = encodePair(s.pair), value = JSON.stringify(pair);
      if (savedPair?.path !== path || savedPair.value !== value) {
        await pairEdits.save(path, pair);
        savedPair = { path, value };
      }
    }
    if (revision === saveRevision) savePending = false;
    set({ savedGeometry: { ...get().savedGeometry, [path]: s.sidecar.geometry } });
  } catch (e) {
    if (get().selection === s.selection && String(e).includes('EXTERNAL_EDIT_CONFLICT')) markExternalConflict();
    else noteError(tz('Saving settings', '保存设置'), e);
  } })();
  try { await saveTask; } finally { saveTask = null; }
}

/** The native close callback must await the debounced recipe/history write. */
export async function flushEditsBeforeClose(): Promise<boolean> {
  await flushSave();
  return !savePending && !get().externalEditConflict;
}

function markExternalConflict() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const message = tz('This photo was edited externally. Your current edits are kept; automatic saving is paused. Reload to use the saved external edits.',
    '这张照片已被外部修改。当前编辑已保留，自动保存已暂停；重新加载可使用外部保存的设置。');
  set({ externalEditConflict: true, status: message, lastError: message });
}

const journalPath = (path: string) => /^[a-z]:[\\/]/i.test(path) ? path.replaceAll('\\', '/').toLowerCase() : path.replaceAll('\\', '/');
function sidecarContent(raw: unknown): string {
  const value = encodeSidecar(decodeSidecar(raw));
  delete value._spkRevision; delete value.source;
  const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, item]) => [k, sorted(item)])) : v;
  return JSON.stringify(sorted(value));
}
function currentHasExternalChange() {
  const s = get();
  return [s.selection, s.pair?.left?.path, s.pair?.right?.path].some((p) => p && pendingExternalPaths.has(journalPath(p)));
}

/** The journal is a notification only. Save safety comes from the revision
 * token carried by each Sidecar.raw snapshot, not from polling timing. */
export async function pollAgentChanges(): Promise<void> {
  if (agentPolling) return;
  agentPolling = true;
  try {
    const journal = await platform().agentChanges();
    if (agentRevision === undefined) { agentRevision = journal?.revision ?? ''; return; }
    if (journal && journal.revision !== agentRevision) {
      agentRevision = journal.revision;
      for (const path of journal.paths) pendingExternalPaths.add(journalPath(path));
      const s = get(), geometry = { ...s.savedGeometry };
      if (journal.all && s.selection) {
        // A burst can exceed the journal's bounded path list. Compare the
        // saved snapshots, including both pair sources, before reloading.
        const baseline = savedDocument?.path === s.selection ? savedDocument.content : sidecarContent(encodeSidecar(s.sidecar));
        const raw = await platform().sidecarLoad(s.selection);
        if (sidecarContent(raw) !== baseline) pendingExternalPaths.add(journalPath(s.selection));
        if (s.pair) {
          const diskPair = decodePair(await platform().pairLoad(s.selection));
          if (!diskPair || JSON.stringify(encodePair(diskPair)) !== savedPair?.value) pendingExternalPaths.add(journalPath(s.selection));
          for (const side of PAIR_SIDES) {
            const hole = s.pair[side]; if (!hole) continue;
            const source = pairSourceSidecars.get(hole.path);
            const disk = await platform().sidecarLoad(hole.path);
            if (!source || sidecarContent(disk) !== sidecarContent(encodeSidecar(source))) pendingExternalPaths.add(journalPath(hole.path));
          }
        }
      }
      if (get().selection !== s.selection || get().frames !== s.frames) return;
      for (const frame of s.frames) {
        // Any source change can affect an unopened pair's thumbnail.
        if (!journal.all && !pendingExternalPaths.has(journalPath(frame.path)) && !isPairPath(frame.path)) continue;
        thumbs.invalidate(frame.path); delete geometry[frame.path];
        if (frame.path !== s.selection) void platform().sidecarLoad(frame.path).then((raw) => {
          if (get().selection !== frame.path && get().frames.some((f) => f.path === frame.path) && raw)
            set({ savedGeometry: { ...get().savedGeometry, [frame.path]: decodeSidecar(raw).geometry } });
        }).catch(() => {});
      }
      set({ savedGeometry: geometry, thumbVersion: get().thumbVersion + 1 });
    }
    if (!currentHasExternalChange()) return;
    const s = get();
    if (s.externalEditConflict) return;
    if (savePending || saveTask) { markExternalConflict(); return; }
    if (!s.selection || s.batchExporting || s.developing || s.redecoding || s.exportOpen || s.tool !== 'select'
      || s.pairPlacing || inFlight || originalInFlight || decodeTimer || pairTimer || placementTask !== null) return;
    await select(s.selection, { externalReload: true });
  } catch (e) {
    platform().log('warn', `external edits: ${String(e)}`);
  } finally { agentPolling = false; }
}

export async function reloadExternalEdits(): Promise<void> {
  const s = get();
  if (!s.selection || s.batchExporting || s.developing || s.redecoding) return;
  if (s.externalEditConflict && !await platform().confirm(tz('Reload external edits', '重新加载外部编辑'),
    tz('Reload the saved version? This discards the unsaved edits currently shown for this photo.', '重新加载已保存的版本？这会丢弃这张照片当前未保存的编辑。'))) return;
  if (get().selection !== s.selection || get().sidecar !== s.sidecar || get().pair !== s.pair) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null; savePending = false;
  await select(s.selection, { externalReload: true });
}

function pushUndo() {
  const now = performance.now();
  if (now - lastUndoAt < 500) return;
  lastUndoAt = now;
  const sc = get().sidecar;
  const undo = [...get().undo, historyEntry(sc, get().pair, get().historyLabel)].slice(-60);
  set({ undo, redo: [], historyLabel: undefined });
}

/**
 * A positive has no paper stage (`Session.applyFilmStageRule` on the Mac).
 * Keep the paper choice, and leave negatives alone: scanning a negative
 * without paper is an explicit option too. This is session policy, not an
 * engine restriction on experiments with positive-to-paper rendering.
 */
function filmStageParams(p: FilmParams): FilmParams {
  return normalizeStockPair(p, get().catalog);
}

/** Resolve metadata only for the currently opened source, never while loading
 * a new sidecar with the previous photo's metadata still in the store. */
function resolveCurrentFilmEdge() {
  const s = get();
  if (!s.nativeSize) return;
  let sc = s.sidecar;
  if (!s.pair && edgeEffective(sc.params.filmEdge, s.gate)) {
    const geometry = gateFramed(sc.geometry, sc.params.filmEdge, s.nativeSize);
    if (!jsonEqual(geometry, sc.geometry)) sc = { ...sc, geometry, heldCrop: sc.heldCrop ?? sc.geometry };
  }
  const params = s.pair ? resolvePairParams(sc.params, s.pair, s.pairInfo?.left?.metadata ?? s.metadata, s.pairInfo?.right?.metadata ?? null, s.catalog)
    : resolveFilmEdgeParams(sc.params, sc.geometry, s.metadata, s.catalog, s.nativeSize);
  if (!jsonEqual(params, sc.params)) sc = { ...sc, params };
  if (sc !== s.sidecar) { set({ sidecar: sc }); scheduleSave(); }
}

function edgeTransition(sc: Sidecar, next: FilmParams): Sidecar {
  const s = get(), was = edgeEffective(sc.params.filmEdge, s.gate), now = edgeEffective(next.filmEdge, s.gate);
  const cameraExposure = cameraExposureAfterParams(sc.cameraExposure, sc.params, next);
  let geometry = sc.geometry, heldCrop = sc.heldCrop;
  if (s.pair) {
    return { ...sc, ...(cameraExposure ? { cameraExposure } : {}), params: { ...next, filmEdge: { ...next.filmEdge, format: '135_half', pair: true } }, geometry: GEOMETRY_DEFAULT, heldCrop: null };
  }
  if (!was && now && !next.filmEdge.followCrop) heldCrop = geometry;
  if (was && !now) { if(!sc.params.filmEdge.followCrop)geometry = heldCrop ?? { ...geometry, lockedRatio: null }; heldCrop = null; }
  if(was&&now&&next.filmEdge.followCrop!==sc.params.filmEdge.followCrop){
    if(next.filmEdge.followCrop){geometry=heldCrop??{...geometry,lockedRatio:null};heldCrop=null;}else heldCrop=geometry;
  }
  if (now && s.nativeSize && (!was || next.filmEdge.format !== sc.params.filmEdge.format || next.filmEdge.followCrop!==sc.params.filmEdge.followCrop)) geometry = gateFramed(geometry, next.filmEdge, s.nativeSize);
  return { ...sc, ...(cameraExposure ? { cameraExposure } : {}), params: next, geometry, heldCrop, state: sc.state === 'processed' ? 'stale' : sc.state };
}

function randomSeed(max = 2147483647) { return (crypto.getRandomValues(new Uint32Array(1))[0]! % max) + 1; }
export function changeFilmBody() { setParams((p) => ({ ...p, filmEdge: { ...p.filmEdge, cameraSeed: randomSeed(999) } })); }
export function advanceFilm() { setParams((p) => ({ ...p, filmEdge: { ...p.filmEdge, frameSeed: randomSeed() } })); }
export function flipFilmGate() {
  const s = get();
  if (s.nativeSize && edgeEffective(s.sidecar.params.filmEdge, s.gate))
    setGeometry((g) => gateFramed(g, s.sidecar.params.filmEdge, s.nativeSize!, (g.lockedRatio ?? 1) < 1));
}
async function seedFilmEdge(path: string, gen: number) {
  if (get().sidecar.params.filmEdge.seeded) return;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path.replaceAll('\\', '/'))));
  if (gen !== openGen || get().selection !== path) return;
  const s = get(), f = s.sidecar.params.filmEdge;
  if (f.seeded) return;
  let body = settingsStore.getState().filmEdgeBodySeed;
  if (!body) { body = randomSeed(999); settingsStore.getState().set('filmEdgeBodySeed', body); }
  const index = s.frames.findIndex((v) => v.path === path);
  const frameSeed = new DataView(digest.buffer).getUint32(0, false) & 0x7fffffff;
  set({ sidecar: { ...s.sidecar, params: { ...s.sidecar.params, filmEdge: { ...f, seeded: true, cameraSeed: body, frameSeed, frameNumber: index < 0 ? 0 : index % 99 + 1 } } } });
  scheduleSave();
}

function filmStageSidecar(sc: Sidecar): Sidecar {
  let params = filmStageParams(sc.params);
  if (sc.placementNeedsFit) {
    const intent = placementIntent(params.sceneLatitude);
    if (!jsonEqual(intent, params.sceneLatitude)) params = { ...params, sceneLatitude: intent };
  }
  return params === sc.params ? sc : { ...sc, params, state: sc.state === 'processed' ? 'stale' : sc.state };
}

/** The single door for a Layer 1 edit. */
export function setParams(fn: (p: FilmParams) => FilmParams) {
  const s = get();
  if (s.batchExporting) return;
  const next = filmStageParams(fn(s.sidecar.params));
  if (jsonEqual(next, s.sidecar.params)) return;
  pushUndo();
  if (next.filmEdge.cameraSeed !== s.sidecar.params.filmEdge.cameraSeed)
    settingsStore.getState().set('filmEdgeBodySeed', next.filmEdge.cameraSeed);
  const onStrip = edgeEffective(next.filmEdge, s.gate);
  set({ sidecar: edgeTransition(get().sidecar, next),
    ...(s.pair && s.pair.onStrip !== onStrip ? { pair: { ...s.pair, onStrip } } : {}) });
  resolveCurrentFilmEdge();
  if (!get().rawEditing && sourceGeometryFor(get().sidecar.params, get().sidecar.geometry, s.gate, get().sidecar.noFilm)) set({ showingOriginal: false, comparing: false });
  scheduleSave();
  void requestPrint();
}

// The live tiles and real click must choose exactly the same film, paper
// and viewing stage. A film's declared paper takes priority on a click.
function filmPick(p: FilmParams, filmStock: string, catalog: StockCatalog): FilmParams {
  const target = catalog.stock(filmStock)?.targetPrint;
  return { ...p, filmStock, scanFilm: catalog.isPositive(filmStock), divereInversion: false,
    printStock: target && catalog.stock(target) ? target : p.printStock };
}
function paperPick(p: FilmParams, printStock: string): FilmParams {
  return { ...p, printStock, scanFilm: false, digitalIntermediate: false, divereInversion: false };
}

export function stockPreviewSettings(id: string): Sidecar | null {
  const { catalog, sidecar, pair } = get();
  const stock = catalog.stock(id), p = sidecar.params;
  if (!stock || pair) return null;
  if (stock.stage === 'printing' && (catalog.isPositive(p.filmStock) || !catalog.canPrint(p.filmStock, id))) return null;
  const next = stock.research ? researchMaterialParams(p, id, catalog)
    : stock.stage === 'filming' ? filmPick(p, id, catalog) : paperPick(p, id);
  return next ? edgeTransition({ ...sidecar, noFilm: false }, normalizeStockPair(next, catalog)) : null;
}

export function stockPreviewBusy() {
  return inFlight || originalInFlight || parameterInteractions > 0 || decodeWorkPending();
}

/** A stock pick starts its normal viewing stage: slides scan, negatives print.
 * Unlike restoring/pasting explicit settings, it must not inherit a slide's
 * scanFilm flag. Re-picking a negative also repairs an old saved direct scan.
 * Manual no-paper selection remains available until the next stock pick.
 */
export function selectFilmStock(filmStock: string) {
  const s = get();
  if (s.batchExporting) return;
  if (s.catalog.stock(filmStock)?.research) { selectResearchMaterial(filmStock); return; }
  chooseMaterial(filmPick(s.sidecar.params, filmStock, s.catalog));
}

// One undo step for the material and leaving bypass. Request a separate
// render only when setParams would otherwise skip an unchanged selection.
function chooseMaterial(next: FilmParams) {
  showDevelopedView();
  const { sidecar } = get();
  lastUndoAt = -Infinity;
  if (sidecar.noFilm) {
    pushUndo();
    set({ sidecar: { ...sidecar, noFilm: false } });
    discardModePreview();
  }
  setParams(() => next);
  if (sidecar.noFilm && get().sidecar.params === sidecar.params) {
    scheduleSave();
    void requestPrint();
  }
}

/** Provisional material plus its declared validation conditions, one undo. */
export function selectResearchMaterial(id: string): boolean {
  const s = get();
  if (!s.selection || s.batchExporting || s.pair) return false;
  const next = researchMaterialParams(s.sidecar.params, id, s.catalog);
  if (!next) return false;
  chooseMaterial(next);
  return true;
}

/** The source choice is a frame edit, never a copied film parameter. */
export function toggleNoFilm() {
  const s = get();
  if (!s.selection || s.batchExporting || s.pair || (!s.sidecar.noFilm && !s.gate.noFilm)) return;
  lastUndoAt = -Infinity;
  pushUndo();
  set({ sidecar: { ...s.sidecar, noFilm: !s.sidecar.noFilm } });
  discardModePreview();
  scheduleSave();
  void requestPrint();
}

function discardModePreview() {
  // A film canvas may include a baked gate/crop. Never reinterpret those
  // pixels using the bypass geometry while its replacement is in flight.
  frameImages.print = null;
  const s = get();
  if (s.selection) thumbs.invalidate(s.selection);
  clearLatitude();
  set({ imageVersion: s.imageVersion + 1, thumbVersion: s.thumbVersion + 1, badge: null,
    showingOriginal: s.rawEditing, comparing: false, view: { ...s.view, fit: true, cx: .5, cy: .5 } });
}

/** Guard the action as well as the paper row: shortcuts and future callers
 * cannot send a silver/colour mismatch around the disabled picker. */
export function selectPrintStock(printStock: string) {
  if(get().batchExporting)return;
  const { catalog, sidecar } = get();
  if (catalog.isPositive(sidecar.params.filmStock) || !catalog.canPrint(sidecar.params.filmStock, printStock)) return;
  chooseMaterial(paperPick(sidecar.params, printStock));
}

/** Both materials and the viewing stage change as one undoable edit. */
export function selectStockCombination(combination: StockCombination): boolean {
  const s = get();
  if (!s.selection || s.batchExporting || (s.pair && s.pairLayer !== 'film') ||
    (combination.output === 'di' && !s.gate.digitalIntermediate)) return false;
  const next = combinationParams(s.sidecar.params, combination, s.catalog);
  if (!next) return false;
  chooseMaterial(next);
  return true;
}

/** A Layer 2 edit: reuse the GPU print cache and update the display output. */
export function setAdjustments(fn: (a: Adjustments) => Adjustments) {
  const s = get();
  if (s.pair && s.pairLayer !== 'film' && s.pair[s.pairLayer]) {
    const side = s.pairLayer, next = fn(shownAdjustments(s));
    updatePair((p) => ({ ...p, [side]: { ...p[side]!, adjustments: next } })); return;
  }
  const next = fn(s.sidecar.adjustments);
  if (jsonEqual(next, s.sidecar.adjustments)) return;
  pushUndo();
  set({ sidecar: { ...s.sidecar, adjustments: next }, autoAdjustMessage: '', autoCurveMessage: '' });
  scheduleSave();
  if (hostViews() && !s.batchExporting) void requestPrint();
}
export function setMaskPreview(id:string|null){
  const s=get();if(s.batchExporting||(s.maskPreviewId??null)===id)return;
  if(id&&!s.sidecar.adjustments.localMasks?.some(m=>m.id===id)&&!s.sidecar.params.sceneMasks?.some(m=>m.id===id))return;
  set({maskPreviewId:id});if(hostViews()&&s.engineSession)void requestPrint();
}

// Automatic Post-Dev orchestration, Copyright (C) 2026 shayt0ny.
// Measured film/paper data and RAW decode settings are never modified here.
export function canAutoAdjust(): boolean {
  const s = get();
  if(s.maskPreviewId)return false;
  return !!s.selection && !!s.engineSession && !!s.badge && !!frameImages.print && hostViews()
    && !s.batchExporting && !s.developing && !s.redecoding && !decodeWorkPending() && !s.decodeError && !s.autoAdjusting && !s.rawAuto.busy && !s.sceneAdaptation.busy
    && !s.pairPlacing && (s.tool === 'select' || s.tool === 'hand')
    && (!s.pair || s.pairLayer === 'film' && !!s.pairInfo?.left?.available && !!s.pairInfo?.right?.available)
    // UI-only choices can differ while their effective wire values are the
    // same. Use the renderer's delta contract, not whole-model equality.
    && !!sentParams && Object.keys(paramsDelta(s.sidecar.params,sentParams,s.gate,s.catalog).delta).length === 0;
}

function autoAdjustmentStamp(s: SessionState): string {
  return JSON.stringify([s.engineSession,s.selection,s.sidecar.params,s.sidecar.adjustments,s.sidecar.geometry,
    s.sidecar.decode,s.sidecar.noFilm,s.pair,s.pairLayer,s.tool]);
}

export type RawAutoMode='tone'|'white_balance'|'curve';
let rawAutoInFlight=false;
export function canAutoRaw(mode:RawAutoMode='tone'){
  const s=get();return !!s.engineSession&&s.frameKind==='raw'&&!s.pair&&!s.batchExporting&&!s.developing&&!s.redecoding&&!decodeWorkPending()&&!rawAutoInFlight&&!s.rawAuto.busy&&!s.autoAdjusting
    &&!s.sceneAdaptation.busy&&!!s.hello?.methods?.includes('auto_raw')&&(mode!=='curve'||!!s.hello.view_options?.includes('raw_auto_curve'));
}
export async function autoRaw(mode:RawAutoMode):Promise<boolean>{
  if(!canAutoRaw(mode))return false;
  const snapshot=get(),sid=snapshot.engineSession!,generation=openGen;rawAutoInFlight=true;
  const current=()=>openGen===generation&&get().selection===snapshot.selection&&get().engineSession===sid&&get().sidecar.decode===snapshot.sidecar.decode&&!get().batchExporting;
  set({rawAuto:{mode,busy:true,message:tz('Analyzing RAW…','正在分析 RAW…')}});
  try{
    await new Promise<void>(resolve=>setTimeout(resolve,0));if(!current())return false;
    const reply=await host().transport.request('auto_raw',{session:sid,mode},{timeoutMs:30_000});
    if(!current())return false;const r=reply.result;
    if(mode==='white_balance'){
      const k=r.temperature_k,t=r.tint;if(typeof k!=='number'||!Number.isFinite(k)||k<2000||k>50000||typeof t!=='number'||!Number.isFinite(t)||Math.abs(t)>150)throw new Error('Invalid RAW white balance suggestion');
      beginGesture();setDecode(d=>({...d,whiteBalance:'Custom',temperatureAsShot:false,tintAsShot:false,temperature:k,tint:t}));
    }else if(mode==='curve'){
      const c=r.curve as {points?:unknown}|undefined,pts=c?.points;
      if(!Array.isArray(pts)||pts.length<2||pts.length>64||!pts.every((p,i)=>Array.isArray(p)&&p.length===2&&p.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)&&(!i||p[0]>pts[i-1][0]&&p[1]>=pts[i-1][1])))throw new Error('Invalid RAW curve suggestion');
      const curve=decodeRawTone({curves:{luma:c}}).curves.luma;
      beginGesture();setDecode(d=>{const a=d.rawTone??RAW_TONE_DEFAULT;return{...d,rawTone:{...a,curves:{...a.curves,luma:curve}}};});
    }else{
      if(!r.raw_tone||typeof r.raw_tone!=='object')throw new Error('Invalid RAW tone suggestion');
      const next=decodeRawTone(r.raw_tone);beginGesture();setDecode(d=>{const a=d.rawTone??RAW_TONE_DEFAULT;return{...d,rawTone:{...a,exposure:next.exposure,contrast:next.contrast,highlights:next.highlights,shadows:next.shadows,whites:next.whites,blacks:next.blacks}};});
    }
    set({rawAuto:{mode,busy:false,message:mode==='curve'?tz('Automatic RAW luminance curve applied. Ctrl+Z to undo.','已生成 RAW 自动明度曲线，Ctrl+Z 可撤销。'):mode==='tone'?tz('Automatic tone applied; curves and colours kept. Ctrl+Z to undo.','已自动调整影调，保留曲线和色彩设置；Ctrl+Z 可撤销。'):tz('Automatic white balance applied. Refine with temperature, tint or the neutral picker.','已应用自动白平衡，可继续调整色温、色调或使用中性灰吸管。')}});
    return true;
  }catch(e){if(current())set({rawAuto:{mode,busy:false,message:e instanceof Error?e.message:String(e)}});return false;}
  finally{rawAutoInFlight=false;if(get().rawAuto.busy)set({rawAuto:{...get().rawAuto,busy:false}});}
}
export async function autoCurve(): Promise<boolean> {
  if (!canAutoAdjust()) return false;
  const snapshot=get(),sid=snapshot.engineSession!,stamp=autoAdjustmentStamp(snapshot),token=++autoAdjustToken;
  const current=()=>autoAdjustToken===token && !get().batchExporting && !get().redecoding && !decodeTimer && autoAdjustmentStamp(get())===stamp;
  foregroundWork();if(fullTimer)clearTimeout(fullTimer);
  set({autoAdjusting:true,autoCurveMessage:''});
  try {
    const baseline={...snapshot.sidecar.adjustments,enabled:true,curves:{...snapshot.sidecar.adjustments.curves,luma:{points:[[0,0],[1,1]] as [number,number][]}}};
    const options={geometry:canvasGeometryFor(snapshot.sidecar.params,snapshot.sidecar.geometry,snapshot.gate,snapshot.sidecar.noFilm),
      source_geometry:sourceGeometryFor(snapshot.sidecar.params,snapshot.sidecar.geometry,snapshot.gate,snapshot.sidecar.noFilm)??GEOMETRY_DEFAULT,
      ...filmStrengthWire(snapshot.sidecar), ...(instantKind(snapshot.sidecar.params.filmStock)?{instant_paper:false}:{}), ...(snapshot.sidecar.noFilm?{no_film:true}:{}),display:'srgb' as const,generation:1_100_000_000+token,long_edge:512};
    const measure=(adjustments:Adjustments)=>host().renderView(sid,'live',{...options,adjustments});
    const image=await measure(baseline);if(!current())return false;
    let regions:AutoRegion[]|undefined;
    if(edgeEffective(snapshot.sidecar.params.filmEdge,snapshot.gate,snapshot.sidecar.noFilm)){
      const layout=await host().overscanGeometry(sid);if(!current())return false;
      if(!layout.valid||!layout.gates?.length)throw Error(tz('Picture boundaries are not ready.','画面范围尚未准备完成。'));
      regions=layout.gates.map(gate=>{
        if(gate.length!==8)throw Error('Invalid film gate geometry');
        return insetAutoRegion(Array.from({length:4},(_,i)=>[gate[i*2]!,gate[i*2+1]!] as const));
      });
    }
    const before=toneStatistics(image,regions);let curve=automaticLumaCurve(before);
    if(!curve){set({autoCurveMessage:tz('Not enough tonal variation. Current curve kept.','画面层次不足，已保留当前曲线。')});return false;}
    for(let attempt=0;attempt<3;attempt++){
      const result=await measure({...baseline,curves:{...baseline.curves,luma:curve}});if(!current())return false;
      if(!addsClipping(before,toneStatistics(result,regions))){
        lastUndoAt=-Infinity;const committed=curve;
        setAdjustments(a=>({...a,enabled:true,curves:{...a.curves,luma:committed}}));
        set({autoCurveMessage:tz('Luma curve applied · Ctrl+Z to undo.','已自动调整明度曲线 · Ctrl+Z 撤销。')});return true;
      }
      curve={points:curve.points.map(([x,y])=>[x,x+(y-x)*.5])};
    }
    set({autoCurveMessage:tz('Current curve kept to protect highlight and shadow detail.','为保留高光和暗部细节，已保留当前曲线。')});return false;
  }catch(e){if(current())noteError(tz('Automatic curve','自动曲线'),e);return false;}
  finally{if(autoAdjustToken===token)set({autoAdjusting:false});resumePreviewsWhenIdle();}
}

export async function autoAdjust(): Promise<void> {
  if (!canAutoAdjust()) return;
  const snapshot = get(), sid = snapshot.engineSession!, stamp = autoAdjustmentStamp(snapshot);
  const token = ++autoAdjustToken;
  const current = () => autoAdjustToken === token && !get().batchExporting && !get().redecoding
    && !decodeTimer && autoAdjustmentStamp(get()) === stamp;
  foregroundWork(); if (fullTimer) clearTimeout(fullTimer);
  set({ autoAdjusting:true, autoAdjustMessage:'' });
  try {
    const baseline = autoToneBaseline(snapshot.sidecar.adjustments);
    const options = { geometry:canvasGeometryFor(snapshot.sidecar.params,snapshot.sidecar.geometry,snapshot.gate,snapshot.sidecar.noFilm),
      source_geometry:sourceGeometryFor(snapshot.sidecar.params,snapshot.sidecar.geometry,snapshot.gate,snapshot.sidecar.noFilm) ?? GEOMETRY_DEFAULT,
      ...filmStrengthWire(snapshot.sidecar), ...(snapshot.sidecar.noFilm ? { no_film:true } : {}), display:'srgb' as const,
      ...(instantKind(snapshot.sidecar.params.filmStock)?{instant_paper:false}:{}),generation:1_000_000_000+token, long_edge:512 };
    const measure = (adjustments: Adjustments) => host().renderView(sid,'live',{...options,adjustments});
    const image = await measure(baseline);
    if (!current()) return;
    let regions: AutoRegion[] | undefined;
    if (edgeEffective(snapshot.sidecar.params.filmEdge,snapshot.gate,snapshot.sidecar.noFilm)) {
      const layout = await host().overscanGeometry(sid);
      if (!current()) return;
      if (!layout.valid || !layout.gates?.length) throw new Error(tz('Picture boundaries are not ready; retry after the preview finishes.', '画面范围尚未准备完成，请等待预览后重试。'));
      regions = layout.gates.map((gate) => {
        if (gate.length !== 8) throw new Error('Invalid film gate geometry');
        return insetAutoRegion(Array.from({length:4},(_,i) => [gate[i*2]!,gate[i*2+1]!] as const));
      });
    } else if (snapshot.pair) {
      if (!snapshot.pairInfo?.gates?.length) throw new Error(tz('Pair picture boundaries are not ready.', '拼接画面范围尚未准备完成。'));
      regions = snapshot.pairInfo.gates.map(({x,y,width,height}) => insetAutoRegion([[x,y],[x+width,y],[x+width,y+height],[x,y+height]]));
    }
    const before = toneStatistics(image,regions);
    let patch = autoToneProposal(before);
    if (!patch) {
      set({ autoAdjustMessage:tz('Not enough tonal variation to adjust safely.', '画面层次不足，已保留当前调整。') }); return;
    }
    let result = await measure({...baseline,...patch});
    if (!current()) return;
    if (addsClipping(before,toneStatistics(result,regions))) {
      patch = saferAutoTone(patch);
      result = await measure({...baseline,...patch});
      if (!current()) return;
      if (addsClipping(before,toneStatistics(result,regions))) {
        set({autoAdjustMessage:tz('Automatic adjustment would add clipping; current edits were kept.', '自动调整会增加高光或阴影截断，已保留当前调整。')}); return;
      }
    }
    if (!current()) return;
    lastUndoAt = -Infinity; // One deliberate action, never merged into a drag.
    const committed = patch;
    setAdjustments((a) => ({...a,enabled:true,...committed}));
    set({autoAdjustMessage:tz('Auto applied. Refine the sliders or undo with Ctrl+Z.', '已自动调整；可继续微调，或按 Ctrl+Z 撤销。')});
    platform().log('info',`auto_adjust: ${JSON.stringify({owner:'shayt0ny',version:1,samples:before.count,patch})}`);
  } catch (e) {
    if (current()) noteError(tz('Automatic adjustment','自动调整'),e);
  } finally {
    if (autoAdjustToken === token) set({autoAdjusting:false});
    resumePreviewsWhenIdle();
  }
}

/** Draft crop edits draw locally; committed geometry refreshes the GPU view. */
export function applyInstantComposition(kind:InstantKind,value:InstantPlacement,geometry:Geometry):boolean{
  const s=get(),placement=decodeInstantFraming({[kind]:value})[kind];
  if(!placement||instantKind(s.sidecar.params.filmStock)!==kind||!s.selection||!s.engineSession||s.pair||s.batchExporting||s.rawEditing||s.sidecar.noFilm||!s.hello?.view_options?.includes('instant_framing'))return false;
  const nextGeometry=decodeGeometry(geometry),geometryMoved=!jsonEqual(nextGeometry,s.sidecar.geometry);
  const adjustments={...s.sidecar.adjustments,instantFraming:{...s.sidecar.adjustments.instantFraming,[kind]:placement}};
  if(!geometryMoved&&jsonEqual(adjustments,s.sidecar.adjustments))return true;
  beginGesture();
  set({sidecar:{...s.sidecar,adjustments,geometry:nextGeometry},savedGeometry:{...s.savedGeometry,[s.selection]:nextGeometry}});
  if(geometryMoved){resolveCurrentFilmEdge();if(settingsStore.getState().recalculateEffectsAfterCrop)recomputeFilmFormat();}
  scheduleSave();if(hostViews())void requestPrint();return true;
}
export function setGeometry(fn: (g: Geometry) => Geometry, opts: { coalesce?: boolean } = {}) {
  const s = get();
  if (s.pair) return; // a pair's holes are placed independently
  let next = fn(s.sidecar.geometry);
  if (s.nativeSize && edgeEffective(s.sidecar.params.filmEdge, s.gate)) next = gateFramed(next, s.sidecar.params.filmEdge, s.nativeSize, (next.lockedRatio ?? 1) >= 1);
  if (jsonEqual(next, s.sidecar.geometry)) return;
  if (!opts.coalesce) pushUndo();
  set({ sidecar: { ...s.sidecar, geometry: next }, savedGeometry: s.selection ? { ...s.savedGeometry, [s.selection]: next } : s.savedGeometry });
  scheduleSave();
  resolveCurrentFilmEdge();
  if (settingsStore.getState().recalculateEffectsAfterCrop) recomputeFilmFormat();
  if (hostViews() && get().tool !== 'crop' && !get().batchExporting) void requestPrint();
}

/**
 * A decode edit (camera white balance): the host decodes the file again
 * (`redecode`, R2) and the frame re-renders with the same params. Camera/lens
 * work is debounced. Pointer gestures update only the recipe while held and
 * submit their final RAW snapshot once on release; Post-Dev stays live.
 */
export function setDecode(fn: (d: DecodeSettings) => DecodeSettings) {
  const s = get();
  if (s.batchExporting) return;
  if (s.pair) { void setPairDecode(fn); return; }
  const next = fn(s.sidecar.decode);
  if (jsonEqual(next, s.sidecar.decode)) {
    if (s.decodeError) scheduleRedecode();
    return;
  }
  pushUndo();
  set({ cameraExposureReference: EMPTY_CAMERA_REFERENCE, sidecar: { ...get().sidecar, decode: next, state: get().sidecar.state === 'processed' ? 'stale' : get().sidecar.state } });
  scheduleSave();
  const toneOnly = !jsonEqual(next.rawTone, s.sidecar.decode.rawTone)
    && jsonEqual({ ...next, rawTone: null }, { ...s.sidecar.decode, rawTone: null });
  const acceptedCapture = !sentDecode || JSON.stringify({ ...decodeWire(next, isRawFrame()), raw_tone: null })
    === JSON.stringify({ ...JSON.parse(sentDecode), raw_tone: null });
  scheduleRedecode(!!s.rawEditing && !!s.hello?.raw_tone_preview && toneOnly && acceptedCapture);
}

export function setRawDecoder(mode: 'auto' | 'libraw' | 'candidate') {
  const s = get();
  if (s.batchExporting) return;
  settingsStore.getState().set('rawDecoder', mode);
  if (s.selection && isRawFrame() && !s.pair) {
    setDecode((d) => ({ ...d, rawDecoder: mode }));
    if (!s.engineSession) void flushSave().then(() => select(s.selection!)).catch((e) => noteError(tz('RAW decoder', 'RAW 解码器'), e));
  } else if (s.pair) {
    updatePair((p) => {
      let pair = p;
      for (const side of PAIR_SIDES) if (p[side] && isRawPath(p[side]!.path)) {
        const hole = p[side]!;
        const decode = { ...hole.decode, rawDecoder: mode };
        pair = { ...pair, [side]: { ...hole, decode } };
        void savePairDecode(hole.path, decode).catch((e) => noteError(tz('RAW decoder', 'RAW 解码器'), e));
      }
      return pair;
    }, { defer: true });
  }
}

/** Whether this host can re-decode (it lists `redecode` in `hello.methods`). */
export function hostRedecodes(methods: readonly string[] | undefined): boolean {
  return !!methods?.includes('redecode');
}

let decodeTimer: ReturnType<typeof setTimeout> | null = null;
let decodeTimerInteractive = false;
type DecodeOwner={epoch:number;session:string|null;path:string|null};
let deferredDecode:DecodeOwner|null=null;
let decodeCanonicalWanted=false;
function decodeOwnerCurrent(owner:DecodeOwner){return owner.epoch===engineEpoch&&owner.session===get().engineSession&&owner.path===get().selection;}
function rawDecodeHeld(){return rawParameterInteractions>0||parameterInteractions>0&&!!deferredDecode&&decodeOwnerCurrent(deferredDecode);}
/** The wire decode the engine session was last decoded with. */
let sentDecode: string | null = null;
let decodeInFlight = false;
let temporaryDecodeSession: string | null = null;
let rawRefineTimer: ReturnType<typeof setTimeout> | null = null;
type DecodePreviewKind = 'print' | 'original';
let pendingDecodePreview: { session: string; path: string; key: string;
  ready: Partial<Record<DecodePreviewKind, { image: typeof frameImages.original; generation: number }>> } | null = null;
const REDECODE_DELAY_MS = 350;
const RAW_TONE_FEEDBACK_MS = 120;
const RAW_REFINE_DELAY_MS = 800;

function cancelRawRefinement() { if (rawRefineTimer) clearTimeout(rawRefineTimer); rawRefineTimer = null; }
function scheduleRawRefinement() {
  const s = get(), sid = s.engineSession, key = sentDecode;
  if (rawRefineTimer || !s.rawEditing || !sid || temporaryDecodeSession !== sid || decodeWorkPending()) return;
  rawRefineTimer = setTimeout(() => {
    rawRefineTimer = null;
    if (get().rawEditing && get().engineSession === sid && sentDecode === key && !decodeWorkPending()
      && temporaryDecodeSession === sid) void refreshOriginal({ canonical: true });
  }, RAW_REFINE_DELAY_MS);
}

function decodeWorkPending() { return !!decodeTimer || decodeInFlight || rawDecodeHeld() || !!deferredDecode&&decodeOwnerCurrent(deferredDecode); }
function decodeUsesOriginal(s: SessionState) {
  return s.rawEditing || s.showingOriginal || s.tool === 'crop' && geometryInNegative(s.sidecar.params, s.gate, s.sidecar.noFilm);
}
function decodePreviewCurrent() {
  const p = pendingDecodePreview, s = get();
  return !!p && !decodeWorkPending() && s.engineSession === p.session && s.selection === p.path
    && JSON.stringify(decodeWire(s.sidecar.decode, isRawFrame())) === p.key;
}
function noteDecodePreview(kind: DecodePreviewKind, image: typeof frameImages.original, generation: number) {
  if (decodePreviewCurrent()) pendingDecodePreview!.ready[kind] = { image, generation };
}
function failDecodePreview(kind: DecodePreviewKind, error: unknown): boolean {
  const s = get();
  const sourceOnly = decodeUsesOriginal(s);
  if (!decodePreviewCurrent() || (kind === 'original' ? !sourceOnly && !s.comparing : sourceOnly)) return false;
  pendingDecodePreview = null;
  delete pendingDisplayWrites.print; delete pendingDisplayWrites.original;
  set({ redecoding: false, decodeError: error instanceof Error ? error.message : String(error) });
  return true;
}

function scheduleRedecode(interactiveTone = false, canonical = false) {
  foregroundWork();
  cancelRawRefinement();
  // Discrete changes retain their debounce. A held RAW gesture owns only a
  // draft; neither a new decode nor canonical promotion may consume it.
  const keepTimer = decodeTimer && interactiveTone && decodeTimerInteractive;
  if (decodeTimer && !keepTimer) clearTimeout(decodeTimer);
  // Whatever full render was coming would show the old decode.
  if (fullTimer) clearTimeout(fullTimer);
  wantedGen++;
  cancelFullRefinement();
  originalGeneration++;
  originalCanonicalWanted = false;
  pendingDecodePreview = null;
  neutralPickGeneration++;
  if((parameterInteractions>0&&isRawFrame())||rawDecodeHeld()){
    deferredDecode={epoch:engineEpoch,session:get().engineSession,path:get().selection};
    if(decodeTimer)clearTimeout(decodeTimer);decodeTimer=null;
    set({rawDraftPending:true});
    return;
  }
  decodeCanonicalWanted ||= canonical;
  if (!keepTimer) {
    decodeTimerInteractive = interactiveTone;
    decodeTimer = setTimeout(() => void redecodeNow(), canonical ? 0 : interactiveTone ? RAW_TONE_FEEDBACK_MS : REDECODE_DELAY_MS);
  }
}

async function redecodeNow() {
  decodeTimer = null;
  if(rawDecodeHeld())return;
  if (decodeInFlight) return;
  const epoch = engineEpoch;
  decodeInFlight = true;
  let refresh = false, changedSession = false;
  try {
    for (;;) {
      const s = get(), sid = s.engineSession, path = s.selection;
      if (!sid || !path || s.batchExporting || decodeTimer || rawDecodeHeld()) break;
      const wire = decodeWire(s.sidecar.decode, isRawFrame()), key = JSON.stringify(wire);
      const canonical=decodeCanonicalWanted;
      if (!wire || key === sentDecode && !(canonical&&temporaryDecodeSession===sid) || !hostRedecodes(s.hello?.methods)) {
        decodeCanonicalWanted=false;
        pendingDecodePreview = { session: sid, path, key, ready: {} };
        set({ redecoding: true, rawDraftPending:false, decodeError: null, lastError: null, status: tz('Preparing decoded preview…', '正在准备解码预览…') }); refresh = true; break;
      }
      set({ redecoding: true, rawDraftPending:false, decodeError: null, lastError: null, status: tz('Applying decode settings…', '正在应用解码设置…') });
      clearLatitude();
      try {
        decodeCanonicalWanted=false;
        const options = s.hello?.raw_tone_preview ? { preview_long_edge: s.rawEditing&&!canonical
          ? Math.max(256, Math.min(viewLongEdge(s) || 2560, 2560)) : 0 } : undefined;
        const r = options ? await host().redecode(sid, wire, options) : await host().redecode(sid, wire);
        if (epoch !== engineEpoch) return;
        if (get().engineSession !== sid || get().selection !== path) { changedSession = true; break; }
        sentDecode = key;
        temporaryDecodeSession = r.temporary_preview ? sid : null;
        if(rawDecodeHeld()) {set({redecoding:false,status:''});break;}
        if(decodeCanonicalWanted)continue;
        // While the host was working, newer edits may have settled. Apply
        // those serially before presenting or caching any pixels/metadata.
        if (key !== JSON.stringify(decodeWire(get().sidecar.decode, isRawFrame()))) continue;
        pendingDecodePreview = { session: sid, path, key, ready: {} };
        if (get().rawEditing) frameImages.print = null;
        set({ nativeSize: { width: r.width, height: r.height }, metadata: r.metadata ?? get().metadata,
          status: tz('Preparing decoded preview…', '正在准备解码预览…') });
        lastOriginalKey = null;
        refresh = !decodeTimer;
        break;
      } catch (e) {
        if (epoch !== engineEpoch) return;
        if (get().engineSession !== sid || get().selection !== path) { changedSession = true; break; }
        if(rawDecodeHeld()){set({redecoding:false,status:''});break;}
        if(decodeCanonicalWanted)continue;
        if (key !== JSON.stringify(decodeWire(get().sidecar.decode, isRawFrame()))) continue;
        pendingDecodePreview = null;
        set({ redecoding: false, rawDraftPending:false, decodeError: e instanceof Error ? e.message : String(e) });
        noteError(tz('RAW decode', 'RAW 解码'), e);
        break;
      }
    }
  } finally {
    if (epoch === engineEpoch) {
      decodeInFlight = false;
      if (refresh) {
        if (!get().rawEditing) void refreshOriginal();
        void requestPrint();
      }
      if (changedSession && get().engineSession && !decodeTimer && !rawDecodeHeld()) {
        // This old job has no authority over the newly opened photograph.
        // Resume work it blocked, without replaying its decode or busy state.
        if (JSON.stringify(decodeWire(get().sidecar.decode, isRawFrame())) !== sentDecode) void redecodeNow();
        else { if (!get().rawEditing) void refreshOriginal(); void requestPrint(); }
      }
      resumePreviewsWhenIdle();
    }
  }
}

function isRawFrame(): boolean {
  const s = get();
  if (s.frameKind) return s.frameKind === 'raw';
  return !!s.selection && isRawPath(s.selection);
}

export function beginGesture() {
  // A new drag/key action is an undo boundary even when it follows a prior
  // gesture quickly; updates within this gesture still coalesce normally.
  lastUndoAt = -Infinity;
  pushUndo();
  lastUndoAt = performance.now();
  // A pointer gesture can outlast the ordinary 500 ms edit grouping window.
  // Its owner refreshes this boundary immediately before each actual update.
  return () => { lastUndoAt = performance.now(); };
}

function restore(e: UndoEntry) {
  const s = get();
  const decodeMoved = !jsonEqual(e.decode, s.sidecar.decode);
  const noFilm = e.noFilm ?? false;
  set({ pair: e.pair ?? null, historyLabel: e.label, autoAdjustMessage:'', autoCurveMessage:'', cameraExposureReference: EMPTY_CAMERA_REFERENCE, sceneAdaptation: { ...s.sceneAdaptation, message: '' }, sidecar: filmStageSidecar({ ...s.sidecar, noFilm, filmStrength: e.filmStrength ?? 1, params: e.params, adjustments: e.adjustments, geometry: e.geometry, heldCrop: e.heldCrop ?? null, decode: e.decode, cameraExposure: e.cameraExposure, placementNeedsFit: e.placementNeedsFit ?? false }) });
  if (noFilm !== s.sidecar.noFilm) discardModePreview();
  for (const side of PAIR_SIDES) {
    const hole = e.pair?.[side];
    if (hole && !jsonEqual(hole.decode, s.pair?.[side]?.decode))
      void savePairDecode(hole.path, hole.decode).catch((e) => noteError(tz('Pair white balance', '半格白平衡'), e));
  }
  scheduleSave();
  if (decodeMoved && !get().pair) scheduleRedecode();
  else void requestPrint();
}

export function undo() {
  const s = get();
  if (s.batchExporting || !s.selection) return;
  const prev = s.undo[s.undo.length - 1];
  if (!prev) return;
  const cur = historyEntry(s.sidecar, s.pair, s.historyLabel);
  set({ undo: s.undo.slice(0, -1), redo: [...s.redo, cur] });
  lastUndoAt = -Infinity;
  restore(prev);
  set({ status: tz(`Undo — ${get().undo.length} steps left.`, `撤销 — 还剩 ${get().undo.length} 步。`) });
}

export function redo() {
  const s = get();
  if (s.batchExporting || !s.selection) return;
  const next = s.redo[s.redo.length - 1];
  if (!next) return;
  const cur = historyEntry(s.sidecar, s.pair, s.historyLabel);
  set({ redo: s.redo.slice(0, -1), undo: [...s.undo, cur] });
  lastUndoAt = -Infinity;
  restore(next);
}

/** Index into past + current + future, in chronological order. Moving through
 * the list retains the same redo branch as repeated Undo/Redo. */
export function jumpHistory(index: number): boolean {
  const s = get();
  if (!s.selection || s.batchExporting || s.developing || s.redecoding) return false;
  const moved = moveHistory(historyEntry(s.sidecar, s.pair, s.historyLabel), s.undo, s.redo, index);
  if (!moved) return false;
  set({ undo: moved.undo, redo: moved.redo }); lastUndoAt = -Infinity;
  restore(structuredClone(moved.head));
  return true;
}

/** A single explicit application used by saved snapshots and the style library.
 * Callers that await I/O must first check their own captured photo/edit stamp. */
export function applyEditSnapshot(entry: UndoEntry, label?: string): boolean {
  const s = get();
  if (!s.selection || s.batchExporting || s.developing || s.redecoding) return false;
  const target = structuredClone(entry);
  delete target.label;
  if (jsonEqual(historyEntry(s.sidecar, s.pair), target)) return false;
  beginGesture();
  restore({ ...target, ...(snapshotName(label) ? { label: snapshotName(label)! } : {}) });
  lastUndoAt = -Infinity;
  return true;
}

export function saveEditSnapshot(name: string): boolean {
  const s = get(), clean = snapshotName(name);
  if (!clean || !s.selection || s.batchExporting || s.editSnapshots.length >= MAX_EDIT_SNAPSHOTS) return false;
  const snapshot = { id: `snapshot:${crypto.randomUUID()}`, name: clean, entry: structuredClone(historyEntry(s.sidecar, s.pair, s.historyLabel)) };
  const snapshots = [...s.editSnapshots, snapshot];
  const packed = encodeEditHistory(historyEntry(s.sidecar, s.pair), [], [], { snapshots });
  if (packed.snapshots.length !== snapshots.length) return false;
  set({ editSnapshots: snapshots }); scheduleSave();
  return true;
}

export function renameEditSnapshot(id: string, name: string): boolean {
  const s = get(), clean = snapshotName(name);
  if (!clean || !s.selection || s.batchExporting || !s.editSnapshots.some(snapshot => snapshot.id === id)) return false;
  set({ editSnapshots: s.editSnapshots.map(snapshot => snapshot.id === id ? { ...snapshot, name: clean } : snapshot) }); scheduleSave();
  return true;
}

export function deleteEditSnapshot(id: string): void {
  const s = get();
  if (!s.selection || s.batchExporting || !s.editSnapshots.some(snapshot => snapshot.id === id)) return;
  set({ editSnapshots: s.editSnapshots.filter(snapshot => snapshot.id !== id) }); scheduleSave();
}

export function restoreEditSnapshot(id: string): boolean {
  const snapshot = get().editSnapshots.find(item => item.id === id);
  return !!snapshot && applyEditSnapshot(snapshot.entry, snapshot.name);
}

export function setFilmStrength(value: number) {
  const s = get();
  if (!Number.isFinite(value) || !s.selection || s.batchExporting || s.sidecar.noFilm || s.sidecar.params.digitalIntermediate || !s.hello?.view_options?.includes('film_strength')) return;
  const filmStrength = Math.max(0, Math.min(1, value));
  if (filmStrength === s.sidecar.filmStrength) return;
  pushUndo(); set({ sidecar: { ...s.sidecar, filmStrength, state: s.sidecar.state === 'processed' ? 'stale' : s.sidecar.state } });
  scheduleSave(); void requestPrint();
}

/** Portable recipes carry edits, never overwrite the photograph. Import is a
 * single undoable change; late file I/O cannot replace a newer selection/edit. */
export async function importRecipe() {
  const s = get(); if (!s.selection || s.batchExporting || s.pair) return;
  try {
    const files = await platform().pickFiles(tz('Choose a Spektra recipe JSON (All files)', '选择 Spektra 配方 JSON（所有文件）'));
    if (!files[0]) return;
    const response = await host().transport.request('read_recipe', { path: files[0] });
    const raw = response.result.sidecar;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid Spektra recipe');
    if (get().selection !== s.selection || get().sidecar !== s.sidecar || get().batchExporting) return;
    const imported = decodeSidecar(raw);
    beginGesture();
    restore({ noFilm: imported.noFilm, filmStrength: imported.filmStrength, params: normalizeStockPair(imported.params, s.catalog), adjustments: imported.adjustments,
      geometry: imported.geometry, heldCrop: imported.heldCrop, pair: null,
      decode: isRawFrame() ? imported.decode : s.sidecar.decode, placementNeedsFit: imported.placementNeedsFit });
    set({ status: tz('Recipe imported. Ctrl+Z restores the previous edits.', '配方已导入，Ctrl+Z 可恢复原编辑。') });
  } catch (e) { noteError(tz('Importing recipe', '导入配方'), e); }
}
export async function exportRecipe() {
  const s = get(); if (!s.selection || s.batchExporting || s.pair) return;
  const recipe = portableRecipe(s.sidecar);
  try {
    const path = await platform().pickSave(tz('Export a new Spektra recipe file', '导出新的 Spektra 配方文件'), `${baseName(s.selection)}.spektra-recipe.json`, 'json');
    if (!path) return;
    await host().transport.request('write_recipe', { path, recipe });
    set({ status: tz('Portable recipe exported; original unchanged.', '便携配方已导出，原片未修改。') });
  } catch (e) { noteError(tz('Exporting recipe', '导出配方'), e); }
}

// -------------------------------------------------------- scene placement

export function canAdaptScene(): boolean {
  const s = get();
  return !!s.selection && !!s.engineSession && !!s.badge && !s.sidecar.noFilm && !s.pair && !!s.gate.sceneLatitude
    && !(s.gate.divere5219 && divereActive(s.sidecar.params))
    && !(s.sidecar.params.digitalIntermediate && !s.sidecar.params.scanFilm)
    && !s.batchExporting && !s.developing && !s.redecoding && !decodeTimer && !s.decodeError && !inFlight
    && !s.autoAdjusting && !s.rawAuto.busy && !s.sceneAdaptation.busy && (s.tool === 'select' || s.tool === 'hand')
    && !!s.hello?.methods?.includes('scene_latitude') && (!s.sidecar.params.autoExposure || !!s.hello.methods.includes('solve'));
}

/** An explicit, reusable measured policy, not a fixed recipe for one photo.
 * All probes use current parameters. The candidate is fitted locally, so a
 * refusal, source switch or intervening edit cannot alter native render state.
 */
export async function adaptScene(mode: SceneAdaptationMode = 'fit'): Promise<boolean> {
  if (!canAdaptScene()) return false;
  const snapshot = get(), sid = snapshot.engineSession!, generation = openGen, stamp = autoAdjustmentStamp(snapshot);
  const current = () => generation === openGen && get().selection === snapshot.selection && get().engineSession === sid
    && autoAdjustmentStamp(get()) === stamp && !get().batchExporting && !get().redecoding && !decodeTimer;
  let committed = false;
  set({ sceneAdaptation: { busy: true, message: tz('Measuring this scene and material pair…', '正在测量当前场景与材料组合…') } });
  foregroundWork(); if (fullTimer) clearTimeout(fullTimer);
  try {
    const p = snapshot.sidecar.params;
    let exposureBaseline = p.exposureBaselineEV;
    if (p.autoExposure) {
      const solved = await host().solve(sid, 'exposure');
      if (!current()) return false;
      const ev = (solved.solved_params as Record<string, unknown> | undefined)?.exposure_compensation_ev;
      if (typeof ev !== 'number' || !Number.isFinite(ev)) throw new Error(tz('The exposure measurement was incomplete.', '曝光测量不完整。'));
      exposureBaseline = ev;
    }
    const sl = p.sceneLatitude;
    const reply = await host().sceneLatitude(sid, { norm: sl.norm, rolloff: sl.rolloff, max_lift: sl.maxLift,
      shadow_percentile: sl.shadowPercentile, highlight_percentile: sl.highlightPercentile },
    { params: wireParams(p), source_geometry: sourceGeometryFor(p, snapshot.sidecar.geometry, snapshot.gate) ?? GEOMETRY_DEFAULT }) as unknown as LatitudeReply;
    if (!current()) return false;
    const result = adaptMeasuredScene(reply, mode, sl);
    if (!result.ok) {
      const message = result.reason === 'flat' ? tz('Too little tonal variation to adapt reliably; edits retained.', '明暗变化太少，无法可靠适配；已保留原编辑。')
        : result.reason === 'exposure' ? tz('The measured fit needs more than 2 EV of exposure movement. Choose Keep exposure or adjust the input first; edits retained.', '测量结果需要移动超过 2 档曝光。可选择「保持曝光」或先调整输入；已保留原编辑。')
        : result.reason === 'latitude' ? tz('This range exceeds the available placement limits. No curve was forced; edits retained.', '当前跨度超出可用置位范围，未强行压缩；已保留原编辑。')
        : tz('The material/scene measurement is incomplete; edits retained.', '材料／场景测量不完整；已保留原编辑。');
      set({ sceneAdaptation: { busy: true, message } });
      return false;
    }
    const next = { ...p, autoExposure: false, exposureBaselineEV: exposureBaseline + result.exposureShift, sceneLatitude: result.placement };
    if (jsonEqual(next, p) && !snapshot.sidecar.placementNeedsFit) {
      set({ sceneAdaptation: { busy: true, message: tz('The scene already fits this policy; no changes needed.', '当前场景已符合此适配策略，无需修改。') } });
      return true;
    }
    beginGesture();
    set({ sidecar: { ...get().sidecar, placementNeedsFit: false } });
    setParams(() => next);
    committed = true;
    const signed = `${result.exposureShift >= 0 ? '+' : ''}${result.exposureShift.toFixed(2)}`;
    set({ sceneAdaptation: { busy: true, message: tz(
      `Adapted: exposure ${signed} EV · highlight pull-back ${result.placement.highlightPullBack.toFixed(2)} · shadow pull-back ${result.placement.shadowPullBack.toFixed(2)}. RAW, materials and effects retained. Ctrl+Z to undo.`,
      `已适配：曝光移动 ${signed} 档 · 高光回拉 ${result.placement.highlightPullBack.toFixed(2)} · 暗部回拉 ${result.placement.shadowPullBack.toFixed(2)}。保留 RAW、材料与效果设置，Ctrl+Z 可撤销。`) } });
    return true;
  } catch (error) {
    if (current()) set({ sceneAdaptation: { busy: true, message: `${tz('Could not adapt; edits retained.', '未能适配，原编辑已保留。')} ${error instanceof Error ? error.message : String(error)}` } });
    return false;
  } finally {
    set({ sceneAdaptation: { busy: false, message: current() || committed && get().selection === snapshot.selection && get().engineSession === sid ? get().sceneAdaptation.message : '' } });
    resumePreviewsWhenIdle();
  }
}

/** The measured scene is independent of its applied placement. Keep it while
 * a knob moves, but never fit a new stock/exposure/decode against old data. */
function latitudeStamp(p: FilmParams): string {
  const { sceneLatitude, ...rest } = p;
  return JSON.stringify({ ...rest, norm: sceneLatitude.norm, shadowPercentile: sceneLatitude.shadowPercentile,
    highlightPercentile: sceneLatitude.highlightPercentile, decode: get().sidecar.decode,
    sourceGeometry: sourceGeometryFor(p, get().sidecar.geometry, get().gate), pair: get().pair });
}

function clearLatitude() {
  if (latitudeTimer) clearTimeout(latitudeTimer);
  latitudeTimer = null;
  latitudeGeneration++;
  placementTaskGeneration++;
  placementTask = null;
  set({ latitude: EMPTY_LATITUDE });
}

function canMeasureLatitude(): boolean {
  const s = get();
  return !s.sidecar.noFilm && !!s.engineSession && !!s.selection && !s.batchExporting && !s.redecoding && !decodeWorkPending() && !pairTimer && !inFlight
    && !(s.tool === 'crop' && geometryInNegative(s.sidecar.params, s.gate))
    && !!s.hello?.methods?.includes('scene_latitude');
}

/** Exposed for diagnostics/tests too; refuses to let a stale RPC replace a
 * newer frame, decode or edit. A probe never commits a parameter. */
export async function refreshLatitude(): Promise<LatitudeReply | null> {
  if (get().gate.divere5219 && divereActive(get().sidecar.params)) return null;
  if (!canMeasureLatitude()) return null;
  const s = get(), sid = s.engineSession!, frame = s.selection!;
  const params = JSON.stringify(s.sidecar.params), stamp = latitudeStamp(s.sidecar.params);
  const gen = ++latitudeGeneration;
  const current = () => gen === latitudeGeneration && get().engineSession === sid && get().selection === frame
    && JSON.stringify(get().sidecar.params) === params && latitudeStamp(get().sidecar.params) === stamp;
  try {
    const reply = await host().sceneLatitude(sid, { ...latitudeRequest(s.sidecar.params.sceneLatitude),
      ...(s.pair ? { region: pairFitRegion(s.pair, s.sidecar.params.placementIsRight) } : {}),
    }, {
      params: wireParams(s.sidecar.params),
      source_geometry: sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate) ?? GEOMETRY_DEFAULT,
    }) as unknown as LatitudeReply;
    if (!current()) return null;
    if (!measuredFromReply(reply) || !reply.medium || !Array.isArray(reply.scene?.histogram?.fractions))
      throw new Error(tz('The engine returned an incomplete latitude measurement.', '引擎返回的宽容度测量不完整。'));
    set({ latitude: { ...get().latitude, reply, session: sid, frame, stamp, failure: null } });
    return reply;
  } catch (e) {
    if (!current()) return null;
    const text = e instanceof Error ? e.message : String(e);
    const failure = text.includes('boundaries do not lie inside')
      ? tz('This film/paper pair has no measurable latitude inside the probe range.', '此胶片与相纸组合的宽容度超出测量范围。')
      : text.includes('no positive pixels') ? tz('This frame contains no positive light to measure.', '此照片没有可测量的正光照像素。') : text;
    set({ latitude: { ...get().latitude, reply: null, session: sid, frame, stamp, failure } });
    return null;
  }
}

function scheduleLatitudeRefresh() {
  if (latitudeTimer) clearTimeout(latitudeTimer);
  latitudeTimer = setTimeout(() => {
    latitudeTimer = null;
    void (async () => { if (!await resolvePendingPlacement()) await refreshLatitude(); })();
  }, 250);
}

export function placementReady(): boolean {
  const s = get(), l = s.latitude;
  return !s.sidecar.noFilm && !!s.gate.sceneLatitude && !s.batchExporting && !s.redecoding && !decodeWorkPending()
    && !(s.gate.divere5219 && divereActive(s.sidecar.params))
    && !(s.sidecar.params.digitalIntermediate && !s.sidecar.params.scanFilm)
    && l.session === s.engineSession && l.frame === s.selection && l.stamp === latitudeStamp(s.sidecar.params)
    && measuredFromReply(l.reply) !== null;
}

export function currentPlacementWindow(side: PlacementSide): PlacementWindow | null {
  if (!placementReady()) return null;
  const s = get(), base = s.sidecar.params.sceneLatitude;
  return placementWindow(measuredFromReply(s.latitude.reply)!, side,
    side === 'highlight' ? base.shadowPullBack : base.highlightPullBack, base);
}

export function resetScenePlacement() {
  const s = get();
  if (s.batchExporting || !s.gate.sceneLatitude) return;
  if (s.sidecar.placementNeedsFit) pushUndo();
  set({ sidecar: { ...s.sidecar, placementNeedsFit: false }, latitude: { ...s.latitude, refusal: null } });
  setParams((p) => ({ ...p, sceneLatitude: { ...SCENE_LATITUDE_DEFAULT } }));
  scheduleSave();
}

export function placeScene(side: PlacementSide, value: number) {
  if (!Number.isFinite(value) || !placementReady()) return;
  const s = get(), base = s.sidecar.params.sceneLatitude;
  const landed = placementLanding(currentPlacementWindow(side)!, Math.max(0, value));
  const h = side === 'highlight' ? landed.value : base.highlightPullBack;
  const sh = side === 'shadow' ? landed.value : base.shadowPullBack;
  if (h === 0 && sh === 0) {
    resetScenePlacement();
    set({ latitude: { ...get().latitude, refusal: landed.issue } });
    return;
  }
  const result = fitPlacement(measuredFromReply(s.latitude.reply)!, h, sh, base);
  if (result.issue) { set({ latitude: { ...s.latitude, refusal: result.issue } }); return; }
  if (s.sidecar.placementNeedsFit) pushUndo();
  set({ sidecar: { ...s.sidecar, placementNeedsFit: false }, latitude: { ...s.latitude, refusal: landed.issue } });
  setParams((p) => ({ ...p, sceneLatitude: result.placed }));
}

/** Use the engine's measured suggestion; never guess or alter a film profile. */
export function autoPlaceScene(): string {
  if (!placementReady()) return tz('Wait for the current scene measurement.', '请等待当前照片的宽容度测量。');
  const s = get(), suggestion = s.latitude.reply?.suggested, measured = measuredFromReply(s.latitude.reply);
  if (!measured || !suggestion?.valid || !Number.isFinite(suggestion.highlight_pull_back) || !Number.isFinite(suggestion.shadow_pull_back))
    return tz('No safe automatic placement is available. Try manual controls.', '当前没有可靠的自动置位结果，可尝试手动调整。');
  const result = fitPlacement(measured, suggestion.highlight_pull_back, suggestion.shadow_pull_back, s.sidecar.params.sceneLatitude);
  if (result.issue) return tz('The suggested placement is outside the usable range; edits retained.', '建议置位超出可用范围，已保留原有设置。');
  if (jsonEqual(result.placed, s.sidecar.params.sceneLatitude)) return tz('This scene already uses the suggested placement.', '当前已采用建议的场景置位。');
  beginGesture();
  set({ sidecar: { ...get().sidecar, placementNeedsFit: false }, latitude: { ...get().latitude, refusal: null } });
  setParams((p) => ({ ...p, sceneLatitude: result.placed }));
  return result.placed.active ? tz('Automatic placement applied. Refine either slider or undo with Ctrl+Z.', '已自动置位，可继续微调高光／阴影，或 Ctrl+Z 撤销。') : tz('The scene fits the measured latitude; no compression is needed.', '场景已在测得的宽容度内，无需压缩。');
}

async function resolvePendingPlacement(): Promise<boolean> {
  const s = get();
  if (!s.sidecar.placementNeedsFit || !s.gate.sceneLatitude || placementTask !== null || !canMeasureLatitude()
    || (s.gate.divere5219 && divereActive(s.sidecar.params)) || (s.sidecar.params.digitalIntermediate && !s.sidecar.params.scanFilm)) return false;
  const token = ++placementTaskGeneration;
  placementTask = token;
  const sid = s.engineSession, frame = s.selection, want = s.sidecar.params.sceneLatitude;
  const params = JSON.stringify(s.sidecar.params), stamp = latitudeStamp(s.sidecar.params);
  try {
    const reply = await refreshLatitude();
    const now = get();
    if (token !== placementTaskGeneration || now.engineSession !== sid || now.selection !== frame
      || !now.sidecar.placementNeedsFit || JSON.stringify(now.sidecar.params) !== params
      || latitudeStamp(now.sidecar.params) !== stamp) return false;
    // An obsolete probe is neither a refusal nor permission to discard intent.
    if (!reply && !now.latitude.failure) return false;
    const placed = reply ? applyLatitudeFit(want, reply.fit) : null;
    const resolved = placed ?? { ...placementIntent(want), highlightPullBack: 0, shadowPullBack: 0 };
    const refusal = placed ? null : reply?.fit.issues[0] ?? { code: 'measurement_failed', side: 'both',
      message: now.latitude.failure ?? tz('The placement could not be fitted.', '场景置位无法拟合。') };
    // This is the second half of Paste, not a new undo step. The existing undo
    // snapshot and the target's sidecar stay authoritative throughout the RPC.
    set({ sidecar: { ...now.sidecar, params: { ...now.sidecar.params, sceneLatitude: resolved }, placementNeedsFit: false },
      latitude: { ...now.latitude, refusal } });
    scheduleSave();
    void requestPrint();
    return true;
  } finally {
    if (placementTask === token) placementTask = null;
  }
}

// ------------------------------------------------------------ film format

function aspectOf(): number {
  const n = get().nativeSize;
  if (!n) return 1.5;
  const g = get().sidecar.geometry;
  if (settingsStore.getState().recalculateEffectsAfterCrop) {
    const o = outputSize(g, n);
    return Math.max(o.width, o.height) / Math.min(o.width, o.height);
  }
  return Math.max(n.width, n.height) / Math.max(1, Math.min(n.width, n.height));
}

function cropScale(): number {
  if (!settingsStore.getState().recalculateEffectsAfterCrop) return 1;
  const c = get().sidecar.geometry.crop;
  return 1 / Math.max(Math.max(c.width, c.height), 1e-3);
}

function derived(side: FilmSide, mm: number) {
  if (get().pair) return pairFilmFormat({ ...get().sidecar.params, filmSide: side, sideLengthMM: mm }, get().pair!);
  return filmFormatMM(side, mm, aspectOf(), cropScale());
}

// -------------------------------------------------------------- half frames

export function canMakePair(): boolean {
  const s = get();
  return !s.batchExporting && !!s.hello?.methods?.includes('open_pair') && !!s.hello?.methods?.includes('update_pair')
    && s.frames.some((f) => !isPairPath(f.path));
}
export async function makePair(enter = false) {
  if (!canMakePair()) return;
  await flushSave();
  if (get().externalEditConflict) return;
  const s = get(), picked = enter && s.selection ? [s.selection] : s.frames.filter((f) => s.picked.includes(f.path) && !isPairPath(f.path)).slice(0, 2).map((f) => f.path);
  const anchor = picked[0] ?? s.frames.find((f) => !isPairPath(f.path))?.path;
  if (!anchor) return;
  try {
    const hole = async (path: string) => {
      const raw = path === s.selection ? encodeSidecar(s.sidecar) : await photoEdits.load(path);
      const own = raw ? decodeSidecar(raw) : newSidecar();
      return { ...newHole(path), decode: own.decode, geometry: own.geometry };
    };
    const ownRaw = anchor === s.selection ? encodeSidecar(s.sidecar) : await photoEdits.load(anchor);
    const own = ownRaw ? decodeSidecar(ownRaw) : newSidecar();
    const size = anchor === s.selection ? s.nativeSize : await host().probe(anchor).then((r) => ({ width: r.width, height: r.height })).catch(() => null);
    const pair = { ...newPair(dirName(anchor)), left: picked[0] ? await hole(picked[0]) : null, right: picked[1] ? await hole(picked[1]) : null,
      turned: size ? outputSize(own.geometry, size).width > outputSize(own.geometry, size).height : false,
      onStrip: enter && edgeEffective(own.params.filmEdge, s.gate) };
    const sidecar: Sidecar = { ...newSidecar(), state: 'stale', params: { ...own.params, autoExposure: false, exposureCompensationEV: 0,
      filmFrame: FILM_FRAME_CUSTOM.id, filmSide: 'long', sideLengthMM: 24,
      filmEdge: { ...(enter ? own.params.filmEdge : newSidecar().params.filmEdge), pair: true, format: '135_half', seeded: false },
      dateBack: { ...own.params.dateBack, textB: '' }, sceneLatitude: { ...SCENE_LATITUDE_DEFAULT }, sceneLatitudeOther: { ...SCENE_LATITUDE_DEFAULT }, placementIsRight: false,
    } };
    sidecar.params = resolvePairParams(sidecar.params, pair, null, null, s.catalog);
    const entry = await platform().pairCreate(pair.folder, encodePair(pair));
    await photoEdits.save(entry.path, encodeSidecar(sidecar));
    if (get().selection !== s.selection || get().folder !== s.folder) return;
    const frames = [...get().frames], at = frames.findIndex((f) => f.path === anchor);
    frames.splice(at < 0 ? frames.length : at + 1, 0, entry);
    set({ frames, picked: [entry.path] }); saveFrameOrder();
    await select(entry.path);
    if (get().selection === entry.path && pair.left && !pair.right) setPairLayer('right');
  } catch (e) { noteError(tz('Creating half-frame pair', '创建半格拼接'), e); }
}

function adoptPairMeterReadings(requested: HalfFramePair, info: PairInfo | undefined, requestedMethod: FilmParams['autoExposureMethod']) {
  const s = get(); if (!s.pair) return;
  const pair = pairWithMeterReadings(s.pair, requested, info, s.sidecar.params.autoExposureMethod, requestedMethod);
  if (pair !== s.pair) { set({ pair }); scheduleSave(); }
}

export function updatePair(fn: (pair: HalfFramePair) => HalfFramePair, opts: { step?: boolean; defer?: boolean; params?: FilmParams; coalesce?: boolean } = {}) {
  const s = get(); if (!s.pair || s.batchExporting) return;
  const next = decodePair(encodePair(fn(s.pair)));
  if (!next || (jsonEqual(next, s.pair) && (!opts.params || jsonEqual(opts.params, s.sidecar.params)))) return;
  if (opts.step) lastUndoAt = 0;
  // Canvas pointer-down owns the undo boundary for the whole gesture, even
  // when its moves span more than the ordinary 500 ms edit debounce.
  if (!opts.coalesce) pushUndo();
  set({ pair: next, sidecar: { ...s.sidecar, params: opts.params ?? s.sidecar.params, state: 'stale' } });
  resolveCurrentFilmEdge(); scheduleSave();
  wantedGen++; // any older render is obsolete, including during the debounce
  if (fullTimer) clearTimeout(fullTimer);
  if (pairTimer) clearTimeout(pairTimer);
  if (opts.defer) pairTimer = setTimeout(() => { pairTimer = null; void requestPrint(); }, 280);
  else void requestPrint();
}
export function setPairLayer(pairLayer: PairLayer) {
  const s = get(); if (!s.pair || s.pairLayer === pairLayer) return;
  if (s.tool === 'neutral') setTool('select');
  set({ pairLayer, pairPlacing: false });
  if (pairLayer !== 'film' && s.sidecar.params.placementIsRight !== (pairLayer === 'right')) {
    const p = s.sidecar.params;
    set({ sidecar: { ...s.sidecar, params: { ...p, sceneLatitude: p.sceneLatitudeOther, sceneLatitudeOther: p.sceneLatitude, placementIsRight: pairLayer === 'right' } } });
    scheduleSave(); scheduleLatitudeRefresh(); // only the selected UI curve changes; the wire stays identical
  }
}
export function pairFocus(s = get()): PairSide | null {
  if (!s.pair) return null;
  const preferred = s.pairLayer === 'film' ? s.sidecar.params.placementIsRight ? 'right' : 'left' : s.pairLayer;
  return s.pair[preferred] ? preferred : PAIR_SIDES.find((side) => s.pair![side]) ?? null;
}
export function shownAdjustments(s: SessionState): Adjustments {
  return s.pair && s.pairLayer !== 'film' ? s.pair[s.pairLayer]?.adjustments ?? s.sidecar.adjustments : s.sidecar.adjustments;
}
export function shownDecode(s: SessionState): DecodeSettings {
  const side = pairFocus(s); return side ? s.pair![side]!.decode : s.sidecar.decode;
}
export function cameraParams(s: SessionState): FilmParams {
  const side = pairFocus(s), hole = side ? s.pair![side] : null;
  return hole ? { ...s.sidecar.params, exposureCompensationEV: hole.exposureEV, exposureBaselineEV: hole.exposureBaselineEV ?? 0, autoExposure: hole.autoExposure,
    autoExposureMethod: hole.meterMethod ?? s.sidecar.params.autoExposureMethod } : s.sidecar.params;
}
export function setCamera(fn: (p: FilmParams) => FilmParams, exposureOnly = false) {
  const s = get(), side = pairFocus(s);
  if (!s.pair || !side) { setParams(fn); return; }
  const before = cameraParams(s), next = fn(before), hole = s.pair[side]!;
  let params = s.sidecar.params; let pair = s.pair;
  if (!exposureOnly && next.exposureCompensationEV !== hole.exposureEV && hole.exposureScope === 'film') {
    const print = printTrim(params);
    for (const other of PAIR_SIDES) if (pair[other] && !pair[other]!.print) pair = { ...pair, [other]: { ...pair[other]!, print } };
    params = { ...params, printBrightnessStops: clamp(params.printBrightnessStops + next.exposureCompensationEV - hole.exposureEV, -3, 3) };
  }
  pair = { ...pair, [side]: { ...pair[side]!, exposureEV: clamp(next.exposureCompensationEV, -5, 5), exposureBaselineEV: next.exposureBaselineEV, autoExposure: next.autoExposure, meterMethod: next.autoExposureMethod } };
  updatePair(() => pair, { params, defer: true });
}
function exposureKey(s: SessionState, side: PairSide | null = pairFocus(s)): string {
  const h = side ? s.pair?.[side] : null;
  return JSON.stringify([s.engineSession, s.selection, side, h?.path, h?.decode ?? s.sidecar.decode,
    h?.geometry ?? sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm),
    h?.meterMethod ?? s.sidecar.params.autoExposureMethod]);
}
function rememberExposure(key: string, ev: unknown) {
  if (typeof ev !== 'number' || !Number.isFinite(ev) || Math.abs(ev) > 64) return;
  set({ exposureReadings: [...get().exposureReadings.filter((r) => r.key !== key).slice(-7), { key, ev }] });
}
function notePairExposure(s: SessionState) {
  for (const side of PAIR_SIDES) {
    if (s.pair?.[side]?.autoExposure && s.pairInfo?.[side]?.available)
      rememberExposure(exposureKey(s, side), s.pairInfo[side]!.metered_ev);
  }
}
async function refreshExposureReading(gen: number) {
  const s = get(), key = exposureKey(s);
  if (!s.engineSession || !s.sidecar.params.autoExposure || s.sidecar.noFilm || s.pair
    || !s.hello?.methods?.includes('solve') || s.exposureReadings.some((r) => r.key === key)) return;
  try {
    const result = await host().solve(s.engineSession, 'exposure');
    if (gen !== wantedGen || exposureKey(get()) !== key || get().redecoding) return;
    const solved = result.solved_params as Record<string, unknown> | undefined;
    rememberExposure(key, solved?.exposure_compensation_ev);
  } catch (e) {
    if (gen === wantedGen && exposureKey(get()) === key) noteError(tz('Exposure meter', '曝光测光'), e);
  }
}
export function cameraExposureBaseline(s = get()): number | null {
  const p = cameraParams(s);
  if (!p.autoExposure) return p.exposureBaselineEV;
  if (!s.engineSession || s.redecoding || decodeTimer) return null;
  return s.exposureReadings.find((r) => r.key === exposureKey(s))?.ev ?? null;
}
export function cameraExposureTotal(s = get()): number | null {
  const baseline = cameraExposureBaseline(s);
  return baseline === null ? null : baseline + cameraParams(s).exposureCompensationEV;
}
export function setCameraMetering(method: AEMethod) {
  const before = get().sidecar;
  const p = cameraParams(get());
  if (method === 'custom') {
    const baseline = cameraExposureBaseline();
    if (baseline === null) return;
    setCamera((q) => ({ ...q, autoExposure: false, exposureBaselineEV: baseline }), true);
  } else {
    if (p.autoExposure && (p.autoExposureMethod ?? 'legacy') === method) return;
    setCamera((q) => ({ ...applyAEMethod(q, method), exposureBaselineEV: 0, exposureCompensationEV: 0 }), true);
  }
  markCameraReferenceMode(method === 'custom' ? 'custom' : 'meter', before);
}
export function setCameraExposureTotal(total: number) {
  const before = get().sidecar;
  const baseline = cameraExposureBaseline();
  if (baseline === null || !Number.isFinite(total)) return;
  setCamera((q) => ({ ...q, autoExposure: false,
    exposureBaselineEV: clamp(total - q.exposureCompensationEV, -64, 64) }), true);
  markCameraReferenceMode('custom', before);
}
function markCameraReferenceMode(mode: CameraExposureSettings['mode'], before: Sidecar) {
  const s = get(), saved = s.sidecar.cameraExposure;
  if (!saved || saved.mode === mode || s.pair || s.batchExporting) return;
  // A zero-EV camera result can have exactly the same numeric parameters as
  // Linear. Selecting a different reference is still one reversible edit.
  if (s.sidecar === before) beginGesture();
  set({ sidecar: { ...s.sidecar, cameraExposure: { ...saved, mode } } }); scheduleSave();
}
/** Film placement owns the compensated print path (AGENTS trap 30). Keep the
 * meter/frozen pre-scene gain independent; moving that gain changes brightness. */
export function setCameraExposureCompensation(ev: number) {
  if (!Number.isFinite(ev)) return;
  const limit = pairFocus() ? 5 : 8;
  setCamera((q) => ({ ...q, exposureCompensationEV: clamp(ev, -limit, limit) }));
}
function cameraReferenceFileKey(s: SessionState): string {
  const file = s.frames.find(f => f.path === s.selection);
  return file ? JSON.stringify([file.size, file.mtime_ms]) : '';
}
function cameraReferenceKey(s: SessionState): string {
  return JSON.stringify([engineEpoch, s.engineSession, s.selection, cameraDecodeKey(s.sidecar.decode), cameraReferenceFileKey(s)]);
}
function cameraReferenceRefusal(s: SessionState, ownRequest = false): string | null {
  if (!s.selection || !s.engineSession) return tz('Open a RAW photograph first.', '请先打开一张 RAW 照片。');
  if (s.pair) return tz('Camera brightness reference is available for single photographs.', '相机亮度参考仅用于单张照片。');
  if ((s.frameKind ?? (isRawPath(s.selection) ? 'raw' : '')) !== 'raw') return tz('This reference requires a RAW file with an embedded camera JPEG.', '此参考需要带相机内嵌 JPEG 的 RAW 文件。');
  if (s.sidecar.noFilm) return tz('Enable film simulation to use its input brightness reference.', '请先启用胶片模拟，再选择输入亮度参考。');
  if (!s.hello?.methods?.includes('camera_exposure_reference')) return tz('This host does not support camera brightness reference.', '当前引擎不支持相机亮度参考。');
  if (!ownRequest && s.cameraExposureReference?.busy && s.cameraExposureReference.key === cameraReferenceKey(s))
    return tz('Measuring the embedded camera preview…', '正在测量内嵌相机预览…');
  if (s.batchExporting || s.exportOpen) return tz('Finish the export task before changing the reference.', '请先完成导出任务，再更改亮度参考。');
  if (s.redecoding || s.developing || decodeWorkPending() || s.rawDraftPending || s.decodeError || inFlight || originalInFlight
    || parameterInteractions > 0 || s.rawAuto.busy || s.autoAdjusting || s.sceneAdaptation.busy)
    return tz('Wait for the current decode or adjustment to finish.', '请等待当前解码或调整完成。');
  return null;
}
export function cameraExposureReferenceReason(s = get()): string | null { return cameraReferenceRefusal(s); }
function cameraReferenceFailure(reason: string): string {
  const chinese: Record<string, string> = {
    'Camera brightness reference requires a single RAW photograph.': '相机亮度参考需要单张 RAW 照片。',
    'The RAW file changed or is unavailable; reopen it before using its camera brightness reference.': 'RAW 文件已改变或不可用，请重新打开后再使用相机亮度参考。',
    'No cached RAW samples are available; reopen the photograph.': '当前没有可用的 RAW 测量样本，请重新打开照片。',
    'This RAW has no usable embedded camera JPEG. No decoded thumbnail is used as a substitute.': '此 RAW 没有可用的内嵌相机 JPEG；不会使用解码缩略图替代它。',
    'The RAW file changed while its camera preview was being read; reopen the photograph.': '读取相机预览期间 RAW 文件发生变化，请重新打开照片。',
    'The embedded camera JPEG is too small or incomplete for a brightness reference.': '内嵌相机 JPEG 太小或不完整，无法作为亮度参考。',
    'The current decoded RAW has no matching bounded source samples; reopen the photograph.': '当前 RAW 解码与测量样本不匹配，请重新打开照片。',
    'The current RAW clipping samples do not match its brightness samples.': '当前 RAW 的截断样本与亮度样本不匹配。',
    'The camera JPEG and decoded RAW have different framing or aspect ratios.': '相机 JPEG 与 RAW 解码的构图或宽高比不同，无法可靠匹配。',
    'Too few RAW samples are available for a reliable camera brightness reference.': '可用的 RAW 样本不足，无法可靠估计相机亮度参考。',
    'Too few unclipped middle-tone samples remain in the camera JPEG and RAW.': '相机 JPEG 与 RAW 中未截断的中间调样本不足。',
    'The RAW has too little tonal variation to verify the camera brightness reference.': 'RAW 的影调变化不足，无法核验相机亮度参考。',
    'The camera JPEG does not align reliably with the decoded RAW; its crop or processing may differ.': '相机 JPEG 与 RAW 解码无法可靠对应，可能使用了不同裁剪或处理。',
    'The camera JPEG tone curve is not consistent enough for a single exposure reference.': '相机 JPEG 的影调曲线无法用一个曝光增益可靠匹配。',
    'The camera brightness reference would require an unsupported exposure change.': '匹配相机亮度所需的曝光变化超出了支持范围。',
  };
  return tz(reason, chinese[reason] ?? reason);
}
export function cameraExposureReferenceStatus(s = get()): { busy: boolean; active: boolean; stale: boolean; verified: boolean; message: string } {
  const runtime = s.cameraExposureReference?.key === cameraReferenceKey(s) ? s.cameraExposureReference : EMPTY_CAMERA_REFERENCE;
  const saved = s.sidecar.cameraExposure, reference = saved?.reference;
  const active = saved?.mode === 'camera-preview' && !!reference && !s.sidecar.params.autoExposure && s.sidecar.params.exposureBaselineEV === reference.ev;
  const stale = !!reference && saved?.mode === 'camera-preview' && cameraReferenceStale(reference, s.selection, s.sidecar.decode, cameraReferenceFileKey(s));
  const verified = active && !stale && runtime.result?.available === true && runtime.result.source_key === reference?.sourceKey;
  let message = runtime.message;
  if (!runtime.busy && message && active) message += tz(' The saved gain is retained.', ' 已保留原增益。');
  else if (!runtime.busy && active && reference) message = stale
    ? tz('Camera reference is out of date for this source or decode. The saved gain is retained; measure again to update it.', '相机参考已因原片或解码变化过期。已保留原增益；请重新测量后更新。')
    : verified ? tz(`Camera preview reference: ${reference.ev >= 0 ? '+' : ''}${reference.ev.toFixed(2)} EV. Film compensation remains separate.`, `相机预览参考：${reference.ev >= 0 ? '+' : ''}${reference.ev.toFixed(2)} EV；胶片曝光补偿保持独立。`)
      : tz(`Saved camera reference: ${reference.ev >= 0 ? '+' : ''}${reference.ev.toFixed(2)} EV. Measure again to verify this opened source; the saved gain is retained.`, `已保存相机参考：${reference.ev >= 0 ? '+' : ''}${reference.ev.toFixed(2)} EV。已保留原增益，重新测量可核验当前原片。`);
  else if (!runtime.busy && runtime.result?.available) message = '';
  return { busy: runtime.busy, active, stale, verified, message };
}

/** Read-only measurement, followed by one explicit photo edit. A result has no
 * authority after a newer edit, decode, source/session or host lifetime. */
export async function matchCameraExposureReference(): Promise<boolean> {
  const snapshot = get(); if (cameraReferenceRefusal(snapshot)) return false;
  const sid = snapshot.engineSession!, key = cameraReferenceKey(snapshot), epoch = engineEpoch, gen = wantedGen, selectionGeneration = openGen;
  const serial = ++cameraReferenceSerial, stamp = autoAdjustmentStamp(snapshot);
  const restoreRefinement = fullTimer !== null;
  const current = () => serial === cameraReferenceSerial && epoch === engineEpoch && gen === wantedGen && selectionGeneration === openGen
    && key === cameraReferenceKey(get()) && stamp === autoAdjustmentStamp(get())
    && jsonEqual(snapshot.sidecar.cameraExposure, get().sidecar.cameraExposure) && !cameraReferenceRefusal(get(), true);
  set({ cameraExposureReference: { busy: true, key, message: tz('Measuring the embedded camera preview…', '正在测量内嵌相机预览…'), result: null } });
  foregroundWork(); if (fullTimer) clearTimeout(fullTimer); fullTimer = null;
  try {
    const measured = await host().cameraExposureReference(sid);
    if (!current()) return false;
    if (!measured || typeof measured !== 'object') throw new Error(tz('The camera reference measurement was incomplete or invalid.', '相机参考测量不完整或无效。'));
    const valid = measured.available === true && measured.source === 'embedded-jpeg' && typeof measured.ev === 'number'
      && Number.isFinite(measured.ev) && Math.abs(measured.ev) <= 64 && typeof measured.source_key === 'string' && measured.source_key.length > 0 && measured.source_key.length <= 4096;
    if (!valid) {
      const reason = measured.available === false && typeof measured.reason === 'string' && measured.reason ? measured.reason
        : tz('The camera reference measurement was incomplete or invalid.', '相机参考测量不完整或无效。');
      set({ cameraExposureReference: { busy: false, key, message: cameraReferenceFailure(reason), result: { available: false, source: 'none', source_key: measured.source_key ?? '', reason } } });
      return false;
    }
    const cameraExposure: CameraExposureSettings = { mode: 'camera-preview', reference: {
      source: 'embedded-jpeg', ev: measured.ev!, sourceKey: measured.source_key, sourcePath: snapshot.selection!,
      decodeKey: cameraDecodeKey(snapshot.sidecar.decode), fileKey: cameraReferenceFileKey(snapshot),
      ...(typeof measured.sample_count === 'number' && Number.isSafeInteger(measured.sample_count) && measured.sample_count > 0 ? { sampleCount: measured.sample_count } : {}),
      ...(typeof measured.spread_ev === 'number' && Number.isFinite(measured.spread_ev) && measured.spread_ev >= 0 ? { spreadEV: measured.spread_ev } : {}) } };
    const params = { ...snapshot.sidecar.params, autoExposure: false, exposureBaselineEV: measured.ev! };
    if (!jsonEqual(params, get().sidecar.params) || !jsonEqual(cameraExposure, get().sidecar.cameraExposure)) {
      beginGesture();
      set({ sidecar: { ...get().sidecar, params, cameraExposure, state: get().sidecar.state === 'processed' ? 'stale' : get().sidecar.state },
        historyLabel: tz('Camera preview brightness reference', '相机预览亮度参考') });
      scheduleSave(); void requestPrint(); lastUndoAt = -Infinity;
    }
    set({ cameraExposureReference: { busy: false, key, message: '', result: measured } });
    return true;
  } catch (e) {
    if (current()) set({ cameraExposureReference: { busy: false, key, message: e instanceof Error ? e.message : String(e), result: null } });
    return false;
  } finally {
    if (serial === cameraReferenceSerial && get().cameraExposureReference?.key === key && get().cameraExposureReference.busy)
      set({ cameraExposureReference: { busy: false, key, result: null,
        message: tz('The reference was not applied because the photo or edits changed. Measure again when ready.', '照片或编辑已改变，本次参考未应用；准备好后可重新测量。') } });
    if (epoch === engineEpoch) {
      if (restoreRefinement && serial === cameraReferenceSerial && gen === wantedGen && selectionGeneration === openGen && key === cameraReferenceKey(get())
        && get().badge === 'preview' && !get().rawEditing && !inFlight) scheduleFull();
      resumePreviewsWhenIdle();
    }
  }
}
export function resetCameraExposure() {
  const before = get().sidecar;
  setCamera((q) => ({ ...q, autoExposure: false, exposureBaselineEV: 0, exposureCompensationEV: 0 }), true);
  markCameraReferenceMode('linear', before);
}
export function enlargerParams(s: SessionState): FilmParams {
  const own = s.pair && s.pairLayer !== 'film' ? s.pair[s.pairLayer]?.print : null;
  return own ? { ...s.sidecar.params, printBrightnessStops: own.brightnessStops, yFilterShift: own.yFilterShift,
    mFilterShift: own.mFilterShift, preflashExposure: own.preflashExposure } : s.sidecar.params;
}
export function setEnlarger(fn: (p: FilmParams) => FilmParams) {
  const s = get(); if (!s.pair) { setParams(fn); return; }
  const before = enlargerParams(s), next = fn(before), film = printTrim(s.sidecar.params);
  const changes = (['printBrightnessStops', 'yFilterShift', 'mFilterShift', 'preflashExposure'] as const).filter((k) => next[k] !== before[k]);
  if (!changes.length) return;
  const ownKey = { printBrightnessStops: 'brightnessStops', yFilterShift: 'yFilterShift', mFilterShift: 'mFilterShift', preflashExposure: 'preflashExposure' } as const;
  const bounded = (key: typeof changes[number], value: number) => key === 'printBrightnessStops' ? clamp(value, -3, 3) : key === 'preflashExposure' ? clamp(value, 0, .03) : clamp(value, -1, 1);
  let pair = s.pair, params = s.sidecar.params;
  const side = s.pairLayer !== 'film' && pair[s.pairLayer] ? s.pairLayer : null;
  if (side) {
    for (const other of PAIR_SIDES) if (pair[other] && !pair[other]!.print) pair = { ...pair, [other]: { ...pair[other]!, print: film } };
    let print = { ...pair[side]!.print! };
    for (const key of changes) {
      print = { ...print, [ownKey[key]]: bounded(key, next[key]) };
      if (pair[side]!.printScope === 'film') params = { ...params, [key]: bounded(key, params[key] + next[key] - before[key]) };
    }
    pair = { ...pair, [side]: { ...pair[side]!, print } };
  } else {
    for (const key of changes) {
      const moved = next[key] - before[key]; params = { ...params, [key]: bounded(key, next[key]) };
      for (const other of PAIR_SIDES) if (pair[other]?.print) pair = { ...pair, [other]: { ...pair[other]!, print: { ...pair[other]!.print!, [ownKey[key]]: bounded(key, pair[other]!.print![ownKey[key]] + moved) } } };
    }
  }
  updatePair(() => pair, { params });
}
export function resetEnlarger() {
  const s = get(), neutral = { brightnessStops: 0, yFilterShift: 0, mFilterShift: 0, preflashExposure: 0 };
  if (s.batchExporting) return;
  lastUndoAt = -Infinity;
  if (!s.pair) { setEnlarger((p) => ({ ...p, printBrightnessStops: 0, yFilterShift: 0, mFilterShift: 0, preflashExposure: 0, printContrast: 1, developerExhaustion: 0 })); return; }
  let pair = s.pair;
  if (s.pairLayer !== 'film' && pair[s.pairLayer]) {
    for (const side of PAIR_SIDES) if (pair[side] && !pair[side]!.print) pair = { ...pair, [side]: { ...pair[side]!, print: printTrim(s.sidecar.params) } };
    pair = { ...pair, [s.pairLayer]: { ...pair[s.pairLayer]!, print: neutral } };
    updatePair(() => pair, { step: true });
  } else {
    for (const side of PAIR_SIDES) if (pair[side]) pair = { ...pair, [side]: { ...pair[side]!, print: null } };
    updatePair(() => pair, { step: true, params: { ...s.sidecar.params, printBrightnessStops: 0, yFilterShift: 0, mFilterShift: 0, preflashExposure: 0, printContrast: 1, developerExhaustion: 0 } });
  }
}
function savePairDecode(path: string, decode: DecodeSettings): Promise<void> {
  // One queue preserves edit/undo order even if sidecar I/O resolves slowly.
  // Keep each hole's original revision token. A fresh background read must
  // not authorize this older editing snapshot to overwrite an external edit.
  pairDecodeSave = pairDecodeSave.catch(() => {}).then(async () => {
    if (get().externalEditConflict) throw new Error('EXTERNAL_EDIT_CONFLICT: Resolve the current conflict before saving.');
    let own = pairSourceSidecars.get(path);
    if (!own) { const raw = await photoEdits.load(path); own = raw ? decodeSidecar(raw) : newSidecar(); }
    const next = { ...own, decode, state: own.state === 'processed' ? 'stale' as const : own.state };
    try {
      await photoEdits.save(path, encodeSidecar(next));
      pairSourceSidecars.set(path, next);
    } catch (e) {
      if (String(e).includes('EXTERNAL_EDIT_CONFLICT')) markExternalConflict();
      throw e;
    }
  });
  return pairDecodeSave;
}
async function setPairDecode(fn: (d: DecodeSettings) => DecodeSettings) {
  const s = get(), side = pairFocus(s), hole = side ? s.pair?.[side] : null;
  if (!hole || !side || s.batchExporting) return;
  const next = fn(hole.decode); if (jsonEqual(next, hole.decode)) return;
  updatePair((p) => ({ ...p, [side]: { ...p[side]!, decode: next } }), { defer: true });
  try { await savePairDecode(hole.path, next); }
  catch (e) { if (get().selection === s.selection) noteError(tz('Pair white balance', '半格白平衡'), e); }
}
export function setPairPlacement(side: PairSide, fn: (p: PairPlacement) => PairPlacement, defer = true, coalesce = false) {
  updatePair((p) => p[side] ? { ...p, [side]: { ...p[side], placement: fn(p[side]!.placement) } } : p, { defer, coalesce });
}
export function commitPairPlacement() {
  if (pairTimer) { clearTimeout(pairTimer); pairTimer = null; void requestPrint(); }
}
export async function choosePairHole(side: PairSide) {
  const path = (await platform().pickFiles(tz('Choose a half-frame photograph', '选择半格照片')))[0];
  if (path) await setPairHole(side, path);
}
export function togglePairPlacing() {
  const s = get(); if (!s.pair || s.batchExporting) return;
  if (s.pairPlacing) {
    set({ pairPlacing: false });
    if (pairTimer) { clearTimeout(pairTimer); pairTimer = null; void requestPrint(); }
    return;
  }
  const side = pairFocus(); if (!side || s.pairInfo?.[side]?.available === false) return;
  setPairLayer(side); set({ pairPlacing: true, tool: 'select' });
}
export async function setPairHole(side: PairSide, path: string | null) {
  const s = get(); if (!s.pair || s.batchExporting || (path && isPairPath(path))) return;
  const generation = ++pairHoleGeneration[side];
  try {
    let hole = null;
    let sourceSidecar: Sidecar | null = null;
    if (path) {
      const raw = await photoEdits.load(path); const own = raw ? decodeSidecar(raw) : newSidecar();
      sourceSidecar = own;
      hole = { ...newHole(path), decode: own.decode, geometry: own.geometry };
    }
    if (get().selection !== s.selection || generation !== pairHoleGeneration[side]) return;
    if (path && sourceSidecar) pairSourceSidecars.set(path, sourceSidecar);
    updatePair((p) => ({ ...p, [side]: hole }), { step: true });
    const sc = get().sidecar, key = (side === 'right') === sc.params.placementIsRight ? 'sceneLatitude' : 'sceneLatitudeOther';
    set({ sidecar: { ...sc, params: { ...sc.params, [key]: { ...SCENE_LATITUDE_DEFAULT } } }, pairLayer: side, pairPlacing: false });
    scheduleSave(); void requestPrint();
  } catch (e) { noteError(tz('Replacing pair frame', '替换半格照片'), e); }
}
export function swapPairHoles() {
  updatePair((p) => ({ ...p, left: p.right, right: p.left }), { step: true });
  const s = get(), p = s.sidecar.params;
  if (s.pair) { set({ sidecar: { ...s.sidecar, params: { ...p, sceneLatitude: p.sceneLatitudeOther, sceneLatitudeOther: p.sceneLatitude } } }); scheduleSave(); void requestPrint(); }
}
export function pairCanvasRects() {
  const s = get(); if (!s.pair) return null;
  if (edgeEffective(s.sidecar.params.filmEdge, s.gate)) {
    const gates = s.pairInfo?.gates;
    if (gates?.length !== 2) return null;
    const [left, right] = [...gates].sort((a, b) => s.pair!.turned ? a.y - b.y : a.x - b.x);
    return { left: left!, right: right! };
  }
  return pairRects(s.pair);
}
export function pairComplete(s = get()) {
  return !s.pair || PAIR_SIDES.every((side) => !!s.pair![side] && s.pairInfo?.[side]?.available === true);
}
export async function removePair() {
  const s = get(); if (!s.pair || !s.selection || s.batchExporting) return;
  await removePhotosFromView([s.selection]);
}

/** Remove catalogue visibility only. Keep originals, pair documents and edits. */
export async function removePhotosFromView(paths: readonly string[]): Promise<void> {
  if (get().batchExporting || !paths.length) return;
  try {
    if (!await flushEditsBeforeClose()) return;
    if (get().batchExporting || get().externalEditConflict) return;
    await libraryStore.getState().init(get().frames);
    const library = libraryStore.getState();
    if (!library.ready) throw new Error(library.error || tz('The photo library is unavailable.', '照片图库暂不可用。'));
    const removed = new Set(paths.filter(path => !!library.photos[path]));
    if (!removed.size) return;
    const alreadyHidden = [...removed].filter(path => library.photos[path]?.excludedFromView);
    library.excludeFromView([...removed]);
    if (!await libraryStore.getState().flush() || get().batchExporting) {
      libraryStore.getState().restoreToView([...removed].filter(path => !alreadyHidden.includes(path)));
      throw new Error(libraryStore.getState().error || tz('Could not save the library change.', '无法保存图库更改。'));
    }
    // The catalogue write may take a while. Save edits made during it before
    // clearing this editor; a full disk must not make the photo disappear.
    if (!await flushEditsBeforeClose() || get().batchExporting) {
      libraryStore.getState().restoreToView([...removed].filter(path => !alreadyHidden.includes(path)));
      await libraryStore.getState().flush();
      return;
    }
    const s = get(), frames = s.frames.filter(file => !removed.has(file.path));
    const currentRemoved = !!s.selection && removed.has(s.selection);
    const oldIndex = s.frames.findIndex(file => file.path === s.selection);
    let closing: Promise<void> | null = null;
    if (currentRemoved) {
      closing = closeEngineSession();
      invalidateEngineWork();
      frameImages.print = null; frameImages.original = null;
    }
    libraryLoadGeneration++;
    thumbs.remove([...removed]);
    set({ frames, picked: s.picked.filter(path => !removed.has(path)),
      savedGeometry: Object.fromEntries(Object.entries(s.savedGeometry).filter(([path]) => !removed.has(path))),
      thumbVersion: get().thumbVersion + 1,
      ...(currentRemoved ? { selection: null, sidecar: newSidecar(), pair: null, pairInfo: null,
        pairLayer: 'film' as const, pairPlacing: false, metadata: null, nativeSize: null, frameKind: null,
        badge: null, undo: [], redo: [], editSnapshots: [], imageVersion: get().imageVersion + 1 } : {}),
      status: tz(`Removed ${removed.size} photo(s) from the app. Original files were kept.`, `已从软件中移除 ${removed.size} 张照片，源文件已保留。`),
    });
    queueImportPreviews();
    if (currentRemoved) {
      await closing;
      const next = frames[Math.min(Math.max(oldIndex, 0), frames.length - 1)];
      if (next && !get().selection && get().frames.includes(next) && !get().batchExporting) await select(next.path);
    }
    resumePreviewsWhenIdle();
  } catch (error) { noteError(tz('Removing photos from the app', '从软件中移除照片'), error); }
}

export function recomputeFilmFormat() {
  const p = get().sidecar.params;
  const mm = derived(p.filmSide, p.sideLengthMM);
  // Derived, not an edit: no undo step (the Mac writes it before the open).
  if (Math.abs(mm - p.filmFormatMM) > 0.001) {
    set({ sidecar: { ...get().sidecar, params: { ...get().sidecar.params, filmFormatMM: mm } } });
    scheduleSave();
    void requestPrint();
  }
}

export function setFilmFrame(id: string) {
  if (edgeEffective(get().sidecar.params.filmEdge, get().gate)) return;
  setParams((p) => {
    const f = filmFrameNamed(id);
    const side = id === FILM_FRAME_CUSTOM.id ? p.sideLengthMM : p.filmSide === 'short' ? f.short : f.long;
    return { ...p, filmFrame: f.id, sideLengthMM: side, filmFormatMM: derived(p.filmSide, side) };
  });
}
export function setFilmSide(side: FilmSide) {
  if (edgeEffective(get().sidecar.params.filmEdge, get().gate)) return;
  setParams((p) => {
    const mm = p.filmFrame !== FILM_FRAME_CUSTOM.id ? (side === 'short' ? filmFrameNamed(p.filmFrame).short : filmFrameNamed(p.filmFrame).long) : p.sideLengthMM;
    return { ...p, filmSide: side, sideLengthMM: mm, filmFormatMM: derived(side, mm) };
  });
}
export function setSideLengthMM(mm: number) {
  const s = get();
  // The edge owns its physical gate. Keep the user's dormant format intact;
  // a late field blur must not change it or turn a preset into Custom.
  if (edgeEffective(s.sidecar.params.filmEdge, s.gate) || s.sidecar.params.filmFrame !== FILM_FRAME_CUSTOM.id) return;
  setParams((p) => {
    const v = clamp(mm, 1, 500);
    return { ...p, filmFrame: FILM_FRAME_CUSTOM.id, sideLengthMM: v, filmFormatMM: derived(p.filmSide, v) };
  });
}

// ------------------------------------------------------------------ library

export async function openFolder(dir: string) {
  if (get().batchExporting) return;
  try {
    const files = await platform().listImages(dir);
    // An explicit folder open restores only that folder's pair recipes.
    // Single-file open below never scans the parent or revives an old roll.
    if (platform().pairList) files.push(...await platform().pairList(dir));
    if (!await setLibrary(dir, files)) return;
    settingsStore.getState().set('lastFolder', dir);
    const first = get().frames[0];
    if (first) await select(first.path);
  } catch (e) {
    noteError(tz('Opening the folder', '打开文件夹'), e);
  }
}

/** One door for dropped, argv and dialog paths (`Session.dropped(files:)`). */
export async function openPaths(paths: string[]) {
  if (get().batchExporting || !paths.length) return;
  try {
    let entries = await platform().expandPaths(paths);
    if (!entries.length) {
      set({ status: tz('Nothing there Spektra Studio can open.', '没有 Spektra Studio 能打开的文件。') });
      return;
    }
    // expandPaths expands only explicitly supplied directories. Opening a
    // file must not scan its parent (and recursively pull old rolls back in).
    // Replace the roll even when the chosen files were already in it.
    const explicitPaths = new Set(paths.map(journalPath));
    const singleFile = paths.length === 1 && entries.length === 1 && journalPath(paths[0]!) === journalPath(entries[0]!.path);
    const folder = paths.length === 1 && !singleFile ? paths[0]! : dirName(entries[0]!.path);
    // Folder launch/drop follows the same deliberate pair discovery as the
    // folder picker. A single photo never scans its parent for old pairs.
    const known = new Set(entries.map(f => journalPath(f.path)));
    const failures: string[] = [];
    const skip = (path: string, error: unknown) => {
      failures.push(baseName(path));
      platform().log('error', `Import ${baseName(path)}: ${String(error)}`);
    };
    for (const explicit of paths) if (!known.has(journalPath(explicit)) && typeof platform().pairList === 'function') {
      try {
        for (const file of await platform().pairList(explicit)) {
          const key = journalPath(file.path);
          if (!known.has(key)) { entries.push(file); known.add(key); }
        }
      } catch (error) { skip(explicit, error); }
    }
    let copiedPair = false;
    // External recipes are read-only. Import into the application's pair store
    // before editing; source files and the shared recipe remain untouched.
    const prepareEntry = async (entry:FileEntry) => {
      const pair = decodePair(await pairEdits.load(entry.path));
      if (!pair) throw new Error(tz('The pair recipe is missing or invalid.', '半格拼接文件不存在或格式无效。'));
      const own = await platform().pairList(pair.folder);
      const samePath = (p: string) => p.replaceAll('\\', '/').toLocaleLowerCase();
      if (own.some((f) => samePath(f.path) === samePath(entry.path))) return entry;
      const saved = await photoEdits.load(entry.path);
      const imported = await platform().pairCreate(pair.folder, encodePair(pair));
      if (saved) await photoEdits.save(imported.path, saved);
      copiedPair = true;
      return imported;
    };
    const prepared: FileEntry[] = [];
    for (const entry of entries) {
      if (!isPairPath(entry.path)) { prepared.push(entry); continue; }
      try { prepared.push(await prepareEntry(entry)); }
      catch (error) { skip(entry.path, error); }
    }
    if (!prepared.length) {
      throw new Error(tz(`Could not import ${failures.length} items, including ${failures[0]}.`,
        `无法导入 ${failures.length} 项，首项为 ${failures[0]}。`));
    }
    entries = prepared;
    if (!await setLibrary(folder, entries, entries.filter(entry => explicitPaths.has(journalPath(entry.path))).map(entry => entry.path))) return;
    const first = get().frames[0];
    if (first) await select(first.path);
    if (first && get().selection !== first.path) return;
    if (failures.length) set({ status: tz(`Skipped ${failures.length} items, including ${failures[0]}.`,
      `已跳过 ${failures.length} 项，首项为 ${failures[0]}。`) });
    else if (copiedPair) set({ status: tz('Imported an editable copy of the pair. The shared recipe was kept.', '已导入可编辑的半格副本，原拼接文件已保留。') });
  } catch (e) {
    noteError(tz('Opening', '打开'), e);
  }
}

let libraryLoadGeneration=0;
async function setLibrary(folder: string, files: FileEntry[], explicitlyImported: string[] = []) {
  const libraryGeneration=++libraryLoadGeneration;
  openGen++; // Even an empty/fully hidden folder supersedes an old photo open.
  foregroundWork();
  importPreviews.cancel();
  await libraryStore.getState().init();
  if (libraryGeneration !== libraryLoadGeneration) return false;
  if (!libraryStore.getState().ready)
    throw new Error(libraryStore.getState().error || tz('The photo library is unavailable.', '照片图库暂不可用。'));
  const explicitKeys = new Set(explicitlyImported.map(journalPath));
  files = canonicalLibraryEntries(files, libraryStore.getState().photos);
  explicitlyImported = files.filter(file => explicitKeys.has(journalPath(file.path))).map(file => file.path);
  libraryStore.getState().register(files);
  const restoring = explicitlyImported.filter(path => libraryStore.getState().photos[path]?.excludedFromView);
  if (restoring.length) {
    libraryStore.getState().restoreToView(restoring);
    if (!await libraryStore.getState().flush()) {
      libraryStore.getState().excludeFromView(restoring);
      throw new Error(libraryStore.getState().error || tz('Could not restore this photo to the library.', '无法恢复这张照片的图库显示。'));
    }
  }
  files = files.filter(file => !libraryStore.getState().photos[file.path]?.excludedFromView);
  files = frameOrder.apply(folder, files);
  if (!await flushEditsBeforeClose()) return false;
  if (libraryGeneration !== libraryLoadGeneration) return false;
  if (get().externalEditConflict) throw new Error(tz('Resolve the external edit conflict before opening another folder.', '请先处理外部编辑冲突，再打开其他文件夹。'));
  await closeEngineSession();
  if (libraryGeneration !== libraryLoadGeneration) return false;
  thumbs.reset();
  frameImages.print = null;
  frameImages.original = null;
  set({ folder, frames: files, selection: null, picked: [], savedGeometry: {}, thumbVersion: get().thumbVersion + 1, imageVersion: get().imageVersion + 1, badge: null });
  queueImportPreviews();
  void platform().setTitle(`Spektra Studio — ${baseName(folder)}`);
  // The thumbnails' crop masks come from each frame's saved geometry.
  void (async()=>{
    const g:Record<string,Geometry>={};let count=0;
    for(const f of files){
      if(libraryGeneration!==libraryLoadGeneration)return;
      const raw = await photoEdits.load(f.path).catch(() => null);
      if(libraryGeneration!==libraryLoadGeneration)return;
      if(raw)g[f.path]=decodeSidecar(raw).geometry;
      if(++count%32===0||count===files.length)set({savedGeometry:{...g,...get().savedGeometry}});
    }
  })();
  return true;
}

/** Move one thumbnail into the hovered slot without touching selection,
 * editor session, parameters or the selected export set. */
export function moveFrame(path: string, target: string) {
  const s = get();
  if (s.batchExporting || path === target) return;
  const from = s.frames.findIndex((f) => f.path === path), to = s.frames.findIndex((f) => f.path === target);
  if (from < 0 || to < 0) return;
  const frames = [...s.frames], [frame] = frames.splice(from, 1);
  frames.splice(to, 0, frame!);
  set({ frames });
}

export function saveFrameOrder() {
  const s = get();
  if (!s.batchExporting && s.folder) frameOrder.save(s.folder, s.frames);
}

async function closeEngineSession() {
  autoAdjustToken++;
  set({autoAdjusting:false,autoAdjustMessage:'',autoCurveMessage:''});
  const sid = get().engineSession;
  cancelFullRefinement();
  clearParameterInteractions();
  pendingDecodePreview = null;
  delete pendingDisplayWrites.print; delete pendingDisplayWrites.original;
  cancelRawRefinement(); temporaryDecodeSession = null;
  originalCanonicalWanted = false;
  set({ engineSession: null, redecoding: false });
  sentParams = null;
  sentPair = null;
  savedPair = null;
  pairHoleGeneration.left++; pairHoleGeneration.right++;
  if (pairTimer) clearTimeout(pairTimer);
  pairTimer = null;
  clearLatitude();
  originalGeneration++;
  lastOriginalKey = null;
  neutralPickGeneration++;
  neutralPreviousOriginal = null;
  sentDecode = null;
  wantedGen++;
  if (fullTimer) clearTimeout(fullTimer);
  if (decodeTimer) clearTimeout(decodeTimer);
  decodeTimer = null;
  if (sid) await host().close(sid).catch(() => {});
}

/** A plain click: picks exactly this frame and opens it (`Session.click`). */
export function click(path: string, additive = false) {
  const s = get();
  if (s.batchExporting) return;
  if (!additive) {
    set({ picked: [path] });
    void select(path, { deferDecode: true });
    return;
  }
  togglePick(path);
}

export function togglePick(path: string) {
  const s = get();
  if (s.batchExporting) return;
  if (!s.picked.includes(path)) set({ picked: [...s.picked, path] });
  else if (path !== s.selection) set({ picked: s.picked.filter((p) => p !== path) });
}

export function selectAllFrames() {
  const s = get();
  if (s.batchExporting || !s.frames.length) return;
  set({ picked: s.frames.map((f) => f.path) });
  if (!s.selection) void select(s.frames[0]!.path);
}

export function selectRelative(delta: number) {
  const s = get();
  if (s.batchExporting || !s.selection) return;
  const i = s.frames.findIndex((f) => f.path === s.selection);
  const j = clamp(i + delta, 0, s.frames.length - 1);
  if (i >= 0 && j !== i) click(s.frames[j]!.path);
}

/**
 * Put a frame on the canvas. **Not guarded by `batchExporting`**: it is the
 * export run's own door (AGENTS.md trap 34). Everything a person does goes
 * through `click`/`openPaths`, which are.
 */
export async function select(path: string, options: { externalReload?: boolean; deferDecode?: boolean } = {}): Promise<void> {
  if (libraryStore.getState().photos[path]?.excludedFromView) return;
  const prior = get();
  if (!options.externalReload && path === prior.selection && prior.engineSession) {
    // Reselecting the still-visible editor cancels a pending switch without
    // reloading its edits. Never cancel a same-photo external refresh here.
    if (readingSelection === openGen) {
      openGen++;
      readingSelection = null;
      openTrace = null;
      importPreviews.setCurrent(path);
      thumbs.setPaused?.(false);
      resumePreviewsWhenIdle();
    }
    return;
  }
  const gen = ++openGen;
  readingSelection = options.externalReload ? null : gen;
  foregroundWork();
  importPreviews.setCurrent(path);
  thumbs.setPaused?.(true);
  openTrace = { generation: gen, path, origin: 'select', started: performance.now() };
  let closing: Promise<void> | null = null;
  try {
  if (!options.externalReload) {
    if (!await flushEditsBeforeClose()) return;
    if (gen !== openGen) return;
    if (get().externalEditConflict) { thumbs.setPaused?.(false); return; }
  }
  // A failed read is not a new photograph. Never seed a style over an old recipe
  // just because its storage was temporarily unavailable.
  const raw = await photoEdits.load(path);
  if (gen !== openGen) return;
  if (raw == null && !isPairPath(path)) await styleLibrary.getState().init();
  if (gen !== openGen || libraryStore.getState().photos[path]?.excludedFromView) return;
  const defaults = applyNewPhotoDefault(raw, isPairPath(path) || !styleLibrary.getState().ready ? null : styleLibrary.getState().newPhotoDefault);
  const loaded = defaults.sidecar;
  let sidecar = filmStageSidecar(loaded);
  if (isRawPath(path) && get().hello?.raw_decoders)
    sidecar = { ...sidecar, decode: { ...sidecar.decode, rawDecoder: settingsStore.getState().rawDecoder } };
  let pair: HalfFramePair | null = null;
  const sources = new Map<string, Sidecar>();
  let pairDocument: string | null = null;
  if (isPairPath(path)) {
    pair = decodePair(await pairEdits.load(path));
    if (!pair) throw new Error(tz('The pair recipe is missing or invalid.', '半格拼接文件不存在或格式无效。'));
    pairDocument = JSON.stringify(encodePair(pair));
    for (const side of PAIR_SIDES) {
      const hole: PairHole | null = pair[side]; if (!hole) continue;
      const ownRaw: unknown = await photoEdits.load(hole.path);
      const own: Sidecar = ownRaw ? decodeSidecar(ownRaw) : newSidecar();
      if (isRawPath(hole.path) && get().hello?.raw_decoders)
        own.decode = { ...own.decode, rawDecoder: settingsStore.getState().rawDecoder };
      sources.set(hole.path, own);
      pair = { ...pair, [side]: { ...hole, decode: own.decode, geometry: own.geometry } };
    }
    if (gen !== openGen) return;
    pair = { ...pair, onStrip: edgeEffective(sidecar.params.filmEdge, get().gate) };
    const defaults = newSidecar().params;
    if (sidecar.params.filmFrame === defaults.filmFrame && sidecar.params.filmSide === defaults.filmSide && sidecar.params.sideLengthMM === defaults.sideLengthMM)
      sidecar = { ...sidecar, params: { ...sidecar.params, filmFrame: FILM_FRAME_CUSTOM.id, filmSide: 'long', sideLengthMM: 24 } };
    sidecar = { ...sidecar, geometry: GEOMETRY_DEFAULT, heldCrop: null,
      params: { ...sidecar.params, autoExposure: false, filmEdge: { ...sidecar.params.filmEdge, pair: true, format: '135_half' } } };
  } else if (sidecar.params.filmEdge.pair) {
    sidecar = { ...sidecar, params: { ...sidecar.params, pairSplit: 0, filmEdge: { ...sidecar.params.filmEdge, pair: false } } };
  }
  if (gen !== openGen || libraryStore.getState().photos[path]?.excludedFromView) return;
  // Read first while the old editor stays usable. An edit made during that
  // I/O wins; never close its engine or replace its snapshot with disk data.
  if (options.externalReload && (get().selection !== prior.selection || get().sidecar !== prior.sidecar || get().pair !== prior.pair || savePending)) {
    if (get().selection === prior.selection) markExternalConflict();
    return;
  }
  // The old editor stays live while reading. Flush edits made during that
  // interval before giving up its engine and pixels.
  if (!options.externalReload && savePending && !await flushEditsBeforeClose()) return;
  if (gen !== openGen || (!options.externalReload && get().externalEditConflict)) return;
  readingSelection = null;
  rawViewReturn = null;
  closing = closeEngineSession();
  frameImages.print = null;
  frameImages.original = null;
  savedPair = pairDocument ? { path, value: pairDocument } : null;
  savedDocument = { path, content: sidecarContent(raw) };
  pairSourceSidecars.clear(); for (const [source, own] of sources) pairSourceSidecars.set(source, own);
  savePending = false;
  pendingExternalPaths.clear();
  set({
    selection: path,
    picked: get().picked.includes(path) ? get().picked : [path],
    sidecar,
    cameraExposureReference: EMPTY_CAMERA_REFERENCE,
    externalEditConflict: false, lastError: null, decodeError: null,
    pair, pairInfo: null, pairLayer: 'film', pairPlacing: false,
    nativeSize: null,
    metadata: null,
    frameKind: null,
    badge: null,
    developing: true,
    ...decodeHistoryDocument(raw && typeof raw === 'object' ? (raw as Record<string, unknown>).spektraHistory : null, historyEntry(sidecar, pair)),
    imageVersion: get().imageVersion + 1,
    view: { fit: true, zoom: 1, cx: 0.5, cy: 0.5 },
    showingOriginal: settingsStore.getState().parametersTab==='raw'&&!pair&&isRawPath(path),
    rawEditing: settingsStore.getState().parametersTab==='raw'&&!pair&&isRawPath(path),
    rawAuto:{mode:null,busy:false,message:''},
    tool: 'select',
    status: tz(`Opening ${baseName(path)}…`, `正在打开 ${baseName(path)}…`),
  });
  if (defaults.applied || sidecar !== loaded || settingsStore.getState().rememberPhotoEdits && photoEdits.has(path)) scheduleSave();
  await seedFilmEdge(path, gen);
  if (gen !== openGen) return;
  const warming = warmDisplayFromCache(path, gen).catch(() => {});
  // Display cache I/O is independent of the old host job. Engine opens remain
  // serialized so a stale decode is closed before another RAW allocates.
  const dwell = options.deferDecode && !get().batchExporting
    ? new Promise<void>((r) => setTimeout(r, 120)) : Promise.resolve();
  const task = openingTask.catch(() => {}).then(async () => {
    await closing; await dwell;
    if (gen !== openGen || libraryStore.getState().photos[path]?.excludedFromView) return;
    // Do not hold engine work hostage to a slow disk cache. Cache warmup may
    // finish later; its generation/descriptor guards still protect the view.
    void warming;
    if (get().hostState.phase !== 'ready') {
      set({ status: tz('Choose a renderer to open this photograph.', '选择渲染方式后将打开这张照片。') });
      return;
    }
    if (!frameImages.original && !frameImages.print) void loadOriginal(path, gen);
    if (gen !== openGen) return;
    await develop(path, gen);
  });
  openingTask = task;
  await task;
  } catch (error) {
    if (gen === openGen) {
      noteError(tz(`Opening ${baseName(path)}`, `打开 ${baseName(path)}`), error);
    }
  } finally {
    if (readingSelection === gen) readingSelection = null;
    if (gen === openGen) {
      if (!options.externalReload && !closing && prior.selection && get().selection === prior.selection) {
        importPreviews.setCurrent(prior.selection);
        if (!get().picked.includes(prior.selection)) set({ picked: [prior.selection] });
      }
      thumbs.setPaused?.(false);
      set({ developing: false });
      resumePreviewsWhenIdle();
    }
  }
}

async function loadOriginal(path: string, gen: number) {
  const started = performance.now();
  const publish = (img: Parameters<typeof writeDisplayCache>[1]) => {
    if (gen !== openGen || lastOriginalKey !== null || frameImages.original) return;
    if (openTrace?.generation === gen) openTrace.originalMs = elapsed(started);
    frameImages.original = img;
    if (!frameImages.print) noteVisible('camera-preview');
    set({ imageVersion: get().imageVersion + 1 });
  };
  try {
    const key = await displayCacheKey(cameraDescriptor(path));
    const img = await readDisplayCache(key, { retain: false, foreground: true });
    if (gen !== openGen || lastOriginalKey !== null || frameImages.original || frameImages.print) return;
    if (img) publish(img);
    else void host().thumbnail(path, 2048, isRawPath(path) && !!get().hello?.thumbnail_options?.includes('embedded-only'))
      .then((image) => { if (gen === openGen) { void writeDisplayCache(key, image, { retain: false }); publish(image); } }).catch(() => {});
  } catch {
    if (openTrace?.generation === gen) openTrace.originalMs = elapsed(started);
    /* no original to compare against; the print still shows */
  }
}

/** Current decode before film/post/crop. One bounded readback at a time; old
 * photo, decode, zoom and display requests never replace the latest result. */
export async function refreshOriginal(options?: { canonical: true }): Promise<void> {
  const requested = get();
  const requestedEdge = viewLongEdge({ ...requested, sidecar: { ...requested.sidecar, geometry: GEOMETRY_DEFAULT } });
  const requestedStamp = JSON.stringify([requested.engineSession, requested.selection, requested.sidecar.decode, requestedEdge,
    requested.displaySpace, previewFormat(requested.hello, 'source')]);
  if (originalInFlight && activeOriginalRequest?.stamp === requestedStamp
    && activeOriginalRequest.canonical === (!!options?.canonical || originalCanonicalWanted)
    && activeOriginalRequest.generation === originalGeneration) return;
  originalGeneration++;
  if (options?.canonical && get().hello?.raw_tone_preview && temporaryDecodeSession === get().engineSession) {
    originalCanonicalWanted = true;
    const s = get();
    if (s.engineSession && s.selection && !decodeWorkPending()) {
      pendingDecodePreview = { session: s.engineSession, path: s.selection, key: sentDecode!, ready: {} };
      set({ redecoding: true, status: tz('Refining RAW detail…', '正在细化 RAW 细节…') });
    }
  }
  if (originalInFlight) return;
  const epoch = engineEpoch;
  foregroundWork();
  originalInFlight = true;
  try {
    for (;;) {
      if (epoch !== engineEpoch) return;
      const s = get(), sid = s.engineSession, frame = s.selection;
      if (!sid || !frame || s.batchExporting || decodeWorkPending() || s.decodeError || !s.hello?.methods?.includes('render_source')) return;
      const gen = originalGeneration, decode = JSON.stringify(s.sidecar.decode);
      const canonical = originalCanonicalWanted && temporaryDecodeSession === sid;
      const edge = viewLongEdge({ ...s, sidecar: { ...s.sidecar, geometry: GEOMETRY_DEFAULT } });
      const key = JSON.stringify([sid, decode, edge, s.displaySpace, previewFormat(s.hello, 'source')]);
      activeOriginalRequest = { stamp: JSON.stringify([sid, frame, s.sidecar.decode, edge, s.displaySpace, previewFormat(s.hello, 'source')]), canonical, generation: gen };
      if (lastOriginalKey === key && !canonical) {
        const image=frameImages.original;
        if (image) noteDecodePreview('original', image, gen);
        if(s.rawEditing&&image)set({...(!s.redecoding?{status:''}:{}),badge:image.temporaryPreview?'preview':'full'});
        return;
      }
      const current = () => get().engineSession === sid && get().selection === frame
        && JSON.stringify(get().sidecar.decode) === decode && get().displaySpace === s.displaySpace
        && epoch === engineEpoch && !decodeWorkPending();
      try {
        const descriptor = cachedDisplayDescriptor('original', s);
        if (gen !== originalGeneration || !current()) continue;
        const image = await host().renderSource(sid, { long_edge: edge, display: s.displaySpace, generation: gen, ...(canonical ? { canonical: true } : {}) });
        if (epoch !== engineEpoch) return;
        if (gen === originalGeneration && current()) {
          frameImages.original = image;
          if (!image.temporaryPreview && temporaryDecodeSession === sid) {
            temporaryDecodeSession = null; originalCanonicalWanted = false;
          }
          lastOriginalKey = key;
          noteDecodePreview('original', image, gen);
          set({ imageVersion: get().imageVersion + 1,...(get().rawEditing?{...(!get().redecoding?{status:''}:{}),badge:image.temporaryPreview?'preview' as const:'full' as const}:{}) });
          if (!image.temporaryPreview) deferDisplayWrite('original', displayKeys(descriptor), ([cacheKey = null]) => {
            if (gen === originalGeneration && current()) cacheDisplay(cacheKey, image, s.nativeSize, false,true,descriptor?JSON.stringify([descriptor.kind,...descriptor.sources]):undefined);
          });
        }
      } catch (e) {
        if (gen === originalGeneration && current()) {
          if (failDecodePreview('original', e)) noteError(tz('RAW preview', 'RAW 预览'), e);
          platform().log('warn', `session: decoded source preview unavailable: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (gen === originalGeneration) return;
    }
  } finally {
    if (epoch === engineEpoch) { originalInFlight = false; activeOriginalRequest = null; resumePreviewsWhenIdle(); }
  }
}

export function canPickNeutral(): boolean {
  const s = get();
  const side = pairFocus(s), raw = s.pair ? !!side && s.pairInfo?.[side]?.kind === 'raw' && s.pairInfo[side]?.available === true : isRawFrame();
  const sourceReady = s.pair ? !pairTimer && JSON.stringify(pairSnapshotFor(s.pair, s.sidecar.params)) === sentPair
    : s.rawEditing || !sourceGeometryFor(s.sidecar.params, s.sidecar.geometry, s.gate, s.sidecar.noFilm);
  return sourceReady && !!s.engineSession && !!s.selection && raw && !s.batchExporting && !s.developing
    && !s.redecoding && !decodeWorkPending() && !!s.hello?.methods?.includes('pick_neutral') && hostRedecodes(s.hello.methods);
}

export function startNeutralPick() {
  if (!canPickNeutral()) return;
  if (get().tool === 'neutral') { setTool('select'); return; }
  neutralPreviousOriginal = get().showingOriginal;
  neutralPairSide = pairFocus();
  set({ pairPlacing: false });
  setTool('neutral');
  set({ showingOriginal: true, status: tz('Click a neutral area in the original; Escape cancels.', '请在原图中点击中性灰区域；按 Esc 取消。') });
  void refreshOriginal();
}

export function startCastNeutralPick() {
  if(get().tool==='castNeutral'){setTool('select');return;}
  if(!canAutoAdjust()||!get().sidecar.adjustments.enabled)return;
  setTool('castNeutral');set({showingOriginal:false,comparing:false,status:tz('Click a neutral grey in the developed photo; Escape cancels.','请点击显影后照片中的中性灰区域；按 Esc 取消。')});
}
export async function pickCastNeutralAt(x:number,y:number):Promise<void> {
  const s=get();
  if(s.tool!=='castNeutral'||!s.engineSession||s.developing||s.redecoding||s.batchExporting||![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<=1))return;
  const stamp=autoAdjustmentStamp(s),token=++neutralPickGeneration;
  const current=()=>token===neutralPickGeneration&&autoAdjustmentStamp(get())===stamp&&!get().batchExporting;
  set({status:tz('Measuring residual colour cast…','正在测量残余偏色…')});
  try {
    // Sample a fresh, uncorrected developed picture in its source coordinates.
    // Never infer a neutral from the subject's average colour.
    const image=await host().renderView(s.engineSession,'live',{
      adjustments:{...s.sidecar.adjustments,castRemoval:undefined},geometry:GEOMETRY_DEFAULT,
      source_geometry:sourceGeometryFor(s.sidecar.params,s.sidecar.geometry,s.gate,s.sidecar.noFilm)??GEOMETRY_DEFAULT,
      ...filmStrengthWire(s.sidecar),...(s.sidecar.noFilm?{no_film:true}:{}),
      ...(instantKind(s.sidecar.params.filmStock)?{instant_paper:false}:{}),display:'srgb',generation:1_300_000_000+token,long_edge:1024,
    });
    if(!current())return;
    const castRemoval=castFromNeutral(neutralPatch(image,x,y));
    setTool('select');beginGesture();setAdjustments(a=>({...a,castRemoval}));
    set({status:tz('Cast corrected from your neutral sample. Adjust strength or undo with Ctrl+Z.','已按所选中性区域校正偏色，可微调强度或按 Ctrl+Z 撤销。')});
  }catch(error){if(current())noteError(tz('Cast correction','去色罩／偏色校正'),error);}
}

export async function pickNeutralAt(x: number, y: number): Promise<void> {
  if (get().tool !== 'neutral' || !canPickNeutral() || ![x, y].every(Number.isFinite)
    || x < 0 || x > 1 || y < 0 || y > 1) return;
  const s = get(), sid = s.engineSession!, frame = s.selection, decode = JSON.stringify(s.sidecar.decode);
  const side = neutralPairSide, pair = JSON.stringify(s.pair);
  if (s.pair && side) {
    const rect = pairRects(s.pair)[side];
    if (x < rect.x || y < rect.y || x > rect.x + rect.width || y > rect.y + rect.height) {
      set({ status: tz('Pick a neutral area inside the selected frame.', '请在当前选中的半格内吸取中性灰。') }); return;
    }
  }
  const gen = ++neutralPickGeneration;
  const current = () => gen === neutralPickGeneration && get().engineSession === sid && get().selection === frame
    && get().tool === 'neutral' && JSON.stringify(get().sidecar.decode) === decode && JSON.stringify(get().pair) === pair && neutralPairSide === side;
  set({ status: tz('Measuring neutral white balance…', '正在测量中性白平衡…') });
  try {
    const wb = side ? await host().pickNeutral(sid, x, y, side) : await host().pickNeutral(sid, x, y);
    if (!current()) return;
    if (!Number.isFinite(wb.temperature_k) || !Number.isFinite(wb.tint)
      || wb.temperature_k < 2000 || wb.temperature_k > 50000 || Math.abs(wb.tint) > 150)
      throw new Error(tz('The neutral measurement is outside the supported white balance range.', '中性区域测量超出了白平衡支持范围。'));
    setTool('select');
    lastUndoAt = 0;
    setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperatureAsShot:false,tintAsShot:false,temperature: wb.temperature_k, tint: wb.tint }));
  } catch (e) {
    if (current()) noteError(tz('Neutral white balance', '中性白平衡'), e);
  }
}

async function develop(path: string, gen: number) {
  const epoch = engineEpoch;
  if (get().hostState.phase !== 'ready') {
    set({ status: tz('Waiting for the engine…', '正在等待引擎…') });
    return;
  }
  set({ developing: true, lastError: null });
  try {
    const t0 = performance.now();
    if (openTrace?.generation !== gen || openTrace.path !== path)
      openTrace = { generation: gen, path, origin: 'develop', started: t0 };
    openTrace.developStarted = t0;
    // Also covers a frame selected before the catalog loaded, and host
    // restarts. Repair old sidecars before the very first open payload.
    const sidecar = filmStageSidecar(get().sidecar);
    if (sidecar !== get().sidecar) {
      set({ sidecar });
      scheduleSave();
    }
    const params = get().sidecar.params;
    const openingPair = get().pair ? pairSnapshotFor(get().pair!, params) : null;
    const decode = decodeWire(get().sidecar.decode, isRawPath(path));
    const openStarted = performance.now();
    let r;
    try {
      if (openingPair) {
        if (!get().hello?.methods?.includes('open_pair')) throw new Error(tz('This engine does not support half-frame pairs.', '此引擎不支持半格拼接。'));
        r = await host().openPair(path, wireParams(params), openingPair);
      } else r = await host().open(path, wireParams(params), decode);
    } catch (e) {
      // A host without R2 refuses the decode key: open with the camera's own.
      if (!(decode && e instanceof HostCallError && e.code === 'unsupported') || decode.raw_tone) throw e;
      r = await host().open(path, wireParams(params));
    }
    if (epoch !== engineEpoch) return;
    if (gen !== openGen) {
      await host().close(r.session).catch(() => {});
      return;
    }
    sentParams = params;
    sentPair = openingPair ? JSON.stringify(pairWithMeterReadings(openingPair, openingPair, r.pair_info, params.autoExposureMethod)) : null;
    if (openingPair) adoptPairMeterReadings(openingPair, r.pair_info, params.autoExposureMethod);
    sentDecode = JSON.stringify(decode);
    set({ engineSession: r.session, nativeSize: { width: r.width, height: r.height }, metadata: r.metadata, pairInfo: r.pair_info ?? null, frameKind: r.kind ?? (isRawPath(path) ? 'raw' : null) });
    if (openingPair) notePairExposure(get());
    if (openTrace?.generation === gen) {
      openTrace.session = r.session;
      openTrace.openCallMs = elapsed(openStarted);
    }
    noteAsShot();
    // A slider edit may settle before open returns and before a session exists.
    // The first native pixels still belong to open's captured decode recipe.
    if (hostRedecodes(get().hello?.methods) && JSON.stringify(decodeWire(get().sidecar.decode, isRawPath(path))) !== sentDecode) scheduleRedecode();
    resolveCurrentFilmEdge();
    platform().log(
      'info',
      `session: open ${JSON.stringify({ call_ms: elapsed(openStarted), develop_ms: elapsed(t0),
        host_decode_ms: r.timings_ms?.decode, host_upload_ms: r.timings_ms?.open, raw: r.timings_ms?.raw,
        queue_transport_ms: r.timings_ms?.decode !== undefined && r.timings_ms?.open !== undefined
          ? Math.max(0, Math.round((elapsed(openStarted) - r.timings_ms.decode - r.timings_ms.open) * 10) / 10) : null,
        original_thumbnail_ms: openTrace?.originalMs ?? null,
        core: get().hello?.capabilities?.backend?.render_core })}`,
    );
    recomputeFilmFormat();
    // `recomputeFilmFormat` may have queued a render already.
    if (!inFlight) await requestPrint();
    if (gen !== openGen) return;
    void refreshOriginal();
    const sc = get().sidecar;
    if (sc.state === 'unprocessed') {
      set({ sidecar: { ...sc, state: 'processed' } });
      scheduleSave();
    }
  } catch (e) {
    if (gen === openGen) noteError(tz(`Opening ${baseName(path)}`, `打开 ${baseName(path)}`), e);
  } finally {
    if (gen === openGen) set({ developing: false });
  }
}

/** Process: auto-exposure and the enlarger's filter pack for this paper. */
export async function solveNow() {
  const s = get();
  if (!s.engineSession || s.developing || decodeWorkPending()) return;
  set({ developing: true, status: tz('Solving…', '正在配光…') });
  try {
    await host().solve(s.engineSession, 'both');
    // The pack is the engine's now; the user's shifts return to neutral.
    sentParams = null;
    setParams((p) => ({ ...p, yFilterShift: 0, mFilterShift: 0 }));
    void requestPrint();
    set({ status: tz('Solved.', '配光完成。') });
  } catch (e) {
    noteError(tz('Process', '配光'), e);
  } finally {
    set({ developing: false });
  }
}

export function resetParams() {
  const s = get();
  if (s.batchExporting || !s.selection) return;
  const defaults = newSidecar();
  lastUndoAt = 0;
  pushUndo();
  // One undo entry for the full capture setup; crop and Post-Dev stay put.
  restore({ ...s.sidecar, filmStrength:defaults.filmStrength, pair: s.pair, params: defaults.params, decode: defaults.decode, placementNeedsFit: false });
  recomputeFilmFormat();
}
export function resetAdjustments() {
  setAdjustments(() => ({ ...ADJUSTMENTS_DEFAULT }));
}
export function resetCrop() {
  setGeometry(() => GEOMETRY_DEFAULT);
}

// ---------------------------------------------------------------- clipboard

export function copySettings() {
  const s = get();
  if (!s.selection || !s.clipboardGroups.length) return;
  set({
    clipboard: { groups: s.clipboardGroups, settings: s.sidecar, sourceName: baseName(s.selection) },
    status: tz(`Copied ${s.clipboardGroups.length} groups from ${baseName(s.selection)}.`, `已从 ${baseName(s.selection)} 拷贝 ${s.clipboardGroups.length} 组设置。`),
  });
}

async function pasteOffline(clip: SettingsClip, path: string): Promise<boolean> {
  const raw = await photoEdits.load(path);
  const target = raw ? decodeSidecar(raw) : newSidecar();
  const applied = applyClip(clip, target);
  const next = filmStageSidecar(applied);
  if (!clipChanges(clip, target) && next === applied) return false;
  // decodeSidecar intentionally strips the UI journal. Preserve the target's
  // own snapshots and append its pre-paste settings, just as the editor does.
  const pair = isPairPath(path) ? decodePair(await pairEdits.load(path)) : null;
  if (isPairPath(path) && !pair) throw new Error(tz('Invalid pair recipe.', '半格拼接文件无效。'));
  const prior = historyEntry(target, pair);
  const journal = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).spektraHistory : undefined;
  const history = decodeHistoryDocument(journal, prior);
  const undo = [...history.undo, historyEntry(target, pair, history.historyLabel)];
  const updated = { ...encodeSidecar({ ...next, state: next.state === 'processed' ? 'stale' : next.state }),
    spektraHistory: encodeEditHistory(historyEntry(next, pair), undo, [], { snapshots: history.editSnapshots }) };
  await photoEdits.save(path, updated);
  return true;
}

async function copyToOtherFrames(clip: SettingsClip, paths: string[], current: string) {
  let written = 0, failed = 0, first = '';
  for (const path of paths) {
    if (path === current) continue;
    try {
      if (await pasteOffline(clip, path)) written++;
    } catch (error) {
      failed++;
      first ||= baseName(path);
      platform().log('error', `Copy settings ${baseName(path)}: ${String(error)}`);
    }
  }
  return { written, failed, first };
}

function partialCopyStatus(written: number, failed: number, first: string) {
  return tz(`Updated ${written} frames. Skipped ${failed}, including ${first}.`,
    `已更新 ${written} 张，跳过 ${failed} 张。首张失败文件为 ${first}。`);
}

export async function pasteSettings() {
  const s = get();
  const clip = s.clipboard;
  if (!clip || !s.selection || s.batchExporting) return;
  const targets = s.picked.length ? s.picked : [s.selection];
  const result = await copyToOtherFrames(clip, targets, s.selection);
  let written = result.written;
  if (get().selection !== s.selection || get().batchExporting) return;
  const applied = applyClip(clip, get().sidecar);
  const next = filmStageSidecar(applied);
  if (targets.includes(s.selection) && (clipChanges(clip, get().sidecar) || next !== applied)) {
    // Commit the target's intent and decode atomically before any render/probe.
    // Copying only white balance or a pending fit must still save and undo.
    lastUndoAt = 0;
    pushUndo();
    const decodeMoved = !jsonEqual(next.decode, get().sidecar.decode);
    set({ sidecar: { ...next, state: next.state === 'processed' ? 'stale' : next.state } });
    scheduleSave();
    if (decodeMoved && !get().pair) scheduleRedecode();
    else void requestPrint();
    written++;
  }
  set({
    status: result.failed ? partialCopyStatus(written, result.failed, result.first) :
      written === 0
        ? tz('Nothing to paste — the frames already have these settings.', '无需粘贴——这些照片已经是这些设置。')
        : tz(`Pasted ${clip.groups.length} groups onto ${written} frames.`, `已将 ${clip.groups.length} 组设置粘贴到 ${written} 张照片。`),
  });
}

export async function syncSettings() {
  const s = get();
  if (s.batchExporting || !s.selection) return;
  const clip = { groups: s.clipboardGroups, settings: s.sidecar, sourceName: baseName(s.selection) };
  const { written, failed, first } = await copyToOtherFrames(clip, s.picked, s.selection);
  set({ status: failed ? partialCopyStatus(written, failed, first) : tz(`Synced to ${written} frames.`, `已同步到 ${written} 张照片。`) });
}

// --------------------------------------------------------------------- view

export { ZOOM_STEPS } from '../canvas/zoom';

export function setView(v: Partial<ViewState>) {
  const state=get(),before=viewLongEdge(state),next={...state.view,...v};
  if(Object.keys(v).every(k=>next[k as keyof ViewState]===state.view[k as keyof ViewState]))return;
  set({view:next});
  // The GPU immediately redraws existing pixels. Detail readback/upload waits
  // for the gesture to stop, rather than competing with every wheel event.
  const pending=viewDetailTimer!==null;
  if(viewDetailTimer){clearTimeout(viewDetailTimer);viewDetailTimer=null;}
  if((hostViews()||state.hello?.methods?.includes('render_source'))&&!state.batchExporting&&(pending||before!==viewLongEdge(get()))){
    const sid=state.engineSession,path=state.selection;
    viewDetailTimer=setTimeout(()=>{viewDetailTimer=null;if(get().engineSession!==sid||get().selection!==path||get().batchExporting)return;
      if(hostViews())void requestPrint();void refreshOriginal();
    },220);
  }
}
export function zoomToFit() {
  setView({ fit: true, cx: 0.5, cy: 0.5 });
}
export function zoomTo(zoom: number) {
  setView({ fit: false, zoom: clampZoom(zoom, currentFitZoom) });
}
/** `fitZoom` is the zoom the fit currently implies (the canvas knows it). */
export function zoomStep(dir: 1 | -1, fitZoom: number) {
  const cur = get().view.fit ? fitZoom : get().view.zoom;
  const next = steppedZoom(cur, dir, fitZoom);
  if (next !== cur) setView({ fit: false, zoom: next });
}
export let currentFitZoom = 1;
export function noteCanvasPx(width: number, height: number) {
  const c = get().canvasPx;
  if (c.width !== width || c.height !== height) {
    const before = viewLongEdge(get());
    set({ canvasPx: { width, height } });
    if (hostViews() && before !== viewLongEdge(get()) && !get().batchExporting) void requestPrint();
    void refreshOriginal();
  }
}
export function noteFitZoom(z: number) {
  currentFitZoom = z;
  if (Math.abs(get().fitZoom - z) > 1e-4) set({ fitZoom: z });
}

export function setTool(tool: Tool) {
  if(tool==='crop'&&get().rawEditing)setParametersStage('preDev');
  if (tool === 'crop' && get().pair) { togglePairPlacing(); return; }
  if (tool === 'select' && get().pairPlacing) { togglePairPlacing(); return; }
  const previous = get().tool;
  if (previous === 'neutral' && tool !== 'neutral') {
    neutralPickGeneration++;
    neutralPairSide = null;
    if (neutralPreviousOriginal !== null) set({ showingOriginal: neutralPreviousOriginal });
    neutralPreviousOriginal = null;
  }
  set({ tool });
  if (tool === 'crop') void refreshOriginal();
  if (previous !== tool && (previous === 'crop' || tool === 'crop') && hostViews() && !get().batchExporting) void requestPrint();
}
let rawViewReturn: {path:string|null;view:ViewState;showingOriginal:boolean;comparing:boolean}|null=null;
/** Selecting a material explicitly asks to see the developed result. */
export function showDevelopedView(){
  if(get().batchExporting)return;
  if(get().rawEditing)setParametersStage('preDev');
  set({showingOriginal:false});
}
/** A view choice only: the RAW page bypasses film display, never the saved film recipe. */
export function setParametersStage(stage:'raw'|'preDev'|'postDev') {
  const s=get();if(s.batchExporting)return;
  if(stage==='raw'&&(!s.selection||s.pair||!isRawPath(s.selection)||(s.hello&&!s.hello.methods?.includes('render_source')))){
    if(s.selection&&settingsStore.getState().parametersTab==='raw')settingsStore.getState().set('parametersTab','preDev');
    return;
  }
  if(settingsStore.getState().parametersTab!==stage)settingsStore.getState().set('parametersTab',stage);
  if(stage==='raw'&&!s.rawEditing){
    rawViewReturn={path:s.selection,view:s.view,showingOriginal:s.showingOriginal,comparing:s.comparing};
    wantedGen++;cancelFullRefinement();if(fullTimer){clearTimeout(fullTimer);fullTimer=null;}
    set({rawEditing:true,showingOriginal:true,comparing:false,tool:'select',pairPlacing:false,view:{...s.view,fit:true,cx:.5,cy:.5},badge:null});
    void refreshOriginal();
  }else if(stage!=='raw'&&s.rawEditing){
    cancelRawRefinement();
    const before=rawViewReturn?.path===s.selection?rawViewReturn:null;rawViewReturn=null;
    const compareAllowed=!sourceGeometryFor(s.sidecar.params,s.sidecar.geometry,s.gate,s.sidecar.noFilm);
    set({rawEditing:false,showingOriginal:compareAllowed&&(before?.showingOriginal??false),comparing:compareAllowed&&(before?.comparing??false),tool:'select',view:before?.view??{...s.view,fit:true,cx:.5,cy:.5}});
    void requestPrint();
  }
}
export function setOriginal(on: boolean) {
  if(get().rawEditing)return;
  if (on && sourceGeometryFor(get().sidecar.params, get().sidecar.geometry, get().gate, get().sidecar.noFilm)) return;
  set({ showingOriginal: on });
  if (on) void refreshOriginal();
}
export function toggleCompare() {
  if(get().rawEditing)return;
  if (sourceGeometryFor(get().sidecar.params, get().sidecar.geometry, get().gate, get().sidecar.noFilm)) return;
  set({ comparing: !get().comparing });
  if (get().comparing) void refreshOriginal();
}
export function setComparePosition(p: number) {
  const v = clamp(p, 0, 1);
  if (v !== get().comparePosition) set({ comparePosition: v });
}

export function setPages(p: Partial<Pick<SessionState, 'exportOpen' | 'settingsOpen' | 'aboutOpen' | 'batchExporting' | 'clipboardGroups'>>) {
  if (p.exportOpen && !pairComplete()) { set({ status: tz('Fill both frames before exporting this pair.', '请先在两格中都放入照片，再导出拼接。') }); return; }
  set(p);
  if (get().batchExporting || get().exportOpen) foregroundWork(); else resumePreviewsWhenIdle();
}
export function setStatus(status: string) {
  set({ status });
}

// --------------------------------------------------------------------- boot

let lastReadyHello: unknown = null;

/** Invalidate runtime ownership, preserving the photograph and its edits. */
function invalidateEngineWork() {
  // The old process is already stopping. Retire its token without sending a
  // delayed cancel through a connection that may now own the new process.
  if (activeFullRender) activeFullRender.cancelRequested = true;
  activeFullRender = null;
  clearParameterInteractions();
  engineEpoch++; openGen++; wantedGen++; originalGeneration++; neutralPickGeneration++; autoAdjustToken++;
  cameraReferenceSerial++;
  if (fullTimer) clearTimeout(fullTimer); fullTimer = null;
  if (viewDetailTimer) clearTimeout(viewDetailTimer); viewDetailTimer = null;
  if (decodeTimer) clearTimeout(decodeTimer); decodeTimer = null;
  if (pairTimer) clearTimeout(pairTimer); pairTimer = null;
  cancelRawRefinement(); clearLatitude();
  pendingDecodePreview = null; temporaryDecodeSession = null;
  delete pendingDisplayWrites.print; delete pendingDisplayWrites.original;
  inFlight = false; originalInFlight = false; decodeInFlight = false;
  activeOriginalRequest = null; originalCanonicalWanted = false; lastOriginalKey = null;
  sentParams = null; sentPair = null; sentDecode = null; liveDisplayKey = null;
  set({ engineSession: null, redecoding: false, developing: false, autoAdjusting: false, cameraExposureReference: EMPTY_CAMERA_REFERENCE, rawAuto: { mode: null, busy: false, message: '' } });
}

function takeHostState(st: HostState) {
  thumbs.setHostReady?.(st.phase === 'ready' && st.hello.backend?.available !== false);
  // The host answers but its engine could not start (no Vulkan device): the
  // files still list and thumbnail, nothing develops. Shown as a failure with
  // the host's own words.
  if (st.phase === 'ready' && st.hello.backend?.available === false) {
    invalidateEngineWork(); lastReadyHello = null;
    set({
      hello: st.hello,
      hostState: { phase: 'failed', reason: st.hello.backend.error || tz('The engine has no GPU device to render on.', '引擎没有可用于渲染的 GPU 设备。'), detail: st.hello.build_info },
    });
    return;
  }
  set({ hostState: st });
  if (st.phase === 'ready') {
    const unsupported = (st.hello.capabilities?.backend?.unsupported_features as string[] | undefined) ?? [];
    set({
      hello: st.hello,
      unsupported,
      ...(!get().selection ? { status: '' } : {}),
      gate: featureGate(unsupported, settingsStore.getState().diBlueCompensation, st.hello.view_options?.includes('no_film') ?? false, st.hello.capabilities?.backend?.experimental_features, st.hello.capabilities?.backend?.paper_development === true, st.hello.capabilities?.backend?.upstream_20261122 === true),
    });
    queueImportPreviews();
    // A new host (first start or a restart): re-open the frame from its sidecar.
    if (lastReadyHello !== st.hello) {
      invalidateEngineWork();
      lastReadyHello = st.hello;
      const sel = get().selection;
      if (sel) {
        const gen = ++openGen;
        void develop(sel, gen);
      }
    }
  } else if (st.phase === 'restarting' || st.phase === 'failed') {
    invalidateEngineWork(); lastReadyHello = null;
    set({ engineSession: null, status: st.phase === 'failed' ? st.reason : tz('Restarting the engine…', '正在重启引擎…') });
    sentParams = null;
  }
}

export async function boot() {
  thumbs.setHostReady?.(false);
  let openingReady = false;
  let startupOpen: string[] | null = null;
  // Subscribe before catalog/host awaits so early OS-open events are retained,
  // but interpret their sidecars only once the catalog is known.
  platform().onOpenPaths((paths) => {
    if (!openingReady) startupOpen = paths;
    else void openPaths(paths);
  });
  // Stage drops as soon as the window starts, even while the engine connects.
  platform().onDrop((paths) => { if (!get().batchExporting) void requestDropImport(paths); });
  // Polarity must be known before a ready notification opens a sidecar.
  // An empty, still-loading catalog is not evidence that a film is negative.
  set({ catalog: await loadCatalog() });
  let stateEvents = 0;
  host().onState((st) => {
    stateEvents++;
    takeHostState(st);
  });
  try {
    const initial = await host().state();
    // Events delivered while this request was in flight are newer than its
    // snapshot. A late "starting" reply must never undo a ready notification.
    if (stateEvents === 0) takeHostState(initial);
    platform().log('info', `session: startup host state ${get().hostState.phase}`);
  } catch (error) {
    const reason = `${tz('Could not connect to the engine', '无法连接引擎')}: ${String(error)}`;
    if (stateEvents === 0) takeHostState({ phase: 'failed', reason });
    platform().log('error', reason);
  }
  openingReady = true;
  const launch = await platform().takeLaunchPaths();
  const paths = startupOpen ?? launch;
  if (paths.length) await openPaths(paths);
  window.addEventListener('beforeunload', () => void flushSave());
  if (platform().kind === 'tauri' && !agentPollTimer) {
    void pollAgentChanges();
    agentPollTimer = setInterval(() => void pollAgentChanges(), 2000);
    window.addEventListener('focus', () => void pollAgentChanges());
  }
}

/** For tests and the export run. */
export function _internals() {
  return { get, set };
}

/** Upstream menu actions use the native view path and its cache invalidation. */
export const pickFilmStock = selectFilmStock;
export const noFilmShown = (s: Pick<SessionState, 'sidecar' | 'pair'>) => s.sidecar.noFilm && !s.pair;
export function setNoFilm(on: boolean) { if (get().sidecar.noFilm !== on) toggleNoFilm(); }
export function resetFilmStock() {
  if (get().batchExporting) return;
  lastUndoAt = 0;
  setParams((p) => ({ ...p, filmStock: 'kodak_portra_400' }));
}
