import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSidecar, encodeSidecar, decodeSidecar, portableRecipe } from '@shared/sidecar';
import { ALL_FEATURES, fullDelta } from '@shared/params';
import { applyClip } from '@shared/clipboard';
import { historyEntry, encodeEditHistory, decodeEditHistory } from '@shared/editHistory';
import type { HelloResult, HostState } from '@shared/protocol';
import type * as StocksModule from '@shared/stocks';
import type * as Session from './session';

const fake = vi.hoisted(() => ({ reference: vi.fn(), params: vi.fn(async () => ({})), save: vi.fn(async () => ''),
  render: vi.fn(async (_session?: string, _tier?: string) => ({ width: 6, height: 4, data: new Uint8Array(96), colorSpace: 'sRGB', tier: 'live', ms: 1 })),
  onState: null as ((s: HostState) => void) | null }));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({
  cameraExposureReference: fake.reference, setParams: fake.params,
  state: async () => ({ phase: 'starting' }), onState: (callback: (s: HostState) => void) => { fake.onState = callback; return () => {}; },
  render: fake.render,
}) }));
vi.mock('@shared/stocks', async original => { const actual = await original<typeof StocksModule>(); return { ...actual, loadCatalog: async () => actual.EMPTY_CATALOG }; });
vi.mock('../platform', () => ({ platform: () => ({ log: vi.fn(), sidecarSave: fake.save,
  onOpenPaths: vi.fn(), onDrop: vi.fn(), takeLaunchPaths: async () => [] }),
  baseName: (p: string) => p, dirName: () => '/owned' }));
let session: typeof Session;
const state = () => session.sessionStore.getState();
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules(); vi.clearAllMocks();
  vi.spyOn(performance, 'now').mockReturnValue(10000);
  fake.onState = null;
  fake.save.mockReset().mockResolvedValue('');
  fake.reference.mockReset().mockResolvedValue({ available: true, ev: 1.25, source: 'embedded-jpeg', source_key: 'owned-a-decode0', sample_count: 1600, spread_ev: .08 });
  session = await import('./session');
  const hello = { methods: ['camera_exposure_reference'] } as HelloResult;
  const sidecar = structuredClone(newSidecar()); sidecar.params.exposureCompensationEV = .4;
  session.sessionStore.setState({ engineSession: 'one', selection: '/owned/a.NEF', frameKind: 'raw', hello,
    hostState: { phase: 'ready', hello }, gate: ALL_FEATURES, nativeSize: { width: 6, height: 4 },
    frames: [{ path: '/owned/a.NEF', name: 'a.NEF', size: 100, mtime_ms: 2 }], sidecar });
  await session.requestPrint();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('applies the camera reference once to the meter baseline while preserving film compensation and RAW edits', async () => {
  const before = structuredClone(state().sidecar);
  expect(await session.matchCameraExposureReference()).toBe(true);
  expect(state().sidecar.params).toEqual({ ...before.params, autoExposure: false, exposureBaselineEV: 1.25 });
  expect(state().sidecar.decode).toEqual(before.decode);
  expect(state().sidecar.adjustments).toEqual(before.adjustments);
  expect(fake.reference).toHaveBeenCalledExactlyOnceWith('one');
  const wire = fullDelta(state().sidecar.params, ALL_FEATURES);
  expect(wire).toMatchObject({ auto_exposure: false, exposure_baseline_ev: 1.25, exposure_compensation_ev: .4 });
  expect(Object.keys(wire)).not.toContain('camera_exposure_reference');
  expect(state().sidecar.cameraExposure).toMatchObject({ mode: 'camera-preview', reference: { sourcePath: '/owned/a.NEF', sourceKey: 'owned-a-decode0', ev: 1.25 } });
});

it('persists provenance, restores it through undo/redo and freezes portable numeric exposure without source identity', async () => {
  const before = structuredClone(state().sidecar);
  await session.matchCameraExposureReference();
  const applied = structuredClone(state().sidecar), saved = decodeSidecar(encodeSidecar(applied));
  expect(saved.cameraExposure).toEqual(applied.cameraExposure);
  const head = historyEntry(applied, null), old = historyEntry(before, null);
  expect(decodeEditHistory(encodeEditHistory(head, [old], []), head).undo).toEqual([old]);
  session.undo(); expect(state().sidecar.params).toEqual(before.params); expect(state().sidecar.cameraExposure).toBeUndefined();
  session.redo(); expect(state().sidecar.cameraExposure).toEqual(applied.cameraExposure);
  const portable = portableRecipe(saved);
  expect(portable).not.toHaveProperty('cameraExposure');
  expect(portable.params).toMatchObject({ autoExposure: false, exposureBaselineEV: 1.25, exposureCompensationEV: .4 });
  const target = structuredClone(applied);
  const pasted = applyClip({ groups: ['exposure'], settings: saved, sourceName: 'a.NEF' }, target);
  expect(pasted.cameraExposure?.reference).toBeUndefined();
  expect(pasted.params.exposureBaselineEV).toBe(1.25);
});

it.each([false, NaN, Infinity, 65])('never substitutes fabricated brightness for an unavailable or invalid camera result (%s)', async value => {
  fake.reference.mockResolvedValue(value === false ? { available: false, source: 'none', source_key: 'no-preview', reason: 'No embedded JPEG' }
    : { available: true, source: 'embedded-jpeg', source_key: 'invalid', ev: value });
  const before = structuredClone(state().sidecar);
  expect(await session.matchCameraExposureReference()).toBe(false);
  expect(state().sidecar).toEqual(before); expect(state().undo).toHaveLength(0);
});

it.each(['selection', 'decode', 'edit', 'batch', 'session'] as const)('rejects a late reference after %s changes', async change => {
  let resolve!: (value: unknown) => void;
  fake.reference.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const pending = session.matchCameraExposureReference();
  if (change === 'selection') session.sessionStore.setState({ selection: '/owned/b.NEF' });
  if (change === 'session') session.sessionStore.setState({ engineSession: 'two' });
  if (change === 'batch') session.sessionStore.setState({ batchExporting: true });
  if (change === 'edit') session.setCameraExposureCompensation(1);
  if (change === 'decode') session.sessionStore.setState({ sidecar: { ...state().sidecar, decode: { ...state().sidecar.decode, whiteBalance: 'Custom', temperature: 4200 } } });
  const current = structuredClone(state().sidecar);
  resolve({ available: true, source: 'embedded-jpeg', source_key: 'old-a', ev: 4 });
  expect(await pending).toBe(false); expect(state().sidecar).toEqual(current);
});

it('rejects a reference as soon as a new selection begins, while the old photo is still awaiting its save', async () => {
  let resolveReference!: (value: unknown) => void, rejectSave!: (reason: Error) => void;
  fake.reference.mockImplementationOnce(() => new Promise(resolve => { resolveReference = resolve; }));
  fake.save.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { rejectSave = reject; }));
  const pending = session.matchCameraExposureReference(), selecting = session.select('/owned/b.NEF');
  await vi.advanceTimersByTimeAsync(0);
  expect(fake.save).toHaveBeenCalledOnce();
  expect(state().selection).toBe('/owned/a.NEF'); expect(state().engineSession).toBe('one');
  resolveReference({ available: true, source: 'embedded-jpeg', source_key: 'old-selection', ev: 4 });
  try {
    expect(await pending).toBe(false);
    expect(state().sidecar.params.exposureBaselineEV).toBe(0);
  } finally {
    // End the staged selection at its save boundary; this fixture never reads
    // another real file or invokes a new decode.
    rejectSave(new Error('owned fixture ends selection at save')); await selecting;
  }
});

it('marks a saved reference stale when the decode or source identity changes without reapplying gain', async () => {
  await session.matchCameraExposureReference();
  const before = structuredClone(state().sidecar);
  expect(session.cameraExposureReferenceStatus().stale).toBe(false);
  session.sessionStore.setState({ sidecar: { ...before, decode: { ...before.decode, whiteBalance: 'Custom', temperature: 4200 } } });
  expect(session.cameraExposureReferenceStatus().stale).toBe(true);
  expect(state().sidecar.params).toEqual(before.params);
  session.sessionStore.setState({ sidecar: before, frames: [{ path: '/owned/a.NEF', name: 'a.NEF', size: 200, mtime_ms: 3 }] });
  expect(session.cameraExposureReferenceStatus().stale).toBe(true);
  expect(fake.reference).toHaveBeenCalledTimes(1);
});

it('does not reuse a saved measurement as a fresh one after reopening and supports manual, linear and automatic references', async () => {
  await session.matchCameraExposureReference();
  const saved = decodeSidecar(encodeSidecar(state().sidecar));
  session.sessionStore.setState({ sidecar: saved, engineSession: 'reopened' });
  expect(session.cameraExposureReferenceStatus()).toMatchObject({ active: true, stale: false, verified: false });
  expect(fake.reference).toHaveBeenCalledTimes(1);
  session.setCameraExposureTotal(2.4);
  expect(state().sidecar.params).toMatchObject({ autoExposure: false, exposureBaselineEV: 2, exposureCompensationEV: .4 });
  expect(state().sidecar.cameraExposure?.mode).toBe('custom');
  session.resetCameraExposure();
  expect(state().sidecar.cameraExposure?.mode).toBe('linear');
  expect(state().sidecar.params).toMatchObject({ autoExposure: false, exposureBaselineEV: 0, exposureCompensationEV: 0 });
  session.setCameraMetering('balanced');
  expect(state().sidecar.cameraExposure?.mode).toBe('meter');
  expect(state().sidecar.params.autoExposure).toBe(true);
});

it.each(['unavailable', 'idempotent'] as const)('resumes the background preview queue after an %s measurement with no render edit', async mode => {
  if (mode === 'idempotent') { await session.matchCameraExposureReference(); await vi.advanceTimersByTimeAsync(0); }
  else fake.reference.mockResolvedValueOnce({ available: false, source: 'none', source_key: 'missing', reason: 'Owned fixture refusal' });
  session.sessionStore.setState({ badge: 'full' });
  session.importPreviews.setForegroundBusy(false);
  const before = structuredClone(state().sidecar), undo = state().undo.length, calls = fake.reference.mock.calls.length;
  expect(session.cameraExposureReferenceReason()).toBeNull();
  await session.matchCameraExposureReference();
  expect(fake.reference).toHaveBeenCalledTimes(calls + 1);
  expect(session.importPreviews.getSnapshot().foregroundBusy).toBe(true);
  expect(state().sidecar).toEqual(before); expect(state().undo).toHaveLength(undo);
  await vi.advanceTimersByTimeAsync(1200);
  expect(session.importPreviews.getSnapshot().foregroundBusy).toBe(false);
});

it('restores pending full refinement after a refused reference', async () => {
  session.sessionStore.setState({ nativeSize: { width: 6000, height: 4000 }, badge: 'preview' });
  fake.reference.mockResolvedValueOnce({ available: false, source: 'none', source_key: 'missing', reason: 'Owned fixture refusal' });
  await session.matchCameraExposureReference();
  await vi.advanceTimersByTimeAsync(400);
  expect(fake.render.mock.calls.some(call => call[1] === 'full')).toBe(true);
  expect(state().badge).toBe('full');
});

it.each(['unavailable', 'exception'] as const)('shows the latest %s reason after a previously successful camera reference', async mode => {
  await session.matchCameraExposureReference(); await vi.advanceTimersByTimeAsync(0);
  const before = structuredClone(state().sidecar);
  if (mode === 'unavailable') fake.reference.mockResolvedValueOnce({ available: false, source: 'none', source_key: 'unavailable', reason: 'Owned fixture refusal' });
  else fake.reference.mockRejectedValueOnce(new Error('Owned reference failure'));
  expect(await session.matchCameraExposureReference()).toBe(false);
  expect(fake.reference).toHaveBeenCalledTimes(2);
  expect(state().sidecar).toEqual(before);
  expect(session.cameraExposureReferenceStatus().message).toContain(mode === 'unavailable' ? 'Owned fixture refusal' : 'Owned reference failure');
});

it('rejects an old host reply even if a restarted process reuses its session ID', async () => {
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  await session.boot();
  const hello = state().hello!;
  session.sessionStore.setState({ hostState: { phase: 'ready', hello } });
  let resolve!: (value: unknown) => void;
  fake.reference.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const before = structuredClone(state().sidecar), pending = session.matchCameraExposureReference();
  expect(fake.onState).not.toBeNull(); fake.onState!({ phase: 'restarting', reason: 'fixture restart', attempt: 1 });
  session.sessionStore.setState({ engineSession: 'one', hostState: { phase: 'ready', hello } });
  resolve({ available: true, source: 'embedded-jpeg', source_key: 'from-old-process', ev: 8 });
  expect(await pending).toBe(false); expect(state().sidecar).toEqual(before);
});

it.each(['pair', 'noFilm', 'unsupported', 'busy'] as const)('keeps the action gated for %s', async gate => {
  if (gate === 'pair') session.sessionStore.setState({ pair: { schemaVersion: 1, folder: '/owned', left: null, right: null, spacingMM: 1, onStrip: false, turned: false } });
  if (gate === 'noFilm') session.sessionStore.setState({ sidecar: { ...state().sidecar, noFilm: true } });
  if (gate === 'unsupported') session.sessionStore.setState({ hello: { ...state().hello!, methods: [] } });
  if (gate === 'busy') session.sessionStore.setState({ redecoding: true });
  expect(session.cameraExposureReferenceReason()).not.toBeNull();
  expect(await session.matchCameraExposureReference()).toBe(false);
  expect(fake.reference).not.toHaveBeenCalled();
});
