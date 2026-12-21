// A separate bounded preview queue; no editor mutation or persistent images.
import { host, displayImage, type RgbaImage } from '../host/client';
import { stylePreviewKey, applyStyle, type StylePreset } from '@shared/styles';
import { fullDelta, normalizeStockPair } from '@shared/params';
import { resolveFilmEdgeParams, canvasGeometryFor, sourceGeometryFor } from '@shared/filmEdge';
import { GEOMETRY_DEFAULT } from '@shared/geometry';
import type { ImageInfo } from '@shared/protocol';
import { sessionStore, stockPreviewBusy, stockPreviewSettings, type SessionState } from './session';
import { peekDisplayCache, rememberStockImage, stockCacheGeneration } from './displayCache';
import type { Sidecar } from '@shared/sidecar';
import { renderSeed } from '../host/renderSeed';
let sequence = 0;
type Kind = 'style' | 'stock';
interface Task { kind: Kind; run(): Promise<void> }
const tasks: Task[] = [];
let active = false, idleTimer: ReturnType<typeof setTimeout> | undefined;
function pump() {
  if (active) return;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = undefined;
  if (tasks[0]?.kind === 'stock' && stockPreviewBusy()) {
    idleTimer = setTimeout(pump, 200);
    return;
  }
  const task = tasks.shift(); if (!task) return;
  active = true; void task.run().finally(() => { active = false; pump(); });
}
export function requestStylePreview(style: StylePreset, signal: AbortSignal): Promise<RgbaImage> {
  const state = sessionStore.getState(), file = state.frames.find(f => f.path === state.selection);
  const next = applyStyle(style, state.sidecar);
  const key = stylePreviewKey({ source: file, sidecar: state.sidecar, display: state.displaySpace }, style);
  return enqueuePreview(next, style.groups.includes('materials') ? false : next.noFilm, 'style', signal, now =>
    stylePreviewKey({ source: now.frames.find(f => f.path === now.selection), sidecar: now.sidecar, display: now.displaySpace }, style) !== key);
}

// Zustand replaces edited objects. Reference ids avoid serializing the same
// masks, imported LUTs and watermarks once for every visible material.
const refs = new WeakMap<object, number>();
let nextId = 0;
function ref(value: object | null | undefined) {
  if (!value) return 0;
  if (!refs.has(value)) refs.set(value, ++nextId);
  return refs.get(value);
}
export function stockPreviewKey(s: SessionState) {
  const sc = s.sidecar;
  return JSON.stringify([s.engineSession, s.selection, s.displaySpace, ref(s.hello), ref(s.catalog), ref(s.metadata), ref(s.nativeSize),
    ref(s.gate), ref(sc.params), ref(sc.decode), ref(sc.adjustments), ref(sc.geometry), ref(sc.heldCrop), sc.filmStrength]);
}
export function stockPreviewsAvailable(s: SessionState) {
  return !!s.engineSession && !!s.selection && !s.pair && !s.batchExporting && !s.exportOpen &&
    !s.redecoding && !s.rawDraftPending && !s.developing && !s.decodeError && !!s.hello?.methods?.includes('render_style_preview');
}
export async function requestStockPreview(id: string, signal: AbortSignal, edge: 96 | 192 = 96) {
  const s = sessionStore.getState();
  if (!stockPreviewsAvailable(s) || signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  const source = stockPreviewKey(s), key = 'stock:' + edge + ':' + source + ':' + id;
  const cached = peekDisplayCache(key);
  if (cached) return cached;
  const next = stockPreviewSettings(id);
  if (!next) throw new Error('Incompatible material');
  const epoch = stockCacheGeneration();
  const result = await enqueuePreview(next, false, 'stock', signal,
    now => !stockPreviewsAvailable(now) || stockPreviewKey(now) !== source || stockCacheGeneration() !== epoch, edge);
  rememberStockImage(key, result, epoch);
  return result;
}

function enqueuePreview(next: Sidecar, noFilm: boolean, kind: Kind, signal: AbortSignal,
                        obsolete: (now: SessionState) => boolean, edge = 320): Promise<RgbaImage> {
  const state = sessionStore.getState(), generation = ++sequence;
  if (!state.engineSession || state.pair || state.batchExporting || state.exportOpen || state.developing || state.redecoding ||
      !state.hello?.methods?.includes('render_style_preview')) return Promise.reject(new Error('Preview unavailable'));
  return new Promise((resolve, reject) => {
    const stale = () => {
      const now = sessionStore.getState();
      return signal.aborted || now.batchExporting || now.exportOpen || now.engineSession !== state.engineSession ||
        now.selection !== state.selection || now.redecoding || obsolete(now);
    };
    const remove = () => {
      const index = tasks.indexOf(task);
      if (index >= 0) tasks.splice(index, 1);
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    const task: Task = { kind, async run() {
      signal.removeEventListener('abort', remove);
      const progressId = `style-${generation}`;
      const abort = () => { void host().cancel(state.engineSession!, progressId).catch(() => {}); };
      try {
        if (stale()) throw new DOMException('Cancelled', 'AbortError');
        signal.addEventListener('abort', abort, { once: true });
        const params = resolveFilmEdgeParams(normalizeStockPair(next.params, state.catalog), next.geometry, state.metadata, state.catalog, state.nativeSize);
        const reply = await host().transport.request('render_style_preview', {
          session: state.engineSession, ...(state.selection?{stochastic_seed:renderSeed(state.selection)}:{}), params: fullDelta(params, state.gate, state.catalog), adjustments: next.adjustments,
          geometry: canvasGeometryFor(params, next.geometry, state.gate, noFilm), source_geometry: sourceGeometryFor(params, next.geometry, state.gate, noFilm) ?? GEOMETRY_DEFAULT,
          no_film: noFilm, film_strength: next.filmStrength, long_edge: edge, display: state.displaySpace, generation, progress_id: progressId,
        }, { timeoutMs: 180_000 });
        if (stale()) throw new DOMException('Cancelled', 'AbortError');
        if (reply.result.generation !== generation) throw new Error('Preview generation mismatch');
        resolve(displayImage(reply.result.image as ImageInfo, reply.payload));
      } catch (e) { reject(e); }
      finally { signal.removeEventListener('abort', abort); }
    } };
    if (signal.aborted) { remove(); return; }
    signal.addEventListener('abort', remove, { once: true });
    const firstStock = kind === 'style' ? tasks.findIndex(t => t.kind === 'stock') : -1;
    if (firstStock < 0) tasks.push(task);
    else tasks.splice(firstStock, 0, task);
    pump();
  });
}
