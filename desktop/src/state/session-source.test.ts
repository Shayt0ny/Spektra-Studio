import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSidecar } from '@shared/sidecar';
import { RAW_TONE_DEFAULT } from '@shared/rawTone';
import type { HelloResult, HostState } from '@shared/protocol';
import type { RgbaImage, RenderReply } from '../host/client';
import type * as SessionModule from './session';
import type * as FramesModule from './frames';
import type * as StocksModule from '@shared/stocks';
const image = (colorSpace = 'sRGB'): RgbaImage => ({ width: 6, height: 4, data: new Uint8Array(96), colorSpace });
const fake = vi.hoisted(() => ({ source: vi.fn(), pick: vi.fn(), redecode: vi.fn(),
  render: vi.fn(async (): Promise<RenderReply> => ({ width: 6, height: 4, data: new Uint8Array(96), colorSpace: 'sRGB', ms: 1, tier: 'live', reprinted: true })),
  save: vi.fn(async () => ''), thumbnail: vi.fn(), open: vi.fn(), close: vi.fn(async () => {}),
  onState: null as ((state: HostState) => void) | null, state: vi.fn(),
}));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({
  renderSource: fake.source, pickNeutral: fake.pick, redecode: fake.redecode, render: fake.render, renderView: fake.render,
  setParams: async () => ({}), close: fake.close, thumbnail: fake.thumbnail,
  open: fake.open,
  onState: (callback: (state: HostState) => void) => { fake.onState = callback; }, state: fake.state,
}) }));
vi.mock('../platform', () => ({ platform: () => ({ log: vi.fn(), sidecarLoad: async () => null,
  sidecarSave: fake.save, setTitle: async () => {}, onOpenPaths: vi.fn(), onDrop: vi.fn(), takeLaunchPaths: async () => [] }),
  baseName: (p: string) => p.split('/').pop()!, dirName: (p: string) => p.slice(0, p.lastIndexOf('/')) }));
vi.mock('@shared/stocks', async (original) => { const actual = await original<typeof StocksModule>();
  return { ...actual, loadCatalog: async () => actual.EMPTY_CATALOG }; });
let session: typeof SessionModule;
let frames: typeof FramesModule;
const state = () => session.sessionStore.getState();
const draw = () => session.notePreviewDrawn({ imageVersion: state().imageVersion, print: frames.frameImages.print,
  original: frames.frameImages.original, compare: state().rawEditing || state().showingOriginal ? 2 : state().comparing ? 1 : 0 });
const hello = { methods: ['render_source', 'pick_neutral', 'redecode'] } as HelloResult;
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules(); vi.clearAllMocks();
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  fake.onState = null; fake.state.mockResolvedValue({ phase: 'ready', hello });
  vi.spyOn(performance, 'now').mockReturnValue(10_000);
  fake.source.mockImplementation(async (_sid, opts) => image(opts.display === 'display-p3' ? 'Display P3' : 'sRGB'));
  fake.pick.mockResolvedValue({ temperature_k: 6300, tint: 12 });
  fake.redecode.mockResolvedValue({ width: 6, height: 4 });
  fake.thumbnail.mockResolvedValue(image());
  fake.open.mockResolvedValue({ session: 's2', width: 6, height: 4, kind: 'raw' });
  session = await import('./session'); frames = await import('./frames');
  session.sessionStore.setState({ selection: '/owned/a.ARW', picked: ['/owned/a.ARW'], engineSession: 's1', hello,
    hostState: { phase: 'ready', hello }, nativeSize: { width: 6000, height: 4000 },
    frameKind: 'raw', sidecar: structuredClone(newSidecar()) });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('decoded source preview', () => {
  it('changes RAW drag values without processing while held, then decodes only the released final snapshot', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, raw_tone_preview: true } });
    const end = session.beginParameterInteraction();
    for (let hue = 1; hue <= 6; hue++) {
      session.setDecode(d => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, hsl: { red: { hue, saturation: 0, luminance: 0 } } } }));
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(state().sidecar.decode.rawTone?.hsl?.red?.hue).toBe(6);
    expect(fake.redecode).not.toHaveBeenCalled(); expect(fake.source).not.toHaveBeenCalled();
    expect(state().redecoding).toBe(false);
    end(); await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledExactlyOnceWith('s1', expect.objectContaining({ raw_tone: expect.objectContaining({
      hsl: expect.objectContaining({ red: expect.objectContaining({ hue: 6 }) }) }) }), { preview_long_edge: 0 });
    draw(); await vi.advanceTimersByTimeAsync(2000);
    expect(fake.redecode).toHaveBeenCalledOnce();
    expect(fake.source.mock.calls.every(call => !call[1].canonical)).toBe(true);
  });
  it('defers an already scheduled decode and submits white balance, tone and curves in one released snapshot', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, raw_tone_preview: true } });
    session.setDecode(d => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: .1 } }));
    await vi.advanceTimersByTimeAsync(60);
    const end=session.beginParameterInteraction();
    expect(state().rawDraftPending).toBe(true);
    session.setDecode(d => ({ ...d, whiteBalance:'Custom',temperature:6500,tint:12,rawTone:{...RAW_TONE_DEFAULT,exposure:2,
      curves:{...RAW_TONE_DEFAULT.curves,luma:{points:[[0,0],[.5,.65],[1,1]]}}} }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fake.redecode).not.toHaveBeenCalled(); expect(fake.source).not.toHaveBeenCalled();
    expect(state().rawDraftPending).toBe(true);expect(state().redecoding).toBe(false);
    end();end();await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledExactlyOnceWith('s1',expect.objectContaining({white_balance:{mode:'custom',temperature_k:6500,tint:12},
      raw_tone:expect.objectContaining({exposure:2,curves:expect.objectContaining({luma:{points:[[0,0],[.5,.65],[1,1]]}})})}),{preview_long_edge:0});
    expect(state().rawDraftPending).toBe(false);draw();expect(state().redecoding).toBe(false);
  });
  it('does not let an earlier in-flight decode catch up to a held draft or publish obsolete metadata', async () => {
    session.sessionStore.setState({rawEditing:true,showingOriginal:true,hello:{...hello,raw_tone_preview:true}});
    let finish!:(value:{width:number;height:number;temporary_preview:boolean;metadata:{model:string}})=>void;
    fake.redecode.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:.1}}));await vi.advanceTimersByTimeAsync(121);
    const end=session.beginParameterInteraction();session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:3}}));
    finish({width:123,height:45,temporary_preview:true,metadata:{model:'obsolete'}});await vi.advanceTimersByTimeAsync(1000);
    expect(fake.redecode).toHaveBeenCalledOnce();expect(fake.source).not.toHaveBeenCalled();
    expect(state().metadata?.model).not.toBe('obsolete');expect(state().nativeSize).toEqual({width:6000,height:4000});
    expect(state().rawDraftPending).toBe(true);expect(state().redecoding).toBe(false);
    end();await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledTimes(2);expect(fake.redecode).toHaveBeenLastCalledWith('s1',expect.objectContaining({raw_tone:expect.objectContaining({exposure:3})}),{preview_long_edge:0});
    expect(fake.source).toHaveBeenCalledOnce();draw();expect(state().redecoding).toBe(false);
  });
  it('flushes the same-photo final RAW draft when its panel unmounts for Post-Dev', async()=>{
    session.sessionStore.setState({rawEditing:true,showingOriginal:true,hello:{...hello,methods:[...hello.methods!,'render_view'],raw_tone_preview:true}});
    const end=session.beginParameterInteraction();session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:1.2}}));
    session.setParametersStage('postDev');await vi.advanceTimersByTimeAsync(1000);
    expect(fake.redecode).not.toHaveBeenCalled();expect(fake.render).not.toHaveBeenCalled();
    end();await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledExactlyOnceWith('s1',expect.objectContaining({raw_tone:expect.objectContaining({exposure:1.2})}),{preview_long_edge:0});
    expect(fake.render).toHaveBeenCalled();expect(state().rawEditing).toBe(false);
  });
  it.each([false,true])('finishes a released draft which returned to the in-flight value, temporary=%s',async temporary=>{
    session.sessionStore.setState({rawEditing:true,showingOriginal:true,hello:{...hello,raw_tone_preview:true}});
    let finish!:(value:{width:number;height:number;temporary_preview:boolean})=>void;
    fake.redecode.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:1}}));await vi.advanceTimersByTimeAsync(121);
    const end=session.beginParameterInteraction();
    session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:2}}));
    session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:1}}));end();await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledOnce();expect(state().rawDraftPending).toBe(true);
    finish({width:6000,height:4000,temporary_preview:temporary});await vi.advanceTimersByTimeAsync(1);draw();
    expect(fake.redecode).toHaveBeenCalledTimes(temporary?2:1);
    if(temporary)expect(fake.redecode).toHaveBeenLastCalledWith('s1',expect.objectContaining({raw_tone:expect.objectContaining({exposure:1})}),{preview_long_edge:0});
    expect(state().rawDraftPending).toBe(false);expect(state().redecoding).toBe(false);expect(fake.source).toHaveBeenCalledOnce();
  });
  it('does not let a previous photo release flush its draft into the newly selected photo', async()=>{
    session.sessionStore.setState({rawEditing:true,showingOriginal:true,hello:{...hello,raw_tone_preview:true}});
    const end=session.beginParameterInteraction();session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:3}}));
    await session.select('/owned/new.NEF');await vi.advanceTimersByTimeAsync(1);
    expect(end.isCurrent()).toBe(false);end();await vi.advanceTimersByTimeAsync(1000);
    expect(fake.redecode).not.toHaveBeenCalled();expect(state().rawDraftPending).toBe(false);
    expect(state().sidecar.decode.rawTone?.exposure??0).toBe(0);expect(fake.source).toHaveBeenCalled();
  });
  it('retires held RAW ownership on restart without blocking the replacement host or replaying release',async()=>{
    await session.boot();await vi.advanceTimersByTimeAsync(1);fake.redecode.mockClear();fake.source.mockClear();
    session.sessionStore.setState({rawEditing:true,showingOriginal:true,hello:{...hello,raw_tone_preview:true}});
    const end=session.beginParameterInteraction();session.setDecode(d=>({...d,rawTone:{...RAW_TONE_DEFAULT,exposure:2.5}}));
    fake.onState!({phase:'restarting',reason:'owned test restart',attempt:1});
    fake.onState!({phase:'ready',hello:{...hello,raw_tone_preview:true}});await vi.advanceTimersByTimeAsync(1);
    expect(end.isCurrent()).toBe(false);end();await vi.advanceTimersByTimeAsync(1000);
    expect(fake.redecode).not.toHaveBeenCalled();expect(state().rawDraftPending).toBe(false);
    expect(fake.source).toHaveBeenCalled();expect(state().sidecar.decode.rawTone?.exposure).toBe(2.5);
  });
  it('keeps decode busy until the matching RAW pixels commit, then recovers from a readback failure', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true });
    let finish!: (im: RgbaImage) => void;
    fake.source.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { finish = r; }));
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 6100 }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenCalledOnce(); expect(fake.source).toHaveBeenCalledOnce();
    expect(state().redecoding).toBe(true);
    expect(state().status).toMatch(/decode|解码/);
    finish(image('new-decode')); await vi.advanceTimersByTimeAsync(1);
    expect(frames.frameImages.original?.colorSpace).toBe('new-decode'); expect(state().redecoding).toBe(true);
    session.notePreviewDrawn();
    session.notePreviewDrawn({ imageVersion: state().imageVersion - 1, print: frames.frameImages.print, original: frames.frameImages.original, compare: 2 });
    session.notePreviewDrawn({ imageVersion: state().imageVersion, print: frames.frameImages.print, original: image('wrong-texture'), compare: 2 });
    expect(state().redecoding).toBe(true);
    draw(); expect(state().redecoding).toBe(false);
    fake.source.mockRejectedValueOnce(new Error('readback unavailable'));
    session.setDecode((d) => ({ ...d, temperature: 6200 })); await vi.advanceTimersByTimeAsync(351);
    expect(state().redecoding).toBe(false); expect(state().decodeError).toContain('readback unavailable');
    expect(frames.frameImages.original?.colorSpace).toBe('new-decode');
    session.setDecode((d) => ({ ...d })); await vi.advanceTimersByTimeAsync(351);
    draw();
    expect(state().decodeError).toBeNull(); expect(state().redecoding).toBe(false);
    expect(frames.frameImages.original?.colorSpace).toBe('sRGB');
  });

  it('does not finish a RAW-to-Post-Dev transition on the old source reply or an obsolete grade', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, methods: [...hello.methods!, 'render_view'] } });
    let sourceDone!: (im: RgbaImage) => void, printDone!: (im: Awaited<ReturnType<typeof fake.render>>) => void;
    fake.source.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { sourceDone = r; }));
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 6100 }));
    await vi.advanceTimersByTimeAsync(351);
    fake.render.mockImplementationOnce(() => new Promise((r) => { printDone = r; }));
    session.setParametersStage('postDev'); await vi.advanceTimersByTimeAsync(1);
    sourceDone(image('source-ready')); await vi.advanceTimersByTimeAsync(1);
    draw();
    expect(state().redecoding).toBe(true);
    session.setAdjustments((a) => ({ ...a, exposure: 1.4 }));
    printDone({ ...image('obsolete-grade'), tier: 'live', ms: 1, reprinted: false });
    await vi.advanceTimersByTimeAsync(1);
    draw();
    expect(frames.frameImages.print?.colorSpace).toBe('sRGB');
    expect(state().sidecar.adjustments.exposure).toBe(1.4); expect(state().redecoding).toBe(false);
  });

  it('never commits the first readback when another decode settled before it returned', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true });
    let finish!: (im: RgbaImage) => void;
    fake.source.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { finish = r; }));
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 6100 }));
    await vi.advanceTimersByTimeAsync(351);
    session.setDecode((d) => ({ ...d, temperature: 6300 })); await vi.advanceTimersByTimeAsync(351);
    expect(state().redecoding).toBe(true);
    finish(image('obsolete-decode')); await vi.advanceTimersByTimeAsync(1);
    draw();
    expect(fake.source).toHaveBeenCalledTimes(2);
    expect(frames.frameImages.original?.colorSpace).toBe('sRGB'); expect(state().redecoding).toBe(false);
  });

  it('applies decode edits made while the RAW open was still in flight', async () => {
    // The selected recipe can change before its native session exists.
    let opened!: (reply: { session: string; width: number; height: number; kind: string }) => void;
    fake.open.mockImplementationOnce(() => new Promise((resolve) => { opened = resolve; }));
    const opening = session.select('/owned/opening.NEF');
    await vi.waitFor(() => expect(fake.open).toHaveBeenCalledOnce());
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 7200 }));
    await vi.advanceTimersByTimeAsync(351);
    opened({ session: 's2', width: 6000, height: 4000, kind: 'raw' }); await opening;
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenCalledWith('s2', expect.objectContaining({ white_balance: expect.objectContaining({ temperature_k: 7200 }) }));
    draw();
    expect(state().redecoding).toBe(false);
  });
  it('shows bounded RAW feedback first, then refines the same recipe at full resolution after its draw', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, raw_tone_preview: true } });
    fake.redecode.mockResolvedValueOnce({ width: 6000, height: 4000, temporary_preview: true, preview_width: 2560, preview_height: 1707 });
    fake.source.mockResolvedValueOnce({ ...image('interactive'), temporaryPreview: true });
    const recipe = structuredClone(state().sidecar);
    session.setDecode((d) => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: 1 } }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenLastCalledWith('s1', expect.anything(), { preview_long_edge: 2560 });
    expect(state().nativeSize).toEqual({ width: 6000, height: 4000 }); expect(state().badge).toBe('preview');
    expect(state().redecoding).toBe(true);
    await vi.advanceTimersByTimeAsync(1000); expect(fake.redecode).toHaveBeenCalledOnce();
    draw(); expect(state().redecoding).toBe(false);
    await vi.advanceTimersByTimeAsync(799); expect(fake.redecode).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledOnce();
    expect(fake.source).toHaveBeenLastCalledWith('s1', expect.objectContaining({ canonical: true }));
    expect(frames.frameImages.original?.colorSpace).toBe('sRGB'); expect(state().redecoding).toBe(true);
    expect(state().badge).toBe('full'); // Full input processing, bounded display readback.
    draw(); expect(state().redecoding).toBe(false);
    expect(state().sidecar.params).toEqual(recipe.params); expect(state().sidecar.adjustments).toEqual(recipe.adjustments);
  });
  it('does not reapply or clear a new photo after the previous photo finishes decoding', async () => {
    let decoded!: (reply: { width: number; height: number; metadata: object }) => void;
    fake.redecode.mockImplementationOnce(() => new Promise((resolve) => { decoded = resolve; }));
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 7100 })); await vi.advanceTimersByTimeAsync(351);
    const opening = session.select('/owned/next.NEF');
    await vi.waitFor(() => expect(fake.open).toHaveBeenCalledOnce()); await opening;
    expect(state().redecoding).toBe(false);
    decoded({ width: 12, height: 8, metadata: { model: 'obsolete' } }); await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledOnce();
    expect(state().metadata?.model).not.toBe('obsolete'); expect(state().redecoding).toBe(false);
    expect(frames.frameImages.print).not.toBeNull(); expect(state().status).toBe('');
  });
  it('drops an obsolete canonical source when another RAW edit arrives during idle refinement', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, raw_tone_preview: true } });
    fake.redecode.mockResolvedValue({ width: 6000, height: 4000, temporary_preview: true });
    let refined!: (im: RgbaImage) => void;
    fake.source.mockResolvedValueOnce({ ...image('first-live'), temporaryPreview: true })
      .mockImplementationOnce(() => new Promise<RgbaImage>((r) => { refined = r; }))
      .mockResolvedValueOnce({ ...image('latest-live'), temporaryPreview: true });
    session.setDecode((d) => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: 1 } }));
    await vi.advanceTimersByTimeAsync(351); draw(); await vi.advanceTimersByTimeAsync(800);
    expect(fake.source).toHaveBeenLastCalledWith('s1', expect.objectContaining({ canonical: true }));
    session.setDecode((d) => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: 2 } })); await vi.advanceTimersByTimeAsync(351);
    refined(image('obsolete-canonical')); await vi.advanceTimersByTimeAsync(1);
    expect(frames.frameImages.original?.colorSpace).toBe('latest-live');
    expect(fake.source.mock.calls.at(-1)?.[1]).not.toHaveProperty('canonical');
    expect(state().redecoding).toBe(true); draw(); expect(state().redecoding).toBe(false);
  });
  it('coalesces discrete tone edits without queueing each value', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, raw_tone_preview: true } });
    fake.redecode.mockResolvedValue({ width: 6000, height: 4000, temporary_preview: true });
    fake.source.mockResolvedValue({ ...image('live-drag'), temporaryPreview: true });
    for (let value = 1; value <= 8; value++) {
      session.setDecode((d) => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: value / 10 } }));
      await vi.advanceTimersByTimeAsync(50);
      if (value === 3) {
        expect(fake.redecode).toHaveBeenCalledOnce();
        expect(frames.frameImages.original?.colorSpace).toBe('live-drag');
      }
      draw();
    }
    await vi.advanceTimersByTimeAsync(30); draw();
    expect(fake.redecode).toHaveBeenCalledTimes(3);
    expect(fake.redecode).toHaveBeenLastCalledWith('s1', expect.objectContaining({ raw_tone: expect.objectContaining({ exposure: .8 }) }), { preview_long_edge: 2560 });
    expect(state().redecoding).toBe(false);
  });
  it('coalesces identical source refreshes without invalidating the readback already in flight', async () => {
    let finish!: (im: RgbaImage) => void;
    fake.source.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { finish = r; }));
    const pending = session.refreshOriginal(); await vi.advanceTimersByTimeAsync(1);
    void session.refreshOriginal(); void session.refreshOriginal();
    finish(image('one-readback')); await pending;
    expect(fake.source).toHaveBeenCalledOnce();
    expect(frames.frameImages.original?.colorSpace).toBe('one-readback');
  });
  it('keeps at most one discrete native tone decode in flight and catches up to the latest value', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true, hello: { ...hello, raw_tone_preview: true } });
    let finish!: (reply: { width: number; height: number; temporary_preview: boolean }) => void;
    fake.redecode.mockImplementationOnce(() => new Promise((r) => { finish = r; }))
      .mockResolvedValue({ width: 6000, height: 4000, temporary_preview: true });
    fake.source.mockResolvedValue({ ...image('latest-drag'), temporaryPreview: true });
    for (let value = 1; value <= 12; value++) {
      session.setDecode((d) => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: value / 10 } }));
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(121);
    expect(fake.redecode).toHaveBeenCalledOnce(); expect(fake.source).not.toHaveBeenCalled();
    finish({ width: 6000, height: 4000, temporary_preview: true }); await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledTimes(2); expect(fake.source).toHaveBeenCalledOnce();
    expect(fake.redecode).toHaveBeenLastCalledWith('s1', expect.objectContaining({ raw_tone: expect.objectContaining({ exposure: 1.2 }) }), { preview_long_edge: 2560 });
    draw(); expect(state().redecoding).toBe(false);
  });
  it('retains the settled-drag debounce and original wire payload for an older host', async () => {
    session.sessionStore.setState({ rawEditing: true, showingOriginal: true });
    for (let value = 1; value <= 4; value++) {
      session.setDecode((d) => ({ ...d, rawTone: { ...RAW_TONE_DEFAULT, exposure: value / 10 } }));
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(299); expect(fake.redecode).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); expect(fake.redecode).toHaveBeenCalledOnce();
    expect(fake.redecode.mock.calls[0]).toHaveLength(2);
  });
  it.each([{ tool: 'crop' as const }, { pairPlacing: true }])('acknowledges the film surface used by ordinary crop and pair placement: %j', async (view) => {
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 6100 })); await vi.advanceTimersByTimeAsync(351);
    session.sessionStore.setState(view);
    expect(state().redecoding).toBe(true);
    // Ordinary crop dims the developed picture; only negative framing uses source.
    session.notePreviewDrawn({ imageVersion: state().imageVersion, print: frames.frameImages.print, original: frames.frameImages.original, compare: 0 });
    expect(state().redecoding).toBe(false);
  });
  it.each(['failed', 'restarting'] as const)('invalidates dead-host decode work on %s and restores the recipe when session IDs are reused', async (phase) => {
    fake.open.mockResolvedValue({ session: 's1', width: 6000, height: 4000, kind: 'raw' });
    await session.boot(); await vi.advanceTimersByTimeAsync(1);
    let oldDecode!: (reply: { width: number; height: number; metadata: object }) => void;
    fake.redecode.mockImplementationOnce(() => new Promise((r) => { oldDecode = r; }));
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 7100 })); await vi.advanceTimersByTimeAsync(351);
    expect(state().redecoding).toBe(true);
    const recipe = state().sidecar;
    fake.onState!(phase === 'failed' ? { phase, reason: 'device lost' } : { phase, reason: 'device lost', attempt: 1 });
    expect(state().engineSession).toBeNull(); expect(state().redecoding).toBe(false);
    expect(state().sidecar).toBe(recipe);
    fake.source.mockResolvedValue(image('new-host-source'));
    fake.onState!({ phase: 'ready', hello: { ...hello } }); await vi.advanceTimersByTimeAsync(1);
    expect(state().engineSession).toBe('s1'); expect(frames.frameImages.original?.colorSpace).toBe('new-host-source');
    oldDecode({ width: 12, height: 8, metadata: { model: 'dead-host' } }); await vi.advanceTimersByTimeAsync(1);
    expect(state().metadata?.model).not.toBe('dead-host'); expect(state().nativeSize).toEqual({ width: 6000, height: 4000 });
    expect(state().sidecar.decode.temperature).toBe(7100); expect(state().redecoding).toBe(false);
  });
  it('does not let a dead source worker release the new host readback slot', async () => {
    fake.open.mockResolvedValue({ session: 's1', width: 6000, height: 4000, kind: 'raw' });
    await session.boot(); await vi.advanceTimersByTimeAsync(1);
    let oldDone!: (im: RgbaImage) => void, newDone!: (im: RgbaImage) => void;
    fake.source.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { oldDone = r; }))
      .mockImplementationOnce(() => new Promise<RgbaImage>((r) => { newDone = r; }));
    fake.source.mockClear();
    session.noteDisplaySpace('display-p3'); await vi.advanceTimersByTimeAsync(1);
    fake.onState!({ phase: 'restarting', reason: 'device lost', attempt: 1 }); fake.onState!({ phase: 'ready', hello: { ...hello } });
    await vi.advanceTimersByTimeAsync(1); expect(fake.source).toHaveBeenCalledTimes(2);
    oldDone(image('dead-host-source')); await vi.advanceTimersByTimeAsync(1);
    void session.refreshOriginal(); await vi.advanceTimersByTimeAsync(1);
    expect(fake.source).toHaveBeenCalledTimes(2);
    newDone(image('current-host-source')); await vi.advanceTimersByTimeAsync(1);
    expect(frames.frameImages.original?.colorSpace).toBe('current-host-source');
  });
  it('never closes the replacement host session when an old open returns with the same session ID', async () => {
    let oldOpened!: (reply: { session: string; width: number; height: number; kind: string }) => void;
    fake.open.mockImplementationOnce(() => new Promise((r) => { oldOpened = r; }))
      .mockResolvedValue({ session: 'reused', width: 6000, height: 4000, kind: 'raw' });
    await session.boot(); await vi.advanceTimersByTimeAsync(1);
    fake.onState!({ phase: 'restarting', reason: 'device lost', attempt: 1 }); fake.onState!({ phase: 'ready', hello: { ...hello } });
    await vi.advanceTimersByTimeAsync(1); expect(state().engineSession).toBe('reused');
    oldOpened({ session: 'reused', width: 12, height: 8, kind: 'raw' }); await vi.advanceTimersByTimeAsync(1);
    expect(fake.close).not.toHaveBeenCalled(); expect(state().engineSession).toBe('reused');
    expect(state().nativeSize).toEqual({ width: 6000, height: 4000 });
  });
  it('keeps a slow pointer gesture in one undo step across the edit grouping window', () => {
    const before = state().sidecar.adjustments.exposure;
    const keepUndo = session.beginGesture();
    vi.mocked(performance.now).mockReturnValue(20000);
    keepUndo(); session.setAdjustments((a) => ({ ...a, exposure: 1 }));
    vi.mocked(performance.now).mockReturnValue(30000);
    keepUndo(); session.setAdjustments((a) => ({ ...a, exposure: 2 }));
    expect(state().undo).toHaveLength(1);
    session.undo(); expect(state().sidecar.adjustments.exposure).toBe(before);
  });
  it('serializes lens edits and publishes only the latest decode before refreshing the preview', async () => {
    let finish!: (reply: { width: number; height: number; metadata: object }) => void;
    fake.redecode.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    session.setDecode((d) => ({ ...d, lensCorrection: true }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenCalledOnce();
    session.setDecode((d) => ({ ...d, lensCorrection: false }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenCalledOnce();
    await session.requestPrint(); await session.refreshOriginal();
    expect(fake.render).not.toHaveBeenCalled(); expect(fake.source).not.toHaveBeenCalled();
    fake.redecode.mockResolvedValueOnce({ width: 6, height: 4, metadata: { lens_correction: { applied: false } } });
    finish({ width: 6, height: 4, metadata: { lens_correction: { applied: true, profile: 'obsolete' } } });
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.redecode).toHaveBeenCalledTimes(2);
    expect(fake.redecode.mock.calls[1]?.[1]).not.toHaveProperty('lens_correction');
    expect(state().metadata?.lens_correction?.applied).toBe(false);
    draw();
    expect(state().redecoding).toBe(false);
    expect(fake.source).toHaveBeenCalledOnce();
    expect(fake.render).toHaveBeenCalled();
  });

  it('keeps failed lens settings out of preview readback and allows retrying the same setting', async () => {
    fake.redecode.mockRejectedValueOnce(new Error('invalid lens profile'));
    session.setDecode((d) => ({ ...d, lensCorrection: true }));
    await vi.advanceTimersByTimeAsync(351);
    expect(state().decodeError).toContain('invalid lens profile');
    await session.refreshOriginal();
    expect(fake.source).not.toHaveBeenCalled(); expect(fake.render).not.toHaveBeenCalled();
    session.setDecode((d) => ({ ...d }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenCalledTimes(2);
    expect(state().decodeError).toBeNull();
    expect(fake.source).toHaveBeenCalled();
  });
  it('enters the RAW page as a view choice and restores the film view without changing its recipe',async()=>{
    const sidecar=state().sidecar;session.setView({fit:false,zoom:.7,cx:.3,cy:.6});
    const view=state().view;session.setParametersStage('raw');await vi.advanceTimersByTimeAsync(1);
    expect(state()).toMatchObject({rawEditing:true,showingOriginal:true,comparing:false,view:{fit:true,cx:.5,cy:.5}});
    expect(state().sidecar).toBe(sidecar);
    session.setOriginal(false);session.toggleCompare();expect(state().showingOriginal).toBe(true);expect(state().comparing).toBe(false);
    fake.render.mockClear();
    session.setDecode(d=>({...d,rawTone:{exposure:0,contrast:0,highlights:0,shadows:0,whites:0,blacks:0,curves:sidecar.adjustments.curves,hsl:{red:{hue:20,saturation:0,luminance:0}}}}));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenLastCalledWith('s1',expect.objectContaining({raw_tone:expect.objectContaining({hsl:{red:{hue:20,saturation:0,luminance:0}}})}));
    expect(fake.render).not.toHaveBeenCalled();expect(state().sidecar.params).toEqual(sidecar.params);expect(state().sidecar.adjustments).toEqual(sidecar.adjustments);
    session.setParametersStage('postDev');await vi.advanceTimersByTimeAsync(1);
    expect(state()).toMatchObject({rawEditing:false,showingOriginal:false,view});expect(fake.render).toHaveBeenCalled();
  });
  it('refuses RAW page for non-RAW files and during batch export',()=>{
    session.sessionStore.setState({selection:'/owned/a.jpg'});session.setParametersStage('raw');expect(state().rawEditing).toBe(false);
    session.sessionStore.setState({selection:'/owned/a.ARW',batchExporting:true});session.setParametersStage('raw');expect(state().rawEditing).toBe(false);
  });
  it('camera curve changes the native decode input and undo restores the original pipeline', async () => {
    const profile = { version: 1 as const, name: 'owned.dcp', camera: 'Fixture', description: '', copyright: '', tags: {} };
    session.setDecode((d) => ({ ...d, apply_camera_curve: true, cameraCurve: { profile } }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenLastCalledWith('s1', expect.objectContaining({ apply_camera_curve: true, camera_profile: profile }));
    expect(fake.source).toHaveBeenCalled();
    session.undo();
    await vi.advanceTimersByTimeAsync(351);
    const wire = fake.redecode.mock.calls.at(-1)?.[1];
    expect(wire).not.toHaveProperty('apply_camera_curve');
    expect(wire).not.toHaveProperty('camera_profile');
  });
  it('bounds source readback, refreshes P3 and 100% detail, and does not transfer again for pan', async () => {
    await session.refreshOriginal();
    expect(fake.source).toHaveBeenCalledWith('s1', expect.objectContaining({ long_edge: 2560, display: 'srgb' }));
    session.setView({ cx: .2 }); await vi.advanceTimersByTimeAsync(1);
    expect(fake.source).toHaveBeenCalledTimes(1);
    session.noteDisplaySpace('display-p3'); await vi.advanceTimersByTimeAsync(1);
    expect(frames.frameImages.original?.colorSpace).toBe('Display P3');
    session.setView({ fit: false, zoom: 1 }); await vi.advanceTimersByTimeAsync(221);
    expect(fake.source).toHaveBeenLastCalledWith('s1', expect.objectContaining({ long_edge: 0, display: 'display-p3' }));
  });

  it('coalesces changes and rejects the old decoded source after a photo switch', async () => {
    let finish!: (im: RgbaImage) => void;
    fake.source.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { finish = r; }));
    const pending = session.refreshOriginal();
    await vi.advanceTimersByTimeAsync(1); // source-identity/cache-key capture precedes the native request
    session.sessionStore.setState({ selection: '/owned/b.ARW', engineSession: 's2' });
    void session.refreshOriginal(); void session.refreshOriginal();
    expect(fake.source).toHaveBeenCalledTimes(1);
    finish(image('stale')); await pending;
    expect(fake.source).toHaveBeenCalledTimes(2);
    expect(frames.frameImages.original?.colorSpace).toBe('sRGB');
  });

  it('refreshes source after WB re-decode, and a late embedded image cannot replace it', async () => {
    let finish!: (im: RgbaImage) => void;
    fake.thumbnail.mockImplementationOnce(() => new Promise<RgbaImage>((r) => { finish = r; }));
    await session.select('/owned/b.ARW');
    await vi.advanceTimersByTimeAsync(1);
    const decoded = frames.frameImages.original;
    finish(image('embedded')); await vi.advanceTimersByTimeAsync(1);
    expect(frames.frameImages.original).toBe(decoded);
    fake.source.mockClear();
    session.setDecode((d) => ({ ...d, whiteBalance: 'Custom', temperature: 6000 }));
    await vi.advanceTimersByTimeAsync(351);
    expect(fake.redecode).toHaveBeenCalledWith('s2', expect.objectContaining({ white_balance: { mode: 'custom', temperature_k: 6000, tint: 0 } }));
    expect(fake.source).toHaveBeenCalledTimes(1);
  });
});

describe('neutral RAW white balance', () => {
  it('uses normalized source coordinates, records one undo and restores the previous preview mode', async () => {
    session.startNeutralPick();
    expect(state()).toMatchObject({ tool: 'neutral', showingOriginal: true });
    await session.pickNeutralAt(.25, .75);
    expect(fake.pick).toHaveBeenCalledWith('s1', .25, .75);
    expect(state()).toMatchObject({ tool: 'select', showingOriginal: false,
      sidecar: { decode: { whiteBalance: 'Custom', temperature: 6300, tint: 12 } } });
    expect(state().undo).toHaveLength(1);
  });

  it('ignores cancelled or superseded picks and refuses non-RAW/unsupported sessions', async () => {
    let finish!: (wb: { temperature_k: number; tint: number }) => void;
    fake.pick.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    session.startNeutralPick(); const pending = session.pickNeutralAt(.5, .5);
    session.setTool('select'); finish({ temperature_k: 8000, tint: 0 }); await pending;
    expect(state().sidecar.decode.whiteBalance).toBe('As Shot');
    session.sessionStore.setState({ frameKind: 'tiff' }); session.startNeutralPick();
    expect(state().tool).toBe('select');
    session.sessionStore.setState({ frameKind: 'raw', hello: { methods: ['redecode'] } as HelloResult });
    expect(session.canPickNeutral()).toBe(false);
  });

  it('keeps a failed sample retryable without changing white balance', async () => {
    fake.pick.mockRejectedValueOnce(new Error('The sample is clipped'));
    session.startNeutralPick(); await session.pickNeutralAt(.5, .5);
    expect(state().tool).toBe('neutral');
    expect(state().lastError).toContain('clipped');
    expect(state().sidecar.decode.whiteBalance).toBe('As Shot');
    await session.pickNeutralAt(.2, .3);
    expect(state().sidecar.decode.whiteBalance).toBe('Custom');
  });
});
