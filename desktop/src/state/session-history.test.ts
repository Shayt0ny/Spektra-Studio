import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSidecar, encodeSidecar } from '@shared/sidecar';
import { historyEntry, MAX_EDIT_SNAPSHOTS } from '@shared/editHistory';
import type { HelloResult } from '@shared/protocol';
import type * as Session from './session';

const fake = vi.hoisted(() => ({ save: vi.fn(), load: vi.fn(), open: vi.fn(), renderView: vi.fn(), frames: { print: null as unknown, original: null } }));
vi.mock('../platform', () => ({ platform: () => ({ sidecarLoad: fake.load, sidecarSave: fake.save, log: vi.fn(), setTitle: vi.fn() }), baseName: (p: string) => p, dirName: () => '/owned' }));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({ setParams: async () => ({}), renderView: fake.renderView,
  open: fake.open, close: async () => {}, thumbnail: async () => { throw new Error('No preview'); } }) }));
vi.mock('./frames', () => ({ frameImages: fake.frames, makeThumbFromPrint: async () => null, THUMB_EDGE: 320 }));
vi.mock('./displayCache', () => ({ displayCacheKey: async () => null, readDisplayCache: async () => null, writeDisplayCache: async () => true,
  forgetDisplayMemoryCache: vi.fn(), peekDisplayCache: () => null, setDisplayCacheForegroundBusy: vi.fn() }));
let session: typeof Session;
const state = () => session.sessionStore.getState();
const saved = () => { const s = structuredClone(newSidecar()); s.params.filmEdge.seeded = true; return s; };
const frame = (red: number) => ({ width: 2, height: 1, data: new Uint8Array([red, 80, 60, 255, red, 90, 70, 255]), tier: 'live', colorSpace: 'sRGB', ms: 1 });
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules(); vi.clearAllMocks(); vi.spyOn(performance, 'now').mockReturnValue(10000);
  fake.frames.print = null; fake.save.mockResolvedValue('saved'); fake.load.mockResolvedValue(encodeSidecar(saved()));
  fake.open.mockResolvedValue({ session: 'new', width: 2, height: 1, kind: 'png', metadata: {} }); fake.renderView.mockResolvedValue(frame(180));
  session = await import('./session'); const hello = { methods: ['render_view'] } as HelloResult;
  session.sessionStore.setState({ selection: '/owned/a.png', engineSession: 'one', sidecar: saved(), hello, hostState: { phase: 'ready', hello }, nativeSize: { width: 2, height: 1 } });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('history navigation and named snapshot actions', () => {
  it('applies an explicitly named state as one independent undo step and owns its copy', async () => {
    const next = historyEntry(structuredClone(state().sidecar), null); next.adjustments.exposure = 1;
    expect(session.applyEditSnapshot(next, 'Soft portrait')).toBe(true); next.adjustments.exposure = 9;
    expect(state().sidecar.adjustments.exposure).toBe(1); expect(state().undo).toHaveLength(1); expect(state().historyLabel).toBe('Soft portrait');
    session.undo(); expect(state().sidecar.adjustments.exposure).toBe(0); expect(state().redo[0]?.label).toBe('Soft portrait');
    session.redo(); expect(state().historyLabel).toBe('Soft portrait'); expect(state().sidecar.adjustments.exposure).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
  });
  it('jumps to an earlier state, retains future states and branches after the next edit', () => {
    for (const exposure of [.5, 1, 1.5]) { session.beginGesture(); session.setAdjustments(a => ({ ...a, exposure })); }
    expect(state().undo).toHaveLength(3); expect(session.jumpHistory(1)).toBe(true);
    expect(state().sidecar.adjustments.exposure).toBe(.5); expect(state().undo).toHaveLength(1); expect(state().redo).toHaveLength(2);
    expect(session.jumpHistory(3)).toBe(true); expect(state().sidecar.adjustments.exposure).toBe(1.5);
    session.jumpHistory(0); session.setAdjustments(a => ({ ...a, contrast: 10 }));
    expect(state().redo).toEqual([]); expect(state().undo).toHaveLength(1); expect(state().sidecar.adjustments.exposure).toBe(0);
  });
  it('saves, renames and removes snapshots without changing image edits or making undo entries', async () => {
    const original = structuredClone(state().sidecar); expect(session.saveEditSnapshot('Version A')).toBe(true);
    const id = state().editSnapshots[0]!.id; expect(session.renameEditSnapshot(id, 'Version B')).toBe(true);
    expect(state().undo).toEqual([]); expect(state().sidecar).toEqual(original); await session.flushSave();
    expect(fake.save.mock.calls.at(-1)?.[1].spektraHistory.snapshots[0].name).toBe('Version B');
    session.deleteEditSnapshot(id); expect(state().editSnapshots).toEqual([]); expect(state().undo).toEqual([]);
  });
  it('restores a snapshot once and keeps the saved alternative independent of subsequent edits', () => {
    session.setAdjustments(a => ({ ...a, exposure: .5 })); session.saveEditSnapshot('A');
    const id = state().editSnapshots[0]!.id; session.beginGesture(); session.setAdjustments(a => ({ ...a, exposure: 2 }));
    const count = state().undo.length; expect(session.restoreEditSnapshot(id)).toBe(true);
    expect(state().sidecar.adjustments.exposure).toBe(.5); expect(state().undo).toHaveLength(count + 1);
    session.undo(); expect(state().sidecar.adjustments.exposure).toBe(2); expect(state().editSnapshots[0]?.entry.adjustments.exposure).toBe(.5);
  });
  it('keeps snapshots per photograph and reloads them from the same atomic document', async () => {
    session.saveEditSnapshot('First photo'); await session.flushSave(); const first = structuredClone(fake.save.mock.calls.at(-1)![1]);
    fake.load.mockResolvedValueOnce(encodeSidecar(saved())); await session.select('/owned/b.png');
    expect(state().editSnapshots).toEqual([]); fake.load.mockResolvedValueOnce(first); await session.select('/owned/a.png');
    expect(state().editSnapshots.map(snapshot => snapshot.name)).toEqual(['First photo']);
  });
  it('uses session memory for snapshots when automatic edit saving is off', async () => {
    const { settingsStore } = await import('./settings'); settingsStore.getState().set('rememberPhotoEdits', false);
    session.saveEditSnapshot('Memory only'); await session.flushSave(); expect(fake.save).not.toHaveBeenCalled();
    await session.select('/owned/b.png'); await session.select('/owned/a.png');
    expect(state().editSnapshots.map(snapshot => snapshot.name)).toEqual(['Memory only']); expect(fake.save).not.toHaveBeenCalled();
  });
  it('rejects invalid names, capacity overflow and edits while a batch owns the photo', () => {
    expect(session.saveEditSnapshot(' ')).toBe(false); for (let i = 0; i < MAX_EDIT_SNAPSHOTS; i++) expect(session.saveEditSnapshot(`V${i}`)).toBe(true);
    expect(session.saveEditSnapshot('Overflow')).toBe(false); const before = state(); session.sessionStore.setState({ batchExporting: true });
    expect(session.saveEditSnapshot('Blocked')).toBe(false); expect(session.restoreEditSnapshot(before.editSnapshots[0]!.id)).toBe(false);
    expect(session.jumpHistory(0)).toBe(false); session.deleteEditSnapshot(before.editSnapshots[0]!.id); expect(state().editSnapshots).toBe(before.editSnapshots);
  });
  it('holds a continuous gesture at one undo boundary', () => {
    const keep = session.beginGesture();
    for (let i = 1; i < 5; i++) { vi.spyOn(performance, 'now').mockReturnValue(10000 + i * 1000); keep(); session.setAdjustments(a => ({ ...a, exposure: i / 10 })); }
    expect(state().undo).toHaveLength(1); session.undo(); expect(state().sidecar.adjustments.exposure).toBe(0);
  });
});
