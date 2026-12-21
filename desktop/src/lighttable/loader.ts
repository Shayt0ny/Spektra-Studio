// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 shayt0ny
// Shared native snapshot/proof paths preserve masks, film edge and geometry;
// browsing never calls editor select/open, solve, sidecarSave or exportFrame.
import { host, type RgbaImage } from '../host/client';
import { type FileEntry, platform } from '../platform';
import { isPairPath } from '@shared/pair';
import type {Sidecar} from '@shared/sidecar';
import { isRawPath } from '@shared/whiteBalance';
import { cachedReviewDisplay, sessionStore } from '../state/session';
import { settingsStore } from '../state/settings';
import { captureExportFrames, renderProof, type ExportJob, type SelectedExportFrame } from '../export/exporter';
import { DEFAULT_RECIPES } from '../export/recipes';
import { imageData, preview8 } from '../canvas/colorSpace';
import type { ReviewImage } from './images';
import { tz } from '../i18n';
import { instantKind } from '@shared/instantPaper';
import { thumbs } from '../state/thumbs';
import {snapshotNewPhotoDefault} from '../state/styleLibrary';
import {applyNewPhotoDefault} from '../state/newPhotoDefaults';

function check(signal: AbortSignal) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }
async function bitmap(image: RgbaImage, kind: ReviewImage['kind'], edge: number, signal: AbortSignal, medium?: ReviewImage['medium']): Promise<ReviewImage> {
  check(signal);
  const ratio = Math.min(1, edge / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * ratio)), h = Math.max(1, Math.round(image.height * ratio));
  const pixels = imageData(preview8(image, w, h));
  const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d', { colorSpace: 'srgb' })!;
  ctx.putImageData(pixels, 0, 0);
  const result = canvas.transferToImageBitmap(); canvas.width = 1; canvas.height = 1;
  if (signal.aborted) { result.close(); check(signal); }
  return { bitmap: result, width: w, height: h, kind, ...(medium ? { medium } : {}) };
}

let nextSnapshot = 0;

/** Frozen at entry, including unsaved edits, while the editor stays mounted. */
export function reviewLoader() {
  const s = sessionStore.getState(), preferences = settingsStore.getState();
  const cacheOnly = s.batchExporting;
  const defaultStyle=cacheOnly?Promise.resolve(null):snapshotNewPhotoDefault();
  const selected: SelectedExportFrame | null = s.selection ? structuredClone({ path: s.selection, sidecar: s.sidecar,
    native: s.nativeSize ?? undefined, metadata: s.metadata, pair: s.pair, pairInfo: s.pairInfo }) : null;
  const catalog = s.catalog, gate = structuredClone(s.gate), methods = [...(s.hello?.methods ?? [])], frameOptions = s.hello?.frame_options;
  // One immutable loader per workspace. A unique token avoids serializing
  // masks and LUTs into every loupe and developed-preview cache key.
  const version = 'snapshot-' + (++nextSnapshot);
  // One sidecar read per photograph, shared by thumbnail/detail/loupe requests.
  const recipes = new Map<string, Promise<Sidecar>>();
  const recipe = (file: FileEntry) => {
    if (cacheOnly || sessionStore.getState().batchExporting) {
      if (file.path === selected?.path) return Promise.resolve(selected.sidecar);
      throw new Error(tz('Recipe reading is paused while exporting.', '导出期间暂停读取编辑配方。'));
    }
    let value = recipes.get(file.path);
    if (!value) { value = file.path === selected?.path ? Promise.resolve(selected.sidecar) : platform().sidecarLoad(file.path).then(async raw=>applyNewPhotoDefault(raw,isPairPath(file.path)?null:await defaultStyle).sidecar);recipes.set(file.path, value); }
    return value;
  };
  const cachedOnly = async (file: FileEntry, edge: number, signal: AbortSignal): Promise<ReviewImage> => {
    const entry = thumbs.peek(file.path);
    if (!entry) throw new Error(tz('Not cached yet. Available after export.', '尚未缓存，导出完成后可查看。'));
    // The existing immutable blob URL is already a rendered/camera thumbnail;
    // reading it cannot queue a native decode, recipe migration or proof.
    const response = await fetch(entry.url, { signal }), blob = await response.blob(); check(signal);
    const source = await createImageBitmap(blob);
    if (signal.aborted) { source.close(); check(signal); }
    const scale = Math.min(1, edge / Math.max(source.width, source.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
    const ctx = canvas.getContext('2d')!; ctx.drawImage(source, 0, 0, canvas.width, canvas.height); source.close();
    const image = canvas.transferToImageBitmap(), width = canvas.width, height = canvas.height; canvas.width = 1; canvas.height = 1;
    if (signal.aborted) { image.close(); check(signal); }
    return { bitmap: image, width, height, kind: entry.print ? 'developed' : 'camera', medium: entry.medium };
  };
  return { version, recipe, async load(file: FileEntry, edge: number, developed: boolean, signal: AbortSignal): Promise<ReviewImage> {
    check(signal);
    if (cacheOnly || sessionStore.getState().batchExporting) return cachedOnly(file, edge, signal);
    const saved = await recipe(file);
    check(signal);
    if (cacheOnly || sessionStore.getState().batchExporting) return cachedOnly(file, edge, signal);
    const medium = !saved.noFilm && instantKind(saved.params.filmStock) ? 'instant' as const : undefined;
    // Integral paper is always the complete developed object, including its
    // white frame and ink. Never substitute a translucent camera thumbnail.
    if (!developed && !medium && !isPairPath(file.path)) {
      // No fallback to a full RAW decode for contact sheets or film rolls.
      const raw = isRawPath(file.path);
      if (raw && !s.hello?.thumbnail_options?.includes('embedded-only'))
        throw new Error(tz('No fast camera preview. Open this photo in the editor.', '没有快速相机预览，请在编辑器中打开此照片。'));
      return bitmap(await host().thumbnail(file.path, edge, raw), 'camera', edge, signal);
    }
    if (!developed && !medium) throw new Error(tz('Pair recipe — choose Developed in single view.', '拼接配方，请在单张模式选择“显影效果”。'));
    check(signal);
    const cached = await cachedReviewDisplay(file.path, saved);
    check(signal);
    if (cached) return bitmap(cached, 'developed', edge, signal, medium);
    if (cacheOnly || sessionStore.getState().batchExporting) return cachedOnly(file, edge, signal);
    const frozen=file.path===selected?.path?selected:{path:file.path,sidecar:saved};
    const frames = await captureExportFrames([file.path], frozen, catalog, gate, preferences.recalculateEffectsAfterCrop, () => signal.aborted);
    check(signal);
    const prepared = frames[0];
    if (!prepared || 'error' in prepared) throw new Error(prepared && 'error' in prepared ? prepared.error : 'No review frame');
    let active: ExportJob | null = null;
    const abort = () => { if (active) void host().cancel(active.session, active.progressId).catch(() => {}); };
    signal.addEventListener('abort', abort, { once: true });
    try {
      const result = await renderProof({ ...DEFAULT_RECIPES[2]!, longEdge: 0 }, prepared.frame, catalog, methods, 'srgb', edge, 1,
        { frameOptions, cancelled: () => signal.aborted, active: (job) => { active = job; if (signal.aborted) abort(); } });
      check(signal);
      if (!result) throw new DOMException('Cancelled', 'AbortError');
      return await bitmap(result, 'developed', edge, signal, medium);
    } finally { signal.removeEventListener('abort', abort); }
  } };
}
