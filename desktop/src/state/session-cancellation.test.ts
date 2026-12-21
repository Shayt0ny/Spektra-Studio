import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HelloResult, HostState } from '@shared/protocol';
import { encodeSidecar, newSidecar } from '@shared/sidecar';
import type { RenderReply } from '../host/client';
import type * as SessionModule from './session';
import type * as StockModule from '@shared/stocks';

const fake = vi.hoisted(() => ({
  render: vi.fn(), cancel: vi.fn(), open: vi.fn(), close: vi.fn(), source: vi.fn(),
  cacheWrite: vi.fn(), thumb: vi.fn(), onState: null as ((state: HostState) => void) | null,
  frames: { print: null as RenderReply | null, original: null },
}));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({
  renderView: fake.render, render: fake.render, cancel: fake.cancel, open: fake.open, close: fake.close,
  renderSource: fake.source, setParams: async () => ({}), thumbnail: async () => { throw new Error('No thumbnail'); },
  state: async () => ({ phase: 'starting' }), onState: (callback: (state: HostState) => void) => { fake.onState = callback; },
}) }));
vi.mock('./frames', () => ({ frameImages: fake.frames, makeThumbFromPrint: fake.thumb, THUMB_EDGE: 320 }));
vi.mock('./displayCache', () => ({ displayCacheKey: async (value: unknown) => JSON.stringify(value),
  writeDisplayCache: fake.cacheWrite, readDisplayCache: async () => null, peekDisplayCache: () => null,
  forgetDisplayMemoryCache: vi.fn(), setDisplayCacheForegroundBusy: vi.fn() }));
vi.mock('@shared/stocks', async (original) => { const actual = await original<typeof StockModule>();
  return { ...actual, loadCatalog: async () => actual.EMPTY_CATALOG }; });
vi.mock('../platform', () => ({ platform: () => ({ log: vi.fn(), setTitle: async () => {},
  sidecarLoad: async () => encodeSidecar(newSidecar()), sidecarSave: async () => '',
  onOpenPaths: vi.fn(), onDrop: vi.fn(), takeLaunchPaths: async () => [] }),
  baseName: (path: string) => path.split('/').pop(), dirName: () => '/owned' }));

const image = (red: number, tier: 'live' | 'full' = 'live'): RenderReply => ({ width: 1, height: 1,
  data: new Uint8Array([red, 80, 60, 255]), colorSpace: 'sRGB', tier, reprinted: true, ms: 1 });
const hello = { methods: ['render_view', 'render_source', 'cancel'] } as HelloResult;
let session: typeof SessionModule;
const settle = () => vi.advanceTimersByTimeAsync(0);
async function pendingFull() {
  let resolve!: (reply: RenderReply) => void, reject!: (reason: Error) => void;
  fake.render.mockResolvedValueOnce(image(100)).mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
  await session.requestPrint(); await vi.advanceTimersByTimeAsync(400);
  expect(fake.render.mock.calls[1]?.[1]).toBe('full');
  return { resolve, reject, token: fake.render.mock.calls[1]![2].progress_id as string };
}

beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules(); vi.clearAllMocks(); vi.stubGlobal('window', { addEventListener: vi.fn() });
  fake.frames.print = null; fake.onState = null;
  fake.render.mockReset().mockResolvedValue(image(200)); fake.cancel.mockReset().mockResolvedValue(true);
  fake.cacheWrite.mockResolvedValue(true); fake.thumb.mockResolvedValue(null); fake.close.mockResolvedValue(undefined);
  fake.open.mockResolvedValue({ session: 's2', width: 7000, height: 4600, kind: 'raw', metadata: {}, params: {} });
  fake.source.mockResolvedValue(image(50));
  session = await import('./session');
  session.sessionStore.setState({ selection: '/owned/a.ARW', picked: ['/owned/a.ARW'], engineSession: 's1',
    hello, hostState: { phase: 'ready', hello }, sidecar: newSidecar(), nativeSize: { width: 7000, height: 4600 },
    imageVersion: 0, displaySpace: 'srgb' });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('obsolete editor refinement cancellation', () => {
  it('cancels exactly the full request and keeps its slot until it settles, then renders the latest edit', async () => {
    const full = await pendingFull();
    session.setAdjustments(a => ({ ...a, exposure: 1 }));
    session.setAdjustments(a => ({ ...a, exposure: 2 })); await settle();
    expect(full.token).toEqual(expect.any(String)); expect(full.token.length).toBeGreaterThan(0);
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith('s1', full.token);
    expect(fake.render).toHaveBeenCalledTimes(2);
    full.reject(new Error('operation cancelled')); await settle();
    expect(fake.render).toHaveBeenCalledTimes(3);
    expect(fake.render.mock.calls[2]![2]).toMatchObject({ adjustments: { exposure: 2 } });
    expect(fake.frames.print?.data[0]).toBe(200); expect(session.sessionStore.getState().lastError).toBeNull();
  });
  it('drops a late success after a gesture starts without an edit, and gives later refinement a new token', async () => {
    const full = await pendingFull(); fake.cacheWrite.mockClear(); fake.thumb.mockClear();
    const before = session.sessionStore.getState().imageVersion, end = session.beginParameterInteraction();
    full.resolve(image(10, 'full')); await settle();
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith('s1', full.token);
    expect(fake.frames.print?.data[0]).toBe(100);
    expect(session.sessionStore.getState().imageVersion).toBe(before);
    expect(session.sessionStore.getState().badge).toBe('preview');
    expect(fake.cacheWrite).not.toHaveBeenCalled(); expect(fake.thumb).not.toHaveBeenCalled();
    end(); await settle(); await vi.advanceTimersByTimeAsync(400);
    const later = fake.render.mock.calls.find((call, i) => i > 1 && call[1] === 'full' && call[2].progress_id);
    expect(later?.[2].progress_id).toEqual(expect.any(String)); expect(later?.[2].progress_id).not.toBe(full.token);
  });

  it('retains the slot and latest-state guards when sending cancellation fails', async () => {
    const full = await pendingFull(); fake.cancel.mockRejectedValueOnce(new Error('connection busy'));
    fake.cacheWrite.mockClear();
    session.setAdjustments(a => ({ ...a, contrast: 37 })); await settle();
    expect(fake.render).toHaveBeenCalledTimes(2);
    full.resolve(image(10, 'full')); await settle();
    expect(fake.frames.print?.data[0]).toBe(200);
    expect(fake.render.mock.calls[2]?.[2]).toMatchObject({ adjustments: { contrast: 37 } });
    expect(fake.cacheWrite.mock.calls.some(call => (call[1] as RenderReply).data[0] === 10)).toBe(false);
    expect(session.sessionStore.getState().lastError).toBeNull();
  });

  it.each(['crop', 'raw'] as const)('cancels refinement when entering %s and keeps the source request separate', async mode => {
    const full = await pendingFull();
    if (mode === 'crop') session.setTool('crop'); else session.setParametersStage('raw');
    await settle();
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith('s1', full.token);
    expect(fake.render).toHaveBeenCalledTimes(2); expect(fake.source).toHaveBeenCalled();
    full.reject(new Error('operation cancelled')); await settle();
    expect(session.sessionStore.getState().lastError).toBeNull();
    expect(fake.frames.print?.data[0]).not.toBe(10);
    if (mode === 'raw') expect(fake.render).toHaveBeenCalledTimes(2);
  });

  it('cancels the old photograph before closing it and never publishes its late full image', async () => {
    const full = await pendingFull();
    let closed!: () => void; fake.close.mockImplementationOnce(() => new Promise<void>(resolve => { closed = resolve; }));
    const selecting = session.select('/owned/b.ARW'); await settle();
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith('s1', full.token);
    expect(fake.close).toHaveBeenCalledExactlyOnceWith('s1'); expect(fake.open).not.toHaveBeenCalled();
    full.resolve(image(10, 'full')); await settle(); closed(); await selecting; await settle();
    expect(session.sessionStore.getState().selection).toBe('/owned/b.ARW');
    expect(session.sessionStore.getState().engineSession).toBe('s2');
    expect(fake.frames.print?.data[0]).toBe(200);
    expect(fake.cacheWrite.mock.calls.some(call => (call[1] as RenderReply).data[0] === 10)).toBe(false);
  });

  it('retires old tokens on host restart and an old finally cannot release the new host slot', async () => {
    await session.boot();
    const full = await pendingFull();
    fake.onState!({ phase: 'restarting', reason: 'owned test restart', attempt: 1 });
    let finish!: (reply: RenderReply) => void;
    fake.render.mockImplementationOnce(() => new Promise<RenderReply>(resolve => { finish = resolve; }));
    fake.onState!({ phase: 'ready', hello: { ...hello } }); await settle();
    expect(fake.render).toHaveBeenCalledTimes(3);
    expect(session.sessionStore.getState().engineSession).toBe('s2');
    full.resolve(image(10, 'full')); await settle();
    session.setAdjustments(a => ({ ...a, exposure: 1.5 })); await settle();
    expect(fake.render).toHaveBeenCalledTimes(3); expect(fake.cancel).not.toHaveBeenCalled();
    finish(image(70)); await settle();
    expect(fake.render).toHaveBeenCalledTimes(4);
    expect(fake.render.mock.calls[3]?.[2]).toMatchObject({ adjustments: { exposure: 1.5 } });
    expect(fake.frames.print?.data[0]).toBe(200);
  });

  it('keeps continuous live requests coalesced without cancelling them', async () => {
    let finish!: (reply: RenderReply) => void;
    fake.render.mockImplementationOnce(() => new Promise<RenderReply>(resolve => { finish = resolve; }));
    const end = session.beginParameterInteraction(), pending = session.requestPrint(); await settle();
    session.setAdjustments(a => ({ ...a, exposure: 2 })); await settle();
    expect(fake.cancel).not.toHaveBeenCalled(); expect(fake.render).toHaveBeenCalledTimes(1);
    finish(image(50)); await pending; end(); await settle();
    expect(fake.frames.print?.data[0]).toBe(200);
  });

  it('retains unsaved edits and the displayed frame while memory recovery reopens on CPU', async () => {
    await session.boot();
    const edited=structuredClone(session.sessionStore.getState().sidecar);
    edited.params.exposureCompensationEV=.7;
    edited.adjustments.exposure=1.5;
    edited.adjustments.temperature=.2;
    edited.geometry.quarterTurns=1;
    session.sessionStore.setState({sidecar:edited});fake.frames.print=image(77);
    fake.onState!({phase:'restarting',reason:'GPU memory exhausted; starting CPU renderer',attempt:0});
    expect(session.sessionStore.getState().engineSession).toBeNull();
    expect(fake.frames.print?.data[0]).toBe(77);
    expect(session.sessionStore.getState().sidecar).toEqual(edited);
    const cpu={...hello,acceleration:{mode:'on',processing_device:'cpu',reason:'Vulkan buffer memory failed (VkResult -2)',cpu_export:true}} as HelloResult;
    fake.onState!({phase:'ready',hello:cpu});await settle();
    expect(fake.open.mock.calls.at(-1)?.[0]).toBe('/owned/a.ARW');
    expect(fake.open.mock.calls.at(-1)?.[1]).toMatchObject({exposure_compensation_ev:.7});
    expect(session.sessionStore.getState().engineSession).toBe('s2');
    const restored=session.sessionStore.getState().sidecar;
    expect(restored.params.exposureCompensationEV).toBe(.7);
    expect(restored.adjustments).toEqual(edited.adjustments);
    expect(restored.geometry).toEqual(edited.geometry);
    expect(restored.decode).toEqual(edited.decode);
    expect(fake.render.mock.calls.at(-1)?.[2]).toMatchObject({adjustments:{exposure:1.5,temperature:.2},geometry:{quarterTurns:1}});
  });

  it('does not send unsupported cancellation calls to an older host', async () => {
    session.sessionStore.setState({ hello: { methods: ['render_view'] } as HelloResult });
    const full = await pendingFull(); const end = session.beginParameterInteraction();
    full.resolve(image(10, 'full')); await settle();
    expect(fake.cancel).not.toHaveBeenCalled(); expect(fake.frames.print?.data[0]).toBe(100);
    end(); await settle(); expect(fake.frames.print?.data[0]).toBe(200);
  });
});
