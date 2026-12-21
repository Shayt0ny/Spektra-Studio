import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import type * as Client from '../host/client';
import type { HelloResult } from '@shared/protocol';
import { ALL_FEATURES } from '@shared/params';
import { newSidecar } from '@shared/sidecar';
import { StockCatalog } from '@shared/stocks';
import stocks from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import { sessionStore, stockPreviewSettings } from './session';
import { clearDisplayMemoryCache, displayMemoryCacheStatus } from './displayCache';
import { requestStockPreview } from './stylePreviews';

const fake = vi.hoisted(() => ({ request: vi.fn(), cancel: vi.fn(async () => {}) }));
vi.mock('../host/client', async original => ({
  ...await original<typeof Client>(),
  host: () => ({ transport: { request: fake.request }, cancel: fake.cancel }),
}));

const film = 'kodak_tri_x_400', paper = 'fujifilm_crystal_archive_typeii';
const tile = (id: string, controller = new AbortController()) => requestStockPreview(id, controller.signal);
const reply = (generation: number) => ({
  result: { generation, image: { format: 'rgba8', color_space: 'sRGB', width: 2, height: 2 } },
  payload: new Uint8Array(16),
});
const initial = sessionStore.getState();
beforeEach(() => {
  vi.clearAllMocks();
  fake.request.mockImplementation(async (_name, args) => reply(args.generation));
  sessionStore.setState({ selection: 'D:/a.ARW', engineSession: 'editor', catalog: new StockCatalog(stocks.stocks),
    hello: { methods: ['render_style_preview'] } as HelloResult, sidecar: newSidecar(), gate: ALL_FEATURES });
});
afterEach(() => { clearDisplayMemoryCache(); sessionStore.setState(initial, true); });

it('renders the chosen stock and paired paper with the current photograph, without an editor edit', async () => {
  const before = sessionStore.getState();
  await tile(film);
  expect(fake.request.mock.calls[0]![1]).toMatchObject({ session: 'editor', long_edge: 96, no_film: false,
    params: { film_stock: film, print_stock: 'ilford_multigrade_iv_rc' } });
  await tile(paper);
  expect(fake.request.mock.calls[1]![1].params.print_stock).toBe(paper);
  expect(stockPreviewSettings('ilford_multigrade_iv_rc')).toBeNull();
  expect(stockPreviewSettings('kodak_ektachrome_100')!.params.scanFilm).toBe(true);
  expect(sessionStore.getState()).toBe(before);
});

it('reuses tiles until the edit or source changes and bounds their memory', async () => {
  expect(await tile(film)).toBe(await tile(film));
  expect(fake.request).toHaveBeenCalledOnce();
  const sc = sessionStore.getState().sidecar;
  sessionStore.setState({ sidecar: { ...sc, filmStrength: .4 } });
  await tile(film);
  expect(fake.request.mock.calls[1]![1].film_strength).toBe(.4);
  for (let i = 0; i < 35; i++) {
    sessionStore.setState({ engineSession: 'frame-' + i });
    await tile(film);
  }
  expect(fake.request).toHaveBeenCalledTimes(37);
  expect(displayMemoryCacheStatus()).toMatchObject({ entries: 32, bytes: 32 * 16 });
});

it('drops a queued tile and rejects a late result during export', async () => {
  let finish!: () => void;
  fake.request.mockImplementationOnce((_name, args) => new Promise(resolve => { finish = () => resolve(reply(args.generation)); }));
  const first = tile(film), controller = new AbortController();
  const waiting = tile(paper, controller);
  controller.abort();
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  sessionStore.setState({ exportOpen: true });
  finish();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  await expect(tile(paper)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fake.request).toHaveBeenCalledOnce();
  expect(displayMemoryCacheStatus().entries).toBe(0);
});

it('never repopulates a cleared cache from an old in-flight tile', async () => {
  const active = tile(film);
  clearDisplayMemoryCache();
  await expect(active).rejects.toMatchObject({ name: 'AbortError' });
  expect(displayMemoryCacheStatus().entries).toBe(0);
});

it('keeps drawer and immersive preview sizes separate for the same edit', async () => {
  const small = await tile(film);
  const large = await requestStockPreview(film, new AbortController().signal, 192);
  expect(await tile(film)).toBe(small);
  expect(await requestStockPreview(film, new AbortController().signal, 192)).toBe(large);
  expect(fake.request.mock.calls.map(([, args]) => args.long_edge)).toEqual([96, 192]);
});
